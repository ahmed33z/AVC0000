import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getBrowserLoadProgress,
  getRotatedPieceExtents,
  getWarningBannerDismissWorldRect,
  getWarningDismissLocalRect,
  getWarningPieceDismissWorldRect,
} from './browserContent';
import {
  browserRefresh,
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
import { InputState, WarningPickupReachState } from './types';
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

test('Product boxes and their text lines (Antivirus & < soon >) are standable and Warning banner floats as lower overlay', () => {
  const world = createDesktopWorld(1420, 780);
  openAmazingStore(world);

  const initialWarnY = world.browser.warningBoxRect.y;
  assert.ok(world.browser.warningBoxRect.height >= 40, 'Warning box visible as lower floating overlay');
  assert.ok(
    world.browser.warningBoxRect.y >= world.browser.contentCardRect.y + world.browser.contentCardRect.height - world.browser.warningBoxRect.height - 24,
    'Warning box floats near the bottom of the content column above boxes'
  );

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

  // Scroll all the way down: Warning banner stays anchored in its lower overlay position while < soon > scrolls into view
  scrollBrowserBy(world, world.browser.scrollbar.maxScroll + 200);
  assert.equal(
    world.browser.warningBoxRect.y,
    initialWarnY,
    'Warning box must remain anchored at its lower overlay position when scrolling'
  );

  const surfacesScrolled = getBrowserShortcutSurfaces(world);
  const visibleSoonLines = world.browser.contentTextLines.filter(
    (l) =>
      l.text === '< soon >' &&
      l.lineY >= world.browser.contentCardRect.y + 4 &&
      l.lineY <= world.browser.warningBoxRect.y - 6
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
  const clearBoxTop = surfacesScrolled.find(
    (s) => s.kind === 'productBoxTop' && s.surfaceY < world.browser.warningBoxRect.y - 24
  );
  const testSurf =
    avBoxTopSurf && avBoxTopSurf.surfaceY < world.browser.warningBoxRect.y - 24
      ? avBoxTopSurf
      : clearBoxTop ?? surfacesScrolled.find((s) => s.kind === 'productBoxTop')!;
  const stickman = createStickman('player', testSurf.rect.x + testSurf.rect.width * 0.5, testSurf.surfaceY - 4);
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
  assert.equal(stickman.interactReach?.limb, 'hand', 'Hanging interact within arm reach uses hand');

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

  // Wall-cling arm reach test (torso/neck positioned near top titlebar buttons)
  closeAppFromStickman(world, 'notepad');
  openAppFromStickman(world, 'terminal');
  for (let i = 0; i < 60; i++) stepDesktopWorld(world, 1 / 60);
  const term = world.apps.find((a) => a.id === 'terminal')!;
  const clingStickman = createStickman('player', term.currentRect.x + term.currentRect.width + 10, term.currentRect.y + 62);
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

test('Scrollbar Up button holds press animation continuously while KeyE is held and scrolls up cleanly', () => {
  const sim = createSimulationState(1420, 780);
  openAmazingStore(sim.world);
  scrollBrowserBy(sim.world, 160);
  const initialScroll = sim.world.browser.scrollbar.scrollOffset;
  assert.ok(initialScroll > 80, 'Browser should start scrolled down so Up button scrolls back up');

  const upR = sim.world.browser.scrollbar.upButtonRect;
  const upCx = upR.x + upR.width * 0.5;
  const upCy = upR.y + upR.height * 0.5;

  // Stand on the right edge of the ad banner right next to the scrollbar Up button
  const adR = sim.world.browser.adBannerRect;
  positionStickmanOnY(sim.player, Math.min(adR.x + adR.width - 2, upR.x - 8), adR.y);
  sim.player.grounded = true;
  sim.player.groundY = adR.y;
  sim.player.standingSurface = { appId: 'browser', kind: 'adTop', surfaceY: adR.y };
  sim.player.insideWindowId = 'browser';

  const rawInput = createRawInputSnapshot();
  rawInput.keysHeld.add('KeyE');
  rawInput.keysJustPressed.add('KeyE');

  for (let i = 0; i < 28; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
  }

  assert.equal(sim.world.browser.scrollbar.heldButton, 'up', 'Scrollbar up button should remain held while KeyE is held');
  assert.equal(sim.player.interactReach?.targetKind, 'browserScrollUp');
  assert.equal(sim.player.interactReach?.limb, 'hand', 'Scrollbar Up button must be pressed with a hand');
  assert.equal(sim.player.interactReach?.active, true, 'Scrollbar up hold animation must stay active until KeyE release');
  assert.ok(sim.world.browser.scrollbar.scrollOffset < initialScroll - 20, 'Scroll offset should decrease continuously while Up is held');

  const reachHand =
    sim.player.interactReach!.side === 'right'
      ? sim.player.points.rHand
      : sim.player.points.lHand;
  assert.ok(Math.hypot(reachHand.x - upCx, reachHand.y - upCy) < 28, 'Active hand should stay extended onto Up button');

  rawInput.keysHeld.clear();
  for (let i = 0; i < 24; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(sim.world.browser.scrollbar.heldButton, null, 'Scrollbar up button should release on KeyE up');
  assert.equal(sim.player.interactReach, null, 'Interact reach should clear after KeyE release');
});

test('Hanging/clinging character kicks with foot when button is below and closer to feet', () => {
  const world = createDesktopWorld(1420, 780);
  openAppFromStickman(world, 'notepad');
  openAppFromStickman(world, 'terminal');
  for (let i = 0; i < 60; i++) stepDesktopWorld(world, 1 / 60);

  const notepad = world.apps.find((a) => a.id === 'notepad')!;
  const term = world.apps.find((a) => a.id === 'terminal')!;

  // Position Notepad directly above Terminal so a character hanging from Notepad's top edge has Terminal's close button near its feet
  notepad.currentRect.x = term.currentRect.x;
  notepad.currentRect.y = term.currentRect.y - 72;
  notepad.closeButtonRect.x = notepad.currentRect.x + notepad.currentRect.width - 30;
  notepad.closeButtonRect.y = notepad.currentRect.y + 6;
  notepad.minimizeButtonRect.y = notepad.currentRect.y + 6;
  notepad.maximizeButtonRect.y = notepad.currentRect.y + 6;

  const barY = notepad.currentRect.y + 4;
  const hangStickman = createStickman('player', term.closeButtonRect.x + 8, barY + 76);
  hangStickman.grounded = false;
  hangStickman.hangState = {
    active: true,
    appId: 'notepad',
    kind: 'top',
    anchorX: term.closeButtonRect.x + 8,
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

  // Place closeButton well within foot reach (~10px from feet) and >45px below neck
  const started = tryStartStickmanInteract(world, hangStickman);
  assert.equal(started, true);
  assert.equal(hangStickman.interactReach?.targetKind, 'close');
  assert.equal(hangStickman.interactReach?.limb, 'foot', 'Hanging interact on lower button near feet should use foot');

  const reachSide = hangStickman.interactReach!.side;
  const targetX = hangStickman.interactReach!.targetX;
  const targetY = hangStickman.interactReach!.targetY;
  for (let i = 0; i < 8; i++) {
    stepStickmanPhysics(hangStickman, world, emptyInput(), 1 / 60);
  }
  const reachFoot = reachSide === 'right' ? hangStickman.points.rFoot : hangStickman.points.lFoot;
  assert.ok(
    Math.hypot(reachFoot.x - targetX, reachFoot.y - targetY) < 22,
    'Hanging foot should extend toward lower target button'
  );
  assert.ok(
    Math.hypot(hangStickman.points.lHand.y - barY) < 12 || Math.hypot(hangStickman.points.rHand.y - barY) < 12,
    'Hanging hands must stay anchored on upper ledge while kicking lower button'
  );
});

test('Crouch-and-interact smoothly crouches without spine collapse and returns upright cleanly', () => {
  const world = createDesktopWorld(1420, 780);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 60; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const cb = paint.closeButtonRect;
  const topY = paint.currentRect.y;
  const stickman = createStickman('player', cb.x - 14, topY);
  stickman.grounded = true;
  stickman.groundY = topY;
  stickman.standingSurface = { appId: 'paint', kind: 'top', surfaceY: topY };

  const startPelvisY = stickman.points.pelvis.y;
  assert.equal(tryStartStickmanInteract(world, stickman), true);
  assert.equal(stickman.interactReach?.limb, 'hand');

  let maxHipDrop = 0;
  for (let i = 0; i < 24; i++) {
    stepStickmanPhysics(stickman, world, emptyInput(), 1 / 60);
    const p = stickman.points;
    maxHipDrop = Math.max(maxHipDrop, p.pelvis.y - startPelvisY);
    const pelvisToChest = Math.hypot(p.chest.x - p.pelvis.x, p.chest.y - p.pelvis.y);
    const chestToNeck = Math.hypot(p.neck.x - p.chest.x, p.neck.y - p.chest.y);
    const neckToHead = Math.hypot(p.head.x - p.neck.x, p.head.y - p.neck.y);
    assert.ok(pelvisToChest >= 11 && pelvisToChest <= 19, `Spine pelvis->chest compressed/stretched (${pelvisToChest.toFixed(1)})`);
    assert.ok(chestToNeck >= 10 && chestToNeck <= 16.5, `Spine chest->neck compressed/stretched (${chestToNeck.toFixed(1)})`);
    assert.ok(neckToHead >= 8 && neckToHead <= 14, `Spine neck->head compressed/stretched (${neckToHead.toFixed(1)})`);
    assert.ok(p.head.y < p.pelvis.y - 14, 'Head must remain above pelvis during crouch-interact');
  }

  assert.ok(maxHipDrop >= 3.5, `Character should smoothly dip pelvis during crouch-interact (drop=${maxHipDrop.toFixed(1)})`);
  assert.equal(stickman.interactReach, null, 'Interact reach completes smoothly');
  assert.ok(Math.abs(stickman.points.pelvis.y - startPelvisY) < 3.5, 'Character returns smoothly to upright stance');
});

test('Warning banner is compact, narrower than content column, horizontally centered, and Home reveals search bar then all shortcuts together', () => {
  const world = createDesktopWorld(1420, 780);
  openAppFromStickman(world, 'browser');
  // At 0.25 load progress: search bar has started revealing (>= 0.16), shortcuts must all still be hidden (< 0.42)
  world.browser.refreshDuration = 1.0;
  world.browser.refreshTimer = 0.75;
  assert.ok(getBrowserLoadProgress(world.browser) > 0.2 && getBrowserLoadProgress(world.browser) < 0.35);
  assert.equal(getBrowserShortcutSurfaces(world).length, 0, 'No Home shortcuts should exist before unified shortcut reveal');

  // Once past 0.42, all Home shortcuts appear simultaneously as a single group
  world.browser.refreshTimer = 0.55;
  assert.ok(getBrowserLoadProgress(world.browser) >= 0.42);
  const allHomeSurfaces = getBrowserShortcutSurfaces(world);
  assert.equal(
    allHomeSurfaces.filter((s) => s.kind === 'shortcutTop').length,
    world.browser.quickLinkRects.length,
    'All Home shortcuts must appear together as one group'
  );

  // Open Amazing Store and verify compact centered Warning banner
  openAmazingStore(world);
  const card = world.browser.contentCardRect;
  const warn = world.browser.warningBoxRect;
  assert.ok(warn.width < card.width - 80, `Warning box (${warn.width}) should be narrower than column (${card.width})`);
  const warnCx = warn.x + warn.width * 0.5;
  const cardCx = card.x + card.width * 0.5;
  assert.ok(Math.abs(warnCx - cardCx) <= 2, `Warning box must be horizontally centered (warnCx=${warnCx}, cardCx=${cardCx})`);
  assert.ok(
    warn.y >= card.y + card.height - warn.height - 24 &&
      warn.y + warn.height <= card.y + card.height,
    'Warning box floats anchored near the bottom of the store column'
  );
});

test('Warning banner is last to appear in Amazing Store load sequence after boxes and Ad', () => {
  const world = createDesktopWorld(1420, 780);
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) stepDesktopWorld(world, 1 / 60);

  const ql0 = world.browser.quickLinkRects[0].rect;
  handleBrowserPointClick(world, ql0.x + ql0.width * 0.5, ql0.y + ql0.height * 0.5);

  // At loadProgress = 0.74: product boxes and Ad (0.68) have appeared, but Warning banner (0.84) is still last/hidden
  world.browser.refreshDuration = 1.0;
  world.browser.refreshTimer = 0.26;
  const prog74 = getBrowserLoadProgress(world.browser);
  assert.ok(prog74 > 0.70 && prog74 < 0.82, `Expected ~0.74 progress, got ${prog74}`);

  const midSurfaces = getBrowserShortcutSurfaces(world);
  assert.ok(midSurfaces.some((s) => s.kind === 'adTop'), 'Ad surface should already be active before Warning banner');
  assert.equal(
    midSurfaces.some((s) => s.kind === 'warningTop' || s.kind === 'warningBottom'),
    false,
    'Warning banner must remain hidden until final reveal stage (>= 0.84)'
  );

  // Finish loading completely -> Warning banner now reveals last
  world.browser.refreshTimer = 0;
  const fullSurfaces = getBrowserShortcutSurfaces(world);
  assert.ok(fullSurfaces.some((s) => s.kind === 'warningTop'), 'Warning banner top surface must appear at end of load');
  assert.ok(fullSurfaces.some((s) => s.kind === 'warningBottom'), 'Warning banner bottom surface must appear at end of load');
});

test('Warning banner can be picked up, carried overhead while walking & jumping, thrown onto desktop, and stood on', () => {
  const sim = createSimulationState(1420, 780);
  openAmazingStore(sim.world);

  const warnR = sim.world.browser.warningBoxRect;
  positionStickmanOnY(sim.player, warnR.x + warnR.width * 0.55, warnR.y);
  sim.player.facing = 1;
  sim.player.grounded = true;
  sim.player.groundY = warnR.y;
  sim.player.insideWindowId = 'browser';

  const rawInput = createRawInputSnapshot();
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  for (let i = 0; i < 40; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
  }

  assert.equal(sim.player.hasWarningBanner, true, 'Stickman should be carrying the warning banner');
  assert.equal(sim.world.browser.warningBanner.status, 'detached', 'Docked browser slot becomes detached');
  assert.equal(sim.world.warningEntities.length, 1, 'Decoupled world warning entity should exist');
  const carriedEntity = sim.world.warningEntities[0];
  assert.equal(carriedEntity.status, 'carried');
  assert.equal(
    getBrowserShortcutSurfaces(sim.world).some((s) => s.surfaceKey === 'warning:bottom'),
    false,
    'Docked warning banner surfaces should disappear once picked up'
  );

  // Release G, walk right and jump, verify carried banner & hands stay locked overhead
  rawInput.keysHeld.clear();
  rawInput.keysHeld.add('KeyD');
  rawInput.keysHeld.add('KeyW');
  rawInput.keysJustPressed.add('KeyW');
  for (let i = 0; i < 12; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    const gripY = carriedEntity.y + carriedEntity.height * 0.5 - 3;
    assert.ok(Math.abs(sim.player.points.lHand.y - gripY) <= 4, 'Left hand must remain locked while walking/jumping');
    assert.ok(Math.abs(sim.player.points.rHand.y - gripY) <= 4, 'Right hand must remain locked while walking/jumping');
  }
  assert.ok(carriedEntity.y < sim.player.points.head.y, 'Carried warning banner should sit overhead');

  // Press and release G to throw the warning banner, then close Browser and let it land on desktop floor
  rawInput.keysHeld.clear();
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();
  closeAppFromStickman(sim.world, 'browser');

  for (let i = 0; i < 95; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }

  assert.equal(carriedEntity.status, 'thrown');
  assert.equal(carriedEntity.grounded, true, 'Thrown warning banner should land cleanly on desktop/floor');
  assert.ok(
    carriedEntity.x - carriedEntity.width * 0.5 >= 0 && carriedEntity.x + carriedEntity.width * 0.5 <= sim.world.width,
    'Warning banner must remain clamped inside viewport width'
  );
  assert.ok(
    carriedEntity.y + carriedEntity.height * 0.5 <= sim.world.height - sim.world.taskbarHeight + 1,
    'Warning banner must stay above taskbar'
  );
  const worldWarnSurface = getBrowserShortcutSurfaces(sim.world).find((s) => s.surfaceKey === 'warning:world:top');
  assert.ok(worldWarnSurface, 'Grounded warning banner on desktop should expose a standable top surface');
});

test('Superfigure Ad starts slightly offset downward and clamps at upper limit during scrollbar down/up', () => {
  const world = createDesktopWorld(1420, 780);
  openAmazingStore(world);

  const upperClampY = world.browser.contentCardRect.y;
  const initialAdY = world.browser.adBannerRect.y;
  const initialBoxY = world.browser.productBoxes[0].rect.y;

  assert.ok(
    initialAdY > upperClampY + 8,
    `Ad should start slightly offset downward from upper clamp limit (${initialAdY} > ${upperClampY})`
  );

  // Small scroll down moves both ad and product boxes upward
  scrollBrowserBy(world, 10);
  const midAdY = world.browser.adBannerRect.y;
  assert.ok(midAdY < initialAdY, 'Ad should shift upward when scrolling down from resting offset');
  assert.ok(midAdY >= upperClampY, 'Ad must stay at or below upper clamp limit');

  // Deep scroll down clamps ad strictly at upperClampY while boxes keep scrolling upward
  scrollBrowserBy(world, 220);
  const clampedAdY = world.browser.adBannerRect.y;
  const scrolledBoxY = world.browser.productBoxes[0].rect.y;
  assert.equal(clampedAdY, upperClampY, 'Ad must stop cleanly at its upper clamp limit instead of scrolling off the top');
  assert.ok(scrolledBoxY < initialBoxY - 120, 'Product boxes should continue scrolling normally past the ad clamp');

  // Scroll all the way back up -> ad returns to its initial resting downward offset
  scrollBrowserBy(world, -500);
  assert.equal(world.browser.scrollbar.scrollOffset, 0);
  assert.equal(world.browser.adBannerRect.y, initialAdY, 'Ad must return to its initial resting offset when scrolled back to top');
});

test('Warning banner ignores quick tap, directly grabs unbreakable triangle, and persists world objects across browser refresh', () => {
  const sim = createSimulationState(1420, 780);
  openAmazingStore(sim.world);

  const warnR = sim.world.browser.warningBoxRect;
  positionStickmanOnY(sim.player, warnR.x + warnR.width * 0.55, warnR.y);
  sim.player.facing = 1;
  sim.player.grounded = true;
  sim.player.groundY = warnR.y;
  sim.player.insideWindowId = 'browser';

  // Quick tap (< WARNING_GRAB_HOLD_SEC = 0.18s): 4 frames held then released -> must NOT start pull/strain or grab
  const rawInput = createRawInputSnapshot();
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  for (let i = 0; i < 4; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
  }
  assert.equal(sim.player.warningPickupReach, null, 'Quick tap must not trigger pull/strain reach animation immediately');
  rawInput.keysHeld.clear();
  for (let i = 0; i < 8; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(sim.player.hasWarningBanner, false);
  assert.equal(sim.world.browser.warningBanner.status, 'docked');
  assert.equal(sim.world.browser.warningBanner.grabHoldTime, 0);

  // Move to the far-left warning triangle zone and press KeyG -> starts quick hand-reach grab onto triangle
  positionStickmanOnY(sim.player, warnR.x + 18, warnR.y);
  sim.player.grounded = true;
  sim.player.groundY = warnR.y;
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();

  const triReach = sim.player.warningPickupReach as WarningPickupReachState | null;
  assert.equal(triReach?.active, true, 'Triangle pickup must start quick hand-reach animation');
  assert.equal(triReach?.part, 'triangle');
  for (let i = 0; i < 16; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }

  assert.equal(sim.player.hasWarningBanner, true, 'Triangle should be carried after quick hand-reach');
  assert.equal(sim.world.browser.warningBanner.triangleDetached, true);
  assert.equal(sim.world.warningEntities.length, 1);
  const triEntity = sim.world.warningEntities[0];
  assert.equal(triEntity.carriedPart, 'triangle');
  assert.equal(triEntity.status, 'carried');

  // Verify hands stay locked onto carried triangle while walking
  rawInput.keysHeld.clear();
  rawInput.keysHeld.add('KeyD');
  for (let i = 0; i < 6; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    const targetY = triEntity.y + triEntity.height * 0.5 - 4;
    const lDist = Math.hypot(sim.player.points.lHand.y - targetY, sim.player.points.lHand.x - (triEntity.x - 8));
    const rDist = Math.hypot(sim.player.points.rHand.y - targetY, sim.player.points.rHand.x - (triEntity.x + 8));
    assert.ok(Math.min(lDist, rDist) <= 5, 'Hands must stay locked on carried triangle during movement');
  }

  // Throw triangle hard rightward into outer right wall -> unbreakable triangle sticks firmly to wall and NEVER breaks
  rawInput.keysHeld.clear();
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  rawInput.keysHeld.add('KeyD');
  for (let i = 0; i < 12; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
  }
  rawInput.keysHeld.clear();
  for (let i = 0; i < 65; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(triEntity.status, 'thrown', 'Standalone triangle is unbreakable and must remain thrown');
  assert.equal(triEntity.stuckToWall, 'right', 'Thrown triangle hitting right screen edge must stick firmly to the wall');
  assert.equal(triEntity.pieces.length, 0, 'Standalone triangle must never fracture into pieces');

  // Refresh browser -> spawns a fresh docked warning banner while keeping existing world triangle intact!
  browserRefresh(sim.world);
  for (let i = 0; i < 5; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(sim.world.browser.warningBanner.status, 'docked');
  assert.equal(sim.world.browser.warningBanner.triangleDetached, false);
  assert.equal(sim.world.warningEntities.length, 1, 'Existing thrown triangle entity must persist across browser refresh');
  assert.equal(sim.world.warningEntities[0].id, triEntity.id);
});

test('Warning box plays pull/lean-back -> smooth lift, knocks Cursor, and fractures into real pieces without random particles', () => {
  const sim = createSimulationState(1420, 780);
  openAmazingStore(sim.world);

  const warnR = sim.world.browser.warningBoxRect;
  const startStandX = warnR.x + warnR.width * 0.58;
  positionStickmanOnY(sim.player, startStandX, warnR.y);
  sim.player.facing = 1;
  sim.player.grounded = true;
  sim.player.groundY = warnR.y;
  sim.player.insideWindowId = 'browser';

  // Hold G past hold threshold -> verify stationary pelvis + upper-body pull/lean-back strain before lifting overhead
  const rawInput = createRawInputSnapshot();
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  let sawPullAnimation = false;
  let sawStationaryLeanBack = false;
  let maxPelvisShiftDuringPull = 0;
  let sawSmoothLift = false;
  for (let i = 0; i < 40; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    const reach = sim.player.warningPickupReach;
    if (reach?.active && !reach.picked) {
      sawPullAnimation = true;
      const pullDir = reach.targetX >= sim.player.points.pelvis.x ? 1 : -1;
      const torsoLeanDir = sim.player.points.head.x - sim.player.points.pelvis.x;
      const pelvisShift = Math.abs(sim.player.points.pelvis.x - startStandX);
      if (pelvisShift > maxPelvisShiftDuringPull) {
        maxPelvisShiftDuringPull = pelvisShift;
      }
      if (torsoLeanDir * pullDir < -1.5 && pelvisShift < 1.5) {
        sawStationaryLeanBack = true;
      }
    }
    if (reach?.active && reach.picked && sim.world.warningEntities.length === 1) {
      const ent = sim.world.warningEntities[0];
      if (ent.y < warnR.y + warnR.height * 0.5 - 2 && ent.y > sim.player.points.head.y) {
        sawSmoothLift = true;
      }
    }
  }
  assert.equal(sawPullAnimation, true, 'Holding grab on warning box must enter pull/strain phase');
  assert.equal(sawStationaryLeanBack, true, 'Character must stay stationary and lean upper body back while pulling');
  assert.ok(maxPelvisShiftDuringPull < 1.5, `Pelvis must remain planted during pull (max shift=${maxPelvisShiftDuringPull})`);
  assert.equal(sawSmoothLift, true, 'Warning box must smoothly lift up from dock toward overhead carry position');
  assert.equal(sim.player.hasWarningBanner, true);
  assert.equal(sim.world.warningEntities.length, 1);
  const carriedB = sim.world.warningEntities[0];
  assert.equal(carriedB.carriedPart, 'banner');

  // Verify both hands locked onto full banner underside while moving right
  rawInput.keysHeld.clear();
  rawInput.keysHeld.add('KeyD');
  for (let i = 0; i < 12; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  const gripY = carriedB.y + carriedB.height * 0.5 - 3;
  assert.ok(Math.abs(sim.player.points.lHand.y - gripY) <= 3, 'Left hand locked on banner underside');
  assert.ok(Math.abs(sim.player.points.rHand.y - gripY) <= 3, 'Right hand locked on banner underside');
  rawInput.keysHeld.clear();

  // Place Cursor directly along aimed rightward throw trajectory and throw banner into wall
  const browserR = sim.world.apps.find((a) => a.id === 'browser')!.currentRect;
  sim.cursor.x = Math.min(browserR.x + browserR.width - 110, carriedB.x + 160);
  sim.cursor.y = carriedB.y + 34;
  sim.cursor.vx = 0;
  sim.cursor.vy = 0;
  sim.cursor.stunTimer = 0;

  // Hold KeyG + KeyD briefly (0.20s) for aimed rightward throw, then release
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  rawInput.keysHeld.add('KeyD');
  for (let i = 0; i < 12; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
  }
  rawInput.keysHeld.clear();

  let cursorKnockedRight = false;
  let shattered = false;
  let activeParticlesOnShatter = -1;
  for (let i = 0; i < 120; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    if (sim.cursor.vx > 200 && sim.cursor.stunTimer > 0) {
      cursorKnockedRight = true;
    }
    if (!shattered && carriedB.status === 'broken') {
      shattered = true;
      // Verify real polygon pieces are used and no extra burst was emitted on the shatter tick itself:
      activeParticlesOnShatter = sim.particles.filter((p) => p.active && p.life <= FIXED_PHYSICS_DT * 1.5).length;
    }
  }

  assert.equal(cursorKnockedRight, true, 'Thrown warning banner must knock Cursor in the rightward throw direction');
  assert.equal(shattered, true, 'Hitting a wall while thrown must shatter the warning banner into pieces');
  assert.equal(activeParticlesOnShatter, 0, 'Shattering warning box must NOT emit random particle bursts');
  assert.equal(carriedB.pieces.length, 8, 'Broken banner should split into 8 real polygon fragments');
  assert.ok(
    carriedB.pieces.every((p) => Array.isArray(p.poly) && p.poly.length === 4 && (p.bannerWidth ?? 0) > 0),
    'Every fragment must carry real clipped warning-box polygon geometry'
  );
  assert.ok(
    carriedB.pieces.some((p) => p.kind === 'triangle'),
    'Attached triangle region must split naturally with the breaking warning box'
  );
  assert.ok(
    carriedB.pieces.every((p) => p.grounded),
    'All shattered warning banner pieces should fall and settle onto ground/window surfaces'
  );

  // Refresh browser after shatter -> fresh docked warning box spawns while broken pieces remain on floor/window
  browserRefresh(sim.world);
  assert.equal(sim.world.browser.warningBanner.status, 'docked');
  assert.equal(sim.world.warningEntities.length, 1);
  assert.equal(sim.world.warningEntities[0].status, 'broken');
});

test('Right-edge pull stays planted without center snap, adjusts edge-to-hand cleanly, and re-pickups in world are immediate', () => {
  const sim = createSimulationState(1420, 780);
  openAmazingStore(sim.world);

  const warnR = sim.world.browser.warningBoxRect;
  const edgeStandX = warnR.x + warnR.width - 28;
  positionStickmanOnY(sim.player, edgeStandX, warnR.y);
  sim.player.facing = 1;
  sim.player.grounded = true;
  sim.player.groundY = warnR.y;
  sim.player.insideWindowId = 'browser';

  const rawInput = createRawInputSnapshot();
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');

  let recordedGripLocalX: number | undefined;
  let sawEdgeOffsetDuringEarlyLift = false;
  let maxPelvisShift = 0;

  for (let i = 0; i < 42; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    const reach = sim.player.warningPickupReach;
    const pelvisShift = Math.abs(sim.player.points.pelvis.x - edgeStandX);
    if (pelvisShift > maxPelvisShift) {
      maxPelvisShift = pelvisShift;
    }
    if (reach?.active) {
      if (recordedGripLocalX === undefined && reach.gripLocalX !== undefined) {
        recordedGripLocalX = reach.gripLocalX;
      }
      if (reach.picked && sim.world.warningEntities.length === 1) {
        const ent = sim.world.warningEntities[0];
        // Right after detach while lift is early, banner should still sit offset left of the edge hand grip before settling center
        const progress = reach.elapsed / Math.max(0.01, reach.duration);
        if (progress < 0.72 && ent.x < sim.player.points.pelvis.x - 10) {
          sawEdgeOffsetDuringEarlyLift = true;
        }
      }
    }
  }

  assert.ok(recordedGripLocalX !== undefined && recordedGripLocalX > 35, 'Edge pull must preserve positive right-edge gripLocalX');
  assert.ok(maxPelvisShift < 2.0, `Character must stay planted at edge without snapping to banner center (shift=${maxPelvisShift})`);
  assert.equal(sawEdgeOffsetDuringEarlyLift, true, 'Early lift must hold from grabbed edge before adjusting onto carry pose');
  assert.equal(sim.player.hasWarningBanner, true);
  assert.equal(sim.player.warningPickupReach, null, 'Lift-adjust sequence must complete smoothly into normal carry');

  const ent = sim.world.warningEntities[0];
  // Once settled in normal carry, banner should center above the character
  assert.ok(Math.abs(ent.x - sim.player.points.pelvis.x) <= 6, 'Banner must settle centered overhead after initial adjust');

  // Release KeyG for 1 frame and close browser cleanly while still carrying the box onto desktop
  rawInput.keysHeld.clear();
  closeAppFromStickman(sim.world, 'browser');
  for (let i = 0; i < 65; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(sim.player.hasWarningBanner, true, 'Carried warning box persists onto desktop after closing browser');

  // Verify smooth, jitter-free aim & throw animation transitions on desktop (aim rightward into wide open desktop)
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  rawInput.keysHeld.add('KeyD');
  let prevHeadX = sim.player.points.head.x;
  let maxHeadStepDelta = 0;
  for (let i = 0; i < 6; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    maxHeadStepDelta = Math.max(maxHeadStepDelta, Math.abs(sim.player.points.head.x - prevHeadX));
    prevHeadX = sim.player.points.head.x;
  }
  assert.ok(maxHeadStepDelta < 12, `Aiming carry throw should transition smoothly without jitter (delta=${maxHeadStepDelta})`);

  // Release onto open center desktop floor so thrown box lands cleanly intact
  rawInput.keysHeld.clear();
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  assert.equal(sim.player.hasWarningBanner, false);
  assert.ok((sim.player.warningThrowAnimTimer ?? 0) > 0.1, 'Releasing carried warning box triggers smooth follow-through timer');

  // Let thrown world warning box settle on floor
  for (let i = 0; i < 90; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(ent.status, 'thrown', 'Thrown warning box onto open desktop should remain intact');
  assert.equal(ent.grounded, true, 'Thrown world warning box should rest grounded on floor');

  // Walk next to the grounded world warning box and tap KeyG -> must start crouch-to-pick-up animation immediately on press (no dock pull-strain)
  positionStickmanOnY(sim.player, ent.x - 10, ent.y + ent.height * 0.5);
  sim.player.grounded = true;
  sim.player.groundY = ent.y + ent.height * 0.5;
  const uprightPelvisY = sim.player.groundY - 40.0;
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();

  const pickupReach = sim.player.warningPickupReach as WarningPickupReachState | null;
  assert.equal(pickupReach?.active, true, 'Grounded world warning box pickup must begin crouch reach immediately on press');
  assert.equal(pickupReach?.source, 'world');

  let minCrouchedPelvisDrop = 0;
  let reachedOverhead = false;
  for (let i = 0; i < 28; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    const drop = sim.player.points.pelvis.y - uprightPelvisY;
    if (drop > minCrouchedPelvisDrop) minCrouchedPelvisDrop = drop;
    if (sim.player.hasWarningBanner && !sim.player.warningPickupReach) {
      reachedOverhead = true;
    }
  }

  assert.ok(minCrouchedPelvisDrop >= 8.0, `Grounded pickup must visibly crouch pelvis down toward box (drop=${minCrouchedPelvisDrop})`);
  assert.equal(reachedOverhead, true, 'Crouch-to-pick-up must smoothly complete into overhead carry');
  assert.equal(sim.player.hasWarningBanner, true, 'Player should hold warning box overhead after standing back up');
  assert.ok(Math.abs(sim.player.points.pelvis.y - uprightPelvisY) <= 2.0, 'Player should stand back upright cleanly after picking up box');
});

test('Throw priority throws carried warning box, triangle, or secret brush BEFORE throwing the Black Sword', () => {
  // 1) Carried Warning Box + Black Sword via Grab/Throw (KeyG)
  {
    const sim = createSimulationState(1420, 780);
    openAmazingStore(sim.world);
    const warnR = sim.world.browser.warningBoxRect;
    positionStickmanOnY(sim.player, warnR.x + warnR.width * 0.55, warnR.y);
    sim.player.grounded = true;
    sim.player.groundY = warnR.y;
    sim.player.insideWindowId = 'browser';
    sim.player.hasSword = true;

    const rawInput = createRawInputSnapshot();
    rawInput.keysHeld.add('KeyG');
    rawInput.keysJustPressed.add('KeyG');
    for (let i = 0; i < 42; i++) {
      stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
      rawInput.keysJustPressed.clear();
    }
    assert.equal(sim.player.hasWarningBanner, true, 'Player should pick up warning box even while holding Black Sword');
    assert.equal(sim.player.hasSword, true, 'Picking up warning box must keep Black Sword');

    // Clear input, then tap KeyG to throw carried warning box first
    rawInput.keysHeld.clear();
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

    rawInput.keysHeld.add('KeyG');
    rawInput.keysJustPressed.add('KeyG');
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    rawInput.keysHeld.clear();
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

    assert.equal(sim.player.hasWarningBanner, false, 'Carried warning box must be thrown first');
    assert.equal(sim.player.hasSword, true, 'Black Sword must still remain equipped after throwing warning box');
    assert.equal(sim.world.warningEntities[0].status, 'thrown');
    assert.equal(sim.cursor.droppedSwords.length, 0, 'Sword must NOT be thrown while carrying warning box');

    // Now hold & release KeyG (>= 0.20s) -> sword is thrown second
    rawInput.keysHeld.add('KeyG');
    rawInput.keysJustPressed.add('KeyG');
    for (let i = 0; i < 14; i++) {
      stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
      rawInput.keysJustPressed.clear();
    }
    rawInput.keysHeld.clear();
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

    assert.equal(sim.player.hasSword, false, 'Subsequent throw throws the Black Sword');
    assert.equal(sim.cursor.droppedSwords.length, 1);
  }

  // 2) Carried Triangle + Black Sword via Attack-Throw (allowAttackThrow = true, KeyF >= 0.20s)
  {
    const sim = createSimulationState(1420, 780);
    openAmazingStore(sim.world);
    const warnR = sim.world.browser.warningBoxRect;
    positionStickmanOnY(sim.player, warnR.x + 18, warnR.y);
    sim.player.grounded = true;
    sim.player.groundY = warnR.y;
    sim.player.insideWindowId = 'browser';
    sim.player.hasSword = true;

    const rawInput = createRawInputSnapshot();
    rawInput.keysHeld.add('KeyG');
    rawInput.keysJustPressed.add('KeyG');
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    rawInput.keysHeld.clear();
    for (let i = 0; i < 16; i++) {
      stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    }
    assert.equal(sim.player.hasWarningBanner, true);
    assert.equal(sim.player.hasSword, true);

    // Hold & release Attack (KeyF) >= 0.20s with allowAttackThrow = true -> throws carried triangle FIRST, keeps sword!
    rawInput.keysHeld.add('KeyF');
    rawInput.keysJustPressed.add('KeyF');
    for (let i = 0; i < 14; i++) {
      stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
      rawInput.keysJustPressed.clear();
    }
    rawInput.keysHeld.clear();
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

    assert.equal(sim.player.hasWarningBanner, false, 'Attack-throw must throw carried triangle first');
    assert.equal(sim.player.hasSword, true, 'Black Sword must stay kept after throwing triangle via Attack-throw');
    assert.equal(sim.cursor.droppedSwords.length, 0);
  }

  // 3) Carried Secret Brush + Black Sword via Grab/Throw (KeyG)
  {
    const sim = createSimulationState(1420, 780);
    openAmazingStore(sim.world);
    const brush = sim.world.browser.secretBrush;
    const newLine = sim.world.browser.contentTextLines.find((l) => l.isNewHeader)!;
    const dockCx = brush.dockRect.x + brush.dockRect.width * 0.5;
    positionStickmanOnY(sim.player, dockCx - 22, newLine.lineY - 6);
    sim.player.grounded = false;
    sim.player.standingSurface = null;
    sim.player.insideWindowId = 'browser';
    sim.player.hasSword = true;

    const rawInput = createRawInputSnapshot();
    for (let i = 0; i < 15; i++) {
      stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    }

    rawInput.keysHeld.add('KeyG');
    rawInput.keysJustPressed.add('KeyG');
    for (let i = 0; i < 16; i++) {
      stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
      rawInput.keysJustPressed.clear();
    }
    rawInput.keysHeld.clear();
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    assert.equal(sim.player.hasBrush, true, 'Player should pick up secret brush while having Black Sword');
    assert.equal(sim.player.hasSword, true);

    // Throw via KeyG -> throws brush first, keeps sword
    rawInput.keysHeld.add('KeyG');
    rawInput.keysJustPressed.add('KeyG');
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    rawInput.keysHeld.clear();
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

    assert.equal(sim.player.hasBrush, false, 'Carried secret brush must be thrown first');
    assert.equal(sim.player.hasSword, true, 'Black Sword must remain after throwing secret brush');
    assert.equal(sim.cursor.droppedSwords.length, 0);
  }
});

test('Shattered warning pieces stay strictly above taskbar across rotation and react physically to players walking into them', () => {
  const sim = createSimulationState(1420, 780);
  const floorY = sim.world.height - sim.world.taskbarHeight;
  openAmazingStore(sim.world);
  const warnR = sim.world.browser.warningBoxRect;
  positionStickmanOnY(sim.player, warnR.x + warnR.width * 0.55, warnR.y);
  sim.player.grounded = true;
  sim.player.groundY = warnR.y;
  sim.player.insideWindowId = 'browser';

  const rawInput = createRawInputSnapshot();
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  for (let i = 0; i < 42; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
  }
  assert.equal(sim.player.hasWarningBanner, true);
  rawInput.keysHeld.clear();
  closeAppFromStickman(sim.world, 'browser');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

  // Move right near the desktop right wall so the thrown warning box shatters low near the taskbar
  positionStickmanOnY(sim.player, sim.world.width - 140, floorY);
  sim.player.grounded = true;
  sim.player.groundY = floorY;
  sim.player.insideWindowId = null;
  sim.player.facing = 1;
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();

  let maxBottomOverlap = -Infinity;
  for (let i = 0; i < 120; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    const broken = sim.world.warningEntities[0];
    if (broken?.status === 'broken') {
      for (const piece of broken.pieces) {
        const ext = getRotatedPieceExtents(piece);
        maxBottomOverlap = Math.max(maxBottomOverlap, piece.y + ext.maxDy - floorY);
      }
    }
  }

  const broken = sim.world.warningEntities[0];
  assert.equal(broken.status, 'broken', 'Warning box must shatter on wall impact');
  assert.ok(maxBottomOverlap <= 0.5, `Shattered piece corners must NEVER cross into taskbar (overlap=${maxBottomOverlap})`);

  // Pick a settled desktop piece and walk right through it -> piece must get physically nudged/pushed
  const targetPiece = broken.pieces.find((p) => p.grounded && !p.insideWindowId)!;
  assert.ok(targetPiece, 'Expected at least one grounded desktop piece');
  const initialPieceX = targetPiece.x;
  positionStickmanOnY(sim.player, targetPiece.x - 42, floorY);
  sim.player.grounded = true;
  sim.player.groundY = floorY;
  sim.player.facing = 1;
  sim.player.insideWindowId = null;

  rawInput.keysHeld.add('KeyD');
  let sawPieceImpulse = false;
  for (let i = 0; i < 30; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    if (Math.abs(targetPiece.vx) > 40 || Math.abs(targetPiece.rotVel) > 0.5) {
      sawPieceImpulse = true;
    }
    const ext = getRotatedPieceExtents(targetPiece);
    assert.ok(targetPiece.y + ext.maxDy <= floorY + 0.5, 'Pushed piece must stay strictly above taskbar');
  }
  rawInput.keysHeld.clear();

  assert.equal(sawPieceImpulse, true, 'Walking into broken piece must impart physical velocity and spin');
  assert.ok(Math.abs(targetPiece.x - initialPieceX) > 4, 'Walking into broken piece must physically move it');
});

test('Frameless dismiss label uses crouch interact animation and cleanly dismisses intact docked & world warning boxes', () => {
  // 1) Docked Amazing Store warning box dismiss via crouch interact (KeyE)
  {
    const sim = createSimulationState(1420, 780);
    openAmazingStore(sim.world);
    const warnR = sim.world.browser.warningBoxRect;
    const localD = getWarningDismissLocalRect(warnR.width, warnR.height);
    const dismissCenterX = warnR.x + warnR.width * 0.5 + localD.x + localD.width * 0.5;
    const standY = warnR.y + warnR.height;
    positionStickmanOnY(sim.player, dismissCenterX - 6, standY);
    sim.player.grounded = true;
    sim.player.groundY = standY;
    sim.player.insideWindowId = 'browser';

    const hl = getHighlightedInteractTarget(sim.world, sim.player);
    assert.equal(hl?.kind, 'warningDismiss', 'Standing next to bottom-right dismiss text must highlight warningDismiss');
    assert.equal(hl?.warningDismissSource, 'dock');

    const prePelvisY = sim.player.points.pelvis.y;
    const rawInput = createRawInputSnapshot();
    rawInput.keysHeld.add('KeyE');
    rawInput.keysJustPressed.add('KeyE');
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    rawInput.keysHeld.clear();

    assert.equal(sim.player.interactReach?.targetKind, 'warningDismiss');
    assert.equal(sim.player.interactReach?.limb, 'hand', 'Dismissing must use hand crouch reach');

    let maxDrop = 0;
    for (let i = 0; i < 24; i++) {
      stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
      maxDrop = Math.max(maxDrop, sim.player.points.pelvis.y - prePelvisY);
    }
    assert.ok(maxDrop >= 3.0, `Interacting with dismiss must crouch smoothly (drop=${maxDrop})`);
    assert.equal(sim.world.browser.warningBanner.status, 'detached', 'Docked warning box should dismiss cleanly');
  }

  // 2) Loose grounded world warning box dismiss via crouch interact
  {
    const sim = createSimulationState(1420, 780);
    const floorY = sim.world.height - sim.world.taskbarHeight;
    sim.world.warningEntities.push({
      id: 99,
      status: 'thrown',
      carrierId: null,
      carriedPart: 'banner',
      triangleDetached: false,
      x: 560,
      y: floorY - 30,
      width: 260,
      height: 60,
      vx: 0,
      vy: 0,
      angle: 0,
      grounded: true,
      flightTime: 1.0,
      insideWindowId: null,
      justPickedThisPress: false,
      grabHoldTime: 0,
      grabHoldSource: null,
      grabHoldPart: null,
      throwArmed: false,
      throwHoldTime: 0,
      throwDirX: 1,
      throwDirY: 0,
      cursorHitCooldown: 0,
      version: 1,
      pieces: [],
    });
    const dismissR = getWarningBannerDismissWorldRect(sim.world.warningEntities[0]);
    positionStickmanOnY(sim.player, dismissR.x + dismissR.width * 0.5 - 6, floorY);
    sim.player.grounded = true;
    sim.player.groundY = floorY;
    sim.player.insideWindowId = null;

    const rawInput = createRawInputSnapshot();
    rawInput.keysHeld.add('KeyE');
    rawInput.keysJustPressed.add('KeyE');
    for (let i = 0; i < 24; i++) {
      stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
      rawInput.keysJustPressed.clear();
      rawInput.keysHeld.clear();
    }
    assert.equal(sim.world.warningEntities.length, 0, 'Grounded world warning box must dismiss cleanly');
  }
});

test('Pressing dismiss after shatter removes ONLY the specific fragment containing dismiss via crouch animation', () => {
  const sim = createSimulationState(1420, 780);
  const floorY = sim.world.height - sim.world.taskbarHeight;
  openAmazingStore(sim.world);
  const warnR = sim.world.browser.warningBoxRect;
  positionStickmanOnY(sim.player, warnR.x + warnR.width * 0.55, warnR.y);
  sim.player.grounded = true;
  sim.player.groundY = warnR.y;
  sim.player.insideWindowId = 'browser';

  const rawInput = createRawInputSnapshot();
  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  for (let i = 0; i < 42; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
  }
  rawInput.keysHeld.clear();
  closeAppFromStickman(sim.world, 'browser');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

  positionStickmanOnY(sim.player, sim.world.width - 140, floorY);
  sim.player.grounded = true;
  sim.player.groundY = floorY;
  sim.player.insideWindowId = null;
  sim.player.facing = 1;
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);

  rawInput.keysHeld.add('KeyG');
  rawInput.keysJustPressed.add('KeyG');
  stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  rawInput.keysJustPressed.clear();
  rawInput.keysHeld.clear();

  for (let i = 0; i < 120; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }

  const broken = sim.world.warningEntities[0];
  assert.equal(broken.status, 'broken');
  assert.equal(broken.pieces.length, 8);
  const dismissPieces = broken.pieces.filter((p) => p.hasDismissLabel);
  assert.equal(dismissPieces.length, 1, 'Exactly 1 shattered fragment must carry the dismiss label');
  const dismissPiece = dismissPieces[0];
  const dismissWorldR = getWarningPieceDismissWorldRect(dismissPiece)!;
  assert.ok(dismissWorldR, 'Dismiss piece must yield a valid world-space hit rect');

  // Verify a non-dismiss fragment does NOT expose warningDismiss target
  const otherPiece = broken.pieces.find((p) => !p.hasDismissLabel && Math.abs(p.x - dismissPiece.x) > 55);
  if (otherPiece) {
    positionStickmanOnY(sim.player, otherPiece.x, floorY);
    sim.player.grounded = true;
    sim.player.groundY = floorY;
    const otherHl = getHighlightedInteractTarget(sim.world, sim.player);
    assert.notEqual(otherHl?.kind, 'warningDismiss', 'Non-dismiss fragments must NOT trigger warningDismiss');
  }

  // Stand right next to the dismiss-bearing fragment and press Interact (KeyE)
  positionStickmanOnY(sim.player, dismissWorldR.x + dismissWorldR.width * 0.5 - 6, floorY);
  sim.player.grounded = true;
  sim.player.groundY = floorY;
  sim.player.insideWindowId = dismissPiece.insideWindowId;

  const hl = getHighlightedInteractTarget(sim.world, sim.player);
  assert.equal(hl?.kind, 'warningDismiss');
  assert.equal(hl?.warningDismissSource, 'piece');

  const prePelvisY = sim.player.points.pelvis.y;
  rawInput.keysHeld.add('KeyE');
  rawInput.keysJustPressed.add('KeyE');
  let maxDrop = 0;
  for (let i = 0; i < 24; i++) {
    stepSimulationFrame(sim, FIXED_PHYSICS_DT, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
    rawInput.keysJustPressed.clear();
    rawInput.keysHeld.clear();
    maxDrop = Math.max(maxDrop, sim.player.points.pelvis.y - prePelvisY);
  }

  assert.ok(maxDrop >= 3.0, `Dismissing broken fragment must crouch smoothly (drop=${maxDrop})`);
  assert.equal(sim.world.warningEntities.length, 0, 'Pressing dismiss on broken warning must clear all shattered fragments of that warning instance');
  assert.ok(sim.world.dissolveSquares.length > 0, 'Dismissing broken warning must emit square dissolve particles');
});



