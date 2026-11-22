import {
  AppId,
  BrowserPageEntry,
  BrowserPageKind,
  BrowserTab,
  BrowserWindowState,
  CharacterId,
  ContextMenuItem,
  ContextMenuOptionId,
  DesktopWorld,
  InteractReachState,
  Rect,
  Stickman,
  TaskbarApp,
} from './types';

export const TASKBAR_HEIGHT = 54;
export const WINDOW_TITLEBAR_HEIGHT = 40;
export const CLOSE_BTN_WIDTH = 36;
export const CLOSE_BTN_HEIGHT = 28;
export const START_MENU_AUTO_CLOSE_SECONDS = 3.5;
const SCREEN_WINDOW_MARGIN = 8;

const BROWSER_PAGES: Record<BrowserPageKind, BrowserPageEntry> = {
  stage: {
    pageKind: 'stage',
    title: 'Animator Stage',
    url: 'https://stickos.local/animator-stage',
    accent: '#34D399',
  },
  docs: {
    pageKind: 'docs',
    title: 'StickOS Docs',
    url: 'https://docs.stickos.local/verlet-guide',
    accent: '#38BDF8',
  },
  lab: {
    pageKind: 'lab',
    title: 'Physics Lab',
    url: 'https://lab.stickos.local/collisions',
    accent: '#A78BFA',
  },
  newtab: {
    pageKind: 'newtab',
    title: 'New Tab',
    url: 'https://home.stickos.local/newtab',
    accent: '#F59E0B',
  },
};

function createBrowserTab(id: number, pageKind: BrowserPageKind): BrowserTab {
  const entry = BROWSER_PAGES[pageKind];
  return {
    id,
    title: entry.title,
    url: entry.url,
    accent: entry.accent,
    pageKind: entry.pageKind,
    history: [{ ...entry }],
    historyIndex: 0,
  };
}

export function createDefaultBrowserState(): BrowserWindowState {
  return {
    tabs: [createBrowserTab(1, 'stage'), createBrowserTab(2, 'docs')],
    activeTabId: 1,
    nextTabId: 3,
    refreshTimer: 0,
    tabRects: [],
    newTabButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    backButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    forwardButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    refreshButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    addressBarRect: { x: 0, y: 0, width: 0, height: 0 },
    quickLinkRects: [],
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutBack(t: number): number {
  const c1 = 1.25;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function pointInRect(px: number, py: number, r: Rect, pad = 0): boolean {
  return (
    px >= r.x - pad &&
    px <= r.x + r.width + pad &&
    py >= r.y - pad &&
    py <= r.y + r.height + pad
  );
}

export function createDesktopWorld(width: number, height: number): DesktopWorld {
  const apps: TaskbarApp[] = [
    {
      id: 'notepad',
      title: 'المفكرة — Notepad',
      shortLabel: 'المفكرة',
      accent: '#38BDF8',
      initialMinimized: true,
      status: 'minimized',
      taskbarRect: { x: 0, y: 0, width: 110, height: 38 },
      windowLayout: {
        xRatio: 0.05,
        yRatio: 0.75,
        wRatio: 0.30,
        hRatio: 0.27,
        minW: 240,
        minH: 155,
        maxW: 432,
        maxH: 216,
      },
      animProgress: 0,
      isMaximized: false,
      maximizeProgress: 0,
      pushOffsetX: 0,
      pushVx: 0,
      dragOffsetY: 0,
      dragVy: 0,
      prevRect: { x: 0, y: 0, width: 0, height: 0 },
      currentRect: { x: 0, y: 0, width: 0, height: 0 },
      minimizeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      maximizeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      closeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      minimizeHitFlash: 0,
      maximizeHitFlash: 0,
      xHitFlash: 0,
      openBounce: 0,
      interactionPulse: 0,
    },
    {
      id: 'paint',
      title: 'الرسام — Paint Studio',
      shortLabel: 'الرسام',
      accent: '#FB923C',
      initialMinimized: false,
      status: 'closed',
      taskbarRect: { x: 0, y: 0, width: 110, height: 38 },
      windowLayout: {
        xRatio: 0.36,
        yRatio: 0.56,
        wRatio: 0.31,
        hRatio: 0.27,
        minW: 250,
        minH: 165,
        maxW: 430,
        maxH: 215,
      },
      animProgress: 0,
      isMaximized: false,
      maximizeProgress: 0,
      pushOffsetX: 0,
      pushVx: 0,
      dragOffsetY: 0,
      dragVy: 0,
      prevRect: { x: 0, y: 0, width: 0, height: 0 },
      currentRect: { x: 0, y: 0, width: 0, height: 0 },
      minimizeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      maximizeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      closeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      minimizeHitFlash: 0,
      maximizeHitFlash: 0,
      xHitFlash: 0,
      openBounce: 0,
      interactionPulse: 0,
    },
    {
      id: 'browser',
      title: 'المتصفح — Animator Web',
      shortLabel: 'المتصفح',
      accent: '#34D399',
      initialMinimized: true,
      status: 'minimized',
      taskbarRect: { x: 0, y: 0, width: 110, height: 38 },
      windowLayout: {
        xRatio: 0.10,
        yRatio: 0.12,
        wRatio: 0.36,
        hRatio: 0.36,
        minW: 290,
        minH: 205,
        maxW: 500,
        maxH: 300,
      },
      animProgress: 0,
      isMaximized: false,
      maximizeProgress: 0,
      pushOffsetX: 0,
      pushVx: 0,
      dragOffsetY: 0,
      dragVy: 0,
      prevRect: { x: 0, y: 0, width: 0, height: 0 },
      currentRect: { x: 0, y: 0, width: 0, height: 0 },
      minimizeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      maximizeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      closeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      minimizeHitFlash: 0,
      maximizeHitFlash: 0,
      xHitFlash: 0,
      openBounce: 0,
      interactionPulse: 0,
    },
    {
      id: 'terminal',
      title: 'الطرفية — System Shell',
      shortLabel: 'الطرفية',
      accent: '#A78BFA',
      initialMinimized: false,
      status: 'closed',
      taskbarRect: { x: 0, y: 0, width: 110, height: 38 },
      windowLayout: {
        xRatio: 0.68,
        yRatio: 0.70,
        wRatio: 0.29,
        hRatio: 0.28,
        minW: 240,
        minH: 170,
        maxW: 440,
        maxH: 235,
      },
      animProgress: 0,
      isMaximized: false,
      maximizeProgress: 0,
      pushOffsetX: 0,
      pushVx: 0,
      dragOffsetY: 0,
      dragVy: 0,
      prevRect: { x: 0, y: 0, width: 0, height: 0 },
      currentRect: { x: 0, y: 0, width: 0, height: 0 },
      minimizeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      maximizeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      closeButtonRect: { x: 0, y: 0, width: CLOSE_BTN_WIDTH, height: CLOSE_BTN_HEIGHT },
      minimizeHitFlash: 0,
      maximizeHitFlash: 0,
      xHitFlash: 0,
      openBounce: 0,
      interactionPulse: 0,
    },
  ];

  const world: DesktopWorld = {
    width,
    height,
    taskbarHeight: TASKBAR_HEIGHT,
    apps,
    windowOrder: apps.map((a) => a.id),
    startMenu: {
      isOpen: false,
      animProgress: 0,
      autoCloseTimer: 0,
      buttonRect: { x: 12, y: height - TASKBAR_HEIGHT + 7, width: 40, height: 40 },
      targetMenuRect: { x: 12, y: height - TASKBAR_HEIGHT - 220, width: 220, height: 212 },
      prevMenuRect: { x: 12, y: height - TASKBAR_HEIGHT, width: 220, height: 0 },
      menuRect: { x: 12, y: height - TASKBAR_HEIGHT, width: 220, height: 0 },
      itemRects: [],
    },
    openCount: 0,
    closedCount: 0,
    systemMetrics: {
      cpuUsage: 18,
      temperatureC: 42,
      wifiConnected: true,
      languageCode: 'EN',
      antivirusActive: true,
      cpuIconRect: { x: 0, y: 0, width: 56, height: 32 },
      tempIconRect: { x: 0, y: 0, width: 58, height: 32 },
      wifiIconRect: { x: 0, y: 0, width: 28, height: 32 },
      dateIconRect: { x: 0, y: 0, width: 54, height: 32 },
      languageIconRect: { x: 0, y: 0, width: 30, height: 32 },
      shieldIconRect: { x: 0, y: 0, width: 28, height: 32 },
    },
    contextMenu: {
      isOpen: false,
      x: 0,
      y: 0,
      width: 214,
      height: 152,
      targetKind: 'desktop',
      targetCharacterId: null,
      hoveredIndex: -1,
      items: [],
      autoCloseTimer: 0,
      lastTriggeredId: null,
      lastTriggeredFlash: 0,
      pendingOptionId: null,
      pendingTriggerStickmanId: null,
      pendingPressTimer: 0,
      pendingPressDuration: 0.14,
    },
    recycleBin: {
      rect: { x: 24, y: 82, width: 58, height: 64 },
      trappedCharacterId: null,
      rescueHits: 0,
      hitsRequired: 3,
      hitCooldown: 0,
      shakeTimer: 0,
      hitFlash: 0,
      ejectAnimTimer: 0,
    },
    selectionCages: [],
    browser: createDefaultBrowserState(),
  };

  layoutDesktopWorld(world, width, height);
  return world;
}

export function resolveBaseWindowRect(app: TaskbarApp, width: number, height: number): Rect {
  const playHeight = Math.max(260, height - TASKBAR_HEIGHT);
  const w = clamp(
    width * app.windowLayout.wRatio,
    app.windowLayout.minW,
    Math.min(app.windowLayout.maxW, width - 28)
  );
  const h = clamp(
    playHeight * app.windowLayout.hRatio,
    app.windowLayout.minH,
    Math.min(app.windowLayout.maxH, playHeight - 40)
  );
  const x = clamp(width * app.windowLayout.xRatio, 14, Math.max(14, width - w - 14));
  const y = clamp(playHeight * app.windowLayout.yRatio, 16, Math.max(16, playHeight - h - 12));
  return { x, y, width: w, height: h };
}

export function resolveMaximizedWindowRect(width: number, height: number): Rect {
  const marginX = Math.min(82, Math.max(48, Math.round(width * 0.056)));
  const topY = Math.min(72, Math.max(62, Math.round(height * 0.08)));
  const bottomGap = Math.min(96, Math.max(78, Math.round(height * 0.106)));
  const bottomY = Math.max(topY + 180, height - TASKBAR_HEIGHT - bottomGap);
  return {
    x: marginX,
    y: topY,
    width: Math.max(240, width - marginX * 2),
    height: Math.max(180, bottomY - topY),
  };
}

export function resolveTargetWindowRect(app: TaskbarApp, width: number, height: number): Rect {
  const base = resolveBaseWindowRect(app, width, height);
  const minX = SCREEN_WINDOW_MARGIN;
  const maxX = Math.max(SCREEN_WINDOW_MARGIN, width - base.width - SCREEN_WINDOW_MARGIN);
  const x = clamp(base.x + app.pushOffsetX, minX, maxX);
  app.pushOffsetX = x - base.x;

  const minY = SCREEN_WINDOW_MARGIN;
  const maxY = Math.max(SCREEN_WINDOW_MARGIN, height - TASKBAR_HEIGHT - base.height - 4);
  const y = clamp(base.y + app.dragOffsetY, minY, maxY);
  app.dragOffsetY = y - base.y;

  const normalRect: Rect = { x, y, width: base.width, height: base.height };
  if (app.maximizeProgress <= 0.001) {
    return normalRect;
  }

  const maxRect = resolveMaximizedWindowRect(width, height);
  const mt = clamp(app.maximizeProgress, 0, 1);
  const easedMt = mt * mt * (3 - 2 * mt);
  return {
    x: lerp(normalRect.x, maxRect.x, easedMt),
    y: lerp(normalRect.y, maxRect.y, easedMt),
    width: lerp(normalRect.width, maxRect.width, easedMt),
    height: lerp(normalRect.height, maxRect.height, easedMt),
  };
}

function updateStartMenuCurrentRect(world: DesktopWorld): void {
  const sm = world.startMenu;
  const barY = world.height - world.taskbarHeight;
  sm.prevMenuRect = { ...sm.menuRect };

  if (sm.animProgress <= 0.001) {
    sm.menuRect = {
      x: sm.targetMenuRect.x,
      y: barY,
      width: sm.targetMenuRect.width,
      height: 0,
    };
    return;
  }

  const t = clamp(sm.animProgress, 0, 1);
  const curH = sm.targetMenuRect.height * t;
  sm.menuRect = {
    x: sm.targetMenuRect.x,
    y: barY - 6 - curH,
    width: sm.targetMenuRect.width,
    height: curH,
  };

  const compact = world.width < 640;
  const menuW = compact ? 196 : 228;
  sm.itemRects = world.apps.map((app, idx) => ({
    id: app.id,
    rect: {
      x: sm.menuRect.x + 10,
      y: sm.menuRect.y + 44 + idx * 40,
      width: menuW - 20,
      height: 34,
    },
  }));
}

export function layoutDesktopWorld(world: DesktopWorld, width: number, height: number): void {
  world.width = width;
  world.height = height;
  const barY = height - world.taskbarHeight;
  const compact = width < 640;

  // Small square Start button in bottom taskbar
  const startSize = 40;
  const startX = 12;
  world.startMenu.buttonRect = {
    x: startX,
    y: barY + (world.taskbarHeight - startSize) * 0.5,
    width: startSize,
    height: startSize,
  };

  // Bottom-right taskbar system tray icons: CPU, Temperature, Antivirus Shield, Wi-Fi, Language, Date (to the left of clock)
  const clockReserve = compact ? 46 : 58;
  const iconH = compact ? 28 : 30;
  const iconY = barY + (world.taskbarHeight - iconH) * 0.5;
  const trayGap = compact ? 7 : 11;
  const dateW = compact ? 24 : 50;
  const langW = compact ? 22 : 24;
  const wifiW = compact ? 20 : 22;
  const shieldW = compact ? 20 : 22;
  const tempW = compact ? 20 : 22;
  const cpuW = compact ? 22 : 24;

  const dateX = width - clockReserve - dateW - (compact ? 6 : 8);
  const langX = dateX - langW - trayGap;
  const wifiX = langX - wifiW - trayGap;
  const shieldX = wifiX - shieldW - trayGap;
  const tempX = shieldX - tempW - trayGap;
  const cpuX = tempX - cpuW - trayGap;

  world.systemMetrics.dateIconRect = { x: dateX, y: iconY, width: dateW, height: iconH };
  world.systemMetrics.languageIconRect = { x: langX, y: iconY, width: langW, height: iconH };
  world.systemMetrics.wifiIconRect = { x: wifiX, y: iconY, width: wifiW, height: iconH };
  world.systemMetrics.shieldIconRect = { x: shieldX, y: iconY, width: shieldW, height: iconH };
  world.systemMetrics.tempIconRect = { x: tempX, y: iconY, width: tempW, height: iconH };
  world.systemMetrics.cpuIconRect = { x: cpuX, y: iconY, width: cpuW, height: iconH };

  const trayReserve = Math.max(compact ? 226 : 292, width - cpuX + 10);
  const availableW = Math.max(150, width - (startX + startSize + 14) - trayReserve);
  const gap = compact ? 5 : 10;
  const slotW = clamp(
    (availableW - gap * (world.apps.length - 1)) / world.apps.length,
    36,
    compact ? 84 : 126
  );

  let cursorX = startX + startSize + (compact ? 8 : 14);
  for (const app of world.apps) {
    app.taskbarRect = {
      x: cursorX,
      y: barY + 7,
      width: slotW,
      height: 40,
    };
    cursorX += slotW + gap;
  }

  // Top-left corner Recycle Bin desktop icon (clear of HUD utility bar and windows)
  world.recycleBin.rect = {
    x: 24,
    y: Math.min(82, Math.max(66, Math.round(height * 0.105))),
    width: 58,
    height: 64,
  };

  const menuW = compact ? 196 : 228;
  const menuH = 216;
  const menuX = 12;
  const menuY = Math.max(20, barY - menuH - 6);
  world.startMenu.targetMenuRect = { x: menuX, y: menuY, width: menuW, height: menuH };
  updateStartMenuCurrentRect(world);

  for (const app of world.apps) {
    updateAppCurrentRect(app, width, height);
  }
  updateBrowserLayoutRects(world);
}

const CONTEXT_MENU_DEFINITIONS: Array<{
  id: ContextMenuOptionId;
  label: string;
  isEmptySlot: boolean;
}> = [
  { id: 'open', label: 'Open', isEmptySlot: false },
  { id: 'refresh', label: 'Refresh', isEmptySlot: false },
  { id: 'fix', label: 'Fix', isEmptySlot: false },
  { id: 'delete', label: 'Delete', isEmptySlot: false },
  { id: 'empty1', label: '<empty>', isEmptySlot: true },
  { id: 'empty2', label: '<empty>', isEmptySlot: true },
  { id: 'promote', label: 'Give super power', isEmptySlot: false },
  { id: 'recycle', label: 'Recycle', isEmptySlot: false },
  { id: 'empty3', label: '<empty>', isEmptySlot: true },
];

export function openContextMenu(
  world: DesktopWorld,
  rawX: number,
  rawY: number,
  targetKind: 'desktop' | 'recycleBin' | 'stickman' = 'desktop',
  targetCharacterId: CharacterId | null = null
): void {
  const menuW = 196;
  const rowH = 26;
  const padY = 5;
  const sepGap = 6;
  const menuH = padY * 2 + CONTEXT_MENU_DEFINITIONS.length * rowH + sepGap * 2;

  const x = clamp(rawX, 8, Math.max(8, world.width - menuW - 8));
  const y = clamp(rawY, 8, Math.max(8, world.height - world.taskbarHeight - menuH - 8));

  const items: ContextMenuItem[] = CONTEXT_MENU_DEFINITIONS.map((def, idx) => {
    const extraSep = (idx >= 4 ? sepGap : 0) + (idx >= 6 ? sepGap : 0);
    return {
      id: def.id,
      label: def.label,
      isEmptySlot: def.isEmptySlot,
      rect: {
        x: x + 2,
        y: y + padY + idx * rowH + extraSep,
        width: menuW - 4,
        height: rowH,
      },
      hitFlash: 0,
    };
  });

  world.contextMenu = {
    isOpen: true,
    x,
    y,
    width: menuW,
    height: menuH,
    targetKind,
    targetCharacterId,
    hoveredIndex: -1,
    items,
    autoCloseTimer: 7.5,
    lastTriggeredId: world.contextMenu.lastTriggeredId,
    lastTriggeredFlash: world.contextMenu.lastTriggeredFlash,
    pendingOptionId: null,
    pendingTriggerStickmanId: null,
    pendingPressTimer: 0,
    pendingPressDuration: 0.14,
  };
}

export function closeContextMenu(world: DesktopWorld): void {
  world.contextMenu.isOpen = false;
  world.contextMenu.hoveredIndex = -1;
  world.contextMenu.autoCloseTimer = 0;
  world.contextMenu.pendingOptionId = null;
  world.contextMenu.pendingTriggerStickmanId = null;
  world.contextMenu.pendingPressTimer = 0;
}

export function updateContextMenuHover(
  world: DesktopWorld,
  cursorX: number,
  cursorY: number
): number {
  const cm = world.contextMenu;
  if (!cm.isOpen) {
    cm.hoveredIndex = -1;
    return -1;
  }
  let found = -1;
  for (let i = 0; i < cm.items.length; i++) {
    const r = cm.items[i].rect;
    if (cursorX >= r.x && cursorX <= r.x + r.width && cursorY >= r.y && cursorY <= r.y + r.height) {
      found = i;
      break;
    }
  }
  cm.hoveredIndex = found;
  return found;
}

export function stepSystemMetrics(
  world: DesktopWorld,
  activeCreatureCount: number,
  isCursorBusy: boolean,
  dt: number
): void {
  const targetCpu = clamp(
    14 + world.openCount * 8 + activeCreatureCount * 15 + (isCursorBusy ? 7 : 0),
    8,
    100
  );
  const targetTemp = clamp(38 + targetCpu * 0.34, 34, 105);
  const alpha = 1 - Math.exp(-Math.max(0.001, dt) * 1.4);
  world.systemMetrics.cpuUsage += (targetCpu - world.systemMetrics.cpuUsage) * alpha;
  world.systemMetrics.temperatureC += (targetTemp - world.systemMetrics.temperatureC) * alpha;
}

export function updateAppCurrentRect(app: TaskbarApp, width: number, height: number): void {
  app.prevRect = { ...app.currentRect };
  const target = resolveTargetWindowRect(app, width, height);
  if (app.animProgress <= 0.001) {
    app.currentRect = {
      x: app.taskbarRect.x,
      y: app.taskbarRect.y,
      width: app.taskbarRect.width,
      height: app.taskbarRect.height,
    };
    app.minimizeButtonRect = { x: -100, y: -100, width: 0, height: 0 };
    app.maximizeButtonRect = { x: -100, y: -100, width: 0, height: 0 };
    app.closeButtonRect = { x: -100, y: -100, width: 0, height: 0 };
    return;
  }

  const rawT = clamp(app.animProgress, 0, 1);
  const scaleT = app.status === 'opening' ? easeOutBack(rawT) : rawT;
  const sx = app.taskbarRect.x + app.taskbarRect.width * 0.5;
  const sy = app.taskbarRect.y + app.taskbarRect.height * 0.5;
  const tx = target.x + target.width * 0.5;
  const ty = target.y + target.height * 0.5;

  const cx = lerp(sx, tx, rawT);
  const cy = lerp(sy, ty, rawT);
  const w = Math.max(48, lerp(app.taskbarRect.width, target.width, scaleT));
  const h = Math.max(32, lerp(app.taskbarRect.height, target.height, scaleT));

  const rect: Rect = {
    x: cx - w * 0.5,
    y: cy - h * 0.5,
    width: w,
    height: h,
  };
  app.currentRect = rect;

  const btnW = Math.min(CLOSE_BTN_WIDTH, Math.max(24, rect.width * 0.11));
  const btnH = CLOSE_BTN_HEIGHT;
  const btnY = rect.y + (WINDOW_TITLEBAR_HEIGHT - btnH) * 0.5;
  app.closeButtonRect = {
    x: rect.x + rect.width - btnW - 8,
    y: btnY,
    width: btnW,
    height: btnH,
  };
  app.maximizeButtonRect = {
    x: app.closeButtonRect.x - btnW - 6,
    y: btnY,
    width: btnW,
    height: btnH,
  };
  app.minimizeButtonRect = {
    x: app.maximizeButtonRect.x - btnW - 6,
    y: btnY,
    width: btnW,
    height: btnH,
  };
}

export interface SolidBarrierRect extends Rect {
  risingVelocityY: number;
  appId?: AppId;
  zIndex?: number;
  animProgress?: number;
}

export function normalizeWindowOrder(world: DesktopWorld): AppId[] {
  const known = new Set<AppId>(world.apps.map((a) => a.id));
  const raw = Array.isArray(world.windowOrder) ? world.windowOrder : [];
  const order: AppId[] = [];
  for (const id of raw) {
    if (known.has(id) && !order.includes(id)) {
      order.push(id);
    }
  }
  for (const app of world.apps) {
    if (!order.includes(app.id)) {
      order.push(app.id);
    }
  }
  world.windowOrder = order;
  return order;
}

export function bringWindowToFront(world: DesktopWorld, appId: AppId): void {
  const order = normalizeWindowOrder(world);
  const idx = order.indexOf(appId);
  if (idx !== -1 && idx !== order.length - 1) {
    order.splice(idx, 1);
    order.push(appId);
  }
}

export function getAppsInZOrder(world: DesktopWorld, topToBottom = false): TaskbarApp[] {
  const order = normalizeWindowOrder(world);
  const byId = new Map<AppId, TaskbarApp>(world.apps.map((a) => [a.id, a]));
  const ordered = order
    .map((id) => byId.get(id))
    .filter((a): a is TaskbarApp => Boolean(a));
  return topToBottom ? ordered.reverse() : ordered;
}

export function isAppVisiblyOpen(app: TaskbarApp): boolean {
  return (
    (app.status === 'open' || app.status === 'opening') &&
    app.animProgress > 0.35 &&
    app.currentRect.width > 40 &&
    app.currentRect.height > 24
  );
}

export function isPointOccludedByFrontWindow(
  world: DesktopWorld,
  appId: AppId,
  x: number,
  y: number,
  pad = 0
): boolean {
  const topToBottom = getAppsInZOrder(world, true);
  for (const other of topToBottom) {
    if (other.id === appId) {
      return false;
    }
    if (!isAppVisiblyOpen(other)) continue;
    if (pointInRect(x, y, other.currentRect, pad)) {
      return true;
    }
  }
  return false;
}

export function getTopMostOpenAppAtPoint(
  world: DesktopWorld,
  x: number,
  y: number,
  pad = 0
): TaskbarApp | null {
  const topToBottom = getAppsInZOrder(world, true);
  for (const app of topToBottom) {
    if (!isAppVisiblyOpen(app)) continue;
    if (pointInRect(x, y, app.currentRect, pad)) {
      return app;
    }
  }
  return null;
}

export function isRectPointOccludedInSolids(
  solidRects: SolidBarrierRect[],
  target: SolidBarrierRect,
  x: number,
  y: number,
  pad = 0
): boolean {
  if (!target.appId) return false;
  const targetZ = target.zIndex ?? -1;
  for (const other of solidRects) {
    if (!other.appId || other.appId === target.appId) continue;
    if ((other.zIndex ?? -1) <= targetZ) continue;
    if (other.width <= 40 || other.height <= 24) continue;
    if (other.animProgress !== undefined && other.animProgress <= 0.35) continue;
    if (
      x >= other.x - pad &&
      x <= other.x + other.width + pad &&
      y >= other.y - pad &&
      y <= other.y + other.height + pad
    ) {
      return true;
    }
  }
  return false;
}

export function getActiveSolidRects(world: DesktopWorld, dt = 1 / 60): SolidBarrierRect[] {
  const solids: SolidBarrierRect[] = [];
  const safeDt = Math.max(dt, 0.004);
  const appsBackToFront = getAppsInZOrder(world, false);

  for (let zi = 0; zi < appsBackToFront.length; zi++) {
    const app = appsBackToFront[zi];
    if (
      (app.status === 'open' || app.status === 'opening') &&
      app.animProgress > 0.08 &&
      app.currentRect.width > 36 &&
      app.currentRect.height > 24
    ) {
      const topDelta = app.currentRect.y - app.prevRect.y;
      const risingVy = app.status === 'opening' && topDelta < 0 ? topDelta / safeDt : 0;
      solids.push({
        ...app.currentRect,
        risingVelocityY: risingVy,
        appId: app.id,
        zIndex: zi,
        animProgress: app.animProgress,
      });
    }
  }

  if (world.startMenu.animProgress > 0.08 && world.startMenu.menuRect.height > 14) {
    const topDelta = world.startMenu.menuRect.y - world.startMenu.prevMenuRect.y;
    const risingVy = world.startMenu.isOpen && topDelta < 0 ? topDelta / safeDt : 0;
    solids.push({
      ...world.startMenu.menuRect,
      risingVelocityY: risingVy,
    });
  }

  return solids;
}

function clampPushedWindowAgainstObstacles(
  world: DesktopWorld,
  app: TaskbarApp,
  desiredX: number
): number {
  const base = resolveBaseWindowRect(app, world.width, world.height);
  const curY = clamp(
    base.y + app.dragOffsetY,
    SCREEN_WINDOW_MARGIN,
    Math.max(SCREEN_WINDOW_MARGIN, world.height - TASKBAR_HEIGHT - base.height - 4)
  );
  let x = clamp(
    desiredX,
    SCREEN_WINDOW_MARGIN,
    Math.max(SCREEN_WINDOW_MARGIN, world.width - base.width - SCREEN_WINDOW_MARGIN)
  );

  // Solid barrier against other open windows that share vertical range
  for (const other of world.apps) {
    if (other.id === app.id || (other.status !== 'open' && other.status !== 'opening')) continue;
    const oRect = other.currentRect;
    const vertOverlap = curY < oRect.y + oRect.height - 6 && curY + base.height > oRect.y + 6;
    if (!vertOverlap) continue;

    const prevX = app.currentRect.x;
    if (prevX + base.width <= oRect.x + 2 && x + base.width > oRect.x) {
      x = Math.min(x, oRect.x - base.width);
      app.pushVx = 0;
    } else if (prevX >= oRect.x + oRect.width - 2 && x < oRect.x + oRect.width) {
      x = Math.max(x, oRect.x + oRect.width);
      app.pushVx = 0;
    }
  }

  return x - base.x;
}

export function moveWindowByCursor(
  world: DesktopWorld,
  appId: AppId,
  desiredX: number,
  desiredY: number,
  dt: number,
  maxSpeed = 760
): { dx: number; dy: number; clampedX: boolean; clampedY: boolean } {
  const app = world.apps.find((a) => a.id === appId);
  if (
    !app ||
    app.status !== 'open' ||
    app.isMaximized ||
    app.maximizeProgress > 0.1 ||
    !Number.isFinite(desiredX) ||
    !Number.isFinite(desiredY)
  ) {
    return { dx: 0, dy: 0, clampedX: false, clampedY: false };
  }

  const base = resolveBaseWindowRect(app, world.width, world.height);
  const curX = app.currentRect.x;
  const curY = app.currentRect.y;

  const minX = SCREEN_WINDOW_MARGIN;
  const maxX = Math.max(SCREEN_WINDOW_MARGIN, world.width - base.width - SCREEN_WINDOW_MARGIN);
  const minY = SCREEN_WINDOW_MARGIN;
  const maxY = Math.max(SCREEN_WINDOW_MARGIN, world.height - TASKBAR_HEIGHT - base.height - 4);

  const clampedTargetX = clamp(desiredX, minX, maxX);
  const clampedTargetY = clamp(desiredY, minY, maxY);

  const maxStep = maxSpeed * Math.max(dt, 0.001);
  const rawDx = clampedTargetX - curX;
  const rawDy = clampedTargetY - curY;
  const dist = Math.hypot(rawDx, rawDy);
  const scale = dist > maxStep && dist > 0.001 ? maxStep / dist : 1;

  const nextX = clamp(curX + rawDx * scale, minX, maxX);
  const nextY = clamp(curY + rawDy * scale, minY, maxY);

  app.pushOffsetX = nextX - base.x;
  app.dragOffsetY = nextY - base.y;
  app.pushVx = 0;
  app.dragVy = 0;
  app.interactionPulse = Math.max(app.interactionPulse, 0.45);
  updateAppCurrentRect(app, world.width, world.height);
  if (app.id === 'browser') {
    updateBrowserLayoutRects(world);
  }

  return {
    dx: app.currentRect.x - app.prevRect.x,
    dy: app.currentRect.y - app.prevRect.y,
    clampedX: nextX <= minX + 0.5 || nextX >= maxX - 0.5,
    clampedY: nextY <= minY + 0.5 || nextY >= maxY - 0.5,
  };
}

export function triggerStartMenuByCursor(world: DesktopWorld, forceOpen = true): boolean {
  if (forceOpen && world.startMenu.isOpen) {
    world.startMenu.autoCloseTimer = START_MENU_AUTO_CLOSE_SECONDS;
    return false;
  }
  world.startMenu.isOpen = forceOpen ? true : !world.startMenu.isOpen;
  if (world.startMenu.isOpen) {
    world.startMenu.autoCloseTimer = START_MENU_AUTO_CLOSE_SECONDS;
  }
  return true;
}

export function applyWindowPushFromStickman(
  world: DesktopWorld,
  appId: AppId,
  pushDir: -1 | 1,
  dt: number
): boolean {
  const app = world.apps.find((a) => a.id === appId);
  if (!app || app.status !== 'open' || app.isMaximized || app.maximizeProgress > 0.1) return false;

  const pushSpeed = 190;
  app.pushVx = pushDir * pushSpeed;
  const base = resolveBaseWindowRect(app, world.width, world.height);
  const desiredX = base.x + app.pushOffsetX + app.pushVx * dt;
  const clampedOffset = clampPushedWindowAgainstObstacles(world, app, desiredX);
  const moved = Math.abs(clampedOffset - app.pushOffsetX) > 0.01;
  app.pushOffsetX = clampedOffset;
  updateAppCurrentRect(app, world.width, world.height);
  if (app.id === 'browser') {
    updateBrowserLayoutRects(world);
  }
  return moved;
}

export function stepDesktopWorld(world: DesktopWorld, dt: number): void {
  let openCount = 0;
  for (const app of world.apps) {
    if (app.xHitFlash > 0) app.xHitFlash = Math.max(0, app.xHitFlash - dt * 5);
    if (app.minimizeHitFlash > 0) app.minimizeHitFlash = Math.max(0, app.minimizeHitFlash - dt * 5);
    if (app.maximizeHitFlash > 0) app.maximizeHitFlash = Math.max(0, app.maximizeHitFlash - dt * 5);
    if (app.openBounce > 0) app.openBounce = Math.max(0, app.openBounce - dt * 4);
    if (app.interactionPulse > 0) app.interactionPulse = Math.max(0, app.interactionPulse - dt * 3);

    if (app.status === 'open' || app.status === 'opening') {
      const targetMax = app.isMaximized ? 1 : 0;
      if (app.maximizeProgress < targetMax) {
        app.maximizeProgress = Math.min(1, app.maximizeProgress + dt * 4.5);
      } else if (app.maximizeProgress > targetMax) {
        app.maximizeProgress = Math.max(0, app.maximizeProgress - dt * 4.5);
      }
    }

    if (app.status === 'opening') {
      app.animProgress = Math.min(1, app.animProgress + dt * 5.2);
      if (app.animProgress >= 1) {
        app.status = 'open';
        app.openBounce = 1;
      }
      updateAppCurrentRect(app, world.width, world.height);
    } else if (app.status === 'closing') {
      app.animProgress = Math.max(0, app.animProgress - dt * 5.2);
      if (app.animProgress <= 0) {
        app.status = 'closed';
        app.isMaximized = false;
        app.maximizeProgress = 0;
        app.pushOffsetX = 0;
        app.pushVx = 0;
        app.dragOffsetY = 0;
        app.dragVy = 0;
      }
      updateAppCurrentRect(app, world.width, world.height);
    } else if (app.status === 'minimizing') {
      app.animProgress = Math.max(0, app.animProgress - dt * 5.2);
      if (app.animProgress <= 0) {
        app.status = 'minimized';
        app.pushVx = 0;
        app.dragVy = 0;
      }
      updateAppCurrentRect(app, world.width, world.height);
    } else if (app.status === 'open') {
      app.animProgress = 1;
      if (!app.isMaximized && app.maximizeProgress <= 0.1 && Math.abs(app.pushVx) > 2) {
        const base = resolveBaseWindowRect(app, world.width, world.height);
        const desiredX = base.x + app.pushOffsetX + app.pushVx * dt;
        app.pushOffsetX = clampPushedWindowAgainstObstacles(world, app, desiredX);
        app.pushVx *= Math.pow(0.0005, dt);
        if (Math.abs(app.pushVx) < 4) app.pushVx = 0;
      } else {
        app.pushVx = 0;
      }
      updateAppCurrentRect(app, world.width, world.height);
    }

    if (app.status === 'open' || app.status === 'opening') {
      openCount++;
    }
  }

  if (world.browser.refreshTimer > 0) {
    world.browser.refreshTimer = Math.max(0, world.browser.refreshTimer - dt);
  }
  updateBrowserLayoutRects(world);

  // Start menu smooth rise + automatic hide after a few seconds
  if (world.startMenu.isOpen) {
    world.startMenu.animProgress = Math.min(1, world.startMenu.animProgress + dt * 7.5);
    world.startMenu.autoCloseTimer = Math.max(0, world.startMenu.autoCloseTimer - dt);
    if (world.startMenu.autoCloseTimer <= 0) {
      world.startMenu.isOpen = false;
    }
  } else {
    world.startMenu.animProgress = Math.max(0, world.startMenu.animProgress - dt * 6.5);
  }
  updateStartMenuCurrentRect(world);

  world.openCount = openCount;

  // Recycle Bin timers
  const bin = world.recycleBin;
  if (bin.hitCooldown > 0) bin.hitCooldown = Math.max(0, bin.hitCooldown - dt);
  if (bin.shakeTimer > 0) bin.shakeTimer = Math.max(0, bin.shakeTimer - dt);
  if (bin.hitFlash > 0) bin.hitFlash = Math.max(0, bin.hitFlash - dt * 4.5);
  if (bin.ejectAnimTimer > 0) bin.ejectAnimTimer = Math.max(0, bin.ejectAnimTimer - dt);

  // Context Menu timers & flash decay
  const cm = world.contextMenu;
  if (cm.lastTriggeredFlash > 0) {
    cm.lastTriggeredFlash = Math.max(0, cm.lastTriggeredFlash - dt * 2.5);
  }
  for (const item of cm.items) {
    if (item.hitFlash > 0) item.hitFlash = Math.max(0, item.hitFlash - dt * 4);
  }
  if (cm.isOpen && cm.autoCloseTimer > 0 && !cm.pendingOptionId) {
    cm.autoCloseTimer = Math.max(0, cm.autoCloseTimer - dt);
    if (cm.autoCloseTimer <= 0) {
      closeContextMenu(world);
    }
  }

  // Selection Box cage timers
  for (let i = world.selectionCages.length - 1; i >= 0; i--) {
    const cage = world.selectionCages[i];
    if (!cage.active) {
      world.selectionCages.splice(i, 1);
      continue;
    }
    if (cage.hitCooldown > 0) cage.hitCooldown = Math.max(0, cage.hitCooldown - dt);
    if (cage.hitFlash > 0) cage.hitFlash = Math.max(0, cage.hitFlash - dt * 4.5);
    if (cage.shakeTimer > 0) cage.shakeTimer = Math.max(0, cage.shakeTimer - dt);
  }
}

export function openAppFromStickman(world: DesktopWorld, appId: AppId): boolean {
  const app = world.apps.find((a) => a.id === appId);
  if (!app) return false;

  bringWindowToFront(world, appId);

  if (
    app.status === 'closed' ||
    app.status === 'minimized' ||
    app.status === 'closing' ||
    app.status === 'minimizing'
  ) {
    app.status = 'opening';
    app.interactionPulse = 1;
    app.pushVx = 0;
    world.startMenu.isOpen = false;
    return true;
  }

  app.interactionPulse = 1;
  return false;
}

export function minimizeAppFromStickman(world: DesktopWorld, appId: AppId): boolean {
  const app = world.apps.find((a) => a.id === appId);
  if (!app) return false;
  if (app.status === 'open' || app.status === 'opening') {
    app.status = 'minimizing';
    app.minimizeHitFlash = 1;
    app.pushVx = 0;
    return true;
  }
  return false;
}

export function closeAppFromStickman(world: DesktopWorld, appId: AppId): boolean {
  const app = world.apps.find((a) => a.id === appId);
  if (!app) return false;
  if (app.status === 'open' || app.status === 'opening') {
    app.status = 'closing';
    app.xHitFlash = 1;
    app.pushVx = 0;
    world.closedCount += 1;
    return true;
  }
  return false;
}

export function toggleMaximizeAppFromStickman(
  world: DesktopWorld,
  appId: AppId
): 'maximized' | 'restored' | null {
  const app = world.apps.find((a) => a.id === appId);
  if (!app) return null;
  if (app.status === 'open' || app.status === 'opening') {
    bringWindowToFront(world, appId);
    app.isMaximized = !app.isMaximized;
    app.maximizeHitFlash = 1;
    app.interactionPulse = 1;
    app.pushVx = 0;
    return app.isMaximized ? 'maximized' : 'restored';
  }
  return null;
}

export function getActiveBrowserTab(world: DesktopWorld): BrowserTab {
  const found = world.browser.tabs.find((t) => t.id === world.browser.activeTabId);
  return found ?? world.browser.tabs[0];
}

export function updateBrowserLayoutRects(world: DesktopWorld): void {
  const bState = world.browser;
  const app = world.apps.find((a) => a.id === 'browser');
  if (!app || (app.status !== 'open' && app.status !== 'opening') || app.animProgress < 0.35) {
    bState.tabRects = [];
    bState.newTabButtonRect = { x: -100, y: -100, width: 0, height: 0 };
    bState.backButtonRect = { x: -100, y: -100, width: 0, height: 0 };
    bState.forwardButtonRect = { x: -100, y: -100, width: 0, height: 0 };
    bState.refreshButtonRect = { x: -100, y: -100, width: 0, height: 0 };
    bState.addressBarRect = { x: -100, y: -100, width: 0, height: 0 };
    bState.quickLinkRects = [];
    return;
  }

  const r = app.currentRect;
  const bodyX = r.x + 1;
  const bodyY = r.y + WINDOW_TITLEBAR_HEIGHT;
  const bodyW = Math.max(0, r.width - 2);
  const bodyH = Math.max(0, r.height - WINDOW_TITLEBAR_HEIGHT);

  const tabBarH = 30;
  const navBarH = 34;

  // Tabs
  const tabs = bState.tabs;
  const maxTabsArea = Math.max(60, bodyW - 44);
  const tabW = tabs.length > 0 ? clamp(maxTabsArea / tabs.length, 68, 154) : 120;
  const tabH = 24;
  const tabY = bodyY + 6;
  let curTabX = bodyX + 8;

  bState.tabRects = tabs.map((tab) => {
    const rect: Rect = { x: curTabX, y: tabY, width: tabW, height: tabH };
    const closeRect: Rect = {
      x: rect.x + rect.width - 19,
      y: rect.y + 5,
      width: 14,
      height: 14,
    };
    curTabX += tabW + 4;
    return { id: tab.id, rect, closeRect };
  });

  bState.newTabButtonRect = {
    x: Math.min(curTabX + 2, bodyX + bodyW - 28),
    y: tabY + 1,
    width: 22,
    height: 22,
  };

  // Nav & Address Bar
  const navY = bodyY + tabBarH + 5;
  bState.backButtonRect = { x: bodyX + 10, y: navY, width: 24, height: 24 };
  bState.forwardButtonRect = { x: bodyX + 38, y: navY, width: 24, height: 24 };
  bState.refreshButtonRect = { x: bodyX + 66, y: navY, width: 24, height: 24 };
  bState.addressBarRect = {
    x: bodyX + 98,
    y: navY - 1,
    width: Math.max(60, bodyW - 110),
    height: 26,
  };

  // Quick-link cards inside Viewport
  const viewX = bodyX + 14;
  const viewY = bodyY + tabBarH + navBarH + 8;
  const viewW = Math.max(40, bodyW - 28);
  const viewH = Math.max(24, bodyH - (tabBarH + navBarH + 16));
  const activeTab = getActiveBrowserTab(world);

  if (!world.systemMetrics.wifiConnected) {
    // Reconnect button rect inside offline viewport
    const btnW = Math.min(132, Math.max(80, viewW * 0.42));
    bState.quickLinkRects = [
      {
        pageKind: activeTab.pageKind,
        rect: {
          x: viewX + (viewW - btnW) * 0.5,
          y: viewY + Math.min(viewH - 30, Math.max(46, viewH * 0.62)),
          width: btnW,
          height: 26,
        },
      },
    ];
  } else {
    const links: BrowserPageKind[] = ['stage', 'docs', 'lab'];
    const gap = 8;
    const cardW = Math.min(130, Math.max(68, (viewW - gap * (links.length - 1)) / links.length));
    const cardY = activeTab.pageKind === 'newtab' ? viewY + 38 : viewY + viewH - 34;
    const cardH = activeTab.pageKind === 'newtab' ? Math.min(54, Math.max(32, viewH - 48)) : 26;
    bState.quickLinkRects = links.map((pk, idx) => ({
      pageKind: pk,
      rect: {
        x: viewX + idx * (cardW + gap),
        y: cardY,
        width: cardW,
        height: cardH,
      },
    }));
  }
}

export function selectBrowserTab(world: DesktopWorld, tabId: number): boolean {
  const exists = world.browser.tabs.some((t) => t.id === tabId);
  if (!exists) return false;
  world.browser.activeTabId = tabId;
  updateBrowserLayoutRects(world);
  return true;
}

export function closeBrowserTab(world: DesktopWorld, tabId: number): boolean {
  const bState = world.browser;
  const idx = bState.tabs.findIndex((t) => t.id === tabId);
  if (idx === -1) return false;

  if (bState.tabs.length <= 1) {
    const fresh = createBrowserTab(bState.nextTabId++, 'newtab');
    bState.tabs = [fresh];
    bState.activeTabId = fresh.id;
    updateBrowserLayoutRects(world);
    return true;
  }

  bState.tabs.splice(idx, 1);
  if (bState.activeTabId === tabId) {
    const nextIdx = Math.min(idx, bState.tabs.length - 1);
    bState.activeTabId = bState.tabs[nextIdx].id;
  }
  updateBrowserLayoutRects(world);
  return true;
}

export function addBrowserTab(world: DesktopWorld, pageKind: BrowserPageKind = 'newtab'): BrowserTab {
  const bState = world.browser;
  if (bState.tabs.length >= 5) {
    const existing = getActiveBrowserTab(world);
    return existing;
  }
  const tab = createBrowserTab(bState.nextTabId++, pageKind);
  bState.tabs.push(tab);
  bState.activeTabId = tab.id;
  updateBrowserLayoutRects(world);
  return tab;
}

export function navigateBrowserPage(world: DesktopWorld, pageKind: BrowserPageKind): boolean {
  const tab = getActiveBrowserTab(world);
  if (!tab) return false;
  const entry = BROWSER_PAGES[pageKind];
  if (tab.pageKind === pageKind) {
    world.browser.refreshTimer = 0.45;
    return true;
  }
  const nextHistory = tab.history.slice(0, tab.historyIndex + 1);
  nextHistory.push({ ...entry });
  tab.history = nextHistory;
  tab.historyIndex = nextHistory.length - 1;
  tab.pageKind = entry.pageKind;
  tab.title = entry.title;
  tab.url = entry.url;
  tab.accent = entry.accent;
  world.browser.refreshTimer = 0.45;
  updateBrowserLayoutRects(world);
  return true;
}

export function browserGoBack(world: DesktopWorld): boolean {
  const tab = getActiveBrowserTab(world);
  if (!tab || tab.historyIndex <= 0) return false;
  tab.historyIndex -= 1;
  const entry = tab.history[tab.historyIndex];
  tab.pageKind = entry.pageKind;
  tab.title = entry.title;
  tab.url = entry.url;
  tab.accent = entry.accent;
  world.browser.refreshTimer = 0.35;
  updateBrowserLayoutRects(world);
  return true;
}

export function browserGoForward(world: DesktopWorld): boolean {
  const tab = getActiveBrowserTab(world);
  if (!tab || tab.historyIndex >= tab.history.length - 1) return false;
  tab.historyIndex += 1;
  const entry = tab.history[tab.historyIndex];
  tab.pageKind = entry.pageKind;
  tab.title = entry.title;
  tab.url = entry.url;
  tab.accent = entry.accent;
  world.browser.refreshTimer = 0.35;
  updateBrowserLayoutRects(world);
  return true;
}

export function browserRefresh(world: DesktopWorld): void {
  world.browser.refreshTimer = 0.55;
}

export function handleBrowserPointClick(world: DesktopWorld, wx: number, wy: number): boolean {
  const browserApp = world.apps.find((a) => a.id === 'browser');
  if (!browserApp || browserApp.status !== 'open' || browserApp.animProgress < 0.6) {
    return false;
  }
  if (!pointInRect(wx, wy, browserApp.currentRect, 0)) {
    return false;
  }
  if (isPointOccludedByFrontWindow(world, 'browser', wx, wy)) {
    return false;
  }
  bringWindowToFront(world, 'browser');
  updateBrowserLayoutRects(world);
  const bState = world.browser;

  if (pointInRect(wx, wy, bState.newTabButtonRect, 2)) {
    addBrowserTab(world, 'newtab');
    return true;
  }

  for (const tRect of bState.tabRects) {
    if (pointInRect(wx, wy, tRect.closeRect, 2)) {
      closeBrowserTab(world, tRect.id);
      return true;
    }
    if (pointInRect(wx, wy, tRect.rect, 0)) {
      selectBrowserTab(world, tRect.id);
      return true;
    }
  }

  if (pointInRect(wx, wy, bState.backButtonRect, 2)) {
    return browserGoBack(world);
  }
  if (pointInRect(wx, wy, bState.forwardButtonRect, 2)) {
    return browserGoForward(world);
  }
  if (pointInRect(wx, wy, bState.refreshButtonRect, 2)) {
    browserRefresh(world);
    return true;
  }

  for (const ql of bState.quickLinkRects) {
    if (pointInRect(wx, wy, ql.rect, 2)) {
      if (!world.systemMetrics.wifiConnected) {
        world.systemMetrics.wifiConnected = true;
        browserRefresh(world);
        updateBrowserLayoutRects(world);
      } else {
        navigateBrowserPage(world, ql.pageKind);
      }
      return true;
    }
  }

  return false;
}

function getStickmanProbePoints(stickman: Stickman): Array<{ x: number; y: number }> {
  const p = stickman.points;
  return [
    { x: p.lHand.x, y: p.lHand.y },
    { x: p.rHand.x, y: p.rHand.y },
    { x: p.lFoot.x, y: p.lFoot.y },
    { x: p.rFoot.x, y: p.rFoot.y },
    { x: p.pelvis.x, y: p.pelvis.y },
    { x: p.chest.x, y: p.chest.y },
    { x: p.head.x, y: p.head.y },
  ];
}

function closestProbeDist(probes: Array<{ x: number; y: number }>, r: Rect): number {
  const cx = r.x + r.width * 0.5;
  const cy = r.y + r.height * 0.5;
  let best = Infinity;
  for (const pt of probes) {
    const d = Math.hypot(pt.x - cx, pt.y - cy);
    if (d < best) best = d;
  }
  return best;
}

export interface StickmanWorldFeedback {
  openedAppId: AppId | null;
  minimizedAppId: AppId | null;
  maximizedAppId: AppId | null;
  restoredAppId: AppId | null;
  closedAppId: AppId | null;
  toggledStartMenu: boolean;
}

export function triggerStickmanInteractions(
  world: DesktopWorld,
  stickman: Stickman,
  isActionTrigger: boolean,
  isBodyImpactTrigger: boolean
): StickmanWorldFeedback {
  const feedback: StickmanWorldFeedback = {
    openedAppId: null,
    minimizedAppId: null,
    maximizedAppId: null,
    restoredAppId: null,
    closedAppId: null,
    toggledStartMenu: false,
  };

  if (!isActionTrigger && !isBodyImpactTrigger) {
    return feedback;
  }

  const probes = getStickmanProbePoints(stickman);

  // 1. Check Minimize (-), Maximize/Restore ([]), and Close (X) buttons on open windows (topmost Z-order first, skip occluded buttons)
  const appsTopToBottom = getAppsInZOrder(world, true);
  for (const app of appsTopToBottom) {
    if (app.status !== 'open') continue;
    const pad = isActionTrigger ? 20 : 10;
    const isBtnVisible = (r: Rect) =>
      r.width > 0 &&
      !isPointOccludedByFrontWindow(world, app.id, r.x + r.width * 0.5, r.y + r.height * 0.5);
    const candidates: Array<{ kind: 'minimize' | 'maximize' | 'close'; rect: Rect }> = [];
    if (
      isBtnVisible(app.minimizeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.minimizeButtonRect, pad))
    ) {
      candidates.push({ kind: 'minimize', rect: app.minimizeButtonRect });
    }
    if (
      isBtnVisible(app.maximizeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.maximizeButtonRect, pad))
    ) {
      candidates.push({ kind: 'maximize', rect: app.maximizeButtonRect });
    }
    if (
      isBtnVisible(app.closeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.closeButtonRect, pad))
    ) {
      candidates.push({ kind: 'close', rect: app.closeButtonRect });
    }

    if (candidates.length > 0) {
      candidates.sort(
        (a, b) => closestProbeDist(probes, a.rect) - closestProbeDist(probes, b.rect)
      );
      const best = candidates[0];
      if (best.kind === 'minimize' && minimizeAppFromStickman(world, app.id)) {
        feedback.minimizedAppId = app.id;
        return feedback;
      }
      if (best.kind === 'maximize') {
        const res = toggleMaximizeAppFromStickman(world, app.id);
        if (res === 'maximized') feedback.maximizedAppId = app.id;
        else if (res === 'restored') feedback.restoredAppId = app.id;
        return feedback;
      }
      if (best.kind === 'close' && closeAppFromStickman(world, app.id)) {
        feedback.closedAppId = app.id;
        return feedback;
      }
    }
  }

  if (!isActionTrigger) {
    return feedback;
  }

  // 2. Start menu items
  if (world.startMenu.isOpen && world.startMenu.animProgress > 0.6) {
    for (const item of world.startMenu.itemRects) {
      if (probes.some((pt) => pointInRect(pt.x, pt.y, item.rect, 12))) {
        if (openAppFromStickman(world, item.id)) {
          feedback.openedAppId = item.id;
        }
        return feedback;
      }
    }
  }

  // 3. Small square Start button
  if (probes.some((pt) => pointInRect(pt.x, pt.y, world.startMenu.buttonRect, 18))) {
    world.startMenu.isOpen = !world.startMenu.isOpen;
    if (world.startMenu.isOpen) {
      world.startMenu.autoCloseTimer = START_MENU_AUTO_CLOSE_SECONDS;
    }
    feedback.toggledStartMenu = true;
    return feedback;
  }

  // 4. Taskbar app icons
  for (const app of world.apps) {
    if (probes.some((pt) => pointInRect(pt.x, pt.y, app.taskbarRect, 18))) {
      if (openAppFromStickman(world, app.id)) {
        feedback.openedAppId = app.id;
      }
      return feedback;
    }
  }

  return feedback;
}

export function findBestInteractTarget(
  world: DesktopWorld,
  stickman: Stickman
): InteractReachState | null {
  const probes = getStickmanProbePoints(stickman);
  const px = stickman.points.pelvis.x;
  const py = stickman.points.pelvis.y;

  let chosenRect: Rect | null = null;
  let targetKind: InteractReachState['targetKind'] | null = null;
  let appId: AppId | undefined;
  let clampInsideX = false;

  // 1. Open windows' (-), ([]), and (X) buttons (topmost Z-order first, skip occluded buttons)
  const appsTopToBottom = getAppsInZOrder(world, true);
  for (const app of appsTopToBottom) {
    if (app.status !== 'open') continue;
    const pad = 34;
    const isBtnVisible = (r: Rect) =>
      r.width > 0 &&
      !isPointOccludedByFrontWindow(world, app.id, r.x + r.width * 0.5, r.y + r.height * 0.5);
    const candidates: Array<{ kind: 'minimize' | 'maximize' | 'close'; rect: Rect }> = [];
    if (
      isBtnVisible(app.minimizeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.minimizeButtonRect, pad))
    ) {
      candidates.push({ kind: 'minimize', rect: app.minimizeButtonRect });
    }
    if (
      isBtnVisible(app.maximizeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.maximizeButtonRect, pad))
    ) {
      candidates.push({ kind: 'maximize', rect: app.maximizeButtonRect });
    }
    if (
      isBtnVisible(app.closeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.closeButtonRect, pad))
    ) {
      candidates.push({ kind: 'close', rect: app.closeButtonRect });
    }

    if (candidates.length > 0) {
      candidates.sort(
        (a, b) => closestProbeDist(probes, a.rect) - closestProbeDist(probes, b.rect)
      );
      chosenRect = candidates[0].rect;
      targetKind = candidates[0].kind;
      appId = app.id;
      break;
    }
  }

  // 2. Open Start Menu items
  if (!chosenRect && world.startMenu.isOpen && world.startMenu.animProgress > 0.6) {
    for (const item of world.startMenu.itemRects) {
      if (probes.some((pt) => pointInRect(pt.x, pt.y, item.rect, 22))) {
        chosenRect = item.rect;
        targetKind = 'startItem';
        appId = item.id;
        clampInsideX = true;
        break;
      }
    }
  }

  // 3. Start button
  if (!chosenRect && probes.some((pt) => pointInRect(pt.x, pt.y, world.startMenu.buttonRect, 26))) {
    chosenRect = world.startMenu.buttonRect;
    targetKind = 'startButton';
  }

  // 4. Taskbar app icons
  if (!chosenRect) {
    for (const app of world.apps) {
      if (probes.some((pt) => pointInRect(pt.x, pt.y, app.taskbarRect, 26))) {
        chosenRect = app.taskbarRect;
        targetKind = 'taskbarApp';
        appId = app.id;
        clampInsideX = true;
        break;
      }
    }
  }

  if (!chosenRect || !targetKind) {
    return null;
  }

  const btnCenterX = chosenRect.x + chosenRect.width * 0.5;
  const targetX = clampInsideX
    ? clamp(px, chosenRect.x + 14, chosenRect.x + chosenRect.width - 14)
    : btnCenterX;
  const isTaskbarTarget = targetKind === 'startButton' || targetKind === 'taskbarApp';
  const targetY = isTaskbarTarget
    ? chosenRect.y + chosenRect.height * 0.35
    : chosenRect.y + chosenRect.height * 0.5;

  const isWindowTopButton =
    targetKind === 'close' || targetKind === 'minimize' || targetKind === 'maximize';
  const standingNearFloor = py >= world.height - world.taskbarHeight - 56;
  const limb: 'hand' | 'foot' =
    !isWindowTopButton && isTaskbarTarget && standingNearFloor && targetY >= py + 18
      ? 'foot'
      : 'hand';
  const side: 'left' | 'right' = targetX >= px ? 'right' : 'left';

  return {
    active: true,
    limb,
    side,
    targetX,
    targetY,
    elapsed: 0,
    duration: isWindowTopButton ? 0.36 : 0.3,
    triggered: false,
    targetKind,
    appId,
  };
}

export function tryStartStickmanInteract(world: DesktopWorld, stickman: Stickman): boolean {
  if (stickman.hurtTimer > 0) return false;
  if (stickman.interactReach && stickman.interactReach.active && !stickman.interactReach.triggered) {
    return false;
  }
  const target = findBestInteractTarget(world, stickman);
  if (!target) {
    return false;
  }
  stickman.interactReach = target;
  return true;
}

export function executeInteractTarget(
  world: DesktopWorld,
  reach: InteractReachState
): StickmanWorldFeedback {
  const feedback: StickmanWorldFeedback = {
    openedAppId: null,
    minimizedAppId: null,
    maximizedAppId: null,
    restoredAppId: null,
    closedAppId: null,
    toggledStartMenu: false,
  };

  if (reach.targetKind === 'close' && reach.appId) {
    if (closeAppFromStickman(world, reach.appId)) {
      feedback.closedAppId = reach.appId;
    }
  } else if (reach.targetKind === 'minimize' && reach.appId) {
    if (minimizeAppFromStickman(world, reach.appId)) {
      feedback.minimizedAppId = reach.appId;
    }
  } else if (reach.targetKind === 'maximize' && reach.appId) {
    const res = toggleMaximizeAppFromStickman(world, reach.appId);
    if (res === 'maximized') {
      feedback.maximizedAppId = reach.appId;
    } else if (res === 'restored') {
      feedback.restoredAppId = reach.appId;
    }
  } else if (
    (reach.targetKind === 'startItem' || reach.targetKind === 'taskbarApp') &&
    reach.appId
  ) {
    if (openAppFromStickman(world, reach.appId)) {
      feedback.openedAppId = reach.appId;
    }
  } else if (reach.targetKind === 'startButton') {
    world.startMenu.isOpen = !world.startMenu.isOpen;
    if (world.startMenu.isOpen) {
      world.startMenu.autoCloseTimer = START_MENU_AUTO_CLOSE_SECONDS;
    }
    feedback.toggledStartMenu = true;
  }

  return feedback;
}
