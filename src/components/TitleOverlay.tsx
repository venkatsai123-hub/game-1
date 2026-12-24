import { SlidersHorizontal } from 'lucide-react';
import { ROUTES } from '../sim/routes';
import { VEHICLE_CATALOG, type SavedProfile } from '../sim/types';

interface TitleOverlayProps {
  profile: SavedProfile;
  onSelectRoute: (routeId: string) => void;
  onStart: () => void;
  onOpenGarage: () => void;
}

export function TitleOverlay({
  profile,
  onSelectRoute,
  onStart,
  onOpenGarage,
}: TitleOverlayProps) {
  const activeRoute = ROUTES.find((r) => r.id === profile.selectedRouteId) ?? ROUTES[0];
  const activeCar = VEHICLE_CATALOG[profile.selectedVehicleId];

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-5 sm:p-8 lg:p-10">
      {/* Main Left Negative-Space Lockup (keeps right 60% of 3D highway & car unobstructed) */}
      <div className="flex-1 flex items-center">
        <div
          className="pointer-events-auto max-w-[440px] w-full rounded-xl p-5 sm:p-6"
          style={{
            background:
              'linear-gradient(155deg, rgba(14,19,24,0.88) 0%, rgba(14,19,24,0.72) 100%)',
            border: '1px solid rgba(255,255,255,0.12)',
            boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
          }}
        >
          {/* Bespoke inline SVG Highway Shield Title Lockup */}
          <div className="flex items-center gap-3.5 mb-4">
            <svg
              width="48"
              height="52"
              viewBox="0 0 48 52"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path
                d="M24 2L44 10V26C44 38.5 34.8 46.8 24 50C13.2 46.8 4 38.5 4 26V10L24 2Z"
                fill="#0f5c39"
                stroke="#f2eee4"
                strokeWidth="2.5"
              />
              <path
                d="M17 40L21.5 14H26.5L31 40H17Z"
                fill="#192026"
              />
              <path
                d="M24 17V21M24 25V29M24 33V37"
                stroke="#e8b838"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </svg>
            <div>
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-none text-[#f6f3ec]">
                REALROUTE
              </h1>
              <p className="font-display text-lg tracking-wider text-[#e8b838] leading-tight mt-0.5">
                Drive Your World
              </p>
            </div>
          </div>

          {/* Route Selector */}
          <div className="mt-4">
            <div className="text-[11px] font-medium text-[#b9c1c9] mb-2">
              Select corridor
            </div>
            <div className="grid grid-cols-2 gap-2">
              {ROUTES.map((route) => {
                const selected = route.id === profile.selectedRouteId;
                return (
                  <button
                    key={route.id}
                    type="button"
                    onClick={() => onSelectRoute(route.id)}
                    className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#e8b838]/16 border-[#e8b838] text-[#f7f4ec]'
                        : 'bg-[#1a222a]/85 border-white/10 text-[#c9d0d6] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    <div className="font-display font-bold text-sm leading-tight truncate">
                      {route.shortName}
                    </div>
                    <div className="text-[11px] text-[#9aa5b0] truncate mt-0.5">
                      {route.highwayCode} · {route.isRealWorldAligned ? 'Approx OSM' : 'Fictional'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Corridor & Vehicle summary (unboxed metadata) */}
          <div className="mt-4 pt-3 border-t border-white/10 text-xs text-[#c1c8cf] flex items-center justify-between gap-2">
            <span className="truncate">
              {activeCar.name} · {profile.timeOfDay === 'day' ? 'Daylight' : profile.timeOfDay === 'sunset' ? 'Sunset' : 'Night'}
            </span>
            <span className="text-[#96a2ad] shrink-0">
              {activeRoute.speedLimitKmh} km/h limit
            </span>
          </div>

          {/* Primary Actions */}
          <div className="mt-4 flex items-center gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="flex-1 h-11 px-5 rounded-lg bg-[#e26c26] hover:bg-[#f07a32] text-[#ffffff] font-display font-bold text-lg tracking-wide transition-colors cursor-pointer"
            >
              Start Drive
            </button>
            <button
              type="button"
              onClick={onOpenGarage}
              aria-label="Open garage and settings"
              className="h-11 px-4 rounded-lg bg-[#1e2730] hover:bg-[#28333e] border border-white/12 text-[#f0ede6] text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Garage</span>
            </button>
          </div>
        </div>
      </div>

      {/* Single flat borderless control hint line in bottom safe margin */}
      <div className="text-center text-xs text-[#f2efe8]/90 hud-stroke tracking-wide">
        WASD / Arrows Drive · Space Handbrake · C Camera · H Horn · E/Q Gears · Esc Pause
      </div>
    </div>
  );
}
