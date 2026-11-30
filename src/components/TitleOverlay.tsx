import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  Loader2,
  Monitor,
  MousePointer2,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {
  canStartRoomMatch,
  getCharacterSlotSnapshots,
  normalizeRoomCode,
  STAGE_CHARACTER_ORDER,
  STAGE_CHARACTER_PROFILES,
  type RoomMode,
  type StageCharacterId,
} from '../game/lobbyState';
import { extractRoomCodeFromPeerInput } from '../net/peerRoomProtocol';
import { roomClient, type RoomClientSnapshot } from '../net/roomClient';
import { StickmanStageFigure } from './StickmanStageFigure';

export type PlayableCharacterId = StageCharacterId;

export interface MatchLaunchConfig {
  mode: 'solo' | 'lan' | 'online';
  localCharacter: StageCharacterId;
  roomCharacters: StageCharacterId[];
  isMultiplayer: boolean;
}

interface TitleOverlayProps {
  showTouchControls: boolean;
  selectedCharacter: PlayableCharacterId;
  onSelectCharacter: (char: PlayableCharacterId) => void;
  onToggleTouchControls: (enabled: boolean) => void;
  onOpenSettings: () => void;
  onStartMatch: (config: MatchLaunchConfig) => void;
}

type EntryView = 'menu' | 'lan-setup' | 'online-join' | 'stage';

interface NetworkInfoResponse {
  port: number;
  ips: string[];
  lanUrls: string[];
  currentOrigin: string;
}

const CHARACTER_STAGE_RING: Record<StageCharacterId, string> = {
  red: 'border-red-400/90',
  green: 'border-emerald-400/90',
  orange: 'border-orange-400/90',
  blue: 'border-sky-400/90',
  yellow: 'border-yellow-400/90',
};

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  showTouchControls,
  selectedCharacter,
  onSelectCharacter,
  onToggleTouchControls,
  onOpenSettings,
  onStartMatch,
}) => {
  const [view, setView] = useState<EntryView>('menu');
  const [onlineExpanded, setOnlineExpanded] = useState<boolean>(false);
  const [cursorSoonOpen, setCursorSoonOpen] = useState<boolean>(false);
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('stickos_player_name') || '';
    } catch {
      return '';
    }
  });
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | null>(null);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfoResponse | null>(null);
  const [roomSnap, setRoomSnap] = useState<RoomClientSnapshot>(() => roomClient.getSnapshot());
  const [localError, setLocalError] = useState<string | null>(null);

  // Local solo 5-character selection fallback (used only when launching Quick Local Match without a room)
  const [soloSelectedChar, setSoloSelectedChar] = useState<StageCharacterId | null>(null);
  const [isLocalStageMode, setIsLocalStageMode] = useState<boolean>(false);

  // Subscribe to real-time WebSocket room updates
  useEffect(() => {
    const unsubRoom = roomClient.subscribe((snap) => {
      setRoomSnap(snap);
    });
    const unsubStart = roomClient.onMatchStart((room) => {
      const me = room.players.find((p) => p.clientId === roomClient.getSnapshot().clientId);
      const localChar = me?.selectedCharacter ?? selectedCharacter ?? 'orange';
      const roomChars = room.players
        .map((p) => p.selectedCharacter)
        .filter((c): c is StageCharacterId => c !== null);
      onSelectCharacter(localChar);
      onStartMatch({
        mode: room.mode,
        localCharacter: localChar,
        roomCharacters: roomChars.length > 0 ? roomChars : [localChar],
        isMultiplayer: room.players.length > 1,
      });
    });

    return () => {
      unsubRoom();
      unsubStart();
    };
  }, [onSelectCharacter, onStartMatch, selectedCharacter]);

  // If server places us in a room (via Create Room or Join Room), switch directly to the 5-character stage
  useEffect(() => {
    if (roomSnap.room) {
      setIsLocalStageMode(false);
      setView('stage');
    }
  }, [roomSnap.room]);

  // Auto-join if ?room=CODE is in the URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    const modeParam = params.get('mode') === 'lan' ? 'lan' : 'online';
    if (roomParam) {
      const code = extractRoomCodeFromPeerInput(roomParam);
      if (code) {
        setJoinCodeInput(code);
        setOnlineExpanded(true);
        setView(modeParam === 'lan' ? 'lan-setup' : 'online-join');
        roomClient.joinRoom(code, playerName || undefined, modeParam);
      }
    }
    // Run once on mount for deep-linked room invites
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch local LAN IP addresses when opening LAN Local Play or LAN stage
  useEffect(() => {
    if (view !== 'lan-setup' && !(view === 'stage' && roomSnap.room?.mode === 'lan')) return;
    let cancelled = false;
    fetch('/api/network-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: NetworkInfoResponse | null) => {
        if (!cancelled && data) setNetworkInfo(data);
      })
      .catch(() => {
        // ignore network info fetch failures
      });
    return () => {
      cancelled = true;
    };
  }, [view, roomSnap.room?.mode]);

  // Escape closes "soon" modal cleanly
  useEffect(() => {
    if (!cursorSoonOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCursorSoonOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cursorSoonOpen]);

  const handleSaveName = (val: string) => {
    setPlayerName(val);
    try {
      localStorage.setItem('stickos_player_name', val);
    } catch {
      // ignore
    }
  };

  const handleCreateRoom = (mode: RoomMode) => {
    setLocalError(null);
    setIsLocalStageMode(false);
    roomClient.createRoom(mode, playerName || undefined);
    setView('stage');
  };

  const handleOpenJoinRoom = () => {
    setLocalError(null);
    roomClient.clearError();
    setView('online-join');
  };

  const handleJoinRoomByCode = (codeRaw: string, mode: RoomMode = 'online') => {
    const code =
      mode === 'online'
        ? extractRoomCodeFromPeerInput(codeRaw)
        : normalizeRoomCode(codeRaw);
    if (!code) {
      setLocalError('أدخل رمز الغرفة أولاً · Enter a room code');
      return;
    }
    setLocalError(null);
    setIsLocalStageMode(false);
    roomClient.joinRoom(code, playerName || undefined, mode);
  };

  const handleOpenLocalStage = () => {
    setLocalError(null);
    roomClient.leaveRoom();
    setSoloSelectedChar(null);
    setIsLocalStageMode(true);
    setView('stage');
  };

  const handleLeaveStage = () => {
    setLocalError(null);
    if (isLocalStageMode) {
      setIsLocalStageMode(false);
      setSoloSelectedChar(null);
      setView('lan-setup');
      return;
    }
    const prevMode = roomSnap.room?.mode;
    roomClient.leaveRoom();
    setView(prevMode === 'lan' ? 'lan-setup' : 'menu');
  };

  const handleSelectStageCharacter = (charId: StageCharacterId) => {
    setLocalError(null);
    if (isLocalStageMode) {
      setSoloSelectedChar(charId);
      onSelectCharacter(charId);
      return;
    }
    const activeRoom = roomSnap.room;
    if (!activeRoom) return;
    const owner = activeRoom.players.find((p) => p.selectedCharacter === charId);
    if (owner && owner.clientId !== roomSnap.clientId) {
      setLocalError(`الشخصية محجوزة بواسطة ${owner.name} · Character taken by ${owner.name}`);
      return;
    }
    onSelectCharacter(charId);
    roomClient.selectCharacter(charId);
  };

  const handleStartFromStage = () => {
    setLocalError(null);
    if (isLocalStageMode) {
      if (!soloSelectedChar) {
        setLocalError('اختر شخصية أولاً · Select a character first');
        return;
      }
      onSelectCharacter(soloSelectedChar);
      onStartMatch({
        mode: 'solo',
        localCharacter: soloSelectedChar,
        roomCharacters: [soloSelectedChar],
        isMultiplayer: false,
      });
      return;
    }
    if (!roomSnap.room || !roomSnap.clientId) return;
    const check = canStartRoomMatch(roomSnap.room, roomSnap.clientId);
    if (!check.ok) {
      setLocalError(check.error ?? 'Cannot start match');
      return;
    }
    roomClient.startMatch();
  };

  const copyText = (text: string, which: 'code' | 'link') => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(which);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  // Compute slots for 5-character selection stage (Left: Red, Green | Center: Orange | Right: Blue, Yellow)
  const activeRoom = roomSnap.room;
  const stageSlots = isLocalStageMode
    ? STAGE_CHARACTER_ORDER.map((id) => {
        const profile = STAGE_CHARACTER_PROFILES[id];
        const isSelected = soloSelectedChar === id;
        return {
          id,
          profile,
          selected: isSelected,
          spotlightOn: isSelected,
          steppedForward: isSelected,
          dimmed: !isSelected,
          ownerClientId: isSelected ? 'local' : null,
          ownerName: isSelected ? playerName || 'You' : null,
          isHostOwner: isSelected,
        };
      })
    : roomSnap.slots.length === 5
      ? roomSnap.slots
      : getCharacterSlotSnapshots(activeRoom);

  const myPlayer = activeRoom?.players.find((p) => p.clientId === roomSnap.clientId) ?? null;
  const mySelectedCharacter = isLocalStageMode
    ? soloSelectedChar
    : (myPlayer?.selectedCharacter ?? null);
  const isHost = isLocalStageMode ? true : Boolean(myPlayer?.isHost);
  const canStart = isLocalStageMode
    ? Boolean(soloSelectedChar)
    : Boolean(activeRoom && roomSnap.clientId && canStartRoomMatch(activeRoom, roomSnap.clientId).ok);

  const lanRooms = roomSnap.availableRooms.filter(
    (r) => r.mode === 'lan' && r.phase === 'lobby'
  );

  // === VIEW: 5-CHARACTER SELECTION STAGE ===
  if (view === 'stage') {
    const shareBase =
      activeRoom?.mode === 'lan'
        ? networkInfo?.lanUrls[0] ||
          networkInfo?.currentOrigin ||
          (typeof window !== 'undefined' ? window.location.origin : '')
        : typeof window !== 'undefined'
          ? window.location.origin
          : '';
    const inviteUrl = activeRoom
      ? activeRoom.mode === 'lan'
        ? `${shareBase}/?room=${activeRoom.roomId}&mode=lan`
        : `${shareBase}/?room=${activeRoom.roomId}`
      : shareBase;

    const connStatus = roomSnap.connectionStatus;
    const hasConnectedFriend = (activeRoom?.players.length ?? 0) > 1;
    const statusText = isLocalStageMode
      ? 'Local Stage'
      : hasConnectedFriend || connStatus === 'connected'
        ? 'Connected to friend!'
        : connStatus === 'connecting'
          ? 'Connecting...'
          : connStatus === 'error'
            ? 'Connection failed'
            : activeRoom
              ? `Room Ready: ${activeRoom.roomId}`
              : 'Connecting...';

    return (
      <div
        className="fixed inset-0 z-20 flex flex-col justify-between px-3 py-4 sm:px-6 sm:py-5 pointer-events-auto"
        style={{
          background:
            'radial-gradient(ellipse at 50% 18%, rgba(30, 58, 95, 0.45) 0%, rgba(7, 13, 25, 0.96) 72%)',
        }}
        role="dialog"
        aria-label="شاشة اختيار الشخصيات الخمس"
        data-testid="character-selection-stage"
      >
        {/* Top Bar: Back, Room Info, Connection Status & Copy Code */}
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-700/70 px-3.5 py-2.5 shadow-xl bg-[#0B1424]/95">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLeaveStage}
              data-testid="stage-leave-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>رجوع</span>
            </button>

            <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-xs font-bold text-slate-200">
              {isLocalStageMode ? (
                <>
                  <Monitor className="h-3.5 w-3.5 text-amber-400" />
                  <span>Local Play</span>
                </>
              ) : activeRoom?.mode === 'lan' ? (
                <>
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                  <span>LAN Local Play</span>
                </>
              ) : (
                <>
                  <Globe className="h-3.5 w-3.5 text-sky-400" />
                  <span>Online P2P</span>
                </>
              )}
            </div>

            {!isLocalStageMode && (
              <div
                data-testid="room-connection-status"
                data-status={hasConnectedFriend ? 'connected' : connStatus}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                  hasConnectedFriend || connStatus === 'connected'
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : connStatus === 'connecting'
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                      : connStatus === 'error'
                        ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                        : 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                }`}
              >
                {connStatus === 'connecting' && !hasConnectedFriend ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <span
                    className={`h-2 w-2 rounded-full ${
                      hasConnectedFriend || connStatus === 'connected'
                        ? 'bg-emerald-400'
                        : connStatus === 'error'
                          ? 'bg-rose-400'
                          : 'bg-sky-400'
                    }`}
                  />
                )}
                <span dir="ltr">{statusText}</span>
              </div>
            )}
          </div>

          {activeRoom && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 rounded-lg border border-orange-500/40 bg-slate-950/80 px-3 py-1.5">
                <span className="text-[11px] text-slate-400">رمز الغرفة:</span>
                <span
                  data-testid="stage-room-code"
                  dir="ltr"
                  className="font-mono-nums text-sm font-extrabold tracking-widest text-orange-300"
                >
                  {activeRoom.roomId}
                </span>
                <button
                  type="button"
                  data-testid="copy-room-code-btn"
                  onClick={() => copyText(activeRoom.roomId, 'code')}
                  aria-label="Copy Code"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800/90 px-2 py-0.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700 hover:text-white cursor-pointer"
                >
                  {copiedKey === 'code' ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span dir="ltr" className="text-emerald-300">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3 text-orange-300" />
                      <span dir="ltr">Copy Code</span>
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={() => copyText(inviteUrl, 'link')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                {copiedKey === 'link' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-sky-400" />
                )}
                <span>{copiedKey === 'link' ? 'تم النسخ' : 'نسخ رابط الدعوة'}</span>
              </button>

              <div
                data-testid="stage-player-count"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-200"
              >
                <Users className="h-3.5 w-3.5 text-sky-400" />
                <span className="font-mono-nums">{activeRoom.players.length} / 5</span>
              </div>
            </div>
          )}
        </div>

        {/* Center Stage: 5 Characters with Top Spotlight & Step-Forward */}
        <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center py-2">
          <div className="mb-3 text-center">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-50">
              اختر شخصيتك على المسرح
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-400">
              البرتقالي في المنتصف · الأحمر والأخضر يساراً · الأزرق والأصفر يميناً
            </p>
          </div>

          {(localError || roomSnap.error) && (
            <div
              role="alert"
              className="mb-3 rounded-lg border border-rose-500/50 bg-rose-950/70 px-4 py-2 text-xs font-semibold text-rose-200"
            >
              {localError || roomSnap.error}
            </div>
          )}

          {/* Theatrical 5-Character Stage Container (forced LTR so Left/Center/Right match literally) */}
          <div
            dir="ltr"
            data-testid="character-stage-grid"
            className="relative w-full rounded-2xl border border-slate-800/90 px-2 pt-3 pb-4 sm:px-5 sm:pt-4 sm:pb-6 shadow-2xl overflow-hidden"
            style={{
              background:
                'linear-gradient(180deg, rgba(6, 11, 21, 0.96) 0%, rgba(12, 22, 39, 0.94) 68%, rgba(20, 34, 58, 0.98) 100%)',
            }}
          >
            {/* Subtle Stage Floor Line & Perspective */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-20 border-t border-slate-700/40"
              style={{
                background:
                  'linear-gradient(180deg, rgba(15, 23, 42, 0.35) 0%, rgba(7, 13, 25, 0.92) 100%)',
              }}
              aria-hidden="true"
            />

            <div
              className="relative z-10 grid grid-cols-5 gap-1.5 sm:gap-3 items-stretch"
              role="radiogroup"
              aria-label="اختيار الشخصية من الخمس شخصيات"
            >
              {stageSlots.map((slot) => {
                const isMine = isLocalStageMode
                  ? slot.selected
                  : slot.ownerClientId !== null && slot.ownerClientId === roomSnap.clientId;
                const isTakenByOther =
                  !isLocalStageMode &&
                  slot.ownerClientId !== null &&
                  slot.ownerClientId !== roomSnap.clientId;
                const sideTag =
                  slot.profile.side === 'center'
                    ? 'Center'
                    : slot.profile.side === 'left'
                      ? 'Left'
                      : 'Right';

                return (
                  <button
                    key={slot.id}
                    type="button"
                    role="radio"
                    aria-checked={isMine}
                    aria-label={`${slot.profile.label} (${slot.profile.arabicLabel}) - ${sideTag}`}
                    data-testid={`stage-char-${slot.id}`}
                    data-character={slot.id}
                    data-side={slot.profile.side}
                    data-selected={slot.selected ? 'true' : 'false'}
                    data-spotlight={slot.spotlightOn ? 'on' : 'off'}
                    data-stepped-forward={slot.steppedForward ? 'true' : 'false'}
                    data-dimmed={slot.dimmed ? 'true' : 'false'}
                    onClick={() => handleSelectStageCharacter(slot.id)}
                    className={`group relative flex h-full flex-col items-center justify-between rounded-xl border px-1 sm:px-1.5 pt-1 pb-2.5 transition-all duration-300 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400 ${
                      slot.selected
                        ? `${CHARACTER_STAGE_RING[slot.id]} bg-slate-900/45 shadow-lg`
                        : 'border-slate-800/70 bg-slate-950/35 hover:border-slate-600/80 hover:bg-slate-900/40'
                    } ${isTakenByOther ? 'cursor-not-allowed' : ''}`}
                  >
                    <StickmanStageFigure
                      profile={slot.profile}
                      selected={slot.selected}
                      isMine={isMine}
                    />

                    {/* Character Label + Owner Tag */}
                    <div className="relative z-10 mt-2 flex flex-col items-center gap-1 w-full">
                      <span
                        className={`text-[11px] sm:text-sm font-extrabold tracking-wide transition-colors ${
                          slot.selected ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                        }`}
                      >
                        {slot.profile.label}
                      </span>

                      <span className="text-[9px] sm:text-[10px] font-medium text-slate-400">
                        {slot.profile.arabicLabel}
                      </span>

                      {slot.selected ? (
                        <span
                          className="mt-0.5 max-w-full truncate whitespace-nowrap rounded-md px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold text-slate-950 shadow-sm"
                          style={{ backgroundColor: slot.profile.color }}
                        >
                          {isMine ? (
                            <>
                              <span className="sm:hidden">أنت</span>
                              <span className="hidden sm:inline">أنت · You</span>
                            </>
                          ) : (
                            slot.ownerName || 'Player'
                          )}
                        </span>
                      ) : (
                        <span className="mt-0.5 whitespace-nowrap rounded-md border border-slate-800 bg-slate-950/80 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-semibold text-slate-500">
                          غير محدد
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer: Players in Room + Start Match CTA */}
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700/70 px-4 py-3 shadow-xl bg-[#0B1424]/95">
          <div className="flex flex-wrap items-center gap-2">
            {isLocalStageMode ? (
              <span className="text-xs text-slate-300">
                اختر أي شخصية لإضاءتها وتقديمها للأمام ثم ابدأ اللعب.
              </span>
            ) : (
              activeRoom?.players.map((p) => {
                const prof = p.selectedCharacter
                  ? STAGE_CHARACTER_PROFILES[p.selectedCharacter]
                  : null;
                return (
                  <div
                    key={p.clientId}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1 text-xs"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{
                        backgroundColor: prof ? prof.color : '#475569',
                      }}
                    />
                    <span className="font-bold text-slate-100">{p.name}</span>
                    {p.isHost && (
                      <span className="text-[10px] font-semibold text-amber-300">(Host)</span>
                    )}
                    <span className="text-[11px] text-slate-400">
                      {prof ? `· ${prof.label}` : '· لم يختر بعد'}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center gap-2">
            {isHost ? (
              <button
                type="button"
                data-start="true"
                data-testid="stage-start-match-btn"
                disabled={!canStart}
                onClick={handleStartFromStage}
                className={`inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-bold shadow-lg transition-all ${
                  canStart
                    ? 'bg-[#FF6B2B] text-slate-950 hover:bg-[#ff7e47] cursor-pointer active:scale-[0.98]'
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                }`}
              >
                <Play className="h-4 w-4 fill-current" />
                <span>بدء المباراة · Start Match</span>
              </button>
            ) : (
              <div className="rounded-lg border border-sky-500/40 bg-sky-950/50 px-4 py-2 text-xs font-semibold text-sky-200">
                {mySelectedCharacter
                  ? 'جاهز · بانتظار المضيف لبدء المباراة...'
                  : 'اختر شخصيتك ثم انتظر بدء المضيف'}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // === VIEW: ENTRY SCREEN / PLAY MODE MENU / LAN / JOIN ROOM ===
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col items-center justify-between px-4 py-6 sm:px-6 sm:py-8 pointer-events-none"
      role="dialog"
      aria-label="شاشة البداية"
    >
      <div className="h-2" aria-hidden="true" />

      <div
        className="pointer-events-auto w-full max-w-lg rounded-2xl border border-slate-700/85 px-6 py-5 sm:px-7 sm:py-6 text-center shadow-2xl"
        style={{ backgroundColor: 'rgba(11, 20, 36, 0.94)' }}
      >
        {/* Custom SVG Emblem: Stickman leaping across OS Window frame */}
        <div className="mx-auto mb-2.5 flex justify-center">
          <svg viewBox="0 0 120 68" className="h-12 w-22" aria-hidden="true">
            <rect
              x="16"
              y="26"
              width="88"
              height="36"
              rx="4"
              fill="#1E293B"
              stroke="#38BDF8"
              strokeWidth="2"
            />
            <rect x="16" y="26" width="88" height="10" rx="3" fill="#0F172A" />
            <rect x="90" y="28" width="10" height="6" rx="1.5" fill="#EF4444" />
            <circle cx="58" cy="14" r="6.5" fill="#0F172A" stroke="#FF6B2B" strokeWidth="3.2" />
            <path
              d="M58 21 L54 32 M56 24 L42 18 M56 24 L74 17 M54 32 L43 44 M54 32 L69 39"
              stroke="#FF6B2B"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <circle cx="84" cy="48" r="4.5" fill="#38BDF8" />
            <path
              d="M84 52 L84 61 M84 55 L76 47 M84 55 L92 47"
              stroke="#38BDF8"
              strokeWidth="2.4"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
        </div>

        <h1 className="text-3xl font-bold tracking-tight text-slate-50">StickOS</h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-300">
          لعبة الستيك مان الفيزيائية التفاعلية داخل سطح مكتب نظام التشغيل
        </p>

        {/* Subview: Main Play Mode Menu (exact ordered options: 1. Play as Cursor, 2. LAN Local Play, 3. Online) */}
        {view === 'menu' && (
          <div className="mt-5 flex flex-col gap-2.5 text-right" data-testid="entry-mode-menu">
            {/* 1. Play as Cursor */}
            <button
              type="button"
              data-testid="mode-play-as-cursor"
              onClick={() => setCursorSoonOpen(true)}
              className="flex w-full items-center justify-between rounded-xl border border-slate-700/80 bg-slate-900/90 px-4 py-3 text-slate-100 transition-all hover:border-orange-400/70 hover:bg-slate-800/90 cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-500/15 text-orange-400">
                  <MousePointer2 className="h-5 w-5" />
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold text-slate-50">Play as Cursor</div>
                  <div className="text-[11px] text-slate-400">اللعب كمؤشر الفأرة</div>
                </div>
              </div>
              <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                soon
              </span>
            </button>

            {/* 2. LAN Local Play */}
            <button
              type="button"
              data-testid="mode-lan-local-play"
              onClick={() => {
                setLocalError(null);
                roomClient.refreshRooms('lan');
                setView('lan-setup');
              }}
              className="flex w-full items-center justify-between rounded-xl border border-slate-700/80 bg-slate-900/90 px-4 py-3 text-slate-100 transition-all hover:border-emerald-400/70 hover:bg-slate-800/90 cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                  <Wifi className="h-5 w-5" />
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold text-slate-50">LAN Local Play</div>
                  <div className="text-[11px] text-slate-400">
                    اللعب المحلي عبر نفس الشبكة أو الجهاز
                  </div>
                </div>
              </div>
              <span className="text-xs font-semibold text-emerald-300">فتح</span>
            </button>

            {/* 3. Online (reveals Create Room & Join Room) */}
            <div className="rounded-xl border border-slate-700/80 bg-slate-900/90 overflow-hidden">
              <button
                type="button"
                data-testid="mode-online"
                aria-expanded={onlineExpanded}
                onClick={() => setOnlineExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between px-4 py-3 text-slate-100 transition-colors hover:bg-slate-800/90 cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
                    <Globe className="h-5 w-5" />
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-slate-50">Online</div>
                    <div className="text-[11px] text-slate-400">
                      إنشاء غرفة أو الانضمام لغرفة أونلاين
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-sky-300">
                  {onlineExpanded ? 'إخفاء' : 'اختيار'}
                </span>
              </button>

              {onlineExpanded && (
                <div
                  data-testid="online-room-actions"
                  className="grid grid-cols-2 gap-2 border-t border-slate-800 bg-slate-950/60 p-3"
                >
                  <button
                    type="button"
                    data-testid="online-create-room-btn"
                    onClick={() => handleCreateRoom('online')}
                    className="flex items-center justify-center gap-2 rounded-lg bg-[#FF6B2B] px-3 py-2.5 text-xs sm:text-sm font-bold text-slate-950 shadow-md transition-colors hover:bg-[#ff7e47] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create Room</span>
                  </button>
                  <button
                    type="button"
                    data-testid="online-join-room-btn"
                    onClick={handleOpenJoinRoom}
                    className="flex items-center justify-center gap-2 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-2.5 text-xs sm:text-sm font-bold text-sky-100 transition-colors hover:bg-sky-500/25 cursor-pointer"
                  >
                    <Users className="h-4 w-4 text-sky-300" />
                    <span>Join Room</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Subview: LAN Local Play Setup */}
        {view === 'lan-setup' && (
          <div className="mt-4 flex flex-col gap-3 text-right" data-testid="lan-setup-panel">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Wifi className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-slate-100">LAN Local Play</h2>
              </div>
              <button
                type="button"
                onClick={() => setView('menu')}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>رجوع</span>
              </button>
            </div>

            {networkInfo && networkInfo.lanUrls.length > 0 && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200">
                <div className="font-semibold">عنوان الشبكة المحلية (LAN):</div>
                <div dir="ltr" className="mt-0.5 font-mono-nums text-[11px] text-emerald-300">
                  {networkInfo.lanUrls[0]}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="lan-host-room-btn"
                onClick={() => handleCreateRoom('lan')}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2.5 text-xs sm:text-sm font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Create LAN Room</span>
              </button>
              <button
                type="button"
                data-testid="lan-quick-local-btn"
                onClick={handleOpenLocalStage}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs sm:text-sm font-bold text-slate-100 hover:bg-slate-700 cursor-pointer"
              >
                <Play className="h-4 w-4 text-orange-400" />
                <span>Local Stage (1 Device)</span>
              </button>
            </div>

            {/* Join LAN Room by code or active LAN room */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">غرف LAN المتاحة</span>
                <button
                  type="button"
                  onClick={() => roomClient.refreshRooms('lan')}
                  className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>تحديث</span>
                </button>
              </div>

              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleJoinRoomByCode(joinCodeInput, 'lan');
                }}
              >
                <input
                  type="text"
                  dir="ltr"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="Room Code"
                  aria-label="LAN Room Code"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono-nums text-xs text-slate-100 placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-emerald-500/50 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-100 hover:bg-emerald-500/30 cursor-pointer"
                >
                  Join
                </button>
              </form>

              {lanRooms.length > 0 ? (
                <div className="mt-2.5 flex flex-col gap-1.5 max-h-28 overflow-y-auto">
                  {lanRooms.map((r) => (
                    <button
                      key={r.roomId}
                      type="button"
                      onClick={() => handleJoinRoomByCode(r.roomId, 'lan')}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs hover:border-emerald-400/60 cursor-pointer"
                    >
                      <span className="font-mono-nums font-bold text-emerald-300">
                        {r.roomId} · {r.hostName}
                      </span>
                      <span className="text-slate-400">{r.playerCount}/5</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-slate-500">
                  لا توجد غرف LAN مفتوحة حالياً — أنشئ غرفة أو أدخل الرمز.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Subview: Online Join Room (PeerJS P2P Cross-Device Connection) */}
        {view === 'online-join' && (
          <div className="mt-4 flex flex-col gap-3 text-right" data-testid="online-join-panel">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-sky-400" />
                <h2 className="text-sm font-bold text-slate-100">Join Room · الانضمام لغرفة</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  roomClient.leaveRoom();
                  setView('menu');
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>رجوع</span>
              </button>
            </div>

            {roomSnap.connectionStatus === 'connecting' && (
              <div
                data-testid="join-connecting-status"
                className="flex items-center justify-center gap-2 rounded-lg border border-amber-500/50 bg-amber-950/50 px-3 py-2 text-xs font-bold text-amber-200"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span dir="ltr">Connecting...</span>
                <span>جاري الاتصال بالغرفة...</span>
              </div>
            )}

            {(localError || roomSnap.error) && (
              <div
                role="alert"
                data-testid="join-room-error"
                className="rounded-lg border border-rose-500/50 bg-rose-950/70 px-3 py-2 text-xs text-rose-200"
              >
                {localError || roomSnap.error}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <label className="text-xs font-semibold text-slate-300">
                اسمك (اختياري)
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => handleSaveName(e.target.value)}
                  placeholder="Player"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </label>

              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleJoinRoomByCode(joinCodeInput, 'online');
                }}
              >
                <input
                  type="text"
                  dir="ltr"
                  data-testid="join-room-code-input"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="أدخل رمز الغرفة (مثلاً K7P4M2)"
                  aria-label="Room Code"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono-nums text-xs text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="join-room-submit-btn"
                  disabled={roomSnap.connectionStatus === 'connecting'}
                  className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 cursor-pointer"
                >
                  {roomSnap.connectionStatus === 'connecting' ? 'Connecting...' : 'انضمام · Join'}
                </button>
              </form>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
              <p className="font-semibold text-slate-300">اتصال مباشر عبر الإنترنت (PeerJS P2P)</p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                اطلب رمز الغرفة من صديقك بعد أن يضغط على Create Room، ثم أدخله هنا للانضمام فوراً من أي جهاز أو شبكة.
              </p>
            </div>
          </div>
        )}

        {/* Touch Controls & Settings Footer Bar */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3.5">
          <div
            className="flex items-center gap-1 rounded-lg border border-slate-700/70 p-1 bg-slate-950/70"
            role="group"
            aria-label="إظهار أو إخفاء أزرار التحكم اللمسية"
          >
            <button
              type="button"
              onClick={() => onToggleTouchControls(false)}
              aria-pressed={!showTouchControls}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                !showTouchControls
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>كمبيوتر</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleTouchControls(true)}
              aria-pressed={showTouchControls}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                showTouchControls
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>هاتف</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="title-settings-btn"
            onClick={onOpenSettings}
            aria-label="الإعدادات"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-bold text-slate-100 hover:bg-slate-700 cursor-pointer"
          >
            <Settings className="h-3.5 w-3.5 text-orange-400" />
            <span>الإعدادات</span>
          </button>
        </div>
      </div>

      <div className="h-2" aria-hidden="true" />

      {/* Play as Cursor -> "soon" Modal */}
      {cursorSoonOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(2, 6, 23, 0.78)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Play as Cursor"
          data-testid="cursor-soon-modal"
        >
          <div
            className="relative w-full max-w-xs rounded-2xl border border-slate-700 p-6 text-center shadow-2xl"
            style={{ backgroundColor: '#0F172A' }}
          >
            <button
              type="button"
              aria-label="Close"
              onClick={() => setCursorSoonOpen(false)}
              className="absolute top-3 left-3 rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/10 text-amber-300">
              <Sparkles className="h-6 w-6" />
            </div>

            <h2 className="text-lg font-bold text-slate-100">Play as Cursor</h2>
            <p className="mt-2 text-2xl font-extrabold tracking-wide text-amber-300">soon</p>
            <p className="mt-1 text-xs text-slate-400">هذا الوضع سيتوفر قريباً</p>

            <button
              type="button"
              data-testid="cursor-soon-close-btn"
              onClick={() => setCursorSoonOpen(false)}
              className="mt-5 w-full rounded-lg bg-[#FF6B2B] px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-[#ff7e47] cursor-pointer"
            >
              إغلاق · Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
