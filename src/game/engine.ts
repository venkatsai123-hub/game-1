import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { compileRoad, roadToWorld } from '../sim/geospatial';
import {
  createInitialVehicleState,
  resolveTrafficCollisions,
  stepVehiclePhysics,
} from '../sim/physics';
import { getRouteById } from '../sim/routes';
import {
  evaluateTrafficSignals,
  spawnTrafficVehicles,
  stepTrafficVehicles,
} from '../sim/traffic';
import {
  GRAPHICS_PRESETS,
  VEHICLE_CATALOG,
  type ActiveSignalState,
  type CameraMode,
  type CompiledRoad,
  type ControlInput,
  type GamePhase,
  type GraphicsQuality,
  type HudSnapshot,
  type SavedProfile,
  type TimeOfDay,
  type TrafficVehicle,
  type TransmissionMode,
  type VehicleCategory,
  type VehicleState,
  type WeatherMode,
  type WheelStyle,
} from '../sim/types';
import { DrivingAudioEngine } from './audio';
import {
  buildMilestoneMarker,
  buildOverheadGantry,
  buildPetrolCanopy,
  buildPlayerCar,
  buildSignalGantry,
  buildTrafficMesh,
  type PlayerCarRig,
  type SignalGantryRig,
} from './models';
import { createTexturePack, type ProceduralTexturePack } from './textures';

export interface TouchControlState {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
  handbrake: boolean;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onPhaseChange: (phase: GamePhase) => void;
  onRouteComplete: (summary: {
    routeId: string;
    finishTimeSec: number;
    topSpeedKmh: number;
    collisions: number;
    distanceKm: number;
    isNewBest: boolean;
  }) => void;
  onCameraChange: (mode: CameraMode) => void;
  onMutedChange: (muted: boolean) => void;
}

const FIXED_DT = 1 / 60;
const CAMERA_ORDER: CameraMode[] = ['chase', 'cockpit', 'hood', 'cinematic'];

// Reusable scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RealRouteEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private audio = new DrivingAudioEngine();

  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyMesh: THREE.Mesh;
  private streetLampBulbMat: THREE.MeshStandardMaterial | null = null;
  private waterMesh: THREE.Mesh | null = null;
  private rainPoints: THREE.Points | null = null;

  private worldGroup = new THREE.Group();
  private trafficGroup = new THREE.Group();
  private texturePack: ProceduralTexturePack | null = null;
  private playerRig: PlayerCarRig | null = null;
  private signalRigs: Array<{ rig: SignalGantryRig; s: number }> = [];
  private trafficMeshes: Map<number, THREE.Group> = new Map();

  // Zero-GC pooled dust/spark particles
  private sparkPool: Array<{
    active: boolean;
    life: number;
    maxLife: number;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
  }> = [];
  private sparkMesh: THREE.InstancedMesh;
  private sparkCursor = 0;

  // Simulation state
  private profile: SavedProfile;
  private road: CompiledRoad;
  private vehicleState: VehicleState;
  private traffic: TrafficVehicle[] = [];
  private signals: ActiveSignalState[] = [];
  private phase: GamePhase = 'title';
  private simTime = 0;
  private accumulator = 0;
  private lastFrameMs = 0;
  private hudEmitTimer = 0;
  private titleOrbitAngle = 0.55;
  private camPosCurrent = new THREE.Vector3();
  private camLookCurrent = new THREE.Vector3();
  private camInitialized = false;
  private frameId = 0;
  private disposed = false;

  // Input state
  private keys = new Set<string>();
  private touch: TouchControlState = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
    handbrake: false,
  };
  private pendingShiftUp = false;
  private pendingShiftDown = false;
  private pendingReverseToggle = false;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialProfile: SavedProfile,
    callbacks: EngineCallbacks,
    autostart: boolean
  ) {
    this.container = container;
    this.profile = { ...initialProfile, bestTimesSec: { ...initialProfile.bestTimesSec } };
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.audio.setMuted(this.profile.muted);

    // 1. Renderer setup with ACES tone mapping and software-WebGL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled =
      !this.isSoftwareGl && GRAPHICS_PRESETS[this.profile.graphicsQuality].shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyPixelRatio();

    const width = Math.max(320, container.clientWidth || window.innerWidth);
    const height = Math.max(240, container.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute('data-testid', 'realroute-canvas');
    container.appendChild(this.renderer.domElement);

    // Handle WebGL context loss safely
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());

    // 2. Scene, Camera, RoomEnvironment reflections
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xbfd4e8, 120, 560);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.25, 1100);

    // 3. Sky dome gradient backdrop
    const skyGeo = new THREE.SphereGeometry(950, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({ color: 0x8db9e0, side: THREE.BackSide, fog: false });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    // 4. Warm directional key light + cool sky/ground HemisphereLight fill
    this.hemiLight = new THREE.HemisphereLight(0xaad0f2, 0x7b6548, 0.9);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1d6, 2.1);
    this.keyLight.castShadow = this.renderer.shadowMap.enabled;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 220;
    const shadowBound = 65;
    this.keyLight.shadow.camera.left = -shadowBound;
    this.keyLight.shadow.camera.right = shadowBound;
    this.keyLight.shadow.camera.top = shadowBound;
    this.keyLight.shadow.camera.bottom = -shadowBound;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight, this.keyLight.target);

    this.scene.add(this.worldGroup, this.trafficGroup);

    // 5. Pooled instanced sparks/dust particle system (zero GC in loop)
    const POOL_SIZE = 48;
    for (let i = 0; i < POOL_SIZE; i++) {
      this.sparkPool.push({ active: false, life: 0, maxLife: 0.4, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
    }
    this.sparkMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.16, 0.16, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xffd06e }),
      POOL_SIZE
    );
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.count = POOL_SIZE;
    for (let i = 0; i < POOL_SIZE; i++) {
      _dummy.position.set(0, -100, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.sparkMesh);

    // 6. Compile initial route & build world + vehicle
    this.road = compileRoad(getRouteById(this.profile.selectedRouteId));
    this.vehicleState = createInitialVehicleState(
      this.road,
      VEHICLE_CATALOG[this.profile.selectedVehicleId]
    );
    this.rebuildWorld();
    this.rebuildPlayerCar();
    this.rebuildTraffic();
    this.applyAtmosphere();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 7. Listeners & ResizeObserver
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.clearHeldInputs);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    // Initial state handshake
    this.setPhase(autostart ? 'playing' : 'title');
    this.snapCameraImmediate();
    this.emitHud(true);

    // Start render loop (using afterDraw pacing on software WebGL!)
    this.lastFrameMs = performance.now();
    this.scheduleNextFrame();
  }

  public getCompiledRoad(): CompiledRoad {
    return this.road;
  }

  public setTouchControl(key: keyof TouchControlState, active: boolean): void {
    this.touch[key] = active;
  }

  public honk(): void {
    this.audio.unlock();
    this.audio.playHorn();
  }

  public setPhase(next: GamePhase): void {
    this.phase = next;
    if (typeof document !== 'undefined') {
      document.body.dataset.state = next;
    }
    if (next === 'playing') {
      this.audio.unlock();
      this.clearHeldInputs();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      this.renderer.domElement.focus?.();
    } else {
      this.clearHeldInputs();
    }
    this.callbacks.onPhaseChange(next);
    this.emitHud(true);
  }

  public startDrive(): void {
    this.audio.unlock();
    if (this.phase === 'gameover') {
      this.restartRoute();
      return;
    }
    this.setPhase('playing');
    this.camInitialized = false;
  }

  public restartRoute(): void {
    const spec = VEHICLE_CATALOG[this.profile.selectedVehicleId];
    this.vehicleState = createInitialVehicleState(this.road, spec);
    this.rebuildTraffic();
    this.camInitialized = false;
    this.setPhase('playing');
    this.emitHud(true);
  }

  public selectRoute(routeId: string): void {
    if (this.profile.selectedRouteId === routeId) return;
    this.profile.selectedRouteId = routeId;
    this.road = compileRoad(getRouteById(routeId));
    this.vehicleState = createInitialVehicleState(
      this.road,
      VEHICLE_CATALOG[this.profile.selectedVehicleId]
    );
    this.rebuildWorld();
    this.rebuildTraffic();
    this.applyAtmosphere();
    this.camInitialized = false;
    this.snapCameraImmediate();
    this.emitHud(true);
  }

  public updateVehicle(category: VehicleCategory, paintColor: string, wheelStyle: WheelStyle): void {
    const needsRebuild =
      category !== this.profile.selectedVehicleId || wheelStyle !== this.profile.wheelStyle;
    this.profile.selectedVehicleId = category;
    this.profile.paintColor = paintColor;
    this.profile.wheelStyle = wheelStyle;

    if (needsRebuild || !this.playerRig) {
      this.rebuildPlayerCar();
    } else {
      const c = new THREE.Color(paintColor);
      for (const m of this.playerRig.paintMaterials) m.color.copy(c);
    }
    this.emitHud(true);
  }

  public updateSettings(partial: Partial<Pick<SavedProfile, 'graphicsQuality' | 'timeOfDay' | 'weather' | 'transmission' | 'cameraMode' | 'reducedMotion' | 'muted'>>): void {
    const prevQuality = this.profile.graphicsQuality;
    Object.assign(this.profile, partial);

    if (partial.muted !== undefined) {
      this.audio.setMuted(partial.muted);
      this.callbacks.onMutedChange(partial.muted);
    }
    if (partial.cameraMode !== undefined) {
      this.callbacks.onCameraChange(partial.cameraMode);
    }
    if (partial.graphicsQuality !== undefined && partial.graphicsQuality !== prevQuality) {
      this.applyPixelRatio();
      const preset = GRAPHICS_PRESETS[this.profile.graphicsQuality];
      this.renderer.shadowMap.enabled = !this.isSoftwareGl && preset.shadowsEnabled;
      this.keyLight.castShadow = this.renderer.shadowMap.enabled;
      this.rebuildTraffic();
    }
    this.applyAtmosphere();
    this.emitHud(true);
  }

  public cycleCamera(): void {
    const idx = CAMERA_ORDER.indexOf(this.profile.cameraMode);
    const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    this.profile.cameraMode = next;
    this.callbacks.onCameraChange(next);
    this.emitHud(true);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.clearHeldInputs);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.clearGroup(this.worldGroup);
    this.clearGroup(this.trafficGroup);
    this.texturePack?.dispose();
    this.playerRig?.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private applyPixelRatio(): void {
    const preset = GRAPHICS_PRESETS[this.profile.graphicsQuality];
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap);
    this.renderer.setPixelRatio(dpr);
  }

  private handleResize(): void {
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private handleVisibilityChange = (): void => {
    if (document.hidden) this.clearHeldInputs();
  };

  private clearHeldInputs = (): void => {
    this.keys.clear();
    this.touch.left = false;
    this.touch.right = false;
    this.touch.throttle = false;
    this.touch.brake = false;
    this.touch.handbrake = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const code = e.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (this.phase === 'title' && (code === 'Enter' || code === 'Space')) {
      this.startDrive();
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing') this.setPhase('paused');
      else if (this.phase === 'paused') this.setPhase('playing');
      return;
    }

    if (code === 'KeyM' && !e.repeat) {
      this.updateSettings({ muted: !this.profile.muted });
      return;
    }

    if (this.phase !== 'playing') return;

    if (!e.repeat) {
      if (code === 'KeyC') this.cycleCamera();
      else if (code === 'KeyH') this.honk();
      else if (code === 'KeyR') this.restartRoute();
      else if (code === 'KeyE') this.pendingShiftUp = true;
      else if (code === 'KeyQ') this.pendingShiftDown = true;
      else if (code === 'KeyX') this.pendingReverseToggle = true;
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readControlInput(): ControlInput {
    const throttle =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touch.throttle ? 1 : 0;
    const brake =
      this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touch.brake ? 1 : 0;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touch.left ? 1 : 0;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touch.right ? 1 : 0;
    const steer = right - left;
    const handbrake = this.keys.has('Space') || this.touch.handbrake;

    const shiftUp = this.pendingShiftUp;
    const shiftDown = this.pendingShiftDown;
    const reverseToggle = this.pendingReverseToggle;
    this.pendingShiftUp = false;
    this.pendingShiftDown = false;
    this.pendingReverseToggle = false;

    return { throttle, brake, steer, handbrake, shiftUp, shiftDown, reverseToggle };
  }

  private clearGroup(group: THREE.Group): void {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    group.clear();
  }

  private rebuildPlayerCar(): void {
    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
      this.playerRig.dispose();
      this.playerRig = null;
    }
    if (!this.texturePack) return;
    const spec = VEHICLE_CATALOG[this.profile.selectedVehicleId];
    this.playerRig = buildPlayerCar(
      spec,
      this.profile.paintColor,
      this.profile.wheelStyle,
      this.texturePack.contactShadowMap
    );
    this.scene.add(this.playerRig.root);
    this.syncPlayerMesh();
  }

  private rebuildTraffic(): void {
    this.clearGroup(this.trafficGroup);
    this.trafficMeshes.clear();
    if (!this.texturePack) return;

    const preset = GRAPHICS_PRESETS[this.profile.graphicsQuality];
    const desiredCount =
      this.road.route.theme === 'practice' ? 0 : Math.min(preset.maxTrafficCount, 20);
    this.traffic = spawnTrafficVehicles(this.road, desiredCount);

    for (const tv of this.traffic) {
      const mesh = buildTrafficMesh(tv, this.texturePack.contactShadowMap);
      mesh.position.set(tv.worldX, tv.worldY, tv.worldZ);
      mesh.rotation.y = tv.yaw;
      this.trafficGroup.add(mesh);
      this.trafficMeshes.set(tv.id, mesh);
    }
  }

  private rebuildWorld(): void {
    this.clearGroup(this.worldGroup);
    this.texturePack?.dispose();
    this.signalRigs = [];
    this.waterMesh = null;
    this.streetLampBulbMat = null;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const { route, samples, totalLength, roadHalfWidth, medianHalfWidth } = this.road;
    const texPack = createTexturePack(maxAniso, route.lanesPerSide, route.hasMedian, route.theme);
    this.texturePack = texPack;

    // 1. Broad regional terrain ground plane extending far beyond playable corridor
    const cx = (this.road.bounds.minX + this.road.bounds.maxX) * 0.5;
    const cz = (this.road.bounds.minZ + this.road.bounds.maxZ) * 0.5;
    const span = Math.max(
      this.road.bounds.maxX - this.road.bounds.minX,
      this.road.bounds.maxZ - this.road.bounds.minZ
    );
    const groundSize = Math.max(2200, span * 2.6);
    const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize, 1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: texPack.terrainMap,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.set(cx, -0.32, cz);
    ground.receiveShadow = true;
    this.worldGroup.add(ground);

    // 2. Road ribbon BufferGeometry following compiled spline + gentle elevation
    const asphaltWidth = (medianHalfWidth + this.road.halfCarriageway) * 2;
    const n = samples.length;
    const positions = new Float32Array(n * 2 * 3);
    const uvs = new Float32Array(n * 2 * 2);
    const indices: number[] = [];

    const roadRepeatLen = 20;
    for (let i = 0; i < n; i++) {
      const sp = samples[i];
      const hw = asphaltWidth * 0.5;
      // Left edge (-right)
      positions[i * 6 + 0] = sp.x - sp.rx * hw;
      positions[i * 6 + 1] = sp.y + 0.02;
      positions[i * 6 + 2] = sp.z - sp.rz * hw;
      // Right edge (+right)
      positions[i * 6 + 3] = sp.x + sp.rx * hw;
      positions[i * 6 + 4] = sp.y + 0.02;
      positions[i * 6 + 5] = sp.z + sp.rz * hw;

      const v = sp.s / roadRepeatLen;
      uvs[i * 4 + 0] = 0;
      uvs[i * 4 + 1] = v;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = v;

      if (i < n - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        // Counter-clockwise winding when viewed from +Y above so normals point UP!
        indices.push(a, b, c, b, d, c);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();

    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: texPack.asphaltMap,
      bumpMap: texPack.asphaltBump,
      bumpScale: 0.035,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.25,
      side: THREE.DoubleSide,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    this.worldGroup.add(roadMesh);

    // 3. Gravel/dirt road shoulders flanking both sides (offset Y down by 0.03 to avoid Z-fighting)
    const shPositions = new Float32Array(n * 2 * 3);
    const shUvs = new Float32Array(n * 2 * 2);
    const shIndices: number[] = [];
    for (let i = 0; i < n; i++) {
      const sp = samples[i];
      const hw = roadHalfWidth + 1.2;
      shPositions[i * 6 + 0] = sp.x - sp.rx * hw;
      shPositions[i * 6 + 1] = sp.y - 0.02;
      shPositions[i * 6 + 2] = sp.z - sp.rz * hw;
      shPositions[i * 6 + 3] = sp.x + sp.rx * hw;
      shPositions[i * 6 + 4] = sp.y - 0.02;
      shPositions[i * 6 + 5] = sp.z + sp.rz * hw;
      shUvs[i * 4 + 0] = 0;
      shUvs[i * 4 + 1] = sp.s / 12;
      shUvs[i * 4 + 2] = 1;
      shUvs[i * 4 + 3] = sp.s / 12;
      if (i < n - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        shIndices.push(a, b, c, b, d, c);
      }
    }
    const shGeo = new THREE.BufferGeometry();
    shGeo.setAttribute('position', new THREE.BufferAttribute(shPositions, 3));
    shGeo.setAttribute('uv', new THREE.BufferAttribute(shUvs, 2));
    shGeo.setIndex(shIndices);
    shGeo.computeVertexNormals();
    const shMat = new THREE.MeshStandardMaterial({
      color: route.theme === 'urban' ? 0x5c6066 : 0x736247,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
      side: THREE.DoubleSide,
    });
    const shMesh = new THREE.Mesh(shGeo, shMat);
    shMesh.receiveShadow = true;
    this.worldGroup.add(shMesh);

    // 4. Painted yellow-black Indian median curb segments (instanced)
    if (route.hasMedian) {
      const segStep = 8;
      const count = Math.floor(totalLength / segStep);
      const medGeo = new THREE.BoxGeometry(medianHalfWidth * 1.45, 0.44, segStep * 0.99);
      const curbSideMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texPack.curbMap,
        roughness: 0.85,
        envMapIntensity: 0.15,
      });
      const curbTopMat = new THREE.MeshStandardMaterial({
        color: 0x5c6064,
        roughness: 0.94,
        envMapIntensity: 0.12,
      });
      const medInst = new THREE.InstancedMesh(
        medGeo,
        [curbSideMat, curbSideMat, curbTopMat, curbTopMat, curbSideMat, curbSideMat],
        count
      );
      for (let i = 0; i < count; i++) {
        const w = roadToWorld(this.road, i * segStep + segStep * 0.5, 0);
        _dummy.position.set(w.x, w.y + 0.22, w.z);
        _dummy.rotation.set(0, w.sample.yaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        medInst.setMatrixAt(i, _dummy.matrix);
      }
      medInst.instanceMatrix.needsUpdate = true;
      medInst.computeBoundingSphere();
      this.worldGroup.add(medInst);
    }

    // 5. Highway guardrails (instanced posts along both outer edges)
    const railCount = Math.floor(totalLength / 14) * 2;
    const postGeo = new THREE.BoxGeometry(0.16, 0.9, 0.16);
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x8d959c,
      metalness: 0.65,
      roughness: 0.45,
    });
    const postInst = new THREE.InstancedMesh(postGeo, postMat, railCount);
    let pIdx = 0;
    for (let s = 10; s < totalLength - 10; s += 14) {
      for (const side of [-1, 1]) {
        const w = roadToWorld(this.road, s, side * (roadHalfWidth + 0.25));
        _dummy.position.set(w.x, w.y + 0.42, w.z);
        _dummy.rotation.set(0, w.sample.yaw, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        postInst.setMatrixAt(pIdx++, _dummy.matrix);
      }
    }
    postInst.count = pIdx;
    postInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    this.worldGroup.add(postInst);

    // 6. Instanced Trees (composite trunks + multi-lobe organic canopies, grounded flush on terrain)
    const treePositions: Array<{ x: number; y: number; z: number; scale: number }> = [];
    for (let s = 24; s < totalLength - 20; s += 26) {
      for (const side of [-1, 1]) {
        // Leave left side open on Necklace Road for Hussain Sagar lake view!
        if (route.theme === 'lakeside' && side === -1 && Math.random() > 0.3) continue;
        const offset = side * (roadHalfWidth + 6.8 + ((s * 7) % 14));
        const w = roadToWorld(this.road, s, offset);
        const scale = 0.85 + (((s * 13 + (side > 0 ? 5 : 2)) % 100) / 100) * 0.48;
        treePositions.push({ x: w.x, y: w.y - 0.15, z: w.z, scale });
      }
    }
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.4, 4.2, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4f3b2a, roughness: 0.94, envMapIntensity: 0.1 });
    const canopyGeo = new THREE.DodecahedronGeometry(2.3, 1);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, envMapIntensity: 0.15 });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length * 3);

    treePositions.forEach((tp, idx) => {
      _dummy.position.set(tp.x, tp.y + 2.1 * tp.scale, tp.z);
      _dummy.rotation.set(0, idx * 0.9, 0);
      _dummy.scale.setScalar(tp.scale);
      _dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, _dummy.matrix);

      // 3 overlapping crown lobes per tree for natural neem/banyan silhouette
      const lobes = [
        { ox: 0, oy: 4.9, oz: 0, sx: 1.25, sy: 0.78, sz: 1.18 },
        { ox: 1.35, oy: 4.35, oz: 0.6, sx: 0.82, sy: 0.68, sz: 0.82 },
        { ox: -1.15, oy: 4.45, oz: -0.7, sx: 0.88, sy: 0.65, sz: 0.78 },
      ];
      lobes.forEach((lb, li) => {
        const cIdx = idx * 3 + li;
        _dummy.position.set(
          tp.x + lb.ox * tp.scale,
          tp.y + lb.oy * tp.scale,
          tp.z + lb.oz * tp.scale
        );
        _dummy.rotation.set(li * 0.5, idx * 0.7 + li, 0);
        _dummy.scale.set(tp.scale * lb.sx, tp.scale * lb.sy, tp.scale * lb.sz);
        _dummy.updateMatrix();
        canopyInst.setMatrixAt(cIdx, _dummy.matrix);

        const tint = (idx + li) % 3 === 0 ? 0x4b6e37 : (idx + li) % 3 === 1 ? 0x35542b : 0x5c763a;
        _color.setHex(tint);
        canopyInst.setColorAt(cIdx, _color);
      });
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingSphere();
    this.worldGroup.add(trunkInst, canopyInst);

    // 7. Streetlights (poles + emissive lamp heads that brighten at Sunset/Night)
    const lampStep = route.theme === 'urban' ? 38 : 54;
    const lampSpots: Array<{ x: number; y: number; z: number; yaw: number; side: number }> = [];
    for (let s = 30; s < totalLength - 30; s += lampStep) {
      lampSpots.push({ ...roadToWorld(this.road, s, 0), yaw: roadToWorld(this.road, s, 0).sample.yaw, side: 1 });
      if (!route.hasMedian) {
        const w = roadToWorld(this.road, s, roadHalfWidth + 1.4);
        lampSpots[lampSpots.length - 1] = { x: w.x, y: w.y, z: w.z, yaw: w.sample.yaw, side: 1 };
      }
    }
    const lpGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.6, 6);
    const lpMat = new THREE.MeshStandardMaterial({ color: 0x5f6770, metalness: 0.72, roughness: 0.42 });
    const bulbGeo = new THREE.BoxGeometry(1.1, 0.16, 0.4);
    this.streetLampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0c8,
      emissive: 0xffd180,
      emissiveIntensity: 0.15,
      roughness: 0.2,
    });
    const poleInst = new THREE.InstancedMesh(lpGeo, lpMat, lampSpots.length);
    const bulbInst = new THREE.InstancedMesh(bulbGeo, this.streetLampBulbMat, lampSpots.length);
    lampSpots.forEach((ls, i) => {
      _dummy.position.set(ls.x, ls.y + 4.3, ls.z);
      _dummy.rotation.set(0, ls.yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      poleInst.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(ls.x, ls.y + 8.6, ls.z);
      _dummy.updateMatrix();
      bulbInst.setMatrixAt(i, _dummy.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    poleInst.computeBoundingSphere();
    bulbInst.computeBoundingSphere();
    this.worldGroup.add(poleInst, bulbInst);

    // 8. Regional Buildings / Skyline (Urban glass towers for ORR, low-rise Telangana towns for NH-44)
    const bldgList: Array<{ x: number; y: number; z: number; yaw: number; w: number; h: number; d: number; color: number }> = [];
    const bStep = route.theme === 'urban' ? 42 : 68;
    for (let s = 45; s < totalLength - 50; s += bStep) {
      for (const side of [-1, 1]) {
        if (route.theme === 'lakeside' && side === -1) continue; // lake on left!
        if (route.theme === 'highway' && ((s + side) % 3 === 0)) continue;
        const dist =
          route.theme === 'urban'
            ? roadHalfWidth + 24 + ((s * 11) % 18)
            : roadHalfWidth + 26 + ((s * 17) % 24);
        const wPos = roadToWorld(this.road, s, side * dist);
        const h =
          route.theme === 'urban'
            ? 24 + ((s * 13) % 42)
            : route.theme === 'lakeside'
              ? 12 + ((s * 9) % 22)
              : 6 + ((s * 7) % 9);
        const bw = route.theme === 'urban' ? 16 : 12;
        const bd = route.theme === 'urban' ? 18 : 14;
        const palette =
          route.theme === 'urban'
            ? [0x90a8bd, 0x738a9f, 0xb0bac4, 0x5c7288]
            : [0xddd2be, 0xd4b698, 0xc9c2b2, 0xc8a48c];
        bldgList.push({
          x: wPos.x,
          y: wPos.y,
          z: wPos.z,
          yaw: wPos.sample.yaw,
          w: bw,
          h,
          d: bd,
          color: palette[Math.abs(s + side) % palette.length],
        });
      }
    }
    if (bldgList.length > 0) {
      const bGeo = new THREE.BoxGeometry(1, 1, 1);
      const bMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texPack.windowMap,
        roughness: route.theme === 'urban' ? 0.35 : 0.8,
        metalness: route.theme === 'urban' ? 0.45 : 0.05,
      });
      const bInst = new THREE.InstancedMesh(bGeo, bMat, bldgList.length);
      bldgList.forEach((b, i) => {
        _dummy.position.set(b.x, b.y + b.h * 0.5 - 0.2, b.z);
        _dummy.rotation.set(0, b.yaw, 0);
        _dummy.scale.set(b.w, b.h, b.d);
        _dummy.updateMatrix();
        bInst.setMatrixAt(i, _dummy.matrix);
        _color.setHex(b.color);
        bInst.setColorAt(i, _color);
      });
      bInst.instanceMatrix.needsUpdate = true;
      if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
      bInst.computeBoundingSphere();
      this.worldGroup.add(bInst);
    }

    // 9. Deccan granite boulders & distant hills flanking NH-44 / Telangana corridors
    if (route.theme === 'highway' || route.theme === 'practice') {
      const rockGeo = new THREE.DodecahedronGeometry(1, 1);
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x7c7468, roughness: 0.96 });
      const rockCount = 34;
      const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
      for (let i = 0; i < rockCount; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const s = 40 + (i / rockCount) * (totalLength - 80);
        const w = roadToWorld(this.road, s, side * (roadHalfWidth + 46 + (i % 5) * 18));
        const sc = 4 + (i % 4) * 3.8;
        _dummy.position.set(w.x, w.y + sc * 0.25, w.z);
        _dummy.rotation.set(i * 0.4, i * 0.9, 0);
        _dummy.scale.set(sc * 1.4, sc * 0.85, sc * 1.2);
        _dummy.updateMatrix();
        rockInst.setMatrixAt(i, _dummy.matrix);
      }
      rockInst.instanceMatrix.needsUpdate = true;
      rockInst.computeBoundingSphere();
      this.worldGroup.add(rockInst);
    }

    // 10. Hussain Sagar Lake expanse for Necklace Road
    if (route.theme === 'lakeside') {
      const waterGeo = new THREE.PlaneGeometry(520, totalLength + 380);
      waterGeo.rotateX(-Math.PI / 2);
      const waterMat = new THREE.MeshPhysicalMaterial({
        color: 0x1e5c78,
        metalness: 0.15,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.1,
      });
      this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
      this.waterMesh.position.set(cx + 280, -0.18, cz);
      this.worldGroup.add(this.waterMesh);
    }

    // 11. Route Landmarks (NH-44 overhead gantries, milestones, petrol canopy)
    for (const lm of route.landmarks) {
      const s = lm.distanceRatio * totalLength;
      if (lm.kind === 'gantry') {
        const w = roadToWorld(this.road, s, 0);
        const gantry = buildOverheadGantry(asphaltWidth, lm.label, lm.sublabel);
        gantry.position.set(w.x, w.y, w.z);
        gantry.rotation.y = w.sample.yaw;
        this.worldGroup.add(gantry);
      } else if (lm.kind === 'milestone') {
        const side = lm.side === 'left' ? -1 : 1;
        const w = roadToWorld(this.road, s, side * (roadHalfWidth + 1.5));
        const ms = buildMilestoneMarker(lm.label, lm.sublabel ?? '');
        ms.position.set(w.x, w.y, w.z);
        ms.rotation.y = w.sample.yaw + Math.PI;
        this.worldGroup.add(ms);
      } else if (lm.kind === 'petrol') {
        const side = lm.side === 'left' ? -1 : 1;
        const w = roadToWorld(this.road, s, side * (roadHalfWidth + 12));
        const canopy = buildPetrolCanopy();
        canopy.position.set(w.x, w.y, w.z);
        canopy.rotation.y = w.sample.yaw;
        this.worldGroup.add(canopy);
      }
    }

    // 12. Live Traffic Signal Gantries
    for (const sig of route.signals) {
      const s = sig.distanceRatio * totalLength;
      const w = roadToWorld(this.road, s, 0);
      const rig = buildSignalGantry(asphaltWidth);
      rig.group.position.set(w.x, w.y, w.z);
      rig.group.rotation.y = w.sample.yaw;
      this.worldGroup.add(rig.group);
      this.signalRigs.push({ rig, s });
    }

    // 13. Finish Line Arch (point-to-point routes)
    if (!route.closedLoop) {
      const finishS = totalLength - 35;
      const w = roadToWorld(this.road, finishS, 0);
      const finishArch = buildOverheadGantry(asphaltWidth, 'ROUTE FINISH', route.shortName.toUpperCase());
      finishArch.position.set(w.x, w.y, w.z);
      finishArch.rotation.y = w.sample.yaw;
      this.worldGroup.add(finishArch);
    }

    // 14. Monsoon Rain Particle Field
    const rainCount = 900;
    const rainPos = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPos[i * 3 + 0] = (Math.random() - 0.5) * 90;
      rainPos[i * 3 + 1] = Math.random() * 28;
      rainPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xcfe2f5,
      size: 0.16,
      transparent: true,
      opacity: 0.65,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = this.profile.weather === 'monsoon';
    this.worldGroup.add(this.rainPoints);
  }

  private applyAtmosphere(): void {
    const preset = GRAPHICS_PRESETS[this.profile.graphicsQuality];
    const tod: TimeOfDay = this.profile.timeOfDay;
    const weather: WeatherMode = this.profile.weather;

    let skyColor = 0x7baad6;
    let fogColor = 0xafc8de;
    let sunColor = 0xffedd0;
    let sunIntensity = 1.55;
    let hemiSky = 0x9ec4ea;
    let hemiGround = 0x5b4a36;
    let hemiIntensity = 0.62;
    let lampGlow = 0.12;
    let headlightIntensity = 0;

    if (tod === 'sunset') {
      skyColor = 0xd67e4f;
      fogColor = 0xd1946d;
      sunColor = 0xffb36c;
      sunIntensity = 1.95;
      hemiSky = 0xe8a880;
      hemiGround = 0x4f3e34;
      hemiIntensity = 0.72;
      lampGlow = 1.4;
      headlightIntensity = 2.2;
    } else if (tod === 'night') {
      skyColor = 0x0d1522;
      fogColor = 0x111a28;
      sunColor = 0x7c97c4;
      sunIntensity = 0.45;
      hemiSky = 0x263a5c;
      hemiGround = 0x16181c;
      hemiIntensity = 0.42;
      lampGlow = 2.6;
      headlightIntensity = 12;
    }

    if (weather === 'haze') {
      fogColor = tod === 'night' ? 0x1a222c : tod === 'sunset' ? 0xcfa482 : 0xd0c6b5;
    } else if (weather === 'monsoon') {
      skyColor = tod === 'night' ? 0x0b1017 : 0x5c6f7e;
      fogColor = tod === 'night' ? 0x10161e : 0x6c7c89;
      sunIntensity *= 0.65;
    }

    const fogNear = weather === 'haze' ? preset.fogNear * 0.6 : weather === 'monsoon' ? preset.fogNear * 0.55 : preset.fogNear;
    const fogFar = weather === 'haze' ? preset.fogFar * 0.68 : weather === 'monsoon' ? preset.fogFar * 0.62 : preset.fogFar;

    this.scene.background = new THREE.Color(fogColor);
    (this.skyMesh.material as THREE.MeshBasicMaterial).color.setHex(skyColor);
    this.scene.fog = new THREE.Fog(fogColor, fogNear, fogFar);
    this.keyLight.color.setHex(sunColor);
    this.keyLight.intensity = sunIntensity;
    this.hemiLight.color.setHex(hemiSky);
    this.hemiLight.groundColor.setHex(hemiGround);
    this.hemiLight.intensity = hemiIntensity;

    if (this.streetLampBulbMat) this.streetLampBulbMat.emissiveIntensity = lampGlow;
    if (this.playerRig) {
      this.playerRig.headlightSpotLeft.intensity = headlightIntensity;
      this.playerRig.headlightSpotRight.intensity = headlightIntensity;
      this.playerRig.headlightMat.emissiveIntensity = tod === 'night' ? 2.4 : tod === 'sunset' ? 1.4 : 0.35;
    }
    if (this.rainPoints) {
      this.rainPoints.visible = weather === 'monsoon';
    }
  }

  private spawnImpactSparks(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const p = this.sparkPool[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % this.sparkPool.length;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.25 + Math.random() * 0.25;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = (Math.random() - 0.5) * 9;
      p.vy = 2 + Math.random() * 5;
      p.vz = (Math.random() - 0.5) * 9;
    }
  }

  private updateParticles(dt: number): void {
    let anyChange = false;
    for (let i = 0; i < this.sparkPool.length; i++) {
      const p = this.sparkPool[i];
      if (!p.active) continue;
      anyChange = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.scale.setScalar(t);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (anyChange) this.sparkMesh.instanceMatrix.needsUpdate = true;

    if (this.rainPoints && this.rainPoints.visible) {
      this.rainPoints.position.set(this.vehicleState.x, this.vehicleState.y, this.vehicleState.z);
      const attr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < attr.count; i++) {
        let ry = attr.getY(i) - 24 * dt;
        if (ry < 0) ry = 28;
        attr.setY(i, ry);
      }
      attr.needsUpdate = true;
    }
  }

  private syncPlayerMesh(): void {
    if (!this.playerRig) return;
    const st = this.vehicleState;
    this.playerRig.root.position.set(st.x, st.y, st.z);
    this.playerRig.root.rotation.set(0, st.yaw, 0);
    this.playerRig.bodyGroup.rotation.set(st.pitch, 0, st.roll);

    // Steering wheel & front wheel pivots
    for (const pivot of this.playerRig.frontWheelPivots) {
      pivot.rotation.y = st.steerAngle;
    }
    this.playerRig.steeringWheel.rotation.z = -st.steerAngle * 3.4;

    // Wheel spin
    for (const wm of this.playerRig.wheelSpinMeshes) {
      wm.rotation.x = st.wheelSpin;
    }

    // Reactive brake lights
    this.playerRig.brakeLightMat.emissiveIntensity =
      st.isBraking || st.isHandbraking ? 2.6 : this.profile.timeOfDay === 'night' ? 0.95 : 0.25;

    // Follow tight shadow frustum around player car
    const sunOffsetX = this.profile.timeOfDay === 'sunset' ? 75 : 42;
    const sunOffsetY = this.profile.timeOfDay === 'sunset' ? 26 : 70;
    this.keyLight.position.set(st.x + sunOffsetX, st.y + sunOffsetY, st.z + 32);
    this.keyLight.target.position.set(st.x, st.y, st.z);
    this.keyLight.target.updateMatrixWorld();
  }

  private snapCameraImmediate(): void {
    const st = this.vehicleState;
    const sinY = Math.sin(st.yaw);
    const cosY = Math.cos(st.yaw);
    this.camPosCurrent.set(st.x - sinY * 7.8, st.y + 3.1, st.z - cosY * 7.8);
    this.camLookCurrent.set(st.x + sinY * 14, st.y + 1.2, st.z + cosY * 14);
    this.camera.position.copy(this.camPosCurrent);
    this.camera.lookAt(this.camLookCurrent);
    this.camInitialized = true;
  }

  private updateCamera(dt: number): void {
    const st = this.vehicleState;
    const sinY = Math.sin(st.yaw);
    const cosY = Math.cos(st.yaw);

    if (this.phase === 'title') {
      // Hero 3/4 Live World Camera Tour showcasing vehicle & sunlit NH-44 corridor
      this.titleOrbitAngle += dt * 0.12;
      const dist = 7.8;
      const angle = st.yaw + Math.PI * 0.72 + Math.sin(this.titleOrbitAngle) * 0.25;
      _v1.set(
        st.x + Math.sin(angle) * dist,
        st.y + 2.15 + Math.sin(this.titleOrbitAngle * 1.3) * 0.2,
        st.z + Math.cos(angle) * dist
      );
      _lookTarget.set(st.x + sinY * 2.2 + 0.9, st.y + 0.95, st.z + cosY * 2.2);
      const damp = 1 - Math.exp(-3.5 * dt);
      this.camPosCurrent.lerp(_v1, damp);
      this.camLookCurrent.lerp(_lookTarget, damp);
      this.camera.position.copy(this.camPosCurrent);
      this.camera.lookAt(this.camLookCurrent);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 50, 4, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    const mode = this.profile.cameraMode;
    const speedKmh = Math.abs(st.speedMps) * 3.6;

    if (mode === 'cockpit' && this.playerRig) {
      _v1.copy(this.playerRig.cockpitAnchor);
      this.playerRig.bodyGroup.localToWorld(_v1);
      _lookTarget.set(
        _v1.x + sinY * 24,
        _v1.y - Math.sin(st.pitch) * 18 - 0.5,
        _v1.z + cosY * 24
      );
      this.camera.position.copy(_v1);
      this.camera.lookAt(_lookTarget);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 64 + Math.min(8, speedKmh * 0.05), 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (mode === 'hood' && this.playerRig) {
      _v1.copy(this.playerRig.hoodAnchor);
      this.playerRig.bodyGroup.localToWorld(_v1);
      _lookTarget.set(_v1.x + sinY * 26, _v1.y - 0.35, _v1.z + cosY * 26);
      this.camera.position.copy(_v1);
      this.camera.lookAt(_lookTarget);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 62 + Math.min(10, speedKmh * 0.06), 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (mode === 'cinematic') {
      const sweep = this.simTime * 0.45;
      _v1.set(
        st.x + Math.sin(st.yaw + Math.sin(sweep) * 1.1) * -10.5,
        st.y + 3.4 + Math.cos(sweep * 0.7) * 1.1,
        st.z + Math.cos(st.yaw + Math.sin(sweep) * 1.1) * -10.5
      );
      _lookTarget.set(st.x + sinY * 4, st.y + 1.1, st.z + cosY * 4);
      const damp = 1 - Math.exp(-3.2 * dt);
      this.camPosCurrent.lerp(_v1, damp);
      this.camLookCurrent.lerp(_lookTarget, damp);
      this.camera.position.copy(this.camPosCurrent);
      this.camera.lookAt(this.camLookCurrent);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 4, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    // Default: Third-person chase camera with smooth exponential damping & speed FOV kick
    const spec = VEHICLE_CATALOG[this.profile.selectedVehicleId];
    const followDist = 6.6 + spec.length * 0.25 + Math.min(1.6, speedKmh * 0.008);
    const followHeight = 2.45 + spec.height * 0.38;
    _v1.set(st.x - sinY * followDist, st.y + followHeight, st.z - cosY * followDist);
    _lookTarget.set(st.x + sinY * 14, st.y + 1.15, st.z + cosY * 14);

    if (!this.camInitialized) {
      this.camPosCurrent.copy(_v1);
      this.camLookCurrent.copy(_lookTarget);
      this.camInitialized = true;
    } else {
      const damp = 1 - Math.exp(-8.5 * dt);
      this.camPosCurrent.lerp(_v1, damp);
      this.camLookCurrent.lerp(_lookTarget, damp);
    }

    this.camera.position.copy(this.camPosCurrent);

    // Subtle decaying trauma shake on impacts
    if (!this.profile.reducedMotion && st.cameraTrauma > 0.01) {
      const shake = st.cameraTrauma * st.cameraTrauma * 0.32;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
      st.cameraTrauma = Math.max(0, st.cameraTrauma - dt * 1.9);
    }

    this.camera.lookAt(this.camLookCurrent);
    const targetFov = this.profile.reducedMotion ? 58 : 56 + Math.min(12, speedKmh * 0.08);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4.5, dt);
    this.camera.updateProjectionMatrix();
  }

  private emitHud(force = false): void {
    if (!force && this.hudEmitTimer < 0.08) return;
    this.hudEmitTimer = 0;

    const st = this.vehicleState;
    const spec = VEHICLE_CATALOG[this.profile.selectedVehicleId];

    let nextSignal: { light: ActiveSignalState['light']; distanceMeters: number } | null = null;
    for (const sig of this.signals) {
      const d = sig.s - st.roadS;
      if (d > 2 && d < 160) {
        nextSignal = { light: sig.light, distanceMeters: Math.round(d) };
        break;
      }
    }

    const gearLabel =
      st.gear === -1 ? 'R' : st.gear === 0 ? 'N' : spec.isElectric ? 'D' : String(st.gear);

    this.callbacks.onHudUpdate({
      phase: this.phase,
      routeId: this.road.route.id,
      speedKmh: Math.round(Math.abs(st.speedMps) * 3.6),
      rpmRatio: Math.max(0, Math.min(1, st.rpm / spec.maxRpm)),
      gearLabel,
      roadS: st.roadS,
      totalLength: this.road.totalLength,
      elapsedSec: st.elapsedSec,
      speedLimitKmh: this.road.route.speedLimitKmh,
      wrongWay: st.wrongWay,
      isOffRoad: st.isOffRoad,
      isBraking: st.isBraking,
      isHandbraking: st.isHandbraking,
      collisions: st.collisions,
      topSpeedKmh: Math.round(st.topSpeedKmh),
      bestTimeSec: this.profile.bestTimesSec[this.road.route.id] ?? null,
      activeSignal: nextSignal,
      cameraMode: this.profile.cameraMode,
      transmission: this.profile.transmission,
      isElectric: spec.isElectric,
      playerX: st.x,
      playerZ: st.z,
      playerYaw: st.yaw,
    });
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      // Software-WebGL guard: wait for CPU draw sync before pausing 80ms so UI stays responsive
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const nowMs = performance.now();
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.simTime += dt;
    this.hudEmitTimer += dt;

    // Update live traffic signals & passing ambient Indian traffic even on title screen
    this.signals = evaluateTrafficSignals(this.road, this.simTime);
    for (let i = 0; i < this.signalRigs.length; i++) {
      const sr = this.signalRigs[i];
      const st = this.signals[i];
      if (!st) continue;
      sr.rig.redMat.emissiveIntensity = st.light === 'red' ? 3.0 : 0.08;
      sr.rig.amberMat.emissiveIntensity = st.light === 'amber' ? 3.0 : 0.08;
      sr.rig.greenMat.emissiveIntensity = st.light === 'green' ? 3.0 : 0.08;
    }

    if (this.phase === 'playing' || this.phase === 'title') {
      stepTrafficVehicles(this.traffic, this.road, this.signals, dt);
      for (const tv of this.traffic) {
        const mesh = this.trafficMeshes.get(tv.id);
        if (mesh) {
          mesh.position.set(tv.worldX, tv.worldY, tv.worldZ);
          mesh.rotation.y = tv.yaw;
        }
      }
    }

    let screech = 0;
    if (this.phase === 'playing') {
      const input = this.readControlInput();
      const spec = VEHICLE_CATALOG[this.profile.selectedVehicleId];
      this.accumulator += dt;
      while (this.accumulator >= FIXED_DT) {
        const res = stepVehiclePhysics(
          this.vehicleState,
          input,
          spec,
          this.road,
          this.profile.transmission,
          this.profile.weather,
          FIXED_DT
        );
        screech = Math.max(screech, res.screechIntensity);
        if (res.impactIntensity > 0.15) {
          this.audio.playCollision(res.impactIntensity);
          this.spawnImpactSparks(this.vehicleState.x, this.vehicleState.y + 0.6, this.vehicleState.z, 8);
        }

        const col = resolveTrafficCollisions(this.vehicleState, spec, this.traffic, this.road);
        if (col.hit && col.impactIntensity > 0.15) {
          this.audio.playCollision(col.impactIntensity);
          this.spawnImpactSparks(col.contactX, col.contactY, col.contactZ, 14);
        }
        this.accumulator -= FIXED_DT;
      }

      if (this.vehicleState.finished) {
        this.audio.playFinishFanfare();
        const routeId = this.road.route.id;
        const finishTime = this.vehicleState.elapsedSec;
        const prevBest = this.profile.bestTimesSec[routeId];
        const isNewBest = prevBest === undefined || finishTime < prevBest;
        if (isNewBest) this.profile.bestTimesSec[routeId] = finishTime;
        const distKm = this.vehicleState.distanceTraveled / 1000;
        this.profile.totalDistanceKm += distKm;
        this.setPhase('gameover');
        this.callbacks.onRouteComplete({
          routeId,
          finishTimeSec: finishTime,
          topSpeedKmh: Math.round(this.vehicleState.topSpeedKmh),
          collisions: this.vehicleState.collisions,
          distanceKm: distKm,
          isNewBest,
        });
      }
    }

    const spec = VEHICLE_CATALOG[this.profile.selectedVehicleId];
    this.audio.update(
      this.phase === 'playing',
      Math.abs(this.vehicleState.speedMps) * 3.6,
      Math.min(1, this.vehicleState.rpm / spec.maxRpm),
      spec.isElectric,
      screech
    );

    this.syncPlayerMesh();
    this.updateParticles(dt);
    this.updateCamera(dt);

    if (this.waterMesh) {
      // Subtle calm shimmer on Hussain Sagar
      _v2.set(1, 1, 1);
      this.waterMesh.position.y = -0.18 + Math.sin(this.simTime * 0.9) * 0.02;
    }

    this.renderer.render(this.scene, this.camera);
    this.emitHud(false);
    this.scheduleNextFrame();
  };
}
