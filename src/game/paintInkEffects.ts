import { isPointOccludedByFrontWindow, TASKBAR_HEIGHT } from './desktopState';
import {
  AppId,
  DesktopWorld,
  DrawnCreatureState,
  FallingInkDripState,
  InkFootprintState,
  InkPuddleState,
  Stickman,
  TaskbarApp,
} from './types';
import { getOpenWindowSurfaces, INNER_FLOOR_INSET } from './windowLayers';

function isAppVisiblyOpen(app: TaskbarApp): boolean {
  return (
    (app.status === 'open' || app.status === 'opening') &&
    app.animProgress > 0.35 &&
    app.currentRect.width > 40 &&
    app.currentRect.height > 60
  );
}

let nextInkDripId = 1;
let nextInkPuddleId = 1;
let nextInkFootprintId = 1;

const MAX_FALLING_INK_DRIPS = 72;
const MAX_INK_PUDDLES = 26;
const MAX_INK_FOOTPRINTS = 96;
const FOOTPRINT_STEP_DISTANCE = 18;
const FOOTPRINT_MAX_STEPS = 8;

function clampVal(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeInkColor(color: string | undefined | null): string {
  const c = (color ?? '').trim();
  return c.length >= 4 ? c : '#0B0F17';
}

export function spawnMeltedInkDrips(
  world: DesktopWorld,
  x: number,
  y: number,
  color: string,
  insideWindowId: AppId | null = null,
  count = 2
): void {
  const drips = world.fallingInkDrips ?? (world.fallingInkDrips = []);
  const inkColor = normalizeInkColor(color);
  const safeCount = Math.max(1, Math.min(6, count));
  for (let i = 0; i < safeCount; i++) {
    const spreadX = (Math.random() - 0.5) * 10;
    const vx = (Math.random() - 0.5) * 42;
    const vy = 32 + Math.random() * 58;
    const drip: FallingInkDripState = {
      id: nextInkDripId++,
      x: clampVal(x + spreadX, 6, Math.max(6, world.width - 6)),
      y,
      prevY: y,
      vx,
      vy,
      radius: 2.3 + Math.random() * 1.1,
      color: inkColor,
      insideWindowId,
    };
    drips.push(drip);
  }
  if (drips.length > MAX_FALLING_INK_DRIPS) {
    drips.splice(0, drips.length - MAX_FALLING_INK_DRIPS);
  }
}

export function spawnOrExpandInkPuddle(
  world: DesktopWorld,
  x: number,
  y: number,
  color: string,
  appId: AppId | null,
  surfaceKind: 'desktop' | 'top' | 'inner'
): InkPuddleState {
  const puddles = world.inkPuddles ?? (world.inkPuddles = []);
  const inkColor = normalizeInkColor(color);
  const clampedX = clampVal(x, 12, Math.max(12, world.width - 12));
  const app = appId ? world.apps.find((a) => a.id === appId) : undefined;
  const offsetX = app ? clampedX - app.currentRect.x : 0;

  // Merge/expand nearby puddle of the exact same ink color on the same surface
  for (const p of puddles) {
    if (p.appId !== appId || p.surfaceKind !== surfaceKind) continue;
    if (p.color.toUpperCase() !== inkColor.toUpperCase()) continue;
    if (Math.abs(p.x - clampedX) <= 24 && Math.abs(p.y - y) <= 14) {
      p.radius = Math.min(38, p.radius + 3.2);
      p.life = 0;
      p.alpha = 0.92;
      p.x = (p.x * 2 + clampedX) / 3;
      if (app) {
        p.offsetX = p.x - app.currentRect.x;
      }
      return p;
    }
  }

  const puddle: InkPuddleState = {
    id: nextInkPuddleId++,
    x: clampedX,
    y,
    offsetX,
    radius: 13.5,
    color: inkColor,
    alpha: 0.9,
    life: 0,
    maxLife: 28,
    appId,
    surfaceKind,
  };
  puddles.push(puddle);
  if (puddles.length > MAX_INK_PUDDLES) {
    puddles.shift();
  }
  return puddle;
}

function stampInkFootprint(
  world: DesktopWorld,
  x: number,
  y: number,
  color: string,
  alpha: number,
  facing: -1 | 1,
  stepSide: 'left' | 'right',
  scale: number,
  appId: AppId | null,
  surfaceKind: 'desktop' | 'top' | 'inner'
): void {
  const footprints = world.inkFootprints ?? (world.inkFootprints = []);
  const app = appId ? world.apps.find((a) => a.id === appId) : undefined;
  const clampedX = clampVal(x, 8, Math.max(8, world.width - 8));
  const offsetX = app ? clampedX - app.currentRect.x : 0;
  const fp: InkFootprintState = {
    id: nextInkFootprintId++,
    x: clampedX,
    y,
    offsetX,
    color: normalizeInkColor(color),
    alpha,
    baseAlpha: alpha,
    life: 0,
    maxLife: 8.5,
    facing,
    stepSide,
    scale,
    appId,
    surfaceKind,
  };
  footprints.push(fp);
  if (footprints.length > MAX_INK_FOOTPRINTS) {
    footprints.shift();
  }
}

interface ActorInkCarrier {
  footInkColor?: string | null;
  footInkSteps?: number;
  footInkStrideAcc?: number;
  footInkStepSide?: 'left' | 'right';
  footInkPrevX?: number;
}

function updateActorInkSteps(
  world: DesktopWorld,
  actor: ActorInkCarrier,
  grounded: boolean,
  footX: number,
  footContactsX: number[],
  surfaceY: number,
  appId: AppId | null,
  surfaceKind: 'desktop' | 'top' | 'inner' | null,
  facing: -1 | 1,
  scale: number
): void {
  const prevX = actor.footInkPrevX;
  actor.footInkPrevX = footX;
  const dx = prevX !== undefined ? Math.abs(footX - prevX) : 0;

  if (!grounded || !surfaceKind) {
    return;
  }

  const puddles = world.inkPuddles ?? [];
  let touchedPuddle: InkPuddleState | null = null;
  let insidePuddleCore = false;
  const contacts = footContactsX.length > 0 ? footContactsX : [footX];

  for (const p of puddles) {
    if (p.alpha <= 0.08) continue;
    if (p.appId !== appId || p.surfaceKind !== surfaceKind) continue;
    let distX = Infinity;
    for (const fx of contacts) {
      const d = Math.abs(fx - p.x);
      if (d < distX) distX = d;
    }
    if (distX <= p.radius + 7 && Math.abs(surfaceY - p.y) <= 14) {
      touchedPuddle = p;
      if (distX <= p.radius * 0.55) {
        insidePuddleCore = true;
      }
      break;
    }
  }

  if (touchedPuddle) {
    actor.footInkColor = touchedPuddle.color;
    actor.footInkSteps = FOOTPRINT_MAX_STEPS;
    if (insidePuddleCore) {
      actor.footInkStrideAcc = 0;
      return;
    }
  }

  const remaining = actor.footInkSteps ?? 0;
  const inkColor = actor.footInkColor;
  if (remaining <= 0 || !inkColor || dx <= 0.05) {
    return;
  }

  actor.footInkStrideAcc = (actor.footInkStrideAcc ?? 0) + dx;
  while (actor.footInkStrideAcc >= FOOTPRINT_STEP_DISTANCE && (actor.footInkSteps ?? 0) > 0) {
    actor.footInkStrideAcc -= FOOTPRINT_STEP_DISTANCE;
    const stepsLeft = actor.footInkSteps ?? 0;
    const side: 'left' | 'right' = actor.footInkStepSide === 'right' ? 'left' : 'right';
    actor.footInkStepSide = side;

    const fadeFrac = stepsLeft / FOOTPRINT_MAX_STEPS;
    const alpha = clampVal(0.16 + fadeFrac * 0.74, 0.14, 0.9);
    const stepOffsetX = (side === 'left' ? -2.5 : 2.5) * facing;
    stampInkFootprint(
      world,
      footX + stepOffsetX,
      surfaceY,
      inkColor,
      alpha,
      facing,
      side,
      scale,
      appId,
      surfaceKind
    );

    actor.footInkSteps = stepsLeft - 1;
    if (actor.footInkSteps <= 0) {
      actor.footInkSteps = 0;
      actor.footInkColor = null;
      actor.footInkStrideAcc = 0;
    }
  }
}

export function stepInkDripsAndPuddles(
  world: DesktopWorld,
  stickmen: Stickman[],
  creatures: DrawnCreatureState[],
  dt: number
): void {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  const floorY = world.height - (world.taskbarHeight || TASKBAR_HEIGHT);
  const openSurfaces = getOpenWindowSurfaces(world);

  // 1. Update falling ink drips and spawn puddles on impact
  const drips = world.fallingInkDrips ?? [];
  for (let i = drips.length - 1; i >= 0; i--) {
    const d = drips[i];
    d.prevY = d.y;
    d.vy = Math.min(980, d.vy + 1080 * clampedDt);
    d.vx *= Math.pow(0.4, clampedDt);
    d.x = clampVal(d.x + d.vx * clampedDt, 6, Math.max(6, world.width - 6));
    d.y += d.vy * clampedDt;

    let landed = false;
    let landY = floorY;
    let landAppId: AppId | null = null;
    let landKind: 'desktop' | 'top' | 'inner' = 'desktop';

    for (const surf of openSurfaces) {
      if (surf.kind !== 'top' && surf.kind !== 'inner') continue;
      if (surf.kind === 'inner' && d.insideWindowId !== surf.appId) continue;
      const minX = surf.rect.x + (surf.kind === 'inner' ? INNER_FLOOR_INSET : 6);
      const maxX = surf.rect.x + surf.rect.width - (surf.kind === 'inner' ? INNER_FLOOR_INSET : 6);
      if (d.x < minX || d.x > maxX) continue;
      if (surf.kind === 'top' && isPointOccludedByFrontWindow(world, surf.appId, d.x, surf.surfaceY)) {
        continue;
      }
      if (d.prevY <= surf.surfaceY + 8 && d.y >= surf.surfaceY) {
        landed = true;
        landY = surf.surfaceY;
        landAppId = surf.appId;
        landKind = surf.kind;
        break;
      }
    }

    if (!landed && d.y >= floorY) {
      landed = true;
      landY = floorY;
      landAppId = null;
      landKind = 'desktop';
    }

    if (landed) {
      spawnOrExpandInkPuddle(world, d.x, landY, d.color, landAppId, landKind);
      drips.splice(i, 1);
    }
  }

  // 2. Sync & age ink puddles
  const puddles = world.inkPuddles ?? [];
  for (let i = puddles.length - 1; i >= 0; i--) {
    const p = puddles[i];
    p.life += clampedDt;
    if (p.appId) {
      const app = world.apps.find((a) => a.id === p.appId);
      if (!app || !isAppVisiblyOpen(app)) {
        // Window closed or minimized: clear surface puddles cleanly
        puddles.splice(i, 1);
        continue;
      }
      const r = app.currentRect;
      p.x = clampVal(r.x + p.offsetX, r.x + 10, r.x + Math.max(10, r.width - 10));
      p.y =
        p.surfaceKind === 'inner'
          ? Math.min(r.y + r.height - INNER_FLOOR_INSET, floorY)
          : r.y;
    } else {
      p.y = floorY;
    }
    const fadeStart = p.maxLife - 4.0;
    if (p.life > fadeStart) {
      p.alpha = Math.max(0, 0.9 * (1 - (p.life - fadeStart) / 4.0));
    }
    if (p.life >= p.maxLife || p.alpha <= 0.01) {
      puddles.splice(i, 1);
    }
  }

  // 3. Stickman foot-ink pickup & colored footprint stamping
  for (const st of stickmen) {
    if (st.eliminated || st.trappedInBin) continue;
    const footX = (st.points.lFoot.x + st.points.rFoot.x) * 0.5;
    let surfAppId: AppId | null = null;
    let surfKind: 'desktop' | 'top' | 'inner' | null = 'desktop';
    let surfY = floorY;
    if (st.standingSurface) {
      surfAppId = st.standingSurface.appId;
      surfY = st.standingSurface.surfaceY;
      surfKind =
        st.standingSurface.kind === 'inner'
          ? 'inner'
          : st.standingSurface.kind === 'top'
            ? 'top'
            : null;
    } else if (st.grounded) {
      surfY = st.groundY > 0 ? st.groundY : floorY;
    }
    updateActorInkSteps(
      world,
      st,
      st.grounded,
      footX,
      [st.points.lFoot.x, st.points.rFoot.x, footX],
      surfY,
      surfAppId,
      surfKind,
      st.facing,
      1.0
    );
  }

  // 4. Drawn creature foot-ink pickup & colored footprint stamping
  for (const c of creatures) {
    if (c.status !== 'active') continue;
    const mask = c.drawnPointMask;
    let footX = c.points[0]?.x ?? 0;
    const footContactsX: number[] = [];
    if (c.kind === 'inkHound') {
      const pawPts = [8, 9, 10, 11].filter((idx) => mask[idx] && c.points[idx]);
      if (pawPts.length > 0) {
        for (const idx of pawPts) footContactsX.push(c.points[idx].x);
        footX = pawPts.reduce((acc, idx) => acc + c.points[idx].x, 0) / pawPts.length;
      }
    } else {
      const lOk = mask[9] && c.points[9];
      const rOk = mask[11] && c.points[11];
      if (lOk) footContactsX.push(c.points[9].x);
      if (rOk) footContactsX.push(c.points[11].x);
      if (lOk && rOk) footX = (c.points[9].x + c.points[11].x) * 0.5;
      else if (lOk) footX = c.points[9].x;
      else if (rOk) footX = c.points[11].x;
    }
    footContactsX.push(footX);

    let surfAppId: AppId | null = null;
    let surfKind: 'desktop' | 'top' | 'inner' | null = 'desktop';
    let surfY = floorY;
    if (c.standingSurface) {
      surfAppId = c.standingSurface.appId;
      surfY = c.standingSurface.surfaceY;
      surfKind =
        c.standingSurface.kind === 'inner'
          ? 'inner'
          : c.standingSurface.kind === 'top'
            ? 'top'
            : null;
    }
    const fpScale = c.kind === 'inkColossus' ? 1.32 : c.kind === 'inkHound' ? 0.85 : 1.0;
    updateActorInkSteps(
      world,
      c,
      c.grounded,
      footX,
      footContactsX,
      surfY,
      surfAppId,
      surfKind,
      c.facing,
      fpScale
    );
  }

  // 5. Sync & fade stamped footprints
  const footprints = world.inkFootprints ?? [];
  for (let i = footprints.length - 1; i >= 0; i--) {
    const fp = footprints[i];
    fp.life += clampedDt;
    if (fp.appId) {
      const app = world.apps.find((a) => a.id === fp.appId);
      if (!app || !isAppVisiblyOpen(app)) {
        footprints.splice(i, 1);
        continue;
      }
      const r = app.currentRect;
      fp.x = clampVal(r.x + fp.offsetX, r.x + 8, r.x + Math.max(8, r.width - 8));
      fp.y =
        fp.surfaceKind === 'inner'
          ? Math.min(r.y + r.height - INNER_FLOOR_INSET, floorY)
          : r.y;
    } else {
      fp.y = floorY;
    }
    const fadeFrac = clampVal((fp.life - fp.maxLife * 0.35) / Math.max(0.1, fp.maxLife * 0.65), 0, 1);
    fp.alpha = Math.max(0, fp.baseAlpha * (1 - fadeFrac));
    if (fp.life >= fp.maxLife || fp.alpha <= 0.01) {
      footprints.splice(i, 1);
    }
  }
}
