import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud, TouchActionKey } from './components/GameHud';
import { SettingsModal } from './components/SettingsModal';
import {
  MatchLaunchConfig,
  PlayableCharacterId,
  TitleOverlay,
} from './components/TitleOverlay';
import { soundEngine } from './game/audio';
import { CHARACTER_ORDER } from './game/characterState';
import { triggerContextMenuOption } from './game/cursorAi';
import { applyRemoteActorPoseSync, extractActorPoseSync } from './game/remoteSync';
import { roomClient } from './net/roomClient';
import {
  beginBrowserScrollbarPress,
  beginBrowserSearchPress,
  bringWindowToFront,
  closeAppFromStickman,
  closeContextMenu,
  dismissWorldWarningAtPoint,
  endBrowserScrollbarPress,
  endBrowserSearchPress,
  getAppsInZOrder,
  handleBrowserPointClick,
  handlePaintWorldPointerDown,
  handlePaintWorldPointerMove,
  handlePaintWorldPointerUp,
  isPointOccludedByFrontWindow,
  layoutDesktopWorld,
  minimizeAppFromStickman,
  moveBrowserScrollbarDrag,
  openAppFromStickman,
  openContextMenu,
  pointInRect,
  scrollBrowserBy,
  scrollTaskManagerBy,
  setSystemWifiConnected,
  submitBrowserSearch,
  toggleMaximizeAppFromStickman,
  toggleNotificationPanel,
  toggleSystemWifi,
  triggerStartMenuByCursor,
  updateContextMenuHover,
} from './game/desktopState';
import { paintRedo, paintUndo } from './game/paintEngine';
import {
  clearAllRawInputs,
  createRawInputSnapshot,
  RawInputSnapshot,
} from './game/inputController';
import {
  renderContextMenu,
  renderCursorEnemy,
  renderDesktopBackground,
  renderDownloadedFile,
  renderDrawnCreatures,
  renderDroppedSwords,
  renderFallingInkDrips,
  renderInkPuddlesAndFootprints,
  renderNotepadLetters,
  renderNotificationPanel,
  renderPaintTools,
  renderPaintTrapBoxes,
  renderParticles,
  renderRecycleBin,
  renderSecretBrush,
  renderSelectionCages,
  renderSquareDissolveParticles,
  renderStartMenu,
  renderStickman,
  renderTaskbar,
  renderVirusEntity,
  renderWarningBanner,
  renderWaterSprayDroplets,
  renderWindowsLayered,
} from './game/renderer';
import { BASE_SYSTEM_CPU } from './game/systemCpu';
import {
  cloneDefaultControls,
  ControlActionKey,
  GameSettings,
  loadGameSettings,
  MechanicsSettings,
  saveGameSettings,
  shouldAllowAttackButtonSwordThrow,
} from './game/settings';
import {
  configureRoomStageActors,
  createSimulationState,
  getActiveStickmanActor,
  getAllSimulationStickmen,
  resetSimulationState,
  resizeSimulationActors,
  SimulationState,
  stepSimulationFrame,
} from './game/simulationEngine';
import { GamePhase, HudSnapshot, StageCharacterId } from './game/types';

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
    cpuUsage: BASE_SYSTEM_CPU,
  });

  const [activeCharacter, setActiveCharacter] = useState<PlayableCharacterId>('orange');
  const activeCharacterRef = useRef<PlayableCharacterId>('orange');
  const [availableCharacters, setAvailableCharacters] = useState<StageCharacterId[]>([
    'orange',
    'red',
    'blue',
  ]);
  const availableCharactersRef = useRef<StageCharacterId[]>(['orange', 'red', 'blue']);
  const isMultiplayerRoomRef = useRef<boolean>(false);

  const [gameSettings, setGameSettings] = useState<GameSettings>(() => loadGameSettings());
  const gameSettingsRef = useRef<GameSettings>(gameSettings);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const isSettingsOpenRef = useRef<boolean>(false);
  const [layoutEditorSignal, setLayoutEditorSignal] = useState<number>(0);
  const [layoutResetSignal, setLayoutResetSignal] = useState<number>(0);
  const [isCustomizingTouchLayout, setIsCustomizingTouchLayout] = useState<boolean>(false);

  const handleSelectCharacter = useCallback((char: PlayableCharacterId) => {
    activeCharacterRef.current = char;
    setActiveCharacter(char);
  }, []);

  const phaseRef = useRef<GamePhase>(initialAutoStart ? 'playing' : 'title');

  const runtimeRef = useRef<{
    sim: SimulationState;
    rawInput: RawInputSnapshot;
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
    const rt = runtimeRef.current;
    if (!rt) return;
    clearAllRawInputs(rt.rawInput, rt.sim.inputCharge);
  }, []);

  const handleOpenSettings = useCallback(() => {
    clearInputs();
    isSettingsOpenRef.current = true;
    setIsSettingsOpen(true);
  }, [clearInputs]);

  const handleCloseSettings = useCallback(() => {
    clearInputs();
    isSettingsOpenRef.current = false;
    setIsSettingsOpen(false);
  }, [clearInputs]);

  const handleUpdateControlBinding = useCallback((action: ControlActionKey, codes: string[]) => {
    setGameSettings((prev) => {
      const next: GameSettings = {
        ...prev,
        controls: {
          ...prev.controls,
          [action]: codes,
        },
      };
      gameSettingsRef.current = next;
      saveGameSettings(next);
      return next;
    });
  }, []);

  const handleResetControls = useCallback(() => {
    setGameSettings((prev) => {
      const next: GameSettings = {
        ...prev,
        controls: cloneDefaultControls(),
      };
      gameSettingsRef.current = next;
      saveGameSettings(next);
      return next;
    });
  }, []);

  const handleToggleMechanic = useCallback((key: keyof MechanicsSettings) => {
    setGameSettings((prev) => {
      const next: GameSettings = {
        ...prev,
        mechanics: {
          ...prev.mechanics,
          [key]: !prev.mechanics[key],
        },
      };
      gameSettingsRef.current = next;
      saveGameSettings(next);
      return next;
    });
  }, []);

  const resetDesktopWorld = useCallback(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    resetSimulationState(rt.sim, rt.sim.world.width, rt.sim.world.height);
    if (
      availableCharactersRef.current.includes('yellow') ||
      availableCharactersRef.current.includes('green')
    ) {
      configureRoomStageActors(rt.sim, availableCharactersRef.current);
    }
    clearInputs();
    syncBodyState(phaseRef.current, 0);
  }, [clearInputs, syncBodyState]);

  const startGame = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    phaseRef.current = 'playing';
    clearInputs();
    const openWin = runtimeRef.current?.sim.world.openCount ?? 0;
    syncBodyState('playing', openWin);
    setHud((prev) => ({ ...prev, phase: 'playing' }));
    soundEngine.play('startToggle');
  }, [clearInputs, syncBodyState]);

  const handleStartMatch = useCallback(
    (config: MatchLaunchConfig) => {
      const rt = runtimeRef.current;
      const mergedChars = Array.from(
        new Set<StageCharacterId>([
          'orange',
          'red',
          'blue',
          ...config.roomCharacters,
          config.localCharacter,
        ])
      );
      availableCharactersRef.current = mergedChars;
      setAvailableCharacters(mergedChars);
      isMultiplayerRoomRef.current = config.isMultiplayer;
      if (rt) {
        resetSimulationState(rt.sim, rt.sim.world.width, rt.sim.world.height);
        configureRoomStageActors(rt.sim, mergedChars);
      }
      handleSelectCharacter(config.localCharacter);
      startGame();
    },
    [handleSelectCharacter, startGame]
  );

  const togglePause = useCallback(() => {
    if (phaseRef.current === 'title') return;
    const next: GamePhase = phaseRef.current === 'playing' ? 'paused' : 'playing';
    phaseRef.current = next;
    if (runtimeRef.current) {
      runtimeRef.current.pausedRendered = false;
    }
    clearInputs();
    syncBodyState(next, runtimeRef.current?.sim.world.openCount ?? 0);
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
      cpuUsage: BASE_SYSTEM_CPU,
    });
    soundEngine.play('startToggle');
  }, [resetDesktopWorld, syncBodyState]);

  const handleReturnTitle = useCallback(() => {
    roomClient.leaveRoom();
    isMultiplayerRoomRef.current = false;
    availableCharactersRef.current = [...CHARACTER_ORDER];
    setAvailableCharacters([...CHARACTER_ORDER]);
    resetDesktopWorld();
    phaseRef.current = 'title';
    syncBodyState('title', 0);
    setHud({
      phase: 'title',
      openWindows: 0,
      closedTotal: 0,
      hp: 100,
      maxHp: 100,
      cpuUsage: BASE_SYSTEM_CPU,
    });
  }, [resetDesktopWorld, syncBodyState]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = soundEngine.toggleMute();
    setMuted(nextMuted);
  }, []);

  const handleTouchInput = useCallback((key: TouchActionKey, pressed: boolean) => {
    const rt = runtimeRef.current;
    if (!rt) return;
    if (pressed && !rt.rawInput.touchHeld[key]) {
      rt.rawInput.touchJustPressed[key] = true;
    }
    rt.rawInput.touchHeld[key] = pressed;
  }, []);

  const handleTouchAim = useCallback((x: number, y: number) => {
    const rt = runtimeRef.current;
    if (!rt) return;
    if (x === 0 && y === 0) {
      if (rt.rawInput.touchAimX !== 0 || rt.rawInput.touchAimY !== 0) {
        rt.rawInput.clearTouchAimAfterFrame = true;
      }
      return;
    }
    rt.rawInput.touchAimX = x;
    rt.rawInput.touchAimY = y;
    rt.rawInput.clearTouchAimAfterFrame = false;
  }, []);

  const toWorldPoint = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const rt = runtimeRef.current;
    if (!canvas || !rt) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - rt.viewOffsetX) / Math.max(0.01, rt.viewScale),
      y: (clientY - rect.top - rt.viewOffsetY) / Math.max(0.01, rt.viewScale),
    };
  }, []);

  const handleCanvasContextMenu = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      if (phaseRef.current !== 'playing' || isSettingsOpenRef.current) return;
      const rt = runtimeRef.current;
      const pt = toWorldPoint(e.clientX, e.clientY);
      if (!rt || !pt) return;

      const bin = rt.sim.world.recycleBin;
      const onBin = pointInRect(pt.x, pt.y, bin.rect, 6);
      openContextMenu(
        rt.sim.world,
        pt.x,
        pt.y,
        onBin ? 'recycleBin' : 'desktop',
        onBin ? bin.trappedCharacterId : null
      );
      soundEngine.play('startToggle');
    },
    [toWorldPoint]
  );

  const handleCanvasWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      if (phaseRef.current !== 'playing' || isSettingsOpenRef.current) return;
      const rt = runtimeRef.current;
      if (!rt) return;
      const pt = toWorldPoint(e.clientX, e.clientY);
      if (!pt) return;
      const world = rt.sim.world;
      const browserApp = world.apps.find((a) => a.id === 'browser');
      if (
        browserApp &&
        browserApp.status === 'open' &&
        browserApp.animProgress >= 0.5 &&
        pointInRect(pt.x, pt.y, browserApp.currentRect, 0) &&
        !isPointOccludedByFrontWindow(world, 'browser', pt.x, pt.y)
      ) {
        scrollBrowserBy(world, e.deltaY * 0.5);
      }
      const tmApp = world.apps.find((a) => a.id === 'taskManager');
      if (
        tmApp &&
        tmApp.status === 'open' &&
        tmApp.animProgress >= 0.5 &&
        pointInRect(pt.x, pt.y, tmApp.currentRect, 0) &&
        !isPointOccludedByFrontWindow(world, 'taskManager', pt.x, pt.y)
      ) {
        scrollTaskManagerBy(world, e.deltaY * 0.45);
      }
    },
    [toWorldPoint]
  );

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (
        (e.pointerType === 'mouse' && e.button !== 0) ||
        phaseRef.current !== 'playing' ||
        isSettingsOpenRef.current
      ) {
        return;
      }
      const rt = runtimeRef.current;
      if (!rt) return;
      const pt = toWorldPoint(e.clientX, e.clientY);
      if (!pt) return;

      const world = rt.sim.world;
      const cm = world.contextMenu;
      if (cm.isOpen) {
        const clickedItem = cm.items.find((item) => pointInRect(pt.x, pt.y, item.rect, 0));
        if (clickedItem) {
          const activeActor = getActiveStickmanActor(rt.sim, activeCharacterRef.current);
          triggerContextMenuOption(
            world,
            clickedItem.id,
            getAllSimulationStickmen(rt.sim),
            rt.sim.cursor,
            rt.sim.creatures,
            activeActor,
            {
              grabbedPlayer: false,
              threwPlayer: false,
              openedAppId: null,
              toggledStartMenu: false,
              smashedPlayer: false,
              crushedAtEdge: false,
              startedDrawing: false,
              completedStep: false,
              awakenedCreature: false,
              interruptedDrawing: false,
              creatureHitPlayer: false,
              creatureDispelled: false,
              playerHitCreature: false,
              pickedUpSword: false,
              threwSword: false,
              capturedInBin: false,
              openedContextMenu: false,
              menuOptionTriggered: null,
              deletedPlayer: false,
              rescuedPlayer: false,
              hitRecycleBin: false,
              promotedPlayer: false,
              cursorDistracted: false,
              selectionBoxTrapped: false,
              selectionBoxBroken: false,
              hitDownloadedFile: false,
              spawnedVirus: false,
              impactX: pt.x,
              impactY: pt.y,
            }
          );
          soundEngine.play('startToggle');
        } else {
          closeContextMenu(world);
        }
        return;
      }

      // Check open Notification Panel before windows
      if (world.notificationPanel.isOpen && world.notificationPanel.animProgress > 0.5) {
        const np = world.notificationPanel;
        if (np.wifiToggleRect.width > 8 && pointInRect(pt.x, pt.y, np.wifiToggleRect, 2)) {
          toggleSystemWifi(world, { cursor: rt.sim.cursor, creatures: rt.sim.creatures });
          if (isMultiplayerRoomRef.current) {
            roomClient.sendWifiSync(world.systemMetrics.wifiConnected);
          }
          soundEngine.play('startToggle');
          return;
        }
        if (pointInRect(pt.x, pt.y, np.panelRect, 0)) {
          return;
        }
        toggleNotificationPanel(world, false);
        if (pointInRect(pt.x, pt.y, world.systemMetrics.dateIconRect, 4)) {
          soundEngine.play('startToggle');
          return;
        }
      }

      // Check open Start Menu items before desktop background/windows
      if (world.startMenu.isOpen && world.startMenu.animProgress > 0.5) {
        for (const item of world.startMenu.itemRects) {
          if (pointInRect(pt.x, pt.y, item.rect, 2)) {
            if (openAppFromStickman(world, item.id)) {
              soundEngine.play('windowOpen');
            } else {
              soundEngine.play('startToggle');
            }
            return;
          }
        }
      }

      // Check open windows in topmost-first Z-order (occluded background windows cannot be clicked through)
      const appsTopToBottom = getAppsInZOrder(world, true);
      for (const app of appsTopToBottom) {
        if ((app.status !== 'open' && app.status !== 'opening') || app.animProgress < 0.7) continue;
        if (pointInRect(pt.x, pt.y, app.closeButtonRect, 2)) {
          if (closeAppFromStickman(world, app.id)) {
            soundEngine.play('windowClose');
          }
          return;
        }
        if (pointInRect(pt.x, pt.y, app.maximizeButtonRect, 2)) {
          if (toggleMaximizeAppFromStickman(world, app.id)) {
            soundEngine.play('startToggle');
          }
          return;
        }
        if (pointInRect(pt.x, pt.y, app.minimizeButtonRect, 2)) {
          if (minimizeAppFromStickman(world, app.id)) {
            soundEngine.play('startToggle');
          }
          return;
        }
        if (pointInRect(pt.x, pt.y, app.currentRect, 0)) {
          bringWindowToFront(world, app.id);
          if (app.id === 'browser') {
            if (beginBrowserScrollbarPress(world, pt.x, pt.y)) {
              soundEngine.play('startToggle');
              return;
            }
            const wifiBeforeClick = world.systemMetrics.wifiConnected;
            if (handleBrowserPointClick(world, pt.x, pt.y)) {
              if (isMultiplayerRoomRef.current && world.systemMetrics.wifiConnected !== wifiBeforeClick) {
                roomClient.sendWifiSync(world.systemMetrics.wifiConnected);
              }
              const bState = world.browser;
              if (
                bState.searchFocused &&
                bState.searchBarRect.width > 0 &&
                pointInRect(pt.x, pt.y, bState.searchBarRect, 2) &&
                !(bState.searchClearRect.width > 4 && pointInRect(pt.x, pt.y, bState.searchClearRect, 3)) &&
                !(bState.searchSubmitRect.width > 0 && pointInRect(pt.x, pt.y, bState.searchSubmitRect, 2))
              ) {
                beginBrowserSearchPress(world, 'pointer');
              }
              soundEngine.play('startToggle');
            }
          } else if (app.id === 'paint') {
            world.browser.searchFocused = false;
            handlePaintWorldPointerDown(world, pt.x, pt.y);
          } else if (app.id === 'settings') {
            world.browser.searchFocused = false;
            world.paint.colorPickerOpen = false;
            if (
              world.settingsWindow.wifiToggleRect.width > 12 &&
              pointInRect(pt.x, pt.y, world.settingsWindow.wifiToggleRect, 2)
            ) {
              toggleSystemWifi(world, { cursor: rt.sim.cursor, creatures: rt.sim.creatures });
              if (isMultiplayerRoomRef.current) {
                roomClient.sendWifiSync(world.systemMetrics.wifiConnected);
              }
              soundEngine.play('startToggle');
              return;
            }
            if (
              world.settingsWindow.taskManagerButtonRect.width > 12 &&
              pointInRect(pt.x, pt.y, world.settingsWindow.taskManagerButtonRect, 2)
            ) {
              if (openAppFromStickman(world, 'taskManager')) {
                soundEngine.play('windowOpen');
              } else {
                soundEngine.play('startToggle');
              }
              return;
            }
          } else {
            world.browser.searchFocused = false;
            world.paint.colorPickerOpen = false;
          }
          return;
        }
      }

      world.browser.searchFocused = false;
      world.paint.colorPickerOpen = false;

      // Check desktop/world warning box or shattered dismiss label clicks
      if (dismissWorldWarningAtPoint(world, pt.x, pt.y)) {
        soundEngine.play('startToggle');
        return;
      }

      // Check taskbar Start button
      if (pointInRect(pt.x, pt.y, world.startMenu.buttonRect, 2)) {
        triggerStartMenuByCursor(world, false);
        if (world.startMenu.isOpen) {
          toggleNotificationPanel(world, false);
        }
        soundEngine.play('startToggle');
        return;
      }

      // Check taskbar app buttons (restore/reopen or bring to front / minimize)
      for (const app of world.apps) {
        if (app.taskbarRect.width <= 0 || app.taskbarRect.height <= 0) continue;
        if (!pointInRect(pt.x, pt.y, app.taskbarRect, 2)) continue;
        const topOpenId = world.windowOrder[world.windowOrder.length - 1];
        if (app.status === 'open' && topOpenId === app.id) {
          if (minimizeAppFromStickman(world, app.id)) {
            soundEngine.play('startToggle');
          }
        } else if (openAppFromStickman(world, app.id)) {
          soundEngine.play('windowOpen');
        } else {
          soundEngine.play('startToggle');
        }
        return;
      }

      // Click Date/Time tray area to open/close Notification Panel
      if (
        world.systemMetrics.dateIconRect.width > 8 &&
        pointInRect(pt.x, pt.y, world.systemMetrics.dateIconRect, 4)
      ) {
        toggleNotificationPanel(world);
        soundEngine.play('startToggle');
        return;
      }

      // Toggle taskbar Wi-Fi connection icon for online/offline testing
      if (pointInRect(pt.x, pt.y, world.systemMetrics.wifiIconRect, 4)) {
        toggleSystemWifi(world, { cursor: rt.sim.cursor, creatures: rt.sim.creatures });
        if (isMultiplayerRoomRef.current) {
          roomClient.sendWifiSync(world.systemMetrics.wifiConnected);
        }
        soundEngine.play('startToggle');
      }
    },
    [toWorldPoint]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const initW = window.innerWidth || 1280;
    const initH = window.innerHeight || 720;

    runtimeRef.current = {
      sim: createSimulationState(initW, initH),
      rawInput: createRawInputSnapshot(),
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
      const rt = runtimeRef.current;
      if (!rt) return;
      rt.pausedRendered = false;
      const oldH = rt.sim.world.height;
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

      rt.viewScale = scale;
      rt.viewOffsetX = offsetX;
      rt.viewOffsetY = offsetY;
      rt.canvasCssW = vw;
      rt.canvasCssH = vh;

      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
      layoutDesktopWorld(rt.sim.world, simW, simH);
      resizeSimulationActors(rt.sim, oldH, simH);
    };

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(canvas);

    const onKeyDown = (e: KeyboardEvent) => {
      const rt = runtimeRef.current;
      if (!rt) return;

      if (isSettingsOpenRef.current) {
        if (e.code === 'Escape' && !e.repeat) {
          e.preventDefault();
          handleCloseSettings();
        }
        return;
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }

      if (phaseRef.current === 'title') {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
          return;
        }
        if (e.code === 'Enter' && !e.repeat) {
          const startBtn = document.querySelector<HTMLButtonElement>('button[data-start="true"]');
          if (startBtn && !startBtn.disabled) {
            e.preventDefault();
            startBtn.click();
          }
        }
        return;
      }

      if (phaseRef.current === 'playing' && rt.sim.world.browser.searchFocused && !e.repeat) {
        const bState = rt.sim.world.browser;
        if (e.code === 'Enter') {
          e.preventDefault();
          submitBrowserSearch(rt.sim.world);
          soundEngine.play('startToggle');
          return;
        }
        if (e.code === 'Escape') {
          e.preventDefault();
          bState.searchFocused = false;
          return;
        }
        if (e.code === 'Backspace') {
          e.preventDefault();
          bState.searchQuery = bState.searchQuery.slice(0, -1);
          return;
        }
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          bState.searchQuery = (bState.searchQuery + e.key).slice(0, 48);
          bState.searchFeedback = '';
          return;
        }
      }

      if (
        phaseRef.current === 'playing' &&
        !rt.sim.world.browser.searchFocused &&
        (e.ctrlKey || e.metaKey) &&
        !e.altKey
      ) {
        const paintApp = rt.sim.world.apps.find((a) => a.id === 'paint');
        if (paintApp && paintApp.status === 'open') {
          if (e.code === 'KeyZ' && !e.shiftKey) {
            e.preventDefault();
            paintUndo(rt.sim.world.paint);
            return;
          }
          if (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey)) {
            e.preventDefault();
            paintRedo(rt.sim.world.paint);
            return;
          }
        }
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

      // Live in-game character control switching (Tab or 1..5)
      if (!e.repeat && phaseRef.current === 'playing' && !isMultiplayerRoomRef.current) {
        const roster = availableCharactersRef.current;
        if (e.code === 'Tab') {
          e.preventDefault();
          const idx = Math.max(0, roster.indexOf(activeCharacterRef.current));
          for (let offset = 1; offset <= roster.length; offset++) {
            const candidate = roster[(idx + offset) % roster.length];
            const candActor = getActiveStickmanActor(rt.sim, candidate);
            if (!candActor.eliminated) {
              handleSelectCharacter(candidate);
              break;
            }
          }
          return;
        }
        const digitCodes = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'];
        const digitIdx = digitCodes.indexOf(e.code);
        if (digitIdx !== -1 && digitIdx < roster.length) {
          const candidate = roster[digitIdx];
          const candActor = getActiveStickmanActor(rt.sim, candidate);
          if (!candActor.eliminated) {
            handleSelectCharacter(candidate);
            return;
          }
        }
      }

      if (e.repeat) {
        return;
      }
      if (!rt.rawInput.keysHeld.has(e.code)) {
        rt.rawInput.keysJustPressed.add(e.code);
      }
      rt.rawInput.keysHeld.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const rt = runtimeRef.current;
      if (!rt) return;
      rt.rawInput.keysHeld.delete(e.code);
    };

    const onBlur = () => {
      clearInputs();
      const rt = runtimeRef.current;
      if (rt) {
        endBrowserScrollbarPress(rt.sim.world);
        endBrowserSearchPress(rt.sim.world);
        handlePaintWorldPointerUp(rt.sim.world);
      }
      if (canvasRef.current) {
        canvasRef.current.style.cursor = 'default';
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (phaseRef.current !== 'playing' || isSettingsOpenRef.current) return;
      const rt = runtimeRef.current;
      if (!rt) return;
      const pt = toWorldPoint(e.clientX, e.clientY);
      if (!pt) return;
      if (rt.sim.world.browser.scrollbar.draggingThumb) {
        moveBrowserScrollbarDrag(rt.sim.world, pt.y);
      }
      const paintHover = handlePaintWorldPointerMove(rt.sim.world, pt.x, pt.y);
      if (canvasRef.current) {
        const w = rt.sim.world;
        const overTrayInteractive =
          pointInRect(pt.x, pt.y, w.startMenu.buttonRect, 2) ||
          pointInRect(pt.x, pt.y, w.systemMetrics.dateIconRect, 4) ||
          pointInRect(pt.x, pt.y, w.systemMetrics.wifiIconRect, 4) ||
          w.apps.some((a) => a.taskbarRect.width > 0 && pointInRect(pt.x, pt.y, a.taskbarRect, 2)) ||
          (w.notificationPanel.isOpen &&
            w.notificationPanel.wifiToggleRect.width > 8 &&
            pointInRect(pt.x, pt.y, w.notificationPanel.wifiToggleRect, 2)) ||
          (w.startMenu.isOpen &&
            w.startMenu.itemRects.some((item) => pointInRect(pt.x, pt.y, item.rect, 2))) ||
          (w.settingsWindow.wifiToggleRect.width > 8 &&
            !isPointOccludedByFrontWindow(w, 'settings', pt.x, pt.y) &&
            (pointInRect(pt.x, pt.y, w.settingsWindow.wifiToggleRect, 2) ||
              pointInRect(pt.x, pt.y, w.settingsWindow.taskManagerButtonRect, 2)));
        canvasRef.current.style.cursor = paintHover.overCanvas
          ? 'none'
          : paintHover.overInteractive || overTrayInteractive
            ? 'pointer'
            : 'default';
      }
      if (!rt.sim.world.contextMenu.isOpen) return;
      if (rt.sim.cursor.mode === 'binMenuNavigate') return;
      updateContextMenuHover(rt.sim.world, pt.x, pt.y);
    };

    const onPointerUp = () => {
      const rt = runtimeRef.current;
      if (rt) {
        if (rt.sim.world.browser.scrollbar.holdSource !== 'stickman') {
          endBrowserScrollbarPress(rt.sim.world);
        }
        endBrowserSearchPress(rt.sim.world, 'pointer');
        handlePaintWorldPointerUp(rt.sim.world);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onBlur);

    let rafId = 0;
    let lastTime = performance.now();
    let lastNetSyncAt = 0;

    const unsubActorSync = roomClient.onActorSync((remoteChar, remotePose) => {
      const rt = runtimeRef.current;
      if (!rt || phaseRef.current !== 'playing' || !isMultiplayerRoomRef.current) return;
      if (remoteChar === activeCharacterRef.current) return;
      const targetActor = getActiveStickmanActor(rt.sim, remoteChar);
      if (targetActor && !targetActor.eliminated) {
        applyRemoteActorPoseSync(targetActor, remotePose);
      }
    });

    const unsubWifiSync = roomClient.onWifiSync((wifiConnected) => {
      const rt = runtimeRef.current;
      if (!rt || phaseRef.current !== 'playing' || !isMultiplayerRoomRef.current) return;
      setSystemWifiConnected(rt.sim.world, wifiConnected, {
        cursor: rt.sim.cursor,
        creatures: rt.sim.creatures,
      });
    });

    const loop = (now: number) => {
      const rt = runtimeRef.current;
      if (!rt) return;
      const { sim, rawInput } = rt;
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;

      const activeChar = activeCharacterRef.current;
      const wifiBeforeStep = sim.world.systemMetrics.wifiConnected;
      const stepResult = stepSimulationFrame(
        sim,
        rawDt,
        phaseRef.current,
        activeChar,
        rawInput,
        gameSettingsRef.current.controls,
        shouldAllowAttackButtonSwordThrow(gameSettingsRef.current.mechanics),
        isSettingsOpenRef.current,
        gameSettingsRef.current.mechanics.cursorEnabled
      );

      for (let i = 0; i < stepResult.sounds.length; i++) {
        soundEngine.play(stepResult.sounds[i]);
      }

      if (
        phaseRef.current === 'playing' &&
        isMultiplayerRoomRef.current &&
        sim.world.systemMetrics.wifiConnected !== wifiBeforeStep
      ) {
        roomClient.sendWifiSync(sim.world.systemMetrics.wifiConnected);
      }

      if (phaseRef.current === 'playing' && isMultiplayerRoomRef.current && now - lastNetSyncAt >= 50) {
        lastNetSyncAt = now;
        const localActor = getActiveStickmanActor(sim, activeCharacterRef.current);
        roomClient.sendActorSync(extractActorPoseSync(localActor));
      }

      let resolvedActiveChar = activeCharacterRef.current;
      const currentActor = getActiveStickmanActor(sim, resolvedActiveChar);
      if (currentActor.eliminated) {
        const fallback = availableCharactersRef.current.find(
          (id) => !getActiveStickmanActor(sim, id).eliminated
        );
        if (fallback) {
          resolvedActiveChar = fallback;
          handleSelectCharacter(fallback);
        }
      }

      const shouldRender = phaseRef.current !== 'paused' || !rt.pausedRendered;
      if (shouldRender) {
        if (phaseRef.current === 'paused') {
          rt.pausedRendered = true;
        }
        const focusActor = getActiveStickmanActor(sim, resolvedActiveChar);
        ctx.save();
        if (rt.viewOffsetX > 0 || rt.viewOffsetY > 0) {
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
        renderRecycleBin(ctx, sim.world, sim.elapsed, () => {
          for (const st of [
            sim.greenPlayer,
            sim.yellowPlayer,
            sim.partner,
            sim.redPlayer,
            sim.player,
          ]) {
            if (st && st.trappedInBin && !st.eliminated) {
              renderStickman(ctx, st, sim.elapsed, sim.world);
            }
          }
        });
        renderDownloadedFile(ctx, sim.world, sim.elapsed);
        renderWindowsLayered(ctx, sim.world, focusActor, (appId) => {
          renderInkPuddlesAndFootprints(ctx, sim.world, 'inner', appId);
          renderWarningBanner(ctx, sim.world, (w) => w.insideWindowId === appId, 'broken', focusActor);
          for (const st of [
            sim.greenPlayer,
            sim.yellowPlayer,
            sim.partner,
            sim.redPlayer,
            sim.player,
          ]) {
            if (st && st.insideWindowId === appId && !st.eliminated) {
              renderStickman(ctx, st, sim.elapsed, sim.world);
            }
          }
          renderDrawnCreatures(ctx, sim.creatures, (c) => c.insideWindowId === appId);
          renderFallingInkDrips(ctx, sim.world, (d) => d.insideWindowId === appId);
          renderDroppedSwords(ctx, sim.cursor, focusActor, (sw) => sw.insideWindowId === appId);
          renderSecretBrush(ctx, sim.world, (b) => b.insideWindowId === appId);
          renderPaintTools(ctx, sim.world, (t) => t.insideWindowId === appId);
          renderNotepadLetters(ctx, sim.world, (l) => l.insideWindowId === appId);
          renderPaintTrapBoxes(ctx, sim.world, sim.elapsed, (b) => b.insideWindowId === appId);
          renderWarningBanner(ctx, sim.world, (w) => w.insideWindowId === appId, 'intact', focusActor);
        }, sim.elapsed);
        renderInkPuddlesAndFootprints(ctx, sim.world, 'top');
        renderDrawnCreatures(ctx, sim.creatures, (c) => !c.insideWindowId);
        renderFallingInkDrips(ctx, sim.world, (d) => !d.insideWindowId);
        renderSecretBrush(ctx, sim.world, (b) => !b.insideWindowId);
        renderPaintTools(ctx, sim.world, (t) => !t.insideWindowId);
        renderNotepadLetters(ctx, sim.world, (l) => !l.insideWindowId);
        renderWaterSprayDroplets(ctx, sim.world);
        renderVirusEntity(ctx, sim.world, sim.elapsed);
        renderWarningBanner(ctx, sim.world, (w) => !w.insideWindowId, 'broken', focusActor);
        renderStartMenu(ctx, sim.world, focusActor);
        renderTaskbar(ctx, sim.world, focusActor);
        renderNotificationPanel(ctx, sim.world, focusActor);
        renderInkPuddlesAndFootprints(ctx, sim.world, 'desktop');
        for (const st of [
          sim.greenPlayer,
          sim.yellowPlayer,
          sim.partner,
          sim.redPlayer,
          sim.player,
        ]) {
          if (st && !st.insideWindowId && !st.trappedInBin && !st.eliminated) {
            renderStickman(ctx, st, sim.elapsed, sim.world);
          }
        }
        renderWarningBanner(ctx, sim.world, (w) => !w.insideWindowId, 'intact', focusActor);
        renderPaintTrapBoxes(ctx, sim.world, sim.elapsed, (b) => !b.insideWindowId);
        renderSelectionCages(ctx, sim.world, sim.elapsed);
        renderContextMenu(ctx, sim.world);
        renderCursorEnemy(
          ctx,
          sim.cursor,
          focusActor,
          gameSettingsRef.current.mechanics.cursorEnabled
        );
        renderParticles(ctx, sim.particles);
        renderSquareDissolveParticles(ctx, sim.world.dissolveSquares, sim.world.dissolveSprites);
        ctx.restore();
      }

      const hudActor = getActiveStickmanActor(sim, resolvedActiveChar);
      const liveCpu = Math.round(sim.world.systemMetrics.cpuUsage);
      const hudKey = `${phaseRef.current}|${resolvedActiveChar}|${sim.world.openCount}|${sim.world.closedCount}|${hudActor.hp}|${liveCpu}`;
      if (hudKey !== rt.lastHudKey) {
        rt.lastHudKey = hudKey;
        document.body.dataset.openWindows = String(sim.world.openCount);
        setHud({
          phase: phaseRef.current,
          openWindows: sim.world.openCount,
          closedTotal: sim.world.closedCount,
          hp: hudActor.hp,
          maxHp: hudActor.maxHp,
          cpuUsage: liveCpu,
        });
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      unsubActorSync();
      unsubWifiSync();
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onBlur);
    };
  }, [
    clearInputs,
    handleCloseSettings,
    handleRestart,
    handleSelectCharacter,
    handleToggleMute,
    startGame,
    syncBodyState,
    toWorldPoint,
    togglePause,
  ]);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#0E1726]">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        onContextMenu={handleCanvasContextMenu}
        onPointerDown={handleCanvasPointerDown}
        onWheel={handleCanvasWheel}
        className="block h-full w-full touch-none"
      />

      {hud.phase === 'title' && !isCustomizingTouchLayout && (
        <TitleOverlay
          showTouchControls={showTouchControls}
          selectedCharacter={activeCharacter}
          onSelectCharacter={handleSelectCharacter}
          onToggleTouchControls={setShowTouchControls}
          onOpenSettings={handleOpenSettings}
          onStartMatch={handleStartMatch}
        />
      )}

      <GameHud
        hud={hud}
        muted={muted}
        showTouchControls={showTouchControls}
        activeCharacter={activeCharacter}
        availableCharacters={availableCharacters}
        layoutEditorSignal={layoutEditorSignal}
        layoutResetSignal={layoutResetSignal}
        onLayoutEditorActiveChange={setIsCustomizingTouchLayout}
        onSelectCharacter={handleSelectCharacter}
        onToggleMute={handleToggleMute}
        onPauseToggle={togglePause}
        onRestart={handleRestart}
        onReturnTitle={handleReturnTitle}
        onToggleTouchControls={setShowTouchControls}
        onOpenSettings={handleOpenSettings}
        onTouchInput={handleTouchInput}
        onTouchAim={handleTouchAim}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        settings={gameSettings}
        showTouchControls={showTouchControls}
        onClose={handleCloseSettings}
        onUpdateControlBinding={handleUpdateControlBinding}
        onResetControls={handleResetControls}
        onToggleMechanic={handleToggleMechanic}
        onToggleTouchControls={setShowTouchControls}
        onOpenLayoutEditor={() => setLayoutEditorSignal((n) => n + 1)}
        onResetTouchLayout={() => setLayoutResetSignal((n) => n + 1)}
      />
    </main>
  );
}
