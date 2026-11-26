import test from 'node:test';
import assert from 'node:assert/strict';
import {
  spawnWarningBannerSquareDissolve,
  spawnWarningPiecesSquareDissolve,
  stepSquareDissolveParticles,
} from './dissolveEffect';
import {
  createDesktopWorld,
  openAppFromStickman,
  openContextMenu,
  stepDesktopWorld,
} from './desktopState';
import {
  createCursorEnemy,
  createSketchCreatureInPaint,
  stepCursorAndCreatures,
  triggerContextMenuOption,
  type CursorAndCreaturesEvents,
} from './cursorAi';
import {
  createInputChargeState,
  createRawInputSnapshot,
  finalizeInputChargeAfterStep,
  HOLD_THROW_THRESHOLD,
  resolvePlayerInputIntent,
} from './inputController';
import { createStickman, stepStickmanPhysics } from './physics';
import { DEFAULT_CONTROL_BINDINGS } from './settings';
import {
  createSimulationState,
  FIXED_PHYSICS_DT,
  stepSimulationFrame,
} from './simulationEngine';
import { InputState, WarningBannerPiece, WarningBannerState } from './types';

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

function positionStickmanOnY(
  st: ReturnType<typeof createStickman>,
  x: number,
  footY: number
): void {
  const curFootX = (st.points.lFoot.x + st.points.rFoot.x) * 0.5;
  const curFootY = Math.max(st.points.lFoot.y, st.points.rFoot.y);
  const dx = x - curFootX;
  const dy = footY - curFootY;
  for (const key of Object.keys(st.points) as Array<keyof typeof st.points>) {
    st.points[key].x += dx;
    st.points[key].y += dy;
    st.points[key].prevX = st.points[key].x;
    st.points[key].prevY = st.points[key].y;
  }
}

test('Slower shatter + Right->Middle->Left warning piece dismiss sequencing + Right-to-Left per-fragment self-sliced dissolve', () => {
  const world = createDesktopWorld(1420, 780);
  const floorY = world.height - world.taskbarHeight;

  const makePiece = (x: number, isDismiss: boolean, clipL: number, clipR: number): WarningBannerPiece => ({
    x,
    y: floorY - 22,
    vx: 0,
    vy: 0,
    angle: 0,
    rotVel: 0,
    size: 46,
    halfW: 48,
    halfH: 21,
    grounded: true,
    insideWindowId: null,
    kind: 'shard',
    localBoxOffsetX: (clipL + clipR - 1) * 150,
    localBoxOffsetY: 0,
    bannerWidth: 300,
    bannerHeight: 46,
    triangleDetached: false,
    hasDismissLabel: isDismiss,
  });

  const banner1: WarningBannerState = {
    id: 101,
    status: 'broken',
    carrierId: null,
    carriedPart: 'banner',
    triangleDetached: false,
    x: 450,
    y: floorY - 52,
    width: 300,
    height: 46,
    vx: 0,
    vy: 0,
    angle: 0,
    grounded: true,
    flightTime: 0,
    insideWindowId: null,
    justPickedThisPress: false,
    grabHoldTime: 0,
    grabHoldSource: null,
    grabHoldPart: null,
    throwArmed: false,
    throwHoldTime: 0,
    throwDirX: 1,
    throwDirY: 0,
    cursorHitCooldown: 0,
    version: 1,
    pieces: [
      makePiece(340, false, 0, 0.34),
      makePiece(450, false, 0.33, 0.67),
      makePiece(560, true, 0.66, 1),
    ],
  };

  const banner2: WarningBannerState = {
    ...banner1,
    id: 202,
    status: 'detached',
    x: 900,
    pieces: [],
  };
  world.warningEntities.push(banner1, banner2);

  // Dismiss instance 101 pieces
  spawnWarningPiecesSquareDissolve(world, banner1);

  assert.ok((world.dissolveSprites?.length ?? 0) > 0, 'Self-sliced sprite spec should be registered');
  assert.ok(world.dissolveSquares.length >= 24, 'Warning pieces should emit pixel-square dissolve particles');

  // Verify delays follow Right -> Middle -> Left order across fragments
  const rightMinDelay = Math.min(...world.dissolveSquares.filter((s) => s.x > 500).map((s) => s.delay));
  const midMinDelay = Math.min(...world.dissolveSquares.filter((s) => s.x >= 400 && s.x <= 500).map((s) => s.delay));
  const leftMinDelay = Math.min(...world.dissolveSquares.filter((s) => s.x < 400).map((s) => s.delay));

  assert.ok(
    rightMinDelay < midMinDelay && midMinDelay < leftMinDelay,
    `Fragments must dissolve in Right (${rightMinDelay.toFixed(2)}) -> Middle (${midMinDelay.toFixed(2)}) -> Left (${leftMinDelay.toFixed(2)}) order`
  );

  // Within the rightmost fragment itself, rightmost squares must trigger before leftmost squares
  const rightPieceSquares = world.dissolveSquares.filter((s) => s.x > 500);
  const maxRx = Math.max(...rightPieceSquares.map((s) => s.x));
  const minRx = Math.min(...rightPieceSquares.map((s) => s.x));
  const rightmostSq = rightPieceSquares.find((s) => s.x === maxRx)!;
  const leftmostSq = rightPieceSquares.find((s) => s.x === minRx)!;
  assert.ok(
    rightmostSq.delay < leftmostSq.delay,
    `Within each fragment, right-to-left peel starts on right edge (r=${rightmostSq.delay.toFixed(3)} < l=${leftmostSq.delay.toFixed(3)})`
  );
  assert.equal(rightmostSq.keepVisibleWhileDelayed, true);
  assert.ok(rightmostSq.spriteId != null, 'Dissolve particle must reference self-sliced sprite');

  // Verify intact banner dismiss also uses right-to-left sprite dissolve
  world.dissolveSquares.length = 0;
  spawnWarningBannerSquareDissolve(
    world,
    banner2.x,
    banner2.y,
    banner2.width,
    banner2.height,
    banner2.angle,
    banner2.triangleDetached
  );
  const bMaxX = Math.max(...world.dissolveSquares.map((s) => s.x));
  const bMinX = Math.min(...world.dissolveSquares.map((s) => s.x));
  const bRight = world.dissolveSquares.find((s) => s.x === bMaxX)!;
  const bLeft = world.dissolveSquares.find((s) => s.x === bMinX)!;
  assert.ok(bRight.delay < bLeft.delay, 'Intact warning dissolves progressively from right to left');

  // Step particles to completion and confirm cleanup
  for (let i = 0; i < 120; i++) stepSquareDissolveParticles(world, 1 / 60);
  assert.equal(world.dissolveSquares.length, 0);
});

test('Smooth turnaround animation interpolates visual facing across centerline without slowing movement', () => {
  const world = createDesktopWorld(1420, 780);
  const floorY = world.height - world.taskbarHeight;
  const st = createStickman('player', 640, floorY);
  assert.equal(st.facing, 1);
  assert.equal(st.turnVisualFacing, 1);

  const samples: number[] = [];
  for (let i = 0; i < 16; i++) {
    stepStickmanPhysics(st, world, { ...emptyInput(), left: true }, 1 / 60);
    samples.push(st.turnVisualFacing ?? st.facing);
  }

  assert.equal(st.facing, -1, 'Logical facing switches immediately on directional input');
  assert.ok(
    samples[1] > -0.95 && samples[1] < 0.95,
    `Mid-turn visual facing must pivot smoothly instead of 1-frame snap (f1=${samples[1].toFixed(3)})`
  );
  assert.ok(samples[0] > samples[4] && samples[4] > samples[10], 'Turnaround progresses monotonically');
  assert.equal(st.turnVisualFacing, -1, 'Turnaround completes cleanly to -1 within ~0.17s');
});

test('Recycle Bin rescue via Open context menu and via 3 hits reliably triggers existing cursor-interruption distractedChase', () => {
  // 1. Rescue via immediate Open context menu
  const sim = createSimulationState(1420, 780);
  sim.player.trappedInBin = true;
  sim.world.recycleBin.trappedCharacterId = 'orange';
  sim.cursor.mode = 'binMenuNavigate';
  openContextMenu(
    sim.world,
    sim.world.recycleBin.rect.x + 60,
    sim.world.recycleBin.rect.y + 10,
    'recycleBin',
    'orange'
  );

  const ev: CursorAndCreaturesEvents = {
    grabbedPlayer: false,
    threwPlayer: false,
    openedAppId: null,
    toggledStartMenu: false,
    smashedPlayer: false,
    crushedAtEdge: false,
    startedDrawing: false,
    completedStep: false,
    awakenedCreature: false,
    interruptedDrawing: false,
    creatureHitPlayer: false,
    creatureDispelled: false,
    playerHitCreature: false,
    pickedUpSword: false,
    threwSword: false,
    capturedInBin: false,
    openedContextMenu: false,
    menuOptionTriggered: null,
    deletedPlayer: false,
    rescuedPlayer: false,
    hitRecycleBin: false,
    promotedPlayer: false,
    cursorDistracted: false,
    selectionBoxTrapped: false,
    selectionBoxBroken: false,
    hitDownloadedFile: false,
    spawnedVirus: false,
    impactX: 0,
    impactY: 0,
  };

  triggerContextMenuOption(
    sim.world,
    'open',
    [sim.player, sim.redPlayer, sim.partner],
    sim.cursor,
    sim.creatures,
    sim.redPlayer,
    ev,
    true
  );

  assert.equal(ev.rescuedPlayer, true, 'Open must rescue trapped player');
  assert.equal(ev.cursorDistracted, true, 'Rescuing via Open must trigger cursor interruption');
  assert.equal(sim.player.trappedInBin, false);
  assert.equal(sim.cursor.mode, 'distractedChase');
  assert.equal(sim.cursor.distractedTargetId, 'red');

  // 2. Also test mouse-clicked Open (queued pendingOptionId with cursorEnabled=true)
  sim.player.trappedInBin = true;
  sim.world.recycleBin.trappedCharacterId = 'orange';
  sim.cursor.mode = 'binMenuNavigate';
  openContextMenu(
    sim.world,
    sim.world.recycleBin.rect.x + 60,
    sim.world.recycleBin.rect.y + 10,
    'recycleBin',
    'orange'
  );
  triggerContextMenuOption(
    sim.world,
    'open',
    [sim.player, sim.redPlayer, sim.partner],
    sim.cursor,
    sim.creatures,
    sim.player,
    ev,
    false
  );
  const raw = createRawInputSnapshot();
  for (let i = 0; i < 15; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, DEFAULT_CONTROL_BINDINGS, true, false, true);
  }
  assert.equal(sim.player.trappedInBin, false, 'Queued Open must also rescue trapped player');
  assert.equal(sim.cursor.mode, 'distractedChase', 'Queued Open rescue must keep cursor in distractedChase');

  // 3. Rescue via 3 melee hits must also leave Cursor in distractedChase on the 3rd freeing hit
  const sim2 = createSimulationState(1420, 780);
  sim2.player.trappedInBin = true;
  sim2.world.recycleBin.trappedCharacterId = 'orange';
  sim2.cursor.mode = 'binRightClick';
  const binR = sim2.world.recycleBin.rect;
  positionStickmanOnY(sim2.redPlayer, binR.x + binR.width + 12, binR.y + binR.height);
  sim2.redPlayer.facing = -1;

  let finalEv: CursorAndCreaturesEvents = { ...ev };
  for (let hit = 0; hit < 3; hit++) {
    sim2.world.recycleBin.hitCooldown = 0;
    sim2.redPlayer.attackTimer = 0.2;
    finalEv = stepCursorAndCreatures(
      sim2.cursor,
      [],
      sim2.world,
      sim2.redPlayer,
      FIXED_PHYSICS_DT,
      false,
      [],
      sim2.redPlayer,
      undefined,
      [sim2.player, sim2.redPlayer, sim2.partner]
    );
  }
  assert.equal(finalEv.rescuedPlayer, true);
  assert.equal(finalEv.cursorDistracted, true);
  assert.equal(sim2.cursor.mode, 'distractedChase', '3rd rescuing hit must reliably keep cursor in distractedChase');
  assert.equal(sim2.cursor.distractedTargetId, 'red');
});

test('Pinned DrawnCreature continuously thrashes while pinned by a deliberately thrown triangle', () => {
  const world = createDesktopWorld(1420, 780);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  const player = createStickman('player', 300, world.height - world.taskbarHeight);
  const cursor = createCursorEnemy(world.width, world.height);

  const creature = createSketchCreatureInPaint(paintApp, 'blackSwordsman');
  creature.status = 'active';
  creature.isComplete = true;
  creature.drawnPointCount = creature.points.length;
  creature.drawnPointMask.fill(true);
  creature.pinnedByTriangleId = 77;
  const cx = creature.points[0].x;
  const cy = creature.points[0].y;

  world.warningEntities.push({
    id: 77,
    status: 'thrown',
    carrierId: null,
    carriedPart: 'triangle',
    triangleDetached: true,
    x: cx,
    y: cy,
    width: 18,
    height: 16,
    vx: 0,
    vy: 0,
    angle: 0,
    grounded: false,
    flightTime: 0.2,
    insideWindowId: null,
    justPickedThisPress: false,
    grabHoldTime: 0,
    grabHoldSource: null,
    grabHoldPart: null,
    throwArmed: false,
    throwHoldTime: 0,
    throwDirX: 1,
    throwDirY: 0,
    cursorHitCooldown: 0,
    version: 1,
    pieces: [],
    deliberatelyThrown: true,
    pinnedEnemy: { kind: 'creature', creatureId: 1 },
  });

  const headXs: number[] = [];
  const footYs: number[] = [];
  for (let i = 0; i < 15; i++) {
    stepCursorAndCreatures(cursor, [creature], world, player, FIXED_PHYSICS_DT, false);
    headXs.push(creature.points[3].x);
    footYs.push(creature.points[9].y);
  }
  const headSpan = Math.max(...headXs) - Math.min(...headXs);
  const footSpan = Math.max(...footYs) - Math.min(...footYs);
  assert.ok(headSpan > 4.5, `Pinned creature head must actively thrash (span=${headSpan.toFixed(1)})`);
  assert.ok(footSpan > 4.5, `Pinned creature legs must actively kick (span=${footSpan.toFixed(1)})`);
});

test('Tap-strike vs hold-throw: quick tap strikes without throw windup, hold transitions cleanly without forced strike first', () => {
  const raw = createRawInputSnapshot();
  const charge = createInputChargeState();

  // 1. Hold Attack past HOLD_THROW_THRESHOLD while holding sword -> never emits attackPressed first
  raw.keysHeld.add('KeyJ');
  raw.keysJustPressed.add('KeyJ');
  let everEmittedStrike = false;
  let reachedCharge = false;
  const steps = Math.ceil((HOLD_THROW_THRESHOLD + 0.06) / FIXED_PHYSICS_DT);
  for (let i = 0; i < steps; i++) {
    const res = resolvePlayerInputIntent(raw, charge, DEFAULT_CONTROL_BINDINGS, true, true, true, FIXED_PHYSICS_DT, false);
    if (res.intent.attackPressed) everEmittedStrike = true;
    if (res.attackThrowInput?.held && res.intent.throwChargeTime! >= HOLD_THROW_THRESHOLD) reachedCharge = true;
    finalizeInputChargeAfterStep(raw, charge, res.pickThrowHeld, res.attackHeld);
    raw.keysJustPressed.clear();
  }
  assert.equal(everEmittedStrike, false, 'Holding Attack for throw must NOT force an unwanted strike first');
  assert.equal(reachedCharge, true, 'Holding Attack past threshold enters throw charge cleanly');

  // Release after hold -> throws sword
  raw.keysHeld.clear();
  const releaseThrow = resolvePlayerInputIntent(raw, charge, DEFAULT_CONTROL_BINDINGS, true, true, true, FIXED_PHYSICS_DT, false);
  assert.equal(releaseThrow.intent.attackThrowReleased, true);
  assert.equal(releaseThrow.intent.attackPressed, false);
  finalizeInputChargeAfterStep(raw, charge, releaseThrow.pickThrowHeld, releaseThrow.attackHeld);

  // 2. Quick tap (< HOLD_THROW_THRESHOLD) while holding sword -> strikes cleanly on release without throwing
  raw.keysHeld.add('KeyJ');
  raw.keysJustPressed.add('KeyJ');
  for (let i = 0; i < 4; i++) {
    const res = resolvePlayerInputIntent(raw, charge, DEFAULT_CONTROL_BINDINGS, true, true, true, FIXED_PHYSICS_DT, false);
    assert.equal(res.intent.attackPressed, false, 'Press frame defers briefly to distinguish tap vs hold');
    finalizeInputChargeAfterStep(raw, charge, res.pickThrowHeld, res.attackHeld);
    raw.keysJustPressed.clear();
  }
  raw.keysHeld.clear();
  const tapRel = resolvePlayerInputIntent(raw, charge, DEFAULT_CONTROL_BINDINGS, true, true, true, FIXED_PHYSICS_DT, false);
  assert.equal(tapRel.intent.attackPressed, true, 'Quick tap release executes strike/swing');
  assert.equal(tapRel.intent.attackThrowReleased, false, 'Quick tap must NOT trigger throw');
  finalizeInputChargeAfterStep(raw, charge, tapRel.pickThrowHeld, tapRel.attackHeld);
});
