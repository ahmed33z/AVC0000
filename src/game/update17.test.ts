import test from 'node:test';
import assert from 'node:assert/strict';
import { getBrowserSearchResults } from './browserContent';
import {
  browserRefresh,
  closeAppFromStickman,
  createDesktopWorld,
  getActiveBrowserTab,
  minimizeAppFromStickman,
  openAppFromStickman,
  stepDesktopWorld,
  submitBrowserSearch,
  TASKBAR_HEIGHT,
} from './desktopState';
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

test('Moonwalk keeps constant uninterrupted backward speed, slower leg pace, extended rear leg vs bent front leg, and seamless role swaps', () => {
  const world = createDesktopWorld(1000, 620);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 820, floorY);

  // Enter active Moonwalk left (facing +1)
  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(
      player,
      world,
      { ...emptyInput(), down: true, downPressed: i === 0, left: true },
      1 / 60
    );
  }
  assert.equal(player.moonwalkPhase, 'active');

  const dt = 1 / 60;
  let swapCount = 0;
  let lastRole: 'leftTrail' | 'rightTrail' | null = null;
  const halfBeatDurations: number[] = [];
  let curHalfBeatTime = 0;
  const frameStepDxs: number[] = [];
  let prevPelvisX = player.points.pelvis.x;
  let sawExtendedRearWithBentFront = false;
  let sawStraightUnbentRearLeg = false;

  for (let i = 0; i < 140; i++) {
    stepStickmanPhysics(
      player,
      world,
      { ...emptyInput(), down: true, left: true },
      dt
    );
    assertWithinBounds(`steady-${i}`, player, world.width, world.height);
    assert.equal(player.grounded, true, `must stay grounded on frame ${i}`);

    const stepDx = prevPelvisX - player.points.pelvis.x;
    frameStepDxs.push(stepDx);
    prevPelvisX = player.points.pelvis.x;

    const lLift = player.moonwalkLeftHeelLift ?? 0;
    const rLift = player.moonwalkRightHeelLift ?? 0;
    const role: 'leftTrail' | 'rightTrail' | null =
      lLift < 0.05 && rLift > 0.85
        ? 'leftTrail'
        : rLift < 0.05 && lLift > 0.85
          ? 'rightTrail'
          : null;

    if (role !== null) {
      if (lastRole !== role) {
        if (lastRole !== null) {
          swapCount++;
          halfBeatDurations.push(curHalfBeatTime);
        }
        curHalfBeatTime = 0;
        lastRole = role;
      }

      const trailFoot = role === 'leftTrail' ? player.points.lFoot : player.points.rFoot;
      const frontFoot = role === 'leftTrail' ? player.points.rFoot : player.points.lFoot;
      const frontKnee = role === 'leftTrail' ? player.points.rKnee : player.points.lKnee;

      const trailRelX = trailFoot.x - player.points.pelvis.x;
      const frontRelX = frontFoot.x - player.points.pelvis.x;
      const trailLegLen = Math.hypot(
        trailFoot.x - player.points.pelvis.x,
        trailFoot.y - player.points.pelvis.y
      );
      const frontLegLen = Math.hypot(
        frontFoot.x - player.points.pelvis.x,
        frontFoot.y - player.points.pelvis.y
      );

      // Rear/trailing leg extends behind body while front/leading leg stays bent at the knee
      if (
        trailRelX < -10 &&
        trailLegLen >= 32.0 &&
        frontRelX > 2.0 &&
        frontLegLen <= 28.5 &&
        frontKnee.x > frontFoot.x + 2.5
      ) {
        sawExtendedRearWithBentFront = true;
      }
    }

    // Check full straightening of whichever leg is currently reaching the rear position flat on the ground
    const gPhase = player.moonwalkGlidePhase ?? 0;
    const halfBeat = Math.floor(gPhase / Math.PI) % 2;
    const activeTrailFoot = halfBeat === 0 ? player.points.rFoot : player.points.lFoot;
    const activeTrailKnee = halfBeat === 0 ? player.points.rKnee : player.points.lKnee;
    const activeTrailRelX = activeTrailFoot.x - player.points.pelvis.x;
    const activeTrailLen = Math.hypot(
      activeTrailFoot.x - player.points.pelvis.x,
      activeTrailFoot.y - player.points.pelvis.y
    );
    const activeTrailFlatErr = Math.abs(activeTrailFoot.y - (floorY - 4.5));
    if (activeTrailRelX <= -15.5 && activeTrailLen >= 34.8) {
      // Perpendicular distance of knee from pelvis->foot segment measures knee bend
      const vx = activeTrailFoot.x - player.points.pelvis.x;
      const vy = activeTrailFoot.y - player.points.pelvis.y;
      const cross = Math.abs(
        (activeTrailKnee.x - player.points.pelvis.x) * vy -
          (activeTrailKnee.y - player.points.pelvis.y) * vx
      );
      const kneeBendOffset = cross / Math.max(1, activeTrailLen);
      assert.ok(
        activeTrailFlatErr <= 1.2,
        `sliding foot must remain flat on floor near rear position (err=${activeTrailFlatErr.toFixed(2)})`
      );
      if (kneeBendOffset <= 1.2) {
        sawStraightUnbentRearLeg = true;
      }
    }

    curHalfBeatTime += dt;
  }

  // Constant, uninterrupted backward movement speed (zero pause or slowdown on leg swaps)
  const minDx = Math.min(...frameStepDxs);
  const maxDx = Math.max(...frameStepDxs);
  const avgDx = frameStepDxs.reduce((s, v) => s + v, 0) / frameStepDxs.length;
  assert.ok(
    minDx >= avgDx * 0.97 && maxDx <= avgDx * 1.03,
    `backward speed must stay completely constant without slowing/hitching on leg swaps (min=${minDx.toFixed(3)}, avg=${avgDx.toFixed(3)}, max=${maxDx.toFixed(3)})`
  );

  assert.ok(swapCount >= 3, `expected multiple continuous leg swaps, got ${swapCount}`);
  assert.ok(
    sawExtendedRearWithBentFront,
    'expected extended rear/trailing leg paired with bent-knee front/leading leg'
  );
  assert.ok(
    sawStraightUnbentRearLeg,
    'expected sliding rear leg to straighten cleanly into an unbent rear leg at the rear position'
  );
  const avgHalfBeatSec =
    halfBeatDurations.reduce((sum, v) => sum + v, 0) / halfBeatDurations.length;
  assert.ok(
    avgHalfBeatSec >= 0.36 && avgHalfBeatSec <= 0.58,
    `expected slower, calm leg animation pace (0.36s..0.58s per half-beat), got ${avgHalfBeatSec.toFixed(3)}s`
  );
});

test('Browser shows Freedom results only for "Freedom" and shows realistic Site Not Found page for all other search queries', () => {
  const world = createDesktopWorld(1280, 720);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) {
    stepDesktopWorld(world, 1 / 60);
  }

  // "Freedom" (any case) preserves its curated results
  assert.equal(submitBrowserSearch(world, 'Freedom'), 'search');
  const freedomData = getBrowserSearchResults(world.browser.searchQuery);
  assert.equal(freedomData.notFound, false);
  assert.equal(freedomData.results.length, 3);
  assert.ok(freedomData.headline.includes('Freedom'));

  // Any query other than Freedom opens realistic Site Not Found view
  for (const query of ['google', 'hello world', 'store', 'home', 'randomsite']) {
    assert.equal(submitBrowserSearch(world, query), 'search');
    const tab = getActiveBrowserTab(world);
    assert.equal(tab.pageKind, 'search');
    assert.ok(tab.url.includes(`q=${encodeURIComponent(query)}`));
    const data = getBrowserSearchResults(world.browser.searchQuery);
    assert.equal(data.notFound, true, `"${query}" must return notFound: true`);
    assert.equal(data.results.length, 0, `"${query}" must not render fake search result cards`);
    assert.equal(data.errorCode, 'ERR_NAME_NOT_RESOLVED');
    assert.ok(data.headline.includes('This site can\'t be reached'));
    assert.ok(data.domainSlug && data.domainSlug.length > 0);
  }

  // Refresh, Minimize->Restore, and Close (X)->Reset all work properly from Site Not Found
  submitBrowserSearch(world, 'unreachablesite');
  world.browser.refreshTimer = 0;
  browserRefresh(world);
  assert.ok(world.browser.refreshTimer > 0, 'Refresh must restart loading progress on Site Not Found page');
  assert.equal(getActiveBrowserTab(world).pageKind, 'search');
  assert.equal(getBrowserSearchResults(world.browser.searchQuery).notFound, true);

  assert.equal(minimizeAppFromStickman(world, 'browser'), true);
  for (let i = 0; i < 20; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(openAppFromStickman(world, 'browser'), true);
  assert.equal(world.browser.searchQuery, 'unreachablesite');
  assert.equal(getActiveBrowserTab(world).pageKind, 'search');

  assert.equal(closeAppFromStickman(world, 'browser'), true);
  for (let i = 0; i < 25; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(openAppFromStickman(world, 'browser'), true);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');
  assert.equal(world.browser.searchQuery, '');
});


