import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud, TouchActionKey } from './components/GameHud';
import { PlayableCharacterId, TitleOverlay } from './components/TitleOverlay';
import { soundEngine } from './game/audio';
import { createCursorEnemy, stepCursorAndCreatures } from './game/cursorAi';
import {
  createDesktopWorld,
  executeInteractTarget,
  layoutDesktopWorld,
  stepDesktopWorld,
  StickmanWorldFeedback,
  TASKBAR_HEIGHT,
  tryStartStickmanInteract,
} from './game/desktopState';
import {
  createFluidStick,
  FluidStickState,
  renderFluidStick,
  stepFluidStick,
} from './game/fluidStick';
import { createStickman, stepStickmanPhysics } from './game/physics';
import {
  renderCursorEnemy,
  renderDesktopBackground,
  renderDrawnCreatures,
  renderParticles,
  renderStartMenu,
  renderStickman,
  renderTaskbar,
  renderWindowsLayered,
} from './game/renderer';
import {
  CursorEnemyState,
  DesktopWorld,
  DrawnCreatureState,
  GamePhase,
  HudSnapshot,
  InputState,
  Particle,
  Stickman,
} from './game/types';

const PARTICLE_POOL_SIZE = 96;

const IDLE_INPUT: InputState = {
  left: false,
  right: false,
  up: false,
  down: false,
  downPressed: false,
  jumpPressed: false,
  jumpHeld: false,
  dashPressed: false,
  attackPressed: false,
  interactPressed: false,
  pickThrowPressed: false,
  coopPressed: false,
};

function createParticlePool(): Particle[] {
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

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [showTouchControls, setShowTouchControls] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(pointer: coarse)').matches;
    }
    return false;
  });

  const [muted, setMuted] = useState<boolean>(false);

  const initialAutoStart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [hud, setHud] = useState<HudSnapshot>({
    phase: initialAutoStart ? 'playing' : 'title',
    openWindows: 0,
    closedTotal: 0,
    hp: 100,
    maxHp: 100,
  });

  const [activeCharacter, setActiveCharacter] = useState<PlayableCharacterId>('orange');
  const activeCharacterRef = useRef<PlayableCharacterId>('orange');

  const handleSelectCharacter = useCallback((char: PlayableCharacterId) => {
    activeCharacterRef.current = char;
    setActiveCharacter(char);
  }, []);

  const phaseRef = useRef<GamePhase>(initialAutoStart ? 'playing' : 'title');

  const simRef = useRef<{
    world: DesktopWorld;
    player: Stickman;
    partner: Stickman;
    fluidStick: FluidStickState;
    cursor: CursorEnemyState;
    creatures: DrawnCreatureState[];
    particles: Particle[];
    particleCursor: number;
    hitstop: number;
    trauma: number;
    elapsed: number;
    keysHeld: Set<string>;
    keysJustPressed: Set<string>;
    touchHeld: Record<TouchActionKey, boolean>;
    touchJustPressed: Record<TouchActionKey, boolean>;
    pickThrowHoldTime: number;
    prevPickThrowHeld: boolean;
    pickThrowStartedWithSword: boolean;
    attackHoldTime: number;
    prevAttackHeld: boolean;
    attackStartedWithSword: boolean;
    touchAimX: number;
    touchAimY: number;
    clearTouchAimAfterFrame: boolean;
    chargedThrowAimX: number;
    chargedThrowAimY: number;
    chargedAimGraceTimer: number;
    lastHudKey: string;
    pausedRendered: boolean;
    viewScale: number;
    viewOffsetX: number;
    viewOffsetY: number;
    canvasCssW: number;
    canvasCssH: number;
  } | null>(null);

  const syncBodyState = useCallback((phase: GamePhase, openWindows: number) => {
    document.body.dataset.state = phase;
    document.body.dataset.openWindows = String(openWindows);
  }, []);

  const clearInputs = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    sim.keysHeld.clear();
    sim.keysJustPressed.clear();
    (Object.keys(sim.touchHeld) as TouchActionKey[]).forEach((k) => {
      sim.touchHeld[k] = false;
      sim.touchJustPressed[k] = false;
    });
    sim.pickThrowHoldTime = 0;
    sim.prevPickThrowHeld = false;
    sim.pickThrowStartedWithSword = false;
    sim.attackHoldTime = 0;
    sim.prevAttackHeld = false;
    sim.attackStartedWithSword = false;
    sim.touchAimX = 0;
    sim.touchAimY = 0;
    sim.clearTouchAimAfterFrame = false;
    sim.chargedThrowAimX = 0;
    sim.chargedThrowAimY = 0;
    sim.chargedAimGraceTimer = 0;
  }, []);

  const spawnBurst = useCallback(
    (
      x: number,
      y: number,
      count: number,
      color: string,
      speed = 160,
      kind: 'dust' | 'spark' | 'ring' = 'dust'
    ) => {
      const sim = simRef.current;
      if (!sim) return;
      for (let i = 0; i < count; i++) {
        const pt = sim.particles[sim.particleCursor];
        sim.particleCursor = (sim.particleCursor + 1) % PARTICLE_POOL_SIZE;
        const angle =
          (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.6;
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
    },
    []
  );

  const resetDesktopWorld = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    const w = sim.world.width;
    const h = sim.world.height;
    const floorY = h - TASKBAR_HEIGHT;
    sim.world = createDesktopWorld(w, h);
    sim.player = createStickman('player', Math.min(w * 0.28, 300), floorY);
    sim.partner = createStickman('partner', Math.min(w * 0.62, 760), floorY);
    sim.cursor = createCursorEnemy(w, h);
    sim.creatures = [];
    sim.hitstop = 0;
    sim.trauma = 0;
    clearInputs();
    syncBodyState(phaseRef.current, 0);
  }, [clearInputs, syncBodyState]);

  const startGame = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    phaseRef.current = 'playing';
    clearInputs();
    const openWin = simRef.current?.world.openCount ?? 0;
    syncBodyState('playing', openWin);
    setHud((prev) => ({ ...prev, phase: 'playing' }));
    soundEngine.play('startToggle');
  }, [clearInputs, syncBodyState]);

  const togglePause = useCallback(() => {
    if (phaseRef.current === 'title') return;
    const next: GamePhase = phaseRef.current === 'playing' ? 'paused' : 'playing';
    phaseRef.current = next;
    if (simRef.current) {
      simRef.current.pausedRendered = false;
    }
    clearInputs();
    syncBodyState(next, simRef.current?.world.openCount ?? 0);
    setHud((prev) => ({ ...prev, phase: next }));
  }, [clearInputs, syncBodyState]);

  const handleRestart = useCallback(() => {
    resetDesktopWorld();
    phaseRef.current = 'playing';
    syncBodyState('playing', 0);
    setHud({
      phase: 'playing',
      openWindows: 0,
      closedTotal: 0,
      hp: 100,
      maxHp: 100,
    });
    soundEngine.play('startToggle');
  }, [resetDesktopWorld, syncBodyState]);

  const handleReturnTitle = useCallback(() => {
    resetDesktopWorld();
    phaseRef.current = 'title';
    syncBodyState('title', 0);
    setHud({
      phase: 'title',
      openWindows: 0,
      closedTotal: 0,
      hp: 100,
      maxHp: 100,
    });
  }, [resetDesktopWorld, syncBodyState]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = soundEngine.toggleMute();
    setMuted(nextMuted);
  }, []);

  const handleTouchInput = useCallback((key: TouchActionKey, pressed: boolean) => {
    const sim = simRef.current;
    if (!sim) return;
    if (pressed && !sim.touchHeld[key]) {
      sim.touchJustPressed[key] = true;
    }
    sim.touchHeld[key] = pressed;
  }, []);

  const handleTouchAim = useCallback((x: number, y: number) => {
    const sim = simRef.current;
    if (!sim) return;
    if (x === 0 && y === 0) {
      if (sim.touchAimX !== 0 || sim.touchAimY !== 0) {
        sim.clearTouchAimAfterFrame = true;
      }
      return;
    }
    sim.touchAimX = x;
    sim.touchAimY = y;
    sim.clearTouchAimAfterFrame = false;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const initW = window.innerWidth || 1280;
    const initH = window.innerHeight || 720;
    const floorY = initH - TASKBAR_HEIGHT;

    simRef.current = {
      world: createDesktopWorld(initW, initH),
      player: createStickman('player', Math.min(initW * 0.28, 300), floorY),
      partner: createStickman('partner', Math.min(initW * 0.62, 760), floorY),
      fluidStick: createFluidStick(Math.min(initW * 0.45, 520), floorY),
      cursor: createCursorEnemy(initW, initH),
      creatures: [],
      particles: createParticlePool(),
      particleCursor: 0,
      hitstop: 0,
      trauma: 0,
      elapsed: 0,
      keysHeld: new Set<string>(),
      keysJustPressed: new Set<string>(),
      touchHeld: {
        left: false,
        down: false,
        right: false,
        jump: false,
        interact: false,
        pickThrow: false,
        attack: false,
        coop: false,
      },
      touchJustPressed: {
        left: false,
        down: false,
        right: false,
        jump: false,
        interact: false,
        pickThrow: false,
        attack: false,
        coop: false,
      },
      pickThrowHoldTime: 0,
      prevPickThrowHeld: false,
      pickThrowStartedWithSword: false,
      attackHoldTime: 0,
      prevAttackHeld: false,
      attackStartedWithSword: false,
      touchAimX: 0,
      touchAimY: 0,
      clearTouchAimAfterFrame: false,
      chargedThrowAimX: 0,
      chargedThrowAimY: 0,
      chargedAimGraceTimer: 0,
      lastHudKey: '',
      pausedRendered: false,
      viewScale: 1,
      viewOffsetX: 0,
      viewOffsetY: 0,
      canvasCssW: initW,
      canvasCssH: initH,
    };

    syncBodyState(phaseRef.current, 0);

    const resizeCanvas = () => {
      const sim = simRef.current;
      if (!sim) return;
      sim.pausedRendered = false;
      const oldH = sim.world.height;
      const rect = canvas.getBoundingClientRect();
      const vw = Math.max(320, Math.round(rect.width || window.innerWidth));
      const vh = Math.max(320, Math.round(rect.height || window.innerHeight));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);

      // Slightly widen desktop playfield & camera view while keeping crisp uniform scaling
      const targetScale = 0.69;
      let simW = Math.max(1420, Math.round(vw / targetScale));
      let simH = Math.max(780, Math.round(vh / targetScale));
      if (vw < vh * 1.32) {
        simW = Math.max(1340, vw);
        simH = Math.round(simW / 1.72);
      }
      const scale = Math.min(vw / simW, vh / simH);
      const offsetX = (vw - simW * scale) * 0.5;
      const offsetY = (vh - simH * scale) * 0.5;

      sim.viewScale = scale;
      sim.viewOffsetX = offsetX;
      sim.viewOffsetY = offsetY;
      sim.canvasCssW = vw;
      sim.canvasCssH = vh;

      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
      layoutDesktopWorld(sim.world, simW, simH);

      const deltaY = simH - oldH;
      if (Math.abs(deltaY) > 1) {
        [sim.player, sim.partner].forEach((st) => {
          if (st.grounded) {
            (Object.keys(st.points) as Array<keyof typeof st.points>).forEach((k) => {
              st.points[k].y += deltaY;
              st.points[k].prevY += deltaY;
            });
          }
        });
        if (sim.fluidStick.grounded) {
          sim.fluidStick.y += deltaY;
        }
      }
    };

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(canvas);

    const onKeyDown = (e: KeyboardEvent) => {
      const sim = simRef.current;
      if (!sim) return;

      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)
      ) {
        e.preventDefault();
      }

      if (phaseRef.current === 'title') {
        if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) {
          e.preventDefault();
          startGame();
          sim.keysHeld.add(e.code);
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (!e.repeat) togglePause();
        return;
      }
      if (e.code === 'KeyM' && !e.repeat) {
        handleToggleMute();
        return;
      }
      if (e.code === 'KeyR' && !e.repeat && phaseRef.current === 'playing') {
        handleRestart();
        return;
      }
      // Live in-game 3-character control switching (Tab or 1 / 2 / 3)
      if (!e.repeat && phaseRef.current === 'playing') {
        if (e.code === 'Tab') {
          e.preventDefault();
          const order: PlayableCharacterId[] = ['orange', 'blue', 'fluid'];
          const next = order[(order.indexOf(activeCharacterRef.current) + 1) % order.length];
          handleSelectCharacter(next);
          return;
        }
        if (e.code === 'Digit1') {
          handleSelectCharacter('orange');
          return;
        }
        if (e.code === 'Digit2') {
          handleSelectCharacter('blue');
          return;
        }
        if (e.code === 'Digit3') {
          handleSelectCharacter('fluid');
          return;
        }
      }

      if (e.repeat) {
        return;
      }
      if (!sim.keysHeld.has(e.code)) {
        sim.keysJustPressed.add(e.code);
      }
      sim.keysHeld.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const sim = simRef.current;
      if (!sim) return;
      sim.keysHeld.delete(e.code);
    };

    const onBlur = () => {
      clearInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onBlur);

    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const sim = simRef.current;
      if (!sim) return;
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      if (phaseRef.current !== 'paused') {
        sim.elapsed += dt;
      }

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

      if (sim.hitstop > 0) {
        sim.hitstop = Math.max(0, sim.hitstop - dt);
      } else if (phaseRef.current === 'playing') {
        const held = sim.keysHeld;
        const just = sim.keysJustPressed;
        const th = sim.touchHeld;
        const tj = sim.touchJustPressed;

        const activeChar = activeCharacterRef.current;
        const activeStickman = activeChar === 'blue' ? sim.partner : sim.player;
        const isStickmanSwordUser = activeChar === 'orange' || activeChar === 'blue';

        const HOLD_THROW_THRESHOLD = 0.20;
        const activeHasSword = isStickmanSwordUser
          ? activeStickman.hasSword
          : sim.fluidStick.hasSword;

        const pickThrowHeld =
          held.has('KeyG') ||
          held.has('KeyV') ||
          held.has('KeyH') ||
          th.pickThrow;
        const pickThrowPressed =
          just.has('KeyG') ||
          just.has('KeyV') ||
          just.has('KeyH') ||
          tj.pickThrow;
        if (pickThrowPressed) {
          sim.pickThrowStartedWithSword = activeHasSword;
        }
        const pickThrowReleased =
          sim.prevPickThrowHeld &&
          !pickThrowHeld &&
          sim.pickThrowStartedWithSword &&
          activeHasSword &&
          sim.pickThrowHoldTime >= HOLD_THROW_THRESHOLD;

        if (
          activeHasSword &&
          pickThrowHeld &&
          sim.pickThrowStartedWithSword
        ) {
          sim.pickThrowHoldTime += dt;
        }
        const chargeTime = sim.pickThrowHoldTime;
        const isChargingThrow =
          activeHasSword &&
          pickThrowHeld &&
          sim.pickThrowStartedWithSword &&
          chargeTime >= HOLD_THROW_THRESHOLD;

        const moveLeft = held.has('ArrowLeft') || held.has('KeyA') || th.left;
        const moveRight = held.has('ArrowRight') || held.has('KeyD') || th.right;
        const moveUp = held.has('ArrowUp') || held.has('KeyW');
        const moveDown = held.has('ArrowDown') || held.has('KeyS') || th.down;
        const downJustPressed =
          just.has('ArrowDown') || just.has('KeyS') || tj.down;

        let aimX = sim.touchAimX;
        let aimY = sim.touchAimY;
        if (Math.hypot(aimX, aimY) < 0.1) {
          aimX = (moveRight ? 1 : 0) - (moveLeft ? 1 : 0);
          aimY = (moveDown ? 1 : 0) - (moveUp ? 1 : 0);
        }

        const attackHeld =
          held.has('KeyF') ||
          held.has('KeyJ') ||
          held.has('KeyX') ||
          held.has('KeyZ') ||
          held.has('ShiftLeft') ||
          held.has('ShiftRight') ||
          held.has('KeyK') ||
          th.attack;

        const unifiedAttackDash =
          just.has('KeyF') ||
          just.has('KeyJ') ||
          just.has('KeyX') ||
          just.has('KeyZ') ||
          just.has('ShiftLeft') ||
          just.has('ShiftRight') ||
          just.has('KeyK') ||
          tj.attack;

        if (pickThrowPressed || unifiedAttackDash) {
          sim.chargedThrowAimX = 0;
          sim.chargedThrowAimY = 0;
          sim.chargedAimGraceTimer = 0;
        }
        if (unifiedAttackDash) {
          sim.attackStartedWithSword = activeHasSword;
        }
        const attackThrowReleased =
          sim.prevAttackHeld &&
          !attackHeld &&
          sim.attackStartedWithSword &&
          activeHasSword &&
          sim.attackHoldTime >= HOLD_THROW_THRESHOLD;
        if (activeHasSword && attackHeld && sim.attackStartedWithSword) {
          sim.attackHoldTime += dt;
        }
        const attackChargeTime = sim.attackHoldTime;
        const isChargingAttackThrow =
          activeHasSword &&
          attackHeld &&
          sim.attackStartedWithSword &&
          attackChargeTime >= HOLD_THROW_THRESHOLD;

        if (isChargingThrow || isChargingAttackThrow) {
          if (Math.hypot(aimX, aimY) >= 0.1) {
            sim.chargedThrowAimX = aimX;
            sim.chargedThrowAimY = aimY;
            sim.chargedAimGraceTimer = 0.14;
          } else if (sim.chargedAimGraceTimer > 0) {
            sim.chargedAimGraceTimer = Math.max(0, sim.chargedAimGraceTimer - dt);
            if (sim.chargedAimGraceTimer <= 0) {
              sim.chargedThrowAimX = 0;
              sim.chargedThrowAimY = 0;
            }
          }
        }
        if (
          (pickThrowReleased || attackThrowReleased) &&
          Math.hypot(aimX, aimY) < 0.1 &&
          sim.chargedAimGraceTimer > 0 &&
          Math.hypot(sim.chargedThrowAimX, sim.chargedThrowAimY) >= 0.1
        ) {
          aimX = sim.chargedThrowAimX;
          aimY = sim.chargedThrowAimY;
        }

        const playerInput: InputState = {
          left: moveLeft,
          right: moveRight,
          up: moveUp,
          down: moveDown,
          downPressed: downJustPressed,
          jumpPressed:
            !isChargingThrow &&
            !isChargingAttackThrow &&
            (just.has('Space') ||
              just.has('ArrowUp') ||
              just.has('KeyW') ||
              tj.jump),
          jumpHeld:
            !isChargingThrow &&
            !isChargingAttackThrow &&
            (held.has('Space') ||
              held.has('ArrowUp') ||
              held.has('KeyW') ||
              th.jump),
          dashPressed: false,
          attackPressed: unifiedAttackDash,
          attackHeld: attackHeld && sim.attackStartedWithSword,
          attackThrowReleased,
          throwAimX: aimX,
          throwAimY: aimY,
          throwChargeTime: attackChargeTime,
          interactPressed:
            just.has('KeyE') ||
            just.has('Enter') ||
            tj.interact,
          pickThrowPressed,
          pickThrowHeld: pickThrowHeld && sim.pickThrowStartedWithSword,
          pickThrowThrowReleased: pickThrowReleased,
          pickThrowChargeTime: chargeTime,
          coopPressed: just.has('KeyC') || just.has('KeyQ') || tj.coop,
        };

        sim.keysJustPressed.clear();
        (Object.keys(sim.touchJustPressed) as TouchActionKey[]).forEach((k) => {
          sim.touchJustPressed[k] = false;
        });

        // Step world animations (Windows + Start Menu auto-close)
        stepDesktopWorld(sim.world, dt);

        // Interact is strictly for desktop UI elements (X, -, taskbar, Start menu) — never combat
        if (playerInput.interactPressed) {
          if (activeChar === 'orange') {
            tryStartStickmanInteract(sim.world, sim.player);
          } else if (activeChar === 'blue') {
            tryStartStickmanInteract(sim.world, sim.partner);
          }
        }

        // Route playerInput ONLY to the active character; inactive characters remain safely in the scene
        const pEvents = stepStickmanPhysics(
          sim.player,
          sim.world,
          activeChar === 'orange' ? playerInput : IDLE_INPUT,
          dt,
          sim.partner
        );

        const bEvents = stepStickmanPhysics(
          sim.partner,
          sim.world,
          activeChar === 'blue' ? playerInput : IDLE_INPUT,
          dt,
          sim.player
        );

        const fEvents = stepFluidStick(
          sim.fluidStick,
          sim.world,
          activeChar === 'fluid' ? playerInput : IDLE_INPUT,
          dt,
          sim.cursor,
          sim.creatures
        );
        if (fEvents.jumped) soundEngine.play('jump');
        if (fEvents.wallJumped) soundEngine.play('wallJump');
        if (fEvents.landed) soundEngine.play('land');
        if (fEvents.attacked) soundEngine.play(sim.fluidStick.hasSword ? 'swordSwing' : 'attack');
        if (fEvents.pickedUpSword) {
          soundEngine.play('swordPickup');
          spawnBurst(sim.fluidStick.x, sim.fluidStick.y - 10, 8, '#10B981', 150, 'spark');
        }
        if (fEvents.threwSword) {
          soundEngine.play('swordSwing');
          spawnBurst(sim.fluidStick.x + sim.fluidStick.facing * 16, sim.fluidStick.y - 18, 6, '#94A3B8', 140, 'spark');
        }
        if (fEvents.hitCreature) {
          sim.hitstop = 0.03;
          sim.trauma = Math.min(1, sim.trauma + 0.16);
          spawnBurst(sim.fluidStick.x + sim.fluidStick.facing * 26, sim.fluidStick.y - 16, 8, '#F8FAFC', 170, 'spark');
        }
        if (fEvents.openedAppId) soundEngine.play('windowOpen');
        if (fEvents.closedAppId) soundEngine.play('windowClose');
        if (fEvents.minimizedAppId || fEvents.toggledStartMenu) soundEngine.play('startToggle');

        // Step Cursor AI enemy & step-by-step Drawn Creatures
        const cEvents = stepCursorAndCreatures(
          sim.cursor,
          sim.creatures,
          sim.world,
          sim.player,
          dt,
          {
            pressed: isStickmanSwordUser ? pickThrowPressed : false,
            held: isStickmanSwordUser ? pickThrowHeld && sim.pickThrowStartedWithSword : false,
            released: isStickmanSwordUser ? pickThrowReleased : false,
            aimX,
            aimY,
            chargeTime,
          },
          [
            {
              x: sim.partner.points.pelvis.x,
              y: sim.partner.points.pelvis.y,
              facing: sim.partner.facing,
              insideWindowId: sim.partner.insideWindowId,
              hasSword: sim.partner.hasSword,
              isPunching: sim.partner.attackTimer > 0.04,
              isSwingingSword: sim.partner.swordSwingTimer > 0.04,
              isDashing: sim.partner.dashTimer > 0,
              isHangKicking: sim.partner.hangKickTimer > 0.04,
              kickFootX: (sim.partner.facing === 1 ? sim.partner.points.rFoot : sim.partner.points.lFoot).x,
              kickFootY: (sim.partner.facing === 1 ? sim.partner.points.rFoot : sim.partner.points.lFoot).y,
            },
            {
              x: sim.fluidStick.x,
              y: sim.fluidStick.y,
              facing: sim.fluidStick.facing,
              insideWindowId: sim.fluidStick.insideWindowId,
              hasSword: sim.fluidStick.hasSword,
              isPunching: !sim.fluidStick.hasSword && sim.fluidStick.attackTimer > 0.04,
              isSwingingSword: sim.fluidStick.hasSword && sim.fluidStick.attackTimer > 0.04,
              isDashing: false,
              isHangKicking: sim.fluidStick.hangKickTimer > 0.04,
              kickFootX: sim.fluidStick.x + sim.fluidStick.facing * 26,
              kickFootY: sim.fluidStick.y + 8,
            },
          ],
          isStickmanSwordUser ? activeStickman : undefined,
          isStickmanSwordUser
            ? {
                held: attackHeld && sim.attackStartedWithSword,
                released: attackThrowReleased,
                aimX,
                aimY,
                chargeTime: attackChargeTime,
                bypassBarriers: true,
              }
            : undefined
        );

        sim.prevPickThrowHeld = pickThrowHeld;
        if (!pickThrowHeld) {
          sim.pickThrowHoldTime = 0;
          sim.pickThrowStartedWithSword = false;
        }
        sim.prevAttackHeld = attackHeld;
        if (!attackHeld) {
          sim.attackHoldTime = 0;
          sim.attackStartedWithSword = false;
        }
        if (sim.clearTouchAimAfterFrame && !pickThrowHeld && !attackHeld) {
          sim.touchAimX = 0;
          sim.touchAimY = 0;
          sim.clearTouchAimAfterFrame = false;
        }
        if (!pickThrowHeld && !attackHeld) {
          sim.chargedThrowAimX = 0;
          sim.chargedThrowAimY = 0;
          sim.chargedAimGraceTimer = 0;
        }
        if (cEvents.grabbedPlayer) {
          soundEngine.play('cursorGrab');
          spawnBurst(cEvents.impactX, cEvents.impactY, 7, '#FB923C', 130, 'spark');
        }
        if (cEvents.threwPlayer) {
          soundEngine.play('dash');
          sim.trauma = Math.min(1, sim.trauma + 0.28);
          spawnBurst(cEvents.impactX, cEvents.impactY, 10, '#FDBA74', 200, 'spark');
        }
        if (cEvents.openedAppId) {
          soundEngine.play('windowOpen');
          sim.trauma = Math.min(1, sim.trauma + 0.22);
        }
        if (cEvents.toggledStartMenu) {
          soundEngine.play('startToggle');
        }
        if (cEvents.crushedAtEdge) {
          soundEngine.play('hurt');
          sim.hitstop = 0.045;
          sim.trauma = Math.min(1, sim.trauma + 0.45);
          spawnBurst(cEvents.impactX, cEvents.impactY, 1, '#EF4444', 0, 'ring');
          spawnBurst(cEvents.impactX, cEvents.impactY, 12, '#FCA5A5', 220, 'spark');
        } else if (cEvents.smashedPlayer) {
          soundEngine.play('hurt');
          sim.hitstop = 0.03;
          sim.trauma = Math.min(1, sim.trauma + 0.3);
          spawnBurst(cEvents.impactX, cEvents.impactY, 8, '#F87171', 180, 'spark');
        }
        if (cEvents.completedStep) {
          soundEngine.play('drawStroke');
        }
        if (cEvents.interruptedDrawing) {
          sim.hitstop = Math.max(sim.hitstop, 0.035);
          sim.trauma = Math.min(1, sim.trauma + 0.22);
          if (!cEvents.awakenedCreature) {
            soundEngine.play('attack');
            spawnBurst(cEvents.impactX, cEvents.impactY, 10, '#EF4444', 180, 'spark');
          }
        }
        if (cEvents.awakenedCreature) {
          soundEngine.play('creatureAwake');
          spawnBurst(cEvents.impactX, cEvents.impactY, 1, '#FB923C', 0, 'ring');
          spawnBurst(cEvents.impactX, cEvents.impactY, 9, '#94A3B8', 150, 'spark');
        }
        if (cEvents.creatureHitPlayer) {
          soundEngine.play('hurt');
          sim.trauma = Math.min(1, sim.trauma + 0.25);
          spawnBurst(cEvents.impactX, cEvents.impactY, 8, '#EF4444', 160, 'spark');
        }
        if (cEvents.creatureDispelled) {
          soundEngine.play('windowClose');
          spawnBurst(cEvents.impactX, cEvents.impactY, 12, '#CBD5E1', 200, 'spark');
        }
        if (cEvents.playerHitCreature) {
          sim.hitstop = 0.032;
          sim.trauma = Math.min(1, sim.trauma + 0.18);
          spawnBurst(cEvents.impactX, cEvents.impactY, 8, '#F8FAFC', 170, 'spark');
        }
        if (cEvents.pickedUpSword) {
          soundEngine.play('swordPickup');
          spawnBurst(cEvents.impactX, cEvents.impactY, 1, '#38BDF8', 0, 'ring');
          spawnBurst(cEvents.impactX, cEvents.impactY, 10, '#E2E8F0', 180, 'spark');
        }
        if (cEvents.threwSword) {
          soundEngine.play('swordSwing');
          spawnBurst(cEvents.impactX, cEvents.impactY, 6, '#94A3B8', 140, 'spark');
        }

        const emitStickmanFeedback = (
          st: Stickman,
          ev: ReturnType<typeof stepStickmanPhysics>,
          sparkColor: string
        ) => {
          const footX = (st.points.lFoot.x + st.points.rFoot.x) * 0.5;
          const footY = Math.max(st.points.lFoot.y, st.points.rFoot.y);

          if (ev.attacked) {
            soundEngine.play(st.hasSword ? 'swordSwing' : 'attack');
          }
          if (ev.coopLaunched) {
            soundEngine.play('coopLaunch');
            spawnBurst(st.points.pelvis.x, st.points.pelvis.y + 20, 1, '#38BDF8', 0, 'ring');
            spawnBurst(st.points.pelvis.x, st.points.pelvis.y + 20, 10, '#E0F2FE', 180, 'spark');
          }
          if (ev.risingLaunched) {
            soundEngine.play('coopLaunch');
            spawnBurst(footX, footY, 10, '#FBBF24', 190, 'spark');
          }
          if (ev.ceilingHurt) {
            soundEngine.play('hurt');
            sim.hitstop = 0.05;
            sim.trauma = Math.min(1, sim.trauma + 0.45);
            spawnBurst(st.points.head.x, st.points.head.y, 1, '#EF4444', 0, 'ring');
            spawnBurst(st.points.head.x, st.points.head.y, 12, '#FCA5A5', 220, 'spark');
          }
          if (ev.jumped) {
            soundEngine.play('jump');
            spawnBurst(footX, footY, 5, '#CBD5E1', 90, 'dust');
          }
          if (ev.wallJumped) {
            soundEngine.play('wallJump');
            spawnBurst(st.points.chest.x, st.points.chest.y, 6, sparkColor, 130, 'spark');
          }
          if (ev.dashed) {
            soundEngine.play('dash');
          }
          if (ev.landed) {
            soundEngine.play('land');
            spawnBurst(footX, footY, 5, '#94A3B8', 85, 'dust');
          }
        };

        emitStickmanFeedback(sim.player, pEvents, '#FF6B2B');
        emitStickmanFeedback(sim.partner, bEvents, '#38BDF8');

        // Complete interaction right as hand/foot enters the target button
        let interactRes: StickmanWorldFeedback = {
          openedAppId: null,
          minimizedAppId: null,
          closedAppId: null,
          toggledStartMenu: false,
        };
        for (const st of [sim.player, sim.partner]) {
          const reach = st.interactReach;
          if (reach && reach.active && !reach.triggered && reach.elapsed >= reach.duration * 0.42) {
            reach.triggered = true;
            interactRes = executeInteractTarget(sim.world, reach);
            break;
          }
        }

        if (interactRes.openedAppId) {
          soundEngine.play('windowOpen');
          sim.trauma = Math.min(1, sim.trauma + 0.25);
          const app = sim.world.apps.find((a) => a.id === interactRes.openedAppId);
          if (app) {
            spawnBurst(
              app.taskbarRect.x + app.taskbarRect.width * 0.5,
              app.taskbarRect.y,
              10,
              app.accent,
              180,
              'spark'
            );
          }
        } else if (interactRes.minimizedAppId) {
          soundEngine.play('startToggle');
          const app = sim.world.apps.find((a) => a.id === interactRes.minimizedAppId);
          if (app) {
            const mb = app.minimizeButtonRect;
            spawnBurst(mb.x + mb.width * 0.5, mb.y + mb.height * 0.5, 1, '#60A5FA', 0, 'ring');
            spawnBurst(mb.x + mb.width * 0.5, mb.y + mb.height * 0.5, 10, '#93C5FD', 180, 'spark');
          }
        } else if (interactRes.closedAppId) {
          soundEngine.play('windowClose');
          sim.hitstop = 0.045;
          sim.trauma = Math.min(1, sim.trauma + 0.42);
          const app = sim.world.apps.find((a) => a.id === interactRes.closedAppId);
          if (app) {
            const cb = app.closeButtonRect;
            spawnBurst(cb.x + cb.width * 0.5, cb.y + cb.height * 0.5, 1, '#EF4444', 0, 'ring');
            spawnBurst(cb.x + cb.width * 0.5, cb.y + cb.height * 0.5, 14, '#FCA5A5', 240, 'spark');
          }
        } else if (interactRes.toggledStartMenu) {
          soundEngine.play('startToggle');
        }
      } else if (phaseRef.current === 'title') {
        stepDesktopWorld(sim.world, dt);
        stepStickmanPhysics(sim.player, sim.world, IDLE_INPUT, dt, sim.partner);
        stepStickmanPhysics(sim.partner, sim.world, IDLE_INPUT, dt, sim.player);
        stepFluidStick(sim.fluidStick, sim.world, IDLE_INPUT, dt);
      }

      const shouldRender = phaseRef.current !== 'paused' || !sim.pausedRendered || sim.trauma > 0;
      if (shouldRender) {
        if (phaseRef.current === 'paused') {
          sim.pausedRendered = true;
        }
        // Render Frame
        ctx.save();
        if (sim.viewOffsetX > 0 || sim.viewOffsetY > 0) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = '#09111E';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.restore();
        }
        if (sim.trauma > 0) {
          const shake = sim.trauma * sim.trauma * 8;
          ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        }

        renderDesktopBackground(ctx, sim.world.width, sim.world.height, sim.elapsed);
        renderWindowsLayered(ctx, sim.world, sim.player, (appId) => {
          if (sim.partner.insideWindowId === appId) {
            renderStickman(ctx, sim.partner, sim.elapsed);
          }
          if (sim.fluidStick.insideWindowId === appId) {
            renderFluidStick(ctx, sim.fluidStick, sim.elapsed);
          }
          if (sim.player.insideWindowId === appId) {
            renderStickman(ctx, sim.player, sim.elapsed);
          }
        });
        renderDrawnCreatures(ctx, sim.creatures);
        renderStartMenu(ctx, sim.world);
        renderTaskbar(ctx, sim.world, sim.player);
        if (!sim.partner.insideWindowId) {
          renderStickman(ctx, sim.partner, sim.elapsed);
        }
        if (!sim.fluidStick.insideWindowId) {
          renderFluidStick(ctx, sim.fluidStick, sim.elapsed);
        }
        if (!sim.player.insideWindowId) {
          renderStickman(ctx, sim.player, sim.elapsed);
        }
        renderCursorEnemy(
          ctx,
          sim.cursor,
          activeCharacterRef.current === 'blue' ? sim.partner : sim.player
        );
        renderParticles(ctx, sim.particles);
        ctx.restore();
      }

      const hudKey = `${phaseRef.current}|${sim.world.openCount}|${sim.world.closedCount}|${sim.player.hp}`;
      if (hudKey !== sim.lastHudKey) {
        sim.lastHudKey = hudKey;
        document.body.dataset.openWindows = String(sim.world.openCount);
        setHud({
          phase: phaseRef.current,
          openWindows: sim.world.openCount,
          closedTotal: sim.world.closedCount,
          hp: sim.player.hp,
          maxHp: sim.player.maxHp,
        });
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onBlur);
    };
  }, [clearInputs, handleRestart, handleToggleMute, spawnBurst, startGame, syncBodyState, togglePause]);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#0E1726]">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        className="block h-full w-full"
      />

      {hud.phase === 'title' && (
        <TitleOverlay
          showTouchControls={showTouchControls}
          selectedCharacter={activeCharacter}
          onSelectCharacter={handleSelectCharacter}
          onToggleTouchControls={setShowTouchControls}
          onStart={startGame}
        />
      )}

      <GameHud
        hud={hud}
        muted={muted}
        showTouchControls={showTouchControls}
        activeCharacter={activeCharacter}
        onSelectCharacter={handleSelectCharacter}
        onToggleMute={handleToggleMute}
        onPauseToggle={togglePause}
        onRestart={handleRestart}
        onReturnTitle={handleReturnTitle}
        onToggleTouchControls={setShowTouchControls}
        onTouchInput={handleTouchInput}
        onTouchAim={handleTouchAim}
      />
    </main>
  );
}
