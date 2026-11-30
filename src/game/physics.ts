import {
  getCharacterVisualProfile,
  resolveStickmanActionState,
  stickmanIdToStageCharacterId,
} from './characterState';
import {
  getActiveSolidRects,
  isPointOccludedByFrontWindow,
  isRectPointOccludedInSolids,
  SolidBarrierRect,
  TASKBAR_HEIGHT,
} from './desktopState';
import { restorePaintThicknessIfNoActiveReinforcedBox } from './paintEngine';
import {
  AppId,
  DesktopWorld,
  InputState,
  PaintGapSpan,
  PaintTrapBoxState,
  Rect,
  StickConstraint,
  Stickman,
  StickmanId,
  StickPointKey,
  VerletPoint,
  WindowSurfaceKind,
} from './types';
import { WARNING_LIFT_START_RATIO, WARNING_WORLD_PICKUP_GRAB_RATIO } from './browserContent';
import {
  findNextSurfaceBelow,
  findWindowSurface,
  getBrowserShortcutSurfaces,
  getOpenWindowSurfaces,
  INNER_FLOOR_INSET,
  isInnerFloorUsable,
  isInPagePlatformKind,
  resolveInsideWindowId,
  WindowSurface,
} from './windowLayers';

export const GRAVITY = 1850;
export const SUBSTEPS = 4;
export const CONSTRAINT_ITERS = 5;
export const WALL_CLING_MAX_DURATION = 1.65;
export const WALL_REGRAB_COOLDOWN = 0.28;
export const SCREEN_MARGIN = 6;

const MAX_RUN_SPEED = 295;
const MAX_AIR_SPEED = 210;
const GROUND_ACCEL = 2600;
const AIR_ACCEL = 1050;
const JUMP_VY = -760;
const BACKFLIP_VY = -498;
const BACKFLIP_VX = 225;
const BACKFLIP_GRAVITY_SCALE = 0.66;
const BACKFLIP_TURN_GRACE = 0.16;
const DOWN_TO_TASKBAR_HOLD_SEC = 0.24;
const DOWN_TO_TASKBAR_HANG_HOLD_SEC = 0.60;
const MOONWALK_SPEED = 110;
const MOONWALK_CYCLE_DIST = 54.0;
const MOONWALK_FRONT_X = 8.0;
const MOONWALK_REAR_X = -17.9;
const MOONWALK_DRAW_DURATION = 0.30;
const MOONWALK_TUCK_DURATION = 0.26;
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

function smoothStep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function computeInteractReachBell(
  reach: NonNullable<Stickman['interactReach']>,
  world: DesktopWorld,
  input: InputState,
  jumpBufferTimer: number
): number {
  const p = Math.max(0, Math.min(1, reach.elapsed / Math.max(0.01, reach.duration)));
  const isScrollBtn =
    reach.targetKind === 'browserScrollUp' || reach.targetKind === 'browserScrollDown';
  if (isScrollBtn) {
    const heldDir = reach.targetKind === 'browserScrollUp' ? 'up' : 'down';
    const isHeld =
      world.browser.scrollbar.heldButton === heldDir &&
      world.browser.scrollbar.holdSource === 'stickman' &&
      !input.left &&
      !input.right &&
      jumpBufferTimer <= 0;
    if (p < 0.42) return smoothStep01(p / 0.42);
    if (p <= 0.52 && isHeld) return 1;
    return smoothStep01(1 - (p - 0.5) / 0.5);
  }
  return Math.sin(p * Math.PI);
}

export function createStickman(
  id: StickmanId,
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

  const characterId = stickmanIdToStageCharacterId(id);
  const visualProfile = getCharacterVisualProfile(characterId);

  return {
    id,
    characterId,
    visualProfile,
    actionState: 'idle',
    color: visualProfile.color,
    accentColor: visualProfile.accentColor,
    hollowHead: visualProfile.headStyle === 'hollow',
    points,
    constraints,
    facing: 1,
    grounded: true,
    groundY: floorY,
    standingSurface: null,
    insideWindowId: null,
    hangState: null,
    hangPullUpTimer: 0,
    hangPullUpDuration: 0.24,
    hangPullUpStartX: spawnX,
    hangPullUpStartY: pelvisY,
    hangPullUpTargetX: spawnX,
    hangPullUpTargetY: pelvisY,
    hangPullUpAppId: null,
    hangPullUpKind: null,
    hangDropAnimTimer: 0,
    dropThroughAppId: null,
    dropThroughKind: null,
    dropThroughSurfaceKey: null,
    dropThroughTimer: 0,
    hangClimbCooldown: 0,
    prevDownHeld: false,
    downHoldTime: 0,
    dropToTaskbar: false,
    coyoteTimer: 0.11,
    jumpBufferTimer: 0,
    wallClingSide: 0,
    wallEdgeX: 0,
    wallTopY: 0,
    wallClingTimer: 0,
    wallClingHitchTimer: 0,
    wallReleaseTimer: 0,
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
    brushPickupReach: null,
    paintToolPickupReach: null,
    warningPickupReach: null,
    letterPickupReach: null,
    pushingSide: 0,
    pushTargetEdgeX: 0,
    dashTimer: 0,
    dashCooldown: 0,
    attackTimer: 0,
    attackCooldown: 0,
    attackType: 'punch',
    attackComboStep: 0,
    attackComboWindow: 0,
    hangKickTimer: 0,
    hangAttackStep: 0,
    hasSword: false,
    activeSwordHand: 'right',
    swordSwingTimer: 0,
    swordSwingCooldown: 0,
    swordThrowAiming: false,
    swordThrowAimX: 1,
    swordThrowAimY: 0,
    swordThrowAnimTimer: 0,
    hasBrush: false,
    brushThrowAiming: false,
    brushThrowAimX: 1,
    brushThrowAimY: 0,
    hasPaintTool: false,
    carriedPaintToolId: null,
    paintToolUseTimer: 0,
    paintToolSprayCooldown: 0,
    paintToolThrowAiming: false,
    paintToolThrowAimX: 1,
    paintToolThrowAimY: 0,
    paintToolThrowAnimTimer: 0,
    hasWarningBanner: false,
    carriedWarningId: null,
    warningThrowAiming: false,
    warningThrowAimX: 1,
    warningThrowAimY: 0,
    warningThrowAnimTimer: 0,
    hasLetter: false,
    carriedLetterId: null,
    carriedLetterChar: null,
    letterThrowAiming: false,
    letterThrowAimX: 1,
    letterThrowAimY: 0,
    letterThrowAnimTimer: 0,
    coopBoostCooldown: 0,
    coopBoostFlash: 0,
    launchGraceTimer: 0,
    risingLaunchTimer: 0,
    landingTimer: 0,
    highFallTimer: 0,
    highFallDuration: 1.05,
    fallPeakY: pelvisY,
    backflipActive: false,
    backflipFacing: 1,
    backflipDir: -1,
    backflipElapsed: 0,
    backflipDuration: 0.68,
    backflipProgress: 0,
    backflipAngle: 0,
    backflipAngVel: 0,
    backflipAngularMomentum: 0,
    backflipTuck: 0,
    backflipStartGroundY: floorY,
    backflipRecoveringEarly: false,
    backflipRecoverTarget: 0,
    backflipFootBalance: 0,
    backflipLandTimer: 0,
    backflipGraceTimer: 0,
    backflipPreTurnFacing: 1,
    turnVisualFacing: 1,
    turnAnimTimer: 0,
    turnAnimDuration: 0.17,
    moonwalkPhase: 'none',
    moonwalkTimer: 0,
    moonwalkDuration: 0,
    moonwalkGlidePhase: 0,
    moonwalkGlideDir: 0,
    moonwalkFacing: 1,
    moonwalkHandSide: 'right',
    moonwalkHatProgress: 0,
    moonwalkHatVisible: false,
    moonwalkHatBehindBack: false,
    moonwalkHatX: spawnX,
    moonwalkHatY: headY - 8,
    moonwalkHatAngle: 0,
    moonwalkHatScale: 0,
    moonwalkHeadTilt: 0,
    moonwalkLeftHeelLift: 0,
    moonwalkRightHeelLift: 0,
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
    trappedInBin: false,
    eliminated: false,
    superPowerTimer: 0,
    suppressedHangSurfaces: [],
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

    let shareA = 0.5;
    let shareB = 0.5;
    if (stickman.backflipActive) {
      if (c.a === 'neck') {
        shareA = 0.06;
        shareB = 0.94;
      } else if (c.b === 'neck') {
        shareA = 0.94;
        shareB = 0.06;
      }
    }

    const corrAx = offX * 2 * shareA;
    const corrAy = offY * 2 * shareA;
    const corrBx = offX * 2 * shareB;
    const corrBy = offY * 2 * shareB;

    pA.x += corrAx;
    pA.y += corrAy;
    pA.prevX += corrAx;
    pA.prevY += corrAy;

    pB.x -= corrBx;
    pB.y -= corrBy;
    pB.prevX -= corrBx;
    pB.prevY -= corrBy;
  }

  const ceilingPressed =
    pts.head.y <= SCREEN_MARGIN + pts.head.radius + 4.5 ||
    pts.neck.y <= SCREEN_MARGIN + pts.neck.radius + 4.5;

  // Self-collision / anti-overlap constraints across spine and limb pairs
  // (Skip head/neck-to-body lateral separation when pressed against the screen ceiling or tucking during a backflip)
  if (!ceilingPressed && !stickman.backflipActive) {
    enforceMinSeparation(pts.head, pts.pelvis, 27, 2.5, 0, 1);
    enforceMinSeparation(pts.head, pts.chest, 19, 2.2, 0, 1);
    enforceMinSeparation(pts.neck, pts.pelvis, 22, 2.2, 0, 1);
    enforceMinSeparation(pts.chest, pts.pelvis, 13, 2.2, 0, 1);

    enforceMinSeparation(pts.head, pts.lKnee, 18, 2.0, -0.3, 1);
    enforceMinSeparation(pts.head, pts.rKnee, 18, 2.0, 0.3, 1);
    enforceMinSeparation(pts.head, pts.lFoot, 22, 2.2, -0.3, 1);
    enforceMinSeparation(pts.head, pts.rFoot, 22, 2.2, 0.3, 1);
  }

  enforceMinSeparation(pts.head, pts.lHand, 14, 2.0, -1, 0.4);
  enforceMinSeparation(pts.head, pts.rHand, 14, 2.0, 1, 0.4);

  const f = stickman.facing;
  if ((stickman.moonwalkPhase ?? 'none') === 'none') {
    if (!allowLimbUncross || (pts.rFoot.x - pts.lFoot.x) * f >= 4.0) {
      enforceMinSeparation(pts.lFoot, pts.rFoot, 6.0, 1.8, 1, 0);
    }
    if (!allowLimbUncross || (pts.rKnee.x - pts.lKnee.x) * f >= 3.0) {
      enforceMinSeparation(pts.lKnee, pts.rKnee, 6.0, 1.8, 1, 0);
    }
  }
  if (!allowLimbUncross || (pts.rHand.x - pts.lHand.x) * f >= 4.0) {
    enforceMinSeparation(pts.lHand, pts.rHand, 6.0, 1.8, 1, 0);
  }
  if (!allowLimbUncross || (pts.rElbow.x - pts.lElbow.x) * f >= 4.0) {
    enforceMinSeparation(pts.lElbow, pts.rElbow, 6.0, 1.8, 1, 0);
  }

  const pelvisBendRefY = stickman.grounded ? stickman.groundY - 40.5 : pts.pelvis.y;
  const isBendingForHandReach =
    (stickman.interactReach !== null &&
      stickman.interactReach.active &&
      stickman.interactReach.limb === 'hand' &&
      (stickman.interactReach.targetY > pelvisBendRefY - 6 ||
        stickman.interactReach.targetKind === 'warningDismiss')) ||
    (stickman.swordPickupReach !== null &&
      stickman.swordPickupReach.active &&
      stickman.swordPickupReach.targetY > pelvisBendRefY - 12) ||
    (stickman.brushPickupReach != null &&
      stickman.brushPickupReach.active &&
      stickman.brushPickupReach.targetY > pelvisBendRefY - 12) ||
    (stickman.paintToolPickupReach != null &&
      stickman.paintToolPickupReach.active &&
      stickman.paintToolPickupReach.targetY > pelvisBendRefY - 12) ||
    (stickman.letterPickupReach != null &&
      stickman.letterPickupReach.active &&
      stickman.letterPickupReach.targetY > pelvisBendRefY - 12) ||
    (stickman.warningPickupReach != null &&
      stickman.warningPickupReach.active &&
      (stickman.warningPickupReach.source === 'world' ||
        stickman.warningPickupReach.targetY > pelvisBendRefY - 12));

  // Keep spine cleanly upright unless intentionally bending forward/downward, backflipping, dangling from Cursor grab, or ceiling-pressed
  const allowInvertedSpine =
    isBendingForHandReach || stickman.cursorGrabbed || ceilingPressed || Boolean(stickman.backflipActive);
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
  standingSurfaceKind: WindowSurfaceKind | null;
  standingSurfaceKey?: string;
  standingSurfaceY: number;
  hitLeftAppId: AppId | null;
  hitLeftEdgeX: number;
  hitRightAppId: AppId | null;
  hitRightEdgeX: number;
  hitRisingBottom: boolean;
  hitCeiling: boolean;
  leftWallIsBox?: boolean;
  rightWallIsBox?: boolean;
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
  solidRects: SolidBarrierRect[],
  extraSolidRects: SolidBarrierRect[] = []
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

  const combinedRects =
    extraSolidRects.length > 0 ? [...solidRects, ...extraSolidRects] : solidRects;

  for (const c of stickman.constraints) {
    const pA = pts[c.a];
    const pB = pts[c.b];
    const midX = (pA.x + pB.x) * 0.5;
    const midY = (pA.y + pB.y) * 0.5;
    const r = 3.5;

    for (const rect of combinedRects) {
      // Desktop windows are always enterable/traversable 2D layers and never solidify into closed boxes.
      if (rect.appId) {
        continue;
      }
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
  groundFriction = 0.99,
  options?: {
    moveDir?: number;
    leadingCrushEdge?: { appId: AppId; dir: -1 | 1 };
    shortcutSurfaces?: WindowSurface[];
    externalTrapBoxes?: PaintTrapBoxState[];
  }
): CollisionInfo {
  const floorY = worldHeight - TASKBAR_HEIGHT;
  const leadingCrushEdge = options?.leadingCrushEdge;
  const moveDir = options?.moveDir ?? 0;
  const shortcutSurfaces = options?.shortcutSurfaces ?? [];
  const externalTrapBoxes = options?.externalTrapBoxes ?? [];
  const browserSolid =
    shortcutSurfaces.length > 0 ? solidRects.find((s) => s.appId === 'browser') ?? null : null;

  const externalBoxCollisions = externalTrapBoxes.map((b) => getExternalTrapBoxSolids(b));
  const externalBoxMidpointRects: SolidBarrierRect[] = [];
  for (const entry of externalBoxCollisions) {
    if (entry.fullRect) {
      externalBoxMidpointRects.push(entry.fullRect);
    } else {
      for (const wr of entry.wallRects) {
        externalBoxMidpointRects.push(wr);
      }
    }
  }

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
    standingSurfaceKind: null,
    standingSurfaceY: floorY,
    hitLeftAppId: null,
    hitLeftEdgeX: 0,
    hitRightAppId: null,
    hitRightEdgeX: 0,
    hitRisingBottom: false,
    hitCeiling: false,
    leftWallIsBox: false,
    rightWallIsBox: false,
  };

  if (!stickman.dropToTaskbar || externalBoxMidpointRects.length > 0) {
    resolveSegmentMidpointsAgainstRects(
      stickman,
      stickman.dropToTaskbar ? [] : solidRects,
      externalBoxMidpointRects
    );
  }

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

  const pelvisRefX = stickman.points.pelvis.prevX;
  const pelvisFloorClearance = floorY - stickman.points.pelvis.y;
  const allowAirWindowWall = !stickman.grounded && pelvisFloorClearance > 48;
  const suspendOneWaySurfaces =
    Boolean(stickman.hangState?.active) ||
    stickman.hangPullUpTimer > 0 ||
    stickman.wallClingSide !== 0;

  // Keep top screen boundary strictly intact at SCREEN_MARGIN
  const effectiveCeilingY = SCREEN_MARGIN;

  const keys = Object.keys(stickman.points) as StickPointKey[];
  for (const key of keys) {
    const pt = stickman.points[key];
    const r = pt.radius;
    const allowFootDip =
      key === footReachKey &&
      reach !== null &&
      Math.abs(pt.x - reach.targetX) < 42 &&
      reach.targetY > pt.y - 16;
    const allowHandIntoTarget =
      key === handReachKey &&
      reach !== null &&
      Math.hypot(pt.x - reach.targetX, pt.y - reach.targetY) < 84;

    // 1. Desktop Windows (Layered 2D spaces) & Solid Start Menu (bypassed during hold-Down dropToTaskbar)
    if (!stickman.dropToTaskbar) {
    for (const rect of solidRects) {
      if (stickman.cursorGrabbed && rect.appId) {
        continue;
      }
      if (
        allowFootDip &&
        reach &&
        ((reach.targetY >= rect.y && reach.targetY <= rect.y + 42 && pt.y <= rect.y + 24) ||
          ((reach.targetKind === 'browserScrollDown' || reach.targetKind === 'browserScrollUp') &&
            pt.y <= rect.y + rect.height))
      ) {
        continue;
      }
      if (
        allowHandIntoTarget &&
        reach &&
        reach.appId === rect.appId
      ) {
        continue;
      }

      // Start Menu keeps full solid-rect physics; desktop windows never turn into solid boxes
      if (!rect.appId) {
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
        }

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
        }
        if (
          (res.hitLeft || (inVertSpan && Math.abs(pt.x - (rect.x - r)) <= 3)) &&
          (key === 'lHand' || key === 'rHand' || key === 'chest' || key === 'pelvis')
        ) {
          info.touchingRightWall = true;
          info.rightWallX = rect.x;
        }
        continue;
      }

      // During an active Cursor edge-smash on this window, only its leading exterior edge pushes an outside target
      // (never solidifies the window box, never blocks top/bottom/entry, and never ejects anyone inside).
      if (
        leadingCrushEdge &&
        leadingCrushEdge.appId === rect.appId &&
        stickman.insideWindowId !== rect.appId &&
        !stickman.cursorGrabbed
      ) {
        const inVertSpan = pt.y > rect.y - 4 && pt.y < rect.y + rect.height - 4;
        if (inVertSpan) {
          if (leadingCrushEdge.dir === -1 && pelvisRefX <= rect.x + 14) {
            if (pt.x > rect.x - r && pt.x < rect.x + 38) {
              const vx = pt.x - pt.prevX;
              pt.x = rect.x - r;
              if (vx > 0) pt.prevX = pt.x;
            }
          } else if (leadingCrushEdge.dir === 1 && pelvisRefX >= rect.x + rect.width - 14) {
            if (pt.x < rect.x + rect.width + r && pt.x > rect.x + rect.width - 38) {
              const vx = pt.x - pt.prevX;
              pt.x = rect.x + rect.width + r;
              if (vx < 0) pt.prevX = pt.x;
            }
          }
        }
      }

      // Layered Window Surfaces: Top Surface ('top') + usable Inner Floor ('inner')
      if (!suspendOneWaySurfaces && rect.width > 40 && rect.height > 60) {
        const innerY = rect.y + rect.height - INNER_FLOOR_INSET;
        const surfacePairs: Array<{ kind: WindowSurfaceKind; surfaceY: number }> = [
          { kind: 'top', surfaceY: rect.y },
        ];
        if (isInnerFloorUsable(innerY, floorY)) {
          surfacePairs.push({ kind: 'inner', surfaceY: innerY });
        }

        for (const surf of surfacePairs) {
          if (
            stickman.dropThroughTimer > 0 &&
            stickman.dropThroughAppId === rect.appId &&
            stickman.dropThroughKind === surf.kind
          ) {
            continue;
          }
          const withinX = pt.x >= rect.x - 4 && pt.x <= rect.x + rect.width + 4;
          if (!withinX) continue;
          if (isRectPointOccludedInSolids(solidRects, rect, pt.x, surf.surfaceY)) {
            continue;
          }

          if (key === 'lFoot' || key === 'rFoot') {
            const targetFootY = surf.surfaceY - r;
            const vy = pt.y - pt.prevY;
            const vx = pt.x - pt.prevX;
            const wasStandingHere =
              stickman.standingSurface?.appId === rect.appId &&
              stickman.standingSurface?.kind === surf.kind &&
              vy >= -0.85 &&
              pt.y >= targetFootY - 4 &&
              pt.y <= targetFootY + 12;
            const crossedFromAbove =
              vy >= -0.35 &&
              pt.prevY <= targetFootY + 4.5 &&
              pt.y >= targetFootY - 0.6;

            const ceilingPinnedAboveSurf =
              stickman.points.pelvis.y <= surf.surfaceY &&
              stickman.points.head.y <= SCREEN_MARGIN + stickman.points.head.radius + 5 &&
              pt.y >= targetFootY - 0.6 &&
              pt.y <= targetFootY + 20 &&
              vy >= -4.5;

            if (wasStandingHere || crossedFromAbove || ceilingPinnedAboveSurf) {
              pt.y = targetFootY;
              if (vy > 0) pt.prevY = pt.y;
              pt.prevX = pt.x - vx * groundFriction;

              info.grounded = true;
              info.standingOnWindow = true;
              if (surf.surfaceY <= info.groundSurfaceY) {
                info.groundSurfaceY = surf.surfaceY;
                info.standingWindowId = rect.appId;
                info.standingSurfaceKind = surf.kind;
                info.standingSurfaceY = surf.surfaceY;
              }
              if (surf.kind === 'top' && rect.risingVelocityY < -40 && pt.y <= rect.y + 32) {
                info.hitRisingBottom = true;
              }
            } else if (
              surf.kind === 'top' &&
              rect.risingVelocityY < -40 &&
              pt.y <= rect.y + 32 &&
              pt.y >= rect.y - 16
            ) {
              info.hitRisingBottom = true;
            }
          } else if (key === 'lKnee' || key === 'rKnee') {
            if (
              stickman.standingSurface?.appId === rect.appId &&
              stickman.standingSurface?.kind === surf.kind
            ) {
              const kneeInset = Math.min(12.5, Math.max(4.5, (surf.surfaceY - SCREEN_MARGIN) * 0.25));
              const minKneeY = surf.surfaceY - kneeInset;
              if (pt.y > minKneeY) {
                pt.y = minKneeY;
                if (pt.prevY > minKneeY) pt.prevY = minKneeY;
              }
            }
          }
        }
      }

      // Browser Shortcut Top & Bottom Surfaces (one-way standable platforms inside Browser, plus dropped world Warning banner)
      if (!suspendOneWaySurfaces && shortcutSurfaces.length > 0 && !stickman.cursorGrabbed) {
        for (const sSurf of shortcutSurfaces) {
          const isWorldWarning = sSurf.surfaceKey === 'warning:world:top';
          if (!browserSolid && !isWorldWarning) continue;
          if (
            stickman.dropThroughTimer > 0 &&
            stickman.dropThroughAppId === sSurf.appId &&
            stickman.dropThroughKind === sSurf.kind &&
            stickman.dropThroughSurfaceKey === sSurf.surfaceKey
          ) {
            continue;
          }
          if (
            stickman.dropThroughTimer > 0 &&
            stickman.dropThroughKind === 'warningTop' &&
            sSurf.kind !== 'warningBottom'
          ) {
            const warnTopSurf = shortcutSurfaces.find((s) => s.kind === 'warningTop');
            const warnBottomSurf = shortcutSurfaces.find((s) => s.kind === 'warningBottom');
            if (
              warnTopSurf &&
              warnBottomSurf &&
              sSurf.surfaceY >= warnTopSurf.surfaceY - 2 &&
              sSurf.surfaceY < warnBottomSurf.surfaceY - 2
            ) {
              continue;
            }
          }
          const withinShortcutX =
            sSurf.kind === 'textLine'
              ? pt.x >= sSurf.minX - 2 && pt.x <= sSurf.maxX + 2
              : pt.x >= sSurf.rect.x - 3 && pt.x <= sSurf.rect.x + sSurf.rect.width + 3;
          if (!withinShortcutX) continue;
          const occludeExclude = isWorldWarning
            ? solidRects.find((sr) => sr.appId === sSurf.appId)
            : browserSolid;
          if (occludeExclude && isRectPointOccludedInSolids(solidRects, occludeExclude, pt.x, sSurf.surfaceY)) {
            continue;
          }
          if (key === 'lFoot' || key === 'rFoot') {
            if (
              key === footReachKey &&
              reach &&
              reach.active &&
              (reach.targetKind === 'browserScrollDown' || reach.targetKind === 'browserScrollUp')
            ) {
              continue;
            }
            const targetFootY = sSurf.surfaceY - r;
            const vy = pt.y - pt.prevY;
            const vx = pt.x - pt.prevX;
            const wasStandingHere =
              stickman.standingSurface?.appId === sSurf.appId &&
              stickman.standingSurface?.kind === sSurf.kind &&
              stickman.standingSurface?.surfaceKey === sSurf.surfaceKey &&
              vy >= -0.85 &&
              pt.y >= targetFootY - 4 &&
              pt.y <= targetFootY + 12;
            const crossedFromAbove =
              vy >= -0.35 &&
              pt.prevY <= targetFootY + 4.5 &&
              pt.y >= targetFootY - 0.6;
            if (wasStandingHere || crossedFromAbove) {
              pt.y = targetFootY;
              if (vy > 0) pt.prevY = pt.y;
              pt.prevX = pt.x - vx * groundFriction;
              info.grounded = true;
              info.standingOnWindow = true;
              if (sSurf.surfaceY <= info.groundSurfaceY) {
                info.groundSurfaceY = sSurf.surfaceY;
                info.standingWindowId = sSurf.appId;
                info.standingSurfaceKind = sSurf.kind;
                info.standingSurfaceKey = sSurf.surfaceKey;
                info.standingSurfaceY = sSurf.surfaceY;
              }
            }
          } else if (key === 'lKnee' || key === 'rKnee') {
            if (
              stickman.standingSurface?.appId === sSurf.appId &&
              stickman.standingSurface?.kind === sSurf.kind &&
              stickman.standingSurface?.surfaceKey === sSurf.surfaceKey
            ) {
              const kneeInset = Math.min(12.5, Math.max(4.5, (sSurf.surfaceY - SCREEN_MARGIN) * 0.25));
              const minKneeY = sSurf.surfaceY - kneeInset;
              if (pt.y > minKneeY) {
                pt.y = minKneeY;
                if (pt.prevY > minKneeY) pt.prevY = minKneeY;
              }
            }
          }
        }
      }

      // Outer Side Edges: ONLY solid in upper/mid outer wall-cling band when approaching from outside.
      // Lower side doorway (toward inner floor) and already-inside actors traverse window sides freely.
      const isDroppingFromWindow =
        stickman.hangDropAnimTimer > 0 ||
        (stickman.dropThroughTimer > 0 &&
          stickman.dropThroughAppId === rect.appId &&
          !isInPagePlatformKind(stickman.dropThroughKind));
      const isInsideThisWindow = stickman.insideWindowId === rect.appId;
      const comingFromWallJump =
        stickman.wallJumpLockTimer > 0 && stickman.lastWallClingSide !== 0;
      const doorwayTopY = comingFromWallJump
        ? rect.y + rect.height - 22
        : rect.y + rect.height * 0.54;
      const inUpperOuterBand =
        stickman.wallClingSide !== 0 || stickman.points.pelvis.y < doorwayTopY;
      if (allowAirWindowWall && !isDroppingFromWindow && !isInsideThisWindow && inUpperOuterBand) {
        const isLowerLimb =
          key === 'lKnee' || key === 'rKnee' || key === 'lFoot' || key === 'rFoot';
        const vertStart = isLowerLimb ? rect.y + 3 : rect.y - 4;
        const inVertSpan = pt.y > vertStart && pt.y < rect.y + rect.height - 6;
        const canRegisterWallContact =
          key === 'lHand' ||
          key === 'rHand' ||
          key === 'chest' ||
          key === 'pelvis' ||
          (isLowerLimb && pt.y <= rect.y + 44 && stickman.points.pelvis.y >= rect.y - 34);
        if (inVertSpan) {
          const checkLeftOuter =
            (stickman.wallClingSide === 1 || (moveDir === 1 && pelvisRefX <= rect.x + 2)) &&
            !isRectPointOccludedInSolids(solidRects, rect, rect.x, pt.y, 2);
          const checkRightOuter =
            (stickman.wallClingSide === -1 ||
              (moveDir === -1 && pelvisRefX >= rect.x + rect.width - 2)) &&
            !isRectPointOccludedInSolids(solidRects, rect, rect.x + rect.width, pt.y, 2);

          if (checkLeftOuter && pt.x > rect.x - r && pt.x < rect.x + 18) {
            const vx = pt.x - pt.prevX;
            pt.x = rect.x - r;
            if (vx > 0) pt.prevX = pt.x;
            else if (pt.prevX > pt.x + 0.25) pt.prevX = pt.x + 0.25;

            if (canRegisterWallContact) {
              info.touchingRightWall = true;
              info.rightWallX = rect.x;
              info.hitRightAppId = rect.appId;
              info.hitRightEdgeX = rect.x;
              info.rightWallTopY = rect.y;
            }
          } else if (
            checkLeftOuter &&
            Math.abs(pt.x - (rect.x - r)) <= 3 &&
            canRegisterWallContact
          ) {
            info.touchingRightWall = true;
            info.rightWallX = rect.x;
            info.hitRightAppId = rect.appId;
            info.hitRightEdgeX = rect.x;
            info.rightWallTopY = rect.y;
          }

          if (
            checkRightOuter &&
            pt.x < rect.x + rect.width + r &&
            pt.x > rect.x + rect.width - 18
          ) {
            const vx = pt.x - pt.prevX;
            pt.x = rect.x + rect.width + r;
            if (vx < 0) pt.prevX = pt.x;
            else if (pt.prevX < pt.x - 0.25) pt.prevX = pt.x - 0.25;

            if (canRegisterWallContact) {
              info.touchingLeftWall = true;
              info.leftWallX = rect.x + rect.width;
              info.hitLeftAppId = rect.appId;
              info.hitLeftEdgeX = rect.x + rect.width;
              info.leftWallTopY = rect.y;
            }
          } else if (
            checkRightOuter &&
            Math.abs(pt.x - (rect.x + rect.width + r)) <= 3 &&
            canRegisterWallContact
          ) {
            info.touchingLeftWall = true;
            info.leftWallX = rect.x + rect.width;
            info.hitLeftAppId = rect.appId;
            info.hitLeftEdgeX = rect.x + rect.width;
            info.leftWallTopY = rect.y;
          }
        }
      }
    }
    }

    // 1b. External Paint trap boxes: block entry completely for non-trapped players,
    // allow standing on intact top wall & wall-clinging onto intact outer side walls.
    if (externalBoxCollisions.length > 0) {
      const isBoxWallGripKey =
        key === 'lHand' ||
        key === 'rHand' ||
        key === 'chest' ||
        key === 'pelvis' ||
        key === 'lKnee' ||
        key === 'rKnee' ||
        key === 'lFoot' ||
        key === 'rFoot';
      for (const boxCol of externalBoxCollisions) {
        if (boxCol.fullRect) {
          const bRect = boxCol.fullRect;
          const res = resolvePointAgainstRect(pt, bRect, groundFriction);
          const onTopBand =
            pt.x >= bRect.x - 4 &&
            pt.x <= bRect.x + bRect.width + 4 &&
            pt.y >= bRect.y - r - 2.2 &&
            pt.y <= bRect.y - r + 2.0;

          if ((res.hitTop || onTopBand) && (key === 'lFoot' || key === 'rFoot' || key === 'pelvis')) {
            info.grounded = true;
            if (bRect.y <= info.groundSurfaceY) {
              info.groundSurfaceY = bRect.y;
              info.standingWindowId = null;
              info.standingSurfaceKind = null;
              info.standingSurfaceKey = undefined;
              info.standingSurfaceY = bRect.y;
            }
          }

          const inVertSpan = pt.y > bRect.y - 4 && pt.y < bRect.y + bRect.height - 2;
          const lowerOk =
            key !== 'lKnee' &&
            key !== 'rKnee' &&
            key !== 'lFoot' &&
            key !== 'rFoot'
              ? true
              : pt.y <= bRect.y + 44 && stickman.points.pelvis.y >= bRect.y - 34;

          if (
            isBoxWallGripKey &&
            lowerOk &&
            (res.hitRight || (inVertSpan && Math.abs(pt.x - (bRect.x + bRect.width + r)) <= 3.5))
          ) {
            info.touchingLeftWall = true;
            info.leftWallX = bRect.x + bRect.width;
            info.leftWallTopY = bRect.y;
            info.leftWallIsBox = true;
          }
          if (
            isBoxWallGripKey &&
            lowerOk &&
            (res.hitLeft || (inVertSpan && Math.abs(pt.x - (bRect.x - r)) <= 3.5))
          ) {
            info.touchingRightWall = true;
            info.rightWallX = bRect.x;
            info.rightWallTopY = bRect.y;
            info.rightWallIsBox = true;
          }
        } else {
          for (const wr of boxCol.wallRects) {
            const res = resolvePointAgainstRect(pt, wr, groundFriction);
            if (wr.side === 'top') {
              const onTopBand =
                pt.x >= wr.x - 4 &&
                pt.x <= wr.x + wr.width + 4 &&
                pt.y >= wr.y - r - 2.2 &&
                pt.y <= wr.y - r + 2.0;
              if ((res.hitTop || onTopBand) && (key === 'lFoot' || key === 'rFoot' || key === 'pelvis')) {
                info.grounded = true;
                if (wr.y <= info.groundSurfaceY) {
                  info.groundSurfaceY = wr.y;
                  info.standingWindowId = null;
                  info.standingSurfaceKind = null;
                  info.standingSurfaceKey = undefined;
                  info.standingSurfaceY = wr.y;
                }
              }
            }
            if (wr.side === 'right') {
              const inVertSpan = pt.y > boxCol.extTop - 4 && pt.y < boxCol.extBottom - 2;
              if (
                isBoxWallGripKey &&
                (res.hitRight || (inVertSpan && Math.abs(pt.x - (boxCol.extRight + r)) <= 3.5))
              ) {
                info.touchingLeftWall = true;
                info.leftWallX = boxCol.extRight;
                info.leftWallTopY = boxCol.extTop;
                info.leftWallIsBox = true;
              }
            }
            if (wr.side === 'left') {
              const inVertSpan = pt.y > boxCol.extTop - 4 && pt.y < boxCol.extBottom - 2;
              if (
                isBoxWallGripKey &&
                (res.hitLeft || (inVertSpan && Math.abs(pt.x - (boxCol.extLeft - r)) <= 3.5))
              ) {
                info.touchingRightWall = true;
                info.rightWallX = boxCol.extLeft;
                info.rightWallTopY = boxCol.extTop;
                info.rightWallIsBox = true;
              }
            }
          }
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
    if (pt.y <= effectiveCeilingY + r) {
      const vy = pt.y - pt.prevY;
      pt.y = effectiveCeilingY + r;
      if (vy < 0) {
        pt.prevY = pt.y;
        if (key === 'head' || key === 'neck' || key === 'chest') {
          info.hitCeiling = true;
        }
      } else if (pt.prevY < pt.y) {
        pt.prevY = pt.y;
      }
    }

    // 3. Taskbar floor
    const effectiveFloorY =
      allowFootDip && reach && reach.targetY >= floorY
        ? Math.min(worldHeight - SCREEN_MARGIN, Math.max(floorY, reach.targetY + r + 2))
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
        if (floorY <= info.groundSurfaceY) {
          info.groundSurfaceY = floorY;
          info.standingWindowId = null;
          info.standingSurfaceKind = null;
          info.standingSurfaceKey = undefined;
          info.standingSurfaceY = floorY;
        }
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
  dt: number,
  leadingCrushEdge?: { appId: AppId; dir: -1 | 1 }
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
    standingSurfaceKind: null,
    standingSurfaceY: world.height - TASKBAR_HEIGHT,
    hitLeftAppId: null,
    hitLeftEdgeX: 0,
    hitRightAppId: null,
    hitRightEdgeX: 0,
    hitRisingBottom: false,
    hitCeiling: false,
  };
  const shortcutSurfaces = getBrowserShortcutSurfaces(world);
  for (let i = 0; i < 3; i++) {
    solveConstraints(stickman, i % 2 === 1);
    info = solveStickmanCollisions(stickman, world.width, world.height, solidRects, 0.92, {
      leadingCrushEdge,
      shortcutSurfaces,
    });
  }
  clampStickmanToViewport(stickman, world.width, world.height);
  return info;
}

export function clampStickmanToViewport(
  stickman: Stickman,
  worldWidth: number,
  worldHeight: number
): void {
  if (worldWidth <= 0 || worldHeight <= 0) return;
  const floorY = worldHeight - TASKBAR_HEIGHT;
  const reach = stickman.interactReach;
  const footReachKey: StickPointKey | null =
    reach && reach.active && reach.limb === 'foot'
      ? reach.side === 'right'
        ? 'rFoot'
        : 'lFoot'
      : null;

  const keys = Object.keys(stickman.points) as StickPointKey[];
  for (const k of keys) {
    const pt = stickman.points[k];
    const r = pt.radius;
    const minX = Math.min(worldWidth * 0.5, SCREEN_MARGIN + r);
    const maxX = Math.max(minX, worldWidth - SCREEN_MARGIN - r);
    const minY = Math.min(worldHeight * 0.5, SCREEN_MARGIN + r);

    const allowFootDip =
      k === footReachKey &&
      reach !== null &&
      Math.abs(pt.x - reach.targetX) < 42 &&
      reach.targetY >= floorY;
    const effectiveBottom = allowFootDip
      ? Math.min(worldHeight - SCREEN_MARGIN, Math.max(floorY, reach.targetY + r + 2))
      : Math.min(floorY, worldHeight - SCREEN_MARGIN);
    const maxY = Math.max(minY, effectiveBottom - r);

    if (pt.x < minX) {
      const vx = pt.x - pt.prevX;
      pt.x = minX;
      if (vx < 0 || pt.prevX < minX) pt.prevX = minX;
    } else if (pt.x > maxX) {
      const vx = pt.x - pt.prevX;
      pt.x = maxX;
      if (vx > 0 || pt.prevX > maxX) pt.prevX = maxX;
    }

    if (pt.y < minY) {
      const vy = pt.y - pt.prevY;
      pt.y = minY;
      if (vy < 0 || pt.prevY < minY) pt.prevY = minY;
    } else if (pt.y > maxY) {
      const vy = pt.y - pt.prevY;
      pt.y = maxY;
      if (vy > 0 || pt.prevY > maxY) pt.prevY = maxY;
    }
  }
}

function addSuppressedHangSurface(
  stickman: Stickman,
  appId: AppId,
  kind: WindowSurfaceKind
): void {
  if (!stickman.suppressedHangSurfaces) {
    stickman.suppressedHangSurfaces = [];
  }
  if (!stickman.suppressedHangSurfaces.some((s) => s.appId === appId && s.kind === kind)) {
    stickman.suppressedHangSurfaces.push({ appId, kind });
  }
}

function removeSuppressedHangSurface(
  stickman: Stickman,
  appId: AppId,
  kind: WindowSurfaceKind
): void {
  if (!stickman.suppressedHangSurfaces || stickman.suppressedHangSurfaces.length === 0) return;
  stickman.suppressedHangSurfaces = stickman.suppressedHangSurfaces.filter(
    (s) => !(s.appId === appId && s.kind === kind)
  );
}

function isHangSurfaceSuppressed(
  stickman: Stickman,
  appId: AppId,
  kind: WindowSurfaceKind
): boolean {
  return Boolean(
    stickman.suppressedHangSurfaces?.some((s) => s.appId === appId && s.kind === kind)
  );
}

function pruneSuppressedHangSurfaces(stickman: Stickman, world: DesktopWorld): void {
  const list = stickman.suppressedHangSurfaces;
  if (!list || list.length === 0) return;
  const pts = stickman.points;
  const footY = Math.max(pts.lFoot.y, pts.rFoot.y) + 4.5;
  stickman.suppressedHangSurfaces = list.filter((entry) => {
    const s = findWindowSurface(world, entry.appId, entry.kind);
    if (!s) return false;
    const withinHorizontalBoundary =
      pts.pelvis.x >= s.rect.x - 16 && pts.pelvis.x <= s.rect.x + s.rect.width + 16;
    if (!withinHorizontalBoundary) return false;
    const cleanlyAboveSurface = pts.pelvis.y < s.surfaceY - 22 && footY < s.surfaceY - 4;
    if (cleanlyAboveSurface) return false;
    const cleanlyFarBelowBottom =
      pts.head.y - 26 > s.hangY + 24 && pts.pelvis.y > s.hangY + 92;
    if (cleanlyFarBelowBottom) return false;
    return true;
  });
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
  wallEdgeX: number,
  externalTrapBoxes: PaintTrapBoxState[] = []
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
      if (rect.appId && isRectPointOccludedInSolids(solidRects, rect, edge, pts.pelvis.y, 2)) {
        continue;
      }
      if (bodyBottom > rect.y + 2 && bodyTop < rect.y + rect.height - 4) {
        return true;
      }
    }
  }
  for (const box of externalTrapBoxes) {
    const col = getExternalTrapBoxSolids(box);
    const edge = side === -1 ? col.extRight : col.extLeft;
    if (Math.abs(edge - wallEdgeX) <= 10) {
      const wall = side === -1 ? box.walls.right : box.walls.left;
      if (
        wall.intact &&
        !isPointInTrapWallGap(pts.pelvis.y, box.rect.y, box.rect.height, wall) &&
        bodyBottom > col.extTop + 2 &&
        bodyTop < col.extBottom - 4
      ) {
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
  pelvisY: number,
  externalTrapBoxes: PaintTrapBoxState[] = []
): number {
  let bestTopY = 0;
  for (const rect of solidRects) {
    const edge = side === -1 ? rect.x + rect.width : rect.x;
    if (Math.abs(edge - wallEdgeX) <= 12) {
      if (rect.appId && isRectPointOccludedInSolids(solidRects, rect, edge, pelvisY, 2)) {
        continue;
      }
      if (pelvisY + 24 >= rect.y && pelvisY - 48 <= rect.y + rect.height) {
        if (bestTopY === 0 || rect.y < bestTopY) {
          bestTopY = rect.y;
        }
      }
    }
  }
  for (const box of externalTrapBoxes) {
    const col = getExternalTrapBoxSolids(box);
    const edge = side === -1 ? col.extRight : col.extLeft;
    if (Math.abs(edge - wallEdgeX) <= 12) {
      const wall = side === -1 ? box.walls.right : box.walls.left;
      if (
        wall.intact &&
        pelvisY + 24 >= col.extTop &&
        pelvisY - 48 <= col.extBottom
      ) {
        if (bestTopY === 0 || col.extTop < bestTopY) {
          bestTopY = col.extTop;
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
  stickman.wallReleaseTimer = 0;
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

function resetBackflipState(stickman: Stickman): void {
  stickman.backflipActive = false;
  stickman.backflipProgress = 0;
  stickman.backflipAngle = 0;
  stickman.backflipAngVel = 0;
  stickman.backflipAngularMomentum = 0;
  stickman.backflipTuck = 0;
  stickman.backflipRecoveringEarly = false;
  stickman.backflipRecoverTarget = 0;
  stickman.backflipFootBalance = 0;
  stickman.backflipStartGroundY = undefined;
}

function resetMoonwalkState(stickman: Stickman): void {
  stickman.moonwalkPhase = 'none';
  stickman.moonwalkTimer = 0;
  stickman.moonwalkDuration = 0;
  stickman.moonwalkGlidePhase = 0;
  stickman.moonwalkGlideDir = 0;
  stickman.moonwalkHatProgress = 0;
  stickman.moonwalkHatVisible = false;
  stickman.moonwalkHatBehindBack = false;
  stickman.moonwalkHatScale = 0;
  stickman.moonwalkHatAngle = 0;
  stickman.moonwalkHeadTilt = 0;
  stickman.moonwalkLeftHeelLift = 0;
  stickman.moonwalkRightHeelLift = 0;
}

function findBackflipLandingSurfaceY(
  world: DesktopWorld,
  stickman: Stickman,
  x: number,
  neckY: number,
  neckVy: number,
  neckVx: number,
  flipGravity: number
): number {
  const floorY = world.height - TASKBAR_HEIGHT;
  let bestY = floorY;
  const predictedApexNeckY =
    neckVy < 0 ? neckY - (neckVy * neckVy) / (2 * flipGravity) : neckY;
  const nearLeadX = clamp(
    x + neckVx * 0.08,
    SCREEN_MARGIN + 10,
    world.width - SCREEN_MARGIN - 10
  );

  const checkSurface = (s: WindowSurface, isOneWay: boolean) => {
    if (
      stickman.dropThroughTimer > 0 &&
      stickman.dropThroughAppId === s.appId &&
      stickman.dropThroughKind === s.kind &&
      (!s.surfaceKey || stickman.dropThroughSurfaceKey === s.surfaceKey)
    ) {
      return;
    }
    const targetNeckYForS = s.surfaceY - 68.5;
    const remDyS = Math.max(0, targetNeckYForS - neckY);
    const discS = Math.max(0, neckVy * neckVy + 2 * flipGravity * remDyS);
    const tToS = clamp((-neckVy + Math.sqrt(discS)) / flipGravity, 0.06, 0.36);
    const trajLeadX = clamp(
      x + neckVx * tToS,
      SCREEN_MARGIN + 10,
      world.width - SCREEN_MARGIN - 10
    );
    const xPad = s.kind === 'textLine' ? 2 : 4;
    const withinX =
      (x >= s.minX - xPad && x <= s.maxX + xPad) ||
      (nearLeadX >= s.minX - xPad && nearLeadX <= s.maxX + xPad) ||
      (trajLeadX >= s.minX - xPad && trajLeadX <= s.maxX + xPad);
    if (!withinX) return;

    const isWorldWarn = s.surfaceKey?.startsWith('warning:world') ?? false;
    const checkOccX = x >= s.minX - xPad && x <= s.maxX + xPad ? x : trajLeadX;
    if (!isWorldWarn && isPointOccludedByFrontWindow(world, s.appId, checkOccX, s.surfaceY)) {
      return;
    }

    // Must be reachable below apex and below neck pivot
    if (s.surfaceY < predictedApexNeckY + 51.5 || s.surfaceY <= neckY + 1.5) {
      return;
    }

    const canLandOnSurface = isOneWay
      ? predictedApexNeckY <= s.surfaceY - 57.5
      : neckY + 35.5 <= s.surfaceY + 6 ||
        (neckVy < 0 && predictedApexNeckY <= s.surfaceY - 61.5 && neckY + 33.5 <= s.surfaceY + 32);
    if (!canLandOnSurface) return;

    if (s.surfaceY < bestY) {
      bestY = s.surfaceY;
    }
  };

  for (const s of getOpenWindowSurfaces(world)) {
    checkSurface(s, s.kind === 'inner');
  }
  for (const s of getBrowserShortcutSurfaces(world)) {
    checkSurface(s, true);
  }
  for (const box of world.paintTrapBoxes ?? []) {
    if (!box.active || box.isDrawing || box.targetStickmanId === stickman.id) continue;
    if (!box.walls.top.intact || hasPassableTrapWallGap(box.walls.top)) continue;
    const col = getExternalTrapBoxSolids(box);
    checkSurface(
      {
        appId: box.insideWindowId ?? 'paint',
        kind: 'top',
        rect: {
          x: col.extLeft,
          y: col.extTop,
          width: col.extRight - col.extLeft,
          height: col.extBottom - col.extTop,
        },
        surfaceY: col.extTop,
        hangY: col.extTop,
        minX: col.extLeft,
        maxX: col.extRight,
      },
      false
    );
  }
  return bestY;
}

function isPointInTrapWallGap(
  coord: number,
  wallStart: number,
  wallLen: number,
  wall: { intact: boolean; gaps?: PaintGapSpan[] }
): boolean {
  if (!wall.intact) return true;
  if (!wall.gaps || wall.gaps.length === 0 || wallLen <= 1) return false;
  const u = clamp((coord - wallStart) / wallLen, 0, 1);
  for (const g of wall.gaps) {
    if (g.u1 - g.u0 >= 0.2 && u >= g.u0 && u <= g.u1) {
      return true;
    }
  }
  return false;
}

function hasPassableTrapWallGap(wall: { intact: boolean; gaps?: PaintGapSpan[] }): boolean {
  if (!wall.intact) return true;
  return Boolean(wall.gaps && wall.gaps.some((g) => g.u1 - g.u0 >= 0.2));
}

function getTrapWallRemainingIntervals(gaps?: PaintGapSpan[]): Array<{ u0: number; u1: number }> {
  if (!gaps || gaps.length === 0) return [{ u0: 0, u1: 1 }];
  const passable = gaps
    .filter((g) => g.u1 - g.u0 >= 0.2)
    .map((g) => ({ u0: clamp(g.u0, 0, 1), u1: clamp(g.u1, 0, 1) }))
    .sort((a, b) => a.u0 - b.u0);
  if (passable.length === 0) return [{ u0: 0, u1: 1 }];
  const out: Array<{ u0: number; u1: number }> = [];
  let cur = 0;
  for (const g of passable) {
    if (g.u0 - cur > 0.02) {
      out.push({ u0: cur, u1: g.u0 });
    }
    cur = Math.max(cur, g.u1);
  }
  if (1 - cur > 0.02) {
    out.push({ u0: cur, u1: 1 });
  }
  return out;
}

function getExternalTrapBoxSolids(box: PaintTrapBoxState): {
  extLeft: number;
  extTop: number;
  extRight: number;
  extBottom: number;
  fullRect: SolidBarrierRect | null;
  wallRects: Array<SolidBarrierRect & { side: 'top' | 'right' | 'bottom' | 'left' }>;
} {
  const halfThick = Math.max(1.75, box.wallThickness * 0.45);
  const extLeft = box.rect.x - halfThick;
  const extTop = box.rect.y - halfThick;
  const extRight = box.rect.x + box.rect.width + halfThick;
  const extBottom = box.rect.y + box.rect.height + halfThick;
  const wTop = box.walls.top;
  const wRight = box.walls.right;
  const wBottom = box.walls.bottom;
  const wLeft = box.walls.left;

  const allClosed =
    wTop.intact &&
    wRight.intact &&
    wBottom.intact &&
    wLeft.intact &&
    !hasPassableTrapWallGap(wTop) &&
    !hasPassableTrapWallGap(wRight) &&
    !hasPassableTrapWallGap(wBottom) &&
    !hasPassableTrapWallGap(wLeft);

  if (allClosed) {
    return {
      extLeft,
      extTop,
      extRight,
      extBottom,
      fullRect: {
        x: extLeft,
        y: extTop,
        width: extRight - extLeft,
        height: extBottom - extTop,
        risingVelocityY: 0,
      },
      wallRects: [],
    };
  }

  const wallRects: Array<SolidBarrierRect & { side: 'top' | 'right' | 'bottom' | 'left' }> = [];
  const stripThick = Math.max(5.5, halfThick * 2);

  if (wTop.intact) {
    for (const iv of getTrapWallRemainingIntervals(wTop.gaps)) {
      const x0 = box.rect.x + iv.u0 * box.rect.width - (iv.u0 <= 0.02 ? halfThick : 0);
      const x1 = box.rect.x + iv.u1 * box.rect.width + (iv.u1 >= 0.98 ? halfThick : 0);
      if (x1 - x0 > 2) {
        wallRects.push({
          side: 'top',
          x: x0,
          y: extTop,
          width: x1 - x0,
          height: stripThick,
          risingVelocityY: 0,
        });
      }
    }
  }
  if (wBottom.intact) {
    for (const iv of getTrapWallRemainingIntervals(wBottom.gaps)) {
      const x0 = box.rect.x + iv.u0 * box.rect.width - (iv.u0 <= 0.02 ? halfThick : 0);
      const x1 = box.rect.x + iv.u1 * box.rect.width + (iv.u1 >= 0.98 ? halfThick : 0);
      if (x1 - x0 > 2) {
        wallRects.push({
          side: 'bottom',
          x: x0,
          y: extBottom - stripThick,
          width: x1 - x0,
          height: stripThick,
          risingVelocityY: 0,
        });
      }
    }
  }
  if (wLeft.intact) {
    for (const iv of getTrapWallRemainingIntervals(wLeft.gaps)) {
      const y0 = box.rect.y + iv.u0 * box.rect.height - (iv.u0 <= 0.02 ? halfThick : 0);
      const y1 = box.rect.y + iv.u1 * box.rect.height + (iv.u1 >= 0.98 ? halfThick : 0);
      if (y1 - y0 > 2) {
        wallRects.push({
          side: 'left',
          x: extLeft,
          y: y0,
          width: stripThick,
          height: y1 - y0,
          risingVelocityY: 0,
        });
      }
    }
  }
  if (wRight.intact) {
    for (const iv of getTrapWallRemainingIntervals(wRight.gaps)) {
      const y0 = box.rect.y + iv.u0 * box.rect.height - (iv.u0 <= 0.02 ? halfThick : 0);
      const y1 = box.rect.y + iv.u1 * box.rect.height + (iv.u1 >= 0.98 ? halfThick : 0);
      if (y1 - y0 > 2) {
        wallRects.push({
          side: 'right',
          x: extRight - stripThick,
          y: y0,
          width: stripThick,
          height: y1 - y0,
          risingVelocityY: 0,
        });
      }
    }
  }

  return { extLeft, extTop, extRight, extBottom, fullRect: null, wallRects };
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
  if (stickman.dropThroughTimer > 0) {
    stickman.dropThroughTimer = Math.max(0, stickman.dropThroughTimer - clampedDt);
    if (stickman.dropThroughTimer <= 0) {
      stickman.dropThroughAppId = null;
      stickman.dropThroughKind = null;
      stickman.dropThroughSurfaceKey = null;
    }
  }
  if (stickman.hangDropAnimTimer > 0) {
    stickman.hangDropAnimTimer = Math.max(0, stickman.hangDropAnimTimer - clampedDt);
  }
  if (stickman.hangClimbCooldown && stickman.hangClimbCooldown > 0) {
    stickman.hangClimbCooldown = Math.max(0, stickman.hangClimbCooldown - clampedDt);
  }
  if (stickman.dashTimer > 0) stickman.dashTimer = Math.max(0, stickman.dashTimer - clampedDt);
  if (stickman.dashCooldown > 0) stickman.dashCooldown = Math.max(0, stickman.dashCooldown - clampedDt);
  if (stickman.attackTimer > 0) stickman.attackTimer = Math.max(0, stickman.attackTimer - clampedDt);
  if (stickman.attackCooldown > 0) stickman.attackCooldown = Math.max(0, stickman.attackCooldown - clampedDt);
  if (stickman.attackComboWindow > 0) stickman.attackComboWindow = Math.max(0, stickman.attackComboWindow - clampedDt);
  if (stickman.hangKickTimer > 0) stickman.hangKickTimer = Math.max(0, stickman.hangKickTimer - clampedDt);
  if (stickman.swordSwingTimer > 0) stickman.swordSwingTimer = Math.max(0, stickman.swordSwingTimer - clampedDt);
  if (stickman.swordSwingCooldown > 0) stickman.swordSwingCooldown = Math.max(0, stickman.swordSwingCooldown - clampedDt);
  if (stickman.swordThrowAnimTimer > 0) stickman.swordThrowAnimTimer = Math.max(0, stickman.swordThrowAnimTimer - clampedDt);
  if (stickman.paintToolUseTimer && stickman.paintToolUseTimer > 0) {
    stickman.paintToolUseTimer = Math.max(0, stickman.paintToolUseTimer - clampedDt);
  }
  if (stickman.paintToolSprayCooldown && stickman.paintToolSprayCooldown > 0) {
    stickman.paintToolSprayCooldown = Math.max(0, stickman.paintToolSprayCooldown - clampedDt);
  }
  if (stickman.paintToolThrowAnimTimer && stickman.paintToolThrowAnimTimer > 0) {
    stickman.paintToolThrowAnimTimer = Math.max(0, stickman.paintToolThrowAnimTimer - clampedDt);
  }
  if (stickman.warningThrowAnimTimer && stickman.warningThrowAnimTimer > 0) {
    stickman.warningThrowAnimTimer = Math.max(0, stickman.warningThrowAnimTimer - clampedDt);
  }
  if (stickman.letterThrowAnimTimer && stickman.letterThrowAnimTimer > 0) {
    stickman.letterThrowAnimTimer = Math.max(0, stickman.letterThrowAnimTimer - clampedDt);
  }
  if (stickman.coopBoostCooldown > 0) stickman.coopBoostCooldown = Math.max(0, stickman.coopBoostCooldown - clampedDt);
  if (stickman.coopBoostFlash > 0) stickman.coopBoostFlash = Math.max(0, stickman.coopBoostFlash - clampedDt * 3);
  if (stickman.launchGraceTimer > 0) stickman.launchGraceTimer = Math.max(0, stickman.launchGraceTimer - clampedDt);
  if (stickman.risingLaunchTimer > 0) stickman.risingLaunchTimer = Math.max(0, stickman.risingLaunchTimer - clampedDt);
  if (stickman.landingTimer > 0) stickman.landingTimer = Math.max(0, stickman.landingTimer - clampedDt);
  if (stickman.backflipLandTimer && stickman.backflipLandTimer > 0) {
    stickman.backflipLandTimer = Math.max(0, stickman.backflipLandTimer - clampedDt);
  }
  if (stickman.backflipGraceTimer && stickman.backflipGraceTimer > 0) {
    stickman.backflipGraceTimer = Math.max(0, stickman.backflipGraceTimer - clampedDt);
  }
  if (stickman.highFallTimer > 0) stickman.highFallTimer = Math.max(0, stickman.highFallTimer - clampedDt);
  if (stickman.hurtTimer > 0) stickman.hurtTimer = Math.max(0, stickman.hurtTimer - clampedDt);
  if (stickman.hurtFlash > 0) stickman.hurtFlash = Math.max(0, stickman.hurtFlash - clampedDt * 2.5);
  if (stickman.invulnTimer > 0) stickman.invulnTimer = Math.max(0, stickman.invulnTimer - clampedDt);
  if (stickman.superPowerTimer && stickman.superPowerTimer > 0) {
    stickman.superPowerTimer = Math.max(0, stickman.superPowerTimer - clampedDt);
  }

  pruneSuppressedHangSurfaces(stickman, world);

  if (stickman.eliminated) {
    stickman.cursorGrabbed = false;
    stickman.trappedInBin = false;
    stickman.hangState = null;
    stickman.wallClingSide = 0;
    stickman.grounded = false;
    return events;
  }

  if (stickman.trappedInBin) {
    stickman.idlePhase += clampedDt * 6.8;
    const bin = world.recycleBin.rect;
    const rattleX =
      world.recycleBin.shakeTimer > 0
        ? Math.sin(world.recycleBin.shakeTimer * 65) * 4.5
        : Math.sin(stickman.idlePhase * 3.1) * 0.9;
    const squirmX = Math.sin(stickman.idlePhase * 1.4) * 2.2;
    const bobY = Math.abs(Math.sin(stickman.idlePhase * 1.05)) * 2.2;
    const cx = bin.x + bin.width * 0.5 + rattleX + squirmX * 0.5;
    const rimY = bin.y + 15;
    const lWave = Math.sin(stickman.idlePhase * 2.3) * 8.0;
    const rWave = Math.cos(stickman.idlePhase * 2.5) * 8.0;
    const headRoll = Math.sin(stickman.idlePhase * 1.6) * 2.5;

    const ptsBin = stickman.points;
    const snap = (k: StickPointKey, x: number, y: number) => {
      ptsBin[k].x = x;
      ptsBin[k].y = y;
      ptsBin[k].prevX = x;
      ptsBin[k].prevY = y;
    };
    // Upper head, shoulders, and flailing arms peek cleanly above the Recycle Bin rim
    snap('head', cx + headRoll, rimY - 12 + bobY);
    snap('neck', cx + headRoll * 0.45, rimY - 2 + bobY * 0.6);
    snap('chest', cx, rimY + 8);
    snap('lElbow', cx - 11 - squirmX * 0.3, rimY - 1 + lWave * 0.35);
    snap('lHand', cx - 16 - Math.abs(lWave) * 0.25, rimY - 9 + lWave);
    snap('rElbow', cx + 11 - squirmX * 0.3, rimY - 1 + rWave * 0.35);
    snap('rHand', cx + 16 + Math.abs(rWave) * 0.25, rimY - 9 - rWave);
    // Lower torso and legs stay tucked inside the basket interior
    snap('pelvis', cx - squirmX * 0.25, rimY + 20);
    snap('lKnee', cx - 5, rimY + 29);
    snap('lFoot', cx - 6, rimY + 36);
    snap('rKnee', cx + 5, rimY + 29);
    snap('rFoot', cx + 6, rimY + 36);

    clampStickmanToViewport(stickman, world.width, world.height);
    stickman.grounded = false;
    stickman.cursorGrabbed = false;
    stickman.wallClingSide = 0;
    stickman.hangState = null;
    stickman.standingSurface = null;
    stickman.insideWindowId = null;
    stickman.swordThrowAiming = false;
    stickman.pose = 'hurt';
    stickman.actionState = 'hurt';
    return events;
  }

  // If trapped inside Paint Studio while Paint is closed/minimized, keep stickman suspended cleanly inside Paint
  const paintAppPre = world.apps.find((a) => a.id === 'paint');
  const suspendedPaintTrap =
    paintAppPre &&
    (paintAppPre.status === 'closed' || paintAppPre.status === 'minimized') &&
    (world.savedPaintTraps ?? []).find((t) => t.targetStickmanId === stickman.id);
  if (suspendedPaintTrap && paintAppPre) {
    const tr = paintAppPre.taskbarRect;
    const cx = tr.x + tr.width * 0.5;
    const cy = tr.y + tr.height * 0.5;
    const ptsSusp = stickman.points;
    const dxS = cx - ptsSusp.pelvis.x;
    const dyS = cy - ptsSusp.pelvis.y;
    for (const k of Object.keys(ptsSusp) as StickPointKey[]) {
      ptsSusp[k].x += dxS;
      ptsSusp[k].y += dyS;
      ptsSusp[k].prevX = ptsSusp[k].x;
      ptsSusp[k].prevY = ptsSusp[k].y;
    }
    stickman.grounded = false;
    stickman.cursorGrabbed = false;
    stickman.wallClingSide = 0;
    stickman.hangState = null;
    stickman.standingSurface = null;
    stickman.insideWindowId = null;
    return events;
  }

  // Apply downward/resize window shifts or reopen restoration to a Paint-trapped stickman before integration
  const pendingTrapBox = (world.paintTrapBoxes ?? []).find(
    (b) => b.active && !b.isDrawing && b.targetStickmanId === stickman.id
  );
  if (pendingTrapBox) {
    const ptsTrap = stickman.points;
    if (pendingTrapBox.pendingRestoreStickman) {
      const tr = pendingTrapBox.rect;
      const targetPelvisX = tr.x + tr.width * 0.5;
      const targetPelvisY = tr.y + tr.height - Math.max(24, Math.min(38, tr.height * 0.36));
      const dxR = targetPelvisX - ptsTrap.pelvis.x;
      const dyR = targetPelvisY - ptsTrap.pelvis.y;
      for (const k of Object.keys(ptsTrap) as StickPointKey[]) {
        ptsTrap[k].x += dxR;
        ptsTrap[k].y += dyR;
        ptsTrap[k].prevX = ptsTrap[k].x;
        ptsTrap[k].prevY = ptsTrap[k].y;
      }
      stickman.insideWindowId = pendingTrapBox.insideWindowId ?? 'paint';
      stickman.grounded = false;
      stickman.hangState = null;
      stickman.wallClingSide = 0;
      stickman.wallClingTimer = 0;
      stickman.standingSurface = null;
      pendingTrapBox.pendingRestoreStickman = false;
      pendingTrapBox.pendingShiftX = 0;
      pendingTrapBox.pendingShiftY = 0;
    } else if (
      Math.abs(pendingTrapBox.pendingShiftX ?? 0) > 0.001 ||
      Math.abs(pendingTrapBox.pendingShiftY ?? 0) > 0.001
    ) {
      const sx = pendingTrapBox.pendingShiftX ?? 0;
      const sy = pendingTrapBox.pendingShiftY ?? 0;
      for (const k of Object.keys(ptsTrap) as StickPointKey[]) {
        ptsTrap[k].x += sx;
        ptsTrap[k].y += sy;
        ptsTrap[k].prevX += sx;
        ptsTrap[k].prevY += sy;
      }
      const tr = pendingTrapBox.rect;
      const margin = Math.max(6, pendingTrapBox.wallThickness * 0.45 + 3.5);
      const minPx = tr.x + margin;
      const maxPx = Math.max(minPx + 2, tr.x + tr.width - margin);
      const minPy = tr.y + margin;
      const maxPy = Math.max(minPy + 2, tr.y + tr.height - margin);
      if (ptsTrap.pelvis.x < minPx || ptsTrap.pelvis.x > maxPx || ptsTrap.pelvis.y < minPy || ptsTrap.pelvis.y > maxPy) {
        const cx = clamp(ptsTrap.pelvis.x, minPx, maxPx) - ptsTrap.pelvis.x;
        const cy = clamp(ptsTrap.pelvis.y, minPy, maxPy) - ptsTrap.pelvis.y;
        for (const k of Object.keys(ptsTrap) as StickPointKey[]) {
          ptsTrap[k].x += cx;
          ptsTrap[k].y += cy;
          ptsTrap[k].prevX += cx;
          ptsTrap[k].prevY += cy;
        }
      }
      pendingTrapBox.pendingShiftX = 0;
      pendingTrapBox.pendingShiftY = 0;
    }
  }

  const downJustPressed = Boolean(input.downPressed) || (input.down && !stickman.prevDownHeld);
  stickman.prevDownHeld = input.down;
  const rawHorizDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);

  const canHoldDownToTaskbar = stickman.hurtTimer <= 0 && !stickman.cursorGrabbed;
  const activeCagePre =
    world.selectionCages.find((c) => c.active && c.targetStickmanId === stickman.id) ?? null;
  const activeTrapBoxPre =
    (world.paintTrapBoxes ?? []).find(
      (b) => b.active && !b.isDrawing && b.targetStickmanId === stickman.id
    ) ?? null;
  const trapBottomBlockedPre = Boolean(
    activeTrapBoxPre &&
      activeTrapBoxPre.walls.bottom.intact &&
      !isPointInTrapWallGap(
        stickman.points.pelvis.x,
        activeTrapBoxPre.rect.x,
        activeTrapBoxPre.rect.width,
        activeTrapBoxPre.walls.bottom
      )
  );
  const onTaskbarFloorNow =
    stickman.grounded &&
    !stickman.standingSurface &&
    stickman.groundY >= world.height - TASKBAR_HEIGHT - 1;
  const moonwalkSuppressesDownDrop =
    (stickman.moonwalkPhase != null && stickman.moonwalkPhase !== 'none') ||
    (stickman.grounded &&
      input.down &&
      rawHorizDir !== 0 &&
      canHoldDownToTaskbar &&
      !activeCagePre &&
      !activeTrapBoxPre &&
      stickman.hangPullUpTimer <= 0 &&
      stickman.ledgeClimbTimer <= 0 &&
      !stickman.hasWarningBanner);
  if (
    input.down &&
    canHoldDownToTaskbar &&
    !activeCagePre &&
    !trapBottomBlockedPre &&
    stickman.hangPullUpTimer <= 0 &&
    stickman.ledgeClimbTimer <= 0 &&
    !moonwalkSuppressesDownDrop
  ) {
    if (!onTaskbarFloorNow) {
      stickman.downHoldTime = (stickman.downHoldTime ?? 0) + clampedDt;
      const holdThreshold = stickman.hangState?.active
        ? DOWN_TO_TASKBAR_HANG_HOLD_SEC
        : DOWN_TO_TASKBAR_HOLD_SEC;
      if (stickman.downHoldTime >= holdThreshold && !stickman.dropToTaskbar) {
        stickman.dropToTaskbar = true;
        if (stickman.hangState?.active) {
          addSuppressedHangSurface(stickman, stickman.hangState.appId, stickman.hangState.kind);
          stickman.hangState = null;
          stickman.hangKickTimer = 0;
        }
        if (stickman.wallClingSide !== 0) {
          detachFromWall(stickman, 0.42, false);
        }
        stickman.wallReleaseTimer = 0;
        stickman.hangDropAnimTimer = Math.max(stickman.hangDropAnimTimer, 0.24);
        const wasGroundedHold = stickman.grounded;
        stickman.grounded = false;
        stickman.standingSurface = null;
        stickman.coyoteTimer = 0;
        if (wasGroundedHold) {
          for (const k of Object.keys(stickman.points) as StickPointKey[]) {
            const pt = stickman.points[k];
            pt.y += 4;
            pt.prevX = pt.x;
            pt.prevY = pt.y - 120 * subDt;
          }
        }
      }
    }
  } else {
    stickman.downHoldTime = 0;
    stickman.dropToTaskbar = false;
  }

  if (stickman.interactReach && stickman.interactReach.active) {
    const reach = stickman.interactReach;
    const heldScrollDir =
      reach.targetKind === 'browserScrollUp'
        ? 'up'
        : reach.targetKind === 'browserScrollDown'
          ? 'down'
          : null;
    const isScrollbarHold =
      heldScrollDir !== null &&
      world.browser.scrollbar.heldButton === heldScrollDir &&
      world.browser.scrollbar.holdSource === 'stickman' &&
      !input.left &&
      !input.right &&
      stickman.jumpBufferTimer <= 0;
    if (isScrollbarHold) {
      const btnR =
        heldScrollDir === 'up'
          ? world.browser.scrollbar.upButtonRect
          : world.browser.scrollbar.downButtonRect;
      if (btnR.width > 4) {
        reach.targetX = btnR.x + btnR.width * 0.5;
        reach.targetY = btnR.y + btnR.height * 0.5;
      }
      reach.elapsed = Math.min(reach.elapsed + clampedDt, reach.duration * 0.5);
    } else {
      reach.elapsed += clampedDt;
    }
    const distFromTarget = Math.hypot(
      stickman.points.pelvis.x - reach.targetX,
      stickman.points.pelvis.y - reach.targetY
    );
    if (
      (!isScrollbarHold && reach.elapsed >= reach.duration) ||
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

  if (stickman.brushPickupReach && stickman.brushPickupReach.active) {
    stickman.brushPickupReach.elapsed += clampedDt;
    const distFromBrush = Math.hypot(
      stickman.points.pelvis.x - stickman.brushPickupReach.targetX,
      stickman.points.pelvis.y - stickman.brushPickupReach.targetY
    );
    if (
      stickman.brushPickupReach.elapsed >= stickman.brushPickupReach.duration ||
      stickman.hurtTimer > 0 ||
      stickman.cursorGrabbed ||
      distFromBrush > 120
    ) {
      stickman.brushPickupReach = null;
    }
  }

  if (stickman.paintToolPickupReach && stickman.paintToolPickupReach.active) {
    stickman.paintToolPickupReach.elapsed += clampedDt;
    const distFromTool = Math.hypot(
      stickman.points.pelvis.x - stickman.paintToolPickupReach.targetX,
      stickman.points.pelvis.y - stickman.paintToolPickupReach.targetY
    );
    if (
      stickman.paintToolPickupReach.elapsed >= stickman.paintToolPickupReach.duration ||
      stickman.hurtTimer > 0 ||
      stickman.cursorGrabbed ||
      distFromTool > 125
    ) {
      stickman.paintToolPickupReach = null;
    }
  }

  if (stickman.letterPickupReach && stickman.letterPickupReach.active) {
    stickman.letterPickupReach.elapsed += clampedDt;
    const distFromLetter = Math.hypot(
      stickman.points.pelvis.x - stickman.letterPickupReach.targetX,
      stickman.points.pelvis.y - stickman.letterPickupReach.targetY
    );
    if (
      stickman.letterPickupReach.elapsed >= stickman.letterPickupReach.duration ||
      stickman.hurtTimer > 0 ||
      stickman.cursorGrabbed ||
      distFromLetter > 120
    ) {
      stickman.letterPickupReach = null;
    }
  }

  if (stickman.warningPickupReach && stickman.warningPickupReach.active) {
    stickman.warningPickupReach.elapsed += clampedDt;
    const distFromWarn = Math.hypot(
      stickman.points.pelvis.x - stickman.warningPickupReach.targetX,
      stickman.points.pelvis.y - stickman.warningPickupReach.targetY
    );
    if (
      stickman.warningPickupReach.elapsed >= stickman.warningPickupReach.duration ||
      stickman.hurtTimer > 0 ||
      stickman.cursorGrabbed ||
      (!stickman.warningPickupReach.picked && distFromWarn > 140)
    ) {
      stickman.warningPickupReach = null;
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

  stickman.highFallTimer = 0;

  if (
    stickman.grounded ||
    stickman.wallClingSide !== 0 ||
    stickman.ledgeClimbTimer > 0 ||
    stickman.hangState?.active ||
    stickman.hangPullUpTimer > 0 ||
    stickman.cursorGrabbed
  ) {
    stickman.fallPeakY = stickman.points.pelvis.y;
  } else {
    stickman.fallPeakY = Math.min(stickman.fallPeakY, stickman.points.pelvis.y);
  }

  const activeCage =
    world.selectionCages.find((c) => c.active && c.targetStickmanId === stickman.id) ?? null;
  const activeTrapBox =
    (world.paintTrapBoxes ?? []).find(
      (b) => b.active && !b.isDrawing && b.targetStickmanId === stickman.id
    ) ?? null;
  const trapAllWallsIntact = Boolean(
    activeTrapBox &&
      activeTrapBox.walls.left.intact &&
      activeTrapBox.walls.right.intact &&
      activeTrapBox.walls.top.intact &&
      activeTrapBox.walls.bottom.intact &&
      !hasPassableTrapWallGap(activeTrapBox.walls.left) &&
      !hasPassableTrapWallGap(activeTrapBox.walls.right) &&
      !hasPassableTrapWallGap(activeTrapBox.walls.top) &&
      !hasPassableTrapWallGap(activeTrapBox.walls.bottom)
  );
  const trapTopBlocked = Boolean(
    activeTrapBox &&
      activeTrapBox.walls.top.intact &&
      !isPointInTrapWallGap(
        stickman.points.pelvis.x,
        activeTrapBox.rect.x,
        activeTrapBox.rect.width,
        activeTrapBox.walls.top
      )
  );
  if (activeCage || trapAllWallsIntact) {
    stickman.hangState = null;
    stickman.hangPullUpTimer = 0;
    stickman.ledgeClimbTimer = 0;
    stickman.wallClingSide = 0;
    stickman.wallClingTimer = 0;
    stickman.dashTimer = 0;
  }

  const canAct = stickman.hurtTimer <= 0 && !stickman.cursorGrabbed;

  if (
    input.jumpPressed &&
    canAct &&
    !activeCage &&
    !trapTopBlocked &&
    !stickman.swordThrowAiming &&
    stickman.hangPullUpTimer <= 0 &&
    (stickman.hangClimbCooldown ?? 0) <= 0
  ) {
    stickman.jumpBufferTimer = 0.12;
  }

  // Handle smooth pull-up from HANGING state onto surface ('top' or 'inner')
  if (stickman.hangPullUpTimer > 0) {
    if (stickman.hurtTimer > 0 || stickman.cursorGrabbed) {
      stickman.hangPullUpTimer = 0;
      stickman.hangPullUpAppId = null;
      stickman.hangPullUpKind = null;
    } else {
      const liveSurf =
        stickman.hangPullUpAppId && stickman.hangPullUpKind
          ? findWindowSurface(world, stickman.hangPullUpAppId, stickman.hangPullUpKind)
          : null;
      const targetSurfY = liveSurf ? liveSurf.surfaceY : stickman.hangPullUpTargetY + 40.5;
      const targetPx = liveSurf
        ? clamp(stickman.hangPullUpTargetX, liveSurf.minX, liveSurf.maxX)
        : stickman.hangPullUpTargetX;
      const ptsPull = stickman.points;
      const minCeilingPullPy = Math.min(targetSurfY - 11, SCREEN_MARGIN + ptsPull.head.radius + 10);
      const targetPy = Math.max(targetSurfY - 40.0, minCeilingPullPy);

      stickman.jumpBufferTimer = 0;
      stickman.hangPullUpTimer = Math.max(0, stickman.hangPullUpTimer - clampedDt);
      const fPull = stickman.facing;
      stickman.activeSwordHand = fPull === 1 ? 'right' : 'left';
      const t = 1 - clamp(stickman.hangPullUpTimer / Math.max(0.01, stickman.hangPullUpDuration), 0, 1);

      // Phase 1 (0..0.42): Pull chest up & drive lead leg/knee up onto the ledge
      // Phase 2 (0.42..0.78): Lead foot plants on ledge, hands press down, hips vault & trailing leg steps up
      // Phase 3 (0.78..1.0): Both feet settle on surface & arms relax beside hips
      const k1 = clamp(t / 0.42, 0, 1);
      const k2 = clamp((t - 0.42) / 0.36, 0, 1);
      const k3 = clamp((t - 0.78) / 0.22, 0, 1);
      const s1 = k1 * k1 * (3 - 2 * k1);
      const s2 = k2 * k2 * (3 - 2 * k2);
      const s3 = k3 * k3 * (3 - 2 * k3);

      const midVaultY = targetPy + 22;
      const curPy =
        t < 0.42
          ? stickman.hangPullUpStartY + (midVaultY - stickman.hangPullUpStartY) * s1
          : midVaultY + (targetPy - midVaultY) * s2;
      const curPx =
        t < 0.32
          ? stickman.hangPullUpStartX
          : stickman.hangPullUpStartX +
            (targetPx - stickman.hangPullUpStartX) * clamp((t - 0.32) / 0.54, 0, 1);
      const lean =
        fPull *
        (t < 0.42
          ? 0.34 * s1
          : t < 0.85
            ? 0.34 * (1 - clamp((t - 0.42) / 0.43, 0, 1))
            : 0);

      ptsPull.pelvis.x = curPx;
      ptsPull.pelvis.y = curPy;
      const chestX = curPx + Math.sin(lean) * 15;
      const chestY = curPy - Math.cos(lean) * 15;
      const neckX = chestX + Math.sin(lean * 1.05) * 13;
      const neckY = chestY - Math.cos(lean * 1.05) * 13;
      const headX = neckX + Math.sin(lean * 1.08) * 10.5;
      const headY = neckY - Math.cos(lean * 1.08) * 10.5;

      ptsPull.chest.x = chestX;
      ptsPull.chest.y = chestY;
      ptsPull.neck.x = neckX;
      ptsPull.neck.y = neckY;
      ptsPull.head.x = headX;
      ptsPull.head.y = headY;

      // Hands grip ledge & press down during knee vault, then lift/relax beside hips
      const gripY = targetSurfY + 1.5;
      const lHandTargetX = (curPx - fPull * 6.5) * (1 - s3) + (curPx - fPull * 2.8) * s3;
      const lHandTargetY = gripY * (1 - s3) + (curPy - 1.5) * s3;
      const rHandTargetX = (curPx + fPull * 7.5) * (1 - s3) + (curPx + fPull * 5.0) * s3;
      const rHandTargetY = gripY * (1 - s3) + (curPy - 1.8) * s3;
      const armBend = s3 > 0.5 ? -fPull : -fPull;
      const lArm = computeTwoBoneJoint(neckX, neckY, lHandTargetX, lHandTargetY, 13.5, 13.5, armBend, 0.28 * (1 - s3));
      const rArm = computeTwoBoneJoint(neckX, neckY, rHandTargetX, rHandTargetY, 13.5, 13.5, armBend, 0.28 * (1 - s3));
      ptsPull.lElbow.x = lArm.x;
      ptsPull.lElbow.y = lArm.y;
      ptsPull.lHand.x = lArm.endX;
      ptsPull.lHand.y = lArm.endY;
      ptsPull.rElbow.x = rArm.x;
      ptsPull.rElbow.y = rArm.y;
      ptsPull.rHand.x = rArm.endX;
      ptsPull.rHand.y = rArm.endY;

      // Lead leg (right when facing +1, left when facing -1) drives knee up onto ledge first, then trailing leg steps up
      const standFootY = targetSurfY - 4.5;
      const leadIsRight = fPull === 1;
      const leadRestX = curPx + fPull * 5.2;
      const trailRestX = curPx - fPull * 4.8;

      let leadFootX = curPx + fPull * 8.5;
      let leadFootY = standFootY;
      if (t < 0.42) {
        leadFootX = curPx + fPull * (3.5 + 6.5 * s1);
        leadFootY = (curPy + 31) * (1 - s1) + (standFootY - 3.5) * s1;
      } else if (t < 0.78) {
        leadFootX = curPx + fPull * (10.0 - 3.0 * s2);
        leadFootY = standFootY;
      } else {
        leadFootX = (curPx + fPull * 7.0) * (1 - s3) + leadRestX * s3;
        leadFootY = standFootY;
      }

      let trailFootX = curPx - fPull * 6.5;
      let trailFootY = curPy + 33.5;
      if (t < 0.42) {
        trailFootX = curPx - fPull * (4.0 + 3.0 * s1);
        trailFootY = curPy + 33.5 - s1 * 3.0;
      } else if (t < 0.78) {
        trailFootX = curPx - fPull * (7.0 - 2.2 * s2);
        trailFootY = (curPy + 30.5) * (1 - s2) + standFootY * s2 - Math.sin(s2 * Math.PI) * 9.0;
      } else {
        trailFootX = trailRestX;
        trailFootY = standFootY;
      }

      const lTargetX = leadIsRight ? trailFootX : leadFootX;
      const lTargetY = leadIsRight ? trailFootY : leadFootY;
      const rTargetX = leadIsRight ? leadFootX : trailFootX;
      const rTargetY = leadIsRight ? leadFootY : trailFootY;

      const lLeg = computeTwoBoneJoint(curPx, curPy, lTargetX, lTargetY, 18, 18, fPull, -0.15);
      const rLeg = computeTwoBoneJoint(curPx, curPy, rTargetX, rTargetY, 18, 18, fPull, -0.15);
      ptsPull.lKnee.x = lLeg.x;
      ptsPull.lKnee.y = lLeg.y;
      ptsPull.lFoot.x = lLeg.endX;
      ptsPull.lFoot.y = lLeg.endY;
      ptsPull.rKnee.x = rLeg.x;
      ptsPull.rKnee.y = rLeg.y;
      ptsPull.rFoot.x = rLeg.endX;
      ptsPull.rFoot.y = rLeg.endY;

      for (const k of Object.keys(ptsPull) as StickPointKey[]) {
        ptsPull[k].prevX = ptsPull[k].x;
        ptsPull[k].prevY = ptsPull[k].y;
      }

      if (stickman.hangPullUpTimer <= 0.001) {
        stickman.hangPullUpTimer = 0;
        stickman.hangClimbCooldown = 0.34;
        stickman.jumpBufferTimer = 0;
        stickman.grounded = true;
        stickman.groundY = targetSurfY;
        stickman.coyoteTimer = 0.11;
        stickman.standingSurface =
          stickman.hangPullUpAppId && stickman.hangPullUpKind
            ? {
                appId: stickman.hangPullUpAppId,
                kind: stickman.hangPullUpKind,
                surfaceY: targetSurfY,
              }
            : null;
        stickman.hangPullUpAppId = null;
        stickman.hangPullUpKind = null;
        stickman.pose = 'idle';
        stickman.squashX = 1.12;
        stickman.squashY = 0.88;
      } else {
        stickman.grounded = false;
        stickman.pose = 'hang';
      }

      clampStickmanToViewport(stickman, world.width, world.height);
      stickman.insideWindowId = resolveInsideWindowId(
        world,
        ptsPull.pelvis.x,
        Math.max(ptsPull.lFoot.y, ptsPull.rFoot.y) + 4.5,
        ptsPull.head.y - ptsPull.head.radius,
        stickman.standingSurface,
        stickman.hangState,
        stickman.hangPullUpTimer,
        stickman.hangPullUpAppId,
        stickman.hangPullUpKind
      );
      stickman.actionState = resolveStickmanActionState(stickman, 0, 0);
      return events;
    }
  }

  // Rule D: Standing on Shortcut surface -> clean drop-through; Window Top/Inner -> drop smoothly into HANGING state
  // Preserved intact for Down without horizontal direction; suppressed when pressing Down+Left/Right to Moonwalk.
  if (
    stickman.grounded &&
    stickman.standingSurface &&
    downJustPressed &&
    rawHorizDir === 0 &&
    !moonwalkSuppressesDownDrop &&
    canAct &&
    stickman.ledgeClimbTimer <= 0 &&
    !stickman.hangState?.active
  ) {
    if (isInPagePlatformKind(stickman.standingSurface.kind)) {
      stickman.dropThroughAppId = stickman.standingSurface.appId;
      stickman.dropThroughKind = stickman.standingSurface.kind;
      stickman.dropThroughSurfaceKey = stickman.standingSurface.surfaceKey ?? null;
      stickman.dropThroughTimer = 0.26;
      stickman.grounded = false;
      stickman.standingSurface = null;
      stickman.coyoteTimer = 0;
      stickman.wallClingSide = 0;
      stickman.wallClingTimer = 0;
      stickman.wallNearLedge = false;
      stickman.dashTimer = 0;
      for (const k of Object.keys(stickman.points) as StickPointKey[]) {
        stickman.points[k].y += 4;
        stickman.points[k].prevY = stickman.points[k].y - 90 * subDt;
        stickman.points[k].prevX = stickman.points[k].x;
      }
    } else {
      const surf = findWindowSurface(
        world,
        stickman.standingSurface.appId,
        stickman.standingSurface.kind
      );
      if (surf && !isPointOccludedByFrontWindow(world, surf.appId, stickman.points.pelvis.x, surf.surfaceY)) {
      removeSuppressedHangSurface(stickman, surf.appId, surf.kind);
      const anchorX = clamp(stickman.points.pelvis.x, surf.minX, surf.maxX);
      stickman.hangState = {
        active: true,
        appId: surf.appId,
        kind: surf.kind,
        hangY: surf.hangY,
        surfaceY: surf.surfaceY,
        anchorX,
        minX: surf.minX,
        maxX: surf.maxX,
        enterElapsed: 0,
        enterDuration: 0.50,
        enterSource: 'above',
        enterStartY: stickman.points.pelvis.y,
        shimmyPhase: 0,
        shimmyDir: 0,
        shimmySpeedRatio: 0,
        shimmyActiveBlend: 0,
        swayAngle: 0,
        swayVel: 0,
        gripHand: stickman.facing === 1 ? 'left' : 'right',
      };
      stickman.activeSwordHand = stickman.facing === 1 ? 'right' : 'left';
      stickman.grounded = false;
      stickman.standingSurface = null;
      stickman.coyoteTimer = 0;
      stickman.dropThroughAppId = surf.appId;
      stickman.dropThroughKind = surf.kind;
      stickman.dropThroughTimer = 0.44;
      stickman.wallClingSide = 0;
      stickman.wallClingTimer = 0;
      stickman.wallNearLedge = false;
      stickman.dashTimer = 0;
      stickman.hangKickTimer = 0;
      for (const k of Object.keys(stickman.points) as StickPointKey[]) {
        stickman.points[k].prevX = stickman.points[k].x;
        stickman.points[k].prevY = stickman.points[k].y;
      }
    }
    }
  // Rule C: Unified HANGING state (gravity paused, suspended until Jump pull-up or Down drop)
  } else if (stickman.hangState && stickman.hangState.active) {
    const hang = stickman.hangState;
    const liveSurf = findWindowSurface(world, hang.appId, hang.kind);
    if (!liveSurf || stickman.hurtTimer > 0 || stickman.cursorGrabbed) {
      addSuppressedHangSurface(stickman, hang.appId, hang.kind);
      stickman.hangState = null;
      stickman.hangKickTimer = 0;
      stickman.grounded = false;
    } else {
      hang.hangY = liveSurf.hangY;
      hang.surfaceY = liveSurf.surfaceY;
      hang.minX = liveSurf.minX;
      hang.maxX = liveSurf.maxX;
      hang.anchorX = clamp(hang.anchorX, liveSurf.minX, liveSurf.maxX);

      const moveHang = canAct ? (input.right ? 1 : 0) - (input.left ? 1 : 0) : 0;
      hang.shimmyDir = moveHang as -1 | 0 | 1;
      const prevAnchorX = hang.anchorX;
      if (moveHang !== 0) {
        hang.anchorX = clamp(hang.anchorX + moveHang * 130 * clampedDt, liveSurf.minX, liveSurf.maxX);
        stickman.facing = moveHang as 1 | -1;
      }
      const actualMoveDx = hang.anchorX - prevAnchorX;
      const isActuallyMoving = Math.abs(actualMoveDx) > 0.04;
      const effectiveMoveDir = isActuallyMoving ? Math.sign(actualMoveDx) : 0;

      hang.enterElapsed = Math.min(hang.enterDuration, hang.enterElapsed + clampedDt);
      const enterRatio = clamp(hang.enterElapsed / Math.max(0.01, hang.enterDuration), 0, 1);
      const shimmyEligible = enterRatio >= 0.55;

      const targetVelRatio = shimmyEligible ? effectiveMoveDir : 0;
      const curVelRatio = hang.shimmySpeedRatio ?? 0;
      const velAlpha = 1 - Math.exp(-clampedDt * (effectiveMoveDir !== 0 ? 11.0 : 8.5));
      const nextVelRatio = curVelRatio + (targetVelRatio - curVelRatio) * velAlpha;
      hang.shimmySpeedRatio = Math.abs(nextVelRatio) < 0.004 && targetVelRatio === 0 ? 0 : nextVelRatio;

      const targetActiveBlend = shimmyEligible && isActuallyMoving ? 1 : 0;
      const curActiveBlend = hang.shimmyActiveBlend ?? 0;
      const blendAlpha = 1 - Math.exp(-clampedDt * (isActuallyMoving ? 11.5 : 9.0));
      const nextActiveBlend = curActiveBlend + (targetActiveBlend - curActiveBlend) * blendAlpha;
      hang.shimmyActiveBlend = nextActiveBlend < 0.004 && targetActiveBlend === 0 ? 0 : nextActiveBlend;

      if (isActuallyMoving) {
        hang.shimmyPhase =
          (hang.shimmyPhase ?? 0) + clampedDt * (8.8 * Math.max(0.45, Math.abs(hang.shimmySpeedRatio)));
      }

      const targetSway =
        -hang.shimmySpeedRatio * 0.14 +
        Math.sin(hang.shimmyPhase ?? 0) * 0.042 * hang.shimmyActiveBlend;
      let swayAngle = hang.swayAngle ?? 0;
      let swayVel = hang.swayVel ?? 0;
      const swayForce = (targetSway - swayAngle) * 32 - swayVel * 7.8;
      swayVel += swayForce * clampedDt;
      swayAngle += swayVel * clampedDt;
      hang.swayAngle = swayAngle;
      hang.swayVel = swayVel;

      // Press Jump while hanging -> deliberate pull-up onto the surface being hung from
      if (stickman.jumpBufferTimer > 0 && canAct && (stickman.hangClimbCooldown ?? 0) <= 0) {
        stickman.hangPullUpDuration = 0.68;
        stickman.hangPullUpTimer = 0.68;
        stickman.hangPullUpStartX = stickman.points.pelvis.x;
        stickman.hangPullUpStartY = stickman.points.pelvis.y;
        stickman.hangPullUpTargetX = hang.anchorX;
        stickman.hangPullUpTargetY = liveSurf.surfaceY - 40.0;
        stickman.hangPullUpAppId = hang.appId;
        stickman.hangPullUpKind = hang.kind;
        stickman.hangState = null;
        stickman.hangKickTimer = 0;
        stickman.jumpBufferTimer = 0;
        stickman.grounded = false;
        stickman.pose = 'hang';
        events.jumped = true;
        clampStickmanToViewport(stickman, world.width, world.height);
        stickman.insideWindowId = resolveInsideWindowId(
          world,
          stickman.points.pelvis.x,
          Math.max(stickman.points.lFoot.y, stickman.points.rFoot.y) + 4.5,
          stickman.points.head.y - stickman.points.head.radius,
          null,
          null,
          stickman.hangPullUpTimer,
          stickman.hangPullUpAppId,
          stickman.hangPullUpKind
        );
        return events;
      }

      // Press Down while hanging -> deliberate release & drop to next lower surface
      if (downJustPressed && canAct) {
        addSuppressedHangSurface(stickman, hang.appId, hang.kind);
        stickman.dropThroughAppId = hang.appId;
        stickman.dropThroughKind = hang.kind;
        stickman.dropThroughTimer = 0.46;
        stickman.hangDropAnimTimer = 0.36;
        stickman.hangClimbCooldown = 0.24;
        stickman.hangState = null;
        stickman.hangKickTimer = 0;
        stickman.swordSwingTimer = 0;
        stickman.grounded = false;
        stickman.coyoteTimer = 0;
        stickman.standingSurface = null;
        stickman.pose = 'fall';
        for (const k of Object.keys(stickman.points) as StickPointKey[]) {
          const pt = stickman.points[k];
          pt.y += 4;
          pt.prevX = pt.x;
          pt.prevY = pt.y - 85 * subDt;
        }
      } else {
        // While hanging: unarmed performs smooth leg-kick; holding sword alternates sword strike & leg kick
        if (canAct && (input.attackPressed || input.dashPressed) && stickman.attackCooldown <= 0) {
          stickman.swordThrowAiming = false;
          if (stickman.hasSword) {
            const step = stickman.hangAttackStep ?? 0;
            stickman.hangAttackStep = step + 1;
            if (step % 2 === 0) {
              stickman.swordSwingTimer = 0.28;
              stickman.swordSwingCooldown = 0.30;
              stickman.attackCooldown = 0.30;
              stickman.hangKickTimer = 0;
              stickman.attackComboStep = (stickman.attackComboStep + 1) % 3;
            } else {
              stickman.hangKickTimer = 0.30;
              stickman.attackCooldown = 0.32;
              stickman.swordSwingTimer = 0;
            }
          } else {
            stickman.hangKickTimer = 0.30;
            stickman.attackCooldown = 0.32;
          }
          events.attacked = true;
        }

        // Suspended hanging animation (gravity paused)
        const ptsHang = stickman.points;
        const fH = stickman.facing;
        const smooth = (t: number) => {
          const c = clamp(t, 0, 1);
          return c * c * (3 - 2 * c);
        };
        const smoothEnter = smooth(enterRatio);
        const floorY = world.height - TASKBAR_HEIGHT;
        const belowY = findNextSurfaceBelow(
          world,
          hang.anchorX,
          hang.hangY,
          floorY,
          hang.appId,
          hang.kind
        );
        const availableDrop = belowY - hang.hangY;
        const compactRatio = clamp((88 - availableDrop) / 56, 0, 1);

        const shimmyPhase = hang.shimmyPhase ?? 0;
        const shimmyBlend = hang.shimmyActiveBlend ?? 0;
        const speedRatioH = hang.shimmySpeedRatio ?? 0;
        const moveSign = Math.abs(speedRatioH) > 0.05 ? Math.sign(speedRatioH) : fH;

        const idleSway = Math.sin(stickman.idlePhase * 2.5) * 1.9 * smoothEnter * (1 - shimmyBlend * 0.65);
        const pendulumOffset = swayAngle * 24 + swayVel * 0.9;
        const sway = idleSway + pendulumOffset;

        // Smooth leg-kick counter-motion when kicking while hanging
        const isHangKicking = stickman.hangKickTimer > 0;
        const kickP = isHangKicking ? 1 - clamp(stickman.hangKickTimer / 0.30, 0, 1) : 0;
        let kickSwingX = 0;
        let kickTorsoTilt = 0;
        let kickExt = 0;
        let kickChamber = 0;
        if (isHangKicking) {
          if (kickP < 0.24) {
            const w = smooth(kickP / 0.24);
            kickChamber = w;
            kickSwingX = -fH * 4.0 * w;
            kickTorsoTilt = -fH * 0.14 * w;
          } else if (kickP < 0.62) {
            const s = (kickP - 0.24) / 0.38;
            const snap = 1 - Math.pow(1 - clamp(s / 0.55, 0, 1), 2.3);
            kickChamber = 1 - snap;
            kickExt = snap;
            kickSwingX = fH * (-4.0 + 8.5 * snap);
            kickTorsoTilt = -fH * (0.14 + 0.16 * snap);
          } else {
            const r = smooth((kickP - 0.62) / 0.38);
            kickExt = 1 - r;
            kickSwingX = fH * 4.5 * (1 - r);
            kickTorsoTilt = -fH * 0.30 * (1 - r);
          }
        }

        const isHangSwingingSword = stickman.hasSword && stickman.swordSwingTimer > 0;
        const swordSp = isHangSwingingSword ? 1 - clamp(stickman.swordSwingTimer / 0.28, 0, 1) : 0;
        let swordTorsoTilt = 0;
        if (isHangSwingingSword) {
          if (swordSp < 0.24) {
            swordTorsoTilt = -fH * 0.14 * smooth(swordSp / 0.24);
          } else if (swordSp < 0.68) {
            const ease = 1 - Math.pow(1 - (swordSp - 0.24) / 0.44, 2.2);
            swordTorsoTilt = fH * (-0.14 + 0.34 * ease);
          } else {
            swordTorsoTilt = fH * 0.20 * (1 - smooth((swordSp - 0.68) / 0.32));
          }
        }

        const settledHeadY = Math.min(
          belowY - 18,
          hang.hangY + 14.0 - Math.max(0, compactRatio - 0.4) * 3.0 + Math.abs(Math.sin(shimmyPhase)) * 1.3 * shimmyBlend
        );
        const settledTorsoAngle =
          fH * compactRatio * (availableDrop < 45 ? 1.12 : 0.58) +
          swayAngle +
          idleSway * 0.015 +
          kickTorsoTilt +
          swordTorsoTilt;

        // Crouch-to-Hang 3-beat animation when dropping from above
        let headX = hang.anchorX + sway * 0.24 + kickSwingX * 0.25;
        let headY = settledHeadY;
        let torsoAngle = settledTorsoAngle;
        let legTrailBiasX = pendulumOffset * 1.15;
        let legLiftBiasY = 0;

        // Grip targets (when holding a sword, ONLY the free hand grips; the other hand holds the sword cleanly)
        const freeIsLeft = fH === 1;
        let handGripLX = hang.anchorX - 7.5;
        let handGripRX = hang.anchorX + 7.5;
        let handGripLY = hang.hangY;
        let handGripRY = hang.hangY;
        let singleGripX = hang.anchorX;
        let singleGripY = hang.hangY;

        if (hang.enterSource === 'above' && enterRatio < 1) {
          if (enterRatio < 0.34) {
            const k = smooth(enterRatio / 0.34);
            const crouchPelvisY = hang.enterStartY + (liveSurf.surfaceY - 21 - hang.enterStartY) * k;
            headY = crouchPelvisY - 34 + k * 5;
            headX = hang.anchorX + fH * k * 5;
            torsoAngle = fH * 0.38 * k;
            const startGripY = liveSurf.surfaceY - 2 * (1 - k);
            handGripLX = hang.anchorX - 8.5;
            handGripRX = hang.anchorX + 8.5;
            handGripLY = startGripY;
            handGripRY = startGripY;
            singleGripX = hang.anchorX;
            singleGripY = startGripY;
            legLiftBiasY = -5 * k;
          } else if (enterRatio < 0.78) {
            const k = smooth((enterRatio - 0.34) / 0.44);
            const crouchHeadY = liveSurf.surfaceY - 21 - 29;
            headY = crouchHeadY + (settledHeadY - crouchHeadY) * k;
            headX = hang.anchorX + fH * 5 * (1 - k);
            torsoAngle = fH * 0.38 * (1 - k) + settledTorsoAngle * k;
            const gripY = liveSurf.surfaceY + (hang.hangY - liveSurf.surfaceY) * k;
            handGripLY = gripY;
            handGripRY = gripY;
            singleGripX = hang.anchorX;
            singleGripY = gripY;
            legLiftBiasY = -6 * Math.sin(k * Math.PI);
          } else {
            const k = (enterRatio - 0.78) / 0.22;
            const catchBounce = Math.sin(k * Math.PI) * 3.2;
            headY = Math.min(belowY - 18, settledHeadY + catchBounce);
          }
        } else {
          // Smooth blended shimmy reach along the bar (fades smoothly to 0 on stop or edge)
          const leftLift = Math.pow(Math.max(0, Math.sin(shimmyPhase)), 1.35) * shimmyBlend;
          const rightLift = Math.pow(Math.max(0, -Math.sin(shimmyPhase)), 1.35) * shimmyBlend;
          handGripLX = hang.anchorX - 7.5 + moveSign * (leftLift * 7.5 - rightLift * 3.0);
          handGripLY = hang.hangY + leftLift * 3.6;
          handGripRX = hang.anchorX + 7.5 + moveSign * (rightLift * 7.5 - leftLift * 3.0);
          handGripRY = hang.hangY + rightLift * 3.6;

          const hopLift = Math.pow(Math.max(0, Math.sin(shimmyPhase * 1.15)), 1.5) * shimmyBlend;
          const hopLead = Math.cos(shimmyPhase * 1.15) * shimmyBlend * 3.5 * moveSign;
          singleGripX = hang.anchorX + hopLead;
          singleGripY = hang.hangY + hopLift * 3.0;
        }

        const neckX = headX + Math.sin(torsoAngle) * 10.5;
        const neckY = Math.min(belowY - 14, headY + Math.cos(torsoAngle) * 10.5);
        const chestX = neckX + Math.sin(torsoAngle * 1.05) * 13.0;
        const chestY = Math.min(belowY - 11, neckY + Math.cos(torsoAngle * 1.05) * 13.0);
        const pelvisX = chestX + Math.sin(torsoAngle * 1.1) * 15.0 + sway * 0.45 + kickSwingX * 0.45;
        const finalPelvisY = Math.min(belowY - 9, chestY + Math.cos(torsoAngle * 1.1) * 15.0);

        ptsHang.head.x = headX;
        ptsHang.head.y = headY;
        ptsHang.neck.x = neckX;
        ptsHang.neck.y = neckY;
        ptsHang.chest.x = chestX;
        ptsHang.chest.y = chestY;
        ptsHang.pelvis.x = pelvisX;
        ptsHang.pelvis.y = finalPelvisY;

        if (stickman.hasSword) {
          // Stationary: free hand grips bar, sword arm lowers naturally downward;
          // Moving horizontally: raise BOTH arms to bar height while alternating gripping hand metadata smoothly.
          const baseSwitch = fH === 1 ? 0 : 1;
          let switchT = baseSwitch;
          if (shimmyBlend > 0.08 && enterRatio >= 0.55) {
            const altWave = (fH === 1 ? 1 : -1) * Math.cos(shimmyPhase);
            const movingSwitch = clamp(0.5 - 0.5 * Math.tanh(altWave * 3.0), 0, 1);
            switchT = baseSwitch * (1 - shimmyBlend) + movingSwitch * shimmyBlend;
          }
          const activeGripHand: 'left' | 'right' = switchT < 0.5 ? 'left' : 'right';
          hang.gripHand = activeGripHand;
          stickman.activeSwordHand = activeGripHand === 'left' ? 'right' : 'left';

          const swordSideSign = fH === 1 ? 1 : -1;
          const stationarySwordX = neckX + swordSideSign * 6.5 + sway * 0.3;
          const stationarySwordY = Math.min(belowY - 6, neckY + 25.5);

          const statLX = fH === 1 ? singleGripX : stationarySwordX;
          const statLY = fH === 1 ? singleGripY : stationarySwordY;
          const statRX = fH === 1 ? stationarySwordX : singleGripX;
          const statRY = fH === 1 ? stationarySwordY : singleGripY;

          let lHandTargetX = statLX * (1 - shimmyBlend) + handGripLX * shimmyBlend;
          let lHandTargetY = statLY * (1 - shimmyBlend) + handGripLY * shimmyBlend;
          let rHandTargetX = statRX * (1 - shimmyBlend) + handGripRX * shimmyBlend;
          let rHandTargetY = statRY * (1 - shimmyBlend) + handGripRY * shimmyBlend;

          if (isHangSwingingSword) {
            // Keep free hand firmly gripping the bar while the sword hand slashes cleanly
            const gripHandForSwing: 'left' | 'right' = fH === 1 ? 'left' : 'right';
            hang.gripHand = gripHandForSwing;
            stickman.activeSwordHand = fH === 1 ? 'right' : 'left';

            const idleSwordX = fH === 1 ? statRX : statLX;
            const idleSwordY = fH === 1 ? statRY : statLY;
            let swingHandX = idleSwordX;
            let swingHandY = idleSwordY;
            const combo = stickman.attackComboStep % 3;

            if (combo === 1) {
              if (swordSp < 0.24) {
                const w = smooth(swordSp / 0.24);
                swingHandX = idleSwordX + (neckX - fH * 4 - idleSwordX) * w;
                swingHandY = idleSwordY + (neckY + 14 - idleSwordY) * w;
              } else if (swordSp < 0.68) {
                const ease = 1 - Math.pow(1 - (swordSp - 0.24) / 0.44, 2.2);
                const sweepA = 1.05 - ease * 2.15;
                swingHandX = neckX + fH * Math.cos(sweepA) * 22;
                swingHandY = neckY + Math.sin(sweepA) * 19;
              } else {
                const r = smooth((swordSp - 0.68) / 0.32);
                const endX = neckX + fH * Math.cos(-1.1) * 22;
                const endY = neckY + Math.sin(-1.1) * 19;
                swingHandX = endX + (idleSwordX - endX) * r;
                swingHandY = endY + (idleSwordY - endY) * r;
              }
            } else if (combo === 2) {
              if (swordSp < 0.22) {
                const w = smooth(swordSp / 0.22);
                swingHandX = idleSwordX + (neckX - fH * 8 - idleSwordX) * w;
                swingHandY = idleSwordY + (neckY + 5 - idleSwordY) * w;
              } else if (swordSp < 0.68) {
                const ease = 1 - Math.pow(1 - (swordSp - 0.22) / 0.46, 2.4);
                swingHandX = neckX + fH * (-8 + 33 * ease);
                swingHandY = neckY + 4;
              } else {
                const r = smooth((swordSp - 0.68) / 0.32);
                const endX = neckX + fH * 25;
                const endY = neckY + 4;
                swingHandX = endX + (idleSwordX - endX) * r;
                swingHandY = endY + (idleSwordY - endY) * r;
              }
            } else {
              if (swordSp < 0.24) {
                const w = smooth(swordSp / 0.24);
                swingHandX = idleSwordX + (neckX - fH * 4 - idleSwordX) * w;
                swingHandY = idleSwordY + (neckY - 13 - idleSwordY) * w;
              } else if (swordSp < 0.68) {
                const ease = 1 - Math.pow(1 - (swordSp - 0.24) / 0.44, 2.2);
                const sweepA = -1.1 + ease * 2.05;
                swingHandX = neckX + fH * Math.cos(sweepA) * 22;
                swingHandY = neckY + Math.sin(sweepA) * 19;
              } else {
                const r = smooth((swordSp - 0.68) / 0.32);
                const endX = neckX + fH * Math.cos(0.95) * 22;
                const endY = neckY + Math.sin(0.95) * 19;
                swingHandX = endX + (idleSwordX - endX) * r;
                swingHandY = endY + (idleSwordY - endY) * r;
              }
            }

            swingHandY = Math.min(belowY - 6, swingHandY);
            if (fH === 1) {
              lHandTargetX = singleGripX;
              lHandTargetY = singleGripY;
              rHandTargetX = swingHandX;
              rHandTargetY = swingHandY;
            } else {
              rHandTargetX = singleGripX;
              rHandTargetY = singleGripY;
              lHandTargetX = swingHandX;
              lHandTargetY = swingHandY;
            }
          }

          const lArm = computeTwoBoneJoint(neckX, neckY, lHandTargetX, lHandTargetY, 13.5, 13.5, -1, 0.22);
          const rArm = computeTwoBoneJoint(neckX, neckY, rHandTargetX, rHandTargetY, 13.5, 13.5, 1, 0.22);
          ptsHang.lElbow.x = lArm.x;
          ptsHang.lElbow.y = lArm.y;
          ptsHang.lHand.x = lArm.endX;
          ptsHang.lHand.y = lArm.endY;
          ptsHang.rElbow.x = rArm.x;
          ptsHang.rElbow.y = rArm.y;
          ptsHang.rHand.x = rArm.endX;
          ptsHang.rHand.y = rArm.endY;
        } else {
          const lArm = computeTwoBoneJoint(neckX, neckY, handGripLX, handGripLY, 13.5, 13.5, -1, 0.2);
          const rArm = computeTwoBoneJoint(neckX, neckY, handGripRX, handGripRY, 13.5, 13.5, 1, 0.2);
          ptsHang.lElbow.x = lArm.x;
          ptsHang.lElbow.y = lArm.y;
          ptsHang.lHand.x = lArm.endX;
          ptsHang.lHand.y = lArm.endY;
          ptsHang.rElbow.x = rArm.x;
          ptsHang.rElbow.y = rArm.y;
          ptsHang.rHand.x = rArm.endX;
          ptsHang.rHand.y = rArm.endY;
        }

        if (
          stickman.interactReach &&
          stickman.interactReach.active &&
          stickman.interactReach.limb === 'hand' &&
          stickman.hurtTimer <= 0
        ) {
          const reach = stickman.interactReach;
          const bell = computeInteractReachBell(reach, world, input, stickman.jumpBufferTimer);
          if (bell > 0.02) {
            const reachDir = reach.targetX >= neckX ? 1 : -1;
            const reachArm = computeTwoBoneJoint(
              neckX,
              neckY,
              reach.targetX,
              reach.targetY,
              13.5,
              13.5,
              -reachDir,
              -0.25
            );
            const isRightReach = reach.side === 'right';
            hang.gripHand = isRightReach ? 'left' : 'right';
            if (isRightReach) {
              ptsHang.rElbow.x = ptsHang.rElbow.x + (reachArm.x - ptsHang.rElbow.x) * bell;
              ptsHang.rElbow.y = ptsHang.rElbow.y + (reachArm.y - ptsHang.rElbow.y) * bell;
              ptsHang.rHand.x = ptsHang.rHand.x + (reachArm.endX - ptsHang.rHand.x) * bell;
              ptsHang.rHand.y = ptsHang.rHand.y + (reachArm.endY - ptsHang.rHand.y) * bell;
              const gripArm = computeTwoBoneJoint(neckX, neckY, singleGripX, singleGripY, 13.5, 13.5, -1, 0.2);
              ptsHang.lElbow.x = gripArm.x;
              ptsHang.lElbow.y = gripArm.y;
              ptsHang.lHand.x = gripArm.endX;
              ptsHang.lHand.y = gripArm.endY;
            } else {
              ptsHang.lElbow.x = ptsHang.lElbow.x + (reachArm.x - ptsHang.lElbow.x) * bell;
              ptsHang.lElbow.y = ptsHang.lElbow.y + (reachArm.y - ptsHang.lElbow.y) * bell;
              ptsHang.lHand.x = ptsHang.lHand.x + (reachArm.endX - ptsHang.lHand.x) * bell;
              ptsHang.lHand.y = ptsHang.lHand.y + (reachArm.endY - ptsHang.lHand.y) * bell;
              const gripArm = computeTwoBoneJoint(neckX, neckY, singleGripX, singleGripY, 13.5, 13.5, 1, 0.2);
              ptsHang.rElbow.x = gripArm.x;
              ptsHang.rElbow.y = gripArm.y;
              ptsHang.rHand.x = gripArm.endX;
              ptsHang.rHand.y = gripArm.endY;
            }
          }
        }

        const legMaxFootY = belowY - 6.5;
        const shimmyKickL = Math.sin(shimmyPhase) * 5.8 * shimmyBlend;
        const shimmyKickR = -Math.sin(shimmyPhase) * 5.8 * shimmyBlend;
        const shimmyLiftL = Math.max(0, Math.sin(shimmyPhase)) * 4.5 * shimmyBlend;
        const shimmyLiftR = Math.max(0, -Math.sin(shimmyPhase)) * 4.5 * shimmyBlend;

        let lTargetFootY = Math.min(
          legMaxFootY,
          finalPelvisY + 34.5 - compactRatio * 14 + legLiftBiasY - shimmyLiftL
        );
        let rTargetFootY = Math.min(
          legMaxFootY - 2,
          finalPelvisY + 30.5 - compactRatio * 17 + legLiftBiasY - shimmyLiftR
        );
        let lTargetFootX = pelvisX - fH * (3.5 + compactRatio * 10) + sway * 0.9 + legTrailBiasX + shimmyKickL;
        let rTargetFootX = pelvisX + fH * (4.5 + compactRatio * 13) + sway * 1.05 + legTrailBiasX + shimmyKickR;

        if (isHangKicking) {
          const kickWeight = clamp(kickChamber + kickExt, 0, 1);
          const kickFootTargetX =
            pelvisX +
            fH * (-6.0 * kickChamber + 32.0 * kickExt);
          const kickFootTargetY = Math.min(
            legMaxFootY,
            finalPelvisY + (12.0 * kickChamber - 4.0 * kickExt)
          );
          const balFootTargetX = pelvisX - fH * (6.5 + 3.0 * kickExt);
          const balFootTargetY = Math.min(legMaxFootY, finalPelvisY + 28.0);

          if (fH === 1) {
            rTargetFootX = rTargetFootX * (1 - kickWeight) + kickFootTargetX * kickWeight;
            rTargetFootY = rTargetFootY * (1 - kickWeight) + kickFootTargetY * kickWeight;
            lTargetFootX = lTargetFootX * (1 - kickWeight) + balFootTargetX * kickWeight;
            lTargetFootY = lTargetFootY * (1 - kickWeight) + balFootTargetY * kickWeight;
          } else {
            lTargetFootX = lTargetFootX * (1 - kickWeight) + kickFootTargetX * kickWeight;
            lTargetFootY = lTargetFootY * (1 - kickWeight) + kickFootTargetY * kickWeight;
            rTargetFootX = rTargetFootX * (1 - kickWeight) + balFootTargetX * kickWeight;
            rTargetFootY = rTargetFootY * (1 - kickWeight) + balFootTargetY * kickWeight;
          }
        }

        let hangFootReachSide: 'left' | 'right' | null = null;
        if (
          stickman.interactReach &&
          stickman.interactReach.active &&
          stickman.interactReach.limb === 'foot' &&
          stickman.hurtTimer <= 0
        ) {
          const reach = stickman.interactReach;
          const bell = computeInteractReachBell(reach, world, input, stickman.jumpBufferTimer);
          if (bell > 0.02) {
            hangFootReachSide = reach.side;
            if (reach.side === 'right') {
              rTargetFootX = rTargetFootX + (reach.targetX - rTargetFootX) * bell;
              rTargetFootY = rTargetFootY + (reach.targetY - rTargetFootY) * bell;
            } else {
              lTargetFootX = lTargetFootX + (reach.targetX - lTargetFootX) * bell;
              lTargetFootY = lTargetFootY + (reach.targetY - lTargetFootY) * bell;
            }
          }
        }

        const kickBendDir =
          hangFootReachSide !== null && stickman.interactReach
            ? stickman.interactReach.targetX >= pelvisX
              ? 1
              : -1
            : fH;
        const lLeg = computeTwoBoneJoint(
          pelvisX,
          finalPelvisY,
          lTargetFootX,
          lTargetFootY,
          18,
          18,
          hangFootReachSide === 'left' ? kickBendDir : fH,
          -0.25
        );
        const rLeg = computeTwoBoneJoint(
          pelvisX,
          finalPelvisY,
          rTargetFootX,
          rTargetFootY,
          18,
          18,
          hangFootReachSide === 'right' ? kickBendDir : fH,
          -0.25
        );

        ptsHang.lKnee.x = lLeg.x;
        ptsHang.lKnee.y =
          hangFootReachSide === 'left'
            ? lLeg.y
            : Math.min(lLeg.y, legMaxFootY - 4);
        ptsHang.lFoot.x = lLeg.endX;
        ptsHang.lFoot.y = lLeg.endY;
        ptsHang.rKnee.x = rLeg.x;
        ptsHang.rKnee.y =
          hangFootReachSide === 'right'
            ? rLeg.y
            : Math.min(rLeg.y, legMaxFootY - 4);
        ptsHang.rFoot.x = rLeg.endX;
        ptsHang.rFoot.y = rLeg.endY;

        for (const k of Object.keys(ptsHang) as StickPointKey[]) {
          ptsHang[k].prevX = ptsHang[k].x;
          ptsHang[k].prevY = ptsHang[k].y;
        }

        clampStickmanToViewport(stickman, world.width, world.height);
        stickman.grounded = false;
        stickman.standingSurface = null;
        stickman.pose = 'hang';
        stickman.insideWindowId = resolveInsideWindowId(
          world,
          ptsHang.pelvis.x,
          Math.max(ptsHang.lFoot.y, ptsHang.rFoot.y) + 4.5,
          ptsHang.head.y - ptsHang.head.radius,
          null,
          hang,
          0,
          null,
          null
        );
        stickman.actionState = resolveStickmanActionState(stickman, 0, 0);
        return events;
      }
    }
  }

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

      const startLean = 0.34;
      const endLean = 0.085;
      const lean = side * (startLean * (1 - t) + endLean * t);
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
        stickman.groundY = stickman.ledgeClimbTopY;
        const landedTop = getOpenWindowSurfaces(world).find(
          (s) =>
            s.kind === 'top' &&
            Math.abs(s.surfaceY - stickman.ledgeClimbTopY) <= 4 &&
            targetPx >= s.rect.x - 4 &&
            targetPx <= s.rect.x + s.rect.width + 4
        );
        stickman.standingSurface = landedTop
          ? { appId: landedTop.appId, kind: 'top', surfaceY: landedTop.surfaceY }
          : null;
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
      clampStickmanToViewport(stickman, world.width, world.height);
      stickman.insideWindowId = resolveInsideWindowId(
        world,
        ptsClimb.pelvis.x,
        Math.max(ptsClimb.lFoot.y, ptsClimb.rFoot.y) + 4.5,
        ptsClimb.head.y - ptsClimb.head.radius,
        stickman.standingSurface,
        null,
        0,
        null,
        null
      );
      stickman.actionState = resolveStickmanActionState(stickman, 0, 0);
      return events;
    }
  }

  // Enforce timed wall-cling expiration and smooth Down-button release
  if (stickman.wallClingSide !== 0) {
    if ((stickman.wallReleaseTimer ?? 0) > 0) {
      stickman.wallReleaseTimer = Math.max(0, (stickman.wallReleaseTimer ?? 0) - clampedDt);
      if (stickman.wallReleaseTimer <= 0.001) {
        const away = (-stickman.wallClingSide) as -1 | 1;
        detachFromWall(stickman, 0.42, false);
        const keys = Object.keys(stickman.points) as StickPointKey[];
        for (const k of keys) {
          const pt = stickman.points[k];
          pt.prevX = pt.x - away * 46 * subDt;
          pt.prevY = pt.y - 78 * subDt;
        }
        stickman.hangDropAnimTimer = 0.28;
      }
    } else if (canAct && (downJustPressed || input.down)) {
      stickman.wallReleaseTimer = 0.16;
      stickman.wallClingHitchTimer = 0;
    } else if (stickman.wallClingHitchTimer > 0) {
      stickman.wallClingHitchTimer = Math.max(0, stickman.wallClingHitchTimer - clampedDt);
    } else {
      stickman.wallClingTimer = Math.max(0, stickman.wallClingTimer - clampedDt);
      if (stickman.wallClingTimer <= 0.001) {
        detachFromWall(stickman, 0.45, true);
      }
    }
  } else {
    stickman.wallReleaseTimer = 0;
  }

  const moveDir =
    canAct &&
    !stickman.swordThrowAiming &&
    !stickman.warningThrowAiming &&
    !stickman.brushThrowAiming &&
    !stickman.letterThrowAiming
      ? rawHorizDir
      : 0;

  // Michael Jackson Moonwalk state machine (Down + horizontal movement while grounded)
  const hasMoonwalkBlockingState =
    !canAct ||
    Boolean(activeCage) ||
    Boolean(activeTrapBox) ||
    (!stickman.grounded && stickman.coyoteTimer <= 0.04) ||
    stickman.wallClingSide !== 0 ||
    Boolean(stickman.hangState?.active) ||
    stickman.hangPullUpTimer > 0 ||
    stickman.ledgeClimbTimer > 0 ||
    Boolean(stickman.backflipActive) ||
    stickman.dashTimer > 0 ||
    stickman.attackTimer > 0 ||
    stickman.swordSwingTimer > 0 ||
    stickman.swordThrowAiming ||
    Boolean(stickman.warningThrowAiming) ||
    Boolean(stickman.brushThrowAiming) ||
    Boolean(stickman.paintToolThrowAiming) ||
    Boolean(stickman.letterThrowAiming) ||
    Boolean((stickman.paintToolUseTimer ?? 0) > 0) ||
    Boolean(stickman.hasWarningBanner) ||
    Boolean(stickman.interactReach?.active) ||
    Boolean(stickman.swordPickupReach?.active) ||
    Boolean(stickman.brushPickupReach?.active) ||
    Boolean(stickman.paintToolPickupReach?.active) ||
    Boolean(stickman.letterPickupReach?.active) ||
    Boolean(stickman.warningPickupReach?.active) ||
    stickman.jumpBufferTimer > 0 ||
    input.jumpPressed;

  const wantsMoonwalk = !hasMoonwalkBlockingState && input.down && moveDir !== 0;
  const curMwPhase = stickman.moonwalkPhase ?? 'none';

  if (hasMoonwalkBlockingState) {
    if (curMwPhase !== 'none') {
      resetMoonwalkState(stickman);
    }
  } else if (wantsMoonwalk) {
    const glideDir = moveDir as -1 | 1;
    const mwFacing = (-glideDir) as 1 | -1;
    const carryingHandItem = Boolean(
      stickman.hasSword || stickman.hasBrush || stickman.hasPaintTool || stickman.hasLetter
    );
    const hatSide: 'left' | 'right' = carryingHandItem
      ? mwFacing === 1
        ? 'left'
        : 'right'
      : mwFacing === 1
        ? 'right'
        : 'left';
    stickman.moonwalkGlideDir = glideDir;
    stickman.moonwalkFacing = mwFacing;
    stickman.moonwalkHandSide = hatSide;

    if (curMwPhase === 'none') {
      stickman.moonwalkPhase = 'draw';
      stickman.moonwalkTimer = 0;
      stickman.moonwalkDuration = MOONWALK_DRAW_DURATION;
      stickman.moonwalkGlidePhase = 0;
      stickman.moonwalkHatProgress = 0;
      stickman.moonwalkHatVisible = false;
      stickman.moonwalkHatBehindBack = true;
      stickman.moonwalkHatScale = 0;
      stickman.moonwalkHeadTilt = 0;
    } else if (curMwPhase === 'draw') {
      stickman.moonwalkTimer = (stickman.moonwalkTimer ?? 0) + clampedDt;
      if (stickman.moonwalkTimer >= MOONWALK_DRAW_DURATION) {
        stickman.moonwalkPhase = 'active';
        stickman.moonwalkTimer = 0;
        stickman.moonwalkDuration = 0;
        stickman.moonwalkHatProgress = 1;
        stickman.moonwalkHatVisible = true;
        stickman.moonwalkHatBehindBack = false;
        stickman.moonwalkHatScale = 1;
      }
    } else if (curMwPhase === 'active') {
      stickman.moonwalkTimer = (stickman.moonwalkTimer ?? 0) + clampedDt;
      stickman.moonwalkHatProgress = 1;
      stickman.moonwalkHatVisible = true;
      stickman.moonwalkHatBehindBack = false;
      stickman.moonwalkHatScale = 1;
    } else if (curMwPhase === 'tuck') {
      const curProg = clamp(stickman.moonwalkHatProgress ?? 0, 0, 1);
      stickman.moonwalkPhase = 'draw';
      stickman.moonwalkDuration = MOONWALK_DRAW_DURATION;
      stickman.moonwalkTimer = clamp(0.16 + curProg * 0.68, 0, 0.92) * MOONWALK_DRAW_DURATION;
    }
  } else if (curMwPhase !== 'none') {
    if (curMwPhase === 'draw') {
      if ((stickman.moonwalkTimer ?? 0) < 0.06) {
        resetMoonwalkState(stickman);
      } else {
        const curProg = clamp(stickman.moonwalkHatProgress ?? 0, 0, 1);
        stickman.moonwalkPhase = 'tuck';
        stickman.moonwalkDuration = MOONWALK_TUCK_DURATION;
        stickman.moonwalkTimer = clamp(1 - curProg, 0, 1) * 0.72 * MOONWALK_TUCK_DURATION;
      }
    } else if (curMwPhase === 'active') {
      stickman.moonwalkPhase = 'tuck';
      stickman.moonwalkTimer = 0;
      stickman.moonwalkDuration = MOONWALK_TUCK_DURATION;
    } else if (curMwPhase === 'tuck') {
      stickman.moonwalkTimer = (stickman.moonwalkTimer ?? 0) + clampedDt;
      if (stickman.moonwalkTimer >= MOONWALK_TUCK_DURATION) {
        resetMoonwalkState(stickman);
      }
    }
  }

  const inMoonwalk = (stickman.moonwalkPhase ?? 'none') !== 'none';
  const preTurnFacing = stickman.facing;
  if (!inMoonwalk && stickman.grounded && moveDir !== 0 && stickman.dashTimer <= 0 && stickman.wallClingSide === 0) {
    if (moveDir !== preTurnFacing) {
      if ((stickman.backflipGraceTimer ?? 0) <= 0 || stickman.backflipPreTurnFacing !== preTurnFacing) {
        stickman.backflipPreTurnFacing = preTurnFacing;
        stickman.backflipGraceTimer = BACKFLIP_TURN_GRACE;
      }
    } else if (moveDir === stickman.backflipPreTurnFacing) {
      stickman.backflipGraceTimer = 0;
    }
  } else if (inMoonwalk || (!stickman.grounded && stickman.coyoteTimer <= 0)) {
    stickman.backflipGraceTimer = 0;
  }

  if (inMoonwalk && stickman.moonwalkFacing) {
    stickman.facing = stickman.moonwalkFacing;
  } else if (
    moveDir !== 0 &&
    !stickman.backflipActive &&
    stickman.dashTimer <= 0 &&
    stickman.wallClingSide === 0 &&
    (stickman.wallJumpLockTimer <= 0 || moveDir === -stickman.lastWallClingSide)
  ) {
    stickman.facing = moveDir as 1 | -1;
  }
  stickman.activeSwordHand =
    inMoonwalk && stickman.moonwalkHandSide
      ? stickman.moonwalkHandSide === 'right'
        ? 'left'
        : 'right'
      : stickman.facing === 1
        ? 'right'
        : 'left';

  // Smooth turnaround interpolation (preserves instant physics facing/movement while pivoting posture smoothly)
  const turnDur = stickman.turnAnimDuration ?? 0.17;
  const instantSnapTurn =
    stickman.backflipActive ||
    stickman.hurtTimer > 0 ||
    stickman.cursorGrabbed ||
    stickman.wallClingSide !== 0 ||
    stickman.dashTimer > 0 ||
    stickman.attackTimer > 0 ||
    stickman.swordSwingTimer > 0 ||
    stickman.paintToolThrowAiming ||
    (stickman.paintToolThrowAnimTimer ?? 0) > 0 ||
    (stickman.paintToolUseTimer ?? 0) > 0 ||
    stickman.letterThrowAiming ||
    (stickman.letterThrowAnimTimer ?? 0) > 0;
  if (instantSnapTurn) {
    stickman.turnVisualFacing = stickman.facing;
    stickman.turnAnimTimer = 0;
  } else {
    const curVf = stickman.turnVisualFacing ?? stickman.facing;
    const diffVf = stickman.facing - curVf;
    if (Math.abs(diffVf) > 0.002) {
      const turnRate = 2 / Math.max(0.08, turnDur);
      const nextVf =
        Math.abs(diffVf) <= turnRate * clampedDt
          ? stickman.facing
          : curVf + Math.sign(diffVf) * turnRate * clampedDt;
      stickman.turnVisualFacing = clamp(nextVf, -1, 1);
      stickman.turnAnimTimer = (Math.abs(stickman.facing - stickman.turnVisualFacing) * 0.5) * turnDur;
    } else {
      stickman.turnVisualFacing = stickman.facing;
      stickman.turnAnimTimer = 0;
    }
  }

  // Co-op upward jump boost for Player & Red (exact Orange copy)
  if (
    input.coopPressed &&
    canAct &&
    !activeCage &&
    !trapTopBlocked &&
    (stickman.id === 'player' ||
      stickman.id === 'red' ||
      stickman.id === 'yellow' ||
      stickman.id === 'green')
  ) {
    if (triggerCoopBoostJump(stickman, clampedDt)) {
      resetBackflipState(stickman);
      resetMoonwalkState(stickman);
      events.coopLaunched = true;
    }
  }

  // Unified Attack/Dash button: sword swings stay completely grounded/stable without unwanted lunge;
  // unarmed ground attacks use varied hand strikes (no ground kick) with light forward lunge only on ground.
  // When wielding a grabbed Paint tool, Attack triggers tool spray/scrub/strike in paintToolCombat instead.
  const attackDashPressed = input.attackPressed || input.dashPressed;
  if (canAct && attackDashPressed) {
    const dashDir = moveDir !== 0 ? (moveDir as 1 | -1) : stickman.facing;
    if (stickman.hasSword && !stickman.hasPaintTool && stickman.swordSwingCooldown <= 0) {
      const nextStep = stickman.attackComboWindow > 0 ? (stickman.attackComboStep + 1) % 3 : 0;
      stickman.attackComboStep = nextStep;
      stickman.attackComboWindow = 0.72;
      stickman.facing = stickman.wallClingSide !== 0 ? ((-stickman.wallClingSide) as 1 | -1) : dashDir;
      stickman.swordSwingTimer = 0.28;
      stickman.swordSwingCooldown = 0.30;
      stickman.swordThrowAiming = false;
      resetBackflipState(stickman);
      resetMoonwalkState(stickman);
      stickman.backflipLandTimer = 0;
      events.attacked = true;
    } else if (!stickman.hasSword && !stickman.hasPaintTool && stickman.attackCooldown <= 0) {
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
      resetBackflipState(stickman);
      resetMoonwalkState(stickman);
      stickman.backflipLandTimer = 0;
      events.attacked = true;
      if (stickman.grounded && !activeCage && !activeTrapBox && stickman.dashCooldown <= 0 && stickman.pushingSide === 0) {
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
    stickman.hurtTimer <= 0 &&
    !stickman.cursorGrabbed &&
    stickman.wallClingSide === 0 &&
    stickman.ledgeClimbTimer <= 0 &&
    stickman.dashTimer <= 0 &&
    stickman.attackTimer <= 0 &&
    stickman.swordSwingTimer <= 0 &&
    !stickman.swordThrowAiming &&
    !stickman.warningThrowAiming &&
    !stickman.brushThrowAiming &&
    !stickman.paintToolThrowAiming &&
    !stickman.letterThrowAiming &&
    !(stickman.paintToolUseTimer && stickman.paintToolUseTimer > 0) &&
    stickman.swordThrowAnimTimer <= 0 &&
    !(stickman.warningThrowAnimTimer && stickman.warningThrowAnimTimer > 0) &&
    !(stickman.paintToolThrowAnimTimer && stickman.paintToolThrowAnimTimer > 0) &&
    !(stickman.letterThrowAnimTimer && stickman.letterThrowAnimTimer > 0) &&
    !stickman.interactReach?.active &&
    !stickman.swordPickupReach?.active &&
    !stickman.brushPickupReach?.active &&
    !stickman.paintToolPickupReach?.active &&
    !stickman.letterPickupReach?.active &&
    !stickman.warningPickupReach?.active &&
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
  const superBoost = (stickman.superPowerTimer ?? 0) > 0;
  const speedMult = superBoost ? 1.24 : 1;
  const jumpMult = superBoost ? 1.14 : 1;
  if (stickman.jumpBufferTimer > 0 && canAct) {
    if (stickman.coyoteTimer > 0 && pelvisVy >= -140) {
      const isInstantBackward = moveDir !== 0 && moveDir === -preTurnFacing;
      const isGraceBackward =
        moveDir !== 0 &&
        (stickman.backflipGraceTimer ?? 0) > 0 &&
        moveDir === -(stickman.backflipPreTurnFacing ?? preTurnFacing);
      const canTriggerBackflip =
        (isInstantBackward || isGraceBackward) &&
        !stickman.hasWarningBanner &&
        !stickman.interactReach?.active &&
        !stickman.swordPickupReach?.active &&
        !stickman.brushPickupReach?.active &&
        !stickman.paintToolPickupReach?.active &&
        !stickman.letterPickupReach?.active &&
        !stickman.warningPickupReach?.active &&
        stickman.wallJumpLockTimer <= 0 &&
        stickman.dashTimer <= 0;

      if (canTriggerBackflip) {
        const flipFacing = (
          isInstantBackward ? preTurnFacing : (stickman.backflipPreTurnFacing ?? preTurnFacing)
        ) as 1 | -1;
        const flipDir = (-flipFacing) as 1 | -1;
        const flipVy = BACKFLIP_VY * jumpMult;
        const flipVx = flipDir * BACKFLIP_VX * speedMult;
        launchStickmanUpward(stickman, flipVy, subDt, false);
        const keys = Object.keys(pts) as StickPointKey[];
        for (const k of keys) {
          pts[k].prevX = pts[k].x - flipVx * subDt;
        }
        const tEst = clamp(
          (2 * Math.abs(flipVy)) / (GRAVITY * BACKFLIP_GRAVITY_SCALE),
          0.56,
          0.76
        );
        const omegaAvg = (Math.PI * 2) / tEst;
        const initL = -flipFacing * omegaAvg * 0.88;
        stickman.facing = flipFacing;
        stickman.turnVisualFacing = flipFacing;
        stickman.turnAnimTimer = 0;
        stickman.backflipActive = true;
        stickman.backflipFacing = flipFacing;
        stickman.backflipDir = flipDir;
        stickman.backflipElapsed = 0;
        stickman.backflipDuration = tEst;
        stickman.backflipProgress = 0;
        stickman.backflipAngle = 0;
        stickman.backflipTuck = 0;
        stickman.backflipAngularMomentum = initL;
        stickman.backflipAngVel = initL / 1.45;
        stickman.backflipStartGroundY =
          stickman.groundY > 0 ? stickman.groundY : world.height - TASKBAR_HEIGHT;
        stickman.backflipRecoveringEarly = false;
        stickman.backflipRecoverTarget = -flipFacing * Math.PI * 2;
        stickman.backflipFootBalance = 0;
        stickman.backflipGraceTimer = 0;
        stickman.backflipLandTimer = 0;
        stickman.launchGraceTimer = 0.24;
      } else {
        launchStickmanUpward(stickman, JUMP_VY * jumpMult, subDt, false);
        resetBackflipState(stickman);
        stickman.backflipLandTimer = 0;
        if (moveDir !== 0) {
          stickman.facing = moveDir as 1 | -1;
        }
      }
      if (stickman.interactReach && stickman.interactReach.limb === 'foot') {
        stickman.interactReach = null;
      }
      stickman.jumpBufferTimer = 0;
      events.jumped = true;
    } else if (stickman.wallClingSide !== 0) {
      const side = stickman.wallClingSide as -1 | 1;
      if (stickman.wallNearLedge && stickman.wallTopY > 0 && moveDir === side) {
        // Jump + move toward barrier while near top surface: climb smoothly onto the top surface
        stickman.ledgeClimbTimer = 0.58;
        stickman.ledgeClimbDuration = 0.58;
        stickman.ledgeClimbSide = side;
        stickman.ledgeClimbStartX = pts.pelvis.x;
        stickman.ledgeClimbStartY = pts.pelvis.y;
        stickman.ledgeClimbTargetX = stickman.wallEdgeX + side * 20;
        const minCeilingClimbPy = Math.min(stickman.wallTopY - 11, SCREEN_MARGIN + pts.head.radius + 10);
        stickman.ledgeClimbTargetY = Math.max(stickman.wallTopY - 40.0, minCeilingClimbPy);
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
        stickman.wallReleaseTimer = 0;
        stickman.wallNearLedge = false;
        stickman.wallJumpLockTimer = 0.28;
        resetBackflipState(stickman);
        stickman.backflipLandTimer = 0;
        stickman.jumpBufferTimer = 0;
        stickman.squashX = 0.85;
        stickman.squashY = 1.18;
        events.wallJumped = true;
      }
    }
  }

  // Smooth variable jump height cut on early release (backflip preserves arc cleanly)
  const minCutVy = stickman.backflipActive ? -350 : -260;
  const refJumpVy = stickman.backflipActive ? (pts.neck.y - pts.neck.prevY) / subDt : pelvisVy;
  if (
    !input.jumpHeld &&
    refJumpVy < minCutVy &&
    stickman.dashTimer <= 0 &&
    stickman.launchGraceTimer <= 0 &&
    !events.coopLaunched
  ) {
    const cutFactor = stickman.backflipActive ? 0.97 : 0.87;
    const keys = Object.keys(pts) as StickPointKey[];
    for (const k of keys) {
      const vy = pts[k].y - pts[k].prevY;
      if (vy < 0) {
        pts[k].prevY = pts[k].y - vy * cutFactor;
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
    standingSurfaceKind: null,
    standingSurfaceY: world.height - TASKBAR_HEIGHT,
    hitLeftAppId: null,
    hitLeftEdgeX: 0,
    hitRightAppId: null,
    hitRightEdgeX: 0,
    hitRisingBottom: false,
    hitCeiling: false,
  };

  const preStepPelvisY = pts.pelvis.y;
  const allPointKeys = Object.keys(pts) as StickPointKey[];

  // Cancel backflip cleanly if interrupted by hurt, cursor grab, wall cling, hang, or cage
  if (
    stickman.backflipActive &&
    (stickman.hurtTimer > 0 ||
      stickman.cursorGrabbed ||
      Boolean(activeCage) ||
      Boolean(trapTopBlocked) ||
      stickman.wallClingSide !== 0 ||
      Boolean(stickman.hangState?.active) ||
      stickman.hangPullUpTimer > 0 ||
      stickman.ledgeClimbTimer > 0 ||
      stickman.dashTimer > 0 ||
      stickman.attackTimer > 0 ||
      stickman.swordSwingTimer > 0 ||
      stickman.grounded)
  ) {
    resetBackflipState(stickman);
  }

  // Physically grounded just-under-head pivot backflip rotation:
  // conservation of angular momentum (L = I * ω) on full jumps, NEVER reversing rotation direction,
  // with adaptive early foot-balance settling when landing on an elevated platform/window leaving less airtime.
  if (stickman.backflipActive) {
    stickman.backflipElapsed = (stickman.backflipElapsed ?? 0) + clampedDt;
    const curVy = (pts.neck.y - pts.neck.prevY) / subDt;
    const curVx = (pts.neck.x - pts.neck.prevX) / subDt;
    const flipGravity = GRAVITY * BACKFLIP_GRAVITY_SCALE;
    const targetSurfY = findBackflipLandingSurfaceY(
      world,
      stickman,
      pts.neck.x,
      pts.neck.y,
      curVy,
      curVx,
      flipGravity
    );
    const targetNeckY = targetSurfY - 68.5;
    const remDy = Math.max(0, targetNeckY - pts.neck.y);
    const disc = Math.max(0, curVy * curVy + 2 * flipGravity * remDy);
    const tRemain = Math.max(0.02, (-curVy + Math.sqrt(disc)) / flipGravity);

    const fFlip = (stickman.backflipFacing ?? stickman.facing) as -1 | 1;
    const flipSign = -fFlip as -1 | 1;
    const curAngle = stickman.backflipAngle ?? 0;
    const absAngle = Math.abs(curAngle);
    const elapsed = stickman.backflipElapsed;
    const startGroundY = stickman.backflipStartGroundY ?? (world.height - TASKBAR_HEIGHT);
    const isHigherLanding = targetSurfY < startGroundY - 10;
    const fullTargetAngle = flipSign * Math.PI * 2;
    const fullAngleRemaining = Math.max(0, (fullTargetAngle - curAngle) * flipSign);
    const neededOmegaFor360 = fullAngleRemaining / Math.max(0.06, tRemain);

    // On an elevated landing with shorter airtime, boost smoothly in the TRUE backflip direction
    // and engage smooth foot-balance recovery before touchdown — NEVER reverse spin direction.
    if (
      !stickman.backflipRecoveringEarly &&
      isHigherLanding &&
      elapsed >= 0.03 &&
      absAngle < Math.PI * 1.92 &&
      neededOmegaFor360 > 9.4
    ) {
      stickman.backflipRecoveringEarly = true;
      stickman.backflipRecoverTarget = fullTargetAngle;
    }

    const recoveringEarly = Boolean(stickman.backflipRecoveringEarly);

    // Target physical tuck: athletic pull into knees, then open smoothly before touchdown
    const pullIn = clamp(elapsed / 0.09, 0, 1);
    const shouldExtend = recoveringEarly
      ? absAngle >= Math.PI * 1.44 || tRemain <= 0.15
      : absAngle >= Math.PI * 1.54 || tRemain <= 0.14;
    const targetTuck = shouldExtend ? 0 : pullIn;
    const prevTuck = stickman.backflipTuck ?? 0;
    const tuck = clamp(prevTuck + (targetTuck - prevTuck) * clamp(clampedDt * 18, 0, 1), 0, 1);
    stickman.backflipTuck = tuck;

    // Moment of inertia I decreases cleanly during tuck (1.45 open -> 0.65 tucked)
    const inertia = 1.45 - 0.80 * tuck;
    const baseL =
      stickman.backflipAngularMomentum && Math.abs(stickman.backflipAngularMomentum) > 0.1
        ? stickman.backflipAngularMomentum
        : flipSign * ((Math.PI * 2) / Math.max(0.45, stickman.backflipDuration ?? 0.68)) * 0.88;
    const velCoupling = 0.94 + 0.06 * clamp(Math.abs(curVx) / BACKFLIP_VX, 0, 1.2);
    const physOmega = (baseL * velCoupling) / inertia;

    let omega = physOmega;

    if (recoveringEarly) {
      const curSpeed = Math.max(0, (stickman.backflipAngVel ?? physOmega) * flipSign);
      const targetSpeed = clamp(neededOmegaFor360, Math.abs(physOmega), 17.5);
      const nextSpeed = curSpeed + (targetSpeed - curSpeed) * clamp(clampedDt * 16, 0, 1);
      omega = flipSign * nextSpeed;
    } else if (shouldExtend || tRemain < 0.18) {
      const angleErr = fullTargetAngle - curAngle;
      const openFactor = clamp(1 - tuck * 0.72, 0.25, 1);
      const settleOmega = angleErr / Math.max(0.06, tRemain);
      const blend = clamp(openFactor * (tRemain < 0.18 ? (0.18 - tRemain) / 0.14 : 0.45), 0, 0.88);
      omega = physOmega * (1 - blend) + settleOmega * blend;
    }

    // Strict invariant: NEVER spin backward against the true backflip direction
    if (omega * flipSign < 0) {
      omega = 0;
    }

    let nextAngle = curAngle + omega * clampedDt;
    if (flipSign * (nextAngle - fullTargetAngle) > 0) {
      nextAngle = fullTargetAngle;
      omega = 0;
    }

    const nextAbsAngle = Math.abs(nextAngle);
    const targetFootBalance =
      recoveringEarly && nextAbsAngle >= Math.PI * 1.52 && tRemain <= 0.14
        ? smoothStep01(clamp((0.14 - tRemain) / 0.10, 0, 1))
        : 0;
    const prevFootBal = stickman.backflipFootBalance ?? 0;
    stickman.backflipFootBalance = clamp(
      prevFootBal + (targetFootBalance - prevFootBal) * clamp(clampedDt * 22, 0, 1),
      0,
      1
    );

    stickman.backflipAngle = nextAngle;
    stickman.backflipAngVel = omega;
    stickman.backflipProgress = clamp(nextAbsAngle / (Math.PI * 2), 0, 1);
    stickman.facing = fFlip;
    stickman.turnVisualFacing = fFlip;
  }

  for (let s = 0; s < SUBSTEPS; s++) {
    const refPoint = stickman.backflipActive ? pts.neck : pelvis;
    pelvisVx = (refPoint.x - refPoint.prevX) / subDt;
    pelvisVy = (refPoint.y - refPoint.prevY) / subDt;
    const mwPreVerletX = pts.pelvis.x;
    let mwLockedSubVx: number | null = null;

    // 1. Controlled horizontal locomotion & immediate idle settling
    const mwPhaseSub = stickman.moonwalkPhase ?? 'none';
    const inMwSub = mwPhaseSub !== 'none' && stickman.grounded && stickman.hurtTimer <= 0;
    if (stickman.dashTimer <= 0 && stickman.wallClingSide === 0) {
      if (inMwSub) {
        let mwTargetVx = 0;
        if (mwPhaseSub === 'draw') {
          const dp = clamp((stickman.moonwalkTimer ?? 0) / MOONWALK_DRAW_DURATION, 0, 1);
          const glideRamp = smoothStep01((dp - 0.34) / 0.66);
          mwTargetVx = (stickman.moonwalkGlideDir ?? 0) * MOONWALK_SPEED * speedMult * glideRamp;
        } else if (mwPhaseSub === 'active') {
          mwTargetVx = (stickman.moonwalkGlideDir ?? 0) * MOONWALK_SPEED * speedMult;
        }
        let nextVx = pelvisVx;
        if (mwPhaseSub === 'tuck') {
          nextVx = Math.abs(pelvisVx) < 8 ? 0 : pelvisVx * Math.pow(0.00001, subDt);
        } else {
          const diff = mwTargetVx - pelvisVx;
          const step = Math.sign(diff) * Math.min(Math.abs(diff), GROUND_ACCEL * subDt);
          nextVx = pelvisVx + step;
          if (mwPhaseSub === 'active' && Math.abs(mwTargetVx - nextVx) < 0.05) {
            nextVx = mwTargetVx;
          }
          if (!stickman.cursorGrabbed) {
            mwLockedSubVx = nextVx;
          }
        }
        const dvx = (nextVx - pelvisVx) * subDt;
        for (const k of allPointKeys) {
          pts[k].prevX -= dvx;
        }
      } else {
        const airMaxSpeed = stickman.backflipActive
          ? BACKFLIP_VX * speedMult
          : MAX_AIR_SPEED * speedMult;
        const targetVx =
          moveDir * (stickman.grounded ? MAX_RUN_SPEED * speedMult : airMaxSpeed);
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
          const airDragBase = stickman.backflipActive ? 0.88 : 0.04;
          nextVx = Math.abs(pelvisVx) < 10 ? 0 : pelvisVx * Math.pow(airDragBase, subDt);
        }

        const dvx = (nextVx - pelvisVx) * subDt;
        for (const k of allPointKeys) {
          pts[k].prevX -= dvx;
        }
      }
    }

    // 2. Verlet integration with gravity & strong internal limb damping
    const isWallCling = stickman.wallClingSide !== 0 && !stickman.grounded && stickman.hurtTimer <= 0;
    const clingRatio = isWallCling ? clamp(stickman.wallClingTimer / WALL_CLING_MAX_DURATION, 0, 1) : 1;
    const rawRelease = isWallCling ? clamp((0.55 - clingRatio) / 0.55, 0, 1) : 0;
    const manualReleaseT =
      isWallCling && (stickman.wallReleaseTimer ?? 0) > 0
        ? clamp(1 - (stickman.wallReleaseTimer ?? 0) / 0.16, 0, 1)
        : 0;
    const smoothManualRelease = manualReleaseT * manualReleaseT * (3 - 2 * manualReleaseT);
    const clingRelease = Math.max(
      rawRelease * rawRelease * (3 - 2 * rawRelease),
      smoothManualRelease
    );

    const isIdleGrounded =
      stickman.grounded &&
      !inMwSub &&
      pelvisVy >= -50 &&
      moveDir === 0 &&
      stickman.dashTimer <= 0 &&
      stickman.hurtTimer <= 0;
    const flipGravMult =
      stickman.backflipActive &&
      ((stickman.backflipProgress ?? 0) < 0.98 || Boolean(stickman.backflipRecoveringEarly))
        ? BACKFLIP_GRAVITY_SCALE
        : 1.0;
    const gravityScale =
      stickman.cursorGrabbed
        ? 0.04
        : stickman.dashTimer > 0
          ? 0.05
          : pelvisVy < -50
            ? 1.0 * flipGravMult
            : isWallCling
              ? 0.08 + clingRelease * 0.48
              : isIdleGrounded
                ? 0.5
                : 1.0 * flipGravMult;

    const dampIdle =
      stickman.grounded &&
      !inMwSub &&
      moveDir === 0 &&
      stickman.dashTimer <= 0 &&
      stickman.wallJumpLockTimer <= 0 &&
      !stickman.cursorGrabbed;

    const refKey: StickPointKey = stickman.backflipActive ? 'neck' : 'pelvis';
    const refPt = pts[refKey];
    const pStepVx = refPt.x - refPt.prevX;
    const pStepVy = refPt.y - refPt.prevY;

    const maxPreVx =
      (stickman.dashTimer > 0
        ? DASH_SPEED + 60
        : stickman.cursorGrabbed || stickman.launchGraceTimer > 0
          ? 960
          : stickman.grounded
            ? MAX_RUN_SPEED * speedMult + 60
            : stickman.wallJumpLockTimer > 0
              ? WALL_JUMP_VX + 35
              : stickman.backflipActive
                ? BACKFLIP_VX * speedMult + 45
                : MAX_AIR_SPEED * speedMult + 35) * subDt;
    const allowSuperUp =
      stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0 || stickman.cursorGrabbed || superBoost;
    const maxUpVy = (allowSuperUp ? 2200 : Math.max(Math.abs(JUMP_VY), Math.abs(BACKFLIP_VY))) * subDt;
    const maxDownVy = 760 * subDt;

    for (const key of allPointKeys) {
      const pt = pts[key];
      const xDrag =
        dampIdle
          ? 0.52
          : isWallCling
            ? 0.2
            : stickman.backflipActive
              ? 0.9994
              : mwLockedSubVx !== null && key === 'pelvis'
                ? 1
                : 0.985;
      let vx = (pt.x - pt.prevX) * xDrag;
      // No artificial slow-motion vertical air drag when falling
      let vy = (pt.y - pt.prevY) * (dampIdle ? 0.92 : 0.9995);

      // Damp relative limb velocity toward reference point (head during backflip, pelvis otherwise)
      if (key !== refKey && stickman.hurtTimer <= 0 && !isWallCling) {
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

    // 3. Advance stride phase (or Moonwalk footwork cycle) continuously by horizontal speed traveled
    const stepVx = (pts.pelvis.x - pts.pelvis.prevX) / subDt;
    if (inMwSub && Math.abs(stepVx) > 2) {
      const clampedMwSpeed = Math.min(Math.abs(stepVx), MOONWALK_SPEED * 1.45);
      stickman.moonwalkGlidePhase =
        (stickman.moonwalkGlidePhase ?? 0) + clampedMwSpeed * subDt * (Math.PI / MOONWALK_CYCLE_DIST);
      if ((stickman.moonwalkGlidePhase ?? 0) > Math.PI * 200) {
        stickman.moonwalkGlidePhase = (stickman.moonwalkGlidePhase ?? 0) - Math.PI * 200;
      }
    } else if (
      (stickman.grounded || stickman.coyoteTimer > 0.05) &&
      Math.abs(stepVx) > 25 &&
      stickman.pushingSide === 0
    ) {
      const clampedRunSpeed = Math.min(Math.abs(stepVx), MAX_RUN_SPEED);
      stickman.stridePhase += clampedRunSpeed * subDt * 0.068;
      if (stickman.stridePhase > Math.PI * 200) {
        stickman.stridePhase -= Math.PI * 200;
      }
    }

    const rawStandY =
      stickman.groundY > 0 ? stickman.groundY : world.height - TASKBAR_HEIGHT;
    const activeFootFloorY = Math.max(pts.lFoot.y, pts.rFoot.y) + 4.5;
    const standSurfaceY =
      stickman.grounded && !stickman.standingSurface && Math.abs(rawStandY - activeFootFloorY) > 28
        ? activeFootFloorY
        : rawStandY;
    const uprightPelvisY = stickman.grounded ? standSurfaceY - 40.0 : pts.pelvis.y;
    const isCrouchHandReach =
      stickman.interactReach !== null &&
      stickman.interactReach.active &&
      stickman.interactReach.limb === 'hand' &&
      (stickman.interactReach.targetY > uprightPelvisY - 6 ||
        stickman.interactReach.targetKind === 'warningDismiss') &&
      !isWallCling &&
      stickman.hurtTimer <= 0;
    const isBendingForReach =
      isCrouchHandReach ||
      (stickman.swordPickupReach !== null &&
        stickman.swordPickupReach.active &&
        stickman.swordPickupReach.targetY > uprightPelvisY - 12) ||
      (stickman.brushPickupReach != null &&
        stickman.brushPickupReach.active &&
        stickman.brushPickupReach.targetY > uprightPelvisY - 12) ||
      (stickman.paintToolPickupReach != null &&
        stickman.paintToolPickupReach.active &&
        stickman.paintToolPickupReach.targetY > uprightPelvisY - 12) ||
      (stickman.letterPickupReach != null &&
        stickman.letterPickupReach.active &&
        stickman.letterPickupReach.targetY > uprightPelvisY - 12) ||
      (stickman.warningPickupReach != null &&
        stickman.warningPickupReach.active &&
        ((stickman.warningPickupReach.part !== 'triangle' &&
          stickman.warningPickupReach.source === 'world') ||
          stickman.warningPickupReach.targetY > uprightPelvisY - 12));

    const f = stickman.facing;
    const vfRaw = clamp(stickman.turnVisualFacing ?? f, -1, 1);
    const vf = Math.sin(vfRaw * Math.PI * 0.5);
    const vfBendDir = (Math.abs(vf) > 0.08 ? (vf > 0 ? 1 : -1) : f) as -1 | 1;
    const turnPivot = 1 - Math.abs(vf);
    // Ensure grounded stickman stands at full upright height (with gentle landing dip)
    if (
      stickman.grounded &&
      !inMwSub &&
      stickman.hurtTimer <= 0 &&
      !stickman.cursorGrabbed &&
      !isBendingForReach &&
      !isWallCling &&
      pelvisVy >= -40
    ) {
      const backflipLandAmt =
        (stickman.backflipLandTimer ?? 0) > 0 && moveDir === 0
          ? Math.sin(clamp((stickman.backflipLandTimer ?? 0) / 0.28, 0, 1) * Math.PI)
          : 0;
      const crouchDip =
        backflipLandAmt > 0
          ? backflipLandAmt * 9.5
          : stickman.landingTimer > 0
            ? Math.sin(clamp(stickman.landingTimer / 0.35, 0, 1) * Math.PI) * 5.0
            : 0;
      const minCeilingPelvisY = Math.min(standSurfaceY - 11, SCREEN_MARGIN + pts.head.radius + 10);
      const desiredPelvisY = Math.max(standSurfaceY - (40.0 - crouchDip), minCeilingPelvisY);
      if (pts.pelvis.y > desiredPelvisY + 0.15) {
        springTo(pts.pelvis, pts.pelvis.x, desiredPelvisY, 0.45);
      } else if (
        (isIdleGrounded || backflipLandAmt > 0.05) &&
        stickman.attackTimer <= 0 &&
        stickman.swordSwingTimer <= 0 &&
        pts.pelvis.y < desiredPelvisY - 0.15
      ) {
        springTo(pts.pelvis, pts.pelvis.x, desiredPelvisY, backflipLandAmt > 0.05 ? 0.36 : 0.25);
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
      const clingPy =
        stickman.wallNearLedge && stickman.wallTopY > 0
          ? Math.max(py, stickman.wallTopY + 12)
          : py;

      const bodyHoldX =
        stickman.wallEdgeX > 0
          ? stickman.wallEdgeX - side * (pts.pelvis.radius + 7 + clingRelease * 5.5)
          : px;
      const holdStrength = 0.34 * (1 - clingRelease * 0.72);
      springTo(pts.pelvis, bodyHoldX, clingPy + smoothManualRelease * 0.9, holdStrength);

      const curPx = pts.pelvis.x;
      const isClingSwinging = stickman.hasSword && stickman.swordSwingTimer > 0 && stickman.hurtTimer <= 0;
      const isClingAiming =
        stickman.hurtTimer <= 0 &&
        ((stickman.hasSword && stickman.swordThrowAiming) ||
          (stickman.hasPaintTool && stickman.paintToolThrowAiming) ||
          (stickman.hasLetter && stickman.letterThrowAiming));
      const isClingThrowFollow =
        stickman.hurtTimer <= 0 &&
        (stickman.swordThrowAnimTimer > 0 ||
          ((stickman.paintToolThrowAnimTimer ?? 0) > 0 && !stickman.hasPaintTool) ||
          ((stickman.letterThrowAnimTimer ?? 0) > 0 && !stickman.hasLetter));

      let slashChestShift = 0;
      let slashNeckShift = 0;
      if (isClingSwinging) {
        const sp = 1 - clamp(stickman.swordSwingTimer / 0.28, 0, 1);
        const swingPulse = sp < 0.24 ? -(sp / 0.24) * 0.45 : Math.sin(clamp((sp - 0.24) / 0.76, 0, 1) * Math.PI);
        slashChestShift = out * swingPulse * 3.0;
        slashNeckShift = out * swingPulse * 4.5;
      }

      const isClingInteracting = Boolean(
        stickman.interactReach?.active && stickman.interactReach.limb === 'hand' && stickman.hurtTimer <= 0
      );
      let clingReachLean = 0;
      if (isClingInteracting && stickman.interactReach) {
        const bell = computeInteractReachBell(
          stickman.interactReach,
          world,
          input,
          stickman.jumpBufferTimer
        );
        clingReachLean = clamp(stickman.interactReach.targetX - curPx, -18, 18) * 0.55 * bell;
      }

      const chestTargetX = curPx + out * (5 + clingRelease * 3) + slashChestShift + clingReachLean * 0.65;
      const chestTargetY = clingPy - 14 + clingRelease * 3;
      const neckTargetX = curPx + out * (9.5 + clingRelease * 4) + slashNeckShift + clingReachLean;
      const neckTargetY = clingPy - 26 + clingRelease * 5.5;
      const headTargetX = curPx + out * (12.5 + clingRelease * 5) + slashNeckShift * 0.65 + clingReachLean * 0.85;
      const headTargetY = clingPy - 36 + clingRelease * 7.5;

      springTo(pts.chest, chestTargetX, chestTargetY, 0.32);
      springTo(pts.neck, neckTargetX, neckTargetY, 0.32);
      springTo(pts.head, headTargetX, headTargetY, 0.32);

      const backHand = side === 1 ? pts.rHand : pts.lHand;
      const backElbow = side === 1 ? pts.rElbow : pts.lElbow;
      const frontHand = side === 1 ? pts.lHand : pts.rHand;
      const frontElbow = side === 1 ? pts.lElbow : pts.rElbow;

      const hitchRatio = stickman.wallNearLedge ? 0 : clamp(stickman.wallClingHitchTimer / 0.14, 0, 1);

      const backHandSurfaceX =
        stickman.wallEdgeX > 0
          ? stickman.wallEdgeX - side * (backHand.radius + 0.8 + clingRelease * 2.2)
          : curPx + side * (12 - clingRelease * 3);
      // During initial upward hitch, gripping hand reaches high and pulls down as body rises
      const backHandSurfaceY =
        stickman.wallNearLedge && stickman.wallTopY > 0
          ? Math.max(clingPy - 28, stickman.wallTopY + 1) + clingRelease * 14
          : clingPy - 28 - hitchRatio * 10 + clingRelease * 16;
      const gripStrength = 0.48 * (1 - clingRelease * 0.85);
      springTo(backElbow, curPx + side * (2 - clingRelease * 3), clingPy - 24 - hitchRatio * 5 + clingRelease * 7, 0.3);
      springTo(backHand, backHandSurfaceX, backHandSurfaceY, gripStrength);

      if (isClingSwinging) {
        // Actively swing/slash the sword-holding front arm in a crisp arc while keeping wall grip anchored
        const sp = 1 - clamp(stickman.swordSwingTimer / 0.28, 0, 1);
        const combo = stickman.attackComboStep % 3;
        const neckPosX = pts.neck.x;
        const neckPosY = pts.neck.y;
        let targetHandX = neckPosX + out * 22;
        let targetHandY = neckPosY + 4;

        if (combo === 1) {
          // Rising reverse slash
          if (sp < 0.24) {
            const w = sp / 0.24;
            targetHandX = neckPosX + out * (4 * w);
            targetHandY = neckPosY + 15 * w;
          } else if (sp < 0.68) {
            const s = (sp - 0.24) / 0.44;
            const ease = 1 - Math.pow(1 - s, 2.2);
            const sweepA = 1.15 - ease * 2.35;
            targetHandX = neckPosX + out * Math.cos(sweepA) * 25;
            targetHandY = neckPosY + Math.sin(sweepA) * 22;
          } else {
            const r = (sp - 0.68) / 0.32;
            targetHandX = neckPosX + out * (16 - 3 * r);
            targetHandY = neckPosY - 11 + 17 * r;
          }
        } else if (combo === 2) {
          // Crisp outward horizontal cleave
          if (sp < 0.22) {
            const w = sp / 0.22;
            targetHandX = neckPosX - out * (4 * w);
            targetHandY = neckPosY + 4;
          } else if (sp < 0.68) {
            const s = (sp - 0.22) / 0.46;
            const ease = 1 - Math.pow(1 - s, 2.5);
            targetHandX = neckPosX + out * (-4 + 30 * ease);
            targetHandY = neckPosY + 3 - 4 * ease;
          } else {
            const r = (sp - 0.68) / 0.32;
            targetHandX = neckPosX + out * (26 - 10 * r);
            targetHandY = neckPosY + 6 * r;
          }
        } else {
          // Overhead downward diagonal slash
          if (sp < 0.24) {
            const w = sp / 0.24;
            targetHandX = neckPosX + out * (2 * w);
            targetHandY = neckPosY + 2 - 19 * w;
          } else if (sp < 0.68) {
            const s = (sp - 0.24) / 0.44;
            const ease = 1 - Math.pow(1 - s, 2.2);
            const sweepA = -1.25 + ease * 2.2;
            targetHandX = neckPosX + out * Math.cos(sweepA) * 25;
            targetHandY = neckPosY + Math.sin(sweepA) * 22;
          } else {
            const r = (sp - 0.68) / 0.32;
            targetHandX = neckPosX + out * (17 - 4 * r);
            targetHandY = neckPosY + 14 - 4 * r;
          }
        }

        const slashArm = computeTwoBoneJoint(neckPosX, neckPosY, targetHandX, targetHandY, 13.5, 13.5, -out, 0.4);
        springTo(frontElbow, slashArm.x, slashArm.y, 0.42);
        springTo(frontHand, slashArm.endX, slashArm.endY, 0.50);
      } else if (isClingAiming) {
        const isLetterAim = Boolean(stickman.hasLetter && stickman.letterThrowAiming);
        const isPaintToolAim = Boolean(stickman.hasPaintTool && stickman.paintToolThrowAiming);
        const rawAx = isLetterAim
          ? (stickman.letterThrowAimX ?? out)
          : isPaintToolAim
            ? (stickman.paintToolThrowAimX ?? out)
            : stickman.swordThrowAimX;
        const rawAy = isLetterAim
          ? (stickman.letterThrowAimY ?? -0.22)
          : isPaintToolAim
            ? (stickman.paintToolThrowAimY ?? -0.15)
            : stickman.swordThrowAimY;
        const mag = Math.hypot(rawAx, rawAy) || 1;
        const nx = rawAx / mag;
        const ny = rawAy / mag;
        const aimArm = computeTwoBoneJoint(
          pts.neck.x,
          pts.neck.y,
          isLetterAim ? pts.neck.x - nx * 8 + out * 4 : pts.neck.x + nx * 16,
          isLetterAim ? pts.neck.y - ny * 6 - 7 : pts.neck.y + ny * 14 - 4,
          13.5,
          13.5,
          -out,
          0.35
        );
        springTo(frontElbow, aimArm.x, aimArm.y, 0.34);
        springTo(frontHand, aimArm.endX, aimArm.endY, 0.38);
      } else if (isClingThrowFollow) {
        const isLetterFollow = Boolean((stickman.letterThrowAnimTimer ?? 0) > 0 && !stickman.hasLetter && stickman.swordThrowAnimTimer <= 0);
        const isPaintToolFollow = Boolean((stickman.paintToolThrowAnimTimer ?? 0) > 0 && !stickman.hasPaintTool && stickman.swordThrowAnimTimer <= 0);
        const rawAx = isLetterFollow
          ? (stickman.letterThrowAimX ?? out)
          : isPaintToolFollow
            ? (stickman.paintToolThrowAimX ?? out)
            : stickman.swordThrowAimX;
        const rawAy = isLetterFollow
          ? (stickman.letterThrowAimY ?? -0.22)
          : isPaintToolFollow
            ? (stickman.paintToolThrowAimY ?? -0.15)
            : stickman.swordThrowAimY;
        const mag = Math.hypot(rawAx, rawAy) || 1;
        const nx = rawAx / mag;
        const ny = rawAy / mag;
        const followArm = computeTwoBoneJoint(
          pts.neck.x,
          pts.neck.y,
          pts.neck.x + nx * (isLetterFollow ? 25.5 : 24),
          pts.neck.y + ny * (isLetterFollow ? 25.5 : 22) + (isLetterFollow ? 0 : 2),
          13.5,
          13.5,
          -out,
          isLetterFollow ? 0.14 : 0.3
        );
        springTo(frontElbow, followArm.x, followArm.y, isLetterFollow ? 0.50 : 0.38);
        springTo(frontHand, followArm.endX, followArm.endY, isLetterFollow ? 0.65 : 0.44);
      } else {
        // Free front arm swings upward during hitch momentum, then balances outward
        springTo(frontElbow, curPx + out * 14, clingPy - 18 - hitchRatio * 10 + clingRelease * 5, 0.26);
        springTo(frontHand, curPx + out * (22 - hitchRatio * 4), clingPy - 10 - hitchRatio * 18 + clingRelease * 9, 0.26);
      }

      // Wall-slide legs: near the top edge, keep both legs hanging naturally slightly lower along the outer wall
      const backKnee = side === 1 ? pts.rKnee : pts.lKnee;
      const backFoot = side === 1 ? pts.rFoot : pts.lFoot;
      const frontKnee = side === 1 ? pts.lKnee : pts.rKnee;
      const frontFoot = side === 1 ? pts.lFoot : pts.rFoot;

      if (stickman.wallNearLedge) {
        springTo(backKnee, curPx + side * 4.5, clingPy + 17, 0.28);
        springTo(backFoot, curPx + side * (1.5 - clingRelease * 2), clingPy + 35, 0.28);
        springTo(frontKnee, curPx + out * 5.5, clingPy + 16.5, 0.28);
        springTo(frontFoot, curPx + out * 1.5, clingPy + 33.5, 0.28);
      } else {
        springTo(backKnee, curPx + side * 6, clingPy + 16 + hitchRatio * 2, 0.22);
        springTo(backFoot, curPx + side * (2 - clingRelease * 3), clingPy + 33.5 + hitchRatio * 2, 0.22);
        springTo(frontKnee, curPx + out * (14 + hitchRatio * 3), clingPy + 11 - hitchRatio * 9, 0.24);
        springTo(frontFoot, curPx + out * 5, clingPy + 27 - hitchRatio * 10, 0.24);
      }
    } else {
      const blockedAtScreenEdge =
        stickman.grounded &&
        moveDir !== 0 &&
        Math.abs(stepVx) < 45 &&
        ((moveDir === -1 && pts.pelvis.x <= SCREEN_MARGIN + 28) ||
          (moveDir === 1 && pts.pelvis.x >= world.width - SCREEN_MARGIN - 28));
      const isMoonwalkPose =
        inMwSub &&
        !isPushing &&
        stickman.dashTimer <= 0 &&
        stickman.attackTimer <= 0 &&
        stickman.swordSwingTimer <= 0 &&
        (stickman.paintToolUseTimer ?? 0) <= 0 &&
        !stickman.swordThrowAiming &&
        !stickman.warningThrowAiming &&
        !stickman.brushThrowAiming &&
        !stickman.paintToolThrowAiming &&
        !stickman.letterThrowAiming;
      const isRunningPose =
        !isMoonwalkPose &&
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
      const isWarningAiming = Boolean(
        stickman.warningThrowAiming && stickman.hasWarningBanner && stickman.hurtTimer <= 0
      );
      const isAimingThrow =
        ((stickman.swordThrowAiming && stickman.hasSword) ||
          (stickman.brushThrowAiming && stickman.hasBrush) ||
          (stickman.paintToolThrowAiming && stickman.hasPaintTool) ||
          (stickman.letterThrowAiming && stickman.hasLetter) ||
          isWarningAiming) &&
        stickman.hurtTimer <= 0;
      const isThrowFollowThrough =
        (stickman.swordThrowAnimTimer > 0 ||
          (stickman.warningThrowAnimTimer ?? 0) > 0 ||
          ((stickman.paintToolThrowAnimTimer ?? 0) > 0 && !stickman.hasPaintTool) ||
          ((stickman.letterThrowAnimTimer ?? 0) > 0 && !stickman.hasLetter)) &&
        stickman.hurtTimer <= 0;

      const isBackflipLanding =
        !isMoonwalkPose &&
        !isRunningPose &&
        !isPushing &&
        !isSwingingSword &&
        !isUnarmedAttacking &&
        !isAimingThrow &&
        !isThrowFollowThrough &&
        !isCrouchHandReach &&
        stickman.dashTimer <= 0 &&
        stickman.grounded &&
        (stickman.backflipLandTimer ?? 0) > 0;
      const backflipLandCurve = isBackflipLanding
        ? Math.sin(clamp((stickman.backflipLandTimer ?? 0) / 0.28, 0, 1) * Math.PI)
        : 0;
      const isBackflipPose =
        Boolean(stickman.backflipActive) &&
        !stickman.grounded &&
        stickman.hurtTimer <= 0 &&
        !isWallCling &&
        !isSwingingSword &&
        !isUnarmedAttacking &&
        !isAimingThrow &&
        !isThrowFollowThrough &&
        stickman.dashTimer <= 0 &&
        !stickman.cursorGrabbed;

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
      } else if (isWarningAiming) {
        spineAngle = -f * 0.16;
        torsoDropY = 1.5;
      } else if (isAimingThrow) {
        spineAngle = -f * 0.18;
        torsoDropY = 2.0;
      } else if (isThrowFollowThrough) {
        if ((stickman.warningThrowAnimTimer ?? 0) > 0 && !stickman.hasWarningBanner) {
          const tp = clamp((stickman.warningThrowAnimTimer ?? 0) / 0.22, 0, 1);
          spineAngle = f * 0.26 * Math.sin(tp * Math.PI * 0.85);
        } else if ((stickman.letterThrowAnimTimer ?? 0) > 0 && !stickman.hasLetter && stickman.swordThrowAnimTimer <= 0) {
          const lp = clamp((stickman.letterThrowAnimTimer ?? 0) / 0.24, 0, 1);
          const rawAx = stickman.letterThrowAimX ?? f;
          const rawAy = stickman.letterThrowAimY ?? -0.22;
          const aMag = Math.hypot(rawAx, rawAy) || 1;
          const nx = rawAx / aMag;
          const ny = rawAy / aMag;
          const horizBias = clamp(Math.abs(nx), 0.2, 1);
          const upTilt = ny < -0.5 ? (ny + 0.5) * 0.35 : 0;
          spineAngle = f * (0.28 * horizBias + upTilt) * Math.sin(lp * Math.PI * 0.82);
        } else {
          const tp = clamp(stickman.swordThrowAnimTimer / 0.18, 0, 1);
          spineAngle = f * 0.34 * tp;
        }
      } else if (stickman.dashTimer > 0) {
        spineAngle = f * 0.52;
      } else if (isPushing) {
        spineAngle = stickman.pushingSide * 0.32;
      } else if (isRunningPose) {
        // Authentic Alan Becker athletic forward sprint lean with smooth turnaround pivot
        spineAngle = vf * (0.13 + speedRatio * 0.14);
        torsoDropY = turnPivot * 2.2;
      } else if (isBackflipLanding) {
        spineAngle = f * 0.16 * backflipLandCurve;
      } else if (turnPivot > 0.02) {
        torsoDropY = turnPivot * 1.8;
      }

      const sinT = Math.sin(spineAngle);
      const cosT = Math.cos(spineAngle);

      const isCleanIdlePose =
        stickman.grounded &&
        stickman.hurtTimer <= 0 &&
        !stickman.cursorGrabbed &&
        !isWallCling &&
        !isMoonwalkPose &&
        !isRunningPose &&
        !isBackflipLanding &&
        !isPushing &&
        !isSwingingSword &&
        !isUnarmedAttacking &&
        !isAimingThrow &&
        !isThrowFollowThrough &&
        stickman.dashTimer <= 0 &&
        !stickman.interactReach?.active &&
        !stickman.swordPickupReach?.active &&
        !stickman.brushPickupReach?.active &&
        !stickman.paintToolPickupReach?.active &&
        !stickman.letterPickupReach?.active &&
        !stickman.warningPickupReach?.active &&
        (stickman.paintToolUseTimer ?? 0) <= 0 &&
        stickman.wallJumpLockTimer <= 0 &&
        moveDir === 0 &&
        Math.abs(stepVx) <= 20;

      if (stickman.hurtTimer <= 0 && !isCrouchHandReach && !isBackflipPose && !isMoonwalkPose) {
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
        if (isWarningAiming) {
          // Smooth two-handed overhead grip while aiming warning box/triangle (matches lockHandsToCarriedWarningBanner cleanly with zero jitter)
          const lArmCarry = computeTwoBoneJoint(
            neckX,
            neckY,
            pts.head.x - 13 + f * 3,
            pts.head.y - 10,
            13.5,
            13.5,
            -1,
            -0.35
          );
          const rArmCarry = computeTwoBoneJoint(
            neckX,
            neckY,
            pts.head.x + 13 + f * 3,
            pts.head.y - 10,
            13.5,
            13.5,
            1,
            -0.35
          );
          springTo(pts.lElbow, lArmCarry.x, lArmCarry.y, 0.34);
          springTo(pts.rElbow, rArmCarry.x, rArmCarry.y, 0.34);
          springTo(pts.lHand, lArmCarry.endX, lArmCarry.endY, 0.38);
          springTo(pts.rHand, rArmCarry.endX, rArmCarry.endY, 0.38);

          if (stickman.grounded) {
            const standFootY = standSurfaceY - 4.5;
            const frontLeg = computeTwoBoneJoint(px, py, px + f * 7.5, standFootY, 18, 18, f, 0);
            const backLeg = computeTwoBoneJoint(px, py, px - f * 7.5, standFootY, 18, 18, f, 0);
            springTo(pts.rKnee, f === 1 ? frontLeg.x : backLeg.x, f === 1 ? frontLeg.y : backLeg.y, 0.28);
            springTo(pts.rFoot, f === 1 ? frontLeg.endX : backLeg.endX, f === 1 ? frontLeg.endY : backLeg.endY, 0.30);
            springTo(pts.lKnee, f === 1 ? backLeg.x : frontLeg.x, f === 1 ? backLeg.y : frontLeg.y, 0.28);
            springTo(pts.lFoot, f === 1 ? backLeg.endX : frontLeg.endX, f === 1 ? backLeg.endY : frontLeg.endY, 0.30);
          }
        } else {
          const swordHand = f === 1 ? pts.rHand : pts.lHand;
          const swordElbow = f === 1 ? pts.rElbow : pts.lElbow;
          const offHand = f === 1 ? pts.lHand : pts.rHand;
          const offElbow = f === 1 ? pts.lElbow : pts.rElbow;

          // Cocked back throwing windup, off-hand pointing smoothly toward aim direction
          const aimDx = stickman.hasLetter
            ? stickman.letterThrowAimX ?? f
            : stickman.hasPaintTool
              ? stickman.paintToolThrowAimX ?? f
              : stickman.hasBrush
                ? stickman.brushThrowAimX ?? f
                : stickman.swordThrowAimX;
          const aimDy = stickman.hasLetter
            ? stickman.letterThrowAimY ?? -0.22
            : stickman.hasPaintTool
              ? stickman.paintToolThrowAimY ?? -0.15
              : stickman.hasBrush
                ? stickman.brushThrowAimY ?? 0
                : stickman.swordThrowAimY;
          const aMag = Math.hypot(aimDx, aimDy) || 1;
          const nx = aimDx / aMag;
          const ny = aimDy / aMag;
          const windTargetX =
            stickman.hasLetter || stickman.hasPaintTool ? neckX - nx * 8 - f * 5 : neckX - f * 11;
          const windTargetY =
            stickman.hasLetter || stickman.hasPaintTool ? neckY - ny * 6 - 8 : neckY - 12;
          const throwArm = computeTwoBoneJoint(neckX, neckY, windTargetX, windTargetY, 13.5, 13.5, -f, 0.3);
          const guideArm = computeTwoBoneJoint(
            neckX,
            neckY,
            neckX + nx * 18,
            neckY + ny * 17 + (stickman.hasLetter || stickman.hasPaintTool ? 0 : 2),
            13.5,
            13.5,
            -f,
            stickman.hasLetter || stickman.hasPaintTool ? 0.25 : 0.4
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
        }
      } else if (isThrowFollowThrough) {
        if ((stickman.warningThrowAnimTimer ?? 0) > 0 && !stickman.hasWarningBanner) {
          const wt = clamp((stickman.warningThrowAnimTimer ?? 0) / 0.22, 0, 1);
          const relBlend = Math.sin(wt * Math.PI * 0.65);
          const aimDx = stickman.warningThrowAimX ?? f;
          const aimDy = stickman.warningThrowAimY ?? -0.25;
          const targetHandX = neckX + aimDx * (17 * relBlend + 4 * (1 - relBlend));
          const targetHandY = neckY + aimDy * (15 * relBlend) - 4 * relBlend + 12 * (1 - relBlend);
          const lFollow = computeTwoBoneJoint(neckX, neckY, targetHandX - f * 3, targetHandY, 13.5, 13.5, -1, -0.2);
          const rFollow = computeTwoBoneJoint(neckX, neckY, targetHandX + f * 3, targetHandY, 13.5, 13.5, 1, -0.2);
          springTo(pts.lElbow, lFollow.x, lFollow.y, 0.34);
          springTo(pts.lHand, lFollow.endX, lFollow.endY, 0.38);
          springTo(pts.rElbow, rFollow.x, rFollow.y, 0.34);
          springTo(pts.rHand, rFollow.endX, rFollow.endY, 0.38);

          if (stickman.grounded) {
            const standFootY = standSurfaceY - 4.5;
            const frontLeg = computeTwoBoneJoint(px, py, px + f * 7.5, standFootY, 18, 18, f, 0);
            const backLeg = computeTwoBoneJoint(px, py, px - f * 7.5, standFootY, 18, 18, f, 0);
            springTo(pts.rKnee, frontLeg.x, frontLeg.y, 0.28);
            springTo(pts.rFoot, frontLeg.endX, frontLeg.endY, 0.28);
            springTo(pts.lKnee, backLeg.x, backLeg.y, 0.28);
            springTo(pts.lFoot, backLeg.endX, backLeg.endY, 0.28);
          }
        } else if (
          ((stickman.letterThrowAnimTimer ?? 0) > 0 && !stickman.hasLetter && stickman.swordThrowAnimTimer <= 0) ||
          ((stickman.paintToolThrowAnimTimer ?? 0) > 0 && !stickman.hasPaintTool && stickman.swordThrowAnimTimer <= 0)
        ) {
          const usePaintFollow = Boolean((stickman.paintToolThrowAnimTimer ?? 0) > 0 && !stickman.hasPaintTool);
          const rawAx = usePaintFollow ? (stickman.paintToolThrowAimX ?? f) : (stickman.letterThrowAimX ?? f);
          const rawAy = usePaintFollow ? (stickman.paintToolThrowAimY ?? -0.15) : (stickman.letterThrowAimY ?? -0.22);
          const aMag = Math.hypot(rawAx, rawAy) || 1;
          const nx = rawAx / aMag;
          const ny = rawAy / aMag;
          const throwDirSign: 1 | -1 = Math.abs(nx) > 0.12 ? (nx >= 0 ? 1 : -1) : f;
          const throwHand = throwDirSign === 1 ? pts.rHand : pts.lHand;
          const throwElbow = throwDirSign === 1 ? pts.rElbow : pts.lElbow;
          const offHand = throwDirSign === 1 ? pts.lHand : pts.rHand;
          const offElbow = throwDirSign === 1 ? pts.lElbow : pts.rElbow;

          const rem = clamp((stickman.letterThrowAnimTimer ?? 0) / 0.24, 0, 1);
          const p = 1 - rem;
          const ext = p < 0.22 ? 0.65 + 0.35 * (p / 0.22) : p < 0.78 ? 1.0 : 1.0 - 0.28 * ((p - 0.78) / 0.22);
          const reachDist = 26.2 * ext;
          const targetX = neckX + nx * reachDist;
          const targetY = neckY + ny * reachDist;
          const elbowBendBias = ny < -0.45 ? 0.08 : 0.16;

          const throwArm = computeTwoBoneJoint(
            neckX,
            neckY,
            targetX,
            targetY,
            13.5,
            13.5,
            -throwDirSign,
            elbowBendBias
          );
          const offArm = computeTwoBoneJoint(
            neckX,
            neckY,
            neckX - throwDirSign * 13,
            neckY + 9,
            13.5,
            13.5,
            throwDirSign,
            0.35
          );
          springTo(throwElbow, throwArm.x, throwArm.y, 0.54);
          springTo(throwHand, throwArm.endX, throwArm.endY, 0.72);
          springTo(offElbow, offArm.x, offArm.y, 0.28);
          springTo(offHand, offArm.endX, offArm.endY, 0.30);

          if (stickman.grounded) {
            const frontLeg = computeTwoBoneJoint(px, py, px + throwDirSign * 9, py + 35, 18, 18, throwDirSign, 0);
            const backLeg = computeTwoBoneJoint(px, py, px - throwDirSign * 9, py + 35, 18, 18, throwDirSign, 0);
            springTo(pts.rKnee, throwDirSign === 1 ? frontLeg.x : backLeg.x, throwDirSign === 1 ? frontLeg.y : backLeg.y, 0.24);
            springTo(pts.rFoot, throwDirSign === 1 ? frontLeg.endX : backLeg.endX, throwDirSign === 1 ? frontLeg.endY : backLeg.endY, 0.24);
            springTo(pts.lKnee, throwDirSign === 1 ? backLeg.x : frontLeg.x, throwDirSign === 1 ? backLeg.y : frontLeg.y, 0.24);
            springTo(pts.lFoot, throwDirSign === 1 ? backLeg.endX : frontLeg.endX, throwDirSign === 1 ? backLeg.endY : frontLeg.endY, 0.24);
          }
        } else {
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
      } else if (isBackflipPose) {
        // Physically grounded 360 backward flip pivoting slightly below the HEAD (at neck/base of head),
        // never reversing rotation direction, with smooth foot-balance settling on elevated surfaces
        const bp = clamp(stickman.backflipProgress ?? 0, 0, 1);
        const theta = stickman.backflipAngle ?? 0;
        const fFlip = stickman.backflipFacing ?? f;
        const isRecoveringEarly = Boolean(stickman.backflipRecoveringEarly);
        const footBalance = clamp(stickman.backflipFootBalance ?? 0, 0, 1);

        const tuck = clamp(
          stickman.backflipTuck ??
            (bp < 0.17
              ? smoothStep01(bp / 0.17)
              : bp < 0.72
                ? 1
                : bp < 0.98
                  ? 1 - smoothStep01((bp - 0.72) / 0.26)
                  : 0),
          0,
          1
        );

        const nx = pts.neck.x;
        const ny = pts.neck.y;
        const upX = Math.sin(theta);
        const upY = -Math.cos(theta);
        const fwdX = fFlip * Math.cos(theta);
        const fwdY = fFlip * Math.sin(theta);
        const toWorld = (fwd: number, upFromPivot: number) => ({
          x: nx + fwd * fwdX + upFromPivot * upX,
          y: ny + fwd * fwdY + upFromPivot * upY,
        });

        // Curved somersault spine tuck -> crisp upright extension, pivoted just below head (neck0)
        const elapsedFlip = stickman.backflipElapsed ?? 0;
        const curlA = 0.48 * tuck;
        const chest0 = { x: Math.sin(curlA) * 15, y: Math.cos(curlA) * 15 };
        const neck0 = {
          x: chest0.x + Math.sin(curlA * 1.38) * 13,
          y: chest0.y + Math.cos(curlA * 1.38) * 13,
        };
        const head0 = {
          x: neck0.x + Math.sin(curlA * 1.65) * 10.5,
          y: neck0.y + Math.cos(curlA * 1.65) * 10.5,
        };
        const toNeckPivot = (lx: number, ly: number) => toWorld(lx - neck0.x, ly - neck0.y);

        const pelvisW = toNeckPivot(0, 0);
        const chestW = toNeckPivot(chest0.x, chest0.y);
        const headW = toNeckPivot(head0.x, head0.y);
        springTo(pts.pelvis, pelvisW.x, pelvisW.y, 0.50);
        springTo(pts.chest, chestW.x, chestW.y, 0.50);
        springTo(pts.head, headW.x, headW.y, 0.52);

        // Legs: tight somersault tuck -> extend cleanly down before touchdown (with footBalance assist on elevated surfaces)
        const rFootExtX = 5.5;
        const rFootExtY = -32.5;
        const lFootExtX = -5.5;
        const lFootExtY = -33.5;
        const rFootTuckX = 4.5;
        const rFootTuckY = -6.5;
        const lFootTuckX = 0.5;
        const lFootTuckY = -8.5;

        const rFootLX = rFootExtX + (rFootTuckX - rFootExtX) * tuck;
        const rFootLY = rFootExtY + (rFootTuckY - rFootExtY) * tuck;
        const lFootLX = lFootExtX + (lFootTuckX - lFootExtX) * tuck;
        const lFootLY = lFootExtY + (lFootTuckY - lFootExtY) * tuck;

        const rLegL = computeTwoBoneJoint(0, 0, rFootLX, rFootLY, 18, 18, 1, 0.68 * tuck);
        const lLegL = computeTwoBoneJoint(0, 0, lFootLX, lFootLY, 18, 18, 1, 0.68 * tuck);
        let rKneeW = toNeckPivot(rLegL.x, rLegL.y);
        let rFootW = toNeckPivot(rLegL.endX, rLegL.endY);
        let lKneeW = toNeckPivot(lLegL.x, lLegL.y);
        let lFootW = toNeckPivot(lLegL.endX, lLegL.endY);

        if (footBalance > 0.02) {
          const balR = computeTwoBoneJoint(pelvisW.x, pelvisW.y, pelvisW.x + fFlip * 6.5, pelvisW.y + 32.5, 18, 18, fFlip, 0);
          const balL = computeTwoBoneJoint(pelvisW.x, pelvisW.y, pelvisW.x - fFlip * 6.5, pelvisW.y + 33.5, 18, 18, fFlip, 0);
          rKneeW = { x: rKneeW.x + (balR.x - rKneeW.x) * footBalance, y: rKneeW.y + (balR.y - rKneeW.y) * footBalance };
          rFootW = { x: rFootW.x + (balR.endX - rFootW.x) * footBalance, y: rFootW.y + (balR.endY - rFootW.y) * footBalance };
          lKneeW = { x: lKneeW.x + (balL.x - lKneeW.x) * footBalance, y: lKneeW.y + (balL.y - lKneeW.y) * footBalance };
          lFootW = { x: lFootW.x + (balL.endX - lFootW.x) * footBalance, y: lFootW.y + (balL.endY - lFootW.y) * footBalance };
        }

        springTo(pts.rKnee, rKneeW.x, rKneeW.y, 0.48);
        springTo(pts.rFoot, rFootW.x, rFootW.y, 0.50);
        springTo(pts.lKnee, lKneeW.x, lKneeW.y, 0.48);
        springTo(pts.lFoot, lFootW.x, lFootW.y, 0.50);

        // Arms: takeoff whip -> tight tucked wrap near shins/knees -> poised landing balance
        const whipWeight =
          !isRecoveringEarly && elapsedFlip < 0.11
            ? 1 - smoothStep01(elapsedFlip / 0.11)
            : 0;
        const openWeight =
          bp > 0.68 || isRecoveringEarly ? (1 - tuck) * (1 - whipWeight) : 0;
        const tuckWeight = Math.max(0, 1 - whipWeight - openWeight);
        const rHandTuckX = neck0.x + 8.5;
        const rHandTuckY = neck0.y - 16.5;
        const lHandTuckX = neck0.x + 6.5;
        const lHandTuckY = neck0.y - 17.5;

        const rHandWhipX = neck0.x - 10;
        const rHandWhipY = neck0.y + 14;
        const lHandWhipX = neck0.x - 13;
        const lHandWhipY = neck0.y + 10;

        const rHandOpenX = neck0.x + 9.5;
        const rHandOpenY = neck0.y - 14.5;
        const lHandOpenX = neck0.x - 6.5;
        const lHandOpenY = neck0.y - 15.5;

        const rHandLX =
          rHandTuckX * tuckWeight +
          rHandWhipX * whipWeight +
          rHandOpenX * openWeight;
        const rHandLY =
          rHandTuckY * tuckWeight +
          rHandWhipY * whipWeight +
          rHandOpenY * openWeight;
        const lHandLX =
          lHandTuckX * tuckWeight +
          lHandWhipX * whipWeight +
          lHandOpenX * openWeight;
        const lHandLY =
          lHandTuckY * tuckWeight +
          lHandWhipY * whipWeight +
          lHandOpenY * openWeight;

        const rArmL = computeTwoBoneJoint(neck0.x, neck0.y, rHandLX, rHandLY, 13.5, 13.5, -1, 0.3);
        const lArmL = computeTwoBoneJoint(
          neck0.x,
          neck0.y,
          lHandLX,
          lHandLY,
          13.5,
          13.5,
          lHandLX < neck0.x ? 1 : -1,
          0.3
        );
        const rElbowW = toNeckPivot(rArmL.x, rArmL.y);
        const rHandW = toNeckPivot(rArmL.endX, rArmL.endY);
        const lElbowW = toNeckPivot(lArmL.x, lArmL.y);
        const lHandW = toNeckPivot(lArmL.endX, lArmL.endY);

        springTo(pts.rElbow, rElbowW.x, rElbowW.y, 0.44);
        springTo(pts.rHand, rHandW.x, rHandW.y, 0.46);
        springTo(pts.lElbow, lElbowW.x, lElbowW.y, 0.44);
        springTo(pts.lHand, lHandW.x, lHandW.y, 0.46);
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
        if (stickman.hasWarningBanner) {
          const lArmCarry = computeTwoBoneJoint(neckX, neckY, pts.head.x - 13 + f * 3, pts.head.y - 10, 13.5, 13.5, -1, -0.35);
          const rArmCarry = computeTwoBoneJoint(neckX, neckY, pts.head.x + 13 + f * 3, pts.head.y - 10, 13.5, 13.5, 1, -0.35);
          springTo(pts.lElbow, lArmCarry.x, lArmCarry.y, 0.34);
          springTo(pts.rElbow, rArmCarry.x, rArmCarry.y, 0.34);
          springTo(pts.lHand, lArmCarry.endX, lArmCarry.endY, 0.38);
          springTo(pts.rHand, rArmCarry.endX, rArmCarry.endY, 0.38);
        } else if (stickman.hasLetter || stickman.hasPaintTool) {
          const carryHand = f === 1 ? pts.rHand : pts.lHand;
          const carryElbow = f === 1 ? pts.rElbow : pts.lElbow;
          const carryArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 12, neckY + 9, 13.5, 13.5, -f, 0.45);
          springTo(carryElbow, carryArm.x, carryArm.y, 0.28);
          springTo(carryHand, carryArm.endX, carryArm.endY, 0.32);
        } else if (stickman.hangDropAnimTimer > 0) {
          // Expressive release-from-hang arm raise & relaxed tucked knees while dropping
          const releaseArm = computeTwoBoneJoint(neckX, neckY, neckX + f * 10, neckY - 12, 13.5, 13.5, -f, 0.3);
          const releaseBackArm = computeTwoBoneJoint(neckX, neckY, neckX - f * 10, neckY - 10, 13.5, 13.5, f, 0.3);
          springTo(pts.rElbow, releaseArm.x, releaseArm.y, 0.2);
          springTo(pts.rHand, releaseArm.endX, releaseArm.endY, 0.22);
          springTo(pts.lElbow, releaseBackArm.x, releaseBackArm.y, 0.2);
          springTo(pts.lHand, releaseBackArm.endX, releaseBackArm.endY, 0.22);
        }
      } else if (isMoonwalkPose) {
        // Michael Jackson Moonwalk:
        // - Reach behind back -> draw fedora -> hold front snap-brim on head with subtle head tilt
        // - Smooth alternating flat-foot backward slide + knee-bent tiptoe pivot footwork
        // - Smooth reverse tuck behind back on exit
        const mwP = clamp(
          (stickman.moonwalkTimer ?? 0) /
            Math.max(
              0.01,
              mwPhaseSub === 'draw'
                ? MOONWALK_DRAW_DURATION
                : mwPhaseSub === 'tuck'
                  ? MOONWALK_TUCK_DURATION
                  : 1
            ),
          0,
          1
        );

        let hatProgress = 1;
        let headTiltRatio = 1;
        let hatScale = 1;
        let behindBack = false;
        let armWeight = 1;
        let footAmp = 1;

        if (mwPhaseSub === 'draw') {
          hatProgress = mwP < 0.14 ? 0 : smoothStep01((mwP - 0.14) / 0.68);
          headTiltRatio = smoothStep01((mwP - 0.44) / 0.46);
          hatScale = mwP < 0.10 ? 0 : smoothStep01((mwP - 0.10) / 0.18);
          behindBack = mwP < 0.34;
          armWeight = 1;
          footAmp = mwP < 0.26 ? 0 : smoothStep01((mwP - 0.26) / 0.58);
        } else if (mwPhaseSub === 'tuck') {
          hatProgress = mwP < 0.72 ? 1 - smoothStep01(mwP / 0.72) : 0;
          headTiltRatio = 1 - smoothStep01(mwP / 0.48);
          hatScale = mwP < 0.66 ? 1 : mwP < 0.86 ? 1 - smoothStep01((mwP - 0.66) / 0.20) : 0;
          behindBack = mwP > 0.50;
          armWeight = mwP < 0.74 ? 1 : 1 - smoothStep01((mwP - 0.74) / 0.26);
          footAmp = mwP < 0.45 ? 1 - smoothStep01(mwP / 0.45) : 0;
        }

        const gPhase = stickman.moonwalkGlidePhase ?? 0;
        const halfBeat = Math.floor(gPhase / Math.PI) % 2;
        const beatU = (gPhase % Math.PI) / Math.PI;
        const grooveDip =
          mwPhaseSub === 'active'
            ? Math.sin(beatU * Math.PI) * 0.15
            : 0.12 * footAmp * Math.sin(beatU * Math.PI);

        // Pelvis height calibrated so rear foot at MOONWALK_REAR_X reaches full 36px leg extension flat on the floor
        const mwPelvisHeight =
          (mwPhaseSub === 'active' ? 36.1 : 34.4 + 1.7 * footAmp) - grooveDip;
        const targetMwPelvisY = Math.max(
          standSurfaceY - mwPelvisHeight,
          Math.min(standSurfaceY - 11, SCREEN_MARGIN + pts.head.radius + 10)
        );
        springTo(pts.pelvis, px, targetMwPelvisY, 0.48);

        const mwPx = pts.pelvis.x;
        const mwPy = pts.pelvis.y;
        const mwSpineAngle = vf * (0.055 * headTiltRatio + turnPivot * 0.04);
        const mwHeadTilt =
          vf *
          (0.24 * headTiltRatio +
            (mwPhaseSub === 'active' ? Math.sin(gPhase * 2) * 0.015 : 0));

        const mwChestX = mwPx + Math.sin(mwSpineAngle) * 15;
        const mwChestY = mwPy - Math.cos(mwSpineAngle) * 15;
        const mwNeckX = mwChestX + Math.sin(mwSpineAngle * 1.04) * 13;
        const mwNeckY = mwChestY - Math.cos(mwSpineAngle * 1.04) * 13;
        const mwHeadX = mwNeckX + Math.sin(mwHeadTilt) * 10.5;
        const mwHeadY = mwNeckY - Math.cos(mwHeadTilt) * 10.5;

        springTo(pts.chest, mwChestX, mwChestY, 0.38, 0.45);
        springTo(pts.neck, mwNeckX, mwNeckY, 0.40, 0.45);
        springTo(pts.head, mwHeadX, mwHeadY, 0.42, 0.45);

        // Authentic Moonwalk silhouette (pure stick legs, no extra drawn foot/toe segments):
        // - Sliding leg starts planted flat in front (+8.0) and glides flat across the ground to rear (-17.9),
        //   straightening cleanly into a fully extended, unbent rear leg
        // - Advancing leg lifts slightly, bends at the knee as it travels forward, and plants flat in front for the next glide
        // - C0 continuous endpoints across half-beat swaps so leg transitions are completely seamless
        const mwFloorY = standSurfaceY - 4.5;
        const frontKneeLift = 6.2;

        const liftUpBlend = smoothStep01((beatU - 0.04) / 0.24);
        const plantDownBlend = 1 - smoothStep01((beatU - 0.74) / 0.22);
        const trailLift = 0;
        const leadLift = liftUpBlend * plantDownBlend * footAmp;

        const trailU = Math.min(1, beatU / 0.92);
        const trailProgress = 1 - Math.pow(1 - trailU, 1.35);
        const trailRelX = MOONWALK_FRONT_X + (MOONWALK_REAR_X - MOONWALK_FRONT_X) * trailProgress;
        const trailX = mwPx + vf * trailRelX * footAmp;
        const trailY = mwFloorY;

        const drawForwardT = smoothStep01(Math.min(1, beatU / 0.74));
        const leadRelX = MOONWALK_REAR_X + (MOONWALK_FRONT_X - MOONWALK_REAR_X) * drawForwardT;
        const leadX = mwPx + vf * leadRelX * footAmp;
        const leadY = mwFloorY - frontKneeLift * leadLift;

        const baseSpread = 4.8 * (1 - footAmp);
        const trailSideOffset = halfBeat === 0 ? vf * baseSpread : -vf * baseSpread;
        const leadSideOffset = halfBeat === 0 ? -vf * baseSpread : vf * baseSpread;

        const trailLegIK = computeTwoBoneJoint(
          mwPx,
          mwPy,
          trailX + trailSideOffset,
          trailY,
          18,
          18,
          vfBendDir,
          0
        );
        const leadLegIK = computeTwoBoneJoint(
          mwPx,
          mwPy,
          leadX + leadSideOffset,
          leadY,
          18,
          18,
          vfBendDir,
          0
        );

        // Straighten trailing knee cleanly once the sliding leg reaches full rear extension (no bone compression)
        const rawTrailDx = trailX + trailSideOffset - mwPx;
        const rawTrailDy = trailY - mwPy;
        const rawTrailDist = Math.hypot(rawTrailDx, rawTrailDy) || 0.001;
        const clampedTrailDist = Math.min(rawTrailDist, 35.98);
        const trailEndX =
          rawTrailDist > 35.85
            ? mwPx + (rawTrailDx / rawTrailDist) * clampedTrailDist
            : trailLegIK.endX;
        const trailEndY =
          rawTrailDist > 35.85
            ? mwPy + (rawTrailDy / rawTrailDist) * clampedTrailDist
            : trailLegIK.endY;
        const rearStraightT = smoothStep01((clampedTrailDist - 35.80) / 0.18) * footAmp;
        const trailMidKneeX = (mwPx + trailEndX) * 0.5;
        const trailMidKneeY = (mwPy + trailEndY) * 0.5;
        const trailKneeX = trailLegIK.x + (trailMidKneeX - trailLegIK.x) * rearStraightT;
        const trailKneeY = trailLegIK.y + (trailMidKneeY - trailLegIK.y) * rearStraightT;

        const lKneeTargetX = halfBeat === 0 ? leadLegIK.x : trailKneeX;
        const lKneeTargetY = halfBeat === 0 ? leadLegIK.y : trailKneeY;
        const lFootTargetX = halfBeat === 0 ? leadLegIK.endX : trailEndX;
        const lFootTargetY = halfBeat === 0 ? leadLegIK.endY : trailEndY;

        const rKneeTargetX = halfBeat === 0 ? trailKneeX : leadLegIK.x;
        const rKneeTargetY = halfBeat === 0 ? trailKneeY : leadLegIK.y;
        const rFootTargetX = halfBeat === 0 ? trailEndX : leadLegIK.endX;
        const rFootTargetY = halfBeat === 0 ? trailEndY : leadLegIK.endY;

        stickman.moonwalkLeftHeelLift = halfBeat === 0 ? leadLift : trailLift;
        stickman.moonwalkRightHeelLift = halfBeat === 0 ? trailLift : leadLift;

        const mwKneeCeiling = standSurfaceY - 12.5;
        const kneeSpring = 0.48 + 0.42 * footAmp;
        const kneeVelKeep = 0.25 * (1 - footAmp);
        const footSpring = 0.55 + 0.40 * footAmp;
        const footVelKeep = 0.25 * (1 - footAmp);
        springTo(pts.lKnee, lKneeTargetX, Math.min(lKneeTargetY, mwKneeCeiling), kneeSpring, kneeVelKeep);
        springTo(pts.rKnee, rKneeTargetX, Math.min(rKneeTargetY, mwKneeCeiling), kneeSpring, kneeVelKeep);
        springTo(pts.lFoot, lFootTargetX, lFootTargetY, footSpring, footVelKeep);
        springTo(pts.rFoot, rFootTargetX, rFootTargetY, footSpring, footVelKeep);

        // Larger, properly proportioned MJ fedora seated snugly over the upper portion of the tilted head
        const backPocketX = mwPx - vf * 11.5;
        const backPocketY = mwPy - 2.0;
        const arcCtrlX = mwChestX - vf * 19.5;
        const arcCtrlY = mwNeckY - 1.0;

        const hr = pts.head.radius;
        const hatRestAngle = mwHeadTilt + vf * 0.13;
        const hatSeatOffset = hr * 0.34;
        const hatCrownX = mwHeadX + Math.sin(mwHeadTilt) * hatSeatOffset + vf * 0.8;
        const hatCrownY = mwHeadY - Math.cos(mwHeadTilt) * hatSeatOffset;
        const brimLocalX = vf * 13.8;
        const brimLocalY = 2.8;
        const brimGripX =
          hatCrownX + Math.cos(hatRestAngle) * brimLocalX - Math.sin(hatRestAngle) * brimLocalY;
        const brimGripY =
          hatCrownY + Math.sin(hatRestAngle) * brimLocalX + Math.cos(hatRestAngle) * brimLocalY;

        const uHat = 1 - hatProgress;
        const rawHatX = uHat * uHat * backPocketX + 2 * uHat * hatProgress * arcCtrlX + hatProgress * hatProgress * hatCrownX;
        const rawHatY = uHat * uHat * backPocketY + 2 * uHat * hatProgress * arcCtrlY + hatProgress * hatProgress * hatCrownY;
        const rawHatAngle = (1 - hatProgress) * (-vf * 0.42) + hatProgress * hatRestAngle;

        stickman.moonwalkHatX = clamp(rawHatX, SCREEN_MARGIN + 15, world.width - SCREEN_MARGIN - 15);
        stickman.moonwalkHatY = clamp(rawHatY, SCREEN_MARGIN + 11, world.height - TASKBAR_HEIGHT - 6);
        stickman.moonwalkHatAngle = rawHatAngle;
        stickman.moonwalkHatScale = hatScale;
        stickman.moonwalkHatVisible = hatScale > 0.02;
        stickman.moonwalkHatBehindBack = behindBack;
        stickman.moonwalkHatProgress = hatProgress;
        stickman.moonwalkHeadTilt = mwHeadTilt;

        // Hat hand reaches behind back, lifts fedora onto head, holds front snap-brim, then tucks back cleanly
        const carryHandX =
          uHat * uHat * backPocketX + 2 * uHat * hatProgress * arcCtrlX + hatProgress * hatProgress * brimGripX;
        const carryHandY =
          uHat * uHat * backPocketY + 2 * uHat * hatProgress * arcCtrlY + hatProgress * hatProgress * brimGripY;
        const relaxHandX = mwPx + vf * 4.5;
        const relaxHandY = mwPy - 1.5;
        const hatHandTargetX = carryHandX * armWeight + relaxHandX * (1 - armWeight);
        const hatHandTargetY = carryHandY * armWeight + relaxHandY * (1 - armWeight);

        const elbowForwardBlend = smoothStep01((hatProgress - 0.25) / 0.55) * armWeight;
        const hatArmBendX = vfBendDir * (-1 + 1.65 * elbowForwardBlend);
        const hatArmBendY = -0.35 + 0.80 * elbowForwardBlend;

        const hatArm = computeTwoBoneJoint(
          mwNeckX,
          mwNeckY,
          hatHandTargetX,
          hatHandTargetY,
          13.5,
          13.5,
          hatArmBendX,
          hatArmBendY
        );

        const offArmTargetX =
          stickman.hasSword || stickman.hasBrush || stickman.hasPaintTool || stickman.hasLetter
            ? mwNeckX - vf * 6.5
            : mwNeckX - vf * (8.5 * armWeight + 3.2 * (1 - armWeight));
        const offArmTargetY =
          stickman.hasSword || stickman.hasBrush || stickman.hasPaintTool || stickman.hasLetter
            ? mwNeckY + 17.0
            : mwNeckY + 19.0 + Math.sin(gPhase) * 1.4 * footAmp;
        const offArm = computeTwoBoneJoint(
          mwNeckX,
          mwNeckY,
          offArmTargetX,
          offArmTargetY,
          13.5,
          13.5,
          -vfBendDir,
          0.35
        );

        const hatHandSide = stickman.moonwalkHandSide ?? (mwHeadTilt >= 0 ? 'right' : 'left');
        if (hatHandSide === 'right') {
          springTo(pts.rElbow, hatArm.x, hatArm.y, 0.42);
          springTo(pts.rHand, hatArm.endX, hatArm.endY, 0.48);
          springTo(pts.lElbow, offArm.x, offArm.y, 0.30);
          springTo(pts.lHand, offArm.endX, offArm.endY, 0.32);
        } else {
          springTo(pts.lElbow, hatArm.x, hatArm.y, 0.42);
          springTo(pts.lHand, hatArm.endX, hatArm.endY, 0.48);
          springTo(pts.rElbow, offArm.x, offArm.y, 0.30);
          springTo(pts.rHand, offArm.endX, offArm.endY, 0.32);
        }
      } else if (
        isRunningPose &&
        !(stickman.swordPickupReach && stickman.swordPickupReach.active) &&
        !(stickman.brushPickupReach && stickman.brushPickupReach.active) &&
        !(stickman.paintToolPickupReach && stickman.paintToolPickupReach.active) &&
        !(stickman.letterPickupReach && stickman.letterPickupReach.active) &&
        !(stickman.warningPickupReach && stickman.warningPickupReach.active && !stickman.warningPickupReach.picked)
      ) {
        // Authentic Alan Becker stickman sprint cycle with smooth turnaround transition
        const sPhase = stickman.stridePhase;
        const sinP = Math.sin(sPhase);
        const cosP = Math.cos(sPhase);
        const strideAmp = 12.5 + speedRatio * 8.5;

        const lFootTargetX = px + vf * (sinP * strideAmp);
        const rFootTargetX = px - vf * (sinP * strideAmp);

        // Smooth foot arc: planted foot sweeps along ground, swing foot lifts cleanly without jamming into pelvis
        const lSwingLift = cosP > 0 ? cosP * (7.5 + speedRatio * 4.0) : 0;
        const rSwingLift = cosP < 0 ? -cosP * (7.5 + speedRatio * 4.0) : 0;
        const lTrailCurl = sinP < -0.35 ? (-sinP - 0.35) * 4.2 * speedRatio : 0;
        const rTrailCurl = sinP > 0.35 ? (sinP - 0.35) * 4.2 * speedRatio : 0;

        const lFootTargetY = (stickman.grounded ? standSurfaceY - 4.5 : py + 35.0) - lSwingLift - lTrailCurl;
        const rFootTargetY = (stickman.grounded ? standSurfaceY - 4.5 : py + 35.0) - rSwingLift - rTrailCurl;

        const lLeg = computeTwoBoneJoint(px, py, lFootTargetX, lFootTargetY, 18, 18, vfBendDir, 0);
        const rLeg = computeTwoBoneJoint(px, py, rFootTargetX, rFootTargetY, 18, 18, vfBendDir, 0);

        const runKneeCeiling = standSurfaceY - 12;
        springTo(pts.lKnee, lLeg.x, stickman.grounded ? Math.min(lLeg.y, runKneeCeiling) : lLeg.y, 0.30);
        springTo(pts.rKnee, rLeg.x, stickman.grounded ? Math.min(rLeg.y, runKneeCeiling) : rLeg.y, 0.30);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.32);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.32);

        // Opposite-phase bent running arms pumping smoothly between hip and chest level
        const armAmp = 10.5 + speedRatio * 5.0;
        let rHandX = neckX + vf * (sinP * armAmp + 2.0);
        let lHandX = neckX - vf * (sinP * armAmp - 2.0);
        let rHandY = neckY + 15.0 - sinP * 3.8 * speedRatio;
        let lHandY = neckY + 15.0 + sinP * 3.8 * speedRatio;

        if (stickman.hasWarningBanner) {
          lHandX = pts.head.x - 13 + vf * 3;
          rHandX = pts.head.x + 13 + vf * 3;
          lHandY = pts.head.y - 10;
          rHandY = pts.head.y - 10;
        } else if (stickman.hasLetter || stickman.hasPaintTool) {
          if (vf >= 0) {
            rHandX = neckX + vf * 11;
            rHandY = neckY + 11;
          } else {
            lHandX = neckX + vf * 11;
            lHandY = neckY + 11;
          }
        } else if (stickman.hasSword) {
          if (vf >= 0) {
            rHandX = neckX - 8 * vf;
            rHandY = neckY + 17.5;
          } else {
            lHandX = neckX - 8 * vf;
            lHandY = neckY + 17.5;
          }
        }

        const rArm = computeTwoBoneJoint(neckX, neckY, rHandX, rHandY, 13.5, 13.5, stickman.hasWarningBanner ? 1 : -vfBendDir, stickman.hasWarningBanner ? -0.35 : 0.85);
        const lArm = computeTwoBoneJoint(neckX, neckY, lHandX, lHandY, 13.5, 13.5, stickman.hasWarningBanner ? -1 : -vfBendDir, stickman.hasWarningBanner ? -0.35 : 0.85);

        springTo(pts.rElbow, rArm.x, rArm.y, 0.25);
        springTo(pts.lElbow, lArm.x, lArm.y, 0.25);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.27);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.27);
      } else if (isBackflipLanding) {
        // Crisp knee-bend absorption & follow-through recovery after landing a backflip
        const footY = standSurfaceY - 4.5;
        const spread = 5.4 + backflipLandCurve * 2.4;
        const lLeg = computeTwoBoneJoint(px, py, px - f * spread, footY, 18, 18, f, 0);
        const rLeg = computeTwoBoneJoint(px, py, px + f * spread, footY, 18, 18, f, 0);
        const absorbKneeCeiling = standSurfaceY - 11.5;
        springTo(pts.lKnee, lLeg.x, Math.min(lLeg.y, absorbKneeCeiling), 0.34);
        springTo(pts.rKnee, rLeg.x, Math.min(rLeg.y, absorbKneeCeiling), 0.34);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.36);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.36);

        const lArm = computeTwoBoneJoint(
          neckX,
          neckY,
          neckX - f * (4.5 + backflipLandCurve * 6.5),
          neckY + 18.5 + backflipLandCurve * 3.5,
          13.5,
          13.5,
          -f,
          0.55
        );
        const rArm = computeTwoBoneJoint(
          neckX,
          neckY,
          neckX + f * (5.5 + backflipLandCurve * 7.5),
          neckY + 18.0 + backflipLandCurve * 3.5,
          13.5,
          13.5,
          -f,
          0.55
        );
        springTo(pts.lElbow, lArm.x, lArm.y, 0.28);
        springTo(pts.rElbow, rArm.x, rArm.y, 0.28);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.30);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.30);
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
      } else if (isCrouchHandReach && stickman.grounded && stickman.interactReach) {
        // Keep feet planted cleanly during crouch-and-interact so knees bend naturally without fighting idle stance
        const reachDir = stickman.interactReach.targetX >= px ? 1 : -1;
        const crouchFootY = standSurfaceY - 4.5;
        const lLeg = computeTwoBoneJoint(px, py, px - reachDir * 6.0, crouchFootY, 18, 18, reachDir, 0);
        const rLeg = computeTwoBoneJoint(px, py, px + reachDir * 5.2, crouchFootY, 18, 18, reachDir, 0);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.40);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.40);
        const crouchKneeCeiling = standSurfaceY - 10.5;
        springTo(pts.lKnee, lLeg.x, Math.min(lLeg.y, crouchKneeCeiling), 0.36);
        springTo(pts.rKnee, rLeg.x, Math.min(rLeg.y, crouchKneeCeiling), 0.36);
      } else {
        // Alan Becker casual upright standing stance with smooth weight-shift turnaround
        const preSettleWeight = stickman.grounded ? 1 - idleAdjustBlend : 0;
        const strideSin = Math.sin(stickman.stridePhase) * preSettleWeight;
        const baseFootY = stickman.grounded ? standSurfaceY - 4.5 : py + 35.5;
        const turnFootLift = stickman.grounded ? turnPivot * 2.2 : 0;
        const lFootTargetX = px - vf * 4.8 + vf * strideSin * 3.6;
        const rFootTargetX = px + vf * 5.2 - vf * strideSin * 3.6;
        const lLeg = computeTwoBoneJoint(px, py, lFootTargetX, baseFootY - turnFootLift, 18, 18, vfBendDir, 0);
        const rLeg = computeTwoBoneJoint(px, py, rFootTargetX, baseFootY, 18, 18, vfBendDir, 0);
        springTo(pts.lFoot, lLeg.endX, lLeg.endY, 0.36);
        springTo(pts.rFoot, rLeg.endX, rLeg.endY, 0.36);
        const idleKneeCeiling = standSurfaceY - 14;
        springTo(pts.lKnee, lLeg.x, stickman.grounded ? Math.min(lLeg.y, idleKneeCeiling) : lLeg.y, 0.38);
        springTo(pts.rKnee, rLeg.x, stickman.grounded ? Math.min(rLeg.y, idleKneeCeiling) : rLeg.y, 0.38);

        const idleNeckX = px;
        const idleNeckY = py - 28 + breath * 0.3 + turnPivot * 1.4;
        const lHandTargetX = stickman.hasWarningBanner
          ? pts.head.x - 13 + vf * 3
          : (stickman.hasLetter || stickman.hasPaintTool) && vf < 0
            ? px + vf * 11
            : px - vf * (2.6 + Math.max(0, -strideSin * 1.4));
        const rHandTargetX = stickman.hasWarningBanner
          ? pts.head.x + 13 + vf * 3
          : (stickman.hasLetter || stickman.hasPaintTool) && vf >= 0
            ? px + vf * 11
            : px + vf * (5.2 + Math.max(0, strideSin * 2.2));
        const lHandTargetY = stickman.hasWarningBanner
          ? pts.head.y - 10 + breath * 0.2
          : (stickman.hasLetter || stickman.hasPaintTool) && vf < 0
            ? py - 15 + breath * 0.3
            : py - 1.5 - Math.abs(strideSin) * 1.4 + breath * 0.5;
        const rHandTargetY = stickman.hasWarningBanner
          ? pts.head.y - 10 + breath * 0.2
          : (stickman.hasLetter || stickman.hasPaintTool) && vf >= 0
            ? py - 15 + breath * 0.3
            : py - 1.8 - Math.abs(strideSin) * 1.6 + breath * 0.5;
        const lArm = computeTwoBoneJoint(
          idleNeckX,
          idleNeckY,
          lHandTargetX,
          lHandTargetY,
          13.5,
          13.5,
          stickman.hasWarningBanner ? -1 : -vfBendDir,
          stickman.hasWarningBanner ? -0.35 : 0.1
        );
        const rArm = computeTwoBoneJoint(
          idleNeckX,
          idleNeckY,
          rHandTargetX,
          rHandTargetY,
          13.5,
          13.5,
          stickman.hasWarningBanner ? 1 : -vfBendDir,
          stickman.hasWarningBanner ? -0.35 : 0.1
        );
        springTo(pts.lElbow, lArm.x, lArm.y, 0.32);
        springTo(pts.rElbow, rArm.x, rArm.y, 0.32);
        springTo(pts.lHand, lArm.endX, lArm.endY, 0.34);
        springTo(pts.rHand, rArm.endX, rArm.endY, 0.34);
      }
    }

    // Targeted natural interaction reach (hand bends down to press window buttons, foot steps onto taskbar/scrollbar buttons)
    if (stickman.interactReach && stickman.interactReach.active && stickman.hurtTimer <= 0) {
      const reach = stickman.interactReach;
      const bell = computeInteractReachBell(reach, world, input, stickman.jumpBufferTimer);

      if (reach.limb === 'hand') {
        const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
        const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
        const offHand = reach.side === 'right' ? pts.lHand : pts.rHand;
        const offElbow = reach.side === 'right' ? pts.lElbow : pts.rElbow;
        const reachDir = reach.targetX >= px ? 1 : -1;

        if (!isWallCling) {
          stickman.facing = reachDir;

          if (isCrouchHandReach) {
            // Smooth rigid-bone crouch & forward hinge anchored to standSurfaceY (zero collapse or snap)
            const rawDepth = clamp((reach.targetY - (uprightPelvisY - 8)) / 34, 0.2, 1);
            const targetDepth =
              reach.targetKind === 'warningDismiss' ? Math.max(0.55, rawDepth) : rawDepth;
            if (stickman.grounded) {
              const hipDrop = (4.5 + targetDepth * 7.5) * bell;
              const minCeilingPelvisY = Math.min(standSurfaceY - 11, SCREEN_MARGIN + pts.head.radius + 10);
              const crouchPelvisY = Math.max(standSurfaceY - (40.0 - hipDrop), minCeilingPelvisY);
              springTo(pts.pelvis, px, crouchPelvisY, 0.36);
            }

            const curPx = pts.pelvis.x;
            const curPy = pts.pelvis.y;
            const bendAngle = reachDir * ((0.36 + targetDepth * 0.36) * bell);
            const chestX = curPx + Math.sin(bendAngle) * 15;
            const chestY = curPy - Math.cos(bendAngle) * 15;
            const neckX = chestX + Math.sin(bendAngle * 1.04) * 13;
            const neckY = chestY - Math.cos(bendAngle * 1.04) * 13;
            const headX = neckX + Math.sin(bendAngle * 1.06) * 10.5;
            const headY = neckY - Math.cos(bendAngle * 1.06) * 10.5;

            springTo(pts.chest, chestX, chestY, 0.40);
            springTo(pts.neck, neckX, neckY, 0.42);
            springTo(pts.head, headX, headY, 0.38);

            if (stickman.grounded) {
              const lKneeTarget = computeTwoBoneJoint(curPx, curPy, pts.lFoot.x, pts.lFoot.y, 18, 18, reachDir, 0);
              const rKneeTarget = computeTwoBoneJoint(curPx, curPy, pts.rFoot.x, pts.rFoot.y, 18, 18, reachDir, 0);
              const crouchKneeCeiling = standSurfaceY - 10.5;
              springTo(pts.lKnee, lKneeTarget.x, Math.min(lKneeTarget.y, crouchKneeCeiling), 0.32);
              springTo(pts.rKnee, rKneeTarget.x, Math.min(rKneeTarget.y, crouchKneeCeiling), 0.32);
            }

            const offArmIK = computeTwoBoneJoint(
              neckX,
              neckY,
              neckX - reachDir * (6 + 4 * bell),
              neckY + 14 - 2 * bell,
              13.5,
              13.5,
              reachDir,
              0.25
            );
            springTo(offElbow, offArmIK.x, offArmIK.y, 0.28);
            springTo(offHand, offArmIK.endX, offArmIK.endY, 0.30);
          } else {
            springTo(pts.chest, pts.chest.x + clamp(reach.targetX - px, -12, 12) * 0.16 * bell, pts.chest.y, 0.24);
            springTo(pts.neck, pts.neck.x + clamp(reach.targetX - px, -14, 14) * 0.22 * bell, pts.neck.y, 0.26);
          }
        }

        if (bell > 0.02) {
          const armOriginX = pts.neck.x;
          const armOriginY = pts.neck.y;
          const armIK = computeTwoBoneJoint(
            armOriginX,
            armOriginY,
            reach.targetX,
            reach.targetY,
            13.5,
            13.5,
            -reachDir,
            -0.3
          );
          springTo(elbow, armIK.x, armIK.y, isWallCling ? 0.55 * bell : 0.45 * bell);
          springTo(hand, reach.targetX, reach.targetY, isWallCling ? 0.72 * bell : 0.68 * bell);
        }
      } else {
        const kickDir = reach.targetX >= px ? 1 : -1;
        if (!isWallCling) {
          stickman.facing = kickDir;
        }
        const foot = reach.side === 'right' ? pts.rFoot : pts.lFoot;
        const knee = reach.side === 'right' ? pts.rKnee : pts.lKnee;
        const standFoot = reach.side === 'right' ? pts.lFoot : pts.rFoot;
        const standKnee = reach.side === 'right' ? pts.lKnee : pts.rKnee;
        const isScrollBtn =
          reach.targetKind === 'browserScrollDown' || reach.targetKind === 'browserScrollUp';
        if (bell > 0.02) {
          if (isScrollBtn && stickman.grounded) {
            const supportLeg = computeTwoBoneJoint(
              px,
              py,
              px - kickDir * 5.2,
              standSurfaceY - 4.5,
              18,
              18,
              kickDir,
              0
            );
            springTo(standKnee, supportLeg.x, Math.min(supportLeg.y, standSurfaceY - 12), 0.34);
            springTo(standFoot, supportLeg.endX, supportLeg.endY, 0.38);
          }
          const stepTargetX = foot.x + (reach.targetX - foot.x) * bell;
          const stepTargetY = foot.y + (reach.targetY - foot.y) * bell;
          const legIK = computeTwoBoneJoint(
            px,
            py,
            stepTargetX,
            stepTargetY,
            18,
            18,
            kickDir,
            -0.15
          );
          springTo(knee, legIK.x, legIK.y, isScrollBtn || isWallCling ? 0.55 * bell : 0.45 * bell);
          springTo(foot, reach.targetX, reach.targetY, isScrollBtn || isWallCling ? 0.86 * bell : 0.72 * bell);
        }
      }
    }

    // Natural bend-and-reach / arm-reach animation when picking up the Black Sword (zero horizontal lunge/shove)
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

      if (reach.targetY > uprightPelvisY - 12) {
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
      } else {
        const leanAngle = reachDir * (0.20 * bell);
        const curPx = pts.pelvis.x;
        const curPy = pts.pelvis.y;
        const chestX = curPx + Math.sin(leanAngle) * 15;
        const chestY = curPy - Math.cos(leanAngle) * 15;
        const neckX = chestX + Math.sin(leanAngle * 1.05) * 13;
        const neckY = chestY - Math.cos(leanAngle * 1.05) * 13;
        const headX = neckX + Math.sin(leanAngle * 1.06) * 10.5;
        const headY = neckY - Math.cos(leanAngle * 1.06) * 10.5;
        springTo(pts.chest, chestX, chestY, 0.3);
        springTo(pts.neck, neckX, neckY, 0.32);
        springTo(pts.head, headX, headY, 0.28);
      }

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

    // Reach & pull/strain grab animation when taking the secret Paintbrush next to NEW
    if (stickman.brushPickupReach && stickman.brushPickupReach.active && stickman.hurtTimer <= 0) {
      const reach = stickman.brushPickupReach;
      const p = clamp(reach.elapsed / reach.duration, 0, 1);
      const bell = Math.sin(p * Math.PI);
      const tugEnv = p >= 0.18 && p <= 0.56 ? Math.sin(((p - 0.18) / 0.38) * Math.PI) : 0;
      const tremor = tugEnv > 0.05 ? Math.sin(reach.elapsed * 54) * 1.1 * tugEnv : 0;
      const reachDir = reach.targetX >= px ? 1 : -1;
      stickman.facing = reachDir;

      const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
      const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
      const offHand = reach.side === 'right' ? pts.lHand : pts.rHand;
      const offElbow = reach.side === 'right' ? pts.lElbow : pts.rElbow;

      if (reach.targetY > py - 12) {
        const bendAngle = reachDir * (0.62 * bell) - reachDir * (0.28 * tugEnv);
        const hipDrop = 6.0 * bell + 2.5 * tugEnv;
        springTo(pts.pelvis, px - reachDir * (2.5 * tugEnv), py + hipDrop * 0.35, 0.28);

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
      } else {
        // Pull-back strain posture when yanking the brush free from NEXT TO NEW
        const leanAngle = reachDir * (0.24 * bell) - reachDir * (0.34 * tugEnv + 0.04 * tremor);
        springTo(pts.pelvis, px - reachDir * (3.2 * tugEnv), py + 2.0 * tugEnv, 0.26);
        const curPx = pts.pelvis.x;
        const curPy = pts.pelvis.y;
        const chestX = curPx + Math.sin(leanAngle) * 15;
        const chestY = curPy - Math.cos(leanAngle) * 15;
        const neckX = chestX + Math.sin(leanAngle * 1.05) * 13;
        const neckY = chestY - Math.cos(leanAngle * 1.05) * 13;
        const headX = neckX + Math.sin(leanAngle * 1.06) * 10.5;
        const headY = neckY - Math.cos(leanAngle * 1.06) * 10.5;
        springTo(pts.chest, chestX, chestY, 0.32);
        springTo(pts.neck, neckX, neckY, 0.34);
        springTo(pts.head, headX, headY, 0.3);
      }

      const armIK = computeTwoBoneJoint(
        pts.neck.x,
        pts.neck.y,
        reach.targetX + tremor,
        reach.targetY + tremor * 0.5,
        13.5,
        13.5,
        -reachDir,
        -0.25
      );
      springTo(elbow, armIK.x, armIK.y, 0.48 * bell);
      springTo(hand, armIK.endX, armIK.endY, 0.68 * bell);

      const offArmIK = computeTwoBoneJoint(
        pts.neck.x,
        pts.neck.y,
        pts.neck.x - reachDir * (9 + 3 * tugEnv),
        pts.neck.y + 10,
        13.5,
        13.5,
        reachDir,
        0.25
      );
      springTo(offElbow, offArmIK.x, offArmIK.y, 0.28 * bell);
      springTo(offHand, offArmIK.endX, offArmIK.endY, 0.28 * bell);
    }

    // Reach-and-grab animation when picking up a Notepad letter (from Notepad or desktop/air)
    if (stickman.letterPickupReach && stickman.letterPickupReach.active && stickman.hurtTimer <= 0) {
      const reach = stickman.letterPickupReach;
      const p = clamp(reach.elapsed / reach.duration, 0, 1);
      const bell = Math.sin(p * Math.PI);
      const reachDir = reach.targetX >= px ? 1 : -1;
      stickman.facing = reachDir;

      const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
      const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
      const offHand = reach.side === 'right' ? pts.lHand : pts.rHand;
      const offElbow = reach.side === 'right' ? pts.lElbow : pts.rElbow;

      if (reach.targetY > uprightPelvisY - 12) {
        const bendAngle = reachDir * (0.58 * bell);
        const hipDrop = 5.5 * bell;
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
      } else {
        const leanAngle = reachDir * (0.18 * bell);
        const curPx = pts.pelvis.x;
        const curPy = pts.pelvis.y;
        const chestX = curPx + Math.sin(leanAngle) * 15;
        const chestY = curPy - Math.cos(leanAngle) * 15;
        const neckX = chestX + Math.sin(leanAngle * 1.05) * 13;
        const neckY = chestY - Math.cos(leanAngle * 1.05) * 13;
        const headX = neckX + Math.sin(leanAngle * 1.06) * 10.5;
        const headY = neckY - Math.cos(leanAngle * 1.06) * 10.5;
        springTo(pts.chest, chestX, chestY, 0.3);
        springTo(pts.neck, neckX, neckY, 0.32);
        springTo(pts.head, headX, headY, 0.28);
      }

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
      springTo(elbow, armIK.x, armIK.y, 0.48 * bell);
      springTo(hand, armIK.endX, armIK.endY, 0.68 * bell);

      const offArmIK = computeTwoBoneJoint(
        pts.neck.x,
        pts.neck.y,
        pts.neck.x - reachDir * 10,
        pts.neck.y + 10,
        13.5,
        13.5,
        reachDir,
        0.25
      );
      springTo(offElbow, offArmIK.x, offArmIK.y, 0.26 * bell);
      springTo(offHand, offArmIK.endX, offArmIK.endY, 0.26 * bell);
    }

    // Active Paint tool use pose (Eyedropper forward spray aim / Eraser scrub sweep)
    if (
      stickman.hasPaintTool &&
      (stickman.paintToolUseTimer ?? 0) > 0 &&
      !stickman.paintToolThrowAiming &&
      !stickman.paintToolPickupReach?.active &&
      stickman.hurtTimer <= 0 &&
      !stickman.cursorGrabbed &&
      !isWallCling
    ) {
      const hand = f === 1 ? pts.rHand : pts.lHand;
      const elbow = f === 1 ? pts.rElbow : pts.lElbow;
      const isEraser = stickman.carriedPaintToolId === 'eraser';
      const useP = clamp(1 - (stickman.paintToolUseTimer ?? 0) / 0.24, 0, 1);
      const scrubX = isEraser ? Math.sin(useP * Math.PI * 3.0) * 7.5 : 0;
      const scrubY = isEraser ? Math.cos(useP * Math.PI * 3.0) * 4.0 : 0;
      const vertAimOffset = input.down ? 13 : input.up ? -13 : 0;
      const aimX = pts.neck.x + f * 22 + scrubX;
      const aimY = pts.neck.y + 4 + vertAimOffset + scrubY;
      const toolArmIK = computeTwoBoneJoint(
        pts.neck.x,
        pts.neck.y,
        aimX,
        aimY,
        13.5,
        13.5,
        -f,
        isEraser ? 0.25 : 0.12
      );
      springTo(elbow, toolArmIK.x, toolArmIK.y, 0.55);
      springTo(hand, toolArmIK.endX, toolArmIK.endY, 0.72);
    }

    // Reach-and-grab animation when picking up a Paint Studio tool (from dock or world)
    if (stickman.paintToolPickupReach && stickman.paintToolPickupReach.active && stickman.hurtTimer <= 0) {
      const reach = stickman.paintToolPickupReach;
      const p = clamp(reach.elapsed / reach.duration, 0, 1);
      const bell = Math.sin(p * Math.PI);
      const reachDir = reach.targetX >= px ? 1 : -1;
      stickman.facing = reachDir;

      const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
      const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
      const offHand = reach.side === 'right' ? pts.lHand : pts.rHand;
      const offElbow = reach.side === 'right' ? pts.lElbow : pts.rElbow;

      if (reach.targetY > uprightPelvisY - 12) {
        const bendAngle = reachDir * (0.58 * bell);
        const hipDrop = 5.5 * bell;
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
      } else {
        const leanAngle = reachDir * (0.18 * bell);
        const curPx = pts.pelvis.x;
        const curPy = pts.pelvis.y;
        const chestX = curPx + Math.sin(leanAngle) * 15;
        const chestY = curPy - Math.cos(leanAngle) * 15;
        const neckX = chestX + Math.sin(leanAngle * 1.05) * 13;
        const neckY = chestY - Math.cos(leanAngle * 1.05) * 13;
        const headX = neckX + Math.sin(leanAngle * 1.06) * 10.5;
        const headY = neckY - Math.cos(leanAngle * 1.06) * 10.5;
        springTo(pts.chest, chestX, chestY, 0.3);
        springTo(pts.neck, neckX, neckY, 0.32);
        springTo(pts.head, headX, headY, 0.28);
      }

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
      springTo(elbow, armIK.x, armIK.y, 0.48 * bell);
      springTo(hand, armIK.endX, armIK.endY, 0.68 * bell);

      const offArmIK = computeTwoBoneJoint(
        pts.neck.x,
        pts.neck.y,
        pts.neck.x - reachDir * 10,
        pts.neck.y + 10,
        13.5,
        13.5,
        reachDir,
        0.25
      );
      springTo(offElbow, offArmIK.x, offArmIK.y, 0.26 * bell);
      springTo(offHand, offArmIK.endX, offArmIK.endY, 0.26 * bell);
    }

    // Warning Box & Triangle pickup animations:
    // - Triangle pickup (world/wall/dock): smooth hand-reach grab -> lift overhead
    // - Dock banner extraction: stationary pull/lean-back strain -> edge-to-hand lift
    // - World grounded banner pickup: crouch down -> grab -> stand back up holding box
    if (stickman.warningPickupReach && stickman.warningPickupReach.active && stickman.hurtTimer <= 0) {
      const reach = stickman.warningPickupReach;
      const p = clamp(reach.elapsed / reach.duration, 0, 1);
      const dxTarget = reach.targetX - px;
      const hasHorizGap = Math.abs(dxTarget) > 4;
      const reachDir = hasHorizGap ? (dxTarget >= 0 ? 1 : -1) : f;
      if (moveDir === 0 && hasHorizGap) {
        stickman.facing = reachDir;
      }

      if (reach.part === 'triangle') {
        const grabRatio = 0.45;
        if (!reach.picked && p < grabRatio) {
          const bell = Math.sin(clamp(p / grabRatio, 0, 1) * Math.PI * 0.65);
          const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
          const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
          const offHand = reach.side === 'right' ? pts.lHand : pts.rHand;
          const offElbow = reach.side === 'right' ? pts.lElbow : pts.rElbow;

          const lowTarget = reach.targetY > uprightPelvisY - 12;
          const bendAngle = reachDir * ((lowTarget ? 0.44 : 0.16) * bell);
          if (lowTarget && stickman.grounded) {
            const minCeilingPelvisY = Math.min(standSurfaceY - 11, SCREEN_MARGIN + pts.head.radius + 10);
            const desiredPelvisY = Math.max(standSurfaceY - (40.0 - 6.0 * bell), minCeilingPelvisY);
            springTo(pts.pelvis, px, desiredPelvisY, 0.30);
          }

          const curPx = pts.pelvis.x;
          const curPy = pts.pelvis.y;
          const chestX = curPx + Math.sin(bendAngle) * 15;
          const chestY = curPy - Math.cos(bendAngle) * 15;
          const neckX = chestX + Math.sin(bendAngle * 1.05) * 13;
          const neckY = chestY - Math.cos(bendAngle * 1.05) * 13;
          const headX = neckX + Math.sin(bendAngle * 1.06) * 10.5;
          const headY = neckY - Math.cos(bendAngle * 1.06) * 10.5;
          springTo(pts.chest, chestX, chestY, 0.34);
          springTo(pts.neck, neckX, neckY, 0.36);
          springTo(pts.head, headX, headY, 0.32);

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
          springTo(elbow, armIK.x, armIK.y, 0.56 * bell);
          springTo(hand, armIK.endX, armIK.endY, 0.80 * bell);

          const offArmIK = computeTwoBoneJoint(
            pts.neck.x,
            pts.neck.y,
            pts.neck.x - reachDir * 8,
            pts.neck.y + 12,
            13.5,
            13.5,
            reachDir,
            0.25
          );
          springTo(offElbow, offArmIK.x, offArmIK.y, 0.28);
          springTo(offHand, offArmIK.endX, offArmIK.endY, 0.28);
        } else if (moveDir === 0) {
          const liftT = clamp((p - grabRatio) / (1 - grabRatio), 0, 1);
          const recover = reachDir * (0.20 * (1 - liftT));
          const curPx = pts.pelvis.x;
          const curPy = pts.pelvis.y;
          const chestX = curPx + Math.sin(recover) * 15;
          const chestY = curPy - Math.cos(recover) * 15;
          const neckX = chestX + Math.sin(recover * 1.05) * 13;
          const neckY = chestY - Math.cos(recover * 1.05) * 13;
          const headX = neckX + Math.sin(recover * 1.06) * 10.5;
          const headY = neckY - Math.cos(recover * 1.06) * 10.5;
          springTo(pts.chest, chestX, chestY, 0.34);
          springTo(pts.neck, neckX, neckY, 0.36);
          springTo(pts.head, headX, headY, 0.34);
        }
      } else if (reach.source === 'world') {
        const grabRatio = WARNING_WORLD_PICKUP_GRAB_RATIO;
        const minCeilingPelvisY = Math.min(standSurfaceY - 11, SCREEN_MARGIN + pts.head.radius + 10);
        const footGroundY = stickman.grounded ? standSurfaceY - 4.5 : py + 35.0;
        const crouchKneeCeiling = standSurfaceY - 10.5;

        if (!reach.picked && p < grabRatio) {
          const rawDown = clamp(p / grabRatio, 0, 1);
          const crouchAmt = rawDown * rawDown * (3 - 2 * rawDown);
          const hipDrop = 13.5 * crouchAmt;
          const desiredPelvisY = Math.max(standSurfaceY - (40.0 - hipDrop), minCeilingPelvisY);
          if (stickman.grounded) {
            springTo(pts.pelvis, px, desiredPelvisY, 0.42);
          }

          const curPx = pts.pelvis.x;
          const curPy = pts.pelvis.y;
          const bendAngle = reachDir * (0.52 * crouchAmt);
          const chestX = curPx + Math.sin(bendAngle) * 15;
          const chestY = curPy - Math.cos(bendAngle) * 15;
          const neckX = chestX + Math.sin(bendAngle * 1.05) * 13;
          const neckY = chestY - Math.cos(bendAngle * 1.05) * 13;
          const headX = neckX + Math.sin(bendAngle * 1.08) * 10.5;
          const headY = neckY - Math.cos(bendAngle * 1.08) * 10.5;

          springTo(pts.chest, chestX, chestY, 0.40);
          springTo(pts.neck, neckX, neckY, 0.42);
          springTo(pts.head, headX, headY, 0.38);

          const lFootX = curPx - reachDir * 5.6;
          const rFootX = curPx + reachDir * 5.2;
          const lKneeTarget = computeTwoBoneJoint(curPx, curPy, lFootX, footGroundY, 18, 18, reachDir, 0);
          const rKneeTarget = computeTwoBoneJoint(curPx, curPy, rFootX, footGroundY, 18, 18, reachDir, 0);
          springTo(pts.lFoot, lKneeTarget.endX, lKneeTarget.endY, 0.40);
          springTo(pts.rFoot, rKneeTarget.endX, rKneeTarget.endY, 0.40);
          springTo(pts.lKnee, lKneeTarget.x, Math.min(lKneeTarget.y, crouchKneeCeiling), 0.36);
          springTo(pts.rKnee, rKneeTarget.x, Math.min(rKneeTarget.y, crouchKneeCeiling), 0.36);

          const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
          const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
          const offHand = reach.side === 'right' ? pts.lHand : pts.rHand;
          const offElbow = reach.side === 'right' ? pts.lElbow : pts.rElbow;
          const gripSpread = 8;
          const primaryTargetX = reach.targetX + reachDir * gripSpread;
          const offTargetX = reach.targetX - reachDir * gripSpread;

          const armIK = computeTwoBoneJoint(
            pts.neck.x,
            pts.neck.y,
            primaryTargetX,
            reach.targetY,
            13.5,
            13.5,
            -reachDir,
            -0.25
          );
          const offArmIK = computeTwoBoneJoint(
            pts.neck.x,
            pts.neck.y,
            offTargetX,
            reach.targetY,
            13.5,
            13.5,
            reachDir,
            0.25
          );
          springTo(elbow, armIK.x, armIK.y, 0.54 * crouchAmt);
          springTo(hand, armIK.endX, armIK.endY, 0.78 * crouchAmt);
          springTo(offElbow, offArmIK.x, offArmIK.y, 0.50 * crouchAmt);
          springTo(offHand, offArmIK.endX, offArmIK.endY, 0.72 * crouchAmt);
        } else {
          const liftT = clamp((p - grabRatio) / (1 - grabRatio), 0, 1);
          const smoothLift = liftT * liftT * (3 - 2 * liftT);
          const standAmt = 1 - smoothLift;
          const hipDrop = 13.5 * standAmt;
          if (stickman.grounded) {
            const desiredPelvisY = Math.max(standSurfaceY - (40.0 - hipDrop), minCeilingPelvisY);
            springTo(pts.pelvis, px, desiredPelvisY, 0.38);
          }

          if (moveDir === 0) {
            const curPx = pts.pelvis.x;
            const curPy = pts.pelvis.y;
            const bendAngle = reachDir * (0.52 * standAmt);
            const chestX = curPx + Math.sin(bendAngle) * 15;
            const chestY = curPy - Math.cos(bendAngle) * 15;
            const neckX = chestX + Math.sin(bendAngle * 1.05) * 13;
            const neckY = chestY - Math.cos(bendAngle * 1.05) * 13;
            const headX = neckX + Math.sin(bendAngle * 1.08) * 10.5;
            const headY = neckY - Math.cos(bendAngle * 1.08) * 10.5;
            springTo(pts.chest, chestX, chestY, 0.38);
            springTo(pts.neck, neckX, neckY, 0.40);
            springTo(pts.head, headX, headY, 0.36);

            if (stickman.grounded) {
              const lFootX = curPx - reachDir * 5.2;
              const rFootX = curPx + reachDir * 5.4;
              const lKneeTarget = computeTwoBoneJoint(curPx, curPy, lFootX, footGroundY, 18, 18, reachDir, 0);
              const rKneeTarget = computeTwoBoneJoint(curPx, curPy, rFootX, footGroundY, 18, 18, reachDir, 0);
              springTo(pts.lFoot, lKneeTarget.endX, lKneeTarget.endY, 0.38);
              springTo(pts.rFoot, rKneeTarget.endX, rKneeTarget.endY, 0.38);
              springTo(pts.lKnee, lKneeTarget.x, Math.min(lKneeTarget.y, crouchKneeCeiling), 0.34);
              springTo(pts.rKnee, rKneeTarget.x, Math.min(rKneeTarget.y, crouchKneeCeiling), 0.34);
            }
          }
        }
      } else {
        const liftStart = WARNING_LIFT_START_RATIO;

        if (!reach.picked && p < liftStart) {
          const pullBuild = clamp(p / liftStart, 0, 1);
          const leanPhase = Math.sin(pullBuild * Math.PI * 0.85);
          const tremor = Math.sin(reach.elapsed * 54) * 1.4 * leanPhase;

          const hand = reach.side === 'right' ? pts.rHand : pts.lHand;
          const elbow = reach.side === 'right' ? pts.rElbow : pts.lElbow;
          const offHand = reach.side === 'right' ? pts.lHand : pts.rHand;
          const offElbow = reach.side === 'right' ? pts.lElbow : pts.rElbow;

          // Keep feet and pelvis planted in place while extending arms and tilting upper body back cleanly
          const bendAngle = -reachDir * (0.42 * leanPhase + 0.03 * tremor);
          const hipDrop = 3.8 * leanPhase;
          springTo(pts.pelvis, px, py + hipDrop * 0.38, 0.32);

          const curPx = pts.pelvis.x;
          const curPy = pts.pelvis.y;
          const chestX = curPx + Math.sin(bendAngle) * 15;
          const chestY = curPy - Math.cos(bendAngle) * 15;
          const neckX = chestX + Math.sin(bendAngle * 1.05) * 13;
          const neckY = chestY - Math.cos(bendAngle * 1.05) * 13;
          const headX = neckX + Math.sin(bendAngle * 1.08) * 10.5;
          const headY = neckY - Math.cos(bendAngle * 1.08) * 10.5;

          springTo(pts.chest, chestX, chestY, 0.36);
          springTo(pts.neck, neckX, neckY, 0.38);
          springTo(pts.head, headX, headY, 0.34);

          const footGroundY = stickman.grounded ? standSurfaceY - 4.5 : curPy + 35.0;
          const lFootX = curPx - reachDir * 5.2;
          const rFootX = curPx + reachDir * 5.5;
          const lKneeTarget = computeTwoBoneJoint(curPx, curPy, lFootX, footGroundY, 18, 18, reachDir, 0);
          const rKneeTarget = computeTwoBoneJoint(curPx, curPy, rFootX, footGroundY, 18, 18, reachDir, 0);
          springTo(pts.lFoot, lKneeTarget.endX, lKneeTarget.endY, 0.36);
          springTo(pts.rFoot, rKneeTarget.endX, rKneeTarget.endY, 0.36);
          springTo(pts.lKnee, lKneeTarget.x, lKneeTarget.y, 0.32);
          springTo(pts.rKnee, rKneeTarget.x, rKneeTarget.y, 0.32);

          const gripSpread = 8;
          const primaryTargetX = reach.targetX + reachDir * gripSpread + tremor;
          const offTargetX = reach.targetX - reachDir * gripSpread + tremor * 0.8;
          const armIK = computeTwoBoneJoint(
            pts.neck.x,
            pts.neck.y,
            primaryTargetX,
            reach.targetY + tremor * 0.5,
            13.5,
            13.5,
            -reachDir,
            -0.25
          );
          const offArmIK = computeTwoBoneJoint(
            pts.neck.x,
            pts.neck.y,
            offTargetX,
            reach.targetY + tremor * 0.5,
            13.5,
            13.5,
            reachDir,
            0.25
          );
          springTo(elbow, armIK.x, armIK.y, 0.56);
          springTo(hand, armIK.endX, armIK.endY, 0.78);
          springTo(offElbow, offArmIK.x, offArmIK.y, 0.52);
          springTo(offHand, offArmIK.endX, offArmIK.endY, 0.72);
        } else {
          // Smooth lift & edge-to-hand adjust phase: straighten torso as box is hoisted and settled onto carry pose
          const liftT = clamp((p - liftStart) / (1 - liftStart), 0, 1);
          const recoverAngle = -reachDir * 0.22 * (1 - liftT);
          const curPx = pts.pelvis.x;
          const curPy = pts.pelvis.y;
          const chestX = curPx + Math.sin(recoverAngle) * 15;
          const chestY = curPy - Math.cos(recoverAngle) * 15;
          const neckX = chestX + Math.sin(recoverAngle * 1.05) * 13;
          const neckY = chestY - Math.cos(recoverAngle * 1.05) * 13;
          const headX = neckX + Math.sin(recoverAngle * 1.08) * 10.5;
          const headY = neckY - Math.cos(recoverAngle * 1.08) * 10.5;
          if (moveDir === 0) {
            springTo(pts.chest, chestX, chestY, 0.34);
            springTo(pts.neck, neckX, neckY, 0.36);
            springTo(pts.head, headX, headY, 0.34);
          }
        }
      }
    }

    const idlePreSolveX = pts.pelvis.x;
    const preSolvePelvisVx = (pts.pelvis.x - pts.pelvis.prevX) / subDt;

    // 5. Alternating Constraint & Solid Collision Loop
    const allowLimbUncross =
      isIdleGrounded &&
      !inMoonwalk &&
      stickman.attackTimer <= 0 &&
      stickman.swordSwingTimer <= 0 &&
      stickman.swordThrowAnimTimer <= 0 &&
      !(stickman.warningThrowAnimTimer && stickman.warningThrowAnimTimer > 0) &&
      !(stickman.paintToolThrowAnimTimer && stickman.paintToolThrowAnimTimer > 0) &&
      !(stickman.letterThrowAnimTimer && stickman.letterThrowAnimTimer > 0) &&
      !(stickman.paintToolUseTimer && stickman.paintToolUseTimer > 0) &&
      !stickman.swordThrowAiming &&
      !stickman.warningThrowAiming &&
      !stickman.brushThrowAiming &&
      !stickman.paintToolThrowAiming &&
      !stickman.letterThrowAiming &&
      !stickman.interactReach?.active &&
      !stickman.swordPickupReach?.active &&
      !stickman.brushPickupReach?.active &&
      !stickman.paintToolPickupReach?.active &&
      !stickman.letterPickupReach?.active &&
      !(stickman.warningPickupReach?.active && !stickman.warningPickupReach.picked) &&
      !stickman.cursorGrabbed;
    const floorFriction = isIdleGrounded ? 0.04 : wasGrounded ? 0.996 : 0.78;
    const shortcutSurfaces = getBrowserShortcutSurfaces(world);
    const externalTrapBoxes = (world.paintTrapBoxes ?? []).filter(
      (b) => b.active && !b.isDrawing && b.targetStickmanId !== stickman.id
    );
    const otherActiveTrapBox = otherStickman
      ? (world.paintTrapBoxes ?? []).find(
          (b) => b.active && !b.isDrawing && b.targetStickmanId === otherStickman.id
        ) ?? null
      : null;
    const separatedByClosedTrapBox = Boolean(
      otherStickman &&
        ((activeTrapBox &&
          !hasPassableTrapWallGap(activeTrapBox.walls.left) &&
          !hasPassableTrapWallGap(activeTrapBox.walls.right) &&
          !hasPassableTrapWallGap(activeTrapBox.walls.top) &&
          !hasPassableTrapWallGap(activeTrapBox.walls.bottom)) ||
          (otherActiveTrapBox &&
            !hasPassableTrapWallGap(otherActiveTrapBox.walls.left) &&
            !hasPassableTrapWallGap(otherActiveTrapBox.walls.right) &&
            !hasPassableTrapWallGap(otherActiveTrapBox.walls.top) &&
            !hasPassableTrapWallGap(otherActiveTrapBox.walls.bottom)))
    );

    for (let iter = 0; iter < CONSTRAINT_ITERS; iter++) {
      solveConstraints(stickman, iter % 2 === 1, allowLimbUncross);
      if (otherStickman && !separatedByClosedTrapBox) {
        resolveStickmanVsStickman(stickman, otherStickman);
      }
      const iterCol = solveStickmanCollisions(
        stickman,
        world.width,
        world.height,
        solidRects,
        floorFriction,
        { moveDir, shortcutSurfaces, externalTrapBoxes }
      );
      if (iterCol.grounded) {
        lastCollision.grounded = true;
        if (iterCol.groundSurfaceY <= lastCollision.groundSurfaceY) {
          lastCollision.groundSurfaceY = iterCol.groundSurfaceY;
          lastCollision.standingWindowId = iterCol.standingWindowId;
          lastCollision.standingSurfaceKind = iterCol.standingSurfaceKind;
          lastCollision.standingSurfaceKey = iterCol.standingSurfaceKey;
          lastCollision.standingSurfaceY = iterCol.standingSurfaceY;
        }
      }
      if (iterCol.standingOnWindow) {
        lastCollision.standingOnWindow = true;
        if (iterCol.standingWindowId && !lastCollision.standingWindowId) {
          lastCollision.standingWindowId = iterCol.standingWindowId;
          lastCollision.standingSurfaceKind = iterCol.standingSurfaceKind;
          lastCollision.standingSurfaceKey = iterCol.standingSurfaceKey;
          lastCollision.standingSurfaceY = iterCol.standingSurfaceY;
        }
      }
      if (iterCol.hitRisingBottom) lastCollision.hitRisingBottom = true;
      if (iterCol.hitCeiling) lastCollision.hitCeiling = true;
      if (iterCol.touchingLeftWall) {
        lastCollision.touchingLeftWall = true;
        lastCollision.leftWallX = iterCol.leftWallX;
        if (iterCol.leftWallTopY > 0) {
          lastCollision.leftWallTopY = iterCol.leftWallTopY;
        }
        if (iterCol.leftWallIsBox) {
          lastCollision.leftWallIsBox = true;
        }
        if (iterCol.hitLeftAppId) {
          lastCollision.hitLeftAppId = iterCol.hitLeftAppId;
          lastCollision.hitLeftEdgeX = iterCol.hitLeftEdgeX;
          lastCollision.leftWallTopY = iterCol.leftWallTopY;
        }
      }
      if (iterCol.touchingRightWall) {
        lastCollision.touchingRightWall = true;
        lastCollision.rightWallX = iterCol.rightWallX;
        if (iterCol.rightWallTopY > 0) {
          lastCollision.rightWallTopY = iterCol.rightWallTopY;
        }
        if (iterCol.rightWallIsBox) {
          lastCollision.rightWallIsBox = true;
        }
        if (iterCol.hitRightAppId) {
          lastCollision.hitRightAppId = iterCol.hitRightAppId;
          lastCollision.hitRightEdgeX = iterCol.hitRightEdgeX;
          lastCollision.rightWallTopY = iterCol.rightWallTopY;
        }
      }

      if (activeCage) {
        const cageMinX = activeCage.rect.x + 8;
        const cageMaxX = Math.max(cageMinX + 4, activeCage.rect.x + activeCage.rect.width - 8);
        const cageMinY = activeCage.rect.y + 8;
        const cageFloorY = Math.min(
          world.height - TASKBAR_HEIGHT,
          activeCage.rect.y + activeCage.rect.height
        );
        const cageMaxY = Math.max(cageMinY + 4, cageFloorY - 4.5);
        for (const k of allPointKeys) {
          const pt = pts[k];
          if (pt.x < cageMinX) {
            pt.x = cageMinX;
            if (pt.prevX < cageMinX) pt.prevX = cageMinX;
          } else if (pt.x > cageMaxX) {
            pt.x = cageMaxX;
            if (pt.prevX > cageMaxX) pt.prevX = cageMaxX;
          }
          if (pt.y < cageMinY) {
            pt.y = cageMinY;
            if (pt.prevY < cageMinY) pt.prevY = cageMinY;
          } else if (pt.y > cageMaxY) {
            pt.y = cageMaxY;
            if (pt.prevY > cageMaxY) pt.prevY = cageMaxY;
          }
        }
        if (pts.lFoot.y >= cageMaxY - 1.5 || pts.rFoot.y >= cageMaxY - 1.5) {
          lastCollision.grounded = true;
          lastCollision.groundSurfaceY = Math.min(lastCollision.groundSurfaceY, cageFloorY);
        }
      }

      if (activeTrapBox && activeTrapBox.active && !activeTrapBox.isDrawing) {
        const tr = activeTrapBox.rect;
        const tw = activeTrapBox.walls;
        const wallMargin = Math.max(5.5, activeTrapBox.wallThickness * 0.45 + 3.5);
        const boxMinX = tr.x + wallMargin;
        const boxMaxX = Math.max(boxMinX + 4, tr.x + tr.width - wallMargin);
        const boxMinY = tr.y + wallMargin;
        const boxFloorY = Math.min(world.height - TASKBAR_HEIGHT, tr.y + tr.height);
        const boxMaxY = Math.max(boxMinY + 4, boxFloorY - wallMargin);
        const leftOpen = hasPassableTrapWallGap(tw.left);
        const rightOpen = hasPassableTrapWallGap(tw.right);
        const topOpen = hasPassableTrapWallGap(tw.top);
        const bottomOpen = hasPassableTrapWallGap(tw.bottom);
        const allIntact = !leftOpen && !rightOpen && !topOpen && !bottomOpen;
        const px = pts.pelvis.x;
        const py = pts.pelvis.y;
        if (
          (leftOpen && px < tr.x - 8) ||
          (rightOpen && px > tr.x + tr.width + 8) ||
          (topOpen && py < tr.y - 10) ||
          (bottomOpen && py > tr.y + tr.height + 12) ||
          (!tw.left.intact && !tw.right.intact && !tw.top.intact && !tw.bottom.intact)
        ) {
          activeTrapBox.active = false;
          restorePaintThicknessIfNoActiveReinforcedBox(world, 6);
        } else {
          for (const k of allPointKeys) {
            const pt = pts[k];
            const insideVert = allIntact || (pt.y >= tr.y - 4 && pt.y <= tr.y + tr.height + 4);
            const insideHoriz = allIntact || (pt.x >= tr.x - 4 && pt.x <= tr.x + tr.width + 4);
            if (
              tw.left.intact &&
              insideVert &&
              pt.x < boxMinX &&
              !isPointInTrapWallGap(pt.y, tr.y, tr.height, tw.left)
            ) {
              pt.x = boxMinX;
              if (pt.prevX < boxMinX) pt.prevX = boxMinX;
            } else if (
              tw.right.intact &&
              insideVert &&
              pt.x > boxMaxX &&
              !isPointInTrapWallGap(pt.y, tr.y, tr.height, tw.right)
            ) {
              pt.x = boxMaxX;
              if (pt.prevX > boxMaxX) pt.prevX = boxMaxX;
            }
            if (
              tw.top.intact &&
              insideHoriz &&
              pt.y < boxMinY &&
              !isPointInTrapWallGap(pt.x, tr.x, tr.width, tw.top)
            ) {
              pt.y = boxMinY;
              if (pt.prevY < boxMinY) pt.prevY = boxMinY;
            } else if (
              tw.bottom.intact &&
              insideHoriz &&
              pt.y > boxMaxY &&
              !isPointInTrapWallGap(pt.x, tr.x, tr.width, tw.bottom)
            ) {
              pt.y = boxMaxY;
              if (pt.prevY > boxMaxY) pt.prevY = boxMaxY;
            }
          }
          const footInsideHoriz =
            allIntact || (pts.pelvis.x >= tr.x - 4 && pts.pelvis.x <= tr.x + tr.width + 4);
          if (
            tw.bottom.intact &&
            footInsideHoriz &&
            !isPointInTrapWallGap(pts.pelvis.x, tr.x, tr.width, tw.bottom) &&
            (pts.lFoot.y >= boxMaxY - 1.5 || pts.rFoot.y >= boxMaxY - 1.5)
          ) {
            lastCollision.grounded = true;
            lastCollision.groundSurfaceY = Math.min(lastCollision.groundSurfaceY, boxFloorY);
          }
        }
      }
    }

    // Prevent vertical ceiling compression between screen top and a surface from pushing the player sideways off the surface
    const touchedSolidWallPreCap = lastCollision.touchingLeftWall || lastCollision.touchingRightWall;
    const overlappingOtherPreCap = otherStickman
      ? Math.hypot(
          pts.pelvis.x - otherStickman.points.pelvis.x,
          pts.pelvis.y - otherStickman.points.pelvis.y
        ) < 42
      : false;
    if (
      (stickman.grounded || lastCollision.grounded) &&
      !stickman.cursorGrabbed &&
      !touchedSolidWallPreCap &&
      !overlappingOtherPreCap &&
      (pts.head.y <= SCREEN_MARGIN + pts.head.radius + 6 || lastCollision.hitCeiling)
    ) {
      const dxBuckle = pts.pelvis.x - idlePreSolveX;
      if (Math.abs(dxBuckle) > 0.001) {
        for (const k of allPointKeys) {
          pts[k].x -= dxBuckle;
          pts[k].prevX -= dxBuckle;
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
            : stickman.backflipActive
              ? BACKFLIP_VX * speedMult + 40
              : MAX_RUN_SPEED + 35) * subDt;
    const maxPostDownVy =
      (stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0 ? 2400 : 1050) * subDt;
    // Strictly cap normal upward velocity so no ground/running/wall jump can randomly spike too high
    const maxPostUpVy =
      (stickman.risingLaunchTimer > 0 || stickman.launchGraceTimer > 0
        ? 2400
        : Math.max(790, Math.abs(BACKFLIP_VY) + 30)) * subDt;

    for (const k of allPointKeys) {
      const pt = pts[k];
      const dvx = pt.x - pt.prevX;
      const dvy = pt.y - pt.prevY;
      const cVx = clamp(dvx, -maxPostVx, maxPostVx);
      const cVy = clamp(dvy, -maxPostUpVy, maxPostDownVy);
      if (cVx !== dvx) pt.prevX = pt.x - cVx;
      if (cVy !== dvy) pt.prevY = pt.y - cVy;
    }

    const postRefKey: StickPointKey = stickman.backflipActive ? 'neck' : 'pelvis';
    const postRefPt = pts[postRefKey];
    const postRefVx = postRefPt.x - postRefPt.prevX;
    const postRefVy = postRefPt.y - postRefPt.prevY;
    const maxRelStep =
      (stickman.interactReach?.active ||
      stickman.swordPickupReach?.active ||
      stickman.brushPickupReach?.active ||
      stickman.paintToolPickupReach?.active ||
      stickman.letterPickupReach?.active ||
      stickman.warningPickupReach?.active ||
      stickman.backflipActive ||
      stickman.attackTimer > 0 ||
      stickman.swordSwingTimer > 0 ||
      (stickman.paintToolUseTimer ?? 0) > 0
        ? 420
        : 220) * subDt;
    for (const k of allPointKeys) {
      if (k === postRefKey) continue;
      const pt = pts[k];
      const relX = pt.x - pt.prevX - postRefVx;
      const relY = pt.y - pt.prevY - postRefVy;
      const cRelX = clamp(relX, -maxRelStep, maxRelStep);
      const cRelY = clamp(relY, -maxRelStep, maxRelStep);
      if (cRelX !== relX) pt.prevX = pt.x - (postRefVx + cRelX);
      if (cRelY !== relY) pt.prevY = pt.y - (postRefVy + cRelY);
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
            stickman.interactReach.targetKind === 'maximize' ||
            stickman.interactReach.targetKind === 'close' ||
            stickman.interactReach.targetKind?.startsWith('browser'))
      );
    const isHandInteractingGrounded =
      stickman.grounded &&
      stickman.hurtTimer <= 0 &&
      Boolean(stickman.interactReach?.active && stickman.interactReach.limb === 'hand');

    const touchedSolidWall = lastCollision.touchingLeftWall || lastCollision.touchingRightWall;
    const overlappingOther = otherStickman
      ? Math.hypot(
          pts.pelvis.x - otherStickman.points.pelvis.x,
          pts.pelvis.y - otherStickman.points.pelvis.y
        ) < 42
      : false;
    const isPureVerticalAirIdle =
      moveDir === 0 &&
      !stickman.grounded &&
      !stickman.backflipActive &&
      stickman.hurtTimer <= 0 &&
      stickman.dashTimer <= 0 &&
      stickman.wallJumpLockTimer <= 0 &&
      stickman.wallClingSide === 0 &&
      !stickman.cursorGrabbed &&
      stickman.attackTimer <= 0 &&
      stickman.swordSwingTimer <= 0 &&
      stickman.swordThrowAnimTimer <= 0 &&
      !touchedSolidWall &&
      !overlappingOther &&
      Math.abs(preSolvePelvisVx) < 15;

    const isFootScrollHoldGrounded =
      moveDir === 0 &&
      stickman.grounded &&
      stickman.hurtTimer <= 0 &&
      Boolean(
        stickman.interactReach?.active &&
          stickman.interactReach.limb === 'foot' &&
          (stickman.interactReach.targetKind === 'browserScrollDown' ||
            stickman.interactReach.targetKind === 'browserScrollUp')
      );

    if (
      isHandInteractingGrounded ||
      isFootScrollHoldGrounded ||
      isWindowButtonInteract ||
      isPureVerticalAirIdle ||
      (moveDir === 0 &&
        stickman.grounded &&
        stickman.hurtTimer <= 0 &&
        (stickman.swordPickupReach?.active ||
          stickman.brushPickupReach?.active ||
          stickman.paintToolPickupReach?.active ||
          stickman.letterPickupReach?.active ||
          (stickman.warningPickupReach?.active && !stickman.warningPickupReach.picked) ||
          stickman.swordThrowAnimTimer > 0 ||
          (stickman.warningThrowAnimTimer ?? 0) > 0 ||
          (stickman.paintToolThrowAnimTimer ?? 0) > 0 ||
          (stickman.letterThrowAnimTimer ?? 0) > 0 ||
          stickman.swordSwingTimer > 0 ||
          (stickman.paintToolUseTimer ?? 0) > 0))
    ) {
      const dxDrift = pts.pelvis.x - idlePreSolveX;
      for (const k of allPointKeys) {
        pts[k].x -= dxDrift;
        pts[k].prevX = pts[k].x;
      }
    } else if (
      mwLockedSubVx !== null &&
      !touchedSolidWall &&
      !overlappingOther &&
      !activeCage &&
      !activeTrapBox &&
      !lastCollision.hitCeiling &&
      !stickman.cursorGrabbed &&
      stickman.hurtTimer <= 0 &&
      (stickman.grounded || lastCollision.grounded)
    ) {
      const expectedPelvisX = mwPreVerletX + mwLockedSubVx * subDt;
      let dxLock = expectedPelvisX - pts.pelvis.x;
      let minPtX = Infinity;
      let maxPtX = -Infinity;
      for (const k of allPointKeys) {
        const pt = pts[k];
        if (pt.x - pt.radius < minPtX) minPtX = pt.x - pt.radius;
        if (pt.x + pt.radius > maxPtX) maxPtX = pt.x + pt.radius;
      }
      const minAllowDx = SCREEN_MARGIN - minPtX;
      const maxAllowDx = world.width - SCREEN_MARGIN - maxPtX;
      dxLock = clamp(dxLock, minAllowDx, maxAllowDx);
      if (Math.abs(dxLock) > 1e-6) {
        for (const k of allPointKeys) {
          pts[k].x += dxLock;
          pts[k].prevX += dxLock;
        }
      }
      const actualSubVx = (pts.pelvis.x - mwPreVerletX) / subDt;
      pts.pelvis.prevX = pts.pelvis.x - actualSubVx * subDt;
    }
    if (
      isIdleGrounded &&
      wasGrounded &&
      stickman.attackTimer <= 0 &&
      stickman.swordSwingTimer <= 0 &&
      stickman.wallJumpLockTimer <= 0 &&
      !stickman.interactReach?.active &&
      !stickman.swordPickupReach?.active &&
      !stickman.brushPickupReach?.active &&
      !stickman.paintToolPickupReach?.active &&
      !stickman.letterPickupReach?.active &&
      !(stickman.warningPickupReach?.active && !stickman.warningPickupReach.picked) &&
      !stickman.cursorGrabbed &&
      !touchedSolidWall &&
      !overlappingOther &&
      (pts.head.y <= SCREEN_MARGIN + pts.head.radius + 8 ||
        Math.abs((pts.pelvis.x - pts.pelvis.prevX) / subDt) < 35)
    ) {
      for (const k of allPointKeys) {
        pts[k].prevX = pts[k].x;
      }
      const dxCreep = pts.pelvis.x - idlePreSolveX;
      if (Math.abs(dxCreep) < 2.5 || pts.head.y <= SCREEN_MARGIN + pts.head.radius + 8) {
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
      !isBendingForReach
    ) {
      const surfY = lastCollision.grounded ? lastCollision.groundSurfaceY : standSurfaceY;
      const kneeInset = Math.min(12.5, Math.max(4.5, (surfY - SCREEN_MARGIN) * 0.25));
      const minKneeCeiling = surfY - kneeInset;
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
  const neckVyForLand = (pts.neck.y - pts.neck.prevY) / subDt;
  const effectiveLandVy = stickman.backflipActive ? Math.max(pelvisVy, neckVyForLand) : pelvisVy;
  stickman.grounded =
    !stickman.cursorGrabbed &&
    lastCollision.grounded &&
    !events.risingLaunched &&
    !events.coopLaunched &&
    !events.jumped &&
    !events.wallJumped &&
    effectiveLandVy >= -80;
  stickman.pushingSide = 0;

  if (stickman.grounded) {
    stickman.groundY = lastCollision.groundSurfaceY;
    stickman.standingSurface =
      lastCollision.standingWindowId && lastCollision.standingSurfaceKind
        ? {
            appId: lastCollision.standingWindowId,
            kind: lastCollision.standingSurfaceKind,
            surfaceKey: lastCollision.standingSurfaceKey,
            surfaceY: lastCollision.standingSurfaceY,
          }
        : null;
    if (!lastCollision.standingOnWindow) {
      stickman.dropToTaskbar = false;
      stickman.downHoldTime = 0;
    }
    stickman.coyoteTimer = 0.11;
    stickman.wallClingSide = 0;
    stickman.wallClingTimer = 0;
    stickman.wallClingHitchTimer = 0;
    stickman.wallNearLedge = false;
    stickman.wallTopY = 0;
    stickman.wallExhaustedSide = 0;
    if (!inMoonwalk && moveDir !== 0 && stickman.wallJumpLockTimer <= 0) {
      stickman.facing = moveDir as 1 | -1;
    }
    if (pelvisVy >= -40) {
      stickman.risingLaunchTimer = 0;
    }
    if (
      !wasGrounded &&
      (effectiveLandVy > 150 || (stickman.backflipActive && effectiveLandVy > 40))
    ) {
      events.landed = true;
      stickman.highFallTimer = 0;
      if (stickman.backflipActive) {
        resetBackflipState(stickman);
        stickman.backflipLandTimer = 0.28;
        stickman.squashX = 1.24;
        stickman.squashY = 0.78;
      } else {
        stickman.landingTimer = pelvisVy > 420 ? 0.36 : 0.24;
        stickman.squashX = pelvisVy > 420 ? 1.24 : 1.16;
        stickman.squashY = pelvisVy > 420 ? 0.78 : 0.86;
      }
      stickman.fallPeakY = pts.pelvis.y;
    } else if (stickman.backflipActive) {
      resetBackflipState(stickman);
    }
  } else if (stickman.hurtTimer <= 0) {
    stickman.standingSurface = null;
    const postAirVy = (pts.pelvis.y - pts.pelvis.prevY) / subDt;
    const pelvisFloorClearance = world.height - TASKBAR_HEIGHT - pts.pelvis.y;

    // Rule B + Roof Catch: Upward jump where hands/upper reach meet window inner floor OR top roof underside -> HANGING
    let caughtHangSurface: WindowSurface | null = null;
    if (
      !activeCage &&
      !activeTrapBox &&
      !input.down &&
      !stickman.dropToTaskbar &&
      (!stickman.backflipActive || (stickman.backflipProgress ?? 0) >= 0.74) &&
      stickman.hangState === null &&
      stickman.hangPullUpTimer <= 0 &&
      stickman.hangDropAnimTimer <= 0 &&
      (stickman.hangClimbCooldown ?? 0) <= 0 &&
      stickman.wallClingSide === 0 &&
      !stickman.cursorGrabbed &&
      stickman.ledgeClimbTimer <= 0 &&
      postAirVy >= -280 &&
      postAirVy <= 580
    ) {
      const footY = Math.max(pts.lFoot.y, pts.rFoot.y) + 4.5;
      const surfaces = getOpenWindowSurfaces(world);
      let bestDist = Infinity;
      for (const s of surfaces) {
        if (
          stickman.dropThroughTimer > 0 &&
          stickman.dropThroughAppId === s.appId &&
          stickman.dropThroughKind === s.kind
        ) {
          continue;
        }
        if (isHangSurfaceSuppressed(stickman, s.appId, s.kind)) {
          continue;
        }
        if (isPointOccludedByFrontWindow(world, s.appId, pts.pelvis.x, s.surfaceY)) {
          continue;
        }
        if (footY <= s.surfaceY + 3) continue; // Feet already cleared surface -> lands on top
        if (pts.pelvis.y <= s.surfaceY - 2) continue; // Never snap downward into hang when pelvis is still above surface (e.g. ceiling-pressed jump)
        // While still rising quickly, only catch if feet won't clear surfaceY at remaining jump velocity
        if (postAirVy < -140 && footY <= s.surfaceY + 26) continue;
        if (pts.pelvis.x < s.rect.x + 8 || pts.pelvis.x > s.rect.x + s.rect.width - 8) continue;
        if (
          pts.head.y - 26 <= s.hangY &&
          pts.pelvis.y + 38 >= s.hangY &&
          pts.pelvis.y <= s.hangY + 68
        ) {
          const d = Math.abs(s.hangY - (pts.head.y - 8));
          if (d < bestDist) {
            bestDist = d;
            caughtHangSurface = s;
          }
        }
      }
    }

    if (caughtHangSurface) {
      const anchorX = clamp(pts.pelvis.x, caughtHangSurface.minX, caughtHangSurface.maxX);
      stickman.hangState = {
        active: true,
        appId: caughtHangSurface.appId,
        kind: caughtHangSurface.kind,
        hangY: caughtHangSurface.hangY,
        surfaceY: caughtHangSurface.surfaceY,
        anchorX,
        minX: caughtHangSurface.minX,
        maxX: caughtHangSurface.maxX,
        enterElapsed: 0,
        enterDuration: 0.34,
        enterSource: 'below',
        enterStartY: pts.pelvis.y,
        shimmyPhase: 0,
        shimmyDir: 0,
        shimmySpeedRatio: 0,
        shimmyActiveBlend: 0,
        swayAngle: 0,
        swayVel: 0,
        gripHand: stickman.facing === 1 ? 'left' : 'right',
      };
      stickman.activeSwordHand = stickman.facing === 1 ? 'right' : 'left';
      stickman.hangKickTimer = 0;
      stickman.wallClingSide = 0;
      stickman.wallClingTimer = 0;
      stickman.wallClingHitchTimer = 0;
      stickman.wallNearLedge = false;
      stickman.wallTopY = 0;
      for (const k of allPointKeys) {
        pts[k].prevX = pts[k].x;
        pts[k].prevY = pts[k].y;
      }
    } else {
      const externalTrapBoxes = (world.paintTrapBoxes ?? []).filter(
        (b) => b.active && !b.isDrawing && b.targetStickmanId !== stickman.id
      );
      const minStartClingClearance =
        (lastCollision.leftWallIsBox || lastCollision.rightWallIsBox) ? 54 : 58;
      const minKeepClingClearance = externalTrapBoxes.length > 0 ? 44 : 48;
      const canStartCling =
        !activeCage &&
        !activeTrapBox &&
        !stickman.cursorGrabbed &&
        !input.down &&
        !stickman.dropToTaskbar &&
        (!stickman.backflipActive ||
          ((stickman.backflipProgress ?? 0) >= 0.38 && postAirVy >= -320)) &&
        pelvisFloorClearance > minStartClingClearance;
      const blockLeft =
        (stickman.wallRegrabCooldown > 0 && stickman.lastWallClingSide === -1) ||
        (stickman.wallJumpLockTimer > 0 && stickman.lastWallClingSide === -1) ||
        stickman.wallExhaustedSide === -1;
      const blockRight =
        (stickman.wallRegrabCooldown > 0 && stickman.lastWallClingSide === 1) ||
        (stickman.wallJumpLockTimer > 0 && stickman.lastWallClingSide === 1) ||
        stickman.wallExhaustedSide === 1;

      // Cling starts ONLY when pressing toward the touched outer barrier and never climbs upward on grab.
      if (canStartCling && !blockLeft && lastCollision.touchingLeftWall && moveDir === -1) {
        const isFreshGrab = stickman.wallClingSide !== -1;
        if (isFreshGrab) {
          stickman.wallClingTimer = WALL_CLING_MAX_DURATION;
          stickman.wallClingHitchTimer = 0;
          stickman.wallReleaseTimer = 0;
          stickman.wallExhaustedSide = 0;
          stickman.wallJumpLockTimer = 0;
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
            : getWallTopYBeside(solidRects, -1, stickman.wallEdgeX, pts.pelvis.y, externalTrapBoxes);
      } else if (canStartCling && !blockRight && lastCollision.touchingRightWall && moveDir === 1) {
        const isFreshGrab = stickman.wallClingSide !== 1;
        if (isFreshGrab) {
          stickman.wallClingTimer = WALL_CLING_MAX_DURATION;
          stickman.wallClingHitchTimer = 0;
          stickman.wallReleaseTimer = 0;
          stickman.wallExhaustedSide = 0;
          stickman.wallJumpLockTimer = 0;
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
            : getWallTopYBeside(solidRects, 1, stickman.wallEdgeX, pts.pelvis.y, externalTrapBoxes);
      } else if (
        stickman.wallClingSide !== 0 &&
        (stickman.wallClingTimer > 0.001 || stickman.wallClingHitchTimer > 0) &&
        pelvisFloorClearance > minKeepClingClearance &&
        hasWallStillBeside(
          stickman,
          world,
          solidRects,
          stickman.wallClingSide,
          stickman.wallEdgeX,
          externalTrapBoxes
        )
      ) {
        stickman.wallTopY = getWallTopYBeside(
          solidRects,
          stickman.wallClingSide,
          stickman.wallEdgeX,
          pts.pelvis.y,
          externalTrapBoxes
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
          stickman.wallTopY > 0 &&
          pts.head.y <= stickman.wallTopY + 36 &&
          pts.pelvis.y >= stickman.wallTopY - 30;
        stickman.wallNearLedge = nearTop;
        stickman.facing = (-side) as 1 | -1;

        const atTopCornerMantle = nearTop && pts.pelvis.y <= stickman.wallTopY - 2;
        const clingHeldEnough =
          stickman.wallClingTimer <=
          WALL_CLING_MAX_DURATION - (atTopCornerMantle ? 0.08 : 0.18);
        if (nearTop && moveDir === side && clingHeldEnough) {
          stickman.ledgeClimbTimer = 0.58;
          stickman.ledgeClimbDuration = 0.58;
          stickman.ledgeClimbSide = side;
          stickman.ledgeClimbStartX = pts.pelvis.x;
          stickman.ledgeClimbStartY = pts.pelvis.y;
          stickman.ledgeClimbTargetX = stickman.wallEdgeX + side * 20;
          const minCeilingClimbPy = Math.min(stickman.wallTopY - 11, SCREEN_MARGIN + pts.head.radius + 10);
          stickman.ledgeClimbTargetY = Math.max(stickman.wallTopY - 40.0, minCeilingClimbPy);
          stickman.ledgeClimbTopY = stickman.wallTopY;
          stickman.wallClingSide = 0;
          stickman.wallClingTimer = 0;
          stickman.wallClingHitchTimer = 0;
          stickman.wallNearLedge = false;
          stickman.wallExhaustedSide = 0;
        }
      }
    }
  } else {
    stickman.standingSurface = null;
  }

  clampStickmanToViewport(stickman, world.width, world.height);

  // Determine expressive pose state & canonical actionState
  const finalVx = (pts.pelvis.x - pts.pelvis.prevX) / subDt;
  if (stickman.hurtTimer > 0) stickman.pose = 'hurt';
  else if (stickman.hangState?.active || stickman.hangPullUpTimer > 0) stickman.pose = 'hang';
  else if (stickman.attackTimer > 0 || stickman.swordSwingTimer > 0) stickman.pose = 'attack';
  else if (stickman.dashTimer > 0) stickman.pose = 'dash';
  else if (stickman.wallClingSide !== 0) stickman.pose = 'wallCling';
  else if (stickman.pushingSide !== 0) stickman.pose = 'push';
  else if (!stickman.grounded) stickman.pose = pelvisVy < 0 ? 'jump' : 'fall';
  else if (Math.abs(finalVx) > 28) stickman.pose = 'run';
  else stickman.pose = 'idle';
  stickman.actionState = resolveStickmanActionState(stickman, finalVx, pelvisVy);

  stickman.insideWindowId = resolveInsideWindowId(
    world,
    pts.pelvis.x,
    Math.max(pts.lFoot.y, pts.rFoot.y) + 4.5,
    pts.head.y - pts.head.radius,
    stickman.standingSurface,
    stickman.hangState,
    stickman.hangPullUpTimer,
    stickman.hangPullUpAppId,
    stickman.hangPullUpKind
  );

  // Motion trail during super-launch or mid-backflip spin (skip attack/dash orbs matching player color)
  if (
    stickman.attackTimer <= 0 &&
    stickman.swordSwingTimer <= 0 &&
    stickman.dashTimer <= 0 &&
    (stickman.coopBoostFlash > 0.3 ||
      stickman.risingLaunchTimer > 0.5 ||
      Math.abs(finalVx) > 420 ||
      (stickman.backflipActive &&
        (stickman.backflipProgress ?? 0) > 0.08 &&
        (stickman.backflipProgress ?? 0) < 0.88))
  ) {
    stickman.trail.push({
      x: pts.chest.x,
      y: stickman.backflipActive ? pts.chest.y + 12 : pts.chest.y,
      alpha: stickman.backflipActive ? 0.34 : 0.55,
    });
    if (stickman.trail.length > 8) stickman.trail.shift();
  }
  for (let i = stickman.trail.length - 1; i >= 0; i--) {
    stickman.trail[i].alpha -= clampedDt * 3.2;
    if (stickman.trail[i].alpha <= 0) stickman.trail.splice(i, 1);
  }

  return events;
}
