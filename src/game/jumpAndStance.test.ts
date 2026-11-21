import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDesktopWorld,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
} from './desktopState';
import { createFluidStick, stepFluidStick } from './fluidStick';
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
        for (let i = 0; i < 90; i++) stepStickmanPhysics(s, world, emptyInput(), 1 / 60);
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
