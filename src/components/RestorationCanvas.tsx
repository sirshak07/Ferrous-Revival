import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AsmrAudioEngine } from '../game/audioEngine';
import { ParticleSystem } from '../game/particles';
import {
  applyOutsideDragDelta,
  COMPLETION_ANIM_DURATION_SEC,
  computeOutwardSafeAxis,
  computeRestorationProgress,
  computeScrapColorFromTotals,
  consumeScrapMass,
  createRestorationGrid,
  createTableRestingToolState,
  createToolDropPhysics,
  createTurnControlState,
  evaluateWrongToolFeedback,
  finalizeGridToComplete,
  interpolateStrokePoints,
  shouldDropToolOnRelease,
  stepToolDropPhysics,
  stepTurnControl,
  syncGridCellFromAlphas,
  uvToCanvasPixel,
  type RestorationGrid,
  type SurfaceLayerSample,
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

interface WrongToolEvent {
  message: string;
  recommendedTool: ToolId;
  x: number;
  y: number;
}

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
  onWrongToolFeedback: (event: WrongToolEvent) => void;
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
  onWrongToolFeedback,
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
    onWrongToolFeedback,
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
    onWrongToolFeedback,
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
    completed: boolean;
    gleamTimer: number;
    gleamDone: boolean;
    hasWetGlow: boolean;
    wetFadeAccum: number;
    wetFadeSteps: number;
    curlWasteAccum: number;
    flakeWasteAccum: number;
    brushWasteAccum: number;
    dropPhysics: ToolDropPhysicsState | null;
    dropFromRelease: boolean;
    dropMoveDist: number;
    dropAge: number;
    needsGlRender: boolean;
  } | null>(null);

  const getBoardBounds = (stage: WorkbenchStage) => ({
    minX: stage.boardMinX,
    maxX: stage.boardMaxX,
    minZ: stage.boardMinZ,
    maxZ: stage.boardMaxZ,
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

    nextHero.group.position.set(0, nextHero.baseCenterY, 0.16);
    nextHero.group.rotation.set(nextHero.baseTiltX, 0.18, 0);
    sim.scene.add(nextHero.group);
    sim.stage.setStandForObject(objectId);
    sim.stage.setStandYaw(0.18);

    sim.hero = nextHero;
    sim.grid = nextGrid;
    sim.turn = createTurnControlState(0.18, 0);
    sim.particles.clearWorkbench();
    sim.waste3d.clear();
    sim.stage.contactShadowMat.opacity = 0.86;
    sim.lastReportedPercent = 0;
    sim.lastReportedRawPercent = 0;
    sim.lastReportedSide = 1;
    sim.lastWrongToastAt = 0;
    sim.completed = false;
    sim.gleamTimer = 0;
    sim.gleamDone = false;
    sim.hasWetGlow = false;
    sim.wetFadeAccum = 0;
    sim.wetFadeSteps = 0;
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

    callbacksRef.current.onActiveSideChange(1);
    callbacksRef.current.onProgressChange(computeRestorationProgress(nextGrid));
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
    renderer.toneMappingExposure = 0.98;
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

    // Studio IBL environment so polished steel/brass gleams realistically
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Warm overhead workshop key + cool studio fill lighting calibrated for rich 3D rust contrast
    const hemiLight = new THREE.HemisphereLight(0xfff4e2, 0x3b2a1c, 0.68);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff0da, 1.75);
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

    const rimLight = new THREE.DirectionalLight(0xcbe2ff, 0.88);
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
      boardScreenBottomY: 620,
      boardCenterScreenX: 640,
      boardCenterScreenY: 420,
      lastReportedPercent: 0,
      lastReportedRawPercent: 0,
      lastReportedSide: 1 as 1 | 2,
      lastWrongToastAt: 0,
      completed: false,
      gleamTimer: 0,
      gleamDone: false,
      hasWetGlow: false,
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
      needsGlRender: true,
    };
    simRef.current = simState;
    callbacksRef.current.onActiveSideChange(1);
    callbacksRef.current.onProgressChange(computeRestorationProgress(grid));

    const projectWorldToScreen = (
      worldPos: THREE.Vector3,
      out: { x: number; y: number },
    ) => {
      const p = worldPos.clone().project(camera);
      out.x = ((p.x + 1) * 0.5) * simState.cssW;
      out.y = ((-p.y + 1) * 0.5) * simState.cssH;
    };

    const syncBoardScreenMetrics = () => {
      const tmp = { x: 0, y: 0 };
      const pMinX = new THREE.Vector3(-2.55, stage.boardTopY, 0.25);
      const pMaxX = new THREE.Vector3(2.55, stage.boardTopY, 0.25);
      const pMinZ = new THREE.Vector3(0, stage.boardTopY, -1.15);
      const pMaxZ = new THREE.Vector3(0, stage.boardTopY, 1.65);
      const pCenter = new THREE.Vector3(0, stage.boardTopY, 0.25);

      projectWorldToScreen(pMinX, tmp);
      const leftX = tmp.x;
      projectWorldToScreen(pMaxX, tmp);
      const rightX = tmp.x;
      projectWorldToScreen(pMinZ, tmp);
      const topY = tmp.y;
      projectWorldToScreen(pMaxZ, tmp);
      const bottomY = tmp.y;
      projectWorldToScreen(pCenter, tmp);

      simState.boardScreenBottomY = bottomY;
      simState.boardCenterScreenX = tmp.x;
      simState.boardCenterScreenY = tmp.y;
      simState.particles.setBoardBounds(
        Math.min(leftX, rightX),
        Math.max(leftX, rightX),
        Math.min(topY, bottomY),
        Math.max(topY, bottomY),
      );
    };

    const handleResize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(320, Math.floor(rect.height));
      simState.cssW = w;
      simState.cssH = h;

      const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      overlay.width = Math.floor(w * dpr);
      overlay.height = Math.floor(h * dpr);

      renderer.setSize(w, h, false);
      camera.aspect = w / h;

      // Adapt camera slightly back on narrow mobile portrait viewports so full relic + board + top bin frame cleanly
      if (w < 720) {
        camera.fov = 46;
        camera.position.set(0, 4.95, 7.25);
        camera.lookAt(0, 0.14, -0.45);
      } else {
        camera.fov = 38;
        camera.position.set(0, 4.15, 5.75);
        camera.lookAt(0, 0.20, -0.45);
      }
      camera.updateProjectionMatrix();
      syncBoardScreenMetrics();
      renderer.render(scene, camera);
      simState.needsGlRender = false;
    };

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
      hadCleanContact: false,
      strokeRemovedProgress: false,
      stuckOnHero: false,
      hasLastAtlas: false,
      lastAtlasX: 0,
      lastAtlasY: 0,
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

      const offsets: [number, number][] = [
        [0.18, 0.0],
        [0.36, 0.06],
        [-0.14, 0.0],
        [0.0, 0.14],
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

    const stampScratch = document.createElement('canvas');
    stampScratch.width = 140;
    stampScratch.height = 140;
    const stampScratchCtx = stampScratch.getContext('2d', {
      willReadFrequently: true,
    })!;

    const tmpScreen = { x: 0, y: 0 };
    const boardFloorRef = new THREE.Vector3();

    const stampToolAtAtlas = (
      ax: number,
      ay: number,
      dx: number,
      dy: number,
      spawnScreenX: number,
      spawnScreenY: number,
      boardDropY: number,
      dirty: { x0: number; y0: number; x1: number; y1: number },
    ) => {
      const hModel = simState.hero;
      const tool = toolRef.current;
      const toolSpec = TOOLS.find((t) => t.id === tool) ?? TOOLS[0];
      // Scale stroke radius onto 1024x1024 dual-sided atlas
      const radiusPx = toolSpec.radiusPx * 1.15;
      const easyRadiusPx = tool === 'laser' ? radiusPx : radiusPx * 1.32;

      const pad = Math.ceil(easyRadiusPx + 2);
      const x0 = Math.max(0, Math.floor(ax - pad));
      const y0 = Math.max(0, Math.floor(ay - pad));
      const x1 = Math.min(ATLAS_SIZE, Math.ceil(ax + pad));
      const y1 = Math.min(ATLAS_SIZE, Math.ceil(ay + pad));
      const bw = x1 - x0;
      const bh = y1 - y0;
      if (bw <= 0 || bh <= 0) return;

      dirty.x0 = Math.min(dirty.x0, x0);
      dirty.y0 = Math.min(dirty.y0, y0);
      dirty.x1 = Math.max(dirty.x1, x1);
      dirty.y1 = Math.max(dirty.y1, y1);

      if (stampScratch.width < bw || stampScratch.height < bh) {
        stampScratch.width = Math.max(stampScratch.width, bw);
        stampScratch.height = Math.max(stampScratch.height, bh);
      }

      const lx = ax - x0;
      const ly = ay - y0;
      const dragDist = Math.hypot(dx, dy);
      const dragAngle = dragDist > 0.5 ? Math.atan2(dy, dx) : 0;

      const silCtx = hModel.silhouetteCanvas.getContext('2d', {
        willReadFrequently: true,
      })!;
      const crustCtx = hModel.heavyCrustCanvas.getContext('2d', {
        willReadFrequently: true,
      })!;
      const softLayerCtx = hModel.softenedCrustCanvas.getContext('2d', {
        willReadFrequently: true,
      })!;
      const softenCtx = hModel.softenMaskCanvas.getContext('2d', {
        willReadFrequently: true,
      })!;
      const medCtx = hModel.mediumRustCanvas.getContext('2d', {
        willReadFrequently: true,
      })!;
      const dotsCtx = hModel.blackDotsCanvas.getContext('2d', {
        willReadFrequently: true,
      })!;
      const tarnishCtx = hModel.tarnishCanvas.getContext('2d', {
        willReadFrequently: true,
      })!;
      const polishCtx = hModel.polishMaskCanvas.getContext('2d', {
        willReadFrequently: true,
      })!;

      let acidApplied = 0;
      let crustRemoved = 0;
      let softenedCrustRemoved = 0;
      let hardCrustHit = 0;
      let rustRemoved = 0;
      let tarnishRemoved = 0;
      let dotsRemoved = 0;
      let polishAdded = 0;
      let activityPixels = 0;

      const heavyMask = hModel.heavySurfaceMask;

      if (tool === 'lemon') {
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const softenImg = softenCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);
        const tarnishImg = tarnishCtx.getImageData(x0, y0, bw, bh);

        const rSq = radiusPx * radiusPx;
        for (let py = 0; py < bh; py++) {
          const dyPx = py - ly;
          const ayRow = (y0 + py) * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            const dxPx = px - lx;
            const dSq = dxPx * dxPx + dyPx * dyPx;
            if (dSq > rSq) continue;
            if (heavyMask[ayRow + px] === 0) continue;

            const w = Math.min(1, (1 - dSq / rSq) * 1.45);
            const pIdx = (py * bw + px) * 4;
            const cA = crustImg.data[pIdx + 3];
            if (cA > 15) {
              const prevS = softenImg.data[pIdx + 3];
              const nextS = Math.min(255, prevS + Math.round(235 * w));
              if (nextS > prevS) {
                softenImg.data[pIdx] = 255;
                softenImg.data[pIdx + 1] = 255;
                softenImg.data[pIdx + 2] = 255;
                softenImg.data[pIdx + 3] = nextS;
                acidApplied += (nextS - prevS) / 255;
                activityPixels++;
              }
              const dc = Math.round(26 * w);
              if (dc > 0) {
                const nextCA = Math.max(0, cA - dc);
                crustImg.data[pIdx + 3] = nextCA;
                crustRemoved += (cA - nextCA) / 255;
              }
            } else if (medImg.data[pIdx + 3] > 20) {
              // Wrong-layer ~18% citric etch on exposed medium rust
              const mA = medImg.data[pIdx + 3];
              const dm = Math.max(2, Math.round(mA * 0.18 * w));
              const nextMA = mA - dm <= 8 ? 0 : mA - dm;
              medImg.data[pIdx + 3] = nextMA;
              rustRemoved += (mA - nextMA) / 255;
              activityPixels++;
            } else if (tarnishImg.data[pIdx + 3] > 20) {
              const tA = tarnishImg.data[pIdx + 3];
              const dt = Math.max(2, Math.round(tA * 0.16 * w));
              const nextTA = tA - dt <= 8 ? 0 : tA - dt;
              tarnishImg.data[pIdx + 3] = nextTA;
              tarnishRemoved += (tA - nextTA) / 255;
              activityPixels++;
            }
          }
        }
        crustCtx.putImageData(crustImg, x0, y0);
        softenCtx.putImageData(softenImg, x0, y0);
        medCtx.putImageData(medImg, x0, y0);
        tarnishCtx.putImageData(tarnishImg, x0, y0);

        const wCtx = hModel.wetGlowCanvas.getContext('2d')!;
        const wg = wCtx.createRadialGradient(ax, ay, 2, ax, ay, radiusPx * 0.85);
        wg.addColorStop(0, 'rgba(246, 206, 70, 0.18)');
        wg.addColorStop(0.7, 'rgba(246, 206, 70, 0.06)');
        wg.addColorStop(1, 'rgba(246, 206, 70, 0)');
        wCtx.fillStyle = wg;
        wCtx.beginPath();
        wCtx.arc(ax, ay, radiusPx * 0.85, 0, Math.PI * 2);
        wCtx.fill();

        simState.hasWetGlow = true;
        simState.wetFadeSteps = 0;

        if ((acidApplied > 2 || activityPixels > 8) && Math.random() < 0.72) {
          simState.particles.spawnFizzBubble(spawnScreenX, spawnScreenY);
          if (Math.random() < 0.55) {
            simState.particles.spawnLemonDrip(spawnScreenX, spawnScreenY, boardDropY);
          }
          audio.playMicroAccent('fizz');
        }
      } else if (tool === 'razor') {
        stampScratchCtx.clearRect(0, 0, bw, bh);
        stampScratchCtx.save();
        stampScratchCtx.translate(lx, ly);
        stampScratchCtx.rotate(dragAngle + Math.PI * 0.5);
        const rx = radiusPx;
        const ry = radiusPx * 0.72;
        const eg = stampScratchCtx.createRadialGradient(0, 0, 2, 0, 0, rx);
        eg.addColorStop(0, 'rgba(255,255,255,1)');
        eg.addColorStop(0.78, 'rgba(255,255,255,0.9)');
        eg.addColorStop(1, 'rgba(255,255,255,0)');
        stampScratchCtx.fillStyle = eg;
        stampScratchCtx.scale(1, ry / rx);
        stampScratchCtx.beginPath();
        stampScratchCtx.arc(0, 0, rx, 0, Math.PI * 2);
        stampScratchCtx.fill();
        stampScratchCtx.restore();

        const stampData = stampScratchCtx.getImageData(0, 0, bw, bh).data;
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const softLayerImg = softLayerCtx.getImageData(x0, y0, bw, bh);
        const softenImg = softenCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);

        let wasteR = 0;
        let wasteG = 0;
        let wasteB = 0;
        let wasteWeight = 0;

        for (let py = 0; py < bh; py++) {
          const ayRow = (y0 + py) * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            const pIdx = (py * bw + px) * 4;
            const sA = stampData[pIdx + 3];
            if (sA === 0) continue;
            if (heavyMask[ayRow + px] === 0) continue;
            const w = sA / 255;

            const cA = crustImg.data[pIdx + 3];
            if (cA > 0) {
              const softA = softenImg.data[pIdx + 3];
              const isSoft = softA > 65;
              const peelRate = isSoft ? 0.98 : 0.25;
              const delta = Math.max(isSoft ? 28 : 6, Math.round(cA * peelRate * w));
              const nextCA = Math.max(0, cA - delta);
              const removed = (cA - nextCA) / 255;

              if (removed > 0) {
                const softBlend = softA / 255;
                const pixR =
                  crustImg.data[pIdx] * (1 - softBlend) +
                  softLayerImg.data[pIdx] * softBlend;
                const pixG =
                  crustImg.data[pIdx + 1] * (1 - softBlend) +
                  softLayerImg.data[pIdx + 1] * softBlend;
                const pixB =
                  crustImg.data[pIdx + 2] * (1 - softBlend) +
                  softLayerImg.data[pIdx + 2] * softBlend;
                wasteR += pixR * removed;
                wasteG += pixG * removed;
                wasteB += pixB * removed;
                wasteWeight += removed;
              }

              crustImg.data[pIdx + 3] = nextCA;
              if (nextCA <= 8) {
                crustImg.data[pIdx + 3] = 0;
                softenImg.data[pIdx + 3] = 0;
              } else {
                softenImg.data[pIdx + 3] = Math.round(softA * (nextCA / cA));
              }
              crustRemoved += removed;
              if (isSoft) softenedCrustRemoved += removed;
              else hardCrustHit += removed;
              activityPixels++;
            } else if (medImg.data[pIdx + 3] > 20) {
              // Wrong-layer ~20% blade scrape on exposed medium rust
              const mA = medImg.data[pIdx + 3];
              const dm = Math.max(4, Math.round(mA * 0.2 * w));
              const nextMA = mA - dm <= 10 ? 0 : mA - dm;
              const removedRust = (mA - nextMA) / 255;
              if (removedRust > 0) {
                medImg.data[pIdx + 3] = nextMA;
                rustRemoved += removedRust;
                wasteR += medImg.data[pIdx] * removedRust;
                wasteG += medImg.data[pIdx + 1] * removedRust;
                wasteB += medImg.data[pIdx + 2] * removedRust;
                wasteWeight += removedRust;
                activityPixels++;
              }
            }
          }
        }

        crustCtx.putImageData(crustImg, x0, y0);
        softenCtx.putImageData(softenImg, x0, y0);
        medCtx.putImageData(medImg, x0, y0);

        const scrapedMass = crustRemoved + rustRemoved * 0.55;
        if (scrapedMass > 0 && wasteWeight > 0) {
          const avgR = Math.max(0, Math.min(255, Math.round(wasteR / wasteWeight)));
          const avgG = Math.max(0, Math.min(255, Math.round(wasteG / wasteWeight)));
          const avgB = Math.max(0, Math.min(255, Math.round(wasteB / wasteWeight)));
          simState.curlWasteAccum += scrapedMass;
          simState.flakeWasteAccum += scrapedMass;

          const curlBudget = consumeScrapMass(simState.curlWasteAccum, 150, 3);
          simState.curlWasteAccum = curlBudget.remainder;
          if (curlBudget.count > 0) {
            const dragDirX = dragDist > 0.5 ? dx / dragDist : 0;
            for (let k = 0; k < curlBudget.count; k++) {
              simState.waste3d.spawnCurlStrip(
                pointer.hitWorldPos,
                dragDirX,
                avgR,
                avgG,
                avgB,
              );
            }
            audio.playMicroAccent('flake');
          }

          const flakeBudget = consumeScrapMass(simState.flakeWasteAccum, 120, 4);
          simState.flakeWasteAccum = flakeBudget.remainder;
          for (let k = 0; k < flakeBudget.count; k++) {
            simState.waste3d.spawnRustFlake(
              pointer.hitWorldPos,
              Math.max(0, avgR - 8),
              Math.max(0, avgG - 5),
              Math.max(0, avgB - 3),
            );
          }
        }
      } else if (tool === 'brush') {
        stampScratchCtx.clearRect(0, 0, bw, bh);
        stampScratchCtx.save();
        stampScratchCtx.translate(lx, ly);
        stampScratchCtx.rotate(dragAngle);

        const bg = stampScratchCtx.createRadialGradient(0, 0, 2, 0, 0, radiusPx);
        bg.addColorStop(0, 'rgba(255,255,255,0.92)');
        bg.addColorStop(0.75, 'rgba(255,255,255,0.72)');
        bg.addColorStop(1, 'rgba(255,255,255,0)');
        stampScratchCtx.fillStyle = bg;
        stampScratchCtx.beginPath();
        stampScratchCtx.arc(0, 0, radiusPx, 0, Math.PI * 2);
        stampScratchCtx.fill();

        stampScratchCtx.strokeStyle = 'rgba(255,255,255,0.62)';
        stampScratchCtx.lineWidth = 2;
        for (let b = -3; b <= 3; b++) {
          const by = b * (radiusPx * 0.2);
          stampScratchCtx.beginPath();
          stampScratchCtx.moveTo(-radiusPx * 0.72, by);
          stampScratchCtx.lineTo(radiusPx * 0.72, by + (Math.random() - 0.5) * 3);
          stampScratchCtx.stroke();
        }
        stampScratchCtx.restore();

        const stampData = stampScratchCtx.getImageData(0, 0, bw, bh).data;
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const softLayerImg = softLayerCtx.getImageData(x0, y0, bw, bh);
        const softenImg = softenCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);
        const tarnishImg = tarnishCtx.getImageData(x0, y0, bw, bh);

        let wasteR = 0;
        let wasteG = 0;
        let wasteB = 0;
        let wasteWeight = 0;

        for (let py = 0; py < bh; py++) {
          const ayRow = (y0 + py) * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            const pIdx = (py * bw + px) * 4;
            const sA = stampData[pIdx + 3];
            if (sA === 0) continue;
            if (heavyMask[ayRow + px] === 0) continue;
            const w = sA / 255;

            const cA = crustImg.data[pIdx + 3];
            const softA = softenImg.data[pIdx + 3];

            if (cA > 0) {
              // ~18% wrong-layer abrasion on hard crust, faster on soaked crust
              const crustRate = softA > 110 ? 0.34 : 0.18;
              const dc = Math.max(3, Math.round(cA * crustRate * w));
              const nextCA = cA - dc <= 8 ? 0 : cA - dc;
              const removedCrust = (cA - nextCA) / 255;
              if (removedCrust > 0) {
                const softBlend = softA / 255;
                wasteR +=
                  (crustImg.data[pIdx] * (1 - softBlend) +
                    softLayerImg.data[pIdx] * softBlend) *
                  removedCrust;
                wasteG +=
                  (crustImg.data[pIdx + 1] * (1 - softBlend) +
                    softLayerImg.data[pIdx + 1] * softBlend) *
                  removedCrust;
                wasteB +=
                  (crustImg.data[pIdx + 2] * (1 - softBlend) +
                    softLayerImg.data[pIdx + 2] * softBlend) *
                  removedCrust;
                wasteWeight += removedCrust;
              }
              crustImg.data[pIdx + 3] = nextCA;
              if (nextCA === 0) softenImg.data[pIdx + 3] = 0;
              crustRemoved += removedCrust;
              activityPixels++;
            }

            const updatedCA = crustImg.data[pIdx + 3];
            if (updatedCA < 120) {
              const mA = medImg.data[pIdx + 3];
              if (mA > 0) {
                const rate = updatedCA < 35 ? 0.94 : 0.56;
                const dm = Math.max(16, Math.round(mA * rate * w));
                const nextMA = mA - dm <= 8 ? 0 : mA - dm;
                const removedRust = (mA - nextMA) / 255;
                if (removedRust > 0) {
                  wasteR += medImg.data[pIdx] * removedRust;
                  wasteG += medImg.data[pIdx + 1] * removedRust;
                  wasteB += medImg.data[pIdx + 2] * removedRust;
                  wasteWeight += removedRust;
                }
                medImg.data[pIdx + 3] = nextMA;
                rustRemoved += removedRust;
                activityPixels++;
              } else if (tarnishImg.data[pIdx + 3] > 24) {
                const prevTA = tarnishImg.data[pIdx + 3];
                const dt = Math.max(3, Math.round(prevTA * 0.18 * w));
                const nextTA = prevTA - dt <= 10 ? 0 : prevTA - dt;
                if (nextTA < prevTA) {
                  const tr = (prevTA - nextTA) / 255;
                  tarnishImg.data[pIdx + 3] = nextTA;
                  tarnishRemoved += tr;
                  wasteR += tarnishImg.data[pIdx] * tr * 0.6;
                  wasteG += tarnishImg.data[pIdx + 1] * tr * 0.6;
                  wasteB += tarnishImg.data[pIdx + 2] * tr * 0.6;
                  wasteWeight += tr * 0.6;
                }
              }
            }
          }
        }

        crustCtx.putImageData(crustImg, x0, y0);
        softenCtx.putImageData(softenImg, x0, y0);
        medCtx.putImageData(medImg, x0, y0);
        tarnishCtx.putImageData(tarnishImg, x0, y0);

        const brushedMass = crustRemoved + rustRemoved + tarnishRemoved * 0.35;
        if (brushedMass > 0 && wasteWeight > 0) {
          const scrapColors = computeScrapColorFromTotals(
            wasteR,
            wasteG,
            wasteB,
            wasteWeight,
          );
          if (brushedMass > 0.4 && Math.random() < 0.72) {
            simState.particles.spawnDustPuff(
              spawnScreenX,
              spawnScreenY,
              scrapColors.color,
            );
          }

          simState.brushWasteAccum += brushedMass;
          const dustBudget = consumeScrapMass(simState.brushWasteAccum, 90, 5);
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

        const rSq = radiusPx * radiusPx;
        for (let py = 0; py < bh; py++) {
          const dyPx = py - ly;
          const ayRow = (y0 + py) * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            const dxPx = px - lx;
            const dSq = dxPx * dxPx + dyPx * dyPx;
            if (dSq > rSq) continue;
            if (heavyMask[ayRow + px] === 0) continue;

            const w = Math.min(1, (1 - dSq / rSq) * 1.45);
            const pIdx = (py * bw + px) * 4;
            const cA = crustImg.data[pIdx + 3];
            const mA = medImg.data[pIdx + 3];

            if (cA > 85) {
              // Wrong-layer ~16% buff erosion on heavy crust
              const dc = Math.max(2, Math.round(cA * 0.16 * w));
              const nextCA = cA - dc <= 10 ? 0 : cA - dc;
              crustImg.data[pIdx + 3] = nextCA;
              crustRemoved += (cA - nextCA) / 255;
              activityPixels++;
            } else if (mA > 95) {
              // Wrong-layer ~18% buff erosion on medium rust
              const dm = Math.max(3, Math.round(mA * 0.18 * w));
              const nextMA = mA - dm <= 10 ? 0 : mA - dm;
              medImg.data[pIdx + 3] = nextMA;
              rustRemoved += (mA - nextMA) / 255;
              activityPixels++;
            } else {
              const tA = tarnishImg.data[pIdx + 3];
              if (tA > 0) {
                const dt = Math.max(16, Math.round(tA * 0.94 * w));
                const nextTA = tA - dt <= 8 ? 0 : tA - dt;
                tarnishImg.data[pIdx + 3] = nextTA;
                tarnishRemoved += (tA - nextTA) / 255;
                activityPixels++;
              }
              if (tarnishImg.data[pIdx + 3] < 140) {
                const prevP = polishImg.data[pIdx + 3];
                const nextP = Math.min(255, prevP + Math.round(230 * w));
                if (nextP > prevP) {
                  polishImg.data[pIdx] = 255;
                  polishImg.data[pIdx + 1] = 255;
                  polishImg.data[pIdx + 2] = 255;
                  polishImg.data[pIdx + 3] = nextP;
                  polishAdded += (nextP - prevP) / 255;
                  activityPixels++;
                }
              }
            }
          }
        }

        crustCtx.putImageData(crustImg, x0, y0);
        medCtx.putImageData(medImg, x0, y0);
        tarnishCtx.putImageData(tarnishImg, x0, y0);
        polishCtx.putImageData(polishImg, x0, y0);

        if ((polishAdded > 1.2 || tarnishRemoved > 1.5) && Math.random() < 0.65) {
          simState.particles.spawnPolishSparkle(spawnScreenX, spawnScreenY);
        }
      } else if (tool === 'laser') {
        const crustImg = crustCtx.getImageData(x0, y0, bw, bh);
        const medImg = medCtx.getImageData(x0, y0, bw, bh);
        const tarnishImg = tarnishCtx.getImageData(x0, y0, bw, bh);
        const dotsImg = dotsCtx.getImageData(x0, y0, bw, bh);

        const rSq = radiusPx * radiusPx;
        for (let py = 0; py < bh; py++) {
          const dyPx = py - ly;
          const ayRow = (y0 + py) * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            const dxPx = px - lx;
            const dSq = dxPx * dxPx + dyPx * dyPx;
            if (dSq > rSq) continue;

            const w = 1 - dSq / rSq;
            const pIdx = (py * bw + px) * 4;
            const cA = crustImg.data[pIdx + 3];
            const mA = medImg.data[pIdx + 3];
            const tA = tarnishImg.data[pIdx + 3];

            if (heavyMask[ayRow + px] === 1 && cA >= 95) {
              const dc = Math.max(3, Math.round(cA * 0.18 * w));
              const nextCA = cA - dc <= 10 ? 0 : cA - dc;
              crustImg.data[pIdx + 3] = nextCA;
              crustRemoved += (cA - nextCA) / 255;
              activityPixels++;
            } else if (heavyMask[ayRow + px] === 1 && mA >= 105) {
              const dm = Math.max(3, Math.round(mA * 0.18 * w));
              const nextMA = mA - dm <= 10 ? 0 : mA - dm;
              medImg.data[pIdx + 3] = nextMA;
              rustRemoved += (mA - nextMA) / 255;
              activityPixels++;
            } else if (tA < 135) {
              const dA = dotsImg.data[pIdx + 3];
              if (dA > 0) {
                const dd = Math.max(28, Math.round(dA * 0.95 * (0.35 + 0.65 * w)));
                const nextDA = dA - dd <= 10 ? 0 : dA - dd;
                dotsImg.data[pIdx + 3] = nextDA;
                dotsRemoved += (dA - nextDA) / 255;
                activityPixels++;
              }
            }
          }
        }

        crustCtx.putImageData(crustImg, x0, y0);
        medCtx.putImageData(medImg, x0, y0);
        dotsCtx.putImageData(dotsImg, x0, y0);

        if (dotsRemoved > 0.25 || crustRemoved > 0.8 || rustRemoved > 0.8) {
          const sparkCount = Math.min(4, Math.max(1, Math.ceil(dotsRemoved * 0.45)));
          for (let k = 0; k < sparkCount; k++) {
            simState.particles.spawnLaserSpark(spawnScreenX, spawnScreenY);
          }
          if (Math.random() < 0.72) {
            simState.particles.spawnLaserSmokeWisp(spawnScreenX, spawnScreenY);
          }
          audio.playMicroAccent('zap');
        }
      }

      // Easily cleanable pass for edges, thickness width, and inner portions (single-swipe wipe with any non-laser tool)
      if (tool !== 'laser') {
        let touchesEasy = false;
        for (let py = 0; py < bh && !touchesEasy; py++) {
          const ayRow = (y0 + py) * ATLAS_SIZE + x0;
          for (let px = 0; px < bw; px++) {
            if (heavyMask[ayRow + px] === 0) {
              touchesEasy = true;
              break;
            }
          }
        }

        if (touchesEasy) {
          const easyMedImg = medCtx.getImageData(x0, y0, bw, bh);
          const easyTarnImg = tarnishCtx.getImageData(x0, y0, bw, bh);
          const easyPolImg = polishCtx.getImageData(x0, y0, bw, bh);
          const erSq = easyRadiusPx * easyRadiusPx;
          let easyWipedRust = 0;
          let easyDirty = false;

          for (let py = 0; py < bh; py++) {
            const dyPx = py - ly;
            const ayRow = (y0 + py) * ATLAS_SIZE + x0;
            for (let px = 0; px < bw; px++) {
              if (heavyMask[ayRow + px] === 1) continue;
              const dxPx = px - lx;
              const dSq = dxPx * dxPx + dyPx * dyPx;
              if (dSq > erSq) continue;

              const w = Math.max(0.25, 1 - dSq / erSq);
              const pIdx = (py * bw + px) * 4;

              const mA = easyMedImg.data[pIdx + 3];
              if (mA > 0) {
                const dm = Math.max(48, Math.round(mA * (0.65 + 0.35 * w)));
                const nextMA = mA - dm <= 12 ? 0 : mA - dm;
                easyMedImg.data[pIdx + 3] = nextMA;
                const removedR = (mA - nextMA) / 255;
                rustRemoved += removedR;
                easyWipedRust += removedR;
                activityPixels++;
                easyDirty = true;
              }

              const tA = easyTarnImg.data[pIdx + 3];
              if (tA > 0) {
                const dt = Math.max(48, Math.round(tA * (0.65 + 0.35 * w)));
                easyTarnImg.data[pIdx + 3] = tA - dt <= 12 ? 0 : tA - dt;
                activityPixels++;
                easyDirty = true;
              }

              if (easyTarnImg.data[pIdx + 3] < 95 && easyPolImg.data[pIdx + 3] < 255) {
                const prevP = easyPolImg.data[pIdx + 3];
                const nextP = Math.min(255, prevP + Math.round(180 * w));
                if (nextP > prevP) {
                  easyPolImg.data[pIdx] = 255;
                  easyPolImg.data[pIdx + 1] = 255;
                  easyPolImg.data[pIdx + 2] = 255;
                  easyPolImg.data[pIdx + 3] = nextP;
                  polishAdded += (nextP - prevP) / 255;
                  activityPixels++;
                  easyDirty = true;
                }
              }
            }
          }

          if (easyDirty) {
            medCtx.putImageData(easyMedImg, x0, y0);
            tarnishCtx.putImageData(easyTarnImg, x0, y0);
            polishCtx.putImageData(easyPolImg, x0, y0);
            if (easyWipedRust > 2.2) {
              simState.brushWasteAccum += easyWipedRust * 0.5;
              const dustBudget = consumeScrapMass(simState.brushWasteAccum, 110, 2);
              simState.brushWasteAccum = dustBudget.remainder;
              const dirX = dragDist > 0.5 ? dx / dragDist : 0;
              for (let k = 0; k < dustBudget.count; k++) {
                simState.waste3d.spawnBrushDust(pointer.hitWorldPos, dirX, 134, 72, 34);
              }
            }
          }
        }
      }

      // Sync restoration grid cells strictly within touched atlas rectangle
      const cellW = ATLAS_SIZE / ATLAS_GRID_W;
      const cellH = ATLAS_SIZE / ATLAS_GRID_H;
      const minGx = Math.max(0, Math.floor(x0 / cellW));
      const maxGx = Math.min(ATLAS_GRID_W - 1, Math.ceil(x1 / cellW));
      const minGy = Math.max(0, Math.floor(y0 / cellH));
      const maxGy = Math.min(ATLAS_GRID_H - 1, Math.ceil(y1 / cellH));

      const syncSil = silCtx.getImageData(x0, y0, bw, bh).data;
      const syncCrust = crustCtx.getImageData(x0, y0, bw, bh).data;
      const syncSoft = softenCtx.getImageData(x0, y0, bw, bh).data;
      const syncMed = medCtx.getImageData(x0, y0, bw, bh).data;
      const syncTarnish = tarnishCtx.getImageData(x0, y0, bw, bh).data;
      const syncPolish = polishCtx.getImageData(x0, y0, bw, bh).data;

      const dBoxX0 = Math.max(0, Math.floor(minGx * cellW));
      const dBoxY0 = Math.max(0, Math.floor(minGy * cellH));
      const dBoxX1 = Math.min(ATLAS_SIZE, Math.ceil((maxGx + 1) * cellW));
      const dBoxY1 = Math.min(ATLAS_SIZE, Math.ceil((maxGy + 1) * cellH));
      const dBoxW = Math.max(1, dBoxX1 - dBoxX0);
      const dBoxH = Math.max(1, dBoxY1 - dBoxY0);
      const syncDots = dotsCtx.getImageData(dBoxX0, dBoxY0, dBoxW, dBoxH).data;

      for (let gy = minGy; gy <= maxGy; gy++) {
        const sy = Math.min(ATLAS_SIZE - 1, Math.floor((gy + 0.5) * cellH));
        if (sy < y0 || sy >= y1) continue;
        const localY = sy - y0;
        const rowOffset = gy * ATLAS_GRID_W;
        const cy0 = Math.max(dBoxY0, Math.floor(gy * cellH));
        const cy1 = Math.min(dBoxY1, Math.ceil((gy + 1) * cellH));

        for (let gx = minGx; gx <= maxGx; gx++) {
          const sx = Math.min(ATLAS_SIZE - 1, Math.floor((gx + 0.5) * cellW));
          if (sx < x0 || sx >= x1) continue;
          const idx = rowOffset + gx;
          if (simState.grid.mask[idx] === 0) continue;

          let maxDotA = 0;
          const initDotA = hModel.initialBlackDotsAlpha[idx];
          if (initDotA > 40) {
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
            syncPolish[pIdx + 3],
            maxDotA,
            initDotA,
          );
        }
      }

      // Sample surface condition under brush for ASMR audio modulation & wrong-tool coaching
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
      for (let py = 0; py < bh; py += 2) {
        const dyPx = py - ly;
        const ayRow = (y0 + py) * ATLAS_SIZE + x0;
        for (let px = 0; px < bw; px += 2) {
          const dxPx = px - lx;
          if (dxPx * dxPx + dyPx * dyPx > sampleRSq) continue;
          const pIdx = (py * bw + px) * 4;
          if (syncSil[pIdx + 3] < 40) continue;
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
          const polishBoost = syncPolish[pIdx + 3] / 255;
          rustSum += corrosionLevel;
          shineSum += cleanliness * (0.58 + 0.42 * polishBoost);
        }
      }

      let isWrongLayerStrike = false;
      if (heavySamples > 0) {
        sampleDotsSum = dotsRemoved > 0.05 ? 0.35 : 0;
        const layerSample: SurfaceLayerSample = {
          crust: sampleCrustSum / heavySamples,
          softened: sampleSoftSum / heavySamples,
          mediumRust: sampleMedSum / heavySamples,
          tarnish: sampleTarnSum / heavySamples,
          blackDots: sampleDotsSum,
        };
        const wrongEval = evaluateWrongToolFeedback(tool, layerSample);
        isWrongLayerStrike = wrongEval.isWrongTool;
        const nowMs = performance.now();
        if (
          wrongEval.isWrongTool &&
          wrongEval.recommendedTool &&
          wrongEval.message &&
          nowMs - simState.lastWrongToastAt > 1250
        ) {
          simState.lastWrongToastAt = nowMs;
          callbacksRef.current.onWrongToolFeedback({
            message: wrongEval.message,
            recommendedTool: wrongEval.recommendedTool,
            x: spawnScreenX,
            y: spawnScreenY,
          });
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
    };

    const raycastHero = (clientX: number, clientY: number) => {
      const rect = container.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      pointer.screenX = sx;
      pointer.screenY = sy;

      mouseNdc.x = (sx / Math.max(1, rect.width)) * 2 - 1;
      mouseNdc.y = -(sy / Math.max(1, rect.height)) * 2 + 1;

      raycaster.setFromCamera(mouseNdc, camera);
      const hits = raycaster.intersectObjects(simState.hero.raycastTargets, false);
      return hits.length > 0 ? hits[0] : null;
    };

    const applyHitClean = (hit: THREE.Intersection) => {
      if (simState.completed || !hit.uv) return;

      pointer.hitWorldPos.copy(hit.point);
      if (hit.face) {
        pointer.hitWorldNormal
          .copy(hit.face.normal)
          .transformDirection(hit.object.matrixWorld)
          .normalize();
      }
      pointer.surfaceClearance = measureFootprintClearance(
        pointer.hitWorldPos,
        pointer.hitWorldNormal,
      );

      boardFloorRef.set(hit.point.x, simState.stage.boardTopY, hit.point.z + 0.15);
      projectWorldToScreen(boardFloorRef, tmpScreen);
      const boardDropY = Math.max(tmpScreen.y, simState.boardScreenBottomY - 12);

      const pix = uvToCanvasPixel(hit.uv.x, hit.uv.y, ATLAS_SIZE, ATLAS_SIZE);
      const sameHemisphere =
        pointer.hasLastAtlas &&
        Math.abs(pix.y - pointer.lastAtlasY) < 220 &&
        Math.hypot(pix.x - pointer.lastAtlasX, pix.y - pointer.lastAtlasY) < 260;

      const pts = sameHemisphere
        ? interpolateStrokePoints(
            { x: pointer.lastAtlasX, y: pointer.lastAtlasY },
            pix,
            12,
          )
        : [pix];

      const dx = sameHemisphere ? pix.x - pointer.lastAtlasX : 1;
      const dy = sameHemisphere ? pix.y - pointer.lastAtlasY : 0;

      const dirty = {
        x0: ATLAS_SIZE,
        y0: ATLAS_SIZE,
        x1: 0,
        y1: 0,
      };

      pointer.activeRemoval = 0;
      for (const p of pts) {
        stampToolAtAtlas(
          p.x,
          p.y,
          dx,
          dy,
          pointer.screenX,
          pointer.screenY,
          boardDropY,
          dirty,
        );
      }

      pointer.hasLastAtlas = true;
      pointer.lastAtlasX = pix.x;
      pointer.lastAtlasY = pix.y;

      if (dirty.x1 > dirty.x0 && dirty.y1 > dirty.y0) {
        simState.hero.updateDirtyRect(
          dirty.x0,
          dirty.y0,
          dirty.x1 - dirty.x0,
          dirty.y1 - dirty.y0,
        );
        simState.needsGlRender = true;
      }

      const progress = computeRestorationProgress(simState.grid);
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
    };

    const triggerObjectCompletion = () => {
      if (simState.completed) return;
      simState.completed = true;
      simState.gleamTimer = 0;
      simState.gleamDone = false;
      finalizeGridToComplete(simState.grid);

      const h = simState.hero;
      for (const c of [
        h.heavyCrustCanvas,
        h.mediumRustCanvas,
        h.tarnishCanvas,
        h.blackDotsCanvas,
        h.softenMaskCanvas,
        h.wetGlowCanvas,
      ]) {
        c.getContext('2d')!.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      }
      const pCtx = h.polishMaskCanvas.getContext('2d')!;
      pCtx.fillStyle = '#FFFFFF';
      pCtx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
      h.composeAll();
      simState.hasWetGlow = false;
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
        computeRestorationProgress(simState.grid),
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

      pointer.clientX = e.clientX;
      pointer.clientY = e.clientY;
      pointer.prevClientX = e.clientX;
      pointer.prevClientY = e.clientY;
      pointer.inside = true;
      pointer.hasLastAtlas = false;
      pointer.countedStroke = false;

      try {
        overlay.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }

      const hit = raycastHero(e.clientX, e.clientY);
      if (hit && !simState.completed) {
        pointer.mode = 'clean';
        pointer.hoveringHero = true;
        pointer.hadCleanContact = true;
        pointer.strokeRemovedProgress = false;
        pointer.stuckOnHero = false;
        simState.dropPhysics = null;
        simState.dropFromRelease = false;
        applyHitClean(hit);
        if (!pointer.countedStroke) {
          pointer.countedStroke = true;
          callbacksRef.current.onStrokeIncrement();
        }
      } else {
        pointer.mode = 'rotate';
        pointer.hoveringHero = false;
        pointer.hadCleanContact = false;
        pointer.strokeRemovedProgress = false;
        pointer.stuckOnHero = false;
        pointer.surfaceContact = 0;
        pointer.activeRemoval = 0;
      }
      simState.needsGlRender = true;
    };

    const handlePointerMove = (e: PointerEvent) => {
      pointer.prevClientX = pointer.clientX;
      pointer.prevClientY = pointer.clientY;
      pointer.clientX = e.clientX;
      pointer.clientY = e.clientY;
      pointer.inside = true;

      if (phaseRef.current !== 'playing') {
        const hit = raycastHero(e.clientX, e.clientY);
        pointer.hoveringHero = Boolean(hit);
        return;
      }

      if (pointer.mode === 'rotate') {
        const dx = e.clientX - pointer.prevClientX;
        const dy = e.clientY - pointer.prevClientY;
        applyOutsideDragDelta(simState.turn, dx, dy);
        simState.needsGlRender = true;
        return;
      }

      const wasHovering = pointer.hoveringHero;
      const hit = raycastHero(e.clientX, e.clientY);
      pointer.hoveringHero = Boolean(hit);

      if (pointer.mode === 'clean') {
        if (hit) {
          pointer.stuckOnHero = false;
          applyHitClean(hit);
        } else {
          // Hold active: keep tool visible and static right at last touched position!
          pointer.stuckOnHero = pointer.hadCleanContact;
          pointer.hasLastAtlas = false;
          pointer.surfaceContact = 0;
          pointer.activeRemoval = 0;
          simState.particles.releaseActivePeel(simState.boardScreenBottomY);
          simState.needsGlRender = true;
        }
      } else if (hit) {
        if (simState.dropPhysics && simState.dropPhysics.active) {
          if (!simState.dropFromRelease) {
            simState.dropPhysics = null;
          } else {
            simState.dropMoveDist += Math.hypot(
              e.clientX - pointer.prevClientX,
              e.clientY - pointer.prevClientY,
            );
            if (simState.dropAge > 0.28 && simState.dropMoveDist > 12) {
              simState.dropPhysics = null;
              simState.dropFromRelease = false;
            }
          }
        }
        pointer.hitWorldPos.copy(hit.point);
        if (hit.face) {
          pointer.hitWorldNormal
            .copy(hit.face.normal)
            .transformDirection(hit.object.matrixWorld)
            .normalize();
        }
        pointer.surfaceClearance = measureFootprintClearance(
          pointer.hitWorldPos,
          pointer.hitWorldNormal,
        );
        simState.needsGlRender = true;
      } else if (wasHovering && !simState.completed) {
        // Cursor left the item while not clicking: tool smoothly drops to table below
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

    const handlePointerUp = (e: PointerEvent) => {
      if (pointer.mode !== 'idle') {
        const wasCleaning = pointer.mode === 'clean';
        const hitNow = wasCleaning ? raycastHero(e.clientX, e.clientY) : null;
        const touchingNow = Boolean(hitNow);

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
        pointer.stuckOnHero = false;
        pointer.hadCleanContact = false;
        pointer.strokeRemovedProgress = false;
        pointer.hasLastAtlas = false;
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
      const wasHovering = pointer.hoveringHero;
      pointer.inside = false;
      pointer.hoveringHero = false;
      if (pointer.mode === 'clean' && pointer.hadCleanContact) {
        // Still holding mouse click outside window/canvas: keep tool stuck statically at last contact!
        pointer.stuckOnHero = true;
        pointer.surfaceContact = 0;
        pointer.activeRemoval = 0;
      } else if (pointer.mode === 'idle') {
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
      keys.left = false;
      keys.right = false;
      pointer.mode = 'idle';
      pointer.stuckOnHero = false;
      pointer.hadCleanContact = false;
      pointer.strokeRemovedProgress = false;
      pointer.hasLastAtlas = false;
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

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const rawDt = (now - lastTs) / 1000;
      lastTs = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.20);

      const curPhase = phaseRef.current;

      // 1. Update 3D Arrow & outside-drag turning physics
      const turnDir: -1 | 0 | 1 =
        keys.left && !keys.right ? -1 : keys.right && !keys.left ? 1 : 0;
      const turnMoved =
        curPhase === 'playing' && !simState.completed
          ? stepTurnControl(simState.turn, turnDir, dt)
          : false;

      if (curPhase === 'title') {
        // Gentle idle showcase sway around angled 3D view on title screen
        const titleYaw = 0.18 + Math.sin(now * 0.0007) * 0.22;
        simState.hero.group.rotation.y = titleYaw;
        simState.hero.group.rotation.x = simState.hero.baseTiltX;
        simState.stage.setStandYaw(titleYaw);
        simState.needsGlRender = true;
      } else if (!simState.completed) {
        simState.hero.group.rotation.y = simState.turn.yaw;
        simState.hero.group.rotation.x =
          simState.hero.baseTiltX + simState.turn.pitch;
        simState.stage.setStandYaw(simState.turn.yaw);
        const sideNow: 1 | 2 = Math.cos(simState.turn.yaw) >= 0 ? 1 : 2;
        if (sideNow !== simState.lastReportedSide) {
          simState.lastReportedSide = sideNow;
          callbacksRef.current.onActiveSideChange(sideNow);
        }
        if (turnMoved) simState.needsGlRender = true;
      }

      // Update cursor affordance cleanly on DOM without touching React state
      if (curPhase === 'playing' && !simState.completed) {
        if (pointer.mode === 'rotate') {
          overlay.style.cursor = 'grabbing';
        } else if (pointer.hoveringHero) {
          overlay.style.cursor = 'none';
        } else {
          overlay.style.cursor = 'grab';
        }
      } else {
        overlay.style.cursor = 'default';
      }

      // 2. Update 3D wastages, luminous overlay particles & lemon wetness fade
      if (curPhase !== 'paused') {
        simState.waste3d.update(dt, (wx, wy, wz) => {
          boardFloorRef.set(wx, wy, wz);
          projectWorldToScreen(boardFloorRef, tmpScreen);
          simState.particles.spawnPolishSparkle(tmpScreen.x, tmpScreen.y);
        });
        simState.particles.update(dt, simState.cssW, simState.cssH);

        if (simState.hasWetGlow) {
          simState.wetFadeAccum += dt;
          if (simState.wetFadeAccum > 0.18) {
            simState.wetFadeAccum = 0;
            simState.wetFadeSteps += 1;
            const wCtx = simState.hero.wetGlowCanvas.getContext('2d')!;
            if (simState.wetFadeSteps >= 20) {
              wCtx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
              simState.hasWetGlow = false;
              simState.wetFadeSteps = 0;
            } else {
              wCtx.save();
              wCtx.globalCompositeOperation = 'destination-out';
              wCtx.fillStyle = 'rgba(0,0,0,0.08)';
              wCtx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
              wCtx.restore();
            }
            simState.hero.updateDirtyRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
            simState.needsGlRender = true;
          }
        }
      }

      if (curPhase !== 'paused' && simState.dropPhysics && simState.dropPhysics.active) {
        simState.dropAge += dt;
        const dropRes = stepToolDropPhysics(simState.dropPhysics, dt);
        if (dropRes.justBounced) {
          audio.playMicroAccent('tableTap');
        }
        simState.needsGlRender = true;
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
        (pointer.stuckOnHero || (pointer.inside && pointer.hoveringHero));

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
      }

      simState.toolRig.updateVisual({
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
      });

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

        const startPos = new THREE.Vector3(0, simState.hero.baseCenterY, 0.16);
        const liftPos = new THREE.Vector3(
          0,
          simState.hero.baseCenterY + 0.68 * sLift,
          0.16 + 0.34 * sLift,
        );
        const targetPos = simState.stage.trayTargetWorldPos;
        const arcLift = Math.sin(sFly * Math.PI) * 0.72;

        const curPos = liftPos.clone().lerp(targetPos, sFly);
        curPos.y += arcLift;
        simState.hero.group.position.copy(curPos);

        const liftScale = 1 + 0.06 * sLift;
        const targetScale = 0.19;
        const sc = liftScale + (targetScale - liftScale) * sFly;
        simState.hero.group.scale.setScalar(sc);

        simState.hero.group.rotation.y =
          simState.turn.yaw + sLift * 0.85 + sFly * Math.PI * 2.2;
        simState.hero.group.rotation.x =
          simState.hero.baseTiltX + simState.turn.pitch * (1 - sFly) - 0.4 * sFly;
        simState.hero.group.rotation.z = sFly * 0.42;

        const shT = Math.max(0, Math.min(1, (t - 0.25) / 0.45));
        simState.stage.contactShadowMat.opacity = 0.78 * Math.pow(1 - shT, 2);

        if (t > 0.22 && t < 2.35 && Math.random() < 0.36) {
          projectWorldToScreen(curPos, tmpScreen);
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

      // 5. Render Three.js WebGL scene
      renderer.render(scene, camera);
      simState.needsGlRender = false;

      // 6. Render transparent 2D particle, peel-ribbon & party-evaporation overlay
      const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      overlayCtx.save();
      overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      overlayCtx.clearRect(0, 0, simState.cssW, simState.cssH);

      simState.particles.renderSettledAndFalling(overlayCtx);
      simState.particles.renderActiveEffects(overlayCtx);
      simState.particles.renderAmbientDust(overlayCtx);

      // Subtle tool contact halo on the 3D surface hit spot (only when actively touching/hovering hero)
      if (showSurfaceTool3D && !pointer.stuckOnHero && pointer.hoveringHero) {
        const spec = TOOLS.find((t) => t.id === toolRef.current);
        const haloR = (spec?.radiusPx ?? 28) * 0.72;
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
