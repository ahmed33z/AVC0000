import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bringWindowToFront,
  closeAppFromStickman,
  createDesktopWorld,
  minimizeAppFromStickman,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  toggleMaximizeAppFromStickman,
} from './desktopState';
import {
  awakenDrawnCreature,
  createCursorEnemy,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
  stepCursorAndCreatures,
} from './cursorAi';
import { createStickman } from './physics';
import { INNER_FLOOR_INSET } from './windowLayers';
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

test('Drawn swordsman defeated by melee inside a window drops sword in place onto window inner floor', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  paint.dragOffsetY -= 130;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  const r = paint.currentRect;
  const innerFloorY = r.y + r.height - INNER_FLOOR_INSET;
  // Place enemy near right inner side to ensure side walls never eject the dropped sword
  const enemyX = r.x + r.width - 24;
  const player = createStickman('player', enemyX - 28, innerFloorY);
  player.facing = 1;
  player.insideWindowId = 'paint';
  player.standingSurface = { appId: 'paint', kind: 'inner', surfaceY: innerFloorY };
  player.attackTimer = 0.16;

  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'stalk';

  const creature = createAwakeDrawnSwordsman(paint, player, enemyX, innerFloorY - 35.5);
  creature.hp = 10;
  creature.hitFlash = 0;
  creature.insideWindowId = 'paint';
  creature.standingSurface = { appId: 'paint', kind: 'inner', surfaceY: innerFloorY };
  creature.grounded = true;
  const creatures: DrawnCreatureState[] = [creature];

  const ev = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  assert.equal(ev.creatureDispelled, true);
  assert.equal(creatures.length, 0);
  assert.equal(cursor.droppedSwords.length, 1);

  const sw = cursor.droppedSwords[0];
  assert.equal(sw.vx, 0, 'Dropped sword must spawn with zero horizontal drift so it stays in place');
  assert.equal(sw.insideWindowId, 'paint', 'Sword dropped inside Paint must keep insideWindowId = paint');
  assert.ok(sw.x >= r.x && sw.x <= r.x + r.width, 'Dropped sword X must remain inside window bounds');
  assert.ok(sw.y >= r.y && sw.y <= r.y + r.height, 'Dropped sword Y must remain inside window bounds');

  // Step physics until sword lands on Paint's inner floor
  player.attackTimer = 0;
  for (let i = 0; i < 60; i++) {
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
    assert.ok(sw.x >= r.x + 4 && sw.x <= r.x + r.width - 4, 'Dropped sword must never eject outside window side wall');
  }

  assert.equal(sw.grounded, true);
  assert.equal(sw.insideWindowId, 'paint');
  assert.equal(sw.restingAppId, 'paint');
  assert.equal(sw.restingSurfaceKind, 'inner');
  assert.ok(Math.abs(sw.y - (innerFloorY - 4)) <= 1.5, `Expected sword on inner floor (${innerFloorY - 4}), got ${sw.y}`);

  // Player inside Paint can pick up the dropped sword cleanly
  player.points.pelvis.x = sw.x;
  player.points.pelvis.y = innerFloorY - 36;
  player.points.lFoot.x = sw.x - 4;
  player.points.rFoot.x = sw.x + 4;
  player.points.lFoot.y = innerFloorY;
  player.points.rFoot.y = innerFloorY;
  stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, { pressed: true }, [], player);
  assert.ok(player.swordPickupReach?.active, 'Stickman inside Paint should initiate pickup of sword dropped inside Paint');
});

test('Drawn swordsman defeated by thrown sword while airborne inside window drops sword in place on inner floor', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const browser = world.apps.find((a) => a.id === 'browser')!;
  browser.dragOffsetY -= 140;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  const r = browser.currentRect;
  const innerFloorY = r.y + r.height - INNER_FLOOR_INSET;
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 100, floorY);
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'stalk';

  // Creature is airborne mid-jump inside Browser with insideWindowId cleared temporarily
  const creatureX = r.x + r.width * 0.45;
  const creatureY = r.y + r.height * 0.55;
  const creature = createAwakeDrawnSwordsman(browser, player, creatureX, creatureY);
  creature.hp = 20;
  creature.grounded = false;
  creature.insideWindowId = null;
  creature.standingSurface = null;
  const creatures: DrawnCreatureState[] = [creature];

  // Player's thrown sword hits the creature inside Browser
  cursor.droppedSwords = [
    {
      id: 9101,
      x: creatureX - 10,
      y: creatureY,
      vx: 630,
      vy: 0,
      angle: 0,
      length: 34,
      grounded: false,
      glowPhase: 0,
      thrownByPlayer: true,
      bypassBarriers: true,
      hitCooldown: 0,
    },
  ];

  const ev = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  assert.equal(ev.creatureDispelled, true);
  assert.equal(creatures.length, 0);

  // Filter for the enemy-dropped sword (not the thrown bypass sword)
  const dropped = cursor.droppedSwords.find((s) => s.id !== 9101);
  assert.ok(dropped, 'Enemy must drop its sword on death from thrown sword');
  assert.equal(dropped.vx, 0);
  assert.equal(dropped.insideWindowId, 'browser', 'Airborne enemy inside Browser must drop sword with insideWindowId = browser');
  assert.ok(Math.abs(dropped.x - creatureX) <= 2, 'Dropped sword must spawn directly at enemy X');

  for (let i = 0; i < 80; i++) {
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  }
  assert.equal(dropped.grounded, true);
  assert.equal(dropped.insideWindowId, 'browser');
  assert.equal(dropped.restingAppId, 'browser');
  assert.equal(dropped.restingSurfaceKind, 'inner');
  assert.ok(Math.abs(dropped.y - (innerFloorY - 4)) <= 1.5);
});

test('Drawn swordsman defeated on window top surface or desktop floor drops sword in place onto that surface', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const browser = world.apps.find((a) => a.id === 'browser')!;
  const br = browser.currentRect;
  const floorY = world.height - TASKBAR_HEIGHT;

  // Case A: Enemy standing on Browser top surface
  const topPlayer = createStickman('player', br.x + br.width * 0.4, br.y);
  topPlayer.facing = 1;
  topPlayer.standingSurface = { appId: 'browser', kind: 'top', surfaceY: br.y };
  topPlayer.attackTimer = 0.16;

  const cursorA = createCursorEnemy(world.width, world.height);
  const topEnemyX = topPlayer.points.pelvis.x + 26;
  const topCreature = createAwakeDrawnSwordsman(browser, topPlayer, topEnemyX, br.y - 35.5);
  topCreature.hp = 10;
  topCreature.hitFlash = 0;
  topCreature.grounded = true;
  topCreature.insideWindowId = null;
  topCreature.standingSurface = { appId: 'browser', kind: 'top', surfaceY: br.y };
  const creaturesA: DrawnCreatureState[] = [topCreature];

  stepCursorAndCreatures(cursorA, creaturesA, world, topPlayer, 1 / 60, false, [], topPlayer);
  assert.equal(cursorA.droppedSwords.length, 1);
  const topSword = cursorA.droppedSwords[0];
  assert.equal(topSword.insideWindowId, null);
  assert.equal(topSword.vx, 0);

  topPlayer.attackTimer = 0;
  for (let i = 0; i < 60; i++) {
    stepCursorAndCreatures(cursorA, creaturesA, world, topPlayer, 1 / 60, false, [], topPlayer);
  }
  assert.equal(topSword.grounded, true);
  assert.equal(topSword.restingAppId, 'browser');
  assert.equal(topSword.restingSurfaceKind, 'top');
  assert.ok(Math.abs(topSword.y - (br.y - 4)) <= 1.5);
  assert.ok(Math.abs(topSword.x - topEnemyX) <= 2);

  // Case B: Enemy standing on desktop floor
  const floorPlayer = createStickman('player', 180, floorY);
  floorPlayer.facing = 1;
  floorPlayer.attackTimer = 0.16;

  const cursorB = createCursorEnemy(world.width, world.height);
  const floorEnemyX = 205;
  const floorCreature = createAwakeDrawnSwordsman(browser, floorPlayer, floorEnemyX, floorY - 35.5);
  floorCreature.hp = 10;
  floorCreature.hitFlash = 0;
  floorCreature.grounded = true;
  floorCreature.insideWindowId = null;
  floorCreature.standingSurface = null;
  const creaturesB: DrawnCreatureState[] = [floorCreature];

  stepCursorAndCreatures(cursorB, creaturesB, world, floorPlayer, 1 / 60, false, [], floorPlayer);
  assert.equal(cursorB.droppedSwords.length, 1);
  const floorSword = cursorB.droppedSwords[0];
  assert.equal(floorSword.vx, 0);
  floorPlayer.attackTimer = 0;
  for (let i = 0; i < 60; i++) {
    stepCursorAndCreatures(cursorB, creaturesB, world, floorPlayer, 1 / 60, false, [], floorPlayer);
  }
  assert.equal(floorSword.grounded, true);
  assert.equal(floorSword.insideWindowId, null);
  assert.equal(floorSword.restingAppId, null);
  assert.ok(Math.abs(floorSword.y - (floorY - 4)) <= 1.5);
  assert.ok(Math.abs(floorSword.x - floorEnemyX) <= 2);
});

test('Window-rested dropped sword tracks window movement, ignores occluded pickup from outside, and falls to desktop when window closes/minimizes', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  paint.dragOffsetY -= 140;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  const r = paint.currentRect;
  const innerFloorY = r.y + r.height - INNER_FLOOR_INSET;
  const floorY = world.height - TASKBAR_HEIGHT;
  const enemyX = r.x + r.width * 0.5;

  const player = createStickman('player', enemyX - 24, innerFloorY);
  player.facing = 1;
  player.insideWindowId = 'paint';
  player.standingSurface = { appId: 'paint', kind: 'inner', surfaceY: innerFloorY };
  player.attackTimer = 0.16;

  const cursor = createCursorEnemy(world.width, world.height);
  const creature = createAwakeDrawnSwordsman(paint, player, enemyX, innerFloorY - 35.5);
  creature.hp = 10;
  creature.hitFlash = 0;
  creature.insideWindowId = 'paint';
  creature.standingSurface = { appId: 'paint', kind: 'inner', surfaceY: innerFloorY };
  creature.grounded = true;
  const creatures: DrawnCreatureState[] = [creature];

  stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  player.attackTimer = 0;
  for (let i = 0; i < 50; i++) {
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  }
  const sw = cursor.droppedSwords[0];
  assert.equal(sw.grounded, true);
  assert.equal(sw.restingAppId, 'paint');

  // 1. Moving Paint moves the grounded inner sword along with it
  const prevSwX = sw.x;
  const prevSwY = sw.y;
  paint.pushOffsetX += 45;
  paint.dragOffsetY += 22;
  stepDesktopWorld(world, 1 / 60);
  stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  assert.ok(Math.abs((sw.x - prevSwX) - 45) <= 2, 'Resting sword must track window horizontal movement');
  assert.ok(Math.abs((sw.y - prevSwY) - 22) <= 2, 'Resting sword must track window vertical movement');

  // 2. Occluded back window blocks pickup from an outside stickman
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  toggleMaximizeAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  bringWindowToFront(world, 'browser');

  const outsidePlayer = createStickman('player', sw.x, sw.y);
  outsidePlayer.insideWindowId = 'browser';
  stepCursorAndCreatures(cursor, creatures, world, outsidePlayer, 1 / 60, { pressed: true }, [], outsidePlayer);
  assert.equal(outsidePlayer.swordPickupReach, null, 'Stickman outside occluded back window must not pick up sword hidden inside it');

  // 3. Minimizing or closing Paint releases the sword and drops it onto the desktop floor
  assert.equal(minimizeAppFromStickman(world, 'paint'), true);
  for (let i = 0; i < 60; i++) {
    stepDesktopWorld(world, 1 / 60);
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  }
  assert.equal(sw.insideWindowId, null);
  assert.equal(sw.restingAppId, null);
  assert.equal(sw.grounded, true);
  assert.ok(Math.abs(sw.y - (floorY - 4)) <= 1.5, 'Sword must drop onto desktop floor after host window minimizes');

  // Also check closeAppFromStickman works identically
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const paint2 = world.apps.find((a) => a.id === 'paint')!;
  const r2 = paint2.currentRect;
  const innerY2 = r2.y + r2.height - INNER_FLOOR_INSET;
  sw.x = r2.x + r2.width * 0.5;
  sw.y = innerY2 - 4;
  sw.grounded = true;
  sw.insideWindowId = 'paint';
  sw.restingAppId = 'paint';
  sw.restingSurfaceKind = 'inner';
  sw.restingOffsetX = sw.x - r2.x;
  closeAppFromStickman(world, 'paint');
  for (let i = 0; i < 70; i++) {
    stepDesktopWorld(world, 1 / 60);
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  }
  assert.equal(sw.insideWindowId, null);
  assert.equal(sw.grounded, true);
  assert.ok(Math.abs(sw.y - (floorY - 4)) <= 1.5, 'Sword must drop onto desktop floor after host window closes');
});
