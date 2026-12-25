import * as THREE from 'three';
import type { WeaponId } from './types';

export class WeaponViewModel {
  public readonly root = new THREE.Group();
  private models: Record<Exclude<WeaponId, 'grab'>, THREE.Group>;
  private activeId: WeaponId = 'pistol';
  private recoilAmt = 0;
  private pumpProgress = 0;
  private slashTimer = 0;
  private slashDir = 1;
  private isStab = false;
  private swayX = 0;
  private swayY = 0;
  private knifeBlood = 0;
  private bladeMat: THREE.MeshPhysicalMaterial;
  private shotgunPumpMesh: THREE.Mesh;
  private pistolSlideMesh: THREE.Mesh;
  private barrelTipLocal = new THREE.Vector3(0.24, -0.18, -0.78);
  private _worldTip = new THREE.Vector3();

  constructor() {
    const gunMetal = new THREE.MeshStandardMaterial({ color: '#2b3036', metalness: 0.85, roughness: 0.28 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: '#1b1e22', metalness: 0.9, roughness: 0.36 });
    const polymer = new THREE.MeshStandardMaterial({ color: '#393d42', metalness: 0.1, roughness: 0.72 });
    const wood = new THREE.MeshStandardMaterial({ color: '#6e472b', metalness: 0.05, roughness: 0.65 });
    const accent = new THREE.MeshStandardMaterial({ color: '#d07d32', metalness: 0.4, roughness: 0.45 });

    // ---- 1. 9MM PISTOL ----
    const pistol = new THREE.Group();
    const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.125, 0.054), polymer);
    pGrip.position.set(0, -0.055, 0.025);
    pGrip.rotation.x = 0.22;
    pistol.add(pGrip);

    const pFrame = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.032, 0.21), polymer);
    pFrame.position.set(0, 0.008, -0.04);
    pistol.add(pFrame);

    this.pistolSlideMesh = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.042, 0.22), gunMetal);
    this.pistolSlideMesh.position.set(0, 0.042, -0.042);
    pistol.add(this.pistolSlideMesh);

    const pBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.06, 8), darkSteel);
    pBarrel.rotation.x = Math.PI / 2;
    pBarrel.position.set(0, 0.044, -0.155);
    pistol.add(pBarrel);

    const pSight = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.012, 0.01), accent);
    pSight.position.set(0, 0.068, -0.135);
    pistol.add(pSight);
    pistol.position.set(0.28, -0.24, -0.52);

    // ---- 2. 12-GAUGE PUMP SHOTGUN ----
    const shotgun = new THREE.Group();
    const sgStock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.09, 0.24), wood);
    sgStock.position.set(0, -0.035, 0.18);
    sgStock.rotation.x = 0.16;
    shotgun.add(sgStock);

    const sgRecv = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.072, 0.24), gunMetal);
    sgRecv.position.set(0, 0.012, -0.02);
    shotgun.add(sgRecv);

    const sgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.017, 0.56, 10), darkSteel);
    sgBarrel.rotation.x = Math.PI / 2;
    sgBarrel.position.set(0, 0.038, -0.34);
    shotgun.add(sgBarrel);

    const sgTube = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.44, 10), gunMetal);
    sgTube.rotation.x = Math.PI / 2;
    sgTube.position.set(0, 0.004, -0.28);
    shotgun.add(sgTube);

    this.shotgunPumpMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.18, 10), wood);
    this.shotgunPumpMesh.rotation.x = Math.PI / 2;
    this.shotgunPumpMesh.position.set(0, -0.002, -0.24);
    shotgun.add(this.shotgunPumpMesh);

    const sgBead = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 8), accent);
    sgBead.position.set(0, 0.058, -0.60);
    shotgun.add(sgBead);
    shotgun.position.set(0.28, -0.26, -0.58);

    // ---- 3. COMPACT SMG ----
    const smg = new THREE.Group();
    const sBody = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.088, 0.31), gunMetal);
    sBody.position.set(0, 0.02, -0.04);
    smg.add(sBody);

    const sRail = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.25), darkSteel);
    sRail.position.set(0, 0.072, -0.05);
    smg.add(sRail);

    const sMag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.19, 0.046), polymer);
    sMag.position.set(0, -0.09, -0.10);
    sMag.rotation.x = -0.12;
    smg.add(sMag);

    const sGrip = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.11, 0.05), polymer);
    sGrip.position.set(0, -0.055, 0.07);
    sGrip.rotation.x = 0.24;
    smg.add(sGrip);

    const sBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 9), darkSteel);
    sBarrel.rotation.x = Math.PI / 2;
    sBarrel.position.set(0, 0.024, -0.26);
    smg.add(sBarrel);
    smg.position.set(0.27, -0.25, -0.54);

    // ---- 4. SERRATED COMBAT KNIFE (gets coated in blood!) ----
    const knife = new THREE.Group();
    const kHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.15, 8), polymer);
    kHandle.position.set(0, -0.06, 0);
    knife.add(kHandle);

    const kGuard = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.018, 0.028), darkSteel);
    kGuard.position.set(0, 0.018, 0);
    knife.add(kGuard);

    // Tapered Bowie blade via ExtrudeGeometry
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.024, 0);
    bladeShape.lineTo(0.022, 0);
    bladeShape.lineTo(0.022, 0.175);
    bladeShape.lineTo(0.0, 0.285);
    bladeShape.lineTo(-0.022, 0.205);
    bladeShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.006,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
    });
    bladeGeo.center();
    this.bladeMat = new THREE.MeshPhysicalMaterial({
      color: '#cfd6dc',
      metalness: 0.94,
      roughness: 0.16,
      clearcoat: 0.65,
      clearcoatRoughness: 0.14,
    });
    const kBlade = new THREE.Mesh(bladeGeo, this.bladeMat);
    kBlade.position.set(0, 0.16, 0);
    kBlade.rotation.y = Math.PI / 2;
    knife.add(kBlade);
    knife.position.set(0.32, -0.22, -0.46);
    knife.rotation.set(-0.35, -0.25, 0.22);

    this.models = { pistol, shotgun, smg, knife };
    Object.values(this.models).forEach((m) => this.root.add(m));
    this.setWeapon('pistol');
  }

  public setWeapon(id: WeaponId): void {
    this.activeId = id;
    (Object.keys(this.models) as Array<Exclude<WeaponId, 'grab'>>).forEach((k) => {
      this.models[k].visible = k === id;
    });
  }

  public triggerFire(recoil: number): void {
    this.recoilAmt = Math.min(1.4, this.recoilAmt + recoil * 0.55);
    if (this.activeId === 'shotgun') {
      this.pumpProgress = 1.0;
    }
  }

  public triggerKnife(stab = false): void {
    this.isStab = stab;
    this.slashTimer = stab ? 0.28 : 0.24;
    this.slashDir *= -1;
  }

  public coatKnifeBlood(amount = 0.28): void {
    this.knifeBlood = Math.min(1.0, this.knifeBlood + amount);
    const steel = new THREE.Color('#cfd6dc');
    const blood = new THREE.Color('#8a070b');
    this.bladeMat.color.copy(steel).lerp(blood, this.knifeBlood * 0.9);
    this.bladeMat.metalness = THREE.MathUtils.lerp(0.94, 0.22, this.knifeBlood);
    this.bladeMat.roughness = THREE.MathUtils.lerp(0.16, 0.12, this.knifeBlood);
    this.bladeMat.clearcoat = THREE.MathUtils.lerp(0.65, 1.0, this.knifeBlood);
  }

  public addSway(dx: number, dy: number): void {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00045, -0.055, 0.055);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00045, -0.045, 0.045);
  }

  public getMuzzleWorldPosition(): THREE.Vector3 {
    if (this.activeId === 'shotgun') this.barrelTipLocal.set(0.28, -0.21, -1.16);
    else if (this.activeId === 'smg') this.barrelTipLocal.set(0.27, -0.22, -0.88);
    else this.barrelTipLocal.set(0.28, -0.19, -0.68);
    return this._worldTip.copy(this.barrelTipLocal).applyMatrix4(this.root.matrixWorld);
  }

  public update(dt: number, elapsed: number, moveSpeed: number): void {
    this.recoilAmt = THREE.MathUtils.damp(this.recoilAmt, 0, 14, dt);
    this.swayX = THREE.MathUtils.damp(this.swayX, 0, 9, dt);
    this.swayY = THREE.MathUtils.damp(this.swayY, 0, 9, dt);

    const bobX = Math.sin(elapsed * 7.5) * 0.006 * Math.min(1, moveSpeed);
    const bobY = Math.abs(Math.cos(elapsed * 7.5)) * 0.008 * Math.min(1, moveSpeed);
    const idleY = Math.sin(elapsed * 1.8) * 0.004;

    if (this.activeId === 'pistol') {
      const m = this.models.pistol;
      m.position.set(0.28 + this.swayX + bobX, -0.24 + this.swayY + bobY + idleY, -0.52 + this.recoilAmt * 0.075);
      m.rotation.set(this.recoilAmt * 0.28, 0, 0);
      this.pistolSlideMesh.position.z = -0.042 + this.recoilAmt * 0.048;
    } else if (this.activeId === 'shotgun') {
      const m = this.models.shotgun;
      m.position.set(0.28 + this.swayX + bobX, -0.26 + this.swayY + bobY + idleY, -0.58 + this.recoilAmt * 0.11);
      m.rotation.set(this.recoilAmt * 0.34, 0, 0);
      if (this.pumpProgress > 0) {
        this.pumpProgress = Math.max(0, this.pumpProgress - dt * 2.8);
        const pumpWave = Math.sin(this.pumpProgress * Math.PI);
        this.shotgunPumpMesh.position.z = -0.24 + pumpWave * 0.095;
      }
    } else if (this.activeId === 'smg') {
      const m = this.models.smg;
      m.position.set(0.27 + this.swayX + bobX, -0.25 + this.swayY + bobY + idleY, -0.54 + this.recoilAmt * 0.045);
      m.rotation.set(this.recoilAmt * 0.14, 0, 0);
    } else if (this.activeId === 'knife') {
      const m = this.models.knife;
      if (this.slashTimer > 0) {
        this.slashTimer = Math.max(0, this.slashTimer - dt);
        const p = 1 - this.slashTimer / (this.isStab ? 0.28 : 0.24);
        const s = Math.sin(p * Math.PI);
        if (this.isStab) {
          m.position.set(0.24 - s * 0.18, -0.18 + s * 0.06, -0.44 - s * 0.32);
          m.rotation.set(-1.35, -0.05, 0.12);
        } else {
          m.position.set(0.32 - this.slashDir * (p - 0.5) * 0.56, -0.18 + s * 0.08, -0.46 - s * 0.16);
          m.rotation.set(-0.65, -0.35 + this.slashDir * (p - 0.5) * 1.4, this.slashDir * 0.72);
        }
      } else {
        m.position.set(0.32 + this.swayX + bobX, -0.22 + this.swayY + bobY + idleY, -0.46);
        m.rotation.set(-0.35, -0.25, 0.22);
      }
    }
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material.dispose();
      }
    });
  }
}
