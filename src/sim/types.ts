export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'cinematic';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type TimeOfDay = 'day' | 'sunset' | 'night';

export type WeatherMode = 'clear' | 'haze' | 'monsoon';

export type TransmissionMode = 'auto' | 'manual';

export type ProvenanceCategory =
  | 'verified_alignment'
  | 'estimated_dimensions'
  | 'procedural_scenery'
  | 'fictional_practice';

export type VehicleCategory =
  | 'hatchback'
  | 'sedan'
  | 'suv'
  | 'sports'
  | 'pickup'
  | 'electric';

export type WheelStyle = 'alloy' | 'sport' | 'rugged';

export type EnvironmentTheme = 'highway' | 'urban' | 'lakeside' | 'practice';

export interface GeoCoord {
  lat: number;
  lng: number;
  elevation: number;
}

export interface RouteSignalConfig {
  distanceRatio: number; // 0..1 along route
  cycleOffsetSec: number;
  greenSec: number;
  amberSec: number;
  redSec: number;
}

export interface RouteLandmark {
  distanceRatio: number;
  side: 'left' | 'right' | 'overhead';
  label: string;
  sublabel?: string;
  kind: 'gantry' | 'milestone' | 'petrol' | 'tower' | 'flyover_pier';
}

export interface RouteDefinition {
  id: string;
  name: string;
  shortName: string;
  region: string;
  highwayCode: string;
  theme: EnvironmentTheme;
  isRealWorldAligned: boolean;
  provenanceSummary: string;
  sourceAttribution: string;
  dataAgeNote: string;
  accuracyLimitations: string;
  speedLimitKmh: number;
  lanesPerSide: number;
  laneWidthMeters: number;
  hasMedian: boolean;
  shoulderWidthMeters: number;
  waypoints: GeoCoord[];
  signals: RouteSignalConfig[];
  landmarks: RouteLandmark[];
  provenanceBreakdown: Array<{
    feature: string;
    category: ProvenanceCategory;
    detail: string;
  }>;
  defaultPaintNote: string;
  closedLoop: boolean;
}

export interface LocalPoint {
  x: number;
  y: number;
  z: number;
}

export interface RoadSample {
  s: number; // cumulative arc length (m)
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  ty: number; // unit tangent y
  tz: number; // unit tangent z
  rx: number; // unit right vector x (perpendicular to tangent in XZ)
  rz: number; // unit right vector z
  yaw: number; // heading angle where forward = (sin(yaw), cos(yaw))
  slope: number; // dy/ds
  curvature: number; // signed turn rate rad/m
}

export interface CompiledRoad {
  route: RouteDefinition;
  samples: RoadSample[];
  totalLength: number;
  halfCarriageway: number; // width of one side (same-direction lanes)
  medianHalfWidth: number;
  roadHalfWidth: number; // total half width including shoulders
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface VehicleSpec {
  id: VehicleCategory;
  name: string;
  categoryLabel: string;
  maxSpeedKmh: number;
  engineForce: number; // N-equivalent accel factor
  brakeForce: number;
  steeringSensitivity: number;
  handlingGrip: number;
  massKg: number;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  wheelbase: number;
  gearRatios: number[];
  maxRpm: number;
  defaultColor: string;
  isElectric: boolean;
}

export interface ControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  shiftUp: boolean; // edge trigger
  shiftDown: boolean; // edge trigger
  reverseToggle: boolean; // edge trigger for manual reverse
}

export interface VehicleState {
  // World position & orientation (forward = +sin(yaw), +cos(yaw) in XZ)
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  // Road-relative state
  roadS: number; // progress along route (m)
  lateralOffset: number; // signed offset from road center (+right, -left)
  speedMps: number; // signed forward speed (m/s)
  lateralVelMps: number;
  steerAngle: number; // current front wheel angle (rad)
  gear: number; // -1 = R, 0 = N, 1..6 forward
  rpm: number;
  wheelSpin: number;
  // Telemetry
  isBraking: boolean;
  isHandbraking: boolean;
  isOffRoad: boolean;
  wrongWay: boolean;
  distanceTraveled: number;
  topSpeedKmh: number;
  collisions: number;
  hitstopTimer: number;
  cameraTrauma: number;
  elapsedSec: number;
  finished: boolean;
}

export type TrafficArchetype = 'auto' | 'hatchback' | 'bus' | 'truck';

export interface TrafficVehicle {
  id: number;
  archetype: TrafficArchetype;
  roadS: number;
  direction: 1 | -1; // +1 forward (left side in India), -1 oncoming (right side in India)
  laneIndex: number; // 0 = inner lane near median, 1 = outer lane near shoulder
  lateralOffset: number;
  speedMps: number;
  targetSpeedMps: number;
  maxSpeedMps: number;
  length: number;
  width: number;
  height: number;
  color: string;
  braking: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  yaw: number;
}

export type SignalLight = 'green' | 'amber' | 'red';

export interface ActiveSignalState {
  s: number;
  light: SignalLight;
  remainingSec: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  routeId: string;
  speedKmh: number;
  rpmRatio: number; // 0..1
  gearLabel: string;
  roadS: number;
  totalLength: number;
  elapsedSec: number;
  speedLimitKmh: number;
  wrongWay: boolean;
  isOffRoad: boolean;
  isBraking: boolean;
  isHandbraking: boolean;
  collisions: number;
  topSpeedKmh: number;
  bestTimeSec: number | null;
  activeSignal: { light: SignalLight; distanceMeters: number } | null;
  cameraMode: CameraMode;
  transmission: TransmissionMode;
  isElectric: boolean;
  playerX: number;
  playerZ: number;
  playerYaw: number;
}

export interface SavedProfile {
  driverName: string;
  selectedRouteId: string;
  selectedVehicleId: VehicleCategory;
  paintColor: string;
  wheelStyle: WheelStyle;
  graphicsQuality: GraphicsQuality;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  transmission: TransmissionMode;
  cameraMode: CameraMode;
  reducedMotion: boolean;
  muted: boolean;
  totalDistanceKm: number;
  bestTimesSec: Record<string, number>;
}

export interface GraphicsPreset {
  id: GraphicsQuality;
  label: string;
  drawDistance: number;
  fogNear: number;
  fogFar: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  maxTrafficCount: number;
  pixelRatioCap: number;
  targetFpsLabel: string;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsPreset> = {
  low: {
    id: 'low',
    label: 'Low',
    drawDistance: 280,
    fogNear: 90,
    fogFar: 260,
    shadowMapSize: 512,
    shadowsEnabled: false,
    maxTrafficCount: 8,
    pixelRatioCap: 1.0,
    targetFpsLabel: '~30 FPS target',
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    drawDistance: 420,
    fogNear: 120,
    fogFar: 390,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    maxTrafficCount: 14,
    pixelRatioCap: 1.25,
    targetFpsLabel: '30–45 FPS target',
  },
  high: {
    id: 'high',
    label: 'High',
    drawDistance: 600,
    fogNear: 170,
    fogFar: 560,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    maxTrafficCount: 20,
    pixelRatioCap: 1.75,
    targetFpsLabel: '45–60 FPS target',
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    drawDistance: 800,
    fogNear: 220,
    fogFar: 760,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    maxTrafficCount: 24,
    pixelRatioCap: 2.0,
    targetFpsLabel: 'Up to 60 FPS',
  },
};

export const PAINT_SWATCHES = [
  { name: 'Deccan Saffron', hex: '#d96b27' },
  { name: 'Pearl White', hex: '#e9e7e0' },
  { name: 'Charminar Blue', hex: '#23557a' },
  { name: 'Monsoon Silver', hex: '#9aa4ad' },
  { name: 'Forest Neem', hex: '#2f5d46' },
  { name: 'Signal Red', hex: '#b83227' },
  { name: 'Basalt Black', hex: '#22262b' },
];

export const VEHICLE_CATALOG: Record<VehicleCategory, VehicleSpec> = {
  hatchback: {
    id: 'hatchback',
    name: 'Deccan Hatch',
    categoryLabel: 'Hatchback',
    maxSpeedKmh: 148,
    engineForce: 11.2,
    brakeForce: 19.0,
    steeringSensitivity: 1.0,
    handlingGrip: 9.2,
    massKg: 1060,
    length: 3.92,
    width: 1.74,
    height: 1.48,
    wheelRadius: 0.31,
    wheelbase: 2.52,
    gearRatios: [0, 3.6, 2.2, 1.48, 1.08, 0.84],
    maxRpm: 6200,
    defaultColor: '#d96b27',
    isElectric: false,
  },
  sedan: {
    id: 'sedan',
    name: 'Vayu Sedan',
    categoryLabel: 'Compact Sedan',
    maxSpeedKmh: 172,
    engineForce: 12.6,
    brakeForce: 20.5,
    steeringSensitivity: 0.96,
    handlingGrip: 9.8,
    massKg: 1240,
    length: 4.52,
    width: 1.78,
    height: 1.44,
    wheelRadius: 0.33,
    wheelbase: 2.7,
    gearRatios: [0, 3.5, 2.15, 1.42, 1.05, 0.81, 0.68],
    maxRpm: 6600,
    defaultColor: '#23557a',
    isElectric: false,
  },
  suv: {
    id: 'suv',
    name: 'Ghat Rover',
    categoryLabel: 'SUV',
    maxSpeedKmh: 162,
    engineForce: 13.0,
    brakeForce: 18.0,
    steeringSensitivity: 0.85,
    handlingGrip: 8.6,
    massKg: 1890,
    length: 4.68,
    width: 1.92,
    height: 1.8,
    wheelRadius: 0.38,
    wheelbase: 2.82,
    gearRatios: [0, 3.8, 2.35, 1.55, 1.12, 0.85],
    maxRpm: 5800,
    defaultColor: '#2f5d46',
    isElectric: false,
  },
  sports: {
    id: 'sports',
    name: 'Apex Coupe',
    categoryLabel: 'Sports Car',
    maxSpeedKmh: 224,
    engineForce: 17.8,
    brakeForce: 25.0,
    steeringSensitivity: 1.1,
    handlingGrip: 12.0,
    massKg: 1380,
    length: 4.46,
    width: 1.94,
    height: 1.24,
    wheelRadius: 0.34,
    wheelbase: 2.62,
    gearRatios: [0, 3.4, 2.1, 1.46, 1.1, 0.86, 0.7],
    maxRpm: 8000,
    defaultColor: '#b83227',
    isElectric: false,
  },
  pickup: {
    id: 'pickup',
    name: 'Surya Pickup',
    categoryLabel: 'Pickup Truck',
    maxSpeedKmh: 142,
    engineForce: 11.8,
    brakeForce: 16.5,
    steeringSensitivity: 0.8,
    handlingGrip: 7.9,
    massKg: 2150,
    length: 5.15,
    width: 1.88,
    height: 1.78,
    wheelRadius: 0.4,
    wheelbase: 3.1,
    gearRatios: [0, 4.0, 2.4, 1.55, 1.1, 0.85],
    maxRpm: 5200,
    defaultColor: '#9aa4ad',
    isElectric: false,
  },
  electric: {
    id: 'electric',
    name: 'Vidyut EV',
    categoryLabel: 'Electric Car',
    maxSpeedKmh: 186,
    engineForce: 16.2,
    brakeForce: 22.0,
    steeringSensitivity: 1.02,
    handlingGrip: 10.6,
    massKg: 1620,
    length: 4.42,
    width: 1.84,
    height: 1.46,
    wheelRadius: 0.34,
    wheelbase: 2.74,
    gearRatios: [0, 1.0],
    maxRpm: 12000,
    defaultColor: '#e9e7e0',
    isElectric: true,
  },
};

export const VEHICLE_ORDER: VehicleCategory[] = [
  'hatchback',
  'sedan',
  'suv',
  'sports',
  'pickup',
  'electric',
];
