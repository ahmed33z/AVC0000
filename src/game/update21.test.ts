import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closeAppFromStickman,
  createDesktopWorld,
  handlePaintWorldPointerDown,
  handlePaintWorldPointerMove,
  minimizeAppFromStickman,
  openAppFromStickman,
  pointInRect,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
} from './desktopState';
import {
  buildCurvedLiftPlan,
  canKidnappedPlayerHitCursor,
  curvedLiftTimeToParam,
  evaluateCurvedLiftPosition,
  findRecycleBinBlockerWindow,
  getAllTrapBoxHandles,
  getPaintDrawingWindowBounds,
  getTrapBoxHandleCoords,
  isStickmanFreeForKidnap,
  isStickmanProtectedByHiddenPaintTrap,
} from './cursorKidnap';
import { createCursorEnemy, stepCursorAndCreatures } from './cursorAi';
import { createRawInputSnapshot } from './inputController';
import {
  beginPaintStroke,
  computePaintLayout,
  continuePaintStroke,
  endPaintStroke,
  hasPaintInkInWorldRect,
  isPaintCanvasBlank,
} from './paintEngine';
import { ensurePaintToolsInitialized, stepPaintToolPhysics } from './paintToolCombat';
import { createStickman } from './physics';
import { cloneDefaultControls } from './settings';
import { createSimulationState, stepFixedSimulationTick } from './simulationEngine';
import { CursorActionMode, PaintTrapBoxState, Stickman, StickPointKey, TrapBoxHandle } from './types';

function placeStickman(st: Stickman, cx: number, cy: number): void {
  const dx = cx - st.points.pelvis.x;
  const dy = cy - st.points.pelvis.y;
  for (const k of Object.keys(st.points) as StickPointKey[]) {
    st.points[k].x += dx;
    st.points[k].y += dy;
    st.points[k].prevX = st.points[k].x;
    st.points[k].prevY = st.points[k].y;
  }
  st.grounded = false;
  st.standingSurface = null;
}

function makeClosedTrapBox(overrides: Partial<PaintTrapBoxState> = {}): PaintTrapBoxState {
  const x = overrides.rect?.x ?? 520;
  const y = overrides.rect?.y ?? 260;
  const width = overrides.rect?.width ?? 92;
  const height = overrides.rect?.height ?? 104;
  return {
    id: 921,
    active: true,
    isDrawing: false,
    drawProgress: 1,
    stage: 1,
    isReinforced: false,
    wallThickness: 3.5,
    targetWallThickness: 3.5,
    upgradeProgress: 0,
    color: '#6366F1',
    targetStickmanId: 'player',
    insideWindowId: 'paint',
    attachedWindowId: 'paint',
    rect: { x, y, width, height },
    startX: x,
    startY: y,
    endX: x + width,
    endY: y + height,
    soloHits: 0,
    soloHitsRequired: 3,
    hitCooldown: 0,
    hitFlash: 0,
    shakeTimer: 0,
    walls: {
      top: { intact: true, melt: 0, erased: false, hitFlash: 0 },
      right: { intact: true, melt: 0, erased: false, hitFlash: 0 },
      bottom: { intact: true, melt: 0, erased: false, hitFlash: 0 },
      left: { intact: true, melt: 0, erased: false, hitFlash: 0 },
    },
    tightened: false,
    cornerHandlesVisible: false,
    ...overrides,
  };
}

test('Update21 Req 1a: Paint trap box creation stays strictly inside Paint Studio window bounds and never draws outside Paint Studio', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  const rawIdle = createRawInputSnapshot();

  // Case 1: Player is standing OUTSIDE Paint Studio on desktop floor -> Paint trap must NOT be drawn outside Paint Studio
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);
  const paintBounds = getPaintDrawingWindowBounds(sim.world);
  assert.ok(paintBounds, 'Open Paint Studio should expose valid drawing bounds');

  // Put player far to the right outside Paint Studio window
  placeStickman(sim.player, 1140, 720 - TASKBAR_HEIGHT - 44);
  sim.player.insideWindowId = null;
  sim.cursor.mode = 'trapMoveToTarget';
  sim.cursor.trapTargetStickmanId = 'player';
  sim.cursor.grabCooldown = 99;
  sim.cursor.windowCooldown = 99;

  for (let i = 0; i < 40; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
  }
  assert.equal(
    (sim.world.paintTrapBoxes ?? []).filter((b) => b.active).length,
    0,
    'Cursor must NOT draw a Paint trap box outside the Paint Studio window'
  );

  // Case 2: Player is INSIDE Paint Studio -> trap box is drawn strictly inside Paint Studio bounds
  placeStickman(sim.player, paintBounds!.x + paintBounds!.width * 0.5, paintBounds!.y + paintBounds!.height - 46);
  sim.player.insideWindowId = 'paint';
  sim.cursor.mode = 'trapMoveToPaintRect';
  sim.cursor.trapTargetStickmanId = 'player';
  sim.cursor.paintTrapTotalCount = 0;

  let createdBox: PaintTrapBoxState | undefined;
  for (let i = 0; i < 360; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
    createdBox = (sim.world.paintTrapBoxes ?? []).find((b) => b.active && !b.isDrawing);
    if (createdBox) break;
  }

  assert.ok(createdBox, 'Trap box should be created when player is inside Paint Studio');
  const livePaintBounds = getPaintDrawingWindowBounds(sim.world)!;
  const paintWin = sim.world.apps.find((a) => a.id === 'paint')!;
  assert.ok(livePaintBounds, 'Paint Studio must remain open with valid live bounds');
  assert.ok(
    createdBox!.rect.x >= livePaintBounds.x - 0.5 &&
      createdBox!.rect.y >= livePaintBounds.y - 0.5 &&
      createdBox!.rect.x + createdBox!.rect.width <= livePaintBounds.x + livePaintBounds.width + 0.5 &&
      createdBox!.rect.y + createdBox!.rect.height <= livePaintBounds.y + livePaintBounds.height + 0.5 &&
      createdBox!.rect.x >= paintWin.currentRect.x &&
      createdBox!.rect.y >= paintWin.currentRect.y &&
      createdBox!.rect.x + createdBox!.rect.width <= paintWin.currentRect.x + paintWin.currentRect.width &&
      createdBox!.rect.y + createdBox!.rect.height <= paintWin.currentRect.y + paintWin.currentRect.height,
    `Trap box (${JSON.stringify(createdBox!.rect)}) must stay strictly inside Paint bounds (${JSON.stringify(livePaintBounds)})`
  );
});

test('Update21 Req 1b: Minimizing or closing Paint Studio prevents Cursor from grabbing, pulling, or throwing a trapped player into Recycle Bin', () => {
  const scenarios: Array<'minimize' | 'close'> = ['minimize', 'close'];
  const controls = cloneDefaultControls();
  const rawIdle = createRawInputSnapshot();

  for (const action of scenarios) {
    const sim = createSimulationState(1280, 720);
    openAppFromStickman(sim.world, 'paint');
    for (let i = 0; i < 25; i++) stepDesktopWorld(sim.world, 1 / 60);

    const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
    const boxRect = {
      x: paintApp.currentRect.x + 120,
      y: paintApp.currentRect.y + paintApp.currentRect.height - 110,
      width: 90,
      height: 100,
    };
    placeStickman(sim.player, boxRect.x + boxRect.width * 0.5, boxRect.y + boxRect.height * 0.5);
    sim.player.insideWindowId = 'paint';
    sim.world.paintTrapBoxes = [
      makeClosedTrapBox({
        id: 940,
        rect: boxRect,
        startX: boxRect.x,
        startY: boxRect.y,
        endX: boxRect.x + boxRect.width,
        endY: boxRect.y + boxRect.height,
        targetStickmanId: 'player',
      }),
    ];

    if (action === 'minimize') {
      minimizeAppFromStickman(sim.world, 'paint');
    } else {
      closeAppFromStickman(sim.world, 'paint');
    }
    for (let i = 0; i < 25; i++) stepDesktopWorld(sim.world, 1 / 60);

    assert.equal(
      isStickmanProtectedByHiddenPaintTrap(sim.world, 'player'),
      true,
      `Trapped player must be protected when Paint is ${action}d`
    );

    // Even if Cursor was already moving to bin-grab or spin-grab the trapped player, it must abort immediately
    sim.cursor.mode = 'binGrabApproach';
    sim.cursor.targetStickmanId = 'player';
    sim.cursor.x = sim.player.points.rFoot.x;
    sim.cursor.y = sim.player.points.rFoot.y;

    for (let i = 0; i < 60; i++) {
      stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
      assert.equal(sim.player.cursorGrabbed, false, `Cursor must NOT grab player when Paint is ${action}d`);
      assert.equal(sim.player.trappedInBin, false, `Cursor must NOT throw player into Recycle Bin when Paint is ${action}d`);
      assert.equal(sim.world.recycleBin.trappedCharacterId, null);
    }
    assert.equal(sim.cursor.mode, 'stalk', 'Cursor must back off to stalk instead of kidnapping hidden trapped player');
  }
});

test('Update21 Req 2: Trapped player inside standard OR large/thick Paint box can self-rescue using Eyedropper (water) or Eraser from inside', () => {
  const toolCases: Array<{ isReinforced: boolean; tool: 'eyedropper' | 'eraser' }> = [
    { isReinforced: false, tool: 'eyedropper' },
    { isReinforced: false, tool: 'eraser' },
    { isReinforced: true, tool: 'eyedropper' },
    { isReinforced: true, tool: 'eraser' },
  ];

  for (const tc of toolCases) {
    const world = createDesktopWorld(1280, 720);
    openAppFromStickman(world, 'paint');
    for (let i = 0; i < 20; i++) stepDesktopWorld(world, 1 / 60);

    const paintApp = world.apps.find((a) => a.id === 'paint')!;
    const boxW = tc.isReinforced ? 116 : 82;
    const boxH = tc.isReinforced ? 112 : 98;
    const boxRect = {
      x: paintApp.currentRect.x + 110,
      y: paintApp.currentRect.y + paintApp.currentRect.height - (boxH + 12),
      width: boxW,
      height: boxH,
    };
    const box = makeClosedTrapBox({
      id: 960,
      isReinforced: tc.isReinforced,
      wallThickness: tc.isReinforced ? 11.5 : 3.5,
      targetWallThickness: tc.isReinforced ? 11.5 : 3.5,
      upgradeProgress: tc.isReinforced ? 1 : 0,
      tightened: tc.isReinforced,
      rect: { ...boxRect },
      startX: boxRect.x,
      startY: boxRect.y,
      endX: boxRect.x + boxRect.width,
      endY: boxRect.y + boxRect.height,
    });
    world.paintTrapBoxes = [box];

    const trapped = createStickman(
      'player',
      boxRect.x + boxRect.width * 0.5,
      boxRect.y + boxRect.height - 40
    );
    trapped.facing = 1;
    trapped.insideWindowId = 'paint';
    trapped.hasPaintTool = true;
    trapped.carriedPaintToolId = tc.tool;

    const cursor = createCursorEnemy(1280, 720);
    // Equip the Paint tool cleanly onto the player inside the box
    const tools = ensurePaintToolsInitialized(world);
    const targetTool = tools.find((t) => t.id === tc.tool)!;
    targetTool.status = 'carried';
    targetTool.carrierId = trapped.id;
    targetTool.x = trapped.points.rHand.x;
    targetTool.y = trapped.points.rHand.y;

    for (let i = 0; i < 42; i++) {
      const pulse = i % 5 === 0;
      if (pulse) {
        trapped.attackTimer = 0.22;
        trapped.swordSwingTimer = 0.22;
        trapped.points.rHand.x = box.rect.x + box.rect.width - 2;
        trapped.points.rHand.y = trapped.points.chest.y;
      }
      stepPaintToolPhysics(
        world,
        [trapped],
        trapped,
        { pressed: false, rawHeld: false, attackUsePressed: pulse, attackUseHeld: pulse, aimX: 1, aimY: 0 },
        true,
        1 / 60,
        cursor,
        []
      );
      if (!box.active || !box.walls.right.intact) break;
    }

    assert.equal(
      box.active && box.walls.right.intact,
      false,
      `Trapped player with ${tc.tool} inside ${tc.isReinforced ? 'thick/large' : 'standard'} box must break/melt/erase wall from inside`
    );
  }
});

test('Update21 Req 3: Box tightening requires reaching a border resize handle (edge or corner) before dragging inward', () => {
  const handles: TrapBoxHandle[] = ['right', 'left', 'top', 'bottom', 'topRight', 'bottomLeft'];
  const controls = cloneDefaultControls();
  const rawIdle = createRawInputSnapshot();

  for (const handle of handles) {
    const sim = createSimulationState(1280, 720);
    openAppFromStickman(sim.world, 'paint');
    for (let i = 0; i < 20; i++) stepDesktopWorld(sim.world, 1 / 60);

    const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
    const startRect = {
      x: paintApp.currentRect.x + 140,
      y: paintApp.currentRect.y + paintApp.currentRect.height - 110,
      width: 98,
      height: 104,
    };
    placeStickman(sim.player, startRect.x + startRect.width * 0.5, startRect.y + startRect.height * 0.5);
    sim.player.insideWindowId = 'paint';

    const box = makeClosedTrapBox({
      id: 970,
      stage: 2,
      isReinforced: true,
      wallThickness: 11.5,
      targetWallThickness: 11.5,
      upgradeProgress: 1,
      rect: { ...startRect },
      startX: startRect.x,
      startY: startRect.y,
      endX: startRect.x + startRect.width,
      endY: startRect.y + startRect.height,
      tightened: false,
      tightenProgress: 0,
      tightenCorner: handle,
      cornerHandlesVisible: true,
    });
    sim.world.paintTrapBoxes = [box];
    sim.world.paint.brushSize = 36;
    sim.cursor.mode = 'trapGrabCorner';
    sim.cursor.activeTrapBoxId = box.id;
    sim.cursor.trapGrabbedCorner = handle;

    // Place Cursor far away from the handle first — verify it does NOT shrink box until physically reaching the handle
    const handlePt = getTrapBoxHandleCoords(box.rect, handle);
    sim.cursor.x = handlePt.x + 140;
    sim.cursor.y = handlePt.y - 120;

    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
    assert.equal(box.rect.width, startRect.width, `Handle '${handle}': must not shrink before cursor reaches border handle`);
    assert.equal(box.rect.height, startRect.height, `Handle '${handle}': must not shrink before cursor reaches border handle`);

    // Verify all 8 border handles (4 corners + 4 edges) are exposed cleanly
    assert.equal(getAllTrapBoxHandles(box.rect).length, 8);

    // Step until handle is grabbed and tightened inward
    let trackedHandleDuringDrag = false;
    for (let i = 0; i < 80; i++) {
      stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
      if ((box.tightenProgress ?? 0) > 0.05 && !box.tightened) {
        const livePt = getTrapBoxHandleCoords(box.rect, handle);
        if (Math.hypot(sim.cursor.x - livePt.x, sim.cursor.y - livePt.y) < 3) {
          trackedHandleDuringDrag = true;
        }
      }
      if (box.tightened && (sim.cursor.mode as CursorActionMode) !== 'trapLowerThickness') break;
    }

    assert.equal(trackedHandleDuringDrag, true, `Cursor must stay locked onto '${handle}' border handle while dragging inward`);
    assert.equal(box.tightened, true, `Handle '${handle}' must tighten the box`);
    assert.ok(
      box.rect.width * box.rect.height < startRect.width * startRect.height - 150,
      `Handle '${handle}' must shrink box area`
    );
  }
});

test('Update21 Req 4: 7-step leg-grab sequence triggers after 2 hits, locks out counter-hits (Steps 3-7), spins & grabs leg, lifts on curved arc (fast then top slowdown), transits steadily, and tosses into Recycle Bin', () => {
  // Part A: Curved lift shape & speed profile unit checks
  const binRect = { x: 40, y: 40, width: 72, height: 84 };
  const plan = buildCurvedLiftPlan(720, 620, binRect, 1280, 720);
  const p0 = evaluateCurvedLiftPosition(plan, 0);
  const pMid = evaluateCurvedLiftPosition(plan, 0.5);
  const pEnd = evaluateCurvedLiftPosition(plan, 1);

  // Smooth curve must NOT be a sharp 90-degree L-corner AND only lifts a small clearance height
  assert.ok(pMid.x < p0.x && pMid.x > pEnd.x, 'Curved lift midpoint X must progress smoothly toward bin');
  assert.ok(pMid.y < p0.y, 'Curved lift midpoint Y must rise smoothly');
  const liftHeight = p0.y - pEnd.y;
  assert.ok(
    liftHeight >= 50 && liftHeight <= 95,
    `Step 5 lift height must be a small ground clearance (~78px), got ${liftHeight.toFixed(1)}px`
  );
  const slopeStart = (curvedLiftTimeToParam(0.1) - curvedLiftTimeToParam(0)) / 0.1;
  const slopeTop = (curvedLiftTimeToParam(1.0) - curvedLiftTimeToParam(0.88)) / 0.12;
  assert.ok(slopeStart > 1.4, `Lift must start fast (initial normalized rate=${slopeStart.toFixed(2)})`);
  assert.ok(slopeTop < 0.45, `Lift must briefly slow down near top of arc (top rate=${slopeTop.toFixed(2)})`);

  // Part B: Full 7-step state-machine execution
  const sim = createSimulationState(1280, 720);
  const floorY = 720 - TASKBAR_HEIGHT;
  placeStickman(sim.player, 760, floorY - 44);
  sim.player.insideWindowId = null;

  // Step 1: Cursor attempts grab -> 1st strike/block recoils without starting spin windup
  sim.cursor.mode = 'binGrabApproach';
  sim.cursor.targetStickmanId = 'player';
  sim.cursor.x = sim.player.points.chest.x + 18;
  sim.cursor.y = sim.player.points.chest.y;
  sim.cursor.stunTimer = 0;
  sim.player.attackTimer = 0.2;

  stepCursorAndCreatures(sim.cursor, [], sim.world, sim.player, 1 / 60);
  assert.equal(sim.cursor.grabAttemptDefenseCount, 1, '1st hit/block increments defense count to 1');
  assert.equal(sim.cursor.mode, 'binGrabApproach', '1st hit must stay in grab-attempt flow (not spin yet)');
  assert.equal(canKidnappedPlayerHitCursor(sim.cursor, 'player'), true);

  // Advance past brief recoil & 0.22s defense cooldown, then trigger 2nd strike/block -> Step 3 spin wind-up
  for (let i = 0; i < 16; i++) {
    sim.player.attackTimer = 0;
    stepCursorAndCreatures(sim.cursor, [], sim.world, sim.player, 1 / 60);
  }
  sim.cursor.x = sim.player.points.chest.x + 18;
  sim.cursor.y = sim.player.points.chest.y;
  sim.cursor.stunTimer = 0;
  sim.player.attackTimer = 0.2;
  stepCursorAndCreatures(sim.cursor, [], sim.world, sim.player, 1 / 60);

  assert.equal(sim.cursor.mode, 'binSpinWindup', '2nd hit/block triggers Step 3 fast spin wind-up');
  assert.equal(sim.cursor.kidnapLockTargetId, 'player', 'Lock target is set on kidnapped player');
  assert.equal(
    canKidnappedPlayerHitCursor(sim.cursor, 'player'),
    false,
    'Steps 3-7 lockout: kidnapped player cannot hit/block Cursor during binSpinWindup'
  );

  // Verify player attack during Step 3 spin does NOT stun or cancel Cursor
  const spinModesSeen = new Set<string>();
  let maxSpinDelta = 0;
  let prevSpin = sim.cursor.spinAngle ?? 0;
  let curveSpeedStart = 0;
  let curveSpeedTop = 0;
  const transitSpeeds: number[] = [];
  let tossedIntoBin = false;

  for (let i = 0; i < 240; i++) {
    spinModesSeen.add(sim.cursor.mode);
    // Repeatedly try punching Cursor during Steps 3-7 to confirm lockout holds
    if (sim.cursor.mode !== 'binRightClick') {
      sim.player.attackTimer = 0.2;
      sim.player.swordSwingTimer = 0.2;
      assert.equal(
        canKidnappedPlayerHitCursor(sim.cursor, 'player'),
        false,
        `Kidnapped player must remain locked out from hitting Cursor during ${sim.cursor.mode}`
      );
    }

    const prevX = sim.cursor.x;
    const prevY = sim.cursor.y;
    const prevMode: CursorActionMode = sim.cursor.mode;
    const prevProgress = sim.cursor.kidnapLiftProgress ?? 0;

    stepCursorAndCreatures(sim.cursor, [], sim.world, sim.player, 1 / 60);
    assert.equal(sim.cursor.stunTimer, 0, `Locked-out player attack must never stun Cursor during ${prevMode}`);

    if (prevMode === 'binSpinWindup' && sim.cursor.mode === 'binSpinWindup') {
      maxSpinDelta = Math.max(maxSpinDelta, (sim.cursor.spinAngle ?? 0) - prevSpin);
      prevSpin = sim.cursor.spinAngle ?? 0;
    }

    if (sim.cursor.mode === 'binCurveLift') {
      const spd = Math.hypot(sim.cursor.x - prevX, sim.cursor.y - prevY) / (1 / 60);
      if (prevProgress < 0.25 && curveSpeedStart === 0) curveSpeedStart = spd;
      if ((sim.cursor.kidnapLiftProgress ?? 0) > 0.82 && (sim.cursor.kidnapLiftProgress ?? 0) < 0.99) {
        curveSpeedTop = spd;
      }
    }

    if (sim.cursor.mode === 'binSteadyTransit') {
      const spd = Math.hypot(sim.cursor.x - prevX, sim.cursor.y - prevY) / (1 / 60);
      if (spd > 50) transitSpeeds.push(spd);
    }

    if (sim.player.trappedInBin) {
      tossedIntoBin = true;
      break;
    }
  }

  assert.ok(maxSpinDelta > 0.3, 'Step 3 spin wind-up must rotate rapidly');
  assert.ok(spinModesSeen.has('binSpinWindup'), 'Must pass through Step 3 binSpinWindup');
  assert.ok(spinModesSeen.has('binCurveLift'), 'Must pass through Step 5 binCurveLift');
  assert.ok(spinModesSeen.has('binSteadyTransit'), 'Must pass through Step 6 binSteadyTransit');
  assert.ok(spinModesSeen.has('binTossDrop'), 'Must pass through Step 7 binTossDrop');
  assert.ok(
    curveSpeedStart > curveSpeedTop * 1.8,
    `Step 5 lift must start fast (${curveSpeedStart.toFixed(1)} px/s) and slow near top (${curveSpeedTop.toFixed(1)} px/s)`
  );
  assert.ok(transitSpeeds.length > 0, 'Must record steady transit frames');
  const avgTransit = transitSpeeds.reduce((a, b) => a + b, 0) / transitSpeeds.length;
  assert.ok(
    avgTransit >= 360 && avgTransit <= 480,
    `Step 6 steady transit speed (${avgTransit.toFixed(1)} px/s) must be normal steady speed (~420 px/s)`
  );
  assert.equal(tossedIntoBin, true, 'Step 7 must toss the player into the Recycle Bin');
  assert.equal(sim.world.recycleBin.trappedCharacterId, 'orange');
});

test('Update21 Req 5: Kidnap Rule — Cursor forbids grabbing/dragging/throwing trapped or enclosed players and only kidnaps completely free players', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  const rawIdle = createRawInputSnapshot();
  const floorY = 720 - TASKBAR_HEIGHT;

  // Case A: Player enclosed in an OPEN Paint Studio trap box -> strictly forbidden
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 25; i++) stepDesktopWorld(sim.world, 1 / 60);
  const paintBounds = getPaintDrawingWindowBounds(sim.world)!;
  const boxRect = {
    x: paintBounds.x + 80,
    y: paintBounds.y + paintBounds.height - 102,
    width: 92,
    height: 100,
  };
  placeStickman(sim.player, boxRect.x + boxRect.width * 0.5, boxRect.y + boxRect.height - 40);
  sim.player.insideWindowId = 'paint';
  // Keep bystanders far away on desktop so interveningRescuer doesn't steal focus from checking stalk fallback
  placeStickman(sim.redPlayer, 1180, floorY - 44);
  placeStickman(sim.partner, 1180, floorY - 44);
  sim.world.paintTrapBoxes = [
    makeClosedTrapBox({
      id: 980,
      rect: boxRect,
      startX: boxRect.x,
      startY: boxRect.y,
      endX: boxRect.x + boxRect.width,
      endY: boxRect.y + boxRect.height,
      targetStickmanId: 'player',
    }),
  ];
  assert.equal(isStickmanFreeForKidnap(sim.world, sim.player), false, 'Player inside Paint box is NOT free for kidnap');

  sim.cursor.mode = 'binGrabApproach';
  sim.cursor.targetStickmanId = 'player';
  sim.cursor.x = sim.player.points.rFoot.x;
  sim.cursor.y = sim.player.points.rFoot.y;
  const forbiddenKidnapModes = new Set<CursorActionMode>([
    'binGrabApproach',
    'binGrabCarry',
    'binSpinWindup',
    'binCurveLift',
    'binSteadyTransit',
    'binTossDrop',
  ]);
  for (let i = 0; i < 30; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
    if (i === 0) {
      assert.equal(sim.cursor.mode, 'stalk', 'Must immediately back off from binGrabApproach to stalk');
    }
    assert.equal(sim.player.cursorGrabbed, false);
    assert.equal(sim.player.trappedInBin, false);
    assert.equal(
      forbiddenKidnapModes.has(sim.cursor.mode),
      false,
      `Cursor must NEVER enter kidnap mode '${sim.cursor.mode}' for trapped player`
    );
  }

  // Case B: Player trapped in Selection Box cage on desktop -> strictly forbidden
  sim.world.paintTrapBoxes = [];
  placeStickman(sim.player, 180, floorY - 44);
  sim.player.insideWindowId = null;
  sim.world.selectionCages.push({
    active: true,
    isDragging: false,
    targetStickmanId: 'player',
    rect: { x: 120, y: floorY - 114, width: 112, height: 114 },
    startX: 120,
    startY: floorY - 114,
    endX: 232,
    endY: floorY,
    dragProgress: 1,
    allyMeleeHits: 0,
    swordHits: 0,
    insideMeleeHits: 0,
    hitCooldown: 0,
    hitFlash: 0,
    shakeTimer: 0,
  });
  assert.equal(isStickmanFreeForKidnap(sim.world, sim.player), false, 'Player inside Selection Box is NOT free for kidnap');

  // Case C: Player inside a minimized/closed window state -> strictly forbidden
  sim.world.selectionCages = [];
  sim.player.insideWindowId = 'paint';
  minimizeAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 20; i++) stepDesktopWorld(sim.world, 1 / 60);
  assert.equal(isStickmanFreeForKidnap(sim.world, sim.player), false, 'Player inside minimized window is NOT free');

  // Case D: Completely free player on desktop -> eligible
  placeStickman(sim.player, 680, floorY - 44);
  sim.player.insideWindowId = null;
  assert.equal(isStickmanFreeForKidnap(sim.world, sim.player), true, 'Completely free player is eligible for kidnap');
});

test('Update21 Req 6: Cursor clears windows covering the Recycle Bin before right-clicking it', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  const rawIdle = createRawInputSnapshot();

  // Trap player in Recycle Bin and position Notepad directly over Recycle Bin
  openAppFromStickman(sim.world, 'notepad');
  for (let i = 0; i < 25; i++) stepDesktopWorld(sim.world, 1 / 60);
  const notepad = sim.world.apps.find((a) => a.id === 'notepad')!;
  const binRect = sim.world.recycleBin.rect;
  notepad.currentRect.x = Math.max(0, binRect.x - 10);
  notepad.currentRect.y = Math.max(0, binRect.y - 10);

  assert.equal(findRecycleBinBlockerWindow(sim.world)?.id, 'notepad', 'Notepad should overlap Recycle Bin');

  sim.player.trappedInBin = true;
  sim.world.recycleBin.trappedCharacterId = 'orange';
  sim.cursor.mode = 'binRightClick';
  sim.cursor.modeTimer = 0;

  let clearedBeforeContextMenu = false;
  for (let i = 0; i < 240; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
    if (sim.world.contextMenu.isOpen && sim.world.contextMenu.targetKind === 'recycleBin') {
      clearedBeforeContextMenu = findRecycleBinBlockerWindow(sim.world) === null;
      break;
    }
  }

  assert.equal(
    clearedBeforeContextMenu,
    true,
    'Cursor must clear/move Notepad off the Recycle Bin BEFORE right-clicking to open its Context Menu'
  );
  assert.equal(pointInRect(binRect.x + binRect.width * 0.5, binRect.y + binRect.height * 0.5, notepad.currentRect) && notepad.status === 'open', false);
});

test('Update21 Req 7: Cursor erases scribbles before drawing, persists activeTask on hit interruption, and locks player scribbling while Pencil is selected', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  const rawIdle = createRawInputSnapshot();

  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 25; i++) stepDesktopWorld(sim.world, 1 / 60);
  const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
  computePaintLayout(paintApp.currentRect, sim.world.paint);

  // 1. Add player scribbles across the target canvas center before Cursor draws
  sim.world.paint.color = '#1E293B';
  sim.world.paint.brushSize = 14;
  beginPaintStroke(sim.world.paint, 120, 95);
  continuePaintStroke(sim.world.paint, 165, 115);
  continuePaintStroke(sim.world.paint, 195, 130);
  endPaintStroke(sim.world.paint);
  assert.equal(isPaintCanvasBlank(sim.world.paint), false, 'Scribbles must exist on Paint canvas');

  const cr = sim.world.paint.layout.canvasRect;
  const centerZone = {
    x: cr.x + cr.width * 0.2,
    y: cr.y + cr.height * 0.2,
    width: cr.width * 0.6,
    height: cr.height * 0.6,
  };
  assert.equal(hasPaintInkInWorldRect(sim.world.paint, centerZone), true);

  // Trigger draw task + verify Eraser runs first, persists through a hit interruption, then locks Pencil
  sim.cursor.mode = 'drawMoveToPaint';
  sim.cursor.drawEscalationStage = 0;
  sim.cursor.preferredDrawKind = 'blackSwordsman';
  sim.cursor.grabCooldown = 99;
  sim.cursor.paintTrapCooldown = 99;

  let sawEraserTool = false;
  let clearedScribblesBeforeBrush = false;
  let injectedHit = false;
  let preservedTaskAfterHit = false;
  let sawPencilLock = false;
  let blockedScribbleWhilePencilLocked = false;
  let startedDrawingCreature = false;

  for (let i = 0; i < 420; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);

    if (sim.world.paint.tool === 'eraser') {
      sawEraserTool = true;
    }

    // Interrupt/hit Cursor mid-task while it is in Paint preparing/erasing
    if (!injectedHit && sawEraserTool && sim.cursor.activeTask?.kind === 'draw_creature') {
      injectedHit = true;
      sim.cursor.stunTimer = 0;
      placeStickman(sim.redPlayer, sim.cursor.x - 16, sim.cursor.y);
      sim.redPlayer.facing = 1;
      sim.redPlayer.attackTimer = 0.22;
      stepCursorAndCreatures(
        sim.cursor,
        sim.creatures,
        sim.world,
        sim.player,
        1 / 60,
        false,
        [],
        sim.player,
        undefined,
        [sim.player, sim.redPlayer]
      );
      preservedTaskAfterHit =
        sim.cursor.activeTask?.kind === 'draw_creature' && sim.cursor.mode === 'drawMoveToPaint';
      placeStickman(sim.redPlayer, 90, 720 - TASKBAR_HEIGHT - 44);
    }

    if (sawEraserTool && !hasPaintInkInWorldRect(sim.world.paint, centerZone)) {
      clearedScribblesBeforeBrush = true;
    }

    if (sim.world.paint.cursorPencilLocked) {
      sawPencilLock = true;
      // Attempt player scribble inside canvas while Cursor holds Pencil -> must be blocked
      const revBefore = sim.world.paint.revision;
      const testPx = cr.x + cr.width * 0.25;
      const testPy = cr.y + cr.height * 0.25;
      handlePaintWorldPointerDown(sim.world, testPx, testPy);
      handlePaintWorldPointerMove(sim.world, testPx + 18, testPy + 10);
      if (sim.world.paint.revision === revBefore) {
        blockedScribbleWhilePencilLocked = true;
      }
    }

    if ((sim.cursor.mode as CursorActionMode) === 'drawing' && sim.creatures.some((c) => c.status === 'drawing')) {
      startedDrawingCreature = true;
      break;
    }
  }

  assert.equal(sawEraserTool, true, 'Cursor must select Eraser when scribbles occupy target drawing area');
  assert.equal(preservedTaskAfterHit, true, 'Cursor must remember active draw_creature task when hit mid-task');
  assert.equal(clearedScribblesBeforeBrush, true, 'Cursor must erase scribbles in target drawing zone');
  assert.equal(sawPencilLock, true, 'Cursor selecting Pencil must engage cursorPencilLocked');
  assert.equal(
    blockedScribbleWhilePencilLocked,
    true,
    'Player cannot scribble in Paint canvas while Cursor holds Pencil selection lock'
  );
  assert.equal(startedDrawingCreature, true, 'Cursor must resume and begin drawing creature after cleanup');
});
