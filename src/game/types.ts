export type WeaponId = 'pistol' | 'shotgun' | 'smg' | 'knife' | 'grab';

export type CameraMode = 'action' | 'orbit';

export type EuphoriaState =
  | 'balance'
  | 'stumble'
  | 'fall_brace'
  | 'grounded_brace'
  | 'get_up'
  | 'collapsed';

export type HitZone =
  | 'head'
  | 'neck'
  | 'chest'
  | 'belly'
  | 'armL'
  | 'armR'
  | 'legL'
  | 'legR';

export interface WeaponSpec {
  id: WeaponId;
  label: string;
  hotkey: string;
  fireRateMs: number;
  damage: number;
  impulse: number;
  pellets: number;
  spreadRad: number;
  range: number;
  automatic: boolean;
  bloodBurst: number;
  recoil: number;
}

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  pistol: {
    id: 'pistol',
    label: 'Pistol',
    hotkey: '1',
    fireRateMs: 195,
    damage: 18,
    impulse: 4.8,
    pellets: 1,
    spreadRad: 0.008,
    range: 60,
    automatic: false,
    bloodBurst: 24,
    recoil: 1.0,
  },
  shotgun: {
    id: 'shotgun',
    label: 'Shotgun',
    hotkey: '2',
    fireRateMs: 680,
    damage: 14,
    impulse: 2.3,
    pellets: 8,
    spreadRad: 0.068,
    range: 42,
    automatic: false,
    bloodBurst: 48,
    recoil: 2.2,
  },
  smg: {
    id: 'smg',
    label: 'SMG',
    hotkey: '3',
    fireRateMs: 85,
    damage: 10,
    impulse: 2.8,
    pellets: 1,
    spreadRad: 0.025,
    range: 52,
    automatic: true,
    bloodBurst: 16,
    recoil: 0.65,
  },
  knife: {
    id: 'knife',
    label: 'Knife',
    hotkey: '4',
    fireRateMs: 300,
    damage: 26,
    impulse: 4.5,
    pellets: 1,
    spreadRad: 0,
    range: 7.5,
    automatic: false,
    bloodBurst: 40,
    recoil: 0.9,
  },
  grab: {
    id: 'grab',
    label: 'Push / Pull',
    hotkey: '5',
    fireRateMs: 100,
    damage: 0,
    impulse: 0,
    pellets: 1,
    spreadRad: 0,
    range: 50,
    automatic: false,
    bloodBurst: 0,
    recoil: 0,
  },
};

export const WEAPON_LIST: WeaponId[] = ['pistol', 'shotgun', 'smg', 'knife', 'grab'];

export interface WorldBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  materialKind: 'concrete' | 'wood' | 'steel';
  allowWallBlood: boolean;
}

export interface HitMarkerState {
  active: boolean;
  lethal: boolean;
  stamp: number;
}

export type AppScreen = 'menu' | 'playing' | 'exited';

export type BloodIntensity = 'low' | 'normal' | 'high';

export interface GameSettings {
  muted: boolean;
  volume: number; // 0..1
  sensitivity: number; // 0.4..2.2
  fov: number; // 55..88
  bloodIntensity: BloodIntensity;
  slowMoScale: number; // 0.2 | 0.28 | 0.45
  npcCount: number; // 3 | 5 | 7
}

export const DEFAULT_SETTINGS: GameSettings = {
  muted: false,
  volume: 0.78,
  sensitivity: 1.0,
  fov: 68,
  bloodIntensity: 'high',
  slowMoScale: 0.28,
  npcCount: 4,
};

export interface HudSnapshot {
  screen: AppScreen;
  targets: number;
  standing: number;
  hits: number;
  stumbles: number;
  bracedFalls: number;
  timeScale: number;
  weapon: WeaponId;
  cameraMode: CameraMode;
  pointerLocked: boolean;
  muted: boolean;
  bloodLevel: number;
  hitMarker: HitMarkerState;
  lastEvent: string;
  lastEventStamp: number;
  webglError: boolean;
}
