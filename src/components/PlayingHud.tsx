import {
  Camera,
  Pause,
  RotateCcw,
  Sun,
  Moon,
  Sunset,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { CompiledRoad, HudSnapshot, TimeOfDay } from '../sim/types';
import { Minimap } from './Minimap';

interface PlayingHudProps {
  hud: HudSnapshot;
  road: CompiledRoad;
  timeOfDay: TimeOfDay;
  muted: boolean;
  onCycleCamera: () => void;
  onCycleTimeOfDay: () => void;
  onToggleMute: () => void;
  onRestart: () => void;
  onPause: () => void;
  onHonk: () => void;
  onTouchChange: (
    key: 'left' | 'right' | 'throttle' | 'brake' | 'handbrake',
    active: boolean
  ) => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const CAMERA_LABELS = {
  chase: 'Chase',
  cockpit: 'Cockpit',
  hood: 'Hood',
  cinematic: 'Replay',
};

export function PlayingHud({
  hud,
  road,
  timeOfDay,
  muted,
  onCycleCamera,
  onCycleTimeOfDay,
  onToggleMute,
  onRestart,
  onPause,
  onHonk,
  onTouchChange,
}: PlayingHudProps) {
  const distKm = (hud.roadS / 1000).toFixed(2);
  const totalKm = (hud.totalLength / 1000).toFixed(2);
  const progressPct = Math.max(0, Math.min(100, (hud.roadS / hud.totalLength) * 100));
  const overSpeed = hud.speedKmh > hud.speedLimitKmh + 5;

  const rpmDeg = Math.round(hud.rpmRatio * 180);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left: Compact Corridor Progress & Speed Limit Sign */}
        <div className="flex items-start gap-2 min-w-0">
          {/* Indian circular speed limit sign */}
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-[#f4f1ea] border-[3px] sm:border-[4px] border-[#c92a2a] flex flex-col items-center justify-center shadow-md shrink-0">
            <span className="font-display font-extrabold text-xs sm:text-base leading-none text-[#16191d] font-instrument">
              {hud.speedLimitKmh}
            </span>
          </div>

          <div className="rounded-lg bg-[#0e141a]/84 border border-white/12 px-2.5 py-1.5 sm:px-3 sm:py-2 shadow-md min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-display font-bold tracking-wide text-[#f4f1ea] whitespace-nowrap">
              <span className="truncate max-w-[100px] sm:max-w-none">{road.route.shortName}</span>
              <span className="text-[#96a3af] font-normal">·</span>
              <span className="font-instrument text-[#e8b838]">{formatClock(hud.elapsedSec)}</span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <div className="w-14 sm:w-32 h-1.5 rounded-full bg-white/15 overflow-hidden shrink-0">
                <div
                  className="h-full bg-[#e26c26] transition-[width] duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="font-instrument text-[10px] sm:text-[11px] text-[#cfd6dc] whitespace-nowrap">
                {distKm}/{totalKm} km
              </span>
            </div>
            <div className="hidden sm:block text-[10px] text-[#97a4b0] mt-1 whitespace-nowrap">
              {road.route.isRealWorldAligned ? 'Approx OSM · Simulated traffic' : 'Fictional practice loop'}
            </div>
          </div>
        </div>

        {/* Top-Right: Utility Icon Buttons + Route Minimap */}
        <div className="flex flex-col items-end gap-2 shrink-0">
          <div className="flex items-center gap-1 sm:gap-1.5 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCamera();
              }}
              aria-label={`Switch camera (${CAMERA_LABELS[hud.cameraMode]})`}
              className="h-8 w-8 sm:w-auto sm:h-9 sm:px-2.5 rounded-lg bg-[#0e141a]/86 hover:bg-[#1a242e] border border-white/15 text-[#f2efe8] flex items-center justify-center gap-1.5 text-xs cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{CAMERA_LABELS[hud.cameraMode]}</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleTimeOfDay();
              }}
              aria-label="Cycle time of day"
              className="hidden sm:flex w-9 h-9 rounded-lg bg-[#0e141a]/86 hover:bg-[#1a242e] border border-white/15 text-[#f2efe8] items-center justify-center cursor-pointer"
            >
              {timeOfDay === 'day' ? (
                <Sun className="w-4 h-4 text-[#e8b838]" />
              ) : timeOfDay === 'sunset' ? (
                <Sunset className="w-4 h-4 text-[#f08344]" />
              ) : (
                <Moon className="w-4 h-4 text-[#a9c4eb]" />
              )}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#0e141a]/86 hover:bg-[#1a242e] border border-white/15 text-[#f2efe8] flex items-center justify-center cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#9ea8b2]" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onRestart();
              }}
              aria-label="Restart route"
              className="hidden sm:flex w-9 h-9 rounded-lg bg-[#0e141a]/86 hover:bg-[#1a242e] border border-white/15 text-[#f2efe8] items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              aria-label="Pause simulation"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#0e141a]/86 hover:bg-[#1a242e] border border-white/15 text-[#f2efe8] flex items-center justify-center cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>
          <div className="hidden sm:block">
            <Minimap
              road={road}
              playerX={hud.playerX}
              playerZ={hud.playerZ}
              playerYaw={hud.playerYaw}
            />
          </div>
        </div>
      </div>

      {/* Transient Top-Center Alerts (Wrong side of Indian divided highway / Red signal ahead) */}
      <div className="fixed top-16 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 pointer-events-none">
        {hud.wrongWay && (
          <div className="px-4 py-1.5 rounded-md bg-[#b82d25] text-white font-display font-bold text-sm tracking-wide shadow-lg whitespace-nowrap">
            Keep Left · Oncoming Lane
          </div>
        )}
        {!hud.wrongWay && hud.activeSignal && hud.activeSignal.light !== 'green' && (
          <div className="px-3.5 py-1 rounded-md bg-[#0e141a]/90 border border-white/15 text-xs font-medium text-[#f4f1ea] shadow-md flex items-center gap-2 whitespace-nowrap">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{
                backgroundColor: hud.activeSignal.light === 'red' ? '#e53935' : '#f5b027',
              }}
            />
            <span>
              {hud.activeSignal.light === 'red' ? 'Red signal' : 'Amber signal'} ·{' '}
              {hud.activeSignal.distanceMeters} m ahead
            </span>
          </div>
        )}
        {hud.isOffRoad && (
          <div className="px-3 py-1 rounded-md bg-[#6b4f21]/90 text-[#f9edd2] text-xs font-medium whitespace-nowrap">
            Unpaved Shoulder · Lower Grip
          </div>
        )}
      </div>

      {/* Bottom Row: Mobile Touch Controls (Left) + Automotive Speedometer Cluster (Right) */}
      <div className="flex items-end justify-between gap-2">
        {/* Touch Steering & Pedals for mobile/narrow viewports */}
        <div className="flex items-end gap-1.5 sm:gap-2 pointer-events-auto sm:opacity-80 hover:opacity-100 transition-opacity">
          <button
            type="button"
            aria-label="Steer left"
            onPointerDown={() => onTouchChange('left', true)}
            onPointerUp={() => onTouchChange('left', false)}
            onPointerLeave={() => onTouchChange('left', false)}
            onPointerCancel={() => onTouchChange('left', false)}
            className="w-12 h-12 sm:w-10 sm:h-10 rounded-lg bg-[#0e141a]/86 border border-white/15 text-white font-display font-bold text-lg flex items-center justify-center active:bg-[#e26c26] cursor-pointer"
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Steer right"
            onPointerDown={() => onTouchChange('right', true)}
            onPointerUp={() => onTouchChange('right', false)}
            onPointerLeave={() => onTouchChange('right', false)}
            onPointerCancel={() => onTouchChange('right', false)}
            className="w-12 h-12 sm:w-10 sm:h-10 rounded-lg bg-[#0e141a]/86 border border-white/15 text-white font-display font-bold text-lg flex items-center justify-center active:bg-[#e26c26] cursor-pointer"
          >
            ▶
          </button>
          <button
            type="button"
            aria-label="Horn"
            onClick={onHonk}
            className="hidden sm:flex h-10 px-3 rounded-lg bg-[#0e141a]/82 border border-white/15 text-[#e8b838] text-xs font-semibold items-center cursor-pointer active:bg-[#e8b838] active:text-[#111]"
          >
            Horn
          </button>
        </div>

        {/* Right: Speedometer + mobile pedals stacked cleanly on narrow viewports */}
        <div className="flex flex-col sm:flex-row items-end gap-2">
          <div className="rounded-xl bg-[#0e141a]/88 border border-white/12 px-3 py-1.5 sm:px-4 sm:py-2.5 shadow-lg min-w-[116px] sm:min-w-[164px]">
            {/* RPM bar */}
            <div className="w-full h-1.5 rounded-full bg-white/12 overflow-hidden mb-1">
              <div
                className="h-full transition-[width] duration-75"
                style={{
                  width: `${Math.min(100, Math.round(hud.rpmRatio * 100))}%`,
                  backgroundColor: hud.rpmRatio > 0.85 ? '#d93829' : hud.isElectric ? '#2ea3a0' : '#e8b838',
                }}
              />
            </div>
            <div className="flex items-baseline justify-between gap-2.5">
              <div>
                <span
                  data-testid="hud-speed"
                  className={`font-instrument font-bold text-2xl sm:text-4xl leading-none ${
                    overSpeed ? 'text-[#f06e58]' : 'text-[#f7f4ec]'
                  }`}
                >
                  {hud.speedKmh}
                </span>
                <span className="font-display text-[10px] sm:text-xs text-[#9aa6b2] ml-1">KM/H</span>
              </div>
              <div className="text-right">
                <div className="font-instrument font-bold text-base sm:text-xl leading-none text-[#e8b838]">
                  {hud.gearLabel}
                </div>
                <div className="hidden sm:block text-[10px] text-[#9aa6b2] mt-0.5">
                  {hud.transmission === 'auto' ? 'Auto' : 'Manual'}
                </div>
              </div>
            </div>
            <div className="hidden sm:flex items-center justify-between text-[10px] text-[#8d99a6] mt-1.5 pt-1 border-t border-white/10">
              <span>{hud.isHandbraking ? 'Handbrake' : hud.isBraking ? 'Braking' : hud.isElectric ? 'EV Drive' : `${Math.round(hud.rpmRatio * 100)}% RPM`}</span>
              <span>Hits: {hud.collisions}</span>
            </div>
            <span className="sr-only">{rpmDeg}</span>
          </div>

          <div className="flex sm:hidden items-end gap-1.5 pointer-events-auto">
            <button
              type="button"
              aria-label="Brake or reverse"
              onPointerDown={() => onTouchChange('brake', true)}
              onPointerUp={() => onTouchChange('brake', false)}
              onPointerLeave={() => onTouchChange('brake', false)}
              onPointerCancel={() => onTouchChange('brake', false)}
              className="w-12 h-12 rounded-lg bg-[#6e211f]/90 border border-white/20 text-white text-xs font-bold active:bg-[#c4342f]"
            >
              BRK
            </button>
            <button
              type="button"
              aria-label="Accelerate"
              onPointerDown={() => onTouchChange('throttle', true)}
              onPointerUp={() => onTouchChange('throttle', false)}
              onPointerLeave={() => onTouchChange('throttle', false)}
              onPointerCancel={() => onTouchChange('throttle', false)}
              className="w-14 h-12 rounded-lg bg-[#1d5e3a]/90 border border-white/20 text-white text-xs font-bold active:bg-[#2a8a55]"
            >
              GAS
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
