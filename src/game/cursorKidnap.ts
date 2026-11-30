import { pointInRect, TASKBAR_HEIGHT, WINDOW_TITLEBAR_HEIGHT } from './desktopState';
import { computePaintLayout } from './paintEngine';
import {
  CursorEnemyState,
  DesktopWorld,
  Rect,
  Stickman,
  StickmanId,
  TaskbarApp,
  TrapBoxHandle,
} from './types';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface CurvedLiftPlan {
  startX: number;
  startY: number;
  ctrl1X: number;
  ctrl1Y: number;
  ctrl2X: number;
  ctrl2Y: number;
  endX: number;
  endY: number;
  binDropX: number;
  binDropY: number;
}

/**
 * Returns the strict inner drawing bounds inside an open Paint Studio window.
 * Never returns coordinates outside Paint Studio's currentRect or above/below the playable viewport.
 */
export function getPaintDrawingWindowBounds(world: DesktopWorld): Rect | null {
  const paint = world.apps.find((a) => a.id === 'paint');
  if (!paint || paint.status !== 'open' || paint.animProgress <= 0.6) {
    return null;
  }
  const pr = paint.currentRect;
  if (pr.width < 60 || pr.height < 60) {
    return null;
  }
  computePaintLayout(pr, world.paint);
  const cr = world.paint.layout.canvasRect;
  const floorY = world.height - TASKBAR_HEIGHT;

  const winLeft = pr.x + 6;
  const winRight = pr.x + pr.width - 6;
  const winTop = pr.y + WINDOW_TITLEBAR_HEIGHT + 4;
  const winBottom = Math.min(floorY, pr.y + pr.height - 4);

  let left = winLeft;
  let right = winRight;
  let top = winTop;
  let bottom = winBottom;

  if (cr.width > 40 && cr.height > 40) {
    left = Math.max(winLeft, cr.x + 2);
    right = Math.min(winRight, cr.x + cr.width - 2);
    top = Math.max(winTop, cr.y + 2);
    // Keep bottom strictly inside Paint Studio window (allowing standing stickmen near lower canvas/palette edge)
    const canvasBottom = Math.max(top + 48, cr.y + cr.height);
    bottom = Math.min(winBottom, Math.max(canvasBottom, winBottom - 2));
  }

  if (right - left < 36 || bottom - top < 48) {
    return null;
  }

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

/**
 * Returns true if the stickman is currently positioned inside the open Paint Studio window bounds.
 */
export function isStickmanInsidePaintWindow(world: DesktopWorld, stickman: Stickman): boolean {
  const paint = world.apps.find((a) => a.id === 'paint');
  if (!paint || paint.status !== 'open' || paint.animProgress <= 0.6) {
    return false;
  }
  const pr = paint.currentRect;
  if (pr.width < 60 || pr.height < 60) {
    return false;
  }
  const pelvis = stickman.points.pelvis;
  const inHoriz = pelvis.x >= pr.x + 4 && pelvis.x <= pr.x + pr.width - 4;
  const inVert = pelvis.y >= pr.y + WINDOW_TITLEBAR_HEIGHT - 4 && pelvis.y <= pr.y + pr.height + 4;
  return inHoriz && inVert;
}

/**
 * Returns true if a stickman is trapped in any Paint trap (active or suspended snapshot).
 */
export function isStickmanTrappedInPaint(world: DesktopWorld, stickmanId: StickmanId): boolean {
  return (
    (world.paintTrapBoxes ?? []).some((b) => b.active && b.targetStickmanId === stickmanId) ||
    (world.savedPaintTraps ?? []).some((t) => t.targetStickmanId === stickmanId)
  );
}

/**
 * Prevents Cursor from grabbing, pulling, or throwing a trapped player into the Recycle Bin
 * whenever Paint Studio is minimized, minimizing, closed, or closing (or suspended in savedPaintTraps).
 */
export function isStickmanProtectedByHiddenPaintTrap(
  world: DesktopWorld,
  stickmanId: StickmanId
): boolean {
  if ((world.savedPaintTraps ?? []).some((t) => t.targetStickmanId === stickmanId)) {
    return true;
  }
  if ((world.paintTrapBoxes ?? []).some((b) => b.active && b.targetStickmanId === stickmanId)) {
    const paint = world.apps.find((a) => a.id === 'paint');
    if (!paint || paint.status !== 'open') {
      return true;
    }
  }
  return false;
}

/**
 * Requirement 5: Strictly forbid Cursor from grabbing, dragging, or throwing any player
 * who is trapped/enclosed inside a Paint trap box, Selection Box cage, Recycle Bin,
 * or hidden/minimized/closed window state. Only completely free players can be kidnapped.
 */
export function isStickmanFreeForKidnap(world: DesktopWorld, stickman: Stickman): boolean {
  if (stickman.eliminated || stickman.trappedInBin) {
    return false;
  }
  if (isStickmanTrappedInPaint(world, stickman.id)) {
    return false;
  }
  if (isStickmanProtectedByHiddenPaintTrap(world, stickman.id)) {
    return false;
  }
  const pelvis = stickman.points.pelvis;
  if (
    (world.paintTrapBoxes ?? []).some(
      (b) => b.active && pointInRect(pelvis.x, pelvis.y, b.rect, 2)
    )
  ) {
    return false;
  }
  if (
    (world.selectionCages ?? []).some(
      (c) =>
        c.active &&
        (c.targetStickmanId === stickman.id || pointInRect(pelvis.x, pelvis.y, c.rect, 4))
    )
  ) {
    return false;
  }
  if (stickman.insideWindowId != null) {
    const winApp = world.apps.find((a) => a.id === stickman.insideWindowId);
    if (!winApp || winApp.status !== 'open' || winApp.animProgress <= 0.6) {
      return false;
    }
  }
  return true;
}

/**
 * Requirement 6: Finds the topmost open/opening window currently covering or blocking
 * the Recycle Bin so the cursor can move/push it out of the way before right-clicking.
 */
export function findRecycleBinBlockerWindow(world: DesktopWorld): TaskbarApp | null {
  const binRect = world.recycleBin.rect;
  for (let i = world.windowOrder.length - 1; i >= 0; i--) {
    const appId = world.windowOrder[i];
    const app = world.apps.find((a) => a.id === appId);
    if (!app) continue;
    if ((app.status !== 'open' && app.status !== 'opening') || app.animProgress <= 0.35) {
      continue;
    }
    const r = app.currentRect;
    const overlaps =
      r.x < binRect.x + binRect.width + 6 &&
      r.x + r.width > binRect.x - 6 &&
      r.y < binRect.y + binRect.height + 6 &&
      r.y + r.height > binRect.y - 6;
    if (overlaps) {
      return app;
    }
  }
  return null;
}

export function getTrapBoxHandleCoords(
  rect: Rect,
  handle: TrapBoxHandle
): { x: number; y: number } {
  switch (handle) {
    case 'topLeft':
      return { x: rect.x, y: rect.y };
    case 'topRight':
      return { x: rect.x + rect.width, y: rect.y };
    case 'bottomLeft':
      return { x: rect.x, y: rect.y + rect.height };
    case 'bottomRight':
      return { x: rect.x + rect.width, y: rect.y + rect.height };
    case 'top':
      return { x: rect.x + rect.width * 0.5, y: rect.y };
    case 'right':
      return { x: rect.x + rect.width, y: rect.y + rect.height * 0.5 };
    case 'bottom':
      return { x: rect.x + rect.width * 0.5, y: rect.y + rect.height };
    case 'left':
      return { x: rect.x, y: rect.y + rect.height * 0.5 };
  }
}

export function getAllTrapBoxHandles(rect: Rect): Array<{ key: TrapBoxHandle; x: number; y: number }> {
  const keys: TrapBoxHandle[] = [
    'topLeft',
    'top',
    'topRight',
    'right',
    'bottomRight',
    'bottom',
    'bottomLeft',
    'left',
  ];
  return keys.map((key) => ({ key, ...getTrapBoxHandleCoords(rect, key) }));
}

export function computeTightenedTrapRect(
  startRect: Rect,
  handle: TrapBoxHandle,
  targetPelvisX?: number,
  paintBounds?: Rect | null
): Rect {
  const minW = 70;
  const minH = 84;
  const shrinkX = Math.min(18, Math.max(8, startRect.width - minW));
  const shrinkY = Math.min(14, Math.max(6, startRect.height - minH));

  let nextW = startRect.width;
  let nextH = startRect.height;
  let x = startRect.x;
  let y = startRect.y;

  const affectsLeft = handle === 'left' || handle === 'topLeft' || handle === 'bottomLeft';
  const affectsRight = handle === 'right' || handle === 'topRight' || handle === 'bottomRight';
  const affectsTop = handle === 'top' || handle === 'topLeft' || handle === 'topRight';
  const affectsBottom = handle === 'bottom' || handle === 'bottomLeft' || handle === 'bottomRight';

  if (affectsLeft || affectsRight) {
    nextW = Math.max(minW, startRect.width - shrinkX);
    if (affectsLeft) {
      x = startRect.x + (startRect.width - nextW);
    }
  } else {
    // Pure top/bottom edge drag still narrows slightly if wide enough, or mainly shrinks vertically
    nextW = Math.max(minW, startRect.width - Math.min(8, Math.max(0, startRect.width - minW)));
    x = startRect.x + (startRect.width - nextW) * 0.5;
  }

  if (affectsTop || affectsBottom) {
    nextH = Math.max(minH, startRect.height - shrinkY);
    if (affectsTop) {
      y = startRect.y + (startRect.height - nextH);
    }
  } else {
    // Pure left/right edge drag focuses inward horizontal squeeze plus slight height tuck
    nextH = Math.max(minH, startRect.height - Math.min(6, Math.max(0, startRect.height - minH)));
    y = startRect.y + (startRect.height - nextH) * 0.5;
  }

  // Keep trapped target inside tightened horizontal bounds
  if (targetPelvisX !== undefined) {
    const marginX = 14;
    if (targetPelvisX < x + marginX) {
      x = Math.max(startRect.x, targetPelvisX - marginX);
    } else if (targetPelvisX > x + nextW - marginX) {
      x = Math.min(startRect.x + startRect.width - nextW, targetPelvisX + marginX - nextW);
    }
  }

  // Never protrude outside Paint Studio drawing bounds when inside Paint
  if (paintBounds) {
    nextW = Math.min(nextW, Math.max(minW, paintBounds.width));
    nextH = Math.min(nextH, Math.max(minH, paintBounds.height));
    x = clamp(x, paintBounds.x, Math.max(paintBounds.x, paintBounds.x + paintBounds.width - nextW));
    y = clamp(y, paintBounds.y, Math.max(paintBounds.y, paintBounds.y + paintBounds.height - nextH));
  }

  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    width: Math.round(nextW * 10) / 10,
    height: Math.round(nextH * 10) / 10,
  };
}

/**
 * Builds a smooth cubic Bezier curved lift arc from the leg-grab spot toward the Recycle Bin.
 * Has continuous curvature (never a 90-degree square corner) and hands off toward binDrop.
 */
export function buildCurvedLiftPlan(
  startX: number,
  startY: number,
  binRect: Rect,
  worldWidth: number,
  worldHeight: number
): CurvedLiftPlan {
  const floorY = worldHeight - TASKBAR_HEIGHT;
  const binDropX = binRect.x + binRect.width * 0.5;
  const binDropY = Math.max(36, binRect.y - 10);

  const dxToBin = binDropX - startX;
  const stepHoriz = clamp(dxToBin * 0.22, -145, 145);
  const endX = clamp(startX + stepHoriz, 48, Math.max(48, worldWidth - 48));

  // Small clearance lift: only rise just enough (~78px) to clear the standing surface,
  // then curve smoothly directly toward the Recycle Bin (no high climb or 90-degree corner).
  const liftH = clamp(78, 56, Math.max(56, startY - 48));
  const rawEndY = clamp(startY - liftH, 48, Math.max(52, floorY - 58));
  const endY = binDropY > startY - 40 ? clamp(lerp(rawEndY, binDropY, 0.25), 48, floorY - 52) : rawEndY;

  // Bezier handles shaped so tangent turns smoothly from steep initial lift toward bin direction
  // with |P1-P0| slightly longer than |P3-P2| for crisp initial lift & gentle top slowdown.
  const ctrl1X = clamp(lerp(startX, endX, 0.22), 24, Math.max(24, worldWidth - 24));
  const ctrl1Y = clamp(lerp(startY, endY, 0.85), 42, floorY - 44);

  const ctrl2X = clamp(lerp(startX, endX, 0.72), 24, Math.max(24, worldWidth - 24));
  const ctrl2Y = clamp(lerp(startY, endY, 0.96), 40, floorY - 44);

  return {
    startX,
    startY,
    ctrl1X,
    ctrl1Y,
    ctrl2X,
    ctrl2Y,
    endX,
    endY,
    binDropX,
    binDropY,
  };
}

/**
 * Time-to-arc parameter mapping for Step 5:
 * Starts the lift fast (high initial slope ~1.75), then briefly slows down near the top of the arc
 * (low slope ~0.26 near t = 0.88..1.0) before transitioning into normal-speed transit (Step 6).
 */
export function curvedLiftTimeToParam(t: number): number {
  const clamped = clamp(t, 0, 1);
  // u(t) = t + 0.24 * sin(pi * t): derivative u'(t) = 1 + 0.24 * pi * cos(pi * t)
  // u'(0) ≈ 1.754 (fast lift takeoff) -> u'(0.5) = 1.0 -> u'(0.9..1.0) ≈ 0.246..0.283 (brief top slowdown)
  return clamp(clamped + 0.24 * Math.sin(Math.PI * clamped), 0, 1);
}

export function evaluateCurvedLiftPosition(
  plan: CurvedLiftPlan,
  u: number
): { x: number; y: number } {
  const t = clamp(u, 0, 1);
  const inv = 1 - t;
  const inv2 = inv * inv;
  const t2 = t * t;
  const w0 = inv2 * inv;
  const w1 = 3 * inv2 * t;
  const w2 = 3 * inv * t2;
  const w3 = t2 * t;
  return {
    x: w0 * plan.startX + w1 * plan.ctrl1X + w2 * plan.ctrl2X + w3 * plan.endX,
    y: w0 * plan.startY + w1 * plan.ctrl1Y + w2 * plan.ctrl2Y + w3 * plan.endY,
  };
}

export function isCursorInKidnapLockoutSequence(cursor: CursorEnemyState): boolean {
  return (
    cursor.mode === 'binSpinWindup' ||
    cursor.mode === 'binCurveLift' ||
    cursor.mode === 'binSteadyTransit' ||
    cursor.mode === 'binTossDrop'
  );
}

/**
 * Steps 3–7 lockout: disables the kidnapped player's ability to block or hit the cursor
 * from the start of the fast spin wind-up through the Recycle Bin toss.
 */
export function canKidnappedPlayerHitCursor(
  cursor: CursorEnemyState,
  attackerId: StickmanId | null | undefined
): boolean {
  if (!attackerId) return true;
  if (!isCursorInKidnapLockoutSequence(cursor)) return true;
  return cursor.kidnapLockTargetId !== attackerId;
}
