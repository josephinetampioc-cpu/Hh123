import * as THREE from 'three';
import type { EuphoriaState, HitZone, WorldBox } from './types';

export interface EuphoriaCallbacks {
  onStumble?: (char: EuphoriaCharacter) => void;
  onFootStep?: (pos: THREE.Vector3) => void;
  onHandPlant?: (pos: THREE.Vector3, intensity: number) => void;
  onBodyImpact?: (pos: THREE.Vector3, intensity: number) => void;
  onFallBrace?: (char: EuphoriaCharacter) => void;
  onBloodPool?: (x: number, z: number, radius: number, grow: boolean) => void;
  onBloodSmear?: (x1: number, z1: number, x2: number, z2: number, width: number) => void;
  onBleedDrip?: (origin: THREE.Vector3, dir: THREE.Vector3) => void;
}

export interface CharacterHitResult {
  character: EuphoriaCharacter;
  zone: HitZone;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
}

export interface FootState {
  pos: THREE.Vector3;
  homeLocalX: number;
  stepping: boolean;
  stepStart: THREE.Vector3;
  stepTarget: THREE.Vector3;
  stepProgress: number;
  stepDuration: number;
}

export interface PoseJoints {
  pelvis: THREE.Vector3;
  spine: THREE.Vector3;
  chest: THREE.Vector3;
  neck: THREE.Vector3;
  head: THREE.Vector3;
  shoulderL: THREE.Vector3;
  elbowL: THREE.Vector3;
  handL: THREE.Vector3;
  shoulderR: THREE.Vector3;
  elbowR: THREE.Vector3;
  handR: THREE.Vector3;
  hipL: THREE.Vector3;
  kneeL: THREE.Vector3;
  footL: THREE.Vector3;
  hipR: THREE.Vector3;
  kneeR: THREE.Vector3;
  footR: THREE.Vector3;
  pelvisQuat: THREE.Quaternion;
  chestQuat: THREE.Quaternion;
  headQuat: THREE.Quaternion;
}

const UPPER_LEG = 0.45;
const LOWER_LEG = 0.45;
const UPPER_ARM = 0.30;
const LOWER_ARM = 0.28;
const STAND_PELVIS_H = 0.94;
const ARENA_BOUND = 13.6;

// Reusable scratch math objects (zero GC in loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _bendDir = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _qYaw = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _closest = new THREE.Vector3();

/**
 * Exact Analytical Two-Bone Inverse Kinematics solver.
 * Guarantees crisp, solid human limbs with zero stretching or backward bending.
 */
function solveTwoBoneIK(
  root: THREE.Vector3,
  target: THREE.Vector3,
  poleWorld: THREE.Vector3,
  len1: number,
  len2: number,
  outMid: THREE.Vector3,
  outEnd: THREE.Vector3
): void {
  _toTarget.subVectors(target, root);
  let dist = _toTarget.length();
  const maxReach = (len1 + len2) * 0.992;
  const minReach = Math.abs(len1 - len2) + 0.04;

  if (dist < 1e-5) {
    _axis.set(0, -1, 0);
    dist = minReach;
  } else {
    _axis.copy(_toTarget).multiplyScalar(1 / dist);
  }

  const clamped = Math.max(minReach, Math.min(maxReach, dist));
  outEnd.copy(root).addScaledVector(_axis, clamped);

  // Law of cosines for elbow / knee angle
  const cosAngle = THREE.MathUtils.clamp(
    (len1 * len1 + clamped * clamped - len2 * len2) / (2 * len1 * clamped),
    -1,
    1
  );
  const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

  // Project pole direction perpendicular to root->target axis
  const dot = poleWorld.dot(_axis);
  _bendDir.copy(poleWorld).addScaledVector(_axis, -dot);
  if (_bendDir.lengthSq() < 1e-5) {
    _bendDir.set(1, 0, 0).cross(_axis);
    if (_bendDir.lengthSq() < 1e-5) _bendDir.set(0, 0, 1).cross(_axis);
  }
  _bendDir.normalize();

  outMid
    .copy(root)
    .addScaledVector(_axis, len1 * cosAngle)
    .addScaledVector(_bendDir, len1 * sinAngle);
}

/**
 * Sample ground elevation including the courtyard platform & concrete stairs!
 */
export function getSupportHeightAt(x: number, z: number, currentY: number, boxes: WorldBox[]): number {
  let bestY = 0;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    // Allow stepping onto anything whose top is within step-up range of current support
    if (
      x >= b.minX - 0.16 &&
      x <= b.maxX + 0.16 &&
      z >= b.minZ - 0.16 &&
      z <= b.maxZ + 0.16
    ) {
      if (b.maxY <= currentY + 0.48 && b.maxY > bestY) {
        bestY = b.maxY;
      }
    }
  }
  return bestY;
}

let nextCharId = 1;

export class EuphoriaCharacter {
  public readonly id: number;
  public readonly variant: number;
  public userData: { visuals?: unknown } = {};

  // Primary inverted-pendulum body state
  public pos = new THREE.Vector3(); // Pelvis world position
  public vel = new THREE.Vector3();
  public yaw = 0;
  public yawVel = 0;

  // Dynamic torso tilt (spring-damper upright balance!)
  public pitch = 0; // + forward lean, - backward lean
  public pitchVel = 0;
  public roll = 0; // + right lean, - left lean
  public rollVel = 0;

  // Upper spine twist & pain hunch
  public chestPitchOffset = 0;
  public chestRollOffset = 0;
  public chestYawOffset = 0;
  public headPitch = 0;
  public headPitchVel = 0;
  public headRoll = 0;
  public headRollVel = 0;

  // Euphoria state machine
  public state: EuphoriaState = 'balance';
  public stateTime = 0;
  public fallDir: 'forward' | 'backward' | 'left' | 'right' = 'forward';
  public bracedThisFall = false;
  public handsPlantedL = false;
  public handsPlantedR = false;
  public handPlantPosL = new THREE.Vector3();
  public handPlantPosR = new THREE.Vector3();
  public groundY = 0;
  public stumbleEnergy = 0; // accumulates from shots/pushes; high -> active two-handed fall!
  public wobblePhase: number;
  public lastHandHitTime = 0;

  // Health & Wound Grabbing
  public health = 100;
  public maxHealth = 100;
  public activeWoundZone: HitZone | null = null;
  public activeWoundLocal = new THREE.Vector3(0, 0.25, 0.14);
  public woundHoldTimer = 0;
  public woundIntensity = 0; // 0..1 smooth blend
  public woundBleedTimer = 0;
  public limpSide: 'L' | 'R' | null = null;
  public limpTimer = 0;
  public bloodPoolAccum = 0;
  public bloodStain: Record<HitZone, number> = {
    head: 0,
    neck: 0,
    chest: 0,
    belly: 0,
    armL: 0,
    armR: 0,
    legL: 0,
    legR: 0,
  };

  // Smooth IK hand tracking targets (lerped for weighty organic motion!)
  private currentHandL = new THREE.Vector3();
  private currentHandR = new THREE.Vector3();
  private targetHandL = new THREE.Vector3();
  private targetHandR = new THREE.Vector3();

  // Dynamic foot stepping planner
  public footL: FootState;
  public footR: FootState;
  private lastStepSide: 'L' | 'R' = 'R';
  private windmillPhase = 0;

  // Fleeing sprint AI (used for dramatic live menu background!)
  public fleeing = false;
  public fleeTarget = new THREE.Vector3();
  public fleeSpeed = 3.6;
  private runArmPhase = 0;
  private fleePauseTimer = 0;

  // Final solved joint positions for rendering & raycasting
  public joints: PoseJoints;

  constructor(spawnX: number, spawnY: number, spawnZ: number, yaw = 0, variant = 0) {
    this.id = nextCharId++;
    this.variant = variant;
    this.yaw = yaw;
    this.wobblePhase = Math.random() * Math.PI * 2;
    this.groundY = spawnY;
    this.pos.set(spawnX, spawnY + STAND_PELVIS_H, spawnZ);

    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const makeFoot = (localX: number): FootState => {
      const fx = spawnX + localX * c;
      const fz = spawnZ - localX * s;
      const p = new THREE.Vector3(fx, spawnY, fz);
      return {
        pos: p.clone(),
        homeLocalX: localX,
        stepping: false,
        stepStart: p.clone(),
        stepTarget: p.clone(),
        stepProgress: 0,
        stepDuration: 0.25,
      };
    };

    this.footL = makeFoot(-0.14);
    this.footR = makeFoot(0.14);

    this.joints = {
      pelvis: new THREE.Vector3(),
      spine: new THREE.Vector3(),
      chest: new THREE.Vector3(),
      neck: new THREE.Vector3(),
      head: new THREE.Vector3(),
      shoulderL: new THREE.Vector3(),
      elbowL: new THREE.Vector3(),
      handL: new THREE.Vector3(),
      shoulderR: new THREE.Vector3(),
      elbowR: new THREE.Vector3(),
      handR: new THREE.Vector3(),
      hipL: new THREE.Vector3(),
      kneeL: new THREE.Vector3(),
      footL: new THREE.Vector3(),
      hipR: new THREE.Vector3(),
      kneeR: new THREE.Vector3(),
      footR: new THREE.Vector3(),
      pelvisQuat: new THREE.Quaternion(),
      chestQuat: new THREE.Quaternion(),
      headQuat: new THREE.Quaternion(),
    };

    this.fleeSpeed = 3.1 + Math.random() * 1.15;
    this.runArmPhase = Math.random() * Math.PI * 2;
    this.pickNewFleeTarget();

    this.solvePose(0.016, 0, true);
  }

  public setFleeing(enabled: boolean): void {
    this.fleeing = enabled;
    if (enabled) this.pickNewFleeTarget();
  }

  private pickNewFleeTarget(): void {
    // Pick a waypoint across the courtyard away from current position
    let bestX = 0;
    let bestZ = 0;
    for (let i = 0; i < 6; i++) {
      const tx = (Math.random() - 0.5) * 19.5;
      const tz = (Math.random() - 0.5) * 17.5 - 1.0;
      const dist = Math.hypot(tx - this.pos.x, tz - this.pos.z);
      if (dist > 6.5) {
        bestX = tx;
        bestZ = tz;
        break;
      }
      bestX = tx;
      bestZ = tz;
    }
    this.fleeTarget.set(bestX, this.groundY, bestZ);
  }

  public getStateLabel(): string {
    switch (this.state) {
      case 'balance':
        return this.woundHoldTimer > 0.2 ? 'Holding Wound' : 'Balanced';
      case 'stumble':
        return this.woundHoldTimer > 0.2 ? 'Stumbling · Grabbing Wound' : 'Stumbling';
      case 'fall_brace':
        return 'Bracing Fall';
      case 'grounded_brace':
        return 'Caught Fall';
      case 'get_up':
        return 'Getting Up';
      case 'collapsed':
        return 'Down';
    }
  }

  private updateFacingBasis(): void {
    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  private classifyFallDirection(dirX: number, dirZ: number): 'forward' | 'backward' | 'left' | 'right' {
    this.updateFacingBasis();
    const fDot = dirX * _fwd.x + dirZ * _fwd.z;
    const rDot = dirX * _right.x + dirZ * _right.z;
    if (Math.abs(fDot) >= Math.abs(rDot) * 0.72) {
      return fDot >= 0 ? 'forward' : 'backward';
    }
    return rDot >= 0 ? 'right' : 'left';
  }

  public applyPush(
    dir: THREE.Vector3,
    strength: number,
    zone: HitZone,
    cb?: EuphoriaCallbacks
  ): boolean {
    if (this.state === 'collapsed') return false;
    this.updateFacingBasis();

    const horizLen = Math.hypot(dir.x, dir.z);
    const nx = horizLen > 1e-4 ? dir.x / horizLen : _fwd.x;
    const nz = horizLen > 1e-4 ? dir.z / horizLen : _fwd.z;

    // Velocity kick along push vector
    const pushMul = this.state === 'grounded_brace' ? 0.45 : 1.0;
    this.vel.x += nx * strength * pushMul;
    this.vel.z += nz * strength * pushMul;

    // Convert world push direction into local pitch/roll angular kick!
    const fDot = nx * _fwd.x + nz * _fwd.z;
    const rDot = nx * _right.x + nz * _right.z;
    const highMult = zone === 'head' || zone === 'neck' || zone === 'chest' ? 1.25 : zone === 'legL' || zone === 'legR' ? 0.75 : 1.0;

    this.pitchVel += fDot * strength * 0.85 * highMult;
    this.rollVel += rDot * strength * 0.82 * highMult;
    this.headPitchVel += fDot * strength * 1.4;
    this.headRollVel += rDot * strength * 1.2;

    // Torso spin torque when pushed on a shoulder/arm
    if (zone === 'armL') this.yawVel -= strength * 0.42;
    else if (zone === 'armR') this.yawVel += strength * 0.42;

    // Leg push buckles the knee slightly!
    if (zone === 'legL') {
      this.limpSide = 'L';
      this.limpTimer = Math.max(this.limpTimer, 1.4);
      this.vel.y -= 1.1;
    } else if (zone === 'legR') {
      this.limpSide = 'R';
      this.limpTimer = Math.max(this.limpTimer, 1.4);
      this.vel.y -= 1.1;
    }

    this.stumbleEnergy += strength * 0.42;
    const prevState = this.state;

    // If pushed super hard or already deep off-balance -> trigger active Two-Handed Fall Brace!
    if (this.state === 'balance' || this.state === 'get_up') {
      if (this.stumbleEnergy > 3.9 || strength >= 7.8) {
        this.beginFallBrace(nx, nz, cb);
      } else {
        this.state = 'stumble';
        this.stateTime = 0;
        this.triggerCatchStep(this.chooseLaggingFoot());
        cb?.onStumble?.(this);
      }
    } else if (this.state === 'stumble') {
      if (this.stumbleEnergy > 4.2 || Math.hypot(this.pitch, this.roll) > 0.76) {
        this.beginFallBrace(nx, nz, cb);
      } else {
        this.triggerCatchStep(this.chooseLaggingFoot());
      }
    }

    return prevState !== 'stumble' && this.state === 'stumble';
  }

  public applyHit(
    zone: HitZone,
    damage: number,
    impulseVec: THREE.Vector3,
    hitPoint: THREE.Vector3,
    cb?: EuphoriaCallbacks
  ): { killed: boolean; stumbled: boolean } {
    const wasAlive = this.health > 0;
    this.bloodStain[zone] = Math.min(1, this.bloodStain[zone] + 0.36);

    // Damage multiplier by anatomy
    let dmgMult = 1.0;
    if (zone === 'head' || zone === 'neck') dmgMult = 2.0;
    else if (zone === 'chest' || zone === 'belly') dmgMult = 1.15;
    else dmgMult = 0.65;

    this.health = Math.max(0, this.health - damage * dmgMult);

    // Store exact wound point relative to chest for accurate Two-Bone IK wound grabbing!
    this.activeWoundZone = zone;
    this.woundHoldTimer = Math.max(this.woundHoldTimer, 3.8);
    this.woundBleedTimer = Math.max(this.woundBleedTimer, 5.5);

    if (zone === 'chest') this.activeWoundLocal.set((Math.random() - 0.5) * 0.14, 0.25, 0.14);
    else if (zone === 'belly') this.activeWoundLocal.set((Math.random() - 0.5) * 0.14, 0.08, 0.14);
    else if (zone === 'neck') this.activeWoundLocal.set(0, 0.42, 0.09);
    else if (zone === 'head') this.activeWoundLocal.set(0, 0.54, 0.11);
    else if (zone === 'armL') this.activeWoundLocal.set(-0.24, 0.28, 0.06);
    else if (zone === 'armR') this.activeWoundLocal.set(0.24, 0.28, 0.06);
    else if (zone === 'legL') {
      this.activeWoundLocal.set(-0.15, -0.18, 0.12);
      this.limpSide = 'L';
      this.limpTimer = 4.2;
    } else if (zone === 'legR') {
      this.activeWoundLocal.set(0.15, -0.18, 0.12);
      this.limpSide = 'R';
      this.limpTimer = 4.2;
    }

    // Immediate upper-body flinch/whiplash toward hit
    const dir = _v1.copy(impulseVec);
    const mag = dir.length();
    if (mag > 1e-4) dir.multiplyScalar(1 / mag);

    // Subtle chest hunch toward bullet wound
    this.chestPitchOffset = THREE.MathUtils.clamp(this.chestPitchOffset + 0.24, -0.35, 0.55);
    this.chestRollOffset += zone === 'armL' ? -0.16 : zone === 'armR' ? 0.16 : 0;

    // Head snap back dramatically on head/neck shot
    if (zone === 'head' || zone === 'neck') {
      this.headPitchVel -= 6.8;
      this.pitchVel -= 3.2;
      this.stumbleEnergy += 2.2;
    }

    // Convert impulse into Euphoria balance disturbance!
    const pushStrength = Math.min(6.4, Math.max(2.1, mag * 0.85));
    const stumbled = this.applyPush(dir, pushStrength, zone, cb);

    // If hit hard in the chest/belly/legs while already bleeding low -> active fall with BOTH hands bracing!
    if (this.health <= 0 && this.state !== 'fall_brace' && this.state !== 'grounded_brace' && this.state !== 'collapsed') {
      this.beginFallBrace(dir.x, dir.z, cb);
    }

    // Check subtle hit offset if point hit lower/higher
    void hitPoint;
    return {
      killed: wasAlive && this.health <= 0,
      stumbled,
    };
  }

  public beginFallBrace(dirX: number, dirZ: number, cb?: EuphoriaCallbacks): void {
    this.fallDir = this.classifyFallDirection(dirX, dirZ);
    this.state = 'fall_brace';
    this.stateTime = 0;
    this.bracedThisFall = true;
    this.handsPlantedL = false;
    this.handsPlantedR = false;
    this.footL.stepping = false;
    this.footR.stepping = false;

    this.updateFacingBasis();
    const fallSpeed = 2.8;
    if (this.fallDir === 'forward') {
      this.pitchVel = Math.max(this.pitchVel, 3.6);
      this.vel.x += _fwd.x * fallSpeed;
      this.vel.z += _fwd.z * fallSpeed;
    } else if (this.fallDir === 'backward') {
      this.pitchVel = Math.min(this.pitchVel, -3.4);
      this.vel.x -= _fwd.x * fallSpeed * 0.85;
      this.vel.z -= _fwd.z * fallSpeed * 0.85;
    } else if (this.fallDir === 'right') {
      this.rollVel = Math.max(this.rollVel, 3.6);
      this.vel.x += _right.x * fallSpeed * 0.85;
      this.vel.z += _right.z * fallSpeed * 0.85;
    } else {
      this.rollVel = Math.min(this.rollVel, -3.6);
      this.vel.x -= _right.x * fallSpeed * 0.85;
      this.vel.z -= _right.z * fallSpeed * 0.85;
    }

    cb?.onFallBrace?.(this);
  }

  private chooseLaggingFoot(): 'L' | 'R' {
    const projX = this.pos.x + this.vel.x * 0.25;
    const projZ = this.pos.z + this.vel.z * 0.25;
    const dL = Math.hypot(this.footL.pos.x - projX, this.footL.pos.z - projZ);
    const dR = Math.hypot(this.footR.pos.x - projX, this.footR.pos.z - projZ);
    if (this.footL.stepping) return 'R';
    if (this.footR.stepping) return 'L';
    // Alternate nicely unless one is drastically further behind
    if (Math.abs(dL - dR) < 0.14) return this.lastStepSide === 'L' ? 'R' : 'L';
    return dL > dR ? 'L' : 'R';
  }

  private triggerCatchStep(side: 'L' | 'R'): void {
    const foot = side === 'L' ? this.footL : this.footR;
    this.lastStepSide = side;
    this.updateFacingBasis();

    // Predict where CoM will be when foot lands -> classic Euphoria catch-stepping!
    const leadTime = THREE.MathUtils.clamp(0.24 + Math.hypot(this.vel.x, this.vel.z) * 0.04, 0.20, 0.36);
    const latOffset = foot.homeLocalX * (this.state === 'stumble' ? 1.25 : 1.0);
    const tx = THREE.MathUtils.clamp(
      this.pos.x + this.vel.x * leadTime + _right.x * latOffset,
      -ARENA_BOUND,
      ARENA_BOUND
    );
    const tz = THREE.MathUtils.clamp(
      this.pos.z + this.vel.z * leadTime + _right.z * latOffset,
      -ARENA_BOUND,
      ARENA_BOUND
    );

    foot.stepping = true;
    foot.stepStart.copy(foot.pos);
    foot.stepTarget.set(tx, this.groundY, tz);
    foot.stepProgress = 0;
    foot.stepDuration = THREE.MathUtils.clamp(0.28 - Math.hypot(this.vel.x, this.vel.z) * 0.032, 0.16, 0.30);
  }

  public step(dt: number, elapsed: number, boxes: WorldBox[], cb?: EuphoriaCallbacks): void {
    this.stateTime += dt;
    this.woundHoldTimer = Math.max(0, this.woundHoldTimer - dt);
    this.woundBleedTimer = Math.max(0, this.woundBleedTimer - dt);
    this.limpTimer = Math.max(0, this.limpTimer - dt);
    if (this.limpTimer <= 0) this.limpSide = null;

    this.woundIntensity = THREE.MathUtils.damp(
      this.woundIntensity,
      this.woundHoldTimer > 0.1 ? 1.0 : 0.0,
      7.5,
      dt
    );
    this.stumbleEnergy = Math.max(0, this.stumbleEnergy - dt * 1.15);

    // Update exact ground height beneath pelvis (supports stairs & raised platform!)
    const prevGround = this.groundY;
    this.groundY = getSupportHeightAt(this.pos.x, this.pos.z, this.pos.y - 0.52, boxes);

    // Stepping off a ledge or high stair while stumbling triggers an active fall brace!
    if (this.state === 'stumble' && prevGround - this.groundY > 0.42) {
      this.beginFallBrace(this.vel.x, this.vel.z, cb);
    }

    this.updateFacingBasis();

    // ---- STATE MACHINE KINEMATICS ----
    if (this.state === 'balance') {
      if (this.fleeing && this.health > 0) {
        // Active panicked fleeing sprint across the courtyard!
        const toX = this.fleeTarget.x - this.pos.x;
        const toZ = this.fleeTarget.z - this.pos.z;
        const dist = Math.hypot(toX, toZ);
        if (dist < 1.35) {
          this.pickNewFleeTarget();
        } else {
          const desiredYaw = Math.atan2(toX, toZ);
          let diff = desiredYaw - this.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.yaw += diff * Math.min(1, dt * 6.2);
          this.updateFacingBasis();

          const limpMult = this.limpSide ? 0.58 : this.woundHoldTimer > 0.2 ? 0.72 : 1.0;
          const runSpd = this.fleeSpeed * limpMult;
          this.vel.x = THREE.MathUtils.damp(this.vel.x, _fwd.x * runSpd, 7.5, dt);
          this.vel.z = THREE.MathUtils.damp(this.vel.z, _fwd.z * runSpd, 7.5, dt);

          this.runArmPhase += dt * (9.5 + runSpd * 1.4);
          const leanFwd = 0.22 + (this.woundIntensity * 0.14);
          const swayR = Math.sin(this.runArmPhase) * 0.06;
          this.pitchVel += ((leanFwd - this.pitch) * 24 - this.pitchVel * 6.5) * dt;
          this.rollVel += ((swayR - this.roll) * 24 - this.rollVel * 6.5) * dt;
          this.pitch += this.pitchVel * dt;
          this.roll += this.rollVel * dt;

          const strideBounce = Math.abs(Math.sin(this.runArmPhase)) * 0.055;
          const targetY = this.groundY + STAND_PELVIS_H - 0.04 + strideBounce - (this.limpSide ? 0.06 : 0);
          this.vel.y += ((targetY - this.pos.y) * 52 - this.vel.y * 9.5) * dt;
          this.pos.addScaledVector(this.vel, dt);

          if (!this.footL.stepping && !this.footR.stepping) {
            this.triggerCatchStep(this.lastStepSide === 'L' ? 'R' : 'L');
          }
        }
        this.fleePauseTimer = Math.max(0, this.fleePauseTimer - dt);
      } else {
        // Gentle upright stabilization & idle breathing sway
        const swayP = Math.sin(elapsed * 1.4 + this.wobblePhase) * 0.018;
        const swayR = Math.cos(elapsed * 1.0 + this.wobblePhase) * 0.016;

        this.pitchVel += ((swayP - this.pitch) * 28 - this.pitchVel * 7.5) * dt;
        this.rollVel += ((swayR - this.roll) * 28 - this.rollVel * 7.5) * dt;
        this.pitch += this.pitchVel * dt;
        this.roll += this.rollVel * dt;

        // Return pelvis smoothly over feet midpoint
        const midX = (this.footL.pos.x + this.footR.pos.x) * 0.5;
        const midZ = (this.footL.pos.z + this.footR.pos.z) * 0.5;
        this.vel.x += ((midX - this.pos.x) * 22 - this.vel.x * 7.0) * dt;
        this.vel.z += ((midZ - this.pos.z) * 22 - this.vel.z * 7.0) * dt;

        const targetY = this.groundY + STAND_PELVIS_H + Math.sin(elapsed * 1.9 + this.wobblePhase) * 0.012 - this.woundIntensity * 0.05;
        this.vel.y += ((targetY - this.pos.y) * 52 - this.vel.y * 9.5) * dt;
        this.pos.addScaledVector(this.vel, dt);

        // Re-center feet if slightly wide
        const errL = Math.hypot(this.footL.pos.x - (this.pos.x + _right.x * -0.14), this.footL.pos.z - (this.pos.z + _right.z * -0.14));
        const errR = Math.hypot(this.footR.pos.x - (this.pos.x + _right.x * 0.14), this.footR.pos.z - (this.pos.z + _right.z * 0.14));
        if (!this.footL.stepping && !this.footR.stepping) {
          if (errL > 0.22) this.triggerCatchStep('L');
          else if (errR > 0.22) this.triggerCatchStep('R');
        }
      }
    } else if (this.state === 'stumble') {
      // Euphoria active balance fighting!
      this.windmillPhase += dt * (7.5 + Math.hypot(this.vel.x, this.vel.z) * 2.2);

      // Horizontal friction slows stumble gently while feet fight to catch up
      const drag = Math.exp(-2.15 * dt);
      this.vel.x *= drag;
      this.vel.z *= drag;

      // Active righting spring (weaker when injured so they stagger longer!)
      const healthFactor = THREE.MathUtils.clamp(this.health / this.maxHealth, 0.42, 1.0);
      const springK = 16.5 * healthFactor;
      const dampC = 4.6;
      const targetPitch = this.woundIntensity * 0.18;
      this.pitchVel += ((targetPitch - this.pitch) * springK - this.pitchVel * dampC) * dt;
      this.rollVel += ((0 - this.roll) * springK - this.rollVel * dampC) * dt;
      this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel * dt, -0.82, 0.88);
      this.roll = THREE.MathUtils.clamp(this.roll + this.rollVel * dt, -0.78, 0.78);

      // Slightly crouched athletic stagger height (dips deeper if leg is wounded!)
      const dip = Math.min(0.18, Math.hypot(this.pitch, this.roll) * 0.22) + (this.limpSide ? 0.09 : 0);
      const targetY = this.groundY + STAND_PELVIS_H - dip;
      this.vel.y += ((targetY - this.pos.y) * 44 - this.vel.y * 8.0) * dt;

      this.pos.addScaledVector(this.vel, dt);

      // Check support distance -> launch frantic catch-steps!
      const midX = (this.footL.pos.x + this.footR.pos.x) * 0.5;
      const midZ = (this.footL.pos.z + this.footR.pos.z) * 0.5;
      const err = Math.hypot(this.pos.x + this.vel.x * 0.18 - midX, this.pos.z + this.vel.z * 0.18 - midZ);
      const speed = Math.hypot(this.vel.x, this.vel.z);

      if (!this.footL.stepping && !this.footR.stepping) {
        if (err > 0.15 || speed > 0.52) {
          this.triggerCatchStep(this.chooseLaggingFoot());
        }
      }

      // Too far tilted or stumbled too hard -> transition to Two-Handed Fall Survival!
      if (Math.hypot(this.pitch, this.roll) > 0.84 || this.stumbleEnergy > 4.6) {
        this.beginFallBrace(this.vel.x || _fwd.x * this.pitch, this.vel.z || _fwd.z * this.pitch, cb);
      } else if (this.stateTime > 0.85 && speed < 0.34 && err < 0.16 && Math.hypot(this.pitch, this.roll) < 0.22 && !this.footL.stepping && !this.footR.stepping) {
        this.state = 'balance';
        this.stateTime = 0;
      }
    } else if (this.state === 'fall_brace') {
      // Controlled active fall where BOTH HANDS reach directly to the ground to survive!
      const fallDrag = Math.exp(-2.8 * dt);
      this.vel.x *= fallDrag;
      this.vel.z *= fallDrag;

      // Drive torso angle down toward braced push-up/sit-up angle
      let targetPitch = 0;
      let targetRoll = 0;
      let targetY = this.groundY + 0.34;
      if (this.fallDir === 'forward') {
        targetPitch = 1.24; // ~71 deg forward supported by BOTH hands!
        targetY = this.groundY + 0.33;
      } else if (this.fallDir === 'backward') {
        targetPitch = -1.08; // seated brace catching backward with BOTH palms behind hips!
        targetY = this.groundY + 0.24;
      } else if (this.fallDir === 'right') {
        targetPitch = 0.65;
        targetRoll = 0.92;
        targetY = this.groundY + 0.30;
      } else {
        targetPitch = 0.65;
        targetRoll = -0.92;
        targetY = this.groundY + 0.30;
      }

      this.pitchVel += ((targetPitch - this.pitch) * 14 - this.pitchVel * 4.5) * dt;
      this.rollVel += ((targetRoll - this.roll) * 14 - this.rollVel * 4.5) * dt;
      this.pitch += this.pitchVel * dt;
      this.roll += this.rollVel * dt;

      // Gravity pull downward until palms catch the fall
      this.vel.y -= 13.8 * dt;
      this.pos.addScaledVector(this.vel, dt);

      // Floor catch! Both hands slam down first and cushion pelvis nicely above ground
      if (this.pos.y <= targetY) {
        const impactSpd = Math.abs(this.vel.y);
        this.pos.y = targetY;
        this.vel.y = 0;
        this.handsPlantedL = true;
        this.handsPlantedR = true;
        cb?.onHandPlant?.(this.currentHandL, Math.min(1, impactSpd / 5.5));
        cb?.onHandPlant?.(this.currentHandR, Math.min(1, impactSpd / 5.5));
        cb?.onBodyImpact?.(this.pos, Math.min(1, impactSpd / 6.5));
        this.state = 'grounded_brace';
        this.stateTime = 0;
      }
    } else if (this.state === 'grounded_brace') {
      // Holding body off concrete on BOTH HANDS! Subtle elbow dip/cushion & breathing!
      this.vel.x *= Math.exp(-9 * dt);
      this.vel.z *= Math.exp(-9 * dt);
      this.pos.addScaledVector(this.vel, dt);

      // Shock-absorbing elbow bounce right after landing
      const absorb = Math.exp(-this.stateTime * 6.0) * Math.sin(this.stateTime * 11.0) * 0.055;
      const breath = Math.sin(elapsed * 2.6 + this.wobblePhase) * 0.014;

      if (this.fallDir === 'forward' || this.fallDir === 'left' || this.fallDir === 'right') {
        const baseY = this.groundY + (this.health <= 0 ? 0.19 : 0.31);
        this.pos.y = THREE.MathUtils.damp(this.pos.y, baseY - Math.max(0, absorb) + breath, 11, dt);
        this.pitch = THREE.MathUtils.damp(this.pitch, this.health <= 0 ? 1.44 : 1.18 + absorb * 1.4, 8, dt);
        this.roll = THREE.MathUtils.damp(this.roll, this.fallDir === 'right' ? 0.35 : this.fallDir === 'left' ? -0.35 : 0, 7, dt);
      } else {
        // Seated backward brace supported by both palms behind back
        const baseY = this.groundY + (this.health <= 0 ? 0.18 : 0.23);
        this.pos.y = THREE.MathUtils.damp(this.pos.y, baseY + breath * 0.5, 11, dt);
        this.pitch = THREE.MathUtils.damp(this.pitch, this.health <= 0 ? -1.42 : -0.96, 8, dt);
        this.roll = THREE.MathUtils.damp(this.roll, 0, 7, dt);
      }

      if (this.health <= 0 && this.stateTime > 1.35) {
        this.state = 'collapsed';
        this.stateTime = 0;
      } else if (this.health > 0 && this.stateTime > 1.75) {
        this.state = 'get_up';
        this.stateTime = 0;
      }
    } else if (this.state === 'get_up') {
      // Push up smoothly off BOTH planted hands back onto feet!
      const p = THREE.MathUtils.clamp(this.stateTime / 1.35, 0, 1);
      const ease = p * p * (3 - 2 * p);

      this.pos.y = THREE.MathUtils.lerp(this.pos.y, this.groundY + STAND_PELVIS_H, Math.min(1, dt * (4.2 + ease * 4.5)));
      this.pitch = THREE.MathUtils.damp(this.pitch, 0.14 * (1 - ease), 6.2, dt);
      this.roll = THREE.MathUtils.damp(this.roll, 0, 7.0, dt);
      this.vel.x *= Math.exp(-6 * dt);
      this.vel.z *= Math.exp(-6 * dt);

      // Re-pull feet under pelvis as hips rise
      const homeLx = this.pos.x + _right.x * -0.14;
      const homeLz = this.pos.z + _right.z * -0.14;
      const homeRx = this.pos.x + _right.x * 0.14;
      const homeRz = this.pos.z + _right.z * 0.14;
      this.footL.pos.x = THREE.MathUtils.damp(this.footL.pos.x, homeLx, 5.2, dt);
      this.footL.pos.z = THREE.MathUtils.damp(this.footL.pos.z, homeLz, 5.2, dt);
      this.footL.pos.y = this.groundY;
      this.footR.pos.x = THREE.MathUtils.damp(this.footR.pos.x, homeRx, 5.2, dt);
      this.footR.pos.z = THREE.MathUtils.damp(this.footR.pos.z, homeRz, 5.2, dt);
      this.footR.pos.y = this.groundY;

      if (p >= 1.0) {
        this.state = 'balance';
        this.stateTime = 0;
        this.handsPlantedL = false;
        this.handsPlantedR = false;
        this.stumbleEnergy = 0;
      }
    } else if (this.state === 'collapsed') {
      // Resting cleanly braced/slumped (no spaghetti jitter!)
      const targetY = this.groundY + 0.16;
      this.pos.y = THREE.MathUtils.damp(this.pos.y, targetY, 8, dt);
      this.pitch = THREE.MathUtils.damp(this.pitch, this.fallDir === 'backward' ? -1.48 : 1.48, 5, dt);
      this.roll = THREE.MathUtils.damp(this.roll, 0, 5, dt);
      this.vel.multiplyScalar(Math.exp(-8 * dt));
    }

    // Clamp inside courtyard & resolve horizontal wall collisions (so stumbling bounces cleanly off pillars/walls!)
    this.resolveObstacles(boxes, cb);

    // Yaw spin damping
    this.yaw += this.yawVel * dt;
    this.yawVel *= Math.exp(-5.5 * dt);

    // Spine & Head spring recovery
    this.chestPitchOffset = THREE.MathUtils.damp(this.chestPitchOffset, this.woundIntensity * 0.22, 6.5, dt);
    this.chestRollOffset = THREE.MathUtils.damp(this.chestRollOffset, 0, 5.5, dt);
    this.chestYawOffset = THREE.MathUtils.damp(this.chestYawOffset, 0, 5.5, dt);

    this.headPitchVel += ((-this.headPitch) * 26 - this.headPitchVel * 6.5) * dt;
    this.headRollVel += ((-this.headRoll) * 26 - this.headRollVel * 6.5) * dt;
    this.headPitch = THREE.MathUtils.clamp(this.headPitch + this.headPitchVel * dt, -0.7, 0.7);
    this.headRoll = THREE.MathUtils.clamp(this.headRoll + this.headRollVel * dt, -0.55, 0.55);

    // Advance stepping feet trajectories
    this.updateFoot(this.footL, boxes, dt, cb);
    this.updateFoot(this.footR, boxes, dt, cb);

    // Bleeding drips & expanding floor pool while wounded / down
    this.updateBleeding(dt, cb);

    // Solve final crisp hierarchical pose + Two-Bone IK limbs!
    this.solvePose(dt, elapsed, false);
  }

  private resolveObstacles(boxes: WorldBox[], cb?: EuphoriaCallbacks): void {
    if (this.pos.x < -ARENA_BOUND) {
      this.pos.x = -ARENA_BOUND;
      this.vel.x = Math.abs(this.vel.x) * 0.35;
    } else if (this.pos.x > ARENA_BOUND) {
      this.pos.x = ARENA_BOUND;
      this.vel.x = -Math.abs(this.vel.x) * 0.35;
    }
    if (this.pos.z < -ARENA_BOUND) {
      this.pos.z = -ARENA_BOUND;
      this.vel.z = Math.abs(this.vel.z) * 0.35;
    } else if (this.pos.z > ARENA_BOUND) {
      this.pos.z = ARENA_BOUND;
      this.vel.z = -Math.abs(this.vel.z) * 0.35;
    }

    const r = 0.34;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      // Skip boxes clearly below hip (stairs/platform/low barriers we can step on)
      if (b.maxY <= this.groundY + 0.42) continue;

      const cx = Math.max(b.minX, Math.min(this.pos.x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(this.pos.z, b.maxZ));
      const dx = this.pos.x - cx;
      const dz = this.pos.z - cz;
      const dSq = dx * dx + dz * dz;

      if (dSq < r * r && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        this.pos.x = cx + nx * r;
        this.pos.z = cz + nz * r;

        // Low tripping barrier! Knees catch lip -> fall forward using BOTH hands!
        const impactSpd = -(this.vel.x * nx + this.vel.z * nz);
        if (b.maxY > this.groundY + 0.42 && b.maxY < this.groundY + 0.95 && this.state === 'stumble' && impactSpd > 1.2) {
          this.beginFallBrace(-nx, -nz, cb);
        }

        if (impactSpd > 0) {
          this.vel.x += nx * impactSpd * 1.28;
          this.vel.z += nz * impactSpd * 1.28;
          if (impactSpd > 2.2) cb?.onBodyImpact?.(this.pos, Math.min(1, impactSpd / 6.0));
        }
      }
    }
  }

  private updateFoot(foot: FootState, boxes: WorldBox[], dt: number, cb?: EuphoriaCallbacks): void {
    if (this.state === 'fall_brace' || this.state === 'grounded_brace' || this.state === 'collapsed') {
      // Legs trail organically behind body during fall
      this.updateFacingBasis();
      const sign = foot.homeLocalX < 0 ? -1 : 1;
      const trailDist = this.fallDir === 'backward' ? 0.62 : -0.68;
      const tx = this.pos.x + _fwd.x * trailDist + _right.x * (0.16 * sign);
      const tz = this.pos.z + _fwd.z * trailDist + _right.z * (0.16 * sign);
      const fy = getSupportHeightAt(tx, tz, this.pos.y, boxes);
      foot.pos.x = THREE.MathUtils.damp(foot.pos.x, tx, 6.0, dt);
      foot.pos.z = THREE.MathUtils.damp(foot.pos.z, tz, 6.0, dt);
      foot.pos.y = THREE.MathUtils.damp(foot.pos.y, fy, 9.0, dt);
      return;
    }

    if (!foot.stepping) {
      foot.pos.y = THREE.MathUtils.damp(foot.pos.y, getSupportHeightAt(foot.pos.x, foot.pos.z, this.pos.y - 0.3, boxes), 18, dt);
      return;
    }

    foot.stepProgress += dt / foot.stepDuration;
    const p = Math.min(1, foot.stepProgress);
    const smooth = p * p * (3 - 2 * p);
    const targetGround = getSupportHeightAt(foot.stepTarget.x, foot.stepTarget.z, this.pos.y - 0.3, boxes);
    const lift = Math.sin(p * Math.PI) * (this.state === 'stumble' ? 0.22 : 0.14);

    foot.pos.x = THREE.MathUtils.lerp(foot.stepStart.x, foot.stepTarget.x, smooth);
    foot.pos.z = THREE.MathUtils.lerp(foot.stepStart.z, foot.stepTarget.z, smooth);
    foot.pos.y = THREE.MathUtils.lerp(foot.stepStart.y, targetGround, smooth) + lift;

    if (p >= 1.0) {
      foot.stepping = false;
      foot.pos.y = targetGround;
      cb?.onFootStep?.(foot.pos);
    }
  }

  private updateBleeding(dt: number, cb?: EuphoriaCallbacks): void {
    if (this.woundBleedTimer > 0 && Math.random() < dt * 3.8) {
      _v1.copy(this.activeWoundLocal).applyQuaternion(this.joints.chestQuat).add(this.joints.spine);
      cb?.onBleedDrip?.(_v1, _v2.set(0, -1, 0));
    }

    if ((this.state === 'grounded_brace' || this.state === 'collapsed') && this.health < 75 && this.bloodPoolAccum < 0.72) {
      this.bloodPoolAccum += dt * 0.055;
      if (Math.random() < dt * 2.0) {
        cb?.onBloodPool?.(this.joints.chest.x, this.joints.chest.z, 0.22 + this.bloodPoolAccum * 0.62, true);
      }
    }
  }

  private solvePose(dt: number, elapsed: number, snapHands: boolean): void {
    this.updateFacingBasis();

    // 1. Pelvis transform
    this.joints.pelvis.copy(this.pos);
    _euler.set(this.pitch, this.yaw, -this.roll, 'YXZ');
    this.joints.pelvisQuat.setFromEuler(_euler);

    // 2. Spine & Chest transform (adds pain hunch + wound twist on top of pelvis!)
    _euler.set(
      this.pitch + this.chestPitchOffset,
      this.yaw + this.chestYawOffset,
      -(this.roll + this.chestRollOffset),
      'YXZ'
    );
    this.joints.chestQuat.setFromEuler(_euler);

    this.joints.spine.set(0, 0.21, 0).applyQuaternion(this.joints.pelvisQuat).add(this.joints.pelvis);
    this.joints.chest.set(0, 0.25, 0).applyQuaternion(this.joints.chestQuat).add(this.joints.spine);
    this.joints.neck.set(0, 0.14, 0).applyQuaternion(this.joints.chestQuat).add(this.joints.chest);

    _euler.set(this.pitch + this.chestPitchOffset + this.headPitch, this.yaw + this.chestYawOffset, -(this.roll + this.chestRollOffset + this.headRoll), 'YXZ');
    this.joints.headQuat.setFromEuler(_euler);
    this.joints.head.set(0, 0.15, 0).applyQuaternion(this.joints.headQuat).add(this.joints.neck);

    // 3. Shoulders & Hips sockets
    this.joints.shoulderL.set(-0.21, 0.04, 0).applyQuaternion(this.joints.chestQuat).add(this.joints.chest);
    this.joints.shoulderR.set(0.21, 0.04, 0).applyQuaternion(this.joints.chestQuat).add(this.joints.chest);
    this.joints.hipL.set(-0.12, -0.05, 0).applyQuaternion(this.joints.pelvisQuat).add(this.joints.pelvis);
    this.joints.hipR.set(0.12, -0.05, 0).applyQuaternion(this.joints.pelvisQuat).add(this.joints.pelvis);

    // 4. Solve Two-Bone Leg IK (knees always bend forward!)
    const kneePoleL = _v1.set(-0.18, 0.2, 1.0).applyQuaternion(_qYaw.setFromAxisAngle(_up, this.yaw)).normalize();
    const kneePoleR = _v2.set(0.18, 0.2, 1.0).applyQuaternion(_qYaw).normalize();

    const footTargetL = _v3.copy(this.footL.pos);
    footTargetL.y += 0.065;
    const footTargetR = _v4.copy(this.footR.pos);
    footTargetR.y += 0.065;

    solveTwoBoneIK(this.joints.hipL, footTargetL, kneePoleL, UPPER_LEG, LOWER_LEG, this.joints.kneeL, this.joints.footL);
    solveTwoBoneIK(this.joints.hipR, footTargetR, kneePoleR, UPPER_LEG, LOWER_LEG, this.joints.kneeR, this.joints.footR);

    // 5. Compute EUPHORIA ARM IK TARGETS!
    // Default relaxed arms at sides
    const restL = _v1.set(-0.28, -0.32, 0.14).applyQuaternion(this.joints.chestQuat).add(this.joints.chest);
    const restR = _v2.set(0.28, -0.32, 0.14).applyQuaternion(this.joints.chestQuat).add(this.joints.chest);

    if (this.state === 'fall_brace' || this.state === 'grounded_brace' || this.state === 'get_up') {
      // **BOTH HANDS SURVIVE THE FALL!**
      // Reach BOTH hands straight toward concrete ground ahead (or behind for backward fall!)
      const palmY = this.groundY + 0.045;
      const spreadX = 0.28;
      if (this.fallDir === 'backward') {
        // Plant BOTH hands behind hips to catch backward fall!
        this.targetHandL.set(
          this.joints.chest.x - _fwd.x * 0.36 - _right.x * spreadX,
          palmY,
          this.joints.chest.z - _fwd.z * 0.36 - _right.z * spreadX
        );
        this.targetHandR.set(
          this.joints.chest.x - _fwd.x * 0.36 + _right.x * spreadX,
          palmY,
          this.joints.chest.z - _fwd.z * 0.36 + _right.z * spreadX
        );
      } else {
        // Reach BOTH hands straight forward/down to slap and hold the concrete floor!
        const reachFwd = this.state === 'fall_brace' ? 0.56 : 0.42;
        const sideShift = this.fallDir === 'right' ? 0.16 : this.fallDir === 'left' ? -0.16 : 0;
        this.targetHandL.set(
          this.joints.chest.x + _fwd.x * reachFwd + _right.x * (-spreadX + sideShift),
          palmY,
          this.joints.chest.z + _fwd.z * reachFwd + _right.z * (-spreadX + sideShift)
        );
        this.targetHandR.set(
          this.joints.chest.x + _fwd.x * reachFwd + _right.x * (spreadX + sideShift),
          palmY,
          this.joints.chest.z + _fwd.z * reachFwd + _right.z * (spreadX + sideShift)
        );
      }

      // While pushing back up from late get-up, transition hands smoothly back up near hips
      if (this.state === 'get_up' && this.stateTime > 0.72) {
        const liftT = THREE.MathUtils.clamp((this.stateTime - 0.72) / 0.62, 0, 1);
        this.targetHandL.lerp(restL, liftT);
        this.targetHandR.lerp(restR, liftT);
      }
    } else if (this.state === 'collapsed') {
      // Resting braced hands near floor
      const palmY = this.groundY + 0.045;
      this.targetHandL.set(this.joints.chest.x - _right.x * 0.28 + _fwd.x * 0.2, palmY, this.joints.chest.z - _right.z * 0.28 + _fwd.z * 0.2);
      this.targetHandR.set(this.joints.chest.x + _right.x * 0.28 + _fwd.x * 0.2, palmY, this.joints.chest.z + _right.z * 0.28 + _fwd.z * 0.2);
    } else if (this.woundIntensity > 0.08 && this.activeWoundZone) {
      // **WOUND GRABBING!** Reach directly onto the exact spot shot/slashed while fighting to stay balanced!
      const woundWorld = _v3.copy(this.activeWoundLocal).applyQuaternion(this.joints.chestQuat).add(this.joints.spine);

      // Windmill target for the free counterbalance arm during stumble
      const wave = Math.sin(this.windmillPhase);
      const balanceL = _v4.set(-0.46, 0.08 + wave * 0.18, 0.16).applyQuaternion(this.joints.chestQuat).add(this.joints.chest);
      const balanceR = _v5.set(0.46, 0.08 - wave * 0.18, 0.16).applyQuaternion(this.joints.chestQuat).add(this.joints.chest);

      if (this.activeWoundZone === 'chest' || this.activeWoundZone === 'belly' || this.activeWoundZone === 'head' || this.activeWoundZone === 'neck') {
        if (this.state === 'stumble') {
          // One hand clamps wound tightly, other arm stretches out to save balance!
          this.targetHandR.copy(woundWorld);
          this.targetHandL.copy(balanceL);
        } else {
          // Standing wounded: BOTH hands clutch the wound tightly!
          this.targetHandL.copy(woundWorld).addScaledVector(_right, -0.055);
          this.targetHandR.copy(woundWorld).addScaledVector(_right, 0.055);
        }
      } else if (this.activeWoundZone === 'armL' || this.activeWoundZone === 'legL') {
        this.targetHandR.copy(woundWorld); // opposite hand clutches hurt left side
        this.targetHandL.copy(this.state === 'stumble' ? balanceL : restL);
      } else {
        this.targetHandL.copy(woundWorld); // opposite hand clutches hurt right side
        this.targetHandR.copy(this.state === 'stumble' ? balanceR : restR);
      }
    } else if (this.state === 'stumble') {
      // **WINDMILL COUNTERBALANCE** — both arms fling wide opposite lean to stay upright!
      const wave = Math.sin(this.windmillPhase);
      const leanBias = THREE.MathUtils.clamp(this.roll * 0.45, -0.25, 0.25);
      this.targetHandL.set(-0.48 - leanBias, 0.10 + wave * 0.22, 0.18 + Math.cos(this.windmillPhase) * 0.12)
        .applyQuaternion(this.joints.chestQuat)
        .add(this.joints.chest);
      this.targetHandR.set(0.48 - leanBias, 0.10 - wave * 0.22, 0.18 - Math.cos(this.windmillPhase) * 0.12)
        .applyQuaternion(this.joints.chestQuat)
        .add(this.joints.chest);
    } else if (this.fleeing && this.state === 'balance') {
      // Panicked sprint arm pump!
      const p = Math.sin(this.runArmPhase);
      this.targetHandL.set(-0.28, -0.06 + Math.max(0, p) * 0.14, 0.28 + p * 0.22)
        .applyQuaternion(this.joints.chestQuat)
        .add(this.joints.chest);
      this.targetHandR.set(0.28, -0.06 + Math.max(0, -p) * 0.14, 0.28 - p * 0.22)
        .applyQuaternion(this.joints.chestQuat)
        .add(this.joints.chest);
    } else {
      // Relaxed idle ready pose
      const bob = Math.sin(elapsed * 1.8 + this.wobblePhase) * 0.015;
      this.targetHandL.copy(restL);
      this.targetHandL.y += bob;
      this.targetHandR.copy(restR);
      this.targetHandR.y -= bob;
    }

    // Weighty spring damping on hand targets
    const handRate = this.state === 'fall_brace' ? 20 : this.state === 'grounded_brace' ? 16 : 12;
    if (snapHands) {
      this.currentHandL.copy(this.targetHandL);
      this.currentHandR.copy(this.targetHandR);
    } else {
      this.currentHandL.x = THREE.MathUtils.damp(this.currentHandL.x, this.targetHandL.x, handRate, dt);
      this.currentHandL.y = THREE.MathUtils.damp(this.currentHandL.y, this.targetHandL.y, handRate, dt);
      this.currentHandL.z = THREE.MathUtils.damp(this.currentHandL.z, this.targetHandL.z, handRate, dt);

      this.currentHandR.x = THREE.MathUtils.damp(this.currentHandR.x, this.targetHandR.x, handRate, dt);
      this.currentHandR.y = THREE.MathUtils.damp(this.currentHandR.y, this.targetHandR.y, handRate, dt);
      this.currentHandR.z = THREE.MathUtils.damp(this.currentHandR.z, this.targetHandR.z, handRate, dt);
    }

    // Elbow poles point outward & slightly back for natural human arms
    const elbowPoleL = _v1.set(-0.9, -0.25, -0.45).applyQuaternion(this.joints.chestQuat).normalize();
    const elbowPoleR = _v2.set(0.9, -0.25, -0.45).applyQuaternion(this.joints.chestQuat).normalize();

    solveTwoBoneIK(this.joints.shoulderL, this.currentHandL, elbowPoleL, UPPER_ARM, LOWER_ARM, this.joints.elbowL, this.joints.handL);
    solveTwoBoneIK(this.joints.shoulderR, this.currentHandR, elbowPoleR, UPPER_ARM, LOWER_ARM, this.joints.elbowR, this.joints.handR);
  }
}

export function resolveCharacterPairs(chars: EuphoriaCharacter[]): void {
  for (let i = 0; i < chars.length; i++) {
    for (let j = i + 1; j < chars.length; j++) {
      const a = chars[i];
      const b = chars[j];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const dSq = dx * dx + dz * dz;
      const minD = 0.68;
      if (dSq < minD * minD && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        const push = (minD - d) * 0.5;
        a.pos.x -= nx * push;
        a.pos.z -= nz * push;
        b.pos.x += nx * push;
        b.pos.z += nz * push;
      }
    }
  }
}

const HIT_SEGMENTS: Array<{
  a: keyof PoseJoints;
  b: keyof PoseJoints;
  radius: number;
  zone: HitZone;
}> = [
  { a: 'neck', b: 'head', radius: 0.145, zone: 'head' },
  { a: 'chest', b: 'neck', radius: 0.085, zone: 'neck' },
  { a: 'spine', b: 'chest', radius: 0.18, zone: 'chest' },
  { a: 'pelvis', b: 'spine', radius: 0.16, zone: 'belly' },
  { a: 'shoulderL', b: 'elbowL', radius: 0.075, zone: 'armL' },
  { a: 'elbowL', b: 'handL', radius: 0.068, zone: 'armL' },
  { a: 'shoulderR', b: 'elbowR', radius: 0.075, zone: 'armR' },
  { a: 'elbowR', b: 'handR', radius: 0.068, zone: 'armR' },
  { a: 'hipL', b: 'kneeL', radius: 0.095, zone: 'legL' },
  { a: 'kneeL', b: 'footL', radius: 0.085, zone: 'legL' },
  { a: 'hipR', b: 'kneeR', radius: 0.095, zone: 'legR' },
  { a: 'kneeR', b: 'footR', radius: 0.085, zone: 'legR' },
];

export function raycastCharacters(
  origin: THREE.Vector3,
  rayDir: THREE.Vector3,
  chars: EuphoriaCharacter[],
  maxDist: number
): CharacterHitResult | null {
  let best: CharacterHitResult | null = null;
  let bestDist = maxDist;

  for (const ch of chars) {
    for (const seg of HIT_SEGMENTS) {
      const pa = ch.joints[seg.a] as THREE.Vector3;
      const pb = ch.joints[seg.b] as THREE.Vector3;

      _v1.subVectors(pb, pa);
      _v2.subVectors(origin, pa);

      const a = rayDir.dot(rayDir);
      const b = rayDir.dot(_v1);
      const c = _v1.dot(_v1);
      const d = rayDir.dot(_v2);
      const e = _v1.dot(_v2);
      const denom = a * c - b * b;

      let t = 0;
      if (denom > 1e-6) t = (a * e - b * d) / denom;
      t = Math.max(0, Math.min(1, t));
      const u = (b * t - d) / a;
      if (u < 0 || u > bestDist) continue;

      _closest.copy(pa).addScaledVector(_v1, t);
      _v3.copy(origin).addScaledVector(rayDir, u);
      const distSq = _v3.distanceToSquared(_closest);

      if (distSq <= seg.radius * seg.radius) {
        bestDist = u;
        const n = _v4.subVectors(_v3, _closest);
        if (n.lengthSq() < 1e-6) n.copy(rayDir).negate();
        else n.normalize();
        best = {
          character: ch,
          zone: seg.zone,
          point: _v3.clone(),
          normal: n.clone(),
          distance: u,
        };
      }
    }
  }

  return best;
}
