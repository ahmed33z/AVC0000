import {
  BrowserProductBox,
  BrowserScrollbarState,
  BrowserTextLineEntry,
  BrowserWindowState,
  DesktopWorld,
  Rect,
  SecretBrushState,
  Stickman,
} from './types';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getBrowserLoadProgress(bState: BrowserWindowState): number {
  if (bState.refreshTimer <= 0) return 1;
  const dur = Math.max(0.15, bState.refreshDuration || 1.45);
  return clamp(1 - bState.refreshTimer / dur, 0, 1);
}

/**
 * Deterministic text width estimator for wrapping & invisible underline spans in both
 * browser Canvas rendering and pure Node physics tests.
 */
export function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  let units = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') {
      units += 0.28;
    } else if ("ilIjtf!.,:;'|`()".includes(ch)) {
      units += 0.28;
    } else if ('mwMW@'.includes(ch)) {
      units += 0.86;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.68;
    } else if ('rcksvxyz'.includes(ch)) {
      units += 0.48;
    } else {
      units += 0.55;
    }
  }
  return units * fontSize * (bold ? 1.04 : 0.98);
}

function wrapTextLines(text: string, maxW: number, fontSize: number, bold = false): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  const safeMaxW = Math.max(36, maxW * 0.96);
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (estimateTextWidth(candidate, fontSize, bold) <= safeMaxW || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function createDefaultSecretBrushState(): SecretBrushState {
  return {
    status: 'docked',
    carrierId: null,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    grounded: false,
    flightTime: 0,
    landPauseTimer: 0,
    dissolveTimer: 0,
    dissolveDuration: 0.65,
    dissolveParticleAcc: 0,
    insideWindowId: null,
    dockRect: { x: -100, y: -100, width: 0, height: 0 },
    scale: 1,
    justPickedThisPress: false,
    throwArmed: false,
    throwHoldTime: 0,
  };
}

export function createDefaultBrowserScrollbarState(): BrowserScrollbarState {
  return {
    scrollOffset: 0,
    maxScroll: 0,
    contentHeight: 0,
    viewportHeight: 0,
    trackRect: { x: -100, y: -100, width: 0, height: 0 },
    upButtonRect: { x: -100, y: -100, width: 0, height: 0 },
    downButtonRect: { x: -100, y: -100, width: 0, height: 0 },
    thumbRect: { x: -100, y: -100, width: 0, height: 0 },
    heldButton: null,
    holdElapsed: 0,
    repeatDelay: 0.30,
    stepPx: 36,
    continuousSpeed: 360,
    draggingThumb: false,
    dragStartY: 0,
    dragStartOffset: 0,
  };
}

export interface AmazingStoreLayoutResult {
  contentCardRect: Rect;
  newHeaderRect: Rect;
  brushDockRect: Rect;
  brushScale: number;
  warningBoxRect: Rect;
  contentTextLines: BrowserTextLineEntry[];
  productBoxes: BrowserProductBox[];
  contentHeight: number;
  maxScroll: number;
}

export function computeAmazingStoreContentLayout(
  viewX: number,
  viewY: number,
  viewW: number,
  viewH: number,
  adBannerRect: Rect,
  rawScrollOffset = 0
): AmazingStoreLayoutResult {
  const offRect: Rect = { x: -100, y: -100, width: 0, height: 0 };
  const availH = Math.max(46, viewH - 8);
  const sideBySide = viewW >= 250 && adBannerRect.width > 30;
  const leftX = viewX;
  const leftY = viewY + 6;
  const leftW = sideBySide ? Math.max(80, adBannerRect.x - leftX - 10) : viewW;
  const leftH = sideBySide ? Math.max(46, availH - 6) : Math.max(28, adBannerRect.y - viewY - 12);

  if (leftH < 36 || leftW < 60) {
    return {
      contentCardRect: { ...offRect },
      newHeaderRect: { ...offRect },
      brushDockRect: { ...offRect },
      brushScale: 1,
      warningBoxRect: { ...offRect },
      contentTextLines: [],
      productBoxes: [],
      contentHeight: 0,
      maxScroll: 0,
    };
  }

  const contentCardRect: Rect = { x: leftX, y: leftY, width: leftW, height: leftH };
  const isLargeLeft = leftW >= 460 && leftH >= 240;
  const uiScale = isLargeLeft
    ? Math.max(1, Math.min(1.8, Math.min(leftW / 460, leftH / 240)))
    : 1;
  const padIn = isLargeLeft ? 18 : 10;

  // Measure full scrollable vertical flow first so maxScroll clamps cleanly
  const newFontSize = isLargeLeft
    ? Math.round(Math.min(34, 22 + (uiScale - 1) * 12))
    : Math.max(18, Math.min(22, Math.round(leftH * 0.13)));
  const topHeaderPad = isLargeLeft ? 14 : 8;
  const headerH = newFontSize + 6;
  const gridGap = isLargeLeft ? 16 : 8;
  const innerW = Math.max(40, leftW - padIn * 2);
  const twoCols = innerW >= 240;
  const boxW = twoCols ? (innerW - gridGap) * 0.5 : innerW;
  const row1H = isLargeLeft
    ? Math.max(220, Math.round(leftH * 0.48))
    : Math.max(114, Math.round(leftH * 0.68));
  const row2H = isLargeLeft
    ? Math.max(175, Math.round(leftH * 0.38))
    : Math.max(82, Math.round(leftH * 0.50));
  const warnH = isLargeLeft
    ? Math.max(92, Math.min(130, Math.round(leftH * 0.16)))
    : leftH >= 110
      ? 58
      : 44;

  const afterHeaderY = topHeaderPad + headerH + (isLargeLeft ? 14 : 8);
  const row1TopRel = afterHeaderY;
  const row2TopRel = twoCols ? row1TopRel + row1H + gridGap : row1TopRel + (row1H + gridGap) * 2;
  const warnTopRel = twoCols
    ? row2TopRel + row2H + (isLargeLeft ? 18 : 10)
    : row2TopRel + (row2H + gridGap) * 2 + 8;
  const totalContentHeight = warnTopRel + warnH + (isLargeLeft ? 18 : 10);
  const maxScroll = Math.max(0, totalContentHeight - leftH);
  const scrollOffset = clamp(rawScrollOffset, 0, maxScroll);

  // 1. Large "NEW" header + Secret pickable Brush icon
  const newX = leftX + padIn;
  const newTop = leftY + topHeaderPad - scrollOffset;
  const newBaselineY = newTop + newFontSize;
  const newTextW = estimateTextWidth('NEW', newFontSize, true);
  const newHeaderRect: Rect = {
    x: newX,
    y: newTop,
    width: newTextW,
    height: newFontSize + 4,
  };

  const brushSize = isLargeLeft ? Math.round(28 * Math.min(1.36, uiScale)) : 24;
  const brushScale = brushSize / 24;
  const brushDockRect: Rect = {
    x: newX + newTextW + (isLargeLeft ? 14 : 10),
    y: newTop + Math.max(0, (newHeaderRect.height - brushSize) * 0.45),
    width: brushSize,
    height: brushSize,
  };

  const textLines: BrowserTextLineEntry[] = [
    {
      text: 'NEW',
      x: newX,
      baselineY: newBaselineY,
      lineY: newBaselineY + 2.5,
      width: newTextW,
      font: `900 ${newFontSize}px system-ui, sans-serif`,
      color: '#D97706',
      revealThreshold: 0.18,
      isNewHeader: true,
    },
  ];

  // 2. Product Boxes Grid: Brushes Box, Antivirus Box, and < soon > Boxes
  const productBoxes: BrowserProductBox[] = [];
  const box1Rect: Rect = {
    x: leftX + padIn,
    y: leftY + row1TopRel - scrollOffset,
    width: boxW,
    height: row1H,
  };
  const box2Rect: Rect = {
    x: twoCols ? leftX + padIn + boxW + gridGap : leftX + padIn,
    y: twoCols ? box1Rect.y : box1Rect.y + row1H + gridGap,
    width: boxW,
    height: row1H,
  };
  const box3Rect: Rect = {
    x: leftX + padIn,
    y: leftY + row2TopRel - scrollOffset,
    width: boxW,
    height: row2H,
  };
  const box4Rect: Rect = {
    x: twoCols ? leftX + padIn + boxW + gridGap : leftX + padIn,
    y: twoCols ? box3Rect.y : box3Rect.y + row2H + gridGap,
    width: boxW,
    height: row2H,
  };

  // Brushes Box interior text lines + Cup area + Download button
  const bPad = isLargeLeft ? 18 : 8;
  const hasCup = boxW >= 135;
  const cupW = hasCup ? (isLargeLeft ? Math.min(180, boxW * 0.28) : 36) : 0;
  const bHeadW = Math.max(48, boxW - bPad * 2 - (isLargeLeft && cupW > 0 ? cupW + 10 : 0));
  const bCopyX = box1Rect.x + bPad;
  const headSize = isLargeLeft ? Math.round(Math.min(22, 14 + (uiScale - 1) * 7)) : 10;
  const headLines = wrapTextLines("try our new brushes, It's special", bHeadW, headSize, true);
  const headStep = headSize + (isLargeLeft ? 6 : 3);
  let lineYCursor = box1Rect.y + bPad + headSize;

  const seriouslySize = isLargeLeft ? 10.5 : 7.5;
  const seriouslyColor = 'rgba(100, 116, 139, 0.42)';
  const seriouslyFont = `500 ${seriouslySize}px system-ui, sans-serif`;

  for (let li = 0; li < Math.min(2, headLines.length); li++) {
    const lineTxt = headLines[li];
    const lineW = estimateTextWidth(lineTxt, headSize, true);
    const isLastHeadLine = li === Math.min(2, headLines.length) - 1;
    const fitsInlineNote =
      isLastHeadLine &&
      lineW + 6 + estimateTextWidth('(*seriously*)', seriouslySize, false) <= boxW - bPad * 2;
    textLines.push({
      text: lineTxt,
      x: bCopyX,
      baselineY: lineYCursor,
      lineY: lineYCursor + 2.5,
      width: lineW,
      font: `700 ${headSize}px system-ui, sans-serif`,
      color: '#0F172A',
      revealThreshold: 0.30 + li * 0.06,
      isHeadline: true,
      subNote: fitsInlineNote
        ? {
            text: '(*seriously*)',
            font: seriouslyFont,
            color: seriouslyColor,
            offsetX: 6,
          }
        : undefined,
    });
    lineYCursor += headStep;
  }

  // Fallback subtle (*seriously*) right beside last headline if narrow box wrapped right up to edge
  const lastHeadline = textLines[textLines.length - 1];
  if (lastHeadline?.isHeadline && !lastHeadline.subNote) {
    lastHeadline.subNote = {
      text: '(*seriously*)',
      font: seriouslyFont,
      color: seriouslyColor,
      offsetX: 5,
    };
  }

  const descSize = isLargeLeft ? 13.5 : 8.2;
  const descText = isLargeLeft
    ? 'Smooth artist brush pack for crisp lines, clean ink flow, and rich desktop strokes.'
    : 'Smooth artist brush pack.';
  const bDescW = isLargeLeft ? bHeadW : Math.max(48, boxW - bPad * 2 - (hasCup ? 40 : 0));
  const descLines = wrapTextLines(descText, bDescW, descSize, false);
  const btnH = isLargeLeft ? 34 : 21;
  const btnW = isLargeLeft
    ? Math.min(148, boxW - bPad * 2)
    : hasCup
      ? Math.min(72, boxW - bPad * 2 - 42)
      : Math.min(84, boxW - bPad * 2);
  const box1BtnY = box1Rect.y + box1Rect.height - bPad - btnH;
  let descY = lineYCursor + (isLargeLeft ? 8 : 4);
  for (let di = 0; di < Math.min(3, descLines.length); di++) {
    if (descY + 4 < box1BtnY) {
      textLines.push({
        text: descLines[di],
        x: bCopyX,
        baselineY: descY,
        lineY: descY + 2.5,
        width: estimateTextWidth(descLines[di], descSize, false),
        font: `500 ${descSize}px system-ui, sans-serif`,
        color: '#475569',
        revealThreshold: 0.42 + di * 0.05,
      });
    }
    descY += descSize + (isLargeLeft ? 5 : 3);
  }

  productBoxes.push({
    id: 'brushes',
    kind: 'brushes',
    rect: box1Rect,
    buttonRect: {
      x: bCopyX,
      y: box1BtnY,
      width: btnW,
      height: btnH,
    },
    buttonLabel: 'Download',
    revealThreshold: 0.28,
    cupArea: hasCup
      ? isLargeLeft
        ? {
            cx: box1Rect.x + box1Rect.width - bPad - cupW * 0.48,
            cy: box1Rect.y + box1Rect.height * 0.48,
            scale: Math.min(2.65, cupW / 46),
          }
        : {
            cx: box1Rect.x + box1Rect.width - 25,
            cy: box1Rect.y + box1Rect.height - 26,
            scale: 0.62,
          }
      : undefined,
  });

  // Antivirus Box
  const avBtnW = isLargeLeft ? Math.min(144, boxW - bPad * 2) : Math.min(92, boxW - bPad * 2);
  productBoxes.push({
    id: 'antivirus',
    kind: 'antivirus',
    rect: box2Rect,
    buttonRect: {
      x: box2Rect.x + bPad,
      y: box2Rect.y + box2Rect.height - bPad - btnH,
      width: avBtnW,
      height: btnH,
    },
    buttonLabel: 'Download',
    revealThreshold: 0.40,
  });

  // Remaining < soon > Boxes
  productBoxes.push({
    id: 'soon-1',
    kind: 'soon',
    rect: box3Rect,
    revealThreshold: 0.52,
  });
  productBoxes.push({
    id: 'soon-2',
    kind: 'soon',
    rect: box4Rect,
    revealThreshold: 0.60,
  });

  // 3. Warning Box below the product grid (standable top & bottom)
  const warningBoxRect: Rect = {
    x: leftX + padIn,
    y: leftY + warnTopRel - scrollOffset,
    width: innerW,
    height: warnH,
  };

  return {
    contentCardRect,
    newHeaderRect,
    brushDockRect,
    brushScale,
    warningBoxRect,
    contentTextLines: textLines,
    productBoxes,
    contentHeight: totalContentHeight,
    maxScroll,
  };
}

export function clampBrushToViewport(
  brush: SecretBrushState,
  worldWidth: number,
  worldHeight: number,
  taskbarHeight: number
): void {
  if (worldWidth <= 0 || worldHeight <= 0) return;
  const floorY = worldHeight - taskbarHeight;
  const minX = Math.min(worldWidth * 0.5, 16);
  const maxX = Math.max(minX, worldWidth - 16);
  const minY = Math.min(worldHeight * 0.5, 16);
  const maxY = Math.max(minY, floorY - 5);

  if (brush.x < minX) {
    brush.x = minX;
    if (brush.vx < 0) brush.vx = Math.abs(brush.vx) * 0.45;
  } else if (brush.x > maxX) {
    brush.x = maxX;
    if (brush.vx > 0) brush.vx = -Math.abs(brush.vx) * 0.45;
  }
  if (brush.y < minY) {
    brush.y = minY;
    if (brush.vy < 0) brush.vy = Math.abs(brush.vy) * 0.45;
  } else if (brush.y > maxY) {
    brush.y = maxY;
    if (brush.vy > 0) brush.vy = 0;
  }
}

export interface SecretBrushStepEvents {
  pickedUpBrush: boolean;
  threwBrush: boolean;
  returnedToBrowser: boolean;
  dissolveSparkX: number;
  dissolveSparkY: number;
  emitDissolveBurst: boolean;
  emitDissolveTrail: boolean;
  impactX: number;
  impactY: number;
}

export interface BrushControlInput {
  pressed: boolean;
  rawHeld: boolean;
  aimX: number;
  aimY: number;
}

function minStickmanDistToPoint(st: Stickman, tx: number, ty: number): number {
  const p = st.points;
  return Math.min(
    Math.hypot(p.pelvis.x - tx, p.pelvis.y - ty),
    Math.hypot(p.chest.x - tx, p.chest.y - ty),
    Math.hypot(p.head.x - tx, p.head.y - ty),
    Math.hypot(p.lHand.x - tx, p.lHand.y - ty),
    Math.hypot(p.rHand.x - tx, p.rHand.y - ty),
    Math.hypot(p.lFoot.x - tx, p.lFoot.y - ty),
    Math.hypot(p.rFoot.x - tx, p.rFoot.y - ty)
  );
}

export function stepSecretBrushPhysics(
  world: DesktopWorld,
  actors: Stickman[],
  activeStickman: Stickman,
  ctrl: BrushControlInput,
  isDockVisibleAndUnoccluded: boolean,
  dt: number
): SecretBrushStepEvents {
  const events: SecretBrushStepEvents = {
    pickedUpBrush: false,
    threwBrush: false,
    returnedToBrowser: false,
    dissolveSparkX: 0,
    dissolveSparkY: 0,
    emitDissolveBurst: false,
    emitDissolveTrail: false,
    impactX: 0,
    impactY: 0,
  };

  const bState = world.browser;
  const brush = bState.secretBrush;
  const browserApp = world.apps.find((a) => a.id === 'browser');
  const activeTab = bState.tabs.find((t) => t.id === bState.activeTabId) ?? bState.tabs[0];
  const browserOpen = Boolean(
    browserApp && (browserApp.status === 'open' || browserApp.status === 'opening')
  );
  const onContentPage = Boolean(
    browserOpen &&
      activeTab?.pageKind === 'content' &&
      world.systemMetrics.wifiConnected &&
      (browserApp?.animProgress ?? 0) > 0.35
  );
  const dockCx =
    brush.dockRect.width > 4
      ? brush.dockRect.x + brush.dockRect.width * 0.5
      : browserApp
        ? browserApp.currentRect.x + browserApp.currentRect.width * 0.3
        : world.width * 0.5;
  const dockCy =
    brush.dockRect.height > 4
      ? brush.dockRect.y + brush.dockRect.height * 0.5
      : browserApp
        ? browserApp.currentRect.y + 110
        : world.height * 0.4;

  // Reappear when Browser is opened back to the Amazing Store page
  if (brush.status === 'dissolved') {
    if (onContentPage) {
      brush.status = 'docked';
      brush.x = dockCx;
      brush.y = dockCy;
      brush.vx = 0;
      brush.vy = 0;
      brush.angle = 0;
      brush.grounded = false;
      brush.insideWindowId = 'browser';
      brush.dissolveTimer = 0;
    }
    return events;
  }

  // Keep docked position synced with browser page layout
  if (brush.status === 'docked') {
    brush.x = dockCx;
    brush.y = dockCy;
    brush.vx = 0;
    brush.vy = 0;
    brush.angle = 0;
    brush.insideWindowId = 'browser';
    brush.carrierId = null;

    // Allow secret pickup when active stickman presses Grab/Throw next to the brush icon
    const canPickup =
      onContentPage &&
      getBrowserLoadProgress(bState) >= 0.22 &&
      isDockVisibleAndUnoccluded &&
      ctrl.pressed &&
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      !activeStickman.eliminated &&
      !activeStickman.trappedInBin &&
      minStickmanDistToPoint(activeStickman, dockCx, dockCy) <= 68;

    if (canPickup) {
      activeStickman.hasBrush = true;
      activeStickman.brushThrowAiming = false;
      brush.status = 'carried';
      brush.carrierId = activeStickman.id;
      brush.justPickedThisPress = true;
      brush.throwArmed = false;
      brush.throwHoldTime = 0;
      brush.grounded = false;
      brush.insideWindowId = activeStickman.insideWindowId;
      events.pickedUpBrush = true;
      events.impactX = dockCx;
      events.impactY = dockCy;
    }
    return events;
  }

  // Carried in stickman's hand
  if (brush.status === 'carried') {
    const carrier = actors.find((st) => st.id === brush.carrierId);
    if (!carrier || carrier.eliminated || carrier.trappedInBin || !carrier.hasBrush) {
      if (carrier) {
        carrier.hasBrush = false;
        carrier.brushThrowAiming = false;
      }
      brush.status = 'thrown';
      brush.carrierId = null;
      brush.grounded = false;
      brush.flightTime = 0;
      brush.landPauseTimer = 0;
      brush.vx = (carrier?.facing ?? 1) * 140;
      brush.vy = -120;
      brush.justPickedThisPress = false;
      brush.throwArmed = false;
      return events;
    }

    const hand = carrier.facing === 1 ? carrier.points.rHand : carrier.points.lHand;
    brush.x = hand.x;
    brush.y = hand.y;
    brush.insideWindowId = carrier.insideWindowId;
    brush.angle = carrier.facing === 1 ? -0.45 : Math.PI + 0.45;

    if (brush.justPickedThisPress) {
      if (!ctrl.rawHeld) {
        brush.justPickedThisPress = false;
      }
      return events;
    }

    const canControl =
      carrier === activeStickman && carrier.hurtTimer <= 0 && !carrier.cursorGrabbed;
    if (canControl) {
      if (ctrl.pressed && !brush.throwArmed) {
        brush.throwArmed = true;
        brush.throwHoldTime = 0;
      }
      if (brush.throwArmed && ctrl.rawHeld) {
        brush.throwHoldTime += dt;
        if (brush.throwHoldTime >= 0.16) {
          carrier.brushThrowAiming = true;
          const aimMag = Math.hypot(ctrl.aimX, ctrl.aimY);
          if (aimMag > 0.1) {
            carrier.brushThrowAimX = ctrl.aimX / aimMag;
            carrier.brushThrowAimY = ctrl.aimY / aimMag;
            if (Math.abs(carrier.brushThrowAimX) > 0.15 && carrier.wallClingSide === 0) {
              carrier.facing = carrier.brushThrowAimX > 0 ? 1 : -1;
            }
          } else {
            carrier.brushThrowAimX = carrier.facing;
            carrier.brushThrowAimY = -0.15;
          }
        }
      } else if (brush.throwArmed && !ctrl.rawHeld) {
        const aimed = brush.throwHoldTime >= 0.16;
        let dirX: number = carrier.facing * 0.9;
        let dirY = -0.43;
        if (aimed) {
          const ax = carrier.brushThrowAimX ?? carrier.facing;
          const ay = carrier.brushThrowAimY ?? -0.15;
          const mag = Math.hypot(ax, ay) || 1;
          dirX = ax / mag;
          dirY = ay / mag;
        } else {
          const mag = Math.hypot(dirX, dirY) || 1;
          dirX /= mag;
          dirY /= mag;
        }

        const speed = aimed ? 590 : 540;
        const spawnHand = carrier.facing === 1 ? carrier.points.rHand : carrier.points.lHand;
        brush.x = spawnHand.x + dirX * 10;
        brush.y = spawnHand.y + dirY * 10;
        brush.vx = dirX * speed;
        brush.vy = dirY * speed;
        brush.angle = Math.atan2(brush.vy, brush.vx);
        brush.grounded = false;
        brush.flightTime = 0;
        brush.landPauseTimer = 0;
        brush.insideWindowId = null;
        brush.status = 'thrown';
        brush.carrierId = null;
        brush.throwArmed = false;
        brush.throwHoldTime = 0;
        carrier.hasBrush = false;
        carrier.brushThrowAiming = false;
        clampBrushToViewport(brush, world.width, world.height, world.taskbarHeight);
        events.threwBrush = true;
        events.impactX = brush.x;
        events.impactY = brush.y;
      }
    } else {
      carrier.brushThrowAiming = false;
      brush.throwArmed = false;
      brush.throwHoldTime = 0;
    }
    return events;
  }

  // Returning flight back to Browser page when Browser is open
  if (brush.status === 'returning') {
    if (!browserOpen) {
      // Browser closed mid-flight -> drop back to ground and dissolve
      brush.status = 'thrown';
      brush.grounded = false;
      brush.landPauseTimer = 0;
      brush.vx *= 0.35;
      return events;
    }

    // Re-pickable even mid-return
    if (
      ctrl.pressed &&
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      minStickmanDistToPoint(activeStickman, brush.x, brush.y) <= 68
    ) {
      activeStickman.hasBrush = true;
      brush.status = 'carried';
      brush.carrierId = activeStickman.id;
      brush.justPickedThisPress = true;
      brush.throwArmed = false;
      brush.throwHoldTime = 0;
      events.pickedUpBrush = true;
      events.impactX = brush.x;
      events.impactY = brush.y;
      return events;
    }

    const dx = dockCx - brush.x;
    const dy = dockCy - brush.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 16) {
      brush.status = 'docked';
      brush.x = dockCx;
      brush.y = dockCy;
      brush.vx = 0;
      brush.vy = 0;
      brush.angle = 0;
      brush.insideWindowId = 'browser';
      events.returnedToBrowser = true;
      events.impactX = dockCx;
      events.impactY = dockCy;
      return events;
    }

    const flySpeed = 760;
    brush.vx = (dx / dist) * flySpeed;
    brush.vy = (dy / dist) * flySpeed;
    brush.x += brush.vx * dt;
    brush.y += brush.vy * dt;
    brush.angle += 10 * dt;
    brush.insideWindowId = 'browser';
    clampBrushToViewport(brush, world.width, world.height, world.taskbarHeight);
    return events;
  }

  // Dissolving into particles when Browser is closed after landing on ground
  if (brush.status === 'dissolving') {
    brush.dissolveTimer += dt;
    // Lift slightly off the ground while fading and dissolving
    brush.y -= 26 * dt;
    brush.angle += 1.5 * dt;
    clampBrushToViewport(brush, world.width, world.height, world.taskbarHeight);

    brush.dissolveParticleAcc += dt;
    if (brush.dissolveParticleAcc >= 0.08) {
      brush.dissolveParticleAcc = 0;
      events.emitDissolveTrail = true;
      events.dissolveSparkX = brush.x;
      events.dissolveSparkY = brush.y;
    }

    if (brush.dissolveTimer >= brush.dissolveDuration) {
      brush.status = 'dissolved';
      events.emitDissolveBurst = true;
      events.dissolveSparkX = brush.x;
      events.dissolveSparkY = brush.y;
    }
    return events;
  }

  // Thrown physics: falls under gravity, stays strictly inside viewport, lands on desktop ground
  if (brush.status === 'thrown') {
    brush.flightTime += dt;

    // Allow catching/picking up off the floor or mid-air
    if (
      brush.flightTime >= 0.14 &&
      ctrl.pressed &&
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      minStickmanDistToPoint(activeStickman, brush.x, brush.y) <= 68
    ) {
      activeStickman.hasBrush = true;
      brush.status = 'carried';
      brush.carrierId = activeStickman.id;
      brush.justPickedThisPress = true;
      brush.throwArmed = false;
      brush.throwHoldTime = 0;
      brush.grounded = false;
      events.pickedUpBrush = true;
      events.impactX = brush.x;
      events.impactY = brush.y;
      return events;
    }

    const floorY = world.height - world.taskbarHeight;
    const groundY = floorY - 5;

    if (!brush.grounded) {
      brush.vy += 1260 * dt;
      brush.x += brush.vx * dt;
      brush.y += brush.vy * dt;
      brush.angle += (brush.vx >= 0 ? 1 : -1) * 14 * dt;
      clampBrushToViewport(brush, world.width, world.height, world.taskbarHeight);

      if (brush.y >= groundY - 0.5) {
        brush.y = groundY;
        brush.vy = 0;
        brush.vx *= 0.25;
        brush.grounded = true;
        brush.landPauseTimer = 0.22;
        brush.angle = 0.15;
      }
    } else {
      brush.vx *= Math.pow(0.001, dt);
      brush.x += brush.vx * dt;
      brush.y = groundY;
      clampBrushToViewport(brush, world.width, world.height, world.taskbarHeight);

      brush.landPauseTimer = Math.max(0, brush.landPauseTimer - dt);
      if (brush.landPauseTimer <= 0) {
        if (browserOpen) {
          brush.status = 'returning';
          brush.grounded = false;
          brush.vy = -220;
        } else {
          brush.status = 'dissolving';
          brush.grounded = false;
          brush.dissolveTimer = 0;
          brush.dissolveParticleAcc = 0;
          events.emitDissolveBurst = true;
          events.dissolveSparkX = brush.x;
          events.dissolveSparkY = brush.y;
        }
      }
    }
  }

  return events;
}
