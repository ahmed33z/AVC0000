import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCursorEnemy,
  createSketchCreatureInPaint,
  getCursorStrokePosition,
  stepCursorAndCreatures,
} from './cursorAi';
import {
  closeAppFromStickman,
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
    pickThrowPressed: false,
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

  // Hold right+up to cling: Turn 1 wall-cling must never self-climb upward
  for (let i = 0; i < 12; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), right: true, up: true }, 1 / 60);
  }
  assert.equal(player.wallClingSide, 1, 'Stickman should cling to window wall');
  assert.ok(
    player.points.pelvis.y >= startPelvisY - 2,
    `Wall cling must NOT self-climb upward, got ${startPelvisY - player.points.pelvis.y}px`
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

test('Rule A: grounded stickman walks freely across open window outer edges without blocking or pushing', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  openAppFromStickman(world, 'paint');
  openAppFromStickman(world, 'terminal');
  for (let i = 0; i < 35; i++) stepDesktopWorld(world, 1 / 60);

  const paint = world.apps.find((a) => a.id === 'paint')!;
  const terminal = world.apps.find((a) => a.id === 'terminal')!;
  const paintStartX = paint.currentRect.x;
  const termStartX = terminal.currentRect.x;

  // Walk right along desktop floor past Terminal's left & right outer borders without blocking
  const walker = createStickman('player', terminal.currentRect.x - 45, floorY);
  for (let i = 0; i < 95; i++) {
    stepDesktopWorld(world, 1 / 60);
    stepStickmanPhysics(walker, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.ok(
    walker.points.pelvis.x > terminal.currentRect.x + 120,
    `Expected walker to pass freely into/past Terminal without side blocking, got x=${walker.points.pelvis.x}`
  );
  assert.equal(terminal.currentRect.x, termStartX, 'Window must not be pushed by grounded walking');
  assert.equal(paint.currentRect.x, paintStartX, 'Paint window must remain stationary');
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

test('jumping opposite to facing executes a Fancy Pants backflip arc, and wall-jump climbs cleanly between facing barriers', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  const player = createStickman('player', 640, floorY);
  assert.equal(player.facing, 1);

  // Press LEFT + JUMP while facing RIGHT -> triggers backflip moving LEFT while preserving facing + rotating backward
  const ev = stepStickmanPhysics(
    player,
    world,
    { ...emptyInput(), left: true, jumpPressed: true, jumpHeld: true },
    1 / 60
  );
  assert.equal(ev.jumped, true);
  assert.equal(player.backflipActive, true);
  assert.equal(player.facing, 1);

  const headStartY = player.points.head.y;
  let sawInvertedHead = false;
  let maxHeadArcHeight = 0;
  for (let i = 0; i < 85; i++) {
    stepStickmanPhysics(player, world, { ...emptyInput(), jumpHeld: i < 45 }, 1 / 60);
    maxHeadArcHeight = Math.max(maxHeadArcHeight, headStartY - player.points.head.y);
    if (player.points.head.y > player.points.pelvis.y + 8) {
      sawInvertedHead = true;
    }
  }
  assert.ok(
    maxHeadArcHeight > 65 && maxHeadArcHeight < 105,
    `Head-pivot backflip should achieve clean half-height parabolic arc, got ${maxHeadArcHeight.toFixed(1)}`
  );
  assert.equal(sawInvertedHead, true, 'Backflip should invert head below pelvis during mid-flip');
  assert.ok(player.points.pelvis.x < 560, `Backflip should travel backward horizontally, got x=${player.points.pelvis.x.toFixed(1)}`);
  assert.equal(player.grounded, true, 'Backflip should land back on the floor');
  assert.equal(player.backflipActive, false, 'Backflip should finish cleanly on landing');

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

  // 2. Interruption ONLY when closing Paint window (X); colliding or hitting Paint with sword must NOT interrupt
  const world2 = createDesktopWorld(1440, 900);
  openAppFromStickman(world2, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world2, 1 / 60);
  const paintApp = world2.apps.find((a) => a.id === 'paint')!;
  const paintRect = paintApp.currentRect;

  const interrupter = createStickman('player', paintRect.x - 16, paintRect.y + paintRect.height * 0.5);
  interrupter.hasSword = true;
  const cursor2 = createCursorEnemy(1440, 900);
  cursor2.mode = 'drawMoveToPaint';
  cursor2.x = paintRect.x + paintRect.width * 0.5;
  cursor2.y = paintRect.y + paintRect.height * 0.5;
  const creatures2: DrawnCreatureState[] = [];

  // Let Cursor complete ~2 drawing steps while player collides with Paint and swings sword near Cursor
  for (let i = 0; i < 55; i++) {
    stepDesktopWorld(world2, 1 / 60);
    stepStickmanPhysics(
      interrupter,
      world2,
      { ...emptyInput(), right: true, attackPressed: i === 25 || i === 45 },
      1 / 60
    );
    const ev = stepCursorAndCreatures(cursor2, creatures2, world2, interrupter, 1 / 60);
    assert.equal(ev.interruptedDrawing, false, 'Colliding or hitting Paint with sword must NOT stop drawing');
  }
  assert.equal(creatures2.length, 1);
  assert.equal(creatures2[0].status, 'drawing', 'Creature should still be drawing despite collision/sword swings');
  const partialSegCount = creatures2[0].drawnSegments.length;
  assert.ok(partialSegCount >= 1 && partialSegCount < 9, `Expected partial segments, got ${partialSegCount}`);

  // Close the Paint window via its X button -> NOW drawing stops and partial creature drops to chase!
  assert.equal(closeAppFromStickman(world2, 'paint'), true);
  const evInt = stepCursorAndCreatures(cursor2, creatures2, world2, interrupter, 1 / 60);
  assert.equal(evInt.interruptedDrawing, true, 'Closing Paint window via X must stop Cursor drawing');
  assert.equal(evInt.awakenedCreature, true, 'Interrupted partial drawing must immediately awaken');
  assert.equal(creatures2[0].status, 'active');
  assert.ok(creatures2[0].drawnSegments.length >= partialSegCount, 'Already-drawn strokes must NOT disappear');

  // Move player away and verify partial creature chases player without disappearing
  interrupter.points.pelvis.x = 120;
  const partialXBefore = creatures2[0].points[0].x;
  for (let i = 0; i < 55; i++) {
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

test('restored Turn 1 jump heights & near-top wall cling preserves outward Fancy Pants cling', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;

  // Normal jump peak matches Turn 1 JUMP_VY = -780 (~120-165px lift with Verlet damping)
  const pNorm = createStickman('player', 500, floorY);
  const startPelvisY = pNorm.points.pelvis.y;
  let minPelvisNorm = startPelvisY;
  stepStickmanPhysics(pNorm, world, { ...emptyInput(), jumpPressed: true, jumpHeld: true }, 1 / 60);
  for (let i = 0; i < 40; i++) {
    stepStickmanPhysics(pNorm, world, { ...emptyInput(), jumpHeld: true }, 1 / 60);
    minPelvisNorm = Math.min(minPelvisNorm, pNorm.points.pelvis.y);
  }
  const normalLift = startPelvisY - minPelvisNorm;
  assert.ok(
    normalLift > 115 && normalLift < 165,
    `Expected restored Turn 1 normal jump lift (~132px), got ${Math.round(normalLift)}px`
  );

  // Co-op jump peak matches Turn 1 COOP_BOOST_VY = -1080 (clearly higher than normal jump)
  const pCoop = createStickman('player', 700, floorY);
  const startCoopY = pCoop.points.pelvis.y;
  let minCoopY = startCoopY;
  stepStickmanPhysics(pCoop, world, { ...emptyInput(), coopPressed: true }, 1 / 60);
  for (let i = 0; i < 45; i++) {
    stepStickmanPhysics(pCoop, world, { ...emptyInput(), jumpHeld: true }, 1 / 60);
    minCoopY = Math.min(minCoopY, pCoop.points.pelvis.y);
  }
  const coopLift = startCoopY - minCoopY;
  assert.ok(
    coopLift > normalLift * 1.6 && coopLift < 360,
    `Expected restored Turn 1 co-op boost lift (>1.6x normal), got ${Math.round(coopLift)}px`
  );

  // Cling near top of Paint window stays classic outward-facing Fancy Pants pose
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const win = world.apps.find((a) => a.id === 'paint')!.currentRect;

  const clinger = createStickman('player', win.x - 13, win.y + 58);
  clinger.grounded = false;
  for (let i = 0; i < 10; i++) {
    stepStickmanPhysics(clinger, world, { ...emptyInput(), right: true }, 1 / 60);
  }
  assert.equal(clinger.wallClingSide, 1);
  assert.equal(clinger.facing, -1, 'Turn 1 wall cling always faces outward away from wall');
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

test('interact, pick/throw sword, and attack controls are completely independent', () => {
  const world = createDesktopWorld(1440, 900);
  const floorY = world.height - TASKBAR_HEIGHT;
  openAppFromStickman(world, 'notepad');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const notepad = world.apps.find((a) => a.id === 'notepad')!;

  // 1. Interact button away from UI never triggers attack/sword swing
  const away = createStickman('player', 900, floorY);
  away.hasSword = true;
  assert.equal(tryStartStickmanInteract(world, away), false);
  const interactEv = stepStickmanPhysics(away, world, { ...emptyInput(), interactPressed: true }, 1 / 60);
  assert.equal(interactEv.attacked, false, 'Interact must never trigger attack');
  assert.equal(away.swordSwingTimer, 0, 'Interact must never swing sword');
  assert.equal(away.attackTimer, 0, 'Interact must never punch/kick');

  // 2. Attack button next to Close X swings sword without interacting/closing the window
  const nearClose = createStickman('player', notepad.closeButtonRect.x, notepad.currentRect.y);
  nearClose.hasSword = true;
  const atkEv = stepStickmanPhysics(nearClose, world, { ...emptyInput(), attackPressed: true }, 1 / 60);
  assert.equal(atkEv.attacked, true);
  assert.ok(nearClose.swordSwingTimer > 0, 'Attack must swing sword');
  assert.equal(nearClose.interactReach, null, 'Attack must never initiate UI interact reach');
  assert.equal(notepad.status, 'open', 'Attacking near X must not close window');

  // 3. Dropped sword does NOT auto-pickup; explicit pickThrowPressed bends & reaches to pick it up & throws it to damage/stun & recover
  const cursor = createCursorEnemy(1440, 900);
  cursor.droppedSwords.push({
    id: 9001,
    x: 500,
    y: floorY - 4,
    vx: 0,
    vy: 0,
    angle: 0.12,
    grounded: true,
    length: 34,
    glowPhase: 0,
  });
  const thrower = createStickman('player', 500, floorY);
  const creatures: DrawnCreatureState[] = [];

  for (let i = 0; i < 20; i++) {
    stepStickmanPhysics(thrower, world, emptyInput(), 1 / 60);
    stepCursorAndCreatures(cursor, creatures, world, thrower, 1 / 60, false);
  }
  assert.equal(thrower.hasSword, false, 'Walking/standing on sword must NOT auto-pickup');
  assert.equal(cursor.droppedSwords.length, 1);

  // Explicit pick via pickThrowPressed starts bend-and-reach pickup
  const preHeadY = thrower.points.head.y;
  stepCursorAndCreatures(cursor, creatures, world, thrower, 1 / 60, true);
  assert.ok(thrower.swordPickupReach?.active, 'pickThrowPressed near sword must initiate bend-and-reach');

  let pickedUp = false;
  let maxHeadDrop = 0;
  for (let i = 0; i < 16; i++) {
    stepStickmanPhysics(thrower, world, emptyInput(), 1 / 60);
    maxHeadDrop = Math.max(maxHeadDrop, thrower.points.head.y - preHeadY);
    const ev = stepCursorAndCreatures(cursor, creatures, world, thrower, 1 / 60, false);
    if (ev.pickedUpSword) pickedUp = true;
  }
  assert.ok(maxHeadDrop > 2, 'Stickman must bend downward while reaching to pick up the sword');
  assert.equal(pickedUp, true, 'Bend-and-reach must complete sword pickup');
  assert.equal(thrower.hasSword, true);
  assert.equal(cursor.droppedSwords.length, 0);

  // Throw sword via pickThrowPressed at a Black Swordsman -> hits creature and drops back onto desktop
  const targetSwordsman = createSketchCreatureInPaint(notepad, 'blackSwordsman');
  for (let s = 0; s < targetSwordsman.steps.length; s++) {
    for (const ptIdx of targetSwordsman.steps[s].addPoints) targetSwordsman.drawnPointMask[ptIdx] = true;
    targetSwordsman.drawnSegments.push(...targetSwordsman.steps[s].segments);
  }
  targetSwordsman.completedSteps = targetSwordsman.steps.length;
  targetSwordsman.isComplete = true;
  targetSwordsman.status = 'active';
  targetSwordsman.hp = 35;
  for (const pt of targetSwordsman.points) {
    pt.x = 670;
    pt.y = floorY - 22;
    pt.prevX = pt.x;
    pt.prevY = pt.y;
  }
  creatures.push(targetSwordsman);

  thrower.facing = 1;
  cursor.x = 1200;
  cursor.y = 200;
  cursor.mode = 'drawing';
  // Quick tap must NOT throw sword
  const quickTapEv = stepCursorAndCreatures(cursor, creatures, world, thrower, 1 / 60, true);
  assert.equal(quickTapEv.threwSword, false, 'Quick tap must not throw held sword');
  assert.equal(thrower.hasSword, true);

  // Hold >= 0.20s and release throws the sword
  const throwEv = stepCursorAndCreatures(cursor, creatures, world, thrower, 1 / 60, {
    pressed: false,
    held: false,
    released: true,
    chargeTime: 0.25,
  });
  assert.equal(throwEv.threwSword, true, 'Held release while holding sword must throw it');
  assert.equal(thrower.hasSword, false);
  assert.equal(cursor.droppedSwords.length, 1);

  let hitCreature = false;
  for (let i = 0; i < 50; i++) {
    const ev = stepCursorAndCreatures(cursor, creatures, world, thrower, 1 / 60, false);
    if (ev.playerHitCreature) hitCreature = true;
  }
  assert.equal(hitCreature, true, 'Thrown sword must strike active creature in flight');
  assert.equal(creatures.length, 0, 'Thrown sword (42 dmg) should defeat 35 HP creature');
  assert.equal(cursor.droppedSwords.length, 1, 'Thrown sword must settle back for re-pickup');
  assert.equal(cursor.droppedSwords[0].grounded, true);
});

test('blackSwordsman drawing, zero-recoil merged attack/dash, no pinning/projectiles, and auto vs directed sword throw', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const paint = world.apps.find((a) => a.id === 'paint')!;
  const floorY = world.height - TASKBAR_HEIGHT;

  // 1. Verify Cursor stroke path tracing for blackSwordsman and no fastPincher/thrownProps exist
  const swordSketch = createSketchCreatureInPaint(paint, 'blackSwordsman');
  const pStart = getCursorStrokePosition(swordSketch, swordSketch.steps[0], 0);
  const pQuarter = getCursorStrokePosition(swordSketch, swordSketch.steps[0], 0.25);
  assert.ok(Math.hypot(pQuarter.x - pStart.x, pQuarter.y - pStart.y) > 4, 'Circle stroke path must trace perimeter');

  // 2. Closing Paint BEFORE sword step keeps partial limbs without sword & reduced HP (proximity alone does NOT interrupt)
  const player = createStickman('player', 140, floorY);
  const cursor = createCursorEnemy(1440, 900);
  assert.equal('thrownProps' in (cursor as unknown as Record<string, unknown>), false, 'Cursor must not carry thrownProps');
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
  // Interrupt before sword step ONLY by closing Paint via X
  closeAppFromStickman(world, 'paint');
  const intEv = stepCursorAndCreatures(cursor, creatures, world, player, 1 / 60);
  assert.equal(intEv.interruptedDrawing, true);
  assert.equal(creatures[0].isComplete, false);
  assert.equal(creatures[0].hasSword, false, 'Interrupted early Black Swordsman must not have sword');
  assert.ok(creatures[0].maxHp < 105, 'Interrupted creature must have reduced HP');

  // Reopen Paint for remainder of test
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  // 3. Merged Attack/Dash executes forward strike + dash with ZERO backward recoil
  const striker = createStickman('player', 400, floorY);
  striker.facing = 1;
  const startPelvisX = striker.points.pelvis.x;
  const atkEv = stepStickmanPhysics(striker, world, { ...emptyInput(), right: true, attackPressed: true }, 1 / 60);
  assert.equal(atkEv.attacked, true, 'Merged button must trigger attack');
  assert.equal(atkEv.dashed, true, 'Merged button must also trigger forward dash');
  for (let i = 0; i < 15; i++) {
    stepStickmanPhysics(striker, world, emptyInput(), 1 / 60);
    const vx = striker.points.pelvis.x - striker.points.pelvis.prevX;
    assert.ok(vx >= -0.001, `Strike must have zero backward recoil (vx=${vx.toFixed(4)})`);
  }
  assert.ok(striker.points.pelvis.x > startPelvisX + 15, 'Attack/Dash must advance forward cleanly');

  // 4. Complete Black Swordsman drops Black Sword on defeat; bend-and-reach pickup; swing stuns Cursor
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
  fighter.facing = 1;
  stepStickmanPhysics(fighter, world, { ...emptyInput(), right: true, attackPressed: true }, 1 / 60);
  const killEv = stepCursorAndCreatures(cursor, creatures, world, fighter, 1 / 60);
  assert.equal(killEv.creatureDispelled, true, 'Melee strike should defeat low-HP Black Swordsman');
  assert.equal(cursor.droppedSwords.length, 1, 'Defeated Black Swordsman must drop its Black Sword');

  cursor.grabCooldown = 5;
  for (let i = 0; i < 50; i++) {
    fighter.points.pelvis.x = cursor.droppedSwords[0]?.x ?? fighter.points.pelvis.x;
    const ev = stepCursorAndCreatures(cursor, creatures, world, fighter, 1 / 60, false);
    assert.equal(ev.pickedUpSword, false, 'Must not auto-pickup dropped sword without pressing Pick/Throw');
  }
  assert.equal(fighter.hasSword, false);

  stepCursorAndCreatures(cursor, creatures, world, fighter, 1 / 60, true);
  let fighterPicked = false;
  for (let i = 0; i < 16; i++) {
    stepStickmanPhysics(fighter, world, emptyInput(), 1 / 60);
    const ev = stepCursorAndCreatures(cursor, creatures, world, fighter, 1 / 60, false);
    if (ev.pickedUpSword) fighterPicked = true;
  }
  assert.equal(fighterPicked, true, 'Player should pick up dropped Black Sword via bend-and-reach');
  assert.equal(fighter.hasSword, true);

  cursor.x = fighter.points.pelvis.x + 28;
  cursor.y = fighter.points.pelvis.y;
  cursor.stunTimer = 0;
  stepStickmanPhysics(fighter, world, { ...emptyInput(), right: true, attackPressed: true }, 1 / 60);
  assert.ok(fighter.swordSwingTimer > 0, 'Attacking with Black Sword must trigger swordSwingTimer');
  stepCursorAndCreatures(cursor, creatures, world, fighter, 1 / 60);
  assert.ok(cursor.stunTimer > 0, 'Swinging Black Sword near Cursor must stun Cursor');

  // 5. Quick-tap targets nearest enemy; long-hold + directional aim targets aimed enemy
  const helper = (x: number, y: number, hp: number) => {
    const c = createSketchCreatureInPaint(paint, 'blackSwordsman');
    for (let s = 0; s < c.steps.length; s++) {
      for (const ptIdx of c.steps[s].addPoints) c.drawnPointMask[ptIdx] = true;
      c.drawnSegments.push(...c.steps[s].segments);
    }
    c.completedSteps = c.steps.length;
    c.isComplete = true;
    c.status = 'active';
    c.hp = hp;
    for (const pt of c.points) {
      pt.x = x;
      pt.y = y;
      pt.prevX = pt.x;
      pt.prevY = pt.y;
    }
    return c;
  };

  // Near enemy on right (dist ~120), far enemy on left (dist ~240)
  creatures.length = 0;
  cursor.droppedSwords.length = 0;
  cursor.mode = 'drawing'; // keep cursor out of candidate pool
  const nearRight = helper(720, floorY - 22, 60);
  const aimedLeft = helper(360, floorY - 22, 60);
  creatures.push(nearRight, aimedLeft);

  const aimer = createStickman('player', 600, floorY);
  aimer.hasSword = true;
  aimer.facing = -1;

  // Quick tap (chargeTime < 0.20): must NOT throw
  const tapEv = stepCursorAndCreatures(cursor, creatures, world, aimer, 1 / 60, {
    pressed: false,
    held: false,
    released: true,
    aimX: -1,
    aimY: 0,
    chargeTime: 0.05,
  });
  assert.equal(tapEv.threwSword, false, 'Quick tap release must not throw sword');
  assert.equal(aimer.hasSword, true);

  // Long hold release without directional input strictly follows player's facing (-1), NOT auto-aiming to nearRight
  const neutralHoldEv = stepCursorAndCreatures(cursor, creatures, world, aimer, 1 / 60, {
    pressed: false,
    held: false,
    released: true,
    aimX: 0,
    aimY: 0,
    chargeTime: 0.25,
  });
  assert.equal(neutralHoldEv.threwSword, true);
  assert.ok(cursor.droppedSwords[0].vx < -200, 'Neutral hold-throw must follow player facing left instead of auto-aiming to nearRight');

  // Long hold + explicit aim right: aims strictly in the chosen right direction
  cursor.droppedSwords.length = 0;
  aimer.hasSword = true;
  aimer.facing = -1;
  stepCursorAndCreatures(cursor, creatures, world, aimer, 1 / 60, {
    pressed: false,
    held: true,
    released: false,
    aimX: 1,
    aimY: 0,
    chargeTime: 0.25,
  });
  assert.equal(aimer.swordThrowAiming, true, 'Long hold must enter swordThrowAiming pose');
  const holdThrowEv = stepCursorAndCreatures(cursor, creatures, world, aimer, 1 / 60, {
    pressed: false,
    held: false,
    released: true,
    aimX: 1,
    aimY: 0,
    chargeTime: 0.25,
  });
  assert.equal(holdThrowEv.threwSword, true);
  assert.ok(cursor.droppedSwords[0].vx > 200, 'Held + aimed throw must launch in the aimed right direction');
});



