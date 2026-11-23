export type ControlActionKey =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'jump'
  | 'attack'
  | 'pickThrow'
  | 'interact'
  | 'coop';

export type ControlBindings = Record<ControlActionKey, string[]>;

export interface MechanicsSettings {
  allowAttackButtonSwordThrow: boolean;
  cursorEnabled: boolean;
}

export interface GameSettings {
  controls: ControlBindings;
  mechanics: MechanicsSettings;
}

export interface ControlActionDefinition {
  key: ControlActionKey;
  label: string;
  hint: string;
}

export interface MechanicDefinition {
  key: keyof MechanicsSettings;
  label: string;
  description: string;
}

export const SETTINGS_STORAGE_KEY = 'stickos_game_settings_v1';

export const DEFAULT_CONTROL_BINDINGS: ControlBindings = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  jump: ['Space', 'ArrowUp', 'KeyW'],
  attack: ['KeyF', 'KeyJ', 'KeyX', 'KeyZ', 'ShiftLeft', 'ShiftRight', 'KeyK'],
  pickThrow: ['KeyG', 'KeyV', 'KeyH'],
  interact: ['KeyE', 'Enter'],
  coop: ['KeyC', 'KeyQ'],
};

export const DEFAULT_MECHANICS_SETTINGS: MechanicsSettings = {
  allowAttackButtonSwordThrow: true,
  cursorEnabled: true,
};

export const CONTROL_ACTION_DEFINITIONS: ControlActionDefinition[] = [
  { key: 'left', label: 'التحرك لليسار', hint: 'المشي والجري نحو اليسار' },
  { key: 'right', label: 'التحرك لليمين', hint: 'المشي والجري نحو اليمين' },
  { key: 'up', label: 'أعلى / تصويب علوي', hint: 'التصويب للأعلى أو التسلق قرب الحافة' },
  { key: 'down', label: 'أسفل / إفلات التعلق', hint: 'النزول أو ترك التعلق بالجدار والحافة بسلاسة' },
  { key: 'jump', label: 'قفز', hint: 'القفز والقفز من الجدران والصعود من التعلق' },
  { key: 'attack', label: 'هجوم (Attack)', hint: 'الضرب والاندفاع (والرمي بالضغط المطوّل إن كان مفعّلاً)' },
  { key: 'pickThrow', label: 'التقاط / رمي (Grab/Throw)', hint: 'التقاط السيف أو رميه بالتصويب والتفاعل مع الحواجز' },
  { key: 'interact', label: 'تفاعل', hint: 'فتح وإغلاق وتصغير النوافذ وشريط المهام' },
  { key: 'coop', label: 'قفز تعاوني', hint: 'دفع تعاوني للأعلى للشخصيات المتوافقة' },
];

export const MECHANIC_DEFINITIONS: MechanicDefinition[] = [
  {
    key: 'allowAttackButtonSwordThrow',
    label: 'رمي السيف عبر زر الهجوم (Attack)',
    description:
      'عند التفعيل: الضغط المطوّل على زر الهجوم يرمي السيف متجاوزاً الحواجز. عند الإيقاف: يقتصر زر الهجوم على الضرب فقط مع بقاء الرمي متاحاً عبر زر الالتقاط/الرمي.',
  },
  {
    key: 'cursorEnabled',
    label: 'تشغيل الكورسور (Cursor AI)',
    description:
      'خيار اختبار مؤقت: عند الإيقاف يتوقف الكورسور الذكي عن الحركة والملاحقة والرسم وإمساك اللاعب لتسهيل اختبار اللعبة، وعند التفعيل يعود للعمل بشكل طبيعي.',
  },
];

export function cloneDefaultControls(): ControlBindings {
  return {
    left: [...DEFAULT_CONTROL_BINDINGS.left],
    right: [...DEFAULT_CONTROL_BINDINGS.right],
    up: [...DEFAULT_CONTROL_BINDINGS.up],
    down: [...DEFAULT_CONTROL_BINDINGS.down],
    jump: [...DEFAULT_CONTROL_BINDINGS.jump],
    attack: [...DEFAULT_CONTROL_BINDINGS.attack],
    pickThrow: [...DEFAULT_CONTROL_BINDINGS.pickThrow],
    interact: [...DEFAULT_CONTROL_BINDINGS.interact],
    coop: [...DEFAULT_CONTROL_BINDINGS.coop],
  };
}

export function createDefaultGameSettings(): GameSettings {
  return {
    controls: cloneDefaultControls(),
    mechanics: { ...DEFAULT_MECHANICS_SETTINGS },
  };
}

export function loadGameSettings(): GameSettings {
  const fallback = createDefaultGameSettings();
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const controls = cloneDefaultControls();
    if (parsed.controls && typeof parsed.controls === 'object') {
      (Object.keys(controls) as ControlActionKey[]).forEach((action) => {
        const list = parsed.controls?.[action];
        if (Array.isArray(list)) {
          const valid = list.filter((c): c is string => typeof c === 'string' && c.length > 0);
          if (valid.length > 0) {
            controls[action] = valid;
          }
        }
      });
    }
    const mechanics: MechanicsSettings = {
      allowAttackButtonSwordThrow:
        typeof parsed.mechanics?.allowAttackButtonSwordThrow === 'boolean'
          ? parsed.mechanics.allowAttackButtonSwordThrow
          : DEFAULT_MECHANICS_SETTINGS.allowAttackButtonSwordThrow,
      cursorEnabled:
        typeof parsed.mechanics?.cursorEnabled === 'boolean'
          ? parsed.mechanics.cursorEnabled
          : DEFAULT_MECHANICS_SETTINGS.cursorEnabled,
    };
    return { controls, mechanics };
  } catch {
    return fallback;
  }
}

export function saveGameSettings(settings: GameSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function isControlActionActive(
  keySet: ReadonlySet<string>,
  controls: ControlBindings,
  action: ControlActionKey
): boolean {
  const codes = controls[action];
  for (let i = 0; i < codes.length; i++) {
    if (keySet.has(codes[i])) return true;
  }
  return false;
}

export function shouldAllowAttackButtonSwordThrow(mechanics: MechanicsSettings): boolean {
  return mechanics.allowAttackButtonSwordThrow;
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  switch (code) {
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'Space':
      return 'Space';
    case 'ShiftLeft':
      return 'L-Shift';
    case 'ShiftRight':
      return 'R-Shift';
    case 'Enter':
      return 'Enter';
    default:
      return code;
  }
}
