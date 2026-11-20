import * as THREE from 'three';
import { createCanvas, makeNoise2D, mulberry32 } from './objectTextures';
import type { ObjectId } from './types';

export interface WorkbenchStage {
  root: THREE.Group;
  contactShadowMesh: THREE.Mesh;
  contactShadowMat: THREE.MeshBasicMaterial;
  trayTargetWorldPos: THREE.Vector3;
  boardTopY: number;
  boardMinX: number;
  boardMaxX: number;
  boardMinZ: number;
  boardMaxZ: number;
  setStandForObject: (id: ObjectId) => void;
  setStandYaw: (yaw: number) => void;
  dispose: () => void;
}

function createOakCounterTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(4109);
  const noise = makeNoise2D(902, 64);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#AD9984');
  grad.addColorStop(0.55, '#96806B');
  grad.addColorStop(1, '#78634F');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const planks = 6;
  const plankH = h / planks;
  for (let p = 0; p < planks; p++) {
    const py = p * plankH;
    ctx.fillStyle =
      p % 2 === 0 ? 'rgba(92, 62, 36, 0.045)' : 'rgba(255, 245, 232, 0.035)';
    ctx.fillRect(0, py, w, plankH);

    for (let g = 0; g < 16; g++) {
      const gy = py + rand() * plankH;
      ctx.strokeStyle =
        rand() > 0.5 ? 'rgba(84, 54, 30, 0.06)' : 'rgba(255, 244, 228, 0.045)';
      ctx.lineWidth = 0.8 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      for (let x = 0; x <= w; x += 32) {
        const wave = (noise(x * 0.02, gy * 0.04) - 0.5) * 5;
        ctx.lineTo(x, gy + wave);
      }
      ctx.stroke();
    }

    if (p > 0) {
      ctx.fillStyle = 'rgba(54, 35, 20, 0.16)';
      ctx.fillRect(0, py - 1, w, 1.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.5);
  return tex;
}

function createHardwoodBoardTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(7731);
  const noise = makeNoise2D(312, 64);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#9E6A3E');
  grad.addColorStop(0.5, '#88562F');
  grad.addColorStop(1, '#6E4221');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const strips = 8;
  const stripH = h / strips;
  for (let s = 0; s < strips; s++) {
    const sy = s * stripH;
    const shift = (rand() - 0.5) * 0.08;
    ctx.fillStyle =
      shift > 0
        ? `rgba(255, 224, 185, ${shift})`
        : `rgba(55, 28, 10, ${Math.abs(shift)})`;
    ctx.fillRect(0, sy, w, stripH);

    for (let k = 0; k < 14; k++) {
      const ly = sy + rand() * stripH;
      ctx.strokeStyle =
        rand() > 0.45 ? 'rgba(68, 37, 16, 0.12)' : 'rgba(248, 214, 172, 0.09)';
      ctx.lineWidth = 0.8 + rand() * 1.5;
      ctx.beginPath();
      ctx.moveTo(0, ly);
      for (let x = 0; x <= w; x += 24) {
        const wv = (noise(x * 0.02 + s * 3, ly * 0.05) - 0.5) * 5;
        ctx.lineTo(x, ly + wv);
      }
      ctx.stroke();
    }

    if (s > 0) {
      ctx.fillStyle = 'rgba(54, 28, 12, 0.16)';
      ctx.fillRect(0, sy, w, 1.2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCurbStoneTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(918);

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#C7B8A5');
  g.addColorStop(0.5, '#A99781');
  g.addColorStop(1, '#7D6C58');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 420; i++) {
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(255, 248, 238, 0.16)' : 'rgba(42, 28, 16, 0.18)';
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 4, 1 + rand() * 1.6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    12,
    size * 0.5,
    size * 0.5,
    size * 0.48,
  );
  g.addColorStop(0, 'rgba(18, 9, 4, 0.52)');
  g.addColorStop(0.48, 'rgba(22, 11, 5, 0.28)');
  g.addColorStop(1, 'rgba(22, 11, 5, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMiniatureWrenchGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.32, 0.08);
  s.quadraticCurveTo(-0.2, 0.16, -0.06, 0.07);
  s.lineTo(0.28, 0.065);
  s.quadraticCurveTo(0.38, 0.1, 0.42, 0);
  s.quadraticCurveTo(0.38, -0.1, 0.28, -0.065);
  s.lineTo(-0.06, -0.07);
  s.quadraticCurveTo(-0.2, -0.16, -0.32, -0.08);
  s.lineTo(-0.32, -0.035);
  s.lineTo(-0.2, -0.035);
  s.lineTo(-0.2, 0.035);
  s.lineTo(-0.32, 0.035);
  s.closePath();

  const hole = new THREE.Path();
  hole.absarc(0.33, 0, 0.035, 0, Math.PI * 2, true);
  s.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 1,
    curveSegments: 5,
  });
  geo.center();
  return geo;
}

function createMiniatureGearGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const teeth = 8;
  const rOut = 0.22;
  const rIn = 0.16;
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const r = i % 2 === 0 ? rOut : rIn;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();

  const bore = new THREE.Path();
  bore.absarc(0, 0, 0.065, 0, Math.PI * 2, true);
  s.holes.push(bore);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.012,
    bevelSegments: 1,
    curveSegments: 6,
  });
  geo.center();
  return geo;
}

function createMiniatureBellGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.01, 0.22),
    new THREE.Vector2(0.08, 0.2),
    new THREE.Vector2(0.11, 0.08),
    new THREE.Vector2(0.16, -0.06),
    new THREE.Vector2(0.22, -0.18),
    new THREE.Vector2(0.18, -0.18),
    new THREE.Vector2(0.02, 0.14),
  ];
  return new THREE.LatheGeometry(pts, 12);
}

/**
 * Builds the 3D workshop workbench stage:
 * - Warm oak countertop
 * - Chamfered hardwood restoration board with brass corner pins
 * - Concrete/stone backsplash curb
 * - Dark rear hardware trough overflowing with shiny, rust-free 3D chrome & brass tools
 * - Soft contact shadow disc underneath the 3D hero item
 */
export function buildWorkbenchStage(
  maxAnisotropy: number,
  enableShadows: boolean,
): WorkbenchStage {
  const root = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  // 1. Warm matte workshop countertop sitting lower so board & floating hero have crisp 3D depth
  const counterTex = createOakCounterTexture();
  counterTex.anisotropy = maxAnisotropy;
  disposables.push(counterTex);

  const counterGeo = new THREE.BoxGeometry(24, 0.3, 16);
  const counterMat = new THREE.MeshStandardMaterial({
    map: counterTex,
    roughness: 0.84,
    metalness: 0.03,
  });
  const counterMesh = new THREE.Mesh(counterGeo, counterMat);
  counterMesh.position.set(0, -0.65, 1.6);
  counterMesh.receiveShadow = enableShadows;
  root.add(counterMesh);
  disposables.push(counterGeo, counterMat);

  // 2. Compact, chunky chamfered hardwood restoration board positioned lower & slightly forward
  const boardTex = createHardwoodBoardTexture();
  boardTex.anisotropy = maxAnisotropy;
  disposables.push(boardTex);

  const boardW = 4.30;
  const boardD = 2.48;
  const boardCenterZ = 0.56;
  const cornerR = 0.18;
  const boardShape = new THREE.Shape();
  const hw = boardW * 0.5;
  const hd = boardD * 0.5;
  boardShape.moveTo(-hw + cornerR, -hd);
  boardShape.lineTo(hw - cornerR, -hd);
  boardShape.quadraticCurveTo(hw, -hd, hw, -hd + cornerR);
  boardShape.lineTo(hw, hd - cornerR);
  boardShape.quadraticCurveTo(hw, hd, hw - cornerR, hd);
  boardShape.lineTo(-hw + cornerR, hd);
  boardShape.quadraticCurveTo(-hw, hd, -hw, hd - cornerR);
  boardShape.lineTo(-hw, -hd + cornerR);
  boardShape.quadraticCurveTo(-hw, -hd, -hw + cornerR, -hd);

  const boardGeo = new THREE.ExtrudeGeometry(boardShape, {
    depth: 0.17,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 10,
  });
  boardGeo.rotateX(-Math.PI / 2);

  // Normalize planar XZ UVs so wood grain runs cleanly horizontally across the board
  const bPos = boardGeo.attributes.position;
  const bUv = boardGeo.attributes.uv;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const z = bPos.getZ(i);
    bUv.setXY(i, (x + hw) / boardW, 1 - (z + hd) / boardD);
  }
  bUv.needsUpdate = true;

  const boardMat = new THREE.MeshStandardMaterial({
    map: boardTex,
    roughness: 0.68,
    metalness: 0.04,
  });
  const boardMesh = new THREE.Mesh(boardGeo, boardMat);
  boardMesh.position.set(0, -0.50, boardCenterZ);
  boardMesh.receiveShadow = enableShadows;
  boardMesh.castShadow = enableShadows;
  root.add(boardMesh);
  disposables.push(boardGeo, boardMat);

  const boardTopY = -0.265;
  const boardMinX = -hw + 0.24;
  const boardMaxX = hw - 0.24;
  const boardMinZ = boardCenterZ - hd + 0.22;
  const boardMaxZ = boardCenterZ + hd - 0.22;

  // Four flush brass corner pins on the board
  const pinGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.02, 16);
  const pinMat = new THREE.MeshStandardMaterial({
    color: 0xdcb463,
    roughness: 0.25,
    metalness: 0.9,
  });
  disposables.push(pinGeo, pinMat);

  const pinOffsets: [number, number][] = [
    [-hw + 0.24, boardCenterZ - hd + 0.22],
    [hw - 0.24, boardCenterZ - hd + 0.22],
    [-hw + 0.24, boardCenterZ + hd - 0.22],
    [hw - 0.24, boardCenterZ + hd - 0.22],
  ];
  for (const [px, pz] of pinOffsets) {
    const pin = new THREE.Mesh(pinGeo, pinMat);
    pin.position.set(px, boardTopY + 0.004, pz);
    root.add(pin);
  }

  // 3. Soft contact shadow disc projected onto the lower cutting board directly beneath the stand & relic
  const shadowTex = createSoftShadowTexture();
  disposables.push(shadowTex);
  const contactShadowGeo = new THREE.PlaneGeometry(3.15, 1.82);
  contactShadowGeo.rotateX(-Math.PI / 2);
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  const contactShadowMesh = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadowMesh.position.set(0, boardTopY + 0.005, 0.16);
  root.add(contactShadowMesh);
  disposables.push(contactShadowGeo, contactShadowMat);

  // 3b. Grounded cast-iron & brushed-brass rotary workshop turntable stand sitting flush on boardTopY
  const standRoot = new THREE.Group();
  standRoot.position.set(0, boardTopY, 0.16);
  root.add(standRoot);

  const castIronMat = new THREE.MeshStandardMaterial({
    color: 0x262b31,
    roughness: 0.72,
    metalness: 0.48,
  });
  const standBrassMat = new THREE.MeshStandardMaterial({
    color: 0xd4ad57,
    roughness: 0.28,
    metalness: 0.9,
  });
  const leatherPadMat = new THREE.MeshStandardMaterial({
    color: 0x4b2f1d,
    roughness: 0.86,
    metalness: 0.04,
  });
  disposables.push(castIronMat, standBrassMat, leatherPadMat);

  // Heavy lower cast-iron stepped base (flush bottom at local y = 0 -> world boardTopY)
  const standBaseGeo = new THREE.CylinderGeometry(0.68, 0.74, 0.046, 36);
  const standBaseMesh = new THREE.Mesh(standBaseGeo, castIronMat);
  standBaseMesh.position.y = 0.023;
  standBaseMesh.castShadow = enableShadows;
  standBaseMesh.receiveShadow = enableShadows;
  standRoot.add(standBaseMesh);

  // Rotating brass turntable platter & degree dial ring
  const standRotateGroup = new THREE.Group();
  standRoot.add(standRotateGroup);

  const platterGeo = new THREE.CylinderGeometry(0.58, 0.62, 0.028, 36);
  const platterMesh = new THREE.Mesh(platterGeo, standBrassMat);
  platterMesh.position.y = 0.06;
  platterMesh.castShadow = enableShadows;
  platterMesh.receiveShadow = enableShadows;
  standRotateGroup.add(platterMesh);

  const padRingGeo = new THREE.CylinderGeometry(0.50, 0.50, 0.014, 32);
  const padRingMesh = new THREE.Mesh(padRingGeo, leatherPadMat);
  padRingMesh.position.y = 0.081;
  padRingMesh.receiveShadow = enableShadows;
  standRotateGroup.add(padRingMesh);
  disposables.push(standBaseGeo, platterGeo, padRingGeo);

  // Four brass alignment index pegs around turntable collar so slow turns read tactilely
  const pegGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.016, 10);
  disposables.push(pegGeo);
  for (let p = 0; p < 4; p++) {
    const a = (p * Math.PI) / 2;
    const peg = new THREE.Mesh(pegGeo, standBrassMat);
    peg.position.set(Math.cos(a) * 0.54, 0.076, Math.sin(a) * 0.54);
    standRotateGroup.add(peg);
  }

  // Wrench-specific vertical center cradle pillar + U-yoke saddle reaching neatly under wrench center beam
  const wrenchCradleGroup = new THREE.Group();
  standRotateGroup.add(wrenchCradleGroup);

  const riserPostGeo = new THREE.CylinderGeometry(0.085, 0.125, 0.49, 20);
  const riserPost = new THREE.Mesh(riserPostGeo, castIronMat);
  riserPost.position.y = 0.33;
  riserPost.castShadow = enableShadows;
  wrenchCradleGroup.add(riserPost);

  const collarGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.055, 20);
  const collar = new THREE.Mesh(collarGeo, standBrassMat);
  collar.position.y = 0.49;
  wrenchCradleGroup.add(collar);

  const saddleBarGeo = new THREE.BoxGeometry(0.24, 0.048, 0.24);
  const saddleBar = new THREE.Mesh(saddleBarGeo, castIronMat);
  saddleBar.position.y = 0.59;
  saddleBar.castShadow = enableShadows;
  wrenchCradleGroup.add(saddleBar);

  const wallGeo = new THREE.BoxGeometry(0.24, 0.14, 0.036);
  const frontWall = new THREE.Mesh(wallGeo, leatherPadMat);
  frontWall.position.set(0, 0.65, 0.105);
  const backWall = new THREE.Mesh(wallGeo, leatherPadMat);
  backWall.position.set(0, 0.65, -0.105);
  wrenchCradleGroup.add(frontWall, backWall);

  // Bell-specific center centering cone boss sitting right atop turntable platter
  const bellPlinthGroup = new THREE.Group();
  standRotateGroup.add(bellPlinthGroup);
  const bellRingGeo = new THREE.TorusGeometry(0.42, 0.032, 12, 32);
  bellRingGeo.rotateX(Math.PI / 2);
  const bellRingMesh = new THREE.Mesh(bellRingGeo, standBrassMat);
  bellRingMesh.position.y = 0.085;
  bellRingMesh.receiveShadow = enableShadows;
  bellPlinthGroup.add(bellRingMesh);
  bellPlinthGroup.visible = false;

  disposables.push(riserPostGeo, collarGeo, saddleBarGeo, wallGeo, bellRingGeo);

  // 4. Concrete/stone workshop backsplash curb behind the counter
  const curbTex = createCurbStoneTexture();
  curbTex.anisotropy = maxAnisotropy;
  disposables.push(curbTex);

  const curbGeo = new THREE.BoxGeometry(22, 0.52, 0.34);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.84,
    metalness: 0.04,
  });
  const curbMesh = new THREE.Mesh(curbGeo, curbMat);
  curbMesh.position.set(0, -0.30, -1.78);
  curbMesh.castShadow = enableShadows;
  curbMesh.receiveShadow = enableShadows;
  root.add(curbMesh);
  disposables.push(curbGeo, curbMat);

  // Deep sloped dark trough bed extending all the way behind the top viewport edge (including portrait mobile)
  const troughGeo = new THREE.BoxGeometry(24, 0.25, 13.0);
  const troughMat = new THREE.MeshStandardMaterial({
    color: 0x1d2228,
    roughness: 0.88,
    metalness: 0.12,
  });
  const troughMesh = new THREE.Mesh(troughGeo, troughMat);
  troughMesh.position.set(0, 0.42, -8.2);
  troughMesh.rotation.x = 0.175;
  troughMesh.receiveShadow = enableShadows;
  root.add(troughMesh);
  disposables.push(troughGeo, troughMat);

  // 5. Gleaming, rust-free 3D chrome & brass hardware pile filling all the way to the top screen edge
  const rand = mulberry32(9931);
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.94,
    envMapIntensity: 1.35,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xebd08a,
    roughness: 0.2,
    metalness: 0.9,
    envMapIntensity: 1.25,
  });
  disposables.push(chromeMat, brassMat);

  const miniWrenchGeo = createMiniatureWrenchGeometry();
  const miniGearGeo = createMiniatureGearGeometry();
  const miniBellGeo = createMiniatureBellGeometry();
  const miniNutGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.09, 6);
  disposables.push(miniWrenchGeo, miniGearGeo, miniBellGeo, miniNutGeo);

  const populatePile = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    scaleMin: number,
    scaleMax: number,
  ) => {
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.receiveShadow = enableShadows;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const layer = i / count;
      const x = (rand() - 0.5) * 14.4;
      const z = -1.96 - rand() * 10.6;
      // Slope upward toward back so pile fills completely behind top HUD cards on both desktop & portrait mobile
      const backSlopeY = (-z - 1.96) * 0.178;
      const moundLift = Math.sin(((z + 1.96) / -10.6) * Math.PI) * 0.30;
      const y = -0.34 + backSlopeY + layer * 0.32 + moundLift * (0.35 + rand() * 0.65);

      dummy.position.set(x, y, z);
      dummy.rotation.set(
        (rand() - 0.5) * 0.95,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 0.95,
      );
      const sc = scaleMin + rand() * (scaleMax - scaleMin);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      // Subtle chrome/steel brightness variation — zero rust!
      const shade = 0.80 + rand() * 0.20;
      color.setRGB(shade, shade, Math.min(1, shade * 1.02));
      inst.setColorAt(i, color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    root.add(inst);
  };

  populatePile(miniWrenchGeo, chromeMat, 125, 1.32, 1.88);
  populatePile(miniGearGeo, chromeMat, 112, 1.24, 1.82);
  populatePile(miniBellGeo, brassMat, 64, 1.18, 1.66);
  populatePile(miniNutGeo, chromeMat, 112, 1.18, 1.72);

  return {
    root,
    contactShadowMesh,
    contactShadowMat,
    trayTargetWorldPos: new THREE.Vector3(0.32, 0.42, -4.3),
    boardTopY,
    boardMinX,
    boardMaxX,
    boardMinZ,
    boardMaxZ,
    setStandForObject: (id: ObjectId) => {
      wrenchCradleGroup.visible = id === 'wrench';
      bellPlinthGroup.visible = id === 'bell';
    },
    setStandYaw: (yaw: number) => {
      standRotateGroup.rotation.y = yaw;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
