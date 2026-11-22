import {
  CharacterActionState,
  CharacterId,
  CharacterVisualProfile,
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
  fluid: {
    id: 'fluid',
    label: 'Fluid Stick',
    color: '#10B981',
    accentColor: '#D1FAE5',
    headStyle: 'solid',
    headOutline: '#059669',
  },
};

export const CHARACTER_ORDER: readonly CharacterId[] = ['orange', 'red', 'blue', 'fluid'];

export function getCharacterVisualProfile(id: CharacterId): CharacterVisualProfile {
  return CHARACTER_VISUAL_PROFILES[id];
}

export function stickmanIdToCharacterId(id: Stickman['id']): CharacterId {
  if (id === 'player') return 'orange';
  if (id === 'red') return 'red';
  return 'blue';
}

export function resolveStickmanActionState(
  stickman: Pick<
    Stickman,
    | 'hurtTimer'
    | 'swordThrowAiming'
    | 'swordThrowAnimTimer'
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
  if (stickman.swordThrowAiming) return 'aim_throw';
  if (stickman.swordThrowAnimTimer > 0) return 'throw';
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

export interface FluidActionStateInput {
  vx: number;
  vy: number;
  grounded: boolean;
  wallClingSide: -1 | 0 | 1;
  wallReleaseTimer: number;
  pushingSide: -1 | 0 | 1;
  attackTimer: number;
  hangKickTimer: number;
  throwTimer: number;
  swordThrowAiming: boolean;
  hangState: { active: boolean } | null;
  hangPullUpTimer: number;
}

export function resolveFluidStickActionState(
  stick: FluidActionStateInput
): CharacterActionState {
  if (stick.swordThrowAiming) return 'aim_throw';
  if (stick.throwTimer > 0) return 'throw';
  if (stick.hangState?.active || stick.hangPullUpTimer > 0) return 'hang';
  if (stick.attackTimer > 0 || stick.hangKickTimer > 0) return 'attack';
  if (stick.wallClingSide !== 0) {
    return stick.wallReleaseTimer > 0 ? 'wall_drop' : 'wall_cling';
  }
  if (stick.pushingSide !== 0) return 'push';
  if (!stick.grounded) return stick.vy < 0 ? 'jump' : 'fall';
  if (Math.abs(stick.vx) > 20) return 'run';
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
