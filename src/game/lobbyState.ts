export type StageCharacterId = 'red' | 'green' | 'orange' | 'blue' | 'yellow';

export type RoomMode = 'online' | 'lan';

export type RoomPhase = 'lobby' | 'playing';

export type StageSide = 'left' | 'center' | 'right';

export interface StageCharacterProfile {
  id: StageCharacterId;
  label: string;
  arabicLabel: string;
  color: string;
  accentColor: string;
  headStyle: 'hollow' | 'solid';
  side: StageSide;
}

/**
 * Exact 5-character visual order left-to-right (must be rendered in LTR):
 * Left side: Red, Green | Center: Orange | Right side: Blue, Yellow
 */
export const STAGE_CHARACTER_ORDER: readonly StageCharacterId[] = [
  'red',
  'green',
  'orange',
  'blue',
  'yellow',
];

export const STAGE_CHARACTER_PROFILES: Record<StageCharacterId, StageCharacterProfile> = {
  red: {
    id: 'red',
    label: 'Red',
    arabicLabel: 'الأحمر',
    color: '#EF4444',
    accentColor: '#FEE2E2',
    headStyle: 'solid',
    side: 'left',
  },
  green: {
    id: 'green',
    label: 'Green',
    arabicLabel: 'الأخضر',
    color: '#22C55E',
    accentColor: '#DCFCE7',
    headStyle: 'solid',
    side: 'left',
  },
  orange: {
    id: 'orange',
    label: 'Orange',
    arabicLabel: 'البرتقالي',
    color: '#FF6B2B',
    accentColor: '#FFF7ED',
    headStyle: 'hollow',
    side: 'center',
  },
  blue: {
    id: 'blue',
    label: 'Blue',
    arabicLabel: 'الأزرق',
    color: '#38BDF8',
    accentColor: '#E0F2FE',
    headStyle: 'solid',
    side: 'right',
  },
  yellow: {
    id: 'yellow',
    label: 'Yellow',
    arabicLabel: 'الأصفر',
    color: '#FACC15',
    accentColor: '#FEF9C3',
    headStyle: 'solid',
    side: 'right',
  },
};

export interface RoomPlayerState {
  clientId: string;
  name: string;
  selectedCharacter: StageCharacterId | null;
  ready: boolean;
  isHost: boolean;
}

export interface RoomState {
  roomId: string;
  mode: RoomMode;
  phase: RoomPhase;
  hostClientId: string;
  players: RoomPlayerState[];
  createdAt: number;
  matchStartedAt: number | null;
}

export interface CharacterSlotSnapshot {
  id: StageCharacterId;
  profile: StageCharacterProfile;
  selected: boolean;
  spotlightOn: boolean;
  steppedForward: boolean;
  dimmed: boolean;
  ownerClientId: string | null;
  ownerName: string | null;
  isHostOwner: boolean;
}

export interface PublicRoomSummary {
  roomId: string;
  mode: RoomMode;
  phase: RoomPhase;
  playerCount: number;
  maxPlayers: number;
  hostName: string;
  takenCharacters: StageCharacterId[];
}

export const MAX_ROOM_PLAYERS = 5;

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeRoomCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function generateRoomCode(existingIds: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      const idx = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
      code += ROOM_CODE_ALPHABET[idx];
    }
    if (!existingIds.has(code)) {
      return code;
    }
  }
  return `R${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

export function sanitizePlayerName(raw: string | undefined, fallbackNumber = 1): string {
  const cleaned = (raw ?? '').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : `Player ${fallbackNumber}`;
}

export function createRoomState(
  roomId: string,
  mode: RoomMode,
  hostClientId: string,
  hostName?: string,
  now = Date.now()
): RoomState {
  return {
    roomId: normalizeRoomCode(roomId) || 'ROOM',
    mode,
    phase: 'lobby',
    hostClientId,
    players: [
      {
        clientId: hostClientId,
        name: sanitizePlayerName(hostName, 1),
        selectedCharacter: null,
        ready: false,
        isHost: true,
      },
    ],
    createdAt: now,
    matchStartedAt: null,
  };
}

export interface RoomActionResult {
  ok: boolean;
  error?: string;
}

export function joinRoomState(
  room: RoomState,
  clientId: string,
  playerName?: string
): RoomActionResult {
  const existing = room.players.find((p) => p.clientId === clientId);
  if (existing) {
    if (playerName) {
      existing.name = sanitizePlayerName(playerName, room.players.indexOf(existing) + 1);
    }
    return { ok: true };
  }
  if (room.players.length >= MAX_ROOM_PLAYERS) {
    return { ok: false, error: 'الغرفة ممتلئة (الحد الأقصى 5 لاعبين) · Room is full' };
  }
  room.players.push({
    clientId,
    name: sanitizePlayerName(playerName, room.players.length + 1),
    selectedCharacter: null,
    ready: false,
    isHost: false,
  });
  return { ok: true };
}

export function leaveRoomState(room: RoomState, clientId: string): { empty: boolean } {
  const idx = room.players.findIndex((p) => p.clientId === clientId);
  if (idx === -1) {
    return { empty: room.players.length === 0 };
  }
  room.players.splice(idx, 1);
  if (room.players.length === 0) {
    return { empty: true };
  }
  if (room.hostClientId === clientId) {
    room.hostClientId = room.players[0].clientId;
    room.players.forEach((p, i) => {
      p.isHost = i === 0;
    });
  }
  return { empty: false };
}

export function selectRoomCharacter(
  room: RoomState,
  clientId: string,
  character: StageCharacterId | null
): RoomActionResult {
  if (room.phase !== 'lobby') {
    return { ok: false, error: 'المباراة قد بدأت بالفعل · Match already started' };
  }
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) {
    return { ok: false, error: 'اللاعب غير موجود في الغرفة · Player not in room' };
  }
  if (character === null) {
    player.selectedCharacter = null;
    player.ready = false;
    return { ok: true };
  }
  if (!STAGE_CHARACTER_ORDER.includes(character)) {
    return { ok: false, error: 'شخصية غير صالحة · Invalid character' };
  }
  const takenByOther = room.players.find(
    (p) => p.clientId !== clientId && p.selectedCharacter === character
  );
  if (takenByOther) {
    return {
      ok: false,
      error: `هذه الشخصية محجوزة بواسطة ${takenByOther.name} · Character already taken`,
    };
  }
  player.selectedCharacter = character;
  player.ready = true;
  return { ok: true };
}

export function setPlayerReady(
  room: RoomState,
  clientId: string,
  ready: boolean
): RoomActionResult {
  const player = room.players.find((p) => p.clientId === clientId);
  if (!player) {
    return { ok: false, error: 'Player not in room' };
  }
  if (ready && !player.selectedCharacter) {
    return { ok: false, error: 'اختر شخصية أولاً · Select a character first' };
  }
  player.ready = ready;
  return { ok: true };
}

export function canStartRoomMatch(room: RoomState, requesterClientId: string): RoomActionResult {
  if (room.phase !== 'lobby') {
    return { ok: false, error: 'Match already started' };
  }
  const requester = room.players.find((p) => p.clientId === requesterClientId);
  if (!requester || !requester.isHost) {
    return { ok: false, error: 'فقط منشئ الغرفة يمكنه بدء المباراة · Only host can start' };
  }
  if (!requester.selectedCharacter) {
    return {
      ok: false,
      error: 'اختر شخصيتك أولاً قبل بدء المباراة · Select your character before starting',
    };
  }
  return { ok: true };
}

export function startRoomMatch(
  room: RoomState,
  requesterClientId: string,
  now = Date.now()
): RoomActionResult {
  const check = canStartRoomMatch(room, requesterClientId);
  if (!check.ok) return check;
  room.phase = 'playing';
  room.matchStartedAt = now;
  return { ok: true };
}

export function returnRoomToLobby(room: RoomState, requesterClientId: string): RoomActionResult {
  const requester = room.players.find((p) => p.clientId === requesterClientId);
  if (!requester || !requester.isHost) {
    return { ok: false, error: 'Only host can return room to lobby' };
  }
  room.phase = 'lobby';
  room.matchStartedAt = null;
  return { ok: true };
}

export function getCharacterSlotSnapshots(room: RoomState | null): CharacterSlotSnapshot[] {
  return STAGE_CHARACTER_ORDER.map((id) => {
    const profile = STAGE_CHARACTER_PROFILES[id];
    const owner = room?.players.find((p) => p.selectedCharacter === id) ?? null;
    const isSelected = owner !== null;
    return {
      id,
      profile,
      selected: isSelected,
      spotlightOn: isSelected,
      steppedForward: isSelected,
      dimmed: !isSelected,
      ownerClientId: owner?.clientId ?? null,
      ownerName: owner?.name ?? null,
      isHostOwner: owner?.isHost ?? false,
    };
  });
}

export function toPublicRoomSummary(room: RoomState): PublicRoomSummary {
  const host = room.players.find((p) => p.isHost) ?? room.players[0];
  return {
    roomId: room.roomId,
    mode: room.mode,
    phase: room.phase,
    playerCount: room.players.length,
    maxPlayers: MAX_ROOM_PLAYERS,
    hostName: host?.name ?? 'Host',
    takenCharacters: room.players
      .map((p) => p.selectedCharacter)
      .filter((c): c is StageCharacterId => c !== null),
  };
}
