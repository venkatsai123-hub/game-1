import type { CompiledRoad, GeoCoord, LocalPoint, RoadSample, RouteDefinition } from './types';

const EARTH_RADIUS_M = 6378137;
const DEG_TO_RAD = Math.PI / 180;

/**
 * Great-circle Haversine distance between two WGS84 coordinates in meters.
 */
export function haversineMeters(a: Pick<GeoCoord, 'lat' | 'lng'>, b: Pick<GeoCoord, 'lat' | 'lng'>): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Convert WGS84 latitude/longitude/elevation into local metric Cartesian coordinates
 * relative to a route origin. +X is East, +Y is Up, +Z is North.
 */
export function latLngToLocalMeters(coord: GeoCoord, origin: GeoCoord): LocalPoint {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  const x = (coord.lng - origin.lng) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat;
  const z = (coord.lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M;
  const y = coord.elevation - origin.elevation;
  return { x, y, z };
}

/**
 * Catmull-Rom spline interpolation for smooth road geometry through waypoints.
 */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * Compile a RouteDefinition into a densely sampled drivable road spline in local meters.
 */
export function compileRoad(route: RouteDefinition, sampleSpacingM = 4): CompiledRoad {
  const origin = route.waypoints[0];
  const rawPts = route.waypoints.map((wp) => latLngToLocalMeters(wp, origin));

  // Build dense polyline via Catmull-Rom interpolation
  const densePts: LocalPoint[] = [];
  const n = rawPts.length;
  const segmentCount = route.closedLoop ? n : n - 1;

  for (let i = 0; i < segmentCount; i++) {
    const p0 = route.closedLoop ? rawPts[(i - 1 + n) % n] : rawPts[Math.max(0, i - 1)];
    const p1 = rawPts[i];
    const p2 = route.closedLoop ? rawPts[(i + 1) % n] : rawPts[Math.min(n - 1, i + 1)];
    const p3 = route.closedLoop ? rawPts[(i + 2) % n] : rawPts[Math.min(n - 1, i + 2)];

    const approxLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(8, Math.ceil(approxLen / 2));

    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      densePts.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
        z: catmullRom(p0.z, p1.z, p2.z, p3.z, t),
      });
    }
  }
  if (!route.closedLoop) {
    densePts.push(rawPts[n - 1]);
  } else {
    densePts.push({ ...densePts[0] });
  }

  // Compute cumulative arc lengths on dense polyline
  const cumLen: number[] = [0];
  for (let i = 1; i < densePts.length; i++) {
    const prev = densePts[i - 1];
    const curr = densePts[i];
    cumLen.push(cumLen[i - 1] + Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z));
  }
  const totalLength = cumLen[cumLen.length - 1];

  // Resample at uniform spacing
  const numSamples = Math.max(20, Math.floor(totalLength / sampleSpacingM));
  const resampled: LocalPoint[] = [];
  let cursor = 0;
  for (let i = 0; i <= numSamples; i++) {
    const targetS = (i / numSamples) * totalLength;
    while (cursor < cumLen.length - 2 && cumLen[cursor + 1] < targetS) {
      cursor++;
    }
    const segLen = Math.max(0.0001, cumLen[cursor + 1] - cumLen[cursor]);
    const alpha = Math.max(0, Math.min(1, (targetS - cumLen[cursor]) / segLen));
    const a = densePts[cursor];
    const b = densePts[cursor + 1];
    resampled.push({
      x: a.x + (b.x - a.x) * alpha,
      y: a.y + (b.y - a.y) * alpha,
      z: a.z + (b.z - a.z) * alpha,
    });
  }

  const stepS = totalLength / numSamples;
  const samples: RoadSample[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < resampled.length; i++) {
    const prevIdx = i === 0 ? (route.closedLoop ? resampled.length - 2 : 0) : i - 1;
    const nextIdx =
      i === resampled.length - 1 ? (route.closedLoop ? 1 : resampled.length - 1) : i + 1;
    const pPrev = resampled[prevIdx];
    const pCurr = resampled[i];
    const pNext = resampled[nextIdx];

    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const dz = pNext.z - pPrev.z;
    const len3 = Math.max(0.0001, Math.hypot(dx, dy, dz));
    const lenXZ = Math.max(0.0001, Math.hypot(dx, dz));

    const tx = dx / len3;
    const ty = dy / len3;
    const tz = dz / len3;

    // Unit right vector in Three.js right-handed XZ coords: forward x up = (-dz, 0, dx) / lenXZ
    // When driving North (+Z), screen right is -X and screen left (Indian LHD lane) is +X.
    const rx = -dz / lenXZ;
    const rz = dx / lenXZ;

    const yaw = Math.atan2(tx, tz);
    const slope = ty;

    minX = Math.min(minX, pCurr.x);
    maxX = Math.max(maxX, pCurr.x);
    minZ = Math.min(minZ, pCurr.z);
    maxZ = Math.max(maxZ, pCurr.z);

    samples.push({
      s: i * stepS,
      x: pCurr.x,
      y: pCurr.y,
      z: pCurr.z,
      tx,
      ty,
      tz,
      rx,
      rz,
      yaw,
      slope,
      curvature: 0,
    });
  }

  // Compute curvature from yaw delta
  for (let i = 1; i < samples.length - 1; i++) {
    let dyaw = samples[i + 1].yaw - samples[i - 1].yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    samples[i].curvature = dyaw / (2 * stepS);
  }
  if (samples.length > 2) {
    samples[0].curvature = samples[1].curvature;
    samples[samples.length - 1].curvature = samples[samples.length - 2].curvature;
  }

  const medianHalfWidth = route.hasMedian ? 1.1 : 0;
  const halfCarriageway = route.lanesPerSide * route.laneWidthMeters;
  const roadHalfWidth = medianHalfWidth + halfCarriageway + route.shoulderWidthMeters;

  return {
    route,
    samples,
    totalLength,
    halfCarriageway,
    medianHalfWidth,
    roadHalfWidth,
    bounds: { minX, maxX, minZ, maxZ },
  };
}

/**
 * Sample road geometry at an arbitrary arc length s (meters) via linear interpolation.
 */
export function sampleRoadAt(road: CompiledRoad, s: number): RoadSample {
  const { samples, totalLength, route } = road;
  const count = samples.length;
  if (count === 0) {
    throw new Error('CompiledRoad has no samples');
  }

  let clampedS = s;
  if (route.closedLoop) {
    clampedS = ((s % totalLength) + totalLength) % totalLength;
  } else {
    clampedS = Math.max(0, Math.min(totalLength, s));
  }

  const exactIdx = (clampedS / totalLength) * (count - 1);
  const idx0 = Math.min(count - 2, Math.max(0, Math.floor(exactIdx)));
  const idx1 = idx0 + 1;
  const alpha = exactIdx - idx0;

  const a = samples[idx0];
  const b = samples[idx1];

  let dyaw = b.yaw - a.yaw;
  while (dyaw > Math.PI) dyaw -= Math.PI * 2;
  while (dyaw < -Math.PI) dyaw += Math.PI * 2;

  return {
    s: clampedS,
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
    z: a.z + (b.z - a.z) * alpha,
    tx: a.tx + (b.tx - a.tx) * alpha,
    ty: a.ty + (b.ty - a.ty) * alpha,
    tz: a.tz + (b.tz - a.tz) * alpha,
    rx: a.rx + (b.rx - a.rx) * alpha,
    rz: a.rz + (b.rz - a.rz) * alpha,
    yaw: a.yaw + dyaw * alpha,
    slope: a.slope + (b.slope - a.slope) * alpha,
    curvature: a.curvature + (b.curvature - a.curvature) * alpha,
  };
}

/**
 * Compute world position from road arc length s and signed lateral offset (+right, -left).
 */
export function roadToWorld(
  road: CompiledRoad,
  s: number,
  lateralOffset: number
): { x: number; y: number; z: number; sample: RoadSample } {
  const sample = sampleRoadAt(road, s);
  return {
    x: sample.x + sample.rx * lateralOffset,
    y: sample.y,
    z: sample.z + sample.rz * lateralOffset,
    sample,
  };
}

/**
 * Find the closest road sample arc length s and signed lateral offset for a world (x, z) point.
 * Uses a local search around hintS when provided for O(1) per-frame performance.
 */
export function projectWorldToRoad(
  road: CompiledRoad,
  x: number,
  z: number,
  hintS?: number
): { s: number; lateralOffset: number; sample: RoadSample } {
  const { samples, totalLength } = road;
  const count = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintS !== undefined) {
    const approxIdx = Math.floor((hintS / totalLength) * (count - 1));
    const window = 32;
    for (let offset = -window; offset <= window; offset++) {
      let i = approxIdx + offset;
      if (road.route.closedLoop) {
        i = ((i % count) + count) % count;
      } else if (i < 0 || i >= count) {
        continue;
      }
      const sp = samples[i];
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  } else {
    for (let i = 0; i < count; i++) {
      const sp = samples[i];
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  // Refine continuously between neighbors using dot product onto tangent
  const best = samples[bestIdx];
  const dx = x - best.x;
  const dz = z - best.z;
  const along = dx * best.tx + dz * best.tz;
  const refinedS = road.route.closedLoop
    ? (((best.s + along) % totalLength) + totalLength) % totalLength
    : Math.max(0, Math.min(totalLength, best.s + along));
  const refinedSample = sampleRoadAt(road, refinedS);
  const rdx = x - refinedSample.x;
  const rdz = z - refinedSample.z;
  const lateralOffset = rdx * refinedSample.rx + rdz * refinedSample.rz;

  return { s: refinedS, lateralOffset, sample: refinedSample };
}

/**
 * Compute lane center lateral offset for Indian left-hand driving.
 * direction = +1 (forward) -> negative lateral offset (left side of road)
 * direction = -1 (oncoming) -> positive lateral offset (right side of road)
 */
export function getIndianLaneCenterOffset(
  road: CompiledRoad,
  direction: 1 | -1,
  laneIndex: number
): number {
  const clampedLane = Math.max(0, Math.min(road.route.lanesPerSide - 1, laneIndex));
  const distFromMedian = road.medianHalfWidth + (clampedLane + 0.5) * road.route.laneWidthMeters;
  return direction === 1 ? -distFromMedian : distFromMedian;
}
