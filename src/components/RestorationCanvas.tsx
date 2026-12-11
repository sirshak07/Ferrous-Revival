import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AsmrAudioEngine } from '../game/audioEngine';
import { ParticleSystem } from '../game/particles';
import {
  applyOutsideDragDelta,
  buildDottedCircleProbePoints,
  canTriggerLevel1WrongToolRecommendation,
  clampAtlasBoundsToHemisphere,
  COMPLETION_ANIM_DURATION_SEC,
  computeMinDistSqToPolyline,
  computeOutwardSafeAxis,
  computeRestorationProgress,
  computeScrapColorFromTotals,
  computeTurnPitchLift,
  consumeScrapMass,
  createLevel1TeachState,
  createRestorationGrid,
  createTableRestingToolState,
  createToolDropPhysics,
  createTurnControlState,
  downsampleStrokeSamples,
  evaluateWrongToolFeedback,
  finalizeGridToComplete,
  getRelicDifficultyConfig,
  getResponsiveHeroLayout,
  getToolHaloRadiusPx,
  getToolVisualScale,
  mergeAtlasDirtyRects,
  onLevel1ToolSelected,
  recordLevel1RecommendedTool,
  recordWetDirtyBounds,
  resolveHeroTableCollision,
  resolveStrokePartGroupId,
  shouldContinueAtlasStrokeSegment,
  shouldDropToolOnRelease,
  stepLevel1ToolCleaning,
  stepToolDropPhysics,
  stepTurnControl,
  syncGridCellFromAlphas,
  uvToCanvasPixel,
  WET_FADE_INTERVAL_SEC,
  WET_FADE_MAX_STEPS,
  WET_HOLD_SEC,
  type AtlasRect,
  type Level1TeachState,
  type Point2D,
  type RestorationGrid,
  type SurfaceLayerSample,
  type TableColliderBounds,
  type ToolDropPhysicsState,
  type TurnControlState,
} from '../game/restorationLogic';
import {
  ATLAS_GRID_H,
  ATLAS_GRID_W,
  ATLAS_SIZE,
  buildThreeHeroModel,
  type HeroModelPack,
} from '../game/threeHeroModels';
import { buildThreeToolRig, type ToolRig3D } from '../game/threeTools';
import { Waste3DSystem } from '../game/threeWaste';
import { buildWorkbenchStage, type WorkbenchStage } from '../game/threeWorkbench';
import {
  TOOLS,
  type GamePhase,
  type ObjectId,
  type RestorationProgress,
  type ToolId,
} from '../game/types';

interface RestorationCanvasProps {
  phase: GamePhase;
  objectId: ObjectId;
  activeTool: ToolId;
  muted: boolean;
  resetNonce: number;
  flipNonce: number;
  onProgressChange: (progress: RestorationProgress) => void;
  onActiveSideChange: (side: 1 | 2) => void;
  onToolSuccess: (tool: ToolId) => void;
  onRecommendedTool?: (tool: ToolId, completedTool?: ToolId) => void;
  onStrokeIncrement: () => void;
  onCelebrationComplete: () => void;
}

export function RestorationCanvas({
  phase,
  objectId,
  activeTool,
  muted,
  resetNonce,
  flipNonce,
  onProgressChange,
  onActiveSideChange,
  onToolSuccess,
  onRecommendedTool,
  onStrokeIncrement,
  onCelebrationComplete,
}: RestorationCanvasProps) {
  const glMountRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const phaseRef = useRef(phase);
  const objectIdRef = useRef(objectId);
  const toolRef = useRef(activeTool);
  const callbacksRef = useRef({
    onProgressChange,
    onActiveSideChange,
    onToolSuccess,
    onRecommendedTool,
    onStrokeIncrement,
    onCelebrationComplete,
  });

  phaseRef.current = phase;
  objectIdRef.current = objectId;
  toolRef.current = activeTool;
  callbacksRef.current = {
    onProgressChange,
    onActiveSideChange,
    onToolSuccess,
    onRecommendedTool,
    onStrokeIncrement,
    onCelebrationComplete,
  };

  const audioRef = useRef<AsmrAudioEngine | null>(null);

  const simRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    stage: WorkbenchStage;
    hero: HeroModelPack;
    toolRig: ToolRig3D;
    waste3d: Waste3DSystem;
    grid: RestorationGrid;
    particles: ParticleSystem;
    turn: TurnControlState;
    isSoftwareGl: boolean;
    maxAnisotropy: number;
    cssW: number;
    cssH: number;
    boardScreenBottomY: number;
    boardCenterScreenX: number;
    boardCenterScreenY: number;
    lastReportedPercent: number;
    lastReportedRawPercent: number;
    lastReportedSide: 1 | 2;
    lastWrongToastAt: number;
    lastCleanStrokeAt: number;
    lastCleanTickAt: number;
    level1Teach: Level1TeachState;
    latestProgress: RestorationProgress | null;
    completed: boolean;
    gleamTimer: number;
    gleamDone: boolean;
    hasWetGlow: boolean;
    wetHoldRemaining: number;
    wetFadeAccum: number;
    wetFadeSteps: number;
    curlWasteAccum: number;
    flakeWasteAccum: number;
    brushWasteAccum: number;
    dropPhysics: ToolDropPhysicsState | null;
    dropFromRelease: boolean;
    dropMoveDist: number;
    dropAge: number;
    heroScale: number;
    heroCenterYOffset: number;
    heroRollZ: number;
    heroBaseTiltX: number;
    needsGlRender: boolean;
    overlayPausedDrawn: boolean;
    wetBounds: { frontRect: AtlasRect | null; backRect: AtlasRect | null };
  } | null>(null);

  const getBoardBounds = (stage: WorkbenchStage) => ({
    minX: stage.boardMinX,
    maxX: stage.boardMaxX,
    minZ: stage.boardMinZ,
    maxZ: stage.boardMaxZ,
  });

  const getTableColliderBounds = (stage: WorkbenchStage): TableColliderBounds => ({
    boardTopY: stage.boardTopY,
    boardMinX: stage.physicalBoardMinX,
    boardMaxX: stage.physicalBoardMaxX,
    boardMinZ: stage.physicalBoardMinZ,
    boardMaxZ: stage.physicalBoardMaxZ,
    platterTopY: stage.platterTopY,
    platterRadius: stage.platterRadius,
    platterCenterZ: 0.16,
    counterTopY: -0.5,
    curbTopY: -0.04,
    curbMaxZ: -1.61,
    clearance: 0.015,
  });

  // Sync mute state
  useEffect(() => {
    audioRef.current?.setMuted(muted);
  }, [muted]);

  // Silence continuous loop audio when leaving playing state
  useEffect(() => {
    if (phase !== 'playing') {
      audioRef.current?.silenceLoop();
    }
    if (simRef.current) {
      simRef.current.needsGlRender = true;
    }
  }, [phase]);

  // Tool switch tactile click & swap resting tool on table when not actively hovering item
  useEffect(() => {
    if (phase === 'playing') {
      audioRef.current?.playMicroAccent('toolSwitch');
    }
    const sim = simRef.current;
    if (sim) {
      if (objectIdRef.current === 'wrench') {
        sim.level1Teach = onLevel1ToolSelected(sim.level1Teach, activeTool);
        sim.lastWrongToastAt = 0;
        sim.lastCleanStrokeAt = 0;
        sim.lastCleanTickAt = 0;
      }
      if (phase === 'playing' && !sim.completed) {
        if (sim.dropPhysics && sim.dropPhysics.active) {
          sim.dropPhysics = createTableRestingToolState(
            sim.stage.boardTopY,
            getBoardBounds(sim.stage),
            activeTool,
          );
          sim.dropFromRelease = false;
        }
      } else {
        sim.dropPhysics = null;
        sim.dropFromRelease = false;
      }
      sim.needsGlRender = true;
    }
  }, [activeTool, phase]);

  // Smooth 180-degree flip requested by UI Flip button or F key
  useEffect(() => {
    if (flipNonce === 0) return;
    const sim = simRef.current;
    if (sim && !sim.completed) {
      sim.turn.targetYaw += Math.PI;
      sim.needsGlRender = true;
      audioRef.current?.playMicroAccent('toolSwitch');
    }
  }, [flipNonce]);

  // Rebuild hero relic & restoration grid cleanly when objectId or resetNonce changes
  useEffect(() => {
    const sim = simRef.current;
    if (!sim) return;

    sim.scene.remove(sim.hero.group);
    sim.hero.dispose();

    const nextHero = buildThreeHeroModel(
      objectId,
      sim.maxAnisotropy,
      !sim.isSoftwareGl,
    );
    const nextGrid = createRestorationGrid(
      ATLAS_GRID_W,
      ATLAS_GRID_H,
      nextHero.mask,
      nextHero.initialCrust,
      nextHero.initialRust,
      nextHero.initialTarnish,
      nextHero.initialBlackDots,
    );

    const layout = getResponsiveHeroLayout(
      objectId,
      nextHero.baseCenterY,
      sim.cssW,
      nextHero.baseTiltX,
    );
    nextHero.group.scale.setScalar(layout.scale);
    nextHero.group.position.set(
      0,
      nextHero.baseCenterY + layout.centerYOffset,
      0.16,
    );
    nextHero.group.rotation.set(layout.baseTiltX, layout.initialYaw, layout.rollZ);
    sim.scene.add(nextHero.group);
    sim.stage.setStandForObject(objectId);
    sim.stage.setStandYaw(layout.initialYaw);
    sim.stage.setFulcrumPose(
      objectId,
      nextHero.group.position,
      layout.scale,
      layout.baseTiltX,
      layout.initialYaw,
      layout.rollZ,
    );

    sim.hero = nextHero;
    sim.heroScale = layout.scale;
    sim.heroCenterYOffset = layout.centerYOffset;
    sim.heroRollZ = layout.rollZ;
    sim.heroBaseTiltX = layout.baseTiltX;
    sim.grid = nextGrid;
    sim.turn = createTurnControlState(layout.initialYaw, 0);
    sim.particles.clearWorkbench();
    sim.waste3d.clear();
    sim.stage.contactShadowMat.opacity = 0.86;
    sim.lastReportedPercent = 0;
    sim.lastReportedRawPercent = 0;
    sim.lastReportedSide = 1;
    sim.lastWrongToastAt = 0;
    sim.lastCleanStrokeAt = 0;
    sim.lastCleanTickAt = 0;
    sim.level1Teach = createLevel1TeachState(toolRef.current);
    const diffCfg = getRelicDifficultyConfig(objectId);
    const initialProgress = computeRestorationProgress(nextGrid, diffCfg);
    sim.latestProgress = initialProgress;
    sim.completed = false;
    sim.gleamTimer = 0;
    sim.gleamDone = false;
    sim.hasWetGlow = false;
    sim.wetHoldRemaining = 0;
    sim.wetFadeAccum = 0;
    sim.wetFadeSteps = 0;
    sim.wetBounds.frontRect = null;
    sim.wetBounds.backRect = null;
    sim.curlWasteAccum = 0;
    sim.flakeWasteAccum = 0;
    sim.brushWasteAccum = 0;
    sim.dropPhysics = createTableRestingToolState(
      sim.stage.boardTopY,
      getBoardBounds(sim.stage),
      toolRef.current,
    );
    sim.dropFromRelease = false;
    sim.dropMoveDist = 0;
    sim.dropAge = 0;
    sim.needsGlRender = true;
    sim.overlayPausedDrawn = false;

    callbacksRef.current.onActiveSideChange(1);
    callbacksRef.current.onProgressChange(initialProgress);
  }, [objectId, resetNonce]);

  // Main isolated WebGL & 2D Particle Overlay setup
  useEffect(() => {
    const mount = glMountRef.current;
    const overlay = overlayCanvasRef.current;
    const container = containerRef.current;
    if (!mount || !overlay || !container) return;

    const overlayCtx = overlay.getContext('2d');
    if (!overlayCtx) return;

    if (!audioRef.current) {
      audioRef.current = new AsmrAudioEngine();
    }
    const audio = audioRef.current;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl =
      /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuStr);

    if (isSoftwareGl) {
      renderer.setPixelRatio(1);
      renderer.shadowMap.enabled = false;
    } else {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mount.replaceChildren(renderer.domElement);

    const maxAnisotropy = isSoftwareGl
      ? 1
      : Math.min(4, renderer.capabilities.getMaxAnisotropy());

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1d2228);
    scene.fog = new THREE.Fog(0x1d2228, 13, 24);

    // Soft studio IBL environment so metal reads cleanly without harsh sunlight glare
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.09);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Diffused overhead workshop key + balanced ambient fill (prevents blinding specular flashes)
    const hemiLight = new THREE.HemisphereLight(0xfff4e2, 0x3b2a1c, 0.84);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff0da, 1.15);
    keyLight.position.set(3.2, 6.8, 3.8);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 18;
      keyLight.shadow.camera.left = -4.5;
      keyLight.shadow.camera.right = 4.5;
      keyLight.shadow.camera.top = 4.5;
      keyLight.shadow.camera.bottom = -4.5;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xcbe2ff, 0.5);
    rimLight.position.set(-4.2, 4.2, -3.2);
    scene.add(rimLight);

    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 45);
    camera.position.set(0, 4.15, 5.75);
    camera.lookAt(0, 0.20, -0.45);

    const stage = buildWorkbenchStage(maxAnisotropy, !isSoftwareGl);
    stage.setStandForObject(objectIdRef.current);
    stage.setStandYaw(0.18);
    scene.add(stage.root);

    const hero = buildThreeHeroModel(
      objectIdRef.current,
      maxAnisotropy,
      !isSoftwareGl,
    );
    hero.group.position.set(0, hero.baseCenterY, 0.16);
    hero.group.rotation.set(hero.baseTiltX, 0.18, 0);
    scene.add(hero.group);

    const toolRig = buildThreeToolRig(!isSoftwareGl);
    scene.add(toolRig.root);

    const waste3d = new Waste3DSystem(
      stage.boardTopY,
      stage.boardMinX,
      stage.boardMaxX,
      stage.boardMinZ,
      stage.boardMaxZ,
      !isSoftwareGl,
    );
    scene.add(waste3d.root);

    const grid = createRestorationGrid(
      ATLAS_GRID_W,
      ATLAS_GRID_H,
      hero.mask,
      hero.initialCrust,
      hero.initialRust,
      hero.initialTarnish,
      hero.initialBlackDots,
    );

    const particles = new ParticleSystem(1440, 900);
    const turn = createTurnControlState(0.18, 0);

    const simState = {
      scene,
      camera,
      renderer,
      stage,
      hero,
      toolRig,
      waste3d,
      grid,
      particles,
      turn,
      isSoftwareGl,
      maxAnisotropy,
      cssW: 1280,
      cssH: 720,
      rectLeft: 0,
      rectTop: 0,
      rectW: 1280,
      rectH: 720,
      boardScreenBottomY: 620,
      boardCenterScreenX: 640,
      boardCenterScreenY: 420,
      lastReportedPercent: 0,
      lastReportedRawPercent: 0,
      lastReportedSide: 1 as 1 | 2,
      lastWrongToastAt: 0,
      lastCleanStrokeAt: 0,
      lastCleanTickAt: 0,
      level1Teach: createLevel1TeachState(toolRef.current),
      latestProgress: null as RestorationProgress | null,
      completed: false,
      gleamTimer: 0,
      gleamDone: false,
      hasWetGlow: false,
      wetHoldRemaining: 0,
      wetFadeAccum: 0,
      wetFadeSteps: 0,
      curlWasteAccum: 0,
      flakeWasteAccum: 0,
      brushWasteAccum: 0,
      dropPhysics: createTableRestingToolState(
        stage.boardTopY,
        getBoardBounds(stage),
        toolRef.current,
      ) as ToolDropPhysicsState | null,
      dropFromRelease: false,
      dropMoveDist: 0,
      dropAge: 0,
      heroScale: 1,
      heroCenterYOffset: 0,
      heroRollZ: 0,
      heroBaseTiltX: hero.baseTiltX,
      needsGlRender: true,
      overlayPausedDrawn: false,
      wetBounds: { frontRect: null as AtlasRect | null, backRect: null as AtlasRect | null },
    };
    const initialProgress = computeRestorationProgress(
      grid,
      getRelicDifficultyConfig(objectIdRef.current),
    );
    simState.latestProgress = initialProgress;
    simRef.current = simState;
    callbacksRef.current.onActiveSideChange(1);
    callbacksRef.current.onProgressChange(initialProgress);

    const _projTmpVec = new THREE.Vector3();
    const projectWorldToScreen = (
      worldPos: THREE.Vector3,
      out: { x: number; y: number },
    ) => {
      _projTmpVec.copy(worldPos).project(camera);
      out.x = ((_projTmpVec.x + 1) * 0.5) * simState.cssW;
      out.y = ((-_projTmpVec.y + 1) * 0.5) * simState.cssH;
    };

    const _syncPMinX = new THREE.Vector3();
    const _syncPMaxX = new THREE.Vector3();
    const _syncPMinZ = new THREE.Vector3();
    const _syncPMaxZ = new THREE.Vector3();
    const _syncPCenter = new THREE.Vector3();
    const _syncTmp = { x: 0, y: 0 };

    const syncBoardScreenMetrics = () => {
      _syncPMinX.set(stage.boardMinX, stage.boardTopY, 0.25);
      _syncPMaxX.set(stage.boardMaxX, stage.boardTopY, 0.25);
      _syncPMinZ.set(0, stage.boardTopY, stage.boardMinZ);
      _syncPMaxZ.set(0, stage.boardTopY, stage.boardMaxZ);
      _syncPCenter.set(0, stage.boardTopY, 0.25);

      projectWorldToScreen(_syncPMinX, _syncTmp);
      const leftX = _syncTmp.x;
      projectWorldToScreen(_syncPMaxX, _syncTmp);
      const rightX = _syncTmp.x;
      projectWorldToScreen(_syncPMinZ, _syncTmp);
      const topY = _syncTmp.y;
      projectWorldToScreen(_syncPMaxZ, _syncTmp);
      const bottomY = _syncTmp.y;
      projectWorldToScreen(_syncPCenter, _syncTmp);

      simState.boardScreenBottomY = bottomY;
      simState.boardCenterScreenX = _syncTmp.x;
      simState.boardCenterScreenY = _syncTmp.y;
      simState.particles.setBoardBounds(
        Math.min(leftX, rightX),
        Math.max(leftX, rightX),
        Math.min(topY, bottomY),
        Math.max(topY, bottomY),
      );
    };

    const syncCachedRect = () => {
      const rect = container.getBoundingClientRect();
      simState.rectLeft = rect.left;
      simState.rectTop = rect.top;
      simState.rectW = Math.max(1, rect.width);
      simState.rectH = Math.max(1, rect.height);
      return rect;
    };

    let hasSizedOnce = false;
    const handleResize = () => {
      simState.overlayPausedDrawn = false;
      const rect = syncCachedRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(320, Math.floor(rect.height));
      simState.cssW = w;
      simState.cssH = h;

      const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      overlay.width = Math.floor(w * dpr);
      overlay.height = Math.floor(h * dpr);

      renderer.setSize(w, h, false);
      camera.aspect = w / h;

      const isMobile = w < 720;
      stage.setCompactMobile(isMobile);
      waste3d.setBoardBounds(
        stage.boardMinX,
        stage.boardMaxX,
        stage.boardMinZ,
        stage.boardMaxZ,
      );

      const layout = getResponsiveHeroLayout(
        objectIdRef.current,
        simState.hero.baseCenterY,
        w,
        simState.hero.baseTiltX,
      );
      simState.heroScale = layout.scale;
      simState.heroCenterYOffset = layout.centerYOffset;
      simState.heroRollZ = layout.rollZ;
      simState.heroBaseTiltX = layout.baseTiltX;
      if (!simState.completed) {
        simState.hero.group.scale.setScalar(layout.scale);
        simState.hero.group.position.set(
          0,
          simState.hero.baseCenterY + layout.centerYOffset,
          0.16,
        );
        simState.hero.group.rotation.z = layout.rollZ;
        if (!hasSizedOnce) {
          simState.turn = createTurnControlState(layout.initialYaw, 0);
          simState.hero.group.rotation.x = layout.baseTiltX;
          simState.hero.group.rotation.y = layout.initialYaw;
          stage.setStandYaw(layout.initialYaw);
        }
        simState.stage.setFulcrumPose(
          objectIdRef.current,
          simState.hero.group.position,
          layout.scale,
          simState.hero.group.rotation.x,
          simState.hero.group.rotation.y,
          layout.rollZ,
        );
      }
      hasSizedOnce = true;

      if (isMobile) {
        camera.fov = 47;
        camera.position.set(0, 3.36, 5.04);
        camera.lookAt(0, 0.44, 0.12);
      } else {
        camera.fov = 40;
        camera.position.set(0, 3.85, 5.35);
        camera.lookAt(0, 0.20, -0.38);
      }
      camera.updateProjectionMatrix();
      syncBoardScreenMetrics();
      if (simState.dropPhysics && simState.dropPhysics.active) {
        simState.dropPhysics = createTableRestingToolState(
          stage.boardTopY,
          getBoardBounds(stage),
          toolRef.current,
        );
      }
      renderer.render(scene, camera);
      simState.needsGlRender = false;
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    handleResize();
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const raycaster = new THREE.Raycaster();
    const mouseNdc = new THREE.Vector2();
    const keys = { left: false, right: false };

    const pointer = {
      mode: 'idle' as 'idle' | 'clean' | 'rotate',
      clientX: 0,
      clientY: 0,
      prevClientX: 0,
      prevClientY: 0,
      screenX: 0,
      screenY: 0,
      inside: false,
      hoveringHero: false,
      directHoveringHero: false,
      hadCleanContact: false,
      strokeRemovedProgress: false,
      stuckOnHero: false,
      hasLastAtlas: false,
      lastAtlasX: 0,
      lastAtlasY: 0,
      lastAtlasGroupId: 0,
      hitWorldPos: new THREE.Vector3(0, hero.baseCenterY, 0.24),
      hitWorldNormal: new THREE.Vector3(0, 0, 1),
      surfaceClearance: 0,
      speed: 0,
      tiltAngle: 0,
      pressAmount: 0,
      shakeX: 0,
      shakeY: 0,
      surfaceContact: 0,
      rustRatio: 1,
      shineRatio: 0,
      activeRemoval: 0,
      resistanceRatio: 0,
      countedStroke: false,
      hoverDirty: false,
    };

    const _probeOrigin = new THREE.Vector3();
    const _probeDir = new THREE.Vector3();
    const _probeRight = new THREE.Vector3();
    const _probeFwd = new THREE.Vector3();
    const _probeToCam = new THREE.Vector3();
    const _probeUpAxis = new THREE.Vector3(0, 1, 0);
    const _probeRaycaster = new THREE.Raycaster();

    const measureFootprintClearance = (
      hitPos: THREE.Vector3,
      hitNorm: THREE.Vector3,
    ): number => {
      if (toolRef.current === 'laser') return 0;
      _probeToCam.subVectors(camera.position, hitPos);
      const safe = computeOutwardSafeAxis(hitNorm, _probeToCam);
      _probeDir.set(-safe.x, -safe.y, -safe.z);

      _probeRight.crossVectors(_probeUpAxis, _probeDir);
      if (_probeRight.lengthSq() < 0.001) {
        _probeRight.set(1, 0, 0);
      } else {
        _probeRight.normalize();
      }
      _probeFwd.crossVectors(_probeDir, _probeRight).normalize();

      const toolScale = getToolVisualScale(toolRef.current);
      const offsets: [number, number][] = [
        [0.18 * toolScale, 0.0],
        [0.36 * toolScale, 0.06 * toolScale],
        [-0.14 * toolScale, 0.0],
        [0.0, 0.14 * toolScale],
      ];
      const probeDist = 0.85;
      let maxProtrusion = 0;

      for (const [ox, oz] of offsets) {
        _probeOrigin
          .copy(hitPos)
          .addScaledVector(_probeRight, ox)
          .addScaledVector(_probeFwd, oz)
          .addScaledVector(_probeDir, -probeDist);
        _probeRaycaster.set(_probeOrigin, _probeDir);
        _probeRaycaster.near = 0.01;
        _probeRaycaster.far = probeDist + 0.2;
        const hits = _probeRaycaster.intersectObjects(
          simState.hero.raycastTargets,
          false,
        );
        if (hits.length > 0 && hits[0].distance < probeDist) {
          const protrusion = probeDist - hits[0].distance;
          if (protrusion > maxProtrusion) {
            maxProtrusion = protrusion;
          }
        }
      }
      return Math.min(0.42, maxProtrusion);
    };

    const tmpScreen = { x: 0, y: 0 };
    const boardFloorRef = new THREE.Vector3();

    const stampStrokeCapsule = (
      pts: readonly Point2D[],
      dx: number,
      dy: number,
      spawnScreenX: number,
      spawnScreenY: number,
      dirtyState: { rects: AtlasRect[]; pbr: boolean; bump: boolean },
    ): boolean => {
      if (pts.length === 0) return false;
      const hModel = simState.hero;
      const diffCfg = getRelicDifficultyConfig(objectIdRef.current);
      const wearScale = diffCfg.wearScale;
      const lemonScale = diffCfg.lemonScale;
      const easyScale = diffCfg.easyScale;
      const tool = toolRef.current;
      const toolSpec = TOOLS.find((t) => t.id === tool) ?? TOOLS[0];
      // Match stamp radius cleanly to visual dotted tool tip (~30-44 atlas px) so adjacent jaws/surfaces never cross-clean
      const radiusPx = toolSpec.radiusPx * 0.56;
      const easyRadiusPx = tool === 'laser' ? radiusPx : radiusPx * 1.08;

      let minPxX = pts[0].x;
      let maxPxX = pts[0].x;
      let minPxY = pts[0].y;
      let maxPxY = pts[0].y;
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i];
        if (p.x < minPxX) minPxX = p.x;
        if (p.x > maxPxX) maxPxX = p.x;
        if (p.y < minPxY) minPxY = p.y;
        if (p.y > maxPxY) maxPxY = p.y;
      }

      const pad = Math.ceil(easyRadiusPx + 2);
      const x0 = Math.max(0, Math.floor(minPxX - pad));
      const x1 = Math.min(ATLAS_SIZE, Math.ceil(maxPxX + pad));
      const clampedY = clampAtlasBoundsToHemisphere(
        Math.floor(minPxY - pad),
        Math.ceil(maxPxY + pad),
        pts[0].y,
        ATLAS_SIZE,
      );
      const y0 = clampedY.y0;
      const y1 = clampedY.y1;
      const bw = x1 - x0;
      const bh = y1 - y0;
      if (bw <= 0 || bh <= 0) return false;

      const endPt = pts[pts.length - 1];
      const endLx = endPt.x - x0;
      const endLy = endPt.y - y0;
      const dragDist = Math.hypot(dx, dy);
      const normX = dragDist > 0.5 ? -dy / dragDist : 0;
      const normY = dragDist > 0.5 ? dx / dragDist : 1;

      const {
        silAlpha,
        crustCtx,
        softLayerCtx,
        softenCtx,
        medCtx,
        dotsCtx,
        tarnishCtx,
        polishCtx,
        wetCtx,
      } = hModel;

      let acidApplied = 0;
      let crustRemoved = 0;
      let softenedCrustRemoved = 0;
      let hardCrustHit = 0;
      let rustRemoved = 0;
      let tarnishRemoved = 0;
      let dotsRemoved = 0;
      let polishAdded = 0;
      let activityPixels = 0;
      let anyTextureModified = false;

      let cachedCrustImg: ImageData | null = null;
      let cachedSoftenImg: ImageData | null = null;
      let cachedMedImg: ImageData | null = null;
      let cachedTarnishImg: ImageData | null = null;
      let cachedPolishImg: ImageData | null = null;

      const heavyMask = hModel.heavySurfaceMask;
      const partOwnerMask = hModel.partOwnerMask;
      const activeGroupId = resolveStrokePartGroupId(partOwnerMask, ATLAS_SIZE, pts);
      const rSq = radiusPx * radiusPx;
      const invR = 1 / Math.max(1, radiusPx);

      if (tool === 'lemon') {
        // Lemon strictly penetrates & softens rust layers—it never directly strips crust, rust, or tarnish
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const softenImg = softenCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);
        const tarnishImg = tarnishCtx.getImageData(x0, y0, bw, bh);
        const wetImg = wetCtx.getImageData(x0, y0, bw, bh);
        cachedCrustImg = crustImg;
        cachedSoftenImg = softenImg;
        cachedMedImg = medImg;
        cachedTarnishImg = tarnishImg;

        let softenChanged = false;
        let wetChanged = false;
        let touchedWetZone = false;
        const glowRSq = rSq * 0.78;
        const invGlowR = 1 / Math.max(1, radiusPx * 0.88);
        for (let py = 0; py < bh; py++) {
          const ay = y0 + py;
          const ayRow = ay * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            const owner = partOwnerMask[ayRow + px];
            if (owner === 0) continue;
            if (activeGroupId !== 0 && owner !== activeGroupId) continue;

            const dSq = computeMinDistSqToPolyline(x0 + px, ay, pts);
            if (dSq > rSq) continue;

            const pIdx = (py * bw + px) * 4;
            if (dSq <= glowRSq) {
              touchedWetZone = true;
              const gt = Math.max(0, Math.min(1, 1 - Math.sqrt(dSq) * invGlowR));
              const gs = gt * gt * (3 - 2 * gt);
              const prevW = wetImg.data[pIdx + 3];
              const nextW = Math.min(165, prevW + Math.round(38 * gs));
              if (nextW > prevW) {
                wetImg.data[pIdx] = 246;
                wetImg.data[pIdx + 1] = 206;
                wetImg.data[pIdx + 2] = 70;
                wetImg.data[pIdx + 3] = nextW;
                wetChanged = true;
              }
            }

            const cA = crustImg.data[pIdx + 3];
            const mA = medImg.data[pIdx + 3];
            const tA = tarnishImg.data[pIdx + 3];
            if (cA <= 15 && mA <= 15 && tA <= 15) continue;

            const t = Math.max(0, Math.min(1, 1 - Math.sqrt(dSq) * invR));
            const smooth = t * t * (3 - 2 * t);
            const w = Math.min(1, smooth * 1.35);
            const prevS = softenImg.data[pIdx + 3];
            const nextS = Math.min(
              255,
              prevS + Math.max(w > 0.02 ? 4 : 0, Math.round(255 * w * lemonScale)),
            );
            if (nextS > prevS) {
              softenImg.data[pIdx] = 255;
              softenImg.data[pIdx + 1] = 255;
              softenImg.data[pIdx + 2] = 255;
              softenImg.data[pIdx + 3] = nextS;
              acidApplied += (nextS - prevS) / 255;
              activityPixels++;
              softenChanged = true;
            }
          }
        }
        if (softenChanged) {
          softenCtx.putImageData(softenImg, x0, y0);
          anyTextureModified = true;
        }
        if (wetChanged) {
          wetCtx.putImageData(wetImg, x0, y0);
          anyTextureModified = true;
        }
        if (wetChanged || touchedWetZone) {
          recordWetDirtyBounds(simState.wetBounds, x0, y0, x1, y1, ATLAS_SIZE);
          simState.hasWetGlow = true;
          simState.wetHoldRemaining = WET_HOLD_SEC;
          simState.wetFadeSteps = 0;
          simState.wetFadeAccum = 0;
        }

        if ((acidApplied > 1.5 || activityPixels > 8) && Math.random() < 0.78) {
          boardFloorRef.set(
            pointer.hitWorldPos.x,
            simState.stage.boardTopY,
            pointer.hitWorldPos.z + 0.15,
          );
          projectWorldToScreen(boardFloorRef, tmpScreen);
          const boardDropY = Math.max(tmpScreen.y, simState.boardScreenBottomY - 12);
          simState.particles.spawnFizzBubble(spawnScreenX, spawnScreenY);
          if (Math.random() < 0.6) {
            simState.particles.spawnLemonDrip(spawnScreenX, spawnScreenY, boardDropY);
          }
          audio.playMicroAccent('fizz');
        }
      } else if (tool === 'razor') {
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const softLayerImg = softLayerCtx.getImageData(x0, y0, bw, bh);
        const softenImg = softenCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);
        const wetImg = simState.hasWetGlow ? wetCtx.getImageData(x0, y0, bw, bh) : null;
        cachedCrustImg = crustImg;
        cachedSoftenImg = softenImg;
        cachedMedImg = medImg;
        let crustChanged = false;
        let medChanged = false;

        let crustWasteR = 0;
        let crustWasteG = 0;
        let crustWasteB = 0;
        let crustWasteWeight = 0;
        let medWasteR = 0;
        let medWasteG = 0;
        let medWasteB = 0;
        let medWasteWeight = 0;

        for (let py = 0; py < bh; py++) {
          const ay = y0 + py;
          const ayRow = ay * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            if (heavyMask[ayRow + px] === 0) continue;
            if (activeGroupId !== 0 && partOwnerMask[ayRow + px] !== activeGroupId) {
              continue;
            }
            const dSq = computeMinDistSqToPolyline(x0 + px, ay, pts);
            if (dSq > rSq) continue;

            const t = Math.max(0, Math.min(1, 1 - Math.sqrt(dSq) * invR));
            const smooth = t * t * (3 - 2 * t);
            const w = Math.min(1, smooth * 1.18);
            if (w <= 0.01) continue;

            const pIdx = (py * bw + px) * 4;
            const cA = crustImg.data[pIdx + 3];
            const softA = softenImg.data[pIdx + 3];
            const isSoft = softA > 65;

            if (cA > 0) {
              const peelRate = (isSoft ? 0.98 : 0.28) * wearScale;
              const minDelta = Math.max(2, Math.round((isSoft ? 28 : 7) * wearScale));
              const delta = Math.max(minDelta, Math.round(cA * peelRate * w));
              const nextCA = Math.max(0, cA - delta);
              const removed = (cA - nextCA) / 255;

              if (removed > 0) {
                const softBlend = softA / 255;
                let pixR =
                  crustImg.data[pIdx] * (1 - softBlend) +
                  softLayerImg.data[pIdx] * softBlend;
                let pixG =
                  crustImg.data[pIdx + 1] * (1 - softBlend) +
                  softLayerImg.data[pIdx + 1] * softBlend;
                let pixB =
                  crustImg.data[pIdx + 2] * (1 - softBlend) +
                  softLayerImg.data[pIdx + 2] * softBlend;
                if (wetImg) {
                  const wetA = wetImg.data[pIdx + 3] / 255;
                  if (wetA > 0) {
                    pixR = pixR * (1 - wetA) + wetImg.data[pIdx] * wetA;
                    pixG = pixG * (1 - wetA) + wetImg.data[pIdx + 1] * wetA;
                    pixB = pixB * (1 - wetA) + wetImg.data[pIdx + 2] * wetA;
                  }
                }
                crustWasteR += pixR * removed;
                crustWasteG += pixG * removed;
                crustWasteB += pixB * removed;
                crustWasteWeight += removed;
              }

              crustImg.data[pIdx + 3] = nextCA <= 8 ? 0 : nextCA;
              crustRemoved += removed;
              if (isSoft) softenedCrustRemoved += removed;
              else hardCrustHit += removed;
              activityPixels++;
              crustChanged = true;
            } else if (medImg.data[pIdx + 3] > 20) {
              // Scrape on exposed medium rust—noticeably smoother if lemon-softened
              const mA = medImg.data[pIdx + 3];
              const rustScrapeRate = (isSoft ? 0.42 : 0.22) * wearScale;
              const minMDelta = Math.max(2, Math.round(4 * wearScale));
              const dm = Math.max(minMDelta, Math.round(mA * rustScrapeRate * w));
              const nextMA = mA - dm <= 10 ? 0 : mA - dm;
              const removedRust = (mA - nextMA) / 255;
              if (removedRust > 0) {
                medImg.data[pIdx + 3] = nextMA;
                softenImg.data[pIdx + 3] = Math.round(softA * (nextMA / mA));
                rustRemoved += removedRust;
                let pixR = medImg.data[pIdx];
                let pixG = medImg.data[pIdx + 1];
                let pixB = medImg.data[pIdx + 2];
                if (wetImg) {
                  const wetA = wetImg.data[pIdx + 3] / 255;
                  if (wetA > 0) {
                    pixR = pixR * (1 - wetA) + wetImg.data[pIdx] * wetA;
                    pixG = pixG * (1 - wetA) + wetImg.data[pIdx + 1] * wetA;
                    pixB = pixB * (1 - wetA) + wetImg.data[pIdx + 2] * wetA;
                  }
                }
                medWasteR += pixR * removedRust;
                medWasteG += pixG * removedRust;
                medWasteB += pixB * removedRust;
                medWasteWeight += removedRust;
                activityPixels++;
                medChanged = true;
              }
            }
          }
        }

        if (crustChanged) crustCtx.putImageData(crustImg, x0, y0);
        if (medChanged) softenCtx.putImageData(softenImg, x0, y0);
        if (medChanged) medCtx.putImageData(medImg, x0, y0);
        if (crustChanged || medChanged) {
          anyTextureModified = true;
          dirtyState.pbr = true;
          dirtyState.bump = true;
        }

        const scrapedMass = crustRemoved + rustRemoved * 0.55;
        const useCrustPalette = crustWasteWeight > 0.08;
        const activeR = useCrustPalette ? crustWasteR : medWasteR;
        const activeG = useCrustPalette ? crustWasteG : medWasteG;
        const activeB = useCrustPalette ? crustWasteB : medWasteB;
        const activeWeight = useCrustPalette ? crustWasteWeight : medWasteWeight;
        if (scrapedMass > 0 && activeWeight > 0) {
          const scrapColors = computeScrapColorFromTotals(
            activeR,
            activeG,
            activeB,
            activeWeight,
          );
          simState.curlWasteAccum += scrapedMass;
          simState.flakeWasteAccum += scrapedMass;

          const curlBudget = consumeScrapMass(simState.curlWasteAccum, 150, 4);
          simState.curlWasteAccum = curlBudget.remainder;
          if (curlBudget.count > 0) {
            const dragDirX = dragDist > 0.5 ? dx / dragDist : 0;
            for (let k = 0; k < curlBudget.count; k++) {
              simState.waste3d.spawnCurlStrip(
                pointer.hitWorldPos,
                dragDirX,
                scrapColors.r,
                scrapColors.g,
                scrapColors.b,
              );
            }
            audio.playMicroAccent('flake');
          }

          const flakeBudget = consumeScrapMass(simState.flakeWasteAccum, 120, 5);
          simState.flakeWasteAccum = flakeBudget.remainder;
          for (let k = 0; k < flakeBudget.count; k++) {
            simState.waste3d.spawnRustFlake(
              pointer.hitWorldPos,
              scrapColors.r,
              scrapColors.g,
              scrapColors.b,
            );
          }
        }
      } else if (tool === 'brush') {
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const softLayerImg = softLayerCtx.getImageData(x0, y0, bw, bh);
        const softenImg = softenCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);
        const wetImg = simState.hasWetGlow ? wetCtx.getImageData(x0, y0, bw, bh) : null;
        cachedCrustImg = crustImg;
        cachedSoftenImg = softenImg;
        cachedMedImg = medImg;
        let crustChanged = false;
        let softenChanged = false;
        let medChanged = false;

        let wasteR = 0;
        let wasteG = 0;
        let wasteB = 0;
        let wasteWeight = 0;

        for (let py = 0; py < bh; py++) {
          const ay = y0 + py;
          const ayRow = ay * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            if (heavyMask[ayRow + px] === 0) continue;
            if (activeGroupId !== 0 && partOwnerMask[ayRow + px] !== activeGroupId) {
              continue;
            }
            const ax = x0 + px;
            const dSq = computeMinDistSqToPolyline(ax, ay, pts);
            if (dSq > rSq) continue;

            const t = Math.max(0, Math.min(1, 1 - Math.sqrt(dSq) * invR));
            const smooth = t * t * (3 - 2 * t);
            // Subtle deterministic wire-bristle texture along drag normal for authentic tactile sweep
            const across = ax * normX + ay * normY;
            const bristleGrain = 0.86 + 0.14 * Math.cos(across * 0.48);
            const w = Math.min(1, smooth * bristleGrain * 1.15);
            if (w <= 0.01) continue;

            const pIdx = (py * bw + px) * 4;
            const cA = crustImg.data[pIdx + 3];
            const softA = softenImg.data[pIdx + 3];
            const isSoft = softA > 65;

            if (cA > 0) {
              const crustRate = (isSoft ? 0.48 : 0.2) * wearScale;
              const minCDelta = Math.max(2, Math.round(3 * wearScale));
              const dc = Math.max(minCDelta, Math.round(cA * crustRate * w));
              const nextCA = cA - dc <= 8 ? 0 : cA - dc;
              const removedCrust = (cA - nextCA) / 255;
              if (removedCrust > 0) {
                const softBlend = softA / 255;
                let pixR =
                  crustImg.data[pIdx] * (1 - softBlend) +
                  softLayerImg.data[pIdx] * softBlend;
                let pixG =
                  crustImg.data[pIdx + 1] * (1 - softBlend) +
                  softLayerImg.data[pIdx + 1] * softBlend;
                let pixB =
                  crustImg.data[pIdx + 2] * (1 - softBlend) +
                  softLayerImg.data[pIdx + 2] * softBlend;
                if (wetImg) {
                  const wetA = wetImg.data[pIdx + 3] / 255;
                  if (wetA > 0) {
                    pixR = pixR * (1 - wetA) + wetImg.data[pIdx] * wetA;
                    pixG = pixG * (1 - wetA) + wetImg.data[pIdx + 1] * wetA;
                    pixB = pixB * (1 - wetA) + wetImg.data[pIdx + 2] * wetA;
                  }
                }
                wasteR += pixR * removedCrust;
                wasteG += pixG * removedCrust;
                wasteB += pixB * removedCrust;
                wasteWeight += removedCrust;
              }
              crustImg.data[pIdx + 3] = nextCA;
              crustRemoved += removedCrust;
              activityPixels++;
              if (nextCA !== cA) crustChanged = true;
            }

            const updatedCA = crustImg.data[pIdx + 3];
            if (updatedCA < 120) {
              const mA = medImg.data[pIdx + 3];
              if (mA > 0) {
                const rate =
                  (updatedCA < 35
                    ? isSoft
                      ? 0.98
                      : 0.78
                    : isSoft
                      ? 0.78
                      : 0.44) * wearScale;
                const minMDelta = Math.max(3, Math.round((isSoft ? 22 : 14) * wearScale));
                const dm = Math.max(minMDelta, Math.round(mA * rate * w));
                const nextMA = mA - dm <= 8 ? 0 : mA - dm;
                const removedRust = (mA - nextMA) / 255;
                if (removedRust > 0) {
                  let pixR = medImg.data[pIdx];
                  let pixG = medImg.data[pIdx + 1];
                  let pixB = medImg.data[pIdx + 2];
                  if (wetImg) {
                    const wetA = wetImg.data[pIdx + 3] / 255;
                    if (wetA > 0) {
                      pixR = pixR * (1 - wetA) + wetImg.data[pIdx] * wetA;
                      pixG = pixG * (1 - wetA) + wetImg.data[pIdx + 1] * wetA;
                      pixB = pixB * (1 - wetA) + wetImg.data[pIdx + 2] * wetA;
                    }
                  }
                  wasteR += pixR * removedRust;
                  wasteG += pixG * removedRust;
                  wasteB += pixB * removedRust;
                  wasteWeight += removedRust;
                  medChanged = true;
                }
                medImg.data[pIdx + 3] = nextMA;
                if (updatedCA === 0 && softA > 0) {
                  softenImg.data[pIdx + 3] =
                    nextMA === 0 ? 0 : Math.round(softA * (nextMA / mA));
                  softenChanged = true;
                }
                rustRemoved += removedRust;
                activityPixels++;
              }
            }
          }
        }

        if (crustChanged) crustCtx.putImageData(crustImg, x0, y0);
        if (softenChanged) softenCtx.putImageData(softenImg, x0, y0);
        if (medChanged) medCtx.putImageData(medImg, x0, y0);
        if (crustChanged || softenChanged || medChanged) anyTextureModified = true;
        if (crustChanged || medChanged) {
          dirtyState.pbr = true;
          dirtyState.bump = true;
        }

        const brushedMass = crustRemoved + rustRemoved;
        if (brushedMass > 0 && wasteWeight > 0) {
          const scrapColors = computeScrapColorFromTotals(
            wasteR,
            wasteG,
            wasteB,
            wasteWeight,
          );
          if (brushedMass > 0.4 && Math.random() < 0.78) {
            simState.particles.spawnDustPuff(
              spawnScreenX,
              spawnScreenY,
              scrapColors.color,
              scrapColors.midRgba,
              scrapColors.outerRgba,
            );
          }

          simState.brushWasteAccum += brushedMass;
          const dustBudget = consumeScrapMass(simState.brushWasteAccum, 90, 6);
          simState.brushWasteAccum = dustBudget.remainder;
          if (dustBudget.count > 0) {
            const dirX = dragDist > 0.5 ? dx / dragDist : 0;
            for (let k = 0; k < dustBudget.count; k++) {
              simState.waste3d.spawnBrushDust(
                pointer.hitWorldPos,
                dirX,
                scrapColors.r,
                scrapColors.g,
                scrapColors.b,
              );
            }
          }
        }
      } else if (tool === 'cloth') {
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);
        const tarnishImg = tarnishCtx.getImageData(x0, y0, bw, bh);
        const polishImg = polishCtx.getImageData(x0, y0, bw, bh);
        cachedCrustImg = crustImg;
        cachedMedImg = medImg;
        cachedTarnishImg = tarnishImg;
        cachedPolishImg = polishImg;
        let crustChanged = false;
        let medChanged = false;
        let tarnishChanged = false;
        let polishChanged = false;

        for (let py = 0; py < bh; py++) {
          const ay = y0 + py;
          const ayRow = ay * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            if (heavyMask[ayRow + px] === 0) continue;
            if (activeGroupId !== 0 && partOwnerMask[ayRow + px] !== activeGroupId) {
              continue;
            }
            const dSq = computeMinDistSqToPolyline(x0 + px, ay, pts);
            if (dSq > rSq) continue;

            const t = Math.max(0, Math.min(1, 1 - Math.sqrt(dSq) * invR));
            const smooth = t * t * (3 - 2 * t);
            const w = Math.min(1, smooth * 1.25);
            const pIdx = (py * bw + px) * 4;
            const cA = crustImg.data[pIdx + 3];
            const mA = medImg.data[pIdx + 3];

            if (cA > 85) {
              const dc = Math.max(2, Math.round(cA * 0.2 * wearScale * w));
              const nextCA = cA - dc <= 10 ? 0 : cA - dc;
              crustImg.data[pIdx + 3] = nextCA;
              crustRemoved += (cA - nextCA) / 255;
              activityPixels++;
              if (nextCA !== cA) crustChanged = true;
            } else if (mA > 95) {
              const dm = Math.max(2, Math.round(mA * 0.22 * wearScale * w));
              const nextMA = mA - dm <= 10 ? 0 : mA - dm;
              medImg.data[pIdx + 3] = nextMA;
              rustRemoved += (mA - nextMA) / 255;
              activityPixels++;
              if (nextMA !== mA) medChanged = true;
            } else {
              const tA = tarnishImg.data[pIdx + 3];
              if (tA > 0) {
                const minTDelta = Math.max(4, Math.round(16 * wearScale));
                const dt = Math.max(minTDelta, Math.round(tA * 0.96 * wearScale * w));
                const nextTA = tA - dt <= 8 ? 0 : tA - dt;
                tarnishImg.data[pIdx + 3] = nextTA;
                tarnishRemoved += (tA - nextTA) / 255;
                activityPixels++;
                if (nextTA !== tA) tarnishChanged = true;
              }
              if (tarnishImg.data[pIdx + 3] < 95) {
                const prevP = polishImg.data[pIdx + 3];
                const nextP = Math.min(
                  255,
                  prevP + Math.max(w > 0.02 ? 6 : 0, Math.round(250 * wearScale * w)),
                );
                if (nextP > prevP) {
                  polishImg.data[pIdx] = 255;
                  polishImg.data[pIdx + 1] = 255;
                  polishImg.data[pIdx + 2] = 255;
                  polishImg.data[pIdx + 3] = nextP;
                  polishAdded += (nextP - prevP) / 255;
                  activityPixels++;
                  polishChanged = true;
                }
              }
            }
          }
        }

        if (crustChanged) crustCtx.putImageData(crustImg, x0, y0);
        if (medChanged) medCtx.putImageData(medImg, x0, y0);
        if (tarnishChanged) tarnishCtx.putImageData(tarnishImg, x0, y0);
        if (polishChanged) polishCtx.putImageData(polishImg, x0, y0);
        if (crustChanged || medChanged || tarnishChanged || polishChanged) {
          anyTextureModified = true;
          dirtyState.pbr = true;
        }
        if (crustChanged || medChanged) {
          dirtyState.bump = true;
        }

        if ((polishAdded > 0.6 || tarnishRemoved > 0.6) && Math.random() < 0.82) {
          simState.particles.spawnPolishSparkle(spawnScreenX, spawnScreenY);
        }
      } else if (tool === 'laser') {
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);
        const dotsImg = dotsCtx.getImageData(x0, y0, bw, bh);
        cachedCrustImg = crustImg;
        cachedMedImg = medImg;
        let crustChanged = false;
        let medChanged = false;
        let dotsChanged = false;

        for (let py = 0; py < bh; py++) {
          const ay = y0 + py;
          const ayRow = ay * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            const owner = partOwnerMask[ayRow + px];
            if (owner === 0) continue;
            if (activeGroupId !== 0 && owner !== activeGroupId) continue;
            const dSq = computeMinDistSqToPolyline(x0 + px, ay, pts);
            if (dSq > rSq) continue;

            const t = Math.max(0, Math.min(1, 1 - Math.sqrt(dSq) * invR));
            const w = t * t * (3 - 2 * t);
            const pIdx = (py * bw + px) * 4;
            const cA = crustImg.data[pIdx + 3];
            const mA = medImg.data[pIdx + 3];

            if (heavyMask[ayRow + px] === 1 && cA >= 95) {
              const dc = Math.max(2, Math.round(cA * 0.22 * wearScale * w));
              const nextCA = cA - dc <= 10 ? 0 : cA - dc;
              crustImg.data[pIdx + 3] = nextCA;
              crustRemoved += (cA - nextCA) / 255;
              activityPixels++;
              if (nextCA !== cA) crustChanged = true;
            } else if (heavyMask[ayRow + px] === 1 && mA >= 105) {
              const dm = Math.max(2, Math.round(mA * 0.22 * wearScale * w));
              const nextMA = mA - dm <= 10 ? 0 : mA - dm;
              medImg.data[pIdx + 3] = nextMA;
              rustRemoved += (mA - nextMA) / 255;
              activityPixels++;
              if (nextMA !== mA) medChanged = true;
            } else {
              const dA = dotsImg.data[pIdx + 3];
              if (dA > 0) {
                const dotRate = 0.45 + 0.52 * wearScale;
                const minDotDelta = Math.max(12, Math.round(28 * wearScale));
                const dd = Math.max(minDotDelta, Math.round(dA * dotRate * (0.4 + 0.6 * w)));
                const nextDA = dA - dd <= 10 ? 0 : dA - dd;
                dotsImg.data[pIdx + 3] = nextDA;
                dotsRemoved += (dA - nextDA) / 255;
                activityPixels++;
                if (nextDA !== dA) dotsChanged = true;
              }
            }
          }
        }

        if (crustChanged) crustCtx.putImageData(crustImg, x0, y0);
        if (medChanged) medCtx.putImageData(medImg, x0, y0);
        if (dotsChanged) dotsCtx.putImageData(dotsImg, x0, y0);
        if (crustChanged || medChanged || dotsChanged) anyTextureModified = true;
        if (crustChanged || medChanged) {
          dirtyState.pbr = true;
          dirtyState.bump = true;
        }

        if (dotsRemoved > 0.25 || crustRemoved > 0.8 || rustRemoved > 0.8) {
          const sparkCount = Math.min(5, Math.max(1, Math.ceil(dotsRemoved * 0.45)));
          for (let k = 0; k < sparkCount; k++) {
            simState.particles.spawnLaserSpark(spawnScreenX, spawnScreenY);
          }
          if (Math.random() < 0.78) {
            simState.particles.spawnLaserSmokeWisp(spawnScreenX, spawnScreenY);
          }
          audio.playMicroAccent('zap');
        }
      }

      // Easily cleanable pass for edges, thickness width, and inner portions (never cleaned directly by lemon or laser)
      if (tool !== 'laser' && tool !== 'lemon') {
        let touchesEasy = false;
        for (let py = 0; py < bh && !touchesEasy; py++) {
          const ayRow = (y0 + py) * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            const owner = partOwnerMask[ayRow + px];
            if (
              owner !== 0 &&
              heavyMask[ayRow + px] === 0 &&
              (activeGroupId === 0 || owner === activeGroupId)
            ) {
              touchesEasy = true;
              break;
            }
          }
        }

        if (touchesEasy) {
          const easyMedImg = medCtx.getImageData(x0, y0, bw, bh);
          const easyWetImg = simState.hasWetGlow ? wetCtx.getImageData(x0, y0, bw, bh) : null;
          const easyTarnImg = tool === 'cloth' ? tarnishCtx.getImageData(x0, y0, bw, bh) : null;
          const easyPolImg = tool === 'cloth' ? polishCtx.getImageData(x0, y0, bw, bh) : null;
          const erSq = easyRadiusPx * easyRadiusPx;
          const invER = 1 / Math.max(1, easyRadiusPx);
          let easyWipedRust = 0;
          let easyWasteR = 0;
          let easyWasteG = 0;
          let easyWasteB = 0;
          let easyWasteWeight = 0;
          let easyDirty = false;
          let easyTarnishDirty = false;

          for (let py = 0; py < bh; py++) {
            const ay = y0 + py;
            const ayRow = ay * ATLAS_SIZE + x0;
            for (let px = 0; px < bw; px++) {
              const owner = partOwnerMask[ayRow + px];
              if (owner === 0 || heavyMask[ayRow + px] === 1) continue;
              if (activeGroupId !== 0 && owner !== activeGroupId) continue;
              const dSq = computeMinDistSqToPolyline(x0 + px, ay, pts);
              if (dSq > erSq) continue;

              const t = Math.max(0, Math.min(1, 1 - Math.sqrt(dSq) * invER));
              const w = Math.max(0.3, t * t * (3 - 2 * t));
              const pIdx = (py * bw + px) * 4;

              const mA = easyMedImg.data[pIdx + 3];
              if (mA > 0) {
                const minEasyM = Math.max(8, Math.round(52 * easyScale));
                const dm = Math.max(minEasyM, Math.round(mA * (0.72 + 0.28 * w) * easyScale));
                const nextMA = mA - dm <= 12 ? 0 : mA - dm;
                easyMedImg.data[pIdx + 3] = nextMA;
                const removedR = (mA - nextMA) / 255;
                if (removedR > 0) {
                  let pixR = easyMedImg.data[pIdx];
                  let pixG = easyMedImg.data[pIdx + 1];
                  let pixB = easyMedImg.data[pIdx + 2];
                  if (easyWetImg) {
                    const wetA = easyWetImg.data[pIdx + 3] / 255;
                    if (wetA > 0) {
                      pixR = pixR * (1 - wetA) + easyWetImg.data[pIdx] * wetA;
                      pixG = pixG * (1 - wetA) + easyWetImg.data[pIdx + 1] * wetA;
                      pixB = pixB * (1 - wetA) + easyWetImg.data[pIdx + 2] * wetA;
                    }
                  }
                  easyWasteR += pixR * removedR;
                  easyWasteG += pixG * removedR;
                  easyWasteB += pixB * removedR;
                  easyWasteWeight += removedR;
                }
                rustRemoved += removedR;
                easyWipedRust += removedR;
                activityPixels++;
                easyDirty = true;
              }

              if (tool === 'cloth' && easyTarnImg && easyPolImg) {
                const tA = easyTarnImg.data[pIdx + 3];
                if (tA > 0) {
                  const minEasyT = Math.max(8, Math.round(52 * easyScale));
                  const dt = Math.max(minEasyT, Math.round(tA * (0.72 + 0.28 * w) * easyScale));
                  const nextTA = tA - dt <= 10 ? 0 : tA - dt;
                  easyTarnImg.data[pIdx + 3] = nextTA;
                  tarnishRemoved += (tA - nextTA) / 255;
                  activityPixels++;
                  easyDirty = true;
                  easyTarnishDirty = true;
                }

                if (easyTarnImg.data[pIdx + 3] < 95 && easyPolImg.data[pIdx + 3] < 255) {
                  const prevP = easyPolImg.data[pIdx + 3];
                  const nextP = Math.min(
                    255,
                    prevP + Math.max(8, Math.round(230 * easyScale * w)),
                  );
                  if (nextP > prevP) {
                    easyPolImg.data[pIdx] = 255;
                    easyPolImg.data[pIdx + 1] = 255;
                    easyPolImg.data[pIdx + 2] = 255;
                    easyPolImg.data[pIdx + 3] = nextP;
                    polishAdded += (nextP - prevP) / 255;
                    activityPixels++;
                    easyDirty = true;
                    easyTarnishDirty = true;
                  }
                }
              }
            }
          }

            if (easyDirty) {
            medCtx.putImageData(easyMedImg, x0, y0);
            cachedMedImg = easyMedImg;
            dirtyState.pbr = true;
            dirtyState.bump = true;
            if (easyTarnishDirty && easyTarnImg && easyPolImg) {
              tarnishCtx.putImageData(easyTarnImg, x0, y0);
              polishCtx.putImageData(easyPolImg, x0, y0);
              cachedTarnishImg = easyTarnImg;
              cachedPolishImg = easyPolImg;
            }
            anyTextureModified = true;
            if (easyWipedRust > 2.2 && easyWasteWeight > 0) {
              const easyColors = computeScrapColorFromTotals(
                easyWasteR,
                easyWasteG,
                easyWasteB,
                easyWasteWeight,
              );
              if (tool === 'brush' && Math.random() < 0.72) {
                simState.particles.spawnDustPuff(
                  spawnScreenX,
                  spawnScreenY,
                  easyColors.color,
                  easyColors.midRgba,
                  easyColors.outerRgba,
                );
              }
              simState.brushWasteAccum += easyWipedRust * 0.5;
              const dustBudget = consumeScrapMass(simState.brushWasteAccum, 110, 3);
              simState.brushWasteAccum = dustBudget.remainder;
              const dirX = dragDist > 0.5 ? dx / dragDist : 0;
              for (let k = 0; k < dustBudget.count; k++) {
                simState.waste3d.spawnBrushDust(
                  pointer.hitWorldPos,
                  dirX,
                  easyColors.r,
                  easyColors.g,
                  easyColors.b,
                );
              }
            }
          }
        }
      }

      if (anyTextureModified) {
        mergeAtlasDirtyRects(dirtyState.rects, { x0, y0, x1, y1 });
      }

      // Reuse already-fetched ImageData where available to avoid redundant canvas readbacks
      const syncCrust = (cachedCrustImg ?? crustCtx.getImageData(x0, y0, bw, bh)).data;
      const syncSoft = (cachedSoftenImg ?? softenCtx.getImageData(x0, y0, bw, bh)).data;
      const syncMed = (cachedMedImg ?? medCtx.getImageData(x0, y0, bw, bh)).data;
      const syncTarnish = (cachedTarnishImg ?? tarnishCtx.getImageData(x0, y0, bw, bh)).data;
      const syncPolish =
        tool === 'cloth' || tool === 'brush'
          ? (cachedPolishImg ?? polishCtx.getImageData(x0, y0, bw, bh)).data
          : null;

      const cellW = ATLAS_SIZE / ATLAS_GRID_W;
      const cellH = ATLAS_SIZE / ATLAS_GRID_H;
      const minGx = Math.max(0, Math.floor(x0 / cellW));
      const maxGx = Math.min(ATLAS_GRID_W - 1, Math.ceil(x1 / cellW));
      const minGy = Math.max(0, Math.floor(y0 / cellH));
      const maxGy = Math.min(ATLAS_GRID_H - 1, Math.ceil(y1 / cellH));

      let gridDotsSum = 0;
      let gridDotsCount = 0;

      if (anyTextureModified) {
        const readDots = tool === 'laser';
        let dBoxX0 = 0;
        let dBoxY0 = 0;
        let dBoxX1 = 0;
        let dBoxY1 = 0;
        let dBoxW = 1;
        let syncDots: Uint8ClampedArray | null = null;
        if (readDots) {
          dBoxX0 = Math.max(0, Math.floor(minGx * cellW));
          dBoxY0 = Math.max(0, Math.floor(minGy * cellH));
          dBoxX1 = Math.min(ATLAS_SIZE, Math.ceil((maxGx + 1) * cellW));
          dBoxY1 = Math.min(ATLAS_SIZE, Math.ceil((maxGy + 1) * cellH));
          dBoxW = Math.max(1, dBoxX1 - dBoxX0);
          const dBoxH = Math.max(1, dBoxY1 - dBoxY0);
          syncDots = dotsCtx.getImageData(dBoxX0, dBoxY0, dBoxW, dBoxH).data;
        }

        for (let gy = minGy; gy <= maxGy; gy++) {
          const sy = Math.min(ATLAS_SIZE - 1, Math.floor((gy + 0.5) * cellH));
          if (sy < y0 || sy >= y1) continue;
          const localY = sy - y0;
          const rowOffset = gy * ATLAS_GRID_W;
          const cy0 = readDots ? Math.max(dBoxY0, Math.floor(gy * cellH)) : 0;
          const cy1 = readDots ? Math.min(dBoxY1, Math.ceil((gy + 1) * cellH)) : 0;

          for (let gx = minGx; gx <= maxGx; gx++) {
            const sx = Math.min(ATLAS_SIZE - 1, Math.floor((gx + 0.5) * cellW));
            if (sx < x0 || sx >= x1) continue;
            const idx = rowOffset + gx;
            if (simState.grid.mask[idx] === 0) continue;

            const initDotA = hModel.initialBlackDotsAlpha[idx];
            const prevDot = simState.grid.blackDots[idx];
            let maxDotA = 0;
            if (syncDots && initDotA > 40) {
              const cx0 = Math.max(dBoxX0, Math.floor(gx * cellW));
              const cx1 = Math.min(dBoxX1, Math.ceil((gx + 1) * cellW));
              for (let py = cy0; py < cy1; py++) {
                const lyDot = py - dBoxY0;
                for (let px = cx0; px < cx1; px++) {
                  const a = syncDots[(lyDot * dBoxW + (px - dBoxX0)) * 4 + 3];
                  if (a > maxDotA) maxDotA = a;
                }
              }
            }

            const pIdx = (localY * bw + (sx - x0)) * 4;
            syncGridCellFromAlphas(
              simState.grid,
              idx,
              syncCrust[pIdx + 3],
              hModel.initialCrustAlpha[idx],
              syncSoft[pIdx + 3],
              syncMed[pIdx + 3],
              hModel.initialRustAlpha[idx],
              syncTarnish[pIdx + 3],
              hModel.initialTarnishAlpha[idx],
              syncPolish ? syncPolish[pIdx + 3] : Math.round(simState.grid.polish[idx] * 255),
              maxDotA,
              initDotA,
            );
            if (!syncDots) {
              simState.grid.blackDots[idx] = prevDot;
            }
            gridDotsSum += simState.grid.blackDots[idx];
            gridDotsCount++;
          }
        }
      } else {
        for (let gy = minGy; gy <= maxGy; gy++) {
          const rowOffset = gy * ATLAS_GRID_W;
          for (let gx = minGx; gx <= maxGx; gx++) {
            const idx = rowOffset + gx;
            if (simState.grid.mask[idx] === 0) continue;
            gridDotsSum += simState.grid.blackDots[idx];
            gridDotsCount++;
          }
        }
      }

      // Sample surface condition under current tool tip for ASMR audio modulation & wrong-tool coaching
      let metalSamples = 0;
      let heavySamples = 0;
      let rustSum = 0;
      let shineSum = 0;
      let sampleCrustSum = 0;
      let sampleSoftSum = 0;
      let sampleMedSum = 0;
      let sampleTarnSum = 0;
      let sampleDotsSum = 0;
      const sampleRSq = radiusPx * radiusPx;
      const sPy0 = Math.max(0, Math.floor(endLy - radiusPx));
      const sPy1 = Math.min(bh, Math.ceil(endLy + radiusPx));
      const sPx0 = Math.max(0, Math.floor(endLx - radiusPx));
      const sPx1 = Math.min(bw, Math.ceil(endLx + radiusPx));

      for (let py = sPy0; py < sPy1; py += 2) {
        const dyPx = py - endLy;
        const ayRow = (y0 + py) * ATLAS_SIZE + x0;
        for (let px = sPx0; px < sPx1; px += 2) {
          if (activeGroupId !== 0 && partOwnerMask[ayRow + px] !== activeGroupId) {
            continue;
          }
          const dxPx = px - endLx;
          if (dxPx * dxPx + dyPx * dyPx > sampleRSq) continue;
          if (silAlpha[ayRow + px] < 40) continue;
          const pIdx = (py * bw + px) * 4;
          metalSamples++;
          const cVal = syncCrust[pIdx + 3] / 255;
          const sVal = syncSoft[pIdx + 3] / 255;
          const mVal = syncMed[pIdx + 3] / 255;
          const tVal = syncTarnish[pIdx + 3] / 255;
          if (heavyMask[ayRow + px] === 1) {
            heavySamples++;
            sampleCrustSum += cVal;
            sampleSoftSum += sVal;
            sampleMedSum += mVal;
            sampleTarnSum += tVal;
          }
          const corrosionLevel = Math.min(1, cVal + mVal * 0.85 + tVal * 0.65);
          const cleanliness = Math.max(0, 1 - corrosionLevel);
          const polishBoost = syncPolish ? syncPolish[pIdx + 3] / 255 : 0;
          rustSum += corrosionLevel;
          shineSum += cleanliness * (0.58 + 0.42 * polishBoost);
        }
      }

      let isWrongLayerStrike = false;
      if (heavySamples > 0) {
        sampleDotsSum = Math.max(
          dotsRemoved > 0.05 ? 0.35 : 0,
          gridDotsCount > 0 ? gridDotsSum / gridDotsCount : 0,
        );
        const layerSample: SurfaceLayerSample = {
          crust: sampleCrustSum / heavySamples,
          softened: sampleSoftSum / heavySamples,
          mediumRust: sampleMedSum / heavySamples,
          tarnish: sampleTarnSum / heavySamples,
          blackDots: sampleDotsSum,
        };
        const wrongEval = evaluateWrongToolFeedback(tool, layerSample);
        isWrongLayerStrike = wrongEval.isWrongTool;
        if (
          objectIdRef.current === 'wrench' &&
          wrongEval.isWrongTool &&
          wrongEval.recommendedTool &&
          canTriggerLevel1WrongToolRecommendation(simState.level1Teach)
        ) {
          const nowMs = performance.now();
          if (nowMs - simState.lastWrongToastAt > 400) {
            simState.lastWrongToastAt = nowMs;
            const prevReported = simState.level1Teach.reportedCompleted;
            simState.level1Teach = recordLevel1RecommendedTool(
              simState.level1Teach,
              wrongEval.recommendedTool,
            );
            const completedTool =
              !prevReported && simState.level1Teach.reportedCompleted
                ? simState.level1Teach.activeTool
                : undefined;
            callbacksRef.current.onRecommendedTool?.(
              wrongEval.recommendedTool,
              completedTool,
            );
          }
        }
      }

      const meaningfulWork =
        acidApplied > 0.25 ||
        softenedCrustRemoved > 0.15 ||
        (!isWrongLayerStrike &&
          (crustRemoved > 0.35 ||
            rustRemoved > 0.35 ||
            tarnishRemoved > 0.3 ||
            polishAdded > 0.3 ||
            dotsRemoved > 0.06));
      if (meaningfulWork) {
        callbacksRef.current.onToolSuccess(tool);
      }

      const totalCrustHit = softenedCrustRemoved + hardCrustHit;
      pointer.surfaceContact = Math.min(1, metalSamples / 35);
      pointer.rustRatio = metalSamples > 0 ? rustSum / metalSamples : 0;
      pointer.shineRatio = metalSamples > 0 ? shineSum / metalSamples : 0;
      pointer.activeRemoval = Math.max(
        pointer.activeRemoval,
        Math.min(1, (activityPixels + dotsRemoved * 14) / 130),
      );
      pointer.resistanceRatio =
        totalCrustHit > 0 ? Math.min(1, hardCrustHit / totalCrustHit) : 0;

      if (
        metalSamples > 0 ||
        activityPixels > 0 ||
        acidApplied > 0.05 ||
        crustRemoved > 0.05 ||
        rustRemoved > 0.05 ||
        tarnishRemoved > 0.05 ||
        polishAdded > 0.05 ||
        dotsRemoved > 0.02
      ) {
        simState.lastCleanStrokeAt = performance.now();
      }
      if (
        activityPixels > 0 ||
        acidApplied > 0.05 ||
        crustRemoved > 0.05 ||
        rustRemoved > 0.05 ||
        tarnishRemoved > 0.05 ||
        polishAdded > 0.05 ||
        dotsRemoved > 0.02
      ) {
        pointer.strokeRemovedProgress = true;
      }
      return anyTextureModified;
    };

    const raycastHeroAtScreen = (
      sx: number,
      sy: number,
    ): THREE.Intersection | null => {
      mouseNdc.x = (sx / simState.rectW) * 2 - 1;
      mouseNdc.y = -(sy / simState.rectH) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      const hits = raycaster.intersectObjects(simState.hero.raycastTargets, false);
      return hits.length > 0 ? hits[0] : null;
    };

    const raycastHero = (clientX: number, clientY: number) => {
      const sx = clientX - simState.rectLeft;
      const sy = clientY - simState.rectTop;
      pointer.screenX = sx;
      pointer.screenY = sy;
      return raycastHeroAtScreen(sx, sy);
    };

    const _clampWorldPt = new THREE.Vector3();
    const _clampNdcPt = new THREE.Vector3();
    const _haloCamDir = new THREE.Vector3();
    const _haloPlane = new THREE.Plane();

    // Reuse projected collider screen coordinates once per pose instead of projecting per coalesced sample
    let projectedCacheHero: HeroModelPack | null = null;
    let projectedCacheYaw = NaN;
    let projectedCachePitch = NaN;
    let projectedCacheY = NaN;
    let projectedCacheW = 0;
    let projectedCacheH = 0;
    let projectedCount = 0;
    let projectedScreenX = new Float32Array(0);
    let projectedScreenY = new Float32Array(0);
    let projectedMinX = 0;
    let projectedMaxX = 0;
    let projectedMinY = 0;
    let projectedMaxY = 0;

    const ensureProjectedCollider = () => {
      const heroModel = simState.hero;
      const pts = heroModel.colliderPoints;
      if (
        projectedCacheHero === heroModel &&
        projectedCacheYaw === heroModel.group.rotation.y &&
        projectedCachePitch === heroModel.group.rotation.x &&
        projectedCacheY === heroModel.group.position.y &&
        projectedCacheW === simState.cssW &&
        projectedCacheH === simState.cssH
      ) {
        return;
      }

      projectedCacheHero = heroModel;
      projectedCacheYaw = heroModel.group.rotation.y;
      projectedCachePitch = heroModel.group.rotation.x;
      projectedCacheY = heroModel.group.position.y;
      projectedCacheW = simState.cssW;
      projectedCacheH = simState.cssH;

      heroModel.group.updateMatrixWorld();
      const total = pts.length;
      if (projectedScreenX.length < total) {
        projectedScreenX = new Float32Array(total);
        projectedScreenY = new Float32Array(total);
      }

      projectedCount = 0;
      projectedMinX = Infinity;
      projectedMaxX = -Infinity;
      projectedMinY = Infinity;
      projectedMaxY = -Infinity;

      for (let i = 0; i < total; i++) {
        const p = pts[i];
        _clampWorldPt.set(p.x, p.y, p.z).applyMatrix4(heroModel.group.matrixWorld);
        _clampNdcPt.copy(_clampWorldPt).project(camera);
        if (_clampNdcPt.z < -1 || _clampNdcPt.z > 1) continue;

        const px = ((_clampNdcPt.x + 1) * 0.5) * simState.cssW;
        const py = ((-_clampNdcPt.y + 1) * 0.5) * simState.cssH;
        projectedScreenX[projectedCount] = px;
        projectedScreenY[projectedCount] = py;
        projectedCount++;
        if (px < projectedMinX) projectedMinX = px;
        if (px > projectedMaxX) projectedMaxX = px;
        if (py < projectedMinY) projectedMinY = py;
        if (py > projectedMaxY) projectedMaxY = py;
      }
    };

    const raycastHeroWithHalo = (
      clientX: number,
      clientY: number,
      haloRadiusPx: number,
    ): {
      hit: THREE.Intersection;
      isDirect: boolean;
      sx: number;
      sy: number;
      worldToolPos: THREE.Vector3;
    } | null => {
      const sx = clientX - simState.rectLeft;
      const sy = clientY - simState.rectTop;

      const directHit = raycastHeroAtScreen(sx, sy);
      if (directHit) {
        return {
          hit: directHit,
          isDirect: true,
          sx,
          sy,
          worldToolPos: directHit.point.clone(),
        };
      }

      if (haloRadiusPx <= 0.5 || simState.completed) return null;

      ensureProjectedCollider();
      if (projectedCount === 0) return null;

      const margin = haloRadiusPx + 14;
      if (
        sx < projectedMinX - margin ||
        sx > projectedMaxX + margin ||
        sy < projectedMinY - margin ||
        sy > projectedMaxY + margin
      ) {
        return null;
      }

      let nearestIdx = -1;
      let nearestDistSq = Infinity;
      for (let i = 0; i < projectedCount; i++) {
        const dx = projectedScreenX[i] - sx;
        const dy = projectedScreenY[i] - sy;
        const dSq = dx * dx + dy * dy;
        if (dSq < nearestDistSq) {
          nearestDistSq = dSq;
          nearestIdx = i;
        }
      }

      const nearestScreenPt =
        nearestIdx >= 0
          ? { x: projectedScreenX[nearestIdx], y: projectedScreenY[nearestIdx] }
          : null;

      // Probes are sorted strictly nearest-to-center first -> first intersection is guaranteed closest
      const probes = buildDottedCircleProbePoints(sx, sy, haloRadiusPx, nearestScreenPt);
      let bestHit: THREE.Intersection | null = null;
      for (let i = 0; i < probes.length; i++) {
        const pr = probes[i];
        const probeHit = raycastHeroAtScreen(pr.x, pr.y);
        if (probeHit) {
          bestHit = probeHit;
          break;
        }
      }

      if (!bestHit) return null;

      mouseNdc.x = (sx / simState.rectW) * 2 - 1;
      mouseNdc.y = -(sy / simState.rectH) * 2 + 1;
      raycaster.setFromCamera(mouseNdc, camera);
      camera.getWorldDirection(_haloCamDir);
      _haloPlane.setFromNormalAndCoplanarPoint(_haloCamDir, bestHit.point);
      const worldToolPos = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(_haloPlane, worldToolPos)) {
        worldToolPos.copy(bestHit.point);
      }

      return {
        hit: bestHit,
        isDirect: false,
        sx,
        sy,
        worldToolPos,
      };
    };

    const pendingCleanSamples: { clientX: number; clientY: number }[] = [];

    const flushPendingClean = () => {
      if (pendingCleanSamples.length === 0) return;
      const rawSamples = pendingCleanSamples.splice(0, pendingCleanSamples.length);
      const samples = downsampleStrokeSamples(rawSamples, 4);

      const dirtyState = { rects: [] as AtlasRect[], pbr: false, bump: false };

      let segmentPts: Point2D[] = [];
      let segGroupId = 0;
      let segLastScreenX = pointer.screenX;
      let segLastScreenY = pointer.screenY;
      let lastValidHit = false;
      let anyStamped = false;
      let anyTextureModified = false;

      const flushSegment = () => {
        if (segmentPts.length === 0) return;
        if (!anyStamped) {
          pointer.activeRemoval = 0;
        }
        const first = segmentPts[0];
        const last = segmentPts[segmentPts.length - 1];
        const dx = segmentPts.length > 1 ? last.x - first.x : 1;
        const dy = segmentPts.length > 1 ? last.y - first.y : 0;
        if (
          stampStrokeCapsule(
            segmentPts,
            dx,
            dy,
            segLastScreenX,
            segLastScreenY,
            dirtyState,
          )
        ) {
          anyTextureModified = true;
        }
        anyStamped = true;
        segmentPts = [];
        segGroupId = 0;
      };

      let lastSurfacePoint: THREE.Vector3 | null = null;
      const haloRadiusPx = getToolHaloRadiusPx(toolRef.current);

      for (const sample of samples) {
        const haloRes = raycastHeroWithHalo(sample.clientX, sample.clientY, haloRadiusPx);
        const hitUv = haloRes?.hit.uv;

        if (haloRes && !simState.completed && hitUv) {
          const hit = haloRes.hit;
          pointer.screenX = haloRes.sx;
          pointer.screenY = haloRes.sy;
          pointer.directHoveringHero = true;
          pointer.hoveringHero = true;
          pointer.stuckOnHero = false;
          pointer.hitWorldPos.copy(haloRes.worldToolPos);
          lastSurfacePoint = hit.point;
          if (hit.face) {
            pointer.hitWorldNormal
              .copy(hit.face.normal)
              .transformDirection(hit.object.matrixWorld)
              .normalize();
          }
          lastValidHit = true;
          segLastScreenX = pointer.screenX;
          segLastScreenY = pointer.screenY;

          const pix = uvToCanvasPixel(hitUv.x, hitUv.y, ATLAS_SIZE, ATLAS_SIZE);
          const ownerMask = simState.hero.partOwnerMask;
          const hitGroupId = resolveStrokePartGroupId(ownerMask, ATLAS_SIZE, [pix]);
          if (segmentPts.length > 0) {
            const prev = segmentPts[segmentPts.length - 1];
            const sameSeg = shouldContinueAtlasStrokeSegment(
              prev,
              pix,
              segGroupId,
              hitGroupId,
              ATLAS_SIZE,
              ownerMask,
            );
            if (sameSeg) {
              segmentPts.push(pix);
              if (segGroupId === 0 && hitGroupId !== 0) segGroupId = hitGroupId;
            } else {
              flushSegment();
              segmentPts = [pix];
              segGroupId = hitGroupId;
            }
          } else {
            const canJoinLast =
              pointer.hasLastAtlas &&
              shouldContinueAtlasStrokeSegment(
                { x: pointer.lastAtlasX, y: pointer.lastAtlasY },
                pix,
                pointer.lastAtlasGroupId,
                hitGroupId,
                ATLAS_SIZE,
                ownerMask,
              );
            segmentPts = canJoinLast
              ? [{ x: pointer.lastAtlasX, y: pointer.lastAtlasY }, pix]
              : [pix];
            segGroupId = hitGroupId || (canJoinLast ? pointer.lastAtlasGroupId : 0);
          }

          pointer.hasLastAtlas = true;
          pointer.lastAtlasX = pix.x;
          pointer.lastAtlasY = pix.y;
          pointer.lastAtlasGroupId = hitGroupId;
        } else {
          // Cursor moved off-item or across an open gap: stop stamping immediately so unselected surfaces stay untouched
          flushSegment();
          pointer.screenX = sample.clientX - simState.rectLeft;
          pointer.screenY = sample.clientY - simState.rectTop;
          pointer.directHoveringHero = false;
          pointer.hoveringHero = false;
          pointer.stuckOnHero = pointer.hadCleanContact;
          pointer.hasLastAtlas = false;
          pointer.lastAtlasGroupId = 0;
          pointer.surfaceContact = 0;
          pointer.activeRemoval = 0;
          simState.particles.releaseActivePeel(simState.boardScreenBottomY);
          simState.needsGlRender = true;
        }
      }

      flushSegment();

      if (lastValidHit && lastSurfacePoint) {
        pointer.surfaceClearance = measureFootprintClearance(
          lastSurfacePoint,
          pointer.hitWorldNormal,
        );
      }

      if (dirtyState.rects.length > 0) {
        const uploadOpts = {
          skipPbr: !dirtyState.pbr,
          skipBump: !dirtyState.bump,
          skipPolish: toolRef.current !== 'cloth',
        };
        for (let i = 0; i < dirtyState.rects.length; i++) {
          const r = dirtyState.rects[i];
          simState.hero.updateDirtyRect(
            r.x0,
            r.y0,
            r.x1 - r.x0,
            r.y1 - r.y0,
            uploadOpts,
          );
        }
        simState.needsGlRender = true;
      }

      if (anyStamped && anyTextureModified) {
        const progress = computeRestorationProgress(
          simState.grid,
          getRelicDifficultyConfig(objectIdRef.current),
        );
        simState.latestProgress = progress;
        if (
          progress.percent !== simState.lastReportedPercent ||
          Math.abs(progress.rawPercent - simState.lastReportedRawPercent) >= 0.4 ||
          progress.isComplete
        ) {
          simState.lastReportedPercent = progress.percent;
          simState.lastReportedRawPercent = progress.rawPercent;
          callbacksRef.current.onProgressChange(progress);
        }
        if (progress.isComplete && !simState.completed) {
          triggerObjectCompletion();
        }
      }
    };

    const triggerObjectCompletion = () => {
      if (simState.completed) return;
      simState.completed = true;
      simState.gleamTimer = 0;
      simState.gleamDone = false;
      finalizeGridToComplete(simState.grid);

      const h = simState.hero;
      for (const ctx of [
        h.crustCtx,
        h.medCtx,
        h.tarnishCtx,
        h.dotsCtx,
        h.softenCtx,
        h.wetCtx,
      ]) {
        ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      }
      h.polishCtx.fillStyle = '#FFFFFF';
      h.polishCtx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      h.composeAll();
      simState.hasWetGlow = false;
      simState.wetHoldRemaining = 0;
      simState.wetFadeAccum = 0;
      simState.wetFadeSteps = 0;
      simState.wetBounds.frontRect = null;
      simState.wetBounds.backRect = null;
      simState.dropPhysics = null;
      pointer.stuckOnHero = false;
      pointer.hadCleanContact = false;

      simState.particles.releaseActivePeel(simState.boardScreenBottomY);
      simState.waste3d.triggerCelebration();
      simState.particles.triggerWasteCelebration(
        simState.boardCenterScreenX,
        simState.boardCenterScreenY,
      );
      audio.silenceLoop();
      audio.playCompletionChime();
      callbacksRef.current.onProgressChange(
        computeRestorationProgress(
          simState.grid,
          getRelicDifficultyConfig(objectIdRef.current),
        ),
      );
      simState.needsGlRender = true;
    };

    const handleTestComplete = () => {
      if (phaseRef.current === 'playing' && !simState.completed) {
        triggerObjectCompletion();
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'playing') return;
      audio.ensureInitialized();
      syncCachedRect();

      pendingCleanSamples.length = 0;
      pointer.hoverDirty = false;
      pointer.clientX = e.clientX;
      pointer.clientY = e.clientY;
      pointer.prevClientX = e.clientX;
      pointer.prevClientY = e.clientY;
      pointer.inside = true;
      pointer.hasLastAtlas = false;
      pointer.lastAtlasGroupId = 0;
      pointer.countedStroke = false;

      try {
        overlay.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }

      const haloHit = raycastHeroWithHalo(
        e.clientX,
        e.clientY,
        getToolHaloRadiusPx(toolRef.current),
      );
      if (haloHit && !simState.completed) {
        pointer.mode = 'clean';
        pointer.hoveringHero = true;
        pointer.directHoveringHero = true;
        pointer.hadCleanContact = true;
        pointer.strokeRemovedProgress = false;
        pointer.stuckOnHero = false;
        const downNow = performance.now();
        simState.lastCleanStrokeAt = downNow;
        simState.lastCleanTickAt = downNow;
        simState.dropPhysics = null;
        simState.dropFromRelease = false;
        pendingCleanSamples.push({ clientX: e.clientX, clientY: e.clientY });
        flushPendingClean();
        if (!pointer.countedStroke) {
          pointer.countedStroke = true;
          callbacksRef.current.onStrokeIncrement();
        }
      } else {
        pointer.mode = 'rotate';
        pointer.hoveringHero = false;
        pointer.directHoveringHero = false;
        pointer.hadCleanContact = false;
        pointer.strokeRemovedProgress = false;
        pointer.stuckOnHero = false;
        pointer.surfaceContact = 0;
        pointer.activeRemoval = 0;
      }
      simState.needsGlRender = true;
    };

    const resolveHoverState = (moveDist: number) => {
      pointer.screenX = pointer.clientX - simState.rectLeft;
      pointer.screenY = pointer.clientY - simState.rectTop;

      if (phaseRef.current !== 'playing') {
        const hit = raycastHero(pointer.clientX, pointer.clientY);
        pointer.hoveringHero = Boolean(hit);
        return;
      }

      const wasHovering = pointer.hoveringHero;
      const haloHit = raycastHeroWithHalo(
        pointer.clientX,
        pointer.clientY,
        getToolHaloRadiusPx(toolRef.current),
      );
      pointer.hoveringHero = Boolean(haloHit);
      pointer.directHoveringHero = Boolean(haloHit);

      if (haloHit) {
        if (simState.dropPhysics && simState.dropPhysics.active) {
          if (!simState.dropFromRelease) {
            simState.dropPhysics = null;
          } else {
            simState.dropMoveDist += moveDist;
            if (simState.dropAge > 0.28 && simState.dropMoveDist > 12) {
              simState.dropPhysics = null;
              simState.dropFromRelease = false;
            }
          }
        }
        pointer.hitWorldPos.copy(haloHit.worldToolPos);
        if (haloHit.hit.face) {
          pointer.hitWorldNormal
            .copy(haloHit.hit.face.normal)
            .transformDirection(haloHit.hit.object.matrixWorld)
            .normalize();
        }
        pointer.surfaceClearance = measureFootprintClearance(
          haloHit.hit.point,
          pointer.hitWorldNormal,
        );
        simState.needsGlRender = true;
      } else if (wasHovering && !simState.completed) {
        // Dotted circular halo completely left the item: tool smoothly drops to table below
        simState.dropPhysics = createToolDropPhysics(
          simState.toolRig.root.position,
          simState.toolRig.root.rotation,
          simState.stage.boardTopY,
          getBoardBounds(simState.stage),
          toolRef.current,
          true,
        );
        simState.dropFromRelease = false;
        simState.dropMoveDist = 0;
        simState.dropAge = 0;
        simState.needsGlRender = true;
      }
    };

    let hoverAccumDist = 0;
    const handlePointerMove = (e: PointerEvent) => {
      const moveDx = e.clientX - pointer.clientX;
      const moveDy = e.clientY - pointer.clientY;
      pointer.clientX = e.clientX;
      pointer.clientY = e.clientY;
      pointer.inside = true;

      if (pointer.mode === 'rotate' && phaseRef.current === 'playing') {
        applyOutsideDragDelta(simState.turn, moveDx, moveDy);
        simState.needsGlRender = true;
        return;
      }

      if (pointer.mode === 'clean' && phaseRef.current === 'playing') {
        // Buffer coalesced high-Hz drag points and stamp once per rendered frame as a continuous capsule
        const coalesced =
          typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
        const events = coalesced && coalesced.length > 0 ? coalesced : [e];
        for (let i = 0; i < events.length; i++) {
          const ev = events[i];
          const isLast = i === events.length - 1;
          const prevQueued = pendingCleanSamples[pendingCleanSamples.length - 1];
          if (
            !prevQueued ||
            Math.hypot(ev.clientX - prevQueued.clientX, ev.clientY - prevQueued.clientY) >=
              (isLast ? 0.5 : 3.0)
          ) {
            pendingCleanSamples.push({ clientX: ev.clientX, clientY: ev.clientY });
          }
        }
        return;
      }

      // Defer hover raycasting until animation tick() so high-Hz pointermove never floods raycasts
      pointer.screenX = e.clientX - simState.rectLeft;
      pointer.screenY = e.clientY - simState.rectTop;
      hoverAccumDist += Math.hypot(moveDx, moveDy);
      pointer.hoverDirty = true;
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (pointer.mode !== 'idle') {
        const wasCleaning = pointer.mode === 'clean';
        if (wasCleaning && phaseRef.current === 'playing') {
          const prevQueued = pendingCleanSamples[pendingCleanSamples.length - 1];
          if (
            !prevQueued ||
            Math.hypot(e.clientX - prevQueued.clientX, e.clientY - prevQueued.clientY) >= 1
          ) {
            pendingCleanSamples.push({ clientX: e.clientX, clientY: e.clientY });
          }
          flushPendingClean();
          const upNow = performance.now();
          if (
            !simState.completed &&
            objectIdRef.current === 'wrench' &&
            !pointer.stuckOnHero &&
            simState.lastCleanStrokeAt > 0 &&
            upNow - simState.lastCleanStrokeAt < 1200 &&
            simState.lastCleanTickAt > 0
          ) {
            const tailMs = Math.min(Math.max(0, upNow - simState.lastCleanTickAt), 1500);
            simState.lastCleanTickAt = upNow;
            const liveProgress =
              simState.latestProgress ??
              computeRestorationProgress(
                simState.grid,
                getRelicDifficultyConfig(objectIdRef.current),
              );
            const stepped = stepLevel1ToolCleaning(
              simState.level1Teach,
              tailMs,
              true,
              liveProgress,
            );
            simState.level1Teach = stepped.state;
            if (stepped.triggeredRecommendation || stepped.completedTool) {
              const recTool =
                stepped.triggeredRecommendation ??
                simState.level1Teach.activeRecommendedTool;
              if (recTool) {
                simState.lastWrongToastAt = upNow;
                callbacksRef.current.onRecommendedTool?.(
                  recTool,
                  stepped.completedTool ?? undefined,
                );
              }
            }
          }
        }

        const haloNow = wasCleaning
          ? raycastHeroWithHalo(
              e.clientX,
              e.clientY,
              getToolHaloRadiusPx(toolRef.current),
            )
          : null;
        const touchingNow = Boolean(haloNow);

        if (
          wasCleaning &&
          !simState.completed &&
          shouldDropToolOnRelease(
            touchingNow,
            pointer.strokeRemovedProgress,
            pointer.hadCleanContact,
          )
        ) {
          simState.dropPhysics = createToolDropPhysics(
            simState.toolRig.root.position,
            simState.toolRig.root.rotation,
            simState.stage.boardTopY,
            getBoardBounds(simState.stage),
            toolRef.current,
            false,
          );
          simState.dropFromRelease = true;
          simState.dropMoveDist = 0;
          simState.dropAge = 0;
        }

        pointer.mode = 'idle';
        pointer.hoveringHero = touchingNow;
        pointer.directHoveringHero = touchingNow;
        pointer.stuckOnHero = false;
        pointer.hadCleanContact = false;
        pointer.strokeRemovedProgress = false;
        pointer.hasLastAtlas = false;
        pointer.lastAtlasGroupId = 0;
        pointer.surfaceContact = 0;
        pointer.activeRemoval = 0;
        simState.particles.releaseActivePeel(simState.boardScreenBottomY);
        audio.silenceLoop();
        simState.needsGlRender = true;
      }
      try {
        if (overlay.hasPointerCapture(e.pointerId)) {
          overlay.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    };

    const handlePointerLeave = () => {
      pointer.hoverDirty = false;
      if (pointer.mode === 'clean') {
        // Pointer capture keeps pointermove streaming while mouse button stays pressed off-item
        return;
      }
      const wasHovering = pointer.hoveringHero;
      pointer.inside = false;
      pointer.hoveringHero = false;
      pointer.directHoveringHero = false;
      if (pointer.mode === 'idle') {
        pointer.surfaceContact = 0;
        pointer.activeRemoval = 0;
        if (wasHovering && !simState.completed) {
          simState.dropPhysics = createToolDropPhysics(
            simState.toolRig.root.position,
            simState.toolRig.root.rotation,
            simState.stage.boardTopY,
            getBoardBounds(simState.stage),
            toolRef.current,
            true,
          );
          simState.dropFromRelease = false;
          simState.dropMoveDist = 0;
          simState.dropAge = 0;
        }
      }
      simState.needsGlRender = true;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        keys.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        keys.right = true;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keys.left = false;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keys.right = false;
      }
    };

    const clearInputs = () => {
      pendingCleanSamples.length = 0;
      pointer.hoverDirty = false;
      keys.left = false;
      keys.right = false;
      pointer.mode = 'idle';
      pointer.stuckOnHero = false;
      pointer.hadCleanContact = false;
      pointer.strokeRemovedProgress = false;
      pointer.hasLastAtlas = false;
      pointer.lastAtlasGroupId = 0;
      pointer.surfaceContact = 0;
      pointer.activeRemoval = 0;
      simState.particles.releaseActivePeel(simState.boardScreenBottomY);
      audio.silenceLoop();
    };

    overlay.addEventListener('pointerdown', handlePointerDown);
    overlay.addEventListener('pointermove', handlePointerMove);
    overlay.addEventListener('pointerup', handlePointerUp);
    overlay.addEventListener('pointercancel', handlePointerUp);
    overlay.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearInputs);
    window.addEventListener('ferrous:complete-object', handleTestComplete);

    // Dual-mode render pacing: GPU fast rAF OR SwiftShader WebGL fenceSync + 80ms rest
    const gl2 =
      typeof WebGL2RenderingContext !== 'undefined' &&
      gl instanceof WebGL2RenderingContext
        ? gl
        : null;

    let rafId = 0;
    let pollTimer = 0;
    let disposed = false;
    let lastTs = performance.now();

    const afterDraw = (onReady: () => void) => {
      if (disposed) return;
      if (!isSoftwareGl) {
        rafId = requestAnimationFrame(onReady);
        return;
      }
      if (gl2) {
        const fence = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl2.flush();
        const poll = () => {
          if (disposed) {
            if (fence) gl2.deleteSync(fence);
            return;
          }
          const status = fence
            ? gl2.clientWaitSync(fence, 0, 0)
            : gl2.ALREADY_SIGNALED;
          if (status === gl2.TIMEOUT_EXPIRED) {
            pollTimer = window.setTimeout(poll, 16);
          } else {
            if (fence) gl2.deleteSync(fence);
            pollTimer = window.setTimeout(onReady, 80);
          }
        };
        poll();
      } else {
        pollTimer = window.setTimeout(onReady, 80);
      }
    };

    // Scratch vectors & collision memoization cache for tick()
    const _liftPos = new THREE.Vector3();
    const _curPos = new THREE.Vector3();
    let lastColHero: HeroModelPack | null = null;
    let lastColCenterY = NaN;
    let lastColTiltX = NaN;
    let lastColYaw = NaN;
    let lastColPitch = NaN;
    let lastColScale = NaN;
    let lastColRollZ = NaN;
    let lastColBoardMinX = NaN;
    let lastColPlatterR: number | undefined = NaN;
    let lastColPlatterY: number | undefined = NaN;

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - lastTs) / 1000;
      lastTs = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.20);

      const curPhase = phaseRef.current;

      // 0. Flush buffered high-Hz cleaning samples OR deferred hover raycast once per frame
      if (curPhase === 'playing' && pointer.mode === 'clean' && pendingCleanSamples.length > 0) {
        flushPendingClean();
      } else if (pointer.mode === 'idle' && pointer.inside && pointer.hoverDirty) {
        pointer.hoverDirty = false;
        resolveHoverState(hoverAccumDist);
        hoverAccumDist = 0;
      }

      // 0b. Level 1 active cleaning timer: unlock next tool fade only after 3s of cleaning with the tool
      const isActivelyCleaning =
        curPhase === 'playing' &&
        !simState.completed &&
        objectIdRef.current === 'wrench' &&
        pointer.mode === 'clean' &&
        !pointer.stuckOnHero &&
        simState.lastCleanStrokeAt > 0 &&
        now - simState.lastCleanStrokeAt < 1200;

      if (isActivelyCleaning) {
        const cleanDeltaMs =
          simState.lastCleanTickAt > 0
            ? Math.min(Math.max(1, now - simState.lastCleanTickAt), 1500)
            : Math.min(Math.max(rawDt, 0.001), 1.5) * 1000;
        simState.lastCleanTickAt = now;
        const liveProgress =
          simState.latestProgress ??
          computeRestorationProgress(
            simState.grid,
            getRelicDifficultyConfig(objectIdRef.current),
          );
        const stepped = stepLevel1ToolCleaning(
          simState.level1Teach,
          cleanDeltaMs,
          true,
          liveProgress,
        );
        simState.level1Teach = stepped.state;
        if (stepped.triggeredRecommendation || stepped.completedTool) {
          const recTool =
            stepped.triggeredRecommendation ??
            simState.level1Teach.activeRecommendedTool;
          if (recTool) {
            simState.lastWrongToastAt = now;
            callbacksRef.current.onRecommendedTool?.(
              recTool,
              stepped.completedTool ?? undefined,
            );
          }
        }
      } else {
        simState.lastCleanTickAt = now;
      }

      // 1. Update 3D Arrow & outside-drag turning physics
      const turnDir: -1 | 0 | 1 =
        keys.left && !keys.right ? -1 : keys.right && !keys.left ? 1 : 0;
      const turnMoved =
        curPhase === 'playing' && !simState.completed
          ? stepTurnControl(simState.turn, turnDir, dt)
          : false;

      const tableCollider = getTableColliderBounds(simState.stage);
      const pitchLiftY =
        curPhase === 'playing' && !simState.completed
          ? computeTurnPitchLift(objectIdRef.current, simState.turn.pitch)
          : 0;
      const effectiveCenterY =
        simState.hero.baseCenterY + simState.heroCenterYOffset + pitchLiftY;
      if (curPhase === 'title') {
        lastColHero = null;
        // Gentle idle showcase sway around angled 3D view on title screen
        const titleYaw = 0.18 + Math.sin(now * 0.0007) * 0.22;
        const col = resolveHeroTableCollision(
          simState.hero.colliderPoints,
          0,
          effectiveCenterY,
          0.16,
          simState.heroBaseTiltX,
          titleYaw,
          0,
          tableCollider,
          simState.heroScale,
          simState.heroRollZ,
        );
        simState.hero.group.position.set(0, effectiveCenterY + col.liftY, 0.16);
        simState.hero.group.rotation.y = titleYaw;
        simState.hero.group.rotation.x = simState.heroBaseTiltX + col.safePitch;
        simState.hero.group.rotation.z = simState.heroRollZ;
        simState.stage.setStandYaw(titleYaw);
        simState.stage.setFulcrumPose(
          objectIdRef.current,
          simState.hero.group.position,
          simState.heroScale,
          simState.hero.group.rotation.x,
          titleYaw,
          simState.heroRollZ,
        );
        simState.needsGlRender = true;
      } else if (!simState.completed) {
        const poseChanged =
          lastColHero !== simState.hero ||
          lastColCenterY !== effectiveCenterY ||
          lastColTiltX !== simState.heroBaseTiltX ||
          lastColYaw !== simState.turn.yaw ||
          lastColPitch !== simState.turn.pitch ||
          lastColScale !== simState.heroScale ||
          lastColRollZ !== simState.heroRollZ ||
          lastColBoardMinX !== tableCollider.boardMinX ||
          lastColPlatterR !== tableCollider.platterRadius ||
          lastColPlatterY !== tableCollider.platterTopY;

        if (poseChanged || turnMoved) {
          const col = resolveHeroTableCollision(
            simState.hero.colliderPoints,
            0,
            effectiveCenterY,
            0.16,
            simState.heroBaseTiltX,
            simState.turn.yaw,
            simState.turn.pitch,
            tableCollider,
            simState.heroScale,
            simState.heroRollZ,
          );
          if (col.colliding) {
            simState.turn.pitch = col.safePitch;
            if (
              (simState.turn.targetPitch > 0 && col.safePitch < simState.turn.targetPitch) ||
              (simState.turn.targetPitch < 0 && col.safePitch > simState.turn.targetPitch) ||
              col.safePitch === 0
            ) {
              simState.turn.targetPitch = col.safePitch;
            }
          }
          simState.hero.group.position.set(0, effectiveCenterY + col.liftY, 0.16);
          simState.hero.group.rotation.y = simState.turn.yaw;
          simState.hero.group.rotation.x =
            simState.heroBaseTiltX + simState.turn.pitch;
          simState.hero.group.rotation.z = simState.heroRollZ;
          simState.stage.setStandYaw(simState.turn.yaw);
          simState.stage.setFulcrumPose(
            objectIdRef.current,
            simState.hero.group.position,
            simState.heroScale,
            simState.hero.group.rotation.x,
            simState.turn.yaw,
            simState.heroRollZ,
          );

          lastColHero = simState.hero;
          lastColCenterY = effectiveCenterY;
          lastColTiltX = simState.heroBaseTiltX;
          lastColYaw = simState.turn.yaw;
          lastColPitch = simState.turn.pitch;
          lastColScale = simState.heroScale;
          lastColRollZ = simState.heroRollZ;
          lastColBoardMinX = tableCollider.boardMinX;
          lastColPlatterR = tableCollider.platterRadius;
          lastColPlatterY = tableCollider.platterTopY;

          const sideNow: 1 | 2 = Math.cos(simState.turn.yaw) >= 0 ? 1 : 2;
          if (sideNow !== simState.lastReportedSide) {
            simState.lastReportedSide = sideNow;
            callbacksRef.current.onActiveSideChange(sideNow);
          }
          simState.needsGlRender = true;
        }
      }

      // Update cursor affordance cleanly on DOM without touching React state
      if (curPhase === 'playing' && !simState.completed) {
        if (pointer.mode === 'rotate') {
          overlay.style.cursor = 'grabbing';
        } else if (pointer.mode === 'clean') {
          overlay.style.cursor = pointer.directHoveringHero ? 'none' : 'crosshair';
        } else if (pointer.hoveringHero) {
          overlay.style.cursor = 'none';
        } else {
          overlay.style.cursor = 'grab';
        }
      } else {
        overlay.style.cursor = 'default';
      }

      // 2. Update 3D wastages, luminous overlay particles & targeted lemon wetness fade
      if (curPhase !== 'paused') {
        const wasteMoved = simState.waste3d.update(dt, (wx, wy, wz) => {
          boardFloorRef.set(wx, wy, wz);
          projectWorldToScreen(boardFloorRef, tmpScreen);
          simState.particles.spawnPolishSparkle(tmpScreen.x, tmpScreen.y);
        });
        if (wasteMoved) {
          simState.needsGlRender = true;
        }
        simState.particles.update(dt, simState.cssW, simState.cssH);

        if (simState.hasWetGlow) {
          if (simState.wetHoldRemaining > 0) {
            simState.wetHoldRemaining = Math.max(0, simState.wetHoldRemaining - dt);
          } else {
            simState.wetFadeAccum += dt;
            if (simState.wetFadeAccum >= WET_FADE_INTERVAL_SEC) {
              simState.wetFadeAccum = 0;
              simState.wetFadeSteps += 1;
              const wCtx = simState.hero.wetCtx;
              const fRect = simState.wetBounds.frontRect;
              const bRect = simState.wetBounds.backRect;
              if (simState.wetFadeSteps >= WET_FADE_MAX_STEPS) {
                if (fRect) {
                  wCtx.clearRect(fRect.x0, fRect.y0, fRect.x1 - fRect.x0, fRect.y1 - fRect.y0);
                  simState.hero.updateWetGlowRect(fRect.x0, fRect.y0, fRect.x1 - fRect.x0, fRect.y1 - fRect.y0);
                }
                if (bRect) {
                  wCtx.clearRect(bRect.x0, bRect.y0, bRect.x1 - bRect.x0, bRect.y1 - bRect.y0);
                  simState.hero.updateWetGlowRect(bRect.x0, bRect.y0, bRect.x1 - bRect.x0, bRect.y1 - bRect.y0);
                }
                simState.wetBounds.frontRect = null;
                simState.wetBounds.backRect = null;
                simState.hasWetGlow = false;
                simState.wetFadeSteps = 0;
              } else if (fRect || bRect) {
                wCtx.save();
                wCtx.globalCompositeOperation = 'destination-out';
                wCtx.fillStyle = 'rgba(0,0,0,0.042)';
                if (fRect) {
                  wCtx.fillRect(fRect.x0, fRect.y0, fRect.x1 - fRect.x0, fRect.y1 - fRect.y0);
                }
                if (bRect) {
                  wCtx.fillRect(bRect.x0, bRect.y0, bRect.x1 - bRect.x0, bRect.y1 - bRect.y0);
                }
                wCtx.restore();
                if (fRect) {
                  simState.hero.updateWetGlowRect(fRect.x0, fRect.y0, fRect.x1 - fRect.x0, fRect.y1 - fRect.y0);
                }
                if (bRect) {
                  simState.hero.updateWetGlowRect(bRect.x0, bRect.y0, bRect.x1 - bRect.x0, bRect.y1 - bRect.y0);
                }
              }
              simState.needsGlRender = true;
            }
          }
        }
      }

      if (curPhase !== 'paused' && simState.dropPhysics && simState.dropPhysics.active) {
        const dp = simState.dropPhysics;
        const prevX = dp.x;
        const prevY = dp.y;
        const prevZ = dp.z;
        const prevRx = dp.rx;
        const prevRy = dp.ry;
        const prevRz = dp.rz;
        const prevOp = dp.opacity;
        simState.dropAge += dt;
        const dropRes = stepToolDropPhysics(dp, dt);
        if (dropRes.justBounced) {
          audio.playMicroAccent('tableTap');
        }
        if (
          !dropRes.stillVisible ||
          dp.x !== prevX ||
          dp.y !== prevY ||
          dp.z !== prevZ ||
          dp.rx !== prevRx ||
          dp.ry !== prevRy ||
          dp.rz !== prevRz ||
          dp.opacity !== prevOp
        ) {
          simState.needsGlRender = true;
        }
        if (!dropRes.stillVisible) {
          simState.dropPhysics = null;
        }
      }

      // 3. Tool kinematics & ASMR audio texture update
      const frameDx = pointer.clientX - pointer.prevClientX;
      const frameDy = pointer.clientY - pointer.prevClientY;
      pointer.prevClientX = pointer.clientX;
      pointer.prevClientY = pointer.clientY;
      const speedPx = Math.hypot(frameDx, frameDy) / dt;
      pointer.speed = pointer.speed * 0.72 + speedPx * 0.28;

      const isPressingClean = curPhase === 'playing' && pointer.mode === 'clean';
      const targetPress = isPressingClean ? 1 : 0;
      if (pointer.stuckOnHero) {
        // Freeze press & tilt statically when tool is stuck at last touched item spot
        pointer.pressAmount = 1;
        pointer.tiltAngle = 0;
      } else {
        pointer.pressAmount += (targetPress - pointer.pressAmount) * Math.min(1, dt * 18);
        const targetTilt = isPressingClean
          ? Math.max(-0.32, Math.min(0.32, frameDx * 0.024))
          : 0;
        pointer.tiltAngle += (targetTilt - pointer.tiltAngle) * Math.min(1, dt * 14);
      }

      if (
        isPressingClean &&
        !pointer.stuckOnHero &&
        toolRef.current === 'razor' &&
        pointer.resistanceRatio > 0.35 &&
        pointer.speed > 20
      ) {
        const amp = pointer.resistanceRatio * 2.4;
        pointer.shakeX = (Math.random() - 0.5) * amp * 2;
        pointer.shakeY = (Math.random() - 0.5) * amp * 2;
      } else {
        pointer.shakeX *= 0.6;
        pointer.shakeY *= 0.6;
      }

      if (curPhase === 'playing' && !simState.completed) {
        if (pointer.stuckOnHero) {
          audio.silenceLoop();
        } else {
          audio.updateToolTexture({
            tool: toolRef.current,
            isDown: pointer.mode === 'clean' && pointer.hoveringHero,
            speedPxPerSec: pointer.speed,
            surfaceContact: pointer.surfaceContact,
            rustRatio: pointer.rustRatio,
            shineRatio: pointer.shineRatio,
            resistanceRatio: pointer.resistanceRatio,
            activeRemoval: pointer.activeRemoval,
          });
        }
        pointer.activeRemoval *= 0.78;
        if (pointer.mode !== 'clean' || pointer.stuckOnHero) {
          pointer.surfaceContact *= 0.85;
        }
      }

      const dropActive = Boolean(
        simState.dropPhysics && simState.dropPhysics.active,
      );
      const showSurfaceTool3D =
        curPhase === 'playing' &&
        !simState.completed &&
        !dropActive &&
        pointer.mode !== 'rotate' &&
        (pointer.mode === 'clean' || (pointer.inside && pointer.hoveringHero));

      // Invariant: whenever playing and tool is NOT touching/stuck on item, rest it on the wooden board below
      if (
        curPhase === 'playing' &&
        !simState.completed &&
        !showSurfaceTool3D &&
        (!simState.dropPhysics || !simState.dropPhysics.active)
      ) {
        simState.dropPhysics = createTableRestingToolState(
          simState.stage.boardTopY,
          getBoardBounds(simState.stage),
          toolRef.current,
        );
        simState.dropFromRelease = false;
        simState.dropAge = 0;
        simState.dropMoveDist = 0;
        simState.needsGlRender = true;
      }

      const toolMoved = simState.toolRig.updateVisual({
        tool: toolRef.current,
        visible: showSurfaceTool3D,
        stuck: pointer.stuckOnHero,
        dropState:
          curPhase === 'playing' && !simState.completed && !showSurfaceTool3D
            ? simState.dropPhysics
            : null,
        worldHitPos: pointer.hitWorldPos,
        worldNormal: pointer.hitWorldNormal,
        cameraPos: camera.position,
        surfaceClearance: pointer.surfaceClearance,
        pressAmount: pointer.pressAmount,
        tiltAngle: pointer.tiltAngle,
        shakeX: pointer.shakeX,
        shakeY: pointer.shakeY,
        dtSec: dt,
      });
      if (toolMoved) {
        simState.needsGlRender = true;
      }

      // 4. 100%-complete 3D celebratory gleam -> lift -> rotate -> shrink -> fly into top pile!
      if (simState.completed && !simState.gleamDone && curPhase === 'playing') {
        simState.gleamTimer += Math.min(Math.max(rawDt, 0.001), 0.45);
        const t = simState.gleamTimer;

        const uLift = Math.max(0, Math.min(1, (t - 0.25) / 0.75));
        const sLift = 1 - Math.pow(1 - uLift, 3);

        const uFly = Math.max(0, Math.min(1, (t - 1.0) / 1.3));
        const sFly =
          uFly < 0.5
            ? 4 * uFly * uFly * uFly
            : 1 - Math.pow(-2 * uFly + 2, 3) / 2;

        // Subtle studio gleam emissive flash at start
        const gleamPulse = Math.max(0, Math.sin(Math.min(1, t / 0.7) * Math.PI));
        simState.hero.material.emissive.setRGB(
          gleamPulse * 0.28,
          gleamPulse * 0.24,
          gleamPulse * 0.16,
        );

        const heroBaseY =
          simState.hero.baseCenterY +
          simState.heroCenterYOffset +
          computeTurnPitchLift(objectIdRef.current, simState.turn.pitch) * (1 - sFly);
        _liftPos.set(0, heroBaseY + 0.68 * sLift, 0.16 + 0.34 * sLift);
        const targetPos = simState.stage.trayTargetWorldPos;
        const arcLift = Math.sin(sFly * Math.PI) * 0.72;

        _curPos.copy(_liftPos).lerp(targetPos, sFly);
        _curPos.y += arcLift;
        simState.hero.group.position.copy(_curPos);

        const liftScale = simState.heroScale * (1 + 0.06 * sLift);
        const targetScale = 0.19;
        const sc = liftScale + (targetScale - liftScale) * sFly;
        simState.hero.group.scale.setScalar(sc);

        simState.hero.group.rotation.y =
          simState.turn.yaw + sLift * 0.85 + sFly * Math.PI * 2.2;
        simState.hero.group.rotation.x =
          simState.heroBaseTiltX + simState.turn.pitch * (1 - sFly) - 0.4 * sFly;
        simState.hero.group.rotation.z =
          simState.heroRollZ * (1 - sFly) + sFly * 0.42;

        const shT = Math.max(0, Math.min(1, (t - 0.25) / 0.45));
        simState.stage.contactShadowMat.opacity = 0.78 * Math.pow(1 - shT, 2);

        if (t > 0.22 && t < 2.35 && Math.random() < 0.36) {
          projectWorldToScreen(_curPos, tmpScreen);
          const spread = 130 * Math.max(0.28, sc);
          simState.particles.spawnPolishSparkle(
            tmpScreen.x + (Math.random() - 0.5) * 2 * spread,
            tmpScreen.y + (Math.random() - 0.5) * spread,
          );
        }

        simState.needsGlRender = true;
        if (t >= COMPLETION_ANIM_DURATION_SEC) {
          simState.gleamDone = true;
          simState.hero.material.emissive.setRGB(0, 0, 0);
          callbacksRef.current.onCelebrationComplete();
        }
      }

      // 5. Render Three.js WebGL scene conditionally when dirty or animating
      if (simState.needsGlRender) {
        renderer.render(scene, camera);
        simState.needsGlRender = false;
      }

      // 6. Render transparent 2D particle, peel-ribbon & party-evaporation overlay
      if (curPhase !== 'paused' || !simState.overlayPausedDrawn) {
        simState.overlayPausedDrawn = curPhase === 'paused';
        const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
        overlayCtx.save();
        overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        overlayCtx.clearRect(0, 0, simState.cssW, simState.cssH);

        simState.particles.renderSettledAndFalling(overlayCtx);
        simState.particles.renderActiveEffects(overlayCtx);
        simState.particles.renderAmbientDust(overlayCtx);

        // Subtle tool contact halo on the 3D surface hit spot (only when actively touching/hovering hero)
        if (showSurfaceTool3D && !pointer.stuckOnHero && pointer.hoveringHero) {
          const haloR = getToolHaloRadiusPx(toolRef.current);
          overlayCtx.save();
          overlayCtx.strokeStyle =
            toolRef.current === 'laser'
              ? 'rgba(255, 130, 82, 0.58)'
              : 'rgba(255, 248, 232, 0.32)';
          overlayCtx.lineWidth = 1.3;
          overlayCtx.setLineDash([4, 4]);
          overlayCtx.beginPath();
          overlayCtx.arc(pointer.screenX, pointer.screenY, haloR, 0, Math.PI * 2);
          overlayCtx.stroke();
          overlayCtx.restore();
        }

        overlayCtx.restore();
      }

      afterDraw(tick);
    };

    afterDraw(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(pollTimer);
      resizeObserver.disconnect();
      overlay.removeEventListener('pointerdown', handlePointerDown);
      overlay.removeEventListener('pointermove', handlePointerMove);
      overlay.removeEventListener('pointerup', handlePointerUp);
      overlay.removeEventListener('pointercancel', handlePointerUp);
      overlay.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearInputs);
      window.removeEventListener('ferrous:complete-object', handleTestComplete);

      toolRig.dispose();
      waste3d.dispose();
      hero.dispose();
      stage.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, []);

  // Cleanup audio engine on unmount
  useEffect(() => {
    return () => {
      audioRef.current?.dispose();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden select-none"
      data-testid="restoration-stage"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <div
        ref={glMountRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
        data-testid="restoration-webgl-mount"
      />
      <canvas
        ref={overlayCanvasRef}
        data-testid="restoration-canvas"
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        className="absolute inset-0 block w-full h-full touch-none select-none"
      />
    </div>
  );
}
