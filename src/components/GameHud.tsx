import React, { useEffect, useRef, useState } from 'react';
import {
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Play,
  Home,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Hand,
  Sword,
  Swords,
  Users,
  Smartphone,
  Monitor,
  SlidersHorizontal,
  Settings,
  Check,
  X,
  Cpu,
} from 'lucide-react';
import {
  CHARACTER_ORDER,
  getCharacterVisualProfile,
} from '../game/characterState';
import { CPU_HIGH_LOAD_THRESHOLD } from '../game/systemCpu';
import { HudSnapshot, StageCharacterId, TouchActionKey } from '../game/types';
import { PlayableCharacterId } from './TitleOverlay';

export type { TouchActionKey };

type ButtonOffsets = Record<TouchActionKey, { x: number; y: number }>;

const TOUCH_LAYOUT_STORAGE_KEY = 'stickos_touch_layout_v1';

const DEFAULT_OFFSETS: ButtonOffsets = {
  left: { x: 0, y: 0 },
  down: { x: 0, y: 0 },
  right: { x: 0, y: 0 },
  jump: { x: 0, y: 0 },
  interact: { x: 0, y: 0 },
  pickThrow: { x: 0, y: 0 },
  attack: { x: 0, y: 0 },
  coop: { x: 0, y: 0 },
};

function loadSavedOffsets(): ButtonOffsets {
  try {
    const raw = localStorage.getItem(TOUCH_LAYOUT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OFFSETS };
    const parsed = JSON.parse(raw) as Partial<ButtonOffsets>;
    return {
      left: parsed.left ?? { x: 0, y: 0 },
      down: parsed.down ?? { x: 0, y: 0 },
      right: parsed.right ?? { x: 0, y: 0 },
      jump: parsed.jump ?? { x: 0, y: 0 },
      interact: parsed.interact ?? { x: 0, y: 0 },
      pickThrow: parsed.pickThrow ?? { x: 0, y: 0 },
      attack: parsed.attack ?? { x: 0, y: 0 },
      coop: parsed.coop ?? { x: 0, y: 0 },
    };
  } catch {
    return { ...DEFAULT_OFFSETS };
  }
}

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  showTouchControls: boolean;
  activeCharacter: PlayableCharacterId;
  availableCharacters?: StageCharacterId[];
  layoutEditorSignal?: number;
  layoutResetSignal?: number;
  onLayoutEditorActiveChange?: (active: boolean) => void;
  onSelectCharacter: (char: PlayableCharacterId) => void;
  onToggleMute: () => void;
  onPauseToggle: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onToggleTouchControls: (enabled: boolean) => void;
  onOpenSettings: () => void;
  onTouchInput: (key: TouchActionKey, pressed: boolean) => void;
  onTouchAim?: (x: number, y: number) => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  muted,
  showTouchControls,
  activeCharacter,
  availableCharacters,
  layoutEditorSignal = 0,
  layoutResetSignal = 0,
  onLayoutEditorActiveChange,
  onSelectCharacter,
  onToggleMute,
  onPauseToggle,
  onRestart,
  onReturnTitle,
  onToggleTouchControls,
  onOpenSettings,
  onTouchInput,
  onTouchAim,
}) => {
  const pickThrowOriginRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const [savedOffsets, setSavedOffsets] = useState<ButtonOffsets>(() => loadSavedOffsets());
  const [draftOffsets, setDraftOffsets] = useState<ButtonOffsets>(() => loadSavedOffsets());
  const [isCustomizingLayout, setIsCustomizingLayout] = useState<boolean>(false);

  const dragStateRef = useRef<{
    key: TouchActionKey | null;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    key: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  useEffect(() => {
    onLayoutEditorActiveChange?.(isCustomizingLayout);
  }, [isCustomizingLayout, onLayoutEditorActiveChange]);

  useEffect(() => {
    if (layoutEditorSignal > 0) {
      setDraftOffsets({ ...savedOffsets });
      if (!showTouchControls) {
        onToggleTouchControls(true);
      }
      setIsCustomizingLayout(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutEditorSignal]);

  useEffect(() => {
    if (layoutResetSignal > 0) {
      const defaults = { ...DEFAULT_OFFSETS };
      setSavedOffsets(defaults);
      setDraftOffsets(defaults);
      try {
        localStorage.removeItem(TOUCH_LAYOUT_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
    }
  }, [layoutResetSignal]);

  useEffect(() => {
    const releaseAllTouch = () => {
      pickThrowOriginRef.current.active = false;
      (['left', 'down', 'right', 'jump', 'interact', 'pickThrow', 'attack', 'coop'] as TouchActionKey[]).forEach(
        (k) => onTouchInput(k, false)
      );
      onTouchAim?.(0, 0);
    };
    if (hud.phase !== 'playing' || isCustomizingLayout) {
      releaseAllTouch();
    }
    window.addEventListener('blur', releaseAllTouch);
    return () => {
      window.removeEventListener('blur', releaseAllTouch);
    };
  }, [hud.phase, isCustomizingLayout, onTouchInput, onTouchAim]);

  if (hud.phase === 'title' && !isCustomizingLayout) {
    return null;
  }

  const activeOffsets = isCustomizingLayout ? draftOffsets : savedOffsets;

  const openLayoutEditor = () => {
    setDraftOffsets({ ...savedOffsets });
    if (!showTouchControls) {
      onToggleTouchControls(true);
    }
    setIsCustomizingLayout(true);
  };

  const saveLayoutEditor = () => {
    setSavedOffsets({ ...draftOffsets });
    try {
      localStorage.setItem(TOUCH_LAYOUT_STORAGE_KEY, JSON.stringify(draftOffsets));
    } catch {
      // ignore storage quota errors
    }
    setIsCustomizingLayout(false);
  };

  const resetLayoutEditor = () => {
    setDraftOffsets({ ...DEFAULT_OFFSETS });
  };

  const cancelLayoutEditor = () => {
    setDraftOffsets({ ...savedOffsets });
    setIsCustomizingLayout(false);
  };

  const bindTouch = (key: TouchActionKey) => {
    if (isCustomizingLayout) {
      return {
        onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          dragStateRef.current = {
            key,
            startX: e.clientX,
            startY: e.clientY,
            originX: draftOffsets[key].x,
            originY: draftOffsets[key].y,
          };
        },
        onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
          if (dragStateRef.current.key !== key) return;
          const dx = e.clientX - dragStateRef.current.startX;
          const dy = e.clientY - dragStateRef.current.startY;
          setDraftOffsets((prev) => ({
            ...prev,
            [key]: {
              x: Math.round(dragStateRef.current.originX + dx),
              y: Math.round(dragStateRef.current.originY + dy),
            },
          }));
        },
        onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
          e.preventDefault();
          if (dragStateRef.current.key === key) {
            dragStateRef.current.key = null;
          }
        },
        onPointerCancel: () => {
          if (dragStateRef.current.key === key) {
            dragStateRef.current.key = null;
          }
        },
      };
    }

    return {
      tabIndex: -1,
      onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
      },
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.currentTarget.blur();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        if (key === 'pickThrow' || key === 'attack') {
          pickThrowOriginRef.current = { x: e.clientX, y: e.clientY, active: true };
          onTouchAim?.(0, 0);
        }
        onTouchInput(key, true);
      },
      onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
        if ((key !== 'pickThrow' && key !== 'attack') || !pickThrowOriginRef.current.active) return;
        const dx = e.clientX - pickThrowOriginRef.current.x;
        const dy = e.clientY - pickThrowOriginRef.current.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 12) {
          onTouchAim?.(dx / dist, dy / dist);
        } else {
          onTouchAim?.(0, 0);
        }
      },
      onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        if (key === 'pickThrow' || key === 'attack') {
          pickThrowOriginRef.current.active = false;
        }
        onTouchInput(key, false);
        if (key === 'pickThrow' || key === 'attack') {
          onTouchAim?.(0, 0);
        }
      },
      onPointerCancel: () => {
        if (key === 'pickThrow' || key === 'attack') {
          pickThrowOriginRef.current.active = false;
          onTouchAim?.(0, 0);
        }
        onTouchInput(key, false);
      },
      onLostPointerCapture: () => {
        if (key === 'pickThrow' || key === 'attack') {
          pickThrowOriginRef.current.active = false;
          onTouchAim?.(0, 0);
        }
        onTouchInput(key, false);
      },
    };
  };

  const offsetStyle = (key: TouchActionKey, bg: string): React.CSSProperties => ({
    backgroundColor: bg,
    transform: `translate(${activeOffsets[key].x}px, ${activeOffsets[key].y}px)`,
    touchAction: 'none',
  });

  const dragRing = isCustomizingLayout
    ? 'ring-2 ring-amber-400/90 cursor-grab active:cursor-grabbing'
    : 'active:scale-95';

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Top Perimeter HUD Bar (compact corner clusters, >=85% playfield clear) */}
      {hud.phase !== 'title' && (
        <div className="flex items-start justify-between p-2 sm:p-4 gap-2 sm:gap-3">
        <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Live OS State Cluster */}
          <div
            className="pointer-events-auto flex items-center gap-2.5 sm:gap-4 rounded-lg border border-slate-700/70 px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-slate-100 shadow-lg"
            style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
          >
          <div className="flex items-baseline gap-1 sm:gap-1.5 whitespace-nowrap">
            <span className="text-[10px] sm:text-[11px] font-semibold text-slate-400">نوافذ مفتوحة</span>
            <span
              data-testid="open-windows-count"
              className="font-mono-nums text-base sm:text-lg font-bold text-orange-400"
            >
              {hud.openWindows}
            </span>
          </div>

          <span className="h-4 w-px bg-slate-700 shrink-0" aria-hidden="true" />

          <div className="hidden sm:flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-[11px] font-semibold text-slate-400">مغلقة بـ X</span>
            <span
              data-testid="closed-windows-count"
              className="font-mono-nums text-lg font-bold text-emerald-400"
            >
              {hud.closedTotal}
            </span>
          </div>

          <span className="hidden sm:block h-4 w-px bg-slate-700 shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-1.5 sm:gap-2 whitespace-nowrap">
            <span className="text-[10px] sm:text-[11px] font-semibold text-slate-400">الصحة</span>
            <div className="h-2 w-12 sm:w-16 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-150 ${
                  hud.hp > 40 ? 'bg-emerald-400' : 'bg-rose-500'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100))}%` }}
              />
            </div>
            <span
              data-testid="player-hp"
              className={`font-mono-nums text-xs sm:text-sm font-bold ${
                hud.hp > 40 ? 'text-slate-100' : 'text-rose-400'
              }`}
            >
              {hud.hp}
            </span>
          </div>
          </div>

          {/* Live Character Control Switcher (1 / 2 / 3 or Tab) */}
          <div
            className="pointer-events-auto flex items-center gap-1 rounded-lg border border-slate-700/70 p-1 shadow-lg"
            style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
            role="group"
            aria-label="تبديل الشخصية"
          >
            {(availableCharacters && availableCharacters.length > 0
              ? availableCharacters
              : CHARACTER_ORDER
            ).map((id, idx) => {
              const profile = getCharacterVisualProfile(id);
              const ch = {
                id,
                key: String(idx + 1),
                label: profile.label,
                color: profile.color,
                hollow: profile.headStyle === 'hollow',
              };
              const isActive = activeCharacter === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectCharacter(ch.id);
                  }}
                  aria-label={`${ch.label} ${ch.key}`}
                  aria-pressed={isActive}
                  title={`${ch.label} (${ch.key})`}
                  className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-slate-100 text-slate-950 shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={
                      ch.hollow
                        ? { border: `2px solid ${ch.color}`, backgroundColor: 'transparent' }
                        : { backgroundColor: ch.color }
                    }
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">{ch.label}</span>
                  <span className="font-mono-nums opacity-60">{ch.key}</span>
                </button>
              );
            })}
          </div>

          {/* Persistent Top Live CPU Usage Indicator */}
          {(() => {
            const cpuPct = Math.round(hud.cpuUsage ?? 10);
            const isHighCpu = cpuPct > CPU_HIGH_LOAD_THRESHOLD;
            const isElevatedCpu = cpuPct >= 22 && !isHighCpu;
            const cpuValueColor = isHighCpu
              ? 'text-rose-400'
              : isElevatedCpu
                ? 'text-amber-400'
                : 'text-emerald-400';
            const cpuBorderColor = isHighCpu
              ? 'border-rose-500/60'
              : isElevatedCpu
                ? 'border-amber-500/50'
                : 'border-slate-700/70';
            return (
              <div
                dir="ltr"
                data-testid="top-cpu-indicator"
                aria-label={`CPU: ${cpuPct}%`}
                className={`pointer-events-auto lg:mx-auto flex items-center gap-1.5 rounded-lg border ${cpuBorderColor} px-2.5 py-1.5 sm:px-3 sm:py-1.5 text-slate-100 shadow-lg whitespace-nowrap`}
                style={{ backgroundColor: 'rgba(11, 19, 32, 0.88)' }}
              >
                <Cpu className={`h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 ${cpuValueColor}`} aria-hidden="true" />
                <span className="text-[11px] sm:text-xs font-semibold text-slate-400">CPU:</span>
                <span
                  data-testid="top-cpu-value"
                  className={`font-mono-nums text-xs sm:text-sm font-bold ${cpuValueColor}`}
                >
                  {cpuPct}%
                </span>
              </div>
            );
          })()}
        </div>

        {/* Top Utility Controls */}
        <div className="pointer-events-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
            title="الصوت [M]"
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg border border-slate-700/80 text-slate-200 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            aria-label="إعادة ضبط سطح المكتب"
            title="إعادة [R]"
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg border border-slate-700/80 text-slate-200 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            data-testid="open-settings-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            aria-label="الإعدادات"
            title="الإعدادات"
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg border border-slate-700/80 text-slate-200 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPauseToggle();
            }}
            aria-label="إيقاف مؤقت"
            title="إيقاف مؤقت [P / Esc]"
            className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg border border-slate-700/80 text-slate-200 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
        </div>
      )}

      {/* Layout Editor Top Controls (shown only while actively customizing inside Settings) */}
      {isCustomizingLayout && (
        <div className="fixed inset-x-0 top-16 z-40 flex justify-center px-4 pointer-events-none">
          <div
            className="pointer-events-auto flex items-center gap-2 rounded-xl border border-amber-400/50 px-3 py-2 shadow-2xl"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.94)' }}
          >
            <button
              type="button"
              onClick={saveLayoutEditor}
              className="flex items-center gap-1.5 rounded-lg bg-[#FF6B2B] px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-[#ff7e47] cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>حفظ</span>
            </button>
            <button
              type="button"
              onClick={resetLayoutEditor}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>افتراضي</span>
            </button>
            <button
              type="button"
              onClick={cancelLayoutEditor}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>إلغاء</span>
            </button>
          </div>
        </div>
      )}

      {/* Optional On-Screen Mobile Touch Controls */}
      {((showTouchControls && hud.phase === 'playing') || isCustomizingLayout) && (
        <div
          data-testid="touch-controls-overlay"
          className={`fixed inset-x-0 bottom-16 ${
            isCustomizingLayout ? 'z-40' : 'z-20'
          } flex items-end justify-between px-3 sm:px-6 pointer-events-none`}
        >
          <div dir="ltr" className="flex w-full items-end justify-between">
            {/* Movement D-Pad: Left & Right on same horizontal level with gapWidth < buttonWidth, Down centered below gap */}
            <div className="pointer-events-auto flex flex-col items-center gap-1.5">
              <div className="flex items-center gap-7 sm:gap-9">
                <button
                  type="button"
                  data-testid="touch-left"
                  aria-label="تحرك لليسار"
                  {...bindTouch('left')}
                  className={`flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-xl border border-slate-500/60 text-slate-100 active:bg-slate-700/90 shadow-lg ${dragRing}`}
                  style={offsetStyle('left', 'rgba(15, 23, 42, 0.78)')}
                >
                  <ArrowLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  data-testid="touch-right"
                  aria-label="تحرك لليمين"
                  {...bindTouch('right')}
                  className={`flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-xl border border-slate-500/60 text-slate-100 active:bg-slate-700/90 shadow-lg ${dragRing}`}
                  style={offsetStyle('right', 'rgba(15, 23, 42, 0.78)')}
                >
                  <ArrowRight className="h-6 w-6" />
                </button>
              </div>
              <button
                type="button"
                data-testid="touch-down"
                aria-label="نزول / تعلق"
                {...bindTouch('down')}
                className={`flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border border-amber-400/70 text-amber-100 active:bg-slate-700/90 shadow-lg ${dragRing}`}
                style={offsetStyle('down', 'rgba(15, 23, 42, 0.84)')}
              >
                <ArrowDown className="h-5 w-5 sm:h-6 sm:w-6" />
              </button>
            </div>

            {/* Restored Action Cluster:
                Row 1 (Top):    [ empty  | Co-op    | Pick/Throw ]
                Row 2 (Bottom): [ Attack | Interact | Jump       ] */}
            <div className="pointer-events-auto grid grid-cols-3 gap-1.5 sm:gap-2">
              <div aria-hidden="true" />
              <button
                type="button"
                aria-label="قفز تعاوني"
                {...bindTouch('coop')}
                className={`flex h-11 w-12 sm:h-13 sm:w-14 flex-col items-center justify-center rounded-xl border border-sky-400/70 text-sky-200 shadow-lg ${dragRing}`}
                style={offsetStyle('coop', 'rgba(14, 48, 78, 0.84)')}
              >
                <Users className="h-4 w-4 sm:h-5 sm:w-5" />
                <span className="text-[9px] sm:text-[10px] font-bold">تعاون</span>
              </button>
              <button
                type="button"
                aria-label="التقاط أو رمي السيف"
                {...bindTouch('pickThrow')}
                className={`flex h-11 w-12 sm:h-13 sm:w-14 flex-col items-center justify-center rounded-xl border border-slate-400/80 text-slate-100 shadow-lg px-0.5 ${dragRing}`}
                style={offsetStyle('pickThrow', 'rgba(30, 41, 59, 0.88)')}
              >
                <Sword className="h-4 w-4 sm:h-5 sm:w-5" />
                <span className="text-[8px] sm:text-[10px] font-bold tracking-tighter leading-none">التقاط/رمي</span>
              </button>

              <button
                type="button"
                aria-label="هجوم واندفاع"
                {...bindTouch('attack')}
                className={`flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border border-rose-400/80 text-rose-100 shadow-lg ${dragRing}`}
                style={offsetStyle('attack', 'rgba(88, 22, 34, 0.88)')}
              >
                <Swords className="h-4 w-4 sm:h-5 sm:w-5" />
                <span className="text-[9px] sm:text-[10px] font-bold">هجوم</span>
              </button>
              <button
                type="button"
                aria-label="تفاعل مع النوافذ"
                {...bindTouch('interact')}
                className={`flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border border-emerald-400/80 text-emerald-100 shadow-lg ${dragRing}`}
                style={offsetStyle('interact', 'rgba(12, 62, 52, 0.88)')}
              >
                <Hand className="h-4 w-4 sm:h-5 sm:w-5" />
                <span className="text-[9px] sm:text-[10px] font-bold">تفاعل</span>
              </button>
              <button
                type="button"
                aria-label="قفز"
                {...bindTouch('jump')}
                className={`flex h-12 w-12 sm:h-14 sm:w-14 flex-col items-center justify-center rounded-xl border border-orange-400/90 text-slate-950 shadow-lg ${dragRing}`}
                style={offsetStyle('jump', 'rgba(255, 107, 43, 0.92)')}
              >
                <ArrowUp className="h-5 w-5 sm:h-6 sm:w-6" />
                <span className="text-[9px] sm:text-[10px] font-bold">قفز</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause / Settings Modal */}
      {hud.phase === 'paused' && !isCustomizingLayout && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(2, 6, 23, 0.68)' }}
          role="dialog"
          aria-label="إيقاف مؤقت"
        >
          <div
            className="w-full max-w-sm rounded-xl border border-slate-700 p-6 shadow-2xl text-center"
            style={{ backgroundColor: '#0F172A' }}
          >
            <h2 className="text-2xl font-bold text-slate-50">إيقاف مؤقت</h2>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3">
                <div className="text-xs text-slate-400">نوافذ مفتوحة</div>
                <div className="font-mono-nums mt-0.5 text-xl font-bold text-orange-400">
                  {hud.openWindows}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3">
                <div className="text-xs text-slate-400">أُغلقت بـ X</div>
                <div className="font-mono-nums mt-0.5 text-xl font-bold text-emerald-400">
                  {hud.closedTotal}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/80 p-3">
                <div className="text-xs text-slate-400">الصحة</div>
                <div className="font-mono-nums mt-0.5 text-xl font-bold text-sky-400">
                  {hud.hp}
                </div>
              </div>
            </div>

            {/* Touch Controls, Layout Customization & Full Settings */}
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={onOpenSettings}
                data-testid="pause-settings-btn"
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-orange-500/40 bg-slate-800/90 px-4 py-2.5 text-xs font-bold text-orange-200 hover:bg-slate-800 cursor-pointer"
              >
                <Settings className="h-4 w-4 text-orange-400" />
                <span>الإعدادات (التحكم والأزرار والميكانيكيات)</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleTouchControls(!showTouchControls)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                {showTouchControls ? (
                  <>
                    <Monitor className="h-4 w-4 text-sky-400" />
                    <span>إخفاء أزرار التحكم اللمسية</span>
                  </>
                ) : (
                  <>
                    <Smartphone className="h-4 w-4 text-sky-400" />
                    <span>إظهار أزرار التحكم اللمسية</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={openLayoutEditor}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-amber-500/40 bg-slate-800/80 px-4 py-2.5 text-xs font-semibold text-amber-200 hover:bg-slate-800 cursor-pointer"
              >
                <SlidersHorizontal className="h-4 w-4 text-amber-400" />
                <span>تخصيص أماكن الأزرار</span>
              </button>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onPauseToggle}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#FF6B2B] px-4 py-3 text-sm font-bold text-slate-950 hover:bg-[#ff7e47] cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>متابعة اللعب</span>
              </button>
              <button
                type="button"
                onClick={onRestart}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-100 hover:bg-slate-700 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة تشغيل سطح المكتب</span>
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-800 px-4 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-800/60 cursor-pointer"
              >
                <Home className="h-4 w-4" />
                <span>العودة لشاشة البداية</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

