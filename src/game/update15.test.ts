import test from 'node:test';
import assert from 'node:assert/strict';
import { getBrowserSearchResults } from './browserContent';
import {
  addBrowserTab,
  closeAppFromStickman,
  getActiveBrowserTab,
  getHighlightedInteractTarget,
  handleBrowserPointClick,
  interactBrowserSearchBar,
  minimizeAppFromStickman,
  navigateBrowserPage,
  openAppFromStickman,
  submitBrowserSearch,
  triggerStickmanInteractions,
} from './desktopState';
import { createRawInputSnapshot } from './inputController';
import {
  DEFAULT_NOTEPAD_SENTENCES,
  setNotepadSentences,
  stepNotepadLetterPhysics,
  tryPlaceCarriedLetterInSearchBar,
} from './notepadLetters';
import { DEFAULT_CONTROL_BINDINGS } from './settings';
import { createSimulationState, stepSimulationFrame } from './simulationEngine';
import { InputState } from './types';

function makeIdleInput(): InputState {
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
  const rawInput = createRawInputSnapshot();
  stepSimulationFrame(sim, dt, 'playing', 'orange', rawInput, DEFAULT_CONTROL_BINDINGS, true, false, false);
}

function moveStickmanToPoint(
  st: ReturnType<typeof createSimulationState>['player'],
  targetX: number,
  targetY: number
): void {
  const curX = st.points.pelvis.x;
  const curY = st.points.pelvis.y;
  const dx = targetX - curX;
  const dy = targetY - curY;
  for (const pt of Object.values(st.points)) {
    pt.x += dx;
    pt.prevX = pt.x;
    pt.y += dy;
    pt.prevY = pt.y;
  }
}

test('Notepad contains normal sentences and every individual letter is grab-able via pickThrow', () => {
  const sim = createSimulationState(1440, 900);
  const world = sim.world;

  assert.ok(world.notepad.sentences.length >= 2);
  assert.deepEqual(world.notepad.sentences, DEFAULT_NOTEPAD_SENTENCES);

  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 45; i++) {
    stepSim(sim, 1 / 60);
  }

  // Verify Notepad letters can spell Freedom (case-sensitive 'F' and 'r','e','e','d','o','m')
  const neededChars = ['F', 'r', 'e', 'e', 'd', 'o', 'm'];
  const dockedPool = [...world.notepad.letters];
  for (const ch of neededChars) {
    const idx = dockedPool.findIndex((l) => l.char === ch && l.status === 'docked');
    assert.ok(idx !== -1, `Expected docked Notepad letter '${ch}' to exist`);
    dockedPool.splice(idx, 1);
  }

  // Move Orange next to letter 'F' inside Notepad and press KeyG (pickThrow)
  const fLetter = world.notepad.letters.find((l) => l.char === 'F' && l.status === 'docked')!;
  moveStickmanToPoint(sim.player, fLetter.x, fLetter.y + 8);
  sim.player.insideWindowId = 'notepad';

  // Quick tap of KeyG must NOT pull a docked Notepad letter immediately
  const tapRaw = createRawInputSnapshot();
  tapRaw.keysJustPressed.add('KeyG');
  stepSimulationFrame(
    sim,
    1 / 60,
    'playing',
    'orange',
    tapRaw,
    DEFAULT_CONTROL_BINDINGS,
    true,
    false,
    false
  );
  assert.equal(sim.player.letterPickupReach ?? null, null);
  assert.equal(sim.player.hasLetter, false);

  // Moderate short hold (~0.20s) pulls the docked letter from Notepad cleanly
  for (let i = 0; i < 15 && !sim.player.letterPickupReach?.active; i++) {
    const holdRaw = createRawInputSnapshot();
    if (i === 0) holdRaw.keysJustPressed.add('KeyG');
    holdRaw.keysHeld.add('KeyG');
    stepSimulationFrame(
      sim,
      1 / 60,
      'playing',
      'orange',
      holdRaw,
      DEFAULT_CONTROL_BINDINGS,
      true,
      false,
      false
    );
  }
  assert.equal(sim.player.letterPickupReach?.active, true);
  assert.equal(sim.player.letterPickupReach?.letterId, fLetter.id);

  // Advance simulation frames cleanly to finish the hand-reach pickup animation
  for (let i = 0; i < 20 && !sim.player.hasLetter; i++) {
    stepSim(sim, 1 / 60);
  }

  assert.equal(sim.player.hasLetter, true);
  assert.equal(sim.player.carriedLetterId, fLetter.id);
  assert.equal(sim.player.carriedLetterChar, 'F');
  assert.equal(fLetter.status, 'carried');
  assert.equal(fLetter.carrierId, 'player');
});

test('Notepad sentences can be updated cleanly via setNotepadSentences', () => {
  const sim = createSimulationState(1440, 900);
  openAppFromStickman(sim.world, 'notepad');
  setNotepadSentences(sim.world, ['Fresh air opens new horizons.']);
  assert.equal(sim.world.notepad.sentences.length, 1);
  assert.equal(sim.world.notepad.letters.some((l) => l.char === 'F'), true);
  assert.equal(sim.world.notepad.letters.some((l) => l.char === 'z'), true);
});

test('Carried letter can be thrown to another player who catches it cleanly', () => {
  const sim = createSimulationState(1440, 900);
  const world = sim.world;
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 30; i++) {
    stepSim(sim, 1 / 60);
  }

  const rLetter = world.notepad.letters.find((l) => l.char === 'r')!;
  rLetter.status = 'carried';
  rLetter.carrierId = sim.player.id;
  sim.player.hasLetter = true;
  sim.player.carriedLetterId = rLetter.id;
  sim.player.carriedLetterChar = rLetter.char;
  sim.player.insideWindowId = null;

  moveStickmanToPoint(sim.player, 320, 620);
  moveStickmanToPoint(sim.redPlayer, 430, 620);
  sim.player.facing = 1;
  sim.redPlayer.insideWindowId = null;

  const actors = [sim.player, sim.redPlayer, sim.partner];

  // Press & release pick/throw aimed toward Red player
  stepNotepadLetterPhysics(
    world,
    actors,
    sim.player,
    { pressed: true, rawHeld: true, aimX: 1, aimY: -0.2 },
    true,
    1 / 60
  );
  const throwEv = stepNotepadLetterPhysics(
    world,
    actors,
    sim.player,
    { pressed: false, rawHeld: false, aimX: 1, aimY: -0.2 },
    true,
    1 / 60
  );

  assert.equal(throwEv.threwLetter, true);
  assert.equal(sim.player.hasLetter, false);
  assert.equal(rLetter.status, 'thrown');

  let caughtByRed = false;
  for (let i = 0; i < 45; i++) {
    const ev = stepNotepadLetterPhysics(
      world,
      actors,
      sim.player,
      { pressed: false, rawHeld: false, aimX: 0, aimY: 0 },
      true,
      1 / 60
    );
    if (ev.caughtLetter && sim.redPlayer.hasLetter) {
      caughtByRed = true;
      break;
    }
  }

  assert.equal(caughtByRed, true, 'Red stickman must catch the thrown letter mid-air');
  assert.equal(sim.redPlayer.carriedLetterId, rLetter.id);
  assert.equal(sim.redPlayer.carriedLetterChar, 'r');
});

test('Auto-typing is completely removed and carried/thrown letters assemble Freedom into search bar + go results view', () => {
  const sim = createSimulationState(1440, 900);
  const world = sim.world;
  openAppFromStickman(world, 'notepad');
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 45; i++) {
    stepSim(sim, 1 / 60);
  }

  const bState = world.browser;
  // Clicking/focusing search bar or pressing Interact while empty never auto-types 'stickos'
  handleBrowserPointClick(
    world,
    bState.searchBarRect.x + bState.searchBarRect.width * 0.5,
    bState.searchBarRect.y + bState.searchBarRect.height * 0.5
  );
  assert.equal(bState.searchFocused, true);
  assert.equal(bState.searchQuery, '');

  interactBrowserSearchBar(world);
  assert.equal(bState.searchQuery, '');
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  // Empty go click / submit does not autofill or navigate
  assert.equal(submitBrowserSearch(world), null);
  assert.equal(bState.searchQuery, '');
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');

  // Place first 6 letters of "Freedom" via stickman Interact at the search bar, and throw final 'm' directly into searchBarRect
  const word = ['F', 'r', 'e', 'e', 'd', 'o', 'm'];
  const usedIds = new Set<number>();
  const actors = [sim.player, sim.redPlayer, sim.partner];

  for (let idx = 0; idx < word.length; idx++) {
    const ch = word[idx];
    const letter = world.notepad.letters.find(
      (l) => l.char === ch && l.status === 'docked' && !usedIds.has(l.id)
    )!;
    assert.ok(letter);
    usedIds.add(letter.id);

    letter.status = 'carried';
    letter.carrierId = sim.player.id;
    sim.player.hasLetter = true;
    sim.player.carriedLetterId = letter.id;
    sim.player.carriedLetterChar = letter.char;
    sim.player.insideWindowId = 'browser';

    if (idx < word.length - 1) {
      // Position stickman near searchBarRect and trigger Interact via executeInteractTarget / KeyE
      const sr = bState.searchBarRect;
      moveStickmanToPoint(sim.player, sr.x + sr.width * 0.5, sr.y + sr.height * 0.5 + 14);
      const hl = getHighlightedInteractTarget(world, sim.player);
      assert.equal(hl?.kind, 'browserSearch');

      const interactRaw = createRawInputSnapshot();
      interactRaw.keysJustPressed.add('KeyE');
      stepSimulationFrame(
        sim,
        1 / 60,
        'playing',
        'orange',
        interactRaw,
        DEFAULT_CONTROL_BINDINGS,
        true,
        false,
        false
      );
      for (let stepIdx = 0; stepIdx < 20 && sim.player.hasLetter; stepIdx++) {
        stepSim(sim, 1 / 60);
      }
      assert.equal(sim.player.hasLetter, false, 'Carried letter should be placed into search bar via Interact');
    } else {
      // Throw final 'm' directly into the search bar box
      const sr = bState.searchBarRect;
      moveStickmanToPoint(sim.player, sr.x - 45, sr.y + sr.height * 0.5 + 24);
      sim.player.facing = 1;
      stepNotepadLetterPhysics(
        world,
        actors,
        sim.player,
        { pressed: true, rawHeld: true, aimX: 1, aimY: -0.15 },
        true,
        1 / 60
      );
      stepNotepadLetterPhysics(
        world,
        actors,
        sim.player,
        { pressed: false, rawHeld: false, aimX: 1, aimY: -0.15 },
        true,
        1 / 60
      );
      let placedFinal = false;
      for (let f = 0; f < 30 && !placedFinal; f++) {
        const ev = stepNotepadLetterPhysics(
          world,
          actors,
          sim.player,
          { pressed: false, rawHeld: false, aimX: 0, aimY: 0 },
          true,
          1 / 60
        );
        if (ev.placedLetter) placedFinal = true;
      }
      assert.equal(placedFinal, true, 'Thrown letter entering searchBarRect should place automatically');
    }
  }

  assert.equal(bState.searchQuery, 'Freedom');

  // Click 'go' button -> Search Results view tailored to Freedom
  const goBtn = bState.searchSubmitRect;
  assert.equal(
    handleBrowserPointClick(world, goBtn.x + goBtn.width * 0.5, goBtn.y + goBtn.height * 0.5),
    true
  );
  const tab = getActiveBrowserTab(world);
  assert.equal(tab.pageKind, 'search');
  assert.equal(tab.url, 'https://search.stickos.local/?q=Freedom');

  const freedomResults = getBrowserSearchResults(bState.searchQuery);
  assert.equal(freedomResults.normalizedQuery, 'freedom');
  assert.ok(freedomResults.headline.includes('Freedom'));
  assert.equal(freedomResults.results.length, 3);

  // Also test dynamic search results view for another formed word (e.g. "open" and custom "bright")
  submitBrowserSearch(world, 'open');
  assert.equal(getBrowserSearchResults(bState.searchQuery).normalizedQuery, 'open');
  assert.equal(getActiveBrowserTab(world).pageKind, 'search');

  submitBrowserSearch(world, 'bright');
  const brightResults = getBrowserSearchResults(bState.searchQuery);
  assert.equal(brightResults.normalizedQuery, 'bright');
  assert.ok(brightResults.headline.includes('bright'));
});

test('Browser Close (X) resets next open to first-time state, whereas Minimize keeps prior session state and refreshes', () => {
  const sim = createSimulationState(1440, 900);
  const world = sim.world;

  // First open: add 2nd tab, navigate to Freedom Search Results, scroll/modify state
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 40; i++) {
    stepSim(sim, 1 / 60);
  }
  addBrowserTab(world, 'content');
  assert.equal(world.browser.tabs.length, 2);
  world.browser.scrollbar.scrollOffset = 48;
  world.browser.searchQuery = 'Freedom';
  submitBrowserSearch(world, 'Freedom');
  assert.equal(getActiveBrowserTab(world).pageKind, 'search');

  // 1. Minimize -> Reopen preserves session state AND runs automatic refresh
  assert.equal(minimizeAppFromStickman(world, 'browser'), true);
  for (let i = 0; i < 20; i++) {
    stepSim(sim, 1 / 60);
  }
  assert.equal(world.browser.pendingFreshReset, false);

  assert.equal(openAppFromStickman(world, 'browser'), true);
  assert.equal(world.browser.tabs.length, 2, 'Minimize -> Restore must preserve tabs');
  assert.equal(world.browser.searchQuery, 'Freedom', 'Minimize -> Restore must preserve search query');
  assert.equal(getActiveBrowserTab(world).pageKind, 'search', 'Minimize -> Restore must preserve active page');
  assert.ok(world.browser.refreshTimer > 0, 'Minimize -> Restore must keep automatic refresh behavior');

  for (let i = 0; i < 40; i++) {
    stepSim(sim, 1 / 60);
  }

  // 2. Close (X) -> Reopen resets Browser back to first-time game start state
  assert.equal(closeAppFromStickman(world, 'browser'), true);
  assert.equal(world.browser.pendingFreshReset, true);
  for (let i = 0; i < 25; i++) {
    stepSim(sim, 1 / 60);
  }

  assert.equal(openAppFromStickman(world, 'browser'), true);
  assert.equal(world.browser.pendingFreshReset, false);
  assert.equal(world.browser.tabs.length, 1, 'Close (X) -> Reopen must reset to single first-time tab');
  assert.equal(world.browser.activeTabId, 1);
  assert.equal(world.browser.nextTabId, 2);
  assert.equal(getActiveBrowserTab(world).pageKind, 'newtab');
  assert.equal(world.browser.searchQuery, '');
  assert.equal(world.browser.scrollbar.scrollOffset, 0);
  assert.ok(world.browser.refreshTimer > 0);
});

test('Throwing a letter extends the throwing arm and hand directly along the letter throw trajectory (even after throwing sword elsewhere)', () => {
  const sim = createSimulationState(1440, 900);
  const world = sim.world;
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 30; i++) {
    stepSim(sim, 1 / 60);
  }

  // Case 1: Suppose swordThrowAimX/Y previously pointed RIGHT (+1, 0), while player throws a letter LEFT-UP (-0.85, -0.52)
  sim.player.swordThrowAimX = 1;
  sim.player.swordThrowAimY = 0;
  sim.player.swordThrowAnimTimer = 0;

  const letterA = world.notepad.letters.find((l) => l.char === 'F')!;
  letterA.status = 'carried';
  letterA.carrierId = sim.player.id;
  sim.player.hasLetter = true;
  sim.player.carriedLetterId = letterA.id;
  sim.player.carriedLetterChar = letterA.char;
  sim.player.facing = -1;
  sim.player.insideWindowId = null;
  moveStickmanToPoint(sim.player, 620, 620);

  const actors = [sim.player, sim.redPlayer, sim.partner];
  stepNotepadLetterPhysics(
    world,
    actors,
    sim.player,
    { pressed: true, rawHeld: true, aimX: -0.85, aimY: -0.52 },
    true,
    1 / 60
  );
  const evLeftUp = stepNotepadLetterPhysics(
    world,
    actors,
    sim.player,
    { pressed: false, rawHeld: false, aimX: -0.85, aimY: -0.52 },
    true,
    1 / 60
  );
  assert.equal(evLeftUp.threwLetter, true);
  assert.ok((sim.player.letterThrowAnimTimer ?? 0) > 0.2);

  // Advance a few physics frames so follow-through IK drives lHand along (-0.85, -0.52)
  for (let i = 0; i < 4; i++) {
    stepSim(sim, 1 / 60);
  }

  const neck1 = sim.player.points.neck;
  const lHand = sim.player.points.lHand;
  const dx1 = lHand.x - neck1.x;
  const dy1 = lHand.y - neck1.y;
  const len1 = Math.hypot(dx1, dy1);
  assert.ok(len1 > 16, `Expected throwing arm to extend outward, got len=${len1.toFixed(2)}`);
  const dirMag1 = Math.hypot(-0.85, -0.52);
  const dot1 = (dx1 / len1) * (-0.85 / dirMag1) + (dy1 / len1) * (-0.52 / dirMag1);
  assert.ok(dot1 > 0.85, `Expected left arm to align with left-up throw direction, got dot=${dot1.toFixed(3)}`);

  // Case 2: Aim and throw straight UP (0, -1) -> throwing hand must extend straight upward above neck
  const letterB = world.notepad.letters.find((l) => l.char === 'o')!;
  letterB.status = 'carried';
  letterB.carrierId = sim.player.id;
  sim.player.hasLetter = true;
  sim.player.carriedLetterId = letterB.id;
  sim.player.carriedLetterChar = letterB.char;
  sim.player.facing = 1;
  sim.player.swordThrowAimX = 1;
  sim.player.swordThrowAimY = 0;

  // Hold throw with Up aim until letterThrowAiming engages, then release
  stepNotepadLetterPhysics(
    world,
    actors,
    sim.player,
    { pressed: true, rawHeld: true, aimX: 0, aimY: -1 },
    true,
    1 / 60
  );
  for (let i = 0; i < 12; i++) {
    stepNotepadLetterPhysics(
      world,
      actors,
      sim.player,
      { pressed: false, rawHeld: true, aimX: 0, aimY: -1 },
      true,
      1 / 60
    );
  }
  assert.equal(sim.player.letterThrowAiming, true);

  const evUp = stepNotepadLetterPhysics(
    world,
    actors,
    sim.player,
    { pressed: false, rawHeld: false, aimX: 0, aimY: -1 },
    true,
    1 / 60
  );
  assert.equal(evUp.threwLetter, true);

  for (let i = 0; i < 4; i++) {
    stepSim(sim, 1 / 60);
  }

  const neck2 = sim.player.points.neck;
  const rHand = sim.player.points.rHand;
  const dx2 = rHand.x - neck2.x;
  const dy2 = rHand.y - neck2.y;
  const len2 = Math.hypot(dx2, dy2);
  assert.ok(len2 > 16, `Expected upward throw arm extension, got len=${len2.toFixed(2)}`);
  const dotUp = (dy2 / len2) * -1;
  assert.ok(dotUp > 0.85, `Expected throwing hand to point straight upward on upward throw, got dot=${dotUp.toFixed(3)}`);
});

test('Holding both Sword and Letter strikes with Sword on tap and throws Letter first on hold while keeping Sword', () => {
  for (const allowAttackThrow of [true, false]) {
    const sim = createSimulationState(1440, 900);
    const world = sim.world;
    openAppFromStickman(world, 'notepad');
    for (let i = 0; i < 30; i++) stepSim(sim, 1 / 60);

    const letter = world.notepad.letters.find((l) => l.char === 'F' && l.status === 'docked')!;
    assert.ok(letter);

    // Equip both Sword AND Notepad Letter simultaneously
    sim.player.hasSword = true;
    sim.player.facing = 1;
    sim.player.insideWindowId = null;
    moveStickmanToPoint(sim.player, 620, world.height - 44);

    letter.status = 'carried';
    letter.carrierId = sim.player.id;
    sim.player.hasLetter = true;
    sim.player.carriedLetterId = letter.id;
    sim.player.carriedLetterChar = letter.char;

    // 1. Tap-and-release Attack (KeyF for 2 frames < 0.20s): strikes with SWORD, keeps BOTH items
    const tapRaw = createRawInputSnapshot();
    tapRaw.keysJustPressed.add('KeyF');
    tapRaw.keysHeld.add('KeyF');
    stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', tapRaw, DEFAULT_CONTROL_BINDINGS, allowAttackThrow, false, false);
    tapRaw.keysJustPressed.clear();
    stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', tapRaw, DEFAULT_CONTROL_BINDINGS, allowAttackThrow, false, false);
    tapRaw.keysHeld.delete('KeyF');
    stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', tapRaw, DEFAULT_CONTROL_BINDINGS, allowAttackThrow, false, false);

    assert.ok(sim.player.swordSwingTimer > 0, `allowAttackThrow=${allowAttackThrow}: quick Attack tap must swing Sword`);
    assert.equal(sim.player.hasSword, true, 'Quick Attack tap must keep Sword');
    assert.equal(sim.player.hasLetter, true, 'Quick Attack tap must keep carried Letter');
    assert.equal(letter.status, 'carried');

    // During sword swing facing RIGHT, carried letter tracks off-hand (lHand) rather than sword hand (rHand)
    assert.ok(
      Math.hypot(letter.x - sim.player.points.lHand.x, letter.y - sim.player.points.lHand.y) < 3.5,
      'Carried letter must shift to off-hand during sword strike'
    );

    // Let sword swing cooldown clear
    for (let i = 0; i < 35; i++) stepSim(sim, 1 / 60);

    // 2. Hold-to-throw Attack (KeyF held 0.24s then released): throws LETTER first while keeping SWORD (when allowAttackThrow=true),
    //    or throws LETTER via KeyG when allowAttackThrow=false
    if (allowAttackThrow) {
      const holdAtkRaw = createRawInputSnapshot();
      holdAtkRaw.keysJustPressed.add('KeyF');
      holdAtkRaw.keysHeld.add('KeyF');
      for (let i = 0; i < 16; i++) {
        stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', holdAtkRaw, DEFAULT_CONTROL_BINDINGS, true, false, false);
        holdAtkRaw.keysJustPressed.clear();
      }
      assert.equal(sim.player.letterThrowAiming, true, 'Holding KeyF with both items must charge Letter aim');
      assert.equal(sim.player.swordThrowAiming, false, 'Holding KeyF with both items must NOT charge Sword aim yet');
      holdAtkRaw.keysHeld.delete('KeyF');
      stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', holdAtkRaw, DEFAULT_CONTROL_BINDINGS, true, false, false);

      assert.equal(sim.player.hasLetter, false, 'Releasing held KeyF must throw Letter first');
      assert.equal(letter.status, 'thrown');
      assert.equal(sim.player.hasSword, true, 'Throwing Letter first must keep Sword equipped in hand');
    } else {
      const grabThrowRaw = createRawInputSnapshot();
      grabThrowRaw.keysJustPressed.add('KeyG');
      grabThrowRaw.keysHeld.add('KeyG');
      for (let i = 0; i < 16; i++) {
        stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', grabThrowRaw, DEFAULT_CONTROL_BINDINGS, false, false, false);
        grabThrowRaw.keysJustPressed.clear();
      }
      assert.equal(sim.player.letterThrowAiming, true, 'Holding KeyG with both items must charge Letter aim');
      assert.equal(sim.player.swordThrowAiming, false);
      grabThrowRaw.keysHeld.delete('KeyG');
      stepSimulationFrame(sim, 1 / 60, 'playing', 'orange', grabThrowRaw, DEFAULT_CONTROL_BINDINGS, false, false, false);

      assert.equal(sim.player.hasLetter, false, 'KeyG release must throw Letter first');
      assert.equal(letter.status, 'thrown');
      assert.equal(sim.player.hasSword, true, 'Throwing Letter via KeyG must keep Sword equipped');
    }
  }
});

