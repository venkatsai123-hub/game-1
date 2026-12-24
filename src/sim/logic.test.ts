import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileRoad,
  getIndianLaneCenterOffset,
  haversineMeters,
  latLngToLocalMeters,
  projectWorldToRoad,
  roadToWorld,
  sampleRoadAt,
} from './geospatial';
import {
  createInitialVehicleState,
  getSurfaceGrip,
  resolveTrafficCollisions,
  stepVehiclePhysics,
} from './physics';
import { getRouteById, ROUTES } from './routes';
import {
  evaluateTrafficSignals,
  spawnTrafficVehicles,
  stepTrafficVehicles,
} from './traffic';
import { VEHICLE_CATALOG, type ControlInput } from './types';

const NO_INPUT: ControlInput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
  shiftUp: false,
  shiftDown: false,
  reverseToggle: false,
};

test('haversineMeters computes accurate Telangana distances', () => {
  const start = { lat: 17.9510, lng: 78.4722 };
  const end = { lat: 17.9682, lng: 78.4734 };
  const dist = haversineMeters(start, end);
  assert.ok(dist > 1800 && dist < 2100, `expected ~1.9km, got ${dist}`);
});

test('latLngToLocalMeters maps origin to (0,0,0) and north/east positively', () => {
  const origin = { lat: 17.95, lng: 78.47, elevation: 545 };
  const p0 = latLngToLocalMeters(origin, origin);
  assert.equal(p0.x, 0);
  assert.equal(p0.y, 0);
  assert.equal(p0.z, 0);

  const pNE = latLngToLocalMeters({ lat: 17.951, lng: 78.471, elevation: 550 }, origin);
  assert.ok(pNE.x > 0, 'east should be +X');
  assert.ok(pNE.z > 0, 'north should be +Z');
  assert.equal(pNE.y, 5);
});

test('all routes compile cleanly with valid Indian LHD lane offsets', () => {
  for (const route of ROUTES) {
    const road = compileRoad(route);
    assert.ok(road.totalLength > 800, `${route.id} should be > 800m`);
    assert.ok(road.samples.length > 100);

    // Indian left-hand driving: forward direction is negative lateral offset, oncoming is positive
    const fwdLane = getIndianLaneCenterOffset(road, 1, 0);
    const incLane = getIndianLaneCenterOffset(road, -1, 0);
    assert.ok(fwdLane < 0, `${route.id}: forward lane must be negative (left side)`);
    assert.ok(incLane > 0, `${route.id}: oncoming lane must be positive (right side)`);

    // Roundtrip world <-> road projection
    const samplePt = roadToWorld(road, road.totalLength * 0.5, fwdLane);
    const proj = projectWorldToRoad(road, samplePt.x, samplePt.z, road.totalLength * 0.5);
    assert.ok(Math.abs(proj.lateralOffset - fwdLane) < 0.2);
    assert.ok(Math.abs(proj.s - road.totalLength * 0.5) < 1.5);
  }
});

test('vehicle starts stationary on left-hand driving side of Toopran NH-44', () => {
  const road = compileRoad(getRouteById('toopran-nh44'));
  const spec = VEHICLE_CATALOG.hatchback;
  const state = createInitialVehicleState(road, spec);
  assert.equal(state.speedMps, 0);
  assert.ok(state.lateralOffset < -1.0, 'player should spawn in left-hand Indian lane');
  assert.equal(state.wrongWay, false);
  assert.equal(state.finished, false);
});

test('vehicle accelerates forward under throttle and shifts automatic gears', () => {
  const road = compileRoad(getRouteById('toopran-nh44'));
  const spec = VEHICLE_CATALOG.hatchback;
  const state = createInitialVehicleState(road, spec);

  const accelInput: ControlInput = { ...NO_INPUT, throttle: 1 };
  for (let i = 0; i < 60 * 6; i++) {
    stepVehiclePhysics(state, accelInput, spec, road, 'auto', 'clear', 1 / 60);
  }
  assert.ok(state.speedMps > 22, `expected highway speed after 6s, got ${state.speedMps}`);
  assert.ok(state.gear >= 3, `expected auto gear >= 3, got ${state.gear}`);
  assert.ok(state.distanceTraveled > 60);
});

test('braking slows vehicle down and engages reverse when stopped in auto mode', () => {
  const road = compileRoad(getRouteById('toopran-nh44'));
  const spec = VEHICLE_CATALOG.sedan;
  const state = createInitialVehicleState(road, spec);

  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(state, { ...NO_INPUT, throttle: 1 }, spec, road, 'auto', 'clear', 1 / 60);
  }
  const peakSpeed = state.speedMps;
  assert.ok(peakSpeed > 10);

  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(state, { ...NO_INPUT, brake: 1 }, spec, road, 'auto', 'clear', 1 / 60);
  }
  assert.ok(state.speedMps < peakSpeed * 0.4, 'braking should sharply reduce speed');

  // Continuing to hold brake after stopping engages reverse
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(state, { ...NO_INPUT, brake: 1 }, spec, road, 'auto', 'clear', 1 / 60);
  }
  assert.equal(state.gear, -1);
  assert.ok(state.speedMps < -1);
});

test('surface grip decreases on gravel shoulder and during monsoon rain', () => {
  assert.equal(getSurfaceGrip(false, 'clear'), 1.0);
  assert.ok(getSurfaceGrip(true, 'clear') < getSurfaceGrip(false, 'clear'));
  assert.ok(getSurfaceGrip(false, 'monsoon') < getSurfaceGrip(false, 'clear'));
});

test('wrong-way detection triggers when driving forward on right side of divided NH-44', () => {
  const road = compileRoad(getRouteById('toopran-nh44'));
  const spec = VEHICLE_CATALOG.hatchback;
  const state = createInitialVehicleState(road, spec);

  const rightOffset = getIndianLaneCenterOffset(road, -1, 0);
  const wrongPt = roadToWorld(road, 120, rightOffset);
  state.x = wrongPt.x;
  state.z = wrongPt.z;
  state.roadS = 120;
  state.yaw = wrongPt.sample.yaw;
  state.speedMps = 12;

  stepVehiclePhysics(state, { ...NO_INPUT, throttle: 0.4 }, spec, road, 'auto', 'clear', 1 / 60);
  assert.equal(state.wrongWay, true);
});

test('traffic signals cycle cleanly and AI traffic respects left-hand lanes and red lights', () => {
  const road = compileRoad(getRouteById('toopran-nh44'));
  const traffic = spawnTrafficVehicles(road, 10);
  assert.equal(traffic.length, 10);

  for (const tv of traffic) {
    if (tv.direction === 1) {
      assert.ok(tv.lateralOffset < 0, 'forward traffic must stay on left side');
    } else {
      assert.ok(tv.lateralOffset > 0, 'oncoming traffic must stay on right side');
    }
  }

  // Test red signal stopping behavior
  const sigS = road.route.signals[0].distanceRatio * road.totalLength;
  const probeCar = { ...traffic[0], direction: 1 as const, roadS: sigS - 18, speedMps: 12 };
  const forcedRed = [{ s: sigS, light: 'red' as const, remainingSec: 8 }];
  for (let i = 0; i < 60 * 3; i++) {
    stepTrafficVehicles([probeCar], road, forcedRed, 1 / 60);
  }
  assert.ok(probeCar.speedMps < 2.5, `traffic should slow/stop at red signal, got ${probeCar.speedMps}`);

  const signals = evaluateTrafficSignals(road, 10);
  assert.equal(signals.length, road.route.signals.length);
});

test('traffic collision applies hitstop, increments collision counter, and reduces speed', () => {
  const road = compileRoad(getRouteById('toopran-nh44'));
  const spec = VEHICLE_CATALOG.hatchback;
  const state = createInitialVehicleState(road, spec);
  const sample = sampleRoadAt(road, 120);
  state.x = sample.x + sample.rx * state.lateralOffset;
  state.z = sample.z + sample.rz * state.lateralOffset;
  state.roadS = 120;
  state.speedMps = 20;

  const obstacle = spawnTrafficVehicles(road, 1)[0];
  obstacle.worldX = state.x;
  obstacle.worldY = state.y;
  obstacle.worldZ = state.z + 0.4;
  obstacle.speedMps = 2;

  const res = resolveTrafficCollisions(state, spec, [obstacle], road);
  assert.equal(res.hit, true);
  assert.equal(state.collisions, 1);
  assert.ok(state.speedMps < 15);
  assert.ok(state.hitstopTimer > 0);
});
