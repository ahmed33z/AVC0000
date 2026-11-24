import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampBrushToViewport,
  getBrowserLoadProgress,
} from './browserContent';
import {
  beginBrowserScrollbarPress,
  closeAppFromStickman,
  createDesktopWorld,
  endBrowserScrollbarPress,
  getActiveBrowserTab,
  getHighlightedInteractTarget,
  handleBrowserPointClick,
  moveBrowserScrollbarDrag,
  openAppFromStickman,
  scrollBrowserBy,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
} from './desktopState';
import { createRawInputSnapshot } from './inputController';
import { createStickman, stepStickmanPhysics } from './physics';
import { DEFAULT_CONTROL_BINDINGS } from './settings';
import {
  createSimulationState,
  FIXED_PHYSICS_DT,
  stepSimulationFrame,
} from './simulationEngine';
import { InputState } from './types';
import { getBrowserShortcutSurfaces } from './windowLayers';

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

function positionStickmanOnY(
  st: ReturnType<typeof createStickman>,
  x: number,
  footY: number
): void {
  const curFootX = (st.points.lFoot.x + st.points.rFoot.x) * 0.5;
  const curFootY = Math.max(st.points.lFoot.y, st.points.rFoot.y);
  const dx = x - curFootX;
  const dy = footY - curFootY;
  for (const key of Object.keys(st.points) as Array<keyof typeof st.points>) {
    st.points[key].x += dx;
    st.points[key].y += dy;
    st.points[key].prevX = st.points[key].x;
    st.points[key].prevY = st.points[key].y;
  }
}

test('Amazing Store URL, top-right 3 icon order (Extensions -> Download -> Profile), clickable popovers, and longer animated download state', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const b = world.browser;
  assert.equal(b.quickLinkRects[0].label, 'Amazing Store');
  assert.equal(b.quickLinkRects[0].pageKind, 'content');

  // Top 3 icons laid out left-to-right: Extensions Puzzle -> Download Arrow -> Profile Avatar
  assert.ok(b.extensionsIconRect.width > 16);
  assert.ok(b.downloadIconRect.width > 16);
  assert.ok(b.profileIconRect.width > 16);
  assert.ok(b.extensionsIconRect.x >= b.addressBarRect.x + b.addressBarRect.width);
  assert.ok(b.extensionsIconRect.x < b.downloadIconRect.x);
  assert.ok(b.downloadIconRect.x < b.profileIconRect.x);

  // Clicking each icon toggles its popover cleanly
  assert.equal(
    handleBrowserPointClick(
      world,
      b.extensionsIconRect.x + b.extensionsIconRect.width * 0.5,
      b.extensionsIconRect.y + b.extensionsIconRect.height * 0.5
    ),
    true
  );
  assert.equal(b.activeToolbarPopup, 'extensions');
  assert.equal(
    handleBrowserPointClick(
      world,
      b.profileIconRect.x + b.profileIconRect.width * 0.5,
      b.profileIconRect.y + b.profileIconRect.height * 0.5
    ),
    true
  );
  assert.equal(b.activeToolbarPopup, 'profile');

  // Open Amazing Store shortcut
  const ql0 = b.quickLinkRects[0].rect;
  assert.equal(
    handleBrowserPointClick(world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5),
    true
  );
  const tab = getActiveBrowserTab(world);
  assert.equal(tab.pageKind, 'content');
  assert.equal(tab.title, 'Amazing Store');
  assert.equal(tab.url, 'https://amazingstore.tech/digital-software');
  assert.equal(b.pageActionRects.length, 0, 'Back to Home button must be removed');

  // Finish slower loading bar (refreshDuration = 1.45s -> 95 frames)
  for (let i = 0; i < 95; i++) stepDesktopWorld(world, 1 / 60);

  // Trigger Download Now button on Ad sidebar
  assert.ok(b.adBannerRect.width > 80 && b.adBannerRect.height > 120, 'Ad sidebar rect should exist');
  assert.equal(b.adDownloadActive, false);
  assert.equal(b.downloadAnimTime, 0);

  assert.equal(
    handleBrowserPointClick(
      world,
      b.adBannerRect.x + b.adBannerRect.width * 0.5,
      b.adBannerRect.y + b.adBannerRect.height * 0.62
    ),
    true
  );
  assert.equal(b.adDownloadActive, true);
  assert.equal(b.downloadItemLabel, 'patch_pack.exe');

  // Longer download duration (~2.38s): after 1.5s it should still be actively animating
  for (let i = 0; i < 90; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(b.adDownloadActive, true, 'Download animation & popover remain visible longer');
  assert.ok(b.downloadAnimTime > 1.4, 'downloadAnimTime advances continuously while downloading');

  for (let i = 0; i < 75; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(b.adDownloadActive, false);
  assert.equal(world.downloadedFile.active, true);
});

test('Progressive loading bar gates Amazing Store content surfaces sequentially until load completes', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const ql0 = world.browser.quickLinkRects[0].rect;
  handleBrowserPointClick(world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5);

  // Immediately after navigation: loadProgress near 0, no textLine or warning surfaces yet
  assert.ok(getBrowserLoadProgress(world.browser) < 0.05);
  const surfacesStart = getBrowserShortcutSurfaces(world);
  assert.equal(surfacesStart.length, 0, 'No textLine or warning surfaces should exist before loading progresses');

  // Step ~0.55s (progress ~0.38 on 1.45s load): NEW textLine (threshold 0.18) is active, Warning box (0.68) is still hidden
  for (let i = 0; i < 33; i++) stepDesktopWorld(world, 1 / 60);
  const midProgress = getBrowserLoadProgress(world.browser);
  assert.ok(midProgress > 0.22 && midProgress < 0.68, `Expected mid load progress, got ${midProgress}`);
  const surfacesMid = getBrowserShortcutSurfaces(world);
  assert.ok(surfacesMid.some((s) => s.kind === 'textLine'), 'NEW textLine should unlock progressively');
  assert.equal(
    surfacesMid.some((s) => s.kind === 'warningTop' || s.kind === 'warningBottom'),
    false,
    'Warning box surfaces should stay hidden until loadProgress >= 0.68'
  );

  // Finish loading completely & scroll down so scrolled Warning box enters viewport clip
  for (let i = 0; i < 70; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(getBrowserLoadProgress(world.browser), 1);
  assert.ok(world.browser.scrollbar.maxScroll > 0, 'Content should overflow vertically to exercise scrollbar');
  scrollBrowserBy(world, world.browser.scrollbar.maxScroll);

  const surfacesFull = getBrowserShortcutSurfaces(world);
  assert.ok(surfacesFull.some((s) => s.kind === 'adTop'));
  assert.ok(surfacesFull.some((s) => s.kind === 'adBottom'));
  assert.ok(surfacesFull.some((s) => s.kind === 'warningTop'));
  assert.ok(surfacesFull.some((s) => s.kind === 'warningBottom'));
});

test('Invisible textLine surfaces, Product Boxes (Brushes + (*seriously*), Antivirus, < soon >), Warning box, Ad top/bottom standing, and Scrollbar hold timing', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);
  const ql0 = world.browser.quickLinkRects[0].rect;
  handleBrowserPointClick(world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5);
  for (let i = 0; i < 95; i++) stepDesktopWorld(world, 1 / 60);

  // Verify single-column vertical product boxes (Brushes, Antivirus, two < soon >) & (*seriously*) subtle note
  const boxes = world.browser.productBoxes;
  assert.equal(boxes.length, 4);
  assert.equal(boxes[0].kind, 'brushes');
  assert.equal(boxes[1].kind, 'antivirus');
  assert.equal(boxes[2].kind, 'soon');
  assert.equal(boxes[3].kind, 'soon');
  for (let i = 0; i < boxes.length; i++) {
    assert.equal(boxes[i].rect.x, boxes[0].rect.x, `Box ${i} must share left X in single column`);
    assert.equal(boxes[i].rect.width, boxes[0].rect.width, `Box ${i} must share full width in single column`);
    if (i > 0) {
      assert.ok(
        boxes[i - 1].rect.y + boxes[i - 1].rect.height < boxes[i].rect.y,
        `Box ${i} must be stacked strictly below box ${i - 1}`
      );
    }
  }

  // Large NEW header and secret pickable brush sit INSIDE top Brushes box above "try our new brushes, It's special"
  const b1 = boxes[0].rect;
  const newR = world.browser.newHeaderRect;
  const dockR = world.browser.secretBrush.dockRect;
  assert.ok(newR.x >= b1.x && newR.x + newR.width <= b1.x + b1.width, 'NEW must sit horizontally inside Brushes box');
  assert.ok(newR.y >= b1.y && newR.y + newR.height <= b1.y + b1.height, 'NEW must sit vertically inside Brushes box');
  assert.ok(dockR.x >= b1.x && dockR.x + dockR.width <= b1.x + b1.width, 'Secret brush must sit inside Brushes box');
  assert.ok(dockR.y >= b1.y && dockR.y + dockR.height <= b1.y + b1.height, 'Secret brush must sit vertically inside Brushes box');

  const lines = world.browser.contentTextLines;
  assert.ok(lines.length >= 2, 'Expected NEW and headline textLine entries');
  const newLine = lines.find((l) => l.isNewHeader);
  const firstHeadline = lines.find((l) => l.isHeadline);
  assert.ok(newLine && firstHeadline);
  assert.ok(newLine.baselineY < firstHeadline.baselineY, 'NEW must sit above "try our new brushes, It\'s special"');
  assert.ok(
    world.browser.warningBoxRect.y >= world.browser.contentCardRect.y + world.browser.contentCardRect.height - world.browser.warningBoxRect.height - 24,
    'Warning box must float as a lower overlay near the bottom of the content column'
  );
  assert.ok(
    lines.some((l) => l.subNote?.text === '(*seriously*)'),
    'Brushes box headline should include subtle (*seriously*) note'
  );
  for (const line of lines) {
    assert.equal(
      line.lineY,
      line.baselineY + 2.5,
      `Walkable line for "${line.text}" must sit beneath the text characters`
    );
  }

  // Test clicking Brushes Download & Antivirus Download (neither should spawn virus downloadedFile)
  const brushesBtn = world.browser.productBoxes[0].buttonRect!;
  assert.equal(
    handleBrowserPointClick(world, brushesBtn.x + brushesBtn.width * 0.5, brushesBtn.y + brushesBtn.height * 0.5),
    true
  );
  assert.equal(world.browser.downloadSource, 'brushes');
  for (let i = 0; i < 165; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(world.browser.brushPackDownloaded, true);
  assert.equal(world.downloadedFile.active, false);

  scrollBrowserBy(world, 120);
  const avBtn = world.browser.productBoxes[1].buttonRect!;
  assert.equal(
    handleBrowserPointClick(world, avBtn.x + avBtn.width * 0.5, avBtn.y + avBtn.height * 0.5),
    true
  );
  assert.equal(world.browser.downloadSource, 'antivirus');
  for (let i = 0; i < 165; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(world.browser.antivirusProtected, true);
  assert.equal(world.systemMetrics.antivirusActive, true);
  assert.equal(world.downloadedFile.active, false);
  scrollBrowserBy(world, -world.browser.scrollbar.maxScroll);

  // Test scrollbar Up/Down button timing: single step -> pause -> smooth continuous scroll -> stop on release
  const sb = world.browser.scrollbar;
  assert.equal(sb.scrollOffset, 0);
  const dnR = sb.downButtonRect;
  assert.equal(
    beginBrowserScrollbarPress(world, dnR.x + dnR.width * 0.5, dnR.y + dnR.height * 0.5),
    true
  );
  assert.equal(sb.scrollOffset, sb.stepPx, 'Initial press performs one discrete step');
  // Hold for 0.18s (< 0.30s repeatDelay) -> stays at single step
  for (let i = 0; i < 11; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(sb.scrollOffset, sb.stepPx, 'Scroll pauses briefly before continuous repeat starts');
  // Continue holding past repeatDelay -> smoothly increases to maxScroll
  for (let i = 0; i < 60; i++) stepDesktopWorld(world, 1 / 60);
  assert.ok(sb.scrollOffset > sb.stepPx, 'Holding Down scrolls continuously after brief pause');
  assert.equal(sb.scrollOffset, sb.maxScroll);
  endBrowserScrollbarPress(world);
  assert.equal(sb.heldButton, null);

  // Scroll back up to test textLine walking cleanly (stand on lowest clear textLine above floating warning overlay)
  scrollBrowserBy(world, -sb.maxScroll);
  const currentLines = world.browser.contentTextLines.filter(
    (l) =>
      l.lineY >= world.browser.contentCardRect.y + 8 &&
      l.lineY < world.browser.warningBoxRect.y - 6
  );
  const lowestLine = currentLines.reduce((best, cur) => (cur.lineY > best.lineY ? cur : best), currentLines[0]);
  const st = createStickman('player', lowestLine.x + lowestLine.width * 0.5, lowestLine.lineY - 6);
  st.grounded = false;
  st.insideWindowId = 'browser';

  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(st, world, emptyInput(), 1 / 60);
  }
  assert.equal(st.grounded, true);
  assert.equal(st.standingSurface?.kind, 'textLine');
  assert.ok(Math.abs((st.standingSurface?.surfaceY ?? 0) - lowestLine.lineY) < 0.01);

  // Press Down -> drops cleanly beneath textLine
  const downIn = { ...emptyInput(), down: true, downPressed: true };
  stepStickmanPhysics(st, world, downIn, 1 / 60);
  for (let i = 0; i < 6; i++) {
    stepStickmanPhysics(st, world, emptyInput(), 1 / 60);
  }
  assert.notEqual(st.standingSurface?.kind, 'textLine');

  // Test Warning top/bottom standing on the floating lower warning overlay
  scrollBrowserBy(world, world.browser.scrollbar.maxScroll);
  const warnRect = world.browser.warningBoxRect;
  assert.ok(warnRect.width > 40 && warnRect.height > 20);
  positionStickmanOnY(st, warnRect.x + warnRect.width * 0.5, warnRect.y - 6);
  st.grounded = false;
  for (let i = 0; i < 30; i++) {
    stepStickmanPhysics(st, world, emptyInput(), 1 / 60);
  }
  assert.equal(st.grounded, true);
  assert.equal(st.standingSurface?.kind, 'warningTop');

  // Press Down on warningTop -> drops through and lands cleanly on warningBottom
  stepStickmanPhysics(st, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  let landedWarningBottom = false;
  for (let i = 0; i < 30; i++) {
    stepStickmanPhysics(st, world, emptyInput(), 1 / 60);
    if (st.grounded && st.standingSurface?.kind === 'warningBottom') {
      landedWarningBottom = true;
      break;
    }
  }
  assert.equal(landedWarningBottom, true, 'Pressing Down on warningTop should land on warningBottom');

  // Test standing on Ad box top edge (adTop) and dropping through onto Ad box bottom edge (adBottom)
  const adR = world.browser.adBannerRect;
  const stAd = createStickman('player', adR.x + adR.width * 0.5, adR.y - 6);
  stAd.grounded = false;
  stAd.insideWindowId = 'browser';
  for (let i = 0; i < 30; i++) {
    stepStickmanPhysics(stAd, world, emptyInput(), 1 / 60);
  }
  assert.equal(stAd.grounded, true);
  assert.equal(stAd.standingSurface?.kind, 'adTop');

  stepStickmanPhysics(stAd, world, { ...emptyInput(), down: true, downPressed: true }, 1 / 60);
  let landedAdBottom = false;
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(stAd, world, emptyInput(), 1 / 60);
    if (stAd.grounded && String(stAd.standingSurface?.kind) === 'adBottom') {
      landedAdBottom = true;
      break;
    }
  }
  assert.equal(landedAdBottom, true, 'Pressing Down on adTop should land on adBottom');
});

test('Secret brush icon can be picked up silently, thrown within viewport bounds, flies back when Browser is open, dissolves when Browser is closed, and reappears when reopened', () => {
  const sim = createSimulationState(1440, 900);
  const rawInput = createRawInputSnapshot();

  // Open Browser -> click Amazing Store -> finish slower 1.45s load
  openAppFromStickman(sim.world, 'browser');
  for (let i = 0; i < 50; i++) {
    stepSimulationFrame(
      sim,
      FIXED_PHYSICS_DT,
      'playing',
      'orange',
      rawInput,
      DEFAULT_CONTROL_BINDINGS,
      true,
      false,
      false
    );
  }
  const ql0 = sim.world.browser.quickLinkRects[0].rect;
  handleBrowserPointClick(sim.world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5);
  for (let i = 0; i < 95; i++) {
    stepSimulationFrame(
      sim,
      FIXED_PHYSICS_DT,
      'playing',
      'orange',
      rawInput,
      DEFAULT_CONTROL_BINDINGS,
      true,
      false,
      false
    );
  }

  const brush = sim.world.browser.secretBrush;
  assert.equal(brush.status, 'docked');
  assert.ok(brush.dockRect.width >= 20);

  // Move Orange close to dockRect (standing on NEW textLine right beside the brush) and tap KeyG
  const dockCx = brush.dockRect.x + brush.dockRect.width * 0.5;
  const dockCy = brush.dockRect.y + brush.dockRect.height * 0.5;
  const newLine = sim.world.browser.contentTextLines[0];
  positionStickmanOnY(sim.player, dockCx - 16, newLine.lineY - 12);
  sim.player.grounded = false;
  sim.player.standingSurface = null;
  sim.player.insideWindowId = 'browser';
  for (let i = 0; i < 20; i++) {
    stepSimulationFrame(
      sim,
      FIXED_PHYSICS_DT,
      'playing',
      'orange',
      rawInput,
      DEFAULT_CONTROL_BINDINGS,
      true,
      false,
      false
    );
  }

  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(
    sim,
    FIXED_PHYSICS_DT,
    'playing',
    'orange',
    rawInput,
    DEFAULT_CONTROL_BINDINGS,
    true,
    false,
    false
  );
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();
  for (let i = 0; i < 8; i++) {
    stepSimulationFrame(
      sim,
      FIXED_PHYSICS_DT,
      'playing',
      'orange',
      rawInput,
      DEFAULT_CONTROL_BINDINGS,
      true,
      false,
      false
    );
  }

  assert.equal(brush.status, 'carried');
  assert.equal(sim.player.hasBrush, true);

  // Throw the brush (tap KeyG and release)
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(
    sim,
    FIXED_PHYSICS_DT,
    'playing',
    'orange',
    rawInput,
    DEFAULT_CONTROL_BINDINGS,
    true,
    false,
    false
  );
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();
  stepSimulationFrame(
    sim,
    FIXED_PHYSICS_DT,
    'playing',
    'orange',
    rawInput,
    DEFAULT_CONTROL_BINDINGS,
    true,
    false,
    false
  );

  assert.equal(brush.status, 'thrown');
  assert.equal(sim.player.hasBrush, false);

  // Step until brush lands on floor and flies back while Browser is open
  let sawReturning = false;
  let returnedDocked = false;
  const floorY = sim.world.height - TASKBAR_HEIGHT;
  for (let i = 0; i < 240; i++) {
    stepSimulationFrame(
      sim,
      FIXED_PHYSICS_DT,
      'playing',
      'orange',
      rawInput,
      DEFAULT_CONTROL_BINDINGS,
      true,
      false,
      false
    );
    // Strict 4-edge viewport boundary containment on every frame
    assert.ok(brush.x >= 16 && brush.x <= sim.world.width - 16, `Brush X out of bounds: ${brush.x}`);
    assert.ok(brush.y >= 16 && brush.y <= floorY - 5 + 0.01, `Brush Y out of bounds: ${brush.y}`);
    if (brush.status === 'returning') sawReturning = true;
    if (sawReturning && brush.status === 'docked') {
      returnedDocked = true;
      break;
    }
  }
  assert.equal(sawReturning, true, 'Thrown brush should fly back when Browser stays open');
  assert.equal(returnedDocked, true, 'Returning brush should re-dock in Browser page');

  // Verify clampBrushToViewport clamps extremes cleanly
  brush.x = -500;
  brush.y = 5000;
  clampBrushToViewport(brush, sim.world.width, sim.world.height, TASKBAR_HEIGHT);
  assert.equal(brush.x, 16);
  assert.equal(brush.y, floorY - 5);

  // Now pick up again, throw, and CLOSE Browser before it lands -> must lift & dissolve, then reappear on reopen
  positionStickmanOnY(sim.player, dockCx - 16, newLine.lineY - 12);
  sim.player.grounded = false;
  sim.player.standingSurface = null;
  sim.player.insideWindowId = 'browser';
  for (let i = 0; i < 20; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();
  for (let i = 0; i < 8; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(brush.status, 'carried');

  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  assert.equal(brush.status, 'thrown');

  closeAppFromStickman(sim.world, 'browser');

  let sawDissolving = false;
  let dissolveStartY = 0;
  let dissolveLiftedY = 0;
  let sawDissolved = false;
  for (let i = 0; i < 240; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    if (brush.status === 'dissolving') {
      if (!sawDissolving) {
        sawDissolving = true;
        dissolveStartY = brush.y;
      }
      dissolveLiftedY = brush.y;
    }
    if (sawDissolving && brush.status === 'dissolved') {
      sawDissolved = true;
      break;
    }
  }
  assert.equal(sawDissolving, true, 'Brush should enter dissolving state when Browser is closed');
  assert.ok(dissolveLiftedY < dissolveStartY, 'Dissolving brush should lift slightly off the ground');
  assert.equal(sawDissolved, true, 'Brush should finish dissolving into particles');

  // Reopen Browser (still on Amazing Store tab) -> brush reappears docked
  openAppFromStickman(sim.world, 'browser');
  for (let i = 0; i < 50; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(brush.status, 'docked', 'Brush should reappear on Amazing Store page when Browser opens');
});

test('Prevent duplicate virus downloads with Already downloaded notification when file or active Virus already exists', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);
  const ql0 = world.browser.quickLinkRects[0].rect;
  handleBrowserPointClick(world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5);
  for (let i = 0; i < 95; i++) stepDesktopWorld(world, 1 / 60);

  const adR = world.browser.adBannerRect;
  const adClickX = adR.x + adR.width * 0.5;
  const adClickY = adR.y + adR.height * 0.62;

  // First download succeeds normally
  assert.equal(handleBrowserPointClick(world, adClickX, adClickY), true);
  assert.equal(world.browser.adDownloadActive, true);
  for (let i = 0; i < 165; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(world.browser.adDownloadActive, false);
  assert.equal(world.downloadedFile.active, true);

  // Clicking Superfigure ad while desktop file is already present must NOT download a duplicate
  assert.equal(handleBrowserPointClick(world, adClickX, adClickY), true);
  assert.equal(world.browser.adDownloadActive, false, 'Must not restart download when file already exists');
  assert.equal(world.browser.downloadNoticeText, 'Already downloaded');
  assert.ok((world.browser.downloadNoticeTimer ?? 0) > 1.5);

  // Notice decays cleanly over time
  for (let i = 0; i < 180; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(world.browser.downloadNoticeTimer, 0);

  // If downloadedFile was removed/spawned into an active Virus, still block duplicate download with notice
  world.downloadedFile.active = false;
  world.virus.active = true;
  assert.equal(handleBrowserPointClick(world, adClickX, adClickY), true);
  assert.equal(world.browser.adDownloadActive, false, 'Must not download duplicate while Virus entity is active');
  assert.equal(world.browser.downloadNoticeText, 'Already downloaded');
  assert.ok((world.browser.downloadNoticeTimer ?? 0) > 1.5);

  // Once neither downloadedFile nor active Virus exists, downloading is allowed again
  world.virus.active = false;
  assert.equal(handleBrowserPointClick(world, adClickX, adClickY), true);
  assert.equal(world.browser.adDownloadActive, true);
  assert.equal(world.browser.downloadNoticeTimer, 0);
});

test('Right-side scrollbar thumb drag, track click, and Stickman Interact Up/Down hold repeat physics', () => {
  const sim = createSimulationState(1440, 900);
  const rawInput = createRawInputSnapshot();
  openAppFromStickman(sim.world, 'browser');
  for (let i = 0; i < 45; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  const ql0 = sim.world.browser.quickLinkRects[0].rect;
  handleBrowserPointClick(sim.world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5);
  for (let i = 0; i < 95; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }

  const sb = sim.world.browser.scrollbar;
  assert.ok(sb.maxScroll > 40, 'Page should have vertical scroll overflow');
  assert.equal(sb.scrollOffset, 0);

  // 1. Pointer drag on thumb moves scrollOffset proportionally
  assert.equal(
    beginBrowserScrollbarPress(
      sim.world,
      sb.thumbRect.x + sb.thumbRect.width * 0.5,
      sb.thumbRect.y + sb.thumbRect.height * 0.5
    ),
    true
  );
  assert.equal(sb.draggingThumb, true);
  assert.equal(moveBrowserScrollbarDrag(sim.world, sb.thumbRect.y + sb.thumbRect.height * 0.5 + 32), true);
  assert.ok(sb.scrollOffset > 0, 'Dragging scrollbar thumb down should scroll down');
  endBrowserScrollbarPress(sim.world);
  assert.equal(sb.draggingThumb, false);

  // 2. Clicking on scrollbar track above thumb pages up back toward 0
  const beforeTrack = sb.scrollOffset;
  assert.equal(
    beginBrowserScrollbarPress(sim.world, sb.trackRect.x + sb.trackRect.width * 0.5, sb.trackRect.y + 3),
    true
  );
  assert.ok(sb.scrollOffset < beforeTrack, 'Clicking track above thumb should scroll up');
  endBrowserScrollbarPress(sim.world);
  scrollBrowserBy(sim.world, -sb.maxScroll);
  assert.equal(sb.scrollOffset, 0);

  // 3. Stickman Interact highlight + hold on Down button -> step -> pause -> continuous scroll -> stop on release
  const dnR = sb.downButtonRect;
  positionStickmanOnY(sim.player, dnR.x - 4, dnR.y + 8);
  sim.player.insideWindowId = 'browser';
  sim.player.grounded = true;
  const hlDown = getHighlightedInteractTarget(sim.world, sim.player);
  assert.equal(hlDown?.kind, 'browserScrollDown', 'Stickman near Down button should highlight browserScrollDown');

  rawInput.keysHeld.add('KeyE');
  rawInput.keysJustPressed.add('KeyE');
  for (let i = 0; i < 12; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(sb.heldButton, 'down');
  assert.equal(sb.holdSource, 'stickman');
  assert.equal(sb.scrollOffset, sb.stepPx, 'Stickman press performs initial step and pauses briefly');

  for (let i = 0; i < 40; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.ok(sb.scrollOffset > sb.stepPx, 'Holding Interact continues scrolling smoothly');

  rawInput.keysHeld.delete('KeyE');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  assert.equal(sb.heldButton, null, 'Releasing Interact stops continuous scrolling');

  // 4. Stickman Interact highlight + hold on Up button scrolls back up
  const upR = sb.upButtonRect;
  positionStickmanOnY(sim.player, upR.x - 4, upR.y + 8);
  const hlUp = getHighlightedInteractTarget(sim.world, sim.player);
  assert.equal(hlUp?.kind, 'browserScrollUp', 'Stickman near Up button should highlight browserScrollUp');
  const beforeUpScroll = sb.scrollOffset;
  rawInput.keysHeld.add('KeyE');
  rawInput.keysJustPressed.add('KeyE');
  for (let i = 0; i < 52; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.ok(sb.scrollOffset < beforeUpScroll, 'Holding Interact on Up button scrolls up');
  rawInput.keysHeld.clear();
  endBrowserScrollbarPress(sim.world);
});
