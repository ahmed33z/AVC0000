import { SoundEffect } from './audio';
import { stepSecretBrushPhysics, stepWarningBannerPhysics } from './browserContent';
import {
  getCharacterVisualProfile,
  SerializableActorSnapshot,
  SerializableSimulationSnapshot,
} from './characterState';
import {
  clampCreatureToViewport,
  clampSwordToViewport,
  createCursorEnemy,
  stepCursorAndCreatures,
} from './cursorAi';
import {
  beginBrowserSearchPress,
  createDesktopWorld,
  endBrowserScrollbarPress,
  endBrowserSearchPress,
  executeInteractTarget,
  getActiveBrowserTab,
  getHighlightedInteractTarget,
  isPointOccludedByFrontWindow,
  stepDesktopWorld,
  stepSystemMetrics,
  StickmanWorldFeedback,
  TASKBAR_HEIGHT,
  tryStartStickmanInteract,
} from './desktopState';
import {
  clearRawInputEdges,
  createInputChargeState,
  finalizeInputChargeAfterStep,
  IDLE_INPUT,
  InputChargeState,
  RawInputSnapshot,
  resolvePlayerInputIntent,
} from './inputController';
import { stepNotepadLetterPhysics } from './notepadLetters';
import { stepInkDripsAndPuddles } from './paintInkEffects';
import { stepPaintToolPhysics } from './paintToolCombat';
import {
  clampStickmanToViewport,
  createStickman,
  stepStickmanPhysics,
} from './physics';
import { ControlBindings } from './settings';
import {
  CharacterId,
  CursorEnemyState,
  DesktopWorld,
  DrawnCreatureState,
  GamePhase,
  Particle,
  StageCharacterId,
  Stickman,
} from './types';

export const FIXED_PHYSICS_DT = 1 / 60;
export const MAX_ACCUMULATED_DT = 0.1;
export const MAX_SUBSTEPS_PER_FRAME = 5;
export const PARTICLE_POOL_SIZE = 96;

export interface SimulationState {
  world: DesktopWorld;
  player: Stickman;
  redPlayer: Stickman;
  partner: Stickman;
  yellowPlayer: Stickman | null;
  greenPlayer: Stickman | null;
  cursor: CursorEnemyState;
  creatures: DrawnCreatureState[];
  particles: Particle[];
  particleCursor: number;
  hitstop: number;
  trauma: number;
  elapsed: number;
  physicsTick: number;
  accumulator: number;
  inputCharge: InputChargeState;
}

export interface SimulationStepResult {
  stepsExecuted: number;
  sounds: SoundEffect[];
}

export function createParticlePool(): Particle[] {
  const pool: Particle[] = [];
  for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 3,
      alpha: 0,
      life: 0,
      maxLife: 0.4,
      color: '#FFFFFF',
      kind: 'dust',
    });
  }
  return pool;
}

export function createSimulationState(width: number, height: number): SimulationState {
  const floorY = height - TASKBAR_HEIGHT;
  return {
    world: createDesktopWorld(width, height),
    player: createStickman('player', Math.min(width * 0.28, 300), floorY),
    redPlayer: createStickman('red', Math.min(width * 0.38, 410), floorY),
    partner: createStickman('partner', Math.min(width * 0.62, 760), floorY),
    yellowPlayer: null,
    greenPlayer: null,
    cursor: createCursorEnemy(width, height),
    creatures: [],
    particles: createParticlePool(),
    particleCursor: 0,
    hitstop: 0,
    trauma: 0,
    elapsed: 0,
    physicsTick: 0,
    accumulator: 0,
    inputCharge: createInputChargeState(),
  };
}

export function resetSimulationState(sim: SimulationState, width: number, height: number): void {
  const floorY = height - TASKBAR_HEIGHT;
  sim.world = createDesktopWorld(width, height);
  sim.player = createStickman('player', Math.min(width * 0.28, 300), floorY);
  sim.redPlayer = createStickman('red', Math.min(width * 0.38, 410), floorY);
  sim.partner = createStickman('partner', Math.min(width * 0.62, 760), floorY);
  sim.yellowPlayer = null;
  sim.greenPlayer = null;
  sim.cursor = createCursorEnemy(width, height);
  sim.creatures = [];
  sim.hitstop = 0;
  sim.trauma = 0;
  sim.accumulator = 0;
}

export function configureRoomStageActors(
  sim: SimulationState,
  selectedCharacters: StageCharacterId[]
): void {
  const floorY = sim.world.height - TASKBAR_HEIGHT;
  sim.yellowPlayer = selectedCharacters.includes('yellow')
    ? createStickman('yellow', Math.min(sim.world.width * 0.72, 900), floorY)
    : null;
  sim.greenPlayer = selectedCharacters.includes('green')
    ? createStickman('green', Math.min(sim.world.width * 0.18, 190), floorY)
    : null;
}

export function getAllSimulationStickmen(sim: SimulationState): Stickman[] {
  const list: Stickman[] = [sim.player, sim.redPlayer, sim.partner];
  if (sim.yellowPlayer) list.push(sim.yellowPlayer);
  if (sim.greenPlayer) list.push(sim.greenPlayer);
  return list;
}

export function resizeSimulationActors(
  sim: SimulationState,
  oldHeight: number,
  newHeight: number
): void {
  const deltaY = newHeight - oldHeight;

  getAllSimulationStickmen(sim).forEach((st) => {
    if (st.eliminated) return;
    if (!st.trappedInBin && st.grounded && Math.abs(deltaY) > 1) {
      (Object.keys(st.points) as Array<keyof typeof st.points>).forEach((k) => {
        st.points[k].y += deltaY;
        st.points[k].prevY += deltaY;
      });
    }
    clampStickmanToViewport(st, sim.world.width, sim.world.height);
  });

  for (const creature of sim.creatures) {
    clampCreatureToViewport(creature, sim.world.width, sim.world.height);
  }
  for (const sw of sim.cursor.droppedSwords) {
    clampSwordToViewport(sw, sim.world.width, sim.world.height);
  }
}

export function spawnBurst(
  sim: SimulationState,
  x: number,
  y: number,
  count: number,
  color: string,
  speed = 160,
  kind: 'dust' | 'spark' | 'ring' = 'dust'
): void {
  for (let i = 0; i < count; i++) {
    const pt = sim.particles[sim.particleCursor];
    sim.particleCursor = (sim.particleCursor + 1) % PARTICLE_POOL_SIZE;
    const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.6;
    const mag = kind === 'ring' ? 0 : speed * (0.4 + Math.random() * 0.8);
    pt.active = true;
    pt.x = x;
    pt.y = y;
    pt.vx = Math.cos(angle) * mag;
    pt.vy = Math.sin(angle) * mag - (kind === 'dust' ? 40 : 0);
    pt.size = kind === 'ring' ? 8 : 2.5 + Math.random() * 2.8;
    pt.alpha = 1;
    pt.life = 0;
    pt.maxLife = kind === 'ring' ? 0.34 : 0.25 + Math.random() * 0.22;
    pt.color = color;
    pt.kind = kind;
  }
}

export function stepParticlesAndEffects(sim: SimulationState, dt: number): void {
  if (sim.trauma > 0) {
    sim.trauma = Math.max(0, sim.trauma - dt * 2.6);
  }

  for (let i = 0; i < sim.particles.length; i++) {
    const pt = sim.particles[i];
    if (!pt.active) continue;
    pt.life += dt;
    if (pt.life >= pt.maxLife) {
      pt.active = false;
      continue;
    }
    const progress = pt.life / pt.maxLife;
    if (pt.kind === 'ring') {
      pt.size += dt * 110;
    } else {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 420 * dt;
    }
    pt.alpha = 1 - progress;
  }
}

export function getActiveStickmanActor(
  sim: SimulationState,
  activeCharacter: CharacterId | StageCharacterId
): Stickman {
  if (activeCharacter === 'red') return sim.redPlayer;
  if (activeCharacter === 'blue') return sim.partner;
  if (activeCharacter === 'yellow' && sim.yellowPlayer) return sim.yellowPlayer;
  if (activeCharacter === 'green' && sim.greenPlayer) return sim.greenPlayer;
  return sim.player;
}

function toAllyInfo(st: Stickman) {
  return {
    x: st.points.pelvis.x,
    y: st.points.pelvis.y,
    facing: st.facing,
    insideWindowId: st.insideWindowId,
    hasSword: st.hasSword,
    isPunching: st.attackTimer > 0.04,
    isSwingingSword: st.swordSwingTimer > 0.04,
    isDashing: st.dashTimer > 0,
    isHangKicking: st.hangKickTimer > 0.04,
    kickFootX: (st.facing === 1 ? st.points.rFoot : st.points.lFoot).x,
    kickFootY: (st.facing === 1 ? st.points.rFoot : st.points.lFoot).y,
  };
}

/**
 * Advances one deterministic fixed-timestep simulation tick (`FIXED_PHYSICS_DT = 1/60`).
 */
export function stepFixedSimulationTick(
  sim: SimulationState,
  phase: GamePhase,
  activeCharacter: CharacterId | StageCharacterId,
  rawInput: RawInputSnapshot,
  controls: ControlBindings,
  allowAttackThrow: boolean,
  sounds: SoundEffect[],
  cursorEnabled = true
): void {
  const dt = FIXED_PHYSICS_DT;
  sim.physicsTick += 1;

  if (phase === 'title') {
    stepDesktopWorld(sim.world, dt);
    for (const st of getAllSimulationStickmen(sim)) {
      const peer = st === sim.partner ? sim.player : sim.partner;
      stepStickmanPhysics(st, sim.world, IDLE_INPUT, dt, peer);
      clampStickmanToViewport(st, sim.world.width, sim.world.height);
    }
    return;
  }

  if (phase !== 'playing') return;

  const activeStickman = getActiveStickmanActor(sim, activeCharacter);
  const activeHasCarriedItem = Boolean(
    activeStickman.hasWarningBanner ||
      activeStickman.hasBrush ||
      activeStickman.hasPaintTool ||
      activeStickman.hasLetter ||
      activeStickman.warningPickupReach?.active ||
      activeStickman.brushPickupReach?.active ||
      activeStickman.paintToolPickupReach?.active ||
      activeStickman.letterPickupReach?.active ||
      sim.world.browser.warningBanner.grabHoldSource != null ||
      sim.world.warningEntities.some((w) => w.grabHoldSource != null) ||
      sim.world.notepad?.grabHoldLetterId != null
  );
  const resolved = resolvePlayerInputIntent(
    rawInput,
    sim.inputCharge,
    controls,
    allowAttackThrow,
    true,
    activeStickman.hasSword,
    dt,
    activeHasCarriedItem,
    Boolean(activeStickman.hasPaintTool)
  );
  // Consume discrete tap edges only when an actual fixed physics tick executes
  clearRawInputEdges(rawInput);

  stepDesktopWorld(sim.world, dt);

  if (!resolved.intent.interactHeld) {
    endBrowserSearchPress(sim.world, 'stickman');
  }
  if (resolved.intent.interactPressed) {
    const hlTarget = getHighlightedInteractTarget(sim.world, activeStickman);
    tryStartStickmanInteract(sim.world, activeStickman);
    if (hlTarget?.kind === 'browserSearch' && !activeStickman.hasLetter) {
      beginBrowserSearchPress(sim.world, 'stickman');
    }
  }

  const allStickmen = getAllSimulationStickmen(sim);

  const pEvents = stepStickmanPhysics(
    sim.player,
    sim.world,
    activeCharacter === 'orange' ? resolved.intent : IDLE_INPUT,
    dt,
    sim.partner
  );

  const rEvents = stepStickmanPhysics(
    sim.redPlayer,
    sim.world,
    activeCharacter === 'red' ? resolved.intent : IDLE_INPUT,
    dt,
    sim.partner
  );

  const bEvents = stepStickmanPhysics(
    sim.partner,
    sim.world,
    activeCharacter === 'blue' ? resolved.intent : IDLE_INPUT,
    dt,
    sim.player
  );

  const yEvents = sim.yellowPlayer
    ? stepStickmanPhysics(
        sim.yellowPlayer,
        sim.world,
        activeCharacter === 'yellow' ? resolved.intent : IDLE_INPUT,
        dt,
        sim.player
      )
    : null;

  const gEvents = sim.greenPlayer
    ? stepStickmanPhysics(
        sim.greenPlayer,
        sim.world,
        activeCharacter === 'green' ? resolved.intent : IDLE_INPUT,
        dt,
        sim.player
      )
    : null;

  const otherStickmen = allStickmen.filter((st) => st !== activeStickman);

  const cEvents = stepCursorAndCreatures(
    sim.cursor,
    sim.creatures,
    sim.world,
    activeStickman,
    dt,
    resolved.pickThrowInput,
    otherStickmen.map(toAllyInfo),
    activeStickman,
    resolved.attackThrowInput,
    allStickmen,
    cursorEnabled
  );

  const dockR = sim.world.browser.secretBrush.dockRect;
  const isBrushDockUnoccluded =
    dockR.width > 4 &&
    !isPointOccludedByFrontWindow(
      sim.world,
      'browser',
      dockR.x + dockR.width * 0.5,
      dockR.y + dockR.height * 0.5
    );
  const brushEvents = stepSecretBrushPhysics(
    sim.world,
    allStickmen,
    activeStickman,
    {
      pressed: resolved.intent.pickThrowPressed,
      rawHeld: resolved.pickThrowHeld,
      aimX: resolved.intent.throwAimX ?? activeStickman.facing,
      aimY: resolved.intent.throwAimY ?? 0,
      attackThrowHeld: resolved.attackCarryThrowHeld,
      attackThrowReleased: resolved.attackCarryThrowReleased,
    },
    isBrushDockUnoccluded,
    dt
  );

  const warnR = sim.world.browser.warningBoxRect;
  const isWarningDockUnoccluded =
    warnR.width > 4 &&
    !isPointOccludedByFrontWindow(
      sim.world,
      'browser',
      warnR.x + warnR.width * 0.5,
      warnR.y + warnR.height * 0.5
    );
  const warningEvents = stepWarningBannerPhysics(
    sim.world,
    allStickmen,
    activeStickman,
    {
      pressed: resolved.intent.pickThrowPressed,
      rawHeld: resolved.pickThrowHeld,
      aimX: resolved.intent.throwAimX ?? activeStickman.facing,
      aimY: resolved.intent.throwAimY ?? 0,
      attackThrowHeld: resolved.attackCarryThrowHeld,
      attackThrowReleased: resolved.attackCarryThrowReleased,
    },
    isWarningDockUnoccluded,
    dt,
    sim.cursor,
    sim.creatures
  );

  const paintApp = sim.world.apps.find((a) => a.id === 'paint');
  const paintRailR = sim.world.paint.layout.toolRailRect;
  const isPaintDockUnoccluded = Boolean(
    paintApp &&
      (paintApp.status === 'open' || paintApp.status === 'opening') &&
      paintApp.animProgress > 0.45 &&
      paintRailR.width > 4 &&
      !isPointOccludedByFrontWindow(
        sim.world,
        'paint',
        paintRailR.x + paintRailR.width * 0.5,
        paintRailR.y + paintRailR.height * 0.5
      )
  );
  const paintEvents = stepPaintToolPhysics(
    sim.world,
    allStickmen,
    activeStickman,
    {
      pressed: resolved.intent.pickThrowPressed,
      rawHeld: resolved.pickThrowHeld,
      aimX: resolved.intent.throwAimX ?? activeStickman.facing,
      aimY: resolved.intent.throwAimY ?? 0,
      attackUsePressed: resolved.intent.attackPressed,
      attackUseHeld: resolved.attackHeld,
    },
    isPaintDockUnoccluded,
    dt,
    sim.cursor,
    sim.creatures
  );
  stepInkDripsAndPuddles(sim.world, allStickmen, sim.creatures, dt);

  const notepadApp = sim.world.apps.find((a) => a.id === 'notepad');
  const isNotepadDockUnoccluded = Boolean(
    notepadApp &&
      (notepadApp.status === 'open' || notepadApp.status === 'opening') &&
      notepadApp.currentRect.width > 20
  );
  const letterEvents = stepNotepadLetterPhysics(
    sim.world,
    allStickmen,
    activeStickman,
    {
      pressed: resolved.intent.pickThrowPressed,
      rawHeld: resolved.pickThrowHeld,
      aimX: resolved.intent.throwAimX ?? activeStickman.facing,
      aimY: resolved.intent.throwAimY ?? 0,
      attackThrowHeld: resolved.attackCarryThrowHeld,
      attackThrowReleased: resolved.attackCarryThrowReleased,
    },
    isNotepadDockUnoccluded,
    dt
  );

  // If a grab/pull started mid-hold on this frame, ensure sword throw charge never triggers
  if (
    activeStickman.hasWarningBanner ||
    activeStickman.hasBrush ||
    activeStickman.hasPaintTool ||
    activeStickman.hasLetter ||
    activeStickman.warningPickupReach?.active ||
    activeStickman.brushPickupReach?.active ||
    activeStickman.paintToolPickupReach?.active ||
    activeStickman.letterPickupReach?.active ||
    sim.world.browser.warningBanner.grabHoldSource != null ||
    sim.world.warningEntities.some((w) => w.grabHoldSource != null) ||
    sim.world.notepad?.grabHoldLetterId != null
  ) {
    sim.inputCharge.pickThrowStartedWithSword = false;
    sim.inputCharge.pickThrowHoldTime = 0;
  }

  stepSystemMetrics(
    sim.world,
    sim.creatures.filter((c) => c.status === 'active').length,
    sim.cursor.mode !== 'stalk',
    dt,
    { cursor: sim.cursor, creatures: sim.creatures }
  );

  finalizeInputChargeAfterStep(
    rawInput,
    sim.inputCharge,
    resolved.pickThrowHeld,
    resolved.attackHeld
  );

  if (cEvents.grabbedPlayer) {
    sounds.push('cursorGrab');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 7, '#FB923C', 130, 'spark');
  }
  if (cEvents.threwPlayer) {
    sounds.push('dash');
    sim.trauma = Math.min(1, sim.trauma + 0.28);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 10, '#FDBA74', 200, 'spark');
  }
  if (cEvents.openedAppId) {
    sounds.push('windowOpen');
    sim.trauma = Math.min(1, sim.trauma + 0.22);
  }
  if (cEvents.toggledStartMenu) {
    sounds.push('startToggle');
  }
  if (cEvents.crushedAtEdge) {
    sounds.push('hurt');
    sim.hitstop = 0.045;
    sim.trauma = Math.min(1, sim.trauma + 0.45);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#EF4444', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 12, '#FCA5A5', 220, 'spark');
  } else if (cEvents.smashedPlayer) {
    sounds.push('hurt');
    sim.hitstop = 0.03;
    sim.trauma = Math.min(1, sim.trauma + 0.3);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 8, '#F87171', 180, 'spark');
  }
  if (cEvents.completedStep) {
    sounds.push('drawStroke');
  }
  if (cEvents.interruptedDrawing) {
    sim.hitstop = Math.max(sim.hitstop, 0.035);
    sim.trauma = Math.min(1, sim.trauma + 0.22);
    if (!cEvents.awakenedCreature) {
      sounds.push('attack');
      spawnBurst(sim, cEvents.impactX, cEvents.impactY, 10, '#EF4444', 180, 'spark');
    }
  }
  if (cEvents.awakenedCreature) {
    sounds.push('creatureAwake');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#FB923C', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 9, '#94A3B8', 150, 'spark');
  }
  if (cEvents.creatureHitPlayer) {
    sounds.push('hurt');
    sim.trauma = Math.min(1, sim.trauma + 0.25);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 8, '#EF4444', 160, 'spark');
  }
  if (cEvents.creatureDispelled) {
    // Hit particles on drawn enemies remain disabled as requested
    sounds.push('windowClose');
  }
  if (cEvents.playerHitCreature) {
    // Hit particles on drawn enemies remain disabled as requested
    sim.hitstop = 0.032;
    sim.trauma = Math.min(1, sim.trauma + 0.18);
  }
  if (cEvents.pickedUpSword) {
    sounds.push('swordPickup');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#38BDF8', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 10, '#E2E8F0', 180, 'spark');
  }
  if (cEvents.threwSword) {
    sounds.push('swordSwing');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 6, '#94A3B8', 140, 'spark');
  }
  if (cEvents.capturedInBin) {
    sounds.push('cursorGrab');
    sim.trauma = Math.min(1, sim.trauma + 0.25);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 10, '#FB923C', 170, 'spark');
  }
  if (cEvents.openedContextMenu) {
    sounds.push('startToggle');
  }
  if (cEvents.menuOptionTriggered && !cEvents.deletedPlayer && !cEvents.rescuedPlayer && !cEvents.promotedPlayer) {
    sounds.push('startToggle');
  }
  if (cEvents.deletedPlayer) {
    sounds.push('windowClose');
    sim.hitstop = 0.05;
    sim.trauma = Math.min(1, sim.trauma + 0.45);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#EF4444', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 14, '#FCA5A5', 220, 'spark');
  }
  if (cEvents.hitRecycleBin && !cEvents.rescuedPlayer) {
    sounds.push('attack');
    sim.trauma = Math.min(1, sim.trauma + 0.16);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 8, '#FBBF24', 150, 'spark');
  }
  if (cEvents.rescuedPlayer) {
    sounds.push('coopLaunch');
    sim.hitstop = 0.04;
    sim.trauma = Math.min(1, sim.trauma + 0.3);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#34D399', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 14, '#6EE7B7', 230, 'spark');
  }
  if (cEvents.promotedPlayer) {
    sounds.push('swordPickup');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#FBBF24', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 12, '#FDE68A', 200, 'spark');
  }
  if (cEvents.cursorDistracted) {
    sounds.push('hurt');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 8, '#EF4444', 160, 'spark');
  }
  if (cEvents.selectionBoxTrapped) {
    sounds.push('cursorGrab');
    sim.trauma = Math.min(1, sim.trauma + 0.24);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#38BDF8', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 10, '#7DD3FC', 170, 'spark');
  }
  if (cEvents.selectionBoxBroken) {
    sounds.push('coopLaunch');
    sim.hitstop = 0.04;
    sim.trauma = Math.min(1, sim.trauma + 0.32);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#38BDF8', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 16, '#BAE6FD', 240, 'spark');
  }
  if (cEvents.paintBoxTrapped) {
    sounds.push('cursorGrab');
    sim.trauma = Math.min(1, sim.trauma + 0.22);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#8B5CF6', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 8, '#C4B5FD', 150, 'spark');
  }
  if (cEvents.paintBoxReinforced) {
    sounds.push('windowOpen');
    sim.trauma = Math.min(1, sim.trauma + 0.26);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#7C3AED', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 12, '#DDD6FE', 190, 'spark');
  }
  if (cEvents.paintBoxBroken) {
    sounds.push('coopLaunch');
    sim.hitstop = 0.04;
    sim.trauma = Math.min(1, sim.trauma + 0.3);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#8B5CF6', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 14, '#EDE9FE', 220, 'spark');
  }
  if (cEvents.hitDownloadedFile && !cEvents.spawnedVirus) {
    sounds.push('attack');
    sim.trauma = Math.min(1, sim.trauma + 0.16);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 10, '#F59E0B', 170, 'spark');
  }
  if (cEvents.spawnedVirus) {
    sounds.push('creatureAwake');
    sim.hitstop = 0.048;
    sim.trauma = Math.min(1, sim.trauma + 0.36);
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 1, '#EF4444', 0, 'ring');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 16, '#10B981', 230, 'spark');
    spawnBurst(sim, cEvents.impactX, cEvents.impactY, 10, '#F43F5E', 190, 'spark');
  }
  if (brushEvents.pickedUpBrush) {
    sounds.push('swordPickup');
    spawnBurst(sim, brushEvents.impactX, brushEvents.impactY, 5, '#F59E0B', 110, 'spark');
  }
  if (brushEvents.threwBrush) {
    sounds.push('swordSwing');
    spawnBurst(sim, brushEvents.impactX, brushEvents.impactY, 5, '#38BDF8', 120, 'spark');
  }
  if (brushEvents.returnedToBrowser) {
    sounds.push('startToggle');
    spawnBurst(sim, brushEvents.impactX, brushEvents.impactY, 6, '#10B981', 120, 'spark');
  }
  if (warningEvents.pickedUpBanner) {
    sounds.push('swordPickup');
    spawnBurst(sim, warningEvents.impactX, warningEvents.impactY, 6, '#EF4444', 120, 'spark');
  }
  if (warningEvents.threwBanner) {
    sounds.push('swordSwing');
    spawnBurst(sim, warningEvents.impactX, warningEvents.impactY, 6, '#FCA5A5', 130, 'spark');
  }
  if (warningEvents.hitCursor) {
    sounds.push('hurt');
    sim.hitstop = Math.max(sim.hitstop, 0.032);
    sim.trauma = Math.min(1, sim.trauma + 0.22);
    spawnBurst(sim, warningEvents.impactX, warningEvents.impactY, 1, '#FFFFFF', 0, 'ring');
    spawnBurst(sim, warningEvents.impactX, warningEvents.impactY, 10, '#EF4444', 180, 'spark');
  }
  if (warningEvents.shatteredBanner) {
    sounds.push('coopLaunch');
    sim.hitstop = Math.max(sim.hitstop, 0.036);
    sim.trauma = Math.min(1, sim.trauma + 0.26);
  }
  if (letterEvents.pickedUpLetter || letterEvents.caughtLetter) {
    sounds.push('swordPickup');
    spawnBurst(sim, letterEvents.impactX, letterEvents.impactY, 5, '#38BDF8', 100, 'spark');
  }
  if (letterEvents.threwLetter) {
    sounds.push('swordSwing');
    spawnBurst(sim, letterEvents.impactX, letterEvents.impactY, 4, '#93C5FD', 110, 'spark');
  }
  if (letterEvents.placedLetter) {
    sounds.push('startToggle');
    spawnBurst(sim, letterEvents.impactX, letterEvents.impactY, 7, '#10B981', 120, 'spark');
  }
  if (paintEvents.pickedUpTool) {
    sounds.push('swordPickup');
    spawnBurst(sim, paintEvents.impactX, paintEvents.impactY, 6, '#38BDF8', 115, 'spark');
  }
  if (paintEvents.threwTool) {
    sounds.push('swordSwing');
    spawnBurst(sim, paintEvents.impactX, paintEvents.impactY, 5, '#7DD3FC', 125, 'spark');
  }
  if (paintEvents.sprayedWater) {
    sounds.push('dash');
  }
  if (paintEvents.erasedStroke || paintEvents.usedOtherTool) {
    sounds.push('attack');
  }
  if (paintEvents.meltedPart) {
    sim.trauma = Math.min(1, sim.trauma + 0.12);
  }
  if (paintEvents.dispelledCreature) {
    sounds.push('windowClose');
    sim.hitstop = Math.max(sim.hitstop, 0.032);
    sim.trauma = Math.min(1, sim.trauma + 0.22);
  }
  for (const hp of paintEvents.hitParticles) {
    spawnBurst(sim, hp.x, hp.y, hp.count, hp.color, hp.speed, hp.kind ?? 'spark');
  }

  const emitStickmanFeedback = (
    st: Stickman,
    ev: ReturnType<typeof stepStickmanPhysics>,
    sparkColor: string
  ) => {
    const footX = (st.points.lFoot.x + st.points.rFoot.x) * 0.5;
    const footY = Math.max(st.points.lFoot.y, st.points.rFoot.y);

    if (ev.attacked) {
      sounds.push(st.hasSword ? 'swordSwing' : 'attack');
    }
    if (ev.coopLaunched) {
      sounds.push('coopLaunch');
      spawnBurst(sim, st.points.pelvis.x, st.points.pelvis.y + 20, 1, '#38BDF8', 0, 'ring');
      spawnBurst(sim, st.points.pelvis.x, st.points.pelvis.y + 20, 10, '#E0F2FE', 180, 'spark');
    }
    if (ev.risingLaunched) {
      sounds.push('coopLaunch');
      spawnBurst(sim, footX, footY, 10, '#FBBF24', 190, 'spark');
    }
    if (ev.ceilingHurt) {
      sounds.push('hurt');
      sim.hitstop = 0.05;
      sim.trauma = Math.min(1, sim.trauma + 0.45);
      spawnBurst(sim, st.points.head.x, st.points.head.y, 1, '#EF4444', 0, 'ring');
      spawnBurst(sim, st.points.head.x, st.points.head.y, 12, '#FCA5A5', 220, 'spark');
    }
    if (ev.jumped) {
      sounds.push('jump');
      spawnBurst(sim, footX, footY, 5, '#CBD5E1', 90, 'dust');
    }
    if (ev.wallJumped) {
      sounds.push('wallJump');
      spawnBurst(sim, st.points.chest.x, st.points.chest.y, 6, sparkColor, 130, 'spark');
    }
    if (ev.dashed) {
      sounds.push('dash');
    }
    if (ev.landed) {
      sounds.push('land');
      spawnBurst(sim, footX, footY, 5, '#94A3B8', 85, 'dust');
    }
  };

  emitStickmanFeedback(sim.player, pEvents, '#FF6B2B');
  emitStickmanFeedback(sim.redPlayer, rEvents, '#EF4444');
  emitStickmanFeedback(sim.partner, bEvents, '#38BDF8');
  if (sim.yellowPlayer && yEvents) {
    emitStickmanFeedback(sim.yellowPlayer, yEvents, '#FACC15');
  }
  if (sim.greenPlayer && gEvents) {
    emitStickmanFeedback(sim.greenPlayer, gEvents, '#22C55E');
  }

  let interactRes: StickmanWorldFeedback = {
    openedAppId: null,
    minimizedAppId: null,
    maximizedAppId: null,
    restoredAppId: null,
    closedAppId: null,
    toggledStartMenu: false,
    browserInteracted: false,
  };
  for (const st of allStickmen) {
    const reach = st.interactReach;
    if (reach && reach.active && !reach.triggered && reach.elapsed >= reach.duration * 0.42) {
      reach.triggered = true;
      interactRes = executeInteractTarget(sim.world, reach, st);
      break;
    }
  }

  if (interactRes.openedAppId) {
    sounds.push('windowOpen');
    sim.trauma = Math.min(1, sim.trauma + 0.25);
    const app = sim.world.apps.find((a) => a.id === interactRes.openedAppId);
    if (app) {
      spawnBurst(
        sim,
        app.taskbarRect.x + app.taskbarRect.width * 0.5,
        app.taskbarRect.y,
        10,
        app.accent,
        180,
        'spark'
      );
    }
  } else if (interactRes.minimizedAppId) {
    sounds.push('startToggle');
    const app = sim.world.apps.find((a) => a.id === interactRes.minimizedAppId);
    if (app) {
      const mb = app.minimizeButtonRect;
      spawnBurst(sim, mb.x + mb.width * 0.5, mb.y + mb.height * 0.5, 1, '#60A5FA', 0, 'ring');
      spawnBurst(sim, mb.x + mb.width * 0.5, mb.y + mb.height * 0.5, 10, '#93C5FD', 180, 'spark');
    }
  } else if (interactRes.maximizedAppId || interactRes.restoredAppId) {
    sounds.push('startToggle');
    const targetAppId = interactRes.maximizedAppId ?? interactRes.restoredAppId;
    const app = sim.world.apps.find((a) => a.id === targetAppId);
    if (app) {
      const xb = app.maximizeButtonRect;
      spawnBurst(sim, xb.x + xb.width * 0.5, xb.y + xb.height * 0.5, 1, '#34D399', 0, 'ring');
      spawnBurst(sim, xb.x + xb.width * 0.5, xb.y + xb.height * 0.5, 10, '#6EE7B7', 180, 'spark');
    }
  } else if (interactRes.closedAppId) {
    sounds.push('windowClose');
    sim.hitstop = 0.045;
    sim.trauma = Math.min(1, sim.trauma + 0.42);
    const app = sim.world.apps.find((a) => a.id === interactRes.closedAppId);
    if (app) {
      const cb = app.closeButtonRect;
      spawnBurst(sim, cb.x + cb.width * 0.5, cb.y + cb.height * 0.5, 1, '#EF4444', 0, 'ring');
      spawnBurst(sim, cb.x + cb.width * 0.5, cb.y + cb.height * 0.5, 14, '#FCA5A5', 240, 'spark');
    }
  } else if (interactRes.toggledStartMenu || interactRes.browserInteracted) {
    sounds.push('startToggle');
  }

  const sb = sim.world.browser.scrollbar;
  if (sb.heldButton && sb.holdSource === 'stickman') {
    const browserApp = sim.world.apps.find((a) => a.id === 'browser');
    const activeTab = getActiveBrowserTab(sim.world);
    const heldRect = sb.heldButton === 'up' ? sb.upButtonRect : sb.downButtonRect;
    const btnCx = heldRect.x + heldRect.width * 0.5;
    const btnCy = heldRect.y + heldRect.height * 0.5;
    const p = activeStickman.points;
    const minDist = Math.min(
      Math.hypot(p.pelvis.x - btnCx, p.pelvis.y - btnCy),
      Math.hypot(p.lHand.x - btnCx, p.lHand.y - btnCy),
      Math.hypot(p.rHand.x - btnCx, p.rHand.y - btnCy),
      Math.hypot(p.lFoot.x - btnCx, p.lFoot.y - btnCy),
      Math.hypot(p.rFoot.x - btnCx, p.rFoot.y - btnCy),
      Math.hypot(p.chest.x - btnCx, p.chest.y - btnCy)
    );
    if (
      !resolved.intent.interactHeld ||
      activeStickman.hurtTimer > 0 ||
      activeStickman.cursorGrabbed ||
      activeStickman.eliminated ||
      !browserApp ||
      browserApp.status !== 'open' ||
      activeTab.pageKind !== 'content' ||
      heldRect.width <= 4 ||
      minDist > 60
    ) {
      endBrowserScrollbarPress(sim.world);
    }
  }

  for (const st of allStickmen) {
    if (!st.eliminated) {
      clampStickmanToViewport(st, sim.world.width, sim.world.height);
    }
  }
}

/**
 * Advances simulation using a fixed-timestep accumulator (`FIXED_PHYSICS_DT = 1/60`)
 * so movement, wall-cling/drop, sword throws, and animation states behave identically
 * across 30Hz, 60Hz, 120Hz+, or variable-FPS devices.
 */
export function stepSimulationFrame(
  sim: SimulationState,
  rawDt: number,
  phase: GamePhase,
  activeCharacter: CharacterId | StageCharacterId,
  rawInput: RawInputSnapshot,
  controls: ControlBindings,
  allowAttackThrow: boolean,
  isModalBlocking = false,
  cursorEnabled = true
): SimulationStepResult {
  const dt = Math.min(Math.max(rawDt, 0.0005), 0.05);
  const sounds: SoundEffect[] = [];

  if (phase === 'paused' || isModalBlocking) {
    sim.accumulator = 0;
    return { stepsExecuted: 0, sounds };
  }

  sim.elapsed += dt;
  stepParticlesAndEffects(sim, dt);

  sim.accumulator = Math.min(sim.accumulator + dt, MAX_ACCUMULATED_DT);
  let stepsExecuted = 0;

  while (sim.accumulator >= FIXED_PHYSICS_DT && stepsExecuted < MAX_SUBSTEPS_PER_FRAME) {
    sim.accumulator -= FIXED_PHYSICS_DT;
    stepsExecuted += 1;

    if (sim.hitstop > 0) {
      sim.hitstop = Math.max(0, sim.hitstop - FIXED_PHYSICS_DT);
    } else {
      stepFixedSimulationTick(
        sim,
        phase,
        activeCharacter,
        rawInput,
        controls,
        allowAttackThrow,
        sounds,
        cursorEnabled
      );
    }
  }

  return { stepsExecuted, sounds };
}

function serializeStickmanActor(
  id: CharacterId,
  st: Stickman
): SerializableActorSnapshot {
  const vx = (st.points.pelvis.x - st.points.pelvis.prevX) / (FIXED_PHYSICS_DT / 4);
  const vy = (st.points.pelvis.y - st.points.pelvis.prevY) / (FIXED_PHYSICS_DT / 4);
  return {
    characterId: id,
    x: st.points.pelvis.x,
    y: st.points.pelvis.y,
    vx,
    vy,
    facing: st.facing,
    grounded: st.grounded,
    wallClingSide: st.wallClingSide,
    actionState: st.actionState ?? 'idle',
    visualProfile: st.visualProfile ?? getCharacterVisualProfile(id),
    hasSword: st.hasSword,
    hp: st.hp,
    maxHp: st.maxHp,
  };
}

/**
 * Produces a lightweight, JSON-serializable state snapshot for future
 * multiplayer state synchronization and debugging.
 */
export function buildMultiplayerStateSnapshot(
  sim: SimulationState,
  activeCharacter: CharacterId
): SerializableSimulationSnapshot {
  return {
    physicsTick: sim.physicsTick,
    elapsed: sim.elapsed,
    activeCharacter,
    openWindows: sim.world.openCount,
    closedWindows: sim.world.closedCount,
    actors: {
      orange: serializeStickmanActor('orange', sim.player),
      red: serializeStickmanActor('red', sim.redPlayer),
      blue: serializeStickmanActor('blue', sim.partner),
    },
  };
}
