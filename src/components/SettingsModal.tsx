import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  Keyboard,
  Monitor,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Wrench,
  X,
} from 'lucide-react';
import {
  CONTROL_ACTION_DEFINITIONS,
  ControlActionKey,
  formatKeyCode,
  GameSettings,
  MECHANIC_DEFINITIONS,
  MechanicsSettings,
} from '../game/settings';

export type SettingsView = 'menu' | 'controls' | 'mechanics';

interface SettingsModalProps {
  isOpen: boolean;
  initialView?: SettingsView;
  settings: GameSettings;
  showTouchControls: boolean;
  onClose: () => void;
  onUpdateControlBinding: (action: ControlActionKey, codes: string[]) => void;
  onResetControls: () => void;
  onToggleMechanic: (key: keyof MechanicsSettings) => void;
  onToggleTouchControls: (enabled: boolean) => void;
  onOpenLayoutEditor?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialView = 'menu',
  settings,
  showTouchControls,
  onClose,
  onUpdateControlBinding,
  onResetControls,
  onToggleMechanic,
  onToggleTouchControls,
  onOpenLayoutEditor,
}) => {
  const [activeView, setActiveView] = useState<SettingsView>(initialView);
  const [listeningAction, setListeningAction] = useState<ControlActionKey | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveView(initialView);
      setListeningAction(null);
    }
  }, [isOpen, initialView]);

  useEffect(() => {
    if (!isOpen || !listeningAction) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListeningAction(null);
        return;
      }
      onUpdateControlBinding(listeningAction, [e.code]);
      setListeningAction(null);
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isOpen, listeningAction, onUpdateControlBinding]);

  if (!isOpen) return null;

  const handleBackToMenu = () => {
    setListeningAction(null);
    setActiveView('menu');
  };

  const handleCloseModal = () => {
    setListeningAction(null);
    onClose();
  };

  const viewTitle =
    activeView === 'controls'
      ? 'التحكم (Controls)'
      : activeView === 'mechanics'
        ? 'الميكانيكيات (Mechanics)'
        : 'الإعدادات';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
      style={{ backgroundColor: 'rgba(2, 6, 23, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label={viewTitle}
      data-testid="settings-modal"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-700 shadow-2xl"
        style={{ backgroundColor: '#0F172A' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            {activeView !== 'menu' && (
              <button
                type="button"
                data-testid="settings-back-btn"
                onClick={handleBackToMenu}
                aria-label="رجوع إلى الإعدادات"
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1.5 text-xs font-bold text-slate-200 transition-colors hover:bg-slate-700 hover:text-white cursor-pointer"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                <span>رجوع</span>
              </button>
            )}
            {activeView === 'controls' ? (
              <Keyboard className="h-5 w-5 text-orange-400" />
            ) : activeView === 'mechanics' ? (
              <Wrench className="h-5 w-5 text-sky-400" />
            ) : (
              <Settings className="h-5 w-5 text-orange-400" />
            )}
            <h2 className="text-lg font-bold text-slate-50">{viewTitle}</h2>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="إغلاق الإعدادات"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-300 transition-colors hover:bg-slate-700 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Dedicated View Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeView === 'menu' && (
            <div className="space-y-3" data-testid="settings-main-menu">
              <button
                type="button"
                data-testid="settings-nav-controls"
                onClick={() => {
                  setListeningAction(null);
                  setActiveView('controls');
                }}
                className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-700/80 bg-slate-900/80 p-4 text-right transition-colors hover:border-orange-500/60 hover:bg-slate-800/80 cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-orange-500/30 bg-orange-500/15 text-orange-400">
                    <Keyboard className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-100">التحكم (Controls)</div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      إعادة تعيين مفاتيح لوحة المفاتيح وإعدادات أزرار اللمس
                    </p>
                  </div>
                </div>
                <ChevronLeft className="h-5 w-5 shrink-0 text-slate-400" />
              </button>

              <button
                type="button"
                data-testid="settings-nav-mechanics"
                onClick={() => {
                  setListeningAction(null);
                  setActiveView('mechanics');
                }}
                className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-700/80 bg-slate-900/80 p-4 text-right transition-colors hover:border-sky-500/60 hover:bg-slate-800/80 cursor-pointer"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-400">
                    <Wrench className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-100">الميكانيكيات (Mechanics)</div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      تفعيل وتعطيل خيارات وميكانيكيات اللعب
                    </p>
                  </div>
                </div>
                <ChevronLeft className="h-5 w-5 shrink-0 text-slate-400" />
              </button>
            </div>
          )}

          {activeView === 'controls' && (
            <div className="space-y-4" data-testid="settings-controls-view">
              {/* Touch & Layout Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                <button
                  type="button"
                  onClick={() => onToggleTouchControls(!showTouchControls)}
                  className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700 cursor-pointer"
                >
                  {showTouchControls ? (
                    <>
                      <Monitor className="h-4 w-4 text-sky-400" />
                      <span>إخفاء أزرار اللمس</span>
                    </>
                  ) : (
                    <>
                      <Smartphone className="h-4 w-4 text-sky-400" />
                      <span>إظهار أزرار اللمس</span>
                    </>
                  )}
                </button>

                <div className="flex items-center gap-2">
                  {onOpenLayoutEditor && (
                    <button
                      type="button"
                      onClick={() => {
                        handleCloseModal();
                        onOpenLayoutEditor();
                      }}
                      className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-slate-800 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-slate-700 cursor-pointer"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
                      <span>تخصيص أماكن الأزرار</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="reset-controls-btn"
                    onClick={() => {
                      setListeningAction(null);
                      onResetControls();
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>استعادة الافتراضي</span>
                  </button>
                </div>
              </div>

              {/* Keyboard Bindings List */}
              <div className="space-y-2">
                {CONTROL_ACTION_DEFINITIONS.map((def) => {
                  const codes = settings.controls[def.key];
                  const isListening = listeningAction === def.key;
                  const primaryLabel = codes.slice(0, 3).map(formatKeyCode).join(' / ');
                  const extraCount = Math.max(0, codes.length - 3);
                  return (
                    <div
                      key={def.key}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/70 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 text-right">
                        <div className="text-sm font-semibold text-slate-100">{def.label}</div>
                        <div className="text-[11px] text-slate-400">{def.hint}</div>
                      </div>
                      <button
                        type="button"
                        data-testid={`rebind-${def.key}`}
                        onClick={() => setListeningAction(isListening ? null : def.key)}
                        className={`shrink-0 rounded-lg border px-3 py-1.5 font-mono-nums text-xs font-bold transition-colors cursor-pointer ${
                          isListening
                            ? 'border-orange-400 bg-orange-500/20 text-orange-200'
                            : 'border-slate-700 bg-slate-800 text-slate-100 hover:border-slate-500 hover:bg-slate-700'
                        }`}
                      >
                        {isListening
                          ? 'اضغط مفتاحاً... (Esc للإلغاء)'
                          : extraCount > 0
                            ? `${primaryLabel} (+${extraCount})`
                            : primaryLabel}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeView === 'mechanics' && (
            <div className="space-y-3" data-testid="settings-mechanics-view">
              {MECHANIC_DEFINITIONS.map((mech) => {
                const enabled = settings.mechanics[mech.key];
                return (
                  <div
                    key={mech.key}
                    className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
                  >
                    <div className="min-w-0 text-right">
                      <div className="text-sm font-bold text-slate-100">{mech.label}</div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">
                        {mech.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      data-testid={`mechanic-toggle-${mech.key}`}
                      onClick={() => onToggleMechanic(mech.key)}
                      className={`relative flex h-8 w-20 shrink-0 items-center justify-center rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                        enabled
                          ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                          : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {enabled ? 'مفعّل' : 'معطّل'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-900/60 px-5 py-3">
          <div>
            {activeView !== 'menu' && (
              <button
                type="button"
                onClick={handleBackToMenu}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                <span>العودة للإعدادات</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            className="rounded-lg bg-slate-100 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-white cursor-pointer"
          >
            تم
          </button>
        </div>
      </div>
    </div>
  );
};
