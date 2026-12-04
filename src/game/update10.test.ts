import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bringWindowToFront,
  browserRefresh,
  createDesktopWorld,
  executeInteractTarget,
  getActiveBrowserTab,
  handleBrowserPointClick,
  openAppFromStickman,
  resolveMaximizedWindowRect,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  toggleMaximizeAppFromStickman,
  triggerStickmanInteractions,
  tryStartStickmanInteract,
} from './desktopState';
import {
  awakenDrawnCreature,
  createCursorEnemy,
  createSketchCreatureInPaint,
  finalizeCreatureStep,
  stepCursorAndCreatures,
} from './cursorAi';
import {
  createStickman,
  SCREEN_MARGIN,
  stepStickmanPhysics,
} from './physics';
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
  assert.equal(bState.tabs.length, 1);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');
  assert.ok(getActiveBrowserTab(world).url.startsWith('https://'));

  // 1. Click (+) New Tab button
  const nb = bState.newTabButtonRect;
  assert.equal(handleBrowserPointClick(world, nb.x + nb.width * 0.5, nb.y + nb.height * 0.5), true);
  assert.equal(bState.tabs.length, 2);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  // 2. Click go button with empty query -> no autofill; set query to Freedom & click go -> navigates & pushes history
  const goBtn = bState.searchSubmitRect;
  assert.equal(
    handleBrowserPointClick(world, goBtn.x + goBtn.width * 0.5, goBtn.y + goBtn.height * 0.5),
    true
  );
  assert.equal(bState.searchQuery, '');
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  bState.searchQuery = 'Freedom';
  assert.equal(
    handleBrowserPointClick(world, goBtn.x + goBtn.width * 0.5, goBtn.y + goBtn.height * 0.5),
    true
  );
  assert.equal(getActiveBrowserTab(world).pageKind, 'search');
  assert.equal(getActiveBrowserTab(world).history.length, 2);

  // 3. Back & Forward buttons
  const backBtn = bState.backButtonRect;
  const fwdBtn = bState.forwardButtonRect;
  assert.equal(handleBrowserPointClick(world, backBtn.x + backBtn.width * 0.5, backBtn.y + backBtn.height * 0.5), true);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');
  assert.equal(handleBrowserPointClick(world, fwdBtn.x + fwdBtn.width * 0.5, fwdBtn.y + fwdBtn.height * 0.5), true);
  assert.equal(getActiveBrowserTab(world).pageKind, 'search');

  // 4. Refresh button starts refresh indicator
  bState.refreshTimer = 0;
  const refBtn = bState.refreshButtonRect;
  assert.equal(handleBrowserPointClick(world, refBtn.x + refBtn.width * 0.5, refBtn.y + refBtn.height * 0.5), true);
  assert.ok(bState.refreshTimer > 0);

  // 5. Switch to Tab 1 and close Tab 2
  const tab1Rect = bState.tabRects[0];
  assert.equal(handleBrowserPointClick(world, tab1Rect.rect.x + 12, tab1Rect.rect.y + 8), true);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');
  const tab2Close = bState.tabRects[1].closeRect;
  assert.equal(handleBrowserPointClick(world, tab2Close.x + tab2Close.width * 0.5, tab2Close.y + tab2Close.height * 0.5), true);
  assert.equal(bState.tabs.length, 1);

  // 6. Disconnected Wi-Fi keeps existing tab visible until Refresh triggers offline Dinosaur page; Retry reconnects & restores on refresh
  world.systemMetrics.wifiConnected = false;
  stepDesktopWorld(world, 1 / 60);
  assert.equal(getActiveBrowserTab(world).isOffline, false);
  browserRefresh(world);
  stepDesktopWorld(world, 1 / 60);
  assert.equal(getActiveBrowserTab(world).isOffline, true);
  const retryBtn = bState.quickLinkRects[0].rect;
  assert.equal(handleBrowserPointClick(world, retryBtn.x + retryBtn.width * 0.5, retryBtn.y + retryBtn.height * 0.5), true);
  assert.equal(world.systemMetrics.wifiConnected, true);
  assert.equal(getActiveBrowserTab(world).isOffline, false);
});

test('Maximized and enlarged Browser windows allow full side entry/exit and top->inner->floor drop-through', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  toggleMaximizeAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const browser = world.apps.find((a) => a.id === 'browser')!;
  const maxRect = browser.currentRect;
  const maxInnerY = maxRect.y + maxRect.height - 3;

  // 1. Player outside left edge on desktop floor jumps RIGHT into maximized window -> enters freely & lands on inner floor
  const jumperIn = createStickman('player', maxRect.x - 36, floorY);
  let enteredMax = false;
  for (let i = 0; i < 65; i++) {
    const inp =
      i === 2
        ? { ...emptyInput(), right: true, jumpPressed: true, jumpHeld: true }
        : { ...emptyInput(), right: true, jumpHeld: i >= 2 && i < 18 };
    stepStickmanPhysics(jumperIn, world, inp, 1 / 60);
    if (
      jumperIn.grounded &&
      jumperIn.standingSurface?.appId === 'browser' &&
      jumperIn.standingSurface?.kind === 'inner'
    ) {
      enteredMax = true;
      break;
    }
  }
  assert.equal(enteredMax, true, 'Player jumping from desktop floor must enter maximized window side onto inner floor');
  assert.equal(jumperIn.insideWindowId, 'browser');

  // 2. Player inside maximized window walks OUT past the right side -> exits freely and lands on desktop floor
  const exiter = createStickman('player', maxRect.x + maxRect.width - 32, maxInnerY);
  for (let i = 0; i < 5; i++) stepStickmanPhysics(exiter, world, emptyInput(), 1 / 60);
  assert.equal(exiter.standingSurface?.appId, 'browser');
  let exitedWindowSide = false;
  let landedDesktopFloor = false;
  for (let i = 0; i < 70; i++) {
    const pastSide = exiter.points.pelvis.x > maxRect.x + maxRect.width + 8;
    if (pastSide) exitedWindowSide = true;
    stepStickmanPhysics(exiter, world, pastSide ? emptyInput() : { ...emptyInput(), right: true }, 1 / 60);
    if (exitedWindowSide && exiter.grounded && exiter.standingSurface === null) {
      landedDesktopFloor = true;
      break;
    }
  }
  assert.equal(exitedWindowSide, true, 'Player must walk/exit freely past the side of maximized window');
  assert.equal(landedDesktopFloor, true, 'Player exiting maximized window must land on desktop floor');
  assert.equal(exiter.insideWindowId, null);

  // 2b. Restore Browser to normal enlarged size and verify jumping IN from left side onto inner floor & walking OUT right side
  toggleMaximizeAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const normRect = browser.currentRect;
  const normInnerY = normRect.y + normRect.height - 3;
  const sideJumper = createStickman('player', normRect.x - 36, normInnerY + 62);
  sideJumper.grounded = false;
  sideJumper.coyoteTimer = 0.12;
  let enteredNormal = false;
  for (let i = 0; i < 60; i++) {
    const inp =
      i === 0
        ? { ...emptyInput(), right: true, jumpPressed: true, jumpHeld: true }
        : { ...emptyInput(), right: true, jumpHeld: i < 14 };
    stepStickmanPhysics(sideJumper, world, inp, 1 / 60);
    if (
      sideJumper.grounded &&
      sideJumper.standingSurface?.appId === 'browser' &&
      (sideJumper.standingSurface?.kind === 'inner' ||
        sideJumper.standingSurface?.kind === 'shortcutTop' ||
        sideJumper.standingSurface?.kind === 'shortcutBottom')
    ) {
      enteredNormal = true;
      break;
    }
  }
  assert.equal(enteredNormal, true, 'Player jumping into enlarged Browser side must enter onto inner/shortcut surface');

  let exitedNormal = false;
  for (let i = 0; i < 120; i++) {
    stepStickmanPhysics(sideJumper, world, { ...emptyInput(), right: true }, 1 / 60);
    if (sideJumper.points.pelvis.x > normRect.x + normRect.width + 20 && sideJumper.standingSurface === null) {
      exitedNormal = true;
      break;
    }
  }
  assert.equal(exitedNormal, true, 'Player walking out right side of enlarged Browser must exit freely');
  toggleMaximizeAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  // 3. Player on top of maximized window drops cleanly: top -> hang -> inner -> hang -> desktop floor
  const dropper = createStickman('player', maxRect.x + maxRect.width * 0.14, maxRect.y);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(dropper, world, emptyInput(), 1 / 60);
  assert.equal(dropper.standingSurface?.kind, 'top');

  stepStickmanPhysics(dropper, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(dropper, world, emptyInput(), 1 / 60);
  assert.equal(dropper.hangState?.kind, 'top');

  stepStickmanPhysics(dropper, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 85; i++) stepStickmanPhysics(dropper, world, emptyInput(), 1 / 60);
  assert.equal(dropper.grounded, true);
  assert.equal(dropper.standingSurface?.kind, 'inner');

  stepStickmanPhysics(dropper, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(dropper, world, emptyInput(), 1 / 60);
  assert.equal(dropper.hangState?.kind, 'inner');

  stepStickmanPhysics(dropper, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 45; i++) stepStickmanPhysics(dropper, world, emptyInput(), 1 / 60);
  assert.equal(dropper.grounded, true);
  assert.equal(dropper.standingSurface, null);
  assert.equal(dropper.insideWindowId, null);
});

test('Overlapping windows enforce top-most Z-order only physics and button interaction', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  openAppFromStickman(world, 'paint');
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  // Maximize Browser on top of Paint so Paint is occluded behind Browser
  toggleMaximizeAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const browser = world.apps.find((a) => a.id === 'browser')!;
  const paintTopCx = paint.currentRect.x + paint.currentRect.width * 0.5;
  const browserInnerY = browser.currentRect.y + browser.currentRect.height - 3;

  // 1. Falling inside Browser right above Paint's occluded top surface must pass through Paint and land on a Browser surface (not Paint!)
  const player = createStickman('player', paintTopCx, paint.currentRect.y - 36);
  player.grounded = false;
  for (let i = 0; i < 80; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface?.appId, 'browser', 'Occluded Paint surface behind Browser must NOT catch player');
  assert.ok(
    player.standingSurface?.kind === 'inner' ||
      player.standingSurface?.kind === 'shortcutTop' ||
      player.standingSurface?.kind === 'shortcutBottom',
    `Expected Browser internal surface, got ${player.standingSurface?.kind}`
  );
  assert.ok(player.standingSurface!.surfaceY <= browserInnerY + 1);

  // 2. Trying to interact with Paint's occluded Close (X) button behind Browser must NOT close Paint
  const cb = paint.closeButtonRect;
  const buttonTester = createStickman('player', cb.x + cb.width * 0.5, cb.y + 38);
  const occludedFeedback = triggerStickmanInteractions(world, buttonTester, true, false);
  assert.equal(occludedFeedback.closedAppId, null, 'Occluded background Close button must NOT trigger');
  assert.equal(paint.status, 'open');

  // 3. Bringing Paint to the front reverses Z-order: now Paint's Close (X) and surfaces are top-most and active!
  bringWindowToFront(world, 'paint');
  const frontFeedback = triggerStickmanInteractions(world, buttonTester, true, false);
  assert.equal(frontFeedback.closedAppId, 'paint', 'Frontmost Paint Close button must work once brought to front');

  // Reopen Paint in front over Browser and verify player lands on Paint top now!
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  const p2 = createStickman('player', paintTopCx, paint.currentRect.y - 24);
  p2.grounded = false;
  for (let i = 0; i < 45; i++) stepStickmanPhysics(p2, world, emptyInput(), 1 / 60);
  assert.equal(p2.grounded, true);
  assert.equal(p2.standingSurface?.appId, 'paint', 'Paint brought to front must exert top surface physics');
  assert.ok(p2.points.pelvis.y < floorY);
});

test('AI cursor never auto-opens Browser, while player taskbar interaction opens Browser', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const browser = world.apps.find((a) => a.id === 'browser')!;
  assert.equal(browser.status, 'minimized');

  // Keep other apps open so Browser is the ONLY closed/minimized app available
  openAppFromStickman(world, 'notepad');
  openAppFromStickman(world, 'paint');
  openAppFromStickman(world, 'terminal');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const player = createStickman('player', 900, floorY);
  const cursor = createCursorEnemy(world.width, world.height);
  const creatures: DrawnCreatureState[] = [];

  // Run many stalk decision cycles where only Browser is minimized/closed
  for (let step = 0; step < 300; step++) {
    cursor.mode = 'stalk';
    cursor.decisionCooldown = 0;
    cursor.grabCooldown = 5;
    cursor.drawCooldown = 5;
    cursor.windowCooldown = 5;
    cursor.startTrapCooldown = 5;
    cursor.binCooldown = 5;
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60, false, [], player, undefined, [player]);
    assert.notEqual(cursor.mode, 'openWindow', 'AI cursor must never enter openWindow mode for Browser');
    assert.equal(browser.status, 'minimized', 'Browser must remain unopened by AI cursor');
  }

  // Player pressing/activating the Browser icon on the taskbar opens Browser cleanly
  const tb = browser.taskbarRect;
  const activator = createStickman('player', tb.x + tb.width * 0.5, floorY);
  const fb = triggerStickmanInteractions(world, activator, true, false);
  assert.equal(fb.openedAppId, 'browser');
  assert.equal(browser.status, 'opening');
});

test('Maximized window leaves noticeable outer margin, allows outer-gap edge climbing, and keeps top ceiling intact without fall/reclimb loops', () => {
  // 1. Maximized window dimensions at 1440x900 and 1280x760 leave noticeable outer side & top margins
  const max1440 = resolveMaximizedWindowRect(1440, 900);
  const max1280 = resolveMaximizedWindowRect(1280, 760);
  assert.ok(max1440.x >= 72 && 1440 - (max1440.x + max1440.width) >= 72, '1440x900 maximized window should have >=72px side margin');
  assert.ok(max1440.y >= 68, '1440x900 maximized window should have >=68px top clearance');
  assert.ok(max1280.x >= 68 && 1280 - (max1280.x + max1280.width) >= 68, '1280x760 maximized window should have >=68px side margin');
  assert.ok(max1280.y >= 60, '1280x760 maximized window should have >=60px top clearance');

  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  toggleMaximizeAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const browser = world.apps.find((a) => a.id === 'browser')!;
  const maxRect = browser.currentRect;

  // 2. Jumping from left outer screen edge across outer gap catches maximized window outer edge & climbs onto top
  const climber = createStickman('player', SCREEN_MARGIN + 15, maxRect.y + 220);
  climber.grounded = false;
  let clungLeftScreen = false;
  for (let i = 0; i < 18; i++) {
    stepStickmanPhysics(climber, world, { ...emptyInput(), left: true }, 1 / 60);
    if (climber.wallClingSide === -1) {
      clungLeftScreen = true;
      break;
    }
  }
  assert.equal(clungLeftScreen, true, 'Player near left screen edge must cling to screen edge');

  // Chimney wall-jump between left screen edge (-1) and maximized window left outer edge (+1) to reach top & mantle
  let caughtMaximizedEdge = false;
  let startedLedgeClimb = false;
  let landedOnTop = false;
  let holdDir: 'left' | 'right' = 'right';
  let triggerWallJump = true;
  for (let i = 0; i < 180; i++) {
    const inp = {
      ...emptyInput(),
      left: holdDir === 'left',
      right: holdDir === 'right',
      jumpPressed: triggerWallJump,
      jumpHeld: triggerWallJump,
    };
    triggerWallJump = false;
    stepStickmanPhysics(climber, world, inp, 1 / 60);

    if (climber.wallClingSide === 1) {
      caughtMaximizedEdge = true;
      if (climber.wallNearLedge) {
        holdDir = 'right';
        triggerWallJump = true;
      } else {
        holdDir = 'left';
        triggerWallJump = true;
      }
    } else if (climber.wallClingSide === -1) {
      holdDir = 'right';
      triggerWallJump = true;
    }

    if (climber.ledgeClimbTimer > 0) {
      startedLedgeClimb = true;
      holdDir = 'right';
    }
    if (
      climber.grounded &&
      climber.standingSurface?.appId === 'browser' &&
      climber.standingSurface?.kind === 'top' &&
      climber.ledgeClimbTimer <= 0
    ) {
      landedOnTop = true;
      break;
    }
  }
  assert.equal(caughtMaximizedEdge, true, 'Jumping from outer screen edge across gap must cling to maximized window edge');
  assert.equal(startedLedgeClimb, true, 'Clinging near top of maximized window must initiate ledgeClimb');
  assert.equal(landedOnTop, true, 'Climb onto maximized window top must land grounded on top surface');

  // 3. Top ceiling boundary remains intact and walking across maximized window top stays grounded without climb-fall-reclimb loop
  let minHeadTop = Infinity;
  for (let i = 0; i < 90; i++) {
    stepStickmanPhysics(climber, world, { ...emptyInput(), right: true }, 1 / 60);
    assert.equal(climber.grounded, true, 'Player walking across maximized window top must stay grounded (no loop/fall)');
    assert.equal(climber.standingSurface?.kind, 'top');
    assert.equal(climber.ledgeClimbTimer, 0);
    const headTop = climber.points.head.y - climber.points.head.radius;
    minHeadTop = Math.min(minHeadTop, headTop);
  }
  assert.ok(
    minHeadTop >= SCREEN_MARGIN - 0.6,
    `Top screen ceiling must remain intact (minHeadTop=${minHeadTop.toFixed(2)}, SCREEN_MARGIN=${SCREEN_MARGIN})`
  );

  // 4. Right outer gap -> right edge of maximized window also climbs cleanly
  const rightClimber = createStickman('player', world.width - SCREEN_MARGIN - 15, maxRect.y + 150);
  rightClimber.grounded = false;
  for (let i = 0; i < 18; i++) {
    stepStickmanPhysics(rightClimber, world, { ...emptyInput(), right: true }, 1 / 60);
    if (rightClimber.wallClingSide === 1) break;
  }
  assert.equal(rightClimber.wallClingSide, 1);
  stepStickmanPhysics(
    rightClimber,
    world,
    { ...emptyInput(), left: true, jumpPressed: true, jumpHeld: true },
    1 / 60
  );
  let landedFromRight = false;
  for (let i = 0; i < 120; i++) {
    stepStickmanPhysics(rightClimber, world, { ...emptyInput(), left: true }, 1 / 60);
    if (
      rightClimber.grounded &&
      rightClimber.standingSurface?.appId === 'browser' &&
      rightClimber.standingSurface?.kind === 'top' &&
      rightClimber.ledgeClimbTimer <= 0
    ) {
      landedFromRight = true;
      break;
    }
  }
  assert.equal(landedFromRight, true, 'Jumping from right outer gap onto maximized window right edge must climb onto top');

  // 5. Stepping off maximized window onto desktop floor keeps upright posture
  const walker = createStickman('player', maxRect.x + maxRect.width - 20, maxRect.y);
  for (let i = 0; i < 12; i++) stepStickmanPhysics(walker, world, emptyInput(), 1 / 60);
  for (let i = 0; i < 110; i++) {
    stepStickmanPhysics(walker, world, { ...emptyInput(), right: true }, 1 / 60);
    if (walker.grounded && walker.standingSurface === null && floorY - walker.points.pelvis.y > 35) break;
  }
  assert.equal(walker.standingSurface, null);
  assert.ok(
    floorY - walker.points.pelvis.y >= 36,
    `Stepping down to desktop floor must restore upright stance (pelvisHeight=${(floorY - walker.points.pelvis.y).toFixed(1)})`
  );

  // 6. Drawn enemy stands cleanly on maximized window top surface without falling through
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  const cursor = createCursorEnemy(world.width, world.height);
  const playerRef = createStickman('player', maxRect.x + maxRect.width * 0.75, maxRect.y);
  for (let i = 0; i < 12; i++) stepStickmanPhysics(playerRef, world, emptyInput(), 1 / 60);
  const creature = createAwakeDrawnSwordsman(
    paintApp,
    playerRef,
    maxRect.x + maxRect.width * 0.4,
    maxRect.y - 22
  );
  for (let i = 0; i < 60; i++) {
    stepCursorAndCreatures(cursor, [creature], world, playerRef, 1 / 60, false, [], playerRef, undefined, [playerRef]);
  }
  assert.equal(creature.grounded, true);
  assert.equal(creature.standingSurface?.appId, 'browser');
  assert.equal(creature.standingSurface?.kind, 'top');

  // 7. Hang pull-up from under maximized window top bar lands cleanly on top without fall/reclimb loops
  const hanger = createStickman('player', maxRect.x + maxRect.width * 0.5, maxRect.y);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(hanger, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(hanger, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  for (let i = 0; i < 34; i++) stepStickmanPhysics(hanger, world, emptyInput(), 1 / 60);
  assert.equal(hanger.hangState?.kind, 'top');
  stepStickmanPhysics(hanger, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  assert.ok(hanger.hangPullUpTimer > 0, 'Jump from hang should initiate pull-up');
  for (let i = 0; i < 55; i++) {
    stepStickmanPhysics(hanger, world, emptyInput(), 1 / 60);
  }
  assert.equal(hanger.grounded, true);
  assert.equal(hanger.standingSurface?.kind, 'top');
  assert.ok(
    hanger.points.head.y - hanger.points.head.radius >= SCREEN_MARGIN - 0.6,
    'After hang pull-up onto maximized window, top screen ceiling remains intact'
  );
});

test('Player between game ceiling and window top surface never slides outward or falls off', () => {
  for (const wy of [36, 50, 62]) {
    const world = createDesktopWorld(1440, 900);
    openAppFromStickman(world, 'browser');
    for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
    const browser = world.apps.find((a) => a.id === 'browser')!;
    browser.currentRect = { x: 81, y: wy, width: 1278, height: 679 };
    browser.prevRect = { ...browser.currentRect };

    // 1. Standing idle stays put with zero outward slide
    const idlePlayer = createStickman('player', 600, wy);
    for (let i = 0; i < 120; i++) {
      stepStickmanPhysics(idlePlayer, world, emptyInput(), 1 / 60);
      assert.ok(
        Math.abs(idlePlayer.points.pelvis.x - 600) < 2,
        `Idle player at wy=${wy} must not slide outward (x=${idlePlayer.points.pelvis.x.toFixed(1)})`
      );
      assert.equal(idlePlayer.grounded, true, `Idle player at wy=${wy} must stay grounded`);
    }

    // 2. Walking and stopping stays in place without sliding off the window
    const walkPlayer = createStickman('player', 260, wy);
    for (let i = 0; i < 15; i++) {
      stepStickmanPhysics(walkPlayer, world, { ...emptyInput(), left: true }, 1 / 60);
    }
    const stopX = walkPlayer.points.pelvis.x;
    assert.ok(stopX < 260, `Walking left at wy=${wy} must move left (stopX=${stopX.toFixed(1)})`);
    for (let i = 0; i < 90; i++) {
      stepStickmanPhysics(walkPlayer, world, emptyInput(), 1 / 60);
      assert.ok(
        Math.abs(walkPlayer.points.pelvis.x - stopX) < 3,
        `Stopped player at wy=${wy} must not slide outward (drift=${(walkPlayer.points.pelvis.x - stopX).toFixed(1)})`
      );
      assert.equal(walkPlayer.grounded, true);
    }

    // 3. Jumping in place does not eject sideways or drop through the window top surface
    const jumpPlayer = createStickman('player', 600, wy);
    for (let i = 0; i < 5; i++) stepStickmanPhysics(jumpPlayer, world, emptyInput(), 1 / 60);
    stepStickmanPhysics(jumpPlayer, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
    for (let i = 0; i < 60; i++) {
      stepStickmanPhysics(jumpPlayer, world, emptyInput(), 1 / 60);
      assert.ok(jumpPlayer.points.pelvis.y <= wy + 5, `Jump at wy=${wy} must not fall through window`);
      assert.ok(Math.abs(jumpPlayer.points.pelvis.x - 600) < 5, `Jump at wy=${wy} must not slide sideways`);
    }

    // 4. Climbing from outer gap onto window top lands cleanly on top without sliding back off
    const climber = createStickman('player', browser.currentRect.x - 16, wy + 30);
    climber.grounded = false;
    for (let i = 0; i < 6; i++) stepStickmanPhysics(climber, world, { ...emptyInput(), right: true }, 1 / 60);
    stepStickmanPhysics(climber, world, { ...emptyInput(), right: true, jumpPressed: true, jumpHeld: true }, 1 / 60);
    for (let i = 0; i < 120; i++) {
      stepStickmanPhysics(climber, world, { ...emptyInput(), right: i < 20 }, 1 / 60);
    }
    assert.equal(climber.grounded, true, `Climber at wy=${wy} must stay grounded on top`);
    assert.equal(climber.standingSurface?.kind, 'top');
    assert.ok(
      climber.points.pelvis.x >= browser.currentRect.x + 8,
      `Climber at wy=${wy} must not slide outward off edge (px=${climber.points.pelvis.x.toFixed(1)})`
    );
  }
});
