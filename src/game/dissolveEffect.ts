import {
  DesktopWorld,
  SecretBrushState,
  SquareDissolveParticle,
  SquareDissolvePieceSpec,
  SquareDissolveSpriteSpec,
  WarningBannerState,
} from './types';

function hash01(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

// Consistent wind-pushed drift direction (upward & rightward ~-33 degrees)
export const DISSOLVE_WIND_DIR_X = 0.84;
export const DISSOLVE_WIND_DIR_Y = -0.54;

export interface SquareSample {
  x: number;
  y: number;
  color: string;
  size?: number;
  angle?: number;
  spriteId?: number;
  sx?: number;
  sy?: number;
  sw?: number;
  sh?: number;
  drawSize?: number;
  delay?: number;
  keepVisibleWhileDelayed?: boolean;
}

function allocDissolveSpriteId(world: DesktopWorld): number {
  if (!world.dissolveSprites) {
    world.dissolveSprites = [];
  }
  let maxId = 0;
  for (const s of world.dissolveSprites) {
    if (s.id > maxId) maxId = s.id;
  }
  return maxId + 1;
}

function pointInPolygonWithMargin(
  px: number,
  py: number,
  poly: Array<{ x: number; y: number }>,
  margin = 2.0
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  if (inside) return true;
  if (margin <= 0) return false;

  const m2 = margin * margin;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j].x;
    const ay = poly[j].y;
    const bx = poly[i].x;
    const by = poly[i].y;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const cx = ax + dx * t;
    const cy = ay + dy * t;
    if ((px - cx) * (px - cx) + (py - cy) * (py - cy) <= m2) {
      return true;
    }
  }
  return false;
}

function pointInTriangleWithMargin(
  px: number,
  py: number,
  triH: number,
  margin = 1.6
): boolean {
  const halfW = triH * 0.58;
  return pointInPolygonWithMargin(
    px,
    py,
    [
      { x: 0, y: -triH * 0.52 },
      { x: halfW, y: triH * 0.48 },
      { x: -halfW, y: triH * 0.48 },
    ],
    margin
  );
}

export function spawnSquareDissolve(
  world: DesktopWorld,
  samples: SquareSample[],
  originX: number,
  originY: number,
  options?: {
    windSpeedMin?: number;
    windSpeedMax?: number;
    maxDelay?: number;
    minLife?: number;
    maxLife?: number;
  }
): void {
  if (!world.dissolveSquares) {
    world.dissolveSquares = [];
  }
  if (samples.length === 0) return;

  const windSpeedMin = options?.windSpeedMin ?? 135;
  const windSpeedMax = options?.windSpeedMax ?? 215;
  const maxDelay = options?.maxDelay ?? 0.16;
  const minLife = options?.minLife ?? 0.46;
  const maxLife = options?.maxLife ?? 0.74;

  // Compute windward-to-leeward projection so tiles peel cleanly in wind order
  let minProj = Infinity;
  let maxProj = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    const proj = samples[i].x * DISSOLVE_WIND_DIR_X + samples[i].y * DISSOLVE_WIND_DIR_Y;
    if (proj < minProj) minProj = proj;
    if (proj > maxProj) maxProj = proj;
  }
  const projSpan = Math.max(8, maxProj - minProj);
  const baseSeed = world.dissolveSquares.length * 17 + Math.round(originX + originY);

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const r1 = hash01(baseSeed + i * 3 + 1);
    const r2 = hash01(baseSeed + i * 3 + 2);
    const r3 = hash01(baseSeed + i * 3 + 3);

    const proj = s.x * DISSOLVE_WIND_DIR_X + s.y * DISSOLVE_WIND_DIR_Y;
    // Leeward side peels away first in the direction of the wind gust
    const windOrder = 1 - (proj - minProj) / projSpan;
    const delay =
      s.delay !== undefined
        ? Math.max(0, s.delay)
        : Math.max(0, Math.min(maxDelay, (windOrder * 0.82 + r1 * 0.18) * maxDelay));

    // Consistent wind angle with tiny cohesive turbulence (+/- ~4.5 deg)
    const perpX = -DISSOLVE_WIND_DIR_Y;
    const perpY = DISSOLVE_WIND_DIR_X;
    const angleJitter = (r2 - 0.5) * 0.14;
    const dirX = DISSOLVE_WIND_DIR_X + perpX * angleJitter;
    const dirY = DISSOLVE_WIND_DIR_Y + perpY * angleJitter;
    const dirMag = Math.hypot(dirX, dirY) || 1;
    const speed = windSpeedMin + r3 * (windSpeedMax - windSpeedMin);

    const tileSize = s.drawSize ?? s.size ?? 5;

    const p: SquareDissolveParticle = {
      x: s.x,
      y: s.y,
      vx: (dirX / dirMag) * speed,
      vy: (dirY / dirMag) * speed,
      size: tileSize,
      angle: s.angle ?? 0,
      rotVel: (r1 - 0.5) * 3.8,
      alpha: 1,
      life: 0,
      maxLife: minLife + r3 * (maxLife - minLife),
      color: s.color,
      delay,
      spriteId: s.spriteId,
      sx: s.sx,
      sy: s.sy,
      sw: s.sw,
      sh: s.sh,
      drawSize: s.drawSize,
      keepVisibleWhileDelayed: s.keepVisibleWhileDelayed,
    };
    world.dissolveSquares.push(p);
  }

  // Generous cap so every self-sliced object renders 100% of its squares cleanly
  if (world.dissolveSquares.length > 2200) {
    world.dissolveSquares.splice(0, world.dissolveSquares.length - 2200);
  }
}

export function spawnWarningBannerSquareDissolve(
  world: DesktopWorld,
  cx: number,
  cy: number,
  width: number,
  height: number,
  angle = 0,
  triangleDetached = false
): void {
  const pad = 4;
  const canvasW = Math.ceil(width + pad * 2);
  const canvasH = Math.ceil(height + pad * 2);
  const spriteId = allocDissolveSpriteId(world);
  const spec: SquareDissolveSpriteSpec = {
    id: spriteId,
    kind: 'warningBanner',
    canvasWidth: canvasW,
    canvasHeight: canvasH,
    width,
    height,
    triangleDetached,
  };
  world.dissolveSprites!.push(spec);

  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const hw = width * 0.5;
  const hh = height * 0.5;
  const tileSize = width >= 200 ? 6 : 5;
  const samples: SquareSample[] = [];

  for (let ly = -hh; ly < hh; ly += tileSize) {
    const sy = pad + (ly + hh);
    const sh = Math.min(tileSize, pad + height - sy);
    if (sh < 1.5) continue;
    for (let lx = -hw; lx < hw; lx += tileSize) {
      const sx = pad + (lx + hw);
      const sw = Math.min(tileSize, pad + width - sx);
      if (sw < 1.5) continue;

      const tileCx = lx + sw * 0.5;
      const tileCy = ly + sh * 0.5;
      const wx = cx + tileCx * cosA - tileCy * sinA;
      const wy = cy + tileCx * sinA + tileCy * cosA;

      let color = '#DC2626';
      if (!triangleDetached && tileCx < -hw + width * 0.24 && Math.abs(tileCy) < hh * 0.72) {
        color = '#FFFFFF';
      } else if (tileCx > hw - 52 && tileCy > hh - 18) {
        color = '#6B1111';
      }

      const rtlT = Math.max(0, Math.min(1, (hw - tileCx) / Math.max(12, width)));
      const verticalBias = ((ly + hh) / Math.max(12, height)) * 0.04;

      samples.push({
        x: wx,
        y: wy,
        color,
        size: tileSize,
        angle,
        spriteId,
        sx,
        sy,
        sw,
        sh,
        drawSize: Math.max(sw, sh),
        delay: rtlT * 0.22 + verticalBias,
        keepVisibleWhileDelayed: true,
      });
    }
  }

  spawnSquareDissolve(world, samples, cx, cy, {
    windSpeedMin: 145,
    windSpeedMax: 220,
    maxDelay: 0.26,
    minLife: 0.42,
    maxLife: 0.66,
  });
}

export function spawnWarningPiecesSquareDissolve(
  world: DesktopWorld,
  banner: WarningBannerState
): void {
  if (!banner.pieces || banner.pieces.length === 0) return;

  const spriteId = allocDissolveSpriteId(world);
  const pieceSpecs: SquareDissolvePieceSpec[] = [];
  let cursorX = 0;
  let maxSlotH = 16;

  for (const piece of banner.pieces) {
    let minX = -(piece.halfW ?? piece.size * 0.5);
    let maxX = piece.halfW ?? piece.size * 0.5;
    let minY = -(piece.halfH ?? piece.size * 0.5);
    let maxY = piece.halfH ?? piece.size * 0.5;

    if (piece.poly && piece.poly.length >= 3) {
      minX = Infinity;
      maxX = -Infinity;
      minY = Infinity;
      maxY = -Infinity;
      for (const pt of piece.poly) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
    } else if (piece.kind === 'triangle') {
      const h = Math.max(18, piece.size);
      minX = -h * 0.62;
      maxX = h * 0.62;
      minY = -h * 0.56;
      maxY = h * 0.54;
    }

    const pad = 4;
    const slotW = Math.max(12, Math.ceil(maxX - minX + pad * 2));
    const slotH = Math.max(12, Math.ceil(maxY - minY + pad * 2));
    // Store origin offset inside slot via minX/minY alignment: center of slot is -(minX+maxX)/2?
    // Even cleaner: store slot centered around piece local (0,0) using symmetric extent!
    const extX = Math.ceil(Math.max(Math.abs(minX), Math.abs(maxX)) + pad);
    const extY = Math.ceil(Math.max(Math.abs(minY), Math.abs(maxY)) + pad);
    const symW = Math.max(slotW, extX * 2);
    const symH = Math.max(slotH, extY * 2);

    pieceSpecs.push({
      slotX: cursorX,
      slotY: 0,
      slotW: symW,
      slotH: symH,
      kind: piece.kind,
      size: piece.size,
      poly: piece.poly ? piece.poly.map((pt) => ({ x: pt.x, y: pt.y })) : undefined,
      localBoxOffsetX: piece.localBoxOffsetX,
      localBoxOffsetY: piece.localBoxOffsetY,
      bannerWidth: piece.bannerWidth,
      bannerHeight: piece.bannerHeight,
      triangleDetached: piece.triangleDetached,
      hasDismissLabel: piece.hasDismissLabel,
    });
    cursorX += symW + 4;
    if (symH > maxSlotH) maxSlotH = symH;
  }

  const spec: SquareDissolveSpriteSpec = {
    id: spriteId,
    kind: 'warningPieces',
    canvasWidth: Math.max(16, cursorX),
    canvasHeight: maxSlotH,
    width: banner.width,
    height: banner.height,
    pieces: pieceSpecs,
  };
  world.dissolveSprites!.push(spec);

  // Sequence fragments of this warning instance from RIGHT -> MIDDLE -> LEFT by current world X
  const pieceCount = banner.pieces.length;
  const orderIndices = banner.pieces
    .map((p, idx) => ({ idx, x: p.x }))
    .sort((a, b) => b.x - a.x);
  const pieceStageTurnDelay = new Array<number>(pieceCount).fill(0);
  if (pieceCount >= 3) {
    const rightCutoff = Math.max(1, Math.round(pieceCount * 0.25));
    const leftStart = Math.max(rightCutoff + 1, pieceCount - Math.max(1, Math.round(pieceCount * 0.25)));
    for (let rank = 0; rank < orderIndices.length; rank++) {
      const idx = orderIndices[rank].idx;
      if (rank < rightCutoff) {
        pieceStageTurnDelay[idx] = 0; // Right-side fragments first
      } else if (rank < leftStart) {
        pieceStageTurnDelay[idx] = 0.24; // Middle fragments second
      } else {
        pieceStageTurnDelay[idx] = 0.48; // Left-side fragments last
      }
    }
  } else if (pieceCount === 2) {
    pieceStageTurnDelay[orderIndices[0].idx] = 0;
    pieceStageTurnDelay[orderIndices[1].idx] = 0.28;
  }

  const samples: SquareSample[] = [];
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  const tileSize = 5.5;
  const perFragmentPeelDuration = 0.19;

  for (let pIdx = 0; pIdx < banner.pieces.length; pIdx++) {
    const piece = banner.pieces[pIdx];
    const pSpec = pieceSpecs[pIdx];
    const cosA = Math.cos(piece.angle || 0);
    const sinA = Math.sin(piece.angle || 0);
    const hw = pSpec.slotW * 0.5;
    const hh = pSpec.slotH * 0.5;
    const turnBaseDelay = pieceStageTurnDelay[pIdx] ?? 0;
    const pieceSamples: SquareSample[] = [];
    let minPieceWx = Infinity;
    let maxPieceWx = -Infinity;

    for (let ly = -hh + 2; ly < hh - 2; ly += tileSize) {
      for (let lx = -hw + 2; lx < hw - 2; lx += tileSize) {
        const cxLocal = lx + tileSize * 0.5;
        const cyLocal = ly + tileSize * 0.5;

        let inside = false;
        if (piece.poly && piece.poly.length >= 3) {
          inside = pointInPolygonWithMargin(cxLocal, cyLocal, piece.poly, 2.2);
        } else if (piece.kind === 'triangle') {
          inside = pointInTriangleWithMargin(cxLocal, cyLocal, Math.max(18, piece.size), 2.0);
        } else {
          const phw = piece.halfW ?? piece.size * 0.45;
          const phh = piece.halfH ?? piece.size * 0.45;
          inside = Math.abs(cxLocal) <= phw && Math.abs(cyLocal) <= phh;
        }
        if (!inside) continue;

        const sx = pSpec.slotX + (lx + hw);
        const sy = pSpec.slotY + (ly + hh);
        const sw = Math.min(tileSize, pSpec.slotX + pSpec.slotW - sx);
        const sh = Math.min(tileSize, pSpec.slotY + pSpec.slotH - sy);
        if (sw < 1.5 || sh < 1.5) continue;

        const wx = piece.x + cxLocal * cosA - cyLocal * sinA;
        const wy = piece.y + cxLocal * sinA + cyLocal * cosA;
        if (wx < minPieceWx) minPieceWx = wx;
        if (wx > maxPieceWx) maxPieceWx = wx;

        let color = '#DC2626';
        if (piece.kind === 'triangle') {
          color = '#FFFFFF';
        } else if (piece.hasDismissLabel && cxLocal > 0 && cyLocal > 0) {
          color = '#6B1111';
        }

        pieceSamples.push({
          x: wx,
          y: wy,
          color,
          size: tileSize,
          angle: piece.angle || 0,
          spriteId,
          sx,
          sy,
          sw,
          sh,
          drawSize: Math.max(sw, sh),
          keepVisibleWhileDelayed: true,
        });
        sumX += wx;
        sumY += wy;
        count++;
      }
    }

    const pieceSpanX = Math.max(6, maxPieceWx - minPieceWx);
    for (let k = 0; k < pieceSamples.length; k++) {
      const ps = pieceSamples[k];
      // Peel progressively from RIGHT to LEFT across this specific fragment when its turn arrives
      const rtlRatio = Math.max(0, Math.min(1, (maxPieceWx - ps.x) / pieceSpanX));
      ps.delay = turnBaseDelay + rtlRatio * perFragmentPeelDuration;
      samples.push(ps);
    }
  }

  if (samples.length === 0) return;
  spawnSquareDissolve(world, samples, sumX / count, sumY / count, {
    windSpeedMin: 140,
    windSpeedMax: 215,
    maxDelay: 0.72,
    minLife: 0.36,
    maxLife: 0.54,
  });
}

export function spawnBrushSquareDissolve(
  world: DesktopWorld,
  brush: Pick<SecretBrushState, 'x' | 'y' | 'angle' | 'scale'>
): void {
  const sc = Math.max(1.05, brush.scale || 1.12);
  const localMinX = -11.5 * sc;
  const localMaxX = 12.5 * sc;
  const localMinY = -4.2 * sc;
  const localMaxY = 4.2 * sc;
  const canvasW = Math.ceil(localMaxX - localMinX + 4);
  const canvasH = Math.ceil(localMaxY - localMinY + 4);

  const spriteId = allocDissolveSpriteId(world);
  const spec: SquareDissolveSpriteSpec = {
    id: spriteId,
    kind: 'brush',
    canvasWidth: canvasW,
    canvasHeight: canvasH,
    width: canvasW,
    height: canvasH,
    scale: sc,
  };
  world.dissolveSprites!.push(spec);

  const cosA = Math.cos(brush.angle || 0);
  const sinA = Math.sin(brush.angle || 0);
  const tileSize = 2.8;
  const samples: SquareSample[] = [];

  // Slice strictly over the brush silhouette in local brush coords
  for (let ly = localMinY; ly < localMaxY; ly += tileSize) {
    for (let lx = localMinX; lx < localMaxX; lx += tileSize) {
      const cxLocal = lx + tileSize * 0.5;
      const cyLocal = ly + tileSize * 0.5;
      const ux = cxLocal / sc;
      const uy = cyLocal / sc;

      // Exact brush vector bounds: handle [-10, 0.5] x [-2, 2], ferrule [0.5, 4.3] x [-2.3, 2.3], bristle [4.3, 11.2] tapered
      let hitsBrush = false;
      let color = '#B45309';
      if (ux >= -10.6 && ux <= 0.6 && Math.abs(uy) <= 2.6) {
        hitsBrush = true;
        color = '#B45309';
      } else if (ux > 0.6 && ux <= 4.5 && Math.abs(uy) <= 2.8) {
        hitsBrush = true;
        color = '#CBD5E1';
      } else if (ux > 4.5 && ux <= 11.6) {
        const t = (ux - 4.5) / 7.1;
        const maxHalf = 2.8 * (1 - t * 0.85);
        if (Math.abs(uy) <= maxHalf) {
          hitsBrush = true;
          color = t > 0.55 ? '#F59E0B' : '#DC2626';
        }
      }
      if (!hitsBrush) continue;

      const sx = canvasW * 0.5 + lx;
      const sy = canvasH * 0.5 + ly;
      const sw = Math.min(tileSize, canvasW - sx);
      const sh = Math.min(tileSize, canvasH - sy);
      if (sx < 0 || sy < 0 || sw < 1 || sh < 1) continue;

      const wx = brush.x + cxLocal * cosA - cyLocal * sinA;
      const wy = brush.y + cxLocal * sinA + cyLocal * cosA;

      samples.push({
        x: wx,
        y: wy,
        color,
        size: tileSize,
        angle: brush.angle || 0,
        spriteId,
        sx,
        sy,
        sw,
        sh,
        drawSize: Math.max(sw, sh),
      });
    }
  }

  spawnSquareDissolve(world, samples, brush.x, brush.y, {
    windSpeedMin: 120,
    windSpeedMax: 185,
    maxDelay: 0.12,
    minLife: 0.42,
    maxLife: 0.64,
  });
}

export function stepSquareDissolveParticles(world: DesktopWorld, dt: number): void {
  const list = world.dissolveSquares;
  if (!list || list.length === 0) {
    if (world.dissolveSprites && world.dissolveSprites.length > 0) {
      world.dissolveSprites.length = 0;
    }
    return;
  }
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  const floorY = world.height - world.taskbarHeight - 2;

  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if (p.delay > 0) {
      p.delay = Math.max(0, p.delay - clampedDt);
      continue;
    }
    p.life += clampedDt;
    if (p.life >= p.maxLife) {
      list.splice(i, 1);
      continue;
    }
    // Consistent wind acceleration pushing slices along the wind vector
    p.vx += DISSOLVE_WIND_DIR_X * 150 * clampedDt;
    p.vy += DISSOLVE_WIND_DIR_Y * 150 * clampedDt;
    p.x = Math.max(4, Math.min(world.width - 4, p.x + p.vx * clampedDt));
    p.y = Math.max(4, Math.min(floorY, p.y + p.vy * clampedDt));
    p.angle += p.rotVel * clampedDt;
    const t = p.life / Math.max(0.01, p.maxLife);
    p.alpha = Math.max(0, 1 - Math.pow(t, 1.35));
  }

  // Prune sprite specs no longer referenced by any active dissolve square
  if (world.dissolveSprites && world.dissolveSprites.length > 0) {
    const activeIds = new Set<number>();
    for (let i = 0; i < list.length; i++) {
      const sid = list[i].spriteId;
      if (sid != null) activeIds.add(sid);
    }
    for (let i = world.dissolveSprites.length - 1; i >= 0; i--) {
      if (!activeIds.has(world.dissolveSprites[i].id)) {
        world.dissolveSprites.splice(i, 1);
      }
    }
  }
}
