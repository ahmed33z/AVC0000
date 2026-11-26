import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addBrowserTab,
  createDesktopWorld,
  findBestInteractTarget,
  getActiveBrowserTab,
  getHighlightedInteractTarget,
  handleBrowserPointClick,
  openAppFromStickman,
  stepDesktopWorld,
  submitBrowserSearch,
  triggerStickmanInteractions,
} from './desktopState';
import { createStickman, stepStickmanPhysics } from './physics';
import { getBrowserShortcutSurfaces } from './windowLayers';
import {
  createDefaultGameSettings,
  DEFAULT_MECHANICS_SETTINGS,
  loadGameSettings,
  MECHANIC_DEFINITIONS,
} from './settings';
import { createSimulationState, stepFixedSimulationTick } from './simulationEngine';
import { createRawInputSnapshot } from './inputController';
import { InputState } from './types';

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

function positionStickmanNearPoint(
  stickman: ReturnType<typeof createStickman>,
  targetX: number,
  targetY: number
): void {
  const dx = targetX - stickman.points.pelvis.x;
  const dy = targetY - stickman.points.pelvis.y;
  for (const key of Object.keys(stickman.points) as Array<keyof typeof stickman.points>) {
    stickman.points[key].x += dx;
    stickman.points[key].y += dy;
    stickman.points[key].prevX = stickman.points[key].x;
    stickman.points[key].prevY = stickman.points[key].y;
  }
}

test('Clean Home browser page starts with single New Tab, centered search bar, <New shortcut > items below, and search navigation', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const bState = world.browser;
  const browserApp = world.apps.find((a) => a.id === 'browser')!;

  // Starts cleanly with 1 New Tab (old Animator Stage / StickOS Docs tabs cleared)
  assert.equal(bState.tabs.length, 1);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');
  assert.equal(getActiveBrowserTab(world).title, 'New Tab');

  // Centered search bar + Go button + <New shortcut > cards positioned below search bar
  assert.ok(bState.searchBarRect.width > 120);
  assert.ok(bState.searchSubmitRect.width > 30);
  const searchGroupCenterX = (bState.searchBarRect.x + bState.searchSubmitRect.x + bState.searchSubmitRect.width) * 0.5;
  const browserCenterX = browserApp.currentRect.x + browserApp.currentRect.width * 0.5;
  assert.ok(Math.abs(searchGroupCenterX - browserCenterX) < 3, 'Search bar group must be centered horizontally');

  assert.equal(bState.quickLinkRects.length, 3);
  for (let i = 0; i < bState.quickLinkRects.length; i++) {
    const ql = bState.quickLinkRects[i];
    assert.equal(ql.label, i === 0 ? 'Amazing Store' : '<New shortcut >');
    assert.equal(ql.pageKind, i === 0 ? 'content' : 'newtab');
    assert.equal(ql.slotIndex, i);
    assert.ok(
      ql.rect.y > bState.searchBarRect.y + bState.searchBarRect.height,
      'Each shortcut item must sit below the search bar'
    );
  }

  // Click centered search bar -> focuses without auto-typing any preset text
  assert.equal(
    handleBrowserPointClick(
      world,
      bState.searchBarRect.x + bState.searchBarRect.width * 0.5,
      bState.searchBarRect.y + bState.searchBarRect.height * 0.5
    ),
    true
  );
  assert.equal(bState.searchFocused, true);
  assert.equal(bState.searchQuery, '', 'Clicking search bar must not auto-type text');

  // Clicking go while empty stays on newtab without auto-typing
  assert.equal(
    handleBrowserPointClick(
      world,
      bState.searchSubmitRect.x + bState.searchSubmitRect.width * 0.5,
      bState.searchSubmitRect.y + bState.searchSubmitRect.height * 0.5
    ),
    true
  );
  assert.equal(bState.searchQuery, '');
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  // Placing/entering a query (e.g., Freedom) and clicking go navigates cleanly to Search Results page
  bState.searchQuery = 'Freedom';
  assert.equal(
    handleBrowserPointClick(
      world,
      bState.searchSubmitRect.x + bState.searchSubmitRect.width * 0.5,
      bState.searchSubmitRect.y + bState.searchSubmitRect.height * 0.5
    ),
    true
  );
  assert.equal(getActiveBrowserTab(world).pageKind, 'search');
  assert.ok(getActiveBrowserTab(world).url.startsWith('https://search.stickos.local/'));

  // Back to Home page action button returns to New Tab
  const homeAction = bState.pageActionRects.find((a) => a.id === 'openHome');
  assert.ok(homeAction);
  assert.equal(
    handleBrowserPointClick(
      world,
      homeAction.rect.x + homeAction.rect.width * 0.5,
      homeAction.rect.y + homeAction.rect.height * 0.5
    ),
    true
  );
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  // Direct search submission updates URL and Home button navigates back
  const resolved = submitBrowserSearch(world, 'physics');
  assert.equal(resolved, 'search');
  assert.ok(getActiveBrowserTab(world).url.includes('q=physics'));
  assert.equal(
    handleBrowserPointClick(
      world,
      bState.homeButtonRect.x + bState.homeButtonRect.width * 0.5,
      bState.homeButtonRect.y + bState.homeButtonRect.height * 0.5
    ),
    true
  );
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  // Stickman still stands safely inside browser inner floor after navigating
  const walker = createStickman(
    'player',
    browserApp.currentRect.x + browserApp.currentRect.width * 0.5,
    browserApp.currentRect.y + browserApp.currentRect.height - 3
  );
  for (let i = 0; i < 8; i++) stepStickmanPhysics(walker, world, emptyInput(), 1 / 60);
  assert.equal(walker.grounded, true);
  assert.equal(walker.insideWindowId, 'browser');
});

test('Interact activation strictly matches the exact single visually highlighted element across neighbors', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);

  const browser = world.apps.find((a) => a.id === 'browser')!;
  const minBtn = browser.minimizeButtonRect;
  const maxBtn = browser.maximizeButtonRect;
  const closeBtn = browser.closeButtonRect;

  // 1. Standing between Minimize and Maximize (slightly closer to Maximize)
  const midMinMax = createStickman('player', 0, 0);
  const maxBiasX = minBtn.x + minBtn.width + (maxBtn.x - (minBtn.x + minBtn.width)) * 0.5 + 4;
  positionStickmanNearPoint(midMinMax, maxBiasX, maxBtn.y + maxBtn.height * 0.5);

  const hl1 = getHighlightedInteractTarget(world, midMinMax);
  const reach1 = findBestInteractTarget(world, midMinMax);
  assert.ok(hl1 && reach1);
  assert.equal(hl1.kind, 'maximize');
  assert.equal(reach1.targetKind, hl1.kind);
  assert.equal(reach1.appId, hl1.appId);

  const fb1 = triggerStickmanInteractions(world, midMinMax, true, false);
  assert.equal(fb1.maximizedAppId, 'browser');
  assert.equal(fb1.minimizedAppId, null);
  assert.equal(fb1.closedAppId, null);

  // Restore back for next neighbor test (use updated maximizeButtonRect after maximizing!)
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, 1 / 60);
  const maxBtnWhileMax = browser.maximizeButtonRect;
  positionStickmanNearPoint(
    midMinMax,
    maxBtnWhileMax.x + maxBtnWhileMax.width * 0.5,
    maxBtnWhileMax.y + maxBtnWhileMax.height * 0.5
  );
  const fbRestore = triggerStickmanInteractions(world, midMinMax, true, false);
  assert.equal(fbRestore.restoredAppId, 'browser');
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, 1 / 60);

  // 2. Standing slightly closer to Minimize between Minimize and Maximize
  const curMinBtn = browser.minimizeButtonRect;
  const minBiasX = curMinBtn.x + curMinBtn.width - 3;
  positionStickmanNearPoint(midMinMax, minBiasX, curMinBtn.y + curMinBtn.height * 0.5);
  const hl2 = getHighlightedInteractTarget(world, midMinMax);
  assert.ok(hl2);
  assert.equal(hl2.kind, 'minimize');
  const fb2 = triggerStickmanInteractions(world, midMinMax, true, false);
  assert.equal(fb2.minimizedAppId, 'browser');
  assert.equal(fb2.maximizedAppId, null);

  // Reopen browser, add a second tab, return to tab 1, then switch to Tab 2 by highlighted target
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  addBrowserTab(world, 'newtab');
  const tab1 = world.browser.tabRects[0];
  handleBrowserPointClick(world, tab1.rect.x + 12, tab1.rect.y + 8);
  assert.equal(world.browser.activeTabId, 1);

  const tab2 = world.browser.tabRects[1];
  const tabActor = createStickman('player', 0, 0);
  positionStickmanNearPoint(tabActor, tab2.rect.x + 28, tab2.rect.y + tab2.rect.height * 0.5);
  const hlTab = getHighlightedInteractTarget(world, tabActor);
  const reachTab = findBestInteractTarget(world, tabActor);
  assert.ok(hlTab && reachTab);
  assert.equal(hlTab.kind, 'browserTab');
  assert.equal(hlTab.browserTabId, 2);
  assert.equal(reachTab.targetKind, 'browserTab');
  assert.equal(reachTab.browserTabId, 2);

  const fbTab = triggerStickmanInteractions(world, tabActor, true, false);
  assert.equal(fbTab.browserInteracted, true);
  assert.equal(world.browser.activeTabId, 2);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  // 3. Standing between Close and Maximize (closer to Close)
  const curCloseBtn = browser.closeButtonRect;
  const closeBiasX = curCloseBtn.x + 4;
  positionStickmanNearPoint(tabActor, closeBiasX, curCloseBtn.y + curCloseBtn.height * 0.5);
  const hlClose = getHighlightedInteractTarget(world, tabActor);
  assert.ok(hlClose);
  assert.equal(hlClose.kind, 'close');
  const fbClose = triggerStickmanInteractions(world, tabActor, true, false);
  assert.equal(fbClose.closedAppId, 'browser');
  assert.equal(fbClose.maximizedAppId, null);
});

test('Taskbar highlight strictly activates the single highlighted app tile', () => {
  const world = createDesktopWorld(1440, 900);
  const tile0 = world.apps[0].taskbarRect;
  const tile1 = world.apps[1].taskbarRect;
  const floorY = world.height - world.taskbarHeight;

  const actor = createStickman('player', tile1.x + 12, floorY);
  const hl = getHighlightedInteractTarget(world, actor);
  const reach = findBestInteractTarget(world, actor);
  assert.ok(hl && reach);
  assert.equal(hl.kind, 'taskbarApp');
  assert.equal(hl.appId, world.apps[1].id);
  assert.notEqual(hl.appId, world.apps[0].id);
  assert.equal(reach.appId, hl.appId);
  assert.ok(tile0.x < tile1.x);

  const fb = triggerStickmanInteractions(world, actor, true, false);
  assert.equal(fb.openedAppId, world.apps[1].id);
});

test('Cursor AI test toggle defaults to enabled, pauses cursor completely when false, and resumes when true', () => {
  assert.equal(DEFAULT_MECHANICS_SETTINGS.cursorEnabled, true);
  assert.ok(MECHANIC_DEFINITIONS.some((m) => m.key === 'cursorEnabled'));
  const defaults = createDefaultGameSettings();
  assert.equal(defaults.mechanics.cursorEnabled, true);
  assert.equal(loadGameSettings().mechanics.cursorEnabled, true);

  const sim = createSimulationState(1280, 720);
  const rawInput = createRawInputSnapshot();
  const controls = defaults.controls;
  const sounds: Array<never> = [];

  // Simulate active cursor grab state before pausing
  sim.player.cursorGrabbed = true;
  sim.cursor.mode = 'grabCarry';
  sim.cursor.visual = 'grab';
  sim.cursor.vx = 250;
  sim.cursor.vy = -120;
  const pausedX = sim.cursor.x;
  const pausedY = sim.cursor.y;

  // Step 60 ticks with cursorEnabled = false
  for (let i = 0; i < 60; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawInput, controls, true, sounds, false);
  }

  assert.equal(sim.cursor.x, pausedX);
  assert.equal(sim.cursor.y, pausedY);
  assert.equal(sim.cursor.vx, 0);
  assert.equal(sim.cursor.vy, 0);
  assert.equal(sim.cursor.mode, 'stalk');
  assert.equal(sim.cursor.visual, 'pointer');
  assert.equal(sim.cursor.trail.length, 0);
  assert.equal(sim.player.cursorGrabbed, false);

  // Re-enable cursor and step 45 ticks -> cursor resumes moving/stalking
  for (let i = 0; i < 45; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawInput, controls, true, sounds, true);
  }
  const movedDist = Math.hypot(sim.cursor.x - pausedX, sim.cursor.y - pausedY);
  assert.ok(movedDist > 5, `Expected cursor to resume moving, movedDist=${movedDist}`);
  assert.ok(sim.cursor.trail.length > 0);
});

test('Player can stand on both top and bottom surfaces of <New shortcut > items, jump up through them, and drop cleanly', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 80; i++) stepDesktopWorld(world, 1 / 60);

  const browser = world.apps.find((a) => a.id === 'browser')!;
  const card = world.browser.quickLinkRects[1].rect;
  const surfaces = getBrowserShortcutSurfaces(world);
  assert.equal(surfaces.length, 6, '3 shortcuts should produce 6 surfaces (3 top + 3 bottom)');

  const topSurf = surfaces.find((s) => s.surfaceKey === 'shortcut:1:top');
  const bottomSurf = surfaces.find((s) => s.surfaceKey === 'shortcut:1:bottom');
  assert.ok(topSurf && bottomSurf);
  assert.equal(topSurf.surfaceY, card.y);
  assert.equal(bottomSurf.surfaceY, card.y + card.height);

  // 1. Standing on TOP surface of shortcut item
  const cx = card.x + card.width * 0.5;
  const player = createStickman('player', cx, card.y);
  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface?.kind, 'shortcutTop');
  assert.equal(player.standingSurface?.surfaceKey, 'shortcut:1:top');
  assert.equal(player.insideWindowId, 'browser');

  // 2. Pressing Down on shortcutTop drops cleanly onto shortcutBottom (no hangState!)
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  assert.equal(player.hangState, null);
  let landedBottom = false;
  for (let i = 0; i < 40; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    const curSurf: typeof player.standingSurface = player.standingSurface;
    if (
      player.grounded &&
      curSurf?.kind === 'shortcutBottom' &&
      curSurf?.surfaceKey === 'shortcut:1:bottom'
    ) {
      landedBottom = true;
      break;
    }
  }
  assert.equal(landedBottom, true, 'Pressing Down on shortcutTop must drop cleanly onto shortcutBottom');
  assert.equal(player.insideWindowId, 'browser');

  // Strict single-slot highlight matches shortcut #1 when positioned on shortcutBottom
  const hlShortcut = getHighlightedInteractTarget(world, player);
  assert.ok(hlShortcut);
  assert.equal(hlShortcut.kind, 'browserQuickLink');
  assert.equal(hlShortcut.browserShortcutIndex, 1);

  // Stay solidly grounded on shortcutBottom without falling
  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface?.kind, 'shortcutBottom');

  // 3. Pressing Down on shortcutBottom drops cleanly onto Browser inner floor
  stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  assert.equal(player.hangState, null);
  let landedInner = false;
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    if (player.grounded && player.standingSurface?.kind === 'inner') {
      landedInner = true;
      break;
    }
  }
  assert.equal(landedInner, true, 'Pressing Down on shortcutBottom must drop cleanly onto Browser inner floor');

  // 4. Walking horizontally underneath the shortcut item on inner floor never snaps upward onto shortcutBottom
  const innerWalker = createStickman('player', browser.currentRect.x + 28, browser.currentRect.y + browser.currentRect.height - 3);
  for (let i = 0; i < 5; i++) stepStickmanPhysics(innerWalker, world, emptyInput(), 1 / 60);
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(innerWalker, world, { ...emptyInput(), right: true }, 1 / 60);
    assert.equal(innerWalker.standingSurface?.kind, 'inner', 'Walking under shortcut must stay on inner floor');
  }

  // 5. Jumping UP from inner floor passes freely through shortcutBottom without head-bonking & lands on shortcutTop
  const jumper = createStickman('player', cx, browser.currentRect.y + browser.currentRect.height - 3);
  for (let i = 0; i < 5; i++) stepStickmanPhysics(jumper, world, emptyInput(), 1 / 60);
  stepStickmanPhysics(jumper, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  let roseAboveCard = false;
  let landedOnCardFromJump = false;
  for (let i = 0; i < 70; i++) {
    stepStickmanPhysics(jumper, world, { ...emptyInput(), jumpHeld: i < 14 }, 1 / 60);
    if (jumper.points.lFoot.y < card.y) roseAboveCard = true;
    if (
      jumper.grounded &&
      (jumper.standingSurface?.kind === 'shortcutTop' || jumper.standingSurface?.kind === 'shortcutBottom')
    ) {
      landedOnCardFromJump = true;
      break;
    }
  }
  assert.equal(roseAboveCard, true, 'Jumping from below must rise freely through shortcutBottom without bonking');
  assert.equal(landedOnCardFromJump, true, 'Jumping from inner floor must land cleanly on shortcut surface');
});

test('Content page Ad Banner downloads desktop file below Recycle Bin and spawns Virus on 2 consecutive hits', () => {
  const sim = createSimulationState(1440, 900);
  const rawInput = createRawInputSnapshot();
  const controls = createDefaultGameSettings().controls;
  const sounds: Array<never> = [];

  openAppFromStickman(sim.world, 'browser');
  for (let i = 0; i < 40; i++) stepDesktopWorld(sim.world, 1 / 60);

  // Navigate to Creator News Content page via shortcut slot 0
  const slot0 = sim.world.browser.quickLinkRects[0];
  assert.equal(slot0.pageKind, 'content');
  assert.equal(
    handleBrowserPointClick(
      sim.world,
      slot0.rect.x + slot0.rect.width * 0.5,
      slot0.rect.y + slot0.rect.height * 0.5
    ),
    true
  );
  assert.equal(getActiveBrowserTab(sim.world).pageKind, 'content');
  assert.ok(sim.world.browser.adBannerRect.width > 100);

  // Stand near Ad Banner inside Browser -> visual highlight & Interact trigger 'browserAd'
  const adR = sim.world.browser.adBannerRect;
  positionStickmanNearPoint(sim.player, adR.x + adR.width * 0.5, adR.y + adR.height * 0.5);
  const hlAd = getHighlightedInteractTarget(sim.world, sim.player);
  assert.ok(hlAd);
  assert.equal(hlAd.kind, 'browserAd');

  const fbAd = triggerStickmanInteractions(sim.world, sim.player, true, false);
  assert.equal(fbAd.browserInteracted, true);
  assert.ok(sim.world.browser.adPressTimer > 0, 'Ad press feedback timer should activate cleanly');
  assert.equal(sim.world.browser.adDownloadActive, true);
  assert.equal(sim.world.downloadedFile.active, false);

  // Step until download finishes -> downloadedFile spawns directly below Recycle Bin
  for (let i = 0; i < 165; i++) {
    stepDesktopWorld(sim.world, 1 / 60);
  }
  assert.equal(sim.world.browser.adDownloadActive, false);
  assert.equal(sim.world.browser.adDownloadComplete, true);
  assert.equal(sim.world.downloadedFile.active, true);

  const binR = sim.world.recycleBin.rect;
  const fileR = sim.world.downloadedFile.rect;
  assert.ok(fileR.y >= binR.y + binR.height + 16, 'Downloaded file must sit cleanly below Recycle Bin');
  assert.ok(Math.abs(fileR.x - binR.x) < 12, 'Downloaded file must align cleanly under Recycle Bin');

  // Position player facing left beside downloadedFile and strike twice consecutively
  positionStickmanNearPoint(sim.player, fileR.x + fileR.width + 10, fileR.y + fileR.height * 0.6);
  sim.player.facing = -1;
  sim.player.insideWindowId = null;

  // Hit 1: cracks file without spawning Virus yet
  rawInput.keysJustPressed.add(controls.attack[0]);
  stepFixedSimulationTick(sim, 'playing', 'orange', rawInput, controls, true, sounds, false);
  assert.equal(sim.world.downloadedFile.hits, 1);
  assert.equal(sim.world.downloadedFile.active, true);
  assert.equal(sim.world.virus.active, false);

  // Wait past attack/file cooldown
  for (let i = 0; i < 20; i++) {
    stepFixedSimulationTick(sim, 'playing', 'orange', rawInput, controls, true, sounds, false);
  }

  // Hit 2: breaks open file icon and spawns Virus entity
  positionStickmanNearPoint(sim.player, fileR.x + fileR.width + 10, fileR.y + fileR.height * 0.6);
  sim.player.facing = -1;
  rawInput.keysJustPressed.add(controls.attack[0]);
  stepFixedSimulationTick(sim, 'playing', 'orange', rawInput, controls, true, sounds, false);

  assert.equal(sim.world.downloadedFile.active, false);
  assert.equal(sim.world.virus.active, true);

  // Virus settles cleanly onto surface under gravity
  for (let i = 0; i < 120; i++) {
    stepDesktopWorld(sim.world, 1 / 60);
    if (sim.world.virus.grounded) break;
  }
  assert.equal(sim.world.virus.grounded, true);
});


