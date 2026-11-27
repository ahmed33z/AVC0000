import test from 'node:test';
import assert from 'node:assert/strict';
import { createDesktopWorld, openAppFromStickman, stepDesktopWorld, TASKBAR_HEIGHT } from './desktopState';
import { createStickman, SCREEN_MARGIN, stepStickmanPhysics } from './physics';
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
    pickThrowHeld: false,
    attackHeld: false,
    coopPressed: false,
  };
}

function moveStickmanToPoint(
  st: ReturnType<typeof createStickman>,
  targetX: number,
  targetY: number
): void {
  const dx = targetX - st.points.pelvis.x;
  const dy = targetY - st.points.pelvis.y;
  for (const pt of Object.values(st.points)) {
    pt.x += dx;
    pt.prevX = pt.x;
    pt.y += dy;
    pt.prevY = pt.y;
  }
}

function assertWithinBounds(
  label: string,
  st: ReturnType<typeof createStickman>,
  width: number,
  height: number
): void {
  const floorY = height - TASKBAR_HEIGHT;
  for (const [k, pt] of Object.entries(st.points)) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y), `${label} ${k} must be finite`);
    assert.ok(
      pt.x >= SCREEN_MARGIN + pt.radius - 0.1 && pt.x <= width - SCREEN_MARGIN - pt.radius + 0.1,
      `${label} ${k}.x=${pt.x.toFixed(1)} out of viewport bounds`
    );
    assert.ok(
      pt.y >= SCREEN_MARGIN + pt.radius - 0.1 && pt.y <= floorY - pt.radius + 0.1,
      `${label} ${k}.y=${pt.y.toFixed(1)} out of viewport bounds`
    );
  }
}

test('Down + Left triggers Michael Jackson Moonwalk: behind-back fedora draw, brim-hold with head tilt, opposite facing glide, and clean tuck on release', () => {
  const world = createDesktopWorld(1000, 620);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 720, floorY);

  const startX = player.points.pelvis.x;
  let sawBehindBackDraw = false;
  let sawHatHandReachBehindBack = false;

  // Phase 1: Hold Down + Left for 0.35s to cover 'draw' -> 'active'
  for (let i = 0; i < 22; i++) {
    stepStickmanPhysics(
      player,
      world,
      {
        ...emptyInput(),
        down: true,
        downPressed: i === 0,
        left: true,
      },
      1 / 60
    );
    assertWithinBounds(`draw-${i}`, player, world.width, world.height);
    if (player.moonwalkPhase === 'draw' && player.moonwalkHatBehindBack) {
      sawBehindBackDraw = true;
      const hatHand = player.moonwalkHandSide === 'right' ? player.points.rHand : player.points.lHand;
      if (hatHand.x < player.points.pelvis.x - 1.5) {
        sawHatHandReachBehindBack = true;
      }
    }
  }

  assert.ok(sawBehindBackDraw, 'expected fedora to start behind the back during draw');
  assert.ok(sawHatHandReachBehindBack, 'expected hat hand to reach behind back at start of draw');
  assert.equal(player.moonwalkPhase, 'active', 'should transition into active Moonwalk');
  assert.equal(player.facing, 1, 'gliding left must face right (+1)');
  assert.equal(player.moonwalkHatVisible, true, 'fedora must be visible atop head');
  assert.equal(player.moonwalkHatBehindBack, false, 'fedora should be on head rather than behind back');
  assert.ok((player.moonwalkHeadTilt ?? 0) > 0.18, 'expected subtle forward head tilt during Moonwalk');

  const hatSeatHeightAboveHeadCenter = player.points.head.y - (player.moonwalkHatY ?? player.points.head.y);
  assert.ok(
    hatSeatHeightAboveHeadCenter > 1.5 && hatSeatHeightAboveHeadCenter < player.points.head.radius * 0.65,
    `expected fedora seated over upper head (offset=${hatSeatHeightAboveHeadCenter.toFixed(2)}px, r=${player.points.head.radius})`
  );

  // Verify hand holds near hat front brim
  const activeHatHand = player.moonwalkHandSide === 'right' ? player.points.rHand : player.points.lHand;
  const brimDist = Math.hypot(
    activeHatHand.x - (player.moonwalkHatX ?? 0),
    activeHatHand.y - (player.moonwalkHatY ?? 0)
  );
  assert.ok(brimDist < 16, `expected hat hand near fedora brim, got dist=${brimDist.toFixed(2)}`);

  // Phase 2: Continue active Moonwalk left and verify smooth backward glide & authentic flat-vs-tiptoe footwork alternation
  const lFootRelSamples: number[] = [];
  const rFootRelSamples: number[] = [];
  const lFootYSamples: number[] = [];
  const rFootYSamples: number[] = [];
  let sawLeftFlatRightTip = false;
  let sawRightFlatLeftTip = false;
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(
      player,
      world,
      {
        ...emptyInput(),
        down: true,
        left: true,
      },
      1 / 60
    );
    assertWithinBounds(`active-${i}`, player, world.width, world.height);
    lFootRelSamples.push(player.points.lFoot.x - player.points.pelvis.x);
    rFootRelSamples.push(player.points.rFoot.x - player.points.pelvis.x);
    lFootYSamples.push(player.points.lFoot.y);
    rFootYSamples.push(player.points.rFoot.y);
    const lLift = player.moonwalkLeftHeelLift ?? 0;
    const rLift = player.moonwalkRightHeelLift ?? 0;
    if (lLift < 0.08 && rLift > 0.85) sawLeftFlatRightTip = true;
    if (rLift < 0.08 && lLift > 0.85) sawRightFlatLeftTip = true;
  }

  assert.ok(
    player.points.pelvis.x < startX - 95,
    `expected smooth leftward Moonwalk glide, startX=${startX.toFixed(1)} endX=${player.points.pelvis.x.toFixed(1)}`
  );
  assert.equal(player.facing, 1, 'must continue facing right (+1) while gliding left');
  assert.ok(Math.max(...lFootRelSamples) > 3 && Math.min(...lFootRelSamples) < -3, 'left foot should sweep front-to-back');
  assert.ok(Math.max(...rFootRelSamples) > 3 && Math.min(...rFootRelSamples) < -3, 'right foot should sweep front-to-back');
  assert.ok(
    Math.max(...lFootYSamples) - Math.min(...lFootYSamples) > 1.5 &&
      Math.max(...rFootYSamples) - Math.min(...rFootYSamples) > 1.5,
    'feet should alternate smoothly between flat floor glide and raised tiptoe pivot'
  );
  assert.ok(
    sawLeftFlatRightTip && sawRightFlatLeftTip,
    'expected both feet to alternate cleanly between flat sole glide and popped-heel tiptoe'
  );

  // Phase 3: Release Moonwalk inputs -> smooth tuck behind back -> clean exit with zero stray hat artifacts
  let sawTuckPhase = false;
  let sawTuckBehindBack = false;
  for (let i = 0; i < 24; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    assertWithinBounds(`tuck-${i}`, player, world.width, world.height);
    const phase: string | undefined = player.moonwalkPhase;
    if (phase === 'tuck') {
      sawTuckPhase = true;
      if (player.moonwalkHatBehindBack) {
        sawTuckBehindBack = true;
      }
    }
  }

  assert.ok(sawTuckPhase, 'releasing Moonwalk inputs must trigger tuck phase');
  assert.ok(sawTuckBehindBack, 'tuck animation must move fedora behind back before clearing');
  assert.equal(player.moonwalkPhase, 'none', 'must return cleanly to none after tuck completes');
  assert.equal(player.moonwalkHatVisible, false, 'fedora must not linger after exit');
  assert.equal(player.moonwalkHatScale, 0, 'hat scale must reset to 0 after exit');
  assert.ok(
    Math.abs(player.points.head.x - player.points.neck.x) < 1.5,
    'head tilt must straighten cleanly back to upright idle pose after exit'
  );
});

test('Down + Right Moonwalk glides right while facing left and keeps carried items in off-hand', () => {
  const world = createDesktopWorld(1000, 620);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 260, floorY);
  player.hasSword = true;

  const startX = player.points.pelvis.x;
  for (let i = 0; i < 40; i++) {
    stepStickmanPhysics(
      player,
      world,
      {
        ...emptyInput(),
        down: true,
        downPressed: i === 0,
        right: true,
      },
      1 / 60
    );
    assertWithinBounds(`right-mw-${i}`, player, world.width, world.height);
  }

  assert.equal(player.moonwalkPhase, 'active');
  assert.equal(player.facing, -1, 'gliding right must face left (-1)');
  assert.ok(player.points.pelvis.x > startX + 45, 'expected rightward Moonwalk displacement');
  assert.ok((player.moonwalkHeadTilt ?? 0) < -0.18, 'expected mirrored head tilt toward left');
  assert.equal(player.hasSword, true, 'must preserve equipped sword during Moonwalk');
  assert.notEqual(
    player.moonwalkHandSide,
    player.activeSwordHand,
    'hat hand and sword hand must stay on opposite arms'
  );

  // Release & tuck cleanly
  for (let i = 0; i < 24; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.moonwalkPhase, 'none');
  assert.equal(player.moonwalkHatVisible, false);
  assert.equal(player.hasSword, true);
});

test('Down + Left on a window top Moonwalks safely on the window without breaking Down-only hang or taskbar drop', () => {
  const world = createDesktopWorld(1000, 620);
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 30; i++) {
    stepDesktopWorld(world, 1 / 60);
  }
  const notepad = world.apps.find((a) => a.id === 'notepad')!;
  const winTopY = notepad.currentRect.y;
  const startX = notepad.currentRect.x + notepad.currentRect.width * 0.72;

  // Scenario A: Down + Left on window top Moonwalks along top without dropping off or hanging
  const mwPlayer = createStickman('player', startX, winTopY);
  moveStickmanToPoint(mwPlayer, startX, winTopY - 40);
  mwPlayer.standingSurface = { appId: 'notepad', kind: 'top', surfaceY: winTopY };
  mwPlayer.groundY = winTopY;

  for (let i = 0; i < 32; i++) {
    stepStickmanPhysics(
      mwPlayer,
      world,
      {
        ...emptyInput(),
        down: true,
        downPressed: i === 0,
        left: true,
      },
      1 / 60
    );
  }

  assert.equal(mwPlayer.moonwalkPhase, 'active', 'Down+Left on window top should enter active Moonwalk');
  assert.equal(mwPlayer.grounded, true, 'must remain grounded on window top while Moonwalking');
  assert.equal(mwPlayer.hangState, null, 'must NOT trigger hang when pressing Down+Left');
  assert.equal(mwPlayer.dropToTaskbar, false, 'must NOT trigger dropToTaskbar while Moonwalking');
  assert.ok(mwPlayer.points.pelvis.x < startX - 25, 'should glide left along the window top');

  // Scenario B: Tap Down alone on window top still hangs cleanly
  const tapPlayer = createStickman('player', startX, winTopY);
  moveStickmanToPoint(tapPlayer, startX, winTopY - 40);
  tapPlayer.standingSurface = { appId: 'notepad', kind: 'top', surfaceY: winTopY };
  tapPlayer.groundY = winTopY;

  stepStickmanPhysics(
    tapPlayer,
    world,
    { ...emptyInput(), down: true, downPressed: true },
    1 / 60
  );
  assert.equal(tapPlayer.moonwalkPhase, 'none');
  assert.equal(tapPlayer.hangState?.active, true, 'tap Down alone must still enter hangState');

  // Scenario C: Hold Down alone >= 0.24s on window top still drops straight to taskbar
  const holdPlayer = createStickman('player', startX, winTopY);
  moveStickmanToPoint(holdPlayer, startX, winTopY - 40);
  holdPlayer.standingSurface = { appId: 'notepad', kind: 'top', surfaceY: winTopY };
  holdPlayer.groundY = winTopY;

  let sawDropToTaskbar = false;
  for (let i = 0; i < 42; i++) {
    stepStickmanPhysics(
      holdPlayer,
      world,
      { ...emptyInput(), down: true, downPressed: i === 0 },
      1 / 60
    );
    if (holdPlayer.dropToTaskbar) sawDropToTaskbar = true;
  }
  assert.equal(sawDropToTaskbar, true, 'holding Down alone must still trigger dropToTaskbar');
});
