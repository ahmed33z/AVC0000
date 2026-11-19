import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCursorEnemy,
  createSketchCreatureInPaint,
  getCursorStrokePosition,
  stepCursorAndCreatures,
} from './cursorAi';
import {
  createDesktopWorld,
  executeInteractTarget,
  getActiveSolidRects,
  openAppFromStickman,
  START_MENU_AUTO_CLOSE_SECONDS,
  stepDesktopWorld,
  TASKBAR_HEIGHT,
  triggerStickmanInteractions,
  tryStartStickmanInteract,
} from './desktopState';
import {
  createStickman,
  stepStickmanPhysics,
  WALL_CLING_MAX_DURATION,
} from './physics';
import { DrawnCreatureState, InputState, StickPointKey } from './types';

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

  // Hold right+up to cling: performs brief Fancy Pants upward catch-up jerk first, then stops climbing
  for (let i = 0; i < 12; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true, up: true }, 1 / 60);
  }
  assert.equal(player.wallClingSide, 1, 'Stickman should cling to window wall');
  assert.ok(
    player.points.pelvis.y < startPelvisY && player.points.pelvis.y >= startPelvisY - 30,
    `Expected bounded Fancy Pants initial catch-up lift, got ${startPelvisY - player.points.pelvis.y}px`
  );

  // After the brief catch-up jerk timer ends, holding UP must NOT continue climbing upward
  const postCatchY = player.points.pelvis.y;
  for (let i = 0; i < 15; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true, up: true }, 1 / 60);
  }
  assert.ok(
    player.points.pelvis.y >= postCatchY - 0.5,
    'After initial catch-up jerk, clinging must NOT climb upward continuously'
  );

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

test('wall cling starts only when pressing toward barrier and stays clung after key release until timer expires', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const win = world.apps.find((a) => a.id === 'paint')!.currentRect;
  const startY = win.y + win.height * 0.65;

  // Touching right wall while holding UP only (no right input) must NOT cling
  const noDirPlayer = createStickman('player', win.x - 10, startY);
  noDirPlayer.grounded = false;
  for (let i = 0; i < 12; i++) {
    stepStickmanPhysics(noDirPlayer, world, { ...emptyInput(), up: true }, 1 / 60);
    assert.equal(noDirPlayer.wallClingSide, 0, 'Holding UP alone must never trigger wall cling');
  }

  // Pressing RIGHT toward the wall clings; releasing RIGHT keeps clinging while timer counts down
  const dirPlayer = createStickman('player', win.x - 10, startY);
  dirPlayer.grounded = false;
  for (let i = 0; i < 8; i++) {
    stepStickmanPhysics(dirPlayer, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.equal(dirPlayer.wallClingSide, 1);

  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(dirPlayer, world, emptyInput(), 1 / 60);
  }
  assert.equal(dirPlayer.wallClingSide, 1, 'Releasing direction key should stay clung during timer');

  const remainingFrames = Math.ceil((WALL_CLING_MAX_DURATION + 0.15) * 60);
  for (let i = 0; i < remainingFrames; i++) {
    stepStickmanPhysics(dirPlayer, world, emptyInput(), 1 / 60);
  }
  assert.equal(dirPlayer.wallClingSide, 0, 'Should detach once cling timer expires');
});

test('Fancy Pants wall cling holds wall behind back, leans outward, and progressively loosens with timer', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const win = world.apps.find((a) => a.id === 'paint')!.currentRect;
  const startY = win.y + win.height * 0.65;
  const player = createStickman('player', win.x - 12, startY);
  player.grounded = false;

  for (let i = 0; i < 12; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.equal(player.wallClingSide, 1);
  assert.equal(player.facing, -1, 'Should face outward away from right wall');
  assert.ok(player.points.rHand.x > player.points.pelvis.x, 'Back hand should hold wall behind back');
  assert.ok(player.points.head.x < player.points.pelvis.x, 'Head/torso should lean outward away from wall');

  const earlyY = player.points.pelvis.y;
  // Advance into the loosening phase (last 40% of cling timer)
  const midFrames = Math.floor(WALL_CLING_MAX_DURATION * 0.72 * 60);
  for (let i = 0; i < midFrames; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  const lateSlideStart = player.points.pelvis.y;
  for (let i = 0; i < 12; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.ok(player.points.pelvis.y > lateSlideStart + 5, 'Should slip faster as cling timer nears end');
  assert.ok(lateSlideStart >= earlyY);
});

test('natural hand/foot interaction targets upper vs lower buttons without random attack or dash', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. No nearby button -> returns false, no attack/dash
  const awayPlayer = createStickman('player', 980, floorY);
  assert.equal(tryStartStickmanInteract(world, awayPlayer), false);
  assert.equal(awayPlayer.attackTimer, 0);
  assert.equal(awayPlayer.dashTimer, 0);

  // 2. Taskbar button below feet -> uses FOOT and steps onto button
  const notepad = world.apps.find((a) => a.id === 'notepad')!;
  const tbPlayer = createStickman('player', notepad.taskbarRect.x + notepad.taskbarRect.width * 0.5, floorY);
  assert.equal(tryStartStickmanInteract(world, tbPlayer), true);
  assert.equal(tbPlayer.interactReach?.limb, 'foot');
  for (let i = 0; i < 6; i++) {
    stepStickmanPhysics(tbPlayer, world, emptyInput(), 1 / 60);
  }
  assert.ok(tbPlayer.points.rFoot.y >= floorY - 5 || tbPlayer.points.lFoot.y >= floorY - 5);
  const openFb = executeInteractTarget(world, tbPlayer.interactReach!);
  assert.equal(openFb.openedAppId, 'notepad');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  // 3. Window X button at head/arm level -> uses HAND and reaches inside button
  const cb = notepad.closeButtonRect;
  const npRect = notepad.currentRect;
  const handPlayer = createStickman('player', npRect.x + npRect.width + 14, cb.y + 52);
  handPlayer.grounded = false;
  assert.equal(tryStartStickmanInteract(world, handPlayer), true);
  assert.equal(handPlayer.interactReach?.limb, 'hand');
  for (let i = 0; i < 6; i++) {
    stepStickmanPhysics(handPlayer, world, { ...emptyInput(), left: true }, 1 / 60);
  }
  const activeHand = handPlayer.interactReach?.side === 'right' ? handPlayer.points.rHand : handPlayer.points.lHand;
  assert.ok(Math.hypot(activeHand.x - (cb.x + cb.width * 0.5), activeHand.y - (cb.y + cb.height * 0.5)) < 26);
  const closeFb = executeInteractTarget(world, handPlayer.interactReach!);
  assert.equal(closeFb.closedAppId, 'notepad');
});

test('jumping opposite to facing is normal/direct (no backflip), and wall-jump climbs cleanly between facing barriers', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 640, floorY);
  assert.equal(player.facing, 1);

  // Press LEFT + JUMP while facing RIGHT -> normal direct jump facing LEFT (never inverts head)
  const ev = stepStickmanPhysics(
    player,
    world,
    { ...emptyInput(), left: true, jumpPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(ev.jumped, true);
  assert.equal(player.facing, -1);

  for (let i = 0; i < 30; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), left: true, jumpHeld: true }, 1 / 60);
    assert.ok(player.points.head.y < player.points.pelvis.y - 18, 'Head must remain upright above pelvis');
  }

  // Wall-jump climbing between two facing barriers (left edge wall -> Paint window)
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paintRect = world.apps.find((a) => a.id === 'paint')!.currentRect;

  // Position stickman near left wall of Paint window, jump off it toward Browser or opposite edge
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  // Cling to left screen edge (at x=6) and jump upward/rightward toward Notepad/Browser side
  const climber = createStickman('player', 20, paintRect.y + paintRect.height * 0.6);
  climber.grounded = false;
  for (let i = 0; i < 10; i++) {
    stepStickmanPhysics(climber, world, { ...emptyInput(), left: true }, 1 / 60);
  }
  assert.equal(climber.wallClingSide, -1, 'Should cling to left screen wall');

  // Release direction for a few frames (stays clung), then jump with RIGHT input
  for (let i = 0; i < 6; i++) {
    stepStickmanPhysics(climber, world, emptyInput(), 1 / 60);
  }
  assert.equal(climber.wallClingSide, -1);

  const preJumpY = climber.points.pelvis.y;
  const wjEv = stepStickmanPhysics(
    climber,
    world,
    { ...emptyInput(), right: true, jumpPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(wjEv.wallJumped, true);
  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(climber, world, { ...emptyInput(), right: true, jumpHeld: true }, 1 / 60);
  }
  assert.ok(climber.points.pelvis.x > 120, 'Wall jump should carry stickman clearly away from wall');
  assert.ok(climber.points.pelvis.y < preJumpY - 40, 'Wall jump should gain clear upward height for climbing');
});

test('rapid movement, jumping, and collision never self-overlap or fling stickman wildly across screen', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const player = createStickman('player', 460, floorY);
  const partner = createStickman('partner', 510, floorY);

  let maxStepSpeed = 0;
  for (let i = 0; i < 180; i++) {
    const dirLeft = i % 24 < 12;
    const prevX = player.points.pelvis.x;
    stepStickmanPhysics(
      player,
      world,
      {
        ...emptyInput(),
        left: dirLeft,
        right: !dirLeft,
        jumpPressed: i % 18 === 0,
        jumpHeld: i % 18 < 10,
      },
      1 / 60,
      partner
    );
    stepStickmanPhysics(partner, world, emptyInput(), 1 / 60, player);

    const frameDx = Math.abs(player.points.pelvis.x - prevX);
    if (frameDx > maxStepSpeed) maxStepSpeed = frameDx;

    // Verify no core self-overlap
    const headPelvisDist = Math.hypot(
      player.points.head.x - player.points.pelvis.x,
      player.points.head.y - player.points.pelvis.y
    );
    assert.ok(headPelvisDist >= 24, `Head-pelvis collapsed: ${headPelvisDist}`);
  }

  // Max per-frame displacement must remain well-bounded (never flinging across screen)
  assert.ok(maxStepSpeed < 12, `Expected bounded horizontal frame delta <12px, got ${maxStepSpeed}px`);

  // Release all inputs and verify stickman settles immediately without sliding away
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60, partner);
  }
  const settleStartX = player.points.pelvis.x;
  for (let i = 0; i < 30; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60, partner);
  }
  assert.ok(
    Math.abs(player.points.pelvis.x - settleStartX) < 1.0,
    'Stickman must settle immediately when input is released'
  );
});

test('Alan Becker run animation leans torso forward, alternates arms/legs, and absorbs landing shock', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 300, floorY);

  let maxLean = 0;
  let sawOppositeSwing = false;
  for (let i = 0; i < 60; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true }, 1 / 60);
    const lean = player.points.head.x - player.points.pelvis.x;
    if (lean > maxLean) maxLean = lean;

    // Right arm moves opposite to right leg (same side as left leg)
    const lLegFwd = player.points.lFoot.x - player.points.pelvis.x;
    const rArmFwd = player.points.rHand.x - player.points.neck.x;
    const lArmFwd = player.points.lHand.x - player.points.neck.x;
    if (lLegFwd > 4 && rArmFwd > lArmFwd) {
      sawOppositeSwing = true;
    }
  }
  assert.ok(maxLean > 9, `Expected clear forward sprint lean (>9px), got ${maxLean}`);
  assert.equal(sawOppositeSwing, true, 'Expected natural opposite arm/leg swing during run');
  assert.equal(player.grounded, true, 'Running must stay cleanly grounded without floating');

  // Test landing shock absorption crouch
  const jumper = createStickman('player', 500, floorY - 140);
  jumper.grounded = false;
  let landedEv = false;
  for (let i = 0; i < 45; i++) {
    const ev = stepStickmanPhysics(jumper, world, emptyInput(), 1 / 60);
    if (ev.landed) landedEv = true;
  }
  assert.equal(landedEv, true, 'High fall should trigger landing shock absorption');
  assert.ok(jumper.landingTimer > 0 || jumper.grounded, 'Should absorb landing smoothly');
});

test('Cursor AI triggers Start Menu launch trap near Start zone and grabs/throws player legs', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. Place player near Start Menu rise zone -> Cursor opens Start Menu & launches player into ceiling
  const sb = world.startMenu.buttonRect;
  const trappedPlayer = createStickman('player', sb.x + 80, floorY);
  const cursor1 = createCursorEnemy(1440, 900);
  cursor1.decisionCooldown = 0;
  cursor1.startTrapCooldown = 0;
  cursor1.x = sb.x + 60;
  cursor1.y = sb.y - 60;

  const creatures1: DrawnCreatureState[] = [];
  let startOpened = false;
  let ceilingHurt = false;
  for (let i = 0; i < 90; i++) {
    stepDesktopWorld(world, 1 / 60);
    const pEv = stepStickmanPhysics(trappedPlayer, world, emptyInput(), 1 / 60);
    if (pEv.ceilingHurt) ceilingHurt = true;
    const cEv = stepCursorAndCreatures(cursor1, creatures1, world, trappedPlayer, 1 / 60);
    if (cEv.toggledStartMenu) startOpened = true;
  }
  assert.equal(startOpened, true, 'Cursor AI should open Start Menu when player is near Start zone');
  assert.equal(ceilingHurt, true, 'Rising Start Menu triggered by Cursor should launch & hurt player at ceiling');

  // 2. Cursor grabs player legs and throws them across arena
  const world2 = createDesktopWorld(1440, 900);
  const targetPlayer = createStickman('player', 380, world2.height - TASKBAR_HEIGHT);
  const cursor2 = createCursorEnemy(1440, 900);
  cursor2.mode = 'grabApproach';
  cursor2.grabCooldown = 0;
  cursor2.x = 395;
  cursor2.y = world2.height - TASKBAR_HEIGHT - 28;

  const creatures2: DrawnCreatureState[] = [];
  let grabbed = false;
  let threw = false;
  for (let i = 0; i < 65; i++) {
    stepDesktopWorld(world2, 1 / 60);
    stepStickmanPhysics(targetPlayer, world2, emptyInput(), 1 / 60);
    const cEv = stepCursorAndCreatures(cursor2, creatures2, world2, targetPlayer, 1 / 60);
    if (cEv.grabbedPlayer) grabbed = true;
    if (cEv.threwPlayer) threw = true;
  }
  assert.equal(grabbed, true, 'Cursor AI should grab player legs');
  assert.equal(threw, true, 'Cursor AI should throw player across arena');
  assert.ok(targetPlayer.points.pelvis.x > 460, 'Thrown player should fly cleanly toward opposite side');
});

test('Cursor AI grabs window titlebar and repeatedly crushes player at screen edge without penetration', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, 1 / 60);

  const notepad = world.apps.find((a) => a.id === 'notepad')!;
  const edgePlayer = createStickman('player', 24, floorY);
  const cursor = createCursorEnemy(1440, 900);
  cursor.mode = 'windowGrab';
  cursor.targetAppId = 'notepad';
  cursor.x = notepad.currentRect.x + notepad.currentRect.width * 0.5;
  cursor.y = notepad.currentRect.y + 18;

  const creatures: DrawnCreatureState[] = [];
  let crushCount = 0;
  for (let i = 0; i < 160; i++) {
    stepDesktopWorld(world, 1 / 60);
    stepStickmanPhysics(edgePlayer, world, emptyInput(), 1 / 60);
    const cEv = stepCursorAndCreatures(cursor, creatures, world, edgePlayer, 1 / 60);
    if (cEv.crushedAtEdge) crushCount++;

    // Verify solid non-penetration of player against screen wall and window at all times
    const keys = Object.keys(edgePlayer.points) as StickPointKey[];
    for (const k of keys) {
      const pt = edgePlayer.points[k];
      assert.ok(pt.x >= 6 + pt.radius - 0.5, `${k} clipped left edge during crush: ${pt.x}`);
      const insideWinX =
        pt.x > notepad.currentRect.x + 1.5 &&
        pt.x < notepad.currentRect.x + notepad.currentRect.width - 1.5;
      const insideWinY =
        pt.y > notepad.currentRect.y + 1.5 &&
        pt.y < notepad.currentRect.y + notepad.currentRect.height - 1.5;
      assert.equal(insideWinX && insideWinY, false, `${k} overlapped crushing window!`);
    }
  }
  assert.ok(crushCount >= 2, `Expected repeated edge crushes (>=2) when player fails to escape, got ${crushCount}`);
  assert.ok(edgePlayer.hp < 100, 'Repeated window edge crushing must reduce player HP');
});

test('Cursor AI draws connected creature step-by-step in Paint, persisting strokes and awakening on completion or interruption', () => {
  // 1. Full step-by-step completion
  const world1 = createDesktopWorld(1440, 900);
  const floorY = world1.height - TASKBAR_HEIGHT;
  const farPlayer = createStickman('player', 120, floorY);
  const cursor1 = createCursorEnemy(1440, 900);
  cursor1.mode = 'drawMoveToPaint';
  cursor1.drawCooldown = 0;

  const creatures1: DrawnCreatureState[] = [];
  let prevSegments = 0;
  let awakenedFull = false;
  for (let i = 0; i < 380; i++) {
    stepDesktopWorld(world1, 1 / 60);
    stepStickmanPhysics(farPlayer, world1, emptyInput(), 1 / 60);
    const cEv = stepCursorAndCreatures(cursor1, creatures1, world1, farPlayer, 1 / 60);
    if (cEv.awakenedCreature) awakenedFull = true;
    if (creatures1.length > 0) {
      assert.ok(
        creatures1[0].drawnSegments.length >= prevSegments,
        'Drawn segments must never disappear while drawing'
      );
      prevSegments = creatures1[0].drawnSegments.length;
    }
  }
  assert.equal(awakenedFull, true, 'Completed drawing should awaken into moving creature');
  assert.equal(creatures1.length, 1);
  assert.equal(creatures1[0].status, 'active');
  assert.ok(creatures1[0].drawnSegments.length >= 9, 'Full sketch should retain all connected segments');
  const startCreatureX = creatures1[0].points[0].x;
  for (let i = 0; i < 45; i++) {
    stepDesktopWorld(world1, 1 / 60);
    stepStickmanPhysics(farPlayer, world1, emptyInput(), 1 / 60);
    stepCursorAndCreatures(cursor1, creatures1, world1, farPlayer, 1 / 60);
  }
  assert.ok(
    creatures1[0].points[0].x < startCreatureX - 25,
    'Completed drawn creature must move and chase player toward player X'
  );

  // 2. Interruption before completion: partial already-drawn strokes persist and chase player!
  const world2 = createDesktopWorld(1440, 900);
  openAppFromStickman(world2, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world2, 1 / 60);
  const paintRect = world2.apps.find((a) => a.id === 'paint')!.currentRect;

  const interrupter = createStickman('player', 120, floorY);
  const cursor2 = createCursorEnemy(1440, 900);
  cursor2.mode = 'drawMoveToPaint';
  cursor2.x = paintRect.x + paintRect.width * 0.5;
  cursor2.y = paintRect.y + paintRect.height * 0.5;
  const creatures2: DrawnCreatureState[] = [];

  // Let Cursor complete ~2 drawing steps (partial sketch, not yet complete)
  for (let i = 0; i < 55; i++) {
    stepDesktopWorld(world2, 1 / 60);
    stepStickmanPhysics(interrupter, world2, emptyInput(), 1 / 60);
    stepCursorAndCreatures(cursor2, creatures2, world2, interrupter, 1 / 60);
  }
  assert.equal(creatures2.length, 1);
  assert.equal(creatures2[0].status, 'drawing', 'Creature should still be mid-drawing before interruption');
  const partialSegCount = creatures2[0].drawnSegments.length;
  assert.ok(partialSegCount >= 1 && partialSegCount < 9, `Expected partial segments, got ${partialSegCount}`);

  // Player jumps in to interrupt the Cursor mid-drawing!
  interrupter.points.pelvis.x = paintRect.x + paintRect.width * 0.5;
  interrupter.points.pelvis.y = paintRect.y + paintRect.height * 0.5;
  interrupter.points.head.x = interrupter.points.pelvis.x;
  interrupter.points.head.y = interrupter.points.pelvis.y - 36;
  const evInt = stepCursorAndCreatures(cursor2, creatures2, world2, interrupter, 1 / 60);
  assert.equal(evInt.interruptedDrawing, true, 'Approaching Paint/Cursor mid-draw should interrupt drawing');
  assert.equal(evInt.awakenedCreature, true, 'Interrupted partial drawing must immediately awaken');
  assert.equal(creatures2[0].status, 'active');
  assert.ok(creatures2[0].drawnSegments.length >= partialSegCount, 'Already-drawn strokes must NOT disappear');

  // Move player away and verify partial creature chases player without disappearing
  interrupter.points.pelvis.x = 180;
  const partialXBefore = creatures2[0].points[0].x;
  for (let i = 0; i < 45; i++) {
    stepDesktopWorld(world2, 1 / 60);
    stepStickmanPhysics(interrupter, world2, emptyInput(), 1 / 60);
    stepCursorAndCreatures(cursor2, creatures2, world2, interrupter, 1 / 60);
  }
  assert.equal(creatures2.length, 1, 'Partial creature must remain alive');
  assert.ok(
    creatures2[0].points[0].x < partialXBefore - 20,
    'Interrupted partial creature must move and chase player'
  );
});

test('near-top window ledge cling faces window with both hands on edge, mantles on plain jump, and pushes away on opposite-dir jump', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const win = world.apps.find((a) => a.id === 'paint')!.currentRect;

  // 1. Cling near top left corner of Paint window (pelvis around win.y + 18)
  const ledgePlayer = createStickman('player', win.x - 13, win.y + 58);
  ledgePlayer.grounded = false;
  for (let i = 0; i < 12; i++) {
    stepStickmanPhysics(ledgePlayer, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.equal(ledgePlayer.wallClingSide, 1);
  assert.equal(ledgePlayer.wallClingLedge, true, 'Near top edge should trigger ledge cling');
  assert.equal(ledgePlayer.facing, 1, 'Ledge cling must face TOWARD the window (not outward)');
  assert.ok(
    ledgePlayer.points.rHand.y <= win.y + 16 && ledgePlayer.points.lHand.y <= win.y + 16,
    'Both hands should grip near the top edge of the window'
  );

  // Jump WITHOUT pressing opposite direction -> mantles onto top surface of Paint window
  const evMantle = stepStickmanPhysics(
    ledgePlayer,
    world,
    { ...emptyInput(), jumpPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(evMantle.wallJumped, true);
  for (let i = 0; i < 42; i++) {
    stepStickmanPhysics(ledgePlayer, world, { ...emptyInput(), right: i < 12 }, 1 / 60);
  }
  assert.equal(ledgePlayer.grounded, true, 'Mantle jump should land cleanly atop the window');
  assert.ok(
    ledgePlayer.points.pelvis.y < win.y,
    `Expected pelvis above window top (${win.y}), got ${ledgePlayer.points.pelvis.y}`
  );
  assert.ok(
    ledgePlayer.points.pelvis.x > win.x && ledgePlayer.points.pelvis.x < win.x + win.width,
    'Mantled player should settle atop window horizontal span'
  );

  // 2. Ledge cling + Jump WITH opposite direction -> jumps away in opposite direction
  const awayPlayer = createStickman('player', win.x - 13, win.y + 58);
  awayPlayer.grounded = false;
  for (let i = 0; i < 10; i++) {
    stepStickmanPhysics(awayPlayer, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.equal(awayPlayer.wallClingLedge, true);

  const preAwayX = awayPlayer.points.pelvis.x;
  const evAway = stepStickmanPhysics(
    awayPlayer,
    world,
    { ...emptyInput(), left: true, jumpPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(evAway.wallJumped, true);
  assert.equal(awayPlayer.facing, -1, 'Opposite-direction jump from ledge must face away');
  for (let i = 0; i < 16; i++) {
    stepStickmanPhysics(awayPlayer, world, { ...emptyInput(), left: true, jumpHeld: true }, 1 / 60);
  }
  assert.ok(awayPlayer.points.pelvis.x < preAwayX - 45, 'Opposite jump from ledge must push player away');
});

test('stickman standing atop window bends to interact with X/(-) button by HAND, never foot', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const cb = paint.closeButtonRect;
  const player = createStickman('player', cb.x + cb.width * 0.5, paint.currentRect.y);
  for (let i = 0; i < 8; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
  }
  assert.equal(player.grounded, true);

  const started = tryStartStickmanInteract(world, player);
  assert.equal(started, true);
  assert.equal(player.interactReach?.limb, 'hand', 'Top-of-window button interaction must use HAND');

  const preHeadY = player.points.head.y;
  let minHeadYDelta = 0;
  for (let i = 0; i < 8; i++) {
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    minHeadYDelta = Math.max(minHeadYDelta, player.points.head.y - preHeadY);
  }
  assert.ok(minHeadYDelta > 2, 'Stickman should lean/bow forward-downward while reaching by hand');

  const fb = executeInteractTarget(world, player.interactReach!);
  assert.equal(fb.closedAppId, 'paint');
});

test('jump heights match calibrated ranges: normal ~1/3 screen, co-op ~1/2-2/3 from bottom, top requires window climb', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const playHeight = world.height - TASKBAR_HEIGHT;

  // Normal jump peak
  const pNorm = createStickman('player', 500, floorY);
  const startPelvisY = pNorm.points.pelvis.y;
  let minPelvisNorm = startPelvisY;
  stepStickmanPhysics(pNorm, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(pNorm, world, { ...emptyInput(), jumpHeld: true }, 1 / 60);
    minPelvisNorm = Math.min(minPelvisNorm, pNorm.points.pelvis.y);
  }
  const normalLift = startPelvisY - minPelvisNorm;
  assert.ok(
    normalLift > playHeight * 0.25 && normalLift < playHeight * 0.42,
    `Expected normal jump lift ~1/3 screen (${Math.round(playHeight * 0.33)}px), got ${Math.round(normalLift)}px`
  );

  // Co-op jump peak (~50-67% from bottom)
  const pCoop = createStickman('player', 700, floorY);
  let minHeadCoop = pCoop.points.head.y;
  stepStickmanPhysics(pCoop, world, { ...emptyInput(), coopPressed: true }, 1 / 60);
  for (let i = 0; i < 55; i++) {
    stepStickmanPhysics(pCoop, world, { ...emptyInput(), jumpHeld: true }, 1 / 60);
    minHeadCoop = Math.min(minHeadCoop, pCoop.points.head.y);
  }
  const coopReachRatioFromBottom = (floorY - minHeadCoop) / playHeight;
  assert.ok(
    coopReachRatioFromBottom >= 0.48 && coopReachRatioFromBottom <= 0.78,
    `Expected co-op jump reach ~0.50-0.67 from bottom, got ${coopReachRatioFromBottom.toFixed(2)}`
  );
  assert.ok(minHeadCoop > 40, 'Co-op jump from floor should not hit top ceiling; climbing a window reaches the top');
});

test('two drawn creature types: fastPincher pins player & triggers prop throws; blackSwordsman drops usable Black Sword', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. Verify Cursor stroke path tracing and timing difference between fastPincher & blackSwordsman
  const fastSketch = createSketchCreatureInPaint(paint, 'fastPincher');
  const swordSketch = createSketchCreatureInPaint(paint, 'blackSwordsman');
  const fastTotalDur = fastSketch.steps.reduce((acc, s) => acc + s.strokeDuration, 0);
  const swordTotalDur = swordSketch.steps.reduce((acc, s) => acc + s.strokeDuration, 0);
  assert.ok(
    swordTotalDur > fastTotalDur * 2.2,
    `Black Swordsman (${swordTotalDur.toFixed(2)}s) should take much longer to draw than fastPincher (${fastTotalDur.toFixed(2)}s)`
  );
  const pStart = getCursorStrokePosition(swordSketch, swordSketch.steps[0], 0);
  const pQuarter = getCursorStrokePosition(swordSketch, swordSketch.steps[0], 0.25);
  assert.ok(Math.hypot(pQuarter.x - pStart.x, pQuarter.y - pStart.y) > 4, 'Circle stroke path must trace perimeter');

  // 2. Interrupting Black Swordsman BEFORE sword step keeps partial limbs without sword & reduced HP
  const player = createStickman('player', 140, floorY);
  const cursor = createCursorEnemy(1440, 900);
  cursor.preferredDrawKind = 'blackSwordsman';
  cursor.mode = 'drawMoveToPaint';
  cursor.x = paint.currentRect.x + paint.currentRect.width * 0.5;
  cursor.y = paint.currentRect.y + paint.currentRect.height * 0.5;
  const creatures: DrawnCreatureState[] = [];

  for (let i = 0; i < 70; i++) {
    stepDesktopWorld(world, 1 / 60);
    stepStickmanPhysics(player, world, emptyInput(), 1 / 60);
    stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60);
  }
  assert.equal(creatures.length, 1);
  assert.equal(creatures[0].kind, 'blackSwordsman');
  assert.equal(creatures[0].status, 'drawing');
  // Interrupt before sword step
  player.points.pelvis.x = cursor.x;
  player.points.pelvis.y = cursor.y;
  player.points.head.x = cursor.x;
  player.points.head.y = cursor.y - 34;
  const intEv = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60);
  assert.equal(intEv.interruptedDrawing, true);
  assert.equal(creatures[0].isComplete, false);
  assert.equal(creatures[0].hasSword, false, 'Interrupted early Black Swordsman must not have sword');
  assert.ok(creatures[0].maxHp < 105, 'Interrupted creature must have reduced HP');

  // 3. FastPincher pins player on contact & Cursor throws prop while pinned
  creatures.length = 0;
  const pincher = createSketchCreatureInPaint(paint, 'fastPincher');
  pincher.completedSteps = pincher.steps.length;
  for (let s = 0; s < pincher.steps.length; s++) {
    for (const ptIdx of pincher.steps[s].addPoints) pincher.drawnPointMask[ptIdx] = true;
    pincher.drawnSegments.push(...pincher.steps[s].segments);
  }
  pincher.drawnPointCount = pincher.points.length;
  pincher.isComplete = true;
  pincher.status = 'active';
  pincher.attackCooldown = 0;
  for (const pt of pincher.points) {
    pt.x = 320;
    pt.y = floorY - 12;
    pt.prevX = pt.x;
    pt.prevY = pt.y;
  }
  creatures.push(pincher);

  const pinnedTarget = createStickman('player', 325, floorY);
  cursor.mode = 'stalk';
  cursor.propThrowCooldown = 0;
  cursor.grabCooldown = 99;
  let threwProp = false;
  for (let i = 0; i < 20; i++) {
    const ev = stepCursorAndCreatures(cursor, creatures, world, pinnedTarget, 1 / 60);
    if (ev.threwProp) threwProp = true;
  }
  assert.ok(pinnedTarget.pinnedTimer > 0, 'fastPincher hit should pin the player');
  assert.equal(threwProp, true, 'Cursor should capitalize by throwing desktop prop');

  // 4. Complete Black Swordsman drops Black Sword on defeat; player picks it up and swings it
  creatures.length = 0;
  const fullBoss = createSketchCreatureInPaint(paint, 'blackSwordsman');
  for (let s = 0; s < fullBoss.steps.length; s++) {
    for (const ptIdx of fullBoss.steps[s].addPoints) fullBoss.drawnPointMask[ptIdx] = true;
    fullBoss.drawnSegments.push(...fullBoss.steps[s].segments);
  }
  fullBoss.completedSteps = fullBoss.steps.length;
  fullBoss.hasSword = true;
  fullBoss.isComplete = true;
  fullBoss.status = 'active';
  fullBoss.hp = 15;
  for (const pt of fullBoss.points) {
    pt.x = 520;
    pt.y = floorY - 24;
    pt.prevX = pt.x;
    pt.prevY = pt.y;
  }
  creatures.push(fullBoss);

  const fighter = createStickman('player', 495, floorY);
  stepStickmanPhysics(fighter, world, { ...emptyInput(), right: true, attackPressed: true }, 1 / 60);
  const killEv = stepCursorAndCreatures(cursor, creatures, world, fighter, 1 / 60);
  assert.equal(killEv.creatureDispelled, true, 'Melees should defeat low-HP Black Swordsman');
  assert.equal(cursor.droppedSwords.length, 1, 'Defeated Black Swordsman must drop its Black Sword');

  // Step until sword falls to floor & player picks it up
  let pickedUp = false;
  for (let i = 0; i < 50; i++) {
    fighter.points.pelvis.x = cursor.droppedSwords[0]?.x ?? fighter.points.pelvis.x;
    const ev = stepCursorAndCreatures(cursor, creatures, world, fighter, 1 / 60);
    if (ev.pickedUpSword) pickedUp = true;
  }
  assert.equal(pickedUp, true, 'Player should pick up dropped Black Sword');
  assert.equal(fighter.hasSword, true);

  // Verify sword swing triggers swordSwingTimer and can stun Cursor
  cursor.x = fighter.points.pelvis.x + 28;
  cursor.y = fighter.points.pelvis.y;
  cursor.stunTimer = 0;
  stepStickmanPhysics(fighter, world, { ...emptyInput(), right: true, attackPressed: true }, 1 / 60);
  assert.ok(fighter.swordSwingTimer > 0, 'Attacking with Black Sword must trigger swordSwingTimer');
  stepCursorAndCreatures(cursor, creatures, world, fighter, 1 / 60);
  assert.ok(cursor.stunTimer > 0, 'Swinging Black Sword near Cursor must stun Cursor');
});


