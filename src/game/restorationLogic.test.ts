import test from 'node:test';
import assert from 'node:assert/strict';
import { computeToolAudioProfile, type SurfaceAudioState } from './audioEngine';
import { RELICS, TOOLS } from './types';
import {
  applyOutsideDragDelta,
  applyToolAtGridPoint,
  buildDottedCircleProbePoints,
  buildInwardEdgeProbePoints,
  canTriggerLevel1WrongToolRecommendation,
  clampAtlasBoundsToHemisphere,
  COMPLETION_ANIM_DURATION_SEC,
  computeCompletionFlightState,
  computeHeroFulcrumWorldTransform,
  computeHeroMinClearance,
  computeLinearWasteRgb,
  computeMinDistSqToPolyline,
  findNearestProjectedPoint2D,
  computeOutwardSafeAxis,
  computeRestorationProgress,
  computeScrapColorFromTotals,
  computeTurnPitchLift,
  computeWasteEvaporationVisual,
  consumeScrapMass,
  createLevel1TeachState,
  createRestorationGrid,
  createTableRestingToolState,
  createToolDropPhysics,
  createTurnControlState,
  downsampleStrokeSamples,
  easeProgressValue,
  evaluateWrongToolFeedback,
  finalizeGridToComplete,
  formatDuration,
  getContextualToolHint,
  getHeroFulcrumSpec,
  getNextLevel1ToolRecommendation,
  getRelicDifficultyConfig,
  getResponsiveHeroLayout,
  getSoundtrackTargetVolume,
  getStandLayoutMetrics,
  getToolHaloRadiusPx,
  getToolTableRestPose,
  getToolVisualScale,
  interpolateStrokePoints,
  isTriangleFrontHemisphere,
  LEVEL1_RECOMMEND_CLEAN_MS,
  mergeAtlasDirtyRects,
  onLevel1ToolSelected,
  recordLevel1RecommendedTool,
  recordWetDirtyBounds,
  resolveHeroTableCollision,
  resolveStrokePartGroupId,
  shouldContinueAtlasStrokeSegment,
  shouldDropToolOnRelease,
  shouldShowTurnOverHint,
  srgbByteToLinearComponent,
  stepLevel1ToolCleaning,
  stepToolDropPhysics,
  stepTurnControl,
  syncGridCellFromAlphas,
  type AtlasRect,
  type TableColliderBounds,
  TURN_MAX_PITCH,
  TURN_MIN_PITCH,
  uvToCanvasPixel,
  varyRgbString,
  WET_FADE_INTERVAL_SEC,
  WET_FADE_MAX_STEPS,
  WET_HOLD_SEC,
} from './restorationLogic';

function makeSolidMask(w: number, h: number): Uint8Array {
  return new Uint8Array(w * h).fill(1);
}

test('interpolateStrokePoints generates smooth intermediate points along fast drags', () => {
  const pts = interpolateStrokePoints({ x: 0, y: 0 }, { x: 20, y: 0 }, 5);
  assert.equal(pts.length, 4);
  assert.deepEqual(pts[0], { x: 5, y: 0 });
  assert.deepEqual(pts[3], { x: 20, y: 0 });

  const shortPts = interpolateStrokePoints({ x: 1, y: 1 }, { x: 2, y: 2 }, 5);
  assert.equal(shortPts.length, 1);
  assert.deepEqual(shortPts[0], { x: 2, y: 2 });
});

test('lemon soak never cleans directly—it only softens so scraper and brush work smoother', () => {
  const mask = makeSolidMask(10, 10);
  const dryGrid = createRestorationGrid(10, 10, mask);
  const soakedGrid = createRestorationGrid(10, 10, mask);

  // Soak center of soakedGrid first with Lemon
  const soakRes = applyToolAtGridPoint(soakedGrid, 'lemon', 5, 5, 3, 1.5);
  assert.ok(soakRes.acidApplied > 0);
  assert.equal(soakRes.crustRemoved, 0, 'Lemon must not directly strip crust');
  assert.equal(soakRes.rustRemoved, 0, 'Lemon must not directly remove rust');
  assert.equal(soakRes.tarnishRemoved, 0, 'Lemon must not directly remove tarnish');
  assert.equal(soakRes.polishAdded, 0, 'Lemon must not add polish');
  assert.equal(computeRestorationProgress(soakedGrid).percent, 0, 'Lemon alone leaves restoration progress at 0%');

  // Scrape both with the same razor pass -> softened peels much faster
  const dryScrape = applyToolAtGridPoint(dryGrid, 'razor', 5, 5, 2.5, 1);
  const soakedScrape = applyToolAtGridPoint(soakedGrid, 'razor', 5, 5, 2.5, 1);

  assert.ok(
    soakedScrape.crustRemoved > dryScrape.crustRemoved * 2,
    'Softened crust should peel much faster than unsoftened dry crust',
  );
  assert.ok(
    dryScrape.resistanceRatio > soakedScrape.resistanceRatio,
    'Dry crust should register higher physical resistance than lemon-soaked crust',
  );

  // Wire Brush also scrubs noticeably faster/smoother after Lemon soak
  const dryRustGrid = createRestorationGrid(6, 6, makeSolidMask(6, 6));
  const softRustGrid = createRestorationGrid(6, 6, makeSolidMask(6, 6));
  dryRustGrid.crust.fill(0);
  softRustGrid.crust.fill(0);
  applyToolAtGridPoint(softRustGrid, 'lemon', 3, 3, 4, 1.5);
  const dryBrush = applyToolAtGridPoint(dryRustGrid, 'brush', 3, 3, 2, 1);
  const softBrush = applyToolAtGridPoint(softRustGrid, 'brush', 3, 3, 2, 1);
  assert.ok(
    softBrush.rustRemoved > dryBrush.rustRemoved * 1.25,
    'Lemon-softened rust should brush off noticeably smoother than dry rust',
  );
});

test('5-stage restoration progresses cleanly from 0% to 100% with polish finishing last', () => {
  const mask = makeSolidMask(8, 8);
  const grid = createRestorationGrid(8, 8, mask);

  const initial = computeRestorationProgress(grid);
  assert.equal(initial.percent, 0);
  assert.equal(initial.isComplete, false);

  // Apply full 5-tool sequence across the entire small grid: Lemon -> Scraper -> Brush -> Laser -> Polish
  for (let pass = 0; pass < 4; pass++) {
    applyToolAtGridPoint(grid, 'lemon', 4, 4, 8, 2);
  }
  for (let pass = 0; pass < 2; pass++) {
    applyToolAtGridPoint(grid, 'razor', 4, 4, 8, 1);
  }
  const afterRazor = computeRestorationProgress(grid);
  assert.ok(afterRazor.crustClearedPercent >= 90);
  assert.ok(afterRazor.percent >= 25);

  for (let pass = 0; pass < 5; pass++) {
    applyToolAtGridPoint(grid, 'brush', 4, 4, 8, 2);
  }
  const afterBrush = computeRestorationProgress(grid);
  assert.ok(afterBrush.rustBrushedPercent >= 95);
  assert.ok(afterBrush.percent > afterRazor.percent);
  assert.equal(afterBrush.tarnishWipedPercent, 0, 'Brush must leave faint brown tarnish film untouched');

  // Step 4: Laser eliminates stubborn black dots while brownish tarnish still remains
  for (let pass = 0; pass < 3; pass++) {
    applyToolAtGridPoint(grid, 'laser', 4, 4, 8, 2);
  }
  const afterLaser = computeRestorationProgress(grid);
  assert.ok(afterLaser.blackDotsClearedPercent >= 95);
  assert.equal(afterLaser.tarnishWipedPercent, 0, 'Laser must not remove final brownish film');
  assert.equal(afterLaser.isComplete, false);

  // Step 5 (Last): Polish wipes the faint brownish film and brings metal to 100% mirror shine
  for (let pass = 0; pass < 6; pass++) {
    applyToolAtGridPoint(grid, 'cloth', 4, 4, 8, 2);
  }
  const finalProgress = computeRestorationProgress(grid);
  assert.ok(finalProgress.tarnishWipedPercent >= 93);
  assert.ok(finalProgress.polishPercent >= 90);
  assert.equal(finalProgress.isComplete, true);
  assert.equal(finalProgress.percent, 100);
});

test('finalizeGridToComplete sets all active cells to gleaming state', () => {
  const mask = new Uint8Array([1, 0, 1, 1]);
  const grid = createRestorationGrid(2, 2, mask);
  finalizeGridToComplete(grid);

  const progress = computeRestorationProgress(grid);
  assert.equal(progress.percent, 100);
  assert.equal(progress.polishPercent, 100);
  assert.equal(progress.blackDotsClearedPercent, 100);
  assert.equal(progress.isComplete, true);
  // Inactive cell stays untouched
  assert.equal(grid.polish[1], 0);
});

test('formatDuration formats seconds as M:SS', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(9), '0:09');
  assert.equal(formatDuration(75), '1:15');
});

test('non-uniform initial corrosion starts strictly at 0% restored', () => {
  const mask = new Uint8Array([1, 1, 1, 1]);
  const initialCrust = new Float32Array([1, 0, 1, 0]);
  const grid = createRestorationGrid(2, 2, mask, initialCrust);
  const progress = computeRestorationProgress(grid);
  assert.equal(progress.percent, 0);
  assert.equal(progress.crustClearedPercent, 0);
});

test('syncGridCellFromAlphas isolates updates strictly to modified cells including black dots', () => {
  const mask = new Uint8Array([1, 1, 1, 1]);
  const grid = createRestorationGrid(2, 2, mask);

  // Fully restore ONLY cell 3 (bottom-right corner), leaving cells 0,1,2 untouched
  syncGridCellFromAlphas(grid, 3, 0, 230, 255, 0, 220, 0, 200, 255, 0, 240);

  assert.equal(grid.crust[0], 1);
  assert.equal(grid.crust[1], 1);
  assert.equal(grid.crust[2], 1);
  assert.equal(grid.crust[3], 0);
  assert.equal(grid.blackDots[3], 0);
  assert.equal(grid.blackDots[0], 1);
  assert.equal(grid.polish[3], 1);
  assert.equal(grid.polish[0], 0);

  const progress = computeRestorationProgress(grid);
  assert.equal(progress.percent, 25);
  assert.equal(progress.blackDotsClearedPercent, 25);
});

test('computeScrapColorFromTotals matches cleaned pixel color shades', () => {
  // Dark umber dry crust pixels (approx 70, 32, 18)
  const dry = computeScrapColorFromTotals(70 * 10, 32 * 10, 18 * 10, 10);
  assert.equal(dry.color, 'rgb(70, 32, 18)');
  assert.equal(dry.edgeColor, 'rgb(106, 58, 33)');
  assert.equal(dry.midRgba, 'rgba(70, 32, 18, 0.42)');
  assert.equal(dry.outerRgba, 'rgba(70, 32, 18, 0)');

  // Warm lemon-softened ochre pixels (approx 168, 114, 62)
  const soft = computeScrapColorFromTotals(168 * 5, 114 * 5, 62 * 5, 5);
  assert.equal(soft.color, 'rgb(168, 114, 62)');
  assert.equal(soft.midRgba, 'rgba(168, 114, 62, 0.42)');
  assert.equal(soft.outerRgba, 'rgba(168, 114, 62, 0)');

  // Clamping check via varyRgbString
  assert.equal(varyRgbString(250, 10, 5, 20), 'rgb(255, 24, 14)');
  assert.equal(varyRgbString(5, 5, 5, -20), 'rgb(0, 0, 0)');
});

test('computeLinearWasteRgb preserves exact sRGB-to-Linear ratios without pale washout', () => {
  // Dark crust (46, 22, 11): linearizing prevents gamma bleaching back into ~92, 64, 44 tan
  const darkCrust = computeLinearWasteRgb(46, 22, 11);
  assert.ok(Math.abs(darkCrust.r - srgbByteToLinearComponent(46)) < 1e-6);
  assert.ok(darkCrust.r > 0.024 && darkCrust.r < 0.032, `Expected dark linear R, got ${darkCrust.r}`);
  assert.ok(darkCrust.g < 0.009 && darkCrust.b < 0.005);

  // Terracotta orange medium rust (196, 86, 32): stays deep burnt orange instead of sandy beige
  const rust = computeLinearWasteRgb(196, 86, 32);
  assert.ok(rust.r > 0.52 && rust.r < 0.58);
  assert.ok(rust.g > 0.09 && rust.g < 0.105);
  assert.ok(rust.b > 0.014 && rust.b < 0.018);
  assert.ok(rust.r / rust.g > 5.2, 'Warm red-to-green saturation ratio must be preserved');
});

test('consumeScrapMass keeps waste density proportional and yields zero on clean areas', () => {
  assert.deepEqual(consumeScrapMass(0, 200, 3), { count: 0, remainder: 0 });
  assert.deepEqual(consumeScrapMass(140, 200, 3), { count: 0, remainder: 140 });
  assert.deepEqual(consumeScrapMass(450, 200, 3), { count: 2, remainder: 50 });
  // Burst cap prevents excessive single-frame spike while draining excess backlog
  assert.deepEqual(consumeScrapMass(1250, 200, 3), { count: 3, remainder: 50 });
});

test('getSoundtrackTargetVolume balances soundtrack volume per phase and mute state', () => {
  assert.equal(getSoundtrackTargetVolume('playing', false), 0.26);
  assert.equal(getSoundtrackTargetVolume('paused', false), 0.11);
  assert.equal(getSoundtrackTargetVolume('title', false), 0.18);
  assert.equal(getSoundtrackTargetVolume('victory', false), 0.22);
  assert.equal(getSoundtrackTargetVolume('playing', true), 0);
});

test('computeCompletionFlightState lifts, rotates, shrinks, and moves item into top pile', () => {
  const start = computeCompletionFlightState(0.1, 720, 489, 744, 102, 0.165);
  assert.equal(start.phase, 'gleam');
  assert.equal(start.centerX, 720);
  assert.equal(start.centerY, 489);
  assert.equal(start.scale, 1);
  assert.equal(start.rotationRad, 0);
  assert.equal(start.boardShadowAlpha, 1);
  assert.equal(start.isComplete, false);

  const lifted = computeCompletionFlightState(0.95, 720, 489, 744, 102, 0.165);
  assert.equal(lifted.phase, 'lift');
  assert.ok(lifted.centerY < 489, 'Item should come up toward viewer/top during lift');
  assert.ok(lifted.scale > 1.05, 'Item should swell slightly as it rises off board');
  assert.ok(lifted.rotationRad > 0.4, 'Item should begin rotating as it lifts');
  assert.equal(lifted.boardShadowAlpha, 0);

  const flying = computeCompletionFlightState(1.65, 720, 489, 744, 102, 0.165);
  assert.equal(flying.phase, 'fly');
  assert.ok(flying.centerY < lifted.centerY && flying.centerY > 102);
  assert.ok(flying.scale < 1 && flying.scale > 0.165);
  assert.ok(flying.rotationRad > lifted.rotationRad);

  const settled = computeCompletionFlightState(
    COMPLETION_ANIM_DURATION_SEC,
    720,
    489,
    744,
    102,
    0.165,
  );
  assert.equal(settled.phase, 'settled');
  assert.ok(Math.abs(settled.centerX - 744) < 0.01);
  assert.ok(Math.abs(settled.centerY - 102) < 0.01);
  assert.ok(Math.abs(settled.scale - 0.165) < 0.001);
  assert.equal(settled.clipToTray, true);
  assert.equal(settled.isComplete, true);
});

test('laser eliminates exposed black dots after crust and rust clear while leaving brownish tarnish for polish', () => {
  const mask = makeSolidMask(4, 4);
  const grid = createRestorationGrid(4, 4, mask);
  // While crust & medium rust remain thick, laser does not clear pit dots cleanly
  const blockedRes = applyToolAtGridPoint(grid, 'laser', 2, 2, 3, 1);
  assert.equal(blockedRes.blackDotsRemoved, 0);
  assert.equal(grid.blackDots[5], 1);

  // Simulate crust & rust cleared, leaving full brownish tarnish (pre-Polish)
  grid.crust.fill(0);
  grid.mediumRust.fill(0);

  const laserPass = applyToolAtGridPoint(grid, 'laser', 2, 2, 3, 1);
  assert.ok(laserPass.blackDotsRemoved > 0, 'Laser clears exposed black dots even before Polish');
  assert.equal(laserPass.tarnishRemoved, 0, 'Laser leaves brownish film untouched for Polish');
  assert.equal(laserPass.polishAdded, 0);
  assert.equal(grid.tarnish[5], 1);
  assert.equal(grid.polish[5], 0);
});

test('computeWasteEvaporationVisual pops, shimmers mid-rise, shrinks, and dissolves to zero', () => {
  const start = computeWasteEvaporationVisual(0);
  assert.equal(start.scaleFactor, 1);
  assert.equal(start.alphaFactor, 1);
  assert.equal(start.shimmerIntensity, 0);

  const pop = computeWasteEvaporationVisual(0.15);
  assert.ok(pop.scaleFactor > 1.05);
  assert.equal(pop.alphaFactor, 1);

  const mid = computeWasteEvaporationVisual(0.55);
  assert.ok(mid.shimmerIntensity > 0.75);
  assert.ok(mid.alphaFactor > 0.4 && mid.alphaFactor < 0.95);
  assert.ok(mid.scaleFactor < pop.scaleFactor);

  const end = computeWasteEvaporationVisual(1);
  assert.equal(end.alphaFactor, 0);
  assert.ok(end.scaleFactor <= 0.16);
});

test('stepTurnControl and applyOutsideDragDelta turn smoothly in 3D via arrows and mouse', () => {
  const turn = createTurnControlState(0, 0);
  const movingRight = stepTurnControl(turn, 1, 0.05);
  assert.equal(movingRight, true);
  assert.ok(turn.targetYaw > 0 && turn.yaw > 0);

  const yawAfterRight = turn.yaw;
  stepTurnControl(turn, -1, 0.08);
  assert.ok(turn.targetYaw < yawAfterRight);

  // Dragging outside clamps vertical tilt while rotating horizontal yaw freely 360+
  applyOutsideDragDelta(turn, 150, 5000, 0.01);
  assert.equal(turn.targetPitch, TURN_MAX_PITCH);
  applyOutsideDragDelta(turn, -300, -9000, 0.01);
  assert.equal(turn.targetPitch, TURN_MIN_PITCH);
});

test('uvToCanvasPixel flips V correctly and isTriangleFrontHemisphere separates front vs back', () => {
  const topLeft = uvToCanvasPixel(0, 1, 1024, 1024);
  assert.deepEqual(topLeft, { x: 0, y: 0 });

  const bottomRight = uvToCanvasPixel(1, 0, 1024, 1024);
  assert.deepEqual(bottomRight, { x: 1023, y: 1023 });

  const frontHalf = uvToCanvasPixel(0.5, 0.75, 1024, 1024);
  assert.deepEqual(frontHalf, { x: 512, y: 256 });

  assert.equal(isTriangleFrontHemisphere(-0.1, 0.9), true);
  assert.equal(isTriangleFrontHemisphere(0.1, -0.9), false);
  assert.equal(isTriangleFrontHemisphere(-0.2, 0.01), false);
  assert.equal(isTriangleFrontHemisphere(0.2, -0.01), true);
});

test('computeOutwardSafeAxis keeps grazing surface normals biased toward camera hemisphere', () => {
  const toCamera = { x: 0, y: 0.55, z: 0.835 };
  // Side-edge grazing normal (-1, 0, -0.2) that would otherwise bury a tool inside the mesh
  const axis = computeOutwardSafeAxis({ x: -1, y: 0, z: -0.2 }, toCamera);
  const len = Math.hypot(axis.x, axis.y, axis.z);
  assert.ok(Math.abs(len - 1) < 0.001);
  const dotCam =
    (axis.x * toCamera.x + axis.y * toCamera.y + axis.z * toCamera.z) /
    Math.hypot(toCamera.x, toCamera.y, toCamera.z);
  assert.ok(dotCam >= 0.44, `Expected outward axis toward camera, got dot=${dotCam}`);
});

test('shouldDropToolOnRelease triggers drop when released off-item or with no rust removed', () => {
  // Dragged off item while holding click, then released -> drops onto table
  assert.equal(shouldDropToolOnRelease(false, true, true), true);
  assert.equal(shouldDropToolOnRelease(false, false, true), true);
  // Clicked on clean spot / wrong tool (no rust removed) & released while touching -> drops onto table
  assert.equal(shouldDropToolOnRelease(true, false, true), true);
  // Actively removed rust and released right on the item -> stays hovered ready for next stroke
  assert.equal(shouldDropToolOnRelease(true, true, true), false);
  // Outside drag to rotate object (no tool contact) -> never drops ghost tool
  assert.equal(shouldDropToolOnRelease(false, false, false), false);
});

test('tool drop physics falls to table below, bounces once, and remains resting flush on the board', () => {
  const pose = getToolTableRestPose('razor');
  const drop = createToolDropPhysics(
    { x: 0.2, y: 1.05, z: 0.3 },
    { x: 0.3, y: 0.5, z: -0.4 },
    -0.265,
    { minX: -1.9, maxX: 1.9, minZ: -0.46, maxZ: 1.58 },
    'razor',
  );
  let sawBounce = false;
  let sawSettled = false;

  for (let i = 0; i < 120; i++) {
    const res = stepToolDropPhysics(drop, 0.05);
    if (res.justBounced) sawBounce = true;
    if (drop.settled) {
      sawSettled = true;
      assert.ok(Math.abs(drop.y - (-0.265 + pose.restYOffset)) < 0.001);
    }
    assert.equal(res.stillVisible, true);
  }

  assert.equal(sawBounce, true, 'Tool should bounce softly once on the cutting board');
  assert.equal(sawSettled, true, 'Tool should settle cleanly onto the cutting board');
  assert.equal(drop.active, true);
  assert.equal(drop.opacity, 1);
  assert.ok(Math.abs(drop.rz - pose.restRz) < 0.01);
});

test('createTableRestingToolState places any tool visibly on front-left of cutting board', () => {
  const restLaser = createTableRestingToolState(
    -0.265,
    { minX: -2.05, maxX: 2.05, minZ: -0.68, maxZ: 1.8 },
    'laser',
  );
  const pose = getToolTableRestPose('laser');
  assert.equal(restLaser.active, true);
  assert.equal(restLaser.settled, true);
  assert.equal(restLaser.opacity, 1);
  assert.ok(restLaser.x < 0 && restLaser.z > 0);
  assert.ok(Math.abs(restLaser.y - (-0.265 + pose.restYOffset)) < 0.001);
  assert.ok(Math.abs(restLaser.rz - pose.restRz) < 0.001);
});

test('easyZone edges, width, and inner portions have zero heavy crust/dots and clean in one pass while surfaces require full heavy cleaning', () => {
  const mask = makeSolidMask(4, 1);
  const easyZone = new Uint8Array([0, 1, 1, 0]);
  const grid = createRestorationGrid(
    4,
    1,
    mask,
    undefined,
    undefined,
    undefined,
    undefined,
    easyZone,
  );

  // Easy cells carry no heavy crust or stubborn black dots
  assert.equal(grid.crust[0], 1);
  assert.equal(grid.crust[1], 0);
  assert.equal(grid.blackDots[1], 0);

  // Single brush stroke cleans rust on the easy edge/width/inner cell while preserving faint brown tarnish until Polish
  const initialEasyTarnish = grid.tarnish[1];
  assert.ok(initialEasyTarnish > 0.3, 'Easy zone starts with faint brown tarnish');
  applyToolAtGridPoint(grid, 'brush', 1, 0, 1.5, 1);
  assert.ok(grid.mediumRust[1] < 0.05);
  assert.equal(grid.tarnish[1], initialEasyTarnish, 'Easy zone retains faint brown tarnish until Polish is used');
  assert.equal(grid.polish[1], 0);
  // Polish cleans easy-zone brown film and brings mirror shine in one pass
  applyToolAtGridPoint(grid, 'cloth', 1, 0, 1.5, 1);
  assert.ok(grid.tarnish[1] < 0.06);
  assert.ok(grid.polish[1] > 0.8);
  // Main surface cell (0) still has heavy crust requiring acid soak + scraper
  assert.ok(grid.crust[0] < 1 && grid.crust[0] > 0.75);
});

test('getContextualToolHint strictly reflects the selected tool and never names Razor Scraper while another tool is active', () => {
  const mask = makeSolidMask(4, 4);
  const grid = createRestorationGrid(4, 4, mask);
  const progress = computeRestorationProgress(grid);

  for (const tool of ['lemon', 'brush', 'cloth', 'laser'] as const) {
    const hint = getContextualToolHint(tool, progress);
    assert.ok(!hint.includes('Razor Scraper'), `Hint for ${tool} leaked Razor Scraper: ${hint}`);
  }
  const soakedProgress = { ...progress, dominantLayer: 'soften' as const };
  assert.equal(getContextualToolHint('lemon', progress), 'Lemon: soak dark crust first to soften it');
  assert.ok(getContextualToolHint('razor', soakedProgress).startsWith('Scraper:'));
});

test('evaluateWrongToolFeedback detects mismatched layers and recommends the right tool', () => {
  const dryCrust = { crust: 0.85, softened: 0.05, mediumRust: 0.9, tarnish: 1, blackDots: 1 };
  const razorOnDry = evaluateWrongToolFeedback('razor', dryCrust);
  assert.equal(razorOnDry.isWrongTool, true);
  assert.equal(razorOnDry.recommendedTool, 'lemon');
  assert.equal(razorOnDry.message, 'Soften with Lemon first');

  const softCrust = { crust: 0.78, softened: 0.8, mediumRust: 0.9, tarnish: 1, blackDots: 1 };
  const brushOnSoft = evaluateWrongToolFeedback('brush', softCrust);
  assert.equal(brushOnSoft.isWrongTool, true);
  assert.equal(brushOnSoft.recommendedTool, 'razor');
  assert.equal(brushOnSoft.message, 'Try the Scraper');

  const dotsAndTarnish = { crust: 0, softened: 0, mediumRust: 0, tarnish: 0.85, blackDots: 0.85 };
  const laserOnDots = evaluateWrongToolFeedback('laser', dotsAndTarnish);
  assert.equal(laserOnDots.isWrongTool, false, 'Laser is valid when blackDots remain before Polish');

  const clothOnDots = evaluateWrongToolFeedback('cloth', dotsAndTarnish);
  assert.equal(clothOnDots.isWrongTool, true);
  assert.equal(clothOnDots.recommendedTool, 'laser');

  const tarnishOnly = { crust: 0, softened: 0, mediumRust: 0, tarnish: 0.85, blackDots: 0 };
  const laserOnTarnishOnly = evaluateWrongToolFeedback('laser', tarnishOnly);
  assert.equal(laserOnTarnishOnly.isWrongTool, true);
  assert.equal(laserOnTarnishOnly.recommendedTool, 'cloth');
});

test('two-sided progress tracks Side 1 and Side 2 separately and triggers Turn it over at >=90%', () => {
  const mask = makeSolidMask(4, 4); // top 2 rows = Side 1, bottom 2 rows = Side 2
  const grid = createRestorationGrid(4, 4, mask);

  // Fully clean Side 1 only (rows 0..1)
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 4; x++) {
      const i = y * 4 + x;
      grid.crust[i] = 0;
      grid.mediumRust[i] = 0;
      grid.tarnish[i] = 0;
      grid.blackDots[i] = 0;
      grid.polish[i] = 1;
    }
  }

  const prog = computeRestorationProgress(grid);
  assert.equal(prog.side1Percent, 100);
  assert.equal(prog.side2Percent, 0);
  assert.equal(prog.isComplete, false);
  assert.equal(shouldShowTurnOverHint(1, prog.side1Percent, prog.side2Percent, prog.isComplete), true);
  assert.equal(shouldShowTurnOverHint(2, prog.side1Percent, prog.side2Percent, prog.isComplete), false);
});

test('wrong-layer strokes retain 15-25% effect and easeProgressValue steps smoothly', () => {
  const mask = makeSolidMask(2, 2);
  const grid = createRestorationGrid(2, 2, mask);
  const brushOnDry = applyToolAtGridPoint(grid, 'brush', 1, 1, 2, 1);
  assert.ok(brushOnDry.crustRemoved > 0.1, 'Brush should gently chip unsoftened crust instead of dead stroke');

  const nextVal = easeProgressValue(10, 35, 0.05);
  assert.ok(nextVal > 10 && nextVal < 35);
  assert.equal(easeProgressValue(92, 100, 0.05), 100);
});

test('all tools except laser use half visual scale (0.5) and proportional board rest offsets', () => {
  for (const tool of ['lemon', 'razor', 'brush', 'cloth'] as const) {
    assert.equal(getToolVisualScale(tool), 0.5);
  }
  assert.equal(getToolVisualScale('laser'), 1);

  assert.equal(getToolTableRestPose('laser').restYOffset, 0.055);
  assert.ok(getToolTableRestPose('lemon').restYOffset < 0.05);
  assert.ok(getToolTableRestPose('razor').restYOffset < 0.025);
  assert.ok(getToolTableRestPose('brush').restYOffset < 0.02);
  assert.ok(getToolTableRestPose('cloth').restYOffset < 0.015);
});

test('3D item-to-table collider stops rotated wrench and bell from penetrating below the board or table', () => {
  const bounds: TableColliderBounds = {
    boardTopY: -0.265,
    boardMinX: -2.19,
    boardMaxX: 2.19,
    boardMinZ: -0.72,
    boardMaxZ: 1.84,
    counterTopY: -0.5,
    curbTopY: -0.04,
    curbMaxZ: -1.61,
    clearance: 0.015,
  };

  // Elongated wrench extremities (1.65 handle length along X)
  const wrenchPts = [
    { x: -1.54, y: -0.52, z: 0.1 },
    { x: -1.54, y: 0.54, z: -0.1 },
    { x: 1.65, y: -0.15, z: 0.1 },
    { x: 1.65, y: 0.15, z: -0.1 },
  ];

  // At yaw=90deg (Math.PI/2), tilting pitch=0.78 would plunge handle deep below boardTopY without collider
  const unguarded = computeHeroMinClearance(wrenchPts, 0, 0.56, 0.16, -0.18 + 0.78, Math.PI / 2, bounds);
  assert.ok(unguarded.minWorldY < bounds.boardTopY, 'Sanity check: unguarded rotation dips inside board');

  const resolvedWrench = resolveHeroTableCollision(wrenchPts, 0, 0.56, 0.16, -0.18, Math.PI / 2, 0.78, bounds);
  assert.equal(resolvedWrench.colliding, true);
  assert.ok(resolvedWrench.safePitch < 0.78, 'Collider should clamp pitch before hitting table');
  assert.ok(resolvedWrench.minWorldY >= bounds.boardTopY + bounds.clearance - 0.001);

  // Bell skirt rim extremities (0.95 radius at y = -0.96)
  const bellPts = [
    { x: 0.95, y: -0.96, z: 0 },
    { x: -0.95, y: -0.96, z: 0 },
    { x: 0, y: -0.96, z: 0.95 },
    { x: 0, y: -0.96, z: -0.95 },
    { x: 0, y: 1.03, z: 0 },
  ];
  const resolvedBell = resolveHeroTableCollision(bellPts, 0, 0.94, 0.16, 0.06, 0.2, 0.75, bounds);
  assert.equal(resolvedBell.colliding, true);
  assert.ok(resolvedBell.minWorldY >= bounds.boardTopY + bounds.clearance - 0.001);
});

test('computeMinDistSqToPolyline computes exact squared distance for continuous capsule strokes', () => {
  // Single point fallback
  assert.equal(computeMinDistSqToPolyline(13, 14, [{ x: 10, y: 10 }]), 25);

  // Midpoint on horizontal segment (distance 0 on line, 9 at 3px offset)
  const seg = [
    { x: 0, y: 10 },
    { x: 20, y: 10 },
  ];
  assert.equal(computeMinDistSqToPolyline(10, 10, seg), 0);
  assert.equal(computeMinDistSqToPolyline(10, 13, seg), 9);

  // Clamped beyond segment endpoints
  assert.equal(computeMinDistSqToPolyline(-4, 13, seg), 25);
  assert.equal(computeMinDistSqToPolyline(23, 14, seg), 25);

  // Multi-segment L-shaped polyline picks nearest segment cleanly
  const lShape = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 20, y: 20 },
  ];
  assert.equal(computeMinDistSqToPolyline(18, 12, lShape), 4);
  assert.equal(computeMinDistSqToPolyline(8, 2, lShape), 4);
});

test('findNearestProjectedPoint2D and buildInwardEdgeProbePoints keep held tools controllable off-item', () => {
  const wrenchEdgePoints = [
    { x: -0.4, y: 0.08 },
    { x: 0.0, y: 0.08 },
    { x: 0.4, y: 0.08 },
    { x: 0.0, y: -0.08 },
  ];

  // Cursor drifted above the right end of the wrench handle -> clamps to right top edge (0.4, 0.08)
  const rightHit = findNearestProjectedPoint2D(wrenchEdgePoints, 0.42, 0.55);
  assert.ok(rightHit);
  assert.deepEqual(rightHit.point, { x: 0.4, y: 0.08 });

  // Cursor sweeps left while still above the item -> tracks smoothly to middle top edge (0.0, 0.08)
  const midHit = findNearestProjectedPoint2D(wrenchEdgePoints, 0.02, 0.55);
  assert.ok(midHit);
  assert.deepEqual(midHit.point, { x: 0.0, y: 0.08 });

  // Inward probes move progressively from edge silhouette point toward interior center plus orthogonal fallbacks
  const probes = buildInwardEdgeProbePoints({ x: 0.4, y: 0.08 }, { x: 0, y: 0 });
  assert.deepEqual(probes[0], { x: 0.4, y: 0.08 });
  assert.ok(probes[1].x < 0.4 && probes[1].y < 0.08);
  assert.ok(probes.length >= 9);
});

test('computeToolAudioProfile keeps every tool sound identical across rusted and shiny metallic surfaces', () => {
  for (const tool of ['lemon', 'razor', 'brush', 'laser', 'cloth'] as const) {
    const onRust: SurfaceAudioState = {
      tool,
      isDown: true,
      speedPxPerSec: 260,
      surfaceContact: 0.9,
      rustRatio: 1,
      shineRatio: 0,
      resistanceRatio: 0.9,
      activeRemoval: 0.85,
    };
    const onShinyMetal: SurfaceAudioState = {
      tool,
      isDown: true,
      speedPxPerSec: 260,
      surfaceContact: 0.9,
      rustRatio: 0,
      shineRatio: 1,
      resistanceRatio: 0,
      activeRemoval: 0,
    };
    const rustProfile = computeToolAudioProfile(onRust);
    const shinyProfile = computeToolAudioProfile(onShinyMetal);
    assert.ok(rustProfile !== null);
    assert.deepEqual(rustProfile, shinyProfile, `${tool} sound profile must not change on shiny metal`);
  }
});

test('RELICS defines 10 sequential restoration levels from Wrench to Bench Vise', () => {
  assert.equal(RELICS.length, 10);
  assert.deepEqual(
    RELICS.map((r) => [r.level, r.id]),
    [
      [1, 'wrench'],
      [2, 'handpump'],
      [3, 'bolt'],
      [4, 'bell'],
      [5, 'bicycle'],
      [6, 'padlock'],
      [7, 'saw'],
      [8, 'gearbox'],
      [9, 'lantern'],
      [10, 'vise'],
    ],
  );
  for (const r of RELICS) {
    if (r.level <= 5) assert.equal(r.difficulty, 'Standard');
    else assert.notEqual(r.difficulty, 'Standard');
  }
});

test('getToolHaloRadiusPx uses halved 0.36 outer circle scale for all tools and keeps probes sorted nearest-first within halo radius', () => {
  for (const spec of TOOLS) {
    const r = getToolHaloRadiusPx(spec.id);
    assert.ok(Math.abs(r - spec.radiusPx * 0.36) < 0.001, `${spec.id} halo radius should be 0.36 * radiusPx`);
    const probes = buildDottedCircleProbePoints(100, 100, r, { x: 112, y: 100 });
    assert.ok(probes.length > 0 && probes.length <= 22);
    let prevDist = -1;
    for (const p of probes) {
      const dist = Math.hypot(p.x - 100, p.y - 100);
      assert.ok(dist <= r + 0.01, `probe (${p.x}, ${p.y}) exceeded halo radius ${r}`);
      assert.ok(dist + 0.01 >= prevDist, 'probes must be sorted nearest-first for early exit');
      prevDist = dist;
    }
  }
});

test('mergeAtlasDirtyRects keeps distant seam patches separate while merging compact overlapping ones', () => {
  const rects: { x0: number; y0: number; x1: number; y1: number }[] = [];
  mergeAtlasDirtyRects(rects, { x0: 100, y0: 100, x1: 200, y1: 200 });
  mergeAtlasDirtyRects(rects, { x0: 140, y0: 120, x1: 230, y1: 210 });
  assert.equal(rects.length, 1);
  assert.deepEqual(rects[0], { x0: 100, y0: 100, x1: 230, y1: 210 });

  // Distant side-bevel seam rect should stay separate instead of expanding over 800px of clean atlas
  mergeAtlasDirtyRects(rects, { x0: 880, y0: 100, x1: 980, y1: 200 });
  assert.equal(rects.length, 2);
});

test('downsampleStrokeSamples caps bursts while keeping first and latest cursor points', () => {
  const seq = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const capped = downsampleStrokeSamples(seq, 4);
  assert.equal(capped.length, 4);
  assert.equal(capped[0], 1);
  assert.equal(capped[capped.length - 1], 10);
});

test('Level 1 tool recommendation waits 3 seconds of active cleaning after using the recommended tool', () => {
  const dirtyProgress = {
    percent: 10,
    rawPercent: 10,
    side1Percent: 15,
    side2Percent: 0,
    dominantLayer: 'crust' as const,
    crustClearedPercent: 12,
    rustBrushedPercent: 5,
    tarnishWipedPercent: 0,
    blackDotsClearedPercent: 0,
    polishPercent: 0,
    soakedPercent: 40,
    isComplete: false,
  };

  let state = createLevel1TeachState('lemon');
  assert.equal(state.requiresThreeSecCleaning, true);
  assert.equal(canTriggerLevel1WrongToolRecommendation(state), false);

  // Idle frames do not advance cleaning time
  let step = stepLevel1ToolCleaning(state, 4000, false, dirtyProgress);
  state = step.state;
  assert.equal(state.cleaningMs, 0);
  assert.equal(step.triggeredRecommendation, null);

  // Cleaning < 3000ms does not trigger next fade animation yet
  step = stepLevel1ToolCleaning(state, 2600, true, dirtyProgress);
  state = step.state;
  assert.equal(step.triggeredRecommendation, null);
  assert.equal(canTriggerLevel1WrongToolRecommendation(state), false);

  // Reaching 3000ms triggers Scraper ('razor') and completes Lemon step
  step = stepLevel1ToolCleaning(state, 450, true, dirtyProgress);
  state = step.state;
  assert.equal(step.triggeredRecommendation, 'razor');
  assert.equal(step.completedTool, 'lemon');
  assert.equal(state.activeRecommendedTool, 'razor');
  assert.equal(state.reportedCompleted, true);

  // Selecting the recommended tool ('razor') resets cleaning timer & enforces 3s cleaning
  state = onLevel1ToolSelected(state, 'razor');
  assert.equal(state.activeTool, 'razor');
  assert.equal(state.activeRecommendedTool, null);
  assert.equal(state.requiresThreeSecCleaning, true);
  assert.equal(state.cleaningMs, 0);
  assert.equal(state.reportedCompleted, false);
  assert.equal(canTriggerLevel1WrongToolRecommendation(state), false);

  // Intermittent cleaning with Razor (<3000ms total) keeps Brush gated
  step = stepLevel1ToolCleaning(state, 1500, true, dirtyProgress);
  state = step.state;
  assert.equal(step.triggeredRecommendation, null);
  step = stepLevel1ToolCleaning(state, 1400, true, dirtyProgress);
  state = step.state;
  assert.equal(step.triggeredRecommendation, null);
  assert.equal(canTriggerLevel1WrongToolRecommendation(state), false);

  // Crossing 3000ms total cleaning with Razor triggers Brush ('brush')
  step = stepLevel1ToolCleaning(state, 200, true, dirtyProgress);
  state = step.state;
  assert.equal(step.triggeredRecommendation, 'brush');
  assert.equal(step.completedTool, 'razor');

  // Using Brush -> Laser -> Cloth follows remaining layers after 3s each
  state = onLevel1ToolSelected(state, 'brush');
  step = stepLevel1ToolCleaning(state, LEVEL1_RECOMMEND_CLEAN_MS, true, {
    ...dirtyProgress,
    crustClearedPercent: 95,
    rustBrushedPercent: 94,
  });
  assert.equal(step.triggeredRecommendation, 'laser');
  assert.equal(step.completedTool, 'brush');

  state = onLevel1ToolSelected(step.state, 'laser');
  step = stepLevel1ToolCleaning(state, LEVEL1_RECOMMEND_CLEAN_MS, true, {
    ...dirtyProgress,
    crustClearedPercent: 96,
    rustBrushedPercent: 96,
    blackDotsClearedPercent: 95,
  });
  assert.equal(step.triggeredRecommendation, 'cloth');
  assert.equal(step.completedTool, 'laser');

  // Switching to a NON-recommended tool allows immediate wrong-layer recommendation
  let offScript = createLevel1TeachState('lemon');
  offScript = onLevel1ToolSelected(offScript, 'cloth');
  assert.equal(offScript.requiresThreeSecCleaning, false);
  assert.equal(canTriggerLevel1WrongToolRecommendation(offScript), true);
  offScript = recordLevel1RecommendedTool(offScript, 'lemon');
  assert.equal(offScript.activeRecommendedTool, 'lemon');
  assert.equal(offScript.reportedCompleted, false);

  // Complete object suppresses recommendations
  assert.equal(
    getNextLevel1ToolRecommendation('laser', { ...dirtyProgress, isComplete: true }),
    null,
  );
});

test('clampAtlasBoundsToHemisphere prevents front strokes from bleeding into the back half and vice versa', () => {
  // Stroke near bottom edge of Front hemisphere (y < 512) must clamp y1 <= 512
  const frontClamp = clampAtlasBoundsToHemisphere(440, 560, 485, 1024);
  assert.deepEqual(frontClamp, { y0: 440, y1: 512 });

  // Stroke near top edge of Back hemisphere (y >= 512) must clamp y0 >= 512
  const backClamp = clampAtlasBoundsToHemisphere(470, 595, 530, 1024);
  assert.deepEqual(backClamp, { y0: 512, y1: 595 });
});

test('resolveStrokePartGroupId and shouldContinueAtlasStrokeSegment isolate distinct islands and air gaps', () => {
  const size = 128;
  const owner = new Uint8Array(size * size);

  // Island 1 upper jaw: y in [16..34], x in [10..60]
  for (let y = 16; y <= 34; y++) {
    for (let x = 10; x <= 60; x++) {
      owner[y * size + x] = 1;
    }
  }
  // Empty jaw air gap at y in [35..49] -> owner === 0
  // Island 1 lower jaw: y in [50..68], x in [10..60]
  for (let y = 50; y <= 68; y++) {
    for (let x = 10; x <= 60; x++) {
      owner[y * size + x] = 1;
    }
  }
  // Distinct part island 2: y in [16..34], x in [72..100]
  for (let y = 16; y <= 34; y++) {
    for (let x = 72; x <= 100; x++) {
      owner[y * size + x] = 2;
    }
  }

  // Group ID resolves cleanly even 1px outside border
  assert.equal(resolveStrokePartGroupId(owner, size, [{ x: 30, y: 24 }]), 1);
  assert.equal(resolveStrokePartGroupId(owner, size, [{ x: 9, y: 24 }]), 1);
  assert.equal(resolveStrokePartGroupId(owner, size, [{ x: 82, y: 24 }]), 2);

  // Smooth stroke along same solid island stays continuous
  assert.equal(
    shouldContinueAtlasStrokeSegment({ x: 20, y: 24 }, { x: 48, y: 24 }, 1, 1, size, owner),
    true,
  );

  // Crossing empty air gap (upper jaw -> lower jaw, distance 32 < 72) breaks segment cleanly
  assert.equal(
    shouldContinueAtlasStrokeSegment({ x: 30, y: 28 }, { x: 30, y: 60 }, 1, 1, size, owner),
    false,
  );

  // Crossing between distinct part islands breaks segment cleanly
  assert.equal(
    shouldContinueAtlasStrokeSegment({ x: 56, y: 24 }, { x: 76, y: 24 }, 1, 2, size, owner),
    false,
  );

  // Crossing front/back hemisphere boundary breaks segment cleanly
  assert.equal(
    shouldContinueAtlasStrokeSegment({ x: 30, y: 60 }, { x: 30, y: 68 }, 1, 1, size, owner),
    false,
  );
});

test('Levels 6-10 difficulty configs ramp corrosion density, slow tool erosion, and tighten completion thresholds', () => {
  const std = getRelicDifficultyConfig('wrench');
  const lvl6 = getRelicDifficultyConfig('padlock');
  const lvl7 = getRelicDifficultyConfig('saw');
  const lvl8 = getRelicDifficultyConfig('gearbox');
  const lvl9 = getRelicDifficultyConfig('lantern');
  const lvl10 = getRelicDifficultyConfig('vise');

  // First 5 levels are tuned easier/faster while Levels 6-10 ramp difficulty monotonically
  assert.ok(std.wearScale >= 1.15 && std.lemonScale >= 1.15);
  assert.ok(std.completionThreshold < 95 && std.dotCount <= 280);
  assert.ok(lvl6.wearScale < std.wearScale && lvl6.wearScale > lvl7.wearScale);
  assert.ok(lvl7.wearScale > lvl8.wearScale && lvl8.wearScale > lvl9.wearScale);
  assert.ok(lvl9.wearScale > lvl10.wearScale && lvl10.wearScale > 0.3);
  assert.ok(lvl10.dotCount >= 650 && lvl6.dotCount > std.dotCount);
  assert.ok(lvl10.crustThresholdOffset < lvl6.crustThresholdOffset);
  assert.ok(lvl10.completionThreshold > lvl6.completionThreshold);

  // Compare single-pass cleaning speed on identical grids: Master takes noticeably more work than Standard
  const mask = new Uint8Array(12 * 12).fill(1);
  const stdGrid = createRestorationGrid(12, 12, mask);
  const hardGrid = createRestorationGrid(12, 12, mask);

  const stdSoak = applyToolAtGridPoint(stdGrid, 'lemon', 6, 6, 4, 1, std);
  const hardSoak = applyToolAtGridPoint(hardGrid, 'lemon', 6, 6, 4, 1, lvl10);
  assert.ok(hardSoak.acidApplied < stdSoak.acidApplied, 'Master level requires deeper soaking');

  const stdScrape = applyToolAtGridPoint(stdGrid, 'razor', 6, 6, 4, 1, std);
  const hardScrape = applyToolAtGridPoint(hardGrid, 'razor', 6, 6, 4, 1, lvl10);
  assert.ok(hardScrape.crustRemoved < stdScrape.crustRemoved, 'Master level peels slower per pass');

  // At 94% cleared, first 5 levels complete cleanly while Hard/Master require deeper cleanup
  const nearDoneMask = new Uint8Array(10 * 10).fill(1);
  const nearDoneGrid = createRestorationGrid(10, 10, nearDoneMask);
  for (let i = 0; i < 100; i++) {
    if (i < 94) {
      nearDoneGrid.crust[i] = 0;
      nearDoneGrid.mediumRust[i] = 0;
      nearDoneGrid.tarnish[i] = 0;
      nearDoneGrid.blackDots[i] = 0;
      nearDoneGrid.polish[i] = 1;
    }
  }
  const progStd = computeRestorationProgress(nearDoneGrid, std);
  const progHard = computeRestorationProgress(nearDoneGrid, lvl6);
  const progMaster = computeRestorationProgress(nearDoneGrid, lvl10);
  assert.equal(progStd.isComplete, true);
  assert.equal(progHard.isComplete, false);
  assert.equal(progMaster.isComplete, false);
});

test('getResponsiveHeroLayout enlarges hero items on desktop and mobile while scaled tilted collision stays above platter and board', () => {
  for (const relic of RELICS) {
    const desktop = getResponsiveHeroLayout(relic.id, 0.84, 1440, -0.18);
    const minDesktopScale = relic.id === 'bell' ? 1.05 : 1.15;
    assert.ok(desktop.scale >= minDesktopScale, `${relic.id} should scale appropriately on desktop`);
    assert.ok(desktop.centerYOffset > 0, `${relic.id} desktop scale should lift above stand`);
    assert.equal(desktop.rollZ, 0, `${relic.id} should keep rollZ 0 on desktop`);
    assert.equal(desktop.baseTiltX, -0.18, `${relic.id} should preserve default baseTiltX on desktop`);

    const mobile = getResponsiveHeroLayout(relic.id, 0.84, 390, -0.18);
    assert.ok(mobile.scale >= 0.75, `${relic.id} should keep playable mobile scale`);
    if (relic.id === 'wrench' || relic.id === 'bolt' || relic.id === 'saw') {
      assert.ok(Math.abs(mobile.rollZ) > 0.5, `${relic.id} tilts diagonally on portrait mobile for larger scraping size`);
      assert.ok(mobile.centerYOffset >= 0.14 && mobile.centerYOffset <= 0.24, `${relic.id} shifts fulcrum lower on mobile`);
      assert.equal(mobile.baseTiltX, -0.04, `${relic.id} keeps near-vertical rotary spin axis on mobile`);
    } else {
      assert.equal(mobile.rollZ, 0);
    }
  }

  const bounds: TableColliderBounds = {
    boardTopY: -0.265,
    boardMinX: -1.0,
    boardMaxX: 1.0,
    boardMinZ: -0.63,
    boardMaxZ: 1.31,
    platterTopY: -0.17,
    platterRadius: 0.74,
    platterCenterZ: 0.16,
    counterTopY: -0.5,
    curbTopY: -0.04,
    curbMaxZ: -1.61,
    clearance: 0.015,
  };

  // Tilted wrench collision math verifies free pitch above platter when rotated sideways on mobile
  const wrenchMobile = getResponsiveHeroLayout('wrench', 0.56, 390, -0.18);
  const wrenchPts = [
    { x: -1.54, y: -0.52, z: 0.1 },
    { x: -1.54, y: 0.54, z: -0.1 },
    { x: 1.65, y: -0.15, z: 0.1 },
    { x: 1.65, y: 0.15, z: -0.1 },
  ];
  const wrenchSidePitch = resolveHeroTableCollision(
    wrenchPts,
    0,
    0.56 + wrenchMobile.centerYOffset,
    0.16,
    wrenchMobile.baseTiltX,
    0.85,
    -0.25,
    bounds,
    wrenchMobile.scale,
    wrenchMobile.rollZ,
  );
  assert.ok(
    wrenchSidePitch.safePitch <= -0.18,
    `Tilted mobile wrench should allow smooth upward pitch rotation even when turned sideways (got ${wrenchSidePitch.safePitch})`,
  );
  assert.equal(
    wrenchSidePitch.colliding,
    false,
    'Tilted mobile wrench at pitch -0.25 should clear platter and board cleanly',
  );
  assert.ok(
    wrenchSidePitch.minWorldY >= bounds.boardTopY + bounds.clearance - 1e-4,
    'Tilted mobile wrench must remain safely above wooden board and platter collider',
  );

  // Tilted hand saw must sit cleanly above platter at rest without liftY detachment
  const sawMobile = getResponsiveHeroLayout('saw', 0.68, 390, -0.12);
  const sawPts = [
    { x: -1.48, y: -0.46, z: 0.05 },
    { x: 1.58, y: -0.47, z: 0.08 },
    { x: 1.58, y: 0.44, z: -0.08 },
  ];
  const sawRestCol = resolveHeroTableCollision(
    sawPts,
    0,
    0.68 + sawMobile.centerYOffset,
    0.16,
    sawMobile.baseTiltX,
    sawMobile.initialYaw,
    0,
    bounds,
    sawMobile.scale,
    sawMobile.rollZ,
  );
  assert.equal(sawRestCol.colliding, false, 'Mobile tilted saw at rest must clear turntable platter cleanly');

  const viseMobile = getResponsiveHeroLayout('vise', 0.78, 390, -0.04);
  assert.ok(viseMobile.centerYOffset < 0, 'Bench Vise shifts down cleanly onto pedestal cap');
  assert.ok(viseMobile.plinthLift > 0, 'Bench Vise plinth lifts cleanly to support base');

  const bikeMobile = getResponsiveHeroLayout('bicycle', 0.90, 390, -0.06);
  assert.ok(bikeMobile.plinthLift > 0, 'Bicycle stand lifts cleanly under bottom bracket when scaled on mobile');

  const padlockMobile = getResponsiveHeroLayout('padlock', 0.84, 390, -0.10);
  const padlockPts = [{ x: 0, y: -0.8, z: 0 }, { x: 0, y: 0.9, z: 0 }];
  const col = resolveHeroTableCollision(
    padlockPts,
    0,
    0.84 + padlockMobile.centerYOffset,
    0.16,
    padlockMobile.baseTiltX,
    padlockMobile.initialYaw,
    0,
    bounds,
    padlockMobile.scale,
    padlockMobile.rollZ,
  );
  assert.ok(
    col.minWorldY >= (bounds.platterTopY ?? bounds.boardTopY) + bounds.clearance - 1e-4,
    'Scaled mobile hero must remain safely above platter and boardTopY',
  );
});

test('getStandLayoutMetrics shrinks rotary fulcrum cleanly on mobile while preserving full desktop scale', () => {
  const desktop = getStandLayoutMetrics(1440);
  assert.equal(desktop.scaleXZ, 1);
  assert.equal(desktop.scaleY, 1);
  assert.equal(desktop.baseRadius, 0.74);
  assert.equal(desktop.platterLocalTopY, 0.095);

  const mobile = getStandLayoutMetrics(390);
  assert.ok(mobile.scaleXZ < 0.72 && mobile.scaleXZ > 0.5, 'mobile fulcrum width should shrink substantially');
  assert.ok(mobile.scaleY < 0.76 && mobile.scaleY > 0.5, 'mobile fulcrum platter height should shrink proportionally');
  assert.ok(mobile.baseRadius < desktop.baseRadius * 0.72, 'mobile platter collider radius must shrink with stand');
  assert.ok(mobile.platterLocalTopY < desktop.platterLocalTopY, 'mobile platter collider height must lower with stand');
});

test('single-pass computeRestorationProgress and finalizeGridToComplete respect sparse activeIndices', () => {
  const w = 10;
  const h = 10;
  const mask = new Uint8Array(w * h);
  // Activate 4 cells in Side 1 (y < 5) and 4 cells in Side 2 (y >= 5)
  for (const idx of [12, 13, 22, 23, 62, 63, 72, 73]) {
    mask[idx] = 1;
  }
  const grid = createRestorationGrid(w, h, mask);
  assert.equal(grid.activeCount, 8);
  assert.equal(grid.activeIndices.length, 8);
  assert.equal(grid.side1Indices.length, 4);
  assert.equal(grid.side2Indices.length, 4);

  const initial = computeRestorationProgress(grid);
  assert.equal(initial.percent, 0);
  assert.equal(initial.side1Percent, 0);
  assert.equal(initial.side2Percent, 0);

  // Clean only Side 1 completely
  for (const idx of [12, 13, 22, 23]) {
    grid.crust[idx] = 0;
    grid.mediumRust[idx] = 0;
    grid.tarnish[idx] = 0;
    grid.blackDots[idx] = 0;
    grid.polish[idx] = 1;
  }
  const halfDone = computeRestorationProgress(grid);
  assert.equal(halfDone.side1Percent, 100);
  assert.equal(halfDone.side2Percent, 0);
  assert.equal(halfDone.isComplete, false);
  assert.equal(halfDone.percent, 50);

  finalizeGridToComplete(grid);
  const finished = computeRestorationProgress(grid);
  assert.equal(finished.isComplete, true);
  assert.equal(finished.percent, 100);
  assert.equal(finished.side2Percent, 100);
  // Inactive background cells must remain untouched at 0
  assert.equal(grid.polish[0], 0);
});

test('stepToolDropPhysics snaps settled orientation once delta drops below rest threshold', () => {
  const drop = createTableRestingToolState(-0.265, { minX: -1.5, maxX: 1.5, minZ: -0.5, maxZ: 1.2 }, 'razor');
  drop.rx = 0.0002;
  drop.rz = drop.targetRz + 0.0002;
  const res = stepToolDropPhysics(drop, 0.016);
  assert.equal(res.stillVisible, true);
  assert.equal(res.justBounced, false);
  assert.equal(drop.rx, 0);
  assert.equal(drop.rz, drop.targetRz);
});

test('makeNoise2D power-of-2 bitmask wrapping and cellFlakeInto match reference semantics', async () => {
  const { makeNoise2D, cellFlake, cellFlakeInto } = await import('./objectTextures');
  const noise64 = makeNoise2D(1337, 64);
  for (const [x, y] of [
    [0.25, 0.75],
    [12.4, 37.9],
    [-5.3, 19.8],
    [63.99, -0.01],
  ]) {
    const v0 = noise64(x, y);
    const v1 = noise64(x - 64, y + 128);
    assert.ok(Math.abs(v0 - v1) < 1e-6, `Noise value should wrap identically at period 64 (${x}, ${y})`);
    assert.ok(v0 >= 0 && v0 <= 1);
  }

  const out = { f1: 0, edge: 0, cellVal: 0 };
  for (const [px, py] of [
    [1.23, 4.56],
    [-2.7, 9.1],
    [18.5, 18.5],
  ]) {
    const expected = cellFlake(px, py, 991);
    cellFlakeInto(px, py, 991, out);
    assert.equal(out.f1, expected.f1);
    assert.equal(out.edge, expected.edge);
    assert.equal(out.cellVal, expected.cellVal);
  }
});

test('handpump rotates steeply enough across all yaw angles to expose its lower base on desktop and mobile', () => {
  assert.ok(TURN_MIN_PITCH <= -1.75, 'Min pitch must allow >100deg backward tilt so bottom base faces camera');
  assert.equal(computeTurnPitchLift('handpump', 0), 0, 'Resting handpump sits flush on pedestal');
  assert.equal(computeTurnPitchLift('wrench', -1.5), 0, 'Cradled flat items keep zero pitch lift');

  const smMobile = getStandLayoutMetrics(390);
  const boundsDesktop: TableColliderBounds = {
    boardTopY: -0.265,
    boardMinX: -2.19,
    boardMaxX: 2.19,
    boardMinZ: -1.35,
    boardMaxZ: 1.84,
    platterTopY: -0.265 + 0.095,
    platterRadius: 0.74,
    platterCenterZ: 0.16,
    counterTopY: -0.5,
    curbTopY: -0.04,
    curbMaxZ: -1.61,
    clearance: 0.015,
  };
  const boundsMobile: TableColliderBounds = {
    ...boundsDesktop,
    boardMinX: -1.0,
    boardMaxX: 1.0,
    boardMinZ: -0.7,
    boardMaxZ: 1.2,
    platterTopY: -0.265 + smMobile.platterLocalTopY,
    platterRadius: smMobile.baseRadius,
  };
  const pumpPts = [
    { x: -0.72, y: -0.88, z: -0.34 },
    { x: 0.72, y: -0.88, z: -0.34 },
    { x: -0.72, y: -0.88, z: 0.34 },
    { x: 0.72, y: -0.88, z: 0.34 },
    { x: -0.70, y: 1.07, z: -0.12 },
    { x: 0.70, y: 1.07, z: 0.12 },
    { x: 0, y: -0.88, z: 0 },
    { x: 0, y: 1.07, z: 0 },
  ];

  for (const [vw, bounds] of [
    [1440, boundsDesktop],
    [390, boundsMobile],
  ] as const) {
    const layout = getResponsiveHeroLayout('handpump', 0.91, vw, 0.06);
    for (let yaw = 0; yaw < Math.PI * 2; yaw += Math.PI / 4) {
      for (const p of [-1.85, -1.55, -0.75, 0.45, 1.35]) {
        const cy = 0.91 + layout.centerYOffset + computeTurnPitchLift('handpump', p);
        const col = resolveHeroTableCollision(
          pumpPts,
          0,
          cy,
          0.16,
          layout.baseTiltX,
          yaw,
          p,
          bounds,
          layout.scale,
          layout.rollZ,
        );
        assert.equal(col.colliding, false, `Expected zero snag for handpump at vw=${vw}, yaw=${yaw.toFixed(2)}, p=${p}`);
      }
    }
  }
});

test('recordWetDirtyBounds keeps front and back wet bounds disjoint with extended fade lifetime', () => {
  const bounds: { frontRect: AtlasRect | null; backRect: AtlasRect | null } = {
    frontRect: null,
    backRect: null,
  };
  const readRects = () => ({ front: bounds.frontRect, back: bounds.backRect });

  recordWetDirtyBounds(bounds, 100, 120, 200, 220, 1024);
  recordWetDirtyBounds(bounds, 160, 150, 280, 260, 1024);
  assert.deepEqual(readRects().front, { x0: 100, y0: 120, x1: 280, y1: 260 });
  assert.equal(readRects().back, null);

  recordWetDirtyBounds(bounds, 120, 600, 220, 700, 1024);
  const after = readRects();
  assert.deepEqual(after.back, { x0: 120, y0: 600, x1: 220, y1: 700 });
  assert.ok(after.front !== null && after.back !== null);
  assert.ok(after.front.y1 <= 512 && after.back.y0 >= 512);

  // Extended hold + gentle evaporation duration (>= 10 seconds total)
  const totalSec = WET_HOLD_SEC + WET_FADE_INTERVAL_SEC * WET_FADE_MAX_STEPS;
  assert.ok(WET_HOLD_SEC >= 2.5);
  assert.ok(totalSec >= 10);
});

test('Level 4 bell scale is compact and computeHeroFulcrumWorldTransform stays attached across all 10 levels and rotations', () => {
  const bellDesktop = getResponsiveHeroLayout('bell', 0.94, 1440, 0.06);
  const bellMobile = getResponsiveHeroLayout('bell', 0.94, 390, 0.06);
  const pumpDesktop = getResponsiveHeroLayout('handpump', 0.91, 1440, 0.06);
  assert.ok(bellDesktop.scale >= 1.05 && bellDesktop.scale <= 1.12 && bellDesktop.scale < pumpDesktop.scale);
  assert.ok(bellMobile.scale >= 0.82 && bellMobile.scale < 0.92);

  for (const relic of RELICS) {
    const spec = getHeroFulcrumSpec(relic.id);
    for (const vw of [1440, 390]) {
      const layout = getResponsiveHeroLayout(relic.id, 0.86, vw, -0.08);
      for (const yaw of [0, 1.05, Math.PI, 4.9]) {
        for (const pitch of [-1.2, -0.35, 0, 0.55]) {
          const heroPos = {
            x: 0,
            y: 0.86 + layout.centerYOffset + computeTurnPitchLift(relic.id, pitch),
            z: 0.16,
          };
          const rx = layout.baseTiltX + pitch;
          const ry = yaw;
          const rz = layout.rollZ;

          const xf = computeHeroFulcrumWorldTransform(
            relic.id,
            heroPos,
            layout.scale,
            rx,
            ry,
            rz,
            0.85,
          );

          // Independently transform spec.anchorLocal via Three.js 'XYZ' matrix order (Rz -> Ry -> Rx)
          const lx = spec.anchorLocal.x * layout.scale;
          const ly = spec.anchorLocal.y * layout.scale;
          const lz = spec.anchorLocal.z * layout.scale;
          const x0 = lx * Math.cos(rz) - ly * Math.sin(rz);
          const y0 = lx * Math.sin(rz) + ly * Math.cos(rz);
          const expectedX = heroPos.x + x0 * Math.cos(ry) + lz * Math.sin(ry);
          const z1 = -x0 * Math.sin(ry) + lz * Math.cos(ry);
          const expectedY = heroPos.y + y0 * Math.cos(rx) - z1 * Math.sin(rx);
          const expectedZ = heroPos.z + y0 * Math.sin(rx) + z1 * Math.cos(rx);

          const gap = Math.hypot(
            xf.mountPos.x - expectedX,
            xf.mountPos.y - expectedY,
            xf.mountPos.z - expectedZ,
          );
          assert.ok(gap < 1e-6, `${relic.id} fulcrum gap must be 0 during rotation (got ${gap})`);
          assert.equal(xf.mountRot.x, rx);
          assert.equal(xf.mountRot.y, ry);
          assert.equal(xf.mountRot.z, rz);
          const knuckleDist = Math.hypot(
            xf.knucklePos.x - xf.mountPos.x,
            xf.knucklePos.y - xf.mountPos.y,
            xf.knucklePos.z - xf.mountPos.z,
          );
          assert.ok(Math.abs(knuckleDist - spec.mountThickness * 0.85) < 1e-6);
        }
      }
    }
  }
});




