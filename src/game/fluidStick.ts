import {
  applyWindowPushFromStickman,
  closeAppFromStickman,
  getActiveSolidRects,
  minimizeAppFromStickman,
  openAppFromStickman,
  SolidBarrierRect,
  TASKBAR_HEIGHT,
  triggerStartMenuByCursor,
} from './desktopState';
import { AppId, DesktopWorld, InputState } from './types';

/**
 * Exposed configuration for the 3rd playable character ("Fluid Stick").
 * Tweak these values freely to adjust visuals, spring feel, and physics.
 */
export const FLUID_STICK_CONFIG = {
  color: '#10B981', // Emerald green — distinct from Orange (#FF6B2B) and Blue (#38BDF8)
  headFill: '#0E1726',
  accentGlow: 'rgba(16, 185, 129, 0.25)',
  strokeThickness: 5.0,
  headRadius: 9.5,
  leanIntensity: 1.0,
  springStiffness: 16.0,
  springDamping: 0.78,
  squashStretchFactor: 1.0,
  maxRunSpeed: 310,
  maxAirSpeed: 230,
  groundAccel: 2600,
  airAccel: 1200,
  gravity: 1850,
  maxFallSpeed: 760,
  jumpVelocity: -615,
  wallJumpVx: 235,
  wallJumpVy: -565,
  upperArmLen: 13.5,
  lowerArmLen: 13.5,
  thighLen: 18.0,
  shinLen: 18.0,
  spinePelvisToChest: 15.0,
  spineChestToNeck: 13.0,
  neckToHead: 10.5,
};

export interface FluidInteractReach {
  active: boolean;
  targetX: number;
  targetY: number;
  appId: AppId | null;
  action: 'close' | 'minimize' | 'open' | 'startMenu';
  elapsed: number;
  duration: number;
  triggered: boolean;
}

export interface FluidStickState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  prevVx: number;
  facing: 1 | -1;
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  wallSlideSide: -1 | 0 | 1;
  wallEdgeX: number;
  wallTopY: number;
  wallJumpLockTimer: number;
  ledgeGrabSide: -1 | 0 | 1;
  ledgeEdgeX: number;
  ledgeTopY: number;
  mantleTimer: number;
  mantleDuration: number;
  mantleStartX: number;
  mantleStartY: number;
  mantleTargetX: number;
  mantleTargetY: number;
  pushingSide: -1 | 0 | 1;
  pushEdgeX: number;
  skidTimer: number;
  stridePhase: number;
  idlePhase: number;
  // Spring-damped follow-through & squash/stretch
  leanAngle: number;
  leanVel: number;
  headLagX: number;
  headLagVx: number;
  armLagX: number;
  armLagVx: number;
  squashX: number;
  squashY: number;
  interactReach: FluidInteractReach | null;
  hp: number;
  maxHp: number;
}

export interface FluidStickEvents {
  jumped: boolean;
  wallJumped: boolean;
  landed: boolean;
  openedAppId: AppId | null;
  closedAppId: AppId | null;
  minimizedAppId: AppId | null;
  toggledStartMenu: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function solveTwoBoneIK(
  rx: number,
  ry: number,
  tx: number,
  ty: number,
  len1: number,
  len2: number,
  bendDirX: number,
  bendDirY: number
): { jx: number; jy: number; ex: number; ey: number } {
  const dx = tx - rx;
  const dy = ty - ry;
  const rawDist = Math.hypot(dx, dy) || 0.001;
  const maxDist = len1 + len2 - 0.15;
  const minDist = Math.max(Math.abs(len1 - len2) + 0.2, (len1 + len2) * 0.34);
  const dist = clamp(rawDist, minDist, maxDist);

  const ux = dx / rawDist;
  const uy = dy / rawDist;
  const ex = rx + ux * dist;
  const ey = ry + uy * dist;

  const a = (len1 * len1 - len2 * len2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, len1 * len1 - a * a));
  const mx = rx + ux * a;
  const my = ry + uy * a;

  const px = -uy;
  const py = ux;
  const j1x = mx + px * h;
  const j1y = my + py * h;
  const j2x = mx - px * h;
  const j2y = my - py * h;

  const dot1 = (j1x - mx) * bendDirX + (j1y - my) * bendDirY;
  const dot2 = (j2x - mx) * bendDirX + (j2y - my) * bendDirY;

  return dot1 >= dot2
    ? { jx: j1x, jy: j1y, ex, ey }
    : { jx: j2x, jy: j2y, ex, ey };
}

export function createFluidStick(spawnX: number, floorY: number): FluidStickState {
  const footOffset = FLUID_STICK_CONFIG.thighLen + FLUID_STICK_CONFIG.shinLen;
  return {
    x: spawnX,
    y: floorY - footOffset,
    vx: 0,
    vy: 0,
    prevVx: 0,
    facing: 1,
    grounded: true,
    coyoteTimer: 0.1,
    jumpBufferTimer: 0,
    wallSlideSide: 0,
    wallEdgeX: 0,
    wallTopY: 0,
    wallJumpLockTimer: 0,
    ledgeGrabSide: 0,
    ledgeEdgeX: 0,
    ledgeTopY: 0,
    mantleTimer: 0,
    mantleDuration: 0.28,
    mantleStartX: spawnX,
    mantleStartY: floorY - footOffset,
    mantleTargetX: spawnX,
    mantleTargetY: floorY - footOffset,
    pushingSide: 0,
    pushEdgeX: 0,
    skidTimer: 0,
    stridePhase: 0,
    idlePhase: 0,
    leanAngle: 0,
    leanVel: 0,
    headLagX: 0,
    headLagVx: 0,
    armLagX: 0,
    armLagVx: 0,
    squashX: 1,
    squashY: 1,
    interactReach: null,
    hp: 100,
    maxHp: 100,
  };
}

function tryStartFluidInteract(stick: FluidStickState, world: DesktopWorld): void {
  if (stick.interactReach && stick.interactReach.active) return;

  let bestDist = 72;
  let bestTarget: Omit<FluidInteractReach, 'active' | 'elapsed' | 'duration' | 'triggered'> | null = null;

  // 1. Check open window Close (X) and Minimize (-) buttons
  for (const app of world.apps) {
    if (app.status !== 'open' && app.status !== 'opening') continue;
    const cb = app.closeButtonRect;
    const cx = cb.width > 0 ? cb.x + cb.width * 0.5 : app.currentRect.x + app.currentRect.width - 15;
    const cy = cb.height > 0 ? cb.y + cb.height * 0.5 : app.currentRect.y + 13;
    const dClose = Math.hypot(cx - stick.x, cy - (stick.y - 16));
    if (dClose < bestDist) {
      bestDist = dClose;
      bestTarget = { targetX: cx, targetY: cy, appId: app.id, action: 'close' };
    }

    const mb = app.minimizeButtonRect;
    if (mb.width > 0) {
      const mx = mb.x + mb.width * 0.5;
      const my = mb.y + mb.height * 0.5;
      const dMin = Math.hypot(mx - stick.x, my - (stick.y - 16));
      if (dMin < bestDist) {
        bestDist = dMin;
        bestTarget = { targetX: mx, targetY: my, appId: app.id, action: 'minimize' };
      }
    }
  }

  // 2. Check Taskbar app buttons
  const footY = stick.y + FLUID_STICK_CONFIG.thighLen + FLUID_STICK_CONFIG.shinLen;
  for (const app of world.apps) {
    const tr = app.taskbarRect;
    const tx = tr.x + tr.width * 0.5;
    const ty = tr.y + tr.height * 0.5;
    const dTask = Math.hypot(tx - stick.x, ty - footY);
    if (dTask < bestDist) {
      bestDist = dTask;
      bestTarget = { targetX: tx, targetY: ty, appId: app.id, action: 'open' };
    }
  }

  // 3. Check Start button
  const sr = world.startMenu.buttonRect;
  const sx = sr.x + sr.width * 0.5;
  const sy = sr.y + sr.height * 0.5;
  const dStart = Math.hypot(sx - stick.x, sy - footY);
  if (dStart < bestDist) {
    bestTarget = { targetX: sx, targetY: sy, appId: null, action: 'startMenu' };
  }

  if (bestTarget) {
    stick.facing = bestTarget.targetX >= stick.x ? 1 : -1;
    stick.interactReach = {
      ...bestTarget,
      active: true,
      elapsed: 0,
      duration: 0.28,
      triggered: false,
    };
  }
}

export function stepFluidStick(
  stick: FluidStickState,
  world: DesktopWorld,
  input: InputState,
  dt: number
): FluidStickEvents {
  const events: FluidStickEvents = {
    jumped: false,
    wallJumped: false,
    landed: false,
    openedAppId: null,
    closedAppId: null,
    minimizedAppId: null,
    toggledStartMenu: false,
  };

  const clampedDt = Math.min(dt, 1 / 30);
  const cfg = FLUID_STICK_CONFIG;
  const footOffset = cfg.thighLen + cfg.shinLen;
  const headOffset = cfg.spinePelvisToChest + cfg.spineChestToNeck + cfg.neckToHead + cfg.headRadius;
  const halfW = 13;
  const floorY = world.height - TASKBAR_HEIGHT;
  const solidRects = getActiveSolidRects(world, clampedDt);

  stick.idlePhase += clampedDt;
  if (stick.coyoteTimer > 0) stick.coyoteTimer = Math.max(0, stick.coyoteTimer - clampedDt);
  if (stick.jumpBufferTimer > 0) stick.jumpBufferTimer = Math.max(0, stick.jumpBufferTimer - clampedDt);
  if (stick.wallJumpLockTimer > 0) stick.wallJumpLockTimer = Math.max(0, stick.wallJumpLockTimer - clampedDt);
  if (stick.skidTimer > 0) stick.skidTimer = Math.max(0, stick.skidTimer - clampedDt);

  if (input.jumpPressed) {
    stick.jumpBufferTimer = 0.13;
  }
  if (input.interactPressed) {
    tryStartFluidInteract(stick, world);
  }

  // Advance active IK hand-reach interaction
  if (stick.interactReach && stick.interactReach.active) {
    stick.interactReach.elapsed += clampedDt;
    if (!stick.interactReach.triggered && stick.interactReach.elapsed >= stick.interactReach.duration * 0.45) {
      stick.interactReach.triggered = true;
      const { action, appId } = stick.interactReach;
      if (action === 'close' && appId && closeAppFromStickman(world, appId)) {
        events.closedAppId = appId;
      } else if (action === 'minimize' && appId && minimizeAppFromStickman(world, appId)) {
        events.minimizedAppId = appId;
      } else if (action === 'open' && appId && openAppFromStickman(world, appId)) {
        events.openedAppId = appId;
      } else if (action === 'startMenu') {
        triggerStartMenuByCursor(world, false);
        events.toggledStartMenu = true;
      }
    }
    if (stick.interactReach.elapsed >= stick.interactReach.duration) {
      stick.interactReach = null;
    }
  }

  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);

  // 1. Handle ongoing smooth Ledge Mantle onto window title bar
  if (stick.mantleTimer > 0) {
    stick.mantleTimer = Math.max(0, stick.mantleTimer - clampedDt);
    const t = 1 - stick.mantleTimer / Math.max(0.01, stick.mantleDuration);
    const ease = 1 - Math.pow(1 - t, 3);
    stick.x = stick.mantleStartX + (stick.mantleTargetX - stick.mantleStartX) * ease;
    stick.y = stick.mantleStartY + (stick.mantleTargetY - stick.mantleStartY) * ease - Math.sin(t * Math.PI) * 10;
    stick.vx = 0;
    stick.vy = 0;
    if (stick.mantleTimer <= 0) {
      stick.x = stick.mantleTargetX;
      stick.y = stick.mantleTargetY;
      stick.grounded = true;
      stick.ledgeGrabSide = 0;
    }
    updateFluidSprings(stick, clampedDt, 0);
    return events;
  }

  // 2. Handle active Ledge Grab on a window title bar
  if (stick.ledgeGrabSide !== 0) {
    stick.vx = 0;
    stick.vy = 0;
    stick.grounded = false;
    if (stick.jumpBufferTimer > 0 || input.up || moveDir === stick.ledgeGrabSide) {
      // Mantle up onto the window surface
      stick.mantleDuration = 0.26;
      stick.mantleTimer = stick.mantleDuration;
      stick.mantleStartX = stick.x;
      stick.mantleStartY = stick.y;
      stick.mantleTargetX = stick.ledgeEdgeX + stick.ledgeGrabSide * 18;
      stick.mantleTargetY = stick.ledgeTopY - footOffset;
      stick.jumpBufferTimer = 0;
      events.jumped = true;
    } else if (input.down || moveDir === -stick.ledgeGrabSide) {
      // Drop off ledge
      stick.ledgeGrabSide = 0;
      stick.vy = 60;
    }
    updateFluidSprings(stick, clampedDt, 0);
    return events;
  }

  const wasGrounded = stick.grounded;
  stick.prevVx = stick.vx;

  // 3. Horizontal acceleration & skid/turn detection
  if (stick.wallJumpLockTimer <= 0) {
    const maxSpeed = stick.grounded ? cfg.maxRunSpeed : cfg.maxAirSpeed;
    const accel = stick.grounded ? cfg.groundAccel : cfg.airAccel;
    if (moveDir !== 0) {
      // Detect sharp turnaround skid
      if (stick.grounded && Math.abs(stick.vx) > 130 && Math.sign(stick.vx) !== moveDir) {
        stick.skidTimer = 0.16;
      }
      stick.facing = moveDir as 1 | -1;
      const targetVx = moveDir * maxSpeed;
      const diff = targetVx - stick.vx;
      stick.vx += Math.sign(diff) * Math.min(Math.abs(diff), accel * clampedDt);
    } else {
      const friction = stick.grounded ? 2100 : 420;
      if (Math.abs(stick.vx) <= friction * clampedDt) {
        stick.vx = 0;
      } else {
        stick.vx -= Math.sign(stick.vx) * friction * clampedDt;
      }
    }
  }

  // 4. Jump & Wall-Jump execution
  if (stick.jumpBufferTimer > 0) {
    if (stick.coyoteTimer > 0) {
      stick.vy = cfg.jumpVelocity;
      stick.grounded = false;
      stick.coyoteTimer = 0;
      stick.jumpBufferTimer = 0;
      stick.squashX = 1 - 0.16 * cfg.squashStretchFactor;
      stick.squashY = 1 + 0.18 * cfg.squashStretchFactor;
      events.jumped = true;
    } else if (stick.wallSlideSide !== 0) {
      const away = -stick.wallSlideSide as -1 | 1;
      stick.vx = away * cfg.wallJumpVx;
      stick.vy = cfg.wallJumpVy;
      stick.facing = away;
      stick.wallSlideSide = 0;
      stick.wallJumpLockTimer = 0.14;
      stick.jumpBufferTimer = 0;
      stick.squashX = 1 - 0.14 * cfg.squashStretchFactor;
      stick.squashY = 1 + 0.16 * cfg.squashStretchFactor;
      events.wallJumped = true;
    }
  }

  // Variable jump height cut on early release
  if (!input.jumpHeld && stick.vy < -220) {
    stick.vy *= 0.84;
  }

  // 5. Gravity (reduced during wall-slide)
  const gravScale = stick.wallSlideSide !== 0 && stick.vy > 0 ? 0.25 : 1.0;
  stick.vy = Math.min(stick.vy + cfg.gravity * gravScale * clampedDt, stick.wallSlideSide !== 0 ? 150 : cfg.maxFallSpeed);

  // Detect standing window so overlapping windows never eject the character
  let standingAppId: AppId | null = null;
  for (const rect of solidRects) {
    if (!rect.appId) continue;
    if (
      stick.x + halfW > rect.x &&
      stick.x - halfW < rect.x + rect.width &&
      Math.abs(stick.y + footOffset - rect.y) <= 8
    ) {
      standingAppId = rect.appId;
      break;
    }
  }

  // 6. Integrate X & collide with window sides & screen edges
  const prevX = stick.x;
  let nextX = stick.x + stick.vx * clampedDt;
  let touchedWallSide: -1 | 0 | 1 = 0;
  let touchedWallEdgeX = 0;
  let touchedWallTopY = 0;
  let touchedWallAppId: AppId | null = null;
  stick.pushingSide = 0;

  if (nextX < 8 + halfW) {
    nextX = 8 + halfW;
    stick.vx = 0;
    if (!stick.grounded && moveDir === -1) {
      touchedWallSide = -1;
      touchedWallEdgeX = 8;
      touchedWallTopY = 0;
    }
  } else if (nextX > world.width - 8 - halfW) {
    nextX = world.width - 8 - halfW;
    stick.vx = 0;
    if (!stick.grounded && moveDir === 1) {
      touchedWallSide = 1;
      touchedWallEdgeX = world.width - 8;
      touchedWallTopY = 0;
    }
  }

  for (const rect of solidRects) {
    if (standingAppId && rect.appId && rect.appId !== standingAppId) continue;
    const overlapY = stick.y + footOffset - 4 > rect.y && stick.y - headOffset + 6 < rect.y + rect.height;
    if (!overlapY) continue;
    if (nextX + halfW > rect.x && nextX - halfW < rect.x + rect.width) {
      if (prevX <= rect.x) {
        nextX = rect.x - halfW;
        stick.vx = 0;
        if (moveDir === 1) {
          touchedWallSide = 1;
          touchedWallEdgeX = rect.x;
          touchedWallTopY = rect.y;
          touchedWallAppId = rect.appId ?? null;
          if (stick.grounded && rect.appId) {
            stick.pushingSide = 1;
            stick.pushEdgeX = rect.x;
            applyWindowPushFromStickman(world, rect.appId, 1, clampedDt);
          }
        }
      } else if (prevX >= rect.x + rect.width) {
        nextX = rect.x + rect.width + halfW;
        stick.vx = 0;
        if (moveDir === -1) {
          touchedWallSide = -1;
          touchedWallEdgeX = rect.x + rect.width;
          touchedWallTopY = rect.y;
          touchedWallAppId = rect.appId ?? null;
          if (stick.grounded && rect.appId) {
            stick.pushingSide = -1;
            stick.pushEdgeX = rect.x + rect.width;
            applyWindowPushFromStickman(world, rect.appId, -1, clampedDt);
          }
        }
      }
    }
  }

  // 7. Integrate Y & collide with floor, window tops, and window bottoms
  const prevY = stick.y;
  const impactVy = stick.vy;
  let nextY = stick.y + stick.vy * clampedDt;
  let groundedNow = false;

  if (nextY - headOffset < 8) {
    nextY = 8 + headOffset;
    if (stick.vy < 0) stick.vy = 0;
  }

  for (const rect of solidRects) {
    const overlapX = nextX + halfW - 2 > rect.x && nextX - halfW + 2 < rect.x + rect.width;
    if (!overlapX) continue;
    if (stick.vy >= 0 && prevY + footOffset <= rect.y + 12 && nextY + footOffset >= rect.y) {
      nextY = rect.y - footOffset;
      stick.vy = 0;
      groundedNow = true;
    } else if (
      (!standingAppId || !rect.appId || rect.appId === standingAppId) &&
      stick.vy < 0 &&
      prevY - headOffset >= rect.y + rect.height - 12 &&
      nextY - headOffset <= rect.y + rect.height
    ) {
      nextY = rect.y + rect.height + headOffset;
      stick.vy = 0;
    }
  }

  if (nextY + footOffset >= floorY) {
    nextY = floorY - footOffset;
    stick.vy = 0;
    groundedNow = true;
  }

  stick.x = nextX;
  stick.y = nextY;
  stick.grounded = groundedNow;

  if (groundedNow) {
    stick.coyoteTimer = 0.11;
    stick.wallSlideSide = 0;
    if (!wasGrounded && impactVy > 160) {
      const squashAmt = clamp(impactVy / 650, 0.25, 1.0) * 0.2 * cfg.squashStretchFactor;
      stick.squashX = 1 + squashAmt;
      stick.squashY = 1 - squashAmt;
      events.landed = true;
    }
  } else if (touchedWallSide !== 0) {
    // Check for Ledge Grab near window title bar top edge
    if (
      touchedWallAppId &&
      touchedWallTopY > 30 &&
      stick.vy >= -120 &&
      Math.abs((stick.y - 22) - touchedWallTopY) < 22
    ) {
      stick.ledgeGrabSide = touchedWallSide;
      stick.ledgeEdgeX = touchedWallEdgeX;
      stick.ledgeTopY = touchedWallTopY;
      stick.wallSlideSide = 0;
      stick.y = touchedWallTopY + 22;
      stick.vy = 0;
    } else {
      stick.wallSlideSide = touchedWallSide;
      stick.wallEdgeX = touchedWallEdgeX;
      stick.wallTopY = touchedWallTopY;
    }
  } else {
    stick.wallSlideSide = 0;
  }

  // Advance run stride phase smoothly
  if (stick.grounded && Math.abs(stick.vx) > 20 && stick.pushingSide === 0) {
    stick.stridePhase += Math.abs(stick.vx) * clampedDt * 0.068;
  }

  // Subtle airborne stretch based on vertical velocity
  if (!stick.grounded && Math.abs(stick.vy) > 120) {
    const stretch = clamp(Math.abs(stick.vy) / 850, 0, 0.14) * cfg.squashStretchFactor;
    stick.squashX += (1 - stretch * 0.8 - stick.squashX) * Math.min(1, clampedDt * 12);
    stick.squashY += (1 + stretch - stick.squashY) * Math.min(1, clampedDt * 12);
  }

  const accelX = (stick.vx - stick.prevVx) / Math.max(0.001, clampedDt);
  updateFluidSprings(stick, clampedDt, accelX);

  return events;
}

function updateFluidSprings(stick: FluidStickState, dt: number, accelX: number): void {
  const cfg = FLUID_STICK_CONFIG;
  const speedRatio = clamp(stick.vx / cfg.maxRunSpeed, -1, 1);

  // Target torso lean from horizontal velocity + acceleration momentum
  let targetLean = speedRatio * 0.24 * cfg.leanIntensity + clamp(accelX / 3600, -0.18, 0.18) * cfg.leanIntensity;
  if (stick.pushingSide !== 0) {
    targetLean = stick.pushingSide * 0.32;
  } else if (stick.wallSlideSide !== 0) {
    targetLean = -stick.wallSlideSide * 0.16;
  } else if (stick.skidTimer > 0) {
    targetLean = -stick.facing * 0.22;
  }

  // Spring-damper for torso lean
  const k = cfg.springStiffness * 10;
  const d = cfg.springDamping * 18;
  stick.leanVel += ((targetLean - stick.leanAngle) * k - stick.leanVel * d) * dt;
  stick.leanAngle += stick.leanVel * dt;

  // Spring-damper follow-through lag for head & trailing arms
  const targetHeadLag = clamp(-accelX * 0.0022, -6, 6);
  stick.headLagVx += ((targetHeadLag - stick.headLagX) * (k * 0.8) - stick.headLagVx * (d * 0.75)) * dt;
  stick.headLagX += stick.headLagVx * dt;

  const targetArmLag = clamp(-accelX * 0.0035, -9, 9);
  stick.armLagVx += ((targetArmLag - stick.armLagX) * (k * 0.7) - stick.armLagVx * (d * 0.7)) * dt;
  stick.armLagX += stick.armLagVx * dt;

  // Recover squash & stretch smoothly back to (1, 1)
  const recover = Math.min(1, dt * 11);
  stick.squashX += (1 - stick.squashX) * recover;
  stick.squashY += (1 - stick.squashY) * recover;
}

/**
 * Procedural vector renderer for "Fluid Stick".
 * Renders a 2-segment curved spine, circular head, and 4 smooth Bézier-curved limbs driven by 2-bone IK.
 */
export function renderFluidStick(
  ctx: CanvasRenderingContext2D,
  stick: FluidStickState,
  _elapsed: number
): void {
  const cfg = FLUID_STICK_CONFIG;
  const f = stick.facing;
  const speedRatio = clamp(Math.abs(stick.vx) / cfg.maxRunSpeed, 0, 1);
  const isMoving = stick.grounded && Math.abs(stick.vx) > 20 && stick.pushingSide === 0;
  const sinP = Math.sin(stick.stridePhase);
  const cosP = Math.cos(stick.stridePhase);
  const breath = stick.grounded && !isMoving ? Math.sin(stick.idlePhase * 2.5) * 1.1 : 0;
  const runBounce = isMoving ? Math.abs(sinP) * 3.2 * speedRatio : 0;

  const footOffset = cfg.thighLen + cfg.shinLen;
  const anchorY = stick.y + footOffset; // ground contact pivot for squash & stretch

  ctx.save();
  ctx.translate(stick.x, anchorY);
  ctx.scale(stick.squashX, stick.squashY);
  ctx.translate(-stick.x, -anchorY);

  // Soft ground contact shadow
  if (stick.grounded) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.34)';
    ctx.beginPath();
    ctx.ellipse(stick.x, anchorY + 1, 14 + speedRatio * 4, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 1. Flexible 2-segment spine (Pelvis -> MidSpine -> Chest -> Neck -> Head)
  const px = stick.x;
  const py = stick.y - runBounce;
  const lean = stick.leanAngle;

  const chestX = px + Math.sin(lean) * cfg.spinePelvisToChest;
  const chestY = py - Math.cos(lean) * cfg.spinePelvisToChest + breath * 0.4;
  const neckX = chestX + Math.sin(lean * 1.1) * cfg.spineChestToNeck;
  const neckY = chestY - Math.cos(lean * 1.1) * cfg.spineChestToNeck + breath * 0.3;
  const headX = neckX + Math.sin(lean * 0.8) * cfg.neckToHead + stick.headLagX;
  const headY = neckY - Math.cos(lean * 0.8) * cfg.neckToHead;

  // 2. Compute 2-bone IK targets for Legs
  let lFootX = px - f * 5.0;
  let lFootY = py + footOffset;
  let rFootX = px + f * 5.0;
  let rFootY = py + footOffset;

  if (stick.ledgeGrabSide !== 0 || stick.mantleTimer > 0) {
    const swing = Math.sin(stick.idlePhase * 4.5) * 4;
    lFootX = px - stick.ledgeGrabSide * 5 + swing;
    lFootY = py + footOffset - 3;
    rFootX = px - stick.ledgeGrabSide * 2 - swing;
    rFootY = py + footOffset - 5;
  } else if (stick.wallSlideSide !== 0) {
    const s = stick.wallSlideSide;
    lFootX = stick.wallEdgeX - s * 4;
    lFootY = py + 28;
    rFootX = stick.wallEdgeX - s * 7;
    rFootY = py + 34;
  } else if (!stick.grounded) {
    const airTuck = stick.vy < 0 ? 7 : 3;
    lFootX = px + f * 8;
    lFootY = py + footOffset - airTuck;
    rFootX = px - f * 7;
    rFootY = py + footOffset - airTuck * 0.5;
  } else if (stick.pushingSide !== 0) {
    const ps = stick.pushingSide;
    lFootX = px - ps * 10;
    lFootY = py + footOffset;
    rFootX = px + ps * 5;
    rFootY = py + footOffset;
  } else if (isMoving) {
    const strideAmp = 12.5 + speedRatio * 8.5;
    const lLift = cosP > 0 ? cosP * (8 + speedRatio * 4.5) : 0;
    const rLift = cosP < 0 ? -cosP * (8 + speedRatio * 4.5) : 0;
    const lCurl = sinP < -0.3 ? (-sinP - 0.3) * 4.5 * speedRatio : 0;
    const rCurl = sinP > 0.3 ? (sinP - 0.3) * 4.5 * speedRatio : 0;
    lFootX = px + f * (sinP * strideAmp);
    lFootY = py + footOffset - lLift - lCurl;
    rFootX = px - f * (sinP * strideAmp);
    rFootY = py + footOffset - rLift - rCurl;
  }

  const lLeg = solveTwoBoneIK(px, py, lFootX, lFootY, cfg.thighLen, cfg.shinLen, f, 0);
  const rLeg = solveTwoBoneIK(px, py, rFootX, rFootY, cfg.thighLen, cfg.shinLen, f, 0);

  // 3. Compute 2-bone IK targets for Arms
  let lHandX = neckX - f * 6.5 + stick.armLagX * 0.6;
  let lHandY = neckY + 19.5 + breath;
  let rHandX = neckX + f * 6.5 + stick.armLagX * 0.6;
  let rHandY = neckY + 19.0 + breath;

  if (stick.ledgeGrabSide !== 0) {
    // Snap both hands via IK directly onto the window title bar edge
    lHandX = stick.ledgeEdgeX;
    lHandY = stick.ledgeTopY;
    rHandX = stick.ledgeEdgeX - stick.ledgeGrabSide * 3;
    rHandY = stick.ledgeTopY + 2;
  } else if (stick.mantleTimer > 0) {
    lHandX = stick.ledgeEdgeX + stick.ledgeGrabSide * 6;
    lHandY = stick.ledgeTopY;
    rHandX = stick.ledgeEdgeX + stick.ledgeGrabSide * 10;
    rHandY = stick.ledgeTopY;
  } else if (stick.wallSlideSide !== 0) {
    const s = stick.wallSlideSide;
    lHandX = stick.wallEdgeX - s * 2;
    lHandY = neckY - 4;
    rHandX = neckX - s * 11;
    rHandY = neckY + 11;
  } else if (stick.pushingSide !== 0) {
    lHandX = stick.pushEdgeX - stick.pushingSide * 2;
    lHandY = neckY + 4;
    rHandX = stick.pushEdgeX - stick.pushingSide * 2;
    rHandY = neckY + 11;
  } else if (!stick.grounded) {
    const armUp = stick.vy < 0 ? -7 : -3;
    lHandX = neckX - f * 13 + stick.armLagX;
    lHandY = neckY + 6 + armUp;
    rHandX = neckX + f * 13 + stick.armLagX;
    rHandY = neckY + 4 + armUp;
  } else if (isMoving) {
    const armAmp = 10.5 + speedRatio * 5.5;
    rHandX = neckX + f * (sinP * armAmp + 2.0) + stick.armLagX * 0.4;
    rHandY = neckY + 15.0 - sinP * 4.0 * speedRatio;
    lHandX = neckX - f * (sinP * armAmp - 2.0) + stick.armLagX * 0.4;
    lHandY = neckY + 15.0 + sinP * 4.0 * speedRatio;
  }

  // Override front hand with dynamic IK reach when interacting with a desktop button
  if (stick.interactReach && stick.interactReach.active) {
    const t = Math.sin(clamp(stick.interactReach.elapsed / stick.interactReach.duration, 0, 1) * Math.PI);
    rHandX = rHandX + (stick.interactReach.targetX - rHandX) * t;
    rHandY = rHandY + (stick.interactReach.targetY - rHandY) * t;
  }

  const lArm = solveTwoBoneIK(neckX, neckY, lHandX, lHandY, cfg.upperArmLen, cfg.lowerArmLen, -f, 0.85);
  const rArm = solveTwoBoneIK(neckX, neckY, rHandX, rHandY, cfg.upperArmLen, cfg.lowerArmLen, -f, 0.85);

  // 4. Draw smooth Bézier-curved anatomy with rounded caps
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = cfg.strokeThickness;

  // Helper to draw a limb as a smooth quadratic Bézier curve through its IK joint
  const drawCurvedLimb = (
    sx: number,
    sy: number,
    jx: number,
    jy: number,
    ex: number,
    ey: number
  ) => {
    // Control point pushed slightly beyond joint so the curve passes naturally through the joint arc
    const cx = jx * 1.15 - (sx + ex) * 0.075;
    const cy = jy * 1.15 - (sy + ey) * 0.075;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
  };

  // Back limbs (slightly subtle depth)
  drawCurvedLimb(px, py, lLeg.jx, lLeg.jy, lLeg.ex, lLeg.ey);
  drawCurvedLimb(neckX, neckY, lArm.jx, lArm.jy, lArm.ex, lArm.ey);

  // Flexible 2-segment curved spine (pelvis -> chest -> neck)
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.quadraticCurveTo(chestX, chestY, neckX, neckY);
  ctx.stroke();

  // Front limbs
  drawCurvedLimb(px, py, rLeg.jx, rLeg.jy, rLeg.ex, rLeg.ey);
  drawCurvedLimb(neckX, neckY, rArm.jx, rArm.jy, rArm.ex, rArm.ey);

  // Circular head with clean rounded stroke
  ctx.fillStyle = cfg.headFill;
  ctx.beginPath();
  ctx.arc(headX, headY, cfg.headRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = cfg.strokeThickness * 0.88;
  ctx.stroke();

  ctx.restore();
}
