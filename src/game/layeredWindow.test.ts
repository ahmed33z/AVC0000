import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDesktopWorld,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  tryStartStickmanInteract,
} from './desktopState';
import {
  awakenDrawnCreature,
  createCursorEnemy,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
  stepCursorAndCreatures,
} from './cursorAi';
import { createFluidStick, stepFluidStick } from './fluidStick';
import { createStickman, stepStickmanPhysics } from './physics';
import { InputState } from './types';
import { findWindowSurface, getOpenWindowSurfaces } from './windowLayers';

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

function stepOpenWindow(w: number, h: number, appId: 'notepad' | 'paint' | 'browser' | 'terminal') {
  const world = createDesktopWorld(w, h);
  openAppFromStickman(world, appId);
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const app = world.apps.find((a) => a.id === appId)!;
  return { world, app, floorY: world.height - TASKBAR_HEIGHT };
}

test('Rule A: Stickman and FluidStick walk freely along inner floor and exit into open air under gravity', () => {
  const { world, app, floorY } = stepOpenWindow(1280, 760, 'paint');
  const innerY = app.currentRect.y + app.currentRect.height - 3;

  // Stickman stands inside near right border and walks out into open air
  const player = createStickman('player', app.currentRect.x + app.currentRect.width - 45, innerY);
  for (let i = 0; i < 4; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.insideWindowId, 'paint', 'Standing on Paint inner floor puts actor inside paint');

  for (let i = 0; i < 80; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.ok(player.points.pelvis.x > app.currentRect.x + app.currentRect.width + 20, 'Stickman exits right border smoothly');
  assert.equal(player.insideWindowId, null, 'Outside window resets insideWindowId to null');
  assert.ok(Math.max(player.points.lFoot.y, player.points.rFoot.y) >= floorY - 8, 'Falls down to desktop floor after exiting');

  // FluidStick stands inside near left border and walks out into open air
  const fluid = createFluidStick(app.currentRect.x + 45, innerY);
  for (let i = 0; i < 4; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.insideWindowId, 'paint', 'FluidStick on Paint inner floor has insideWindowId === paint');

  for (let i = 0; i < 80; i++) {
    stepFluidStick(fluid, world, { ...emptyInput(), left: true }, 1 / 60);
  }
  assert.ok(fluid.x < app.currentRect.x - 20, 'FluidStick exits left border smoothly');
  assert.equal(fluid.insideWindowId, null);
  assert.ok(fluid.y + 36 >= floorY - 6, 'FluidStick drops to desktop floor under gravity');
});

test('Rule B (High Jump): Jumping below lower Paint window (1280x760) lands smoothly on inner floor', () => {
  const { world, app, floorY } = stepOpenWindow(1280, 760, 'paint');
  const innerY = app.currentRect.y + app.currentRect.height - 3;
  const startX = app.currentRect.x + app.currentRect.width * 0.5;

  // Orange Stickman
  const player = createStickman('player', startX, floorY);
  let settledOnInner = false;
  for (let i = 0; i < 70; i++) {
    const inp = i === 0 ? { ...emptyInput(), jumpPressed: true, jumpHeld: true } : { ...emptyInput(), jumpHeld: i < 16 };
    stepStickmanPhysics(player, world, inp, 1 / 60);
    if (player.grounded && player.standingSurface?.kind === 'inner' && player.standingSurface.appId === 'paint') {
      settledOnInner = true;
      break;
    }
  }
  assert.equal(settledOnInner, true, 'Stickman high jump should land on Paint inner floor');
  assert.equal(player.insideWindowId, 'paint');
  assert.ok(Math.abs(Math.max(player.points.lFoot.y, player.points.rFoot.y) - innerY) < 12);

  // FluidStick (max jump ~102px): lower Paint 32px so inner floor sits ~91px above floorY (within high-jump foot clearance)
  app.dragOffsetY += 32;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);
  const fluid = createFluidStick(startX, floorY);
  let fluidLandedInner = false;
  for (let i = 0; i < 70; i++) {
    const inp = i === 0 ? { ...emptyInput(), jumpPressed: true, jumpHeld: true } : { ...emptyInput(), jumpHeld: true };
    stepFluidStick(fluid, world, inp, 1 / 60);
    if (fluid.grounded && fluid.standingSurface?.kind === 'inner' && fluid.standingSurface.appId === 'paint') {
      fluidLandedInner = true;
      break;
    }
  }
  assert.equal(fluidLandedInner, true, 'FluidStick high jump should land on Paint inner floor');
  assert.equal(fluid.insideWindowId, 'paint');
});

test('Rule B (Mid Jump) + Rule C: Reaching higher inner floor (1440x900) enters HANGING state, pauses gravity, Jump pulls in, Down drops', () => {
  const { world, app, floorY } = stepOpenWindow(1440, 900, 'paint');
  const startX = app.currentRect.x + app.currentRect.width * 0.5;

  // Test Stickman mid-jump catch on Paint inner floor
  const player = createStickman('player', startX, floorY);
  let caughtHang = false;
  for (let i = 0; i < 75; i++) {
    const inp = i === 0 ? { ...emptyInput(), jumpPressed: true, jumpHeld: true } : { ...emptyInput(), jumpHeld: i < 10 };
    stepStickmanPhysics(player, world, inp, 1 / 60);
    if (player.hangState?.active && player.hangState.kind === 'inner' && player.hangState.appId === 'paint') {
      caughtHang = true;
      break;
    }
  }
  assert.equal(caughtHang, true, 'Stickman hands reaching higher inner floor should enter HANGING state');
  assert.equal(player.pose, 'hang');
  assert.equal(player.insideWindowId, null, 'Hanging under inner floor stays outside window Z-order');

  // Let 0.34s smooth hang-entry settle complete, then verify gravity stays paused indefinitely
  for (let i = 0; i < 24; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  const hangPelvisY = player.points.pelvis.y;
  for (let i = 0; i < 50; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.hangState?.active, true, 'Hang must persist indefinitely until Jump or Down');
  assert.ok(Math.abs(player.points.pelvis.y - hangPelvisY) < 4, 'Gravity must be paused while hanging');

  // Press Jump -> pull smoothly up onto inner floor (0.68s deliberate climb)
  stepStickmanPhysics(player, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  for (let i = 0; i < 46; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.hangState, null);
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface?.kind, 'inner');
  assert.equal(player.insideWindowId, 'paint');

  // Test FluidStick mid-jump catch -> Down drops cleanly back to desktop floor
  const fluid = createFluidStick(startX, floorY);
  let fluidHung = false;
  for (let i = 0; i < 75; i++) {
    const inp = i === 0 ? { ...emptyInput(), jumpPressed: true, jumpHeld: true } : { ...emptyInput(), jumpHeld: i < 18 };
    stepFluidStick(fluid, world, inp, 1 / 60);
    if (fluid.hangState?.active && fluid.hangState.kind === 'inner') {
      fluidHung = true;
      break;
    }
  }
  assert.equal(fluidHung, true, 'FluidStick mid-jump should hang on Paint inner floor');
  for (let i = 0; i < 24; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  const fluidHangY = fluid.y;
  for (let i = 0; i < 40; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.ok(Math.abs(fluid.y - fluidHangY) < 3, 'FluidStick gravity paused in HANGING');

  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 48; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.hangState, null);
  assert.equal(fluid.grounded, true);
  assert.equal(fluid.standingSurface, null, 'Dropping from inner-floor hang lands on desktop floor');
});

test('Rule D & Rule C cascade: Window Top -> Hang Top -> (Jump back / Down to Inner) -> Hang Inner -> Down to Floor (Stickman + FluidStick)', () => {
  const { world, app, floorY } = stepOpenWindow(1440, 900, 'paint');
  const cx = app.currentRect.x + app.currentRect.width * 0.5;
  const topY = app.currentRect.y;

  // 1. Blue Stickman full top -> hangTop -> pullUp -> hangTop -> inner -> hangInner -> floor
  const blue = createStickman('partner', cx, topY);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(blue, world, emptyInput(), 1 / 60);
  assert.equal(blue.standingSurface?.kind, 'top');
  assert.equal(blue.insideWindowId, null);

  // Press Down on Top Surface -> Hang under Top Surface
  stepStickmanPhysics(blue, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(blue, world, { ...emptyInput(), down: true }, 1 / 60);
  assert.equal(blue.hangState?.active, true, 'Holding Down must not double-drop; stays hanging under top surface');
  assert.equal(blue.hangState?.kind, 'top');
  assert.equal(blue.insideWindowId, 'paint', 'Hanging under top surface places stickman inside window Z-order');

  // Press Jump -> Pull smoothly back onto Top Surface
  stepStickmanPhysics(blue, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  for (let i = 0; i < 46; i++) stepStickmanPhysics(blue, world, emptyInput(), 1 / 60);
  assert.equal(blue.grounded, true);
  assert.equal(blue.standingSurface?.kind, 'top');

  // Press Down -> Hang Top -> Press Down again -> Land on Inner Floor
  stepStickmanPhysics(blue, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(blue, world, emptyInput(), 1 / 60);
  assert.equal(blue.hangState?.kind, 'top');

  stepStickmanPhysics(blue, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 55; i++) stepStickmanPhysics(blue, world, emptyInput(), 1 / 60);
  assert.equal(blue.grounded, true);
  assert.equal(blue.standingSurface?.kind, 'inner');
  assert.equal(blue.insideWindowId, 'paint');

  // Press Down on Inner Floor -> Hang under Inner Floor -> Press Down again -> Desktop Floor
  stepStickmanPhysics(blue, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(blue, world, emptyInput(), 1 / 60);
  assert.equal(blue.hangState?.active, true);
  assert.equal(blue.hangState?.kind, 'inner');

  stepStickmanPhysics(blue, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 55; i++) stepStickmanPhysics(blue, world, emptyInput(), 1 / 60);
  assert.equal(blue.grounded, true);
  assert.equal(blue.standingSurface, null);
  assert.equal(blue.insideWindowId, null);
  assert.ok(Math.max(blue.points.lFoot.y, blue.points.rFoot.y) >= floorY - 8);

  // 2. FluidStick full cascade
  const fluid = createFluidStick(cx, topY);
  for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.standingSurface?.kind, 'top');

  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, { ...emptyInput(), down: true }, 1 / 60);
  assert.equal(fluid.hangState?.active, true);
  assert.equal(fluid.hangState?.kind, 'top');
  assert.equal(fluid.insideWindowId, 'paint');

  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 55; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.grounded, true);
  assert.equal(fluid.standingSurface?.kind, 'inner');

  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.hangState?.kind, 'inner');

  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 55; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.grounded, true);
  assert.equal(fluid.standingSurface, null);
  assert.ok(fluid.y + 36 >= floorY - 6);
});

test('Existing Wall-Cling / Wall-Jump remains intact on airborne outer window edges', () => {
  const { world, app } = stepOpenWindow(1440, 900, 'paint');
  const startY = app.currentRect.y + app.currentRect.height * 0.52;

  // 1. Stickman jumping airborne toward outer left wall of Paint must wall-cling and wall-jump
  const player = createStickman('player', app.currentRect.x - 42, startY);
  player.grounded = false;
  for (const k of Object.keys(player.points) as Array<keyof typeof player.points>) {
    player.points[k].prevY = player.points[k].y + 120 / 240;
  }
  let stickClung = false;
  for (let i = 0; i < 25; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
    if (player.wallClingSide === 1) {
      stickClung = true;
      break;
    }
  }
  assert.equal(stickClung, true, 'Stickman airborne move toward outer window wall must still trigger wall-cling');
  const stickWj = stepStickmanPhysics(player, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  assert.equal(stickWj.wallJumped, true, 'Stickman wall-jump from outer window edge must remain intact');

  // 2. FluidStick jumping airborne toward outer left wall of Paint
  const fluid = createFluidStick(app.currentRect.x - 42, startY);
  fluid.grounded = false;
  fluid.vy = -120;
  let clung = false;
  for (let i = 0; i < 25; i++) {
    stepFluidStick(fluid, world, { ...emptyInput(), right: true }, 1 / 60);
    if (fluid.wallClingSide === 1) {
      clung = true;
      break;
    }
  }
  assert.equal(clung, true, 'FluidStick airborne move toward outer window wall must still trigger wall-cling');

  const wjEv = stepFluidStick(fluid, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  assert.equal(wjEv.wallJumped, true, 'FluidStick wall-jump from outer window edge must remain intact');
});

test('Update 1: Jumping upward from inside a window catches the top roof underside in HANGING cleanly (Jump pulls up, Down drops)', () => {
  const { world, app } = stepOpenWindow(1280, 760, 'paint');
  const cx = app.currentRect.x + app.currentRect.width * 0.5;
  const innerY = app.currentRect.y + app.currentRect.height - 3;

  // Stickman jumps from Paint inner floor toward Paint's top bar underside
  const player = createStickman('player', cx, innerY);
  for (let i = 0; i < 4; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  let caughtTop = false;
  for (let i = 0; i < 55; i++) {
    const inp = i === 0 ? { ...emptyInput(), jumpPressed: true, jumpHeld: true } : { ...emptyInput(), jumpHeld: i < 16 };
    stepStickmanPhysics(player, world, inp, 1 / 60);
    if (player.hangState?.active && player.hangState.kind === 'top' && player.hangState.appId === 'paint') {
      caughtTop = true;
      break;
    }
  }
  assert.equal(caughtTop, true, 'Stickman jumping upward from inside Paint must catch top roof underside in HANGING');

  // Jump pulls onto top surface
  stepStickmanPhysics(player, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  for (let i = 0; i < 46; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface?.kind, 'top');

  // FluidStick jumping upward from inside raised Notepad (usable inner floor clearance >= 72px) catches top hang
  const { world: w2, app: notepad } = stepOpenWindow(1280, 760, 'notepad');
  notepad.dragOffsetY -= 80;
  for (let i = 0; i < 4; i++) stepDesktopWorld(w2, 1 / 60);
  const nCx = notepad.currentRect.x + notepad.currentRect.width * 0.5;
  const nInnerY = notepad.currentRect.y + notepad.currentRect.height - 3;
  const fluid = createFluidStick(nCx, nInnerY);
  for (let i = 0; i < 4; i++) stepFluidStick(fluid, w2, emptyInput(), 1 / 60);
  let fluidCaughtTop = false;
  for (let i = 0; i < 55; i++) {
    const inp = i === 0 ? { ...emptyInput(), jumpPressed: true, jumpHeld: true } : { ...emptyInput(), jumpHeld: true };
    stepFluidStick(fluid, w2, inp, 1 / 60);
    if (fluid.hangState?.active && fluid.hangState.kind === 'top' && fluid.hangState.appId === 'notepad') {
      fluidCaughtTop = true;
      break;
    }
  }
  assert.equal(fluidCaughtTop, true, 'FluidStick jumping upward from inside raised Notepad must catch top roof underside');

  // Down drops off top hang onto raised Notepad inner floor
  stepFluidStick(fluid, w2, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 45; i++) stepFluidStick(fluid, w2, emptyInput(), 1 / 60);
  assert.equal(fluid.grounded, true);
  assert.equal(fluid.standingSurface?.kind, 'inner');
});

test('Update 2: Crouch-to-hang animation and Left/Right shimmy while hanging without breaking hang', () => {
  const { world, app } = stepOpenWindow(1440, 900, 'paint');
  const cx = app.currentRect.x + app.currentRect.width * 0.5;
  const topY = app.currentRect.y;

  // 1. Stickman crouch-to-hang + shimmy
  const player = createStickman('player', cx, topY);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  assert.equal(player.hangState?.enterSource, 'above');
  assert.ok((player.hangState?.enterDuration ?? 0) >= 0.25, 'Crouch-to-hang should use smooth multi-beat duration');

  // Step through crouch phase then settle
  for (let i = 0; i < 34; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  const startAnchorX = player.hangState!.anchorX;

  // Shimmy Right, then Left while staying in HANGING
  for (let i = 0; i < 24; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
    assert.equal(player.hangState?.active, true, 'Pressing Right in HANGING must not break hang');
  }
  assert.ok(player.hangState!.anchorX > startAnchorX + 25, 'Hang anchorX must move right during shimmy');
  assert.ok((player.hangState!.shimmyPhase ?? 0) > 1.5, 'Shimmy phase must advance smoothly');

  const rightAnchorX = player.hangState!.anchorX;
  for (let i = 0; i < 24; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), left: true }, 1 / 60);
    assert.equal(player.hangState?.active, true, 'Pressing Left in HANGING must not break hang');
  }
  assert.ok(player.hangState!.anchorX < rightAnchorX - 25, 'Hang anchorX must move left during shimmy');

  // 2. FluidStick crouch-to-hang + shimmy
  const fluid = createFluidStick(cx, topY);
  for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  const fluidStartX = fluid.hangState!.anchorX;
  for (let i = 0; i < 20; i++) {
    stepFluidStick(fluid, world, { ...emptyInput(), right: true }, 1 / 60);
    assert.equal(fluid.hangState?.active, true, 'FluidStick shimmy must preserve HANGING');
  }
  assert.ok(fluid.hangState!.anchorX > fluidStartX + 20);
});

test('Req 1: Reverted grounded taskbar foot-activate keeps upright head, natural arms, and clean foot reach', () => {
  const world = createDesktopWorld(1280, 760);
  const floorY = world.height - TASKBAR_HEIGHT;
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const btnX = paint.taskbarRect.x + paint.taskbarRect.width * 0.5;

  const player = createStickman('player', btnX - 24, floorY);
  for (let i = 0; i < 10; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  const restHeadY = player.points.head.y;

  const started = tryStartStickmanInteract(world, player);
  assert.equal(started, true, 'tryStartStickmanInteract near Paint taskbar button must start foot activate');
  assert.equal(player.interactReach?.active, true);
  assert.equal(player.interactReach?.limb, 'foot');
  assert.equal(player.interactReach?.duration, 0.3);

  let minSpineHeight = Infinity;
  let armRaisedAboveNeck = false;
  let maxKickFootX = -Infinity;
  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    minSpineHeight = Math.min(minSpineHeight, player.points.pelvis.y - player.points.head.y);
    if (Math.min(player.points.lHand.y, player.points.rHand.y) < player.points.neck.y) {
      armRaisedAboveNeck = true;
    }
    maxKickFootX = Math.max(maxKickFootX, player.points.rFoot.x, player.points.lFoot.x);
  }
  assert.ok(minSpineHeight >= 34, `Spine/head must remain upright without head-slump override (minSpineHeight=${minSpineHeight.toFixed(2)})`);
  assert.equal(armRaisedAboveNeck, false, 'Arms must remain relaxed below neck during taskbar step');
  assert.ok(
    maxKickFootX >= paint.taskbarRect.x + 4 && maxKickFootX <= paint.taskbarRect.x + paint.taskbarRect.width,
    `Step foot should reach taskbar button rect (footX=${maxKickFootX.toFixed(1)}, rect=[${paint.taskbarRect.x.toFixed(1)}, ${(paint.taskbarRect.x + paint.taskbarRect.width).toFixed(1)}])`
  );
  assert.ok(Math.abs(player.points.head.y - restHeadY) < 4, 'Head remains cleanly upright as interact completes');

  // Centered taskbar interact does not artificially offset targetX
  const centered = createStickman('partner', btnX, floorY);
  for (let i = 0; i < 8; i++) stepStickmanPhysics(centered, world, emptyInput(), 1 / 60);
  assert.equal(tryStartStickmanInteract(world, centered), true);
  assert.ok(Math.abs((centered.interactReach?.targetX ?? btnX) - btnX) < 1.0, 'Centered taskbar interact targets button directly');
});

test('Update 5: Attacking Cursor OR in-progress drawing inside Paint interrupts drawing and releases partial active entity', () => {
  // Case A: Striking the Cursor inside Paint during active drawing
  {
    const { world, app } = stepOpenWindow(1280, 760, 'paint');
    const cursor = createCursorEnemy(1280, 760);
    cursor.mode = 'drawMoveToPaint';
    cursor.targetAppId = 'paint';
    cursor.x = app.currentRect.x + app.currentRect.width * 0.5;
    cursor.y = app.currentRect.y + app.currentRect.height * 0.55;
    const creatures: any[] = [];

    const player = createStickman('player', cursor.x - 16, app.currentRect.y + app.currentRect.height - 3);
    for (let i = 0; i < 5; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);

    // Let Cursor enter 'drawing' mode and draw 1 step (incomplete)
    for (let i = 0; i < 45; i++) {
      stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false);
    }
    assert.equal(cursor.mode, 'drawing');
    assert.equal(creatures.length, 1);
    assert.equal(creatures[0].status, 'drawing');

    // Move player next to Cursor inside Paint and strike!
    player.points.pelvis.x = cursor.x - 18;
    player.points.pelvis.y = cursor.y + 4;
    stepStickmanPhysics(player, world, { ...emptyInput(), attackPressed: true }, 1 / 60);
    const ev = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false);

    assert.equal(ev.interruptedDrawing, true, 'Striking Cursor inside Paint must interrupt drawing');
    assert.equal(ev.awakenedCreature, true, 'Interrupted drawing must release incomplete creature');
    assert.ok(cursor.stunTimer > 0.3, 'Cursor must be stunned and knocked back');
    assert.notEqual(cursor.mode, 'drawing');
    assert.equal(creatures[0].status, 'active');
    assert.equal(creatures[0].isComplete, false);
  }

  // Case B: Striking the in-progress drawing itself while Cursor pen is further away
  {
    const { world, app } = stepOpenWindow(1280, 760, 'paint');
    const cursor = createCursorEnemy(1280, 760);
    cursor.mode = 'drawMoveToPaint';
    cursor.targetAppId = 'paint';
    cursor.x = app.currentRect.x + app.currentRect.width * 0.5;
    cursor.y = app.currentRect.y + app.currentRect.height * 0.55;
    const creatures: any[] = [];

    const player = createStickman('player', app.currentRect.x + 60, app.currentRect.y + app.currentRect.height - 3);
    for (let i = 0; i < 5; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    for (let i = 0; i < 30; i++) {
      stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false);
    }
    assert.equal(cursor.mode, 'drawing');
    const drawing = creatures[0];
    assert.equal(drawing.status, 'drawing');

    // Place Cursor pen far out of melee range while placing a jumping Stickman right next to the sketch center
    cursor.x = app.currentRect.x + app.currentRect.width - 18;
    cursor.y = app.currentRect.y + 38;
    const striker = createStickman('player', drawing.points[0].x - 20, drawing.points[0].y + 40);
    striker.grounded = false;
    striker.insideWindowId = 'paint';
    striker.facing = 1;
    stepStickmanPhysics(striker, world, { ...emptyInput(), attackPressed: true }, 1 / 60);
    const ev = stepCursorAndCreatures(cursor, creatures, world, striker, 1 / 60, false);

    assert.equal(ev.interruptedDrawing, true, 'Striking the in-progress drawing directly must interrupt drawing');
    assert.equal(ev.awakenedCreature, true);
    assert.equal(drawing.status, 'active');
    assert.equal(drawing.isComplete, false);
    assert.ok(drawing.hp >= 6, 'Newly awakened partial creature must survive the waking blow to drop and fight');
    assert.ok(cursor.stunTimer > 0.3, 'Cursor must be stunned when its drawing is struck');
  }
});

test('Polish Req 2: Pull-up from HANGING drives lead leg/knee onto ledge first before stepping trailing leg up', () => {
  const { world, app } = stepOpenWindow(1440, 900, 'paint');
  const cx = app.currentRect.x + app.currentRect.width * 0.5;
  const topY = app.currentRect.y;

  const player = createStickman('player', cx, topY);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.hangState?.active, true);

  stepStickmanPhysics(player, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  assert.equal(player.hangPullUpDuration, 0.68);

  // Mid pull-up (~0.30s, t ~ 0.44): lead foot has climbed up onto/near the ledge while trailing foot is lower
  for (let i = 0; i < 18; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  const footDiffMid = Math.abs(player.points.rFoot.y - player.points.lFoot.y);
  const highestFootY = Math.min(player.points.rFoot.y, player.points.lFoot.y);
  assert.ok(footDiffMid >= 10, `Lead leg must step up ahead of trailing leg during pull-up (diff=${footDiffMid.toFixed(1)})`);
  assert.ok(highestFootY <= topY + 6, `Lead foot should plant onto ledge mid-vault (highestFootY=${highestFootY.toFixed(1)}, topY=${topY})`);

  // Finish pull-up cleanly onto top surface
  for (let i = 0; i < 30; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface?.kind, 'top');

  // FluidStick pull-up duration check
  const fluid = createFluidStick(cx, topY);
  for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  assert.equal(fluid.hangPullUpDuration, 0.68);
  for (let i = 0; i < 46; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.grounded, true);
  assert.equal(fluid.standingSurface?.kind, 'top');
});

test('Polish Req 3: Wall-clinging near top outer window edge keeps legs below top corner without premature planting', () => {
  const { world, app } = stepOpenWindow(1440, 900, 'paint');
  const wallX = app.currentRect.x;
  const topY = app.currentRect.y;

  // Position Stickman jumping into upper outer left wall near top corner
  const player = createStickman('player', wallX - 28, topY + 26);
  player.grounded = false;
  for (const k of Object.keys(player.points) as Array<keyof typeof player.points>) {
    player.points[k].prevY = player.points[k].y + 80 / 240;
  }
  for (let i = 0; i < 18; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
    if (player.wallClingSide === 1 && player.wallNearLedge) break;
  }
  assert.equal(player.wallClingSide, 1, 'Stickman must attach to outer wall near top');
  assert.equal(player.wallNearLedge, true, 'Stickman should detect near-ledge position');

  // Hold cling (no directional/jump press) for several frames and verify legs stay cleanly below top edge along the wall
  for (let i = 0; i < 10; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.wallClingSide, 1, 'Near-top wall cling must remain clinging cleanly without snapping onto top surface');
  assert.equal(player.standingSurface, null);
  assert.ok(player.points.lFoot.y > topY + 18, `Left foot must stay below top edge (lFootY=${player.points.lFoot.y.toFixed(1)}, topY=${topY})`);
  assert.ok(player.points.rFoot.y > topY + 18, `Right foot must stay below top edge (rFootY=${player.points.rFoot.y.toFixed(1)}, topY=${topY})`);

  // Wall-jump still works from near-top cling!
  const wj = stepStickmanPhysics(player, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  assert.equal(wj.wallJumped, true, 'Wall-jump from near-top cling must remain intact');

  // FluidStick near-top wall-cling keeps pelvis/legs safely below top edge
  const fluid = createFluidStick(wallX - 28, topY + 26);
  fluid.grounded = false;
  fluid.vy = -80;
  for (let i = 0; i < 18; i++) {
    stepFluidStick(fluid, world, { ...emptyInput(), right: true }, 1 / 60);
    if (fluid.wallClingSide === 1 && fluid.wallNearLedge) break;
  }
  assert.equal(fluid.wallClingSide, 1);
  assert.equal(fluid.wallNearLedge, true);
  stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.ok(fluid.y >= topY + 10, `FluidStick pelvis stays slightly lower than top edge (y=${fluid.y.toFixed(1)}, topY=${topY})`);
});

test('Polish Req 4: Window inner floor close to desktop floor (< 72px) is ignored for catching, hanging, and standing', () => {
  const { world, app: notepad, floorY } = stepOpenWindow(1280, 760, 'notepad');
  const notepadInnerY = notepad.currentRect.y + notepad.currentRect.height - 3;
  assert.ok(floorY - notepadInnerY < 72, 'Default Notepad inner floor is close to desktop floor');

  // 1. Surface lookup ignores unusable inner floor while keeping top surface
  const surfaces = getOpenWindowSurfaces(world);
  assert.equal(surfaces.some((s) => s.appId === 'notepad' && s.kind === 'top'), true);
  assert.equal(surfaces.some((s) => s.appId === 'notepad' && s.kind === 'inner'), false);
  assert.equal(findWindowSurface(world, 'notepad', 'inner'), null);

  // 2. Dropping off Notepad top hang drops cleanly onto desktop floor (does not land or get trapped on near-floor inner edge)
  const cx = notepad.currentRect.x + notepad.currentRect.width * 0.5;
  const player = createStickman('player', cx, notepad.currentRect.y);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.hangState?.kind, 'top');

  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 55; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface, null, 'Stickman must bypass cramped inner floor and land on desktop floor');
  assert.ok(Math.max(player.points.lFoot.y, player.points.rFoot.y) >= floorY - 8);

  // 3. Lowered Paint dragged down close to desktop floor also ignores inner floor for both Stickman and FluidStick
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;
  paint.dragOffsetY += 95;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(findWindowSurface(world, 'paint', 'inner'), null);

  const fluid = createFluidStick(paint.currentRect.x + paint.currentRect.width * 0.5, paint.currentRect.y);
  for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 55; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.grounded, true);
  assert.equal(fluid.standingSurface, null, 'FluidStick must ignore lowered Paint inner floor and land on desktop floor');
});

test('Req 2: Holding a sword hangs cleanly with one free hand while keeping sword in the other hand', () => {
  const { world, app } = stepOpenWindow(1440, 900, 'paint');
  const cx = app.currentRect.x + app.currentRect.width * 0.5;
  const topY = app.currentRect.y;

  // 1. Facing +1 (sword in rHand -> free lHand grips ledge, rHand stays lowered beside body)
  const player = createStickman('player', cx, topY);
  player.hasSword = true;
  player.facing = 1;
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);

  assert.equal(player.hangState?.active, true);
  assert.equal(player.hasSword, true, 'Must keep sword while hanging');
  const hangY = player.hangState!.hangY;
  assert.ok(Math.abs(player.points.lHand.y - hangY) < 4.5, `Free left hand must grip bar (lHandY=${player.points.lHand.y.toFixed(1)}, hangY=${hangY.toFixed(1)})`);
  assert.ok(player.points.rHand.y > player.points.neck.y + 8, `Sword right hand must hold sword below shoulder (rHandY=${player.points.rHand.y.toFixed(1)}, neckY=${player.points.neck.y.toFixed(1)})`);

  // 2. Facing -1 (sword in lHand -> free rHand grips ledge, lHand holds sword cleanly)
  stepStickmanPhysics(player, world, { ...emptyInput(), left: true }, 1 / 60);
  for (let i = 0; i < 4; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.facing, -1);
  assert.ok(Math.abs(player.points.rHand.y - hangY) < 4.5, 'Free right hand must grip bar when facing left');
  assert.ok(player.points.lHand.y > player.points.neck.y + 8, 'Sword left hand must hold sword below shoulder when facing left');

  // 3. Normal two-handed hang preserved when NOT holding a sword
  player.hasSword = false;
  stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.ok(Math.abs(player.points.lHand.y - hangY) < 4.5 && Math.abs(player.points.rHand.y - hangY) < 4.5, 'Without sword, both hands grip the bar');

  // 4. FluidStick keeps sword while hanging cleanly
  const fluid = createFluidStick(cx, topY);
  fluid.hasSword = true;
  for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  assert.equal(fluid.hangState?.active, true);
  assert.equal(fluid.hasSword, true);
});

test('Req 3: Smooth leg-kick while HANGING stays suspended, hits enemies, and interrupts Paint drawing', () => {
  // Case A: Stickman hanging kicks cleanly without releasing hang and hits an active drawn creature
  {
    const { world, app } = stepOpenWindow(1440, 900, 'paint');
    const cx = app.currentRect.x + app.currentRect.width * 0.5;
    const innerY = app.currentRect.y + app.currentRect.height - 3;

    const player = createStickman('player', cx, innerY);
    for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
    for (let i = 0; i < 34; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    assert.equal(player.hangState?.active, true);

    const creature = createSketchCreatureInPaint(app, 'blackSwordsman');
    for (let s = 0; s < creature.steps.length; s++) finalizeCreatureStep(creature, s);
    creature.completedSteps = creature.steps.length;
    awakenDrawnCreature(creature, player);
    const startHp = creature.hp;

    // Position enemy in kick path directly in front of hanging player
    const shiftDx = (player.points.pelvis.x + 28) - creature.points[0].x;
    const shiftDy = (player.points.pelvis.y + 2) - creature.points[0].y;
    for (const pt of creature.points) {
      pt.x += shiftDx;
      pt.y += shiftDy;
      pt.prevX = pt.x;
      pt.prevY = pt.y;
    }

    const cursor = createCursorEnemy(1440, 900);
    cursor.mode = 'stalk';
    cursor.decisionCooldown = 99;
    const creatures = [creature];

    const kickEv = stepStickmanPhysics(player, world, { ...emptyInput(), attackPressed: true }, 1 / 60);
    assert.equal(kickEv.attacked, true);
    assert.ok(player.hangKickTimer > 0.2, 'Attack while hanging triggers hangKickTimer');

    let maxFootForward = 0;
    let damaged = false;
    for (let i = 0; i < 18; i++) {
      stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
      assert.equal(player.hangState?.active, true, 'Must stay suspended in HANGING throughout the kick');
      assert.equal(player.grounded, false);
      maxFootForward = Math.max(maxFootForward, player.points.rFoot.x - player.points.pelvis.x);
      // Keep enemy aligned during strike test
      const cDx = (player.points.pelvis.x + 28) - creature.points[0].x;
      const cDy = (player.points.pelvis.y + 2) - creature.points[0].y;
      for (const pt of creature.points) {
        pt.x += cDx;
        pt.y += cDy;
        pt.prevX = pt.x;
        pt.prevY = pt.y;
      }
      const cEv = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false);
      if (cEv.playerHitCreature) damaged = true;
    }

    assert.ok(maxFootForward >= 24, `Hanging leg-kick must extend kicking foot smoothly forward (dx=${maxFootForward.toFixed(1)})`);
    assert.equal(damaged, true, 'Hanging leg-kick must hit nearby enemy');
    assert.ok(creature.hp < startHp);

    // Still suspended after kick finishes; Down still drops normally
    for (let i = 0; i < 10; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    assert.equal(player.hangState?.active, true);
    stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
    assert.equal(player.hangState, null, 'Down must still release hang cleanly');
  }

  // Case B: FluidStick hanging kick stays suspended and interrupts active Cursor drawing in Paint
  {
    const { world, app } = stepOpenWindow(1440, 900, 'paint');
    const cx = app.currentRect.x + app.currentRect.width * 0.5;
    const fluid = createFluidStick(cx - 24, app.currentRect.y);
    for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
    stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
    for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
    assert.equal(fluid.hangState?.active, true);

    const cursor = createCursorEnemy(1440, 900);
    cursor.mode = 'drawMoveToPaint';
    cursor.targetAppId = 'paint';
    cursor.x = app.currentRect.x + app.currentRect.width * 0.5;
    cursor.y = app.currentRect.y + app.currentRect.height * 0.55;
    const creatures: any[] = [];
    const dummyPlayer = createStickman('player', 100, world.height - TASKBAR_HEIGHT);
    for (let i = 0; i < 40; i++) stepCursorAndCreatures(cursor, creatures, world, dummyPlayer, 1 / 60, false);
    assert.equal(cursor.mode, 'drawing');

    // Align hanging FluidStick facing Cursor inside Paint and kick
    fluid.hangState!.anchorX = cursor.x - 24;
    fluid.facing = 1;
    const fEv = stepFluidStick(fluid, world, { ...emptyInput(), attackPressed: true }, 1 / 60, cursor, creatures);
    assert.equal(fEv.attacked, true);
    assert.ok(fluid.hangKickTimer > 0.2);
    assert.equal(fluid.hangState?.active, true);

    const cEv = stepCursorAndCreatures(cursor, creatures, world, dummyPlayer, 1 / 60, false, [
      {
        x: fluid.x,
        y: fluid.y,
        facing: fluid.facing,
        insideWindowId: fluid.insideWindowId,
        hasSword: fluid.hasSword,
        isPunching: false,
        isSwingingSword: false,
        isHangKicking: fluid.hangKickTimer > 0.04,
        kickFootX: fluid.x + fluid.facing * 26,
        kickFootY: fluid.y + 8,
      },
    ]);
    assert.equal(cEv.interruptedDrawing, true, 'FluidStick hanging leg-kick must interrupt Paint drawing');
  }
});

test('Req 4: Cursor-grabbed player bypasses all window barriers & surfaces, then restores collisions on release', () => {
  const { world, app } = stepOpenWindow(1280, 760, 'paint');
  const pr = app.currentRect;
  const cursor = createCursorEnemy(1280, 760);
  const creatures: any[] = [];

  // Place player hanging inside/near Paint and let Cursor grab them via grabApproach -> grabCarry
  const player = createStickman('player', pr.x + pr.width * 0.5, pr.y);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.hangState?.active, true);

  cursor.mode = 'grabApproach';
  cursor.x = player.points.rFoot.x;
  cursor.y = player.points.rFoot.y;
  const grabEv = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false);
  assert.equal(grabEv.grabbedPlayer, true);
  assert.equal(player.cursorGrabbed, true);
  assert.equal(player.hangState, null, 'Grabbing player clears active hangState cleanly');

  // Sweep grabbed player straight through Paint top bar, inner floor, and outer side wall without snagging
  cursor.mode = 'grabCarry';
  const startCarryX = pr.x + pr.width * 0.5;
  const endCarryX = pr.x + pr.width + 80;
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    cursor.x = startCarryX + (endCarryX - startCarryX) * t;
    cursor.y = pr.y + pr.height * 0.5 - Math.sin(t * Math.PI) * (pr.height * 0.65);
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    // Simulate cursor pulling player directly across window top, interior, and right edge
    const dx = cursor.x - player.points.pelvis.x;
    const dy = cursor.y - player.points.pelvis.y;
    for (const k of Object.keys(player.points) as Array<keyof typeof player.points>) {
      player.points[k].x += dx * 0.55;
      player.points[k].y += dy * 0.55;
      player.points[k].prevX = player.points[k].x;
      player.points[k].prevY = player.points[k].y;
    }
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    assert.equal(player.grounded, false, 'Grabbed player must never falsely ground onto window surfaces');
    assert.equal(player.wallClingSide, 0, 'Grabbed player must never snag on wall-cling');
    assert.equal(player.hangState, null, 'Grabbed player must never snag onto hang undersides');
  }
  assert.ok(
    player.points.pelvis.x > pr.x + pr.width + 20,
    `Grabbed player must pass smoothly across Paint outer edge (x=${player.points.pelvis.x.toFixed(1)}, rightEdge=${(pr.x + pr.width).toFixed(1)})`
  );

  // Release player above Paint top surface -> normal window collisions & standing restore seamlessly
  player.cursorGrabbed = false;
  const dropX = pr.x + pr.width * 0.5;
  const dropY = pr.y - 70;
  const dyReset = dropY - player.points.pelvis.y;
  const dxReset = dropX - player.points.pelvis.x;
  for (const k of Object.keys(player.points) as Array<keyof typeof player.points>) {
    player.points[k].x += dxReset;
    player.points[k].y += dyReset;
    player.points[k].prevX = player.points[k].x;
    player.points[k].prevY = player.points[k].y;
  }
  for (let i = 0; i < 65; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.grounded, true, 'Released player must regain normal window collisions');
  assert.equal(player.standingSurface?.appId, 'paint');
  assert.equal(player.standingSurface?.kind, 'top');
});

test('Req 5: Moving while HANGING ramps sway & shimmy smoothly with momentum and settles cleanly at bounds', () => {
  const { world, app } = stepOpenWindow(1440, 900, 'paint');
  const cx = app.currentRect.x + app.currentRect.width * 0.5;
  const topY = app.currentRect.y;

  // 1. Stickman smooth ramp-up, sway, and edge settle
  const player = createStickman('player', cx, topY);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  assert.equal(player.hangState?.active, true);

  // First moving frame ramps smoothly rather than snapping directly to 1.0
  stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
  const firstBlend = player.hangState!.shimmyActiveBlend ?? 0;
  assert.ok(firstBlend > 0 && firstBlend < 0.45, `Shimmy blend must ease in smoothly (firstBlend=${firstBlend.toFixed(3)})`);

  for (let i = 0; i < 18; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.ok((player.hangState!.shimmySpeedRatio ?? 0) > 0.7, 'Speed ratio ramps cleanly during sustained shimmy');
  assert.ok((player.hangState!.swayAngle ?? 0) < -0.04, 'Body/legs must trail smoothly with rightward hang momentum');

  // Stopping input eases blend & sway smoothly back toward rest
  for (let i = 0; i < 35; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.ok((player.hangState!.shimmyActiveBlend ?? 1) < 0.05, 'Shimmy blend must fade smoothly to 0 on stop');
  assert.ok(Math.abs(player.hangState!.swayAngle ?? 1) < 0.03, 'Pendulum sway settles cleanly on stop');

  // Holding Right at maxX edge must stop shimmy cycling rather than marching in place
  player.hangState!.anchorX = player.hangState!.maxX;
  const phaseAtEdge = player.hangState!.shimmyPhase ?? 0;
  for (let i = 0; i < 24; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.equal(player.hangState!.shimmyPhase ?? 0, phaseAtEdge, 'At ledge maxX boundary, shimmy must not cycle in place');
  assert.ok((player.hangState!.shimmyActiveBlend ?? 1) < 0.1, 'At ledge maxX boundary, shimmy blend settles smoothly');

  // 2. FluidStick smooth moving-while-hanging check
  const fluid = createFluidStick(cx, topY);
  for (let i = 0; i < 6; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepFluidStick(fluid, world, emptyInput(), 1 / 60);
  stepFluidStick(fluid, world, { ...emptyInput(), left: true }, 1 / 60);
  const fluidFirstBlend = fluid.hangState!.shimmyActiveBlend ?? 0;
  assert.ok(fluidFirstBlend > 0 && fluidFirstBlend < 0.45);
  for (let i = 0; i < 18; i++) stepFluidStick(fluid, world, { ...emptyInput(), left: true }, 1 / 60);
  assert.ok((fluid.hangState!.swayAngle ?? 0) > 0.04, 'FluidStick body trails smoothly with leftward hang momentum');
});

