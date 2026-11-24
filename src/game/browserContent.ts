import {
  BrowserProductBox,
  BrowserScrollbarState,
  BrowserTextLineEntry,
  BrowserWindowState,
  CursorEnemyState,
  DesktopWorld,
  Rect,
  SecretBrushState,
  Stickman,
  WarningBannerPiece,
  WarningBannerState,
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

export function createDefaultWarningBannerState(version = 1): WarningBannerState {
  return {
    status: 'docked',
    carrierId: null,
    carriedPart: 'banner',
    triangleDetached: false,
    x: 0,
    y: 0,
    width: 260,
    height: 60,
    vx: 0,
    vy: 0,
    angle: 0,
    grounded: false,
    flightTime: 0,
    insideWindowId: 'browser',
    justPickedThisPress: false,
    grabHoldTime: 0,
    grabHoldSource: null,
    grabHoldPart: null,
    throwArmed: false,
    throwHoldTime: 0,
    throwDirX: 1,
    throwDirY: 0,
    cursorHitCooldown: 0,
    version,
    pieces: [],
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
    holdSource: null,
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
  scrollViewportH: number;
  maxScroll: number;
}

export function computeAmazingStoreContentLayout(
  viewX: number,
  viewY: number,
  viewW: number,
  viewH: number,
  adBannerRect: Rect,
  rawScrollOffset = 0,
  antivirusProtected = false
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
      scrollViewportH: 0,
      maxScroll: 0,
    };
  }

  const contentCardRect: Rect = { x: leftX, y: leftY, width: leftW, height: leftH };
  const isLargeLeft = leftW >= 460 && leftH >= 240;
  const uiScale = isLargeLeft
    ? Math.max(1, Math.min(1.8, Math.min(leftW / 460, leftH / 240)))
    : 1;
  const padIn = isLargeLeft ? 18 : 10;
  const topPad = isLargeLeft ? 16 : 8;
  const boxGap = isLargeLeft ? 16 : 10;
  const innerW = Math.max(40, leftW - padIn * 2);

  // Single-column vertical layout (one full-width box stacked above the next)
  const boxW = innerW;
  const bPad = isLargeLeft ? 18 : 10;
  const newFontSize = isLargeLeft
    ? Math.round(Math.min(34, 22 + (uiScale - 1) * 12))
    : Math.max(17, Math.min(21, Math.round(leftH * 0.12)));
  const brushSize = isLargeLeft ? Math.round(28 * Math.min(1.36, uiScale)) : 22;
  const brushScale = brushSize / 24;
  const newRowH = Math.max(newFontSize + 4, brushSize);

  const hasCup = boxW >= 150;
  const cupW = hasCup ? (isLargeLeft ? Math.min(176, boxW * 0.24) : 48) : 0;
  const bHeadW = Math.max(48, boxW - bPad * 2 - (cupW > 0 ? cupW + 14 : 0));
  const headSize = isLargeLeft ? Math.round(Math.min(22, 15 + (uiScale - 1) * 6)) : 10.5;
  const headLines = wrapTextLines("try our new brushes, It's special", bHeadW, headSize, true);
  const headStep = headSize + (isLargeLeft ? 6 : 3);
  const usedHeadLines = Math.min(2, headLines.length);

  const descSize = isLargeLeft ? 13.5 : 8.5;
  const descText = isLargeLeft
    ? 'Smooth artist brush pack for crisp lines, clean ink flow, and rich desktop strokes.'
    : 'Smooth artist brush pack.';
  const bDescW = bHeadW;
  const descLines = wrapTextLines(descText, bDescW, descSize, false);
  const usedDescLines = Math.min(3, descLines.length);

  const btnH = isLargeLeft ? 34 : 22;
  const btnW = isLargeLeft
    ? Math.min(156, boxW - bPad * 2)
    : Math.min(92, Math.max(64, boxW - bPad * 2 - (hasCup ? cupW + 10 : 0)));

  const headerToHeadlineGap = isLargeLeft ? 12 : 7;
  const headlineToDescGap = isLargeLeft ? 8 : 5;
  const descToBtnGap = isLargeLeft ? 14 : 8;
  const computedBox1H =
    bPad +
    newRowH +
    headerToHeadlineGap +
    usedHeadLines * headStep +
    headlineToDescGap +
    usedDescLines * (descSize + (isLargeLeft ? 5 : 3)) +
    descToBtnGap +
    btnH +
    bPad;
  const box1H = isLargeLeft ? Math.max(230, computedBox1H) : Math.max(142, computedBox1H);
  const box2H = isLargeLeft ? Math.max(220, Math.round(leftH * 0.30)) : 114;
  const soonH = isLargeLeft ? Math.max(112, Math.round(leftH * 0.16)) : 56;
  const warnH = isLargeLeft
    ? Math.max(58, Math.min(72, Math.round(leftH * 0.13)))
    : Math.max(40, Math.min(48, Math.round(leftH * 0.24)));

  // Lower floating overlay Warning Banner (true overlay above boxes without blocking column layout)
  const warnBottomPad = isLargeLeft ? 12 : 7;
  const warnY = leftY + leftH - warnBottomPad - warnH;
  const scrollViewportH = Math.max(40, leftH - (isLargeLeft ? 8 : 4));

  const box1TopRel = topPad;
  const box2TopRel = box1TopRel + box1H + boxGap;
  const box3TopRel = box2TopRel + box2H + boxGap;
  const box4TopRel = box3TopRel + soonH + boxGap;
  const totalContentHeight = box4TopRel + soonH + (isLargeLeft ? 14 : 10);
  const maxScroll = Math.max(0, totalContentHeight - scrollViewportH);
  const scrollOffset = clamp(rawScrollOffset, 0, maxScroll);

  // Product Boxes stacked vertically in a single column spanning full column height
  const productBoxes: BrowserProductBox[] = [];
  const box1Rect: Rect = {
    x: leftX + padIn,
    y: leftY + box1TopRel - scrollOffset,
    width: boxW,
    height: box1H,
  };
  const box2Rect: Rect = {
    x: leftX + padIn,
    y: leftY + box2TopRel - scrollOffset,
    width: boxW,
    height: box2H,
  };
  const box3Rect: Rect = {
    x: leftX + padIn,
    y: leftY + box3TopRel - scrollOffset,
    width: boxW,
    height: soonH,
  };
  const box4Rect: Rect = {
    x: leftX + padIn,
    y: leftY + box4TopRel - scrollOffset,
    width: boxW,
    height: soonH,
  };

  // 1. Large "NEW" header + Secret pickable Brush icon INSIDE the top Brushes Product Box
  const newX = box1Rect.x + bPad;
  const newTop = box1Rect.y + bPad;
  const newBaselineY = newTop + newFontSize;
  const newTextW = estimateTextWidth('NEW', newFontSize, true);
  const newHeaderRect: Rect = {
    x: newX,
    y: newTop,
    width: newTextW,
    height: newFontSize + 4,
  };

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

  // Brushes Box interior text lines right below NEW + Brush icon
  const bCopyX = box1Rect.x + bPad;
  let lineYCursor = newTop + newRowH + headerToHeadlineGap + headSize;

  const seriouslySize = isLargeLeft ? 10.5 : 7.5;
  const seriouslyColor = 'rgba(100, 116, 139, 0.42)';
  const seriouslyFont = `500 ${seriouslySize}px system-ui, sans-serif`;

  for (let li = 0; li < usedHeadLines; li++) {
    const lineTxt = headLines[li];
    const lineW = estimateTextWidth(lineTxt, headSize, true);
    const isLastHeadLine = li === usedHeadLines - 1;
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

  const box1BtnY = box1Rect.y + box1Rect.height - bPad - btnH;
  let descY = lineYCursor + headlineToDescGap;
  for (let di = 0; di < usedDescLines; di++) {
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
    revealThreshold: 0.14,
    cupArea: hasCup
      ? isLargeLeft
        ? {
            cx: box1Rect.x + box1Rect.width - bPad - cupW * 0.5,
            cy: box1Rect.y + box1Rect.height * 0.5,
            scale: Math.min(2.35, cupW / 54),
          }
        : {
            cx: box1Rect.x + box1Rect.width - 28,
            cy: box1Rect.y + box1Rect.height * 0.54,
            scale: 0.72,
          }
      : undefined,
  });

  // Antivirus Box directly below Brushes Box + walkable text lines inside Antivirus box
  const avPad = isLargeLeft ? 18 : 10;
  const avTitleSize = isLargeLeft ? 20 : 10.5;
  const avTitleBaselineY = box2Rect.y + avPad + (isLargeLeft ? 20 : 10);
  const avTitleW = estimateTextWidth('Antivirus', avTitleSize, true);
  textLines.push({
    text: 'Antivirus',
    x: box2Rect.x + avPad,
    baselineY: avTitleBaselineY,
    lineY: avTitleBaselineY + 2.5,
    width: avTitleW,
    font: `800 ${avTitleSize}px system-ui, sans-serif`,
    color: '#0F172A',
    revealThreshold: 0.38,
  });

  const avDescSize = isLargeLeft ? 13.5 : 8;
  const avDescStr = antivirusProtected
    ? isLargeLeft
      ? 'Real-time StickGuard shield is active and scanning files.'
      : 'StickGuard shield is active.'
    : isLargeLeft
      ? 'Protect desktop from harmful downloads and rogue programs.'
      : 'Protect desktop from harmful downloads.';
  const avDescMaxW = Math.max(40, box2Rect.width - avPad * 2 - (isLargeLeft ? 96 : 44));
  const avDescLines = wrapTextLines(avDescStr, avDescMaxW, avDescSize, false);
  const avDescStep = isLargeLeft ? 18 : 11;
  const avDescStartY = box2Rect.y + avPad + (isLargeLeft ? 48 : 24);
  for (let i = 0; i < Math.min(2, avDescLines.length); i++) {
    const dy = avDescStartY + i * avDescStep;
    textLines.push({
      text: avDescLines[i],
      x: box2Rect.x + avPad,
      baselineY: dy,
      lineY: dy + 2.5,
      width: estimateTextWidth(avDescLines[i], avDescSize, false),
      font: `500 ${avDescSize}px system-ui, sans-serif`,
      color: antivirusProtected ? '#047857' : '#475569',
      revealThreshold: 0.41 + i * 0.03,
    });
  }

  if (isLargeLeft && box2Rect.height >= 220) {
    const featY = box2Rect.y + avPad + 98;
    const bullets = [
      '• Suspicious ad payload inspection',
      '• Instant executable quarantine',
    ];
    bullets.forEach((bText, bi) => {
      const by = featY + bi * 20;
      textLines.push({
        text: bText,
        x: box2Rect.x + avPad,
        baselineY: by,
        lineY: by + 2.5,
        width: estimateTextWidth(bText, 12, false),
        font: '500 12px system-ui, sans-serif',
        color: '#334155',
        revealThreshold: 0.45 + bi * 0.03,
      });
    });
  }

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
    revealThreshold: 0.38,
  });

  // Remaining < soon > Boxes stacked vertically below Antivirus Box + walkable < soon > labels
  const soonFontSize = isLargeLeft ? 13 : 10;
  const soonFont = `600 ${soonFontSize}px "JetBrains Mono", monospace`;
  const soonTextW = estimateTextWidth('< soon >', soonFontSize, true);

  productBoxes.push({
    id: 'soon-1',
    kind: 'soon',
    rect: box3Rect,
    revealThreshold: 0.50,
  });
  textLines.push({
    text: '< soon >',
    x: box3Rect.x + box3Rect.width * 0.5 - soonTextW * 0.5,
    centeredAtX: box3Rect.x + box3Rect.width * 0.5,
    baselineY: box3Rect.y + box3Rect.height * 0.5 + 4,
    lineY: box3Rect.y + box3Rect.height * 0.5 + 6.5,
    width: soonTextW,
    font: soonFont,
    color: '#64748B',
    revealThreshold: 0.50,
  });

  productBoxes.push({
    id: 'soon-2',
    kind: 'soon',
    rect: box4Rect,
    revealThreshold: 0.58,
  });
  textLines.push({
    text: '< soon >',
    x: box4Rect.x + box4Rect.width * 0.5 - soonTextW * 0.5,
    centeredAtX: box4Rect.x + box4Rect.width * 0.5,
    baselineY: box4Rect.y + box4Rect.height * 0.5 + 4,
    lineY: box4Rect.y + box4Rect.height * 0.5 + 6.5,
    width: soonTextW,
    font: soonFont,
    color: '#64748B',
    revealThreshold: 0.58,
  });

  // Smaller, narrower, centered fixed footer Warning banner anchored at the bottom
  const warnW = isLargeLeft
    ? clamp(Math.round(innerW * 0.56), 256, 360)
    : clamp(Math.round(innerW * 0.72), 124, Math.max(124, innerW - 10));
  const warnX = leftX + (leftW - warnW) * 0.5;
  const warningBoxRect: Rect = {
    x: warnX,
    y: warnY,
    width: warnW,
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
    scrollViewportH,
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

  // Complete ongoing reach-and-grab pickup animation when arm reaches the secret brush icon
  if (!activeStickman.hasBrush && activeStickman.brushPickupReach && activeStickman.brushPickupReach.active) {
    const reach = activeStickman.brushPickupReach;
    const canFinish =
      !activeStickman.hasSword &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      !activeStickman.eliminated &&
      !activeStickman.trappedInBin &&
      ((reach.source === 'dock' && brush.status === 'docked' && onContentPage) ||
        (reach.source === 'world' && (brush.status === 'thrown' || brush.status === 'returning')));
    if (!canFinish) {
      activeStickman.brushPickupReach = null;
    } else {
      reach.targetX = reach.source === 'dock' ? dockCx : brush.x;
      reach.targetY = reach.source === 'dock' ? dockCy : brush.y;
      if (!reach.picked && reach.elapsed >= reach.duration * 0.5) {
        reach.picked = true;
        activeStickman.hasBrush = true;
        activeStickman.brushThrowAiming = false;
        brush.status = 'carried';
        brush.carrierId = activeStickman.id;
        brush.justPickedThisPress = Boolean(ctrl.rawHeld);
        brush.throwArmed = false;
        brush.throwHoldTime = 0;
        brush.grounded = false;
        brush.insideWindowId = activeStickman.insideWindowId;
        events.pickedUpBrush = true;
        events.impactX = reach.targetX;
        events.impactY = reach.targetY;
      }
    }
  }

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

    // Start arm-reach & grab animation when active stickman presses Grab/Throw next to the brush icon
    const standingOnDockedWarning =
      bState.warningBanner.status === 'docked' &&
      (activeStickman.standingSurface?.kind === 'warningTop' ||
        activeStickman.standingSurface?.kind === 'warningBottom');
    const closerToWarningBanner =
      bState.warningBanner.status === 'docked' &&
      getBrowserLoadProgress(bState) >= 0.84 &&
      bState.warningBoxRect.width > 20 &&
      minStickmanDistToRect(activeStickman, bState.warningBoxRect) <
        minStickmanDistToPoint(activeStickman, dockCx, dockCy);
    const canPickup =
      onContentPage &&
      getBrowserLoadProgress(bState) >= 0.22 &&
      isDockVisibleAndUnoccluded &&
      ctrl.pressed &&
      !standingOnDockedWarning &&
      !closerToWarningBanner &&
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.brushPickupReach?.active &&
      !activeStickman.warningPickupReach?.active &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      !activeStickman.eliminated &&
      !activeStickman.trappedInBin &&
      minStickmanDistToPoint(activeStickman, dockCx, dockCy) <= 68;

    if (canPickup) {
      activeStickman.facing = dockCx >= activeStickman.points.pelvis.x ? 1 : -1;
      activeStickman.brushPickupReach = {
        active: true,
        source: 'dock',
        side: dockCx >= activeStickman.points.pelvis.x ? 'right' : 'left',
        targetX: dockCx,
        targetY: dockCy,
        elapsed: 0,
        duration: 0.25,
        picked: false,
      };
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

    // Allow catching/picking up off the floor (arm reach) or mid-air
    if (
      brush.flightTime >= 0.14 &&
      ctrl.pressed &&
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      !activeStickman.brushPickupReach?.active &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      minStickmanDistToPoint(activeStickman, brush.x, brush.y) <= 68
    ) {
      if (brush.grounded) {
        activeStickman.facing = brush.x >= activeStickman.points.pelvis.x ? 1 : -1;
        activeStickman.brushPickupReach = {
          active: true,
          source: 'world',
          side: brush.x >= activeStickman.points.pelvis.x ? 'right' : 'left',
          targetX: brush.x,
          targetY: brush.y,
          elapsed: 0,
          duration: 0.22,
          picked: false,
        };
      } else {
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
      }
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

function minStickmanDistToRect(st: Stickman, r: Rect): number {
  const p = st.points;
  const pts = [p.pelvis, p.chest, p.head, p.lHand, p.rHand, p.lFoot, p.rFoot];
  let best = Infinity;
  for (const pt of pts) {
    const dx = pt.x < r.x ? r.x - pt.x : pt.x > r.x + r.width ? pt.x - (r.x + r.width) : 0;
    const dy = pt.y < r.y ? r.y - pt.y : pt.y > r.y + r.height ? pt.y - (r.y + r.height) : 0;
    const d = Math.hypot(dx, dy);
    if (d < best) best = d;
  }
  return best;
}

export function clampWarningBannerToViewport(
  banner: WarningBannerState,
  worldWidth: number,
  worldHeight: number,
  taskbarHeight: number
): void {
  if (worldWidth <= 0 || worldHeight <= 0) return;
  const halfW = Math.min(worldWidth * 0.45, Math.max(24, banner.width * 0.5));
  const halfH = Math.min(worldHeight * 0.45, Math.max(14, banner.height * 0.5));
  const floorY = worldHeight - taskbarHeight;
  const minX = halfW + 8;
  const maxX = Math.max(minX, worldWidth - halfW - 8);
  const minY = halfH + 8;
  const maxY = Math.max(minY, floorY - halfH);

  if (banner.x < minX) {
    banner.x = minX;
    if (banner.vx < 0) banner.vx = Math.abs(banner.vx) * 0.35;
  } else if (banner.x > maxX) {
    banner.x = maxX;
    if (banner.vx > 0) banner.vx = -Math.abs(banner.vx) * 0.35;
  }
  if (banner.y < minY) {
    banner.y = minY;
    if (banner.vy < 0) banner.vy = Math.abs(banner.vy) * 0.35;
  } else if (banner.y > maxY) {
    banner.y = maxY;
    if (banner.vy > 0) banner.vy = 0;
  }
}

export interface WarningBannerStepEvents {
  pickedUpBanner: boolean;
  threwBanner: boolean;
  shatteredBanner: boolean;
  hitCursor: boolean;
  impactX: number;
  impactY: number;
}

const WARNING_GRAB_HOLD_SEC = 0.16;

function solveCarriedElbowAndLockHand(
  neck: { x: number; y: number },
  elbow: { x: number; y: number; prevX: number; prevY: number },
  hand: { x: number; y: number; prevX: number; prevY: number },
  targetX: number,
  targetY: number,
  bendSign: number
): void {
  const dx = targetX - neck.x;
  const dy = targetY - neck.y;
  const rawDist = Math.hypot(dx, dy) || 0.001;
  const l1 = 13.5;
  const l2 = 13.5;
  const maxReach = l1 + l2 - 0.8;
  const clampedDist = Math.min(rawDist, maxReach);
  const ux = dx / rawDist;
  const uy = dy / rawDist;
  const finalHandX = neck.x + ux * clampedDist;
  const finalHandY = neck.y + uy * clampedDist;
  const cosAngle = clamp((l1 * l1 + clampedDist * clampedDist - l2 * l2) / (2 * l1 * clampedDist), -1, 1);
  const baseAngle = Math.atan2(uy, ux);
  const elbowAngle = baseAngle + bendSign * Math.acos(cosAngle);
  const elbowX = neck.x + Math.cos(elbowAngle) * l1;
  const elbowY = neck.y + Math.sin(elbowAngle) * l1;

  elbow.x = elbowX;
  elbow.y = elbowY;
  elbow.prevX = elbowX;
  elbow.prevY = elbowY;
  hand.x = finalHandX;
  hand.y = finalHandY;
  hand.prevX = finalHandX;
  hand.prevY = finalHandY;
}

function lockHandsToCarriedWarningBanner(
  carrier: Stickman,
  banner: WarningBannerState
): void {
  const pts = carrier.points;
  const isTriangle = banner.carriedPart === 'triangle';
  const gripSpread = isTriangle ? 8 : Math.min(banner.width * 0.24, 18);
  const gripY = banner.y + banner.height * 0.5 - (isTriangle ? 4 : 3);
  const gripLx = banner.x - gripSpread;
  const gripRx = banner.x + gripSpread;

  solveCarriedElbowAndLockHand(pts.neck, pts.lElbow, pts.lHand, gripLx, gripY, -1);
  solveCarriedElbowAndLockHand(pts.neck, pts.rElbow, pts.rHand, gripRx, gripY, 1);
}

function getWarningTriangleTarget(rect: Rect): { x: number; y: number; zoneRightX: number } {
  const isLarge = rect.width >= 210 && rect.height >= 48;
  const leftPad = isLarge ? 12 : 8;
  const triHeight = Math.max(18, Math.min(rect.height - 12, isLarge ? 42 : 28));
  const triHalfW = triHeight * 0.58;
  const cx = rect.x + leftPad + triHalfW;
  const cy = rect.y + rect.height * 0.5;
  return {
    x: cx,
    y: cy,
    zoneRightX: rect.x + leftPad + triHalfW * 2 + 12,
  };
}

function spawnWarningBreakPieces(
  banner: WarningBannerState,
  wallNormalX: number,
  impactVx: number
): WarningBannerPiece[] {
  const pieces: WarningBannerPiece[] = [];
  const reboundSign = wallNormalX !== 0 ? wallNormalX : impactVx >= 0 ? -1 : 1;
  const baseSpeed = Math.max(85, Math.min(240, Math.abs(impactVx) * 0.38));
  const isTriangleOnly = banner.carriedPart === 'triangle';

  if (isTriangleOnly) {
    for (let i = 0; i < 4; i++) {
      pieces.push({
        x: banner.x + (i - 1.5) * 4,
        y: banner.y + ((i % 2) - 0.5) * 6,
        vx: reboundSign * (baseSpeed * (0.45 + (i % 3) * 0.25)),
        vy: -145 + (i % 2) * 55,
        angle: i * 0.7,
        rotVel: (i % 2 === 0 ? 1 : -1) * (6 + i * 2.2),
        size: 11 - (i % 2) * 2,
        grounded: false,
        insideWindowId: banner.insideWindowId,
        kind: 'triangle',
      });
    }
    return pieces;
  }

  const chunkCount = 6;
  for (let i = 0; i < chunkCount; i++) {
    const spreadRatio = (i / (chunkCount - 1)) - 0.5;
    const isTriPiece = i === 0 && !banner.triangleDetached;
    pieces.push({
      x: clamp(banner.x + spreadRatio * (banner.width * 0.55), banner.x - banner.width * 0.4, banner.x + banner.width * 0.4),
      y: banner.y + ((i % 2) - 0.5) * (banner.height * 0.32),
      vx: reboundSign * (baseSpeed * (0.35 + ((i * 37) % 10) * 0.08)) + spreadRatio * 55,
      vy: -165 + (i % 3) * 48,
      angle: spreadRatio * 0.9,
      rotVel: (i % 2 === 0 ? 1 : -1) * (4.5 + (i % 3) * 2.4),
      size: isTriPiece ? 18 : 16 + (i % 3) * 4,
      grounded: false,
      insideWindowId: banner.insideWindowId,
      kind: isTriPiece ? 'triangle' : i % 2 === 0 ? 'shard' : 'textChunk',
    });
  }
  return pieces;
}

function stepWarningPiecesPhysics(world: DesktopWorld, banner: WarningBannerState, dt: number): void {
  const floorY = world.height - world.taskbarHeight;
  for (const piece of banner.pieces) {
    const halfS = piece.size * 0.48;
    let supportSurfaceY = floorY - halfS;
    let supportWindow: typeof piece.insideWindowId = null;
    for (let i = world.windowOrder.length - 1; i >= 0; i--) {
      const appId = world.windowOrder[i];
      const app = world.apps.find((a) => a.id === appId);
      if (!app || app.status !== 'open' || app.animProgress < 0.75) continue;
      const r = app.currentRect;
      if (piece.x >= r.x + 6 && piece.x <= r.x + r.width - 6) {
        const topY = r.y - halfS;
        const innerY = r.y + r.height - 4 - halfS;
        if (piece.y <= topY + 10 && topY < supportSurfaceY) {
          supportSurfaceY = topY;
          supportWindow = null;
        } else if (piece.y > r.y + 18 && piece.y <= innerY + 10 && innerY < supportSurfaceY) {
          supportSurfaceY = innerY;
          supportWindow = app.id;
        }
      }
    }

    if (!piece.grounded) {
      piece.vy += 1180 * dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.angle += piece.rotVel * dt;

      if (piece.x < halfS + 4) {
        piece.x = halfS + 4;
        if (piece.vx < 0) piece.vx = Math.abs(piece.vx) * 0.35;
      } else if (piece.x > world.width - halfS - 4) {
        piece.x = world.width - halfS - 4;
        if (piece.vx > 0) piece.vx = -Math.abs(piece.vx) * 0.35;
      }
      if (piece.y < halfS + 4) {
        piece.y = halfS + 4;
        if (piece.vy < 0) piece.vy = Math.abs(piece.vy) * 0.35;
      }

      if (piece.vy >= 0 && piece.y >= supportSurfaceY - 0.5) {
        piece.y = supportSurfaceY;
        if (piece.vy > 190) {
          piece.vy = -piece.vy * 0.24;
          piece.vx *= 0.58;
          piece.rotVel *= 0.5;
        } else {
          piece.vy = 0;
          piece.vx *= 0.45;
          piece.rotVel = 0;
          piece.grounded = true;
          piece.insideWindowId = supportWindow;
        }
      }
    } else {
      piece.vx *= Math.pow(0.0005, dt);
      piece.x += piece.vx * dt;
      if (Math.abs(piece.y - supportSurfaceY) > 6) {
        piece.grounded = false;
      } else {
        piece.y = supportSurfaceY;
        piece.insideWindowId = supportWindow;
      }
    }
  }
}

export function stepWarningBannerPhysics(
  world: DesktopWorld,
  actors: Stickman[],
  activeStickman: Stickman,
  ctrl: BrushControlInput,
  isDockVisibleAndUnoccluded: boolean,
  dt: number,
  cursor?: CursorEnemyState
): WarningBannerStepEvents {
  const events: WarningBannerStepEvents = {
    pickedUpBanner: false,
    threwBanner: false,
    shatteredBanner: false,
    hitCursor: false,
    impactX: 0,
    impactY: 0,
  };

  const bState = world.browser;
  const banner = bState.warningBanner;
  if (banner.cursorHitCooldown > 0) {
    banner.cursorHitCooldown = Math.max(0, banner.cursorHitCooldown - dt);
  }
  const warnR = bState.warningBoxRect;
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
  const dockW = warnR.width > 20 ? warnR.width : banner.width || 260;
  const dockH = warnR.height > 16 ? warnR.height : banner.height || 60;
  const dockCx =
    warnR.width > 20
      ? warnR.x + warnR.width * 0.5
      : browserApp
        ? browserApp.currentRect.x + browserApp.currentRect.width * 0.35
        : world.width * 0.5;
  const dockCy =
    warnR.height > 16
      ? warnR.y + warnR.height * 0.5
      : browserApp
        ? browserApp.currentRect.y + browserApp.currentRect.height - 44
        : world.height * 0.6;

  // Clean up stale carrier flags if page refreshed and reset the banner
  if (banner.status === 'docked') {
    for (const st of actors) {
      if (st.hasWarningBanner) {
        st.hasWarningBanner = false;
        st.warningThrowAiming = false;
      }
      if (st.warningPickupReach && st.warningPickupReach.bannerVersion !== banner.version) {
        st.warningPickupReach = null;
      }
    }
  } else {
    for (const st of actors) {
      if (st.warningPickupReach && st.warningPickupReach.bannerVersion !== banner.version) {
        st.warningPickupReach = null;
      }
    }
  }

  // Complete ongoing reach-and-pull pickup animation
  if (
    !activeStickman.hasWarningBanner &&
    activeStickman.warningPickupReach &&
    activeStickman.warningPickupReach.active
  ) {
    const reach = activeStickman.warningPickupReach;
    const dockAvailable =
      reach.source === 'dock' &&
      onContentPage &&
      (banner.status === 'docked' ||
        (banner.triangleDetached && banner.carriedPart === 'triangle' && banner.status !== 'carried'));
    const canFinish =
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      !activeStickman.eliminated &&
      !activeStickman.trappedInBin &&
      (dockAvailable || (reach.source === 'world' && banner.status === 'thrown'));
    if (!canFinish) {
      activeStickman.warningPickupReach = null;
    } else {
      if (reach.source === 'dock') {
        const triT = getWarningTriangleTarget(warnR);
        reach.targetX = reach.part === 'triangle' ? triT.x : clamp(activeStickman.points.pelvis.x, warnR.x + 28, warnR.x + warnR.width - 14);
        reach.targetY = reach.part === 'triangle' ? triT.y : dockCy;
      } else {
        reach.targetX = banner.x;
        reach.targetY = banner.y;
      }
      if (!reach.picked && reach.elapsed >= reach.duration * 0.72) {
        reach.picked = true;
        activeStickman.hasWarningBanner = true;
        activeStickman.warningThrowAiming = false;
        banner.status = 'carried';
        banner.carrierId = activeStickman.id;
        banner.carriedPart = reach.part;
        if (reach.part === 'triangle') {
          banner.triangleDetached = true;
          banner.width = 32;
          banner.height = 30;
        } else {
          banner.width = dockW;
          banner.height = dockH;
        }
        banner.pieces = [];
        banner.justPickedThisPress = Boolean(ctrl.rawHeld);
        banner.grabHoldTime = 0;
        banner.grabHoldSource = null;
        banner.grabHoldPart = null;
        banner.throwArmed = false;
        banner.throwHoldTime = 0;
        banner.grounded = false;
        banner.angle = 0;
        banner.insideWindowId = activeStickman.insideWindowId;
        events.pickedUpBanner = true;
        events.impactX = reach.targetX;
        events.impactY = reach.targetY;
      }
    }
  }

  // Docked inside Browser Amazing Store lower overlay
  if (banner.status === 'docked') {
    banner.x = dockCx;
    banner.y = dockCy;
    banner.width = dockW;
    banner.height = dockH;
    banner.vx = 0;
    banner.vy = 0;
    banner.angle = 0;
    banner.grounded = false;
    banner.insideWindowId = 'browser';
    banner.carrierId = null;

    const eligibleHold =
      onContentPage &&
      getBrowserLoadProgress(bState) >= 0.84 &&
      warnR.width > 20 &&
      warnR.height > 16 &&
      isDockVisibleAndUnoccluded &&
      ctrl.rawHeld &&
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.brushPickupReach?.active &&
      !activeStickman.warningPickupReach?.active &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      !activeStickman.eliminated &&
      !activeStickman.trappedInBin &&
      minStickmanDistToRect(activeStickman, warnR) <= 44;

    if (eligibleHold && (ctrl.pressed || banner.grabHoldSource === 'dock')) {
      banner.grabHoldSource = 'dock';
      banner.grabHoldTime += dt;
      if (banner.grabHoldTime >= WARNING_GRAB_HOLD_SEC) {
        const triT = getWarningTriangleTarget(warnR);
        const stickX = activeStickman.points.pelvis.x;
        const grabPart: 'banner' | 'triangle' =
          !banner.triangleDetached && stickX <= triT.zoneRightX ? 'triangle' : 'banner';
        const targetX =
          grabPart === 'triangle'
            ? triT.x
            : clamp(stickX, warnR.x + 28, warnR.x + warnR.width - 14);
        const targetY = grabPart === 'triangle' ? triT.y : dockCy;

        banner.grabHoldTime = 0;
        banner.grabHoldSource = null;
        banner.grabHoldPart = null;
        activeStickman.facing = targetX >= stickX ? 1 : -1;
        activeStickman.warningPickupReach = {
          active: true,
          source: 'dock',
          part: grabPart,
          side: targetX >= stickX ? 'right' : 'left',
          targetX,
          targetY,
          elapsed: 0,
          duration: 0.34,
          picked: false,
          bannerVersion: banner.version,
        };
      }
    } else {
      banner.grabHoldTime = 0;
      banner.grabHoldSource = null;
      banner.grabHoldPart = null;
    }
    return events;
  }

  // Carried overhead by stickman with hands directly locked onto the banner/triangle
  if (banner.status === 'carried') {
    const carrier = actors.find((st) => st.id === banner.carrierId);
    if (
      !carrier ||
      carrier.eliminated ||
      carrier.trappedInBin ||
      !carrier.hasWarningBanner ||
      carrier.hurtTimer > 0 ||
      carrier.cursorGrabbed
    ) {
      if (carrier) {
        carrier.hasWarningBanner = false;
        carrier.warningThrowAiming = false;
      }
      banner.status = 'thrown';
      banner.carrierId = null;
      banner.grounded = false;
      banner.flightTime = 0;
      banner.vx = (carrier?.facing ?? 1) * 120;
      banner.vy = -90;
      banner.throwDirX = carrier?.facing ?? 1;
      banner.throwDirY = 0;
      banner.justPickedThisPress = false;
      banner.throwArmed = false;
      return events;
    }

    const isTriangle = banner.carriedPart === 'triangle';
    banner.x = carrier.points.head.x + carrier.facing * (isTriangle ? 2 : 3);
    banner.y = carrier.points.head.y - banner.height * 0.5 - (isTriangle ? 4 : 5);
    banner.vx = 0;
    banner.vy = 0;
    const pelvisVx = carrier.points.pelvis.x - carrier.points.pelvis.prevX;
    banner.angle = carrier.warningThrowAiming
      ? (carrier.warningThrowAimX ?? carrier.facing) * -0.14
      : clamp(pelvisVx * 0.018, -0.08, 0.08);
    banner.insideWindowId = carrier.insideWindowId;
    clampWarningBannerToViewport(banner, world.width, world.height, world.taskbarHeight);
    lockHandsToCarriedWarningBanner(carrier, banner);

    if (banner.justPickedThisPress) {
      if (!ctrl.rawHeld) {
        banner.justPickedThisPress = false;
      }
      return events;
    }

    const canControl =
      carrier === activeStickman && carrier.hurtTimer <= 0 && !carrier.cursorGrabbed;
    if (canControl) {
      if (ctrl.pressed && !banner.throwArmed) {
        banner.throwArmed = true;
        banner.throwHoldTime = 0;
      }
      if (banner.throwArmed && ctrl.rawHeld) {
        banner.throwHoldTime += dt;
        if (banner.throwHoldTime >= 0.16) {
          carrier.warningThrowAiming = true;
          const aimMag = Math.hypot(ctrl.aimX, ctrl.aimY);
          if (aimMag > 0.1) {
            carrier.warningThrowAimX = ctrl.aimX / aimMag;
            carrier.warningThrowAimY = ctrl.aimY / aimMag;
            if (Math.abs(carrier.warningThrowAimX) > 0.15 && carrier.wallClingSide === 0) {
              carrier.facing = carrier.warningThrowAimX > 0 ? 1 : -1;
            }
          } else {
            carrier.warningThrowAimX = carrier.facing;
            carrier.warningThrowAimY = -0.25;
          }
        }
      } else if (banner.throwArmed && !ctrl.rawHeld) {
        const aimed = banner.throwHoldTime >= 0.16;
        let dirX: number = carrier.facing * 0.92;
        let dirY = -0.34;
        if (aimed) {
          const ax = carrier.warningThrowAimX ?? carrier.facing;
          const ay = carrier.warningThrowAimY ?? -0.25;
          const mag = Math.hypot(ax, ay) || 1;
          dirX = ax / mag;
          dirY = ay / mag;
        } else {
          const mag = Math.hypot(dirX, dirY) || 1;
          dirX /= mag;
          dirY /= mag;
        }

        const speed = aimed ? 560 : 460;
        banner.vx = dirX * speed;
        banner.vy = dirY * speed;
        banner.throwDirX = dirX;
        banner.throwDirY = dirY;
        banner.angle = dirX * 0.18;
        banner.grounded = false;
        banner.flightTime = 0;
        banner.insideWindowId = carrier.insideWindowId;
        banner.status = 'thrown';
        banner.carrierId = null;
        banner.throwArmed = false;
        banner.throwHoldTime = 0;
        carrier.hasWarningBanner = false;
        carrier.warningThrowAiming = false;
        clampWarningBannerToViewport(banner, world.width, world.height, world.taskbarHeight);
        events.threwBanner = true;
        events.impactX = banner.x;
        events.impactY = banner.y;
      }
    } else {
      carrier.warningThrowAiming = false;
      banner.throwArmed = false;
      banner.throwHoldTime = 0;
    }
    return events;
  }

  // Thrown / resting on desktop or window surfaces
  if (banner.status === 'thrown') {
    banner.flightTime += dt;

    const worldRect: Rect = {
      x: banner.x - banner.width * 0.5,
      y: banner.y - banner.height * 0.5,
      width: banner.width,
      height: banner.height,
    };

    // Also allow grabbing the remaining docked red banner if only the triangle was thrown earlier
    const dockBannerStillAvailable =
      banner.triangleDetached &&
      banner.carriedPart === 'triangle' &&
      onContentPage &&
      getBrowserLoadProgress(bState) >= 0.84 &&
      warnR.width > 20 &&
      warnR.height > 16 &&
      isDockVisibleAndUnoccluded &&
      minStickmanDistToRect(activeStickman, warnR) <= 44;

    const eligibleWorldHold =
      banner.flightTime >= 0.14 &&
      ctrl.rawHeld &&
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.brushPickupReach?.active &&
      !activeStickman.warningPickupReach?.active &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      !activeStickman.eliminated &&
      !activeStickman.trappedInBin &&
      minStickmanDistToRect(activeStickman, worldRect) <= 46;

    if (eligibleWorldHold && (ctrl.pressed || banner.grabHoldSource === 'world')) {
      banner.grabHoldSource = 'world';
      banner.grabHoldTime += dt;
      if (banner.grabHoldTime >= WARNING_GRAB_HOLD_SEC) {
        banner.grabHoldTime = 0;
        banner.grabHoldSource = null;
        if (banner.grounded) {
          activeStickman.facing = banner.x >= activeStickman.points.pelvis.x ? 1 : -1;
          activeStickman.warningPickupReach = {
            active: true,
            source: 'world',
            part: banner.carriedPart,
            side: banner.x >= activeStickman.points.pelvis.x ? 'right' : 'left',
            targetX: banner.x,
            targetY: banner.y,
            elapsed: 0,
            duration: 0.34,
            picked: false,
            bannerVersion: banner.version,
          };
        } else {
          activeStickman.hasWarningBanner = true;
          banner.status = 'carried';
          banner.carrierId = activeStickman.id;
          banner.justPickedThisPress = Boolean(ctrl.rawHeld);
          banner.throwArmed = false;
          banner.throwHoldTime = 0;
          banner.grounded = false;
          banner.angle = 0;
          lockHandsToCarriedWarningBanner(activeStickman, banner);
          events.pickedUpBanner = true;
          events.impactX = banner.x;
          events.impactY = banner.y;
        }
        return events;
      }
    } else if (
      dockBannerStillAvailable &&
      ctrl.rawHeld &&
      !activeStickman.hasSword &&
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.brushPickupReach?.active &&
      !activeStickman.warningPickupReach?.active &&
      (ctrl.pressed || banner.grabHoldSource === 'dock')
    ) {
      banner.grabHoldSource = 'dock';
      banner.grabHoldTime += dt;
      if (banner.grabHoldTime >= WARNING_GRAB_HOLD_SEC) {
        banner.grabHoldTime = 0;
        banner.grabHoldSource = null;
        const stickX = activeStickman.points.pelvis.x;
        const targetX = clamp(stickX, warnR.x + 28, warnR.x + warnR.width - 14);
        activeStickman.facing = targetX >= stickX ? 1 : -1;
        activeStickman.warningPickupReach = {
          active: true,
          source: 'dock',
          part: 'banner',
          side: targetX >= stickX ? 'right' : 'left',
          targetX,
          targetY: dockCy,
          elapsed: 0,
          duration: 0.34,
          picked: false,
          bannerVersion: banner.version,
        };
        return events;
      }
    } else if (!ctrl.rawHeld || !eligibleWorldHold) {
      if (!dockBannerStillAvailable || !ctrl.rawHeld) {
        banner.grabHoldTime = 0;
        banner.grabHoldSource = null;
      }
    }

    const halfW = banner.width * 0.5;
    const halfH = banner.height * 0.5;
    const floorY = world.height - world.taskbarHeight;
    const groundCenterY = floorY - halfH;

    // Determine horizontal support platforms (open window top or desktop floor)
    let supportSurfaceY = groundCenterY;
    let supportInsideWindow: typeof banner.insideWindowId = null;
    for (let i = world.windowOrder.length - 1; i >= 0; i--) {
      const appId = world.windowOrder[i];
      const app = world.apps.find((a) => a.id === appId);
      if (!app || app.status !== 'open' || app.animProgress < 0.75) continue;
      const r = app.currentRect;
      if (banner.x >= r.x + 8 && banner.x <= r.x + r.width - 8) {
        const topSupportY = r.y - halfH;
        const innerSupportY = r.y + r.height - 4 - halfH;
        if (banner.y <= topSupportY + 12 && topSupportY < supportSurfaceY) {
          supportSurfaceY = topSupportY;
          supportInsideWindow = null;
        } else if (
          banner.y > r.y + 18 &&
          banner.y <= innerSupportY + 12 &&
          innerSupportY < supportSurfaceY
        ) {
          supportSurfaceY = innerSupportY;
          supportInsideWindow = app.id;
        }
      }
    }

    if (!banner.grounded) {
      const prevX = banner.x;
      banner.vy += 1160 * dt;
      banner.x += banner.vx * dt;
      banner.y += banner.vy * dt;
      banner.angle = clamp(banner.angle + (banner.vx >= 0 ? 1 : -1) * 3.2 * dt, -0.42, 0.42);

      // Check collision with Cursor while flying -> knock Cursor in exact throw direction
      if (cursor && banner.cursorHitCooldown <= 0) {
        const dxC = cursor.x < banner.x - halfW ? banner.x - halfW - cursor.x : cursor.x > banner.x + halfW ? cursor.x - (banner.x + halfW) : 0;
        const dyC = cursor.y < banner.y - halfH ? banner.y - halfH - cursor.y : cursor.y > banner.y + halfH ? cursor.y - (banner.y + halfH) : 0;
        if (Math.hypot(dxC, dyC) <= 18) {
          const velMag = Math.hypot(banner.vx, banner.vy);
          const dirX = velMag > 20 ? banner.vx / velMag : banner.throwDirX || 1;
          const dirY = velMag > 20 ? banner.vy / velMag : banner.throwDirY || 0;
          cursor.vx = dirX * 540;
          cursor.vy = dirY * 540;
          cursor.x = clamp(cursor.x + dirX * 14, 16, world.width - 16);
          cursor.y = clamp(cursor.y + dirY * 14, 32, floorY - 30);
          cursor.stunTimer = Math.max(cursor.stunTimer, 0.56);
          if (
            cursor.mode === 'grabCarry' ||
            cursor.mode === 'binGrabCarry' ||
            cursor.mode === 'distractedCarrySlam'
          ) {
            cursor.mode = 'stalk';
            cursor.modeTimer = 0;
          }
          banner.cursorHitCooldown = 0.28;
          banner.vx *= 0.78;
          events.hitCursor = true;
          events.impactX = cursor.x;
          events.impactY = cursor.y;
        }
      }

      // Check wall impacts (screen edges OR open window side walls) -> shatter into pieces
      let hitWallNormalX = 0;
      const impactVx = banner.vx;
      const speedMag = Math.hypot(banner.vx, banner.vy);
      if (Math.abs(banner.vx) >= 110 || speedMag >= 145) {
        if (banner.x - halfW <= 6 && banner.vx < 0) {
          hitWallNormalX = 1;
          banner.x = halfW + 6;
        } else if (banner.x + halfW >= world.width - 6 && banner.vx > 0) {
          hitWallNormalX = -1;
          banner.x = world.width - halfW - 6;
        } else {
          for (let i = world.windowOrder.length - 1; i >= 0; i--) {
            const appId = world.windowOrder[i];
            const app = world.apps.find((a) => a.id === appId);
            if (!app || app.status !== 'open' || app.animProgress < 0.75) continue;
            const r = app.currentRect;
            const overlapsY = banner.y + halfH > r.y + 8 && banner.y - halfH < r.y + r.height - 6;
            if (!overlapsY) continue;
            if (banner.insideWindowId === app.id) {
              if (banner.x - halfW <= r.x + 4 && banner.vx < 0) {
                hitWallNormalX = 1;
                banner.x = r.x + 4 + halfW;
                break;
              }
              if (banner.x + halfW >= r.x + r.width - 4 && banner.vx > 0) {
                hitWallNormalX = -1;
                banner.x = r.x + r.width - 4 - halfW;
                break;
              }
            } else {
              if (banner.vx > 0 && prevX + halfW <= r.x + 8 && banner.x + halfW >= r.x) {
                hitWallNormalX = -1;
                banner.x = r.x - halfW;
                break;
              }
              if (banner.vx < 0 && prevX - halfW >= r.x + r.width - 8 && banner.x - halfW <= r.x + r.width) {
                hitWallNormalX = 1;
                banner.x = r.x + r.width + halfW;
                break;
              }
            }
          }
        }
      }

      if (hitWallNormalX !== 0) {
        banner.status = 'broken';
        banner.grounded = false;
        banner.carrierId = null;
        banner.grabHoldTime = 0;
        banner.grabHoldSource = null;
        banner.pieces = spawnWarningBreakPieces(banner, hitWallNormalX, impactVx);
        events.shatteredBanner = true;
        events.impactX = banner.x;
        events.impactY = banner.y;
        return events;
      }

      clampWarningBannerToViewport(banner, world.width, world.height, world.taskbarHeight);

      if (banner.vy >= 0 && banner.y >= supportSurfaceY - 0.5) {
        banner.y = supportSurfaceY;
        banner.vy = 0;
        banner.vx *= 0.32;
        banner.grounded = true;
        banner.angle = 0;
        banner.insideWindowId = supportInsideWindow;
      }
    } else {
      banner.vx *= Math.pow(0.0008, dt);
      banner.x += banner.vx * dt;
      banner.angle *= Math.pow(0.001, dt);
      if (Math.abs(banner.y - supportSurfaceY) > 6) {
        banner.grounded = false;
      } else {
        banner.y = supportSurfaceY;
        banner.insideWindowId = supportInsideWindow;
      }
      clampWarningBannerToViewport(banner, world.width, world.height, world.taskbarHeight);
    }
    return events;
  }

  // Broken/shattered pieces falling and settling on ground/windows
  if (banner.status === 'broken') {
    stepWarningPiecesPhysics(world, banner, dt);
  }

  return events;
}

