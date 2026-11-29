import { ControlBindings, isControlActionActive } from './settings';
import { InputState, TouchActionKey } from './types';

export const HOLD_THROW_THRESHOLD = 0.20;

export const IDLE_INPUT: InputState = {
  left: false,
  right: false,
  up: false,
  down: false,
  downPressed: false,
  jumpPressed: false,
  jumpHeld: false,
  dashPressed: false,
  attackPressed: false,
  interactPressed: false,
  interactHeld: false,
  pickThrowPressed: false,
  coopPressed: false,
};

export interface RawInputSnapshot {
  keysHeld: Set<string>;
  keysJustPressed: Set<string>;
  touchHeld: Record<TouchActionKey, boolean>;
  touchJustPressed: Record<TouchActionKey, boolean>;
  touchAimX: number;
  touchAimY: number;
  clearTouchAimAfterFrame: boolean;
}

export interface InputChargeState {
  pickThrowHoldTime: number;
  prevPickThrowHeld: boolean;
  pickThrowStartedWithSword: boolean;
  attackHoldTime: number;
  prevAttackHeld: boolean;
  attackStartedWithSword: boolean;
  attackStartedWithCarriedItem: boolean;
  chargedThrowAimX: number;
  chargedThrowAimY: number;
  chargedAimGraceTimer: number;
  prevGamepadButtons: Record<string, boolean>;
}

export interface ResolvedSwordThrowInput {
  pressed: boolean;
  held: boolean;
  released: boolean;
  aimX: number;
  aimY: number;
  chargeTime: number;
  bypassBarriers?: boolean;
}

export interface ResolvedPlayerIntent {
  intent: InputState;
  pickThrowInput: ResolvedSwordThrowInput;
  attackThrowInput: ResolvedSwordThrowInput | undefined;
  pickThrowHeld: boolean;
  attackHeld: boolean;
  attackCarryThrowHeld?: boolean;
  attackCarryThrowReleased?: boolean;
}

export function createRawInputSnapshot(): RawInputSnapshot {
  return {
    keysHeld: new Set<string>(),
    keysJustPressed: new Set<string>(),
    touchHeld: {
      left: false,
      down: false,
      right: false,
      jump: false,
      interact: false,
      pickThrow: false,
      attack: false,
      coop: false,
    },
    touchJustPressed: {
      left: false,
      down: false,
      right: false,
      jump: false,
      interact: false,
      pickThrow: false,
      attack: false,
      coop: false,
    },
    touchAimX: 0,
    touchAimY: 0,
    clearTouchAimAfterFrame: false,
  };
}

export function createInputChargeState(): InputChargeState {
  return {
    pickThrowHoldTime: 0,
    prevPickThrowHeld: false,
    pickThrowStartedWithSword: false,
    attackHoldTime: 0,
    prevAttackHeld: false,
    attackStartedWithSword: false,
    attackStartedWithCarriedItem: false,
    chargedThrowAimX: 0,
    chargedThrowAimY: 0,
    chargedAimGraceTimer: 0,
    prevGamepadButtons: {},
  };
}

export function clearRawInputEdges(raw: RawInputSnapshot): void {
  raw.keysJustPressed.clear();
  (Object.keys(raw.touchJustPressed) as TouchActionKey[]).forEach((k) => {
    raw.touchJustPressed[k] = false;
  });
}

export function clearAllRawInputs(raw: RawInputSnapshot, charge: InputChargeState): void {
  raw.keysHeld.clear();
  clearRawInputEdges(raw);
  (Object.keys(raw.touchHeld) as TouchActionKey[]).forEach((k) => {
    raw.touchHeld[k] = false;
  });
  raw.touchAimX = 0;
  raw.touchAimY = 0;
  raw.clearTouchAimAfterFrame = false;

  charge.pickThrowHoldTime = 0;
  charge.prevPickThrowHeld = false;
  charge.pickThrowStartedWithSword = false;
  charge.attackHoldTime = 0;
  charge.prevAttackHeld = false;
  charge.attackStartedWithSword = false;
  charge.attackStartedWithCarriedItem = false;
  charge.chargedThrowAimX = 0;
  charge.chargedThrowAimY = 0;
  charge.chargedAimGraceTimer = 0;
  charge.prevGamepadButtons = {};
}

interface GamepadSample {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jumpHeld: boolean;
  attackHeld: boolean;
  pickThrowHeld: boolean;
  interactHeld: boolean;
  coopHeld: boolean;
  aimX: number;
  aimY: number;
}

function sampleFirstGamepad(): GamepadSample | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }
  const pads = navigator.getGamepads();
  const pad = pads?.[0];
  if (!pad || !pad.connected) return null;

  const axX = Math.abs(pad.axes[0] ?? 0) > 0.25 ? (pad.axes[0] ?? 0) : 0;
  const axY = Math.abs(pad.axes[1] ?? 0) > 0.25 ? (pad.axes[1] ?? 0) : 0;
  const btn = (idx: number) => Boolean(pad.buttons[idx]?.pressed);

  return {
    left: axX < -0.25 || btn(14),
    right: axX > 0.25 || btn(15),
    up: axY < -0.35 || btn(12),
    down: axY > 0.35 || btn(13),
    jumpHeld: btn(0), // A / Cross
    attackHeld: btn(2), // X / Square
    pickThrowHeld: btn(1) || btn(5), // B / RB
    interactHeld: btn(3), // Y / Triangle
    coopHeld: btn(4), // LB
    aimX: axX,
    aimY: axY,
  };
}

/**
 * Converts device-agnostic raw keyboard/touch/gamepad input into a clean,
 * frame-rate-independent InputState intent for the fixed-timestep simulation.
 */
export function resolvePlayerInputIntent(
  raw: RawInputSnapshot,
  charge: InputChargeState,
  controls: ControlBindings,
  allowAttackThrow: boolean,
  isStickmanSwordUser: boolean,
  activeHasSword: boolean,
  dt: number,
  activeHasCarriedItem = false,
  activeHasPaintTool = false
): ResolvedPlayerIntent {
  const held = raw.keysHeld;
  const just = raw.keysJustPressed;
  const th = raw.touchHeld;
  const tj = raw.touchJustPressed;
  const gp = sampleFirstGamepad();

  const gpJust = (name: string, currentHeld: boolean): boolean => {
    const prev = Boolean(charge.prevGamepadButtons[name]);
    charge.prevGamepadButtons[name] = currentHeld;
    return currentHeld && !prev;
  };

  const gpDownPressed = gp ? gpJust('down', gp.down) : false;
  const gpJumpPressed = gp ? gpJust('jump', gp.jumpHeld) : false;
  const gpAttackPressed = gp ? gpJust('attack', gp.attackHeld) : false;
  const gpPickThrowPressed = gp ? gpJust('pickThrow', gp.pickThrowHeld) : false;
  const gpInteractPressed = gp ? gpJust('interact', gp.interactHeld) : false;
  const gpCoopPressed = gp ? gpJust('coop', gp.coopHeld) : false;

  const pickThrowHeld =
    isControlActionActive(held, controls, 'pickThrow') || th.pickThrow || Boolean(gp?.pickThrowHeld);
  const pickThrowPressed =
    isControlActionActive(just, controls, 'pickThrow') || tj.pickThrow || gpPickThrowPressed;

  const activeSwordOnly = activeHasSword && !activeHasCarriedItem;
  if (activeHasCarriedItem) {
    charge.pickThrowStartedWithSword = false;
    charge.pickThrowHoldTime = 0;
  } else if (pickThrowPressed) {
    charge.pickThrowStartedWithSword = activeSwordOnly;
  }

  const pickThrowReleased =
    charge.prevPickThrowHeld &&
    !pickThrowHeld &&
    charge.pickThrowStartedWithSword &&
    activeSwordOnly &&
    charge.pickThrowHoldTime >= HOLD_THROW_THRESHOLD;

  if (activeSwordOnly && pickThrowHeld && charge.pickThrowStartedWithSword) {
    charge.pickThrowHoldTime += dt;
  }
  const chargeTime = charge.pickThrowHoldTime;
  const isChargingThrow =
    activeSwordOnly &&
    pickThrowHeld &&
    charge.pickThrowStartedWithSword &&
    chargeTime >= HOLD_THROW_THRESHOLD;

  const moveLeft = isControlActionActive(held, controls, 'left') || th.left || Boolean(gp?.left);
  const moveRight = isControlActionActive(held, controls, 'right') || th.right || Boolean(gp?.right);
  const moveUp = isControlActionActive(held, controls, 'up') || Boolean(gp?.up);
  const moveDown = isControlActionActive(held, controls, 'down') || th.down || Boolean(gp?.down);
  const downJustPressed =
    isControlActionActive(just, controls, 'down') || tj.down || gpDownPressed;

  let aimX = raw.touchAimX;
  let aimY = raw.touchAimY;
  if (Math.hypot(aimX, aimY) < 0.1 && gp && Math.hypot(gp.aimX, gp.aimY) >= 0.25) {
    aimX = gp.aimX;
    aimY = gp.aimY;
  }
  if (Math.hypot(aimX, aimY) < 0.1) {
    aimX = (moveRight ? 1 : 0) - (moveLeft ? 1 : 0);
    aimY = (moveDown ? 1 : 0) - (moveUp ? 1 : 0);
  }

  const attackHeld =
    isControlActionActive(held, controls, 'attack') || th.attack || Boolean(gp?.attackHeld);
  const unifiedAttackDash =
    isControlActionActive(just, controls, 'attack') || tj.attack || gpAttackPressed;

  if (pickThrowPressed || unifiedAttackDash) {
    charge.chargedThrowAimX = 0;
    charge.chargedThrowAimY = 0;
    charge.chargedAimGraceTimer = 0;
  }
  const canAttackThrowCarried = activeHasCarriedItem && !activeHasPaintTool;
  if (unifiedAttackDash) {
    charge.attackStartedWithCarriedItem = allowAttackThrow && canAttackThrowCarried;
    charge.attackStartedWithSword = allowAttackThrow && activeSwordOnly;
  }

  const attackSwordThrowAllowed =
    allowAttackThrow && activeSwordOnly && charge.attackStartedWithSword;
  const attackCarryThrowAllowed =
    allowAttackThrow && canAttackThrowCarried && charge.attackStartedWithCarriedItem;
  const attackAnyThrowAllowed = attackSwordThrowAllowed || attackCarryThrowAllowed;

  const attackThrowReleased =
    charge.prevAttackHeld &&
    !attackHeld &&
    attackAnyThrowAllowed &&
    charge.attackHoldTime >= HOLD_THROW_THRESHOLD;

  const attackQuickTapReleased =
    charge.prevAttackHeld &&
    !attackHeld &&
    attackAnyThrowAllowed &&
    charge.attackHoldTime < HOLD_THROW_THRESHOLD;

  const attackSingleFrameTap = unifiedAttackDash && !attackHeld;

  const attackTapStrike = attackAnyThrowAllowed
    ? attackQuickTapReleased || attackSingleFrameTap
    : unifiedAttackDash;

  if (attackAnyThrowAllowed && attackHeld) {
    charge.attackHoldTime += dt;
  }
  const attackChargeTime = allowAttackThrow ? charge.attackHoldTime : 0;
  const isChargingAttackThrow =
    attackAnyThrowAllowed &&
    attackHeld &&
    attackChargeTime >= HOLD_THROW_THRESHOLD;

  if (isChargingThrow || isChargingAttackThrow) {
    if (Math.hypot(aimX, aimY) >= 0.1) {
      charge.chargedThrowAimX = aimX;
      charge.chargedThrowAimY = aimY;
      charge.chargedAimGraceTimer = 0.14;
    } else if (charge.chargedAimGraceTimer > 0) {
      charge.chargedAimGraceTimer = Math.max(0, charge.chargedAimGraceTimer - dt);
      if (charge.chargedAimGraceTimer <= 0) {
        charge.chargedThrowAimX = 0;
        charge.chargedThrowAimY = 0;
      }
    }
  }

  if (
    (pickThrowReleased || attackThrowReleased) &&
    Math.hypot(aimX, aimY) < 0.1 &&
    charge.chargedAimGraceTimer > 0 &&
    Math.hypot(charge.chargedThrowAimX, charge.chargedThrowAimY) >= 0.1
  ) {
    aimX = charge.chargedThrowAimX;
    aimY = charge.chargedThrowAimY;
  }

  const swordAttackThrowReleased = attackThrowReleased && attackSwordThrowAllowed;
  const carryAttackThrowReleased = attackThrowReleased && attackCarryThrowAllowed;

  const intent: InputState = {
    left: moveLeft,
    right: moveRight,
    up: moveUp,
    down: moveDown,
    downPressed: downJustPressed,
    jumpPressed:
      !isChargingThrow &&
      !isChargingAttackThrow &&
      (isControlActionActive(just, controls, 'jump') || tj.jump || gpJumpPressed),
    jumpHeld:
      !isChargingThrow &&
      !isChargingAttackThrow &&
      (isControlActionActive(held, controls, 'jump') || th.jump || Boolean(gp?.jumpHeld)),
    dashPressed: false,
    attackPressed: attackTapStrike,
    attackHeld: allowAttackThrow && attackHeld && (attackSwordThrowAllowed || attackCarryThrowAllowed),
    attackThrowReleased: swordAttackThrowReleased,
    throwAimX: aimX,
    throwAimY: aimY,
    throwChargeTime: attackChargeTime,
    interactPressed:
      isControlActionActive(just, controls, 'interact') || tj.interact || gpInteractPressed,
    interactHeld:
      isControlActionActive(held, controls, 'interact') || th.interact || Boolean(gp?.interactHeld),
    pickThrowPressed,
    pickThrowHeld: pickThrowHeld && charge.pickThrowStartedWithSword && !activeHasCarriedItem,
    pickThrowThrowReleased: pickThrowReleased,
    pickThrowChargeTime: chargeTime,
    coopPressed: isControlActionActive(just, controls, 'coop') || tj.coop || gpCoopPressed,
  };

  return {
    intent,
    pickThrowHeld,
    attackHeld,
    attackCarryThrowHeld:
      attackCarryThrowAllowed && attackHeld && attackChargeTime >= HOLD_THROW_THRESHOLD,
    attackCarryThrowReleased: carryAttackThrowReleased,
    pickThrowInput: {
      pressed: isStickmanSwordUser ? pickThrowPressed : false,
      held:
        isStickmanSwordUser && !activeHasCarriedItem
          ? pickThrowHeld && charge.pickThrowStartedWithSword
          : false,
      released: isStickmanSwordUser && !activeHasCarriedItem ? pickThrowReleased : false,
      aimX,
      aimY,
      chargeTime,
    },
    attackThrowInput:
      isStickmanSwordUser && allowAttackThrow
        ? {
            pressed: attackTapStrike,
            held: attackSwordThrowAllowed && attackHeld,
            released: swordAttackThrowReleased,
            aimX,
            aimY,
            chargeTime: attackChargeTime,
            bypassBarriers: true,
          }
        : undefined,
  };
}

export function finalizeInputChargeAfterStep(
  raw: RawInputSnapshot,
  charge: InputChargeState,
  pickThrowHeld: boolean,
  attackHeld: boolean
): void {
  charge.prevPickThrowHeld = pickThrowHeld;
  if (!pickThrowHeld) {
    charge.pickThrowHoldTime = 0;
    charge.pickThrowStartedWithSword = false;
  }

  charge.prevAttackHeld = attackHeld;
  if (!attackHeld) {
    charge.attackHoldTime = 0;
    charge.attackStartedWithSword = false;
    charge.attackStartedWithCarriedItem = false;
  }

  if (raw.clearTouchAimAfterFrame && !pickThrowHeld && !attackHeld) {
    raw.touchAimX = 0;
    raw.touchAimY = 0;
    raw.clearTouchAimAfterFrame = false;
  }

  if (!pickThrowHeld && !attackHeld) {
    charge.chargedThrowAimX = 0;
    charge.chargedThrowAimY = 0;
    charge.chargedAimGraceTimer = 0;
  }
}
