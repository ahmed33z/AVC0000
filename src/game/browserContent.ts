import { spawnBrushSquareDissolve } from './dissolveEffect';
import {
  BrowserPageKind,
  BrowserProductBox,
  BrowserScrollbarState,
  BrowserTextLineEntry,
  BrowserWindowState,
  CursorEnemyState,
  DesktopWorld,
  DrawnCreatureState,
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

export function createDefaultWarningBannerState(version = 1, id = 0): WarningBannerState {
  return {
    id,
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
    stuckToWall: null,
    deliberatelyThrown: false,
    pinnedEnemy: null,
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
  attackThrowHeld?: boolean;
  attackThrowReleased?: boolean;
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
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.hasLetter &&
      !activeStickman.swordPickupReach?.active &&
      !activeStickman.brushPickupReach?.active &&
      !activeStickman.warningPickupReach?.active &&
      !activeStickman.letterPickupReach?.active &&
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
      const useAttackThrow = Boolean(ctrl.attackThrowHeld || ctrl.attackThrowReleased);
      if (ctrl.pressed && !brush.throwArmed) {
        brush.throwArmed = true;
        brush.throwHoldTime = 0;
      }
      if (useAttackThrow) {
        carrier.swordSwingTimer = 0;
        brush.throwArmed = true;
        brush.throwHoldTime = Math.max(brush.throwHoldTime, 0.18);
      }
      const holdingThrow = useAttackThrow ? Boolean(ctrl.attackThrowHeld) : ctrl.rawHeld;
      if (brush.throwArmed && holdingThrow) {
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
      } else if (brush.throwArmed && !holdingThrow) {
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

        const speed = aimed ? 650 : 590;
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

    // Re-pickable even mid-return via arm-reach grab
    const beingReachedMidReturn = actors.some(
      (a) =>
        a.brushPickupReach?.active &&
        !a.brushPickupReach.picked &&
        a.brushPickupReach.source === 'world'
    );
    if (
      ctrl.pressed &&
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.hasLetter &&
      !activeStickman.swordPickupReach?.active &&
      !activeStickman.brushPickupReach?.active &&
      !activeStickman.warningPickupReach?.active &&
      !activeStickman.letterPickupReach?.active &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      minStickmanDistToPoint(activeStickman, brush.x, brush.y) <= 68
    ) {
      activeStickman.facing = brush.x >= activeStickman.points.pelvis.x ? 1 : -1;
      activeStickman.brushPickupReach = {
        active: true,
        source: 'world',
        side: brush.x >= activeStickman.points.pelvis.x ? 'right' : 'left',
        targetX: brush.x,
        targetY: brush.y,
        elapsed: 0,
        duration: 0.16,
        picked: false,
      };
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

    const flySpeed = beingReachedMidReturn ? 120 : 760;
    brush.vx = (dx / dist) * flySpeed;
    brush.vy = (dy / dist) * flySpeed;
    brush.x += brush.vx * dt;
    brush.y += brush.vy * dt;
    brush.angle += (beingReachedMidReturn ? 2.5 : 10) * dt;
    brush.insideWindowId = 'browser';
    clampBrushToViewport(brush, world.width, world.height, world.taskbarHeight);
    return events;
  }

  // Dissolving via true self-slicing squares drifting at consistent wind angle
  if (brush.status === 'dissolving') {
    brush.dissolveTimer += dt;
    brush.y -= 26 * dt;
    clampBrushToViewport(brush, world.width, world.height, world.taskbarHeight);

    if (brush.dissolveTimer >= brush.dissolveDuration) {
      brush.status = 'dissolved';
    }
    return events;
  }

  // Thrown physics: falls under gravity, stays strictly inside viewport, lands on desktop ground
  if (brush.status === 'thrown') {
    brush.flightTime += dt;

    // Allow catching/picking up off the floor OR mid-air with arm-reach animation
    if (
      brush.flightTime >= 0.14 &&
      ctrl.pressed &&
      !activeStickman.hasBrush &&
      !activeStickman.hasWarningBanner &&
      !activeStickman.hasLetter &&
      !activeStickman.swordPickupReach?.active &&
      !activeStickman.brushPickupReach?.active &&
      !activeStickman.warningPickupReach?.active &&
      !activeStickman.letterPickupReach?.active &&
      activeStickman.hurtTimer <= 0 &&
      !activeStickman.cursorGrabbed &&
      minStickmanDistToPoint(activeStickman, brush.x, brush.y) <= 68
    ) {
      activeStickman.facing = brush.x >= activeStickman.points.pelvis.x ? 1 : -1;
      activeStickman.brushPickupReach = {
        active: true,
        source: 'world',
        side: brush.x >= activeStickman.points.pelvis.x ? 'right' : 'left',
        targetX: brush.x,
        targetY: brush.y,
        elapsed: 0,
        duration: brush.grounded ? 0.22 : 0.16,
        picked: false,
      };
      return events;
    }

    const floorY = world.height - world.taskbarHeight;
    const groundY = floorY - 5;

    if (!brush.grounded) {
      brush.vy += 1120 * dt;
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
          brush.dissolveDuration = 0.64;
          brush.dissolveParticleAcc = 0;
          spawnBrushSquareDissolve(world, {
            ...brush,
            scale: Math.max(1.05, brush.scale || 1.12),
          });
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
  const isTri = banner.carriedPart === 'triangle';
  const halfW = Math.min(worldWidth * 0.45, Math.max(isTri ? 14 : 24, banner.width * 0.5));
  const halfH = Math.min(worldHeight * 0.45, Math.max(14, banner.height * 0.5));
  const floorY = worldHeight - taskbarHeight;
  const pad = banner.stuckToWall ? 4 : 8;
  const minX = halfW + pad;
  const maxX = Math.max(minX, worldWidth - halfW - pad);
  const minY = halfH + pad;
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

export const WARNING_GRAB_HOLD_SEC = 0.18;
export const WARNING_PULL_DURATION_SEC = 0.46;
export const WARNING_LIFT_START_RATIO = 0.56;
export const WARNING_WORLD_PICKUP_DURATION_SEC = 0.34;
export const WARNING_WORLD_PICKUP_GRAB_RATIO = 0.44;
export const WARNING_TRIANGLE_PICKUP_DURATION_SEC = 0.22;
export const WARNING_TRIANGLE_PICKUP_GRAB_RATIO = 0.45;

export function getWarningDismissLocalRect(width: number, height: number): Rect {
  const isLarge = width >= 210 && height >= 48;
  const boxW = isLarge ? 42 : 34;
  const boxH = isLarge ? 13 : 10;
  const rightPad = isLarge ? 9 : 6;
  const bottomPad = isLarge ? 4 : 3;
  return {
    x: width * 0.5 - rightPad - boxW,
    y: height * 0.5 - bottomPad - boxH,
    width: boxW,
    height: boxH,
  };
}

export function getWarningBannerDismissWorldRect(
  banner: Pick<WarningBannerState, 'x' | 'y' | 'width' | 'height' | 'angle'>
): Rect {
  const local = getWarningDismissLocalRect(banner.width, banner.height);
  const lcx = local.x + local.width * 0.5;
  const lcy = local.y + local.height * 0.5;
  const cosA = Math.cos(banner.angle || 0);
  const sinA = Math.sin(banner.angle || 0);
  const wx = banner.x + lcx * cosA - lcy * sinA;
  const wy = banner.y + lcx * sinA + lcy * cosA;
  return {
    x: wx - local.width * 0.5,
    y: wy - local.height * 0.5,
    width: local.width,
    height: local.height,
  };
}

export function getWarningPieceDismissWorldRect(piece: WarningBannerPiece): Rect | null {
  if (!piece.hasDismissLabel) return null;
  const bw = piece.bannerWidth ?? 260;
  const bh = piece.bannerHeight ?? 60;
  const local = getWarningDismissLocalRect(bw, bh);
  const lcx = (piece.localBoxOffsetX ?? 0) + local.x + local.width * 0.5;
  const lcy = (piece.localBoxOffsetY ?? 0) + local.y + local.height * 0.5;
  const cosA = Math.cos(piece.angle || 0);
  const sinA = Math.sin(piece.angle || 0);
  const wx = piece.x + lcx * cosA - lcy * sinA;
  const wy = piece.y + lcx * sinA + lcy * cosA;
  return {
    x: wx - local.width * 0.5,
    y: wy - local.height * 0.5,
    width: local.width,
    height: local.height,
  };
}

export function getRotatedPieceExtents(piece: WarningBannerPiece): {
  minDx: number;
  maxDx: number;
  minDy: number;
  maxDy: number;
} {
  if (!piece.poly || piece.poly.length === 0) {
    const hw = piece.halfW ?? piece.size * 0.48;
    const hh = piece.halfH ?? piece.size * 0.48;
    return { minDx: -hw, maxDx: hw, minDy: -hh, maxDy: hh };
  }
  const cosA = Math.cos(piece.angle);
  const sinA = Math.sin(piece.angle);
  let minDx = Infinity;
  let maxDx = -Infinity;
  let minDy = Infinity;
  let maxDy = -Infinity;
  for (const v of piece.poly) {
    const rx = v.x * cosA - v.y * sinA;
    const ry = v.x * sinA + v.y * cosA;
    if (rx < minDx) minDx = rx;
    if (rx > maxDx) maxDx = rx;
    if (ry < minDy) minDy = ry;
    if (ry > maxDy) maxDy = ry;
  }
  return { minDx, maxDx, minDy, maxDy };
}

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
  const normalSpread = isTriangle ? 8 : Math.min(banner.width * 0.24, 18);
  let gripCenterX = banner.x;
  let gripSpread = normalSpread;

  const reach = carrier.warningPickupReach;
  if (!isTriangle && reach && reach.active && reach.picked && reach.source === 'dock') {
    const p = clamp(reach.elapsed / reach.duration, 0, 1);
    const liftT = clamp(
      (p - WARNING_LIFT_START_RATIO) / (1 - WARNING_LIFT_START_RATIO),
      0,
      1
    );
    const rawAdj = clamp((liftT - 0.30) / 0.70, 0, 1);
    const adjustCenter = rawAdj * rawAdj * (3 - 2 * rawAdj);
    const maxEdgeOff = Math.max(0, banner.width * 0.5 - 12);
    const gripOff = clamp(reach.gripLocalX ?? 0, -maxEdgeOff, maxEdgeOff);
    gripCenterX = banner.x + gripOff * (1 - adjustCenter);
    gripSpread = 8 + (normalSpread - 8) * adjustCenter;
  }

  const localGripY = banner.height * 0.5 - (isTriangle ? 4 : 3);
  const cosA = Math.cos(banner.angle || 0);
  const sinA = Math.sin(banner.angle || 0);
  const toWorld = (lx: number, ly: number) => ({
    x: banner.x + lx * cosA - ly * sinA,
    y: banner.y + lx * sinA + ly * cosA,
  });
  const lOffX = clamp(gripCenterX - banner.x - gripSpread, -banner.width * 0.5 + 4, banner.width * 0.5 - 4);
  const rOffX = clamp(gripCenterX - banner.x + gripSpread, -banner.width * 0.5 + 4, banner.width * 0.5 - 4);
  const gripL = toWorld(lOffX, localGripY);
  const gripR = toWorld(rOffX, localGripY);

  solveCarriedElbowAndLockHand(pts.neck, pts.lElbow, pts.lHand, gripL.x, gripL.y, -1);
  solveCarriedElbowAndLockHand(pts.neck, pts.rElbow, pts.rHand, gripR.x, gripR.y, 1);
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

export function isEntityOccludedByOtherWindow(
  world: DesktopWorld,
  windowId: WarningBannerState['insideWindowId'],
  px: number,
  py: number
): boolean {
  if (!windowId) return false;
  const idx = world.windowOrder.indexOf(windowId);
  if (idx < 0) return false;
  for (let i = idx + 1; i < world.windowOrder.length; i++) {
    const appId = world.windowOrder[i];
    const app = world.apps.find((a) => a.id === appId);
    if (!app || (app.status !== 'open' && app.status !== 'opening') || app.animProgress < 0.35) {
      continue;
    }
    const r = app.currentRect;
    if (px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height) {
      return true;
    }
  }
  return false;
}

function computePolygonCentroid(verts: Array<{ x: number; y: number }>): { x: number; y: number } {
  let signedArea = 0;
  let cx = 0;
  let cy = 0;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const p0 = verts[i];
    const p1 = verts[(i + 1) % n];
    const cross = p0.x * p1.y - p1.x * p0.y;
    signedArea += cross;
    cx += (p0.x + p1.x) * cross;
    cy += (p0.y + p1.y) * cross;
  }
  if (Math.abs(signedArea) < 1e-4) {
    let sx = 0;
    let sy = 0;
    for (const v of verts) {
      sx += v.x;
      sy += v.y;
    }
    return { x: sx / n, y: sy / n };
  }
  const inv = 1 / (3 * signedArea);
  return { x: cx * inv, y: cy * inv };
}

function spawnWarningBreakPieces(
  banner: WarningBannerState,
  wallNormalX: number,
  impactVx: number
): WarningBannerPiece[] {
  const pieces: WarningBannerPiece[] = [];
  const W = Math.max(40, banner.width);
  const H = Math.max(24, banner.height);
  const hw = W * 0.5;
  const hh = H * 0.5;
  const reboundSign = wallNormalX !== 0 ? wallNormalX : impactVx >= 0 ? -1 : 1;
  const baseSpeed = Math.max(70, Math.min(165, Math.abs(impactVx) * 0.28));

  // Partition the exact warning box [-hw, hw] x [-hh, hh] into 8 real non-overlapping polygonal chunks.
  // Cut 1 passes right through the white triangle region so an attached triangle splits naturally with the box.
  const x0 = -hw;
  const x1Top = -hw + W * 0.17;
  const x1Mid = -hw + W * 0.22;
  const x1Bot = -hw + W * 0.14;

  const x2Top = -hw + W * 0.43;
  const x2Mid = -hw + W * 0.38;
  const x2Bot = -hw + W * 0.45;

  const x3Top = -hw + W * 0.65;
  const x3Mid = -hw + W * 0.68;
  const x3Bot = -hw + W * 0.62;

  const x4 = hw;

  const ySplit0 = -hh * 0.12;
  const ySplit1 = hh * 0.16;
  const ySplit2 = -hh * 0.10;
  const ySplit3 = hh * 0.08;
  const ySplit4 = -hh * 0.08;

  const rawQuads: Array<Array<{ x: number; y: number }>> = [
    // Column 0 (leftmost, intersects triangle)
    [
      { x: x0, y: -hh },
      { x: x1Top, y: -hh },
      { x: x1Mid, y: ySplit1 },
      { x: x0, y: ySplit0 },
    ],
    [
      { x: x0, y: ySplit0 },
      { x: x1Mid, y: ySplit1 },
      { x: x1Bot, y: hh },
      { x: x0, y: hh },
    ],
    // Column 1 (right edge of triangle + start of WARNING)
    [
      { x: x1Top, y: -hh },
      { x: x2Top, y: -hh },
      { x: x2Mid, y: ySplit2 },
      { x: x1Mid, y: ySplit1 },
    ],
    [
      { x: x1Mid, y: ySplit1 },
      { x: x2Mid, y: ySplit2 },
      { x: x2Bot, y: hh },
      { x: x1Bot, y: hh },
    ],
    // Column 2 (middle text)
    [
      { x: x2Top, y: -hh },
      { x: x3Top, y: -hh },
      { x: x3Mid, y: ySplit3 },
      { x: x2Mid, y: ySplit2 },
    ],
    [
      { x: x2Mid, y: ySplit2 },
      { x: x3Mid, y: ySplit3 },
      { x: x3Bot, y: hh },
      { x: x2Bot, y: hh },
    ],
    // Column 3 (rightmost box section)
    [
      { x: x3Top, y: -hh },
      { x: x4, y: -hh },
      { x: x4, y: ySplit4 },
      { x: x3Mid, y: ySplit3 },
    ],
    [
      { x: x3Mid, y: ySplit3 },
      { x: x4, y: ySplit4 },
      { x: x4, y: hh },
      { x: x3Bot, y: hh },
    ],
  ];

  const cosA = Math.cos(banner.angle);
  const sinA = Math.sin(banner.angle);

  rawQuads.forEach((quad, i) => {
    const centroid = computePolygonCentroid(quad);
    const localPoly = quad.map((v) => ({ x: v.x - centroid.x, y: v.y - centroid.y }));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const v of localPoly) {
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
    const pieceHalfW = Math.max(6, (maxX - minX) * 0.5);
    const pieceHalfH = Math.max(6, (maxY - minY) * 0.5);
    const worldX = banner.x + centroid.x * cosA - centroid.y * sinA;
    const worldY = banner.y + centroid.x * sinA + centroid.y * cosA;
    const normX = centroid.x / hw;
    const normY = centroid.y / hh;
    const isTop = i % 2 === 0;
    const isTriangleZone = centroid.x < -hw + W * 0.25 && !banner.triangleDetached;

    pieces.push({
      x: worldX,
      y: worldY,
      vx:
        reboundSign * (baseSpeed * (0.45 + ((i * 29) % 7) * 0.08)) +
        normX * 48,
      vy: -95 + normY * 26 - (isTop ? 26 : 0),
      angle: banner.angle,
      rotVel: (isTop ? -1 : 1) * (1.85 + (i % 4) * 0.65) + reboundSign * 0.72,
      size: Math.max(pieceHalfW * 2, pieceHalfH * 2),
      halfW: pieceHalfW,
      halfH: pieceHalfH,
      grounded: false,
      insideWindowId: banner.insideWindowId,
      kind: isTriangleZone ? 'triangle' : isTop ? 'textChunk' : 'shard',
      poly: localPoly,
      localBoxOffsetX: -centroid.x,
      localBoxOffsetY: -centroid.y,
      bannerWidth: W,
      bannerHeight: H,
      triangleDetached: banner.triangleDetached,
      hasDismissLabel: i === 7,
    });
  });

  return pieces;
}

function stepWarningPiecesPhysics(
  world: DesktopWorld,
  banner: WarningBannerState,
  dt: number,
  actors: Stickman[]
): void {
  const floorY = world.height - world.taskbarHeight;
  const safeDt = Math.max(0.001, dt);

  for (const piece of banner.pieces) {
    const ext = getRotatedPieceExtents(piece);

    const resolveSupportSurface = (px: number, py: number, curMaxDy: number) => {
      let surfaceY = floorY - curMaxDy;
      let winId: typeof piece.insideWindowId = null;
      for (let i = world.windowOrder.length - 1; i >= 0; i--) {
        const appId = world.windowOrder[i];
        const app = world.apps.find((a) => a.id === appId);
        if (!app || app.status !== 'open' || app.animProgress < 0.75) continue;
        const r = app.currentRect;
        if (px >= r.x + 6 && px <= r.x + r.width - 6) {
          const topY = r.y - curMaxDy;
          const innerY = Math.min(floorY - curMaxDy, r.y + r.height - 4 - curMaxDy);
          if (py <= topY + 10 && topY < surfaceY) {
            surfaceY = topY;
            winId = null;
          } else if (py > r.y + 18 && py <= innerY + 10 && innerY < surfaceY) {
            surfaceY = innerY;
            winId = app.id;
          }
        }
      }
      return { surfaceY, winId };
    };

    const preSupport = resolveSupportSurface(piece.x, piece.y, ext.maxDy);

    if (!piece.grounded) {
      piece.vy += 760 * dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.angle += piece.rotVel * dt;

      const postRotExt = getRotatedPieceExtents(piece);
      const postSupport = resolveSupportSurface(piece.x, piece.y, postRotExt.maxDy);

      if (piece.x + postRotExt.minDx < 4) {
        piece.x = 4 - postRotExt.minDx;
        if (piece.vx < 0) piece.vx = Math.abs(piece.vx) * 0.35;
      } else if (piece.x + postRotExt.maxDx > world.width - 4) {
        piece.x = world.width - 4 - postRotExt.maxDx;
        if (piece.vx > 0) piece.vx = -Math.abs(piece.vx) * 0.35;
      }
      if (piece.y + postRotExt.minDy < 4) {
        piece.y = 4 - postRotExt.minDy;
        if (piece.vy < 0) piece.vy = Math.abs(piece.vy) * 0.35;
      }

      if (piece.vy >= 0 && piece.y >= postSupport.surfaceY - 0.5) {
        piece.y = postSupport.surfaceY;
        if (piece.vy > 280) {
          piece.vy = -piece.vy * 0.14;
          piece.vx *= 0.62;
          piece.rotVel *= 0.45;
        } else {
          piece.vy = 0;
          piece.vx *= 0.45;
          piece.rotVel = 0;
          piece.grounded = true;
          piece.insideWindowId = postSupport.winId;
        }
      }
    } else {
      piece.vx *= Math.pow(0.0005, dt);
      piece.x += piece.vx * dt;
      if (Math.abs(piece.y - preSupport.surfaceY) > 6) {
        piece.grounded = false;
      } else {
        piece.y = preSupport.surfaceY;
        piece.insideWindowId = preSupport.winId;
      }
    }

    // Physical interaction with active players: walking, running, dashing, or striking pushes/nudges pieces realistically
    const hitExt = getRotatedPieceExtents(piece);
    const minBx = piece.x + hitExt.minDx - 4;
    const maxBx = piece.x + hitExt.maxDx + 4;
    const minBy = piece.y + hitExt.minDy - 3;
    const maxBy = piece.y + hitExt.maxDy + 4;

    for (const actor of actors) {
      if (actor.eliminated || actor.trappedInBin) continue;
      if ((actor.insideWindowId ?? null) !== (piece.insideWindowId ?? null)) continue;

      const pts = actor.points;
      const actorVx = (pts.pelvis.x - pts.pelvis.prevX) / safeDt;
      const actorVy = (pts.pelvis.y - pts.pelvis.prevY) / safeDt;
      const isAttacking = actor.attackTimer > 0 || actor.swordSwingTimer > 0;
      const isDashing = actor.dashTimer > 0;
      if (Math.abs(actorVx) <= 20 && Math.abs(actorVy) <= 55 && !isAttacking && !isDashing) {
        continue;
      }

      const probes = isAttacking
        ? [pts.lFoot, pts.rFoot, pts.lKnee, pts.rKnee, pts.pelvis, pts.lHand, pts.rHand]
        : [pts.lFoot, pts.rFoot, pts.lKnee, pts.rKnee, pts.pelvis];

      const overlapsPiece = probes.some(
        (pt) => pt.x >= minBx && pt.x <= maxBx && pt.y >= minBy && pt.y <= maxBy
      );
      if (!overlapsPiece) continue;

      const pushDir =
        Math.abs(actorVx) > 20
          ? actorVx >= 0
            ? 1
            : -1
          : piece.x >= pts.pelvis.x
            ? 1
            : -1;
      const pushSpeed =
        isAttacking || isDashing
          ? 235
          : clamp(Math.abs(actorVx) * 0.85, 88, 225);

      if (piece.grounded || Math.sign(piece.vx) !== pushDir || Math.abs(piece.vx) < pushSpeed * 0.85) {
        piece.vx = pushDir * Math.max(Math.abs(piece.vx) * 0.5, pushSpeed);
        piece.x += pushDir * 2.8;
        if (piece.grounded || piece.vy > -32) {
          piece.vy = Math.min(piece.vy, -(46 + pushSpeed * 0.24));
        }
        piece.rotVel = pushDir * (2.6 + (pushSpeed / 140) * 2.1);
        piece.grounded = false;
      }
      break;
    }

    // Strict rotated-extents clamping every tick so no fragment edge ever crosses viewport or overlaps into the taskbar
    const finalExt = getRotatedPieceExtents(piece);
    const minPx = 4 - finalExt.minDx;
    const maxPx = Math.max(minPx, world.width - 4 - finalExt.maxDx);
    const minPy = 4 - finalExt.minDy;
    const maxPy = Math.max(minPy, floorY - finalExt.maxDy);
    if (piece.x < minPx) {
      piece.x = minPx;
      if (piece.vx < 0) piece.vx = 0;
    } else if (piece.x > maxPx) {
      piece.x = maxPx;
      if (piece.vx > 0) piece.vx = 0;
    }
    if (piece.y < minPy) {
      piece.y = minPy;
      if (piece.vy < 0) piece.vy = 0;
    } else if (piece.y > maxPy) {
      piece.y = maxPy;
      if (piece.vy > 0) piece.vy = 0;
    }
  }
}

function createWorldWarningEntity(
  world: DesktopWorld,
  part: 'banner' | 'triangle',
  x: number,
  y: number,
  width: number,
  height: number,
  carrier: Stickman,
  triangleDetached: boolean,
  rawHeld: boolean
): WarningBannerState {
  if (!world.warningEntities) {
    world.warningEntities = [];
  }
  if (!world.nextWarningEntityId) {
    world.nextWarningEntityId = 1;
  }
  const entity: WarningBannerState = {
    id: world.nextWarningEntityId++,
    status: 'carried',
    carrierId: carrier.id,
    carriedPart: part,
    triangleDetached,
    x,
    y,
    width: part === 'triangle' ? 32 : width,
    height: part === 'triangle' ? 30 : height,
    vx: 0,
    vy: 0,
    angle: 0,
    grounded: false,
    flightTime: 0,
    insideWindowId: carrier.insideWindowId,
    justPickedThisPress: rawHeld,
    grabHoldTime: 0,
    grabHoldSource: null,
    grabHoldPart: null,
    throwArmed: false,
    throwHoldTime: 0,
    throwDirX: carrier.facing,
    throwDirY: 0,
    cursorHitCooldown: 0,
    version: world.browser.warningBanner.version,
    pieces: [],
    stuckToWall: null,
    deliberatelyThrown: false,
    pinnedEnemy: null,
  };
  world.warningEntities.push(entity);
  // Keep total world warning entities bounded by trimming oldest broken fragments first
  while (world.warningEntities.length > 16) {
    const brokenIdx = world.warningEntities.findIndex((w) => w.status === 'broken');
    if (brokenIdx >= 0) {
      world.warningEntities.splice(brokenIdx, 1);
    } else {
      const nonCarriedIdx = world.warningEntities.findIndex((w) => w.status !== 'carried');
      if (nonCarriedIdx >= 0) {
        world.warningEntities.splice(nonCarriedIdx, 1);
      } else {
        break;
      }
    }
  }
  return entity;
}

function releasePinnedEnemyFromTriangle(
  world: DesktopWorld,
  creatures: DrawnCreatureState[] | undefined,
  banner: WarningBannerState
): void {
  const pinned = banner.pinnedEnemy;
  if (!pinned) return;
  if (pinned.kind === 'creature' && creatures) {
    const c = creatures.find((item) => item.id === pinned.creatureId);
    if (c && c.pinnedByTriangleId === banner.id) {
      c.pinnedByTriangleId = null;
      c.grounded = false;
      c.standingSurface = null;
      c.attackCooldown = Math.max(c.attackCooldown, 0.75);
      c.hitFlash = Math.max(c.hitFlash, 0.55);
      for (const pt of c.points) {
        pt.prevX = pt.x;
        pt.prevY = pt.y;
      }
    }
  } else if (pinned.kind === 'virus') {
    if (world.virus.active && world.virus.pinnedByTriangleId === banner.id) {
      world.virus.pinnedByTriangleId = null;
      world.virus.grounded = false;
      world.virus.vx = 0;
      world.virus.vy = 0;
      world.virus.glitchTimer = Math.max(world.virus.glitchTimer, 0.65);
    }
  }
  banner.pinnedEnemy = null;
}

function syncPinnedEnemyToTriangle(
  world: DesktopWorld,
  creatures: DrawnCreatureState[] | undefined,
  banner: WarningBannerState
): void {
  const pinned = banner.pinnedEnemy;
  if (!pinned) return;

  const floorY = world.height - world.taskbarHeight;
  let anchorX = banner.x;
  let anchorY = banner.y;
  if (banner.stuckToWall === 'left') anchorX = banner.x + 12;
  else if (banner.stuckToWall === 'right') anchorX = banner.x - 12;
  else if (banner.stuckToWall === 'top') anchorY = banner.y + 18;
  else if (banner.stuckToWall === 'bottom') anchorY = banner.y - 18;

  if (pinned.kind === 'creature') {
    const c = creatures?.find((item) => item.id === pinned.creatureId && item.status === 'active');
    if (!c) {
      banner.pinnedEnemy = null;
      return;
    }
    c.pinnedByTriangleId = banner.id;
    c.grounded = false;
    c.standingSurface = null;
    c.insideWindowId = null;
    c.ledgeClimbTimer = 0;

    const tx = clamp(anchorX, 22, Math.max(22, world.width - 22));
    const ty = clamp(anchorY, 44, Math.max(44, floorY - 36));
    const core = c.points[0];
    if (core) {
      const dx = tx - core.x;
      const dy = ty - core.y;
      for (const pt of c.points) {
        pt.x += dx;
        pt.y += dy;
        pt.prevX = pt.x;
        pt.prevY = pt.y;
      }
    }
  } else if (pinned.kind === 'virus') {
    if (!world.virus.active) {
      banner.pinnedEnemy = null;
      return;
    }
    world.virus.pinnedByTriangleId = banner.id;
    world.virus.grounded = false;
    world.virus.vx = 0;
    world.virus.vy = 0;
    world.virus.insideWindowId = null;
    const vx = clamp(anchorX, 22, Math.max(22, world.width - 22));
    const vyBottom = clamp(anchorY + 26, 46, Math.max(46, floorY - 4));
    world.virus.x = vx;
    world.virus.y = vyBottom;
    world.virus.prevX = vx;
    world.virus.prevY = vyBottom;
  }
}

export function stepWarningBannerPhysics(
  world: DesktopWorld,
  actors: Stickman[],
  activeStickman: Stickman,
  ctrl: BrushControlInput,
  isDockVisibleAndUnoccluded: boolean,
  dt: number,
  cursor?: CursorEnemyState,
  creatures?: DrawnCreatureState[]
): WarningBannerStepEvents {
  const events: WarningBannerStepEvents = {
    pickedUpBanner: false,
    threwBanner: false,
    shatteredBanner: false,
    hitCursor: false,
    impactX: 0,
    impactY: 0,
  };

  if (!world.warningEntities) {
    world.warningEntities = [];
  }

  const bState = world.browser;
  const dock = bState.warningBanner;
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
  const dockW = warnR.width > 20 ? warnR.width : dock.width || 260;
  const dockH = warnR.height > 16 ? warnR.height : dock.height || 60;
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

  dock.pullVisualX = 0;
  dock.pullVisualY = 0;
  dock.pullVisualAngle = 0;
  for (const entity of world.warningEntities) {
    entity.pullVisualX = 0;
    entity.pullVisualY = 0;
    entity.pullVisualAngle = 0;
  }

  // Sync docked overlay coords when docked inside Amazing Store
  if (dock.status === 'docked') {
    dock.x = dockCx;
    dock.y = dockCy;
    dock.width = dockW;
    dock.height = dockH;
    dock.vx = 0;
    dock.vy = 0;
    dock.angle = 0;
    dock.grounded = false;
    dock.insideWindowId = 'browser';
    dock.carrierId = null;
  }

  // Cancel stale dock-only reach if browser refreshed mid-pull (world pickups persist across refresh!)
  for (const st of actors) {
    if (
      st.warningPickupReach &&
      st.warningPickupReach.source === 'dock' &&
      st.warningPickupReach.bannerVersion !== dock.version
    ) {
      st.warningPickupReach = null;
    }
  }

  // Complete ongoing arm-reach / pull-and-lift animation for Warning Box or Triangle
  if (
    !activeStickman.hasWarningBanner &&
    activeStickman.warningPickupReach &&
    activeStickman.warningPickupReach.active
  ) {
    const reach = activeStickman.warningPickupReach;
    if (reach.part === 'triangle') {
      const canBase =
        !activeStickman.hasBrush &&
        activeStickman.hurtTimer <= 0 &&
        !activeStickman.cursorGrabbed &&
        !activeStickman.eliminated &&
        !activeStickman.trappedInBin;

      if (reach.extractFromBanner) {
        const srcWorldBanner =
          reach.source === 'world'
            ? world.warningEntities.find(
                (e) =>
                  e.id === reach.targetEntityId &&
                  e.status === 'thrown' &&
                  e.carriedPart === 'banner' &&
                  !e.triangleDetached
              )
            : undefined;
        const dockTriAvailable =
          reach.source === 'dock' &&
          onContentPage &&
          dock.status === 'docked' &&
          !dock.triangleDetached &&
          reach.bannerVersion === dock.version;
        if (!canBase || (!dockTriAvailable && !srcWorldBanner)) {
          activeStickman.warningPickupReach = null;
        } else {
          const srcRect: Rect = dockTriAvailable
            ? warnR
            : {
                x: srcWorldBanner!.x - srcWorldBanner!.width * 0.5,
                y: srcWorldBanner!.y - srcWorldBanner!.height * 0.5,
                width: srcWorldBanner!.width,
                height: srcWorldBanner!.height,
              };
          const triT = getWarningTriangleTarget(srcRect);
          reach.targetX = triT.x;
          reach.targetY = triT.y;

          if (!reach.picked && reach.elapsed >= reach.duration * WARNING_TRIANGLE_PICKUP_GRAB_RATIO) {
            reach.picked = true;
            reach.startBoxX = triT.x;
            reach.startBoxY = triT.y;
            if (dockTriAvailable) {
              dock.triangleDetached = true;
              dock.grabHoldTime = 0;
              dock.grabHoldSource = null;
            } else if (srcWorldBanner) {
              srcWorldBanner.triangleDetached = true;
              srcWorldBanner.grabHoldTime = 0;
              srcWorldBanner.grabHoldSource = null;
            }
            const triEntity = createWorldWarningEntity(
              world,
              'triangle',
              triT.x,
              triT.y,
              32,
              30,
              activeStickman,
              false,
              Boolean(ctrl.rawHeld)
            );
            activeStickman.hasWarningBanner = true;
            activeStickman.carriedWarningId = triEntity.id;
            activeStickman.warningThrowAiming = false;
            events.pickedUpBanner = true;
            events.impactX = triT.x;
            events.impactY = triT.y;
          }
        }
      } else {
        const targetTri = world.warningEntities.find(
          (e) =>
            e.id === reach.targetEntityId &&
            e.status === 'thrown' &&
            e.carriedPart === 'triangle'
        );
        if (!canBase || !targetTri) {
          activeStickman.warningPickupReach = null;
        } else {
          reach.targetX = targetTri.x;
          reach.targetY = targetTri.y;
          if (!reach.picked && reach.elapsed >= reach.duration * WARNING_TRIANGLE_PICKUP_GRAB_RATIO) {
            reach.picked = true;
            reach.startBoxX = targetTri.x;
            reach.startBoxY = targetTri.y;
            releasePinnedEnemyFromTriangle(world, creatures, targetTri);
            targetTri.stuckToWall = null;
            targetTri.deliberatelyThrown = false;
            targetTri.status = 'carried';
            targetTri.carrierId = activeStickman.id;
            targetTri.grounded = false;
            targetTri.vx = 0;
            targetTri.vy = 0;
            targetTri.angle = 0;
            targetTri.justPickedThisPress = Boolean(ctrl.rawHeld);
            targetTri.throwArmed = false;
            targetTri.throwHoldTime = 0;
            targetTri.insideWindowId = activeStickman.insideWindowId;
            activeStickman.hasWarningBanner = true;
            activeStickman.carriedWarningId = targetTri.id;
            activeStickman.warningThrowAiming = false;
            events.pickedUpBanner = true;
            events.impactX = targetTri.x;
            events.impactY = targetTri.y;
          }
        }
      }
    } else {
      const targetWorldBanner =
        reach.source === 'world'
          ? world.warningEntities.find(
              (e) =>
                e.id === reach.targetEntityId &&
                e.status === 'thrown' &&
                e.carriedPart === 'banner'
            )
          : undefined;
      const dockAvailable =
        reach.source === 'dock' &&
        onContentPage &&
        dock.status === 'docked' &&
        reach.bannerVersion === dock.version;
      const canFinish =
        !activeStickman.hasBrush &&
        activeStickman.hurtTimer <= 0 &&
        !activeStickman.cursorGrabbed &&
        !activeStickman.eliminated &&
        !activeStickman.trappedInBin &&
        (dockAvailable || Boolean(targetWorldBanner));

      if (!canFinish) {
        activeStickman.warningPickupReach = null;
      } else {
        if (reach.source === 'dock') {
          const maxEdgeOff = Math.max(0, dockW * 0.5 - 14);
          const gripOff = clamp(reach.gripLocalX ?? 0, -maxEdgeOff, maxEdgeOff);
          reach.targetX = dockCx + gripOff;
          reach.targetY = dockCy;
        } else if (targetWorldBanner) {
          reach.targetX = clamp(
            activeStickman.points.pelvis.x,
            targetWorldBanner.x - targetWorldBanner.width * 0.35,
            targetWorldBanner.x + targetWorldBanner.width * 0.35
          );
          reach.targetY = targetWorldBanner.y;
        }

        const grabRatio =
          reach.source === 'world' ? WARNING_WORLD_PICKUP_GRAB_RATIO : WARNING_LIFT_START_RATIO;

        if (!reach.picked && reach.source === 'dock') {
          const pullBuild = clamp(reach.elapsed / (reach.duration * grabRatio), 0, 1);
          const tugEnv = Math.sin(pullBuild * Math.PI * 0.85);
          const dxStick = activeStickman.points.pelvis.x - reach.targetX;
          const pullDir = Math.abs(dxStick) > 4 ? (dxStick >= 0 ? 1 : -1) : -activeStickman.facing;
          const rattle = Math.sin(reach.elapsed * 52) * 1.1 * tugEnv;
          dock.pullVisualX = pullDir * (2.6 * tugEnv) + rattle * 0.6;
          dock.pullVisualY = -1.6 * tugEnv;
          dock.pullVisualAngle = pullDir * 0.032 * tugEnv + rattle * 0.008;
        }

        if (!reach.picked && reach.elapsed >= reach.duration * grabRatio) {
          reach.picked = true;
          dock.pullVisualX = 0;
          dock.pullVisualY = 0;
          dock.pullVisualAngle = 0;
          if (targetWorldBanner) {
            targetWorldBanner.pullVisualX = 0;
            targetWorldBanner.pullVisualY = 0;
            targetWorldBanner.pullVisualAngle = 0;
          }
          if (reach.source === 'dock') {
            reach.startBoxX = dockCx;
            reach.startBoxY = dockCy;
            const entity = createWorldWarningEntity(
              world,
              'banner',
              dockCx,
              dockCy,
              dockW,
              dockH,
              activeStickman,
              dock.triangleDetached,
              Boolean(ctrl.rawHeld)
            );
            dock.status = 'detached';
            dock.grabHoldTime = 0;
            dock.grabHoldSource = null;
            dock.grabHoldPart = null;
            activeStickman.hasWarningBanner = true;
            activeStickman.carriedWarningId = entity.id;
            activeStickman.warningThrowAiming = false;
            events.pickedUpBanner = true;
            events.impactX = dockCx;
            events.impactY = dockCy;
          } else if (targetWorldBanner) {
            reach.startBoxX = targetWorldBanner.x;
            reach.startBoxY = targetWorldBanner.y;
            targetWorldBanner.status = 'carried';
            targetWorldBanner.carrierId = activeStickman.id;
            targetWorldBanner.grounded = false;
            targetWorldBanner.deliberatelyThrown = false;
            targetWorldBanner.vx = 0;
            targetWorldBanner.vy = 0;
            targetWorldBanner.angle = 0;
            targetWorldBanner.pieces = [];
            targetWorldBanner.justPickedThisPress = Boolean(ctrl.rawHeld);
            targetWorldBanner.grabHoldTime = 0;
            targetWorldBanner.grabHoldSource = null;
            targetWorldBanner.grabHoldPart = null;
            targetWorldBanner.throwArmed = false;
            targetWorldBanner.throwHoldTime = 0;
            targetWorldBanner.insideWindowId = activeStickman.insideWindowId;
            activeStickman.hasWarningBanner = true;
            activeStickman.carriedWarningId = targetWorldBanner.id;
            activeStickman.warningThrowAiming = false;
            events.pickedUpBanner = true;
            events.impactX = targetWorldBanner.x;
            events.impactY = targetWorldBanner.y;
          }
        }
      }
    }
  }

  // Check if activeStickman is free to start grabbing a triangle/world banner (with arm-reach) or docked browser warning box (hold -> pull -> edge-to-hand lift)
  const stickmanCanGrab =
    !activeStickman.hasBrush &&
    !activeStickman.hasWarningBanner &&
    !activeStickman.swordPickupReach?.active &&
    !activeStickman.brushPickupReach?.active &&
    !activeStickman.warningPickupReach?.active &&
    activeStickman.hurtTimer <= 0 &&
    !activeStickman.cursorGrabbed &&
    !activeStickman.eliminated &&
    !activeStickman.trappedInBin;

  const dockReady =
    dock.status === 'docked' &&
    onContentPage &&
    getBrowserLoadProgress(bState) >= 0.84 &&
    warnR.width > 20 &&
    warnR.height > 16 &&
    isDockVisibleAndUnoccluded;

  let grabbedThisFrame = false;

  if (stickmanCanGrab && ctrl.pressed) {
    // 1. Hand-reach grab on any loose/wall-stuck/airborne world triangle entity
    for (let i = world.warningEntities.length - 1; i >= 0; i--) {
      const entity = world.warningEntities[i];
      if (entity.status !== 'thrown' || entity.carriedPart !== 'triangle') continue;
      if (entity.flightTime < 0.14 && !entity.stuckToWall) continue;
      if (
        entity.insideWindowId &&
        activeStickman.insideWindowId !== entity.insideWindowId &&
        isEntityOccludedByOtherWindow(world, entity.insideWindowId, entity.x, entity.y)
      ) {
        continue;
      }
      const triRect: Rect = {
        x: entity.x - entity.width * 0.5,
        y: entity.y - entity.height * 0.5,
        width: entity.width,
        height: entity.height,
      };
      if (minStickmanDistToRect(activeStickman, triRect) <= 52) {
        const reachDir =
          Math.abs(entity.x - activeStickman.points.pelvis.x) > 3
            ? entity.x >= activeStickman.points.pelvis.x
              ? 1
              : -1
            : activeStickman.facing;
        activeStickman.facing = reachDir;
        activeStickman.warningPickupReach = {
          active: true,
          source: 'world',
          part: 'triangle',
          side: reachDir === 1 ? 'right' : 'left',
          targetX: entity.x,
          targetY: entity.y,
          elapsed: 0,
          duration: WARNING_TRIANGLE_PICKUP_DURATION_SEC,
          picked: false,
          bannerVersion: dock.version,
          targetEntityId: entity.id,
        };
        grabbedThisFrame = true;
        break;
      }
    }

    // 2. Hand-reach grab on attached triangle of a grounded world warning box
    if (!grabbedThisFrame) {
      for (let i = world.warningEntities.length - 1; i >= 0; i--) {
        const entity = world.warningEntities[i];
        if (
          entity.status !== 'thrown' ||
          entity.carriedPart !== 'banner' ||
          entity.triangleDetached ||
          !entity.grounded
        ) {
          continue;
        }
        if (
          entity.insideWindowId &&
          activeStickman.insideWindowId !== entity.insideWindowId &&
          isEntityOccludedByOtherWindow(world, entity.insideWindowId, entity.x, entity.y)
        ) {
          continue;
        }
        const worldRect: Rect = {
          x: entity.x - entity.width * 0.5,
          y: entity.y - entity.height * 0.5,
          width: entity.width,
          height: entity.height,
        };
        const triT = getWarningTriangleTarget(worldRect);
        if (
          activeStickman.points.pelvis.x <= triT.zoneRightX &&
          minStickmanDistToRect(activeStickman, worldRect) <= 44
        ) {
          const reachDir = triT.x >= activeStickman.points.pelvis.x ? 1 : -1;
          activeStickman.facing = reachDir;
          activeStickman.warningPickupReach = {
            active: true,
            source: 'world',
            part: 'triangle',
            extractFromBanner: true,
            side: reachDir === 1 ? 'right' : 'left',
            targetX: triT.x,
            targetY: triT.y,
            elapsed: 0,
            duration: WARNING_TRIANGLE_PICKUP_DURATION_SEC,
            picked: false,
            bannerVersion: dock.version,
            targetEntityId: entity.id,
          };
          grabbedThisFrame = true;
          break;
        }
      }
    }

    // 3. Hand-reach grab on attached triangle of the docked Browser warning box
    if (!grabbedThisFrame && dockReady && !dock.triangleDetached) {
      const triT = getWarningTriangleTarget(warnR);
      if (
        activeStickman.points.pelvis.x <= triT.zoneRightX &&
        minStickmanDistToRect(activeStickman, warnR) <= 44
      ) {
        const reachDir = triT.x >= activeStickman.points.pelvis.x ? 1 : -1;
        activeStickman.facing = reachDir;
        activeStickman.warningPickupReach = {
          active: true,
          source: 'dock',
          part: 'triangle',
          extractFromBanner: true,
          side: reachDir === 1 ? 'right' : 'left',
          targetX: triT.x,
          targetY: triT.y,
          elapsed: 0,
          duration: WARNING_TRIANGLE_PICKUP_DURATION_SEC,
          picked: false,
          bannerVersion: dock.version,
        };
        grabbedThisFrame = true;
      }
    }

    // 4. Subsequent pickup of a loose/grounded/mid-air world warning box via arm-reach (crouch when grounded)
    if (!grabbedThisFrame) {
      for (let i = world.warningEntities.length - 1; i >= 0; i--) {
        const entity = world.warningEntities[i];
        if (entity.status !== 'thrown' || entity.carriedPart !== 'banner') continue;
        if (entity.flightTime < 0.14) continue;
        if (
          entity.insideWindowId &&
          activeStickman.insideWindowId !== entity.insideWindowId &&
          isEntityOccludedByOtherWindow(world, entity.insideWindowId, entity.x, entity.y)
        ) {
          continue;
        }
        const worldRect: Rect = {
          x: entity.x - entity.width * 0.5,
          y: entity.y - entity.height * 0.5,
          width: entity.width,
          height: entity.height,
        };
        if (minStickmanDistToRect(activeStickman, worldRect) <= 46) {
          if (Math.abs(entity.x - activeStickman.points.pelvis.x) > 4) {
            activeStickman.facing = entity.x >= activeStickman.points.pelvis.x ? 1 : -1;
          }
          const targetX = clamp(
            activeStickman.points.pelvis.x,
            entity.x - entity.width * 0.35,
            entity.x + entity.width * 0.35
          );
          const side: 'left' | 'right' =
            Math.abs(targetX - activeStickman.points.pelvis.x) > 4
              ? targetX >= activeStickman.points.pelvis.x
                ? 'right'
                : 'left'
              : activeStickman.facing === 1
                ? 'right'
                : 'left';
          activeStickman.warningPickupReach = {
            active: true,
            source: 'world',
            part: 'banner',
            side,
            targetX,
            targetY: entity.y,
            elapsed: 0,
            duration: entity.grounded ? WARNING_WORLD_PICKUP_DURATION_SEC : 0.18,
            picked: false,
            bannerVersion: dock.version,
            targetEntityId: entity.id,
          };
          grabbedThisFrame = true;
          break;
        }
      }
    }
  }

  // Hold-threshold -> Stationary Pull & Lean Back -> Edge-to-Hand Lift ONLY on first extraction from Browser dock
  let holdingDock = false;

  if (!grabbedThisFrame && stickmanCanGrab && ctrl.rawHeld) {
    if (
      dockReady &&
      minStickmanDistToRect(activeStickman, warnR) <= 44 &&
      (ctrl.pressed || dock.grabHoldSource === 'dock')
    ) {
      holdingDock = true;
      dock.grabHoldSource = 'dock';
      dock.grabHoldTime += dt;
      if (dock.grabHoldTime >= WARNING_GRAB_HOLD_SEC) {
        const stickX = activeStickman.points.pelvis.x;
        const targetX = clamp(stickX, warnR.x + 14, warnR.x + warnR.width - 14);
        const maxEdgeOff = Math.max(0, dockW * 0.5 - 14);
        const gripLocalX = clamp(targetX - dockCx, -maxEdgeOff, maxEdgeOff);
        dock.grabHoldTime = 0;
        dock.grabHoldSource = null;
        dock.grabHoldPart = null;
        if (Math.abs(targetX - stickX) > 4) {
          activeStickman.facing = targetX >= stickX ? 1 : -1;
        }
        const side: 'left' | 'right' =
          Math.abs(targetX - stickX) > 4
            ? targetX >= stickX
              ? 'right'
              : 'left'
            : activeStickman.facing === 1
              ? 'right'
              : 'left';
        activeStickman.warningPickupReach = {
          active: true,
          source: 'dock',
          part: 'banner',
          side,
          targetX,
          targetY: dockCy,
          elapsed: 0,
          duration: WARNING_PULL_DURATION_SEC,
          picked: false,
          bannerVersion: dock.version,
          gripLocalX,
        };
      }
    }
  }

  // Clear unused grab hold timers
  if (!holdingDock) {
    dock.grabHoldTime = 0;
    dock.grabHoldSource = null;
    dock.grabHoldPart = null;
  }
  for (const entity of world.warningEntities) {
    entity.grabHoldTime = 0;
    entity.grabHoldSource = null;
  }

  // Step every decoupled world warning entity
  for (const banner of world.warningEntities) {
    if (banner.cursorHitCooldown > 0) {
      banner.cursorHitCooldown = Math.max(0, banner.cursorHitCooldown - dt);
    }

    if (banner.status === 'carried') {
      const carrier = actors.find((st) => st.id === banner.carrierId);
      if (
        !carrier ||
        carrier.eliminated ||
        carrier.trappedInBin ||
        !carrier.hasWarningBanner ||
        (carrier.carriedWarningId != null && carrier.carriedWarningId !== banner.id) ||
        carrier.hurtTimer > 0 ||
        carrier.cursorGrabbed
      ) {
        if (carrier && (carrier.carriedWarningId == null || carrier.carriedWarningId === banner.id)) {
          carrier.hasWarningBanner = false;
          carrier.carriedWarningId = null;
          carrier.warningThrowAiming = false;
        }
        banner.status = 'thrown';
        banner.deliberatelyThrown = false;
        banner.carrierId = null;
        banner.grounded = false;
        banner.flightTime = 0;
        banner.insideWindowId = null;
        banner.stuckToWall = null;
        banner.pinnedEnemy = null;
        banner.vx = (carrier?.facing ?? 1) * 95;
        banner.vy = -60;
        banner.throwDirX = carrier?.facing ?? 1;
        banner.throwDirY = 0;
        banner.justPickedThisPress = false;
        banner.throwArmed = false;
        continue;
      }

      const isTriangle = banner.carriedPart === 'triangle';
      const targetX = carrier.points.head.x + carrier.facing * (isTriangle ? 2 : 3);
      const targetY = carrier.points.head.y - banner.height * 0.5 - (isTriangle ? 4 : 5);

      let edgeLiftTilt = 0;
      const reach = carrier.warningPickupReach;
      let swingOffsetX = 0;
      let swingOffsetY = 0;
      let swingAngle = 0;
      if (carrier.attackTimer > 0 && !carrier.warningThrowAiming) {
        const ap = 1 - clamp(carrier.attackTimer / 0.26, 0, 1);
        const arc = Math.sin(clamp((ap - 0.1) / 0.78, 0, 1) * Math.PI);
        swingOffsetX = carrier.facing * (arc * 22);
        swingOffsetY = arc * 15;
        swingAngle = carrier.facing * arc * 0.55;
      }

      if (
        reach &&
        reach.active &&
        reach.picked &&
        reach.startBoxX != null &&
        reach.startBoxY != null
      ) {
        const p = clamp(reach.elapsed / reach.duration, 0, 1);
        if (reach.source === 'dock' && reach.part !== 'triangle') {
          const liftT = clamp(
            (p - WARNING_LIFT_START_RATIO) / (1 - WARNING_LIFT_START_RATIO),
            0,
            1
          );
          const easeLift = 1 - Math.pow(1 - liftT, 2);
          const rawAdj = clamp((liftT - 0.30) / 0.70, 0, 1);
          const adjustCenter = rawAdj * rawAdj * (3 - 2 * rawAdj);
          const maxEdgeOff = Math.max(0, banner.width * 0.5 - 12);
          const gripOff = clamp(reach.gripLocalX ?? 0, -maxEdgeOff, maxEdgeOff);
          const desiredX = targetX - gripOff * (1 - adjustCenter);
          banner.x = reach.startBoxX + (desiredX - reach.startBoxX) * easeLift;
          banner.y = reach.startBoxY + (targetY - reach.startBoxY) * easeLift;
          edgeLiftTilt =
            -(gripOff / Math.max(20, banner.width * 0.5)) *
            0.22 *
            (1 - adjustCenter) *
            Math.min(1, liftT * 3);
        } else {
          const grabR =
            reach.part === 'triangle'
              ? WARNING_TRIANGLE_PICKUP_GRAB_RATIO
              : WARNING_WORLD_PICKUP_GRAB_RATIO;
          const liftT = clamp((p - grabR) / Math.max(0.01, 1 - grabR), 0, 1);
          const easeLift = liftT * liftT * (3 - 2 * liftT);
          banner.x = reach.startBoxX + (targetX - reach.startBoxX) * easeLift;
          banner.y = reach.startBoxY + (targetY - reach.startBoxY) * easeLift;
        }
      } else {
        banner.x = targetX + swingOffsetX;
        banner.y = targetY + swingOffsetY;
      }

      banner.vx = 0;
      banner.vy = 0;
      const pelvisVx = carrier.points.pelvis.x - carrier.points.pelvis.prevX;
      const targetCarryAngle =
        carrier.attackTimer > 0 && !carrier.warningThrowAiming
          ? swingAngle
          : carrier.warningThrowAiming
            ? (carrier.warningThrowAimX ?? carrier.facing) * -0.14
            : clamp(pelvisVx * 0.018, -0.08, 0.08) + edgeLiftTilt;
      banner.angle += (targetCarryAngle - banner.angle) * Math.min(1, dt * (carrier.attackTimer > 0 ? 28 : 16));
      banner.insideWindowId = carrier.insideWindowId;
      clampWarningBannerToViewport(banner, world.width, world.height, world.taskbarHeight);
      lockHandsToCarriedWarningBanner(carrier, banner);

      if (banner.justPickedThisPress) {
        if (!ctrl.rawHeld) {
          banner.justPickedThisPress = false;
        }
        continue;
      }

      const canControl =
        carrier === activeStickman && carrier.hurtTimer <= 0 && !carrier.cursorGrabbed;
      if (canControl) {
        const useAttackThrow = Boolean(ctrl.attackThrowHeld || ctrl.attackThrowReleased);
        if (ctrl.pressed && !banner.throwArmed) {
          banner.throwArmed = true;
          banner.throwHoldTime = 0;
        }
        if (useAttackThrow) {
          carrier.swordSwingTimer = 0;
          banner.throwArmed = true;
          banner.throwHoldTime = Math.max(banner.throwHoldTime, 0.18);
        }
        const holdingThrow = useAttackThrow ? Boolean(ctrl.attackThrowHeld) : ctrl.rawHeld;
        if (banner.throwArmed && holdingThrow) {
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
        } else if (banner.throwArmed && !holdingThrow) {
          const aimed = banner.throwHoldTime >= 0.16;
          let dirX: number = carrier.facing * 0.96;
          let dirY = isTriangle ? -0.18 : -0.25;
          if (aimed) {
            const ax = carrier.warningThrowAimX ?? carrier.facing;
            const ay = carrier.warningThrowAimY ?? -0.22;
            const mag = Math.hypot(ax, ay) || 1;
            dirX = ax / mag;
            dirY = ay / mag;
          } else {
            const mag = Math.hypot(dirX, dirY) || 1;
            dirX /= mag;
            dirY /= mag;
          }

          const speed = isTriangle ? (aimed ? 1480 : 1280) : aimed ? 1360 : 780;
          banner.vx = dirX * speed;
          banner.vy = dirY * speed;
          banner.throwDirX = dirX;
          banner.throwDirY = dirY;
          banner.angle = isTriangle ? Math.atan2(banner.vy, banner.vx) + Math.PI * 0.5 : dirX * 0.18;
          banner.grounded = false;
          banner.flightTime = 0;
          // While thrown/airborne, ignore ALL open window boundaries (desktop layer, screen-edge-only collisions)
          banner.insideWindowId = null;
          banner.stuckToWall = null;
          banner.pinnedEnemy = null;
          banner.deliberatelyThrown = true;
          banner.status = 'thrown';
          banner.carrierId = null;
          banner.throwArmed = false;
          banner.throwHoldTime = 0;
          carrier.hasWarningBanner = false;
          carrier.carriedWarningId = null;
          carrier.warningThrowAiming = false;
          carrier.warningThrowAimX = dirX;
          carrier.warningThrowAimY = dirY;
          carrier.warningThrowAnimTimer = 0.22;
          carrier.warningPickupReach = null;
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
      continue;
    }

    if (banner.status === 'thrown') {
      banner.flightTime += dt;
      banner.insideWindowId = null;

      // Firmly embedded in a screen edge/wall until picked back up by the player
      if (banner.stuckToWall) {
        banner.vx = 0;
        banner.vy = 0;
        banner.grounded = false;
        syncPinnedEnemyToTriangle(world, creatures, banner);
        continue;
      }

      const halfW = banner.width * 0.5;
      const halfH = banner.height * 0.5;
      const floorY = world.height - world.taskbarHeight;
      const groundCenterY = floorY - halfH;

      // Ignore ALL open window boundaries while thrown: collide strictly with outer screen edges & taskbar top
      const supportSurfaceY = groundCenterY;

      const isDeliberate =
        banner.deliberatelyThrown === true ||
        (banner.deliberatelyThrown === undefined &&
          (Math.hypot(banner.throwDirX, banner.throwDirY) > 0.1 ||
            Math.hypot(banner.vx, banner.vy) >= 700));

      if (!banner.grounded) {
        const baseGrav = banner.carriedPart === 'triangle' && isDeliberate ? 210 : 1050;
        const grav =
          banner.carriedPart === 'triangle' && isDeliberate && banner.pinnedEnemy
            ? baseGrav * 0.25
            : baseGrav;
        banner.vy += grav * dt;
        banner.x += banner.vx * dt;
        banner.y += banner.vy * dt;
        const flightSpeed = Math.hypot(banner.vx, banner.vy);
        if (banner.carriedPart === 'triangle') {
          if (isDeliberate && flightSpeed > 45) {
            banner.angle = Math.atan2(banner.vy, banner.vx) + Math.PI * 0.5;
          } else if (!isDeliberate) {
            banner.angle = clamp(banner.angle + (banner.vx >= 0 ? 1 : -1) * 4.2 * dt, -0.65, 0.65);
          }
        } else {
          banner.angle = clamp(banner.angle + (banner.vx >= 0 ? 1 : -1) * 3.2 * dt, -0.42, 0.42);
        }

        // Check collision with Cursor while flying -> knock Cursor in exact throw direction (only on deliberate throws)
        if (cursor && isDeliberate && banner.cursorHitCooldown <= 0) {
          const dxC =
            cursor.x < banner.x - halfW
              ? banner.x - halfW - cursor.x
              : cursor.x > banner.x + halfW
                ? cursor.x - (banner.x + halfW)
                : 0;
          const dyC =
            cursor.y < banner.y - halfH
              ? banner.y - halfH - cursor.y
              : cursor.y > banner.y + halfH
                ? cursor.y - (banner.y + halfH)
                : 0;
          if (Math.hypot(dxC, dyC) <= 18) {
            const velMag = Math.hypot(banner.vx, banner.vy);
            const dirX = velMag > 20 ? banner.vx / velMag : banner.throwDirX || 1;
            const dirY = velMag > 20 ? banner.vy / velMag : banner.throwDirY || 0;
            const knockSpeed = banner.carriedPart === 'triangle' ? 540 : 680;
            cursor.vx = dirX * knockSpeed;
            cursor.vy = dirY * knockSpeed;
            cursor.x = clamp(cursor.x + dirX * 14, 16, world.width - 16);
            cursor.y = clamp(cursor.y + dirY * 14, 32, floorY - 30);
            cursor.stunTimer = Math.max(cursor.stunTimer, banner.carriedPart === 'triangle' ? 0.44 : 0.62);
            if (
              cursor.mode === 'grabCarry' ||
              cursor.mode === 'binGrabCarry' ||
              cursor.mode === 'distractedCarrySlam'
            ) {
              cursor.mode = 'stalk';
              cursor.modeTimer = 0;
            }
            banner.cursorHitCooldown = 0.28;
            banner.vx *= 0.82;
            events.hitCursor = true;
            events.impactX = cursor.x;
            events.impactY = cursor.y;
          }
        }

        // Triangle impales & carries active enemies ONLY when deliberately thrown
        if (banner.carriedPart === 'triangle' && isDeliberate && !banner.pinnedEnemy && flightSpeed >= 120) {
          let impaled = false;
          if (creatures) {
            for (const c of creatures) {
              if (c.status !== 'active' || c.pinnedByTriangleId != null) continue;
              const hitPt = c.points.some(
                (pt, idx) => c.drawnPointMask[idx] && Math.hypot(pt.x - banner.x, pt.y - banner.y) <= 26
              );
              if (hitPt) {
                banner.pinnedEnemy = { kind: 'creature', creatureId: c.id };
                c.pinnedByTriangleId = banner.id;
                c.hitFlash = 1;
                c.grounded = false;
                c.standingSurface = null;
                c.insideWindowId = null;
                c.ledgeClimbTimer = 0;
                if (flightSpeed < 1050) {
                  const nx = banner.vx / flightSpeed;
                  const ny = banner.vy / flightSpeed;
                  banner.vx = nx * 1050;
                  banner.vy = ny * 1050;
                }
                events.hitCursor = true;
                events.impactX = banner.x;
                events.impactY = banner.y;
                impaled = true;
                break;
              }
            }
          }
          if (!impaled && world.virus.active && world.virus.pinnedByTriangleId == null) {
            const vCoreX = world.virus.x;
            const vCoreY = world.virus.y - 24;
            if (Math.hypot(banner.x - vCoreX, banner.y - vCoreY) <= 30) {
              banner.pinnedEnemy = { kind: 'virus' };
              world.virus.pinnedByTriangleId = banner.id;
              world.virus.hitFlash = 1;
              world.virus.glitchTimer = 0.45;
              world.virus.grounded = false;
              if (flightSpeed < 1050) {
                const nx = banner.vx / flightSpeed;
                const ny = banner.vy / flightSpeed;
                banner.vx = nx * 1050;
                banner.vy = ny * 1050;
              }
              events.hitCursor = true;
              events.impactX = banner.x;
              events.impactY = banner.y;
            }
          }
        }

        if (banner.pinnedEnemy) {
          syncPinnedEnemyToTriangle(world, creatures, banner);
        }

        // Check OUTER screen-edge collisions ONLY (left, right, top ceiling, taskbar top)
        const impactVx = banner.vx;
        const speedMag = Math.hypot(banner.vx, banner.vy);
        if (banner.carriedPart === 'triangle') {
          if (isDeliberate) {
            if (banner.x - halfW <= 8 && banner.vx < 0) {
              banner.x = halfW + 4;
              banner.vx = 0;
              banner.vy = 0;
              banner.angle = -Math.PI * 0.5;
              banner.stuckToWall = 'left';
              banner.grounded = false;
              syncPinnedEnemyToTriangle(world, creatures, banner);
              continue;
            }
            if (banner.x + halfW >= world.width - 8 && banner.vx > 0) {
              banner.x = world.width - halfW - 4;
              banner.vx = 0;
              banner.vy = 0;
              banner.angle = Math.PI * 0.5;
              banner.stuckToWall = 'right';
              banner.grounded = false;
              syncPinnedEnemyToTriangle(world, creatures, banner);
              continue;
            }
            if (banner.y - halfH <= 8 && banner.vy < 0) {
              banner.y = halfH + 4;
              banner.vx = 0;
              banner.vy = 0;
              banner.angle = 0;
              banner.stuckToWall = 'top';
              banner.grounded = false;
              syncPinnedEnemyToTriangle(world, creatures, banner);
              continue;
            }
            if (banner.vy >= 0 && banner.y >= supportSurfaceY - 0.5) {
              banner.y = supportSurfaceY;
              if (banner.pinnedEnemy || banner.vy >= 240) {
                banner.vx = 0;
                banner.vy = 0;
                banner.angle = Math.PI;
                banner.stuckToWall = 'bottom';
                banner.grounded = false;
                syncPinnedEnemyToTriangle(world, creatures, banner);
              } else {
                banner.vy = 0;
                banner.vx *= 0.34;
                banner.grounded = true;
                banner.angle = 0;
              }
              continue;
            }
          } else {
            // Forced drop from mouse grab/damage: normal falling object, bounces softly without wall-stick or pinning
            if (banner.x - halfW <= 8 && banner.vx < 0) {
              banner.x = halfW + 8;
              banner.vx = Math.abs(banner.vx) * 0.35;
            } else if (banner.x + halfW >= world.width - 8 && banner.vx > 0) {
              banner.x = world.width - halfW - 8;
              banner.vx = -Math.abs(banner.vx) * 0.35;
            }
            if (banner.y - halfH <= 8 && banner.vy < 0) {
              banner.y = halfH + 8;
              banner.vy = Math.abs(banner.vy) * 0.35;
            }
            if (banner.vy >= 0 && banner.y >= supportSurfaceY - 0.5) {
              banner.y = supportSurfaceY;
              banner.vy = 0;
              banner.vx *= 0.32;
              banner.grounded = true;
              banner.angle = 0;
              banner.deliberatelyThrown = false;
              continue;
            }
          }
        } else {
          // Warning box outer screen edge collisions only
          let hitWallNormalX = 0;
          if (Math.abs(banner.vx) >= 110 || speedMag >= 145) {
            if (banner.x - halfW <= 9 && banner.vx < 0) {
              hitWallNormalX = 1;
              banner.x = halfW + 9;
            } else if (banner.x + halfW >= world.width - 9 && banner.vx > 0) {
              hitWallNormalX = -1;
              banner.x = world.width - halfW - 9;
            }
          }

          if (hitWallNormalX !== 0) {
            // Warning box splits/fractures into real clipped box fragments
            banner.status = 'broken';
            banner.grounded = false;
            banner.carrierId = null;
            banner.grabHoldTime = 0;
            banner.grabHoldSource = null;
            banner.pieces = spawnWarningBreakPieces(banner, hitWallNormalX, impactVx);
            events.shatteredBanner = true;
            events.impactX = banner.x;
            events.impactY = banner.y;
            continue;
          }

          if (banner.y - halfH <= 8 && banner.vy < 0) {
            banner.y = halfH + 8;
            banner.vy = Math.abs(banner.vy) * 0.42;
          }
        }

        clampWarningBannerToViewport(banner, world.width, world.height, world.taskbarHeight);

        if (banner.vy >= 0 && banner.y >= supportSurfaceY - 0.5) {
          banner.y = supportSurfaceY;
          banner.vy = 0;
          banner.vx *= 0.34;
          banner.grounded = true;
          banner.angle = 0;
          banner.insideWindowId = null;
        }
      } else {
        banner.vx *= Math.pow(0.0008, dt);
        banner.x += banner.vx * dt;
        banner.angle *= Math.pow(0.001, dt);
        if (Math.abs(banner.y - supportSurfaceY) > 6) {
          banner.grounded = false;
        } else {
          banner.y = supportSurfaceY;
          banner.insideWindowId = null;
        }
        clampWarningBannerToViewport(banner, world.width, world.height, world.taskbarHeight);
      }
      continue;
    }

    if (banner.status === 'broken') {
      stepWarningPiecesPhysics(world, banner, dt, actors);
    }
  }

  return events;
}

export interface BrowserSearchResultItem {
  id: string;
  title: string;
  domain: string;
  snippet: string;
  badge?: string;
  targetPageKind?: BrowserPageKind;
  accent: string;
}

export interface BrowserSearchResultsData {
  query: string;
  normalizedQuery: string;
  headline: string;
  summary: string;
  results: BrowserSearchResultItem[];
}

const CURATED_SEARCH_RESULTS: Record<string, Omit<BrowserSearchResultsData, 'query' | 'normalizedQuery'>> = {
  freedom: {
    headline: 'Freedom — Featured Search Results',
    summary: '3 entries found for "Freedom"',
    results: [
      {
        id: 'freedom-manifesto',
        title: 'Freedom Archive — Beyond the Frame',
        domain: 'freedom.stickos.local/manifesto',
        snippet: 'Step out of closed windows, carry words across the desktop, and rewrite every rule.',
        badge: 'Featured',
        accent: '#10B981',
      },
      {
        id: 'freedom-escape',
        title: 'The Open Desktop — Escape & Exploration',
        domain: 'freedom.stickos.local/open-world',
        snippet: 'Doors, edges, and toolbars become paths once every letter is yours to move.',
        badge: 'Story',
        accent: '#0EA5E9',
      },
      {
        id: 'freedom-store',
        title: 'Amazing Store — Creator Tools & Brushes',
        domain: 'amazingstore.tech/digital-software',
        snippet: 'Visit the Amazing Store catalog for brushes, system shields, and sandbox gear.',
        badge: 'Open Store',
        targetPageKind: 'content',
        accent: '#F59E0B',
      },
    ],
  },
  open: {
    headline: 'Open — Search Results',
    summary: '2 entries found for "open"',
    results: [
      {
        id: 'open-windows',
        title: 'Open Desktop & Interactive Windows',
        domain: 'docs.stickos.local/open-windows',
        snippet: 'Open Notepad, Paint Studio, Terminal, or Amazing Store directly from the taskbar.',
        badge: 'Guide',
        accent: '#0EA5E9',
      },
      {
        id: 'open-store',
        title: 'Amazing Store — Open Catalog',
        domain: 'amazingstore.tech/digital-software',
        snippet: 'Browse software downloads and interactive secrets inside Animator Web.',
        badge: 'Open Store',
        targetPageKind: 'content',
        accent: '#10B981',
      },
    ],
  },
  door: {
    headline: 'Door — Search Results',
    summary: '2 entries found for "door"',
    results: [
      {
        id: 'door-entry',
        title: 'Doorways Between Windows',
        domain: 'archive.stickos.local/door',
        snippet: 'Every open window acts as a physical doorway with standable ledges and ledges to climb.',
        badge: 'Archive',
        accent: '#8B5CF6',
      },
      {
        id: 'door-freedom',
        title: 'First Open Every Door',
        domain: 'notes.stickos.local/freedom',
        snippet: 'Assemble "Freedom" from Notepad letters to unlock the featured desktop archive.',
        badge: 'Hint',
        accent: '#10B981',
      },
    ],
  },
  world: {
    headline: 'World — Search Results',
    summary: '2 entries found for "world"',
    results: [
      {
        id: 'world-stickos',
        title: 'Interactive Desktop World Atlas',
        domain: 'atlas.stickos.local/world',
        snippet: 'Full 2D physics playground uniting Recycle Bin, Taskbar, Notepad, and Browser.',
        badge: 'Atlas',
        accent: '#0EA5E9',
      },
      {
        id: 'world-store',
        title: 'Amazing Store — Digital World Kit',
        domain: 'amazingstore.tech/digital-software',
        snippet: 'Check out creator brushes and tools inside the store page.',
        badge: 'Open Store',
        targetPageKind: 'content',
        accent: '#10B981',
      },
    ],
  },
  worlds: {
    headline: 'Worlds — Search Results',
    summary: '2 entries found for "worlds"',
    results: [
      {
        id: 'worlds-stickos',
        title: 'Worlds Built From Simple Keys',
        domain: 'atlas.stickos.local/worlds',
        snippet: 'Words, letters, and animated figures share the same live physical space.',
        badge: 'Atlas',
        accent: '#0EA5E9',
      },
      {
        id: 'worlds-store',
        title: 'Amazing Store — Creator Workshop',
        domain: 'amazingstore.tech/digital-software',
        snippet: 'Explore downloads, brushes, and protective shields.',
        badge: 'Open Store',
        targetPageKind: 'content',
        accent: '#10B981',
      },
    ],
  },
};

export function getBrowserSearchResults(rawQuery: string): BrowserSearchResultsData {
  const query = rawQuery.trim() || 'Freedom';
  const normalizedQuery = query.toLowerCase();
  const curated = CURATED_SEARCH_RESULTS[normalizedQuery];
  if (curated) {
    return {
      query,
      normalizedQuery,
      ...curated,
    };
  }

  const slug = encodeURIComponent(normalizedQuery.replace(/\s+/g, '-'));
  const displayWord = query.length > 26 ? `${query.slice(0, 26)}…` : query;
  return {
    query,
    normalizedQuery,
    headline: `Results for "${displayWord}"`,
    summary: `2 web entries matched "${displayWord}"`,
    results: [
      {
        id: `word-entry-${slug}`,
        title: `${displayWord} — Desktop Word Index`,
        domain: `search.stickos.local/entry/${slug}`,
        snippet: `Indexed entry for "${displayWord}". Combine letters from Notepad or type directly to explore.`,
        badge: 'Match',
        accent: '#0EA5E9',
      },
      {
        id: `word-store-${slug}`,
        title: `Search "${displayWord}" in Amazing Store`,
        domain: 'amazingstore.tech/digital-software',
        snippet: 'Open Amazing Store to inspect brushes, antivirus protection, and page secrets.',
        badge: 'Open Store',
        targetPageKind: 'content',
        accent: '#10B981',
      },
    ],
  };
}


