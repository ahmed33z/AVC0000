import React, { useRef } from 'react';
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
  Hand,
  Sword,
  Swords,
  Users,
  Smartphone,
  Monitor,
} from 'lucide-react';
import { HudSnapshot } from '../game/types';

export type TouchActionKey =
  | 'left'
  | 'right'
  | 'jump'
  | 'interact'
  | 'pickThrow'
  | 'attack'
  | 'coop';

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  showTouchControls: boolean;
  onToggleMute: () => void;
  onPauseToggle: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onToggleTouchControls: (enabled: boolean) => void;
  onTouchInput: (key: TouchActionKey, pressed: boolean) => void;
  onTouchAim?: (x: number, y: number) => void;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  muted,
  showTouchControls,
  onToggleMute,
  onPauseToggle,
  onRestart,
  onReturnTitle,
  onToggleTouchControls,
  onTouchInput,
  onTouchAim,
}) => {
  const pickThrowOriginRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  if (hud.phase === 'title') {
    return null;
  }

  const bindTouch = (key: TouchActionKey) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (key === 'pickThrow') {
        pickThrowOriginRef.current = { x: e.clientX, y: e.clientY, active: true };
        onTouchAim?.(0, 0);
      }
      onTouchInput(key, true);
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (key !== 'pickThrow' || !pickThrowOriginRef.current.active) return;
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
      if (key === 'pickThrow') {
        pickThrowOriginRef.current.active = false;
      }
      onTouchInput(key, false);
      if (key === 'pickThrow') {
        onTouchAim?.(0, 0);
      }
    },
    onPointerCancel: () => {
      if (key === 'pickThrow') {
        pickThrowOriginRef.current.active = false;
        onTouchAim?.(0, 0);
      }
      onTouchInput(key, false);
    },
  });

  return (
    <div className="fixed inset-0 z-10 pointer-events-none">
      {/* Top Perimeter HUD Bar (compact corner clusters, >=85% playfield clear) */}
      <div className="flex items-start justify-between p-3 sm:p-4 gap-3">
        {/* Live OS State Cluster */}
        <div
          className="pointer-events-auto flex items-center gap-4 rounded-lg border border-slate-700/70 px-3.5 py-2 text-slate-100 shadow-lg"
          style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
        >
          <div className="flex items-baseline gap-1.5">
            <span className="text-[11px] font-semibold text-slate-400">نوافذ مفتوحة</span>
            <span
              data-testid="open-windows-count"
              className="font-mono-nums text-lg font-bold text-orange-400"
            >
              {hud.openWindows}
            </span>
          </div>

          <span className="h-4 w-px bg-slate-700" aria-hidden="true" />

          <div className="hidden sm:flex items-baseline gap-1.5">
            <span className="text-[11px] font-semibold text-slate-400">مغلقة بـ X</span>
            <span
              data-testid="closed-windows-count"
              className="font-mono-nums text-lg font-bold text-emerald-400"
            >
              {hud.closedTotal}
            </span>
          </div>

          <span className="hidden sm:block h-4 w-px bg-slate-700" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-400">الصحة</span>
            <div className="h-2 w-16 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-150 ${
                  hud.hp > 40 ? 'bg-emerald-400' : 'bg-rose-500'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100))}%` }}
              />
            </div>
            <span
              data-testid="player-hp"
              className={`font-mono-nums text-sm font-bold ${
                hud.hp > 40 ? 'text-slate-100' : 'text-rose-400'
              }`}
            >
              {hud.hp}
            </span>
          </div>
        </div>

        {/* Top Utility Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
            title="الصوت [M]"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700/80 text-slate-200 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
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
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700/80 text-slate-200 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
          >
            <RotateCcw className="h-4 w-4" />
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
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700/80 text-slate-200 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
            style={{ backgroundColor: 'rgba(11, 19, 32, 0.86)' }}
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Optional On-Screen Mobile Touch Controls */}
      {showTouchControls && hud.phase === 'playing' && (
        <div
          data-testid="touch-controls-overlay"
          className="fixed inset-x-0 bottom-16 z-20 flex items-end justify-between px-4 sm:px-6 pointer-events-none"
        >
          {/* Left Side in DOM -> Visually Right in RTL: Action Cluster, or let's keep explicit dir="ltr" so Movement is Left and Actions are Right */}
          <div dir="ltr" className="flex w-full items-end justify-between">
            {/* Movement D-Pad */}
            <div className="pointer-events-auto flex items-center gap-2.5">
              <button
                type="button"
                aria-label="تحرك لليسار"
                {...bindTouch('left')}
                className="flex h-14 w-14 items-center justify-center rounded-xl border border-slate-500/60 text-slate-100 active:scale-95 active:bg-slate-700/90 shadow-lg"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
              >
                <ArrowLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                aria-label="تحرك لليمين"
                {...bindTouch('right')}
                className="flex h-14 w-14 items-center justify-center rounded-xl border border-slate-500/60 text-slate-100 active:scale-95 active:bg-slate-700/90 shadow-lg"
                style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
              >
                <ArrowRight className="h-6 w-6" />
              </button>
            </div>

            {/* Action Buttons (separated: Interact, Pick/Throw Sword, Unified Attack/Dash, Co-op, Jump) */}
            <div className="pointer-events-auto grid grid-cols-3 gap-2">
              <button
                type="button"
                aria-label="قفز تعاوني"
                {...bindTouch('coop')}
                className="flex h-13 w-14 flex-col items-center justify-center rounded-xl border border-sky-400/70 text-sky-200 active:scale-95 shadow-lg"
                style={{ backgroundColor: 'rgba(14, 48, 78, 0.84)' }}
              >
                <Users className="h-5 w-5" />
                <span className="text-[10px] font-bold">تعاون</span>
              </button>
              <button
                type="button"
                aria-label="التقاط أو رمي السيف"
                {...bindTouch('pickThrow')}
                className="flex h-13 w-14 flex-col items-center justify-center rounded-xl border border-slate-400/80 text-slate-100 active:scale-95 shadow-lg"
                style={{ backgroundColor: 'rgba(30, 41, 59, 0.88)' }}
              >
                <Sword className="h-5 w-5" />
                <span className="text-[10px] font-bold">التقاط/رمي</span>
              </button>
              <button
                type="button"
                aria-label="تفاعل مع النوافذ"
                {...bindTouch('interact')}
                className="flex h-13 w-14 flex-col items-center justify-center rounded-xl border border-emerald-400/80 text-emerald-100 active:scale-95 shadow-lg"
                style={{ backgroundColor: 'rgba(12, 62, 52, 0.88)' }}
              >
                <Hand className="h-5 w-5" />
                <span className="text-[10px] font-bold">تفاعل</span>
              </button>
              <button
                type="button"
                aria-label="هجوم واندفاع"
                {...bindTouch('attack')}
                className="col-span-2 flex h-14 flex-col items-center justify-center rounded-xl border border-rose-400/80 text-rose-100 active:scale-95 shadow-lg"
                style={{ backgroundColor: 'rgba(88, 22, 34, 0.88)' }}
              >
                <Swords className="h-5 w-5" />
                <span className="text-[10px] font-bold">هجوم/اندفاع</span>
              </button>
              <button
                type="button"
                aria-label="قفز"
                {...bindTouch('jump')}
                className="flex h-14 w-14 flex-col items-center justify-center rounded-xl border border-orange-400/90 text-slate-950 active:scale-95 shadow-lg"
                style={{ backgroundColor: 'rgba(255, 107, 43, 0.92)' }}
              >
                <ArrowUp className="h-6 w-6" />
                <span className="text-[10px] font-bold">قفز</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {hud.phase === 'paused' && (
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

            {/* Touch Controls Switch inside Pause */}
            <div className="mt-4">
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
