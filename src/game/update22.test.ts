import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addBrowserTab,
  closeAppFromStickman,
  createDesktopWorld,
  executeInteractTarget,
  getHighlightedInteractTarget,
  minimizeAppFromStickman,
  navigateBrowserPage,
  openAppFromStickman,
  scrollTaskManagerBy,
  setSystemWifiConnected,
  stepDesktopWorld,
  toggleMaximizeAppFromStickman,
  toggleNotificationPanel,
  toggleSystemWifi,
} from './desktopState';
import {
  BASE_SYSTEM_CPU,
  BROWSER_TAB_ACTIVE_CPU,
  BROWSER_TAB_IDLE_CPU,
  CPU_DELTA_INDICATOR_DURATION,
  CPU_HIGH_LOAD_THRESHOLD,
  DRAWING_ACTIVE_CPU,
  LARGE_WINDOW_CPU,
  LOOSE_ITEM_CPU,
  RECYCLE_BIN_DELETE_CPU_DELTA,
  SMALL_WINDOW_CPU,
  STORE_ANTIVIRUS_CPU_DELTA,
  WIFI_OFF_CPU_DELTA,
  calculateCpuBreakdown,
  isCpuOverHighLoadThreshold,
  syncSystemMetricsCpu,
} from './systemCpu';
import { createCursorEnemy } from './cursorAi';
import { createRoomState, joinRoomState, selectRoomCharacter, startRoomMatch } from './lobbyState';
import { handlePeerHostMessage } from '../net/peerRoomProtocol';
import { createStickman } from './physics';
import { Stickman, StickPointKey } from './types';

function placeStickman(st: Stickman, cx: number, cy: number): void {
  const dx = cx - st.points.pelvis.x;
  const dy = cy - st.points.pelvis.y;
  for (const k of Object.keys(st.points) as StickPointKey[]) {
    st.points[k].x += dx;
    st.points[k].y += dy;
    st.points[k].prevX = st.points[k].x;
    st.points[k].prevY = st.points[k].y;
  }
}

test('Notification Panel opens via Date/Time tray click or stickman interact and toggles Wi-Fi with -5% / +5% CPU', () => {
  const world = createDesktopWorld(1420, 820);
  assert.equal(world.systemMetrics.cpuUsage, BASE_SYSTEM_CPU);
  assert.equal(world.systemMetrics.wifiConnected, true);
  assert.equal(world.notificationPanel.isOpen, false);

  // Stickman standing near bottom-right Date/Time tray targets 'trayDateTime'
  const stickman = createStickman('player', world.systemMetrics.dateIconRect.x + 12, world.height - world.taskbarHeight - 18);
  placeStickman(
    stickman,
    world.systemMetrics.dateIconRect.x + world.systemMetrics.dateIconRect.width * 0.5,
    world.height - world.taskbarHeight - 16
  );
  const hlDate = getHighlightedInteractTarget(world, stickman);
  assert.equal(hlDate?.kind, 'trayDateTime');

  executeInteractTarget(world, {
    active: true,
    limb: 'foot',
    side: 'right',
    targetX: hlDate!.rect.x + 10,
    targetY: hlDate!.rect.y + 10,
    elapsed: 0.3,
    duration: 0.3,
    triggered: false,
    targetKind: 'trayDateTime',
  });
  assert.equal(world.notificationPanel.isOpen, true);

  for (let i = 0; i < 20; i++) {
    stepDesktopWorld(world, 0.05);
  }
  assert.ok(world.notificationPanel.animProgress > 0.95);
  assert.ok(world.notificationPanel.wifiToggleRect.width > 100);

  // Stickman near notification panel Wi-Fi button targets 'notificationWifi'
  placeStickman(
    stickman,
    world.notificationPanel.wifiToggleRect.x + 60,
    world.notificationPanel.wifiToggleRect.y + 20
  );
  const hlWifi = getHighlightedInteractTarget(world, stickman);
  assert.equal(hlWifi?.kind, 'notificationWifi');

  // Turning Wi-Fi OFF drops CPU by 5% immediately and spawns -5% top indicator
  toggleSystemWifi(world);
  assert.equal(world.systemMetrics.wifiConnected, false);
  assert.equal(world.systemMetrics.cpuUsage, BASE_SYSTEM_CPU + WIFI_OFF_CPU_DELTA);
  assert.equal(world.systemMetrics.cpuDeltaIndicator?.delta, -5);
  assert.equal(world.systemMetrics.cpuDeltaIndicator?.totalAfter, 5);

  // Turning Wi-Fi back ON restores +5% CPU and spawns +5% indicator
  toggleSystemWifi(world);
  assert.equal(world.systemMetrics.wifiConnected, true);
  assert.equal(world.systemMetrics.cpuUsage, BASE_SYSTEM_CPU);
  assert.equal(world.systemMetrics.cpuDeltaIndicator?.delta, 5);
  assert.equal(world.systemMetrics.cpuDeltaIndicator?.totalAfter, 10);

  // Delta indicator smoothly expires after CPU_DELTA_INDICATOR_DURATION
  for (let i = 0; i < 30; i++) {
    stepDesktopWorld(world, 0.1);
  }
  assert.ok(CPU_DELTA_INDICATOR_DURATION >= 1.5);
  assert.equal(world.systemMetrics.cpuDeltaIndicator, null);

  toggleNotificationPanel(world, false);
  assert.equal(world.notificationPanel.isOpen, false);
});

test('CPU accounting tracks small/large windows, active Paint drawing, loose items, and idle vs active Browser tabs', () => {
  const world = createDesktopWorld(1420, 820);
  const cursor = createCursorEnemy(world.width, world.height);

  // 1. Open small window (Notepad -> +3%)
  openAppFromStickman(world, 'notepad');
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(world.systemMetrics.cpuUsage, BASE_SYSTEM_CPU + SMALL_WINDOW_CPU);
  assert.equal(world.systemMetrics.cpuDeltaIndicator?.delta, 3);

  // 2. Maximize Notepad -> becomes Large Window (+6%, delta +3 over small)
  toggleMaximizeAppFromStickman(world, 'notepad');
  for (let i = 0; i < 20; i++) stepDesktopWorld(world, 0.05);
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(world.systemMetrics.cpuUsage, BASE_SYSTEM_CPU + LARGE_WINDOW_CPU);
  assert.equal(world.systemMetrics.cpuDeltaIndicator?.delta, 3);
  toggleMaximizeAppFromStickman(world, 'notepad');
  for (let i = 0; i < 20; i++) stepDesktopWorld(world, 0.05);

  // 3. Open Paint Studio (small +3%) and activate cursor drawing (+3%)
  openAppFromStickman(world, 'paint');
  cursor.mode = 'drawing';
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(
    world.systemMetrics.cpuUsage,
    BASE_SYSTEM_CPU + SMALL_WINDOW_CPU * 2 + DRAWING_ACTIVE_CPU
  );

  // Expanded Paint Studio (customExpandLevel >= 0.8) counts as Large Window (+6%)
  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  paintApp.customExpandLevel = 1;
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(
    world.systemMetrics.cpuUsage,
    BASE_SYSTEM_CPU + SMALL_WINDOW_CPU + LARGE_WINDOW_CPU + DRAWING_ACTIVE_CPU
  );

  // Reset Paint & cursor drawing
  paintApp.customExpandLevel = 0;
  cursor.mode = 'stalk';
  closeAppFromStickman(world, 'notepad');
  closeAppFromStickman(world, 'paint');
  for (let i = 0; i < 25; i++) stepDesktopWorld(world, 0.05);
  assert.equal(world.systemMetrics.cpuUsage, BASE_SYSTEM_CPU);

  // 4. Loose / thrown items (+1% each)
  world.notepad.letters[0].status = 'thrown';
  world.paintTools![0].status = 'carried';
  world.browser.secretBrush.status = 'thrown';
  world.downloadedFile.active = true;
  cursor.droppedSwords.push({
    id: 1,
    x: 400,
    y: 400,
    vx: 0,
    vy: 0,
    angle: 0,
    grounded: true,
    length: 44,
    glowPhase: 0,
  });
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(world.systemMetrics.cpuUsage, BASE_SYSTEM_CPU + 5 * LOOSE_ITEM_CPU);

  // Clear loose items
  world.notepad.letters[0].status = 'docked';
  world.paintTools![0].status = 'docked';
  world.browser.secretBrush.status = 'docked';
  world.downloadedFile.active = false;
  cursor.droppedSwords = [];
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(world.systemMetrics.cpuUsage, BASE_SYSTEM_CPU);

  // 5. Browser (Large Window +6%) initially refreshing (+6% active tab) then settles to 1 idle New Tab (+3%)
  openAppFromStickman(world, 'browser');
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(
    world.systemMetrics.cpuUsage,
    BASE_SYSTEM_CPU + LARGE_WINDOW_CPU + BROWSER_TAB_ACTIVE_CPU
  );
  world.browser.refreshTimer = 0;
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(
    world.systemMetrics.cpuUsage,
    BASE_SYSTEM_CPU + LARGE_WINDOW_CPU + BROWSER_TAB_IDLE_CPU
  );

  // Add second tab & navigate it to 'content' -> active tab (+6%)
  addBrowserTab(world, 'newtab');
  world.browser.refreshTimer = 0;
  navigateBrowserPage(world, 'content');
  syncSystemMetricsCpu(world, { cursor, creatures: [] });
  assert.equal(
    world.systemMetrics.cpuUsage,
    BASE_SYSTEM_CPU + LARGE_WINDOW_CPU + BROWSER_TAB_IDLE_CPU + BROWSER_TAB_ACTIVE_CPU
  );

  // Confirm reserved constants/threshold helper exist & stay inactive by default
  assert.equal(STORE_ANTIVIRUS_CPU_DELTA, 10);
  assert.equal(RECYCLE_BIN_DELETE_CPU_DELTA, -10);
  assert.equal(CPU_HIGH_LOAD_THRESHOLD, 29);
  assert.equal(isCpuOverHighLoadThreshold(29), false);
  assert.equal(isCpuOverHighLoadThreshold(30), true);
  assert.equal(isCpuOverHighLoadThreshold(world.systemMetrics.cpuUsage), false); // 10+6+3+6 = 25
});

test('Start Menu contains Settings, Settings launches Task Manager, and Task Manager itemizes live CPU including itself', () => {
  const world = createDesktopWorld(1420, 820);

  // Settings & Task Manager start hidden from taskbar
  const settingsApp = world.apps.find((a) => a.id === 'settings')!;
  const tmApp = world.apps.find((a) => a.id === 'taskManager')!;
  assert.equal(settingsApp.pinnedToTaskbar, false);
  assert.equal(tmApp.pinnedToTaskbar, false);
  assert.equal(settingsApp.taskbarRect.width, 0);
  assert.equal(tmApp.taskbarRect.width, 0);

  // Open Start Menu -> Settings entry present after core items
  world.startMenu.isOpen = true;
  for (let i = 0; i < 15; i++) stepDesktopWorld(world, 0.05);
  const startIds = world.startMenu.itemRects.map((item) => item.id);
  assert.deepEqual(startIds, ['notepad', 'paint', 'browser', 'terminal', 'settings']);

  // Click/open Settings from Start Menu
  assert.equal(openAppFromStickman(world, 'settings'), true);
  for (let i = 0; i < 15; i++) stepDesktopWorld(world, 0.05);
  assert.equal(settingsApp.status, 'open');
  assert.ok(settingsApp.taskbarRect.width > 0);
  assert.ok(world.settingsWindow.taskManagerButtonRect.width > 120);
  assert.ok(world.settingsWindow.wifiToggleRect.width > 120);

  // Stickman inside/near Settings can target 'settingsTaskManager'
  const stickman = createStickman('player', 300, 300);
  placeStickman(
    stickman,
    world.settingsWindow.taskManagerButtonRect.x + 60,
    world.settingsWindow.taskManagerButtonRect.y + 18
  );
  const hlTm = getHighlightedInteractTarget(world, stickman);
  assert.equal(hlTm?.kind, 'settingsTaskManager');

  executeInteractTarget(world, {
    active: true,
    limb: 'hand',
    side: 'right',
    targetX: hlTm!.rect.x + 20,
    targetY: hlTm!.rect.y + 14,
    elapsed: 0.3,
    duration: 0.3,
    triggered: false,
    targetKind: 'settingsTaskManager',
    appId: 'settings',
  });
  for (let i = 0; i < 15; i++) stepDesktopWorld(world, 0.05);

  assert.equal(tmApp.status, 'open');
  assert.ok(tmApp.taskbarRect.width > 0);
  assert.ok(world.taskManagerWindow.listRect.height > 80);

  // Total CPU = Base (10) + Settings (3) + Task Manager (3) = 16%
  const breakdown = calculateCpuBreakdown(world);
  assert.equal(breakdown.totalCpu, 16);
  assert.ok(breakdown.items.some((i) => i.id === 'window-settings' && i.cpuPercent === 3));
  assert.ok(breakdown.items.some((i) => i.id === 'window-taskManager' && i.cpuPercent === 3));

  // Maximize Task Manager -> Task Manager now counts as Large Window (+6%), total = 19%
  toggleMaximizeAppFromStickman(world, 'taskManager');
  for (let i = 0; i < 20; i++) stepDesktopWorld(world, 0.05);
  const maxBreakdown = calculateCpuBreakdown(world);
  assert.equal(maxBreakdown.totalCpu, 19);
  assert.ok(maxBreakdown.items.some((i) => i.id === 'window-taskManager' && i.cpuPercent === 6));

  // Restore Task Manager, open Browser with 2 tabs, toggle Wi-Fi OFF -> exceeds 29% threshold when enough processes open
  toggleMaximizeAppFromStickman(world, 'taskManager');
  openAppFromStickman(world, 'browser');
  addBrowserTab(world, 'content');
  openAppFromStickman(world, 'terminal');
  for (let i = 0; i < 20; i++) stepDesktopWorld(world, 0.05);
  // Base(10) + Settings(3) + TM(3) + Browser(6) + Tab1(3) + Tab2(6) + Terminal(3) = 34% (>29% threshold)
  assert.ok(world.systemMetrics.cpuUsage > CPU_HIGH_LOAD_THRESHOLD);
  assert.equal(isCpuOverHighLoadThreshold(world.systemMetrics.cpuUsage), true);

  setSystemWifiConnected(world, false);
  assert.equal(world.systemMetrics.cpuBreakdown?.items.some((i) => i.category === 'wifiOff'), true);

  // Scrolling Task Manager works cleanly within bounds
  scrollTaskManagerBy(world, 999);
  assert.ok(world.taskManagerWindow.scrollOffset <= world.taskManagerWindow.maxScroll);

  // Minimizing and closing unpinned windows updates taskbar presence cleanly
  minimizeAppFromStickman(world, 'settings');
  for (let i = 0; i < 15; i++) stepDesktopWorld(world, 0.05);
  assert.equal(settingsApp.status, 'minimized');
  assert.ok(settingsApp.taskbarRect.width > 0);
  openAppFromStickman(world, 'settings');
  for (let i = 0; i < 15; i++) stepDesktopWorld(world, 0.05);
  closeAppFromStickman(world, 'settings');
  for (let i = 0; i < 20; i++) stepDesktopWorld(world, 0.05);
  assert.equal(settingsApp.status, 'closed');
  assert.equal(settingsApp.taskbarRect.width, 0);
});

test('PeerJS room protocol relays game:wifi_sync across playing peers', () => {
  const room = createRoomState('WIFI42', 'online', 'host-1', 'Host');
  selectRoomCharacter(room, 'host-1', 'orange');
  joinRoomState(room, 'guest-2', 'Guest');
  selectRoomCharacter(room, 'guest-2', 'blue');
  startRoomMatch(room, 'host-1');

  const res = handlePeerHostMessage(room, 'guest-2', {
    type: 'game:wifi_sync',
    wifiConnected: false,
  });
  assert.equal(res.broadcastState, false);
  assert.deepEqual(res.relayWifiSync, {
    clientId: 'guest-2',
    wifiConnected: false,
  });
});
