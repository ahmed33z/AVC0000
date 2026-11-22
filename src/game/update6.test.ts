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

test('Req 1: Hanging with sword lowers sword arm when stationary and raises BOTH arms while moving horizontally', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const startX = paint.currentRect.x + paint.currentRect.width * 0.35;
  const player = createStickman('player', startX, paint.currentRect.y);
  player.hasSword = true;
  player.facing = 1;
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);

  // Enter HANGING from top edge
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 40; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.hangState?.active, true);
  assert.ok((player.hangState?.shimmyActiveBlend ?? 1) < 0.05, 'Stationary shimmy blend settles near 0');

  const hangY = player.hangState!.hangY;
  const neckY = player.points.neck.y;
  const swordHandStat = player.activeSwordHand === 'right' ? player.points.rHand : player.points.lHand;
  const freeHandStat = player.activeSwordHand === 'right' ? player.points.lHand : player.points.rHand;

  assert.ok(
    Math.abs(freeHandStat.y - hangY) < 10,
    `Stationary free hand must grip bar near hangY (${hangY}), got ${freeHandStat.y}`
  );
  assert.ok(
    swordHandStat.y > neckY + 14,
    `Stationary sword hand must lower naturally below neck (${neckY}), got ${swordHandStat.y}`
  );

  // Move horizontally right while hanging with sword -> BOTH arms must be raised to bar height
  for (let i = 0; i < 24; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.ok((player.hangState?.shimmyActiveBlend ?? 0) > 0.7, 'Moving shimmy blend should be high');
  const movingHangY = player.hangState!.hangY;
  assert.ok(
    Math.abs(player.points.lHand.y - movingHangY) < 12 &&
      Math.abs(player.points.rHand.y - movingHangY) < 12,
    `Both arms must stay raised at bar height (${movingHangY}) while moving: L=${player.points.lHand.y}, R=${player.points.rHand.y}`
  );
});

test('Req 2a: Grab/Throw sword collides & bounces on barriers/windows, while still damaging enemies and closing X post-bounce', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const notes = world.apps.find((a) => a.id === 'notepad')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  // Position Notes directly across the sword throw height in front of player
  notes.pushOffsetX = 360 - notes.currentRect.x;
  notes.dragOffsetY = (floorY - notes.currentRect.height - 20) - notes.currentRect.y;
  // Place Paint far right so it does not overlap Notes
  paint.pushOffsetX = 880 - paint.currentRect.x;
  paint.dragOffsetY = (floorY - paint.currentRect.height - 20) - paint.currentRect.y;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  const player = createStickman('player', 240, floorY);
  player.hasSword = true;
  player.facing = 1;
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'drawing';
  const creatures: DrawnCreatureState[] = [];

  // Throw via Grab/Throw straight right into Notes barrier
  stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    { pressed: true, held: false, released: true, aimX: 1, aimY: 0, chargeTime: 0.2 },
    [],
    player
  );
  assert.equal(player.hasSword, false);
  assert.equal(cursor.droppedSwords.length, 1);
  assert.equal(cursor.droppedSwords[0].bypassBarriers, false);

  let bounced = false;
  for (let i = 0; i < 20; i++) {
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
    if (cursor.droppedSwords[0]?.hasBounced && cursor.droppedSwords[0]?.vx < 0) {
      bounced = true;
      break;
    }
  }
  assert.equal(bounced, true, 'Grab/Throw sword must bounce off the intervening window barrier');

  // Verify post-bounce Grab/Throw sword still damages an enemy and closes Paint X when placed in its bounced path
  const sw = cursor.droppedSwords[0];
  const enemy = createAwakeSwordsman(paint, player, sw.x - 16, sw.y, 60);
  creatures.push(enemy);
  sw.hitCooldown = 0;
  let hitEnemy = false;
  for (let i = 0; i < 6; i++) {
    const ev = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
    if (ev.playerHitCreature || enemy.hp < 60) {
      hitEnemy = true;
      break;
    }
  }
  assert.equal(hitEnemy, true, 'Post-bounce Grab/Throw sword must still damage enemies');

  // Now move bounced sword onto Paint close button (X)
  sw.grounded = false;
  sw.hitCooldown = 0;
  sw.x = paint.closeButtonRect.x + paint.closeButtonRect.width * 0.5;
  sw.y = paint.closeButtonRect.y + paint.closeButtonRect.height * 0.5;
  stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
  assert.ok(
    paint.status === 'closing' || paint.status === 'closed',
    'Post-bounce Grab/Throw sword must still close window on X contact'
  );
});

test('Req 2b: Attack throw bypasses window barriers, follows subtle gravity arc, damages enemies behind barriers, and closes X', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  openAppFromStickman(world, 'notepad');
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const notes = world.apps.find((a) => a.id === 'notepad')!;
  const browser = world.apps.find((a) => a.id === 'browser')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  // Position Paint at right-upper-mid height so its X button sits at lineY (~274) with room below for arc
  paint.pushOffsetX = 1040 - paint.currentRect.x;
  paint.dragOffsetY = 260 - paint.currentRect.y;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);
  const lineY = paint.closeButtonRect.y + paint.closeButtonRect.height * 0.5;

  // Position Notes on the left directly across lineY as a tall window barrier
  notes.pushOffsetX = 320 - notes.currentRect.x;
  notes.dragOffsetY = (lineY - 60) - notes.currentRect.y;
  // Position Browser past Notes along the subtle downward arc (~108px drop by x=900)
  browser.pushOffsetX = 680 - browser.currentRect.x;
  browser.dragOffsetY = (lineY + 125) - browser.currentRect.y;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  const player = createStickman('player', 200, floorY);
  player.hasSword = true;
  player.facing = 1;
  // Align player height vertically with lineY
  const dyShift = lineY - (player.points.rHand.y - 2);
  for (const pt of Object.values(player.points)) {
    pt.y += dyShift;
    pt.prevY += dyShift;
  }

  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'drawing';
  const enemyX = browser.currentRect.x + browser.currentRect.width * 0.5;
  const enemyBehind = createAwakeSwordsman(paint, player, enemyX, browser.currentRect.y - 36, 70);
  const creatures: DrawnCreatureState[] = [enemyBehind];

  // Hold Attack >= 0.14s then release straight right (aimX: 1, aimY: 0)
  stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    false,
    [],
    player,
    { held: true, released: false, aimX: 1, aimY: 0, chargeTime: 0.2, bypassBarriers: true }
  );
  assert.equal(player.swordThrowAiming, true);
  assert.equal(player.hasSword, true);

  stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    false,
    [],
    player,
    { held: false, released: true, aimX: 1, aimY: 0, chargeTime: 0.2, bypassBarriers: true }
  );

  assert.equal(player.hasSword, false);
  assert.equal(cursor.droppedSwords.length, 1);
  const atkSword = cursor.droppedSwords[0];
  assert.equal(atkSword.bypassBarriers, true);
  assert.ok(atkSword.vx > 620, `Horizontal launch velocity follows aim vector (1, 0), got vx=${atkSword.vx}`);
  assert.ok(
    Math.abs(atkSword.vy - (1850 * 0.10) / 60) < 0.01,
    `First tick applies subtle downward gravity (expected ~3.08, got ${atkSword.vy})`
  );

  // Step flight across Notes barrier -> enemyBehind -> Paint X button
  // Position Paint slightly lower to align with the subtle downward gravity arc
  const distToPaint = paint.closeButtonRect.x + paint.closeButtonRect.width * 0.5 - atkSword.x;
  const approxFlightTime = distToPaint / 630;
  const expectedDrop = 0.5 * 1850 * 0.10 * approxFlightTime * approxFlightTime;
  paint.dragOffsetY += expectedDrop;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  let passedNotes = false;
  let hitEnemy = false;
  let closedPaint = false;
  for (let i = 0; i < 145; i++) {
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
    if (!passedNotes && atkSword.x > notes.currentRect.x + notes.currentRect.width + 20) {
      passedNotes = true;
      assert.equal(atkSword.hasBounced, false, 'Attack-thrown sword must not bounce off Notes barrier');
      assert.ok(atkSword.vy > 0, `Attack-thrown sword must gain subtle downward arc from gravity (vy=${atkSword.vy})`);
    }
    if (enemyBehind.hp < 70) hitEnemy = true;
    if (paint.status === 'closing' || paint.status === 'closed') {
      closedPaint = true;
      break;
    }
  }
  assert.equal(passedNotes, true, 'Sword passed straight through Notes barrier');
  assert.equal(hitEnemy, true, 'Sword damaged enemy on the other side of barrier');
  assert.equal(closedPaint, true, 'Sword closed Paint via X button after arcing through barrier');
});

test('Req 3: Wall-cling sword attack actively swings sword arm while keeping wall grip stable', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;

  const player = createStickman('player', paint.currentRect.x - 14, paint.currentRect.y + 80);
  player.grounded = false;
  player.hasSword = true;
  player.wallClingSide = 1;
  player.wallClingTimer = 2.0;
  player.wallEdgeX = paint.currentRect.x;
  player.wallTopY = paint.currentRect.y;
  player.wallNearLedge = false;
  player.facing = -1;

  // Settle initial wall-cling posture
  for (let i = 0; i < 8; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.wallClingSide, 1);

  // Trigger sword attack while wall-clinging
  const ev = stepStickmanPhysics(player, world, { ...emptyInput(), attackPressed: true }, 1 / 60);
  assert.equal(ev.attacked, true);
  assert.ok(player.swordSwingTimer > 0);
  assert.equal(player.facing, -1, 'Wall-cling sword attack must face away from wall');

  let minHandX = Infinity;
  let maxHandX = -Infinity;
  let minHandY = Infinity;
  let maxHandY = -Infinity;
  for (let i = 0; i < 16; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    assert.equal(player.wallClingSide, 1, 'Wall-cling stability must be maintained during sword slash');
    assert.ok(
      Math.abs(player.points.rHand.x - paint.currentRect.x) < 12,
      'Wall-gripping back hand must remain anchored on wall edge'
    );
    minHandX = Math.min(minHandX, player.points.lHand.x);
    maxHandX = Math.max(maxHandX, player.points.lHand.x);
    minHandY = Math.min(minHandY, player.points.lHand.y);
    maxHandY = Math.max(maxHandY, player.points.lHand.y);
  }
  assert.ok(maxHandY - minHandY > 15, `Sword hand must swing through clear vertical arc, got dy=${maxHandY - minHandY}`);
  assert.ok(maxHandX - minHandX > 10, `Sword hand must swing through clear horizontal arc, got dx=${maxHandX - minHandX}`);
});

test('Update7 Req 1: Sword throw requires hold >= 0.20s (quick taps do not throw) and uses restored calmer throw power', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. Stickman: quick taps on Grab/Throw and Attack do NOT throw
  const player = createStickman('player', 300, floorY);
  player.hasSword = true;
  player.facing = 1;
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'drawing';
  const creatures: DrawnCreatureState[] = [];

  const quickPick = stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    { pressed: true, held: false, released: true, aimX: 1, aimY: 0, chargeTime: 0.08 },
    [],
    player
  );
  assert.equal(quickPick.threwSword, false, 'Quick Grab/Throw tap must not throw sword');
  assert.equal(player.hasSword, true);

  const quickAtk = stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    false,
    [],
    player,
    { pressed: true, held: false, released: true, aimX: 1, aimY: 0, chargeTime: 0.08, bypassBarriers: true }
  );
  assert.equal(quickAtk.threwSword, false, 'Quick Attack tap must not throw sword');
  assert.equal(player.hasSword, true);
  assert.equal(cursor.droppedSwords.length, 0);

  // Hold Grab/Throw >= 0.20s and release -> throws at restored calmer speed (~660)
  const holdPick = stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    { pressed: false, held: false, released: true, aimX: 1, aimY: 0, chargeTime: 0.25 },
    [],
    player
  );
  assert.equal(holdPick.threwSword, true);
  assert.equal(player.hasSword, false);
  assert.equal(cursor.droppedSwords.length, 1);
  assert.ok(
    Math.hypot(cursor.droppedSwords[0].vx, cursor.droppedSwords[0].vy) <= 700,
    `Restored throw speed must be calmer (<=700), got ${Math.hypot(cursor.droppedSwords[0].vx, cursor.droppedSwords[0].vy)}`
  );
});

test('Update7 Req 2: Hanging with a sword alternates between sword strikes and leg kicks while staying in HANGING', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const startX = paint.currentRect.x + paint.currentRect.width * 0.4;

  // 1. Stickman hanging with sword alternates sword strikes & leg kicks
  const player = createStickman('player', startX, paint.currentRect.y);
  player.hasSword = true;
  player.facing = 1;
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 36; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.hangState?.active, true);

  const stickmanModes: Array<'sword' | 'kick'> = [];
  for (let atk = 0; atk < 4; atk++) {
    const ev = stepStickmanPhysics(player, world, { ...emptyInput(), attackPressed: true }, 1 / 60);
    assert.equal(ev.attacked, true);
    assert.equal(player.hangState?.active, true, 'Must remain suspended in HANGING during attack');
    if (player.swordSwingTimer > 0) {
      assert.equal(player.hangKickTimer, 0);
      stickmanModes.push('sword');
    } else if (player.hangKickTimer > 0) {
      assert.equal(player.swordSwingTimer, 0);
      stickmanModes.push('kick');
    }
    // Step cooldown while staying hanging
    for (let f = 0; f < 22; f++) {
      stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
      assert.equal(player.hangState?.active, true, 'Must remain hanging without Down pressed');
    }
  }
  assert.deepEqual(stickmanModes, ['sword', 'kick', 'sword', 'kick'], 'Stickman must alternate sword strikes and leg kicks while hanging with sword');
});

test('Update8: Sword throw follows player facing/aimed direction (no enemy snap), uses reduced speed, and limits excessive bouncing', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. No auto-aim to nearest enemy: facing left throws strictly left even with an enemy directly behind on the right
  const player = createStickman('player', 600, floorY);
  player.hasSword = true;
  player.facing = -1;
  const enemyBehind = createAwakeSwordsman(paint, player, 670, floorY - 24, 60);
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'drawing';
  const creatures = [enemyBehind];

  const neutralEv = stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    { pressed: false, held: false, released: true, aimX: 0, aimY: 0, chargeTime: 0.25 },
    [],
    player
  );
  assert.equal(neutralEv.threwSword, true);
  assert.equal(cursor.droppedSwords.length, 1);
  const sw = cursor.droppedSwords[0];
  assert.ok(sw.vx < -500, `Neutral throw facing left must fly left strictly, got vx=${sw.vx}`);
  const launchSpeed = Math.hypot(sw.vx, sw.vy);
  assert.ok(launchSpeed >= 610 && launchSpeed <= 650, `Slightly increased throw speed expected (~630), got ${launchSpeed}`);

  // 2. Diagonal chosen aim throws strictly along chosen vector
  cursor.droppedSwords.length = 0;
  player.hasSword = true;
  stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    false,
    [],
    player,
    { held: false, released: true, aimX: 1, aimY: -0.5, chargeTime: 0.25, bypassBarriers: true }
  );
  const aimedSw = cursor.droppedSwords[0];
  const expectedMag = Math.hypot(1, -0.5);
  assert.ok(Math.abs(aimedSw.vx / 630 - 1 / expectedMag) < 0.02);
  assert.ok(Math.abs(aimedSw.vy / 630 - -0.5 / expectedMag) < 0.02);

  // 3. Bounce limit & lower retention: after 1 bounce off a wall, a 2nd wall impact drops horizontally instead of rebounding excessively
  cursor.droppedSwords.length = 0;
  const corridorPlayer = createStickman('player', world.width - 55, floorY);
  corridorPlayer.hasSword = true;
  corridorPlayer.facing = 1;
  paint.pushOffsetX = world.width - 140 - paint.currentRect.x;
  paint.dragOffsetY = floorY - paint.currentRect.height - 10 - paint.currentRect.y;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  stepCursorAndCreatures(
    cursor,
    [],
    world,
    corridorPlayer,
    1 / 60,
    { pressed: false, held: false, released: true, aimX: 1, aimY: 0, chargeTime: 0.25 },
    [],
    corridorPlayer
  );
  const bSw = cursor.droppedSwords[0];
  let firstBounceVx = 0;
  for (let i = 0; i < 45; i++) {
    stepCursorAndCreatures(cursor, [], world, corridorPlayer, 1 / 60, false);
    if (bSw.bounceCount === 1 && firstBounceVx === 0) {
      firstBounceVx = Math.abs(bSw.vx);
    }
    if ((bSw.bounceCount ?? 0) >= 2) {
      assert.equal(bSw.vx, 0, 'After max 1 bounce, subsequent wall/barrier impact must stop horizontal ricochets');
      break;
    }
  }
  assert.ok(firstBounceVx > 0 && firstBounceVx < 320, `First bounce retention must be calm (<320), got ${firstBounceVx}`);
});

test('Update9: Sword throw launches along actual aimed angle (including upward/diagonal even when release frame drops aim) and ground attacks emit no player-colored trail orbs', () => {
  const world = createDesktopWorld(1600, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'drawing';

  // 1. Stickman aims straight UP (0, -1) while holding, then releases with aimX:0, aimY:0 (pointer up behavior)
  const player = createStickman('player', 700, floorY);
  player.hasSword = true;
  player.facing = 1;

  stepCursorAndCreatures(
    cursor,
    [],
    world,
    player,
    1 / 60,
    { pressed: false, held: true, released: false, aimX: 0, aimY: -1, chargeTime: 0.24 },
    [],
    player
  );
  assert.equal(player.swordThrowAiming, true);
  assert.ok(Math.abs(player.swordThrowAimX) < 0.01 && Math.abs(player.swordThrowAimY + 1) < 0.01);

  stepCursorAndCreatures(
    cursor,
    [],
    world,
    player,
    1 / 60,
    { pressed: false, held: false, released: true, aimX: 0, aimY: 0, chargeTime: 0.26 },
    [],
    player
  );
  assert.equal(cursor.droppedSwords.length, 1);
  const upSw = cursor.droppedSwords[0];
  assert.ok(Math.abs(upSw.vx) < 20, `Upward throw vx must stay near 0, got ${upSw.vx}`);
  assert.ok(upSw.vy < -600, `Upward throw vy must launch straight upward (~-630), got ${upSw.vy}`);

  // 2. Unarmed ground attack must NOT emit player-colored trail orbs
  const attacker = createStickman('player', 500, floorY);
  for (let i = 0; i < 5; i++) stepStickmanPhysics(attacker, world, emptyInput(), 1 / 60);
  attacker.trail.length = 0;
  stepStickmanPhysics(attacker, world, { ...emptyInput(), attackPressed: true }, 1 / 60);
  for (let i = 0; i < 6; i++) {
    stepStickmanPhysics(attacker, world, emptyInput(), 1 / 60);
    assert.equal(attacker.trail.length, 0, 'Unarmed ground attack must not spawn player-colored trail particles');
  }
});

