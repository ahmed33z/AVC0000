import React from 'react';
import { Monitor, Smartphone, Play, Settings } from 'lucide-react';

import { CHARACTER_ORDER, CHARACTER_VISUAL_PROFILES } from '../game/characterState';
import { CharacterId } from '../game/types';

export type PlayableCharacterId = CharacterId;

interface TitleOverlayProps {
  showTouchControls: boolean;
  selectedCharacter: PlayableCharacterId;
  onSelectCharacter: (char: PlayableCharacterId) => void;
  onToggleTouchControls: (enabled: boolean) => void;
  onOpenSettings: () => void;
  onStart: () => void;
}

const CHARACTER_RING_CLASSES: Record<CharacterId, string> = {
  orange: 'border-orange-400 bg-orange-500/20 text-orange-100',
  red: 'border-red-400 bg-red-500/20 text-red-100',
  blue: 'border-sky-400 bg-sky-500/20 text-sky-100',
  fluid: 'border-emerald-400 bg-emerald-500/20 text-emerald-100',
};

const CHARACTER_OPTIONS = CHARACTER_ORDER.map((id) => {
  const profile = CHARACTER_VISUAL_PROFILES[id];
  return {
    id,
    label: profile.label,
    color: profile.color,
    hollow: profile.headStyle === 'hollow',
    ring: CHARACTER_RING_CLASSES[id],
  };
});

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  showTouchControls,
  selectedCharacter,
  onSelectCharacter,
  onToggleTouchControls,
  onOpenSettings,
  onStart,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col items-center justify-between px-6 py-8 pointer-events-none"
      role="dialog"
      aria-label="شاشة البداية"
    >
      <div className="h-4" aria-hidden="true" />

      {/* Center Negative-Space Title Lockup */}
      <div
        className="pointer-events-auto w-full max-w-lg rounded-xl border border-slate-700/80 px-7 py-6 text-center shadow-2xl"
        style={{ backgroundColor: 'rgba(13, 22, 38, 0.92)' }}
      >
        {/* Custom SVG Emblem: Stickman leaping across OS Window frame */}
        <div className="mx-auto mb-3 flex justify-center">
          <svg
            viewBox="0 0 120 68"
            className="h-14 w-24"
            aria-hidden="true"
          >
            {/* Mini OS window frame */}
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
            {/* Linked-point stickman vaulting above */}
            <circle cx="58" cy="14" r="6.5" fill="#0F172A" stroke="#FF6B2B" strokeWidth="3.2" />
            <path
              d="M58 21 L54 32 M56 24 L42 18 M56 24 L74 17 M54 32 L43 44 M54 32 L69 39"
              stroke="#FF6B2B"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            {/* Co-op partner silhouette */}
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

        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-50">
          StickOS
        </h1>
        <p className="mt-1.5 text-sm text-slate-300 leading-relaxed">
          نموذج أولي تفاعلي بفيزياء النقاط المترابطة داخل سطح مكتب نظام التشغيل
        </p>

        {/* Character Selection Before Starting */}
        <div className="mt-5">
          <p className="mb-2 text-xs font-semibold text-slate-400 text-center">
            اختر الشخصية التي تتحكم بها
          </p>
          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-2"
            role="radiogroup"
            aria-label="اختيار الشخصية"
          >
            {CHARACTER_OPTIONS.map((opt) => {
              const active = selectedCharacter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectCharacter(opt.id)}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? opt.ring
                      : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <span
                    className="h-3.5 w-3.5 rounded-full shadow-sm"
                    style={
                      opt.hollow
                        ? { border: `2.5px solid ${opt.color}`, backgroundColor: 'transparent' }
                        : { backgroundColor: opt.color }
                    }
                    aria-hidden="true"
                  />
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Touch Controls Preference Before Starting */}
        <div className="mt-4 text-right">
          <p className="mb-2 text-xs font-semibold text-slate-400 text-center">
            وضع أزرار التحكم على الشاشة
          </p>
          <div
            className="grid grid-cols-2 gap-2 rounded-lg p-1.5 border border-slate-700/70"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.9)' }}
            role="group"
            aria-label="إظهار أو إخفاء أزرار التحكم اللمسية"
          >
            <button
              type="button"
              onClick={() => onToggleTouchControls(false)}
              aria-pressed={!showTouchControls}
              className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                !showTouchControls
                  ? 'bg-slate-100 text-slate-900 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Monitor className="h-4 w-4 shrink-0" />
              <span>إخفاء (للكمبيوتر)</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleTouchControls(true)}
              aria-pressed={showTouchControls}
              className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                showTouchControls
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              <Smartphone className="h-4 w-4 shrink-0" />
              <span>إظهار (للهاتف)</span>
            </button>
          </div>
        </div>

        {/* Primary Start & Settings Actions */}
        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="inline-flex flex-1 items-center justify-center gap-2.5 rounded-lg bg-[#FF6B2B] px-6 py-3 text-base font-bold text-slate-950 shadow-lg transition-transform hover:bg-[#ff7e47] active:scale-[0.98] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
          >
            <Play className="h-5 w-5 fill-current" />
            <span>بدء اللعب</span>
          </button>

          <button
            type="button"
            data-testid="title-settings-btn"
            onClick={onOpenSettings}
            aria-label="الإعدادات"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800/90 px-4 py-3 text-sm font-bold text-slate-100 shadow-lg transition-colors hover:bg-slate-700 hover:text-white cursor-pointer"
          >
            <Settings className="h-4 w-4 text-orange-400" />
            <span>الإعدادات</span>
          </button>
        </div>
      </div>

      <div className="h-4" aria-hidden="true" />
    </div>
  );
};
