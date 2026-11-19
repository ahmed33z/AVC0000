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
  DrawnCreatureState,
  DrawnCreatureStep,
  Stickman,
  TaskbarApp,
  VerletPoint,
} from './types';

let nextCreatureId = 1;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function makeCreaturePoint(x: number, y: number, radius = 4.5): VerletPoint {
  return { x, y, prevX: x, prevY: y, radius };
}

export function createCursorEnemy(worldWidth: number, worldHeight: number): CursorEnemyState {
  return {
    x: worldWidth * 0.74,
    y: Math.max(70, worldHeight * 0.26),
    vx: 0,
    vy: 0,
    mode: 'stalk',
    visual: 'pointer',
    modeTimer: 0,
    decisionCooldown: 0.9,
    grabCooldown: 1.6,
    windowCooldown: 1.8,
    startTrapCooldown: 0.6,
    drawCooldown: 2.2,
    grabbedLimb: 'rFoot',
    grabHoldTime: 0,
    throwTargetX: worldWidth * 0.5,
    throwTargetY: worldHeight * 0.3,
    targetAppId: null,
    smashDirection: -1,
    smashCount: 0,
    smashMaxRepeats: 3,
    smashCooldown: 0,
    activeCreatureId: null,
    hoverPhase: 0,
    trail: [],
    ripples: [],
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
  const scale = clamp(Math.min(availW / 90, bodyH / 76), 0.72, 1.15);
  return { cx, cy, scale };
}

export function createSketchCreatureInPaint(paintApp: TaskbarApp): DrawnCreatureState {
  const { cx, cy, scale } = getPaintCanvasCenter(paintApp);

  // 8-point connected Ink Beast centered inside Paint white canvas
  const rawOffsets: Array<{ dx: number; dy: number; r: number }> = [
    { dx: 0, dy: 0, r: 5.5 }, // 0: torso core
    { dx: 15, dy: -11, r: 7.5 }, // 1: head
    { dx: -17, dy: -2, r: 5.0 }, // 2: back spine / tail
    { dx: 11, dy: 18, r: 4.5 }, // 3: front-left claw
    { dx: 21, dy: 14, r: 4.5 }, // 4: front-right claw
    { dx: -13, dy: 18, r: 4.5 }, // 5: back-left leg
    { dx: -23, dy: 14, r: 4.5 }, // 6: back-right leg
    { dx: 20, dy: -23, r: 4.0 }, // 7: crown horn
  ];

  const localOffsets = rawOffsets.map((o) => ({ dx: o.dx * scale, dy: o.dy * scale }));
  const points = rawOffsets.map((o, idx) =>
    makeCreaturePoint(cx + localOffsets[idx].dx, cy + localOffsets[idx].dy, o.r)
  );

  const steps: DrawnCreatureStep[] = [
    { addPoints: [0, 1], segments: [{ a: 0, b: 1 }] },
    { addPoints: [2], segments: [{ a: 0, b: 2 }] },
    { addPoints: [3], segments: [{ a: 0, b: 3 }, { a: 1, b: 3 }] },
    { addPoints: [4], segments: [{ a: 0, b: 4 }, { a: 1, b: 4 }] },
    { addPoints: [5], segments: [{ a: 2, b: 5 }] },
    { addPoints: [6], segments: [{ a: 2, b: 6 }] },
    { addPoints: [7], segments: [{ a: 1, b: 7 }, { a: 0, b: 7 }] },
  ];

  return {
    id: nextCreatureId++,
    status: 'drawing',
    points,
    localOffsets,
    constraints: [],
    steps,
    completedSteps: 0,
    stepProgress: 0,
    drawnPointCount: 1,
    drawnSegments: [],
    headPointIndex: 1,
    color: '#1E293B',
    facing: 1,
    grounded: false,
    hopCooldown: 0.4,
    attackCooldown: 0.3,
    lungeTimer: 0,
    hitFlash: 0,
    hp: 60,
    activeTime: 0,
    inkPhase: 0,
  };
}

export function finalizeCreatureStep(creature: DrawnCreatureState, stepIdx: number): void {
  const step = creature.steps[stepIdx];
  if (!step) return;
  for (const ptIdx of step.addPoints) {
    creature.drawnPointCount = Math.max(creature.drawnPointCount, ptIdx + 1);
  }
  for (const seg of step.segments) {
    const exists = creature.drawnSegments.some(
      (s) => (s.a === seg.a && s.b === seg.b) || (s.a === seg.b && s.b === seg.a)
    );
    if (!exists) {
      creature.drawnSegments.push({ a: seg.a, b: seg.b });
      const pA = creature.points[seg.a];
      const pB = creature.points[seg.b];
      const len = Math.max(8, Math.hypot(pB.x - pA.x, pB.y - pA.y));
      creature.constraints.push({ a: seg.a, b: seg.b, length: len, stiffness: 0.9 });
    }
  }
}

export function awakenDrawnCreature(creature: DrawnCreatureState, player: Stickman): void {
  if (creature.status === 'active') return;
  // Guarantee at least step 0 so even an ultra-early interruption leaves a connected multi-point entity
  if (creature.completedSteps === 0) {
    finalizeCreatureStep(creature, 0);
    creature.completedSteps = 1;
  }
  // Add structural cross-braces between already-drawn points so the partial/complete body holds shape
  if (creature.drawnPointCount >= 3 && creature.constraints.length < 3) {
    const pA = creature.points[1];
    const pB = creature.points[2];
    creature.constraints.push({
      a: 1,
      b: 2,
      length: Math.max(12, Math.hypot(pB.x - pA.x, pB.y - pA.y)),
      stiffness: 0.85,
    });
  }
  if (creature.drawnPointCount >= 5) {
    const p3 = creature.points[3];
    const p4 = creature.points[4];
    creature.constraints.push({
      a: 3,
      b: 4,
      length: Math.max(8, Math.hypot(p4.x - p3.x, p4.y - p3.y)),
      stiffness: 0.72,
    });
  }
  if (creature.drawnPointCount >= 7) {
    const p5 = creature.points[5];
    const p6 = creature.points[6];
    creature.constraints.push({
      a: 5,
      b: 6,
      length: Math.max(8, Math.hypot(p6.x - p5.x, p6.y - p5.y)),
      stiffness: 0.72,
    });
  }

  const dir = player.points.pelvis.x >= creature.points[0].x ? 1 : -1;
  const dtStep = (1 / 60) / 3;
  for (let i = 0; i < creature.drawnPointCount; i++) {
    const pt = creature.points[i];
    pt.prevX = pt.x - dir * 210 * dtStep;
    pt.prevY = pt.y + 280 * dtStep;
  }
  creature.facing = dir;
  creature.status = 'active';
  creature.stepProgress = 0;
  creature.hopCooldown = 0.35;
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
  impactX: number;
  impactY: number;
}

function stepActiveDrawnCreature(
  creature: DrawnCreatureState,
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
  const count = Math.min(creature.drawnPointCount, creature.points.length);
  const core = creature.points[0];

  creature.activeTime += clampedDt;
  if (creature.hopCooldown > 0) creature.hopCooldown = Math.max(0, creature.hopCooldown - clampedDt);
  if (creature.attackCooldown > 0) creature.attackCooldown = Math.max(0, creature.attackCooldown - clampedDt);
  if (creature.lungeTimer > 0) creature.lungeTimer = Math.max(0, creature.lungeTimer - clampedDt);
  if (creature.hitFlash > 0) creature.hitFlash = Math.max(0, creature.hitFlash - clampedDt * 3);

  const px = player.points.pelvis.x;
  const py = player.points.pelvis.y;
  const dxToPlayer = px - core.x;
  const dyToPlayer = py - core.y;
  const chaseDir: -1 | 1 = dxToPlayer >= 0 ? 1 : -1;
  creature.facing = chaseDir;
  creature.inkPhase += clampedDt * 12;

  const targetSpeed = (creature.lungeTimer > 0 ? 275 : 205) * chaseDir;

  // Hop upward if player is higher or if blocked horizontally by a window/wall
  if (
    creature.grounded &&
    creature.hopCooldown <= 0 &&
    (dyToPlayer < -56 || Math.abs(core.x - core.prevX) / subDt < 35)
  ) {
    creature.hopCooldown = 0.72;
    for (let i = 0; i < count; i++) {
      creature.points[i].prevY = creature.points[i].y + 440 * subDt;
    }
    creature.grounded = false;
  }

  for (let s = 0; s < substeps; s++) {
    const coreVx = (core.x - core.prevX) / subDt;
    const accel = creature.grounded ? 1900 : 1200;
    const diff = targetSpeed - coreVx;
    const stepVx = Math.sign(diff) * Math.min(Math.abs(diff), accel * subDt);
    const dvx = stepVx * subDt;

    for (let i = 0; i < count; i++) {
      const pt = creature.points[i];
      let vx = (pt.x - pt.prevX) * (creature.grounded ? 0.94 : 0.99);
      let vy = (pt.y - pt.prevY) * 0.992;
      vx += dvx;

      // Subtle scuttling leg stride for any drawn leg nodes (indices 3..6)
      if (creature.grounded && i >= 3 && i <= 6) {
        const legPhase = creature.inkPhase + i * 1.65;
        vx += Math.cos(legPhase) * 1.1;
        vy -= Math.max(0, Math.sin(legPhase)) * 1.4;
      }

      pt.prevX = pt.x;
      pt.prevY = pt.y;
      pt.x += clamp(vx, -420 * subDt, 420 * subDt);
      pt.y += clamp(vy, -760 * subDt, 820 * subDt) + GRAVITY * subDt * subDt;
    }

    let anyGrounded = false;
    const floorY = world.height - TASKBAR_HEIGHT;
    for (let iter = 0; iter < 4; iter++) {
      for (const c of creature.constraints) {
        if (c.a >= count || c.b >= count) continue;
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

      for (let i = 0; i < count; i++) {
        const pt = creature.points[i];
        const r = pt.radius;
        for (const rect of solidRects) {
          const res = resolvePointAgainstRect(pt, rect, 0.9);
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
            pt.prevX = pt.x - vx * 0.92;
            if (pt.y - pt.prevY > 0) pt.prevY = pt.y;
          }
          anyGrounded = true;
        }
      }
    }
    creature.grounded = anyGrounded;
  }

  // Creature vs Player interaction (bump attack or player dash knockback)
  const pPelvis = player.points.pelvis;
  const distToPlayer = Math.hypot(core.x - pPelvis.x, core.y - pPelvis.y);
  if (distToPlayer < 38) {
    if (player.dashTimer > 0) {
      // Player dashing through knocks creature back & damages it
      creature.hp -= 25;
      creature.hitFlash = 1;
      const pushDir = core.x >= pPelvis.x ? 1 : -1;
      for (let i = 0; i < count; i++) {
        creature.points[i].prevX = creature.points[i].x - pushDir * 360 * subDt;
        creature.points[i].prevY = creature.points[i].y + 260 * subDt;
      }
      if (creature.hp <= 0) {
        events.creatureDispelled = true;
        events.impactX = core.x;
        events.impactY = core.y;
        return false;
      }
    } else if (creature.attackCooldown <= 0 && !player.cursorGrabbed) {
      creature.attackCooldown = 0.85;
      creature.lungeTimer = 0.25;
      const knockDir = pPelvis.x >= core.x ? 1 : -1;
      launchStickmanWithVelocity(player, knockDir * 240, -210, clampedDt, false);
      if (player.invulnTimer <= 0) {
        player.hp = Math.max(0, player.hp - 8);
        player.hurtTimer = 0.18;
        player.hurtFlash = 0.85;
        player.invulnTimer = 0.45;
      }
      events.creatureHitPlayer = true;
      events.impactX = (core.x + pPelvis.x) * 0.5;
      events.impactY = (core.y + pPelvis.y) * 0.5;
    }
  }

  return true;
}

export function stepCursorAndCreatures(
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[],
  world: DesktopWorld,
  player: Stickman,
  dt: number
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

  for (let i = cursor.ripples.length - 1; i >= 0; i--) {
    cursor.ripples[i].life += clampedDt;
    if (cursor.ripples[i].life >= cursor.ripples[i].maxLife) {
      cursor.ripples.splice(i, 1);
    }
  }

  const pPelvis = player.points.pelvis;

  // --- CURSOR AI STATE MACHINE ---
  if (cursor.mode === 'stalk') {
    cursor.visual = 'pointer';
    player.cursorGrabbed = false;

    const hoverX = pPelvis.x + Math.sin(cursor.hoverPhase) * 95;
    const hoverY = clamp(pPelvis.y - 115 + Math.cos(cursor.hoverPhase * 1.4) * 26, 48, world.height - 130);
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
      } else if (edgeCheck.nearEdge && smashWindow && cursor.windowCooldown <= 0) {
        // 2. Prioritize smashing & crushing player against screen edge with an open window
        cursor.mode = 'windowGrab';
        cursor.targetAppId = smashWindow.id;
        cursor.modeTimer = 0;
      } else if (
        cursor.drawCooldown <= 0 &&
        activeCreatures.length < 2 &&
        !creatures.some((c) => c.status === 'drawing')
      ) {
        // 3. Draw a live connected creature step-by-step inside Paint
        cursor.mode = 'drawMoveToPaint';
        cursor.targetAppId = 'paint';
        cursor.modeTimer = 0;
      } else if (smashWindow && cursor.windowCooldown <= 0 && Math.random() < 0.45) {
        // 4. Grab open window's titlebar and swing it at player
        cursor.mode = 'windowGrab';
        cursor.targetAppId = smashWindow.id;
        cursor.modeTimer = 0;
      } else if (cursor.grabCooldown <= 0 && !player.cursorGrabbed) {
        // 5. Swoop down to grab player's legs and throw them
        cursor.mode = 'grabApproach';
        cursor.modeTimer = 0;
      } else if (closedApps.length > 0) {
        // 6. Open a desktop window (preferring one underneath or near player)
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
      cursor.throwTargetY = clamp(world.height * 0.28, 70, world.height - 260);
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

    // Pull player upward/along by the grabbed foot while maintaining solid constraints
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
        const winCx = app.currentRect.x + app.currentRect.width * 0.5;
        cursor.smashDirection = edgeCheck.nearEdge
          ? edgeCheck.edgeSide
          : pPelvis.x < winCx
            ? -1
            : 1;
        cursor.smashCount = 0;
        cursor.smashMaxRepeats = edgeCheck.nearEdge ? 4 : 2;
        cursor.smashCooldown = 0;
        cursor.mode = 'windowSmash';
        cursor.visual = 'grab';
        cursor.modeTimer = 0;
        addClickRipple(cursor, gripX, gripY, app.accent);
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

      // Leave a 28px crush corridor against screen wall so solid non-penetration holds cleanly while pinning player!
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

      // Immediately enforce solid window vs stickman collision (zero penetration)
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

      if (vertAligned && attackFaceDist < 24 && cursor.smashCooldown <= 0) {
        cursor.smashCooldown = 0.25;
        cursor.smashCount += 1;

        if (isPinnedAtEdge) {
          // Crushed/squeezed between solid window and screen wall!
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
        } else if (Math.abs(moveRes.dx) > 1.2) {
          // Open-space window bat knocks player away cleanly
          launchStickmanWithVelocity(player, dir * 420, -220, clampedDt, false);
          if (player.invulnTimer <= 0) {
            player.hp = Math.max(0, player.hp - 6);
            player.hurtTimer = 0.16;
            player.hurtFlash = 0.85;
            player.invulnTimer = 0.35;
          }
          events.smashedPlayer = true;
          events.impactX = pPelvis.x;
          events.impactY = pPelvis.y;
          if (cursor.smashCount >= cursor.smashMaxRepeats) {
            cursor.mode = 'stalk';
            cursor.visual = 'pointer';
            cursor.windowCooldown = 3.5;
            cursor.decisionCooldown = 0.9;
          } else {
            cursor.mode = 'windowWindup';
            cursor.modeTimer = 0;
          }
        }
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
      cursor.visual = 'pen';
      const { cx, cy } = getPaintCanvasCenter(paint);
      const dist = steerCursorToward(cursor, cx, cy, world, clampedDt, 900, 4000);
      if (dist < 22) {
        const creature = createSketchCreatureInPaint(paint);
        creatures.push(creature);
        cursor.activeCreatureId = creature.id;
        cursor.mode = 'drawing';
        cursor.modeTimer = 0;
        events.startedDrawing = true;
      } else if (cursor.modeTimer > 2.4) {
        cursor.mode = 'stalk';
        cursor.decisionCooldown = 0.5;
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
      // Keep unfinished points anchored inside Paint's white canvas even if window slides
      if (paint.status === 'open') {
        const { cx, cy } = getPaintCanvasCenter(paint);
        for (let i = 0; i < creature.points.length; i++) {
          creature.points[i].x = cx + creature.localOffsets[i].dx;
          creature.points[i].y = cy + creature.localOffsets[i].dy;
          creature.points[i].prevX = creature.points[i].x;
          creature.points[i].prevY = creature.points[i].y;
        }
      }

      // Check player interruption BEFORE drawing finishes!
      const playerDistToCursor = Math.hypot(pPelvis.x - cursor.x, pPelvis.y - cursor.y);
      const playerHeadDistToCursor = Math.hypot(player.points.head.x - cursor.x, player.points.head.y - cursor.y);
      const pr = paint.currentRect;
      const playerInsidePaintCanvas =
        paint.status === 'open' &&
        pPelvis.x >= pr.x - 12 &&
        pPelvis.x <= pr.x + pr.width + 12 &&
        pPelvis.y >= pr.y - 12 &&
        pPelvis.y <= pr.y + pr.height + 12;

      const interrupted =
        paint.status !== 'open' ||
        playerDistToCursor < 56 ||
        playerHeadDistToCursor < 50 ||
        playerInsidePaintCanvas;

      if (interrupted) {
        // Awaken ONLY the already-drawn portion immediately — it persists and chases the player!
        awakenDrawnCreature(creature, player);
        events.interruptedDrawing = true;
        events.awakenedCreature = true;
        events.impactX = creature.points[0].x;
        events.impactY = creature.points[0].y;
        addClickRipple(cursor, cursor.x, cursor.y, '#FB923C');

        cursor.mode = 'stalk';
        cursor.visual = 'pointer';
        cursor.activeCreatureId = null;
        cursor.drawCooldown = 6.5;
        cursor.decisionCooldown = 0.85;
        cursor.modeTimer = 0;
      } else {
        const step = creature.steps[creature.completedSteps];
        if (!step) {
          awakenDrawnCreature(creature, player);
          events.awakenedCreature = true;
          events.impactX = creature.points[0].x;
          events.impactY = creature.points[0].y;

          cursor.mode = 'stalk';
          cursor.visual = 'pointer';
          cursor.activeCreatureId = null;
          cursor.drawCooldown = 8.0;
          cursor.decisionCooldown = 0.9;
        } else {
          const seg = step.segments[0];
          const pA = creature.points[seg.a];
          const pB = creature.points[seg.b];
          creature.stepProgress += clampedDt / 0.28;
          const t = clamp(creature.stepProgress, 0, 1);
          const strokeX = pA.x + (pB.x - pA.x) * t;
          const strokeY = pA.y + (pB.y - pA.y) * t;
          steerCursorToward(cursor, strokeX, strokeY, world, clampedDt, 660, 3400);

          if (creature.stepProgress >= 1) {
            finalizeCreatureStep(creature, creature.completedSteps);
            creature.completedSteps += 1;
            creature.stepProgress = 0;
            events.completedStep = true;

            if (creature.completedSteps >= creature.steps.length) {
              awakenDrawnCreature(creature, player);
              events.awakenedCreature = true;
              events.impactX = creature.points[0].x;
              events.impactY = creature.points[0].y;
              addClickRipple(cursor, strokeX, strokeY, '#1E293B');

              cursor.mode = 'stalk';
              cursor.visual = 'pointer';
              cursor.activeCreatureId = null;
              cursor.drawCooldown = 8.0;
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

  // --- STEP ALL ACTIVE DRAWN CREATURES ---
  for (let i = creatures.length - 1; i >= 0; i--) {
    const c = creatures[i];
    if (c.status === 'active') {
      const alive = stepActiveDrawnCreature(c, world, player, clampedDt, events);
      if (!alive) {
        creatures.splice(i, 1);
      }
    }
  }

  return events;
}
