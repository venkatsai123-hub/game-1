import { getIndianLaneCenterOffset, projectWorldToRoad, roadToWorld } from './geospatial';
import type {
  CompiledRoad,
  ControlInput,
  TrafficVehicle,
  TransmissionMode,
  VehicleSpec,
  VehicleState,
  WeatherMode,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Create the initial parked/ready VehicleState on the left-hand driving side (India).
 */
export function createInitialVehicleState(road: CompiledRoad, spec: VehicleSpec): VehicleState {
  const startS = Math.min(18, road.totalLength * 0.02);
  const laneIdx = Math.min(1, road.route.lanesPerSide - 1);
  const startOffset = getIndianLaneCenterOffset(road, 1, laneIdx);
  const spawn = roadToWorld(road, startS, startOffset);

  return {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: spawn.sample.yaw,
    pitch: -Math.atan(spawn.sample.slope),
    roll: 0,
    roadS: startS,
    lateralOffset: startOffset,
    speedMps: 0,
    lateralVelMps: 0,
    steerAngle: 0,
    gear: 1,
    rpm: spec.isElectric ? 0 : 900,
    wheelSpin: 0,
    isBraking: false,
    isHandbraking: false,
    isOffRoad: false,
    wrongWay: false,
    distanceTraveled: 0,
    topSpeedKmh: 0,
    collisions: 0,
    hitstopTimer: 0,
    cameraTrauma: 0,
    elapsedSec: 0,
    finished: false,
  };
}

/**
 * Calculate surface grip multiplier for asphalt vs gravel shoulder vs monsoon wetness.
 */
export function getSurfaceGrip(isOffRoad: boolean, weather: WeatherMode): number {
  const base = isOffRoad ? 0.56 : 1.0;
  const weatherFactor = weather === 'monsoon' ? 0.8 : weather === 'haze' ? 0.96 : 1.0;
  return base * weatherFactor;
}

/**
 * Advance the vehicle simulation by one fixed timestep dt (seconds).
 * Pure function mutating state in-place for zero GC allocations in the hot loop.
 */
export function stepVehiclePhysics(
  state: VehicleState,
  input: ControlInput,
  spec: VehicleSpec,
  road: CompiledRoad,
  transmission: TransmissionMode,
  weather: WeatherMode,
  dt: number
): { impactIntensity: number; screechIntensity: number } {
  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  if (safeDt <= 0) return { impactIntensity: 0, screechIntensity: 0 };

  // Handle brief impact hitstop freeze while still allowing trauma decay in engine
  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - safeDt);
    return { impactIntensity: 0, screechIntensity: 0 };
  }

  state.elapsedSec += safeDt;

  const maxSpeedMps = spec.maxSpeedKmh / 3.6;
  const maxReverseMps = 11.5; // ~41 km/h reverse
  const prevSpeed = state.speedMps;

  // Determine current road projection before step
  const prevProj = projectWorldToRoad(road, state.x, state.z, state.roadS);
  const absLateral = Math.abs(prevProj.lateralOffset);
  const asphaltLimit = road.medianHalfWidth + road.halfCarriageway;
  state.isOffRoad = absLateral > asphaltLimit + 0.35;

  const surfaceGrip = getSurfaceGrip(state.isOffRoad, weather);

  // Manual gear shifts (edge-triggered)
  const forwardGearCount = spec.gearRatios.length - 1;
  if (transmission === 'manual') {
    if (input.shiftUp && state.gear < forwardGearCount) {
      state.gear = state.gear === -1 ? 1 : state.gear + 1;
    }
    if (input.shiftDown && state.gear > -1) {
      state.gear = state.gear === 1 ? -1 : state.gear - 1;
    }
    if (input.reverseToggle) {
      state.gear = state.gear === -1 ? 1 : -1;
    }
  } else {
    // Automatic transmission transitions
    if (state.speedMps < 0.8 && input.brake > 0.25 && input.throttle < 0.1) {
      state.gear = -1;
    } else if (state.speedMps > -0.4 && input.throttle > 0.1 && state.gear === -1) {
      state.gear = 1;
    } else if (state.gear >= 1 && !spec.isElectric) {
      const speedKmh = Math.abs(state.speedMps) * 3.6;
      const ratio = clamp(speedKmh / spec.maxSpeedKmh, 0, 1);
      const targetGear = clamp(1 + Math.floor(ratio * forwardGearCount * 0.99), 1, forwardGearCount);
      state.gear = targetGear;
    } else if (state.gear === 0) {
      state.gear = 1;
    }
  }

  // Longitudinal forces (acceleration, braking, reverse, engine braking, aero drag, slope gravity)
  let longAccel = 0;
  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);

  state.isBraking = false;
  state.isHandbraking = input.handbrake;

  // Torque curve boost for low gears & instant torque for EV
  const speedRatio = clamp(Math.abs(state.speedMps) / maxSpeedMps, 0, 1);
  const torqueCurve = spec.isElectric
    ? 1.0 - 0.35 * speedRatio
    : 1.05 - 0.42 * speedRatio + 0.12 * (state.gear === 1 ? 1 : 0);

  if (transmission === 'auto') {
    if (state.gear === -1) {
      // Pressing brake (S/Down) drives reverse; pressing throttle (W/Up) brakes reverse
      if (brake > 0.05) {
        longAccel -= brake * spec.engineForce * 0.62 * surfaceGrip;
      }
      if (throttle > 0.05) {
        longAccel += throttle * spec.brakeForce * surfaceGrip;
        state.isBraking = true;
      }
    } else {
      if (throttle > 0.05) {
        longAccel += throttle * spec.engineForce * torqueCurve * surfaceGrip;
      }
      if (brake > 0.05) {
        if (state.speedMps > 0.35) {
          longAccel -= brake * spec.brakeForce * surfaceGrip;
          state.isBraking = true;
        } else {
          // Ease into reverse smoothly when stopped
          state.gear = -1;
          longAccel -= brake * spec.engineForce * 0.6 * surfaceGrip;
        }
      }
    }
  } else {
    // Manual gear mode
    if (state.gear === -1) {
      if (throttle > 0.05) longAccel -= throttle * spec.engineForce * 0.62 * surfaceGrip;
      if (brake > 0.05 && state.speedMps < 0) {
        longAccel += brake * spec.brakeForce * surfaceGrip;
        state.isBraking = true;
      }
    } else if (state.gear >= 1) {
      const gearFactor = spec.isElectric ? 1 : 0.72 + (forwardGearCount - state.gear) * 0.1;
      if (throttle > 0.05) {
        longAccel += throttle * spec.engineForce * torqueCurve * gearFactor * surfaceGrip;
      }
      if (brake > 0.05) {
        const brakeSign = state.speedMps >= 0 ? -1 : 1;
        longAccel += brakeSign * brake * spec.brakeForce * surfaceGrip;
        state.isBraking = true;
      }
    }
  }

  // Handbrake deceleration
  if (input.handbrake) {
    const hbSign = state.speedMps >= 0 ? -1 : 1;
    if (Math.abs(state.speedMps) > 0.2) {
      longAccel += hbSign * spec.brakeForce * 0.85 * surfaceGrip;
    }
  }

  // Rolling resistance + engine braking + aerodynamic drag
  const massDragScale = 1200 / Math.max(800, spec.massKg);
  const engineBrake = throttle < 0.05 && Math.abs(state.speedMps) > 0.2 ? 2.15 : 0.55;
  const rollingResist = state.isOffRoad ? 3.2 : engineBrake;
  const aeroDrag = 0.0022 * massDragScale * state.speedMps * Math.abs(state.speedMps);
  const slopeGravity = -9.81 * prevProj.sample.slope * 0.55;

  if (Math.abs(state.speedMps) > 0.05) {
    longAccel -= Math.sign(state.speedMps) * rollingResist;
  }
  longAccel -= aeroDrag;
  longAccel += slopeGravity;

  // Integrate forward speed
  state.speedMps += longAccel * safeDt;
  state.speedMps = clamp(state.speedMps, -maxReverseMps, maxSpeedMps);

  // Stop dead if crawling without throttle/brake
  if (throttle < 0.05 && brake < 0.05 && Math.abs(state.speedMps) < 0.18) {
    state.speedMps = 0;
  }

  // Steering curve (responsive at city speeds, steady on NH-44 at 120 km/h)
  const targetSteerAngle =
    -input.steer *
    0.58 *
    spec.steeringSensitivity *
    (1 - 0.54 * clamp(Math.abs(state.speedMps) / 48, 0, 1));
  const steerLerp = 1 - Math.exp(-9.5 * safeDt);
  state.steerAngle += (targetSteerAngle - state.steerAngle) * steerLerp;

  // Yaw rate from kinematic bicycle approximation + handbrake slip
  const turnFactor = clamp(state.speedMps / 4.2, -1, 1);
  const handbrakeYawBoost = input.handbrake ? 1.48 : 1.0;
  const yawRate =
    (Math.tan(state.steerAngle) / Math.max(1.8, spec.wheelbase)) *
    state.speedMps *
    (0.85 + 0.2 * surfaceGrip) *
    handbrakeYawBoost *
    (Math.abs(state.speedMps) > 0.2 ? 1 : 0);

  // Limit extreme snap spins
  const clampedYawRate = clamp(yawRate, -2.6, 2.6) * (0.4 + 0.6 * Math.abs(turnFactor));
  state.yaw = normalizeAngle(state.yaw + clampedYawRate * safeDt);

  // Lateral velocity (subtle drift during handbrake or high-speed cornering)
  const desiredLateralSlip = input.handbrake
    ? -clampedYawRate * Math.abs(state.speedMps) * 0.26
    : -clampedYawRate * Math.abs(state.speedMps) * (0.045 / Math.max(0.5, surfaceGrip));
  const gripDamp = input.handbrake ? 2.4 : spec.handlingGrip * surfaceGrip;
  state.lateralVelMps += (desiredLateralSlip - state.lateralVelMps) * (1 - Math.exp(-gripDamp * safeDt));

  // Integrate world XZ position
  const sinY = Math.sin(state.yaw);
  const cosY = Math.cos(state.yaw);
  // Right vector for forward (sinY, cosY) is (-cosY, sinY) in Three.js right-handed XZ
  const dx = (sinY * state.speedMps - cosY * state.lateralVelMps) * safeDt;
  const dz = (cosY * state.speedMps + sinY * state.lateralVelMps) * safeDt;
  state.x += dx;
  state.z += dz;

  // Re-project onto road spline
  const newProj = projectWorldToRoad(road, state.x, state.z, state.roadS);
  const maxSafeLateral = road.roadHalfWidth - spec.width * 0.45;
  let impactIntensity = 0;

  if (Math.abs(newProj.lateralOffset) > maxSafeLateral) {
    const sign = Math.sign(newProj.lateralOffset);
    const clampedLat = sign * maxSafeLateral;
    state.x = newProj.sample.x + newProj.sample.rx * clampedLat;
    state.z = newProj.sample.z + newProj.sample.rz * clampedLat;
    state.lateralOffset = clampedLat;

    // Gentle guardrail scrape deflection (keep player moving smoothly, no hard stuck walls)
    const speedRatioImpact = clamp(Math.abs(state.speedMps) / 28, 0, 1);
    if (speedRatioImpact > 0.22 && Math.sign(state.lateralVelMps) === sign) {
      impactIntensity = Math.max(impactIntensity, speedRatioImpact * 0.45);
    }
    state.lateralVelMps *= -0.25;
    state.speedMps *= 1 - 0.14 * safeDt * 12;

    // Align yaw slightly away from guardrail
    const yawDiff = normalizeAngle(newProj.sample.yaw - state.yaw);
    if (sign * yawDiff < 0) {
      state.yaw = normalizeAngle(state.yaw + yawDiff * clamp(4.0 * safeDt, 0, 0.35));
    }
  } else {
    state.lateralOffset = newProj.lateralOffset;
  }

  // Smooth elevation & suspension pitch/roll
  state.y = newProj.sample.y;
  const targetPitch = -Math.atan(newProj.sample.slope) + ((state.speedMps - prevSpeed) / safeDt) * -0.0028;
  const targetRoll = clamp(clampedYawRate * Math.abs(state.speedMps) * 0.0062, -0.09, 0.09);
  state.pitch += (targetPitch - state.pitch) * (1 - Math.exp(-8 * safeDt));
  state.roll += (targetRoll - state.roll) * (1 - Math.exp(-10 * safeDt));

  // Track road progress & handle closed loop / finish line
  const prevS = state.roadS;
  state.roadS = newProj.s;
  const stepDist = Math.hypot(dx, dz);
  state.distanceTraveled += stepDist;
  state.wheelSpin += (state.speedMps / spec.wheelRadius) * safeDt;

  const speedKmh = Math.abs(state.speedMps) * 3.6;
  if (speedKmh > state.topSpeedKmh) state.topSpeedKmh = speedKmh;

  // Check Indian LHD wrong-side warning (divided highway right side when moving forward)
  state.wrongWay =
    road.route.hasMedian &&
    state.speedMps > 2.5 &&
    state.lateralOffset > road.medianHalfWidth + 0.4;

  // Compute RPM readout
  if (spec.isElectric) {
    state.rpm = clamp((Math.abs(state.speedMps) / maxSpeedMps) * spec.maxRpm, 0, spec.maxRpm);
  } else if (state.gear === 0) {
    state.rpm = 850 + throttle * (spec.maxRpm - 1000);
  } else {
    const gRatio = spec.gearRatios[Math.max(1, Math.abs(state.gear))] ?? 1.0;
    const rawRpm = 900 + Math.abs(state.speedMps) * 145 * gRatio;
    state.rpm = clamp(rawRpm, 850, spec.maxRpm);
  }

  // Detect finish condition (for point-to-point corridors)
  if (!road.route.closedLoop && !state.finished) {
    const finishS = road.totalLength - 35;
    if (state.roadS >= finishS && prevS < finishS + 20) {
      state.finished = true;
    }
  }

  // Tire screech intensity from handbrake or hard lateral slip
  const screechIntensity =
    Math.abs(state.speedMps) > 4
      ? clamp(
          (input.handbrake ? 0.85 : 0) +
            Math.max(0, Math.abs(state.lateralVelMps) - 1.5) * 0.25,
          0,
          1
        )
      : 0;

  return { impactIntensity, screechIntensity };
}

/**
 * Resolve oriented-box approximate collisions between the player vehicle and AI traffic.
 */
export function resolveTrafficCollisions(
  state: VehicleState,
  spec: VehicleSpec,
  traffic: TrafficVehicle[],
  road: CompiledRoad
): { hit: boolean; impactIntensity: number; contactX: number; contactY: number; contactZ: number } {
  let hit = false;
  let maxImpact = 0;
  let contactX = state.x;
  let contactY = state.y + 0.7;
  let contactZ = state.z;

  const pRadius = (spec.length + spec.width) * 0.22;

  for (let i = 0; i < traffic.length; i++) {
    const tv = traffic[i];
    const dx = state.x - tv.worldX;
    const dz = state.z - tv.worldZ;
    const tRadius = (tv.length + tv.width) * 0.24;
    const minDist = pRadius + tRadius;
    const distSq = dx * dx + dz * dz;

    if (distSq < minDist * minDist && distSq > 0.0001) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = minDist - dist;

      // Push player car cleanly clear of traffic vehicle
      state.x += nx * (overlap + 0.12);
      state.z += nz * (overlap + 0.12);

      const relSpeed = Math.abs(state.speedMps - tv.speedMps * tv.direction);
      const intensity = clamp(relSpeed / 22, 0.22, 1.0);

      // Reduce player speed & apply camera trauma + brief hitstop
      state.speedMps *= 0.48;
      state.lateralVelMps += (-nx * Math.cos(state.yaw) + nz * Math.sin(state.yaw)) * 3.5 * intensity;
      tv.speedMps *= 0.35;
      tv.braking = true;

      if (intensity > 0.25) {
        state.collisions += 1;
        state.cameraTrauma = Math.min(1, state.cameraTrauma + 0.55 * intensity);
        state.hitstopTimer = Math.max(state.hitstopTimer, 0.045);
      }

      const proj = projectWorldToRoad(road, state.x, state.z, state.roadS);
      state.roadS = proj.s;
      state.lateralOffset = proj.lateralOffset;

      if (intensity > maxImpact) {
        maxImpact = intensity;
        contactX = (state.x + tv.worldX) * 0.5;
        contactY = state.y + 0.7;
        contactZ = (state.z + tv.worldZ) * 0.5;
      }
      hit = true;
    }
  }

  return { hit, impactIntensity: maxImpact, contactX, contactY, contactZ };
}
