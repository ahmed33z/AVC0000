import test from 'node:test';
import assert from 'node:assert/strict';
import {
  awakenDrawnCreature,
  createCursorEnemy,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
  stepCursorAndCreatures,
} from './cursorAi';
import {
  closeAppFromStickman,
  createDesktopWorld,
  moveWindowByCursor,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  WINDOW_TITLEBAR_HEIGHT,
} from './desktopState';
import { createRawInputSnapshot } from './inputController';
import {
  computePaintLayout,
  erasePaintCanvasPixelsAt,
  handlePaintPointerDown,
  handlePaintPointerMove,
  handlePaintPointerUp,
  meltPaintCanvasPixelsAt,
} from './paintEngine';
import {
  erodeCreaturePart,
  EYEDROPPER_MAX_WATER,
  EYEDROPPER_WATER_COST_PER_SPRAY,
  paintSegKey,
  stepPaintToolPhysics,
} from './paintToolCombat';
import { createStickman, stepStickmanPhysics } from './physics';
import { cloneDefaultControls } from './settings';
import { createSimulationState, stepFixedSimulationTick } from './simulationEngine';
import {
  CursorEnemyState,
  DrawnCreatureState,
  PaintToolId,
  PaintTrapBoxState,
  Stickman,
  StickPointKey,
} from './types';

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

function equipPaintToolForTest(
  world: ReturnType<typeof createDesktopWorld>,
  actor: Stickman,
  toolId: PaintToolId,
  cursor: CursorEnemyState,
  creatures: DrawnCreatureState[] = []
): void {
  stepPaintToolPhysics(
    world,
    [actor],
    actor,
    {
      pressed: false,
      rawHeld: false,
      aimX: actor.facing,
      aimY: 0,
      attackUsePressed: false,
      attackUseHeld: false,
    },
    true,
    1 / 60,
    cursor,
    creatures
  );
  const tool = world.paintTools?.find((t) => t.id === toolId);
  assert.ok(tool, `Expected Paint tool '${toolId}' to exist`);
  tool.status = 'carried';
  tool.carrierId = actor.id;
  tool.justPickedThisPress = false;
  tool.throwArmed = false;
  tool.throwHoldTime = 0;
  actor.hasPaintTool = true;
  actor.carriedPaintToolId = toolId;
}

function makeIdleStickmanInput() {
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

test('Update19 Req 1: Eyedropper water capacity is finite, stops spraying when empty, and refills on Paint Studio close & reopen', () => {
  const world = createDesktopWorld(1280, 720);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const actor = createStickman('player', 520, world.height - TASKBAR_HEIGHT - 44);
  actor.facing = 1;
  const cursor = createCursorEnemy(1280, 720);
  cursor.stunTimer = 99;

  equipPaintToolForTest(world, actor, 'eyedropper', cursor, []);
  const dropper = world.paintTools!.find((t) => t.id === 'eyedropper')!;
  assert.equal(dropper.maxWaterLevel, EYEDROPPER_MAX_WATER);
  assert.equal(dropper.waterLevel, EYEDROPPER_MAX_WATER);

  // First spray consumes EYEDROPPER_WATER_COST_PER_SPRAY and emits water droplets
  actor.paintToolSprayCooldown = 0;
  const ev1 = stepPaintToolPhysics(
    world,
    [actor],
    actor,
    {
      pressed: false,
      rawHeld: false,
      aimX: 1,
      aimY: 0,
      attackUsePressed: true,
      attackUseHeld: true,
    },
    true,
    1 / 60,
    cursor,
    []
  );
  assert.equal(ev1.sprayedWater, true, 'Eyedropper with water should spray droplets');
  assert.ok((world.paintWaterDroplets?.length ?? 0) > 0, 'Spraying must spawn water droplets');
  assert.equal(
    dropper.waterLevel,
    EYEDROPPER_MAX_WATER - EYEDROPPER_WATER_COST_PER_SPRAY,
    'Single spray must decrement Eyedropper water supply'
  );

  // Drain remaining water completely
  world.paintWaterDroplets = [];
  for (let i = 0; i < 60 && (dropper.waterLevel ?? 0) > 0; i++) {
    actor.paintToolSprayCooldown = 0;
    stepPaintToolPhysics(
      world,
      [actor],
      actor,
      {
        pressed: false,
        rawHeld: false,
        aimX: 1,
        aimY: 0,
        attackUsePressed: true,
        attackUseHeld: true,
      },
      true,
      1 / 60,
      cursor,
      []
    );
  }
  assert.equal(dropper.waterLevel, 0, 'Repeated spraying must deplete Eyedropper down to 0');

  // Once empty, spraying must emit no more droplets
  world.paintWaterDroplets = [];
  actor.paintToolSprayCooldown = 0;
  const evEmpty = stepPaintToolPhysics(
    world,
    [actor],
    actor,
    {
      pressed: false,
      rawHeld: false,
      aimX: 1,
      aimY: 0,
      attackUsePressed: true,
      attackUseHeld: true,
    },
    true,
    1 / 60,
    cursor,
    []
  );
  assert.equal(evEmpty.sprayedWater, false, 'Empty Eyedropper must not spray');
  assert.equal(world.paintWaterDroplets.length, 0, 'Empty Eyedropper must spawn zero droplets');

  // Close Paint Studio (X) and reopen -> water refills to full even while carried
  closeAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  assert.equal(paintApp.status, 'closed');
  assert.equal(dropper.waterLevel, EYEDROPPER_MAX_WATER, 'Closing Paint Studio must refill Eyedropper');

  dropper.waterLevel = 12; // Also verify reopening ensures full supply
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(paintApp.status, 'open');
  assert.equal(dropper.waterLevel, EYEDROPPER_MAX_WATER, 'Reopening Paint Studio must keep Eyedropper full');
});

test('Update19 Req 2: Trapped player moves downward with Paint Studio and restores trapped inside box on close & reopen', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);

  const paintApp = sim.world.apps.find((a) => a.id === 'paint')!;
  // Give Paint Studio plenty of vertical height and place higher up so we can move it downward cleanly
  paintApp.customExpandLevel = 1.5;
  paintApp.targetExpandLevel = 1.5;
  stepDesktopWorld(sim.world, 1 / 60);
  moveWindowByCursor(sim.world, 'paint', paintApp.currentRect.x, 42, 1 / 60, 5000);
  for (let i = 0; i < 4; i++) stepDesktopWorld(sim.world, 1 / 60);

  const pr = paintApp.currentRect;
  const boxW = 92;
  const boxH = 104;
  const boxX = pr.x + pr.width * 0.5 - boxW * 0.5;
  const boxY = Math.min(pr.y + WINDOW_TITLEBAR_HEIGHT + 40, pr.y + pr.height - boxH - 8);

  const trapBox: PaintTrapBoxState = {
    id: 404,
    active: true,
    isDrawing: false,
    drawProgress: 1,
    stage: 2,
    isReinforced: true,
    wallThickness: 11.5,
    targetWallThickness: 11.5,
    upgradeProgress: 1,
    color: '#EC4899',
    targetStickmanId: 'player',
    insideWindowId: 'paint',
    attachedWindowId: 'paint',
    rect: { x: boxX, y: boxY, width: boxW, height: boxH },
    startX: boxX,
    startY: boxY,
    endX: boxX + boxW,
    endY: boxY + boxH,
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
  };
  sim.world.paintTrapBoxes = [trapBox];
  sim.world.paint.brushSize = 36;
  placeStickman(sim.player, boxX + boxW * 0.5, boxY + boxH * 0.5);
  sim.player.insideWindowId = 'paint';
  stepStickmanPhysics(sim.player, sim.world, makeIdleStickmanInput(), 1 / 60);

  const beforeWindowY = paintApp.currentRect.y;
  const beforeBoxY = trapBox.rect.y;
  const beforePelvisY = sim.player.points.pelvis.y;

  // Move Paint Studio downward by 85px and verify trapped box + player move down in lockstep
  moveWindowByCursor(sim.world, 'paint', paintApp.currentRect.x, beforeWindowY + 85, 1 / 60, 6000);
  stepStickmanPhysics(sim.player, sim.world, makeIdleStickmanInput(), 1 / 60);

  const winDy = paintApp.currentRect.y - beforeWindowY;
  const boxDy = trapBox.rect.y - beforeBoxY;
  const playerDy = sim.player.points.pelvis.y - beforePelvisY;
  assert.ok(winDy > 40, `Paint Studio should move downward, winDy=${winDy}`);
  assert.ok(Math.abs(boxDy - winDy) < 2, `Trap box should shift down by winDy (${boxDy} vs ${winDy})`);
  assert.ok(playerDy > winDy * 0.7, `Trapped player must move down with Paint Studio (${playerDy} vs ${winDy})`);
  assert.ok(
    sim.player.points.pelvis.x >= trapBox.rect.x &&
      sim.player.points.pelvis.x <= trapBox.rect.x + trapBox.rect.width &&
      sim.player.points.pelvis.y >= trapBox.rect.y &&
      sim.player.points.pelvis.y <= trapBox.rect.y + trapBox.rect.height,
    'Trapped player must remain enclosed inside the box after Paint moves down'
  );

  // Close Paint Studio (X) and wait until completely closed
  closeAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 45; i++) {
    stepDesktopWorld(sim.world, 1 / 60);
    stepStickmanPhysics(sim.player, sim.world, makeIdleStickmanInput(), 1 / 60);
  }
  assert.equal(paintApp.status, 'closed');
  assert.equal(sim.world.savedPaintTraps?.length ?? 0, 1, 'Trapped box state must be saved when Paint closes');
  assert.equal(sim.world.paintTrapBoxes?.length ?? 0, 0, 'Active Paint trap box suspends while Paint is closed');

  // Reopen Paint Studio and verify player is restored trapped inside the exact same box
  openAppFromStickman(sim.world, 'paint');
  const idleRaw = createRawInputSnapshot();
  sim.cursor.stunTimer = 99;
  for (let i = 0; i < 45; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', idleRaw, controls, false, [], true);
  }
  assert.equal(paintApp.status, 'open');
  assert.equal(sim.world.savedPaintTraps?.length ?? 0, 0, 'Saved snapshot should be consumed upon restore');
  const restoredBox = sim.world.paintTrapBoxes?.find((b) => b.active && b.targetStickmanId === 'player');
  assert.ok(restoredBox, 'Restored trap box must exist when Paint Studio reopens');
  assert.equal(restoredBox.isReinforced, true, 'Reinforced flag must persist across reopen');
  assert.equal(restoredBox.stage, 2);
  assert.equal(sim.world.paint.brushSize, 36, 'Thick brushSize must restore alongside reinforced trap');

  assert.ok(
    sim.player.points.pelvis.x >= restoredBox.rect.x &&
      sim.player.points.pelvis.x <= restoredBox.rect.x + restoredBox.rect.width &&
      sim.player.points.pelvis.y >= restoredBox.rect.y &&
      sim.player.points.pelvis.y <= restoredBox.rect.y + restoredBox.rect.height,
    'Reopening Paint must restore player inside the trap box'
  );

  // Verify player is genuinely trapped in the restored box (trying to run right cannot escape)
  for (let i = 0; i < 25; i++) {
    stepStickmanPhysics(
      sim.player,
      sim.world,
      { ...makeIdleStickmanInput(), right: true },
      1 / 60
    );
  }
  assert.equal(restoredBox.active, true);
  assert.ok(
    sim.player.points.pelvis.x <= restoredBox.rect.x + restoredBox.rect.width + 2,
    'Restored trap box must continue containing the trapped player'
  );
});

test('Update19 Req 3: Contact-accurate melting & erasing on Paint canvas, trap box walls (with gap escape), and drawn creatures', () => {
  const world = createDesktopWorld(1280, 720);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  computePaintLayout(paintApp.currentRect, world.paint);

  // 3a: Pixel-by-pixel melting and erasing on Paint canvas
  const cr = world.paint.layout.canvasRect;
  world.paint.tool = 'brush';
  world.paint.color = '#1E293B';
  world.paint.brushSize = 14;
  const strokeYWorld = cr.y + cr.height * 0.5;
  handlePaintPointerDown(world.paint, paintApp.currentRect, cr.x + 25, strokeYWorld);
  handlePaintPointerMove(world.paint, paintApp.currentRect, cr.x + cr.width * 0.75, strokeYWorld);
  handlePaintPointerUp(world.paint);

  const midCx = Math.round(world.paint.canvasWidth * 0.45);
  const farCx = Math.round(world.paint.canvasWidth * 0.12);
  const eraseCx = Math.round(world.paint.canvasWidth * 0.65);
  const strokeCy = Math.round(world.paint.canvasHeight * 0.5);
  const idxOf = (cx: number, cy: number) => (cy * world.paint.canvasWidth + cx) * 4;

  // Before melt, both midCx and farCx hold dark stroke pigment
  assert.ok(world.paint.pixels[idxOf(midCx, strokeCy)] < 80, 'Expected dark stroke pixel at midCx');
  assert.ok(world.paint.pixels[idxOf(farCx, strokeCy)] < 80, 'Expected dark stroke pixel at farCx');

  const meltedHex = meltPaintCanvasPixelsAt(world.paint, midCx, strokeCy, 8);
  assert.ok(meltedHex, 'Melting contacted painted pixels must dissolve pigment and return sampled color');
  assert.ok(
    world.paint.pixels[idxOf(midCx, strokeCy)] > 120,
    'Contacted pixels at midCx should melt/lighten dynamically'
  );
  assert.ok(
    world.paint.pixels[idxOf(farCx, strokeCy)] < 80,
    'Uncontacted far pixels at farCx must remain untouched'
  );

  const erasedAny = erasePaintCanvasPixelsAt(world.paint, eraseCx, strokeCy, 7);
  assert.equal(erasedAny, true, 'Erasing contacted painted pixels must succeed');
  assert.equal(world.paint.pixels[idxOf(eraseCx, strokeCy)], 255, 'Erased spot must become clean white');
  assert.ok(world.paint.pixels[idxOf(farCx, strokeCy)] < 80, 'Erasing one spot must not clear distant stroke');

  // 3b: Localized water melt spot -> gap on trap wall -> trapped player escapes through gap
  const floorY = world.height - TASKBAR_HEIGHT;
  const trapped = createStickman('player', 560, floorY - 52);
  const ally = createStickman('red', 468, floorY - 52);
  ally.facing = 1;
  const cursor = createCursorEnemy(1280, 720);
  cursor.stunTimer = 99;

  const box: PaintTrapBoxState = {
    id: 808,
    active: true,
    isDrawing: false,
    drawProgress: 1,
    stage: 2,
    isReinforced: true,
    wallThickness: 12,
    targetWallThickness: 12,
    upgradeProgress: 1,
    color: '#38BDF8',
    targetStickmanId: 'player',
    insideWindowId: null,
    rect: { x: 515, y: floorY - 108, width: 92, height: 108 },
    startX: 515,
    startY: floorY - 108,
    endX: 607,
    endY: floorY,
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
  };
  world.paintTrapBoxes = [box];
  equipPaintToolForTest(world, ally, 'eyedropper', cursor, []);

  // Inject water droplets aimed squarely at the mid-section of the left wall
  for (let shot = 0; shot < 3; shot++) {
    world.paintWaterDroplets!.push({
      id: 900 + shot,
      x: box.rect.x + 1,
      y: box.rect.y + box.rect.height * 0.55,
      prevX: box.rect.x - 16,
      prevY: box.rect.y + box.rect.height * 0.55,
      vx: 360,
      vy: 0,
      radius: 4,
      life: 0,
      maxLife: 0.4,
      color: '#38BDF8',
      ownerId: 'red',
      originInsideTrapBoxId: null,
      insideWindowId: null,
    });
    stepPaintToolPhysics(
      world,
      [trapped, ally],
      ally,
      {
        pressed: false,
        rawHeld: false,
        aimX: 1,
        aimY: 0,
        attackUsePressed: false,
        attackUseHeld: false,
      },
      true,
      1 / 60,
      cursor,
      []
    );
  }

  assert.ok((box.walls.left.meltSpots?.length ?? 0) >= 1, 'Water droplets must record localized meltSpots');
  const spotU = box.walls.left.meltSpots![0].u;
  assert.ok(spotU > 0.3 && spotU < 0.8, `Melt spot u (${spotU}) must align with droplet impact point`);
  assert.ok((box.walls.left.gaps?.length ?? 0) >= 1, 'Repeated droplets must open a localized gap at contact point');
  const gap = box.walls.left.gaps![0];
  assert.ok(gap.u0 > 0.05 && gap.u1 < 0.95, 'Gap should be carved locally instead of vanishing the whole wall prematurely');

  // Trapped player escapes left through the melted gap!
  for (let i = 0; i < 65; i++) {
    stepStickmanPhysics(trapped, world, { ...makeIdleStickmanInput(), left: true }, 1 / 60);
    if (!box.active) break;
  }
  assert.ok(trapped.points.pelvis.x < box.rect.x, 'Trapped player must walk out through the melted wall gap');

  // 3c: Grazing Eraser contact carves localized segmentGaps on a drawn creature segment
  const creature = createSketchCreatureInPaint(paintApp, 'blackSwordsman');
  for (let i = 0; i < creature.steps.length; i++) finalizeCreatureStep(creature, i);
  creature.completedSteps = creature.steps.length;
  awakenDrawnCreature(creature, trapped);
  // Extend thigh slightly to guarantee segLen >= 22 and align horizontal grazing sweep at dist ~ 9px
  const p0 = creature.points[0];
  const p8 = creature.points[8];
  p8.x = p0.x - 24;
  p8.y = p0.y + 24;
  p8.prevX = p8.x;
  p8.prevY = p8.y;
  const midX = (p0.x + p8.x) * 0.5;
  const midY = (p0.y + p8.y) * 0.5;
  const eraser = world.paintTools!.find((t) => t.id === 'eraser')!;
  eraser.status = 'thrown';
  eraser.lastThrowerId = 'player';
  // Offset perpendicular to segment (0,8) at ~9px outer distance
  eraser.x = midX - 6.5;
  eraser.y = midY - 6.5;
  eraser.vx = 200;
  eraser.vy = 200;
  creature.eraserHitCooldown = 0;
  stepPaintToolPhysics(
    world,
    [trapped],
    trapped,
    { pressed: false, rawHeld: false, aimX: 0, aimY: 1, attackUsePressed: false, attackUseHeld: false },
    true,
    1 / 60,
    cursor,
    [creature]
  );
  const thighKey = paintSegKey(0, 8);
  const legGaps = creature.segmentGaps?.[thighKey];
  assert.ok(
    (legGaps && legGaps.length > 0) || creature.erasedSegmentKeys?.includes(thighKey),
    'Grazing/contact Eraser sweep must carve localized segmentGap or erase contacted leg segment'
  );
});

test('Update19 Req 4: Drawn entities (Swordsman, Colossus, Hound) slide/skid when a supporting leg is erased or melted', () => {
  const world = createDesktopWorld(1280, 720);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  const target = createStickman('player', 980, floorY);
  target.grounded = true;
  target.groundY = floorY;
  const calmCursor = createCursorEnemy(1280, 720);
  calmCursor.mode = 'stalk';
  calmCursor.drawCooldown = 99;
  calmCursor.grabCooldown = 99;
  calmCursor.windowCooldown = 99;
  calmCursor.paintTrapCooldown = 99;

  const setupGroundedCreature = (kind: 'blackSwordsman' | 'inkColossus' | 'inkHound', startX: number) => {
    const c = createSketchCreatureInPaint(paintApp, kind);
    for (let i = 0; i < c.steps.length; i++) finalizeCreatureStep(c, i);
    c.completedSteps = c.steps.length;
    awakenDrawnCreature(c, target);
    c.insideWindowId = null;
    c.standingSurface = null;
    c.grounded = true;
    const dx = startX - c.points[0].x;
    const dy = floorY - 38 - c.points[0].y;
    for (const pt of c.points) {
      pt.x += dx;
      pt.y += dy;
      pt.prevX = pt.x;
      pt.prevY = pt.y;
    }
    return c;
  };

  // 1. Compare braking skid distance on Black Swordsman: intact vs leg erased
  const intactSword = setupGroundedCreature('blackSwordsman', 420);
  const impairedSword = setupGroundedCreature('blackSwordsman', 420);
  erodeCreaturePart(impairedSword, { type: 'segment', a: 8, b: 9 }, 'erase');

  // Give both identical initial rightward ground velocity and put target near them so desiredVx = 0 (braking!)
  const closeTarget = createStickman('red', 430, floorY);
  closeTarget.grounded = true;
  closeTarget.groundY = floorY;

  const setVelX = (c: DrawnCreatureState, vx: number) => {
    const core = c.points[0];
    core.y = floorY - 36;
    core.prevY = core.y;
    core.prevX = core.x - vx * (1 / 60);
    c.grounded = true;
  };

  setVelX(intactSword, 240);
  setVelX(impairedSword, 240);

  for (let i = 0; i < 20; i++) {
    closeTarget.points.pelvis.x = intactSword.points[0].x;
    stepCursorAndCreatures(calmCursor, [intactSword], world, closeTarget, 1 / 60, false, [], closeTarget, undefined, [closeTarget]);
    closeTarget.points.pelvis.x = impairedSword.points[0].x;
    stepCursorAndCreatures(calmCursor, [impairedSword], world, closeTarget, 1 / 60, false, [], closeTarget, undefined, [closeTarget]);
  }

  assert.equal(intactSword.isSliding, false, 'Intact Swordsman should brake cleanly without sliding');
  assert.equal(impairedSword.isSliding, true, 'Leg-erased Swordsman must enter sliding state');
  assert.ok((impairedSword.skidTimer ?? 0) > 0.1, 'Leg-erased Swordsman must accumulate skidTimer');
  assert.ok(
    impairedSword.points[0].x > intactSword.points[0].x + 12,
    `Leg-erased Swordsman must skid/slide farther (${impairedSword.points[0].x.toFixed(1)}) than intact (${intactSword.points[0].x.toFixed(1)})`
  );

  // 2. Melted leg segment on Ink Colossus also triggers sliding while chasing
  const colossus = setupGroundedCreature('inkColossus', 360);
  colossus.segmentMelt = { [paintSegKey(0, 8)]: 0.65 };
  for (let i = 0; i < 25; i++) {
    stepCursorAndCreatures(calmCursor, [colossus], world, target, 1 / 60, false, [], target, undefined, [target]);
  }
  assert.equal(colossus.isSliding, true, 'Ink Colossus with melted leg segment must slide while moving');
  assert.ok((colossus.skidTimer ?? 0) > 0, 'Ink Colossus skidTimer must advance while sliding');

  // 3. Localized leg segment gap on Ink Hound also triggers sliding
  const hound = setupGroundedCreature('inkHound', 360);
  hound.segmentGaps = { [paintSegKey(2, 10)]: [{ u0: 0.3, u1: 0.65 }] };
  for (let i = 0; i < 25; i++) {
    stepCursorAndCreatures(calmCursor, [hound], world, target, 1 / 60, false, [], target, undefined, [target]);
  }
  assert.equal(hound.isSliding, true, 'Ink Hound with erased/melted leg gap must slide while moving');
  assert.ok((hound.skidTimer ?? 0) > 0, 'Ink Hound skidTimer must advance while sliding');
});
