import {
  getAppsInZOrder,
  isPointOccludedByFrontWindow,
  TASKBAR_HEIGHT,
} from './desktopState';
import { AppId, DesktopWorld, Rect } from './types';

export type WindowSurfaceKind = 'top' | 'inner' | 'shortcutTop' | 'shortcutBottom';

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
  const browser = world.apps.find((a) => a.id === 'browser');
  if (
    !browser ||
    (browser.status !== 'open' && browser.status !== 'opening') ||
    browser.animProgress <= 0.55 ||
    browser.currentRect.width <= 40 ||
    browser.currentRect.height <= 60
  ) {
    return [];
  }
  if (!world.systemMetrics.wifiConnected) return [];
  const activeTab =
    world.browser.tabs.find((t) => t.id === world.browser.activeTabId) ?? world.browser.tabs[0];
  if (!activeTab || activeTab.pageKind !== 'newtab') return [];

  const br = browser.currentRect;
  const floorY = world.height - TASKBAR_HEIGHT;
  const minVisibleY = br.y + 40;
  const maxVisibleY = Math.min(floorY - 4, br.y + br.height - 4);
  const surfaces: WindowSurface[] = [];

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

/**
 * Computes the Z-order window ID when an actor is visibly inside a window
 * (standing on its inner floor, shortcut surfaces, hanging from its top roof, or mid-air between roof & inner floor).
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
    return standingSurface.kind === 'inner' ||
      standingSurface.kind === 'shortcutTop' ||
      standingSurface.kind === 'shortcutBottom'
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
