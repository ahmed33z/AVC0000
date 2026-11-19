import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDesktopWorld,
  getActiveSolidRects,
  openAppFromStickman,
  START_MENU_AUTO_CLOSE_SECONDS,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  triggerStickmanInteractions,
} from './desktopState';
import {
  createStickman,
  stepStickmanPhysics,
  WALL_CLING_MAX_DURATION,
} from './physics';
import { InputState, StickPointKey } from './types';

function emptyInput(): InputState {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    jumpPressed: false,
    jumpHeld: false,
    dashPressed: false,
    attackPressed: false,
    interactPressed: false,
    coopPressed: false,
  };
}

test('desktop starts with zero open windows and has a small square Start button', () => {
  const world = createDesktopWorld(1440, 900);
  assert.equal(world.openCount, 0);
  assert.equal(getActiveSolidRects(world).length, 0);

  const sb = world.startMenu.buttonRect;
  assert.equal(sb.width, sb.height, 'Start button should be square');
  assert.ok(sb.width <= 44, `Start button should be small, got ${sb.width}px`);

  const minimized = world.apps.filter((a) => a.status === 'minimized');
  const closed = world.apps.filter((a) => a.status === 'closed');
  assert.ok(minimized.length >= 2, 'Should have minimized apps in taskbar');
  assert.ok(closed.length >= 2, 'Should have pinned/closed apps in taskbar');
});

test('stickman stays inside screen bounds and stands solidly above taskbar floor', () => {
  const world = createDesktopWorld(1280, 800);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 100, floorY);

  for (let i = 0; i < 60; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), left: true }, 1 / 60);
  }

  const keys = Object.keys(player.points) as StickPointKey[];
  for (const key of keys) {
    const pt = player.points[key];
    assert.ok(pt.x >= 6 + pt.radius - 0.1, `${key} escaped left boundary: ${pt.x}`);
    assert.ok(pt.x <= world.width - 6 - pt.radius + 0.1, `${key} escaped right boundary: ${pt.x}`);
    assert.ok(pt.y >= 6 + pt.radius - 0.1, `${key} escaped top boundary: ${pt.y}`);
    assert.ok(pt.y <= floorY - pt.radius + 0.1, `${key} penetrated taskbar floor: ${pt.y}`);
  }
});

test('stickman opens window from taskbar, minimizes via (-) button, reopens, and closes via (X)', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const notepad = world.apps.find((a) => a.id === 'notepad')!;
  const targetX = notepad.taskbarRect.x + notepad.taskbarRect.width * 0.5;

  const player = createStickman('player', targetX, floorY);
  stepStickmanPhysics(player, world, emptyInput(), 1 / 60);

  // Open via stickman
  const openFeedback = triggerStickmanInteractions(world, player, true, false);
  assert.equal(openFeedback.openedAppId, 'notepad');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(notepad.status, 'open');
  assert.equal(world.openCount, 1);

  // Minimize via (-) button by stickman
  const minBtn = notepad.minimizeButtonRect;
  assert.ok(minBtn.width > 12, 'Minimize button should exist on open window');
  assert.ok(minBtn.x + minBtn.width <= notepad.closeButtonRect.x, 'Minimize button should sit beside Close X');

  const minActor = createStickman('player', minBtn.x + minBtn.width * 0.5, notepad.currentRect.y);
  const minFeedback = triggerStickmanInteractions(world, minActor, true, false);
  assert.equal(minFeedback.minimizedAppId, 'notepad');
  assert.equal(notepad.status, 'minimizing');

  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(notepad.status, 'minimized', 'Window should become minimized after shrinking');
  assert.equal(world.openCount, 0);
  assert.equal(world.closedCount, 0, 'Minimizing must not count as closing');

  // Reopen minimized window from taskbar
  const reopenFeedback = triggerStickmanInteractions(world, player, true, false);
  assert.equal(reopenFeedback.openedAppId, 'notepad');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(notepad.status, 'open');

  // Close via (X) button
  const xBtn = notepad.closeButtonRect;
  const xActor = createStickman('player', xBtn.x + xBtn.width * 0.5, notepad.currentRect.y);
  const closeFeedback = triggerStickmanInteractions(world, xActor, true, false);
  assert.equal(closeFeedback.closedAppId, 'notepad');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(notepad.status, 'closed');
  assert.equal(world.openCount, 0);
  assert.equal(world.closedCount, 1);
});

test('wall cling has fixed duration, auto-detaches without self-climbing, and wall-jump has controlled arc & cooldown', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const win = world.apps.find((a) => a.id === 'paint')!.currentRect;
  const startY = win.y + win.height * 0.65;
  const player = createStickman('player', win.x - 14, startY);
  player.grounded = false;
  const startPelvisY = player.points.pelvis.y;

  // Hold right+up to cling
  for (let i = 0; i < 12; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true, up: true }, 1 / 60);
  }
  assert.equal(player.wallClingSide, 1, 'Stickman should cling to window wall');
  assert.ok(player.points.pelvis.y >= startPelvisY - 2, 'Clinging must NOT climb upward continuously');

  // Wait past WALL_CLING_MAX_DURATION while still holding input; must auto-detach and fall
  const clingFrames = Math.ceil((WALL_CLING_MAX_DURATION + 0.25) * 60);
  for (let i = 0; i < clingFrames; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true, up: true }, 1 / 60);
  }
  assert.equal(player.wallClingSide, 0, 'Stickman must auto-detach when cling duration expires');
  assert.ok(player.points.pelvis.y > startY, 'Stickman must fall downward after auto-detach');

  // Test wall jump distance + regrab cooldown
  const p2 = createStickman('player', win.x - 14, startY);
  p2.grounded = false;
  for (let i = 0; i < 8; i++) {
    stepStickmanPhysics(p2, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.equal(p2.wallClingSide, 1);

  const preJumpX = p2.points.pelvis.x;
  const ev = stepStickmanPhysics(
    p2,
    world,
    { ...emptyInput(), right: true, jumpPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(ev.wallJumped, true);
  assert.equal(p2.wallClingSide, 0);
  assert.ok(p2.wallRegrabCooldown > 0.2, 'Wall jump must set re-grab cooldown');

  // Even holding toward the same wall for 10 frames must not immediately re-cling
  for (let i = 0; i < 10; i++) {
    stepStickmanPhysics(p2, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.equal(p2.wallClingSide, 0, 'Cooldown must prevent instant re-grab on same wall');
  const distMoved = Math.abs(p2.points.pelvis.x - preJumpX);
  assert.ok(distMoved > 25 && distMoved < 160, `Expected medium wall-jump push, got ${distMoved}px`);
});

test('normal jump & co-op jump hitting ceiling deal ZERO damage; only rising Window/Start launch hurts on ceiling hit', () => {
  const world = createDesktopWorld(1280, 620);
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. Place player near top and perform normal jump + co-op boost into ceiling -> NO damage!
  const pNormal = createStickman('player', 640, 140);
  pNormal.grounded = false;
  let normalHurt = false;
  stepStickmanPhysics(pNormal, world, { ...emptyInput(), coopPressed: true }, 1 / 60);
  for (let i = 0; i < 35; i++) {
    const ev = stepStickmanPhysics(pNormal, world, { ...emptyInput(), jumpHeld: true }, 1 / 60);
    if (ev.ceilingHurt) normalHurt = true;
  }
  assert.equal(normalHurt, false, 'Normal/co-op jump touching ceiling must NOT deal damage');
  assert.equal(pNormal.hp, 100);

  // 2. Launch from opening window below -> ceiling hit MUST deal damage and rebound down!
  const pLaunch = createStickman('player', 640, 320);
  openAppFromStickman(world, 'paint');
  let launchHurt = false;
  for (let i = 0; i < 45; i++) {
    stepDesktopWorld(world, 1 / 60);
    const ev = stepStickmanPhysics(pLaunch, world, emptyInput(), 1 / 60);
    if (ev.ceilingHurt) launchHurt = true;
  }
  assert.equal(launchHurt, true, 'Opening window launch into ceiling must deal damage');
  assert.ok(pLaunch.hp < 100, `Expected HP < 100, got ${pLaunch.hp}`);

  // 3. Verify Start Menu auto-closes after START_MENU_AUTO_CLOSE_SECONDS
  const sb = world.startMenu.buttonRect;
  const pStart = createStickman('player', sb.x + sb.width * 0.5, floorY);
  triggerStickmanInteractions(world, pStart, true, false);
  assert.equal(world.startMenu.isOpen, true);
  const totalFrames = Math.ceil((START_MENU_AUTO_CLOSE_SECONDS + 0.5) * 60);
  for (let i = 0; i < totalFrames; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(world.startMenu.isOpen, false);
});

test('stickman can push open window horizontally from desktop floor AND from atop another window without overlap', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  // Test pushing Paint window while standing atop Notepad window
  openAppFromStickman(world, 'notepad');
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, 1 / 60);

  const notepad = world.apps.find((a) => a.id === 'notepad')!;
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const paintStartX = paint.currentRect.x;

  // Stand on top right edge of Notepad, right next to Paint's left side wall
  const pusher = createStickman('player', notepad.currentRect.x + notepad.currentRect.width - 10, notepad.currentRect.y);
  let pushed = false;
  for (let i = 0; i < 40; i++) {
    stepDesktopWorld(world, 1 / 60);
    const ev = stepStickmanPhysics(pusher, world, { ...emptyInput(), right: true }, 1 / 60);
    if (ev.pushedWindow) pushed = true;
  }
  assert.equal(pushed, true, 'Stickman standing on Notepad should push Paint window');
  assert.ok(paint.currentRect.x > paintStartX + 20, 'Paint window should slide right when pushed');

  // Verify zero penetration into pushed Paint window
  const keys = Object.keys(pusher.points) as StickPointKey[];
  for (const k of keys) {
    const pt = pusher.points[k];
    const insideX = pt.x > paint.currentRect.x + 1 && pt.x < paint.currentRect.x + paint.currentRect.width - 1;
    const insideY = pt.y > paint.currentRect.y + 1 && pt.y < paint.currentRect.y + paint.currentRect.height - 1;
    assert.equal(insideX && insideY, false, `${k} overlapped pushed window!`);
  }

  // Test pushing Terminal window from the desktop floor
  openAppFromStickman(world, 'terminal');
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, 1 / 60);
  const terminal = world.apps.find((a) => a.id === 'terminal')!;
  const termStartX = terminal.currentRect.x;
  const floorPusher = createStickman('player', terminal.currentRect.x - 18, floorY);
  for (let i = 0; i < 25; i++) {
    stepDesktopWorld(world, 1 / 60);
    stepStickmanPhysics(floorPusher, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.ok(terminal.currentRect.x > termStartX + 10, 'Stickman on floor should push Terminal window');
});

test('stickman-vs-stickman solid barrier prevents overlap and partner never chases player', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 360, floorY);
  const partner = createStickman('partner', 240, floorY);
  const partnerStartX = partner.points.pelvis.x;

  for (let i = 0; i < 90; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60, partner);
    stepStickmanPhysics(partner, world, emptyInput(), 1 / 60, player);
  }
  assert.ok(player.points.pelvis.x > 600);
  assert.ok(Math.abs(partner.points.pelvis.x - partnerStartX) < 1.5, 'Partner must NOT chase');

  for (let i = 0; i < 120; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), left: true }, 1 / 60, partner);
    stepStickmanPhysics(partner, world, emptyInput(), 1 / 60, player);
  }
  const distPelvis = Math.hypot(
    player.points.pelvis.x - partner.points.pelvis.x,
    player.points.pelvis.y - partner.points.pelvis.y
  );
  assert.ok(distPelvis >= player.points.pelvis.radius + partner.points.pelvis.radius);
});

test('idle stickman remains stationary with natural relaxed arms and zero phantom drift', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 360, floorY);
  const startX = player.points.pelvis.x;

  for (let i = 0; i < 240; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }

  const drift = Math.abs(player.points.pelvis.x - startX);
  assert.ok(drift < 1.5, `Expected <1.5px idle drift over 4s, got ${drift}`);
  assert.equal(player.grounded, true);

  // Verify arms hang naturally close to body rather than splayed wide
  const armSpan = Math.abs(player.points.rHand.x - player.points.lHand.x);
  assert.ok(armSpan < 16, `Expected natural relaxed idle arm span <16px, got ${armSpan}`);
});
