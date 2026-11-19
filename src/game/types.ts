export type GamePhase = 'title' | 'playing' | 'paused';

export type AppId = 'notepad' | 'paint' | 'browser' | 'terminal';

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

export type StickPoseState =
  | 'idle'
  | 'run'
  | 'jump'
  | 'fall'
  | 'dash'
  | 'wallCling'
  | 'push'
  | 'attack'
  | 'hurt';

export interface InteractReachState {
  active: boolean;
  limb: 'hand' | 'foot';
  side: 'left' | 'right';
  targetX: number;
  targetY: number;
  elapsed: number;
  duration: number;
  triggered: boolean;
  targetKind: 'close' | 'minimize' | 'startButton' | 'startItem' | 'taskbarApp';
  appId?: AppId;
}

export interface Stickman {
  id: 'player' | 'partner';
  color: string;
  accentColor: string;
  hollowHead: boolean;
  points: Record<StickPointKey, VerletPoint>;
  constraints: StickConstraint[];
  facing: 1 | -1;
  grounded: boolean;
  groundY: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  wallClingSide: -1 | 0 | 1; // -1 = clinging to wall on left, 1 = wall on right
  wallEdgeX: number;
  wallClingTimer: number;
  wallRegrabCooldown: number;
  lastWallClingSide: -1 | 0 | 1;
  wallJumpLockTimer: number;
  interactReach: InteractReachState | null;
  pushingSide: -1 | 0 | 1;
  pushTargetEdgeX: number;
  dashTimer: number;
  dashCooldown: number;
  attackTimer: number;
  attackCooldown: number;
  attackType: 'punch' | 'kick';
  coopBoostCooldown: number;
  coopBoostFlash: number;
  launchGraceTimer: number;
  risingLaunchTimer: number;
  hp: number;
  maxHp: number;
  hurtTimer: number;
  hurtFlash: number;
  invulnTimer: number;
  stridePhase: number;
  idlePhase: number;
  pose: StickPoseState;
  squashX: number;
  squashY: number;
  trail: Array<{ x: number; y: number; alpha: number }>;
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
  pushOffsetX: number;
  pushVx: number;
  prevRect: Rect;
  currentRect: Rect;
  minimizeButtonRect: Rect;
  closeButtonRect: Rect;
  minimizeHitFlash: number;
  xHitFlash: number;
  openBounce: number;
  interactionPulse: number;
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

export interface DesktopWorld {
  width: number;
  height: number;
  taskbarHeight: number;
  apps: TaskbarApp[];
  startMenu: StartMenuState;
  openCount: number;
  closedCount: number;
}

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jumpPressed: boolean;
  jumpHeld: boolean;
  dashPressed: boolean;
  attackPressed: boolean;
  interactPressed: boolean;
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

export interface HudSnapshot {
  phase: GamePhase;
  openWindows: number;
  closedTotal: number;
  hp: number;
  maxHp: number;
}
