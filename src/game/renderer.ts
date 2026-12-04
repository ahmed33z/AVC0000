import { getBrowserLoadProgress, getBrowserSearchResults } from './browserContent';
import {
  getActiveBrowserTab,
  getAppsInZOrder,
  getHighlightedInteractTarget,
  HighlightedInteractTarget,
  WINDOW_TITLEBAR_HEIGHT,
} from './desktopState';
import { getAllTrapBoxHandles } from './cursorKidnap';
import { NOTEPAD_LINE_HEIGHT } from './notepadLetters';
import { renderPaintStudioBody } from './paintRenderer';
import { drawSharedPaintToolIcon } from './paintToolIcons';
import { calculateCpuBreakdown, CPU_HIGH_LOAD_THRESHOLD } from './systemCpu';
import {
  AppId,
  BrowserPageKind,
  CursorEnemyState,
  DesktopWorld,
  DrawnCreatureState,
  NotepadLetterEntity,
  PaintGapSpan,
  PaintMeltSpot,
  PaintToolId,
  PaintTrapBoxState,
  Particle,
  Rect,
  SecretBrushState,
  SquareDissolveParticle,
  SquareDissolveSpriteSpec,
  Stickman,
  WarningBannerState,
} from './types';
import { isInPagePlatformKind } from './windowLayers';

interface ActiveVisualHighlight {
  kind: HighlightedInteractTarget['kind'];
  appId?: AppId;
  browserTabId?: number;
  browserPageKind?: BrowserPageKind;
  browserActionId?: string;
  browserShortcutIndex?: number;
  warningDismissSource?: 'dock' | 'world' | 'piece' | null;
  warningDismissEntityId?: number | null;
  warningDismissPieceIndex?: number | null;
}

function getActiveVisualHighlight(
  world: DesktopWorld,
  player?: Stickman
): ActiveVisualHighlight | null {
  if (!player) return null;
  const reach = player.interactReach;
  if (reach && reach.active && !reach.triggered) {
    return {
      kind: reach.targetKind,
      appId: reach.appId,
      browserTabId: reach.browserTabId,
      browserPageKind: reach.browserPageKind,
      browserActionId: reach.browserActionId,
      browserShortcutIndex: reach.browserShortcutIndex,
      warningDismissSource: reach.warningDismissSource,
      warningDismissEntityId: reach.warningDismissEntityId,
      warningDismissPieceIndex: reach.warningDismissPieceIndex,
    };
  }
  const hl = getHighlightedInteractTarget(world, player);
  if (!hl) return null;
  return {
    kind: hl.kind,
    appId: hl.appId,
    browserTabId: hl.browserTabId,
    browserPageKind: hl.browserPageKind,
    browserActionId: hl.browserActionId,
    browserShortcutIndex: hl.browserShortcutIndex,
    warningDismissSource: hl.warningDismissSource,
    warningDismissEntityId: hl.warningDismissEntityId,
    warningDismissPieceIndex: hl.warningDismissPieceIndex,
  };
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

let cachedBgCanvas: HTMLCanvasElement | null = null;
let cachedBgW = 0;
let cachedBgH = 0;

function buildBackgroundCache(width: number, height: number): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = width;
  off.height = height;
  const octx = off.getContext('2d');
  if (!octx) return off;

  // Serene, comfortable twilight-teal OS wallpaper
  const grad = octx.createLinearGradient(0, 0, width * 0.65, height);
  grad.addColorStop(0, '#0F1B2D');
  grad.addColorStop(0.5, '#152A42');
  grad.addColorStop(1, '#1A3650');
  octx.fillStyle = grad;
  octx.fillRect(0, 0, width, height);

  // Soft layered atmospheric curves (calm vector wallpaper)
  octx.save();
  octx.globalAlpha = 0.28;
  octx.fillStyle = '#1E4668';
  octx.beginPath();
  octx.moveTo(0, height * 0.62);
  octx.bezierCurveTo(
    width * 0.28,
    height * 0.46,
    width * 0.62,
    height * 0.78,
    width,
    height * 0.54
  );
  octx.lineTo(width, height);
  octx.lineTo(0, height);
  octx.closePath();
  octx.fill();

  octx.globalAlpha = 0.2;
  octx.fillStyle = '#2A5C7B';
  octx.beginPath();
  octx.moveTo(0, height * 0.78);
  octx.bezierCurveTo(
    width * 0.35,
    height * 0.66,
    width * 0.72,
    height * 0.86,
    width,
    height * 0.72
  );
  octx.lineTo(width, height);
  octx.lineTo(0, height);
  octx.closePath();
  octx.fill();
  octx.restore();

  // Subtle architectural desktop grid dots for effortless spatial motion perception
  octx.save();
  octx.fillStyle = 'rgba(148, 163, 184, 0.12)';
  const step = 48;
  for (let gx = step; gx < width; gx += step) {
    for (let gy = step; gy < height - 60; gy += step) {
      octx.fillRect(gx, gy, 1.5, 1.5);
    }
  }
  octx.restore();

  // Subtle solid screen boundary inset line (shows climbable edges)
  octx.save();
  octx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  octx.lineWidth = 2;
  octx.strokeRect(5, 5, width - 10, height - 60);
  octx.restore();

  // Decorative calm OS desktop shortcut icons on right margin (background only)
  const icons = [
    { label: 'المشاريع', color: '#FBBF24' },
    { label: 'المسودة', color: '#38BDF8' },
  ];
  octx.save();
  octx.globalAlpha = 0.55;
  icons.forEach((ic, idx) => {
    const ix = width - 74;
    const iy = 86 + idx * 78;
    roundedRectPath(octx, ix + 8, iy, 36, 30, 5);
    octx.fillStyle = ic.color;
    octx.fill();
    octx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    octx.fillRect(ix + 8, iy + 8, 36, 4);

    octx.fillStyle = '#CBD5E1';
    octx.font = '500 11px system-ui, sans-serif';
    octx.textAlign = 'center';
    octx.fillText(ic.label, ix + 26, iy + 46);
  });
  octx.restore();

  return off;
}

export function renderDesktopBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  _time: number
): void {
  if (!cachedBgCanvas || cachedBgW !== width || cachedBgH !== height) {
    cachedBgCanvas = buildBackgroundCache(width, height);
    cachedBgW = width;
    cachedBgH = height;
  }
  ctx.drawImage(cachedBgCanvas, 0, 0, width, height);
}

function drawAppIcon(
  ctx: CanvasRenderingContext2D,
  id: AppId,
  x: number,
  y: number,
  size: number,
  accent: string
): void {
  ctx.save();
  roundedRectPath(ctx, x, y, size, size, 5);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.8;

  if (id === 'notepad') {
    ctx.fillRect(x + size * 0.24, y + size * 0.28, size * 0.52, 2);
    ctx.fillRect(x + size * 0.24, y + size * 0.48, size * 0.52, 2);
    ctx.fillRect(x + size * 0.24, y + size * 0.68, size * 0.36, 2);
  } else if (id === 'paint') {
    ctx.beginPath();
    ctx.arc(x + size * 0.5, y + size * 0.5, size * 0.24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#FFF';
    ctx.beginPath();
    ctx.arc(x + size * 0.44, y + size * 0.44, size * 0.08, 0, Math.PI * 2);
    ctx.fill();
  } else if (id === 'browser') {
    ctx.beginPath();
    ctx.arc(x + size * 0.5, y + size * 0.5, size * 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + size * 0.24, y + size * 0.5);
    ctx.lineTo(x + size * 0.76, y + size * 0.5);
    ctx.stroke();
  } else if (id === 'settings') {
    const cx = x + size * 0.5;
    const cy = y + size * 0.5;
    const outerR = size * 0.31;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(2, size * 0.13);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (outerR - 1.5), cy + Math.sin(a) * (outerR - 1.5));
      ctx.lineTo(cx + Math.cos(a) * (outerR + 2.1), cy + Math.sin(a) * (outerR + 2.1));
      ctx.stroke();
    }
    ctx.lineWidth = Math.max(1.8, size * 0.11);
    ctx.beginPath();
    ctx.arc(cx, cy, outerR * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (id === 'taskManager') {
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + size * 0.18, y + size * 0.24, size * 0.64, size * 0.52);
    ctx.beginPath();
    ctx.moveTo(x + size * 0.22, y + size * 0.58);
    ctx.lineTo(x + size * 0.36, y + size * 0.58);
    ctx.lineTo(x + size * 0.45, y + size * 0.35);
    ctx.lineTo(x + size * 0.56, y + size * 0.66);
    ctx.lineTo(x + size * 0.66, y + size * 0.46);
    ctx.lineTo(x + size * 0.78, y + size * 0.46);
    ctx.stroke();
  } else {
    // terminal >_
    ctx.beginPath();
    ctx.moveTo(x + size * 0.26, y + size * 0.34);
    ctx.lineTo(x + size * 0.46, y + size * 0.5);
    ctx.lineTo(x + size * 0.26, y + size * 0.66);
    ctx.stroke();
    ctx.fillRect(x + size * 0.52, y + size * 0.62, size * 0.24, 2.2);
  }
  ctx.restore();
}

function drawAmazingStoreIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number
): void {
  const s = size / 16;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);

  // Storefront body
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#065F46';
  ctx.lineWidth = 1.25;
  ctx.fillRect(-6.0, -1.6, 12.0, 7.6);
  ctx.strokeRect(-6.0, -1.6, 12.0, 7.6);

  // Storefront window & door
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(-4.4, 0.2, 3.6, 2.8);
  ctx.fillStyle = '#059669';
  ctx.fillRect(0.6, 0.2, 3.6, 5.8);

  // Striped storefront awning roof (trapezoid + 3 color segments)
  ctx.beginPath();
  ctx.moveTo(-6.2, -6.2);
  ctx.lineTo(6.2, -6.2);
  ctx.lineTo(7.4, -1.5);
  ctx.lineTo(-7.4, -1.5);
  ctx.closePath();
  ctx.fillStyle = '#10B981';
  ctx.fill();

  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(-2.4, -6.5, 4.8, 5.4);
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(-6.2, -6.2);
  ctx.lineTo(6.2, -6.2);
  ctx.lineTo(7.4, -1.5);
  ctx.lineTo(-7.4, -1.5);
  ctx.closePath();
  ctx.strokeStyle = '#065F46';
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.restore();
}

function drawPaintbrushVector(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angle: number,
  scale: number,
  placeholder = false
): void {
  if (placeholder) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.rotate(angle);
    // Subtle muted grey mark/placeholder left behind once the secret brush is taken
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.fillStyle = 'rgba(203, 213, 225, 0.35)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([2.2, 2.2]);
    ctx.beginPath();
    ctx.rect(-9.5, -2.1, 10, 4.2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0.5, -2.4);
    ctx.lineTo(4.2, -2.4);
    ctx.lineTo(10.5, 0);
    ctx.lineTo(4.2, 2.4);
    ctx.lineTo(0.5, 2.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    return;
  }

  drawSharedPaintToolIcon(ctx, 'brush', cx, cy, scale, angle);
}

function drawAntivirusShieldIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  isActive: boolean
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(0, -13);
  ctx.lineTo(11, -9);
  ctx.lineTo(10, 2);
  ctx.quadraticCurveTo(8, 10, 0, 14);
  ctx.quadraticCurveTo(-8, 10, -10, 2);
  ctx.lineTo(-11, -9);
  ctx.closePath();
  ctx.fillStyle = isActive ? '#10B981' : '#0284C7';
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-4, 0.5);
  ctx.lineTo(-1, 3.8);
  ctx.lineTo(5, -3.5);
  ctx.stroke();
  ctx.restore();
}

function drawShimmerPlaceholder(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  radius: number,
  animTime: number,
  phase = 0
): void {
  if (rect.width < 12 || rect.height < 12) return;
  ctx.save();
  roundedRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius);
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.clip();

  const cycle = (animTime * 1.15 + phase) % 1.35;
  const t = Math.min(1, Math.max(0, cycle / 1.1));
  const bandW = Math.max(46, rect.width * 0.42);
  const travel = rect.width + bandW * 2.2;
  const bandX = rect.x - bandW * 1.1 + t * travel;

  ctx.save();
  ctx.translate(bandX, rect.y);
  ctx.transform(1, 0, -0.34, 1, 0, 0);
  const grad = ctx.createLinearGradient(0, 0, bandW, 0);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(-bandW * 0.4, -20, bandW * 1.6, rect.height + 40);
  ctx.restore();

  ctx.restore();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
  align: CanvasTextAlign = 'left'
): number {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth || !cur) {
      cur = candidate;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  const count = Math.min(maxLines, lines.length);
  ctx.textAlign = align;
  for (let i = 0; i < count; i++) {
    ctx.fillText(lines[i], x, startY + i * lineHeight);
  }
  return count;
}

function renderWindowBody(
  ctx: CanvasRenderingContext2D,
  id: AppId,
  rect: Rect,
  world: DesktopWorld,
  activeHighlight: ActiveVisualHighlight | null,
  time = 0,
  player?: Stickman
): void {
  const bodyY = rect.y + WINDOW_TITLEBAR_HEIGHT;
  const bodyH = Math.max(0, rect.height - WINDOW_TITLEBAR_HEIGHT);
  if (bodyH < 12 || rect.width < 40) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x + 1, bodyY, rect.width - 2, bodyH - 1);
  ctx.clip();

  if (id === 'terminal') {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(rect.x, bodyY, rect.width, bodyH);
    ctx.fillStyle = '#34D399';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('$ stickos --physics=verlet12', rect.x + 14, bodyY + 26);
    ctx.fillStyle = '#94A3B8';
    ctx.fillText('> solid_barriers: ACTIVE', rect.x + 14, bodyY + 48);
    ctx.fillText('> wall_cling: ENABLED', rect.x + 14, bodyY + 70);
    ctx.fillStyle = '#A78BFA';
    ctx.fillText('> hit [X] button to close_', rect.x + 14, bodyY + 94);
  } else if (id === 'paint') {
    renderPaintStudioBody(ctx, rect, world);
  } else if (id === 'settings') {
    ctx.direction = 'ltr';
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(rect.x, bodyY, rect.width, bodyH);

    const padX = Math.min(18, Math.max(10, rect.width * 0.05));
    const innerW = Math.max(80, rect.width - padX * 2);
    const headerRect: Rect = { x: rect.x + padX, y: bodyY + 10, width: innerW, height: 40 };
    roundedRectPath(ctx, headerRect.x, headerRect.y, headerRect.width, headerRect.height, 7);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 12.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('إعدادات النظام', headerRect.x + 12, headerRect.y + 18);

    const cpuVal = Math.round(world.systemMetrics.cpuUsage);
    const tempVal = Math.round(world.systemMetrics.temperatureC);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 10.5px "JetBrains Mono", monospace';
    ctx.fillText(`CPU ${cpuVal}%  |  ${tempVal}°C`, headerRect.x + 12, headerRect.y + 33);

    // Wi-Fi Quick Setting Row
    const wifiBtn = world.settingsWindow.wifiToggleRect;
    if (wifiBtn.width > 20 && wifiBtn.height > 16) {
      const wifiOn = world.systemMetrics.wifiConnected;
      const wifiHL =
        activeHighlight?.appId === 'settings' && activeHighlight.kind === 'settingsWifi';
      roundedRectPath(ctx, wifiBtn.x, wifiBtn.y, wifiBtn.width, wifiBtn.height, 8);
      ctx.fillStyle = wifiHL ? 'rgba(30, 58, 95, 0.95)' : '#1E293B';
      ctx.fill();
      ctx.strokeStyle = wifiHL
        ? '#60A5FA'
        : wifiOn
          ? 'rgba(52, 211, 153, 0.42)'
          : 'rgba(248, 113, 113, 0.42)';
      ctx.lineWidth = wifiHL ? 1.8 : 1.1;
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(wifiBtn.x + 8, wifiBtn.y, Math.max(20, wifiBtn.width - 74), wifiBtn.height);
      ctx.clip();
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '600 12px "IBM Plex Sans Arabic", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Wi-Fi', wifiBtn.x + 12, wifiBtn.y + 16.5);
      ctx.fillStyle = wifiOn ? '#6EE7B7' : '#FCA5A5';
      ctx.font = '500 10px "IBM Plex Sans Arabic", sans-serif';
      const wifiStatusAr = wifiOn ? 'متصل بالشبكة' : 'متوقف';
      ctx.fillText(wifiStatusAr, wifiBtn.x + 12, wifiBtn.y + 31);
      if (!wifiOn) {
        const arW = ctx.measureText(wifiStatusAr).width;
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillText('(-5% CPU)', wifiBtn.x + 12 + arW + 6, wifiBtn.y + 31);
      }
      ctx.restore();

      const badgeW = 48;
      const badgeH = 22;
      const badgeX = wifiBtn.x + wifiBtn.width - badgeW - 10;
      const badgeY = wifiBtn.y + (wifiBtn.height - badgeH) * 0.5;
      roundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 6);
      ctx.fillStyle = wifiOn ? '#10B981' : '#475569';
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 10.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(wifiOn ? 'ON' : 'OFF', badgeX + badgeW * 0.5, badgeY + 14.5);
    }

    // Prominent Task Manager Launch Card/Button
    const tmBtn = world.settingsWindow.taskManagerButtonRect;
    if (tmBtn.width > 20 && tmBtn.height > 18) {
      const tmHL =
        activeHighlight?.appId === 'settings' && activeHighlight.kind === 'settingsTaskManager';
      const tmApp = world.apps.find((a) => a.id === 'taskManager');
      const tmOpen = Boolean(tmApp && (tmApp.status === 'open' || tmApp.status === 'opening'));
      roundedRectPath(ctx, tmBtn.x, tmBtn.y, tmBtn.width, tmBtn.height, 8);
      ctx.fillStyle = tmHL ? 'rgba(14, 116, 144, 0.94)' : 'rgba(22, 42, 68, 0.96)';
      ctx.fill();
      ctx.strokeStyle = tmHL ? '#22D3EE' : 'rgba(34, 211, 238, 0.5)';
      ctx.lineWidth = tmHL ? 2 : 1.2;
      ctx.stroke();

      drawAppIcon(ctx, 'taskManager', tmBtn.x + 10, tmBtn.y + (tmBtn.height - 24) * 0.5, 24, '#22D3EE');

      ctx.save();
      ctx.beginPath();
      ctx.rect(tmBtn.x + 38, tmBtn.y, Math.max(20, tmBtn.width - 110), tmBtn.height);
      ctx.clip();
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '600 12px "IBM Plex Sans Arabic", sans-serif';
      ctx.textAlign = 'left';
      const tmTitleAr = 'مدير المهام';
      ctx.fillText(tmTitleAr, tmBtn.x + 42, tmBtn.y + 18);
      const tmArW = ctx.measureText(tmTitleAr).width;
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 10.5px "JetBrains Mono", monospace';
      ctx.fillText('(Task Manager)', tmBtn.x + 42 + tmArW + 6, tmBtn.y + 18);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '500 10px "IBM Plex Sans Arabic", sans-serif';
      ctx.fillText('عرض استهلاك المعالج والعمليات', tmBtn.x + 42, tmBtn.y + 33);
      ctx.restore();

      const actionW = 54;
      const actionH = 22;
      const actionX = tmBtn.x + tmBtn.width - actionW - 10;
      const actionY = tmBtn.y + (tmBtn.height - actionH) * 0.5;
      roundedRectPath(ctx, actionX, actionY, actionW, actionH, 5);
      ctx.fillStyle = tmOpen ? '#0F766E' : '#0284C7';
      ctx.fill();
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(tmOpen ? 'ACTIVE' : 'OPEN >', actionX + actionW * 0.5, actionY + 14.5);
    }
  } else if (id === 'taskManager') {
    ctx.direction = 'ltr';
    ctx.fillStyle = '#0B1220';
    ctx.fillRect(rect.x, bodyY, rect.width, bodyH);

    const breakdown = world.systemMetrics.cpuBreakdown ?? calculateCpuBreakdown(world);
    const totalCpu = Math.round(world.systemMetrics.cpuUsage);
    const tempVal = Math.round(world.systemMetrics.temperatureC);
    const overHigh = totalCpu > CPU_HIGH_LOAD_THRESHOLD;
    const cpuAccent = overHigh ? '#FB7185' : totalCpu >= 22 ? '#FBBF24' : '#34D399';

    // Summary Card
    const sumX = rect.x + 12;
    const sumY = bodyY + 8;
    const sumW = Math.max(60, rect.width - 24);
    const sumH = 48;
    roundedRectPath(ctx, sumX, sumY, sumW, sumH, 7);
    ctx.fillStyle = '#141E30';
    ctx.fill();
    ctx.strokeStyle = overHigh ? 'rgba(251, 113, 133, 0.52)' : 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = cpuAccent;
    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${totalCpu}%`, sumX + 10, sumY + 25);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillText('TOTAL CPU', sumX + 10, sumY + 39);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#F1F5F9';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(`${tempVal}°C  |  ${breakdown.items.length} items`, sumX + sumW - 10, sumY + 20);

    // Load bar inside summary card
    const barW = Math.min(130, Math.max(56, sumW * 0.36));
    const barX = sumX + sumW - barW - 10;
    const barY = sumY + 28;
    roundedRectPath(ctx, barX, barY, barW, 8, 4);
    ctx.fillStyle = '#09111E';
    ctx.fill();
    const fillW = Math.max(4, barW * Math.min(1, totalCpu / 100));
    roundedRectPath(ctx, barX, barY, fillW, 8, 4);
    ctx.fillStyle = cpuAccent;
    ctx.fill();

    // Column Header
    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('PROCESS / SOURCE', sumX + 4, bodyY + 69);
    ctx.textAlign = 'right';
    ctx.fillText('CPU %', sumX + sumW - 6, bodyY + 69);

    // Clipped Scrollable List
    const listR = world.taskManagerWindow.listRect;
    const drawListR =
      listR.width > 20 && listR.height > 20
        ? listR
        : { x: sumX, y: bodyY + 74, width: sumW, height: Math.max(20, rect.y + rect.height - (bodyY + 74) - 8) };

    roundedRectPath(ctx, drawListR.x, drawListR.y, drawListR.width, drawListR.height, 6);
    ctx.fillStyle = '#0F172A';
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.rect(drawListR.x, drawListR.y, drawListR.width, drawListR.height);
    ctx.clip();

    const rowH = 26;
    const scrollOff = world.taskManagerWindow.scrollOffset;
    const items = breakdown.items;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const ry = drawListR.y + 3 + i * rowH - scrollOff;
      if (ry + rowH < drawListR.y || ry > drawListR.y + drawListR.height) continue;

      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(30, 41, 59, 0.62)';
        ctx.fillRect(drawListR.x + 2, ry + 1, drawListR.width - 4, rowH - 2);
      }

      const dotColor =
        item.category === 'wifiOff'
          ? '#34D399'
          : item.category === 'windowLarge' || item.category === 'browserTabActive'
            ? '#FBBF24'
            : item.category === 'drawingActive'
              ? '#FB923C'
              : item.category === 'looseItem'
                ? '#A78BFA'
                : '#38BDF8';
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(drawListR.x + 12, ry + rowH * 0.5, 3.5, 0, Math.PI * 2);
      ctx.fill();

      const pctText =
        item.category === 'base'
          ? `${item.cpuPercent}%`
          : item.cpuPercent >= 0
            ? `+${item.cpuPercent}%`
            : `${item.cpuPercent}%`;
      const pctColor =
        item.cpuPercent < 0
          ? '#34D399'
          : item.cpuPercent >= 6
            ? '#FBBF24'
            : '#F1F5F9';

      ctx.fillStyle = pctColor;
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(pctText, drawListR.x + drawListR.width - 10, ry + 17);

      const labelMaxW = Math.max(40, drawListR.width - 76);
      ctx.save();
      ctx.beginPath();
      ctx.rect(drawListR.x + 22, ry, labelMaxW, rowH);
      ctx.clip();
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '600 11px "IBM Plex Sans Arabic", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(item.label, drawListR.x + 22, ry + 17);

      if (item.sublabel) {
        const labelW = ctx.measureText(item.label).width;
        const cleanSub = item.sublabel.includes('·')
          ? item.sublabel.split('·')[1].trim()
          : item.sublabel;
        ctx.fillStyle = '#94A3B8';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillText(`(${cleanSub})`, drawListR.x + 22 + labelW + 7, ry + 17);
      }
      ctx.restore();
    }

    if (world.taskManagerWindow.maxScroll > 1) {
      const contentH = items.length * rowH + 6;
      const ratio = Math.max(0.18, drawListR.height / Math.max(1, contentH));
      const thumbH = Math.max(18, drawListR.height * ratio);
      const travel = Math.max(1, drawListR.height - thumbH);
      const thumbY =
        drawListR.y + (scrollOff / Math.max(1, world.taskManagerWindow.maxScroll)) * travel;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.fillRect(drawListR.x + drawListR.width - 5, thumbY + 2, 3, Math.max(8, thumbH - 4));
    }

    ctx.restore();
  } else if (id === 'browser') {
    ctx.direction = 'ltr';
    const bState = world.browser;
    const activeTab = getActiveBrowserTab(world);
    const isOnline = !activeTab.isOffline;
    const isBrowserHL = activeHighlight?.appId === 'browser';
    const tabBarH = 30;
    const navBarH = 34;

    // 1. Tab Bar Strip
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(rect.x, bodyY, rect.width, tabBarH);

    for (const tRect of bState.tabRects) {
      const tab = bState.tabs.find((t) => t.id === tRect.id);
      if (!tab) continue;
      const isActive = tab.id === bState.activeTabId;
      const isTabSelected =
        isBrowserHL &&
        activeHighlight?.kind === 'browserTab' &&
        activeHighlight.browserTabId === tRect.id;
      const isTabCloseSelected =
        isBrowserHL &&
        activeHighlight?.kind === 'browserTabClose' &&
        activeHighlight.browserTabId === tRect.id;
      const tr = tRect.rect;

      roundedRectPath(ctx, tr.x, tr.y, tr.width, tr.height + 5, 6);
      ctx.fillStyle = isActive ? '#FFFFFF' : isTabSelected ? '#E0F2FE' : '#CBD5E1';
      ctx.fill();
      if (isTabSelected) {
        ctx.strokeStyle = '#0284C7';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (!isActive) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Favicon: Amazing Store icon when store page is open, otherwise clean accent dot
      const tabOnline = !tab.isOffline;
      if (tabOnline && tab.pageKind === 'content') {
        drawAmazingStoreIcon(ctx, tr.x + 11, tr.y + tr.height * 0.5, 12.5);
      } else {
        ctx.beginPath();
        ctx.arc(tr.x + 11, tr.y + tr.height * 0.5, 4, 0, Math.PI * 2);
        ctx.fillStyle = tabOnline ? tab.accent : '#94A3B8';
        ctx.fill();
      }

      // Tab title
      ctx.save();
      ctx.beginPath();
      ctx.rect(tr.x + 19, tr.y, Math.max(8, tr.width - 38), tr.height);
      ctx.clip();
      ctx.fillStyle = isActive ? '#0F172A' : '#475569';
      ctx.font = `${isActive ? '600' : '500'} 10.5px system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(tab.title, tr.x + 20, tr.y + 15.5);
      ctx.restore();

      // Tab close (×) button
      if (tr.width > 52) {
        const cr = tRect.closeRect;
        if (isTabCloseSelected) {
          roundedRectPath(ctx, cr.x - 1, cr.y - 1, cr.width + 2, cr.height + 2, 4);
          ctx.fillStyle = '#EF4444';
          ctx.fill();
          ctx.strokeStyle = '#FEF08A';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        const cx = cr.x + cr.width * 0.5;
        const cy = cr.y + cr.height * 0.5;
        ctx.strokeStyle = isTabCloseSelected ? '#FFFFFF' : '#64748B';
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 3, cy - 3);
        ctx.lineTo(cx + 3, cy + 3);
        ctx.moveTo(cx + 3, cy - 3);
        ctx.lineTo(cx - 3, cy + 3);
        ctx.stroke();
      }
    }

    // New Tab (+) button
    const nb = bState.newTabButtonRect;
    if (nb.width > 6) {
      const isNewTabHL = isBrowserHL && activeHighlight?.kind === 'browserNewTab';
      roundedRectPath(ctx, nb.x, nb.y, nb.width, nb.height, 5);
      ctx.fillStyle = isNewTabHL ? '#BAE6FD' : 'rgba(255, 255, 255, 0.65)';
      ctx.fill();
      if (isNewTabHL) {
        ctx.strokeStyle = '#0284C7';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const ncx = nb.x + nb.width * 0.5;
      const ncy = nb.y + nb.height * 0.5;
      ctx.strokeStyle = isNewTabHL ? '#0369A1' : '#334155';
      ctx.lineWidth = 1.7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ncx - 4, ncy);
      ctx.lineTo(ncx + 4, ncy);
      ctx.moveTo(ncx, ncy - 4);
      ctx.lineTo(ncx, ncy + 4);
      ctx.stroke();
    }

    // 2. Navigation & Address Bar
    const navBarY = bodyY + tabBarH;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(rect.x, navBarY, rect.width, navBarH);
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(rect.x, navBarY + navBarH - 1, rect.width, 1);

    const canBack = activeTab.historyIndex > 0;
    const canFwd = activeTab.historyIndex < activeTab.history.length - 1;

    // Back button
    const backR = bState.backButtonRect;
    const isBackHL = isBrowserHL && activeHighlight?.kind === 'browserBack';
    roundedRectPath(ctx, backR.x, backR.y, backR.width, backR.height, 5);
    ctx.fillStyle = isBackHL ? '#DBEAFE' : canBack ? '#F1F5F9' : 'transparent';
    ctx.fill();
    if (isBackHL) {
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.strokeStyle = isBackHL ? '#1D4ED8' : canBack ? '#334155' : '#CBD5E1';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(backR.x + 14, backR.y + 7);
    ctx.lineTo(backR.x + 9, backR.y + 12);
    ctx.lineTo(backR.x + 14, backR.y + 17);
    ctx.stroke();

    // Forward button
    const fwdR = bState.forwardButtonRect;
    const isFwdHL = isBrowserHL && activeHighlight?.kind === 'browserForward';
    roundedRectPath(ctx, fwdR.x, fwdR.y, fwdR.width, fwdR.height, 5);
    ctx.fillStyle = isFwdHL ? '#DBEAFE' : canFwd ? '#F1F5F9' : 'transparent';
    ctx.fill();
    if (isFwdHL) {
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    ctx.strokeStyle = isFwdHL ? '#1D4ED8' : canFwd ? '#334155' : '#CBD5E1';
    ctx.beginPath();
    ctx.moveTo(fwdR.x + 10, fwdR.y + 7);
    ctx.lineTo(fwdR.x + 15, fwdR.y + 12);
    ctx.lineTo(fwdR.x + 10, fwdR.y + 17);
    ctx.stroke();

    // Refresh button
    const refR = bState.refreshButtonRect;
    const isRefHL = isBrowserHL && activeHighlight?.kind === 'browserRefresh';
    roundedRectPath(ctx, refR.x, refR.y, refR.width, refR.height, 5);
    ctx.fillStyle = isRefHL ? '#D1FAE5' : bState.refreshTimer > 0 ? '#ECFDF5' : '#F1F5F9';
    ctx.fill();
    if (isRefHL) {
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    const rcx = refR.x + refR.width * 0.5;
    const rcy = refR.y + refR.height * 0.5;
    ctx.strokeStyle = bState.refreshTimer > 0 || isRefHL ? '#059669' : '#334155';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(rcx, rcy, 5.2, -0.35, Math.PI * 1.45);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(rcx + 3.2, rcy - 5.5);
    ctx.lineTo(rcx + 6, rcy - 2);
    ctx.lineTo(rcx + 2, rcy - 1.6);
    ctx.stroke();

    // Home button
    const homeR = bState.homeButtonRect;
    const isHomeHL = isBrowserHL && activeHighlight?.kind === 'browserHome';
    roundedRectPath(ctx, homeR.x, homeR.y, homeR.width, homeR.height, 5);
    ctx.fillStyle = isHomeHL
      ? '#FEF3C7'
      : activeTab.pageKind === 'newtab'
        ? '#FFFBEB'
        : '#F1F5F9';
    ctx.fill();
    if (isHomeHL) {
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    const hcx = homeR.x + homeR.width * 0.5;
    const hcy = homeR.y + homeR.height * 0.5;
    ctx.strokeStyle = isHomeHL || activeTab.pageKind === 'newtab' ? '#D97706' : '#334155';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hcx - 5.5, hcy + 0.5);
    ctx.lineTo(hcx, hcy - 5);
    ctx.lineTo(hcx + 5.5, hcy + 0.5);
    ctx.moveTo(hcx - 4, hcy - 0.5);
    ctx.lineTo(hcx - 4, hcy + 5);
    ctx.lineTo(hcx + 4, hcy + 5);
    ctx.lineTo(hcx + 4, hcy - 0.5);
    ctx.stroke();

    // Address / URL Bar
    const addrR = bState.addressBarRect;
    roundedRectPath(ctx, addrR.x, addrR.y, addrR.width, addrR.height, 13);
    ctx.fillStyle = isOnline ? '#F1F5F9' : '#FEF2F2';
    ctx.fill();
    ctx.strokeStyle = isOnline ? '#CBD5E1' : '#FECACA';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Lock / Connection icon
    const iconX = addrR.x + 14;
    const iconY = addrR.y + addrR.height * 0.5;
    if (isOnline) {
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(iconX, iconY - 1.5, 2.7, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#10B981';
      ctx.fillRect(iconX - 3.6, iconY - 1, 7.2, 5.5);
    } else {
      ctx.beginPath();
      ctx.arc(iconX, iconY, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#EF4444';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(iconX - 2, iconY - 2);
      ctx.lineTo(iconX + 2, iconY + 2);
      ctx.stroke();
    }

    // URL text
    ctx.save();
    ctx.beginPath();
    ctx.rect(addrR.x + 24, addrR.y, Math.max(20, addrR.width - 32), addrR.height);
    ctx.clip();
    ctx.fillStyle = isOnline ? '#334155' : '#B91C1C';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    const shownUrl = isOnline ? activeTab.url : 'offline://disconnected — No Internet';
    ctx.fillText(shownUrl, addrR.x + 26, addrR.y + 16.5);
    ctx.restore();

    // Top-Right 3 Toolbar Icons (left to right: Extensions Puzzle, Download Arrow, Dark Profile Avatar Badge) — ZERO selection borders/outlines
    const extR = bState.extensionsIconRect;
    if (extR.width > 8) {
      const ecx = extR.x + extR.width * 0.5;
      const ecy = extR.y + extR.height * 0.5;
      ctx.save();
      ctx.fillStyle = '#1E293B';
      // Realistic puzzle-piece extension glyph (top tab, right tab, concave left socket)
      ctx.beginPath();
      ctx.moveTo(ecx - 5.2, ecy - 3.6);
      ctx.lineTo(ecx - 1.7, ecy - 3.6);
      ctx.bezierCurveTo(ecx - 2.3, ecy - 7.1, ecx + 2.3, ecy - 7.1, ecx + 1.7, ecy - 3.6);
      ctx.lineTo(ecx + 4.4, ecy - 3.6);
      ctx.lineTo(ecx + 4.4, ecy - 1.2);
      ctx.bezierCurveTo(ecx + 7.9, ecy - 1.8, ecx + 7.9, ecy + 2.6, ecx + 4.4, ecy + 2.0);
      ctx.lineTo(ecx + 4.4, ecy + 5.2);
      ctx.lineTo(ecx - 5.2, ecy + 5.2);
      ctx.lineTo(ecx - 5.2, ecy + 2.1);
      ctx.bezierCurveTo(ecx - 2.3, ecy + 2.7, ecx - 2.3, ecy - 1.7, ecx - 5.2, ecy - 1.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    const dlR = bState.downloadIconRect;
    if (dlR.width > 8) {
      const dcx = dlR.x + dlR.width * 0.5;
      const dcy = dlR.y + dlR.height * 0.5;
      const isDownloading = bState.adDownloadActive;
      const cycle = isDownloading ? (bState.downloadAnimTime * 1.45) % 1 : 0;
      const arrowFillRatio = isDownloading ? Math.min(1, cycle / 0.55) : 0;
      const lineFillRatio = isDownloading ? Math.max(0, Math.min(1, (cycle - 0.44) / 0.5)) : 0;

      const drawDownloadGlyph = (strokeCol: string, fillCol: string) => {
        ctx.strokeStyle = strokeCol;
        ctx.fillStyle = fillCol;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // Arrow shaft + head (vertical span dcy - 6 to dcy + 3)
        ctx.fillRect(dcx - 1.3, dcy - 6.2, 2.6, 5.6);
        ctx.beginPath();
        ctx.moveTo(dcx - 4.4, dcy - 1.2);
        ctx.lineTo(dcx + 4.4, dcy - 1.2);
        ctx.lineTo(dcx, dcy + 3.4);
        ctx.closePath();
        ctx.fill();
        // Horizontal base line beneath arrow (span dcx - 5.5 to dcx + 5.5)
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(dcx - 5.4, dcy + 6.1);
        ctx.lineTo(dcx + 5.4, dcy + 6.1);
        ctx.stroke();
      };

      // Dark base icon by default
      ctx.save();
      drawDownloadGlyph('#1E293B', '#1E293B');

      // Animated blue top-to-bottom arrow fill & left-to-right base-line fill while downloading
      if (isDownloading) {
        if (arrowFillRatio > 0.01) {
          ctx.save();
          const topY = dcy - 6.6;
          const totalArrowH = 10.4;
          ctx.beginPath();
          ctx.rect(dcx - 6, topY, 12, totalArrowH * arrowFillRatio);
          ctx.clip();
          ctx.fillStyle = '#2563EB';
          ctx.fillRect(dcx - 1.3, dcy - 6.2, 2.6, 5.6);
          ctx.beginPath();
          ctx.moveTo(dcx - 4.4, dcy - 1.2);
          ctx.lineTo(dcx + 4.4, dcy - 1.2);
          ctx.lineTo(dcx, dcy + 3.4);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        if (lineFillRatio > 0.01) {
          ctx.save();
          const leftLineX = dcx - 6.2;
          const totalLineW = 12.4;
          ctx.beginPath();
          ctx.rect(leftLineX, dcy + 4.2, totalLineW * lineFillRatio, 4.5);
          ctx.clip();
          ctx.strokeStyle = '#2563EB';
          ctx.lineWidth = 2.0;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(dcx - 5.4, dcy + 6.1);
          ctx.lineTo(dcx + 5.4, dcy + 6.1);
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    }

    // Far-right Profile Avatar: dark circular badge containing a clean light stick-figure head and shoulders
    const profR = bState.profileIconRect;
    if (profR.width > 8) {
      const pcx = profR.x + profR.width * 0.5;
      const pcy = profR.y + profR.height * 0.5;
      const badgeR = 8.8;
      ctx.save();
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.arc(pcx, pcy, badgeR, 0, Math.PI * 2);
      ctx.fill();

      // Clip inside dark badge and render clean light head & shoulders silhouette
      ctx.beginPath();
      ctx.arc(pcx, pcy, badgeR, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(pcx, pcy - 2.3, 2.75, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pcx, pcy + 7.2, 5.8, Math.PI * 1.12, Math.PI * 1.88);
      ctx.fill();
      ctx.restore();
    }

    const loadProgress = getBrowserLoadProgress(bState);
    if (bState.refreshTimer > 0) {
      const pct = Math.max(0.08, loadProgress);
      ctx.fillStyle = '#10B981';
      ctx.fillRect(rect.x, navBarY + navBarH - 2.5, rect.width * pct, 2.5);
    }

    // 3. Clean Viewport Content Area
    const viewY = navBarY + navBarH;
    const viewH = Math.max(0, rect.y + rect.height - viewY);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(rect.x, viewY, rect.width, viewH);

    if (viewH > 32) {
      const padX = rect.x + 14;
      const contentW = Math.max(40, rect.width - 28);

      if (!isOnline) {
        const midX = rect.x + rect.width * 0.5;
        const dinoBottomY =
          viewY + (viewH >= 240 ? Math.min(viewH * 0.36, 150) : Math.min(viewH * 0.44, 86));
        const btnY = Math.min(viewY + viewH - 30, Math.max(viewY + 46, dinoBottomY + 56));

        // Desert horizon line & classic pixel T-Rex Dinosaur
        const groundSpan = Math.min(130, contentW * 0.42);
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(midX - groundSpan, dinoBottomY);
        ctx.lineTo(midX + groundSpan, dinoBottomY);
        ctx.stroke();

        // Subtle desert horizon pebbles/dashes
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(midX - groundSpan * 0.6, dinoBottomY + 4, 7, 1.5);
        ctx.fillRect(midX + groundSpan * 0.15, dinoBottomY + 3, 5, 1.5);
        ctx.fillRect(midX + groundSpan * 0.65, dinoBottomY + 5, 8, 1.5);

        // Classic pixel T-Rex Dinosaur sitting on ground baseline
        const px = viewH >= 190 ? 2 : 1.5;
        const dinoX = rect.width > 180 ? midX - 54 : midX - 18;
        const dinoTopY = dinoBottomY - 19 * px;
        ctx.fillStyle = '#475569';
        // Head (top-right)
        ctx.fillRect(dinoX + 9 * px, dinoTopY, 8 * px, 6 * px);
        ctx.fillRect(dinoX + 10 * px, dinoTopY - 1 * px, 6 * px, 1 * px);
        // Snout & open lower jaw
        ctx.fillRect(dinoX + 12 * px, dinoTopY + 6 * px, 4 * px, 1.6 * px);
        // Crisp eye cutout
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(dinoX + 11.2 * px, dinoTopY + 1.4 * px, 1.6 * px, 1.6 * px);
        // Neck & torso
        ctx.fillStyle = '#475569';
        ctx.fillRect(dinoX + 7 * px, dinoTopY + 5 * px, 5 * px, 7 * px);
        ctx.fillRect(dinoX + 4 * px, dinoTopY + 8 * px, 7 * px, 7 * px);
        // Stepped tail extending left
        ctx.fillRect(dinoX + 2 * px, dinoTopY + 9 * px, 2.5 * px, 5 * px);
        ctx.fillRect(dinoX + 0.5 * px, dinoTopY + 8 * px, 2 * px, 4 * px);
        ctx.fillRect(dinoX - 0.8 * px, dinoTopY + 6.5 * px, 1.6 * px, 2.5 * px);
        // Tiny front arm
        ctx.fillRect(dinoX + 11.5 * px, dinoTopY + 9.5 * px, 2.5 * px, 1.4 * px);
        ctx.fillRect(dinoX + 13 * px, dinoTopY + 10.5 * px, 1.2 * px, 1.8 * px);
        // Two legs touching dinoBottomY
        ctx.fillRect(dinoX + 5 * px, dinoTopY + 14.5 * px, 2 * px, 4.5 * px);
        ctx.fillRect(dinoX + 5 * px, dinoBottomY - 1.2 * px, 3 * px, 1.2 * px);
        ctx.fillRect(dinoX + 8.5 * px, dinoTopY + 14.5 * px, 2 * px, 4.5 * px);
        ctx.fillRect(dinoX + 8.5 * px, dinoBottomY - 1.2 * px, 3 * px, 1.2 * px);

        // Small cactus & pixel cloud accent when viewport is wide enough
        if (rect.width > 180) {
          const cacX = midX + Math.min(62, groundSpan * 0.56);
          ctx.fillStyle = '#64748B';
          ctx.fillRect(cacX, dinoBottomY - 13 * px, 2.2 * px, 13 * px);
          ctx.fillRect(cacX - 2.6 * px, dinoBottomY - 9 * px, 2.6 * px, 1.6 * px);
          ctx.fillRect(cacX - 2.6 * px, dinoBottomY - 11.5 * px, 1.6 * px, 3.5 * px);
          ctx.fillRect(cacX + 2.2 * px, dinoBottomY - 7.5 * px, 2.4 * px, 1.6 * px);
          ctx.fillRect(cacX + 3.2 * px, dinoBottomY - 10 * px, 1.6 * px, 3.5 * px);

          // Tiny pixel cloud high right
          ctx.fillStyle = '#CBD5E1';
          ctx.fillRect(midX + 26, dinoTopY + 2, 24, 4);
          ctx.fillRect(midX + 31, dinoTopY - 2, 13, 4);
        }

        ctx.save();
        ctx.direction = 'rtl';
        ctx.fillStyle = '#1E293B';
        ctx.font = '700 13px "IBM Plex Sans Arabic", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('لا يوجد اتصال بالإنترنت', midX, dinoBottomY + 20);
        ctx.restore();

        if (btnY >= dinoBottomY + 52) {
          ctx.save();
          ctx.direction = 'ltr';
          ctx.fillStyle = '#64748B';
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('ERR_INTERNET_DISCONNECTED', midX, dinoBottomY + 37);
          ctx.restore();
        }

        const retryBtn = bState.quickLinkRects[0]?.rect;
        if (retryBtn && retryBtn.y + retryBtn.height < rect.y + rect.height - 4) {
          const isRetryHL = isBrowserHL && activeHighlight?.kind === 'browserQuickLink';
          roundedRectPath(ctx, retryBtn.x, retryBtn.y, retryBtn.width, retryBtn.height, 6);
          ctx.fillStyle = isRetryHL ? '#0284C7' : '#0F172A';
          ctx.fill();
          if (isRetryHL) {
            ctx.strokeStyle = '#7DD3FC';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          ctx.save();
          ctx.direction = 'rtl';
          ctx.fillStyle = '#F8FAFC';
          ctx.font = '600 11px "IBM Plex Sans Arabic", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('إعادة الاتصال', retryBtn.x + retryBtn.width * 0.5, retryBtn.y + 17);
          ctx.restore();
        }
      } else if (activeTab.pageKind === 'newtab') {
        // Clean Home Screen: Progressive reveal synced with green loading bar
        const sr = bState.searchBarRect;
        const goR = bState.searchSubmitRect;
        const isSearchHL = isBrowserHL && activeHighlight?.kind === 'browserSearch';
        const isGoHL = isBrowserHL && activeHighlight?.kind === 'browserSearchSubmit';

        if (loadProgress >= 0.16 && sr.width > 30 && sr.y + sr.height < rect.y + rect.height - 6) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, (loadProgress - 0.16) / 0.18);
          roundedRectPath(ctx, sr.x, sr.y, sr.width, sr.height, 8);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = bState.searchFocused || isSearchHL ? '#0284C7' : '#CBD5E1';
          ctx.lineWidth = bState.searchFocused || isSearchHL ? 2 : 1.2;
          ctx.stroke();

          // Magnifier icon
          const mcx = sr.x + 14;
          const mcy = sr.y + sr.height * 0.5 - 1;
          ctx.strokeStyle = bState.searchFocused ? '#0284C7' : '#94A3B8';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(mcx, mcy, 4.2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(mcx + 3, mcy + 3);
          ctx.lineTo(mcx + 6, mcy + 6);
          ctx.stroke();

          const hasClearBtn = bState.searchClearRect.width > 4;
          const clipPadRight = hasClearBtn ? 30 : 8;
          ctx.save();
          ctx.beginPath();
          ctx.rect(sr.x + 25, sr.y, Math.max(20, sr.width - 25 - clipPadRight), sr.height);
          ctx.clip();
          const hasText = bState.searchQuery.length > 0;
          ctx.fillStyle = hasText ? '#0F172A' : '#94A3B8';
          ctx.font = hasText ? '600 11.5px "JetBrains Mono", monospace' : '500 10.5px system-ui, sans-serif';
          ctx.textAlign = 'left';
          const textShown = hasText ? bState.searchQuery : 'Search or place letters';
          ctx.fillText(textShown, sr.x + 26, sr.y + 18);
          if (bState.searchFocused) {
            const caretX = sr.x + 26 + (hasText ? ctx.measureText(bState.searchQuery).width + 1 : 0);
            if (Math.sin(time * 8) >= -0.2) {
              ctx.fillStyle = '#0284C7';
              ctx.fillRect(caretX, sr.y + 7, 1.5, 14);
            }
          }
          ctx.restore();

          if (hasClearBtn) {
            const cr = bState.searchClearRect;
            const isClearHL = isBrowserHL && activeHighlight?.kind === 'browserSearchClear';
            ctx.save();
            roundedRectPath(ctx, cr.x, cr.y, cr.width, cr.height, 4);
            ctx.fillStyle = isClearHL ? '#FEE2E2' : '#F1F5F9';
            ctx.fill();
            if (isClearHL) {
              ctx.strokeStyle = '#EF4444';
              ctx.lineWidth = 1.4;
              ctx.stroke();
            }
            const cx = cr.x + cr.width * 0.5;
            const cy = cr.y + cr.height * 0.5;
            ctx.strokeStyle = isClearHL ? '#DC2626' : '#64748B';
            ctx.lineWidth = 1.6;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(cx - 3.5, cy - 3.5);
            ctx.lineTo(cx + 3.5, cy + 3.5);
            ctx.moveTo(cx + 3.5, cy - 3.5);
            ctx.lineTo(cx - 3.5, cy + 3.5);
            ctx.stroke();
            ctx.restore();
          }

          if (isSearchHL && player?.hasLetter && sr.width > 120) {
            ctx.save();
            const badgeX = hasClearBtn ? sr.x + sr.width - 76 : sr.x + sr.width - 54;
            roundedRectPath(ctx, badgeX, sr.y + 5, 48, 18, 5);
            ctx.fillStyle = '#E0F2FE';
            ctx.fill();
            ctx.fillStyle = '#0369A1';
            ctx.font = '700 8.5px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Place [E]', badgeX + 24, sr.y + 17);
            ctx.restore();
          }

          if (goR.width > 20) {
            roundedRectPath(ctx, goR.x, goR.y, goR.width, goR.height, 8);
            ctx.fillStyle = isGoHL ? '#0284C7' : bState.searchQuery.trim() ? '#0F172A' : '#334155';
            ctx.fill();
            if (isGoHL) {
              ctx.strokeStyle = '#7DD3FC';
              ctx.lineWidth = 1.8;
              ctx.stroke();
            }
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '600 11px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('go', goR.x + goR.width * 0.5, goR.y + 17.5);
          }

          if (bState.searchFeedback && viewH > 95) {
            ctx.fillStyle = '#0369A1';
            ctx.font = '500 9.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(
              bState.searchFeedback,
              rect.x + rect.width * 0.5,
              sr.y + sr.height + 11
            );
          }
          ctx.restore();
        }

        // Row of shortcuts below Search bar: all shortcuts reveal together as a unified group after Search bar
        const shortcutsRevealT = 0.42;
        if (loadProgress >= shortcutsRevealT) {
          const shortcutsAlpha = Math.min(1, (loadProgress - shortcutsRevealT) / 0.18);
          for (let qIdx = 0; qIdx < bState.quickLinkRects.length; qIdx++) {
            const ql = bState.quickLinkRects[qIdx];
            if (ql.rect.y + ql.rect.height > rect.y + rect.height - 4) continue;
            const slotIdx = ql.slotIndex ?? qIdx;
            const isCardHL =
              isBrowserHL &&
              activeHighlight?.kind === 'browserQuickLink' &&
              activeHighlight.browserShortcutIndex === slotIdx;
            const isSelected = bState.selectedShortcutIndex === slotIdx;

            ctx.save();
            ctx.globalAlpha = shortcutsAlpha;
            roundedRectPath(ctx, ql.rect.x, ql.rect.y, ql.rect.width, ql.rect.height, 6);
            ctx.fillStyle = isCardHL ? '#F0F9FF' : isSelected ? '#EFF6FF' : '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = isCardHL ? '#0284C7' : isSelected ? '#38BDF8' : '#CBD5E1';
            ctx.lineWidth = isCardHL ? 2 : 1.2;
            ctx.stroke();

            ctx.save();
            ctx.beginPath();
            ctx.rect(ql.rect.x + 4, ql.rect.y + 2, Math.max(12, ql.rect.width - 8), ql.rect.height - 4);
            ctx.clip();

            if (slotIdx === 0) {
              // Amazing Store shortcut with crisp recognizable Store icon next to label
              const iconBoxSize = 18;
              const labelTxt = ql.label ?? 'Amazing Store';
              ctx.font = '700 10.5px system-ui, sans-serif';
              const textW = ctx.measureText(labelTxt).width;
              const totalW = iconBoxSize + 6 + textW;
              const startX = ql.rect.x + Math.max(6, (ql.rect.width - totalW) * 0.5);
              const iconY = ql.rect.y + (ql.rect.height - iconBoxSize) * 0.5;
              roundedRectPath(ctx, startX, iconY, iconBoxSize, iconBoxSize, 4);
              ctx.fillStyle = '#ECFDF5';
              ctx.fill();
              ctx.strokeStyle = '#10B981';
              ctx.lineWidth = 1.05;
              ctx.stroke();
              drawAmazingStoreIcon(
                ctx,
                startX + iconBoxSize * 0.5,
                iconY + iconBoxSize * 0.5,
                14
              );
              ctx.fillStyle = isCardHL ? '#0369A1' : '#0F172A';
              ctx.textAlign = 'left';
              ctx.fillText(labelTxt, startX + iconBoxSize + 6, ql.rect.y + ql.rect.height * 0.5 + 3.5);
            } else {
              ctx.fillStyle = isCardHL ? '#0369A1' : '#334155';
              ctx.font = '600 10.5px system-ui, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(
                ql.label ?? '<New shortcut >',
                ql.rect.x + ql.rect.width * 0.5,
                ql.rect.y + ql.rect.height * 0.5 + 3.5
              );
            }
            ctx.restore();
            ctx.restore();
          }
        }
      } else if (activeTab.pageKind === 'content') {
        // Amazing Store Page: Progressive reveal synced with green loading bar
        const animTime =
          time > 0 ? time : Math.max(0, bState.refreshDuration - bState.refreshTimer);
        const cardR = bState.contentCardRect;
        const adR = bState.adBannerRect;
        const leftX = cardR.width > 10 ? cardR.x : padX;
        const leftY = cardR.width > 10 ? cardR.y : viewY + 6;
        const leftW = cardR.width > 10 ? cardR.width : Math.max(80, contentW);
        const leftH = cardR.height > 10 ? cardR.height : Math.max(46, viewH - 14);

        if (loadProgress >= 0.02 && leftH >= 36 && leftW >= 60) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(leftX, leftY, leftW, leftH);
          ctx.clip();

          // Left Main Container Card
          roundedRectPath(ctx, leftX, leftY, leftW, leftH, 6);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = '#E2E8F0';
          ctx.lineWidth = 1;
          ctx.stroke();

          const isLargeLeft = leftW >= 460 && leftH >= 240;
          const warnR = bState.warningBoxRect;
          const hasFixedWarn = warnR.width >= 30 && warnR.height >= 16;

          // Scrollable Product Viewport spans full column beneath the floating overlay WARNING banner
          ctx.save();
          ctx.beginPath();
          ctx.rect(leftX + 1, leftY + 1, Math.max(0, leftW - 2), Math.max(20, leftH - 2));
          ctx.clip();

          // 1. Product Boxes Column (Brushes, Antivirus, < soon >) or shimmer placeholders while loading
          for (let boxIdx = 0; boxIdx < bState.productBoxes.length; boxIdx++) {
            const box = bState.productBoxes[boxIdx];
            const br = box.rect;
            if (br.y + br.height < leftY - 8 || br.y > leftY + leftH + 8) continue;

            if (loadProgress < box.revealThreshold) {
              drawShimmerPlaceholder(ctx, br, 7, animTime, boxIdx * 0.14);
              continue;
            }

            ctx.save();
            ctx.globalAlpha = Math.min(1, (loadProgress - box.revealThreshold) / 0.14);
            roundedRectPath(ctx, br.x, br.y, br.width, br.height, 7);

            if (box.kind === 'soon') {
              ctx.fillStyle = '#F8FAFC';
              ctx.fill();
              ctx.setLineDash([4, 3]);
              ctx.strokeStyle = '#CBD5E1';
              ctx.lineWidth = 1.2;
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.restore();
              continue;
            }

            ctx.fillStyle = box.kind === 'antivirus' && bState.antivirusProtected ? '#F0FDF4' : '#F8FAFC';
            ctx.fill();
            ctx.strokeStyle =
              box.kind === 'antivirus' && bState.antivirusProtected ? '#86EFAC' : '#CBD5E1';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            if (box.kind === 'brushes') {
              // Brushes box interior illustration: cup/holder with 3 colorful paintbrushes
              if (box.cupArea) {
                const { cx: cupCx, cy: cupCy, scale: cupScale } = box.cupArea;
                ctx.save();
                ctx.translate(cupCx, cupCy);
                ctx.scale(cupScale, cupScale);

                ctx.fillStyle = '#EFF6FF';
                ctx.beginPath();
                ctx.arc(0, -2, 26, 0, Math.PI * 2);
                ctx.fill();

                const cupBrushes = [
                  { angle: -0.34, x: -7, handle: '#2563EB', tip: '#38BDF8', h: 28 },
                  { angle: 0.04, x: 0, handle: '#D97706', tip: '#F59E0B', h: 31 },
                  { angle: 0.36, x: 7, handle: '#DC2626', tip: '#FB7185', h: 27 },
                ];
                for (const brItem of cupBrushes) {
                  ctx.save();
                  ctx.translate(brItem.x, 4);
                  ctx.rotate(brItem.angle);
                  ctx.fillStyle = brItem.handle;
                  ctx.fillRect(-2.1, -brItem.h, 4.2, brItem.h);
                  ctx.fillStyle = '#CBD5E1';
                  ctx.fillRect(-2.3, -brItem.h - 5, 4.6, 5);
                  ctx.fillStyle = brItem.tip;
                  ctx.beginPath();
                  ctx.moveTo(-2.5, -brItem.h - 5);
                  ctx.quadraticCurveTo(-3.2, -brItem.h - 11, 0, -brItem.h - 14);
                  ctx.quadraticCurveTo(3.2, -brItem.h - 11, 2.5, -brItem.h - 5);
                  ctx.closePath();
                  ctx.fill();
                  ctx.restore();
                }

                ctx.beginPath();
                ctx.moveTo(-14, -2);
                ctx.lineTo(14, -2);
                ctx.lineTo(10.5, 21);
                ctx.lineTo(-10.5, 21);
                ctx.closePath();
                ctx.fillStyle = '#334155';
                ctx.fill();
                ctx.strokeStyle = '#0F172A';
                ctx.lineWidth = 1.4;
                ctx.stroke();

                roundedRectPath(ctx, -15.5, -4.5, 31, 5, 2.5);
                ctx.fillStyle = '#64748B';
                ctx.fill();
                ctx.strokeStyle = '#0F172A';
                ctx.lineWidth = 1.1;
                ctx.stroke();
                ctx.restore();
              }

              // Download button inside Brushes product box
              if (box.buttonRect) {
                const btnR = box.buttonRect;
                const isThisDownloading =
                  bState.adDownloadActive && bState.downloadSource === 'brushes';
                roundedRectPath(ctx, btnR.x, btnR.y, btnR.width, btnR.height, 5);
                ctx.fillStyle = isThisDownloading
                  ? '#0284C7'
                  : bState.brushPackDownloaded
                    ? '#059669'
                    : '#10B981';
                ctx.fill();
                ctx.fillStyle = '#FFFFFF';
                ctx.font = `700 ${isLargeLeft ? 11.5 : 9}px system-ui, sans-serif`;
                ctx.textAlign = 'center';
                ctx.fillText(
                  isThisDownloading
                    ? 'Downloading...'
                    : bState.brushPackDownloaded
                      ? 'Downloaded'
                      : 'Download',
                  btnR.x + btnR.width * 0.5,
                  btnR.y + btnR.height * 0.5 + (isLargeLeft ? 4 : 3)
                );
              }
            } else if (box.kind === 'antivirus') {
              const avPad = isLargeLeft ? 18 : 10;
              const shieldCx = br.x + br.width - avPad - (isLargeLeft ? 42 : 18);
              const shieldCy = br.y + (isLargeLeft ? br.height * 0.44 : avPad + 16);
              const shieldScale = isLargeLeft ? 2.25 : 1.05;
              drawAntivirusShieldIcon(ctx, shieldCx, shieldCy, shieldScale, bState.antivirusProtected);

              if (box.buttonRect) {
                const btnR = box.buttonRect;
                const isThisDownloading =
                  bState.adDownloadActive && bState.downloadSource === 'antivirus';
                roundedRectPath(ctx, btnR.x, btnR.y, btnR.width, btnR.height, 5);
                ctx.fillStyle = isThisDownloading
                  ? '#0284C7'
                  : bState.antivirusProtected
                    ? '#059669'
                    : '#0F172A';
                ctx.fill();
                ctx.fillStyle = '#FFFFFF';
                ctx.font = `700 ${isLargeLeft ? 12 : 9}px system-ui, sans-serif`;
                ctx.textAlign = 'center';
                ctx.fillText(
                  isThisDownloading
                    ? 'Downloading...'
                    : bState.antivirusProtected
                      ? 'Active'
                      : 'Download',
                  btnR.x + btnR.width * 0.5,
                  btnR.y + btnR.height * 0.5 + (isLargeLeft ? 4 : 3)
                );
              }
            }
            ctx.restore();
          }

          // 2. Progressive text rendering ON TOP of product box backgrounds (synced with invisible walkable lines)
          for (const entry of bState.contentTextLines) {
            if (loadProgress < entry.revealThreshold) continue;
            if (entry.baselineY < leftY - 12 || entry.baselineY > leftY + leftH + 16) continue;
            ctx.save();
            ctx.globalAlpha = Math.min(1, (loadProgress - entry.revealThreshold) / 0.14);
            ctx.fillStyle = entry.color;
            ctx.font = entry.font;
            ctx.textAlign = 'left';
            const measuredW = ctx.measureText(entry.text).width;
            if (measuredW > 4) {
              entry.width = measuredW;
            }
            if (entry.centeredAtX !== undefined) {
              entry.x = entry.centeredAtX - entry.width * 0.5;
            }
            ctx.fillText(entry.text, entry.x, entry.baselineY);
            if (entry.subNote) {
              ctx.fillStyle = entry.subNote.color;
              ctx.font = entry.subNote.font;
              ctx.fillText(
                entry.subNote.text,
                entry.x + (measuredW > 4 ? measuredW : entry.width) + entry.subNote.offsetX,
                entry.baselineY
              );
            }
            ctx.restore();
          }

          // 3. Secret pickable paintbrush icon right next to large "NEW" header (ZERO glow/hint)
          const brushR = bState.secretBrush.dockRect;
          if (
            loadProgress >= 0.22 &&
            brushR.width > 8 &&
            brushR.height > 8 &&
            brushR.y + brushR.height >= leftY &&
            brushR.y <= leftY + leftH
          ) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, (loadProgress - 0.22) / 0.14);
            const isDocked = bState.secretBrush.status === 'docked';
            drawPaintbrushVector(
              ctx,
              brushR.x + brushR.width * 0.5,
              brushR.y + brushR.height * 0.5,
              -0.65,
              bState.secretBrush.scale || 1,
              !isDocked
            );
            ctx.restore();
          }

          ctx.restore();

          // 4. Compact, centered bold red "WARNING !" banner as true floating lower overlay (no white mask, no ghost box)
          const wb = bState.warningBanner;
          const isDockedOverlayVisible = wb.status === 'docked';
          if (hasFixedWarn && isDockedOverlayVisible) {
            if (loadProgress < 0.84) {
              drawShimmerPlaceholder(ctx, warnR, 6, animTime, 0.42);
            } else {
              const warnAlpha = Math.min(1, (loadProgress - 0.84) / 0.14);
              const isDockDismissHL =
                isBrowserHL &&
                activeHighlight?.kind === 'warningDismiss' &&
                activeHighlight.warningDismissSource === 'dock';
              drawWarningBannerGraphic(
                ctx,
                warnR.x + warnR.width * 0.5 + (wb.pullVisualX ?? 0),
                warnR.y + warnR.height * 0.5 + (wb.pullVisualY ?? 0),
                warnR.width,
                warnR.height,
                wb.pullVisualAngle ?? 0,
                warnAlpha,
                wb.triangleDetached,
                false,
                isDockDismissHL
              );
            }
          }

          ctx.restore();
        }

        // Right Tall Sidebar Ad Box (shimmer until reveal threshold 0.68, before final Warning banner)
        if (
          adR.width > 30 &&
          adR.height > 20 &&
          adR.y + adR.height <= rect.y + rect.height - 4
        ) {
          if (loadProgress < 0.68) {
            drawShimmerPlaceholder(ctx, adR, 7, animTime, 0.55);
          } else {
            const isAdHL = isBrowserHL && activeHighlight?.kind === 'browserAd';
            const isPressed = bState.adPressTimer > 0;
            const pressOffsetY = isPressed ? 2 : 0;
            const ax = adR.x;
            const ay = adR.y + pressOffsetY;

            ctx.save();
            ctx.globalAlpha = Math.min(1, (loadProgress - 0.68) / 0.14);

          if (!isPressed) {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
            roundedRectPath(ctx, ax + 1, ay + 2.5, adR.width, adR.height, 7);
            ctx.fill();
          }

          // Distinct cosmic indigo-slate background color (clearly distinct from light browser body)
          roundedRectPath(ctx, ax, ay, adR.width, adR.height, 7);
          const adGrad = ctx.createLinearGradient(ax, ay, ax, ay + adR.height);
          if (isPressed) {
            adGrad.addColorStop(0, '#312E81');
            adGrad.addColorStop(1, '#1E1B4B');
          } else {
            adGrad.addColorStop(0, '#1E1B4B');
            adGrad.addColorStop(0.55, '#172554');
            adGrad.addColorStop(1, '#0F172A');
          }
          ctx.fillStyle = adGrad;
          ctx.fill();
          ctx.strokeStyle = isPressed ? '#F59E0B' : isAdHL ? '#FACC15' : '#4F46E5';
          ctx.lineWidth = isPressed || isAdHL ? 2 : 1.4;
          ctx.stroke();

          ctx.save();
          ctx.beginPath();
          ctx.rect(ax + 3, ay + 3, adR.width - 6, adR.height - 6);
          ctx.clip();

          const isLargeAd = adR.width >= 200 && adR.height >= 240;

          // Proportional vertical layout inside Ad:
          // [Super-powered stick figure] -> ["Superfigure is real"] -> [Download Now button] -> [Persuasive details]
          const topPad = isLargeAd ? 26 : 18;
          const botPad = isLargeAd ? 14 : 6;
          const innerH = Math.max(24, adR.height - topPad - botPad);
          const headFontSize = isLargeAd ? 20 : adR.height >= 140 ? 11.5 : 9.5;
          const ctaH = isLargeAd ? 38 : adR.height >= 135 ? 22 : 17;
          const detailSize = isLargeAd ? 12.5 : 8;
          const hasDetails = adR.height >= 130;
          const detailsH = hasDetails ? (isLargeAd ? 84 : 34) : 0;
          const rawFigAreaH = Math.max(
            24,
            innerH - headFontSize - ctaH - detailsH - (isLargeAd ? 48 : 10)
          );
          const figAreaH = isLargeAd ? Math.min(200, rawFigAreaH) : rawFigAreaH;
          const totalStackH =
            figAreaH +
            (isLargeAd ? 16 : 4) +
            headFontSize +
            (isLargeAd ? 14 : 5) +
            ctaH +
            (hasDetails ? (isLargeAd ? 18 : 8) + detailsH : 0);
          const stackTopY =
            ay + topPad + (isLargeAd ? Math.max(0, (innerH - totalStackH) * 0.42) : 0);

          // 1. Super-powered Stick-Figure Graphic with aura & laser beam
          const figScale = Math.max(0.45, Math.min(isLargeAd ? 2.55 : 0.95, figAreaH / 54));
          const figCx = ax + adR.width * 0.5 - (isLargeAd ? 14 : 6);
          const figCy = stackTopY + figAreaH * 0.54;

          // Subtle radial energy glow centered behind super-powered stick figure
          const glow = ctx.createRadialGradient(
            ax + adR.width * 0.5,
            figCy,
            4,
            ax + adR.width * 0.5,
            figCy,
            adR.width * 0.72
          );
          glow.addColorStop(0, 'rgba(250, 204, 21, 0.28)');
          glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
          ctx.fillStyle = glow;
          ctx.fillRect(ax + 2, ay + 2, adR.width - 4, adR.height - 4);

          // Top-right ONLY: small "ad" badge + "×" mark (top "icon" header bar completely removed!)
          const closeMarkX = ax + adR.width - (isLargeAd ? 13 : 10);
          const closeMidY = ay + (isLargeAd ? 14 : 11);
          const adTagW = isLargeAd ? 22 : 18;
          const adTagH = isLargeAd ? 13 : 11;
          const adTagX = closeMarkX - adTagW - 7;
          roundedRectPath(ctx, adTagX, closeMidY - adTagH * 0.5, adTagW, adTagH, 3);
          ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
          ctx.fill();
          ctx.fillStyle = '#E2E8F0';
          ctx.font = `700 ${isLargeAd ? 8.5 : 7}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText('ad', adTagX + adTagW * 0.5, closeMidY + (isLargeAd ? 3 : 2.5));

          ctx.strokeStyle = '#94A3B8';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(closeMarkX - 3, closeMidY - 3);
          ctx.lineTo(closeMarkX + 3, closeMidY + 3);
          ctx.moveTo(closeMarkX + 3, closeMidY - 3);
          ctx.lineTo(closeMarkX - 3, closeMidY + 3);
          ctx.stroke();

          ctx.save();
          ctx.translate(figCx, figCy);
          ctx.scale(figScale, figScale);

          // Golden energy aura rings
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(0, -2, 20, 26, 0, 0, Math.PI * 2);
          ctx.stroke();

          // Laser beam shooting from glowing eyes/hand to the right
          const laserGrad = ctx.createLinearGradient(6, -18, 42, -14);
          laserGrad.addColorStop(0, '#FEF08A');
          laserGrad.addColorStop(0.35, '#38BDF8');
          laserGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.strokeStyle = laserGrad;
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(4, -20);
          ctx.lineTo(38, -14);
          ctx.stroke();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(4, -20);
          ctx.lineTo(30, -15.5);
          ctx.stroke();

          // Super-powered golden-amber stick figure silhouette
          ctx.strokeStyle = '#FACC15';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(0, -20, 6.2, 0, Math.PI * 2);
          ctx.fillStyle = '#F59E0B';
          ctx.fill();
          ctx.stroke();
          // Glowing eye speck
          ctx.fillStyle = '#38BDF8';
          ctx.beginPath();
          ctx.arc(3, -20.5, 1.6, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#FDBA74';
          ctx.lineWidth = 3.1;
          ctx.beginPath();
          // Spine
          ctx.moveTo(0, -13.5);
          ctx.lineTo(-1, 3);
          // Raised power fist & forward laser arm
          ctx.moveTo(0, -10);
          ctx.lineTo(-10, -15);
          ctx.lineTo(-13, -24);
          ctx.moveTo(0, -10);
          ctx.lineTo(12, -12);
          ctx.lineTo(20, -12);
          // Hovering heroic legs
          ctx.moveTo(-1, 3);
          ctx.lineTo(-8, 13);
          ctx.lineTo(-11, 21);
          ctx.moveTo(-1, 3);
          ctx.lineTo(7, 11);
          ctx.lineTo(4, 20);
          ctx.stroke();
          ctx.restore();

          // 2. Headline: "Superfigure is real"
          const headlineY = stackTopY + figAreaH + (isLargeAd ? 16 : 4) + headFontSize * 0.78;
          ctx.fillStyle = '#FDE047';
          ctx.font = `800 ${headFontSize}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText('Superfigure is real', ax + adR.width * 0.5, headlineY);

          // 3. Dashed-border "Download Now" button directly below headline
          const ctaPadX = isLargeAd ? 16 : 8;
          const ctaW = Math.max(40, adR.width - ctaPadX * 2);
          const ctaX = ax + ctaPadX;
          const ctaY = headlineY + (isLargeAd ? 14 : 6);
          if (adR.height >= 44) {
            roundedRectPath(ctx, ctaX, ctaY, ctaW, ctaH, 5);
            ctx.fillStyle = isPressed ? '#CA8A04' : isAdHL ? '#FACC15' : '#FDE047';
            ctx.fill();

            ctx.save();
            ctx.setLineDash(isLargeAd ? [6, 4] : [4, 3]);
            ctx.strokeStyle = isPressed ? '#991B1B' : '#0F172A';
            ctx.lineWidth = isLargeAd ? 2 : 1.5;
            roundedRectPath(ctx, ctaX, ctaY, ctaW, ctaH, 5);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();

            ctx.fillStyle = '#0F172A';
            ctx.font = `800 ${isLargeAd ? 13 : 9.5}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(
              bState.adDownloadActive ? 'Downloading...' : 'Download Now',
              ctaX + ctaW * 0.5,
              ctaY + ctaH * 0.5 + (isLargeAd ? 4.5 : 3.2)
            );
          }

          // 4. Persuasive details BELOW button
          if (hasDetails) {
            const detailStartY = ctaY + ctaH + (isLargeAd ? 16 : 9);
            ctx.fillStyle = '#C7D2FE';
            ctx.font = `500 ${detailSize}px system-ui, sans-serif`;
            drawWrappedText(
              ctx,
              isLargeAd
                ? 'Unlock max powers, laser vision, infinite energy & everything you ever dreamed of!'
                : 'Unlock max powers, laser abilities & infinite energy!',
              ax + adR.width * 0.5,
              detailStartY,
              Math.max(40, adR.width - (isLargeAd ? 24 : 14)),
              detailSize + (isLargeAd ? 5 : 3),
              isLargeAd ? 4 : 3,
              'center'
            );
          }

            ctx.restore();
            ctx.restore();
          }
        }

        // Far-Right Vertical Scrollbar with Up/Down buttons and proportional draggable thumb
        const sb = bState.scrollbar;
        if (loadProgress >= 0.12 && sb.trackRect.width > 4 && sb.trackRect.height > 10) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, (loadProgress - 0.12) / 0.14);
          // Scrollbar rail background
          ctx.fillStyle = '#F1F5F9';
          ctx.fillRect(
            sb.upButtonRect.x,
            sb.upButtonRect.y,
            sb.upButtonRect.width,
            sb.downButtonRect.y + sb.downButtonRect.height - sb.upButtonRect.y
          );
          ctx.strokeStyle = '#E2E8F0';
          ctx.lineWidth = 1;
          ctx.strokeRect(
            sb.trackRect.x,
            sb.trackRect.y,
            sb.trackRect.width,
            sb.trackRect.height
          );

          // Top Up button (▲)
          const upR = sb.upButtonRect;
          const isUpHL = isBrowserHL && activeHighlight?.kind === 'browserScrollUp';
          roundedRectPath(ctx, upR.x, upR.y, upR.width, upR.height, 3);
          ctx.fillStyle = sb.heldButton === 'up' ? '#94A3B8' : isUpHL ? '#DBEAFE' : '#E2E8F0';
          ctx.fill();
          if (isUpHL) {
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
          ctx.fillStyle = sb.heldButton === 'up' ? '#0F172A' : isUpHL ? '#0284C7' : '#475569';
          ctx.beginPath();
          ctx.moveTo(upR.x + upR.width * 0.5, upR.y + upR.height * 0.3);
          ctx.lineTo(upR.x + upR.width * 0.76, upR.y + upR.height * 0.7);
          ctx.lineTo(upR.x + upR.width * 0.24, upR.y + upR.height * 0.7);
          ctx.closePath();
          ctx.fill();

          // Draggable Thumb
          if (sb.thumbRect.width > 2 && sb.thumbRect.height > 4) {
            roundedRectPath(
              ctx,
              sb.thumbRect.x,
              sb.thumbRect.y,
              sb.thumbRect.width,
              sb.thumbRect.height,
              4
            );
            ctx.fillStyle = sb.draggingThumb ? '#475569' : '#64748B';
            ctx.fill();
          }

          // Bottom Down button (▼)
          const dnR = sb.downButtonRect;
          const isDnHL = isBrowserHL && activeHighlight?.kind === 'browserScrollDown';
          roundedRectPath(ctx, dnR.x, dnR.y, dnR.width, dnR.height, 3);
          ctx.fillStyle = sb.heldButton === 'down' ? '#94A3B8' : isDnHL ? '#DBEAFE' : '#E2E8F0';
          ctx.fill();
          if (isDnHL) {
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
          ctx.fillStyle = sb.heldButton === 'down' ? '#0F172A' : isDnHL ? '#0284C7' : '#475569';
          ctx.beginPath();
          ctx.moveTo(dnR.x + dnR.width * 0.5, dnR.y + dnR.height * 0.7);
          ctx.lineTo(dnR.x + dnR.width * 0.76, dnR.y + dnR.height * 0.3);
          ctx.lineTo(dnR.x + dnR.width * 0.24, dnR.y + dnR.height * 0.3);
          ctx.closePath();
          ctx.fill();

          ctx.restore();
        }
      } else {
        // Search Results page (inline search bar + go button + Back to Home + tailored result cards)
        const sr = bState.searchBarRect;
        const goR = bState.searchSubmitRect;
        const isSearchHL = isBrowserHL && activeHighlight?.kind === 'browserSearch';
        const isGoHL = isBrowserHL && activeHighlight?.kind === 'browserSearchSubmit';
        const searchData = getBrowserSearchResults(bState.searchQuery);

        if (loadProgress >= 0.14 && sr.width > 30) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, (loadProgress - 0.14) / 0.16);
          roundedRectPath(ctx, sr.x, sr.y, sr.width, sr.height, 7);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.strokeStyle = bState.searchFocused || isSearchHL ? '#0284C7' : '#CBD5E1';
          ctx.lineWidth = bState.searchFocused || isSearchHL ? 2 : 1.1;
          ctx.stroke();

          const hasClearBtn = bState.searchClearRect.width > 4;
          const clipPadRight = hasClearBtn ? 28 : 6;
          ctx.save();
          ctx.beginPath();
          ctx.rect(sr.x + 8, sr.y, Math.max(18, sr.width - 8 - clipPadRight), sr.height);
          ctx.clip();
          const hasText = bState.searchQuery.length > 0;
          ctx.fillStyle = hasText ? '#0F172A' : '#94A3B8';
          ctx.font = hasText ? '600 11px "JetBrains Mono", monospace' : '500 10px system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(hasText ? bState.searchQuery : 'Search or place letters', sr.x + 10, sr.y + 17);
          if (bState.searchFocused) {
            const caretX = sr.x + 10 + (hasText ? ctx.measureText(bState.searchQuery).width + 1 : 0);
            if (Math.sin(time * 8) >= -0.2) {
              ctx.fillStyle = '#0284C7';
              ctx.fillRect(caretX, sr.y + 6, 1.5, 13);
            }
          }
          ctx.restore();

          if (hasClearBtn) {
            const cr = bState.searchClearRect;
            const isClearHL = isBrowserHL && activeHighlight?.kind === 'browserSearchClear';
            ctx.save();
            roundedRectPath(ctx, cr.x, cr.y, cr.width, cr.height, 4);
            ctx.fillStyle = isClearHL ? '#FEE2E2' : '#F1F5F9';
            ctx.fill();
            if (isClearHL) {
              ctx.strokeStyle = '#EF4444';
              ctx.lineWidth = 1.4;
              ctx.stroke();
            }
            const cx = cr.x + cr.width * 0.5;
            const cy = cr.y + cr.height * 0.5;
            ctx.strokeStyle = isClearHL ? '#DC2626' : '#64748B';
            ctx.lineWidth = 1.6;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(cx - 3.5, cy - 3.5);
            ctx.lineTo(cx + 3.5, cy + 3.5);
            ctx.moveTo(cx + 3.5, cy - 3.5);
            ctx.lineTo(cx - 3.5, cy + 3.5);
            ctx.stroke();
            ctx.restore();
          }

          if (isSearchHL && player?.hasLetter && sr.width > 110) {
            ctx.save();
            const badgeX = hasClearBtn ? sr.x + sr.width - 74 : sr.x + sr.width - 52;
            roundedRectPath(ctx, badgeX, sr.y + 4, 46, 18, 5);
            ctx.fillStyle = '#E0F2FE';
            ctx.fill();
            ctx.fillStyle = '#0369A1';
            ctx.font = '700 8.5px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Place [E]', badgeX + 23, sr.y + 16);
            ctx.restore();
          }

          if (goR.width > 20) {
            roundedRectPath(ctx, goR.x, goR.y, goR.width, goR.height, 7);
            ctx.fillStyle = isGoHL ? '#0284C7' : '#0F172A';
            ctx.fill();
            if (isGoHL) {
              ctx.strokeStyle = '#7DD3FC';
              ctx.lineWidth = 1.8;
              ctx.stroke();
            }
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '600 10.5px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('go', goR.x + goR.width * 0.5, goR.y + 17);
          }

          for (const pa of bState.pageActionRects) {
            if (pa.id !== 'openHome') continue;
            if (pa.rect.y + pa.rect.height > rect.y + rect.height - 4) continue;
            const isActHL =
              isBrowserHL &&
              activeHighlight?.kind === 'browserPageAction' &&
              activeHighlight.browserActionId === pa.id;
            roundedRectPath(ctx, pa.rect.x, pa.rect.y, pa.rect.width, pa.rect.height, 6);
            ctx.fillStyle = isActHL ? '#0284C7' : '#E2E8F0';
            ctx.fill();
            if (isActHL) {
              ctx.strokeStyle = '#7DD3FC';
              ctx.lineWidth = 1.6;
              ctx.stroke();
            }
            ctx.fillStyle = isActHL ? '#FFFFFF' : '#1E293B';
            ctx.font = '600 9.5px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(pa.label, pa.rect.x + pa.rect.width * 0.5, pa.rect.y + 16.5);
          }
          ctx.restore();
        }

        if (searchData.notFound) {
          if (loadProgress >= 0.22 && viewH > 64) {
            const errTop = viewY + 32;
            const bottomPad = contentW < 240 ? 34 : 8;
            const errH = Math.max(24, viewY + viewH - errTop - bottomPad);
            const colW = Math.min(430, Math.max(80, contentW - 16));
            const colX = padX + Math.max(8, (contentW - colW) * 0.5);

            ctx.save();
            ctx.globalAlpha = Math.min(1, (loadProgress - 0.22) / 0.18);
            ctx.beginPath();
            ctx.rect(padX, errTop, contentW, errH);
            ctx.clip();

            let cursorY = errTop + (errH >= 185 ? 20 : 6);

            // Realistic browser "sad document / unreachable page" icon when height permits
            if (errH >= 122) {
              const ix = colX;
              const iy = cursorY;
              const iw = errH >= 185 ? 24 : 19;
              const ih = errH >= 185 ? 28 : 22;
              const fold = errH >= 185 ? 7 : 5.5;
              ctx.save();
              ctx.fillStyle = '#F8FAFC';
              ctx.strokeStyle = '#64748B';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(ix, iy + 2.5);
              ctx.lineTo(ix, iy + ih - 2.5);
              ctx.quadraticCurveTo(ix, iy + ih, ix + 2.5, iy + ih);
              ctx.lineTo(ix + iw - 2.5, iy + ih);
              ctx.quadraticCurveTo(ix + iw, iy + ih, ix + iw, iy + ih - 2.5);
              ctx.lineTo(ix + iw, iy + fold);
              ctx.lineTo(ix + iw - fold, iy);
              ctx.lineTo(ix + 2.5, iy);
              ctx.quadraticCurveTo(ix, iy, ix, iy + 2.5);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();

              // Folded corner
              ctx.beginPath();
              ctx.moveTo(ix + iw - fold, iy);
              ctx.lineTo(ix + iw - fold, iy + fold);
              ctx.lineTo(ix + iw, iy + fold);
              ctx.stroke();

              // Classic sad browser tab eyes & frown
              ctx.fillStyle = '#64748B';
              ctx.fillRect(ix + iw * 0.27, iy + ih * 0.41, 2, 2.5);
              ctx.fillRect(ix + iw * 0.60, iy + ih * 0.41, 2, 2.5);
              ctx.beginPath();
              ctx.arc(ix + iw * 0.49, iy + ih * 0.77, iw * 0.17, Math.PI * 1.18, Math.PI * 1.82);
              ctx.stroke();
              ctx.restore();

              cursorY += ih + (errH >= 185 ? 12 : 8);
            }

            ctx.textAlign = 'left';
            ctx.fillStyle = '#1E293B';
            ctx.font = '700 13px system-ui, sans-serif';
            ctx.fillText("This site can't be reached", colX, cursorY + 11);
            cursorY += 19;

            const displayQuery =
              searchData.query.length > 26
                ? `${searchData.query.slice(0, 26)}…`
                : searchData.query;
            ctx.fillStyle = '#475569';
            ctx.font = '400 10.2px system-ui, sans-serif';
            ctx.fillText(
              `No site or page matched "${displayQuery}" — check if there is a typo.`,
              colX,
              cursorY + 9
            );
            cursorY += 15;

            if (errH >= 96 && searchData.domainSlug) {
              ctx.fillStyle = '#64748B';
              ctx.font = '500 9.2px "JetBrains Mono", monospace';
              ctx.fillText(
                `${searchData.domainSlug}'s server IP address could not be found.`,
                colX,
                cursorY + 8
              );
              cursorY += 16;
            }

            if (errH >= 142) {
              ctx.fillStyle = '#475569';
              ctx.font = '500 9.4px system-ui, sans-serif';
              ctx.fillText('Try:', colX, cursorY + 8);
              cursorY += 13;
              ctx.font = '400 9.2px system-ui, sans-serif';
              ctx.fillText('• Checking the spelling or clearing the search bar', colX + 6, cursorY + 8);
              cursorY += 12.5;
              ctx.fillText('• Searching "Freedom" to open available results', colX + 6, cursorY + 8);
              cursorY += 16;
            }

            ctx.fillStyle = '#64748B';
            ctx.font = '600 9px "JetBrains Mono", monospace';
            ctx.fillText(searchData.errorCode ?? 'ERR_NAME_NOT_RESOLVED', colX, cursorY + 8);

            ctx.restore();
          }
        } else {
          if (loadProgress >= 0.22 && viewH > 64) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, (loadProgress - 0.22) / 0.16);
            ctx.beginPath();
            ctx.rect(padX, viewY + 30, contentW, 22);
            ctx.clip();
            ctx.fillStyle = '#0F172A';
            ctx.font = '700 11.5px system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(searchData.headline, padX + 2, viewY + 44);

            if (contentW >= 320) {
              ctx.fillStyle = '#64748B';
              ctx.font = '500 9.5px "JetBrains Mono", monospace';
              ctx.textAlign = 'right';
              ctx.fillText(searchData.summary, padX + contentW - 2, viewY + 44);
            }
            ctx.restore();
          }

          if (loadProgress >= 0.34) {
            const listTop = viewY + 54;
            const cardGap = 6;
            const availListH = Math.max(0, viewY + viewH - listTop - 4);
            const maxCards = viewH >= 245 ? 3 : 2;
            const cardH = Math.min(
              54,
              Math.max(42, Math.floor((availListH - cardGap * (maxCards - 1)) / maxCards))
            );

            ctx.save();
            ctx.globalAlpha = Math.min(1, (loadProgress - 0.34) / 0.18);
            for (let i = 0; i < Math.min(maxCards, searchData.results.length); i++) {
              const item = searchData.results[i];
              const cardY = listTop + i * (cardH + cardGap);
              if (cardY + cardH > viewY + viewH - 2) break;

              const isStoreHL =
                item.targetPageKind === 'content' &&
                isBrowserHL &&
                activeHighlight?.kind === 'browserPageAction' &&
                activeHighlight.browserActionId === 'openStore';

              roundedRectPath(ctx, padX, cardY, contentW, cardH, 7);
              ctx.fillStyle = isStoreHL ? '#F0F9FF' : '#FFFFFF';
              ctx.fill();
              ctx.strokeStyle = isStoreHL ? '#0284C7' : '#CBD5E1';
              ctx.lineWidth = isStoreHL ? 1.8 : 1;
              ctx.stroke();

              ctx.fillStyle = item.accent;
              ctx.fillRect(padX + 6, cardY + 7, 3.5, Math.max(16, cardH - 14));

              ctx.save();
              ctx.beginPath();
              ctx.rect(padX + 14, cardY + 2, Math.max(40, contentW - 88), cardH - 4);
              ctx.clip();
              ctx.textAlign = 'left';
              ctx.fillStyle = '#0F172A';
              ctx.font = '700 11px system-ui, sans-serif';
              ctx.fillText(item.title, padX + 15, cardY + 16);

              ctx.fillStyle = '#0369A1';
              ctx.font = '500 8.5px "JetBrains Mono", monospace';
              ctx.fillText(item.domain, padX + 15, cardY + 28);

              if (cardH >= 46) {
                ctx.fillStyle = '#475569';
                ctx.font = '400 9.2px system-ui, sans-serif';
                ctx.fillText(item.snippet, padX + 15, cardY + 41);
              }
              ctx.restore();

              if (item.badge && contentW >= 220) {
                const badgeW = item.targetPageKind === 'content' ? 68 : 56;
                const badgeX = padX + contentW - badgeW - 8;
                const badgeY = cardY + 8;
                roundedRectPath(ctx, badgeX, badgeY, badgeW, 18, 5);
                ctx.fillStyle =
                  item.targetPageKind === 'content'
                    ? isStoreHL
                      ? '#0284C7'
                      : '#0F172A'
                    : '#F1F5F9';
                ctx.fill();
                ctx.fillStyle = item.targetPageKind === 'content' ? '#FFFFFF' : '#334155';
                ctx.font = '600 8.5px system-ui, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(item.badge, badgeX + badgeW * 0.5, badgeY + 12);
              }
            }
            ctx.restore();
          }
        }
      }

      // Clicked toolbar icon popover (or automatic live download notification when no popover is open)
      if (bState.activeToolbarPopup) {
        const anchorR =
          bState.activeToolbarPopup === 'extensions'
            ? extR
            : bState.activeToolbarPopup === 'downloads'
              ? dlR
              : profR;
        if (anchorR.width > 8) {
          const popW = Math.min(184, Math.max(136, rect.width * 0.34));
          const popH = bState.activeToolbarPopup === 'downloads' && bState.adDownloadActive ? 54 : 54;
          const popX = Math.max(
            rect.x + 8,
            Math.min(rect.x + rect.width - popW - 10, anchorR.x + anchorR.width - popW + 8)
          );
          const popY = anchorR.y + anchorR.height + 6;
          if (popY + popH < rect.y + rect.height - 4) {
            ctx.save();
            ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
            roundedRectPath(ctx, popX + 1, popY + 3, popW, popH, 7);
            ctx.fill();

            roundedRectPath(ctx, popX, popY, popW, popH, 7);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = '#CBD5E1';
            ctx.lineWidth = 1.2;
            ctx.stroke();

            ctx.textAlign = 'left';
            if (bState.activeToolbarPopup === 'extensions') {
              ctx.fillStyle = '#0F172A';
              ctx.font = '700 10px system-ui, sans-serif';
              ctx.fillText('Extensions', popX + 10, popY + 17);
              ctx.fillStyle = bState.antivirusProtected ? '#059669' : '#64748B';
              ctx.font = '500 9.5px system-ui, sans-serif';
              ctx.fillText(
                bState.antivirusProtected ? 'StickGuard Shield: Enabled' : 'No active extensions',
                popX + 10,
                popY + 36
              );
            } else if (bState.activeToolbarPopup === 'downloads') {
              ctx.fillStyle = '#0F172A';
              ctx.font = '700 10px system-ui, sans-serif';
              ctx.fillText(
                bState.adDownloadActive ? 'Downloading...' : 'Downloads',
                popX + 10,
                popY + 17
              );
              ctx.fillStyle = '#475569';
              ctx.font = '500 9px "JetBrains Mono", monospace';
              ctx.fillText(
                bState.adDownloadActive ||
                  bState.adDownloadComplete ||
                  bState.brushPackDownloaded ||
                  bState.antivirusProtected
                  ? bState.downloadItemLabel || 'patch_pack.exe'
                  : 'No recent downloads',
                popX + 10,
                popY + 36
              );
            } else {
              ctx.fillStyle = '#0F172A';
              ctx.font = '700 10px system-ui, sans-serif';
              ctx.fillText('StickOS Profile', popX + 10, popY + 17);
              ctx.fillStyle = '#475569';
              ctx.font = '500 9.5px system-ui, sans-serif';
              ctx.fillText('Creator Account — Signed in', popX + 10, popY + 36);
            }
            ctx.restore();
          }
        }
      } else if (bState.adDownloadActive && dlR.width > 8) {
        const popW = Math.min(182, Math.max(132, rect.width * 0.34));
        const popH = 44;
        const popX = Math.max(rect.x + 8, Math.min(rect.x + rect.width - popW - 10, dlR.x + dlR.width - popW + 22));
        const popY = dlR.y + dlR.height + 6;
        if (popY + popH < rect.y + rect.height - 4) {
          ctx.save();
          ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
          roundedRectPath(ctx, popX + 1, popY + 3, popW, popH, 7);
          ctx.fill();

          roundedRectPath(ctx, popX, popY, popW, popH, 7);
          ctx.fillStyle = '#0F172A';
          ctx.fill();
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 1.3;
          ctx.stroke();

          ctx.fillStyle = '#38BDF8';
          ctx.beginPath();
          ctx.arc(popX + 12, popY + 13, 3.2, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#E2E8F0';
          ctx.font = '700 9.5px system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText('Downloading...', popX + 20, popY + 16);

          ctx.fillStyle = '#93C5FD';
          ctx.font = '600 9.5px "JetBrains Mono", monospace';
          ctx.fillText(bState.downloadItemLabel || 'patch_pack.exe', popX + 10, popY + 29);

          const trackW = popW - 20;
          ctx.fillStyle = '#1E293B';
          roundedRectPath(ctx, popX + 10, popY + 34, trackW, 4, 2);
          ctx.fill();
          const fillW = Math.max(4, trackW * Math.max(0, Math.min(1, bState.adDownloadProgress)));
          ctx.fillStyle = '#2563EB';
          roundedRectPath(ctx, popX + 10, popY + 34, fillW, 4, 2);
          ctx.fill();
          ctx.restore();
        }
      } else if ((bState.downloadNoticeTimer ?? 0) > 0 && dlR.width > 8) {
        const noticeAlpha = Math.min(1, (bState.downloadNoticeTimer ?? 0) / 0.35);
        const popW = Math.min(184, Math.max(136, rect.width * 0.34));
        const popH = 42;
        const popX = Math.max(
          rect.x + 8,
          Math.min(rect.x + rect.width - popW - 10, dlR.x + dlR.width - popW + 22)
        );
        const popY = dlR.y + dlR.height + 6;
        if (popY + popH < rect.y + rect.height - 4) {
          ctx.save();
          ctx.globalAlpha = noticeAlpha;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
          roundedRectPath(ctx, popX + 1, popY + 3, popW, popH, 7);
          ctx.fill();

          roundedRectPath(ctx, popX, popY, popW, popH, 7);
          ctx.fillStyle = '#0F172A';
          ctx.fill();
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 1.4;
          ctx.stroke();

          ctx.fillStyle = '#F59E0B';
          ctx.beginPath();
          ctx.arc(popX + 12, popY + 13.5, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0F172A';
          ctx.font = '800 7.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('!', popX + 12, popY + 16);

          ctx.fillStyle = '#FEF3C7';
          ctx.font = '700 9.5px system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(bState.downloadNoticeText || 'Already downloaded', popX + 22, popY + 16.5);

          ctx.fillStyle = '#94A3B8';
          ctx.font = '500 8.5px "JetBrains Mono", monospace';
          ctx.fillText(bState.downloadItemLabel || 'patch_pack.exe', popX + 10, popY + 31);
          ctx.restore();
        }
      }
    }
  } else {
    // Notepad with normal readable sentences & individually grab-able letters
    ctx.fillStyle = '#FFFDF8';
    ctx.fillRect(rect.x, bodyY, rect.width, bodyH);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    for (let ly = bodyY + 34; ly < rect.y + rect.height - 4; ly += NOTEPAD_LINE_HEIGHT) {
      ctx.beginPath();
      ctx.moveTo(rect.x + 12, ly);
      ctx.lineTo(rect.x + rect.width - 12, ly);
      ctx.stroke();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x + 2, bodyY + 1, Math.max(0, rect.width - 4), Math.max(0, bodyH - 2));
    ctx.clip();

    const allLetters = world.notepad?.letters ?? [];
    const hoveredId = world.notepad?.hoveredLetterId ?? null;
    const activeCueId = world.notepad?.grabHoldLetterId ?? hoveredId;
    const cueLetter =
      activeCueId != null
        ? allLetters.find((l) => l.id === activeCueId && l.status === 'docked') ?? null
        : null;
    const pullRatio =
      world.notepad?.grabHoldLetterId != null
        ? Math.min(1, (world.notepad?.grabHoldTime ?? 0) / 0.2)
        : 0;

    for (const letter of allLetters) {
      if (letter.status !== 'docked') continue;
      const dr = letter.dockRect;
      if (dr.width <= 0 || dr.y > rect.y + rect.height - 2 || dr.y + dr.height < bodyY) {
        continue;
      }
      let offsetX = 0;
      let offsetY = 0;
      if (cueLetter && cueLetter.sentenceIndex === letter.sentenceIndex) {
        const deltaIdx = letter.charIndex - cueLetter.charIndex;
        if (deltaIdx === 0) {
          offsetY = -1.1 - pullRatio * 1.4;
        } else if (deltaIdx === -1) {
          offsetX = -1.5 - pullRatio * 0.9;
        } else if (deltaIdx === 1) {
          offsetX = 1.5 + pullRatio * 0.9;
        }
      }
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 13.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(letter.char, dr.x + dr.width * 0.5 + offsetX, letter.dockBaselineY + offsetY);
    }
    ctx.restore();
  }

  ctx.restore();
}

export function renderWindowsLayered(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  player: Stickman,
  drawInsideActors: (appId: AppId) => void,
  time = 0
): void {
  const activeHighlight = getActiveVisualHighlight(world, player);

  for (const app of getAppsInZOrder(world, false)) {
    if (app.animProgress <= 0.01) continue;
    const r = app.currentRect;
    if (r.width < 24 || r.height < 24) continue;

    ctx.save();
    ctx.globalAlpha = Math.min(1, app.animProgress * 1.25);

    // Back pass: drop shadow, outer card, body interior, inner walkable floor sill, and titlebar body/buttons
    roundedRectPath(ctx, r.x + 2, r.y + 8, r.width, r.height, 9);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
    ctx.fill();

    roundedRectPath(ctx, r.x, r.y, r.width, r.height, 8);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();

    renderWindowBody(ctx, app.id, r, world, activeHighlight, time, player);

    // Subtle inner-floor walkable sill highlight
    ctx.fillStyle = app.id === 'terminal' ? 'rgba(52, 211, 153, 0.28)' : 'rgba(148, 163, 184, 0.45)';
    ctx.fillRect(r.x + 2, r.y + r.height - 3, Math.max(0, r.width - 4), 2.5);

    // Titlebar backdrop (drawn before inside actors so hanging actors from top ledge remain clearly visible)
    ctx.save();
    roundedRectPath(ctx, r.x, r.y, r.width, Math.min(WINDOW_TITLEBAR_HEIGHT, r.height), 8);
    ctx.clip();
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(r.x, r.y, r.width, WINDOW_TITLEBAR_HEIGHT);
    ctx.restore();

    // Titlebar icon & label (leave clear room for -, [], and X buttons)
    if (r.width > 160) {
      drawAppIcon(ctx, app.id, r.x + 10, r.y + 10, 20, app.accent);
      ctx.fillStyle = '#F1F5F9';
      ctx.font = '600 13px "IBM Plex Sans Arabic", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(app.title, r.x + 38, r.y + 25);
    }

    // Prominent interactive Minimize (-), Maximize/Restore ([]), and Close (X) buttons
    // Strict single-target highlight synchronized with Interact/Activate
    const mb = app.minimizeButtonRect;
    if (mb.width > 12 && app.animProgress > 0.5) {
      const playerNearMin =
        activeHighlight?.appId === app.id && activeHighlight.kind === 'minimize';

      roundedRectPath(ctx, mb.x, mb.y, mb.width, mb.height, 5);
      if (app.minimizeHitFlash > 0.1) {
        ctx.fillStyle = '#FFFFFF';
      } else if (playerNearMin) {
        ctx.fillStyle = '#2563EB';
      } else {
        ctx.fillStyle = '#334155';
      }
      ctx.fill();

      if (playerNearMin) {
        ctx.strokeStyle = '#93C5FD';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      const mcx = mb.x + mb.width * 0.5;
      const mcy = mb.y + mb.height * 0.62;
      ctx.strokeStyle = app.minimizeHitFlash > 0.1 ? '#1E293B' : '#F8FAFC';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(mcx - 6, mcy);
      ctx.lineTo(mcx + 6, mcy);
      ctx.stroke();
    }

    const xb = app.maximizeButtonRect;
    if (xb.width > 12 && app.animProgress > 0.5) {
      const playerNearMax =
        activeHighlight?.appId === app.id && activeHighlight.kind === 'maximize';

      roundedRectPath(ctx, xb.x, xb.y, xb.width, xb.height, 5);
      const fillColor =
        app.maximizeHitFlash > 0.1
          ? '#FFFFFF'
          : playerNearMax
            ? '#059669'
            : '#334155';
      ctx.fillStyle = fillColor;
      ctx.fill();

      if (playerNearMax) {
        ctx.strokeStyle = '#6EE7B7';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      const xcx = xb.x + xb.width * 0.5;
      const xcy = xb.y + xb.height * 0.5;
      ctx.strokeStyle = app.maximizeHitFlash > 0.1 ? '#065F46' : '#F8FAFC';
      ctx.lineWidth = 2;
      if (app.isMaximized) {
        // Restore overlapping squares icon
        ctx.strokeRect(xcx - 2.5, xcy - 5.5, 8, 8);
        ctx.fillStyle = fillColor;
        ctx.fillRect(xcx - 5.5, xcy - 2.5, 8, 8);
        ctx.strokeRect(xcx - 5.5, xcy - 2.5, 8, 8);
      } else {
        // Maximize square icon
        ctx.strokeRect(xcx - 5.5, xcy - 5.5, 11, 11);
      }
    }

    const cb = app.closeButtonRect;
    if (cb.width > 12 && app.animProgress > 0.5) {
      const playerNearX =
        activeHighlight?.appId === app.id && activeHighlight.kind === 'close';

      roundedRectPath(ctx, cb.x, cb.y, cb.width, cb.height, 5);
      if (app.xHitFlash > 0.1) {
        ctx.fillStyle = '#FFFFFF';
      } else if (playerNearX) {
        ctx.fillStyle = '#DC2626';
      } else {
        ctx.fillStyle = '#EF4444';
      }
      ctx.fill();

      if (playerNearX) {
        ctx.strokeStyle = '#FEF08A';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Bold X glyph
      const cx = cb.x + cb.width * 0.5;
      const cy = cb.y + cb.height * 0.5;
      ctx.strokeStyle = app.xHitFlash > 0.1 ? '#EF4444' : '#FFFFFF';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 5.5, cy - 5.5);
      ctx.lineTo(cx + 5.5, cy + 5.5);
      ctx.moveTo(cx + 5.5, cy - 5.5);
      ctx.lineTo(cx - 5.5, cy + 5.5);
      ctx.stroke();
    }

    ctx.restore();

    // Render actors currently inside this window layer
    drawInsideActors(app.id);

    // Front pass: top walkable accent ledge rim & crisp outer frame border
    ctx.save();
    ctx.globalAlpha = Math.min(1, app.animProgress * 1.25);
    ctx.save();
    roundedRectPath(ctx, r.x, r.y, r.width, Math.min(WINDOW_TITLEBAR_HEIGHT, r.height), 8);
    ctx.clip();
    ctx.fillStyle = app.accent;
    ctx.fillRect(r.x, r.y, r.width, 4.5);
    ctx.restore();

    roundedRectPath(ctx, r.x, r.y, r.width, r.height, 8);
    ctx.strokeStyle = app.interactionPulse > 0 ? app.accent : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = app.interactionPulse > 0 ? 2.5 : 1.5;
    ctx.stroke();
    ctx.restore();
  }
}

export function renderWindows(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  player: Stickman
): void {
  renderWindowsLayered(ctx, world, player, () => {});
}

export function renderStartMenu(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  player?: Stickman
): void {
  const sm = world.startMenu;
  if (sm.animProgress <= 0.02 || sm.menuRect.height < 8) return;

  const activeHighlight = getActiveVisualHighlight(world, player);
  const r = sm.menuRect;
  ctx.save();
  ctx.globalAlpha = Math.min(1, sm.animProgress * 1.25);

  roundedRectPath(ctx, r.x + 2, r.y + 6, r.width, r.height, 10);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
  ctx.fill();

  roundedRectPath(ctx, r.x, r.y, r.width, r.height, 10);
  ctx.fillStyle = '#141E30';
  ctx.fill();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Clip inner items cleanly to rising Start Menu rect
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.width, r.height);
  ctx.clip();

  ctx.direction = 'ltr';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('تطبيقات النظام', r.x + r.width - 14, r.y + 26);

  for (const item of sm.itemRects) {
    const app = world.apps.find((a) => a.id === item.id);
    if (!app) continue;
    if (item.id === 'settings') {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(r.x + 14, item.rect.y - 6);
      ctx.lineTo(r.x + r.width - 14, item.rect.y - 6);
      ctx.stroke();
    }
    const isItemHL = activeHighlight?.kind === 'startItem' && activeHighlight.appId === item.id;
    roundedRectPath(ctx, item.rect.x, item.rect.y, item.rect.width, item.rect.height, 6);
    ctx.fillStyle = isItemHL
      ? 'rgba(30, 58, 95, 0.95)'
      : app.status === 'open'
        ? 'rgba(56, 189, 248, 0.16)'
        : item.id === 'settings'
          ? 'rgba(37, 99, 235, 0.18)'
          : 'rgba(30, 41, 59, 0.85)';
    ctx.fill();
    if (isItemHL) {
      ctx.strokeStyle = app.accent;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else if (item.id === 'settings') {
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    drawAppIcon(ctx, app.id, item.rect.x + 8, item.rect.y + (item.rect.height - 20) * 0.5, 20, app.accent);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(app.shortLabel, item.rect.x + 36, item.rect.y + item.rect.height * 0.5 + 4.5);

    ctx.fillStyle = app.status === 'open' ? '#34D399' : '#94A3B8';
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    const stateTxt =
      app.status === 'open'
        ? 'مفتوحة'
        : app.status === 'minimized'
          ? 'مصغر'
          : item.id === 'settings'
            ? 'النظام'
            : 'مثبت';
    ctx.fillText(stateTxt, item.rect.x + item.rect.width - 10, item.rect.y + item.rect.height * 0.5 + 4);
  }

  ctx.restore();
}

export function renderTaskbar(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  player: Stickman
): void {
  const barY = world.height - world.taskbarHeight;
  ctx.save();

  // Solid walkable taskbar surface
  ctx.fillStyle = '#0B1320';
  ctx.fillRect(0, barY, world.width, world.taskbarHeight);

  // Crisp top platform line
  ctx.fillStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.fillRect(0, barY, world.width, 1.5);

  const activeHighlight = getActiveVisualHighlight(world, player);

  // Small Square Start Button
  const sb = world.startMenu.buttonRect;
  const nearStart = activeHighlight?.kind === 'startButton';

  roundedRectPath(ctx, sb.x, sb.y, sb.width, sb.height, 8);
  ctx.fillStyle = world.startMenu.isOpen
    ? '#2563EB'
    : nearStart
      ? '#1E3A5F'
      : '#16243A';
  ctx.fill();
  ctx.strokeStyle = nearStart ? '#60A5FA' : 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = nearStart ? 1.8 : 1.2;
  ctx.stroke();

  // Centered 4-pane OS logo inside square Start button
  const logoSize = 18;
  const lx = sb.x + (sb.width - logoSize) * 0.5;
  const ly = sb.y + (sb.height - logoSize) * 0.5;
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(lx, ly, 8, 8);
  ctx.fillRect(lx + 10, ly, 8, 8);
  ctx.fillStyle = '#60A5FA';
  ctx.fillRect(lx, ly + 10, 8, 8);
  ctx.fillRect(lx + 10, ly + 10, 8, 8);

  // Pinned & Minimized Taskbar App Tiles
  for (const app of world.apps) {
    const tr = app.taskbarRect;
    if (tr.width <= 0 || tr.height <= 0) continue;
    const nearApp =
      activeHighlight?.kind === 'taskbarApp' && activeHighlight.appId === app.id;

    roundedRectPath(ctx, tr.x, tr.y, tr.width, tr.height, 7);
    if (nearApp) {
      ctx.fillStyle = 'rgba(30, 58, 95, 0.9)';
    } else if (app.status === 'open' || app.status === 'opening') {
      ctx.fillStyle = 'rgba(51, 65, 85, 0.85)';
    } else {
      ctx.fillStyle = 'rgba(22, 34, 54, 0.9)';
    }
    ctx.fill();

    ctx.strokeStyle = nearApp
      ? app.accent
      : app.status === 'open'
        ? 'rgba(248, 250, 252, 0.22)'
        : 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = nearApp ? 1.8 : 1;
    ctx.stroke();

    const compact = tr.width < 82;
    drawAppIcon(
      ctx,
      app.id,
      compact ? tr.x + (tr.width - 22) * 0.5 : tr.x + 9,
      tr.y + 9,
      22,
      app.accent
    );

    if (!compact) {
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '500 12px "IBM Plex Sans Arabic", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(app.shortLabel, tr.x + 37, tr.y + 24);
    }

    // Bottom status bar: full bar = open, short amber/blue bar = minimized, none = pinned/closed
    if (app.status === 'open' || app.status === 'opening') {
      ctx.fillStyle = app.accent;
      ctx.fillRect(tr.x + 12, tr.y + tr.height - 4, tr.width - 24, 3);
    } else if (app.status === 'minimized') {
      ctx.fillStyle = '#FBBF24';
      ctx.fillRect(tr.x + tr.width * 0.35, tr.y + tr.height - 4, tr.width * 0.3, 3);
    }
  }

  // Bottom-Right System Tray: Clean box-free icons separated only by '|' pipes
  const cpuRect = world.systemMetrics.cpuIconRect;
  const tempRect = world.systemMetrics.tempIconRect;
  const shieldRect = world.systemMetrics.shieldIconRect;
  const wifiRect = world.systemMetrics.wifiIconRect;
  const langRect = world.systemMetrics.languageIconRect;
  const dateRect = world.systemMetrics.dateIconRect;

  const cpuVal = Math.max(0, Math.min(100, world.systemMetrics.cpuUsage));
  const tempVal = Math.max(30, Math.min(100, world.systemMetrics.temperatureC));
  const cpuPct = Math.max(0.08, Math.min(1, cpuVal / 100));
  const tempPct = Math.max(0.08, Math.min(1, (tempVal - 30) / 70));

  const getMetricLoadColor = (t: number): string => {
    const clamped = Math.max(0, Math.min(1, t));
    const stops: Array<[number, [number, number, number]]> = [
      [0.0, [56, 189, 248]],   // cool blue #38BDF8
      [0.35, [52, 211, 153]],  // emerald green #34D399
      [0.62, [250, 204, 21]],  // yellow #FACC15
      [0.82, [251, 146, 60]],  // orange #FB923C
      [1.0, [239, 68, 68]],    // red #EF4444
    ];
    for (let i = 0; i < stops.length - 1; i++) {
      const [t0, c0] = stops[i];
      const [t1, c1] = stops[i + 1];
      if (clamped <= t1) {
        const u = (clamped - t0) / Math.max(0.0001, t1 - t0);
        const r = Math.round(c0[0] + (c1[0] - c0[0]) * u);
        const g = Math.round(c0[1] + (c1[1] - c0[1]) * u);
        const b = Math.round(c0[2] + (c1[2] - c0[2]) * u);
        return `rgb(${r}, ${g}, ${b})`;
      }
    }
    return 'rgb(239, 68, 68)';
  };

  const cpuColor = getMetricLoadColor(cpuPct);
  const tempColor = getMetricLoadColor(tempPct);

  const activeTrayRects = [
    cpuRect,
    tempRect,
    ...(world.systemMetrics.antivirusActive && shieldRect.width > 12 ? [shieldRect] : []),
    wifiRect,
    langRect,
  ].filter((rect) => rect.width > 12);

  // Simple '|' separators between adjacent tray icons (and before the Date/Time block)
  ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.font = '400 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  const pipeY = barY + world.taskbarHeight * 0.5 + 4;
  for (let i = 0; i < activeTrayRects.length - 1; i++) {
    const a = activeTrayRects[i];
    const b = activeTrayRects[i + 1];
    const sepX = (a.x + a.width + b.x) * 0.5;
    ctx.fillText('|', sepX, pipeY);
  }
  if (dateRect.width > 12 && langRect.width > 12) {
    const sepX = (langRect.x + langRect.width + dateRect.x) * 0.5;
    ctx.fillText('|', sepX, pipeY);
  }

  if (cpuRect.width > 12) {
    // Dynamic icon-only CPU microchip indicator (no numbers, no surrounding tray box)
    const size = 13;
    const cx = cpuRect.x + (cpuRect.width - size) * 0.5;
    const cy = cpuRect.y + (cpuRect.height - size) * 0.5;

    // Chip pins on all 4 sides
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    for (const pOff of [2.5, 6, 9.5]) {
      ctx.fillRect(cx + pOff, cy - 2.5, 1.4, 2.5);
      ctx.fillRect(cx + pOff, cy + size, 1.4, 2.5);
      ctx.fillRect(cx - 2.5, cy + pOff, 2.5, 1.4);
      ctx.fillRect(cx + size, cy + pOff, 2.5, 1.4);
    }

    // Chip outer die + dark recessed interior
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(cx, cy, size, size);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.25;
    ctx.strokeRect(cx, cy, size, size);

    // Dynamic internal load bar rising from bottom of chip die
    const innerPad = 2.2;
    const innerW = size - innerPad * 2;
    const innerH = size - innerPad * 2;
    const fillH = Math.max(1.5, innerH * cpuPct);
    ctx.fillStyle = cpuColor;
    ctx.fillRect(cx + innerPad, cy + innerPad + (innerH - fillH), innerW, fillH);

    // Subtle chip core outline over dynamic fill
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(cx + innerPad, cy + innerPad, innerW, innerH);
  }

  if (tempRect.width > 12) {
    // Dynamic icon-only Thermometer indicator (no numbers, no surrounding tray box)
    const tx = tempRect.x + tempRect.width * 0.5;
    const topY = tempRect.y + tempRect.height * 0.5 - 8.5;
    const bulbY = topY + 13.5;
    const bulbR = 3.6;
    const tubeW = 3.8;
    const tubeH = 12.2;

    // Glass tube & bulb interior backdrop
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(tx - tubeW * 0.5, topY, tubeW, tubeH);
    ctx.beginPath();
    ctx.arc(tx, bulbY, bulbR, 0, Math.PI * 2);
    ctx.fill();

    // Dynamic rising liquid column inside thermometer stem + bulb
    const maxColH = tubeH - 1.5;
    const colH = Math.max(1.5, maxColH * tempPct);
    ctx.fillStyle = tempColor;
    ctx.fillRect(tx - (tubeW - 1.4) * 0.5, topY + 1.5 + (maxColH - colH), tubeW - 1.4, colH + 1);
    ctx.beginPath();
    ctx.arc(tx, bulbY, bulbR - 0.9, 0, Math.PI * 2);
    ctx.fill();

    // Crisp outer glass thermometer outline
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(tx, topY + 1.5, tubeW * 0.5, Math.PI, 0);
    ctx.lineTo(tx + tubeW * 0.5, bulbY - 2.3);
    ctx.arc(tx, bulbY, bulbR, -Math.PI * 0.32, Math.PI * 1.32);
    ctx.lineTo(tx - tubeW * 0.5, topY + 1.5);
    ctx.stroke();

    // Tiny graduation tick marks
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.lineWidth = 0.9;
    for (const tickOff of [3.5, 6.5, 9.5]) {
      ctx.beginPath();
      ctx.moveTo(tx + tubeW * 0.5 + 1.2, topY + tickOff);
      ctx.lineTo(tx + tubeW * 0.5 + 3.2, topY + tickOff);
      ctx.stroke();
    }
  }

  // Antivirus Shield Icon (only appears after Antivirus installation, styled cleanly to match Browser Antivirus icon)
  if (world.systemMetrics.antivirusActive && shieldRect.width > 12) {
    drawAntivirusShieldIcon(
      ctx,
      shieldRect.x + shieldRect.width * 0.5,
      shieldRect.y + shieldRect.height * 0.5,
      0.72,
      true
    );
  }

  // Clean System Tray Wi-Fi Icon (tilted diagonal Windows-style corner-fan with aligned wedge apex dot)
  if (wifiRect.width > 12) {
    const wifiOn = world.systemMetrics.wifiConnected;
    const wifiColor = wifiOn ? '#F1F5F9' : '#64748B';

    const cx = wifiRect.x + wifiRect.width * 0.5;
    const cy = wifiRect.y + wifiRect.height * 0.5;
    const wx = cx - 5.6;
    const wy = cy + 5.8;
    const startAngle = -Math.PI * 0.45;
    const endAngle = -Math.PI * 0.05;

    ctx.save();
    ctx.strokeStyle = wifiColor;
    ctx.lineCap = 'butt';
    ctx.lineWidth = 1.75;
    for (const r of [5.2, 8.7, 12.2]) {
      ctx.beginPath();
      ctx.arc(wx, wy, r, startAngle, endAngle);
      ctx.stroke();
    }
    ctx.fillStyle = wifiColor;
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.arc(wx, wy, 2.85, startAngle, endAngle);
    ctx.closePath();
    ctx.fill();

    if (!wifiOn) {
      ctx.strokeStyle = '#EF4444';
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(wx - 1.0, wy - 12.2);
      ctx.lineTo(wx + 12.2, wy + 1.0);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Language Indicator (no surrounding box)
  if (langRect.width > 12) {
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '700 10.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      world.systemMetrics.languageCode || 'EN',
      langRect.x + langRect.width * 0.5,
      langRect.y + langRect.height * 0.5 + 3.5
    );
  }

  // Cleanly Aligned & Grouped System Tray Clock & Date Cluster (clickable Notification Panel trigger)
  const datePanelOpen = world.notificationPanel.isOpen;
  const nearDate = activeHighlight?.kind === 'trayDateTime';
  if (dateRect.width > 12 && (datePanelOpen || nearDate)) {
    roundedRectPath(ctx, dateRect.x - 3, dateRect.y - 1, dateRect.width + 6, dateRect.height + 2, 6);
    ctx.fillStyle = datePanelOpen ? 'rgba(37, 99, 235, 0.34)' : 'rgba(30, 58, 95, 0.85)';
    ctx.fill();
    ctx.strokeStyle = nearDate ? '#60A5FA' : 'rgba(96, 165, 250, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const mmStr = String(now.getMonth() + 1).padStart(2, '0');
  const ddStr = String(now.getDate()).padStart(2, '0');
  const dateTxt = world.systemMetrics.dateLabel ?? `${mmStr}/${ddStr}`;
  const clockCenterX =
    dateRect.width > 12 ? dateRect.x + dateRect.width * 0.5 : world.width - 34;

  ctx.fillStyle = '#F1F5F9';
  ctx.font = '600 11.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${hh}:${mm}`, clockCenterX, barY + 22);

  if (dateRect.width > 12) {
    ctx.fillStyle = datePanelOpen ? '#93C5FD' : '#94A3B8';
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(dateTxt, clockCenterX, barY + 37);
  }

  ctx.restore();
}

export function renderRecycleBin(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  time: number,
  drawTrappedActors?: () => void
): void {
  const bin = world.recycleBin;
  const r = bin.rect;
  if (r.width <= 0 || r.height <= 0) return;

  const hasVictim = bin.trappedCharacterId !== null;
  const hitShakeX = bin.shakeTimer > 0 ? Math.sin(time * 75) * 4.5 * Math.min(1, bin.shakeTimer * 4) : 0;
  const hitShakeY = bin.shakeTimer > 0 ? Math.cos(time * 62) * 2.0 * Math.min(1, bin.shakeTimer * 4) : 0;
  const squirmRattleX = hasVictim ? Math.sin(time * 24) * 1.05 : 0;
  const squirmRattleY = hasVictim ? Math.abs(Math.cos(time * 18)) * 0.55 : 0;
  const bx = r.x + hitShakeX + squirmRattleX;
  const by = r.y + hitShakeY + squirmRattleY;
  const flash = bin.hitFlash > 0.1;

  ctx.save();

  // Subtle backdrop highlight when occupied or struck
  if (hasVictim || flash) {
    ctx.fillStyle = flash
      ? 'rgba(251, 191, 36, 0.25)'
      : 'rgba(239, 68, 68, 0.15)';
    ctx.fillRect(bx - 4, by - 4, r.width + 8, r.height + 16);
    ctx.strokeStyle = flash ? '#FBBF24' : 'rgba(248, 113, 113, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx - 4, by - 4, r.width + 8, r.height + 16);
  }

  const canLeft = bx + 11;
  const canRight = bx + r.width - 11;
  const canTop = by + 15;
  const canBottom = by + r.height - 10;
  const midX = bx + r.width * 0.5;

  // Back Pass: tilted open lid (behind rim) + dark interior cavity when someone is trapped inside
  if (hasVictim) {
    ctx.save();
    ctx.translate(canLeft - 3, canTop - 2);
    ctx.rotate(-0.34);
    ctx.translate(-(canLeft - 3), -(canTop - 2));
    ctx.fillStyle = flash ? '#FDE68A' : '#64748B';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.6;
    ctx.fillRect(canLeft - 4, canTop - 5, canRight - canLeft + 8, 5);
    ctx.strokeRect(canLeft - 4, canTop - 5, canRight - canLeft + 8, 5);
    ctx.fillRect(midX - 6, canTop - 9, 12, 4);
    ctx.strokeRect(midX - 6, canTop - 9, 12, 4);
    ctx.restore();

    // Inner dark basket cavity + back rim edge behind trapped character
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.ellipse(midX, canTop, (canRight - canLeft) * 0.5, 4.6, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(canRight, canTop);
    ctx.lineTo(canRight - 4, canBottom);
    ctx.lineTo(canLeft + 4, canBottom);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = flash ? '#F59E0B' : '#94A3B8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(midX, canTop, (canRight - canLeft) * 0.5, 4.6, 0, Math.PI, Math.PI * 2);
    ctx.stroke();

    // Draw trapped character wedged inside:
    // Pass 1 (Upper): head & flailing arms peek freely above the rim at full opacity
    // Pass 2 (Interior): torso, pelvis, knees & feet sit clearly inside the tapered basket bounds
    if (drawTrappedActors) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx - 48, by - 72, r.width + 96, canTop + 2 - (by - 72));
      ctx.clip();
      drawTrappedActors();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(canLeft + 1, canTop + 1);
      ctx.lineTo(canRight - 1, canTop + 1);
      ctx.lineTo(canRight - 4, canBottom - 1);
      ctx.lineTo(canLeft + 4, canBottom - 1);
      ctx.closePath();
      ctx.clip();
      ctx.globalAlpha = 0.88;
      drawTrappedActors();
      ctx.restore();
    }
  }

  // Front Basket Pass: semi-translucent front shell when occupied so the rest of the player's body reads clearly inside the bin
  ctx.fillStyle = hasVictim
    ? flash
      ? 'rgba(254, 243, 199, 0.52)'
      : 'rgba(71, 85, 105, 0.44)'
    : flash
      ? '#FEF3C7'
      : '#334155';
  ctx.strokeStyle = flash ? '#F59E0B' : hasVictim ? '#FCA5A5' : '#94A3B8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(canLeft, canTop);
  if (hasVictim) {
    ctx.quadraticCurveTo(midX, canTop + 4.5, canRight, canTop);
  } else {
    ctx.lineTo(canRight, canTop);
  }
  ctx.lineTo(canRight - 4, canBottom);
  ctx.lineTo(canLeft + 4, canBottom);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Vertical bin slats (subtle front ribs over the trapped body)
  ctx.strokeStyle = hasVictim ? 'rgba(148, 163, 184, 0.55)' : 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.3;
  for (const off of [-7, 0, 7]) {
    ctx.beginPath();
    ctx.moveTo(midX + off, canTop + 5);
    ctx.lineTo(midX + off * 0.85, canBottom - 4);
    ctx.stroke();
  }

  // Crisp green/amber recycle arrow emblem in center
  ctx.save();
  if (hasVictim) ctx.globalAlpha = 0.82;
  ctx.strokeStyle = hasVictim ? '#FBBF24' : '#34D399';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(midX, (canTop + canBottom) * 0.5, 6.5, 0.3, Math.PI * 1.75);
  ctx.stroke();
  ctx.restore();

  // Closed lid sits on top only when bin is empty
  if (!hasVictim) {
    ctx.fillStyle = flash ? '#FDE68A' : '#64748B';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.6;
    ctx.fillRect(canLeft - 4, canTop - 5, canRight - canLeft + 8, 5);
    ctx.strokeRect(canLeft - 4, canTop - 5, canRight - canLeft + 8, 5);
    ctx.fillRect(midX - 6, canTop - 9, 12, 4);
    ctx.strokeRect(midX - 6, canTop - 9, 12, 4);
  } else {
    // Crisp front lip rim highlight overlapping the trapped character's upper torso/shoulders
    ctx.strokeStyle = flash ? '#FDE68A' : '#E2E8F0';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(canLeft - 1, canTop);
    ctx.quadraticCurveTo(midX, canTop + 4.5, canRight + 1, canTop);
    ctx.stroke();
  }

  // Rescue hit progress pips while someone is trapped inside
  if (hasVictim) {
    const pipW = 10;
    const gap = 3;
    const totalW = bin.hitsRequired * pipW + (bin.hitsRequired - 1) * gap;
    const startPipX = midX - totalW * 0.5;
    for (let i = 0; i < bin.hitsRequired; i++) {
      ctx.fillStyle = i < bin.rescueHits ? '#34D399' : 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(startPipX + i * (pipW + gap), by - 9, pipW, 4);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(startPipX + i * (pipW + gap), by - 9, pipW, 4);
    }
  }

  // Desktop icon caption
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '500 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Recycle Bin', midX, by + r.height + 5);

  ctx.restore();
}

export function renderDownloadedFile(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  time: number
): void {
  const dFile = world.downloadedFile;
  if (!dFile.active) return;
  const r = dFile.rect;
  if (r.width <= 0 || r.height <= 0) return;

  const flash = dFile.hitFlash > 0.1;
  const cracked = dFile.hits > 0;
  const midX = r.x + r.width * 0.5;
  const px = r.x + 7;
  const py = r.y + 4;
  const pw = r.width - 14;
  const ph = r.height - 12;

  ctx.save();

  // Subtle selection/hit backdrop
  if (flash || cracked) {
    ctx.fillStyle = flash ? 'rgba(251, 191, 36, 0.24)' : 'rgba(239, 68, 68, 0.16)';
    roundedRectPath(ctx, r.x - 2, r.y - 2, r.width + 4, r.height + 12, 6);
    ctx.fill();
    ctx.strokeStyle = flash ? '#FBBF24' : 'rgba(248, 113, 113, 0.6)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // Executable file sheet with folded top-right corner
  const fold = 10;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + pw - fold, py);
  ctx.lineTo(px + pw, py + fold);
  ctx.lineTo(px + pw, py + ph);
  ctx.lineTo(px, py + ph);
  ctx.closePath();
  ctx.fillStyle = flash ? '#FEF3C7' : '#1E293B';
  ctx.fill();
  ctx.strokeStyle = flash ? '#F59E0B' : cracked ? '#F87171' : '#94A3B8';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Top executable header strip
  ctx.fillStyle = cracked ? '#DC2626' : '#E11D48';
  ctx.fillRect(px + 2, py + 2, pw - fold - 3, 7);

  // Folded corner triangle
  ctx.beginPath();
  ctx.moveTo(px + pw - fold, py);
  ctx.lineTo(px + pw - fold, py + fold);
  ctx.lineTo(px + pw, py + fold);
  ctx.closePath();
  ctx.fillStyle = '#475569';
  ctx.fill();

  // Suspicious glitch/virus emblem inside the executable icon
  const pulse = 0.72 + Math.sin(time * 5.2) * 0.25;
  const cy = py + ph * 0.58;
  ctx.fillStyle = `rgba(244, 63, 94, ${pulse})`;
  ctx.beginPath();
  ctx.arc(midX, cy, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(midX - 5, cy - 3);
  ctx.lineTo(midX - 2, cy - 1);
  ctx.moveTo(midX + 5, cy - 3);
  ctx.lineTo(midX + 2, cy - 1);
  ctx.moveTo(midX - 4, cy + 4);
  ctx.lineTo(midX, cy + 2);
  ctx.lineTo(midX + 4, cy + 4);
  ctx.stroke();

  // Fracture crack overlay after Hit 1
  if (cracked) {
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(px + pw * 0.3, py + 11);
    ctx.lineTo(midX + 2, cy - 1);
    ctx.lineTo(px + pw * 0.68, py + ph - 5);
    ctx.stroke();

    // 2-hit pip indicator above file icon
    const pipW = 12;
    const gap = 4;
    const startPipX = midX - (dFile.hitsRequired * pipW + (dFile.hitsRequired - 1) * gap) * 0.5;
    for (let i = 0; i < dFile.hitsRequired; i++) {
      ctx.fillStyle = i < dFile.hits ? '#F59E0B' : 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(startPipX + i * (pipW + gap), r.y - 7, pipW, 4);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(startPipX + i * (pipW + gap), r.y - 7, pipW, 4);
    }
  }

  // Desktop caption
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '500 10.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(dFile.label, midX, r.y + r.height + 4);

  ctx.restore();
}

export function renderVirusEntity(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  time: number
): void {
  const v = world.virus;
  if (!v.active) return;

  const isPinned = v.pinnedByTriangleId != null;
  const hoverBob = v.grounded ? Math.sin(v.phase * 1.4) * 2.8 : 0;
  const struggleX = isPinned ? Math.sin(time * 24) * 4.5 + Math.cos(time * 38) * 2.0 : 0;
  const struggleY = isPinned ? Math.cos(time * 21) * 4.0 + Math.sin(time * 33) * 1.6 : 0;
  const bx = v.x + struggleX;
  const by = v.y + hoverBob + struggleY;
  const coreY = by - 27;
  const flash = v.hitFlash > 0.1;
  const glitchTick = Math.floor(time * (isPinned ? 24 : 14));
  const isGlitchPulse = v.glitchTimer > 0 || isPinned || glitchTick % 9 === 0;
  const glitchJitterX = isGlitchPulse ? ((glitchTick % 3) - 1) * (isPinned ? 2.4 : 1.8) : 0;

  ctx.save();

  // Expanding crimson-glitch octagonal spawn aura
  if (v.spawnAnimTimer > 0) {
    const p = 1 - v.spawnAnimTimer / 0.65;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - p);
    ctx.strokeStyle = '#F43F5E';
    ctx.lineWidth = 2.2;
    const rad = 14 + p * 34;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + p * 0.6;
      const rx = bx + Math.cos(a) * rad;
      const ry = coreY + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // Dark corrupted floor shadow (only when grounded and not pinned to a wall)
  if (v.grounded && !isPinned) {
    ctx.fillStyle = 'rgba(127, 29, 29, 0.34)';
    ctx.beginPath();
    ctx.ellipse(v.x, v.y - 1, 17, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Jagged crimson geometric tendrils reaching downward/outward (frantic thrashing when pinned)
  const pulse = isPinned ? Math.sin(time * 26 + v.phase) * 0.32 : Math.sin(time * 6 + v.phase) * 0.12;
  ctx.strokeStyle = flash ? '#FEF08A' : '#B91C1C';
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'miter';
  const tendrils = [
    { angle: Math.PI * 0.68, len: 22 },
    { angle: Math.PI * 0.32, len: 22 },
    { angle: Math.PI * 0.88, len: 19 },
    { angle: Math.PI * 0.12, len: 19 },
  ];
  for (let i = 0; i < tendrils.length; i++) {
    const td = tendrils[i];
    const whip = isPinned ? Math.sin(time * 20 + i * 1.9) * 0.62 : Math.sin(time * 5.2 + i * 1.7) * 0.14;
    const a = td.angle + whip;
    const len = td.len + (isPinned ? Math.sin(time * 28 + i * 2.3) * 4.5 : 0);
    const midX = bx + Math.cos(a) * (len * 0.56);
    const midY = coreY + Math.sin(a) * (len * 0.56);
    const tipX = bx + Math.cos(a + (i % 2 === 0 ? 0.18 : -0.18)) * len;
    const tipY = isPinned ? coreY + Math.sin(a) * len : Math.min(v.y - 2, coreY + Math.sin(a) * len);
    ctx.beginPath();
    ctx.moveTo(bx + Math.cos(a) * 9, coreY + Math.sin(a) * 9);
    ctx.lineTo(midX, midY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
  }

  // Sharp crimson-red radial geometric spikes around the core
  const spikeCount = 8;
  for (let i = 0; i < spikeCount; i++) {
    const spinRate = isPinned ? Math.sin(time * 14) * 0.55 : time * 0.55;
    const baseAngle = (i * Math.PI * 2) / spikeCount + spinRate + pulse;
    const isMajor = i % 2 === 0;
    const innerR = 9.5;
    const outerR = (isMajor ? 22.5 : 17.5) + (isPinned ? Math.sin(time * 30 + i) * 2.6 : 0);
    const halfSpread = isMajor ? 0.24 : 0.19;

    const tipX = bx + Math.cos(baseAngle) * outerR;
    const tipY = coreY + Math.sin(baseAngle) * outerR;
    const leftX = bx + Math.cos(baseAngle - halfSpread) * innerR;
    const leftY = coreY + Math.sin(baseAngle - halfSpread) * innerR;
    const rightX = bx + Math.cos(baseAngle + halfSpread) * innerR;
    const rightY = coreY + Math.sin(baseAngle + halfSpread) * innerR;

    ctx.beginPath();
    ctx.moveTo(leftX, leftY);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(rightX, rightY);
    ctx.closePath();
    ctx.fillStyle = flash ? '#FDE047' : isMajor ? '#DC2626' : '#991B1B';
    ctx.fill();
    ctx.strokeStyle = flash ? '#FFFFFF' : '#F43F5E';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  // Dark obsidian / charcoal faceted core
  const coreRadius = 11.5;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    const px = bx + glitchJitterX + Math.cos(a) * coreRadius;
    const py = coreY + Math.sin(a) * coreRadius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = flash ? '#7F1D1D' : '#090D16';
  ctx.fill();
  ctx.strokeStyle = flash ? '#FFFFFF' : '#EF4444';
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // Inner charcoal bevel polygon
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    const px = bx + glitchJitterX + Math.cos(a) * 7.2;
    const py = coreY + Math.sin(a) * 7.2;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#18181B';
  ctx.fill();

  // Menacing glowing crimson angular visor / eye slit
  const eyeX = bx + glitchJitterX + v.facing * 1.4;
  ctx.fillStyle = flash ? '#FFFFFF' : '#F43F5E';
  ctx.beginPath();
  ctx.moveTo(eyeX - 6.5, coreY - 2.6);
  ctx.lineTo(eyeX, coreY - 0.6);
  ctx.lineTo(eyeX + 6.5, coreY - 2.6);
  ctx.lineTo(eyeX + 4.8, coreY + 1.4);
  ctx.lineTo(eyeX, coreY + 2.4);
  ctx.lineTo(eyeX - 4.8, coreY + 1.4);
  ctx.closePath();
  ctx.fill();

  // Hot white-pink core slit
  ctx.fillStyle = '#FFE4E6';
  ctx.fillRect(eyeX - 3, coreY - 0.8, 6, 1.4);

  // Subtle digital glitch scan-slices & corrupted data shards
  if (isGlitchPulse) {
    ctx.fillStyle = 'rgba(244, 63, 94, 0.78)';
    ctx.fillRect(bx - 16 + glitchJitterX * 2, coreY - 7, 13, 1.8);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.fillRect(bx + 3 - glitchJitterX * 2, coreY + 5, 11, 1.6);
  }

  // Sharp orbiting corrupted shard accents (crimson + dark charcoal)
  for (let i = 0; i < 3; i++) {
    const a = time * 3.2 + (i * Math.PI * 2) / 3;
    const mx = bx + Math.cos(a) * 21;
    const my = coreY + Math.sin(a * 1.35) * 11;
    ctx.fillStyle = i % 2 === 0 ? '#F43F5E' : '#1E293B';
    ctx.fillRect(mx - 2.2, my - 1.1, 4.4, 2.2);
  }

  ctx.restore();
}

export function renderContextMenu(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld
): void {
  const cm = world.contextMenu;
  if (!cm.isOpen || cm.items.length === 0) return;

  ctx.save();

  // STRICTLY sharp corners (border-radius: 0 — NO roundedRectPath!)
  // Classic Windows sharp drop shadow
  ctx.fillStyle = 'rgba(2, 6, 23, 0.36)';
  ctx.fillRect(cm.x + 3, cm.y + 3, cm.width, cm.height);

  // Classic crisp Windows menu surface
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(cm.x, cm.y, cm.width, cm.height);

  // Crisp 1px sharp outer border
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(cm.x, cm.y, cm.width, cm.height);

  for (let i = 0; i < cm.items.length; i++) {
    const item = cm.items[i];
    const r = item.rect;

    if (i > 0) {
      const prev = cm.items[i - 1].rect;
      if (r.y - (prev.y + prev.height) >= 4) {
        const sepY = (prev.y + prev.height + r.y) * 0.5;
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cm.x + 6, sepY);
        ctx.lineTo(cm.x + cm.width - 6, sepY);
        ctx.stroke();
      }
    }

    // Highlight strictly ONLY the item currently under the cursor or actively pressed
    const isPressed = cm.pendingOptionId === item.id;
    const isHovered = i === cm.hoveredIndex;
    const isFlashing = item.hitFlash > 0.1;

    if (isPressed) {
      // Distinct brief Windows sharp-edged "pressed" state
      ctx.fillStyle = '#005A9E';
      ctx.fillRect(r.x, r.y, r.width, r.height);
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(r.x + 0.5, r.y + r.height - 0.5);
      ctx.lineTo(r.x + 0.5, r.y + 0.5);
      ctx.lineTo(r.x + r.width - 0.5, r.y + 0.5);
      ctx.stroke();
      ctx.strokeStyle = '#BAE6FD';
      ctx.beginPath();
      ctx.moveTo(r.x + r.width - 0.5, r.y + 0.5);
      ctx.lineTo(r.x + r.width - 0.5, r.y + r.height - 0.5);
      ctx.lineTo(r.x + 0.5, r.y + r.height - 0.5);
      ctx.stroke();
    } else if (isFlashing) {
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(r.x, r.y, r.width, r.height);
    } else if (isHovered) {
      ctx.fillStyle = '#0078D7';
      ctx.fillRect(r.x, r.y, r.width, r.height);
    }

    ctx.font = item.isEmptySlot
      ? 'italic 12px "Segoe UI", system-ui, sans-serif'
      : '500 12.5px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = isPressed
      ? '#FFFFFF'
      : isFlashing
        ? '#0F172A'
        : isHovered
          ? '#FFFFFF'
          : item.isEmptySlot
            ? '#94A3B8'
            : '#0F172A';
    ctx.fillText(
      item.label,
      r.x + (isPressed ? 13 : 12),
      r.y + r.height * 0.5 + (isPressed ? 5 : 4)
    );
  }

  ctx.restore();
}

export function renderSelectionCages(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  time: number
): void {
  if (!world.selectionCages || world.selectionCages.length === 0) return;

  ctx.save();
  for (const cage of world.selectionCages) {
    if (!cage.active && !cage.isDragging) continue;
    const r = cage.rect;
    if (r.width <= 1 || r.height <= 1) continue;

    const shakeX =
      cage.shakeTimer > 0 ? Math.sin(time * 75) * 2.5 * Math.min(1, cage.shakeTimer * 4) : 0;
    const shakeY =
      cage.shakeTimer > 0 ? Math.cos(time * 60) * 1.6 * Math.min(1, cage.shakeTimer * 4) : 0;
    const cx = r.x + shakeX;
    const cy = r.y + shakeY;
    const flashing = cage.hitFlash > 0.1;

    // Classic translucent blue Windows desktop selection marquee box
    ctx.fillStyle = flashing
      ? 'rgba(56, 189, 248, 0.34)'
      : 'rgba(0, 120, 215, 0.22)';
    ctx.fillRect(cx, cy, r.width, r.height);

    ctx.strokeStyle = flashing ? '#FACC15' : '#38BDF8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx, cy, r.width, r.height);

    if (!cage.isDragging) {
      // Subtle top-border damage progress strip (clean border without corner handle squares)
      const dmgFrac = Math.max(
        cage.allyMeleeHits / 5,
        cage.swordHits / 3,
        cage.insideMeleeHits / 7
      );
      if (dmgFrac > 0) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.9)';
        ctx.fillRect(cx + 1, cy + 1, Math.max(2, (r.width - 2) * Math.min(1, dmgFrac)), 2.5);
      }
    }
  }
  ctx.restore();
}

function getSolidRemainingIntervals(gaps?: PaintGapSpan[]): Array<{ u0: number; u1: number }> {
  if (!gaps || gaps.length === 0) return [{ u0: 0, u1: 1 }];
  const sorted = [...gaps]
    .map((g) => ({ u0: Math.max(0, Math.min(1, g.u0)), u1: Math.max(0, Math.min(1, g.u1)) }))
    .filter((g) => g.u1 > g.u0 + 0.005)
    .sort((a, b) => a.u0 - b.u0);
  if (sorted.length === 0) return [{ u0: 0, u1: 1 }];
  const out: Array<{ u0: number; u1: number }> = [];
  let cursor = 0;
  for (const g of sorted) {
    if (g.u0 > cursor + 0.015) {
      out.push({ u0: cursor, u1: g.u0 });
    }
    cursor = Math.max(cursor, g.u1);
  }
  if (1 - cursor > 0.015) {
    out.push({ u0: cursor, u1: 1 });
  }
  return out;
}

export function renderPaintTrapBoxes(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  _time: number,
  filter?: (box: PaintTrapBoxState) => boolean
): void {
  const boxes = world.paintTrapBoxes;
  if (!boxes || boxes.length === 0) return;

  ctx.save();
  for (const box of boxes) {
    if (!box.active && !box.isDrawing) continue;
    if (filter && !filter(box)) continue;
    const r = box.rect;
    if (r.width <= 2 || r.height <= 2) continue;

    const cx = r.x;
    const cy = r.y;

    const wallKeys: Array<'top' | 'right' | 'bottom' | 'left'> = ['top', 'right', 'bottom', 'left'];
    const intactCount = wallKeys.reduce((acc, k) => acc + (box.walls[k].intact ? 1 : 0), 0);
    const maxMelt = wallKeys.reduce((m, k) => {
      const w = box.walls[k];
      const spotMax = (w.meltSpots ?? []).reduce((sm, sp) => Math.max(sm, sp.depth), 0);
      return w.intact ? Math.max(m, w.melt, spotMax) : m;
    }, 0);
    const hasAnyGaps = wallKeys.some((k) => (box.walls[k].gaps?.length ?? 0) > 0);
    const hasAnySpots = wallKeys.some((k) => (box.walls[k].meltSpots?.length ?? 0) > 0);

    const baseThick = Math.max(2.5, box.wallThickness);
    const isUnifiedCleanBox =
      intactCount === 4 && maxMelt < 0.08 && !hasAnyGaps && !hasAnySpots && !box.isDrawing;

    const drawCornerHandles = () => {
      if (!box.cornerHandlesVisible || box.tightened || box.isDrawing) return;
      const hs = 6;
      const half = hs * 0.5;
      const handles = getAllTrapBoxHandles(r);
      ctx.save();
      for (const h of handles) {
        const isGrabbedHandle = box.tightenCorner === h.key;
        ctx.fillStyle = isGrabbedHandle ? '#DBEAFE' : '#FFFFFF';
        ctx.strokeStyle = isGrabbedHandle ? '#2563EB' : '#1E293B';
        ctx.lineWidth = isGrabbedHandle ? 1.5 : 1.15;
        ctx.fillRect(h.x - half, h.y - half, hs, hs);
        ctx.strokeRect(h.x - half, h.y - half, hs, hs);
      }
      ctx.restore();
    };

    if (isUnifiedCleanBox) {
      // Plain, clean, uniform solid Paint box walls (no bevel, gloss, fill, cracks, or flash)
      ctx.save();
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'butt';
      ctx.strokeStyle = box.color;
      ctx.lineWidth = baseThick;
      ctx.strokeRect(cx, cy, r.width, r.height);
      ctx.restore();
      drawCornerHandles();
      continue;
    }

    // Partial, actively drawing, or locally melting/erased box
    const wallsSpec: Array<{
      key: 'top' | 'right' | 'bottom' | 'left';
      ax: number;
      ay: number;
      bx: number;
      by: number;
      nx: number;
      ny: number;
    }> = [
      { key: 'top', ax: cx, ay: cy, bx: cx + r.width, by: cy, nx: 0, ny: 1 },
      { key: 'right', ax: cx + r.width, ay: cy, bx: cx + r.width, by: cy + r.height, nx: -1, ny: 0 },
      { key: 'bottom', ax: cx + r.width, ay: cy + r.height, bx: cx, by: cy + r.height, nx: 0, ny: -1 },
      { key: 'left', ax: cx, ay: cy + r.height, bx: cx, by: cy, nx: 1, ny: 0 },
    ];

    const solidMask = wallsSpec.map((sp) => {
      const w = box.walls[sp.key];
      return Boolean(
        w &&
          w.intact &&
          w.melt <= 0.08 &&
          (w.gaps?.length ?? 0) === 0 &&
          (w.meltSpots?.length ?? 0) === 0
      );
    });

    if (solidMask.some(Boolean)) {
      const chains: number[][] = [];
      let currentChain: number[] = [];
      for (let idx = 0; idx < 4; idx++) {
        if (solidMask[idx]) {
          currentChain.push(idx);
        } else if (currentChain.length > 0) {
          chains.push(currentChain);
          currentChain = [];
        }
      }
      if (currentChain.length > 0) {
        if (chains.length > 0 && solidMask[0]) {
          chains[0] = [...currentChain, ...chains[0]];
        } else {
          chains.push(currentChain);
        }
      }

      ctx.save();
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'square';
      ctx.strokeStyle = box.color;
      ctx.lineWidth = baseThick;
      ctx.beginPath();
      for (const chain of chains) {
        const first = wallsSpec[chain[0]];
        ctx.moveTo(first.ax, first.ay);
        for (const wi of chain) {
          ctx.lineTo(wallsSpec[wi].bx, wallsSpec[wi].by);
        }
        if (chain.length === 4) {
          ctx.closePath();
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Render locally melting or partially erased walls (only contacted regions melt/open!)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let idx = 0; idx < wallsSpec.length; idx++) {
      if (solidMask[idx]) continue;
      const spec = wallsSpec[idx];
      const w = box.walls[spec.key];
      if (!w) continue;
      const hasPartialGaps = Boolean(w.gaps && w.gaps.length > 0);
      if (!w.intact && !hasPartialGaps) continue;
      if (w.erased && !hasPartialGaps) continue;

      const intervals = getSolidRemainingIntervals(w.gaps);
      const spots: PaintMeltSpot[] = w.meltSpots ?? [];
      const fallbackMelt = spots.length === 0 ? Math.max(0, Math.min(1, w.melt)) : 0;

      for (const iv of intervals) {
        const p0x = spec.ax + (spec.bx - spec.ax) * iv.u0;
        const p0y = spec.ay + (spec.by - spec.ay) * iv.u0;
        const p1x = spec.ax + (spec.bx - spec.ax) * iv.u1;
        const p1y = spec.ay + (spec.by - spec.ay) * iv.u1;

        ctx.save();
        if (fallbackMelt > 0.08) {
          const wThick = baseThick * (1 - fallbackMelt * 0.32);
          const wallCol = fallbackMelt > 0.45 ? '#0284C7' : box.color;
          const midX = (p0x + p1x) * 0.5 + spec.nx * fallbackMelt * 5.5;
          const midY = (p0y + p1y) * 0.5 + (spec.ny * 0.35 + 0.85) * fallbackMelt * 6.5;
          ctx.globalAlpha = Math.max(0.42, 1 - fallbackMelt * 0.45);
          ctx.strokeStyle = wallCol;
          ctx.lineWidth = wThick;
          ctx.beginPath();
          ctx.moveTo(p0x, p0y);
          ctx.quadraticCurveTo(midX, midY, p1x, p1y);
          ctx.stroke();
          if (fallbackMelt > 0.15) {
            ctx.fillStyle = '#38BDF8';
            ctx.beginPath();
            ctx.arc(midX, midY + 2, 2.1 + fallbackMelt * 1.4, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Crisp untouched interval in original Paint color
          ctx.strokeStyle = box.color;
          ctx.lineWidth = baseThick;
          ctx.lineCap = hasPartialGaps ? 'butt' : 'square';
          ctx.beginPath();
          ctx.moveTo(p0x, p0y);
          ctx.lineTo(p1x, p1y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Draw localized dynamic melt droplets/sag ONLY at contacted meltSpots
      for (const spot of spots) {
        const d = Math.max(0, Math.min(1.2, spot.depth));
        if (d <= 0.05) continue;
        const sx = spec.ax + (spec.bx - spec.ax) * spot.u;
        const sy = spec.ay + (spec.by - spec.ay) * spot.u;
        const sagY = Math.min(8, d * 6.5);
        ctx.save();
        ctx.fillStyle = d > 0.42 ? '#0284C7' : box.color;
        ctx.globalAlpha = Math.max(0.45, 0.92 - d * 0.35);
        ctx.beginPath();
        ctx.ellipse(
          sx + spec.nx * d * 2.5,
          sy + sagY * 0.45,
          Math.max(2.2, baseThick * (0.65 - d * 0.15)),
          Math.max(2.4, baseThick * 0.65 + sagY * 0.5),
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();

        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(sx, sy + sagY + 1.5, 1.8 + Math.min(1, d) * 1.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    drawCornerHandles();
  }
  ctx.restore();
}

function drawSmoothLimb(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  jx: number,
  jy: number,
  bx: number,
  by: number,
  width: number,
  color: string
): void {
  // Continuous rounded curve through joint (no sharp elbow/knee splits or outline)
  const m1x = ax + (jx - ax) * 0.58;
  const m1y = ay + (jy - ay) * 0.58;
  const m2x = jx + (bx - jx) * 0.42;
  const m2y = jy + (by - jy) * 0.42;

  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(m1x, m1y);
  ctx.quadraticCurveTo(jx, jy, m2x, m2y);
  ctx.lineTo(bx, by);
  ctx.stroke();
}

function drawFedoraHat(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  scale: number,
  facing: 1 | -1
): void {
  if (scale <= 0.02) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(facing * scale, scale);

  // Classic MJ Fedora Crown sized to wrap snugly over the upper head circle
  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(-11.4, 0.8);
  ctx.lineTo(-9.0, -10.8);
  ctx.quadraticCurveTo(-5.2, -13.8, -1.6, -12.0);
  ctx.quadraticCurveTo(1.0, -10.8, 3.6, -12.2);
  ctx.quadraticCurveTo(7.2, -13.7, 9.4, -10.4);
  ctx.lineTo(11.6, 0.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crisp white/silver satin hatband
  ctx.fillStyle = '#F1F5F9';
  ctx.beginPath();
  ctx.moveTo(-10.8, -3.4);
  ctx.quadraticCurveTo(0, -2.4, 11.0, -3.2);
  ctx.lineTo(11.5, 0.2);
  ctx.quadraticCurveTo(0, 1.0, -11.3, 0.0);
  ctx.closePath();
  ctx.fill();

  // Iconic asymmetric snap-brim: upturned back curl & sleek dipped front brim
  ctx.fillStyle = '#090D16';
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.moveTo(-17.2, -2.0);
  ctx.quadraticCurveTo(-12.2, 1.3, -5.8, 0.9);
  ctx.quadraticCurveTo(5.2, 0.2, 19.2, 3.8);
  ctx.quadraticCurveTo(15.6, 5.4, 8.2, 3.6);
  ctx.quadraticCurveTo(-3.2, 2.3, -13.8, 1.7);
  ctx.quadraticCurveTo(-17.6, 0.9, -17.2, -2.0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle top crease sheen
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(-6.2, -9.8);
  ctx.quadraticCurveTo(0, -8.4, 6.0, -9.6);
  ctx.stroke();

  ctx.restore();
}

export function renderStickman(
  ctx: CanvasRenderingContext2D,
  stickman: Stickman,
  _time: number,
  world?: DesktopWorld
): void {
  if (stickman.eliminated) return;
  if (world) {
    const paintApp = world.apps.find((a) => a.id === 'paint');
    if (
      paintApp &&
      (paintApp.status === 'closed' || paintApp.status === 'minimized') &&
      (world.savedPaintTraps ?? []).some((t) => t.targetStickmanId === stickman.id)
    ) {
      return;
    }
  }

  const p = stickman.points;
  const baseColor = stickman.visualProfile?.color ?? stickman.color;
  const col = stickman.hurtFlash > 0.25 ? '#EF4444' : baseColor;

  // Dash / Co-op boost motion trail
  for (const t of stickman.trail) {
    ctx.save();
    ctx.globalAlpha = t.alpha * 0.35;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(t.x, t.y - 12, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Super Power / Promoted aura
  if ((stickman.superPowerTimer ?? 0) > 0) {
    ctx.save();
    ctx.globalAlpha = 0.28 + Math.sin(_time * 12) * 0.12;
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(p.chest.x, p.chest.y + 4, 24, 34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Co-op jump boost ring flash beneath player
  if (stickman.coopBoostFlash > 0.05) {
    ctx.save();
    ctx.globalAlpha = stickman.coopBoostFlash * 0.75;
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(
      p.pelvis.x,
      p.pelvis.y + 28,
      20 + (1 - stickman.coopBoostFlash) * 26,
      7 + (1 - stickman.coopBoostFlash) * 8,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
    ctx.restore();
  }

  // Soft ground shadow (omitted when standing cleanly on in-page Warning/Shortcut/Text platforms)
  if (
    stickman.grounded &&
    !stickman.trappedInBin &&
    !isInPagePlatformKind(stickman.standingSurface?.kind)
  ) {
    const footMidX = (p.lFoot.x + p.rFoot.x) * 0.5;
    const footMaxY = Math.max(p.lFoot.y, p.rFoot.y) + 4;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.3)';
    ctx.beginPath();
    ctx.ellipse(footMidX, footMaxY, 15, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Back-layered Fedora Hat when reaching behind back at start of draw / end of tuck
  const showMoonwalkHat = Boolean(
    stickman.moonwalkHatVisible &&
      (stickman.moonwalkPhase ?? 'none') !== 'none' &&
      (stickman.moonwalkHatScale ?? 0) > 0.02
  );
  const hatFacing: 1 | -1 = (stickman.moonwalkFacing ?? stickman.facing) >= 0 ? 1 : -1;
  if (showMoonwalkHat && stickman.moonwalkHatBehindBack) {
    drawFedoraHat(
      ctx,
      stickman.moonwalkHatX ?? p.pelvis.x,
      stickman.moonwalkHatY ?? p.pelvis.y,
      stickman.moonwalkHatAngle ?? 0,
      stickman.moonwalkHatScale ?? 1,
      hatFacing
    );
  }

  // Back limbs (smooth continuous curves)
  drawSmoothLimb(ctx, p.pelvis.x, p.pelvis.y, p.lKnee.x, p.lKnee.y, p.lFoot.x, p.lFoot.y, 4.6, col);
  drawSmoothLimb(ctx, p.neck.x, p.neck.y, p.lElbow.x, p.lElbow.y, p.lHand.x, p.lHand.y, 4.1, col);

  // Smooth curved spine
  drawSmoothLimb(ctx, p.pelvis.x, p.pelvis.y, p.chest.x, p.chest.y, p.neck.x, p.neck.y, 5.2, col);

  // Front limbs (smooth continuous curves)
  drawSmoothLimb(ctx, p.pelvis.x, p.pelvis.y, p.rKnee.x, p.rKnee.y, p.rFoot.x, p.rFoot.y, 4.6, col);
  drawSmoothLimb(ctx, p.neck.x, p.neck.y, p.rElbow.x, p.rElbow.y, p.rHand.x, p.rHand.y, 4.1, col);

  // Colored ink residue on feet after stepping through melted ink puddles
  if ((stickman.footInkSteps ?? 0) > 0 && stickman.footInkColor) {
    const inkFrac = Math.min(1, (stickman.footInkSteps ?? 0) / 8);
    ctx.save();
    ctx.globalAlpha *= 0.35 + inkFrac * 0.65;
    ctx.fillStyle = stickman.footInkColor;
    ctx.beginPath();
    ctx.ellipse(p.lFoot.x, p.lFoot.y + 1, 3.6, 2.3, 0, 0, Math.PI * 2);
    ctx.ellipse(p.rFoot.x, p.rFoot.y + 1, 3.6, 2.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Black Sword held & swung by player (slung diagonally on back while carrying warning box/brush)
  if (stickman.hasSword) {
    const f = stickman.facing;
    const carryingOtherItem = Boolean(
      stickman.hasWarningBanner ||
        stickman.warningPickupReach?.active ||
        stickman.hasBrush ||
        stickman.brushPickupReach?.active ||
        stickman.hasPaintTool ||
        stickman.paintToolPickupReach?.active ||
        ((stickman.hasLetter || stickman.letterPickupReach?.active) &&
          stickman.swordSwingTimer <= 0)
    );

    if (carryingOtherItem) {
      const spineAngle = Math.atan2(p.neck.y - p.pelvis.y, p.neck.x - p.pelvis.x);
      const slingAngle = spineAngle + f * 0.36 + Math.PI;
      const hiltOriginX = p.neck.x - f * 7;
      const hiltOriginY = p.neck.y - 4;
      const bladeLen = 30;
      const hiltBack = 6;
      const baseX = hiltOriginX - Math.cos(slingAngle) * hiltBack;
      const baseY = hiltOriginY - Math.sin(slingAngle) * hiltBack;
      const tipX = hiltOriginX + Math.cos(slingAngle) * bladeLen;
      const tipY = hiltOriginY + Math.sin(slingAngle) * bladeLen;
      const perpX = -Math.sin(slingAngle);
      const perpY = Math.cos(slingAngle);

      ctx.save();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.lineTo(hiltOriginX, hiltOriginY);
      ctx.stroke();

      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(hiltOriginX + perpX * 5.0, hiltOriginY + perpY * 5.0);
      ctx.lineTo(hiltOriginX - perpX * 5.0, hiltOriginY - perpY * 5.0);
      ctx.stroke();

      ctx.strokeStyle = '#0B0F17';
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.moveTo(hiltOriginX, hiltOriginY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(hiltOriginX + Math.cos(slingAngle) * 4, hiltOriginY + Math.sin(slingAngle) * 4);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.restore();
    } else {
      const visualTurnF = stickman.turnVisualFacing ?? f;
      const visualDir: 1 | -1 = visualTurnF >= 0 ? 1 : -1;
      const inMoonwalkRender = (stickman.moonwalkPhase ?? 'none') !== 'none';
      const useRightSwordHand =
        stickman.pose === 'hang' && stickman.hangState?.active && stickman.hangState.gripHand
          ? stickman.hangState.gripHand === 'left'
          : inMoonwalkRender && stickman.moonwalkHandSide
            ? stickman.moonwalkHandSide === 'left'
            : stickman.swordSwingTimer > 0 || stickman.swordThrowAiming || stickman.backflipActive
              ? stickman.facing === 1
              : visualDir === 1;
      const swordHand = useRightSwordHand ? p.rHand : p.lHand;
      let swordAngle =
        stickman.swordSwingTimer > 0 || stickman.swordThrowAiming || stickman.backflipActive
          ? f === 1
            ? 0.32
            : Math.PI - 0.32
          : visualTurnF >= 0
            ? 0.32 + (1 - Math.abs(visualTurnF)) * 0.85
            : Math.PI - 0.32 - (1 - Math.abs(visualTurnF)) * 0.85;

      if (stickman.swordThrowAiming) {
        swordAngle = Math.atan2(stickman.swordThrowAimY, stickman.swordThrowAimX);
      } else if (stickman.swordSwingTimer > 0) {
        const swingP = 1 - Math.min(1, stickman.swordSwingTimer / 0.28);
        const combo = stickman.attackComboStep % 3;
        let localA = 0.32;
        if (combo === 1) {
          // Rising low-to-high reverse slash
          if (swingP < 0.24) {
            const w = swingP / 0.24;
            localA = 0.5 + 0.9 * w;
          } else if (swingP < 0.68) {
            const s = (swingP - 0.24) / 0.44;
            const ease = 1 - Math.pow(1 - s, 2.2);
            localA = 1.4 - 2.9 * ease;
          } else {
            const r = (swingP - 0.68) / 0.32;
            localA = -1.5 + 1.3 * r;
          }
        } else if (combo === 2) {
          // Forward thrust / horizontal cleave
          if (swingP < 0.22) {
            const w = swingP / 0.22;
            localA = 0.2 - 0.3 * w;
          } else if (swingP < 0.68) {
            const s = (swingP - 0.22) / 0.46;
            const ease = 1 - Math.pow(1 - s, 2.4);
            localA = -0.1 + 0.14 * ease;
          } else {
            const r = (swingP - 0.68) / 0.32;
            localA = 0.04 + 0.26 * r;
          }
        } else {
          // Overhead downward diagonal slash
          if (swingP < 0.24) {
            const w = swingP / 0.24;
            localA = -0.35 - 2.0 * w;
          } else if (swingP < 0.68) {
            const s = (swingP - 0.24) / 0.44;
            const ease = 1 - Math.pow(1 - s, 2.2);
            localA = -2.35 + 3.3 * ease;
          } else {
            const r = (swingP - 0.68) / 0.32;
            localA = 0.95 - 0.55 * r;
          }
        }
        swordAngle = f === 1 ? localA : Math.PI - localA;
      } else if (inMoonwalkRender) {
        swordAngle = Math.PI * 0.5 + f * 0.28;
      } else if (stickman.pose === 'hang') {
        const swSide = useRightSwordHand ? 1 : -1;
        const shimmyBlend = stickman.hangState?.active ? (stickman.hangState.shimmyActiveBlend ?? 0) : 0;
        const swayOff = (stickman.hangState?.swayAngle ?? 0) * 0.35;
        const downAngle = Math.PI * 0.5 - swSide * 0.12 + swayOff;
        const raisedAngle = swSide === 1 ? -0.42 : Math.PI + 0.42;
        swordAngle = downAngle + (raisedAngle - downAngle) * shimmyBlend;
      } else if (stickman.pose === 'run') {
        swordAngle =
          visualTurnF >= 0
            ? -2.38 + (1 - Math.abs(visualTurnF)) * 0.75
            : Math.PI + 2.38 - (1 - Math.abs(visualTurnF)) * 0.75;
      } else if (stickman.backflipActive && stickman.backflipAngle != null) {
        swordAngle += stickman.backflipAngle;
      }

      const bladeLen = 32;
      const hiltBack = 6;
      const baseX = swordHand.x - Math.cos(swordAngle) * hiltBack;
      const baseY = swordHand.y - Math.sin(swordAngle) * hiltBack;
      const tipX = swordHand.x + Math.cos(swordAngle) * bladeLen;
      const tipY = swordHand.y + Math.sin(swordAngle) * bladeLen;
      const perpX = -Math.sin(swordAngle);
      const perpY = Math.cos(swordAngle);

      ctx.save();

      // Hilt grip behind hand
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.lineTo(swordHand.x, swordHand.y);
      ctx.stroke();

      // Crossguard
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(swordHand.x + perpX * 5.5, swordHand.y + perpY * 5.5);
      ctx.lineTo(swordHand.x - perpX * 5.5, swordHand.y - perpY * 5.5);
      ctx.stroke();

      // Bold Black Blade with crisp edge sheen
      ctx.strokeStyle = '#0B0F17';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(swordHand.x, swordHand.y);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(swordHand.x + Math.cos(swordAngle) * 4, swordHand.y + Math.sin(swordAngle) * 4);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Secret Paintbrush held by stickman when taken from Amazing Store page
  if (stickman.hasBrush) {
    const brushTurnF = stickman.turnVisualFacing ?? stickman.facing;
    const inMoonwalkBrush = (stickman.moonwalkPhase ?? 'none') !== 'none' && stickman.moonwalkHandSide;
    const brushHand = inMoonwalkBrush
      ? stickman.moonwalkHandSide === 'right'
        ? p.lHand
        : p.rHand
      : stickman.brushThrowAiming || stickman.backflipActive
        ? stickman.facing === 1
          ? p.rHand
          : p.lHand
        : brushTurnF >= 0
          ? p.rHand
          : p.lHand;
    let brushAngle =
      stickman.brushThrowAiming || stickman.backflipActive
        ? stickman.facing === 1
          ? -0.45
          : Math.PI + 0.45
        : brushTurnF >= 0
          ? -0.45 - (1 - Math.abs(brushTurnF)) * 0.7
          : Math.PI + 0.45 + (1 - Math.abs(brushTurnF)) * 0.7;
    if (stickman.brushThrowAiming) {
      brushAngle = Math.atan2(
        stickman.brushThrowAimY ?? 0,
        stickman.brushThrowAimX ?? stickman.facing
      );
    } else if (stickman.backflipActive && stickman.backflipAngle != null) {
      brushAngle += stickman.backflipAngle;
    }
    drawPaintbrushVector(ctx, brushHand.x, brushHand.y, brushAngle, 1.12, false);
  }

  // Notepad Letter Tile held by stickman
  if (stickman.hasLetter && stickman.carriedLetterChar) {
    const letterTurnF = stickman.turnVisualFacing ?? stickman.facing;
    const isSwingingSwordWithLetter = stickman.hasSword && stickman.swordSwingTimer > 0;
    const inMoonwalkLetter = (stickman.moonwalkPhase ?? 'none') !== 'none' && stickman.moonwalkHandSide;
    const letterHand = inMoonwalkLetter
      ? stickman.moonwalkHandSide === 'right'
        ? p.lHand
        : p.rHand
      : isSwingingSwordWithLetter
        ? stickman.facing === 1
          ? p.lHand
          : p.rHand
        : stickman.letterThrowAiming || stickman.backflipActive
          ? stickman.facing === 1
            ? p.rHand
            : p.lHand
          : letterTurnF >= 0
            ? p.rHand
            : p.lHand;
    const tileAngle =
      stickman.backflipActive && stickman.backflipAngle != null ? stickman.backflipAngle : 0;
    drawLetterTile(ctx, letterHand.x, letterHand.y - 5, stickman.carriedLetterChar, tileAngle, false);

    if (stickman.letterThrowAiming) {
      const ax = stickman.letterThrowAimX ?? stickman.facing;
      const ay = stickman.letterThrowAimY ?? -0.22;
      const mag = Math.hypot(ax, ay) || 1;
      const nx = ax / mag;
      const ny = ay / mag;
      const startX = letterHand.x + nx * 12;
      const startY = letterHand.y - 5 + ny * 12;
      const endX = startX + nx * 28;
      const endY = startY + ny * 28;
      ctx.save();
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      ctx.setLineDash([]);
      const ang = Math.atan2(ny, nx);
      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.moveTo(endX + Math.cos(ang) * 5, endY + Math.sin(ang) * 5);
      ctx.lineTo(endX + Math.cos(ang + 2.4) * 5.5, endY + Math.sin(ang + 2.4) * 5.5);
      ctx.lineTo(endX + Math.cos(ang - 2.4) * 5.5, endY + Math.sin(ang - 2.4) * 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Paint Studio Tool held by stickman (Eyedropper / Eraser / Brush / Fill / Shapes)
  if (stickman.hasPaintTool && stickman.carriedPaintToolId) {
    const toolTurnF = stickman.turnVisualFacing ?? stickman.facing;
    const inMoonwalkTool = (stickman.moonwalkPhase ?? 'none') !== 'none' && stickman.moonwalkHandSide;
    const isUsingTool = (stickman.paintToolUseTimer ?? 0) > 0;
    const toolHand = inMoonwalkTool
      ? stickman.moonwalkHandSide === 'right'
        ? p.lHand
        : p.rHand
      : isUsingTool || stickman.paintToolThrowAiming || stickman.backflipActive
        ? stickman.facing === 1
          ? p.rHand
          : p.lHand
        : toolTurnF >= 0
          ? p.rHand
          : p.lHand;
    let toolAngle =
      isUsingTool
        ? stickman.facing === 1
          ? 0.08
          : Math.PI - 0.08
        : stickman.paintToolThrowAiming || stickman.backflipActive
          ? stickman.facing === 1
            ? -0.35
            : Math.PI + 0.35
          : toolTurnF >= 0
            ? -0.35
            : Math.PI + 0.35;
    if (stickman.paintToolThrowAiming) {
      toolAngle = Math.atan2(
        stickman.paintToolThrowAimY ?? -0.15,
        stickman.paintToolThrowAimX ?? stickman.facing
      );
    } else if (stickman.backflipActive && stickman.backflipAngle != null) {
      toolAngle += stickman.backflipAngle;
    }
    const carriedDropper =
      stickman.carriedPaintToolId === 'eyedropper'
        ? world?.paintTools?.find((t) => t.id === 'eyedropper')
        : undefined;
    const carriedWaterRatio = carriedDropper
      ? Math.max(
          0,
          Math.min(1, (carriedDropper.waterLevel ?? 100) / Math.max(1, carriedDropper.maxWaterLevel ?? 100))
        )
      : undefined;
    drawPaintToolVector(
      ctx,
      stickman.carriedPaintToolId,
      toolHand.x,
      toolHand.y,
      toolAngle,
      1.08,
      false,
      isUsingTool,
      carriedWaterRatio
    );

    if (stickman.paintToolThrowAiming) {
      const ax = stickman.paintToolThrowAimX ?? stickman.facing;
      const ay = stickman.paintToolThrowAimY ?? -0.15;
      const mag = Math.hypot(ax, ay) || 1;
      const nx = ax / mag;
      const ny = ay / mag;
      const startX = toolHand.x + nx * 12;
      const startY = toolHand.y + ny * 12;
      const endX = startX + nx * 28;
      const endY = startY + ny * 28;
      ctx.save();
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      ctx.setLineDash([]);
      const ang = Math.atan2(ny, nx);
      ctx.fillStyle = '#0284C7';
      ctx.beginPath();
      ctx.moveTo(endX + Math.cos(ang) * 5, endY + Math.sin(ang) * 5);
      ctx.lineTo(endX + Math.cos(ang + 2.4) * 5.5, endY + Math.sin(ang + 2.4) * 5.5);
      ctx.lineTo(endX + Math.cos(ang - 2.4) * 5.5, endY + Math.sin(ang - 2.4) * 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Head (completely outline-free: hollow ring for Player, solid head for Partner)
  const hr = p.head.radius;
  ctx.save();
  ctx.translate(p.head.x, p.head.y);
  ctx.scale(stickman.squashX, stickman.squashY);

  const isHollowHead = stickman.visualProfile
    ? stickman.visualProfile.headStyle === 'hollow'
    : stickman.hollowHead;

  if (isHollowHead) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 4.4;
    ctx.beginPath();
    ctx.arc(0, 0, hr - 1.5, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, hr - 1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Front-layered Michael Jackson Fedora Hat (drawn cleanly atop tilted head & held on brim)
  if (showMoonwalkHat && !stickman.moonwalkHatBehindBack) {
    drawFedoraHat(
      ctx,
      stickman.moonwalkHatX ?? p.head.x,
      stickman.moonwalkHatY ?? p.head.y - hr,
      stickman.moonwalkHatAngle ?? 0,
      stickman.moonwalkHatScale ?? 1,
      hatFacing
    );
    const hatGripHand =
      (stickman.moonwalkHandSide ?? (hatFacing === 1 ? 'right' : 'left')) === 'right'
        ? p.rHand
        : p.lHand;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(hatGripHand.x, hatGripHand.y, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function renderParticles(ctx: CanvasRenderingContext2D, pool: Particle[]): void {
  ctx.save();
  for (let i = 0; i < pool.length; i++) {
    const pt = pool[i];
    if (!pt.active) continue;
    ctx.globalAlpha = Math.max(0, pt.alpha);
    if (pt.kind === 'ring') {
      ctx.strokeStyle = pt.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function renderDrawnCreatures(
  ctx: CanvasRenderingContext2D,
  creatures: DrawnCreatureState[],
  filterFn?: (creature: DrawnCreatureState) => boolean
): void {
  for (const creature of creatures) {
    if (filterFn && !filterFn(creature)) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const col = creature.hitFlash > 0.2 ? '#EF4444' : creature.color;
    const isActive = creature.status === 'active';
    const mask = creature.drawnPointMask;
    const isSwordsman = creature.kind === 'blackSwordsman';
    const isColossus = creature.kind === 'inkColossus';
    const core = mask[0]
      ? creature.points[0]
      : creature.points[mask.findIndex(Boolean)] ?? creature.points[0];

    // Subtle ground shadow when alive on desktop
    if (isActive && creature.grounded && core) {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
      ctx.beginPath();
      ctx.ellipse(core.x, core.y + (isColossus ? 34 : 22), isColossus ? 28 : 18, isColossus ? 5.8 : 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const segKey = (a: number, b: number) => (a <= b ? `${a}-${b}` : `${b}-${a}`);

    // Ink Colossus armored carapace torso & heavy beast anatomy (distinct non-stickman silhouette)
    if (isColossus) {
      const p0 = creature.points[0];
      const p1 = creature.points[1];
      const p2 = creature.points[2];
      const p4 = creature.points[4];
      const p6 = creature.points[6];
      const hasSpineSeg = creature.drawnSegments.some(
        (s) => (s.a === 1 && s.b === 0) || (s.a === 0 && s.b === 1)
      );
      if (p0 && p1 && p2 && mask[0] && mask[1] && mask[2] && hasSpineSeg) {
        const torsoMelt = Math.max(
          creature.segmentMelt?.[segKey(1, 0)] ?? 0,
          creature.segmentMelt?.[segKey(2, 1)] ?? 0
        );
        const lShX = mask[4] && p4 ? p4.x : p1.x - 16;
        const lShY = mask[4] && p4 ? p4.y : p1.y - 4;
        const rShX = mask[6] && p6 ? p6.x : p1.x + 16;
        const rShY = mask[6] && p6 ? p6.y : p1.y - 4;
        const torsoFill =
          creature.hitFlash > 0.2
            ? '#DC2626'
            : torsoMelt > 0.45
              ? '#1E3A8A'
              : '#1E1B4B';
        const carapaceTrim =
          creature.hitFlash > 0.2 ? '#FCA5A5' : torsoMelt > 0.45 ? '#38BDF8' : col;

        ctx.save();
        if (torsoMelt > 0.02) ctx.globalAlpha *= Math.max(0.45, 1 - torsoMelt * 0.4);

        // Broad armored beast carapace silhouette
        ctx.fillStyle = torsoFill;
        ctx.strokeStyle = carapaceTrim;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(p2.x - 7, p2.y - 2);
        ctx.lineTo(p2.x + 7, p2.y - 2);
        ctx.lineTo(rShX + 6, rShY + 2);
        ctx.lineTo(rShX + 2, p1.y + 8);
        ctx.lineTo(p0.x + 11, p0.y + 2);
        ctx.lineTo(p0.x, p0.y + 5);
        ctx.lineTo(p0.x - 11, p0.y + 2);
        ctx.lineTo(lShX - 2, p1.y + 8);
        ctx.lineTo(lShX - 6, lShY + 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Segmented chest chitin rib plates + dorsal ridge spikes
        ctx.strokeStyle = 'rgba(196, 181, 253, 0.42)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(lShX + 4, p1.y - 1);
        ctx.lineTo(p1.x, p1.y + 3);
        ctx.lineTo(rShX - 4, p1.y - 1);
        ctx.moveTo(p0.x - 7, (p0.y + p1.y) * 0.5);
        ctx.lineTo(p0.x, (p0.y + p1.y) * 0.5 + 3);
        ctx.lineTo(p0.x + 7, (p0.y + p1.y) * 0.5);
        ctx.stroke();

        // Armored shoulder pauldrons when drawn
        for (const shPt of [mask[4] ? p4 : null, mask[6] ? p6 : null]) {
          if (!shPt) continue;
          ctx.fillStyle = carapaceTrim;
          ctx.beginPath();
          ctx.ellipse(shPt.x, shPt.y, 7.2, 5.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0F172A';
          ctx.beginPath();
          ctx.arc(shPt.x, shPt.y, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Subtle skid streaks behind sliding drawn entities missing/melted legs
    if (isActive && creature.isSliding && creature.grounded && core) {
      const fDir = creature.facing >= 0 ? 1 : -1;
      const skidY = core.y + (creature.kind === 'inkHound' ? 16 : isColossus ? 34 : 24);
      ctx.save();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.34)';
      ctx.lineWidth = isColossus ? 4.2 : 2.6;
      ctx.beginPath();
      ctx.moveTo(core.x - fDir * 6, skidY);
      ctx.lineTo(core.x - fDir * (22 + Math.min(18, (creature.skidTimer ?? 0) * 28)), skidY);
      ctx.stroke();
      ctx.restore();
    }

    // All completed permanent strokes (honoring contact-accurate gaps & localized water-melt spots)
    for (const seg of creature.drawnSegments) {
      const pA = creature.points[seg.a];
      const pB = creature.points[seg.b];
      if (!pA || !pB) continue;
      let ax = pA.x;
      let ay = pA.y;
      let bx = pB.x;
      let by = pB.y;
      if (isSwordsman && (seg.a === creature.headPointIndex || seg.b === creature.headPointIndex)) {
        const dx = bx - ax;
        const dy = by - ay;
        const dist = Math.hypot(dx, dy) || 1;
        const headR = (creature.points[creature.headPointIndex]?.radius ?? 10) - 1.5;
        if (seg.a === creature.headPointIndex && dist > headR) {
          ax += (dx / dist) * headR;
          ay += (dy / dist) * headR;
        } else if (seg.b === creature.headPointIndex && dist > headR) {
          bx -= (dx / dist) * headR;
          by -= (dy / dist) * headR;
        }
      }
      const key = segKey(seg.a, seg.b);
      const localSpots = creature.segmentMeltSpots?.[key] ?? [];
      const gaps = creature.segmentGaps?.[key];
      const intervals = getSolidRemainingIntervals(gaps);
      const rawMelt = Math.max(0, Math.min(1, creature.segmentMelt?.[key] ?? 0));
      const fallbackMelt = localSpots.length === 0 ? rawMelt : 0;
      const isSwordSeg = isSwordsman && (seg.a === 12 || seg.b === 12);
      const isClubSeg = isColossus && (seg.a === 12 || seg.b === 12);
      const isHornSeg = isColossus && (seg.a === 13 || seg.b === 13 || seg.a === 14 || seg.b === 14);
      const baseStroke = isSwordSeg || isClubSeg
        ? creature.hitFlash > 0.2
          ? '#EF4444'
          : isClubSeg
            ? '#1E1B4B'
            : '#0B0F17'
        : isHornSeg
          ? creature.hitFlash > 0.2
            ? '#FCA5A5'
            : '#312E81'
          : col;
      const baseWidth = isClubSeg
        ? 7.2
        : isSwordSeg
          ? 4.4
          : isHornSeg
            ? 6.4
            : isColossus
              ? 8.8
              : isSwordsman
                ? 4.8
                : 4.0;

      for (const iv of intervals) {
        const sax = ax + (bx - ax) * iv.u0;
        const say = ay + (by - ay) * iv.u0;
        const sbx = ax + (bx - ax) * iv.u1;
        const sby = ay + (by - ay) * iv.u1;
        const strokeCol =
          fallbackMelt > 0.52 ? '#0284C7' : fallbackMelt > 0.12 ? '#1E3A5F' : baseStroke;

        ctx.save();
        if (fallbackMelt > 0.02) {
          ctx.globalAlpha *= Math.max(0.42, 1 - fallbackMelt * 0.45);
        }
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = baseWidth * (1 - fallbackMelt * 0.28);
        ctx.beginPath();
        ctx.moveTo(sax, say);
        if (fallbackMelt > 0.08) {
          const midX = (sax + sbx) * 0.5;
          const midY = (say + sby) * 0.5 + fallbackMelt * 7.5;
          ctx.quadraticCurveTo(midX, midY, sbx, sby);
        } else if (isHornSeg && iv.u0 <= 0.05 && iv.u1 >= 0.95) {
          const ctrlX = sax + (sbx - sax) * 0.35 + (sbx >= sax ? 5 : -5);
          const ctrlY = Math.min(say, sby) + 4;
          ctx.quadraticCurveTo(ctrlX, ctrlY, sbx, sby);
        } else {
          ctx.lineTo(sbx, sby);
        }
        ctx.stroke();

        if (isHornSeg && fallbackMelt < 0.7 && iv.u0 <= 0.05 && iv.u1 >= 0.95) {
          ctx.strokeStyle = creature.hitFlash > 0.2 ? '#FEF08A' : '#DDD6FE';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          const ctrlX = sax + (sbx - sax) * 0.35 + (sbx >= sax ? 5 : -5);
          const ctrlY = Math.min(say, sby) + 4;
          ctx.moveTo(sax, say);
          ctx.quadraticCurveTo(ctrlX, ctrlY, sbx, sby);
          ctx.stroke();
        }

        if (fallbackMelt > 0.15) {
          ctx.fillStyle = '#38BDF8';
          ctx.beginPath();
          ctx.arc((sax + sbx) * 0.5, (say + sby) * 0.5 + fallbackMelt * 5.2, 1.8 + fallbackMelt * 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Render localized dynamic water-melt spots right at contacted u positions
      for (const spot of localSpots) {
        const d = Math.max(0, Math.min(1.2, spot.depth));
        if (d <= 0.05) continue;
        const mx = ax + (bx - ax) * spot.u;
        const my = ay + (by - ay) * spot.u;
        ctx.save();
        ctx.fillStyle = d > 0.45 ? '#0284C7' : baseStroke;
        ctx.globalAlpha *= Math.max(0.42, 0.92 - d * 0.35);
        ctx.beginPath();
        ctx.ellipse(mx, my + d * 3.5, Math.max(1.8, baseWidth * 0.55), Math.max(2.2, baseWidth * 0.65 + d * 4.0), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(mx, my + d * 5.5 + 1.4, 1.6 + Math.min(1, d) * 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const tipIntact = !gaps || gaps.every((g) => g.u1 < 0.85);
      if (tipIntact && isSwordSeg && rawMelt < 0.75) {
        ctx.strokeStyle = rawMelt > 0.2 ? '#7DD3FC' : '#94A3B8';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
      } else if (tipIntact && isClubSeg && rawMelt < 0.75) {
        const clubHead = seg.b === 12 ? pB : pA;
        const shaftFrom = seg.b === 12 ? pA : pB;
        const maceAngle = Math.atan2(clubHead.y - shaftFrom.y, clubHead.x - shaftFrom.x);
        const cr = 8.4 * (1 - rawMelt * 0.22);
        ctx.save();
        ctx.translate(clubHead.x, clubHead.y);
        ctx.rotate(maceAngle);
        ctx.fillStyle = creature.hitFlash > 0.2 ? '#EF4444' : '#1E1B4B';
        ctx.strokeStyle = rawMelt > 0.2 ? '#7DD3FC' : '#A78BFA';
        ctx.lineWidth = 1.6;
        // Spiked flanged war-mace head
        ctx.beginPath();
        for (let sp = 0; sp < 8; sp++) {
          const ang = (sp * Math.PI) / 4;
          const rad = sp % 2 === 0 ? cr + 3.4 : cr * 0.76;
          const vx = Math.cos(ang) * rad;
          const vy = Math.sin(ang) * rad;
          if (sp === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // In-progress live ink stroke currently being drawn by the Cursor
    if (creature.status === 'drawing') {
      const step = creature.steps[creature.completedSteps];
      if (step && creature.stepProgress > 0.01) {
        const t = Math.min(1, creature.stepProgress);
        if (step.kind === 'circle' && step.circlePointIndex !== undefined) {
          const center = creature.points[step.circlePointIndex];
          const r = step.circleRadius ?? 8;
          if (center) {
            ctx.strokeStyle = col;
            ctx.lineWidth = isColossus ? 5.6 : isSwordsman ? 4.4 : 3.8;
            ctx.beginPath();
            if (isColossus) {
              // Angular armored beast skull outline while sketching
              const pts: Array<[number, number]> = [
                [center.x - r * 0.9, center.y - r * 0.45],
                [center.x, center.y - r * 0.95],
                [center.x + r * 0.9, center.y - r * 0.45],
                [center.x + r * 0.75, center.y + r * 0.65],
                [center.x, center.y + r * 0.95],
                [center.x - r * 0.75, center.y + r * 0.65],
              ];
              const edgeCount = pts.length;
              const prog = t * edgeCount;
              const full = Math.min(edgeCount - 1, Math.floor(prog));
              const frac = prog - full;
              ctx.moveTo(pts[0][0], pts[0][1]);
              for (let k = 1; k <= full; k++) ctx.lineTo(pts[k][0], pts[k][1]);
              const nextP = pts[(full + 1) % edgeCount];
              const prevP = pts[full];
              ctx.lineTo(prevP[0] + (nextP[0] - prevP[0]) * frac, prevP[1] + (nextP[1] - prevP[1]) * frac);
            } else {
              ctx.arc(center.x, center.y, r - 1.5, -Math.PI * 0.5, -Math.PI * 0.5 + t * Math.PI * 2);
            }
            ctx.stroke();
          }
        } else {
          const trace =
            step.tracePoints && step.tracePoints.length >= 2
              ? step.tracePoints
              : step.segments.length > 0
                ? [step.segments[0].a, step.segments[0].b]
                : [];
          if (trace.length >= 2) {
            const segCount = trace.length - 1;
            const scaled = t * segCount;
            const curIdx = Math.min(segCount - 1, Math.floor(scaled));
            const localT = scaled - curIdx;
            ctx.strokeStyle = col;
            ctx.lineWidth =
              step.label === 'club'
                ? 7.8
                : step.label === 'sword'
                  ? 4.4
                  : isColossus
                    ? 8.0
                    : isSwordsman
                      ? 4.8
                      : 4.0;
            ctx.beginPath();
            const startP = creature.points[trace[0]];
            if (startP) {
              ctx.moveTo(startP.x, startP.y);
              for (let k = 0; k < curIdx; k++) {
                const nextP = creature.points[trace[k + 1]];
                if (nextP) ctx.lineTo(nextP.x, nextP.y);
              }
              const pA = creature.points[trace[curIdx]];
              const pB = creature.points[trace[curIdx + 1]];
              if (pA && pB) {
                ctx.lineTo(pA.x + (pB.x - pA.x) * localT, pA.y + (pB.y - pA.y) * localT);
              }
              ctx.stroke();
            }
          }
        }
      }
    }

    // Draw articulated head once drawnPointMask covers headPointIndex (and not erased)
    const head = creature.points[creature.headPointIndex];
    const headMelt = Math.max(0, Math.min(1, creature.headMelt ?? 0));
    if (head && mask[creature.headPointIndex] && !creature.headErased) {
      const hy = head.y + headMelt * 4.5;
      const headStrokeCol = headMelt > 0.52 ? '#0284C7' : headMelt > 0.12 ? '#1E3A5F' : col;
      ctx.save();
      if (headMelt > 0.02) {
        ctx.globalAlpha *= Math.max(0.45, 1 - headMelt * 0.42);
      }
      if (isColossus) {
        // Solid horned armored beast skull / gargoyle head (never a stickman ring)
        const hr = Math.max(9.5, head.radius) * (1 - headMelt * 0.14);
        const dir = creature.facing >= 0 ? 1 : -1;
        ctx.fillStyle = creature.hitFlash > 0.2 ? '#DC2626' : headMelt > 0.48 ? '#0284C7' : '#1E1B4B';
        ctx.strokeStyle = headStrokeCol;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(head.x - dir * hr * 0.85, hy - hr * 0.55);
        ctx.lineTo(head.x + dir * hr * 0.25, hy - hr * 1.05);
        ctx.lineTo(head.x + dir * hr * 1.15, hy - hr * 0.25);
        ctx.lineTo(head.x + dir * hr * 0.95, hy + hr * 0.65);
        ctx.lineTo(head.x - dir * hr * 0.25, hy + hr * 0.92);
        ctx.lineTo(head.x - dir * hr * 0.95, hy + hr * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing fierce beast eye visor slit + fang notch
        if (isActive) {
          ctx.fillStyle = creature.hitFlash > 0.2 ? '#FEF08A' : '#FDE047';
          ctx.beginPath();
          ctx.moveTo(head.x + dir * 2.0, hy - 2.6);
          ctx.lineTo(head.x + dir * (hr * 0.88), hy - 0.8);
          ctx.lineTo(head.x + dir * 2.5, hy + 1.2);
          ctx.closePath();
          ctx.fill();
        }
      } else if (isSwordsman) {
        // Hollow stickman ring head (exclusive to Black Swordsman stick-figure sketch)
        ctx.strokeStyle = headStrokeCol;
        ctx.lineWidth = 4.4 * (1 - headMelt * 0.25);
        ctx.beginPath();
        ctx.ellipse(
          head.x,
          hy,
          (head.radius - 1.5) * (1 + headMelt * 0.18),
          (head.radius - 1.5) * (1 - headMelt * 0.14),
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();
      } else {
        // Ink Hound sketched animal head
        ctx.fillStyle = headStrokeCol;
        ctx.beginPath();
        ctx.ellipse(
          head.x,
          hy,
          head.radius * (1 + headMelt * 0.16),
          head.radius * (1 - headMelt * 0.12),
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();

        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(head.x + creature.facing * 2.4, hy - 1.2, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      // Localized melt spots on contacted head edge
      if (creature.headMeltSpots && creature.headMeltSpots.length > 0) {
        for (const hSpot of creature.headMeltSpots) {
          const ang = hSpot.angle;
          const hr = Math.max(7, head.radius - 1);
          const hx = head.x + Math.cos(ang) * hr;
          const hSy = hy + Math.sin(ang) * hr;
          const d = Math.max(0, Math.min(1, hSpot.depth));
          ctx.fillStyle = d > 0.45 ? '#0284C7' : '#38BDF8';
          ctx.beginPath();
          ctx.arc(hx, hSy + d * 3.5, 1.8 + d * 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Clawed gauntlets & heavy horned beast boots on Ink Colossus extremities (5, 7, 9, 11)
    if (isColossus) {
      for (const fi of [9, 11]) {
        const fpt = mask[fi] ? creature.points[fi] : undefined;
        if (!fpt) continue;
        ctx.fillStyle = '#1E1B4B';
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(fpt.x + creature.facing * 2, fpt.y, 6.2, 3.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      for (const hi of [5, 7]) {
        const hpt = mask[hi] ? creature.points[hi] : undefined;
        if (!hpt) continue;
        ctx.fillStyle = '#312E81';
        ctx.beginPath();
        ctx.arc(hpt.x, hpt.y, 4.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (!isSwordsman) {
      ctx.fillStyle = col;
      for (let i = 0; i < creature.points.length; i++) {
        if (!mask[i] || i === creature.headPointIndex) continue;
        const pt = creature.points[i];
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Colored ink residue on drawn creature feet after walking through a puddle
    if (isActive && (creature.footInkSteps ?? 0) > 0 && creature.footInkColor) {
      const footIndices = creature.kind === 'inkHound' ? [8, 9, 10, 11] : [9, 11];
      ctx.save();
      ctx.globalAlpha *= Math.min(1, 0.35 + ((creature.footInkSteps ?? 0) / 8) * 0.65);
      ctx.fillStyle = creature.footInkColor;
      for (const fi of footIndices) {
        const fpt = mask[fi] ? creature.points[fi] : undefined;
        if (!fpt) continue;
        ctx.beginPath();
        ctx.ellipse(fpt.x, fpt.y + 1, isColossus ? 4.6 : 3.2, isColossus ? 2.8 : 2.1, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Water & dissolved-ink droplets dripping off eroded parts
    if (creature.waterDrips && creature.waterDrips.length > 0) {
      for (const d of creature.waterDrips) {
        const alpha = Math.max(0, 1 - d.life / Math.max(0.05, d.maxLife));
        ctx.save();
        ctx.globalAlpha *= alpha * 0.9;
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, 1.9, 3.1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  }
}

export function renderDroppedSwords(
  ctx: CanvasRenderingContext2D,
  cursor: CursorEnemyState,
  player?: Stickman,
  filter?: (sword: CursorEnemyState['droppedSwords'][number]) => boolean
): void {
  for (const sw of cursor.droppedSwords) {
    if (filter && !filter(sw)) continue;

    const canPickUp =
      player &&
      !player.hasSword &&
      Math.hypot(sw.x - player.points.pelvis.x, sw.y - (player.points.pelvis.y + 8)) < 64;

    if (canPickUp) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, 18 + Math.sin(sw.glowPhase * 1.2) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(sw.x, sw.y);
    ctx.rotate(sw.angle);

    const pulse = 0.55 + Math.sin(sw.glowPhase) * 0.25;
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = canPickUp ? '#38BDF8' : '#94A3B8';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-sw.length * 0.45, 0);
    ctx.lineTo(sw.length * 0.55, 0);
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#0B0F17';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(-sw.length * 0.45, 0);
    ctx.lineTo(sw.length * 0.55, 0);
    ctx.stroke();

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-sw.length * 0.25, -0.8);
    ctx.lineTo(sw.length * 0.55, -0.8);
    ctx.stroke();

    // Hilt crossguard
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-sw.length * 0.26, -6);
    ctx.lineTo(-sw.length * 0.26, 6);
    ctx.stroke();
    ctx.restore();
  }
}

export function renderSecretBrush(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  filter?: (brush: SecretBrushState) => boolean
): void {
  const brush = world.browser.secretBrush;
  if (
    brush.status !== 'thrown' &&
    brush.status !== 'returning' &&
    brush.status !== 'dissolving'
  ) {
    return;
  }
  if (filter && !filter(brush)) return;

  ctx.save();
  if (brush.status === 'dissolving') {
    const progress = Math.max(
      0,
      Math.min(1, brush.dissolveTimer / Math.max(0.1, brush.dissolveDuration))
    );
    ctx.globalAlpha = Math.max(0.05, 1 - progress);
  }
  drawPaintbrushVector(ctx, brush.x, brush.y, brush.angle, Math.max(1.05, brush.scale || 1.12), false);
  ctx.restore();
}

function drawLetterTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  char: string,
  angle = 0,
  highlighted = false
): void {
  const w = 16;
  const h = 18;
  ctx.save();
  ctx.translate(x, y);
  if (Math.abs(angle) > 0.001) {
    ctx.rotate(angle);
  }
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  roundedRectPath(ctx, -w * 0.5 + 1, -h * 0.5 + 2, w, h, 4);
  ctx.fill();

  roundedRectPath(ctx, -w * 0.5, -h * 0.5, w, h, 4);
  ctx.fillStyle = highlighted ? '#E0F2FE' : '#FFFDF8';
  ctx.fill();
  ctx.strokeStyle = highlighted ? '#0284C7' : '#334155';
  ctx.lineWidth = highlighted ? 1.8 : 1.4;
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12.5px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(char, 0, 4.5);
  ctx.restore();
}

export function renderNotepadLetters(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  filter?: (letter: NotepadLetterEntity) => boolean
): void {
  const letters = world.notepad?.letters;
  if (!letters || letters.length === 0) return;
  for (const letter of letters) {
    if (letter.status !== 'thrown') continue;
    if (filter && !filter(letter)) continue;
    drawLetterTile(ctx, letter.x, letter.y, letter.char, letter.angle, false);
  }
}

function drawPaintToolVector(
  ctx: CanvasRenderingContext2D,
  toolId: PaintToolId,
  x: number,
  y: number,
  angle = 0,
  scale = 1,
  highlighted = false,
  isSpraying = false,
  waterRatio?: number
): void {
  drawSharedPaintToolIcon(ctx, toolId, x, y, scale, angle, {
    highlighted,
    isSpraying,
    waterRatio,
  });
}

export function renderPaintTools(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  filter?: (tool: NonNullable<DesktopWorld['paintTools']>[number]) => boolean
): void {
  const tools = world.paintTools;
  if (!tools || tools.length === 0) return;
  for (const t of tools) {
    if (t.status !== 'thrown') continue;
    if (filter && !filter(t)) continue;
    const waterRatio =
      t.id === 'eyedropper'
        ? Math.max(0, Math.min(1, (t.waterLevel ?? 100) / Math.max(1, t.maxWaterLevel ?? 100)))
        : undefined;
    drawPaintToolVector(ctx, t.id, t.x, t.y, t.angle, 1.08, false, false, waterRatio);
  }
}

export function renderWaterSprayDroplets(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld
): void {
  const droplets = world.paintWaterDroplets;
  if (!droplets || droplets.length === 0) return;
  ctx.save();
  for (const d of droplets) {
    const fade = Math.max(0, 1 - d.life / Math.max(0.05, d.maxLife));
    const ang = Math.atan2(d.vy, d.vx);
    ctx.save();
    ctx.globalAlpha = Math.min(0.95, 0.55 + fade * 0.45);
    ctx.translate(d.x, d.y);
    ctx.rotate(ang);
    ctx.fillStyle = '#38BDF8';
    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, d.radius * 1.45, d.radius * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#E0F2FE';
    ctx.beginPath();
    ctx.arc(d.radius * 0.45, -d.radius * 0.2, Math.max(0.9, d.radius * 0.32), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function renderFallingInkDrips(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  filter?: (drip: NonNullable<DesktopWorld['fallingInkDrips']>[number]) => boolean
): void {
  const drips = world.fallingInkDrips;
  if (!drips || drips.length === 0) return;
  ctx.save();
  for (const d of drips) {
    if (filter && !filter(d)) continue;
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.radius * 0.85, d.radius * 1.45, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function renderInkPuddlesAndFootprints(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  surfaceKind: 'desktop' | 'top' | 'inner',
  appId: AppId | null = null
): void {
  const puddles = world.inkPuddles;
  const footprints = world.inkFootprints;
  const hasPuddles =
    Boolean(puddles && puddles.length > 0) &&
    puddles!.some(
      (p) => p.surfaceKind === surfaceKind && (surfaceKind !== 'inner' || p.appId === appId)
    );
  const hasFootprints =
    Boolean(footprints && footprints.length > 0) &&
    footprints!.some(
      (fp) => fp.surfaceKind === surfaceKind && (surfaceKind !== 'inner' || fp.appId === appId)
    );
  if (!hasPuddles && !hasFootprints) return;

  ctx.save();
  if (surfaceKind === 'inner' && appId) {
    const app = world.apps.find((a) => a.id === appId);
    if (app) {
      const r = app.currentRect;
      ctx.beginPath();
      ctx.rect(r.x + 2, r.y + WINDOW_TITLEBAR_HEIGHT, Math.max(0, r.width - 4), Math.max(0, r.height - WINDOW_TITLEBAR_HEIGHT));
      ctx.clip();
    }
  } else {
    ctx.beginPath();
    ctx.rect(0, 0, world.width, world.height);
    ctx.clip();
  }

  if (puddles) {
    for (const p of puddles) {
      if (p.surfaceKind !== surfaceKind) continue;
      if (surfaceKind === 'inner' && p.appId !== appId) continue;
      if (p.alpha <= 0.01) continue;
      const rx = p.radius;
      const ry = Math.max(2.6, p.radius * 0.22);
      const py = p.y - 0.8;

      ctx.save();
      ctx.globalAlpha *= p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(p.x, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Secondary offset puddle lobe for natural melted ink silhouette
      ctx.beginPath();
      ctx.ellipse(p.x - rx * 0.35, py + 0.5, rx * 0.48, ry * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();

      // Specular wet ink sheen
      ctx.globalAlpha *= 0.34;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(p.x - rx * 0.22, py - ry * 0.22, rx * 0.36, Math.max(0.9, ry * 0.28), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  if (footprints) {
    for (const fp of footprints) {
      if (fp.surfaceKind !== surfaceKind) continue;
      if (surfaceKind === 'inner' && fp.appId !== appId) continue;
      if (fp.alpha <= 0.01) continue;
      const w = 4.2 * fp.scale;
      const h = 2.1 * fp.scale;
      const sideY = fp.stepSide === 'left' ? -0.9 : 0.9;

      ctx.save();
      ctx.globalAlpha *= fp.alpha;
      ctx.translate(fp.x, fp.y - 0.7 + sideY);
      ctx.fillStyle = fp.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
      ctx.fill();
      // Slight toe/heel distinction matching walking facing
      ctx.beginPath();
      ctx.ellipse(fp.facing * w * 0.65, 0, w * 0.42, h * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawWarningBannerGraphic(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  height: number,
  angle = 0,
  alpha = 1,
  triangleDetached = false,
  skipShadow = false,
  dismissHighlighted = false
): void {
  if (width < 24 || height < 18 || alpha <= 0.01) return;
  const isLarge = width >= 210 && height >= 48;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, cy);
  if (Math.abs(angle) > 0.001) {
    ctx.rotate(angle);
  }

  const hw = width * 0.5;
  const hh = height * 0.5;

  // Subtle drop shadow
  if (!skipShadow) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    roundedRectPath(ctx, -hw + 1, -hh + 2.5, width, height, 6);
    ctx.fill();
  }

  // Bold red container with dark red border
  roundedRectPath(ctx, -hw, -hh, width, height, 6);
  ctx.fillStyle = '#DC2626';
  ctx.fill();
  ctx.strokeStyle = '#991B1B';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.rect(-hw + 4, -hh + 2, Math.max(0, width - 8), Math.max(0, height - 4));
  ctx.clip();

  // Large white exclamation triangle (!) anchored on the far left (or empty cutout if detached)
  const leftPad = isLarge ? 12 : 8;
  const triHeight = Math.max(18, Math.min(height - 12, isLarge ? 42 : 28));
  const triHalfW = triHeight * 0.58;
  const triCenterX = -hw + leftPad + triHalfW;
  const triCenterY = 0.5;

  ctx.save();
  ctx.translate(triCenterX, triCenterY);
  ctx.beginPath();
  ctx.moveTo(0, -triHeight * 0.52);
  ctx.lineTo(triHalfW, triHeight * 0.48);
  ctx.lineTo(-triHalfW, triHeight * 0.48);
  ctx.closePath();
  if (triangleDetached) {
    ctx.fillStyle = 'rgba(127, 29, 29, 0.52)';
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#991B1B';
    ctx.stroke();
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    // Red exclamation mark inside the white triangle
    ctx.fillStyle = '#DC2626';
    ctx.font = `900 ${Math.round(triHeight * 0.66)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, triHeight * 0.1);
  }
  ctx.restore();

  // Right-side warning header & concise message aligned cleanly beside the large triangle
  const textX = triCenterX + triHalfW + (isLarge ? 12 : 8);
  const textMaxW = Math.max(40, hw - 10 - textX);
  const warnHeadSize = isLarge ? 13 : 9.5;
  const titleY = -hh + (isLarge ? 16 : 11.5);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${warnHeadSize}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('WARNING !', textX, titleY);

  ctx.fillStyle = '#FEF2F2';
  const warnBodySize = isLarge ? 10 : 7.8;
  ctx.font = `600 ${warnBodySize}px system-ui, sans-serif`;
  drawWrappedText(
    ctx,
    isLarge
      ? 'Suspicious ads may contain harmful files. Do not download!'
      : 'Do not download suspicious ads!',
    textX,
    titleY + (isLarge ? 12.5 : 9.5),
    textMaxW,
    warnBodySize + 2.4,
    2,
    'left'
  );

  // Frameless darker-red plain "dismiss" text in bottom-right (no box, border, or enclosing rectangle)
  const rightPad = isLarge ? 9 : 6;
  const bottomPad = isLarge ? 5.5 : 4;
  ctx.fillStyle = dismissHighlighted ? '#450A0A' : '#6B1111';
  ctx.font = `700 ${isLarge ? 9.5 : 7.5}px system-ui, sans-serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('dismiss', hw - rightPad, hh - bottomPad);

  ctx.restore();
  ctx.restore();
}

function drawDetachedWarningTriangle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angle = 0
): void {
  const h = Math.max(18, size);
  const halfW = h * 0.58;
  ctx.save();
  ctx.translate(cx, cy);
  if (Math.abs(angle) > 0.001) ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, -h * 0.52);
  ctx.lineTo(halfW, h * 0.48);
  ctx.lineTo(-halfW, h * 0.48);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#991B1B';
  ctx.stroke();

  ctx.fillStyle = '#DC2626';
  ctx.font = `900 ${Math.round(h * 0.64)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 0, h * 0.1);
  ctx.restore();
}

export function renderWarningBanner(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  filter?: (banner: WarningBannerState) => boolean,
  layerFilter: 'all' | 'broken' | 'intact' = 'all',
  player?: Stickman
): void {
  const entities = world.warningEntities ?? [];
  const activeHighlight = getActiveVisualHighlight(world, player);
  const floorY = world.height - world.taskbarHeight;

  for (const banner of entities) {
    if (banner.status === 'broken') {
      if (layerFilter === 'intact') continue;
      const isPieceHL =
        activeHighlight?.kind === 'warningDismiss' &&
        activeHighlight.warningDismissSource === 'piece' &&
        activeHighlight.warningDismissEntityId === banner.id;
      for (const piece of banner.pieces) {
        if (filter && !filter({ ...banner, insideWindowId: piece.insideWindowId })) continue;
        ctx.save();
        if (!piece.insideWindowId) {
          ctx.beginPath();
          ctx.rect(0, 0, world.width, floorY);
          ctx.clip();
        }
        if (piece.poly && piece.poly.length >= 3 && piece.bannerWidth && piece.bannerHeight) {
          ctx.save();
          ctx.translate(piece.x, piece.y);
          ctx.rotate(piece.angle);

          // Drop shadow under fragment
          ctx.beginPath();
          ctx.moveTo(piece.poly[0].x + 1, piece.poly[0].y + 2);
          for (let i = 1; i < piece.poly.length; i++) {
            ctx.lineTo(piece.poly[i].x + 1, piece.poly[i].y + 2);
          }
          ctx.closePath();
          ctx.fillStyle = 'rgba(15, 23, 42, 0.20)';
          ctx.fill();

          // Clip real warning box graphic to this fractured polygon piece
          ctx.beginPath();
          ctx.moveTo(piece.poly[0].x, piece.poly[0].y);
          for (let i = 1; i < piece.poly.length; i++) {
            ctx.lineTo(piece.poly[i].x, piece.poly[i].y);
          }
          ctx.closePath();
          ctx.save();
          ctx.clip();
          drawWarningBannerGraphic(
            ctx,
            piece.localBoxOffsetX ?? 0,
            piece.localBoxOffsetY ?? 0,
            piece.bannerWidth,
            piece.bannerHeight,
            0,
            1,
            Boolean(piece.triangleDetached),
            true,
            Boolean(isPieceHL && piece.hasDismissLabel)
          );
          ctx.restore();

          // Crisp fractured edge border along the cut lines
          ctx.beginPath();
          ctx.moveTo(piece.poly[0].x, piece.poly[0].y);
          for (let i = 1; i < piece.poly.length; i++) {
            ctx.lineTo(piece.poly[i].x, piece.poly[i].y);
          }
          ctx.closePath();
          ctx.strokeStyle = '#7F1D1D';
          ctx.lineWidth = 1.3;
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
        } else if (piece.kind === 'triangle') {
          drawDetachedWarningTriangle(ctx, piece.x, piece.y, piece.size, piece.angle);
        }
        ctx.restore();
      }
      continue;
    }

    if (layerFilter === 'broken') continue;
    if (banner.status !== 'carried' && banner.status !== 'thrown') {
      continue;
    }
    if (filter && !filter(banner)) continue;
    if (banner.carriedPart === 'triangle') {
      drawDetachedWarningTriangle(
        ctx,
        banner.x,
        banner.y,
        Math.max(26, banner.height),
        banner.angle
      );
      continue;
    }
    const isWorldDismissHL =
      activeHighlight?.kind === 'warningDismiss' &&
      activeHighlight.warningDismissSource === 'world' &&
      activeHighlight.warningDismissEntityId === banner.id;
    drawWarningBannerGraphic(
      ctx,
      banner.x + (banner.pullVisualX ?? 0),
      banner.y + (banner.pullVisualY ?? 0),
      banner.width,
      banner.height,
      banner.angle + (banner.pullVisualAngle ?? 0),
      1,
      banner.triangleDetached,
      false,
      isWorldDismissHL
    );
  }
}

export function renderCursorEnemy(
  ctx: CanvasRenderingContext2D,
  cursor: CursorEnemyState,
  player?: Stickman,
  cursorEnabled = true
): void {
  // Dropped Black Swords outside window interiors (floor, window top surfaces, airborne outside)
  renderDroppedSwords(ctx, cursor, player, (sw) => !sw.insideWindowId);

  // Click / impact ripples
  for (const r of cursor.ripples) {
    const p = Math.min(1, r.life / r.maxLife);
    ctx.save();
    ctx.globalAlpha = (1 - p) * 0.85;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(r.x, r.y, 6 + p * 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Smooth motion trail
  for (const t of cursor.trail) {
    ctx.save();
    ctx.globalAlpha = t.alpha * 0.28;
    ctx.fillStyle = cursor.stunTimer > 0 ? '#FCA5A5' : '#E2E8F0';
    ctx.beginPath();
    ctx.arc(t.x + 4, t.y + 6, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const spinAngle = cursor.spinAngle ?? 0;
  if (Math.abs(spinAngle) > 0.01) {
    ctx.save();
    ctx.translate(cursor.x, cursor.y);
    ctx.strokeStyle = 'rgba(249, 115, 22, 0.82)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 17, spinAngle, spinAngle + Math.PI * 1.25);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 23, spinAngle + Math.PI * 0.85, spinAngle + Math.PI * 1.85);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(254, 215, 170, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 28, spinAngle + Math.PI * 0.2, spinAngle + Math.PI * 0.9);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  if (!cursorEnabled) {
    ctx.globalAlpha = 0.35;
  }
  ctx.translate(cursor.x, cursor.y);
  if (Math.abs(spinAngle) > 0.01) {
    ctx.rotate(spinAngle);
  } else if (cursor.stunTimer > 0) {
    ctx.rotate(Math.sin(cursor.stunTimer * 35) * 0.28);
  }

  // Subtle shadow
  ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
  if (cursor.visual === 'pointer') {
    ctx.beginPath();
    ctx.moveTo(2, 3);
    ctx.lineTo(2, 23);
    ctx.lineTo(7, 18);
    ctx.lineTo(11, 26);
    ctx.lineTo(14.5, 24.5);
    ctx.lineTo(10.5, 16.5);
    ctx.lineTo(17, 16.5);
    ctx.closePath();
    ctx.fill();

    // Crisp classic OS arrow cursor
    ctx.fillStyle = cursor.stunTimer > 0 ? '#FECACA' : '#FFFFFF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 20);
    ctx.lineTo(5, 15);
    ctx.lineTo(9, 23);
    ctx.lineTo(12.5, 21.5);
    ctx.lineTo(8.5, 13.5);
    ctx.lineTo(15, 13.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (cursor.visual === 'grab') {
    // Articulated OS grabbing hand: opens & reaches with splayed fingers when approaching, curls into a tight grip when holding/slamming
    const baseGrip = Math.max(0, Math.min(1, cursor.grabReachProgress ?? 1));
    const reachWave = baseGrip < 0.9 ? Math.sin(cursor.hoverPhase * 3.2) * 0.08 * (1 - baseGrip) : 0;
    const grip = Math.max(0, Math.min(1, baseGrip + reachWave));
    const open = 1 - grip;

    ctx.rotate(-0.12 * open);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const fingerOffsets = [-6.4, -2.1, 2.2, 6.2];
    const fingerHeights = [10.5, 13.0, 12.2, 9.5];

    const drawHandShape = (fill: string, stroke: string | null, ox: number, oy: number): void => {
      ctx.save();
      ctx.translate(ox, oy);

      // 4 articulated fingers extending above palm (longer & slightly splayed when open, curled down into fist when gripped)
      for (let i = 0; i < 4; i++) {
        const baseX = fingerOffsets[i];
        const splay = (i - 1.5) * 1.45 * open;
        const tipX = baseX + splay;
        const len = fingerHeights[i] * (0.28 + 0.78 * open);
        const topY = -6.5 + 3.2 * grip - len;
        const botY = -2.5 + 2.4 * grip;
        const fw = 3.7;

        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.roundRect(tipX - fw * 0.5, topY, fw, Math.max(5.5, botY - topY), 1.85);
        ctx.fill();
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1.65;
          ctx.stroke();
        }
      }

      // Palm core
      const palmTop = -5.5 + 2.2 * grip;
      const palmH = 15.5 - 2.2 * grip;
      const palmW = 16.4;
      ctx.fillStyle = fill;
      roundedRectPath(ctx, -palmW * 0.5, palmTop, palmW, palmH, 4.8);
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.9;
        ctx.stroke();
      }

      // Opposable thumb: extended outward when open, curled inward across palm when gripped
      ctx.save();
      ctx.translate(-7.2 + 2.8 * grip, 2.8 - 1.4 * grip);
      ctx.rotate(-0.92 * open + 0.35 * grip);
      ctx.fillStyle = fill;
      roundedRectPath(ctx, -2.3, -9.2 + 2.4 * grip, 4.6, 10.6 - 2.2 * grip, 2.2);
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.7;
        ctx.stroke();
      }
      ctx.restore();

      // Subtle inner palm/knuckle crease lines for crisp hand readability
      if (stroke) {
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 1.25;
        for (let i = 0; i < 3; i++) {
          const kx = (fingerOffsets[i] + fingerOffsets[i + 1]) * 0.5;
          ctx.beginPath();
          ctx.moveTo(kx, -4.5 + 3.0 * grip);
          ctx.lineTo(kx, 1.5 + 2.0 * grip);
          ctx.stroke();
        }
      }

      ctx.restore();
    };

    // Classic OS cursor shadow + crisp hand silhouette
    drawHandShape('rgba(2, 6, 23, 0.32)', null, 2.2, 2.8);
    const handFill = cursor.stunTimer > 0 ? '#FECACA' : '#FFF7ED';
    drawHandShape(handFill, '#0F172A', 0, 0);
  } else {
    // Pen / brush cursor tip at (0, 0) while drawing step-by-step
    ctx.rotate(-0.55);
    ctx.fillStyle = '#FB923C';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(5, -8);
    ctx.lineTo(5, -24);
    ctx.lineTo(-2, -24);
    ctx.lineTo(-2, -8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(3, -5);
    ctx.lineTo(-1, -5);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

const dissolveSpriteCanvasCache = new Map<number, HTMLCanvasElement>();

function getOrBuildDissolveSpriteCanvas(spec: SquareDissolveSpriteSpec): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cached = dissolveSpriteCanvasCache.get(spec.id);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.ceil(spec.canvasWidth));
  canvas.height = Math.max(2, Math.ceil(spec.canvasHeight));
  const sCtx = canvas.getContext('2d');
  if (!sCtx) return null;

  if (spec.kind === 'warningBanner') {
    drawWarningBannerGraphic(
      sCtx,
      spec.canvasWidth * 0.5,
      spec.canvasHeight * 0.5,
      spec.width,
      spec.height,
      0,
      1,
      Boolean(spec.triangleDetached),
      true,
      false
    );
  } else if (spec.kind === 'warningPieces' && spec.pieces) {
    for (const piece of spec.pieces) {
      const cx = piece.slotX + piece.slotW * 0.5;
      const cy = piece.slotY + piece.slotH * 0.5;
      if (piece.poly && piece.poly.length >= 3 && piece.bannerWidth && piece.bannerHeight) {
        sCtx.save();
        sCtx.translate(cx, cy);
        sCtx.beginPath();
        sCtx.moveTo(piece.poly[0].x, piece.poly[0].y);
        for (let i = 1; i < piece.poly.length; i++) {
          sCtx.lineTo(piece.poly[i].x, piece.poly[i].y);
        }
        sCtx.closePath();
        sCtx.save();
        sCtx.clip();
        drawWarningBannerGraphic(
          sCtx,
          piece.localBoxOffsetX ?? 0,
          piece.localBoxOffsetY ?? 0,
          piece.bannerWidth,
          piece.bannerHeight,
          0,
          1,
          Boolean(piece.triangleDetached),
          true,
          false
        );
        sCtx.restore();

        sCtx.beginPath();
        sCtx.moveTo(piece.poly[0].x, piece.poly[0].y);
        for (let i = 1; i < piece.poly.length; i++) {
          sCtx.lineTo(piece.poly[i].x, piece.poly[i].y);
        }
        sCtx.closePath();
        sCtx.strokeStyle = '#7F1D1D';
        sCtx.lineWidth = 1.3;
        sCtx.lineJoin = 'round';
        sCtx.stroke();
        sCtx.restore();
      } else if (piece.kind === 'triangle') {
        drawDetachedWarningTriangle(sCtx, cx, cy, piece.size, 0);
      } else {
        sCtx.save();
        sCtx.translate(cx, cy);
        sCtx.fillStyle = '#DC2626';
        sCtx.fillRect(-piece.slotW * 0.45, -piece.slotH * 0.45, piece.slotW * 0.9, piece.slotH * 0.9);
        sCtx.restore();
      }
    }
  } else if (spec.kind === 'brush') {
    drawPaintbrushVector(
      sCtx,
      spec.canvasWidth * 0.5,
      spec.canvasHeight * 0.5,
      0,
      Math.max(1.05, spec.scale || 1.12),
      false
    );
  }

  dissolveSpriteCanvasCache.set(spec.id, canvas);
  return canvas;
}

export function renderSquareDissolveParticles(
  ctx: CanvasRenderingContext2D,
  squares: SquareDissolveParticle[],
  sprites?: SquareDissolveSpriteSpec[]
): void {
  const spriteMap = new Map<number, SquareDissolveSpriteSpec>();
  if (sprites && sprites.length > 0) {
    for (let i = 0; i < sprites.length; i++) {
      spriteMap.set(sprites[i].id, sprites[i]);
    }
  }
  // Prune stale offscreen sprite canvases
  for (const cachedId of dissolveSpriteCanvasCache.keys()) {
    if (!spriteMap.has(cachedId)) {
      dissolveSpriteCanvasCache.delete(cachedId);
    }
  }

  if (!squares || squares.length === 0) return;

  for (let i = 0; i < squares.length; i++) {
    const s = squares[i];
    if (s.delay > 0) {
      if (!s.keepVisibleWhileDelayed) continue;
    } else if (s.life <= 0 || s.alpha <= 0.01) {
      continue;
    }

    const alpha = s.delay > 0 ? 1 : Math.max(0, Math.min(1, s.alpha));
    const spriteSpec = s.spriteId != null ? spriteMap.get(s.spriteId) : undefined;
    const spriteCanvas = spriteSpec ? getOrBuildDissolveSpriteCanvas(spriteSpec) : null;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(s.x, s.y);
    if (Math.abs(s.angle) > 0.001) {
      ctx.rotate(s.angle);
    }

    if (
      spriteCanvas &&
      s.sx != null &&
      s.sy != null &&
      s.sw != null &&
      s.sh != null &&
      s.sw > 0 &&
      s.sh > 0
    ) {
      ctx.drawImage(
        spriteCanvas,
        s.sx,
        s.sy,
        s.sw,
        s.sh,
        -s.sw * 0.5,
        -s.sh * 0.5,
        s.sw,
        s.sh
      );
    } else {
      const half = s.size * 0.5;
      ctx.fillStyle = s.color;
      ctx.fillRect(-half, -half, s.size, s.size);
    }
    ctx.restore();
  }
}

export function renderNotificationPanel(
  ctx: CanvasRenderingContext2D,
  world: DesktopWorld,
  player?: Stickman
): void {
  const np = world.notificationPanel;
  if (np.animProgress <= 0.02 || np.panelRect.height < 8) return;

  const activeHighlight = getActiveVisualHighlight(world, player);
  const r = np.panelRect;
  ctx.save();
  ctx.direction = 'ltr';
  ctx.globalAlpha = Math.min(1, np.animProgress * 1.25);

  roundedRectPath(ctx, r.x + 2, r.y + 6, r.width, r.height, 10);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.38)';
  ctx.fill();

  roundedRectPath(ctx, r.x, r.y, r.width, r.height, 10);
  ctx.fillStyle = '#111A2B';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.rect(r.x, r.y, r.width, r.height);
  ctx.clip();

  // Header
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 12.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('مركز الإشعارات', r.x + 14, r.y + 24);

  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(timeStr, r.x + r.width - 14, r.y + 24);

  // Live CPU & Temperature Metric Tiles
  const tileGap = 8;
  const tileW = (r.width - 28 - tileGap) * 0.5;
  const tileY = r.y + 38;
  const tileH = 62;
  const cpuVal = Math.round(world.systemMetrics.cpuUsage);
  const tempVal = Math.round(world.systemMetrics.temperatureC);
  const overThreshold = cpuVal > CPU_HIGH_LOAD_THRESHOLD;
  const cpuColor = overThreshold ? '#FB7185' : cpuVal >= 22 ? '#FBBF24' : '#38BDF8';
  const tempColor = tempVal >= 75 ? '#FB7185' : tempVal >= 58 ? '#FBBF24' : '#34D399';

  // CPU tile
  roundedRectPath(ctx, r.x + 14, tileY, tileW, tileH, 8);
  ctx.fillStyle = '#182438';
  ctx.fill();
  ctx.strokeStyle = overThreshold ? 'rgba(251, 113, 133, 0.48)' : 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('CPU USAGE', r.x + 24, tileY + 18);

  ctx.fillStyle = cpuColor;
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText(`${cpuVal}%`, r.x + 24, tileY + 42);

  roundedRectPath(ctx, r.x + 24, tileY + 50, tileW - 20, 4, 2);
  ctx.fillStyle = '#0B1220';
  ctx.fill();
  roundedRectPath(ctx, r.x + 24, tileY + 50, Math.max(4, (tileW - 20) * Math.min(1, cpuVal / 100)), 4, 2);
  ctx.fillStyle = cpuColor;
  ctx.fill();

  // Temp tile
  const tempTileX = r.x + 14 + tileW + tileGap;
  roundedRectPath(ctx, tempTileX, tileY, tileW, tileH, 8);
  ctx.fillStyle = '#182438';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('TEMPERATURE', tempTileX + 10, tileY + 18);

  ctx.fillStyle = tempColor;
  ctx.font = '700 20px "JetBrains Mono", monospace';
  ctx.fillText(`${tempVal}°C`, tempTileX + 10, tileY + 42);

  const tempRatio = Math.max(0.08, Math.min(1, (tempVal - 30) / 70));
  roundedRectPath(ctx, tempTileX + 10, tileY + 50, tileW - 20, 4, 2);
  ctx.fillStyle = '#0B1220';
  ctx.fill();
  roundedRectPath(ctx, tempTileX + 10, tileY + 50, Math.max(4, (tileW - 20) * tempRatio), 4, 2);
  ctx.fillStyle = tempColor;
  ctx.fill();

  // Interactive Wi-Fi ON / OFF Button
  const wifiR = np.wifiToggleRect;
  const wifiOn = world.systemMetrics.wifiConnected;
  const wifiHL = activeHighlight?.kind === 'notificationWifi';
  roundedRectPath(ctx, wifiR.x, wifiR.y, wifiR.width, wifiR.height, 8);
  ctx.fillStyle = wifiHL
    ? 'rgba(30, 58, 95, 0.96)'
    : wifiOn
      ? 'rgba(16, 185, 129, 0.16)'
      : 'rgba(51, 65, 85, 0.72)';
  ctx.fill();
  ctx.strokeStyle = wifiHL
    ? '#60A5FA'
    : wifiOn
      ? 'rgba(52, 211, 153, 0.5)'
      : 'rgba(248, 113, 113, 0.45)';
  ctx.lineWidth = wifiHL ? 1.8 : 1.1;
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.rect(wifiR.x + 8, wifiR.y, Math.max(20, wifiR.width - 72), wifiR.height);
  ctx.clip();
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '600 12.5px "IBM Plex Sans Arabic", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Wi-Fi', wifiR.x + 12, wifiR.y + 19);

  ctx.fillStyle = wifiOn ? '#A7F3D0' : '#FCA5A5';
  ctx.font = '500 10px "IBM Plex Sans Arabic", sans-serif';
  const npSubAr = wifiOn ? 'متصل · إيقافه يخفض' : 'متوقف · تم توفير';
  ctx.fillText(npSubAr, wifiR.x + 12, wifiR.y + 35);
  const npSubArW = ctx.measureText(npSubAr).width;
  ctx.font = '600 9.5px "JetBrains Mono", monospace';
  ctx.fillText(wifiOn ? '5% CPU' : '-5% CPU', wifiR.x + 12 + npSubArW + 5, wifiR.y + 35);
  ctx.restore();

  const pillW = 48;
  const pillH = 24;
  const pillX = wifiR.x + wifiR.width - pillW - 10;
  const pillY = wifiR.y + (wifiR.height - pillH) * 0.5;
  roundedRectPath(ctx, pillX, pillY, pillW, pillH, 6);
  ctx.fillStyle = wifiOn ? '#10B981' : '#475569';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(wifiOn ? 'ON' : 'OFF', pillX + pillW * 0.5, pillY + 16);

  // Recent System Notifications
  const listY = wifiR.y + wifiR.height + 12;
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('NOTIFICATIONS', r.x + 14, listY + 6);

  const items = np.notifications.slice(0, 2);
  for (let i = 0; i < items.length; i++) {
    const note = items[i];
    const ny = listY + 14 + i * 36;
    if (ny + 32 > r.y + r.height - 6) break;
    roundedRectPath(ctx, r.x + 14, ny, r.width - 28, 31, 6);
    ctx.fillStyle = 'rgba(24, 36, 56, 0.92)';
    ctx.fill();

    const toneColor =
      note.tone === 'ok' ? '#34D399' : note.tone === 'warn' ? '#FBBF24' : '#38BDF8';
    ctx.fillStyle = toneColor;
    ctx.beginPath();
    ctx.arc(r.x + 24, ny + 15.5, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(note.timeLabel, r.x + r.width - 20, ny + 13);

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x + 31, ny, Math.max(20, r.width - 96), 31);
    ctx.clip();
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 10.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(note.title, r.x + 33, ny + 13);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '500 9.5px "IBM Plex Sans Arabic", sans-serif';
    ctx.fillText(note.detail, r.x + 33, ny + 25);
    ctx.restore();
  }

  ctx.restore();
}
