import { useCallback, useEffect, useRef, useState } from 'react';
import { GarageModal } from './components/GarageModal';
import { PlayingHud } from './components/PlayingHud';
import { PauseModal, RouteCompleteModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { RealRouteEngine } from './game/engine';
import { loadProfile, saveProfile } from './sim/persistence';
import { getRouteById, ROUTES } from './sim/routes';
import type {
  CameraMode,
  CompiledRoad,
  GamePhase,
  HudSnapshot,
  SavedProfile,
  TimeOfDay,
  VehicleCategory,
  WheelStyle,
} from './sim/types';

interface CompletionSummary {
  routeId: string;
  finishTimeSec: number;
  topSpeedKmh: number;
  collisions: number;
  distanceKm: number;
  isNewBest: boolean;
}

const TIME_ORDER: TimeOfDay[] = ['day', 'sunset', 'night'];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RealRouteEngine | null>(null);

  const [profile, setProfile] = useState<SavedProfile>(() => loadProfile());
  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [compiledRoad, setCompiledRoad] = useState<CompiledRoad | null>(null);
  const [garageOpen, setGarageOpen] = useState(false);
  const [completion, setCompletion] = useState<CompletionSummary | null>(null);

  const persist = useCallback((next: SavedProfile) => {
    setProfile(next);
    saveProfile(next);
  }, []);

  // Initialize Three.js WebGL engine once on mount inside isolated container
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const initial = loadProfile();
    const autostart =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('autostart') === '1';

    const engine = new RealRouteEngine(
      container,
      initial,
      {
        onHudUpdate: (snap) => setHud(snap),
        onPhaseChange: (nextPhase) => {
          setPhase(nextPhase);
          if (nextPhase !== 'paused' && nextPhase !== 'title') {
            setGarageOpen(false);
          }
        },
        onRouteComplete: (summary) => {
          setCompletion(summary);
          setProfile((prev) => {
            const prevBest = prev.bestTimesSec[summary.routeId];
            const bestTimesSec = { ...prev.bestTimesSec };
            if (prevBest === undefined || summary.finishTimeSec < prevBest) {
              bestTimesSec[summary.routeId] = summary.finishTimeSec;
            }
            const updated: SavedProfile = {
              ...prev,
              totalDistanceKm: prev.totalDistanceKm + summary.distanceKm,
              bestTimesSec,
            };
            saveProfile(updated);
            return updated;
          });
        },
        onCameraChange: (mode: CameraMode) => {
          setProfile((prev) => {
            const updated = { ...prev, cameraMode: mode };
            saveProfile(updated);
            return updated;
          });
        },
        onMutedChange: (muted: boolean) => {
          setProfile((prev) => {
            const updated = { ...prev, muted };
            saveProfile(updated);
            return updated;
          });
        },
      },
      autostart
    );

    engineRef.current = engine;
    setCompiledRoad(engine.getCompiledRoad());

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectRoute = useCallback(
    (routeId: string) => {
      engineRef.current?.selectRoute(routeId);
      const road = engineRef.current?.getCompiledRoad() ?? null;
      if (road) setCompiledRoad(road);
      persist({ ...profile, selectedRouteId: routeId });
    },
    [profile, persist]
  );

  const handleStart = useCallback(() => {
    setGarageOpen(false);
    setCompletion(null);
    engineRef.current?.startDrive();
  }, []);

  const handleRestart = useCallback(() => {
    setGarageOpen(false);
    setCompletion(null);
    engineRef.current?.restartRoute();
  }, []);

  const handleUpdateVehicle = useCallback(
    (cat: VehicleCategory, paintColor: string, wheelStyle: WheelStyle) => {
      engineRef.current?.updateVehicle(cat, paintColor, wheelStyle);
      persist({
        ...profile,
        selectedVehicleId: cat,
        paintColor,
        wheelStyle,
      });
    },
    [profile, persist]
  );

  const handleUpdateSettings = useCallback(
    (
      partial: Partial<
        Pick<
          SavedProfile,
          | 'graphicsQuality'
          | 'timeOfDay'
          | 'weather'
          | 'transmission'
          | 'cameraMode'
          | 'reducedMotion'
          | 'muted'
          | 'driverName'
        >
      >
    ) => {
      const { driverName, ...engineSettings } = partial;
      void driverName;
      if (Object.keys(engineSettings).length > 0) {
        engineRef.current?.updateSettings(engineSettings);
      }
      persist({ ...profile, ...partial });
    },
    [profile, persist]
  );

  const handleCycleTimeOfDay = useCallback(() => {
    const idx = TIME_ORDER.indexOf(profile.timeOfDay);
    const next = TIME_ORDER[(idx + 1) % TIME_ORDER.length];
    handleUpdateSettings({ timeOfDay: next });
  }, [profile.timeOfDay, handleUpdateSettings]);

  const handleNextRoute = useCallback(() => {
    const idx = ROUTES.findIndex((r) => r.id === profile.selectedRouteId);
    const nextRoute = ROUTES[(idx + 1) % ROUTES.length];
    handleSelectRoute(nextRoute.id);
    setCompletion(null);
    engineRef.current?.restartRoute();
  }, [profile.selectedRouteId, handleSelectRoute]);

  const activeRoute = getRouteById(profile.selectedRouteId);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0e1318]">
      {/* Isolated WebGL canvas mount — sibling overlays never tear down the renderer */}
      <div ref={mountRef} className="w-full h-full" />

      {phase === 'title' && !garageOpen && (
        <TitleOverlay
          profile={profile}
          onSelectRoute={handleSelectRoute}
          onStart={handleStart}
          onOpenGarage={() => setGarageOpen(true)}
        />
      )}

      {phase === 'playing' && hud && compiledRoad && (
        <PlayingHud
          hud={hud}
          road={compiledRoad}
          timeOfDay={profile.timeOfDay}
          muted={profile.muted}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onCycleTimeOfDay={handleCycleTimeOfDay}
          onToggleMute={() => handleUpdateSettings({ muted: !profile.muted })}
          onRestart={handleRestart}
          onPause={() => engineRef.current?.setPhase('paused')}
          onHonk={() => engineRef.current?.honk()}
          onTouchChange={(key, active) => engineRef.current?.setTouchControl(key, active)}
        />
      )}

      {phase === 'paused' && !garageOpen && (
        <PauseModal
          routeName={activeRoute.name}
          onResume={() => engineRef.current?.setPhase('playing')}
          onRestart={handleRestart}
          onOpenGarage={() => setGarageOpen(true)}
          onTitle={() => engineRef.current?.setPhase('title')}
        />
      )}

      {phase === 'gameover' && completion && (
        <RouteCompleteModal
          routeName={activeRoute.name}
          finishTimeSec={completion.finishTimeSec}
          bestTimeSec={profile.bestTimesSec[completion.routeId] ?? null}
          topSpeedKmh={completion.topSpeedKmh}
          collisions={completion.collisions}
          isNewBest={completion.isNewBest}
          onDriveAgain={handleRestart}
          onNextRoute={handleNextRoute}
          onTitle={() => {
            setCompletion(null);
            engineRef.current?.setPhase('title');
          }}
        />
      )}

      {garageOpen && (
        <GarageModal
          profile={profile}
          onClose={() => setGarageOpen(false)}
          onUpdateVehicle={handleUpdateVehicle}
          onUpdateSettings={handleUpdateSettings}
        />
      )}
    </main>
  );
}
