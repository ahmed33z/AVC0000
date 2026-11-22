import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCursorEnemy,
  stepCursorAndCreatures,
} from './cursorAi';
import {
  createDesktopWorld,
  openContextMenu,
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
    ['Delete', 'Recycle', 'Give Super Power / Promote', '<empty>', '<empty>']
  );

  // Moving cursor outside menu keeps hoveredIndex === -1
  assert.equal(updateContextMenuHover(sim.world, 100, 100), -1);

  // Moving cursor directly onto 'Recycle' highlights ONLY index 1
  const recycleItem = cm.items[1];
  const hovered = updateContextMenuHover(
    sim.world,
    recycleItem.rect.x + recycleItem.rect.width * 0.5,
    recycleItem.rect.y + recycleItem.rect.height * 0.5
  );
  assert.equal(hovered, 1);
  assert.equal(sim.world.contextMenu.hoveredIndex, 1);

  // Player grounded near bottom-left of an open context menu, throwing sword through 'Give Super Power / Promote'
  const floorY = sim.world.height - sim.world.taskbarHeight;
  openContextMenu(sim.world, 460, floorY - 125, 'desktop', null);
  const promoteItem = sim.world.contextMenu.items[2];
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
    'Hitting Give Super Power / Promote grants Super Power to the player'
  );
});

test('Recycle Bin capture -> right-click -> hover Delete flow eliminates trapped player', () => {
  const sim = createSimulationState(1420, 780);
  const raw = createRawInputSnapshot();
  const controls = cloneDefaultControls();

  // Recycle bin is in top corner
  assert.ok(sim.world.recycleBin.rect.x < 120 && sim.world.recycleBin.rect.y < 140);

  // Trigger AI cursor bin capture sequence on orange player
  sim.cursor.mode = 'binGrabApproach';
  sim.cursor.targetStickmanId = 'player';
  sim.cursor.x = sim.player.points.lFoot.x;
  sim.cursor.y = sim.player.points.lFoot.y;
  sim.cursor.modeTimer = 0;

  let sawOpenMenuWithNoPreHighlight = false;
  for (let i = 0; i < 360; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'red', raw, controls, true, false);
    if (sim.world.contextMenu.isOpen && sim.world.contextMenu.hoveredIndex === -1) {
      sawOpenMenuWithNoPreHighlight = true;
    }
    if (sim.player.eliminated) break;
  }

  assert.equal(sawOpenMenuWithNoPreHighlight, true, 'Menu opened without pre-highlighting Delete');
  assert.equal(sim.player.eliminated, true, 'Cursor selected Delete and eliminated trapped player');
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
