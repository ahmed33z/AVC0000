import {
  applyWindowPushFromStickman,
  getActiveSolidRects,
  SolidBarrierRect,
  TASKBAR_HEIGHT,
} from './desktopState';
import {
  AppId,
  DesktopWorld,
  InputState,
  Rect,
  StickConstraint,
  Stickman,
  StickPointKey,
  VerletPoint,
} from './types';

export const GRAVITY = 1850;
export const SUBSTEPS = 4;
export const CONSTRAINT_ITERS = 6;
export const WALL_CLING_MAX_DURATION = 1.65;
export const WALL_REGRAB_COOLDOWN = 0.3;
const SCREEN_MARGIN = 6;

const BONE_DEFS: Array<[StickPointKey, StickPointKey, number, number]> = [
  ['head', 'neck', 10.5, 0.96],
  ['neck', 'chest', 13, 0.96],
  ['chest', 'pelvis', 15, 0.96],
  ['neck', 'lElbow', 13.5, 0.9],
  ['lElbow', 'lHand', 13.5, 0.9],
  ['neck', 'rElbow', 13.5, 0.9],
  ['rElbow', 'rHand', 13.5, 0.9],
  ['pelvis', 'lKnee', 18, 0.97],
  ['lKnee', 'lFoot', 18, 0.97],
  ['pelvis', 'rKnee', 18, 0.97],
  ['rKnee', 'rFoot', 18, 0.97],
];

function makePoint(x: number, y: number, radius: number): VerletPoint {
  return { x, y, prevX: x, prevY: y, radius };
}

export function createStickman(
  id: 'player' | 'partner',
  spawnX: number,
  floorY: number
): Stickman {
  const footY = floorY - 4.5;
  const kneeY = footY - 18;
  const pelvisY = kneeY - 18;
  const chestY = pelvisY - 15;
  const neckY = chestY - 13;
  const headY = neckY - 10.5;

  const points: Record<StickPointKey, VerletPoint> = {
    head: makePoint(spawnX, headY, 10.5),
    neck: makePoint(spawnX, neckY, 4.5),
    chest: makePoint(spawnX, chestY, 5.5),
    pelvis: makePoint(spawnX, pelvisY, 5.5),
    lElbow: makePoint(spawnX - 4.5, chestY + 2, 4),
    lHand: makePoint(spawnX - 5.5, pelvisY + 1, 4),
    rElbow: makePoint(spawnX + 5, chestY + 2.5, 4),
    rHand: makePoint(spawnX + 7.5, pelvisY - 1, 4),
    lKnee: makePoint(spawnX - 3, kneeY, 4.5),
    lFoot: makePoint(spawnX - 5.5, footY, 4.5),
    rKnee: makePoint(spawnX + 4, kneeY, 4.5),
    rFoot: makePoint(spawnX + 6, footY, 4.5),
  };

  const constraints: StickConstraint[] = BONE_DEFS.map(([a, b, length, stiffness]) => ({
    a,
    b,
    length,
    stiffness,
  }));

  return {
    id,
    color: id === 'player' ? '#FF6B2B' : '#38BDF8',
    accentColor: id === 'player' ? '#FFF7ED' : '#E0F2FE',
    hollowHead: id === 'player',
    points,
    constraints,
    facing: 1,
    grounded: true,
    groundY: floorY,
    coyoteTimer: 0.11,
    jumpBufferTimer: 0,
    wallClingSide: 0,
    wallEdgeX: 0,
    wallClingTimer: 0,
    wallRegrabCooldown: 0,
    lastWallClingSide: 0,
    wallJumpLockTimer: 0,
    pushingSide: 0,
    pushTargetEdgeX: 0,
    dashTimer: 0,
    dashCooldown: 0,
    attackTimer: 0,
    attackCooldown: 0,
    attackType: 'punch',
    coopBoostCooldown: 0,
    coopBoostFlash: 0,
    launchGraceTimer: 0,
    risingLaunchTimer: 0,
    hp: 100,
    maxHp: 100,
    hurtTimer: 0,
    hurtFlash: 0,
    invulnTimer: 0,
    stridePhase: 0,
    idlePhase: 0,
    pose: 'idle',
    squashX: 1,
    squashY: 1,
    trail: [],
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function enforceMinSeparation(pA: VerletPoint, pB: VerletPoint, minDist: number): void {
  const dx = pB.x - pA.x;
  const dy = pB.y - pA.y;
  const dist = Math.hypot(dx, dy);
  if (dist < minDist && dist > 0.0001) {
    const push = ((minDist - dist) / dist) * 0.5;
    pA.x -= dx * push;
    pA.y -= dy * push;
    pB.x += dx * push;
    pB.y += dy * push;
  }
}

function solveConstraints(stickman: Stickman, reverse = false): void {
  const pts = stickman.points;
  const list = stickman.constraints;
  const len = list.length;
  for (let i = 0; i < len; i++) {
    const c = list[reverse ? len - 1 - i : i];
    const pA = pts[c.a];
    const pB = pts[c.b];
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const dist = Math.hypot(dx, dy) || 0.0001;
    const diff = ((dist - c.length) / dist) * c.stiffness;
    const offX = dx * 0.5 * diff;
    const offY = dy * 0.5 * diff;
    pA.x += offX;
    pA.y += offY;
    pB.x -= offX;
    pB.y -= offY;
  }

  // Self-collision / anti-crumple constraints between core body points
  enforceMinSeparation(pts.head, pts.pelvis, 28);
  enforceMinSeparation(pts.head, pts.chest, 18);
  enforceMinSeparation(pts.chest, pts.lFoot, 24);
  enforceMinSeparation(pts.chest, pts.rFoot, 24);

  // Keep spine upright (prevent head from folding below chest/pelvis on collision)
  if (pts.chest.y > pts.pelvis.y - 10) {
    const corr = (pts.chest.y - (pts.pelvis.y - 10)) * 0.5;
    pts.chest.y -= corr;
    pts.pelvis.y += corr;
  }
  if (pts.head.y > pts.pelvis.y - 24) {
    const corr = (pts.head.y - (pts.pelvis.y - 24)) * 0.5;
    pts.head.y -= corr;
    pts.pelvis.y += corr;
  }
}

export interface CollisionInfo {
  grounded: boolean;
  touchingLeftWall: boolean;
  touchingRightWall: boolean;
  leftWallX: number;
  rightWallX: number;
  standingOnWindow: boolean;
  standingWindowId: AppId | null;
  hitLeftAppId: AppId | null;
  hitLeftEdgeX: number;
  hitRightAppId: AppId | null;
  hitRightEdgeX: number;
  hitRisingBottom: boolean;
  hitCeiling: boolean;
}

export function resolvePointAgainstRect(
  pt: VerletPoint,
  rect: Rect,
  friction = 0.85,
  extraRadius = 0
): { hitTop: boolean; hitBottom: boolean; hitLeft: boolean; hitRight: boolean } {
  const r = pt.radius + extraRadius;
  const minX = rect.x - r;
  const maxX = rect.x + rect.width + r;
  const minY = rect.y - r;
  const maxY = rect.y + rect.height + r;

  if (pt.x <= minX || pt.x >= maxX || pt.y <= minY || pt.y >= maxY) {
    return { hitTop: false, hitBottom: false, hitLeft: false, hitRight: false };
  }

  const penTop = pt.y - minY;
  const penBottom = maxY - pt.y;
  const penLeft = pt.x - minX;
  const penRight = maxX - pt.x;

  const minPen = Math.min(penTop, penBottom, penLeft, penRight);
  const vx = pt.x - pt.prevX;
  const vy = pt.y - pt.prevY;

  if (minPen === penTop) {
    pt.y = minY;
    pt.prevX = pt.x - vx * friction;
    if (vy > 0) pt.prevY = pt.y;
    return { hitTop: true, hitBottom: false, hitLeft: false, hitRight: false };
  }
  if (minPen === penBottom) {
    pt.y = maxY;
    if (vy < 0) pt.prevY = pt.y;
    return { hitTop: false, hitBottom: true, hitLeft: false, hitRight: false };
  }
  if (minPen === penLeft) {
    pt.x = minX;
    if (vx > 0) pt.prevX = pt.x;
    return { hitTop: false, hitBottom: false, hitLeft: true, hitRight: false };
  }

  pt.x = maxX;
  if (vx < 0) pt.prevX = pt.x;
  return { hitTop: false, hitBottom: false, hitLeft: false, hitRight: true };
}

function resolveSegmentMidpointsAgainstRects(
  stickman: Stickman,
  solidRects: SolidBarrierRect[]
): void {
  const pts = stickman.points;
  for (const c of stickman.constraints) {
    const pA = pts[c.a];
    const pB = pts[c.b];
    const midX = (pA.x + pB.x) * 0.5;
    const midY = (pA.y + pB.y) * 0.5;
    const r = 3.5;

    for (const rect of solidRects) {
      const minX = rect.x - r;
      const maxX = rect.x + rect.width + r;
      const minY = rect.y - r;
      const maxY = rect.y + rect.height + r;

      if (midX > minX && midX < maxX && midY > minY && midY < maxY) {
        const penTop = midY - minY;
        const penBottom = maxY - midY;
        const penLeft = midX - minX;
        const penRight = maxX - midX;
        const minPen = Math.min(penTop, penBottom, penLeft, penRight);

        if (minPen === penTop) {
          pA.y -= penTop;
          pB.y -= penTop;
        } else if (minPen === penBottom) {
          pA.y += penBottom;
          pB.y += penBottom;
        } else if (minPen === penLeft) {
          pA.x -= penLeft;
          pB.x -= penLeft;
        } else {
          pA.x += penRight;
          pB.x += penRight;
        }
      }
    }
  }
}

export function solveStickmanCollisions(
  stickman: Stickman,
  worldWidth: number,
  worldHeight: number,
  solidRects: SolidBarrierRect[],
  groundFriction = 0.99
): CollisionInfo {
  const floorY = worldHeight - TASKBAR_HEIGHT;
  const info: CollisionInfo = {
    grounded: false,
    touchingLeftWall: false,
    touchingRightWall: false,
    leftWallX: SCREEN_MARGIN,
    rightWallX: worldWidth - SCREEN_MARGIN,
    standingOnWindow: false,
    standingWindowId: null,
    hitLeftAppId: null,
    hitLeftEdgeX: 0,
    hitRightAppId: null,
    hitRightEdgeX: 0,
    hitRisingBottom: false,
    hitCeiling: false,
  };

  resolveSegmentMidpointsAgainstRects(stickman, solidRects);

  const keys = Object.keys(stickman.points) as StickPointKey[];
  for (const key of keys) {
    const pt = stickman.points[key];
    const r = pt.radius;

    // 1. Solid desktop windows & rising Start Menu
    for (const rect of solidRects) {
      const res = resolvePointAgainstRect(pt, rect, groundFriction);
      const onTopBand =
        pt.x >= rect.x - 4 &&
        pt.x <= rect.x + rect.width + 4 &&
        pt.y >= rect.y - r - 2.2 &&
        pt.y <= rect.y - r + 2.0;

      if ((res.hitTop || onTopBand) && (key === 'lFoot' || key === 'rFoot' || key === 'pelvis')) {
        info.grounded = true;
        info.standingOnWindow = true;
        if (rect.appId) {
          info.standingWindowId = rect.appId;
        }
      }

      // Rising window or Start Menu hitting player from below launches upward
      if (rect.risingVelocityY < -40 && (res.hitTop || res.hitLeft || res.hitRight)) {
        if (pt.y <= rect.y + 32) {
          info.hitRisingBottom = true;
        }
      }

      const inVertSpan = pt.y > rect.y + 4 && pt.y < rect.y + rect.height - 4;
      if (
        (res.hitRight || (inVertSpan && Math.abs(pt.x - (rect.x + rect.width + r)) <= 3)) &&
        (key === 'lHand' || key === 'rHand' || key === 'chest' || key === 'pelvis')
      ) {
        info.touchingLeftWall = true;
        info.leftWallX = rect.x + rect.width;
        if (rect.appId) {
          info.hitLeftAppId = rect.appId;
          info.hitLeftEdgeX = rect.x + rect.width;
        }
      }
      if (
        (res.hitLeft || (inVertSpan && Math.abs(pt.x - (rect.x - r)) <= 3)) &&
        (key === 'lHand' || key === 'rHand' || key === 'chest' || key === 'pelvis')
      ) {
        info.touchingRightWall = true;
        info.rightWallX = rect.x;
        if (rect.appId) {
          info.hitRightAppId = rect.appId;
          info.hitRightEdgeX = rect.x;
        }
      }
    }

    // 2. Screen boundaries (Left, Right, Top)
    if (pt.x <= SCREEN_MARGIN + r + 3) {
      if (pt.x < SCREEN_MARGIN + r) {
        const vx = pt.x - pt.prevX;
        pt.x = SCREEN_MARGIN + r;
        if (vx < 0) pt.prevX = pt.x;
      }
      if (key === 'lHand' || key === 'rHand' || key === 'chest' || key === 'pelvis') {
        info.touchingLeftWall = true;
        info.leftWallX = SCREEN_MARGIN;
      }
    }
    if (pt.x >= worldWidth - SCREEN_MARGIN - r - 3) {
      if (pt.x > worldWidth - SCREEN_MARGIN - r) {
        const vx = pt.x - pt.prevX;
        pt.x = worldWidth - SCREEN_MARGIN - r;
        if (vx > 0) pt.prevX = pt.x;
      }
      if (key === 'lHand' || key === 'rHand' || key === 'chest' || key === 'pelvis') {
        info.touchingRightWall = true;
        info.rightWallX = worldWidth - SCREEN_MARGIN;
      }
    }
    if (pt.y <= SCREEN_MARGIN + r) {
      const vy = pt.y - pt.prevY;
      pt.y = SCREEN_MARGIN + r;
      if (vy < 0) {
        pt.prevY = pt.y;
        if (key === 'head' || key === 'neck' || key === 'chest') {
          info.hitCeiling = true;
        }
      }
    }

    // 3. Taskbar floor
    if (pt.y >= floorY - r - 2.0) {
      if (pt.y > floorY - r) {
        const vx = pt.x - pt.prevX;
        pt.y = floorY - r;
        pt.prevX = pt.x - vx * groundFriction;
        if (pt.y - pt.prevY > 0) pt.prevY = pt.y;
      }
      if (key === 'lFoot' || key === 'rFoot' || key === 'pelvis') {
        info.grounded = true;
      }
    }
  }

  return info;
}

export function resolveStickmanVsStickman(a: Stickman, b: Stickman): void {
  const keysA = Object.keys(a.points) as StickPointKey[];
  const keysB = Object.keys(b.points) as StickPointKey[];

  for (const kA of keysA) {
    const pA = a.points[kA];
    for (const kB of keysB) {
      const pB = b.points[kB];
      const minDist = pA.radius + pB.radius + 1.5;
      const dx = pB.x - pA.x;
      const dy = pB.y - pA.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq) || 0.001;
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;

        const pushA = overlap * 0.55;
        const pushB = overlap * 0.45;
        pA.x -= nx * pushA;
        pA.y -= ny * pushA;
        pB.x += nx * pushB;
        pB.y += ny * pushB;

        const relVx = pA.x - pA.prevX - (pB.x - pB.prevX);
        const relVy = pA.y - pA.prevY - (pB.y - pB.prevY);
        const relVn = relVx * nx + relVy * ny;
        if (relVn > 0) {
          pA.prevX += nx * relVn * 0.5;
          pA.prevY += ny * relVn * 0.5;
          pB.prevX -= nx * relVn * 0.5;
          pB.prevY -= ny * relVn * 0.5;
        }
      }
    }
  }
}

function springTo(
  pt: VerletPoint,
  targetX: number,
  targetY: number,
  strength: number,
  preserveVelocityRatio = 0
): void {
  const dx = (targetX - pt.x) * strength;
  const dy = (targetY - pt.y) * strength;
  pt.x += dx;
  pt.y += dy;
  const cancel = 1 - preserveVelocityRatio;
  pt.prevX += dx * cancel;
  pt.prevY += dy * cancel;
}

export interface StickmanStepEvents {
  jumped: boolean;
  wallJumped: boolean;
  dashed: boolean;
  attacked: boolean;
  landed: boolean;
  coopLaunched: boolean;
  risingLaunched: boolean;
  ceilingHurt: boolean;
  pushedWindow: boolean;
}

function launchStickmanUpward(
  stickman: Stickman,
  launchVy: number,
  subDt: number,
  protectFromJumpCut = false
): void {
  const keys = Object.keys(stickman.points) as StickPointKey[];
  for (const k of keys) {
    stickman.points[k].prevY = stickman.points[k].y - launchVy * subDt;
  }
  stickman.grounded = false;
  stickman.coyoteTimer = 0;
  stickman.wallClingSide = 0;
  stickman.wallClingTimer = 0;
  if (protectFromJumpCut) {
    stickman.launchGraceTimer = 0.55;
  }
  stickman.squashX = 0.78;
  stickman.squashY = 1.24;
}

export function triggerCoopBoostJump(stickman: Stickman, dt: number): boolean {
  if (stickman.coopBoostCooldown > 0 || stickman.hurtTimer > 0) {
    return false;
  }
  const subDt = Math.min(dt, 0.05) / SUBSTEPS;
  launchStickmanUpward(stickman, -860, subDt, true);
  stickman.coopBoostCooldown = 0.55;
  stickman.coopBoostFlash = 1.0;
  return true;
}

function detachFromWall(stickman: Stickman, cooldown: number): void {
  if (stickman.wallClingSide === 0) return;
  const away = -stickman.wallClingSide;
  stickman.lastWallClingSide = stickman.wallClingSide;
  stickman.wallRegrabCooldown = cooldown;
  stickman.wallClingSide = 0;
  stickman.wallClingTimer = 0;

  const keys = Object.keys(stickman.points) as StickPointKey[];
  for (const k of keys) {
    const pt = stickman.points[k];
    pt.x += away * 3;
    pt.prevX = pt.x;
    if (pt.y < pt.prevY) {
      pt.prevY = pt.y;
    }
  }
}

export function stepStickmanPhysics(
  stickman: Stickman,
  world: DesktopWorld,
  input: InputState,
  dt: number,
  otherStickman?: Stickman
): StickmanStepEvents {
  const events: StickmanStepEvents = {
    jumped: false,
    wallJumped: false,
    dashed: false,
    attacked: false,
    landed: false,
    coopLaunched: false,
    risingLaunched: false,
    ceilingHurt: false,
    pushedWindow: false,
  };

  const clampedDt = Math.min(dt, 0.05);
  const subDt = clampedDt / SUBSTEPS;
  const solidRects = getActiveSolidRects(world, clampedDt);

  // Cooldowns & timers
  if (stickman.coyoteTimer > 0) stickman.coyoteTimer = Math.max(0, stickman.coyoteTimer - clampedDt);
  if (stickman.jumpBufferTimer > 0) stickman.jumpBufferTimer = Math.max(0, stickman.jumpBufferTimer - clampedDt);
  if (stickman.wallRegrabCooldown > 0) stickman.wallRegrabCooldown = Math.max(0, stickman.wallRegrabCooldown - clampedDt);
  if (stickman.wallJumpLockTimer > 0) stickman.wallJumpLockTimer = Math.max(0, stickman.wallJumpLockTimer - clampedDt);
  if (stickman.dashTimer > 0) stickman.dashTimer = Math.max(0, stickman.dashTimer - clampedDt);
  if (stickman.dashCooldown > 0) stickman.dashCooldown = Math.max(0, stickman.dashCooldown - clampedDt);
  if (stickman.attackTimer > 0) stickman.attackTimer = Math.max(0, stickman.attackTimer - clampedDt);
  if (stickman.attackCooldown > 0) stickman.attackCooldown = Math.max(0, stickman.attackCooldown - clampedDt);
  if (stickman.coopBoostCooldown > 0) stickman.coopBoostCooldown = Math.max(0, stickman.coopBoostCooldown - clampedDt);
  if (stickman.coopBoostFlash > 0) stickman.coopBoostFlash = Math.max(0, stickman.coopBoostFlash - clampedDt * 3);
  if (stickman.launchGraceTimer > 0) stickman.launchGraceTimer = Math.max(0, stickman.launchGraceTimer - clampedDt);
  if (stickman.risingLaunchTimer > 0) stickman.risingLaunchTimer = Math.max(0, stickman.risingLaunchTimer - clampedDt);
  if (stickman.hurtTimer > 0) stickman.hurtTimer = Math.max(0, stickman.hurtTimer - clampedDt);
  if (stickman.hurtFlash > 0) stickman.hurtFlash = Math.max(0, stickman.hurtFlash - clampedDt * 2.5);
  if (stickman.invulnTimer > 0) stickman.invulnTimer = Math.max(0, stickman.invulnTimer - clampedDt);

  stickman.idlePhase += clampedDt;
  stickman.squashX += (1 - stickman.squashX) * Math.min(1, clampedDt * 14);
  stickman.squashY += (1 - stickman.squashY) * Math.min(1, clampedDt * 14);

  const canAct = stickman.hurtTimer <= 0;

  // Enforce timed wall-cling expiration (auto-detach, no continuous climbing)
  if (stickman.wallClingSide !== 0) {
    stickman.wallClingTimer = Math.max(0, stickman.wallClingTimer - clampedDt);
    if (stickman.wallClingTimer <= 0) {
      detachFromWall(stickman, 0.45);
    }
  }

  if (input.jumpPressed && canAct) {
    stickman.jumpBufferTimer = 0.12;
  }

  const moveDir = canAct ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;
  if (moveDir !== 0 && stickman.wallJumpLockTimer <= 0 && stickman.dashTimer <= 0 && stickman.wallClingSide === 0) {
    stickman.facing = moveDir as 1 | -1;
  }

  // Co-op upward jump boost for Player only (without Partner chasing)
  if (input.coopPressed && canAct && stickman.id === 'player') {
    if (triggerCoopBoostJump(stickman, clampedDt)) {
      events.coopLaunched = true;
    }
  }

  // Trigger Dash
  if (canAct && input.dashPressed && stickman.dashCooldown <= 0 && stickman.dashTimer <= 0) {
    stickman.dashTimer = 0.16;
    stickman.dashCooldown = 0.42;
    stickman.wallClingSide = 0;
    stickman.wallClingTimer = 0;
    events.dashed = true;
    stickman.squashX = 1.24;
    stickman.squashY = 0.8;
    const dashDir = moveDir !== 0 ? (moveDir as 1 | -1) : stickman.facing;
    stickman.facing = dashDir;
    const keys = Object.keys(stickman.points) as StickPointKey[];
    for (const k of keys) {
      const pt = stickman.points[k];
      pt.prevX = pt.x - dashDir * 740 * subDt;
      pt.prevY = pt.y;
    }
  }

  // Trigger Attack
  if (canAct && input.attackPressed && stickman.attackCooldown <= 0) {
    stickman.attackTimer = 0.22;
    stickman.attackCooldown = 0.28;
    stickman.attackType = stickman.grounded ? 'punch' : 'kick';
    events.attacked = true;
  }

  const pts = stickman.points;
  const pelvis = pts.pelvis;
  const wasGrounded = stickman.grounded;

  let pelvisVx = (pelvis.x - pelvis.prevX) / subDt;
  let pelvisVy = (pelvis.y - pelvis.prevY) / subDt;

  // Handle Jump / Controlled Wall Jump
  if (stickman.jumpBufferTimer > 0 && canAct) {
    if (stickman.coyoteTimer > 0) {
      launchStickmanUpward(stickman, -695, subDt, false);
      stickman.jumpBufferTimer = 0;
      events.jumped = true;
    } else if (stickman.wallClingSide !== 0) {
      const jumpAway = -stickman.wallClingSide;
      const wallJumpVx = jumpAway * 290;
      const wallJumpVy = -610;
      const keys = Object.keys(pts) as StickPointKey[];
      for (const k of keys) {
        pts[k].prevX = pts[k].x - wallJumpVx * subDt;
        pts[k].prevY = pts[k].y - wallJumpVy * subDt;
      }
      stickman.facing = jumpAway as 1 | -1;
      stickman.lastWallClingSide = stickman.wallClingSide;
      stickman.wallRegrabCooldown = WALL_REGRAB_COOLDOWN;
      stickman.wallClingSide = 0;
      stickman.wallClingTimer = 0;
      stickman.wallJumpLockTimer = 0.22;
      stickman.jumpBufferTimer = 0;
      stickman.squashX = 0.85;
      stickman.squashY = 1.18;
      events.wallJumped = true;
    }
  }

  // Variable jump height cut on early release (only for normal jumps, never co-op or rising launches)
  if (
    !input.jumpHeld &&
    pelvisVy < -220 &&
    stickman.dashTimer <= 0 &&
    stickman.launchGraceTimer <= 0 &&
    !events.coopLaunched
  ) {
    const keys = Object.keys(pts) as StickPointKey[];
    for (const k of keys) {
      const vy = pts[k].y - pts[k].prevY;
      if (vy < 0) {
        pts[k].prevY = pts[k].y - vy * 0.55;
      }
    }
  }

  let lastCollision: CollisionInfo = {
    grounded: false,
    touchingLeftWall: false,
    touchingRightWall: false,
    leftWallX: SCREEN_MARGIN,
    rightWallX: world.width - SCREEN_MARGIN,
    standingOnWindow: false,
    standingWindowId: null,
    hitLeftAppId: null,
    hitLeftEdgeX: 0,
    hitRightAppId: null,
    hitRightEdgeX: 0,
    hitRisingBottom: false,
    hitCeiling: false,
  };

  const preStepPelvisY = pts.pelvis.y;

  for (let s = 0; s < SUBSTEPS; s++) {
    pelvisVx = (pelvis.x - pelvis.prevX) / subDt;
    pelvisVy = (pelvis.y - pelvis.prevY) / subDt;

    // 1. Horizontal locomotion drive
    if (stickman.dashTimer <= 0 && stickman.wallClingSide === 0) {
      const targetVx = moveDir * 405;
      const accel = stickman.grounded ? 4200 : 2500;
      let nextVx = pelvisVx;
      if (moveDir !== 0 && stickman.wallJumpLockTimer <= 0) {
        const diff = targetVx - pelvisVx;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), accel * subDt);
        nextVx = pelvisVx + step;
      } else if (stickman.grounded && moveDir === 0) {
        nextVx = Math.abs(pelvisVx) < 18 ? 0 : pelvisVx * Math.pow(0.0003, subDt);
      } else if (!stickman.grounded && moveDir === 0) {
        nextVx = pelvisVx * Math.pow(0.28, subDt);
      }

      const dvx = (nextVx - pelvisVx) * subDt;
      const allKeys = Object.keys(pts) as StickPointKey[];
      for (const k of allKeys) {
        pts[k].prevX -= dvx;
      }
    }

    // 2. Verlet integration with gravity
    const isWallCling = stickman.wallClingSide !== 0 && !stickman.grounded && stickman.hurtTimer <= 0;
    const isIdleGrounded =
      stickman.grounded && moveDir === 0 && stickman.dashTimer <= 0 && stickman.hurtTimer <= 0;
    const gravityScale =
      stickman.dashTimer > 0
        ? 0.05
        : isWallCling
          ? 0.12
          : isIdleGrounded
            ? 0.55
            : 1.0;

    const keys = Object.keys(pts) as StickPointKey[];
    const dampIdle =
      stickman.grounded && moveDir === 0 && stickman.dashTimer <= 0 && stickman.wallJumpLockTimer <= 0;
    for (const key of keys) {
      const pt = pts[key];
      let vx = (pt.x - pt.prevX) * (dampIdle ? 0.65 : isWallCling ? 0.2 : 0.994);
      let vy = (pt.y - pt.prevY) * 0.9985;

      if (dampIdle && Math.abs(vx) < 0.45) {
        vx = 0;
      }

      if (isWallCling) {
        // Gentle controlled slide down (never upward climbing)
        vy = clamp(vy, 0, 46 * subDt);
      }

      pt.prevX = pt.x;
      pt.prevY = pt.y;
      pt.x += vx;
      pt.y += vy + GRAVITY * gravityScale * subDt * subDt;
    }

    // 3. Advance stride phase smoothly by horizontal distance traveled
    const stepVx = (pts.pelvis.x - pts.pelvis.prevX) / subDt;
    if (stickman.grounded && Math.abs(stepVx) > 25 && stickman.pushingSide === 0) {
      stickman.stridePhase += stepVx * subDt * 0.122;
    }

    // 4. Expressive Alan Becker / Fancy Pants posture springs
    const f = stickman.facing;
    const px = pts.pelvis.x;
    const py = pts.pelvis.y;
    const speedRatio = clamp(Math.abs(stepVx) / 400, 0, 1);
    const breath = isIdleGrounded ? Math.sin(stickman.idlePhase * 2.4) * 1.1 : 0;

    const isPushing = stickman.pushingSide !== 0 && stickman.grounded && stickman.hurtTimer <= 0;
    const runBob =
      stickman.grounded && Math.abs(stepVx) > 30 && !isPushing
        ? Math.abs(Math.sin(stickman.stridePhase)) * 3.0
        : 0;

    const leanX =
      stickman.dashTimer > 0
        ? f * 17
        : isWallCling
          ? stickman.wallClingSide * 3
          : isPushing
            ? stickman.pushingSide * 10
            : Math.abs(stepVx) > 30
              ? clamp(stepVx * 0.04, -15, 15)
              : f * 1.5;

    if (stickman.hurtTimer <= 0) {
      springTo(pts.chest, px + leanX * 0.55, py - 15 + runBob * 0.4 + breath * 0.3, 0.36);
      springTo(pts.neck, px + leanX * 0.9, py - 28 + runBob * 0.7 + breath * 0.6, 0.36);
      springTo(pts.head, px + leanX * 1.05, py - 38.5 + runBob + breath * 0.8, 0.34);
    }

    if (isWallCling) {
      const side = stickman.wallClingSide;
      const bodyHoldX =
        stickman.wallEdgeX > 0 ? stickman.wallEdgeX - side * (pts.pelvis.radius + 7.5) : px;
      springTo(pts.pelvis, bodyHoldX, py, 0.35);

      const handSurfaceX =
        stickman.wallEdgeX > 0 ? stickman.wallEdgeX - side * (pts.lHand.radius + 1.0) : px + side * 12;
      springTo(pts.lHand, handSurfaceX, py - 24, 0.42);
      springTo(pts.rHand, handSurfaceX, py - 12, 0.42);
      springTo(pts.lElbow, bodyHoldX + side * 4.5, py - 22, 0.3);
      springTo(pts.rElbow, bodyHoldX + side * 4.5, py - 11, 0.3);
      springTo(pts.lKnee, bodyHoldX + side * 4, py + 15, 0.25);
      springTo(pts.rKnee, bodyHoldX - side * 2, py + 17, 0.25);
      springTo(pts.lFoot, bodyHoldX + side * 4.5, py + 29, 0.25);
      springTo(pts.rFoot, bodyHoldX - side * 4, py + 33, 0.25);
    } else if (isPushing) {
      const ps = stickman.pushingSide;
      const handX =
        stickman.pushTargetEdgeX > 0
          ? stickman.pushTargetEdgeX - ps * (pts.rHand.radius + 0.8)
          : px + ps * 18;
      springTo(pts.lElbow, px + ps * 9, py - 21, 0.32);
      springTo(pts.rElbow, px + ps * 11, py - 14, 0.32);
      springTo(pts.lHand, handX, py - 22, 0.45);
      springTo(pts.rHand, handX, py - 13, 0.45);
      springTo(pts.lKnee, px - ps * 6, py + 17, 0.28);
      springTo(pts.rKnee, px + ps * 6, py + 17, 0.28);
      springTo(pts.lFoot, px - ps * 11, py + 36, 0.32);
      springTo(pts.rFoot, px + ps * 5, py + 36, 0.32);
    } else if (stickman.dashTimer > 0) {
      springTo(pts.lKnee, px - f * 10, py + 12, 0.34);
      springTo(pts.rKnee, px + f * 14, py + 11, 0.34);
      springTo(pts.lFoot, px - f * 24, py + 20, 0.36);
      springTo(pts.rFoot, px + f * 18, py + 26, 0.36);
      springTo(pts.lHand, px - f * 16, py - 12, 0.36);
      springTo(pts.rHand, px + f * 20, py - 18, 0.36);
    } else if (stickman.hurtTimer > 0) {
      springTo(pts.lHand, px - 12, py - 16, 0.16);
      springTo(pts.rHand, px + 12, py - 16, 0.16);
      springTo(pts.lFoot, px - 9, py + 26, 0.16);
      springTo(pts.rFoot, px + 9, py + 26, 0.16);
    } else if (!stickman.grounded && stickman.coyoteTimer <= 0.04) {
      const airVy = (pts.pelvis.y - pts.pelvis.prevY) / subDt;
      if (airVy < -90) {
        // Rising leap: front knee tucked high, trailing leg extended smoothly, arms curved naturally
        springTo(pts.rKnee, px + f * 13, py + 5, 0.28);
        springTo(pts.rFoot, px + f * 9, py + 21, 0.26);
        springTo(pts.lKnee, px - f * 7, py + 14, 0.24);
        springTo(pts.lFoot, px - f * 14, py + 29, 0.22);
        springTo(pts.lElbow, px - f * 8, py - 19, 0.22);
        springTo(pts.rElbow, px + f * 9, py - 21, 0.22);
        springTo(pts.lHand, px - f * 13, py - 11, 0.22);
        springTo(pts.rHand, px + f * 15, py - 28, 0.22);
      } else {
        // Falling descent: balanced landing readiness
        springTo(pts.lKnee, px - f * 4, py + 15, 0.25);
        springTo(pts.rKnee, px + f * 8, py + 14, 0.25);
        springTo(pts.lFoot, px - f * 8, py + 31, 0.24);
        springTo(pts.rFoot, px + f * 9, py + 30, 0.24);
        springTo(pts.lElbow, px - f * 9, py - 19, 0.22);
        springTo(pts.rElbow, px + f * 10, py - 19, 0.22);
        springTo(pts.lHand, px - f * 13, py - 25, 0.22);
        springTo(pts.rHand, px + f * 14, py - 25, 0.22);
      }
    } else if (Math.abs(stepVx) > 25) {
      // Smooth Alan Becker / Fancy Pants scissor sprint
      const sPhase = stickman.stridePhase;
      const sinP = Math.sin(sPhase);
      const cosP = Math.cos(sPhase);
      const strideAmp = 10 + speedRatio * 4.5;

      const strideX = sinP * strideAmp;
      const liftL = Math.max(0, -cosP) * (5 + speedRatio * 2.5);
      const liftR = Math.max(0, cosP) * (5 + speedRatio * 2.5);

      springTo(pts.lKnee, px + strideX * 0.65 + f * (5 + speedRatio * 3), py + 17 - liftL * 0.6, 0.34);
      springTo(pts.rKnee, px - strideX * 0.65 + f * (5 + speedRatio * 3), py + 17 - liftR * 0.6, 0.34);
      springTo(pts.lFoot, px + strideX, py + 38.2 - liftL, 0.42);
      springTo(pts.rFoot, px - strideX, py + 38.2 - liftR, 0.42);
      // Keep running stride planted on floor/window without floating upward
      if (stickman.grounded && pelvisVy >= -20) {
        pts.pelvis.y += 0.22;
      }

      // Curved natural arm swing (no stiff horizontal arms or sharp elbow splits)
      const armAmp = 10 + speedRatio * 6;
      springTo(pts.lElbow, px - sinP * armAmp * 0.5 + f * 1, py - 14 + liftR * 0.15, 0.28);
      springTo(pts.rElbow, px + sinP * armAmp * 0.5 + f * 1, py - 14 + liftL * 0.15, 0.28);
      springTo(pts.lHand, px - sinP * armAmp + f * 5, py - 5 - liftR * 0.35, 0.3);
      springTo(pts.rHand, px + sinP * armAmp + f * 5, py - 5 - liftL * 0.35, 0.3);
    } else {
      // Natural relaxed athletic idle stance (arms close to body, subtle breath, grounded feet)
      springTo(pts.lFoot, px - f * 5.5, py + 37.2, 0.22);
      springTo(pts.rFoot, px + f * 6.0, py + 37.2, 0.22);
      springTo(pts.lKnee, px - f * 3.0, py + 18.2, 0.28);
      springTo(pts.rKnee, px + f * 4.0, py + 18.2, 0.28);
      springTo(pts.lElbow, px - f * 4.5, py - 13 + breath * 0.4, 0.22);
      springTo(pts.rElbow, px + f * 5.0, py - 12.5 + breath * 0.4, 0.22);
      springTo(pts.lHand, px - f * 5.5, py + 0.5 + breath * 0.6, 0.24);
      springTo(pts.rHand, px + f * 7.5, py - 1.0 + breath * 0.6, 0.24);
    }

    // Attack limb extension
    if (stickman.attackTimer > 0.06 && stickman.hurtTimer <= 0) {
      if (stickman.attackType === 'punch') {
        const strikeHand = f === 1 ? pts.rHand : pts.lHand;
        const strikeElbow = f === 1 ? pts.rElbow : pts.lElbow;
        springTo(strikeElbow, px + f * 17, py - 24, 0.55, 0.35);
        springTo(strikeHand, px + f * 33, py - 25, 0.65, 0.4);
      } else {
        const strikeFoot = f === 1 ? pts.rFoot : pts.lFoot;
        const strikeKnee = f === 1 ? pts.rKnee : pts.lKnee;
        springTo(strikeKnee, px + f * 18, py - 2, 0.55, 0.35);
        springTo(strikeFoot, px + f * 33, py - 5, 0.65, 0.4);
      }
    }

    const idlePreSolveX = pts.pelvis.x;

    // 5. Alternating Constraint & Solid Collision Loop
    for (let iter = 0; iter < CONSTRAINT_ITERS; iter++) {
      solveConstraints(stickman, iter % 2 === 1);
      if (otherStickman) {
        resolveStickmanVsStickman(stickman, otherStickman);
      }
      const iterCol = solveStickmanCollisions(
        stickman,
        world.width,
        world.height,
        solidRects,
        isIdleGrounded ? 0.65 : 0.99
      );
      if (iterCol.grounded) lastCollision.grounded = true;
      if (iterCol.standingOnWindow) {
        lastCollision.standingOnWindow = true;
        if (iterCol.standingWindowId) lastCollision.standingWindowId = iterCol.standingWindowId;
      }
      if (iterCol.hitRisingBottom) lastCollision.hitRisingBottom = true;
      if (iterCol.hitCeiling) lastCollision.hitCeiling = true;
      if (iterCol.touchingLeftWall) {
        lastCollision.touchingLeftWall = true;
        lastCollision.leftWallX = iterCol.leftWallX;
        if (iterCol.hitLeftAppId) {
          lastCollision.hitLeftAppId = iterCol.hitLeftAppId;
          lastCollision.hitLeftEdgeX = iterCol.hitLeftEdgeX;
        }
      }
      if (iterCol.touchingRightWall) {
        lastCollision.touchingRightWall = true;
        lastCollision.rightWallX = iterCol.rightWallX;
        if (iterCol.hitRightAppId) {
          lastCollision.hitRightAppId = iterCol.hitRightAppId;
          lastCollision.hitRightEdgeX = iterCol.hitRightEdgeX;
        }
      }
    }

    if (
      isIdleGrounded &&
      stickman.attackTimer <= 0 &&
      Math.abs((pts.pelvis.x - pts.pelvis.prevX) / subDt) < 12 &&
      Math.abs(pts.pelvis.x - idlePreSolveX) < 0.04
    ) {
      const dxCreep = pts.pelvis.x - idlePreSolveX;
      for (const k of keys) {
        pts[k].x -= dxCreep;
        pts[k].prevX = pts[k].x;
      }
    }
  }

  // Handle upward launch when a rising Window or Start Menu hits player from below
  if (lastCollision.hitRisingBottom) {
    launchStickmanUpward(stickman, -1450, subDt, true);
    stickman.risingLaunchTimer = 1.25;
    events.risingLaunched = true;
  }

  // Ceiling impact damage happens ONLY when launched by opening Window or Start Menu!
  if (lastCollision.hitCeiling && (stickman.risingLaunchTimer > 0 || events.risingLaunched)) {
    if (stickman.invulnTimer <= 0) {
      stickman.hp = Math.max(0, stickman.hp - 20);
      stickman.hurtTimer = 0.32;
      stickman.hurtFlash = 1.0;
      stickman.invulnTimer = 0.5;
      stickman.risingLaunchTimer = 0;
      events.ceilingHurt = true;
    }
    const keys = Object.keys(pts) as StickPointKey[];
    for (const k of keys) {
      pts[k].prevY = pts[k].y - 260 * subDt;
    }
  }

  // Clamp any accidental upward climb while clinging to a wall
  if (stickman.wallClingSide !== 0 && pts.pelvis.y < preStepPelvisY) {
    const pushDown = preStepPelvisY - pts.pelvis.y;
    for (const k of Object.keys(pts) as StickPointKey[]) {
      pts[k].y += pushDown;
      pts[k].prevY = pts[k].y;
    }
  }

  // Update grounded, coyote, landing squash, window pushing, and timed wall-cling state
  stickman.grounded = lastCollision.grounded && !events.risingLaunched && !events.coopLaunched;
  stickman.pushingSide = 0;

  if (stickman.grounded) {
    stickman.coyoteTimer = 0.11;
    stickman.wallClingSide = 0;
    stickman.wallClingTimer = 0;
    if (pelvisVy >= -40) {
      stickman.risingLaunchTimer = 0;
    }
    if (!wasGrounded && pelvisVy > 160) {
      events.landed = true;
      stickman.squashX = 1.24;
      stickman.squashY = 0.78;
    }
  } else if (stickman.hurtTimer <= 0) {
    const pelvisFloorClearance = world.height - TASKBAR_HEIGHT - pts.pelvis.y;
    const canCling = pelvisFloorClearance > 58 && stickman.wallJumpLockTimer <= 0;
    const blockLeft = stickman.wallRegrabCooldown > 0 && stickman.lastWallClingSide === -1;
    const blockRight = stickman.wallRegrabCooldown > 0 && stickman.lastWallClingSide === 1;

    if (canCling && !blockLeft && lastCollision.touchingLeftWall && (input.left || input.up)) {
      if (stickman.wallClingSide !== -1) {
        stickman.wallClingTimer = WALL_CLING_MAX_DURATION;
      }
      stickman.wallClingSide = -1;
      stickman.lastWallClingSide = -1;
      stickman.wallEdgeX = lastCollision.leftWallX;
      stickman.facing = 1;
    } else if (canCling && !blockRight && lastCollision.touchingRightWall && (input.right || input.up)) {
      if (stickman.wallClingSide !== 1) {
        stickman.wallClingTimer = WALL_CLING_MAX_DURATION;
      }
      stickman.wallClingSide = 1;
      stickman.lastWallClingSide = 1;
      stickman.wallEdgeX = lastCollision.rightWallX;
      stickman.facing = -1;
    } else if (!lastCollision.touchingLeftWall && !lastCollision.touchingRightWall) {
      stickman.wallClingSide = 0;
      stickman.wallClingTimer = 0;
    }
  }

  // Hand-push open windows from desktop floor OR atop another window
  if (
    (stickman.grounded || stickman.coyoteTimer > 0) &&
    stickman.id === 'player' &&
    stickman.hurtTimer <= 0 &&
    stickman.wallClingSide === 0 &&
    moveDir !== 0
  ) {
    if (
      moveDir === 1 &&
      lastCollision.hitRightAppId &&
      lastCollision.hitRightAppId !== lastCollision.standingWindowId
    ) {
      stickman.pushingSide = 1;
      stickman.pushTargetEdgeX = lastCollision.hitRightEdgeX;
      events.pushedWindow = applyWindowPushFromStickman(
        world,
        lastCollision.hitRightAppId,
        1,
        clampedDt
      );
    } else if (
      moveDir === -1 &&
      lastCollision.hitLeftAppId &&
      lastCollision.hitLeftAppId !== lastCollision.standingWindowId
    ) {
      stickman.pushingSide = -1;
      stickman.pushTargetEdgeX = lastCollision.hitLeftEdgeX;
      events.pushedWindow = applyWindowPushFromStickman(
        world,
        lastCollision.hitLeftAppId,
        -1,
        clampedDt
      );
    }
    if (events.pushedWindow) {
      const updatedSolids = getActiveSolidRects(world, clampedDt);
      solveStickmanCollisions(stickman, world.width, world.height, updatedSolids, 0.99);
    }
  }

  // Determine expressive pose state
  const finalVx = (pts.pelvis.x - pts.pelvis.prevX) / subDt;
  if (stickman.hurtTimer > 0) stickman.pose = 'hurt';
  else if (stickman.attackTimer > 0) stickman.pose = 'attack';
  else if (stickman.dashTimer > 0) stickman.pose = 'dash';
  else if (stickman.wallClingSide !== 0) stickman.pose = 'wallCling';
  else if (stickman.pushingSide !== 0) stickman.pose = 'push';
  else if (!stickman.grounded) stickman.pose = pelvisVy < 0 ? 'jump' : 'fall';
  else if (Math.abs(finalVx) > 28) stickman.pose = 'run';
  else stickman.pose = 'idle';

  // Motion trail during dash or super-launch
  if (
    stickman.dashTimer > 0 ||
    stickman.coopBoostFlash > 0.3 ||
    stickman.risingLaunchTimer > 0.5 ||
    Math.abs(finalVx) > 420
  ) {
    stickman.trail.push({ x: pts.chest.x, y: pts.chest.y, alpha: 0.55 });
    if (stickman.trail.length > 8) stickman.trail.shift();
  }
  for (let i = stickman.trail.length - 1; i >= 0; i--) {
    stickman.trail[i].alpha -= clampedDt * 3.2;
    if (stickman.trail[i].alpha <= 0) stickman.trail.splice(i, 1);
  }

  return events;
}
