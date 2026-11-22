import test from 'node:test';
import assert from 'node:assert/strict';
import {
  awakenDrawnCreature,
  createCursorEnemy,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
  stepCursorAndCreatures,
} from './cursorAi';
import {
  createDesktopWorld,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
} from './desktopState';
import { createFluidStick, FLUID_STICK_CONFIG, stepFluidStick } from './fluidStick';
import { createStickman, stepStickmanPhysics } from './physics';
import { InputState } from './types';

function emptyInput(): InputState {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    jumpPressed: false,
    jumpHeld: false,
    dashPressed: false,
    attackPressed: false,
    interactPressed: false,
    pickThrowPressed: false,
    coopPressed: false,
  };
}

test('Orange and Blue stand upright on their feet without kneeling or sliding on floor and windows', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, 1 / 60);
  const floorY = world.height - TASKBAR_HEIGHT;
  const paint = world.apps.find((a) => a.id === 'paint')!.currentRect;

  for (const role of ['player', 'partner'] as const) {
    const spots = [
      { label: 'floor', x: role === 'player' ? 300 : 1080, surfaceY: floorY, drop: 0 },
      { label: 'paint-window-top', x: paint.x + paint.width * 0.5, surfaceY: paint.y, drop: 0 },
      { label: 'floor-after-high-drop', x: 1020, surfaceY: floorY, drop: 260 },
      { label: 'window-after-high-drop', x: paint.x + paint.width * 0.6, surfaceY: paint.y, drop: 180 },
    ];

    for (const spot of spots) {
      const s = createStickman(role, spot.x, spot.surfaceY - spot.drop);
      if (spot.drop > 0) {
        s.grounded = false;
        for (let i = 0; i < 110; i++) stepStickmanPhysics(s, world, emptyInput(), 1 / 60);
      }

      const startX = s.points.pelvis.x;
      for (let i = 0; i < 200; i++) {
        stepStickmanPhysics(s, world, emptyInput(), 1 / 60);
      }

      const drift = Math.abs(s.points.pelvis.x - startX);
      const pelvisAboveSurface = spot.surfaceY - s.points.pelvis.y;
      const lKneeAboveSurface = spot.surfaceY - s.points.lKnee.y;
      const rKneeAboveSurface = spot.surfaceY - s.points.rKnee.y;

      assert.equal(s.grounded, true, `${role} (${spot.label}) must stay grounded`);
      assert.ok(drift < 1.0, `${role} (${spot.label}) must not slide; drifted ${drift.toFixed(3)}px`);
      assert.ok(
        pelvisAboveSurface >= 34,
        `${role} (${spot.label}) pelvis collapsed (${pelvisAboveSurface.toFixed(1)}px above surface)`
      );
      assert.ok(
        lKneeAboveSurface >= 14 && rKneeAboveSurface >= 14,
        `${role} (${spot.label}) knees collapsed onto surface (L=${lKneeAboveSurface.toFixed(1)}, R=${rKneeAboveSurface.toFixed(1)})`
      );
    }

    // Run on top of window then release keys -> stops cleanly on feet without sliding off
    const runner = createStickman(role, paint.x + 80, paint.y);
    for (let i = 0; i < 20; i++) {
      stepStickmanPhysics(runner, world, { ...emptyInput(), right: true }, 1 / 60);
    }
    for (let i = 0; i < 35; i++) {
      stepStickmanPhysics(runner, world, emptyInput(), 1 / 60);
    }
    const stopX = runner.points.pelvis.x;
    for (let i = 0; i < 120; i++) {
      stepStickmanPhysics(runner, world, emptyInput(), 1 / 60);
    }
    assert.equal(runner.grounded, true, `${role} must stay grounded on window after stopping`);
    assert.ok(
      Math.abs(runner.points.pelvis.x - stopX) < 1.0,
      `${role} slid after stopping on window (${Math.abs(runner.points.pelvis.x - stopX).toFixed(3)}px)`
    );
    assert.ok(paint.y - runner.points.lKnee.y >= 14, `${role} must not kneel after stopping`);
  }
});

test('holding Jump continuously executes one bounded jump and always returns to ground across all characters and corners', () => {
  const baseWorld = createDesktopWorld(1440, 900);
  openAppFromStickman(baseWorld, 'paint');
  openAppFromStickman(baseWorld, 'notepad');
  for (let i = 0; i < 35; i++) stepDesktopWorld(baseWorld, 1 / 60);
  const floorY = baseWorld.height - TASKBAR_HEIGHT;
  const paint = baseWorld.apps.find((a) => a.id === 'paint')!.currentRect;

  // 1. Hold jumpHeld=true from floor, window top, and under window corner across Orange, Blue, Fluid
  const testSpots = [
    { label: 'floor-idle', x: 1120, y: floorY, left: false, right: false },
    { label: 'paint-corner-under', x: paint.x - 16, y: floorY, left: false, right: true },
    { label: 'paint-top', x: paint.x + paint.width * 0.5, y: paint.y, left: false, right: false },
    { label: 'left-wall-climb-exhaust', x: 35, y: floorY, left: true, right: false },
    { label: 'right-wall-climb-exhaust', x: 1405, y: floorY, left: false, right: true },
  ];

  for (const spot of testSpots) {
    for (const kind of ['orange', 'blue', 'fluid'] as const) {
      const world = structuredClone(baseWorld);
      if (kind === 'fluid') {
        const f = createFluidStick(spot.x, spot.y);
        let minY = f.y;
        for (let t = 0; t < 240; t++) {
          stepFluidStick(
            f,
            world,
            {
              ...emptyInput(),
              left: spot.left,
              right: spot.right,
              jumpPressed: t === 0,
              jumpHeld: true,
            },
            1 / 60
          );
          minY = Math.min(minY, f.y);
        }
        assert.ok(spot.y - 36 - minY > 40, `fluid (${spot.label}) must actually jump upward`);
        assert.equal(
          f.grounded,
          true,
          `fluid (${spot.label}) stayed airborne/stuck while holding Jump (y=${f.y.toFixed(1)}, cling=${f.wallClingSide})`
        );
      } else {
        const s = createStickman(kind === 'orange' ? 'player' : 'partner', spot.x, spot.y);
        const startPelvisY = s.points.pelvis.y;
        let minPelvisY = startPelvisY;
        for (let t = 0; t < 240; t++) {
          stepStickmanPhysics(
            s,
            world,
            {
              ...emptyInput(),
              left: spot.left,
              right: spot.right,
              jumpPressed: t === 0,
              jumpHeld: true,
            },
            1 / 60
          );
          minPelvisY = Math.min(minPelvisY, s.points.pelvis.y);
        }
        assert.ok(startPelvisY - minPelvisY > 50, `${kind} (${spot.label}) must jump upward`);
        assert.equal(
          s.grounded,
          true,
          `${kind} (${spot.label}) stayed airborne/stuck while holding Jump (py=${s.points.pelvis.y.toFixed(1)}, cling=${s.wallClingSide})`
        );
        assert.equal(s.wallClingSide, 0, `${kind} (${spot.label}) must exhaust wall cling and land`);
      }
    }
  }
});

test('all characters wait 0.5s after stopping then settle into Alan Becker upright posture with natural arms', () => {
  const dt = 1 / 60;
  const world = createDesktopWorld(1280, 760);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, dt);
  const floorY = world.height - TASKBAR_HEIGHT;
  const paint = world.apps.find((a) => a.id === 'paint')!;

  const assertCanonIdle = (label: string, s: ReturnType<typeof createStickman>, surfY: number) => {
    const p = s.points;
    const px = p.pelvis.x;
    const py = p.pelvis.y;
    const f = s.facing;
    assert.equal(s.pose, 'idle', `${label}: must enter idle pose`);
    assert.equal(s.grounded, true, `${label}: must be grounded`);
    assert.ok(s.idleSettleTimer >= 0.75, `${label}: settle timer should pass 0.5s+blend (${s.idleSettleTimer.toFixed(2)})`);
    assert.ok(Math.abs(p.head.x - px) < 1.2, `${label}: head centered above pelvis (dx=${(p.head.x - px).toFixed(2)})`);
    assert.ok(py - p.head.y >= 37 && py - p.head.y <= 40, `${label}: spine upright (head-pelvis dy=${(py - p.head.y).toFixed(2)})`);
    assert.ok(surfY - py >= 38.5 && surfY - py <= 41.5, `${label}: pelvis at normal height (${(surfY - py).toFixed(2)})`);
    assert.ok((p.rFoot.x - p.lFoot.x) * f >= 7, `${label}: feet un-crossed & staggered`);
    assert.ok(Math.abs((surfY - p.lFoot.y) - 4.5) < 1.2 && Math.abs((surfY - p.rFoot.y) - 4.5) < 1.2, `${label}: both feet planted on surface`);
    assert.ok((p.rKnee.x - p.lKnee.x) * f >= 3, `${label}: knees un-crossed and upright`);
    assert.ok(Math.abs(p.lHand.y - p.rHand.y) < 1.8, `${label}: hands at matching resting height`);
    assert.ok(
      (p.rHand.x - p.lHand.x) * f >= 6 && (p.rHand.x - p.lHand.x) * f <= 12,
      `${label}: hands hang naturally at sides (span=${((p.rHand.x - p.lHand.x) * f).toFixed(2)})`
    );
    // Neither arm may stick backward behind the body
    assert.ok(
      (px - p.lHand.x) * f <= 4.2 && (px - p.lElbow.x) * f <= 5.2,
      `${label}: back arm must hang beside torso, not pull behind back (handBack=${((px - p.lHand.x) * f).toFixed(2)}, elbowBack=${((px - p.lElbow.x) * f).toFixed(2)})`
    );
    assert.ok(
      (px - p.rHand.x) * f <= 4.2 && (px - p.rElbow.x) * f <= 5.2,
      `${label}: front arm must hang beside torso, not pull behind back`
    );
  };

  for (const role of ['player', 'partner'] as const) {
    // 1. Mid-stride run stop: verify 0.5s wait BEFORE adjusting posture, then smooth Alan Becker settle
    for (const runFrames of [22, 26]) {
      const s = createStickman(role, 500, floorY);
      for (let i = 0; i < runFrames; i++) stepStickmanPhysics(s, world, { ...emptyInput(), right: true }, dt);
      // 18 frames (0.30s) after releasing keys: still within 0.5s delay window
      for (let i = 0; i < 18; i++) stepStickmanPhysics(s, world, emptyInput(), dt);
      assert.ok(
        s.idleSettleTimer < 0.5,
        `${role}-run-${runFrames}f: must still wait inside 0.5s delay at 0.30s (timer=${s.idleSettleTimer.toFixed(2)})`
      );
      assert.ok(floorY - s.points.lKnee.y >= 12.5, `${role}-run-${runFrames}f: must not kneel while waiting`);
      // Advance remaining frames to pass 0.5s wait + 0.25s settle blend
      for (let i = 0; i < 48; i++) stepStickmanPhysics(s, world, emptyInput(), dt);
      assertCanonIdle(`${role}-run-${runFrames}f`, s, floorY);
    }

    // 2. 3-hit unarmed combo recovery (after 0.5s rest delay)
    const fighter = createStickman(role, 500, floorY);
    for (let c = 0; c < 3; c++) {
      stepStickmanPhysics(fighter, world, { ...emptyInput(), attackPressed: true }, dt);
      for (let i = 0; i < 18; i++) stepStickmanPhysics(fighter, world, emptyInput(), dt);
    }
    for (let i = 0; i < 60; i++) stepStickmanPhysics(fighter, world, emptyInput(), dt);
    assertCanonIdle(`${role}-combo`, fighter, floorY);

    // 3. Upside-down cursor drop recovery (after 0.5s rest delay)
    const dropped = createStickman(role, 500, floorY);
    dropped.cursorGrabbed = true;
    for (let i = 0; i < 40; i++) stepStickmanPhysics(dropped, world, emptyInput(), dt);
    dropped.cursorGrabbed = false;
    for (let i = 0; i < 65; i++) stepStickmanPhysics(dropped, world, emptyInput(), dt);
    assertCanonIdle(`${role}-upside-down-drop`, dropped, floorY);

    // 4. Bending interact reach on Paint window top (after 0.5s rest delay)
    const interacter = createStickman(role, paint.currentRect.x + paint.currentRect.width * 0.5, paint.currentRect.y);
    interacter.interactReach = {
      active: true,
      limb: 'hand',
      side: 'right',
      targetX: paint.closeButtonRect.x + 12,
      targetY: paint.closeButtonRect.y + 12,
      elapsed: 0,
      duration: 0.32,
      triggered: false,
      targetKind: 'close',
      appId: 'paint',
    };
    for (let i = 0; i < 80; i++) stepStickmanPhysics(interacter, world, emptyInput(), dt);
    assertCanonIdle(`${role}-paint-interact`, interacter, paint.currentRect.y);
  }

  // 5. Fluid Stick waits 0.5s after stopping, then settles cleanly to exact neutral
  const fluid = createFluidStick(500, floorY);
  for (let i = 0; i < 25; i++) stepFluidStick(fluid, world, { ...emptyInput(), right: true }, dt);
  stepFluidStick(fluid, world, { ...emptyInput(), attackPressed: true }, dt);
  for (let i = 0; i < 32; i++) stepFluidStick(fluid, world, emptyInput(), dt);
  assert.ok(fluid.idleSettleTimer < 0.5, `fluid must wait 0.5s before settling (timer=${fluid.idleSettleTimer.toFixed(2)})`);
  for (let i = 0; i < 48; i++) stepFluidStick(fluid, world, emptyInput(), dt);
  assert.equal(fluid.grounded, true);
  assert.ok(fluid.idleSettleTimer >= 0.75);
  assert.equal(fluid.vx, 0);
  assert.equal(fluid.leanAngle, 0);
  assert.equal(fluid.headLagX, 0);
  assert.equal(fluid.armLagX, 0);
  assert.equal(fluid.squashX, 1);
  assert.equal(fluid.squashY, 1);
});

test('normal landing stays upright while high fall lies flat on ground then stands up step-by-step', () => {
  const dt = 1 / 60;
  const world = createDesktopWorld(1280, 760);
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. Normal jump height (< 205px) never triggers lie-down and stays upright without arm-raising bounce
  for (const role of ['player', 'partner'] as const) {
    const s = createStickman(role, 500, floorY - 140);
    s.grounded = false;
    let landedFrame = -1;
    for (let i = 0; i < 120; i++) {
      stepStickmanPhysics(s, world, emptyInput(), dt);
      if (s.grounded && landedFrame < 0) landedFrame = i;
      if (landedFrame >= 0 && i >= landedFrame + 4) {
        const p = s.points;
        const headDxFromPelvis = (p.head.x - p.pelvis.x) * s.facing;
        assert.equal(s.highFallTimer, 0, `${role}: normal 140px drop must not trigger highFallTimer`);
        assert.ok(
          headDxFromPelvis >= -4.5,
          `${role} frame ${i}: head leaned backward after normal landing (dx=${headDxFromPelvis.toFixed(2)})`
        );
        assert.ok(
          p.pelvis.y - p.head.y >= 32,
          `${role} frame ${i}: head dropped/collapsed after normal landing (dy=${(p.pelvis.y - p.head.y).toFixed(2)})`
        );
        if (i >= landedFrame + 8) {
          assert.ok(
            p.lHand.y >= p.chest.y + 4 && p.rHand.y >= p.chest.y + 4,
            `${role} frame ${i}: hands rose up after normal landing`
          );
        }
      }
    }
    assert.ok(landedFrame >= 0, `${role} must land`);
  }

  // 2. High fall (>= 205px) lies flat on the ground, then pushes up and stands upright smoothly
  for (const role of ['player', 'partner'] as const) {
    const s = createStickman(role, 500, floorY - 320);
    s.grounded = false;
    let landedFrame = -1;
    let minPelvisHeightDuringLie = Infinity;
    for (let i = 0; i < 140; i++) {
      stepStickmanPhysics(s, world, emptyInput(), dt);
      if (s.grounded && landedFrame < 0) {
        landedFrame = i;
        assert.ok(s.highFallTimer > 0.9, `${role}: high fall must trigger highFallTimer (${s.highFallTimer})`);
      }
      if (landedFrame >= 0 && i >= landedFrame + 10 && i <= landedFrame + 24) {
        minPelvisHeightDuringLie = Math.min(minPelvisHeightDuringLie, floorY - s.points.pelvis.y);
      }
    }
    assert.ok(landedFrame >= 0, `${role} must land from high fall`);
    assert.ok(
      minPelvisHeightDuringLie < 18,
      `${role} should lie flat close to ground during high-fall impact (minHeight=${minPelvisHeightDuringLie.toFixed(1)})`
    );
    assert.equal(s.highFallTimer, 0, `${role} must finish stand-up animation`);
    assert.ok(floorY - s.points.pelvis.y >= 38, `${role} must stand upright again after high-fall recovery`);
  }

  // 3. Fluid Stick high-fall trigger & recovery
  const fluid = createFluidStick(500, floorY - 320);
  fluid.grounded = false;
  fluid.fallPeakY = fluid.y;
  let fluidTriggered = false;
  for (let i = 0; i < 140; i++) {
    stepFluidStick(fluid, world, emptyInput(), dt);
    if (fluid.highFallTimer > 0.9) fluidTriggered = true;
  }
  assert.equal(fluidTriggered, true, 'fluid must trigger highFallTimer after high drop');
  assert.equal(fluid.highFallTimer, 0, 'fluid must complete stand-up animation');
  assert.equal(fluid.grounded, true);
  assert.equal(fluid.y, floorY - (FLUID_STICK_CONFIG.thighLen + FLUID_STICK_CONFIG.shinLen));
});

test('pressing Minimize (-) slightly offset on top of a window causes zero horizontal sliding', () => {
  const dt = 1 / 60;
  for (const role of ['player', 'partner'] as const) {
    const world = createDesktopWorld(1280, 760);
    openAppFromStickman(world, 'paint');
    for (let i = 0; i < 35; i++) stepDesktopWorld(world, dt);

    const paint = world.apps.find((a) => a.id === 'paint')!;
    const minCenterX = paint.minimizeButtonRect.x + paint.minimizeButtonRect.width * 0.5;
    const minCenterY = paint.minimizeButtonRect.y + paint.minimizeButtonRect.height * 0.5;
    // Stand slightly to the left of the Minimize (-) button on top of the window
    const offsetX = minCenterX - 30;
    const s = createStickman(role, offsetX, paint.currentRect.y);
    for (let i = 0; i < 10; i++) stepStickmanPhysics(s, world, emptyInput(), dt);

    const startX = s.points.pelvis.x;
    let maxDrift = 0;
    s.interactReach = {
      active: true,
      limb: 'hand',
      side: 'right',
      targetX: minCenterX,
      targetY: minCenterY,
      elapsed: 0,
      duration: 0.3,
      triggered: false,
      targetKind: 'minimize',
      appId: 'paint',
    };

    for (let i = 0; i < 90; i++) {
      stepDesktopWorld(world, dt);
      if (s.interactReach && !s.interactReach.triggered && s.interactReach.elapsed >= s.interactReach.duration * 0.42) {
        s.interactReach.triggered = true;
        paint.status = 'minimizing';
      }
      stepStickmanPhysics(s, world, emptyInput(), dt);
      maxDrift = Math.max(maxDrift, Math.abs(s.points.pelvis.x - startX));
    }

    assert.equal(paint.status, 'minimized', `${role}: paint window should finish minimizing`);
    assert.ok(
      maxDrift < 1.0,
      `${role}: must not slide horizontally when pressing Minimize offset from button (maxDrift=${maxDrift.toFixed(3)}px)`
    );
  }
});

test('cursor-drawn enemy jumps near a window edge and climbs onto its top surface with animation', () => {
  const dt = 1 / 60;
  const world = createDesktopWorld(1280, 760);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, dt);

  const floorY = world.height - TASKBAR_HEIGHT;
  const paint = world.apps.find((a) => a.id === 'paint')!;
  // Position window top at reachable jump height above floor (155px above floorY)
  const reachWinTopY = floorY - 155;
  paint.currentRect.y = reachWinTopY;
  paint.targetRect.y = reachWinTopY;
  paint.currentRect.x = 560;
  paint.targetRect.x = 560;
  paint.currentRect.width = 420;
  paint.currentRect.height = 140;

  // Player stands on top of the window to lure the drawn enemy upward
  const player = createStickman('player', paint.currentRect.x + 180, reachWinTopY);
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'stalk';
  cursor.decisionCooldown = 99;

  const creature = createSketchCreatureInPaint(paint, 'blackSwordsman');
  for (let s = 0; s < creature.steps.length; s++) {
    finalizeCreatureStep(creature, s);
  }
  creature.completedSteps = creature.steps.length;
  awakenDrawnCreature(creature, player);

  // Place completed Black Swordsman on the floor right beside the window's left edge
  const startX = paint.currentRect.x - 42;
  const footOffset = 35.5;
  const shiftDx = startX - creature.points[0].x;
  const shiftDy = floorY - footOffset - creature.points[0].y;
  for (const pt of creature.points) {
    pt.x += shiftDx;
    pt.y += shiftDy;
    pt.prevX = pt.x;
    pt.prevY = pt.y;
  }
  creature.grounded = true;
  creature.hopCooldown = 0;

  const creatures = [creature];
  let sawClimbAnimation = false;
  for (let i = 0; i < 160; i++) {
    stepCursorAndCreatures(cursor, creatures, world, player, dt);
    if (creature.ledgeClimbTimer > 0) {
      sawClimbAnimation = true;
    }
  }

  assert.equal(sawClimbAnimation, true, 'drawn enemy must trigger animated window ledge climb when jumping near top');
  assert.equal(creature.ledgeClimbTimer, 0, 'drawn enemy must finish ledge climb animation');
  assert.equal(creature.grounded, true, 'drawn enemy must stand grounded on window after climbing');
  const coreY = creature.points[0].y;
  assert.ok(
    creature.points[0].x > paint.currentRect.x && creature.points[0].x < paint.currentRect.x + paint.currentRect.width,
    `drawn enemy must move onto window top surface (x=${creature.points[0].x.toFixed(1)}, winLeft=${paint.currentRect.x})`
  );
  assert.ok(
    Math.abs(coreY + footOffset - reachWinTopY) < 2.0,
    `drawn enemy feet must stand on window top Y (${(coreY + footOffset).toFixed(1)} vs ${reachWinTopY})`
  );
});


