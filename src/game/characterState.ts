import {
  CharacterActionState,
  CharacterId,
  CharacterVisualProfile,
  StageCharacterId,
  Stickman,
} from './types';

export const CHARACTER_VISUAL_PROFILES: Record<CharacterId, CharacterVisualProfile> = {
  orange: {
    id: 'orange',
    label: 'البرتقالي',
    color: '#FF6B2B',
    accentColor: '#FFF7ED',
    headStyle: 'hollow',
  },
  red: {
    id: 'red',
    label: 'الأحمر',
    color: '#EF4444',
    accentColor: '#FEE2E2',
    headStyle: 'solid',
  },
  blue: {
    id: 'blue',
    label: 'الأزرق',
    color: '#38BDF8',
    accentColor: '#E0F2FE',
    headStyle: 'solid',
  },
};

export const EXTRA_STAGE_CHARACTER_PROFILES: Record<'yellow' | 'green', CharacterVisualProfile> = {
  yellow: {
    id: 'yellow',
    label: 'الأصفر',
    color: '#FACC15',
    accentColor: '#FEF9C3',
    headStyle: 'solid',
  },
  green: {
    id: 'green',
    label: 'الأخضر',
    color: '#22C55E',
    accentColor: '#DCFCE7',
    headStyle: 'solid',
  },
};

export const CHARACTER_ORDER: readonly CharacterId[] = ['orange', 'red', 'blue'];

export function getCharacterVisualProfile(id: CharacterId | StageCharacterId): CharacterVisualProfile {
  if (id === 'yellow' || id === 'green') {
    return EXTRA_STAGE_CHARACTER_PROFILES[id];
  }
  return CHARACTER_VISUAL_PROFILES[id];
}

export function stickmanIdToCharacterId(id: Stickman['id']): CharacterId {
  if (id === 'player') return 'orange';
  if (id === 'red') return 'red';
  if (id === 'partner') return 'blue';
  return 'orange';
}

export function stickmanIdToStageCharacterId(id: Stickman['id']): StageCharacterId {
  if (id === 'player') return 'orange';
  if (id === 'red') return 'red';
  if (id === 'partner') return 'blue';
  if (id === 'yellow') return 'yellow';
  return 'green';
}

export function resolveStickmanActionState(
  stickman: Pick<
    Stickman,
    | 'hurtTimer'
    | 'swordThrowAiming'
    | 'brushThrowAiming'
    | 'warningThrowAiming'
    | 'letterThrowAiming'
    | 'swordThrowAnimTimer'
    | 'warningThrowAnimTimer'
    | 'letterThrowAnimTimer'
    | 'hangState'
    | 'hangPullUpTimer'
    | 'attackTimer'
    | 'swordSwingTimer'
    | 'hangKickTimer'
    | 'dashTimer'
    | 'wallClingSide'
    | 'wallReleaseTimer'
    | 'pushingSide'
    | 'grounded'
  >,
  vx: number,
  vy: number
): CharacterActionState {
  if (stickman.hurtTimer > 0) return 'hurt';
  if (
    stickman.swordThrowAiming ||
    stickman.brushThrowAiming ||
    stickman.warningThrowAiming ||
    stickman.letterThrowAiming
  ) {
    return 'aim_throw';
  }
  if (
    stickman.swordThrowAnimTimer > 0 ||
    (stickman.warningThrowAnimTimer ?? 0) > 0 ||
    (stickman.letterThrowAnimTimer ?? 0) > 0
  ) {
    return 'throw';
  }
  if (stickman.hangState?.active || stickman.hangPullUpTimer > 0) return 'hang';
  if (stickman.attackTimer > 0 || stickman.swordSwingTimer > 0 || stickman.hangKickTimer > 0) {
    return 'attack';
  }
  if (stickman.wallClingSide !== 0) {
    return (stickman.wallReleaseTimer ?? 0) > 0 ? 'wall_drop' : 'wall_cling';
  }
  if (stickman.dashTimer > 0) return 'dash';
  if (stickman.pushingSide !== 0) return 'push';
  if (!stickman.grounded) return vy < 0 ? 'jump' : 'fall';
  if (Math.abs(vx) > 28) return 'run';
  return 'idle';
}

export interface SerializableActorSnapshot {
  characterId: CharacterId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;
  wallClingSide: -1 | 0 | 1;
  actionState: CharacterActionState;
  visualProfile: CharacterVisualProfile;
  hasSword: boolean;
  hp: number;
  maxHp: number;
}

export interface SerializableSimulationSnapshot {
  physicsTick: number;
  elapsed: number;
  activeCharacter: CharacterId;
  actors: Record<CharacterId, SerializableActorSnapshot>;
  openWindows: number;
  closedWindows: number;
}
