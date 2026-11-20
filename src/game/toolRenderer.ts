import type { ToolId } from './types';

export interface ToolVisualState {
  x: number;
  y: number;
  tiltAngle: number;
  pressAmount: number; // 0..1
  shakeX: number;
  shakeY: number;
  visible: boolean;
  radiusPx?: number;
}

/**
 * Renders the active hand tool directly at the pointer with contact shadows,
 * squash/stretch on press, drag-direction tilt, and tactile hardware details.
 */
export function renderActiveTool(
  ctx: CanvasRenderingContext2D,
  tool: ToolId,
  state: ToolVisualState,
): void {
  if (!state.visible) return;

  const hoverLift = (1 - state.pressAmount) * 9;
  const shadowScale = 1 + hoverLift * 0.018;
  const shadowAlpha = 0.28 - hoverLift * 0.012;

  const drawX = state.x + state.shakeX;
  const drawY = state.y + state.shakeY - hoverLift;

  // 0. Subtle local contact boundary ring so player sees exact affected area
  if (state.radiusPx) {
    ctx.save();
    if (tool === 'laser') {
      ctx.strokeStyle =
        state.pressAmount > 0.2
          ? 'rgba(255, 130, 82, 0.65)'
          : 'rgba(255, 130, 82, 0.38)';
    } else {
      ctx.strokeStyle =
        state.pressAmount > 0.2
          ? 'rgba(255, 248, 232, 0.34)'
          : 'rgba(255, 248, 232, 0.22)';
    }
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(state.x, state.y, state.radiusPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 1. Contact shadow beneath tool on workbench/object
  ctx.save();
  ctx.translate(state.x + 6 + hoverLift * 0.7, state.y + 8 + hoverLift * 0.9);
  ctx.rotate(state.tiltAngle);
  ctx.scale(shadowScale, shadowScale * 0.75);
  ctx.fillStyle = `rgba(22, 12, 6, ${Math.max(0.08, shadowAlpha)})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, 26, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 1.5 Active laser scan glow right at (state.x, state.y) beneath the wand nozzle
  if (tool === 'laser' && state.pressAmount > 0.15) {
    const r = state.radiusPx ?? 26;
    const scanY = Math.sin(performance.now() * 0.048) * (r * 0.55);
    const scanX = Math.cos(performance.now() * 0.032) * (r * 0.22);
    ctx.save();
    ctx.translate(state.x, state.y);
    const beamGlow = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 0.95);
    beamGlow.addColorStop(0, 'rgba(255, 140, 72, 0.42)');
    beamGlow.addColorStop(0.55, 'rgba(224, 77, 45, 0.18)');
    beamGlow.addColorStop(1, 'rgba(224, 77, 45, 0)');
    ctx.fillStyle = beamGlow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
    ctx.fill();

    // Crisp oscillating fiber-laser scan line across target spot
    ctx.strokeStyle = 'rgba(255, 195, 120, 0.88)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.65 + scanX * 0.4, scanY);
    ctx.lineTo(r * 0.65 + scanX * 0.4, scanY);
    ctx.stroke();

    ctx.strokeStyle = '#FFFDF2';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(-r * 0.52 + scanX * 0.4, scanY);
    ctx.lineTo(r * 0.52 + scanX * 0.4, scanY);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Render tool body with press squash/stretch & tilt
  ctx.save();
  ctx.translate(drawX, drawY);
  ctx.rotate(state.tiltAngle);

  const squash = 1 + state.pressAmount * 0.07;
  const stretch = 1 - state.pressAmount * 0.06;
  ctx.scale(squash, stretch);

  if (tool === 'lemon') {
    drawLemonWedge(ctx, state.pressAmount);
  } else if (tool === 'razor') {
    drawRazorScraper(ctx);
  } else if (tool === 'brush') {
    drawWireBrush(ctx, state.pressAmount);
  } else if (tool === 'cloth') {
    drawPolishingCloth(ctx, state.pressAmount);
  } else if (tool === 'laser') {
    drawLaserWand(ctx, state.pressAmount);
  }

  ctx.restore();
}

function drawLemonWedge(
  ctx: CanvasRenderingContext2D,
  pressAmount: number,
): void {
  // Position lemon half slightly above-right so squeeze point lands right on (0,0)
  ctx.translate(14, -14);
  ctx.rotate(-0.42);

  // Outer bright citrus rind
  ctx.fillStyle = '#E5B21A';
  ctx.strokeStyle = '#9C7308';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, 26, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner white pith ring
  ctx.fillStyle = '#FAF2D8';
  ctx.beginPath();
  ctx.ellipse(0, 0, 21.5, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Juicy golden segments
  ctx.fillStyle = '#F7CF46';
  for (let i = 0; i < 8; i++) {
    const a0 = (i * Math.PI) / 4 + 0.08;
    const a1 = ((i + 1) * Math.PI) / 4 - 0.08;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 18, a0, a1);
    ctx.closePath();
    ctx.fill();
  }

  // Glossy juice highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.ellipse(-5, -5, 6, 3.2, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // Hanging golden droplet at squeeze tip when pressing
  if (pressAmount > 0.15) {
    ctx.fillStyle = 'rgba(248, 208, 60, 0.88)';
    ctx.beginPath();
    ctx.arc(-20, 14, 3.2 + pressAmount * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawRazorScraper(ctx: CanvasRenderingContext2D): void {
  // Blade tip lands right at (0, 0) for surgical peeling precision!
  ctx.rotate(-0.55);

  // Steel razor blade edge pointing toward (0,0)
  const bladeGrad = ctx.createLinearGradient(-4, -14, 18, 14);
  bladeGrad.addColorStop(0, '#EEF3F7');
  bladeGrad.addColorStop(0.5, '#B7C2CC');
  bladeGrad.addColorStop(1, '#798591');
  ctx.fillStyle = bladeGrad;
  ctx.strokeStyle = '#3B444D';
  ctx.lineWidth = 1.2;

  ctx.beginPath();
  ctx.moveTo(-2, -16);
  ctx.lineTo(18, -13);
  ctx.lineTo(18, 13);
  ctx.lineTo(-2, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Razor beveled cutting edge highlight right at x = -2..2
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(-1.5, -15, 2.5, 30);

  // Brass clamp collar
  const brassGrad = ctx.createLinearGradient(16, -15, 26, 15);
  brassGrad.addColorStop(0, '#E8C574');
  brassGrad.addColorStop(0.5, '#C4953B');
  brassGrad.addColorStop(1, '#84601E');
  ctx.fillStyle = brassGrad;
  ctx.beginPath();
  ctx.roundRect(16, -15, 11, 30, 2);
  ctx.fill();

  // Warm walnut ergonomic scraper handle
  const woodGrad = ctx.createLinearGradient(26, -11, 88, 11);
  woodGrad.addColorStop(0, '#8D542E');
  woodGrad.addColorStop(0.5, '#6C3D1F');
  woodGrad.addColorStop(1, '#4C2812');
  ctx.fillStyle = woodGrad;
  ctx.strokeStyle = '#331B0C';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(26, -10, 62, 20, [3, 10, 10, 3]);
  ctx.fill();
  ctx.stroke();

  // Brass rivets on wooden handle
  ctx.fillStyle = '#DFBA66';
  for (const rx of [42, 66]) {
    ctx.beginPath();
    ctx.arc(rx, 0, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWireBrush(
  ctx: CanvasRenderingContext2D,
  pressAmount: number,
): void {
  ctx.translate(6, -10);
  ctx.rotate(-0.42);

  // Dense brass/steel wire bristle tufts at contact face
  const splay = pressAmount * 2.5;
  for (let i = -5; i <= 5; i++) {
    const bx = i * 3.2;
    ctx.strokeStyle = i % 2 === 0 ? '#D4A556' : '#8A6732';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(bx, 2);
    ctx.lineTo(bx + (i * splay) * 0.18, 13 + pressAmount * 1.5);
    ctx.stroke();
  }

  // Hardwood brush block
  const blockGrad = ctx.createLinearGradient(-22, -10, 56, 4);
  blockGrad.addColorStop(0, '#A86F40');
  blockGrad.addColorStop(0.6, '#7E4D28');
  blockGrad.addColorStop(1, '#583318');
  ctx.fillStyle = blockGrad;
  ctx.strokeStyle = '#3A200E';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(-22, -10, 44, 14, 4);
  ctx.fill();
  ctx.stroke();

  // Swept handle neck
  ctx.beginPath();
  ctx.roundRect(18, -8, 54, 11, 5);
  ctx.fill();
  ctx.stroke();
}

function drawPolishingCloth(
  ctx: CanvasRenderingContext2D,
  pressAmount: number,
): void {
  ctx.rotate(-0.22);
  const spread = 1 + pressAmount * 0.08;
  ctx.scale(spread, spread);

  // Folded cream-linen shop cloth
  const clothGrad = ctx.createLinearGradient(-28, -22, 28, 22);
  clothGrad.addColorStop(0, '#FBF6EC');
  clothGrad.addColorStop(0.55, '#EAE0CE');
  clothGrad.addColorStop(1, '#CBBBA2');
  ctx.fillStyle = clothGrad;
  ctx.strokeStyle = '#9D8B73';
  ctx.lineWidth = 1.3;

  ctx.beginPath();
  ctx.moveTo(-24, -14);
  ctx.quadraticCurveTo(0, -24, 24, -12);
  ctx.quadraticCurveTo(30, 4, 22, 18);
  ctx.quadraticCurveTo(0, 24, -22, 16);
  ctx.quadraticCurveTo(-30, 2, -24, -14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Soft fabric fold creases
  ctx.strokeStyle = 'rgba(138, 118, 92, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-14, -8);
  ctx.quadraticCurveTo(2, -2, 16, -6);
  ctx.moveTo(-16, 4);
  ctx.quadraticCurveTo(0, 10, 14, 5);
  ctx.stroke();

  // Damp polishing balm tint spot in center
  ctx.fillStyle = 'rgba(210, 182, 130, 0.24)';
  ctx.beginPath();
  ctx.ellipse(2, 2, 10, 7, 0.3, 0, Math.PI * 2);
  ctx.fill();
}

function drawLaserWand(
  ctx: CanvasRenderingContext2D,
  pressAmount: number,
): void {
  // Position emitter nozzle just above-right of (0,0) so beam shoots cleanly onto target spot
  ctx.translate(22, -22);
  ctx.rotate(-0.72);

  // Active laser cone beam from nozzle (-28, 0) toward target (0,0 in pre-translated coords)
  if (pressAmount > 0.15) {
    const beamGrad = ctx.createLinearGradient(-30, 0, 0, 0);
    beamGrad.addColorStop(0, 'rgba(255, 110, 56, 0.25)');
    beamGrad.addColorStop(1, 'rgba(255, 224, 150, 0.85)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(0, -2.5);
    ctx.lineTo(-28, -9);
    ctx.lineTo(-28, 9);
    ctx.lineTo(0, 2.5);
    ctx.closePath();
    ctx.fill();
  }

  // Copper focusing nozzle tip
  const nozzleGrad = ctx.createLinearGradient(0, -8, 14, 8);
  nozzleGrad.addColorStop(0, '#E8A878');
  nozzleGrad.addColorStop(0.5, '#C46C3B');
  nozzleGrad.addColorStop(1, '#75391B');
  ctx.fillStyle = nozzleGrad;
  ctx.strokeStyle = '#33190B';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -6.5);
  ctx.lineTo(14, -9.5);
  ctx.lineTo(14, 9.5);
  ctx.lineTo(0, 6.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing lens aperture
  ctx.fillStyle = pressAmount > 0.15 ? '#FFF3D1' : '#D94D2B';
  ctx.beginPath();
  ctx.ellipse(0, 0, 2.4, 5.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Brass heat-sink fins collar
  const brassGrad = ctx.createLinearGradient(14, -11, 30, 11);
  brassGrad.addColorStop(0, '#E9CA80');
  brassGrad.addColorStop(0.5, '#C2933D');
  brassGrad.addColorStop(1, '#7E5C1E');
  ctx.fillStyle = brassGrad;
  ctx.beginPath();
  ctx.roundRect(14, -10.5, 16, 21, 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(48, 32, 10, 0.5)';
  ctx.lineWidth = 1.1;
  for (const fx of [18, 22, 26]) {
    ctx.beginPath();
    ctx.moveTo(fx, -10);
    ctx.lineTo(fx, 10);
    ctx.stroke();
  }

  // Anodized slate-gunmetal cylindrical laser body
  const bodyGrad = ctx.createLinearGradient(30, -10, 92, 10);
  bodyGrad.addColorStop(0, '#5A626B');
  bodyGrad.addColorStop(0.45, '#373D44');
  bodyGrad.addColorStop(1, '#202429');
  ctx.fillStyle = bodyGrad;
  ctx.strokeStyle = '#15181C';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.roundRect(30, -9.5, 62, 19, [2, 8, 8, 2]);
  ctx.fill();
  ctx.stroke();

  // Active status LED & brass trigger button on wand barrel
  ctx.fillStyle = pressAmount > 0.15 ? '#FF6E42' : '#45C486';
  ctx.beginPath();
  ctx.arc(42, -3.5, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#D9B15F';
  ctx.beginPath();
  ctx.roundRect(50, -11.5, 12, 3, 1.5);
  ctx.fill();
}
