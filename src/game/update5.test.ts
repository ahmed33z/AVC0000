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
import { buildCreatureNavSurfaces, planCreatureRoute } from './creatureNav';
import { createFluidStick, stepFluidStick } from './fluidStick';
import { createStickman, stepStickmanPhysics } from './physics';
import { DrawnCreatureState, InputState } from './types';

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

function createAwakeSwordsman(
  paintApp: ReturnType<typeof createDesktopWorld>['apps'][number],
  targetPlayer: ReturnType<typeof createStickman>,
  x: number,
  y: number,
  hp = 60
): DrawnCreatureState {
  const c = createSketchCreatureInPaint(paintApp, 'blackSwordsman');
  for (let s = 0; s < c.steps.length; s++) finalizeCreatureStep(c, s);
  c.completedSteps = c.steps.length;
  awakenDrawnCreature(c, targetPlayer);
  c.hp = hp;
  c.maxHp = hp;
  const cx = c.points[0].x;
  const cy = c.points[0].y;
  const dx = x - cx;
  const dy = y - cy;
  for (const pt of c.points) {
    pt.x += dx;
    pt.y += dy;
    pt.prevX = pt.x;
    pt.prevY = pt.y;
  }
  return c;
}

test('New Req 1: Slowed hang/climb/drop transitions & rapid Jump mashing cannot chain-climb stacked windows instantly', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const browser = world.apps.find((a) => a.id === 'browser')!;
  // Position Browser right above Paint top bar so an instant-mash bug would jump straight onto Browser
  browser.pushOffsetX = paint.currentRect.x - browser.currentRect.x + 20;
  browser.dragOffsetY = paint.currentRect.y - (browser.currentRect.y + browser.currentRect.height) + 120;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  const cx = paint.currentRect.x + paint.currentRect.width * 0.5;
  const player = createStickman('player', cx, paint.currentRect.y);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);

  // Enter HANGING from above: deliberate 0.50s transition (not settled after only 12 frames)
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  assert.equal(player.hangState?.enterDuration, 0.5);
  for (let i = 0; i < 12; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.ok((player.hangState?.enterElapsed ?? 0) < (player.hangState?.enterDuration ?? 0));
  for (let i = 0; i < 22; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);

  // Mash Jump continuously every frame during pull-up (0.68s) + cooldown
  let startedPull = false;
  for (let i = 0; i < 38; i++) {
    stepStickmanPhysics(
      player,
      world,
      { ...emptyInput(), jumpPressed: true, jumpHeld: true },
      1 / 60
    );
    if (player.hangPullUpTimer > 0) startedPull = true;
    // Must NOT complete pull-up in under 0.55s (33 frames) or launch onto Browser mid-mash
    if (i < 33) {
      assert.ok(
        player.hangPullUpTimer > 0,
        `Pull-up must take deliberate weight and not finish instantly at frame ${i}`
      );
      assert.equal(player.jumpBufferTimer, 0, 'Rapid Jump taps during climb must not buffer a chain jump');
    }
  }
  assert.equal(startedPull, true);

  // Finish pull-up onto Paint top -> hangClimbCooldown prevents instant chain-jump on frame of completion
  for (let i = 0; i < 10; i++) {
    stepStickmanPhysics(
      player,
      world,
      { ...emptyInput(), jumpPressed: true, jumpHeld: true },
      1 / 60
    );
  }
  assert.equal(player.grounded, true, 'After deliberate pull-up, player stands on Paint top without instant chain-jump');
  assert.equal(player.standingSurface?.appId, 'paint');
  assert.ok((player.hangClimbCooldown ?? 0) > 0, 'Climb cooldown remains active right after pull-up');

  // Verify FluidStick also honors slowed hang/pull-up & hangClimbCooldown
  const fluid = createFluidStick(cx, paint.currentRect.y);
  for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  assert.equal(fluid.hangState?.enterDuration, 0.5);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);

  stepFluidStick(fluid, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  assert.equal(fluid.hangPullUpDuration, 0.68);
  for (let i = 0; i < 34; i++) {
    stepFluidStick(fluid, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
    assert.ok(fluid.hangPullUpTimer > 0, 'FluidStick pull-up cannot be skipped by jump mashing');
  }
});

test('New Req 2: Moving horizontally in HANGING with a sword alternates gripping hands cleanly (Stickman + FluidStick)', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const cx = paint.currentRect.x + paint.currentRect.width * 0.35;
  const topY = paint.currentRect.y;

  // 1. Stickman stationary one-handed hang -> moving alternates left <-> right grip smoothly
  const player = createStickman('player', cx, topY);
  player.hasSword = true;
  player.facing = 1;
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);

  assert.equal(player.hangState?.active, true);
  assert.equal(player.hangState?.gripHand, 'left', 'Stationary facing right holds bar with free left hand');
  assert.equal(player.activeSwordHand, 'right');

  const seenGripHands = new Set<string>();
  const seenSwordHands = new Set<string>();
  for (let i = 0; i < 65; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
    if (player.hangState?.gripHand) seenGripHands.add(player.hangState.gripHand);
    if (player.activeSwordHand) seenSwordHands.add(player.activeSwordHand);
    assert.equal(player.hangState?.active, true);
  }
  assert.equal(seenGripHands.has('left') && seenGripHands.has('right'), true, 'Stickman must alternate gripping hands while moving-hanging with sword');
  assert.equal(seenSwordHands.has('left') && seenSwordHands.has('right'), true, 'Sword must pass cleanly to the opposite non-gripping hand');

  // 2. FluidStick moving horizontally in HANGING with sword alternates gripHand too
  const fluid = createFluidStick(cx, topY);
  fluid.hasSword = true;
  fluid.facing = 1;
  for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);

  const fluidGripHands = new Set<string>();
  for (let i = 0; i < 65; i++) {
    stepFluidStick(fluid, world, { ...emptyInput(), right: true }, 1 / 60);
    if (fluid.hangState?.gripHand) fluidGripHands.add(fluid.hangState.gripHand);
    assert.equal(fluid.hangState?.active, true);
  }
  assert.equal(fluidGripHands.has('left') && fluidGripHands.has('right'), true, 'FluidStick must alternate gripping hands while moving-hanging with sword');
});

test('New Req 3: Sword throw works from inside a window, exits bounds, and closes X / hits enemies even after bouncing', () => {
  // Case A: Throw from INSIDE Paint exits cleanly outside Paint bounds (Stickman + Blue partner + FluidStick)
  {
    const world = createDesktopWorld(1280, 760);
    openAppFromStickman(world, 'paint');
    for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
    const paint = world.apps.find((a) => a.id === 'paint')!;
    const innerY = paint.currentRect.y + paint.currentRect.height - 3;

    const blue = createStickman('partner', paint.currentRect.x + paint.currentRect.width - 65, innerY);
    blue.hasSword = true;
    blue.facing = 1;
    for (let i = 0; i < 4; i++) stepStickmanPhysics(blue, world, emptyInput(), 1 / 60);
    assert.equal(blue.insideWindowId, 'paint');

    const cursor = createCursorEnemy(1280, 760);
    cursor.mode = 'stalk';
    cursor.x = 1200;
    cursor.y = innerY - 24;
    const creatures: DrawnCreatureState[] = [];
    const dummyOrange = createStickman('player', 100, world.height - TASKBAR_HEIGHT);

    // Hold-and-release throw as Blue partner via swordActor
    const throwEv = stepCursorAndCreatures(
      cursor,
      creatures,
      world,
      dummyOrange,
      1 / 60,
      { pressed: false, held: false, released: true, aimX: 1, aimY: 0, chargeTime: 0.25 },
      [],
      blue
    );
    assert.equal(throwEv.threwSword, true, 'Blue partner hold-throw inside Paint must launch sword');
    assert.equal(blue.hasSword, false);
    assert.equal(cursor.droppedSwords.length, 1);
    assert.equal(cursor.droppedSwords[0].originWindowId, 'paint');

    let exitedRight = false;
    for (let i = 0; i < 28; i++) {
      stepCursorAndCreatures(cursor, creatures, world, dummyOrange, 1 / 60, false, [], blue);
      if (cursor.droppedSwords[0] && cursor.droppedSwords[0].x > paint.currentRect.x + paint.currentRect.width + 20) {
        exitedRight = true;
        break;
      }
    }
    assert.equal(exitedRight, true, 'Sword thrown from inside Paint must pass cleanly out through Paint border');
    assert.equal(cursor.droppedSwords[0].originWindowId, null, 'originWindowId clears once sword exits Paint');
  }

  // Case B: Sword thrown into right screen wall bounces FIRST, then hits Notepad X button -> closes Notepad!
  {
    const world = createDesktopWorld(1280, 760);
    openAppFromStickman(world, 'notepad');
    for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
    const notepad = world.apps.find((a) => a.id === 'notepad')!;
    // Move Notepad near right edge so calmer wall bounce sweeps back across its X button
    notepad.pushOffsetX += world.width - (notepad.currentRect.x + notepad.currentRect.width) - 120;
    for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);
    const cb = notepad.closeButtonRect;
    const closeY = cb.y + cb.height * 0.5;
    const floorY = world.height - TASKBAR_HEIGHT;

    const player = createStickman('player', world.width - 75, floorY);
    player.hasSword = true;
    player.facing = 1;
    // Align hand height slightly above close button height so restrained wall bounce arcs cleanly across X
    const dyShift = closeY - 35 - player.points.rHand.y;
    for (const k of Object.keys(player.points) as Array<keyof typeof player.points>) {
      player.points[k].y += dyShift;
      player.points[k].prevY = player.points[k].y;
    }

    const cursor = createCursorEnemy(1280, 760);
    cursor.mode = 'drawing';
    cursor.x = 120;
    cursor.y = 120;
    const creatures: DrawnCreatureState[] = [];

    // Throw RIGHT into screen edge (away from Notepad) so it bounces back leftward into Notepad's X!
    const ev = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, {
      pressed: false,
      held: false,
      released: true,
      aimX: 1,
      aimY: 0,
      chargeTime: 0.25,
    });
    assert.equal(ev.threwSword, true);
    assert.ok(cursor.droppedSwords[0].vx > 500);

    let sawBounce = false;
    for (let i = 0; i < 90; i++) {
      stepDesktopWorld(world, 1 / 60);
      stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false);
      if (cursor.droppedSwords[0]?.hasBounced) sawBounce = true;
      if (notepad.status === 'closing' || notepad.status === 'closed') break;
    }
    assert.equal(sawBounce, true, 'Sword must bounce off screen wall first');
    assert.ok(
      notepad.status === 'closing' || notepad.status === 'closed',
      `Post-bounce sword touching Notepad X must still close Notepad (status=${notepad.status})`
    );
  }

  // Case C: Sword bounces off wall FIRST, then strikes an active enemy -> deals full damage!
  {
    const world = createDesktopWorld(1280, 760);
    openAppFromStickman(world, 'paint');
    for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
    const paint = world.apps.find((a) => a.id === 'paint')!;
    const floorY = world.height - TASKBAR_HEIGHT;

    const player = createStickman('player', world.width - 55, floorY);
    player.hasSword = true;
    player.facing = 1;

    const enemy = createAwakeSwordsman(paint, player, world.width - 125, floorY - 24, 35);
    const cursor = createCursorEnemy(1280, 760);
    cursor.mode = 'drawing';
    cursor.x = 120;
    cursor.y = 120;
    const creatures = [enemy];

    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, {
      pressed: false,
      held: false,
      released: true,
      aimX: 1,
      aimY: -0.05,
      chargeTime: 0.25,
    });

    let sawBounce = false;
    let hitAfterBounce = false;
    for (let i = 0; i < 65; i++) {
      const ev = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false);
      if (cursor.droppedSwords[0]?.hasBounced) sawBounce = true;
      if (sawBounce && ev.playerHitCreature) hitAfterBounce = true;
    }
    assert.equal(sawBounce, true);
    assert.equal(hitAfterBounce, true, 'Post-bounce sword must still damage enemy');
    assert.equal(creatures.length, 0, '42 dmg post-bounce hit should defeat 35 HP enemy');
  }

  // Case D: FluidStick throwing sword inside Paint exits cleanly
  {
    const world = createDesktopWorld(1280, 760);
    openAppFromStickman(world, 'paint');
    for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
    const paint = world.apps.find((a) => a.id === 'paint')!;
    const innerY = paint.currentRect.y + paint.currentRect.height - 3;

    const fluid = createFluidStick(paint.currentRect.x + paint.currentRect.width - 65, innerY);
    fluid.hasSword = true;
    fluid.facing = 1;
    for (let i = 0; i < 4; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
    const cursor = createCursorEnemy(1280, 760);
    cursor.mode = 'drawing';
    const creatures: DrawnCreatureState[] = [];
    const dummyPlayer = createStickman('player', 100, world.height - TASKBAR_HEIGHT);

    stepFluidStick(
      fluid,
      world,
      { ...emptyInput(), pickThrowThrowReleased: true, pickThrowChargeTime: 0.25, throwAimX: 1, throwAimY: 0 },
      1 / 60,
      cursor,
      creatures
    );
    for (let i = 0; i < 12; i++) {
      stepFluidStick(fluid, world, emptyInput(), 1 / 60, cursor, creatures);
    }
    assert.equal(cursor.droppedSwords.length, 1);
    let exited = false;
    for (let i = 0; i < 28; i++) {
      stepCursorAndCreatures(cursor, creatures, world, dummyPlayer, 1 / 60, false);
      if (cursor.droppedSwords[0].x > paint.currentRect.x + paint.currentRect.width + 12) {
        exited = true;
        break;
      }
    }
    assert.equal(exited, true, 'FluidStick thrown sword from inside Paint must exit cleanly');
  }
});

test('New Req 4: Multiple drawn enemies spread out instead of stacking on the exact same spot', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  const player = createStickman('player', 640, floorY);
  const cursor = createCursorEnemy(1440, 900);
  cursor.mode = 'drawing';
  cursor.x = 120;
  cursor.y = 120;

  // Spawn 3 drawn enemies on the exact same pixel!
  const c1 = createAwakeSwordsman(paint, player, 460, floorY - 24, 90);
  const c2 = createAwakeSwordsman(paint, player, 460, floorY - 24, 90);
  const c3 = createAwakeSwordsman(paint, player, 460, floorY - 24, 90);
  const creatures = [c1, c2, c3];

  for (let i = 0; i < 95; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false);
  }

  const xs = creatures.map((c) => c.points[0].x).sort((a, b) => a - b);
  const d01 = xs[1] - xs[0];
  const d12 = xs[2] - xs[1];
  assert.ok(d01 >= 28 && d12 >= 28, `Enemies must fan out visibly rather than stacking (xs=${xs.map((x) => x.toFixed(1)).join(', ')})`);
});

test('New Req 5: Smart route-finding AI moves away from overhanging ceiling to climb windows and reach elevated player', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. Unit check on planCreatureRoute: multi-window stepping stone route (Floor -> Notepad -> Paint)
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const notepad = world.apps.find((a) => a.id === 'notepad')!;

  const solidRects = world.apps
    .filter((a) => a.status === 'open')
    .map((a) => ({ appId: a.id, ...a.currentRect, risingVelocityY: 0 }));
  const surfaces = buildCreatureNavSurfaces(solidRects, world.width, floorY);
  const paintMidX = paint.currentRect.x + paint.currentRect.width * 0.5;
  const route = planCreatureRoute(
    notepad.currentRect.x + 80,
    floorY,
    paintMidX,
    paint.currentRect.y,
    surfaces,
    solidRects,
    world.width
  );
  assert.equal(route.hasViableRoute, true, 'Multi-window route via Notepad -> Paint must be found');
  assert.ok(Math.abs(route.targetSurfaceY - notepad.currentRect.y) < 2, 'First hop from floor must target Notepad stepping stone');
  assert.equal(route.movingAwayFromDirectX, true, 'Must initially walk left away from Paint center to clear Notepad overhang');

  // 2. Live creature beneath elevated player on climbable Paint moves AWAY from player.x to clear Paint's overhanging edge, climbs Paint, and reaches player
  const world2 = createDesktopWorld(1440, 900);
  openAppFromStickman(world2, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world2, 1 / 60);
  const paint2 = world2.apps.find((a) => a.id === 'paint')!;
  paint2.dragOffsetY += 180; // Position Paint top ~192px above floor (within climbable 205px reach, while overhanging floor)
  for (let i = 0; i < 4; i++) stepDesktopWorld(world2, 1 / 60);
  const floor2Y = world2.height - TASKBAR_HEIGHT;

  const elevatedPlayer = createStickman('player', paint2.currentRect.x + paint2.currentRect.width * 0.5, paint2.currentRect.y);
  for (let i = 0; i < 8; i++) stepStickmanPhysics(elevatedPlayer, world2, emptyInput(), 1 / 60);
  assert.equal(elevatedPlayer.standingSurface?.appId, 'paint');

  // Spawn creature directly beneath elevated player on the desktop floor
  const enemy = createAwakeSwordsman(paint2, elevatedPlayer, elevatedPlayer.points.pelvis.x, floor2Y - 24, 90);
  const cursor = createCursorEnemy(1440, 900);
  cursor.mode = 'drawing';
  cursor.x = 80;
  cursor.y = 80;
  const creatures = [enemy];

  let movedAwayFromCenter = false;
  let climbedOntoPaintTop = false;
  for (let i = 0; i < 240; i++) {
    stepStickmanPhysics(elevatedPlayer, world2, emptyInput(), 1 / 60);
    stepCursorAndCreatures(cursor, creatures, world2, elevatedPlayer, 1 / 60, false);
    const ex = enemy.points[0].x;
    const ey = Math.max(...enemy.points.map((p) => p.y));
    if (
      ex < paint2.currentRect.x - 10 ||
      ex > paint2.currentRect.x + paint2.currentRect.width + 10
    ) {
      movedAwayFromCenter = true;
    }
    if (
      ex >= paint2.currentRect.x &&
      ex <= paint2.currentRect.x + paint2.currentRect.width &&
      ey <= paint2.currentRect.y + 14
    ) {
      climbedOntoPaintTop = true;
      break;
    }
  }
  assert.equal(movedAwayFromCenter, true, 'Enemy directly under overhanging Paint must move horizontally away from player to clear edge');
  assert.equal(climbedOntoPaintTop, true, 'Enemy must jump and climb onto Paint top to engage elevated player');
});
