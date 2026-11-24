import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampCreatureToViewport,
  clampSwordToViewport,
  createCursorEnemy,
  createSketchCreatureInPaint,
  hitDownloadedFile,
  stepCursorAndCreatures,
} from './cursorAi';
import {
  createDesktopWorld,
  handleBrowserPointClick,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
} from './desktopState';
import { createRawInputSnapshot, IDLE_INPUT } from './inputController';
import {
  createStickman,
  launchStickmanWithVelocity,
  stepStickmanPhysics,
} from './physics';
import { cloneDefaultControls } from './settings';
import {
  createSimulationState,
  resizeSimulationActors,
  stepFixedSimulationTick,
} from './simulationEngine';
import { DesktopWorld, DrawnCreatureState, Stickman, StickPointKey } from './types';

function assertStickmanInsideViewport(st: Stickman, world: DesktopWorld, label: string): void {
  const keys = Object.keys(st.points) as StickPointKey[];
  for (const k of keys) {
    const pt = st.points[k];
    assert.ok(
      pt.x >= 0 && pt.x <= world.width,
      `${label}.${k}.x (${pt.x}) escaped horizontal frame [0, ${world.width}]`
    );
    assert.ok(
      pt.y >= 0 && pt.y <= world.height,
      `${label}.${k}.y (${pt.y}) escaped vertical frame [0, ${world.height}]`
    );
  }
}

function assertCreatureInsideViewport(
  creature: DrawnCreatureState,
  world: DesktopWorld,
  label: string
): void {
  for (let i = 0; i < creature.points.length; i++) {
    const pt = creature.points[i];
    assert.ok(
      pt.x >= 0 && pt.x <= world.width,
      `${label}.pt[${i}].x (${pt.x}) escaped [0, ${world.width}]`
    );
    assert.ok(
      pt.y >= 0 && pt.y <= world.height,
      `${label}.pt[${i}].y (${pt.y}) escaped [0, ${world.height}]`
    );
  }
}

test('Req 1: Browser content page positions tall Ad sidebar on right without overlapping Back to Home and spawns Virus on 2 file hits', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) {
    stepDesktopWorld(world, 1 / 60);
  }

  const shortcut = world.browser.quickLinkRects[0];
  assert.ok(shortcut, 'Home shortcut exists');
  const navRes = handleBrowserPointClick(
    world,
    shortcut.rect.x + shortcut.rect.width * 0.5,
    shortcut.rect.y + shortcut.rect.height * 0.5
  );
  assert.equal(navRes, true);

  const activeTab = world.browser.tabs.find((t) => t.id === world.browser.activeTabId);
  assert.equal(activeTab?.pageKind, 'content');

  const adR = world.browser.adBannerRect;
  const cardR = world.browser.contentCardRect;
  assert.ok(adR.width >= 112 && adR.height >= 120, 'Ad banner is a tall right-hand sidebar');
  assert.equal(
    world.browser.pageActionRects.length,
    0,
    'Back to Home button should be removed from Amazing Store content page'
  );
  assert.ok(
    cardR.x + cardR.width < adR.x,
    'Left column content card does not overlap right-hand Ad sidebar'
  );
  assert.ok(
    adR.x > world.apps.find((a) => a.id === 'browser')!.currentRect.x + 200,
    'Ad sidebar sits on the right column'
  );

  // Trigger Download Now button click -> download finishes -> file spawns below Recycle Bin
  const dlClick = handleBrowserPointClick(
    world,
    adR.x + adR.width * 0.5,
    adR.y + adR.height - 14
  );
  assert.equal(dlClick, true);
  assert.ok(world.browser.adPressTimer > 0, 'Pressed visual feedback timer activates');

  for (let i = 0; i < 160; i++) {
    stepDesktopWorld(world, 1 / 60);
  }
  assert.equal(world.downloadedFile.active, true);
  assert.ok(
    world.downloadedFile.rect.y > world.recycleBin.rect.y + world.recycleBin.rect.height - 4,
    'Downloaded file sits cleanly below Recycle Bin'
  );

  const cursor = createCursorEnemy(1440, 900);
  const events = {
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
    hitRecycleBin: false,
    rescuedPlayer: false,
    promotedPlayer: false,
    cursorDistracted: false,
    selectionBoxTrapped: false,
    selectionBoxBroken: false,
    hitDownloadedFile: false,
    spawnedVirus: false,
    impactX: 0,
    impactY: 0,
  };
  hitDownloadedFile(world, cursor, world.downloadedFile.rect.x + 12, world.downloadedFile.rect.y + 12, events);
  assert.equal(world.virus.active, false, 'First hit does not spawn Virus yet');
  world.downloadedFile.hitCooldown = 0;
  hitDownloadedFile(world, cursor, world.downloadedFile.rect.x + 12, world.downloadedFile.rect.y + 12, events);
  assert.equal(world.virus.active, true, 'Two hits spawn Virus entity');
});

test('Req 3: Dropping from window bottom edge suppresses repeated forced re-grab until player exits window boundary and returns', () => {
  const world = createDesktopWorld(1280, 720);
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 40; i++) {
    stepDesktopWorld(world, 1 / 60);
  }
  const notes = world.apps.find((a) => a.id === 'notepad')!;
  // Position Notepad window so its bottom/inner floor sits right in head/hand reach above the floor
  const floorY = world.height - TASKBAR_HEIGHT;
  notes.currentRect = { x: 420, y: floorY - 300, width: 320, height: 185 };

  const stickman = createStickman('player', notes.currentRect.x + 160, floorY);

  // Short-hop up once so stickman grabs the window bottom edge
  let grabbedOnce = false;
  for (let i = 0; i < 65; i++) {
    stepStickmanPhysics(
      stickman,
      world,
      { ...IDLE_INPUT, jumpHeld: i < 3, jumpPressed: i === 0 },
      1 / 60
    );
    if (stickman.hangState?.active) {
      grabbedOnce = true;
      break;
    }
  }
  assert.equal(grabbedOnce, true, 'Player can grab the window bottom edge on first approach');

  // Press Down once to release from the window bottom edge
  stepStickmanPhysics(
    stickman,
    world,
    { ...IDLE_INPUT, down: true, downPressed: true },
    1 / 60
  );
  assert.equal(stickman.hangState, null, 'Pressing Down releases hang state');

  // Let stickman land and walk back and forth underneath the same window (including after 0.46s dropThroughTimer expires!)
  for (let i = 0; i < 140; i++) {
    const moveRight = i < 45 || (i >= 90 && i < 120);
    const moveLeft = i >= 45 && i < 90;
    // Also trigger a short hop while underneath to verify no forced re-grab occurs
    const smallHop = i >= 70 && i < 73;
    stepStickmanPhysics(
      stickman,
      world,
      {
        ...IDLE_INPUT,
        left: moveLeft,
        right: moveRight,
        jumpHeld: smallHop,
        jumpPressed: i === 70,
      },
      1 / 60
    );
    assert.equal(
      stickman.hangState,
      null,
      `Tick ${i}: Player must NOT be forced to re-grab while walking/remaining under window bottom`
    );
  }

  // Now walk cleanly OUTSIDE the window's horizontal boundary
  for (let i = 0; i < 90; i++) {
    stepStickmanPhysics(stickman, world, { ...IDLE_INPUT, left: true }, 1 / 60);
    if (stickman.points.pelvis.x < notes.currentRect.x - 30) break;
  }
  assert.ok(
    stickman.points.pelvis.x < notes.currentRect.x - 20,
    'Player moved cleanly clear of the window horizontal boundary'
  );

  // Walk back underneath and jump up -> grab trigger is re-enabled!
  for (let i = 0; i < 80; i++) {
    stepStickmanPhysics(stickman, world, { ...IDLE_INPUT, right: true }, 1 / 60);
    if (stickman.points.pelvis.x >= notes.currentRect.x + 110) break;
  }
  for (let i = 0; i < 8; i++) {
    stepStickmanPhysics(stickman, world, IDLE_INPUT, 1 / 60);
  }
  let regrabbedAfterExit = false;
  for (let i = 0; i < 65; i++) {
    stepStickmanPhysics(
      stickman,
      world,
      { ...IDLE_INPUT, jumpHeld: i < 3, jumpPressed: i === 0 },
      1 / 60
    );
    const currentHang = stickman.hangState as Stickman['hangState'];
    if (currentHang?.active) {
      regrabbedAfterExit = true;
      break;
    }
  }
  assert.equal(
    regrabbedAfterExit,
    true,
    'Grab trigger re-enables after fully exiting the window bottom boundary and returning'
  );
});

test('Req 4: Strict 4-edge viewport containment holds across extreme launches, edge slams, creatures, swords, virus, and resize', () => {
  const sim = createSimulationState(800, 500);
  const controls = cloneDefaultControls();
  const raw = createRawInputSnapshot();
  const floorY = sim.world.height - TASKBAR_HEIGHT;

  // Spawn an active Black Swordsman creature with sword, Virus, and a fast thrown sword
  const paint = sim.world.apps.find((a) => a.id === 'paint')!;
  openAppFromStickman(sim.world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(sim.world, 1 / 60);
  const creature = createSketchCreatureInPaint(paint, 'blackSwordsman');
  creature.status = 'active';
  creature.drawnPointMask.fill(true);
  creature.isComplete = true;
  sim.creatures.push(creature);

  sim.world.virus = {
    active: true,
    x: 12,
    y: floorY,
    prevX: 12,
    prevY: floorY,
    vx: -2500,
    vy: -2500,
    facing: -1,
    grounded: false,
    insideWindowId: null,
    hp: 120,
    maxHp: 120,
    phase: 0,
    glitchTimer: 0.3,
    hitFlash: 0,
    spawnAnimTimer: 0,
  };

  sim.cursor.droppedSwords.push({
    id: 999,
    x: 10,
    y: 40,
    vx: -2200,
    vy: -1800,
    angle: 0,
    grounded: false,
    length: 34,
    glowPhase: 0,
    thrownByPlayer: true,
    bypassBarriers: false,
    hitCooldown: 0,
    originWindowId: null,
    insideWindowId: null,
    restingAppId: null,
    restingSurfaceKind: null,
    hasBounced: false,
    bounceCount: 0,
    canAutoCatch: false,
  });

  // Launch players violently toward all 4 viewport borders and run fixed ticks
  launchStickmanWithVelocity(sim.player, -2600, -2400, 1 / 60, false);
  launchStickmanWithVelocity(sim.redPlayer, 2600, -2400, 1 / 60, false);
  launchStickmanWithVelocity(sim.partner, 2200, 1900, 1 / 60, false);

  for (let tick = 0; tick < 120; tick++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', raw, controls, true, [], true);
    assertStickmanInsideViewport(sim.player, sim.world, `tick${tick}.player`);
    assertStickmanInsideViewport(sim.redPlayer, sim.world, `tick${tick}.redPlayer`);
    assertStickmanInsideViewport(sim.partner, sim.world, `tick${tick}.partner`);
    for (let ci = 0; ci < sim.creatures.length; ci++) {
      assertCreatureInsideViewport(sim.creatures[ci], sim.world, `tick${tick}.creature[${ci}]`);
    }
    for (let si = 0; si < sim.cursor.droppedSwords.length; si++) {
      const sw = sim.cursor.droppedSwords[si];
      assert.ok(sw.x >= 0 && sw.x <= sim.world.width, `sword.x=${sw.x} out of frame`);
      assert.ok(sw.y >= 0 && sw.y <= sim.world.height, `sword.y=${sw.y} out of frame`);
    }
    if (sim.world.virus.active) {
      assert.ok(
        sim.world.virus.x >= 0 && sim.world.virus.x <= sim.world.width,
        `virus.x=${sim.world.virus.x} out of frame`
      );
      assert.ok(
        sim.world.virus.y >= 0 && sim.world.virus.y <= sim.world.height,
        `virus.y=${sim.world.virus.y} out of frame`
      );
    }
    assert.ok(
      sim.cursor.x >= 0 && sim.cursor.x <= sim.world.width && sim.cursor.y >= 0 && sim.cursor.y <= sim.world.height,
      'Cursor stayed inside viewport'
    );
  }

  // Test viewport shrink containment
  const oldH = sim.world.height;
  sim.world.width = 420;
  sim.world.height = 320;
  resizeSimulationActors(sim, oldH, 320);
  assertStickmanInsideViewport(sim.player, sim.world, 'resize.player');
  assertStickmanInsideViewport(sim.redPlayer, sim.world, 'resize.redPlayer');
  assertStickmanInsideViewport(sim.partner, sim.world, 'resize.partner');
  for (let ci = 0; ci < sim.creatures.length; ci++) {
    clampCreatureToViewport(sim.creatures[ci], sim.world.width, sim.world.height);
    assertCreatureInsideViewport(sim.creatures[ci], sim.world, `resize.creature[${ci}]`);
  }
  for (const sw of sim.cursor.droppedSwords) {
    clampSwordToViewport(sw, sim.world.width, sim.world.height);
    assert.ok(sw.x >= 0 && sw.x <= sim.world.width && sw.y >= 0 && sw.y <= sim.world.height);
  }
});
