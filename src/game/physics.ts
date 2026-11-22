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
const MAX_AIR_SPEED = 210;
const GROUND_ACCEL = 2600;
const AIR_ACCEL = 1050;
const JUMP_VY = -760;
const WALL_JUMP_VX = 485;
const WALL_JUMP_VY = -610;
const COOP_BOOST_VY = -1080;
const DASH_SPEED = 425;
const DASH_DURATION = 0.13;
const MAX_CONSTRAINT_CORRECTION = 4.2;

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
    lElbow: makePoint(spawnX - 3.3, chestY + 2.2, 4),
    lHand: makePoint(spawnX - 2.6, pelvisY - 1.5, 4),
    rElbow: makePoint(spawnX + 0.3, chestY + 2.2, 4),
    rHand: makePoint(spawnX + 5.2, pelvisY - 1.8, 4),
    lKnee: makePoint(spawnX - 3, kneeY, 4.5),
    lFoot: makePoint(spawnX - 4.8, footY, 4.5),
    rKnee: makePoint(spawnX + 3.5, kneeY, 4.5),
    rFoot: makePoint(spawnX + 5.2, footY, 4.5),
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
    wallTopY: 0,
    wallClingTimer: 0,
    wallClingHitchTimer: 0,
    wallNearLedge: false,
    wallRegrabCooldown: 0,
    lastWallClingSide: 0,
    wallExhaustedSide: 0,
    wallJumpLockTimer: 0,
    ledgeClimbTimer: 0,
    ledgeClimbDuration: 0.24,
    ledgeClimbSide: 0,
    ledgeClimbStartX: 0,
    ledgeClimbStartY: 0,
    ledgeClimbTargetX: 0,
    ledgeClimbTargetY: 0,
    ledgeClimbTopY: 0,
    interactReach: null,
    swordPickupReach: null,
    pushingSide: 0,
    pushTargetEdgeX: 0,
    dashTimer: 0,
    dashCooldown: 0,
    attackTimer: 0,
    attackCooldown: 0,
    attackType: 'punch',
    attackComboStep: 0,
    attackComboWindow: 0,
    hasSword: false,
    swordSwingTimer: 0,
    swordSwingCooldown: 0,
    swordThrowAiming: false,
    swordThrowAimX: 1,
    swordThrowAimY: 0,
    swordThrowAnimTimer: 0,
    coopBoostCooldown: 0,
    coopBoostFlash: 0,
    launchGraceTimer: 0,
    risingLaunchTimer: 0,
    landingTimer: 0,
    highFallTimer: 0,
    highFallDuration: 1.05,
    fallPeakY: pelvisY,
    cursorGrabbed: false,
    hp: 100,
    maxHp: 100,
    hurtTimer: 0,
    hurtFlash: 0,
    invulnTimer: 0,
    stridePhase: 0,
    idlePhase: 0,
    idleSettleTimer: 0.8,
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
  const minDist = Math.max(Math.abs(len1 - len2) + 0.2, (len1 + len2) * 0.34);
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
  pA.prevX -= px;
  pA.prevY -= py;

  pB.x += px;
  pB.y += py;
  pB.prevX += px;
  pB.prevY += py;
}

function solveConstraints(stickman: Stickman, reverse = false, allowLimbUncross = false): void {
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
    pA.prevX += offX;
    pA.prevY += offY;

    pB.x -= offX;
    pB.y -= offY;
    pB.prevX -= offX;
    pB.prevY -= offY;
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

  const f = stickman.facing;
  if (!allowLimbUncross || (pts.rFoot.x - pts.lFoot.x) * f >= 4.0) {
    enforceMinSeparation(pts.lFoot, pts.rFoot, 6.0, 1.8, 1, 0);
  }
  if (!allowLimbUncross || (pts.rKnee.x - pts.lKnee.x) * f >= 3.0) {
    enforceMinSeparation(pts.lKnee, pts.rKnee, 6.0, 1.8, 1, 0);
  }
  if (!allowLimbUncross || (pts.rHand.x - pts.lHand.x) * f >= 4.0) {
    enforceMinSeparation(pts.lHand, pts.rHand, 6.0, 1.8, 1, 0);
  }
  if (!allowLimbUncross || (pts.rElbow.x - pts.lElbow.x) * f >= 4.0) {
    enforceMinSeparation(pts.lElbow, pts.rElbow, 6.0, 1.8, 1, 0);
  }

  const isBendingForHandReach =
    (stickman.interactReach !== null &&
      stickman.interactReach.active &&
      stickman.interactReach.limb === 'hand' &&
      stickman.interactReach.targetY > pts.pelvis.y - 6) ||
    (stickman.swordPickupReach !== null &&
      stickman.swordPickupReach.active &&
      stickman.swordPickupReach.targetY > pts.pelvis.y - 12);

  // Keep spine cleanly upright unless intentionally bending forward/downward or dangling upside-down from Cursor grab
  const allowInvertedSpine = isBendingForHandReach || stickman.cursorGrabbed;
  if (!allowInvertedSpine && pts.chest.y > pts.pelvis.y - 10) {
    const corr = Math.min((pts.chest.y - (pts.pelvis.y - 10)) * 0.45, 3.0);
    if (stickman.grounded) {
      pts.chest.y -= corr * 1.4;
      pts.chest.prevY -= corr * 1.3;
    } else {
      pts.chest.y -= corr;
      pts.chest.prevY -= corr * 0.9;
      pts.pelvis.y += corr;
      pts.pelvis.prevY += corr * 0.9;
    }
  }
  if (!allowInvertedSpine && pts.head.y > pts.pelvis.y - 24) {
    const corr = Math.min((pts.head.y - (pts.pelvis.y - 24)) * 0.45, 3.0);
    if (stickman.grounded) {
      pts.head.y -= corr * 1.4;
      pts.head.prevY -= corr * 1.3;
    } else {
      pts.head.y -= corr;
      pts.head.prevY -= corr * 0.9;
      pts.pelvis.y += corr;
      pts.pelvis.prevY += corr * 0.9;
    }
  }
}

export interface CollisionInfo {
  grounded: boolean;
  groundSurfaceY: number;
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

  const vx = pt.x - pt.prevX;
  const vy = pt.y - pt.prevY;

  // Apply surface friction when resting cleanly atop the rect even without active penetration
  if (
    pt.x >= rect.x - 1.5 &&
    pt.x <= rect.x + rect.width + 1.5 &&
    pt.y >= minY - 1.2 &&
    pt.y <= minY &&
    vy >= -0.05
  ) {
    pt.prevX = pt.x - vx * friction;
  }

  if (pt.x <= minX || pt.x >= maxX || pt.y <= minY || pt.y >= maxY) {
    return { hitTop: false, hitBottom: false, hitLeft: false, hitRight: false };
  }

  // Voronoi corner circle-vs-rect test prevents circles (especially head) from snagging on square overhangs
  const inCornerX = pt.x < rect.x || pt.x > rect.x + rect.width;
  const inCornerY = pt.y < rect.y || pt.y > rect.y + rect.height;
  if (inCornerX && inCornerY) {
    const cx = pt.x < rect.x ? rect.x : rect.x + rect.width;
    const cy = pt.y < rect.y ? rect.y : rect.y + rect.height;
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist >= r) {
      return { hitTop: false, hitBottom: false, hitLeft: false, hitRight: false };
    }
    if (dist > 0.001) {
      const nx = dx / dist;
      const ny = dy / dist;
      pt.x = cx + nx * r;
      pt.y = cy + ny * r;
      const vn = vx * nx + vy * ny;
      if (vn < 0) {
        pt.prevX += nx * vn;
        pt.prevY += ny * vn;
      }
      if (ny < -0.5) {
        pt.prevX = pt.x - (pt.x - pt.prevX) * friction;
      }
      return {
        hitTop: ny < -0.5,
        hitBottom: ny > 0.5,
        hitLeft: nx < -0.5,
        hitRight: nx > 0.5,
      };
    }
  }

  const penTop = pt.y - minY;
  const penBottom = maxY - pt.y;
  const penLeft = pt.x - minX;
  const penRight = maxX - pt.x;

  const minPen = Math.min(penTop, penBottom, penLeft, penRight);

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
  const reachElbowKey: StickPointKey | null =
    reach && reach.active && reach.limb === 'hand'
      ? reach.side === 'right'
        ? 'rElbow'
        : 'lElbow'
      : null;

  for (const c of stickman.constraints) {
    const pA = pts[c.a];
    const pB = pts[c.b];
    const midX = (pA.x + pB.x) * 0.5;
    const midY = (pA.y + pB.y) * 0.5;
    const r = 3.5;

    for (const rect of solidRects) {
      if (
        reach &&
        reach.appId === rect.appId &&
        (c.b === reachHandKey || c.b === reachElbowKey)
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
    groundSurfaceY: floorY,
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

  // Detect if the stickman is currently standing on top of a window so overlapping windows don't eject them
  const lFootPt = stickman.points.lFoot;
  const rFootPt = stickman.points.rFoot;
  let standingAppId: AppId | null = null;
  for (const rect of solidRects) {
    if (!rect.appId) continue;
    const lOnTop =
      lFootPt.x >= rect.x - 4 &&
      lFootPt.x <= rect.x + rect.width + 4 &&
      lFootPt.y >= rect.y - lFootPt.radius - 6 &&
      lFootPt.y <= rect.y + 8;
    const rOnTop =
      rFootPt.x >= rect.x - 4 &&
      rFootPt.x <= rect.x + rect.width + 4 &&
      rFootPt.y >= rect.y - rFootPt.radius - 6 &&
      rFootPt.y <= rect.y + 8;
    if (lOnTop || rOnTop) {
      standingAppId = rect.appId;
      break;
    }
  }

  const activeSolidRects = standingAppId
    ? solidRects.filter((r) => !r.appId || r.appId === standingAppId)
    : solidRects;

  resolveSegmentMidpointsAgainstRects(stickman, activeSolidRects);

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
      Math.hypot(pt.x - reach.targetX, pt.y - reach.targetY) < 84;

    // 1. Solid desktop windows & rising Start Menu
    for (const rect of solidRects) {
      // When standing on one window, allow visual overlap with other windows without ejecting the character
      if (standingAppId && rect.appId && rect.appId !== standingAppId) {
        const feetLandingOnHigher =
          (key === 'lFoot' || key === 'rFoot') &&
          pt.y <= rect.y + 6 &&
          pt.y - pt.prevY >= -0.2;
        if (!feetLandingOnHigher) {
          continue;
        }
      }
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
        info.groundSurfaceY = Math.min(info.groundSurfaceY, rect.y);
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
      if (pt.y >= effectiveFloorY - r - 0.8) {
        const vx = pt.x - pt.prevX;
        if (pt.y > effectiveFloorY - r) {
          pt.y = effectiveFloorY - r;
          if (pt.y - pt.prevY > 0) pt.prevY = pt.y;
        }
        pt.prevX = pt.x - vx * groundFriction;
      }
      if (key === 'lFoot' || key === 'rFoot' || key === 'pelvis') {
        info.grounded = true;
        info.groundSurfaceY = Math.min(info.groundSurfaceY, floorY);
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
  stickman.wallClingHitchTimer = 0;
  stickman.wallNearLedge = false;
  stickman.ledgeClimbTimer = 0;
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
  stickman.wallClingHitchTimer = 0;
  stickman.wallNearLedge = false;
  stickman.ledgeClimbTimer = 0;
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
    groundSurfaceY: world.height - TASKBAR_HEIGHT,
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

export function triggerCoopBoostJump(stickman: Stickman, dt: number): boolean {
  if (stickman.coopBoostCooldown > 0 || stickman.hurtTimer > 0) {
    return false;
  }
  const subDt = Math.min(dt, 0.05) / SUBSTEPS;
  launchStickmanUpward(stickman, COOP_BOOST_VY, subDt, true);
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
  const bodyBottom = pts.pelvis.y + 10;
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

function getWallTopYBeside(
  solidRects: SolidBarrierRect[],
  side: -1 | 1,
  wallEdgeX: number,
  pelvisY: number
): number {
  let bestTopY = 0;
  for (const rect of solidRects) {
    const edge = side === -1 ? rect.x + rect.width : rect.x;
    if (Math.abs(edge - wallEdgeX) <= 12) {
      if (pelvisY + 24 >= rect.y && pelvisY - 48 <= rect.y + rect.height) {
        if (bestTopY === 0 || rect.y < bestTopY) {
          bestTopY = rect.y;
        }
      }
    }
  }
  return bestTopY;
}

function detachFromWall(stickman: Stickman, cooldown: number, exhausted = false): void {
  if (stickman.wallClingSide === 0) return;
  const away = -stickman.wallClingSide;
  stickman.lastWallClingSide = stickman.wallClingSide;
  if (exhausted) {
    stickman.wallExhaustedSide = stickman.wallClingSide;
  }
  stickman.wallRegrabCooldown = cooldown;
  stickman.wallClingSide = 0;
  stickman.wallClingTimer = 0;
  stickman.wallClingHitchTimer = 0;
  stickman.wallNearLedge = false;
  stickman.wallTopY = 0;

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
  if (stickman.dashTimer > 0) stickman.dashTimer = Math.max(0, stickman.dashTimer - clampedDt);
  if (stickman.dashCooldown > 0) stickman.dashCooldown = Math.max(0, stickman.dashCooldown - clampedDt);
  if (stickman.attackTimer > 0) stickman.attackTimer = Math.max(0, stickman.attackTimer - clampedDt);
  if (stickman.attackCooldown > 0) stickman.attackCooldown = Math.max(0, stickman.attackCooldown - clampedDt);
  if (stickman.attackComboWindow > 0) stickman.attackComboWindow = Math.max(0, stickman.attackComboWindow - clampedDt);
  if (stickman.swordSwingTimer > 0) stickman.swordSwingTimer = Math.max(0, stickman.swordSwingTimer - clampedDt);
  if (stickman.swordSwingCooldown > 0) stickman.swordSwingCooldown = Math.max(0, stickman.swordSwingCooldown - clampedDt);
  if (stickman.swordThrowAnimTimer > 0) stickman.swordThrowAnimTimer = Math.max(0, stickman.swordThrowAnimTimer - clampedDt);
  if (stickman.coopBoostCooldown > 0) stickman.coopBoostCooldown = Math.max(0, stickman.coopBoostCooldown - clampedDt);
  if (stickman.coopBoostFlash > 0) stickman.coopBoostFlash = Math.max(0, stickman.coopBoostFlash - clampedDt * 3);
  if (stickman.launchGraceTimer > 0) stickman.launchGraceTimer = Math.max(0, stickman.launchGraceTimer - clampedDt);
  if (stickman.risingLaunchTimer > 0) stickman.risingLaunchTimer = Math.max(0, stickman.risingLaunchTimer - clampedDt);
  if (stickman.landingTimer > 0) stickman.landingTimer = Math.max(0, stickman.landingTimer - clampedDt);
  if (stickman.highFallTimer > 0) stickman.highFallTimer = Math.max(0, stickman.highFallTimer - clampedDt);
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

  if (stickman.swordPickupReach && stickman.swordPickupReach.active) {
    stickman.swordPickupReach.elapsed += clampedDt;
    const distFromSword = Math.hypot(
      stickman.points.pelvis.x - stickman.swordPickupReach.targetX,
      stickman.points.pelvis.y - stickman.swordPickupReach.targetY
    );
    if (
      stickman.swordPickupReach.elapsed >= stickman.swordPickupReach.duration ||
      stickman.hurtTimer > 0 ||
      stickman.cursorGrabbed ||
      distFromSword > 120
    ) {
      stickman.swordPickupReach = null;
    }
  }

  stickman.idlePhase += clampedDt;
  const squashRate =
    stickman.grounded && stickman.landingTimer <= 0 && stickman.hurtTimer <= 0 ? 18 : 14;
  stickman.squashX += (1 - stickman.squashX) * Math.min(1, clampedDt * squashRate);
  stickman.squashY += (1 - stickman.squashY) * Math.min(1, clampedDt * squashRate);
  if (stickman.grounded && stickman.landingTimer <= 0 && Math.abs(1 - stickman.squashX) < 0.004) {
    stickman.squashX = 1;
    stickman.squashY = 1;
  }

  if (stickman.highFallTimer > 0) {
    const highFallElapsedRatio = 1 - stickman.highFallTimer / Math.max(0.01, stickman.highFallDuration);
    const wantsCancel =
      input.jumpPressed ||
      input.left ||
      input.right ||
      input.attackPressed ||
      input.dashPressed;
    if ((highFallElapsedRatio > 0.45 && wantsCancel) || !stickman.grounded || stickman.cursorGrabbed || stickman.hurtTimer > 0) {
      stickman.highFallTimer = 0;
    }
  }

  if (
    stickman.grounded ||
    stickman.wallClingSide !== 0 ||
    stickman.ledgeClimbTimer > 0 ||
    stickman.cursorGrabbed
  ) {
    stickman.fallPeakY = stickman.points.pelvis.y;
  } else {
    stickman.fallPeakY = Math.min(stickman.fallPeakY, stickman.points.pelvis.y);
  }

  const canAct = stickman.hurtTimer <= 0 && !stickman.cursorGrabbed && stickman.highFallTimer <= 0;

  // Handle smooth ledge climb / mantle onto barrier top surface
  if (stickman.ledgeClimbTimer > 0) {
    if (stickman.hurtTimer > 0 || stickman.cursorGrabbed) {
      stickman.ledgeClimbTimer = 0;
    } else {
      stickman.ledgeClimbTimer = Math.max(0, stickman.ledgeClimbTimer - clampedDt);
      const ptsClimb = stickman.points;
      const side = (stickman.ledgeClimbSide || stickman.facing) as -1 | 1;
      const t = 1 - clamp(stickman.ledgeClimbTimer / Math.max(0.01, stickman.ledgeClimbDuration), 0, 1);
      // Smooth ease-in-out curve: rise first, then pull forward onto top surface
      const riseT = clamp(t / 0.62, 0, 1);
      const easeRise = riseT * riseT * (3 - 2 * riseT);
      const forwardT = clamp((t - 0.25) / 0.75, 0, 1);
      const easeForward = forwardT * forwardT * (3 - 2 * forwardT);

      const targetPx =
        stickman.ledgeClimbStartX + (stickman.ledgeClimbTargetX - stickman.ledgeClimbStartX) * easeForward;
      const targetPy =
        stickman.ledgeClimbStartY + (stickman.ledgeClimbTargetY - stickman.ledgeClimbStartY) * easeRise;

      stickman.facing = side;
      ptsClimb.pelvis.x = targetPx;
      ptsClimb.pelvis.y = targetPy;
      ptsClimb.pelvis.prevX = targetPx;
      ptsClimb.pelvis.prevY = targetPy;

      const lean = side * (0.34 * (1 - t * 0.75));
      const chestX = targetPx + Math.sin(lean) * 15;
      const chestY = targetPy - Math.cos(lean) * 15;
      const neckX = chestX + Math.sin(lean * 1.05) * 13;
      const neckY = chestY - Math.cos(lean * 1.05) * 13;
      const headX = neckX + Math.sin(lean * 1.08) * 10.5;
      const headY = neckY - Math.cos(lean * 1.08) * 10.5;

      ptsClimb.chest.x = chestX;
      ptsClimb.chest.y = chestY;
      ptsClimb.neck.x = neckX;
      ptsClimb.neck.y = neckY;
      ptsClimb.head.x = headX;
      ptsClimb.head.y = headY;

      // Hands push off the top ledge surface then relax
      const edgeHandX = stickman.wallEdgeX + side * 6;
      const edgeHandY = stickman.ledgeClimbTopY - 4;
      const handRelax = clamp((t - 0.65) / 0.35, 0, 1);
      const lHandTargetX = edgeHandX * (1 - handRelax) + (targetPx - side * 5) * handRelax;
      const lHandTargetY = edgeHandY * (1 - handRelax) + (targetPy - 1) * handRelax;
      const rHandTargetX = (edgeHandX + side * 4) * (1 - handRelax) + (targetPx + side * 6) * handRelax;
      const rHandTargetY = edgeHandY * (1 - handRelax) + (targetPy - 1) * handRelax;
      const lArm = computeTwoBoneJoint(neckX, neckY, lHandTargetX, lHandTargetY, 13.5, 13.5, -side, 0.3);
      const rArm = computeTwoBoneJoint(neckX, neckY, rHandTargetX, rHandTargetY, 13.5, 13.5, -side, 0.3);
      ptsClimb.lElbow.x = lArm.x;
      ptsClimb.lElbow.y = lArm.y;
      ptsClimb.lHand.x = lArm.endX;
      ptsClimb.lHand.y = lArm.endY;
      ptsClimb.rElbow.x = rArm.x;
      ptsClimb.rElbow.y = rArm.y;
      ptsClimb.rHand.x = rArm.endX;
      ptsClimb.rHand.y = rArm.endY;

      // Legs tuck up over the ledge and plant cleanly onto the top surface
      const standFootY = stickman.ledgeClimbTopY - 4.5;
      const lFootX = targetPx - side * 5;
      const rFootX = targetPx + side * 5;
      const lFootY = Math.min(standFootY, targetPy + 35.5 - Math.sin(t * Math.PI) * 10);
      const rFootY = Math.min(standFootY, targetPy + 35.5 - Math.sin(clamp(t * 1.15, 0, 1) * Math.PI) * 13);
      const lLeg = computeTwoBoneJoint(targetPx, targetPy, lFootX, lFootY, 18, 18, side, -0.2);
      const rLeg = computeTwoBoneJoint(targetPx, targetPy, rFootX, rFootY, 18, 18, side, -0.2);
      ptsClimb.lKnee.x = lLeg.x;
      ptsClimb.lKnee.y = lLeg.y;
      ptsClimb.lFoot.x = lLeg.endX;
      ptsClimb.lFoot.y = lLeg.endY;
      ptsClimb.rKnee.x = rLeg.x;
      ptsClimb.rKnee.y = rLeg.y;
      ptsClimb.rFoot.x = rLeg.endX;
      ptsClimb.rFoot.y = rLeg.endY;

      for (const k of Object.keys(ptsClimb) as StickPointKey[]) {
        ptsClimb[k].prevX = ptsClimb[k].x;
        ptsClimb[k].prevY = ptsClimb[k].y;
      }

      if (stickman.ledgeClimbTimer <= 0.001) {
        stickman.ledgeClimbTimer = 0;
        stickman.grounded = true;
        stickman.coyoteTimer = 0.11;
        stickman.wallClingSide = 0;
        stickman.wallClingTimer = 0;
        stickman.wallClingHitchTimer = 0;
        stickman.wallNearLedge = false;
        stickman.pose = 'idle';
      } else {
        stickman.grounded = false;
        stickman.pose = 'wallCling';
      }
      return events;
    }
  }

  // Enforce timed wall-cling expiration (hitch runs first before cling timer starts counting down)
  if (stickman.wallClingSide !== 0) {
    if (stickman.wallClingHitchTimer > 0) {
      stickman.wallClingHitchTimer = Math.max(0, stickman.wallClingHitchTimer - clampedDt);
    } else {
      stickman.wallClingTimer = Math.max(0, stickman.wallClingTimer - clampedDt);
      if (stickman.wallClingTimer <= 0.001) {
        detachFromWall(stickman, 0.45, true);
      }
    }
  }

  if (input.jumpPressed && canAct && !stickman.swordThrowAiming) {
    stickman.jumpBufferTimer = 0.12;
  }

  const moveDir =
    canAct && !stickman.swordThrowAiming ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;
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
    if (triggerCoopBoostJump(stickman, clampedDt)) {
      events.coopLaunched = true;
    }
  }

  // Unified Attack/Dash button: sword swings stay completely grounded/stable without unwanted lunge;
  // unarmed ground attacks use varied hand strikes (no ground kick) with light forward lunge only on ground.
  const attackDashPressed = input.attackPressed || input.dashPressed;
  if (canAct && attackDashPressed) {
    const dashDir = moveDir !== 0 ? (moveDir as 1 | -1) : stickman.facing;
    if (stickman.hasSword && stickman.swordSwingCooldown <= 0) {
      const nextStep = stickman.attackComboWindow > 0 ? (stickman.attackComboStep + 1) % 3 : 0;
      stickman.attackComboStep = nextStep;
      stickman.attackComboWindow = 0.72;
      stickman.facing = dashDir;
      stickman.swordSwingTimer = 0.28;
      stickman.swordSwingCooldown = 0.30;
      stickman.swordThrowAiming = false;
      events.attacked = true;
    } else if (!stickman.hasSword && stickman.attackCooldown <= 0) {
      const nextStep = stickman.attackComboWindow > 0 ? (stickman.attackComboStep + 1) % 3 : 0;
      stickman.attackComboStep = nextStep;
      stickman.attackComboWindow = 0.72;
      stickman.facing = dashDir;
      stickman.attackTimer = 0.26;
      stickman.attackCooldown = 0.28;
      stickman.attackType = !stickman.grounded
        ? 'kick'
        : nextStep === 1
          ? 'uppercut'
          : 'punch';
      events.attacked = true;
      if (stickman.grounded && stickman.dashCooldown <= 0 && stickman.pushingSide === 0) {
        stickman.dashTimer = DASH_DURATION;
        stickman.dashCooldown = 0.30;
        stickman.wallClingSide = 0;
        stickman.wallClingTimer = 0;
        stickman.wallClingHitchTimer = 0;
        stickman.wallNearLedge = false;
        events.dashed = true;
        const keys = Object.keys(stickman.points) as StickPointKey[];
        for (const k of keys) {
          const pt = stickman.points[k];
          pt.prevX = pt.x - dashDir * DASH_SPEED * subDt;
        }
      }
    }
  }

  const pts = stickman.points;
  const pelvis = pts.pelvis;
  const wasGrounded = stickman.grounded;

  let pelvisVx = (pelvis.x - pelvis.prevX) / subDt;
  let pelvisVy = (pelvis.y - pelvis.prevY) / subDt;

  const isRestingAtStop =
    stickman.grounded &&
    stickman.highFallTimer <= 0 &&
    stickman.hurtTimer <= 0 &&
    !stickman.cursorGrabbed &&
    stickman.wallClingSide === 0 &&
    stickman.ledgeClimbTimer <= 0 &&
    stickman.dashTimer <= 0 &&
    stickman.attackTimer <= 0 &&
    stickman.swordSwingTimer <= 0 &&
    !stickman.swordThrowAiming &&
    stickman.swordThrowAnimTimer <= 0 &&
    !stickman.interactReach?.active &&
    !stickman.swordPickupReach?.active &&
    stickman.pushingSide === 0 &&
    stickman.wallJumpLockTimer <= 0 &&
    moveDir === 0 &&
    Math.abs(pelvisVx) <= 22;

  if (isRestingAtStop) {
    stickman.idleSettleTimer = Math.min(2.0, stickman.idleSettleTimer + clampedDt);
  } else {
    stickman.idleSettleTimer = 0;
  }
  const idleAdjustBlend = clamp((stickman.idleSettleTimer - 0.5) / 0.25, 0, 1);

  // Handle direct Jump or controlled Fancy-Pants Wall Jump between barriers
  if (stickman.jumpBufferTimer > 0 && canAct) {
    if (stickman.coyoteTimer > 0 && pelvisVy >= -140) {
      launchStickmanUpward(stickman, JUMP_VY, subDt, false);
      if (moveDir !== 0) {
        stickman.facing = moveDir as 1 | -1;
      }
      if (stickman.interactReach && stickman.interactReach.limb === 'foot') {
        stickman.interactReach = null;
      }
      stickman.jumpBufferTimer = 0;
      events.jumped = true;
    } else if (stickman.wallClingSide !== 0) {
      const side = stickman.wallClingSide as -1 | 1;
      if (stickman.wallNearLedge && stickman.wallTopY > SCREEN_MARGIN + 20 && moveDir === side) {
        // Jump + move toward barrier while near top surface: climb smoothly onto the top surface
        stickman.ledgeClimbTimer = 0.58;
        stickman.ledgeClimbDuration = 0.58;
        stickman.ledgeClimbSide = side;
        stickman.ledgeClimbStartX = pts.pelvis.x;
        stickman.ledgeClimbStartY = pts.pelvis.y;
        stickman.ledgeClimbTargetX = stickman.wallEdgeX + side * 16;
        stickman.ledgeClimbTargetY = stickman.wallTopY - 40.5;
        stickman.ledgeClimbTopY = stickman.wallTopY;
        stickman.wallClingSide = 0;
        stickman.wallClingTimer = 0;
        stickman.wallClingHitchTimer = 0;
        stickman.wallNearLedge = false;
        stickman.wallExhaustedSide = 0;
        stickman.jumpBufferTimer = 0;
      } else {
        const jumpAway = -side as -1 | 1;
        const wallJumpVx = jumpAway * WALL_JUMP_VX;

        const keys = Object.keys(pts) as StickPointKey[];
        for (const k of keys) {
          pts[k].x += jumpAway * 2.5;
          pts[k].prevX = pts[k].x - wallJumpVx * subDt;
          pts[k].prevY = pts[k].y - WALL_JUMP_VY * subDt;
        }
        stickman.facing = jumpAway;
        stickman.lastWallClingSide = side;
        stickman.wallExhaustedSide = 0;
        stickman.wallRegrabCooldown = WALL_REGRAB_COOLDOWN;
        stickman.wallClingSide = 0;
        stickman.wallClingTimer = 0;
        stickman.wallClingHitchTimer = 0;
        stickman.wallNearLedge = false;
        stickman.wallJumpLockTimer = 0.28;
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
    pelvisVy < -260 &&
    stickman.dashTimer <= 0 &&
    stickman.launchGraceTimer <= 0 &&
    !events.coopLaunched
  ) {
    const keys = Object.keys(pts) as StickPointKey[];
    for (const k of keys) {
      const vy = pts[k].y - pts[k].prevY;
      if (vy < 0) {
        pts[k].prevY = pts[k].y - vy * 0.87;
      }
    }
  }

  let lastCollision: CollisionInfo = {
    grounded: false,
    groundSurfaceY: world.height - TASKBAR_HEIGHT,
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
      const targetVx = moveDir * (stickman.grounded ? MAX_RUN_SPEED : MAX_AIR_SPEED);
      const accel = stickman.grounded ? GROUND_ACCEL : AIR_ACCEL;
      const canSteer =
        moveDir !== 0 &&
        (stickman.wallJumpLockTimer <= 0 || moveDir === -stickman.lastWallClingSide);

      let nextVx = pelvisVx;
      if (canSteer) {
        if (
          stickman.wallJumpLockTimer > 0 &&
          Math.sign(pelvisVx) === moveDir &&
          Math.abs(pelvisVx) > Math.abs(targetVx)
        ) {
          nextVx = pelvisVx;
        } else {
          const diff = targetVx - pelvisVx;
          const step = Math.sign(diff) * Math.min(Math.abs(diff), accel * subDt);
          nextVx = pelvisVx + step;
        }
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
    const clingRatio = isWallCling ? clamp(stickman.wallClingTimer / WALL_CLING_MAX_DURATION, 0, 1) : 1;
    const rawRelease = isWallCling ? clamp((0.55 - clingRatio) / 0.55, 0, 1) : 0;
    const clingRelease = rawRelease * rawRelease * (3 - 2 * rawRelease);

    const isIdleGrounded =
      stickman.grounded && pelvisVy >= -50 && moveDir === 0 && stickman.dashTimer <= 0 && stickman.hurtTimer <= 0;
    const gravityScale =
      stickman.cursorGrabbed
        ? 0.04
        : stickman.dashTimer > 0
          ? 0.05
          : pelvisVy < -50
            ? 1.0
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
          : stickman.grounded
            ? MAX_RUN_SPEED + 60
            : stickman.wallJumpLockTimer > 0
              ? WALL_JUMP_VX + 35
              : MAX_AIR_SPEED + 35) * subDt;
    const allowSuperUp =
      stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0 || stickman.cursorGrabbed;
    const maxUpVy = (allowSuperUp ? 2200 : Math.abs(JUMP_VY)) * subDt;
    const maxDownVy = 760 * subDt;

    for (const key of allPointKeys) {
      const pt = pts[key];
      let vx = (pt.x - pt.prevX) * (dampIdle ? 0.52 : isWallCling ? 0.2 : 0.985);
      // No artificial slow-motion vertical air drag when falling
      let vy = (pt.y - pt.prevY) * (dampIdle ? 0.92 : 0.9995);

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
        if (stickman.wallClingHitchTimer > 0) {
          vy = clamp(vy, -240 * subDt, 35 * subDt);
        } else if (stickman.wallNearLedge) {
          vy = clamp(vy, 0, (6 + clingRelease * 80) * subDt);
        } else {
          vy = clamp(vy, 0, (18 + clingRelease * 125) * subDt);
        }
      }

      vx = clamp(vx, -maxPreVx, maxPreVx);
      vy = clamp(vy, -maxUpVy, maxDownVy);

      pt.prevX = pt.x;
      pt.prevY = pt.y;
      pt.x += vx;
      pt.y += vy + GRAVITY * gravityScale * subDt * subDt;
    }

    // 3. Advance stride phase smoothly and continuously by horizontal speed traveled
    const stepVx = (pts.pelvis.x - pts.pelvis.prevX) / subDt;
    if ((stickman.grounded || stickman.coyoteTimer > 0.05) && Math.abs(stepVx) > 25 && stickman.pushingSide === 0) {
      const clampedRunSpeed = Math.min(Math.abs(stepVx), MAX_RUN_SPEED);
      stickman.stridePhase += clampedRunSpeed * subDt * 0.068;
      if (stickman.stridePhase > Math.PI * 200) {
        stickman.stridePhase -= Math.PI * 200;
      }
    }

    const standSurfaceY =
      stickman.groundY > 0 ? stickman.groundY : world.height - TASKBAR_HEIGHT;
    const isBendingForReach =
      (stickman.interactReach !== null &&
        stickman.interactReach.active &&
        stickman.interactReach.limb === 'hand' &&
        stickman.interactReach.targetY > pts.pelvis.y - 6) ||
      (stickman.swordPickupReach !== null && stickman.swordPickupReach.active);

    const isHighFallRecovering =
      stickman.highFallTimer > 0 &&
      stickman.grounded &&
      stickman.hurtTimer <= 0 &&
      !stickman.cursorGrabbed;

    // 4. Expressive Alan Becker / Fancy Pants posture springs
    const f = stickman.facing;
    // Ensure grounded stickman stands upright on feet (never sagged onto knees or floating)
    if (
      stickman.grounded &&
      stickman.hurtTimer <= 0 &&
      !stickman.cursorGrabbed &&
      !isBendingForReach &&
      !isWallCling &&
      !isHighFallRecovering &&
      pelvisVy >= -40
    ) {
      const crouchDip =
        stickman.landingTimer > 0
          ? Math.sin(clamp(stickman.landingTimer / 0.35, 0, 1) * Math.PI) * 5.0
          : 0;
      const desiredPelvisY = standSurfaceY - (40.0 - crouchDip);
      if (pts.pelvis.y > desiredPelvisY + 0.15) {
        springTo(pts.pelvis, pts.pelvis.x, desiredPelvisY, 0.45);
      } else if (
        isIdleGrounded &&
        stickman.attackTimer <= 0 &&
        stickman.swordSwingTimer <= 0 &&
        pts.pelvis.y < desiredPelvisY - 0.15
      ) {
        springTo(pts.pelvis, pts.pelvis.x, desiredPelvisY, 0.25);
      }
    }

    const px = pts.pelvis.x;
    const py = pts.pelvis.y;
    const speedRatio = clamp(Math.abs(stepVx) / MAX_RUN_SPEED, 0, 1);
    const breath = isIdleGrounded ? Math.sin(stickman.idlePhase * 2.4) * 1.0 : 0;

    const isPushing = stickman.pushingSide !== 0 && stickman.grounded && stickman.hurtTimer <= 0;

    if (stickman.cursorGrabbed) {
      // Grabbed by the foot by the Cursor: let gravity swing the body smoothly into an upside-down hang (no instant flip)
      const sway = Math.sin(stickman.idlePhase * 4.6) * 3.2;
      const isStillAbove = pts.head.y < py + 12;
      const swingSide = isStillAbove ? f * 10 : sway;
      springTo(pts.chest, px + swingSide * 0.45, py + 15, 0.022);
      springTo(pts.neck, px + swingSide * 0.75, py + 28, 0.022);
      springTo(pts.head, px + swingSide, py + 38.5, 0.024);
      springTo(pts.lElbow, pts.neck.x - 9 + sway * 0.4, pts.neck.y + 11, 0.02);
      springTo(pts.rElbow, pts.neck.x + 9 + sway * 0.4, pts.neck.y + 11, 0.02);
      springTo(pts.lHand, pts.neck.x - 12 + sway * 0.7, pts.neck.y + 23, 0.02);
      springTo(pts.rHand, pts.neck.x + 12 + sway * 0.7, pts.neck.y + 23, 0.02);
    } else if (isWallCling) {
      // Fancy Pants wall-cling (used everywhere along the barrier, including near the top surface):
      // back hand holds the wall behind back, body leans outward, grip loosens as clingTimer winds down.
      const side = stickman.wallClingSide as -1 | 1;
      const out = -side;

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

      const hitchRatio = clamp(stickman.wallClingHitchTimer / 0.14, 0, 1);

      const backHandSurfaceX =
        stickman.wallEdgeX > 0
          ? stickman.wallEdgeX - side * (backHand.radius + 0.8 + clingRelease * 2.2)
          : curPx + side * (12 - clingRelease * 3);
      // During initial upward hitch, gripping hand reaches high and pulls down as body rises
      const backHandSurfaceY = py - 28 - hitchRatio * 10 + clingRelease * 16;
      const gripStrength = 0.48 * (1 - clingRelease * 0.68);
      springTo(backElbow, curPx + side * (2 - clingRelease * 3), py - 24 - hitchRatio * 5 + clingRelease * 7, 0.3);
      springTo(backHand, backHandSurfaceX, backHandSurfaceY, gripStrength);

      // Free front arm swings upward during hitch momentum, then balances outward
      springTo(frontElbow, curPx + out * 14, py - 18 - hitchRatio * 10 + clingRelease * 5, 0.26);
      springTo(frontHand, curPx + out * (22 - hitchRatio * 4), py - 10 - hitchRatio * 18 + clingRelease * 9, 0.26);

      // Fancy Pants asymmetric wall-slide legs (front knee drives up visibly during upward hitch)
      const backKnee = side === 1 ? pts.rKnee : pts.lKnee;
      const backFoot = side === 1 ? pts.rFoot : pts.lFoot;
      const frontKnee = side === 1 ? pts.lKnee : pts.rKnee;
      const frontFoot = side === 1 ? pts.lFoot : pts.rFoot;

      springTo(backKnee, curPx + side * 6, py + 16 + hitchRatio * 2, 0.22);
      springTo(backFoot, curPx + side * (2 - clingRelease * 3), py + 33.5 + hitchRatio * 2, 0.22);
      springTo(frontKnee, curPx + out * (14 + hitchRatio * 3), py + 11 - hitchRatio * 9, 0.24);
      springTo(frontFoot, curPx + out * 5, py + 27 - hitchRatio * 10, 0.24);
    } else {
      const blockedAtScreenEdge =
        stickman.grounded &&
        moveDir !== 0 &&
        Math.abs(stepVx) < 45 &&
        ((moveDir === -1 && pts.pelvis.x <= SCREEN_MARGIN + 28) ||
          (moveDir === 1 && pts.pelvis.x >= world.width - SCREEN_MARGIN - 28));
      const isRunningPose =
        (stickman.grounded || stickman.coyoteTimer > 0.05) &&
        stickman.dashTimer <= 0 &&
        !isPushing &&
        !blockedAtScreenEdge &&
        (Math.abs(stepVx) > 20 || moveDir !== 0);
      const isLandingShock = false;
      const landDip = 0;

      const runFlight = isRunningPose
        ? Math.abs(Math.sin(stickman.stridePhase)) * 3.0 * speedRatio
        : 0;

      const isSwingingSword = stickman.swordSwingTimer > 0 && stickman.hurtTimer <= 0;
      const isUnarmedAttacking = stickman.attackTimer > 0 && stickman.hurtTimer <= 0;
      const isAimingThrow = stickman.swordThrowAiming && stickman.hasSword && stickman.hurtTimer <= 0;
      const isThrowFollowThrough = stickman.swordThrowAnimTimer > 0 && stickman.hurtTimer <= 0;

      // Alan Becker dynamic torso angle across combat, dash, sprint, and landing (0 when idle for zero drift)
      let spineAngle = 0;
      let torsoDropY = 0;

      if (isSwingingSword) {
        const sp = 1 - clamp(stickman.swordSwingTimer / 0.28, 0, 1);
        if (sp < 0.24) {
          const w = sp / 0.24;
          spineAngle = -f * 0.14 * w;
          torsoDropY = 2.5 * w;
        } else if (sp < 0.68) {
          const s = (sp - 0.24) / 0.44;
          const ease = 1 - Math.pow(1 - s, 2.2);
          spineAngle = f * (-0.14 + 0.58 * ease);
          torsoDropY = 3.5 * ease;
        } else {
          const r = (sp - 0.68) / 0.32;
          spineAngle = f * (0.44 * (1 - r * 0.7));
          torsoDropY = 3.5 * (1 - r);
        }
      } else if (isUnarmedAttacking) {
        const ap = 1 - clamp(stickman.attackTimer / 0.26, 0, 1);
        if (stickman.attackType === 'punch') {
          if (ap < 0.22) {
            const w = ap / 0.22;
            spineAngle = -f * 0.1 * w;
            torsoDropY = 2.0 * w;
          } else if (ap < 0.66) {
            const s = (ap - 0.22) / 0.44;
            const ease = 1 - Math.pow(1 - s, 2.2);
            spineAngle = f * (-0.1 + 0.52 * ease);
            torsoDropY = 2.5 * ease;
          } else {
            const r = (ap - 0.66) / 0.34;
            spineAngle = f * (0.42 * (1 - r * 0.7));
            torsoDropY = 2.5 * (1 - r);
          }
        } else {
          // Aerial flying kick leans torso gracefully back as leg extends forward
          const kickEase = Math.sin(clamp(ap / 0.85, 0, 1) * Math.PI);
          spineAngle = -f * 0.3 * kickEase;
        }
      } else if (isAimingThrow) {
        spineAngle = -f * 0.18;
        torsoDropY = 2.0;
      } else if (isThrowFollowThrough) {
        const tp = clamp(stickman.swordThrowAnimTimer / 0.18, 0, 1);
        spineAngle = f * 0.34 * tp;
      } else if (stickman.dashTimer > 0) {
        spineAngle = f * 0.52;
      } else if (isPushing) {
        spineAngle = stickman.pushingSide * 0.32;
      } else if (isRunningPose) {
        // Authentic Alan Becker athletic forward sprint lean
        spineAngle = f * (0.13 + speedRatio * 0.14);
      }

      const sinT = Math.sin(spineAngle);
      const cosT = Math.cos(spineAngle);

      const isCleanIdlePose =
        stickman.grounded &&
        stickman.hurtTimer <= 0 &&
        !stickman.cursorGrabbed &&
        !isWallCling &&
        !isRunningPose &&
        !isPushing &&
        !isSwingingSword &&
        !isUnarmedAttacking &&
        !isAimingThrow &&
        !isThrowFollowThrough &&
        stickman.dashTimer <= 0 &&
        !stickman.interactReach?.active &&
        !stickman.swordPickupReach?.active &&
        stickman.wallJumpLockTimer <= 0 &&
        moveDir === 0 &&
        Math.abs(stepVx) <= 20;

      if (isHighFallRecovering) {
        // 4-phase high-fall landing animation:
        // 0..0.16 drop flat on ground -> 0.16..0.40 lie flat -> 0.40..0.72 push up onto hands/knees -> 0.72..1.0 stand up smoothly
        const u = clamp(1 - stickman.highFallTimer / Math.max(0.01, stickman.highFallDuration), 0, 1);
        const smooth = (t: number) => {
          const c = clamp(t, 0, 1);
          return c * c * (3 - 2 * c);
        };

        let pelvisH = 6.5;
        let tilt = 1.48;
        if (u < 0.16) {
          const k = smooth(u / 0.16);
          pelvisH = 22 + (6.5 - 22) * k;
          tilt = 0.45 + (1.48 - 0.45) * k;
        } else if (u < 0.40) {
          pelvisH = 6.5;
          tilt = 1.48;
        } else if (u < 0.72) {
          const k = smooth((u - 0.40) / 0.32);
          pelvisH = 6.5 + (22.5 - 6.5) * k;
          tilt = 1.48 + (0.52 - 1.48) * k;
        } else {
          const k = smooth((u - 0.72) / 0.28);
          pelvisH = 22.5 + (40.0 - 22.5) * k;
          tilt = 0.52 * (1 - k);
        }

        const targetPy = standSurfaceY - pelvisH;
        springTo(pts.pelvis, px, targetPy, 0.42);
        const curPy = pts.pelvis.y;
        const tAng = f * tilt;

        const chestX = px + Math.sin(tAng) * 15;
        const chestY = Math.min(standSurfaceY - 6.0, curPy - Math.cos(tAng) * 15);
        const neckX = chestX + Math.sin(tAng * 1.02) * 13;
        const neckY = Math.min(standSurfaceY - 7.5, chestY - Math.cos(tAng * 1.02) * 13);
        const headX = neckX + Math.sin(tAng * 0.96) * 10.5;
        const headY = Math.min(standSurfaceY - 10.5, neckY - Math.cos(tAng * 0.96) * 10.5);

        springTo(pts.chest, chestX, chestY, 0.40);
        springTo(pts.neck, neckX, neckY, 0.40);
        springTo(pts.head, headX, headY, 0.40);

        const pushUpK = u < 0.40 ? 0 : u < 0.72 ? smooth((u - 0.40) / 0.32) : 1;
        const standK = u < 0.72 ? 0 : smooth((u - 0.72) / 0.28);

        // Legs: stretched behind when lying flat -> tuck forward one foot -> stand upright
        const footY = standSurfaceY - 4.5;
        const lFootX =
          u < 0.40
            ? px - f * 31
            : u < 0.72
              ? px + f * (-31 + 19 * pushUpK)
              : px + f * (-12 + 7.2 * standK);
        const rFootX =
          u < 0.40
            ? px - f * 26
            : u < 0.72
              ? px + f * (-26 + 32 * pushUpK)
              : px + f * (6 - 0.8 * standK);

        if (u < 0.68) {
          const lKneeX = px + f * (-15 + 11 * pushUpK);
          const lKneeY = standSurfaceY - 5.5 - 6.5 * pushUpK;
          const rKneeX = px + f * (-12 + 18 * pushUpK);
          const rKneeY = standSurfaceY - 5.5 - 12.5 * pushUpK;
          springTo(pts.lKnee, lKneeX, lKneeY, 0.32);
          springTo(pts.rKnee, rKneeX, rKneeY, 0.32);
          springTo(pts.lFoot, lFootX, footY, 0.34);
          springTo(pts.rFoot, rFootX, footY, 0.34);
        } else {
          const lLeg = computeTwoBoneJoint(px, curPy, lFootX, footY, 18, 18, f, 0);
          const rLeg = computeTwoBoneJoint(px, curPy, rFootX, footY, 18, 18, f, 0);
          springTo(pts.lKnee, Math.min(lLeg.x, lLeg.x), Math.min(lLeg.y, standSurfaceY - 12), 0.34);
          springTo(pts.rKnee, rLeg.x, Math.min(rLeg.y, standSurfaceY - 12), 0.34);
          springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.36);
          springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.36);
        }

        // Arms: sprawled forward on ground -> plant hands under shoulders to push up -> hang naturally at sides
        if (u < 0.40) {
          springTo(pts.lElbow, neckX + f * 4, standSurfaceY - 6.5, 0.32);
          springTo(pts.rElbow, neckX + f * 9, standSurfaceY - 6.5, 0.32);
          springTo(pts.lHand, neckX + f * 12, standSurfaceY - 4.5, 0.34);
          springTo(pts.rHand, neckX + f * 18, standSurfaceY - 4.5, 0.34);
        } else if (u < 0.72) {
          const plantL = px + f * (30 - 20 * pushUpK);
          const plantR = px + f * (34 - 18 * pushUpK);
          const lArm = computeTwoBoneJoint(neckX, neckY, plantL, standSurfaceY - 4.5, 13.5, 13.5, -f, -0.35);
          const rArm = computeTwoBoneJoint(neckX, neckY, plantR, standSurfaceY - 4.5, 13.5, 13.5, -f, -0.35);
          springTo(pts.lElbow, lArm.x, lArm.y, 0.32);
          springTo(pts.rElbow, rArm.x, rArm.y, 0.32);
          springTo(pts.lHand, lArm.endX, lArm.endY, 0.34);
          springTo(pts.rHand, rArm.endX, rArm.endY, 0.34);
        } else {
          const targetLX = px + f * (10 * (1 - standK) - 2.6 * standK);
          const targetLY = (standSurfaceY - 4.5) * (1 - standK) + (curPy - 1.5) * standK;
          const targetRX = px + f * (16 * (1 - standK) + 5.2 * standK);
          const targetRY = (standSurfaceY - 4.5) * (1 - standK) + (curPy - 1.8) * standK;
          const lArm = computeTwoBoneJoint(neckX, neckY, targetLX, targetLY, 13.5, 13.5, -f, 0.1);
          const rArm = computeTwoBoneJoint(neckX, neckY, targetRX, targetRY, 13.5, 13.5, -f, 0.1);
          springTo(pts.lElbow, lArm.x, lArm.y, 0.32);
          springTo(pts.rElbow, rArm.x, rArm.y, 0.32);
          springTo(pts.lHand, lArm.endX, lArm.endY, 0.34);
          springTo(pts.rHand, rArm.endX, rArm.endY, 0.34);
        }
      } else {
      if (stickman.hurtTimer <= 0) {
        const headLeadFactor = isRunningPose ? 0.82 : 1.02;
        const chestX = px + sinT * 15;
        const chestY = py - cosT * 15 - runFlight * 0.4 + landDip * 3.5 + torsoDropY + breath * 0.3;
        const neckX = chestX + Math.sin(spineAngle * 1.06) * 13;
        const neckY = chestY - Math.cos(spineAngle * 1.06) * 13 + breath * 0.3;
        const headX = neckX + Math.sin(spineAngle * headLeadFactor) * 10.5;
        const headY = neckY - Math.cos(spineAngle * headLeadFactor) * 10.5 + breath * 0.2;
        const spineStrength = isCleanIdlePose ? 0.38 : 0.28;
        springTo(pts.chest, chestX, chestY, spineStrength);
        springTo(pts.neck, neckX, neckY, spineStrength);
        springTo(pts.head, headX, headY, isCleanIdlePose ? 0.38 : 0.27);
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
      } else if (isSwingingSword) {
        const sp = 1 - clamp(stickman.swordSwingTimer / 0.28, 0, 1);
        const swordHand = f === 1 ? pts.rHand : pts.lHand;
        const swordElbow = f === 1 ? pts.rElbow : pts.lElbow;
        const offHand = f === 1 ? pts.lHand : pts.rHand;
        const offElbow = f === 1 ? pts.lElbow : pts.rElbow;

        let targetHandX = neckX + f * 18;
        let targetHandY = neckY + 4;
        let targetOffX = neckX - f * 12;
        let targetOffY = neckY + 7;

        const combo = stickman.attackComboStep % 3;
        if (combo === 1) {
          // Rising low-to-high reverse slash
          if (sp < 0.24) {
            const w = sp / 0.24;
            targetHandX = neckX - f * (5 * w);
            targetHandY = neckY + 14 * w;
            targetOffX = neckX + f * (8 * w);
            targetOffY = neckY + 5;
          } else if (sp < 0.68) {
            const s = (sp - 0.24) / 0.44;
            const ease = 1 - Math.pow(1 - s, 2.2);
            const sweepA = 1.15 - ease * 2.35;
            targetHandX = neckX + f * Math.cos(sweepA) * 24;
            targetHandY = neckY + Math.sin(sweepA) * 21;
            targetOffX = neckX - f * (5 + 12 * ease);
            targetOffY = neckY + 8;
          } else {
            const r = (sp - 0.68) / 0.32;
            targetHandX = neckX + f * (15 - 4 * r);
            targetHandY = neckY - 12 + 16 * r;
            targetOffX = neckX - f * (16 - 8 * r);
            targetOffY = neckY + 9;
          }
        } else if (combo === 2) {
          // Crisp forward thrust / horizontal cleave
          if (sp < 0.22) {
            const w = sp / 0.22;
            targetHandX = neckX - f * (10 * w);
            targetHandY = neckY + 5;
            targetOffX = neckX + f * (10 * w);
            targetOffY = neckY + 4;
          } else if (sp < 0.68) {
            const s = (sp - 0.22) / 0.46;
            const ease = 1 - Math.pow(1 - s, 2.5);
            targetHandX = neckX + f * (-10 + 36 * ease);
            targetHandY = neckY + 3 - 3 * ease;
            targetOffX = neckX + f * (10 - 24 * ease);
            targetOffY = neckY + 4 + 5 * ease;
          } else {
            const r = (sp - 0.68) / 0.32;
            targetHandX = neckX + f * (26 - 14 * r);
            targetHandY = neckY + 6 * r;
            targetOffX = neckX - f * (14 - 6 * r);
            targetOffY = neckY + 9;
          }
        } else {
          // Overhead downward diagonal slash
          if (sp < 0.24) {
            const w = sp / 0.24;
            targetHandX = neckX - f * (6 * w);
            targetHandY = neckY + 4 - 18 * w;
            targetOffX = neckX + f * (11 * w);
            targetOffY = neckY + 4;
          } else if (sp < 0.68) {
            const s = (sp - 0.24) / 0.44;
            const ease = 1 - Math.pow(1 - s, 2.2);
            const sweepA = -1.25 + ease * 2.2;
            targetHandX = neckX + f * Math.cos(sweepA) * 24;
            targetHandY = neckY + Math.sin(sweepA) * 21;
            targetOffX = neckX - f * (4 + 13 * ease);
            targetOffY = neckY + 7 + 4 * ease;
          } else {
            const r = (sp - 0.68) / 0.32;
            targetHandX = neckX + f * (16 - 5 * r);
            targetHandY = neckY + 14 - 4 * r;
            targetOffX = neckX - f * (16 - 8 * r);
            targetOffY = neckY + 10;
          }
        }

        const swordArm = computeTwoBoneJoint(neckX, neckY, targetHandX, targetHandY, 13.5, 13.5, -f, 0.4);
        const offArm = computeTwoBoneJoint(neckX, neckY, targetOffX, targetOffY, 13.5, 13.5, f, 0.4);
        springTo(swordElbow, swordArm.x, swordArm.y, 0.36);
        springTo(swordHand, swordArm.endX, swordArm.endY, 0.42);
        springTo(offElbow, offArm.x, offArm.y, 0.28);
        springTo(offHand, offArm.endX, offArm.endY, 0.32);

        if (stickman.grounded) {
          const stride = sp < 0.24 ? 6 : 12.5;
          const footY = standSurfaceY - 4.5;
          const frontLeg = computeTwoBoneJoint(px, py, px + f * stride, footY, 18, 18, f, 0);
          const backLeg = computeTwoBoneJoint(px, py, px - f * (stride * 0.9), footY, 18, 18, f, 0);
          springTo(pts.rKnee, f === 1 ? frontLeg.x : backLeg.x, Math.min(f === 1 ? frontLeg.y : backLeg.y, standSurfaceY - 12), 0.26, 0.5);
          springTo(pts.rFoot, f === 1 ? frontLeg.endX : backLeg.endX, f === 1 ? frontLeg.endY : backLeg.endY, 0.28, 0.5);
          springTo(pts.lKnee, f === 1 ? backLeg.x : frontLeg.x, Math.min(f === 1 ? backLeg.y : frontLeg.y, standSurfaceY - 12), 0.26, 0.5);
          springTo(pts.lFoot, f === 1 ? backLeg.endX : frontLeg.endX, f === 1 ? backLeg.endY : frontLeg.endY, 0.28, 0.5);
        } else {
          const frontLeg = computeTwoBoneJoint(px, py, px + f * 9, py + 25, 18, 18, f, 0);
          const backLeg = computeTwoBoneJoint(px, py, px - f * 12, py + 28, 18, 18, f, 0);
          springTo(pts.rKnee, frontLeg.x, frontLeg.y, 0.2);
          springTo(pts.rFoot, frontLeg.endX, frontLeg.endY, 0.2);
          springTo(pts.lKnee, backLeg.x, backLeg.y, 0.2);
          springTo(pts.lFoot, backLeg.endX, backLeg.endY, 0.2);
        }
      } else if (isUnarmedAttacking) {
        const ap = 1 - clamp(stickman.attackTimer / 0.26, 0, 1);
        if (stickman.attackType === 'punch' || stickman.attackType === 'uppercut') {
          const isUppercut = stickman.attackType === 'uppercut';
          const strikeHand = f === 1 ? (isUppercut ? pts.lHand : pts.rHand) : isUppercut ? pts.rHand : pts.lHand;
          const strikeElbow = f === 1 ? (isUppercut ? pts.lElbow : pts.rElbow) : isUppercut ? pts.rElbow : pts.lElbow;
          const offHand = f === 1 ? (isUppercut ? pts.rHand : pts.lHand) : isUppercut ? pts.lHand : pts.rHand;
          const offElbow = f === 1 ? (isUppercut ? pts.rElbow : pts.lElbow) : isUppercut ? pts.lElbow : pts.rElbow;

          let sX = neckX + f * 24;
          let sY = neckY + 2;
          let oX = neckX - f * 12;
          let oY = neckY + 7;
          if (isUppercut) {
            // Sweeping rising uppercut
            if (ap < 0.22) {
              const w = ap / 0.22;
              sX = neckX + f * (4 * w);
              sY = neckY + 16 * w;
              oX = neckX - f * (8 * w);
              oY = neckY + 6;
            } else if (ap < 0.66) {
              const s = (ap - 0.22) / 0.44;
              const ease = 1 - Math.pow(1 - s, 2.2);
              sX = neckX + f * (4 + 19 * ease);
              sY = neckY + 16 - 30 * ease;
              oX = neckX - f * (8 + 8 * ease);
              oY = neckY + 6 + 4 * ease;
            } else {
              const r = (ap - 0.66) / 0.34;
              sX = neckX + f * (23 - 11 * r);
              sY = neckY - 14 + 18 * r;
              oX = neckX - f * (16 - 8 * r);
              oY = neckY + 10;
            }
          } else {
            // Crisp straight punch
            if (ap < 0.22) {
              const w = ap / 0.22;
              sX = neckX - f * (7 * w);
              sY = neckY + 6;
              oX = neckX + f * (11 * w);
              oY = neckY + 3;
            } else if (ap < 0.66) {
              const s = (ap - 0.22) / 0.44;
              const ease = 1 - Math.pow(1 - s, 2.3);
              sX = neckX + f * (-7 + 32.5 * ease);
              sY = neckY + 6 - 5 * ease;
              oX = neckX + f * (11 - 25 * ease);
              oY = neckY + 3 + 5 * ease;
            } else {
              const r = (ap - 0.66) / 0.34;
              sX = neckX + f * (25.5 - 14 * r);
              sY = neckY + 1 + 6 * r;
              oX = neckX - f * (14 - 7 * r);
              oY = neckY + 8;
            }
          }

          const strikeArm = computeTwoBoneJoint(neckX, neckY, sX, sY, 13.5, 13.5, -f, 0.25);
          const offArm = computeTwoBoneJoint(neckX, neckY, oX, oY, 13.5, 13.5, f, 0.35);
          springTo(strikeElbow, strikeArm.x, strikeArm.y, 0.36);
          springTo(strikeHand, strikeArm.endX, strikeArm.endY, 0.42);
          springTo(offElbow, offArm.x, offArm.y, 0.28);
          springTo(offHand, offArm.endX, offArm.endY, 0.32);

          const stride = ap < 0.22 ? 5.5 : 12;
          const footY = stickman.grounded ? standSurfaceY - 4.5 : py + 34.5;
          const frontLeg = computeTwoBoneJoint(px, py, px + f * stride, footY, 18, 18, f, 0);
          const backLeg = computeTwoBoneJoint(px, py, px - f * stride, footY, 18, 18, f, 0);
          springTo(pts.rKnee, f === 1 ? frontLeg.x : backLeg.x, stickman.grounded ? Math.min(f === 1 ? frontLeg.y : backLeg.y, standSurfaceY - 12) : (f === 1 ? frontLeg.y : backLeg.y), 0.25, 0.5);
          springTo(pts.rFoot, f === 1 ? frontLeg.endX : backLeg.endX, f === 1 ? frontLeg.endY : backLeg.endY, 0.27, 0.5);
          springTo(pts.lKnee, f === 1 ? backLeg.x : frontLeg.x, stickman.grounded ? Math.min(f === 1 ? backLeg.y : frontLeg.y, standSurfaceY - 12) : (f === 1 ? backLeg.y : frontLeg.y), 0.25, 0.5);
          springTo(pts.lFoot, f === 1 ? backLeg.endX : frontLeg.endX, f === 1 ? backLeg.endY : frontLeg.endY, 0.27, 0.5);
        } else if (stickman.attackType === 'roundhouse') {
          // Grounded high snap / roundhouse kick (3rd hit of unarmed combo)
          const kickFoot = f === 1 ? pts.rFoot : pts.lFoot;
          const kickKnee = f === 1 ? pts.rKnee : pts.lKnee;
          const plantFoot = f === 1 ? pts.lFoot : pts.rFoot;
          const plantKnee = f === 1 ? pts.lKnee : pts.rKnee;

          const ext = ap < 0.22 ? (ap / 0.22) * 0.3 : ap < 0.72 ? 1 : 1 - ((ap - 0.72) / 0.28) * 0.7;
          const kickTargetX = px + f * (8 + 26 * ext);
          const kickTargetY = py + (24 - 28 * ext);
          const kLeg = computeTwoBoneJoint(px, py, kickTargetX, kickTargetY, 18, 18, f, -0.35);
          const pLeg = computeTwoBoneJoint(px, py, px - f * 4, py + 35.4, 18, 18, f, 0);

          springTo(kickKnee, kLeg.x, kLeg.y, 0.36);
          springTo(kickFoot, kLeg.endX, kLeg.endY, 0.4);
          springTo(plantKnee, pLeg.x, pLeg.y, 0.28);
          springTo(plantFoot, pLeg.endX, pLeg.endY, 0.3);

          const frontArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 12, neckY + 4, 13.5, 13.5, -f, 0.5);
          const backArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 17, neckY - 2, 13.5, 13.5, f, 0.4);
          springTo(pts.rElbow, f === 1 ? frontArm.x : backArm.x, f === 1 ? frontArm.y : backArm.y, 0.24);
          springTo(pts.rHand, f === 1 ? frontArm.endX : backArm.endX, f === 1 ? frontArm.endY : backArm.endY, 0.26);
          springTo(pts.lElbow, f === 1 ? backArm.x : frontArm.x, f === 1 ? backArm.y : frontArm.y, 0.24);
          springTo(pts.lHand, f === 1 ? backArm.endX : frontArm.endX, f === 1 ? backArm.endY : frontArm.endY, 0.26);
        } else {
          // Aerial flying kick
          const kickFoot = f === 1 ? pts.rFoot : pts.lFoot;
          const kickKnee = f === 1 ? pts.rKnee : pts.lKnee;
          const tuckFoot = f === 1 ? pts.lFoot : pts.rFoot;
          const tuckKnee = f === 1 ? pts.lKnee : pts.rKnee;

          const ext = ap < 0.2 ? ap / 0.2 * 0.25 : ap < 0.74 ? 1 : 1 - (ap - 0.74) / 0.26 * 0.6;
          const kickTargetX = px + f * (10 + 21 * ext);
          const kickTargetY = py + (22 - 17 * ext);
          const kLeg = computeTwoBoneJoint(px, py, kickTargetX, kickTargetY, 18, 18, f, -0.35);
          const tLeg = computeTwoBoneJoint(px, py, px - f * 10, py + 21, 18, 18, f, 0.2);

          springTo(kickKnee, kLeg.x, kLeg.y, 0.34);
          springTo(kickFoot, kLeg.endX, kLeg.endY, 0.38);
          springTo(tuckKnee, tLeg.x, tLeg.y, 0.24);
          springTo(tuckFoot, tLeg.endX, tLeg.endY, 0.24);

          const frontArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 14, neckY - 3, 13.5, 13.5, -f, 0.5);
          const backArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 16, neckY + 4, 13.5, 13.5, f, 0.4);
          springTo(pts.rElbow, f === 1 ? frontArm.x : backArm.x, f === 1 ? frontArm.y : backArm.y, 0.2);
          springTo(pts.rHand, f === 1 ? frontArm.endX : backArm.endX, f === 1 ? frontArm.endY : backArm.endY, 0.22);
          springTo(pts.lElbow, f === 1 ? backArm.x : frontArm.x, f === 1 ? backArm.y : frontArm.y, 0.2);
          springTo(pts.lHand, f === 1 ? backArm.endX : frontArm.endX, f === 1 ? backArm.endY : frontArm.endY, 0.22);
        }
      } else if (isAimingThrow) {
        const swordHand = f === 1 ? pts.rHand : pts.lHand;
        const swordElbow = f === 1 ? pts.rElbow : pts.lElbow;
        const offHand = f === 1 ? pts.lHand : pts.rHand;
        const offElbow = f === 1 ? pts.lElbow : pts.rElbow;

        // Cocked back throwing windup, off-hand pointing smoothly toward aim direction
        const aimDx = stickman.swordThrowAimX;
        const aimDy = stickman.swordThrowAimY;
        const throwArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 11, neckY - 12, 13.5, 13.5, -f, 0.3);
        const guideArm = computeTwoBoneJoint(
          neckX,
          neckY,
          neckX + aimDx * 18,
          neckY + aimDy * 16 + 2,
          13.5,
          13.5,
          -f,
          0.4
        );
        springTo(swordElbow, throwArm.x, throwArm.y, 0.3);
        springTo(swordHand, throwArm.endX, throwArm.endY, 0.34);
        springTo(offElbow, guideArm.x, guideArm.y, 0.26);
        springTo(offHand, guideArm.endX, guideArm.endY, 0.28);

        if (stickman.grounded) {
          const frontLeg = computeTwoBoneJoint(px, py, px + f * 9, py + 34.8, 18, 18, f, 0);
          const backLeg = computeTwoBoneJoint(px, py, px - f * 9, py + 35.2, 18, 18, f, 0);
          springTo(pts.rKnee, f === 1 ? frontLeg.x : backLeg.x, f === 1 ? frontLeg.y : backLeg.y, 0.24);
          springTo(pts.rFoot, f === 1 ? frontLeg.endX : backLeg.endX, f === 1 ? frontLeg.endY : backLeg.endY, 0.26);
          springTo(pts.lKnee, f === 1 ? backLeg.x : frontLeg.x, f === 1 ? backLeg.y : frontLeg.y, 0.24);
          springTo(pts.lFoot, f === 1 ? backLeg.endX : frontLeg.endX, f === 1 ? backLeg.endY : frontLeg.endY, 0.26);
        }
      } else if (isThrowFollowThrough) {
        const throwHand = f === 1 ? pts.rHand : pts.lHand;
        const throwElbow = f === 1 ? pts.rElbow : pts.lElbow;
        const offHand = f === 1 ? pts.lHand : pts.rHand;
        const offElbow = f === 1 ? pts.lElbow : pts.rElbow;

        const throwArm = computeTwoBoneJoint(
          neckX,
          neckY,
          neckX + stickman.swordThrowAimX * 24,
          neckY + stickman.swordThrowAimY * 22 + 2,
          13.5,
          13.5,
          -f,
          0.3
        );
        const offArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 14, neckY + 9, 13.5, 13.5, f, 0.4);
        springTo(throwElbow, throwArm.x, throwArm.y, 0.36);
        springTo(throwHand, throwArm.endX, throwArm.endY, 0.42);
        springTo(offElbow, offArm.x, offArm.y, 0.26);
        springTo(offHand, offArm.endX, offArm.endY, 0.28);

        if (stickman.grounded) {
          const frontLeg = computeTwoBoneJoint(px, py, px + f * 9, py + 35, 18, 18, f, 0);
          const backLeg = computeTwoBoneJoint(px, py, px - f * 9, py + 35, 18, 18, f, 0);
          springTo(pts.rKnee, frontLeg.x, frontLeg.y, 0.24);
          springTo(pts.rFoot, frontLeg.endX, frontLeg.endY, 0.24);
          springTo(pts.lKnee, backLeg.x, backLeg.y, 0.24);
          springTo(pts.lFoot, backLeg.endX, backLeg.endY, 0.24);
        }
      } else if (stickman.dashTimer > 0) {
        const frontLeg = computeTwoBoneJoint(px, py, px + f * 13, py + 29, 18, 18, f, 0);
        const backLeg = computeTwoBoneJoint(px, py, px - f * 17, py + 26, 18, 18, f, 0);
        springTo(pts.rKnee, f === 1 ? frontLeg.x : backLeg.x, f === 1 ? frontLeg.y : backLeg.y, 0.26);
        springTo(pts.rFoot, f === 1 ? frontLeg.endX : backLeg.endX, f === 1 ? frontLeg.endY : backLeg.endY, 0.28);
        springTo(pts.lKnee, f === 1 ? backLeg.x : frontLeg.x, f === 1 ? backLeg.y : frontLeg.y, 0.26);
        springTo(pts.lFoot, f === 1 ? backLeg.endX : frontLeg.endX, f === 1 ? backLeg.endY : frontLeg.endY, 0.28);

        const frontArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 17, neckY - 3, 13.5, 13.5, -f, 0.35);
        const backArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 16, neckY + 6, 13.5, 13.5, f, 0.35);
        springTo(pts.rElbow, f === 1 ? frontArm.x : backArm.x, f === 1 ? frontArm.y : backArm.y, 0.24);
        springTo(pts.rHand, f === 1 ? frontArm.endX : backArm.endX, f === 1 ? frontArm.endY : backArm.endY, 0.26);
        springTo(pts.lElbow, f === 1 ? backArm.x : frontArm.x, f === 1 ? backArm.y : frontArm.y, 0.24);
        springTo(pts.lHand, f === 1 ? backArm.endX : frontArm.endX, f === 1 ? backArm.endY : frontArm.endY, 0.26);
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
          // Simple direct airborne descent pose
          const frontLeg = computeTwoBoneJoint(px, py, px + f * 7.5, py + 32, 18, 18, f, 0);
          const backLeg = computeTwoBoneJoint(px, py, px - f * 6.5, py + 33, 18, 18, f, 0);
          springTo(pts.rKnee, frontLeg.x, frontLeg.y, 0.15);
          springTo(pts.rFoot, frontLeg.endX, frontLeg.endY, 0.14);
          springTo(pts.lKnee, backLeg.x, backLeg.y, 0.15);
          springTo(pts.lFoot, backLeg.endX, backLeg.endY, 0.14);

          const frontArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 12, neckY + 6, 13.5, 13.5, -f, 0.5);
          const backArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 12, neckY + 6, 13.5, 13.5, f, 0.5);
          springTo(pts.rElbow, frontArm.x, frontArm.y, 0.13);
          springTo(pts.rHand, frontArm.endX, frontArm.endY, 0.12);
          springTo(pts.lElbow, backArm.x, backArm.y, 0.13);
          springTo(pts.lHand, backArm.endX, backArm.endY, 0.12);
        }
      } else if (isRunningPose && !(stickman.swordPickupReach && stickman.swordPickupReach.active)) {
        // Authentic Alan Becker stickman sprint cycle: clean athletic stride & smooth 90-deg bent-arm pump
        const sPhase = stickman.stridePhase;
        const sinP = Math.sin(sPhase);
        const cosP = Math.cos(sPhase);
        const strideAmp = 12.5 + speedRatio * 8.5;

        const lFootTargetX = px + f * (sinP * strideAmp);
        const rFootTargetX = px - f * (sinP * strideAmp);

        // Smooth foot arc: planted foot sweeps along ground, swing foot lifts cleanly without jamming into pelvis
        const lSwingLift = cosP > 0 ? cosP * (7.5 + speedRatio * 4.0) : 0;
        const rSwingLift = cosP < 0 ? -cosP * (7.5 + speedRatio * 4.0) : 0;
        const lTrailCurl = sinP < -0.35 ? (-sinP - 0.35) * 4.2 * speedRatio : 0;
        const rTrailCurl = sinP > 0.35 ? (sinP - 0.35) * 4.2 * speedRatio : 0;

        const lFootTargetY = (stickman.grounded ? standSurfaceY - 4.5 : py + 35.0) - lSwingLift - lTrailCurl;
        const rFootTargetY = (stickman.grounded ? standSurfaceY - 4.5 : py + 35.0) - rSwingLift - rTrailCurl;

        const lLeg = computeTwoBoneJoint(px, py, lFootTargetX, lFootTargetY, 18, 18, f, 0);
        const rLeg = computeTwoBoneJoint(px, py, rFootTargetX, rFootTargetY, 18, 18, f, 0);

        springTo(pts.lKnee, lLeg.x, stickman.grounded ? Math.min(lLeg.y, standSurfaceY - 12) : lLeg.y, 0.30);
        springTo(pts.rKnee, rLeg.x, stickman.grounded ? Math.min(rLeg.y, standSurfaceY - 12) : rLeg.y, 0.30);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.32);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.32);

        // Opposite-phase bent running arms pumping smoothly between hip and chest level
        const armAmp = 10.5 + speedRatio * 5.0;
        let rHandX = neckX + f * (sinP * armAmp + 2.0);
        let lHandX = neckX - f * (sinP * armAmp - 2.0);
        let rHandY = neckY + 15.0 - sinP * 3.8 * speedRatio;
        let lHandY = neckY + 15.0 + sinP * 3.8 * speedRatio;

        if (stickman.hasSword) {
          if (f === 1) {
            rHandX = neckX - 8;
            rHandY = neckY + 17.5;
          } else {
            lHandX = neckX + 8;
            lHandY = neckY + 17.5;
          }
        }

        const rArm = computeTwoBoneJoint(neckX, neckY, rHandX, rHandY, 13.5, 13.5, -f, 0.85);
        const lArm = computeTwoBoneJoint(neckX, neckY, lHandX, lHandY, 13.5, 13.5, -f, 0.85);

        springTo(pts.rElbow, rArm.x, rArm.y, 0.25);
        springTo(pts.lElbow, lArm.x, lArm.y, 0.25);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.27);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.27);
      } else if (isLandingShock) {
        // Full crouch-on-impact -> push-up -> stand-up recovery animation
        const footDrop = 35.8 - landDip * 9.5;
        const lLeg = computeTwoBoneJoint(px, py, px - f * (4.5 + landDip * 4.5), py + footDrop, 18, 18, f, 0);
        const rLeg = computeTwoBoneJoint(px, py, px + f * (4.5 + landDip * 4.5), py + footDrop, 18, 18, f, 0);
        springTo(pts.lKnee, lLeg.x, lLeg.y, 0.30);
        springTo(pts.rKnee, rLeg.x, rLeg.y, 0.30);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.30);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.30);

        const lArm = computeTwoBoneJoint(neckX, neckY, neckX - f * (5.5 + landDip * 5.5), neckY + 19.5 + landDip * 4.5, 13.5, 13.5, -f, 0.65);
        const rArm = computeTwoBoneJoint(neckX, neckY, neckX + f * (6.0 + landDip * 6.5), neckY + 19.5 + landDip * 4.5, 13.5, 13.5, f, 0.65);
        springTo(pts.lElbow, lArm.x, lArm.y, 0.24);
        springTo(pts.rElbow, rArm.x, rArm.y, 0.24);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.24);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.24);
      } else {
        // Alan Becker casual upright standing stance:
        // holds a grounded stopping stride for 0.5s after stopping, then smoothly aligns into resting posture.
        // Arms ALWAYS hang naturally down beside the torso (never floating up or pulled behind the back).
        const preSettleWeight = stickman.grounded ? 1 - idleAdjustBlend : 0;
        const strideSin = Math.sin(stickman.stridePhase) * preSettleWeight;
        const idleFootY = stickman.grounded ? standSurfaceY - 4.5 : py + 35.5;
        const lFootTargetX = px - f * 4.8 + f * strideSin * 3.6;
        const rFootTargetX = px + f * 5.2 - f * strideSin * 3.6;
        const lLeg = computeTwoBoneJoint(px, py, lFootTargetX, idleFootY, 18, 18, f, 0);
        const rLeg = computeTwoBoneJoint(px, py, rFootTargetX, idleFootY, 18, 18, f, 0);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.36);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.36);
        springTo(pts.lKnee, lLeg.x, stickman.grounded ? Math.min(lLeg.y, standSurfaceY - 14) : lLeg.y, 0.38);
        springTo(pts.rKnee, rLeg.x, stickman.grounded ? Math.min(rLeg.y, standSurfaceY - 14) : rLeg.y, 0.38);

        const idleNeckX = px;
        const idleNeckY = py - 28 + breath * 0.3;
        const lHandTargetX = px - f * (2.6 + Math.max(0, -strideSin * 1.4));
        const rHandTargetX = px + f * (5.2 + Math.max(0, strideSin * 2.2));
        const lHandTargetY = py - 1.5 - Math.abs(strideSin) * 1.4 + breath * 0.5;
        const rHandTargetY = py - 1.8 - Math.abs(strideSin) * 1.6 + breath * 0.5;
        const lArm = computeTwoBoneJoint(
          idleNeckX,
          idleNeckY,
          lHandTargetX,
          lHandTargetY,
          13.5,
          13.5,
          -f,
          0.1
        );
        const rArm = computeTwoBoneJoint(
          idleNeckX,
          idleNeckY,
          rHandTargetX,
          rHandTargetY,
          13.5,
          13.5,
          -f,
          0.1
        );
        springTo(pts.lElbow, lArm.x, lArm.y, 0.32);
        springTo(pts.rElbow, rArm.x, rArm.y, 0.32);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.34);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.34);
      }
      }
    }

    // Targeted natural interaction reach (hand bends down to press window buttons, foot steps onto taskbar buttons)
    if (stickman.interactReach && stickman.interactReach.active && stickman.hurtTimer <= 0) {
      const reach = stickman.interactReach;
      const p = clamp(reach.elapsed / reach.duration, 0, 1);
      const isWinBtn = reach.targetKind === 'minimize' || reach.targetKind === 'close';
      const bell =
        isWinBtn && reach.triggered
          ? Math.max(0, 1 - (p - 0.42) / 0.25) * 0.45
          : Math.sin(p * Math.PI);

      if (reach.limb === 'hand') {
        const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
        const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
        const reachDir = reach.targetX >= px ? 1 : -1;
        stickman.facing = reachDir;

        if (!(isWinBtn && reach.triggered)) {
          if (reach.targetY > py - 6) {
            // Bending forward & crouching in place to press X / - button by hand without sliding sideways
            springTo(pts.pelvis, px, py + 6.5 * bell, 0.28);
            springTo(pts.chest, px + reachDir * 12 * bell, py - 5 + 9 * bell, 0.34);
            springTo(pts.neck, px + reachDir * 21 * bell, py - 11 + 14 * bell, 0.36);
            springTo(pts.head, px + reachDir * 27 * bell, py - 14 + 16 * bell, 0.32);
            springTo(pts.lKnee, px + reachDir * 4 * bell - 3, py + 16, 0.26);
            springTo(pts.rKnee, px + reachDir * 4 * bell + 3, py + 16, 0.26);
          } else {
            springTo(pts.chest, pts.chest.x + clamp(reach.targetX - px, -12, 12) * 0.16 * bell, pts.chest.y, 0.24);
            springTo(pts.neck, pts.neck.x + clamp(reach.targetX - px, -14, 14) * 0.22 * bell, pts.neck.y, 0.26);
          }
        }

        if (bell > 0.02 && !(isWinBtn && reach.triggered)) {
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
        }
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

    // Natural bend-and-reach animation when picking up the Black Sword (zero horizontal lunge/shove)
    if (stickman.swordPickupReach && stickman.swordPickupReach.active && stickman.hurtTimer <= 0) {
      const reach = stickman.swordPickupReach;
      const p = clamp(reach.elapsed / reach.duration, 0, 1);
      const bell = Math.sin(p * Math.PI);
      const reachDir = reach.targetX >= px ? 1 : -1;
      stickman.facing = reachDir;

      const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
      const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
      const offHand = reach.side === 'right' ? pts.lHand : pts.rHand;
      const offElbow = reach.side === 'right' ? pts.lElbow : pts.rElbow;

      // Keep feet planted and lower hips straight down in place while hinging torso smoothly
      const bendAngle = reachDir * (0.68 * bell);
      const hipDrop = 6.5 * bell;
      springTo(pts.pelvis, px, py + hipDrop * 0.35, 0.26);

      const curPx = pts.pelvis.x;
      const curPy = pts.pelvis.y;
      const chestX = curPx + Math.sin(bendAngle) * 15;
      const chestY = curPy - Math.cos(bendAngle) * 15;
      const neckX = chestX + Math.sin(bendAngle * 1.05) * 13;
      const neckY = chestY - Math.cos(bendAngle * 1.05) * 13;
      const headX = neckX + Math.sin(bendAngle * 1.08) * 10.5;
      const headY = neckY - Math.cos(bendAngle * 1.08) * 10.5;

      springTo(pts.chest, chestX, chestY, 0.34);
      springTo(pts.neck, neckX, neckY, 0.36);
      springTo(pts.head, headX, headY, 0.32);

      const lKneeTarget = computeTwoBoneJoint(curPx, curPy, pts.lFoot.x, pts.lFoot.y, 18, 18, reachDir, 0);
      const rKneeTarget = computeTwoBoneJoint(curPx, curPy, pts.rFoot.x, pts.rFoot.y, 18, 18, reachDir, 0);
      springTo(pts.lKnee, lKneeTarget.x, lKneeTarget.y, 0.28);
      springTo(pts.rKnee, rKneeTarget.x, rKneeTarget.y, 0.28);

      const armIK = computeTwoBoneJoint(
        pts.neck.x,
        pts.neck.y,
        reach.targetX,
        reach.targetY,
        13.5,
        13.5,
        -reachDir,
        -0.25
      );
      springTo(elbow, armIK.x, armIK.y, 0.42 * bell);
      springTo(hand, armIK.endX, armIK.endY, 0.56 * bell);

      const offArmIK = computeTwoBoneJoint(
        pts.neck.x,
        pts.neck.y,
        pts.neck.x - reachDir * 10,
        pts.neck.y + 10,
        13.5,
        13.5,
        reachDir,
        0.3
      );
      springTo(offElbow, offArmIK.x, offArmIK.y, 0.24 * bell);
      springTo(offHand, offArmIK.endX, offArmIK.endY, 0.24 * bell);
    }

    const idlePreSolveX = pts.pelvis.x;

    // 5. Alternating Constraint & Solid Collision Loop
    const allowLimbUncross =
      isIdleGrounded &&
      stickman.attackTimer <= 0 &&
      stickman.swordSwingTimer <= 0 &&
      stickman.swordThrowAnimTimer <= 0 &&
      !stickman.swordThrowAiming &&
      !stickman.interactReach?.active &&
      !stickman.swordPickupReach?.active &&
      !stickman.cursorGrabbed;
    const floorFriction = isIdleGrounded ? 0.04 : wasGrounded ? 0.996 : 0.78;
    for (let iter = 0; iter < CONSTRAINT_ITERS; iter++) {
      solveConstraints(stickman, iter % 2 === 1, allowLimbUncross);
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
      if (iterCol.grounded) {
        lastCollision.grounded = true;
        lastCollision.groundSurfaceY = Math.min(
          lastCollision.groundSurfaceY,
          iterCol.groundSurfaceY
        );
      }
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
          : stickman.wallJumpLockTimer > 0
            ? WALL_JUMP_VX + 40
            : MAX_RUN_SPEED + 35) * subDt;
    const maxPostDownVy =
      (stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0 ? 2400 : 1050) * subDt;
    // Strictly cap normal upward velocity so no ground/running/wall jump can randomly spike too high
    const maxPostUpVy =
      (stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0 ? 2400 : 790) * subDt;

    for (const k of allPointKeys) {
      const pt = pts[k];
      const dvx = pt.x - pt.prevX;
      const dvy = pt.y - pt.prevY;
      const cVx = clamp(dvx, -maxPostVx, maxPostVx);
      const cVy = clamp(dvy, -maxPostUpVy, maxPostDownVy);
      if (cVx !== dvx) pt.prevX = pt.x - cVx;
      if (cVy !== dvy) pt.prevY = pt.y - cVy;
    }

    const postPelvisVx = pts.pelvis.x - pts.pelvis.prevX;
    const postPelvisVy = pts.pelvis.y - pts.pelvis.prevY;
    const maxRelStep =
      (stickman.interactReach?.active ||
      stickman.swordPickupReach?.active ||
      stickman.attackTimer > 0 ||
      stickman.swordSwingTimer > 0
        ? 360
        : 220) * subDt;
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

    // Cancel any backward recoil velocity on pelvis when delivering a strike
    if (
      (stickman.attackTimer > 0 || stickman.swordSwingTimer > 0) &&
      stickman.hurtTimer <= 0 &&
      !lastCollision.touchingLeftWall &&
      !lastCollision.touchingRightWall
    ) {
      const pVx = pts.pelvis.x - pts.pelvis.prevX;
      if (pVx * stickman.facing < -0.001) {
        for (const k of allPointKeys) {
          pts[k].prevX = pts[k].x;
        }
      }
    }

    // Eliminate any unwanted body lunge/drift during weapon pickup, sword throw, sword swing, or window close/minimize interact
    const isWindowButtonInteract =
      moveDir === 0 &&
      stickman.hurtTimer <= 0 &&
      Boolean(
        stickman.interactReach?.active &&
          stickman.interactReach.limb === 'hand' &&
          (stickman.interactReach.targetKind === 'minimize' ||
            stickman.interactReach.targetKind === 'close')
      );
    const isHandInteractingGrounded =
      stickman.grounded &&
      stickman.hurtTimer <= 0 &&
      Boolean(stickman.interactReach?.active && stickman.interactReach.limb === 'hand');

    if (
      isHandInteractingGrounded ||
      isWindowButtonInteract ||
      isHighFallRecovering ||
      (moveDir === 0 &&
        stickman.grounded &&
        stickman.hurtTimer <= 0 &&
        (stickman.swordPickupReach?.active ||
          stickman.swordThrowAnimTimer > 0 ||
          stickman.swordSwingTimer > 0))
    ) {
      const dxDrift = pts.pelvis.x - idlePreSolveX;
      for (const k of allPointKeys) {
        pts[k].x -= dxDrift;
        pts[k].prevX = pts[k].x;
      }
    }

    const touchedSolidWall = lastCollision.touchingLeftWall || lastCollision.touchingRightWall;
    const overlappingOther = otherStickman
      ? Math.hypot(
          pts.pelvis.x - otherStickman.points.pelvis.x,
          pts.pelvis.y - otherStickman.points.pelvis.y
        ) < 42
      : false;
    if (
      isIdleGrounded &&
      wasGrounded &&
      stickman.attackTimer <= 0 &&
      stickman.swordSwingTimer <= 0 &&
      stickman.wallJumpLockTimer <= 0 &&
      !stickman.interactReach?.active &&
      !stickman.swordPickupReach?.active &&
      !stickman.cursorGrabbed &&
      !touchedSolidWall &&
      !overlappingOther &&
      Math.abs((pts.pelvis.x - pts.pelvis.prevX) / subDt) < 35
    ) {
      for (const k of allPointKeys) {
        pts[k].prevX = pts[k].x;
      }
      const dxCreep = pts.pelvis.x - idlePreSolveX;
      if (Math.abs(dxCreep) < 2.5) {
        for (const k of allPointKeys) {
          pts[k].x -= dxCreep;
          pts[k].prevX = pts[k].x;
        }
      }
    }

    // Prevent knee collapse onto ground/window surface when standing normally
    if (
      stickman.grounded &&
      stickman.hurtTimer <= 0 &&
      !stickman.cursorGrabbed &&
      !isBendingForReach &&
      !isHighFallRecovering
    ) {
      const surfY = lastCollision.grounded ? lastCollision.groundSurfaceY : standSurfaceY;
      const minKneeCeiling = surfY - 12.5;
      if (pts.lKnee.y > minKneeCeiling) {
        pts.lKnee.y = minKneeCeiling;
        if (pts.lKnee.prevY > minKneeCeiling) pts.lKnee.prevY = minKneeCeiling;
      }
      if (pts.rKnee.y > minKneeCeiling) {
        pts.rKnee.y = minKneeCeiling;
        if (pts.rKnee.prevY > minKneeCeiling) pts.rKnee.prevY = minKneeCeiling;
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

  // Clamp any accidental upward climb while clinging to a wall (skipped during initial Fancy Pants upward hitch)
  if (stickman.wallClingSide !== 0 && stickman.wallClingHitchTimer <= 0 && pts.pelvis.y < preStepPelvisY) {
    const pushDown = preStepPelvisY - pts.pelvis.y;
    for (const k of allPointKeys) {
      pts[k].y += pushDown;
      pts[k].prevY = pts[k].y;
    }
  }

  // Update grounded, coyote, landing squash, window pushing, and Fancy-Pants wall-cling state
  stickman.grounded =
    lastCollision.grounded &&
    !events.risingLaunched &&
    !events.coopLaunched &&
    !events.jumped &&
    !events.wallJumped &&
    pelvisVy >= -80;
  stickman.pushingSide = 0;

  if (stickman.grounded) {
    stickman.groundY = lastCollision.groundSurfaceY;
    stickman.coyoteTimer = 0.11;
    stickman.wallClingSide = 0;
    stickman.wallClingTimer = 0;
    stickman.wallClingHitchTimer = 0;
    stickman.wallNearLedge = false;
    stickman.wallTopY = 0;
    stickman.wallExhaustedSide = 0;
    if (moveDir !== 0 && stickman.wallJumpLockTimer <= 0) {
      stickman.facing = moveDir as 1 | -1;
    }
    if (pelvisVy >= -40) {
      stickman.risingLaunchTimer = 0;
    }
    if (!wasGrounded && pelvisVy > 150) {
      events.landed = true;
      const fallDrop = pts.pelvis.y - stickman.fallPeakY;
      if (fallDrop >= 205 && pelvisVy >= 520 && !stickman.cursorGrabbed) {
        stickman.highFallDuration = 1.05;
        stickman.highFallTimer = 1.05;
        stickman.landingTimer = 0;
        stickman.squashX = 1.28;
        stickman.squashY = 0.72;
      } else {
        stickman.landingTimer = pelvisVy > 420 ? 0.54 : 0.28;
        stickman.squashX = pelvisVy > 420 ? 1.26 : 1.16;
        stickman.squashY = pelvisVy > 420 ? 0.76 : 0.86;
      }
      stickman.fallPeakY = pts.pelvis.y;
    }
  } else if (stickman.hurtTimer <= 0) {
    const pelvisFloorClearance = world.height - TASKBAR_HEIGHT - pts.pelvis.y;
    const canStartCling = pelvisFloorClearance > 58 && stickman.wallJumpLockTimer <= 0;
    const blockLeft =
      (stickman.wallRegrabCooldown > 0 && stickman.lastWallClingSide === -1) ||
      stickman.wallExhaustedSide === -1;
    const blockRight =
      (stickman.wallRegrabCooldown > 0 && stickman.lastWallClingSide === 1) ||
      stickman.wallExhaustedSide === 1;

    // Cling starts ONLY when pressing toward the touched barrier and never climbs upward on grab.
    if (canStartCling && !blockLeft && lastCollision.touchingLeftWall && moveDir === -1) {
      const isFreshGrab = stickman.wallClingSide !== -1;
      if (isFreshGrab) {
        stickman.wallClingTimer = WALL_CLING_MAX_DURATION;
        stickman.wallClingHitchTimer = 0;
        stickman.wallExhaustedSide = 0;
        for (const k of allPointKeys) {
          pts[k].prevY = pts[k].y;
        }
      }
      stickman.wallClingSide = -1;
      stickman.lastWallClingSide = -1;
      stickman.wallEdgeX = lastCollision.leftWallX;
      stickman.wallTopY =
        lastCollision.leftWallTopY > 0
          ? lastCollision.leftWallTopY
          : getWallTopYBeside(solidRects, -1, stickman.wallEdgeX, pts.pelvis.y);
    } else if (canStartCling && !blockRight && lastCollision.touchingRightWall && moveDir === 1) {
      const isFreshGrab = stickman.wallClingSide !== 1;
      if (isFreshGrab) {
        stickman.wallClingTimer = WALL_CLING_MAX_DURATION;
        stickman.wallClingHitchTimer = 0;
        stickman.wallExhaustedSide = 0;
        for (const k of allPointKeys) {
          pts[k].prevY = pts[k].y;
        }
      }
      stickman.wallClingSide = 1;
      stickman.lastWallClingSide = 1;
      stickman.wallEdgeX = lastCollision.rightWallX;
      stickman.wallTopY =
        lastCollision.rightWallTopY > 0
          ? lastCollision.rightWallTopY
          : getWallTopYBeside(solidRects, 1, stickman.wallEdgeX, pts.pelvis.y);
    } else if (
      stickman.wallClingSide !== 0 &&
      (stickman.wallClingTimer > 0.001 || stickman.wallClingHitchTimer > 0) &&
      pelvisFloorClearance > 48 &&
      hasWallStillBeside(stickman, world, solidRects, stickman.wallClingSide, stickman.wallEdgeX)
    ) {
      stickman.wallTopY = getWallTopYBeside(
        solidRects,
        stickman.wallClingSide,
        stickman.wallEdgeX,
        pts.pelvis.y
      );
    } else {
      stickman.wallClingSide = 0;
      stickman.wallClingTimer = 0;
      stickman.wallClingHitchTimer = 0;
      stickman.wallNearLedge = false;
      stickman.wallTopY = 0;
    }

    if (stickman.wallClingSide !== 0) {
      const side = stickman.wallClingSide as -1 | 1;
      const nearTop =
        stickman.wallTopY > SCREEN_MARGIN + 20 &&
        pts.head.y <= stickman.wallTopY + 36 &&
        pts.pelvis.y >= stickman.wallTopY - 14;
      stickman.wallNearLedge = nearTop;
      // Keep standard Fancy Pants outward facing during wall-cling
      stickman.facing = (-side) as 1 | -1;

      if (nearTop && moveDir === side && stickman.wallClingTimer <= WALL_CLING_MAX_DURATION - 0.18) {
        stickman.ledgeClimbTimer = 0.58;
        stickman.ledgeClimbDuration = 0.58;
        stickman.ledgeClimbSide = side;
        stickman.ledgeClimbStartX = pts.pelvis.x;
        stickman.ledgeClimbStartY = pts.pelvis.y;
        stickman.ledgeClimbTargetX = stickman.wallEdgeX + side * 16;
        stickman.ledgeClimbTargetY = stickman.wallTopY - 40.5;
        stickman.ledgeClimbTopY = stickman.wallTopY;
        stickman.wallClingSide = 0;
        stickman.wallClingTimer = 0;
        stickman.wallClingHitchTimer = 0;
        stickman.wallNearLedge = false;
        stickman.wallExhaustedSide = 0;
      }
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
  else if (stickman.attackTimer > 0 || stickman.swordSwingTimer > 0) stickman.pose = 'attack';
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
