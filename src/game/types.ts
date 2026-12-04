export type GamePhase = 'title' | 'playing' | 'paused';

export type AppId = 'notepad' | 'paint' | 'browser' | 'terminal' | 'settings' | 'taskManager';

export type WindowLifecycle =
  | 'closed'
  | 'minimized'
  | 'opening'
  | 'open'
  | 'closing'
  | 'minimizing';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VerletPoint {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  radius: number;
}

export interface StickConstraint {
  a: StickPointKey;
  b: StickPointKey;
  length: number;
  stiffness: number;
}

export type StickPointKey =
  | 'head'
  | 'neck'
  | 'chest'
  | 'pelvis'
  | 'lElbow'
  | 'lHand'
  | 'rElbow'
  | 'rHand'
  | 'lKnee'
  | 'lFoot'
  | 'rKnee'
  | 'rFoot';

export type CharacterId = 'orange' | 'red' | 'blue';
export type StageCharacterId = 'red' | 'green' | 'orange' | 'blue' | 'yellow';
export type StickmanId = 'player' | 'red' | 'partner' | 'yellow' | 'green';

export type CharacterHeadStyle = 'hollow' | 'solid';

export interface CharacterVisualProfile {
  id: CharacterId | StageCharacterId;
  label: string;
  color: string;
  accentColor: string;
  headStyle: CharacterHeadStyle;
}

export type CharacterActionState =
  | 'idle'
  | 'run'
  | 'wall_cling'
  | 'wall_drop'
  | 'jump'
  | 'fall'
  | 'hang'
  | 'push'
  | 'dash'
  | 'attack'
  | 'aim_throw'
  | 'throw'
  | 'hurt';

export type TouchActionKey =
  | 'left'
  | 'down'
  | 'right'
  | 'jump'
  | 'interact'
  | 'pickThrow'
  | 'attack'
  | 'coop';

export type StickPoseState =
  | 'idle'
  | 'run'
  | 'jump'
  | 'fall'
  | 'dash'
  | 'wallCling'
  | 'hang'
  | 'push'
  | 'attack'
  | 'hurt';

export type MoonwalkPhase = 'none' | 'draw' | 'active' | 'tuck';

export type WindowSurfaceKind =
  | 'top'
  | 'inner'
  | 'shortcutTop'
  | 'shortcutBottom'
  | 'productBoxTop'
  | 'productBoxBottom'
  | 'warningTop'
  | 'warningBottom'
  | 'adTop'
  | 'adBottom'
  | 'textLine';

export interface HangState {
  active: boolean;
  appId: AppId;
  kind: WindowSurfaceKind;
  hangY: number;
  surfaceY: number;
  anchorX: number;
  minX: number;
  maxX: number;
  enterElapsed: number;
  enterDuration: number;
  enterSource: 'above' | 'below';
  enterStartY: number;
  shimmyPhase?: number;
  shimmyDir?: -1 | 0 | 1;
  shimmySpeedRatio?: number;
  shimmyActiveBlend?: number;
  swayAngle?: number;
  swayVel?: number;
  gripHand?: 'left' | 'right';
}

export type InteractTargetKind =
  | 'close'
  | 'maximize'
  | 'minimize'
  | 'startButton'
  | 'startItem'
  | 'taskbarApp'
  | 'browserTab'
  | 'browserTabClose'
  | 'browserNewTab'
  | 'browserBack'
  | 'browserForward'
  | 'browserRefresh'
  | 'browserHome'
  | 'browserSearch'
  | 'browserSearchClear'
  | 'browserSearchSubmit'
  | 'browserQuickLink'
  | 'browserPageAction'
  | 'browserAd'
  | 'browserScrollUp'
  | 'browserScrollDown'
  | 'warningDismiss'
  | 'trayDateTime'
  | 'notificationWifi'
  | 'settingsTaskManager'
  | 'settingsWifi';

export interface InteractReachState {
  active: boolean;
  limb: 'hand' | 'foot';
  side: 'left' | 'right';
  targetX: number;
  targetY: number;
  elapsed: number;
  duration: number;
  triggered: boolean;
  targetKind: InteractTargetKind;
  appId?: AppId;
  browserTabId?: number;
  browserPageKind?: BrowserPageKind;
  browserActionId?: string;
  browserShortcutIndex?: number;
  warningDismissSource?: 'dock' | 'world' | 'piece' | null;
  warningDismissEntityId?: number | null;
  warningDismissPieceIndex?: number | null;
}

export interface SwordPickupReachState {
  active: boolean;
  swordId: number;
  side: 'left' | 'right';
  targetX: number;
  targetY: number;
  elapsed: number;
  duration: number;
  picked: boolean;
}

export interface BrushPickupReachState {
  active: boolean;
  source: 'dock' | 'world';
  side: 'left' | 'right';
  targetX: number;
  targetY: number;
  elapsed: number;
  duration: number;
  picked: boolean;
}

export interface LetterPickupReachState {
  active: boolean;
  source: 'dock' | 'world';
  letterId: number;
  side: 'left' | 'right';
  targetX: number;
  targetY: number;
  elapsed: number;
  duration: number;
  picked: boolean;
}

export interface PaintToolPickupReachState {
  active: boolean;
  source: 'dock' | 'world';
  toolId: PaintToolId;
  side: 'left' | 'right';
  targetX: number;
  targetY: number;
  elapsed: number;
  duration: number;
  picked: boolean;
}

export interface WarningPickupReachState {
  active: boolean;
  source: 'dock' | 'world';
  part: 'banner' | 'triangle';
  side: 'left' | 'right';
  targetX: number;
  targetY: number;
  elapsed: number;
  duration: number;
  picked: boolean;
  bannerVersion: number;
  targetEntityId?: number | null;
  startBoxX?: number;
  startBoxY?: number;
  gripLocalX?: number;
  extractFromBanner?: boolean;
}

export interface Stickman {
  id: StickmanId;
  characterId?: CharacterId | StageCharacterId;
  visualProfile?: CharacterVisualProfile;
  actionState?: CharacterActionState;
  color: string;
  accentColor: string;
  hollowHead: boolean;
  points: Record<StickPointKey, VerletPoint>;
  constraints: StickConstraint[];
  facing: 1 | -1;
  grounded: boolean;
  groundY: number;
  standingSurface: {
    appId: AppId;
    kind: WindowSurfaceKind;
    surfaceY: number;
    surfaceKey?: string;
  } | null;
  insideWindowId: AppId | null;
  hangState: HangState | null;
  hangPullUpTimer: number;
  hangPullUpDuration: number;
  hangPullUpStartX: number;
  hangPullUpStartY: number;
  hangPullUpTargetX: number;
  hangPullUpTargetY: number;
  hangPullUpAppId: AppId | null;
  hangPullUpKind: WindowSurfaceKind | null;
  hangDropAnimTimer: number;
  dropThroughAppId: AppId | null;
  dropThroughKind: WindowSurfaceKind | null;
  dropThroughSurfaceKey?: string | null;
  dropThroughTimer: number;
  hangClimbCooldown?: number;
  suppressedHangSurfaces?: Array<{ appId: AppId; kind: WindowSurfaceKind }>;
  prevDownHeld: boolean;
  downHoldTime?: number;
  dropToTaskbar?: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  wallClingSide: -1 | 0 | 1; // -1 = clinging to wall on left, 1 = wall on right
  wallEdgeX: number;
  wallTopY: number;
  wallClingTimer: number;
  wallClingHitchTimer: number;
  wallReleaseTimer?: number;
  wallNearLedge: boolean;
  wallRegrabCooldown: number;
  lastWallClingSide: -1 | 0 | 1;
  wallExhaustedSide: -1 | 0 | 1;
  wallJumpLockTimer: number;
  ledgeClimbTimer: number;
  ledgeClimbDuration: number;
  ledgeClimbSide: -1 | 0 | 1;
  ledgeClimbStartX: number;
  ledgeClimbStartY: number;
  ledgeClimbTargetX: number;
  ledgeClimbTargetY: number;
  ledgeClimbTopY: number;
  interactReach: InteractReachState | null;
  swordPickupReach: SwordPickupReachState | null;
  brushPickupReach?: BrushPickupReachState | null;
  warningPickupReach?: WarningPickupReachState | null;
  letterPickupReach?: LetterPickupReachState | null;
  paintToolPickupReach?: PaintToolPickupReachState | null;
  pushingSide: -1 | 0 | 1;
  pushTargetEdgeX: number;
  dashTimer: number;
  dashCooldown: number;
  attackTimer: number;
  attackCooldown: number;
  attackType: 'punch' | 'uppercut' | 'roundhouse' | 'kick';
  attackComboStep: number;
  attackComboWindow: number;
  hangKickTimer: number;
  hangAttackStep?: number;
  hasSword: boolean;
  activeSwordHand?: 'left' | 'right';
  swordSwingTimer: number;
  swordSwingCooldown: number;
  swordThrowAiming: boolean;
  swordThrowAimX: number;
  swordThrowAimY: number;
  swordThrowAnimTimer: number;
  hasBrush?: boolean;
  brushThrowAiming?: boolean;
  brushThrowAimX?: number;
  brushThrowAimY?: number;
  hasWarningBanner?: boolean;
  carriedWarningId?: number | null;
  warningThrowAiming?: boolean;
  warningThrowAimX?: number;
  warningThrowAimY?: number;
  warningThrowAnimTimer?: number;
  hasLetter?: boolean;
  carriedLetterId?: number | null;
  carriedLetterChar?: string | null;
  letterThrowAiming?: boolean;
  letterThrowAimX?: number;
  letterThrowAimY?: number;
  letterThrowAnimTimer?: number;
  hasPaintTool?: boolean;
  carriedPaintToolId?: PaintToolId | null;
  paintToolUseTimer?: number;
  paintToolSprayCooldown?: number;
  paintToolThrowAiming?: boolean;
  paintToolThrowAimX?: number;
  paintToolThrowAimY?: number;
  paintToolThrowAnimTimer?: number;
  footInkColor?: string | null;
  footInkSteps?: number;
  footInkStrideAcc?: number;
  footInkStepSide?: 'left' | 'right';
  footInkPrevX?: number;
  coopBoostCooldown: number;
  coopBoostFlash: number;
  launchGraceTimer: number;
  risingLaunchTimer: number;
  landingTimer: number;
  highFallTimer: number;
  highFallDuration: number;
  fallPeakY: number;
  backflipActive?: boolean;
  backflipFacing?: 1 | -1;
  backflipDir?: 1 | -1;
  backflipElapsed?: number;
  backflipDuration?: number;
  backflipProgress?: number;
  backflipAngle?: number;
  backflipAngVel?: number;
  backflipAngularMomentum?: number;
  backflipTuck?: number;
  backflipStartGroundY?: number;
  backflipRecoveringEarly?: boolean;
  backflipRecoverTarget?: number;
  backflipFootBalance?: number;
  backflipLandTimer?: number;
  backflipGraceTimer?: number;
  backflipPreTurnFacing?: 1 | -1;
  turnVisualFacing?: number;
  turnAnimTimer?: number;
  turnAnimDuration?: number;
  moonwalkPhase?: MoonwalkPhase;
  moonwalkTimer?: number;
  moonwalkDuration?: number;
  moonwalkGlidePhase?: number;
  moonwalkGlideDir?: -1 | 0 | 1;
  moonwalkFacing?: 1 | -1;
  moonwalkHandSide?: 'left' | 'right';
  moonwalkHatProgress?: number;
  moonwalkHatVisible?: boolean;
  moonwalkHatBehindBack?: boolean;
  moonwalkHatX?: number;
  moonwalkHatY?: number;
  moonwalkHatAngle?: number;
  moonwalkHatScale?: number;
  moonwalkHeadTilt?: number;
  moonwalkLeftHeelLift?: number;
  moonwalkRightHeelLift?: number;
  cursorGrabbed: boolean;
  hp: number;
  maxHp: number;
  hurtTimer: number;
  hurtFlash: number;
  invulnTimer: number;
  stridePhase: number;
  idlePhase: number;
  idleSettleTimer: number;
  pose: StickPoseState;
  squashX: number;
  squashY: number;
  trail: Array<{ x: number; y: number; alpha: number }>;
  trappedInBin?: boolean;
  eliminated?: boolean;
  superPowerTimer?: number;
}

export interface TaskbarApp {
  id: AppId;
  title: string;
  shortLabel: string;
  accent: string;
  initialMinimized: boolean;
  status: WindowLifecycle;
  taskbarRect: Rect;
  windowLayout: {
    xRatio: number;
    yRatio: number;
    wRatio: number;
    hRatio: number;
    minW: number;
    minH: number;
    maxW: number;
    maxH: number;
  };
  animProgress: number; // 0 = at taskbar, 1 = full window
  isMaximized: boolean;
  maximizeProgress: number; // 0 = normal size, 1 = maximized
  pushOffsetX: number;
  pushVx: number;
  dragOffsetY: number;
  dragVy: number;
  prevRect: Rect;
  currentRect: Rect;
  minimizeButtonRect: Rect;
  maximizeButtonRect: Rect;
  closeButtonRect: Rect;
  minimizeHitFlash: number;
  maximizeHitFlash: number;
  xHitFlash: number;
  openBounce: number;
  interactionPulse: number;
  customExpandLevel?: number;
  targetExpandLevel?: number;
  pinnedToTaskbar?: boolean;
}

export interface StartMenuState {
  isOpen: boolean;
  animProgress: number;
  autoCloseTimer: number;
  buttonRect: Rect;
  targetMenuRect: Rect;
  prevMenuRect: Rect;
  menuRect: Rect;
  itemRects: Array<{ id: AppId; rect: Rect }>;
}

export type CpuBreakdownCategory =
  | 'base'
  | 'windowSmall'
  | 'windowLarge'
  | 'drawingActive'
  | 'browserTabIdle'
  | 'browserTabActive'
  | 'looseItem'
  | 'wifiOff'
  | 'reservedHook';

export interface CpuBreakdownItem {
  id: string;
  label: string;
  sublabel?: string;
  category: CpuBreakdownCategory;
  cpuPercent: number;
  count?: number;
}

export interface CpuBreakdownSnapshot {
  baseCpu: number;
  totalCpu: number;
  rawTotalCpu: number;
  overThreshold: boolean;
  items: CpuBreakdownItem[];
}

export interface CpuDeltaIndicator {
  delta: number;
  totalAfter: number;
  timer: number;
  duration: number;
}

export interface NotificationEntry {
  id: number;
  title: string;
  detail: string;
  tone: 'info' | 'warn' | 'ok';
  timeLabel: string;
}

export interface NotificationPanelState {
  isOpen: boolean;
  animProgress: number;
  panelRect: Rect;
  targetPanelRect: Rect;
  wifiToggleRect: Rect;
  notifications: NotificationEntry[];
  nextNotificationId: number;
}

export interface SettingsWindowState {
  taskManagerButtonRect: Rect;
  wifiToggleRect: Rect;
}

export interface TaskManagerWindowState {
  scrollOffset: number;
  maxScroll: number;
  listRect: Rect;
}

export interface SystemMetricsState {
  cpuUsage: number;
  targetCpu?: number;
  lastRecordedCpu?: number;
  temperatureC: number;
  wifiConnected: boolean;
  languageCode: string;
  antivirusActive: boolean;
  antivirusStoreLoadActive?: boolean;
  recycleBinDeleteLoadDelta?: number;
  activeCursorDrawing?: boolean;
  looseSwordCount?: number;
  cpuBreakdown?: CpuBreakdownSnapshot;
  cpuDeltaIndicator?: CpuDeltaIndicator | null;
  dateLabel?: string;
  cpuIconRect: Rect;
  tempIconRect: Rect;
  wifiIconRect: Rect;
  dateIconRect: Rect;
  languageIconRect: Rect;
  shieldIconRect: Rect;
}

export type ContextMenuOptionId =
  | 'open'
  | 'refresh'
  | 'fix'
  | 'delete'
  | 'empty1'
  | 'empty2'
  | 'promote'
  | 'recycle'
  | 'empty3';

export interface ContextMenuItem {
  id: ContextMenuOptionId;
  label: string;
  isEmptySlot: boolean;
  rect: Rect;
  hitFlash: number;
}

export interface ContextMenuState {
  isOpen: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  targetKind: 'desktop' | 'recycleBin' | 'stickman';
  targetCharacterId: CharacterId | null;
  hoveredIndex: number;
  items: ContextMenuItem[];
  autoCloseTimer: number;
  lastTriggeredId: ContextMenuOptionId | null;
  lastTriggeredFlash: number;
  pendingOptionId?: ContextMenuOptionId | null;
  pendingTriggerStickmanId?: StickmanId | null;
  pendingPressTimer?: number;
  pendingPressDuration?: number;
}

export interface SelectionCageState {
  active: boolean;
  isDragging: boolean;
  targetStickmanId: StickmanId;
  rect: Rect;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  dragProgress: number;
  allyMeleeHits: number;
  swordHits: number;
  insideMeleeHits: number;
  hitCooldown: number;
  hitFlash: number;
  shakeTimer: number;
}

export interface PaintMeltSpot {
  u: number;
  radius: number;
  depth: number;
  flow: number;
}

export interface PaintGapSpan {
  u0: number;
  u1: number;
}

export interface PaintTrapWallState {
  intact: boolean;
  melt: number;
  erased: boolean;
  hitFlash: number;
  gaps?: PaintGapSpan[];
  meltSpots?: PaintMeltSpot[];
}

export interface PaintTrapBoxState {
  id: number;
  active: boolean;
  isDrawing: boolean;
  drawProgress: number;
  stage: 1 | 2;
  isReinforced: boolean;
  wallThickness: number;
  targetWallThickness: number;
  upgradeProgress: number;
  color: string;
  targetStickmanId: StickmanId;
  rect: Rect;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  insideWindowId: AppId | null;
  attachedWindowId?: AppId | null;
  pendingShiftX?: number;
  pendingShiftY?: number;
  pendingRestoreStickman?: boolean;
  soloHits: number;
  soloHitsRequired: number;
  hitCooldown: number;
  hitFlash: number;
  shakeTimer: number;
  walls: {
    top: PaintTrapWallState;
    right: PaintTrapWallState;
    bottom: PaintTrapWallState;
    left: PaintTrapWallState;
  };
  tightened?: boolean;
  tightenCorner?: TrapBoxHandle | null;
  tightenProgress?: number;
  cornerHandlesVisible?: boolean;
  tightenStartRect?: Rect;
  tightenTargetRect?: Rect;
}

export type TrapBoxHandle =
  | 'topLeft'
  | 'topRight'
  | 'bottomLeft'
  | 'bottomRight'
  | 'top'
  | 'right'
  | 'bottom'
  | 'left';

export interface SavedPaintTrapSnapshot {
  id: number;
  stage: 1 | 2;
  isReinforced: boolean;
  wallThickness: number;
  targetWallThickness: number;
  upgradeProgress: number;
  color: string;
  targetStickmanId: StickmanId;
  relX: number;
  relY: number;
  width: number;
  height: number;
  soloHits: number;
  soloHitsRequired: number;
  walls: {
    top: PaintTrapWallState;
    right: PaintTrapWallState;
    bottom: PaintTrapWallState;
    left: PaintTrapWallState;
  };
  tightened?: boolean;
  cornerHandlesVisible?: boolean;
  savedBrushSize?: number;
}

export interface FallingInkDripState {
  id: number;
  x: number;
  y: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  insideWindowId: AppId | null;
}

export interface InkPuddleState {
  id: number;
  x: number;
  y: number;
  offsetX: number;
  radius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  appId: AppId | null;
  surfaceKind: 'desktop' | 'top' | 'inner';
}

export interface InkFootprintState {
  id: number;
  x: number;
  y: number;
  offsetX: number;
  color: string;
  alpha: number;
  baseAlpha: number;
  life: number;
  maxLife: number;
  facing: -1 | 1;
  stepSide: 'left' | 'right';
  scale: number;
  appId: AppId | null;
  surfaceKind: 'desktop' | 'top' | 'inner';
}

export interface RecycleBinState {
  rect: Rect;
  trappedCharacterId: CharacterId | null;
  rescueHits: number;
  hitsRequired: number;
  hitCooldown: number;
  shakeTimer: number;
  hitFlash: number;
  ejectAnimTimer: number;
}

export interface DownloadedFileState {
  active: boolean;
  rect: Rect;
  label: string;
  hits: number;
  hitsRequired: number;
  hitCooldown: number;
  comboResetTimer: number;
  hitFlash: number;
}

export interface VirusEntityState {
  active: boolean;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  facing: -1 | 1;
  grounded: boolean;
  insideWindowId: AppId | null;
  hp: number;
  maxHp: number;
  phase: number;
  glitchTimer: number;
  hitFlash: number;
  spawnAnimTimer: number;
  pinnedByTriangleId?: number | null;
}

export type BrowserPageKind = 'newtab' | 'search' | 'content';

export interface BrowserPageEntry {
  title: string;
  url: string;
  accent: string;
  pageKind: BrowserPageKind;
}

export interface BrowserTab {
  id: number;
  title: string;
  url: string;
  accent: string;
  pageKind: BrowserPageKind;
  history: BrowserPageEntry[];
  historyIndex: number;
}

export interface BrowserTextLineEntry {
  text: string;
  x: number;
  baselineY: number;
  lineY: number;
  width: number;
  font: string;
  color: string;
  revealThreshold: number;
  isHeadline?: boolean;
  isNewHeader?: boolean;
  centeredAtX?: number;
  subNote?: {
    text: string;
    font: string;
    color: string;
    offsetX: number;
  };
}

export type BrowserProductBoxKind = 'brushes' | 'antivirus' | 'soon';

export interface BrowserProductBox {
  id: string;
  kind: BrowserProductBoxKind;
  rect: Rect;
  buttonRect?: Rect;
  buttonLabel?: string;
  revealThreshold: number;
  cupArea?: {
    cx: number;
    cy: number;
    scale: number;
  };
}

export type BrowserToolbarPopupKind = 'extensions' | 'downloads' | 'profile' | null;

export interface BrowserScrollbarState {
  scrollOffset: number;
  maxScroll: number;
  contentHeight: number;
  viewportHeight: number;
  trackRect: Rect;
  upButtonRect: Rect;
  downButtonRect: Rect;
  thumbRect: Rect;
  heldButton: 'up' | 'down' | null;
  holdSource?: 'pointer' | 'stickman' | null;
  holdElapsed: number;
  repeatDelay: number;
  stepPx: number;
  continuousSpeed: number;
  draggingThumb: boolean;
  dragStartY: number;
  dragStartOffset: number;
}

export type SecretBrushStatus =
  | 'docked'
  | 'carried'
  | 'thrown'
  | 'returning'
  | 'dissolving'
  | 'dissolved';

export interface SecretBrushState {
  status: SecretBrushStatus;
  carrierId: StickmanId | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  grounded: boolean;
  flightTime: number;
  landPauseTimer: number;
  dissolveTimer: number;
  dissolveDuration: number;
  dissolveParticleAcc: number;
  insideWindowId: AppId | null;
  dockRect: Rect;
  scale: number;
  justPickedThisPress: boolean;
  throwArmed: boolean;
  throwHoldTime: number;
}

export type WarningBannerStatus = 'docked' | 'detached' | 'carried' | 'thrown' | 'broken';

export interface WarningBannerPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  rotVel: number;
  size: number;
  halfW?: number;
  halfH?: number;
  grounded: boolean;
  insideWindowId: AppId | null;
  kind: 'shard' | 'triangle' | 'textChunk';
  poly?: Array<{ x: number; y: number }>;
  localBoxOffsetX?: number;
  localBoxOffsetY?: number;
  bannerWidth?: number;
  bannerHeight?: number;
  triangleDetached?: boolean;
  hasDismissLabel?: boolean;
}

export interface WarningBannerState {
  id: number;
  status: WarningBannerStatus;
  carrierId: StickmanId | null;
  carriedPart: 'banner' | 'triangle';
  triangleDetached: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  vx: number;
  vy: number;
  angle: number;
  grounded: boolean;
  flightTime: number;
  insideWindowId: AppId | null;
  justPickedThisPress: boolean;
  grabHoldTime: number;
  grabHoldSource: 'dock' | 'world' | null;
  grabHoldPart: 'banner' | 'triangle' | null;
  throwArmed: boolean;
  throwHoldTime: number;
  throwDirX: number;
  throwDirY: number;
  cursorHitCooldown: number;
  version: number;
  pieces: WarningBannerPiece[];
  pullVisualX?: number;
  pullVisualY?: number;
  pullVisualAngle?: number;
  stuckToWall?: 'left' | 'right' | 'top' | 'bottom' | null;
  deliberatelyThrown?: boolean;
  pinnedEnemy?: {
    kind: 'creature' | 'virus';
    creatureId?: number;
  } | null;
}

export interface BrowserWindowState {
  tabs: BrowserTab[];
  activeTabId: number;
  nextTabId: number;
  refreshTimer: number;
  refreshDuration: number;
  downloadAnimTime: number;
  downloadItemLabel: string;
  tabRects: Array<{ id: number; rect: Rect; closeRect: Rect }>;
  newTabButtonRect: Rect;
  backButtonRect: Rect;
  forwardButtonRect: Rect;
  refreshButtonRect: Rect;
  homeButtonRect: Rect;
  addressBarRect: Rect;
  profileIconRect: Rect;
  downloadIconRect: Rect;
  extensionsIconRect: Rect;
  searchBarRect: Rect;
  searchClearRect: Rect;
  searchSubmitRect: Rect;
  searchHoldSource?: 'pointer' | 'stickman' | null;
  searchHoldTime?: number;
  searchHoldSpaceInserted?: boolean;
  adBannerRect: Rect;
  warningBoxRect: Rect;
  newHeaderRect: Rect;
  contentCardRect: Rect;
  contentTextLines: BrowserTextLineEntry[];
  productBoxes: BrowserProductBox[];
  scrollbar: BrowserScrollbarState;
  activeToolbarPopup: BrowserToolbarPopupKind;
  secretBrush: SecretBrushState;
  warningBanner: WarningBannerState;
  adPressTimer: number;
  adDownloadActive: boolean;
  adDownloadProgress: number;
  adDownloadComplete: boolean;
  downloadNoticeText?: string;
  downloadNoticeTimer?: number;
  downloadSource: 'ad' | 'brushes' | 'antivirus' | null;
  antivirusProtected: boolean;
  brushPackDownloaded: boolean;
  searchQuery: string;
  searchFocused: boolean;
  searchFeedback: string;
  searchPresetIndex: number;
  selectedShortcutIndex?: number | null;
  sandboxNotes: string[];
  sandboxGridEnabled: boolean;
  quickLinkRects: Array<{ pageKind: BrowserPageKind; slotIndex?: number; label?: string; rect: Rect }>;
  pageActionRects: Array<{ id: string; label: string; rect: Rect }>;
  pendingFreshReset?: boolean;
}

export type NotepadLetterStatus = 'docked' | 'carried' | 'thrown' | 'placed';

export interface NotepadLetterEntity {
  id: number;
  char: string;
  sentenceIndex: number;
  charIndex: number;
  status: NotepadLetterStatus;
  carrierId: StickmanId | null;
  lastThrowerId: StickmanId | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  grounded: boolean;
  flightTime: number;
  insideWindowId: AppId | null;
  dockRect: Rect;
  dockBaselineY: number;
  justPickedThisPress: boolean;
  throwArmed: boolean;
  throwHoldTime: number;
  placedAnimTimer?: number;
}

export interface NotepadState {
  sentences: string[];
  letters: NotepadLetterEntity[];
  lineRects: Rect[];
  hoveredLetterId: number | null;
  grabHoldLetterId?: number | null;
  grabHoldTime?: number;
}

export type PaintToolId =
  | 'brush'
  | 'eraser'
  | 'fill'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'eyedropper';

export type PaintShapeStyle = 'outline' | 'filled';

export type PaintDragKind =
  | 'none'
  | 'stroke'
  | 'shape'
  | 'eyedropper'
  | 'size'
  | 'opacity'
  | 'hardness'
  | 'pickerSv'
  | 'pickerHue';

export interface PaintShapeDraft {
  tool: 'line' | 'rect' | 'ellipse';
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  filled: boolean;
}

export interface PaintLayoutRects {
  topBarRect: Rect;
  toolRailRect: Rect;
  paletteBarRect: Rect;
  workspaceRect: Rect;
  canvasRect: Rect;
  undoRect: Rect;
  redoRect: Rect;
  clearRect: Rect;
  activeColorRect: Rect;
  customPickerToggleRect: Rect;
  shapeStyleRect: Rect;
  sizeSliderRect: Rect;
  opacitySliderRect: Rect;
  hardnessSliderRect: Rect;
  toolButtons: Array<{ id: PaintToolId; rect: Rect }>;
  swatchRects: Array<{ color: string; rect: Rect }>;
  pickerPopoverRect: Rect;
  pickerSvRect: Rect;
  pickerHueRect: Rect;
  compact: boolean;
}

export interface PaintStudioState {
  canvasWidth: number;
  canvasHeight: number;
  pixels: Uint8ClampedArray;
  revision: number;
  undoStack: Uint8ClampedArray[];
  redoStack: Uint8ClampedArray[];
  tool: PaintToolId;
  shapeStyle: PaintShapeStyle;
  color: string;
  palette: string[];
  brushSize: number;
  eraserSize: number;
  opacity: number;
  hardness: number;
  colorPickerOpen: boolean;
  pickerHue: number;
  pickerSat: number;
  pickerVal: number;
  activeDrag: PaintDragKind;
  strokeBasePixels: Uint8ClampedArray | null;
  strokeAlphaMap: Float32Array | null;
  lastStrokePt: { x: number; y: number } | null;
  strokeModified: boolean;
  shapeDraft: PaintShapeDraft | null;
  hoverCanvasPos: { x: number; y: number } | null;
  hoverWorldPos: { x: number; y: number } | null;
  hoverUiTarget: string | null;
  pendingFreshReset: boolean;
  cursorPencilLocked?: boolean;
  layout: PaintLayoutRects;
}

export type PaintToolEntityStatus = 'docked' | 'carried' | 'thrown';

export interface PaintToolEntity {
  id: PaintToolId;
  status: PaintToolEntityStatus;
  carrierId: StickmanId | null;
  lastThrowerId: StickmanId | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  grounded: boolean;
  flightTime: number;
  insideWindowId: AppId | null;
  dockRect: Rect;
  justPickedThisPress: boolean;
  throwArmed: boolean;
  throwHoldTime: number;
  waterLevel?: number;
  maxWaterLevel?: number;
}

export interface WaterSprayDroplet {
  id: number;
  x: number;
  y: number;
  prevX?: number;
  prevY?: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  color: string;
  ownerId: StickmanId;
  insideWindowId: AppId | null;
  originInsideTrapBoxId?: number | null;
}

export interface DesktopWorld {
  width: number;
  height: number;
  taskbarHeight: number;
  apps: TaskbarApp[];
  windowOrder: AppId[];
  startMenu: StartMenuState;
  systemMetrics: SystemMetricsState;
  notificationPanel: NotificationPanelState;
  settingsWindow: SettingsWindowState;
  taskManagerWindow: TaskManagerWindowState;
  contextMenu: ContextMenuState;
  recycleBin: RecycleBinState;
  downloadedFile: DownloadedFileState;
  virus: VirusEntityState;
  selectionCages: SelectionCageState[];
  browser: BrowserWindowState;
  notepad: NotepadState;
  paint: PaintStudioState;
  paintTools?: PaintToolEntity[];
  paintWaterDroplets?: WaterSprayDroplet[];
  hoveredPaintToolId?: PaintToolId | null;
  paintTrapBoxes?: PaintTrapBoxState[];
  savedPaintTraps?: SavedPaintTrapSnapshot[];
  fallingInkDrips?: FallingInkDripState[];
  inkPuddles?: InkPuddleState[];
  inkFootprints?: InkFootprintState[];
  warningEntities: WarningBannerState[];
  nextWarningEntityId: number;
  dissolveSquares: SquareDissolveParticle[];
  dissolveSprites?: SquareDissolveSpriteSpec[];
  openCount: number;
  closedCount: number;
}

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  downPressed?: boolean;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  attackPressed: boolean;
  attackHeld?: boolean;
  attackThrowReleased?: boolean;
  throwAimX?: number;
  throwAimY?: number;
  throwChargeTime?: number;
  interactPressed: boolean;
  interactHeld?: boolean;
  pickThrowPressed: boolean;
  pickThrowHeld?: boolean;
  pickThrowThrowReleased?: boolean;
  pickThrowChargeTime?: number;
  coopPressed: boolean;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  kind: 'dust' | 'spark' | 'ring';
}

export interface SquareDissolvePieceSpec {
  slotX: number;
  slotY: number;
  slotW: number;
  slotH: number;
  kind: 'shard' | 'triangle' | 'textChunk';
  size: number;
  poly?: Array<{ x: number; y: number }>;
  localBoxOffsetX?: number;
  localBoxOffsetY?: number;
  bannerWidth?: number;
  bannerHeight?: number;
  triangleDetached?: boolean;
  hasDismissLabel?: boolean;
}

export interface SquareDissolveSpriteSpec {
  id: number;
  kind: 'warningBanner' | 'warningPieces' | 'brush';
  canvasWidth: number;
  canvasHeight: number;
  width: number;
  height: number;
  triangleDetached?: boolean;
  scale?: number;
  pieces?: SquareDissolvePieceSpec[];
}

export interface SquareDissolveParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  rotVel: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: string;
  delay: number;
  spriteId?: number;
  sx?: number;
  sy?: number;
  sw?: number;
  sh?: number;
  drawSize?: number;
  keepVisibleWhileDelayed?: boolean;
}

export interface HudSnapshot {
  phase: GamePhase;
  openWindows: number;
  closedTotal: number;
  hp: number;
  maxHp: number;
}

export type CursorActionMode =
  | 'stalk'
  | 'grabApproach'
  | 'grabCarry'
  | 'binGrabApproach'
  | 'binGrabCarry'
  | 'binSpinWindup'
  | 'binCurveLift'
  | 'binSteadyTransit'
  | 'binTossDrop'
  | 'clearBinBlocker'
  | 'binRightClick'
  | 'binMenuNavigate'
  | 'distractedChase'
  | 'distractedCarrySlam'
  | 'distractedDrawCage'
  | 'openStartTrap'
  | 'openWindow'
  | 'windowGrab'
  | 'windowSmash'
  | 'windowWindup'
  | 'clearPaintBlocker'
  | 'drawMoveToPaint'
  | 'drawing'
  | 'trapMoveToPaintRect'
  | 'trapMoveToTarget'
  | 'trapEdgeSlam'
  | 'trapDrawBox'
  | 'trapUpgradeThickness'
  | 'trapGrabCorner'
  | 'trapLowerThickness';

export type CursorVisualMode = 'pointer' | 'grab' | 'pen';

export interface CursorClickRipple {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface DroppedSword {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  grounded: boolean;
  length: number;
  glowPhase: number;
  thrownByPlayer?: boolean;
  bypassBarriers?: boolean;
  hitCooldown?: number;
  originWindowId?: AppId | null;
  insideWindowId?: AppId | null;
  restingAppId?: AppId | null;
  restingSurfaceKind?: 'top' | 'inner' | null;
  restingOffsetX?: number;
  hasBounced?: boolean;
  bounceCount?: number;
  canAutoCatch?: boolean;
}

export interface CursorEnemyState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  mode: CursorActionMode;
  visual: CursorVisualMode;
  modeTimer: number;
  decisionCooldown: number;
  grabCooldown: number;
  windowCooldown: number;
  startTrapCooldown: number;
  drawCooldown: number;
  stunTimer: number;
  preferredDrawKind: DrawnCreatureKind;
  grabbedLimb: 'lFoot' | 'rFoot' | 'pelvis';
  grabHoldTime: number;
  throwTargetX: number;
  throwTargetY: number;
  targetAppId: AppId | null;
  smashDirection: -1 | 1;
  smashCount: number;
  smashMaxRepeats: number;
  smashCooldown: number;
  activeCreatureId: number | null;
  hoverPhase: number;
  trail: Array<{ x: number; y: number; alpha: number }>;
  ripples: CursorClickRipple[];
  droppedSwords: DroppedSword[];
  binCooldown?: number;
  targetStickmanId?: StickmanId | null;
  distractedTargetId?: StickmanId | null;
  distractedTimer?: number;
  menuHoverTimer?: number;
  interruptHitCount?: number;
  interruptWindowTimer?: number;
  grabReachProgress?: number;
  drawSequenceCount?: number;
  paintTrapCooldown?: number;
  paintTrapTotalCount?: number;
  activeTrapBoxId?: number | null;
  trapTargetStickmanId?: StickmanId | null;
  trapWantReinforced?: boolean;
  trapEdgeSide?: -1 | 1;
  trapSlammedAtEdge?: boolean;
  drawEscalationStage?: number;
  pendingPaintColor?: string | null;
  pendingDrawYOffset?: number;
  postTrapResumeDraw?: boolean;
  selectionCageCooldown?: number;
  drawBrushSelected?: boolean;
  trapRectSelected?: boolean;
  paintEdgeDragging?: boolean;
  trapGrabbedCorner?: TrapBoxHandle | null;
  trapLowerStartBrushSize?: number;
  trapLowerProgress?: number;
  spinAngle?: number;
  grabAttemptDefenseCount?: number;
  grabAttemptTargetId?: StickmanId | null;
  grabAttemptCooldown?: number;
  grabAttemptDecayTimer?: number;
  kidnapLockTargetId?: StickmanId | null;
  kidnapLiftPlan?: {
    startX: number;
    startY: number;
    ctrl1X: number;
    ctrl1Y: number;
    ctrl2X: number;
    ctrl2Y: number;
    endX: number;
    endY: number;
    binDropX: number;
    binDropY: number;
  } | null;
  kidnapLiftProgress?: number;
  kidnapTossTimer?: number;
  spinStartAngle?: number;
  spinStartRadius?: number;
  cleaningTargetArea?: boolean;
  activeTask?: CursorTaskEntry | null;
  taskQueue?: CursorTaskEntry[];
}

export type CursorTaskKind =
  | 'draw_creature'
  | 'paint_trap'
  | 'bin_kidnap'
  | 'bin_recycle'
  | 'window_smash'
  | 'open_start_trap'
  | 'open_window';

export interface CursorTaskEntry {
  kind: CursorTaskKind;
  step: string;
  targetStickmanId?: StickmanId | null;
  targetAppId?: AppId | null;
  drawKind?: DrawnCreatureKind;
  trapWantReinforced?: boolean;
  trapCorner?: TrapBoxHandle | null;
  activeTrapBoxId?: number | null;
}

export type DrawnCreatureKind = 'blackSwordsman' | 'inkHound' | 'inkColossus';

export type DrawnPartLabel =
  | 'head'
  | 'skull'
  | 'carapace'
  | 'spine'
  | 'armL'
  | 'armR'
  | 'legL'
  | 'legR'
  | 'sword'
  | 'tail'
  | 'ear'
  | 'horns'
  | 'shoulders'
  | 'club';

export interface DrawnCreatureStep {
  kind: 'circle' | 'polyline';
  label: DrawnPartLabel;
  addPoints: number[];
  segments: Array<{ a: number; b: number }>;
  tracePoints?: number[];
  circlePointIndex?: number;
  circleRadius?: number;
  strokeDuration: number;
}

export interface DrawnCreatureState {
  id: number;
  kind: DrawnCreatureKind;
  status: 'drawing' | 'active';
  points: VerletPoint[];
  localOffsets: Array<{ dx: number; dy: number }>;
  constraints: Array<{ a: number; b: number; length: number; stiffness: number }>;
  steps: DrawnCreatureStep[];
  completedSteps: number;
  stepProgress: number;
  drawnPointCount: number;
  drawnPointMask: boolean[];
  drawnSegments: Array<{ a: number; b: number }>;
  headPointIndex: number;
  headProgress: number;
  hasSword: boolean;
  hasHeavyWeapon?: boolean;
  isComplete: boolean;
  color: string;
  facing: -1 | 1;
  grounded: boolean;
  hopCooldown: number;
  attackCooldown: number;
  swordSwingTimer: number;
  lungeTimer: number;
  hitFlash: number;
  hp: number;
  maxHp: number;
  activeTime: number;
  inkPhase: number;
  ledgeClimbTimer: number;
  ledgeClimbDuration: number;
  ledgeClimbSide: -1 | 0 | 1;
  ledgeClimbEdgeX: number;
  ledgeClimbTopY: number;
  ledgeClimbStartX: number;
  ledgeClimbStartY: number;
  ledgeClimbTargetX: number;
  ledgeClimbTargetY: number;
  standingSurface?: { appId: AppId; kind: WindowSurfaceKind; surfaceY: number } | null;
  insideWindowId?: AppId | null;
  dropThroughAppId?: AppId | null;
  dropThroughKind?: WindowSurfaceKind | null;
  dropThroughTimer?: number;
  pinnedByTriangleId?: number | null;
  segmentMelt?: Record<string, number>;
  segmentGaps?: Record<string, PaintGapSpan[]>;
  segmentMeltSpots?: Record<string, PaintMeltSpot[]>;
  headMelt?: number;
  headMeltSpots?: Array<{ angle: number; depth: number; flow: number }>;
  erasedSegmentKeys?: string[];
  headErased?: boolean;
  isSliding?: boolean;
  skidTimer?: number;
  swordDisarmedByTool?: boolean;
  eraserHitCooldown?: number;
  footInkColor?: string | null;
  footInkSteps?: number;
  footInkStrideAcc?: number;
  footInkStepSide?: 'left' | 'right';
  footInkPrevX?: number;
  waterDrips?: Array<{
    x: number;
    y: number;
    vy: number;
    life: number;
    maxLife: number;
    radius: number;
    color: string;
  }>;
}

