import { useState } from 'react';
import { X } from 'lucide-react';
import { getRouteById } from '../sim/routes';
import {
  GRAPHICS_PRESETS,
  PAINT_SWATCHES,
  VEHICLE_CATALOG,
  VEHICLE_ORDER,
  type GraphicsQuality,
  type SavedProfile,
  type TimeOfDay,
  type TransmissionMode,
  type VehicleCategory,
  type WeatherMode,
  type WheelStyle,
} from '../sim/types';

interface GarageModalProps {
  profile: SavedProfile;
  onClose: () => void;
  onUpdateVehicle: (cat: VehicleCategory, paintColor: string, wheelStyle: WheelStyle) => void;
  onUpdateSettings: (
    partial: Partial<
      Pick<
        SavedProfile,
        'graphicsQuality' | 'timeOfDay' | 'weather' | 'transmission' | 'reducedMotion' | 'driverName'
      >
    >
  ) => void;
}

const PROVENANCE_LABELS = {
  verified_alignment: 'Aligned',
  estimated_dimensions: 'Estimated',
  procedural_scenery: 'Procedural',
  fictional_practice: 'Fictional',
};

export function GarageModal({
  profile,
  onClose,
  onUpdateVehicle,
  onUpdateSettings,
}: GarageModalProps) {
  const [tab, setTab] = useState<'vehicles' | 'graphics' | 'sources'>('vehicles');
  const route = getRouteById(profile.selectedRouteId);
  const car = VEHICLE_CATALOG[profile.selectedVehicleId];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="Garage and settings"
    >
      <div className="w-full max-w-[680px] max-h-[88vh] flex flex-col rounded-xl bg-[#121820] border border-white/15 shadow-2xl overflow-hidden text-[#f2efe8]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-bold leading-none">Garage & Settings</h2>
            <p className="text-xs text-[#9aa6b2] mt-1">
              {route.name} · {profile.totalDistanceKm.toFixed(1)} km driven
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close garage"
            className="w-9 h-9 rounded-lg bg-white/6 hover:bg-white/14 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-5 py-2.5 bg-[#0d1218] border-b border-white/10">
          {(
            [
              ['vehicles', 'Vehicles & Paint'],
              ['graphics', 'Graphics & World'],
              ['sources', 'Map Sources & Profile'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                tab === id
                  ? 'bg-[#e26c26] text-white'
                  : 'text-[#b5bec7] hover:text-white hover:bg-white/8'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'vehicles' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {VEHICLE_ORDER.map((id) => {
                  const v = VEHICLE_CATALOG[id];
                  const active = profile.selectedVehicleId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdateVehicle(id, v.defaultColor, profile.wheelStyle)}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#e26c26]/18 border-[#e26c26]'
                          : 'bg-[#1a222c] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="font-display font-bold text-base leading-tight">{v.name}</div>
                      <div className="text-[11px] text-[#9aa6b2] mt-0.5">{v.categoryLabel}</div>
                      <div className="font-instrument text-xs text-[#e8b838] mt-2">
                        {v.maxSpeedKmh} km/h
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Spec bars for selected vehicle */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/10">
                {[
                  { label: 'Top Speed', val: Math.round((car.maxSpeedKmh / 240) * 100), txt: `${car.maxSpeedKmh} km/h` },
                  { label: 'Acceleration', val: Math.round((car.engineForce / 19) * 100), txt: `${car.engineForce.toFixed(1)}` },
                  { label: 'Braking', val: Math.round((car.brakeForce / 26) * 100), txt: `${car.brakeForce.toFixed(1)}` },
                  { label: 'Handling', val: Math.round((car.handlingGrip / 13) * 100), txt: `${car.handlingGrip.toFixed(1)}` },
                ].map((s) => (
                  <div key={s.label}>
                    <div className="flex justify-between text-[11px] text-[#b4bec7] mb-1">
                      <span>{s.label}</span>
                      <span className="font-instrument">{s.txt}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-[#e8b838]"
                        style={{ width: `${Math.min(100, s.val)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Paint swatches */}
              <div className="pt-2 border-t border-white/10">
                <div className="text-xs font-medium text-[#c0c8d0] mb-2">Body color</div>
                <div className="flex flex-wrap gap-2">
                  {PAINT_SWATCHES.map((sw) => {
                    const active = profile.paintColor.toLowerCase() === sw.hex.toLowerCase();
                    return (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() =>
                          onUpdateVehicle(profile.selectedVehicleId, sw.hex, profile.wheelStyle)
                        }
                        aria-label={`Paint ${sw.name}`}
                        className={`w-8 h-8 rounded-full border-2 transition-transform cursor-pointer ${
                          active ? 'border-[#e8b838] scale-110' : 'border-white/25'
                        }`}
                        style={{ backgroundColor: sw.hex }}
                        title={sw.name}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Wheel styles */}
              <div className="pt-2 border-t border-white/10">
                <div className="text-xs font-medium text-[#c0c8d0] mb-2">Wheel style</div>
                <div className="flex gap-2">
                  {(['alloy', 'sport', 'rugged'] as WheelStyle[]).map((ws) => (
                    <button
                      key={ws}
                      type="button"
                      onClick={() =>
                        onUpdateVehicle(profile.selectedVehicleId, profile.paintColor, ws)
                      }
                      className={`px-3.5 py-1.5 rounded-md border text-xs capitalize cursor-pointer ${
                        profile.wheelStyle === ws
                          ? 'bg-[#e8b838]/20 border-[#e8b838] text-white'
                          : 'bg-[#1a222c] border-white/12 text-[#b8c1c9]'
                      }`}
                    >
                      {ws}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === 'graphics' && (
            <div className="space-y-4">
              <div>
                <div className="text-xs font-medium text-[#c0c8d0] mb-2">Graphics quality</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => {
                    const p = GRAPHICS_PRESETS[q];
                    return (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onUpdateSettings({ graphicsQuality: q })}
                        className={`text-left p-2.5 rounded-lg border cursor-pointer ${
                          profile.graphicsQuality === q
                            ? 'bg-[#e26c26]/18 border-[#e26c26] text-white'
                            : 'bg-[#1a222c] border-white/10 text-[#b8c1c9]'
                        }`}
                      >
                        <div className="font-semibold text-sm">{p.label}</div>
                        <div className="text-[11px] text-[#95a2ae] mt-0.5">{p.targetFpsLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
                <div>
                  <div className="text-xs font-medium text-[#c0c8d0] mb-2">Time of day</div>
                  <div className="flex gap-2">
                    {(['day', 'sunset', 'night'] as TimeOfDay[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => onUpdateSettings({ timeOfDay: t })}
                        className={`flex-1 py-2 rounded-md border text-xs capitalize cursor-pointer ${
                          profile.timeOfDay === t
                            ? 'bg-[#e8b838]/20 border-[#e8b838] text-white'
                            : 'bg-[#1a222c] border-white/10 text-[#b8c1c9]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-[#c0c8d0] mb-2">Weather (simulated)</div>
                  <div className="flex gap-2">
                    {(['clear', 'haze', 'monsoon'] as WeatherMode[]).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onUpdateSettings({ weather: w })}
                        className={`flex-1 py-2 rounded-md border text-xs capitalize cursor-pointer ${
                          profile.weather === w
                            ? 'bg-[#e8b838]/20 border-[#e8b838] text-white'
                            : 'bg-[#1a222c] border-white/10 text-[#b8c1c9]'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
                <div>
                  <div className="text-xs font-medium text-[#c0c8d0] mb-2">Transmission</div>
                  <div className="flex gap-2">
                    {(['auto', 'manual'] as TransmissionMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onUpdateSettings({ transmission: m })}
                        className={`flex-1 py-2 rounded-md border text-xs capitalize cursor-pointer ${
                          profile.transmission === m
                            ? 'bg-[#e8b838]/20 border-[#e8b838] text-white'
                            : 'bg-[#1a222c] border-white/10 text-[#b8c1c9]'
                        }`}
                      >
                        {m === 'auto' ? 'Automatic' : 'Manual (E/Q)'}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#1a222c] border border-white/10 cursor-pointer self-end">
                  <span className="text-xs text-[#d6dce2]">Reduced camera motion</span>
                  <input
                    type="checkbox"
                    checked={profile.reducedMotion}
                    onChange={(e) => onUpdateSettings({ reducedMotion: e.target.checked })}
                    className="w-4 h-4 accent-[#e26c26]"
                  />
                </label>
              </div>
            </div>
          )}

          {tab === 'sources' && (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="driver-name-input"
                  className="block text-xs font-medium text-[#c0c8d0] mb-1.5"
                >
                  Local driver profile name
                </label>
                <input
                  id="driver-name-input"
                  type="text"
                  maxLength={32}
                  value={profile.driverName}
                  onChange={(e) => onUpdateSettings({ driverName: e.target.value })}
                  className="w-full max-w-xs h-10 px-3 rounded-lg bg-[#0d1218] border border-white/15 text-sm text-white focus:outline-none focus:border-[#e8b838]"
                />
                <p className="text-[11px] text-[#8f9ca8] mt-1">
                  Saved locally in your browser. Cloud accounts and payments are deferred for this MVP.
                </p>
              </div>

              <div className="pt-3 border-t border-white/10">
                <div className="text-sm font-display font-bold text-[#f2efe8] mb-1">
                  Data Provenance · {route.name}
                </div>
                <p className="text-xs text-[#b4bec7] leading-relaxed">
                  {route.sourceAttribution}. {route.dataAgeNote}.
                </p>
                <p className="text-xs text-[#98a5b2] mt-1.5 leading-relaxed">
                  {route.accuracyLimitations}
                </p>

                <div className="mt-3 divide-y divide-white/8 border-t border-b border-white/10">
                  {route.provenanceBreakdown.map((item) => (
                    <div
                      key={item.feature}
                      className="py-2 flex items-start justify-between gap-4 text-xs"
                    >
                      <div>
                        <div className="text-[#ebe7de] font-medium">{item.feature}</div>
                        <div className="text-[#95a2ae] mt-0.5">{item.detail}</div>
                      </div>
                      <span className="text-[#e8b838] font-medium shrink-0">
                        {PROVENANCE_LABELS[item.category]}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-[#0d1218] border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-5 rounded-lg bg-[#e26c26] hover:bg-[#ef7932] text-white text-sm font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
