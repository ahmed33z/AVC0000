import { getBrowserLoadProgress } from './browserContent';
import {
  getAppsInZOrder,
  isPointOccludedByFrontWindow,
  TASKBAR_HEIGHT,
} from './desktopState';
import { AppId, DesktopWorld, Rect, WindowSurfaceKind } from './types';

export type { WindowSurfaceKind };

export function isInPagePlatformKind(kind?: WindowSurfaceKind | null): boolean {
  return (
    kind === 'shortcutTop' ||
    kind === 'shortcutBottom' ||
    kind === 'productBoxTop' ||
    kind === 'productBoxBottom' ||
    kind === 'warningTop' ||
    kind === 'warningBottom' ||
    kind === 'adTop' ||
    kind === 'adBottom' ||
    kind === 'textLine'
  );
}

export interface WindowSurface {
  appId: AppId;
  kind: WindowSurfaceKind;
  surfaceKey?: string;
  surfaceY: number;
  hangY: number;
  rect: Rect;
  minX: number;
  maxX: number;
}

export const INNER_FLOOR_INSET = 3;
export const TOP_HANG_OFFSET = 6;
export const MIN_INNER_FLOOR_CLEARANCE = 72;

export function isInnerFloorUsable(innerY: number, floorY: number): boolean {
  return floorY - innerY >= MIN_INNER_FLOOR_CLEARANCE;
}

export function getOpenWindowSurfaces(world: DesktopWorld): WindowSurface[] {
  const surfaces: WindowSurface[] = [];
  const floorY = world.height - TASKBAR_HEIGHT;
  for (const app of getAppsInZOrder(world, true)) {
    if (
      (app.status === 'open' || app.status === 'opening') &&
      app.animProgress > 0.35 &&
      app.currentRect.width > 40 &&
      app.currentRect.height > 60
    ) {
      const r = app.currentRect;
      const minX = r.x + 10;
      const maxX = Math.max(minX + 4, r.x + r.width - 10);
      surfaces.push({
        appId: app.id,
        kind: 'top',
        surfaceY: r.y,
        hangY: r.y + TOP_HANG_OFFSET,
        rect: r,
        minX,
        maxX,
      });
      const innerY = r.y + r.height - INNER_FLOOR_INSET;
      if (isInnerFloorUsable(innerY, floorY)) {
        surfaces.push({
          appId: app.id,
          kind: 'inner',
          surfaceY: innerY,
          hangY: innerY,
          rect: r,
          minX,
          maxX,
        });
      }
    }
  }
  return surfaces;
}

export function findWindowSurface(
  world: DesktopWorld,
  appId: AppId,
  kind: WindowSurfaceKind
): WindowSurface | null {
  const app = world.apps.find((a) => a.id === appId);
  if (
    !app ||
    (app.status !== 'open' && app.status !== 'opening') ||
    app.animProgress <= 0.35 ||
    app.currentRect.width <= 40 ||
    app.currentRect.height <= 60
  ) {
    return null;
  }
  const r = app.currentRect;
  const minX = r.x + 10;
  const maxX = Math.max(minX + 4, r.x + r.width - 10);
  if (kind === 'top') {
    return {
      appId: app.id,
      kind: 'top',
      surfaceY: r.y,
      hangY: r.y + TOP_HANG_OFFSET,
      rect: r,
      minX,
      maxX,
    };
  }
  const innerY = r.y + r.height - INNER_FLOOR_INSET;
  const floorY = world.height - TASKBAR_HEIGHT;
  if (!isInnerFloorUsable(innerY, floorY)) {
    return null;
  }
  return {
    appId: app.id,
    kind: 'inner',
    surfaceY: innerY,
    hangY: innerY,
    rect: r,
    minX,
    maxX,
  };
}

export function getBrowserShortcutSurfaces(world: DesktopWorld): WindowSurface[] {
  const surfaces: WindowSurface[] = [];
  let worldWarnIdx = 0;
  for (const wb of world.warningEntities ?? []) {
    if (
      wb.status === 'thrown' &&
      wb.carriedPart === 'banner' &&
      wb.grounded &&
      Math.abs(wb.angle) < 0.35 &&
      wb.width > 20
    ) {
      const wrWorld: Rect = {
        x: wb.x - wb.width * 0.5,
        y: wb.y - wb.height * 0.5,
        width: wb.width,
        height: wb.height,
      };
      surfaces.push({
        appId: wb.insideWindowId ?? 'browser',
        kind: 'warningTop',
        surfaceKey: worldWarnIdx === 0 ? 'warning:world:top' : `warning:world:${wb.id}:top`,
        surfaceY: wrWorld.y,
        hangY: wrWorld.y,
        rect: wrWorld,
        minX: wrWorld.x + 2,
        maxX: Math.max(wrWorld.x + 6, wrWorld.x + wrWorld.width - 2),
      });
      worldWarnIdx += 1;
    }
  }

  const browser = world.apps.find((a) => a.id === 'browser');
  if (
    !browser ||
    (browser.status !== 'open' && browser.status !== 'opening') ||
    browser.animProgress <= 0.55 ||
    browser.currentRect.width <= 40 ||
    browser.currentRect.height <= 60
  ) {
    return surfaces;
  }
  if (!world.systemMetrics.wifiConnected) return surfaces;
  const activeTab =
    world.browser.tabs.find((t) => t.id === world.browser.activeTabId) ?? world.browser.tabs[0];
  if (!activeTab) return surfaces;

  const loadProgress = getBrowserLoadProgress(world.browser);
  const br = browser.currentRect;
  const floorY = world.height - TASKBAR_HEIGHT;
  const minVisibleY = br.y + 40;
  const maxVisibleY = Math.min(floorY - 4, br.y + br.height - 4);

  if (activeTab.pageKind === 'newtab') {
    if (loadProgress < 0.42) return surfaces;
    world.browser.quickLinkRects.forEach((ql, idx) => {
      const r = ql.rect;
      if (r.width < 20 || r.height < 12) return;
      if (r.y < minVisibleY || r.y + r.height > maxVisibleY) return;
      const minX = r.x + 2;
      const maxX = Math.max(minX + 4, r.x + r.width - 2);
      surfaces.push({
        appId: 'browser',
        kind: 'shortcutTop',
        surfaceKey: `shortcut:${idx}:top`,
        surfaceY: r.y,
        hangY: r.y,
        rect: r,
        minX,
        maxX,
      });
      const bottomY = r.y + r.height;
      surfaces.push({
        appId: 'browser',
        kind: 'shortcutBottom',
        surfaceKey: `shortcut:${idx}:bottom`,
        surfaceY: bottomY,
        hangY: bottomY,
        rect: r,
        minX,
        maxX,
      });
    });
    return surfaces;
  }

  if (activeTab.pageKind === 'content') {
    const cardR = world.browser.contentCardRect;
    const cardMinY = cardR.width > 10 ? Math.max(minVisibleY + 2, cardR.y + 2) : minVisibleY + 4;
    const cardMaxY =
      cardR.width > 10
        ? Math.min(maxVisibleY, cardR.y + cardR.height - 2)
        : maxVisibleY;

    const wr = world.browser.warningBoxRect;
    const hasFixedWarn = wr.width >= 30 && wr.height >= 16;

    // 1. Invisible walkable underlines positioned directly beneath page text characters across all boxes
    world.browser.contentTextLines.forEach((entry, idx) => {
      if (loadProgress < entry.revealThreshold) return;
      if (entry.width < 10) return;
      if (entry.lineY < cardMinY || entry.lineY > cardMaxY) return;
      const minX = entry.x;
      const maxX = Math.max(minX + 8, entry.x + entry.width);
      surfaces.push({
        appId: 'browser',
        kind: 'textLine',
        surfaceKey: `textLine:${idx}`,
        surfaceY: entry.lineY,
        hangY: entry.lineY,
        rect: {
          x: entry.x,
          y: entry.lineY - 2,
          width: Math.max(8, entry.width),
          height: 4,
        },
        minX,
        maxX,
      });
    });

    // 1b. Product boxes (brushes, antivirus, < soon >): standable on top AND inner bottom surface
    for (const box of world.browser.productBoxes) {
      if (loadProgress < box.revealThreshold) continue;
      const brBox = box.rect;
      if (brBox.width < 30 || brBox.height < 16) continue;
      const minX = brBox.x + 2;
      const maxX = Math.max(minX + 4, brBox.x + brBox.width - 2);
      if (brBox.y >= cardMinY - 2 && brBox.y <= cardMaxY) {
        surfaces.push({
          appId: 'browser',
          kind: 'productBoxTop',
          surfaceKey: `box:${box.id}:top`,
          surfaceY: brBox.y,
          hangY: brBox.y,
          rect: brBox,
          minX,
          maxX,
        });
      }
      const bottomY = brBox.y + brBox.height;
      if (bottomY >= cardMinY && bottomY <= cardMaxY + 2) {
        surfaces.push({
          appId: 'browser',
          kind: 'productBoxBottom',
          surfaceKey: `box:${box.id}:bottom`,
          surfaceY: bottomY,
          hangY: bottomY,
          rect: brBox,
          minX,
          maxX,
        });
      }
    }

    // 2. Floating lower overlay Warning box top & bottom standable surfaces (reveals LAST at 0.84 while docked)
    const wbState = world.browser.warningBanner;
    const isWarningDocked = wbState?.status === 'docked';
    if (loadProgress >= 0.84 && hasFixedWarn && isWarningDocked) {
      const minX = wr.x + 2;
      const maxX = Math.max(minX + 4, wr.x + wr.width - 2);
      if (wr.y >= cardMinY - 2 && wr.y <= cardMaxY) {
        surfaces.push({
          appId: 'browser',
          kind: 'warningTop',
          surfaceKey: 'warning:top',
          surfaceY: wr.y,
          hangY: wr.y,
          rect: wr,
          minX,
          maxX,
        });
      }
      const bottomY = wr.y + wr.height;
      if (bottomY >= cardMinY && bottomY <= cardMaxY + 2) {
        surfaces.push({
          appId: 'browser',
          kind: 'warningBottom',
          surfaceKey: 'warning:bottom',
          surfaceY: bottomY,
          hangY: bottomY,
          rect: wr,
          minX,
          maxX,
        });
      }
    }

    // 3. Ad box top & bottom standable surfaces (one-way platforms, jumpable from below & Down drop-through)
    const adR = world.browser.adBannerRect;
    if (
      loadProgress >= 0.68 &&
      adR.width >= 30 &&
      adR.height >= 20 &&
      adR.y >= minVisibleY &&
      adR.y + adR.height <= maxVisibleY
    ) {
      const minX = adR.x + 2;
      const maxX = Math.max(minX + 4, adR.x + adR.width - 2);
      surfaces.push({
        appId: 'browser',
        kind: 'adTop',
        surfaceKey: 'ad:top',
        surfaceY: adR.y,
        hangY: adR.y,
        rect: adR,
        minX,
        maxX,
      });
      const adBottomY = adR.y + adR.height;
      surfaces.push({
        appId: 'browser',
        kind: 'adBottom',
        surfaceKey: 'ad:bottom',
        surfaceY: adBottomY,
        hangY: adBottomY,
        rect: adR,
        minX,
        maxX,
      });
    }
  }

  return surfaces;
}

/**
 * Computes the Z-order window ID when an actor is visibly inside a window
 * (standing on its inner floor, in-page platforms, hanging from its top roof, or mid-air between roof & inner floor).
 */
export function resolveInsideWindowId(
  world: DesktopWorld,
  x: number,
  footY: number,
  headY: number,
  standingSurface: { appId: AppId; kind: WindowSurfaceKind; surfaceY: number } | null,
  hangState: { active: boolean; appId: AppId; kind: WindowSurfaceKind; enterSource?: 'above' | 'below'; enterElapsed?: number; enterDuration?: number } | null,
  hangPullUpTimer: number,
  hangPullUpAppId: AppId | null,
  hangPullUpKind: WindowSurfaceKind | null
): AppId | null {
  if (hangState && hangState.active) {
    if (hangState.kind === 'top') {
      return hangState.appId;
    }
    return null;
  }
  if (hangPullUpTimer > 0 && hangPullUpAppId) {
    return hangPullUpKind === 'inner' ? hangPullUpAppId : null;
  }
  if (standingSurface) {
    return standingSurface.kind === 'inner' || isInPagePlatformKind(standingSurface.kind)
      ? standingSurface.appId
      : null;
  }

  // Airborne inside an open window's body cavity (topmost Z-order window wins)
  for (const app of getAppsInZOrder(world, true)) {
    if ((app.status !== 'open' && app.status !== 'opening') || app.animProgress <= 0.35) continue;
    const r = app.currentRect;
    if (
      x >= r.x + 2 &&
      x <= r.x + r.width - 2 &&
      footY <= r.y + r.height + 2 &&
      headY >= r.y + 8 &&
      footY >= r.y + 24
    ) {
      return app.id;
    }
  }
  return null;
}

/**
 * Returns the next lower visible solid surface Y beneath (x, fromY) so hanging legs can tuck cleanly above it.
 */
export function findNextSurfaceBelow(
  world: DesktopWorld,
  x: number,
  fromY: number,
  floorY: number,
  ignoreAppId?: AppId | null,
  ignoreKind?: WindowSurfaceKind | null
): number {
  let bestY = floorY;
  const surfaces = getOpenWindowSurfaces(world);
  for (const s of surfaces) {
    if (s.appId === ignoreAppId && s.kind === ignoreKind) continue;
    if (x >= s.rect.x - 4 && x <= s.rect.x + s.rect.width + 4 && s.surfaceY > fromY + 6) {
      if (isPointOccludedByFrontWindow(world, s.appId, x, s.surfaceY)) continue;
      if (s.surfaceY < bestY) {
        bestY = s.surfaceY;
      }
    }
  }
  return bestY;
}
