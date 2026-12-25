import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import {
  EuphoriaCharacter,
  getSupportHeightAt,
  raycastCharacters,
  resolveCharacterPairs,
  type EuphoriaCallbacks,
} from './euphoriaCharacter';
import { EuphoriaVisual } from './euphoriaVisuals';
import { GoreSystem } from './goreSystem';
import {
  createFloorBloodCanvas,
  createSoftShadowTexture,
  createWallConcreteTextures,
  createWoodCrateTexture,
  FLOOR_WORLD_SIZE,
  type FloorBloodCanvas,
} from './textures';
import {
  DEFAULT_SETTINGS,
  WEAPON_SPECS,
  type AppScreen,
  type CameraMode,
  type GameSettings,
  type HitMarkerState,
  type HitZone,
  type HudSnapshot,
  type WeaponId,
  type WorldBox,
} from './types';
import { WeaponViewModel } from './viewModel';

interface PushDragState {
  character: EuphoriaCharacter;
  zone: HitZone;
  planeDist: number;
}

const PLAYER_EYE_H = 1.66;
const PLAYER_RADIUS = 0.42;
const PLAYER_BOUND = 13.8;

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RagdollGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;

  private audio = new SoundEngine();
  private floorBlood: FloorBloodCanvas;
  private gore: GoreSystem;
  private viewModel: WeaponViewModel;

  private boxes: WorldBox[] = [];
  private raycastWorldMeshes: THREE.Object3D[] = [];
  private characters: EuphoriaCharacter[] = [];
  private shadowPlanes: Map<number, THREE.Mesh> = new Map();
  private softShadowTex: THREE.CanvasTexture;

  private pushLine: THREE.Line;
  private pushDrag: PushDragState | null = null;

  // Game state
  private screen: AppScreen = 'menu';
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private weapon: WeaponId = 'pistol';
  private cameraMode: CameraMode = 'action'; // 'action' = true First-Person Player!
  private timeScale = 1.0;
  private targetTimeScale = 1.0;
  private hits = 0;
  private stumbles = 0;
  private bracedFalls = 0;
  private lastEvent = '';
  private lastEventStamp = 0;
  private hitMarker: HitMarkerState = { active: false, lethal: false, stamp: 0 };
  private menuShotTimer = 0.7;
  private menuRespawnTimer = 2.0;
  private menuCamAngle = 0.25;

  // First-Person Player Controller state
  private playerPos = new THREE.Vector3(0.1, 0, 5.2); // feet world position
  private playerVel = new THREE.Vector3();
  private playerYaw = 0.04;
  private playerPitch = -0.04;
  private playerGrounded = true;
  private walkBobPhase = 0;
  private walkBobAmt = 0;
  private pointerLocked = false;

  // Orbit inspect camera state
  private orbitYaw = 0.14;
  private orbitPitch = 0.34;
  private orbitDist = 8.4;
  private orbitTarget = new THREE.Vector3(0, 1.1, -1.5);

  private camShake = 0;
  private camRecoilPitch = 0;
  private desiredFov = 68;

  // Input tracking
  private keys = new Set<string>();
  private pointerNdc = new THREE.Vector2(0, 0);
  private isLmbDown = false;
  private isRmbDown = false;
  private rmbDragDist = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private fireCooldown = 0;
  private virtualMoveFwd = 0;
  private virtualMoveStrafe = 0;
  private virtualFireDown = false;
  private mobileCenterAim = false;

  // Loop & lifecycle
  private frameId = 0;
  private disposed = false;
  private lastNow = performance.now();
  private elapsed = 0;
  private hudEmitTimer = 0;
  private floorFlushTimer = 0;
  private raycaster = new THREE.Raycaster();
  private callbacks: EuphoriaCallbacks;
  private resizeObserver: ResizeObserver;

  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onWheelBound: (e: WheelEvent) => void;
  private onContextMenuBound: (e: MouseEvent) => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onPointerLockChangeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(container: HTMLElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color('#c9d2da');
    this.scene.background = skyColor;
    this.scene.fog = new THREE.Fog('#c9d2da', 24, 92);

    this.camera = new THREE.PerspectiveCamera(
      68,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.08,
      160
    );
    this.scene.add(this.camera);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight('#dce8f2', '#706a62', 0.95);
    hemi.position.set(0, 30, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff2dd', 2.15);
    sun.position.set(16, 26, 14);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    const d = 17;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 65;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight('#b9cee4', 0.72);
    rim.position.set(-18, 12, -16);
    this.scene.add(rim);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.floorBlood = createFloorBloodCanvas(maxAniso);
    this.softShadowTex = createSoftShadowTexture();
    this.gore = new GoreSystem(this.floorBlood);
    this.scene.add(this.gore.group);

    this.viewModel = new WeaponViewModel();
    this.camera.add(this.viewModel.root);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const lineMat = new THREE.LineBasicMaterial({ color: '#e8a23e', transparent: true, opacity: 0.85 });
    this.pushLine = new THREE.Line(lineGeo, lineMat);
    this.pushLine.visible = false;
    this.scene.add(this.pushLine);

    this.buildArena(maxAniso);

    this.callbacks = {
      onStumble: () => {
        this.stumbles++;
        this.setEvent('Stumbling · Balancing');
      },
      onFootStep: () => {
        this.audio.playStumbleStep();
      },
      onHandPlant: (_pos, intensity) => {
        this.audio.playBodyThud(Math.min(1, intensity * 0.9 + 0.25));
      },
      onBodyImpact: (_pos, intensity) => {
        this.audio.playBodyThud(Math.min(1, intensity));
      },
      onFallBrace: () => {
        this.bracedFalls++;
        this.setEvent('Both Hands Braced Fall');
      },
      onBloodPool: (x, z, r, grow) => {
        this.floorBlood.paintPool(x, z, r, grow);
      },
      onBloodSmear: (x1, z1, x2, z2, w) => {
        this.floorBlood.paintSmear(x1, z1, x2, z2, w);
      },
      onBleedDrip: (origin, dir) => {
        this.gore.spawnBloodBurst(origin, dir, 2, 1.8, 0.35, this.boxes);
      },
    };

    this.viewModel.root.visible = false; // hidden on live menu title screen
    this.spawnMenuFleeingActors();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    const el = this.renderer.domElement;
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onWheelBound = this.handleWheel.bind(this);
    this.onContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onPointerLockChangeBound = () => {
      this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
      if (this.pointerLocked) {
        this.pointerNdc.set(0, 0);
      }
      this.emitHud();
    };
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.emitHud();
    };
    this.onContextRestoredBound = () => this.emitHud();

    el.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    el.addEventListener('wheel', this.onWheelBound, { passive: false });
    el.addEventListener('contextmenu', this.onContextMenuBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
    el.addEventListener('webglcontextlost', this.onContextLostBound);
    el.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.updateCameraAndPlayer(0.016);
    this.emitHud();
    this.startLoop();
  }

  public requestPointerLock(): void {
    try {
      if (this.cameraMode !== 'action') this.setCameraMode('action');
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // gracefully ignore in restricted sandboxes
    }
  }

  public setMobileCenterAim(enabled: boolean): void {
    this.mobileCenterAim = enabled;
    if (enabled) this.pointerNdc.set(0, 0);
  }

  public setVirtualMove(fwd: number, strafe: number): void {
    this.virtualMoveFwd = THREE.MathUtils.clamp(fwd, -1, 1);
    this.virtualMoveStrafe = THREE.MathUtils.clamp(strafe, -1, 1);
  }

  public applySettings(next: GameSettings): void {
    const prevCount = this.settings.npcCount;
    this.settings = { ...next };
    this.audio.setVolume(next.volume);
    this.audio.setMuted(next.muted);
    if (this.cameraMode === 'action' && this.screen === 'playing') {
      this.desiredFov = this.targetTimeScale < 0.7 ? next.fov - 7 : next.fov;
    }
    if (this.targetTimeScale < 0.7) {
      this.targetTimeScale = next.slowMoScale;
      this.audio.setTimeScale(next.slowMoScale);
    }
    if (this.screen === 'playing' && prevCount !== next.npcCount) {
      while (this.characters.length > next.npcCount) {
        this.removeCharacter(this.characters[this.characters.length - 1]);
      }
      while (this.characters.length < next.npcCount) {
        this.spawnRagdoll();
      }
    }
    this.emitHud();
  }

  public setScreen(next: AppScreen): void {
    this.screen = next;
    this.isLmbDown = false;
    this.virtualFireDown = false;
    this.pushDrag = null;
    this.pushLine.visible = false;

    if (next === 'menu') {
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.viewModel.root.visible = false;
      this.targetTimeScale = 1.0;
      this.timeScale = 1.0;
      this.audio.setTimeScale(1.0);
      this.desiredFov = 54;
      for (const c of [...this.characters]) this.removeCharacter(c);
      this.gore.clearAll();
      this.spawnMenuFleeingActors();
      this.menuShotTimer = 0.7;
    } else if (next === 'playing') {
      this.audio.unlock();
      for (const c of [...this.characters]) this.removeCharacter(c);
      this.gore.clearAll();
      this.hits = 0;
      this.stumbles = 0;
      this.bracedFalls = 0;
      this.targetTimeScale = 1.0;
      this.timeScale = 1.0;
      this.audio.setTimeScale(1.0);
      this.playerPos.set(0.1, 0, 5.2);
      this.playerVel.set(0, 0, 0);
      this.playerYaw = 0.04;
      this.playerPitch = -0.04;
      this.viewModel.root.visible = this.cameraMode === 'action';
      this.desiredFov = this.cameraMode === 'action' ? this.settings.fov : 58;
      this.spawnInitialTargets();
    } else if (next === 'exited') {
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.viewModel.root.visible = false;
    }

    this.emitHud();
  }

  private bloodMultiplier(): number {
    return this.settings.bloodIntensity === 'low' ? 0.45 : this.settings.bloodIntensity === 'normal' ? 0.85 : 1.35;
  }

  private spawnMenuFleeingActors(): void {
    const spots: Array<[number, number, number, number]> = [
      [-1.5, -1.8, 1.4, 0],
      [2.2, -3.2, -1.1, 1],
      [-3.8, -4.6, 0.7, 2],
      [0.6, 0.9, -2.4, 3],
      [3.5, 0.4, -0.8, 0],
    ];
    for (const [x, z, yaw, v] of spots) {
      this.spawnRagdoll(x, 0, z, yaw, v, true);
    }
  }

  public addLookDelta(dx: number, dy: number): void {
    const s = this.settings.sensitivity;
    if (this.cameraMode === 'action') {
      this.playerYaw -= dx * 0.0052 * s;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * 0.0044 * s, -1.25, 1.25);
    } else {
      this.orbitYaw -= dx * 0.0055 * s;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.0045 * s, 0.05, 1.2);
    }
    this.viewModel.addSway(dx * 0.6, dy * 0.6);
  }

  public triggerJump(): void {
    if (this.cameraMode === 'action' && this.playerGrounded) {
      this.playerVel.y = 6.2;
      this.playerGrounded = false;
    }
  }

  public setVirtualFire(down: boolean): void {
    this.audio.unlock();
    this.virtualFireDown = down;
    if (down) {
      this.firePrimary(false);
    } else {
      this.pushDrag = null;
      this.pushLine.visible = false;
    }
  }

  private buildArena(maxAniso: number): void {
    const wallTex = createWallConcreteTextures(maxAniso);
    const woodTex = createWoodCrateTexture(maxAniso);

    const concreteMat = new THREE.MeshStandardMaterial({
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.88,
      metalness: 0.04,
    });
    const darkConcreteMat = new THREE.MeshStandardMaterial({
      color: '#6e757c',
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.02,
      roughness: 0.9,
      metalness: 0.05,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.82,
      metalness: 0.02,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#434a52',
      roughness: 0.36,
      metalness: 0.82,
    });
    const hazardMat = new THREE.MeshStandardMaterial({
      color: '#c9932c',
      roughness: 0.62,
      metalness: 0.08,
    });

    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(220, 220),
      new THREE.MeshStandardMaterial({ color: '#9aa2a8', roughness: 0.95, metalness: 0 })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.02;
    apron.receiveShadow = true;
    this.scene.add(apron);

    const floorMat = new THREE.MeshStandardMaterial({
      map: this.floorBlood.colorTexture,
      roughnessMap: this.floorBlood.roughnessTexture,
      roughness: 1.0,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_WORLD_SIZE, FLOOR_WORLD_SIZE), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.raycastWorldMeshes.push(floor);

    const addBox = (
      id: string,
      cx: number,
      cy: number,
      cz: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      materialKind: WorldBox['materialKind'] = 'concrete',
      allowWallBlood = true
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(cx, cy, cz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.raycastWorldMeshes.push(mesh);
      this.boxes.push({
        id,
        minX: cx - w / 2,
        maxX: cx + w / 2,
        minY: cy - h / 2,
        maxY: cy + h / 2,
        minZ: cz - d / 2,
        maxZ: cz + d / 2,
        materialKind,
        allowWallBlood,
      });
      return mesh;
    };

    // Concrete Staircase & Raised Platform
    const platZ = -6.8;
    addBox('platform', 4.6, 0.65, platZ, 5.4, 1.3, 4.0, concreteMat, 'concrete', true);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(5.42, 0.08, 0.14), hazardMat);
    lip.position.set(4.6, 1.28, platZ + 1.98);
    this.scene.add(lip);

    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const stepH = ((i + 1) / steps) * 1.3;
      const stepZ = platZ + 2.0 + (steps - i - 0.5) * 0.62;
      addBox(`stair_${i}`, 4.6, stepH / 2, stepZ, 3.6, stepH, 0.62, darkConcreteMat, 'concrete', true);
    }

    // Pillars & Back Test Wall
    addBox('pillar_l', -3.8, 2.2, -3.2, 0.95, 4.4, 0.95, concreteMat, 'concrete', true);
    addBox('pillar_r', 1.8, 2.2, -4.8, 0.95, 4.4, 0.95, concreteMat, 'concrete', true);
    addBox('pillar_back', -6.8, 2.2, 2.2, 0.95, 4.4, 0.95, concreteMat, 'concrete', true);

    addBox('back_wall', -2.5, 1.9, -7.8, 7.6, 3.8, 0.65, concreteMat, 'concrete', true);
    const wallTrim = new THREE.Mesh(new THREE.BoxGeometry(7.64, 0.18, 0.72), darkConcreteMat);
    wallTrim.position.set(-2.5, 3.82, -7.8);
    this.scene.add(wallTrim);

    // Tripping barriers & crates
    addBox('barrier_1', -2.1, 0.34, 1.4, 2.2, 0.68, 0.44, darkConcreteMat, 'concrete', true);
    addBox('crate_1', -4.2, 0.42, -0.5, 0.84, 0.84, 0.84, woodMat, 'wood', true);
    addBox('crate_2', 3.4, 0.38, 1.8, 0.95, 0.76, 0.78, woodMat, 'wood', true);
    addBox('steel_rack', -1.2, 0.28, -2.9, 1.35, 0.56, 0.56, steelMat, 'steel', true);

    // Parapet bounds
    addBox('wall_n', 0, 0.55, -14.8, 30.2, 1.1, 0.6, darkConcreteMat, 'concrete', true);
    addBox('wall_s', 0, 0.55, 14.8, 30.2, 1.1, 0.6, darkConcreteMat, 'concrete', true);
    addBox('wall_w', -14.8, 0.55, 0, 0.6, 1.1, 30.2, darkConcreteMat, 'concrete', true);
    addBox('wall_e', 14.8, 0.55, 0, 0.6, 1.1, 30.2, darkConcreteMat, 'concrete', true);

    const skylineMat = new THREE.MeshStandardMaterial({ color: '#8f98a1', roughness: 0.94, metalness: 0.05 });
    const skylineDefs: Array<[number, number, number, number, number]> = [
      [-28, -32, 14, 14, 10],
      [-10, -38, 16, 22, 12],
      [12, -36, 18, 16, 10],
      [30, -28, 14, 19, 12],
      [-34, -8, 10, 12, 18],
      [34, -4, 12, 15, 20],
      [-26, 26, 14, 11, 12],
      [24, 30, 16, 13, 10],
    ];
    for (const [bx, bz, bw, bh, bd] of skylineDefs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), skylineMat);
      m.position.set(bx, bh / 2 - 0.1, bz);
      this.scene.add(m);
    }

    for (const px of [-10, 0, 10]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 6.2, 8), steelMat);
      pole.position.set(px, 3.1, -14.6);
      pole.castShadow = true;
      this.scene.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.35), darkConcreteMat);
      head.position.set(px, 6.2, -14.3);
      this.scene.add(head);
    }
  }

  private spawnInitialTargets(): void {
    const count = Math.max(1, Math.min(7, this.settings.npcCount));
    const slots: Array<[number, number, number]> = [
      [-0.7, -0.4, 0.16],
      [1.65, -1.5, -0.34],
      [-2.7, -4.4, 0.42],
      [0.3, -3.5, 0.05],
      [3.2, -3.8, -0.52],
      [-3.8, -1.1, 0.68],
      [2.8, 0.6, -0.82],
    ];
    for (let i = 0; i < count; i++) {
      const [x, z, yaw] = slots[i % slots.length];
      this.spawnRagdoll(x, 0, z, yaw, i % 4, false);
    }
  }

  public spawnRagdoll(x?: number, y = 0, z?: number, yaw?: number, variant?: number, fleeing = false): void {
    if (this.characters.length >= 8) {
      const idx = this.characters.findIndex((c) => c.state === 'collapsed');
      if (idx >= 0) this.removeCharacter(this.characters[idx]);
      else return;
    }

    const sx = x ?? this.playerPos.x - Math.sin(this.playerYaw) * 4.5 + (Math.random() - 0.5) * 2.2;
    const sz = z ?? this.playerPos.z - Math.cos(this.playerYaw) * 4.5 + (Math.random() - 0.5) * 2.2;
    const clampedX = THREE.MathUtils.clamp(sx, -12, 12);
    const clampedZ = THREE.MathUtils.clamp(sz, -12, 12);
    const sy = y || getSupportHeightAt(clampedX, clampedZ, 1.5, this.boxes);
    const fYaw = yaw ?? Math.atan2(this.playerPos.x - clampedX, this.playerPos.z - clampedZ);
    const v = variant ?? this.characters.length % 4;

    const ch = new EuphoriaCharacter(clampedX, sy, clampedZ, fYaw, v);
    if (fleeing) ch.setFleeing(true);
    const vis = new EuphoriaVisual(ch);
    ch.userData.visuals = vis;
    this.scene.add(vis.group);
    vis.sync(ch);

    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.18, 1.18),
      new THREE.MeshBasicMaterial({
        map: this.softShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.46,
      })
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(clampedX, sy + 0.012, clampedZ);
    this.scene.add(sh);
    this.shadowPlanes.set(ch.id, sh);

    this.characters.push(ch);
    this.emitHud();
  }

  private removeCharacter(ch: EuphoriaCharacter): void {
    const vis = ch.userData.visuals as EuphoriaVisual | undefined;
    if (vis) {
      this.scene.remove(vis.group);
      vis.dispose();
    }
    const sh = this.shadowPlanes.get(ch.id);
    if (sh) {
      this.scene.remove(sh);
      sh.geometry.dispose();
      (sh.material as THREE.Material).dispose();
      this.shadowPlanes.delete(ch.id);
    }
    this.characters = this.characters.filter((it) => it.id !== ch.id);
  }

  public setWeapon(w: WeaponId): void {
    this.weapon = w;
    this.viewModel.setWeapon(w);
    this.pushDrag = null;
    this.pushLine.visible = false;
    this.emitHud();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    if (mode === 'orbit') {
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.orbitTarget.set(this.playerPos.x * 0.3, 1.1, -1.2);
      this.viewModel.root.visible = false;
      this.desiredFov = this.targetTimeScale < 0.7 ? 52 : 58;
    } else {
      this.viewModel.root.visible = true;
      this.desiredFov = this.targetTimeScale < 0.7 ? this.settings.fov - 7 : this.settings.fov;
    }
    this.emitHud();
  }

  public toggleSlowMo(): void {
    this.audio.unlock();
    this.targetTimeScale = this.targetTimeScale < 0.7 ? 1.0 : this.settings.slowMoScale;
    this.audio.setTimeScale(this.targetTimeScale);
    const baseFov = this.cameraMode === 'action' ? this.settings.fov : 58;
    this.desiredFov = this.targetTimeScale < 0.7 ? baseFov - 7 : baseFov;
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    const nextMuted = !this.audio.isMuted();
    this.audio.setMuted(nextMuted);
    this.settings.muted = nextMuted;
    this.emitHud();
  }

  public clearBlood(): void {
    this.gore.clearAll();
    this.setEvent('Floor cleaned');
    this.emitHud();
  }

  public resetArena(): void {
    this.pushDrag = null;
    this.pushLine.visible = false;
    for (const c of [...this.characters]) this.removeCharacter(c);
    this.gore.clearAll();
    this.hits = 0;
    this.stumbles = 0;
    this.bracedFalls = 0;
    this.targetTimeScale = 1.0;
    this.timeScale = 1.0;
    this.audio.setTimeScale(1.0);
    this.playerPos.set(0.1, 0, 5.2);
    this.playerVel.set(0, 0, 0);
    this.playerYaw = 0.04;
    this.playerPitch = -0.04;
    this.desiredFov = this.cameraMode === 'action' ? this.settings.fov : 58;
    this.spawnInitialTargets();
    this.setEvent('Arena reset');
    this.emitHud();
  }

  public triggerShoveAtCursor(hard = false): void {
    this.audio.unlock();
    this.updateRayFromAim();
    const hit = raycastCharacters(_rayOrigin, _rayDir, this.characters, 18);
    // Fallback to nearest target right in front of the FPS player
    let targetChar = hit?.character;
    if (!targetChar && this.characters.length > 0) {
      let bestD = Infinity;
      for (const c of this.characters) {
        if (c.state === 'collapsed') continue;
        const d = c.pos.distanceTo(this.playerPos);
        if (d < bestD) {
          bestD = d;
          targetChar = c;
        }
      }
    }
    if (!targetChar) return;

    const pushDir = _v1.copy(hit ? _rayDir : _v2.copy(targetChar.pos).sub(this.camera.position));
    pushDir.y = 0;
    if (pushDir.lengthSq() < 1e-4) pushDir.set(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    pushDir.normalize();

    const strength = hard ? 8.4 : 5.6;
    this.audio.playShove();
    const stumbled = targetChar.applyPush(pushDir, strength, hit?.zone ?? 'chest', this.callbacks);
    if (stumbled) this.stumbles++;
    this.camShake = Math.min(0.2, this.camShake + 0.05);
    this.setEvent(hard ? 'Heavy Push · Fall Brace' : 'Pushed · Balancing');
    this.emitHud();
  }

  private setEvent(msg: string): void {
    this.lastEvent = msg;
    this.lastEventStamp = performance.now();
  }

  private updateRayFromAim(): void {
    if (this.pointerLocked || this.mobileCenterAim) {
      this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    } else {
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    }
    _rayOrigin.copy(this.raycaster.ray.origin);
    _rayDir.copy(this.raycaster.ray.direction);
  }

  private firePrimary(isHeavyKnife = false): void {
    this.audio.unlock();
    const spec = WEAPON_SPECS[this.weapon];
    if (this.fireCooldown > 0 && !isHeavyKnife) return;

    this.updateRayFromAim();

    if (this.weapon === 'grab') {
      const hit = raycastCharacters(_rayOrigin, _rayDir, this.characters, spec.range);
      if (hit) {
        this.pushDrag = {
          character: hit.character,
          zone: hit.zone,
          planeDist: hit.distance,
        };
        this.setEvent(`Pulling ${hit.zone}`);
      }
      return;
    }

    this.fireCooldown = spec.fireRateMs / 1000;

    if (this.weapon === 'knife') {
      this.viewModel.triggerKnife(isHeavyKnife);
      this.audio.playKnifeSwing(isHeavyKnife);
      const hit = raycastCharacters(_rayOrigin, _rayDir, this.characters, isHeavyKnife ? 8.0 : 7.0);
      _v1.copy(_rayOrigin).addScaledVector(_rayDir, hit ? Math.min(2.2, hit.distance * 0.85) : 1.4);
      this.gore.spawnKnifeArc(_v1, this.camera.quaternion, Boolean(hit));

      if (hit) {
        this.hits++;
        this.audio.playFleshHit(isHeavyKnife);
        this.viewModel.coatKnifeBlood(isHeavyKnife ? 0.36 : 0.24);
        const dir = _v2.copy(_rayDir).normalize();
        const impulse = _v3.copy(dir).multiplyScalar(isHeavyKnife ? spec.impulse * 1.45 : spec.impulse);
        const res = hit.character.applyHit(
          hit.zone,
          isHeavyKnife ? spec.damage * 1.5 : spec.damage,
          impulse,
          hit.point,
          this.callbacks
        );
        this.gore.spawnBloodBurst(
          hit.point,
          hit.normal,
          Math.max(4, Math.round((isHeavyKnife ? 50 : 34) * this.bloodMultiplier())),
          isHeavyKnife ? 6.8 : 5.4,
          0.72,
          this.boxes
        );
        this.floorBlood.paintSplatter(hit.point.x, hit.point.z, 0.32, dir.x, dir.z, 0.95);
        this.camShake = Math.min(0.28, this.camShake + (isHeavyKnife ? 0.12 : 0.07));
        this.hitMarker = { active: true, lethal: res.killed, stamp: performance.now() };
        this.setEvent(isHeavyKnife ? `Stab · Grabbing ${hit.zone}` : `Slash · Grabbing ${hit.zone}`);
      }
      this.emitHud();
      return;
    }

    // ---- FIREARMS ----
    if (this.weapon === 'pistol') this.audio.playPistol();
    else if (this.weapon === 'shotgun') this.audio.playShotgun();
    else if (this.weapon === 'smg') this.audio.playSMG();

    this.viewModel.triggerFire(spec.recoil);
    this.camShake = Math.min(0.32, this.camShake + spec.recoil * 0.05);
    this.camRecoilPitch += spec.recoil * 0.012;

    const muzzlePos =
      this.cameraMode === 'action'
        ? this.viewModel.getMuzzleWorldPosition()
        : _v1.copy(this.camera.position).addScaledVector(_rayDir, 0.8);
    this.gore.spawnMuzzleFlash(muzzlePos, this.weapon === 'shotgun' ? 1.8 : 0.85);

    this.camera.matrixWorld.extractBasis(_camRight, _camUp, _camFwd);
    this.gore.spawnShellCasing(muzzlePos, _camRight, _camUp, this.weapon === 'shotgun');

    let anyHit = false;
    let anyKill = false;
    let lastZone: HitZone = 'chest';

    for (let p = 0; p < spec.pellets; p++) {
      const spreadX = (Math.random() - 0.5) * spec.spreadRad * 2;
      const spreadY = (Math.random() - 0.5) * spec.spreadRad * 2;
      const pelletDir = _v2
        .copy(_rayDir)
        .addScaledVector(_camRight, spreadX)
        .addScaledVector(_camUp, spreadY)
        .normalize();

      const cHit = raycastCharacters(_rayOrigin, pelletDir, this.characters, spec.range);
      this.raycaster.set(_rayOrigin, pelletDir);
      const wHits = this.raycaster.intersectObjects(this.raycastWorldMeshes, false);
      const wDist = wHits.length > 0 ? wHits[0].distance : spec.range;

      if (cHit && cHit.distance < wDist) {
        anyHit = true;
        lastZone = cHit.zone;
        this.hits++;
        const imp = _v3.copy(pelletDir).multiplyScalar(spec.impulse);
        const res = cHit.character.applyHit(cHit.zone, spec.damage, imp, cHit.point, this.callbacks);
        if (res.killed) anyKill = true;

        this.gore.spawnBloodBurst(
          cHit.point,
          pelletDir,
          Math.max(2, Math.round((Math.ceil(spec.bloodBurst / spec.pellets) + 3) * this.bloodMultiplier())),
          6.2,
          0.56,
          this.boxes
        );
        this.gore.spawnBloodBurst(cHit.point, cHit.normal, 3, 3.2, 0.68, this.boxes);
        this.floorBlood.paintSplatter(cHit.point.x, cHit.point.z, 0.14, pelletDir.x, pelletDir.z, 0.68);
        this.gore.spawnTracer(muzzlePos, cHit.point);
      } else if (wHits.length > 0) {
        const wh = wHits[0];
        this.gore.spawnTracer(muzzlePos, wh.point);
        if (wh.face) {
          const n = wh.face.normal.clone().transformDirection(wh.object.matrixWorld);
          this.gore.spawnConcreteSparks(wh.point, n, this.weapon === 'shotgun' ? 3 : 5);
        }
        if (p === 0) this.audio.playConcreteHit();
      } else {
        this.gore.spawnTracer(muzzlePos, _v3.copy(_rayOrigin).addScaledVector(pelletDir, 38));
      }
    }

    if (anyHit) {
      this.audio.playFleshHit(this.weapon === 'shotgun');
      this.hitMarker = { active: true, lethal: anyKill, stamp: performance.now() };
      this.setEvent(anyKill ? 'Both Hands Braced Fall' : `Hit ${lastZone} · Holding Wound`);
    }

    this.emitHud();
  }

  private updatePointerNdc(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.screen !== 'playing') return;
    this.audio.unlock();
    if (!this.pointerLocked) this.updatePointerNdc(e);
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (e.button === 2) {
      this.isRmbDown = true;
      this.rmbDragDist = 0;
      return;
    }
    if (e.button === 0) {
      this.isLmbDown = true;
      this.firePrimary(false);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.screen !== 'playing') return;
    const sens = this.settings.sensitivity;
    if (this.pointerLocked && this.cameraMode === 'action') {
      const mx = e.movementX || 0;
      const my = e.movementY || 0;
      this.playerYaw -= mx * 0.0024 * sens;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - my * 0.0022 * sens, -1.25, 1.25);
      this.viewModel.addSway(mx * 0.7, my * 0.7);
      return;
    }

    this.updatePointerNdc(e);
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.viewModel.addSway(dx, dy);

    if (this.isRmbDown) {
      this.rmbDragDist += Math.hypot(dx, dy);
      if (this.cameraMode === 'action') {
        this.playerYaw -= dx * 0.0046 * sens;
        this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * 0.0038 * sens, -1.2, 1.2);
      } else {
        this.orbitYaw -= dx * 0.0055 * sens;
        this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.0045 * sens, 0.05, 1.2);
      }
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.button === 0) {
      this.isLmbDown = false;
      this.pushDrag = null;
      this.pushLine.visible = false;
    }
    if (e.button === 2) {
      if (this.weapon === 'knife' && this.rmbDragDist < 8) {
        this.firePrimary(true);
      }
      this.isRmbDown = false;
    }
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.cameraMode === 'orbit') {
      this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + e.deltaY * 0.006, 3.0, 18.0);
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.keys.add(e.code);
    if (this.screen !== 'playing') return;
    if (e.code === 'Digit1') this.setWeapon('pistol');
    else if (e.code === 'Digit2') this.setWeapon('shotgun');
    else if (e.code === 'Digit3') this.setWeapon('smg');
    else if (e.code === 'Digit4') this.setWeapon('knife');
    else if (e.code === 'Digit5') this.setWeapon('grab');
    else if (e.code === 'KeyF') this.triggerShoveAtCursor(e.shiftKey);
    else if (e.code === 'KeyT') this.toggleSlowMo();
    else if (e.code === 'KeyL') this.requestPointerLock();
    else if (e.code === 'Space') {
      e.preventDefault();
      if (this.cameraMode === 'action' && this.playerGrounded) {
        this.playerVel.y = 6.2;
        this.playerGrounded = false;
      } else if (this.cameraMode === 'orbit') {
        this.toggleSlowMo();
      }
    } else if (e.code === 'KeyR') {
      this.resetArena();
    } else if (e.code === 'KeyG') {
      this.spawnRagdoll();
    } else if (e.code === 'KeyC') {
      this.setCameraMode(this.cameraMode === 'action' ? 'orbit' : 'action');
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private updateCameraAndPlayer(dt: number): number {
    this.camRecoilPitch = THREE.MathUtils.damp(this.camRecoilPitch, 0, 12, dt);
    this.camShake = THREE.MathUtils.damp(this.camShake, 0, 16, dt);
    const shakeX = (Math.random() - 0.5) * this.camShake * 0.25;
    const shakeY = (Math.random() - 0.5) * this.camShake * 0.25;

    let moveMag = 0;

    if (this.screen === 'menu' || this.screen === 'exited') {
      // Sweeping cinematic camera framing the right-center courtyard while NPCs flee & get shot!
      this.menuCamAngle += dt * 0.14;
      const dist = 10.6;
      const focusX = -1.6 + Math.sin(this.menuCamAngle * 0.5) * 0.6;
      const focusZ = -1.6;
      const cx = Math.sin(this.menuCamAngle) * dist;
      const cz = Math.cos(this.menuCamAngle) * dist * 0.72;
      this.camera.position.set(cx + shakeX, 3.05 + Math.sin(this.menuCamAngle * 1.3) * 0.25 + shakeY, cz);
      this.camera.lookAt(focusX, 1.05, focusZ);
      if (Math.abs(this.camera.fov - this.desiredFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.desiredFov, 4, dt);
        this.camera.updateProjectionMatrix();
      }
      return 0;
    }

    if (this.cameraMode === 'action') {
      // ---- TRUE FIRST-PERSON PLAYER CONTROLLER ----
      if (this.keys.has('KeyQ') || this.keys.has('ArrowLeft')) this.playerYaw += 2.1 * dt;
      if (this.keys.has('KeyE') || this.keys.has('ArrowRight')) this.playerYaw -= 2.1 * dt;

      let fwd = this.virtualMoveFwd;
      let strafe = this.virtualMoveStrafe;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
      if (this.keys.has('KeyD')) strafe += 1;
      if (this.keys.has('KeyA')) strafe -= 1;

      const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const speed = sprint ? 7.4 : 4.7;

      const fx = -Math.sin(this.playerYaw);
      const fz = -Math.cos(this.playerYaw);
      const rx = Math.cos(this.playerYaw);
      const rz = -Math.sin(this.playerYaw);

      let targetVx = 0;
      let targetVz = 0;
      const moveLen = Math.hypot(fwd, strafe);
      if (moveLen > 0.05) {
        const clamped = Math.min(1, moveLen);
        const inv = clamped / moveLen;
        targetVx = (fx * fwd + rx * strafe) * inv * speed;
        targetVz = (fz * fwd + rz * strafe) * inv * speed;
        moveMag = (sprint ? 1.3 : 1.0) * clamped;
      }

      const accel = this.playerGrounded ? 13 : 5;
      this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, targetVx, accel, dt);
      this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, targetVz, accel, dt);

      // Gravity + Jump
      this.playerVel.y -= 17.5 * dt;
      this.playerPos.addScaledVector(this.playerVel, dt);

      // Courtyard perimeter bounds
      this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, -PLAYER_BOUND, PLAYER_BOUND);
      this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, -PLAYER_BOUND, PLAYER_BOUND);

      // Horizontal obstacle collisions (pillars, walls, barriers)
      for (const b of this.boxes) {
        if (b.maxY <= this.playerPos.y + 0.48) continue;
        const cx = Math.max(b.minX, Math.min(this.playerPos.x, b.maxX));
        const cz = Math.max(b.minZ, Math.min(this.playerPos.z, b.maxZ));
        const dx = this.playerPos.x - cx;
        const dz = this.playerPos.z - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < PLAYER_RADIUS * PLAYER_RADIUS && dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          this.playerPos.x = cx + (dx / d) * PLAYER_RADIUS;
          this.playerPos.z = cz + (dz / d) * PLAYER_RADIUS;
        }
      }

      // Smooth stair-stepping ground height
      const floorY = getSupportHeightAt(this.playerPos.x, this.playerPos.z, this.playerPos.y, this.boxes);
      if (this.playerPos.y <= floorY) {
        this.playerPos.y = floorY;
        this.playerVel.y = 0;
        this.playerGrounded = true;
      } else if (this.playerPos.y - floorY < 0.14 && this.playerVel.y <= 0) {
        this.playerPos.y = floorY;
        this.playerVel.y = 0;
        this.playerGrounded = true;
      }

      // Subtle walking camera bob
      this.walkBobAmt = THREE.MathUtils.damp(this.walkBobAmt, this.playerGrounded ? moveMag : 0, 10, dt);
      if (this.walkBobAmt > 0.05) {
        this.walkBobPhase += dt * (sprint ? 12.0 : 8.5);
      }
      const bobY = Math.sin(this.walkBobPhase * 2) * 0.032 * this.walkBobAmt;
      const bobX = Math.cos(this.walkBobPhase) * 0.018 * this.walkBobAmt;

      this.camera.position.set(
        this.playerPos.x + rx * bobX + shakeX,
        this.playerPos.y + PLAYER_EYE_H + bobY + shakeY,
        this.playerPos.z + rz * bobX
      );
      _euler.set(this.playerPitch + this.camRecoilPitch, this.playerYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);
    } else {
      // ---- ORBIT INSPECT CAMERA ----
      const moveSpeed = 6.2;
      let fwd = 0;
      let strafe = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
      if (this.keys.has('KeyQ')) this.orbitYaw += 1.6 * dt;
      if (this.keys.has('KeyE')) this.orbitYaw -= 1.6 * dt;
      if (fwd !== 0 || strafe !== 0) {
        const fx = -Math.sin(this.orbitYaw);
        const fz = -Math.cos(this.orbitYaw);
        const rx = Math.cos(this.orbitYaw);
        const rz = -Math.sin(this.orbitYaw);
        this.orbitTarget.x += (fx * fwd + rx * strafe) * moveSpeed * dt;
        this.orbitTarget.z += (fz * fwd + rz * strafe) * moveSpeed * dt;
        this.orbitTarget.x = THREE.MathUtils.clamp(this.orbitTarget.x, -11, 11);
        this.orbitTarget.z = THREE.MathUtils.clamp(this.orbitTarget.z, -11, 11);
      }

      const cx = this.orbitTarget.x + Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist + shakeX;
      const cy = Math.max(0.6, this.orbitTarget.y + Math.sin(this.orbitPitch) * this.orbitDist) + shakeY;
      const cz = this.orbitTarget.z + Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(this.orbitTarget);
    }

    if (Math.abs(this.camera.fov - this.desiredFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.desiredFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }

    return moveMag;
  }

  private updateMenuActionDirector(dt: number): void {
    if (this.screen !== 'menu') return;

    // Periodic dramatic gunfire hitting fleeing NPCs in the background!
    this.menuShotTimer -= dt;
    if (this.menuShotTimer <= 0) {
      this.menuShotTimer = 0.75 + Math.random() * 1.05;
      const candidates = this.characters.filter(
        (c) => c.health > 0 && c.state !== 'collapsed'
      );
      if (candidates.length > 0) {
        const target = candidates[Math.floor(Math.random() * candidates.length)];
        const zones: HitZone[] = ['chest', 'belly', 'armL', 'armR', 'legL', 'legR'];
        const zone = zones[Math.floor(Math.random() * zones.length)];
        const targetPos = zone === 'legL' ? target.joints.kneeL : zone === 'legR' ? target.joints.kneeR : target.joints.chest;

        // Spawn distant shooter origin off-angle behind/beside camera
        const shootAngle = this.menuCamAngle + (Math.random() - 0.5) * 1.1;
        const origin = _v1.set(Math.sin(shootAngle) * 14, 1.8 + Math.random() * 1.2, Math.cos(shootAngle) * 12);
        const dir = _v2.subVectors(targetPos, origin).normalize();
        const imp = _v3.copy(dir).multiplyScalar(4.4 + Math.random() * 2.2);

        this.gore.spawnTracer(origin, targetPos);
        this.gore.spawnBloodBurst(
          targetPos,
          dir,
          Math.max(10, Math.round(28 * this.bloodMultiplier())),
          6.4,
          0.62,
          this.boxes
        );
        this.floorBlood.paintSplatter(targetPos.x, targetPos.z, 0.24, dir.x, dir.z, 0.85);
        this.audio.playPistol();
        target.applyHit(zone, 24, imp, targetPos, this.callbacks);
        this.camShake = Math.min(0.14, this.camShake + 0.03);
      }
    }

    // Keep fleeing action nonstop by replacing downed NPCs cleanly!
    this.menuRespawnTimer -= dt;
    if (this.menuRespawnTimer <= 0) {
      this.menuRespawnTimer = 2.6;
      const standingCount = this.characters.filter((c) => c.health > 0 && c.state !== 'collapsed').length;
      if (standingCount < 4) {
        const downedIdx = this.characters.findIndex((c) => c.state === 'collapsed');
        if (downedIdx >= 0) this.removeCharacter(this.characters[downedIdx]);
        const edgeX = (Math.random() - 0.5) * 14;
        const edgeZ = (Math.random() > 0.5 ? -8.5 : 5.5) + (Math.random() - 0.5) * 2.0;
        this.spawnRagdoll(edgeX, 0, edgeZ, Math.atan2(-edgeX, -edgeZ), Math.floor(Math.random() * 4), true);
      }
    }
  }

  private emitHud(): void {
    const standing = this.characters.filter(
      (c) => c.state === 'balance' || c.state === 'stumble' || c.state === 'get_up'
    ).length;
    this.onHudUpdate({
      screen: this.screen,
      targets: this.characters.length,
      standing,
      hits: this.hits,
      stumbles: this.stumbles,
      bracedFalls: this.bracedFalls,
      timeScale: this.targetTimeScale,
      weapon: this.weapon,
      cameraMode: this.cameraMode,
      pointerLocked: this.pointerLocked,
      muted: this.audio.isMuted(),
      bloodLevel: Math.min(100, Math.round(this.floorBlood.getBloodCoverage())),
      hitMarker: this.hitMarker,
      lastEvent: this.lastEvent,
      lastEventStamp: this.lastEventStamp,
      webglError: false,
    });
  }

  private startLoop(): void {
    const afterDraw = (cb: () => void) => {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        this.frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
      this.lastNow = now;

      this.timeScale = THREE.MathUtils.damp(this.timeScale, this.targetTimeScale, 9, rawDt);
      const simDt = rawDt * this.timeScale;
      this.elapsed += simDt;

      this.fireCooldown = Math.max(0, this.fireCooldown - rawDt);
      if (this.screen === 'playing' && (this.isLmbDown || this.virtualFireDown) && WEAPON_SPECS[this.weapon].automatic) {
        this.firePrimary(false);
      }

      this.updateMenuActionDirector(simDt);
      const moveMag = this.updateCameraAndPlayer(rawDt);

      // Push/Pull balance tether
      if (this.pushDrag) {
        this.updateRayFromAim();
        const ch = this.pushDrag.character;
        const pullTarget = _v1.copy(_rayOrigin).addScaledVector(_rayDir, this.pushDrag.planeDist);
        const delta = _v2.subVectors(pullTarget, ch.joints.chest);
        const dist = delta.length();
        if (dist > 0.25) {
          const strength = Math.min(4.8, dist * 1.9);
          ch.applyPush(_v3.copy(delta).normalize(), strength * rawDt * 4.2, this.pushDrag.zone, this.callbacks);
        }
        const posAttr = this.pushLine.geometry.attributes.position as THREE.BufferAttribute;
        posAttr.setXYZ(0, ch.joints.chest.x, ch.joints.chest.y, ch.joints.chest.z);
        posAttr.setXYZ(1, pullTarget.x, Math.max(0.25, pullTarget.y), pullTarget.z);
        posAttr.needsUpdate = true;
        this.pushLine.visible = true;
      }

      for (const c of this.characters) {
        c.step(simDt, this.elapsed, this.boxes, this.callbacks);
      }
      resolveCharacterPairs(this.characters);

      for (const c of this.characters) {
        const vis = c.userData.visuals as EuphoriaVisual | undefined;
        if (vis) vis.sync(c);
        const sh = this.shadowPlanes.get(c.id);
        if (sh) {
          sh.position.set(c.pos.x, c.groundY + 0.012, c.pos.z);
          const scale = c.state === 'grounded_brace' || c.state === 'collapsed' ? 1.38 : 1.05;
          sh.scale.setScalar(scale);
        }
      }

      this.gore.update(simDt, this.boxes);

      this.floorFlushTimer += rawDt;
      if (this.floorFlushTimer >= 0.05) {
        this.floorFlushTimer = 0;
        this.floorBlood.flush();
      }

      this.viewModel.update(rawDt, this.elapsed, moveMag);

      this.hudEmitTimer += rawDt;
      if (this.hudEmitTimer >= 0.14) {
        this.hudEmitTimer = 0;
        this.emitHud();
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) afterDraw(tick);
      else this.frameId = requestAnimationFrame(tick);
    };

    this.lastNow = performance.now();
    this.frameId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }

    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    el.removeEventListener('wheel', this.onWheelBound);
    el.removeEventListener('contextmenu', this.onContextMenuBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
    el.removeEventListener('webglcontextlost', this.onContextLostBound);
    el.removeEventListener('webglcontextrestored', this.onContextRestoredBound);

    for (const c of [...this.characters]) this.removeCharacter(c);
    this.gore.dispose();
    this.viewModel.dispose();
    this.floorBlood.dispose();
    this.softShadowTex.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (el.parentElement) el.parentElement.removeChild(el);
  }
}
