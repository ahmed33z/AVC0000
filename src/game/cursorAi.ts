import {
  getActiveSolidRects,
  moveWindowByCursor,
  openAppFromStickman,
  TASKBAR_HEIGHT,
  triggerStartMenuByCursor,
  WINDOW_TITLEBAR_HEIGHT,
} from './desktopState';
import {
  GRAVITY,
  launchStickmanWithVelocity,
  resolvePointAgainstRect,
  resolveStickmanWorldNow,
} from './physics';
import {
  AppId,
  CursorEnemyState,
  DesktopWorld,
  DrawnCreatureKind,
  DrawnCreatureState,
  DrawnCreatureStep,
  DroppedSword,
  Stickman,
  TaskbarApp,
  VerletPoint,
} from './types';

let nextCreatureId = 1;
let nextSwordId = 1;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function makeCreaturePoint(x: number, y: number, radius = 4.5): VerletPoint {
  return { x, y, prevX: x, prevY: y, radius };
}

export function createCursorEnemy(worldWidth: number, worldHeight: number): CursorEnemyState {
  return {
    x: worldWidth * 0.74,
    y: clamp(worldHeight * 0.34, 70, worldHeight - 180),
    vx: 0,
    vy: 0,
    mode: 'stalk',
    visual: 'pointer',
    modeTimer: 0,
    decisionCooldown: 0.9,
    grabCooldown: 1.6,
    windowCooldown: 1.8,
    startTrapCooldown: 0.6,
    drawCooldown: 2.0,
    stunTimer: 0,
    preferredDrawKind: 'blackSwordsman',
    grabbedLimb: 'rFoot',
    grabHoldTime: 0,
    throwTargetX: worldWidth * 0.5,
    throwTargetY: clamp(worldHeight * 0.34, 70, worldHeight - 200),
    targetAppId: null,
    smashDirection: -1,
    smashCount: 0,
    smashMaxRepeats: 3,
    smashCooldown: 0,
    activeCreatureId: null,
    hoverPhase: 0,
    trail: [],
    ripples: [],
    droppedSwords: [],
  };
}

function addClickRipple(cursor: CursorEnemyState, x: number, y: number, color = '#38BDF8'): void {
  cursor.ripples.push({
    x,
    y,
    life: 0,
    maxLife: 0.36,
    color,
  });
  if (cursor.ripples.length > 8) {
    cursor.ripples.shift();
  }
}

function steerCursorToward(
  cursor: CursorEnemyState,
  targetX: number,
  targetY: number,
  world: DesktopWorld,
  dt: number,
  maxSpeed = 640,
  accel = 2800
): number {
  const dx = targetX - cursor.x;
  const dy = targetY - cursor.y;
  const dist = Math.hypot(dx, dy);

  if (dist > 0.001) {
    const desiredSpeed = Math.min(maxSpeed, dist * 9.5);
    const desiredVx = (dx / dist) * desiredSpeed;
    const desiredVy = (dy / dist) * desiredSpeed;

    const dvx = desiredVx - cursor.vx;
    const dvy = desiredVy - cursor.vy;
    const dvMag = Math.hypot(dvx, dvy);
    const maxDv = accel * dt;
    if (dvMag > maxDv && dvMag > 0.001) {
      cursor.vx += (dvx / dvMag) * maxDv;
      cursor.vy += (dvy / dvMag) * maxDv;
    } else {
      cursor.vx = desiredVx;
      cursor.vy = desiredVy;
    }
  } else {
    cursor.vx *= Math.pow(0.002, dt);
    cursor.vy *= Math.pow(0.002, dt);
  }

  cursor.x = clamp(cursor.x + cursor.vx * dt, 10, world.width - 10);
  cursor.y = clamp(cursor.y + cursor.vy * dt, 10, world.height - 10);
  return Math.hypot(targetX - cursor.x, targetY - cursor.y);
}

function getPaintCanvasCenter(paintApp: TaskbarApp): { cx: number; cy: number; scale: number } {
  const r = paintApp.currentRect;
  const bodyTop = r.y + WINDOW_TITLEBAR_HEIGHT;
  const bodyH = Math.max(60, r.height - WINDOW_TITLEBAR_HEIGHT);
  const availW = Math.max(80, r.width - 52);
  const cx = r.x + 42 + availW * 0.5;
  const cy = bodyTop + bodyH * 0.52;
  const scale = clamp(Math.min(availW / 96, bodyH / 88), 0.72, 1.08);
  return { cx, cy, scale };
}

export function getCursorStrokePosition(
  creature: DrawnCreatureState,
  step: DrawnCreatureStep,
  t: number
): { x: number; y: number } {
  const clampedT = clamp(t, 0, 1);
  if (step.kind === 'circle' && step.circlePointIndex !== undefined) {
    const center = creature.points[step.circlePointIndex] ?? creature.points[0];
    const radius = step.circleRadius ?? 8;
    const angle = -Math.PI * 0.5 + clampedT * Math.PI * 2;
    return {
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
    };
  }

  const trace =
    step.tracePoints && step.tracePoints.length >= 2
      ? step.tracePoints
      : step.segments.length > 0
        ? [step.segments[0].a, step.segments[0].b]
        : [0, 0];

  const segCount = Math.max(1, trace.length - 1);
  const scaled = clampedT * segCount;
  const idx = Math.min(segCount - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const pA = creature.points[trace[idx]] ?? creature.points[0];
  const pB = creature.points[trace[idx + 1]] ?? pA;
  return {
    x: pA.x + (pB.x - pA.x) * localT,
    y: pA.y + (pB.y - pA.y) * localT,
  };
}

export function createSketchCreatureInPaint(
  paintApp: TaskbarApp,
  kind: DrawnCreatureKind = 'blackSwordsman'
): DrawnCreatureState {
  const { cx, cy, scale } = getPaintCanvasCenter(paintApp);

  if (kind === 'inkHound') {
    // Sketched Ink Hound (4-legged animal enemy, takes longer to draw than Black Swordsman)
    const rawOffsets: Array<{ dx: number; dy: number; r: number }> = [
      { dx: -16, dy: 4, r: 5.0 }, // 0: rearHip
      { dx: 0, dy: 2, r: 5.2 }, // 1: midSpine
      { dx: 16, dy: 1, r: 5.2 }, // 2: chest
      { dx: 27, dy: -8, r: 7.5 }, // 3: head
      { dx: 39, dy: -6, r: 4.0 }, // 4: snout
      { dx: 24, dy: -20, r: 3.5 }, // 5: ear
      { dx: -28, dy: -4, r: 3.8 }, // 6: tailMid
      { dx: -38, dy: -12, r: 3.2 }, // 7: tailTip
      { dx: -21, dy: 24, r: 4.2 }, // 8: backPawL
      { dx: -11, dy: 24, r: 4.2 }, // 9: backPawR
      { dx: 12, dy: 24, r: 4.2 }, // 10: frontPawL
      { dx: 22, dy: 24, r: 4.2 }, // 11: frontPawR
    ];

    const localOffsets = rawOffsets.map((o) => ({ dx: o.dx * scale, dy: o.dy * scale }));
    const points = rawOffsets.map((o, idx) =>
      makeCreaturePoint(cx + localOffsets[idx].dx, cy + localOffsets[idx].dy, o.r)
    );

    const steps: DrawnCreatureStep[] = [
      {
        kind: 'circle',
        label: 'head',
        addPoints: [3],
        segments: [],
        circlePointIndex: 3,
        circleRadius: 7.5 * scale,
        strokeDuration: 0.48,
      },
      {
        kind: 'polyline',
        label: 'ear',
        addPoints: [5, 4],
        tracePoints: [3, 5, 3, 4],
        segments: [
          { a: 3, b: 5 },
          { a: 3, b: 4 },
        ],
        strokeDuration: 0.48,
      },
      {
        kind: 'polyline',
        label: 'spine',
        addPoints: [2, 1, 0],
        tracePoints: [3, 2, 1, 0],
        segments: [
          { a: 3, b: 2 },
          { a: 2, b: 1 },
          { a: 1, b: 0 },
        ],
        strokeDuration: 0.56,
      },
      {
        kind: 'polyline',
        label: 'tail',
        addPoints: [6, 7],
        tracePoints: [0, 6, 7],
        segments: [
          { a: 0, b: 6 },
          { a: 6, b: 7 },
        ],
        strokeDuration: 0.52,
      },
      {
        kind: 'polyline',
        label: 'legL',
        addPoints: [8],
        tracePoints: [0, 8],
        segments: [{ a: 0, b: 8 }],
        strokeDuration: 0.46,
      },
      {
        kind: 'polyline',
        label: 'legR',
        addPoints: [9],
        tracePoints: [0, 9],
        segments: [{ a: 0, b: 9 }],
        strokeDuration: 0.46,
      },
      {
        kind: 'polyline',
        label: 'armL',
        addPoints: [10],
        tracePoints: [2, 10],
        segments: [{ a: 2, b: 10 }],
        strokeDuration: 0.46,
      },
      {
        kind: 'polyline',
        label: 'armR',
        addPoints: [11],
        tracePoints: [2, 11],
        segments: [{ a: 2, b: 11 }],
        strokeDuration: 0.48,
      },
    ];

    const mask = new Array<boolean>(points.length).fill(false);
    return {
      id: nextCreatureId++,
      kind: 'inkHound',
      status: 'drawing',
      points,
      localOffsets,
      constraints: [],
      steps,
      completedSteps: 0,
      stepProgress: 0,
      drawnPointCount: 0,
      drawnPointMask: mask,
      drawnSegments: [],
      headPointIndex: 3,
      headProgress: 0,
      hasSword: false,
      isComplete: false,
      color: '#1E293B',
      facing: 1,
      grounded: false,
      hopCooldown: 0.5,
      attackCooldown: 0.45,
      swordSwingTimer: 0,
      lungeTimer: 0,
      hitFlash: 0,
      hp: 130,
      maxHp: 130,
      activeTime: 0,
      inkPhase: 0,
    };
  }

  // Black Swordsman Stickman (12-point human structure + Black Sword = 13 points)
  const rawOffsets: Array<{ dx: number; dy: number; r: number }> = [
    { dx: 0, dy: 8, r: 5.5 }, // 0: pelvis
    { dx: 0, dy: -6, r: 5.5 }, // 1: chest
    { dx: 0, dy: -18, r: 4.5 }, // 2: neck
    { dx: 0, dy: -28, r: 10.0 }, // 3: head
    { dx: -8, dy: -8, r: 4.0 }, // 4: lElbow
    { dx: -14, dy: 4, r: 4.0 }, // 5: lHand
    { dx: 10, dy: -9, r: 4.0 }, // 6: rElbow
    { dx: 18, dy: -1, r: 4.0 }, // 7: rHand
    { dx: -6, dy: 23, r: 4.5 }, // 8: lKnee
    { dx: -9, dy: 38, r: 4.5 }, // 9: lFoot
    { dx: 7, dy: 23, r: 4.5 }, // 10: rKnee
    { dx: 10, dy: 38, r: 4.5 }, // 11: rFoot
    { dx: 40, dy: -22, r: 4.0 }, // 12: swordTip
  ];

  const localOffsets = rawOffsets.map((o) => ({ dx: o.dx * scale, dy: o.dy * scale }));
  const points = rawOffsets.map((o, idx) =>
    makeCreaturePoint(cx + localOffsets[idx].dx, cy + localOffsets[idx].dy, o.r)
  );

  const steps: DrawnCreatureStep[] = [
    {
      kind: 'circle',
      label: 'head',
      addPoints: [3],
      segments: [],
      circlePointIndex: 3,
      circleRadius: 9.5 * scale,
      strokeDuration: 0.38,
    },
    {
      kind: 'polyline',
      label: 'spine',
      addPoints: [2, 1, 0],
      tracePoints: [3, 2, 1, 0],
      segments: [
        { a: 3, b: 2 },
        { a: 2, b: 1 },
        { a: 1, b: 0 },
      ],
      strokeDuration: 0.4,
    },
    {
      kind: 'polyline',
      label: 'legL',
      addPoints: [8, 9],
      tracePoints: [0, 8, 9],
      segments: [
        { a: 0, b: 8 },
        { a: 8, b: 9 },
      ],
      strokeDuration: 0.42,
    },
    {
      kind: 'polyline',
      label: 'legR',
      addPoints: [10, 11],
      tracePoints: [0, 10, 11],
      segments: [
        { a: 0, b: 10 },
        { a: 10, b: 11 },
      ],
      strokeDuration: 0.42,
    },
    {
      kind: 'polyline',
      label: 'armL',
      addPoints: [4, 5],
      tracePoints: [2, 4, 5],
      segments: [
        { a: 2, b: 4 },
        { a: 4, b: 5 },
      ],
      strokeDuration: 0.4,
    },
    {
      kind: 'polyline',
      label: 'armR',
      addPoints: [6, 7],
      tracePoints: [2, 6, 7],
      segments: [
        { a: 2, b: 6 },
        { a: 6, b: 7 },
      ],
      strokeDuration: 0.4,
    },
    {
      kind: 'polyline',
      label: 'sword',
      addPoints: [12],
      tracePoints: [7, 12],
      segments: [{ a: 7, b: 12 }],
      strokeDuration: 0.54,
    },
  ];

  const mask = new Array<boolean>(points.length).fill(false);
  return {
    id: nextCreatureId++,
    kind: 'blackSwordsman',
    status: 'drawing',
    points,
    localOffsets,
    constraints: [],
    steps,
    completedSteps: 0,
    stepProgress: 0,
    drawnPointCount: 0,
    drawnPointMask: mask,
    drawnSegments: [],
    headPointIndex: 3,
    headProgress: 0,
    hasSword: false,
    isComplete: false,
    color: '#0B0F17',
    facing: 1,
    grounded: false,
    hopCooldown: 0.4,
    attackCooldown: 0.35,
    swordSwingTimer: 0,
    lungeTimer: 0,
    hitFlash: 0,
    hp: 105,
    maxHp: 105,
    activeTime: 0,
    inkPhase: 0,
  };
}

function addCreatureConstraint(
  creature: DrawnCreatureState,
  a: number,
  b: number,
  stiffness = 0.88
): void {
  const exists = creature.constraints.some(
    (c) => (c.a === a && c.b === b) || (c.a === b && c.b === a)
  );
  if (exists) return;
  const pA = creature.points[a];
  const pB = creature.points[b];
  if (!pA || !pB) return;
  const len = Math.max(8, Math.hypot(pB.x - pA.x, pB.y - pA.y));
  creature.constraints.push({ a, b, length: len, stiffness });
}

export function finalizeCreatureStep(creature: DrawnCreatureState, stepIdx: number): void {
  const step = creature.steps[stepIdx];
  if (!step) return;
  if (step.kind === 'circle') {
    creature.headProgress = 1;
  }
  for (const ptIdx of step.addPoints) {
    creature.drawnPointMask[ptIdx] = true;
  }
  creature.drawnPointCount = creature.drawnPointMask.filter(Boolean).length;

  for (const seg of step.segments) {
    creature.drawnPointMask[seg.a] = true;
    creature.drawnPointMask[seg.b] = true;
    const exists = creature.drawnSegments.some(
      (s) => (s.a === seg.a && s.b === seg.b) || (s.a === seg.b && s.b === seg.a)
    );
    if (!exists) {
      creature.drawnSegments.push({ a: seg.a, b: seg.b });
      addCreatureConstraint(creature, seg.a, seg.b, 0.92);
    }
  }
  creature.drawnPointCount = creature.drawnPointMask.filter(Boolean).length;
  if (step.label === 'sword' && creature.kind === 'blackSwordsman') {
    creature.hasSword = true;
  }
}

export function awakenDrawnCreature(creature: DrawnCreatureState, player: Stickman): void {
  if (creature.status === 'active') return;
  // Guarantee at least step 0 so even an immediate interruption leaves a visible ink entity
  if (creature.completedSteps === 0) {
    finalizeCreatureStep(creature, 0);
    creature.completedSteps = 1;
  }

  creature.isComplete = creature.completedSteps >= creature.steps.length;
  const mask = creature.drawnPointMask;

  // Black Swordsman structural cross-braces ONLY between actually drawn parts
  if (mask[3] && mask[0]) addCreatureConstraint(creature, 3, 0, 0.88);
  if (mask[3] && mask[1]) addCreatureConstraint(creature, 3, 1, 0.85);
  if (mask[9] && mask[11]) addCreatureConstraint(creature, 9, 11, 0.55);
  if (mask[6] && mask[12] && creature.hasSword) addCreatureConstraint(creature, 6, 12, 0.78);

  // Scale strength down proportionally if interrupted before completion
  const ratio = clamp(creature.completedSteps / Math.max(1, creature.steps.length), 0.2, 1);
  if (!creature.isComplete) {
    creature.hp = Math.max(18, Math.round(creature.maxHp * ratio * 0.85));
    creature.maxHp = creature.hp;
  }

  const coreIdx = mask[0] ? 0 : mask.findIndex(Boolean);
  const corePt = creature.points[coreIdx >= 0 ? coreIdx : 0];
  const dir: -1 | 1 = player.points.pelvis.x >= corePt.x ? 1 : -1;
  const dtStep = (1 / 60) / 3;
  for (let i = 0; i < creature.points.length; i++) {
    if (!mask[i]) continue;
    const pt = creature.points[i];
    pt.prevX = pt.x - dir * 150 * dtStep;
    pt.prevY = pt.y - 60 * dtStep;
  }
  creature.facing = dir;
  creature.status = 'active';
  creature.stepProgress = 0;
  creature.hopCooldown = 0.3;
}

function isPlayerNearStartTrapZone(world: DesktopWorld, player: Stickman): boolean {
  const sm = world.startMenu;
  const px = player.points.pelvis.x;
  const py = player.points.pelvis.y;
  const barY = world.height - TASKBAR_HEIGHT;
  return (
    !sm.isOpen &&
    sm.animProgress < 0.15 &&
    px >= sm.targetMenuRect.x - 24 &&
    px <= sm.targetMenuRect.x + sm.targetMenuRect.width + 44 &&
    py >= barY - sm.targetMenuRect.height - 56
  );
}

function isPlayerNearWindowEdgeTrap(world: DesktopWorld, player: Stickman): {
  nearEdge: boolean;
  edgeSide: -1 | 1;
} {
  const px = player.points.pelvis.x;
  if (px <= 195) return { nearEdge: true, edgeSide: -1 };
  if (px >= world.width - 195) return { nearEdge: true, edgeSide: 1 };
  return { nearEdge: false, edgeSide: px < world.width * 0.5 ? -1 : 1 };
}

function chooseOpenWindowForSmash(world: DesktopWorld, player: Stickman): TaskbarApp | null {
  const openApps = world.apps.filter((a) => a.status === 'open');
  if (openApps.length === 0) return null;
  const px = player.points.pelvis.x;
  const py = player.points.pelvis.y;
  let best: TaskbarApp | null = null;
  let bestScore = Infinity;
  for (const app of openApps) {
    const cx = app.currentRect.x + app.currentRect.width * 0.5;
    const cy = app.currentRect.y + app.currentRect.height * 0.5;
    const d = Math.hypot(cx - px, (cy - py) * 1.4);
    if (d < bestScore) {
      bestScore = d;
      best = app;
    }
  }
  return best;
}

function spawnDroppedSword(
  cursor: CursorEnemyState,
  x: number,
  y: number,
  vx: number,
  vy: number,
  angle: number,
  thrownByPlayer = false
): void {
  const sword: DroppedSword = {
    id: nextSwordId++,
    x,
    y,
    vx,
    vy,
    angle,
    grounded: false,
    length: 34,
    glowPhase: 0,
    thrownByPlayer,
    hitCooldown: 0,
  };
  cursor.droppedSwords.push(sword);
}

export interface SwordControlInput {
  pressed?: boolean;
  held?: boolean;
  released?: boolean;
  aimX?: number;
  aimY?: number;
  chargeTime?: number;
}

export interface CursorAndCreaturesEvents {
  grabbedPlayer: boolean;
  threwPlayer: boolean;
  openedAppId: AppId | null;
  toggledStartMenu: boolean;
  smashedPlayer: boolean;
  crushedAtEdge: boolean;
  startedDrawing: boolean;
  completedStep: boolean;
  awakenedCreature: boolean;
  interruptedDrawing: boolean;
  creatureHitPlayer: boolean;
  creatureDispelled: boolean;
  playerHitCreature: boolean;
  pickedUpSword: boolean;
  threwSword: boolean;
  impactX: number;
  impactY: number;
}

function getCreatureCorePoint(creature: DrawnCreatureState): VerletPoint {
  if (creature.drawnPointMask[0]) return creature.points[0];
  const idx = creature.drawnPointMask.findIndex(Boolean);
  return creature.points[idx >= 0 ? idx : 0];
}

function stepActiveDrawnCreature(
  creature: DrawnCreatureState,
  cursor: CursorEnemyState,
  world: DesktopWorld,
  player: Stickman,
  dt: number,
  events: CursorAndCreaturesEvents
): boolean {
  const clampedDt = Math.min(dt, 0.05);
  const substeps = 3;
  const subDt = clampedDt / substeps;
  const allSolids = getActiveSolidRects(world, clampedDt);
  const solidRects =
    creature.activeTime < 0.42 ? allSolids.filter((r) => r.appId !== 'paint') : allSolids;
  const mask = creature.drawnPointMask;
  const core = getCreatureCorePoint(creature);

  creature.activeTime += clampedDt;
  if (creature.hopCooldown > 0) creature.hopCooldown = Math.max(0, creature.hopCooldown - clampedDt);
  if (creature.attackCooldown > 0) creature.attackCooldown = Math.max(0, creature.attackCooldown - clampedDt);
  if (creature.swordSwingTimer > 0) creature.swordSwingTimer = Math.max(0, creature.swordSwingTimer - clampedDt);
  if (creature.lungeTimer > 0) creature.lungeTimer = Math.max(0, creature.lungeTimer - clampedDt);
  if (creature.hitFlash > 0) creature.hitFlash = Math.max(0, creature.hitFlash - clampedDt * 3);

  const px = player.points.pelvis.x;
  const py = player.points.pelvis.y;
  const dxToPlayer = px - core.x;
  const dyToPlayer = py - core.y;
  const chaseDir: -1 | 1 = dxToPlayer >= 0 ? 1 : -1;
  creature.facing = chaseDir;
  creature.inkPhase += clampedDt * 11;

  const baseSpeed = creature.isComplete ? 190 : 145;
  const targetSpeed = (creature.lungeTimer > 0 ? baseSpeed + 70 : baseSpeed) * chaseDir;

  // Hop upward if player is higher or blocked horizontally
  if (
    creature.grounded &&
    creature.hopCooldown <= 0 &&
    (dyToPlayer < -52 || Math.abs(core.x - core.prevX) / subDt < 35)
  ) {
    creature.hopCooldown = 0.76;
    for (let i = 0; i < creature.points.length; i++) {
      if (!mask[i]) continue;
      creature.points[i].prevY = creature.points[i].y + 455 * subDt;
    }
    creature.grounded = false;
  }

  for (let s = 0; s < substeps; s++) {
    const coreVx = (core.x - core.prevX) / subDt;
    const accel = creature.grounded ? 2200 : 1350;
    const diff = targetSpeed - coreVx;
    const stepVx = Math.sign(diff) * Math.min(Math.abs(diff), accel * subDt);
    const dvx = stepVx * subDt;

    for (let i = 0; i < creature.points.length; i++) {
      if (!mask[i]) continue;
      const pt = creature.points[i];
      let vx = (pt.x - pt.prevX) * (creature.grounded ? 0.985 : 0.994);
      let vy = (pt.y - pt.prevY) * 0.996;
      vx += dvx;

      if (creature.grounded && (i === 9 || i === 11)) {
        const legPhase = creature.inkPhase + (i === 9 ? 0 : Math.PI);
        vx += Math.cos(legPhase) * 0.95;
        vy -= Math.max(0, Math.sin(legPhase)) * 1.1;
      }

      pt.prevX = pt.x;
      pt.prevY = pt.y;
      pt.x += clamp(vx, -420 * subDt, 420 * subDt);
      pt.y += clamp(vy, -760 * subDt, 820 * subDt) + GRAVITY * subDt * subDt;
    }

    // Keep Black Swordsman upright & weapon posed cleanly
    if (creature.kind === 'blackSwordsman') {
      if (mask[0] && mask[1]) {
        const p0 = creature.points[0];
        const p1 = creature.points[1];
        if (p1.y > p0.y - 11) {
          const corr = Math.min((p1.y - (p0.y - 11)) * 0.4, 2.5);
          p1.y -= corr;
          p1.prevY -= corr * 0.5;
          p0.y += corr * 0.4;
        }
      }
      if (mask[0] && mask[3]) {
        const p0 = creature.points[0];
        const p3 = creature.points[3];
        if (p3.y > p0.y - 28) {
          const corr = Math.min((p3.y - (p0.y - 28)) * 0.4, 3.0);
          p3.y -= corr;
          p3.prevY -= corr * 0.5;
          p0.y += corr * 0.4;
        }
        const leanX = p0.x + chaseDir * 5;
        p3.x += (leanX - p3.x) * 0.08;
      }
      // Keep pelvis elevated above feet when running on legs
      if (mask[0] && (mask[9] || mask[11])) {
        const p0 = creature.points[0];
        const footY =
          mask[9] && mask[11]
            ? Math.max(creature.points[9].y, creature.points[11].y)
            : mask[9]
              ? creature.points[9].y
              : creature.points[11].y;
        const desiredPelvisY = footY - 26;
        if (p0.y > desiredPelvisY) {
          const lift = Math.min((p0.y - desiredPelvisY) * 0.36, 2.4);
          p0.y -= lift;
          p0.prevY -= lift * 0.45;
        }
      }
      // Smooth alternating leg stride when chasing on ground
      if (creature.grounded && mask[0] && mask[8] && mask[9] && mask[10] && mask[11]) {
        const stride = Math.sin(creature.inkPhase * 7.5);
        const p0 = creature.points[0];
        const lFoot = creature.points[9];
        const rFoot = creature.points[11];
        const lKnee = creature.points[8];
        const rKnee = creature.points[10];
        const lTargetX = p0.x + chaseDir * (stride * 13);
        const rTargetX = p0.x - chaseDir * (stride * 13);
        lFoot.x += (lTargetX - lFoot.x) * 0.16;
        rFoot.x += (rTargetX - rFoot.x) * 0.16;
        lKnee.x += ((p0.x + lFoot.x) * 0.5 + chaseDir * 4 - lKnee.x) * 0.16;
        rKnee.x += ((p0.x + rFoot.x) * 0.5 + chaseDir * 4 - rKnee.x) * 0.16;
      }
      if (creature.hasSword && mask[7] && mask[12]) {
        const hand = creature.points[7];
        const tip = creature.points[12];
        const swingAngle =
          creature.swordSwingTimer > 0
            ? (1 - creature.swordSwingTimer / 0.25) * 1.9 - 0.8
            : -0.75;
        const tx = hand.x + chaseDir * Math.cos(swingAngle) * 29;
        const ty = hand.y + Math.sin(swingAngle) * 29;
        tip.x += (tx - tip.x) * 0.38;
        tip.y += (ty - tip.y) * 0.38;
        tip.prevX = tip.x;
        tip.prevY = tip.y;
      }
    } else if (creature.kind === 'inkHound') {
      // Maintain sleek horizontal quadruped posture, galloping paws, and wagging tail
      const p0 = creature.points[0]; // rearHip
      const p1 = creature.points[1]; // midSpine
      const p2 = creature.points[2]; // chest
      const p3 = creature.points[3]; // head

      if (mask[0] && mask[1] && mask[2]) {
        const midX = p1.x;
        const midY = p1.y;
        p0.x += (midX - chaseDir * 16 - p0.x) * 0.18;
        p0.y += (midY + 1 - p0.y) * 0.18;
        p2.x += (midX + chaseDir * 16 - p2.x) * 0.18;
        p2.y += (midY - 1 - p2.y) * 0.18;
      }
      if (mask[2] && mask[3]) {
        p3.x += (p2.x + chaseDir * 11 - p3.x) * 0.2;
        p3.y += (p2.y - 9 - p3.y) * 0.2;
      }
      if (mask[3] && mask[4]) {
        creature.points[4].x += (p3.x + chaseDir * 12 - creature.points[4].x) * 0.28;
        creature.points[4].y += (p3.y + 2 - creature.points[4].y) * 0.28;
      }
      if (mask[3] && mask[5]) {
        creature.points[5].x += (p3.x - chaseDir * 3 - creature.points[5].x) * 0.28;
        creature.points[5].y += (p3.y - 11 - creature.points[5].y) * 0.28;
      }
      if (mask[0] && mask[6] && mask[7]) {
        const wag = Math.sin(creature.inkPhase * 11) * 5;
        creature.points[6].x += (p0.x - chaseDir * 12 - creature.points[6].x) * 0.22;
        creature.points[6].y += (p0.y - 7 + wag * 0.5 - creature.points[6].y) * 0.22;
        creature.points[7].x += (p0.x - chaseDir * 22 - creature.points[7].x) * 0.22;
        creature.points[7].y += (p0.y - 14 + wag - creature.points[7].y) * 0.22;
      }
      // Galloping 4-legged stride & pounce leap toward player
      const gallop = Math.sin(creature.inkPhase * 9.5);
      if (mask[0] && mask[8] && mask[9]) {
        creature.points[8].x += (p0.x + chaseDir * (gallop * 10 - 4) - creature.points[8].x) * 0.18;
        creature.points[9].x += (p0.x - chaseDir * (gallop * 10 - 4) - creature.points[9].x) * 0.18;
      }
      if (mask[2] && mask[10] && mask[11]) {
        creature.points[10].x += (p2.x - chaseDir * (gallop * 11 - 4) - creature.points[10].x) * 0.18;
        creature.points[11].x += (p2.x + chaseDir * (gallop * 11 - 4) - creature.points[11].x) * 0.18;
      }
      // Distinct pounce attack when in mid-range
      const distX = Math.abs(player.points.pelvis.x - p1.x);
      if (creature.grounded && distX > 55 && distX < 155 && creature.hopCooldown <= 0) {
        creature.hopCooldown = 1.35;
        creature.lungeTimer = 0.28;
        for (let i = 0; i < creature.points.length; i++) {
          if (!mask[i]) continue;
          creature.points[i].prevX = creature.points[i].x - chaseDir * 370 * subDt;
          creature.points[i].prevY = creature.points[i].y - -330 * subDt;
        }
      }
    }

    let anyGrounded = false;
    const floorY = world.height - TASKBAR_HEIGHT;
    for (let iter = 0; iter < 4; iter++) {
      for (const c of creature.constraints) {
        if (!mask[c.a] || !mask[c.b]) continue;
        const pA = creature.points[c.a];
        const pB = creature.points[c.b];
        const dx = pB.x - pA.x;
        const dy = pB.y - pA.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const diffC = ((dist - c.length) / dist) * c.stiffness;
        const ox = clamp(dx * 0.5 * diffC, -4, 4);
        const oy = clamp(dy * 0.5 * diffC, -4, 4);
        pA.x += ox;
        pA.y += oy;
        pA.prevX += ox * 0.85;
        pA.prevY += oy * 0.85;
        pB.x -= ox;
        pB.y -= oy;
        pB.prevX -= ox * 0.85;
        pB.prevY -= oy * 0.85;
      }

      for (let i = 0; i < creature.points.length; i++) {
        if (!mask[i]) continue;
        const pt = creature.points[i];
        const r = pt.radius;
        for (const rect of solidRects) {
          const res = resolvePointAgainstRect(pt, rect, 0.992);
          if (res.hitTop) anyGrounded = true;
        }
        if (pt.x < 6 + r) {
          pt.x = 6 + r;
          if (pt.prevX < pt.x) pt.prevX = pt.x;
        }
        if (pt.x > world.width - 6 - r) {
          pt.x = world.width - 6 - r;
          if (pt.prevX > pt.x) pt.prevX = pt.x;
        }
        if (pt.y < 6 + r) {
          pt.y = 6 + r;
          if (pt.prevY < pt.y) pt.prevY = pt.y;
        }
        if (pt.y >= floorY - r - 1.5) {
          if (pt.y > floorY - r) {
            const vx = pt.x - pt.prevX;
            pt.y = floorY - r;
            pt.prevX = pt.x - vx * 0.992;
            if (pt.y - pt.prevY > 0) pt.prevY = pt.y;
          }
          anyGrounded = true;
        }
      }
    }
    creature.grounded = anyGrounded;
  }

  // Player melee / sword / dash attacks hitting the creature
  const pPelvis = player.points.pelvis;
  const distToPlayer = Math.hypot(core.x - pPelvis.x, core.y - pPelvis.y);
  const playerSwingingSword = player.swordSwingTimer > 0.04;
  const playerPunching = player.attackTimer > 0.04;
  const playerDashing = player.dashTimer > 0;

  let hitByPlayerDmg = 0;
  if (creature.hitFlash <= 0.45) {
    if (playerSwingingSword && distToPlayer < 64) {
      const inFront = (core.x - pPelvis.x) * player.facing >= -14;
      if (inFront) hitByPlayerDmg = 38;
    } else if (playerPunching && distToPlayer < 46) {
      const inFront = (core.x - pPelvis.x) * player.facing >= -10;
      if (inFront) hitByPlayerDmg = 18;
    } else if (playerDashing && distToPlayer < 40) {
      hitByPlayerDmg = 25;
    }
  }

  if (hitByPlayerDmg > 0) {
    creature.hp -= hitByPlayerDmg;
    creature.hitFlash = 1;
    events.playerHitCreature = true;
    events.impactX = core.x;
    events.impactY = core.y;
    const pushDir: -1 | 1 = core.x >= pPelvis.x ? 1 : -1;
    for (let i = 0; i < creature.points.length; i++) {
      if (!mask[i]) continue;
      creature.points[i].prevX = creature.points[i].x - pushDir * 360 * subDt;
      creature.points[i].prevY = creature.points[i].y + 240 * subDt;
    }
    if (creature.hp <= 0) {
      events.creatureDispelled = true;
      events.impactX = core.x;
      events.impactY = core.y;
      if (creature.kind === 'blackSwordsman' && creature.hasSword) {
        const dropPt = mask[7] ? creature.points[7] : core;
        spawnDroppedSword(cursor, dropPt.x, dropPt.y - 6, -chaseDir * 75, -220, chaseDir * 0.35, false);
      }
      return false;
    }
    return true;
  }

  // Creature attacking player
  const strikeRange = creature.hasSword ? 52 : 38;
  if (distToPlayer < strikeRange && creature.attackCooldown <= 0 && !player.cursorGrabbed) {
    creature.attackCooldown = creature.hasSword ? 0.95 : 1.05;
    creature.lungeTimer = 0.25;
    if (creature.hasSword) creature.swordSwingTimer = 0.25;
    const knockDir = pPelvis.x >= core.x ? 1 : -1;
    const knockSpeed = creature.hasSword ? 310 : 210;
    launchStickmanWithVelocity(player, knockDir * knockSpeed, -220, clampedDt, false);
    if (player.invulnTimer <= 0) {
      const dmg = creature.hasSword && creature.isComplete ? 12 : creature.isComplete ? 8 : 5;
      player.hp = Math.max(0, player.hp - dmg);
      player.hurtTimer = 0.18;
      player.hurtFlash = 0.88;
      player.invulnTimer = 0.45;
    }
    events.creatureHitPlayer = true;
    events.impactX = (core.x + pPelvis.x) * 0.5;
    events.impactY = (core.y + pPelvis.y) * 0.5;
  }

  return true;
}

function findEnemyTargetForThrow(
  creatures: DrawnCreatureState[],
  cursor: CursorEnemyState,
  fromX: number,
  fromY: number,
  aimDirX?: number,
  aimDirY?: number
): { x: number; y: number } | null {
  const candidates: Array<{ x: number; y: number }> = [];
  for (const c of creatures) {
    if (c.status !== 'active') continue;
    const core = getCreatureCorePoint(c);
    candidates.push({ x: core.x, y: core.y });
  }
  if (cursor.mode !== 'drawing' && cursor.mode !== 'drawMoveToPaint') {
    candidates.push({ x: cursor.x, y: cursor.y });
  }
  if (candidates.length === 0) return null;

  if (aimDirX !== undefined && aimDirY !== undefined) {
    let bestDirected: { x: number; y: number } | null = null;
    let bestScore = Infinity;
    for (const cand of candidates) {
      const dx = cand.x - fromX;
      const dy = cand.y - fromY;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) continue;
      const dot = (dx / dist) * aimDirX + (dy / dist) * aimDirY;
      if (dot > 0.78) {
        const anglePenalty = (1 - dot) * 850;
        const score = anglePenalty + dist * 0.35;
        if (score < bestScore) {
          bestScore = score;
          bestDirected = cand;
        }
      }
    }
    return bestDirected;
  }

  let nearest: { x: number; y: number } | null = null;
  let nearestDist = Infinity;
  for (const cand of candidates) {
    const d = Math.hypot(cand.x - fromX, cand.y - fromY);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = cand;
    }
  }
  return nearest;
}

export function stepCursorAndCreatures(
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[],
  world: DesktopWorld,
  player: Stickman,
  dt: number,
  pickThrowInput: boolean | SwordControlInput = false
): CursorAndCreaturesEvents {
  const events: CursorAndCreaturesEvents = {
    grabbedPlayer: false,
    threwPlayer: false,
    openedAppId: null,
    toggledStartMenu: false,
    smashedPlayer: false,
    crushedAtEdge: false,
    startedDrawing: false,
    completedStep: false,
    awakenedCreature: false,
    interruptedDrawing: false,
    creatureHitPlayer: false,
    creatureDispelled: false,
    playerHitCreature: false,
    pickedUpSword: false,
    threwSword: false,
    impactX: cursor.x,
    impactY: cursor.y,
  };

  const clampedDt = Math.min(dt, 0.05);
  cursor.hoverPhase += clampedDt * 3.1;
  cursor.modeTimer += clampedDt;
  if (cursor.decisionCooldown > 0) cursor.decisionCooldown = Math.max(0, cursor.decisionCooldown - clampedDt);
  if (cursor.grabCooldown > 0) cursor.grabCooldown = Math.max(0, cursor.grabCooldown - clampedDt);
  if (cursor.windowCooldown > 0) cursor.windowCooldown = Math.max(0, cursor.windowCooldown - clampedDt);
  if (cursor.startTrapCooldown > 0) cursor.startTrapCooldown = Math.max(0, cursor.startTrapCooldown - clampedDt);
  if (cursor.drawCooldown > 0) cursor.drawCooldown = Math.max(0, cursor.drawCooldown - clampedDt);
  if (cursor.smashCooldown > 0) cursor.smashCooldown = Math.max(0, cursor.smashCooldown - clampedDt);
  if (cursor.stunTimer > 0) cursor.stunTimer = Math.max(0, cursor.stunTimer - clampedDt);

  for (let i = cursor.ripples.length - 1; i >= 0; i--) {
    cursor.ripples[i].life += clampedDt;
    if (cursor.ripples[i].life >= cursor.ripples[i].maxLife) {
      cursor.ripples.splice(i, 1);
    }
  }

  const pPelvis = player.points.pelvis;
  const solidRects = getActiveSolidRects(world, clampedDt);
  const floorY = world.height - TASKBAR_HEIGHT;

  // Player melee / sword swing hitting Cursor directly (never interrupts active drawing inside Paint)
  const distCursorToPlayer = Math.hypot(cursor.x - pPelvis.x, cursor.y - pPelvis.y);
  if (
    cursor.stunTimer <= 0 &&
    cursor.mode !== 'drawing' &&
    cursor.mode !== 'drawMoveToPaint' &&
    ((player.swordSwingTimer > 0.05 && distCursorToPlayer < 58) ||
      (player.attackTimer > 0.05 && distCursorToPlayer < 42))
  ) {
    cursor.stunTimer = 0.52;
    cursor.vx = (cursor.x >= pPelvis.x ? 1 : -1) * 340;
    cursor.vy = -220;
    if (cursor.mode === 'grabCarry' || cursor.mode === 'windowSmash') {
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      player.cursorGrabbed = false;
    }
    addClickRipple(cursor, cursor.x, cursor.y, '#EF4444');
    events.impactX = cursor.x;
    events.impactY = cursor.y;
  }

  // --- CURSOR AI STATE MACHINE ---
  if (cursor.stunTimer > 0) {
    cursor.x = clamp(cursor.x + cursor.vx * clampedDt, 16, world.width - 16);
    cursor.y = clamp(cursor.y + cursor.vy * clampedDt, 32, floorY - 30);
    cursor.vx *= Math.pow(0.05, clampedDt);
    cursor.vy *= Math.pow(0.05, clampedDt);
  } else if (cursor.mode === 'stalk') {
    cursor.visual = 'pointer';
    player.cursorGrabbed = false;

    const hoverX = pPelvis.x + Math.sin(cursor.hoverPhase) * 105;
    const hoverY = clamp(
      pPelvis.y - 105 + Math.cos(cursor.hoverPhase * 1.4) * 24,
      64,
      world.height - TASKBAR_HEIGHT - 90
    );
    steerCursorToward(cursor, hoverX, hoverY, world, clampedDt, 560, 2200);

    if (cursor.decisionCooldown <= 0) {
      const edgeCheck = isPlayerNearWindowEdgeTrap(world, player);
      const smashWindow = chooseOpenWindowForSmash(world, player);
      const closedApps = world.apps.filter((a) => a.status === 'closed' || a.status === 'minimized');
      const activeCreatures = creatures.filter((c) => c.status === 'active');

      // 1. Open Start Menu trap if player is near Start zone
      if (isPlayerNearStartTrapZone(world, player) && cursor.startTrapCooldown <= 0) {
        cursor.mode = 'openStartTrap';
        cursor.modeTimer = 0;
      } else if (edgeCheck.nearEdge && smashWindow && cursor.windowCooldown <= 0 && Math.random() < 0.48) {
        // 2. With a controlled chance, grab an open window to crush player near screen edge
        cursor.mode = 'windowGrab';
        cursor.targetAppId = smashWindow.id;
        cursor.modeTimer = 0;
      } else if (
        cursor.drawCooldown <= 0 &&
        activeCreatures.length < 2 &&
        !creatures.some((c) => c.status === 'drawing')
      ) {
        // 3. Draw a live Black Swordsman step-by-step inside Paint
        cursor.mode = 'drawMoveToPaint';
        cursor.targetAppId = 'paint';
        cursor.modeTimer = 0;
      } else if (cursor.grabCooldown <= 0 && !player.cursorGrabbed) {
        // 5. Swoop down to grab player's legs and throw them
        cursor.mode = 'grabApproach';
        cursor.modeTimer = 0;
      } else if (closedApps.length > 0) {
        const nearPlayerApp =
          closedApps.find(
            (a) => Math.abs(a.taskbarRect.x + a.taskbarRect.width * 0.5 - pPelvis.x) < 160
          ) ?? closedApps[Math.floor(Math.random() * closedApps.length)];
        cursor.mode = 'openWindow';
        cursor.targetAppId = nearPlayerApp.id;
        cursor.modeTimer = 0;
      } else {
        cursor.decisionCooldown = 0.5;
      }
    }
  } else if (cursor.mode === 'openStartTrap') {
    cursor.visual = 'pointer';
    const sb = world.startMenu.buttonRect;
    const tx = sb.x + sb.width * 0.5;
    const ty = sb.y + sb.height * 0.5;
    const dist = steerCursorToward(cursor, tx, ty, world, clampedDt, 820, 3800);
    if (dist < 18) {
      addClickRipple(cursor, tx, ty, '#60A5FA');
      if (triggerStartMenuByCursor(world, true)) {
        events.toggledStartMenu = true;
      }
      cursor.startTrapCooldown = 5.5;
      cursor.mode = 'stalk';
      cursor.modeTimer = 0;
      cursor.decisionCooldown = 0.9;
    } else if (cursor.modeTimer > 2.2) {
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.5;
    }
  } else if (cursor.mode === 'openWindow') {
    cursor.visual = 'pointer';
    const app = world.apps.find((a) => a.id === cursor.targetAppId);
    if (!app || (app.status !== 'closed' && app.status !== 'minimized')) {
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.4;
    } else {
      const tx = app.taskbarRect.x + app.taskbarRect.width * 0.5;
      const ty = app.taskbarRect.y + app.taskbarRect.height * 0.5;
      const dist = steerCursorToward(cursor, tx, ty, world, clampedDt, 760, 3400);
      if (dist < 18) {
        addClickRipple(cursor, tx, ty, app.accent);
        if (openAppFromStickman(world, app.id)) {
          events.openedAppId = app.id;
        }
        cursor.mode = 'stalk';
        cursor.modeTimer = 0;
        cursor.decisionCooldown = 0.95;
      } else if (cursor.modeTimer > 2.4) {
        cursor.mode = 'stalk';
        cursor.decisionCooldown = 0.5;
      }
    }
  } else if (cursor.mode === 'grabApproach') {
    cursor.visual = 'pointer';
    const dL = Math.hypot(player.points.lFoot.x - cursor.x, player.points.lFoot.y - cursor.y);
    const dR = Math.hypot(player.points.rFoot.x - cursor.x, player.points.rFoot.y - cursor.y);
    const limbKey: 'lFoot' | 'rFoot' = dL <= dR ? 'lFoot' : 'rFoot';
    const limbPt = player.points[limbKey];

    const dist = steerCursorToward(cursor, limbPt.x, limbPt.y, world, clampedDt, 740, 3400);
    if (dist < 28 && player.dashTimer <= 0 && player.hurtTimer <= 0) {
      cursor.mode = 'grabCarry';
      cursor.visual = 'grab';
      cursor.grabbedLimb = limbKey;
      cursor.grabHoldTime = 0;
      cursor.modeTimer = 0;
      player.cursorGrabbed = true;
      player.wallClingSide = 0;
      player.wallClingTimer = 0;
      player.grounded = false;
      const throwRight = pPelvis.x < world.width * 0.5;
      cursor.throwTargetX = throwRight ? world.width * 0.78 : world.width * 0.22;
      cursor.throwTargetY = clamp(world.height * 0.3, 70, world.height - 260);
      addClickRipple(cursor, limbPt.x, limbPt.y, '#F97316');
      events.grabbedPlayer = true;
      events.impactX = limbPt.x;
      events.impactY = limbPt.y;
    } else if (cursor.modeTimer > 2.1) {
      cursor.mode = 'stalk';
      cursor.grabCooldown = 2.0;
      cursor.decisionCooldown = 0.5;
    }
  } else if (cursor.mode === 'grabCarry') {
    cursor.visual = 'grab';
    cursor.grabHoldTime += clampedDt;
    player.cursorGrabbed = true;

    const liftY = clamp(cursor.throwTargetY, 70, world.height - TASKBAR_HEIGHT - 120);
    steerCursorToward(cursor, cursor.throwTargetX, liftY, world, clampedDt, 690, 3200);

    const grabbedPt = player.points[cursor.grabbedLimb];
    const pullDx = clamp(cursor.x - grabbedPt.x, -26, 26);
    const pullDy = clamp(cursor.y - grabbedPt.y, -26, 26);
    const allKeys = Object.keys(player.points) as Array<keyof typeof player.points>;
    for (const k of allKeys) {
      const weight = k === cursor.grabbedLimb ? 0.92 : 0.72;
      player.points[k].x += pullDx * weight;
      player.points[k].y += pullDy * weight;
      player.points[k].prevX = player.points[k].x;
      player.points[k].prevY = player.points[k].y;
    }
    resolveStickmanWorldNow(player, world, clampedDt);

    if (cursor.grabHoldTime >= 0.44) {
      const throwDir = cursor.throwTargetX >= pPelvis.x ? 1 : -1;
      const throwVx = throwDir * 720;
      const throwVy = -420;
      launchStickmanWithVelocity(player, throwVx, throwVy, clampedDt, true);
      player.cursorGrabbed = false;
      addClickRipple(cursor, cursor.x, cursor.y, '#EF4444');
      events.threwPlayer = true;
      events.impactX = cursor.x;
      events.impactY = cursor.y;

      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabCooldown = 3.4;
      cursor.decisionCooldown = 1.0;
      cursor.modeTimer = 0;
    }
  } else if (cursor.mode === 'windowGrab') {
    cursor.visual = 'pointer';
    const app = world.apps.find((a) => a.id === cursor.targetAppId);
    if (!app || app.status !== 'open') {
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.4;
    } else {
      const gripX = app.currentRect.x + app.currentRect.width * 0.5;
      const gripY = app.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
      const dist = steerCursorToward(cursor, gripX, gripY, world, clampedDt, 780, 3600);
      if (dist < 24) {
        const edgeCheck = isPlayerNearWindowEdgeTrap(world, player);
        if (!edgeCheck.nearEdge) {
          cursor.mode = 'stalk';
          cursor.decisionCooldown = 0.5;
        } else {
          cursor.smashDirection = edgeCheck.edgeSide;
          cursor.smashCount = 0;
          cursor.smashMaxRepeats = 3;
          cursor.smashCooldown = 0;
          cursor.mode = 'windowSmash';
          cursor.visual = 'grab';
          cursor.modeTimer = 0;
          addClickRipple(cursor, gripX, gripY, app.accent);
        }
      } else if (cursor.modeTimer > 2.2) {
        cursor.mode = 'stalk';
        cursor.decisionCooldown = 0.5;
      }
    }
  } else if (cursor.mode === 'windowSmash') {
    cursor.visual = 'grab';
    const app = world.apps.find((a) => a.id === cursor.targetAppId);
    if (!app || app.status !== 'open') {
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.decisionCooldown = 0.4;
    } else {
      const r = app.currentRect;
      const dir = cursor.smashDirection;
      const playerOnAttackSide =
        dir === -1 ? pPelvis.x <= r.x + r.width * 0.5 : pPelvis.x >= r.x + r.width * 0.5;
      const playerNearTargetEdge =
        (dir === -1 && pPelvis.x < 130) || (dir === 1 && pPelvis.x > world.width - 130);

      const minLeftX = playerOnAttackSide && playerNearTargetEdge ? 28 : 10;
      const maxRightEdgeX =
        playerOnAttackSide && playerNearTargetEdge ? world.width - 28 : world.width - 10;

      const desiredX =
        dir === -1
          ? Math.max(minLeftX, pPelvis.x - 42)
          : Math.min(maxRightEdgeX - r.width, pPelvis.x - r.width + 42);
      const desiredY = clamp(
        pPelvis.y - r.height * 0.52,
        10,
        Math.max(10, world.height - TASKBAR_HEIGHT - r.height - 6)
      );

      const moveRes = moveWindowByCursor(world, app.id, desiredX, desiredY, clampedDt, 820);
      cursor.x = app.currentRect.x + app.currentRect.width * 0.5;
      cursor.y = app.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;

      resolveStickmanWorldNow(player, world, clampedDt);

      const nr = app.currentRect;
      const vertAligned =
        player.points.pelvis.y > nr.y - 14 && player.points.head.y < nr.y + nr.height + 14;
      const attackFaceDist =
        dir === -1
          ? Math.abs(pPelvis.x - (nr.x - pPelvis.radius))
          : Math.abs(pPelvis.x - (nr.x + nr.width + pPelvis.radius));
      const touchingLeftScreenEdge =
        player.points.head.x <= 6 + player.points.head.radius + 14 ||
        pPelvis.x <= 6 + pPelvis.radius + 14;
      const touchingRightScreenEdge =
        player.points.head.x >= world.width - 6 - player.points.head.radius - 14 ||
        pPelvis.x >= world.width - 6 - pPelvis.radius - 14;
      const isPinnedAtEdge =
        (dir === -1 && touchingLeftScreenEdge) || (dir === 1 && touchingRightScreenEdge);

      if (vertAligned && attackFaceDist < 24 && cursor.smashCooldown <= 0 && isPinnedAtEdge) {
        cursor.smashCooldown = 0.25;
        cursor.smashCount += 1;
        player.squashX = 0.62;
        player.squashY = 1.36;
        if (player.invulnTimer <= 0) {
          player.hp = Math.max(0, player.hp - 12);
          player.hurtTimer = 0.22;
          player.hurtFlash = 1.0;
          player.invulnTimer = 0.42;
        }
        events.crushedAtEdge = true;
        events.impactX = pPelvis.x;
        events.impactY = pPelvis.y;
        addClickRipple(cursor, pPelvis.x, pPelvis.y, '#EF4444');
        cursor.mode = 'windowWindup';
        cursor.modeTimer = 0;
      } else if (
        cursor.modeTimer > 1.35 ||
        (Math.abs(moveRes.dx) < 0.2 && cursor.modeTimer > 0.32)
      ) {
        if (isPinnedAtEdge && cursor.smashCount < cursor.smashMaxRepeats) {
          cursor.mode = 'windowWindup';
          cursor.modeTimer = 0;
        } else {
          cursor.mode = 'stalk';
          cursor.visual = 'pointer';
          cursor.windowCooldown = 3.2;
          cursor.decisionCooldown = 0.85;
        }
      }
    }
  } else if (cursor.mode === 'windowWindup') {
    cursor.visual = 'grab';
    const app = world.apps.find((a) => a.id === cursor.targetAppId);
    if (!app || app.status !== 'open') {
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.decisionCooldown = 0.4;
    } else {
      const r = app.currentRect;
      const pullBackX = r.x - cursor.smashDirection * 115;
      moveWindowByCursor(world, app.id, pullBackX, r.y, clampedDt, 640);
      cursor.x = app.currentRect.x + app.currentRect.width * 0.5;
      cursor.y = app.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
      resolveStickmanWorldNow(player, world, clampedDt);

      if (cursor.modeTimer >= 0.28) {
        const edgeCheck = isPlayerNearWindowEdgeTrap(world, player);
        const playerEscaped =
          !edgeCheck.nearEdge ||
          edgeCheck.edgeSide !== cursor.smashDirection ||
          pPelvis.y < app.currentRect.y - 26;

        if (!playerEscaped && cursor.smashCount < cursor.smashMaxRepeats) {
          cursor.mode = 'windowSmash';
          cursor.modeTimer = 0;
        } else {
          cursor.mode = 'stalk';
          cursor.visual = 'pointer';
          cursor.windowCooldown = 3.6;
          cursor.decisionCooldown = 0.9;
          cursor.modeTimer = 0;
        }
      }
    }
  } else if (cursor.mode === 'clearPaintBlocker') {
    const paint = world.apps.find((a) => a.id === 'paint');
    const blocker = world.apps.find((a) => a.id === cursor.targetAppId);
    if (!paint || paint.status !== 'open' || !blocker || blocker.status !== 'open') {
      cursor.mode = 'drawMoveToPaint';
      cursor.targetAppId = 'paint';
      cursor.modeTimer = 0;
    } else {
      const pr = paint.currentRect;
      const br = blocker.currentRect;
      const stillOverlaps =
        br.x < pr.x + pr.width + 12 &&
        br.x + br.width > pr.x - 12 &&
        br.y < pr.y + pr.height + 12 &&
        br.y + br.height > pr.y - 12;

      if (!stillOverlaps || cursor.modeTimer > 1.6) {
        cursor.visual = 'pointer';
        cursor.mode = 'drawMoveToPaint';
        cursor.targetAppId = 'paint';
        cursor.modeTimer = 0;
      } else {
        const gripX = br.x + br.width * 0.5;
        const gripY = br.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
        const distToGrip = Math.hypot(cursor.x - gripX, cursor.y - gripY);
        if (cursor.visual !== 'grab' && distToGrip > 26) {
          cursor.visual = 'pointer';
          steerCursorToward(cursor, gripX, gripY, world, clampedDt, 880, 3800);
        } else {
          if (cursor.visual !== 'grab') {
            cursor.visual = 'grab';
            addClickRipple(cursor, gripX, gripY, blocker.accent);
          }
          // Drag blocker to whichever side of Paint has more free space
          const spaceLeft = pr.x;
          const spaceRight = world.width - (pr.x + pr.width);
          const targetX =
            spaceLeft >= spaceRight
              ? Math.max(12, pr.x - br.width - 24)
              : Math.min(world.width - br.width - 12, pr.x + pr.width + 24);
          moveWindowByCursor(world, blocker.id, targetX, br.y, clampedDt, 760);
          cursor.x = blocker.currentRect.x + blocker.currentRect.width * 0.5;
          cursor.y = blocker.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
          resolveStickmanWorldNow(player, world, clampedDt);
        }
      }
    }
  } else if (cursor.mode === 'drawMoveToPaint') {
    const paint = world.apps.find((a) => a.id === 'paint')!;
    if (paint.status === 'closed' || paint.status === 'minimized') {
      cursor.visual = 'pointer';
      const tx = paint.taskbarRect.x + paint.taskbarRect.width * 0.5;
      const ty = paint.taskbarRect.y + paint.taskbarRect.height * 0.5;
      const dist = steerCursorToward(cursor, tx, ty, world, clampedDt, 900, 4000);
      if (dist < 18) {
        addClickRipple(cursor, tx, ty, paint.accent);
        if (openAppFromStickman(world, 'paint')) {
          events.openedAppId = 'paint';
          cursor.modeTimer = 0;
        }
      } else if (cursor.modeTimer > 2.5) {
        cursor.mode = 'stalk';
        cursor.decisionCooldown = 0.5;
      }
    } else if (paint.status === 'opening') {
      cursor.visual = 'pointer';
      const { cx, cy } = getPaintCanvasCenter(paint);
      steerCursorToward(cursor, cx, cy, world, clampedDt, 880, 3800);
      cursor.modeTimer = 0;
    } else if (paint.status === 'open') {
      const pr = paint.currentRect;
      const blocker = world.apps.find((other) => {
        if (other.id === 'paint' || other.status !== 'open') return false;
        const br = other.currentRect;
        return (
          br.x < pr.x + pr.width + 8 &&
          br.x + br.width > pr.x - 8 &&
          br.y < pr.y + pr.height + 8 &&
          br.y + br.height > pr.y - 8
        );
      });
      if (blocker) {
        cursor.mode = 'clearPaintBlocker';
        cursor.targetAppId = blocker.id;
        cursor.visual = 'pointer';
        cursor.modeTimer = 0;
      } else {
        cursor.visual = 'pen';
        const { cx, cy } = getPaintCanvasCenter(paint);
        const dist = steerCursorToward(cursor, cx, cy, world, clampedDt, 900, 4000);
        if (dist < 22) {
          const nextKind: DrawnCreatureKind =
            cursor.preferredDrawKind === 'blackSwordsman' ? 'inkHound' : 'blackSwordsman';
          const drawKind: DrawnCreatureKind =
            creatures.length === 0 && Math.random() < 0.55 ? 'blackSwordsman' : nextKind;
          const creature = createSketchCreatureInPaint(paint, drawKind);
          creatures.push(creature);
          cursor.activeCreatureId = creature.id;
          cursor.preferredDrawKind = drawKind;
          cursor.mode = 'drawing';
          cursor.modeTimer = 0;
          events.startedDrawing = true;
        } else if (cursor.modeTimer > 2.4) {
          cursor.mode = 'stalk';
          cursor.decisionCooldown = 0.5;
        }
      }
    } else {
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.4;
    }
  } else if (cursor.mode === 'drawing') {
    cursor.visual = 'pen';
    const paint = world.apps.find((a) => a.id === 'paint')!;
    const creature = creatures.find((c) => c.id === cursor.activeCreatureId && c.status === 'drawing');

    if (!creature) {
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.decisionCooldown = 0.6;
    } else {
      if (paint.status === 'open') {
        const { cx, cy } = getPaintCanvasCenter(paint);
        for (let i = 0; i < creature.points.length; i++) {
          creature.points[i].x = cx + creature.localOffsets[i].dx;
          creature.points[i].y = cy + creature.localOffsets[i].dy;
          creature.points[i].prevX = creature.points[i].x;
          creature.points[i].prevY = creature.points[i].y;
        }
      }

      // Cursor stops drawing ONLY when the player closes the Paint window via its X button
      const closedPaint = paint.status === 'closing' || paint.status === 'closed';
      const minimizedPaint = paint.status === 'minimizing' || paint.status === 'minimized';

      if (closedPaint || minimizedPaint) {
        // Never make enemies disappear when drawing is interrupted or stopped: awaken whatever was drawn
        awakenDrawnCreature(creature, player);
        events.interruptedDrawing = true;
        events.awakenedCreature = true;
        const core = getCreatureCorePoint(creature);
        events.impactX = core.x;
        events.impactY = core.y;
        addClickRipple(cursor, cursor.x, cursor.y, '#FB923C');

        cursor.mode = 'stalk';
        cursor.visual = 'pointer';
        cursor.activeCreatureId = null;
        cursor.drawCooldown = closedPaint ? 6.0 : 4.2;
        cursor.decisionCooldown = 0.8;
        cursor.modeTimer = 0;
      } else {
        const step = creature.steps[creature.completedSteps];
        if (!step) {
          awakenDrawnCreature(creature, player);
          events.awakenedCreature = true;
          const core = getCreatureCorePoint(creature);
          events.impactX = core.x;
          events.impactY = core.y;

          cursor.mode = 'stalk';
          cursor.visual = 'pointer';
          cursor.activeCreatureId = null;
          cursor.drawCooldown = 7.5;
          cursor.decisionCooldown = 0.9;
        } else {
          creature.stepProgress += clampedDt / Math.max(0.08, step.strokeDuration);
          const t = clamp(creature.stepProgress, 0, 1);
          if (step.kind === 'circle') {
            creature.headProgress = t;
          }
          const penTarget = getCursorStrokePosition(creature, step, t);
          steerCursorToward(cursor, penTarget.x, penTarget.y, world, clampedDt, 760, 4200);

          if (creature.stepProgress >= 1) {
            finalizeCreatureStep(creature, creature.completedSteps);
            creature.completedSteps += 1;
            creature.stepProgress = 0;
            events.completedStep = true;

            if (creature.completedSteps >= creature.steps.length) {
              awakenDrawnCreature(creature, player);
              events.awakenedCreature = true;
              const core = getCreatureCorePoint(creature);
              events.impactX = core.x;
              events.impactY = core.y;
              addClickRipple(cursor, penTarget.x, penTarget.y, creature.color);

              cursor.mode = 'stalk';
              cursor.visual = 'pointer';
              cursor.activeCreatureId = null;
              cursor.drawCooldown = 7.5;
              cursor.decisionCooldown = 1.0;
            }
          }
        }
      }
    }
  }

  // Record smooth cursor trail
  cursor.trail.push({ x: cursor.x, y: cursor.y, alpha: 0.45 });
  if (cursor.trail.length > 7) cursor.trail.shift();
  for (let i = cursor.trail.length - 1; i >= 0; i--) {
    cursor.trail[i].alpha -= clampedDt * 2.8;
    if (cursor.trail[i].alpha <= 0) cursor.trail.splice(i, 1);
  }

  // --- BEND-AND-REACH SWORD PICKUP & AUTO/DIRECTED THROW ---
  const swordCtrl: SwordControlInput =
    typeof pickThrowInput === 'boolean'
      ? { pressed: pickThrowInput, held: false, released: false, chargeTime: 0 }
      : pickThrowInput;

  const canUseSwordCtrl = player.hurtTimer <= 0 && !player.cursorGrabbed;
  const HOLD_AIM_THRESHOLD = 0.16;

  // Complete ongoing bend-and-reach sword pickup when hand reaches the sword
  if (!player.hasSword && player.swordPickupReach && player.swordPickupReach.active) {
    const reach = player.swordPickupReach;
    const swIdx = cursor.droppedSwords.findIndex((s) => s.id === reach.swordId);
    if (swIdx < 0 || !canUseSwordCtrl) {
      player.swordPickupReach = null;
    } else {
      const sw = cursor.droppedSwords[swIdx];
      reach.targetX = sw.x;
      reach.targetY = sw.y;
      if (!reach.picked && reach.elapsed >= reach.duration * 0.45) {
        reach.picked = true;
        player.hasSword = true;
        events.pickedUpSword = true;
        events.impactX = sw.x;
        events.impactY = sw.y;
        cursor.droppedSwords.splice(swIdx, 1);
      }
    }
  }

  if (canUseSwordCtrl) {
    if (!player.hasSword) {
      player.swordThrowAiming = false;
      if (swordCtrl.pressed && !(player.swordPickupReach && player.swordPickupReach.active)) {
        let bestIdx = -1;
        let bestDist = 64;
        const footMidX = (player.points.lFoot.x + player.points.rFoot.x) * 0.5;
        const footMidY = Math.max(player.points.lFoot.y, player.points.rFoot.y);
        for (let i = 0; i < cursor.droppedSwords.length; i++) {
          const sw = cursor.droppedSwords[i];
          const dPelvis = Math.hypot(sw.x - pPelvis.x, sw.y - (pPelvis.y + 8));
          const dFoot = Math.hypot(sw.x - footMidX, sw.y - footMidY);
          const d = Math.min(dPelvis, dFoot);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          const picked = cursor.droppedSwords[bestIdx];
          player.facing = picked.x >= pPelvis.x ? 1 : -1;
          player.swordPickupReach = {
            active: true,
            swordId: picked.id,
            side: picked.x >= pPelvis.x ? 'right' : 'left',
            targetX: picked.x,
            targetY: picked.y,
            elapsed: 0,
            duration: 0.22,
            picked: false,
          };
        }
      }
    } else {
      // Holding Black Sword: track hold-to-aim vs quick-tap auto-target throw
      const holdTime = swordCtrl.chargeTime ?? 0;
      const rawAimX = swordCtrl.aimX ?? 0;
      const rawAimY = swordCtrl.aimY ?? 0;
      const hasExplicitAim = Math.hypot(rawAimX, rawAimY) > 0.1;

      if (swordCtrl.held && holdTime >= HOLD_AIM_THRESHOLD) {
        player.swordThrowAiming = true;
        if (hasExplicitAim) {
          const mag = Math.hypot(rawAimX, rawAimY);
          player.swordThrowAimX = rawAimX / mag;
          player.swordThrowAimY = rawAimY / mag;
          if (Math.abs(player.swordThrowAimX) > 0.15) {
            player.facing = player.swordThrowAimX > 0 ? 1 : -1;
          }
        } else {
          player.swordThrowAimX = player.facing;
          player.swordThrowAimY = 0;
        }
      } else if (!swordCtrl.held) {
        player.swordThrowAiming = false;
      }

      // Hold-only throw: quick tap does not throw the sword
      const shouldThrow =
        typeof pickThrowInput === 'boolean'
          ? false
          : Boolean(swordCtrl.released) && holdTime >= HOLD_AIM_THRESHOLD;

      if (shouldThrow) {
        player.swordThrowAiming = false;
        const handPt = player.facing === 1 ? player.points.rHand : player.points.lHand;
        const spawnX = handPt.x + player.facing * 10;
        const spawnY = handPt.y - 2;
        const throwSpeed = 960;

        // Match exact aimed direction from hold-aim without arbitrary upward drift
        let dirX: number = player.swordThrowAimX;
        let dirY: number = player.swordThrowAimY;
        const aimMag = Math.hypot(dirX, dirY);
        if (aimMag > 0.05) {
          dirX /= aimMag;
          dirY /= aimMag;
        } else {
          dirX = player.facing;
          dirY = 0;
        }

        if (Math.abs(dirX) > 0.12) {
          player.facing = dirX >= 0 ? 1 : -1;
        }
        player.swordThrowAimX = dirX;
        player.swordThrowAimY = dirY;
        player.hasSword = false;
        player.swordSwingTimer = 0;
        player.swordSwingCooldown = 0;
        player.swordThrowAnimTimer = 0.18;

        const vx = dirX * throwSpeed;
        const vy = dirY * throwSpeed;
        spawnDroppedSword(cursor, spawnX, spawnY, vx, vy, Math.atan2(vy, vx), true);
        events.threwSword = true;
        events.impactX = spawnX;
        events.impactY = spawnY;
      }
    }
  } else {
    player.swordThrowAiming = false;
  }

  // --- STEP DROPPED & THROWN BLACK SWORDS (MANUAL PICKUP ONLY) ---
  for (let i = cursor.droppedSwords.length - 1; i >= 0; i--) {
    const sw = cursor.droppedSwords[i];
    sw.glowPhase += clampedDt * 5;
    if (sw.hitCooldown && sw.hitCooldown > 0) {
      sw.hitCooldown = Math.max(0, sw.hitCooldown - clampedDt);
    }

    // Drop again if the window beneath a resting sword moved away or closed
    if (sw.grounded && sw.y < floorY - 8) {
      const stillSupported = solidRects.some(
        (rect) =>
          sw.x >= rect.x + 4 &&
          sw.x <= rect.x + rect.width - 4 &&
          Math.abs(sw.y - (rect.y - 4)) <= 10
      );
      if (!stillSupported) {
        sw.grounded = false;
      }
    }

    if (!sw.grounded) {
      const isThrown = Boolean(sw.thrownByPlayer);
      sw.vy += GRAVITY * (isThrown ? 0.04 : 0.72) * clampedDt;
      const nextX = sw.x + sw.vx * clampedDt;
      if (nextX <= 18) {
        sw.x = 18;
        sw.vx = Math.abs(sw.vx) * 0.42;
        sw.thrownByPlayer = false;
      } else if (nextX >= world.width - 18) {
        sw.x = world.width - 18;
        sw.vx = -Math.abs(sw.vx) * 0.42;
        sw.thrownByPlayer = false;
      } else {
        sw.x = nextX;
      }
      sw.y += sw.vy * clampedDt;
      if (sw.y < 14) {
        sw.y = 14;
        sw.vy = Math.abs(sw.vy) * 0.4;
        sw.thrownByPlayer = false;
      }
      sw.angle += (sw.vx >= 0 ? 1 : -1) * (isThrown ? 18 : 4) * clampedDt;

      // Thrown sword hits active creatures
      if (sw.thrownByPlayer && (sw.hitCooldown ?? 0) <= 0) {
        let hitSomething = false;
        for (let ci = creatures.length - 1; ci >= 0; ci--) {
          const c = creatures[ci];
          if (c.status !== 'active') continue;
          const core = getCreatureCorePoint(c);
          let minD = Math.hypot(sw.x - core.x, sw.y - core.y);
          for (let pi = 0; pi < c.points.length; pi++) {
            if (!c.drawnPointMask[pi]) continue;
            const dPt = Math.hypot(sw.x - c.points[pi].x, sw.y - c.points[pi].y);
            if (dPt < minD) minD = dPt;
          }
          if (minD < 36) {
            const subDt = clampedDt / 3;
            const pushDir: -1 | 1 = sw.vx >= 0 ? 1 : -1;
            c.hp -= 42;
            c.hitFlash = 1;
            for (let pi = 0; pi < c.points.length; pi++) {
              if (!c.drawnPointMask[pi]) continue;
              c.points[pi].prevX = c.points[pi].x - pushDir * 380 * subDt;
              c.points[pi].prevY = c.points[pi].y + 220 * subDt;
            }
            events.playerHitCreature = true;
            events.impactX = sw.x;
            events.impactY = sw.y;
            if (c.hp <= 0) {
              events.creatureDispelled = true;
              if (c.kind === 'blackSwordsman' && c.hasSword) {
                const dropPt = c.drawnPointMask[7] ? c.points[7] : core;
                spawnDroppedSword(
                  cursor,
                  dropPt.x,
                  dropPt.y - 6,
                  -pushDir * 75,
                  -220,
                  pushDir * 0.35,
                  false
                );
              }
              creatures.splice(ci, 1);
            }
            sw.vx = -sw.vx * 0.35;
            sw.vy = -200;
            sw.thrownByPlayer = false;
            sw.hitCooldown = 0.25;
            hitSomething = true;
            break;
          }
        }

        // Thrown sword hitting Cursor directly (does NOT interrupt drawing inside Paint)
        if (
          !hitSomething &&
          cursor.stunTimer <= 0 &&
          cursor.mode !== 'drawing' &&
          cursor.mode !== 'drawMoveToPaint' &&
          Math.hypot(sw.x - cursor.x, sw.y - cursor.y) < 34
        ) {
          cursor.stunTimer = 0.65;
          cursor.vx = (sw.vx >= 0 ? 1 : -1) * 380;
          cursor.vy = -240;
          if (cursor.mode === 'grabCarry' || cursor.mode === 'windowSmash') {
            cursor.mode = 'stalk';
            cursor.visual = 'pointer';
            player.cursorGrabbed = false;
          }
          addClickRipple(cursor, cursor.x, cursor.y, '#EF4444');
          events.impactX = cursor.x;
          events.impactY = cursor.y;
          sw.vx = -sw.vx * 0.32;
          sw.vy = -190;
          sw.thrownByPlayer = false;
          sw.hitCooldown = 0.25;
        }
      }

      // Land on open window top surface or bounce off window sides
      for (const rect of solidRects) {
        if (
          sw.x >= rect.x + 6 &&
          sw.x <= rect.x + rect.width - 6 &&
          sw.y >= rect.y - 6 &&
          sw.y <= rect.y + 16 &&
          sw.vy >= 0
        ) {
          sw.y = rect.y - 4;
          sw.vy = 0;
          sw.vx = 0;
          sw.angle = 0.12;
          sw.grounded = true;
          sw.thrownByPlayer = false;
          break;
        }
        if (
          sw.x >= rect.x - 6 &&
          sw.x <= rect.x + rect.width + 6 &&
          sw.y > rect.y + 8 &&
          sw.y <= rect.y + rect.height + 6
        ) {
          const winMidX = rect.x + rect.width * 0.5;
          sw.x = sw.x < winMidX ? rect.x - 8 : rect.x + rect.width + 8;
          sw.vx = (sw.x < winMidX ? -1 : 1) * Math.max(85, Math.abs(sw.vx) * 0.35);
          sw.vy = Math.min(sw.vy, -90);
          sw.thrownByPlayer = false;
          break;
        }
      }
      // Or land on taskbar floor
      if (!sw.grounded && sw.y >= floorY - 4) {
        sw.y = floorY - 4;
        sw.vy = 0;
        sw.vx = 0;
        sw.angle = 0.12;
        sw.grounded = true;
        sw.thrownByPlayer = false;
      }
    }
  }

  // --- STEP ALL ACTIVE DRAWN CREATURES ---
  for (let i = creatures.length - 1; i >= 0; i--) {
    const c = creatures[i];
    if (c.status === 'active') {
      const alive = stepActiveDrawnCreature(c, cursor, world, player, clampedDt, events);
      if (!alive) {
        creatures.splice(i, 1);
      }
    }
  }

  return events;
}
