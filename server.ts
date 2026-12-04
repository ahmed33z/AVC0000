import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  createRoomState,
  generateRoomCode,
  getCharacterSlotSnapshots,
  joinRoomState,
  leaveRoomState,
  normalizeRoomCode,
  returnRoomToLobby,
  selectRoomCharacter,
  setPlayerReady,
  startRoomMatch,
  toPublicRoomSummary,
  type RoomMode,
  type RoomState,
  type StageCharacterId,
} from './src/game/lobbyState.ts';

interface ConnectedClient {
  clientId: string;
  ws: WebSocket;
  roomId: string | null;
}

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json());

const rooms = new Map<string, RoomState>();
const clients = new Map<string, ConnectedClient>();

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function listPublicRooms(modeFilter?: string) {
  const result = [];
  for (const room of rooms.values()) {
    if (room.players.length === 0) continue;
    if (modeFilter === 'online' || modeFilter === 'lan') {
      if (room.mode !== modeFilter) continue;
    }
    result.push(toPublicRoomSummary(room));
  }
  result.sort((a, b) => a.roomId.localeCompare(b.roomId));
  return result;
}

function broadcastRoomsList(): void {
  const payload = {
    type: 'rooms:list',
    rooms: listPublicRooms(),
  };
  for (const client of clients.values()) {
    sendJson(client.ws, payload);
  }
}

function broadcastRoomState(room: RoomState): void {
  const payload = {
    type: 'room:state',
    room,
    slots: getCharacterSlotSnapshots(room),
  };
  for (const player of room.players) {
    const client = clients.get(player.clientId);
    if (client) {
      sendJson(client.ws, payload);
    }
  }
}

function detachClientFromCurrentRoom(client: ConnectedClient): void {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  const oldRoomId = client.roomId;
  client.roomId = null;
  if (!room) return;
  const { empty } = leaveRoomState(room, client.clientId);
  if (empty) {
    rooms.delete(oldRoomId);
  } else {
    broadcastRoomState(room);
  }
  broadcastRoomsList();
}

function getLocalIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        addresses.push(info.address);
      }
    }
  }
  return addresses;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, clients: clients.size });
});

app.get('/api/network-info', (req, res) => {
  const ips = getLocalIpv4Addresses();
  const hostHeader = req.get('host') || `localhost:${PORT}`;
  const protocol = req.protocol || 'http';
  res.json({
    port: PORT,
    ips,
    lanUrls: ips.map((ip) => `http://${ip}:${PORT}`),
    currentOrigin: `${protocol}://${hostHeader}`,
  });
});

app.get('/api/rooms', (req, res) => {
  const mode = typeof req.query.mode === 'string' ? req.query.mode : undefined;
  res.json({ rooms: listPublicRooms(mode) });
});

async function startServer(): Promise<void> {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID();
    const client: ConnectedClient = { clientId, ws, roomId: null };
    clients.set(clientId, client);

    sendJson(ws, {
      type: 'connected',
      clientId,
      rooms: listPublicRooms(),
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'room:error', message: 'Invalid JSON payload' });
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'rooms:list') {
        const modeFilter = typeof msg.mode === 'string' ? msg.mode : undefined;
        sendJson(ws, { type: 'rooms:list', rooms: listPublicRooms(modeFilter) });
        return;
      }

      if (type === 'room:create') {
        detachClientFromCurrentRoom(client);
        const mode: RoomMode = msg.mode === 'lan' ? 'lan' : 'online';
        const playerName = typeof msg.playerName === 'string' ? msg.playerName : undefined;
        const requestedId =
          typeof msg.roomId === 'string' ? normalizeRoomCode(msg.roomId) : '';
        const roomId =
          requestedId.length >= 4 && !rooms.has(requestedId)
            ? requestedId
            : generateRoomCode(new Set(rooms.keys()));
        const room = createRoomState(roomId, mode, clientId, playerName);
        rooms.set(roomId, room);
        client.roomId = roomId;
        broadcastRoomState(room);
        broadcastRoomsList();
        return;
      }

      if (type === 'room:join') {
        const requestedId =
          typeof msg.roomId === 'string' ? normalizeRoomCode(msg.roomId) : '';
        if (!requestedId) {
          sendJson(ws, {
            type: 'room:error',
            message: 'أدخل رمز الغرفة · Enter a room code',
          });
          return;
        }
        const targetRoom = rooms.get(requestedId);
        if (!targetRoom) {
          sendJson(ws, {
            type: 'room:error',
            message: `الغرفة ${requestedId} غير موجودة · Room ${requestedId} not found`,
          });
          return;
        }
        if (client.roomId && client.roomId !== requestedId) {
          detachClientFromCurrentRoom(client);
        }
        const playerName = typeof msg.playerName === 'string' ? msg.playerName : undefined;
        const res = joinRoomState(targetRoom, clientId, playerName);
        if (!res.ok) {
          sendJson(ws, { type: 'room:error', message: res.error ?? 'Failed to join room' });
          return;
        }
        client.roomId = requestedId;
        broadcastRoomState(targetRoom);
        broadcastRoomsList();
        return;
      }

      if (type === 'room:leave') {
        detachClientFromCurrentRoom(client);
        sendJson(ws, { type: 'room:left' });
        return;
      }

      if (type === 'room:select_character') {
        if (!client.roomId) {
          sendJson(ws, { type: 'room:error', message: 'Not in a room' });
          return;
        }
        const room = rooms.get(client.roomId);
        if (!room) {
          client.roomId = null;
          sendJson(ws, { type: 'room:error', message: 'Room no longer exists' });
          return;
        }
        const charRaw = msg.character;
        const char =
          charRaw === null
            ? null
            : typeof charRaw === 'string'
              ? (charRaw as StageCharacterId)
              : null;
        const res = selectRoomCharacter(room, clientId, char);
        if (!res.ok) {
          sendJson(ws, { type: 'room:error', message: res.error ?? 'Selection rejected' });
          return;
        }
        broadcastRoomState(room);
        broadcastRoomsList();
        return;
      }

      if (type === 'room:set_ready') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room) return;
        const ready = Boolean(msg.ready);
        const res = setPlayerReady(room, clientId, ready);
        if (!res.ok) {
          sendJson(ws, { type: 'room:error', message: res.error ?? 'Ready failed' });
          return;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:start_match') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room) return;
        const res = startRoomMatch(room, clientId);
        if (!res.ok) {
          sendJson(ws, { type: 'room:error', message: res.error ?? 'Cannot start match' });
          return;
        }
        const startPayload = {
          type: 'room:match_started',
          room,
          slots: getCharacterSlotSnapshots(room),
        };
        for (const player of room.players) {
          const member = clients.get(player.clientId);
          if (member) {
            sendJson(member.ws, startPayload);
          }
        }
        broadcastRoomState(room);
        broadcastRoomsList();
        return;
      }

      if (type === 'room:return_lobby') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room) return;
        const res = returnRoomToLobby(room, clientId);
        if (!res.ok) {
          sendJson(ws, { type: 'room:error', message: res.error ?? 'Cannot return to lobby' });
          return;
        }
        broadcastRoomState(room);
        broadcastRoomsList();
        return;
      }

      if (type === 'game:actor_sync') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room || room.phase !== 'playing') return;
        const sender = room.players.find((p) => p.clientId === clientId);
        if (!sender || !sender.selectedCharacter) return;
        const relayPayload = {
          type: 'game:actor_sync',
          clientId,
          character: sender.selectedCharacter,
          state: msg.state,
        };
        for (const player of room.players) {
          if (player.clientId === clientId) continue;
          const peer = clients.get(player.clientId);
          if (peer) {
            sendJson(peer.ws, relayPayload);
          }
        }
        return;
      }

      if (type === 'game:wifi_sync') {
        if (!client.roomId) return;
        const room = rooms.get(client.roomId);
        if (!room || room.phase !== 'playing') return;
        const relayPayload = {
          type: 'game:wifi_sync',
          clientId,
          wifiConnected: Boolean(msg.wifiConnected),
        };
        for (const player of room.players) {
          if (player.clientId === clientId) continue;
          const peer = clients.get(player.clientId);
          if (peer) {
            sendJson(peer.ws, relayPayload);
          }
        }
      }
    });

    ws.on('close', () => {
      detachClientFromCurrentRoom(client);
      clients.delete(clientId);
    });
  });

  if (IS_PROD) {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, HOST, () => {
    console.log(`StickOS server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start StickOS server:', err);
  process.exit(1);
});
