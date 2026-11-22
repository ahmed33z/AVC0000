import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDesktopWorld,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
} from './desktopState';
import {
  awakenDrawnCreature,
  createCursorEnemy,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
  stepCursorAndCreatures,
} from './cursorAi';
import { createStickman } from './physics';
import { DrawnCreatureState } from './types';

function createAwakeDrawnSwordsman(
  paintApp: ReturnType<typeof createDesktopWorld>['apps'][number],
  targetPlayer: ReturnType<typeof createStickman>,
  x?: number,
  y?: number
): DrawnCreatureState {
  const c = createSketchCreatureInPaint(paintApp, 'blackSwordsman');
  for (let s = 0; s < c.steps.length; s++) finalizeCreatureStep(c, s);
  c.completedSteps = c.steps.length;
  awakenDrawnCreature(c, targetPlayer);
  if (x !== undefined && y !== undefined) {
    const dx = x - c.points[0].x;
    const dy = y - c.points[0].y;
    for (const pt of c.points) {
      pt.x += dx;
      pt.y += dy;
      pt.prevX = pt.x;
      pt.prevY = pt.y;
    }
  }
  return c;
}

test('Cursor transforms into reaching Grab Hand (0 < grabReachProgress < 1) during grab approaches and closes to 1 on capture', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 640, floorY);
  const cursor = createCursorEnemy(world.width, world.height);

  // Far away -> pointer
  cursor.mode = 'grabApproach';
  cursor.x = 200;
  cursor.y = 200;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'pointer');
  assert.equal(cursor.grabReachProgress, 0);

  // Within reach band (< 175px) -> open/reaching grab hand
  cursor.x = player.points.lFoot.x - 110;
  cursor.y = player.points.lFoot.y - 20;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'grab');
  assert.ok(
    (cursor.grabReachProgress ?? 0) > 0 && (cursor.grabReachProgress ?? 1) < 0.9,
    `Expected partial reach progress while approaching, got ${cursor.grabReachProgress}`
  );

  // Also test binGrabApproach & distractedChase
  cursor.mode = 'binGrabApproach';
  cursor.x = player.points.pelvis.x - 95;
  cursor.y = player.points.pelvis.y - 10;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'grab');
  assert.ok((cursor.grabReachProgress ?? 0) > 0 && (cursor.grabReachProgress ?? 1) < 0.95);

  cursor.mode = 'distractedChase';
  cursor.distractedTargetId = 'player';
  cursor.x = player.points.pelvis.x - 120;
  cursor.y = player.points.pelvis.y - 10;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'grab');
  assert.ok((cursor.grabReachProgress ?? 0) > 0 && (cursor.grabReachProgress ?? 1) < 0.95);

  // Actively carrying -> closed fist (grabReachProgress === 1)
  cursor.mode = 'grabCarry';
  cursor.grabHoldTime = 0.05;
  player.cursorGrabbed = true;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'grab');
  assert.equal(cursor.grabReachProgress, 1);
});

test('Drawn entity awakened inside Paint lands directly on Paint inner floor first before descending', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  // Raise Paint higher so its inner floor has clear clearance above desktop floor
  paint.dragOffsetY -= 120;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  const floorY = world.height - TASKBAR_HEIGHT;
  // Place player far to the left on desktop floor so creature wants to chase out after landing
  const player = createStickman('player', 120, floorY);
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'drawing';

  const creature = createAwakeDrawnSwordsman(paint, player);
  const creatures: DrawnCreatureState[] = [creature];

  let landedOnPaintInner = false;
  for (let i = 0; i < 90; i++) {
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
    if (
      creature.grounded &&
      creature.standingSurface?.appId === 'paint' &&
      creature.standingSurface?.kind === 'inner'
    ) {
      landedOnPaintInner = true;
      assert.equal(
        creature.insideWindowId,
        'paint',
        'Drawn creature landing on Paint inner floor must have insideWindowId = paint'
      );
      break;
    }
  }

  assert.equal(
    landedOnPaintInner,
    true,
    'Drawn entity awakened inside Paint must land on Paint inner floor instead of falling outside first'
  );
});

test('Drawn entity supports full window traversal: dropping through inner floor, exiting horizontally, and entering another open window', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const browser = world.apps.find((a) => a.id === 'browser')!;
  paint.pushOffsetX = 320 - paint.currentRect.x;
  paint.dragOffsetY = 220 - paint.currentRect.y;
  browser.pushOffsetX = 820 - browser.currentRect.x;
  browser.dragOffsetY = (world.height - TASKBAR_HEIGHT - browser.currentRect.height - 135) - browser.currentRect.y;
  for (let i = 0; i < 5; i++) stepDesktopWorld(world, 1 / 60);

  const floorY = world.height - TASKBAR_HEIGHT;

  // Scenario A: Player stands directly underneath Paint on the desktop floor -> creature drops straight down through Paint inner floor
  const playerUnder = createStickman('player', paint.currentRect.x + paint.currentRect.width * 0.5, floorY);
  const cursorA = createCursorEnemy(world.width, world.height);
  cursorA.mode = 'drawing';
  const dropCreature = createAwakeDrawnSwordsman(paint, playerUnder);
  const listA: DrawnCreatureState[] = [dropCreature];

  let triggeredDropThrough = false;
  let reachedDesktopFloor = false;
  for (let i = 0; i < 200; i++) {
    stepCursorAndCreatures(cursorA, listA, world, playerUnder, 1 / 60, false, [], playerUnder);
    if ((dropCreature.dropThroughTimer ?? 0) > 0 && dropCreature.dropThroughAppId === 'paint') {
      triggeredDropThrough = true;
    }
    if (triggeredDropThrough && dropCreature.grounded && dropCreature.standingSurface === null) {
      reachedDesktopFloor = true;
      assert.equal(dropCreature.insideWindowId, null);
      break;
    }
  }
  assert.equal(triggeredDropThrough, true, 'Creature must drop through Paint inner floor when pursuing player below');
  assert.equal(reachedDesktopFloor, true, 'Creature dropping through Paint inner floor must land cleanly on desktop floor');

  // Scenario B: Creature starts on desktop outside Browser while player stands inside Browser's inner floor -> creature jumps/enters Browser and lands on Browser inner floor
  const browserInnerY = browser.currentRect.y + browser.currentRect.height - 3;
  const playerInsideBrowser = createStickman(
    'player',
    browser.currentRect.x + browser.currentRect.width * 0.5,
    browserInnerY
  );
  playerInsideBrowser.standingSurface = { appId: 'browser', kind: 'inner', surfaceY: browserInnerY };
  playerInsideBrowser.insideWindowId = 'browser';

  const cursorB = createCursorEnemy(world.width, world.height);
  cursorB.mode = 'drawing';
  const enterCreature = createAwakeDrawnSwordsman(
    paint,
    playerInsideBrowser,
    browser.currentRect.x - 45,
    floorY - 35.5
  );
  enterCreature.insideWindowId = null;
  enterCreature.standingSurface = null;
  enterCreature.grounded = true;
  const listB: DrawnCreatureState[] = [enterCreature];

  let enteredBrowserInner = false;
  for (let i = 0; i < 220; i++) {
    stepCursorAndCreatures(cursorB, listB, world, playerInsideBrowser, 1 / 60, false, [], playerInsideBrowser);
    const landedSurf = listB[0].standingSurface;
    if (
      enterCreature.grounded &&
      landedSurf?.appId === 'browser' &&
      landedSurf?.kind === 'inner'
    ) {
      enteredBrowserInner = true;
      assert.equal(enterCreature.insideWindowId, 'browser');
      break;
    }
  }
  assert.equal(enteredBrowserInner, true, 'Drawn creature must be able to enter an open window and stand on its inner floor');
});
