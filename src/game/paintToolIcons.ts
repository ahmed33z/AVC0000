import { PaintToolId } from './types';

export interface PaintToolIconOptions {
  highlighted?: boolean;
  isSpraying?: boolean;
  activeInUi?: boolean;
  accentColor?: string;
  waterRatio?: number;
}

function roundedBoxPath(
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

/**
 * Shared vector icon renderer used identically for:
 * 1) Paint Studio vertical tool-rail buttons
 * 2) Carried tools held in Stickman hands
 * 3) Thrown / grounded Paint Studio tools in the world
 */
export function drawSharedPaintToolIcon(
  ctx: CanvasRenderingContext2D,
  toolId: PaintToolId,
  cx: number,
  cy: number,
  scale = 1,
  angle = 0,
  opts: PaintToolIconOptions = {}
): void {
  const {
    highlighted = false,
    isSpraying = false,
    activeInUi = false,
    accentColor,
    waterRatio = 1,
  } = opts;

  ctx.save();
  ctx.translate(cx, cy);
  if (Math.abs(angle) > 0.0001) {
    ctx.rotate(angle);
  }
  ctx.scale(scale, scale);

  if (highlighted) {
    ctx.strokeStyle =
      toolId === 'eyedropper' ? 'rgba(56, 189, 248, 0.72)' : 'rgba(236, 72, 153, 0.72)';
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (toolId === 'brush') {
    // Wooden artist handle -> metal ferrule -> tapered paint tip (exact match to world/hand brush)
    ctx.fillStyle = '#B45309';
    ctx.fillRect(-10, -2.1, 10.5, 4.2);
    ctx.fillStyle = '#D97706';
    ctx.fillRect(-9.5, -1.7, 9.5, 1.4);
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-10, -2.1, 10.5, 4.2);

    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(0.5, -2.4, 3.8, 4.8);
    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(2.1, -2.4, 1.1, 4.8);

    const tipColor = accentColor && accentColor.toUpperCase() !== '#FFFFFF' ? accentColor : '#DC2626';
    ctx.fillStyle = tipColor;
    ctx.beginPath();
    ctx.moveTo(4.3, -2.7);
    ctx.quadraticCurveTo(8.3, -2.5, 11.4, 0);
    ctx.quadraticCurveTo(8.3, 2.5, 4.3, 2.7);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.moveTo(8.1, -1.1);
    ctx.lineTo(11.4, 0);
    ctx.lineTo(8.1, 1.1);
    ctx.closePath();
    ctx.fill();
  } else if (toolId === 'eraser') {
    // Bevelled two-tone pink & white rubber block
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    roundedBoxPath(ctx, -9, -4.3, 18.5, 10.4, 2.2);
    ctx.fill();

    roundedBoxPath(ctx, -9.5, -5.2, 19, 10.4, 2.2);
    ctx.fillStyle = '#F472B6';
    ctx.fill();

    roundedBoxPath(ctx, 0, -5.2, 9.5, 10.4, 2.2);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();

    roundedBoxPath(ctx, -9.5, -5.2, 19, 10.4, 2.2);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.35;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -5.2);
    ctx.lineTo(0, 5.2);
    ctx.stroke();
  } else if (toolId === 'eyedropper') {
    const wRatio = Math.max(0, Math.min(1, waterRatio));
    const isEmpty = wRatio <= 0.01;
    // Glass pipette with cyan squeeze bulb & finite water chamber
    ctx.fillStyle = isEmpty ? '#64748B' : isSpraying ? '#0284C7' : '#0EA5E9';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.35;
    roundedBoxPath(ctx, -11.5, -4.0, 8.2, 8.0, 3.4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.fillRect(-4.3, -4.4, 3.0, 8.8);

    ctx.fillStyle = isEmpty ? '#F8FAFC' : '#E0F2FE';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-1.3, -3.0);
    ctx.lineTo(8.8, -2.3);
    ctx.lineTo(13.6, -0.7);
    ctx.lineTo(13.6, 0.7);
    ctx.lineTo(8.8, 2.3);
    ctx.lineTo(-1.3, 3.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (!isEmpty) {
      const fillW = Math.max(0.8, 7.6 * wRatio);
      ctx.fillStyle = wRatio < 0.28 ? '#0284C7' : '#38BDF8';
      ctx.fillRect(0.4 + (7.6 - fillW), -1.6, fillW, 3.2);
    }

    if (isSpraying && !isEmpty) {
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(15.6, 0, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (toolId === 'fill') {
    // Tilted paint bucket with handle + spilling paint drop
    ctx.save();
    ctx.translate(-1, 0.5);
    ctx.rotate(-0.32);
    ctx.fillStyle = '#E2E8F0';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.35;
    roundedBoxPath(ctx, -6.5, -6.2, 12.2, 12.6, 2);
    ctx.fill();
    ctx.stroke();

    const fillCol =
      accentColor && accentColor.toUpperCase() !== '#FFFFFF'
        ? accentColor
        : activeInUi
          ? '#EA580C'
          : '#0284C7';
    ctx.fillStyle = fillCol;
    ctx.fillRect(-5.2, -5.2, 9.6, 3.6);
    ctx.restore();

    const dropCol =
      accentColor && accentColor.toUpperCase() !== '#FFFFFF'
        ? accentColor
        : activeInUi
          ? '#EA580C'
          : '#0284C7';
    ctx.fillStyle = dropCol;
    ctx.beginPath();
    ctx.moveTo(7.4, -1.2);
    ctx.quadraticCurveTo(10.2, 3.8, 7.4, 7.0);
    ctx.quadraticCurveTo(4.6, 3.8, 7.4, -1.2);
    ctx.closePath();
    ctx.fill();
  } else if (toolId === 'line') {
    // Clean geometric line tool with orange anchor endpoints
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-9.5, 0);
    ctx.lineTo(9.5, 0);
    ctx.stroke();
    ctx.fillStyle = '#F97316';
    ctx.beginPath();
    ctx.arc(-9.5, 0, 2.4, 0, Math.PI * 2);
    ctx.arc(9.5, 0, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (toolId === 'rect') {
    ctx.fillStyle = '#DBEAFE';
    ctx.strokeStyle = activeInUi ? '#EA580C' : '#0284C7';
    ctx.lineWidth = 1.8;
    ctx.fillRect(-8.2, -6.2, 16.4, 12.4);
    ctx.strokeRect(-8.2, -6.2, 16.4, 12.4);
  } else {
    ctx.fillStyle = '#DBEAFE';
    ctx.strokeStyle = activeInUi ? '#EA580C' : '#0284C7';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9.2, 6.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}
