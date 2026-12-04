import {
  BrowserTab,
  CpuBreakdownItem,
  CpuBreakdownSnapshot,
  CursorEnemyState,
  DesktopWorld,
  DrawnCreatureState,
  TaskbarApp,
} from './types';

export const BASE_SYSTEM_CPU = 10;
export const WIFI_OFF_CPU_DELTA = -5;
export const SMALL_WINDOW_CPU = 3;
export const LARGE_WINDOW_CPU = 6;
export const DRAWING_ACTIVE_CPU = 3;
export const LOOSE_ITEM_CPU = 1;
export const BROWSER_TAB_IDLE_CPU = 3;
export const BROWSER_TAB_ACTIVE_CPU = 6;

// Reserved future escalation hooks (inactive by default until later updates)
export const STORE_ANTIVIRUS_CPU_DELTA = 10;
export const RECYCLE_BIN_DELETE_CPU_DELTA = -10;
export const CPU_HIGH_LOAD_THRESHOLD = 29;
export const CPU_DELTA_INDICATOR_DURATION = 2.1;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function isCpuOverHighLoadThreshold(cpuPercent: number): boolean {
  return cpuPercent > CPU_HIGH_LOAD_THRESHOLD;
}

export function isLargeOpenWindow(app: TaskbarApp): boolean {
  if (app.isMaximized || app.maximizeProgress >= 0.5) {
    return true;
  }
  if (app.id === 'paint' && (app.customExpandLevel ?? 0) >= 0.8) {
    return true;
  }
  if (app.id === 'browser') {
    return true;
  }
  return false;
}

export function isBrowserTabActive(world: DesktopWorld, tab: BrowserTab): boolean {
  if (tab.pageKind === 'content' || tab.pageKind === 'search') {
    return true;
  }
  if (tab.id === world.browser.activeTabId) {
    if (
      world.browser.adDownloadActive ||
      world.browser.refreshTimer > 0 ||
      world.browser.searchQuery.trim().length > 0
    ) {
      return true;
    }
  }
  return false;
}

export interface CpuCalculationOptions {
  cursor?: CursorEnemyState | null;
  creatures?: DrawnCreatureState[];
  activeCreatureCount?: number;
  isCursorBusy?: boolean;
}

export function isPaintCursorDrawingActive(
  world: DesktopWorld,
  options?: CpuCalculationOptions
): boolean {
  const paintApp = world.apps.find((a) => a.id === 'paint');
  const paintOpen = Boolean(
    paintApp && (paintApp.status === 'open' || paintApp.status === 'opening')
  );
  if (!paintOpen) return false;

  if ((world.paintTrapBoxes ?? []).some((b) => b.active && b.isDrawing)) {
    return true;
  }
  if (options?.cursor) {
    const mode = options.cursor.mode;
    if (
      mode === 'drawing' ||
      mode === 'trapDrawBox' ||
      mode === 'trapUpgradeThickness'
    ) {
      return true;
    }
  }
  if (options?.creatures?.some((c) => c.status === 'drawing')) {
    return true;
  }
  return Boolean(world.systemMetrics.activeCursorDrawing);
}

function getLooseDesktopItemsBreakdown(
  world: DesktopWorld,
  cursor?: CursorEnemyState | null
): CpuBreakdownItem[] {
  const items: CpuBreakdownItem[] = [];

  for (const letter of world.notepad?.letters ?? []) {
    if (letter.status === 'carried' || letter.status === 'thrown') {
      items.push({
        id: `loose-letter-${letter.id}`,
        label: `حرف مفلت "${letter.char}"`,
        sublabel: 'Notepad Letter',
        category: 'looseItem',
        cpuPercent: LOOSE_ITEM_CPU,
      });
    }
  }

  for (const tool of world.paintTools ?? []) {
    if (tool.status === 'carried' || tool.status === 'thrown') {
      items.push({
        id: `loose-tool-${tool.id}`,
        label: `أداة رسم (${tool.id})`,
        sublabel: 'Paint Tool',
        category: 'looseItem',
        cpuPercent: LOOSE_ITEM_CPU,
      });
    }
  }

  const brushStatus = world.browser?.secretBrush?.status;
  if (
    brushStatus === 'carried' ||
    brushStatus === 'thrown' ||
    brushStatus === 'returning' ||
    brushStatus === 'dissolving'
  ) {
    items.push({
      id: 'loose-secret-brush',
      label: 'الفرشاة السرية',
      sublabel: 'Secret Brush',
      category: 'looseItem',
      cpuPercent: LOOSE_ITEM_CPU,
    });
  }

  const warnDockedStatus = world.browser?.warningBanner?.status;
  if (warnDockedStatus === 'carried' || warnDockedStatus === 'thrown') {
    items.push({
      id: 'loose-warning-docked',
      label: 'تحذير المتصفح',
      sublabel: 'Warning Banner',
      category: 'looseItem',
      cpuPercent: LOOSE_ITEM_CPU,
    });
  }

  for (const warn of world.warningEntities ?? []) {
    if (warn.status === 'carried' || warn.status === 'thrown' || warn.status === 'broken') {
      items.push({
        id: `loose-warning-${warn.id}`,
        label: `قطعة تحذير #${warn.id}`,
        sublabel: 'Loose Warning',
        category: 'looseItem',
        cpuPercent: LOOSE_ITEM_CPU,
      });
    }
  }

  const swordCount =
    cursor !== undefined && cursor !== null
      ? cursor.droppedSwords.length
      : (world.systemMetrics.looseSwordCount ?? 0);
  for (let i = 0; i < swordCount; i++) {
    items.push({
      id: `loose-sword-${i}`,
      label: `سيف ساقط #${i + 1}`,
      sublabel: 'Dropped Sword',
      category: 'looseItem',
      cpuPercent: LOOSE_ITEM_CPU,
    });
  }

  if (world.downloadedFile?.active) {
    items.push({
      id: 'loose-downloaded-file',
      label: world.downloadedFile.label || 'patch_pack.exe',
      sublabel: 'Desktop File',
      category: 'looseItem',
      cpuPercent: LOOSE_ITEM_CPU,
    });
  }

  return items;
}

export function calculateCpuBreakdown(
  world: DesktopWorld,
  options?: CpuCalculationOptions
): CpuBreakdownSnapshot {
  const items: CpuBreakdownItem[] = [];

  items.push({
    id: 'system-base',
    label: 'نظام التشغيل الأساسي',
    sublabel: 'StickOS Core',
    category: 'base',
    cpuPercent: BASE_SYSTEM_CPU,
  });

  const openApps = world.apps.filter(
    (app) => app.status === 'open' || app.status === 'opening'
  );

  for (const app of openApps) {
    const isLarge = isLargeOpenWindow(app);
    items.push({
      id: `window-${app.id}`,
      label: app.shortLabel,
      sublabel: isLarge ? 'نافذة كبيرة · Large' : 'نافذة صغيرة · Small',
      category: isLarge ? 'windowLarge' : 'windowSmall',
      cpuPercent: isLarge ? LARGE_WINDOW_CPU : SMALL_WINDOW_CPU,
    });
  }

  if (isPaintCursorDrawingActive(world, options)) {
    items.push({
      id: 'paint-drawing-active',
      label: 'رسم نشط في الرسام',
      sublabel: 'Cursor Drawing',
      category: 'drawingActive',
      cpuPercent: DRAWING_ACTIVE_CPU,
    });
  }

  const browserApp = world.apps.find((a) => a.id === 'browser');
  if (browserApp && (browserApp.status === 'open' || browserApp.status === 'opening')) {
    for (let idx = 0; idx < world.browser.tabs.length; idx++) {
      const tab = world.browser.tabs[idx];
      const active = isBrowserTabActive(world, tab);
      items.push({
        id: `browser-tab-${tab.id}`,
        label: `تبويب ${idx + 1}: ${tab.title}`,
        sublabel: active ? 'نشط · Active Tab' : 'خامل · Idle Tab',
        category: active ? 'browserTabActive' : 'browserTabIdle',
        cpuPercent: active ? BROWSER_TAB_ACTIVE_CPU : BROWSER_TAB_IDLE_CPU,
      });
    }
  }

  const looseItems = getLooseDesktopItemsBreakdown(world, options?.cursor);
  items.push(...looseItems);

  if (!world.systemMetrics.wifiConnected) {
    items.push({
      id: 'wifi-off-savings',
      label: 'إيقاف Wi-Fi',
      sublabel: 'Network Off Savings',
      category: 'wifiOff',
      cpuPercent: WIFI_OFF_CPU_DELTA,
    });
  }

  // Reserved hooks (remain inactive unless explicitly toggled on)
  if (world.systemMetrics.antivirusStoreLoadActive) {
    items.push({
      id: 'hook-antivirus-store',
      label: 'تثبيت مكافح الفيروسات',
      sublabel: 'Reserved Hook',
      category: 'reservedHook',
      cpuPercent: STORE_ANTIVIRUS_CPU_DELTA,
    });
  }
  if ((world.systemMetrics.recycleBinDeleteLoadDelta ?? 0) !== 0) {
    items.push({
      id: 'hook-recycle-delete',
      label: 'تنظيف سلة المحذوفات',
      sublabel: 'Reserved Hook',
      category: 'reservedHook',
      cpuPercent: world.systemMetrics.recycleBinDeleteLoadDelta ?? 0,
    });
  }

  // Legacy synthetic test support: when callers mutate world.openCount directly without opening world.apps
  const syntheticOpenExtra = Math.max(0, world.openCount - openApps.length);
  if (syntheticOpenExtra > 0) {
    const legacyLoad =
      syntheticOpenExtra * 8 +
      (options?.activeCreatureCount ?? 0) * 10 +
      (options?.isCursorBusy ? 5 : 0);
    items.push({
      id: 'synthetic-workload',
      label: 'أعباء النظام',
      sublabel: 'Active Processes',
      category: 'reservedHook',
      cpuPercent: legacyLoad,
    });
  }

  let rawTotalCpu = 0;
  for (const item of items) {
    rawTotalCpu += item.cpuPercent;
  }

  const totalCpu = clamp(Math.round(rawTotalCpu), 0, 100);
  return {
    baseCpu: BASE_SYSTEM_CPU,
    totalCpu,
    rawTotalCpu,
    overThreshold: isCpuOverHighLoadThreshold(totalCpu),
    items,
  };
}

export function syncSystemMetricsCpu(
  world: DesktopWorld,
  options?: CpuCalculationOptions
): { previousCpu: number; nextCpu: number; delta: number; breakdown: CpuBreakdownSnapshot } {
  if (options?.cursor !== undefined) {
    world.systemMetrics.looseSwordCount = options.cursor
      ? options.cursor.droppedSwords.length
      : 0;
    const mode = options.cursor?.mode;
    world.systemMetrics.activeCursorDrawing = Boolean(
      mode === 'drawing' ||
        mode === 'trapDrawBox' ||
        mode === 'trapUpgradeThickness' ||
        options.creatures?.some((c) => c.status === 'drawing')
    );
  } else if (options?.creatures !== undefined) {
    world.systemMetrics.activeCursorDrawing = options.creatures.some(
      (c) => c.status === 'drawing'
    );
  }

  const breakdown = calculateCpuBreakdown(world, options);
  const previousCpu = Math.round(
    world.systemMetrics.lastRecordedCpu ?? world.systemMetrics.cpuUsage
  );
  const nextCpu = breakdown.totalCpu;
  const delta = nextCpu - previousCpu;

  world.systemMetrics.cpuBreakdown = breakdown;
  world.systemMetrics.targetCpu = nextCpu;
  world.systemMetrics.cpuUsage = nextCpu;
  world.systemMetrics.lastRecordedCpu = nextCpu;

  if (delta !== 0) {
    world.systemMetrics.cpuDeltaIndicator = {
      delta,
      totalAfter: nextCpu,
      timer: CPU_DELTA_INDICATOR_DURATION,
      duration: CPU_DELTA_INDICATOR_DURATION,
    };
  }

  return { previousCpu, nextCpu, delta, breakdown };
}

export function stepCpuDeltaIndicator(world: DesktopWorld, dt: number): void {
  const ind = world.systemMetrics.cpuDeltaIndicator;
  if (!ind) return;
  ind.timer = Math.max(0, ind.timer - Math.max(0, dt));
  if (ind.timer <= 0) {
    world.systemMetrics.cpuDeltaIndicator = null;
  }
}
