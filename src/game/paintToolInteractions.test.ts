import test from 'node:test';
import assert from 'node:assert/strict';
import {
  awakenDrawnCreature,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
} from './cursorAi';
import {
  closeAppFromStickman,
  createDesktopWorld,
  handlePaintWorldPointerDown,
  minimizeAppFromStickman,
  moveWindowByCursor,
  openAppFromStickman,
  scrollBrowserBy,
  stepDesktopWorld,
} from './desktopState';
import { createRawInputSnapshot } from './inputController';
import {
  beginPaintStroke,
  continuePaintStroke,
  endPaintStroke,
  handlePaintPointerDown,
  isPaintCanvasBlank,
  paintClearCanvas,
  paintUndo,
  updatePaintHover,
} from './paintEngine';
import { paintSegKey } from './paintToolCombat';
import { cloneDefaultControls } from './settings';
import { createSimulationState, stepFixedSimulationTick } from './simulationEngine';
import { DrawnCreatureState, Stickman, StickPointKey } from './types';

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

function makeCompleteCreature(
  paintApp: ReturnType<typeof createDesktopWorld>['apps'][number],
  st: Stickman
): DrawnCreatureState {
  const c = createSketchCreatureInPaint(paintApp, 'blackSwordsman');
  for (let i = 0; i < c.steps.length; i++) {
    finalizeCreatureStep(c, i);
  }
  c.completedSteps = c.steps.length;
  c.stepProgress = 1;
  awakenDrawnCreature(c, st);
  return c;
}

test('Paint canvas drawing persists across scroll down, Stickman Down hold, moving Paint downward, and minimize/restore', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);

  const paint = sim.world.paint;
  beginPaintStroke(paint, 120, 90);
  continuePaintStroke(paint, 220, 140);
  endPaintStroke(paint);
  assert.equal(isPaintCanvasBlank(paint), false);

  const snapshotBefore = Uint8ClampedArray.from(paint.pixels);

  // 1. Scrolling down does not clear Paint drawing
  scrollBrowserBy(sim.world, 240);
  assert.deepEqual(paint.pixels, snapshotBefore);

  // 2. Stickman holding Down / crouching / dropping to taskbar does not clear Paint drawing
  const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
  placeStickman(
    sim.player,
    paintApp.currentRect.x + paintApp.currentRect.width * 0.5,
    paintApp.currentRect.y - 40
  );
  const raw = createRawInputSnapshot();
  raw.touchHeld.down = true;
  raw.touchJustPressed.down = true;
  for (let i = 0; i < 45; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  }
  assert.deepEqual(paint.pixels, snapshotBefore);

  // 3. Moving Paint window downward keeps drawing intact
  moveWindowByCursor(sim.world, 'paint', paintApp.currentRect.x + 20, paintApp.currentRect.y + 120, 1 / 60);
  for (let i = 0; i < 10; i++) stepDesktopWorld(sim.world, 1 / 60);
  assert.deepEqual(paint.pixels, snapshotBefore);

  // 4. Minimize & restore preserves drawing intact
  minimizeAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 20; i++) stepDesktopWorld(sim.world, 1 / 60);
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 25; i++) stepDesktopWorld(sim.world, 1 / 60);
  assert.deepEqual(paint.pixels, snapshotBefore);

  // 5. Explicit Clear wipes (undoable), and Close X + reopen resets cleanly
  paintClearCanvas(paint);
  assert.equal(isPaintCanvasBlank(paint), true);
  assert.equal(paintUndo(paint), true);
  assert.equal(isPaintCanvasBlank(paint), false);

  closeAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 25; i++) stepDesktopWorld(sim.world, 1 / 60);
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 25; i++) stepDesktopWorld(sim.world, 1 / 60);
  assert.equal(isPaintCanvasBlank(paint), true);
});

test('Players prioritize grabbing Eyedropper and Eraser from Paint, throw via pickThrow, and preserve Black Sword sling', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);
  stepFixedSimulationTick(sim, 'playing', 'orange', createRawInputSnapshot(), controls, false, [], false);

  // Give player a Black Sword first to verify non-conflicting back sling + tool attack separation
  sim.player.hasSword = true;

  const dropperBtn = sim.world.paint.layout.toolButtons.find((b) => b.id === 'eyedropper')!;
  const fillBtn = sim.world.paint.layout.toolButtons.find((b) => b.id === 'fill')!;
  assert.ok(dropperBtn && fillBtn);

  // Place stickman directly between fill and eyedropper: eyedropper must win priority
  const midX = (fillBtn.rect.x + dropperBtn.rect.x) * 0.5 + dropperBtn.rect.width * 0.5;
  const midY = (fillBtn.rect.y + fillBtn.rect.height + dropperBtn.rect.y) * 0.5;
  placeStickman(sim.player, midX + 24, midY);
  sim.player.grounded = true;
  sim.player.groundY = midY + 40;

  const raw = createRawInputSnapshot();
  raw.touchJustPressed.pickThrow = true;
  raw.touchHeld.pickThrow = true;
  stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  assert.equal(sim.player.paintToolPickupReach?.active, true);
  assert.equal(sim.player.paintToolPickupReach?.toolId, 'eyedropper');

  raw.touchHeld.pickThrow = false;
  for (let i = 0; i < 18; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  }
  assert.equal(sim.player.hasPaintTool, true);
  assert.equal(sim.player.carriedPaintToolId, 'eyedropper');
  assert.equal(sim.player.hasSword, true);
  assert.equal(sim.world.paintTools?.find((t) => t.id === 'eyedropper')?.status, 'carried');

  // Pressing Attack triggers eyedropper spray, NOT sword swing or dash
  raw.touchJustPressed.attack = true;
  raw.touchHeld.attack = true;
  stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  assert.equal(sim.player.swordSwingTimer, 0);
  assert.equal(sim.player.dashTimer, 0);
  assert.ok((sim.world.paintWaterDroplets?.length ?? 0) >= 3);
  raw.touchHeld.attack = false;

  // Pressing + releasing pickThrow throws the Eyedropper cleanly into the world
  raw.touchJustPressed.pickThrow = true;
  raw.touchHeld.pickThrow = true;
  raw.touchHeld.right = true;
  stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  raw.touchHeld.pickThrow = false;
  stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  assert.equal(sim.player.hasPaintTool, false);
  assert.equal(sim.player.carriedPaintToolId, null);
  assert.equal(sim.world.paintTools?.find((t) => t.id === 'eyedropper')?.status, 'thrown');
  raw.touchHeld.right = false;

  // Now test Eraser priority over adjacent Brush button
  const brushBtn = sim.world.paint.layout.toolButtons.find((b) => b.id === 'brush')!;
  const eraserBtn = sim.world.paint.layout.toolButtons.find((b) => b.id === 'eraser')!;
  const ebMidY = (brushBtn.rect.y + brushBtn.rect.height + eraserBtn.rect.y) * 0.5;
  placeStickman(sim.player, eraserBtn.rect.x + eraserBtn.rect.width + 20, ebMidY);
  raw.touchJustPressed.pickThrow = true;
  raw.touchHeld.pickThrow = true;
  stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  assert.equal(sim.player.paintToolPickupReach?.toolId, 'eraser');
});

test('Eyedropper water spray melts and erodes ONLY contacted parts of Cursor creatures before dispelling if drenched', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);
  stepFixedSimulationTick(sim, 'playing', 'orange', createRawInputSnapshot(), controls, false, [], false);

  const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
  const creature = makeCompleteCreature(paintApp, sim.player);
  const floorY = sim.world.height - sim.world.taskbarHeight;
  const cX = 620;
  const cY = floorY - 40;
  for (let i = 0; i < creature.points.length; i++) {
    creature.points[i].x = cX + creature.localOffsets[i].dx;
    creature.points[i].y = cY + creature.localOffsets[i].dy;
    creature.points[i].prevX = creature.points[i].x;
    creature.points[i].prevY = creature.points[i].y;
  }
  creature.insideWindowId = null;
  creature.grounded = true;
  sim.creatures.push(creature);

  // Give player the Eyedropper directly on desktop floor facing right at creature
  const dropper = sim.world.paintTools!.find((t) => t.id === 'eyedropper')!;
  dropper.status = 'carried';
  dropper.carrierId = sim.player.id;
  sim.player.hasPaintTool = true;
  sim.player.carriedPaintToolId = 'eyedropper';
  sim.player.facing = 1;
  placeStickman(sim.player, cX - 88, floorY - 40);
  sim.player.grounded = true;
  sim.player.groundY = floorY;

  const initialSegCount = creature.drawnSegments.length;
  const raw = createRawInputSnapshot();
  raw.touchHeld.attack = true;
  raw.touchJustPressed.attack = true;

  let sawMeltOrErode = false;
  for (let i = 0; i < 45; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
    if (sim.creatures.length === 1) {
      const cNow = sim.creatures[0];
      const maxMelt = Math.max(
        cNow.headMelt ?? 0,
        ...Object.values(cNow.segmentMelt ?? {}),
        0
      );
      if (maxMelt > 0 || (cNow.erasedSegmentKeys?.length ?? 0) > 0) {
        sawMeltOrErode = true;
        if ((cNow.erasedSegmentKeys?.length ?? 0) >= 1 && cNow.drawnSegments.length < initialSegCount) {
          assert.ok(cNow.drawnSegments.length >= 2);
          break;
        }
      }
    }
  }
  assert.equal(sawMeltOrErode, true);

  // Continue spraying until drenched enough to collapse/dispel completely
  for (let i = 0; i < 180 && sim.creatures.length > 0; i++) {
    placeStickman(sim.player, sim.creatures[0].points[0].x - 75, sim.creatures[0].points[0].y);
    sim.player.facing = 1;
    stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  }
  assert.equal(sim.creatures.length, 0);
});

test('Eraser cleanly erases contacted strokes on Cursor drawings without deleting untouched limbs first', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);
  stepFixedSimulationTick(sim, 'playing', 'orange', createRawInputSnapshot(), controls, false, [], false);

  const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
  const creature = makeCompleteCreature(paintApp, sim.player);
  const floorY = sim.world.height - sim.world.taskbarHeight;
  const cX = 560;
  const cY = floorY - 40;
  for (let i = 0; i < creature.points.length; i++) {
    creature.points[i].x = cX + creature.localOffsets[i].dx;
    creature.points[i].y = cY + creature.localOffsets[i].dy;
    creature.points[i].prevX = creature.points[i].x;
    creature.points[i].prevY = creature.points[i].y;
  }
  creature.insideWindowId = null;
  creature.grounded = true;
  sim.creatures.push(creature);

  // Arm player with Eraser near creature's side
  const eraser = sim.world.paintTools!.find((t) => t.id === 'eraser')!;
  eraser.status = 'carried';
  eraser.carrierId = sim.player.id;
  sim.player.hasPaintTool = true;
  sim.player.carriedPaintToolId = 'eraser';
  sim.player.facing = 1;
  placeStickman(sim.player, cX - 24, floorY - 40);
  sim.player.grounded = true;
  sim.player.groundY = floorY;

  const raw = createRawInputSnapshot();
  raw.touchJustPressed.attack = true;
  raw.touchHeld.attack = true;
  stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  for (let i = 0; i < 6; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  }

  // First scrub pass removes only contacted 1-2 nearest strokes, leaving the rest intact!
  assert.equal(sim.creatures.length, 1);
  assert.ok((creature.erasedSegmentKeys?.length ?? 0) >= 1 || creature.headErased === true);
  assert.ok(creature.drawnSegments.length >= 4);
  assert.ok(paintSegKey(7, 12) === '7-12');

  // Keep scrubbing until core structure is erased and creature dispels
  for (let i = 0; i < 140 && sim.creatures.length > 0; i++) {
    placeStickman(sim.player, sim.creatures[0].points[0].x - 18, sim.creatures[0].points[0].y);
    sim.player.facing = 1;
    stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
  }
  assert.equal(sim.creatures.length, 0);
});

test('Taken Paint tools cannot be hovered or clicked in Paint Studio UI while docked tools stay selectable', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);
  stepFixedSimulationTick(sim, 'playing', 'orange', createRawInputSnapshot(), controls, false, [], false);

  const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
  const dropperBtn = sim.world.paint.layout.toolButtons.find((b) => b.id === 'eyedropper')!;
  const lineBtn = sim.world.paint.layout.toolButtons.find((b) => b.id === 'line')!;
  const dropper = sim.world.paintTools!.find((t) => t.id === 'eyedropper')!;

  // Mark eyedropper as carried out of its dock slot
  dropper.status = 'carried';
  dropper.carrierId = sim.player.id;
  sim.world.paint.tool = 'line';

  const dcx = dropperBtn.rect.x + dropperBtn.rect.width * 0.5;
  const dcy = dropperBtn.rect.y + dropperBtn.rect.height * 0.5;
  updatePaintHover(sim.world.paint, paintApp.currentRect, dcx, dcy, false, new Set(['eyedropper']));
  assert.equal(sim.world.paint.hoverUiTarget, null);

  // Clicking the empty dashed slot via world pointer does NOT switch tool to eyedropper
  handlePaintWorldPointerDown(sim.world, dcx, dcy);
  assert.equal(sim.world.paint.tool, 'line');

  // Docked tools (e.g. brush) remain selectable
  const brushBtn = sim.world.paint.layout.toolButtons.find((b) => b.id === 'brush')!;
  handlePaintPointerDown(
    sim.world.paint,
    paintApp.currentRect,
    brushBtn.rect.x + brushBtn.rect.width * 0.5,
    brushBtn.rect.y + brushBtn.rect.height * 0.5,
    new Set(['eyedropper'])
  );
  assert.equal(sim.world.paint.tool, 'brush');
  assert.ok(lineBtn);
});

test('inkHound supports partial water-melt and partial Eraser removal, and erasing blackSwordsman forearm disables sword swings', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);
  stepFixedSimulationTick(sim, 'playing', 'orange', createRawInputSnapshot(), controls, false, [], false);

  const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
  const floorY = sim.world.height - sim.world.taskbarHeight;

  // 1. inkHound partial water melt before full dispel
  const hound = createSketchCreatureInPaint(paintApp, 'inkHound');
  for (let i = 0; i < hound.steps.length; i++) finalizeCreatureStep(hound, i);
  hound.completedSteps = hound.steps.length;
  hound.stepProgress = 1;
  awakenDrawnCreature(hound, sim.player);
  const cX = 640;
  const cY = floorY - 30;
  for (let i = 0; i < hound.points.length; i++) {
    hound.points[i].x = cX + hound.localOffsets[i].dx;
    hound.points[i].y = cY + hound.localOffsets[i].dy;
    hound.points[i].prevX = hound.points[i].x;
    hound.points[i].prevY = hound.points[i].y;
  }
  hound.insideWindowId = null;
  hound.grounded = true;
  sim.creatures.push(hound);

  const dropper = sim.world.paintTools!.find((t) => t.id === 'eyedropper')!;
  dropper.status = 'carried';
  dropper.carrierId = sim.player.id;
  sim.player.hasPaintTool = true;
  sim.player.carriedPaintToolId = 'eyedropper';
  sim.player.facing = 1;
  placeStickman(sim.player, cX - 80, floorY - 35);
  sim.player.grounded = true;
  sim.player.groundY = floorY;

  const raw = createRawInputSnapshot();
  raw.touchHeld.attack = true;
  raw.touchJustPressed.attack = true;
  raw.touchHeld.down = true;
  let sawHoundPartialMelt = false;
  for (let i = 0; i < 45; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, false, [], false);
    if (sim.creatures.length === 1) {
      const hNow = sim.creatures[0];
      const maxMelt = Math.max(hNow.headMelt ?? 0, ...Object.values(hNow.segmentMelt ?? {}), 0);
      if (maxMelt > 0 || (hNow.erasedSegmentKeys?.length ?? 0) > 0) {
        sawHoundPartialMelt = true;
        if ((hNow.erasedSegmentKeys?.length ?? 0) >= 1) {
          assert.ok(hNow.drawnSegments.length >= 2);
          break;
        }
      }
    }
  }
  assert.equal(sawHoundPartialMelt, true);

  // 2. blackSwordsman with erased forearm (6-7) cannot trigger sword swing
  sim.creatures = [];
  sim.player.hasPaintTool = false;
  sim.player.carriedPaintToolId = null;
  dropper.status = 'docked';
  dropper.carrierId = null;

  const swordsman = makeCompleteCreature(paintApp, sim.player);
  swordsman.erasedSegmentKeys = ['6-7'];
  swordsman.drawnSegments = swordsman.drawnSegments.filter((s) => paintSegKey(s.a, s.b) !== '6-7');
  for (let i = 0; i < swordsman.points.length; i++) {
    swordsman.points[i].x = cX + swordsman.localOffsets[i].dx;
    swordsman.points[i].y = floorY - 40 + swordsman.localOffsets[i].dy;
    swordsman.points[i].prevX = swordsman.points[i].x;
    swordsman.points[i].prevY = swordsman.points[i].y;
  }
  swordsman.insideWindowId = null;
  swordsman.grounded = true;
  swordsman.attackCooldown = 0;
  placeStickman(sim.player, cX - 24, floorY - 40);
  sim.creatures.push(swordsman);

  const idleRaw = createRawInputSnapshot();
  for (let i = 0; i < 15; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', idleRaw, controls, false, [], false);
  }
  assert.equal(swordsman.swordSwingTimer, 0);
});

