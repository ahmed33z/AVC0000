import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCursorEnemy,
  stepCursorAndCreatures,
  triggerContextMenuOption,
} from './cursorAi';
import {
  createDesktopWorld,
  openContextMenu,
  stepDesktopWorld,
  stepSystemMetrics,
  updateContextMenuHover,
} from './desktopState';
import { createRawInputSnapshot } from './inputController';
import { createStickman } from './physics';
import { cloneDefaultControls } from './settings';
import {
  createSimulationState,
  FIXED_PHYSICS_DT,
  stepSimulationFrame,
} from './simulationEngine';

test('Taskbar CPU (%) & Temperature (°C) tray icons sit on bottom-right taskbar and scale with workload', () => {
  const world = createDesktopWorld(1420, 780);
  const barY = world.height - world.taskbarHeight;
  const { cpuIconRect, tempIconRect } = world.systemMetrics;

  assert.ok(cpuIconRect.x > world.width * 0.75, 'CPU icon is placed on bottom-right taskbar');
  assert.ok(tempIconRect.x > cpuIconRect.x, 'Temperature icon sits next to CPU icon on bottom-right');
  assert.ok(
    cpuIconRect.y >= barY && cpuIconRect.y + cpuIconRect.height <= world.height,
    'CPU icon fits vertically inside taskbar'
  );
  assert.ok(
    tempIconRect.y >= barY && tempIconRect.y + tempIconRect.height <= world.height,
    'Temp icon fits vertically inside taskbar'
  );

  const initialCpu = world.systemMetrics.cpuUsage;
  const initialTemp = world.systemMetrics.temperatureC;

  world.openCount = 3;
  for (let i = 0; i < 60; i++) {
    stepSystemMetrics(world, 2, true, FIXED_PHYSICS_DT);
  }

  assert.ok(
    world.systemMetrics.cpuUsage > initialCpu + 20,
    `CPU load rises under active windows & creatures (${initialCpu} -> ${world.systemMetrics.cpuUsage})`
  );
  assert.ok(
    world.systemMetrics.temperatureC > initialTemp + 8,
    `Temperature rises cleanly with CPU load (${initialTemp} -> ${world.systemMetrics.temperatureC})`
  );
});

test('Right-Click Context Menu starts unhighlighted, hovers strictly under cursor, and reacts to player sword/hits', () => {
  const sim = createSimulationState(1420, 780);
  const raw = createRawInputSnapshot();
  const controls = cloneDefaultControls();

  openContextMenu(sim.world, 460, 420, 'desktop', null);
  const cm = sim.world.contextMenu;

  assert.equal(cm.isOpen, true);
  assert.equal(cm.hoveredIndex, -1, 'Context menu must NOT pre-highlight any option on open');
  assert.deepEqual(
    cm.items.map((it) => it.label),
    [
      'Open',
      'Refresh',
      'Fix',
      'Delete',
      '<empty>',
      '<empty>',
      'Give super power',
      'Recycle',
      '<empty>',
    ]
  );

  // Moving cursor outside menu keeps hoveredIndex === -1
  assert.equal(updateContextMenuHover(sim.world, 100, 100), -1);

  // Moving cursor directly onto 'Recycle' highlights ONLY index 7
  const recycleItem = cm.items[7];
  const hovered = updateContextMenuHover(
    sim.world,
    recycleItem.rect.x + recycleItem.rect.width * 0.5,
    recycleItem.rect.y + recycleItem.rect.height * 0.5
  );
  assert.equal(hovered, 7);
  assert.equal(sim.world.contextMenu.hoveredIndex, 7);

  // Player grounded near left of an open context menu, throwing sword through 'Give super power' (index 6)
  const floorY = sim.world.height - sim.world.taskbarHeight;
  openContextMenu(sim.world, 460, floorY - 220, 'desktop', null);
  const promoteItem = sim.world.contextMenu.items[6];
  assert.equal(promoteItem.id, 'promote');
  sim.player.hasSword = true;
  sim.player.facing = 1;
  const startX = promoteItem.rect.x - 110;
  const dx = startX - sim.player.points.pelvis.x;
  for (const k of Object.keys(sim.player.points) as Array<keyof typeof sim.player.points>) {
    sim.player.points[k].x += dx;
    sim.player.points[k].prevX = sim.player.points[k].x;
  }

  raw.keysJustPressed.add('KeyF');
  raw.keysHeld.add('KeyF');
  raw.keysHeld.add('ArrowRight');
  for (let f = 0; f < 22; f++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', raw, controls, true, false);
  }
  raw.keysHeld.delete('KeyF');
  for (let f = 0; f < 24; f++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', raw, controls, true, false);
    if (!sim.world.contextMenu.isOpen) break;
  }

  assert.equal(sim.world.contextMenu.isOpen, false, 'Sword impact closes triggered context menu');
  assert.equal(sim.world.contextMenu.lastTriggeredId, 'promote');
  assert.ok(
    (sim.player.superPowerTimer ?? 0) > 5,
    'Hitting Give super power grants Super Power to the player'
  );
});

test('Recycle Bin capture -> right-click -> hover Recycle (NOT Delete) eliminates trapped player', () => {
  const sim = createSimulationState(1420, 780);
  const raw = createRawInputSnapshot();
  const controls = cloneDefaultControls();

  // Recycle bin is in top corner
  assert.ok(sim.world.recycleBin.rect.x < 120 && sim.world.recycleBin.rect.y < 140);

  // Verify triggering 'delete' while a player is trapped does NOT eliminate them
  sim.player.trappedInBin = true;
  sim.world.recycleBin.trappedCharacterId = 'orange';
  openContextMenu(
    sim.world,
    sim.world.recycleBin.rect.x + sim.world.recycleBin.rect.width + 6,
    sim.world.recycleBin.rect.y + 10,
    'recycleBin',
    'orange'
  );
  triggerContextMenuOption(
    sim.world,
    'delete',
    [sim.player, sim.redPlayer, sim.partner],
    sim.cursor,
    sim.creatures,
    sim.redPlayer,
    {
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
    }
  );
  // Step 12 frames (~0.2s) for brief pressed visual state (0.14s) to finish and execute 'delete'
  for (let i = 0; i < 12; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
    if (!sim.world.contextMenu.isOpen) break;
  }
  assert.equal(sim.world.contextMenu.lastTriggeredId, 'delete');
  assert.equal(sim.player.eliminated, false, 'Clicking Delete on bin must NOT eliminate trapped player');
  assert.equal(sim.player.trappedInBin, true);

  // Reset for full AI cursor bin capture -> Recycle flow
  sim.player.trappedInBin = false;
  sim.world.recycleBin.trappedCharacterId = null;

  // Trigger AI cursor bin capture sequence on orange player
  sim.cursor.mode = 'binGrabApproach';
  sim.cursor.targetStickmanId = 'player';
  sim.cursor.x = sim.player.points.lFoot.x;
  sim.cursor.y = sim.player.points.lFoot.y;
  sim.cursor.modeTimer = 0;

  let sawOpenMenuWithNoPreHighlight = false;
  let sawTrappedPoseInsideBin = false;
  let minTrappedHandY = Infinity;
  let maxTrappedHandY = -Infinity;
  const binRimY = sim.world.recycleBin.rect.y + 15;
  for (let i = 0; i < 420; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
    if (sim.player.trappedInBin && !sim.player.eliminated) {
      minTrappedHandY = Math.min(minTrappedHandY, sim.player.points.lHand.y);
      maxTrappedHandY = Math.max(maxTrappedHandY, sim.player.points.lHand.y);
      if (
        sim.player.points.head.y < binRimY &&
        sim.player.points.pelvis.y > binRimY &&
        sim.player.points.lFoot.y > binRimY + 20
      ) {
        sawTrappedPoseInsideBin = true;
      }
    }
    if (sim.world.contextMenu.isOpen && sim.world.contextMenu.hoveredIndex === -1) {
      sawOpenMenuWithNoPreHighlight = true;
    }
    if (sim.player.eliminated) break;
  }

  assert.equal(sawTrappedPoseInsideBin, true, 'Trapped player torso/legs stay wedged inside bin with head peeking above rim');
  assert.ok(maxTrappedHandY - minTrappedHandY > 4, 'Trapped player flails arms while struggling inside the bin');
  assert.equal(sawOpenMenuWithNoPreHighlight, true, 'Menu opened without pre-highlighting Recycle');
  assert.equal(sim.world.contextMenu.lastTriggeredId, 'recycle', 'Cursor navigated to Recycle (not Delete)');
  assert.equal(sim.player.eliminated, true, 'Cursor selected Recycle and eliminated trapped player');
  assert.equal(sim.player.hp, 0);
  assert.equal(sim.world.recycleBin.trappedCharacterId, null);
});

test('Distracting the cursor shifts focus to attacker, and 3 hits on Recycle Bin eject trapped player', () => {
  const world = createDesktopWorld(1420, 780);
  const orange = createStickman('player', 300, world.height - world.taskbarHeight);
  const red = createStickman('red', 420, world.height - world.taskbarHeight);
  const cursor = createCursorEnemy(world.width, world.height);

  // Trap orange inside the Recycle Bin while cursor is navigating menu nearby
  orange.trappedInBin = true;
  world.recycleBin.trappedCharacterId = 'orange';
  cursor.mode = 'binMenuNavigate';
  cursor.x = world.recycleBin.rect.x + world.recycleBin.rect.width + 130;
  cursor.y = world.recycleBin.rect.y + 40;

  // Red moves next to cursor (clear of the Recycle Bin) & attacks to distract it
  const redDx = cursor.x - 24 - red.points.pelvis.x;
  const redDy = cursor.y - red.points.pelvis.y;
  for (const k of Object.keys(red.points) as Array<keyof typeof red.points>) {
    red.points[k].x += redDx;
    red.points[k].prevX = red.points[k].x;
    red.points[k].y += redDy;
    red.points[k].prevY = red.points[k].y;
  }
  red.facing = 1;
  red.attackTimer = 0.2;

  const distractEvents = stepCursorAndCreatures(
    cursor,
    [],
    world,
    red,
    FIXED_PHYSICS_DT,
    false,
    [],
    red,
    undefined,
    [orange, red]
  );

  assert.equal(distractEvents.cursorDistracted, true);
  assert.equal(cursor.mode, 'distractedChase');
  assert.equal(cursor.distractedTargetId, 'red');
  assert.equal(orange.eliminated, false);

  // Now move Red beside Recycle Bin and hit it 3 times to rescue Orange
  const bin = world.recycleBin.rect;
  const rescueDx = bin.x + bin.width + 10 - red.points.pelvis.x;
  const rescueDy = bin.y + bin.height * 0.5 - red.points.pelvis.y;
  for (const k of Object.keys(red.points) as Array<keyof typeof red.points>) {
    red.points[k].x += rescueDx;
    red.points[k].prevX = red.points[k].x;
    red.points[k].y += rescueDy;
    red.points[k].prevY = red.points[k].y;
  }
  red.facing = -1;

  for (let strike = 0; strike < 3; strike++) {
    world.recycleBin.hitCooldown = 0;
    red.attackTimer = 0.2;
    const ev = stepCursorAndCreatures(
      cursor,
      [],
      world,
      red,
      FIXED_PHYSICS_DT,
      false,
      [],
      red,
      undefined,
      [orange, red]
    );
    assert.equal(ev.hitRecycleBin, true, `Strike ${strike + 1} must register on Recycle Bin`);
    if (strike < 2) {
      assert.equal(ev.rescuedPlayer, false);
      assert.equal(orange.trappedInBin, true);
      assert.ok(world.recycleBin.shakeTimer > 0, 'Recycle Bin shakes on each rescue hit');
    } else {
      assert.equal(ev.rescuedPlayer, true, '3rd hit rescues and launches trapped player');
    }
  }

  assert.equal(orange.trappedInBin, false, 'Trapped player ejected from Recycle Bin');
  assert.equal(world.recycleBin.trappedCharacterId, null);
  assert.ok(
    orange.points.pelvis.y - orange.points.pelvis.prevY < 0,
    'Ejected player launches upward/outward smoothly'
  );
});

test('Taskbar tray includes Wi-Fi, Date, Language, and Antivirus Shield (after install) cleanly alongside CPU and Temperature', () => {
  for (const width of [1420, 520]) {
    const world = createDesktopWorld(width, 780);
    const barY = world.height - world.taskbarHeight;
    const m = world.systemMetrics;

    assert.equal(m.wifiConnected, true);
    assert.equal(m.languageCode, 'EN');
    assert.equal(m.antivirusActive, false);
    assert.equal(m.shieldIconRect.width, 0, 'Antivirus shield must stay hidden before installation at width=' + width);

    // After Antivirus is installed/activated, the shield icon appears cleanly in the tray
    m.antivirusActive = true;
    stepDesktopWorld(world, 1 / 60);

    const trayRects = [
      m.cpuIconRect,
      m.tempIconRect,
      m.shieldIconRect,
      m.wifiIconRect,
      m.languageIconRect,
      m.dateIconRect,
    ];

    for (let i = 0; i < trayRects.length; i++) {
      const r = trayRects[i];
      assert.ok(r.width >= 20 && r.height >= 24, `Tray icon ${i} has valid size at width=${width}`);
      assert.ok(r.y >= barY && r.y + r.height <= world.height, `Tray icon ${i} fits vertically in taskbar`);
      if (i > 0) {
        const prev = trayRects[i - 1];
        assert.ok(prev.x + prev.width < r.x, `Tray icons ${i - 1} and ${i} do not overlap at width=${width}`);
      }
    }

    const lastApp = world.apps[world.apps.length - 1].taskbarRect;
    assert.ok(
      lastApp.x + lastApp.width < m.cpuIconRect.x,
      `Taskbar app tiles stay clear of system tray at width=${width}`
    );
  }
});

test('Hitting the Recycle Bin interrupts Cursor into bounded counter-action, supports 3-hit stun, and remembers trapped player', () => {
  const world = createDesktopWorld(1420, 780);
  const orange = createStickman('player', 300, world.height - world.taskbarHeight);
  const red = createStickman('red', 420, world.height - world.taskbarHeight);
  const cursor = createCursorEnemy(world.width, world.height);

  // Trap orange inside Recycle Bin and open bin right-click menu as Cursor navigates to Delete
  orange.trappedInBin = true;
  world.recycleBin.trappedCharacterId = 'orange';
  openContextMenu(world, world.recycleBin.rect.x + 70, world.recycleBin.rect.y + 10, 'recycleBin', 'orange');
  cursor.mode = 'binMenuNavigate';
  cursor.x = world.recycleBin.rect.x + 90;
  cursor.y = world.recycleBin.rect.y + 24;

  // Move Red next to Recycle Bin and strike the Recycle Bin ONCE (cursor is far enough that strike hits only the bin)
  cursor.x = 640;
  cursor.y = 260;
  const bin = world.recycleBin.rect;
  const redDx = bin.x + bin.width + 10 - red.points.pelvis.x;
  const redDy = bin.y + bin.height * 0.5 - red.points.pelvis.y;
  for (const k of Object.keys(red.points) as Array<keyof typeof red.points>) {
    red.points[k].x += redDx;
    red.points[k].prevX = red.points[k].x;
    red.points[k].y += redDy;
    red.points[k].prevY = red.points[k].y;
  }
  red.facing = -1;
  red.attackTimer = 0.2;

  const binHitEvent = stepCursorAndCreatures(
    cursor,
    [],
    world,
    red,
    FIXED_PHYSICS_DT,
    false,
    [],
    red,
    undefined,
    [orange, red]
  );

  assert.equal(binHitEvent.hitRecycleBin, true);
  assert.equal(binHitEvent.cursorDistracted, true, 'Hitting Recycle Bin must interrupt Cursor');
  assert.equal(world.contextMenu.isOpen, false, 'Interrupting Cursor closes bin context menu');
  assert.equal(cursor.mode, 'distractedChase');
  assert.equal(cursor.distractedTargetId, 'red');
  assert.equal(world.recycleBin.trappedCharacterId, 'orange', 'Cursor retains trapped player in bin');

  // Hit Cursor 2 more times (3rd total interruption) to trigger brief 3-hit stun
  for (let i = 0; i < 2; i++) {
    cursor.stunTimer = 0;
    cursor.x = red.points.pelvis.x + 20;
    cursor.y = red.points.pelvis.y;
    red.facing = 1;
    red.attackTimer = 0.2;
    stepCursorAndCreatures(cursor, [], world, red, FIXED_PHYSICS_DT, false, [], red, undefined, [orange, red]);
  }
  assert.ok(cursor.stunTimer >= 0.8, `3rd interruption hit applies brief stun (stunTimer=${cursor.stunTimer})`);

  // Let 3-hit stun finish: cursor returns to binRightClick to delete trapped player
  red.attackTimer = 0;
  for (let t = 0; t < 260; t++) {
    stepCursorAndCreatures(cursor, [], world, red, FIXED_PHYSICS_DT, false, [], red, undefined, [orange, red]);
    if (cursor.mode === 'binRightClick' || cursor.mode === 'binMenuNavigate') break;
  }
  assert.ok(
    cursor.mode === 'binRightClick' || cursor.mode === 'binMenuNavigate',
    `Cursor returns to finish deleting trapped player after 3-hit stun (mode=${cursor.mode})`
  );
});

test('Context menu shows brief pressed state before executing, and thrown swords pass through open bin menu during elimination', () => {
  const sim = createSimulationState(1420, 780);
  const raw = createRawInputSnapshot();
  const controls = cloneDefaultControls();

  // 1. Pressed state timing check on desktop context menu
  openContextMenu(sim.world, 460, 420, 'desktop', null);
  const res = triggerContextMenuOption(
    sim.world,
    'promote',
    [sim.player, sim.redPlayer, sim.partner],
    sim.cursor,
    sim.creatures,
    sim.player,
    {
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
    }
  );
  assert.equal(res, true);
  assert.equal(sim.world.contextMenu.isOpen, true, 'Menu stays open briefly during pressed visual feedback');
  assert.equal(sim.world.contextMenu.pendingOptionId, 'promote');
  assert.equal(sim.player.superPowerTimer, 0, 'Action executes after pressed feedback completes');

  for (let i = 0; i < 4; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', raw, controls, true, false);
  }
  assert.equal(sim.world.contextMenu.pendingOptionId, 'promote', 'Still in pressed state before ~0.14s');

  for (let i = 0; i < 10; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', raw, controls, true, false);
    if (!sim.world.contextMenu.isOpen) break;
  }
  assert.equal(sim.world.contextMenu.isOpen, false, 'Menu closes right after pressed state executes');
  assert.equal(sim.world.contextMenu.lastTriggeredId, 'promote');
  assert.ok(sim.player.superPowerTimer > 5, 'Super power granted after pressed visual delay');

  // 2. Thrown sword passes through open Recycle Bin elimination menu and hits Recycle Bin directly as 1 interruption hit
  sim.player.trappedInBin = true;
  sim.world.recycleBin.trappedCharacterId = 'orange';
  openContextMenu(
    sim.world,
    sim.world.recycleBin.rect.x + sim.world.recycleBin.rect.width + 6,
    sim.world.recycleBin.rect.y + 8,
    'recycleBin',
    'orange'
  );
  sim.cursor.mode = 'binMenuNavigate';
  sim.cursor.x = 700;
  sim.cursor.y = 300;
  const targetItem = sim.world.contextMenu.items[0];
  sim.cursor.droppedSwords.push({
    id: 999,
    x: targetItem.rect.x - 10,
    y: targetItem.rect.y + targetItem.rect.height * 0.5,
    vx: 620,
    vy: 0,
    angle: 0,
    length: 44,
    grounded: false,
    glowPhase: 0,
    thrownByPlayer: true,
    hitCooldown: 0,
  });

  // Aim sword straight across the open menu toward the Recycle Bin on the left or place menu between sword and bin:
  sim.cursor.droppedSwords[0].x = sim.world.recycleBin.rect.x + sim.world.recycleBin.rect.width + 120;
  sim.cursor.droppedSwords[0].vx = -900;
  sim.cursor.droppedSwords[0].y = sim.world.recycleBin.rect.y + sim.world.recycleBin.rect.height * 0.5;

  let hitBin = false;
  let distracted = false;
  for (let i = 0; i < 20; i++) {
    const ev = stepCursorAndCreatures(
      sim.cursor,
      sim.creatures,
      sim.world,
      sim.redPlayer,
      FIXED_PHYSICS_DT,
      false,
      [],
      sim.redPlayer,
      undefined,
      [sim.player, sim.redPlayer, sim.partner]
    );
    if (ev.hitRecycleBin) hitBin = true;
    if (ev.cursorDistracted) distracted = true;
    if (hitBin) break;
  }
  assert.equal(sim.world.contextMenu.lastTriggeredId, 'promote', 'Thrown sword ignored/passed through open bin menu without triggering any menu item');
  assert.equal(hitBin, true, 'Thrown sword hit Recycle Bin directly');
  assert.equal(distracted, true, 'Hitting Recycle Bin with sword interrupted Cursor');
  assert.equal(sim.cursor.mode, 'distractedChase');
});

test('Cursor chases without timeout, wall-slams, locks player in Selection Box, and all 3 break conditions free them', () => {
  const world = createDesktopWorld(1420, 780);
  const orange = createStickman('player', 120, world.height - world.taskbarHeight);
  const red = createStickman('red', 1250, world.height - world.taskbarHeight);
  const cursor = createCursorEnemy(world.width, world.height);

  // Start distractedChase far away & confirm NO timeout expires chase even after 4 seconds
  cursor.mode = 'distractedChase';
  cursor.distractedTargetId = 'red';
  cursor.x = 120;
  cursor.y = 200;

  for (let f = 0; f < 240; f++) {
    // Keep Red running slightly ahead to delay grab > 3.5s
    if (Math.hypot(cursor.x - red.points.pelvis.x, cursor.y - red.points.pelvis.y) < 120) {
      const jumpX = red.points.pelvis.x > 700 ? 180 : 1240;
      const dx = jumpX - red.points.pelvis.x;
      for (const k of Object.keys(red.points) as Array<keyof typeof red.points>) {
        red.points[k].x += dx;
        red.points[k].prevX = red.points[k].x;
      }
    }
    stepCursorAndCreatures(cursor, [], world, red, FIXED_PHYSICS_DT, false, [], red, undefined, [orange, red]);
    assert.notEqual(cursor.mode, 'drawMoveToPaint', 'Cursor never draws enemy during interruption');
  }
  assert.equal(cursor.mode, 'distractedChase', 'Chase does not expire on a timer before grabbing');

  // Now let Cursor catch Red -> wall slam -> Selection Box cage -> returns to stalk/binRightClick
  const initHp = red.hp;
  let sawCarrySlam = false;
  let sawDrawCage = false;
  let sawTrapped = false;
  for (let f = 0; f < 240; f++) {
    const ev = stepCursorAndCreatures(cursor, [], world, red, FIXED_PHYSICS_DT, false, [], red, undefined, [orange, red]);
    const currentMode: string = cursor.mode;
    if (currentMode === 'distractedCarrySlam') sawCarrySlam = true;
    if (currentMode === 'distractedDrawCage') sawDrawCage = true;
    if (ev.selectionBoxTrapped) {
      sawTrapped = true;
      break;
    }
  }
  assert.equal(sawCarrySlam, true, 'Cursor grabbed and carried Red to wall');
  assert.equal(sawDrawCage, true, 'Cursor dragged translucent blue Selection Box around Red');
  assert.equal(sawTrapped, true, 'Selection Box locked around Red');
  assert.ok(red.hp < initHp, 'Wall slam dealt impact damage');
  assert.equal(world.selectionCages.length, 1);

  // Verify caged player cannot escape Selection Box via movement/jump/dash
  const cage = world.selectionCages[0];
  const sim = createSimulationState(1420, 780);
  sim.world.selectionCages.push({ ...cage, targetStickmanId: 'red', rect: { ...cage.rect } });
  const simCage = sim.world.selectionCages[0];
  const shiftX = simCage.rect.x + simCage.rect.width * 0.5 - sim.redPlayer.points.pelvis.x;
  const shiftY = simCage.rect.y + simCage.rect.height - 40 - sim.redPlayer.points.pelvis.y;
  for (const k of Object.keys(sim.redPlayer.points) as Array<keyof typeof sim.redPlayer.points>) {
    sim.redPlayer.points[k].x += shiftX;
    sim.redPlayer.points[k].prevX = sim.redPlayer.points[k].x;
    sim.redPlayer.points[k].y += shiftY;
    sim.redPlayer.points[k].prevY = sim.redPlayer.points[k].y;
  }
  const raw = createRawInputSnapshot();
  const controls = cloneDefaultControls();
  raw.keysHeld.add('ArrowRight');
  raw.keysHeld.add('ArrowUp');
  for (let f = 0; f < 40; f++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
  }
  assert.ok(
    sim.redPlayer.points.pelvis.x >= simCage.rect.x &&
      sim.redPlayer.points.pelvis.x <= simCage.rect.x + simCage.rect.width &&
      sim.redPlayer.points.pelvis.y >= simCage.rect.y &&
      sim.redPlayer.points.pelvis.y <= simCage.rect.y + simCage.rect.height,
    'Trapped player remains strictly confined inside Selection Box bounds'
  );

  // Helper to spawn a fresh Selection Box around Red for each of the 3 break conditions
  const resetFreshCage = () => {
    world.selectionCages = [
      {
        active: true,
        isDragging: false,
        targetStickmanId: 'red',
        rect: { x: 400, y: world.height - world.taskbarHeight - 114, width: 112, height: 114 },
        startX: 400,
        startY: world.height - world.taskbarHeight - 114,
        endX: 512,
        endY: world.height - world.taskbarHeight,
        dragProgress: 1,
        allyMeleeHits: 0,
        swordHits: 0,
        insideMeleeHits: 0,
        hitCooldown: 0,
        hitFlash: 0,
        shakeTimer: 0,
      },
    ];
    for (const k of Object.keys(red.points) as Array<keyof typeof red.points>) {
      red.points[k].x = 456;
      red.points[k].prevX = 456;
      red.points[k].y = world.height - world.taskbarHeight - 44;
      red.points[k].prevY = red.points[k].y;
    }
    for (const k of Object.keys(orange.points) as Array<keyof typeof orange.points>) {
      orange.points[k].x = 382;
      orange.points[k].prevX = 382;
      orange.points[k].y = world.height - world.taskbarHeight - 44;
      orange.points[k].prevY = orange.points[k].y;
    }
    orange.attackTimer = 0;
    red.attackTimer = 0;
    cursor.mode = 'stalk';
    cursor.droppedSwords = [];
  };

  // Condition 1: Outside ally hits box 5 times
  resetFreshCage();
  orange.facing = 1;
  for (let h = 1; h <= 5; h++) {
    world.selectionCages[0].hitCooldown = 0;
    orange.attackTimer = 0.24;
    const ev = stepCursorAndCreatures(cursor, [], world, orange, FIXED_PHYSICS_DT, false, [], orange, undefined, [orange, red]);
    if (h < 5) {
      assert.equal(ev.selectionBoxBroken, false, `Box remains intact on ally hit ${h}/5`);
      assert.equal(world.selectionCages.length, 1);
    } else {
      assert.equal(ev.selectionBoxBroken, true, 'Box shatters on 5th outside ally hit');
      assert.equal(world.selectionCages.length, 0);
    }
  }

  // Condition 2: 3 thrown swords hit the box
  resetFreshCage();
  for (let s = 1; s <= 3; s++) {
    world.selectionCages[0].hitCooldown = 0;
    cursor.droppedSwords = [
      {
        id: 500 + s,
        x: 396,
        y: world.height - world.taskbarHeight - 60,
        vx: 720,
        vy: 0,
        angle: 0,
        length: 44,
        grounded: false,
        glowPhase: 0,
        thrownByPlayer: true,
        hitCooldown: 0,
      },
    ];
    const ev = stepCursorAndCreatures(cursor, [], world, orange, FIXED_PHYSICS_DT, false, [], orange, undefined, [orange, red]);
    if (s < 3) {
      assert.equal(ev.selectionBoxBroken, false, `Box remains intact on thrown sword ${s}/3`);
      assert.equal(world.selectionCages.length, 1);
    } else {
      assert.equal(ev.selectionBoxBroken, true, 'Box shatters on 3rd thrown sword hit');
      assert.equal(world.selectionCages.length, 0);
    }
  }

  // Condition 3: Trapped player inside hits box 7 times
  resetFreshCage();
  red.facing = 1;
  for (let i = 1; i <= 7; i++) {
    world.selectionCages[0].hitCooldown = 0;
    red.attackTimer = 0.24;
    const ev = stepCursorAndCreatures(cursor, [], world, red, FIXED_PHYSICS_DT, false, [], red, undefined, [orange, red]);
    if (i < 7) {
      assert.equal(ev.selectionBoxBroken, false, `Box remains intact on trapped player inside hit ${i}/7`);
      assert.equal(world.selectionCages.length, 1);
    } else {
      assert.equal(ev.selectionBoxBroken, true, 'Box shatters on 7th trapped player melee hit from inside');
      assert.equal(world.selectionCages.length, 0);
    }
  }
});

