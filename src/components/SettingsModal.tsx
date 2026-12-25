import React from 'react';
import { RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { DEFAULT_SETTINGS, type BloodIntensity, type GameSettings } from '../game/types';

interface SettingsModalProps {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
}

const BLOOD_OPTIONS: Array<{ value: BloodIntensity; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
];

const SLOW_MO_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0.2, label: '0.2×' },
  { value: 0.28, label: '0.28×' },
  { value: 0.45, label: '0.45×' },
];

const NPC_OPTIONS = [3, 4, 5, 7];

export function SettingsModal({ settings, onChange, onClose }: SettingsModalProps) {
  const update = <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(12, 15, 18, 0.72)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="w-full max-w-[440px] max-h-[90vh] overflow-y-auto rounded-lg border border-white/14 text-[#f4f1ec] shadow-2xl"
        style={{ backgroundColor: 'rgba(18, 22, 26, 0.96)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="font-display text-[22px] font-bold tracking-[0.05em] uppercase leading-none">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex items-center justify-center w-8 h-8 rounded-md text-[#b8c2cc] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 flex flex-col gap-5 text-[13px]">
          {/* Audio */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[#d8dfe5] font-medium">Audio Volume</span>
              <div className="flex items-center gap-2.5">
                <span className="font-mono-tabular text-[12px] text-[#aeb8c2] w-9 text-right">
                  {settings.muted ? 'Off' : `${Math.round(settings.volume * 100)}%`}
                </span>
                <button
                  type="button"
                  onClick={() => update('muted', !settings.muted)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    settings.muted
                      ? 'border-[#c93838]/60 bg-[#c93838]/20 text-[#f4b6b6]'
                      : 'border-white/15 bg-white/5 text-[#e6eaee] hover:bg-white/10'
                  }`}
                >
                  {settings.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{settings.muted ? 'Muted' : 'On'}</span>
                </button>
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={settings.volume}
              disabled={settings.muted}
              onChange={(e) => update('volume', parseFloat(e.target.value))}
              className="w-full accent-[#c93838] disabled:opacity-40 cursor-pointer"
            />
          </div>

          {/* Look Sensitivity */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[#d8dfe5] font-medium">Look Sensitivity</span>
              <span className="font-mono-tabular text-[12px] text-[#aeb8c2]">
                {settings.sensitivity.toFixed(1)}×
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.2}
              step={0.1}
              value={settings.sensitivity}
              onChange={(e) => update('sensitivity', parseFloat(e.target.value))}
              className="w-full accent-[#c93838] cursor-pointer"
            />
          </div>

          {/* Field of View */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[#d8dfe5] font-medium">Field of View</span>
              <span className="font-mono-tabular text-[12px] text-[#aeb8c2]">
                {Math.round(settings.fov)}°
              </span>
            </div>
            <input
              type="range"
              min={55}
              max={88}
              step={1}
              value={settings.fov}
              onChange={(e) => update('fov', parseInt(e.target.value, 10))}
              className="w-full accent-[#c93838] cursor-pointer"
            />
          </div>

          {/* Blood Intensity */}
          <div className="flex flex-col gap-2">
            <span className="text-[#d8dfe5] font-medium">Blood Intensity</span>
            <div className="grid grid-cols-3 gap-1.5">
              {BLOOD_OPTIONS.map((opt) => {
                const active = settings.bloodIntensity === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => update('bloodIntensity', opt.value)}
                    className={`py-2 text-[12px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#c93838] border-[#c93838] text-white'
                        : 'bg-white/5 border-white/12 text-[#d5dce2] hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slow-Mo Strength */}
          <div className="flex flex-col gap-2">
            <span className="text-[#d8dfe5] font-medium">Slow-Motion Speed</span>
            <div className="grid grid-cols-3 gap-1.5">
              {SLOW_MO_OPTIONS.map((opt) => {
                const active = Math.abs(settings.slowMoScale - opt.value) < 0.01;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => update('slowMoScale', opt.value)}
                    className={`py-2 text-[12px] font-mono-tabular font-medium rounded-md border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#c9872b] border-[#c9872b] text-[#14171a]'
                        : 'bg-white/5 border-white/12 text-[#d5dce2] hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* NPC Count */}
          <div className="flex flex-col gap-2">
            <span className="text-[#d8dfe5] font-medium">Arena Targets</span>
            <div className="grid grid-cols-4 gap-1.5">
              {NPC_OPTIONS.map((count) => {
                const active = settings.npcCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => update('npcCount', count)}
                    className={`py-2 text-[12px] font-mono-tabular font-medium rounded-md border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#c93838] border-[#c93838] text-white'
                        : 'bg-white/5 border-white/12 text-[#d5dce2] hover:bg-white/10'
                    }`}
                  >
                    {count}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-white/10">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_SETTINGS })}
            className="flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium text-[#b8c2cc] hover:text-white rounded-md hover:bg-white/8 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Defaults</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-[12px] font-semibold bg-[#f4f1ec] text-[#14171a] rounded-md hover:bg-white transition-colors whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
