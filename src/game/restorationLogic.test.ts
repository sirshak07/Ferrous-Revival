import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOutsideDragDelta,
  applyToolAtGridPoint,
  COMPLETION_ANIM_DURATION_SEC,
  computeCompletionFlightState,
  computeOutwardSafeAxis,
  computeRestorationProgress,
  computeScrapColorFromTotals,
  computeWasteEvaporationVisual,
  consumeScrapMass,
  createRestorationGrid,
  createTableRestingToolState,
  createToolDropPhysics,
  createTurnControlState,
  easeProgressValue,
  evaluateWrongToolFeedback,
  finalizeGridToComplete,
  formatDuration,
  getContextualToolHint,
  getSoundtrackTargetVolume,
  getToolTableRestPose,
  interpolateStrokePoints,
  isTriangleFrontHemisphere,
  shouldDropToolOnRelease,
  shouldShowTurnOverHint,
  stepToolDropPhysics,
  stepTurnControl,
  syncGridCellFromAlphas,
  TURN_MAX_PITCH,
  TURN_MIN_PITCH,
  uvToCanvasPixel,
  varyRgbString,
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

test('lemon soak softens dark crust and accelerates razor peeling', () => {
  const mask = makeSolidMask(10, 10);
  const dryGrid = createRestorationGrid(10, 10, mask);
  const soakedGrid = createRestorationGrid(10, 10, mask);

  // Soak center of soakedGrid first
  const soakRes = applyToolAtGridPoint(soakedGrid, 'lemon', 5, 5, 3, 1.5);
  assert.ok(soakRes.acidApplied > 0);

  // Scrape both with the same razor pass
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
});

test('5-stage restoration progresses cleanly from 0% to 100% with laser finishing', () => {
  const mask = makeSolidMask(8, 8);
  const grid = createRestorationGrid(8, 8, mask);

  const initial = computeRestorationProgress(grid);
  assert.equal(initial.percent, 0);
  assert.equal(initial.isComplete, false);

  // Apply full 5-tool sequence across the entire small grid
  for (let pass = 0; pass < 4; pass++) {
    applyToolAtGridPoint(grid, 'lemon', 4, 4, 8, 2);
  }
  for (let pass = 0; pass < 4; pass++) {
    applyToolAtGridPoint(grid, 'razor', 4, 4, 8, 2);
  }
  const afterRazor = computeRestorationProgress(grid);
  assert.ok(afterRazor.crustClearedPercent >= 95);
  assert.ok(afterRazor.percent >= 25);

  for (let pass = 0; pass < 5; pass++) {
    applyToolAtGridPoint(grid, 'brush', 4, 4, 8, 2);
  }
  const afterBrush = computeRestorationProgress(grid);
  assert.ok(afterBrush.rustBrushedPercent >= 95);
  assert.ok(afterBrush.percent > afterRazor.percent);

  for (let pass = 0; pass < 6; pass++) {
    applyToolAtGridPoint(grid, 'cloth', 4, 4, 8, 2);
  }
  const afterCloth = computeRestorationProgress(grid);
  assert.ok(afterCloth.tarnishWipedPercent >= 93);
  assert.equal(afterCloth.blackDotsClearedPercent, 0);
  assert.equal(afterCloth.isComplete, false);

  // Final pass: Laser eliminates the stubborn black dots at the end
  for (let pass = 0; pass < 3; pass++) {
    applyToolAtGridPoint(grid, 'laser', 4, 4, 8, 2);
  }
  const finalProgress = computeRestorationProgress(grid);
  assert.ok(finalProgress.blackDotsClearedPercent >= 95);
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

  // Warm lemon-softened ochre pixels (approx 168, 114, 62)
  const soft = computeScrapColorFromTotals(168 * 5, 114 * 5, 62 * 5, 5);
  assert.equal(soft.color, 'rgb(168, 114, 62)');

  // Clamping check via varyRgbString
  assert.equal(varyRgbString(250, 10, 5, 20), 'rgb(255, 24, 14)');
  assert.equal(varyRgbString(5, 5, 5, -20), 'rgb(0, 0, 0)');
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

test('laser only eliminates exposed black dots and never clears tarnish or adds polish', () => {
  const mask = makeSolidMask(4, 4);
  const grid = createRestorationGrid(4, 4, mask);
  // Simulate crust & rust cleared, leaving full tarnish (unpolished)
  grid.crust.fill(0);
  grid.mediumRust.fill(0);

  const beforePolishedRes = applyToolAtGridPoint(grid, 'laser', 2, 2, 3, 1);
  assert.equal(beforePolishedRes.tarnishRemoved, 0);
  assert.equal(beforePolishedRes.polishAdded, 0);
  assert.equal(beforePolishedRes.blackDotsRemoved, 0);
  assert.equal(grid.tarnish[5], 1);
  assert.equal(grid.polish[5], 0);
  assert.equal(grid.blackDots[5], 1);

  // Once Polish clears tarnish below threshold, Laser clears blackDots without altering polish or tarnish
  grid.tarnish.fill(0.25);
  grid.polish.fill(0.5);
  const afterPolishedRes = applyToolAtGridPoint(grid, 'laser', 2, 2, 3, 1);
  assert.ok(afterPolishedRes.blackDotsRemoved > 0);
  assert.equal(afterPolishedRes.tarnishRemoved, 0);
  assert.equal(afterPolishedRes.polishAdded, 0);
  assert.equal(grid.tarnish[5], 0.25);
  assert.equal(grid.polish[5], 0.5);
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

  // Single brush stroke cleans the easy edge/width/inner cell while leaving unsoaked surface crust resistant
  applyToolAtGridPoint(grid, 'brush', 1, 0, 1.5, 1);
  assert.ok(grid.mediumRust[1] < 0.05);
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

  const tarnishOnly = { crust: 0, softened: 0, mediumRust: 0, tarnish: 0.85, blackDots: 1 };
  const laserOnTarnish = evaluateWrongToolFeedback('laser', tarnishOnly);
  assert.equal(laserOnTarnish.isWrongTool, true);
  assert.equal(laserOnTarnish.recommendedTool, 'cloth');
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



