import Peer, { type DataConnection } from 'peerjs';
import {
  canStartRoomMatch,
  createRoomState,
  getCharacterSlotSnapshots,
  normalizeRoomCode,
  startRoomMatch,
  selectRoomCharacter,
  type CharacterSlotSnapshot,
  type PublicRoomSummary,
  type RoomMode,
  type RoomState,
  type StageCharacterId,
} from '../game/lobbyState';
import {
  buildMatchStartedHostPayload,
  buildRoomStateHostPayload,
  extractRoomCodeFromPeerInput,
  formatRoomPeerId,
  generatePeerRoomCode,
  handlePeerGuestDisconnect,
  handlePeerHostMessage,
  type PeerClientMessage,
  type PeerHostMessage,
} from './peerRoomProtocol';

export interface RemoteActorPoseSync {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;
  hp: number;
  attackTimer: number;
  swordSwingTimer: number;
  hasSword: boolean;
  dashTimer: number;
  wallClingSide: -1 | 0 | 1;
}

export type ConnectionStatus = 'idle' | 'connecting' | 'ready' | 'connected' | 'error';
export type RoomTransport = 'peerjs' | 'lan-ws' | null;

export interface RoomClientSnapshot {
  connected: boolean;
  clientId: string | null;
  room: RoomState | null;
  slots: CharacterSlotSnapshot[];
  availableRooms: PublicRoomSummary[];
  error: string | null;
  connectionStatus: ConnectionStatus;
  transport: RoomTransport;
}

type WsServerMessage =
  | { type: 'connected'; clientId: string; rooms: PublicRoomSummary[] }
  | { type: 'rooms:list'; rooms: PublicRoomSummary[] }
  | { type: 'room:state'; room: RoomState; slots: CharacterSlotSnapshot[] }
  | { type: 'room:left' }
  | { type: 'room:error'; message: string }
  | { type: 'room:match_started'; room: RoomState; slots: CharacterSlotSnapshot[] }
  | {
      type: 'game:actor_sync';
      clientId: string;
      character: StageCharacterId;
      state: RemoteActorPoseSync;
    }
  | {
      type: 'game:wifi_sync';
      clientId: string;
      wifiConnected: boolean;
    };

export type RoomClientListener = (snapshot: RoomClientSnapshot) => void;
export type MatchStartListener = (room: RoomState, slots: CharacterSlotSnapshot[]) => void;
export type ActorSyncListener = (
  character: StageCharacterId,
  state: RemoteActorPoseSync,
  senderClientId: string
) => void;
export type WifiSyncListener = (wifiConnected: boolean, senderClientId: string) => void;

const PEER_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

class RoomConnectionClient {
  // === LAN WebSocket state ===
  private ws: WebSocket | null = null;
  private wsClientId: string | null = null;
  private reconnectTimer: number | null = null;
  private pendingWsMessages: Array<Record<string, unknown>> = [];

  // === Online PeerJS P2P state ===
  private peer: Peer | null = null;
  private peerRole: 'host' | 'guest' | null = null;
  private peerHostRoom: RoomState | null = null;
  private peerGuestConns = new Map<string, DataConnection>();
  private peerHostConn: DataConnection | null = null;
  private peerJoinTimer: number | null = null;
  private peerRelayTimer: number | null = null;
  private peerRelayActive = false;
  private peerRetryCount = 0;

  private listeners = new Set<RoomClientListener>();
  private matchStartListeners = new Set<MatchStartListener>();
  private actorSyncListeners = new Set<ActorSyncListener>();
  private wifiSyncListeners = new Set<WifiSyncListener>();

  private snapshot: RoomClientSnapshot = {
    connected: false,
    clientId: null,
    room: null,
    slots: [],
    availableRooms: [],
    error: null,
    connectionStatus: 'idle',
    transport: null,
  };

  public getSnapshot(): RoomClientSnapshot {
    return this.snapshot;
  }

  // =====================================================================
  // LAN WEBSOCKET TRANSPORT (for LAN Local Play discovery & local rooms)
  // =====================================================================
  public connect(): void {
    if (typeof window === 'undefined') return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    const socket = new WebSocket(url);
    this.ws = socket;

    socket.onopen = () => {
      if (this.snapshot.transport !== 'peerjs') {
        this.updateSnapshot({ connected: true });
      }
      while (this.pendingWsMessages.length > 0 && socket.readyState === WebSocket.OPEN) {
        const msg = this.pendingWsMessages.shift();
        if (msg) socket.send(JSON.stringify(msg));
      }
      this.sendWs({ type: 'rooms:list' });
    };

    socket.onmessage = (event) => {
      let msg: WsServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as WsServerMessage;
      } catch {
        return;
      }

      if (msg.type === 'connected') {
        this.wsClientId = msg.clientId;
        if (this.snapshot.transport !== 'peerjs') {
          this.updateSnapshot({
            connected: true,
            clientId: msg.clientId,
            availableRooms: msg.rooms,
          });
        } else {
          this.updateSnapshot({ availableRooms: msg.rooms });
        }
        return;
      }

      if (msg.type === 'rooms:list') {
        this.updateSnapshot({ availableRooms: msg.rooms });
        return;
      }

      if (this.snapshot.transport === 'peerjs') {
        const hasOpenPeerDataConn = Array.from(this.peerGuestConns.values()).some(
          (c) => c.open
        );
        const allowHostRelay =
          this.peerRole === 'host' &&
          !hasOpenPeerDataConn &&
          ((msg.type === 'room:state' && (msg.room.players.length > 1 || this.peerRelayActive)) ||
            (msg.type === 'room:match_started' && this.peerRelayActive) ||
            (msg.type === 'game:actor_sync' && this.peerRelayActive) ||
            (msg.type === 'game:wifi_sync' && this.peerRelayActive));
        const allowGuestRelay = this.peerRole === 'guest' && this.peerRelayActive;

        if (!allowHostRelay && !allowGuestRelay) {
          return;
        }

        if (msg.type === 'room:state') {
          this.clearPeerTimers();
          this.peerRelayActive = true;
          this.updateSnapshot({
            connected: true,
            clientId: this.wsClientId ?? this.snapshot.clientId,
            room: msg.room,
            slots: msg.slots,
            error: null,
            connectionStatus: msg.room.players.length > 1 ? 'connected' : 'ready',
          });
          return;
        }

        if (msg.type === 'room:error') {
          this.clearPeerTimers();
          this.updateSnapshot({ error: msg.message, connectionStatus: 'error' });
          return;
        }

        if (msg.type === 'room:match_started') {
          this.clearPeerTimers();
          this.updateSnapshot({
            clientId: this.wsClientId ?? this.snapshot.clientId,
            room: msg.room,
            slots: msg.slots,
            error: null,
            connectionStatus: msg.room.players.length > 1 ? 'connected' : 'ready',
          });
          for (const fn of this.matchStartListeners) {
            fn(msg.room, msg.slots);
          }
          return;
        }

        if (msg.type === 'game:actor_sync') {
          for (const fn of this.actorSyncListeners) {
            fn(msg.character, msg.state, msg.clientId);
          }
        }
        if (msg.type === 'game:wifi_sync') {
          for (const fn of this.wifiSyncListeners) {
            fn(msg.wifiConnected, msg.clientId);
          }
        }
        return;
      }

      if (msg.type === 'room:state') {
        const hasFriend = msg.room.players.length > 1;
        this.updateSnapshot({
          room: msg.room,
          slots: msg.slots,
          error: null,
          transport: 'lan-ws',
          connectionStatus: hasFriend ? 'connected' : 'ready',
        });
        return;
      }

      if (msg.type === 'room:left') {
        this.updateSnapshot({
          room: null,
          slots: [],
          error: null,
          transport: null,
          connectionStatus: 'idle',
        });
        return;
      }

      if (msg.type === 'room:error') {
        this.updateSnapshot({ error: msg.message, connectionStatus: 'error' });
        return;
      }

      if (msg.type === 'room:match_started') {
        this.updateSnapshot({
          room: msg.room,
          slots: msg.slots,
          error: null,
          transport: 'lan-ws',
          connectionStatus: msg.room.players.length > 1 ? 'connected' : 'ready',
        });
        for (const fn of this.matchStartListeners) {
          fn(msg.room, msg.slots);
        }
        return;
      }

      if (msg.type === 'game:actor_sync') {
        for (const fn of this.actorSyncListeners) {
          fn(msg.character, msg.state, msg.clientId);
        }
      }

      if (msg.type === 'game:wifi_sync') {
        for (const fn of this.wifiSyncListeners) {
          fn(msg.wifiConnected, msg.clientId);
        }
      }
    };

    socket.onclose = () => {
      this.ws = null;
      if (this.snapshot.transport !== 'peerjs') {
        this.updateSnapshot({ connected: false });
      }
      if (this.reconnectTimer !== null) {
        window.clearTimeout(this.reconnectTimer);
      }
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null;
        if (this.listeners.size > 0) {
          this.connect();
        }
      }, 1500);
    };

    socket.onerror = () => {
      // handled on close
    };
  }

  public subscribe(listener: RoomClientListener): () => void {
    this.listeners.add(listener);
    this.connect();
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onMatchStart(listener: MatchStartListener): () => void {
    this.matchStartListeners.add(listener);
    return () => {
      this.matchStartListeners.delete(listener);
    };
  }

  public onActorSync(listener: ActorSyncListener): () => void {
    this.actorSyncListeners.add(listener);
    return () => {
      this.actorSyncListeners.delete(listener);
    };
  }

  public onWifiSync(listener: WifiSyncListener): () => void {
    this.wifiSyncListeners.add(listener);
    return () => {
      this.wifiSyncListeners.delete(listener);
    };
  }

  public clearError(): void {
    if (this.snapshot.error !== null) {
      this.updateSnapshot({ error: null });
    }
  }

  public refreshRooms(mode?: RoomMode): void {
    this.sendWs({ type: 'rooms:list', mode });
  }

  // =====================================================================
  // UNIFIED ROOM ACTIONS (Online -> PeerJS P2P | LAN -> Local WebSocket)
  // =====================================================================
  public createRoom(mode: RoomMode, playerName?: string): void {
    this.clearError();
    if (mode === 'online') {
      this.createPeerOnlineRoom(playerName);
      return;
    }
    this.teardownPeerSession();
    this.updateSnapshot({
      transport: 'lan-ws',
      connectionStatus: 'connecting',
      error: null,
    });
    this.sendWs({ type: 'room:create', mode: 'lan', playerName });
  }

  public joinRoom(roomId: string, playerName?: string, mode: RoomMode = 'online'): void {
    this.clearError();
    if (mode === 'online') {
      this.joinPeerOnlineRoom(roomId, playerName);
      return;
    }
    this.teardownPeerSession();
    const normalized = normalizeRoomCode(roomId);
    this.updateSnapshot({
      transport: 'lan-ws',
      connectionStatus: 'connecting',
      error: null,
    });
    this.sendWs({ type: 'room:join', roomId: normalized, playerName });
  }

  public leaveRoom(): void {
    this.clearError();
    if (this.snapshot.transport === 'peerjs' || this.peer) {
      this.teardownPeerSession();
      this.sendWs({ type: 'room:leave' });
      this.updateSnapshot({
        room: null,
        slots: [],
        error: null,
        transport: null,
        connectionStatus: 'idle',
      });
      return;
    }
    this.sendWs({ type: 'room:leave' });
    this.updateSnapshot({
      room: null,
      slots: [],
      error: null,
      transport: null,
      connectionStatus: 'idle',
    });
  }

  public selectCharacter(character: StageCharacterId | null): void {
    this.clearError();
    if (this.snapshot.transport === 'peerjs' && this.peerRole) {
      if (this.peerRelayActive) {
        this.sendWs({ type: 'room:select_character', character });
        return;
      }
      if (this.peerRole === 'host' && this.peerHostRoom && this.snapshot.clientId) {
        const hostId = this.peerHostRoom.hostClientId;
        const res = selectRoomCharacter(this.peerHostRoom, hostId, character);
        if (!res.ok) {
          this.updateSnapshot({ error: res.error ?? 'Selection rejected' });
          return;
        }
        this.broadcastPeerRoomState();
        this.sendWs({ type: 'room:select_character', character });
        return;
      }
      if (this.peerRole === 'guest' && this.peerHostConn && this.peerHostConn.open) {
        this.sendToHostPeer({ type: 'peer:select_character', character });
        return;
      }
      this.updateSnapshot({
        error: 'الاتصال بالغرفة غير جاهز بعد · Room connection is not ready yet',
      });
      return;
    }
    this.sendWs({ type: 'room:select_character', character });
  }

  public setReady(ready: boolean): void {
    if (this.snapshot.transport === 'peerjs' && this.peerRole) {
      if (this.peerRelayActive) {
        this.sendWs({ type: 'room:set_ready', ready });
        return;
      }
      if (this.peerRole === 'guest' && this.peerHostConn?.open) {
        this.sendToHostPeer({ type: 'peer:set_ready', ready });
      }
      return;
    }
    this.sendWs({ type: 'room:set_ready', ready });
  }

  public startMatch(): void {
    this.clearError();
    if (this.snapshot.transport === 'peerjs' && this.peerRole === 'host') {
      if (this.peerRelayActive) {
        this.sendWs({ type: 'room:start_match' });
        return;
      }
      if (!this.peerHostRoom) return;
      const hostId = this.peerHostRoom.hostClientId;
      const check = canStartRoomMatch(this.peerHostRoom, hostId);
      if (!check.ok) {
        this.updateSnapshot({ error: check.error ?? 'Cannot start match' });
        return;
      }
      startRoomMatch(this.peerHostRoom, hostId);
      const payload = buildMatchStartedHostPayload(this.peerHostRoom);
      this.broadcastPeerPayload(payload);
      if (payload.type === 'room:match_started') {
        this.updateSnapshot({
          room: this.cloneRoom(payload.room),
          slots: [...payload.slots],
          error: null,
        });
        for (const fn of this.matchStartListeners) {
          fn(payload.room, payload.slots);
        }
      }
      return;
    }
    this.sendWs({ type: 'room:start_match' });
  }

  public returnToLobby(): void {
    if (this.snapshot.transport === 'peerjs' && !this.peerRelayActive) {
      return;
    }
    this.sendWs({ type: 'room:return_lobby' });
  }

  public sendActorSync(state: RemoteActorPoseSync): void {
    if (this.snapshot.transport === 'peerjs' && !this.peerRelayActive) {
      if (this.peerRole === 'host' && this.peerHostRoom && this.snapshot.clientId) {
        const hostPlayer = this.peerHostRoom.players.find(
          (p) => p.clientId === this.snapshot.clientId
        );
        if (!hostPlayer?.selectedCharacter) return;
        this.broadcastPeerPayload({
          type: 'game:actor_sync',
          clientId: this.snapshot.clientId,
          character: hostPlayer.selectedCharacter,
          state,
        });
        return;
      }
      if (this.peerRole === 'guest' && this.peerHostConn?.open) {
        this.sendToHostPeer({ type: 'game:actor_sync', state });
      }
      return;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'game:actor_sync', state }));
  }

  public sendWifiSync(wifiConnected: boolean): void {
    const cleanWifi = Boolean(wifiConnected);
    if (this.snapshot.transport === 'peerjs' && !this.peerRelayActive) {
      if (this.peerRole === 'host' && this.peerHostRoom && this.snapshot.clientId) {
        this.broadcastPeerPayload({
          type: 'game:wifi_sync',
          clientId: this.snapshot.clientId,
          wifiConnected: cleanWifi,
        });
        return;
      }
      if (this.peerRole === 'guest' && this.peerHostConn?.open) {
        this.sendToHostPeer({ type: 'game:wifi_sync', wifiConnected: cleanWifi });
      }
      return;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'game:wifi_sync', wifiConnected: cleanWifi }));
  }

  // =====================================================================
  // PEERJS REAL P2P HOST & JOIN IMPLEMENTATION
  // =====================================================================
  private createPeerOnlineRoom(playerName?: string, attempt = 0): void {
    this.teardownPeerSession();
    this.peerRetryCount = attempt;
    const roomCode = generatePeerRoomCode(6);
    const peerId = formatRoomPeerId(roomCode);
    const room = createRoomState(roomCode, 'online', peerId, playerName);

    this.peerRole = 'host';
    this.peerHostRoom = room;
    this.updateSnapshot({
      connected: false,
      clientId: peerId,
      room: this.cloneRoom(room),
      slots: getCharacterSlotSnapshots(room),
      error: null,
      transport: 'peerjs',
      connectionStatus: 'connecting',
    });

    let peer: Peer;
    try {
      peer = new Peer(peerId, {
        debug: 0,
        config: { iceServers: PEER_ICE_SERVERS },
      });
    } catch (err) {
      this.updateSnapshot({
        connectionStatus: 'error',
        error:
          err instanceof Error
            ? err.message
            : 'تعذر تهيئة اتصال PeerJS · Failed to initialize PeerJS',
      });
      return;
    }

    this.peer = peer;

    peer.on('open', (openedId) => {
      if (this.peer !== peer) return;
      const hasOpenPeer = Array.from(this.peerGuestConns.values()).some((c) => c.open);
      this.updateSnapshot({
        connected: true,
        clientId: openedId,
        connectionStatus: hasOpenPeer ? 'connected' : 'ready',
        error: null,
      });
      // Register mirror relay backup on server in case peer's firewall blocks UDP WebRTC
      this.sendWs({ type: 'room:create', mode: 'online', roomId: roomCode, playerName });
      const selected = this.peerHostRoom?.players[0]?.selectedCharacter;
      if (selected) {
        this.sendWs({ type: 'room:select_character', character: selected });
      }
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      this.attachHostDataConnection(conn);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const errType = (err as { type?: string }).type ?? '';
      if (errType === 'unavailable-id' && this.peerRetryCount < 3) {
        this.createPeerOnlineRoom(playerName, this.peerRetryCount + 1);
        return;
      }
      this.updateSnapshot({
        connectionStatus: 'error',
        error: `تعذر تسجيل الغرفة على الشبكة (${errType || 'network'}) · Signaling error: ${err.message}`,
      });
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer) return;
      // Attempt signaling reconnect while preserving active WebRTC connections
      if (!peer.destroyed) {
        try {
          peer.reconnect();
        } catch {
          // ignore
        }
      }
    });
  }

  private attachHostDataConnection(conn: DataConnection): void {
    const guestPeerId = conn.peer;
    this.peerGuestConns.set(guestPeerId, conn);

    const admitIfNeeded = (guestName?: string) => {
      if (!this.peerHostRoom) return;
      handlePeerHostMessage(this.peerHostRoom, guestPeerId, {
        type: 'peer:hello',
        clientId: guestPeerId,
        name: guestName,
      });
      this.broadcastPeerRoomState();
    };

    conn.on('open', () => {
      if (this.peerGuestConns.get(guestPeerId) !== conn) return;
      admitIfNeeded();
    });

    conn.on('data', (raw) => {
      if (this.peerGuestConns.get(guestPeerId) !== conn || !this.peerHostRoom) return;
      const msg = raw as PeerClientMessage;
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      const result = handlePeerHostMessage(this.peerHostRoom, guestPeerId, msg);
      if (result.errorToSender) {
        this.safePeerSend(conn, { type: 'room:error', message: result.errorToSender });
        return;
      }
      if (result.broadcastState) {
        this.broadcastPeerRoomState();
      }
      if (result.relayActorSync) {
        for (const fn of this.actorSyncListeners) {
          fn(
            result.relayActorSync.character,
            result.relayActorSync.state,
            result.relayActorSync.clientId
          );
        }
        const relayMsg: PeerHostMessage = {
          type: 'game:actor_sync',
          clientId: result.relayActorSync.clientId,
          character: result.relayActorSync.character,
          state: result.relayActorSync.state,
        };
        for (const [peerId, peerConn] of this.peerGuestConns.entries()) {
          if (peerId !== guestPeerId && peerConn.open) {
            this.safePeerSend(peerConn, relayMsg);
          }
        }
      }
      if (result.relayWifiSync) {
        for (const fn of this.wifiSyncListeners) {
          fn(result.relayWifiSync.wifiConnected, result.relayWifiSync.clientId);
        }
        const relayMsg: PeerHostMessage = {
          type: 'game:wifi_sync',
          clientId: result.relayWifiSync.clientId,
          wifiConnected: result.relayWifiSync.wifiConnected,
        };
        for (const [peerId, peerConn] of this.peerGuestConns.entries()) {
          if (peerId !== guestPeerId && peerConn.open) {
            this.safePeerSend(peerConn, relayMsg);
          }
        }
      }
    });

    conn.on('close', () => {
      if (this.peerGuestConns.get(guestPeerId) === conn) {
        this.peerGuestConns.delete(guestPeerId);
      }
      if (this.peerHostRoom) {
        if (handlePeerGuestDisconnect(this.peerHostRoom, guestPeerId)) {
          this.broadcastPeerRoomState();
        }
      }
    });

    conn.on('error', () => {
      if (this.peerGuestConns.get(guestPeerId) === conn) {
        this.peerGuestConns.delete(guestPeerId);
      }
    });
  }

  private joinPeerOnlineRoom(rawCode: string, playerName?: string): void {
    const code = extractRoomCodeFromPeerInput(rawCode);
    if (!code || code.length < 4) {
      this.updateSnapshot({
        connectionStatus: 'error',
        error: 'أدخل رمز غرفة صحيح · Enter a valid room code',
      });
      return;
    }

    this.teardownPeerSession();
    const targetPeerId = formatRoomPeerId(code);
    this.peerRole = 'guest';

    this.updateSnapshot({
      connected: false,
      room: null,
      slots: [],
      error: null,
      transport: 'peerjs',
      connectionStatus: 'connecting',
    });

    let peer: Peer;
    try {
      peer = new Peer({
        debug: 0,
        config: { iceServers: PEER_ICE_SERVERS },
      });
    } catch (err) {
      this.updateSnapshot({
        connectionStatus: 'error',
        error:
          err instanceof Error
            ? err.message
            : 'تعذر بدء اتصال PeerJS · Failed to start PeerJS client',
      });
      return;
    }

    this.peer = peer;

    this.peerJoinTimer = window.setTimeout(() => {
      if (this.peer !== peer) return;
      if (this.snapshot.connectionStatus === 'connecting' && !this.snapshot.room) {
        this.teardownPeerSession();
        this.updateSnapshot({
          transport: 'peerjs',
          connectionStatus: 'error',
          error: `تعذر الاتصال بالغرفة ${code} (تأكد من الرمز وأن المضيف متصل) · Room ${code} unreachable`,
        });
      }
    }, 12000);

    peer.on('open', (myPeerId) => {
      if (this.peer !== peer) return;
      this.updateSnapshot({ clientId: myPeerId });

      const conn = peer.connect(targetPeerId, {
        reliable: true,
        metadata: { name: playerName || '' },
      });
      this.peerHostConn = conn;

      // If 0.peerjs.com confirms peer exists (no peer-unavailable) but WebRTC UDP ICE is blocked
      // by strict firewall/sandbox within 3.5s, fall back seamlessly to the relay for this room code.
      this.peerRelayTimer = window.setTimeout(() => {
        if (this.peer !== peer || this.peerHostConn !== conn || conn.open) return;
        this.peerRelayActive = true;
        this.sendWs({ type: 'room:join', roomId: code, playerName });
      }, 3500);

      conn.on('open', () => {
        if (this.peer !== peer || this.peerHostConn !== conn) return;
        this.clearPeerTimers();
        this.peerRelayActive = false;
        this.updateSnapshot({
          connected: true,
          connectionStatus: 'connected',
          error: null,
        });
        this.sendToHostPeer({
          type: 'peer:hello',
          clientId: myPeerId,
          name: playerName || undefined,
        });
      });

      conn.on('data', (raw) => {
        if (this.peer !== peer || this.peerHostConn !== conn) return;
        const msg = raw as PeerHostMessage;
        if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

        if (msg.type === 'room:state') {
          this.updateSnapshot({
            connected: true,
            room: msg.room,
            slots: msg.slots,
            error: null,
            transport: 'peerjs',
            connectionStatus: 'connected',
          });
          return;
        }

        if (msg.type === 'room:error') {
          this.updateSnapshot({ error: msg.message });
          return;
        }

        if (msg.type === 'room:match_started') {
          this.updateSnapshot({
            room: msg.room,
            slots: msg.slots,
            error: null,
            transport: 'peerjs',
            connectionStatus: 'connected',
          });
          for (const fn of this.matchStartListeners) {
            fn(msg.room, msg.slots);
          }
          return;
        }

        if (msg.type === 'game:actor_sync') {
          for (const fn of this.actorSyncListeners) {
            fn(msg.character, msg.state, msg.clientId);
          }
        }

        if (msg.type === 'game:wifi_sync') {
          for (const fn of this.wifiSyncListeners) {
            fn(msg.wifiConnected, msg.clientId);
          }
        }
      });

      conn.on('close', () => {
        if (this.peer !== peer || this.peerRelayActive) return;
        this.clearPeerTimers();
        this.peerHostConn = null;
        this.updateSnapshot({
          connected: false,
          room: null,
          slots: [],
          connectionStatus: 'error',
          error: 'انقطع الاتصال بالمضيف · Host disconnected',
        });
      });

      conn.on('error', (err) => {
        if (this.peer !== peer || this.peerRelayActive) return;
        this.clearPeerTimers();
        this.updateSnapshot({
          connectionStatus: 'error',
          error: `فشل الاتصال بالغرفة ${code}: ${err.message} · Connection failed`,
        });
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      this.clearPeerTimers();
      const errType = (err as { type?: string }).type ?? '';
      const friendly =
        errType === 'peer-unavailable'
          ? `الغرفة ${code} غير موجودة أو المضيف غير متصل · Room ${code} does not exist`
          : `فشل الاتصال بخادم الغرف (${errType || 'network'}) · Connection failed`;
      this.teardownPeerSession();
      this.updateSnapshot({
        transport: 'peerjs',
        connectionStatus: 'error',
        error: friendly,
      });
    });
  }

  private broadcastPeerRoomState(): void {
    if (!this.peerHostRoom) return;
    const payload = buildRoomStateHostPayload(this.peerHostRoom);
    this.broadcastPeerPayload(payload);
    const hasOpenPeer = Array.from(this.peerGuestConns.values()).some((c) => c.open);
    const hasFriend = this.peerHostRoom.players.length > 1 || hasOpenPeer;
    const isPeerOpen = Boolean(this.peer && this.peer.open);
    this.updateSnapshot({
      connected: isPeerOpen,
      room: this.cloneRoom(this.peerHostRoom),
      slots: payload.type === 'room:state' ? [...payload.slots] : [],
      error: null,
      transport: 'peerjs',
      connectionStatus: hasFriend ? 'connected' : isPeerOpen ? 'ready' : 'connecting',
    });
  }

  private broadcastPeerPayload(payload: PeerHostMessage): void {
    for (const conn of this.peerGuestConns.values()) {
      if (conn.open) {
        this.safePeerSend(conn, payload);
      }
    }
  }

  private sendToHostPeer(msg: PeerClientMessage): void {
    if (this.peerHostConn && this.peerHostConn.open) {
      this.safePeerSend(this.peerHostConn, msg);
    }
  }

  private safePeerSend(conn: DataConnection, payload: PeerClientMessage | PeerHostMessage): void {
    try {
      conn.send(payload);
    } catch {
      // ignore closed/broken channel errors; close listener cleans up
    }
  }

  private cloneRoom(room: RoomState): RoomState {
    return {
      ...room,
      players: room.players.map((p) => ({ ...p })),
    };
  }

  private clearPeerTimers(): void {
    if (this.peerJoinTimer !== null) {
      window.clearTimeout(this.peerJoinTimer);
      this.peerJoinTimer = null;
    }
    if (this.peerRelayTimer !== null) {
      window.clearTimeout(this.peerRelayTimer);
      this.peerRelayTimer = null;
    }
  }

  private teardownPeerSession(): void {
    this.clearPeerTimers();
    this.peerRelayActive = false;
    for (const conn of this.peerGuestConns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.peerGuestConns.clear();
    if (this.peerHostConn) {
      try {
        this.peerHostConn.close();
      } catch {
        // ignore
      }
      this.peerHostConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.peerRole = null;
    this.peerHostRoom = null;
  }

  private sendWs(payload: Record<string, unknown>): void {
    this.connect();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      this.pendingWsMessages.push(payload);
    }
  }

  private updateSnapshot(patch: Partial<RoomClientSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}

export const roomClient = new RoomConnectionClient();
