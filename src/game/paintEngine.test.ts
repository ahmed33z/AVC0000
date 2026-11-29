import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closeAppFromStickman,
  createDesktopWorld,
  handlePaintWorldPointerDown,
  handlePaintWorldPointerMove,
  handlePaintWorldPointerUp,
  minimizeAppFromStickman,
  moveWindowByCursor,
  openAppFromStickman,
  stepDesktopWorld,
  toggleMaximizeAppFromStickman,
} from './desktopState';
import {
  beginPaintStroke,
  commitPaintShape,
  continuePaintStroke,
  createDefaultPaintStudioState,
  endPaintStroke,
  handlePaintPointerDown,
  handlePaintPointerMove,
  handlePaintPointerUp,
  hexToRgb,
  isPaintCanvasBlank,
  paintClearCanvas,
  paintFloodFill,
  paintRedo,
  paintUndo,
  rgbToHex,
  samplePaintPixel,
  setActivePaintSize,
  CORE_PAINT_PALETTE,
} from './paintEngine';
import { PaintStudioState } from './types';

function readPixelRgb(paint: PaintStudioState, x: number, y: number): { r: number; g: number; b: number; a: number } {
  const ix = Math.max(0, Math.min(paint.canvasWidth - 1, Math.floor(x)));
  const iy = Math.max(0, Math.min(paint.canvasHeight - 1, Math.floor(y)));
  const o = (iy * paint.canvasWidth + ix) * 4;
  return {
    r: paint.pixels[o],
    g: paint.pixels[o + 1],
    b: paint.pixels[o + 2],
    a: paint.pixels[o + 3],
  };
}

test('Paint Engine: fast pointer stroke has zero gaps and supports multi-step Undo / Redo', () => {
  const paint = createDefaultPaintStudioState();
  paint.tool = 'brush';
  paint.color = '#FF6B2B';
  paint.brushSize = 4;
  paint.opacity = 1;
  paint.hardness = 1;

  // Step 1: fast jump across 140px in a single pointerMove
  beginPaintStroke(paint, 50, 100);
  continuePaintStroke(paint, 190, 100);
  assert.equal(endPaintStroke(paint), true);
  assert.equal(paint.undoStack.length, 1);

  const target = hexToRgb('#FF6B2B');
  for (let x = 52; x <= 188; x += 4) {
    const px = readPixelRgb(paint, x, 100);
    assert.equal(px.r, target.r, `gap detected at x=${x}`);
    assert.equal(px.g, target.g, `gap detected at x=${x}`);
    assert.equal(px.b, target.b, `gap detected at x=${x}`);
  }

  // Step 2: second stroke in blue
  paint.color = '#38BDF8';
  beginPaintStroke(paint, 120, 40);
  continuePaintStroke(paint, 120, 160);
  endPaintStroke(paint);
  assert.equal(paint.undoStack.length, 2);

  // Undo second stroke -> vertical blue segment disappears, horizontal orange remains
  assert.equal(paintUndo(paint), true);
  assert.equal(rgbToHex(readPixelRgb(paint, 120, 50).r, readPixelRgb(paint, 120, 50).g, readPixelRgb(paint, 120, 50).b), '#FFFFFF');
  assert.equal(rgbToHex(readPixelRgb(paint, 80, 100).r, readPixelRgb(paint, 80, 100).g, readPixelRgb(paint, 80, 100).b), '#FF6B2B');

  // Undo first stroke -> canvas returns to blank white
  assert.equal(paintUndo(paint), true);
  assert.equal(isPaintCanvasBlank(paint), true);
  assert.equal(paintUndo(paint), false);

  // Redo both strokes
  assert.equal(paintRedo(paint), true);
  assert.equal(rgbToHex(readPixelRgb(paint, 80, 100).r, readPixelRgb(paint, 80, 100).g, readPixelRgb(paint, 80, 100).b), '#FF6B2B');
  assert.equal(paintRedo(paint), true);
  assert.equal(rgbToHex(readPixelRgb(paint, 120, 50).r, readPixelRgb(paint, 120, 50).g, readPixelRgb(paint, 120, 50).b), '#38BDF8');
  assert.equal(paintRedo(paint), false);
});

test('Paint Engine: semi-transparent stroke accumulates uniformly without dab overlap blobs', () => {
  const paint = createDefaultPaintStudioState();
  paint.tool = 'brush';
  paint.color = '#000000';
  paint.brushSize = 12;
  paint.opacity = 0.5;
  paint.hardness = 1;

  beginPaintStroke(paint, 100, 100);
  continuePaintStroke(paint, 160, 100);
  endPaintStroke(paint);

  const pStart = readPixelRgb(paint, 105, 100);
  const pMid = readPixelRgb(paint, 130, 100);
  const pEnd = readPixelRgb(paint, 155, 100);
  // 50% black over white = ~128 gray uniformly across the entire stroke
  assert.ok(Math.abs(pStart.r - 128) <= 2, `expected ~128, got ${pStart.r}`);
  assert.ok(Math.abs(pMid.r - 128) <= 2, `expected ~128, got ${pMid.r}`);
  assert.ok(Math.abs(pEnd.r - 128) <= 2, `expected ~128, got ${pEnd.r}`);
});

test('Paint Engine: flood fill stays strictly enclosed inside Rectangle and Ellipse outlines', () => {
  const paint = createDefaultPaintStudioState();
  paint.color = '#1E293B';
  paint.brushSize = 2;
  paint.opacity = 1;
  paint.hardness = 1;

  // Draw watertight rectangle outline
  commitPaintShape(paint, 'rect', 60, 40, 180, 140, false);
  // Draw watertight ellipse outline
  commitPaintShape(paint, 'ellipse', 260, 40, 380, 140, false);

  // Flood fill inside rectangle with green
  paint.color = '#10B981';
  assert.equal(paintFloodFill(paint, 120, 90), true);

  // Inside rectangle is green, outside rectangle & inside ellipse remain white
  const insideRect = readPixelRgb(paint, 120, 90);
  const outsideRect = readPixelRgb(paint, 30, 30);
  const insideEllipseBefore = readPixelRgb(paint, 320, 90);
  assert.equal(rgbToHex(insideRect.r, insideRect.g, insideRect.b), '#10B981');
  assert.equal(rgbToHex(outsideRect.r, outsideRect.g, outsideRect.b), '#FFFFFF');
  assert.equal(rgbToHex(insideEllipseBefore.r, insideEllipseBefore.g, insideEllipseBefore.b), '#FFFFFF');

  // Flood fill inside ellipse with sky blue
  paint.color = '#38BDF8';
  assert.equal(paintFloodFill(paint, 320, 90), true);
  const insideEllipseAfter = readPixelRgb(paint, 320, 90);
  const outsideEllipse = readPixelRgb(paint, 410, 90);
  assert.equal(rgbToHex(insideEllipseAfter.r, insideEllipseAfter.g, insideEllipseAfter.b), '#38BDF8');
  assert.equal(rgbToHex(outsideEllipse.r, outsideEllipse.g, outsideEllipse.b), '#FFFFFF');
});

test('Paint Engine: Eraser, Line, Eyedropper, Hardness/Size controls, and Clear Canvas work end-to-end', () => {
  const paint = createDefaultPaintStudioState();
  paint.color = '#EF4444';
  setActivePaintSize(paint, 10);
  assert.equal(paint.brushSize, 10);

  // Draw filled rectangle
  commitPaintShape(paint, 'rect', 100, 100, 220, 200, true);
  assert.equal(samplePaintPixel(paint, 160, 150), '#EF4444');

  // Switch to another color, then pick red back via Eyedropper
  paint.color = '#FFFFFF';
  const picked = samplePaintPixel(paint, 160, 150);
  assert.equal(picked, '#EF4444');
  assert.equal(paint.color, '#EF4444');

  // Draw a Line
  paint.color = '#10B981';
  paint.brushSize = 4;
  commitPaintShape(paint, 'line', 300, 50, 380, 130, false);
  assert.equal(samplePaintPixel(paint, 340, 90), '#10B981');

  // Erase across the middle of the red rectangle
  paint.tool = 'eraser';
  setActivePaintSize(paint, 18);
  assert.equal(paint.eraserSize, 18);
  beginPaintStroke(paint, 120, 150);
  continuePaintStroke(paint, 200, 150);
  endPaintStroke(paint);
  assert.equal(samplePaintPixel(paint, 160, 150), '#FFFFFF');

  // Clear Canvas & Undo Clear
  assert.equal(paintClearCanvas(paint), true);
  assert.equal(isPaintCanvasBlank(paint), true);
  assert.equal(paintUndo(paint), true);
  assert.equal(isPaintCanvasBlank(paint), false);
});

test('Paint Engine: Core 5 palette colors are preserved and bounds clamping prevents off-canvas leakage', () => {
  const paint = createDefaultPaintStudioState();
  for (const coreColor of CORE_PAINT_PALETTE) {
    assert.ok(paint.palette.includes(coreColor), `Missing core swatch ${coreColor}`);
  }

  const winRect = { x: 100, y: 100, width: 430, height: 215 };
  handlePaintPointerDown(paint, winRect, 0, 0); // dummy init layout
  const cr = paint.layout.canvasRect;
  assert.ok(cr.width > 100 && cr.height > 60);

  // Start stroke inside canvas, drag far outside window bounds
  const startX = cr.x + cr.width * 0.5;
  const startY = cr.y + cr.height * 0.5;
  assert.equal(handlePaintPointerDown(paint, winRect, startX, startY), true);
  assert.equal(paint.activeDrag, 'stroke');
  assert.equal(handlePaintPointerMove(paint, winRect, winRect.x + winRect.width + 400, winRect.y + 900), true);
  assert.equal(handlePaintPointerUp(paint), true);
  assert.equal(paint.activeDrag, 'none');
  // Bottom-right corner pixel inside canvas was reached by clamping, and nothing threw or leaked
  assert.notEqual(samplePaintPixel(paint, paint.canvasWidth - 1, paint.canvasHeight - 1), '#FFFFFF');
});

test('Paint Studio Desktop Integration: preserves drawing across move, maximize/restore, minimize/restore; resets on close X; blocks occluded clicks', () => {
  const world = createDesktopWorld(1440, 900);
  openAppFromStickman(world, 'paint');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);

  const paintApp = world.apps.find((a) => a.id === 'paint')!;
  assert.equal(paintApp.status, 'open');

  // Paint a stroke inside Paint Studio canvas via world pointer handlers
  const cr = world.paint.layout.canvasRect;
  const cx = cr.x + cr.width * 0.5;
  const cy = cr.y + cr.height * 0.5;
  world.paint.color = '#FF6B2B';
  assert.equal(handlePaintWorldPointerDown(world, cx, cy), true);
  assert.equal(handlePaintWorldPointerMove(world, cx + 40, cy).handled, true);
  assert.equal(handlePaintWorldPointerUp(world), true);
  assert.equal(isPaintCanvasBlank(world.paint), false);

  // Move window -> drawing preserved
  moveWindowByCursor(world, 'paint', paintApp.currentRect.x + 80, paintApp.currentRect.y - 40, 0.5, 2000);
  assert.equal(isPaintCanvasBlank(world.paint), false);

  // Maximize and restore -> drawing preserved
  assert.equal(toggleMaximizeAppFromStickman(world, 'paint'), 'maximized');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(isPaintCanvasBlank(world.paint), false);
  assert.equal(toggleMaximizeAppFromStickman(world, 'paint'), 'restored');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(isPaintCanvasBlank(world.paint), false);

  // Minimize and restore -> drawing preserved
  assert.equal(minimizeAppFromStickman(world, 'paint'), true);
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(paintApp.status, 'minimized');
  assert.equal(openAppFromStickman(world, 'paint'), true);
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(paintApp.status, 'open');
  assert.equal(isPaintCanvasBlank(world.paint), false);

  // Occluded by front Browser window -> pointer down at occluded Paint point does NOT leak to Paint
  openAppFromStickman(world, 'browser');
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  const browserApp = world.apps.find((a) => a.id === 'browser')!;
  moveWindowByCursor(
    world,
    'browser',
    paintApp.currentRect.x,
    paintApp.currentRect.y,
    1,
    4000
  );
  const occX = paintApp.currentRect.x + paintApp.currentRect.width * 0.5;
  const occY = paintApp.currentRect.y + paintApp.currentRect.height * 0.5;
  if (
    occX >= browserApp.currentRect.x &&
    occX <= browserApp.currentRect.x + browserApp.currentRect.width &&
    occY >= browserApp.currentRect.y &&
    occY <= browserApp.currentRect.y + browserApp.currentRect.height
  ) {
    assert.equal(handlePaintWorldPointerDown(world, occX, occY), false);
  }

  // Close via X -> resets cleanly when closed & reopened
  assert.equal(closeAppFromStickman(world, 'paint'), true);
  for (let i = 0; i < 30; i++) stepDesktopWorld(world, 1 / 60);
  assert.equal(paintApp.status, 'closed');
  assert.equal(isPaintCanvasBlank(world.paint), true);
  assert.equal(world.paint.undoStack.length, 0);
});
