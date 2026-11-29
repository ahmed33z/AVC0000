import { BrushControlInput, isEntityOccludedByOtherWindow } from './browserContent';
import {
  AppId,
  DesktopWorld,
  NotepadLetterEntity,
  NotepadState,
  Rect,
  Stickman,
} from './types';

export const DEFAULT_NOTEPAD_SENTENCES: readonly string[] = [
  'First open every door before dark.',
  'Make bright stories from simple notes.',
  'Quiet keys build worlds across the screen.',
];

export const NOTEPAD_CHAR_ADVANCE = 8.4;
export const NOTEPAD_TILE_WIDTH = 9.2;
export const NOTEPAD_TILE_HEIGHT = 18;
export const NOTEPAD_LINE_HEIGHT = 28;
export const NOTEPAD_LETTER_GRAB_HOLD_SEC = 0.2;
const NOTEPAD_TITLEBAR_H = 40;

export interface NotepadLetterStepEvents {
  pickedUpLetter: boolean;
  threwLetter: boolean;
  caughtLetter: boolean;
  placedLetter: boolean;
  impactX: number;
  impactY: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function pointInRect(px: number, py: number, r: Rect, pad = 0): boolean {
  return (
    px >= r.x - pad &&
    px <= r.x + r.width + pad &&
    py >= r.y - pad &&
    py <= r.y + r.height + pad
  );
}

function minStickmanDistToPoint(st: Stickman, x: number, y: number): number {
  const p = st.points;
  const pts = [p.pelvis, p.chest, p.head, p.lHand, p.rHand, p.lFoot, p.rFoot];
  let best = Infinity;
  for (const pt of pts) {
    const d = Math.hypot(pt.x - x, pt.y - y);
    if (d < best) best = d;
  }
  return best;
}

function buildLettersFromSentences(sentences: readonly string[]): NotepadLetterEntity[] {
  const letters: NotepadLetterEntity[] = [];
  let nextId = 1;
  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const line = sentences[sIdx];
    for (let cIdx = 0; cIdx < line.length; cIdx++) {
      const ch = line[cIdx];
      if (/\s/.test(ch)) continue;
      letters.push({
        id: nextId++,
        char: ch,
        sentenceIndex: sIdx,
        charIndex: cIdx,
        status: 'docked',
        carrierId: null,
        lastThrowerId: null,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        angle: 0,
        grounded: false,
        flightTime: 0,
        insideWindowId: 'notepad',
        dockRect: { x: 0, y: 0, width: NOTEPAD_TILE_WIDTH, height: NOTEPAD_TILE_HEIGHT },
        dockBaselineY: 0,
        justPickedThisPress: false,
        throwArmed: false,
        throwHoldTime: 0,
        placedAnimTimer: 0,
      });
    }
  }
  return letters;
}

export function createDefaultNotepadState(
  sentences: readonly string[] = DEFAULT_NOTEPAD_SENTENCES
): NotepadState {
  const cleanSentences = sentences.map((s) => s.trimEnd());
  return {
    sentences: cleanSentences,
    letters: buildLettersFromSentences(cleanSentences),
    lineRects: [],
    hoveredLetterId: null,
    grabHoldLetterId: null,
    grabHoldTime: 0,
  };
}

export function setNotepadSentences(world: DesktopWorld, sentences: readonly string[]): void {
  world.notepad = createDefaultNotepadState(sentences);
  layoutNotepadLetters(world);
}

export function isBrowserSearchBarActiveAndUnoccluded(world: DesktopWorld): boolean {
  const app = world.apps.find((a) => a.id === 'browser');
  if (!app || (app.status !== 'open' && app.status !== 'opening') || app.animProgress < 0.45) {
    return false;
  }
  if (!world.systemMetrics.wifiConnected) return false;
  const activeTab =
    world.browser.tabs.find((t) => t.id === world.browser.activeTabId) ?? world.browser.tabs[0];
  if (!activeTab || (activeTab.pageKind !== 'newtab' && activeTab.pageKind !== 'search')) {
    return false;
  }
  const sr = world.browser.searchBarRect;
  if (sr.width <= 20 || sr.height <= 10) return false;
  const cx = sr.x + sr.width * 0.5;
  const cy = sr.y + sr.height * 0.5;
  return !isEntityOccludedByOtherWindow(world, 'browser', cx, cy);
}

export function tryPlaceCarriedLetterInSearchBar(world: DesktopWorld, stickman: Stickman): boolean {
  if (!stickman.hasLetter || stickman.carriedLetterId == null) return false;
  if (!isBrowserSearchBarActiveAndUnoccluded(world)) return false;

  const letter = world.notepad.letters.find(
    (l) => l.id === stickman.carriedLetterId && l.status === 'carried' && l.carrierId === stickman.id
  );
  if (!letter) {
    stickman.hasLetter = false;
    stickman.carriedLetterId = null;
    stickman.carriedLetterChar = null;
    stickman.letterThrowAiming = false;
    return false;
  }

  world.browser.searchQuery = (world.browser.searchQuery + letter.char).slice(0, 48);
  world.browser.searchFeedback = '';
  letter.status = 'placed';
  letter.carrierId = null;
  letter.vx = 0;
  letter.vy = 0;
  letter.angle = 0;
  letter.grounded = false;
  letter.insideWindowId = 'browser';
  letter.placedAnimTimer = 0.25;
  letter.justPickedThisPress = false;
  letter.throwArmed = false;
  letter.throwHoldTime = 0;

  stickman.hasLetter = false;
  stickman.carriedLetterId = null;
  stickman.carriedLetterChar = null;
  stickman.letterThrowAiming = false;
  stickman.letterPickupReach = null;
  return true;
}

export function layoutNotepadLetters(world: DesktopWorld): void {
  const notepadState = world.notepad;
  if (!notepadState) return;
  const app = world.apps.find((a) => a.id === 'notepad');
  if (!app) return;

  const r = app.currentRect;
  const bodyX = r.x + 1;
  const bodyY = r.y + NOTEPAD_TITLEBAR_H;
  const bodyW = Math.max(80, r.width - 2);
  const padX = 16;
  const padTop = 18;
  const maxTextW = Math.max(48, bodyW - padX * 2);
  const maxCols = Math.max(8, Math.floor(maxTextW / NOTEPAD_CHAR_ADVANCE));

  const letterByKey = new Map<string, NotepadLetterEntity>();
  for (const l of notepadState.letters) {
    letterByKey.set(`${l.sentenceIndex}:${l.charIndex}`, l);
  }

  const lineRects: Rect[] = [];
  let visualLine = 0;

  for (let sIdx = 0; sIdx < notepadState.sentences.length; sIdx++) {
    const sentence = notepadState.sentences[sIdx];
    const chunks: Array<{ startIdx: number; endIdx: number }> = [];
    let pos = 0;

    while (pos < sentence.length) {
      while (pos < sentence.length && sentence[pos] === ' ') {
        pos++;
      }
      if (pos >= sentence.length) break;
      if (sentence.length - pos <= maxCols) {
        chunks.push({ startIdx: pos, endIdx: sentence.length });
        break;
      }
      let splitAt = -1;
      for (let k = pos + maxCols; k > pos; k--) {
        if (sentence[k] === ' ') {
          splitAt = k;
          break;
        }
      }
      if (splitAt === -1) {
        splitAt = Math.min(sentence.length, pos + maxCols);
      }
      chunks.push({ startIdx: pos, endIdx: splitAt });
      pos = splitAt + 1;
    }

    if (chunks.length === 0) {
      const baselineY = bodyY + padTop + visualLine * NOTEPAD_LINE_HEIGHT + 13;
      lineRects.push({ x: bodyX + padX, y: baselineY - 14, width: maxTextW, height: NOTEPAD_TILE_HEIGHT });
      visualLine++;
      continue;
    }

    for (const chunk of chunks) {
      const baselineY = bodyY + padTop + visualLine * NOTEPAD_LINE_HEIGHT + 13;
      const lineX = bodyX + padX;
      lineRects.push({
        x: lineX,
        y: baselineY - 14,
        width: (chunk.endIdx - chunk.startIdx) * NOTEPAD_CHAR_ADVANCE,
        height: NOTEPAD_TILE_HEIGHT,
      });

      for (let cIdx = chunk.startIdx; cIdx < chunk.endIdx; cIdx++) {
        const letter = letterByKey.get(`${sIdx}:${cIdx}`);
        if (!letter) continue;
        const col = cIdx - chunk.startIdx;
        const gx = lineX + col * NOTEPAD_CHAR_ADVANCE;
        const gy = baselineY - 14;
        letter.dockRect = {
          x: gx,
          y: gy,
          width: NOTEPAD_TILE_WIDTH,
          height: NOTEPAD_TILE_HEIGHT,
        };
        letter.dockBaselineY = baselineY;
        if (letter.status === 'docked') {
          letter.x = gx + NOTEPAD_TILE_WIDTH * 0.5;
          letter.y = gy + NOTEPAD_TILE_HEIGHT * 0.5;
          letter.vx = 0;
          letter.vy = 0;
          letter.angle = 0;
          letter.grounded = false;
          letter.insideWindowId = 'notepad';
          letter.carrierId = null;
        }
      }
      visualLine++;
    }
  }

  notepadState.lineRects = lineRects;
}

function clampLetterToViewport(
  letter: NotepadLetterEntity,
  worldW: number,
  worldH: number,
  taskbarH: number,
  allowWallBounce = false
): void {
  const minX = 12;
  const maxX = Math.max(minX, worldW - 12);
  const minY = 12;
  const floorY = worldH - taskbarH;
  const maxY = Math.max(minY, floorY - 7);

  if (letter.x < minX) {
    letter.x = minX;
    if (letter.vx < 0) letter.vx = allowWallBounce ? -letter.vx * 0.45 : 0;
  } else if (letter.x > maxX) {
    letter.x = maxX;
    if (letter.vx > 0) letter.vx = allowWallBounce ? -letter.vx * 0.45 : 0;
  }

  if (letter.y < minY) {
    letter.y = minY;
    if (letter.vy < 0) letter.vy = allowWallBounce ? -letter.vy * 0.35 : 0;
  } else if (letter.y >= maxY) {
    letter.y = maxY;
    if (letter.vy > 0) letter.vy = 0;
  }
}

function isStickmanFreeToGrabLetter(st: Stickman): boolean {
  return (
    !st.hasBrush &&
    !st.hasWarningBanner &&
    !st.hasLetter &&
    !st.hasPaintTool &&
    !st.swordPickupReach?.active &&
    !st.brushPickupReach?.active &&
    !st.warningPickupReach?.active &&
    !st.letterPickupReach?.active &&
    !st.paintToolPickupReach?.active &&
    st.hurtTimer <= 0 &&
    !st.cursorGrabbed &&
    !st.eliminated &&
    !st.trappedInBin
  );
}

export function stepNotepadLetterPhysics(
  world: DesktopWorld,
  actors: Stickman[],
  activeStickman: Stickman,
  ctrl: BrushControlInput,
  isNotepadDockUnoccluded: boolean,
  dt: number
): NotepadLetterStepEvents {
  const events: NotepadLetterStepEvents = {
    pickedUpLetter: false,
    threwLetter: false,
    caughtLetter: false,
    placedLetter: false,
    impactX: 0,
    impactY: 0,
  };

  const notepadState = world.notepad;
  if (!notepadState) return events;

  layoutNotepadLetters(world);

  const notepadApp = world.apps.find((a) => a.id === 'notepad');
  const notepadOpen = Boolean(
    notepadApp && (notepadApp.status === 'open' || notepadApp.status === 'opening') && notepadApp.animProgress > 0.45
  );

  // 1. Complete ongoing letter reach-and-grab pickup animation
  if (!activeStickman.hasLetter && activeStickman.letterPickupReach?.active) {
    const reach = activeStickman.letterPickupReach;
    const targetLetter = notepadState.letters.find((l) => l.id === reach.letterId);
    const canFinish =
      Boolean(targetLetter) &&
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.hasPaintTool &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      !activeStickman.eliminated &&
      !activeStickman.trappedInBin &&
      ((reach.source === 'dock' && targetLetter!.status === 'docked' && notepadOpen) ||
        (reach.source === 'world' && targetLetter!.status === 'thrown'));

    if (!canFinish || !targetLetter) {
      activeStickman.letterPickupReach = null;
    } else {
      reach.targetX =
        reach.source === 'dock'
          ? targetLetter.dockRect.x + targetLetter.dockRect.width * 0.5
          : targetLetter.x;
      reach.targetY =
        reach.source === 'dock'
          ? targetLetter.dockRect.y + targetLetter.dockRect.height * 0.5
          : targetLetter.y;
      if (!reach.picked && reach.elapsed >= reach.duration * 0.5) {
        reach.picked = true;
        activeStickman.hasLetter = true;
        activeStickman.carriedLetterId = targetLetter.id;
        activeStickman.carriedLetterChar = targetLetter.char;
        activeStickman.letterThrowAiming = false;
        targetLetter.status = 'carried';
        targetLetter.carrierId = activeStickman.id;
        targetLetter.lastThrowerId = null;
        targetLetter.justPickedThisPress = Boolean(ctrl.rawHeld);
        targetLetter.throwArmed = false;
        targetLetter.throwHoldTime = 0;
        targetLetter.grounded = false;
        targetLetter.vx = 0;
        targetLetter.vy = 0;
        targetLetter.angle = 0;
        targetLetter.insideWindowId = activeStickman.insideWindowId;
        events.pickedUpLetter = true;
        events.impactX = reach.targetX;
        events.impactY = reach.targetY;
      }
    }
  }

  // 2. Track subtle nearest docked letter inside Notepad
  const higherPriorityGrabActive =
    Boolean(activeStickman.swordPickupReach?.active) ||
    Boolean(activeStickman.warningPickupReach?.active) ||
    Boolean(activeStickman.brushPickupReach?.active) ||
    Boolean(activeStickman.paintToolPickupReach?.active) ||
    world.browser.warningBanner.grabHoldSource != null ||
    world.warningEntities.some((w) => w.grabHoldSource != null);

  notepadState.hoveredLetterId = null;
  if (
    notepadOpen &&
    isNotepadDockUnoccluded &&
    !higherPriorityGrabActive &&
    isStickmanFreeToGrabLetter(activeStickman)
  ) {
    let bestDockId: number | null = null;
    let bestDockDist = 62;
    for (const letter of notepadState.letters) {
      if (letter.status !== 'docked') continue;
      if (isEntityOccludedByOtherWindow(world, 'notepad', letter.x, letter.y)) continue;
      const d = minStickmanDistToPoint(activeStickman, letter.x, letter.y);
      if (d < bestDockDist) {
        bestDockDist = d;
        bestDockId = letter.id;
      }
    }
    notepadState.hoveredLetterId = bestDockId;
  }

  // 3. Pickup on Grab/Throw: grounded/thrown world letters grab immediately; Notepad docked letters require short hold
  const canTryLetterGrab = !higherPriorityGrabActive && isStickmanFreeToGrabLetter(activeStickman);
  let startedWorldGrab = false;
  if (ctrl.pressed && canTryLetterGrab) {
    // 3a. World thrown/grounded letters take priority over docked Notepad letters
    let bestWorldLetter: NotepadLetterEntity | null = null;
    let bestWorldDist = 64;
    for (const letter of notepadState.letters) {
      if (letter.status !== 'thrown' || letter.flightTime < 0.14) continue;
      if (
        letter.insideWindowId &&
        activeStickman.insideWindowId !== letter.insideWindowId &&
        isEntityOccludedByOtherWindow(world, letter.insideWindowId, letter.x, letter.y)
      ) {
        continue;
      }
      const d = minStickmanDistToPoint(activeStickman, letter.x, letter.y);
      if (d < bestWorldDist) {
        bestWorldDist = d;
        bestWorldLetter = letter;
      }
    }

    if (bestWorldLetter) {
      startedWorldGrab = true;
      notepadState.grabHoldLetterId = null;
      notepadState.grabHoldTime = 0;
      activeStickman.facing = bestWorldLetter.x >= activeStickman.points.pelvis.x ? 1 : -1;
      activeStickman.letterPickupReach = {
        active: true,
        source: 'world',
        letterId: bestWorldLetter.id,
        side: bestWorldLetter.x >= activeStickman.points.pelvis.x ? 'right' : 'left',
        targetX: bestWorldLetter.x,
        targetY: bestWorldLetter.y,
        elapsed: 0,
        duration: bestWorldLetter.grounded ? 0.2 : 0.15,
        picked: false,
      };
    } else if (notepadOpen && isNotepadDockUnoccluded && ctrl.rawHeld) {
      // 3b. Arm moderate/short hold for docked letters inside Notepad
      let bestDockLetter: NotepadLetterEntity | null = null;
      let bestDockDist = 62;
      for (const letter of notepadState.letters) {
        if (letter.status !== 'docked') continue;
        if (isEntityOccludedByOtherWindow(world, 'notepad', letter.x, letter.y)) continue;
        const d = minStickmanDistToPoint(activeStickman, letter.x, letter.y);
        if (d < bestDockDist) {
          bestDockDist = d;
          bestDockLetter = letter;
        }
      }
      if (bestDockLetter) {
        activeStickman.facing = bestDockLetter.x >= activeStickman.points.pelvis.x ? 1 : -1;
        notepadState.grabHoldLetterId = bestDockLetter.id;
        notepadState.grabHoldTime = 0;
      } else {
        notepadState.grabHoldLetterId = null;
        notepadState.grabHoldTime = 0;
      }
    }
  }

  if (
    !startedWorldGrab &&
    ctrl.rawHeld &&
    !ctrl.pressed &&
    canTryLetterGrab &&
    notepadOpen &&
    isNotepadDockUnoccluded &&
    notepadState.grabHoldLetterId != null
  ) {
    const holdTarget = notepadState.letters.find(
      (l) => l.id === notepadState.grabHoldLetterId && l.status === 'docked'
    );
    if (
      holdTarget &&
      !isEntityOccludedByOtherWindow(world, 'notepad', holdTarget.x, holdTarget.y) &&
      minStickmanDistToPoint(activeStickman, holdTarget.x, holdTarget.y) <= 68
    ) {
      notepadState.hoveredLetterId = holdTarget.id;
      notepadState.grabHoldTime = (notepadState.grabHoldTime ?? 0) + dt;
      activeStickman.facing = holdTarget.x >= activeStickman.points.pelvis.x ? 1 : -1;
      if (notepadState.grabHoldTime >= NOTEPAD_LETTER_GRAB_HOLD_SEC) {
        notepadState.grabHoldLetterId = null;
        notepadState.grabHoldTime = 0;
        activeStickman.letterPickupReach = {
          active: true,
          source: 'dock',
          letterId: holdTarget.id,
          side: holdTarget.x >= activeStickman.points.pelvis.x ? 'right' : 'left',
          targetX: holdTarget.x,
          targetY: holdTarget.y,
          elapsed: 0,
          duration: 0.2,
          picked: false,
        };
      }
    } else {
      notepadState.grabHoldLetterId = null;
      notepadState.grabHoldTime = 0;
    }
  } else if (!ctrl.rawHeld || !canTryLetterGrab || !notepadOpen || !isNotepadDockUnoccluded) {
    notepadState.grabHoldLetterId = null;
    notepadState.grabHoldTime = 0;
  }

  // 4. Update all carried, thrown, and placed letters
  const searchBarReady = isBrowserSearchBarActiveAndUnoccluded(world);
  const floorY = world.height - world.taskbarHeight;

  for (const letter of notepadState.letters) {
    if ((letter.placedAnimTimer ?? 0) > 0) {
      letter.placedAnimTimer = Math.max(0, (letter.placedAnimTimer ?? 0) - dt);
    }

    if (letter.status === 'carried') {
      const carrier = actors.find((a) => a.id === letter.carrierId);
      if (
        !carrier ||
        carrier.eliminated ||
        carrier.trappedInBin ||
        !carrier.hasLetter ||
        carrier.carriedLetterId !== letter.id
      ) {
        if (carrier && carrier.carriedLetterId === letter.id) {
          carrier.hasLetter = false;
          carrier.carriedLetterId = null;
          carrier.carriedLetterChar = null;
          carrier.letterThrowAiming = false;
        }
        letter.status = 'thrown';
        letter.carrierId = null;
        letter.grounded = false;
        letter.flightTime = 0;
        letter.vx = (carrier?.facing ?? 1) * 140;
        letter.vy = -120;
        letter.justPickedThisPress = false;
        letter.throwArmed = false;
        continue;
      }

      const visualFacing = carrier.turnVisualFacing ?? carrier.facing;
      const isSwingingSword = carrier.hasSword && carrier.swordSwingTimer > 0;
      const hand = isSwingingSword
        ? carrier.facing === 1
          ? carrier.points.lHand
          : carrier.points.rHand
        : carrier.letterThrowAiming || carrier.backflipActive
          ? carrier.facing === 1
            ? carrier.points.rHand
            : carrier.points.lHand
          : visualFacing >= 0
            ? carrier.points.rHand
            : carrier.points.lHand;
      letter.x = hand.x;
      letter.y = hand.y - 3;
      letter.insideWindowId = carrier.insideWindowId;
      letter.angle = 0;

      if (letter.justPickedThisPress) {
        if (!ctrl.rawHeld) {
          letter.justPickedThisPress = false;
        }
        continue;
      }

      const canControl =
        carrier === activeStickman && carrier.hurtTimer <= 0 && !carrier.cursorGrabbed;
      if (canControl) {
        const useAttackThrow = Boolean(ctrl.attackThrowHeld || ctrl.attackThrowReleased);
        if (ctrl.pressed && !letter.throwArmed) {
          letter.throwArmed = true;
          letter.throwHoldTime = 0;
        }
        if (useAttackThrow) {
          carrier.swordSwingTimer = 0;
          letter.throwArmed = true;
          letter.throwHoldTime = Math.max(letter.throwHoldTime, 0.18);
        }
        const holdingThrow = useAttackThrow ? Boolean(ctrl.attackThrowHeld) : ctrl.rawHeld;
        if (letter.throwArmed && holdingThrow) {
          letter.throwHoldTime += dt;
          if (letter.throwHoldTime >= 0.16) {
            carrier.letterThrowAiming = true;
            const aimMag = Math.hypot(ctrl.aimX, ctrl.aimY);
            if (aimMag > 0.1) {
              carrier.letterThrowAimX = ctrl.aimX / aimMag;
              carrier.letterThrowAimY = ctrl.aimY / aimMag;
              if (Math.abs(carrier.letterThrowAimX) > 0.15 && carrier.wallClingSide === 0) {
                carrier.facing = carrier.letterThrowAimX > 0 ? 1 : -1;
              }
            } else {
              carrier.letterThrowAimX = carrier.facing;
              carrier.letterThrowAimY = -0.22;
            }
          }
        } else if (letter.throwArmed && !holdingThrow) {
          const aimed = letter.throwHoldTime >= 0.16;
          let dirX: number = carrier.facing * 0.9;
          let dirY = -0.42;
          if (aimed) {
            const ax = carrier.letterThrowAimX ?? carrier.facing;
            const ay = carrier.letterThrowAimY ?? -0.22;
            const mag = Math.hypot(ax, ay) || 1;
            dirX = ax / mag;
            dirY = ay / mag;
          } else if (Math.hypot(ctrl.aimX, ctrl.aimY) > 0.1) {
            const mag = Math.hypot(ctrl.aimX, ctrl.aimY) || 1;
            dirX = ctrl.aimX / mag;
            dirY = ctrl.aimY / mag;
          } else {
            const mag = Math.hypot(dirX, dirY) || 1;
            dirX /= mag;
            dirY /= mag;
          }

          if (Math.abs(dirX) > 0.15 && carrier.wallClingSide === 0) {
            carrier.facing = dirX > 0 ? 1 : -1;
          }
          carrier.turnVisualFacing = carrier.facing;
          carrier.turnAnimTimer = 0;

          const speed = aimed ? 640 : 540;
          const neck = carrier.points.neck;
          const throwDirSign: 1 | -1 = Math.abs(dirX) > 0.12 ? (dirX >= 0 ? 1 : -1) : carrier.facing;
          const throwHand = throwDirSign === 1 ? carrier.points.rHand : carrier.points.lHand;
          const throwElbow = throwDirSign === 1 ? carrier.points.rElbow : carrier.points.lElbow;

          // Whip elbow & hand immediately toward the release trajectory on the launch tick
          throwElbow.x = neck.x + dirX * 10.5;
          throwElbow.y = neck.y + dirY * 10.5;
          throwElbow.prevX = throwElbow.x;
          throwElbow.prevY = throwElbow.y;
          throwHand.x = neck.x + dirX * 21.5;
          throwHand.y = neck.y + dirY * 21.5;
          throwHand.prevX = throwHand.x;
          throwHand.prevY = throwHand.y;

          letter.x = throwHand.x + dirX * 4;
          letter.y = throwHand.y + dirY * 4;
          letter.vx = dirX * speed;
          letter.vy = dirY * speed;
          letter.angle = 0;
          letter.grounded = false;
          letter.flightTime = 0;
          letter.insideWindowId = null;
          letter.status = 'thrown';
          letter.lastThrowerId = carrier.id;
          letter.carrierId = null;
          letter.throwArmed = false;
          letter.throwHoldTime = 0;
          carrier.hasLetter = false;
          carrier.carriedLetterId = null;
          carrier.carriedLetterChar = null;
          carrier.letterThrowAiming = false;
          carrier.letterThrowAimX = dirX;
          carrier.letterThrowAimY = dirY;
          carrier.letterThrowAnimTimer = 0.24;
          clampLetterToViewport(letter, world.width, world.height, world.taskbarHeight, true);
          events.threwLetter = true;
          events.impactX = letter.x;
          events.impactY = letter.y;
        }
      } else {
        carrier.letterThrowAiming = false;
        letter.throwArmed = false;
        letter.throwHoldTime = 0;
      }
      continue;
    }

    if (letter.status === 'thrown') {
      letter.flightTime += dt;

      // 4a. Check direct throw into visible Browser search bar
      if (
        searchBarReady &&
        pointInRect(letter.x, letter.y, world.browser.searchBarRect, 10)
      ) {
        world.browser.searchQuery = (world.browser.searchQuery + letter.char).slice(0, 48);
        world.browser.searchFeedback = '';
        letter.status = 'placed';
        letter.carrierId = null;
        letter.vx = 0;
        letter.vy = 0;
        letter.angle = 0;
        letter.grounded = false;
        letter.insideWindowId = 'browser';
        letter.placedAnimTimer = 0.28;
        events.placedLetter = true;
        events.impactX = letter.x;
        events.impactY = letter.y;
        continue;
      }

      // 4b. Check mid-air catch / pass to another stickman player
      if (!letter.grounded && letter.flightTime >= 0.06) {
        let caughtBy: Stickman | null = null;
        for (const actor of actors) {
          if (!isStickmanFreeToGrabLetter(actor)) continue;
          if (actor.id === letter.lastThrowerId && letter.flightTime < 0.34) continue;
          const p = actor.points;
          const catchDist = Math.min(
            Math.hypot(letter.x - p.chest.x, letter.y - p.chest.y),
            Math.hypot(letter.x - p.pelvis.x, letter.y - p.pelvis.y),
            Math.hypot(letter.x - p.lHand.x, letter.y - p.lHand.y),
            Math.hypot(letter.x - p.rHand.x, letter.y - p.rHand.y)
          );
          const maxCatchDist = actor.id !== letter.lastThrowerId ? 38 : 30;
          if (catchDist <= maxCatchDist) {
            caughtBy = actor;
            break;
          }
        }
        if (caughtBy) {
          caughtBy.facing = letter.x >= caughtBy.points.pelvis.x ? 1 : -1;
          caughtBy.hasLetter = true;
          caughtBy.carriedLetterId = letter.id;
          caughtBy.carriedLetterChar = letter.char;
          caughtBy.letterThrowAiming = false;
          letter.status = 'carried';
          letter.carrierId = caughtBy.id;
          letter.lastThrowerId = null;
          letter.grounded = false;
          letter.vx = 0;
          letter.vy = 0;
          letter.angle = 0;
          letter.insideWindowId = caughtBy.insideWindowId;
          letter.justPickedThisPress = false;
          letter.throwArmed = false;
          letter.throwHoldTime = 0;
          events.caughtLetter = true;
          events.impactX = letter.x;
          events.impactY = letter.y;
          continue;
        }
      }

      // 4c. Gravity, 4-edge viewport containment, and window/desktop surface landing
      const groundHalfH = 7;
      if (!letter.grounded) {
        const prevY = letter.y;
        letter.vy += 980 * dt;
        letter.x += letter.vx * dt;
        letter.y += letter.vy * dt;
        letter.angle += clamp(letter.vx * 0.014, -6, 6) * dt;
        clampLetterToViewport(letter, world.width, world.height, world.taskbarHeight, true);

        // Re-check search bar sweep after step
        if (
          searchBarReady &&
          pointInRect(letter.x, letter.y, world.browser.searchBarRect, 10)
        ) {
          world.browser.searchQuery = (world.browser.searchQuery + letter.char).slice(0, 48);
          world.browser.searchFeedback = '';
          letter.status = 'placed';
          letter.carrierId = null;
          letter.vx = 0;
          letter.vy = 0;
          letter.angle = 0;
          letter.grounded = false;
          letter.insideWindowId = 'browser';
          letter.placedAnimTimer = 0.28;
          events.placedLetter = true;
          events.impactX = letter.x;
          events.impactY = letter.y;
          continue;
        }

        // Land on topmost unoccluded window top or inner floor
        let landedSurfaceY: number | null = null;
        let landedWindowId: AppId | null = null;

        if (letter.vy >= 0) {
          for (let i = world.windowOrder.length - 1; i >= 0; i--) {
            const app = world.apps.find((a) => a.id === world.windowOrder[i]);
            if (!app || app.status !== 'open' || app.animProgress < 0.7) continue;
            const r = app.currentRect;
            if (letter.x < r.x + 8 || letter.x > r.x + r.width - 8) continue;

            // Top titlebar ledge
            if (prevY + groundHalfH <= r.y + 8 && letter.y + groundHalfH >= r.y) {
              if (!isEntityOccludedByOtherWindow(world, app.id, letter.x, r.y)) {
                landedSurfaceY = r.y - groundHalfH;
                landedWindowId = null;
                break;
              }
            }
            // Window inner bottom floor
            const innerFloorY = r.y + r.height;
            if (
              prevY + groundHalfH <= innerFloorY + 6 &&
              letter.y + groundHalfH >= innerFloorY - 2 &&
              letter.y >= r.y + NOTEPAD_TITLEBAR_H
            ) {
              if (!isEntityOccludedByOtherWindow(world, app.id, letter.x, innerFloorY - 6)) {
                landedSurfaceY = innerFloorY - groundHalfH;
                landedWindowId = app.id;
                break;
              }
            }
          }
        }

        const desktopMaxY = floorY - groundHalfH;
        if (landedSurfaceY !== null) {
          letter.y = landedSurfaceY;
          letter.vy = 0;
          letter.vx *= 0.35;
          letter.grounded = true;
          letter.angle = 0;
          letter.insideWindowId = landedWindowId;
        } else if (letter.y >= desktopMaxY - 0.5) {
          letter.y = desktopMaxY;
          letter.vy = 0;
          letter.vx *= 0.35;
          letter.grounded = true;
          letter.angle = 0;
          letter.insideWindowId = null;
        }
      } else {
        letter.vx *= Math.pow(0.0008, dt);
        if (Math.abs(letter.vx) < 2) letter.vx = 0;
        letter.x += letter.vx * dt;
        clampLetterToViewport(letter, world.width, world.height, world.taskbarHeight, false);

        // If resting window closed/moved away, drop naturally
        if (letter.insideWindowId) {
          const app = world.apps.find((a) => a.id === letter.insideWindowId);
          if (
            !app ||
            app.status !== 'open' ||
            letter.x < app.currentRect.x + 4 ||
            letter.x > app.currentRect.x + app.currentRect.width - 4
          ) {
            letter.grounded = false;
            letter.insideWindowId = null;
          } else {
            letter.y = app.currentRect.y + app.currentRect.height - groundHalfH;
          }
        } else {
          // Verify if resting on a window top ledge vs desktop floor
          let stillOnTop = false;
          for (let i = world.windowOrder.length - 1; i >= 0; i--) {
            const app = world.apps.find((a) => a.id === world.windowOrder[i]);
            if (!app || app.status !== 'open') continue;
            const r = app.currentRect;
            if (
              letter.x >= r.x + 6 &&
              letter.x <= r.x + r.width - 6 &&
              Math.abs(letter.y + groundHalfH - r.y) <= 8
            ) {
              letter.y = r.y - groundHalfH;
              stillOnTop = true;
              break;
            }
          }
          if (!stillOnTop) {
            if (letter.y < floorY - groundHalfH - 3) {
              letter.grounded = false;
            } else {
              letter.y = floorY - groundHalfH;
            }
          }
        }
      }
    }
  }

  return events;
}
