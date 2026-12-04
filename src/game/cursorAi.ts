import {
  stickmanIdToCharacterId,
  stickmanIdToStageCharacterId,
} from './characterState';
import {
  bringWindowToFront,
  closeAppFromStickman,
  closeContextMenu,
  getActiveSolidRects,
  getAppsInZOrder,
  isPointOccludedByFrontWindow,
  isRectPointOccludedInSolids,
  minimizeAppFromStickman,
  moveWindowByCursor,
  openAppFromStickman,
  openContextMenu,
  pointInRect,
  TASKBAR_HEIGHT,
  toggleMaximizeAppFromStickman,
  triggerStartMenuByCursor,
  updateAppCurrentRect,
  updateContextMenuHover,
  WINDOW_TITLEBAR_HEIGHT,
} from './desktopState';
import {
  buildCreatureNavSurfaces,
  computeCreatureSpread,
  planCreatureRoute,
} from './creatureNav';
import {
  clampStickmanToViewport,
  GRAVITY,
  launchStickmanWithVelocity,
  resolvePointAgainstRect,
  resolveStickmanWorldNow,
  SCREEN_MARGIN,
} from './physics';
import {
  applyPaintSizeSliderAtWorldX,
  computePaintLayout,
  erasePaintCanvasPixelsAt,
  findNextPaintInkClusterInWorldRect,
  getActivePaintSize,
  getPaintThicknessSliderGeometry,
  restorePaintThicknessIfNoActiveReinforcedBox,
  setActivePaintSize,
  syncPickerFromColor,
} from './paintEngine';
import {
  buildCurvedLiftPlan,
  canKidnappedPlayerHitCursor,
  computeTightenedTrapRect as computeKidnapTightenedTrapRect,
  curvedLiftTimeToParam,
  evaluateCurvedLiftPosition,
  findRecycleBinBlockerWindow,
  getPaintDrawingWindowBounds,
  getTrapBoxHandleCoords,
  isCursorInKidnapLockoutSequence,
  isStickmanFreeForKidnap,
  isStickmanInsidePaintWindow,
  isStickmanProtectedByHiddenPaintTrap,
  isStickmanTrappedInPaint,
} from './cursorKidnap';
import {
  AppId,
  ContextMenuOptionId,
  CursorEnemyState,
  CursorTaskEntry,
  DesktopWorld,
  DrawnCreatureKind,
  DrawnCreatureState,
  DrawnCreatureStep,
  DroppedSword,
  PaintTrapBoxState,
  Stickman,
  TaskbarApp,
  TrapBoxHandle,
  VerletPoint,
} from './types';
import { getOpenWindowSurfaces, INNER_FLOOR_INSET, resolveInsideWindowId } from './windowLayers';

let nextCreatureId = 1;
let nextSwordId = 1;
let nextTrapBoxId = 1;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function clampCreatureToViewport(
  creature: DrawnCreatureState,
  worldWidth: number,
  worldHeight: number
): void {
  if (worldWidth <= 0 || worldHeight <= 0) return;
  const floorY = worldHeight - TASKBAR_HEIGHT;
  for (let i = 0; i < creature.points.length; i++) {
    const pt = creature.points[i];
    const r = pt.radius || 4.5;
    const minX = Math.min(worldWidth * 0.5, SCREEN_MARGIN + r);
    const maxX = Math.max(minX, worldWidth - SCREEN_MARGIN - r);
    const minY = Math.min(worldHeight * 0.5, SCREEN_MARGIN + r);
    const maxY = Math.max(minY, Math.min(floorY, worldHeight - SCREEN_MARGIN) - r);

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

export function clampSwordToViewport(
  sw: DroppedSword,
  worldWidth: number,
  worldHeight: number
): void {
  if (worldWidth <= 0 || worldHeight <= 0) return;
  const floorY = worldHeight - TASKBAR_HEIGHT;
  const minX = Math.min(worldWidth * 0.5, 18);
  const maxX = Math.max(minX, worldWidth - 18);
  const minY = Math.min(worldHeight * 0.5, 14);
  const maxY = Math.max(minY, floorY - 4);
  if (sw.x < minX) {
    sw.x = minX;
    if (sw.vx < 0) sw.vx = 0;
  } else if (sw.x > maxX) {
    sw.x = maxX;
    if (sw.vx > 0) sw.vx = 0;
  }
  if (sw.y < minY) {
    sw.y = minY;
    if (sw.vy < 0) sw.vy = 0;
  } else if (sw.y > maxY) {
    sw.y = maxY;
    if (sw.vy > 0) sw.vy = 0;
  }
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
    binCooldown: 3.5,
    targetStickmanId: null,
    distractedTargetId: null,
    distractedTimer: 0,
    menuHoverTimer: 0,
    grabReachProgress: 0,
    drawSequenceCount: 0,
    paintTrapCooldown: 2.5,
    paintTrapTotalCount: 0,
    activeTrapBoxId: null,
    trapTargetStickmanId: null,
    trapWantReinforced: false,
    trapEdgeSide: -1,
    trapSlammedAtEdge: false,
    drawEscalationStage: 0,
    pendingPaintColor: null,
    pendingDrawYOffset: 0,
    postTrapResumeDraw: false,
    selectionCageCooldown: 0,
    drawBrushSelected: false,
    trapRectSelected: false,
    paintEdgeDragging: false,
    spinAngle: 0,
    grabAttemptDefenseCount: 0,
    grabAttemptTargetId: null,
    grabAttemptCooldown: 0,
    grabAttemptDecayTimer: 0,
    kidnapLockTargetId: null,
    kidnapLiftPlan: null,
    kidnapLiftProgress: 0,
    kidnapTossTimer: 0,
    spinStartAngle: 0,
    spinStartRadius: 0,
    cleaningTargetArea: false,
    activeTask: null,
    taskQueue: [],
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

function getPaintCanvasCenter(
  paintApp: TaskbarApp,
  yOffset = 0
): { cx: number; cy: number; scale: number } {
  const r = paintApp.currentRect;
  const bodyTop = r.y + WINDOW_TITLEBAR_HEIGHT;
  const bodyH = Math.max(60, r.height - WINDOW_TITLEBAR_HEIGHT);
  const availW = Math.max(80, r.width - 52);
  const cx = r.x + 42 + availW * 0.5;
  const cy = clamp(bodyTop + bodyH * 0.52 + yOffset, bodyTop + 34, r.y + r.height - 32);
  const scale = clamp(Math.min(availW / 96, bodyH / 88), 0.72, 1.08);
  return { cx, cy, scale };
}

function isStickmanEligibleForTrap(
  world: DesktopWorld,
  s: Stickman,
  requireInsidePaint = false
): boolean {
  if (
    s.eliminated ||
    s.trappedInBin ||
    s.cursorGrabbed ||
    world.selectionCages.some((c) => c.active && c.targetStickmanId === s.id) ||
    isStickmanTrappedInPaint(world, s.id)
  ) {
    return false;
  }
  if (requireInsidePaint && !isStickmanInsidePaintWindow(world, s)) {
    return false;
  }
  return true;
}

function hasActiveReinforcedPaintBox(world: DesktopWorld): boolean {
  return (world.paintTrapBoxes ?? []).some((b) => b.active && b.isReinforced);
}

function findPaintSwatchForColor(
  world: DesktopWorld,
  desiredHex: string
): { color: string; rect: { x: number; y: number; width: number; height: number } } | null {
  const swatches = world.paint.layout.swatchRects;
  if (!swatches || swatches.length === 0) return null;
  const upper = desiredHex.toUpperCase();
  const exact = swatches.find((sw) => sw.color.toUpperCase() === upper);
  if (exact) return exact;
  return swatches.find((sw) => sw.color.toUpperCase() !== '#FFFFFF') ?? swatches[0];
}

function computeDirectPaintTrapRect(
  world: DesktopWorld,
  target: Stickman
): { x: number; y: number; width: number; height: number; insideWindowId: AppId } | null {
  const bounds = getPaintDrawingWindowBounds(world);
  if (!bounds || !isStickmanInsidePaintWindow(world, target)) {
    return null;
  }
  const tPelvis = target.points.pelvis;
  const innerLeft = bounds.x + 2;
  const innerRight = bounds.x + bounds.width - 2;
  const innerTop = bounds.y + 2;
  const innerBottom = bounds.y + bounds.height - 2;
  const availW = Math.max(40, innerRight - innerLeft);
  const availH = Math.max(52, innerBottom - innerTop);

  const effW = Math.min(96, Math.max(Math.min(74, availW), Math.min(availW - 4, 96)));
  const effH = Math.min(104, Math.max(Math.min(82, availH), Math.min(availH - 4, 104)));
  const boxBottom =
    target.grounded && target.standingSurface?.appId === 'paint'
      ? clamp(target.standingSurface.surfaceY, innerTop + effH, innerBottom)
      : clamp(tPelvis.y + 44, innerTop + effH, innerBottom);
  const boxTop = Math.max(innerTop, boxBottom - effH);
  const boxX = clamp(
    tPelvis.x - effW * 0.5,
    innerLeft,
    Math.max(innerLeft, innerRight - effW)
  );
  return {
    x: boxX,
    y: boxTop,
    width: effW,
    height: Math.max(48, boxBottom - boxTop),
    insideWindowId: 'paint',
  };
}

function selectTrapTightenCorner(
  cursor: CursorEnemyState,
  box: PaintTrapBoxState
): TrapBoxHandle {
  if (cursor.trapGrabbedCorner) {
    return cursor.trapGrabbedCorner;
  }
  const handles: TrapBoxHandle[] = [
    'right',
    'left',
    'topRight',
    'bottomLeft',
    'topLeft',
    'bottomRight',
    'top',
    'bottom',
  ];
  const idx = Math.abs((cursor.paintTrapTotalCount ?? 0) + box.id) % handles.length;
  return handles[idx];
}

function pullStickmanByGrabbedLimb(
  cursor: CursorEnemyState,
  victim: Stickman,
  world: DesktopWorld,
  dt: number
): void {
  const grabbedPt = victim.points[cursor.grabbedLimb];
  const pullDx = clamp(cursor.x - grabbedPt.x, -44, 44);
  const pullDy = clamp(cursor.y - grabbedPt.y, -48, 48);
  const allKeys = Object.keys(victim.points) as Array<keyof typeof victim.points>;
  for (const k of allKeys) {
    const weight = k === cursor.grabbedLimb ? 0.94 : 0.78;
    victim.points[k].x += pullDx * weight;
    victim.points[k].y += pullDy * weight;
    victim.points[k].prevX = victim.points[k].x;
    victim.points[k].prevY = victim.points[k].y;
  }
  resolveStickmanWorldNow(victim, world, dt);
}

function clampCreatureToPaintBounds(creature: DrawnCreatureState, world: DesktopWorld): void {
  const bounds = getPaintDrawingWindowBounds(world);
  if (!bounds) return;
  for (let i = 0; i < creature.points.length; i++) {
    const pt = creature.points[i];
    const r = Math.min(8, pt.radius || 4);
    const minX = bounds.x + r;
    const maxX = Math.max(minX, bounds.x + bounds.width - r);
    const minY = bounds.y + r;
    const maxY = Math.max(minY, bounds.y + bounds.height - r);
    pt.x = clamp(pt.x, minX, maxX);
    pt.y = clamp(pt.y, minY, maxY);
    pt.prevX = clamp(pt.prevX, minX, maxX);
    pt.prevY = clamp(pt.prevY, minY, maxY);
  }
}

function nudgeStickmanInsideBoxRect(box: PaintTrapBoxState, target: Stickman): void {
  const tr = box.rect;
  const marginX = Math.max(7.5, box.wallThickness * 0.45 + 3.5);
  const marginY = Math.max(7.5, box.wallThickness * 0.45 + 3.5);
  const minX = tr.x + marginX;
  const maxX = Math.max(minX + 4, tr.x + tr.width - marginX);
  const minY = tr.y + marginY;
  const maxY = Math.max(minY + 4, tr.y + tr.height - marginY);
  const pts = target.points;
  for (const k of Object.keys(pts) as Array<keyof typeof pts>) {
    const pt = pts[k];
    if (pt.x < minX) {
      pt.x = minX;
      if (pt.prevX < minX) pt.prevX = minX;
    } else if (pt.x > maxX) {
      pt.x = maxX;
      if (pt.prevX > maxX) pt.prevX = maxX;
    }
    if (pt.y < minY) {
      pt.y = minY;
      if (pt.prevY < minY) pt.prevY = minY;
    } else if (pt.y > maxY) {
      pt.y = maxY;
      if (pt.prevY > maxY) pt.prevY = maxY;
    }
  }
}

function stepCursorResizeOrMaximizePaint(
  cursor: CursorEnemyState,
  paint: TaskbarApp,
  world: DesktopWorld,
  desiredExpandLevel: number,
  wantMaximize: boolean,
  dt: number
): boolean {
  if (wantMaximize) {
    cursor.paintEdgeDragging = false;
    if (!paint.isMaximized) {
      if (paint.maximizeButtonRect.width <= 2) {
        updateAppCurrentRect(paint, world.width, world.height);
      }
      const btn = paint.maximizeButtonRect;
      const mx = btn.width > 2 ? btn.x + btn.width * 0.5 : paint.currentRect.x + paint.currentRect.width - 38;
      const my = btn.height > 2 ? btn.y + btn.height * 0.5 : paint.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      const dist = steerCursorToward(cursor, mx, my, world, dt, 1180, 5600);
      if (dist < 18 || cursor.modeTimer > 1.1) {
        toggleMaximizeAppFromStickman(world, 'paint');
        addClickRipple(cursor, mx, my, paint.accent);
      }
      return true;
    }
    if (paint.maximizeProgress < 0.88) {
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      return true;
    }
    if (cursor.modeTimer > 0.3) {
      cursor.modeTimer = 0;
    }
    return false;
  }

  const curExpand = paint.customExpandLevel ?? 0;
  if (desiredExpandLevel > 0 && !paint.isMaximized && curExpand < desiredExpandLevel - 0.02) {
    const edgeX = clamp(paint.currentRect.x + paint.currentRect.width, 10, world.width - 10);
    const edgeY = clamp(paint.currentRect.y + paint.currentRect.height * 0.55, 10, world.height - 10);

    if (!cursor.paintEdgeDragging) {
      const dist = steerCursorToward(cursor, edgeX, edgeY, world, dt, 1080, 5200);
      if (dist < 64) {
        cursor.visual = 'grab';
        cursor.grabReachProgress = clamp(1 - (dist - 16) / 48, 0.12, 0.78);
      } else {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
      }
      if (dist < 18 || cursor.modeTimer > 1.2) {
        cursor.paintEdgeDragging = true;
        cursor.visual = 'grab';
        cursor.grabReachProgress = 1;
        addClickRipple(cursor, edgeX, edgeY, paint.accent);
      }
      return true;
    }

    cursor.visual = 'grab';
    cursor.grabReachProgress = 1;
    const nextExpand = Math.min(desiredExpandLevel, curExpand + dt * 2.45);
    paint.customExpandLevel = nextExpand;
    paint.targetExpandLevel = desiredExpandLevel;
    updateAppCurrentRect(paint, world.width, world.height);
    computePaintLayout(paint.currentRect, world.paint);

    cursor.x = clamp(paint.currentRect.x + paint.currentRect.width, 10, world.width - 10);
    cursor.y = clamp(paint.currentRect.y + paint.currentRect.height * 0.55, 10, world.height - 10);
    cursor.vx = 0;
    cursor.vy = 0;

    if (nextExpand >= desiredExpandLevel - 0.01) {
      paint.customExpandLevel = desiredExpandLevel;
      updateAppCurrentRect(paint, world.width, world.height);
      computePaintLayout(paint.currentRect, world.paint);
      cursor.paintEdgeDragging = false;
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.modeTimer = 0;
      addClickRipple(cursor, cursor.x, cursor.y, paint.accent);
      return false;
    }
    return true;
  }

  cursor.paintEdgeDragging = false;
  return false;
}

function getSafeSelectionCageWallTarget(
  world: DesktopWorld,
  pelvisX: number,
  pelvisY: number,
  floorY: number
): { wallDir: -1 | 1; throwTargetX: number; throwTargetY: number } {
  let wallDir: -1 | 1 = pelvisX < world.width * 0.5 ? -1 : 1;
  let throwTargetY = clamp(pelvisY, 185, floorY - 56);
  const bin = world.recycleBin.rect;
  const safeLeftCageMinBottom = bin.y + bin.height + 114 + 28; // cageTop >= bin.bottom + 28px

  if (wallDir === -1) {
    if (floorY >= safeLeftCageMinBottom + 12) {
      throwTargetY = clamp(Math.max(throwTargetY, safeLeftCageMinBottom - 48), 185, floorY - 56);
    } else {
      // Viewport too short vertically to place left cage safely below Recycle Bin -> use right screen edge
      wallDir = 1;
    }
  }
  const throwTargetX = wallDir === -1 ? 34 : world.width - 34;
  return { wallDir, throwTargetX, throwTargetY };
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
      ledgeClimbTimer: 0,
      ledgeClimbDuration: 0.42,
      ledgeClimbSide: 0,
      ledgeClimbEdgeX: 0,
      ledgeClimbTopY: 0,
      ledgeClimbStartX: 0,
      ledgeClimbStartY: 0,
      ledgeClimbTargetX: 0,
      ledgeClimbTargetY: 0,
      segmentMelt: {},
      headMelt: 0,
      erasedSegmentKeys: [],
      headErased: false,
      waterDrips: [],
    };
  }

  if (kind === 'inkColossus') {
    // Non-stickman Heavy Armored Ink Gargoyle/Behemoth (distinct hunched carapace, broad pauldrons, curved horns, beast legs & spiked war-mace)
    const cScale = scale * 1.48;
    const rawOffsets: Array<{ dx: number; dy: number; r: number }> = [
      { dx: 0, dy: 10, r: 9.0 }, // 0: lower carapace pelvis
      { dx: 0, dy: -6, r: 10.5 }, // 1: armored chest carapace
      { dx: 0, dy: -19, r: 8.5 }, // 2: hunched collar ridge
      { dx: 0, dy: -31, r: 10.8 }, // 3: horned beast skull
      { dx: -16, dy: -10, r: 7.2 }, // 4: lPauldron/Elbow
      { dx: -22, dy: 7, r: 6.5 }, // 5: lClaw
      { dx: 16, dy: -11, r: 7.2 }, // 6: rPauldron/Elbow
      { dx: 24, dy: 3, r: 6.8 }, // 7: rClaw
      { dx: -11, dy: 24, r: 7.0 }, // 8: lStompKnee
      { dx: -14, dy: 37, r: 7.2 }, // 9: lBeastFoot
      { dx: 11, dy: 24, r: 7.0 }, // 10: rStompKnee
      { dx: 14, dy: 37, r: 7.2 }, // 11: rBeastFoot
      { dx: 48, dy: -22, r: 7.5 }, // 12: spikedWarMaceHead
      { dx: -13, dy: -45, r: 5.0 }, // 13: lCurvedHorn
      { dx: 13, dy: -45, r: 5.0 }, // 14: rCurvedHorn
    ];

    const localOffsets = rawOffsets.map((o) => ({ dx: o.dx * cScale, dy: o.dy * cScale }));
    const points = rawOffsets.map((o, idx) =>
      makeCreaturePoint(cx + localOffsets[idx].dx, cy + localOffsets[idx].dy, o.r)
    );

    const steps: DrawnCreatureStep[] = [
      {
        kind: 'circle',
        label: 'skull',
        addPoints: [3],
        segments: [],
        circlePointIndex: 3,
        circleRadius: 10.8 * cScale,
        strokeDuration: 0.6,
      },
      {
        kind: 'polyline',
        label: 'horns',
        addPoints: [13, 14],
        tracePoints: [13, 3, 14],
        segments: [
          { a: 3, b: 13 },
          { a: 3, b: 14 },
        ],
        strokeDuration: 0.58,
      },
      {
        kind: 'polyline',
        label: 'carapace',
        addPoints: [2, 1, 0],
        tracePoints: [3, 2, 1, 0],
        segments: [
          { a: 3, b: 2 },
          { a: 2, b: 1 },
          { a: 1, b: 0 },
        ],
        strokeDuration: 0.72,
      },
      {
        kind: 'polyline',
        label: 'shoulders',
        addPoints: [4, 6],
        tracePoints: [4, 1, 6, 4],
        segments: [
          { a: 1, b: 4 },
          { a: 1, b: 6 },
          { a: 4, b: 6 },
        ],
        strokeDuration: 0.7,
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
        strokeDuration: 0.66,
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
        strokeDuration: 0.66,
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
        strokeDuration: 0.66,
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
        strokeDuration: 0.78,
      },
      {
        kind: 'polyline',
        label: 'club',
        addPoints: [12],
        tracePoints: [7, 12],
        segments: [{ a: 7, b: 12 }],
        strokeDuration: 0.92,
      },
    ];

    const mask = new Array<boolean>(points.length).fill(false);
    return {
      id: nextCreatureId++,
      kind: 'inkColossus',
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
      hasHeavyWeapon: false,
      isComplete: false,
      color: '#8B5CF6',
      facing: 1,
      grounded: false,
      hopCooldown: 0.55,
      attackCooldown: 0.5,
      swordSwingTimer: 0,
      lungeTimer: 0,
      hitFlash: 0,
      hp: 245,
      maxHp: 245,
      activeTime: 0,
      inkPhase: 0,
      ledgeClimbTimer: 0,
      ledgeClimbDuration: 0.48,
      ledgeClimbSide: 0,
      ledgeClimbEdgeX: 0,
      ledgeClimbTopY: 0,
      ledgeClimbStartX: 0,
      ledgeClimbStartY: 0,
      ledgeClimbTargetX: 0,
      ledgeClimbTargetY: 0,
      standingSurface: null,
      insideWindowId: 'paint',
      dropThroughAppId: null,
      dropThroughKind: null,
      dropThroughTimer: 0,
      segmentMelt: {},
      headMelt: 0,
      erasedSegmentKeys: [],
      headErased: false,
      waterDrips: [],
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
    ledgeClimbTimer: 0,
    ledgeClimbDuration: 0.42,
    ledgeClimbSide: 0,
    ledgeClimbEdgeX: 0,
    ledgeClimbTopY: 0,
    ledgeClimbStartX: 0,
    ledgeClimbStartY: 0,
    ledgeClimbTargetX: 0,
    ledgeClimbTargetY: 0,
    standingSurface: null,
    insideWindowId: 'paint',
    dropThroughAppId: null,
    dropThroughKind: null,
    dropThroughTimer: 0,
    segmentMelt: {},
    headMelt: 0,
    erasedSegmentKeys: [],
    headErased: false,
    waterDrips: [],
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
  const erasedSet = new Set(creature.erasedSegmentKeys ?? []);
  const segKey = (a: number, b: number) => (a <= b ? `${a}-${b}` : `${b}-${a}`);
  if (step.kind === 'circle' && !creature.headErased) {
    creature.headProgress = 1;
  }
  for (const ptIdx of step.addPoints) {
    if (ptIdx === creature.headPointIndex && creature.headErased) continue;
    creature.drawnPointMask[ptIdx] = true;
  }
  creature.drawnPointCount = creature.drawnPointMask.filter(Boolean).length;

  for (const seg of step.segments) {
    if (erasedSet.has(segKey(seg.a, seg.b))) continue;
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
  if (
    step.label === 'sword' &&
    creature.kind === 'blackSwordsman' &&
    !creature.swordDisarmedByTool &&
    !erasedSet.has(segKey(7, 12))
  ) {
    creature.hasSword = true;
  } else if (
    step.label === 'club' &&
    creature.kind === 'inkColossus' &&
    !creature.swordDisarmedByTool &&
    !erasedSet.has(segKey(7, 12))
  ) {
    creature.hasHeavyWeapon = true;
  }
}

export function awakenDrawnCreature(creature: DrawnCreatureState, player: Stickman): void {
  if (creature.status === 'active') return;
  // Guarantee at least step 0 (head) so an immediate interruption still releases a weak partial enemy
  if (creature.completedSteps === 0) {
    finalizeCreatureStep(creature, 0);
    creature.completedSteps = 1;
  }

  creature.isComplete = creature.completedSteps >= creature.steps.length;
  const mask = creature.drawnPointMask;

  // Scale HP down proportionally when drawing was interrupted before completion
  const ratio = clamp(creature.completedSteps / Math.max(1, creature.steps.length), 0.22, 1);
  if (!creature.isComplete) {
    creature.hp = Math.max(18, Math.round(creature.maxHp * ratio * 0.78));
    creature.maxHp = creature.hp;
  }

  // Anchor pelvis at the drawn body center and start falling cleanly under gravity (vy = 0)
  const coreIdx = mask[0] ? 0 : mask.findIndex(Boolean);
  const corePt = creature.points[coreIdx >= 0 ? coreIdx : 0];
  if (!mask[0]) {
    creature.points[0].x = corePt.x;
    creature.points[0].y = corePt.y;
  }
  const dir: -1 | 1 = player.points.pelvis.x >= creature.points[0].x ? 1 : -1;
  for (let i = 0; i < creature.points.length; i++) {
    creature.points[i].prevX = creature.points[i].x;
    creature.points[i].prevY = creature.points[i].y;
  }
  creature.facing = dir;
  creature.grounded = false;
  creature.status = 'active';
  creature.stepProgress = 0;
  creature.hopCooldown = 0.45;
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
  const openApps = world.apps.filter(
    (a) =>
      a.status === 'open' &&
      !a.isMaximized &&
      a.maximizeProgress <= 0.1 &&
      a.id !== player.insideWindowId
  );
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
  thrownByPlayer = false,
  originWindowId: AppId | null = null,
  canAutoCatch = false,
  bypassBarriers = false,
  insideWindowId: AppId | null = null
): DroppedSword {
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
    bypassBarriers,
    hitCooldown: 0,
    originWindowId,
    insideWindowId,
    restingAppId: null,
    restingSurfaceKind: null,
    hasBounced: false,
    bounceCount: 0,
    canAutoCatch,
  };
  cursor.droppedSwords.push(sword);
  return sword;
}

function spawnCreatureDroppedSword(
  cursor: CursorEnemyState,
  world: DesktopWorld,
  creature: DrawnCreatureState,
  dropPtY: number,
  tiltSign: -1 | 1
): void {
  const core = getCreatureCorePoint(creature);
  const floorY = world.height - TASKBAR_HEIGHT;

  let insideWinId: AppId | null =
    creature.insideWindowId ??
    (creature.standingSurface?.kind === 'inner' ? creature.standingSurface.appId : null);

  if (!insideWinId && creature.standingSurface?.kind !== 'top' && core.y + 35.5 < floorY - 6) {
    insideWinId = resolveInsideWindowId(
      world,
      core.x,
      core.y + 35.5,
      core.y - 38.5,
      creature.standingSurface ?? null,
      null,
      0,
      null,
      null
    );
  }

  const insideApp = insideWinId
    ? world.apps.find(
        (a) =>
          a.id === insideWinId &&
          (a.status === 'open' || a.status === 'opening') &&
          a.animProgress > 0.35
      )
    : undefined;

  if (insideApp && insideWinId) {
    const r = insideApp.currentRect;
    const innerFloorY = Math.min(r.y + r.height - INNER_FLOOR_INSET, floorY);
    const minX = Math.min(r.x + 14, r.x + r.width * 0.5);
    const maxX = Math.max(r.x + r.width - 14, r.x + r.width * 0.5);
    const spawnX = clamp(core.x, minX, maxX);
    const minY = Math.min(r.y + WINDOW_TITLEBAR_HEIGHT + 6, innerFloorY - 4);
    const spawnY = clamp(dropPtY - 4, minY, innerFloorY - 4);
    spawnDroppedSword(
      cursor,
      spawnX,
      spawnY,
      0,
      -40,
      tiltSign * 0.35,
      false,
      insideWinId,
      false,
      false,
      insideWinId
    );
    return;
  }

  if (creature.standingSurface?.kind === 'top') {
    const topApp = world.apps.find(
      (a) =>
        a.id === creature.standingSurface!.appId &&
        (a.status === 'open' || a.status === 'opening') &&
        a.animProgress > 0.35
    );
    if (topApp) {
      const r = topApp.currentRect;
      const minX = Math.min(r.x + 12, r.x + r.width * 0.5);
      const maxX = Math.max(r.x + r.width - 12, r.x + r.width * 0.5);
      const spawnX = clamp(core.x, minX, maxX);
      const spawnY = Math.min(dropPtY - 4, r.y - 6);
      spawnDroppedSword(cursor, spawnX, spawnY, 0, -40, tiltSign * 0.35, false, null, false, false, null);
      return;
    }
  }

  const spawnX = clamp(core.x, 18, world.width - 18);
  const spawnY = Math.min(dropPtY - 4, floorY - 6);
  spawnDroppedSword(cursor, spawnX, spawnY, 0, -40, tiltSign * 0.35, false, null, false, false, null);
}

export interface SwordControlInput {
  pressed?: boolean;
  held?: boolean;
  released?: boolean;
  aimX?: number;
  aimY?: number;
  chargeTime?: number;
  bypassBarriers?: boolean;
}

export interface CombatAttackerProbe {
  id?: Stickman['id'];
  x: number;
  y: number;
  facing: -1 | 1;
  insideWindowId: AppId | null;
  hasSword: boolean;
  isPunching: boolean;
  isSwingingSword: boolean;
  isDashing?: boolean;
  isHangKicking?: boolean;
  kickFootX?: number;
  kickFootY?: number;
  superPowered?: boolean;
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
  capturedInBin: boolean;
  openedContextMenu: boolean;
  menuOptionTriggered: ContextMenuOptionId | null;
  deletedPlayer: boolean;
  rescuedPlayer: boolean;
  hitRecycleBin: boolean;
  promotedPlayer: boolean;
  cursorDistracted: boolean;
  selectionBoxTrapped: boolean;
  selectionBoxBroken: boolean;
  paintBoxTrapped?: boolean;
  paintBoxReinforced?: boolean;
  paintBoxBroken?: boolean;
  hitDownloadedFile: boolean;
  spawnedVirus: boolean;
  impactX: number;
  impactY: number;
}

export function getCreatureCorePoint(creature: DrawnCreatureState): VerletPoint {
  if (creature.drawnPointMask[0]) return creature.points[0];
  const idx = creature.drawnPointMask.findIndex(Boolean);
  return creature.points[idx >= 0 ? idx : 0];
}

function isAttackerInsidePaint(attacker: CombatAttackerProbe, world: DesktopWorld): boolean {
  const paint = world.apps.find((a) => a.id === 'paint');
  if (!paint || (paint.status !== 'open' && paint.status !== 'opening')) return false;
  if (attacker.insideWindowId === 'paint') return true;
  const pr = paint.currentRect;
  const bodyInside =
    attacker.x >= pr.x - 10 &&
    attacker.x <= pr.x + pr.width + 10 &&
    attacker.y >= pr.y + 6 &&
    attacker.y <= pr.y + pr.height + 10;
  if (bodyInside) return true;
  if (attacker.isHangKicking && attacker.kickFootX !== undefined && attacker.kickFootY !== undefined) {
    return (
      attacker.kickFootX >= pr.x - 12 &&
      attacker.kickFootX <= pr.x + pr.width + 12 &&
      attacker.kickFootY >= pr.y - 6 &&
      attacker.kickFootY <= pr.y + pr.height + 12
    );
  }
  return false;
}

function interruptActiveDrawingFromCombat(
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[],
  player: Stickman,
  pushFromX: number,
  dmg: number,
  hitDrawingDirectly: boolean,
  impactX: number,
  impactY: number,
  clampedDt: number,
  events: CursorAndCreaturesEvents
): void {
  const activeDrawing =
    creatures.find((c) => c.id === cursor.activeCreatureId && c.status === 'drawing') ??
    creatures.find((c) => c.status === 'drawing');

  if (activeDrawing) {
    awakenDrawnCreature(activeDrawing, player);
    activeDrawing.hitFlash = 1;
    if (hitDrawingDirectly) {
      const subDt = Math.max(0.004, clampedDt / 3);
      const pushDir: -1 | 1 = impactX >= pushFromX ? 1 : -1;
      for (let i = 0; i < activeDrawing.points.length; i++) {
        if (!activeDrawing.drawnPointMask[i]) continue;
        activeDrawing.points[i].prevX = activeDrawing.points[i].x - pushDir * 280 * subDt;
        activeDrawing.points[i].prevY = activeDrawing.points[i].y + 180 * subDt;
      }
      activeDrawing.hp = Math.max(6, activeDrawing.hp - Math.round(dmg * 0.5));
      events.playerHitCreature = true;
    }
    events.awakenedCreature = true;
  }

  const cursorPushDir: -1 | 1 = cursor.x >= pushFromX ? 1 : -1;
  cursor.stunTimer = 0.58;
  cursor.vx = cursorPushDir * 360;
  cursor.vy = -230;
  cursor.mode = 'stalk';
  cursor.visual = 'pointer';
  cursor.activeCreatureId = null;
  cursor.drawEscalationStage = Math.min(3, (cursor.drawEscalationStage ?? 0) + 1);
  cursor.postTrapResumeDraw = false;
  cursor.drawBrushSelected = false;
  cursor.cleaningTargetArea = false;
  cursor.activeTask = null;
  cursor.pendingDrawYOffset = 0;
  cursor.drawCooldown = 5.5;
  cursor.decisionCooldown = 0.85;
  cursor.modeTimer = 0;

  addClickRipple(cursor, impactX, impactY, '#EF4444');
  events.interruptedDrawing = true;
  events.impactX = impactX;
  events.impactY = impactY;
}

function stepActiveDrawnCreature(
  creature: DrawnCreatureState,
  allCreatures: DrawnCreatureState[],
  cursor: CursorEnemyState,
  world: DesktopWorld,
  player: Stickman,
  dt: number,
  events: CursorAndCreaturesEvents
): boolean {
  const clampedDt = Math.min(dt, 1 / 30);
  const subDt = clampedDt / 3;
  const allSolids = getActiveSolidRects(world, clampedDt);
  const openSurfaces = getOpenWindowSurfaces(world);
  const nonWindowSolids = allSolids.filter((r) => !r.appId);
  const mask = creature.drawnPointMask;
  const pts = creature.points;
  const core = pts[0];

  creature.activeTime += clampedDt;
  if (creature.hopCooldown > 0) creature.hopCooldown = Math.max(0, creature.hopCooldown - clampedDt);
  if (creature.attackCooldown > 0) creature.attackCooldown = Math.max(0, creature.attackCooldown - clampedDt);
  if (creature.swordSwingTimer > 0) creature.swordSwingTimer = Math.max(0, creature.swordSwingTimer - clampedDt);
  if (creature.lungeTimer > 0) creature.lungeTimer = Math.max(0, creature.lungeTimer - clampedDt);
  if (creature.hitFlash > 0) creature.hitFlash = Math.max(0, creature.hitFlash - clampedDt * 4.5);
  if (creature.dropThroughTimer && creature.dropThroughTimer > 0) {
    creature.dropThroughTimer = Math.max(0, creature.dropThroughTimer - clampedDt);
    if (creature.dropThroughTimer <= 0) {
      creature.dropThroughAppId = null;
      creature.dropThroughKind = null;
    }
  }

  const px = player.points.pelvis.x;
  const dxToPlayer = px - core.x;
  const directPlayerDir: -1 | 1 = dxToPlayer >= 0 ? 1 : -1;
  let chaseDir: -1 | 1 = directPlayerDir;

  const solveTwoBone = (
    rx: number,
    ry: number,
    tx: number,
    ty: number,
    len1: number,
    len2: number,
    bendX: number,
    bendY: number
  ) => {
    const dx = tx - rx;
    const dy = ty - ry;
    const rawDist = Math.hypot(dx, dy) || 0.001;
    const maxDist = len1 + len2 - 0.15;
    const minDist = Math.max(Math.abs(len1 - len2) + 0.2, (len1 + len2) * 0.34);
    const dist = clamp(rawDist, minDist, maxDist);
    const ex = rx + (dx / rawDist) * dist;
    const ey = ry + (dy / rawDist) * dist;
    const a = (len1 * len1 - len2 * len2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, len1 * len1 - a * a));
    const mx = rx + (dx / rawDist) * a;
    const my = ry + (dy / rawDist) * a;
    const px1 = -dy / rawDist;
    const py1 = dx / rawDist;
    const j1x = mx + px1 * h;
    const j1y = my + py1 * h;
    const j2x = mx - px1 * h;
    const j2y = my - py1 * h;
    const dot1 = (j1x - mx) * bendX + (j1y - my) * bendY;
    const dot2 = (j2x - mx) * bendX + (j2y - my) * bendY;
    return dot1 >= dot2 ? { x: j1x, y: j1y, endX: ex, endY: ey } : { x: j2x, y: j2y, endX: ex, endY: ey };
  };

  const setPt = (idx: number, x: number, y: number) => {
    const pt = pts[idx];
    if (!pt) return;
    pt.x = x;
    pt.y = y;
    pt.prevX = x;
    pt.prevY = y;
  };

  const erasedSet = new Set(creature.erasedSegmentKeys ?? []);
  const segKey = (a: number, b: number) => (a <= b ? `${a}-${b}` : `${b}-${a}`);
  const hasSeg = (a: number, b: number) => !erasedSet.has(segKey(a, b));
  const isSegImpaired = (a: number, b: number): boolean => {
    const key = segKey(a, b);
    if (erasedSet.has(key)) return true;
    if ((creature.segmentMelt?.[key] ?? 0) >= 0.42) return true;
    const gaps = creature.segmentGaps?.[key];
    if (gaps && gaps.some((g) => g.u1 - g.u0 >= 0.22)) return true;
    return false;
  };
  const isHound = creature.kind === 'inkHound';
  const isColossus = creature.kind === 'inkColossus';
  const hasLeftLeg = isHound
    ? mask[8] && !isSegImpaired(0, 8) && mask[10] && !isSegImpaired(2, 10)
    : mask[9] && !isSegImpaired(0, 8) && !isSegImpaired(8, 9);
  const hasRightLeg = isHound
    ? mask[9] && !isSegImpaired(0, 9) && mask[11] && !isSegImpaired(2, 11)
    : mask[11] && !isSegImpaired(0, 10) && !isSegImpaired(10, 11);
  const houndAnyLegLost = isHound
    ? isSegImpaired(0, 8) || isSegImpaired(0, 9) || isSegImpaired(2, 10) || isSegImpaired(2, 11)
    : false;
  const bipedAnyLegLost = !isHound
    ? isSegImpaired(0, 8) || isSegImpaired(8, 9) || isSegImpaired(0, 10) || isSegImpaired(10, 11)
    : false;
  const hasBothLegs = hasLeftLeg && hasRightLeg && !houndAnyLegLost && !bipedAnyLegLost;
  const hasOneLeg = isHound
    ? (mask[8] && !isSegImpaired(0, 8)) ||
      (mask[9] && !isSegImpaired(0, 9)) ||
      (mask[10] && !isSegImpaired(2, 10)) ||
      (mask[11] && !isSegImpaired(2, 11))
    : (mask[9] && !isSegImpaired(0, 8) && !isSegImpaired(8, 9)) ||
      (mask[11] && !isSegImpaired(0, 10) && !isSegImpaired(10, 11));
  const legStepThreshold = isColossus ? 4 : isHound ? 4 : 2;
  const legImpaired =
    houndAnyLegLost ||
    bipedAnyLegLost ||
    ((creature.isComplete || creature.completedSteps > legStepThreshold) && !hasBothLegs);
  const scaleM = isColossus ? 1.48 : 1;
  const canUseSword = Boolean(creature.hasSword && !creature.swordDisarmedByTool && hasSeg(6, 7) && hasSeg(7, 12));
  const canUseHeavyWeapon = Boolean(
    creature.hasHeavyWeapon && !creature.swordDisarmedByTool && hasSeg(6, 7) && hasSeg(7, 12)
  );
  const canUseWeapon = canUseSword || canUseHeavyWeapon;
  const syncColossusHorns = (hx: number, hy: number) => {
    if (!isColossus) return;
    if (mask[13]) setPt(13, hx - 16, hy - 18);
    if (mask[14]) setPt(14, hx + 16, hy - 18);
  };

  // Check if enemy is currently impaled / pinned by a thrown warning triangle
  const pinningTri =
    creature.pinnedByTriangleId != null
      ? (world.warningEntities ?? []).find(
          (w) =>
            w.id === creature.pinnedByTriangleId &&
            w.status === 'thrown' &&
            w.carriedPart === 'triangle' &&
            w.pinnedEnemy?.kind === 'creature' &&
            w.pinnedEnemy.creatureId === creature.id
        )
      : undefined;
  if (creature.pinnedByTriangleId != null && !pinningTri) {
    creature.pinnedByTriangleId = null;
  }

  if (pinningTri) {
    creature.grounded = false;
    creature.standingSurface = null;
    creature.insideWindowId = null;
    creature.ledgeClimbTimer = 0;
    const t = creature.activeTime;
    const thrash = Math.sin(t * 20.5) * 7.2 + Math.sin(t * 33.0) * 3.1;
    const jerkY = Math.cos(t * 17.0) * 3.2;
    const kickA = Math.sin(t * 23.0);
    const kickB = Math.sin(t * 23.0 + Math.PI * 0.92);
    const armA = Math.sin(t * 26.0 + 0.5);
    const armB = Math.cos(t * 24.0);
    const f = creature.facing;
    core.prevX = core.x;
    core.prevY = core.y;
    const chestX = core.x + thrash * 0.42;
    const chestY = core.y - 14.2 * scaleM + jerkY * 0.45;
    const neckX = chestX + thrash * 0.48;
    const neckY = chestY - 12.2 * scaleM + jerkY * 0.45;
    const headX = neckX + thrash * 0.62;
    const headY = neckY - 9.8 * scaleM + Math.sin(t * 27.5) * 2.2;
    setPt(1, chestX, chestY);
    setPt(2, neckX, neckY);
    setPt(3, headX, headY);
    syncColossusHorns(headX, headY);
    const lArm = solveTwoBone(
      neckX,
      neckY,
      neckX - f * 10 * scaleM + armA * 9.5 + thrash * 0.4,
      neckY + 5 * scaleM + armB * 11.5,
      13.5 * scaleM,
      13.5 * scaleM,
      -f,
      -0.25
    );
    const rArm = solveTwoBone(
      neckX,
      neckY,
      neckX + f * 10 * scaleM + armB * 9.5 + thrash * 0.4,
      neckY + 6 * scaleM + armA * 11.5,
      13.5 * scaleM,
      13.5 * scaleM,
      f,
      -0.25
    );
    setPt(4, lArm.x, lArm.y);
    setPt(5, lArm.endX, lArm.endY);
    setPt(6, rArm.x, rArm.y);
    setPt(7, rArm.endX, rArm.endY);
    if (canUseWeapon && mask[12]) {
      const swordAng = Math.atan2(rArm.endY - rArm.y, rArm.endX - rArm.x) + armA * 0.45;
      const wLen = isColossus ? 31 : 23;
      setPt(12, rArm.endX + Math.cos(swordAng) * wLen, rArm.endY + Math.sin(swordAng) * wLen);
    }
    const lLeg = solveTwoBone(
      core.x,
      core.y,
      core.x - 6 * scaleM + kickA * 11.5 + thrash * 0.45,
      core.y + 27 * scaleM + Math.max(0, -kickA) * 7.5 - Math.max(0, kickA) * 6.5,
      18 * scaleM,
      18 * scaleM,
      f,
      0.35
    );
    const rLeg = solveTwoBone(
      core.x,
      core.y,
      core.x + 6 * scaleM + kickB * 11.5 + thrash * 0.45,
      core.y + 27 * scaleM + Math.max(0, -kickB) * 7.5 - Math.max(0, kickB) * 6.5,
      18 * scaleM,
      18 * scaleM,
      f,
      0.35
    );
    setPt(8, lLeg.x, lLeg.y);
    setPt(9, lLeg.endX, lLeg.endY);
    setPt(10, rLeg.x, rLeg.y);
    setPt(11, rLeg.endX, rLeg.endY);
    clampCreatureToViewport(creature, world.width, world.height);
  } else if (creature.ledgeClimbTimer > 0) {
    creature.ledgeClimbTimer = Math.max(0, creature.ledgeClimbTimer - clampedDt);
    const dur = Math.max(0.01, creature.ledgeClimbDuration);
    const t = clamp(1 - creature.ledgeClimbTimer / dur, 0, 1);
    const side = (creature.ledgeClimbSide || chaseDir) as -1 | 1;
    creature.facing = side;

    const rRaw = clamp(t / 0.56, 0, 1);
    const riseSmooth = rRaw * rRaw * (3 - 2 * rRaw);
    const fRaw = clamp((t - 0.16) / 0.84, 0, 1);
    const fwdSmooth = fRaw * fRaw * (3 - 2 * fRaw);

    const targetPx =
      creature.ledgeClimbStartX + (creature.ledgeClimbTargetX - creature.ledgeClimbStartX) * fwdSmooth;
    const targetPy =
      creature.ledgeClimbStartY +
      (creature.ledgeClimbTargetY - creature.ledgeClimbStartY) * riseSmooth -
      Math.sin(t * Math.PI) * 6;

    core.x = targetPx;
    core.y = targetPy;
    core.prevX = targetPx;
    core.prevY = targetPy;

    const climbLeanBase =
      0.38 * Math.sin(t * Math.PI) + 0.08 * (1 - t);
    const climbLean = side * climbLeanBase;
    const chestX = targetPx + Math.sin(climbLean) * 15 * scaleM;
    const chestY = targetPy - Math.cos(climbLean) * 15 * scaleM;
    const neckX = chestX + Math.sin(climbLean * 1.05) * 13 * scaleM;
    const neckY = chestY - Math.cos(climbLean * 1.05) * 13 * scaleM;
    const headX = neckX + Math.sin(climbLean * 0.85) * 10.5 * scaleM;
    const headY = neckY - Math.cos(climbLean * 0.85) * 10.5 * scaleM;
    setPt(1, chestX, chestY);
    setPt(2, neckX, neckY);
    setPt(3, headX, headY);
    syncColossusHorns(headX, headY);

    // Hands grip top edge then push off as body clears the ledge
    const edgeHandX = creature.ledgeClimbEdgeX + side * 6;
    const edgeHandY = creature.ledgeClimbTopY - 3;
    const handRelax = clamp((t - 0.65) / 0.35, 0, 1);
    const lHandX = edgeHandX * (1 - handRelax) + (neckX - side * 5 * scaleM) * handRelax;
    const lHandY = edgeHandY * (1 - handRelax) + (neckY + 18 * scaleM) * handRelax;
    const rHandX = (edgeHandX + side * 4) * (1 - handRelax) + (neckX + side * 8 * scaleM) * handRelax;
    const rHandY = edgeHandY * (1 - handRelax) + (neckY + 17 * scaleM) * handRelax;

    const lArm = solveTwoBone(neckX, neckY, lHandX, lHandY, 13.5 * scaleM, 13.5 * scaleM, -side, 0.35);
    const rArm = solveTwoBone(neckX, neckY, rHandX, rHandY, 13.5 * scaleM, 13.5 * scaleM, -side, 0.35);
    setPt(4, lArm.x, lArm.y);
    setPt(5, lArm.endX, lArm.endY);
    setPt(6, rArm.x, rArm.y);
    setPt(7, rArm.endX, rArm.endY);
    if (canUseWeapon && mask[12]) {
      setPt(12, rArm.endX + side * 20 * scaleM, rArm.endY - 21 * scaleM);
    }

    // Legs tuck high over window corner and plant onto the window surface
    const standFootY = creature.ledgeClimbTopY - (isColossus ? 5.5 : 4.5);
    const lFootX = targetPx - side * 5 * scaleM;
    const rFootX = targetPx + side * 5 * scaleM;
    const lFootY = Math.min(standFootY, targetPy + 35.5 * scaleM - Math.sin(t * Math.PI) * 11 * scaleM);
    const rFootY = Math.min(standFootY, targetPy + 35.5 * scaleM - Math.sin(clamp(t * 1.15, 0, 1) * Math.PI) * 14 * scaleM);
    const lLeg = solveTwoBone(targetPx, targetPy, lFootX, lFootY, 18 * scaleM, 18 * scaleM, side, -0.25);
    const rLeg = solveTwoBone(targetPx, targetPy, rFootX, rFootY, 18 * scaleM, 18 * scaleM, side, -0.25);
    setPt(8, lLeg.x, lLeg.y);
    setPt(9, lLeg.endX, lLeg.endY);
    setPt(10, rLeg.x, rLeg.y);
    setPt(11, rLeg.endX, rLeg.endY);

    creature.insideWindowId = null;
    if (creature.ledgeClimbTimer <= 0.001) {
      creature.ledgeClimbTimer = 0;
      creature.grounded = true;
      creature.hopCooldown = 0.28;
      const topSurf = openSurfaces.find(
        (s) => s.kind === 'top' && Math.abs(s.surfaceY - creature.ledgeClimbTopY) <= 4
      );
      creature.standingSurface = topSurf
        ? { appId: topSurf.appId, kind: 'top', surfaceY: topSurf.surfaceY }
        : null;
    } else {
      creature.grounded = false;
      creature.standingSurface = null;
    }
    clampCreatureToViewport(creature, world.width, world.height);
  } else {
    // Speed scales cleanly with drawn parts: incomplete / legless / leg-melted enemies slide instead of striding
    const baseMoveSpeed = isColossus ? 162 : isHound ? 224 : 205;
    const moveSpeed = hasBothLegs
      ? creature.isComplete
        ? baseMoveSpeed
        : Math.round(baseMoveSpeed * 0.8)
      : hasOneLeg
        ? Math.round(baseMoveSpeed * 0.64)
        : Math.round(baseMoveSpeed * 0.48);

    const halfW = isColossus ? 18 : isHound ? 20 : 13;
    // Ground contact height drops when supporting legs are erased/melted away
    const footOffset = isHound
      ? hasOneLeg
        ? (legImpaired ? 18 : 24)
        : mask[0]
          ? 7
          : -14
      : hasOneLeg
        ? (legImpaired ? 31.0 * scaleM : 35.5 * scaleM)
        : mask[0]
          ? 6
          : -24 * scaleM;
    const headOffset = isHound ? 20 : 38.5 * scaleM;
    const floorY = world.height - TASKBAR_HEIGHT;

    // Smart route-finding & anti-stacking spacing across desktop floor, window tops, and inner window floors
    const navSurfaces = buildCreatureNavSurfaces(allSolids, world.width, floorY);
    const spread = computeCreatureSpread(creature, allCreatures, px, player.points.pelvis.y, world.width);
    const playerFootY = Math.max(player.points.lFoot.y, player.points.rFoot.y) + 4.5;
    const nav = planCreatureRoute(
      core.x,
      core.y + footOffset,
      spread.flankTargetX,
      playerFootY,
      navSurfaces,
      allSolids,
      world.width
    );

    const activeGoalX = creature.grounded
      ? nav.targetX
      : (nav.airTargetX ?? spread.flankTargetX);
    const dxToGoal = activeGoalX - core.x;
    if (Math.abs(dxToGoal) > 6) {
      chaseDir = dxToGoal >= 0 ? 1 : -1;
    } else if (Math.abs(dxToPlayer) > 2) {
      chaseDir = directPlayerDir;
    }
    creature.facing = chaseDir;

    // Recover current rigid-body velocity from pelvis delta
    let vx = clamp((core.x - core.prevX) / Math.max(0.001, clampedDt), -420, 420);
    let vy = clamp((core.y - core.prevY) / Math.max(0.001, clampedDt), -760, 760);

    // 1. Horizontal acceleration toward planned route target + low-traction sliding when legs are erased/melted
    const sameSurfaceAsPlayer = Math.abs(core.y - player.points.pelvis.y) <= (isColossus ? 72 : 58);
    const stopRange = sameSurfaceAsPlayer ? (canUseWeapon ? (isColossus ? 46 : 36) : (isColossus ? 34 : 26)) : 8;
    let desiredVx = Math.abs(dxToGoal) > stopRange ? chaseDir * moveSpeed : 0;
    if (Math.abs(spread.separationPushVx) > 1) {
      desiredVx = clamp(desiredVx + spread.separationPushVx, -moveSpeed, moveSpeed);
    }
    const diffVx = desiredVx - vx;
    const isSkidBraking =
      legImpaired && creature.grounded && (desiredVx === 0 || Math.sign(desiredVx) !== Math.sign(vx));
    const accel = creature.grounded
      ? legImpaired
        ? isSkidBraking
          ? hasOneLeg
            ? 175
            : 110
          : hasOneLeg
            ? 620
            : 430
        : 1900
      : 950;
    vx += Math.sign(diffVx) * Math.min(Math.abs(diffVx), accel * clampedDt);

    // 2. Strict natural gravity (falls straight down until feet touch floor or a window top/inner floor)
    vy = Math.min(vy + GRAVITY * clampedDt, 760);

    // 3. Integrate X: layered windows allow entering/exiting horizontally just like the player;
    // only screen boundaries and non-window solid barriers block horizontal movement.
    const prevX = core.x;
    let nextX = core.x + vx * clampedDt;
    let blockedAhead = false;

    if (nextX < 10 + halfW) {
      nextX = 10 + halfW;
      vx = 0;
    } else if (nextX > world.width - 10 - halfW) {
      nextX = world.width - 10 - halfW;
      vx = 0;
    }

    for (const rect of nonWindowSolids) {
      const overlapY = core.y + footOffset - 4 > rect.y && core.y - headOffset + 4 < rect.y + rect.height;
      if (!overlapY) continue;
      if (nextX + halfW > rect.x && nextX - halfW < rect.x + rect.width) {
        if (prevX <= rect.x) {
          nextX = rect.x - halfW;
          if (chaseDir === 1) blockedAhead = true;
          vx = 0;
        } else if (prevX >= rect.x + rect.width) {
          nextX = rect.x + rect.width + halfW;
          if (chaseDir === -1) blockedAhead = true;
          vx = 0;
        }
      }
    }

    // 4. Integrate Y & check desktop floor + layered window surfaces ('top' and 'inner')
    const prevY = core.y;
    let nextY = core.y + vy * clampedDt;
    let groundedNow = false;
    let landedSurface: { appId: AppId; kind: 'top' | 'inner'; surfaceY: number } | null = null;

    const creatureCeilingY = 8;
    const headTopClearance = headOffset + (isColossus ? 15 : 10.5);
    if (nextY - headTopClearance < creatureCeilingY) {
      nextY = creatureCeilingY + headTopClearance;
      if (vy < 0) vy = 0;
    }

    for (const rect of nonWindowSolids) {
      const overlapX = nextX + halfW - 2 > rect.x && nextX - halfW + 2 < rect.x + rect.width;
      if (!overlapX) continue;
      if (vy >= 0 && prevY + footOffset <= rect.y + 12 && nextY + footOffset >= rect.y) {
        nextY = rect.y - footOffset;
        vy = 0;
        groundedNow = true;
      }
    }

    // Layered one-way window surfaces ('top' and 'inner'), supporting drop-through and entering/exiting
    for (const surf of openSurfaces) {
      if (surf.kind !== 'top' && surf.kind !== 'inner') continue;
      if (
        creature.dropThroughTimer &&
        creature.dropThroughTimer > 0 &&
        creature.dropThroughAppId === surf.appId &&
        creature.dropThroughKind === surf.kind
      ) {
        continue;
      }
      const overlapX = nextX + halfW - 2 > surf.rect.x && nextX - halfW + 2 < surf.rect.x + surf.rect.width;
      if (!overlapX) continue;
      if (isPointOccludedByFrontWindow(world, surf.appId, nextX, surf.surfaceY)) continue;

      const wasStandingHere =
        creature.standingSurface?.appId === surf.appId &&
        creature.standingSurface?.kind === surf.kind &&
        vy >= -15 &&
        nextY + footOffset >= surf.surfaceY - 12 &&
        nextY + footOffset <= surf.surfaceY + 18;
      const crossedFromAbove =
        vy >= 0 &&
        prevY + footOffset <= surf.surfaceY + 14 &&
        nextY + footOffset >= surf.surfaceY;

      if (wasStandingHere || crossedFromAbove) {
        if (!landedSurface || surf.surfaceY < landedSurface.surfaceY) {
          nextY = surf.surfaceY - footOffset;
          vy = 0;
          groundedNow = true;
          landedSurface = {
            appId: surf.appId,
            kind: surf.kind,
            surfaceY: surf.surfaceY,
          };
        }
      }
    }

    if (nextY + footOffset >= floorY) {
      nextY = floorY - footOffset;
      vy = 0;
      groundedNow = true;
      landedSurface = null;
    }

    creature.grounded = groundedNow;
    creature.standingSurface = groundedNow ? landedSurface : null;

    // 4b. When jumping near the top edge of a window (and targeting top), latch onto the ledge and climb onto it smoothly!
    let startedClimb = false;
    if (!creature.grounded && vy > -620 && !nav.shouldDropThrough) {
      for (let ri = allSolids.length - 1; ri >= 0; ri--) {
        const rect = allSolids[ri];
        if (!rect.appId || rect.y <= 0) continue;
        if (nav.targetSurfaceY > rect.y + 12) continue;
        if (creature.standingSurface?.appId === rect.appId) continue;

        const movingRight = chaseDir === 1 || vx > 15;
        const movingLeft = chaseDir === -1 || vx < -15;
        const nearLeftEdge =
          movingRight && nextX >= rect.x - halfW - 24 && nextX <= rect.x + 12;
        const nearRightEdge =
          movingLeft &&
          nextX <= rect.x + rect.width + halfW + 24 &&
          nextX >= rect.x + rect.width - 12;
        if (!nearLeftEdge && !nearRightEdge) continue;
        const edgeCheckX = nearLeftEdge ? rect.x : rect.x + rect.width;
        if (isPointOccludedByFrontWindow(world, rect.appId, edgeCheckX, rect.y, 2)) continue;

        // Near window top surface: pelvis/chest within grabbing band of rect.y
        if (nextY >= rect.y - footOffset + 2 && nextY <= rect.y + 34) {
          const side: -1 | 1 = nearLeftEdge ? 1 : -1;
          const edgeX = side === 1 ? rect.x : rect.x + rect.width;
          creature.ledgeClimbDuration = isColossus ? 0.48 : 0.42;
          creature.ledgeClimbTimer = creature.ledgeClimbDuration;
          creature.ledgeClimbSide = side;
          creature.ledgeClimbEdgeX = edgeX;
          creature.ledgeClimbTopY = rect.y;
          creature.ledgeClimbStartX = nextX;
          creature.ledgeClimbStartY = nextY;
          creature.ledgeClimbTargetX = edgeX + side * (isColossus ? 22 : 18);
          creature.ledgeClimbTargetY = rect.y - footOffset;
          creature.facing = side;
          creature.standingSurface = null;
          creature.insideWindowId = null;
          vx = 0;
          vy = 0;
          startedClimb = true;
          break;
        }
      }
    }

    // 5. Smart route-driven drop-through or jump toward planned route surface
    if (
      !startedClimb &&
      creature.grounded &&
      nav.shouldDropThrough &&
      creature.standingSurface &&
      creature.hopCooldown <= 0
    ) {
      creature.dropThroughAppId = creature.standingSurface.appId;
      creature.dropThroughKind = creature.standingSurface.kind;
      creature.dropThroughTimer = 0.44;
      creature.standingSurface = null;
      creature.grounded = false;
      vy = 55;
      creature.hopCooldown = 0.35;
    } else if (
      !startedClimb &&
      creature.grounded &&
      (blockedAhead || nav.shouldJump) &&
      creature.hopCooldown <= 0
    ) {
      vy = hasBothLegs ? -900 : hasOneLeg ? -620 : -260;
      creature.standingSurface = null;
      creature.grounded = false;
      creature.hopCooldown = 0.62;
    }

    // Track grounded sliding state whenever supporting leg is erased/melted
    const isSlidingNow =
      creature.grounded && legImpaired && (Math.abs(vx) > 18 || Math.abs(desiredVx) > 18);
    creature.isSliding = isSlidingNow;
    creature.skidTimer = isSlidingNow ? (creature.skidTimer ?? 0) + clampedDt : 0;

    // Store updated pelvis position & velocity
    core.x = nextX;
    core.y = nextY;
    core.prevX = nextX - vx * clampedDt;
    core.prevY = nextY - vy * clampedDt;

    creature.insideWindowId = startedClimb
      ? null
      : resolveInsideWindowId(
          world,
          nextX,
          nextY + footOffset,
          nextY - headOffset,
          creature.standingSurface ?? null,
          null,
          0,
          null,
          null
        );

    // 6. Pose animation (Alan Becker 2-bone IK for bipeds, quadruped for inkHound, sliding posture on leg loss)
    const f = creature.facing;
    const speedRatio = clamp(Math.abs(vx) / Math.max(1, moveSpeed), 0, 1);
    const isMoving = creature.grounded && Math.abs(vx) > 20;
    if (isMoving && !isSlidingNow) {
      creature.inkPhase += Math.abs(vx) * clampedDt * (isColossus ? 0.044 : 0.058);
    }
    const s = Math.sin(creature.inkPhase);
    const c = Math.cos(creature.inkPhase);
    const limpBob = !creature.isComplete && isMoving && !isSlidingNow ? Math.abs(s) * 3.2 * scaleM : 0;
    const poseSurfaceY = creature.standingSurface ? creature.standingSurface.surfaceY : floorY;
    const runFlight =
      isMoving && !isSlidingNow
        ? Math.pow(Math.abs(s), 1.35) * 4.5 * speedRatio * scaleM
        : 0;

    if (isHound) {
      const pelvisX = core.x;
      const crouchDrop = isSlidingNow ? (hasOneLeg ? 4 : 7) : 0;
      const pelvisY = core.y - runFlight * 0.45 + crouchDrop;
      const skidTilt = isSlidingNow ? -f * 0.12 : 0;
      const chestX = pelvisX + f * 15;
      const chestY = pelvisY - 1 + skidTilt * 8;
      const neckX = chestX + f * 11;
      const neckY = chestY - 7;
      const headX = neckX + f * 8;
      const headY = neckY - 6;
      setPt(1, chestX, chestY);
      setPt(2, neckX, neckY);
      setPt(3, headX, headY);
      setPt(4, headX - f * 3, headY - 9);
      setPt(5, headX - f * 7, headY - 8);
      setPt(6, pelvisX - f * 12, pelvisY - 5);
      setPt(7, pelvisX - f * 22, pelvisY - 11 + Math.sin(creature.activeTime * 8) * 2.5);

      const standPawY = creature.grounded ? poseSurfaceY - 3.5 : pelvisY + 21;
      const stride = isMoving && !isSlidingNow ? s * 9 : 0;
      const slideBackDrag = isSlidingNow ? -f * (5 + speedRatio * 5) : 0;
      const slideFrontDrag = isSlidingNow ? f * (5 + speedRatio * 4) : 0;
      setPt(8, pelvisX - f * 4 + stride + slideBackDrag, standPawY);
      setPt(9, pelvisX + f * 3 - stride + slideBackDrag * 0.6, standPawY);
      setPt(10, neckX - f * 2 - stride + slideFrontDrag, standPawY);
      setPt(11, neckX + f * 5 + stride + slideFrontDrag * 0.8, standPawY);
      clampCreatureToViewport(creature, world.width, world.height);
    } else {
      let spineAngle = f * 0.02;
      if (creature.swordSwingTimer > 0) {
        const sp = 1 - clamp(creature.swordSwingTimer / 0.26, 0, 1);
        spineAngle = sp < 0.28 ? -f * 0.14 * (sp / 0.28) : f * 0.34 * Math.sin(((sp - 0.28) / 0.72) * Math.PI);
      } else if (isSlidingNow) {
        spineAngle = -f * (0.12 + speedRatio * 0.14);
      } else if (isMoving) {
        spineAngle = f * (0.09 + speedRatio * 0.11);
      }

      // Articulated Spine & Head (matching player proportions & natural forward lean / skid tilt)
      const pelvisX = core.x;
      const pelvisY = core.y - runFlight + limpBob;
      const chestX = pelvisX + Math.sin(spineAngle) * 15 * scaleM;
      const chestY = pelvisY - Math.cos(spineAngle) * 15 * scaleM;
      const neckX = chestX + Math.sin(spineAngle * 1.05) * 13 * scaleM;
      const neckY = chestY - Math.cos(spineAngle * 1.05) * 13 * scaleM;
      const headX = neckX + Math.sin(spineAngle * 0.82) * 10.5 * scaleM;
      const headY = neckY - Math.cos(spineAngle * 0.82) * 10.5 * scaleM;
      setPt(1, chestX, chestY);
      setPt(2, neckX, neckY);
      setPt(3, headX, headY);
      syncColossusHorns(headX, headY);

      // Legs (Alan Becker 2-bone IK run stride / flat ground skid when leg-impaired / idle / airborne)
      if (creature.grounded) {
        const standFootY = poseSurfaceY - (isColossus ? 5.5 : 4.5);
        if (isSlidingNow || (legImpaired && !hasBothLegs)) {
          // Flat skidding stance: intact leg braces flat on ground, missing/damaged leg trails back cleanly
          const lFootX = hasLeftLeg ? pelvisX + f * 9.5 * scaleM : pelvisX - f * 9.5 * scaleM;
          const rFootX = hasRightLeg ? pelvisX + f * 6.5 * scaleM : pelvisX - f * 10.5 * scaleM;
          const lLeg = solveTwoBone(pelvisX, pelvisY, lFootX, standFootY, 18 * scaleM, 18 * scaleM, f, 0);
          const rLeg = solveTwoBone(pelvisX, pelvisY, rFootX, standFootY, 18 * scaleM, 18 * scaleM, f, 0);
          setPt(8, lLeg.x, lLeg.y);
          setPt(9, lLeg.endX, lLeg.endY);
          setPt(10, rLeg.x, rLeg.y);
          setPt(11, rLeg.endX, rLeg.endY);
        } else if (isMoving) {
          const strideAmp = (13.0 + speedRatio * 11.0) * scaleM;
          const lLift = c > 0 ? c * (10 + speedRatio * 6) * scaleM : 0;
          const rLift = c < 0 ? -c * (10 + speedRatio * 6) * scaleM : 0;
          const lCurl = s < -0.2 ? (-s - 0.2) * 7 * speedRatio * scaleM : 0;
          const rCurl = s > 0.2 ? (s - 0.2) * 7 * speedRatio * scaleM : 0;
          const lLeg = solveTwoBone(pelvisX, pelvisY, pelvisX + f * (s * strideAmp), standFootY - lLift - lCurl, 18 * scaleM, 18 * scaleM, f, 0);
          const rLeg = solveTwoBone(pelvisX, pelvisY, pelvisX - f * (s * strideAmp), standFootY - rLift - rCurl, 18 * scaleM, 18 * scaleM, f, 0);
          setPt(8, lLeg.x, lLeg.y);
          setPt(9, lLeg.endX, lLeg.endY);
          setPt(10, rLeg.x, rLeg.y);
          setPt(11, rLeg.endX, rLeg.endY);
        } else {
          const lLeg = solveTwoBone(pelvisX, pelvisY, pelvisX - f * 4.5 * scaleM, standFootY, 18 * scaleM, 18 * scaleM, f, 0);
          const rLeg = solveTwoBone(pelvisX, pelvisY, pelvisX + f * 4.5 * scaleM, standFootY, 18 * scaleM, 18 * scaleM, f, 0);
          setPt(8, lLeg.x, lLeg.y);
          setPt(9, lLeg.endX, lLeg.endY);
          setPt(10, rLeg.x, rLeg.y);
          setPt(11, rLeg.endX, rLeg.endY);
        }
      } else {
        const lLeg = solveTwoBone(pelvisX, pelvisY, pelvisX + f * 7.5 * scaleM, pelvisY + 31.5 * scaleM, 18 * scaleM, 18 * scaleM, f, 0);
        const rLeg = solveTwoBone(pelvisX, pelvisY, pelvisX - f * 6.5 * scaleM, pelvisY + 32.5 * scaleM, 18 * scaleM, 18 * scaleM, f, 0);
        setPt(8, lLeg.x, lLeg.y);
        setPt(9, lLeg.endX, lLeg.endY);
        setPt(10, rLeg.x, rLeg.y);
        setPt(11, rLeg.endX, rLeg.endY);
      }

      // Arms & Weapon (2-bone IK matching player's fluid arm swing & slash arc)
      const armAmp = isMoving && !isSlidingNow ? (12 + speedRatio * 7) * scaleM : 0;
      const offHandX = neckX - f * (isMoving && !isSlidingNow ? s * armAmp + 1.5 * scaleM : isSlidingNow ? 10.5 * scaleM : 5.5 * scaleM);
      const offHandY = neckY + (isMoving && !isSlidingNow ? 15.5 * scaleM + s * 4.8 * speedRatio * scaleM : 19.5 * scaleM);
      const offArm = solveTwoBone(neckX, neckY, offHandX, offHandY, 13.5 * scaleM, 13.5 * scaleM, -f, 0.72);
      setPt(4, offArm.x, offArm.y);
      setPt(5, offArm.endX, offArm.endY);

    if (creature.swordSwingTimer > 0 && canUseWeapon) {
      const sp = 1 - clamp(creature.swordSwingTimer / 0.26, 0, 1);
      const swingAngle = -1.35 + sp * 2.55;
      const handX = neckX + f * (9 + Math.cos(swingAngle) * 14) * scaleM;
      const handY = neckY + (5 + Math.sin(swingAngle) * 14) * scaleM;
      const swArm = solveTwoBone(neckX, neckY, handX, handY, 13.5 * scaleM, 13.5 * scaleM, -f, 0.45);
      setPt(6, swArm.x, swArm.y);
      setPt(7, swArm.endX, swArm.endY);
      if (canUseWeapon && mask[12]) {
        const wLen = isColossus ? 38 : 31;
        setPt(12, swArm.endX + f * Math.cos(swingAngle) * wLen, swArm.endY + Math.sin(swingAngle) * wLen);
      }
    } else {
      const swHandX = neckX + f * (isMoving && !isSlidingNow ? s * armAmp + 2.5 * scaleM : 8.5 * scaleM);
      const swHandY = neckY + (isMoving && !isSlidingNow ? 15.5 * scaleM - s * 4.8 * speedRatio * scaleM : 17.5 * scaleM);
      const swArm = solveTwoBone(neckX, neckY, swHandX, swHandY, 13.5 * scaleM, 13.5 * scaleM, -f, 0.72);
      setPt(6, swArm.x, swArm.y);
      setPt(7, swArm.endX, swArm.endY);
      if (canUseWeapon && mask[12]) {
        setPt(12, swArm.endX + f * (isColossus ? 28 : 22), swArm.endY - (isColossus ? 25 : 19));
      }
    }
      clampCreatureToViewport(creature, world.width, world.height);
    }
  }

  // Player melee / sword / dash / hanging-kick attacks hitting the creature
  const pPelvis = player.points.pelvis;
  const distToPlayer = Math.hypot(core.x - pPelvis.x, core.y - pPelvis.y);
  const kickFoot = player.facing === 1 ? player.points.rFoot : player.points.lFoot;
  const distToKickFoot = Math.hypot(core.x - kickFoot.x, core.y - kickFoot.y);
  const playerSwingingSword = player.swordSwingTimer > 0.04;
  const playerPunching = player.attackTimer > 0.04;
  const playerHangKicking = player.hangKickTimer > 0.04;
  const playerDashing = player.dashTimer > 0;

  let hitByPlayerDmg = 0;
  const hitExtraRange = isColossus ? 10 : 0;
  if (creature.hitFlash <= 0.45) {
    if (playerSwingingSword && distToPlayer < 64 + hitExtraRange) {
      const inFront = (core.x - pPelvis.x) * player.facing >= -14;
      if (inFront) hitByPlayerDmg = 38;
    } else if (playerPunching && distToPlayer < 46 + hitExtraRange) {
      const inFront = (core.x - pPelvis.x) * player.facing >= -10;
      if (inFront) hitByPlayerDmg = 18;
    } else if (playerHangKicking && Math.min(distToPlayer, distToKickFoot) < 54 + hitExtraRange) {
      const inFront = (core.x - pPelvis.x) * player.facing >= -16;
      if (inFront) hitByPlayerDmg = 20;
    } else if (playerDashing && distToPlayer < 40 + hitExtraRange) {
      hitByPlayerDmg = 25;
    }
  }

  if (hitByPlayerDmg > 0) {
    if ((player.superPowerTimer ?? 0) > 0) {
      hitByPlayerDmg = Math.round(hitByPlayerDmg * 1.6);
    }
    creature.hp -= hitByPlayerDmg;
    creature.hitFlash = 1;
    events.playerHitCreature = true;
    events.impactX = core.x;
    events.impactY = core.y;
    const pushDir: -1 | 1 = core.x >= pPelvis.x ? 1 : -1;
    const knockWeight = isColossus ? 0.55 : 1;
    for (let i = 0; i < creature.points.length; i++) {
      if (!mask[i]) continue;
      creature.points[i].prevX = creature.points[i].x - pushDir * 360 * knockWeight * subDt;
      creature.points[i].prevY = creature.points[i].y + 240 * knockWeight * subDt;
    }
    clampCreatureToViewport(creature, world.width, world.height);
    if (creature.hp <= 0) {
      if (pinningTri && pinningTri.pinnedEnemy?.creatureId === creature.id) {
        pinningTri.pinnedEnemy = null;
      }
      events.creatureDispelled = true;
      events.impactX = core.x;
      events.impactY = core.y;
      if (creature.kind === 'blackSwordsman' && canUseSword) {
        const dropPt = mask[7] ? creature.points[7] : core;
        spawnCreatureDroppedSword(cursor, world, creature, dropPt.y, chaseDir);
      }
      return false;
    }
    return true;
  }

  // Pinned creatures remain helpless and cannot attack the player
  if (pinningTri) {
    return true;
  }

  // Creature attacking player
  const strikeRange = canUseWeapon ? (isColossus ? 66 : 52) : (isColossus ? 46 : 38);
  if (distToPlayer < strikeRange && creature.attackCooldown <= 0 && !player.cursorGrabbed) {
    creature.attackCooldown = isColossus ? (canUseWeapon ? 1.15 : 1.2) : (canUseWeapon ? 0.95 : 1.05);
    creature.lungeTimer = 0.25;
    if (canUseWeapon) creature.swordSwingTimer = 0.25;
    const knockDir = pPelvis.x >= core.x ? 1 : -1;
    const knockSpeed = isColossus
      ? (canUseWeapon ? 380 : 275)
      : (canUseWeapon ? 310 : 210);
    launchStickmanWithVelocity(player, knockDir * knockSpeed, isColossus ? -270 : -220, clampedDt, false);
    if (player.invulnTimer <= 0) {
      const dmg = isColossus
        ? (canUseWeapon && creature.isComplete ? 20 : creature.isComplete ? 14 : 9)
        : (canUseWeapon && creature.isComplete ? 12 : creature.isComplete ? 8 : 5);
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

function findStickmanById(
  stickmen: Stickman[],
  id: Stickman['id'] | null | undefined
): Stickman | undefined {
  if (!id) return undefined;
  return stickmen.find((s) => s.id === id && !s.eliminated);
}

function findStickmanByCharacterId(
  stickmen: Stickman[],
  charId: string | null | undefined
): Stickman | undefined {
  if (!charId) return undefined;
  return stickmen.find(
    (s) =>
      (stickmanIdToStageCharacterId(s.id) === charId ||
        stickmanIdToCharacterId(s.id) === charId) &&
      !s.eliminated
  );
}

export function hitRecycleBin(
  world: DesktopWorld,
  stickmen: Stickman[],
  cursor: CursorEnemyState,
  power: number,
  impactX: number,
  impactY: number,
  dt: number,
  events: CursorAndCreaturesEvents,
  rescuer?: Stickman | null
): boolean {
  const bin = world.recycleBin;
  if (!bin.trappedCharacterId || bin.hitCooldown > 0) return false;

  bin.hitCooldown = 0.14;
  bin.rescueHits += Math.max(1, power);
  bin.shakeTimer = 0.34;
  bin.hitFlash = 1;
  events.hitRecycleBin = true;
  events.impactX = impactX;
  events.impactY = impactY;
  addClickRipple(cursor, impactX, impactY, '#FBBF24');

  if (bin.rescueHits >= bin.hitsRequired) {
    const trapped = findStickmanByCharacterId(stickmen, bin.trappedCharacterId);
    bin.trappedCharacterId = null;
    bin.rescueHits = 0;
    bin.ejectAnimTimer = 0.45;
    if (world.contextMenu.isOpen && world.contextMenu.targetKind === 'recycleBin') {
      closeContextMenu(world);
    }
    if (trapped) {
      trapped.trappedInBin = false;
      trapped.cursorGrabbed = false;
      const ejectDir: -1 | 1 = bin.rect.x < world.width * 0.5 ? 1 : -1;
      const ejectX = bin.rect.x + bin.rect.width * 0.5 + ejectDir * 24;
      const ejectY = bin.rect.y - 10;
      const dx = ejectX - trapped.points.pelvis.x;
      const dy = ejectY - trapped.points.pelvis.y;
      for (const k of Object.keys(trapped.points) as Array<keyof typeof trapped.points>) {
        trapped.points[k].x += dx;
        trapped.points[k].y += dy;
        trapped.points[k].prevX = trapped.points[k].x;
        trapped.points[k].prevY = trapped.points[k].y;
      }
      launchStickmanWithVelocity(trapped, ejectDir * 270, -480, Math.max(dt, 1 / 60), false);
      clampStickmanToViewport(trapped, world.width, world.height);
      trapped.invulnTimer = Math.max(trapped.invulnTimer, 0.75);
      trapped.launchGraceTimer = 0.35;
    }

    // Reliably trigger the existing cursor-interruption response whenever a player is freed from the Recycle Bin
    const binMidX = bin.rect.x + bin.rect.width * 0.5;
    for (const s of stickmen) {
      s.cursorGrabbed = false;
    }
    for (const cage of world.selectionCages) {
      if (cage.active && cage.isDragging) {
        cage.isDragging = false;
        cage.rect = {
          x: Math.min(cage.startX, cage.endX),
          y: Math.min(cage.startY, cage.endY),
          width: Math.abs(cage.endX - cage.startX),
          height: Math.abs(cage.endY - cage.startY),
        };
      }
    }
    const distractionTarget =
      (rescuer && !rescuer.eliminated && !rescuer.trappedInBin && rescuer !== trapped
        ? rescuer
        : stickmen.find((s) => !s.eliminated && !s.trappedInBin && s !== trapped) ??
          trapped ??
          stickmen[0]) ?? null;
    cursor.vx = (cursor.x >= binMidX ? 1 : -1) * 340;
    cursor.vy = -220;
    cursor.visual = 'pointer';
    cursor.grabReachProgress = 0;
    cursor.stunTimer = 0.14;
    cursor.interruptHitCount = Math.min(2, Math.max(1, cursor.interruptHitCount ?? 0));
    cursor.interruptWindowTimer = 7.0;
    cursor.mode = 'distractedChase';
    cursor.distractedTargetId = distractionTarget?.id ?? 'player';
    cursor.modeTimer = 0;
    cursor.binCooldown = 6.5;
    cursor.decisionCooldown = 0.9;
    events.cursorDistracted = true;
    events.rescuedPlayer = true;
    addClickRipple(cursor, binMidX, bin.rect.y + 12, '#34D399');
    addClickRipple(cursor, cursor.x, cursor.y, '#EF4444');
  }
  return true;
}

export function hitDownloadedFile(
  world: DesktopWorld,
  cursor: CursorEnemyState,
  impactX: number,
  impactY: number,
  events: CursorAndCreaturesEvents
): boolean {
  const dFile = world.downloadedFile;
  if (!dFile.active || dFile.hitCooldown > 0) return false;

  dFile.hitCooldown = 0.16;
  dFile.hits += 1;
  dFile.comboResetTimer = 4.5;
  dFile.hitFlash = 1;
  events.hitDownloadedFile = true;
  events.impactX = impactX;
  events.impactY = impactY;
  addClickRipple(cursor, impactX, impactY, '#F59E0B');

  if (dFile.hits >= dFile.hitsRequired) {
    dFile.active = false;
    dFile.hits = 0;
    dFile.comboResetTimer = 0;
    const virusMarginX = Math.min(26, Math.max(10, world.width * 0.1));
    const virusMinY = Math.min(56, world.height - TASKBAR_HEIGHT);
    const cx = clamp(
      dFile.rect.x + dFile.rect.width * 0.5,
      virusMarginX,
      Math.max(virusMarginX, world.width - virusMarginX)
    );
    const cy = clamp(
      dFile.rect.y + dFile.rect.height - 6,
      virusMinY,
      Math.max(virusMinY, world.height - TASKBAR_HEIGHT)
    );
    world.virus = {
      active: true,
      x: cx,
      y: cy,
      prevX: cx,
      prevY: cy,
      vx: 115,
      vy: -250,
      facing: 1,
      grounded: false,
      insideWindowId: null,
      hp: 120,
      maxHp: 120,
      phase: 0,
      glitchTimer: 0.4,
      hitFlash: 0.9,
      spawnAnimTimer: 0.65,
    };
    events.spawnedVirus = true;
    events.impactX = cx;
    events.impactY = cy;
    addClickRipple(cursor, cx, cy, '#EF4444');
  }

  return true;
}

function damageSelectionCage(
  world: DesktopWorld,
  cursor: CursorEnemyState,
  cage: DesktopWorld['selectionCages'][number],
  kind: 'allyMelee' | 'sword' | 'insideMelee',
  impactX: number,
  impactY: number,
  events: CursorAndCreaturesEvents
): boolean {
  if (!cage.active || cage.isDragging) return false;
  if (kind !== 'sword' && cage.hitCooldown > 0) return false;

  cage.hitCooldown = kind === 'sword' ? 0.04 : 0.2;
  cage.hitFlash = 1;
  cage.shakeTimer = 0.24;

  if (kind === 'allyMelee') cage.allyMeleeHits += 1;
  else if (kind === 'sword') cage.swordHits += 1;
  else cage.insideMeleeHits += 1;

  events.impactX = impactX;
  events.impactY = impactY;

  if (cage.allyMeleeHits >= 5 || cage.swordHits >= 3 || cage.insideMeleeHits >= 7) {
    cage.active = false;
    const idx = world.selectionCages.indexOf(cage);
    if (idx >= 0) world.selectionCages.splice(idx, 1);
    events.selectionBoxBroken = true;
    addClickRipple(cursor, cage.rect.x + cage.rect.width * 0.5, cage.rect.y + cage.rect.height * 0.5, '#38BDF8');
  } else {
    addClickRipple(cursor, impactX, impactY, '#60A5FA');
  }
  return true;
}

export function executeContextMenuOption(
  world: DesktopWorld,
  optionId: ContextMenuOptionId,
  stickmen: Stickman[],
  cursor: CursorEnemyState,
  _creatures: DrawnCreatureState[],
  triggeringStickman: Stickman | null,
  events: CursorAndCreaturesEvents
): boolean {
  const cm = world.contextMenu;
  if (!cm.isOpen) return false;
  const item = cm.items.find((it) => it.id === optionId);
  if (!item) return false;

  item.hitFlash = 1;
  cm.lastTriggeredId = optionId;
  cm.lastTriggeredFlash = 0.65;
  events.menuOptionTriggered = optionId;
  events.impactX = item.rect.x + item.rect.width * 0.5;
  events.impactY = item.rect.y + item.rect.height * 0.5;

  const bin = world.recycleBin;
  const trapped = findStickmanByCharacterId(stickmen, bin.trappedCharacterId);

  if (optionId === 'recycle') {
    const victim =
      trapped ?? findStickmanByCharacterId(stickmen, cm.targetCharacterId) ?? null;
    if (victim && (cm.targetKind === 'recycleBin' || victim.trappedInBin)) {
      if (victim.hasSword) {
        victim.hasSword = false;
        spawnDroppedSword(
          cursor,
          bin.rect.x + bin.rect.width * 0.5,
          bin.rect.y + 14,
          95,
          -200,
          0.25,
          false
        );
      }
      victim.trappedInBin = false;
      victim.cursorGrabbed = false;
      victim.eliminated = true;
      victim.hp = 0;
      bin.trappedCharacterId = null;
      bin.rescueHits = 0;
      bin.shakeTimer = 0.3;
      bin.hitFlash = 1;
      events.deletedPlayer = true;
      addClickRipple(cursor, bin.rect.x + bin.rect.width * 0.5, bin.rect.y + 24, '#EF4444');
    } else if (cm.targetKind === 'desktop') {
      const targetWin = getAppsInZOrder(world, true).find((a) => a.status === 'open');
      if (targetWin) minimizeAppFromStickman(world, targetWin.id);
      addClickRipple(cursor, events.impactX, events.impactY, '#38BDF8');
    }
  } else if (optionId === 'delete') {
    // Delete closes an open window on desktop — does NOT eliminate trapped Recycle Bin players
    const openApp = getAppsInZOrder(world, true).find((a) => a.status === 'open');
    if (openApp) {
      closeAppFromStickman(world, openApp.id);
    } else if (trapped) {
      bin.shakeTimer = 0.2;
    }
    addClickRipple(cursor, events.impactX, events.impactY, '#F97316');
  } else if (optionId === 'open') {
    if (trapped && (cm.targetKind === 'recycleBin' || !triggeringStickman || triggeringStickman !== trapped)) {
      bin.hitCooldown = 0;
      hitRecycleBin(
        world,
        stickmen,
        cursor,
        bin.hitsRequired,
        events.impactX,
        events.impactY,
        1 / 60,
        events,
        triggeringStickman
      );
    } else {
      const closedApp = world.apps.find(
        (a) =>
          a.id !== 'browser' &&
          a.id !== 'settings' &&
          a.id !== 'taskManager' &&
          (a.status === 'closed' || a.status === 'minimized')
      );
      if (closedApp) openAppFromStickman(world, closedApp.id);
    }
    addClickRipple(cursor, events.impactX, events.impactY, '#38BDF8');
  } else if (optionId === 'refresh') {
    world.systemMetrics.cpuUsage = Math.max(10, world.systemMetrics.cpuUsage - 8);
    if (trapped) bin.shakeTimer = 0.16;
    addClickRipple(cursor, events.impactX, events.impactY, '#38BDF8');
  } else if (optionId === 'fix') {
    world.systemMetrics.antivirusActive = true;
    world.systemMetrics.wifiConnected = true;
    if (triggeringStickman && !triggeringStickman.eliminated) {
      triggeringStickman.hp = Math.min(triggeringStickman.maxHp, triggeringStickman.hp + 20);
    }
    addClickRipple(cursor, events.impactX, events.impactY, '#34D399');
  } else if (optionId === 'promote') {
    const recipient =
      triggeringStickman ??
      findStickmanByCharacterId(stickmen, cm.targetCharacterId) ??
      stickmen.find((s) => !s.eliminated && !s.trappedInBin) ??
      stickmen[0];
    if (recipient && !recipient.eliminated) {
      recipient.superPowerTimer = 12;
      recipient.hp = Math.min(recipient.maxHp, recipient.hp + 35);
      recipient.coopBoostFlash = 1;
      events.promotedPlayer = true;
      addClickRipple(
        cursor,
        recipient.points.pelvis.x,
        recipient.points.pelvis.y,
        '#FBBF24'
      );
    }
  } else {
    // Reserved <empty> slot: harmlessly flashes and cancels menu
    addClickRipple(cursor, events.impactX, events.impactY, '#94A3B8');
  }

  closeContextMenu(world);
  return true;
}

export function triggerContextMenuOption(
  world: DesktopWorld,
  optionId: ContextMenuOptionId,
  stickmen: Stickman[],
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[],
  triggeringStickman: Stickman | null,
  events: CursorAndCreaturesEvents,
  immediate = false
): boolean {
  const cm = world.contextMenu;
  if (!cm.isOpen) return false;
  const itemIdx = cm.items.findIndex((it) => it.id === optionId);
  if (itemIdx < 0) return false;
  const item = cm.items[itemIdx];

  if (immediate) {
    return executeContextMenuOption(world, optionId, stickmen, cursor, creatures, triggeringStickman, events);
  }

  if (cm.pendingOptionId) {
    return false;
  }

  item.hitFlash = 1;
  cm.hoveredIndex = itemIdx;
  cm.pendingOptionId = optionId;
  cm.pendingTriggerStickmanId = triggeringStickman?.id ?? null;
  cm.pendingPressDuration = 0.14;
  cm.pendingPressTimer = 0.14;
  events.impactX = item.rect.x + item.rect.width * 0.5;
  events.impactY = item.rect.y + item.rect.height * 0.5;
  return true;
}

function setCursorActiveTask(cursor: CursorEnemyState, task: CursorTaskEntry | null): void {
  cursor.activeTask = task ? { ...task } : null;
}

function clearCursorActiveTask(cursor: CursorEnemyState): void {
  cursor.activeTask = null;
  cursor.cleaningTargetArea = false;
}

function syncCursorPencilLock(
  world: DesktopWorld,
  cursor: CursorEnemyState,
  cursorEnabled: boolean
): void {
  const paint = world.apps.find((a) => a.id === 'paint');
  const paintOpen = Boolean(paint && (paint.status === 'open' || paint.status === 'opening'));
  const locked = Boolean(
    cursorEnabled &&
      paintOpen &&
      !cursor.cleaningTargetArea &&
      cursor.stunTimer <= 0.35 &&
      (cursor.mode === 'drawing' ||
        (cursor.mode === 'drawMoveToPaint' &&
          Boolean(cursor.drawBrushSelected) &&
          world.paint.tool === 'brush' &&
          cursor.activeTask?.step !== 'erase_scribbles'))
  );
  world.paint.cursorPencilLocked = locked;
}

function resumeCursorActiveTask(
  cursor: CursorEnemyState,
  world: DesktopWorld,
  stickmen: Stickman[],
  creatures: DrawnCreatureState[]
): boolean {
  if (world.recycleBin.trappedCharacterId) {
    cursor.mode = 'binRightClick';
    cursor.visual = 'pointer';
    cursor.grabReachProgress = 0;
    cursor.modeTimer = 0;
    setCursorActiveTask(cursor, { kind: 'bin_recycle', step: 'right_click_bin' });
    return true;
  }

  let task = cursor.activeTask ?? null;
  while (true) {
    if (!task) {
      if (!cursor.taskQueue || cursor.taskQueue.length === 0) {
        return false;
      }
      task = cursor.taskQueue.shift() ?? null;
      cursor.activeTask = task;
      if (!task) continue;
    }

    if (task.kind === 'draw_creature') {
      if (creatures.some((c) => c.status === 'drawing')) {
        cursor.mode = 'drawing';
        cursor.visual = 'pen';
        cursor.drawBrushSelected = true;
        cursor.modeTimer = 0;
        return true;
      }
      if (task.drawKind) {
        cursor.preferredDrawKind = task.drawKind;
      }
      cursor.targetAppId = 'paint';
      cursor.cleaningTargetArea = task.step === 'erase_scribbles';
      cursor.drawBrushSelected =
        task.step === 'select_color' || task.step === 'move_to_canvas' || task.step === 'drawing';
      cursor.mode = 'drawMoveToPaint';
      cursor.modeTimer = 0;
      return true;
    }

    if (task.kind === 'paint_trap') {
      const target = findStickmanById(stickmen, task.targetStickmanId);
      const trapBoxId = task.activeTrapBoxId;
      const box =
        trapBoxId != null
          ? (world.paintTrapBoxes ?? []).find((b) => b.id === trapBoxId && b.active)
          : undefined;
      if (box && !box.tightened && box.stage >= 2) {
        cursor.activeTrapBoxId = box.id;
        cursor.trapTargetStickmanId = box.targetStickmanId;
        cursor.trapGrabbedCorner = task.trapCorner ?? box.tightenCorner ?? null;
        cursor.mode = 'trapGrabCorner';
        cursor.modeTimer = 0;
        return true;
      }
      if (target && isStickmanEligibleForTrap(world, target, true)) {
        cursor.trapTargetStickmanId = target.id;
        cursor.trapWantReinforced = Boolean(task.trapWantReinforced);
        cursor.targetAppId = 'paint';
        cursor.mode = 'trapMoveToPaintRect';
        cursor.modeTimer = 0;
        return true;
      }
      task = null;
      cursor.activeTask = null;
      continue;
    }

    if (task.kind === 'bin_kidnap') {
      const target = findStickmanById(stickmen, task.targetStickmanId);
      if (target && isStickmanFreeForKidnap(world, target)) {
        cursor.targetStickmanId = target.id;
        cursor.mode = 'binGrabApproach';
        cursor.modeTimer = 0;
        return true;
      }
      task = null;
      cursor.activeTask = null;
      continue;
    }

    if (task.kind === 'bin_recycle') {
      if (world.recycleBin.trappedCharacterId) {
        cursor.mode = 'binRightClick';
        cursor.modeTimer = 0;
        return true;
      }
      task = null;
      cursor.activeTask = null;
      continue;
    }

    if (task.kind === 'window_smash') {
      const app = world.apps.find((a) => a.id === task?.targetAppId);
      if (app && app.status === 'open' && !app.isMaximized && app.maximizeProgress <= 0.1) {
        cursor.targetAppId = app.id;
        cursor.mode = 'windowGrab';
        cursor.modeTimer = 0;
        return true;
      }
      task = null;
      cursor.activeTask = null;
      continue;
    }

    if (task.kind === 'open_start_trap') {
      cursor.mode = 'openStartTrap';
      cursor.modeTimer = 0;
      return true;
    }

    if (task.kind === 'open_window') {
      const app = world.apps.find((a) => a.id === task?.targetAppId);
      if (app && app.id !== 'browser' && (app.status === 'closed' || app.status === 'minimized')) {
        cursor.targetAppId = app.id;
        cursor.mode = 'openWindow';
        cursor.modeTimer = 0;
        return true;
      }
      task = null;
      cursor.activeTask = null;
      continue;
    }

    task = null;
    cursor.activeTask = null;
  }
}

export function stepCursorAndCreatures(
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[],
  world: DesktopWorld,
  player: Stickman,
  dt: number,
  pickThrowInput: boolean | SwordControlInput = false,
  extraAttackers: CombatAttackerProbe[] = [],
  swordActor?: Stickman,
  attackThrowInput?: SwordControlInput,
  allStickmen?: Stickman[],
  cursorEnabled = true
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
    capturedInBin: false,
    openedContextMenu: false,
    menuOptionTriggered: null,
    deletedPlayer: false,
    rescuedPlayer: false,
    hitRecycleBin: false,
    promotedPlayer: false,
    cursorDistracted: false,
    selectionBoxTrapped: false,
    selectionBoxBroken: false,
    hitDownloadedFile: false,
    spawnedVirus: false,
    impactX: cursor.x,
    impactY: cursor.y,
  };

  const stickmen = allStickmen && allStickmen.length > 0 ? allStickmen : [player];
  const clampedDt = Math.min(dt, 0.05);
  cursor.hoverPhase += clampedDt * 3.1;
  cursor.modeTimer += clampedDt;
  if (cursor.decisionCooldown > 0) cursor.decisionCooldown = Math.max(0, cursor.decisionCooldown - clampedDt);
  if (cursor.grabCooldown > 0) cursor.grabCooldown = Math.max(0, cursor.grabCooldown - clampedDt);
  if (cursor.windowCooldown > 0) cursor.windowCooldown = Math.max(0, cursor.windowCooldown - clampedDt);
  if (cursor.startTrapCooldown > 0) cursor.startTrapCooldown = Math.max(0, cursor.startTrapCooldown - clampedDt);
  if (cursor.drawCooldown > 0) cursor.drawCooldown = Math.max(0, cursor.drawCooldown - clampedDt);
  if ((cursor.paintTrapCooldown ?? 0) > 0) {
    cursor.paintTrapCooldown = Math.max(0, (cursor.paintTrapCooldown ?? 0) - clampedDt);
  }
  if ((cursor.selectionCageCooldown ?? 0) > 0) {
    cursor.selectionCageCooldown = Math.max(0, (cursor.selectionCageCooldown ?? 0) - clampedDt);
  }
  if (cursor.smashCooldown > 0) cursor.smashCooldown = Math.max(0, cursor.smashCooldown - clampedDt);
  if (cursor.binCooldown && cursor.binCooldown > 0) {
    cursor.binCooldown = Math.max(0, cursor.binCooldown - clampedDt);
  }
  if (cursor.distractedTimer && cursor.distractedTimer > 0) {
    cursor.distractedTimer = Math.max(0, cursor.distractedTimer - clampedDt);
  }
  if (cursor.interruptWindowTimer && cursor.interruptWindowTimer > 0) {
    cursor.interruptWindowTimer = Math.max(0, cursor.interruptWindowTimer - clampedDt);
    if (cursor.interruptWindowTimer <= 0) {
      cursor.interruptHitCount = 0;
    }
  }
  if ((cursor.grabAttemptCooldown ?? 0) > 0) {
    cursor.grabAttemptCooldown = Math.max(0, (cursor.grabAttemptCooldown ?? 0) - clampedDt);
  }
  if ((cursor.grabAttemptDecayTimer ?? 0) > 0) {
    cursor.grabAttemptDecayTimer = Math.max(0, (cursor.grabAttemptDecayTimer ?? 0) - clampedDt);
    if (cursor.grabAttemptDecayTimer <= 0) {
      cursor.grabAttemptDefenseCount = 0;
      cursor.grabAttemptTargetId = null;
    }
  }
  if (cursor.mode !== 'binSpinWindup') {
    cursor.spinAngle = 0;
    cursor.spinStartRadius = 0;
  }
  if (cursor.stunTimer > 0) cursor.stunTimer = Math.max(0, cursor.stunTimer - clampedDt);

  // Execute pending visual "pressed" option on Context Menu after brief visual delay
  if (world.contextMenu.isOpen && world.contextMenu.pendingOptionId) {
    world.contextMenu.pendingPressTimer = Math.max(
      0,
      (world.contextMenu.pendingPressTimer ?? 0) - clampedDt
    );
    if (world.contextMenu.pendingPressTimer <= 0) {
      const pendingOpt = world.contextMenu.pendingOptionId;
      const pendingActor =
        findStickmanById(stickmen, world.contextMenu.pendingTriggerStickmanId) ?? null;
      executeContextMenuOption(world, pendingOpt, stickmen, cursor, creatures, pendingActor, events);
      if (cursor.mode === 'binMenuNavigate' || cursor.mode === 'binRightClick') {
        clearCursorActiveTask(cursor);
        cursor.mode = 'stalk';
        cursor.visual = 'pointer';
        cursor.binCooldown = 6.5;
        cursor.grabCooldown = 2.6;
        cursor.decisionCooldown = 1.0;
        cursor.modeTimer = 0;
      }
    }
  }

  for (let i = cursor.ripples.length - 1; i >= 0; i--) {
    cursor.ripples[i].life += clampedDt;
    if (cursor.ripples[i].life >= cursor.ripples[i].maxLife) {
      cursor.ripples.splice(i, 1);
    }
  }

  const pPelvis = player.points.pelvis;
  const solidRects = getActiveSolidRects(world, clampedDt);
  const floorY = world.height - TASKBAR_HEIGHT;

  const stickmanProbes: CombatAttackerProbe[] = stickmen
    .filter((s) => !s.eliminated && !s.trappedInBin)
    .map((s) => {
      const kf = s.facing === 1 ? s.points.rFoot : s.points.lFoot;
      return {
        id: s.id,
        x: s.points.pelvis.x,
        y: s.points.pelvis.y,
        facing: s.facing,
        insideWindowId: s.insideWindowId,
        hasSword: s.hasSword,
        isPunching: s.attackTimer > 0.04,
        isSwingingSword: s.swordSwingTimer > 0.04,
        isDashing: s.dashTimer > 0,
        isHangKicking: s.hangKickTimer > 0.04,
        kickFootX: kf.x,
        kickFootY: kf.y,
        superPowered: (s.superPowerTimer ?? 0) > 0,
      };
    });

  const attackers: CombatAttackerProbe[] = [...stickmanProbes];
  for (const ex of extraAttackers) {
    if (!attackers.some((a) => Math.hypot(a.x - ex.x, a.y - ex.y) < 4)) {
      attackers.push(ex);
    }
  }

  // Strikes from inside Paint interrupt Cursor's in-progress creature drawing
  // (Pre-draw prep in drawMoveToPaint is handled via task-preserving flinch so Cursor remembers its task.)
  const isCursorDrawingMode = cursor.mode === 'drawing';
  if (isCursorDrawingMode) {
    const activeDrawing =
      creatures.find((c) => c.id === cursor.activeCreatureId && c.status === 'drawing') ??
      creatures.find((c) => c.status === 'drawing');

    for (const atk of attackers) {
      const attacking =
        atk.isSwingingSword || atk.isPunching || Boolean(atk.isDashing) || Boolean(atk.isHangKicking);
      if (!attacking || !isAttackerInsidePaint(atk, world)) continue;

      const strikeX = atk.isHangKicking
        ? (atk.kickFootX ?? atk.x + atk.facing * 24)
        : atk.x + atk.facing * (atk.isSwingingSword ? 22 : 14);
      const strikeY = atk.isHangKicking ? (atk.kickFootY ?? atk.y + 8) : atk.y - 8;
      const strikeDmg = atk.isSwingingSword ? 36 : atk.isHangKicking ? 20 : 18;
      const cursorRange = atk.isSwingingSword ? 66 : atk.isHangKicking ? 56 : atk.isPunching ? 50 : 44;
      const distCursor = Math.min(
        Math.hypot(cursor.x - atk.x, cursor.y - atk.y),
        Math.hypot(cursor.x - strikeX, cursor.y - strikeY)
      );

      if (cursor.stunTimer <= 0 && distCursor < cursorRange) {
        interruptActiveDrawingFromCombat(
          cursor,
          creatures,
          player,
          atk.x,
          strikeDmg,
          false,
          cursor.x,
          cursor.y,
          clampedDt,
          events
        );
        break;
      }

      if (activeDrawing) {
        const corePt = getCreatureCorePoint(activeDrawing);
        let minDrawDist = Math.min(
          Math.hypot(corePt.x - atk.x, corePt.y - atk.y),
          Math.hypot(corePt.x - strikeX, corePt.y - strikeY)
        );
        for (let pi = 0; pi < activeDrawing.points.length; pi++) {
          if (!activeDrawing.drawnPointMask[pi]) continue;
          const pt = activeDrawing.points[pi];
          const d = Math.min(
            Math.hypot(pt.x - atk.x, pt.y - atk.y),
            Math.hypot(pt.x - strikeX, pt.y - strikeY)
          );
          if (d < minDrawDist) minDrawDist = d;
        }
        const drawRange = atk.isSwingingSword ? 66 : atk.isHangKicking ? 56 : atk.isPunching ? 52 : 44;
        if (minDrawDist < drawRange) {
          interruptActiveDrawingFromCombat(
            cursor,
            creatures,
            player,
            atk.x,
            strikeDmg,
            true,
            corePt.x,
            corePt.y,
            clampedDt,
            events
          );
          break;
        }
      }
    }
  }

  let cursorInterruptedThisTick = false;

  const triggerCursorHitAndDistraction = (
    attackerId: Stickman['id'] | undefined,
    fromX: number,
    baseStunSec = 0.52
  ) => {
    // Steps 3–7 lockout: kidnapped player cannot block or hit Cursor from spin wind-up through bin toss
    if (!canKidnappedPlayerHitCursor(cursor, attackerId)) {
      return;
    }

    // Steps 1–2: Cursor is attempting to grab the player -> 2 strikes/blocks trigger fast-spin leg-grab kidnap
    const isGrabAttemptMode =
      cursor.mode === 'binGrabApproach' || cursor.mode === 'grabApproach';
    if (isGrabAttemptMode && attackerId) {
      if ((cursor.grabAttemptCooldown ?? 0) > 0) {
        return;
      }
      const candidateTarget = findStickmanById(stickmen, attackerId);
      if (candidateTarget && !isStickmanFreeForKidnap(world, candidateTarget)) {
        clearCursorActiveTask(cursor);
        cursor.mode = 'stalk';
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        cursor.decisionCooldown = 0.4;
        return;
      }

      if (cursor.grabAttemptTargetId !== attackerId) {
        cursor.grabAttemptTargetId = attackerId;
        cursor.grabAttemptDefenseCount = 0;
      }
      cursor.grabAttemptDefenseCount = (cursor.grabAttemptDefenseCount ?? 0) + 1;
      cursor.grabAttemptCooldown = 0.22;
      cursor.grabAttemptDecayTimer = 6.0;
      addClickRipple(cursor, cursor.x, cursor.y, '#EF4444');
      events.impactX = cursor.x;
      events.impactY = cursor.y;

      if ((cursor.grabAttemptDefenseCount ?? 0) >= 2) {
        cursor.mode = 'binSpinWindup';
        cursor.targetStickmanId = attackerId;
        cursor.kidnapLockTargetId = attackerId;
        setCursorActiveTask(cursor, {
          kind: 'bin_kidnap',
          step: 'spin_windup',
          targetStickmanId: attackerId,
        });
        cursor.grabAttemptDefenseCount = 0;
        cursor.grabAttemptCooldown = 0;
        cursor.stunTimer = 0;
        cursor.vx = 0;
        cursor.vy = 0;
        cursor.spinAngle = 0;
        cursor.spinStartAngle = 0;
        cursor.spinStartRadius = 0;
        cursor.grabReachProgress = 0;
        cursor.visual = 'pointer';
        cursor.modeTimer = 0;
        addClickRipple(cursor, cursor.x, cursor.y, '#F97316');
      } else {
        // 1st strike/block: recoil briefly and stay committed to grabbing the player
        cursor.mode = 'binGrabApproach';
        cursor.targetStickmanId = attackerId;
        cursor.stunTimer = 0.22;
        cursor.vx = (cursor.x >= fromX ? 1 : -1) * 280;
        cursor.vy = -170;
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
      }
      return;
    }

    const isRecycleDistractMode =
      cursor.mode === 'distractedChase' ||
      cursor.mode === 'distractedCarrySlam' ||
      cursor.mode === 'distractedDrawCage';
    const isDeletionFlow =
      cursor.mode === 'binGrabApproach' ||
      cursor.mode === 'binGrabCarry' ||
      isCursorInKidnapLockoutSequence(cursor) ||
      cursor.mode === 'clearBinBlocker' ||
      cursor.mode === 'binRightClick' ||
      cursor.mode === 'binMenuNavigate' ||
      world.recycleBin.trappedCharacterId !== null ||
      (isRecycleDistractMode && (cursor.interruptWindowTimer ?? 0) > 0);

    const isCommittedGoal =
      cursor.mode === 'trapMoveToPaintRect' ||
      cursor.mode === 'trapMoveToTarget' ||
      cursor.mode === 'trapDrawBox' ||
      cursor.mode === 'trapUpgradeThickness' ||
      cursor.mode === 'trapGrabCorner' ||
      cursor.mode === 'trapLowerThickness' ||
      cursor.mode === 'drawMoveToPaint' ||
      cursor.mode === 'windowGrab' ||
      cursor.mode === 'windowSmash' ||
      cursor.mode === 'windowWindup' ||
      cursor.mode === 'clearPaintBlocker' ||
      cursor.mode === 'openWindow' ||
      cursor.mode === 'openStartTrap' ||
      (!isDeletionFlow && isRecycleDistractMode);

    if (!isCommittedGoal && !isCursorInKidnapLockoutSequence(cursor)) {
      for (const s of stickmen) {
        s.cursorGrabbed = false;
      }
    }

    if (world.contextMenu.isOpen && world.contextMenu.targetKind === 'recycleBin') {
      closeContextMenu(world);
    }

    cursor.vx = (cursor.x >= fromX ? 1 : -1) * 340;
    cursor.vy = -220;
    if (!isCommittedGoal) {
      cursor.visual = 'pointer';
    }

    if (isDeletionFlow) {
      if (!cursorInterruptedThisTick) {
        cursor.interruptHitCount = (cursor.interruptHitCount ?? 0) + 1;
        cursor.interruptWindowTimer = 7.0;
        cursorInterruptedThisTick = true;
      }
      const hitCount = cursor.interruptHitCount ?? 1;
      if (hitCount >= 3) {
        cursor.stunTimer = 1.05;
        cursor.interruptHitCount = 0;
        // Finish any in-progress cage drag cleanly if stunned mid-drag
        for (const cage of world.selectionCages) {
          if (cage.active && cage.isDragging) {
            cage.isDragging = false;
            cage.rect = {
              x: Math.min(cage.startX, cage.endX),
              y: Math.min(cage.startY, cage.endY),
              width: Math.abs(cage.endX - cage.startX),
              height: Math.abs(cage.endY - cage.startY),
            };
          }
        }
        cursor.mode = world.recycleBin.trappedCharacterId ? 'binRightClick' : 'stalk';
        cursor.modeTimer = 0;
      } else {
        cursor.stunTimer = 0.14;
        if (world.recycleBin.trappedCharacterId || cursor.mode !== 'stalk') {
          cursor.mode = 'distractedChase';
          cursor.distractedTargetId = attackerId ?? player.id;
          cursor.modeTimer = 0;
        }
      }
      events.cursorDistracted = true;
    } else if (isCommittedGoal) {
      // Keep Cursor locked onto its active goal despite repeated player hits — only brief flinch
      cursor.stunTimer = Math.min(baseStunSec, 0.2);
      cursor.paintEdgeDragging = false;
    } else {
      cursor.stunTimer = baseStunSec;
      if (cursor.mode === 'grabCarry' || cursor.mode === 'grabApproach') {
        cursor.mode = 'stalk';
        cursor.modeTimer = 0;
      } else if (cursor.mode === 'stalk') {
        // If someone is trapped inside a Paint box and another eligible player attacks Cursor, trap them in a Selection Box (anti-spam)
        const activePaintBoxes = (world.paintTrapBoxes ?? []).filter((b) => b.active && !b.isDrawing);
        const atkStickman = findStickmanById(stickmen, attackerId);
        if (
          activePaintBoxes.length > 0 &&
          atkStickman &&
          activePaintBoxes.some((b) => b.targetStickmanId !== atkStickman.id) &&
          isStickmanEligibleForTrap(world, atkStickman) &&
          (cursor.selectionCageCooldown ?? 0) <= 0 &&
          !world.selectionCages.some((c) => c.active)
        ) {
          cursor.mode = 'distractedChase';
          cursor.distractedTargetId = atkStickman.id;
          cursor.selectionCageCooldown = 14.0;
          cursor.stunTimer = 0.16;
          cursor.modeTimer = 0;
          events.cursorDistracted = true;
        }
      }
    }
    addClickRipple(cursor, cursor.x, cursor.y, '#EF4444');
    events.impactX = cursor.x;
    events.impactY = cursor.y;
  };

  // Melee / sword swing / kick interacting directly with Open Context Menu options, Selection Cages, & Recycle Bin
  for (const atk of attackers) {
    const attacking =
      atk.isSwingingSword || atk.isPunching || Boolean(atk.isDashing) || Boolean(atk.isHangKicking);
    if (!attacking) continue;
    const atkStickman = findStickmanById(stickmen, atk.id) ?? player;
    const reachDist = atk.isSwingingSword ? 40 : 24;
    const strikeX = atk.isHangKicking
      ? (atk.kickFootX ?? atk.x + atk.facing * 22)
      : atk.x + atk.facing * reachDist;
    const strikeY = atk.isHangKicking ? (atk.kickFootY ?? atk.y + 6) : atk.y - 6;

    // Active-swing window ensures 1 melee strike = 1 Selection Box hit
    const isFreshMeleeStrike =
      atkStickman.attackTimer >= 0.14 ||
      atkStickman.swordSwingTimer >= 0.16 ||
      atkStickman.hangKickTimer >= 0.18 ||
      (atk.isPunching && atkStickman === player && atkStickman.attackTimer === 0);

    if (isFreshMeleeStrike) {
      for (let ci = world.selectionCages.length - 1; ci >= 0; ci--) {
        const cage = world.selectionCages[ci];
        if (!cage.active || cage.isDragging || cage.hitCooldown > 0) continue;
        if (atk.id === cage.targetStickmanId) {
          damageSelectionCage(world, cursor, cage, 'insideMelee', strikeX, strikeY, events);
          break;
        } else {
          const pad = atk.isSwingingSword ? 24 : 16;
          if (
            pointInRect(strikeX, strikeY, cage.rect, pad) ||
            pointInRect(atk.x, atk.y, cage.rect, 12)
          ) {
            damageSelectionCage(world, cursor, cage, 'allyMelee', strikeX, strikeY, events);
            break;
          }
        }
      }
    }

    const strikingBin =
      (world.recycleBin.trappedCharacterId !== null ||
        cursor.mode === 'binGrabApproach' ||
        cursor.mode === 'binGrabCarry' ||
        cursor.mode === 'clearBinBlocker' ||
        cursor.mode === 'binRightClick' ||
        cursor.mode === 'binMenuNavigate') &&
      pointInRect(strikeX, strikeY, world.recycleBin.rect, atk.isSwingingSword ? 26 : 16);

    if (world.contextMenu.isOpen && !world.contextMenu.pendingOptionId && !strikingBin) {
      for (const item of world.contextMenu.items) {
        if (
          pointInRect(strikeX, strikeY, item.rect, 10) ||
          pointInRect(atk.x, atk.y, item.rect, 0)
        ) {
          triggerContextMenuOption(world, item.id, stickmen, cursor, creatures, atkStickman, events);
          break;
        }
      }
    }

    const binFlowActive =
      world.recycleBin.trappedCharacterId !== null ||
      cursor.mode === 'binGrabApproach' ||
      cursor.mode === 'binGrabCarry' ||
      isCursorInKidnapLockoutSequence(cursor) ||
      cursor.mode === 'clearBinBlocker' ||
      cursor.mode === 'binRightClick' ||
      cursor.mode === 'binMenuNavigate';

    if (binFlowActive && world.recycleBin.hitCooldown <= 0 && canKidnappedPlayerHitCursor(cursor, atk.id)) {
      const pad = atk.isSwingingSword ? 26 : 16;
      if (
        pointInRect(strikeX, strikeY, world.recycleBin.rect, pad) ||
        pointInRect(atk.x, atk.y, world.recycleBin.rect, pad)
      ) {
        const binMidX = world.recycleBin.rect.x + world.recycleBin.rect.width * 0.5;
        const binMidY = world.recycleBin.rect.y + world.recycleBin.rect.height * 0.5;
        if (world.recycleBin.trappedCharacterId) {
          const hitRegistered = hitRecycleBin(
            world,
            stickmen,
            cursor,
            atk.superPowered ? 2 : 1,
            binMidX,
            binMidY,
            clampedDt,
            events,
            atkStickman
          );
          if (hitRegistered && world.recycleBin.trappedCharacterId) {
            triggerCursorHitAndDistraction(atk.id, binMidX, 0.52);
          }
        } else {
          world.recycleBin.hitCooldown = 0.14;
          world.recycleBin.shakeTimer = 0.28;
          world.recycleBin.hitFlash = 0.85;
          triggerCursorHitAndDistraction(atk.id, binMidX, 0.52);
        }
      }
    }

    if (
      (isFreshMeleeStrike || Boolean(atk.isDashing)) &&
      world.downloadedFile.active &&
      world.downloadedFile.hitCooldown <= 0
    ) {
      const dfRect = world.downloadedFile.rect;
      const pad = atk.isSwingingSword ? 26 : 18;
      const hitFile =
        pointInRect(strikeX, strikeY, dfRect, pad) ||
        pointInRect(atk.x, atk.y, dfRect, pad) ||
        pointInRect(atkStickman.points.lHand.x, atkStickman.points.lHand.y, dfRect, pad) ||
        pointInRect(atkStickman.points.rHand.x, atkStickman.points.rHand.y, dfRect, pad) ||
        pointInRect(atkStickman.points.lFoot.x, atkStickman.points.lFoot.y, dfRect, pad) ||
        pointInRect(atkStickman.points.rFoot.x, atkStickman.points.rFoot.y, dfRect, pad);
      if (hitFile) {
        const dMidX = dfRect.x + dfRect.width * 0.5;
        const dMidY = dfRect.y + dfRect.height * 0.5;
        hitDownloadedFile(world, cursor, dMidX, dMidY, events);
      }
    }
  }

  if (!cursorEnabled) {
    cursor.vx = 0;
    cursor.vy = 0;
    cursor.mode = 'stalk';
    cursor.visual = 'pointer';
    cursor.grabReachProgress = 0;
    cursor.targetAppId = null;
    cursor.activeCreatureId = null;
    cursor.targetStickmanId = null;
    cursor.distractedTargetId = null;
    cursor.distractedTimer = 0;
    cursor.spinAngle = 0;
    cursor.spinStartRadius = 0;
    cursor.cleaningTargetArea = false;
    cursor.drawBrushSelected = false;
    cursor.activeTask = null;
    cursor.taskQueue = [];
    cursor.kidnapLockTargetId = null;
    cursor.kidnapLiftPlan = null;
    cursor.kidnapLiftProgress = 0;
    cursor.kidnapTossTimer = 0;
    cursor.trail = [];
    world.paint.cursorPencilLocked = false;
    for (const st of stickmen) {
      st.cursorGrabbed = false;
    }
    for (let ci = creatures.length - 1; ci >= 0; ci--) {
      if (creatures[ci].status === 'drawing') {
        creatures.splice(ci, 1);
      }
    }
    for (const cage of world.selectionCages) {
      cage.isDragging = false;
    }
    for (const box of world.paintTrapBoxes ?? []) {
      box.isDrawing = false;
    }
  } else {
  // Melee / sword swing / dash / hanging-kick hitting Cursor outside drawing mode
  if (cursor.stunTimer <= 0 && cursor.mode !== 'drawing') {
    for (const atk of attackers) {
      if (!canKidnappedPlayerHitCursor(cursor, atk.id)) {
        continue;
      }
      const distCursorBody = Math.hypot(cursor.x - atk.x, cursor.y - atk.y);
      const distCursorKick =
        atk.isHangKicking && atk.kickFootX !== undefined && atk.kickFootY !== undefined
          ? Math.min(distCursorBody, Math.hypot(cursor.x - atk.kickFootX, cursor.y - atk.kickFootY))
          : distCursorBody;
      if (
        (atk.isSwingingSword && distCursorBody < 58) ||
        (atk.isPunching && distCursorBody < 42) ||
        (atk.isDashing && distCursorBody < 44) ||
        (atk.isHangKicking && distCursorKick < 48)
      ) {
        triggerCursorHitAndDistraction(atk.id, atk.x, 0.52);
        break;
      }
    }
  }

  // Release cursor-owned Thickness slider grab if Cursor left slider modes (e.g. stunned/interrupted)
  if (
    cursor.mode !== 'trapUpgradeThickness' &&
    cursor.mode !== 'trapLowerThickness' &&
    (cursor.trapThicknessThumbGrabbed || world.paint.cursorSliderDrag)
  ) {
    cursor.trapThicknessThumbGrabbed = false;
    world.paint.cursorSliderDrag = false;
    if (world.paint.activeDrag === 'size') {
      world.paint.activeDrag = 'none';
    }
    if (world.paint.hoverUiTarget === 'size') {
      world.paint.hoverUiTarget = null;
    }
  }

  // --- CURSOR AI STATE MACHINE ---
  if (cursor.stunTimer > 0) {
    cursor.x = clamp(cursor.x + cursor.vx * clampedDt, 16, world.width - 16);
    cursor.y = clamp(cursor.y + cursor.vy * clampedDt, 32, floorY - 30);
    cursor.vx *= Math.pow(0.05, clampedDt);
    cursor.vy *= Math.pow(0.05, clampedDt);
  } else if (cursor.mode === 'stalk') {
    cursor.visual = 'pointer';
    cursor.grabReachProgress = 0;
    player.cursorGrabbed = false;

    const hoverX = pPelvis.x + Math.sin(cursor.hoverPhase) * 105;
    const hoverY = clamp(
      pPelvis.y - 105 + Math.cos(cursor.hoverPhase * 1.4) * 24,
      64,
      world.height - TASKBAR_HEIGHT - 90
    );
    steerCursorToward(cursor, hoverX, hoverY, world, clampedDt, 560, 2200);

    if (
      (cursor.activeTask || (cursor.taskQueue?.length ?? 0) > 0) &&
      cursor.decisionCooldown <= 0.15 &&
      resumeCursorActiveTask(cursor, world, stickmen, creatures)
    ) {
      // Resumed interrupted/queued objective
    } else if (cursor.decisionCooldown <= 0) {
      const edgeCheck = isPlayerNearWindowEdgeTrap(world, player);
      const smashWindow = chooseOpenWindowForSmash(world, player);
      // Only players can launch the Browser, Settings, or Task Manager — the AI cursor never auto-opens them
      const closedApps = world.apps.filter(
        (a) =>
          a.id !== 'browser' &&
          a.id !== 'settings' &&
          a.id !== 'taskManager' &&
          (a.status === 'closed' || a.status === 'minimized')
      );
      const activeCreatures = creatures.filter((c) => c.status === 'active');
      const eligibleBinVictims = stickmen.filter(
        (s) => isStickmanEligibleForTrap(world, s) && isStickmanFreeForKidnap(world, s)
      );
      const eligibleTrapTargets = stickmen.filter((s) => isStickmanEligibleForTrap(world, s, true));
      const activePaintBoxes = (world.paintTrapBoxes ?? []).filter((b) => b.active && !b.isDrawing);
      const interveningRescuer =
        activePaintBoxes.length > 0 &&
        (cursor.selectionCageCooldown ?? 0) <= 0 &&
        !world.selectionCages.some((c) => c.active)
          ? stickmen
              .filter((s) => isStickmanEligibleForTrap(world, s))
              .find((s) => {
                if (!activePaintBoxes.some((b) => b.targetStickmanId !== s.id)) return false;
                const sPelvis = s.points.pelvis;
                const nearCursor = Math.hypot(sPelvis.x - cursor.x, sPelvis.y - cursor.y) < 135;
                const attacking =
                  s.attackTimer > 0.04 || s.swordSwingTimer > 0.04 || s.hangKickTimer > 0.04;
                const nearTrappedBox = activePaintBoxes.some((b) => {
                  const bx = b.rect.x + b.rect.width * 0.5;
                  const by = b.rect.y + b.rect.height * 0.5;
                  const d = Math.hypot(sPelvis.x - bx, sPelvis.y - by);
                  return (
                    d < 155 ||
                    (s.hasPaintTool &&
                      (s.carriedPaintToolId === 'eraser' || s.carriedPaintToolId === 'eyedropper') &&
                      d < 230)
                  );
                });
                return nearCursor || nearTrappedBox || (attacking && nearCursor);
              })
          : undefined;

      // 0. If someone is trapped in Recycle Bin, return to Recycle them
      if (world.recycleBin.trappedCharacterId) {
        cursor.mode = 'binRightClick';
        cursor.modeTimer = 0;
        setCursorActiveTask(cursor, { kind: 'bin_recycle', step: 'right_click_bin' });
      } else if (interveningRescuer) {
        // 0b. If another player is trapped in a Paint box and an eligible player intervenes, Selection-Box trap them (anti-spam cooldown)
        cursor.mode = 'distractedChase';
        cursor.distractedTargetId = interveningRescuer.id;
        cursor.selectionCageCooldown = 14.0;
        cursor.modeTimer = 0;
      } else if (isPlayerNearStartTrapZone(world, player) && cursor.startTrapCooldown <= 0) {
        // 1. Open Start Menu trap if player is near Start zone
        cursor.mode = 'openStartTrap';
        cursor.modeTimer = 0;
        setCursorActiveTask(cursor, { kind: 'open_start_trap', step: 'click_start' });
      } else if (edgeCheck.nearEdge && smashWindow && cursor.windowCooldown <= 0 && Math.random() < 0.48) {
        // 2. With a controlled chance, grab an open window to crush player near screen edge
        cursor.mode = 'windowGrab';
        cursor.targetAppId = smashWindow.id;
        cursor.modeTimer = 0;
        setCursorActiveTask(cursor, { kind: 'window_smash', step: 'grab', targetAppId: smashWindow.id });
      } else if (
        (cursor.paintTrapCooldown ?? 0) <= 0 &&
        eligibleTrapTargets.length > 0 &&
        Math.random() < ((cursor.paintTrapTotalCount ?? 0) === 0 ? 0.62 : 0.56)
      ) {
        // 2a. Paint Rectangle Box Trap strictly inside Paint Studio window bounds
        const chosenTrapTarget =
          eligibleTrapTargets.find((s) => s.id === player.id) ??
          eligibleTrapTargets[Math.floor(Math.random() * eligibleTrapTargets.length)];
        cursor.trapTargetStickmanId = chosenTrapTarget.id;
        cursor.trapWantReinforced =
          (cursor.paintTrapTotalCount ?? 0) >= 1 && !hasActiveReinforcedPaintBox(world);
        cursor.postTrapResumeDraw = false;
        cursor.trapRectSelected = false;
        cursor.paintEdgeDragging = false;
        cursor.mode = 'trapMoveToPaintRect';
        cursor.targetAppId = 'paint';
        cursor.modeTimer = 0;
        setCursorActiveTask(cursor, {
          kind: 'paint_trap',
          step: 'select_rect',
          targetStickmanId: chosenTrapTarget.id,
          trapWantReinforced: cursor.trapWantReinforced,
        });
      } else if (
        !world.recycleBin.trappedCharacterId &&
        (cursor.binCooldown ?? 0) <= 0 &&
        cursor.grabCooldown <= 0 &&
        eligibleBinVictims.length > 0 &&
        Math.random() < 0.38
      ) {
        // 2b. Capture a free player and drag them to the Recycle Bin
        const chosen = eligibleBinVictims[Math.floor(Math.random() * eligibleBinVictims.length)];
        cursor.targetStickmanId = chosen.id;
        cursor.grabAttemptDefenseCount = 0;
        cursor.grabAttemptTargetId = chosen.id;
        cursor.mode = 'binGrabApproach';
        cursor.modeTimer = 0;
        setCursorActiveTask(cursor, {
          kind: 'bin_kidnap',
          step: 'approach',
          targetStickmanId: chosen.id,
        });
      } else if (
        cursor.drawCooldown <= 0 &&
        activeCreatures.length < 2 &&
        !creatures.some((c) => c.status === 'drawing')
      ) {
        // 3. Draw a live Black Swordsman or Ink Colossus step-by-step inside Paint
        cursor.drawBrushSelected = false;
        cursor.cleaningTargetArea = false;
        cursor.paintEdgeDragging = false;
        cursor.mode = 'drawMoveToPaint';
        cursor.targetAppId = 'paint';
        cursor.modeTimer = 0;
        setCursorActiveTask(cursor, {
          kind: 'draw_creature',
          step: 'open_or_prepare',
          drawKind: cursor.preferredDrawKind ?? 'blackSwordsman',
          targetAppId: 'paint',
        });
      } else if (closedApps.length > 0) {
        const nearPlayerApp =
          closedApps.find(
            (a) => Math.abs(a.taskbarRect.x + a.taskbarRect.width * 0.5 - pPelvis.x) < 160
          ) ?? closedApps[Math.floor(Math.random() * closedApps.length)];
        cursor.mode = 'openWindow';
        cursor.targetAppId = nearPlayerApp.id;
        cursor.modeTimer = 0;
        setCursorActiveTask(cursor, {
          kind: 'open_window',
          step: 'click_taskbar',
          targetAppId: nearPlayerApp.id,
        });
      } else {
        cursor.decisionCooldown = 0.5;
      }
    }
  } else if (cursor.mode === 'binGrabApproach') {
    const victim = findStickmanById(stickmen, cursor.targetStickmanId) ?? player;
    if (!isStickmanFreeForKidnap(world, victim)) {
      clearCursorActiveTask(cursor);
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.4;
    } else {
      const dL = Math.hypot(victim.points.lFoot.x - cursor.x, victim.points.lFoot.y - cursor.y);
      const dR = Math.hypot(victim.points.rFoot.x - cursor.x, victim.points.rFoot.y - cursor.y);
      const limbKey: 'lFoot' | 'rFoot' = dL <= dR ? 'lFoot' : 'rFoot';
      const limbPt = victim.points[limbKey];

      const dist = steerCursorToward(cursor, limbPt.x, limbPt.y, world, clampedDt, 760, 3400);
      if (dist < 175) {
        cursor.visual = 'grab';
        cursor.grabReachProgress = clamp(1 - (dist - 28) / 147, 0.08, 0.78);
      } else {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
      }

      if (dist < 28 && victim.dashTimer <= 0 && victim.hurtTimer <= 0) {
        // Begin locked curved-lift kidnap sequence directly by the leg
        cursor.mode = 'binCurveLift';
        cursor.visual = 'grab';
        cursor.grabReachProgress = 1;
        cursor.targetStickmanId = victim.id;
        cursor.kidnapLockTargetId = victim.id;
        cursor.grabbedLimb = limbKey;
        cursor.grabHoldTime = 0;
        cursor.kidnapLiftProgress = 0;
        cursor.kidnapLiftPlan = buildCurvedLiftPlan(
          limbPt.x,
          limbPt.y,
          world.recycleBin.rect,
          world.width,
          world.height
        );
        cursor.modeTimer = 0;
        victim.cursorGrabbed = true;
        victim.wallClingSide = 0;
        victim.wallClingTimer = 0;
        victim.hangState = null;
        victim.hangPullUpTimer = 0;
        victim.ledgeClimbTimer = 0;
        victim.hangKickTimer = 0;
        victim.attackTimer = 0;
        victim.swordSwingTimer = 0;
        victim.dashTimer = 0;
        victim.standingSurface = null;
        victim.insideWindowId = null;
        victim.grounded = false;
        addClickRipple(cursor, limbPt.x, limbPt.y, '#F97316');
        events.grabbedPlayer = true;
        events.impactX = limbPt.x;
        events.impactY = limbPt.y;
      } else if (cursor.modeTimer > 2.6) {
        clearCursorActiveTask(cursor);
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        cursor.mode = 'stalk';
        cursor.binCooldown = 2.5;
        cursor.decisionCooldown = 0.5;
      }
    }
  } else if (cursor.mode === 'binSpinWindup') {
    // Steps 3 & 4: Fast circular spin sweeping into the leg to grab it (victim counter-hits are locked out)
    const victim = findStickmanById(stickmen, cursor.targetStickmanId ?? cursor.kidnapLockTargetId) ?? player;
    if (!isStickmanFreeForKidnap(world, victim)) {
      clearCursorActiveTask(cursor);
      victim.cursorGrabbed = false;
      cursor.spinAngle = 0;
      cursor.spinStartRadius = 0;
      cursor.kidnapLockTargetId = null;
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.4;
    } else {
      cursor.kidnapLockTargetId = victim.id;
      const dL = Math.hypot(victim.points.lFoot.x - cursor.x, victim.points.lFoot.y - cursor.y);
      const dR = Math.hypot(victim.points.rFoot.x - cursor.x, victim.points.rFoot.y - cursor.y);
      const limbKey: 'lFoot' | 'rFoot' = dL <= dR ? 'lFoot' : 'rFoot';
      const limbPt = victim.points[limbKey];

      if (cursor.modeTimer <= clampedDt * 1.5 || !(cursor.spinStartRadius && cursor.spinStartRadius > 0)) {
        const d0 = Math.hypot(cursor.x - limbPt.x, cursor.y - limbPt.y);
        cursor.spinStartAngle = Math.atan2(cursor.y - limbPt.y, cursor.x - limbPt.x);
        cursor.spinStartRadius = clamp(Math.max(28, d0), 28, 76);
      }

      const SPIN_DUR = 0.28;
      const p = clamp(cursor.modeTimer / SPIN_DUR, 0, 1);
      const theta = (cursor.spinStartAngle ?? 0) + p * Math.PI * 3.0;
      const rad = (cursor.spinStartRadius ?? 36) * (1 - Math.pow(p, 1.15));
      const arcX = clamp(limbPt.x + Math.cos(theta) * rad, 10, world.width - 10);
      const arcY = clamp(limbPt.y + Math.sin(theta) * rad, 10, world.height - 10);
      cursor.vx = (arcX - cursor.x) / Math.max(0.001, clampedDt);
      cursor.vy = (arcY - cursor.y) / Math.max(0.001, clampedDt);
      cursor.x = arcX;
      cursor.y = arcY;
      cursor.spinAngle = (cursor.spinAngle ?? 0) + 36 * clampedDt;

      const dist = Math.hypot(limbPt.x - cursor.x, limbPt.y - cursor.y);
      if (cursor.modeTimer >= 0.1) {
        cursor.visual = 'grab';
        cursor.grabReachProgress = clamp(0.25 + (cursor.modeTimer - 0.1) * 4.5, 0.25, 0.94);
      } else {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
      }

      if (p >= 1 || (cursor.modeTimer >= 0.24 && dist < 14)) {
        cursor.spinAngle = 0;
        cursor.spinStartRadius = 0;
        cursor.x = clamp(limbPt.x, 10, world.width - 10);
        cursor.y = clamp(limbPt.y, 10, world.height - 10);
        cursor.vx = 0;
        cursor.vy = 0;
        cursor.grabbedLimb = limbKey;
        cursor.targetStickmanId = victim.id;
        cursor.kidnapLockTargetId = victim.id;
        cursor.grabHoldTime = 0;
        cursor.kidnapLiftProgress = 0;
        cursor.kidnapLiftPlan = buildCurvedLiftPlan(
          cursor.x,
          cursor.y,
          world.recycleBin.rect,
          world.width,
          world.height
        );
        cursor.mode = 'binCurveLift';
        cursor.visual = 'grab';
        cursor.grabReachProgress = 1;
        cursor.modeTimer = 0;

        victim.cursorGrabbed = true;
        victim.wallClingSide = 0;
        victim.wallClingTimer = 0;
        victim.hangState = null;
        victim.hangPullUpTimer = 0;
        victim.ledgeClimbTimer = 0;
        victim.hangKickTimer = 0;
        victim.attackTimer = 0;
        victim.swordSwingTimer = 0;
        victim.dashTimer = 0;
        victim.standingSurface = null;
        victim.insideWindowId = null;
        victim.grounded = false;
        addClickRipple(cursor, limbPt.x, limbPt.y, '#F97316');
        events.grabbedPlayer = true;
        events.impactX = limbPt.x;
        events.impactY = limbPt.y;
      }
    }
  } else if (cursor.mode === 'binCurveLift') {
    // Step 5: Small curved clearance lift starting fast, slowing briefly near top, curving directly toward Recycle Bin
    cursor.visual = 'grab';
    cursor.grabReachProgress = 1;
    cursor.spinAngle = 0;
    cursor.grabHoldTime += clampedDt;
    const victim = findStickmanById(stickmen, cursor.targetStickmanId ?? cursor.kidnapLockTargetId) ?? player;
    if (!isStickmanFreeForKidnap(world, victim)) {
      clearCursorActiveTask(cursor);
      victim.cursorGrabbed = false;
      cursor.kidnapLockTargetId = null;
      cursor.kidnapLiftPlan = null;
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.decisionCooldown = 0.5;
    } else {
      victim.cursorGrabbed = true;
      cursor.kidnapLockTargetId = victim.id;
      const plan =
        cursor.kidnapLiftPlan ??
        (cursor.kidnapLiftPlan = buildCurvedLiftPlan(
          cursor.x,
          cursor.y,
          world.recycleBin.rect,
          world.width,
          world.height
        ));
      cursor.kidnapLiftProgress = Math.min(1, (cursor.kidnapLiftProgress ?? 0) + clampedDt / 0.48);
      const u = curvedLiftTimeToParam(cursor.kidnapLiftProgress);
      const pos = evaluateCurvedLiftPosition(plan, u);
      const clampedX = clamp(pos.x, 10, world.width - 10);
      const clampedY = clamp(pos.y, 10, world.height - 10);
      cursor.vx = (clampedX - cursor.x) / Math.max(0.001, clampedDt);
      cursor.vy = (clampedY - cursor.y) / Math.max(0.001, clampedDt);
      cursor.x = clampedX;
      cursor.y = clampedY;

      pullStickmanByGrabbedLimb(cursor, victim, world, clampedDt);

      if (cursor.kidnapLiftProgress >= 1) {
        cursor.mode = 'binSteadyTransit';
        cursor.modeTimer = 0;
      }
    }
  } else if (cursor.mode === 'binSteadyTransit') {
    // Step 6: Direct normal-speed transit toward Recycle Bin (not overly fast)
    cursor.visual = 'grab';
    cursor.grabReachProgress = 1;
    cursor.spinAngle = 0;
    cursor.grabHoldTime += clampedDt;
    const victim = findStickmanById(stickmen, cursor.targetStickmanId ?? cursor.kidnapLockTargetId) ?? player;
    if (!isStickmanFreeForKidnap(world, victim)) {
      clearCursorActiveTask(cursor);
      victim.cursorGrabbed = false;
      cursor.kidnapLockTargetId = null;
      cursor.kidnapLiftPlan = null;
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.decisionCooldown = 0.5;
    } else {
      victim.cursorGrabbed = true;
      cursor.kidnapLockTargetId = victim.id;
      const bin = world.recycleBin.rect;
      const binDropX = bin.x + bin.width * 0.5;
      const binDropY = Math.max(36, bin.y - 10);
      const dx = binDropX - cursor.x;
      const dy = binDropY - cursor.y;
      const dist = Math.hypot(dx, dy);
      const STEADY_SPEED = 420;
      if (dist > 0.001) {
        const step = Math.min(dist, STEADY_SPEED * clampedDt);
        const nx = dx / dist;
        const ny = dy / dist;
        cursor.vx = nx * STEADY_SPEED;
        cursor.vy = ny * STEADY_SPEED;
        cursor.x = clamp(cursor.x + nx * step, 10, world.width - 10);
        cursor.y = clamp(cursor.y + ny * step, 10, world.height - 10);
      } else {
        cursor.vx = 0;
        cursor.vy = 0;
      }

      pullStickmanByGrabbedLimb(cursor, victim, world, clampedDt);

      if (dist <= 22 || cursor.modeTimer >= 3.2) {
        cursor.mode = 'binTossDrop';
        cursor.kidnapTossTimer = 0;
        cursor.modeTimer = 0;
      }
    }
  } else if (cursor.mode === 'binTossDrop') {
    // Step 7: Toss player cleanly into the Recycle Bin opening
    cursor.spinAngle = 0;
    cursor.grabHoldTime += clampedDt;
    cursor.kidnapTossTimer = (cursor.kidnapTossTimer ?? 0) + clampedDt;
    const victim = findStickmanById(stickmen, cursor.targetStickmanId ?? cursor.kidnapLockTargetId) ?? player;
    if (!isStickmanFreeForKidnap(world, victim)) {
      clearCursorActiveTask(cursor);
      victim.cursorGrabbed = false;
      cursor.kidnapLockTargetId = null;
      cursor.kidnapLiftPlan = null;
      cursor.kidnapTossTimer = 0;
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.decisionCooldown = 0.5;
    } else {
      const bin = world.recycleBin.rect;
      const binDropX = bin.x + bin.width * 0.5;
      const tossY = bin.y + 12;
      steerCursorToward(cursor, binDropX, tossY, world, clampedDt, 460, 2600);
      const tossFrac = clamp((cursor.kidnapTossTimer ?? 0) / 0.12, 0, 1);
      cursor.visual = 'grab';
      cursor.grabReachProgress = Math.max(0.2, 1 - tossFrac * 0.8);
      victim.cursorGrabbed = true;
      pullStickmanByGrabbedLimb(cursor, victim, world, clampedDt);

      if ((cursor.kidnapTossTimer ?? 0) >= 0.12) {
        victim.cursorGrabbed = false;
        victim.trappedInBin = true;
        world.recycleBin.trappedCharacterId = stickmanIdToCharacterId(victim.id);
        world.recycleBin.rescueHits = 0;
        world.recycleBin.shakeTimer = 0.32;
        world.recycleBin.hitFlash = 0.85;
        cursor.kidnapLockTargetId = null;
        cursor.kidnapLiftPlan = null;
        cursor.kidnapLiftProgress = 0;
        cursor.kidnapTossTimer = 0;
        cursor.grabAttemptDefenseCount = 0;
        addClickRipple(cursor, binDropX, bin.y + 18, '#F97316');
        events.capturedInBin = true;
        events.impactX = binDropX;
        events.impactY = bin.y + 18;

        cursor.mode = 'binRightClick';
        setCursorActiveTask(cursor, { kind: 'bin_recycle', step: 'right_click_bin' });
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        cursor.modeTimer = 0;
      }
    }
  } else if (cursor.mode === 'binGrabCarry') {
    cursor.visual = 'grab';
    cursor.grabReachProgress = 1;
    cursor.grabHoldTime += clampedDt;
    const victim = findStickmanById(stickmen, cursor.targetStickmanId) ?? player;
    if (!isStickmanFreeForKidnap(world, victim)) {
      clearCursorActiveTask(cursor);
      victim.cursorGrabbed = false;
      cursor.kidnapLockTargetId = null;
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.decisionCooldown = 0.5;
    } else {
      // Hand off legacy binGrabCarry cleanly into the smooth curved lift + steady transit sequence
      cursor.kidnapLockTargetId = victim.id;
      cursor.kidnapLiftProgress = 0;
      cursor.kidnapLiftPlan = buildCurvedLiftPlan(
        cursor.x,
        cursor.y,
        world.recycleBin.rect,
        world.width,
        world.height
      );
      cursor.mode = 'binCurveLift';
      cursor.modeTimer = 0;
    }
  } else if (cursor.mode === 'clearBinBlocker') {
    if (!world.recycleBin.trappedCharacterId) {
      clearCursorActiveTask(cursor);
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.4;
    } else {
      const binRect = world.recycleBin.rect;
      const blocker =
        world.apps.find((a) => a.id === cursor.targetAppId) ?? findRecycleBinBlockerWindow(world);
      const stillBlocksBin =
        blocker &&
        (blocker.status === 'open' || blocker.status === 'opening') &&
        blocker.animProgress > 0.35 &&
        blocker.currentRect.x < binRect.x + binRect.width + 6 &&
        blocker.currentRect.x + blocker.currentRect.width > binRect.x - 6 &&
        blocker.currentRect.y < binRect.y + binRect.height + 6 &&
        blocker.currentRect.y + blocker.currentRect.height > binRect.y - 6;

      if (!stillBlocksBin || !blocker) {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        cursor.mode = 'binRightClick';
        setCursorActiveTask(cursor, { kind: 'bin_recycle', step: 'right_click_bin' });
        cursor.modeTimer = 0;
      } else if (blocker.isMaximized || blocker.maximizeProgress > 0.1) {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        const maxBtn = blocker.maximizeButtonRect;
        const tx = maxBtn.width > 0 ? maxBtn.x + maxBtn.width * 0.5 : blocker.currentRect.x + blocker.currentRect.width - 38;
        const ty = maxBtn.height > 0 ? maxBtn.y + maxBtn.height * 0.5 : blocker.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
        const dist = steerCursorToward(cursor, tx, ty, world, clampedDt, 920, 4200);
        if (dist < 18 || cursor.modeTimer > 0.9) {
          addClickRipple(cursor, tx, ty, blocker.accent);
          toggleMaximizeAppFromStickman(world, blocker.id);
          cursor.modeTimer = 0;
        }
      } else {
        const br = blocker.currentRect;
        const gripX = br.x + br.width * 0.5;
        const gripY = br.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
        const distToGrip = Math.hypot(cursor.x - gripX, cursor.y - gripY);
        if (cursor.visual !== 'grab' && distToGrip > 26) {
          if (distToGrip < 85) {
            cursor.visual = 'grab';
            cursor.grabReachProgress = clamp(1 - (distToGrip - 26) / 59, 0.08, 0.72);
          } else {
            cursor.visual = 'pointer';
            cursor.grabReachProgress = 0;
          }
          steerCursorToward(cursor, gripX, gripY, world, clampedDt, 920, 4200);
          if (cursor.modeTimer > 1.3) {
            minimizeAppFromStickman(world, blocker.id);
            cursor.visual = 'pointer';
            cursor.grabReachProgress = 0;
            cursor.mode = 'binRightClick';
            cursor.modeTimer = 0;
          }
        } else {
          if (cursor.visual !== 'grab' || (cursor.grabReachProgress ?? 0) < 0.95) {
            cursor.visual = 'grab';
            cursor.grabReachProgress = 1;
            addClickRipple(cursor, gripX, gripY, blocker.accent);
          }
          const minBx = 12;
          const maxBx = Math.max(12, world.width - br.width - 12);
          const minBy = 12;
          const maxBy = Math.max(12, world.height - TASKBAR_HEIGHT - br.height - 12);
          const candidates = [
            { x: clamp(binRect.x + binRect.width + 20, minBx, maxBx), y: clamp(br.y, minBy, maxBy) },
            { x: clamp(binRect.x - br.width - 20, minBx, maxBx), y: clamp(br.y, minBy, maxBy) },
            { x: clamp(br.x, minBx, maxBx), y: clamp(binRect.y + binRect.height + 20, minBy, maxBy) },
            { x: clamp(br.x, minBx, maxBx), y: clamp(binRect.y - br.height - 20, minBy, maxBy) },
          ];
          const clearCand =
            candidates.find(
              (c) =>
                c.x >= binRect.x + binRect.width + 10 ||
                c.x + br.width <= binRect.x - 10 ||
                c.y >= binRect.y + binRect.height + 10 ||
                c.y + br.height <= binRect.y - 10
            ) ?? null;

          if (!clearCand) {
            minimizeAppFromStickman(world, blocker.id);
            cursor.visual = 'pointer';
            cursor.grabReachProgress = 0;
            cursor.mode = 'binRightClick';
            cursor.modeTimer = 0;
          } else {
            const moveRes = moveWindowByCursor(world, blocker.id, clearCand.x, clearCand.y, clampedDt, 820);
            cursor.x = blocker.currentRect.x + blocker.currentRect.width * 0.5;
            cursor.y = blocker.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
            resolveStickmanWorldNow(player, world, clampedDt);

            const blockedDrag =
              Math.abs(moveRes.dx) < 0.15 &&
              Math.abs(moveRes.dy) < 0.15 &&
              cursor.modeTimer > 0.35;
            if (cursor.modeTimer > 1.5 || blockedDrag) {
              minimizeAppFromStickman(world, blocker.id);
              cursor.visual = 'pointer';
              cursor.grabReachProgress = 0;
              cursor.mode = 'binRightClick';
              cursor.modeTimer = 0;
            }
          }
        }
      }
    }
  } else if (cursor.mode === 'binRightClick') {
    cursor.visual = 'pointer';
    cursor.grabReachProgress = 0;
    if (!world.recycleBin.trappedCharacterId) {
      clearCursorActiveTask(cursor);
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.5;
    } else {
      const blocker = findRecycleBinBlockerWindow(world);
      if (blocker) {
        cursor.targetAppId = blocker.id;
        cursor.mode = 'clearBinBlocker';
        cursor.modeTimer = 0;
        setCursorActiveTask(cursor, {
          kind: 'bin_recycle',
          step: 'clear_blocker',
          targetAppId: blocker.id,
        });
      } else {
        const bin = world.recycleBin.rect;
        const clickX = bin.x + bin.width * 0.6;
        const clickY = bin.y + bin.height * 0.45;
        const dist = steerCursorToward(cursor, clickX, clickY, world, clampedDt, 640, 2800);
        if (dist < 18 && cursor.modeTimer >= 0.14) {
          openContextMenu(
            world,
            bin.x + bin.width + 6,
            bin.y + 10,
            'recycleBin',
            world.recycleBin.trappedCharacterId
          );
          addClickRipple(cursor, clickX, clickY, '#38BDF8');
          events.openedContextMenu = true;
          events.impactX = clickX;
          events.impactY = clickY;
          cursor.mode = 'binMenuNavigate';
          setCursorActiveTask(cursor, { kind: 'bin_recycle', step: 'click_recycle' });
          cursor.modeTimer = 0;
          cursor.menuHoverTimer = 0;
        } else if (cursor.modeTimer > 3.2) {
          cursor.mode = 'stalk';
          cursor.decisionCooldown = 0.5;
        }
      }
    }
  } else if (cursor.mode === 'binMenuNavigate') {
    cursor.visual = 'pointer';
    cursor.grabReachProgress = 0;
    if (!world.contextMenu.isOpen || !world.recycleBin.trappedCharacterId) {
      clearCursorActiveTask(cursor);
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.5;
    } else if (world.contextMenu.pendingOptionId) {
      // Keep cursor poised over the pressed option during brief pressed feedback
      const pendingItem = world.contextMenu.items.find((it) => it.id === world.contextMenu.pendingOptionId);
      if (pendingItem) {
        const tx = pendingItem.rect.x + pendingItem.rect.width * 0.42;
        const ty = pendingItem.rect.y + pendingItem.rect.height * 0.5;
        steerCursorToward(cursor, tx, ty, world, clampedDt, 285, 2200);
        updateContextMenuHover(world, cursor.x, cursor.y);
      }
    } else {
      const recycleItem = world.contextMenu.items.find((it) => it.id === 'recycle');
      if (!recycleItem) {
        closeContextMenu(world);
        clearCursorActiveTask(cursor);
        cursor.mode = 'stalk';
        cursor.decisionCooldown = 0.5;
      } else if (cursor.modeTimer >= 0.22) {
        const tx = recycleItem.rect.x + recycleItem.rect.width * 0.42;
        const ty = recycleItem.rect.y + recycleItem.rect.height * 0.5;
        // Move horizontally into the menu column first, then glide smoothly down to Recycle
        const navX = Math.abs(cursor.x - tx) > 22 ? tx : tx;
        const navY = Math.abs(cursor.x - tx) > 28 ? Math.min(cursor.y, world.contextMenu.y + 18) : ty;
        steerCursorToward(cursor, navX, navY, world, clampedDt, 285, 2200);
        const hoverIdx = updateContextMenuHover(world, cursor.x, cursor.y);
        if (hoverIdx >= 0 && world.contextMenu.items[hoverIdx]?.id === 'recycle') {
          cursor.menuHoverTimer = (cursor.menuHoverTimer ?? 0) + clampedDt;
          if (cursor.menuHoverTimer >= 0.28) {
            triggerContextMenuOption(world, 'recycle', stickmen, cursor, creatures, null, events);
          }
        }
      }
    }
  } else if (cursor.mode === 'distractedChase') {
    const target = findStickmanById(stickmen, cursor.distractedTargetId);
    if (!target || target.eliminated || target.trappedInBin || isStickmanProtectedByHiddenPaintTrap(world, target.id)) {
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      if (!resumeCursorActiveTask(cursor, world, stickmen, creatures)) {
        cursor.mode = 'stalk';
        cursor.modeTimer = 0;
        cursor.decisionCooldown = 0.4;
      }
    } else {
      const tPelvis = target.points.pelvis;
      const dist = steerCursorToward(cursor, tPelvis.x, tPelvis.y, world, clampedDt, 760, 3600);
      if (dist < 165) {
        cursor.visual = 'grab';
        cursor.grabReachProgress = clamp(1 - (dist - 32) / 133, 0.08, 0.78);
      } else {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
      }
      if (dist < 32 && cursor.modeTimer > 0.12 && target.dashTimer <= 0) {
        if (!isStickmanEligibleForTrap(world, target) || isStickmanProtectedByHiddenPaintTrap(world, target.id)) {
          cursor.visual = 'pointer';
          cursor.grabReachProgress = 0;
          if (!resumeCursorActiveTask(cursor, world, stickmen, creatures)) {
            cursor.mode = 'stalk';
            cursor.modeTimer = 0;
          }
        } else {
          cursor.mode = 'distractedCarrySlam';
          cursor.visual = 'grab';
          cursor.grabReachProgress = 1;
          cursor.grabHoldTime = 0;
          cursor.modeTimer = 0;
          target.cursorGrabbed = true;
          target.wallClingSide = 0;
          target.wallClingTimer = 0;
          target.hangState = null;
          target.hangPullUpTimer = 0;
          target.ledgeClimbTimer = 0;
          target.hangKickTimer = 0;
          target.standingSurface = null;
          target.insideWindowId = null;
          target.grounded = false;

          const safeTarget = getSafeSelectionCageWallTarget(world, tPelvis.x, tPelvis.y, floorY);
          cursor.smashDirection = safeTarget.wallDir;
          cursor.throwTargetX = safeTarget.throwTargetX;
          cursor.throwTargetY = safeTarget.throwTargetY;
          addClickRipple(cursor, tPelvis.x, tPelvis.y, '#F97316');
          events.grabbedPlayer = true;
          events.impactX = tPelvis.x;
          events.impactY = tPelvis.y;
        }
      }
    }
  } else if (cursor.mode === 'distractedCarrySlam') {
    cursor.visual = 'grab';
    cursor.grabReachProgress = 1;
    cursor.grabHoldTime += clampedDt;
    const target = findStickmanById(stickmen, cursor.distractedTargetId);
    if (!target || target.eliminated || target.trappedInBin || isStickmanProtectedByHiddenPaintTrap(world, target.id)) {
      if (target) target.cursorGrabbed = false;
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      if (!resumeCursorActiveTask(cursor, world, stickmen, creatures)) {
        cursor.mode = 'stalk';
        cursor.modeTimer = 0;
      }
    } else {
      target.cursorGrabbed = true;
      const dist = steerCursorToward(
        cursor,
        cursor.throwTargetX,
        cursor.throwTargetY,
        world,
        clampedDt,
        1080,
        6200
      );

      const grabbedPt = target.points.pelvis;
      const pullDx = clamp(cursor.x - grabbedPt.x, -56, 56);
      const pullDy = clamp(cursor.y - grabbedPt.y, -56, 56);
      for (const k of Object.keys(target.points) as Array<keyof typeof target.points>) {
        const weight = k === 'pelvis' ? 0.94 : 0.8;
        target.points[k].x += pullDx * weight;
        target.points[k].y += pullDy * weight;
        target.points[k].prevX = target.points[k].x;
        target.points[k].prevY = target.points[k].y;
      }
      resolveStickmanWorldNow(target, world, clampedDt);

      const atWall =
        Math.abs(target.points.pelvis.x - cursor.throwTargetX) < 22 ||
        (dist < 26 && cursor.grabHoldTime >= 0.14) ||
        cursor.modeTimer > 1.25;

      if (atWall) {
        target.cursorGrabbed = false;
        const wallDir = cursor.smashDirection;
        const cageW = 112;
        const cageH = 114;
        const cageMarginX = SCREEN_MARGIN + 8;
        const cageMarginTop = SCREEN_MARGIN + 8;
        const cageX = clamp(
          wallDir === -1 ? 18 : world.width - 18 - cageW,
          cageMarginX,
          Math.max(cageMarginX, world.width - cageMarginX - cageW)
        );
        const cageBottom = clamp(cursor.throwTargetY + 48, Math.min(260, floorY), floorY);
        const cageTop = Math.max(cageMarginTop, cageBottom - cageH);

        // Hard wall slam damage & impact
        target.squashX = 0.62;
        target.squashY = 1.36;
        target.hp = Math.max(0, target.hp - 16);
        target.hurtTimer = 0.34;
        target.hurtFlash = 1.0;
        target.invulnTimer = 0.45;
        events.crushedAtEdge = true;
        events.smashedPlayer = true;
        events.impactX = target.points.pelvis.x;
        events.impactY = target.points.pelvis.y;
        addClickRipple(cursor, events.impactX, events.impactY, '#EF4444');

        // Position slammed player inside the upcoming Selection Box bounds
        const centerTargetX = cageX + cageW * 0.5;
        const centerTargetY = cageBottom - 44;
        const shiftX = centerTargetX - target.points.pelvis.x;
        const shiftY = centerTargetY - target.points.pelvis.y;
        for (const k of Object.keys(target.points) as Array<keyof typeof target.points>) {
          target.points[k].x += shiftX;
          target.points[k].y += shiftY;
          target.points[k].prevX = target.points[k].x;
          target.points[k].prevY = target.points[k].y;
        }
        clampStickmanToViewport(target, world.width, world.height);

        // Remove any prior cage for this target and start dragging translucent blue Windows Selection Box
        for (let ci = world.selectionCages.length - 1; ci >= 0; ci--) {
          if (world.selectionCages[ci].targetStickmanId === target.id) {
            world.selectionCages.splice(ci, 1);
          }
        }
        const startX = wallDir === -1 ? cageX : cageX + cageW;
        const startY = cageTop;
        const endX = wallDir === -1 ? cageX + cageW : cageX;
        const endY = cageBottom;
        world.selectionCages.push({
          active: true,
          isDragging: true,
          targetStickmanId: target.id,
          rect: { x: startX, y: startY, width: 4, height: 4 },
          startX,
          startY,
          endX,
          endY,
          dragProgress: 0,
          allyMeleeHits: 0,
          swordHits: 0,
          insideMeleeHits: 0,
          hitCooldown: 0,
          hitFlash: 0,
          shakeTimer: 0,
        });

        cursor.x = startX;
        cursor.y = startY;
        cursor.vx = 0;
        cursor.vy = 0;
        cursor.mode = 'distractedDrawCage';
        cursor.visual = 'pointer';
        cursor.modeTimer = 0;
      }
    }
  } else if (cursor.mode === 'distractedDrawCage') {
    cursor.visual = 'pointer';
    const cage = world.selectionCages.find(
      (c) => c.active && c.isDragging && c.targetStickmanId === cursor.distractedTargetId
    );
    if (!cage) {
      if (!resumeCursorActiveTask(cursor, world, stickmen, creatures)) {
        cursor.mode = 'stalk';
        cursor.modeTimer = 0;
        cursor.decisionCooldown = 0.4;
      }
    } else {
      cage.dragProgress = Math.min(1, cage.dragProgress + clampedDt / 0.24);
      const ease = 1 - Math.pow(1 - cage.dragProgress, 2);
      const curX = cage.startX + (cage.endX - cage.startX) * ease;
      const curY = cage.startY + (cage.endY - cage.startY) * ease;
      cage.rect = {
        x: Math.min(cage.startX, curX),
        y: Math.min(cage.startY, curY),
        width: Math.max(4, Math.abs(curX - cage.startX)),
        height: Math.max(4, Math.abs(curY - cage.startY)),
      };
      cursor.x = clamp(curX, 10, world.width - 10);
      cursor.y = clamp(curY, 10, world.height - 10);

      if (cage.dragProgress >= 1) {
        cage.isDragging = false;
        cage.rect = {
          x: Math.min(cage.startX, cage.endX),
          y: Math.min(cage.startY, cage.endY),
          width: Math.abs(cage.endX - cage.startX),
          height: Math.abs(cage.endY - cage.startY),
        };
        events.selectionBoxTrapped = true;
        events.impactX = cage.endX;
        events.impactY = cage.endY;
        cursor.selectionCageCooldown = Math.max(cursor.selectionCageCooldown ?? 0, 14.0);
        addClickRipple(cursor, cage.endX, cage.endY, '#38BDF8');

        // Resume remembered active task (Recycle elimination or prior interrupted task)
        if (!resumeCursorActiveTask(cursor, world, stickmen, creatures)) {
          cursor.mode = 'stalk';
          cursor.modeTimer = 0;
          cursor.decisionCooldown = 0.5;
        }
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
      clearCursorActiveTask(cursor);
      cursor.startTrapCooldown = 5.5;
      cursor.mode = 'stalk';
      cursor.modeTimer = 0;
      cursor.decisionCooldown = 0.9;
    } else if (cursor.modeTimer > 2.2) {
      clearCursorActiveTask(cursor);
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.5;
    }
  } else if (cursor.mode === 'openWindow') {
    cursor.visual = 'pointer';
    const app = world.apps.find((a) => a.id === cursor.targetAppId);
    if (
      !app ||
      app.id === 'browser' ||
      app.id === 'settings' ||
      app.id === 'taskManager' ||
      (app.status !== 'closed' && app.status !== 'minimized')
    ) {
      clearCursorActiveTask(cursor);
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
        clearCursorActiveTask(cursor);
        cursor.mode = 'stalk';
        cursor.modeTimer = 0;
        cursor.decisionCooldown = 0.95;
      } else if (cursor.modeTimer > 2.4) {
        clearCursorActiveTask(cursor);
        cursor.mode = 'stalk';
        cursor.decisionCooldown = 0.5;
      }
    }
  } else if (cursor.mode === 'grabApproach') {
    if (!isStickmanFreeForKidnap(world, player)) {
      clearCursorActiveTask(cursor);
      player.cursorGrabbed = false;
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.5;
    } else {
      const dL = Math.hypot(player.points.lFoot.x - cursor.x, player.points.lFoot.y - cursor.y);
      const dR = Math.hypot(player.points.rFoot.x - cursor.x, player.points.rFoot.y - cursor.y);
      const limbKey: 'lFoot' | 'rFoot' = dL <= dR ? 'lFoot' : 'rFoot';
      const limbPt = player.points[limbKey];

      const dist = steerCursorToward(cursor, limbPt.x, limbPt.y, world, clampedDt, 740, 3400);
      if (dist < 175) {
        cursor.visual = 'grab';
        cursor.grabReachProgress = clamp(1 - (dist - 28) / 147, 0.08, 0.78);
      } else {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
      }
      if (dist < 28 && player.dashTimer <= 0 && player.hurtTimer <= 0) {
        cursor.mode = 'grabCarry';
        cursor.visual = 'grab';
        cursor.grabReachProgress = 1;
        cursor.grabbedLimb = limbKey;
        cursor.grabHoldTime = 0;
        cursor.modeTimer = 0;
        player.cursorGrabbed = true;
        player.wallClingSide = 0;
        player.wallClingTimer = 0;
        player.hangState = null;
        player.hangPullUpTimer = 0;
        player.ledgeClimbTimer = 0;
        player.hangKickTimer = 0;
        player.standingSurface = null;
        player.insideWindowId = null;
        player.grounded = false;
        const throwRight = pPelvis.x < world.width * 0.5;
        cursor.throwTargetX = throwRight ? world.width * 0.78 : world.width * 0.22;
        cursor.throwTargetY = clamp(world.height * 0.3, 70, world.height - 260);
        addClickRipple(cursor, limbPt.x, limbPt.y, '#F97316');
        events.grabbedPlayer = true;
        events.impactX = limbPt.x;
        events.impactY = limbPt.y;
      } else if (cursor.modeTimer > 2.1) {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        cursor.mode = 'stalk';
        cursor.grabCooldown = 2.0;
        cursor.decisionCooldown = 0.5;
      }
    }
  } else if (cursor.mode === 'grabCarry') {
    if (!isStickmanFreeForKidnap(world, player)) {
      clearCursorActiveTask(cursor);
      player.cursorGrabbed = false;
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.5;
    } else {
      cursor.visual = 'grab';
      cursor.grabReachProgress = 1;
      cursor.grabHoldTime += clampedDt;
      player.cursorGrabbed = true;

    const liftY = clamp(world.height * 0.22, 65, world.height - TASKBAR_HEIGHT - 220);
    // First lift straight up swiftly so the player clears the floor immediately and dangles upside-down cleanly
    const isInitialLift = cursor.grabHoldTime < 0.28;
    const targetX = isInitialLift ? cursor.x : cursor.throwTargetX;
    steerCursorToward(
      cursor,
      targetX,
      liftY,
      world,
      clampedDt,
      isInitialLift ? 1280 : 780,
      isInitialLift ? 6800 : 3600
    );

    const grabbedPt = player.points[cursor.grabbedLimb];
    const pullDx = clamp(cursor.x - grabbedPt.x, -44, 44);
    const pullDy = clamp(cursor.y - grabbedPt.y, -48, 48);
    const allKeys = Object.keys(player.points) as Array<keyof typeof player.points>;
    for (const k of allKeys) {
      const weight = k === cursor.grabbedLimb ? 0.94 : 0.78;
      player.points[k].x += pullDx * weight;
      player.points[k].y += pullDy * weight;
      player.points[k].prevX = player.points[k].x;
      player.points[k].prevY = player.points[k].y;
    }
    resolveStickmanWorldNow(player, world, clampedDt);

    if (cursor.grabHoldTime >= 0.62) {
      const throwDir = cursor.throwTargetX >= pPelvis.x ? 1 : -1;
      const throwVx = throwDir * 420;
      // Zero vertical velocity on release so the player does not inherit cursor speed and falls naturally
      launchStickmanWithVelocity(player, throwVx, 0, clampedDt, false);
      for (const k of allKeys) {
        player.points[k].prevY = player.points[k].y;
      }
      player.cursorGrabbed = false;
      addClickRipple(cursor, cursor.x, cursor.y, '#EF4444');
      events.threwPlayer = true;
      events.impactX = cursor.x;
      events.impactY = cursor.y;

      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.grabCooldown = 3.4;
      cursor.decisionCooldown = 1.0;
      cursor.modeTimer = 0;
    }
    }
  } else if (cursor.mode === 'windowGrab') {
    const app = world.apps.find((a) => a.id === cursor.targetAppId);
    if (!app || app.status !== 'open' || app.isMaximized || app.maximizeProgress > 0.1) {
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.mode = 'stalk';
      cursor.windowCooldown = Math.max(cursor.windowCooldown, 1.5);
      cursor.decisionCooldown = 0.45;
      cursor.modeTimer = 0;
    } else {
      const gripX = app.currentRect.x + app.currentRect.width * 0.5;
      const gripY = app.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
      const dist = steerCursorToward(cursor, gripX, gripY, world, clampedDt, 780, 3600);
      if (dist < 75) {
        cursor.visual = 'grab';
        cursor.grabReachProgress = clamp(1 - (dist - 24) / 51, 0.1, 0.75);
      } else {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
      }
      if (dist < 24) {
        const edgeCheck = isPlayerNearWindowEdgeTrap(world, player);
        if (!edgeCheck.nearEdge || player.insideWindowId === app.id) {
          cursor.visual = 'pointer';
          cursor.grabReachProgress = 0;
          cursor.mode = 'stalk';
          cursor.windowCooldown = Math.max(cursor.windowCooldown, 1.4);
          cursor.decisionCooldown = 0.5;
          cursor.modeTimer = 0;
        } else {
          bringWindowToFront(world, app.id);
          cursor.smashDirection = edgeCheck.edgeSide;
          cursor.smashCount = 0;
          cursor.smashMaxRepeats = 3;
          cursor.smashCooldown = 0;
          cursor.mode = 'windowSmash';
          cursor.visual = 'grab';
          cursor.grabReachProgress = 1;
          cursor.modeTimer = 0;
          addClickRipple(cursor, gripX, gripY, app.accent);
        }
      } else if (cursor.modeTimer > 1.8) {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        cursor.mode = 'stalk';
        cursor.windowCooldown = Math.max(cursor.windowCooldown, 1.8);
        cursor.decisionCooldown = 0.5;
        cursor.modeTimer = 0;
      }
    }
  } else if (cursor.mode === 'windowSmash') {
    cursor.visual = 'grab';
    cursor.grabReachProgress = 1;
    const app = world.apps.find((a) => a.id === cursor.targetAppId);
    if (
      !app ||
      app.status !== 'open' ||
      app.isMaximized ||
      app.maximizeProgress > 0.1 ||
      player.insideWindowId === app.id
    ) {
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.windowCooldown = Math.max(cursor.windowCooldown, 2.0);
      cursor.decisionCooldown = 0.5;
      cursor.modeTimer = 0;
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
          : Math.min(Math.max(10, maxRightEdgeX - r.width), pPelvis.x - r.width + 42);
      const desiredY = clamp(
        pPelvis.y - r.height * 0.52,
        10,
        Math.max(10, world.height - TASKBAR_HEIGHT - r.height - 6)
      );

      const moveRes = moveWindowByCursor(world, app.id, desiredX, desiredY, clampedDt, 820);
      cursor.x = app.currentRect.x + app.currentRect.width * 0.5;
      cursor.y = app.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;

      resolveStickmanWorldNow(player, world, clampedDt, { appId: app.id, dir });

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
        (Math.abs(moveRes.dx) < 0.2 && Math.abs(moveRes.dy) < 0.2 && cursor.modeTimer > 0.32)
      ) {
        if (isPinnedAtEdge && vertAligned && cursor.smashCount < cursor.smashMaxRepeats) {
          cursor.mode = 'windowWindup';
          cursor.modeTimer = 0;
        } else {
          cursor.mode = 'stalk';
          cursor.visual = 'pointer';
          cursor.grabReachProgress = 0;
          cursor.windowCooldown = 3.2;
          cursor.decisionCooldown = 0.85;
          cursor.modeTimer = 0;
        }
      }
    }
  } else if (cursor.mode === 'windowWindup') {
    cursor.visual = 'grab';
    cursor.grabReachProgress = 1;
    const app = world.apps.find((a) => a.id === cursor.targetAppId);
    if (
      !app ||
      app.status !== 'open' ||
      app.isMaximized ||
      app.maximizeProgress > 0.1 ||
      player.insideWindowId === app.id
    ) {
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.windowCooldown = Math.max(cursor.windowCooldown, 2.0);
      cursor.decisionCooldown = 0.4;
      cursor.modeTimer = 0;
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
          cursor.grabReachProgress = 0;
          cursor.windowCooldown = 3.6;
          cursor.decisionCooldown = 0.9;
          cursor.modeTimer = 0;
        }
      }
    }
  } else if (cursor.mode === 'clearPaintBlocker') {
    const paint = world.apps.find((a) => a.id === 'paint');
    const blocker = world.apps.find((a) => a.id === cursor.targetAppId);
    if (
      !paint ||
      paint.status !== 'open' ||
      !blocker ||
      blocker.status !== 'open' ||
      blocker.isMaximized ||
      blocker.maximizeProgress > 0.1
    ) {
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.windowCooldown = Math.max(cursor.windowCooldown, 2.0);
      cursor.mode = paint && paint.status === 'open' ? 'drawMoveToPaint' : 'stalk';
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

      if (!stillOverlaps) {
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        cursor.mode = 'drawMoveToPaint';
        cursor.targetAppId = 'paint';
        cursor.modeTimer = 0;
      } else {
        const gripX = br.x + br.width * 0.5;
        const gripY = br.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
        const distToGrip = Math.hypot(cursor.x - gripX, cursor.y - gripY);
        if (cursor.visual !== 'grab' && distToGrip > 26) {
          if (distToGrip < 85) {
            cursor.visual = 'grab';
            cursor.grabReachProgress = clamp(1 - (distToGrip - 26) / 59, 0.08, 0.72);
          } else {
            cursor.visual = 'pointer';
            cursor.grabReachProgress = 0;
          }
          steerCursorToward(cursor, gripX, gripY, world, clampedDt, 880, 3800);
          if (cursor.modeTimer > 1.3) {
            cursor.visual = 'pointer';
            cursor.grabReachProgress = 0;
            cursor.windowCooldown = Math.max(cursor.windowCooldown, 2.5);
            bringWindowToFront(world, 'paint');
            cursor.mode = 'drawMoveToPaint';
            cursor.targetAppId = 'paint';
            cursor.modeTimer = 0;
          }
        } else {
          if (cursor.visual !== 'grab' || (cursor.grabReachProgress ?? 0) < 0.95) {
            cursor.visual = 'grab';
            cursor.grabReachProgress = 1;
            addClickRipple(cursor, gripX, gripY, blocker.accent);
          }
          // Pick a reachable target on desktop that actually clears Paint (left, right, above, or below)
          const minBx = 12;
          const maxBx = Math.max(12, world.width - br.width - 12);
          const minBy = 12;
          const maxBy = Math.max(12, world.height - TASKBAR_HEIGHT - br.height - 12);
          const candidates = [
            { x: clamp(pr.x - br.width - 20, minBx, maxBx), y: clamp(br.y, minBy, maxBy) },
            { x: clamp(pr.x + pr.width + 20, minBx, maxBx), y: clamp(br.y, minBy, maxBy) },
            { x: clamp(br.x, minBx, maxBx), y: clamp(pr.y - br.height - 20, minBy, maxBy) },
            { x: clamp(br.x, minBx, maxBx), y: clamp(pr.y + pr.height + 20, minBy, maxBy) },
          ];
          const clearCand =
            candidates.find(
              (c) =>
                c.x >= pr.x + pr.width + 12 ||
                c.x + br.width <= pr.x - 12 ||
                c.y >= pr.y + pr.height + 12 ||
                c.y + br.height <= pr.y - 12
            ) ?? candidates[0];

          const moveRes = moveWindowByCursor(world, blocker.id, clearCand.x, clearCand.y, clampedDt, 760);
          cursor.x = blocker.currentRect.x + blocker.currentRect.width * 0.5;
          cursor.y = blocker.currentRect.y + WINDOW_TITLEBAR_HEIGHT * 0.5;
          resolveStickmanWorldNow(player, world, clampedDt);

          const blockedDrag =
            Math.abs(moveRes.dx) < 0.15 &&
            Math.abs(moveRes.dy) < 0.15 &&
            cursor.modeTimer > 0.35;
          if (cursor.modeTimer > 1.35 || blockedDrag) {
            cursor.visual = 'pointer';
            cursor.grabReachProgress = 0;
            cursor.windowCooldown = Math.max(cursor.windowCooldown, 2.8);
            bringWindowToFront(world, 'paint');
            cursor.mode = 'drawMoveToPaint';
            cursor.targetAppId = 'paint';
            cursor.modeTimer = 0;
          }
        }
      }
    }
  } else if (cursor.mode === 'drawMoveToPaint') {
    const paint = world.apps.find((a) => a.id === 'paint')!;
    const escStage = cursor.drawEscalationStage ?? 0;
    const drawKind: DrawnCreatureKind = cursor.preferredDrawKind ?? 'blackSwordsman';

    if (!cursor.activeTask || cursor.activeTask.kind !== 'draw_creature') {
      setCursorActiveTask(cursor, {
        kind: 'draw_creature',
        step: 'open_or_prepare',
        drawKind,
        targetAppId: 'paint',
      });
    }

    // Escalation Stage 2 / 3+: before drawing next threat, divert to trap an eligible player inside Paint Studio first (unless already done for this draw cycle)
    if (escStage >= 2 && !cursor.postTrapResumeDraw) {
      const eligible = stickmen.filter((s) => isStickmanEligibleForTrap(world, s, true));
      if (eligible.length > 0) {
        const chosen =
          eligible.find((s) => s.id === player.id) ??
          eligible[Math.floor(Math.random() * eligible.length)];
        cursor.trapTargetStickmanId = chosen.id;
        cursor.trapWantReinforced = escStage >= 3 && !hasActiveReinforcedPaintBox(world);
        cursor.postTrapResumeDraw = true;
        cursor.drawBrushSelected = false;
        cursor.cleaningTargetArea = false;
        cursor.trapRectSelected = false;
        cursor.paintEdgeDragging = false;
        cursor.pendingDrawYOffset = 0;
        cursor.mode = 'trapMoveToPaintRect';
        cursor.targetAppId = 'paint';
        cursor.modeTimer = 0;
      }
    }

    if (cursor.mode !== 'drawMoveToPaint') {
      // Redirected to Paint trap above
    } else if (paint.status === 'closed' || paint.status === 'minimized') {
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.drawBrushSelected = false;
      setCursorActiveTask(cursor, {
        kind: 'draw_creature',
        step: 'open_paint',
        drawKind,
        targetAppId: 'paint',
      });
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
        clearCursorActiveTask(cursor);
        cursor.mode = 'stalk';
        cursor.decisionCooldown = 0.5;
      }
    } else if (paint.status === 'opening') {
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      const { cx, cy } = getPaintCanvasCenter(paint, cursor.pendingDrawYOffset ?? 0);
      steerCursorToward(cursor, cx, cy, world, clampedDt, 880, 3800);
      cursor.modeTimer = 0;
    } else if (paint.status === 'open') {
      const pr = paint.currentRect;
      const appsTopFirst = getAppsInZOrder(world, true);
      const paintZIndex = appsTopFirst.findIndex((a) => a.id === 'paint');
      const occludingApps = appsTopFirst.filter((other, zi) => {
        if (other.id === 'paint' || other.status !== 'open' || zi >= paintZIndex) return false;
        const br = other.currentRect;
        return (
          br.x < pr.x + pr.width + 8 &&
          br.x + br.width > pr.x - 8 &&
          br.y < pr.y + pr.height + 8 &&
          br.y + br.height > pr.y - 8
        );
      });
      const draggableBlocker =
        cursor.windowCooldown <= 0
          ? occludingApps.find((o) => !o.isMaximized && o.maximizeProgress <= 0.1)
          : undefined;
      if (draggableBlocker) {
        cursor.paintEdgeDragging = false;
        cursor.mode = 'clearPaintBlocker';
        cursor.targetAppId = draggableBlocker.id;
        cursor.visual = 'pointer';
        cursor.grabReachProgress = 0;
        cursor.modeTimer = 0;
      } else {
        if (occludingApps.length > 0) {
          bringWindowToFront(world, 'paint');
        }
        const desiredLevel = escStage >= 3 ? 2 : escStage === 2 ? 2 : escStage === 1 ? 1 : 0;
        const wantMaximize = escStage >= 3;
        const resizingOrMaxing = stepCursorResizeOrMaximizePaint(
          cursor,
          paint,
          world,
          desiredLevel,
          wantMaximize,
          clampedDt
        );
        if (!resizingOrMaxing) {
          if (world.paint.layout.toolButtons.length === 0 || world.paint.layout.swatchRects.length === 0) {
            computePaintLayout(paint.currentRect, world.paint);
          }
          const desiredDrawColor = drawKind === 'inkColossus' ? '#8B5CF6' : '#1E293B';
          const cr = world.paint.layout.canvasRect;
          const { cy: defaultCy } = getPaintCanvasCenter(paint, 0);
          let drawYOff = 0;
          if (escStage >= 3) {
            const desiredTopPad = drawKind === 'inkColossus' ? 76 : 44;
            if (cr.height > 80) {
              const targetDrawCy = Math.min(defaultCy - 56, cr.y + desiredTopPad);
              drawYOff = Math.min(-48, Math.round(targetDrawCy - defaultCy));
            } else {
              drawYOff = -48;
            }
          }
          cursor.pendingDrawYOffset = drawYOff;
          const { cx, cy } = getPaintCanvasCenter(paint, drawYOff);

          // Target canvas zone where the cursor intends to draw -> scan for existing scribbles
          const padX = drawKind === 'inkColossus' ? 88 : 74;
          const padY = drawKind === 'inkColossus' ? 84 : 72;
          const tLeft = Math.max(cr.x, cx - padX);
          const tTop = Math.max(cr.y, cy - padY);
          const tRight = Math.min(cr.x + cr.width, cx + padX);
          const tBottom = Math.min(cr.y + cr.height, cy + padY);
          const drawTargetRect = {
            x: tLeft,
            y: tTop,
            width: Math.max(0, tRight - tLeft),
            height: Math.max(0, tBottom - tTop),
          };
          const scribbleSpot =
            drawTargetRect.width > 8 && drawTargetRect.height > 8
              ? findNextPaintInkClusterInWorldRect(world.paint, drawTargetRect)
              : null;

          if (scribbleSpot) {
            cursor.cleaningTargetArea = true;
            cursor.drawBrushSelected = false;
            setCursorActiveTask(cursor, {
              kind: 'draw_creature',
              step: 'erase_scribbles',
              drawKind,
              targetAppId: 'paint',
            });

            if (world.paint.tool !== 'eraser') {
              const eraserBtn = world.paint.layout.toolButtons.find((b) => b.id === 'eraser');
              const ex = eraserBtn ? eraserBtn.rect.x + eraserBtn.rect.width * 0.5 : paint.currentRect.x + 24;
              const ey = eraserBtn
                ? eraserBtn.rect.y + eraserBtn.rect.height * 0.5
                : paint.currentRect.y + WINDOW_TITLEBAR_HEIGHT + 68;
              cursor.visual = 'pointer';
              cursor.grabReachProgress = 0;
              const eDist = steerCursorToward(cursor, ex, ey, world, clampedDt, 1080, 5200);
              if (eDist < 16 || cursor.modeTimer > 1.5) {
                world.paint.tool = 'eraser';
                cursor.modeTimer = 0;
                addClickRipple(cursor, ex, ey, paint.accent);
              }
            } else {
              cursor.visual = 'pen';
              cursor.grabReachProgress = 0;
              const scrubDist = steerCursorToward(
                cursor,
                scribbleSpot.wx,
                scribbleSpot.wy,
                world,
                clampedDt,
                1180,
                5600
              );
              // Scrub canvas pixels as eraser approaches/passes over scribbles
              if (scrubDist < 42 || cursor.modeTimer > 0.45) {
                const eraseRad = Math.max(20, world.paint.eraserSize);
                erasePaintCanvasPixelsAt(world.paint, scribbleSpot.cx, scribbleSpot.cy, eraseRad);
                if (cr.width > 0 && cr.height > 0 && pointInRect(cursor.x, cursor.y, cr)) {
                  const curCx = ((cursor.x - cr.x) / cr.width) * world.paint.canvasWidth;
                  const curCy = ((cursor.y - cr.y) / cr.height) * world.paint.canvasHeight;
                  erasePaintCanvasPixelsAt(world.paint, curCx, curCy, eraseRad);
                }
              }
            }
          } else {
            cursor.cleaningTargetArea = false;
            const needBrushClick = world.paint.tool !== 'brush';
            const needPaletteSwitch =
              world.paint.color.toUpperCase() !== desiredDrawColor.toUpperCase() &&
              world.paint.layout.swatchRects.length > 0;

            if (needBrushClick) {
              setCursorActiveTask(cursor, {
                kind: 'draw_creature',
                step: 'select_brush',
                drawKind,
                targetAppId: 'paint',
              });
              const brushBtn = world.paint.layout.toolButtons.find((b) => b.id === 'brush');
              const bx = brushBtn ? brushBtn.rect.x + brushBtn.rect.width * 0.5 : paint.currentRect.x + 24;
              const by = brushBtn
                ? brushBtn.rect.y + brushBtn.rect.height * 0.5
                : paint.currentRect.y + WINDOW_TITLEBAR_HEIGHT + 48;
              cursor.visual = 'pointer';
              cursor.grabReachProgress = 0;
              const bDist = steerCursorToward(cursor, bx, by, world, clampedDt, 1080, 5200);
              if (bDist < 16 || cursor.modeTimer > 1.8) {
                world.paint.tool = 'brush';
                cursor.drawBrushSelected = true;
                cursor.modeTimer = 0;
                addClickRipple(cursor, bx, by, paint.accent);
              }
            } else if (needPaletteSwitch) {
              cursor.drawBrushSelected = true;
              setCursorActiveTask(cursor, {
                kind: 'draw_creature',
                step: 'select_color',
                drawKind,
                targetAppId: 'paint',
              });
              const swatch = findPaintSwatchForColor(world, desiredDrawColor);
              if (swatch) {
                cursor.visual = 'pointer';
                cursor.grabReachProgress = 0;
                const swCx = swatch.rect.x + swatch.rect.width * 0.5;
                const swCy = swatch.rect.y + swatch.rect.height * 0.5;
                const swDist = steerCursorToward(cursor, swCx, swCy, world, clampedDt, 980, 4600);
                if (swDist < 16 || cursor.modeTimer > 1.8) {
                  world.paint.color = swatch.color;
                  syncPickerFromColor(world.paint);
                  cursor.modeTimer = 0;
                  addClickRipple(cursor, swCx, swCy, swatch.color);
                }
              } else {
                world.paint.color = desiredDrawColor;
                syncPickerFromColor(world.paint);
              }
            } else {
              cursor.drawBrushSelected = true;
              setCursorActiveTask(cursor, {
                kind: 'draw_creature',
                step: 'move_to_canvas',
                drawKind,
                targetAppId: 'paint',
              });
              cursor.visual = 'pen';
              cursor.grabReachProgress = 0;
              const dist = steerCursorToward(cursor, cx, cy, world, clampedDt, 900, 4000);
              if (dist < 22) {
                const creature = createSketchCreatureInPaint(paint, drawKind);
                creature.color = world.paint.color;
                // Apply stage vertical offset cleanly when Stage 3+ draws higher inside maximized Paint
                if (Math.abs(drawYOff) > 1) {
                  for (let pi = 0; pi < creature.points.length; pi++) {
                    creature.points[pi].y += drawYOff;
                    creature.points[pi].prevY = creature.points[pi].y;
                    creature.localOffsets[pi].dy += drawYOff;
                  }
                }
                clampCreatureToPaintBounds(creature, world);
                creatures.push(creature);
                cursor.activeCreatureId = creature.id;
                cursor.drawSequenceCount = (cursor.drawSequenceCount ?? 0) + 1;
                cursor.preferredDrawKind = drawKind === 'blackSwordsman' ? 'inkColossus' : 'blackSwordsman';
                cursor.postTrapResumeDraw = false;
                cursor.drawBrushSelected = true;
                cursor.cleaningTargetArea = false;
                setCursorActiveTask(cursor, {
                  kind: 'draw_creature',
                  step: 'drawing',
                  drawKind,
                  targetAppId: 'paint',
                });
                cursor.mode = 'drawing';
                cursor.modeTimer = 0;
                events.startedDrawing = true;
              } else if (cursor.modeTimer > 2.8) {
                cursor.postTrapResumeDraw = false;
                cursor.drawBrushSelected = false;
                cursor.cleaningTargetArea = false;
                clearCursorActiveTask(cursor);
                cursor.mode = 'stalk';
                cursor.visual = 'pointer';
                cursor.decisionCooldown = 0.5;
              }
            }
          }
        }
      }
    } else {
      cursor.postTrapResumeDraw = false;
      cursor.drawBrushSelected = false;
      cursor.cleaningTargetArea = false;
      cursor.paintEdgeDragging = false;
      clearCursorActiveTask(cursor);
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.decisionCooldown = 0.4;
    }
  } else if (cursor.mode === 'drawing') {
    cursor.visual = 'pen';
    cursor.grabReachProgress = 0;
    cursor.drawBrushSelected = true;
    const paint = world.apps.find((a) => a.id === 'paint')!;
    const creature = creatures.find((c) => c.id === cursor.activeCreatureId && c.status === 'drawing');

    if (!creature) {
      cursor.drawBrushSelected = false;
      clearCursorActiveTask(cursor);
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
        clampCreatureToViewport(creature, world.width, world.height);
        clampCreatureToPaintBounds(creature, world);
      }

      // Cursor stops drawing ONLY when the player closes/minimizes the Paint window
      const closedPaint = paint.status === 'closing' || paint.status === 'closed';
      const minimizedPaint = paint.status === 'minimizing' || paint.status === 'minimized';

      if (closedPaint || minimizedPaint) {
        awakenDrawnCreature(creature, player);
        events.interruptedDrawing = true;
        events.awakenedCreature = true;
        const core = getCreatureCorePoint(creature);
        events.impactX = core.x;
        events.impactY = core.y;
        addClickRipple(cursor, cursor.x, cursor.y, '#FB923C');

        cursor.drawBrushSelected = false;
        clearCursorActiveTask(cursor);
        cursor.mode = 'stalk';
        cursor.visual = 'pointer';
        cursor.activeCreatureId = null;
        cursor.drawEscalationStage = Math.min(3, (cursor.drawEscalationStage ?? 0) + 1);
        cursor.pendingDrawYOffset = 0;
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

          cursor.drawBrushSelected = false;
          clearCursorActiveTask(cursor);
          cursor.mode = 'stalk';
          cursor.visual = 'pointer';
          cursor.activeCreatureId = null;
          cursor.pendingDrawYOffset = 0;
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

              cursor.drawBrushSelected = false;
              clearCursorActiveTask(cursor);
              cursor.mode = 'stalk';
              cursor.visual = 'pointer';
              cursor.activeCreatureId = null;
              cursor.pendingDrawYOffset = 0;
              cursor.drawCooldown = 7.5;
              cursor.decisionCooldown = 1.0;
            }
          }
        }
      }
    }
  } else if (cursor.mode === 'trapMoveToPaintRect') {
    cursor.grabReachProgress = 0;
    const paint = world.apps.find((a) => a.id === 'paint');
    const preTarget =
      findStickmanById(stickmen, cursor.trapTargetStickmanId) ??
      stickmen.find((s) => isStickmanEligibleForTrap(world, s, true));

    if (!paint || !preTarget || !isStickmanEligibleForTrap(world, preTarget, paint.status === 'open')) {
      cursor.postTrapResumeDraw = false;
      cursor.trapRectSelected = false;
      cursor.paintEdgeDragging = false;
      cursor.visual = 'pointer';
      cursor.mode = 'stalk';
      cursor.paintTrapCooldown = 3.0;
      cursor.decisionCooldown = 0.4;
    } else if (paint.status === 'closed' || paint.status === 'minimized') {
      cursor.visual = 'pointer';
      const tx = paint.taskbarRect.x + paint.taskbarRect.width * 0.5;
      const ty = paint.taskbarRect.y + paint.taskbarRect.height * 0.5;
      const dist = steerCursorToward(cursor, tx, ty, world, clampedDt, 1180, 5600);
      if (dist < 18) {
        addClickRipple(cursor, tx, ty, paint.accent);
        if (openAppFromStickman(world, 'paint')) {
          events.openedAppId = 'paint';
          cursor.modeTimer = 0;
        }
      } else if (cursor.modeTimer > 2.2) {
        cursor.postTrapResumeDraw = false;
        cursor.trapRectSelected = false;
        cursor.mode = 'stalk';
        cursor.paintTrapCooldown = 3.0;
        cursor.decisionCooldown = 0.5;
      }
    } else if (paint.status === 'opening') {
      cursor.visual = 'pointer';
      const pr = paint.currentRect;
      steerCursorToward(cursor, pr.x + 28, pr.y + WINDOW_TITLEBAR_HEIGHT + 72, world, clampedDt, 1180, 5600);
      cursor.modeTimer = 0;
    } else if (paint.status === 'open') {
      bringWindowToFront(world, 'paint');
      const escStage = cursor.drawEscalationStage ?? 0;
      const wantMaximize = escStage >= 3;
      const desiredExpandLevel =
        escStage >= 3 ? 2 : (cursor.paintTrapTotalCount ?? 0) >= 1 || escStage >= 2 ? 2 : 1;

      const resizingOrMaxing = stepCursorResizeOrMaximizePaint(
        cursor,
        paint,
        world,
        desiredExpandLevel,
        wantMaximize,
        clampedDt
      );

      if (!resizingOrMaxing) {
        if (world.paint.layout.toolButtons.length === 0 || world.paint.layout.swatchRects.length === 0) {
          computePaintLayout(paint.currentRect, world.paint);
        }

        const wantReinforced =
          (cursor.trapWantReinforced || (cursor.paintTrapTotalCount ?? 0) >= 1) &&
          !hasActiveReinforcedPaintBox(world);
        cursor.trapWantReinforced = wantReinforced;
        const desiredTrapColor = wantReinforced ? '#6366F1' : '#EF4444';
        const needRectClick = world.paint.tool !== 'rect';

        if (needRectClick) {
          const rectBtn = world.paint.layout.toolButtons.find((b) => b.id === 'rect');
          const tx = rectBtn ? rectBtn.rect.x + rectBtn.rect.width * 0.5 : paint.currentRect.x + 28;
          const ty = rectBtn
            ? rectBtn.rect.y + rectBtn.rect.height * 0.5
            : paint.currentRect.y + WINDOW_TITLEBAR_HEIGHT + 80;
          cursor.visual = 'pointer';
          const dist = steerCursorToward(cursor, tx, ty, world, clampedDt, 1250, 6200);
          if (dist < 18 || cursor.modeTimer > 1.8) {
            world.paint.tool = 'rect';
            cursor.trapRectSelected = true;
            cursor.modeTimer = 0;
            setActivePaintSize(world.paint, 4);
            addClickRipple(cursor, tx, ty, world.paint.color);
          }
        } else if (
          world.paint.color.toUpperCase() !== desiredTrapColor.toUpperCase() &&
          world.paint.layout.swatchRects.length > 0
        ) {
          const sw = findPaintSwatchForColor(world, desiredTrapColor);
          if (sw) {
            const sx = sw.rect.x + sw.rect.width * 0.5;
            const sy = sw.rect.y + sw.rect.height * 0.5;
            cursor.visual = 'pointer';
            const swDist = steerCursorToward(cursor, sx, sy, world, clampedDt, 1250, 6200);
            if (swDist < 16 || cursor.modeTimer > 1.8) {
              world.paint.color = sw.color;
              syncPickerFromColor(world.paint);
              cursor.modeTimer = 0;
              addClickRipple(cursor, sx, sy, sw.color);
            }
          } else {
            world.paint.color = desiredTrapColor;
            syncPickerFromColor(world.paint);
          }
        } else {
          cursor.trapTargetStickmanId = preTarget.id;
          cursor.mode = 'trapMoveToTarget';
          cursor.visual = 'pen';
          cursor.modeTimer = 0;
        }
      }
    } else {
      cursor.postTrapResumeDraw = false;
      cursor.trapRectSelected = false;
      cursor.paintEdgeDragging = false;
      cursor.visual = 'pointer';
      cursor.mode = 'stalk';
      cursor.decisionCooldown = 0.4;
    }
  } else if (cursor.mode === 'trapMoveToTarget') {
    cursor.visual = 'pen';
    cursor.grabReachProgress = 0;
    const target = findStickmanById(stickmen, cursor.trapTargetStickmanId);
    const paint = world.apps.find((a) => a.id === 'paint');
    const directRect =
      target && paint && paint.status === 'open'
        ? computeDirectPaintTrapRect(world, target)
        : null;
    if (!target || !isStickmanEligibleForTrap(world, target, true) || !directRect) {
      cursor.postTrapResumeDraw = false;
      cursor.trapRectSelected = false;
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.decisionCooldown = 0.5;
    } else {
      // Draw the Paint box strictly inside Paint Studio around target — no wall slam, no grab/yank!
      const dist = steerCursorToward(cursor, directRect.x, directRect.y, world, clampedDt, 1450, 7400);

      if (dist < 26 || cursor.modeTimer > 0.72) {
        const wantReinforced =
          Boolean(cursor.trapWantReinforced) && !hasActiveReinforcedPaintBox(world);
        const nextStage: 1 | 2 = wantReinforced ? 2 : 1;
        const boxColor =
          world.paint.color.toUpperCase() === '#FFFFFF' ||
          world.paint.color.toUpperCase() === '#F8FAFC'
            ? nextStage >= 2
              ? '#6366F1'
              : '#EF4444'
            : world.paint.color;

        if (!world.paintTrapBoxes) world.paintTrapBoxes = [];
        for (let bi = world.paintTrapBoxes.length - 1; bi >= 0; bi--) {
          if (world.paintTrapBoxes[bi].targetStickmanId === target.id) {
            world.paintTrapBoxes.splice(bi, 1);
          }
        }
        const startX = directRect.x;
        const startY = directRect.y;
        const endX = directRect.x + directRect.width;
        const endY = directRect.y + directRect.height;
        const newBox: PaintTrapBoxState = {
          id: nextTrapBoxId++,
          active: true,
          isDrawing: true,
          targetStickmanId: target.id,
          insideWindowId: directRect.insideWindowId,
          attachedWindowId: directRect.insideWindowId,
          stage: nextStage,
          isReinforced: false,
          wallThickness: 3.5,
          targetWallThickness: nextStage >= 2 ? 11.5 : 3.5,
          upgradeProgress: 0,
          color: boxColor,
          rect: { x: startX, y: startY, width: 4, height: 4 },
          startX,
          startY,
          endX,
          endY,
          drawProgress: 0,
          soloHits: 0,
          soloHitsRequired: 3,
          walls: {
            top: { intact: true, melt: 0, erased: false, hitFlash: 0 },
            right: { intact: true, melt: 0, erased: false, hitFlash: 0 },
            bottom: { intact: true, melt: 0, erased: false, hitFlash: 0 },
            left: { intact: true, melt: 0, erased: false, hitFlash: 0 },
          },
          tightened: false,
          tightenCorner: null,
          tightenProgress: 0,
          cornerHandlesVisible: nextStage >= 2,
          hitCooldown: 0,
          hitFlash: 0,
          shakeTimer: 0,
        };
        world.paintTrapBoxes.push(newBox);
        cursor.activeTrapBoxId = newBox.id;
        cursor.trapSlammedAtEdge = false;
        cursor.x = startX;
        cursor.y = startY;
        cursor.vx = 0;
        cursor.vy = 0;
        cursor.mode = 'trapDrawBox';
        cursor.visual = 'pen';
        cursor.grabReachProgress = 0;
        cursor.modeTimer = 0;
        addClickRipple(cursor, startX, startY, boxColor);
      }
    }
  } else if (cursor.mode === 'trapDrawBox') {
    cursor.visual = 'pen';
    cursor.grabReachProgress = 0;
    const box = (world.paintTrapBoxes ?? []).find(
      (b) => b.id === cursor.activeTrapBoxId && b.active && b.isDrawing
    );
    const target = box ? findStickmanById(stickmen, box.targetStickmanId) : undefined;
    if (!box || !target) {
      cursor.postTrapResumeDraw = false;
      cursor.trapRectSelected = false;
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.activeTrapBoxId = null;
      cursor.decisionCooldown = 0.5;
    } else {
      box.drawProgress = Math.min(1, box.drawProgress + clampedDt / 0.22);
      const ease = 1 - Math.pow(1 - box.drawProgress, 2);
      const rawX = box.startX + (box.endX - box.startX) * ease;
      const rawY = box.startY + (box.endY - box.startY) * ease;
      const pBounds = getPaintDrawingWindowBounds(world);
      const curX = pBounds ? clamp(rawX, pBounds.x, pBounds.x + pBounds.width) : rawX;
      const curY = pBounds ? clamp(rawY, pBounds.y, pBounds.y + pBounds.height) : rawY;
      box.rect = {
        x: Math.min(box.startX, curX),
        y: Math.min(box.startY, curY),
        width: Math.max(4, Math.abs(curX - box.startX)),
        height: Math.max(4, Math.abs(curY - box.startY)),
      };
      cursor.x = clamp(curX, 10, world.width - 10);
      cursor.y = clamp(curY, 10, world.height - 10);

      // Gently nudge target inside the enclosing Paint rectangle if they step toward its border while closing
      const fullMinX = Math.min(box.startX, box.endX) + 12;
      const fullMaxX = Math.max(box.startX, box.endX) - 12;
      const fullCenterX = (box.startX + box.endX) * 0.5;
      if (target.points.pelvis.x < fullMinX || target.points.pelvis.x > fullMaxX) {
        const dxC = clamp(fullCenterX - target.points.pelvis.x, -12, 12);
        for (const k of Object.keys(target.points) as Array<keyof typeof target.points>) {
          target.points[k].x += dxC * 0.25;
          target.points[k].prevX = target.points[k].x;
        }
      }

      if (box.drawProgress >= 1) {
        box.isDrawing = false;
        const rawLeft = Math.min(box.startX, box.endX);
        const rawTop = Math.min(box.startY, box.endY);
        const rawRight = Math.max(box.startX, box.endX);
        const rawBottom = Math.max(box.startY, box.endY);
        const finalBounds = getPaintDrawingWindowBounds(world);
        if (finalBounds) {
          box.startX = clamp(rawLeft, finalBounds.x, finalBounds.x + finalBounds.width - 4);
          box.startY = clamp(rawTop, finalBounds.y, finalBounds.y + finalBounds.height - 4);
          box.endX = clamp(rawRight, box.startX + 4, finalBounds.x + finalBounds.width);
          box.endY = clamp(rawBottom, box.startY + 4, finalBounds.y + finalBounds.height);
        }
        box.rect = {
          x: Math.min(box.startX, box.endX),
          y: Math.min(box.startY, box.endY),
          width: Math.abs(box.endX - box.startX),
          height: Math.abs(box.endY - box.startY),
        };
        if (target) {
          nudgeStickmanInsideBoxRect(box, target);
        }
        box.wallThickness = 3.5;
        box.hitCooldown = 0.22;
        cursor.paintTrapTotalCount = (cursor.paintTrapTotalCount ?? 0) + 1;
        cursor.trapRectSelected = false;
        events.paintBoxTrapped = true;
        events.impactX = box.endX;
        events.impactY = box.endY;
        addClickRipple(cursor, box.endX, box.endY, box.color);

        const canUpgradeThick =
          box.stage >= 2 &&
          !(world.paintTrapBoxes ?? []).some((other) => other.id !== box.id && other.active && other.isReinforced);
        if (canUpgradeThick) {
          box.cornerHandlesVisible = true;
          box.tightened = false;
          box.tightenProgress = 0;
          cursor.mode = 'trapUpgradeThickness';
          cursor.visual = 'pointer';
          cursor.modeTimer = 0;
        } else {
          box.cornerHandlesVisible = false;
          cursor.activeTrapBoxId = null;
          cursor.paintTrapCooldown = 9.0;
          cursor.decisionCooldown = 0.9;
          cursor.modeTimer = 0;
          if (cursor.postTrapResumeDraw) {
            cursor.drawBrushSelected = false;
            cursor.mode = 'drawMoveToPaint';
            cursor.targetAppId = 'paint';
          } else {
            cursor.mode = 'stalk';
            cursor.visual = 'pointer';
          }
        }
      }
    }
  } else if (cursor.mode === 'trapUpgradeThickness') {
    const box = (world.paintTrapBoxes ?? []).find((b) => b.id === cursor.activeTrapBoxId && b.active);
    const paint = world.apps.find((a) => a.id === 'paint');
    const anotherReinforcedExists = (world.paintTrapBoxes ?? []).some(
      (b) => b.id !== box?.id && b.active && b.isReinforced
    );
    const releaseSlider = () => {
      cursor.trapThicknessThumbGrabbed = false;
      world.paint.cursorSliderDrag = false;
      if (world.paint.activeDrag === 'size') world.paint.activeDrag = 'none';
      if (world.paint.hoverUiTarget === 'size') world.paint.hoverUiTarget = null;
    };
    if (!box || !paint || anotherReinforcedExists) {
      releaseSlider();
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      if (box) box.cornerHandlesVisible = false;
      cursor.activeTrapBoxId = null;
      if (cursor.postTrapResumeDraw) {
        cursor.drawBrushSelected = false;
        cursor.mode = 'drawMoveToPaint';
      } else {
        cursor.mode = 'stalk';
      }
      cursor.decisionCooldown = 0.5;
    } else {
      if (paint.status === 'closed' || paint.status === 'minimized') {
        openAppFromStickman(world, 'paint');
      } else {
        bringWindowToFront(world, 'paint');
      }
      computePaintLayout(paint.currentRect, world.paint);
      const sliderGeo = getPaintThicknessSliderGeometry(world.paint);
      const fallbackThumbX = paint.currentRect.x + paint.currentRect.width * 0.52;
      const fallbackThumbY = paint.currentRect.y + WINDOW_TITLEBAR_HEIGHT + 24;
      const thumbX = sliderGeo ? sliderGeo.thumbX : fallbackThumbX;
      const thumbY = sliderGeo ? sliderGeo.thumbY : fallbackThumbY;

      if ((box.upgradeProgress ?? 0) <= 0.001) {
        // Physically move over to the exact Thickness slider thumb before grabbing it
        box.wallThickness = 3.5;
        const reachDist = steerCursorToward(cursor, thumbX, thumbY, world, clampedDt, 2800, 20000);
        cursor.visual = reachDist < 36 ? 'grab' : 'pointer';
        cursor.grabReachProgress = reachDist < 36 ? clamp(1 - (reachDist - 10) / 26, 0.25, 1) : 0;
        world.paint.hoverUiTarget = reachDist < 28 ? 'size' : null;
        if (reachDist <= 10 || cursor.modeTimer >= 0.42) {
          cursor.x = clamp(thumbX, 10, world.width - 10);
          cursor.y = clamp(thumbY, 10, world.height - 10);
          cursor.vx = 0;
          cursor.vy = 0;
          cursor.visual = 'grab';
          cursor.grabReachProgress = 1;
          cursor.trapThicknessThumbGrabbed = true;
          world.paint.cursorSliderDrag = true;
          world.paint.activeDrag = 'size';
          world.paint.hoverUiTarget = 'size';
          cursor.trapUpgradeStartBrushSize = getActivePaintSize(world.paint);
          box.upgradeProgress = 0.01;
          addClickRipple(cursor, thumbX, thumbY, '#F59E0B');
        }
      } else {
        cursor.visual = 'grab';
        cursor.grabReachProgress = 1;
        cursor.trapThicknessThumbGrabbed = true;
        world.paint.cursorSliderDrag = true;
        world.paint.activeDrag = 'size';
        world.paint.hoverUiTarget = 'size';

        box.upgradeProgress = Math.min(1, (box.upgradeProgress || 0.01) + clampedDt / 0.34);
        const startSize = cursor.trapUpgradeStartBrushSize ?? 4;
        const targetMaxSize = Math.max(36, startSize);
        const interpSize = startSize + (targetMaxSize - startSize) * box.upgradeProgress;
        const dragGeo = getPaintThicknessSliderGeometry(world.paint, interpSize);
        const dragX = dragGeo ? dragGeo.thumbX : thumbX + 60 * box.upgradeProgress;
        const dragY = dragGeo ? dragGeo.thumbY : thumbY;

        cursor.x = clamp(dragX, 10, world.width - 10);
        cursor.y = clamp(dragY, 10, world.height - 10);
        cursor.vx = 0;
        cursor.vy = 0;

        if (dragGeo) {
          applyPaintSizeSliderAtWorldX(world.paint, cursor.x);
        } else {
          setActivePaintSize(world.paint, Math.round(interpSize));
        }
        const liveSize = getActivePaintSize(world.paint);
        const liveFrac = clamp(
          (liveSize - startSize) / Math.max(1, targetMaxSize - startSize),
          0,
          1
        );
        box.wallThickness = 3.5 + liveFrac * 8.0;

        if (box.upgradeProgress >= 1) {
          releaseSlider();
          setActivePaintSize(world.paint, 36);
          box.isReinforced = true;
          box.wallThickness = 11.5;
          box.targetWallThickness = 11.5;
          box.cornerHandlesVisible = true;
          box.tightened = false;
          box.tightenProgress = 0;

          const target = findStickmanById(stickmen, box.targetStickmanId);
          const corner = selectTrapTightenCorner(cursor, box);
          box.tightenCorner = corner;
          box.tightenStartRect = { ...box.rect };
          box.tightenTargetRect = computeKidnapTightenedTrapRect(
            box.rect,
            corner,
            target?.points.pelvis.x,
            getPaintDrawingWindowBounds(world)
          );
          cursor.trapGrabbedCorner = corner;

          events.paintBoxReinforced = true;
          events.impactX = box.rect.x + box.rect.width * 0.5;
          events.impactY = box.rect.y + box.rect.height * 0.5;
          addClickRipple(cursor, dragX, dragY, '#F59E0B');
          addClickRipple(cursor, events.impactX, events.impactY, box.color);

          cursor.mode = 'trapGrabCorner';
          cursor.visual = 'pointer';
          cursor.grabReachProgress = 0;
          cursor.modeTimer = 0;
        }
      }
    }
  } else if (cursor.mode === 'trapGrabCorner') {
    const box = (world.paintTrapBoxes ?? []).find((b) => b.id === cursor.activeTrapBoxId && b.active);
    const target = box ? findStickmanById(stickmen, box.targetStickmanId) : undefined;
    if (!box) {
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      cursor.trapGrabbedCorner = null;
      if (world.paint.brushSize > 6) {
        cursor.trapLowerStartBrushSize = world.paint.brushSize;
        cursor.trapLowerProgress = 0;
        cursor.mode = 'trapLowerThickness';
        cursor.modeTimer = 0;
      } else {
        cursor.activeTrapBoxId = null;
        cursor.mode = cursor.postTrapResumeDraw ? 'drawMoveToPaint' : 'stalk';
        cursor.decisionCooldown = 0.5;
      }
    } else {
      const handle: TrapBoxHandle =
        box.tightenCorner ?? cursor.trapGrabbedCorner ?? selectTrapTightenCorner(cursor, box);
      box.tightenCorner = handle;
      cursor.trapGrabbedCorner = handle;
      const startRect = box.tightenStartRect ?? { ...box.rect };
      if (!box.tightenStartRect) box.tightenStartRect = startRect;
      const paintBounds = getPaintDrawingWindowBounds(world);
      const targetRect =
        box.tightenTargetRect ??
        computeKidnapTightenedTrapRect(startRect, handle, target?.points.pelvis.x, paintBounds);
      if (!box.tightenTargetRect) box.tightenTargetRect = targetRect;

      if ((box.tightenProgress ?? 0) <= 0.001) {
        const handlePt = getTrapBoxHandleCoords(box.rect, handle);
        const dist = steerCursorToward(cursor, handlePt.x, handlePt.y, world, clampedDt, 3200, 22000);
        cursor.visual = dist < 44 ? 'grab' : 'pointer';
        cursor.grabReachProgress = dist < 44 ? clamp(1 - (dist - 12) / 32, 0.2, 1) : 0;
        if (dist <= 12) {
          cursor.x = clamp(handlePt.x, 10, world.width - 10);
          cursor.y = clamp(handlePt.y, 10, world.height - 10);
          cursor.vx = 0;
          cursor.vy = 0;
          box.tightenProgress = 0.01;
          box.tightenStartRect = { ...box.rect };
          box.tightenTargetRect = computeKidnapTightenedTrapRect(
            box.rect,
            handle,
            target?.points.pelvis.x,
            paintBounds
          );
          cursor.visual = 'grab';
          cursor.grabReachProgress = 1;
          addClickRipple(cursor, handlePt.x, handlePt.y, box.color);
        }
      } else {
        cursor.visual = 'grab';
        cursor.grabReachProgress = 1;
        box.tightenProgress = Math.min(1, (box.tightenProgress ?? 0.01) + clampedDt / 0.26);
        const ease = 1 - Math.pow(1 - box.tightenProgress, 2);
        box.rect = {
          x: startRect.x + (targetRect.x - startRect.x) * ease,
          y: startRect.y + (targetRect.y - startRect.y) * ease,
          width: startRect.width + (targetRect.width - startRect.width) * ease,
          height: startRect.height + (targetRect.height - startRect.height) * ease,
        };
        box.startX = box.rect.x;
        box.startY = box.rect.y;
        box.endX = box.rect.x + box.rect.width;
        box.endY = box.rect.y + box.rect.height;
        if (target) {
          nudgeStickmanInsideBoxRect(box, target);
        }
        const liveHandlePt = getTrapBoxHandleCoords(box.rect, handle);
        cursor.x = clamp(liveHandlePt.x, 10, world.width - 10);
        cursor.y = clamp(liveHandlePt.y, 10, world.height - 10);
        cursor.vx = 0;
        cursor.vy = 0;

        if (box.tightenProgress >= 1) {
          box.rect = { ...targetRect };
          box.startX = box.rect.x;
          box.startY = box.rect.y;
          box.endX = box.rect.x + box.rect.width;
          box.endY = box.rect.y + box.rect.height;
          if (target) {
            nudgeStickmanInsideBoxRect(box, target);
          }
          box.tightened = true;
          box.cornerHandlesVisible = false;
          box.tightenCorner = null;
          cursor.visual = 'pointer';
          cursor.grabReachProgress = 0;
          cursor.trapGrabbedCorner = null;
          cursor.trapLowerStartBrushSize = world.paint.brushSize;
          cursor.trapLowerProgress = 0;
          cursor.mode = 'trapLowerThickness';
          cursor.modeTimer = 0;
          addClickRipple(cursor, liveHandlePt.x, liveHandlePt.y, box.color);
        }
      }
    }
  } else if (cursor.mode === 'trapLowerThickness') {
    const paint = world.apps.find((a) => a.id === 'paint');
    const releaseSlider = () => {
      cursor.trapThicknessThumbGrabbed = false;
      world.paint.cursorSliderDrag = false;
      if (world.paint.activeDrag === 'size') world.paint.activeDrag = 'none';
      if (world.paint.hoverUiTarget === 'size') world.paint.hoverUiTarget = null;
    };
    if (!paint || paint.status === 'closed' || paint.status === 'minimized') {
      releaseSlider();
      cursor.visual = 'pointer';
      cursor.grabReachProgress = 0;
      world.paint.brushSize = 6;
      cursor.activeTrapBoxId = null;
      cursor.trapLowerProgress = 0;
      cursor.paintTrapCooldown = 13.0;
      cursor.decisionCooldown = 0.8;
      cursor.modeTimer = 0;
      if (cursor.postTrapResumeDraw) {
        cursor.drawBrushSelected = false;
        cursor.mode = 'drawMoveToPaint';
        cursor.targetAppId = 'paint';
      } else {
        cursor.mode = 'stalk';
      }
    } else {
      bringWindowToFront(world, 'paint');
      computePaintLayout(paint.currentRect, world.paint);
      const sliderGeo = getPaintThicknessSliderGeometry(world.paint);
      const fallbackThumbX = paint.currentRect.x + paint.currentRect.width * 0.68;
      const fallbackThumbY = paint.currentRect.y + WINDOW_TITLEBAR_HEIGHT + 24;
      const thumbX = sliderGeo ? sliderGeo.thumbX : fallbackThumbX;
      const thumbY = sliderGeo ? sliderGeo.thumbY : fallbackThumbY;
      const activeBox = (world.paintTrapBoxes ?? []).find(
        (b) => b.id === cursor.activeTrapBoxId && b.active
      );

      if ((cursor.trapLowerProgress ?? 0) <= 0.001) {
        const reachDist = steerCursorToward(cursor, thumbX, thumbY, world, clampedDt, 2800, 20000);
        cursor.visual = reachDist < 36 ? 'grab' : 'pointer';
        cursor.grabReachProgress = reachDist < 36 ? clamp(1 - (reachDist - 10) / 26, 0.25, 1) : 0;
        world.paint.hoverUiTarget = reachDist < 28 ? 'size' : null;
        if (reachDist <= 10 || cursor.modeTimer >= 0.42) {
          cursor.x = clamp(thumbX, 10, world.width - 10);
          cursor.y = clamp(thumbY, 10, world.height - 10);
          cursor.vx = 0;
          cursor.vy = 0;
          cursor.visual = 'grab';
          cursor.grabReachProgress = 1;
          cursor.trapThicknessThumbGrabbed = true;
          world.paint.cursorSliderDrag = true;
          world.paint.activeDrag = 'size';
          world.paint.hoverUiTarget = 'size';
          cursor.trapLowerStartBrushSize = getActivePaintSize(world.paint);
          cursor.trapLowerProgress = 0.01;
          addClickRipple(cursor, thumbX, thumbY, '#94A3B8');
        }
      } else {
        cursor.visual = 'grab';
        cursor.grabReachProgress = 1;
        cursor.trapThicknessThumbGrabbed = true;
        world.paint.cursorSliderDrag = true;
        world.paint.activeDrag = 'size';
        world.paint.hoverUiTarget = 'size';

        const startSize = cursor.trapLowerStartBrushSize ?? Math.max(6, getActivePaintSize(world.paint));
        cursor.trapLowerProgress = Math.min(1, (cursor.trapLowerProgress || 0.01) + clampedDt / 0.22);
        const p = cursor.trapLowerProgress;
        const interpSize = startSize + (6 - startSize) * p;
        const dragGeo = getPaintThicknessSliderGeometry(world.paint, interpSize);
        const dragX = dragGeo ? dragGeo.thumbX : thumbX;
        const dragY = dragGeo ? dragGeo.thumbY : thumbY;

        cursor.x = clamp(dragX, 10, world.width - 10);
        cursor.y = clamp(dragY, 10, world.height - 10);
        cursor.vx = 0;
        cursor.vy = 0;

        if (dragGeo) {
          applyPaintSizeSliderAtWorldX(world.paint, cursor.x);
        } else {
          setActivePaintSize(world.paint, Math.round(interpSize));
        }

        // If lowering a non-finalized box's thickness directly, thin its walls visibly as the slider moves
        if (activeBox && !activeBox.isReinforced) {
          const liveSize = getActivePaintSize(world.paint);
          const thinFrac = clamp(
            (startSize - liveSize) / Math.max(1, startSize - 6),
            0,
            1
          );
          activeBox.wallThickness = Math.max(3.5, 11.5 - thinFrac * 8.0);
        }

        if (cursor.trapLowerProgress >= 1) {
          releaseSlider();
          setActivePaintSize(world.paint, 6);
          world.paint.brushSize = 6;
          addClickRipple(cursor, dragX, dragY, '#94A3B8');
          cursor.visual = 'pointer';
          cursor.grabReachProgress = 0;
          cursor.activeTrapBoxId = null;
          cursor.trapLowerProgress = 0;
          cursor.paintTrapCooldown = 13.0;
          cursor.decisionCooldown = 0.9;
          cursor.modeTimer = 0;
          if (cursor.postTrapResumeDraw) {
            cursor.drawBrushSelected = false;
            cursor.mode = 'drawMoveToPaint';
            cursor.targetAppId = 'paint';
          } else {
            cursor.mode = 'stalk';
          }
        }
      }
    }
  }

  syncCursorPencilLock(world, cursor, cursorEnabled);

  // Record smooth cursor trail when active
  if (cursorEnabled) {
    cursor.trail.push({ x: cursor.x, y: cursor.y, alpha: 0.45 });
    if (cursor.trail.length > 7) cursor.trail.shift();
  }
  for (let i = cursor.trail.length - 1; i >= 0; i--) {
    cursor.trail[i].alpha -= clampedDt * 2.8;
    if (cursor.trail[i].alpha <= 0) cursor.trail.splice(i, 1);
  }
  }

  // --- BEND-AND-REACH SWORD PICKUP & AUTO/DIRECTED THROW ---
  const swordCtrl: SwordControlInput =
    typeof pickThrowInput === 'boolean'
      ? { pressed: pickThrowInput, held: false, released: false, chargeTime: 0 }
      : pickThrowInput;

  const swordUser = swordActor ?? player;
  const suPelvis = swordUser.points.pelvis;
  const canUseSwordCtrl = swordUser.hurtTimer <= 0 && !swordUser.cursorGrabbed;
  const HOLD_AIM_THRESHOLD = 0.20;

  // Complete ongoing bend-and-reach sword pickup when hand reaches the sword
  if (!swordUser.hasSword && swordUser.swordPickupReach && swordUser.swordPickupReach.active) {
    const reach = swordUser.swordPickupReach;
    const swIdx = cursor.droppedSwords.findIndex((s) => s.id === reach.swordId);
    if (swIdx < 0 || !canUseSwordCtrl) {
      swordUser.swordPickupReach = null;
    } else {
      const sw = cursor.droppedSwords[swIdx];
      reach.targetX = sw.x;
      reach.targetY = sw.y;
      if (!reach.picked && reach.elapsed >= reach.duration * 0.45) {
        reach.picked = true;
        swordUser.hasSword = true;
        events.pickedUpSword = true;
        events.impactX = sw.x;
        events.impactY = sw.y;
        cursor.droppedSwords.splice(swIdx, 1);
      }
    }
  }

  if (canUseSwordCtrl) {
    const blockedByCarriedItem = Boolean(
      swordUser.hasWarningBanner ||
        swordUser.hasBrush ||
        swordUser.hasPaintTool ||
        swordUser.hasLetter ||
        swordUser.warningPickupReach?.active ||
        swordUser.brushPickupReach?.active ||
        swordUser.paintToolPickupReach?.active ||
        swordUser.letterPickupReach?.active ||
        world.browser.warningBanner.grabHoldSource != null ||
        world.warningEntities.some((w) => w.grabHoldSource != null) ||
        world.notepad?.grabHoldLetterId != null
    );
    if (
      !swordUser.hasSword &&
      !swordUser.hasBrush &&
      !swordUser.hasPaintTool &&
      !swordUser.hasWarningBanner &&
      !swordUser.hasLetter &&
      !swordUser.brushPickupReach?.active &&
      !swordUser.paintToolPickupReach?.active &&
      !swordUser.warningPickupReach?.active &&
      !swordUser.letterPickupReach?.active
    ) {
      swordUser.swordThrowAiming = false;
      if (!swordUser.swordPickupReach || !swordUser.swordPickupReach.active) {
        // 1. Passive rebound auto-catch OR hand-reach grab on any sword (grounded or mid-air)
        const suChest = swordUser.points.chest;
        let caughtAirIdx = -1;
        for (let i = 0; i < cursor.droppedSwords.length; i++) {
          const sw = cursor.droppedSwords[i];
          if (sw.grounded || sw.thrownByPlayer) continue;
          const dChest = Math.hypot(sw.x - suChest.x, sw.y - suChest.y);
          const dPelvis = Math.hypot(sw.x - suPelvis.x, sw.y - suPelvis.y);
          const minD = Math.min(dChest, dPelvis);
          if (sw.canAutoCatch && !swordCtrl.pressed && minD < 44) {
            caughtAirIdx = i;
            break;
          }
        }
        if (caughtAirIdx >= 0) {
          const caught = cursor.droppedSwords[caughtAirIdx];
          swordUser.facing = caught.x >= suPelvis.x ? 1 : -1;
          swordUser.hasSword = true;
          events.pickedUpSword = true;
          events.impactX = caught.x;
          events.impactY = caught.y;
          cursor.droppedSwords.splice(caughtAirIdx, 1);
        } else if (swordCtrl.pressed) {
          // 2. Grounded or mid-air sword pickup with arm-reach animation
          let bestIdx = -1;
          let bestDist = 78;
          const footMidX = (swordUser.points.lFoot.x + swordUser.points.rFoot.x) * 0.5;
          const footMidY = Math.max(swordUser.points.lFoot.y, swordUser.points.rFoot.y);
          for (let i = 0; i < cursor.droppedSwords.length; i++) {
            const sw = cursor.droppedSwords[i];
            if (!sw.grounded && sw.thrownByPlayer) continue;
            if (
              sw.insideWindowId &&
              swordUser.insideWindowId !== sw.insideWindowId &&
              isPointOccludedByFrontWindow(world, sw.insideWindowId, sw.x, sw.y)
            ) {
              continue;
            }
            const dChest = Math.hypot(sw.x - suChest.x, sw.y - suChest.y);
            const dPelvis = Math.hypot(sw.x - suPelvis.x, sw.y - (suPelvis.y + 8));
            const dFoot = Math.hypot(sw.x - footMidX, sw.y - footMidY);
            const d = sw.grounded ? Math.min(dPelvis, dFoot) : Math.min(dChest, dPelvis);
            const maxAllowed = sw.grounded ? 64 : 84;
            if (d < maxAllowed && d < bestDist) {
              bestDist = d;
              bestIdx = i;
            }
          }
          if (bestIdx >= 0) {
            const picked = cursor.droppedSwords[bestIdx];
            swordUser.facing = picked.x >= suPelvis.x ? 1 : -1;
            swordUser.swordPickupReach = {
              active: true,
              swordId: picked.id,
              side: picked.x >= suPelvis.x ? 'right' : 'left',
              targetX: picked.x,
              targetY: picked.y,
              elapsed: 0,
              duration: picked.grounded ? 0.22 : 0.16,
              picked: false,
            };
          }
        }
      }
    } else if (swordUser.hasSword && !blockedByCarriedItem) {
      // Holding Black Sword (and no carried item takes priority): support BOTH Grab/Throw
      // AND Attack throw
      const atkCtrl = attackThrowInput;
      const atkHoldTime = atkCtrl?.chargeTime ?? 0;
      const atkAiming = Boolean(atkCtrl?.held) && atkHoldTime >= HOLD_AIM_THRESHOLD;
      const atkTriggeredThrow = Boolean(atkCtrl?.released) && atkHoldTime >= HOLD_AIM_THRESHOLD;

      const useAttackThrow = atkAiming || atkTriggeredThrow;
      const activeThrowCtrl: SwordControlInput = useAttackThrow ? (atkCtrl ?? {}) : swordCtrl;
      const isBypassThrow = useAttackThrow
        ? (atkCtrl?.bypassBarriers ?? true)
        : Boolean(swordCtrl.bypassBarriers);
      const aimThreshold = HOLD_AIM_THRESHOLD;

      const holdTime = activeThrowCtrl.chargeTime ?? 0;
      const rawAimX = activeThrowCtrl.aimX ?? 0;
      const rawAimY = activeThrowCtrl.aimY ?? 0;
      const hasExplicitAim = Math.hypot(rawAimX, rawAimY) > 0.1;
      const wasAiming = swordUser.swordThrowAiming;

      if (activeThrowCtrl.held && holdTime >= aimThreshold) {
        swordUser.swordThrowAiming = true;
        if (useAttackThrow) {
          swordUser.swordSwingTimer = 0;
        }
        if (hasExplicitAim) {
          const mag = Math.hypot(rawAimX, rawAimY);
          swordUser.swordThrowAimX = rawAimX / mag;
          swordUser.swordThrowAimY = rawAimY / mag;
          if (Math.abs(swordUser.swordThrowAimX) > 0.15 && swordUser.wallClingSide === 0) {
            swordUser.facing = swordUser.swordThrowAimX > 0 ? 1 : -1;
          }
        } else {
          swordUser.swordThrowAimX = swordUser.facing;
          swordUser.swordThrowAimY = isBypassThrow ? 0 : -0.06;
        }
      } else if (!activeThrowCtrl.held) {
        swordUser.swordThrowAiming = false;
      }

      const isHeldAimRelease = Boolean(activeThrowCtrl.released) && holdTime >= aimThreshold;
      const shouldThrow = isHeldAimRelease;

      if (shouldThrow) {
        swordUser.swordThrowAiming = false;
        const swordHandKey = swordUser.activeSwordHand ?? (swordUser.facing === 1 ? 'right' : 'left');
        const handPt = swordHandKey === 'right' ? swordUser.points.rHand : swordUser.points.lHand;
        const throwSpeed = 630;

        let dirX: number = swordUser.facing;
        let dirY = isBypassThrow ? 0 : -0.06;

        if (hasExplicitAim) {
          const mag = Math.hypot(rawAimX, rawAimY);
          dirX = rawAimX / mag;
          dirY = rawAimY / mag;
        } else if (wasAiming && Math.hypot(swordUser.swordThrowAimX, swordUser.swordThrowAimY) > 0.1) {
          const mag = Math.hypot(swordUser.swordThrowAimX, swordUser.swordThrowAimY);
          dirX = swordUser.swordThrowAimX / mag;
          dirY = swordUser.swordThrowAimY / mag;
        } else {
          const mag = Math.hypot(dirX, dirY) || 1;
          dirX /= mag;
          dirY /= mag;
        }

        const spawnX = handPt.x + dirX * 10;
        const spawnY = handPt.y + dirY * 10;

        if (Math.abs(dirX) > 0.12 && swordUser.wallClingSide === 0) {
          swordUser.facing = dirX >= 0 ? 1 : -1;
        }
        swordUser.swordThrowAimX = dirX;
        swordUser.swordThrowAimY = dirY;
        swordUser.hasSword = false;
        swordUser.swordSwingTimer = 0;
        swordUser.swordSwingCooldown = 0;
        swordUser.swordThrowAnimTimer = 0.18;

        const containingApp =
          world.apps.find(
            (a) =>
              (a.status === 'open' || a.status === 'opening') &&
              spawnX >= a.currentRect.x &&
              spawnX <= a.currentRect.x + a.currentRect.width &&
              spawnY >= a.currentRect.y &&
              spawnY <= a.currentRect.y + a.currentRect.height
          )?.id ?? null;
        const originWin = isBypassThrow ? null : (swordUser.insideWindowId ?? containingApp);

        const vx = dirX * throwSpeed;
        const vy = dirY * throwSpeed;
        spawnDroppedSword(
          cursor,
          spawnX,
          spawnY,
          vx,
          vy,
          Math.atan2(vy, vx),
          true,
          originWin,
          false,
          isBypassThrow
        );
        events.threwSword = true;
        events.impactX = spawnX;
        events.impactY = spawnY;
      }
    } else {
      swordUser.swordThrowAiming = false;
    }
  } else {
    swordUser.swordThrowAiming = false;
  }

  // --- STEP DROPPED & THROWN BLACK SWORDS (MANUAL PICKUP ONLY) ---
  for (let i = cursor.droppedSwords.length - 1; i >= 0; i--) {
    const sw = cursor.droppedSwords[i];
    sw.glowPhase += clampedDt * 5;
    if (sw.hitCooldown && sw.hitCooldown > 0) {
      sw.hitCooldown = Math.max(0, sw.hitCooldown - clampedDt);
    }

    // Clear originating window exemption once the thrown sword projects cleanly outside that window's bounds
    if (sw.originWindowId) {
      const origApp = world.apps.find((a) => a.id === sw.originWindowId);
      if (
        !origApp ||
        (origApp.status !== 'open' && origApp.status !== 'opening') ||
        sw.x < origApp.currentRect.x - 8 ||
        sw.x > origApp.currentRect.x + origApp.currentRect.width + 8 ||
        sw.y < origApp.currentRect.y - 8 ||
        sw.y > origApp.currentRect.y + origApp.currentRect.height + 8
      ) {
        sw.originWindowId = null;
      }
    }

    // Clear insideWindowId if its host window closed or the sword moved outside its bounds
    if (sw.insideWindowId) {
      const insideApp = world.apps.find((a) => a.id === sw.insideWindowId);
      if (
        !insideApp ||
        (insideApp.status !== 'open' && insideApp.status !== 'opening') ||
        insideApp.animProgress <= 0.35 ||
        (!sw.grounded &&
          (sw.x < insideApp.currentRect.x - 8 ||
            sw.x > insideApp.currentRect.x + insideApp.currentRect.width + 8 ||
            sw.y < insideApp.currentRect.y - 8 ||
            sw.y > insideApp.currentRect.y + insideApp.currentRect.height + 8))
      ) {
        sw.insideWindowId = null;
        sw.originWindowId = null;
        if (sw.restingAppId) {
          sw.restingAppId = null;
          sw.restingSurfaceKind = null;
          sw.restingOffsetX = undefined;
          sw.grounded = false;
        }
      }
    }

    // Track resting window surface or drop again if the supporting surface moved away, closed, or became occluded
    if (sw.grounded) {
      if (sw.restingAppId && sw.restingSurfaceKind) {
        const restApp = world.apps.find((a) => a.id === sw.restingAppId);
        const restRect = solidRects.find((r) => r.appId === sw.restingAppId);
        if (
          !restApp ||
          !restRect ||
          (restApp.status !== 'open' && restApp.status !== 'opening') ||
          restApp.animProgress <= 0.35
        ) {
          sw.grounded = false;
          sw.restingAppId = null;
          sw.restingSurfaceKind = null;
          sw.restingOffsetX = undefined;
          sw.insideWindowId = null;
          sw.originWindowId = null;
        } else if (sw.restingSurfaceKind === 'inner') {
          const minX = restApp.currentRect.x + 8;
          const maxX = Math.max(minX, restApp.currentRect.x + restApp.currentRect.width - 8);
          if (sw.restingOffsetX !== undefined) {
            sw.x = clamp(restApp.currentRect.x + sw.restingOffsetX, minX, maxX);
            sw.restingOffsetX = sw.x - restApp.currentRect.x;
          }
          if (sw.x >= restApp.currentRect.x + 4 && sw.x <= restApp.currentRect.x + restApp.currentRect.width - 4) {
            const targetInnerY = Math.min(restApp.currentRect.y + restApp.currentRect.height - INNER_FLOOR_INSET, floorY);
            sw.y = targetInnerY - 4;
            sw.insideWindowId = restApp.id;
          } else {
            sw.grounded = false;
            sw.restingAppId = null;
            sw.restingSurfaceKind = null;
            sw.restingOffsetX = undefined;
            sw.insideWindowId = null;
            sw.originWindowId = null;
          }
        } else if (sw.restingSurfaceKind === 'top') {
          if (sw.restingOffsetX !== undefined) {
            const minX = restApp.currentRect.x + 8;
            const maxX = Math.max(minX, restApp.currentRect.x + restApp.currentRect.width - 8);
            sw.x = clamp(restApp.currentRect.x + sw.restingOffsetX, minX, maxX);
            sw.restingOffsetX = sw.x - restApp.currentRect.x;
          }
          const occluded = isRectPointOccludedInSolids(solidRects, restRect, sw.x, restRect.y);
          if (
            !occluded &&
            sw.x >= restApp.currentRect.x + 4 &&
            sw.x <= restApp.currentRect.x + restApp.currentRect.width - 4
          ) {
            sw.y = restApp.currentRect.y - 4;
          } else {
            sw.grounded = false;
            sw.restingAppId = null;
            sw.restingSurfaceKind = null;
            sw.restingOffsetX = undefined;
          }
        }
      } else if (sw.y < floorY - 8) {
        const stillSupported = solidRects.some(
          (rect) =>
            sw.x >= rect.x + 4 &&
            sw.x <= rect.x + rect.width - 4 &&
            Math.abs(sw.y - (rect.y - 4)) <= 10 &&
            (!rect.appId || !isRectPointOccludedInSolids(solidRects, rect, sw.x, rect.y))
        );
        if (!stillSupported) {
          sw.grounded = false;
        }
      }
    }

    if (!sw.grounded) {
      const isThrown = Boolean(sw.thrownByPlayer);
      const bypassBarriers = Boolean(sw.bypassBarriers);
      const gravScale =
        bypassBarriers && !sw.hasBounced ? 0.10 : isThrown ? (sw.hasBounced ? 0.48 : 0.22) : 0.72;
      sw.vy += GRAVITY * gravScale * clampedDt;
      const prevSwX = sw.x;
      const prevSwY = sw.y;
      const nextX = sw.x + sw.vx * clampedDt;
      if (nextX <= 18) {
        sw.x = 18;
        const bounces = sw.bounceCount ?? 0;
        if (bounces < 1) {
          sw.vx = bypassBarriers ? 140 : Math.max(145, Math.abs(sw.vx) * 0.46);
          sw.vy = bypassBarriers ? 60 : Math.min(sw.vy, -85);
        } else {
          sw.vx = 0;
          sw.vy = Math.max(sw.vy, 30);
        }
        sw.bounceCount = bounces + 1;
        sw.hasBounced = true;
      } else if (nextX >= world.width - 18) {
        sw.x = world.width - 18;
        const bounces = sw.bounceCount ?? 0;
        if (bounces < 1) {
          sw.vx = bypassBarriers ? -140 : -Math.max(145, Math.abs(sw.vx) * 0.46);
          sw.vy = bypassBarriers ? 60 : Math.min(sw.vy, -85);
        } else {
          sw.vx = 0;
          sw.vy = Math.max(sw.vy, 30);
        }
        sw.bounceCount = bounces + 1;
        sw.hasBounced = true;
      } else {
        sw.x = nextX;
      }
      sw.y += sw.vy * clampedDt;
      if (sw.y < 14) {
        sw.y = 14;
        const bounces = sw.bounceCount ?? 0;
        if (bounces < 1) {
          sw.vy = Math.max(95, Math.abs(sw.vy) * 0.42);
        } else {
          sw.vx *= 0.35;
          sw.vy = 45;
        }
        sw.bounceCount = bounces + 1;
        sw.hasBounced = true;
      }
      if (bypassBarriers && !sw.hasBounced) {
        sw.angle = Math.atan2(sw.vy, sw.vx);
      } else {
        sw.angle += (sw.vx >= 0 ? 1 : -1) * (isThrown ? 18 : 4) * clampedDt;
      }

      // Update menu hover strictly to cursor position (never pre-highlight!)
      if (world.contextMenu.isOpen && !world.contextMenu.pendingOptionId) {
        updateContextMenuHover(world, cursor.x, cursor.y);
      }

      // Thrown sword hitting an active Selection Box cage counts as 1 hit toward the 3-sword break limit and breaks/disappears immediately
      if (sw.thrownByPlayer) {
        const dirSign = sw.vx >= 0 ? 1 : -1;
        const speed = Math.hypot(sw.vx, sw.vy);
        const tipX = speed > 1 ? sw.x + (sw.vx / speed) * (sw.length * 0.4) : sw.x + dirSign * (sw.length * 0.4);
        const tipY = speed > 1 ? sw.y + (sw.vy / speed) * (sw.length * 0.4) : sw.y;
        const midX = (prevSwX + sw.x) * 0.5;
        const midY = (prevSwY + sw.y) * 0.5;
        let hitCage = false;
        for (let ci = world.selectionCages.length - 1; ci >= 0; ci--) {
          const cage = world.selectionCages[ci];
          if (!cage.active || cage.isDragging) continue;
          if (
            pointInRect(sw.x, sw.y, cage.rect, 6) ||
            pointInRect(tipX, tipY, cage.rect, 6) ||
            pointInRect(midX, midY, cage.rect, 6)
          ) {
            if (damageSelectionCage(world, cursor, cage, 'sword', sw.x, sw.y, events)) {
              cursor.droppedSwords.splice(i, 1);
              hitCage = true;
            }
            break;
          }
        }
        if (hitCage) {
          continue;
        }

        // Thrown swords cannot break or open reinforced thick Paint trap boxes; bounce off intact walls harmlessly
        if (world.paintTrapBoxes && world.paintTrapBoxes.length > 0 && (sw.hitCooldown ?? 0) <= 0) {
          for (const box of world.paintTrapBoxes) {
            if (!box.active || box.isDrawing || !box.isReinforced) continue;
            const br = box.rect;
            const pad = Math.max(4, box.wallThickness * 0.5 + 2);
            if (
              box.walls.left.intact &&
              ((prevSwX < br.x && sw.x >= br.x - pad) || (prevSwX > br.x && sw.x <= br.x + pad)) &&
              sw.y >= br.y - pad &&
              sw.y <= br.y + br.height + pad
            ) {
              sw.x = prevSwX <= br.x ? br.x - pad : br.x + pad;
              sw.vx = -sw.vx * 0.35;
              sw.hitCooldown = 0.16;
              sw.hasBounced = true;
              break;
            }
            if (
              box.walls.right.intact &&
              ((prevSwX < br.x + br.width && sw.x >= br.x + br.width - pad) ||
                (prevSwX > br.x + br.width && sw.x <= br.x + br.width + pad)) &&
              sw.y >= br.y - pad &&
              sw.y <= br.y + br.height + pad
            ) {
              sw.x = prevSwX <= br.x + br.width ? br.x + br.width - pad : br.x + br.width + pad;
              sw.vx = -sw.vx * 0.35;
              sw.hitCooldown = 0.16;
              sw.hasBounced = true;
              break;
            }
            if (
              box.walls.top.intact &&
              ((prevSwY < br.y && sw.y >= br.y - pad) || (prevSwY > br.y && sw.y <= br.y + pad)) &&
              sw.x >= br.x - pad &&
              sw.x <= br.x + br.width + pad
            ) {
              sw.y = prevSwY <= br.y ? br.y - pad : br.y + pad;
              sw.vy = -sw.vy * 0.35;
              sw.hitCooldown = 0.16;
              sw.hasBounced = true;
              break;
            }
            if (
              box.walls.bottom.intact &&
              ((prevSwY < br.y + br.height && sw.y >= br.y + br.height - pad) ||
                (prevSwY > br.y + br.height && sw.y <= br.y + br.height + pad)) &&
              sw.x >= br.x - pad &&
              sw.x <= br.x + br.width + pad
            ) {
              sw.y = prevSwY <= br.y + br.height ? br.y + br.height - pad : br.y + br.height + pad;
              sw.vy = Math.min(-45, -Math.abs(sw.vy) * 0.35);
              sw.hitCooldown = 0.16;
              sw.hasBounced = true;
              break;
            }
          }
        }
      }

      // Exception during Recycle Bin elimination: when someone is trapped in Recycle Bin and its menu is open,
      // thrown swords ignore/pass through the context menu so they hit the AI cursor or Recycle Bin directly.
      const isBinEliminationMenuOpen =
        world.contextMenu.isOpen &&
        world.contextMenu.targetKind === 'recycleBin' &&
        world.recycleBin.trappedCharacterId !== null;

      // Thrown sword touching open Context Menu (outside Recycle Bin elimination exception) shows pressed feedback & triggers option
      if (
        sw.thrownByPlayer &&
        world.contextMenu.isOpen &&
        !isBinEliminationMenuOpen &&
        !world.contextMenu.pendingOptionId &&
        (sw.hitCooldown ?? 0) <= 0
      ) {
        const dirSign = sw.vx >= 0 ? 1 : -1;
        const tipX = sw.x + dirSign * (sw.length * 0.4);
        for (const item of world.contextMenu.items) {
          if (
            pointInRect(sw.x, sw.y, item.rect, 6) ||
            pointInRect(tipX, sw.y, item.rect, 6)
          ) {
            triggerContextMenuOption(
              world,
              item.id,
              stickmen,
              cursor,
              creatures,
              swordUser,
              events
            );
            sw.hitCooldown = 0.24;
            break;
          }
        }
      }

      // Thrown sword hitting Recycle Bin during trapped/deletion flow shakes the bin toward rescue AND interrupts Cursor
      const swBinFlowActive =
        world.recycleBin.trappedCharacterId !== null ||
        cursor.mode === 'binGrabApproach' ||
        cursor.mode === 'binGrabCarry' ||
        isCursorInKidnapLockoutSequence(cursor) ||
        cursor.mode === 'clearBinBlocker' ||
        cursor.mode === 'binRightClick' ||
        cursor.mode === 'binMenuNavigate';

      if (
        sw.thrownByPlayer &&
        swBinFlowActive &&
        (sw.hitCooldown ?? 0) <= 0
      ) {
        const dirSign = sw.vx >= 0 ? 1 : -1;
        const tipX = sw.x + dirSign * (sw.length * 0.4);
        if (
          pointInRect(sw.x, sw.y, world.recycleBin.rect, 10) ||
          pointInRect(tipX, sw.y, world.recycleBin.rect, 10)
        ) {
          let registeredHit = false;
          if (world.recycleBin.trappedCharacterId) {
            const hitPwr = (swordUser.superPowerTimer ?? 0) > 0 ? 2 : 1;
            registeredHit = hitRecycleBin(
              world,
              stickmen,
              cursor,
              hitPwr,
              sw.x,
              sw.y,
              clampedDt,
              events,
              swordUser
            );
            if (registeredHit && world.recycleBin.trappedCharacterId) {
              triggerCursorHitAndDistraction(swordUser.id, sw.x, 0.52);
            }
          } else {
            world.recycleBin.hitCooldown = 0.14;
            world.recycleBin.shakeTimer = 0.28;
            world.recycleBin.hitFlash = 0.85;
            triggerCursorHitAndDistraction(swordUser.id, sw.x, 0.52);
            registeredHit = true;
          }

          if (registeredHit) {
            sw.hitCooldown = 0.22;
            if (!bypassBarriers) {
              const bounces = sw.bounceCount ?? 0;
              sw.vx = bounces < 1 ? -sw.vx * 0.36 : sw.vx * 0.25;
              sw.vy = -85;
              sw.bounceCount = bounces + 1;
              sw.hasBounced = true;
            }
          }
        }
      }

      if (
        sw.thrownByPlayer &&
        (sw.hitCooldown ?? 0) <= 0 &&
        world.downloadedFile.active &&
        world.downloadedFile.hitCooldown <= 0
      ) {
        const dirSign = sw.vx >= 0 ? 1 : -1;
        const tipX = sw.x + dirSign * (sw.length * 0.4);
        if (
          pointInRect(sw.x, sw.y, world.downloadedFile.rect, 12) ||
          pointInRect(tipX, sw.y, world.downloadedFile.rect, 12)
        ) {
          if (hitDownloadedFile(world, cursor, sw.x, sw.y, events)) {
            sw.hitCooldown = 0.2;
            if (!bypassBarriers) {
              const bounces = sw.bounceCount ?? 0;
              sw.vx = bounces < 1 ? -sw.vx * 0.36 : sw.vx * 0.25;
              sw.vy = -85;
              sw.bounceCount = bounces + 1;
              sw.hasBounced = true;
            }
          }
        }
      }

      // Thrown sword (both Grab/Throw and Attack, even after bouncing!) touching topmost visible window's Close (X) button closes it normally
      if (sw.thrownByPlayer) {
        let closedWindow = false;
        for (const app of getAppsInZOrder(world, true)) {
          if (app.status !== 'open' && app.status !== 'opening') continue;
          const cb = app.closeButtonRect;
          const closeX = cb.width > 0 ? cb.x + cb.width * 0.5 : app.currentRect.x + app.currentRect.width - 15;
          const closeY = cb.height > 0 ? cb.y + cb.height * 0.5 : app.currentRect.y + 13;
          if (isPointOccludedByFrontWindow(world, app.id, closeX, closeY)) continue;
          const dirSign = sw.vx >= 0 ? 1 : -1;
          const tipX = sw.x + dirSign * (sw.length * 0.4);
          const distCenter = Math.hypot(sw.x - closeX, sw.y - closeY);
          const distTip = Math.hypot(tipX - closeX, sw.y - closeY);
          if (Math.min(distCenter, distTip) <= 34) {
            if (closeAppFromStickman(world, app.id)) {
              addClickRipple(cursor, closeX, closeY, '#EF4444');
              events.impactX = closeX;
              events.impactY = closeY;
              // If Paint window was closed while drawing an enemy, immediately interrupt & release partial enemy
              if (app.id === 'paint' && (cursor.mode === 'drawing' || cursor.mode === 'drawMoveToPaint')) {
                const activeDrawing = creatures.find(
                  (c) => c.id === cursor.activeCreatureId && c.status === 'drawing'
                );
                if (activeDrawing) {
                  awakenDrawnCreature(activeDrawing, player);
                }
                cursor.activeCreatureId = null;
                cursor.mode = 'stalk';
                cursor.visual = 'pointer';
                cursor.decisionCooldown = 0.6;
              }
              closedWindow = true;
              break;
            }
          }
        }
        if (closedWindow) {
          if (bypassBarriers) {
            sw.hitCooldown = 0.12;
          } else {
            const bounces = sw.bounceCount ?? 0;
            if (bounces < 1) {
              sw.vx = -sw.vx * 0.34;
              sw.vy = -85;
            } else {
              sw.vx *= 0.25;
              sw.vy = Math.max(sw.vy, -30);
            }
            sw.bounceCount = bounces + 1;
            sw.hasBounced = true;
            sw.hitCooldown = 0.16;
          }
        }
      }

      // Thrown sword (both Grab/Throw before/after bouncing, and Attack) hits active or in-progress drawn creatures, or Cursor
      if (sw.thrownByPlayer && (sw.hitCooldown ?? 0) <= 0) {
        let hitSomething = false;
        const paintApp = world.apps.find((a) => a.id === 'paint');
        const swInsidePaint =
          Boolean(paintApp) &&
          (paintApp!.status === 'open' || paintApp!.status === 'opening') &&
          sw.x >= paintApp!.currentRect.x - 10 &&
          sw.x <= paintApp!.currentRect.x + paintApp!.currentRect.width + 10 &&
          sw.y >= paintApp!.currentRect.y + 6 &&
          sw.y <= paintApp!.currentRect.y + paintApp!.currentRect.height + 10;

        for (let ci = creatures.length - 1; ci >= 0; ci--) {
          const c = creatures[ci];
          if (c.status === 'drawing') {
            if (!swInsidePaint) continue;
            const core = getCreatureCorePoint(c);
            let minD = Math.hypot(sw.x - core.x, sw.y - core.y);
            for (let pi = 0; pi < c.points.length; pi++) {
              if (!c.drawnPointMask[pi]) continue;
              const dPt = Math.hypot(sw.x - c.points[pi].x, sw.y - c.points[pi].y);
              if (dPt < minD) minD = dPt;
            }
            if (minD < 42) {
              interruptActiveDrawingFromCombat(
                cursor,
                creatures,
                player,
                sw.x - sw.vx * 0.05,
                42,
                true,
                sw.x,
                sw.y,
                clampedDt,
                events
              );
              if (!bypassBarriers) {
                const bounces = sw.bounceCount ?? 0;
                if (bounces < 1) {
                  sw.vx = -(sw.vx >= 0 ? 1 : -1) * Math.max(115, Math.abs(sw.vx) * 0.36);
                  sw.vy = -85;
                } else {
                  sw.vx *= 0.25;
                  sw.vy = Math.max(sw.vy, -30);
                }
                sw.bounceCount = bounces + 1;
                sw.hasBounced = true;
              }
              sw.hitCooldown = 0.18;
              hitSomething = true;
              break;
            }
            continue;
          }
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
            c.hp -= (swordUser.superPowerTimer ?? 0) > 0 ? 68 : 42;
            c.hitFlash = 1;
            for (let pi = 0; pi < c.points.length; pi++) {
              if (!c.drawnPointMask[pi]) continue;
              c.points[pi].prevX = c.points[pi].x - pushDir * 270 * subDt;
              c.points[pi].prevY = c.points[pi].y + 160 * subDt;
            }
            events.playerHitCreature = true;
            events.impactX = sw.x;
            events.impactY = sw.y;
            if (c.hp <= 0) {
              events.creatureDispelled = true;
              if (c.kind === 'blackSwordsman' && c.hasSword) {
                const dropPt = c.drawnPointMask[7] ? c.points[7] : core;
                spawnCreatureDroppedSword(cursor, world, c, dropPt.y, pushDir);
              }
              creatures.splice(ci, 1);
            }
            if (!bypassBarriers) {
              const bounces = sw.bounceCount ?? 0;
              if (bounces < 1) {
                sw.vx = -pushDir * Math.max(115, Math.abs(sw.vx) * 0.36);
                sw.vy = -85;
              } else {
                sw.vx *= 0.25;
                sw.vy = Math.max(sw.vy, -30);
              }
              sw.bounceCount = bounces + 1;
              sw.hasBounced = true;
            }
            sw.hitCooldown = 0.18;
            hitSomething = true;
            break;
          }
        }

        // Thrown sword hitting Cursor directly (interrupts drawing OR distracts Cursor during Recycle Bin flow)
        if (
          !hitSomething &&
          cursor.stunTimer <= 0 &&
          canKidnappedPlayerHitCursor(cursor, swordUser.id) &&
          Math.hypot(sw.x - cursor.x, sw.y - cursor.y) < 36
        ) {
          if (cursor.mode === 'drawing' || cursor.mode === 'drawMoveToPaint') {
            if (swInsidePaint) {
              interruptActiveDrawingFromCombat(
                cursor,
                creatures,
                player,
                sw.x - sw.vx * 0.05,
                42,
                false,
                cursor.x,
                cursor.y,
                clampedDt,
                events
              );
              if (!bypassBarriers) {
                const bounces = sw.bounceCount ?? 0;
                if (bounces < 1) {
                  sw.vx = -(sw.vx >= 0 ? 1 : -1) * Math.max(115, Math.abs(sw.vx) * 0.36);
                  sw.vy = -85;
                } else {
                  sw.vx *= 0.25;
                  sw.vy = Math.max(sw.vy, -30);
                }
                sw.bounceCount = bounces + 1;
                sw.hasBounced = true;
              }
              sw.hitCooldown = 0.18;
            }
          } else {
            triggerCursorHitAndDistraction(swordUser.id, sw.x, 0.52);
            cursor.vx = (sw.vx >= 0 ? 1 : -1) * 270;
            cursor.vy = -180;
            if (!bypassBarriers) {
              const bounces = sw.bounceCount ?? 0;
              if (bounces < 1) {
                sw.vx = -(sw.vx >= 0 ? 1 : -1) * Math.max(115, Math.abs(sw.vx) * 0.36);
                sw.vy = -85;
              } else {
                sw.vx *= 0.25;
                sw.vy = Math.max(sw.vy, -30);
              }
              sw.bounceCount = bounces + 1;
              sw.hasBounced = true;
            }
            sw.hitCooldown = 0.18;
          }
        }
      }

      // Sword dropped inside an open window lands cleanly on that window's inner floor
      if (sw.insideWindowId) {
        const innerApp = world.apps.find((a) => a.id === sw.insideWindowId);
        if (
          innerApp &&
          (innerApp.status === 'open' || innerApp.status === 'opening') &&
          innerApp.animProgress > 0.35
        ) {
          const ir = innerApp.currentRect;
          const targetInnerY = Math.min(ir.y + ir.height - INNER_FLOOR_INSET, floorY);
          if (
            sw.x >= ir.x + 4 &&
            sw.x <= ir.x + ir.width - 4 &&
            sw.vy >= 0 &&
            prevSwY <= targetInnerY + 14 &&
            sw.y >= targetInnerY - 4
          ) {
            sw.y = targetInnerY - 4;
            sw.vy = 0;
            sw.vx = 0;
            sw.angle = 0.12;
            sw.grounded = true;
            sw.thrownByPlayer = false;
            sw.bypassBarriers = false;
            sw.originWindowId = null;
            sw.restingAppId = innerApp.id;
            sw.restingSurfaceKind = 'inner';
            sw.restingOffsetX = sw.x - ir.x;
          }
        }
      }

      // Grab/Throw swords collide with topmost visible windows & barriers; Attack-thrown swords ignore/bypass them completely
      if (!sw.grounded && !bypassBarriers && !sw.insideWindowId) {
        for (let ri = solidRects.length - 1; ri >= 0; ri--) {
          const rect = solidRects[ri];
          if (sw.originWindowId && rect.appId === sw.originWindowId) {
            continue;
          }
          if (rect.appId && isRectPointOccludedInSolids(solidRects, rect, sw.x, sw.y)) {
            continue;
          }
          if (
            sw.x >= rect.x + 6 &&
            sw.x <= rect.x + rect.width - 6 &&
            sw.y >= rect.y - 6 &&
            sw.y <= rect.y + 16 &&
            sw.vy >= 0 &&
            prevSwY <= rect.y + 10
          ) {
            sw.y = rect.y - 4;
            sw.vy = 0;
            sw.vx = 0;
            sw.angle = 0.12;
            sw.grounded = true;
            sw.thrownByPlayer = false;
            sw.bypassBarriers = false;
            sw.originWindowId = null;
            sw.restingAppId = rect.appId ?? null;
            sw.restingSurfaceKind = rect.appId ? 'top' : null;
            sw.restingOffsetX = rect.appId ? sw.x - rect.x : undefined;
            break;
          }
          if (
            (sw.thrownByPlayer || Math.abs(sw.vx) > 20) &&
            sw.x >= rect.x - 6 &&
            sw.x <= rect.x + rect.width + 6 &&
            sw.y > rect.y + 8 &&
            sw.y <= rect.y + rect.height + 6
          ) {
            // Upward hit into bottom edge of barrier/window reflects downward cleanly
            if (sw.vy < 0 && prevSwY >= rect.y + rect.height - 6 && prevSwX >= rect.x && prevSwX <= rect.x + rect.width) {
              sw.y = rect.y + rect.height + 8;
              const bounces = sw.bounceCount ?? 0;
              if (bounces < 1) {
                sw.vy = Math.max(85, Math.abs(sw.vy) * 0.42);
              } else {
                sw.vx *= 0.35;
                sw.vy = 45;
              }
              sw.bounceCount = bounces + 1;
              sw.hasBounced = true;
              break;
            }
            const winMidX = rect.x + rect.width * 0.5;
            sw.x = sw.x < winMidX ? rect.x - 8 : rect.x + rect.width + 8;
            const bounces = sw.bounceCount ?? 0;
            if (bounces < 1) {
              sw.vx = (sw.x < winMidX ? -1 : 1) * Math.max(145, Math.abs(sw.vx) * 0.46);
              sw.vy = Math.min(sw.vy, -85);
            } else {
              sw.vx = 0;
              sw.vy = Math.max(sw.vy, 30);
            }
            sw.bounceCount = bounces + 1;
            sw.hasBounced = true;
            break;
          }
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
        sw.bypassBarriers = false;
        sw.originWindowId = null;
        sw.insideWindowId = null;
        sw.restingAppId = null;
        sw.restingSurfaceKind = null;
        sw.restingOffsetX = undefined;
      }
    }
    clampSwordToViewport(sw, world.width, world.height);
  }

  // --- STEP ALL ACTIVE DRAWN CREATURES ---
  for (let i = creatures.length - 1; i >= 0; i--) {
    const c = creatures[i];
    if (c.status === 'active') {
      const alive = stepActiveDrawnCreature(c, creatures, cursor, world, player, clampedDt, events);
      if (!alive) {
        creatures.splice(i, 1);
      } else {
        clampCreatureToViewport(c, world.width, world.height);
      }
    } else {
      clampCreatureToViewport(c, world.width, world.height);
    }
  }

  cursor.x = clamp(cursor.x, 10, Math.max(10, world.width - 10));
  cursor.y = clamp(cursor.y, 10, Math.max(10, world.height - 10));

  return events;
}
