import * as THREE from 'three';
import { createCanvas } from './objectTextures';
import {
  computeOutwardSafeAxis,
  getToolVisualScale,
  type ToolDropPhysicsState,
} from './restorationLogic';
import type { ToolId } from './types';

export interface ToolRig3D {
  root: THREE.Group;
  groups: Record<ToolId, THREE.Group>;
  laserBeam: THREE.Mesh;
  updateVisual: (opts: {
    tool: ToolId;
    visible: boolean;
    stuck?: boolean;
    dropState?: ToolDropPhysicsState | null;
    worldHitPos: THREE.Vector3;
    worldNormal: THREE.Vector3;
    cameraPos: THREE.Vector3;
    surfaceClearance: number;
    pressAmount: number;
    tiltAngle: number;
    shakeX: number;
    shakeY: number;
    dtSec?: number;
  }) => boolean;
  dispose: () => void;
}

const _upAxis = new THREE.Vector3(0, 1, 0);
const _outAxis = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _alignQuat = new THREE.Quaternion();
const _tiltQuat = new THREE.Quaternion();
const _tiltEuler = new THREE.Euler();
const _targetPos = new THREE.Vector3();

function createLemonFaceTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const cx = size * 0.5;

  ctx.fillStyle = '#E5B21A';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#FAF2D8';
  ctx.beginPath();
  ctx.arc(cx, cx, size * 0.44, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F7CF46';
  for (let i = 0; i < 8; i++) {
    const a0 = (i * Math.PI) / 4 + 0.08;
    const a1 = ((i + 1) * Math.PI) / 4 - 0.08;
    ctx.beginPath();
    ctx.moveTo(cx, cx);
    ctx.arc(cx, cx, size * 0.37, a0, a1);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLemonRindTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#E8B519';
  ctx.fillRect(0, 0, size, size);
  // Subtle organic citrus oil pores across the rind dome
  for (let y = 4; y < size; y += 6) {
    for (let x = 4; x < size; x += 6) {
      const jitterX = Math.sin(y * 1.7 + x * 0.3) * 1.8;
      const jitterY = Math.cos(x * 1.5 + y * 0.4) * 1.8;
      ctx.fillStyle = (x + y) % 12 === 0 ? 'rgba(182, 126, 6, 0.34)' : 'rgba(255, 232, 118, 0.25)';
      ctx.beginPath();
      ctx.arc(x + jitterX, y + jitterY, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds 3D physical tool models where EVERY geometry vertex lies strictly at local y >= +0.008
 * above the contact origin (0,0,0), so when aligned to the surface normal + footprint clearance
 * no blade corner, handle, bristle, or cloth can ever pierce inside curved 3D metal.
 */
export function buildThreeToolRig(enableShadows: boolean): ToolRig3D {
  const root = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const toolMaterials: THREE.MeshStandardMaterial[] = [];

  const registerShadow = (grp: THREE.Group) => {
    grp.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = enableShadows;
      }
    });
  };

  // Shared materials (transparent enabled smoothly so released tools can dissolve softly on table)
  const makeMat = (params: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial({
      ...params,
      transparent: true,
      opacity: 1,
    });
    toolMaterials.push(m);
    disposables.push(m);
    return m;
  };

  const steelMat = makeMat({
    color: 0xdce4ec,
    roughness: 0.2,
    metalness: 0.94,
  });
  const brassMat = makeMat({
    color: 0xd9af54,
    roughness: 0.26,
    metalness: 0.9,
  });
  const walnutMat = makeMat({
    color: 0x714122,
    roughness: 0.64,
    metalness: 0.05,
  });
  const copperMat = makeMat({
    color: 0xc46c3b,
    roughness: 0.3,
    metalness: 0.86,
  });
  const darkMetalMat = makeMat({
    color: 0x353b42,
    roughness: 0.38,
    metalness: 0.8,
  });

  // 1. Lemon Half (textured yellow rind dome + juicy segmented pulp face + citrus stem/leaf crown)
  const lemonGroup = new THREE.Group();
  const lemonPivot = new THREE.Group();
  const lemonFaceTex = createLemonFaceTexture();
  const lemonRindTex = createLemonRindTexture();
  disposables.push(lemonFaceTex, lemonRindTex);

  const rindGeo = new THREE.SphereGeometry(
    0.205,
    24,
    18,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.52,
  );
  const rindMat = makeMat({
    map: lemonRindTex,
    roughness: 0.54,
    metalness: 0.02,
  });
  const rindMesh = new THREE.Mesh(rindGeo, rindMat);
  rindMesh.position.y = 0.026;
  lemonPivot.add(rindMesh);

  // Subtle lemon nipple apex on top of dome for instant silhouette recognition
  const tipGeo = new THREE.SphereGeometry(0.048, 12, 10);
  tipGeo.scale(1.1, 0.72, 1.1);
  const tipMesh = new THREE.Mesh(tipGeo, rindMat);
  tipMesh.position.y = 0.228;
  lemonPivot.add(tipMesh);

  const leafGeo = new THREE.SphereGeometry(0.045, 10, 8);
  leafGeo.scale(1.4, 0.22, 0.62);
  const leafMat = makeMat({
    color: 0x4b7f32,
    roughness: 0.62,
    metalness: 0.02,
  });
  const leafMesh = new THREE.Mesh(leafGeo, leafMat);
  leafMesh.position.set(0.055, 0.236, 0.02);
  leafMesh.rotation.set(0.2, 0.4, -0.35);
  lemonPivot.add(leafMesh);

  const pulpGeo = new THREE.CircleGeometry(0.202, 26);
  pulpGeo.rotateX(Math.PI / 2);
  const pulpMat = makeMat({
    map: lemonFaceTex,
    roughness: 0.22,
    metalness: 0.02,
  });
  const pulpMesh = new THREE.Mesh(pulpGeo, pulpMat);
  pulpMesh.position.y = 0.022;
  lemonPivot.add(pulpMesh);
  lemonPivot.rotation.set(0.08, 0, 0.12);
  lemonPivot.position.y = 0.03;
  lemonGroup.add(lemonPivot);
  disposables.push(rindGeo, tipGeo, leafGeo, pulpGeo);
  registerShadow(lemonGroup);

  // 2. Razor Scraper (honed wide blade + bevel edge + brass clamp + turned wood handle)
  const razorGroup = new THREE.Group();
  const bladeGeo = new THREE.BoxGeometry(0.22, 0.015, 0.32);
  const bladeMesh = new THREE.Mesh(bladeGeo, steelMat);
  bladeMesh.position.set(0.095, 0.046, 0);
  bladeMesh.rotation.z = 0.24;
  razorGroup.add(bladeMesh);

  const clampGeo = new THREE.BoxGeometry(0.10, 0.040, 0.33);
  const clampMesh = new THREE.Mesh(clampGeo, brassMat);
  clampMesh.position.set(0.22, 0.088, 0);
  clampMesh.rotation.z = 0.26;
  razorGroup.add(clampMesh);

  const handleGeo = new THREE.CylinderGeometry(0.054, 0.066, 0.56, 16);
  handleGeo.rotateZ(Math.PI / 2);
  const handleMesh = new THREE.Mesh(handleGeo, walnutMat);
  handleMesh.position.set(0.52, 0.20, 0);
  handleMesh.rotation.z = 0.34;
  razorGroup.add(handleMesh);

  razorGroup.rotation.y = -0.32;
  disposables.push(bladeGeo, clampGeo, handleGeo);
  registerShadow(razorGroup);

  // 3. Wire Brush (sculpted hardwood shoe block + curved handle + 3x7 rows of visible brass wire bristle tufts)
  const brushGroup = new THREE.Group();
  const bristleMat = makeMat({
    color: 0xd49d42,
    roughness: 0.42,
    metalness: 0.84,
  });
  const tuftGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.096, 6);
  const cols = 7;
  const rows = 3;
  const tuftInst = new THREE.InstancedMesh(tuftGeo, bristleMat, cols * rows);
  const tDummy = new THREE.Object3D();
  let tIdx = 0;
  for (let r = 0; r < rows; r++) {
    const zOff = (r - 1) * 0.052;
    for (let c = 0; c < cols; c++) {
      const xOff = -0.11 + c * 0.044;
      tDummy.position.set(xOff, 0.062, zOff);
      // Slight realistic outward splay on perimeter wire bristle tufts
      tDummy.rotation.set(zOff * 1.4, 0, -xOff * 0.65);
      tDummy.updateMatrix();
      tuftInst.setMatrixAt(tIdx++, tDummy.matrix);
    }
  }
  tuftInst.instanceMatrix.needsUpdate = true;
  tuftInst.castShadow = enableShadows;
  brushGroup.add(tuftInst);

  const blockGeo = new THREE.BoxGeometry(0.36, 0.066, 0.19);
  const blockMesh = new THREE.Mesh(blockGeo, walnutMat);
  blockMesh.position.set(0.03, 0.138, 0);
  brushGroup.add(blockMesh);

  const neckGeo = new THREE.CylinderGeometry(0.040, 0.048, 0.50, 14);
  neckGeo.rotateZ(Math.PI / 2);
  const neckMesh = new THREE.Mesh(neckGeo, walnutMat);
  neckMesh.position.set(0.42, 0.215, 0);
  neckMesh.rotation.z = 0.28;
  brushGroup.add(neckMesh);

  brushGroup.rotation.y = -0.28;
  disposables.push(tuftGeo, blockGeo, neckGeo);
  registerShadow(brushGroup);

  // 4. Buffing Pad (quilted round stitched chamois buffing pad + suede palm strap)
  const clothGroup = new THREE.Group();
  const padBaseGeo = new THREE.CylinderGeometry(0.22, 0.24, 0.088, 28);
  padBaseGeo.scale(1.12, 1.0, 0.94);
  const clothMat = makeMat({
    color: 0xf6eee2,
    roughness: 0.9,
    metalness: 0.02,
  });
  const padMesh = new THREE.Mesh(padBaseGeo, clothMat);
  padMesh.position.set(0, 0.058, 0);
  clothGroup.add(padMesh);

  const crownGeo = new THREE.SphereGeometry(0.23, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
  crownGeo.scale(1.12, 0.42, 0.94);
  const crownMesh = new THREE.Mesh(crownGeo, clothMat);
  crownMesh.position.set(0, 0.092, 0);
  clothGroup.add(crownMesh);

  const trimBandGeo = new THREE.TorusGeometry(0.225, 0.018, 8, 28);
  trimBandGeo.rotateX(Math.PI / 2);
  trimBandGeo.scale(1.12, 1.0, 0.94);
  const suedeMat = makeMat({
    color: 0xba8b57,
    roughness: 0.78,
    metalness: 0.04,
  });
  const trimBand = new THREE.Mesh(trimBandGeo, suedeMat);
  trimBand.position.set(0, 0.095, 0);
  clothGroup.add(trimBand);

  const strapGeo = new THREE.TorusGeometry(0.135, 0.022, 8, 20, Math.PI);
  const strapMesh = new THREE.Mesh(strapGeo, suedeMat);
  strapMesh.position.set(0, 0.165, 0);
  clothGroup.add(strapMesh);

  clothGroup.rotation.y = -0.2;
  disposables.push(padBaseGeo, crownGeo, trimBandGeo, strapGeo);
  registerShadow(clothGroup);

  // 5. Laser Pen (sleek tapered pen barrel + ribbed brass grip + copper emitter tip + glowing emitter crystal orb + beam)
  const laserGroup = new THREE.Group();
  const tipOrbGeo = new THREE.SphereGeometry(0.036, 14, 12);
  const tipOrbMat = new THREE.MeshStandardMaterial({
    color: 0xff6b2b,
    emissive: 0xff4c1a,
    emissiveIntensity: 2.1,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 1,
  });
  toolMaterials.push(tipOrbMat);
  disposables.push(tipOrbMat);
  const tipOrb = new THREE.Mesh(tipOrbGeo, tipOrbMat);
  tipOrb.position.set(0.175, 0.195, 0);
  laserGroup.add(tipOrb);

  const nozzleGeo = new THREE.CylinderGeometry(0.028, 0.056, 0.15, 16);
  nozzleGeo.rotateZ(Math.PI / 2);
  const nozzleMesh = new THREE.Mesh(nozzleGeo, copperMat);
  nozzleMesh.position.set(0.24, 0.228, 0);
  nozzleMesh.rotation.z = 0.44;
  laserGroup.add(nozzleMesh);

  const finGeo = new THREE.CylinderGeometry(0.064, 0.064, 0.12, 16);
  finGeo.rotateZ(Math.PI / 2);
  const finMesh = new THREE.Mesh(finGeo, brassMat);
  finMesh.position.set(0.355, 0.282, 0);
  finMesh.rotation.z = 0.44;
  laserGroup.add(finMesh);

  const barrelGeo = new THREE.CylinderGeometry(0.058, 0.052, 0.54, 16);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrelMesh = new THREE.Mesh(barrelGeo, darkMetalMat);
  barrelMesh.position.set(0.64, 0.415, 0);
  barrelMesh.rotation.z = 0.44;
  laserGroup.add(barrelMesh);

  // Machined tail cap + indicator band
  const capGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.06, 14);
  capGeo.rotateZ(Math.PI / 2);
  const capMesh = new THREE.Mesh(capGeo, steelMat);
  capMesh.position.set(0.89, 0.535, 0);
  capMesh.rotation.z = 0.44;
  laserGroup.add(capMesh);

  // Active laser emitter beam cone reaching down from glowing lens orb toward surface point
  const beamGeo = new THREE.ConeGeometry(0.062, 0.24, 14, 1, true);
  beamGeo.rotateZ(-Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xff7b33,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const laserBeam = new THREE.Mesh(beamGeo, beamMat);
  laserBeam.position.set(0.095, 0.12, 0);
  laserBeam.rotation.z = 0.44;
  laserBeam.visible = false;
  laserGroup.add(laserBeam);

  laserGroup.rotation.y = -0.34;
  disposables.push(tipOrbGeo, nozzleGeo, finGeo, barrelGeo, capGeo, beamGeo, beamMat);
  registerShadow(laserGroup);

  const groups: Record<ToolId, THREE.Group> = {
    lemon: lemonGroup,
    razor: razorGroup,
    brush: brushGroup,
    cloth: clothGroup,
    laser: laserGroup,
  };

  for (const id of Object.keys(groups) as ToolId[]) {
    groups[id].scale.setScalar(getToolVisualScale(id));
    groups[id].visible = false;
    root.add(groups[id]);
  }

  let lastOpacity = 1;
  const setOpacity = (alpha: number) => {
    const clamped = Math.max(0, Math.min(1, alpha));
    if (Math.abs(clamped - lastOpacity) < 0.008) return;
    lastOpacity = clamped;
    for (const mat of toolMaterials) {
      mat.opacity = clamped;
    }
  };

  let hasSmoothedSurface = false;
  const smoothedPos = new THREE.Vector3();
  const smoothedAxis = new THREE.Vector3(0, 0, 1);
  let smoothedClearance = 0;

  let prevShouldShow = false;
  let prevTool: ToolId | null = null;
  let prevOpacity = 1;
  let prevLaserVisible = false;
  let prevPosX = NaN;
  let prevPosY = NaN;
  let prevPosZ = NaN;
  let prevQx = NaN;
  let prevQy = NaN;
  let prevQz = NaN;
  let prevQw = NaN;

  const commitChangeCheck = (shouldShow: boolean, tool: ToolId): boolean => {
    const q = root.quaternion;
    const p = root.position;
    const laserVis = laserBeam.visible;
    const changed =
      shouldShow !== prevShouldShow ||
      (shouldShow && tool !== prevTool) ||
      laserVis ||
      laserVis !== prevLaserVisible ||
      Math.abs(lastOpacity - prevOpacity) > 1e-4 ||
      (shouldShow &&
        (Math.abs(p.x - prevPosX) > 1e-5 ||
          Math.abs(p.y - prevPosY) > 1e-5 ||
          Math.abs(p.z - prevPosZ) > 1e-5 ||
          Math.abs(q.x - prevQx) > 1e-5 ||
          Math.abs(q.y - prevQy) > 1e-5 ||
          Math.abs(q.z - prevQz) > 1e-5 ||
          Math.abs(q.w - prevQw) > 1e-5));
    prevShouldShow = shouldShow;
    prevTool = tool;
    prevOpacity = lastOpacity;
    prevLaserVisible = laserVis;
    prevPosX = p.x;
    prevPosY = p.y;
    prevPosZ = p.z;
    prevQx = q.x;
    prevQy = q.y;
    prevQz = q.z;
    prevQw = q.w;
    return changed;
  };

  return {
    root,
    groups,
    laserBeam,
    updateVisual: ({
      tool,
      visible,
      stuck = false,
      dropState = null,
      worldHitPos,
      worldNormal,
      cameraPos,
      surfaceClearance,
      pressAmount,
      tiltAngle,
      shakeX,
      shakeY,
      dtSec = 0.016,
    }) => {
      const showDropped = Boolean(dropState && dropState.active);
      const shouldShow = visible || showDropped;

      for (const k of Object.keys(groups) as ToolId[]) {
        groups[k].visible = shouldShow && k === tool;
      }

      if (!shouldShow) {
        hasSmoothedSurface = false;
        laserBeam.visible = false;
        setOpacity(1);
        return commitChangeCheck(false, tool);
      }

      if (showDropped && dropState && !visible) {
        // Released tool falling/resting naturally on the wooden table below
        hasSmoothedSurface = false;
        laserBeam.visible = false;
        setOpacity(dropState.opacity);
        root.position.set(dropState.x, dropState.y, dropState.z);
        root.rotation.set(dropState.rx, dropState.ry, dropState.rz);
        return commitChangeCheck(true, tool);
      }

      setOpacity(1);

      // Compute camera-guarded outward surface axis so tool NEVER dips into curved metal
      _toCam.subVectors(cameraPos, worldHitPos);
      const safeAxis = computeOutwardSafeAxis(worldNormal, _toCam);
      _outAxis.set(safeAxis.x, safeAxis.y, safeAxis.z);

      const safeDt = Math.max(0.001, Math.min(0.1, dtSec));
      const targetClearance = Math.max(0, surfaceClearance);

      let justPickedUp = false;
      if (!hasSmoothedSurface) {
        smoothedAxis.copy(_outAxis);
        smoothedClearance = targetClearance;
        hasSmoothedSurface = true;
        justPickedUp = true;
      } else if (!stuck) {
        const axisAlpha = 1 - Math.exp(-18 * safeDt);
        smoothedAxis.lerp(_outAxis, axisAlpha).normalize();
        smoothedClearance += (targetClearance - smoothedClearance) * axisAlpha;
      }

      const toolScale = getToolVisualScale(tool);
      const baseHoverOffset = ((1 - pressAmount) * 0.16 + 0.028) * toolScale;
      const totalOutOffset = baseHoverOffset + smoothedClearance;

      _targetPos
        .copy(worldHitPos)
        .addScaledVector(smoothedAxis, totalOutOffset);

      if (!stuck) {
        _targetPos.x += shakeX * 0.006;
        _targetPos.y += shakeY * 0.006;
      }

      if (justPickedUp || smoothedPos.distanceToSquared(_targetPos) > 2.5 || !visible) {
        smoothedPos.copy(_targetPos);
      } else if (!stuck) {
        const posAlpha = 1 - Math.exp(-40 * safeDt);
        smoothedPos.lerp(_targetPos, posAlpha);
      }

      root.position.copy(smoothedPos);

      // Align local +Y to smoothed outward safe axis, then apply subtle ergonomic drag tilt
      _alignQuat.setFromUnitVectors(_upAxis, smoothedAxis);
      const effTilt = stuck ? 0 : tiltAngle;
      _tiltEuler.set(0, effTilt * 0.45, -effTilt * 0.35);
      _tiltQuat.setFromEuler(_tiltEuler);
      root.quaternion.copy(_alignQuat).multiply(_tiltQuat);

      if (tool === 'laser') {
        laserBeam.visible = !stuck && pressAmount > 0.18;
        if (laserBeam.visible) {
          const pulse = 0.85 + Math.sin(performance.now() * 0.05) * 0.2;
          laserBeam.scale.set(1, pulse, pulse);
        }
      } else {
        laserBeam.visible = false;
      }
      return commitChangeCheck(true, tool);
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
        if ('isTexture' in d) {
          const img = (d as THREE.Texture).image as HTMLCanvasElement | undefined;
          if (img && typeof img.width === 'number' && 'getContext' in img) {
            img.width = 0;
            img.height = 0;
          }
        }
      }
    },
  };
}
