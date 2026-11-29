import {
  clampNum,
  getActivePaintSize,
  hsvToRgb,
  PAINT_CANVAS_HEIGHT,
  PAINT_CANVAS_WIDTH,
  rgbToHex,
} from './paintEngine';
import { DesktopWorld, PaintStudioState, PaintToolId, Rect } from './types';

interface OffscreenPaintCache {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  imageData: ImageData;
  revision: number;
}

const paintCanvasCaches = new WeakMap<PaintStudioState, OffscreenPaintCache>();

function getSyncedPaintCanvas(paint: PaintStudioState): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  let cache = paintCanvasCaches.get(paint);
  if (
    !cache ||
    cache.canvas.width !== paint.canvasWidth ||
    cache.canvas.height !== paint.canvasHeight
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = paint.canvasWidth || PAINT_CANVAS_WIDTH;
    canvas.height = paint.canvasHeight || PAINT_CANVAS_HEIGHT;
    const cctx = canvas.getContext('2d');
    if (!cctx) return null;
    const imageData = cctx.createImageData(canvas.width, canvas.height);
    cache = { canvas, ctx: cctx, imageData, revision: -1 };
    paintCanvasCaches.set(paint, cache);
  }
  if (cache.revision !== paint.revision) {
    cache.imageData.data.set(paint.pixels);
    cache.ctx.putImageData(cache.imageData, 0, 0);
    cache.revision = paint.revision;
  }
  return cache.canvas;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawToolIcon(
  ctx: CanvasRenderingContext2D,
  tool: PaintToolId,
  r: Rect,
  active: boolean
): void {
  const cx = r.x + r.width * 0.5;
  const cy = r.y + r.height * 0.5;
  const s = Math.min(r.width, r.height) * 0.34;
  const fg = active ? '#C2410C' : '#334155';

  ctx.save();
  ctx.strokeStyle = fg;
  ctx.fillStyle = fg;
  ctx.lineWidth = Math.max(1.3, s * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (tool === 'brush') {
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.72, cy + s * 0.72);
    ctx.lineTo(cx - s * 0.3, cy + s * 0.65);
    ctx.lineTo(cx + s * 0.72, cy - s * 0.37);
    ctx.lineTo(cx + s * 0.37, cy - s * 0.72);
    ctx.lineTo(cx - s * 0.65, cy + s * 0.3);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.14, cy - s * 0.49);
    ctx.lineTo(cx + s * 0.49, cy - s * 0.14);
    ctx.stroke();
  } else if (tool === 'eraser') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-Math.PI / 4);
    roundedRect(ctx, -s * 0.72, -s * 0.42, s * 1.44, s * 0.84, 1.8);
    ctx.fillStyle = active ? '#FED7AA' : '#E2E8F0';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.42);
    ctx.lineTo(0, s * 0.42);
    ctx.stroke();
    ctx.restore();
  } else if (tool === 'fill') {
    ctx.save();
    ctx.translate(cx - s * 0.1, cy);
    ctx.rotate(-0.45);
    ctx.beginPath();
    ctx.rect(-s * 0.45, -s * 0.45, s * 0.85, s * 0.9);
    ctx.stroke();
    ctx.restore();
    // Paint drop
    ctx.fillStyle = active ? '#EA580C' : '#0284C7';
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.62, cy - s * 0.05);
    ctx.quadraticCurveTo(cx + s * 0.86, cy + s * 0.48, cx + s * 0.62, cy + s * 0.76);
    ctx.quadraticCurveTo(cx + s * 0.38, cy + s * 0.48, cx + s * 0.62, cy - s * 0.05);
    ctx.closePath();
    ctx.fill();
  } else if (tool === 'eyedropper') {
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.68, cy + s * 0.68);
    ctx.lineTo(cx - s * 0.4, cy + s * 0.56);
    ctx.lineTo(cx + s * 0.35, cy - s * 0.19);
    ctx.lineTo(cx + s * 0.19, cy - s * 0.35);
    ctx.lineTo(cx - s * 0.56, cy + s * 0.4);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + s * 0.46, cy - s * 0.46, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
  } else if (tool === 'line') {
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.68, cy + s * 0.68);
    ctx.lineTo(cx + s * 0.68, cy - s * 0.68);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - s * 0.68, cy + s * 0.68, 1.5, 0, Math.PI * 2);
    ctx.arc(cx + s * 0.68, cy - s * 0.68, 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (tool === 'rect') {
    ctx.strokeRect(cx - s * 0.68, cy - s * 0.52, s * 1.36, s * 1.04);
  } else {
    ctx.beginPath();
    ctx.ellipse(cx, cy, s * 0.72, s * 0.54, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawSliderControl(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  label: string,
  valueText: string,
  ratio: number,
  accent: string,
  compact: boolean,
  hovered: boolean
): void {
  if (r.width < 22 || r.height < 12) return;
  ctx.save();
  roundedRect(ctx, r.x, r.y, r.width, r.height, 4);
  ctx.fillStyle = hovered ? '#E2E8F0' : '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = hovered ? '#94A3B8' : '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.stroke();

  const padX = compact ? 4 : 6;
  const labelY = r.y + (compact ? 7.5 : 10.5);
  ctx.fillStyle = '#475569';
  ctx.font = `600 ${compact ? 7 : 9}px system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText(label, r.x + padX, labelY);

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 ${compact ? 7 : 9}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.fillText(valueText, r.x + r.width - padX, labelY);

  const trackX = r.x + padX;
  const trackW = Math.max(8, r.width - padX * 2);
  const trackY = r.y + r.height - (compact ? 4.5 : 7);
  const trackH = compact ? 2.5 : 3.5;

  roundedRect(ctx, trackX, trackY, trackW, trackH, 2);
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();

  const fillW = Math.max(2, trackW * clampNum(ratio, 0, 1));
  roundedRect(ctx, trackX, trackY, fillW, trackH, 2);
  ctx.fillStyle = accent;
  ctx.fill();

  const thumbX = trackX + trackW * clampNum(ratio, 0, 1);
  const thumbY = trackY + trackH * 0.5;
  ctx.beginPath();
  ctx.arc(thumbX, thumbY, compact ? 2.9 : 4.2, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.restore();
}

function drawShapePreviewOverlay(
  ctx: CanvasRenderingContext2D,
  paint: PaintStudioState
): void {
  const draft = paint.shapeDraft;
  if (!draft) return;
  const cr = paint.layout.canvasRect;
  if (cr.width <= 0 || cr.height <= 0) return;

  const scaleX = cr.width / paint.canvasWidth;
  const scaleY = cr.height / paint.canvasHeight;
  const sx = cr.x + draft.startX * scaleX;
  const sy = cr.y + draft.startY * scaleY;
  const ex = cr.x + draft.endX * scaleX;
  const ey = cr.y + draft.endY * scaleY;

  ctx.save();
  ctx.beginPath();
  ctx.rect(cr.x, cr.y, cr.width, cr.height);
  ctx.clip();

  ctx.globalAlpha = clampNum(paint.opacity, 0.05, 1);
  ctx.strokeStyle = paint.color;
  ctx.fillStyle = paint.color;
  ctx.lineWidth = Math.max(1, paint.brushSize * ((scaleX + scaleY) * 0.5));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (draft.tool === 'line') {
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  } else if (draft.tool === 'rect') {
    const rx = Math.min(sx, ex);
    const ry = Math.min(sy, ey);
    const rw = Math.abs(ex - sx);
    const rh = Math.abs(ey - sy);
    if (draft.filled) {
      ctx.fillRect(rx, ry, rw, rh);
    } else {
      ctx.strokeRect(rx, ry, rw, rh);
    }
  } else {
    const cx = (sx + ex) * 0.5;
    const cy = (sy + ey) * 0.5;
    const rx = Math.max(0.5, Math.abs(ex - sx) * 0.5);
    const ry = Math.max(0.5, Math.abs(ey - sy) * 0.5);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    if (draft.filled) {
      ctx.fill();
    } else {
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawDynamicToolCursor(
  ctx: CanvasRenderingContext2D,
  paint: PaintStudioState
): void {
  const hp = paint.hoverWorldPos;
  const cp = paint.hoverCanvasPos;
  const cr = paint.layout.canvasRect;
  if (!hp || !cp || cr.width <= 0 || cr.height <= 0) return;

  const scale = cr.width / paint.canvasWidth;

  ctx.save();
  ctx.beginPath();
  ctx.rect(cr.x, cr.y, cr.width, cr.height);
  ctx.clip();

  if (paint.tool === 'brush' || paint.tool === 'eraser') {
    const size = getActivePaintSize(paint);
    const radius = Math.max(2, size * 0.5 * scale);

    if (paint.tool === 'eraser') {
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(hp.x, hp.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(hp.x, hp.y, Math.max(1, radius - 1), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (paint.hardness < 0.9 && radius > 4) {
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, Math.max(1.5, radius * clampNum(paint.hardness, 0.15, 0.95)), 0, Math.PI * 2);
      ctx.strokeStyle = paint.tool === 'eraser' ? '#64748B' : paint.color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    ctx.arc(hp.x, hp.y, 1.2, 0, Math.PI * 2);
    ctx.fillStyle = paint.tool === 'eraser' ? '#0F172A' : paint.color;
    ctx.fill();
  } else if (paint.tool === 'fill') {
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(hp.x - 5, hp.y);
    ctx.lineTo(hp.x + 5, hp.y);
    ctx.moveTo(hp.x, hp.y - 5);
    ctx.lineTo(hp.x, hp.y + 5);
    ctx.stroke();
    // Colored drop next to crosshair
    ctx.fillStyle = paint.color;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hp.x + 7, hp.y - 8);
    ctx.quadraticCurveTo(hp.x + 12, hp.y - 1, hp.x + 7, hp.y + 3);
    ctx.quadraticCurveTo(hp.x + 2, hp.y - 1, hp.x + 7, hp.y - 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (paint.tool === 'eyedropper') {
    const ix = clampNum(Math.floor(cp.x), 0, paint.canvasWidth - 1);
    const iy = clampNum(Math.floor(cp.y), 0, paint.canvasHeight - 1);
    const o = (iy * paint.canvasWidth + ix) * 4;
    const sampled = rgbToHex(paint.pixels[o], paint.pixels[o + 1], paint.pixels[o + 2]);

    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(hp.x - 6, hp.y);
    ctx.lineTo(hp.x + 6, hp.y);
    ctx.moveTo(hp.x, hp.y - 6);
    ctx.lineTo(hp.x, hp.y + 6);
    ctx.stroke();

    // Live color loupe ring
    ctx.beginPath();
    ctx.arc(hp.x + 12, hp.y - 12, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = sampled;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    // Shape precision crosshair
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(hp.x - 7, hp.y);
    ctx.lineTo(hp.x + 7, hp.y);
    ctx.moveTo(hp.x, hp.y - 7);
    ctx.lineTo(hp.x, hp.y + 7);
    ctx.stroke();

    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(hp.x - 7, hp.y);
    ctx.lineTo(hp.x + 7, hp.y);
    ctx.moveTo(hp.x, hp.y - 7);
    ctx.lineTo(hp.x, hp.y + 7);
    ctx.stroke();
  }

  ctx.restore();
}

function drawColorPickerPopover(
  ctx: CanvasRenderingContext2D,
  paint: PaintStudioState
): void {
  if (!paint.colorPickerOpen) return;
  const lay = paint.layout;
  const pop = lay.pickerPopoverRect;
  if (pop.width < 40 || pop.height < 40) return;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  roundedRect(ctx, pop.x + 2, pop.y + 4, pop.width, pop.height, 7);
  ctx.fill();

  roundedRect(ctx, pop.x, pop.y, pop.width, pop.height, 7);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // SV Box
  const sv = lay.pickerSvRect;
  const pureHue = hsvToRgb(paint.pickerHue, 1, 1);
  const pureHex = rgbToHex(pureHue.r, pureHue.g, pureHue.b);

  ctx.save();
  roundedRect(ctx, sv.x, sv.y, sv.width, sv.height, 4);
  ctx.clip();
  ctx.fillStyle = pureHex;
  ctx.fillRect(sv.x, sv.y, sv.width, sv.height);

  const whiteGrad = ctx.createLinearGradient(sv.x, sv.y, sv.x + sv.width, sv.y);
  whiteGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  whiteGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = whiteGrad;
  ctx.fillRect(sv.x, sv.y, sv.width, sv.height);

  const blackGrad = ctx.createLinearGradient(sv.x, sv.y, sv.x, sv.y + sv.height);
  blackGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
  blackGrad.addColorStop(1, 'rgba(0, 0, 0, 1)');
  ctx.fillStyle = blackGrad;
  ctx.fillRect(sv.x, sv.y, sv.width, sv.height);
  ctx.restore();

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  roundedRect(ctx, sv.x, sv.y, sv.width, sv.height, 4);
  ctx.stroke();

  // SV Thumb
  const svX = sv.x + clampNum(paint.pickerSat, 0, 1) * sv.width;
  const svY = sv.y + (1 - clampNum(paint.pickerVal, 0, 1)) * sv.height;
  ctx.beginPath();
  ctx.arc(svX, svY, 4.5, 0, Math.PI * 2);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Hue Rainbow Strip
  const hr = lay.pickerHueRect;
  ctx.save();
  roundedRect(ctx, hr.x, hr.y, hr.width, hr.height, 4);
  ctx.clip();
  const hueGrad = ctx.createLinearGradient(hr.x, hr.y, hr.x, hr.y + hr.height);
  hueGrad.addColorStop(0, '#FF0000');
  hueGrad.addColorStop(1 / 6, '#FFFF00');
  hueGrad.addColorStop(2 / 6, '#00FF00');
  hueGrad.addColorStop(3 / 6, '#00FFFF');
  hueGrad.addColorStop(4 / 6, '#0000FF');
  hueGrad.addColorStop(5 / 6, '#FF00FF');
  hueGrad.addColorStop(1, '#FF0000');
  ctx.fillStyle = hueGrad;
  ctx.fillRect(hr.x, hr.y, hr.width, hr.height);
  ctx.restore();

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  roundedRect(ctx, hr.x, hr.y, hr.width, hr.height, 4);
  ctx.stroke();

  const hueY = hr.y + clampNum(paint.pickerHue / 360, 0, 1) * hr.height;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.2;
  ctx.fillRect(hr.x - 1, hueY - 2, hr.width + 2, 4);
  ctx.strokeRect(hr.x - 1, hueY - 2, hr.width + 2, 4);

  // Footer hex chip
  const footY = sv.y + sv.height + (lay.compact ? 4 : 6);
  const chipSize = lay.compact ? 12 : 16;
  roundedRect(ctx, sv.x, footY, chipSize, chipSize, 3);
  ctx.fillStyle = paint.color;
  ctx.fill();
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 ${lay.compact ? 9 : 11}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(paint.color, sv.x + chipSize + 6, footY + (lay.compact ? 9.5 : 12));

  ctx.restore();
}

export function renderPaintStudioBody(
  ctx: CanvasRenderingContext2D,
  _rect: Rect,
  world: DesktopWorld
): void {
  const paint = world.paint;
  if (!paint) return;
  const lay = paint.layout;
  const compact = lay.compact;

  ctx.save();
  ctx.direction = 'ltr';

  // 1. Top Ribbon Bar
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(lay.topBarRect.x, lay.topBarRect.y, lay.topBarRect.width, lay.topBarRect.height);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(lay.topBarRect.x, lay.topBarRect.y + lay.topBarRect.height - 1, lay.topBarRect.width, 1);

  const canUndo = paint.undoStack.length > 0;
  const canRedo = paint.redoStack.length > 0;

  // Undo button
  {
    const r = lay.undoRect;
    const hovered = paint.hoverUiTarget === 'undo';
    roundedRect(ctx, r.x, r.y, r.width, r.height, 4);
    ctx.fillStyle = canUndo ? (hovered ? '#E2E8F0' : '#FFFFFF') : '#E2E8F0';
    ctx.fill();
    ctx.strokeStyle = canUndo ? '#94A3B8' : '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.stroke();

    const cx = r.x + r.width * 0.5;
    const cy = r.y + r.height * 0.52;
    ctx.strokeStyle = canUndo ? '#0F172A' : '#94A3B8';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(cx + 1, cy + 1, r.width * 0.23, Math.PI * 1.15, Math.PI * 0.25, false);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 4.5, cy - 1);
    ctx.lineTo(cx - 2.2, cy - 3.6);
    ctx.moveTo(cx - 4.5, cy - 1);
    ctx.lineTo(cx - 1.5, cy + 1.2);
    ctx.stroke();
  }

  // Redo button
  {
    const r = lay.redoRect;
    const hovered = paint.hoverUiTarget === 'redo';
    roundedRect(ctx, r.x, r.y, r.width, r.height, 4);
    ctx.fillStyle = canRedo ? (hovered ? '#E2E8F0' : '#FFFFFF') : '#E2E8F0';
    ctx.fill();
    ctx.strokeStyle = canRedo ? '#94A3B8' : '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.stroke();

    const cx = r.x + r.width * 0.5;
    const cy = r.y + r.height * 0.52;
    ctx.strokeStyle = canRedo ? '#0F172A' : '#94A3B8';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(cx - 1, cy + 1, r.width * 0.23, -Math.PI * 0.15, Math.PI * 0.75, true);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 4.5, cy - 1);
    ctx.lineTo(cx + 2.2, cy - 3.6);
    ctx.moveTo(cx + 4.5, cy - 1);
    ctx.lineTo(cx + 1.5, cy + 1.2);
    ctx.stroke();
  }

  // Clear Canvas button
  {
    const r = lay.clearRect;
    const hovered = paint.hoverUiTarget === 'clear';
    roundedRect(ctx, r.x, r.y, r.width, r.height, 4);
    ctx.fillStyle = hovered ? '#FEE2E2' : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = hovered ? '#EF4444' : '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.stroke();

    const ix = compact ? r.x + r.width * 0.5 : r.x + 11;
    const iy = r.y + r.height * 0.5;
    ctx.strokeStyle = hovered ? '#DC2626' : '#475569';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(ix - 4, iy - 3.5, 8, 8.5);
    ctx.beginPath();
    ctx.moveTo(ix - 5.5, iy - 3.5);
    ctx.lineTo(ix + 5.5, iy - 3.5);
    ctx.moveTo(ix - 2, iy - 5.5);
    ctx.lineTo(ix + 2, iy - 5.5);
    ctx.stroke();
    if (!compact) {
      ctx.fillStyle = hovered ? '#B91C1C' : '#334155';
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Clear', r.x + 20, r.y + r.height * 0.5 + 3.5);
    }
  }

  // Active Color Chip + Rainbow Color Picker Toggle
  {
    const ar = lay.activeColorRect;
    roundedRect(ctx, ar.x, ar.y, ar.width, ar.height, 4);
    ctx.fillStyle = paint.color;
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const pr = lay.customPickerToggleRect;
    const hovered = paint.hoverUiTarget === 'colorPicker';
    roundedRect(ctx, pr.x, pr.y, pr.width, pr.height, 4);
    ctx.fillStyle = paint.colorPickerOpen ? '#FFEDD5' : hovered ? '#E2E8F0' : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = paint.colorPickerOpen ? '#EA580C' : '#CBD5E1';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    const pcx = pr.x + pr.width * 0.5;
    const pcy = pr.y + pr.height * 0.5;
    const ringR = Math.min(pr.width, pr.height) * 0.28;
    const segColors = ['#EF4444', '#F59E0B', '#10B981', '#38BDF8', '#6366F1', '#EC4899'];
    for (let i = 0; i < segColors.length; i++) {
      ctx.beginPath();
      ctx.moveTo(pcx, pcy);
      ctx.arc(
        pcx,
        pcy,
        ringR,
        (i / segColors.length) * Math.PI * 2,
        ((i + 1) / segColors.length) * Math.PI * 2
      );
      ctx.closePath();
      ctx.fillStyle = segColors[i];
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(pcx, pcy, ringR * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  }

  // 3 Sliders: Size, Opacity, Hardness
  const activeSize = getActivePaintSize(paint);
  const minS = paint.tool === 'eraser' ? 2 : 1;
  const maxS = paint.tool === 'eraser' ? 64 : 48;
  drawSliderControl(
    ctx,
    lay.sizeSliderRect,
    compact ? 'Sz' : 'Size',
    `${activeSize}px`,
    (activeSize - minS) / (maxS - minS),
    '#EA580C',
    compact,
    paint.hoverUiTarget === 'size' || paint.activeDrag === 'size'
  );
  drawSliderControl(
    ctx,
    lay.opacitySliderRect,
    compact ? 'Op' : 'Opacity',
    `${Math.round(paint.opacity * 100)}%`,
    (paint.opacity - 0.1) / 0.9,
    '#0284C7',
    compact,
    paint.hoverUiTarget === 'opacity' || paint.activeDrag === 'opacity'
  );
  drawSliderControl(
    ctx,
    lay.hardnessSliderRect,
    compact ? 'Hd' : 'Hardness',
    `${Math.round(paint.hardness * 100)}%`,
    paint.hardness,
    '#7C3AED',
    compact,
    paint.hoverUiTarget === 'hardness' || paint.activeDrag === 'hardness'
  );

  // 2. Left Tool Rail
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(lay.toolRailRect.x, lay.toolRailRect.y, lay.toolRailRect.width, lay.toolRailRect.height);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(
    lay.toolRailRect.x + lay.toolRailRect.width - 1,
    lay.toolRailRect.y,
    1,
    lay.toolRailRect.height
  );

  for (const tb of lay.toolButtons) {
    const toolEnt = world.paintTools?.find((t) => t.id === tb.id);
    const isTaken = toolEnt != null && toolEnt.status !== 'docked';
    const isGrabHovered = !isTaken && world.hoveredPaintToolId === tb.id;

    if (isTaken) {
      ctx.save();
      roundedRect(ctx, tb.rect.x, tb.rect.y, tb.rect.width, tb.rect.height, 4);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();
      ctx.setLineDash([2.5, 2.5]);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      continue;
    }

    const active = paint.tool === tb.id;
    const hovered = paint.hoverUiTarget === `tool:${tb.id}`;
    roundedRect(ctx, tb.rect.x, tb.rect.y, tb.rect.width, tb.rect.height, 4);
    ctx.fillStyle = isGrabHovered
      ? tb.id === 'eyedropper'
        ? '#E0F2FE'
        : tb.id === 'eraser'
          ? '#FCE7F3'
          : '#FFEDD5'
      : active
        ? '#FFEDD5'
        : hovered
          ? '#E2E8F0'
          : '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = isGrabHovered
      ? tb.id === 'eyedropper'
        ? '#0284C7'
        : tb.id === 'eraser'
          ? '#DB2777'
          : '#EA580C'
      : active
        ? '#EA580C'
        : hovered
          ? '#94A3B8'
          : '#CBD5E1';
    ctx.lineWidth = isGrabHovered ? 2.0 : active ? 1.6 : 1;
    ctx.stroke();
    drawToolIcon(ctx, tb.id, tb.rect, active || isGrabHovered);
  }

  // Slot 8: Outline vs Filled Shape Toggle
  {
    const sr = lay.shapeStyleRect;
    if (sr.width >= 10) {
      const isFilled = paint.shapeStyle === 'filled';
      const isShapeTool = paint.tool === 'rect' || paint.tool === 'ellipse';
      const hovered = paint.hoverUiTarget === 'shapeStyle';
      roundedRect(ctx, sr.x, sr.y, sr.width, sr.height, 4);
      ctx.fillStyle = isFilled && isShapeTool ? '#DBEAFE' : hovered ? '#E2E8F0' : '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = isShapeTool ? '#0284C7' : '#CBD5E1';
      ctx.lineWidth = isShapeTool ? 1.4 : 1;
      ctx.stroke();

      const pad = sr.width * 0.28;
      if (isFilled) {
        ctx.fillStyle = isShapeTool ? '#0369A1' : '#475569';
        ctx.fillRect(sr.x + pad, sr.y + pad, sr.width - pad * 2, sr.height - pad * 2);
      } else {
        ctx.strokeStyle = isShapeTool ? '#0369A1' : '#475569';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sr.x + pad, sr.y + pad, sr.width - pad * 2, sr.height - pad * 2);
      }
    }
  }

  // 3. Workspace Backdrop + Crisp Paper Canvas
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(lay.workspaceRect.x, lay.workspaceRect.y, lay.workspaceRect.width, lay.workspaceRect.height);

  const cr = lay.canvasRect;
  if (cr.width > 4 && cr.height > 4) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.fillRect(cr.x + 2, cr.y + 3, cr.width, cr.height);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(cr.x, cr.y, cr.width, cr.height);

    const offCanvas = getSyncedPaintCanvas(paint);
    if (offCanvas) {
      ctx.save();
      ctx.imageSmoothingEnabled = cr.width < paint.canvasWidth * 0.98;
      ctx.drawImage(offCanvas, cr.x, cr.y, cr.width, cr.height);
      ctx.restore();
    }

    drawShapePreviewOverlay(ctx, paint);

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1;
    ctx.strokeRect(cr.x, cr.y, cr.width, cr.height);

    drawDynamicToolCursor(ctx, paint);
  }

  // 4. Bottom Color Palette Bar
  const pb = lay.paletteBarRect;
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(pb.x, pb.y, pb.width, pb.height);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(pb.x, pb.y, pb.width, 1);

  for (const sw of lay.swatchRects) {
    const isSelected = paint.color.toUpperCase() === sw.color.toUpperCase();
    const liftY = isSelected ? -1.5 : 0;
    roundedRect(ctx, sw.rect.x, sw.rect.y + liftY, sw.rect.width, sw.rect.height, 3);
    ctx.fillStyle = sw.color;
    ctx.fill();

    if (isSelected) {
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1;
      roundedRect(
        ctx,
        sw.rect.x + 1.5,
        sw.rect.y + liftY + 1.5,
        sw.rect.width - 3,
        sw.rect.height - 3,
        2
      );
      ctx.stroke();
    } else {
      ctx.strokeStyle = sw.color.toUpperCase() === '#FFFFFF' ? '#94A3B8' : 'rgba(15, 23, 42, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Status readout on bottom-right of palette bar
  const toolLabelMap: Record<PaintToolId, string> = {
    brush: 'Brush',
    eraser: 'Eraser',
    fill: 'Fill',
    eyedropper: 'Dropper',
    line: 'Line',
    rect: 'Rect',
    ellipse: 'Ellipse',
  };
  const coordStr = paint.hoverCanvasPos
    ? `${Math.floor(paint.hoverCanvasPos.x)},${Math.floor(paint.hoverCanvasPos.y)}`
    : `${paint.canvasWidth}x${paint.canvasHeight}`;
  ctx.fillStyle = '#475569';
  ctx.font = `600 ${compact ? 8.5 : 10.5}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'right';
  ctx.fillText(
    `${toolLabelMap[paint.tool]} · ${coordStr}`,
    pb.x + pb.width - (compact ? 7 : 12),
    pb.y + pb.height * 0.5 + (compact ? 3 : 3.5)
  );

  // 5. Custom Color Picker Popover (when open)
  drawColorPickerPopover(ctx, paint);

  ctx.restore();
}
