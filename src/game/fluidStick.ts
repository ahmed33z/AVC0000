import {
  applyWindowPushFromStickman,
  closeAppFromStickman,
  getActiveSolidRects,
  minimizeAppFromStickman,
  openAppFromStickman,
  TASKBAR_HEIGHT,
  triggerStartMenuByCursor,
} from './desktopState';
import {
  AppId,
  CursorEnemyState,
  DesktopWorld,
  DrawnCreatureState,
  DroppedSword,
  InputState,
} from './types';

/**
 * Exposed configuration for the 3rd playable character ("Fluid Stick").
 * Tweak these values freely to adjust visuals, pacing, wall-cling, and action feel.
 */
export const FLUID_STICK_CONFIG = {
  color: '#10B981', // Emerald green — distinct from Orange (#FF6B2B) and Blue (#38BDF8)
  headFill: '#10B981', // Solid filled head
  headOutline: '#059669',
  accentGlow: 'rgba(16, 185, 129, 0.25)',
  strokeThickness: 5.0,
  headRadius: 9.5,
  leanIntensity: 0.92,
  // Calm, weighty spring response
  springStiffness: 11.5,
  springDamping: 0.86,
  squashStretchFactor: 0.9,
  // Wall-cling & timed release tuning (matches Orange's rules & posture)
  maxHangTime: 2.0,
  releaseAnimDuration: 0.34,
  hangSwingAmount: 0.75,
  hangSwingSpeed: 3.4,
  wallRegrabCooldown: 0.38,
  // Wide, calm Alan Becker-style running tuning
  strideLength: 27.5,
  strideHeight: 13.5,
  runLeanAngle: 0.3,
  runCycleSpeed: 0.056,
  // Movement & wall-jump physics
  maxRunSpeed: 300,
  maxAirSpeed: 225,
  groundAccel: 2300,
  airAccel: 1150,
  gravity: 1820,
  maxFallSpeed: 740,
  jumpVelocity: -610,
  wallJumpVx: 245,
  wallJumpVy: -575,
  // Attack, Grab & Throw animation durations
  attackDuration: 0.34,
  attackCooldown: 0.24,
  grabDuration: 0.24,
  throwDuration: 0.36,
  throwSpeedX: 680,
  throwSpeedY: -140,
  // Anatomy proportions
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

export interface FluidSwordPickupReach {
  active: boolean;
  swordId: number;
  targetX: number;
  targetY: number;
  elapsed: number;
  duration: number;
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
  // Wall-cling state (matching Orange's rules & posture)
  wallClingSide: -1 | 0 | 1; // -1 = left wall, +1 = right wall
  wallEdgeX: number;
  wallTopY: number;
  wallNearLedge: boolean;
  wallClingTimer: number;
  wallReleaseTimer: number;
  wallRegrabCooldown: number;
  lastWallClingSide: -1 | 0 | 1;
  wallExhaustedSide: -1 | 0 | 1;
  wallJumpLockTimer: number;
  hangSwingPhase: number;
  hangSwingAmp: number;
  // Mantle onto window top edge
  mantleTimer: number;
  mantleDuration: number;
  mantleStartX: number;
  mantleStartY: number;
  mantleTargetX: number;
  mantleTargetY: number;
  // Pushing & braking skid
  pushingSide: -1 | 0 | 1;
  pushEdgeX: number;
  skidTimer: number;
  stridePhase: number;
  idlePhase: number;
  idleSettleTimer: number;
  stopStridePhase: number;
  highFallTimer: number;
  highFallDuration: number;
  fallPeakY: number;
  // Spring-damped follow-through & squash/stretch
  leanAngle: number;
  leanVel: number;
  headLagX: number;
  headLagVx: number;
  armLagX: number;
  armLagVx: number;
  squashX: number;
  squashY: number;
  // Desktop UI IK reach
  interactReach: FluidInteractReach | null;
  // Real world sword / combat state
  hasSword: boolean;
  swordPickupReach: FluidSwordPickupReach | null;
  attackTimer: number;
  attackCooldown: number;
  attackComboStep: 0 | 1;
  attackHitApplied: boolean;
  throwTimer: number;
  throwReleased: boolean;
  hp: number;
  maxHp: number;
}

export interface FluidStickEvents {
  jumped: boolean;
  wallJumped: boolean;
  landed: boolean;
  attacked: boolean;
  pickedUpSword: boolean;
  threwSword: boolean;
  hitCreature: boolean;
  openedAppId: AppId | null;
  closedAppId: AppId | null;
  minimizedAppId: AppId | null;
  toggledStartMenu: boolean;
}

let nextFluidSwordId = 9000;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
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
    wallClingSide: 0,
    wallEdgeX: 0,
    wallTopY: 0,
    wallNearLedge: false,
    wallClingTimer: 0,
    wallReleaseTimer: 0,
    wallRegrabCooldown: 0,
    lastWallClingSide: 0,
    wallExhaustedSide: 0,
    wallJumpLockTimer: 0,
    hangSwingPhase: 0,
    hangSwingAmp: 0,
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
    idleSettleTimer: 0.8,
    stopStridePhase: 0,
    highFallTimer: 0,
    highFallDuration: 1.05,
    fallPeakY: floorY - footOffset,
    leanAngle: 0,
    leanVel: 0,
    headLagX: 0,
    headLagVx: 0,
    armLagX: 0,
    armLagVx: 0,
    squashX: 1,
    squashY: 1,
    interactReach: null,
    hasSword: false,
    swordPickupReach: null,
    attackTimer: 0,
    attackCooldown: 0,
    attackComboStep: 0,
    attackHitApplied: false,
    throwTimer: 0,
    throwReleased: false,
    hp: 100,
    maxHp: 100,
  };
}

function tryStartFluidInteract(stick: FluidStickState, world: DesktopWorld): void {
  if (stick.interactReach && stick.interactReach.active) return;

  let bestDist = 72;
  let bestTarget: Omit<FluidInteractReach, 'active' | 'elapsed' | 'duration' | 'triggered'> | null = null;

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
      duration: 0.3,
      triggered: false,
    };
  }
}

export function stepFluidStick(
  stick: FluidStickState,
  world: DesktopWorld,
  input: InputState,
  dt: number,
  cursor?: CursorEnemyState,
  creatures?: DrawnCreatureState[]
): FluidStickEvents {
  const events: FluidStickEvents = {
    jumped: false,
    wallJumped: false,
    landed: false,
    attacked: false,
    pickedUpSword: false,
    threwSword: false,
    hitCreature: false,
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
  if (stick.wallRegrabCooldown > 0) stick.wallRegrabCooldown = Math.max(0, stick.wallRegrabCooldown - clampedDt);
  if (stick.skidTimer > 0) stick.skidTimer = Math.max(0, stick.skidTimer - clampedDt);
  if (stick.attackTimer > 0) stick.attackTimer = Math.max(0, stick.attackTimer - clampedDt);
  if (stick.attackCooldown > 0) stick.attackCooldown = Math.max(0, stick.attackCooldown - clampedDt);
  if (stick.highFallTimer > 0) stick.highFallTimer = Math.max(0, stick.highFallTimer - clampedDt);

  if (stick.highFallTimer > 0) {
    const highFallElapsedRatio = 1 - stick.highFallTimer / Math.max(0.01, stick.highFallDuration);
    const wantsCancel =
      input.jumpPressed ||
      input.left ||
      input.right ||
      input.attackPressed ||
      input.dashPressed;
    if ((highFallElapsedRatio > 0.45 && wantsCancel) || !stick.grounded || stick.wallClingSide !== 0) {
      stick.highFallTimer = 0;
    }
  }

  if (stick.grounded || stick.wallClingSide !== 0 || stick.mantleTimer > 0) {
    stick.fallPeakY = stick.y;
  } else {
    stick.fallPeakY = Math.min(stick.fallPeakY, stick.y);
  }

  const canAct = stick.highFallTimer <= 0;

  // 0a. Complete ongoing real DroppedSword pickup reach
  if (cursor && !stick.hasSword && stick.swordPickupReach && stick.swordPickupReach.active) {
    const reach = stick.swordPickupReach;
    reach.elapsed += clampedDt;
    const swIdx = cursor.droppedSwords.findIndex((s) => s.id === reach.swordId);
    if (swIdx < 0) {
      stick.swordPickupReach = null;
    } else {
      const sw = cursor.droppedSwords[swIdx];
      reach.targetX = sw.x;
      reach.targetY = sw.y;
      if (reach.elapsed >= reach.duration * 0.5) {
        stick.hasSword = true;
        cursor.droppedSwords.splice(swIdx, 1);
        stick.swordPickupReach = null;
        events.pickedUpSword = true;
      }
    }
  }

  // 0b. Mid-air catch of real rebounding/falling DroppedSwords (same as Orange)
  if (cursor && !stick.hasSword && !stick.swordPickupReach && stick.wallClingSide === 0) {
    for (let i = 0; i < cursor.droppedSwords.length; i++) {
      const sw = cursor.droppedSwords[i];
      if (sw.grounded || sw.thrownByPlayer) continue;
      const d = Math.hypot(sw.x - stick.x, sw.y - (stick.y - 10));
      if (d < 44 || (input.pickThrowPressed && d < 92)) {
        stick.facing = sw.x >= stick.x ? 1 : -1;
        stick.hasSword = true;
        cursor.droppedSwords.splice(i, 1);
        events.pickedUpSword = true;
        break;
      }
    }
  }

  // 0c. Advance real sword throw animation & spawn actual DroppedSword into cursor.droppedSwords
  if (stick.throwTimer > 0) {
    stick.throwTimer = Math.max(0, stick.throwTimer - clampedDt);
    const throwProgress = 1 - stick.throwTimer / Math.max(0.01, cfg.throwDuration);
    if (!stick.throwReleased && throwProgress >= 0.36) {
      stick.throwReleased = true;
      if (stick.hasSword && cursor) {
        stick.hasSword = false;
        const speedX = stick.facing * cfg.throwSpeedX + stick.vx * 0.25;
        const speedY = cfg.throwSpeedY;
        const thrownSword: DroppedSword = {
          id: nextFluidSwordId++,
          x: stick.x + stick.facing * 20,
          y: stick.y - 20,
          vx: speedX,
          vy: speedY,
          angle: Math.atan2(speedY, speedX),
          grounded: false,
          length: 44,
          glowPhase: 0,
          thrownByPlayer: true,
          hitCooldown: 0,
        };
        cursor.droppedSwords.push(thrownSword);
        events.threwSword = true;
      }
    }
  }

  // 0d. Apply melee / sword attack damage to real DrawnCreatureState enemies at strike peak
  if (creatures && stick.attackTimer > 0 && !stick.attackHitApplied) {
    const t = 1 - stick.attackTimer / Math.max(0.01, cfg.attackDuration);
    if (t >= 0.28 && t <= 0.62) {
      const reachRange = stick.hasSword ? 68 : 48;
      const strikeX = stick.x + stick.facing * (stick.hasSword ? 34 : 22);
      const strikeY = stick.y - 16;
      for (const c of creatures) {
        if (c.status === 'drawing' || c.points.length === 0) continue;
        const cPt = c.points[0];
        const dist = Math.hypot(cPt.x - strikeX, cPt.y - strikeY);
        if (dist < reachRange) {
          c.hp -= stick.hasSword ? 36 : 18;
          for (const pt of c.points) {
            pt.prevX = pt.x - stick.facing * (stick.hasSword ? 5.0 : 3.4);
            pt.prevY = pt.y + 3.0;
          }
          c.hitFlash = 0.24;
          stick.attackHitApplied = true;
          events.hitCreature = true;
          break;
        }
      }
    }
  }

  if (input.jumpPressed && canAct) {
    stick.jumpBufferTimer = 0.13;
  }
  if (input.interactPressed && canAct) {
    tryStartFluidInteract(stick, world);
  }

  // Wire Attack / Punch / Sword Swing control
  if (canAct && input.attackPressed && stick.attackCooldown <= 0 && stick.wallClingSide === 0 && stick.mantleTimer <= 0) {
    stick.attackTimer = cfg.attackDuration;
    stick.attackCooldown = cfg.attackCooldown;
    stick.attackComboStep = stick.attackComboStep === 0 ? 1 : 0;
    stick.attackHitApplied = false;
    if (stick.grounded && !stick.hasSword) {
      stick.vx += stick.facing * 55;
    }
    stick.squashX = 1 + 0.06 * cfg.squashStretchFactor;
    stick.squashY = 1 - 0.05 * cfg.squashStretchFactor;
    events.attacked = true;
  }

  // Wire Grab / Pick Up (real dropped swords ONLY) and Throw (real held sword ONLY)
  if (canAct && input.pickThrowPressed && cursor && stick.wallClingSide === 0 && stick.mantleTimer <= 0) {
    if (!stick.hasSword && !stick.swordPickupReach && stick.throwTimer <= 0) {
      // Find closest real DroppedSword from cursor-drawn enemies
      let bestIdx = -1;
      let bestDist = 74;
      for (let i = 0; i < cursor.droppedSwords.length; i++) {
        const sw = cursor.droppedSwords[i];
        const dPelvis = Math.hypot(sw.x - stick.x, sw.y - (stick.y + 8));
        const dFoot = Math.hypot(sw.x - stick.x, sw.y - (stick.y + footOffset));
        const d = Math.min(dPelvis, dFoot);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        const picked = cursor.droppedSwords[bestIdx];
        stick.facing = picked.x >= stick.x ? 1 : -1;
        stick.swordPickupReach = {
          active: true,
          swordId: picked.id,
          targetX: picked.x,
          targetY: picked.y,
          elapsed: 0,
          duration: cfg.grabDuration,
        };
      }
    } else if (stick.hasSword && stick.throwTimer <= 0) {
      stick.throwTimer = cfg.throwDuration;
      stick.throwReleased = false;
    }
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

  const moveDir = canAct ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;

  // 1. Handle ongoing smooth Ledge Mantle onto window title bar
  if (stick.mantleTimer > 0) {
    stick.mantleTimer = Math.max(0, stick.mantleTimer - clampedDt);
    const t = 1 - stick.mantleTimer / Math.max(0.01, stick.mantleDuration);
    const ease = smoothstep(t);
    stick.x = lerp(stick.mantleStartX, stick.mantleTargetX, ease);
    stick.y = lerp(stick.mantleStartY, stick.mantleTargetY, ease) - Math.sin(t * Math.PI) * 9;
    stick.vx = 0;
    stick.vy = 0;
    if (stick.mantleTimer <= 0) {
      stick.x = stick.mantleTargetX;
      stick.y = stick.mantleTargetY;
      stick.grounded = true;
      stick.wallClingSide = 0;
      stick.wallNearLedge = false;
      stick.wallExhaustedSide = 0;
    }
    stick.idleSettleTimer = 0;
    updateFluidSprings(stick, clampedDt, 0);
    return events;
  }

  // 2. Handle active Wall-Cling (matching Orange's exact rules & posture)
  if (stick.wallClingSide !== 0) {
    const wallSide = stick.wallClingSide;
    const awayDir = (-wallSide) as -1 | 1;
    stick.vx = 0;
    stick.vy = 0;
    stick.grounded = false;
    // Match Orange: face AWAY from the wall while clinging
    stick.facing = awayDir;
    stick.hangSwingPhase += clampedDt * cfg.hangSwingSpeed;
    stick.hangSwingAmp += (0.35 - stick.hangSwingAmp) * Math.min(1, clampedDt * 2.2);

    // 2a. Currently playing the calm unclench / release animation before falling
    if (stick.wallReleaseTimer > 0) {
      stick.wallReleaseTimer = Math.max(0, stick.wallReleaseTimer - clampedDt);
      const releaseT = 1 - stick.wallReleaseTimer / Math.max(0.01, cfg.releaseAnimDuration);
      stick.x += awayDir * 14 * clampedDt;
      stick.y += (10 + releaseT * 32) * clampedDt;

      if (stick.jumpBufferTimer > 0) {
        stick.vx = awayDir * cfg.wallJumpVx;
        stick.vy = cfg.wallJumpVy;
        stick.facing = awayDir;
        stick.lastWallClingSide = wallSide;
        stick.wallExhaustedSide = 0;
        stick.wallClingSide = 0;
        stick.wallReleaseTimer = 0;
        stick.wallClingTimer = 0;
        stick.wallRegrabCooldown = cfg.wallRegrabCooldown;
        stick.wallJumpLockTimer = 0.13;
        stick.jumpBufferTimer = 0;
        stick.squashX = 1 - 0.13 * cfg.squashStretchFactor;
        stick.squashY = 1 + 0.15 * cfg.squashStretchFactor;
        events.wallJumped = true;
      } else if (stick.wallReleaseTimer <= 0) {
        stick.vx = awayDir * 48;
        stick.vy = 65;
        stick.lastWallClingSide = wallSide;
        stick.wallExhaustedSide = wallSide;
        stick.wallClingSide = 0;
        stick.wallClingTimer = 0;
        stick.wallNearLedge = false;
        stick.wallRegrabCooldown = cfg.wallRegrabCooldown;
      }
      updateFluidSprings(stick, clampedDt, 0);
      return events;
    }

    // 2b. Active wall-cling hold:
    // Jump while clinging -> wall-jump toward opposite direction
    if (stick.jumpBufferTimer > 0) {
      stick.vx = awayDir * cfg.wallJumpVx;
      stick.vy = cfg.wallJumpVy;
      stick.facing = awayDir;
      stick.lastWallClingSide = wallSide;
      stick.wallExhaustedSide = 0;
      stick.wallClingSide = 0;
      stick.wallClingTimer = 0;
      stick.wallNearLedge = false;
      stick.wallRegrabCooldown = cfg.wallRegrabCooldown;
      stick.wallJumpLockTimer = 0.13;
      stick.jumpBufferTimer = 0;
      stick.squashX = 1 - 0.13 * cfg.squashStretchFactor;
      stick.squashY = 1 + 0.15 * cfg.squashStretchFactor;
      events.wallJumped = true;
      updateFluidSprings(stick, clampedDt, 0);
      return events;
    }

    // Directional input away from the wall WITHOUT jumping -> immediately detach
    if (moveDir === awayDir) {
      stick.lastWallClingSide = wallSide;
      stick.wallClingSide = 0;
      stick.wallClingTimer = 0;
      stick.wallNearLedge = false;
      stick.wallRegrabCooldown = cfg.wallRegrabCooldown;
      stick.vx = awayDir * 55;
      stick.vy = 35;
      updateFluidSprings(stick, clampedDt, 0);
      return events;
    }

    // Mantle onto window top if near ledge and pressing Up
    if (stick.wallNearLedge && input.up) {
      stick.mantleDuration = 0.28;
      stick.mantleTimer = stick.mantleDuration;
      stick.mantleStartX = stick.x;
      stick.mantleStartY = stick.y;
      stick.mantleTargetX = stick.wallEdgeX + wallSide * 18;
      stick.mantleTargetY = stick.wallTopY - footOffset;
      stick.facing = wallSide;
      stick.wallClingTimer = 0;
      events.jumped = true;
      updateFluidSprings(stick, clampedDt, 0);
      return events;
    }

    // Timed hold expires -> play clear unclench/release animation and fall naturally
    stick.wallClingTimer += clampedDt;
    if (stick.wallClingTimer >= cfg.maxHangTime) {
      stick.wallReleaseTimer = cfg.releaseAnimDuration;
    }

    stick.idleSettleTimer = 0;
    updateFluidSprings(stick, clampedDt, 0);
    return events;
  }

  const wasGrounded = stick.grounded;
  stick.prevVx = stick.vx;

  // 3. Horizontal acceleration & skid/turn detection
  if (stick.highFallTimer > 0) {
    stick.vx = 0;
  } else if (moveDir === 0 && stick.interactReach?.active) {
    stick.vx = 0;
  } else if (stick.wallJumpLockTimer <= 0) {
    const maxSpeed = stick.grounded ? cfg.maxRunSpeed : cfg.maxAirSpeed;
    const accel = stick.grounded ? cfg.groundAccel : cfg.airAccel;
    if (moveDir !== 0) {
      if (stick.grounded && Math.abs(stick.vx) > 135 && Math.sign(stick.vx) !== moveDir) {
        stick.skidTimer = 0.17;
      }
      stick.facing = moveDir as 1 | -1;
      const targetVx = moveDir * maxSpeed;
      const diff = targetVx - stick.vx;
      stick.vx += Math.sign(diff) * Math.min(Math.abs(diff), accel * clampedDt);
    } else {
      const friction = stick.grounded ? 1950 : 400;
      if (Math.abs(stick.vx) <= friction * clampedDt) {
        stick.vx = 0;
      } else {
        stick.vx -= Math.sign(stick.vx) * friction * clampedDt;
      }
    }
  }

  // 4. Ground / Coyote Jump execution
  if (stick.jumpBufferTimer > 0 && stick.coyoteTimer > 0) {
    stick.vy = cfg.jumpVelocity;
    stick.grounded = false;
    stick.coyoteTimer = 0;
    stick.jumpBufferTimer = 0;
    stick.squashX = 1 - 0.14 * cfg.squashStretchFactor;
    stick.squashY = 1 + 0.16 * cfg.squashStretchFactor;
    events.jumped = true;
  }

  // Variable jump height cut on early release
  if (!input.jumpHeld && stick.vy < -240) {
    stick.vy *= 0.87;
  }

  // 5. Gravity
  stick.vy = Math.min(stick.vy + cfg.gravity * clampedDt, cfg.maxFallSpeed);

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
  let touchedWallIsWindow = false;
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
          touchedWallIsWindow = Boolean(rect.appId);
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
          touchedWallIsWindow = Boolean(rect.appId);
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
    stick.wallClingSide = 0;
    stick.wallRegrabCooldown = 0;
    stick.wallExhaustedSide = 0;
    if (!wasGrounded && impactVy > 160) {
      const fallDrop = stick.y - stick.fallPeakY;
      if (fallDrop >= 205 && impactVy >= 520) {
        stick.highFallDuration = 1.05;
        stick.highFallTimer = 1.05;
        stick.vx = 0;
        stick.squashX = 1.28;
        stick.squashY = 0.72;
      } else {
        const squashAmt = clamp(impactVy / 650, 0.25, 1.0) * 0.18 * cfg.squashStretchFactor;
        stick.squashX = 1 + squashAmt;
        stick.squashY = 1 - squashAmt;
      }
      stick.fallPeakY = stick.y;
      events.landed = true;
    }
  } else if (
    touchedWallSide !== 0 &&
    moveDir === touchedWallSide &&
    touchedWallSide !== stick.wallExhaustedSide &&
    (stick.wallRegrabCooldown <= 0 || touchedWallSide !== stick.lastWallClingSide)
  ) {
    // Match Orange's Cling Condition: attach when touching wall WHILE holding toward it
    stick.wallClingSide = touchedWallSide;
    stick.wallEdgeX = touchedWallEdgeX;
    stick.wallTopY = touchedWallTopY;
    stick.wallNearLedge =
      touchedWallIsWindow && touchedWallTopY > 30 && Math.abs((stick.y - 22) - touchedWallTopY) < 26;
    stick.wallClingTimer = 0;
    stick.wallReleaseTimer = 0;
    stick.hangSwingPhase = 0;
    stick.hangSwingAmp = clamp(Math.abs(stick.vy) / 520 + 0.35, 0.35, 1.05);
    stick.facing = (-touchedWallSide) as -1 | 1;
    stick.vy = 0;
    stick.squashX = 1 - 0.06 * cfg.squashStretchFactor;
    stick.squashY = 1 + 0.08 * cfg.squashStretchFactor;
  }

  // Advance calm, wide Alan Becker run stride phase + subtle foot-strike squash
  if (stick.grounded && Math.abs(stick.vx) > 20 && stick.pushingSide === 0) {
    const prevStepIdx = Math.floor(stick.stridePhase / Math.PI);
    stick.stridePhase += Math.abs(stick.vx) * clampedDt * cfg.runCycleSpeed;
    const nextStepIdx = Math.floor(stick.stridePhase / Math.PI);
    const runRatio = clamp(Math.abs(stick.vx) / cfg.maxRunSpeed, 0, 1);
    if (nextStepIdx !== prevStepIdx && runRatio > 0.38) {
      const strikeSquash = 0.065 * runRatio * cfg.squashStretchFactor;
      stick.squashX = Math.max(stick.squashX, 1 + strikeSquash);
      stick.squashY = Math.min(stick.squashY, 1 - strikeSquash);
    }
  }

  // Subtle airborne stretch based on vertical velocity
  if (!stick.grounded && Math.abs(stick.vy) > 120) {
    const stretch = clamp(Math.abs(stick.vy) / 900, 0, 0.12) * cfg.squashStretchFactor;
    stick.squashX += (1 - stretch * 0.75 - stick.squashX) * Math.min(1, clampedDt * 9);
    stick.squashY += (1 + stretch - stick.squashY) * Math.min(1, clampedDt * 9);
  }

  const isRestingAtStop =
    stick.grounded &&
    stick.highFallTimer <= 0 &&
    moveDir === 0 &&
    Math.abs(stick.vx) <= 15 &&
    stick.wallClingSide === 0 &&
    stick.mantleTimer <= 0 &&
    stick.attackTimer <= 0 &&
    stick.throwTimer <= 0 &&
    stick.pushingSide === 0 &&
    stick.skidTimer <= 0 &&
    !stick.interactReach?.active &&
    !stick.swordPickupReach?.active;
  if (isRestingAtStop) {
    stick.idleSettleTimer = Math.min(2.0, stick.idleSettleTimer + clampedDt);
  } else {
    stick.idleSettleTimer = 0;
    stick.stopStridePhase = stick.stridePhase;
  }

  const accelX = (stick.vx - stick.prevVx) / Math.max(0.001, clampedDt);
  updateFluidSprings(stick, clampedDt, accelX);

  return events;
}

function updateFluidSprings(stick: FluidStickState, dt: number, accelX: number): void {
  const cfg = FLUID_STICK_CONFIG;
  const speedRatio = clamp(stick.vx / cfg.maxRunSpeed, -1, 1);

  let targetLean =
    speedRatio * cfg.runLeanAngle * cfg.leanIntensity +
    clamp(accelX / 4200, -0.16, 0.16) * cfg.leanIntensity;

  if (stick.wallClingSide !== 0) {
    const out = -stick.wallClingSide;
    if (stick.wallReleaseTimer > 0) {
      const u = 1 - stick.wallReleaseTimer / Math.max(0.01, cfg.releaseAnimDuration);
      targetLean = out * (0.28 + u * 0.18);
    } else {
      // Mirror Orange's outward-leaning wall-cling spine
      const sway = Math.sin(stick.hangSwingPhase) * 0.06 * stick.hangSwingAmp * cfg.hangSwingAmount;
      targetLean = out * 0.28 + sway;
    }
  } else if (stick.attackTimer > 0) {
    const t = 1 - stick.attackTimer / Math.max(0.01, cfg.attackDuration);
    if (t < 0.25) {
      targetLean = -stick.facing * 0.14;
    } else if (t < 0.65) {
      targetLean = stick.facing * 0.34;
    }
  } else if (stick.throwTimer > 0) {
    const t = 1 - stick.throwTimer / Math.max(0.01, cfg.throwDuration);
    if (t < 0.34) {
      targetLean = -stick.facing * 0.22;
    } else if (t < 0.72) {
      targetLean = stick.facing * 0.32;
    }
  } else if (stick.pushingSide !== 0) {
    targetLean = stick.pushingSide * 0.32;
  } else if (stick.skidTimer > 0) {
    targetLean = -stick.facing * 0.26;
  }

  const isRestingIdle =
    stick.grounded &&
    stick.highFallTimer <= 0 &&
    Math.abs(stick.vx) <= 2 &&
    stick.wallClingSide === 0 &&
    stick.attackTimer <= 0 &&
    stick.throwTimer <= 0 &&
    stick.pushingSide === 0 &&
    stick.skidTimer <= 0 &&
    !stick.interactReach?.active &&
    !stick.swordPickupReach?.active;

  const k = cfg.springStiffness * 9;
  const d = cfg.springDamping * (isRestingIdle ? 21 : 18);
  stick.leanVel += ((targetLean - stick.leanAngle) * k - stick.leanVel * d) * dt;
  stick.leanAngle += stick.leanVel * dt;

  const targetHeadLag = clamp(-accelX * 0.0016, -4.5, 4.5);
  stick.headLagVx += ((targetHeadLag - stick.headLagX) * (k * 0.75) - stick.headLagVx * (d * 0.8)) * dt;
  stick.headLagX += stick.headLagVx * dt;

  const targetArmLag = clamp(-accelX * 0.0024, -7, 7);
  stick.armLagVx += ((targetArmLag - stick.armLagX) * (k * 0.68) - stick.armLagVx * (d * 0.78)) * dt;
  stick.armLagX += stick.armLagVx * dt;

  const recover = Math.min(1, dt * (isRestingIdle && stick.idleSettleTimer >= 0.5 ? 13 : 8.5));
  stick.squashX += (1 - stick.squashX) * recover;
  stick.squashY += (1 - stick.squashY) * recover;

  if (isRestingIdle && stick.idleSettleTimer >= 0.5) {
    if (Math.abs(stick.leanAngle) < 0.004 && Math.abs(stick.leanVel) < 0.02) {
      stick.leanAngle = 0;
      stick.leanVel = 0;
    }
    if (Math.abs(stick.headLagX) < 0.03 && Math.abs(stick.headLagVx) < 0.2) {
      stick.headLagX = 0;
      stick.headLagVx = 0;
    }
    if (Math.abs(stick.armLagX) < 0.04 && Math.abs(stick.armLagVx) < 0.25) {
      stick.armLagX = 0;
      stick.armLagVx = 0;
    }
    if (Math.abs(1 - stick.squashX) < 0.003) {
      stick.squashX = 1;
      stick.squashY = 1;
    }
  }
}

/**
 * Procedural vector renderer for "Fluid Stick".
 * Renders a solid filled head, 2-segment curved spine, 4 smooth Bézier-curved limbs driven by 2-bone IK,
 * and the real Black Sword when picked up from cursor-drawn enemies.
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
  const breath = stick.grounded && !isMoving ? Math.sin(stick.idlePhase * 2.1) * 1.0 : 0;
  const runBounce = isMoving ? Math.abs(sinP) * (3.8 * speedRatio) : 0;

  const footOffset = cfg.thighLen + cfg.shinLen;
  const anchorY = stick.y + footOffset;

  ctx.save();
  ctx.translate(stick.x, anchorY);
  ctx.scale(stick.squashX, stick.squashY);
  ctx.translate(-stick.x, -anchorY);

  // Soft ground contact shadow
  if (stick.grounded) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.34)';
    ctx.beginPath();
    ctx.ellipse(stick.x, anchorY + 1, 14 + speedRatio * 5.5, 3.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle fatigue tremble right before wall-cling grip expires
  let hangTrembleX = 0;
  if (stick.wallClingSide !== 0 && stick.mantleTimer <= 0 && stick.wallReleaseTimer <= 0) {
    const timeLeft = cfg.maxHangTime - stick.wallClingTimer;
    if (timeLeft < 0.45 && timeLeft > 0) {
      hangTrembleX = Math.sin(stick.idlePhase * 32) * 1.1 * (1 - timeLeft / 0.45);
    }
  }

  const isHighFallRecover = stick.highFallTimer > 0 && stick.grounded;

  // 1. Flexible 2-segment spine (Pelvis -> Chest -> Neck -> Head)
  let px = stick.x + hangTrembleX;
  let py = stick.y - runBounce;
  const lean = stick.leanAngle;

  let chestX = px + Math.sin(lean) * cfg.spinePelvisToChest;
  let chestY = py - Math.cos(lean) * cfg.spinePelvisToChest + breath * 0.4;
  let neckX = chestX + Math.sin(lean * 1.12) * cfg.spineChestToNeck;
  let neckY = chestY - Math.cos(lean * 1.12) * cfg.spineChestToNeck + breath * 0.3;
  let headX = neckX + Math.sin(lean * 0.85) * cfg.neckToHead + stick.headLagX;
  let headY = neckY - Math.cos(lean * 0.85) * cfg.neckToHead;

  const hfU = isHighFallRecover
    ? clamp(1 - stick.highFallTimer / Math.max(0.01, stick.highFallDuration), 0, 1)
    : 0;
  let hfPushK = 0;
  let hfStandK = 0;
  if (isHighFallRecover) {
    let pelvisH = 6.5;
    let tilt = 1.48;
    if (hfU < 0.16) {
      const k = smoothstep(hfU / 0.16);
      pelvisH = lerp(22, 6.5, k);
      tilt = lerp(0.45, 1.48, k);
    } else if (hfU < 0.4) {
      pelvisH = 6.5;
      tilt = 1.48;
    } else if (hfU < 0.72) {
      const k = smoothstep((hfU - 0.4) / 0.32);
      pelvisH = lerp(6.5, 22.5, k);
      tilt = lerp(1.48, 0.52, k);
      hfPushK = k;
    } else {
      const k = smoothstep((hfU - 0.72) / 0.28);
      pelvisH = lerp(22.5, footOffset, k);
      tilt = 0.52 * (1 - k);
      hfPushK = 1;
      hfStandK = k;
    }
    const tAng = f * tilt;
    py = anchorY - pelvisH;
    chestX = px + Math.sin(tAng) * cfg.spinePelvisToChest;
    chestY = Math.min(anchorY - 6.0, py - Math.cos(tAng) * cfg.spinePelvisToChest);
    neckX = chestX + Math.sin(tAng * 1.02) * cfg.spineChestToNeck;
    neckY = Math.min(anchorY - 7.5, chestY - Math.cos(tAng * 1.02) * cfg.spineChestToNeck);
    headX = neckX + Math.sin(tAng * 0.96) * cfg.neckToHead;
    headY = Math.min(anchorY - 10.5, neckY - Math.cos(tAng * 0.96) * cfg.neckToHead);
  }

  const isGroundedIdlePose =
    stick.grounded &&
    !isMoving &&
    stick.wallClingSide === 0 &&
    stick.mantleTimer <= 0 &&
    stick.pushingSide === 0 &&
    stick.skidTimer <= 0;
  const restAdjustBlend = isGroundedIdlePose ? smoothstep((stick.idleSettleTimer - 0.5) / 0.25) : 1;
  const stopSin = Math.sin(stick.stopStridePhase) * (1 - restAdjustBlend);

  // 2. Compute 2-bone IK targets for Legs (Alan Becker casual stance after 0.5s rest delay)
  let lFootX = px - f * 4.5 + f * stopSin * 3.2;
  let lFootY = py + footOffset;
  let rFootX = px + f * 5.0 - f * stopSin * 3.2;
  let rFootY = py + footOffset;

  if (isHighFallRecover) {
    lFootX =
      hfU < 0.4
        ? px - f * 31
        : hfU < 0.72
          ? px + f * (-31 + 19 * hfPushK)
          : px + f * (-12 + 7.5 * hfStandK);
    rFootX =
      hfU < 0.4
        ? px - f * 26
        : hfU < 0.72
          ? px + f * (-26 + 32 * hfPushK)
          : px + f * (6 - 1.0 * hfStandK);
    lFootY = anchorY - 4.0;
    rFootY = anchorY - 4.0;
  } else if (stick.wallClingSide !== 0 && stick.mantleTimer <= 0) {
    // Mirror Orange's asymmetric Fancy Pants wall-cling legs:
    // back leg extends down along the wall, front knee drives forward/up
    const side = stick.wallClingSide;
    const out = -side;
    if (stick.wallReleaseTimer > 0) {
      const u = smoothstep(1 - stick.wallReleaseTimer / Math.max(0.01, cfg.releaseAnimDuration));
      lFootX = lerp(px + side * 2, px + out * 3, u);
      lFootY = py + lerp(33.5, footOffset - 2, u);
      rFootX = lerp(px + out * 5, px + out * 7, u);
      rFootY = py + lerp(27, footOffset - 3, u);
    } else {
      lFootX = px + side * 2;
      lFootY = py + 33.5;
      rFootX = px + out * 5;
      rFootY = py + 27;
    }
  } else if (stick.mantleTimer > 0) {
    const s = stick.wallClingSide || f;
    lFootX = px - s * 6;
    lFootY = py + footOffset - 8;
    rFootX = px + s * 4;
    rFootY = py + footOffset - 12;
  } else if (!stick.grounded) {
    const airTuck = stick.vy < 0 ? 7.5 : 3;
    lFootX = px + f * 8.5;
    lFootY = py + footOffset - airTuck;
    rFootX = px - f * 7.5;
    rFootY = py + footOffset - airTuck * 0.45;
  } else if (stick.pushingSide !== 0) {
    const ps = stick.pushingSide;
    lFootX = px - ps * 10;
    lFootY = py + footOffset;
    rFootX = px + ps * 5;
    rFootY = py + footOffset;
  } else if (stick.skidTimer > 0) {
    lFootX = px + f * 14.5;
    lFootY = py + footOffset;
    rFootX = px - f * 9.5;
    rFootY = py + footOffset - 2;
  } else if (isMoving) {
    // Wide, expressive, well-paced Alan Becker-style running strides
    const strideAmp = 10.5 + speedRatio * (cfg.strideLength - 10.5);
    const liftAmp = 5.5 + speedRatio * (cfg.strideHeight - 5.5);
    const lLift = cosP > 0 ? Math.pow(cosP, 0.85) * liftAmp : 0;
    const rLift = cosP < 0 ? Math.pow(-cosP, 0.85) * liftAmp : 0;
    const lCurl = sinP < -0.25 ? (-sinP - 0.25) * 6.8 * speedRatio : 0;
    const rCurl = sinP > 0.25 ? (sinP - 0.25) * 6.8 * speedRatio : 0;
    const reachBias = 2.4 * speedRatio;
    lFootX = px + f * (sinP * strideAmp + reachBias);
    lFootY = py + footOffset - lLift - lCurl;
    rFootX = px + f * (-sinP * strideAmp + reachBias);
    rFootY = py + footOffset - rLift - rCurl;
  }

  const legBendX = stick.wallClingSide !== 0 ? -stick.wallClingSide : f;
  const legBendY = isHighFallRecover && hfU < 0.7 ? -0.45 : 0;
  const lLeg = isHighFallRecover && hfU < 0.68
    ? {
        jx: px + f * (-15 + 11 * hfPushK),
        jy: anchorY - 5.5 - 6.5 * hfPushK,
        ex: lFootX,
        ey: lFootY,
      }
    : solveTwoBoneIK(px, py, lFootX, lFootY, cfg.thighLen, cfg.shinLen, legBendX, legBendY);
  const rLeg = isHighFallRecover && hfU < 0.68
    ? {
        jx: px + f * (-12 + 18 * hfPushK),
        jy: anchorY - 5.5 - 12.5 * hfPushK,
        ex: rFootX,
        ey: rFootY,
      }
    : solveTwoBoneIK(px, py, rFootX, rFootY, cfg.thighLen, cfg.shinLen, legBendX, legBendY);

  // 3. Compute 2-bone IK targets for Arms (Alan Becker relaxed side hang — no arm pulled behind back)
  const stopLHandX = neckX - f * (2.6 + Math.max(0, -stopSin * 4.2)) + stick.armLagX * 0.45;
  const stopLHandY = neckY + 23.0 + breath * 0.5;
  const stopRHandX = neckX + f * (4.8 + Math.max(0, stopSin * 4.2)) + stick.armLagX * 0.45;
  const stopRHandY = neckY + 22.5 + breath * 0.5;
  let lHandX = lerp(stopLHandX, neckX - f * 2.6 + stick.armLagX * 0.35, restAdjustBlend);
  let lHandY = lerp(stopLHandY, neckY + 25.8 + breath * 0.5, restAdjustBlend);
  let rHandX = lerp(stopRHandX, neckX + f * 4.8 + stick.armLagX * 0.35, restAdjustBlend);
  let rHandY = lerp(stopRHandY, neckY + 25.6 + breath * 0.5, restAdjustBlend);

  if (isHighFallRecover) {
    if (hfU < 0.4) {
      lHandX = neckX + f * 12;
      lHandY = anchorY - 4.5;
      rHandX = neckX + f * 18;
      rHandY = anchorY - 4.5;
    } else if (hfU < 0.72) {
      lHandX = px + f * (30 - 20 * hfPushK);
      lHandY = anchorY - 4.5;
      rHandX = px + f * (34 - 18 * hfPushK);
      rHandY = anchorY - 4.5;
    } else {
      lHandX = lerp(px + f * 10, neckX - f * 2.6, hfStandK);
      lHandY = lerp(anchorY - 4.5, neckY + 25.8, hfStandK);
      rHandX = lerp(px + f * 16, neckX + f * 4.8, hfStandK);
      rHandY = lerp(anchorY - 4.5, neckY + 25.6, hfStandK);
    }
  } else if (stick.wallClingSide !== 0 && stick.mantleTimer <= 0) {
    // Mirror Orange's exact wall-cling arms:
    // back hand reaches behind to grip the wall; front arm balances outward away from wall
    const side = stick.wallClingSide;
    const out = -side;
    const gripX = stick.wallEdgeX - side * 2;
    const gripY = stick.wallNearLedge ? stick.wallTopY : py - 28;

    if (stick.wallReleaseTimer > 0) {
      const u = smoothstep(1 - stick.wallReleaseTimer / Math.max(0.01, cfg.releaseAnimDuration));
      lHandX = lerp(gripX, px + out * 6, u);
      lHandY = lerp(gripY, py - 12, u) - Math.sin(u * Math.PI) * 3;
      rHandX = lerp(px + out * 20, px + out * 16, u);
      rHandY = lerp(py - 10, py - 2, u);
    } else {
      lHandX = gripX;
      lHandY = gripY;
      rHandX = px + out * 20;
      rHandY = py - 10;
    }
  } else if (stick.mantleTimer > 0) {
    const s = stick.wallClingSide || f;
    lHandX = stick.wallEdgeX + s * 6;
    lHandY = stick.wallTopY;
    rHandX = stick.wallEdgeX + s * 10;
    rHandY = stick.wallTopY;
  } else if (stick.pushingSide !== 0) {
    lHandX = stick.pushEdgeX - stick.pushingSide * 2;
    lHandY = neckY + 4;
    rHandX = stick.pushEdgeX - stick.pushingSide * 2;
    rHandY = neckY + 11;
  } else if (!stick.grounded) {
    const armUp = stick.vy < 0 ? -4 : -1;
    lHandX = neckX - f * 12 + stick.armLagX;
    lHandY = neckY + 11 + armUp;
    rHandX = neckX + f * 12 + stick.armLagX;
    rHandY = neckY + 9 + armUp;
  } else if (stick.skidTimer > 0) {
    lHandX = neckX - f * 15 + stick.armLagX * 0.5;
    lHandY = neckY + 12;
    rHandX = neckX + f * 8.5 + stick.armLagX * 0.3;
    rHandY = neckY + 17;
  } else if (isMoving) {
    // Natural waist/lower-chest counter-swinging arms (never over-raised)
    const armAmp = 10.0 + speedRatio * (cfg.strideLength * 0.28);
    rHandX = neckX + f * (sinP * armAmp + 1.5) + stick.armLagX * 0.35;
    rHandY = neckY + 18.0 - sinP * 3.4 * speedRatio;
    lHandX = neckX + f * (-sinP * armAmp + 1.5) + stick.armLagX * 0.35;
    lHandY = neckY + 18.0 + sinP * 3.4 * speedRatio;
  }

  // Blend in Sword-Held carry pose
  if (stick.hasSword && stick.throwTimer <= 0 && stick.attackTimer <= 0) {
    rHandX = lerp(rHandX, neckX + f * 11, 0.85);
    rHandY = lerp(rHandY, neckY + 14 + breath * 0.5, 0.85);
  }

  // Blend in real DroppedSword pickup reach IK
  if (stick.swordPickupReach && stick.swordPickupReach.active) {
    const t = Math.sin(clamp(stick.swordPickupReach.elapsed / stick.swordPickupReach.duration, 0, 1) * Math.PI);
    rHandX = lerp(rHandX, stick.swordPickupReach.targetX, t);
    rHandY = lerp(rHandY, stick.swordPickupReach.targetY, t);
  }

  // Blend in real Sword Throw IK animation
  if (stick.throwTimer > 0) {
    const t = 1 - stick.throwTimer / Math.max(0.01, cfg.throwDuration);
    const windX = neckX - f * 16;
    const windY = neckY - 6;
    const releaseX = neckX + f * 25;
    const releaseY = neckY + 4;
    if (t < 0.32) {
      const u = smoothstep(t / 0.32);
      rHandX = lerp(rHandX, windX, u);
      rHandY = lerp(rHandY, windY, u);
      lHandX = lerp(lHandX, neckX + f * 8, u * 0.6);
    } else if (t < 0.65) {
      const u = smoothstep((t - 0.32) / 0.33);
      rHandX = lerp(windX, releaseX, u);
      rHandY = lerp(windY, releaseY, u) - Math.sin(u * Math.PI) * 4;
      lHandX = lerp(lHandX, neckX - f * 12, u * 0.7);
    } else {
      const u = smoothstep((t - 0.65) / 0.35);
      rHandX = lerp(releaseX, rHandX, u);
      rHandY = lerp(releaseY, rHandY, u);
    }
  }

  // Blend in Attack / Punch / Sword Swing IK animation
  if (stick.attackTimer > 0) {
    const t = 1 - stick.attackTimer / Math.max(0.01, cfg.attackDuration);
    const isUpper = stick.attackComboStep === 1;
    const chamberX = neckX - f * 10;
    const chamberY = neckY + (isUpper ? 12 : 7);
    const strikeX = neckX + f * 26.5;
    const strikeY = neckY + (isUpper ? 0 : 6);
    const guardX = neckX - f * 11;
    const guardY = neckY + 14;

    if (t < 0.22) {
      const u = smoothstep(t / 0.22);
      rHandX = lerp(rHandX, chamberX, u);
      rHandY = lerp(rHandY, chamberY, u);
      lHandX = lerp(lHandX, guardX, u * 0.7);
      lHandY = lerp(lHandY, guardY, u * 0.7);
    } else if (t < 0.56) {
      const u = smoothstep((t - 0.22) / 0.34);
      rHandX = lerp(chamberX, strikeX, u);
      rHandY = lerp(chamberY, strikeY, u);
      lHandX = lerp(lHandX, guardX, 0.85);
      lHandY = lerp(lHandY, guardY, 0.85);
    } else {
      const u = smoothstep((t - 0.56) / 0.44);
      rHandX = lerp(strikeX, rHandX, u);
      rHandY = lerp(strikeY, rHandY, u);
      lHandX = lerp(guardX, lHandX, u);
      lHandY = lerp(guardY, lHandY, u);
    }
  }

  // Override front hand with dynamic IK reach when interacting with a desktop button
  if (stick.interactReach && stick.interactReach.active) {
    const t = Math.sin(clamp(stick.interactReach.elapsed / stick.interactReach.duration, 0, 1) * Math.PI);
    rHandX = lerp(rHandX, stick.interactReach.targetX, t);
    rHandY = lerp(rHandY, stick.interactReach.targetY, t);
  }

  const idleArmBend =
    isGroundedIdlePose &&
    stick.attackTimer <= 0 &&
    stick.throwTimer <= 0 &&
    !stick.interactReach?.active &&
    !stick.swordPickupReach?.active;
  const armBendY = isHighFallRecover ? -0.35 : idleArmBend ? 0.15 : 0.9;
  const lArm = solveTwoBoneIK(neckX, neckY, lHandX, lHandY, cfg.upperArmLen, cfg.lowerArmLen, -f, armBendY);
  const rArm = solveTwoBoneIK(neckX, neckY, rHandX, rHandY, cfg.upperArmLen, cfg.lowerArmLen, -f, armBendY);

  // 4. Draw smooth Bézier-curved anatomy with rounded caps
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = cfg.strokeThickness;

  const drawCurvedLimb = (
    sx: number,
    sy: number,
    jx: number,
    jy: number,
    ex: number,
    ey: number
  ) => {
    const cx = jx * 1.15 - (sx + ex) * 0.075;
    const cy = jy * 1.15 - (sy + ey) * 0.075;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
  };

  // Back limbs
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

  // Render the real Black Sword in hand when picked up from cursor-drawn enemies
  if (stick.hasSword) {
    let swordAngle = f === 1 ? -0.35 : Math.PI + 0.35;
    if (stick.attackTimer > 0) {
      const t = 1 - stick.attackTimer / Math.max(0.01, cfg.attackDuration);
      const swingArc = t < 0.22 ? -0.9 : lerp(-0.9, 1.05, smoothstep((t - 0.22) / 0.38));
      swordAngle = f === 1 ? swingArc : Math.PI - swingArc;
    } else if (stick.throwTimer > 0) {
      swordAngle = f === 1 ? -0.15 : Math.PI + 0.15;
    }
    ctx.save();
    ctx.translate(rArm.ex, rArm.ey);
    ctx.rotate(swordAngle);
    // Blade
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.lineTo(32, 0);
    ctx.stroke();
    // Edge highlight
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(4, -1.2);
    ctx.lineTo(30, -1.2);
    ctx.stroke();
    // Crossguard
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(3, -6);
    ctx.lineTo(3, 6);
    ctx.stroke();
    ctx.restore();
  }

  // Subtle crisp strike arc at attack peak
  if (stick.attackTimer > 0) {
    const t = 1 - stick.attackTimer / Math.max(0.01, cfg.attackDuration);
    if (t > 0.28 && t < 0.62) {
      const alpha = Math.sin(((t - 0.28) / 0.34) * Math.PI) * 0.55;
      ctx.save();
      ctx.strokeStyle = `rgba(16, 185, 129, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(rArm.ex - f * 4, rArm.ey, stick.hasSword ? 18 : 9, f > 0 ? -0.75 : Math.PI - 0.75, f > 0 ? 0.75 : Math.PI + 0.75);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Solid filled circular head with clean contrast
  ctx.fillStyle = cfg.headFill;
  ctx.beginPath();
  ctx.arc(headX, headY, cfg.headRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = cfg.headOutline;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.restore();
}
