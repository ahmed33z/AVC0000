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
import {
  cloneDefaultControls,
  createDefaultGameSettings,
  formatKeyCode,
  isControlActionActive,
  shouldAllowAttackButtonSwordThrow,
} from './settings';
import { InputState } from './types';

function emptyInput(): InputState {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    downPressed: false,
    jumpPressed: false,
    jumpHeld: false,
    dashPressed: false,
    attackPressed: false,
    interactPressed: false,
    pickThrowPressed: false,
    coopPressed: false,
  };
}

test('Red character is an exact copy of Orange with red colors and a solid filled head', () => {
  const worldA = createDesktopWorld(1280, 720);
  const worldB = createDesktopWorld(1280, 720);
  const floorY = 720 - TASKBAR_HEIGHT;

  const orange = createStickman('player', 320, floorY);
  const red = createStickman('red', 320, floorY);

  assert.equal(orange.hollowHead, true);
  assert.equal(red.hollowHead, false, 'Red stickman must render a solid filled head');
  assert.equal(red.color, '#EF4444');
  assert.equal(red.accentColor, '#FEE2E2');
  assert.equal(red.constraints.length, orange.constraints.length);
  assert.equal(red.points.head.radius, orange.points.head.radius);

  // Verify identical run + jump + co-op boost mechanics between Orange and Red
  const oEvents = stepStickmanPhysics(
    orange,
    worldA,
    { ...emptyInput(), coopPressed: true },
    1 / 60
  );
  const rEvents = stepStickmanPhysics(
    red,
    worldB,
    { ...emptyInput(), coopPressed: true },
    1 / 60
  );
  assert.equal(oEvents.coopLaunched, true);
  assert.equal(rEvents.coopLaunched, true, 'Red must support co-op boost identically to Orange');

  for (let i = 0; i < 15; i++) {
    stepStickmanPhysics(orange, worldA, { ...emptyInput(), right: true }, 1 / 60);
    stepStickmanPhysics(red, worldB, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.ok(
    Math.abs(red.points.pelvis.x - orange.points.pelvis.x) < 0.01 &&
      Math.abs(red.points.pelvis.y - orange.points.pelvis.y) < 0.01,
    'Red physics trajectory must match Orange identically'
  );
});

test('Pressing Down while wall-clinging smoothly releases Stickman off the wall without snapping or re-clinging', () => {
  const world = createDesktopWorld(1280, 720);
  const browser = world.apps.find((a) => a.id === 'browser')!;
  openAppFromStickman(world, browser.id);
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const floorY = 720 - TASKBAR_HEIGHT;
  const wallX = browser.currentRect.x;
  const wallMidY = browser.currentRect.y + browser.currentRect.height * 0.52;

  const stickman = createStickman('red', wallX - 18, wallMidY + 40);
  stickman.grounded = false;
  for (const k of Object.keys(stickman.points) as Array<keyof typeof stickman.points>) {
    const pt = stickman.points[k];
    pt.y -= floorY - 4.5 - (wallMidY + 40);
    pt.prevY = pt.y;
  }

  // Attach to left outer wall of browser window by moving right toward it
  for (let i = 0; i < 25; i++) {
    stepStickmanPhysics(stickman, world, { ...emptyInput(), right: true }, 1 / 60);
    if (stickman.wallClingSide === 1) break;
  }
  assert.equal(stickman.wallClingSide, 1, 'Precondition: Stickman must be clinging to right wall');

  // Press Down to initiate smooth release
  stepStickmanPhysics(
    stickman,
    world,
    { ...emptyInput(), right: true, down: true, downPressed: true },
    1 / 60
  );
  assert.ok(
    (stickman.wallReleaseTimer ?? 0) > 0,
    'Pressing Down while wall-clinging must initiate smooth wallReleaseTimer'
  );
  assert.equal(stickman.wallClingSide, 1, 'Should transition smoothly during release window rather than snapping');

  // Advance through release duration while holding Down
  const releaseStartY = stickman.points.pelvis.y;
  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(stickman, world, { ...emptyInput(), right: true, down: true }, 1 / 60);
  }

  assert.equal(stickman.wallClingSide, 0, 'Stickman must detach smoothly once release finishes');
  assert.equal(stickman.wallExhaustedSide, 0, 'Manual Down drop should not permanently exhaust wall');
  assert.ok(
    stickman.points.pelvis.y > releaseStartY + 12,
    'Stickman must drop downward smoothly after releasing wall-cling'
  );
});

test('Pressing Down while wall-clinging smoothly releases FluidStick off the wall without exhausting wall', () => {
  const world = createDesktopWorld(1280, 720);
  const browser = world.apps.find((a) => a.id === 'browser')!;
  openAppFromStickman(world, browser.id);
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const wallX = browser.currentRect.x;
  const wallMidY = browser.currentRect.y + browser.currentRect.height * 0.5;
  const fluid = createFluidStick(wallX - 18, wallMidY + 35);
  fluid.grounded = false;
  fluid.y = wallMidY;
  fluid.vy = 20;

  for (let i = 0; i < 25; i++) {
    stepFluidStick(fluid, world, { ...emptyInput(), right: true }, 1 / 60);
    if (fluid.wallClingSide === 1) break;
  }
  assert.equal(fluid.wallClingSide, 1, 'Precondition: FluidStick must be clinging to wall');

  stepFluidStick(
    fluid,
    world,
    { ...emptyInput(), right: true, down: true, downPressed: true },
    1 / 60
  );
  assert.ok(fluid.wallReleaseTimer > 0, 'FluidStick must start smooth release animation on Down');
  assert.equal(fluid.wallReleaseFromDown, true);

  const startY = fluid.y;
  for (let i = 0; i < 30; i++) {
    stepFluidStick(fluid, world, { ...emptyInput(), right: true, down: true }, 1 / 60);
  }
  assert.equal(fluid.wallClingSide, 0, 'FluidStick must detach cleanly after release');
  assert.equal(fluid.wallExhaustedSide, 0, 'Manual Down drop must not mark wall exhausted');
  assert.ok(fluid.y > startY + 20, 'FluidStick must drop smoothly downward');
});

test('Settings support remapping controls, restoring defaults, and toggling Attack-button sword throw', () => {
  const settings = createDefaultGameSettings();
  assert.equal(shouldAllowAttackButtonSwordThrow(settings.mechanics), true);

  settings.mechanics.allowAttackButtonSwordThrow = false;
  assert.equal(shouldAllowAttackButtonSwordThrow(settings.mechanics), false);

  // Remap attack to KeyU and verify lookup + reset
  settings.controls.attack = ['KeyU'];
  assert.equal(isControlActionActive(new Set(['KeyU']), settings.controls, 'attack'), true);
  assert.equal(isControlActionActive(new Set(['KeyF']), settings.controls, 'attack'), false);

  settings.controls = cloneDefaultControls();
  assert.equal(isControlActionActive(new Set(['KeyF']), settings.controls, 'attack'), true);
  assert.equal(formatKeyCode('ArrowLeft'), '←');
  assert.equal(formatKeyCode('KeyG'), 'G');
});
