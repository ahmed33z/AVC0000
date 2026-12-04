import {
  DesktopWorld,
  PaintLayoutRects,
  PaintStudioState,
  PaintToolId,
  Rect,
} from './types';

export const PAINT_CANVAS_WIDTH = 900;
export const PAINT_CANVAS_HEIGHT = 380;
export const MAX_PAINT_HISTORY = 30;
export const PAINT_TITLEBAR_HEIGHT = 40;

export const CORE_PAINT_PALETTE: string[] = [
  '#1E293B',
  '#FF6B2B',
  '#38BDF8',
  '#10B981',
  '#EF4444',
];

export const EXTENDED_PAINT_PALETTE: string[] = [
  ...CORE_PAINT_PALETTE,
  '#FFFFFF',
  '#64748B',
  '#F59E0B',
  '#FACC15',
  '#84CC16',
  '#0EA5E9',
  '#6366F1',
  '#8B5CF6',
  '#EC4899',
  '#991B1B',
  '#78350F',
];

export const PAINT_TOOL_ORDER: PaintToolId[] = [
  'brush',
  'eraser',
  'fill',
  'eyedropper',
  'line',
  'rect',
  'ellipse',
];

export function clampNum(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function pointInPaintRect(px: number, py: number, r: Rect, pad = 0): boolean {
  return (
    r.width > 0 &&
    r.height > 0 &&
    px >= r.x - pad &&
    px <= r.x + r.width + pad &&
    py >= r.y - pad &&
    py <= r.y + r.height + pad
  );
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.trim().replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return { r, g, b };
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return { r: 30, g: 41, b: 59 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampNum(Math.round(n), 0, 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const hue = ((h % 360) + 360) % 360;
  const sat = clampNum(s, 0, 1);
  const val = clampNum(v, 0, 1);
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hue < 60) {
    rp = c;
    gp = x;
  } else if (hue < 120) {
    rp = x;
    gp = c;
  } else if (hue < 180) {
    gp = c;
    bp = x;
  } else if (hue < 240) {
    gp = x;
    bp = c;
  } else if (hue < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = clampNum(r, 0, 255) / 255;
  const gn = clampNum(g, 0, 255) / 255;
  const bn = clampNum(b, 0, 255) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  let h = 0;
  if (delta > 0.0001) {
    if (max === rn) {
      h = 60 * (((gn - bn) / delta) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / delta + 2);
    } else {
      h = 60 * ((rn - gn) / delta + 4);
    }
    if (h < 0) h += 360;
  }
  const s = max <= 0.0001 ? 0 : delta / max;
  return { h, s, v: max };
}

function createEmptyLayout(): PaintLayoutRects {
  const zero: Rect = { x: 0, y: 0, width: 0, height: 0 };
  return {
    topBarRect: { ...zero },
    toolRailRect: { ...zero },
    paletteBarRect: { ...zero },
    workspaceRect: { ...zero },
    canvasRect: { ...zero },
    undoRect: { ...zero },
    redoRect: { ...zero },
    clearRect: { ...zero },
    activeColorRect: { ...zero },
    customPickerToggleRect: { ...zero },
    shapeStyleRect: { ...zero },
    sizeSliderRect: { ...zero },
    opacitySliderRect: { ...zero },
    hardnessSliderRect: { ...zero },
    toolButtons: [],
    swatchRects: [],
    pickerPopoverRect: { ...zero },
    pickerSvRect: { ...zero },
    pickerHueRect: { ...zero },
    compact: true,
  };
}

function createBlankWhitePixels(width: number, height: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  pixels.fill(255);
  return pixels;
}

export function syncPickerFromColor(paint: PaintStudioState): void {
  const { r, g, b } = hexToRgb(paint.color);
  const hsv = rgbToHsv(r, g, b);
  if (hsv.s > 0.001) {
    paint.pickerHue = hsv.h;
  }
  paint.pickerSat = hsv.s;
  paint.pickerVal = hsv.v;
}

export function createDefaultPaintStudioState(): PaintStudioState {
  const state: PaintStudioState = {
    canvasWidth: PAINT_CANVAS_WIDTH,
    canvasHeight: PAINT_CANVAS_HEIGHT,
    pixels: createBlankWhitePixels(PAINT_CANVAS_WIDTH, PAINT_CANVAS_HEIGHT),
    revision: 1,
    undoStack: [],
    redoStack: [],
    tool: 'brush',
    shapeStyle: 'outline',
    color: CORE_PAINT_PALETTE[0],
    palette: [...EXTENDED_PAINT_PALETTE],
    brushSize: 6,
    eraserSize: 16,
    opacity: 1,
    hardness: 0.9,
    colorPickerOpen: false,
    pickerHue: 215,
    pickerSat: 0.49,
    pickerVal: 0.23,
    activeDrag: 'none',
    strokeBasePixels: null,
    strokeAlphaMap: null,
    lastStrokePt: null,
    strokeModified: false,
    shapeDraft: null,
    hoverCanvasPos: null,
    hoverWorldPos: null,
    hoverUiTarget: null,
    pendingFreshReset: false,
    cursorPencilLocked: false,
    cursorSliderDrag: false,
    layout: createEmptyLayout(),
  };
  syncPickerFromColor(state);
  return state;
}

export function resetPaintStudioInPlace(paint: PaintStudioState): void {
  paint.pixels = createBlankWhitePixels(paint.canvasWidth, paint.canvasHeight);
  paint.revision += 1;
  paint.undoStack = [];
  paint.redoStack = [];
  paint.tool = 'brush';
  paint.shapeStyle = 'outline';
  paint.color = CORE_PAINT_PALETTE[0];
  paint.brushSize = 6;
  paint.eraserSize = 16;
  paint.opacity = 1;
  paint.hardness = 0.9;
  paint.colorPickerOpen = false;
  paint.activeDrag = 'none';
  paint.strokeBasePixels = null;
  paint.strokeAlphaMap = null;
  paint.lastStrokePt = null;
  paint.strokeModified = false;
  paint.shapeDraft = null;
  paint.hoverCanvasPos = null;
  paint.hoverWorldPos = null;
  paint.hoverUiTarget = null;
  paint.pendingFreshReset = false;
  paint.cursorPencilLocked = false;
  paint.cursorSliderDrag = false;
  syncPickerFromColor(paint);
}

export function getActivePaintSize(paint: PaintStudioState): number {
  return paint.tool === 'eraser' ? paint.eraserSize : paint.brushSize;
}

export function setActivePaintSize(paint: PaintStudioState, nextSize: number): void {
  if (paint.tool === 'eraser') {
    paint.eraserSize = clampNum(Math.round(nextSize), 2, 64);
  } else {
    paint.brushSize = clampNum(Math.round(nextSize), 1, 48);
  }
}

export function restorePaintThicknessIfNoActiveReinforcedBox(
  world: Pick<DesktopWorld, 'paint' | 'paintTrapBoxes' | 'savedPaintTraps'>,
  defaultThickness = 6
): boolean {
  const hasActiveReinforced =
    (world.paintTrapBoxes ?? []).some((b) => b.active && b.isReinforced) ||
    (world.savedPaintTraps ?? []).some((s) => s.isReinforced);
  if (hasActiveReinforced) {
    return false;
  }
  if (world.paint.brushSize !== defaultThickness) {
    world.paint.brushSize = clampNum(Math.round(defaultThickness), 1, 48);
    return true;
  }
  return false;
}

export function pushUndoSnapshot(paint: PaintStudioState, snapshot: Uint8ClampedArray): void {
  paint.undoStack.push(snapshot);
  if (paint.undoStack.length > MAX_PAINT_HISTORY) {
    paint.undoStack.shift();
  }
  paint.redoStack = [];
}

export function paintUndo(paint: PaintStudioState): boolean {
  if (paint.undoStack.length === 0) return false;
  const prev = paint.undoStack.pop()!;
  paint.redoStack.push(paint.pixels.slice());
  if (paint.redoStack.length > MAX_PAINT_HISTORY) {
    paint.redoStack.shift();
  }
  paint.pixels.set(prev);
  paint.revision += 1;
  return true;
}

export function paintRedo(paint: PaintStudioState): boolean {
  if (paint.redoStack.length === 0) return false;
  const next = paint.redoStack.pop()!;
  paint.undoStack.push(paint.pixels.slice());
  if (paint.undoStack.length > MAX_PAINT_HISTORY) {
    paint.undoStack.shift();
  }
  paint.pixels.set(next);
  paint.revision += 1;
  return true;
}

export function isPaintCanvasBlank(paint: PaintStudioState): boolean {
  const px = paint.pixels;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i] !== 255 || px[i + 1] !== 255 || px[i + 2] !== 255 || px[i + 3] !== 255) {
      return false;
    }
  }
  return true;
}

export function paintClearCanvas(paint: PaintStudioState): boolean {
  if (isPaintCanvasBlank(paint)) return false;
  pushUndoSnapshot(paint, paint.pixels.slice());
  paint.pixels.fill(255);
  paint.revision += 1;
  return true;
}

function ensureStrokeBuffers(paint: PaintStudioState): {
  base: Uint8ClampedArray;
  alphaMap: Float32Array;
} {
  if (!paint.strokeBasePixels || paint.strokeBasePixels.length !== paint.pixels.length) {
    paint.strokeBasePixels = paint.pixels.slice();
  }
  const pixelCount = paint.canvasWidth * paint.canvasHeight;
  if (!paint.strokeAlphaMap || paint.strokeAlphaMap.length !== pixelCount) {
    paint.strokeAlphaMap = new Float32Array(pixelCount);
  }
  return { base: paint.strokeBasePixels, alphaMap: paint.strokeAlphaMap };
}

function stampDabOnStroke(
  paint: PaintStudioState,
  cx: number,
  cy: number,
  targetR: number,
  targetG: number,
  targetB: number,
  size: number,
  opacity: number,
  hardness: number
): void {
  const w = paint.canvasWidth;
  const h = paint.canvasHeight;
  const { base, alphaMap } = ensureStrokeBuffers(paint);
  const pxBuf = paint.pixels;

  const isPixelBrush = size <= 1.25 && hardness >= 0.9;
  const radius = isPixelBrush ? 0.72 : Math.max(0.9, size * 0.5);
  const pad = Math.ceil(radius) + 1;
  const minX = Math.max(0, Math.floor(cx - pad));
  const maxX = Math.min(w - 1, Math.ceil(cx + pad));
  const minY = Math.max(0, Math.floor(cy - pad));
  const maxY = Math.min(h - 1, Math.ceil(cy + pad));

  const hard = clampNum(hardness, 0, 1);
  const op = clampNum(opacity, 0.05, 1);

  for (let py = minY; py <= maxY; py++) {
    const dy = py + 0.5 - cy;
    const rowIdx = py * w;
    for (let px = minX; px <= maxX; px++) {
      const dx = px + 0.5 - cx;
      const dist = Math.hypot(dx, dy);
      if (dist > radius) continue;

      let falloff = 1;
      if (!isPixelBrush) {
        const norm = dist / radius;
        if (hard >= 0.99) {
          // Crisp edge with 1px subtle anti-alias on larger brushes
          if (radius >= 2.2) {
            const edgeDist = radius - dist;
            falloff = edgeDist >= 0.75 ? 1 : clampNum(edgeDist / 0.75, 0, 1);
          } else {
            falloff = 1;
          }
        } else if (norm > hard) {
          const t = (norm - hard) / Math.max(0.001, 1 - hard);
          falloff = 1 - t * t * (3 - 2 * t);
        }
      }

      const alpha = falloff * op;
      if (alpha <= 0.001) continue;

      const idx = rowIdx + px;
      if (alpha > alphaMap[idx]) {
        alphaMap[idx] = alpha;
        const p = idx * 4;
        const inv = 1 - alpha;
        pxBuf[p] = Math.round(base[p] * inv + targetR * alpha);
        pxBuf[p + 1] = Math.round(base[p + 1] * inv + targetG * alpha);
        pxBuf[p + 2] = Math.round(base[p + 2] * inv + targetB * alpha);
        pxBuf[p + 3] = 255;
      }
    }
  }
}

export function beginPaintStroke(paint: PaintStudioState, cx: number, cy: number): void {
  const clampedX = clampNum(cx, 0, paint.canvasWidth - 0.001);
  const clampedY = clampNum(cy, 0, paint.canvasHeight - 0.001);

  paint.strokeBasePixels = paint.pixels.slice();
  const pixelCount = paint.canvasWidth * paint.canvasHeight;
  if (!paint.strokeAlphaMap || paint.strokeAlphaMap.length !== pixelCount) {
    paint.strokeAlphaMap = new Float32Array(pixelCount);
  } else {
    paint.strokeAlphaMap.fill(0);
  }

  const rgb = paint.tool === 'eraser' ? { r: 255, g: 255, b: 255 } : hexToRgb(paint.color);
  const size = getActivePaintSize(paint);
  const opacity = paint.tool === 'eraser' ? Math.max(0.2, paint.opacity) : paint.opacity;

  stampDabOnStroke(paint, clampedX, clampedY, rgb.r, rgb.g, rgb.b, size, opacity, paint.hardness);
  paint.lastStrokePt = { x: clampedX, y: clampedY };
  paint.strokeModified = true;
  paint.revision += 1;
}

export function continuePaintStroke(paint: PaintStudioState, cx: number, cy: number): void {
  const clampedX = clampNum(cx, 0, paint.canvasWidth - 0.001);
  const clampedY = clampNum(cy, 0, paint.canvasHeight - 0.001);
  if (!paint.lastStrokePt || !paint.strokeBasePixels) {
    beginPaintStroke(paint, clampedX, clampedY);
    return;
  }

  const x0 = paint.lastStrokePt.x;
  const y0 = paint.lastStrokePt.y;
  const dist = Math.hypot(clampedX - x0, clampedY - y0);
  const size = getActivePaintSize(paint);
  const stepSpacing = Math.max(0.35, size * 0.16);
  const steps = Math.max(1, Math.ceil(dist / stepSpacing));

  const rgb = paint.tool === 'eraser' ? { r: 255, g: 255, b: 255 } : hexToRgb(paint.color);
  const opacity = paint.tool === 'eraser' ? Math.max(0.2, paint.opacity) : paint.opacity;

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = x0 + (clampedX - x0) * t;
    const sy = y0 + (clampedY - y0) * t;
    stampDabOnStroke(paint, sx, sy, rgb.r, rgb.g, rgb.b, size, opacity, paint.hardness);
  }

  paint.lastStrokePt = { x: clampedX, y: clampedY };
  paint.strokeModified = true;
  paint.revision += 1;
}

export function endPaintStroke(paint: PaintStudioState): boolean {
  const committed = Boolean(paint.strokeBasePixels && paint.strokeModified);
  if (committed && paint.strokeBasePixels) {
    pushUndoSnapshot(paint, paint.strokeBasePixels);
  }
  paint.strokeBasePixels = null;
  paint.lastStrokePt = null;
  paint.strokeModified = false;
  return committed;
}

export function paintFloodFill(
  paint: PaintStudioState,
  cx: number,
  cy: number,
  tolerance = 32
): boolean {
  const w = paint.canvasWidth;
  const h = paint.canvasHeight;
  const sx = clampNum(Math.floor(cx), 0, w - 1);
  const sy = clampNum(Math.floor(cy), 0, h - 1);
  const px = paint.pixels;

  const seedOffset = (sy * w + sx) * 4;
  const sr = px[seedOffset];
  const sg = px[seedOffset + 1];
  const sb = px[seedOffset + 2];

  const fill = hexToRgb(paint.color);
  const op = clampNum(paint.opacity, 0.05, 1);

  if (op >= 0.999 && sr === fill.r && sg === fill.g && sb === fill.b) {
    return false;
  }

  const before = px.slice();
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;

  const matchesSeed = (pixelIndex: number): boolean => {
    if (visited[pixelIndex]) return false;
    const o = pixelIndex * 4;
    return (
      Math.abs(px[o] - sr) <= tolerance &&
      Math.abs(px[o + 1] - sg) <= tolerance &&
      Math.abs(px[o + 2] - sb) <= tolerance
    );
  };

  const seedIdx = sy * w + sx;
  stack[sp++] = seedIdx;
  visited[seedIdx] = 1;

  const inv = 1 - op;
  let filledCount = 0;

  while (sp > 0) {
    const curr = stack[--sp];
    const cyRow = Math.floor(curr / w);
    let lx = curr - cyRow * w;
    while (lx > 0 && matchesSeed(cyRow * w + lx - 1)) {
      lx--;
      visited[cyRow * w + lx] = 1;
    }

    let spanAbove = false;
    let spanBelow = false;
    let x = lx;

    while (x < w) {
      const idx = cyRow * w + x;
      if (idx !== curr && x !== lx && !visited[idx]) {
        if (!matchesSeed(idx)) break;
        visited[idx] = 1;
      }

      const o = idx * 4;
      px[o] = Math.round(px[o] * inv + fill.r * op);
      px[o + 1] = Math.round(px[o + 1] * inv + fill.g * op);
      px[o + 2] = Math.round(px[o + 2] * inv + fill.b * op);
      px[o + 3] = 255;
      filledCount++;

      if (cyRow > 0) {
        const upIdx = (cyRow - 1) * w + x;
        const upMatch = matchesSeed(upIdx);
        if (!spanAbove && upMatch) {
          visited[upIdx] = 1;
          stack[sp++] = upIdx;
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }

      if (cyRow < h - 1) {
        const dnIdx = (cyRow + 1) * w + x;
        const dnMatch = matchesSeed(dnIdx);
        if (!spanBelow && dnMatch) {
          visited[dnIdx] = 1;
          stack[sp++] = dnIdx;
          spanBelow = true;
        } else if (spanBelow && !dnMatch) {
          spanBelow = false;
        }
      }

      x++;
      if (x < w) {
        const nextIdx = cyRow * w + x;
        if (!visited[nextIdx]) {
          if (!matchesSeed(nextIdx)) break;
          visited[nextIdx] = 1;
        }
      }
    }
  }

  if (filledCount === 0) return false;
  pushUndoSnapshot(paint, before);
  paint.revision += 1;
  return true;
}

export function commitPaintShape(
  paint: PaintStudioState,
  tool: 'line' | 'rect' | 'ellipse',
  rawStartX: number,
  rawStartY: number,
  rawEndX: number,
  rawEndY: number,
  filled: boolean
): boolean {
  const w = paint.canvasWidth;
  const h = paint.canvasHeight;
  const x0 = clampNum(rawStartX, 0, w - 0.001);
  const y0 = clampNum(rawStartY, 0, h - 0.001);
  const x1 = clampNum(rawEndX, 0, w - 0.001);
  const y1 = clampNum(rawEndY, 0, h - 0.001);

  const before = paint.pixels.slice();
  paint.strokeBasePixels = before;
  const pixelCount = w * h;
  if (!paint.strokeAlphaMap || paint.strokeAlphaMap.length !== pixelCount) {
    paint.strokeAlphaMap = new Float32Array(pixelCount);
  } else {
    paint.strokeAlphaMap.fill(0);
  }

  const rgb = hexToRgb(paint.color);
  const size = paint.brushSize;
  const op = clampNum(paint.opacity, 0.05, 1);
  const hard = clampNum(paint.hardness, 0, 1);
  const stepSpacing = Math.max(0.35, size * 0.16);

  const strokeSegment = (ax: number, ay: number, bx: number, by: number) => {
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(dist / stepSpacing));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      stampDabOnStroke(
        paint,
        ax + (bx - ax) * t,
        ay + (by - ay) * t,
        rgb.r,
        rgb.g,
        rgb.b,
        size,
        op,
        hard
      );
    }
  };

  if (tool === 'line') {
    strokeSegment(x0, y0, x1, y1);
  } else if (tool === 'rect') {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    if (filled) {
      const ix0 = Math.max(0, Math.floor(minX));
      const ix1 = Math.min(w - 1, Math.ceil(maxX));
      const iy0 = Math.max(0, Math.floor(minY));
      const iy1 = Math.min(h - 1, Math.ceil(maxY));
      const alphaMap = paint.strokeAlphaMap!;
      const pxBuf = paint.pixels;
      const inv = 1 - op;
      for (let py = iy0; py <= iy1; py++) {
        const row = py * w;
        for (let px = ix0; px <= ix1; px++) {
          const idx = row + px;
          alphaMap[idx] = op;
          const p = idx * 4;
          pxBuf[p] = Math.round(before[p] * inv + rgb.r * op);
          pxBuf[p + 1] = Math.round(before[p + 1] * inv + rgb.g * op);
          pxBuf[p + 2] = Math.round(before[p + 2] * inv + rgb.b * op);
          pxBuf[p + 3] = 255;
        }
      }
    } else {
      strokeSegment(minX, minY, maxX, minY);
      strokeSegment(maxX, minY, maxX, maxY);
      strokeSegment(maxX, maxY, minX, maxY);
      strokeSegment(minX, maxY, minX, minY);
    }
  } else {
    const cx = (x0 + x1) * 0.5;
    const cy = (y0 + y1) * 0.5;
    const rx = Math.max(0.5, Math.abs(x1 - x0) * 0.5);
    const ry = Math.max(0.5, Math.abs(y1 - y0) * 0.5);

    if (filled) {
      const ix0 = Math.max(0, Math.floor(cx - rx - 1));
      const ix1 = Math.min(w - 1, Math.ceil(cx + rx + 1));
      const iy0 = Math.max(0, Math.floor(cy - ry - 1));
      const iy1 = Math.min(h - 1, Math.ceil(cy + ry + 1));
      const alphaMap = paint.strokeAlphaMap!;
      const pxBuf = paint.pixels;
      for (let py = iy0; py <= iy1; py++) {
        const ny = (py + 0.5 - cy) / ry;
        const row = py * w;
        for (let px = ix0; px <= ix1; px++) {
          const nx = (px + 0.5 - cx) / rx;
          const d = Math.hypot(nx, ny);
          if (d > 1 + 0.75 / Math.min(rx, ry)) continue;
          const aa = d <= 1 ? 1 : clampNum((1 + 0.75 / Math.min(rx, ry) - d) / (0.75 / Math.min(rx, ry)), 0, 1);
          const a = aa * op;
          if (a <= 0.001) continue;
          const idx = row + px;
          alphaMap[idx] = a;
          const p = idx * 4;
          const inv = 1 - a;
          pxBuf[p] = Math.round(before[p] * inv + rgb.r * a);
          pxBuf[p + 1] = Math.round(before[p + 1] * inv + rgb.g * a);
          pxBuf[p + 2] = Math.round(before[p + 2] * inv + rgb.b * a);
          pxBuf[p + 3] = 255;
        }
      }
    } else {
      const approxPerimeter =
        Math.PI * (3 * (rx + ry) - Math.sqrt(Math.max(0.01, (3 * rx + ry) * (rx + 3 * ry))));
      const steps = Math.max(36, Math.ceil(approxPerimeter / stepSpacing));
      let prevPx = cx + rx;
      let prevPy = cy;
      for (let i = 1; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const nx = cx + Math.cos(theta) * rx;
        const ny = cy + Math.sin(theta) * ry;
        strokeSegment(prevPx, prevPy, nx, ny);
        prevPx = nx;
        prevPy = ny;
      }
    }
  }

  pushUndoSnapshot(paint, before);
  paint.strokeBasePixels = null;
  paint.revision += 1;
  return true;
}

export function samplePaintPixel(paint: PaintStudioState, cx: number, cy: number): string {
  const ix = clampNum(Math.floor(cx), 0, paint.canvasWidth - 1);
  const iy = clampNum(Math.floor(cy), 0, paint.canvasHeight - 1);
  const o = (iy * paint.canvasWidth + ix) * 4;
  const hex = rgbToHex(paint.pixels[o], paint.pixels[o + 1], paint.pixels[o + 2]);
  paint.color = hex;
  syncPickerFromColor(paint);
  return hex;
}

export function computePaintLayout(windowRect: Rect, paint: PaintStudioState): void {
  const bodyY = windowRect.y + PAINT_TITLEBAR_HEIGHT;
  const bodyH = Math.max(0, windowRect.height - PAINT_TITLEBAR_HEIGHT);
  const lay = paint.layout;

  if (windowRect.width < 60 || bodyH < 40) {
    const empty = createEmptyLayout();
    Object.assign(lay, empty);
    return;
  }

  const compact = windowRect.width < 560 || bodyH < 260;
  lay.compact = compact;

  const topH = compact ? 25 : 38;
  const paletteH = compact ? 20 : 34;
  const railW = compact ? 32 : 44;

  lay.topBarRect = { x: windowRect.x, y: bodyY, width: windowRect.width, height: topH };
  const midH = Math.max(12, bodyH - topH - paletteH);
  lay.toolRailRect = { x: windowRect.x, y: bodyY + topH, width: railW, height: midH };
  lay.paletteBarRect = {
    x: windowRect.x,
    y: bodyY + bodyH - paletteH,
    width: windowRect.width,
    height: paletteH,
  };
  lay.workspaceRect = {
    x: windowRect.x + railW,
    y: bodyY + topH,
    width: Math.max(16, windowRect.width - railW),
    height: midH,
  };

  // Fitted aspect-preserving paper canvas inside workspaceRect
  const pad = compact ? 3 : 14;
  const availW = Math.max(14, lay.workspaceRect.width - pad * 2);
  const availH = Math.max(10, lay.workspaceRect.height - pad * 2);
  const scale = Math.min(availW / paint.canvasWidth, availH / paint.canvasHeight);
  const cw = Math.max(12, paint.canvasWidth * scale);
  const ch = Math.max(10, paint.canvasHeight * scale);
  lay.canvasRect = {
    x: lay.workspaceRect.x + (lay.workspaceRect.width - cw) * 0.5,
    y: lay.workspaceRect.y + (lay.workspaceRect.height - ch) * 0.5,
    width: cw,
    height: ch,
  };

  // Top bar controls
  const px = compact ? 6 : 10;
  const bh = compact ? 18 : 26;
  const by = bodyY + (topH - bh) * 0.5;
  let curX = windowRect.x + px;

  lay.undoRect = { x: curX, y: by, width: bh, height: bh };
  curX += bh + 3;
  lay.redoRect = { x: curX, y: by, width: bh, height: bh };
  curX += bh + (compact ? 5 : 8);

  const clearW = compact ? 20 : 54;
  lay.clearRect = { x: curX, y: by, width: clearW, height: bh };
  curX += clearW + (compact ? 5 : 10);

  lay.activeColorRect = { x: curX, y: by, width: bh, height: bh };
  curX += bh + 3;
  const pickerW = compact ? 18 : 26;
  lay.customPickerToggleRect = { x: curX, y: by, width: pickerW, height: bh };
  curX += pickerW + (compact ? 4 : 8);

  // Shape Fill/Outline Toggle neatly integrated into top bar
  lay.shapeStyleRect = { x: curX, y: by, width: bh, height: bh };
  curX += bh + (compact ? 5 : 12);

  const rightBound = windowRect.x + windowRect.width - px;
  const slidersAvail = Math.max(0, rightBound - curX);
  const sliderGap = compact ? 5 : 10;
  if (slidersAvail >= 72) {
    const usableW = slidersAvail - sliderGap * 2;
    const sizeW = usableW * 0.38;
    const otherW = usableW * 0.31;
    lay.sizeSliderRect = { x: curX, y: by, width: sizeW, height: bh };
    lay.opacitySliderRect = { x: curX + sizeW + sliderGap, y: by, width: otherW, height: bh };
    lay.hardnessSliderRect = {
      x: curX + sizeW + otherW + sliderGap * 2,
      y: by,
      width: otherW,
      height: bh,
    };
  } else {
    lay.sizeSliderRect = { x: 0, y: 0, width: 0, height: 0 };
    lay.opacitySliderRect = { x: 0, y: 0, width: 0, height: 0 };
    lay.hardnessSliderRect = { x: 0, y: 0, width: 0, height: 0 };
  }

  // Left Tool Rail: strictly 1 single vertical column of the 7 tools
  const railPadX = compact ? 4 : 7;
  const railPadY = compact ? 3 : 8;
  const rowGap = compact ? 2 : 5;
  const toolCount = PAINT_TOOL_ORDER.length;
  const maxBtnW = Math.floor(railW - railPadX * 2);
  const maxBtnH = Math.floor((midH - railPadY * 2 - rowGap * (toolCount - 1)) / toolCount);
  const btnSize = clampNum(Math.min(compact ? 22 : 28, maxBtnW, maxBtnH), 12, 30);
  const colTotalH = btnSize * toolCount + rowGap * (toolCount - 1);
  const gridStartX = lay.toolRailRect.x + (railW - btnSize) * 0.5;
  const gridStartY = lay.toolRailRect.y + Math.max(railPadY, (midH - colTotalH) * 0.5);

  lay.toolButtons = PAINT_TOOL_ORDER.map((id, idx) => ({
    id,
    rect: {
      x: gridStartX,
      y: gridStartY + idx * (btnSize + rowGap),
      width: btnSize,
      height: btnSize,
    },
  }));

  // Bottom Palette Bar
  const swSize = compact ? 14 : 22;
  const swGap = compact ? 3 : 5;
  const swY = lay.paletteBarRect.y + (paletteH - swSize) * 0.5;
  const statusReserve = compact ? 78 : 156;
  const maxPaletteRight = windowRect.x + windowRect.width - statusReserve;
  let swX = windowRect.x + px;
  lay.swatchRects = [];
  for (const col of paint.palette) {
    if (swX + swSize > maxPaletteRight) break;
    lay.swatchRects.push({
      color: col,
      rect: { x: swX, y: swY, width: swSize, height: swSize },
    });
    swX += swSize + swGap;
  }

  // Custom Color Picker Popover (anchored under customPickerToggleRect, strictly inside window)
  if (paint.colorPickerOpen) {
    const popW = Math.min(windowRect.width - 14, compact ? 174 : 232);
    const popH = Math.min(Math.max(82, bodyH - topH - 6), compact ? 128 : 186);
    const popX = clampNum(
      lay.activeColorRect.x,
      windowRect.x + 6,
      Math.max(windowRect.x + 6, windowRect.x + windowRect.width - popW - 6)
    );
    const popY = clampNum(
      bodyY + topH + 3,
      bodyY + topH + 2,
      Math.max(bodyY + topH + 2, windowRect.y + windowRect.height - popH - 4)
    );
    lay.pickerPopoverRect = { x: popX, y: popY, width: popW, height: popH };
    const innerPad = compact ? 7 : 10;
    const hueW = compact ? 14 : 18;
    const footerH = compact ? 20 : 26;
    const svW = Math.max(40, popW - innerPad * 3 - hueW);
    const svH = Math.max(40, popH - innerPad * 2 - footerH);
    lay.pickerSvRect = { x: popX + innerPad, y: popY + innerPad, width: svW, height: svH };
    lay.pickerHueRect = {
      x: popX + innerPad * 2 + svW,
      y: popY + innerPad,
      width: hueW,
      height: svH,
    };
  } else {
    lay.pickerPopoverRect = { x: 0, y: 0, width: 0, height: 0 };
    lay.pickerSvRect = { x: 0, y: 0, width: 0, height: 0 };
    lay.pickerHueRect = { x: 0, y: 0, width: 0, height: 0 };
  }
}

export function worldToCanvasPoint(
  paint: PaintStudioState,
  wx: number,
  wy: number,
  clampToCanvas = true
): { x: number; y: number } {
  const cr = paint.layout.canvasRect;
  if (cr.width <= 0 || cr.height <= 0) {
    return { x: 0, y: 0 };
  }
  const u = (wx - cr.x) / cr.width;
  const v = (wy - cr.y) / cr.height;
  const rawX = u * paint.canvasWidth;
  const rawY = v * paint.canvasHeight;
  if (!clampToCanvas) {
    return { x: rawX, y: rawY };
  }
  return {
    x: clampNum(rawX, 0, paint.canvasWidth - 0.001),
    y: clampNum(rawY, 0, paint.canvasHeight - 0.001),
  };
}

export interface PaintThicknessSliderGeometry {
  rect: Rect;
  trackX: number;
  trackW: number;
  trackY: number;
  trackH: number;
  thumbX: number;
  thumbY: number;
  minSize: number;
  maxSize: number;
  currentSize: number;
  ratio: number;
}

export function getPaintThicknessSliderGeometry(
  paint: PaintStudioState,
  sizeOverride?: number
): PaintThicknessSliderGeometry | null {
  const r = paint.layout.sizeSliderRect;
  if (r.width <= 4 || r.height <= 4) return null;
  const compact = paint.layout.compact;
  const padX = compact ? 4 : 6;
  const trackX = r.x + padX;
  const trackW = Math.max(8, r.width - padX * 2);
  const trackY = r.y + r.height - (compact ? 4.5 : 7);
  const trackH = compact ? 2.5 : 3.5;
  const thumbY = trackY + trackH * 0.5;
  const minSize = paint.tool === 'eraser' ? 2 : 1;
  const maxSize = paint.tool === 'eraser' ? 64 : 48;
  const currentSize =
    sizeOverride !== undefined
      ? clampNum(sizeOverride, minSize, maxSize)
      : getActivePaintSize(paint);
  const ratio = clampNum((currentSize - minSize) / (maxSize - minSize), 0, 1);
  const thumbX = trackX + trackW * ratio;
  return {
    rect: r,
    trackX,
    trackW,
    trackY,
    trackH,
    thumbX,
    thumbY,
    minSize,
    maxSize,
    currentSize,
    ratio,
  };
}

function applySliderAtWorldX(paint: PaintStudioState, kind: 'size' | 'opacity' | 'hardness', wx: number): void {
  const lay = paint.layout;
  const r =
    kind === 'size'
      ? lay.sizeSliderRect
      : kind === 'opacity'
        ? lay.opacitySliderRect
        : lay.hardnessSliderRect;
  if (r.width <= 4) return;
  const padX = lay.compact ? 4 : 6;
  const trackX = r.x + padX;
  const trackW = Math.max(8, r.width - padX * 2);
  const t = clampNum((wx - trackX) / trackW, 0, 1);

  if (kind === 'size') {
    const minS = paint.tool === 'eraser' ? 2 : 1;
    const maxS = paint.tool === 'eraser' ? 64 : 48;
    setActivePaintSize(paint, minS + t * (maxS - minS));
  } else if (kind === 'opacity') {
    paint.opacity = Math.round((0.1 + t * 0.9) * 100) / 100;
  } else {
    paint.hardness = Math.round(t * 100) / 100;
  }
}

export function applyPaintSizeSliderAtWorldX(paint: PaintStudioState, wx: number): number {
  applySliderAtWorldX(paint, 'size', wx);
  return getActivePaintSize(paint);
}

function applyColorPickerDrag(paint: PaintStudioState, kind: 'pickerSv' | 'pickerHue', wx: number, wy: number): void {
  const lay = paint.layout;
  if (kind === 'pickerSv') {
    const r = lay.pickerSvRect;
    if (r.width <= 2 || r.height <= 2) return;
    paint.pickerSat = clampNum((wx - r.x) / r.width, 0, 1);
    paint.pickerVal = clampNum(1 - (wy - r.y) / r.height, 0, 1);
  } else {
    const r = lay.pickerHueRect;
    if (r.height <= 2) return;
    paint.pickerHue = clampNum((wy - r.y) / r.height, 0, 1) * 359.9;
  }
  const rgb = hsvToRgb(paint.pickerHue, paint.pickerSat, paint.pickerVal);
  paint.color = rgbToHex(rgb.r, rgb.g, rgb.b);
}

export function handlePaintPointerDown(
  paint: PaintStudioState,
  windowRect: Rect,
  wx: number,
  wy: number,
  unavailableTools?: ReadonlySet<PaintToolId>
): boolean {
  computePaintLayout(windowRect, paint);
  const lay = paint.layout;

  if (paint.colorPickerOpen) {
    if (pointInPaintRect(wx, wy, lay.pickerSvRect, 2)) {
      paint.activeDrag = 'pickerSv';
      applyColorPickerDrag(paint, 'pickerSv', wx, wy);
      return true;
    }
    if (pointInPaintRect(wx, wy, lay.pickerHueRect, 2)) {
      paint.activeDrag = 'pickerHue';
      applyColorPickerDrag(paint, 'pickerHue', wx, wy);
      return true;
    }
    if (pointInPaintRect(wx, wy, lay.pickerPopoverRect, 0)) {
      return true;
    }
    paint.colorPickerOpen = false;
    computePaintLayout(windowRect, paint);
    if (
      pointInPaintRect(wx, wy, lay.customPickerToggleRect, 2) ||
      pointInPaintRect(wx, wy, lay.activeColorRect, 2)
    ) {
      return true;
    }
    return true;
  }

  if (pointInPaintRect(wx, wy, lay.undoRect, 2)) {
    paintUndo(paint);
    return true;
  }
  if (pointInPaintRect(wx, wy, lay.redoRect, 2)) {
    paintRedo(paint);
    return true;
  }
  if (pointInPaintRect(wx, wy, lay.clearRect, 2)) {
    paintClearCanvas(paint);
    return true;
  }
  if (
    pointInPaintRect(wx, wy, lay.customPickerToggleRect, 2) ||
    pointInPaintRect(wx, wy, lay.activeColorRect, 2)
  ) {
    paint.colorPickerOpen = !paint.colorPickerOpen;
    computePaintLayout(windowRect, paint);
    return true;
  }

  if (pointInPaintRect(wx, wy, lay.sizeSliderRect, 2)) {
    paint.activeDrag = 'size';
    applySliderAtWorldX(paint, 'size', wx);
    return true;
  }
  if (pointInPaintRect(wx, wy, lay.opacitySliderRect, 2)) {
    paint.activeDrag = 'opacity';
    applySliderAtWorldX(paint, 'opacity', wx);
    return true;
  }
  if (pointInPaintRect(wx, wy, lay.hardnessSliderRect, 2)) {
    paint.activeDrag = 'hardness';
    applySliderAtWorldX(paint, 'hardness', wx);
    return true;
  }

  for (const tb of lay.toolButtons) {
    if (unavailableTools?.has(tb.id)) continue;
    if (pointInPaintRect(wx, wy, tb.rect, 2)) {
      paint.tool = tb.id;
      return true;
    }
  }
  if (pointInPaintRect(wx, wy, lay.shapeStyleRect, 2)) {
    paint.shapeStyle = paint.shapeStyle === 'outline' ? 'filled' : 'outline';
    return true;
  }

  for (const sw of lay.swatchRects) {
    if (pointInPaintRect(wx, wy, sw.rect, 2)) {
      paint.color = sw.color;
      syncPickerFromColor(paint);
      return true;
    }
  }

  if (pointInPaintRect(wx, wy, lay.canvasRect, 0)) {
    // Prevent player from scribbling/drawing inside Paint canvas whenever Cursor has selected the Pencil
    if (paint.cursorPencilLocked) {
      paint.activeDrag = 'none';
      paint.shapeDraft = null;
      return false;
    }
    const pt = worldToCanvasPoint(paint, wx, wy, true);
    if (paint.tool === 'brush' || paint.tool === 'eraser') {
      paint.activeDrag = 'stroke';
      beginPaintStroke(paint, pt.x, pt.y);
      return true;
    }
    if (paint.tool === 'fill') {
      paintFloodFill(paint, pt.x, pt.y);
      return true;
    }
    if (paint.tool === 'eyedropper') {
      paint.activeDrag = 'eyedropper';
      samplePaintPixel(paint, pt.x, pt.y);
      return true;
    }
    paint.activeDrag = 'shape';
    paint.shapeDraft = {
      tool: paint.tool,
      startX: pt.x,
      startY: pt.y,
      endX: pt.x,
      endY: pt.y,
      filled: paint.shapeStyle === 'filled',
    };
    return true;
  }

  return false;
}

export function updatePaintHover(
  paint: PaintStudioState,
  windowRect: Rect,
  wx: number,
  wy: number,
  occluded: boolean,
  unavailableTools?: ReadonlySet<PaintToolId>
): void {
  if (occluded) {
    paint.hoverCanvasPos = null;
    paint.hoverWorldPos = null;
    paint.hoverUiTarget = null;
    return;
  }
  computePaintLayout(windowRect, paint);
  const lay = paint.layout;

  if (pointInPaintRect(wx, wy, lay.canvasRect, 0) && !pointInPaintRect(wx, wy, lay.pickerPopoverRect, 0)) {
    paint.hoverCanvasPos = worldToCanvasPoint(paint, wx, wy, true);
    paint.hoverWorldPos = { x: wx, y: wy };
    paint.hoverUiTarget = 'canvas';
    return;
  }

  paint.hoverCanvasPos = null;
  paint.hoverWorldPos = null;

  if (pointInPaintRect(wx, wy, lay.undoRect, 1)) paint.hoverUiTarget = 'undo';
  else if (pointInPaintRect(wx, wy, lay.redoRect, 1)) paint.hoverUiTarget = 'redo';
  else if (pointInPaintRect(wx, wy, lay.clearRect, 1)) paint.hoverUiTarget = 'clear';
  else if (pointInPaintRect(wx, wy, lay.customPickerToggleRect, 1) || pointInPaintRect(wx, wy, lay.activeColorRect, 1)) {
    paint.hoverUiTarget = 'colorPicker';
  } else if (pointInPaintRect(wx, wy, lay.sizeSliderRect, 1)) paint.hoverUiTarget = 'size';
  else if (pointInPaintRect(wx, wy, lay.opacitySliderRect, 1)) paint.hoverUiTarget = 'opacity';
  else if (pointInPaintRect(wx, wy, lay.hardnessSliderRect, 1)) paint.hoverUiTarget = 'hardness';
  else if (pointInPaintRect(wx, wy, lay.shapeStyleRect, 1)) paint.hoverUiTarget = 'shapeStyle';
  else {
    const tb = lay.toolButtons.find((b) => !unavailableTools?.has(b.id) && pointInPaintRect(wx, wy, b.rect, 1));
    if (tb) {
      paint.hoverUiTarget = `tool:${tb.id}`;
    } else {
      const sw = lay.swatchRects.find((s) => pointInPaintRect(wx, wy, s.rect, 1));
      paint.hoverUiTarget = sw ? `swatch:${sw.color}` : null;
    }
  }
}

export function handlePaintPointerMove(
  paint: PaintStudioState,
  windowRect: Rect,
  wx: number,
  wy: number
): boolean {
  if (paint.activeDrag === 'none') return false;
  computePaintLayout(windowRect, paint);

  if (paint.activeDrag === 'stroke') {
    if (paint.cursorPencilLocked) {
      endPaintStroke(paint);
      paint.activeDrag = 'none';
      return false;
    }
    const pt = worldToCanvasPoint(paint, wx, wy, true);
    continuePaintStroke(paint, pt.x, pt.y);
    paint.hoverCanvasPos = pt;
    paint.hoverWorldPos = {
      x: clampNum(wx, paint.layout.canvasRect.x, paint.layout.canvasRect.x + paint.layout.canvasRect.width),
      y: clampNum(wy, paint.layout.canvasRect.y, paint.layout.canvasRect.y + paint.layout.canvasRect.height),
    };
    return true;
  }

  if (paint.activeDrag === 'shape' && paint.shapeDraft) {
    if (paint.cursorPencilLocked) {
      paint.shapeDraft = null;
      paint.activeDrag = 'none';
      return false;
    }
    const pt = worldToCanvasPoint(paint, wx, wy, true);
    paint.shapeDraft.endX = pt.x;
    paint.shapeDraft.endY = pt.y;
    paint.hoverCanvasPos = pt;
    paint.hoverWorldPos = {
      x: clampNum(wx, paint.layout.canvasRect.x, paint.layout.canvasRect.x + paint.layout.canvasRect.width),
      y: clampNum(wy, paint.layout.canvasRect.y, paint.layout.canvasRect.y + paint.layout.canvasRect.height),
    };
    return true;
  }

  if (paint.activeDrag === 'eyedropper') {
    const pt = worldToCanvasPoint(paint, wx, wy, true);
    samplePaintPixel(paint, pt.x, pt.y);
    paint.hoverCanvasPos = pt;
    return true;
  }

  if (
    paint.activeDrag === 'size' ||
    paint.activeDrag === 'opacity' ||
    paint.activeDrag === 'hardness'
  ) {
    if (paint.activeDrag === 'size' && paint.cursorSliderDrag) {
      return false;
    }
    applySliderAtWorldX(paint, paint.activeDrag, wx);
    return true;
  }

  if (paint.activeDrag === 'pickerSv' || paint.activeDrag === 'pickerHue') {
    applyColorPickerDrag(paint, paint.activeDrag, wx, wy);
    return true;
  }

  return false;
}

export function handlePaintPointerUp(paint: PaintStudioState): boolean {
  const drag = paint.activeDrag;
  if (drag === 'none') return false;
  if (drag === 'size' && paint.cursorSliderDrag) return false;

  if (drag === 'stroke') {
    endPaintStroke(paint);
  } else if (drag === 'shape' && paint.shapeDraft) {
    const d = paint.shapeDraft;
    commitPaintShape(paint, d.tool, d.startX, d.startY, d.endX, d.endY, d.filled);
    paint.shapeDraft = null;
  }

  paint.activeDrag = 'none';
  return true;
}

export function meltPaintCanvasPixelsAt(
  paint: PaintStudioState,
  cx: number,
  cy: number,
  radius: number
): string | null {
  const w = paint.canvasWidth;
  const h = paint.canvasHeight;
  if (w <= 0 || h <= 0) return null;
  const r = Math.max(2, radius);
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(w - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(h - 1, Math.ceil(cy + r));
  const pxBuf = paint.pixels;

  let touched = false;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sampleCount = 0;

  // Iterate bottom-up so downward ink-melt smear flows naturally into pixels below
  for (let py = maxY; py >= minY; py--) {
    const dy = py + 0.5 - cy;
    for (let px = minX; px <= maxX; px++) {
      const dx = px + 0.5 - cx;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;

      const idx = (py * w + px) * 4;
      const pr = pxBuf[idx];
      const pg = pxBuf[idx + 1];
      const pb = pxBuf[idx + 2];
      if (pr >= 248 && pg >= 248 && pb >= 248) continue;

      touched = true;
      sumR += pr;
      sumG += pg;
      sumB += pb;
      sampleCount++;

      const strength = clampNum(1 - dist / r, 0.18, 1);
      // Dissolve contacted pigment toward white + dilute cyan tint
      const dissolve = clampNum(0.45 + strength * 0.45, 0.35, 0.92);
      pxBuf[idx] = Math.round(pr + (255 - pr) * dissolve);
      pxBuf[idx + 1] = Math.round(pg + (255 - pg) * dissolve);
      pxBuf[idx + 2] = Math.round(pb + (255 - pb) * dissolve);
      pxBuf[idx + 3] = 255;

      // Smear a faint trace downward below the melt zone (within canvas bounds)
      const dripLen = Math.round(1 + strength * 3);
      for (let dOff = 1; dOff <= dripLen; dOff++) {
        const ny = py + dOff;
        if (ny >= h) break;
        const nIdx = (ny * w + px) * 4;
        if (pxBuf[nIdx] >= 246 && pxBuf[nIdx + 1] >= 246 && pxBuf[nIdx + 2] >= 246) {
          const stain = 0.28 * (1 - dOff / (dripLen + 1));
          pxBuf[nIdx] = Math.round(255 + (pr - 255) * stain);
          pxBuf[nIdx + 1] = Math.round(255 + (pg - 255) * stain);
          pxBuf[nIdx + 2] = Math.round(255 + (pb - 255) * stain);
          pxBuf[nIdx + 3] = 255;
        }
      }
    }
  }

  if (!touched) return null;
  paint.revision += 1;
  if (sampleCount > 0) {
    return rgbToHex(sumR / sampleCount, sumG / sampleCount, sumB / sampleCount);
  }
  return null;
}

export function erasePaintCanvasPixelsAt(
  paint: PaintStudioState,
  cx: number,
  cy: number,
  radius: number
): boolean {
  const w = paint.canvasWidth;
  const h = paint.canvasHeight;
  if (w <= 0 || h <= 0) return false;
  const r = Math.max(2, radius);
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(w - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(h - 1, Math.ceil(cy + r));
  const pxBuf = paint.pixels;

  let modified = false;
  for (let py = minY; py <= maxY; py++) {
    const dy = py + 0.5 - cy;
    for (let px = minX; px <= maxX; px++) {
      const dx = px + 0.5 - cx;
      if (Math.hypot(dx, dy) > r) continue;
      const idx = (py * w + px) * 4;
      if (pxBuf[idx] !== 255 || pxBuf[idx + 1] !== 255 || pxBuf[idx + 2] !== 255) {
        pxBuf[idx] = 255;
        pxBuf[idx + 1] = 255;
        pxBuf[idx + 2] = 255;
        pxBuf[idx + 3] = 255;
        modified = true;
      }
    }
  }
  if (modified) {
    paint.revision += 1;
  }
  return modified;
}

export function worldRectToCanvasRect(paint: PaintStudioState, worldRect: Rect): Rect {
  const cr = paint.layout.canvasRect;
  if (cr.width <= 0 || cr.height <= 0 || paint.canvasWidth <= 0 || paint.canvasHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const tl = worldToCanvasPoint(paint, worldRect.x, worldRect.y, true);
  const br = worldToCanvasPoint(
    paint,
    worldRect.x + worldRect.width,
    worldRect.y + worldRect.height,
    true
  );
  const x = Math.max(0, Math.floor(Math.min(tl.x, br.x)));
  const y = Math.max(0, Math.floor(Math.min(tl.y, br.y)));
  const maxX = Math.min(paint.canvasWidth - 1, Math.ceil(Math.max(tl.x, br.x)));
  const maxY = Math.min(paint.canvasHeight - 1, Math.ceil(Math.max(tl.y, br.y)));
  return {
    x,
    y,
    width: Math.max(0, maxX - x + 1),
    height: Math.max(0, maxY - y + 1),
  };
}

export function findNextPaintInkClusterInWorldRect(
  paint: PaintStudioState,
  worldRect: Rect
): { wx: number; wy: number; cx: number; cy: number } | null {
  const cr = paint.layout.canvasRect;
  if (cr.width <= 4 || cr.height <= 4) return null;
  const cRect = worldRectToCanvasRect(paint, worldRect);
  if (cRect.width <= 0 || cRect.height <= 0) return null;

  const w = paint.canvasWidth;
  const h = paint.canvasHeight;
  const minX = clampNum(cRect.x, 0, w - 1);
  const maxX = clampNum(cRect.x + cRect.width - 1, minX, w - 1);
  const minY = clampNum(cRect.y, 0, h - 1);
  const maxY = clampNum(cRect.y + cRect.height - 1, minY, h - 1);
  const pxBuf = paint.pixels;

  for (let py = minY; py <= maxY; py += 2) {
    for (let px = minX; px <= maxX; px += 2) {
      const idx = (py * w + px) * 4;
      if (pxBuf[idx] < 245 || pxBuf[idx + 1] < 245 || pxBuf[idx + 2] < 245) {
        const wx = cr.x + ((px + 0.5) / w) * cr.width;
        const wy = cr.y + ((py + 0.5) / h) * cr.height;
        return { wx, wy, cx: px + 0.5, cy: py + 0.5 };
      }
    }
  }
  // Final fine pass on odd rows/cols so isolated 1px dots cannot hide
  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      const idx = (py * w + px) * 4;
      if (pxBuf[idx] < 245 || pxBuf[idx + 1] < 245 || pxBuf[idx + 2] < 245) {
        const wx = cr.x + ((px + 0.5) / w) * cr.width;
        const wy = cr.y + ((py + 0.5) / h) * cr.height;
        return { wx, wy, cx: px + 0.5, cy: py + 0.5 };
      }
    }
  }
  return null;
}

export function hasPaintInkInWorldRect(paint: PaintStudioState, worldRect: Rect): boolean {
  return findNextPaintInkClusterInWorldRect(paint, worldRect) !== null;
}

