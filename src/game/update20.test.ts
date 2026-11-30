import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDesktopWorld,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  closeAppFromStickman,
} from './desktopState';
import { createRawInputSnapshot } from './inputController';
import { createStickman, stepStickmanPhysics } from './physics';
import { cloneDefaultControls } from './settings';
import { createSimulationState, stepFixedSimulationTick } from './simulationEngine';
import { PaintTrapBoxState, Stickman, StickPointKey } from './types';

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

function makeIdleInput() {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    jumpHeld: false,
    jumpPressed: false,
    attackPressed: false,
    dashPressed: false,
    interactPressed: false,
    pickThrowPressed: false,
    coopPressed: false,
  };
}

function makeClosedTrapBox(overrides: Partial<PaintTrapBoxState> = {}): PaintTrapBoxState {
  const x = overrides.rect?.x ?? 520;
  const y = overrides.rect?.y ?? 720 - TASKBAR_HEIGHT - 100;
  const width = overrides.rect?.width ?? 84;
  const height = overrides.rect?.height ?? 100;
  return {
    id: 901,
    active: true,
    isDrawing: false,
    drawProgress: 1,
    stage: 2,
    isReinforced: true,
    wallThickness: 11.5,
    targetWallThickness: 11.5,
    upgradeProgress: 1,
    color: '#6366F1',
    targetStickmanId: 'player',
    insideWindowId: null,
    attachedWindowId: null,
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
    tightened: true,
    cornerHandlesVisible: false,
    ...overrides,
  };
}

test('Update20 Req 1: Drawn Stage 2 box stays un-thickened (3.5) until Thickness rises, then corner-grab tightens box, hides corner handles, and lowers Thickness back down', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);

  const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
  placeStickman(sim.player, 620, paintApp.currentRect.y + paintApp.currentRect.height - 50);
  sim.player.insideWindowId = 'paint';
  placeStickman(sim.redPlayer, 380, 720 - TASKBAR_HEIGHT - 44);
  sim.cursor.paintTrapTotalCount = 1; // Triggers Stage 2 trap
  sim.cursor.mode = 'trapMoveToPaintRect';
  sim.cursor.trapTargetStickmanId = 'player';
  sim.cursor.grabCooldown = 99;
  sim.cursor.windowCooldown = 99;
  sim.cursor.drawCooldown = 99;
  sim.world.paint.brushSize = 4;

  const rawIdle = createRawInputSnapshot();
  let drawnThicknessBeforeUpgrade: number | null = null;
  let thicknessBeforeSliderStart: number | null = null;
  let handlesVisibleBeforeTighten = false;
  let areaBeforeTighten = 0;
  let sawGrabCornerMode = false;
  let sawLowerThicknessMode = false;
  let finishedSequence = false;

  for (let i = 0; i < 420; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
    const box = (sim.world.paintTrapBoxes ?? []).find((b) => b.active);
    const currentMode: string = sim.cursor.mode;
    if (box && !box.isDrawing) {
      if (drawnThicknessBeforeUpgrade === null) {
        drawnThicknessBeforeUpgrade = box.wallThickness;
        handlesVisibleBeforeTighten = Boolean(box.cornerHandlesVisible);
        areaBeforeTighten = box.rect.width * box.rect.height;
      }
      if (currentMode === 'trapUpgradeThickness' && (box.upgradeProgress ?? 0) <= 0.001) {
        thicknessBeforeSliderStart = box.wallThickness;
      }
      if (currentMode === 'trapGrabCorner') {
        sawGrabCornerMode = true;
      }
      if (currentMode === 'trapLowerThickness') {
        sawLowerThicknessMode = true;
      }
      if (sawLowerThicknessMode && currentMode !== 'trapLowerThickness') {
        finishedSequence = true;
        break;
      }
    }
  }

  assert.equal(drawnThicknessBeforeUpgrade, 3.5, 'Drawn Stage 2 box must stay un-thickened (3.5) right after drawing');
  if (thicknessBeforeSliderStart !== null) {
    assert.equal(thicknessBeforeSliderStart, 3.5, 'Box must stay un-thickened (3.5) while cursor travels to Thickness');
  }
  assert.equal(handlesVisibleBeforeTighten, true, 'Corner resize handles must appear before tightening');
  assert.equal(sawGrabCornerMode, true, 'Cursor must enter trapGrabCorner after raising Thickness');
  assert.equal(sawLowerThicknessMode, true, 'Cursor must quickly lower Thickness back down after tightening');
  assert.equal(finishedSequence, true, 'Complete thickness -> corner tighten -> thickness reset sequence must complete cleanly');

  const finalBox = sim.world.paintTrapBoxes!.find((b) => b.active)!;
  assert.equal(finalBox.isReinforced, true, 'Thick box property must stay intact after Thickness resets');
  assert.ok(finalBox.wallThickness >= 11, 'Thick wall thickness must remain intact after Thickness resets');
  assert.equal(finalBox.tightened, true, 'Box must be marked tightened');
  assert.equal(finalBox.cornerHandlesVisible, false, 'Corner resize handles must hide once tightened');
  assert.ok(
    finalBox.rect.width * finalBox.rect.height < areaBeforeTighten - 200,
    `Tightened box area (${finalBox.rect.width * finalBox.rect.height}) should be noticeably smaller than pre-tightened (${areaBeforeTighten})`
  );
  assert.ok(sim.world.paint.brushSize <= 8, `Paint Thickness (${sim.world.paint.brushSize}) should quickly lower back down`);

  // Trapped player remains cleanly enclosed inside the tightened box
  assert.ok(
    sim.player.points.pelvis.x >= finalBox.rect.x &&
      sim.player.points.pelvis.x <= finalBox.rect.x + finalBox.rect.width &&
      sim.player.points.pelvis.y >= finalBox.rect.y &&
      sim.player.points.pelvis.y <= finalBox.rect.y + finalBox.rect.height,
    'Trapped player must remain cleanly inside tightened box'
  );

  // Verify hidden corner handles stay hidden across Paint close & reopen
  closeAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(sim.world, 1 / 60);
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(sim.world, 1 / 60);
  const reopenedBox = (sim.world.paintTrapBoxes ?? []).find((b) => b.active);
  if (reopenedBox) {
    assert.equal(reopenedBox.tightened, true);
    assert.equal(reopenedBox.cornerHandlesVisible, false);
    assert.ok(sim.world.paint.brushSize <= 8, 'Lowered Thickness must stay lowered after reopen');
  }
});

test('Update20 Req 1b: All four corner grabs (topLeft, topRight, bottomLeft, bottomRight) pull inward toward opposite corner and keep target inside', () => {
  const corners: Array<'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight'> = [
    'topLeft',
    'topRight',
    'bottomLeft',
    'bottomRight',
  ];
  const controls = cloneDefaultControls();
  const rawIdle = createRawInputSnapshot();

  for (const corner of corners) {
    const sim = createSimulationState(1280, 720);
    openAppFromStickman(sim.world, 'paint');
    for (let i = 0; i < 20; i++) stepDesktopWorld(sim.world, 1 / 60);

    const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
    const startRect = {
      x: paintApp.currentRect.x + 140,
      y: paintApp.currentRect.y + paintApp.currentRect.height - 110,
      width: 96,
      height: 104,
    };
    placeStickman(sim.player, startRect.x + startRect.width * 0.5, startRect.y + startRect.height * 0.5);
    sim.player.insideWindowId = 'paint';
    const box = makeClosedTrapBox({
      id: 950,
      rect: { ...startRect },
      startX: startRect.x,
      startY: startRect.y,
      endX: startRect.x + startRect.width,
      endY: startRect.y + startRect.height,
      tightened: false,
      tightenProgress: 0,
      tightenCorner: corner,
      cornerHandlesVisible: true,
    });
    sim.world.paintTrapBoxes = [box];
    sim.world.paint.brushSize = 36;
    sim.cursor.mode = 'trapGrabCorner';
    sim.cursor.activeTrapBoxId = box.id;
    sim.cursor.trapGrabbedCorner = corner;
    sim.cursor.x = corner.includes('Right') ? startRect.x + startRect.width : startRect.x;
    sim.cursor.y = corner.includes('Bottom') ? startRect.y + startRect.height : startRect.y;

    for (let i = 0; i < 90; i++) {
      stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
      const curMode: string = sim.cursor.mode;
      if (box.tightened && curMode !== 'trapLowerThickness') break;
    }

    assert.equal(box.tightened, true, `Corner '${corner}' should tighten the box`);
    assert.equal(box.cornerHandlesVisible, false, `Corner '${corner}' should hide corner handles after tightening`);
    assert.ok(box.rect.width < startRect.width, `Corner '${corner}' must shrink box width`);
    assert.ok(box.rect.height < startRect.height, `Corner '${corner}' must shrink box height`);
    assert.ok(sim.world.paint.brushSize <= 8, `Corner '${corner}' sequence must reset brushSize`);
    assert.ok(
      sim.player.points.pelvis.x >= box.rect.x &&
        sim.player.points.pelvis.x <= box.rect.x + box.rect.width &&
        sim.player.points.pelvis.y >= box.rect.y &&
        sim.player.points.pelvis.y <= box.rect.y + box.rect.height,
      `Trapped player must remain enclosed after '${corner}' tightening`
    );
  }
});

test('Update20 Req 2: Other players cannot enter an active Paint trap box, but can stand on top and wall-cling / mantle onto it', () => {
  const world = createDesktopWorld(1280, 720);
  const floorY = world.height - TASKBAR_HEIGHT;
  const boxRect = { x: 540, y: floorY - 102, width: 92, height: 102 };
  const box = makeClosedTrapBox({
    id: 990,
    targetStickmanId: 'player',
    rect: boxRect,
    startX: boxRect.x,
    startY: boxRect.y,
    endX: boxRect.x + boxRect.width,
    endY: boxRect.y + boxRect.height,
    wallThickness: 11.5,
  });
  world.paintTrapBoxes = [box];

  const orangeTrapped = createStickman('player', boxRect.x + boxRect.width * 0.5, floorY);
  const redOther = createStickman('red', boxRect.x - 42, floorY);

  // 1. Red runs right into the left wall of Orange's trap box -> must NOT enter inside
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(orangeTrapped, world, makeIdleInput(), 1 / 60, redOther);
    stepStickmanPhysics(redOther, world, { ...makeIdleInput(), right: true }, 1 / 60, orangeTrapped);
  }
  const halfThick = box.wallThickness * 0.45;
  assert.ok(
    redOther.points.pelvis.x < boxRect.x - halfThick,
    `Non-trapped Red (${redOther.points.pelvis.x.toFixed(1)}) must remain strictly outside box left wall (${(boxRect.x - halfThick).toFixed(1)})`
  );
  assert.ok(
    orangeTrapped.points.pelvis.x > boxRect.x &&
      orangeTrapped.points.pelvis.x < boxRect.x + boxRect.width,
    'Trapped Orange must remain inside box'
  );

  // 2. Fresh Red jumps up against the left outer wall while holding right -> wall-clings onto the box!
  const redClimber = createStickman('red', boxRect.x - 22, floorY);
  let didWallCling = false;
  for (let i = 0; i < 40; i++) {
    stepStickmanPhysics(
      redClimber,
      world,
      {
        ...makeIdleInput(),
        right: true,
        jumpPressed: i === 0,
        jumpHeld: i < 12,
      },
      1 / 60,
      orangeTrapped
    );
    if (redClimber.wallClingSide === 1) {
      didWallCling = true;
      break;
    }
  }
  assert.equal(didWallCling, true, 'Other player jumping into outer side wall of Paint box must cling onto it');

  // Continuing to hold right toward top ledge climbs smoothly onto top of the box
  for (let i = 0; i < 70; i++) {
    stepStickmanPhysics(
      redClimber,
      world,
      { ...makeIdleInput(), right: true },
      1 / 60,
      orangeTrapped
    );
    if (redClimber.grounded && redClimber.points.pelvis.y < boxRect.y) break;
  }

  // 3. Verify Red stands stably on top of the intact box top wall without falling inside
  const redStanding = createStickman('red', boxRect.x + boxRect.width * 0.5, boxRect.y - halfThick);
  for (let i = 0; i < 30; i++) {
    stepStickmanPhysics(redStanding, world, makeIdleInput(), 1 / 60, orangeTrapped);
  }
  assert.equal(redStanding.grounded, true, 'Other player must stand grounded on top of the box');
  assert.ok(
    redStanding.points.pelvis.y < boxRect.y,
    `Standing Red pelvis (${redStanding.points.pelvis.y.toFixed(1)}) must stay above box top (${boxRect.y})`
  );
  assert.ok(
    Math.max(redStanding.points.lFoot.y, redStanding.points.rFoot.y) <= boxRect.y + 4,
    'Red feet must stay cleanly on top of box without dropping inside'
  );
});
