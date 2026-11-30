import { isEntityOccludedByOtherWindow } from './browserContent';
import {
  getCreatureCorePoint,
  hitDownloadedFile,
  hitRecycleBin,
  CursorAndCreaturesEvents,
} from './cursorAi';
import {
  isPointOccludedByFrontWindow,
  pointInRect,
} from './desktopState';
import {
  computePaintLayout,
  erasePaintCanvasPixelsAt,
  meltPaintCanvasPixelsAt,
  PAINT_TOOL_ORDER,
  restorePaintThicknessIfNoActiveReinforcedBox,
  worldToCanvasPoint,
} from './paintEngine';
import {
  AppId,
  CursorEnemyState,
  DesktopWorld,
  DrawnCreatureState,
  PaintGapSpan,
  PaintMeltSpot,
  PaintToolEntity,
  PaintToolId,
  PaintTrapBoxState,
  PaintTrapWallState,
  Rect,
  Stickman,
  WaterSprayDroplet,
} from './types';
import { spawnMeltedInkDrips } from './paintInkEffects';
import { getOpenWindowSurfaces, INNER_FLOOR_INSET, resolveInsideWindowId } from './windowLayers';

export const EYEDROPPER_MAX_WATER = 100;
export const EYEDROPPER_WATER_COST_PER_SPRAY = 2.0;

let nextWaterDropletId = 1;

export interface PaintToolControlInput {
  pressed: boolean;
  rawHeld: boolean;
  aimX: number;
  aimY: number;
  attackUsePressed: boolean;
  attackUseHeld: boolean;
}

export interface PaintToolStepEvents {
  pickedUpTool: boolean;
  threwTool: boolean;
  sprayedWater: boolean;
  erasedStroke: boolean;
  meltedPart: boolean;
  dispelledCreature: boolean;
  usedOtherTool: boolean;
  impactX: number;
  impactY: number;
  hitParticles: Array<{ x: number; y: number; color: string; count: number; speed: number; kind?: 'dust' | 'spark' | 'ring' }>;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function paintSegKey(a: number, b: number): string {
  return a <= b ? `${a}-${b}` : `${b}-${a}`;
}

export function isPriorityGrabbablePaintTool(id: PaintToolId): boolean {
  return id === 'eyedropper' || id === 'eraser';
}

export function createDefaultPaintTools(): PaintToolEntity[] {
  return PAINT_TOOL_ORDER.map((id) => ({
    id,
    status: 'docked',
    carrierId: null,
    lastThrowerId: null,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    grounded: false,
    flightTime: 0,
    insideWindowId: 'paint',
    dockRect: { x: 0, y: 0, width: 0, height: 0 },
    justPickedThisPress: false,
    throwArmed: false,
    throwHoldTime: 0,
    ...(id === 'eyedropper'
      ? { waterLevel: EYEDROPPER_MAX_WATER, maxWaterLevel: EYEDROPPER_MAX_WATER }
      : {}),
  }));
}

export function ensurePaintToolsInitialized(world: DesktopWorld): PaintToolEntity[] {
  if (!world.paintTools || world.paintTools.length !== PAINT_TOOL_ORDER.length) {
    world.paintTools = createDefaultPaintTools();
  } else {
    const dropper = world.paintTools.find((t) => t.id === 'eyedropper');
    if (dropper) {
      if (dropper.maxWaterLevel == null || dropper.maxWaterLevel <= 0) {
        dropper.maxWaterLevel = EYEDROPPER_MAX_WATER;
      }
      if (dropper.waterLevel == null) {
        dropper.waterLevel = dropper.maxWaterLevel;
      }
    }
  }
  if (!world.paintWaterDroplets) {
    world.paintWaterDroplets = [];
  }
  return world.paintTools;
}

export function refillEyedropperWater(world: DesktopWorld): void {
  const tools = ensurePaintToolsInitialized(world);
  const dropper = tools.find((t) => t.id === 'eyedropper');
  if (dropper) {
    dropper.maxWaterLevel = EYEDROPPER_MAX_WATER;
    dropper.waterLevel = EYEDROPPER_MAX_WATER;
  }
}

export function syncPaintToolsDockLayout(world: DesktopWorld): void {
  const tools = ensurePaintToolsInitialized(world);
  const paintApp = world.apps.find((a) => a.id === 'paint');
  if (
    paintApp &&
    (paintApp.status === 'open' || paintApp.status === 'opening') &&
    paintApp.animProgress > 0.05 &&
    world.paint.layout.toolButtons.length === 0
  ) {
    computePaintLayout(paintApp.currentRect, world.paint);
  }
  for (const tool of tools) {
    const btn = world.paint.layout.toolButtons.find((b) => b.id === tool.id);
    if (btn && btn.rect.width > 4) {
      tool.dockRect = { ...btn.rect };
      if (tool.status === 'docked') {
        tool.x = btn.rect.x + btn.rect.width * 0.5;
        tool.y = btn.rect.y + btn.rect.height * 0.5;
        tool.vx = 0;
        tool.vy = 0;
        tool.angle = 0;
        tool.grounded = false;
        tool.insideWindowId = 'paint';
      }
    } else if (tool.status === 'docked') {
      tool.dockRect = { x: 0, y: 0, width: 0, height: 0 };
    }
  }
}

export function resetPaintToolsToDock(
  world: DesktopWorld,
  includeCarried = false,
  actors: Stickman[] = []
): void {
  const tools = ensurePaintToolsInitialized(world);
  refillEyedropperWater(world);
  for (const tool of tools) {
    if (!includeCarried && tool.status === 'carried') continue;
    tool.status = 'docked';
    tool.carrierId = null;
    tool.lastThrowerId = null;
    tool.vx = 0;
    tool.vy = 0;
    tool.angle = 0;
    tool.grounded = false;
    tool.flightTime = 0;
    tool.insideWindowId = 'paint';
    tool.justPickedThisPress = false;
    tool.throwArmed = false;
    tool.throwHoldTime = 0;
  }
  if (includeCarried) {
    for (const actor of actors) {
      actor.hasPaintTool = false;
      actor.carriedPaintToolId = null;
      actor.paintToolPickupReach = null;
      actor.paintToolUseTimer = 0;
      actor.paintToolSprayCooldown = 0;
      actor.paintToolThrowAiming = false;
      actor.paintToolThrowAnimTimer = 0;
    }
  }
  syncPaintToolsDockLayout(world);
}

function minStickmanDistToPoint(st: Stickman, x: number, y: number): number {
  const p = st.points;
  const pts = [p.pelvis, p.chest, p.head, p.lHand, p.rHand, p.lFoot, p.rFoot];
  let best = Infinity;
  for (const pt of pts) {
    const d = Math.hypot(pt.x - x, pt.y - y);
    if (d < best) best = d;
  }
  return best;
}

function minStickmanDistToRect(st: Stickman, r: Rect): number {
  const p = st.points;
  const pts = [p.pelvis, p.chest, p.head, p.lHand, p.rHand, p.lFoot, p.rFoot];
  let best = Infinity;
  for (const pt of pts) {
    const dx = pt.x < r.x ? r.x - pt.x : pt.x > r.x + r.width ? pt.x - (r.x + r.width) : 0;
    const dy = pt.y < r.y ? r.y - pt.y : pt.y > r.y + r.height ? pt.y - (r.y + r.height) : 0;
    const d = Math.hypot(dx, dy);
    if (d < best) best = d;
  }
  return best;
}

function isStickmanFreeToGrabPaintTool(st: Stickman, world: DesktopWorld): boolean {
  return (
    !st.hasBrush &&
    !st.hasWarningBanner &&
    !st.hasLetter &&
    !st.hasPaintTool &&
    !st.swordPickupReach?.active &&
    !st.brushPickupReach?.active &&
    !st.warningPickupReach?.active &&
    !st.letterPickupReach?.active &&
    !st.paintToolPickupReach?.active &&
    world.browser.warningBanner.grabHoldSource == null &&
    !world.warningEntities.some((w) => w.grabHoldSource != null) &&
    world.notepad?.grabHoldLetterId == null &&
    st.hurtTimer <= 0 &&
    !st.cursorGrabbed &&
    !st.eliminated &&
    !st.trappedInBin
  );
}

export function clampPaintToolToViewport(
  tool: PaintToolEntity,
  worldWidth: number,
  worldHeight: number,
  taskbarHeight: number
): void {
  if (worldWidth <= 0 || worldHeight <= 0) return;
  const minX = 14;
  const maxX = Math.max(minX, worldWidth - 14);
  const minY = 14;
  const maxY = Math.max(minY, worldHeight - taskbarHeight - 7);
  if (tool.x < minX) {
    tool.x = minX;
    if (tool.vx < 0) tool.vx = Math.abs(tool.vx) * 0.35;
  } else if (tool.x > maxX) {
    tool.x = maxX;
    if (tool.vx > 0) tool.vx = -Math.abs(tool.vx) * 0.35;
  }
  if (tool.y < minY) {
    tool.y = minY;
    if (tool.vy < 0) tool.vy = Math.abs(tool.vy) * 0.35;
  } else if (tool.y > maxY) {
    tool.y = maxY;
    if (tool.vy > 0) tool.vy = 0;
  }
}

function distPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { dist: number; closestX: number; closestY: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) {
    return { dist: Math.hypot(px - ax, py - ay), closestX: ax, closestY: ay };
  }
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  const cx = ax + dx * t;
  const cy = ay + dy * t;
  return { dist: Math.hypot(px - cx, py - cy), closestX: cx, closestY: cy };
}

function distSegmentToSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): { dist: number; hitX: number; hitY: number } {
  // Exact enough for short combat strokes by sampling 5 points + endpoints both ways
  let bestDist = Infinity;
  let hitX = cx;
  let hitY = cy;
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const sx = ax + (bx - ax) * t;
    const sy = ay + (by - ay) * t;
    const res = distPointToSegment(sx, sy, cx, cy, dx, dy);
    if (res.dist < bestDist) {
      bestDist = res.dist;
      hitX = res.closestX;
      hitY = res.closestY;
    }
  }
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const tx = cx + (dx - cx) * t;
    const ty = cy + (dy - cy) * t;
    const res = distPointToSegment(tx, ty, ax, ay, bx, by);
    if (res.dist < bestDist) {
      bestDist = res.dist;
      hitX = tx;
      hitY = ty;
    }
  }
  return { dist: bestDist, hitX, hitY };
}

function segmentParamAtPoint(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return 0.5;
  return clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
}

export function mergeGapSpans(spans: PaintGapSpan[]): PaintGapSpan[] {
  if (spans.length === 0) return [];
  const sorted = spans
    .map((s) => ({ u0: clamp(Math.min(s.u0, s.u1), 0, 1), u1: clamp(Math.max(s.u0, s.u1), 0, 1) }))
    .filter((s) => s.u1 - s.u0 > 0.005)
    .sort((a, b) => a.u0 - b.u0);
  if (sorted.length === 0) return [];
  const merged: PaintGapSpan[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = sorted[i];
    if (cur.u0 <= prev.u1 + 0.025) {
      prev.u1 = Math.max(prev.u1, cur.u1);
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

export function totalGapCoverage(gaps: PaintGapSpan[] | undefined): number {
  if (!gaps || gaps.length === 0) return 0;
  let sum = 0;
  for (const g of gaps) {
    sum += Math.max(0, Math.min(1, g.u1) - Math.max(0, g.u0));
  }
  return sum;
}

function maxSingleGapSpan(gaps: PaintGapSpan[] | undefined): number {
  if (!gaps || gaps.length === 0) return 0;
  let best = 0;
  for (const g of gaps) {
    best = Math.max(best, Math.max(0, Math.min(1, g.u1) - Math.max(0, g.u0)));
  }
  return best;
}

function addLocalMeltSpot(
  spots: PaintMeltSpot[],
  gaps: PaintGapSpan[],
  u: number,
  radiusU: number,
  meltInc: number,
  gapThreshold: number
): PaintGapSpan[] {
  const cu = clamp(u, 0, 1);
  let target = spots.find((s) => Math.abs(s.u - cu) <= radiusU * 0.85);
  if (!target) {
    target = { u: cu, radius: radiusU, depth: 0, flow: 0 };
    spots.push(target);
    if (spots.length > 10) spots.shift();
  } else {
    target.u = clamp((target.u * 2 + cu) / 3, 0, 1);
    target.radius = Math.max(target.radius, radiusU);
  }
  target.depth = Math.min(1.45, target.depth + meltInc);
  target.flow = Math.min(1, target.flow + meltInc * 0.85);

  if (target.depth >= gapThreshold) {
    const excess = target.depth - gapThreshold;
    const halfGap = target.radius * (0.58 + excess * 0.85);
    gaps.push({
      u0: clamp(target.u - halfGap, 0, 1),
      u1: clamp(target.u + halfGap, 0, 1),
    });
    return mergeGapSpans(gaps);
  }
  return gaps;
}

function getSolidRemainingIntervals(gaps: PaintGapSpan[] | undefined): PaintGapSpan[] {
  const merged = gaps && gaps.length > 0 ? mergeGapSpans(gaps) : [];
  if (merged.length === 0) return [{ u0: 0, u1: 1 }];
  const res: PaintGapSpan[] = [];
  let cursorU = 0;
  for (const g of merged) {
    if (g.u0 > cursorU + 0.01) {
      res.push({ u0: cursorU, u1: g.u0 });
    }
    cursorU = Math.max(cursorU, g.u1);
  }
  if (cursorU < 1 - 0.01) {
    res.push({ u0: cursorU, u1: 1 });
  }
  return res;
}

function recomputeCreatureMaskFromSegments(creature: DrawnCreatureState): void {
  const keepHead = creature.drawnPointMask[creature.headPointIndex] && !creature.headErased;
  const mask = new Array<boolean>(creature.points.length).fill(false);
  for (const seg of creature.drawnSegments) {
    if (seg.a >= 0 && seg.a < mask.length) mask[seg.a] = true;
    if (seg.b >= 0 && seg.b < mask.length) mask[seg.b] = true;
  }
  if (keepHead && creature.headPointIndex >= 0 && creature.headPointIndex < mask.length) {
    mask[creature.headPointIndex] = true;
  }
  creature.drawnPointMask = mask;
  creature.drawnPointCount = mask.filter(Boolean).length;
}

function hasAnySegmentInSet(creature: DrawnCreatureState, pairs: Array<[number, number]>): boolean {
  return creature.drawnSegments.some((s) =>
    pairs.some(([a, b]) => (s.a === a && s.b === b) || (s.a === b && s.b === a))
  );
}

export function shouldCreatureCollapse(creature: DrawnCreatureState): boolean {
  const headIntact = Boolean(creature.drawnPointMask[creature.headPointIndex] && !creature.headErased);
  const segCount = creature.drawnSegments.length;
  if (segCount === 0 && !headIntact) {
    return true;
  }
  if (creature.status === 'drawing') {
    // While still being drawn, only collapse if all drawn parts so far AND current step were destroyed
    // AND at least one part had already been eroded.
    const erasedCount = (creature.erasedSegmentKeys?.length ?? 0) + (creature.headErased ? 1 : 0);
    if (erasedCount === 0) return false;
    // If Cursor hasn't finished remaining steps yet, collapse if all completed/drawn parts + head are wiped out
    if (segCount === 0 && !headIntact && creature.completedSteps >= 2) {
      return true;
    }
    // Or if every step up to end was erased
    if (creature.completedSteps >= creature.steps.length - 1 && segCount === 0 && !headIntact) {
      return true;
    }
    return false;
  }

  // Active creatures collapse when core structure collapses or total integrity drops to 0
  if (creature.hp <= 0) return true;
  if (creature.kind === 'blackSwordsman' || creature.kind === 'inkColossus') {
    const hasCoreSpine = hasAnySegmentInSet(creature, [
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
    if (!headIntact && !hasCoreSpine) return true;
    if (segCount === 0 && !headIntact) return true;
    // If no legs, no arms, no head and only 1 lone spine stick left
    if (!headIntact && segCount <= 1) return true;
  } else {
    const hasCoreSpine = hasAnySegmentInSet(creature, [
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
    if (!headIntact && !hasCoreSpine) return true;
    if (segCount <= 1 && !headIntact) return true;
  }
  return false;
}

export function erodeCreaturePart(
  creature: DrawnCreatureState,
  target: { type: 'segment'; a: number; b: number } | { type: 'head' },
  reason: 'melt' | 'erase'
): boolean {
  if (!creature.erasedSegmentKeys) creature.erasedSegmentKeys = [];
  if (!creature.segmentMelt) creature.segmentMelt = {};

  if (target.type === 'head') {
    if (creature.headErased || !creature.drawnPointMask[creature.headPointIndex]) {
      return false;
    }
    creature.headErased = true;
    creature.headMelt = reason === 'melt' ? 1 : 0;
    creature.drawnPointMask[creature.headPointIndex] = false;
    // Also sever neck-head visual connection if isolated or keep neck intact
    creature.drawnPointCount = creature.drawnPointMask.filter(Boolean).length;
    creature.hp = Math.max(0, creature.hp - Math.max(14, Math.round(creature.maxHp * 0.24)));
    creature.hitFlash = Math.max(creature.hitFlash, 0.72);
    return true;
  }

  const key = paintSegKey(target.a, target.b);
  const idx = creature.drawnSegments.findIndex((s) => paintSegKey(s.a, s.b) === key);
  if (idx < 0) return false;

  if (!creature.erasedSegmentKeys.includes(key)) {
    creature.erasedSegmentKeys.push(key);
  }
  creature.drawnSegments.splice(idx, 1);
  creature.constraints = creature.constraints.filter((c) => paintSegKey(c.a, c.b) !== key);
  delete creature.segmentMelt[key];
  if (creature.segmentGaps) delete creature.segmentGaps[key];
  if (creature.segmentMeltSpots) delete creature.segmentMeltSpots[key];

  if (creature.kind === 'blackSwordsman' && (target.a === 12 || target.b === 12)) {
    creature.hasSword = false;
    creature.swordSwingTimer = 0;
    creature.swordDisarmedByTool = true;
  } else if (creature.kind === 'inkColossus' && (target.a === 12 || target.b === 12)) {
    creature.hasHeavyWeapon = false;
    creature.swordSwingTimer = 0;
    creature.swordDisarmedByTool = true;
  }

  recomputeCreatureMaskFromSegments(creature);
  const dmg =
    target.a === 12 || target.b === 12
      ? 14
      : Math.max(10, Math.round(creature.maxHp / Math.max(4, creature.steps.length + 2)));
  creature.hp = Math.max(0, creature.hp - dmg);
  creature.hitFlash = Math.max(creature.hitFlash, 0.68);
  return true;
}

function dispelCreatureFromTool(
  world: DesktopWorld,
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[],
  idx: number,
  events: PaintToolStepEvents
): void {
  const creature = creatures[idx];
  if (!creature) return;
  for (const w of world.warningEntities ?? []) {
    if (w.pinnedEnemy?.kind === 'creature' && w.pinnedEnemy.creatureId === creature.id) {
      w.pinnedEnemy = null;
    }
  }
  if (cursor.activeCreatureId === creature.id) {
    cursor.activeCreatureId = null;
    if (cursor.mode === 'drawing') {
      cursor.mode = 'stalk';
      cursor.visual = 'pointer';
      cursor.drawCooldown = 5.5;
      cursor.decisionCooldown = 0.65;
      cursor.stunTimer = Math.max(cursor.stunTimer, 0.28);
    }
  }
  const core = getCreatureCorePoint(creature);
  events.dispelledCreature = true;
  events.impactX = core.x;
  events.impactY = core.y;
  creatures.splice(idx, 1);
}

function addCreatureWaterDrip(
  creature: DrawnCreatureState,
  x: number,
  y: number,
  color = '#0EA5E9'
): void {
  if (!creature.waterDrips) creature.waterDrips = [];
  creature.waterDrips.push({
    x: x + (Math.random() - 0.5) * 4,
    y: y + 1,
    vy: 28 + Math.random() * 44,
    life: 0,
    maxLife: 0.36 + Math.random() * 0.22,
    radius: 1.8 + Math.random() * 1.4,
    color,
  });
  if (creature.waterDrips.length > 26) {
    creature.waterDrips.shift();
  }
}

function isPointInsideTrapBoxInterior(x: number, y: number, box: PaintTrapBoxState): boolean {
  const r = box.rect;
  return x > r.x + 2 && x < r.x + r.width - 2 && y > r.y + 2 && y < r.y + r.height - 2;
}

function findContainingTrapBoxId(
  world: DesktopWorld,
  x: number,
  y: number
): number | null {
  for (const box of world.paintTrapBoxes ?? []) {
    if (!box.active || box.isDrawing) continue;
    if (isPointInsideTrapBoxInterior(x, y, box)) {
      return box.id;
    }
  }
  return null;
}

function applyWaterDropletImpact(
  droplet: WaterSprayDroplet,
  world: DesktopWorld,
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[],
  events: PaintToolStepEvents,
  actors: Stickman[] = []
): boolean {
  const hitPad = droplet.radius + 9;
  const px0 = droplet.prevX ?? droplet.x;
  const py0 = droplet.prevY ?? droplet.y;
  for (let ci = creatures.length - 1; ci >= 0; ci--) {
    const c = creatures[ci];
    if (!c.segmentMelt) c.segmentMelt = {};

    let bestType: 'head' | 'segment' | 'live' | null = null;
    let bestDist = Infinity;
    let bestHitX = droplet.x;
    let bestHitY = droplet.y;
    let bestSeg: { a: number; b: number } | null = null;

    // 1. Check head circle if drawn (swept trajectory)
    const headPt = c.points[c.headPointIndex];
    if (headPt && c.drawnPointMask[c.headPointIndex] && !c.headErased) {
      const headSeg = distPointToSegment(headPt.x, headPt.y, px0, py0, droplet.x, droplet.y);
      const hd = headSeg.dist - headPt.radius * 0.85;
      if (hd <= hitPad && hd < bestDist) {
        bestDist = hd;
        bestType = 'head';
        bestHitX = headSeg.closestX;
        bestHitY = headSeg.closestY;
      }
    }

    // 2. Check drawn permanent segments (only against remaining un-erased intervals!)
    for (const seg of c.drawnSegments) {
      const pA = c.points[seg.a];
      const pB = c.points[seg.b];
      if (!pA || !pB) continue;
      const key = paintSegKey(seg.a, seg.b);
      const solidSpans = getSolidRemainingIntervals(c.segmentGaps?.[key]);
      for (const span of solidSpans) {
        const ax = pA.x + (pB.x - pA.x) * span.u0;
        const ay = pA.y + (pB.y - pA.y) * span.u0;
        const bx = pA.x + (pB.x - pA.x) * span.u1;
        const by = pA.y + (pB.y - pA.y) * span.u1;
        const res = distSegmentToSegment(px0, py0, droplet.x, droplet.y, ax, ay, bx, by);
        if (res.dist <= hitPad && res.dist < bestDist) {
          bestDist = res.dist;
          bestType = 'segment';
          bestSeg = seg;
          bestHitX = res.hitX;
          bestHitY = res.hitY;
        }
      }
    }

    // 3. Check in-progress live drawing stroke if cursor is mid-stroke
    if (!bestType && c.status === 'drawing') {
      const step = c.steps[c.completedSteps];
      if (step && c.stepProgress > 0.08) {
        if (step.kind === 'circle' && step.circlePointIndex !== undefined) {
          const cpt = c.points[step.circlePointIndex];
          const r = step.circleRadius ?? 8;
          if (cpt) {
            const cSeg = distPointToSegment(cpt.x, cpt.y, px0, py0, droplet.x, droplet.y);
            if (cSeg.dist <= r + hitPad) {
              bestType = 'live';
              bestHitX = cSeg.closestX;
              bestHitY = cSeg.closestY;
            }
          }
        } else if (step.segments.length > 0) {
          for (const seg of step.segments) {
            const pA = c.points[seg.a];
            const pB = c.points[seg.b];
            if (!pA || !pB) continue;
            const res = distSegmentToSegment(px0, py0, droplet.x, droplet.y, pA.x, pA.y, pB.x, pB.y);
            if (res.dist <= hitPad) {
              bestType = 'live';
              bestHitX = res.hitX;
              bestHitY = res.hitY;
              break;
            }
          }
        }
      }
    }

    if (!bestType) continue;

    events.impactX = bestHitX;
    events.impactY = bestHitY;
    addCreatureWaterDrip(c, bestHitX, bestHitY, '#0EA5E9');
    addCreatureWaterDrip(c, bestHitX + 2, bestHitY + 1, c.color);
    spawnMeltedInkDrips(world, bestHitX, bestHitY, c.color, c.insideWindowId ?? null, 2);
    events.hitParticles.push({
      x: bestHitX,
      y: bestHitY,
      color: '#38BDF8',
      count: 4,
      speed: 115,
      kind: 'spark',
    });

    if (bestType === 'head') {
      c.headMelt = (c.headMelt ?? 0) + 0.44;
      if (!c.headMeltSpots) c.headMeltSpots = [];
      const hPt = c.points[c.headPointIndex];
      const hAng = hPt ? Math.atan2(bestHitY - hPt.y, bestHitX - hPt.x) : 0;
      let hSpot = c.headMeltSpots.find((s) => Math.abs(Math.atan2(Math.sin(s.angle - hAng), Math.cos(s.angle - hAng))) < 0.75);
      if (!hSpot) {
        hSpot = { angle: hAng, depth: 0, flow: 0 };
        c.headMeltSpots.push(hSpot);
        if (c.headMeltSpots.length > 6) c.headMeltSpots.shift();
      }
      hSpot.depth = Math.min(1.3, hSpot.depth + 0.48);
      hSpot.flow = Math.min(1, hSpot.flow + 0.42);
      c.hitFlash = Math.max(c.hitFlash, 0.35);
      if (c.headMelt >= 1) {
        erodeCreaturePart(c, { type: 'head' }, 'melt');
        events.meltedPart = true;
        events.hitParticles.push({
          x: bestHitX,
          y: bestHitY,
          color: '#0EA5E9',
          count: 8,
          speed: 145,
          kind: 'spark',
        });
      }
    } else if (bestType === 'segment' && bestSeg) {
      const key = paintSegKey(bestSeg.a, bestSeg.b);
      const pA = c.points[bestSeg.a];
      const pB = c.points[bestSeg.b];
      const hitU = pA && pB ? segmentParamAtPoint(bestHitX, bestHitY, pA.x, pA.y, pB.x, pB.y) : 0.5;
      if (!c.segmentMeltSpots) c.segmentMeltSpots = {};
      if (!c.segmentGaps) c.segmentGaps = {};
      const spots = c.segmentMeltSpots[key] ?? (c.segmentMeltSpots[key] = []);
      const gaps = c.segmentGaps[key] ?? [];
      c.segmentGaps[key] = addLocalMeltSpot(spots, gaps, hitU, 0.2, 0.48, 0.68);
      c.segmentMelt[key] = (c.segmentMelt[key] ?? 0) + 0.44;
      c.hitFlash = Math.max(c.hitFlash, 0.35);
      if (c.segmentMelt[key] >= 1 || totalGapCoverage(c.segmentGaps[key]) >= 0.55) {
        erodeCreaturePart(c, { type: 'segment', a: bestSeg.a, b: bestSeg.b }, 'melt');
        events.meltedPart = true;
        events.hitParticles.push({
          x: bestHitX,
          y: bestHitY,
          color: '#0EA5E9',
          count: 8,
          speed: 145,
          kind: 'spark',
        });
      }
    } else if (bestType === 'live') {
      c.stepProgress = Math.max(0, c.stepProgress - 0.38);
      c.headMelt = (c.headMelt ?? 0) + 0.25;
      c.hitFlash = Math.max(c.hitFlash, 0.35);
      if (c.status === 'drawing') {
        cursor.stunTimer = Math.max(cursor.stunTimer, 0.14);
      }
    }

    if (shouldCreatureCollapse(c)) {
      dispelCreatureFromTool(world, cursor, creatures, ci, events);
    }
    return true;
  }

  // Also check PaintTrapBox walls for localized water spray melting + colored ink drips
  const trapBoxes = world.paintTrapBoxes;
  if (trapBoxes && trapBoxes.length > 0) {
    const ownerActor = droplet.ownerId
      ? actors.find((a) => a.id === droplet.ownerId)
      : undefined;
    for (let bi = trapBoxes.length - 1; bi >= 0; bi--) {
      const box = trapBoxes[bi];
      if (!box.active || box.isDrawing) continue;

      const wallHitPad = droplet.radius + Math.max(7, box.wallThickness * 0.7);
      let bestWall: PaintTrapWallState | null = null;
      let bestSide: 'top' | 'right' | 'bottom' | 'left' | null = null;
      let bestSegSpec: { ax: number; ay: number; bx: number; by: number } | null = null;
      let bestDist = Infinity;
      let hitX = droplet.x;
      let hitY = droplet.y;

      for (const seg of getTrapBoxWallSegments(box)) {
        const solidSpans = getSolidRemainingIntervals(seg.wall.gaps);
        if (!seg.wall.intact && solidSpans.length === 0) continue;
        for (const span of solidSpans) {
          const ax = seg.ax + (seg.bx - seg.ax) * span.u0;
          const ay = seg.ay + (seg.by - seg.ay) * span.u0;
          const bx = seg.ax + (seg.bx - seg.ax) * span.u1;
          const by = seg.ay + (seg.by - seg.ay) * span.u1;
          const res = distSegmentToSegment(px0, py0, droplet.x, droplet.y, ax, ay, bx, by);
          if (res.dist <= wallHitPad && res.dist < bestDist) {
            bestDist = res.dist;
            bestWall = seg.wall;
            bestSide = seg.side;
            bestSegSpec = seg;
            hitX = res.hitX;
            hitY = res.hitY;
          }
        }
      }

      if (!bestWall || !bestSide || !bestSegSpec) continue;

      const hitU = segmentParamAtPoint(
        hitX,
        hitY,
        bestSegSpec.ax,
        bestSegSpec.ay,
        bestSegSpec.bx,
        bestSegSpec.by
      );
      if (!bestWall.meltSpots) bestWall.meltSpots = [];
      const meltInc = box.isReinforced ? 0.36 : 0.52;
      bestWall.gaps = addLocalMeltSpot(
        bestWall.meltSpots,
        bestWall.gaps ?? [],
        hitU,
        0.19,
        meltInc,
        0.72
      );
      bestWall.melt = Math.min(1, bestWall.melt + meltInc);
      bestWall.hitFlash = 0.75;
      box.hitFlash = Math.max(box.hitFlash, 0.55);
      events.impactX = hitX;
      events.impactY = hitY;
      spawnMeltedInkDrips(world, hitX, hitY, box.color, box.insideWindowId ?? null, 2);
      events.hitParticles.push({
        x: hitX,
        y: hitY,
        color: '#38BDF8',
        count: 4,
        speed: 115,
        kind: 'spark',
      });

      const breachedByGap =
        maxSingleGapSpan(bestWall.gaps) >= 0.22 || totalGapCoverage(bestWall.gaps) >= 0.34;
      if (bestWall.intact && (bestWall.melt >= 1 || breachedByGap)) {
        bestWall.intact = false;
        bestWall.erased = true;
        if (!breachedByGap) {
          bestWall.gaps = mergeGapSpans([
            ...(bestWall.gaps ?? []),
            { u0: clamp(hitU - 0.19, 0, 1), u1: clamp(hitU + 0.19, 0, 1) },
          ]);
        }
        events.meltedPart = true;
        events.hitParticles.push({
          x: hitX,
          y: hitY,
          color: box.color,
          count: 8,
          speed: 140,
          kind: 'spark',
        });
        const anyIntact =
          box.walls.top.intact ||
          box.walls.right.intact ||
          box.walls.bottom.intact ||
          box.walls.left.intact;
        if (!anyIntact) {
          box.active = false;
          restorePaintThicknessIfNoActiveReinforcedBox(world, 6);
        }
      }
      return true;
    }
  }

  // Also check Paint Studio canvas pixels for true pixel-by-pixel water melting when Paint is open
  const paintApp = world.apps.find((a) => a.id === 'paint');
  if (
    paintApp &&
    (paintApp.status === 'open' || paintApp.status === 'opening') &&
    paintApp.animProgress > 0.65 &&
    pointInRect(droplet.x, droplet.y, world.paint.layout.canvasRect, 0) &&
    !isPointOccludedByFrontWindow(world, 'paint', droplet.x, droplet.y)
  ) {
    const cpt = worldToCanvasPoint(world.paint, droplet.x, droplet.y, false);
    if (
      cpt.x >= 0 &&
      cpt.x < world.paint.canvasWidth &&
      cpt.y >= 0 &&
      cpt.y < world.paint.canvasHeight
    ) {
      const meltedColor = meltPaintCanvasPixelsAt(world.paint, cpt.x, cpt.y, 7);
      if (meltedColor) {
        events.impactX = droplet.x;
        events.impactY = droplet.y;
        events.meltedPart = true;
        spawnMeltedInkDrips(world, droplet.x, droplet.y, meltedColor, 'paint', 1);
        events.hitParticles.push({
          x: droplet.x,
          y: droplet.y,
          color: '#38BDF8',
          count: 3,
          speed: 95,
          kind: 'spark',
        });
        return true;
      }
    }
  }
  return false;
}

function getTrapBoxWallSegments(box: PaintTrapBoxState): Array<{
  side: 'top' | 'right' | 'bottom' | 'left';
  wall: PaintTrapWallState;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}> {
  const r = box.rect;
  return [
    { side: 'top', wall: box.walls.top, ax: r.x, ay: r.y, bx: r.x + r.width, by: r.y },
    { side: 'right', wall: box.walls.right, ax: r.x + r.width, ay: r.y, bx: r.x + r.width, by: r.y + r.height },
    { side: 'bottom', wall: box.walls.bottom, ax: r.x, ay: r.y + r.height, bx: r.x + r.width, by: r.y + r.height },
    { side: 'left', wall: box.walls.left, ax: r.x, ay: r.y, bx: r.x, by: r.y + r.height },
  ];
}

function applyEraserSweepToTrapBoxes(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  world: DesktopWorld,
  events: PaintToolStepEvents,
  actorId?: Stickman['id'],
  actorOriginPos?: { x: number; y: number }
): void {
  const boxes = world.paintTrapBoxes;
  if (!boxes || boxes.length === 0) return;
  const eraserHitR = 13.5;
  for (let bi = boxes.length - 1; bi >= 0; bi--) {
    const box = boxes[bi];
    if (!box.active || box.isDrawing) continue;

    let bestWall: PaintTrapWallState | null = null;
    let bestSegSpec: { ax: number; ay: number; bx: number; by: number } | null = null;
    let bestScore = Infinity;
    let hitX = ax;
    let hitY = ay;
    const hitPad = eraserHitR + box.wallThickness * 0.5;
    for (const seg of getTrapBoxWallSegments(box)) {
      const solidSpans = getSolidRemainingIntervals(seg.wall.gaps);
      if (!seg.wall.intact && solidSpans.length === 0) continue;
      for (const span of solidSpans) {
        const sax = seg.ax + (seg.bx - seg.ax) * span.u0;
        const say = seg.ay + (seg.by - seg.ay) * span.u0;
        const sbx = seg.ax + (seg.bx - seg.ax) * span.u1;
        const sby = seg.ay + (seg.by - seg.ay) * span.u1;
        const res = distSegmentToSegment(ax, ay, bx, by, sax, say, sbx, sby);
        const score = res.dist + (seg.wall.intact ? 0 : 100);
        if (res.dist <= hitPad && score < bestScore) {
          bestScore = score;
          bestWall = seg.wall;
          bestSegSpec = seg;
          hitX = res.hitX;
          hitY = res.hitY;
        }
      }
    }
    if (!bestWall || !bestSegSpec) continue;

    const wallLen = Math.max(20, Math.hypot(bestSegSpec.bx - bestSegSpec.ax, bestSegSpec.by - bestSegSpec.ay));
    const uStart = segmentParamAtPoint(ax, ay, bestSegSpec.ax, bestSegSpec.ay, bestSegSpec.bx, bestSegSpec.by);
    const uEnd = segmentParamAtPoint(bx, by, bestSegSpec.ax, bestSegSpec.ay, bestSegSpec.bx, bestSegSpec.by);
    const uHit = segmentParamAtPoint(hitX, hitY, bestSegSpec.ax, bestSegSpec.ay, bestSegSpec.bx, bestSegSpec.by);
    const padU = clamp(18 / wallLen, 0.14, 0.24);
    const gapU0 = clamp(Math.min(uHit, uStart, uEnd) - padU * 0.65, 0, 1);
    const gapU1 = clamp(Math.max(uHit, uStart, uEnd) + padU * 0.65, 0, 1);
    const minSpanU0 = clamp(uHit - padU, 0, 1);
    const minSpanU1 = clamp(uHit + padU, 0, 1);
    let sweepU0 = Math.min(gapU0, minSpanU0);
    let sweepU1 = Math.max(gapU1, minSpanU1);
    if (
      box.hitCooldown <= 0.04 &&
      (bestWall.gaps ?? []).some((g) => sweepU0 <= g.u1 + 0.025 && sweepU1 >= g.u0 - 0.025)
    ) {
      sweepU0 = clamp(sweepU0 - 0.055, 0, 1);
      sweepU1 = clamp(sweepU1 + 0.055, 0, 1);
    }
    bestWall.gaps = mergeGapSpans([
      ...(bestWall.gaps ?? []),
      { u0: sweepU0, u1: sweepU1 },
    ]);

    if (maxSingleGapSpan(bestWall.gaps) >= 0.30 || totalGapCoverage(bestWall.gaps) >= 0.40) {
      bestWall.intact = false;
      bestWall.erased = true;
    }
    bestWall.hitFlash = 1;
    box.hitCooldown = 0.12;
    box.hitFlash = 1;
    box.shakeTimer = 0.2;
    events.erasedStroke = true;
    events.impactX = hitX;
    events.impactY = hitY;
    events.hitParticles.push({
      x: hitX,
      y: hitY,
      color: '#F8FAFC',
      count: 6,
      speed: 125,
      kind: 'dust',
    });

    const anyIntact =
      box.walls.top.intact ||
      box.walls.right.intact ||
      box.walls.bottom.intact ||
      box.walls.left.intact;
    if (!anyIntact) {
      box.active = false;
      restorePaintThicknessIfNoActiveReinforcedBox(world, 6);
    }
  }
}

function applyEraserSweepToPaintCanvas(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  world: DesktopWorld,
  events: PaintToolStepEvents
): void {
  const paintApp = world.apps.find((a) => a.id === 'paint');
  if (
    !paintApp ||
    (paintApp.status !== 'open' && paintApp.status !== 'opening') ||
    paintApp.animProgress <= 0.65
  ) {
    return;
  }
  const cr = world.paint.layout.canvasRect;
  if (cr.width <= 4 || cr.height <= 4) return;
  let erasedAny = false;
  let hitX = (ax + bx) * 0.5;
  let hitY = (ay + by) * 0.5;
  for (let i = 0; i <= 2; i++) {
    const t = i / 2;
    const wx = ax + (bx - ax) * t;
    const wy = ay + (by - ay) * t;
    if (!pointInRect(wx, wy, cr, 0)) continue;
    if (isPointOccludedByFrontWindow(world, 'paint', wx, wy)) continue;
    const cpt = worldToCanvasPoint(world.paint, wx, wy, false);
    if (
      cpt.x >= 0 &&
      cpt.x < world.paint.canvasWidth &&
      cpt.y >= 0 &&
      cpt.y < world.paint.canvasHeight
    ) {
      if (erasePaintCanvasPixelsAt(world.paint, cpt.x, cpt.y, 9)) {
        erasedAny = true;
        hitX = wx;
        hitY = wy;
      }
    }
  }
  if (erasedAny) {
    events.erasedStroke = true;
    events.impactX = hitX;
    events.impactY = hitY;
    events.hitParticles.push({
      x: hitX,
      y: hitY,
      color: '#F8FAFC',
      count: 4,
      speed: 95,
      kind: 'dust',
    });
  }
}

function applyEraserSweepToCreatures(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  world: DesktopWorld,
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[],
  events: PaintToolStepEvents
): void {
  const eraserHitR = 12.5;
  for (let ci = creatures.length - 1; ci >= 0; ci--) {
    const c = creatures[ci];
    if ((c.eraserHitCooldown ?? 0) > 0) continue;

    const candidates: Array<{
      dist: number;
      hitX: number;
      hitY: number;
      hitU: number;
      segLen: number;
      part: { type: 'head' } | { type: 'segment'; a: number; b: number };
    }> = [];

    const headPt = c.points[c.headPointIndex];
    if (headPt && c.drawnPointMask[c.headPointIndex] && !c.headErased) {
      const hRes = distPointToSegment(headPt.x, headPt.y, ax, ay, bx, by);
      const hDist = hRes.dist - headPt.radius * 0.85;
      if (hDist <= eraserHitR) {
        candidates.push({
          dist: hDist,
          hitX: headPt.x,
          hitY: headPt.y,
          hitU: 0.5,
          segLen: headPt.radius * 2,
          part: { type: 'head' },
        });
      }
    }

    for (const seg of c.drawnSegments) {
      const pA = c.points[seg.a];
      const pB = c.points[seg.b];
      if (!pA || !pB) continue;
      const key = paintSegKey(seg.a, seg.b);
      const segLen = Math.hypot(pB.x - pA.x, pB.y - pA.y);
      const solidSpans = getSolidRemainingIntervals(c.segmentGaps?.[key]);
      for (const span of solidSpans) {
        const sax = pA.x + (pB.x - pA.x) * span.u0;
        const say = pA.y + (pB.y - pA.y) * span.u0;
        const sbx = pA.x + (pB.x - pA.x) * span.u1;
        const sby = pA.y + (pB.y - pA.y) * span.u1;
        const res = distSegmentToSegment(ax, ay, bx, by, sax, say, sbx, sby);
        if (res.dist <= eraserHitR) {
          candidates.push({
            dist: res.dist,
            hitX: res.hitX,
            hitY: res.hitY,
            hitU: segmentParamAtPoint(res.hitX, res.hitY, pA.x, pA.y, pB.x, pB.y),
            segLen,
            part: { type: 'segment', a: seg.a, b: seg.b },
          });
        }
      }
    }

    // Also scrub live drawing stroke if cursor is mid-step
    let hitLiveStroke = false;
    if (c.status === 'drawing') {
      const step = c.steps[c.completedSteps];
      if (step && c.stepProgress > 0.05) {
        if (step.kind === 'circle' && step.circlePointIndex !== undefined) {
          const cpt = c.points[step.circlePointIndex];
          const r = step.circleRadius ?? 8;
          if (cpt && distPointToSegment(cpt.x, cpt.y, ax, ay, bx, by).dist <= r + eraserHitR) {
            hitLiveStroke = true;
          }
        } else {
          for (const seg of step.segments) {
            const pA = c.points[seg.a];
            const pB = c.points[seg.b];
            if (!pA || !pB) continue;
            if (distSegmentToSegment(ax, ay, bx, by, pA.x, pA.y, pB.x, pB.y).dist <= eraserHitR) {
              hitLiveStroke = true;
              break;
            }
          }
        }
      }
    }

    if (candidates.length === 0 && !hitLiveStroke) continue;

    c.eraserHitCooldown = 0.095;
    candidates.sort((u, v) => u.dist - v.dist);
    // Erase strictly the contacted stroke (or 2 only if essentially overlapping at a joint)
    const maxPartsPerSwipe =
      candidates.length >= 2 && candidates[1].dist <= 6.0 ? 2 : 1;
    let erasedAny = false;
    for (let k = 0; k < Math.min(maxPartsPerSwipe, candidates.length); k++) {
      const hit = candidates[k];
      if (hit.part.type === 'segment' && hit.segLen >= 22 && hit.dist > 7.5) {
        // Grazing contact on a longer segment erases ONLY the contacted sub-span first!
        const key = paintSegKey(hit.part.a, hit.part.b);
        if (!c.segmentGaps) c.segmentGaps = {};
        const halfU = clamp(9.5 / Math.max(16, hit.segLen), 0.16, 0.34);
        c.segmentGaps[key] = mergeGapSpans([
          ...(c.segmentGaps[key] ?? []),
          { u0: clamp(hit.hitU - halfU, 0, 1), u1: clamp(hit.hitU + halfU, 0, 1) },
        ]);
        c.hitFlash = Math.max(c.hitFlash, 0.45);
        erasedAny = true;
        events.erasedStroke = true;
        events.impactX = hit.hitX;
        events.impactY = hit.hitY;
        events.hitParticles.push({
          x: hit.hitX,
          y: hit.hitY,
          color: '#F8FAFC',
          count: 4,
          speed: 110,
          kind: 'dust',
        });
        if (totalGapCoverage(c.segmentGaps[key]) >= 0.48) {
          erodeCreaturePart(c, hit.part, 'erase');
        }
      } else if (erodeCreaturePart(c, hit.part, 'erase')) {
        erasedAny = true;
        events.erasedStroke = true;
        events.impactX = hit.hitX;
        events.impactY = hit.hitY;
        events.hitParticles.push({
          x: hit.hitX,
          y: hit.hitY,
          color: '#F8FAFC',
          count: 5,
          speed: 120,
          kind: 'dust',
        });
      }
    }

    if (hitLiveStroke && c.status === 'drawing') {
      c.stepProgress = Math.max(0, c.stepProgress - 0.65);
      c.hitFlash = Math.max(c.hitFlash, 0.55);
      cursor.stunTimer = Math.max(cursor.stunTimer, 0.22);
      erasedAny = true;
      events.erasedStroke = true;
      const core = getCreatureCorePoint(c);
      events.impactX = core.x;
      events.impactY = core.y;
      events.hitParticles.push({
        x: core.x,
        y: core.y,
        color: '#F8FAFC',
        count: 4,
        speed: 105,
        kind: 'dust',
      });
    }

    if (erasedAny && shouldCreatureCollapse(c)) {
      dispelCreatureFromTool(world, cursor, creatures, ci, events);
    }
  }
}

export function stepPaintToolPhysics(
  world: DesktopWorld,
  actors: Stickman[],
  activeStickman: Stickman,
  ctrl: PaintToolControlInput,
  isPaintDockUnoccluded: boolean,
  dt: number,
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[]
): PaintToolStepEvents {
  const events: PaintToolStepEvents = {
    pickedUpTool: false,
    threwTool: false,
    sprayedWater: false,
    erasedStroke: false,
    meltedPart: false,
    dispelledCreature: false,
    usedOtherTool: false,
    impactX: 0,
    impactY: 0,
    hitParticles: [],
  };

  const tools = ensurePaintToolsInitialized(world);
  syncPaintToolsDockLayout(world);

  const paintApp = world.apps.find((a) => a.id === 'paint');
  const paintOpen = Boolean(
    paintApp && (paintApp.status === 'open' || paintApp.status === 'opening') && paintApp.animProgress > 0.45
  );

  // 1. Update creature drip/cooldown timers
  for (const c of creatures) {
    if ((c.eraserHitCooldown ?? 0) > 0) {
      c.eraserHitCooldown = Math.max(0, (c.eraserHitCooldown ?? 0) - dt);
    }
    if (c.waterDrips && c.waterDrips.length > 0) {
      for (let i = c.waterDrips.length - 1; i >= 0; i--) {
        const d = c.waterDrips[i];
        d.life += dt;
        d.vy += 260 * dt;
        d.y += d.vy * dt;
        if (d.life >= d.maxLife) {
          c.waterDrips.splice(i, 1);
        }
      }
    }
  }

  // 2. Complete ongoing Paint Tool reach-and-grab animation
  if (!activeStickman.hasPaintTool && activeStickman.paintToolPickupReach?.active) {
    const reach = activeStickman.paintToolPickupReach;
    const targetTool = tools.find((t) => t.id === reach.toolId);
    const canFinish =
      Boolean(targetTool) &&
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.hasLetter &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      !activeStickman.eliminated &&
      !activeStickman.trappedInBin &&
      ((reach.source === 'dock' && targetTool!.status === 'docked' && paintOpen) ||
        (reach.source === 'world' && targetTool!.status === 'thrown'));

    if (!canFinish || !targetTool) {
      activeStickman.paintToolPickupReach = null;
    } else {
      reach.targetX =
        reach.source === 'dock' && targetTool.dockRect.width > 4
          ? targetTool.dockRect.x + targetTool.dockRect.width * 0.5
          : targetTool.x;
      reach.targetY =
        reach.source === 'dock' && targetTool.dockRect.height > 4
          ? targetTool.dockRect.y + targetTool.dockRect.height * 0.5
          : targetTool.y;
      if (!reach.picked && reach.elapsed >= reach.duration * 0.48) {
        reach.picked = true;
        activeStickman.hasPaintTool = true;
        activeStickman.carriedPaintToolId = targetTool.id;
        activeStickman.paintToolThrowAiming = false;
        activeStickman.paintToolUseTimer = 0;
        activeStickman.paintToolSprayCooldown = 0;
        targetTool.status = 'carried';
        targetTool.carrierId = activeStickman.id;
        targetTool.lastThrowerId = null;
        targetTool.justPickedThisPress = Boolean(ctrl.rawHeld);
        targetTool.throwArmed = false;
        targetTool.throwHoldTime = 0;
        targetTool.grounded = false;
        targetTool.vx = 0;
        targetTool.vy = 0;
        targetTool.angle = 0;
        targetTool.insideWindowId = activeStickman.insideWindowId;
        events.pickedUpTool = true;
        events.impactX = reach.targetX;
        events.impactY = reach.targetY;
      }
    }
  }

  // 3. Find prioritized grabbable tool (world loose tools first, then docked Paint tools;
  // Eyedropper & Eraser always take priority over nearby other tools)
  world.hoveredPaintToolId = null;
  const freeToGrab = isStickmanFreeToGrabPaintTool(activeStickman, world);

  if (freeToGrab) {
    let bestWorldTool: PaintToolEntity | null = null;
    let bestWorldScore = Infinity;
    for (const tool of tools) {
      if (tool.status !== 'thrown' || tool.flightTime < 0.14) continue;
      if (
        tool.insideWindowId &&
        activeStickman.insideWindowId !== tool.insideWindowId &&
        isEntityOccludedByOtherWindow(world, tool.insideWindowId, tool.x, tool.y)
      ) {
        continue;
      }
      const d = minStickmanDistToPoint(activeStickman, tool.x, tool.y);
      if (d <= 64) {
        const score = d - (isPriorityGrabbablePaintTool(tool.id) ? 20 : 0);
        if (score < bestWorldScore) {
          bestWorldScore = score;
          bestWorldTool = tool;
        }
      }
    }

    let bestDockTool: PaintToolEntity | null = null;
    let bestDockScore = Infinity;
    if (paintOpen && isPaintDockUnoccluded) {
      for (const tool of tools) {
        if (tool.status !== 'docked' || tool.dockRect.width < 4) continue;
        const cx = tool.dockRect.x + tool.dockRect.width * 0.5;
        const cy = tool.dockRect.y + tool.dockRect.height * 0.5;
        if (isEntityOccludedByOtherWindow(world, 'paint', cx, cy)) continue;
        const d = minStickmanDistToRect(activeStickman, tool.dockRect);
        if (d <= 56) {
          const score = d - (isPriorityGrabbablePaintTool(tool.id) ? 22 : 0);
          if (score < bestDockScore) {
            bestDockScore = score;
            bestDockTool = tool;
          }
        }
      }
    }

    const previewTool = bestWorldTool ?? bestDockTool;
    if (previewTool) {
      world.hoveredPaintToolId = previewTool.id;
    }

    if (ctrl.pressed && previewTool) {
      const source = bestWorldTool ? 'world' : 'dock';
      const tx =
        source === 'dock' && previewTool.dockRect.width > 4
          ? previewTool.dockRect.x + previewTool.dockRect.width * 0.5
          : previewTool.x;
      const ty =
        source === 'dock' && previewTool.dockRect.height > 4
          ? previewTool.dockRect.y + previewTool.dockRect.height * 0.5
          : previewTool.y;
      const reachDir: 1 | -1 =
        Math.abs(tx - activeStickman.points.pelvis.x) > 3
          ? tx >= activeStickman.points.pelvis.x
            ? 1
            : -1
          : activeStickman.facing;
      activeStickman.facing = reachDir;
      activeStickman.paintToolPickupReach = {
        active: true,
        source,
        toolId: previewTool.id,
        side: reachDir === 1 ? 'right' : 'left',
        targetX: tx,
        targetY: ty,
        elapsed: 0,
        duration: source === 'world' ? 0.18 : 0.22,
        picked: false,
      };
    }
  }

  // 4. Step carried Paint Tools (wielding, Attack usage: Eyedropper water spray / Eraser wipe, PickThrow aim & throw)
  for (const tool of tools) {
    if (tool.status !== 'carried') continue;
    const carrier = actors.find((a) => a.id === tool.carrierId);
    if (
      !carrier ||
      carrier.eliminated ||
      carrier.trappedInBin ||
      !carrier.hasPaintTool ||
      carrier.carriedPaintToolId !== tool.id
    ) {
      if (carrier && carrier.carriedPaintToolId === tool.id) {
        carrier.hasPaintTool = false;
        carrier.carriedPaintToolId = null;
        carrier.paintToolThrowAiming = false;
      }
      tool.status = 'thrown';
      tool.carrierId = null;
      tool.grounded = false;
      tool.flightTime = 0;
      tool.vx = (carrier?.facing ?? 1) * 140;
      tool.vy = -110;
      tool.justPickedThisPress = false;
      tool.throwArmed = false;
      tool.throwHoldTime = 0;
      continue;
    }

    const vf = carrier.turnVisualFacing ?? carrier.facing;
    const hand = carrier.facing === 1 ? carrier.points.rHand : carrier.points.lHand;
    tool.x = hand.x;
    tool.y = hand.y;
    tool.insideWindowId = carrier.insideWindowId;
    tool.angle = vf >= 0 ? -0.35 : Math.PI + 0.35;

    if ((carrier.paintToolSprayCooldown ?? 0) > 0) {
      carrier.paintToolSprayCooldown = Math.max(0, (carrier.paintToolSprayCooldown ?? 0) - dt);
    }

    const isActiveCarrier =
      carrier === activeStickman && carrier.hurtTimer <= 0 && !carrier.cursorGrabbed;

    // 4a. Active Tool Usage on Attack input (Eyedropper sprays finite water, Eraser wipes cursor strokes)
    if (isActiveCarrier && !carrier.paintToolThrowAiming) {
      if (tool.id === 'eyedropper') {
        const wantsSpray = ctrl.attackUsePressed || ctrl.attackUseHeld;
        const currentWater = tool.waterLevel ?? EYEDROPPER_MAX_WATER;
        if (wantsSpray && currentWater > 0.01 && (carrier.paintToolSprayCooldown ?? 0) <= 0) {
          tool.waterLevel = Math.max(0, currentWater - EYEDROPPER_WATER_COST_PER_SPRAY);
          carrier.paintToolSprayCooldown = 0.08;
          carrier.paintToolUseTimer = 0.16;
          const nozzleOffset = 5;
          const aimX = Math.abs(ctrl.aimX) > 0.12 ? ctrl.aimX : carrier.facing;
          const aimY = Math.abs(ctrl.aimY) > 0.12 ? ctrl.aimY : -0.1;
          const mag = Math.hypot(aimX, aimY) || 1;
          const nx = aimX / mag;
          const ny = aimY / mag;
          if (Math.abs(nx) > 0.2) {
            carrier.facing = nx >= 0 ? 1 : -1;
          }
          const nozzleX = hand.x + nx * nozzleOffset;
          const nozzleY = hand.y + ny * nozzleOffset;
          const droplets = world.paintWaterDroplets ?? (world.paintWaterDroplets = []);
          const originTrapId =
            findContainingTrapBoxId(world, carrier.points.pelvis.x, carrier.points.pelvis.y) ??
            findContainingTrapBoxId(world, carrier.points.chest.x, carrier.points.chest.y);
          const originTrapBox =
            originTrapId != null
              ? world.paintTrapBoxes?.find((b) => b.id === originTrapId && b.active)
              : undefined;
          const spawnX = originTrapBox
            ? clamp(nozzleX, originTrapBox.rect.x + 2, originTrapBox.rect.x + originTrapBox.rect.width - 2)
            : nozzleX;
          const spawnY = originTrapBox
            ? clamp(nozzleY, originTrapBox.rect.y + 2, originTrapBox.rect.y + originTrapBox.rect.height - 2)
            : nozzleY;
          const safePrevX = originTrapBox
            ? clamp(carrier.points.chest.x, originTrapBox.rect.x + 3, originTrapBox.rect.x + originTrapBox.rect.width - 3)
            : hand.x;
          const safePrevY = originTrapBox
            ? clamp(carrier.points.chest.y, originTrapBox.rect.y + 3, originTrapBox.rect.y + originTrapBox.rect.height - 3)
            : hand.y;
          const fanOffsets = [-0.09, 0, 0.09];
          for (const spreadA of fanOffsets) {
            const baseA = Math.atan2(ny, nx) + spreadA;
            const speed = 470 + Math.random() * 65;
            droplets.push({
              id: nextWaterDropletId++,
              x: spawnX,
              y: spawnY,
              prevX: safePrevX,
              prevY: safePrevY,
              vx: Math.cos(baseA) * speed,
              vy: Math.sin(baseA) * speed,
              radius: 3.1,
              life: 0,
              maxLife: 0.72,
              color: '#38BDF8',
              ownerId: carrier.id,
              originInsideTrapBoxId: originTrapId,
              insideWindowId: carrier.insideWindowId,
            });
          }
          if (droplets.length > 64) {
            droplets.splice(0, droplets.length - 64);
          }
          events.sprayedWater = true;
          events.impactX = nozzleX;
          events.impactY = nozzleY;
          events.hitParticles.push({
            x: nozzleX,
            y: nozzleY,
            color: '#7DD3FC',
            count: 3,
            speed: 90,
            kind: 'spark',
          });
        }
      } else if (tool.id === 'eraser') {
        const wantsErase =
          ctrl.attackUsePressed || (ctrl.attackUseHeld && (carrier.paintToolUseTimer ?? 0) <= 0.03);
        if (wantsErase) {
          carrier.paintToolUseTimer = 0.2;
        }
        if ((carrier.paintToolUseTimer ?? 0) > 0.04) {
          const hasVertAim = Math.abs(ctrl.aimY) > 0.2;
          const insideBoxId =
            findContainingTrapBoxId(world, carrier.points.pelvis.x, carrier.points.pelvis.y) ??
            findContainingTrapBoxId(world, carrier.points.chest.x, carrier.points.chest.y);
          const sweepStartX = insideBoxId != null ? carrier.points.chest.x : hand.x - carrier.facing * 4;
          const sweepStartY =
            insideBoxId != null
              ? carrier.points.chest.y + (hasVertAim ? ctrl.aimY * 6 : 0)
              : hand.y + (hasVertAim ? ctrl.aimY * 6 : 0);
          const sweepEndX =
            insideBoxId != null
              ? hand.x + carrier.facing * 28
              : hand.x + carrier.facing * 24;
          const sweepEndY =
            insideBoxId != null
              ? hand.y + (hasVertAim ? ctrl.aimY * 26 : 2)
              : hand.y + (hasVertAim ? ctrl.aimY * 18 : 2);
          applyEraserSweepToCreatures(
            sweepStartX,
            sweepStartY,
            sweepEndX,
            sweepEndY,
            world,
            cursor,
            creatures,
            events
          );
          applyEraserSweepToTrapBoxes(
            sweepStartX,
            sweepStartY,
            sweepEndX,
            sweepEndY,
            world,
            events,
            carrier.id,
            { x: carrier.points.pelvis.x, y: carrier.points.pelvis.y }
          );
          applyEraserSweepToPaintCanvas(
            sweepStartX,
            sweepStartY,
            sweepEndX,
            sweepEndY,
            world,
            events
          );
        }
      } else if (ctrl.attackUsePressed && (carrier.paintToolUseTimer ?? 0) <= 0.02) {
        carrier.paintToolUseTimer = 0.22;
        events.usedOtherTool = true;
        const reachX = hand.x + carrier.facing * 20;
        const reachY = hand.y;
        events.impactX = reachX;
        events.impactY = reachY;
        for (const c of creatures) {
          if (c.status !== 'active' || c.hitFlash > 0.35) continue;
          const core = getCreatureCorePoint(c);
          if (Math.hypot(core.x - reachX, core.y - reachY) < 38) {
            c.hp = Math.max(0, c.hp - 10);
            c.hitFlash = 0.75;
            const pushDir = core.x >= carrier.points.pelvis.x ? 1 : -1;
            for (const pt of c.points) {
              pt.prevX = pt.x - pushDir * 240 * (1 / 60);
            }
          }
        }
      }
    }

    // 4b. Pick/Throw aim & throw release (kept on pickThrow so Attack triggers tool abilities cleanly)
    if (tool.justPickedThisPress) {
      if (!ctrl.rawHeld) {
        tool.justPickedThisPress = false;
      }
      continue;
    }

    if (isActiveCarrier) {
      if (ctrl.pressed && !tool.throwArmed) {
        tool.throwArmed = true;
        tool.throwHoldTime = 0;
      }
      if (tool.throwArmed && ctrl.rawHeld) {
        tool.throwHoldTime += dt;
        if (tool.throwHoldTime >= 0.16) {
          carrier.paintToolThrowAiming = true;
          const aimMag = Math.hypot(ctrl.aimX, ctrl.aimY);
          if (aimMag > 0.1) {
            carrier.paintToolThrowAimX = ctrl.aimX / aimMag;
            carrier.paintToolThrowAimY = ctrl.aimY / aimMag;
            if (Math.abs(carrier.paintToolThrowAimX) > 0.15 && carrier.wallClingSide === 0) {
              carrier.facing = carrier.paintToolThrowAimX > 0 ? 1 : -1;
            }
          } else {
            carrier.paintToolThrowAimX = carrier.facing;
            carrier.paintToolThrowAimY = -0.18;
          }
        }
      } else if (tool.throwArmed && !ctrl.rawHeld) {
        const aimed = tool.throwHoldTime >= 0.16;
        let dirX: number = carrier.facing * 0.92;
        let dirY = -0.36;
        if (aimed) {
          const ax = carrier.paintToolThrowAimX ?? carrier.facing;
          const ay = carrier.paintToolThrowAimY ?? -0.18;
          const mag = Math.hypot(ax, ay) || 1;
          dirX = ax / mag;
          dirY = ay / mag;
        } else {
          const mag = Math.hypot(dirX, dirY) || 1;
          dirX /= mag;
          dirY /= mag;
        }
        const speed = aimed ? 640 : 540;
        const spawnHand = carrier.facing === 1 ? carrier.points.rHand : carrier.points.lHand;
        tool.x = spawnHand.x + dirX * 10;
        tool.y = spawnHand.y + dirY * 10;
        tool.vx = dirX * speed;
        tool.vy = dirY * speed;
        tool.angle = Math.atan2(tool.vy, tool.vx);
        tool.grounded = false;
        tool.flightTime = 0;
        tool.insideWindowId = carrier.insideWindowId;
        tool.status = 'thrown';
        tool.lastThrowerId = carrier.id;
        tool.carrierId = null;
        tool.throwArmed = false;
        tool.throwHoldTime = 0;
        carrier.hasPaintTool = false;
        carrier.carriedPaintToolId = null;
        carrier.paintToolThrowAiming = false;
        carrier.paintToolThrowAnimTimer = 0.22;
        clampPaintToolToViewport(tool, world.width, world.height, world.taskbarHeight);
        events.threwTool = true;
        events.impactX = tool.x;
        events.impactY = tool.y;
      }
    } else {
      carrier.paintToolThrowAiming = false;
      tool.throwArmed = false;
      tool.throwHoldTime = 0;
    }
  }

  // 5. Step thrown Paint Tools in the world (gravity, surface landings, viewport bounds, impacts)
  const floorY = world.height - world.taskbarHeight;
  const openSurfaces = getOpenWindowSurfaces(world);
  const proxyCEvents: CursorAndCreaturesEvents = {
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
    impactX: 0,
    impactY: 0,
  };

  for (const tool of tools) {
    if (tool.status !== 'thrown') continue;
    tool.flightTime += dt;
    const prevY = tool.y;

    if (!tool.grounded) {
      tool.vy += 1080 * dt;
      tool.x += tool.vx * dt;
      tool.y += tool.vy * dt;
      tool.angle += (tool.vx >= 0 ? 1 : -1) * 12 * dt;

      // Impact with Recycle Bin / Downloaded File when thrown fast
      if (Math.hypot(tool.vx, tool.vy) > 170) {
        if (world.recycleBin.trappedCharacterId && pointInRect(tool.x, tool.y, world.recycleBin.rect, 10)) {
          const thrower = actors.find((a) => a.id === tool.lastThrowerId) ?? activeStickman;
          if (hitRecycleBin(world, actors, cursor, 1, tool.x, tool.y, dt, proxyCEvents, thrower)) {
            tool.vx = -tool.vx * 0.4;
            tool.vy = -190;
          }
        } else if (world.downloadedFile.active && pointInRect(tool.x, tool.y, world.downloadedFile.rect, 10)) {
          if (hitDownloadedFile(world, cursor, tool.x, tool.y, proxyCEvents)) {
            tool.vx = -tool.vx * 0.4;
            tool.vy = -190;
          }
        }
      }

      // Thrown Eraser / Eyedropper / Tool hitting Drawn Creatures mid-flight
      if (Math.hypot(tool.vx, tool.vy) > 180) {
        const throwOriginTrapId = findContainingTrapBoxId(world, tool.x - tool.vx * dt, tool.y - tool.vy * dt);
        if (tool.id === 'eraser') {
          applyEraserSweepToCreatures(
            tool.x - tool.vx * dt,
            tool.y - tool.vy * dt,
            tool.x,
            tool.y,
            world,
            cursor,
            creatures,
            events
          );
          applyEraserSweepToTrapBoxes(
            tool.x - tool.vx * dt,
            tool.y - tool.vy * dt,
            tool.x,
            tool.y,
            world,
            events,
            tool.lastThrowerId ?? activeStickman.id,
            { x: tool.x - tool.vx * dt, y: tool.y - tool.vy * dt }
          );
        } else if (tool.id === 'eyedropper' && (tool.waterLevel ?? EYEDROPPER_MAX_WATER) > 0.01) {
          let hitSplash = false;
          for (let ci = creatures.length - 1; ci >= 0; ci--) {
            const c = creatures[ci];
            const core = getCreatureCorePoint(c);
            if (Math.hypot(tool.x - core.x, tool.y - core.y) < 32) {
              const fakeDrop: WaterSprayDroplet = {
                id: -1,
                x: tool.x,
                y: tool.y,
                vx: tool.vx,
                vy: tool.vy,
                radius: 5,
                life: 0,
                maxLife: 0.2,
                color: '#38BDF8',
                ownerId: tool.lastThrowerId ?? activeStickman.id,
                originInsideTrapBoxId: throwOriginTrapId,
                insideWindowId: tool.insideWindowId,
              };
              if (applyWaterDropletImpact(fakeDrop, world, cursor, creatures, events, actors)) {
                tool.waterLevel = Math.max(0, (tool.waterLevel ?? EYEDROPPER_MAX_WATER) - 4);
              }
              tool.vx = -tool.vx * 0.35;
              tool.vy = -170;
              hitSplash = true;
              break;
            }
          }
          if (!hitSplash && world.paintTrapBoxes && world.paintTrapBoxes.length > 0) {
            const fakeDrop: WaterSprayDroplet = {
              id: -1,
              x: tool.x,
              y: tool.y,
              prevX: tool.x - tool.vx * dt,
              prevY: tool.y - tool.vy * dt,
              vx: tool.vx,
              vy: tool.vy,
              radius: 5,
              life: 0,
              maxLife: 0.2,
              color: '#38BDF8',
              ownerId: tool.lastThrowerId ?? activeStickman.id,
              originInsideTrapBoxId: throwOriginTrapId,
              insideWindowId: tool.insideWindowId,
            };
            if (applyWaterDropletImpact(fakeDrop, world, cursor, creatures, events, actors)) {
              tool.waterLevel = Math.max(0, (tool.waterLevel ?? EYEDROPPER_MAX_WATER) - 4);
              tool.vx = -tool.vx * 0.35;
              tool.vy = -170;
            }
          }
        }
      }

      // Surface landings (open unoccluded window tops & inner floors)
      let landed = false;
      if (tool.vy >= 0) {
        for (const surf of openSurfaces) {
          if (surf.kind !== 'top' && surf.kind !== 'inner') continue;
          const minSurfX = surf.rect.x + (surf.kind === 'inner' ? INNER_FLOOR_INSET : 4);
          const maxSurfX = surf.rect.x + surf.rect.width - (surf.kind === 'inner' ? INNER_FLOOR_INSET : 4);
          if (tool.x < minSurfX || tool.x > maxSurfX) continue;
          if (isPointOccludedByFrontWindow(world, surf.appId, tool.x, surf.surfaceY)) continue;
          if (prevY + 7 <= surf.surfaceY + 12 && tool.y + 7 >= surf.surfaceY) {
            tool.y = surf.surfaceY - 7;
            tool.vy = 0;
            tool.vx *= 0.25;
            tool.grounded = true;
            tool.angle = 0.08;
            tool.insideWindowId = surf.kind === 'inner' ? surf.appId : null;
            landed = true;
            break;
          }
        }
      }

      if (!landed && tool.y >= floorY - 7) {
        tool.y = floorY - 7;
        tool.vy = 0;
        tool.vx *= 0.25;
        tool.grounded = true;
        tool.angle = 0.08;
        tool.insideWindowId = resolveInsideWindowId(world, tool.x, tool.y + 6, tool.y - 6, null, null, 0, null, null);
      }

      clampPaintToolToViewport(tool, world.width, world.height, world.taskbarHeight);
    } else {
      tool.vx *= Math.pow(0.001, dt);
      tool.x += tool.vx * dt;
      // Keep resting on desktop or follow surface check
      let onSurf = false;
      for (const surf of openSurfaces) {
        if (surf.kind !== 'top' && surf.kind !== 'inner') continue;
        const minSurfX = surf.rect.x + (surf.kind === 'inner' ? INNER_FLOOR_INSET : 4);
        const maxSurfX = surf.rect.x + surf.rect.width - (surf.kind === 'inner' ? INNER_FLOOR_INSET : 4);
        if (tool.x < minSurfX || tool.x > maxSurfX) continue;
        if (Math.abs(tool.y + 7 - surf.surfaceY) <= 10) {
          tool.y = surf.surfaceY - 7;
          onSurf = true;
          break;
        }
      }
      if (!onSurf && tool.y < floorY - 8) {
        tool.grounded = false;
      } else if (!onSurf) {
        tool.y = floorY - 7;
      }
      clampPaintToolToViewport(tool, world.width, world.height, world.taskbarHeight);
    }
  }

  // 6. Step Eyedropper Water Spray Droplets
  const droplets = world.paintWaterDroplets;
  if (droplets && droplets.length > 0) {
    for (let i = droplets.length - 1; i >= 0; i--) {
      const d = droplets[i];
      if (d.life > 0 || d.prevX === undefined || d.prevY === undefined) {
        d.prevX = d.x;
        d.prevY = d.y;
      }
      d.life += dt;
      d.vy += 460 * dt;
      d.vx *= Math.pow(0.45, dt);
      d.x += d.vx * dt;
      d.y += d.vy * dt;

      if (applyWaterDropletImpact(d, world, cursor, creatures, events, actors)) {
        droplets.splice(i, 1);
        continue;
      }

      const outOfBounds =
        d.life >= d.maxLife ||
        d.x < 4 ||
        d.x > world.width - 4 ||
        d.y < 4 ||
        d.y >= floorY;
      if (outOfBounds) {
        if (d.y >= floorY) {
          events.hitParticles.push({
            x: clamp(d.x, 8, world.width - 8),
            y: floorY - 2,
            color: '#7DD3FC',
            count: 2,
            speed: 75,
            kind: 'spark',
          });
        }
        droplets.splice(i, 1);
      }
    }
  }

  return events;
}
