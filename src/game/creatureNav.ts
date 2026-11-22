import { isRectPointOccludedInSolids, SolidBarrierRect } from './desktopState';
import { AppId, DrawnCreatureState } from './types';
import { INNER_FLOOR_INSET, isInnerFloorUsable, WindowSurfaceKind } from './windowLayers';

export const CREATURE_MIN_SEPARATION = 42;
export const CREATURE_MAX_CLIMB_RISE = 235;

export interface NavSurface {
  id: string;
  appId: AppId | null;
  kind?: WindowSurfaceKind;
  y: number;
  minX: number;
  maxX: number;
  rect: SolidBarrierRect | null;
}

export interface CreatureNavDecision {
  targetX: number;
  airTargetX: number | null;
  shouldJump: boolean;
  shouldDropThrough?: boolean;
  hasViableRoute: boolean;
  targetSurfaceY: number;
  movingAwayFromDirectX: boolean;
}

interface NavEdge {
  toIndex: number;
  type: 'jump' | 'drop' | 'dropThrough';
  takeoffX: number;
  landX: number;
  cost: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function buildCreatureNavSurfaces(
  solidRects: SolidBarrierRect[],
  worldWidth: number,
  floorY: number
): NavSurface[] {
  const surfaces: NavSurface[] = [
    {
      id: 'floor',
      appId: null,
      y: floorY,
      minX: 24,
      maxX: Math.max(24, worldWidth - 24),
      rect: null,
    },
  ];

  for (const rect of solidRects) {
    if (!rect.appId || rect.width <= 40 || rect.height <= 40) continue;
    const minX = rect.x + 8;
    const maxX = Math.max(minX + 4, rect.x + rect.width - 8);
    surfaces.push({
      id: `${rect.appId}:top`,
      appId: rect.appId,
      kind: 'top',
      y: rect.y,
      minX,
      maxX,
      rect,
    });
    const innerY = rect.y + rect.height - INNER_FLOOR_INSET;
    if (isInnerFloorUsable(innerY, floorY)) {
      surfaces.push({
        id: `${rect.appId}:inner`,
        appId: rect.appId,
        kind: 'inner',
        y: innerY,
        minX,
        maxX,
        rect,
      });
    }
  }

  return surfaces;
}

function isTakeoffClearOfCeilings(
  takeoffX: number,
  fromY: number,
  toY: number,
  solidRects: SolidBarrierRect[],
  excludeFromAppId: AppId | null,
  excludeToAppId: AppId | null = null
): boolean {
  const jumpTopY = Math.min(toY, fromY - 120);
  for (const rect of solidRects) {
    if (!rect.appId) continue;
    if (excludeFromAppId && rect.appId === excludeFromAppId) continue;
    if (excludeToAppId && rect.appId === excludeToAppId) continue;
    // If takeoffX lies underneath or inside rect's horizontal footprint and rect spans between jumpTopY and fromY
    if (takeoffX >= rect.x - 10 && takeoffX <= rect.x + rect.width + 10) {
      const rectBottom = rect.y + rect.height;
      if (rectBottom <= fromY - 6 && rectBottom >= jumpTopY + 12) {
        return false;
      }
    }
  }
  return true;
}

function findSupportingSurfaceIndex(
  x: number,
  feetY: number,
  surfaces: NavSurface[],
  solidRects: SolidBarrierRect[]
): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i];
    if (x < s.minX - 18 || x > s.maxX + 18) continue;
    if (s.rect && isRectPointOccludedInSolids(solidRects, s.rect, x, s.y)) continue;
    const dy = Math.abs(feetY - s.y);
    if (dy <= 16 && dy < bestDist) {
      bestDist = dy;
      bestIdx = i;
    }
  }
  if (bestDist < Infinity) return bestIdx;

  // Fallback: nearest surface directly below (or floor)
  let belowIdx = 0;
  let belowY = Infinity;
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i];
    if (x < s.minX - 18 || x > s.maxX + 18) continue;
    if (s.rect && isRectPointOccludedInSolids(solidRects, s.rect, x, s.y)) continue;
    if (s.y >= feetY - 8 && s.y < belowY) {
      belowY = s.y;
      belowIdx = i;
    }
  }
  return belowIdx;
}

function isFloorPathClear(
  x1: number,
  x2: number,
  solidRects: SolidBarrierRect[],
  floorY: number
): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  for (const rect of solidRects) {
    if (!rect.appId) continue;
    // Only windows extending low enough to block a walking creature (~76px tall) obstruct the floor path
    if (rect.y + rect.height <= floorY - 76) continue;
    if (rect.x + rect.width < minX + 12 || rect.x > maxX - 12) continue;
    // If creature starts on one side and takeoff is on the other side, this window blocks walking straight through
    if ((x1 < rect.x && x2 > rect.x + rect.width) || (x1 > rect.x + rect.width && x2 < rect.x)) {
      return false;
    }
  }
  return true;
}

export function planCreatureRoute(
  creatureX: number,
  creatureFeetY: number,
  targetX: number,
  targetFeetY: number,
  surfaces: NavSurface[],
  solidRects: SolidBarrierRect[],
  worldWidth: number
): CreatureNavDecision {
  const startIdx = findSupportingSurfaceIndex(creatureX, creatureFeetY, surfaces, solidRects);
  const goalIdx = findSupportingSurfaceIndex(targetX, targetFeetY, surfaces, solidRects);
  const startSurf = surfaces[startIdx];
  const goalSurf = surfaces[goalIdx];
  const floorY = surfaces[0]?.y ?? creatureFeetY;

  // Already on the exact same surface as the player -> direct pursuit
  if (startIdx === goalIdx) {
    const clampedTargetX = clamp(targetX, startSurf.minX, startSurf.maxX);
    return {
      targetX: clampedTargetX,
      airTargetX: null,
      shouldJump: false,
      shouldDropThrough: false,
      hasViableRoute: true,
      targetSurfaceY: startSurf.y,
      movingAwayFromDirectX: false,
    };
  }

  // Build adjacency graph across surfaces (floor, window tops, and window inner floors)
  const adj: NavEdge[][] = surfaces.map(() => []);
  for (let i = 0; i < surfaces.length; i++) {
    const a = surfaces[i];
    for (let j = 0; j < surfaces.length; j++) {
      if (i === j) continue;
      const b = surfaces[j];

      if (b.y < a.y - 12 && b.rect) {
        // Climb/jump up from A -> B (never jump directly from a window's inner floor through its own roof)
        if (a.appId && a.appId === b.appId && a.kind === 'inner' && b.kind === 'top') continue;
        const rise = a.y - b.y;
        if (rise > CREATURE_MAX_CLIMB_RISE) continue;

        const isInnerTarget = b.kind === 'inner';
        const takeoffOffset = isInnerTarget ? 26 : 36;
        const excludeTo = isInnerTarget ? b.appId : null;
        const extraInnerCost = isInnerTarget ? 110 : 0;
        const minGap = isInnerTarget ? 4 : 14;

        // Left-side takeoff outside B's overhang
        const idealLeftTakeoff = b.rect.x - takeoffOffset;
        const leftTakeoff = clamp(idealLeftTakeoff, a.minX, a.maxX);
        const leftGap = b.rect.x - leftTakeoff;
        const leftLandX = clamp(b.rect.x + 22, b.minX, b.maxX);
        const leftFloorOk =
          a.appId !== null ||
          i !== startIdx ||
          isInnerTarget ||
          isFloorPathClear(creatureX, leftTakeoff, solidRects, floorY);
        if (
          leftFloorOk &&
          leftTakeoff >= 20 &&
          leftTakeoff <= worldWidth - 20 &&
          leftGap >= minGap &&
          leftGap <= 135 &&
          !isRectPointOccludedInSolids(solidRects, b.rect, leftLandX, b.y) &&
          isTakeoffClearOfCeilings(leftTakeoff, a.y, b.y, solidRects, a.appId, excludeTo)
        ) {
          adj[i].push({
            toIndex: j,
            type: 'jump',
            takeoffX: leftTakeoff,
            landX: leftLandX,
            cost: 80 + rise * 0.6 + leftGap * 0.5 + extraInnerCost,
          });
        }

        // Right-side takeoff outside B's overhang
        const idealRightTakeoff = b.rect.x + b.rect.width + takeoffOffset;
        const rightTakeoff = clamp(idealRightTakeoff, a.minX, a.maxX);
        const rightGap = rightTakeoff - (b.rect.x + b.rect.width);
        const rightLandX = clamp(b.rect.x + b.rect.width - 22, b.minX, b.maxX);
        const rightFloorOk =
          a.appId !== null ||
          i !== startIdx ||
          isInnerTarget ||
          isFloorPathClear(creatureX, rightTakeoff, solidRects, floorY);
        if (
          rightFloorOk &&
          rightTakeoff >= 20 &&
          rightTakeoff <= worldWidth - 20 &&
          rightGap >= minGap &&
          rightGap <= 135 &&
          !isRectPointOccludedInSolids(solidRects, b.rect, rightLandX, b.y) &&
          isTakeoffClearOfCeilings(rightTakeoff, a.y, b.y, solidRects, a.appId, excludeTo)
        ) {
          adj[i].push({
            toIndex: j,
            type: 'jump',
            takeoffX: rightTakeoff,
            landX: rightLandX,
            cost: 80 + rise * 0.6 + rightGap * 0.5 + extraInnerCost,
          });
        }
      } else if (b.y > a.y + 12 && a.rect) {
        // 1. Drop straight down through one-way window floor/top onto overlapping lower surface B
        const overlapMin = Math.max(a.minX, b.minX);
        const overlapMax = Math.min(a.maxX, b.maxX);
        const targetUnderOverlap =
          targetX >= overlapMin - 24 && targetX <= overlapMax + 24;
        const canDropThrough =
          (a.kind === 'inner' && (targetUnderOverlap || goalIdx === j)) ||
          (a.kind === 'top' &&
            ((b.appId === a.appId && b.kind === 'inner') || targetUnderOverlap));
        if (overlapMax >= overlapMin + 8 && canDropThrough) {
          const preferredDropX = clamp(targetX, overlapMin, overlapMax);
          const landingVisible =
            !b.rect || !isRectPointOccludedInSolids(solidRects, b.rect, preferredDropX, b.y);
          if (landingVisible) {
            adj[i].push({
              toIndex: j,
              type: 'dropThrough',
              takeoffX: preferredDropX,
              landX: preferredDropX,
              cost: 28 + (b.y - a.y) * 0.18,
            });
          }
        }

        // 2. Walk off left or right edge of A onto lower surface B
        const dropLeftX = a.rect.x - 16;
        if (dropLeftX >= b.minX - 6 && dropLeftX <= b.maxX + 6 && dropLeftX >= 20) {
          const landLeftX = clamp(dropLeftX, b.minX, b.maxX);
          if (!b.rect || !isRectPointOccludedInSolids(solidRects, b.rect, landLeftX, b.y)) {
            adj[i].push({
              toIndex: j,
              type: 'drop',
              takeoffX: dropLeftX,
              landX: landLeftX,
              cost: 50 + (b.y - a.y) * 0.25,
            });
          }
        }
        const dropRightX = a.rect.x + a.rect.width + 16;
        if (dropRightX >= b.minX - 6 && dropRightX <= b.maxX + 6 && dropRightX <= worldWidth - 20) {
          const landRightX = clamp(dropRightX, b.minX, b.maxX);
          if (!b.rect || !isRectPointOccludedInSolids(solidRects, b.rect, landRightX, b.y)) {
            adj[i].push({
              toIndex: j,
              type: 'drop',
              takeoffX: dropRightX,
              landX: landRightX,
              cost: 50 + (b.y - a.y) * 0.25,
            });
          }
        }
      }
    }
  }

  // Dijkstra from startIdx, tracking exact first step + arrival X on each surface
  const n = surfaces.length;
  const dist = new Array<number>(n).fill(Infinity);
  const arriveX = new Array<number>(n).fill(creatureX);
  const firstEdge = new Array<NavEdge | null>(n).fill(null);
  const visited = new Array<boolean>(n).fill(false);
  dist[startIdx] = 0;

  for (let iter = 0; iter < n; iter++) {
    let u = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < bestD) {
        bestD = dist[i];
        u = i;
      }
    }
    if (u === -1) break;
    visited[u] = true;

    for (const edge of adj[u]) {
      const walkCost = Math.abs(edge.takeoffX - arriveX[u]);
      const goalFinishCost =
        edge.toIndex === goalIdx ? Math.abs(targetX - edge.landX) * 0.85 : 0;
      const cand = dist[u] + walkCost + edge.cost + goalFinishCost;
      if (cand < dist[edge.toIndex]) {
        dist[edge.toIndex] = cand;
        arriveX[edge.toIndex] = edge.landX;
        firstEdge[edge.toIndex] = firstEdge[u] ?? edge;
      }
    }
  }

  const chosenEdge = firstEdge[goalIdx];
  if (chosenEdge) {
    const directSign = Math.sign(targetX - creatureX);
    const navSign = Math.sign(chosenEdge.takeoffX - creatureX);
    const atTakeoff = Math.abs(creatureX - chosenEdge.takeoffX) <= 28;
    return {
      targetX: chosenEdge.takeoffX,
      airTargetX: chosenEdge.landX,
      shouldJump: chosenEdge.type === 'jump' && atTakeoff,
      shouldDropThrough:
        chosenEdge.type === 'dropThrough' && Math.abs(creatureX - chosenEdge.takeoffX) <= 32,
      hasViableRoute: true,
      targetSurfaceY: surfaces[chosenEdge.toIndex].y,
      movingAwayFromDirectX: directSign !== 0 && navSign !== 0 && directSign !== navSign,
    };
  }

  // No viable full route (e.g. player is on an unreachable window >235px above every platform):
  // Pick the highest reachable surface near the player so the enemy takes best vantage instead of jumping uselessly beneath a ceiling.
  let bestVantageIdx = -1;
  let bestVantageScore = Infinity;
  for (let i = 0; i < n; i++) {
    if (i === startIdx || dist[i] === Infinity) continue;
    const s = surfaces[i];
    if (s.y < startSurf.y) {
      const score = s.y - goalSurf.y + Math.abs(targetX - arriveX[i]) * 0.25;
      if (score < bestVantageScore) {
        bestVantageScore = score;
        bestVantageIdx = i;
      }
    }
  }
  if (bestVantageIdx >= 0 && firstEdge[bestVantageIdx]) {
    const edge = firstEdge[bestVantageIdx]!;
    const atTakeoff = Math.abs(creatureX - edge.takeoffX) <= 28;
    return {
      targetX: edge.takeoffX,
      airTargetX: edge.landX,
      shouldJump: edge.type === 'jump' && atTakeoff,
      shouldDropThrough:
        edge.type === 'dropThrough' && Math.abs(creatureX - edge.takeoffX) <= 32,
      hasViableRoute: false,
      targetSurfaceY: surfaces[edge.toIndex].y,
      movingAwayFromDirectX:
        Math.sign(targetX - creatureX) !== 0 &&
        Math.sign(edge.takeoffX - creatureX) !== Math.sign(targetX - creatureX),
    };
  }

  // On same-level floor with unreachable player directly above a ceiling: step outside overhang rather than bonking head
  let vantageX = clamp(targetX, startSurf.minX, startSurf.maxX);
  for (const rect of solidRects) {
    if (!rect.appId) continue;
    if (
      targetFeetY <= rect.y + 8 &&
      vantageX >= rect.x - 6 &&
      vantageX <= rect.x + rect.width + 6
    ) {
      const leftOut = clamp(rect.x - 36, startSurf.minX, startSurf.maxX);
      const rightOut = clamp(rect.x + rect.width + 36, startSurf.minX, startSurf.maxX);
      vantageX =
        Math.abs(creatureX - leftOut) <= Math.abs(creatureX - rightOut) ? leftOut : rightOut;
      break;
    }
  }

  return {
    targetX: vantageX,
    airTargetX: null,
    shouldJump: false,
    shouldDropThrough: false,
    hasViableRoute: false,
    targetSurfaceY: startSurf.y,
    movingAwayFromDirectX:
      Math.sign(targetX - creatureX) !== 0 &&
      Math.sign(vantageX - creatureX) !== Math.sign(targetX - creatureX),
  };
}

export interface CreatureSpreadOffset {
  flankTargetX: number;
  separationPushVx: number;
}

export function computeCreatureSpread(
  creature: DrawnCreatureState,
  allCreatures: DrawnCreatureState[],
  playerX: number,
  playerY: number,
  worldWidth: number
): CreatureSpreadOffset {
  const active = allCreatures.filter((c) => c.status === 'active');
  const selfCore = creature.points[0];
  if (active.length <= 1) {
    return { flankTargetX: playerX, separationPushVx: 0 };
  }

  // Assign deterministic flank slots around the player so enemies fan out on left/right instead of converging to 1 pixel
  const sortedByX = [...active].sort((a, b) => {
    const dx = a.points[0].x - b.points[0].x;
    if (Math.abs(dx) > 1.5) return dx;
    return a.id - b.id;
  });
  const slotIdx = sortedByX.findIndex((c) => c.id === creature.id);
  const count = sortedByX.length;

  let flankOffset = 0;
  if (count === 2) {
    flankOffset = slotIdx === 0 ? -34 : 34;
  } else {
    const centeredIdx = slotIdx - (count - 1) * 0.5;
    flankOffset = centeredIdx * 36;
  }

  // Only apply flank offset near the player's horizontal/vertical zone so distant routes still converge smoothly
  const nearPlayerVert = Math.abs(selfCore.y - playerY) < 95;
  const nearPlayerHoriz = Math.abs(selfCore.x - playerX) < 175;
  const flankTargetX = clamp(
    playerX + (nearPlayerVert && nearPlayerHoriz ? flankOffset : flankOffset * 0.45),
    26,
    worldWidth - 26
  );

  // Pairwise soft horizontal separation against any active neighbor in the same vertical band
  let separationPushVx = 0;
  for (const other of active) {
    if (other.id === creature.id) continue;
    const oCore = other.points[0];
    const dy = Math.abs(selfCore.y - oCore.y);
    if (dy > 58) continue;
    const dx = selfCore.x - oCore.x;
    const absDx = Math.abs(dx);
    if (absDx < CREATURE_MIN_SEPARATION) {
      const dir = Math.abs(dx) > 0.5 ? Math.sign(dx) : creature.id < other.id ? -1 : 1;
      const strength = (CREATURE_MIN_SEPARATION - absDx) / CREATURE_MIN_SEPARATION;
      separationPushVx += dir * (110 + 180 * strength);
    }
  }

  return { flankTargetX, separationPushVx };
}
