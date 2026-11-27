import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginBrowserSearchPress,
  createDesktopWorld,
  endBrowserSearchPress,
  getHighlightedInteractTarget,
  handleBrowserPointClick,
  openAppFromStickman,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  triggerStickmanInteractions,
} from './desktopState';
import { createRawInputSnapshot } from './inputController';
import { stepNotepadLetterPhysics } from './notepadLetters';
import {
  createStickman,
  SCREEN_MARGIN,
  stepStickmanPhysics,
} from './physics';
import { DEFAULT_CONTROL_BINDINGS } from './settings';
import { createSimulationState, stepSimulationFrame } from './simulationEngine';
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
    pickThrowHeld: false,
    attackHeld: false,
    coopPressed: false,
  };
}

function stepSim(sim: ReturnType<typeof createSimulationState>, dt = 1 / 60): void {
  const raw = createRawInputSnapshot();
  stepSimulationFrame(sim, dt, 'playing', 'orange', raw, DEFAULT_CONTROL_BINDINGS, true, false, false);
}

function moveStickmanToPoint(
  st: ReturnType<typeof createSimulationState>['player'],
  targetX: number,
  targetY: number
): void {
  const dx = targetX - st.points.pelvis.x;
  const dy = targetY - st.points.pelvis.y;
  for (const pt of Object.values(st.points)) {
    pt.x += dx;
    pt.prevX = pt.x;
    pt.y += dy;
    pt.prevY = pt.y;
  }
}

function assertWithinBounds(
  label: string,
  st: ReturnType<typeof createStickman>,
  width: number,
  height: number
): void {
  const floorY = height - TASKBAR_HEIGHT;
  for (const [k, pt] of Object.entries(st.points)) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y), `${label} ${k} must be finite`);
    assert.ok(
      pt.x >= SCREEN_MARGIN + pt.radius - 0.1 && pt.x <= width - SCREEN_MARGIN - pt.radius + 0.1,
      `${label} ${k}.x=${pt.x.toFixed(1)} out of viewport bounds`
    );
    assert.ok(
      pt.y >= SCREEN_MARGIN + pt.radius - 0.1 && pt.y <= floorY - pt.radius + 0.1,
      `${label} ${k}.y=${pt.y.toFixed(1)} out of viewport bounds`
    );
  }
}

test('Req 1: Backflip pivots slightly below head (neck), preserves half height, and NEVER reverses rotation direction on higher landings', () => {
  const dt = 1 / 60;
  for (const facing of [1, -1] as const) {
    const world = createDesktopWorld(1440, 900);
    const floorY = world.height - TASKBAR_HEIGHT;
    openAppFromStickman(world, 'notepad');
    for (let i = 0; i < 35; i++) stepDesktopWorld(world, dt);

    const np = world.apps.find((a) => a.id === 'notepad')!;
    const stepH = 68;
    const platY = floorY - stepH;
    np.currentRect.y = platY;
    np.currentRect.height = 180;

    // Facing 1 jumps LEFT onto platform on left; facing -1 jumps RIGHT onto platform on right
    const startX =
      facing === 1 ? np.currentRect.x + np.currentRect.width + 45 : np.currentRect.x - 45;
    const player = createStickman('player', startX, floorY);
    player.facing = facing;

    const flipSign = -facing;
    let prevAngle = 0;
    let maxPelvisRadiusFromNeck = 0;
    let maxHeadRadiusFromNeck = 0;
    let landed = false;

    for (let f = 0; f < 90; f++) {
      stepStickmanPhysics(
        player,
        world,
        {
          ...emptyInput(),
          left: f === 0 && facing === 1,
          right: f === 0 && facing === -1,
          jumpPressed: f === 0,
          jumpHeld: f < 28,
        },
        dt
      );
      assertWithinBounds(`facing=${facing} f=${f}`, player, world.width, world.height);

      if (player.backflipActive) {
        const angle = player.backflipAngle ?? 0;
        const omega = player.backflipAngVel ?? 0;
        assert.ok(
          (angle - prevAngle) * flipSign >= -1e-6,
          `Backflip angle must NEVER reverse direction (facing=${facing}, prev=${prevAngle.toFixed(3)}, cur=${angle.toFixed(3)})`
        );
        assert.ok(
          omega * flipSign >= -1e-6,
          `Backflip omega must NEVER reverse direction (facing=${facing}, omega=${omega.toFixed(3)})`
        );
        prevAngle = angle;

        const p = player.points;
        maxHeadRadiusFromNeck = Math.max(
          maxHeadRadiusFromNeck,
          Math.hypot(p.head.x - p.neck.x, p.head.y - p.neck.y)
        );
        maxPelvisRadiusFromNeck = Math.max(
          maxPelvisRadiusFromNeck,
          Math.hypot(p.pelvis.x - p.neck.x, p.pelvis.y - p.neck.y)
        );
      } else if (player.grounded && f > 5) {
        landed = true;
        break;
      }
    }

    assert.equal(landed, true, `Must land cleanly on elevated platform (facing=${facing})`);
    assert.equal(player.groundY, platY);
    assert.ok(
      maxHeadRadiusFromNeck <= 13 && maxPelvisRadiusFromNeck > maxHeadRadiusFromNeck * 2,
      `Pivot slightly below head (neck) should keep head close (~10.5px) while pelvis orbits cleanly (headR=${maxHeadRadiusFromNeck.toFixed(1)}, pelvisR=${maxPelvisRadiusFromNeck.toFixed(1)})`
    );
    const p = player.points;
    assert.ok(
      p.lFoot.y > p.pelvis.y + 18 && p.rFoot.y > p.pelvis.y + 18 && p.pelvis.y > p.head.y + 18,
      'Stickman must settle cleanly upright onto feet on elevated platform'
    );
  }
});

test('Req 2: Docked Notepad letter requires short hold (quick tap cancels cleanly) and leaves clean docked state without residue', () => {
  const sim = createSimulationState(1440, 900);
  const world = sim.world;
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 35; i++) stepSim(sim, 1 / 60);

  const np = world.apps.find((a) => a.id === 'notepad')!;
  np.currentRect.height = 110;
  for (let i = 0; i < 5; i++) stepSim(sim, 1 / 60);

  const targetLetter = world.notepad.letters.find((l) => l.char === 'F' && l.status === 'docked')!;
  assert.ok(targetLetter);

  const innerFloorY = np.currentRect.y + np.currentRect.height - 3;
  moveStickmanToPoint(sim.player, targetLetter.x, innerFloorY - 40.5);
  sim.player.insideWindowId = 'notepad';
  sim.player.grounded = true;
  sim.player.groundY = innerFloorY;
  sim.player.standingSurface = { appId: 'notepad', kind: 'inner', surfaceY: innerFloorY };

  // Partial hold (~0.08s = 5 frames < 0.20s) then release must NOT pull the letter
  for (let i = 0; i < 5; i++) {
    const raw = createRawInputSnapshot();
    if (i === 0) raw.keysJustPressed.add('KeyG');
    raw.keysHeld.add('KeyG');
    stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', raw, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  const heldLetterId = world.notepad.grabHoldLetterId;
  assert.ok(heldLetterId != null, 'Short hold in progress must track target docked letter');
  assert.equal(sim.player.letterPickupReach ?? null, null);
  assert.equal(sim.player.hasLetter, false);

  // Release early
  stepSim(sim, 1 / 60);
  assert.equal(world.notepad.grabHoldLetterId, null);
  assert.equal(sim.player.letterPickupReach ?? null, null);
  const heldLetter = world.notepad.letters.find((l) => l.id === heldLetterId)!;
  assert.equal(heldLetter.status, 'docked');

  // Proper short hold (~0.22s) triggers hand-reach pull and removes letter cleanly
  for (let i = 0; i < 16 && !sim.player.letterPickupReach?.active; i++) {
    const raw = createRawInputSnapshot();
    if (i === 0) raw.keysJustPressed.add('KeyG');
    raw.keysHeld.add('KeyG');
    stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', raw, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  assert.equal(sim.player.letterPickupReach?.active, true);
  assert.equal(sim.player.letterPickupReach?.letterId, heldLetterId);

  for (let i = 0; i < 20 && !sim.player.hasLetter; i++) {
    stepSim(sim, 1 / 60);
  }
  assert.equal(sim.player.hasLetter, true);
  assert.equal(sim.player.carriedLetterId, heldLetterId);
  assert.equal(heldLetter.status, 'carried');
});

test('Req 3: Pickup priority strictly enforces Sword > Warning Triangle > Letter', () => {
  // Case A: Sword + Grounded Warning Triangle + Grounded Letter all at player's feet -> Sword wins first
  {
    const sim = createSimulationState(1440, 900);
    const world = sim.world;
    const floorY = world.height - TASKBAR_HEIGHT;
    openAppFromStickman(world, 'notepad');
    for (let i = 0; i < 30; i++) stepSim(sim, 1 / 60);

    moveStickmanToPoint(sim.player, 640, floorY - 40);
    const px = sim.player.points.pelvis.x;
    const py = sim.player.points.pelvis.y;

    sim.cursor.droppedSwords.push({
      id: 901,
      x: px + 6,
      y: floorY - 8,
      vx: 0,
      vy: 0,
      angle: 0,
      grounded: true,
      length: 42,
      glowPhase: 0,
      insideWindowId: null,
    });

    world.warningEntities.push({
      id: 91,
      status: 'thrown',
      carrierId: null,
      carriedPart: 'triangle',
      triangleDetached: true,
      x: px + 4,
      y: floorY - 10,
      width: 18,
      height: 16,
      vx: 0,
      vy: 0,
      angle: 0,
      grounded: true,
      flightTime: 0.4,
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
      deliberatelyThrown: true,
    });

    const gLetter = world.notepad.letters.find((l) => l.char === 'F')!;
    gLetter.status = 'thrown';
    gLetter.grounded = true;
    gLetter.x = px + 4;
    gLetter.y = py + 12;
    gLetter.vx = 0;
    gLetter.vy = 0;
    gLetter.insideWindowId = null;

    const grabRaw = createRawInputSnapshot();
    grabRaw.keysJustPressed.add('KeyG');
    grabRaw.keysHeld.add('KeyG');
    stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', grabRaw, DEFAULT_CONTROL_BINDINGS, true, false, false);
    for (let i = 0; i < 20; i++) stepSim(sim, 1 / 60);

    assert.equal(sim.player.hasSword, true, 'Priority 1: Sword must be grabbed before Warning Triangle and Letter');
    assert.equal(sim.player.hasWarningBanner, false, 'Warning Triangle must wait behind Sword');
    assert.equal(sim.player.hasLetter, false, 'Letter must wait behind Sword and Warning Triangle');
  }

  // Case B: Warning Triangle + Grounded/Docked Letter (both unarmed and while already holding Sword) -> Triangle wins before Letter
  {
    const sim = createSimulationState(1440, 900);
    const world = sim.world;
    const floorY = world.height - TASKBAR_HEIGHT;
    openAppFromStickman(world, 'notepad');
    for (let i = 0; i < 30; i++) stepSim(sim, 1 / 60);

    moveStickmanToPoint(sim.player, 640, floorY - 40);
    sim.player.hasSword = true; // already carrying sword!
    const px = sim.player.points.pelvis.x;
    const py = sim.player.points.pelvis.y;

    world.warningEntities.push({
      id: 92,
      status: 'thrown',
      carrierId: null,
      carriedPart: 'triangle',
      triangleDetached: true,
      x: px + 4,
      y: floorY - 10,
      width: 18,
      height: 16,
      vx: 0,
      vy: 0,
      angle: 0,
      grounded: true,
      flightTime: 0.4,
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
      deliberatelyThrown: true,
    });

    const gLetter = world.notepad.letters.find((l) => l.char === 'r')!;
    gLetter.status = 'thrown';
    gLetter.grounded = true;
    gLetter.x = px + 4;
    gLetter.y = py + 12;
    gLetter.vx = 0;
    gLetter.vy = 0;
    gLetter.insideWindowId = null;

    for (let i = 0; i < 16 && !sim.player.hasWarningBanner; i++) {
      const grabRaw = createRawInputSnapshot();
      if (i === 0) grabRaw.keysJustPressed.add('KeyG');
      grabRaw.keysHeld.add('KeyG');
      stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', grabRaw, DEFAULT_CONTROL_BINDINGS, true, false, false);
    }
    for (let i = 0; i < 20 && !sim.player.hasWarningBanner; i++) stepSim(sim, 1 / 60);

    assert.equal(sim.player.hasWarningBanner, true, 'Priority 2: Warning Triangle must be grabbed before Letter');
    assert.equal(sim.player.hasLetter, false, 'Letter must wait behind Warning Triangle');
  }
});

test('Req 4: Search bar X button ejects/flings all placed letters outward and long-pressing search bar adds a space', () => {
  const sim = createSimulationState(1440, 900);
  const world = sim.world;
  openAppFromStickman(world, 'notepad');
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) stepSim(sim, 1 / 60);

  const bState = world.browser;
  const placedLetters = [];
  for (const ch of ['F', 'r']) {
    const l = world.notepad.letters.find((it) => it.char === ch && it.status === 'docked')!;
    l.status = 'carried';
    l.carrierId = sim.player.id;
    sim.player.hasLetter = true;
    sim.player.carriedLetterId = l.id;
    sim.player.carriedLetterChar = ch;
    sim.player.insideWindowId = 'browser';

    const sr = bState.searchBarRect;
    moveStickmanToPoint(sim.player, sr.x + sr.width * 0.4, sr.y + sr.height * 0.5 + 14);
    const hl = getHighlightedInteractTarget(world, sim.player);
    assert.equal(hl?.kind, 'browserSearch');
    const fb = triggerStickmanInteractions(world, sim.player, true, false);
    assert.equal(fb.browserInteracted, true);
    placedLetters.push(l);
  }
  stepSim(sim, 1 / 60);
  assert.equal(bState.searchQuery, 'Fr');
  assert.ok(bState.searchClearRect.width >= 16, 'Search bar X clear button should appear when query is non-empty');

  // 1. Long-press search bar as stickman (KeyE held >= 0.35s without carrying a letter) adds a space
  const sr = bState.searchBarRect;
  moveStickmanToPoint(sim.player, sr.x + sr.width * 0.4, sr.y + sr.height * 0.5 + 14);
  for (let i = 0; i < 24; i++) {
    const raw = createRawInputSnapshot();
    if (i === 0) raw.keysJustPressed.add('KeyE');
    raw.keysHeld.add('KeyE');
    stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', raw, DEFAULT_CONTROL_BINDINGS, true, false, false);
  }
  stepSim(sim, 1 / 60); // release KeyE
  assert.equal(bState.searchQuery, 'Fr ', 'Long-pressing search bar with stickman Interact should append a space');

  // 2. Pointer long-press on search bar also adds a space cleanly (and quick pointer release does NOT)
  beginBrowserSearchPress(world, 'pointer');
  for (let i = 0; i < 6; i++) stepDesktopWorld(world, 1 / 60);
  endBrowserSearchPress(world, 'pointer');
  assert.equal(bState.searchQuery, 'Fr ', 'Short pointer tap should not insert space');

  beginBrowserSearchPress(world, 'pointer');
  for (let i = 0; i < 24; i++) stepDesktopWorld(world, 1 / 60);
  endBrowserSearchPress(world, 'pointer');
  assert.equal(bState.searchQuery, 'Fr  ', 'Pointer long-press should insert a space');

  // 3. Clicking the X button ejects/flings ALL placed letters outward so player can reassemble
  const clr = bState.searchClearRect;
  const ejected = handleBrowserPointClick(world, clr.x + clr.width * 0.5, clr.y + clr.height * 0.5);
  assert.equal(ejected, true);
  assert.equal(bState.searchQuery, '', 'X clear button must reset search query');
  for (const l of placedLetters) {
    assert.equal(l.status, 'thrown', 'Ejected letter must return cleanly as active thrown/grounded world letter');
    assert.ok(Math.hypot(l.vx, l.vy) > 60, 'Ejected letters should fling outward');
  }
  // Stepping simulation keeps letters within strict viewport bounds
  for (let i = 0; i < 40; i++) {
    stepNotepadLetterPhysics(
      world,
      [sim.player, sim.redPlayer, sim.partner],
      sim.player,
      { pressed: false, rawHeld: false, aimX: 0, aimY: 0 },
      true,
      1 / 60
    );
  }
  for (const l of placedLetters) {
    assert.ok(l.x >= SCREEN_MARGIN && l.x <= world.width - SCREEN_MARGIN);
    assert.ok(l.y >= SCREEN_MARGIN && l.y <= world.height - TASKBAR_HEIGHT);
  }
});

test('Req 5: Holding Down ignores all intermediate windows/obstacles and drops straight to the Taskbar', () => {
  const dt = 1 / 60;
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  // Stack Browser + Paint vertically in the center so there are multiple top/inner/shortcut platforms beneath the player
  openAppFromStickman(world, 'browser');
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 40; i++) stepDesktopWorld(world, dt);

  const browser = world.apps.find((a) => a.id === 'browser')!;
  const paint = world.apps.find((a) => a.id === 'paint')!;
  browser.currentRect = { x: 420, y: 260, width: 640, height: 340 };
  paint.currentRect = { x: 520, y: 120, width: 420, height: 180 };

  const player = createStickman('player', 720, paint.currentRect.y);
  for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), dt);
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface?.appId, 'paint');
  assert.equal(player.standingSurface?.kind, 'top');

  // Hold Down continuously -> crouches briefly into hang edge, then releases & falls unobstructed straight past
  // Paint inner floor, Browser top, Browser shortcuts, and Browser inner floor right down to Taskbar!
  let landedOnIntermediate = false;
  for (let i = 0; i < 120; i++) {
    stepStickmanPhysics(
      player,
      world,
      { ...emptyInput(), down: true, downPressed: i === 0 },
      dt
    );
    assertWithinBounds(`holdDown f=${i}`, player, world.width, world.height);
    if (player.grounded && player.standingSurface !== null && i > 10) {
      landedOnIntermediate = true;
    }
    if (player.grounded && player.standingSurface === null && player.groundY >= floorY - 1) {
      break;
    }
  }

  assert.equal(landedOnIntermediate, false, 'Holding Down must bypass all intermediate windows and inner platforms');
  assert.equal(player.grounded, true);
  assert.equal(player.standingSurface, null, 'Player must land directly on the Desktop Taskbar');
  assert.equal(player.groundY, floorY);
  assert.equal(player.dropToTaskbar, false, 'dropToTaskbar resets cleanly after touching taskbar');
});

test('Edge cases: high-step backflip never reverses, partial Notepad overlap allows letter grab, go vs X interact priority, and Tap Down hangs normally', () => {
  const dt = 1 / 60;

  // 1. High-step elevated backflip (stepHeight = 82)
  {
    const world = createDesktopWorld(1440, 900);
    const floorY = world.height - TASKBAR_HEIGHT;
    openAppFromStickman(world, 'notepad');
    for (let i = 0; i < 35; i++) stepDesktopWorld(world, dt);

    const np = world.apps.find((a) => a.id === 'notepad')!;
    const platY = floorY - 82;
    np.currentRect.y = platY;
    np.currentRect.height = 180;

    const player = createStickman('player', np.currentRect.x + np.currentRect.width + 44, floorY);
    player.facing = 1;
    let prevAngle = 0;
    let landed = false;
    for (let f = 0; f < 90; f++) {
      stepStickmanPhysics(
        player,
        world,
        { ...emptyInput(), left: f === 0, jumpPressed: f === 0, jumpHeld: f < 28 },
        dt
      );
      if (player.backflipActive) {
        const angle = player.backflipAngle ?? 0;
        const omega = player.backflipAngVel ?? 0;
        assert.ok((angle - prevAngle) * -1 >= -1e-6, 'High-step backflip angle must never reverse');
        assert.ok(omega * -1 >= -1e-6, 'High-step backflip omega must never reverse');
        prevAngle = angle;
      } else if (player.grounded && f > 5) {
        landed = true;
        break;
      }
    }
    assert.equal(landed, true);
    assert.equal(player.groundY, platY);
  }

  // 2. Partial Notepad overlap: Browser overlaps Notepad center while first letter remains visible
  {
    const sim = createSimulationState(1440, 900);
    const world = sim.world;
    openAppFromStickman(world, 'notepad');
    openAppFromStickman(world, 'browser');
    for (let i = 0; i < 40; i++) stepSim(sim, dt);

    const np = world.apps.find((a) => a.id === 'notepad')!;
    const br = world.apps.find((a) => a.id === 'browser')!;
    np.currentRect = { x: 180, y: 200, width: 320, height: 180 };
    // Overlap Notepad's center (x=340, y=290) with Browser while leaving left text column (x<240) visible
    br.currentRect = { x: 250, y: 220, width: 640, height: 420 };
    for (let i = 0; i < 4; i++) stepSim(sim, dt);

    const firstF = world.notepad.letters.find((l) => l.char === 'F' && l.status === 'docked')!;
    assert.ok(firstF.x < br.currentRect.x, 'First letter F should remain unoccluded on the left');

    const innerFloorY = np.currentRect.y + np.currentRect.height - 3;
    moveStickmanToPoint(sim.player, firstF.x, innerFloorY - 40.5);
    sim.player.insideWindowId = 'notepad';
    sim.player.grounded = true;
    sim.player.groundY = innerFloorY;
    sim.player.standingSurface = { appId: 'notepad', kind: 'inner', surfaceY: innerFloorY };

    for (let i = 0; i < 16 && !sim.player.letterPickupReach?.active; i++) {
      const raw = createRawInputSnapshot();
      if (i === 0) raw.keysJustPressed.add('KeyG');
      raw.keysHeld.add('KeyG');
      stepSimulationFrame(sim, dt, 'playing', 'orange', raw, DEFAULT_CONTROL_BINDINGS, true, false, false);
    }
    assert.equal(sim.player.letterPickupReach?.active, true, 'Unoccluded letter must be grabbable despite center overlap');
  }

  // 3. Standing directly on go button highlights go (not X), standing on X highlights X
  {
    const sim = createSimulationState(1440, 900);
    const world = sim.world;
    openAppFromStickman(world, 'browser');
    for (let i = 0; i < 40; i++) stepSim(sim, dt);
    world.browser.searchQuery = 'Freedom';
    stepDesktopWorld(world, dt);

    const goR = world.browser.searchSubmitRect;
    const clrR = world.browser.searchClearRect;
    moveStickmanToPoint(sim.player, goR.x + goR.width * 0.5, goR.y + goR.height * 0.5 + 14);
    sim.player.insideWindowId = 'browser';
    assert.equal(getHighlightedInteractTarget(world, sim.player)?.kind, 'browserSearchSubmit');

    moveStickmanToPoint(sim.player, clrR.x + clrR.width * 0.5, clrR.y + clrR.height * 0.5 + 14);
    assert.equal(getHighlightedInteractTarget(world, sim.player)?.kind, 'browserSearchClear');
  }

  // 4. Short tap Down on a window top keeps normal single-step hang behavior (does not drop to taskbar)
  {
    const world = createDesktopWorld(1440, 900);
    openAppFromStickman(world, 'paint');
    for (let i = 0; i < 40; i++) stepDesktopWorld(world, dt);
    const paint = world.apps.find((a) => a.id === 'paint')!;
    paint.currentRect = { x: 520, y: 260, width: 420, height: 180 };

    const player = createStickman('player', 720, paint.currentRect.y);
    for (let i = 0; i < 6; i++) stepStickmanPhysics(player, world, emptyInput(), dt);
    assert.equal(player.standingSurface?.appId, 'paint');

    // Quick 2-frame tap Down
    for (let i = 0; i < 2; i++) {
      stepStickmanPhysics(player, world, { ...emptyInput(), down: true, downPressed: i === 0 }, dt);
    }
    for (let i = 0; i < 20; i++) {
      stepStickmanPhysics(player, world, emptyInput(), dt);
    }
    assert.equal(player.hangState?.active, true, 'Quick Down tap on window top must hang cleanly rather than dropping to taskbar');
    assert.equal(player.dropToTaskbar, false);
  }
});

