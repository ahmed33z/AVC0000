import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDesktopWorld,
  executeInteractTarget,
  getActiveBrowserTab,
  handleBrowserPointClick,
  openAppFromStickman,
  resolveMaximizedWindowRect,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  toggleMaximizeAppFromStickman,
  tryStartStickmanInteract,
} from './desktopState';
import {
  awakenDrawnCreature,
  createCursorEnemy,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
  stepCursorAndCreatures,
} from './cursorAi';
import { createStickman, stepStickmanPhysics } from './physics';
import { getOpenWindowSurfaces } from './windowLayers';
import { DrawnCreatureState, InputState } from './types';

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

function createAwakeDrawnSwordsman(
  paintApp: ReturnType<typeof createDesktopWorld>['apps'][number],
  targetPlayer: ReturnType<typeof createStickman>,
  x?: number,
  y?: number
): DrawnCreatureState {
  const c = createSketchCreatureInPaint(paintApp, 'blackSwordsman');
  for (let s = 0; s < c.steps.length; s++) finalizeCreatureStep(c, s);
  c.completedSteps = c.steps.length;
  awakenDrawnCreature(c, targetPlayer);
  if (x !== undefined && y !== undefined) {
    const dx = x - c.points[0].x;
    const dy = y - c.points[0].y;
    for (const pt of c.points) {
      pt.x += dx;
      pt.y += dy;
      pt.prevX = pt.x;
      pt.prevY = pt.y;
    }
  }
  return c;
}

test('Cursor transforms into reaching Grab Hand (0 < grabReachProgress < 1) during grab approaches and closes to 1 on capture', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 640, floorY);
  const cursor = createCursorEnemy(world.width, world.height);

  // Far away -> pointer
  cursor.mode = 'grabApproach';
  cursor.x = 200;
  cursor.y = 200;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'pointer');
  assert.equal(cursor.grabReachProgress, 0);

  // Within reach band (< 175px) -> open/reaching grab hand
  cursor.x = player.points.lFoot.x - 110;
  cursor.y = player.points.lFoot.y - 20;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'grab');
  assert.ok(
    (cursor.grabReachProgress ?? 0) > 0 && (cursor.grabReachProgress ?? 1) < 0.9,
    `Expected partial reach progress while approaching, got ${cursor.grabReachProgress}`
  );

  // Also test binGrabApproach & distractedChase
  cursor.mode = 'binGrabApproach';
  cursor.x = player.points.pelvis.x - 95;
  cursor.y = player.points.pelvis.y - 10;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'grab');
  assert.ok((cursor.grabReachProgress ?? 0) > 0 && (cursor.grabReachProgress ?? 1) < 0.95);

  cursor.mode = 'distractedChase';
  cursor.distractedTargetId = 'player';
  cursor.x = player.points.pelvis.x - 120;
  cursor.y = player.points.pelvis.y - 10;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'grab');
  assert.ok((cursor.grabReachProgress ?? 0) > 0 && (cursor.grabReachProgress ?? 1) < 0.95);

  // Actively carrying -> closed fist (grabReachProgress === 1)
  cursor.mode = 'grabCarry';
  cursor.grabHoldTime = 0.05;
  player.cursorGrabbed = true;
  stepCursorAndCreatures(cursor, [], world, player, 1 / 60, false, [], player);
  assert.equal(cursor.visual, 'grab');
  assert.equal(cursor.grabReachProgress, 1);
});

test('Drawn entity awakened inside Paint lands directly on Paint inner floor first before descending', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  // Raise Paint higher so its inner floor has clear clearance above desktop floor
  paint.dragOffsetY -= 120;
  for (let i = 0; i < 4; i++) stepDesktopWorld(world, 1 / 60);

  const floorY = world.height - TASKBAR_HEIGHT;
  // Place player far to the left on desktop floor so creature wants to chase out after landing
  const player = createStickman('player', 120, floorY);
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'drawing';

  const creature = createAwakeDrawnSwordsman(paint, player);
  const creatures: DrawnCreatureState[] = [creature];

  let landedOnPaintInner = false;
  for (let i = 0; i < 90; i++) {
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player);
    if (
      creature.grounded &&
      creature.standingSurface?.appId === 'paint' &&
      creature.standingSurface?.kind === 'inner'
    ) {
      landedOnPaintInner = true;
      assert.equal(
        creature.insideWindowId,
        'paint',
        'Drawn creature landing on Paint inner floor must have insideWindowId = paint'
      );
      break;
    }
  }

  assert.equal(
    landedOnPaintInner,
    true,
    'Drawn entity awakened inside Paint must land on Paint inner floor instead of falling outside first'
  );
});

test('Drawn entity supports full window traversal: dropping through inner floor, exiting horizontally, and entering another open window', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const browser = world.apps.find((a) => a.id === 'browser')!;
  paint.pushOffsetX = 320 - paint.currentRect.x;
  paint.dragOffsetY = 220 - paint.currentRect.y;
  browser.pushOffsetX = 820 - browser.currentRect.x;
  browser.dragOffsetY = (world.height - TASKBAR_HEIGHT - browser.currentRect.height - 135) - browser.currentRect.y;
  for (let i = 0; i < 5; i++) stepDesktopWorld(world, 1 / 60);

  const floorY = world.height - TASKBAR_HEIGHT;

  // Scenario A: Player stands directly underneath Paint on the desktop floor -> creature drops straight down through Paint inner floor
  const playerUnder = createStickman('player', paint.currentRect.x + paint.currentRect.width * 0.5, floorY);
  const cursorA = createCursorEnemy(world.width, world.height);
  cursorA.mode = 'drawing';
  const dropCreature = createAwakeDrawnSwordsman(paint, playerUnder);
  const listA: DrawnCreatureState[] = [dropCreature];

  let triggeredDropThrough = false;
  let reachedDesktopFloor = false;
  for (let i = 0; i < 200; i++) {
    stepCursorAndCreatures(cursorA, listA, world, playerUnder, 1 / 60, false, [], playerUnder);
    if ((dropCreature.dropThroughTimer ?? 0) > 0 && dropCreature.dropThroughAppId === 'paint') {
      triggeredDropThrough = true;
    }
    if (triggeredDropThrough && dropCreature.grounded && dropCreature.standingSurface === null) {
      reachedDesktopFloor = true;
      assert.equal(dropCreature.insideWindowId, null);
      break;
    }
  }
  assert.equal(triggeredDropThrough, true, 'Creature must drop through Paint inner floor when pursuing player below');
  assert.equal(reachedDesktopFloor, true, 'Creature dropping through Paint inner floor must land cleanly on desktop floor');

  // Scenario B: Creature starts on desktop outside Browser while player stands inside Browser's inner floor -> creature jumps/enters Browser and lands on Browser inner floor
  const browserInnerY = browser.currentRect.y + browser.currentRect.height - 3;
  const playerInsideBrowser = createStickman(
    'player',
    browser.currentRect.x + browser.currentRect.width * 0.5,
    browserInnerY
  );
  playerInsideBrowser.standingSurface = { appId: 'browser', kind: 'inner', surfaceY: browserInnerY };
  playerInsideBrowser.insideWindowId = 'browser';

  const cursorB = createCursorEnemy(world.width, world.height);
  cursorB.mode = 'drawing';
  const enterCreature = createAwakeDrawnSwordsman(
    paint,
    playerInsideBrowser,
    browser.currentRect.x - 45,
    floorY - 35.5
  );
  enterCreature.insideWindowId = null;
  enterCreature.standingSurface = null;
  enterCreature.grounded = true;
  const listB: DrawnCreatureState[] = [enterCreature];

  let enteredBrowserInner = false;
  for (let i = 0; i < 220; i++) {
    stepCursorAndCreatures(cursorB, listB, world, playerInsideBrowser, 1 / 60, false, [], playerInsideBrowser);
    const landedSurf = listB[0].standingSurface;
    if (
      enterCreature.grounded &&
      landedSurf?.appId === 'browser' &&
      landedSurf?.kind === 'inner'
    ) {
      enteredBrowserInner = true;
      assert.equal(enterCreature.insideWindowId, 'browser');
      break;
    }
  }
  assert.equal(enteredBrowserInner, true, 'Drawn creature must be able to enter an open window and stand on its inner floor');
});

test('Thrown sword breaks/disappears immediately on Selection Box impact and counts as 1 hit toward 3-sword break threshold', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const orange = createStickman('player', 300, floorY);
  const red = createStickman('red', 550, floorY);
  const cursor = createCursorEnemy(world.width, world.height);
  cursor.mode = 'stalk';

  world.selectionCages = [
    {
      active: true,
      isDragging: false,
      targetStickmanId: 'red',
      rect: { x: 500, y: floorY - 114, width: 112, height: 114 },
      startX: 500,
      startY: floorY - 114,
      endX: 612,
      endY: floorY,
      dragProgress: 1,
      allyMeleeHits: 0,
      swordHits: 0,
      insideMeleeHits: 0,
      hitCooldown: 0,
      hitFlash: 0,
      shakeTimer: 0,
    },
  ];

  // Hit 1: normal Grab/Throw sword impacts box -> must vanish immediately and register exactly 1 hit over 60 frames
  cursor.droppedSwords = [
    {
      id: 7001,
      x: 496,
      y: floorY - 60,
      vx: 720,
      vy: 0,
      angle: 0,
      length: 34,
      grounded: false,
      glowPhase: 0,
      thrownByPlayer: true,
      bypassBarriers: false,
      hitCooldown: 0,
    },
  ];

  const ev1 = stepCursorAndCreatures(cursor, [], world, orange, 1 / 60, false, [], orange, undefined, [orange, red]);
  assert.equal(ev1.selectionBoxBroken, false);
  assert.equal(cursor.droppedSwords.length, 0, 'Thrown sword must be consumed/removed immediately on Selection Box impact');
  assert.equal(world.selectionCages[0].swordHits, 1, 'First thrown sword must count as exactly 1 hit');

  for (let i = 0; i < 60; i++) {
    stepCursorAndCreatures(cursor, [], world, orange, 1 / 60, false, [], orange, undefined, [orange, red]);
  }
  assert.equal(cursor.droppedSwords.length, 0);
  assert.equal(world.selectionCages[0].swordHits, 1, 'Consumed sword must never linger or register extra hits');

  // Hit 2: Attack-thrown sword (bypassBarriers: true) impacts box -> also consumed immediately and registers hit 2/3
  cursor.droppedSwords = [
    {
      id: 7002,
      x: 618,
      y: floorY - 60,
      vx: -720,
      vy: 0,
      angle: Math.PI,
      length: 34,
      grounded: false,
      glowPhase: 0,
      thrownByPlayer: true,
      bypassBarriers: true,
      hitCooldown: 0,
    },
  ];
  const ev2 = stepCursorAndCreatures(cursor, [], world, orange, 1 / 60, false, [], orange, undefined, [orange, red]);
  assert.equal(ev2.selectionBoxBroken, false);
  assert.equal(cursor.droppedSwords.length, 0, 'Attack-thrown sword must also break/disappear on Selection Box impact');
  assert.equal(world.selectionCages[0].swordHits, 2);

  // Hit 3: 3rd thrown sword shatters the Selection Box and is also consumed
  cursor.droppedSwords = [
    {
      id: 7003,
      x: 496,
      y: floorY - 60,
      vx: 720,
      vy: 0,
      angle: 0,
      length: 34,
      grounded: false,
      glowPhase: 0,
      thrownByPlayer: true,
      bypassBarriers: false,
      hitCooldown: 0,
    },
  ];
  const ev3 = stepCursorAndCreatures(cursor, [], world, orange, 1 / 60, false, [], orange, undefined, [orange, red]);
  assert.equal(ev3.selectionBoxBroken, true, '3rd thrown sword hit must shatter the Selection Box');
  assert.equal(world.selectionCages.length, 0);
  assert.equal(cursor.droppedSwords.length, 0, '3rd thrown sword must also be consumed on shatter');
});

test('Windows have larger default sizes and functional Maximize/Restore updates traversal bounds dynamically', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const browser = world.apps.find((a) => a.id === 'browser')!;
  const normalRect = { ...browser.currentRect };
  assert.ok(normalRect.width >= 490 && normalRect.height >= 290, 'Default Browser window should be noticeably larger');

  // Verify titlebar button ordering: Minimize | Maximize | Close
  assert.ok(browser.minimizeButtonRect.x + browser.minimizeButtonRect.width <= browser.maximizeButtonRect.x);
  assert.ok(browser.maximizeButtonRect.x + browser.maximizeButtonRect.width <= browser.closeButtonRect.x);

  // Stickman interacts with Maximize button to expand window
  const maxBtn = browser.maximizeButtonRect;
  const actor = createStickman('player', maxBtn.x + maxBtn.width * 0.5, browser.currentRect.y);
  const startedReach = tryStartStickmanInteract(world, actor);
  assert.equal(startedReach, true);
  assert.equal(actor.interactReach?.targetKind, 'maximize');
  const maxFeedback = executeInteractTarget(world, actor.interactReach!);
  assert.equal(maxFeedback.maximizedAppId, 'browser');
  assert.equal(browser.isMaximized, true);

  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const expectedMax = resolveMaximizedWindowRect(1440, 900);
  assert.ok(Math.abs(browser.currentRect.width - expectedMax.width) < 1);
  assert.ok(Math.abs(browser.currentRect.height - expectedMax.height) < 1);
  assert.ok(browser.currentRect.width > normalRect.width + 400);
  assert.ok(browser.currentRect.height > normalRect.height + 200);

  // Verify dynamic top & inner traversal surfaces reflect the expanded bounds and allow standing inside & on top
  const maxSurfaces = getOpenWindowSurfaces(world);
  const maxTop = maxSurfaces.find((s) => s.appId === 'browser' && s.kind === 'top')!;
  const maxInner = maxSurfaces.find((s) => s.appId === 'browser' && s.kind === 'inner')!;
  assert.ok(maxTop && maxInner);
  assert.equal(Math.round(maxTop.rect.width), Math.round(expectedMax.width));

  const walker = createStickman('player', expectedMax.x + expectedMax.width * 0.85, maxInner.surfaceY);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(walker, world, emptyInput(), 1 / 60);
  assert.equal(walker.grounded, true);
  assert.equal(walker.standingSurface?.appId, 'browser');
  assert.equal(walker.standingSurface?.kind, 'inner');
  assert.equal(walker.insideWindowId, 'browser');

  // Restore window back to normal bounds cleanly
  const restoreRes = toggleMaximizeAppFromStickman(world, 'browser');
  assert.equal(restoreRes, 'restored');
  assert.equal(browser.isMaximized, false);
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.ok(Math.abs(browser.currentRect.width - normalRect.width) < 1);
  assert.ok(Math.abs(browser.currentRect.height - normalRect.height) < 1);
  assert.ok(Math.abs(browser.currentRect.x - normalRect.x) < 1);
  assert.ok(Math.abs(browser.currentRect.y - normalRect.y) < 1);
});

test('Authentic Browser window supports interactive tabs, Back/Forward history, Refresh, and online/offline states', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const bState = world.browser;
  assert.equal(bState.tabs.length, 2);
  assert.equal(getActiveBrowserTab(world).pageKind, 'stage');
  assert.ok(getActiveBrowserTab(world).url.startsWith('https://'));

  // 1. Click (+) New Tab button
  const nb = bState.newTabButtonRect;
  assert.equal(handleBrowserPointClick(world, nb.x + nb.width * 0.5, nb.y + nb.height * 0.5), true);
  assert.equal(bState.tabs.length, 3);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  // 2. Click a quick-link card ('lab') in New Tab viewport -> navigates & pushes history
  const labLink = bState.quickLinkRects.find((q) => q.pageKind === 'lab')!;
  assert.ok(labLink);
  assert.equal(
    handleBrowserPointClick(world, labLink.rect.x + labLink.rect.width * 0.5, labLink.rect.y + labLink.rect.height * 0.5),
    true
  );
  assert.equal(getActiveBrowserTab(world).pageKind, 'lab');
  assert.equal(getActiveBrowserTab(world).history.length, 2);

  // 3. Back & Forward buttons
  const backBtn = bState.backButtonRect;
  const fwdBtn = bState.forwardButtonRect;
  assert.equal(handleBrowserPointClick(world, backBtn.x + backBtn.width * 0.5, backBtn.y + backBtn.height * 0.5), true);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');
  assert.equal(handleBrowserPointClick(world, fwdBtn.x + fwdBtn.width * 0.5, fwdBtn.y + fwdBtn.height * 0.5), true);
  assert.equal(getActiveBrowserTab(world).pageKind, 'lab');

  // 4. Refresh button starts refresh indicator
  bState.refreshTimer = 0;
  const refBtn = bState.refreshButtonRect;
  assert.equal(handleBrowserPointClick(world, refBtn.x + refBtn.width * 0.5, refBtn.y + refBtn.height * 0.5), true);
  assert.ok(bState.refreshTimer > 0);

  // 5. Switch to Tab 2 (Docs) and close Tab 3
  const tab2Rect = bState.tabRects[1];
  assert.equal(handleBrowserPointClick(world, tab2Rect.rect.x + 12, tab2Rect.rect.y + 8), true);
  assert.equal(getActiveBrowserTab(world).pageKind, 'docs');
  const tab3Close = bState.tabRects[2].closeRect;
  assert.equal(handleBrowserPointClick(world, tab3Close.x + tab3Close.width * 0.5, tab3Close.y + tab3Close.height * 0.5), true);
  assert.equal(bState.tabs.length, 2);

  // 6. Disconnected Wi-Fi shows offline state; clicking Retry reconnects
  world.systemMetrics.wifiConnected = false;
  stepDesktopWorld(world, 1 / 60);
  const retryBtn = bState.quickLinkRects[0].rect;
  assert.equal(handleBrowserPointClick(world, retryBtn.x + retryBtn.width * 0.5, retryBtn.y + retryBtn.height * 0.5), true);
  assert.equal(world.systemMetrics.wifiConnected, true);
});


