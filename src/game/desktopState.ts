import {
  computeAmazingStoreContentLayout,
  createDefaultBrowserScrollbarState,
  createDefaultSecretBrushState,
  createDefaultWarningBannerState,
  getBrowserLoadProgress,
  getBrowserSearchResults,
  getWarningBannerDismissWorldRect,
  getWarningDismissLocalRect,
  getWarningPieceDismissWorldRect,
} from './browserContent';
import {
  spawnWarningBannerSquareDissolve,
  spawnWarningPiecesSquareDissolve,
  stepSquareDissolveParticles,
} from './dissolveEffect';
import {
  createDefaultNotepadState,
  layoutNotepadLetters,
  tryPlaceCarriedLetterInSearchBar,
} from './notepadLetters';
import {
  computePaintLayout,
  createDefaultPaintStudioState,
  handlePaintPointerDown,
  handlePaintPointerMove,
  handlePaintPointerUp,
  resetPaintStudioInPlace,
  restorePaintThicknessIfNoActiveReinforcedBox,
  updatePaintHover,
} from './paintEngine';
import {
  createDefaultPaintTools,
  refillEyedropperWater,
  resetPaintToolsToDock,
  syncPaintToolsDockLayout,
} from './paintToolCombat';
import {
  BASE_SYSTEM_CPU,
  CpuCalculationOptions,
  syncSystemMetricsCpu,
} from './systemCpu';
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
  PaintToolId,
  PaintTrapBoxState,
  PaintTrapWallState,
  Rect,
  SavedPaintTrapSnapshot,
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
  newtab: {
    pageKind: 'newtab',
    title: 'New Tab',
    url: 'https://home.stickos.local/newtab',
    accent: '#F59E0B',
  },
  search: {
    pageKind: 'search',
    title: 'Search',
    url: 'https://search.stickos.local/',
    accent: '#0EA5E9',
  },
  content: {
    pageKind: 'content',
    title: 'Amazing Store',
    url: 'https://amazingstore.tech/digital-software',
    accent: '#10B981',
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
    isOffline: false,
    history: [{ ...entry }],
    historyIndex: 0,
  };
}

export function createDefaultBrowserState(): BrowserWindowState {
  return {
    tabs: [createBrowserTab(1, 'newtab')],
    activeTabId: 1,
    nextTabId: 2,
    refreshTimer: 0,
    refreshDuration: 1.45,
    downloadAnimTime: 0,
    downloadItemLabel: 'patch_pack.exe',
    tabRects: [],
    newTabButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    backButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    forwardButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    refreshButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    homeButtonRect: { x: 0, y: 0, width: 0, height: 0 },
    addressBarRect: { x: 0, y: 0, width: 0, height: 0 },
    profileIconRect: { x: 0, y: 0, width: 0, height: 0 },
    downloadIconRect: { x: 0, y: 0, width: 0, height: 0 },
    extensionsIconRect: { x: 0, y: 0, width: 0, height: 0 },
    searchBarRect: { x: 0, y: 0, width: 0, height: 0 },
    searchClearRect: { x: 0, y: 0, width: 0, height: 0 },
    searchSubmitRect: { x: 0, y: 0, width: 0, height: 0 },
    searchHoldSource: null,
    searchHoldTime: 0,
    searchHoldSpaceInserted: false,
    adBannerRect: { x: 0, y: 0, width: 0, height: 0 },
    warningBoxRect: { x: 0, y: 0, width: 0, height: 0 },
    newHeaderRect: { x: 0, y: 0, width: 0, height: 0 },
    contentCardRect: { x: 0, y: 0, width: 0, height: 0 },
    contentTextLines: [],
    productBoxes: [],
    scrollbar: createDefaultBrowserScrollbarState(),
    activeToolbarPopup: null,
    secretBrush: createDefaultSecretBrushState(),
    warningBanner: createDefaultWarningBannerState(),
    adPressTimer: 0,
    adDownloadActive: false,
    adDownloadProgress: 0,
    adDownloadComplete: false,
    downloadNoticeText: '',
    downloadNoticeTimer: 0,
    downloadSource: null,
    antivirusProtected: false,
    brushPackDownloaded: false,
    searchQuery: '',
    searchFocused: false,
    searchFeedback: '',
    searchPresetIndex: 0,
    selectedShortcutIndex: null,
    sandboxNotes: [],
    sandboxGridEnabled: false,
    quickLinkRects: [],
    pageActionRects: [],
    pendingFreshReset: false,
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
      pinnedToTaskbar: true,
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
      pinnedToTaskbar: true,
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
      pinnedToTaskbar: true,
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
      pinnedToTaskbar: true,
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
    {
      id: 'settings',
      title: 'الإعدادات — Settings',
      shortLabel: 'الإعدادات',
      accent: '#60A5FA',
      pinnedToTaskbar: false,
      initialMinimized: false,
      status: 'closed',
      taskbarRect: { x: 0, y: 0, width: 0, height: 0 },
      windowLayout: {
        xRatio: 0.16,
        yRatio: 0.16,
        wRatio: 0.29,
        hRatio: 0.31,
        minW: 270,
        minH: 205,
        maxW: 420,
        maxH: 265,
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
      id: 'taskManager',
      title: 'مدير المهام — Task Manager',
      shortLabel: 'المهام',
      accent: '#22D3EE',
      pinnedToTaskbar: false,
      initialMinimized: false,
      status: 'closed',
      taskbarRect: { x: 0, y: 0, width: 0, height: 0 },
      windowLayout: {
        xRatio: 0.47,
        yRatio: 0.13,
        wRatio: 0.34,
        hRatio: 0.44,
        minW: 300,
        minH: 245,
        maxW: 470,
        maxH: 360,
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
      targetMenuRect: { x: 12, y: height - TASKBAR_HEIGHT - 256, width: 240, height: 248 },
      prevMenuRect: { x: 12, y: height - TASKBAR_HEIGHT, width: 240, height: 0 },
      menuRect: { x: 12, y: height - TASKBAR_HEIGHT, width: 240, height: 0 },
      itemRects: [],
    },
    openCount: 0,
    closedCount: 0,
    systemMetrics: {
      cpuUsage: BASE_SYSTEM_CPU,
      targetCpu: BASE_SYSTEM_CPU,
      lastRecordedCpu: BASE_SYSTEM_CPU,
      temperatureC: 41,
      wifiConnected: true,
      languageCode: 'EN',
      antivirusActive: false,
      antivirusStoreLoadActive: false,
      recycleBinDeleteLoadDelta: 0,
      activeCursorDrawing: false,
      looseSwordCount: 0,
      cpuIconRect: { x: 0, y: 0, width: 56, height: 32 },
      tempIconRect: { x: 0, y: 0, width: 58, height: 32 },
      wifiIconRect: { x: 0, y: 0, width: 28, height: 32 },
      dateIconRect: { x: 0, y: 0, width: 54, height: 32 },
      languageIconRect: { x: 0, y: 0, width: 30, height: 32 },
      shieldIconRect: { x: 0, y: 0, width: 0, height: 32 },
    },
    notificationPanel: {
      isOpen: false,
      animProgress: 0,
      panelRect: { x: width - 314, y: height - TASKBAR_HEIGHT, width: 300, height: 0 },
      targetPanelRect: { x: width - 314, y: height - TASKBAR_HEIGHT - 274, width: 300, height: 266 },
      wifiToggleRect: { x: 0, y: 0, width: 0, height: 0 },
      notifications: [
        {
          id: 1,
          title: 'النظام جاهز',
          detail: 'نواة النظام تعمل بشكل مستقر',
          tone: 'ok',
          timeLabel: 'الآن',
        },
        {
          id: 2,
          title: 'الشبكة متصلة',
          detail: 'الاتصال نشط ومستعد للتحديثات',
          tone: 'info',
          timeLabel: 'الآن',
        },
      ],
      nextNotificationId: 3,
    },
    settingsWindow: {
      taskManagerButtonRect: { x: 0, y: 0, width: 0, height: 0 },
      wifiToggleRect: { x: 0, y: 0, width: 0, height: 0 },
    },
    taskManagerWindow: {
      scrollOffset: 0,
      maxScroll: 0,
      listRect: { x: 0, y: 0, width: 0, height: 0 },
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
    downloadedFile: {
      active: false,
      rect: { x: 26, y: 170, width: 54, height: 58 },
      label: 'patch_pack.exe',
      hits: 0,
      hitsRequired: 2,
      hitCooldown: 0,
      comboResetTimer: 0,
      hitFlash: 0,
    },
    virus: {
      active: false,
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: false,
      insideWindowId: null,
      hp: 120,
      maxHp: 120,
      phase: 0,
      glitchTimer: 0,
      hitFlash: 0,
      spawnAnimTimer: 0,
    },
    selectionCages: [],
    paintTrapBoxes: [],
    fallingInkDrips: [],
    inkPuddles: [],
    inkFootprints: [],
    browser: createDefaultBrowserState(),
    notepad: createDefaultNotepadState(),
    paint: createDefaultPaintStudioState(),
    paintTools: createDefaultPaintTools(),
    paintWaterDroplets: [],
    hoveredPaintToolId: null,
    warningEntities: [],
    nextWarningEntityId: 1,
    dissolveSquares: [],
  };

  layoutDesktopWorld(world, width, height);
  syncSystemMetricsCpu(world);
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

  if (app.id === 'paint' && (app.customExpandLevel ?? 0) > 0.001) {
    const lvl = clamp(app.customExpandLevel ?? 0, 0, 2);
    const w1 = clamp(width * 0.42, Math.max(w, 460), Math.min(540, width - 28));
    const h1 = clamp(playHeight * 0.44, Math.max(h, 256), Math.min(295, playHeight - 40));
    const x1 = clamp(width * 0.30, 14, Math.max(14, width - w1 - 14));
    const y1 = clamp(playHeight * 0.36, 18, Math.max(18, playHeight - h1 - 16));

    const w2 = clamp(width * 0.50, Math.max(w1, 560), Math.min(640, width - 28));
    const h2 = clamp(playHeight * 0.56, Math.max(h1, 330), Math.min(378, playHeight - 40));
    const x2 = clamp(width * 0.25, 14, Math.max(14, width - w2 - 14));
    const y2 = clamp(playHeight * 0.27, 16, Math.max(16, playHeight - h2 - 16));

    if (lvl <= 1) {
      return {
        x: lerp(x, x1, lvl),
        y: lerp(y, y1, lvl),
        width: lerp(w, w1, lvl),
        height: lerp(h, h1, lvl),
      };
    }
    const t2 = lvl - 1;
    return {
      x: lerp(x1, x2, t2),
      y: lerp(y1, y2, t2),
      width: lerp(w1, w2, t2),
      height: lerp(h1, h2, t2),
    };
  }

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
  const menuW = compact ? 206 : 240;
  const coreIds: AppId[] = ['notepad', 'paint', 'browser', 'terminal'];
  const items: Array<{ id: AppId; rect: Rect }> = [];
  coreIds.forEach((id, idx) => {
    items.push({
      id,
      rect: {
        x: sm.menuRect.x + 10,
        y: sm.menuRect.y + 38 + idx * 38,
        width: menuW - 20,
        height: 33,
      },
    });
  });
  // Divider gap + prominent Settings entry at bottom of Start Menu
  items.push({
    id: 'settings',
    rect: {
      x: sm.menuRect.x + 10,
      y: sm.menuRect.y + 38 + coreIds.length * 38 + 12,
      width: menuW - 20,
      height: 36,
    },
  });
  sm.itemRects = items;
}

export function layoutNotificationPanel(world: DesktopWorld): void {
  const np = world.notificationPanel;
  const barY = world.height - world.taskbarHeight;
  const compact = world.width < 640;
  const panelW = compact ? Math.min(280, world.width - 20) : Math.min(316, Math.max(276, Math.round(world.width * 0.22)));
  const panelH = compact ? 250 : 268;
  const panelX = Math.max(10, world.width - panelW - 14);
  const targetY = Math.max(14, barY - panelH - 8);
  np.targetPanelRect = { x: panelX, y: targetY, width: panelW, height: panelH };

  if (np.animProgress <= 0.001) {
    np.panelRect = { x: panelX, y: barY, width: panelW, height: 0 };
    np.wifiToggleRect = { x: 0, y: 0, width: 0, height: 0 };
    return;
  }

  const t = clamp(np.animProgress, 0, 1);
  const curH = panelH * t;
  const curY = barY - 8 - curH;
  np.panelRect = { x: panelX, y: curY, width: panelW, height: curH };

  np.wifiToggleRect = {
    x: panelX + 14,
    y: curY + 114,
    width: panelW - 28,
    height: 46,
  };
}

export function layoutSettingsAndTaskManagerRects(world: DesktopWorld): void {
  const settingsApp = world.apps.find((a) => a.id === 'settings');
  if (
    settingsApp &&
    (settingsApp.status === 'open' || settingsApp.status === 'opening') &&
    settingsApp.animProgress > 0.35
  ) {
    const r = settingsApp.currentRect;
    const bodyY = r.y + WINDOW_TITLEBAR_HEIGHT;
    const bodyH = Math.max(0, r.height - WINDOW_TITLEBAR_HEIGHT);
    const padX = Math.min(18, Math.max(10, r.width * 0.05));
    const innerW = Math.max(80, r.width - padX * 2);
    const wifiH = Math.min(40, Math.max(32, bodyH * 0.2));
    const tmH = Math.min(50, Math.max(38, bodyH * 0.27));
    world.settingsWindow.wifiToggleRect = {
      x: r.x + padX,
      y: bodyY + 58,
      width: innerW,
      height: wifiH,
    };
    world.settingsWindow.taskManagerButtonRect = {
      x: r.x + padX,
      y: bodyY + 58 + wifiH + 10,
      width: innerW,
      height: tmH,
    };
  } else {
    world.settingsWindow.wifiToggleRect = { x: 0, y: 0, width: 0, height: 0 };
    world.settingsWindow.taskManagerButtonRect = { x: 0, y: 0, width: 0, height: 0 };
  }

  const tmApp = world.apps.find((a) => a.id === 'taskManager');
  if (
    tmApp &&
    (tmApp.status === 'open' || tmApp.status === 'opening') &&
    tmApp.animProgress > 0.35
  ) {
    const r = tmApp.currentRect;
    const bodyY = r.y + WINDOW_TITLEBAR_HEIGHT;
    const listY = bodyY + 74;
    const listH = Math.max(40, r.y + r.height - listY - 10);
    world.taskManagerWindow.listRect = {
      x: r.x + 12,
      y: listY,
      width: Math.max(80, r.width - 24),
      height: listH,
    };
    const itemCount = world.systemMetrics.cpuBreakdown?.items.length ?? 0;
    const rowH = 26;
    const contentH = itemCount * rowH + 6;
    world.taskManagerWindow.maxScroll = Math.max(0, contentH - listH);
    world.taskManagerWindow.scrollOffset = clamp(
      world.taskManagerWindow.scrollOffset,
      0,
      world.taskManagerWindow.maxScroll
    );
  } else {
    world.taskManagerWindow.listRect = { x: 0, y: 0, width: 0, height: 0 };
    world.taskManagerWindow.maxScroll = 0;
    world.taskManagerWindow.scrollOffset = 0;
  }
}

export function layoutSystemTray(world: DesktopWorld): void {
  const width = world.width;
  const height = world.height;
  const barY = height - world.taskbarHeight;
  const compact = width < 640;

  // Bottom-right taskbar system tray icons: CPU | Temp | (Antivirus Shield if installed) | Wi-Fi | Lang | Date+Time
  const iconH = compact ? 30 : 34;
  const iconY = barY + (world.taskbarHeight - iconH) * 0.5;
  const trayGap = compact ? 7 : 11;
  const dateGap = compact ? 9 : 13;
  const dateW = compact ? 38 : 48;
  const langW = compact ? 22 : 24;
  const wifiW = compact ? 20 : 22;
  const showShield = world.systemMetrics.antivirusActive;
  const shieldW = showShield ? (compact ? 20 : 22) : 0;
  const tempW = compact ? 20 : 22;
  const cpuW = compact ? 22 : 24;

  const dateX = width - 14 - dateW;
  const langX = dateX - langW - dateGap;
  const wifiX = langX - wifiW - trayGap;
  const shieldX = showShield ? wifiX - shieldW - trayGap : wifiX;
  const tempX = (showShield ? shieldX : wifiX) - tempW - trayGap;
  const cpuX = tempX - cpuW - trayGap;

  world.systemMetrics.dateIconRect = { x: dateX, y: iconY, width: dateW, height: iconH };
  world.systemMetrics.languageIconRect = { x: langX, y: iconY, width: langW, height: iconH };
  world.systemMetrics.wifiIconRect = { x: wifiX, y: iconY, width: wifiW, height: iconH };
  world.systemMetrics.shieldIconRect = { x: shieldX, y: iconY, width: shieldW, height: iconH };
  world.systemMetrics.tempIconRect = { x: tempX, y: iconY, width: tempW, height: iconH };
  world.systemMetrics.cpuIconRect = { x: cpuX, y: iconY, width: cpuW, height: iconH };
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

  layoutSystemTray(world);

  const visibleTaskbarApps = world.apps.filter(
    (app) => app.pinnedToTaskbar !== false || app.status !== 'closed'
  );
  const trayReserve = Math.max(compact ? 226 : 272, width - world.systemMetrics.cpuIconRect.x + 10);
  const availableW = Math.max(150, width - (startX + startSize + 14) - trayReserve);
  const gap = compact ? 5 : 10;
  const visibleCount = Math.max(1, visibleTaskbarApps.length);
  const slotW = clamp(
    (availableW - gap * (visibleCount - 1)) / visibleCount,
    36,
    compact ? 84 : 126
  );

  let cursorX = startX + startSize + (compact ? 8 : 14);
  const visibleSet = new Set(visibleTaskbarApps.map((a) => a.id));
  for (const app of world.apps) {
    if (!visibleSet.has(app.id)) {
      app.taskbarRect = { x: 0, y: 0, width: 0, height: 0 };
      continue;
    }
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

  // Downloaded file icon placed cleanly directly below the Recycle Bin
  world.downloadedFile.rect = {
    x: world.recycleBin.rect.x + 2,
    y: world.recycleBin.rect.y + world.recycleBin.rect.height + 24,
    width: 54,
    height: 58,
  };

  const menuW = compact ? 206 : 240;
  const menuH = 250;
  const menuX = 12;
  const menuY = Math.max(20, barY - menuH - 6);
  world.startMenu.targetMenuRect = { x: menuX, y: menuY, width: menuW, height: menuH };
  updateStartMenuCurrentRect(world);

  for (const app of world.apps) {
    updateAppCurrentRect(app, width, height);
  }
  updateBrowserLayoutRects(world);
  updatePaintLayoutRects(world);
  layoutNotepadLetters(world);
  layoutNotificationPanel(world);
  layoutSettingsAndTaskManagerRects(world);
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

export function pushSystemNotification(
  world: DesktopWorld,
  title: string,
  detail: string,
  tone: 'info' | 'warn' | 'ok' = 'info'
): void {
  const np = world.notificationPanel;
  const now = new Date();
  const timeLabel = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  np.notifications.unshift({
    id: np.nextNotificationId++,
    title,
    detail,
    tone,
    timeLabel,
  });
  if (np.notifications.length > 4) {
    np.notifications.length = 4;
  }
}

export function toggleNotificationPanel(
  world: DesktopWorld,
  forceOpen?: boolean
): boolean {
  const next = forceOpen !== undefined ? forceOpen : !world.notificationPanel.isOpen;
  world.notificationPanel.isOpen = next;
  if (next) {
    world.startMenu.isOpen = false;
  }
  layoutNotificationPanel(world);
  return next;
}

export function setSystemWifiConnected(
  world: DesktopWorld,
  connected: boolean,
  options?: CpuCalculationOptions
): boolean {
  const changed = world.systemMetrics.wifiConnected !== connected;
  world.systemMetrics.wifiConnected = connected;
  if (changed) {
    syncSystemMetricsCpu(world, options);
    updateBrowserLayoutRects(world);
    pushSystemNotification(
      world,
      connected ? 'تم تشغيل الواي فاي' : 'تم إيقاف الواي فاي',
      connected ? 'تمت استعادة اتصال الشبكة' : 'وضع توفير الطاقة وتقليل المعالج',
      connected ? 'ok' : 'warn'
    );
  }
  return changed;
}

export function toggleSystemWifi(
  world: DesktopWorld,
  options?: CpuCalculationOptions
): boolean {
  const next = !world.systemMetrics.wifiConnected;
  setSystemWifiConnected(world, next, options);
  return next;
}

export function scrollTaskManagerBy(world: DesktopWorld, deltaY: number): void {
  const tm = world.taskManagerWindow;
  tm.scrollOffset = clamp(tm.scrollOffset + deltaY, 0, tm.maxScroll);
}

export function stepSystemMetrics(
  world: DesktopWorld,
  activeCreatureCount: number,
  isCursorBusy: boolean,
  dt: number,
  options?: CpuCalculationOptions
): void {
  const syncRes = syncSystemMetricsCpu(world, {
    ...options,
    activeCreatureCount,
    isCursorBusy,
  });
  const targetTemp = clamp(38 + syncRes.nextCpu * 0.38, 34, 105);
  const alpha = 1 - Math.exp(-Math.max(0.001, dt) * 1.4);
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

function clonePaintTrapWall(w: PaintTrapWallState): PaintTrapWallState {
  return {
    intact: w.intact,
    melt: w.melt,
    erased: w.erased,
    hitFlash: w.hitFlash,
    gaps: w.gaps ? w.gaps.map((g) => ({ ...g })) : undefined,
    meltSpots: w.meltSpots ? w.meltSpots.map((s) => ({ ...s })) : undefined,
  };
}

function isTrapBoxAnchoredToPaint(box: PaintTrapBoxState, prevPaintRect: Rect): boolean {
  if (box.attachedWindowId === 'paint' || box.insideWindowId === 'paint') {
    box.attachedWindowId = 'paint';
    return true;
  }
  if (prevPaintRect.width > 40 && prevPaintRect.height > 40) {
    const cx = box.rect.x + box.rect.width * 0.5;
    const cy = box.rect.y + box.rect.height * 0.5;
    if (
      cx >= prevPaintRect.x - 2 &&
      cx <= prevPaintRect.x + prevPaintRect.width + 2 &&
      cy >= prevPaintRect.y &&
      cy <= prevPaintRect.y + prevPaintRect.height + 6
    ) {
      box.attachedWindowId = 'paint';
      box.insideWindowId = 'paint';
      return true;
    }
  }
  return false;
}

function syncPaintTrapBoxesToPaintRect(
  world: DesktopWorld,
  prevRect: Rect,
  nextRect: Rect,
  nextStatus: TaskbarApp['status']
): void {
  const boxes = world.paintTrapBoxes;
  if (!boxes || boxes.length === 0) return;
  if (prevRect.width <= 40 || prevRect.height <= 40 || nextRect.width <= 40 || nextRect.height <= 40) {
    return;
  }
  const dx = nextRect.x - prevRect.x;
  const dy = nextRect.y - prevRect.y;
  const dw = nextRect.width - prevRect.width;
  const dh = nextRect.height - prevRect.height;
  if (
    Math.abs(dx) < 0.01 &&
    Math.abs(dy) < 0.01 &&
    Math.abs(dw) < 0.01 &&
    Math.abs(dh) < 0.01
  ) {
    return;
  }

  for (const box of boxes) {
    if (!box.active) continue;
    if (!isTrapBoxAnchoredToPaint(box, prevRect)) continue;

    let nextBoxX = box.rect.x + dx;
    let nextBoxY = box.rect.y + dy;
    let nextBoxW = box.rect.width;
    let nextBoxH = box.rect.height;

    if (Math.abs(dw) >= 0.5 || Math.abs(dh) >= 0.5) {
      if (nextStatus === 'closing' || nextStatus === 'minimizing') {
        const prevCx = prevRect.x + prevRect.width * 0.5;
        const prevCy = prevRect.y + prevRect.height * 0.5;
        const nextCx = nextRect.x + nextRect.width * 0.5;
        const nextCy = nextRect.y + nextRect.height * 0.5;
        nextBoxX = box.rect.x + (nextCx - prevCx);
        nextBoxY = box.rect.y + (nextCy - prevCy);
      } else {
        const prevInnerTop = prevRect.y + WINDOW_TITLEBAR_HEIGHT + 4;
        const prevInnerBot = Math.min(world.height - TASKBAR_HEIGHT, prevRect.y + prevRect.height - 2);
        const nextInnerTop = nextRect.y + WINDOW_TITLEBAR_HEIGHT + 4;
        const nextInnerBot = Math.min(world.height - TASKBAR_HEIGHT, nextRect.y + nextRect.height - 2);
        const nextInnerH = Math.max(40, nextInnerBot - nextInnerTop);

        nextBoxW = Math.min(box.rect.width, Math.max(60, nextRect.width - 16));
        nextBoxH = Math.min(box.rect.height, Math.max(64, nextInnerH - 2));

        const relCx = clamp(
          (box.rect.x + box.rect.width * 0.5 - prevRect.x) / Math.max(1, prevRect.width),
          0.1,
          0.9
        );
        nextBoxX = clamp(
          nextRect.x + relCx * nextRect.width - nextBoxW * 0.5,
          nextRect.x + 6,
          Math.max(nextRect.x + 6, nextRect.x + nextRect.width - nextBoxW - 6)
        );

        const prevSpanY = Math.max(1, prevInnerBot - prevInnerTop - box.rect.height);
        const relTop = clamp((box.rect.y - prevInnerTop) / prevSpanY, 0, 1);
        const nextSpanY = Math.max(0, nextInnerBot - nextInnerTop - nextBoxH);
        nextBoxY = clamp(
          nextInnerTop + relTop * nextSpanY,
          nextInnerTop,
          Math.max(nextInnerTop, nextInnerBot - nextBoxH)
        );
      }
    }

    const shiftX = nextBoxX - box.rect.x;
    const shiftY = nextBoxY - box.rect.y;
    box.rect.x = nextBoxX;
    box.rect.y = nextBoxY;
    box.rect.width = nextBoxW;
    box.rect.height = nextBoxH;
    box.startX += shiftX;
    box.endX += shiftX;
    box.startY += shiftY;
    box.endY += shiftY;
    box.pendingShiftX = (box.pendingShiftX ?? 0) + shiftX;
    box.pendingShiftY = (box.pendingShiftY ?? 0) + shiftY;
  }
}

function snapshotAndSuspendPaintTraps(world: DesktopWorld, refPaintRect: Rect): void {
  const boxes = world.paintTrapBoxes;
  if (!boxes || boxes.length === 0) return;

  const paintApp = world.apps.find((a) => a.id === 'paint');
  const fallbackRect =
    refPaintRect.width > 40 && refPaintRect.height > 40
      ? refPaintRect
      : paintApp && paintApp.currentRect.width > 40
        ? paintApp.currentRect
        : paintApp
          ? resolveBaseWindowRect(paintApp, world.width, world.height)
          : { x: 400, y: 320, width: 396, height: 180 };

  const innerTop = fallbackRect.y + WINDOW_TITLEBAR_HEIGHT + 4;
  const innerBot = Math.min(world.height - TASKBAR_HEIGHT, fallbackRect.y + fallbackRect.height - 2);
  const innerW = Math.max(1, fallbackRect.width - 12);
  const innerH = Math.max(1, innerBot - innerTop);

  if (!world.savedPaintTraps) world.savedPaintTraps = [];

  for (let i = boxes.length - 1; i >= 0; i--) {
    const box = boxes[i];
    if (!box.active) continue;
    if (!isTrapBoxAnchoredToPaint(box, fallbackRect)) continue;

    const spanX = Math.max(1, innerW - box.rect.width);
    const spanY = Math.max(1, innerH - box.rect.height);
    const snap: SavedPaintTrapSnapshot = {
      id: box.id,
      targetStickmanId: box.targetStickmanId,
      stage: box.stage,
      isReinforced: box.isReinforced,
      wallThickness: box.wallThickness,
      targetWallThickness: box.targetWallThickness,
      upgradeProgress: box.upgradeProgress,
      color: box.color,
      relX: clamp((box.rect.x - (fallbackRect.x + 6)) / spanX, 0, 1),
      relY: clamp((box.rect.y - innerTop) / spanY, 0, 1),
      width: box.rect.width,
      height: box.rect.height,
      soloHits: box.soloHits,
      soloHitsRequired: box.soloHitsRequired,
      walls: {
        top: clonePaintTrapWall(box.walls.top),
        right: clonePaintTrapWall(box.walls.right),
        bottom: clonePaintTrapWall(box.walls.bottom),
        left: clonePaintTrapWall(box.walls.left),
      },
      tightened: box.tightened,
      cornerHandlesVisible: box.cornerHandlesVisible,
      savedBrushSize: world.paint.brushSize,
    };
    const existingIdx = world.savedPaintTraps.findIndex(
      (s) => s.targetStickmanId === snap.targetStickmanId
    );
    if (existingIdx >= 0) {
      world.savedPaintTraps[existingIdx] = snap;
    } else {
      world.savedPaintTraps.push(snap);
    }
    boxes.splice(i, 1);
  }
}

function restoreSavedPaintTraps(world: DesktopWorld): void {
  const saved = world.savedPaintTraps;
  if (!saved || saved.length === 0) return;

  const paintApp = world.apps.find((a) => a.id === 'paint');
  if (!paintApp) return;

  const targetRect = resolveTargetWindowRect(paintApp, world.width, world.height);
  const innerLeft = targetRect.x + 6;
  const innerRight = targetRect.x + targetRect.width - 6;
  const innerTop = targetRect.y + WINDOW_TITLEBAR_HEIGHT + 4;
  const innerBot = Math.min(world.height - TASKBAR_HEIGHT, targetRect.y + targetRect.height - 2);
  const innerW = Math.max(64, innerRight - innerLeft);
  const innerH = Math.max(72, innerBot - innerTop);

  if (!world.paintTrapBoxes) world.paintTrapBoxes = [];
  let hasReinforced = false;
  let restoredBrushSize: number | undefined;

  for (const snap of saved) {
    // Replace any existing box targeting the same stickman
    for (let i = world.paintTrapBoxes.length - 1; i >= 0; i--) {
      if (world.paintTrapBoxes[i].targetStickmanId === snap.targetStickmanId) {
        world.paintTrapBoxes.splice(i, 1);
      }
    }

    const boxW = Math.min(snap.width, Math.max(64, innerW - 4));
    const boxH = Math.min(snap.height, Math.max(72, innerH - 2));
    const spanX = Math.max(0, innerW - boxW);
    const spanY = Math.max(0, innerH - boxH);
    const boxX = innerLeft + clamp(snap.relX, 0, 1) * spanX;
    const boxY = innerTop + clamp(snap.relY, 0, 1) * spanY;

    if (snap.isReinforced) {
      hasReinforced = true;
      if (snap.savedBrushSize !== undefined) {
        restoredBrushSize = snap.savedBrushSize;
      }
    }

    const restored: PaintTrapBoxState = {
      id: snap.id,
      active: true,
      isDrawing: false,
      targetStickmanId: snap.targetStickmanId,
      insideWindowId: 'paint',
      attachedWindowId: 'paint',
      stage: snap.stage,
      isReinforced: snap.isReinforced,
      wallThickness: snap.wallThickness,
      targetWallThickness: snap.targetWallThickness,
      upgradeProgress: snap.upgradeProgress,
      color: snap.color,
      rect: { x: boxX, y: boxY, width: boxW, height: boxH },
      startX: boxX,
      startY: boxY,
      endX: boxX + boxW,
      endY: boxY + boxH,
      drawProgress: 1,
      soloHits: snap.soloHits,
      soloHitsRequired: snap.soloHitsRequired,
      walls: {
        top: clonePaintTrapWall(snap.walls.top),
        right: clonePaintTrapWall(snap.walls.right),
        bottom: clonePaintTrapWall(snap.walls.bottom),
        left: clonePaintTrapWall(snap.walls.left),
      },
      tightened: snap.tightened,
      cornerHandlesVisible: snap.cornerHandlesVisible,
      hitCooldown: 0,
      hitFlash: 0,
      shakeTimer: 0,
      pendingShiftX: 0,
      pendingShiftY: 0,
      pendingRestoreStickman: true,
    };
    world.paintTrapBoxes.push(restored);
  }

  world.savedPaintTraps = [];
  if (restoredBrushSize !== undefined) {
    world.paint.brushSize = restoredBrushSize;
  } else if (hasReinforced) {
    world.paint.brushSize = 36;
  }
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
  } else if (app.id === 'paint') {
    syncPaintTrapBoxesToPaintRect(world, app.prevRect, app.currentRect, app.status);
    updatePaintLayoutRects(world);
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
  } else if (app.id === 'paint') {
    syncPaintTrapBoxesToPaintRect(world, app.prevRect, app.currentRect, app.status);
    updatePaintLayoutRects(world);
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

    const prevStatus = app.status;
    const prevPaintSnapshotRect =
      app.id === 'paint' ? { ...app.currentRect } : null;

    if (app.status === 'open' || app.status === 'opening') {
      const targetMax = app.isMaximized ? 1 : 0;
      if (app.maximizeProgress < targetMax) {
        app.maximizeProgress = Math.min(1, app.maximizeProgress + dt * 4.5);
      } else if (app.maximizeProgress > targetMax) {
        app.maximizeProgress = Math.max(0, app.maximizeProgress - dt * 4.5);
      }
      if (app.id === 'paint') {
        // Only shrink customExpandLevel automatically if targetExpandLevel was explicitly lowered;
        // expanding Paint Studio upward requires the cursor physically dragging the window edge.
        const curExpand = app.customExpandLevel ?? 0;
        const tgtExpand = app.targetExpandLevel ?? 0;
        if (curExpand - tgtExpand > 0.001) {
          app.customExpandLevel = Math.max(tgtExpand, curExpand - dt * 5.8);
        }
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
        if (app.id === 'paint' && prevPaintSnapshotRect) {
          snapshotAndSuspendPaintTraps(world, prevPaintSnapshotRect);
        }
        app.status = 'closed';
        app.isMaximized = false;
        app.maximizeProgress = 0;
        app.customExpandLevel = 0;
        app.targetExpandLevel = 0;
        app.pushOffsetX = 0;
        app.pushVx = 0;
        app.dragOffsetY = 0;
        app.dragVy = 0;
        if (app.id === 'paint' && world.paint.pendingFreshReset) {
          resetPaintStudioInPlace(world.paint);
          resetPaintToolsToDock(world, false);
          refillEyedropperWater(world);
        }
      }
      updateAppCurrentRect(app, world.width, world.height);
    } else if (app.status === 'minimizing') {
      app.animProgress = Math.max(0, app.animProgress - dt * 5.2);
      if (app.animProgress <= 0) {
        if (app.id === 'paint' && prevPaintSnapshotRect) {
          snapshotAndSuspendPaintTraps(world, prevPaintSnapshotRect);
        }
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

    if (
      app.id === 'paint' &&
      prevPaintSnapshotRect &&
      (prevStatus === 'open' || prevStatus === 'closing' || prevStatus === 'minimizing') &&
      (app.status === 'open' || app.status === 'closing' || app.status === 'minimizing')
    ) {
      syncPaintTrapBoxesToPaintRect(world, prevPaintSnapshotRect, app.currentRect, app.status);
    }

    if (app.status === 'open' || app.status === 'opening') {
      openCount++;
    }
  }

  if (world.browser.refreshTimer > 0) {
    world.browser.refreshTimer = Math.max(0, world.browser.refreshTimer - dt);
  }
  if (world.browser.adPressTimer > 0) {
    world.browser.adPressTimer = Math.max(0, world.browser.adPressTimer - dt);
  }
  if (world.browser.adDownloadActive) {
    world.browser.downloadAnimTime += dt;
    world.browser.adDownloadProgress = Math.min(1, world.browser.adDownloadProgress + dt * 0.42);
    if (world.browser.adDownloadProgress >= 1) {
      world.browser.adDownloadActive = false;
      world.browser.adDownloadComplete = true;
      world.browser.downloadAnimTime = 0;
      const dlSource = world.browser.downloadSource ?? 'ad';
      if (dlSource === 'antivirus') {
        world.browser.antivirusProtected = true;
        world.systemMetrics.antivirusActive = true;
      } else if (dlSource === 'brushes') {
        world.browser.brushPackDownloaded = true;
      } else if (!world.downloadedFile.active && !world.virus.active) {
        world.downloadedFile.active = true;
        world.downloadedFile.hits = 0;
        world.downloadedFile.hitCooldown = 0;
        world.downloadedFile.comboResetTimer = 0;
        world.downloadedFile.hitFlash = 0.65;
      }
    }
  } else {
    world.browser.downloadAnimTime = 0;
  }

  if ((world.browser.downloadNoticeTimer ?? 0) > 0) {
    world.browser.downloadNoticeTimer = Math.max(0, (world.browser.downloadNoticeTimer ?? 0) - dt);
    if (world.browser.downloadNoticeTimer <= 0) {
      world.browser.downloadNoticeText = '';
    }
  }

  // Vertical scrollbar hold repeat: initial step on press -> brief pause -> continuous smooth scroll
  const sb = world.browser.scrollbar;
  if (sb.heldButton) {
    const prevElapsed = sb.holdElapsed;
    sb.holdElapsed += dt;
    if (sb.holdElapsed >= sb.repeatDelay && sb.maxScroll > 0) {
      const activeDt = prevElapsed < sb.repeatDelay ? sb.holdElapsed - sb.repeatDelay : dt;
      const dir = sb.heldButton === 'up' ? -1 : 1;
      sb.scrollOffset = clamp(sb.scrollOffset + dir * sb.continuousSpeed * activeDt, 0, sb.maxScroll);
    }
  }

  // Search bar long-press: holding search bar inserts a space to separate words
  if (world.browser.searchHoldSource && !world.browser.searchHoldSpaceInserted) {
    world.browser.searchHoldTime = (world.browser.searchHoldTime ?? 0) + dt;
    if (world.browser.searchHoldTime >= 0.35) {
      insertBrowserSearchSpace(world);
      world.browser.searchHoldSpaceInserted = true;
    }
  }

  updateBrowserLayoutRects(world);
  updatePaintLayoutRects(world);
  layoutNotepadLetters(world);
  layoutSystemTray(world);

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

  // Notification panel smooth rise/close
  if (world.notificationPanel.isOpen) {
    world.notificationPanel.animProgress = Math.min(1, world.notificationPanel.animProgress + dt * 8.0);
  } else {
    world.notificationPanel.animProgress = Math.max(0, world.notificationPanel.animProgress - dt * 7.0);
  }
  layoutNotificationPanel(world);

  world.openCount = openCount;
  // Refresh taskbar tiles when unpinned apps (Settings / Task Manager) open or close
  const compact = world.width < 640;
  const startSize = 40;
  const startX = 12;
  const visibleTaskbarApps = world.apps.filter(
    (app) => app.pinnedToTaskbar !== false || app.status !== 'closed'
  );
  const trayReserve = Math.max(compact ? 226 : 272, world.width - world.systemMetrics.cpuIconRect.x + 10);
  const availableW = Math.max(150, world.width - (startX + startSize + 14) - trayReserve);
  const tileGap = compact ? 5 : 10;
  const visibleCount = Math.max(1, visibleTaskbarApps.length);
  const slotW = clamp(
    (availableW - tileGap * (visibleCount - 1)) / visibleCount,
    36,
    compact ? 84 : 126
  );
  let tbCursorX = startX + startSize + (compact ? 8 : 14);
  const visibleSet = new Set(visibleTaskbarApps.map((a) => a.id));
  for (const app of world.apps) {
    if (!visibleSet.has(app.id)) {
      app.taskbarRect = { x: 0, y: 0, width: 0, height: 0 };
      continue;
    }
    app.taskbarRect = {
      x: tbCursorX,
      y: world.height - world.taskbarHeight + 7,
      width: slotW,
      height: 40,
    };
    tbCursorX += slotW + tileGap;
  }

  layoutSettingsAndTaskManagerRects(world);
  syncSystemMetricsCpu(world);

  // Recycle Bin timers
  const bin = world.recycleBin;
  if (bin.hitCooldown > 0) bin.hitCooldown = Math.max(0, bin.hitCooldown - dt);
  if (bin.shakeTimer > 0) bin.shakeTimer = Math.max(0, bin.shakeTimer - dt);
  if (bin.hitFlash > 0) bin.hitFlash = Math.max(0, bin.hitFlash - dt * 4.5);
  if (bin.ejectAnimTimer > 0) bin.ejectAnimTimer = Math.max(0, bin.ejectAnimTimer - dt);

  // Downloaded File icon timers (requires 2 consecutive hits to crack open and spawn Virus)
  const dFile = world.downloadedFile;
  if (dFile.hitCooldown > 0) dFile.hitCooldown = Math.max(0, dFile.hitCooldown - dt);
  if (dFile.hitFlash > 0) dFile.hitFlash = Math.max(0, dFile.hitFlash - dt * 4.5);
  if (dFile.active && dFile.hits > 0 && dFile.comboResetTimer > 0) {
    dFile.comboResetTimer = Math.max(0, dFile.comboResetTimer - dt);
    if (dFile.comboResetTimer <= 0) {
      dFile.hits = 0;
    }
  }

  // Virus entity idle/spawn settling physics on desktop & topmost open windows
  const virus = world.virus;
  if (virus.active) {
    virus.prevX = virus.x;
    virus.prevY = virus.y;
    virus.phase += dt * 4.5;
    if (virus.glitchTimer > 0) virus.glitchTimer = Math.max(0, virus.glitchTimer - dt);
    if (virus.hitFlash > 0) virus.hitFlash = Math.max(0, virus.hitFlash - dt * 5);
    if (virus.spawnAnimTimer > 0) virus.spawnAnimTimer = Math.max(0, virus.spawnAnimTimer - dt);

    const isPinnedByTriangle =
      virus.pinnedByTriangleId != null &&
      (world.warningEntities ?? []).some(
        (w) =>
          w.id === virus.pinnedByTriangleId &&
          w.status === 'thrown' &&
          w.carriedPart === 'triangle' &&
          w.pinnedEnemy?.kind === 'virus'
      );

    if (isPinnedByTriangle) {
      virus.vx = 0;
      virus.vy = 0;
      virus.grounded = false;
    } else {
      virus.pinnedByTriangleId = null;
      const floorY = world.height - world.taskbarHeight;
      const virusMarginX = Math.min(26, Math.max(10, world.width * 0.1));
      const virusMinY = Math.min(56, floorY);
      const virusGravity = 1480;
      virus.vy = Math.min(1150, virus.vy + virusGravity * dt);
      const rawVirusX = virus.x + virus.vx * dt;
      if (rawVirusX < virusMarginX) {
        virus.x = virusMarginX;
        if (virus.vx < 0) virus.vx = 0;
      } else if (rawVirusX > world.width - virusMarginX) {
        virus.x = world.width - virusMarginX;
        if (virus.vx > 0) virus.vx = 0;
      } else {
        virus.x = rawVirusX;
      }
      let nextY = virus.y + virus.vy * dt;
      if (nextY < virusMinY) {
        nextY = virusMinY;
        if (virus.vy < 0) virus.vy = 0;
      }

      let landed = false;
      let landingY = floorY;

      if (virus.vy >= 0) {
        for (const app of getAppsInZOrder(world, true)) {
          if (!isAppVisiblyOpen(app)) continue;
          const r = app.currentRect;
          if (virus.x >= r.x + 8 && virus.x <= r.x + r.width - 8) {
            if (virus.prevY <= r.y + 8 && nextY >= r.y) {
              if (!isPointOccludedByFrontWindow(world, app.id, virus.x, r.y)) {
                landingY = r.y;
                landed = true;
                break;
              }
            }
          }
        }
      }

      if (!landed && nextY >= floorY) {
        landingY = floorY;
        landed = true;
      }

      if (landed) {
        virus.y = clamp(landingY, virusMinY, floorY);
        virus.vy = 0;
        virus.vx *= Math.pow(0.0005, dt);
        if (Math.abs(virus.vx) < 4) virus.vx = 0;
        virus.grounded = true;
      } else {
        virus.y = clamp(nextY, virusMinY, floorY);
        virus.grounded = false;
      }
    }
  }

  stepSquareDissolveParticles(world, dt);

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

  // Paint Rectangle Trap Box timers
  if (world.paintTrapBoxes) {
    let removedAnyBox = false;
    for (let i = world.paintTrapBoxes.length - 1; i >= 0; i--) {
      const box = world.paintTrapBoxes[i];
      if (!box.active) {
        world.paintTrapBoxes.splice(i, 1);
        removedAnyBox = true;
        continue;
      }
      if (box.hitCooldown > 0) box.hitCooldown = Math.max(0, box.hitCooldown - dt);
      if (box.hitFlash > 0) box.hitFlash = Math.max(0, box.hitFlash - dt * 4.5);
      if (box.shakeTimer > 0) box.shakeTimer = Math.max(0, box.shakeTimer - dt);
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        const w = box.walls[side];
        if (w.hitFlash > 0) w.hitFlash = Math.max(0, w.hitFlash - dt * 4.5);
      }
    }
    if (removedAnyBox) {
      restorePaintThicknessIfNoActiveReinforcedBox(world, 6);
    }
  }
}

export function resetBrowserToFreshSessionInPlace(world: DesktopWorld): void {
  const bState = world.browser;
  const freshTab = createBrowserTab(1, 'newtab');
  bState.tabs = [freshTab];
  bState.activeTabId = freshTab.id;
  bState.nextTabId = 2;
  bState.refreshTimer = 0;
  bState.refreshDuration = 1.45;
  bState.downloadAnimTime = 0;
  bState.downloadItemLabel = 'patch_pack.exe';
  bState.activeToolbarPopup = null;
  bState.adPressTimer = 0;
  bState.adDownloadActive = false;
  bState.adDownloadProgress = 0;
  bState.adDownloadComplete = false;
  bState.downloadNoticeText = '';
  bState.downloadNoticeTimer = 0;
  bState.downloadSource = null;
  bState.antivirusProtected = false;
  bState.brushPackDownloaded = false;
  bState.searchQuery = '';
  bState.searchFocused = false;
  bState.searchFeedback = '';
  bState.searchPresetIndex = 0;
  bState.selectedShortcutIndex = null;
  bState.searchHoldSource = null;
  bState.searchHoldTime = 0;
  bState.searchHoldSpaceInserted = false;
  bState.sandboxNotes = [];
  bState.sandboxGridEnabled = false;
  bState.scrollbar.scrollOffset = 0;
  bState.scrollbar.maxScroll = 0;
  bState.scrollbar.heldButton = null;
  bState.scrollbar.holdSource = null;
  bState.scrollbar.holdElapsed = 0;
  bState.scrollbar.draggingThumb = false;
  bState.warningBanner = createDefaultWarningBannerState((bState.warningBanner?.version ?? 1) + 1);
  if (bState.secretBrush.status !== 'carried') {
    bState.secretBrush.status = 'docked';
    bState.secretBrush.carrierId = null;
    bState.secretBrush.vx = 0;
    bState.secretBrush.vy = 0;
    bState.secretBrush.angle = 0;
    bState.secretBrush.grounded = false;
    bState.secretBrush.flightTime = 0;
    bState.secretBrush.landPauseTimer = 0;
    bState.secretBrush.dissolveTimer = 0;
    bState.secretBrush.dissolveParticleAcc = 0;
    bState.secretBrush.insideWindowId = 'browser';
    bState.secretBrush.justPickedThisPress = false;
    bState.secretBrush.throwArmed = false;
    bState.secretBrush.throwHoldTime = 0;
  }
  bState.pendingFreshReset = false;

  const browserApp = world.apps.find((a) => a.id === 'browser');
  if (browserApp) {
    browserApp.isMaximized = false;
    browserApp.maximizeProgress = 0;
    browserApp.pushOffsetX = 0;
    browserApp.pushVx = 0;
    browserApp.dragOffsetY = 0;
    browserApp.dragVy = 0;
    updateAppCurrentRect(browserApp, world.width, world.height);
  }
  updateBrowserLayoutRects(world);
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
    if (appId === 'browser' && world.browser.pendingFreshReset) {
      resetBrowserToFreshSessionInPlace(world);
    } else if (appId === 'paint') {
      if (world.paint.pendingFreshReset) {
        snapshotAndSuspendPaintTraps(world, app.currentRect);
        resetPaintStudioInPlace(world.paint);
        resetPaintToolsToDock(world, false);
      }
      refillEyedropperWater(world);
    }
    app.status = 'opening';
    app.interactionPulse = 1;
    app.pushVx = 0;
    world.startMenu.isOpen = false;
    if (appId === 'browser') {
      browserRefresh(world);
    } else if (appId === 'paint') {
      updatePaintLayoutRects(world);
      restoreSavedPaintTraps(world);
    }
    layoutSettingsAndTaskManagerRects(world);
    syncSystemMetricsCpu(world);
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
    if (appId === 'paint') {
      handlePaintPointerUp(world.paint);
      world.paint.colorPickerOpen = false;
      world.paint.hoverCanvasPos = null;
      world.paint.hoverWorldPos = null;
      world.paint.hoverUiTarget = null;
    }
    layoutSettingsAndTaskManagerRects(world);
    syncSystemMetricsCpu(world);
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
    if (appId === 'browser') {
      world.browser.pendingFreshReset = true;
    } else if (appId === 'paint') {
      handlePaintPointerUp(world.paint);
      world.paint.pendingFreshReset = true;
      world.paint.colorPickerOpen = false;
      world.paint.hoverCanvasPos = null;
      world.paint.hoverWorldPos = null;
      world.paint.hoverUiTarget = null;
      refillEyedropperWater(world);
    }
    layoutSettingsAndTaskManagerRects(world);
    syncSystemMetricsCpu(world);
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
    if (appId === 'paint') {
      world.paint.colorPickerOpen = false;
      updatePaintLayoutRects(world);
    }
    layoutSettingsAndTaskManagerRects(world);
    syncSystemMetricsCpu(world);
    return app.isMaximized ? 'maximized' : 'restored';
  }
  return null;
}

export function getActiveBrowserTab(world: DesktopWorld): BrowserTab {
  const found = world.browser.tabs.find((t) => t.id === world.browser.activeTabId);
  return found ?? world.browser.tabs[0];
}

export function updatePaintLayoutRects(world: DesktopWorld): void {
  const app = world.apps.find((a) => a.id === 'paint');
  if (!app || app.status === 'closed' || app.status === 'minimized' || app.animProgress <= 0.05) {
    computePaintLayout({ x: 0, y: 0, width: 0, height: 0 }, world.paint);
    syncPaintToolsDockLayout(world);
    return;
  }
  computePaintLayout(app.currentRect, world.paint);
  syncPaintToolsDockLayout(world);
}

function getUnavailablePaintTools(world: DesktopWorld): Set<PaintToolId> | undefined {
  const tools = world.paintTools;
  if (!tools || tools.length === 0) return undefined;
  let missing: Set<PaintToolId> | undefined;
  for (const t of tools) {
    if (t.status !== 'docked') {
      if (!missing) missing = new Set<PaintToolId>();
      missing.add(t.id);
    }
  }
  return missing;
}

export function handlePaintWorldPointerDown(world: DesktopWorld, wx: number, wy: number): boolean {
  const paintApp = world.apps.find((a) => a.id === 'paint');
  if (!paintApp || (paintApp.status !== 'open' && paintApp.status !== 'opening') || paintApp.animProgress < 0.7) {
    return false;
  }
  if (!pointInRect(wx, wy, paintApp.currentRect, 0)) {
    return false;
  }
  if (isPointOccludedByFrontWindow(world, 'paint', wx, wy)) {
    return false;
  }
  bringWindowToFront(world, 'paint');
  return handlePaintPointerDown(world.paint, paintApp.currentRect, wx, wy, getUnavailablePaintTools(world));
}

export function handlePaintWorldPointerMove(
  world: DesktopWorld,
  wx: number,
  wy: number
): { handled: boolean; overCanvas: boolean; overInteractive: boolean } {
  const paintApp = world.apps.find((a) => a.id === 'paint');
  if (!paintApp || (paintApp.status !== 'open' && paintApp.status !== 'opening') || paintApp.animProgress < 0.7) {
    world.paint.hoverCanvasPos = null;
    world.paint.hoverWorldPos = null;
    world.paint.hoverUiTarget = null;
    return { handled: false, overCanvas: false, overInteractive: false };
  }
  const activeDragHandled = handlePaintPointerMove(world.paint, paintApp.currentRect, wx, wy);
  const occluded =
    world.contextMenu.isOpen ||
    (world.startMenu.isOpen && pointInRect(wx, wy, world.startMenu.menuRect, 0)) ||
    !pointInRect(wx, wy, paintApp.currentRect, 0) ||
    isPointOccludedByFrontWindow(world, 'paint', wx, wy);
  if (!activeDragHandled) {
    updatePaintHover(world.paint, paintApp.currentRect, wx, wy, occluded, getUnavailablePaintTools(world));
  }
  const overCanvas =
    (activeDragHandled &&
      (world.paint.activeDrag === 'stroke' ||
        world.paint.activeDrag === 'shape' ||
        world.paint.activeDrag === 'eyedropper')) ||
    (!occluded && world.paint.hoverUiTarget === 'canvas');
  const overInteractive = !occluded && world.paint.hoverUiTarget !== null && world.paint.hoverUiTarget !== 'canvas';
  return { handled: activeDragHandled, overCanvas, overInteractive };
}

export function handlePaintWorldPointerUp(world: DesktopWorld): boolean {
  return handlePaintPointerUp(world.paint);
}

export function updateBrowserLayoutRects(world: DesktopWorld): void {
  const bState = world.browser;
  const app = world.apps.find((a) => a.id === 'browser');
  const offRect: Rect = { x: -100, y: -100, width: 0, height: 0 };
  if (!app || (app.status !== 'open' && app.status !== 'opening') || app.animProgress < 0.35) {
    bState.tabRects = [];
    bState.newTabButtonRect = { ...offRect };
    bState.backButtonRect = { ...offRect };
    bState.forwardButtonRect = { ...offRect };
    bState.refreshButtonRect = { ...offRect };
    bState.homeButtonRect = { ...offRect };
    bState.addressBarRect = { ...offRect };
    bState.profileIconRect = { ...offRect };
    bState.downloadIconRect = { ...offRect };
    bState.extensionsIconRect = { ...offRect };
    bState.searchBarRect = { ...offRect };
    bState.searchClearRect = { ...offRect };
    bState.searchSubmitRect = { ...offRect };
    bState.adBannerRect = { ...offRect };
    bState.warningBoxRect = { ...offRect };
    bState.newHeaderRect = { ...offRect };
    bState.contentCardRect = { ...offRect };
    bState.contentTextLines = [];
    bState.productBoxes = [];
    bState.scrollbar.trackRect = { ...offRect };
    bState.scrollbar.upButtonRect = { ...offRect };
    bState.scrollbar.downButtonRect = { ...offRect };
    bState.scrollbar.thumbRect = { ...offRect };
    bState.scrollbar.maxScroll = 0;
    bState.scrollbar.contentHeight = 0;
    bState.scrollbar.heldButton = null;
    bState.scrollbar.holdSource = null;
    bState.scrollbar.draggingThumb = false;
    bState.secretBrush.dockRect = { ...offRect };
    bState.quickLinkRects = [];
    bState.pageActionRects = [];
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

  // Nav & Address Bar + Top-Right 3 Toolbar Icons (left to right: Extensions Puzzle -> Download Arrow -> Profile Avatar)
  const navY = bodyY + tabBarH + 5;
  bState.backButtonRect = { x: bodyX + 10, y: navY, width: 24, height: 24 };
  bState.forwardButtonRect = { x: bodyX + 38, y: navY, width: 24, height: 24 };
  bState.refreshButtonRect = { x: bodyX + 66, y: navY, width: 24, height: 24 };
  bState.homeButtonRect = { x: bodyX + 94, y: navY, width: 24, height: 24 };

  const navIconSize = 22;
  const navIconGap = 4;
  const profX = bodyX + bodyW - navIconSize - 10;
  const dlX = profX - navIconSize - navIconGap;
  const extX = dlX - navIconSize - navIconGap;
  bState.extensionsIconRect = { x: extX, y: navY + 1, width: navIconSize, height: navIconSize };
  bState.downloadIconRect = { x: dlX, y: navY + 1, width: navIconSize, height: navIconSize };
  bState.profileIconRect = { x: profX, y: navY + 1, width: navIconSize, height: navIconSize };

  const addrX = bodyX + 124;
  bState.addressBarRect = {
    x: addrX,
    y: navY - 1,
    width: Math.max(48, extX - addrX - 8),
    height: 26,
  };

  // Viewport content bounds
  const viewX = bodyX + 14;
  const viewY = bodyY + tabBarH + navBarH + 8;
  const viewW = Math.max(40, bodyW - 28);
  const viewH = Math.max(24, bodyH - (tabBarH + navBarH + 16));
  const activeTab = getActiveBrowserTab(world);

  const resetScrollbar = () => {
    bState.scrollbar.trackRect = { ...offRect };
    bState.scrollbar.upButtonRect = { ...offRect };
    bState.scrollbar.downButtonRect = { ...offRect };
    bState.scrollbar.thumbRect = { ...offRect };
    bState.scrollbar.maxScroll = 0;
    bState.scrollbar.contentHeight = 0;
    bState.scrollbar.viewportHeight = 0;
    bState.scrollbar.scrollOffset = 0;
  };

  if (activeTab.isOffline) {
    bState.searchBarRect = { ...offRect };
    bState.searchClearRect = { ...offRect };
    bState.searchSubmitRect = { ...offRect };
    bState.adBannerRect = { ...offRect };
    bState.warningBoxRect = { ...offRect };
    bState.newHeaderRect = { ...offRect };
    bState.contentCardRect = { ...offRect };
    bState.contentTextLines = [];
    bState.productBoxes = [];
    resetScrollbar();
    bState.secretBrush.dockRect = { ...offRect };
    bState.pageActionRects = [];
    // Reconnect button rect inside offline Dinosaur viewport
    const btnW = Math.min(132, Math.max(80, viewW * 0.42));
    const dinoBottomY = viewY + (viewH >= 240 ? Math.min(viewH * 0.36, 150) : Math.min(viewH * 0.44, 86));
    const btnY = Math.min(viewY + viewH - 30, Math.max(viewY + 46, dinoBottomY + 56));
    bState.quickLinkRects = [
      {
        pageKind: activeTab.pageKind,
        rect: {
          x: viewX + (viewW - btnW) * 0.5,
          y: btnY,
          width: btnW,
          height: 26,
        },
      },
    ];
  } else if (activeTab.pageKind === 'newtab') {
    bState.pageActionRects = [];
    bState.adBannerRect = { ...offRect };
    bState.warningBoxRect = { ...offRect };
    bState.newHeaderRect = { ...offRect };
    bState.contentCardRect = { ...offRect };
    bState.contentTextLines = [];
    bState.productBoxes = [];
    resetScrollbar();
    bState.secretBrush.dockRect = { ...offRect };
    const barW = Math.min(480, Math.max(150, viewW * 0.76));
    const barH = 28;
    const submitW = 44;
    const cardH = clamp(viewH * 0.24, 44, 62);
    const gapBelowSearch = clamp(viewH * 0.09, 14, 24);
    const groupH = barH + gapBelowSearch + cardH;

    const barX = viewX + (viewW - barW) * 0.5;
    const barY = viewY + Math.max(14, (viewH - groupH) * 0.44);

    bState.searchBarRect = {
      x: barX,
      y: barY,
      width: Math.max(88, barW - submitW - 4),
      height: barH,
    };
    if (bState.searchQuery.length > 0 && bState.searchBarRect.width >= 68) {
      const clearSize = 18;
      bState.searchClearRect = {
        x: bState.searchBarRect.x + bState.searchBarRect.width - clearSize - 5,
        y: bState.searchBarRect.y + (bState.searchBarRect.height - clearSize) * 0.5,
        width: clearSize,
        height: clearSize,
      };
    } else {
      bState.searchClearRect = { ...offRect };
    }
    bState.searchSubmitRect = {
      x: barX + barW - submitW,
      y: barY,
      width: submitW,
      height: barH,
    };

    const shortcutCount = viewW >= 260 ? 3 : 2;
    const gapX = viewW >= 600 ? 18 : 12;
    const rowMaxW = Math.min(viewW, Math.max(barW, 540));
    const cardW = clamp((rowMaxW - gapX * (shortcutCount - 1)) / shortcutCount, 88, 168);
    const totalRowW = shortcutCount * cardW + gapX * (shortcutCount - 1);
    const rowStartX = viewX + (viewW - totalRowW) * 0.5;
    const gridTop = barY + barH + gapBelowSearch;

    bState.quickLinkRects = Array.from({ length: shortcutCount }, (_, idx) => ({
      pageKind: (idx === 0 ? 'content' : 'newtab') as BrowserPageKind,
      slotIndex: idx,
      label: idx === 0 ? 'Amazing Store' : '<New shortcut >',
      rect: {
        x: rowStartX + idx * (cardW + gapX),
        y: gridTop,
        width: cardW,
        height: cardH,
      },
    }));
  } else if (activeTab.pageKind === 'content') {
    bState.searchBarRect = { ...offRect };
    bState.searchClearRect = { ...offRect };
    bState.searchSubmitRect = { ...offRect };
    bState.quickLinkRects = [];
    bState.pageActionRects = [];

    const bottomReserve = 8;
    const availH = Math.max(46, viewH - bottomReserve);

    // Far-right vertical scrollbar strip (outside/to the right of Ad sidebar)
    const scrollW = bodyW >= 260 ? 18 : 14;
    const scrollX = bodyX + bodyW - scrollW - 3;
    const scrollY = bodyY + tabBarH + navBarH + 2;
    const scrollH = Math.max(36, bodyH - tabBarH - navBarH - 6);
    const availRight = scrollX - 8;
    const innerViewW = Math.max(40, availRight - viewX);

    let adMinY = viewY + 6;
    let adInitialOffset = 0;
    if (innerViewW >= 230) {
      const adW = clamp(innerViewW * 0.31, 112, 290);
      const maxInitOffset = Math.max(0, availH - 12 - 46);
      adInitialOffset = Math.min(clamp(Math.round(availH * 0.08), 16, 26), maxInitOffset);
      const adH = Math.max(46, availH - 12 - adInitialOffset);
      const curScroll = Math.max(0, bState.scrollbar.scrollOffset);
      adMinY = viewY + 6;
      bState.adBannerRect = {
        x: availRight - adW,
        y: adMinY + Math.max(0, adInitialOffset - curScroll),
        width: adW,
        height: adH,
      };
    } else {
      const adW = Math.max(110, innerViewW - 8);
      const adH = clamp(availH * 0.42, 34, 52);
      bState.adBannerRect = {
        x: viewX + 4,
        y: viewY + Math.max(26, availH - adH - 6),
        width: adW,
        height: adH,
      };
    }

    const storeLayout = computeAmazingStoreContentLayout(
      viewX,
      viewY,
      innerViewW,
      viewH,
      bState.adBannerRect,
      bState.scrollbar.scrollOffset,
      bState.antivirusProtected
    );
    bState.contentCardRect = storeLayout.contentCardRect;
    bState.newHeaderRect = storeLayout.newHeaderRect;
    bState.warningBoxRect = storeLayout.warningBoxRect;
    bState.contentTextLines = storeLayout.contentTextLines;
    bState.productBoxes = storeLayout.productBoxes;
    bState.secretBrush.dockRect = storeLayout.brushDockRect;
    bState.secretBrush.scale = storeLayout.brushScale;

    // Update Scrollbar metrics & interactive rects
    const sbState = bState.scrollbar;
    const vpH = storeLayout.scrollViewportH > 10 ? storeLayout.scrollViewportH : viewH;
    sbState.maxScroll = storeLayout.maxScroll;
    sbState.contentHeight = storeLayout.contentHeight;
    sbState.viewportHeight = vpH;
    sbState.scrollOffset = clamp(sbState.scrollOffset, 0, sbState.maxScroll);
    if (innerViewW >= 230 && adInitialOffset > 0) {
      bState.adBannerRect.y = adMinY + Math.max(0, adInitialOffset - sbState.scrollOffset);
    }

    const btnH = Math.min(20, Math.max(14, Math.floor(scrollH * 0.12)));
    sbState.upButtonRect = { x: scrollX, y: scrollY, width: scrollW, height: btnH };
    sbState.downButtonRect = { x: scrollX, y: scrollY + scrollH - btnH, width: scrollW, height: btnH };
    sbState.trackRect = {
      x: scrollX,
      y: scrollY + btnH + 2,
      width: scrollW,
      height: Math.max(12, scrollH - (btnH + 2) * 2),
    };
    const innerTrackH = Math.max(8, sbState.trackRect.height - 4);
    if (sbState.maxScroll <= 0.5) {
      sbState.thumbRect = {
        x: sbState.trackRect.x + 2,
        y: sbState.trackRect.y + 2,
        width: Math.max(4, sbState.trackRect.width - 4),
        height: innerTrackH,
      };
    } else {
      const ratio = clamp(vpH / Math.max(vpH + 1, sbState.contentHeight), 0.16, 0.92);
      const thumbH = Math.max(20, Math.min(innerTrackH, Math.round(innerTrackH * ratio)));
      const travel = Math.max(0, innerTrackH - thumbH);
      const tScroll = sbState.scrollOffset / sbState.maxScroll;
      sbState.thumbRect = {
        x: sbState.trackRect.x + 2,
        y: sbState.trackRect.y + 2 + travel * tScroll,
        width: Math.max(4, sbState.trackRect.width - 4),
        height: thumbH,
      };
    }
  } else {
    // Search Results view keeps inline search bar + go button + Back to Home + tailored result action cards
    bState.adBannerRect = { ...offRect };
    bState.warningBoxRect = { ...offRect };
    bState.newHeaderRect = { ...offRect };
    bState.contentCardRect = { ...offRect };
    bState.contentTextLines = [];
    bState.productBoxes = [];
    resetScrollbar();
    bState.secretBrush.dockRect = { ...offRect };
    bState.quickLinkRects = [];

    const barH = 26;
    const barY = viewY + 2;
    const submitW = 42;
    const showTopHomeBtn = viewW >= 240;
    const homeBtnW = showTopHomeBtn ? Math.min(92, Math.max(76, viewW * 0.2)) : 0;
    const rightReserve = showTopHomeBtn ? homeBtnW + 8 : 0;
    const totalSearchW = Math.max(100, viewW - rightReserve);

    bState.searchBarRect = {
      x: viewX,
      y: barY,
      width: Math.max(58, totalSearchW - submitW - 4),
      height: barH,
    };
    if (bState.searchQuery.length > 0 && bState.searchBarRect.width >= 60) {
      const clearSize = 18;
      bState.searchClearRect = {
        x: bState.searchBarRect.x + bState.searchBarRect.width - clearSize - 5,
        y: bState.searchBarRect.y + (bState.searchBarRect.height - clearSize) * 0.5,
        width: clearSize,
        height: clearSize,
      };
    } else {
      bState.searchClearRect = { ...offRect };
    }
    bState.searchSubmitRect = {
      x: viewX + totalSearchW - submitW,
      y: barY,
      width: submitW,
      height: barH,
    };

    const actions: Array<{ id: string; label: string; rect: Rect }> = [];
    if (showTopHomeBtn) {
      actions.push({
        id: 'openHome',
        label: 'Back to Home',
        rect: {
          x: viewX + viewW - homeBtnW,
          y: barY,
          width: homeBtnW,
          height: barH,
        },
      });
    } else if (viewH >= 96) {
      const btnH = 24;
      const btnW = Math.min(130, Math.max(86, viewW * 0.34));
      actions.push({
        id: 'openHome',
        label: 'Back to Home',
        rect: {
          x: viewX + 10,
          y: viewY + viewH - btnH - 6,
          width: btnW,
          height: btnH,
        },
      });
    }

    const searchData = getBrowserSearchResults(bState.searchQuery);
    const listTop = viewY + 54;
    const cardGap = 6;
    const availListH = Math.max(0, viewY + viewH - listTop - 4);
    const maxCards = viewH >= 245 ? 3 : 2;
    const cardH = Math.min(54, Math.max(42, Math.floor((availListH - cardGap * (maxCards - 1)) / maxCards)));
    for (let i = 0; i < Math.min(maxCards, searchData.results.length); i++) {
      const item = searchData.results[i];
      if (item.targetPageKind === 'content') {
        const cardY = listTop + i * (cardH + cardGap);
        if (cardY + cardH <= viewY + viewH - 2) {
          actions.push({
            id: 'openStore',
            label: item.badge || 'Open Store',
            rect: {
              x: viewX,
              y: cardY,
              width: viewW,
              height: cardH,
            },
          });
        }
      }
    }

    bState.pageActionRects = actions;
  }
}

export function selectBrowserTab(world: DesktopWorld, tabId: number): boolean {
  const exists = world.browser.tabs.some((t) => t.id === tabId);
  if (!exists) return false;
  world.browser.activeTabId = tabId;
  world.browser.searchFocused = false;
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
    bState.searchFocused = false;
    updateBrowserLayoutRects(world);
    return true;
  }

  bState.tabs.splice(idx, 1);
  if (bState.activeTabId === tabId) {
    const nextIdx = Math.min(idx, bState.tabs.length - 1);
    bState.activeTabId = bState.tabs[nextIdx].id;
  }
  bState.searchFocused = false;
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
  bState.searchFocused = false;
  bState.activeToolbarPopup = null;
  bState.scrollbar.scrollOffset = 0;
  bState.refreshDuration = 1.25;
  bState.refreshTimer = 1.25;
  updateBrowserLayoutRects(world);
  return tab;
}

export function respawnWarningBannerOnRefresh(world: DesktopWorld): void {
  const prevVersion = world.browser.warningBanner?.version ?? 1;
  world.browser.warningBanner = createDefaultWarningBannerState(prevVersion + 1);
}

export function navigateBrowserPage(world: DesktopWorld, pageKind: BrowserPageKind): boolean {
  const tab = getActiveBrowserTab(world);
  if (!tab) return false;
  const entry = BROWSER_PAGES[pageKind];
  world.browser.searchFocused = false;
  world.browser.activeToolbarPopup = null;
  world.browser.scrollbar.scrollOffset = 0;
  world.browser.scrollbar.heldButton = null;
  world.browser.scrollbar.holdSource = null;
  world.browser.scrollbar.draggingThumb = false;
  respawnWarningBannerOnRefresh(world);
  if (tab.pageKind === pageKind) {
    world.browser.refreshDuration = 1.45;
    world.browser.refreshTimer = 1.45;
    updateBrowserLayoutRects(world);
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
  world.browser.refreshDuration = 1.45;
  world.browser.refreshTimer = 1.45;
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
  world.browser.searchFocused = false;
  world.browser.activeToolbarPopup = null;
  world.browser.scrollbar.scrollOffset = 0;
  world.browser.refreshDuration = 1.1;
  world.browser.refreshTimer = 1.1;
  respawnWarningBannerOnRefresh(world);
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
  world.browser.searchFocused = false;
  world.browser.activeToolbarPopup = null;
  world.browser.scrollbar.scrollOffset = 0;
  world.browser.refreshDuration = 1.1;
  world.browser.refreshTimer = 1.1;
  respawnWarningBannerOnRefresh(world);
  updateBrowserLayoutRects(world);
  return true;
}

export function browserRefresh(world: DesktopWorld): void {
  const tab = getActiveBrowserTab(world);
  if (tab) {
    tab.isOffline = !world.systemMetrics.wifiConnected;
  }
  world.browser.searchFocused = false;
  world.browser.activeToolbarPopup = null;
  world.browser.scrollbar.heldButton = null;
  world.browser.scrollbar.holdSource = null;
  world.browser.scrollbar.draggingThumb = false;
  world.browser.refreshDuration = 1.45;
  world.browser.refreshTimer = 1.45;
  if (
    world.browser.secretBrush.status === 'dissolved' ||
    world.browser.secretBrush.status === 'dissolving'
  ) {
    world.browser.secretBrush.status = 'docked';
    world.browser.secretBrush.dissolveTimer = 0;
  }
  respawnWarningBannerOnRefresh(world);
  updateBrowserLayoutRects(world);
}

export function resolveBrowserSearchTarget(query: string): BrowserPageKind | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return 'search';
}

export function triggerBrowserAdDownload(
  world: DesktopWorld,
  source: 'ad' | 'brushes' | 'antivirus' = 'ad'
): boolean {
  const bState = world.browser;
  bState.activeToolbarPopup = null;
  bState.downloadSource = source;
  if (source === 'ad') {
    bState.adPressTimer = 0.24;
    bState.downloadItemLabel = 'patch_pack.exe';
    const alreadyPresent = world.downloadedFile.active || world.virus.active;
    if (alreadyPresent) {
      bState.adDownloadActive = false;
      bState.adDownloadProgress = 1;
      bState.adDownloadComplete = true;
      bState.downloadAnimTime = 0;
      bState.downloadNoticeText = 'Already downloaded';
      bState.downloadNoticeTimer = 2.6;
    } else if (!bState.adDownloadActive) {
      bState.downloadNoticeText = '';
      bState.downloadNoticeTimer = 0;
      bState.adDownloadActive = true;
      bState.adDownloadProgress = 0;
      bState.adDownloadComplete = false;
      bState.downloadAnimTime = 0;
    }
  } else {
    bState.downloadNoticeText = '';
    bState.downloadNoticeTimer = 0;
    bState.downloadItemLabel =
      source === 'brushes' ? 'amazing_brushes_v2.zip' : 'stickguard_shield.exe';
    bState.adDownloadActive = true;
    bState.adDownloadProgress = 0;
    bState.adDownloadComplete = false;
    bState.downloadAnimTime = 0;
  }
  updateBrowserLayoutRects(world);
  return true;
}

export function submitBrowserSearch(world: DesktopWorld, customQuery?: string): BrowserPageKind | null {
  const bState = world.browser;
  if (customQuery !== undefined) {
    bState.searchQuery = customQuery;
  }
  const cleanQuery = bState.searchQuery.trim();
  if (!cleanQuery) {
    bState.searchQuery = '';
    bState.searchFocused = true;
    bState.searchFeedback = 'Place letters or type a word to search';
    return null;
  }
  bState.searchQuery = cleanQuery;
  bState.searchFocused = false;
  const target = resolveBrowserSearchTarget(cleanQuery);
  if (target === 'newtab') {
    bState.searchFeedback = '';
    navigateBrowserPage(world, 'newtab');
    return 'newtab';
  }
  if (target === 'content') {
    bState.searchFeedback = '';
    navigateBrowserPage(world, 'content');
    return 'content';
  }
  const tab = getActiveBrowserTab(world);
  if (!tab) return null;
  const isFreedomQuery = cleanQuery.toLowerCase() === 'freedom';
  const entry: BrowserPageEntry = {
    pageKind: 'search',
    title: isFreedomQuery ? `Search: ${cleanQuery}` : `Site Not Found — ${cleanQuery}`,
    url: `https://search.stickos.local/?q=${encodeURIComponent(cleanQuery)}`,
    accent: isFreedomQuery ? BROWSER_PAGES.search.accent : '#64748B',
  };
  const nextHistory = tab.history.slice(0, tab.historyIndex + 1);
  nextHistory.push(entry);
  tab.history = nextHistory;
  tab.historyIndex = nextHistory.length - 1;
  tab.pageKind = entry.pageKind;
  tab.title = entry.title;
  tab.url = entry.url;
  tab.accent = entry.accent;
  bState.searchFeedback = '';
  bState.refreshDuration = 1.25;
  bState.refreshTimer = 1.25;
  updateBrowserLayoutRects(world);
  return 'search';
}

export function insertBrowserSearchSpace(world: DesktopWorld): boolean {
  const bState = world.browser;
  if (bState.searchQuery.length >= 48) return false;
  bState.searchQuery = `${bState.searchQuery} `;
  bState.searchFocused = true;
  bState.searchFeedback = 'Space added';
  updateBrowserLayoutRects(world);
  return true;
}

export function beginBrowserSearchPress(
  world: DesktopWorld,
  source: 'pointer' | 'stickman'
): void {
  const bState = world.browser;
  bState.searchFocused = true;
  bState.searchHoldSource = source;
  bState.searchHoldTime = 0;
  bState.searchHoldSpaceInserted = false;
}

export function endBrowserSearchPress(
  world: DesktopWorld,
  source?: 'pointer' | 'stickman'
): void {
  const bState = world.browser;
  if (source && bState.searchHoldSource !== source) return;
  bState.searchHoldSource = null;
  bState.searchHoldTime = 0;
  bState.searchHoldSpaceInserted = false;
}

export function ejectBrowserSearchLetters(world: DesktopWorld): boolean {
  const bState = world.browser;
  const placedLetters = (world.notepad?.letters ?? []).filter((l) => l.status === 'placed');
  const hadContent = bState.searchQuery.length > 0 || placedLetters.length > 0;
  if (!hadContent) return false;

  const sr = bState.searchBarRect;
  const browserApp = world.apps.find((a) => a.id === 'browser');
  const br = browserApp?.currentRect;
  const baseCenterX =
    sr.width > 16
      ? sr.x + sr.width * 0.45
      : br
        ? br.x + br.width * 0.5
        : world.width * 0.5;
  const baseCenterY =
    sr.height > 8
      ? sr.y + sr.height * 0.5
      : br
        ? br.y + 110
        : world.height * 0.4;

  const count = placedLetters.length;
  for (let i = 0; i < count; i++) {
    const letter = placedLetters[i];
    const spreadNorm = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const startX = clamp(baseCenterX + spreadNorm * Math.min(72, count * 9), 16, Math.max(16, world.width - 16));
    const startY = clamp(baseCenterY, 18, Math.max(18, world.height - world.taskbarHeight - 16));
    letter.status = 'thrown';
    letter.carrierId = null;
    letter.lastThrowerId = null;
    letter.grounded = false;
    letter.flightTime = 0.16;
    letter.insideWindowId = 'browser';
    letter.placedAnimTimer = 0;
    letter.justPickedThisPress = false;
    letter.throwArmed = false;
    letter.throwHoldTime = 0;
    letter.x = startX;
    letter.y = startY;
    letter.vx = spreadNorm * 235 + (i % 2 === 0 ? -55 : 55);
    letter.vy = -195 - (i % 3) * 42;
    letter.angle = spreadNorm * 0.4;
  }

  bState.searchQuery = '';
  bState.searchFocused = false;
  bState.searchFeedback = '';
  bState.searchHoldSource = null;
  bState.searchHoldTime = 0;
  bState.searchHoldSpaceInserted = false;
  updateBrowserLayoutRects(world);
  return true;
}

export function interactBrowserSearchBar(world: DesktopWorld): boolean {
  const bState = world.browser;
  if (!bState.searchFocused) {
    bState.searchFocused = true;
    bState.searchFeedback = bState.searchQuery.trim()
      ? 'Press go to view search results'
      : 'Type or place letters to search';
    return true;
  }
  if (bState.searchQuery.trim()) {
    submitBrowserSearch(world);
  } else {
    bState.searchFeedback = 'Type or place letters to search';
  }
  return true;
}

export function activateBrowserPageAction(world: DesktopWorld, actionId: string): boolean {
  if (actionId === 'openHome') {
    return navigateBrowserPage(world, 'newtab');
  }
  if (actionId === 'openStore') {
    return navigateBrowserPage(world, 'content');
  }
  return false;
}

export function scrollBrowserBy(world: DesktopWorld, deltaPx: number): boolean {
  const sb = world.browser.scrollbar;
  if (sb.maxScroll <= 0) return false;
  const next = clamp(sb.scrollOffset + deltaPx, 0, sb.maxScroll);
  const changed = Math.abs(next - sb.scrollOffset) > 0.01;
  sb.scrollOffset = next;
  updateBrowserLayoutRects(world);
  return changed;
}

export function beginBrowserScrollbarButtonHold(
  world: DesktopWorld,
  dir: 'up' | 'down',
  source: 'pointer' | 'stickman' = 'stickman'
): boolean {
  const browserApp = world.apps.find((a) => a.id === 'browser');
  if (!browserApp || browserApp.status !== 'open' || browserApp.animProgress < 0.6) {
    return false;
  }
  const activeTab = getActiveBrowserTab(world);
  if (!world.systemMetrics.wifiConnected || activeTab.pageKind !== 'content') return false;

  updateBrowserLayoutRects(world);
  const sb = world.browser.scrollbar;
  const targetRect = dir === 'up' ? sb.upButtonRect : sb.downButtonRect;
  if (targetRect.width <= 4 || targetRect.height <= 4) return false;

  world.browser.activeToolbarPopup = null;
  sb.heldButton = dir;
  sb.holdSource = source;
  sb.holdElapsed = 0;
  sb.draggingThumb = false;
  const delta = dir === 'up' ? -sb.stepPx : sb.stepPx;
  sb.scrollOffset = clamp(sb.scrollOffset + delta, 0, sb.maxScroll);
  updateBrowserLayoutRects(world);
  return true;
}

export function beginBrowserScrollbarPress(world: DesktopWorld, wx: number, wy: number): boolean {
  const browserApp = world.apps.find((a) => a.id === 'browser');
  if (!browserApp || browserApp.status !== 'open' || browserApp.animProgress < 0.6) {
    return false;
  }
  if (!pointInRect(wx, wy, browserApp.currentRect, 0)) return false;
  if (isPointOccludedByFrontWindow(world, 'browser', wx, wy)) return false;
  const activeTab = getActiveBrowserTab(world);
  if (!world.systemMetrics.wifiConnected || activeTab.pageKind !== 'content') return false;

  updateBrowserLayoutRects(world);
  const sb = world.browser.scrollbar;

  if (sb.upButtonRect.width > 4 && pointInRect(wx, wy, sb.upButtonRect, 2)) {
    return beginBrowserScrollbarButtonHold(world, 'up', 'pointer');
  }

  if (sb.downButtonRect.width > 4 && pointInRect(wx, wy, sb.downButtonRect, 2)) {
    return beginBrowserScrollbarButtonHold(world, 'down', 'pointer');
  }

  if (sb.thumbRect.width > 2 && pointInRect(wx, wy, sb.thumbRect, 3)) {
    world.browser.activeToolbarPopup = null;
    sb.draggingThumb = true;
    sb.dragStartY = wy;
    sb.dragStartOffset = sb.scrollOffset;
    sb.heldButton = null;
    sb.holdSource = null;
    return true;
  }

  if (sb.trackRect.width > 4 && pointInRect(wx, wy, sb.trackRect, 2)) {
    world.browser.activeToolbarPopup = null;
    const step = Math.max(sb.stepPx * 2, sb.viewportHeight * 0.65);
    const dir = wy < sb.thumbRect.y ? -1 : 1;
    sb.scrollOffset = clamp(sb.scrollOffset + dir * step, 0, sb.maxScroll);
    updateBrowserLayoutRects(world);
    return true;
  }

  return false;
}

export function moveBrowserScrollbarDrag(world: DesktopWorld, wy: number): boolean {
  const sb = world.browser.scrollbar;
  if (!sb.draggingThumb || sb.maxScroll <= 0) return false;
  const travel = Math.max(1, sb.trackRect.height - 4 - sb.thumbRect.height);
  const dy = wy - sb.dragStartY;
  sb.scrollOffset = clamp(sb.dragStartOffset + (dy / travel) * sb.maxScroll, 0, sb.maxScroll);
  updateBrowserLayoutRects(world);
  return true;
}

export function endBrowserScrollbarPress(world: DesktopWorld): void {
  const sb = world.browser.scrollbar;
  sb.heldButton = null;
  sb.holdSource = null;
  sb.holdElapsed = 0;
  sb.draggingThumb = false;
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

  // Top-right 3 clickable toolbar icons: Extensions, Download, Profile Avatar (no visual outline)
  if (bState.extensionsIconRect.width > 4 && pointInRect(wx, wy, bState.extensionsIconRect, 2)) {
    bState.searchFocused = false;
    bState.activeToolbarPopup = bState.activeToolbarPopup === 'extensions' ? null : 'extensions';
    return true;
  }
  if (bState.downloadIconRect.width > 4 && pointInRect(wx, wy, bState.downloadIconRect, 2)) {
    bState.searchFocused = false;
    bState.activeToolbarPopup = bState.activeToolbarPopup === 'downloads' ? null : 'downloads';
    return true;
  }
  if (bState.profileIconRect.width > 4 && pointInRect(wx, wy, bState.profileIconRect, 2)) {
    bState.searchFocused = false;
    bState.activeToolbarPopup = bState.activeToolbarPopup === 'profile' ? null : 'profile';
    return true;
  }

  bState.activeToolbarPopup = null;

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
    bState.searchFocused = false;
    browserRefresh(world);
    return true;
  }
  if (pointInRect(wx, wy, bState.homeButtonRect, 2)) {
    return navigateBrowserPage(world, 'newtab');
  }

  if (bState.searchSubmitRect.width > 0 && pointInRect(wx, wy, bState.searchSubmitRect, 2)) {
    submitBrowserSearch(world);
    return true;
  }
  if (bState.searchClearRect.width > 4 && pointInRect(wx, wy, bState.searchClearRect, 3)) {
    return ejectBrowserSearchLetters(world);
  }
  if (bState.searchBarRect.width > 0 && pointInRect(wx, wy, bState.searchBarRect, 2)) {
    bState.searchFocused = true;
    bState.searchFeedback = bState.searchQuery.trim()
      ? 'Press go to view search results (hold for space)'
      : 'Type or place letters to search (hold for space)';
    return true;
  }

  bState.searchFocused = false;

  // Scrollbar button & track clicks (also supported via beginBrowserScrollbarPress for hold repeat/drag)
  if (bState.scrollbar.upButtonRect.width > 4 && pointInRect(wx, wy, bState.scrollbar.upButtonRect, 2)) {
    scrollBrowserBy(world, -bState.scrollbar.stepPx);
    return true;
  }
  if (bState.scrollbar.downButtonRect.width > 4 && pointInRect(wx, wy, bState.scrollbar.downButtonRect, 2)) {
    scrollBrowserBy(world, bState.scrollbar.stepPx);
    return true;
  }
  if (bState.scrollbar.trackRect.width > 4 && pointInRect(wx, wy, bState.scrollbar.trackRect, 2)) {
    const step = Math.max(bState.scrollbar.stepPx * 2, bState.scrollbar.viewportHeight * 0.65);
    const dir = wy < bState.scrollbar.thumbRect.y ? -1 : 1;
    scrollBrowserBy(world, dir * step);
    return true;
  }

  // Warning box frameless bottom-right "dismiss" text label (when docked inside Amazing Store)
  const activeTabForWarn = getActiveBrowserTab(world);
  if (
    bState.warningBanner.status === 'docked' &&
    activeTabForWarn?.pageKind === 'content' &&
    !activeTabForWarn?.isOffline &&
    getBrowserLoadProgress(bState) >= 0.84 &&
    bState.warningBoxRect.width > 24 &&
    bState.warningBoxRect.height > 18
  ) {
    const warnR = bState.warningBoxRect;
    const localDismiss = getWarningDismissLocalRect(warnR.width, warnR.height);
    const dismissR: Rect = {
      x: warnR.x + warnR.width * 0.5 + localDismiss.x,
      y: warnR.y + warnR.height * 0.5 + localDismiss.y,
      width: localDismiss.width,
      height: localDismiss.height,
    };
    if (pointInRect(wx, wy, dismissR, 4)) {
      spawnWarningBannerSquareDissolve(
        world,
        warnR.x + warnR.width * 0.5,
        warnR.y + warnR.height * 0.5,
        warnR.width,
        warnR.height,
        0,
        bState.warningBanner.triangleDetached
      );
      bState.warningBanner.status = 'detached';
      bState.warningBanner.grabHoldTime = 0;
      bState.warningBanner.grabHoldSource = null;
      bState.warningBanner.grabHoldPart = null;
      return true;
    }
  }

  // Product Boxes buttons inside clipped Amazing Store card
  const cardR = bState.contentCardRect;
  if (cardR.width > 10 && pointInRect(wx, wy, cardR, 0)) {
    for (const box of bState.productBoxes) {
      if (
        (box.kind === 'brushes' || box.kind === 'antivirus') &&
        box.buttonRect &&
        pointInRect(wx, wy, box.buttonRect, 2)
      ) {
        return triggerBrowserAdDownload(world, box.kind);
      }
    }
  }

  if (bState.adBannerRect.width > 0 && pointInRect(wx, wy, bState.adBannerRect, 2)) {
    return triggerBrowserAdDownload(world, 'ad');
  }

  for (const pa of bState.pageActionRects) {
    if (pointInRect(wx, wy, pa.rect, 2)) {
      return activateBrowserPageAction(world, pa.id);
    }
  }

  for (let idx = 0; idx < bState.quickLinkRects.length; idx++) {
    const ql = bState.quickLinkRects[idx];
    if (pointInRect(wx, wy, ql.rect, 2)) {
      if (getActiveBrowserTab(world)?.isOffline) {
        setSystemWifiConnected(world, true);
        browserRefresh(world);
        updateBrowserLayoutRects(world);
      } else if (ql.pageKind && ql.pageKind !== 'newtab') {
        bState.selectedShortcutIndex = ql.slotIndex ?? idx;
        navigateBrowserPage(world, ql.pageKind);
      } else {
        const slotIdx = ql.slotIndex ?? idx;
        bState.selectedShortcutIndex = slotIdx;
        bState.searchFeedback = `New shortcut #${slotIdx + 1} selected`;
        browserRefresh(world);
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

function minDistToRectBounds(probes: Array<{ x: number; y: number }>, r: Rect): number {
  let best = Infinity;
  for (const pt of probes) {
    const dx = pt.x < r.x ? r.x - pt.x : pt.x > r.x + r.width ? pt.x - (r.x + r.width) : 0;
    const dy = pt.y < r.y ? r.y - pt.y : pt.y > r.y + r.height ? pt.y - (r.y + r.height) : 0;
    const d = Math.hypot(dx, dy);
    if (d < best) best = d;
  }
  return best;
}

export interface HighlightedInteractTarget {
  kind: InteractReachState['targetKind'];
  rect: Rect;
  appId?: AppId;
  browserTabId?: number;
  browserPageKind?: BrowserPageKind;
  browserActionId?: string;
  browserShortcutIndex?: number;
  warningDismissSource?: 'dock' | 'world' | 'piece' | null;
  warningDismissEntityId?: number | null;
  warningDismissPieceIndex?: number | null;
}

function compareInteractCandidates(
  a: { rect: Rect; boundDist: number; centerDist: number; pelvisDist: number; priority: number },
  b: { rect: Rect; boundDist: number; centerDist: number; pelvisDist: number; priority: number }
): number {
  if (Math.abs(a.boundDist - b.boundDist) > 1.5) {
    return a.boundDist - b.boundDist;
  }
  if (a.priority !== b.priority) {
    return a.priority - b.priority;
  }
  if (Math.abs(a.pelvisDist - b.pelvisDist) > 1.5) {
    return a.pelvisDist - b.pelvisDist;
  }
  return a.centerDist - b.centerDist;
}

/**
 * Single source of truth for BOTH the visual selection highlight in renderer.ts
 * and Stickman Interact/Activate execution in findBestInteractTarget / triggerStickmanInteractions.
 * Guarantees that whatever single tab, window icon, or button is visually highlighted
 * is strictly what pressing Interact activates.
 */
export function getHighlightedInteractTarget(
  world: DesktopWorld,
  stickman: Stickman
): HighlightedInteractTarget | null {
  const probes = getStickmanProbePoints(stickman);
  const px = stickman.points.pelvis.x;
  const py = stickman.points.pelvis.y;

  type Candidate = HighlightedInteractTarget & {
    boundDist: number;
    centerDist: number;
    pelvisDist: number;
    priority: number;
  };

  const makeCandidate = (
    item: HighlightedInteractTarget,
    priority = 1
  ): Candidate => {
    const cx = item.rect.x + item.rect.width * 0.5;
    const cy = item.rect.y + item.rect.height * 0.5;
    return {
      ...item,
      boundDist: minDistToRectBounds(probes, item.rect),
      centerDist: closestProbeDist(probes, item.rect),
      pelvisDist: Math.hypot(px - cx, py - cy),
      priority,
    };
  };

  // 1. Open windows top-to-bottom: titlebar buttons + Browser internal controls (non-occluded only)
  const appsTopToBottom = getAppsInZOrder(world, true);
  for (const app of appsTopToBottom) {
    if (app.status !== 'open' || app.animProgress <= 0.5) continue;

    const isVisibleAt = (r: Rect) =>
      r.width > 4 &&
      r.height > 4 &&
      !isPointOccludedByFrontWindow(world, app.id, r.x + r.width * 0.5, r.y + r.height * 0.5);

    const winCandidates: Candidate[] = [];
    const titlePad = 24;
    if (
      isVisibleAt(app.minimizeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.minimizeButtonRect, titlePad))
    ) {
      winCandidates.push(makeCandidate({ kind: 'minimize', rect: app.minimizeButtonRect, appId: app.id }, 0));
    }
    if (
      isVisibleAt(app.maximizeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.maximizeButtonRect, titlePad))
    ) {
      winCandidates.push(makeCandidate({ kind: 'maximize', rect: app.maximizeButtonRect, appId: app.id }, 0));
    }
    if (
      isVisibleAt(app.closeButtonRect) &&
      probes.some((pt) => pointInRect(pt.x, pt.y, app.closeButtonRect, titlePad))
    ) {
      winCandidates.push(makeCandidate({ kind: 'close', rect: app.closeButtonRect, appId: app.id }, 0));
    }

    if (app.id === 'browser') {
      const bState = world.browser;
      const bPad = 14;
      for (const tRect of bState.tabRects) {
        const closeVisible = isVisibleAt(tRect.closeRect);
        const tabVisible = isVisibleAt(tRect.rect);
        if (
          closeVisible &&
          probes.some((pt) => pointInRect(pt.x, pt.y, tRect.closeRect, 5)) &&
          closestProbeDist(probes, tRect.closeRect) <= 13
        ) {
          winCandidates.push(
            makeCandidate(
              { kind: 'browserTabClose', rect: tRect.closeRect, appId: 'browser', browserTabId: tRect.id },
              1
            )
          );
        } else if (tabVisible && probes.some((pt) => pointInRect(pt.x, pt.y, tRect.rect, bPad))) {
          winCandidates.push(
            makeCandidate(
              { kind: 'browserTab', rect: tRect.rect, appId: 'browser', browserTabId: tRect.id },
              1
            )
          );
        }
      }
      if (isVisibleAt(bState.newTabButtonRect) && probes.some((pt) => pointInRect(pt.x, pt.y, bState.newTabButtonRect, bPad))) {
        winCandidates.push(makeCandidate({ kind: 'browserNewTab', rect: bState.newTabButtonRect, appId: 'browser' }, 1));
      }
      if (isVisibleAt(bState.backButtonRect) && probes.some((pt) => pointInRect(pt.x, pt.y, bState.backButtonRect, bPad))) {
        winCandidates.push(makeCandidate({ kind: 'browserBack', rect: bState.backButtonRect, appId: 'browser' }, 1));
      }
      if (isVisibleAt(bState.forwardButtonRect) && probes.some((pt) => pointInRect(pt.x, pt.y, bState.forwardButtonRect, bPad))) {
        winCandidates.push(makeCandidate({ kind: 'browserForward', rect: bState.forwardButtonRect, appId: 'browser' }, 1));
      }
      if (isVisibleAt(bState.refreshButtonRect) && probes.some((pt) => pointInRect(pt.x, pt.y, bState.refreshButtonRect, bPad))) {
        winCandidates.push(makeCandidate({ kind: 'browserRefresh', rect: bState.refreshButtonRect, appId: 'browser' }, 1));
      }
      if (isVisibleAt(bState.homeButtonRect) && probes.some((pt) => pointInRect(pt.x, pt.y, bState.homeButtonRect, bPad))) {
        winCandidates.push(makeCandidate({ kind: 'browserHome', rect: bState.homeButtonRect, appId: 'browser' }, 1));
      }
      if (
        stickman.hasLetter &&
        isVisibleAt(bState.searchBarRect) &&
        probes.some((pt) => pointInRect(pt.x, pt.y, bState.searchBarRect, 24))
      ) {
        winCandidates.push(makeCandidate({ kind: 'browserSearch', rect: bState.searchBarRect, appId: 'browser' }, 0));
      } else {
        if (
          !stickman.hasLetter &&
          isVisibleAt(bState.searchClearRect) &&
          probes.some((pt) => pointInRect(pt.x, pt.y, bState.searchClearRect, 6))
        ) {
          winCandidates.push(makeCandidate({ kind: 'browserSearchClear', rect: bState.searchClearRect, appId: 'browser' }, 1));
        }
        if (isVisibleAt(bState.searchSubmitRect) && probes.some((pt) => pointInRect(pt.x, pt.y, bState.searchSubmitRect, bPad))) {
          winCandidates.push(makeCandidate({ kind: 'browserSearchSubmit', rect: bState.searchSubmitRect, appId: 'browser' }, 1));
        }
        if (isVisibleAt(bState.searchBarRect) && probes.some((pt) => pointInRect(pt.x, pt.y, bState.searchBarRect, bPad))) {
          winCandidates.push(makeCandidate({ kind: 'browserSearch', rect: bState.searchBarRect, appId: 'browser' }, 2));
        }
      }
      const sbUpR = bState.scrollbar.upButtonRect;
      const sbDnR = bState.scrollbar.downButtonRect;
      const nearScrollUp =
        isVisibleAt(sbUpR) && probes.some((pt) => pointInRect(pt.x, pt.y, sbUpR, 20));
      const nearScrollDn =
        isVisibleAt(sbDnR) && probes.some((pt) => pointInRect(pt.x, pt.y, sbDnR, 20));
      if (nearScrollUp) {
        winCandidates.push(makeCandidate({ kind: 'browserScrollUp', rect: sbUpR, appId: 'browser' }, 1));
      }
      if (nearScrollDn) {
        winCandidates.push(makeCandidate({ kind: 'browserScrollDown', rect: sbDnR, appId: 'browser' }, 1));
      }
      const onScrollbarSide =
        (nearScrollUp || nearScrollDn) &&
        bState.adBannerRect.width > 0 &&
        px >= bState.adBannerRect.x + bState.adBannerRect.width - 14;
      if (
        !onScrollbarSide &&
        isVisibleAt(bState.adBannerRect) &&
        probes.some((pt) => pointInRect(pt.x, pt.y, bState.adBannerRect, bPad))
      ) {
        winCandidates.push(makeCandidate({ kind: 'browserAd', rect: bState.adBannerRect, appId: 'browser' }, 2));
      }
      for (const pa of bState.pageActionRects) {
        if (isVisibleAt(pa.rect) && probes.some((pt) => pointInRect(pt.x, pt.y, pa.rect, bPad))) {
          winCandidates.push(
            makeCandidate(
              { kind: 'browserPageAction', rect: pa.rect, appId: 'browser', browserActionId: pa.id },
              2
            )
          );
        }
      }
      for (let qIdx = 0; qIdx < bState.quickLinkRects.length; qIdx++) {
        const ql = bState.quickLinkRects[qIdx];
        if (isVisibleAt(ql.rect) && probes.some((pt) => pointInRect(pt.x, pt.y, ql.rect, bPad))) {
          winCandidates.push(
            makeCandidate(
              {
                kind: 'browserQuickLink',
                rect: ql.rect,
                appId: 'browser',
                browserPageKind: ql.pageKind,
                browserShortcutIndex: ql.slotIndex ?? qIdx,
              },
              2
            )
          );
        }
      }
      // Docked Warning Banner frameless "dismiss" label inside Amazing Store
      const activeBrowserTab = getActiveBrowserTab(world);
      const dockWarnR = bState.warningBoxRect;
      if (
        bState.warningBanner.status === 'docked' &&
        activeBrowserTab?.pageKind === 'content' &&
        !activeBrowserTab?.isOffline &&
        getBrowserLoadProgress(bState) >= 0.84 &&
        dockWarnR.width > 24 &&
        dockWarnR.height > 18
      ) {
        const localDismiss = getWarningDismissLocalRect(dockWarnR.width, dockWarnR.height);
        const dismissR: Rect = {
          x: dockWarnR.x + dockWarnR.width * 0.5 + localDismiss.x,
          y: dockWarnR.y + dockWarnR.height * 0.5 + localDismiss.y,
          width: localDismiss.width,
          height: localDismiss.height,
        };
        if (isVisibleAt(dismissR) && probes.some((pt) => pointInRect(pt.x, pt.y, dismissR, 14))) {
          winCandidates.push(
            makeCandidate(
              {
                kind: 'warningDismiss',
                rect: dismissR,
                appId: 'browser',
                warningDismissSource: 'dock',
              },
              1
            )
          );
        }
      }
    }

    // Decoupled warning banners or broken fragments located inside this open window
    for (const banner of world.warningEntities ?? []) {
      if (banner.status === 'thrown' && banner.carriedPart === 'banner' && banner.insideWindowId === app.id) {
        const dismissR = getWarningBannerDismissWorldRect(banner);
        if (isVisibleAt(dismissR) && probes.some((pt) => pointInRect(pt.x, pt.y, dismissR, 14))) {
          winCandidates.push(
            makeCandidate(
              {
                kind: 'warningDismiss',
                rect: dismissR,
                appId: app.id,
                warningDismissSource: 'world',
                warningDismissEntityId: banner.id,
              },
              1
            )
          );
        }
      } else if (banner.status === 'broken') {
        for (let pIdx = 0; pIdx < banner.pieces.length; pIdx++) {
          const piece = banner.pieces[pIdx];
          if (!piece.hasDismissLabel || piece.insideWindowId !== app.id) continue;
          const dismissR = getWarningPieceDismissWorldRect(piece);
          if (dismissR && isVisibleAt(dismissR) && probes.some((pt) => pointInRect(pt.x, pt.y, dismissR, 16))) {
            winCandidates.push(
              makeCandidate(
                {
                  kind: 'warningDismiss',
                  rect: dismissR,
                  appId: app.id,
                  warningDismissSource: 'piece',
                  warningDismissEntityId: banner.id,
                  warningDismissPieceIndex: pIdx,
                },
                1
              )
            );
          }
        }
      }
    }

    if (app.id === 'settings') {
      const tmBtn = world.settingsWindow.taskManagerButtonRect;
      const wifiBtn = world.settingsWindow.wifiToggleRect;
      if (isVisibleAt(tmBtn) && probes.some((pt) => pointInRect(pt.x, pt.y, tmBtn, 16))) {
        winCandidates.push(
          makeCandidate({ kind: 'settingsTaskManager', rect: tmBtn, appId: 'settings' }, 1)
        );
      }
      if (isVisibleAt(wifiBtn) && probes.some((pt) => pointInRect(pt.x, pt.y, wifiBtn, 16))) {
        winCandidates.push(
          makeCandidate({ kind: 'settingsWifi', rect: wifiBtn, appId: 'settings' }, 1)
        );
      }
    }

    if (winCandidates.length > 0) {
      winCandidates.sort(compareInteractCandidates);
      const best = winCandidates[0];
      return {
        kind: best.kind,
        rect: best.rect,
        appId: best.appId,
        browserTabId: best.browserTabId,
        browserPageKind: best.browserPageKind,
        browserActionId: best.browserActionId,
        browserShortcutIndex: best.browserShortcutIndex,
        warningDismissSource: best.warningDismissSource,
        warningDismissEntityId: best.warningDismissEntityId,
        warningDismissPieceIndex: best.warningDismissPieceIndex,
      };
    }
  }

  // 2. Open Start Menu items or open Notification Panel controls
  if (world.notificationPanel.isOpen && world.notificationPanel.animProgress > 0.6) {
    const wifiR = world.notificationPanel.wifiToggleRect;
    if (wifiR.width > 12 && probes.some((pt) => pointInRect(pt.x, pt.y, wifiR, 18))) {
      return { kind: 'notificationWifi', rect: wifiR };
    }
  }

  if (world.startMenu.isOpen && world.startMenu.animProgress > 0.6) {
    const startItems: Candidate[] = [];
    for (const item of world.startMenu.itemRects) {
      if (probes.some((pt) => pointInRect(pt.x, pt.y, item.rect, 18))) {
        startItems.push(makeCandidate({ kind: 'startItem', rect: item.rect, appId: item.id }, 0));
      }
    }
    if (startItems.length > 0) {
      startItems.sort(compareInteractCandidates);
      const best = startItems[0];
      return { kind: best.kind, rect: best.rect, appId: best.appId };
    }
  }

  // 3. Desktop-level Warning Boxes / Broken Fragments (unoccluded) + Taskbar Start Button, App Icons & Tray Date/Time
  const desktopCandidates: Candidate[] = [];
  const isDesktopPointOccluded = (rx: number, ry: number): boolean =>
    appsTopToBottom.some(
      (a) => a.status === 'open' && a.animProgress > 0.45 && pointInRect(rx, ry, a.currentRect)
    );

  for (const banner of world.warningEntities ?? []) {
    if (banner.status === 'thrown' && banner.carriedPart === 'banner' && !banner.insideWindowId) {
      const dismissR = getWarningBannerDismissWorldRect(banner);
      const dcx = dismissR.x + dismissR.width * 0.5;
      const dcy = dismissR.y + dismissR.height * 0.5;
      if (!isDesktopPointOccluded(dcx, dcy) && probes.some((pt) => pointInRect(pt.x, pt.y, dismissR, 14))) {
        desktopCandidates.push(
          makeCandidate(
            {
              kind: 'warningDismiss',
              rect: dismissR,
              warningDismissSource: 'world',
              warningDismissEntityId: banner.id,
            },
            0
          )
        );
      }
    } else if (banner.status === 'broken') {
      for (let pIdx = 0; pIdx < banner.pieces.length; pIdx++) {
        const piece = banner.pieces[pIdx];
        if (!piece.hasDismissLabel || piece.insideWindowId) continue;
        const dismissR = getWarningPieceDismissWorldRect(piece);
        if (!dismissR) continue;
        const dcx = dismissR.x + dismissR.width * 0.5;
        const dcy = dismissR.y + dismissR.height * 0.5;
        if (!isDesktopPointOccluded(dcx, dcy) && probes.some((pt) => pointInRect(pt.x, pt.y, dismissR, 16))) {
          desktopCandidates.push(
            makeCandidate(
              {
                kind: 'warningDismiss',
                rect: dismissR,
                warningDismissSource: 'piece',
                warningDismissEntityId: banner.id,
                warningDismissPieceIndex: pIdx,
              },
              0
            )
          );
        }
      }
    }
  }

  if (probes.some((pt) => pointInRect(pt.x, pt.y, world.startMenu.buttonRect, 22))) {
    desktopCandidates.push(makeCandidate({ kind: 'startButton', rect: world.startMenu.buttonRect }, 0));
  }
  for (const app of world.apps) {
    if (app.taskbarRect.width <= 0 || app.taskbarRect.height <= 0) continue;
    if (probes.some((pt) => pointInRect(pt.x, pt.y, app.taskbarRect, 22))) {
      desktopCandidates.push(makeCandidate({ kind: 'taskbarApp', rect: app.taskbarRect, appId: app.id }, 0));
    }
  }
  const dateRect = world.systemMetrics.dateIconRect;
  if (dateRect.width > 8 && probes.some((pt) => pointInRect(pt.x, pt.y, dateRect, 18))) {
    desktopCandidates.push(makeCandidate({ kind: 'trayDateTime', rect: dateRect }, 0));
  }
  if (desktopCandidates.length > 0) {
    desktopCandidates.sort(compareInteractCandidates);
    const best = desktopCandidates[0];
    return {
      kind: best.kind,
      rect: best.rect,
      appId: best.appId,
      warningDismissSource: best.warningDismissSource,
      warningDismissEntityId: best.warningDismissEntityId,
      warningDismissPieceIndex: best.warningDismissPieceIndex,
    };
  }

  return null;
}

export interface StickmanWorldFeedback {
  openedAppId: AppId | null;
  minimizedAppId: AppId | null;
  maximizedAppId: AppId | null;
  restoredAppId: AppId | null;
  closedAppId: AppId | null;
  toggledStartMenu: boolean;
  browserInteracted?: boolean;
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
    browserInteracted: false,
  };

  if (!isActionTrigger && !isBodyImpactTrigger) {
    return feedback;
  }

  // When triggered via Interact/Activate, strictly activate the exact visually highlighted element
  if (isActionTrigger) {
    const target = findBestInteractTarget(world, stickman);
    if (!target) {
      return feedback;
    }
    return executeInteractTarget(world, target, stickman);
  }

  // Body-impact trigger on window titlebar buttons
  const probes = getStickmanProbePoints(stickman);
  const appsTopToBottom = getAppsInZOrder(world, true);
  for (const app of appsTopToBottom) {
    if (app.status !== 'open') continue;
    const pad = 10;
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

  return feedback;
}

export function findBestInteractTarget(
  world: DesktopWorld,
  stickman: Stickman
): InteractReachState | null {
  const highlighted = getHighlightedInteractTarget(world, stickman);
  if (!highlighted) {
    return null;
  }

  const px = stickman.points.pelvis.x;
  const py = stickman.points.pelvis.y;
  const chosenRect = highlighted.rect;
  const targetKind = highlighted.kind;
  const clampInsideX =
    targetKind === 'startItem' ||
    targetKind === 'taskbarApp' ||
    targetKind === 'browserTab' ||
    targetKind === 'browserSearch' ||
    targetKind === 'browserQuickLink' ||
    targetKind === 'notificationWifi' ||
    targetKind === 'settingsTaskManager' ||
    targetKind === 'settingsWifi';

  const btnCenterX = chosenRect.x + chosenRect.width * 0.5;
  const targetX = clampInsideX
    ? clamp(px, chosenRect.x + 10, chosenRect.x + Math.max(10, chosenRect.width - 10))
    : btnCenterX;
  const isTaskbarTarget =
    targetKind === 'startButton' || targetKind === 'taskbarApp' || targetKind === 'trayDateTime';
  const targetY = isTaskbarTarget
    ? chosenRect.y + chosenRect.height * 0.35
    : chosenRect.y + chosenRect.height * 0.5;

  const isWindowTopButton =
    targetKind === 'close' || targetKind === 'minimize' || targetKind === 'maximize';
  const standingNearFloor = py >= world.height - world.taskbarHeight - 56;
  const hangActive = Boolean(stickman.hangState?.active);
  const isHangingOrClinging = hangActive || stickman.wallClingSide !== 0;
  const neckX = stickman.points.neck.x;
  const neckY = stickman.points.neck.y;
  const armDist = Math.hypot(targetX - neckX, targetY - neckY);
  const footDist = Math.min(
    Math.hypot(targetX - stickman.points.lFoot.x, targetY - stickman.points.lFoot.y),
    Math.hypot(targetX - stickman.points.rFoot.x, targetY - stickman.points.rFoot.y)
  );
  const minBelowHangY = stickman.hangState?.active
    ? Math.max(py + 10, stickman.hangState.hangY + 38)
    : py + 10;
  const preferFootWhileHanging =
    isHangingOrClinging &&
    targetY > minBelowHangY &&
    (footDist + 2 < armDist || (armDist > 34 && footDist <= 48));
  const limb: 'hand' | 'foot' =
    targetKind === 'warningDismiss'
      ? 'hand'
      : isHangingOrClinging
        ? preferFootWhileHanging
          ? 'foot'
          : 'hand'
        : targetKind === 'browserScrollDown'
          ? 'foot'
          : !isWindowTopButton && isTaskbarTarget && standingNearFloor && targetY >= py + 18
            ? 'foot'
            : 'hand';
  const side: 'left' | 'right' =
    stickman.wallClingSide !== 0
      ? stickman.wallClingSide === 1
        ? 'left'
        : 'right'
      : targetX >= px
        ? 'right'
        : 'left';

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
    appId: highlighted.appId,
    browserTabId: highlighted.browserTabId,
    browserPageKind: highlighted.browserPageKind,
    browserActionId: highlighted.browserActionId,
    browserShortcutIndex: highlighted.browserShortcutIndex,
    warningDismissSource: highlighted.warningDismissSource,
    warningDismissEntityId: highlighted.warningDismissEntityId,
    warningDismissPieceIndex: highlighted.warningDismissPieceIndex,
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
  reach: InteractReachState,
  actor?: Stickman
): StickmanWorldFeedback {
  const feedback: StickmanWorldFeedback = {
    openedAppId: null,
    minimizedAppId: null,
    maximizedAppId: null,
    restoredAppId: null,
    closedAppId: null,
    toggledStartMenu: false,
    browserInteracted: false,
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
      world.notificationPanel.isOpen = false;
    }
    feedback.toggledStartMenu = true;
  } else if (reach.targetKind === 'trayDateTime') {
    toggleNotificationPanel(world);
    feedback.toggledStartMenu = true;
  } else if (reach.targetKind === 'notificationWifi' || reach.targetKind === 'settingsWifi') {
    toggleSystemWifi(world);
    feedback.browserInteracted = true;
  } else if (reach.targetKind === 'settingsTaskManager') {
    if (openAppFromStickman(world, 'taskManager')) {
      feedback.openedAppId = 'taskManager';
    }
  } else if (reach.targetKind === 'browserTab' && reach.browserTabId !== undefined) {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = selectBrowserTab(world, reach.browserTabId);
  } else if (reach.targetKind === 'browserTabClose' && reach.browserTabId !== undefined) {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = closeBrowserTab(world, reach.browserTabId);
  } else if (reach.targetKind === 'browserNewTab') {
    bringWindowToFront(world, 'browser');
    addBrowserTab(world, 'newtab');
    feedback.browserInteracted = true;
  } else if (reach.targetKind === 'browserBack') {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = browserGoBack(world);
  } else if (reach.targetKind === 'browserForward') {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = browserGoForward(world);
  } else if (reach.targetKind === 'browserRefresh') {
    bringWindowToFront(world, 'browser');
    browserRefresh(world);
    feedback.browserInteracted = true;
  } else if (reach.targetKind === 'browserHome') {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = navigateBrowserPage(world, 'newtab');
  } else if (reach.targetKind === 'browserSearchClear') {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = ejectBrowserSearchLetters(world);
  } else if (reach.targetKind === 'browserSearchSubmit') {
    bringWindowToFront(world, 'browser');
    submitBrowserSearch(world);
    feedback.browserInteracted = true;
  } else if (reach.targetKind === 'browserSearch') {
    bringWindowToFront(world, 'browser');
    if (actor && actor.hasLetter && tryPlaceCarriedLetterInSearchBar(world, actor)) {
      feedback.browserInteracted = true;
    } else {
      world.browser.searchFocused = true;
      feedback.browserInteracted = true;
    }
  } else if (reach.targetKind === 'browserQuickLink') {
    bringWindowToFront(world, 'browser');
    if (getActiveBrowserTab(world)?.isOffline) {
      setSystemWifiConnected(world, true);
      browserRefresh(world);
      feedback.browserInteracted = true;
    } else if (reach.browserPageKind && reach.browserPageKind !== 'newtab') {
      if (reach.browserShortcutIndex !== undefined) {
        world.browser.selectedShortcutIndex = reach.browserShortcutIndex;
      }
      feedback.browserInteracted = navigateBrowserPage(world, reach.browserPageKind);
    } else if (reach.browserShortcutIndex !== undefined) {
      world.browser.selectedShortcutIndex = reach.browserShortcutIndex;
      world.browser.searchFeedback = `New shortcut #${reach.browserShortcutIndex + 1} selected`;
      browserRefresh(world);
      feedback.browserInteracted = true;
    } else if (reach.browserPageKind) {
      feedback.browserInteracted = navigateBrowserPage(world, reach.browserPageKind);
    }
  } else if (reach.targetKind === 'browserAd') {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = triggerBrowserAdDownload(world);
  } else if (reach.targetKind === 'browserScrollUp') {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = beginBrowserScrollbarButtonHold(world, 'up', 'stickman');
  } else if (reach.targetKind === 'browserScrollDown') {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = beginBrowserScrollbarButtonHold(world, 'down', 'stickman');
  } else if (reach.targetKind === 'browserPageAction' && reach.browserActionId) {
    bringWindowToFront(world, 'browser');
    feedback.browserInteracted = activateBrowserPageAction(world, reach.browserActionId);
  } else if (reach.targetKind === 'warningDismiss') {
    if (reach.warningDismissSource === 'dock') {
      const warnR = world.browser.warningBoxRect;
      if (warnR.width > 12 && warnR.height > 10) {
        spawnWarningBannerSquareDissolve(
          world,
          warnR.x + warnR.width * 0.5,
          warnR.y + warnR.height * 0.5,
          warnR.width,
          warnR.height,
          0,
          world.browser.warningBanner.triangleDetached
        );
      }
      world.browser.warningBanner.status = 'detached';
      world.browser.warningBanner.grabHoldTime = 0;
      world.browser.warningBanner.grabHoldSource = null;
      world.browser.warningBanner.grabHoldPart = null;
      feedback.browserInteracted = true;
    } else if (reach.warningDismissSource === 'world' && reach.warningDismissEntityId != null) {
      const idx = (world.warningEntities ?? []).findIndex(
        (w) => w.id === reach.warningDismissEntityId && w.status !== 'broken' && w.status !== 'carried'
      );
      if (idx >= 0) {
        const banner = world.warningEntities[idx];
        spawnWarningBannerSquareDissolve(
          world,
          banner.x,
          banner.y,
          banner.width,
          banner.height,
          banner.angle,
          banner.triangleDetached
        );
        world.warningEntities.splice(idx, 1);
      }
    } else if (reach.warningDismissSource === 'piece' && reach.warningDismissEntityId != null) {
      const bannerIdx = (world.warningEntities ?? []).findIndex(
        (w) => w.id === reach.warningDismissEntityId && w.status === 'broken'
      );
      if (bannerIdx >= 0) {
        const banner = world.warningEntities[bannerIdx];
        spawnWarningPiecesSquareDissolve(world, banner);
        // Remove all shattered fragments belonging to this warning instance, leaving other instances untouched
        world.warningEntities.splice(bannerIdx, 1);
      }
    }
  }

  return feedback;
}

export function dismissWorldWarningAtPoint(world: DesktopWorld, wx: number, wy: number): boolean {
  const entities = world.warningEntities ?? [];
  for (let i = entities.length - 1; i >= 0; i--) {
    const banner = entities[i];
    if (banner.status === 'thrown' && banner.carriedPart === 'banner') {
      const dismissR = getWarningBannerDismissWorldRect(banner);
      if (pointInRect(wx, wy, dismissR, 4)) {
        spawnWarningBannerSquareDissolve(
          world,
          banner.x,
          banner.y,
          banner.width,
          banner.height,
          banner.angle,
          banner.triangleDetached
        );
        entities.splice(i, 1);
        return true;
      }
    } else if (banner.status === 'broken') {
      for (const piece of banner.pieces) {
        if (!piece.hasDismissLabel) continue;
        const dismissR = getWarningPieceDismissWorldRect(piece);
        if (dismissR && pointInRect(wx, wy, dismissR, 5)) {
          spawnWarningPiecesSquareDissolve(world, banner);
          entities.splice(i, 1);
          return true;
        }
      }
    }
  }
  return false;
}
