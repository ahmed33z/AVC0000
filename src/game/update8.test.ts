import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARACTER_ORDER,
  CHARACTER_VISUAL_PROFILES,
  getCharacterVisualProfile,
} from './characterState';
import { openAppFromStickman, stepDesktopWorld } from './desktopState';
import { createRawInputSnapshot } from './inputController';
import { cloneDefaultControls } from './settings';
import {
  buildMultiplayerStateSnapshot,
  createSimulationState,
  FIXED_PHYSICS_DT,
  stepSimulationFrame,
} from './simulationEngine';

test('Fixed-timestep simulation produces identical run & jump outcomes at 30Hz, 60Hz, and 120Hz', () => {
  const simulateOneSecondAtFps = (fps: number) => {
    const sim = createSimulationState(1420, 780);
    const raw = createRawInputSnapshot();
    const controls = cloneDefaultControls();
    const dt = 1 / fps;

    // Hold right throughout and press jump on frame 10% into the second
    const jumpFrame = Math.floor(fps * 0.2);
    raw.keysHeld.add('ArrowRight');

    for (let f = 0; f < fps; f++) {
      if (f === jumpFrame) {
        raw.keysJustPressed.add('Space');
        raw.keysHeld.add('Space');
      }
      if (f === jumpFrame + Math.round(fps * 0.2)) {
        raw.keysHeld.delete('Space');
      }
      stepSimulationFrame(sim, dt, 'playing', 'red', raw, controls, true, false);
    }

    return {
      ticks: sim.physicsTick,
      x: sim.redPlayer.points.pelvis.x,
      y: sim.redPlayer.points.pelvis.y,
      actionState: sim.redPlayer.actionState,
      grounded: sim.redPlayer.grounded,
    };
  };

  const at60 = simulateOneSecondAtFps(60);
  const at120 = simulateOneSecondAtFps(120);
  const at30 = simulateOneSecondAtFps(30);

  assert.equal(at60.ticks, 60);
  assert.equal(at120.ticks, 60);
  assert.equal(at30.ticks, 60);

  assert.ok(
    Math.abs(at60.x - at120.x) < 1e-6 && Math.abs(at60.y - at120.y) < 1e-6,
    `60Hz (${at60.x}, ${at60.y}) and 120Hz (${at120.x}, ${at120.y}) must match`
  );
  assert.ok(
    Math.abs(at60.x - at30.x) < 1e-6 && Math.abs(at60.y - at30.y) < 1e-6,
    `60Hz (${at60.x}, ${at60.y}) and 30Hz (${at30.x}, ${at30.y}) must match`
  );
  assert.equal(at120.actionState, at60.actionState);
  assert.equal(at30.actionState, at60.actionState);
});

test('High-refresh-rate intermediate render frame preserves discrete tap edges until physics tick executes', () => {
  const sim = createSimulationState(1420, 780);
  const raw = createRawInputSnapshot();
  const controls = cloneDefaultControls();

  // First 120Hz frame: dt = 1/120 < FIXED_PHYSICS_DT, so 0 physics steps run
  raw.keysJustPressed.add('Space');
  raw.keysHeld.add('Space');
  const firstFrame = stepSimulationFrame(
    sim,
    1 / 120,
    'playing',
    'orange',
    raw,
    controls,
    true,
    false
  );
  assert.equal(firstFrame.stepsExecuted, 0);
  assert.equal(
    raw.keysJustPressed.has('Space'),
    true,
    'Discrete jump press must stay queued until a fixed physics tick runs'
  );

  // Second 120Hz frame: accumulator hits 1/60 -> physics tick runs and consumes the jump!
  const secondFrame = stepSimulationFrame(
    sim,
    1 / 120,
    'playing',
    'orange',
    raw,
    controls,
    true,
    false
  );
  assert.equal(secondFrame.stepsExecuted, 1);
  assert.equal(raw.keysJustPressed.has('Space'), false);
  assert.equal(sim.player.actionState, 'jump');
  assert.equal(sim.player.grounded, false);
});

test('Aimed sword throw trajectory is identical across 60Hz and 120Hz', () => {
  const runThrowAtFps = (fps: number) => {
    const sim = createSimulationState(1420, 780);
    const raw = createRawInputSnapshot();
    const controls = cloneDefaultControls();
    const dt = 1 / fps;

    sim.player.hasSword = true;

    // Hold Grab/Throw (KeyK) + aim up-right for 0.35s, then release and simulate 0.25s flight
    const holdFrames = Math.round(fps * 0.35);
    const flightFrames = Math.round(fps * 0.25);

    raw.keysJustPressed.add('KeyK');
    raw.keysHeld.add('KeyK');
    raw.keysHeld.add('ArrowUp');
    raw.keysHeld.add('ArrowRight');

    for (let f = 0; f < holdFrames; f++) {
      stepSimulationFrame(sim, dt, 'playing', 'orange', raw, controls, true, false);
    }

    // Release throw
    raw.keysHeld.delete('KeyK');
    for (let f = 0; f < flightFrames; f++) {
      stepSimulationFrame(sim, dt, 'playing', 'orange', raw, controls, true, false);
    }

    assert.equal(sim.player.hasSword, false, 'Sword must have been thrown');
    assert.equal(sim.cursor.droppedSwords.length, 1, 'Thrown sword must be active in flight');
    const sword = sim.cursor.droppedSwords[0];
    return {
      x: sword.x,
      y: sword.y,
      vx: sword.vx,
      vy: sword.vy,
    };
  };

  const s60 = runThrowAtFps(60);
  const s120 = runThrowAtFps(120);

  assert.ok(s60.vy < -100 && s60.vx > 100, 'Up-right aim must launch sword up-right');
  assert.ok(
    Math.abs(s60.x - s120.x) < 1e-4 &&
      Math.abs(s60.y - s120.y) < 1e-4 &&
      Math.abs(s60.vx - s120.vx) < 1e-4 &&
      Math.abs(s60.vy - s120.vy) < 1e-4,
    `Thrown sword trajectory at 60Hz and 120Hz must match`
  );
});

test('Explicit CharacterActionState and CharacterVisualProfile stay deterministic across states and snapshots', () => {
  const sim = createSimulationState(1420, 780);
  const raw = createRawInputSnapshot();
  const controls = cloneDefaultControls();

  // Verify visual profiles and Green removal
  assert.equal(getCharacterVisualProfile('orange').headStyle, 'hollow');
  assert.equal(getCharacterVisualProfile('red').headStyle, 'solid');
  assert.equal(getCharacterVisualProfile('red').color, '#EF4444');
  assert.deepEqual(CHARACTER_ORDER, ['orange', 'red', 'blue']);
  assert.equal('fluid' in CHARACTER_VISUAL_PROFILES, false);

  // Idle initially
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
  assert.equal(sim.redPlayer.actionState, 'idle');

  // Running updates to 'run'
  raw.keysHeld.add('ArrowRight');
  for (let i = 0; i < 12; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
  }
  assert.equal(sim.redPlayer.actionState, 'run');

  // Jump -> 'jump', then peak -> 'fall'
  raw.keysHeld.delete('ArrowRight');
  raw.keysJustPressed.add('Space');
  raw.keysHeld.add('Space');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
  assert.equal(sim.redPlayer.actionState, 'jump');
  raw.keysHeld.delete('Space');
  for (let i = 0; i < 28; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
  }
  assert.equal(sim.redPlayer.actionState, 'fall');

  // Attack -> 'attack'
  for (let i = 0; i < 30; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
  }
  raw.keysJustPressed.add('KeyF');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
  assert.equal(sim.redPlayer.actionState, 'attack');

  // Wall-cling & smooth wall_drop state
  const browser = sim.world.apps.find((a) => a.id === 'browser')!;
  openAppFromStickman(sim.world, browser.id);
  for (let i = 0; i < 40; i++) stepDesktopWorld(sim.world, FIXED_PHYSICS_DT);
  const wallX = browser.currentRect.x;
  const wallMidY = browser.currentRect.y + browser.currentRect.height * 0.5;
  const dy = wallMidY - sim.redPlayer.points.pelvis.y;
  const dx = wallX - 18 - sim.redPlayer.points.pelvis.x;
  for (const k of Object.keys(sim.redPlayer.points) as Array<keyof typeof sim.redPlayer.points>) {
    sim.redPlayer.points[k].x += dx;
    sim.redPlayer.points[k].prevX = sim.redPlayer.points[k].x;
    sim.redPlayer.points[k].y += dy;
    sim.redPlayer.points[k].prevY = sim.redPlayer.points[k].y;
  }
  sim.redPlayer.grounded = false;
  sim.redPlayer.attackTimer = 0;
  raw.keysHeld.add('ArrowRight');
  for (let i = 0; i < 20; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
    if (sim.redPlayer.wallClingSide === 1) break;
  }
  assert.equal(sim.redPlayer.actionState, 'wall_cling');

  raw.keysJustPressed.add('ArrowDown');
  raw.keysHeld.add('ArrowDown');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
  assert.equal(sim.redPlayer.actionState, 'wall_drop');

  // Snapshot is cleanly JSON-serializable for future multiplayer sync
  const snapshot = buildMultiplayerStateSnapshot(sim, 'red');
  const roundTrip = JSON.parse(JSON.stringify(snapshot));
  assert.equal(roundTrip.activeCharacter, 'red');
  assert.equal(roundTrip.actors.red.actionState, 'wall_drop');
  assert.equal(roundTrip.actors.red.visualProfile.headStyle, 'solid');
  assert.equal(roundTrip.actors.orange.visualProfile.headStyle, 'hollow');
  assert.equal('fluid' in roundTrip.actors, false);
});

test('Attack-thrown sword applies subtle downward gravity arc consistently across 60Hz and 120Hz', () => {
  const simulateAttackThrow = (fps: number) => {
    const sim = createSimulationState(1420, 780);
    const raw = createRawInputSnapshot();
    const controls = cloneDefaultControls();
    const dt = 1 / fps;

    sim.player.hasSword = true;
    sim.player.facing = 1;

    const holdFrames = Math.round(fps * 0.35);
    const flightFrames = Math.round(fps * 0.45);

    raw.keysJustPressed.add('KeyF');
    raw.keysHeld.add('KeyF');
    raw.keysHeld.add('ArrowRight');

    for (let f = 0; f < holdFrames; f++) {
      stepSimulationFrame(sim, dt, 'playing', 'orange', raw, controls, true, false);
    }

    raw.keysHeld.delete('KeyF');
    for (let f = 0; f < flightFrames; f++) {
      stepSimulationFrame(sim, dt, 'playing', 'orange', raw, controls, true, false);
    }

    assert.equal(sim.player.hasSword, false);
    assert.equal(sim.cursor.droppedSwords.length, 1);
    const sw = sim.cursor.droppedSwords[0];
    return { x: sw.x, y: sw.y, vx: sw.vx, vy: sw.vy, angle: sw.angle };
  };

  const s60 = simulateAttackThrow(60);
  const s120 = simulateAttackThrow(120);

  assert.ok(s60.vx > 600, 'Attack-thrown sword maintains strong horizontal throw speed');
  assert.ok(s60.vy > 80 && s60.vy < 180, `Attack-thrown sword gains subtle downward velocity from gravity (vy=${s60.vy})`);
  assert.ok(s60.angle > 0.1, 'Sword orientation rotates along downward arc');
  assert.ok(
    Math.abs(s60.x - s120.x) < 1e-4 &&
      Math.abs(s60.y - s120.y) < 1e-4 &&
      Math.abs(s60.vx - s120.vx) < 1e-4 &&
      Math.abs(s60.vy - s120.vy) < 1e-4,
    'Attack-thrown sword gravity arc must be identical across 60Hz and 120Hz'
  );
});
