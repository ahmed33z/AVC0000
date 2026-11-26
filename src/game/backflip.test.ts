import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDesktopWorld,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
} from './desktopState';
import {
  createStickman,
  SCREEN_MARGIN,
  stepStickmanPhysics,
} from './physics';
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

function assertAllPointsWithinBounds(
  label: string,
  s: ReturnType<typeof createStickman>,
  worldWidth: number,
  worldHeight: number
) {
  const floorY = worldHeight - TASKBAR_HEIGHT;
  for (const [key, pt] of Object.entries(s.points)) {
    assert.ok(
      Number.isFinite(pt.x) && Number.isFinite(pt.y),
      `${label} point ${key} became NaN/Inf`
    );
    assert.ok(
      pt.x >= SCREEN_MARGIN + pt.radius - 0.05 &&
        pt.x <= worldWidth - SCREEN_MARGIN - pt.radius + 0.05,
      `${label} point ${key}.x=${pt.x.toFixed(2)} exited viewport width`
    );
    assert.ok(
      pt.y >= SCREEN_MARGIN + pt.radius - 0.05 &&
        pt.y <= floorY - pt.radius + 0.05,
      `${label} point ${key}.y=${pt.y.toFixed(2)} exited viewport height`
    );
  }
}

test('backflip works symmetrically in both directions, tucks knees, completes 360 rotation synced to airtime, extends before touchdown, and recovers smoothly', () => {
  const dt = 1 / 60;
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  for (const initialFacing of [1, -1] as const) {
    const startX = 720;
    const player = createStickman('player', startX, floorY);
    player.facing = initialFacing;

    // Trigger backward jump: opposite direction + jump
    const backLeft = initialFacing === 1;
    const backRight = initialFacing === -1;

    const ev = stepStickmanPhysics(
      player,
      world,
      {
        ...emptyInput(),
        left: backLeft,
        right: backRight,
        jumpPressed: true,
        jumpHeld: true,
      },
      dt
    );
    assert.equal(ev.jumped, true);
    assert.equal(player.backflipActive, true, `facing=${initialFacing} should start backflip`);
    assert.equal(player.facing, initialFacing);

    let sawTuckedKnees = false;
    let sawInvertedHead = false;
    let maxProgressBeforeLand = 0;
    let maxAbsAngleBeforeLand = 0;
    let landedFrame = -1;
    let preLandFootBelowPelvis = false;

    for (let f = 0; f < 90; f++) {
      // Hold jump briefly (12 frames) then release to verify smooth non-snapping airtime
      const holdJump = f < 12;
      stepStickmanPhysics(
        player,
        world,
        { ...emptyInput(), jumpHeld: holdJump },
        dt
      );
      assertAllPointsWithinBounds(`dir=${initialFacing} f=${f}`, player, world.width, world.height);

      if (!player.grounded && player.backflipActive) {
        const bp = player.backflipProgress ?? 0;
        maxProgressBeforeLand = Math.max(maxProgressBeforeLand, bp);
        maxAbsAngleBeforeLand = Math.max(maxAbsAngleBeforeLand, Math.abs(player.backflipAngle ?? 0));

        const p = player.points;
        const avgKneeDist =
          (Math.hypot(p.lKnee.x - p.chest.x, p.lKnee.y - p.chest.y) +
            Math.hypot(p.rKnee.x - p.chest.x, p.rKnee.y - p.chest.y)) *
          0.5;
        if (bp > 0.25 && bp < 0.68 && avgKneeDist < 24) {
          sawTuckedKnees = true;
        }
        if (p.head.y > p.pelvis.y + 10) {
          sawInvertedHead = true;
        }
        if (bp > 0.9 && p.lFoot.y > p.pelvis.y + 18 && p.rFoot.y > p.pelvis.y + 18) {
          preLandFootBelowPelvis = true;
        }
      } else if (player.grounded && landedFrame === -1 && f > 5) {
        landedFrame = f;
        break;
      }
    }

    assert.ok(landedFrame > 20, `Backflip should stay airborne for realistic arc, landed at f=${landedFrame}`);
    assert.equal(sawTuckedKnees, true, 'Backflip should tuck knees close toward torso mid-flip');
    assert.equal(sawInvertedHead, true, 'Backflip should smoothly invert head mid-flip');
    assert.ok(
      maxProgressBeforeLand >= 0.96 && maxAbsAngleBeforeLand >= Math.PI * 1.9,
      `Backflip must complete ~360° before landing (progress=${maxProgressBeforeLand.toFixed(2)}, angle=${maxAbsAngleBeforeLand.toFixed(2)})`
    );
    assert.equal(preLandFootBelowPelvis, true, 'Legs should extend cleanly downward before landing');
    assert.ok((player.backflipLandTimer ?? 0) > 0, 'Should trigger backflip knee-bend landing absorption');

    // Backward horizontal displacement check
    const dx = player.points.pelvis.x - startX;
    if (initialFacing === 1) {
      assert.ok(dx < -80, `Facing right backflip must travel left, dx=${dx.toFixed(1)}`);
    } else {
      assert.ok(dx > 80, `Facing left backflip must travel right, dx=${dx.toFixed(1)}`);
    }

    // Immediate movement responsiveness during landing absorption (no lock/stuck state)
    const preRunX = player.points.pelvis.x;
    for (let f = 0; f < 18; f++) {
      stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, dt);
    }
    assert.ok(
      player.points.pelvis.x > preRunX + 35,
      'Must smoothly transition from landing absorption into running without getting stuck'
    );
  }
});

test('running reversal within grace window triggers backflip, whereas settled running forward jump does NOT backflip', () => {
  const dt = 1 / 60;
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. Run right, then reverse left + jump quickly -> triggers backflip facing RIGHT, jumping LEFT
  const revRunner = createStickman('player', 700, floorY);
  for (let i = 0; i < 16; i++) {
    stepStickmanPhysics(revRunner, world, { ...emptyInput(), right: true }, dt);
  }
  assert.equal(revRunner.facing, 1);

  for (let i = 0; i < 3; i++) {
    stepStickmanPhysics(revRunner, world, { ...emptyInput(), left: true }, dt);
  }
  const revEv = stepStickmanPhysics(
    revRunner,
    world,
    { ...emptyInput(), left: true, jumpPressed: true, jumpHeld: true },
    dt
  );
  assert.equal(revEv.jumped, true);
  assert.equal(revRunner.backflipActive, true, 'Quick direction reversal + jump should trigger Fancy Pants backflip');

  // 2. Run left long past grace window -> settled left-facing run + jump -> normal forward jump (NO backflip)
  const normalRunner = createStickman('player', 900, floorY);
  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(normalRunner, world, { ...emptyInput(), left: true }, dt);
  }
  assert.equal(normalRunner.facing, -1);
  const normEv = stepStickmanPhysics(
    normalRunner,
    world,
    { ...emptyInput(), left: true, jumpPressed: true, jumpHeld: true },
    dt
  );
  assert.equal(normEv.jumped, true);
  assert.equal(normalRunner.backflipActive, false, 'Settled forward running jump must not trigger backflip');
});

test('short-tap backflip and elevated-window backflip complete cleanly inside strict viewport bounds across all characters', () => {
  const dt = 1 / 60;
  const baseWorld = createDesktopWorld(1440, 900);
  openAppFromStickman(baseWorld, 'paint');
  for (let i = 0; i < 35; i++) stepDesktopWorld(baseWorld, dt);
  const paint = baseWorld.apps.find((a) => a.id === 'paint')!.currentRect;
  const floorY = baseWorld.height - TASKBAR_HEIGHT;

  const scenarios = [
    { role: 'player' as const, x: 720, y: floorY, facing: 1 as const, backLeft: true, holdFrames: 2 },
    { role: 'partner' as const, x: 45, y: floorY, facing: 1 as const, backLeft: true, holdFrames: 16 },
    { role: 'red' as const, x: 1395, y: floorY, facing: -1 as const, backLeft: false, holdFrames: 16 },
    { role: 'player' as const, x: paint.x + paint.width * 0.5, y: paint.y, facing: 1 as const, backLeft: true, holdFrames: 8 },
    { role: 'player' as const, x: 500, y: 120, facing: 1 as const, backLeft: true, holdFrames: 20 },
  ];

  for (const sc of scenarios) {
    const world = structuredClone(baseWorld);
    const s = createStickman(sc.role, sc.x, sc.y);
    s.facing = sc.facing;

    for (let f = 0; f < 120; f++) {
      stepStickmanPhysics(
        s,
        world,
        {
          ...emptyInput(),
          left: f === 0 ? sc.backLeft : false,
          right: f === 0 ? !sc.backLeft : false,
          jumpPressed: f === 0,
          jumpHeld: f < sc.holdFrames,
        },
        dt
      );
      assertAllPointsWithinBounds(
        `${sc.role}@(${Math.round(sc.x)},${Math.round(sc.y)}) f=${f}`,
        s,
        world.width,
        world.height
      );
    }

    assert.equal(s.backflipActive, false, 'Backflip must finish and never stay stuck active');
  }
});

test('backflip-only head height is roughly half of normal jump lift while maintaining smooth physically grounded rotation around head', () => {
  const dt = 1 / 60;
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  // Normal forward jump (head lift)
  const jumper = createStickman('player', 700, floorY);
  const normalStartY = jumper.points.head.y;
  let normalMinY = normalStartY;
  for (let f = 0; f < 90; f++) {
    stepStickmanPhysics(
      jumper,
      world,
      { ...emptyInput(), jumpPressed: f === 0, jumpHeld: f < 45 },
      dt
    );
    normalMinY = Math.min(normalMinY, jumper.points.head.y);
  }
  const normalLift = normalStartY - normalMinY;

  // Head-pivot backflip jump
  const flipper = createStickman('player', 700, floorY);
  const flipStartY = flipper.points.head.y;
  let flipMinY = flipStartY;
  let flipMinPelvisY = flipper.points.pelvis.y;
  let flipFrames = 0;
  let maxTuckOmega = 0;
  let extendOmega = Infinity;
  for (let f = 0; f < 90; f++) {
    stepStickmanPhysics(
      flipper,
      world,
      { ...emptyInput(), left: f === 0, jumpPressed: f === 0, jumpHeld: f < 45 },
      dt
    );
    flipMinY = Math.min(flipMinY, flipper.points.head.y);
    flipMinPelvisY = Math.min(flipMinPelvisY, flipper.points.pelvis.y);
    if (!flipper.grounded) flipFrames++;
    if (flipper.backflipActive) {
      const om = Math.abs(flipper.backflipAngVel ?? 0);
      if ((flipper.backflipTuck ?? 0) > 0.75) {
        maxTuckOmega = Math.max(maxTuckOmega, om);
      } else if ((flipper.backflipProgress ?? 0) > 0.78 && om > 0.1) {
        extendOmega = Math.min(extendOmega, om);
      }
    }
  }
  const flipLift = flipStartY - flipMinY;

  assert.ok(
    flipLift >= normalLift * 0.42 && flipLift <= normalLift * 0.62,
    `Backflip head vertical lift (${flipLift.toFixed(1)}) should be ~half of normal jump lift (${normalLift.toFixed(1)})`
  );
  assert.ok(
    flipMinPelvisY < flipMinY - 12,
    `Head-pivot backflip should swing pelvis clearly above head at inversion (pelvisMin=${flipMinPelvisY.toFixed(1)}, headMin=${flipMinY.toFixed(1)})`
  );
  assert.ok(
    flipFrames >= 36,
    `Backflip airtime (${flipFrames} frames) should allow a clean 360° flip`
  );
  assert.ok(
    maxTuckOmega > extendOmega * 1.2,
    `Conservation of angular momentum: tucked ω (${maxTuckOmega.toFixed(2)}) must exceed extended ω (${extendOmega.toFixed(2)})`
  );
});

test('backflipping onto a higher platform adapts early to land cleanly upright on feet without forcing a 360 whip spin', () => {
  const dt = 1 / 60;
  for (const stepHeight of [64, 74]) {
    const world = createDesktopWorld(1440, 900);
    const floorY = world.height - TASKBAR_HEIGHT;
    openAppFromStickman(world, 'notepad');
    for (let i = 0; i < 35; i++) stepDesktopWorld(world, dt);

    const np = world.apps.find((a) => a.id === 'notepad')!;
    const platY = floorY - stepHeight;
    np.currentRect.y = platY;
    np.currentRect.height = 180;

    const player = createStickman('player', np.currentRect.x + np.currentRect.width + 45, floorY);
    player.facing = 1;

    const expectedFlipSign = -1; // facing=1 => backflip angle progresses negatively
    let sawEarlyRecovery = false;
    let prevAngle = 0;
    let maxOmega = 0;
    let landedFrame = -1;

    for (let f = 0; f < 80; f++) {
      stepStickmanPhysics(
        player,
        world,
        {
          ...emptyInput(),
          left: f === 0,
          jumpPressed: f === 0,
          jumpHeld: f < 30,
        },
        dt
      );
      assertAllPointsWithinBounds(`elev stepH=${stepHeight} f=${f}`, player, world.width, world.height);

      if (player.backflipActive) {
        const angle = player.backflipAngle ?? 0;
        const omega = player.backflipAngVel ?? 0;
        assert.ok(
          (angle - prevAngle) * expectedFlipSign >= -1e-6,
          `Backflip angle must never reverse direction (stepH=${stepHeight}, prev=${prevAngle.toFixed(3)}, cur=${angle.toFixed(3)})`
        );
        assert.ok(
          omega * expectedFlipSign >= -1e-6,
          `Backflip angular velocity must never reverse direction (stepH=${stepHeight}, omega=${omega.toFixed(3)})`
        );
        prevAngle = angle;
      }

      if (player.backflipRecoveringEarly) {
        sawEarlyRecovery = true;
      }
      maxOmega = Math.max(maxOmega, Math.abs(player.backflipAngVel ?? 0));

      if (player.grounded && f > 4) {
        landedFrame = f;
        break;
      }
    }

    assert.ok(landedFrame > 0, `Should land on elevated platform (stepH=${stepHeight})`);
    assert.equal(player.groundY, platY, `Should land cleanly on higher platform surface (${platY})`);
    assert.equal(sawEarlyRecovery, true, `Should engage adaptive elevated balance recovery (stepH=${stepHeight})`);
    assert.ok(maxOmega <= 16, `Recovery angular velocity must stay controlled, got ${maxOmega.toFixed(2)}`);
    assert.ok((player.backflipLandTimer ?? 0) > 0, 'Should trigger smooth backflip landing absorption');

    const p = player.points;
    assert.ok(
      p.lFoot.y > p.pelvis.y + 20 && p.rFoot.y > p.pelvis.y + 20 && p.pelvis.y > p.head.y + 20,
      'Stickman must land cleanly upright feet-first on elevated platform'
    );
  }
});
