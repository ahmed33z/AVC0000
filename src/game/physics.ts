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
export const CONSTRAINT_ITERS = 5;
export const WALL_CLING_MAX_DURATION = 1.65;
export const WALL_REGRAB_COOLDOWN = 0.28;
const SCREEN_MARGIN = 6;

const MAX_RUN_SPEED = 295;
const GROUND_ACCEL = 2600;
const AIR_ACCEL = 1650;
const WALL_JUMP_VX = 310;
const DASH_SPEED = 500;
const DASH_DURATION = 0.14;
const MAX_CONSTRAINT_CORRECTION = 4.2;

export function getCalibratedJumpVelocity(
  worldHeight: number,
  screenRatio: number,
  minH: number,
  maxH: number
): number {
  const playH = Math.max(260, worldHeight - TASKBAR_HEIGHT);
  const targetH = Math.max(minH, Math.min(maxH, playH * screenRatio));
  return -Math.sqrt(2 * GRAVITY * targetH);
}

const BONE_DEFS: Array<[StickPointKey, StickPointKey, number, number]> = [
  ['head', 'neck', 10.5, 0.92],
  ['neck', 'chest', 13, 0.92],
  ['chest', 'pelvis', 15, 0.92],
  ['neck', 'lElbow', 13.5, 0.85],
  ['lElbow', 'lHand', 13.5, 0.85],
  ['neck', 'rElbow', 13.5, 0.85],
  ['rElbow', 'rHand', 13.5, 0.85],
  ['pelvis', 'lKnee', 18, 0.94],
  ['lKnee', 'lFoot', 18, 0.94],
  ['pelvis', 'rKnee', 18, 0.94],
  ['rKnee', 'rFoot', 18, 0.94],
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
    wallClingAppId: null,
    wallClingTopY: 0,
    wallClingLedge: false,
    wallClingCatchTimer: 0,
    wallClingTimer: 0,
    wallRegrabCooldown: 0,
    lastWallClingSide: 0,
    wallJumpLockTimer: 0,
    interactReach: null,
    pushingSide: 0,
    pushTargetEdgeX: 0,
    dashTimer: 0,
    dashCooldown: 0,
    attackTimer: 0,
    attackCooldown: 0,
    attackType: 'punch',
    hasSword: false,
    swordSwingTimer: 0,
    swordSwingCooldown: 0,
    pinnedTimer: 0,
    coopBoostCooldown: 0,
    coopBoostFlash: 0,
    launchGraceTimer: 0,
    risingLaunchTimer: 0,
    landingTimer: 0,
    cursorGrabbed: false,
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

export function computeTwoBoneJoint(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  len1: number,
  len2: number,
  bendDirX: number,
  bendDirY: number
): { x: number; y: number; endX: number; endY: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const rawDist = Math.hypot(dx, dy) || 0.001;
  const maxDist = len1 + len2 - 0.15;
  const minDist = Math.abs(len1 - len2) + 0.2;
  const dist = clamp(rawDist, minDist, maxDist);
  const ux = dx / rawDist;
  const uy = dy / rawDist;
  const endX = ax + ux * dist;
  const endY = ay + uy * dist;

  const a = (len1 * len1 - len2 * len2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, len1 * len1 - a * a));
  const midX = ax + ux * a;
  const midY = ay + uy * a;

  const p1x = midX - uy * h;
  const p1y = midY + ux * h;
  const p2x = midX + uy * h;
  const p2y = midY - ux * h;

  const dot1 = (p1x - midX) * bendDirX + (p1y - midY) * bendDirY;
  const dot2 = (p2x - midX) * bendDirX + (p2y - midY) * bendDirY;
  return dot1 >= dot2
    ? { x: p1x, y: p1y, endX, endY }
    : { x: p2x, y: p2y, endX, endY };
}

function enforceMinSeparation(
  pA: VerletPoint,
  pB: VerletPoint,
  minDist: number,
  maxPush = 2.6,
  fallbackDx = 0,
  fallbackDy = 1
): void {
  const dx = pB.x - pA.x;
  const dy = pB.y - pA.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= minDist) return;

  let nx = fallbackDx;
  let ny = fallbackDy;
  if (dist > 0.001) {
    nx = dx / dist;
    ny = dy / dist;
  } else {
    const fLen = Math.hypot(fallbackDx, fallbackDy) || 1;
    nx = fallbackDx / fLen;
    ny = fallbackDy / fLen;
  }

  const push = Math.min((minDist - dist) * 0.42, maxPush);
  const px = nx * push;
  const py = ny * push;

  pA.x -= px;
  pA.y -= py;
  pA.prevX -= px * 0.9;
  pA.prevY -= py * 0.9;

  pB.x += px;
  pB.y += py;
  pB.prevX += px * 0.9;
  pB.prevY += py * 0.9;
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
    let offX = dx * 0.5 * diff;
    let offY = dy * 0.5 * diff;

    const offMag = Math.hypot(offX, offY);
    if (offMag > MAX_CONSTRAINT_CORRECTION) {
      const scale = MAX_CONSTRAINT_CORRECTION / offMag;
      offX *= scale;
      offY *= scale;
    }

    pA.x += offX;
    pA.y += offY;
    pA.prevX += offX * 0.9;
    pA.prevY += offY * 0.9;

    pB.x -= offX;
    pB.y -= offY;
    pB.prevX -= offX * 0.9;
    pB.prevY -= offY * 0.9;
  }

  // Self-collision / anti-overlap constraints across spine and limb pairs
  // (Do not enforce pelvis/chest vs foot min-dist so knees can bend cleanly on landing without horizontal pushout)
  enforceMinSeparation(pts.head, pts.pelvis, 27, 2.5, 0, 1);
  enforceMinSeparation(pts.head, pts.chest, 19, 2.2, 0, 1);
  enforceMinSeparation(pts.neck, pts.pelvis, 22, 2.2, 0, 1);
  enforceMinSeparation(pts.chest, pts.pelvis, 13, 2.2, 0, 1);

  enforceMinSeparation(pts.head, pts.lHand, 14, 2.0, -1, 0.4);
  enforceMinSeparation(pts.head, pts.rHand, 14, 2.0, 1, 0.4);
  enforceMinSeparation(pts.head, pts.lKnee, 18, 2.0, -0.3, 1);
  enforceMinSeparation(pts.head, pts.rKnee, 18, 2.0, 0.3, 1);
  enforceMinSeparation(pts.head, pts.lFoot, 22, 2.2, -0.3, 1);
  enforceMinSeparation(pts.head, pts.rFoot, 22, 2.2, 0.3, 1);

  enforceMinSeparation(pts.lFoot, pts.rFoot, 6.0, 1.8, 1, 0);
  enforceMinSeparation(pts.lKnee, pts.rKnee, 6.0, 1.8, 1, 0);
  enforceMinSeparation(pts.lHand, pts.rHand, 6.0, 1.8, 1, 0);
  enforceMinSeparation(pts.lElbow, pts.rElbow, 6.0, 1.8, 1, 0);

  const isBendingForHandReach =
    stickman.interactReach !== null &&
    stickman.interactReach.active &&
    stickman.interactReach.limb === 'hand' &&
    stickman.interactReach.targetY > pts.pelvis.y - 6;

  // Keep spine cleanly upright unless intentionally bending forward/downward to touch a window button
  if (!isBendingForHandReach && pts.chest.y > pts.pelvis.y - 10) {
    const corr = Math.min((pts.chest.y - (pts.pelvis.y - 10)) * 0.45, 3.0);
    pts.chest.y -= corr;
    pts.chest.prevY -= corr * 0.45;
    pts.pelvis.y += corr;
    pts.pelvis.prevY += corr * 0.45;
  }
  if (!isBendingForHandReach && pts.head.y > pts.pelvis.y - 24) {
    const corr = Math.min((pts.head.y - (pts.pelvis.y - 24)) * 0.45, 3.0);
    pts.head.y -= corr;
    pts.head.prevY -= corr * 0.45;
    pts.pelvis.y += corr;
    pts.pelvis.prevY += corr * 0.45;
  }
}

export interface CollisionInfo {
  grounded: boolean;
  touchingLeftWall: boolean;
  touchingRightWall: boolean;
  leftWallX: number;
  rightWallX: number;
  leftWallTopY: number;
  rightWallTopY: number;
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
    else if (pt.prevX > pt.x + 0.25) pt.prevX = pt.x + 0.25;
    return { hitTop: false, hitBottom: false, hitLeft: true, hitRight: false };
  }

  pt.x = maxX;
  if (vx < 0) pt.prevX = pt.x;
  else if (pt.prevX < pt.x - 0.25) pt.prevX = pt.x - 0.25;
  return { hitTop: false, hitBottom: false, hitLeft: false, hitRight: true };
}

function resolveSegmentMidpointsAgainstRects(
  stickman: Stickman,
  solidRects: SolidBarrierRect[]
): void {
  const pts = stickman.points;
  const reach = stickman.interactReach;
  const reachHandKey: StickPointKey | null =
    reach && reach.active && reach.limb === 'hand'
      ? reach.side === 'right'
        ? 'rHand'
        : 'lHand'
      : null;

  for (const c of stickman.constraints) {
    const pA = pts[c.a];
    const pB = pts[c.b];
    const midX = (pA.x + pB.x) * 0.5;
    const midY = (pA.y + pB.y) * 0.5;
    const r = 3.5;

    for (const rect of solidRects) {
      if (
        reachHandKey &&
        reach &&
        c.b === reachHandKey &&
        reach.appId === rect.appId
      ) {
        continue;
      }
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
        const push = Math.min(minPen, 4.5);

        if (minPen === penTop) {
          pA.y -= push;
          pB.y -= push;
          pA.prevY -= push;
          pB.prevY -= push;
        } else if (minPen === penBottom) {
          pA.y += push;
          pB.y += push;
          pA.prevY += push;
          pB.prevY += push;
        } else if (minPen === penLeft) {
          pA.x -= push;
          pB.x -= push;
          pA.prevX -= push;
          pB.prevX -= push;
        } else {
          pA.x += push;
          pB.x += push;
          pA.prevX += push;
          pB.prevX += push;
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
    leftWallTopY: 0,
    rightWallTopY: 0,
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

  const reach = stickman.interactReach;
  const footReachKey: StickPointKey | null =
    reach && reach.active && reach.limb === 'foot'
      ? reach.side === 'right'
        ? 'rFoot'
        : 'lFoot'
      : null;
  const handReachKey: StickPointKey | null =
    reach && reach.active && reach.limb === 'hand'
      ? reach.side === 'right'
        ? 'rHand'
        : 'lHand'
      : null;

  const keys = Object.keys(stickman.points) as StickPointKey[];
  for (const key of keys) {
    const pt = stickman.points[key];
    const r = pt.radius;
    const allowFootDip =
      key === footReachKey &&
      reach !== null &&
      Math.abs(pt.x - reach.targetX) < 30 &&
      reach.targetY > pt.y - 16;
    const allowHandIntoTarget =
      key === handReachKey &&
      reach !== null &&
      Math.hypot(pt.x - reach.targetX, pt.y - reach.targetY) < 42;

    // 1. Solid desktop windows & rising Start Menu
    for (const rect of solidRects) {
      if (
        allowFootDip &&
        reach &&
        reach.targetY >= rect.y &&
        reach.targetY <= rect.y + 42 &&
        pt.y <= rect.y + 24
      ) {
        // Allow stepping foot to press down into titlebar button on top of window
        continue;
      }
      if (
        allowHandIntoTarget &&
        reach &&
        reach.appId === rect.appId
      ) {
        // Allow ONLY the reaching hand to enter inside the window's X / - button
        continue;
      }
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

      const inVertSpan = pt.y > rect.y - 4 && pt.y < rect.y + rect.height - 4;
      if (
        (res.hitRight || (inVertSpan && Math.abs(pt.x - (rect.x + rect.width + r)) <= 3)) &&
        (key === 'lHand' || key === 'rHand' || key === 'chest' || key === 'pelvis')
      ) {
        info.touchingLeftWall = true;
        info.leftWallX = rect.x + rect.width;
        if (rect.appId) {
          info.hitLeftAppId = rect.appId;
          info.hitLeftEdgeX = rect.x + rect.width;
          info.leftWallTopY = rect.y;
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
          info.rightWallTopY = rect.y;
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
    const effectiveFloorY =
      allowFootDip && reach && reach.targetY >= floorY
        ? Math.max(floorY, reach.targetY + r + 2)
        : floorY;
    if (pt.y >= effectiveFloorY - r - 2.0) {
      if (pt.y > effectiveFloorY - r) {
        const vx = pt.x - pt.prevX;
        pt.y = effectiveFloorY - r;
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
        const overlap = Math.min(minDist - dist, 3.8);

        const pushA = overlap * 0.55;
        const pushB = overlap * 0.45;
        pA.x -= nx * pushA;
        pA.y -= ny * pushA;
        pA.prevX -= nx * pushA * 0.8;
        pA.prevY -= ny * pushA * 0.8;

        pB.x += nx * pushB;
        pB.y += ny * pushB;
        pB.prevX += nx * pushB * 0.8;
        pB.prevY += ny * pushB * 0.8;

        const relVx = pA.x - pA.prevX - (pB.x - pB.prevX);
        const relVy = pA.y - pA.prevY - (pB.y - pB.prevY);
        const relVn = relVx * nx + relVy * ny;
        if (relVn > 0) {
          pA.prevX += nx * relVn * 0.2;
          pA.prevY += ny * relVn * 0.2;
          pB.prevX -= nx * relVn * 0.2;
          pB.prevY -= ny * relVn * 0.2;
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

export function launchStickmanWithVelocity(
  stickman: Stickman,
  vx: number,
  vy: number,
  dt: number,
  protectFromJumpCut = true
): void {
  const subDt = Math.min(Math.max(dt, 0.001), 0.05) / SUBSTEPS;
  const keys = Object.keys(stickman.points) as StickPointKey[];
  for (const k of keys) {
    stickman.points[k].prevX = stickman.points[k].x - vx * subDt;
    stickman.points[k].prevY = stickman.points[k].y - vy * subDt;
  }
  stickman.grounded = false;
  stickman.coyoteTimer = 0;
  stickman.wallClingSide = 0;
  stickman.wallClingTimer = 0;
  stickman.cursorGrabbed = false;
  if (protectFromJumpCut) {
    stickman.launchGraceTimer = 0.45;
  }
  stickman.squashX = 0.82;
  stickman.squashY = 1.2;
}

export function resolveStickmanWorldNow(
  stickman: Stickman,
  world: DesktopWorld,
  dt: number
): CollisionInfo {
  const solidRects = getActiveSolidRects(world, dt);
  let info: CollisionInfo = {
    grounded: false,
    touchingLeftWall: false,
    touchingRightWall: false,
    leftWallX: SCREEN_MARGIN,
    rightWallX: world.width - SCREEN_MARGIN,
    leftWallTopY: 0,
    rightWallTopY: 0,
    standingOnWindow: false,
    standingWindowId: null,
    hitLeftAppId: null,
    hitLeftEdgeX: 0,
    hitRightAppId: null,
    hitRightEdgeX: 0,
    hitRisingBottom: false,
    hitCeiling: false,
  };
  for (let i = 0; i < 3; i++) {
    solveConstraints(stickman, i % 2 === 1);
    info = solveStickmanCollisions(stickman, world.width, world.height, solidRects, 0.92);
  }
  return info;
}

export function triggerCoopBoostJump(stickman: Stickman, dt: number, worldHeight = 900): boolean {
  if (stickman.coopBoostCooldown > 0 || stickman.hurtTimer > 0) {
    return false;
  }
  const subDt = Math.min(dt, 0.05) / SUBSTEPS;
  const coopVy = getCalibratedJumpVelocity(worldHeight, 0.58, 260, 560);
  launchStickmanUpward(stickman, coopVy, subDt, true);
  stickman.coopBoostCooldown = 0.55;
  stickman.coopBoostFlash = 1.0;
  return true;
}

function hasWallStillBeside(
  stickman: Stickman,
  world: DesktopWorld,
  solidRects: SolidBarrierRect[],
  side: -1 | 1,
  wallEdgeX: number
): boolean {
  const pts = stickman.points;
  if (Math.abs(pts.pelvis.x - wallEdgeX) > 36) {
    return false;
  }
  if (side === -1 && wallEdgeX <= SCREEN_MARGIN + 2) {
    return true;
  }
  if (side === 1 && wallEdgeX >= world.width - SCREEN_MARGIN - 2) {
    return true;
  }

  const bodyTop = pts.head.y;
  const bodyBottom = stickman.wallClingLedge ? pts.pelvis.y + 34 : pts.pelvis.y + 10;
  for (const rect of solidRects) {
    const edge = side === -1 ? rect.x + rect.width : rect.x;
    if (Math.abs(edge - wallEdgeX) <= 10) {
      if (bodyBottom > rect.y + 2 && bodyTop < rect.y + rect.height - 4) {
        return true;
      }
    }
  }
  return false;
}

function detachFromWall(stickman: Stickman, cooldown: number): void {
  if (stickman.wallClingSide === 0) return;
  const away = -stickman.wallClingSide;
  stickman.lastWallClingSide = stickman.wallClingSide;
  stickman.wallRegrabCooldown = cooldown;
  stickman.wallClingSide = 0;
  stickman.wallClingAppId = null;
  stickman.wallClingTopY = 0;
  stickman.wallClingLedge = false;
  stickman.wallClingCatchTimer = 0;
  stickman.wallClingTimer = 0;

  const keys = Object.keys(stickman.points) as StickPointKey[];
  for (const k of keys) {
    const pt = stickman.points[k];
    pt.x += away * 2.5;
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
  if (stickman.wallClingCatchTimer > 0) stickman.wallClingCatchTimer = Math.max(0, stickman.wallClingCatchTimer - clampedDt);
  if (stickman.dashTimer > 0) stickman.dashTimer = Math.max(0, stickman.dashTimer - clampedDt);
  if (stickman.dashCooldown > 0) stickman.dashCooldown = Math.max(0, stickman.dashCooldown - clampedDt);
  if (stickman.attackTimer > 0) stickman.attackTimer = Math.max(0, stickman.attackTimer - clampedDt);
  if (stickman.attackCooldown > 0) stickman.attackCooldown = Math.max(0, stickman.attackCooldown - clampedDt);
  if (stickman.swordSwingTimer > 0) stickman.swordSwingTimer = Math.max(0, stickman.swordSwingTimer - clampedDt);
  if (stickman.swordSwingCooldown > 0) stickman.swordSwingCooldown = Math.max(0, stickman.swordSwingCooldown - clampedDt);
  if (stickman.pinnedTimer > 0) stickman.pinnedTimer = Math.max(0, stickman.pinnedTimer - clampedDt);
  if (stickman.coopBoostCooldown > 0) stickman.coopBoostCooldown = Math.max(0, stickman.coopBoostCooldown - clampedDt);
  if (stickman.coopBoostFlash > 0) stickman.coopBoostFlash = Math.max(0, stickman.coopBoostFlash - clampedDt * 3);
  if (stickman.launchGraceTimer > 0) stickman.launchGraceTimer = Math.max(0, stickman.launchGraceTimer - clampedDt);
  if (stickman.risingLaunchTimer > 0) stickman.risingLaunchTimer = Math.max(0, stickman.risingLaunchTimer - clampedDt);
  if (stickman.landingTimer > 0) stickman.landingTimer = Math.max(0, stickman.landingTimer - clampedDt);
  if (stickman.hurtTimer > 0) stickman.hurtTimer = Math.max(0, stickman.hurtTimer - clampedDt);
  if (stickman.hurtFlash > 0) stickman.hurtFlash = Math.max(0, stickman.hurtFlash - clampedDt * 2.5);
  if (stickman.invulnTimer > 0) stickman.invulnTimer = Math.max(0, stickman.invulnTimer - clampedDt);

  if (stickman.interactReach && stickman.interactReach.active) {
    stickman.interactReach.elapsed += clampedDt;
    const distFromTarget = Math.hypot(
      stickman.points.pelvis.x - stickman.interactReach.targetX,
      stickman.points.pelvis.y - stickman.interactReach.targetY
    );
    if (
      stickman.interactReach.elapsed >= stickman.interactReach.duration ||
      stickman.hurtTimer > 0 ||
      distFromTarget > 115
    ) {
      stickman.interactReach = null;
    }
  }

  stickman.idlePhase += clampedDt;
  stickman.squashX += (1 - stickman.squashX) * Math.min(1, clampedDt * 14);
  stickman.squashY += (1 - stickman.squashY) * Math.min(1, clampedDt * 14);

  const canAct = stickman.hurtTimer <= 0 && !stickman.cursorGrabbed;

  // Enforce timed wall-cling expiration (begins counting down AFTER the initial Fancy Pants catch-up jerk)
  if (stickman.wallClingSide !== 0 && stickman.wallClingCatchTimer <= 0) {
    stickman.wallClingTimer = Math.max(0, stickman.wallClingTimer - clampedDt);
    if (stickman.wallClingTimer <= 0.001) {
      detachFromWall(stickman, 0.45);
    }
  }

  if (input.jumpPressed && canAct) {
    stickman.jumpBufferTimer = 0.12;
  }

  const moveDir = canAct ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;
  if (
    moveDir !== 0 &&
    stickman.dashTimer <= 0 &&
    stickman.wallClingSide === 0 &&
    (stickman.wallJumpLockTimer <= 0 || moveDir === -stickman.lastWallClingSide)
  ) {
    stickman.facing = moveDir as 1 | -1;
  }

  // Co-op upward jump boost for Player only (without Partner chasing)
  if (input.coopPressed && canAct && stickman.id === 'player') {
    if (triggerCoopBoostJump(stickman, clampedDt, world.height)) {
      events.coopLaunched = true;
    }
  }

  // Trigger Dash (only from dedicated Dash input, never from Interact)
  if (canAct && input.dashPressed && stickman.dashCooldown <= 0 && stickman.dashTimer <= 0) {
    stickman.dashTimer = DASH_DURATION;
    stickman.dashCooldown = 0.44;
    stickman.wallClingSide = 0;
    stickman.wallClingLedge = false;
    stickman.wallClingAppId = null;
    stickman.wallClingCatchTimer = 0;
    stickman.wallClingTimer = 0;
    events.dashed = true;
    stickman.squashX = 1.2;
    stickman.squashY = 0.82;
    const dashDir = moveDir !== 0 ? (moveDir as 1 | -1) : stickman.facing;
    stickman.facing = dashDir;
    const keys = Object.keys(stickman.points) as StickPointKey[];
    for (const k of keys) {
      const pt = stickman.points[k];
      pt.prevX = pt.x - dashDir * DASH_SPEED * subDt;
      pt.prevY = pt.y;
    }
  }

  // Trigger Black Sword swing or explicit Attack (disabled on pure UI interact)
  if (canAct && input.attackPressed) {
    if (stickman.hasSword && stickman.swordSwingCooldown <= 0) {
      stickman.swordSwingTimer = 0.26;
      stickman.swordSwingCooldown = 0.32;
      events.attacked = true;
    } else if (!stickman.hasSword && stickman.attackCooldown <= 0) {
      stickman.attackTimer = 0.22;
      stickman.attackCooldown = 0.28;
      stickman.attackType = stickman.grounded ? 'punch' : 'kick';
      events.attacked = true;
    }
  }

  const pts = stickman.points;
  const pelvis = pts.pelvis;
  const wasGrounded = stickman.grounded;

  let pelvisVx = (pelvis.x - pelvis.prevX) / subDt;
  let pelvisVy = (pelvis.y - pelvis.prevY) / subDt;

  const normalJumpVy = getCalibratedJumpVelocity(world.height, 0.333, 165, 340);
  const wallJumpVy = getCalibratedJumpVelocity(world.height, 0.31, 160, 315);

  // Handle direct Jump, Window Ledge Mantle, or Fancy-Pants Wall Jump between barriers
  if (stickman.jumpBufferTimer > 0 && canAct) {
    if (stickman.coyoteTimer > 0) {
      const jumpVy = stickman.pinnedTimer > 0 ? normalJumpVy * 0.55 : normalJumpVy;
      launchStickmanUpward(stickman, jumpVy, subDt, false);
      if (moveDir !== 0) {
        stickman.facing = moveDir as 1 | -1;
      }
      stickman.jumpBufferTimer = 0;
      events.jumped = true;
    } else if (stickman.wallClingSide !== 0) {
      const side = stickman.wallClingSide as -1 | 1;
      const jumpAway = -side as -1 | 1;
      const steeringOpposite = moveDir === jumpAway;

      if (stickman.wallClingLedge && !steeringOpposite) {
        // Mantle / climb cleanly onto the top surface of the window!
        const climbVx = side * 215;
        const climbVy = -Math.max(410, Math.sqrt(2 * GRAVITY * 50));
        const keys = Object.keys(pts) as StickPointKey[];
        for (const k of keys) {
          pts[k].x += side * 8;
          pts[k].y -= 14;
          pts[k].prevX = pts[k].x - climbVx * subDt;
          pts[k].prevY = pts[k].y - climbVy * subDt;
        }
        stickman.facing = side;
        stickman.lastWallClingSide = side;
        stickman.wallRegrabCooldown = WALL_REGRAB_COOLDOWN;
        stickman.wallClingSide = 0;
        stickman.wallClingLedge = false;
        stickman.wallClingAppId = null;
        stickman.wallClingCatchTimer = 0;
        stickman.wallClingTimer = 0;
        stickman.wallJumpLockTimer = 0.14;
        stickman.launchGraceTimer = 0.18;
        stickman.jumpBufferTimer = 0;
        stickman.squashX = 0.88;
        stickman.squashY = 1.14;
        events.wallJumped = true;
      } else {
        // Wall jump away in the opposite direction
        const wallJumpVx = jumpAway * (steeringOpposite ? WALL_JUMP_VX + 30 : WALL_JUMP_VX);
        const keys = Object.keys(pts) as StickPointKey[];
        for (const k of keys) {
          pts[k].x += jumpAway * 2.5;
          pts[k].prevX = pts[k].x - wallJumpVx * subDt;
          pts[k].prevY = pts[k].y - wallJumpVy * subDt;
        }
        stickman.facing = jumpAway;
        stickman.lastWallClingSide = side;
        stickman.wallRegrabCooldown = WALL_REGRAB_COOLDOWN;
        stickman.wallClingSide = 0;
        stickman.wallClingLedge = false;
        stickman.wallClingAppId = null;
        stickman.wallClingCatchTimer = 0;
        stickman.wallClingTimer = 0;
        stickman.wallJumpLockTimer = 0.17;
        stickman.jumpBufferTimer = 0;
        stickman.squashX = 0.85;
        stickman.squashY = 1.18;
        events.wallJumped = true;
      }
    }
  }

  // Smooth variable jump height cut on early release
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
        pts[k].prevY = pts[k].y - vy * 0.82;
      }
    }
  }

  let lastCollision: CollisionInfo = {
    grounded: false,
    touchingLeftWall: false,
    touchingRightWall: false,
    leftWallX: SCREEN_MARGIN,
    rightWallX: world.width - SCREEN_MARGIN,
    leftWallTopY: 0,
    rightWallTopY: 0,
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
  const allPointKeys = Object.keys(pts) as StickPointKey[];

  for (let s = 0; s < SUBSTEPS; s++) {
    pelvisVx = (pelvis.x - pelvis.prevX) / subDt;
    pelvisVy = (pelvis.y - pelvis.prevY) / subDt;

    // 1. Controlled horizontal locomotion & immediate idle settling
    if (stickman.dashTimer <= 0 && stickman.wallClingSide === 0) {
      const pinScale = stickman.pinnedTimer > 0 ? 0.32 : 1.0;
      const targetVx = moveDir * MAX_RUN_SPEED * pinScale;
      const accel = stickman.grounded ? GROUND_ACCEL : AIR_ACCEL;
      const canSteer =
        moveDir !== 0 &&
        (stickman.wallJumpLockTimer <= 0 || moveDir === -stickman.lastWallClingSide);

      let nextVx = pelvisVx;
      if (canSteer) {
        const diff = targetVx - pelvisVx;
        const step = Math.sign(diff) * Math.min(Math.abs(diff), accel * subDt);
        nextVx = pelvisVx + step;
      } else if (stickman.grounded && moveDir === 0) {
        nextVx = Math.abs(pelvisVx) < 12 ? 0 : pelvisVx * Math.pow(0.000005, subDt);
      } else if (!stickman.grounded && moveDir === 0 && stickman.wallJumpLockTimer <= 0) {
        nextVx = Math.abs(pelvisVx) < 10 ? 0 : pelvisVx * Math.pow(0.04, subDt);
      }

      const dvx = (nextVx - pelvisVx) * subDt;
      for (const k of allPointKeys) {
        pts[k].prevX -= dvx;
      }
    }

    // 2. Verlet integration with gravity & strong internal limb damping
    const isWallCling = stickman.wallClingSide !== 0 && !stickman.grounded && stickman.hurtTimer <= 0;
    const isCatchJerk = isWallCling && stickman.wallClingCatchTimer > 0;
    const clingRatio = isWallCling ? clamp(stickman.wallClingTimer / WALL_CLING_MAX_DURATION, 0, 1) : 1;
    const rawRelease = isWallCling && !isCatchJerk ? clamp((0.55 - clingRatio) / 0.55, 0, 1) : 0;
    const clingRelease = rawRelease * rawRelease * (3 - 2 * rawRelease);

    const isIdleGrounded =
      stickman.grounded && moveDir === 0 && stickman.dashTimer <= 0 && stickman.hurtTimer <= 0;
    const gravityScale =
      stickman.cursorGrabbed
        ? 0.04
        : stickman.dashTimer > 0
          ? 0.05
          : isCatchJerk
            ? 0.0
            : isWallCling
              ? 0.08 + clingRelease * 0.48
              : isIdleGrounded
                ? 0.5
                : 1.0;

    const dampIdle =
      stickman.grounded &&
      moveDir === 0 &&
      stickman.dashTimer <= 0 &&
      stickman.wallJumpLockTimer <= 0 &&
      !stickman.cursorGrabbed;

    const pStepVx = pelvis.x - pelvis.prevX;
    const pStepVy = pelvis.y - pelvis.prevY;

    const maxPreVx =
      (stickman.dashTimer > 0
        ? DASH_SPEED + 60
        : stickman.cursorGrabbed || stickman.launchGraceTimer > 0
          ? 960
          : MAX_RUN_SPEED + 135) * subDt;
    const maxPreVy =
      (stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0 ? 2400 : 1450) * subDt;

    for (const key of allPointKeys) {
      const pt = pts[key];
      let vx = (pt.x - pt.prevX) * (dampIdle ? 0.52 : isWallCling ? 0.2 : 0.985);
      let vy = (pt.y - pt.prevY) * (dampIdle ? 0.92 : isWallCling ? 0.994 : 0.9995);

      // Damp relative limb velocity toward pelvis so internal constraints never whip or accumulate
      if (key !== 'pelvis' && stickman.hurtTimer <= 0 && !isWallCling) {
        const limbDamp = dampIdle ? 0.55 : stickman.grounded ? 0.78 : 0.85;
        vx = pStepVx + (vx - pStepVx) * limbDamp;
        vy = pStepVy + (vy - pStepVy) * limbDamp;
      }

      if (stickman.grounded && !isWallCling && vy > 0 && key === 'pelvis') {
        vy *= 0.65;
      }

      if (dampIdle && Math.abs(vx) < 0.35) {
        vx = 0;
      }

      if (isWallCling) {
        if (isCatchJerk) {
          // Short, controlled Fancy Pants upward catch-up jerk upon grab
          vy = clamp(vy, -190 * subDt, 24 * subDt);
        } else if (stickman.wallClingLedge) {
          vy = clamp(vy, 0, (4 + clingRelease * 70) * subDt);
        } else {
          vy = clamp(vy, 0, (18 + clingRelease * 125) * subDt);
        }
      }

      vx = clamp(vx, -maxPreVx, maxPreVx);
      vy = clamp(vy, -maxPreVy, maxPreVy);

      pt.prevX = pt.x;
      pt.prevY = pt.y;
      pt.x += vx;
      pt.y += vy + GRAVITY * gravityScale * subDt * subDt;
    }

    // 3. Advance stride phase smoothly by horizontal speed traveled
    const stepVx = (pts.pelvis.x - pts.pelvis.prevX) / subDt;
    if (stickman.grounded && Math.abs(stepVx) > 25 && stickman.pushingSide === 0) {
      stickman.stridePhase += Math.abs(stepVx) * subDt * 0.145;
    }

    // 4. Expressive Alan Becker / Fancy Pants posture springs
    const f = stickman.facing;
    const px = pts.pelvis.x;
    const py = pts.pelvis.y;
    const speedRatio = clamp(Math.abs(stepVx) / MAX_RUN_SPEED, 0, 1);
    const breath = isIdleGrounded ? Math.sin(stickman.idlePhase * 2.4) * 1.0 : 0;

    const isPushing = stickman.pushingSide !== 0 && stickman.grounded && stickman.hurtTimer <= 0;

    if (isWallCling) {
      const side = stickman.wallClingSide as -1 | 1;
      const out = -side;

      if (stickman.wallClingLedge && stickman.wallClingTopY > 0) {
        // Near-top Window Ledge Cling: face TOWARD window, both hands grip top edge,
        // knees and feet braced on the edge/surface
        const topY = stickman.wallClingTopY;
        const edgeX = stickman.wallEdgeX;
        const targetPelvisX = edgeX - side * (pts.pelvis.radius + 7);
        const targetPelvisY = clamp(py, topY + 6, topY + 26);
        springTo(pts.pelvis, targetPelvisX, targetPelvisY, 0.36);

        const curPx = pts.pelvis.x;
        const curPy = pts.pelvis.y;
        springTo(pts.chest, edgeX - side * 5, curPy - 13, 0.34);
        springTo(pts.neck, edgeX - side * 1, curPy - 25, 0.34);
        springTo(pts.head, edgeX + side * 4.5, curPy - 34, 0.34);

        const rArm = computeTwoBoneJoint(
          pts.neck.x,
          pts.neck.y,
          edgeX + side * 12,
          topY - 3,
          13.5,
          13.5,
          out,
          -0.4
        );
        const lArm = computeTwoBoneJoint(
          pts.neck.x,
          pts.neck.y,
          edgeX + side * 5,
          topY - 3,
          13.5,
          13.5,
          out,
          -0.6
        );
        springTo(pts.rElbow, rArm.x, rArm.y, 0.38);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.48);
        springTo(pts.lElbow, lArm.x, lArm.y, 0.38);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.48);

        const rLeg = computeTwoBoneJoint(
          curPx,
          curPy,
          edgeX - side * 7,
          topY + 22,
          18,
          18,
          side,
          -0.3
        );
        const lLeg = computeTwoBoneJoint(
          curPx,
          curPy,
          edgeX - side * 9,
          topY + 28,
          18,
          18,
          side,
          -0.2
        );
        springTo(pts.rKnee, rLeg.x, rLeg.y, 0.3);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.34);
        springTo(pts.lKnee, lLeg.x, lLeg.y, 0.3);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.34);
      } else {
        // Fancy Pants wall-cling: back hand holds the wall behind back, body leans outward,
        // and arm locks accurately during the initial upward catch-up jerk before loosening
        const bodyHoldX =
          stickman.wallEdgeX > 0
            ? stickman.wallEdgeX - side * (pts.pelvis.radius + 7 + clingRelease * 3.5)
            : px;
        const holdStrength = 0.34 * (1 - clingRelease * 0.65);
        springTo(pts.pelvis, bodyHoldX, py, holdStrength);

        const curPx = pts.pelvis.x;
        springTo(pts.chest, curPx + out * (5 + clingRelease * 3), py - 14 + clingRelease * 3, 0.32);
        springTo(pts.neck, curPx + out * (9.5 + clingRelease * 4), py - 26 + clingRelease * 5.5, 0.32);
        springTo(pts.head, curPx + out * (12.5 + clingRelease * 5), py - 36 + clingRelease * 7.5, 0.32);

        const backHand = side === 1 ? pts.rHand : pts.lHand;
        const backElbow = side === 1 ? pts.rElbow : pts.lElbow;
        const frontHand = side === 1 ? pts.lHand : pts.rHand;
        const frontElbow = side === 1 ? pts.lElbow : pts.rElbow;

        const catchLift = isCatchJerk ? (stickman.wallClingCatchTimer / 0.11) * 5 : 0;
        const backHandSurfaceX =
          stickman.wallEdgeX > 0
            ? stickman.wallEdgeX - side * (backHand.radius + 0.8 + clingRelease * 2.2)
            : curPx + side * (12 - clingRelease * 3);
        const backHandSurfaceY = py - 28 - catchLift + clingRelease * 16;
        const gripStrength = 0.52 * (1 - clingRelease * 0.68);
        const backArmIK = computeTwoBoneJoint(
          pts.neck.x,
          pts.neck.y,
          backHandSurfaceX,
          backHandSurfaceY,
          13.5,
          13.5,
          out,
          0.35
        );
        springTo(backElbow, backArmIK.x, backArmIK.y, 0.38);
        springTo(backHand, backArmIK.endX, backArmIK.endY, gripStrength);

        // Free front arm balances outward into the open air
        springTo(frontElbow, curPx + out * 14, py - 18 + clingRelease * 5, 0.26);
        springTo(frontHand, curPx + out * 22, py - 10 + clingRelease * 9, 0.26);

        // Fancy Pants asymmetric wall-slide legs (bent outward to match 18+18 leg bones)
        const backKnee = side === 1 ? pts.rKnee : pts.lKnee;
        const backFoot = side === 1 ? pts.rFoot : pts.lFoot;
        const frontKnee = side === 1 ? pts.lKnee : pts.rKnee;
        const frontFoot = side === 1 ? pts.lFoot : pts.rFoot;

        springTo(backKnee, curPx + side * 6, py + 16, 0.2);
        springTo(backFoot, curPx + side * (2 - clingRelease * 3), py + 33.5, 0.2);
        springTo(frontKnee, curPx + out * 14, py + 11, 0.2);
        springTo(frontFoot, curPx + out * 5, py + 27, 0.2);
      }
    } else {
      const isRunningPose =
        stickman.grounded &&
        stickman.dashTimer <= 0 &&
        !isPushing &&
        (Math.abs(stepVx) > 20 || moveDir !== 0);
      const isLandingShock =
        stickman.grounded && stickman.landingTimer > 0 && !isRunningPose && !isPushing && stickman.hurtTimer <= 0;
      const landDip = isLandingShock ? Math.sin((stickman.landingTimer / 0.18) * Math.PI) : 0;

      const runFlight = isRunningPose
        ? Math.pow(Math.abs(Math.sin(stickman.stridePhase)), 1.5) * 1.9 * speedRatio
        : 0;

      // Alan Becker dynamic forward lean during sprint + impact absorption lean on landing
      const spineAngle =
        stickman.dashTimer > 0
          ? f * 0.56
          : isPushing
            ? stickman.pushingSide * 0.32
            : isRunningPose
              ? f * (0.18 + speedRatio * 0.34)
              : isLandingShock
                ? f * (0.24 * landDip)
                : f * 0.012;

      const sinT = Math.sin(spineAngle);
      const cosT = Math.cos(spineAngle);

      if (stickman.hurtTimer <= 0) {
        const chestX = px + sinT * 15;
        const chestY = py - cosT * 15 - runFlight * 0.4 + landDip * 2.0 + breath * 0.3;
        const neckX = chestX + Math.sin(spineAngle * 1.05) * 13;
        const neckY = chestY - Math.cos(spineAngle * 1.05) * 13 + breath * 0.3;
        const headX = neckX + Math.sin(spineAngle * 1.08) * 10.5;
        const headY = neckY - Math.cos(spineAngle * 1.08) * 10.5 + breath * 0.2;
        springTo(pts.chest, chestX, chestY, 0.28);
        springTo(pts.neck, neckX, neckY, 0.28);
        springTo(pts.head, headX, headY, 0.27);
      }

      const neckX = pts.neck.x;
      const neckY = pts.neck.y;

      if (isPushing) {
        const ps = stickman.pushingSide;
        const handX =
          stickman.pushTargetEdgeX > 0
            ? stickman.pushTargetEdgeX - ps * (pts.rHand.radius + 0.8)
            : px + ps * 18;
        springTo(pts.lElbow, px + ps * 9, py - 21, 0.28);
        springTo(pts.rElbow, px + ps * 11, py - 14, 0.28);
        springTo(pts.lHand, handX, py - 22, 0.36);
        springTo(pts.rHand, handX, py - 13, 0.36);
        springTo(pts.lKnee, px - ps * 5, py + 17, 0.25);
        springTo(pts.rKnee, px + ps * 6, py + 17, 0.25);
        springTo(pts.lFoot, px - ps * 10, py + 36.2, 0.28);
        springTo(pts.rFoot, px + ps * 5, py + 36.2, 0.28);
      } else if (stickman.dashTimer > 0) {
        springTo(pts.lKnee, px - f * 10, py + 12, 0.3);
        springTo(pts.rKnee, px + f * 14, py + 11, 0.3);
        springTo(pts.lFoot, px - f * 23, py + 22, 0.32);
        springTo(pts.rFoot, px + f * 18, py + 27, 0.32);
        springTo(pts.lHand, px - f * 15, py - 12, 0.32);
        springTo(pts.rHand, px + f * 19, py - 18, 0.32);
      } else if (stickman.hurtTimer > 0) {
        springTo(pts.lHand, px - 12, py - 16, 0.16);
        springTo(pts.rHand, px + 12, py - 16, 0.16);
        springTo(pts.lFoot, px - 9, py + 30, 0.16);
        springTo(pts.rFoot, px + 9, py + 30, 0.16);
      } else if (!stickman.grounded && stickman.coyoteTimer <= 0.04) {
        const airVy = (pts.pelvis.y - pts.pelvis.prevY) / subDt;
        if (airVy < -240) {
          // Jump takeoff: extended push-off leg, high driven lead knee, dynamic upward arm sweep
          const leadFoot = computeTwoBoneJoint(px, py, px + f * 9, py + 21, 18, 18, f, -0.1);
          const driveFoot = computeTwoBoneJoint(px, py, px - f * 8, py + 33.5, 18, 18, f, 0.1);
          springTo(pts.rKnee, leadFoot.x, leadFoot.y, 0.16);
          springTo(pts.rFoot, leadFoot.endX, leadFoot.endY, 0.15);
          springTo(pts.lKnee, driveFoot.x, driveFoot.y, 0.15);
          springTo(pts.lFoot, driveFoot.endX, driveFoot.endY, 0.14);

          const frontArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 14, neckY - 8, 13.5, 13.5, -f, 0.5);
          const backArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 14, neckY + 9, 13.5, 13.5, -f, 0.2);
          springTo(pts.rElbow, frontArm.x, frontArm.y, 0.14);
          springTo(pts.rHand, frontArm.endX, frontArm.endY, 0.13);
          springTo(pts.lElbow, backArm.x, backArm.y, 0.14);
          springTo(pts.lHand, backArm.endX, backArm.endY, 0.13);
        } else if (airVy < 60) {
          // Mid-air apex hang
          const leadFoot = computeTwoBoneJoint(px, py, px + f * 10, py + 25, 18, 18, f, 0);
          const trailFoot = computeTwoBoneJoint(px, py, px - f * 10, py + 29, 18, 18, f, 0);
          springTo(pts.rKnee, leadFoot.x, leadFoot.y, 0.13);
          springTo(pts.rFoot, leadFoot.endX, leadFoot.endY, 0.12);
          springTo(pts.lKnee, trailFoot.x, trailFoot.y, 0.13);
          springTo(pts.lFoot, trailFoot.endX, trailFoot.endY, 0.12);

          const frontArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 13, neckY - 3, 13.5, 13.5, -f, 0.4);
          const backArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 13, neckY - 2, 13.5, 13.5, f, 0.4);
          springTo(pts.rElbow, frontArm.x, frontArm.y, 0.12);
          springTo(pts.rHand, frontArm.endX, frontArm.endY, 0.11);
          springTo(pts.lElbow, backArm.x, backArm.y, 0.12);
          springTo(pts.lHand, backArm.endX, backArm.endY, 0.11);
        } else {
          // Landing preparation: knees flexed ready to absorb floor impact, arms balanced out
          const frontLeg = computeTwoBoneJoint(px, py, px + f * 7.5, py + 31.5, 18, 18, f, 0);
          const backLeg = computeTwoBoneJoint(px, py, px - f * 6.5, py + 32.5, 18, 18, f, 0);
          springTo(pts.rKnee, frontLeg.x, frontLeg.y, 0.14);
          springTo(pts.rFoot, frontLeg.endX, frontLeg.endY, 0.13);
          springTo(pts.lKnee, backLeg.x, backLeg.y, 0.14);
          springTo(pts.lFoot, backLeg.endX, backLeg.endY, 0.13);

          const frontArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 12, neckY - 4, 13.5, 13.5, -f, 0.5);
          const backArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 12, neckY - 4, 13.5, 13.5, f, 0.5);
          springTo(pts.rElbow, frontArm.x, frontArm.y, 0.12);
          springTo(pts.rHand, frontArm.endX, frontArm.endY, 0.11);
          springTo(pts.lElbow, backArm.x, backArm.y, 0.12);
          springTo(pts.lHand, backArm.endX, backArm.endY, 0.11);
        }
      } else if (isRunningPose) {
        // Alan Becker sprint: wide alternating legs, natural opposite arm/leg pump, flexible 2-bone IK
        const sPhase = stickman.stridePhase;
        const sinP = Math.sin(sPhase);
        const cosP = Math.cos(sPhase);
        const strideAmp = 7.5 + speedRatio * 4.5;

        const lFootTargetX = px + f * (sinP * strideAmp);
        const rFootTargetX = px - f * (sinP * strideAmp);

        // Swing foot lifts cleanly as it passes forward; stance foot sweeps smoothly near ground
        const lSwingLift = cosP > 0 ? cosP * (6.5 + speedRatio * 4.5) : 0;
        const rSwingLift = cosP < 0 ? -cosP * (6.5 + speedRatio * 4.5) : 0;
        const lTrailCurl = sinP < -0.3 ? (-sinP - 0.3) * 3.5 * speedRatio : 0;
        const rTrailCurl = sinP > 0.3 ? (sinP - 0.3) * 3.5 * speedRatio : 0;

        const lFootTargetY = py + 34.8 - lSwingLift - lTrailCurl;
        const rFootTargetY = py + 34.8 - rSwingLift - rTrailCurl;

        const lLeg = computeTwoBoneJoint(px, py, lFootTargetX, lFootTargetY, 18, 18, f, 0);
        const rLeg = computeTwoBoneJoint(px, py, rFootTargetX, rFootTargetY, 18, 18, f, 0);

        springTo(pts.lKnee, lLeg.x, lLeg.y, 0.24);
        springTo(pts.rKnee, rLeg.x, rLeg.y, 0.24);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.26);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.26);

        // Opposite arm swing: Right arm forward when Left leg forward (+sinP), Left arm forward when Right leg forward (-sinP)
        const armAmp = 9.5 + speedRatio * 5.5;
        const rHandX = neckX + f * (sinP * armAmp + 2.5);
        const lHandX = neckX - f * (sinP * armAmp - 2.5);
        const rHandY = neckY + 12.5 - sinP * 5.2 * speedRatio - Math.abs(sinP) * 2;
        const lHandY = neckY + 12.5 + sinP * 5.2 * speedRatio - Math.abs(sinP) * 2;

        const rArm = computeTwoBoneJoint(neckX, neckY, rHandX, rHandY, 13.5, 13.5, -f, 0.35);
        const lArm = computeTwoBoneJoint(neckX, neckY, lHandX, lHandY, 13.5, 13.5, -f, 0.35);

        springTo(pts.rElbow, rArm.x, rArm.y, 0.22);
        springTo(pts.lElbow, lArm.x, lArm.y, 0.22);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.24);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.24);
      } else if (isLandingShock) {
        // Soft landing shock-absorption crouch before smoothly returning upright
        const footDrop = 35.8 - landDip * 4.5;
        const lLeg = computeTwoBoneJoint(px, py, px - f * (4.5 + landDip * 2.5), py + footDrop, 18, 18, f, 0);
        const rLeg = computeTwoBoneJoint(px, py, px + f * (4.5 + landDip * 2.5), py + footDrop, 18, 18, f, 0);
        springTo(pts.lKnee, lLeg.x, lLeg.y, 0.26);
        springTo(pts.rKnee, rLeg.x, rLeg.y, 0.26);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.26);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.26);

        const lArm = computeTwoBoneJoint(neckX, neckY, neckX - f * (6 + landDip * 5), neckY + 18 - landDip * 2, 13.5, 13.5, -f, 0.3);
        const rArm = computeTwoBoneJoint(neckX, neckY, neckX + f * (6 + landDip * 5), neckY + 18 - landDip * 2, 13.5, 13.5, f, 0.3);
        springTo(pts.lElbow, lArm.x, lArm.y, 0.22);
        springTo(pts.rElbow, rArm.x, rArm.y, 0.22);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.22);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.22);
      } else {
        // Natural relaxed symmetric idle stance seated firmly on ground (zero horizontal creep)
        springTo(pts.lFoot, px - f * 4.5, py + 35.8, 0.22);
        springTo(pts.rFoot, px + f * 4.5, py + 35.8, 0.22);
        springTo(pts.lKnee, px - f * 2.5, py + 17.9, 0.24);
        springTo(pts.rKnee, px + f * 2.5, py + 17.9, 0.24);
        springTo(pts.lElbow, px - f * 4.5, py - 13 + breath * 0.4, 0.2);
        springTo(pts.rElbow, px + f * 4.5, py - 12.5 + breath * 0.4, 0.2);
        springTo(pts.lHand, px - f * 5.8, py + 0.5 + breath * 0.6, 0.22);
        springTo(pts.rHand, px + f * 6.2, py - 0.5 + breath * 0.6, 0.22);
      }
    }

    // Targeted natural interaction reach (hand bends down to press window buttons, foot steps onto taskbar buttons)
    if (stickman.interactReach && stickman.interactReach.active && stickman.hurtTimer <= 0) {
      const reach = stickman.interactReach;
      const p = clamp(reach.elapsed / reach.duration, 0, 1);
      const bell = Math.sin(p * Math.PI);

      if (reach.limb === 'hand') {
        const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
        const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
        const reachDir = reach.targetX >= px ? 1 : -1;
        stickman.facing = reachDir;

        if (reach.targetY > py - 6) {
          // Bending forward & crouching slightly to press X / - button by hand from atop window
          springTo(pts.pelvis, px + reachDir * 4 * bell, py + 7 * bell, 0.28);
          springTo(pts.chest, px + reachDir * 14 * bell, py - 5 + 9 * bell, 0.34);
          springTo(pts.neck, px + reachDir * 24 * bell, py - 11 + 14 * bell, 0.36);
          springTo(pts.head, px + reachDir * 30 * bell, py - 14 + 16 * bell, 0.32);
          springTo(pts.lKnee, px + reachDir * 6 * bell - 3, py + 16, 0.25);
          springTo(pts.rKnee, px + reachDir * 6 * bell + 3, py + 16, 0.25);
        } else {
          springTo(pts.chest, pts.chest.x + clamp(reach.targetX - px, -12, 12) * 0.16 * bell, pts.chest.y, 0.24);
          springTo(pts.neck, pts.neck.x + clamp(reach.targetX - px, -14, 14) * 0.22 * bell, pts.neck.y, 0.26);
        }

        const armIK = computeTwoBoneJoint(
          pts.neck.x,
          pts.neck.y,
          reach.targetX,
          reach.targetY,
          13.5,
          13.5,
          -reachDir,
          -0.3
        );
        springTo(elbow, armIK.x, armIK.y, 0.45 * bell);
        springTo(hand, reach.targetX, reach.targetY, 0.68 * bell);
      } else {
        const foot = reach.side === 'right' ? pts.rFoot : pts.lFoot;
        const knee = reach.side === 'right' ? pts.rKnee : pts.lKnee;
        const liftPhase = p < 0.3 ? Math.sin((p / 0.3) * Math.PI) : 0;
        const stepX = reach.targetX;
        const stepY = reach.targetY - liftPhase * 12;
        springTo(knee, (px + stepX) * 0.5 + (reach.side === 'right' ? 4 : -4), py + 14 - liftPhase * 5, 0.38 * bell);
        springTo(foot, stepX, stepY, 0.62 * bell);
      }
    }

    // Attack limb extension (only if explicitly triggered, never on interact)
    if (stickman.attackTimer > 0.06 && stickman.hurtTimer <= 0) {
      if (stickman.attackType === 'punch') {
        const strikeHand = f === 1 ? pts.rHand : pts.lHand;
        const strikeElbow = f === 1 ? pts.rElbow : pts.lElbow;
        springTo(strikeElbow, px + f * 17, py - 24, 0.45, 0.3);
        springTo(strikeHand, px + f * 32, py - 25, 0.55, 0.35);
      } else {
        const strikeFoot = f === 1 ? pts.rFoot : pts.lFoot;
        const strikeKnee = f === 1 ? pts.rKnee : pts.lKnee;
        springTo(strikeKnee, px + f * 18, py - 2, 0.45, 0.3);
        springTo(strikeFoot, px + f * 32, py - 5, 0.55, 0.35);
      }
    }

    const idlePreSolveX = pts.pelvis.x;

    // 5. Alternating Constraint & Solid Collision Loop
    const floorFriction = isIdleGrounded ? 0.55 : wasGrounded ? 0.996 : 0.78;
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
        floorFriction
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
          lastCollision.leftWallTopY = iterCol.leftWallTopY;
        }
      }
      if (iterCol.touchingRightWall) {
        lastCollision.touchingRightWall = true;
        lastCollision.rightWallX = iterCol.rightWallX;
        if (iterCol.hitRightAppId) {
          lastCollision.hitRightAppId = iterCol.hitRightAppId;
          lastCollision.hitRightEdgeX = iterCol.hitRightEdgeX;
          lastCollision.rightWallTopY = iterCol.rightWallTopY;
        }
      }
    }

    // 6. Post-solver velocity cap: prevent solver/constraint forces from accumulating and slinging character
    const maxPostVx =
      (stickman.dashTimer > 0
        ? DASH_SPEED + 40
        : stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0
          ? 480
          : MAX_RUN_SPEED + 35) * subDt;
    const maxPostVy =
      (stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0 ? 2400 : 1280) * subDt;

    for (const k of allPointKeys) {
      const pt = pts[k];
      const dvx = pt.x - pt.prevX;
      const dvy = pt.y - pt.prevY;
      const cVx = clamp(dvx, -maxPostVx, maxPostVx);
      const cVy = clamp(dvy, -maxPostVy, maxPostVy);
      if (cVx !== dvx) pt.prevX = pt.x - cVx;
      if (cVy !== dvy) pt.prevY = pt.y - cVy;
    }

    const postPelvisVx = pts.pelvis.x - pts.pelvis.prevX;
    const postPelvisVy = pts.pelvis.y - pts.pelvis.prevY;
    const maxRelStep =
      (stickman.interactReach?.active || stickman.attackTimer > 0 ? 360 : 220) * subDt;
    for (const k of allPointKeys) {
      if (k === 'pelvis') continue;
      const pt = pts[k];
      const relX = pt.x - pt.prevX - postPelvisVx;
      const relY = pt.y - pt.prevY - postPelvisVy;
      const cRelX = clamp(relX, -maxRelStep, maxRelStep);
      const cRelY = clamp(relY, -maxRelStep, maxRelStep);
      if (cRelX !== relX) pt.prevX = pt.x - (postPelvisVx + cRelX);
      if (cRelY !== relY) pt.prevY = pt.y - (postPelvisVy + cRelY);
    }

    if (
      isIdleGrounded &&
      stickman.attackTimer <= 0 &&
      !stickman.interactReach?.active &&
      Math.abs((pts.pelvis.x - pts.pelvis.prevX) / subDt) < 16 &&
      Math.abs(pts.pelvis.x - idlePreSolveX) < 0.25
    ) {
      const dxCreep = pts.pelvis.x - idlePreSolveX;
      for (const k of allPointKeys) {
        pts[k].x -= dxCreep;
        pts[k].prevX = pts[k].x;
      }
    }
  }

  // Handle upward launch when a rising Window or Start Menu hits player from below
  if (lastCollision.hitRisingBottom) {
    const launchVy = Math.min(-1450, -Math.sqrt(2 * GRAVITY * Math.max(380, world.height * 0.95)) - 190);
    launchStickmanUpward(stickman, launchVy, subDt, true);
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
    for (const k of allPointKeys) {
      pts[k].prevY = pts[k].y - 260 * subDt;
    }
  }

  // Clamp any accidental upward climb while clinging to a wall (after initial Fancy Pants catch-up jerk)
  if (stickman.wallClingSide !== 0 && stickman.wallClingCatchTimer <= 0 && pts.pelvis.y < preStepPelvisY) {
    const pushDown = preStepPelvisY - pts.pelvis.y;
    for (const k of allPointKeys) {
      pts[k].y += pushDown;
      pts[k].prevY = pts[k].y;
    }
  }

  // Update grounded, coyote, landing squash, window pushing, and Fancy-Pants wall-cling state
  stickman.grounded = lastCollision.grounded && !events.risingLaunched && !events.coopLaunched;
  stickman.pushingSide = 0;

  if (stickman.grounded) {
    stickman.coyoteTimer = 0.11;
    stickman.wallClingSide = 0;
    stickman.wallClingLedge = false;
    stickman.wallClingAppId = null;
    stickman.wallClingCatchTimer = 0;
    stickman.wallClingTimer = 0;
    if (moveDir !== 0 && stickman.wallJumpLockTimer <= 0) {
      stickman.facing = moveDir as 1 | -1;
    }
    if (pelvisVy >= -40) {
      stickman.risingLaunchTimer = 0;
    }
    if (!wasGrounded && pelvisVy > 160) {
      events.landed = true;
      stickman.landingTimer = 0.18;
      stickman.squashX = 1.22;
      stickman.squashY = 0.8;
    }
  } else if (stickman.hurtTimer <= 0) {
    const pelvisFloorClearance = world.height - TASKBAR_HEIGHT - pts.pelvis.y;
    const canStartCling = pelvisFloorClearance > 58 && stickman.wallJumpLockTimer <= 0;
    const blockLeft = stickman.wallRegrabCooldown > 0 && stickman.lastWallClingSide === -1;
    const blockRight = stickman.wallRegrabCooldown > 0 && stickman.lastWallClingSide === 1;

    const beginWallCling = (
      side: -1 | 1,
      edgeX: number,
      appId: AppId | null,
      topY: number
    ) => {
      const isFreshGrab = stickman.wallClingSide !== side;
      stickman.wallClingSide = side;
      stickman.lastWallClingSide = side;
      stickman.wallEdgeX = edgeX;
      stickman.wallClingAppId = appId;
      stickman.wallClingTopY = topY;
      const nearTop =
        appId !== null && topY > 0 && pts.pelvis.y <= topY + 42 && pts.pelvis.y >= topY - 14;
      stickman.wallClingLedge = nearTop;
      stickman.facing = (nearTop ? side : -side) as 1 | -1;

      if (isFreshGrab) {
        stickman.wallClingCatchTimer = 0.11;
        stickman.wallClingTimer = WALL_CLING_MAX_DURATION;
        const catchVy = nearTop ? -125 : -165;
        for (const k of allPointKeys) {
          pts[k].prevY = pts[k].y - catchVy * subDt;
        }
      }
    };

    // Cling starts ONLY when pressing toward the touched barrier; once clinging, stays attached
    // through its timer (even after releasing direction key) until timer ends or player jumps
    if (canStartCling && !blockLeft && lastCollision.touchingLeftWall && moveDir === -1) {
      beginWallCling(
        -1,
        lastCollision.leftWallX,
        lastCollision.hitLeftAppId,
        lastCollision.leftWallTopY
      );
    } else if (canStartCling && !blockRight && lastCollision.touchingRightWall && moveDir === 1) {
      beginWallCling(
        1,
        lastCollision.rightWallX,
        lastCollision.hitRightAppId,
        lastCollision.rightWallTopY
      );
    } else if (
      stickman.wallClingSide !== 0 &&
      stickman.wallClingTimer > 0.001 &&
      pelvisFloorClearance > 48 &&
      hasWallStillBeside(stickman, world, solidRects, stickman.wallClingSide, stickman.wallEdgeX)
    ) {
      if (stickman.wallClingAppId) {
        const clungWin = world.apps.find((a) => a.id === stickman.wallClingAppId);
        if (clungWin && clungWin.status === 'open') {
          stickman.wallEdgeX =
            stickman.wallClingSide === -1
              ? clungWin.currentRect.x + clungWin.currentRect.width
              : clungWin.currentRect.x;
          stickman.wallClingTopY = clungWin.currentRect.y;
        }
      }
      const nearTop =
        stickman.wallClingAppId !== null &&
        stickman.wallClingTopY > 0 &&
        pts.pelvis.y <= stickman.wallClingTopY + 42 &&
        pts.pelvis.y >= stickman.wallClingTopY - 16;
      stickman.wallClingLedge = nearTop;
      stickman.facing = (nearTop ? stickman.wallClingSide : -stickman.wallClingSide) as 1 | -1;
    } else {
      stickman.wallClingSide = 0;
      stickman.wallClingLedge = false;
      stickman.wallClingAppId = null;
      stickman.wallClingCatchTimer = 0;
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
