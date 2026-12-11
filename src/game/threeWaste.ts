import * as THREE from 'three';
import {
  computeLinearWasteRgb,
  computeWasteEvaporationVisual,
} from './restorationLogic';

interface WasteCurlInstance {
  active: boolean;
  settled: boolean;
  evaporating: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  scale: number;
  startScale: number;
  baseColor: THREE.Color;
  evapAge: number;
  evapLife: number;
  swirlPhase: number;
  swirlFreq: number;
  swirlAmp: number;
}

interface WasteDustInstance {
  active: boolean;
  settled: boolean;
  evaporating: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  startScale: number;
  baseColor: THREE.Color;
  evapAge: number;
  evapLife: number;
  swirlPhase: number;
  swirlFreq: number;
  swirlAmp: number;
}

const MAX_3D_CURLS = 220;
const MAX_3D_FLAKES = 260;
const MAX_3D_DUST = 360;

const _dummy = new THREE.Object3D();
const _tmpColor = new THREE.Color();
const _goldColor = new THREE.Color('#FFE094');

function create3DCurlGeometry(): THREE.BufferGeometry {
  // Curved 3D ribbon arc like a real shaved curl/peel strip
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.065, 0.012, -0.025),
    new THREE.Vector3(-0.022, 0.032, 0.038),
    new THREE.Vector3(0.032, 0.024, 0.042),
    new THREE.Vector3(0.068, 0.008, -0.015),
  ]);
  const geo = new THREE.TubeGeometry(curve, 10, 0.016, 6, false);
  // Flatten cross-section vertically so it reads as a shaved ribbon strip
  geo.scale(1.0, 0.45, 1.2);
  geo.computeVertexNormals();
  return geo;
}

function create3DFlakeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.034, -0.022);
  s.lineTo(0.024, -0.030);
  s.lineTo(0.042, 0.006);
  s.lineTo(0.010, 0.034);
  s.lineTo(-0.032, 0.020);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.011,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

export class Waste3DSystem {
  public readonly root = new THREE.Group();

  private curlMesh: THREE.InstancedMesh;
  private flakeMesh: THREE.InstancedMesh;
  private dustMesh: THREE.InstancedMesh;

  private curls: WasteCurlInstance[] = [];
  private flakes: WasteCurlInstance[] = [];
  private dust: WasteDustInstance[] = [];

  private curlHead = 0;
  private flakeHead = 0;
  private dustHead = 0;

  private boardTopY: number;
  private boardMinX: number;
  private boardMaxX: number;
  private boardMinZ: number;
  private boardMaxZ: number;

  private disposables: { dispose: () => void }[] = [];

  constructor(
    boardTopY: number,
    boardMinX: number,
    boardMaxX: number,
    boardMinZ: number,
    boardMaxZ: number,
    enableShadows: boolean,
  ) {
    this.boardTopY = boardTopY;
    this.boardMinX = boardMinX;
    this.boardMaxX = boardMaxX;
    this.boardMinZ = boardMinZ;
    this.boardMaxZ = boardMaxZ;

    const scrapMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.03,
      envMapIntensity: 0.56,
    });
    const dustMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.56,
    });

    const curlGeo = create3DCurlGeometry();
    const flakeGeo = create3DFlakeGeometry();
    const dustGeo = new THREE.DodecahedronGeometry(0.016, 0);

    this.disposables.push(scrapMat, dustMat, curlGeo, flakeGeo, dustGeo);

    this.curlMesh = new THREE.InstancedMesh(curlGeo, scrapMat, MAX_3D_CURLS);
    this.flakeMesh = new THREE.InstancedMesh(flakeGeo, scrapMat, MAX_3D_FLAKES);
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, MAX_3D_DUST);

    for (const mesh of [this.curlMesh, this.flakeMesh, this.dustMesh]) {
      mesh.frustumCulled = false;
      mesh.castShadow = enableShadows;
      mesh.receiveShadow = enableShadows;
      this.root.add(mesh);
    }

    const initColor = new THREE.Color('#6E381E');
    _dummy.scale.setScalar(0);
    _dummy.updateMatrix();

    for (let i = 0; i < MAX_3D_CURLS; i++) {
      this.curls.push({
        active: false,
        settled: false,
        evaporating: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        scale: 1,
        startScale: 1,
        baseColor: initColor.clone(),
        evapAge: 0,
        evapLife: 1.5,
        swirlPhase: 0,
        swirlFreq: 5,
        swirlAmp: 0.6,
      });
      this.curlMesh.setMatrixAt(i, _dummy.matrix);
      this.curlMesh.setColorAt(i, initColor);
    }

    for (let i = 0; i < MAX_3D_FLAKES; i++) {
      this.flakes.push({
        active: false,
        settled: false,
        evaporating: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        scale: 1,
        startScale: 1,
        baseColor: initColor.clone(),
        evapAge: 0,
        evapLife: 1.5,
        swirlPhase: 0,
        swirlFreq: 5,
        swirlAmp: 0.6,
      });
      this.flakeMesh.setMatrixAt(i, _dummy.matrix);
      this.flakeMesh.setColorAt(i, initColor);
    }

    for (let i = 0; i < MAX_3D_DUST; i++) {
      this.dust.push({
        active: false,
        settled: false,
        evaporating: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 1,
        startScale: 1,
        baseColor: initColor.clone(),
        evapAge: 0,
        evapLife: 1.4,
        swirlPhase: 0,
        swirlFreq: 6,
        swirlAmp: 0.7,
      });
      this.dustMesh.setMatrixAt(i, _dummy.matrix);
      this.dustMesh.setColorAt(i, initColor);
    }

    this.markDirty();
  }

  private markDirty(): void {
    this.curlMesh.instanceMatrix.needsUpdate = true;
    if (this.curlMesh.instanceColor) this.curlMesh.instanceColor.needsUpdate = true;
    this.flakeMesh.instanceMatrix.needsUpdate = true;
    if (this.flakeMesh.instanceColor) this.flakeMesh.instanceColor.needsUpdate = true;
    this.dustMesh.instanceMatrix.needsUpdate = true;
    if (this.dustMesh.instanceColor) this.dustMesh.instanceColor.needsUpdate = true;
  }

  public setBoardBounds(
    boardMinX: number,
    boardMaxX: number,
    boardMinZ: number,
    boardMaxZ: number,
  ): void {
    this.boardMinX = boardMinX;
    this.boardMaxX = boardMaxX;
    this.boardMinZ = boardMinZ;
    this.boardMaxZ = boardMaxZ;
  }

  public clear(): void {
    _dummy.scale.setScalar(0);
    _dummy.updateMatrix();
    for (let i = 0; i < this.curls.length; i++) {
      this.curls[i].active = false;
      this.curls[i].evaporating = false;
      this.curlMesh.setMatrixAt(i, _dummy.matrix);
    }
    for (let i = 0; i < this.flakes.length; i++) {
      this.flakes[i].active = false;
      this.flakes[i].evaporating = false;
      this.flakeMesh.setMatrixAt(i, _dummy.matrix);
    }
    for (let i = 0; i < this.dust.length; i++) {
      this.dust[i].active = false;
      this.dust[i].evaporating = false;
      this.dustMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.markDirty();
  }

  public spawnCurlStrip(
    worldPos: THREE.Vector3,
    dragDirX: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const c = this.curls[this.curlHead];
    this.curlHead = (this.curlHead + 1) % MAX_3D_CURLS;

    c.active = true;
    c.settled = false;
    c.evaporating = false;
    c.x = worldPos.x + (Math.random() - 0.5) * 0.08;
    // Start slightly forward of the floating item so falling ribbon never clips inside it
    c.y = worldPos.y - 0.06;
    c.z = Math.max(0.32, worldPos.z + 0.16);
    c.vx = dragDirX * 0.45 + (Math.random() - 0.5) * 1.15;
    c.vy = 0.65 + Math.random() * 0.95;
    // Throw forward toward the lower open front half of the wooden board!
    c.vz = 1.45 + Math.random() * 1.55;
    c.rx = Math.random() * Math.PI * 2;
    c.ry = Math.random() * Math.PI * 2;
    c.rz = Math.random() * Math.PI * 2;
    c.vrx = (Math.random() - 0.5) * 10;
    c.vry = (Math.random() - 0.5) * 10;
    c.vrz = (Math.random() - 0.5) * 10;
    c.scale = 0.95 + Math.random() * 0.55;
    const lin = computeLinearWasteRgb(r, g, b);
    c.baseColor.setRGB(lin.r, lin.g, lin.b);
  }

  public spawnRustFlake(
    worldPos: THREE.Vector3,
    r: number,
    g: number,
    b: number,
  ): void {
    const f = this.flakes[this.flakeHead];
    this.flakeHead = (this.flakeHead + 1) % MAX_3D_FLAKES;

    f.active = true;
    f.settled = false;
    f.evaporating = false;
    f.x = worldPos.x + (Math.random() - 0.5) * 0.1;
    f.y = worldPos.y - 0.05;
    f.z = Math.max(0.32, worldPos.z + 0.16);
    f.vx = (Math.random() - 0.5) * 1.35;
    f.vy = 0.55 + Math.random() * 1.05;
    f.vz = 1.35 + Math.random() * 1.65;
    f.rx = Math.random() * Math.PI * 2;
    f.ry = Math.random() * Math.PI * 2;
    f.rz = Math.random() * Math.PI * 2;
    f.vrx = (Math.random() - 0.5) * 12;
    f.vry = (Math.random() - 0.5) * 12;
    f.vrz = (Math.random() - 0.5) * 12;
    f.scale = 0.9 + Math.random() * 0.65;
    const lin = computeLinearWasteRgb(r, g, b);
    f.baseColor.setRGB(lin.r, lin.g, lin.b);
  }

  public spawnBrushDust(
    worldPos: THREE.Vector3,
    dragDirX: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const d = this.dust[this.dustHead];
    this.dustHead = (this.dustHead + 1) % MAX_3D_DUST;

    d.active = true;
    d.settled = false;
    d.evaporating = false;
    d.x = worldPos.x + (Math.random() - 0.5) * 0.14;
    d.y = worldPos.y - 0.04;
    d.z = Math.max(0.32, worldPos.z + 0.16);
    d.vx = dragDirX * 0.6 + (Math.random() - 0.5) * 1.45;
    d.vy = 0.45 + Math.random() * 0.9;
    d.vz = 1.25 + Math.random() * 1.55;
    d.scale = 0.8 + Math.random() * 0.65;
    const lin = computeLinearWasteRgb(r, g, b);
    d.baseColor.setRGB(lin.r, lin.g, lin.b);
  }

  public triggerCelebration(): number {
    let activeCount = 0;
    const launch = (item: WasteCurlInstance) => {
      if (!item.active) return;
      activeCount++;
      const dist = Math.min(1, Math.hypot(item.x, item.z - 0.75) / 2.4);
      item.evaporating = true;
      item.settled = false;
      item.evapAge = -(dist * 0.24 + Math.random() * 0.14);
      item.evapLife = 1.35 + Math.random() * 0.55;
      item.startScale = item.scale;
      item.vx = item.x * 0.28 + (Math.random() - 0.5) * 0.75;
      item.vy = 1.65 + Math.random() * 1.45;
      item.vz = (Math.random() - 0.5) * 0.65;
      item.vrx = (Math.random() - 0.5) * 8;
      item.vry = (Math.random() - 0.5) * 8;
      item.vrz = (Math.random() - 0.5) * 8;
      item.swirlPhase = Math.random() * Math.PI * 2;
      item.swirlFreq = 5 + Math.random() * 4;
      item.swirlAmp = 0.48 + Math.random() * 0.5;
    };

    for (const c of this.curls) launch(c);
    for (const f of this.flakes) launch(f);

    for (const d of this.dust) {
      if (!d.active) continue;
      activeCount++;
      const dist = Math.min(1, Math.hypot(d.x, d.z - 0.75) / 2.4);
      d.evaporating = true;
      d.settled = false;
      d.evapAge = -(dist * 0.22 + Math.random() * 0.14);
      d.evapLife = 1.2 + Math.random() * 0.55;
      d.startScale = d.scale;
      d.vx = d.x * 0.32 + (Math.random() - 0.5) * 0.9;
      d.vy = 1.8 + Math.random() * 1.65;
      d.vz = (Math.random() - 0.5) * 0.75;
      d.swirlPhase = Math.random() * Math.PI * 2;
      d.swirlFreq = 6 + Math.random() * 5;
      d.swirlAmp = 0.55 + Math.random() * 0.55;
    }

    return activeCount;
  }

  public update(
    dt: number,
    onPartySparkle?: (worldX: number, worldY: number, worldZ: number) => void,
  ): boolean {
    const gravity = -12.5;
    const evapCurlDrag = Math.pow(0.45, dt);
    const fallCurlDrag = Math.pow(0.55, dt);
    const evapDustDrag = Math.pow(0.42, dt);
    const fallDustDrag = Math.pow(0.45, dt);
    let changed = false;

    const stepScrapList = (
      list: WasteCurlInstance[],
      mesh: THREE.InstancedMesh,
      restOffsetY: number,
      flatOnRest: boolean,
    ) => {
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (!p.active) continue;

        if (p.evaporating) {
          changed = true;
          p.evapAge += dt;
          if (p.evapAge < 0) continue;

          const t = p.evapAge / p.evapLife;
          if (t >= 1) {
            p.active = false;
            p.evaporating = false;
            _dummy.scale.setScalar(0);
            _dummy.updateMatrix();
            mesh.setMatrixAt(i, _dummy.matrix);
            continue;
          }

          const vis = computeWasteEvaporationVisual(t);
          const sc = p.startScale * vis.scaleFactor;
          p.vy = Math.min(3.8, p.vy + 1.45 * dt);
          p.vx *= evapCurlDrag;
          p.vz *= evapCurlDrag;
          const swirlX = Math.sin(p.swirlPhase + p.evapAge * p.swirlFreq) * p.swirlAmp;
          const swirlZ = Math.cos(p.swirlPhase + p.evapAge * p.swirlFreq) * p.swirlAmp * 0.7;

          p.x += (p.vx + swirlX) * dt;
          p.y += p.vy * dt;
          p.z += (p.vz + swirlZ) * dt;
          p.rx += p.vrx * dt;
          p.ry += p.vry * dt;
          p.rz += p.vrz * dt;

          _dummy.position.set(p.x, p.y, p.z);
          _dummy.rotation.set(p.rx, p.ry, p.rz);
          _dummy.scale.setScalar(sc);
          _dummy.updateMatrix();
          mesh.setMatrixAt(i, _dummy.matrix);

          _tmpColor.copy(p.baseColor).lerp(_goldColor, vis.shimmerIntensity * 0.75);
          mesh.setColorAt(i, _tmpColor);

          if (onPartySparkle && t > 0.25 && t < 0.86 && Math.random() < 0.08) {
            onPartySparkle(p.x, p.y, p.z);
          }
          continue;
        }

        if (p.settled) continue;

        changed = true;
        p.vy += gravity * dt;
        p.vx *= fallCurlDrag;
        p.vz *= fallCurlDrag;

        p.x = Math.max(this.boardMinX, Math.min(this.boardMaxX, p.x + p.vx * dt));
        p.y += p.vy * dt;
        // Guide resting Z smoothly onto open lower front board (z >= boardMinZ + 0.95)
        const nextZ = p.z + p.vz * dt;
        p.z = Math.max(this.boardMinZ + 0.95, Math.min(this.boardMaxZ, nextZ));
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;
        p.rz += p.vrz * dt;

        const floorY = this.boardTopY + restOffsetY;
        if (p.y <= floorY) {
          p.y = floorY;
          if (Math.abs(p.vy) > 1.25) {
            p.vy = -p.vy * 0.24;
            p.vx *= 0.55;
            p.vz *= 0.55;
            p.vrx *= 0.45;
            p.vry *= 0.45;
            p.vrz *= 0.45;
          } else {
            p.vy = 0;
            p.vx = 0;
            p.vz = 0;
            p.vrx = 0;
            p.vry = 0;
            p.vrz = 0;
            p.settled = true;
            if (flatOnRest) {
              p.rx = Math.PI * 0.5 + (Math.random() - 0.5) * 0.14;
              p.rz = (Math.random() - 0.5) * 0.14;
            } else {
              p.rx = (Math.random() - 0.5) * 0.25;
              p.rz = (Math.random() - 0.5) * 0.25;
            }
          }
        }

        _dummy.position.set(p.x, p.y, p.z);
        _dummy.rotation.set(p.rx, p.ry, p.rz);
        _dummy.scale.setScalar(p.scale);
        _dummy.updateMatrix();
        mesh.setMatrixAt(i, _dummy.matrix);
        mesh.setColorAt(i, p.baseColor);
      }
    };

    stepScrapList(this.curls, this.curlMesh, 0.013, false);
    stepScrapList(this.flakes, this.flakeMesh, 0.008, true);

    for (let i = 0; i < this.dust.length; i++) {
      const d = this.dust[i];
      if (!d.active) continue;

      if (d.evaporating) {
        changed = true;
        d.evapAge += dt;
        if (d.evapAge < 0) continue;
        const t = d.evapAge / d.evapLife;
        if (t >= 1) {
          d.active = false;
          d.evaporating = false;
          _dummy.scale.setScalar(0);
          _dummy.updateMatrix();
          this.dustMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const vis = computeWasteEvaporationVisual(t);
        const sc = d.startScale * vis.scaleFactor;
        d.vy = Math.min(4.0, d.vy + 1.6 * dt);
        d.vx *= evapDustDrag;
        d.vz *= evapDustDrag;
        const swirlX = Math.sin(d.swirlPhase + d.evapAge * d.swirlFreq) * d.swirlAmp;
        const swirlZ = Math.cos(d.swirlPhase + d.evapAge * d.swirlFreq) * d.swirlAmp * 0.7;
        d.x += (d.vx + swirlX) * dt;
        d.y += d.vy * dt;
        d.z += (d.vz + swirlZ) * dt;

        _dummy.position.set(d.x, d.y, d.z);
        _dummy.rotation.set(d.evapAge * 3, d.evapAge * 2, 0);
        _dummy.scale.setScalar(sc);
        _dummy.updateMatrix();
        this.dustMesh.setMatrixAt(i, _dummy.matrix);

        _tmpColor.copy(d.baseColor).lerp(_goldColor, vis.shimmerIntensity * 0.8);
        this.dustMesh.setColorAt(i, _tmpColor);

        if (onPartySparkle && t > 0.3 && t < 0.85 && Math.random() < 0.025) {
          onPartySparkle(d.x, d.y, d.z);
        }
        continue;
      }

      if (d.settled) continue;

      changed = true;
      d.vy += gravity * 0.82 * dt;
      d.vx *= fallDustDrag;
      d.vz *= fallDustDrag;
      d.x = Math.max(this.boardMinX, Math.min(this.boardMaxX, d.x + d.vx * dt));
      d.y += d.vy * dt;
      d.z = Math.max(this.boardMinZ + 0.95, Math.min(this.boardMaxZ, d.z + d.vz * dt));

      const floorY = this.boardTopY + 0.008;
      if (d.y <= floorY) {
        d.y = floorY;
        d.vx = 0;
        d.vy = 0;
        d.vz = 0;
        d.settled = true;
      }

      _dummy.position.set(d.x, d.y, d.z);
      _dummy.rotation.set(0, d.x * 2, 0);
      _dummy.scale.setScalar(d.scale);
      _dummy.updateMatrix();
      this.dustMesh.setMatrixAt(i, _dummy.matrix);
      this.dustMesh.setColorAt(i, d.baseColor);
    }

    if (changed) {
      this.markDirty();
    }
    return changed;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
