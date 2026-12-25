/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Droplets,
  Hand,
  Home,
  Lock,
  LogOut,
  Play,
  RotateCcw,
  Scissors,
  Settings,
  UserPlus,
  Video,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsModal } from './components/SettingsModal';
import { TouchControls } from './components/TouchControls';
import { RagdollGameEngine } from './game/engine';
import {
  DEFAULT_SETTINGS,
  WEAPON_LIST,
  WEAPON_SPECS,
  type GameSettings,
  type HudSnapshot,
  type WeaponId,
} from './game/types';
import { useOnlineStatus } from './hooks/usePWAInstall';

const SETTINGS_STORAGE_KEY = 'deadweight_settings_v1';

const INITIAL_HUD: HudSnapshot = {
  screen: 'menu',
  targets: 5,
  standing: 5,
  hits: 0,
  stumbles: 0,
  bracedFalls: 0,
  timeScale: 1.0,
  weapon: 'pistol',
  cameraMode: 'action',
  pointerLocked: false,
  muted: false,
  bloodLevel: 0,
  hitMarker: { active: false, lethal: false, stamp: 0 },
  lastEvent: '',
  lastEventStamp: 0,
  webglError: false,
};

function loadSavedSettings(): GameSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.min(1, Math.max(0, parsed.volume))
          : DEFAULT_SETTINGS.volume,
      sensitivity:
        typeof parsed.sensitivity === 'number' && Number.isFinite(parsed.sensitivity)
          ? Math.min(2.2, Math.max(0.4, parsed.sensitivity))
          : DEFAULT_SETTINGS.sensitivity,
      fov:
        typeof parsed.fov === 'number' && Number.isFinite(parsed.fov)
          ? Math.min(88, Math.max(55, Math.round(parsed.fov)))
          : DEFAULT_SETTINGS.fov,
      bloodIntensity:
        parsed.bloodIntensity === 'low' ||
        parsed.bloodIntensity === 'normal' ||
        parsed.bloodIntensity === 'high'
          ? parsed.bloodIntensity
          : DEFAULT_SETTINGS.bloodIntensity,
      slowMoScale:
        typeof parsed.slowMoScale === 'number' && [0.2, 0.28, 0.45].includes(parsed.slowMoScale)
          ? parsed.slowMoScale
          : DEFAULT_SETTINGS.slowMoScale,
      npcCount:
        typeof parsed.npcCount === 'number' && [3, 4, 5, 7].includes(parsed.npcCount)
          ? parsed.npcCount
          : DEFAULT_SETTINGS.npcCount,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function WeaponIcon({ id }: { id: WeaponId }) {
  if (id === 'knife') return <Scissors className="w-3.5 h-3.5" />;
  if (id === 'grab') return <Hand className="w-3.5 h-3.5" />;
  return <Crosshair className="w-3.5 h-3.5" />;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RagdollGameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [settings, setSettings] = useState<GameSettings>(() =>
    typeof window !== 'undefined' ? loadSavedSettings() : { ...DEFAULT_SETTINGS }
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [cursorPos, setCursorPos] = useState({ x: -100, y: -100, inside: false });
  const [overUi, setOverUi] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const isOnline = useOnlineStatus();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const settingsOpenRef = useRef(settingsOpen);
  settingsOpenRef.current = settingsOpen;
  const screenRef = useRef(hud.screen);
  screenRef.current = hud.screen;

  useEffect(() => {
    const touch =
      typeof window !== 'undefined' &&
      (window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    setIsTouchDevice(touch);

    const container = mountRef.current;
    if (!container) return;

    const engine = new RagdollGameEngine(container, (snap) => {
      setHud(snap);
      setNowMs(performance.now());
    });
    engine.setMobileCenterAim(touch);
    engine.applySettings(settingsRef.current);
    engineRef.current = engine;

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && settingsOpenRef.current) {
        setSettingsOpen(false);
        return;
      }
      if (screenRef.current === 'playing' && !settingsOpenRef.current) {
        if (e.code === 'KeyH') setDockOpen((v) => !v);
        if (e.code === 'KeyM') {
          setSettingsOpen(false);
          engineRef.current?.setScreen('menu');
        }
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.removeEventListener('keydown', onKey);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const updateSettings = (next: GameSettings) => {
    setSettings(next);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota or privacy mode errors
    }
    engineRef.current?.applySettings(next);
  };

  const handleToggleMute = () => {
    engineRef.current?.toggleMute();
    setSettings((prev) => {
      const next = { ...prev, muted: !prev.muted };
      try {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const isPlaying = hud.screen === 'playing';
  const isMenu = hud.screen === 'menu';
  const isExited = hud.screen === 'exited';

  const showHitMarker = hud.hitMarker.active && nowMs - hud.hitMarker.stamp < 210;
  const showEvent = isPlaying && hud.lastEvent && nowMs - hud.lastEventStamp < 1450;
  const centerAim = hud.pointerLocked || isTouchDevice;
  const showCrosshair =
    isPlaying && !settingsOpen && (centerAim || (cursorPos.inside && !overUi));
  const slowActive = isPlaying && hud.timeScale < 0.7;

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-[#1b1f23] text-[#f4f1ec]"
      onPointerMove={(e) => {
        if (e.pointerType !== 'touch') {
          setCursorPos({ x: e.clientX, y: e.clientY, inside: true });
        }
      }}
      onPointerLeave={() => setCursorPos((p) => ({ ...p, inside: false }))}
      style={{
        cursor: !isTouchDevice && showCrosshair && hud.weapon !== 'grab' ? 'none' : 'default',
      }}
    >
      {/* Isolated full-viewport WebGL Canvas mount */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Top-Right PWA Install Button (plus Offline label if disconnected) */}
      <div
        className="fixed top-3 right-4 z-40 flex items-center gap-2"
        onPointerEnter={() => setOverUi(true)}
        onPointerLeave={() => setOverUi(false)}
      >
        {!isOnline && (
          <span
            className="text-[11px] font-medium text-[#f2b357] px-2 py-1 rounded border border-[#f2b357]/40"
            style={{ backgroundColor: 'rgba(18, 22, 26, 0.86)' }}
          >
            Offline
          </span>
        )}
        <PWAInstallButton />
      </div>

      {/* Live Menu Overlay — Left-aligned so center & right showcase fleeing NPCs getting shot */}
      {isMenu && (
        <div
          className="fixed inset-0 z-30 flex items-center pointer-events-none"
          style={{
            background:
              'linear-gradient(90deg, rgba(14,18,22,0.86) 0%, rgba(14,18,22,0.52) 38%, rgba(14,18,22,0.08) 72%, rgba(14,18,22,0) 100%)',
          }}
        >
          <div className="pointer-events-auto flex flex-col items-start pl-7 sm:pl-14 pr-6 max-w-[380px]">
            <h1
              className="font-display text-[58px] sm:text-[74px] font-bold uppercase leading-[0.88] tracking-[0.04em] text-[#f4f1ec]"
              style={{ textShadow: '0 4px 24px rgba(0,0,0,0.65)' }}
            >
              Deadweight
            </h1>
            <p
              className="mt-2.5 text-[13px] sm:text-[14px] tracking-[0.02em] text-[#d5dce2]/90"
              style={{ textShadow: '0 1px 6px rgba(0,0,0,0.75)' }}
            >
              Active Balance · First-Person Sandbox
            </p>

            <nav aria-label="Main Menu" className="mt-8 flex flex-col gap-2.5 w-[210px]">
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  engineRef.current?.setScreen('playing');
                }}
                className="flex items-center gap-3 px-5 py-3 rounded-md bg-[#c93838] hover:bg-[#d84343] active:bg-[#b52e2e] text-white font-display text-[20px] font-bold uppercase tracking-[0.07em] transition-colors shadow-lg whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current shrink-0" />
                <span>Play</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="flex items-center gap-3 px-5 py-2.5 rounded-md border border-white/18 text-[#eef2f5] hover:bg-[#232930] font-display text-[18px] font-semibold uppercase tracking-[0.07em] transition-colors whitespace-nowrap"
                style={{ backgroundColor: 'rgba(18, 22, 26, 0.86)' }}
              >
                <Settings className="w-4 h-4 shrink-0" />
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  engineRef.current?.setScreen('exited');
                }}
                className="flex items-center gap-3 px-5 py-2.5 rounded-md border border-white/12 text-[#c8d1d9] hover:text-white hover:bg-[#232930] font-display text-[18px] font-semibold uppercase tracking-[0.07em] transition-colors whitespace-nowrap"
                style={{ backgroundColor: 'rgba(18, 22, 26, 0.72)' }}
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Exit</span>
              </button>
            </nav>
          </div>
        </div>
      )}

      {/* Calm Session Ended / Exit Screen */}
      {isExited && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-6"
          style={{ backgroundColor: 'rgba(12, 15, 18, 0.86)' }}
        >
          <div className="flex flex-col items-center text-center max-w-[360px]">
            <h2 className="font-display text-[40px] sm:text-[46px] font-bold uppercase tracking-[0.05em] leading-none text-[#f4f1ec]">
              Session Ended
            </h2>
            <p className="mt-2.5 text-[14px] text-[#b8c2cc]">
              You can close this tab or jump back into the arena.
            </p>
            <div className="mt-7 flex items-center gap-3">
              <button
                type="button"
                onClick={() => engineRef.current?.setScreen('menu')}
                className="flex items-center gap-2 px-5 py-2.5 rounded-md border border-white/18 text-[#eef2f5] hover:bg-[#232930] text-[13px] font-semibold transition-colors whitespace-nowrap"
                style={{ backgroundColor: 'rgba(22, 27, 32, 0.92)' }}
              >
                <Home className="w-4 h-4" />
                <span>Return to Menu</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.setScreen('playing')}
                className="flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#c93838] hover:bg-[#d84343] text-white text-[13px] font-semibold transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play Again</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gameplay HUD */}
      {isPlaying && (
        <>
          {/* Top-Left Minimal Wordmark & Unboxed Stats */}
          <div
            className="pointer-events-none fixed top-3 left-4 z-20 flex flex-col gap-0.5"
            style={{ textShadow: '0 1px 4px rgba(0,0,0,0.55)' }}
          >
            <div className="flex items-baseline gap-2.5">
              <h1 className="font-display text-[24px] sm:text-[26px] font-bold leading-none tracking-[0.04em] text-[#f4f1ec]">
                Deadweight
              </h1>
              {slowActive && (
                <span className="font-mono-tabular text-[11px] font-medium text-[#f2b357]">
                  {settings.slowMoScale}×
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-[12px] text-[#e6eaee]/90 font-mono-tabular">
              <span>{hud.standing}/{hud.targets} Up</span>
              <span aria-hidden="true" className="opacity-50">·</span>
              <span>{hud.hits} Hits</span>
              <span aria-hidden="true" className="opacity-50">·</span>
              <span>{hud.stumbles} Stumbles</span>
              <span aria-hidden="true" className="opacity-50">·</span>
              <span>{hud.bracedFalls} Braced</span>
            </div>
          </div>

          {/* Transient center-top action feedback */}
          {showEvent && (
            <div
              className="pointer-events-none fixed top-12 sm:top-5 left-1/2 -translate-x-1/2 z-20 font-display text-[17px] sm:text-[18px] tracking-[0.06em] text-[#f4f1ec] whitespace-nowrap"
              style={{ textShadow: '0 1px 6px rgba(0,0,0,0.72)' }}
            >
              {hud.lastEvent}
            </div>
          )}

          {/* Subtle Bullet-Time Vignette */}
          {slowActive && (
            <div
              className="pointer-events-none fixed inset-0 z-10"
              style={{ boxShadow: 'inset 0 0 110px rgba(15, 23, 32, 0.55)' }}
            />
          )}

          {/* Mobile Touch FPS Controls */}
          {isTouchDevice && !settingsOpen && (
            <TouchControls engineRef={engineRef} weapon={hud.weapon} />
          )}

          {/* Dynamic SVG Weapon Crosshair */}
          {showCrosshair && (
            <div
              className="pointer-events-none fixed z-30 -translate-x-1/2 -translate-y-1/2"
              style={centerAim ? { left: '50%', top: '50%' } : { left: cursorPos.x, top: cursorPos.y }}
            >
              <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
                {hud.weapon === 'shotgun' && (
                  <>
                    <circle cx="24" cy="24" r="14" stroke="#f8fafc" strokeWidth="1.5" strokeOpacity="0.85" />
                    <circle cx="24" cy="24" r="1.8" fill="#f8fafc" />
                  </>
                )}
                {(hud.weapon === 'pistol' || hud.weapon === 'smg') && (
                  <>
                    <line x1="24" y1="12" x2="24" y2="19" stroke="#f8fafc" strokeWidth="1.6" />
                    <line x1="24" y1="29" x2="24" y2="36" stroke="#f8fafc" strokeWidth="1.6" />
                    <line x1="12" y1="24" x2="19" y2="24" stroke="#f8fafc" strokeWidth="1.6" />
                    <line x1="29" y1="24" x2="36" y2="24" stroke="#f8fafc" strokeWidth="1.6" />
                    <circle cx="24" cy="24" r="1.7" fill="#e65050" />
                  </>
                )}
                {hud.weapon === 'knife' && (
                  <>
                    <path d="M13 33 L33 13" stroke="#f8fafc" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.9" />
                    <path d="M17 17 L21 21" stroke="#e65050" strokeWidth="1.5" strokeLinecap="round" />
                    <circle cx="24" cy="24" r="2" fill="#e65050" />
                  </>
                )}
                {hud.weapon === 'grab' && (
                  <circle cx="24" cy="24" r="9" stroke="#f2b357" strokeWidth="1.8" strokeDasharray="4 3" />
                )}
                {showHitMarker && (
                  <g stroke={hud.hitMarker.lethal ? '#d9262e' : '#f8fafc'} strokeWidth="2.2" strokeLinecap="round">
                    <line x1="15" y1="15" x2="20" y2="20" />
                    <line x1="33" y1="15" x2="28" y2="20" />
                    <line x1="15" y1="33" x2="20" y2="28" />
                    <line x1="33" y1="33" x2="28" y2="28" />
                  </g>
                )}
              </svg>
            </div>
          )}

          {/* Unified Collapsible Bottom Control Dock */}
          <div
            className="fixed bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center max-w-[96vw]"
            onPointerEnter={() => setOverUi(true)}
            onPointerLeave={() => setOverUi(false)}
          >
            <button
              type="button"
              onClick={() => setDockOpen((v) => !v)}
              className="mb-1.5 flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium text-[#e6eaee] rounded border border-white/15 transition-colors hover:bg-[#232930]"
              style={{ backgroundColor: 'rgba(18, 22, 26, 0.86)' }}
            >
              {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              <span className="whitespace-nowrap">{dockOpen ? 'Hide' : 'Controls'}</span>
            </button>

            {dockOpen && (
              <>
                <div
                  className="flex items-center gap-1.5 p-1.5 rounded-lg border border-white/12 shadow-lg overflow-x-auto max-w-[96vw]"
                  style={{ backgroundColor: 'rgba(18, 22, 26, 0.90)' }}
                >
                  <div className="flex items-center gap-1 pr-2 border-r border-white/12 shrink-0">
                    {WEAPON_LIST.map((wId) => {
                      const spec = WEAPON_SPECS[wId];
                      const active = hud.weapon === wId;
                      return (
                        <button
                          key={wId}
                          type="button"
                          onClick={() => engineRef.current?.setWeapon(wId)}
                          className={`flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#c93838] text-white'
                              : 'text-[#d5dce2] hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <WeaponIcon id={wId} />
                          <span className="hidden sm:inline font-mono-tabular text-[10px] opacity-70">
                            {spec.hotkey}
                          </span>
                          <span>{spec.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => engineRef.current?.triggerShoveAtCursor(false)}
                      title="Push target (F)"
                      className="flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium text-[#d5dce2] rounded-md hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <Wind className="w-3.5 h-3.5" />
                      <span>Push</span>
                    </button>
                    {!isTouchDevice && (
                      <button
                        type="button"
                        onClick={() => engineRef.current?.requestPointerLock()}
                        title="Lock mouse for FPS look (L)"
                        className={`flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          hud.pointerLocked
                            ? 'bg-[#3d6896] text-white'
                            : 'text-[#d5dce2] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>FPS Look</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => engineRef.current?.toggleSlowMo()}
                      title="Toggle slow motion (T)"
                      className={`flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        slowActive
                          ? 'bg-[#c9872b] text-[#14171a]'
                          : 'text-[#d5dce2] hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Slow-Mo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.spawnRagdoll()}
                      title="Spawn target (G)"
                      className="flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium text-[#d5dce2] rounded-md hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Spawn</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        engineRef.current?.setCameraMode(hud.cameraMode === 'action' ? 'orbit' : 'action')
                      }
                      title="Switch First Person / Orbit camera (C)"
                      className="flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium text-[#d5dce2] rounded-md hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>{hud.cameraMode === 'action' ? 'Orbit' : 'First Person'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.clearBlood()}
                      title="Clean blood decals"
                      className="flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium text-[#d5dce2] rounded-md hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <Droplets className="w-3.5 h-3.5" />
                      <span>Clean</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.resetArena()}
                      title="Reset arena (R)"
                      className="flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium text-[#d5dce2] rounded-md hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleMute}
                      title="Toggle audio"
                      aria-label="Toggle audio"
                      className="flex items-center justify-center p-2 text-[#d5dce2] rounded-md hover:bg-white/10 hover:text-white transition-colors shrink-0"
                    >
                      {hud.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      title="Settings"
                      aria-label="Settings"
                      className="flex items-center justify-center p-2 text-[#d5dce2] rounded-md hover:bg-white/10 hover:text-white transition-colors shrink-0"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        engineRef.current?.setScreen('menu');
                      }}
                      title="Return to menu (M)"
                      className="flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-medium text-[#d5dce2] rounded-md hover:bg-white/10 hover:text-white transition-colors border-l border-white/12 ml-1 whitespace-nowrap shrink-0"
                    >
                      <Home className="w-3.5 h-3.5" />
                      <span>Menu</span>
                    </button>
                  </div>
                </div>

                {!isTouchDevice && (
                  <div
                    className="mt-1.5 text-[11px] text-[#e6eaee]/80 tracking-[0.01em] whitespace-nowrap"
                    style={{ textShadow: '0 1px 4px rgba(0,0,0,0.65)' }}
                  >
                    {hud.pointerLocked
                      ? 'Mouse look · Left click shoot · WASD move · Shift sprint · Space jump · F push · T slow-mo · M menu · Esc unlock'
                      : 'WASD move · Space jump · Left click shoot · Right drag look · L lock aim · F push · T slow-mo · M menu'}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Interactive Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onChange={updateSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
