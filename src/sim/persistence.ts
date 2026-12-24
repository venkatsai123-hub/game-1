import type { SavedProfile } from './types';

const STORAGE_KEY = 'realroute_profile_v1';

export const DEFAULT_PROFILE: SavedProfile = {
  driverName: 'Guest Driver',
  selectedRouteId: 'toopran-nh44',
  selectedVehicleId: 'hatchback',
  paintColor: '#d96b27',
  wheelStyle: 'alloy',
  graphicsQuality: 'high',
  timeOfDay: 'day',
  weather: 'clear',
  transmission: 'auto',
  cameraMode: 'chase',
  reducedMotion: false,
  muted: false,
  totalDistanceKm: 0,
  bestTimesSec: {},
};

export function loadProfile(): SavedProfile {
  if (typeof window === 'undefined') return { ...DEFAULT_PROFILE };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE };
    const parsed = JSON.parse(raw) as Partial<SavedProfile>;
    return {
      ...DEFAULT_PROFILE,
      ...parsed,
      bestTimesSec:
        parsed.bestTimesSec && typeof parsed.bestTimesSec === 'object'
          ? parsed.bestTimesSec
          : {},
    };
  } catch {
    return { ...DEFAULT_PROFILE };
  }
}

export function saveProfile(profile: SavedProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}
