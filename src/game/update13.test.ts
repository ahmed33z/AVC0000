import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closeAppFromStickman,
  createDesktopWorld,
  getHighlightedInteractTarget,
  handleBrowserPointClick,
  openAppFromStickman,
  openContextMenu,
  scrollBrowserBy,
  stepDesktopWorld,
  tryStartStickmanInteract,
} from './desktopState';
import { createCursorEnemy, triggerContextMenuOption } from './cursorAi';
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

function openAmazingStore(world: ReturnType<typeof createDesktopWorld>): void {
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);
  const ql0 = world.browser.quickLinkRects[0].rect;
  handleBrowserPointClick(world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5);
  for (let i = 0; i < 95; i++) stepDesktopWorld(world, 1 / 60);
}

test('Secret brush grab triggers brushPickupReach arm animation before completing pickup', () => {
  const sim = createSimulationState(1420, 780);
  openAmazingStore(sim.world);

  const brush = sim.world.browser.secretBrush;
  const newLine = sim.world.browser.contentTextLines.find((l) => l.isNewHeader)!;
  const dockCx = brush.dockRect.x + brush.dockRect.width * 0.5;
  positionStickmanOnY(sim.player, dockCx - 22, newLine.lineY - 6);
  sim.player.grounded = false;
  sim.player.standingSurface = null;
  sim.player.insideWindowId = 'browser';

  const rawInput = createRawInputSnapshot();
  for (let i = 0; i < 15; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }

  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();

  assert.ok(sim.player.brushPickupReach?.active, 'brushPickupReach should activate when grabbing docked brush');
  assert.equal(brush.status, 'docked', 'Brush stays docked until arm reaches target');

  const reachSide = sim.player.brushPickupReach!.side;
  let reachedTowardBrush = false;
  for (let i = 0; i < 10; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    const hand = reachSide === 'right' ? sim.player.points.rHand : sim.player.points.lHand;
    if (hand.x > sim.player.points.pelvis.x + 8) {
      reachedTowardBrush = true;
    }
    if ((sim.world.browser.secretBrush.status as string) === 'carried') break;
  }

  assert.equal(reachedTowardBrush, true, 'Stickman arm should extend toward the brush icon');
  assert.equal(sim.world.browser.secretBrush.status, 'carried', 'Brush pickup should complete during arm reach');
  assert.equal(sim.player.hasBrush, true);
});

test('Foot-press animation holds continuously onto scrollbar down button while KeyE is held and releases cleanly on KeyE release', () => {
  const sim = createSimulationState(1420, 780);
  openAmazingStore(sim.world);

  const browserApp = sim.world.apps.find((a) => a.id === 'browser')!;
  const dnR = sim.world.browser.scrollbar.downButtonRect;
  const dnCx = dnR.x + dnR.width * 0.5;
  const dnCy = dnR.y + dnR.height * 0.5;
  const floorY = browserApp.currentRect.y + browserApp.currentRect.height - 4;

  // Position Orange cleanly near bottom-right of browser next to scrollbar down arrow
  positionStickmanOnY(sim.player, dnCx - 20, floorY);
  sim.player.grounded = true;
  sim.player.groundY = floorY;
  sim.player.standingSurface = { appId: 'browser', kind: 'inner', surfaceY: floorY };
  sim.player.insideWindowId = 'browser';

  const rawInput = createRawInputSnapshot();
  rawInput.keysHeld.add('KeyE');
  rawInput.keysJustPressed.add('KeyE');

  for (let i = 0; i < 28; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
  }

  assert.equal(sim.world.browser.scrollbar.heldButton, 'down', 'Scrollbar down button should remain held while KeyE is held');
  assert.equal(sim.player.interactReach?.targetKind, 'browserScrollDown');
  assert.equal(sim.player.interactReach?.limb, 'foot', 'Scrollbar down interact should animate a foot press');
  assert.equal(sim.player.interactReach?.active, true, 'Foot-press pose should remain active continuously while KeyE is held');

  const reachFoot =
    sim.player.interactReach!.side === 'right' ? sim.player.points.rFoot : sim.player.points.lFoot;
  const standFoot =
    sim.player.interactReach!.side === 'right' ? sim.player.points.lFoot : sim.player.points.rFoot;
  const distToBtn = Math.hypot(reachFoot.x - dnCx, reachFoot.y - dnCy);
  assert.ok(distToBtn < 10, `Pressing foot should reach down button (dist=${distToBtn.toFixed(1)})`);
  assert.ok(
    Math.abs(standFoot.y - (floorY - 4.5)) < 8,
    'Non-pressing foot should remain grounded as support leg'
  );
  assert.ok(sim.world.browser.scrollbar.scrollOffset > 0, 'Continuous scroll should advance while held');

  // Release KeyE and step to confirm foot lifts cleanly back to normal stance
  rawInput.keysHeld.clear();
  for (let i = 0; i < 24; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(sim.world.browser.scrollbar.heldButton, null, 'Scrollbar button should release on KeyE up');
  assert.equal(sim.player.interactReach, null, 'Foot-press pose should return to normal stance after release');
});

test('Product boxes and their text lines (Antivirus & < soon >) are standable and Warning box stays fixed at lower footer', () => {
  const world = createDesktopWorld(1420, 780);
  openAmazingStore(world);

  const initialWarnY = world.browser.warningBoxRect.y;
  assert.ok(world.browser.warningBoxRect.height >= 40, 'Warning box visible at bottom footer');

  // Product box top & bottom surfaces must exist across scroll positions
  const surfaces0 = getBrowserShortcutSurfaces(world);
  assert.ok(surfaces0.some((s) => s.kind === 'productBoxTop'), 'Should expose productBoxTop standable surfaces');
  assert.ok(surfaces0.some((s) => s.kind === 'warningTop'), 'Should expose warningTop standable surface');
  scrollBrowserBy(world, 110);
  const surfacesMid = getBrowserShortcutSurfaces(world);
  assert.ok(surfacesMid.some((s) => s.kind === 'productBoxBottom'), 'Should expose productBoxBottom standable surfaces');
  scrollBrowserBy(world, -110);

  // Antivirus title text should be a walkable textLine
  const avTitle = world.browser.contentTextLines.find((l) => l.text === 'Antivirus');
  assert.ok(avTitle, 'Antivirus title should be registered in contentTextLines');

  // Scroll all the way down: Warning box stays fixed at lower footer while < soon > scrolls into view
  scrollBrowserBy(world, world.browser.scrollbar.maxScroll + 200);
  assert.equal(
    world.browser.warningBoxRect.y,
    initialWarnY,
    'Warning box must remain fixed at the bottom of the store page when scrolling'
  );

  const surfacesScrolled = getBrowserShortcutSurfaces(world);
  const visibleSoonLines = world.browser.contentTextLines.filter(
    (l) =>
      l.text === '< soon >' &&
      l.lineY >= world.browser.contentCardRect.y + 2 &&
      l.lineY <= world.browser.warningBoxRect.y - 4
  );
  assert.ok(visibleSoonLines.length >= 1, 'Expected at least one visible < soon > text line after scrolling');
  const soonTextSurf = surfacesScrolled.find(
    (s) =>
      s.kind === 'textLine' &&
      visibleSoonLines.some((l) => Math.abs(l.lineY - s.surfaceY) < 0.5)
  );
  const avBoxTopSurf = surfacesScrolled.find(
    (s) => s.kind === 'productBoxTop' && s.surfaceKey?.includes('antivirus')
  );
  assert.ok(soonTextSurf, 'Expected < soon > textLine surface after scrolling');

  // Stand Orange on a product box top / inner bottom & drop through with Down
  const testSurf = avBoxTopSurf ?? surfacesScrolled.find((s) => s.kind === 'productBoxTop')!;
  const stickman = createStickman('player', testSurf.rect.x + testSurf.rect.width * 0.5, testSurf.surfaceY - 8);
  stickman.grounded = false;
  stickman.insideWindowId = 'browser';
  const input = emptyInput();
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(stickman, world, input, 1 / 60);
  }
  assert.equal(stickman.grounded, true, 'Stickman should land and stand on product box surface');
  assert.equal(stickman.standingSurface?.kind, testSurf.kind);

  // Drop through productBoxTop to reach productBoxBottom / lower surfaces
  const dropInput = emptyInput();
  dropInput.down = true;
  dropInput.downPressed = true;
  stepStickmanPhysics(stickman, world, dropInput, 1 / 60);
  assert.ok(stickman.dropThroughTimer > 0 && stickman.dropThroughKind === testSurf.kind);

  // Stand Orange directly on < soon > text line
  const soonX = (soonTextSurf!.minX + soonTextSurf!.maxX) * 0.5;
  positionStickmanOnY(stickman, soonX, soonTextSurf!.surfaceY - 12);
  stickman.grounded = false;
  stickman.standingSurface = null;
  stickman.dropThroughTimer = 0;
  for (let i = 0; i < 30; i++) {
    stepStickmanPhysics(stickman, world, emptyInput(), 1 / 60);
  }
  assert.equal(stickman.grounded, true, 'Stickman should stand on < soon > text line');
  assert.equal((stickman.standingSurface as { kind: string } | null)?.kind, 'textLine');
});

test('Taskbar Antivirus icon stays hidden until Antivirus installation completes (browser or Cursor)', () => {
  const world = createDesktopWorld(1420, 780);
  assert.equal(world.systemMetrics.antivirusActive, false);
  assert.equal(world.systemMetrics.shieldIconRect.width, 0);

  // Cursor fix / Antivirus installation also reveals the taskbar shield icon
  openAmazingStore(world);
  scrollBrowserBy(world, 210);

  const avBtn = world.browser.productBoxes.find((b) => b.kind === 'antivirus')!.buttonRect!;
  assert.equal(
    handleBrowserPointClick(world, avBtn.x + avBtn.width * 0.5, avBtn.y + avBtn.height * 0.5),
    true
  );
  // Mid-download: still hidden
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(world.systemMetrics.antivirusActive, false, 'Shield stays hidden while downloading');
  assert.equal(world.systemMetrics.shieldIconRect.width, 0);

  // Finish download
  for (let i = 0; i < 140; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(world.systemMetrics.antivirusActive, true, 'Antivirus becomes active once installed');
  assert.ok(world.systemMetrics.shieldIconRect.width >= 20, 'Taskbar Antivirus shield appears after install');

  // Cursor "fix" menu option also activates taskbar Antivirus shield
  const world2 = createDesktopWorld(1420, 780);
  const orange2 = createStickman('player', 300, 300);
  const red2 = createStickman('red', 500, 300);
  const cursor2 = createCursorEnemy(world2.width, world2.height);
  assert.equal(world2.systemMetrics.shieldIconRect.width, 0);
  openContextMenu(world2, 400, 300, 'desktop', null);
  triggerContextMenuOption(
    world2,
    'fix',
    [orange2, red2],
    cursor2,
    [],
    red2,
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
      impactX: 400,
      impactY: 300,
    },
    true
  );
  stepDesktopWorld(world2, 1 / 60);
  assert.equal(world2.systemMetrics.antivirusActive, true);
  assert.ok(world2.systemMetrics.shieldIconRect.width >= 20);
});

test('Hanging and wall-clinging characters reach out with an arm to press nearby window buttons', () => {
  const world = createDesktopWorld(1420, 780);
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 60; i++) stepDesktopWorld(world, 1 / 60);
  const notepad = world.apps.find((a) => a.id === 'notepad')!;

  const stickman = createStickman('player', notepad.closeButtonRect.x, notepad.currentRect.y + 42);
  const barY = notepad.currentRect.y + 4;
  stickman.hangState = {
    active: true,
    appId: 'notepad',
    kind: 'top',
    anchorX: notepad.closeButtonRect.x - 16,
    hangY: barY,
    surfaceY: notepad.currentRect.y,
    minX: notepad.currentRect.x + 10,
    maxX: notepad.currentRect.x + notepad.currentRect.width - 10,
    enterSource: 'below',
    enterElapsed: 0.25,
    enterDuration: 0.2,
    enterStartY: barY + 24,
    swayAngle: 0,
    swayVel: 0,
    shimmyPhase: 0,
    shimmySpeedRatio: 0,
  };
  stickman.facing = 1;
  stickman.insideWindowId = 'notepad';

  const highlighted = getHighlightedInteractTarget(world, stickman);
  assert.ok(highlighted && (highlighted.kind === 'close' || highlighted.kind === 'maximize' || highlighted.kind === 'minimize'));
  const started = tryStartStickmanInteract(world, stickman);
  assert.equal(started, true);
  assert.equal(stickman.interactReach?.limb, 'hand', 'Hanging interact must always use hand');

  const reachSide = stickman.interactReach!.side;
  const reachTargetX = stickman.interactReach!.targetX;
  const reachTargetY = stickman.interactReach!.targetY;

  for (let i = 0; i < 7; i++) {
    stepStickmanPhysics(stickman, world, emptyInput(), 1 / 60);
  }
  const reachHand = reachSide === 'right' ? stickman.points.rHand : stickman.points.lHand;
  const gripHand = reachSide === 'right' ? stickman.points.lHand : stickman.points.rHand;
  assert.ok(
    Math.hypot(reachHand.x - reachTargetX, reachHand.y - reachTargetY) < 22,
    'Reaching arm should extend toward the button while hanging'
  );
  assert.ok(
    Math.hypot(gripHand.y - barY) < 12,
    'Non-reaching hand should keep gripping the top ledge while hanging'
  );

  // Wall-cling arm reach test
  closeAppFromStickman(world, 'notepad');
  openAppFromStickman(world, 'terminal');
  for (let i = 0; i < 60; i++) stepDesktopWorld(world, 1 / 60);
  const term = world.apps.find((a) => a.id === 'terminal')!;
  const clingStickman = createStickman('player', term.currentRect.x + term.currentRect.width + 10, term.currentRect.y + 38);
  clingStickman.grounded = false;
  clingStickman.wallClingSide = -1; // wall on left -> free arm is right
  clingStickman.wallEdgeX = term.currentRect.x + term.currentRect.width;
  clingStickman.wallTopY = term.currentRect.y;
  clingStickman.wallClingTimer = 1.5;

  const startedCling = tryStartStickmanInteract(world, clingStickman);
  assert.equal(startedCling, true);
  assert.equal(clingStickman.interactReach?.limb, 'hand');
  assert.equal(clingStickman.interactReach?.side, 'right', 'Wall cling must reach with free outer hand');

  const initialClingDist = Math.hypot(
    clingStickman.points.rHand.x - clingStickman.interactReach!.targetX,
    clingStickman.points.rHand.y - clingStickman.interactReach!.targetY
  );
  for (let i = 0; i < 7; i++) {
    stepStickmanPhysics(clingStickman, world, emptyInput(), 1 / 60);
  }
  const distClingHand = Math.hypot(
    clingStickman.points.rHand.x - clingStickman.interactReach!.targetX,
    clingStickman.points.rHand.y - clingStickman.interactReach!.targetY
  );
  assert.ok(
    distClingHand < initialClingDist - 8 && distClingHand < 28,
    `Free arm during wall-cling should reach toward button (dist=${distClingHand.toFixed(1)})`
  );
});
