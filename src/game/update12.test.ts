import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampBrushToViewport,
  getBrowserLoadProgress,
} from './browserContent';
import {
  closeAppFromStickman,
  createDesktopWorld,
  getActiveBrowserTab,
  handleBrowserPointClick,
  openAppFromStickman,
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

test('Amazing Store URL, Home shortcut name, and top-right 3 navigation icons + animated download state', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const b = world.browser;
  assert.equal(b.quickLinkRects[0].label, 'Amazing Store');
  assert.equal(b.quickLinkRects[0].pageKind, 'content');

  // Top 3 icons laid out to the right of addressBarRect
  assert.ok(b.profileIconRect.width > 16);
  assert.ok(b.downloadIconRect.width > 16);
  assert.ok(b.extensionsIconRect.width > 16);
  assert.ok(b.profileIconRect.x >= b.addressBarRect.x + b.addressBarRect.width);
  assert.ok(b.profileIconRect.x < b.downloadIconRect.x);
  assert.ok(b.downloadIconRect.x < b.extensionsIconRect.x);

  // Open Amazing Store shortcut
  const ql0 = b.quickLinkRects[0].rect;
  assert.equal(
    handleBrowserPointClick(world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5),
    true
  );
  const tab = getActiveBrowserTab(world);
  assert.equal(tab.pageKind, 'content');
  assert.equal(tab.title, 'Amazing Store');
  assert.equal(tab.url, 'https://amazingstore.tech/digital/desktop');

  // Finish loading bar
  for (let i = 0; i < 60; i++) stepDesktopWorld(world, 1 / 60);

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

  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.ok(b.downloadAnimTime > 0.4, 'downloadAnimTime should advance continuously while downloading');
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

  // Step ~0.25s (progress ~0.35): NEW textLine (threshold 0.22) is active, Warning box (0.62) is still hidden
  for (let i = 0; i < 15; i++) stepDesktopWorld(world, 1 / 60);
  const midProgress = getBrowserLoadProgress(world.browser);
  assert.ok(midProgress > 0.22 && midProgress < 0.62, `Expected mid load progress, got ${midProgress}`);
  const surfacesMid = getBrowserShortcutSurfaces(world);
  assert.ok(surfacesMid.some((s) => s.kind === 'textLine'), 'NEW textLine should unlock progressively');
  assert.equal(
    surfacesMid.some((s) => s.kind === 'warningTop' || s.kind === 'warningBottom'),
    false,
    'Warning box surfaces should stay hidden until loadProgress >= 0.62'
  );

  // Finish loading completely
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(getBrowserLoadProgress(world.browser), 1);
  const surfacesFull = getBrowserShortcutSurfaces(world);
  assert.ok(surfacesFull.some((s) => s.kind === 'textLine'));
  assert.ok(surfacesFull.some((s) => s.kind === 'warningTop'));
  assert.ok(surfacesFull.some((s) => s.kind === 'warningBottom'));
});

test('Invisible textLine surfaces sit beneath characters (baseline + 2.5px) and support walking + drop-through, and Warning box supports top/bottom standing', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);
  const ql0 = world.browser.quickLinkRects[0].rect;
  handleBrowserPointClick(world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5);
  for (let i = 0; i < 60; i++) stepDesktopWorld(world, 1 / 60);

  const lines = world.browser.contentTextLines;
  assert.ok(lines.length >= 2, 'Expected NEW and headline textLine entries');
  for (const line of lines) {
    assert.equal(
      line.lineY,
      line.baselineY + 2.5,
      `Walkable line for "${line.text}" must sit beneath the text characters`
    );
  }

  // Test standing on the lowest textLine (so Down drops past all textLines cleanly)
  const lowestLine = lines[lines.length - 1];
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

  // Test standing on Warning box top & bottom
  const warnRect = world.browser.warningBoxRect;
  assert.ok(warnRect.width > 40 && warnRect.height > 20);
  positionStickmanOnY(st, warnRect.x + warnRect.width * 0.5, warnRect.y - 18);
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
});

test('Secret brush icon can be picked up silently, thrown within viewport bounds, flies back when Browser is open, dissolves when Browser is closed, and reappears when reopened', () => {
  const sim = createSimulationState(1440, 900);
  const rawInput = createRawInputSnapshot();

  // Open Browser -> click Amazing Store -> finish load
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
  for (let i = 0; i < 60; i++) {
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
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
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
