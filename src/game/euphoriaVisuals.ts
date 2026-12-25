import * as THREE from 'three';
import type { EuphoriaCharacter } from './euphoriaCharacter';
import type { HitZone } from './types';

const VARIANT_PALETTES = [
  { jacket: '#c9782b', vest: '#2a3036', pants: '#343c44', skin: '#c9a68b', accent: '#e0a943', boot: '#1d2024' },
  { jacket: '#4d5d53', vest: '#252a2d', pants: '#2f3438', skin: '#d1ad91', accent: '#b2a898', boot: '#1d1f22' },
  { jacket: '#78343d', vest: '#24272c', pants: '#2e333a', skin: '#b98d72', accent: '#d2c8bc', boot: '#1b1d20' },
  { jacket: '#a69a82', vest: '#33383e', pants: '#30343a', skin: '#cca385', accent: '#d07a32', boot: '#1f2124' },
];

const BLOOD_COLOR = new THREE.Color('#6f0407');
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

interface LimbSeg {
  group: THREE.Group;
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  zone: HitZone;
}

function orientSegment(group: THREE.Group, a: THREE.Vector3, b: THREE.Vector3): void {
  _v1.subVectors(b, a);
  const len = _v1.length();
  if (len < 1e-4) return;
  group.position.copy(a).add(b).multiplyScalar(0.5);
  _v2.copy(_v1).multiplyScalar(1 / len);
  _quat.setFromUnitVectors(_up, _v2);
  group.quaternion.copy(_quat);
  group.scale.set(1, len, 1);
}

export class EuphoriaVisual {
  public readonly group = new THREE.Group();

  private pelvisGroup: THREE.Group;
  private chestGroup: THREE.Group;
  private headGroup: THREE.Group;
  private upperArmL: LimbSeg;
  private foreArmL: LimbSeg;
  private upperArmR: LimbSeg;
  private foreArmR: LimbSeg;
  private thighL: LimbSeg;
  private shinL: LimbSeg;
  private thighR: LimbSeg;
  private shinR: LimbSeg;
  private neckMesh: THREE.Mesh;

  private bootL: THREE.Group;
  private bootR: THREE.Group;
  private handL: THREE.Group;
  private handR: THREE.Group;

  private matBelly: THREE.MeshStandardMaterial;
  private baseBelly: THREE.Color;
  private matChest: THREE.MeshStandardMaterial;
  private baseChest: THREE.Color;
  private matHead: THREE.MeshStandardMaterial;
  private baseHead: THREE.Color;

  constructor(char: EuphoriaCharacter) {
    const pal = VARIANT_PALETTES[char.variant % VARIANT_PALETTES.length];
    const vestMat = new THREE.MeshStandardMaterial({ color: pal.vest, roughness: 0.72, metalness: 0.18 });
    const bootMat = new THREE.MeshStandardMaterial({ color: pal.boot, roughness: 0.48, metalness: 0.2 });
    const trimMat = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.42, metalness: 0.35 });
    const visorMat = new THREE.MeshPhysicalMaterial({
      color: '#181e24',
      roughness: 0.1,
      metalness: 0.88,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });

    this.baseBelly = new THREE.Color(pal.pants);
    this.matBelly = new THREE.MeshStandardMaterial({ color: pal.pants, roughness: 0.84, metalness: 0.04 });

    this.baseChest = new THREE.Color(pal.jacket);
    this.matChest = new THREE.MeshStandardMaterial({ color: pal.jacket, roughness: 0.82, metalness: 0.04 });

    this.baseHead = new THREE.Color(pal.skin);
    this.matHead = new THREE.MeshStandardMaterial({ color: pal.skin, roughness: 0.74, metalness: 0.02 });

    // 1. Pelvis / Waist / Belt
    this.pelvisGroup = new THREE.Group();
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.24, 12), this.matBelly);
    waist.scale.set(1.16, 1.0, 0.78);
    waist.position.y = 0.04;
    waist.castShadow = true;
    waist.receiveShadow = true;
    this.pelvisGroup.add(waist);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.055, 12), bootMat);
    belt.scale.set(1.17, 1.0, 0.82);
    belt.position.y = 0.02;
    this.pelvisGroup.add(belt);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.048, 0.028), trimMat);
    buckle.position.set(0, 0.02, 0.135);
    this.pelvisGroup.add(buckle);
    this.group.add(this.pelvisGroup);

    // 2. Chest / Tactical Vest / Shoulder Harness
    this.chestGroup = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.145, 0.34, 12), this.matChest);
    torso.scale.set(1.18, 1.0, 0.76);
    torso.position.y = -0.05;
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.chestGroup.add(torso);

    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.23), vestMat);
    vest.position.set(0, -0.02, 0);
    vest.castShadow = true;
    this.chestGroup.add(vest);

    for (const sx of [-0.125, 0.125]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.32, 0.245), trimMat);
      strap.position.set(sx, -0.02, 0);
      this.chestGroup.add(strap);
    }

    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.13, 0.025), trimMat);
    plate.position.set(0, 0.01, 0.122);
    this.chestGroup.add(plate);

    // Rounded shoulders attached to torso
    for (const sx of [-0.21, 0.21]) {
      const shCap = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), this.matChest);
      shCap.position.set(sx, 0.04, 0);
      shCap.castShadow = true;
      this.chestGroup.add(shCap);
    }
    this.group.add(this.chestGroup);

    // Neck cylinder
    this.neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.064, 1, 9), this.matHead);
    this.neckMesh.castShadow = true;
    this.group.add(this.neckMesh);

    // 3. Multi-part Head + Helmet + Ballistic Visor
    this.headGroup = new THREE.Group();
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 12), this.matHead);
    skull.scale.set(0.92, 1.12, 1.0);
    skull.castShadow = true;
    this.headGroup.add(skull);

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.126, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      vestMat
    );
    helmet.position.y = 0.018;
    helmet.scale.set(0.96, 1.06, 1.04);
    helmet.castShadow = true;
    this.headGroup.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.072, 0.095), visorMat);
    visor.position.set(0, 0.016, 0.085);
    this.headGroup.add(visor);

    for (const sx of [-0.115, 0.115]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.034, 10), trimMat);
      ear.rotation.z = Math.PI / 2;
      ear.position.set(sx, 0.006, -0.005);
      this.headGroup.add(ear);
    }
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.034, 0.075), vestMat);
    jaw.position.set(0, -0.095, 0.068);
    this.headGroup.add(jaw);
    this.group.add(this.headGroup);

    // 4. Composite Limb Helpers
    const makeLimb = (rTop: number, rBot: number, colorHex: string, zone: HitZone, kind: 'upperArm' | 'foreArm' | 'thigh' | 'shin'): LimbSeg => {
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.84, metalness: 0.04 });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(rBot, rTop, 1, 10), mat);
      cyl.castShadow = true;
      cyl.receiveShadow = true;
      g.add(cyl);

      // Joint spheres so elbows/knees bend seamlessly at any angle!
      const jointCap = new THREE.Mesh(new THREE.SphereGeometry(rBot * 1.04, 8, 8), kind === 'shin' || kind === 'upperArm' ? vestMat : mat);
      jointCap.position.y = 0.48;
      g.add(jointCap);

      if (kind === 'shin') {
        const kneePad = new THREE.Mesh(new THREE.BoxGeometry(rTop * 1.55, 0.22, rTop * 1.25), vestMat);
        kneePad.position.set(0, -0.44, rTop * 0.65);
        g.add(kneePad);
      } else if (kind === 'foreArm') {
        const cuff = new THREE.Mesh(new THREE.CylinderGeometry(rBot * 1.02, rBot * 1.02, 0.16, 10), vestMat);
        cuff.position.y = 0.36;
        g.add(cuff);
      }

      this.group.add(g);
      return { group: g, mat, baseColor: new THREE.Color(colorHex), zone };
    };

    this.upperArmL = makeLimb(0.064, 0.052, pal.jacket, 'armL', 'upperArm');
    this.foreArmL = makeLimb(0.052, 0.040, pal.jacket, 'armL', 'foreArm');
    this.upperArmR = makeLimb(0.064, 0.052, pal.jacket, 'armR', 'upperArm');
    this.foreArmR = makeLimb(0.052, 0.040, pal.jacket, 'armR', 'foreArm');

    this.thighL = makeLimb(0.088, 0.068, pal.pants, 'legL', 'thigh');
    this.shinL = makeLimb(0.068, 0.052, pal.pants, 'legL', 'shin');
    this.thighR = makeLimb(0.088, 0.068, pal.pants, 'legR', 'thigh');
    this.shinR = makeLimb(0.068, 0.052, pal.pants, 'legR', 'shin');

    // 5. Combat Boots
    const makeBoot = () => {
      const bg = new THREE.Group();
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 0.23), bootMat);
      sole.position.set(0, -0.02, 0.055);
      sole.castShadow = true;
      bg.add(sole);
      const toe = new THREE.Mesh(new THREE.BoxGeometry(0.102, 0.042, 0.08), trimMat);
      toe.position.set(0, -0.032, 0.145);
      bg.add(toe);
      return bg;
    };
    this.bootL = makeBoot();
    this.bootR = makeBoot();
    this.group.add(this.bootL, this.bootR);

    // 6. Gloved Hands with flat bracing palms (clearly visible catching falls!)
    const makeHand = () => {
      const hg = new THREE.Group();
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.032, 0.105), bootMat);
      palm.castShadow = true;
      hg.add(palm);
      const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.042, 0.05), trimMat);
      wrist.position.set(0, 0.008, -0.05);
      hg.add(wrist);
      return hg;
    };
    this.handL = makeHand();
    this.handR = makeHand();
    this.group.add(this.handL, this.handR);
  }

  public sync(char: EuphoriaCharacter): void {
    const j = char.joints;

    this.pelvisGroup.position.copy(j.pelvis);
    this.pelvisGroup.quaternion.copy(j.pelvisQuat);

    this.chestGroup.position.copy(j.chest);
    this.chestGroup.quaternion.copy(j.chestQuat);

    this.headGroup.position.copy(j.head);
    this.headGroup.quaternion.copy(j.headQuat);

    // Orient neck cleanly between chest & head
    _v1.subVectors(j.head, j.chest);
    const nLen = Math.max(0.05, _v1.length());
    this.neckMesh.position.copy(j.chest).add(j.head).multiplyScalar(0.5);
    this.neckMesh.quaternion.setFromUnitVectors(_up, _v2.copy(_v1).normalize());
    this.neckMesh.scale.set(1, nLen * 0.72, 1);

    // Limbs via exact IK joints
    orientSegment(this.upperArmL.group, j.shoulderL, j.elbowL);
    orientSegment(this.foreArmL.group, j.elbowL, j.handL);
    orientSegment(this.upperArmR.group, j.shoulderR, j.elbowR);
    orientSegment(this.foreArmR.group, j.elbowR, j.handR);

    orientSegment(this.thighL.group, j.hipL, j.kneeL);
    orientSegment(this.shinL.group, j.kneeL, j.footL);
    orientSegment(this.thighR.group, j.hipR, j.kneeR);
    orientSegment(this.shinR.group, j.kneeR, j.footR);

    // Boots stay planted flat on ground facing character yaw
    this.bootL.position.copy(j.footL);
    this.bootL.rotation.set(0, char.yaw, 0);
    this.bootR.position.copy(j.footR);
    this.bootR.rotation.set(0, char.yaw, 0);

    // Hands: flatten palms parallel to concrete floor when bracing a fall!
    this.handL.position.copy(j.handL);
    this.handR.position.copy(j.handR);
    if (char.state === 'fall_brace' || char.state === 'grounded_brace' || char.state === 'get_up' || char.state === 'collapsed') {
      this.handL.rotation.set(0, char.yaw, 0);
      this.handR.rotation.set(0, char.yaw, 0);
    } else {
      _v1.subVectors(j.handL, j.elbowL).normalize();
      this.handL.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _v1);
      _v1.subVectors(j.handR, j.elbowR).normalize();
      this.handR.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _v1);
    }

    // Dynamic blood-staining darkening on struck zones
    this.matBelly.color.copy(this.baseBelly).lerp(BLOOD_COLOR, char.bloodStain.belly * 0.78);
    this.matBelly.roughness = THREE.MathUtils.lerp(0.84, 0.24, char.bloodStain.belly);

    this.matChest.color.copy(this.baseChest).lerp(BLOOD_COLOR, char.bloodStain.chest * 0.8);
    this.matChest.roughness = THREE.MathUtils.lerp(0.82, 0.24, char.bloodStain.chest);

    const headStain = Math.max(char.bloodStain.head, char.bloodStain.neck);
    this.matHead.color.copy(this.baseHead).lerp(BLOOD_COLOR, headStain * 0.72);

    const segs = [
      this.upperArmL, this.foreArmL,
      this.upperArmR, this.foreArmR,
      this.thighL, this.shinL,
      this.thighR, this.shinR,
    ];
    for (const s of segs) {
      const st = char.bloodStain[s.zone];
      s.mat.color.copy(s.baseColor).lerp(BLOOD_COLOR, st * 0.78);
      s.mat.roughness = THREE.MathUtils.lerp(0.84, 0.26, st);
    }
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
        else m.material.dispose();
      }
    });
  }
}
