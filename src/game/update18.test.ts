import test from 'node:test';
import assert from 'node:assert/strict';
import {
  awakenDrawnCreature,
  createCursorEnemy,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
  stepCursorAndCreatures,
} from './cursorAi';
import { createDesktopWorld, openAppFromStickman, stepDesktopWorld, TASKBAR_HEIGHT } from './desktopState';
import { createRawInputSnapshot } from './inputController';
import { computePaintLayout, restorePaintThicknessIfNoActiveReinforcedBox } from './paintEngine';
import { stepInkDripsAndPuddles } from './paintInkEffects';
import { stepPaintToolPhysics } from './paintToolCombat';
import { createStickman, stepStickmanPhysics } from './physics';
import { cloneDefaultControls } from './settings';
import { createSimulationState, stepFixedSimulationTick } from './simulationEngine';
import { CursorEnemyState, DrawnCreatureState, PaintToolId, PaintTrapBoxState, Stickman, StickPointKey } from './types';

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

test('Update18 Req 1: Ink Colossus takes longer to draw, is larger and stronger, and activates partially if interrupted mid-draw', () => {
  const world = createDesktopWorld(1280, 720);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  assert.ok(paintApp, 'Paint app must exist');

  const swordsman = createSketchCreatureInPaint(paintApp, 'blackSwordsman');
  const colossus = createSketchCreatureInPaint(paintApp, 'inkColossus');

  const swordDrawTime = swordsman.steps.reduce((acc, s) => acc + s.strokeDuration, 0);
  const colossusDrawTime = colossus.steps.reduce((acc, s) => acc + s.strokeDuration, 0);
  assert.ok(
    colossusDrawTime > swordDrawTime * 1.6,
    `Expected Ink Colossus draw duration (${colossusDrawTime.toFixed(2)}s) to be significantly longer than Black Swordsman (${swordDrawTime.toFixed(2)}s)`
  );
  assert.ok(colossus.maxHp > swordsman.maxHp * 1.5, 'Ink Colossus must have much higher maxHp');
  const colHeight =
    (colossus.localOffsets[11]?.dy ?? 0) - (colossus.localOffsets[13]?.dy ?? colossus.localOffsets[3].dy);
  const swordHeight = (swordsman.localOffsets[11]?.dy ?? 0) - swordsman.localOffsets[3].dy;
  assert.ok(colHeight > swordHeight * 1.25, 'Ink Colossus must be noticeably larger than Black Swordsman');

  // Verify mid-draw interruption activates partial incomplete Ink Colossus
  const player = createStickman('player', 220, 720 - TASKBAR_HEIGHT);
  const cursor = createCursorEnemy(1280, 720);
  cursor.preferredDrawKind = 'inkColossus';
  cursor.mode = 'drawing';
  cursor.targetAppId = 'paint';
  cursor.x = paintApp.currentRect.x + paintApp.currentRect.width * 0.5;
  cursor.y = paintApp.currentRect.y + paintApp.currentRect.height * 0.5;

  const partial = createSketchCreatureInPaint(paintApp, 'inkColossus');
  finalizeCreatureStep(partial, 0);
  finalizeCreatureStep(partial, 1);
  finalizeCreatureStep(partial, 2);
  partial.completedSteps = 3;
  cursor.activeCreatureId = partial.id;
  const creatures = [partial];

  // Strike the cursor inside Paint while it is drawing step 4
  placeStickman(player, cursor.x - 18, cursor.y + 6);
  player.insideWindowId = 'paint';
  player.facing = 1;
  player.attackTimer = 0.22;
  const ev = stepCursorAndCreatures(
    cursor,
    creatures,
    world,
    player,
    1 / 60,
    false,
    [
      {
        id: 'player',
        x: player.points.pelvis.x,
        y: player.points.pelvis.y,
        facing: 1,
        isPunching: true,
        isSwingingSword: false,
        hasSword: false,
        insideWindowId: 'paint',
      },
    ],
    player,
    undefined,
    [player]
  );

  assert.equal(ev.interruptedDrawing, true, 'Hitting cursor mid-draw must interrupt drawing');
  assert.equal(ev.awakenedCreature, true, 'Interrupted partial Ink Colossus must awaken immediately');
  assert.equal(partial.status, 'active', 'Partial Ink Colossus should become active');
  assert.equal(partial.isComplete, false, 'Interrupted Colossus should remain incomplete/partial');
  assert.ok(
    partial.hp > 0 && partial.hp === partial.maxHp && partial.maxHp < colossus.maxHp,
    'Partial Colossus HP/maxHp should scale proportionally'
  );
  assert.equal(partial.hasHeavyWeapon, false, 'Unfinished Colossus without last club step should lack club');

  // Verify complete Ink Colossus deals significantly higher attack damage than complete Black Swordsman
  const completeColossus = createSketchCreatureInPaint(paintApp, 'inkColossus');
  for (let i = 0; i < completeColossus.steps.length; i++) finalizeCreatureStep(completeColossus, i);
  completeColossus.completedSteps = completeColossus.steps.length;
  awakenDrawnCreature(completeColossus, player);
  assert.equal(completeColossus.hasHeavyWeapon, true);

  const victim = createStickman('red', 600, 720 - TASKBAR_HEIGHT);
  const initHp = victim.hp;
  const dx = victim.points.pelvis.x - 28 - completeColossus.points[0].x;
  const dy = victim.points.pelvis.y - completeColossus.points[0].y;
  for (const pt of completeColossus.points) {
    pt.x += dx;
    pt.y += dy;
    pt.prevX = pt.x;
    pt.prevY = pt.y;
  }
  completeColossus.grounded = true;
  completeColossus.attackCooldown = 0;
  completeColossus.insideWindowId = null;

  const calmCursor = createCursorEnemy(1280, 720);
  calmCursor.mode = 'stalk';
  calmCursor.drawCooldown = 99;
  calmCursor.grabCooldown = 99;
  calmCursor.windowCooldown = 99;
  calmCursor.paintTrapCooldown = 99;

  for (let i = 0; i < 45; i++) {
    stepCursorAndCreatures(
      calmCursor,
      [completeColossus],
      world,
      victim,
      1 / 60,
      false,
      [],
      victim,
      undefined,
      [victim]
    );
    if (victim.hp < initHp) break;
  }
  const dmgDealt = initHp - victim.hp;
  assert.ok(dmgDealt >= 18, `Expected complete Ink Colossus hit damage >= 18, got ${dmgDealt}`);
});

test('Update18 Req 2a: First Rectangle trap can be broken solo by inside strikes while enclosing target', () => {
  const world = createDesktopWorld(1280, 720);
  const target = createStickman('player', 640, 720 - TASKBAR_HEIGHT);
  const cursor = createCursorEnemy(1280, 720);
  cursor.mode = 'trapMoveToPaintRect';
  cursor.paintTrapTotalCount = 0;
  cursor.trapTargetStickmanId = 'player';
  cursor.grabCooldown = 99;
  cursor.windowCooldown = 99;
  cursor.drawCooldown = 99;

  let trapped = false;
  for (let i = 0; i < 240; i++) {
    stepDesktopWorld(world, 1 / 60);
    stepStickmanPhysics(target, world, {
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
    }, 1 / 60);
    const ev = stepCursorAndCreatures(
      cursor,
      [],
      world,
      target,
      1 / 60,
      false,
      [],
      target,
      undefined,
      [target]
    );
    if (ev.paintBoxTrapped) trapped = true;
    const activeBox = (world.paintTrapBoxes ?? []).find((b) => b.active && !b.isDrawing);
    if (trapped && activeBox) break;
  }

  assert.equal(trapped, true, 'Cursor should trap target in a Stage 1 Paint rectangle box');
  assert.equal(world.paint.tool, 'rect', 'Cursor should select the Rectangle tool in Paint Studio');
  const box = world.paintTrapBoxes!.find((b) => b.active)!;
  assert.equal(box.stage, 1);
  assert.equal(box.isReinforced, false);
  assert.ok(box.wallThickness <= 5, 'Stage 1 box walls should start thin');

  // Verify trapped player cannot walk out of intact Stage 1 box
  for (let i = 0; i < 30; i++) {
    stepStickmanPhysics(target, world, {
      left: false,
      right: true,
      up: false,
      down: false,
      jumpHeld: false,
      jumpPressed: true,
      attackPressed: false,
      dashPressed: false,
      interactPressed: false,
      pickThrowPressed: false,
      coopPressed: false,
    }, 1 / 60);
  }
  assert.ok(
    target.points.pelvis.x >= box.rect.x && target.points.pelvis.x <= box.rect.x + box.rect.width,
    'Target must remain enclosed inside intact Stage 1 box'
  );

  // Strike from inside 3 times (waiting past hitCooldown each time) to break Stage 1 box solo
  for (let hit = 0; hit < 4; hit++) {
    for (let wait = 0; wait < 20; wait++) {
      stepDesktopWorld(world, 1 / 60);
    }
    target.attackTimer = 0.24;
    stepCursorAndCreatures(
      cursor,
      [],
      world,
      target,
      1 / 60,
      false,
      [
        {
          id: 'player',
          x: target.points.pelvis.x,
          y: target.points.pelvis.y,
          facing: 1,
          isPunching: true,
          isSwingingSword: false,
          hasSword: false,
          insideWindowId: null,
        },
      ],
      target,
      undefined,
      [target]
    );
    if (!box.active) break;
  }

  assert.equal(box.active, false, 'Inside strikes must break Stage 1 weak rectangle trap solo');
});

test('Update18 Req 2b: Subsequent Rectangle trap uses Paint Thickness slider to lock thick walls immune to solo hits, escapable via co-op Eraser or Eyedropper', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);

  placeStickman(sim.player, 620, 720 - TASKBAR_HEIGHT - 44);
  placeStickman(sim.redPlayer, 430, 720 - TASKBAR_HEIGHT - 44);
  sim.cursor.paintTrapTotalCount = 1; // Next trap triggers Stage 2 thickness upgrade
  sim.cursor.mode = 'trapMoveToPaintRect';
  sim.cursor.trapTargetStickmanId = 'player';
  sim.cursor.grabCooldown = 99;
  sim.cursor.windowCooldown = 99;
  sim.cursor.drawCooldown = 99;
  sim.world.paint.brushSize = 4;

  const rawIdle = createRawInputSnapshot();
  let reinforced = false;
  for (let i = 0; i < 240; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
    const b = (sim.world.paintTrapBoxes ?? []).find((x) => x.active && x.isReinforced);
    if (b) {
      reinforced = true;
      break;
    }
  }

  assert.equal(reinforced, true, 'Cursor should move to Paint thickness slider and reinforce the Stage 2 box');
  assert.ok(sim.world.paint.brushSize >= 28, 'Paint Studio brushSize/thickness slider should be cranked up');
  const box = sim.world.paintTrapBoxes!.find((b) => b.active)!;
  assert.equal(box.stage, 2);
  assert.equal(box.isReinforced, true);
  assert.ok(box.wallThickness >= 10, 'Reinforced box wall thickness should visibly thicken');

  // Trapped player tries hitting from inside repeatedly -> cannot break reinforced Stage 2 box
  for (let hit = 0; hit < 6; hit++) {
    for (let w = 0; w < 20; w++) stepDesktopWorld(sim.world, 1 / 60);
    sim.player.attackTimer = 0.24;
    stepCursorAndCreatures(
      sim.cursor,
      [],
      sim.world,
      sim.player,
      1 / 60,
      false,
      [
        {
          id: 'player',
          x: sim.player.points.pelvis.x,
          y: sim.player.points.pelvis.y,
          facing: 1,
          isPunching: true,
          isSwingingSword: false,
          hasSword: false,
          insideWindowId: null,
        },
      ],
      sim.player,
      undefined,
      [sim.player, sim.redPlayer, sim.partner]
    );
  }
  assert.equal(box.active, true, 'Trapped player must NOT be able to break Stage 2 thick box solo');

  // Co-op ally (Red) grabs Eraser and scrubs the left wall open!
  equipPaintToolForTest(sim.world, sim.redPlayer, 'eraser', sim.cursor, sim.creatures);
  sim.redPlayer.facing = 1;
  placeStickman(sim.redPlayer, box.rect.x - 16, box.rect.y + box.rect.height * 0.5);

  sim.cursor.stunTimer = 5.0;
  for (let scrub = 0; scrub < 8; scrub++) {
    sim.redPlayer.paintToolSprayCooldown = 0;
    stepPaintToolPhysics(
      sim.world,
      [sim.player, sim.redPlayer, sim.partner],
      sim.redPlayer,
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
      sim.cursor,
      sim.creatures
    );
    if (!box.walls.left.intact) break;
  }

  assert.equal(box.walls.left.intact, false, 'Ally using Eraser must wipe open the contacted box wall');

  // Trapped player walks left through the erased open wall and escapes!
  for (let i = 0; i < 60; i++) {
    stepStickmanPhysics(
      sim.player,
      sim.world,
      {
        left: true,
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
      },
      1 / 60
    );
    if (!box.active) break;
  }
  assert.equal(box.active, false, 'Trapped player should walk out through erased wall and become free');
  assert.ok(sim.player.points.pelvis.x < box.rect.x, 'Player pelvis must exit past the erased left wall');
});

test('Update18 Req 3: Eyedropper melting spawns exact-color ink drips -> puddles -> 8 fading colored footprints', () => {
  const world = createDesktopWorld(1280, 720);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  // Case A: Active reinforced colored trap box melted by Eyedropper water spray
  const trapColor = '#EC4899';
  const box: PaintTrapBoxState = {
    id: 99,
    targetStickmanId: 'player',
    stage: 2,
    isReinforced: true,
    color: trapColor,
    wallThickness: 11.5,
    targetWallThickness: 11.5,
    upgradeProgress: 1,
    startX: 480,
    startY: floorY - 104,
    endX: 570,
    endY: floorY,
    rect: { x: 480, y: floorY - 104, width: 90, height: 104 },
    active: true,
    isDrawing: false,
    drawProgress: 1,
    soloHits: 0,
    soloHitsRequired: 3,
    hitCooldown: 0,
    hitFlash: 0,
    shakeTimer: 0,
    insideWindowId: null,
    walls: {
      top: { intact: true, melt: 0, erased: false, hitFlash: 0 },
      right: { intact: true, melt: 0, erased: false, hitFlash: 0 },
      bottom: { intact: true, melt: 0, erased: false, hitFlash: 0 },
      left: { intact: true, melt: 0, erased: false, hitFlash: 0 },
    },
  };
  world.paintTrapBoxes!.push(box);

  // Case B: Drawn creature in Paint equipped with emerald color & ally equipped with Eyedropper
  const redAlly = createStickman('red', 440, floorY);
  redAlly.facing = 1;
  const cursor = createCursorEnemy(1280, 720);
  cursor.stunTimer = 99;

  const creature = createSketchCreatureInPaint(paintApp, 'inkColossus');
  for (let i = 0; i < creature.steps.length; i++) finalizeCreatureStep(creature, i);
  creature.completedSteps = creature.steps.length;
  awakenDrawnCreature(creature, redAlly);
  creature.color = '#10B981';

  equipPaintToolForTest(world, redAlly, 'eyedropper', cursor, [creature]);

  // Spray Eyedropper water onto left wall of box until wall breaches and drips land as puddle
  for (let i = 0; i < 60; i++) {
    if (i % 6 === 0) {
      redAlly.paintToolSprayCooldown = 0;
    }
    stepPaintToolPhysics(
      world,
      [redAlly],
      redAlly,
      {
        pressed: false,
        rawHeld: false,
        aimX: 1,
        aimY: 0,
        attackUsePressed: i % 6 === 0,
        attackUseHeld: true,
      },
      true,
      1 / 60,
      cursor,
      [creature]
    );
    stepInkDripsAndPuddles(world, [redAlly], [creature], 1 / 60);
    if ((world.inkPuddles?.length ?? 0) > 0 && !box.walls.left.intact) break;
  }

  assert.equal(box.walls.left.intact, false, 'Eyedropper water spray should melt through trap box left wall');
  const pinkPuddle = (world.inkPuddles ?? []).find(
    (p) => p.color.toUpperCase() === trapColor.toUpperCase() && p.surfaceKind === 'desktop'
  );
  assert.ok(pinkPuddle, 'Melted box wall drips should form a matching #EC4899 colored puddle on the floor');

  // Stickman steps into pink puddle then walks away for 8 footprints
  const walker = createStickman('player', pinkPuddle!.x - 2, floorY);
  walker.grounded = true;
  walker.groundY = floorY;
  walker.standingSurface = null;

  for (let i = 0; i < 4; i++) {
    stepInkDripsAndPuddles(world, [walker], [], 1 / 60);
  }
  assert.equal(walker.footInkColor?.toUpperCase(), trapColor.toUpperCase());
  assert.equal(walker.footInkSteps, 8, 'Stepping in puddle should charge 8 colored footprint steps');

  for (let step = 0; step < 220 && (walker.footInkSteps ?? 0) > 0; step++) {
    stepStickmanPhysics(
      walker,
      world,
      {
        left: true,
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
      },
      1 / 60
    );
    stepInkDripsAndPuddles(world, [walker], [], 1 / 60);
  }

  const pinkFootprints = (world.inkFootprints ?? []).filter(
    (fp) => fp.color.toUpperCase() === trapColor.toUpperCase()
  );
  assert.equal(pinkFootprints.length, 8, 'Stickman walking away from puddle should stamp 8 colored footprints');
  assert.ok(
    pinkFootprints[0].baseAlpha > pinkFootprints[7].baseAlpha,
    'Footprint trail should gradually fade across steps'
  );
  assert.equal(walker.footInkSteps, 0, 'After 8 steps stickman feet should become clean');
  assert.equal(walker.footInkColor, null);

  // Drawn creature walking through a colored puddle also leaves 8 colored footprints
  const emeraldPuddleX = 820;
  world.fallingInkDrips!.push({
    id: 500,
    x: emeraldPuddleX,
    y: floorY - 2,
    prevY: floorY - 12,
    vx: 0,
    vy: 200,
    radius: 3,
    color: '#10B981',
    insideWindowId: null,
  });
  stepInkDripsAndPuddles(world, [], [creature], 1 / 60);
  const emeraldPuddle = world.inkPuddles!.find((p) => p.color.toUpperCase() === '#10B981');
  assert.ok(emeraldPuddle, 'Falling #10B981 drip should create a #10B981 puddle');

  creature.insideWindowId = null;
  creature.standingSurface = null;
  creature.grounded = true;
  const cFootY = creature.points[9].y;
  const cdx = emeraldPuddleX - creature.points[9].x;
  const cdy = floorY - cFootY;
  for (const pt of creature.points) {
    pt.x += cdx;
    pt.y += cdy;
    pt.prevX = pt.x;
    pt.prevY = pt.y;
  }
  stepInkDripsAndPuddles(world, [], [creature], 1 / 60);
  assert.equal(creature.footInkColor?.toUpperCase(), '#10B981');
  assert.equal(creature.footInkSteps, 8);

  for (let i = 0; i < 80 && (creature.footInkSteps ?? 0) > 0; i++) {
    for (const pt of creature.points) {
      pt.x += 5;
      pt.prevX = pt.x;
    }
    stepInkDripsAndPuddles(world, [], [creature], 1 / 60);
  }
  const emeraldPrints = world.inkFootprints!.filter((fp) => fp.color.toUpperCase() === '#10B981');
  assert.equal(emeraldPrints.length, 8, 'Drawn creature walking from puddle should also stamp 8 colored footprints');
});

test('Update18 Req 4: Strict external-only rescue for thick boxes, inside tools fail, and brushSize restores to 6 on free', () => {
  const sim = createSimulationState(1280, 720);
  const controls = cloneDefaultControls();
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);

  placeStickman(sim.player, 620, 720 - TASKBAR_HEIGHT - 44);
  placeStickman(sim.redPlayer, 430, 720 - TASKBAR_HEIGHT - 44);
  sim.cursor.paintTrapTotalCount = 1; // Triggers reinforced box after Paint-inside trap
  sim.cursor.mode = 'trapMoveToPaintRect';
  sim.cursor.trapTargetStickmanId = 'player';
  sim.cursor.grabCooldown = 99;
  sim.cursor.windowCooldown = 99;
  sim.cursor.drawCooldown = 99;
  sim.world.paint.brushSize = 6;

  const rawIdle = createRawInputSnapshot();
  const sampledBrushSizes: number[] = [];
  let slammedEdge = false;
  let reinforced = false;

  for (let i = 0; i < 300; i++) {
    const preMode: string = sim.cursor.mode;
    stepFixedSimulationTick(sim, 'playing', 'orange', rawIdle, controls, false, [], true);
    if (preMode === 'trapEdgeSlam' && sim.cursor.trapSlammedAtEdge) {
      slammedEdge = true;
    }
    if ((sim.cursor.mode as string) === 'trapUpgradeThickness') {
      sampledBrushSizes.push(sim.world.paint.brushSize);
    }
    const b = (sim.world.paintTrapBoxes ?? []).find((x) => x.active && x.isReinforced);
    if (b) {
      reinforced = true;
      break;
    }
  }

  assert.equal(slammedEdge, true, 'Cursor must slam player against screen edge before Paint box enclosure');
  assert.equal(reinforced, true, 'Cursor must lock reinforced Paint trap box');
  assert.ok(
    sampledBrushSizes.some((sz) => sz > 6 && sz < 34),
    `Expected gradual Thickness slider ramp instead of instant snap (samples: ${sampledBrushSizes.join(', ')})`
  );

  const box = sim.world.paintTrapBoxes!.find((b) => b.active && b.isReinforced)!;
  assert.equal(box.insideWindowId, 'paint', 'Box trap must occur inside Paint Studio');
  assert.equal(sim.player.insideWindowId, 'paint', 'Trapped player must be pulled inside Paint Studio');

  // Inside trapped player cannot open thick box using Eyedropper OR Eraser OR thrown tool
  const cx = box.rect.x + box.rect.width * 0.5;
  const cy = box.rect.y + box.rect.height * 0.5;
  placeStickman(sim.player, cx, cy);
  sim.player.insideWindowId = 'paint';
  sim.player.facing = 1;
  sim.cursor.stunTimer = 99;

  equipPaintToolForTest(sim.world, sim.player, 'eyedropper', sim.cursor, sim.creatures);
  for (let i = 0; i < 30; i++) {
    sim.player.paintToolSprayCooldown = 0;
    stepPaintToolPhysics(
      sim.world,
      [sim.player, sim.redPlayer],
      sim.player,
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
      sim.cursor,
      sim.creatures
    );
  }
  assert.equal(box.walls.right.melt, 0, 'Trapped player spraying Eyedropper from inside must NOT melt thick box');
  assert.equal(box.walls.right.intact, true);

  equipPaintToolForTest(sim.world, sim.player, 'eraser', sim.cursor, sim.creatures);
  for (let i = 0; i < 12; i++) {
    sim.player.paintToolSprayCooldown = 0;
    stepPaintToolPhysics(
      sim.world,
      [sim.player, sim.redPlayer],
      sim.player,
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
      sim.cursor,
      sim.creatures
    );
  }
  assert.equal(box.walls.right.erased, false, 'Trapped player scrubbing Eraser from inside must NOT open thick box');
  assert.equal(box.walls.right.intact, true);

  // Also test thrown Eyedropper & Eraser by trapped player
  const eraserTool = sim.world.paintTools!.find((t) => t.id === 'eraser')!;
  eraserTool.status = 'thrown';
  eraserTool.carrierId = 'player';
  eraserTool.x = box.rect.x + box.rect.width - 6;
  eraserTool.y = cy;
  eraserTool.vx = 420;
  eraserTool.vy = 0;
  stepPaintToolPhysics(
    sim.world,
    [sim.player, sim.redPlayer],
    sim.player,
    { pressed: false, rawHeld: false, aimX: 1, aimY: 0, attackUsePressed: false, attackUseHeld: false },
    true,
    1 / 60,
    sim.cursor,
    sim.creatures
  );
  assert.equal(box.walls.right.intact, true, 'Thrown Eraser by trapped player must NOT break thick box');

  // Outside ally Red using Eyedropper melts left wall open and restores brushSize to 6 once player exits
  equipPaintToolForTest(sim.world, sim.redPlayer, 'eyedropper', sim.cursor, sim.creatures);
  sim.redPlayer.facing = 1;
  sim.redPlayer.insideWindowId = 'paint';
  placeStickman(sim.redPlayer, box.rect.x - 18, cy);
  for (let i = 0; i < 50; i++) {
    if (i % 4 === 0) sim.redPlayer.paintToolSprayCooldown = 0;
    stepPaintToolPhysics(
      sim.world,
      [sim.player, sim.redPlayer],
      sim.redPlayer,
      {
        pressed: false,
        rawHeld: false,
        aimX: 1,
        aimY: 0,
        attackUsePressed: i % 4 === 0,
        attackUseHeld: true,
      },
      true,
      1 / 60,
      sim.cursor,
      sim.creatures
    );
    if (!box.walls.left.intact) break;
  }
  assert.equal(box.walls.left.intact, false, 'Outside ally Eyedropper must melt thick box wall open');

  // Trapped player walks out -> box deactivates -> brushSize resets to normal (6)
  for (let i = 0; i < 70; i++) {
    stepStickmanPhysics(
      sim.player,
      sim.world,
      {
        left: true,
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
      },
      1 / 60
    );
    stepDesktopWorld(sim.world, 1 / 60);
    if (!box.active) break;
  }
  assert.equal(box.active, false);
  restorePaintThicknessIfNoActiveReinforcedBox(sim.world, 6);
  assert.equal(sim.world.paint.brushSize, 6, 'Paint Thickness slider must reset to 6 once thick trap box is cleared');
});

test('Update18 Req 5: Selection Cage avoids Recycle Bin, max 1 reinforced Paint box at a time, escalation, & 1-col Paint UI', () => {
  const world = createDesktopWorld(1280, 720);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 20; i++) stepDesktopWorld(world, 1 / 60);
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  computePaintLayout(paintApp.currentRect, world.paint);

  // Check 1-column tool rail and full Thickness label width
  const buttons = world.paint.layout.toolButtons;
  assert.equal(buttons.length, 7, 'Paint Studio should expose all 7 tool buttons');
  const firstX = buttons[0].rect.x;
  for (const btn of buttons) {
    assert.ok(Math.abs(btn.rect.x - firstX) <= 1, 'All Paint Studio tools must align in 1 vertical column');
  }
  assert.ok(
    world.paint.layout.sizeSliderRect.width >= 66,
    `Size slider width (${world.paint.layout.sizeSliderRect.width}) should fit full "Thickness" label`
  );

  // Selection Cage must not lock near Recycle Bin when player is standing right on top of Recycle Bin
  const binVictim = createStickman('player', world.recycleBin.rect.x + 28, world.recycleBin.rect.y + 30);
  const cursor = createCursorEnemy(1280, 720);
  cursor.mode = 'distractedChase';
  cursor.distractedTargetId = 'player';
  cursor.distractedTimer = 4.0;
  cursor.x = binVictim.points.pelvis.x;
  cursor.y = binVictim.points.pelvis.y;

  for (let i = 0; i < 90; i++) {
    stepCursorAndCreatures(cursor, [], world, binVictim, 1 / 60, false, [], binVictim, undefined, [binVictim]);
    if (world.selectionCages.length > 0 && !world.selectionCages[0].isDragging) break;
  }
  assert.ok(world.selectionCages.length > 0, 'Cursor distracted chase should spawn Selection Cage');
  const cage = world.selectionCages[0];
  const br = world.recycleBin.rect;
  const overlapsBin =
    cage.rect.x < br.x + br.width + 12 &&
    cage.rect.x + cage.rect.width > br.x - 12 &&
    cage.rect.y < br.y + br.height + 12 &&
    cage.rect.y + cage.rect.height > br.y - 12;
  assert.equal(overlapsBin, false, 'Selection Cage must never trap a player over or near Recycle Bin');

  // Max 1 active reinforced Paint box at a time: if one reinforced box is active, second Paint trap stays thin
  world.paintTrapBoxes = [
    {
      id: 777,
      targetStickmanId: 'red',
      stage: 2,
      isReinforced: true,
      color: '#111827',
      wallThickness: 12,
      targetWallThickness: 12,
      upgradeProgress: 1,
      startX: 460,
      startY: 320,
      endX: 550,
      endY: 420,
      rect: { x: 460, y: 320, width: 90, height: 100 },
      active: true,
      isDrawing: false,
      drawProgress: 1,
      soloHits: 0,
      soloHitsRequired: 3,
      hitCooldown: 0,
      hitFlash: 0,
      shakeTimer: 0,
      insideWindowId: 'paint',
      walls: {
        top: { intact: true, melt: 0, erased: false, hitFlash: 0 },
        right: { intact: true, melt: 0, erased: false, hitFlash: 0 },
        bottom: { intact: true, melt: 0, erased: false, hitFlash: 0 },
        left: { intact: true, melt: 0, erased: false, hitFlash: 0 },
      },
    },
  ];
  world.paint.brushSize = 36;
  restorePaintThicknessIfNoActiveReinforcedBox(world, 6);
  assert.equal(world.paint.brushSize, 36, 'Must NOT shrink Thickness while another reinforced box is still active');

  // Escalation stage increments when Paint drawing is interrupted
  const player = createStickman('player', 500, 720 - TASKBAR_HEIGHT - 40);
  const escCursor = createCursorEnemy(1280, 720);
  escCursor.drawEscalationStage = 0;
  escCursor.mode = 'drawing';
  const creature = createSketchCreatureInPaint(paintApp, 'blackSwordsman');
  escCursor.activeCreatureId = creature.id;
  escCursor.x = creature.points[0].x;
  escCursor.y = creature.points[0].y;
  placeStickman(player, escCursor.x - 16, escCursor.y + 4);
  player.insideWindowId = 'paint';
  player.facing = 1;
  player.attackTimer = 0.2;
  stepCursorAndCreatures(
    escCursor,
    [creature],
    world,
    player,
    1 / 60,
    false,
    [
      {
        id: 'player',
        x: player.points.pelvis.x,
        y: player.points.pelvis.y,
        facing: 1,
        isPunching: true,
        isSwingingSword: false,
        hasSword: false,
        insideWindowId: 'paint',
      },
    ],
    player,
    undefined,
    [player]
  );
  assert.equal(escCursor.drawEscalationStage, 1, 'Interrupting drawing should advance Cursor escalation stage');
});
