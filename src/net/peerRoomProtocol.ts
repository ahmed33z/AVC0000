import {
  getCharacterSlotSnapshots,
  joinRoomState,
  leaveRoomState,
  normalizeRoomCode,
  selectRoomCharacter,
  setPlayerReady,
  type CharacterSlotSnapshot,
  type RoomState,
  type StageCharacterId,
} from '../game/lobbyState';
import type { RemoteActorPoseSync } from './roomClient';

export const PEER_ID_PREFIX = 'STICKOS-';

const PEER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type PeerClientMessage =
  | { type: 'peer:hello'; clientId: string; name?: string }
  | { type: 'peer:select_character'; character: StageCharacterId | null }
  | { type: 'peer:set_ready'; ready: boolean }
  | { type: 'game:actor_sync'; state: RemoteActorPoseSync }
  | { type: 'game:wifi_sync'; wifiConnected: boolean };

export type PeerHostMessage =
  | { type: 'room:state'; room: RoomState; slots: CharacterSlotSnapshot[] }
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

export function generatePeerRoomCode(length = 6): string {
  const len = Math.max(4, Math.min(8, length));
  let out = '';
  for (let i = 0; i < len; i++) {
    const idx = Math.floor(Math.random() * PEER_CODE_ALPHABET.length);
    out += PEER_CODE_ALPHABET[idx];
  }
  return out;
}

/**
 * Accepts either a short room code ("K7P4M2") or full Peer ID ("STICKOS-K7P4M2")
 * and returns the normalized uppercase room code ("K7P4M2").
 */
export function extractRoomCodeFromPeerInput(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const withoutPrefix = trimmed.startsWith(PEER_ID_PREFIX)
    ? trimmed.slice(PEER_ID_PREFIX.length)
    : trimmed;
  return normalizeRoomCode(withoutPrefix);
}

/**
 * Formats a short room code into a globally namespaced PeerJS peer ID
 * to avoid ID collisions on the public PeerJS signaling server.
 */
export function formatRoomPeerId(rawCode: string): string {
  const code = extractRoomCodeFromPeerInput(rawCode);
  return code ? `${PEER_ID_PREFIX}${code}` : '';
}

export interface HostMessageHandleResult {
  broadcastState: boolean;
  errorToSender?: string;
  relayActorSync?: {
    clientId: string;
    character: StageCharacterId;
    state: RemoteActorPoseSync;
  };
  relayWifiSync?: {
    clientId: string;
    wifiConnected: boolean;
  };
}

export function handlePeerHostMessage(
  room: RoomState,
  senderClientId: string,
  msg: PeerClientMessage
): HostMessageHandleResult {
  if (msg.type === 'peer:hello') {
    const res = joinRoomState(room, senderClientId, msg.name);
    if (!res.ok) {
      return {
        broadcastState: false,
        errorToSender: res.error ?? 'Failed to join room',
      };
    }
    return { broadcastState: true };
  }

  if (msg.type === 'peer:select_character') {
    const res = selectRoomCharacter(room, senderClientId, msg.character);
    if (!res.ok) {
      return {
        broadcastState: false,
        errorToSender: res.error ?? 'Selection rejected',
      };
    }
    return { broadcastState: true };
  }

  if (msg.type === 'peer:set_ready') {
    const res = setPlayerReady(room, senderClientId, Boolean(msg.ready));
    if (!res.ok) {
      return {
        broadcastState: false,
        errorToSender: res.error ?? 'Ready state rejected',
      };
    }
    return { broadcastState: true };
  }

  if (msg.type === 'game:actor_sync') {
    if (room.phase !== 'playing') {
      return { broadcastState: false };
    }
    const player = room.players.find((p) => p.clientId === senderClientId);
    if (!player || !player.selectedCharacter) {
      return { broadcastState: false };
    }
    return {
      broadcastState: false,
      relayActorSync: {
        clientId: senderClientId,
        character: player.selectedCharacter,
        state: msg.state,
      },
    };
  }

  if (msg.type === 'game:wifi_sync') {
    if (room.phase !== 'playing') {
      return { broadcastState: false };
    }
    const player = room.players.find((p) => p.clientId === senderClientId);
    if (!player) {
      return { broadcastState: false };
    }
    return {
      broadcastState: false,
      relayWifiSync: {
        clientId: senderClientId,
        wifiConnected: Boolean(msg.wifiConnected),
      },
    };
  }

  return { broadcastState: false };
}

export function handlePeerGuestDisconnect(room: RoomState, guestClientId: string): boolean {
  const before = room.players.length;
  leaveRoomState(room, guestClientId);
  return room.players.length !== before;
}

export function buildRoomStateHostPayload(room: RoomState): PeerHostMessage {
  return {
    type: 'room:state',
    room,
    slots: getCharacterSlotSnapshots(room),
  };
}

export function buildMatchStartedHostPayload(room: RoomState): PeerHostMessage {
  return {
    type: 'room:match_started',
    room,
    slots: getCharacterSlotSnapshots(room),
  };
}
