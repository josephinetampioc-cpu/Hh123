import React, { useRef, useState } from 'react';
import { ArrowUp, Crosshair, Hand, Scissors, Wind } from 'lucide-react';
import type { RagdollGameEngine } from '../game/engine';
import type { WeaponId } from '../game/types';

interface TouchControlsProps {
  engineRef: React.RefObject<RagdollGameEngine | null>;
  weapon: WeaponId;
}

const STICK_RADIUS = 44;

export const TouchControls: React.FC<TouchControlsProps> = ({ engineRef, weapon }) => {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const movePointerId = useRef<number | null>(null);
  const stickOrigin = useRef({ x: 0, y: 0 });

  const lookPointerId = useRef<number | null>(null);
  const lastLook = useRef({ x: 0, y: 0 });

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (movePointerId.current !== null) return;
    movePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    stickOrigin.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateStick(e.clientX, e.clientY);
  };

  const updateStick = (cx: number, cy: number) => {
    const dx = cx - stickOrigin.current.x;
    const dy = cy - stickOrigin.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(STICK_RADIUS, dist);
    const ang = Math.atan2(dy, dx);
    const kx = dist > 0 ? Math.cos(ang) * clamped : 0;
    const ky = dist > 0 ? Math.sin(ang) * clamped : 0;
    setKnob({ x: kx, y: ky });
    engineRef.current?.setVirtualMove(-ky / STICK_RADIUS, kx / STICK_RADIUS);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== movePointerId.current) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== movePointerId.current) return;
    e.stopPropagation();
    movePointerId.current = null;
    setKnob({ x: 0, y: 0 });
    engineRef.current?.setVirtualMove(0, 0);
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== null) return;
    lookPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    lastLook.current = { x: e.clientX, y: e.clientY };
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== lookPointerId.current) return;
    const dx = e.clientX - lastLook.current.x;
    const dy = e.clientY - lastLook.current.y;
    lastLook.current = { x: e.clientX, y: e.clientY };
    engineRef.current?.addLookDelta(dx * 1.15, dy * 1.15);
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== lookPointerId.current) return;
    lookPointerId.current = null;
  };

  return (
    <>
      {/* Invisible right-side swipe-to-look area */}
      <div
        className="fixed top-14 right-0 bottom-20 left-[42%] z-20 touch-none"
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
      />

      {/* Left Virtual Movement Thumbstick */}
      <div
        className="fixed bottom-24 left-5 z-30 w-28 h-28 rounded-full border border-white/25 touch-none flex items-center justify-center"
        style={{ backgroundColor: 'rgba(18, 22, 26, 0.42)' }}
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickUp}
        onPointerCancel={handleStickUp}
      >
        <div
          className="w-12 h-12 rounded-full border border-white/40"
          style={{
            backgroundColor: 'rgba(244, 241, 236, 0.35)',
            transform: `translate(${knob.x}px, ${knob.y}px)`,
          }}
        />
      </div>

      {/* Right Thumb Action Buttons */}
      <div className="fixed bottom-24 right-5 z-30 flex flex-col items-end gap-3 touch-none">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Push"
            onPointerDown={(e) => {
              e.stopPropagation();
              engineRef.current?.triggerShoveAtCursor(false);
            }}
            className="w-12 h-12 rounded-full border border-white/25 text-white flex items-center justify-center active:scale-95 transition-transform"
            style={{ backgroundColor: 'rgba(18, 22, 26, 0.65)' }}
          >
            <Wind className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label="Jump"
            onPointerDown={(e) => {
              e.stopPropagation();
              engineRef.current?.triggerJump();
            }}
            className="w-12 h-12 rounded-full border border-white/25 text-white flex items-center justify-center active:scale-95 transition-transform"
            style={{ backgroundColor: 'rgba(18, 22, 26, 0.65)' }}
          >
            <ArrowUp className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          aria-label="Fire"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            engineRef.current?.setVirtualFire(true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            engineRef.current?.setVirtualFire(false);
          }}
          onPointerCancel={() => engineRef.current?.setVirtualFire(false)}
          className="w-[72px] h-[72px] rounded-full border-2 border-white/40 text-white flex items-center justify-center shadow-lg active:scale-95 transition-transform"
          style={{ backgroundColor: 'rgba(201, 56, 56, 0.88)' }}
        >
          {weapon === 'knife' ? (
            <Scissors className="w-7 h-7" />
          ) : weapon === 'grab' ? (
            <Hand className="w-7 h-7" />
          ) : (
            <Crosshair className="w-7 h-7" />
          )}
        </button>
      </div>
    </>
  );
};
