import { getIndianLaneCenterOffset, roadToWorld } from './geospatial';
import type {
  ActiveSignalState,
  CompiledRoad,
  SignalLight,
  TrafficArchetype,
  TrafficVehicle,
} from './types';

const ARCHETYPE_SPECS: Record<
  TrafficArchetype,
  { length: number; width: number; height: number; cruiseMin: number; cruiseMax: number; colors: string[] }
> = {
  auto: {
    length: 2.75,
    width: 1.32,
    height: 1.72,
    cruiseMin: 7.5,
    cruiseMax: 10.5,
    colors: ['#1e6b3a'], // classic Indian auto green/yellow (roof yellow applied in model)
  },
  hatchback: {
    length: 3.9,
    width: 1.72,
    height: 1.48,
    cruiseMin: 12.5,
    cruiseMax: 19.5,
    colors: ['#d7d5ce', '#b5b8bc', '#3a5f7d', '#9e382e', '#4b5b61'],
  },
  bus: {
    length: 10.2,
    width: 2.48,
    height: 3.15,
    cruiseMin: 11.0,
    cruiseMax: 15.0,
    colors: ['#a83228', '#2c5c8a'],
  },
  truck: {
    length: 7.6,
    width: 2.38,
    height: 3.25,
    cruiseMin: 10.0,
    cruiseMax: 14.0,
    colors: ['#c98225', '#346680', '#9f402a'],
  },
};

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Evaluate active traffic signals along the compiled route for the current simulation time.
 */
export function evaluateTrafficSignals(road: CompiledRoad, simTimeSec: number): ActiveSignalState[] {
  return road.route.signals.map((sig) => {
    const totalCycle = sig.greenSec + sig.amberSec + sig.redSec;
    const t = ((simTimeSec + sig.cycleOffsetSec) % totalCycle + totalCycle) % totalCycle;
    let light: SignalLight = 'green';
    let remainingSec = sig.greenSec - t;
    if (t >= sig.greenSec && t < sig.greenSec + sig.amberSec) {
      light = 'amber';
      remainingSec = sig.greenSec + sig.amberSec - t;
    } else if (t >= sig.greenSec + sig.amberSec) {
      light = 'red';
      remainingSec = totalCycle - t;
    }
    return {
      s: sig.distanceRatio * road.totalLength,
      light,
      remainingSec,
    };
  });
}

/**
 * Spawn deterministic Indian left-hand driving traffic vehicles along a compiled road.
 */
export function spawnTrafficVehicles(road: CompiledRoad, count: number): TrafficVehicle[] {
  const rand = seededRandom(44019 + road.route.id.length * 131);
  const vehicles: TrafficVehicle[] = [];
  const laneCount = road.route.lanesPerSide;
  const archetypes: TrafficArchetype[] = ['auto', 'hatchback', 'hatchback', 'bus', 'truck', 'hatchback'];

  for (let i = 0; i < count; i++) {
    const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
    // Keep same-direction cars slightly clear of initial player spawn (18m)
    let roadS = ((i + 1) / (count + 1)) * road.totalLength;
    if (direction === 1 && roadS < 75) {
      roadS = 75 + rand() * 80;
    }
    roadS = Math.min(road.totalLength - 45, roadS);

    const archetype =
      road.route.theme === 'urban' && rand() < 0.1
        ? 'bus'
        : archetypes[Math.floor(rand() * archetypes.length)];
    const spec = ARCHETYPE_SPECS[archetype];
    const laneIndex =
      archetype === 'auto' || archetype === 'truck' || archetype === 'bus'
        ? Math.min(laneCount - 1, laneCount - 1) // outer slow left lane in India
        : Math.floor(rand() * laneCount);

    const lateralOffset = getIndianLaneCenterOffset(road, direction, laneIndex);
    const cruise = spec.cruiseMin + rand() * (spec.cruiseMax - spec.cruiseMin);
    const color = spec.colors[Math.floor(rand() * spec.colors.length)];
    const w = roadToWorld(road, roadS, lateralOffset);

    vehicles.push({
      id: i + 1,
      archetype,
      roadS,
      direction,
      laneIndex,
      lateralOffset,
      speedMps: cruise,
      targetSpeedMps: cruise,
      maxSpeedMps: cruise,
      length: spec.length,
      width: spec.width,
      height: spec.height,
      color,
      braking: false,
      worldX: w.x,
      worldY: w.y,
      worldZ: w.z,
      yaw: direction === 1 ? w.sample.yaw : w.sample.yaw + Math.PI,
    });
  }

  return vehicles;
}

/**
 * Step AI traffic respecting Indian left-hand lane discipline, safe following distance,
 * and active traffic signals.
 */
export function stepTrafficVehicles(
  traffic: TrafficVehicle[],
  road: CompiledRoad,
  signals: ActiveSignalState[],
  dt: number
): void {
  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  if (safeDt <= 0) return;

  for (let i = 0; i < traffic.length; i++) {
    const v = traffic[i];
    let targetSpeed = v.maxSpeedMps;
    v.braking = false;

    // 1. Safe following distance behind vehicles in the same direction & lane
    for (let j = 0; j < traffic.length; j++) {
      if (i === j) continue;
      const other = traffic[j];
      if (other.direction !== v.direction) continue;
      if (Math.abs(other.lateralOffset - v.lateralOffset) > 1.8) continue;

      const deltaS = (other.roadS - v.roadS) * v.direction;
      const gap = deltaS - (v.length + other.length) * 0.5;
      if (gap > 0 && gap < 22) {
        const safeSpeed = Math.max(0, other.speedMps * ((gap - 4) / 16));
        if (safeSpeed < targetSpeed) {
          targetSpeed = safeSpeed;
          v.braking = true;
        }
      }
    }

    // 2. Stop politely at red/amber signals ahead
    for (let k = 0; k < signals.length; k++) {
      const sig = signals[k];
      if (sig.light === 'green') continue;
      const distAhead = (sig.s - v.roadS) * v.direction;
      if (distAhead > 3 && distAhead < 34) {
        if (sig.light === 'red' || distAhead > 10) {
          targetSpeed = Math.min(targetSpeed, Math.max(0, (distAhead - 5) * 0.45));
          v.braking = true;
        }
      }
    }

    // Smooth accel/brake
    const rate = targetSpeed < v.speedMps ? 9.5 : 3.2;
    v.speedMps += (targetSpeed - v.speedMps) * Math.min(1, rate * safeDt);
    if (v.speedMps < 0.05) v.speedMps = 0;

    // Advance arc length
    v.roadS += v.speedMps * v.direction * safeDt;
    if (v.roadS > road.totalLength - 12) {
      v.roadS = road.route.closedLoop ? v.roadS - road.totalLength : 18;
    } else if (v.roadS < 12) {
      v.roadS = road.route.closedLoop ? v.roadS + road.totalLength : road.totalLength - 18;
    }

    // Compute world placement
    const w = roadToWorld(road, v.roadS, v.lateralOffset);
    v.worldX = w.x;
    v.worldY = w.y;
    v.worldZ = w.z;
    v.yaw = v.direction === 1 ? w.sample.yaw : w.sample.yaw + Math.PI;
  }
}
