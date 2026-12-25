import * as THREE from 'three';
import type { FloorBloodCanvas } from './textures';
import { createBloodSplatterDecalTexture } from './textures';
import type { WorldBox } from './types';

interface BloodDrop {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

interface GoreChunk {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  scale: number;
  life: number;
  dripTimer: number;
}

interface ShellCasing {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  life: number;
  isShotgun: boolean;
}

interface Tracer {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

interface Spark {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

const MAX_DROPS = 520;
const MAX_CHUNKS = 72;
const MAX_SHELLS = 64;
const MAX_WALL_DECALS = 90;
const MAX_SPARKS = 140;

const _dummy = new THREE.Object3D();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

export class GoreSystem {
  public readonly group = new THREE.Group();
  private floorBlood: FloorBloodCanvas;

  private dropMesh: THREE.InstancedMesh;
  private drops: BloodDrop[] = [];
  private dropCursor = 0;

  private chunkMesh: THREE.InstancedMesh;
  private chunks: GoreChunk[] = [];
  private chunkCursor = 0;

  private shellMesh: THREE.InstancedMesh;
  private shells: ShellCasing[] = [];
  private shellCursor = 0;

  private sparkMesh: THREE.InstancedMesh;
  private sparks: Spark[] = [];
  private sparkCursor = 0;

  private wallDecals: THREE.Mesh[] = [];
  private wallDecalCursor = 0;
  private decalGeo: THREE.PlaneGeometry;
  private decalMat: THREE.MeshPhysicalMaterial;
  private decalTex: THREE.CanvasTexture;

  private tracers: Tracer[] = [];
  private slashArcMesh: THREE.Mesh;
  private slashArcLife = 0;

  private muzzleLight: THREE.PointLight;
  private muzzleFlashMesh: THREE.Mesh;
  private muzzleFlashLife = 0;

  constructor(floorBlood: FloorBloodCanvas) {
    this.floorBlood = floorBlood;

    // 1. Stretched glossy crimson blood droplet pool
    const dropGeo = new THREE.SphereGeometry(0.028, 6, 5);
    const dropMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.14,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    });
    this.dropMesh = new THREE.InstancedMesh(dropGeo, dropMat, MAX_DROPS);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.count = MAX_DROPS;

    const palette = [
      new THREE.Color('#7c060a'),
      new THREE.Color('#96080d'),
      new THREE.Color('#5a0407'),
      new THREE.Color('#b00c12'),
    ];
    for (let i = 0; i < MAX_DROPS; i++) {
      this.drops.push({
        active: false,
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        scale: 0,
        life: 0,
        maxLife: 1,
        color: palette[i % palette.length],
      });
      this.dropMesh.setColorAt(i, palette[i % palette.length]);
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.dropMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.dropMesh.instanceMatrix.needsUpdate = true;
    if (this.dropMesh.instanceColor) this.dropMesh.instanceColor.needsUpdate = true;
    this.group.add(this.dropMesh);

    // 2. Stylized gore chunks / gibs (irregular faceted wet tissue pieces)
    const chunkGeo = new THREE.DodecahedronGeometry(0.052, 0);
    chunkGeo.scale(1.25, 0.78, 0.92);
    const chunkMat = new THREE.MeshPhysicalMaterial({
      color: '#6b070a',
      roughness: 0.28,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.22,
    });
    this.chunkMesh = new THREE.InstancedMesh(chunkGeo, chunkMat, MAX_CHUNKS);
    this.chunkMesh.castShadow = true;
    this.chunkMesh.frustumCulled = false;
    for (let i = 0; i < MAX_CHUNKS; i++) {
      this.chunks.push({
        active: false,
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        scale: 0,
        life: 0,
        dripTimer: 0,
      });
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.chunkMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.chunkMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.chunkMesh);

    // 3. Ejected brass shell casings & red shotgun hulls
    const shellGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.045, 7);
    const shellMat = new THREE.MeshStandardMaterial({
      color: '#d4ab4e',
      metalness: 0.88,
      roughness: 0.26,
    });
    this.shellMesh = new THREE.InstancedMesh(shellGeo, shellMat, MAX_SHELLS);
    this.shellMesh.frustumCulled = false;
    for (let i = 0; i < MAX_SHELLS; i++) {
      this.shells.push({
        active: false,
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        life: 0,
        isShotgun: false,
      });
      this.shellMesh.setColorAt(i, new THREE.Color('#d4ab4e'));
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.shellMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.shellMesh);

    // 4. Concrete impact sparks/dust chips
    const sparkGeo = new THREE.BoxGeometry(0.025, 0.025, 0.025);
    const sparkMat = new THREE.MeshBasicMaterial({ color: '#ffd98a' });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkMesh.frustumCulled = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.25,
      });
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.sparkMesh);

    // 5. Wall splatter decal pool
    this.decalTex = createBloodSplatterDecalTexture();
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
    this.decalMat = new THREE.MeshPhysicalMaterial({
      map: this.decalTex,
      transparent: true,
      depthWrite: false,
      roughness: 0.16,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    for (let i = 0; i < MAX_WALL_DECALS; i++) {
      const m = new THREE.Mesh(this.decalGeo, this.decalMat);
      m.visible = false;
      m.renderOrder = 2;
      this.group.add(m);
      this.wallDecals.push(m);
    }

    // 6. Knife slash ribbon visual
    const arcGeo = new THREE.RingGeometry(0.42, 0.66, 20, 1, -Math.PI * 0.42, Math.PI * 0.84);
    const arcMat = new THREE.MeshBasicMaterial({
      color: '#e8e8e8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.slashArcMesh = new THREE.Mesh(arcGeo, arcMat);
    this.slashArcMesh.visible = false;
    this.group.add(this.slashArcMesh);

    // 7. Muzzle flash point light & burst mesh
    this.muzzleLight = new THREE.PointLight('#ffbb66', 0, 12, 2);
    this.group.add(this.muzzleLight);
    const flashGeo = new THREE.OctahedronGeometry(0.14, 0);
    const flashMat = new THREE.MeshBasicMaterial({
      color: '#ffdfa0',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.muzzleFlashMesh = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlashMesh.visible = false;
    this.group.add(this.muzzleFlashMesh);
  }

  public spawnBloodBurst(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    count: number,
    speed = 6.2,
    spread = 0.65,
    boxes?: WorldBox[]
  ): void {
    const baseDir = _v1.copy(dir);
    if (baseDir.lengthSq() < 1e-4) baseDir.set(0, 1, 0);
    else baseDir.normalize();

    for (let i = 0; i < count; i++) {
      const idx = this.dropCursor;
      this.dropCursor = (this.dropCursor + 1) % MAX_DROPS;
      const d = this.drops[idx];
      d.active = true;
      d.pos.copy(origin);
      d.pos.x += (Math.random() - 0.5) * 0.08;
      d.pos.y += (Math.random() - 0.5) * 0.08;
      d.pos.z += (Math.random() - 0.5) * 0.08;

      const s = speed * (0.35 + Math.random() * 0.95);
      d.vel.set(
        baseDir.x + (Math.random() - 0.5) * spread * 1.4,
        baseDir.y + (Math.random() - 0.25) * spread * 1.2 + 0.18,
        baseDir.z + (Math.random() - 0.5) * spread * 1.4
      ).normalize().multiplyScalar(s);

      d.scale = 0.55 + Math.random() * 1.35;
      d.life = 0;
      d.maxLife = 0.9 + Math.random() * 1.1;
    }

    // Immediate nearby wall splatter check if shot near a concrete column or wall!
    if (boxes) {
      for (const b of boxes) {
        if (!b.allowWallBlood) continue;
        const cx = Math.max(b.minX, Math.min(origin.x, b.maxX));
        const cy = Math.max(b.minY, Math.min(origin.y, b.maxY));
        const cz = Math.max(b.minZ, Math.min(origin.z, b.maxZ));
        const dist = Math.hypot(origin.x - cx, origin.y - cy, origin.z - cz);
        if (dist < 2.2) {
          const toWall = _v2.set(cx - origin.x, cy - origin.y, cz - origin.z).normalize();
          if (toWall.dot(baseDir) > 0.25) {
            const normal = new THREE.Vector3(
              cx === b.minX ? -1 : cx === b.maxX ? 1 : 0,
              0,
              cz === b.minZ ? -1 : cz === b.maxZ ? 1 : 0
            );
            if (normal.lengthSq() > 0.1) {
              normal.normalize();
              this.placeWallDecal(
                new THREE.Vector3(cx, Math.max(0.25, Math.min(b.maxY - 0.18, origin.y + (Math.random() - 0.5) * 0.35)), cz),
                normal,
                0.55 + Math.random() * 0.55
              );
            }
          }
        }
      }
    }
  }

  public spawnGoreChunks(origin: THREE.Vector3, dir: THREE.Vector3, count: number, power = 6.5): void {
    const base = _v1.copy(dir).normalize();
    for (let i = 0; i < count; i++) {
      const idx = this.chunkCursor;
      this.chunkCursor = (this.chunkCursor + 1) % MAX_CHUNKS;
      const ch = this.chunks[idx];
      ch.active = true;
      ch.pos.copy(origin);
      ch.pos.x += (Math.random() - 0.5) * 0.12;
      ch.pos.y += (Math.random() - 0.5) * 0.12;
      ch.pos.z += (Math.random() - 0.5) * 0.12;

      ch.vel.set(
        base.x + (Math.random() - 0.5) * 1.1,
        base.y + 0.45 + Math.random() * 0.7,
        base.z + (Math.random() - 0.5) * 1.1
      ).normalize().multiplyScalar(power * (0.45 + Math.random() * 0.7));

      ch.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      ch.angVel.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
      ch.scale = 0.65 + Math.random() * 0.9;
      ch.life = 14 + Math.random() * 8;
      ch.dripTimer = 0.04;
    }
  }

  public placeWallDecal(pos: THREE.Vector3, normal: THREE.Vector3, size: number): void {
    const m = this.wallDecals[this.wallDecalCursor];
    this.wallDecalCursor = (this.wallDecalCursor + 1) % MAX_WALL_DECALS;
    m.visible = true;
    m.position.copy(pos).addScaledVector(normal, 0.018);
    _quat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    m.quaternion.copy(_quat);
    m.rotateZ((Math.random() - 0.5) * 0.55);
    m.scale.set(size, size * (0.9 + Math.random() * 0.35), 1);
  }

  public spawnShellCasing(origin: THREE.Vector3, rightDir: THREE.Vector3, upDir: THREE.Vector3, isShotgun = false): void {
    const idx = this.shellCursor;
    this.shellCursor = (this.shellCursor + 1) % MAX_SHELLS;
    const s = this.shells[idx];
    s.active = true;
    s.isShotgun = isShotgun;
    s.pos.copy(origin);
    s.vel
      .copy(rightDir)
      .multiplyScalar(2.4 + Math.random() * 1.4)
      .addScaledVector(upDir, 1.8 + Math.random() * 1.1);
    s.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    s.angVel.set((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24);
    s.life = 9.0;
    this.shellMesh.setColorAt(idx, new THREE.Color(isShotgun ? '#b02424' : '#d4ab4e'));
    if (this.shellMesh.instanceColor) this.shellMesh.instanceColor.needsUpdate = true;
  }

  public spawnConcreteSparks(pos: THREE.Vector3, normal: THREE.Vector3, count = 7): void {
    for (let i = 0; i < count; i++) {
      const idx = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const sp = this.sparks[idx];
      sp.active = true;
      sp.pos.copy(pos);
      sp.vel.set(
        normal.x + (Math.random() - 0.5) * 1.2,
        normal.y + Math.random() * 0.9,
        normal.z + (Math.random() - 0.5) * 1.2
      ).normalize().multiplyScalar(3.5 + Math.random() * 4.5);
      sp.life = 0;
      sp.maxLife = 0.16 + Math.random() * 0.18;
    }
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const geo = new THREE.BufferGeometry().setFromPoints([start.clone(), end.clone()]);
    const mat = new THREE.LineBasicMaterial({
      color: '#ffdf9e',
      transparent: true,
      opacity: 0.72,
    });
    const line = new THREE.Line(geo, mat);
    this.group.add(line);
    this.tracers.push({ line, life: 0, maxLife: 0.085 });
  }

  public spawnMuzzleFlash(pos: THREE.Vector3, intensity = 1.0): void {
    this.muzzleLight.position.copy(pos);
    this.muzzleLight.intensity = 6.5 * intensity;
    this.muzzleFlashMesh.position.copy(pos);
    this.muzzleFlashMesh.scale.setScalar(0.65 + intensity * 0.6);
    this.muzzleFlashMesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashLife = 0.055;
  }

  public spawnKnifeArc(pos: THREE.Vector3, quat: THREE.Quaternion, bloody: boolean): void {
    this.slashArcMesh.position.copy(pos);
    this.slashArcMesh.quaternion.copy(quat);
    this.slashArcMesh.visible = true;
    const mat = this.slashArcMesh.material as THREE.MeshBasicMaterial;
    mat.color.set(bloody ? '#c8141c' : '#eef1f4');
    mat.opacity = 0.72;
    this.slashArcLife = 0.16;
  }

  public update(dt: number, boxes: WorldBox[]): void {
    const gravity = -19.2;

    // 1. Update blood drops
    let dropsDirty = false;
    for (let i = 0; i < MAX_DROPS; i++) {
      const d = this.drops[i];
      if (!d.active) continue;
      dropsDirty = true;
      d.life += dt;
      d.vel.y += gravity * dt;
      d.pos.addScaledVector(d.vel, dt);

      // Hit floor -> paint permanent wet crimson splatter!
      if (d.pos.y <= 0.015) {
        this.floorBlood.paintSplatter(
          d.pos.x,
          d.pos.z,
          0.08 + d.scale * 0.11,
          d.vel.x,
          d.vel.z,
          0.72
        );
        d.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.dropMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      // Hit vertical wall/pillar -> paint wall splatter decal!
      let hitWall = false;
      for (let bIdx = 0; bIdx < boxes.length; bIdx++) {
        const b = boxes[bIdx];
        if (
          d.pos.x >= b.minX && d.pos.x <= b.maxX &&
          d.pos.y >= b.minY && d.pos.y <= b.maxY &&
          d.pos.z >= b.minZ && d.pos.z <= b.maxZ
        ) {
          if (b.allowWallBlood && Math.random() < 0.35) {
            const dl = Math.abs(d.pos.x - b.minX);
            const dr = Math.abs(b.maxX - d.pos.x);
            const df = Math.abs(d.pos.z - b.minZ);
            const db = Math.abs(b.maxZ - d.pos.z);
            const m = Math.min(dl, dr, df, db);
            const normal = new THREE.Vector3(m === dl ? -1 : m === dr ? 1 : 0, 0, m === df ? -1 : m === db ? 1 : 0);
            if (normal.lengthSq() > 0.1) {
              this.placeWallDecal(d.pos, normal, 0.32 + Math.random() * 0.42);
            }
          }
          hitWall = true;
          break;
        }
      }

      if (hitWall || d.life > d.maxLife) {
        d.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.dropMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      const spd = d.vel.length();
      _dummy.position.copy(d.pos);
      if (spd > 0.1) {
        _v1.copy(d.vel).multiplyScalar(1 / spd);
        _dummy.quaternion.setFromUnitVectors(_up, _v1);
      }
      const stretch = Math.min(3.6, 1.0 + spd * 0.24);
      _dummy.scale.set(d.scale, d.scale * stretch, d.scale);
      _dummy.updateMatrix();
      this.dropMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (dropsDirty) this.dropMesh.instanceMatrix.needsUpdate = true;

    // 2. Update gore chunks
    let chunksDirty = false;
    for (let i = 0; i < MAX_CHUNKS; i++) {
      const ch = this.chunks[i];
      if (!ch.active) continue;
      chunksDirty = true;
      ch.life -= dt;
      if (ch.life <= 0) {
        ch.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.chunkMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      ch.vel.y += gravity * dt;
      ch.pos.addScaledVector(ch.vel, dt);
      ch.rot.x += ch.angVel.x * dt;
      ch.rot.y += ch.angVel.y * dt;
      ch.rot.z += ch.angVel.z * dt;

      if (ch.pos.y < 0.045 * ch.scale) {
        ch.pos.y = 0.045 * ch.scale;
        if (Math.abs(ch.vel.y) > 1.2) {
          this.floorBlood.paintSplatter(ch.pos.x, ch.pos.z, 0.16 * ch.scale, ch.vel.x, ch.vel.z, 0.9);
          ch.vel.y *= -0.32;
        } else {
          ch.vel.y = 0;
        }
        ch.vel.x *= 0.84;
        ch.vel.z *= 0.84;
        ch.angVel.multiplyScalar(0.84);
      }

      // Dripping trail while flying
      ch.dripTimer -= dt;
      if (ch.dripTimer <= 0 && ch.vel.lengthSq() > 3.5) {
        ch.dripTimer = 0.06;
        this.spawnBloodBurst(ch.pos, _v2.set(0, -1, 0), 1, 1.2, 0.4);
      }

      _dummy.position.copy(ch.pos);
      _dummy.rotation.copy(ch.rot);
      _dummy.scale.setScalar(ch.scale);
      _dummy.updateMatrix();
      this.chunkMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (chunksDirty) this.chunkMesh.instanceMatrix.needsUpdate = true;

    // 3. Update shell casings
    let shellsDirty = false;
    for (let i = 0; i < MAX_SHELLS; i++) {
      const s = this.shells[i];
      if (!s.active) continue;
      shellsDirty = true;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.shellMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      s.vel.y += gravity * dt;
      s.pos.addScaledVector(s.vel, dt);
      s.rot.x += s.angVel.x * dt;
      s.rot.y += s.angVel.y * dt;
      s.rot.z += s.angVel.z * dt;
      if (s.pos.y < 0.015) {
        s.pos.y = 0.015;
        s.vel.y *= -0.45;
        s.vel.x *= 0.72;
        s.vel.z *= 0.72;
        s.angVel.multiplyScalar(0.7);
      }
      _dummy.position.copy(s.pos);
      _dummy.rotation.copy(s.rot);
      _dummy.scale.set(s.isShotgun ? 1.35 : 1, s.isShotgun ? 1.4 : 1, s.isShotgun ? 1.35 : 1);
      _dummy.updateMatrix();
      this.shellMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (shellsDirty) this.shellMesh.instanceMatrix.needsUpdate = true;

    // 4. Sparks
    let sparksDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sparksDirty = true;
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        sp.active = false;
        _dummy.position.set(0, -10, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      sp.vel.y += gravity * 0.6 * dt;
      sp.pos.addScaledVector(sp.vel, dt);
      const t = 1 - sp.life / sp.maxLife;
      _dummy.position.copy(sp.pos);
      _dummy.scale.setScalar(t);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (sparksDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;

    // 5. Tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life += dt;
      if (tr.life >= tr.maxLife) {
        this.group.remove(tr.line);
        tr.line.geometry.dispose();
        (tr.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        (tr.line.material as THREE.LineBasicMaterial).opacity = 0.72 * (1 - tr.life / tr.maxLife);
      }
    }

    // 6. Muzzle flash fade
    if (this.muzzleFlashLife > 0) {
      this.muzzleFlashLife -= dt;
      if (this.muzzleFlashLife <= 0) {
        this.muzzleFlashMesh.visible = false;
        this.muzzleLight.intensity = 0;
      } else {
        this.muzzleLight.intensity *= 0.65;
      }
    }

    // 7. Knife slash arc fade
    if (this.slashArcLife > 0) {
      this.slashArcLife -= dt;
      const mat = this.slashArcMesh.material as THREE.MeshBasicMaterial;
      if (this.slashArcLife <= 0) {
        this.slashArcMesh.visible = false;
        mat.opacity = 0;
      } else {
        mat.opacity = (this.slashArcLife / 0.16) * 0.72;
      }
    }
  }

  public clearAll(): void {
    this.floorBlood.clear();
    for (let i = 0; i < MAX_DROPS; i++) {
      this.drops[i].active = false;
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.dropMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.dropMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_CHUNKS; i++) {
      this.chunks[i].active = false;
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.chunkMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.chunkMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SHELLS; i++) {
      this.shells[i].active = false;
      _dummy.position.set(0, -10, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.shellMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.shellMesh.instanceMatrix.needsUpdate = true;

    for (const m of this.wallDecals) m.visible = false;
  }

  public dispose(): void {
    this.dropMesh.geometry.dispose();
    (this.dropMesh.material as THREE.Material).dispose();
    this.chunkMesh.geometry.dispose();
    (this.chunkMesh.material as THREE.Material).dispose();
    this.shellMesh.geometry.dispose();
    (this.shellMesh.material as THREE.Material).dispose();
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.decalGeo.dispose();
    this.decalMat.dispose();
    this.decalTex.dispose();
    this.slashArcMesh.geometry.dispose();
    (this.slashArcMesh.material as THREE.Material).dispose();
    this.muzzleFlashMesh.geometry.dispose();
    (this.muzzleFlashMesh.material as THREE.Material).dispose();
  }
}
