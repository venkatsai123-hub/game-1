import * as THREE from 'three';
import type {
  TrafficArchetype,
  TrafficVehicle,
  VehicleSpec,
  WheelStyle,
} from '../sim/types';
import { createHighwaySignTexture, createMilestoneTexture } from './textures';

export interface PlayerCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  paintMaterials: THREE.MeshPhysicalMaterial[];
  rimMaterials: THREE.MeshStandardMaterial[];
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  frontWheelPivots: THREE.Group[];
  wheelSpinMeshes: THREE.Group[];
  steeringWheel: THREE.Group;
  headlightSpotLeft: THREE.SpotLight;
  headlightSpotRight: THREE.SpotLight;
  cockpitAnchor: THREE.Vector3;
  hoodAnchor: THREE.Vector3;
  dispose: () => void;
}

function makeWheelGroup(
  radius: number,
  width: number,
  style: WheelStyle,
  rimMat: THREE.MeshStandardMaterial,
  tireMat: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 18);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  g.add(tire);

  const rimRadius = style === 'rugged' ? radius * 0.52 : radius * 0.65;
  const rimGeo = new THREE.CylinderGeometry(rimRadius, rimRadius, width + 0.02, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, rimMat);
  g.add(rim);

  // Spoke bars for visible wheel rotation
  const spokeCount = style === 'sport' ? 6 : style === 'alloy' ? 5 : 4;
  const spokeGeo = new THREE.BoxGeometry(width + 0.04, rimRadius * 1.6, 0.045);
  for (let i = 0; i < spokeCount; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (i / spokeCount) * Math.PI;
    g.add(spoke);
  }
  return g;
}

/**
 * Build a detailed multi-part composite 3D vehicle tailored to its category
 * (hatchback, sedan, suv, sports, pickup, electric) with right-hand-drive cockpit details.
 */
export function buildPlayerCar(
  spec: VehicleSpec,
  paintHex: string,
  wheelStyle: WheelStyle,
  contactShadowMap: THREE.Texture
): PlayerCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paintHex),
    metalness: 0.35,
    roughness: 0.34,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    envMapIntensity: 0.52,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1d2126,
    metalness: 0.25,
    roughness: 0.72,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x17242e,
    metalness: 0.1,
    roughness: 0.06,
    transparent: true,
    opacity: 0.78,
    clearcoat: 1.0,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xcdd3da,
    metalness: 0.9,
    roughness: 0.18,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: wheelStyle === 'sport' ? 0x2c3036 : wheelStyle === 'rugged' ? 0x62666b : 0xc6cbd0,
    metalness: 0.85,
    roughness: wheelStyle === 'rugged' ? 0.45 : 0.22,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x181a1d,
    metalness: 0.05,
    roughness: 0.92,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf7f2df,
    emissive: 0xfff0c2,
    emissiveIntensity: 0.35,
    roughness: 0.1,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x911919,
    emissive: 0xd92626,
    emissiveIntensity: 0.25,
    roughness: 0.18,
  });

  const w = spec.width;
  const len = spec.length;
  const h = spec.height;
  const r = spec.wheelRadius;
  const groundClear = r * 0.72;
  const lowerH = (h - groundClear) * (spec.id === 'sports' ? 0.56 : 0.5);
  const cabinH = (h - groundClear) * (spec.id === 'sports' ? 0.48 : 0.52);

  // Soft radial contact shadow plane directly beneath car
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(w * 1.45, len * 1.25),
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.035;
  root.add(shadowPlane);

  // 1. Primary chassis lower body
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(w, lowerH, len), paintMat);
  chassis.position.set(0, groundClear + lowerH * 0.5, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyGroup.add(chassis);

  // Front & rear dark diffuser bumpers (accent depth)
  const frontBumper = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.98, lowerH * 0.36, 0.24),
    trimMat
  );
  frontBumper.position.set(0, groundClear + lowerH * 0.22, len * 0.5 + 0.02);
  bodyGroup.add(frontBumper);

  const rearBumper = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.98, lowerH * 0.36, 0.22),
    trimMat
  );
  rearBumper.position.set(0, groundClear + lowerH * 0.22, -len * 0.5 - 0.02);
  bodyGroup.add(rearBumper);

  // Front grille
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.56, lowerH * 0.38, 0.08),
    spec.isElectric ? paintMat : trimMat
  );
  grille.position.set(0, groundClear + lowerH * 0.54, len * 0.5 + 0.025);
  bodyGroup.add(grille);

  const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.52, 0.045, 0.1), chromeMat);
  grilleBar.position.set(0, groundClear + lowerH * 0.58, len * 0.5 + 0.03);
  bodyGroup.add(grilleBar);

  // 2. Sculpted cabin greenhouse tailored per category
  let cabinLen = len * 0.54;
  let cabinZ = -len * 0.06;
  if (spec.id === 'hatchback') {
    cabinLen = len * 0.58;
    cabinZ = -len * 0.12;
  } else if (spec.id === 'suv') {
    cabinLen = len * 0.66;
    cabinZ = -len * 0.08;
  } else if (spec.id === 'pickup') {
    cabinLen = len * 0.38;
    cabinZ = len * 0.06;
  } else if (spec.id === 'sports') {
    cabinLen = len * 0.44;
    cabinZ = -len * 0.04;
  }

  const cabinShape = new THREE.Shape();
  const cHalf = cabinLen * 0.5;
  const frontRake = spec.id === 'sports' ? cHalf * 0.42 : cHalf * 0.3;
  const rearRake =
    spec.id === 'hatchback' || spec.id === 'suv'
      ? cHalf * 0.14
      : spec.id === 'pickup'
        ? cHalf * 0.06
        : cHalf * 0.35;

  cabinShape.moveTo(-cHalf, 0);
  cabinShape.lineTo(cHalf, 0);
  cabinShape.lineTo(cHalf - frontRake, cabinH);
  cabinShape.lineTo(-cHalf + rearRake, cabinH);
  cabinShape.closePath();

  const cabinWidth = w * 0.86;
  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
    depth: cabinWidth,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  cabinGeo.center();
  // Rotate so shape X runs along vehicle Z (+Z front)
  cabinGeo.rotateY(-Math.PI / 2);

  const cabin = new THREE.Mesh(cabinGeo, glassMat);
  cabin.position.set(0, groundClear + lowerH + cabinH * 0.46, cabinZ);
  cabin.castShadow = true;
  bodyGroup.add(cabin);

  // Painted roof cap
  const roofLen = cabinLen - frontRake - rearRake + 0.06;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(cabinWidth * 0.96, 0.08, roofLen), paintMat);
  roof.position.set(
    0,
    groundClear + lowerH + cabinH + 0.01,
    cabinZ + (rearRake - frontRake) * 0.5
  );
  roof.castShadow = true;
  bodyGroup.add(roof);

  // Pickup cargo bed walls
  if (spec.id === 'pickup') {
    const bedWallH = lowerH * 0.45;
    const bedCenterZ = -len * 0.27;
    const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.08, len * 0.4), trimMat);
    bedFloor.position.set(0, groundClear + lowerH + 0.02, bedCenterZ);
    bodyGroup.add(bedFloor);

    const railGeo = new THREE.BoxGeometry(0.12, bedWallH * 0.55, len * 0.42);
    const railL = new THREE.Mesh(railGeo, paintMat);
    railL.position.set(w * 0.44, groundClear + lowerH + bedWallH * 0.22, bedCenterZ);
    const railR = railL.clone();
    railR.position.x = -w * 0.44;
    bodyGroup.add(railL, railR);
  }

  // SUV roof rails
  if (spec.id === 'suv') {
    const rrGeo = new THREE.BoxGeometry(0.06, 0.08, roofLen * 0.88);
    const rrL = new THREE.Mesh(rrGeo, chromeMat);
    rrL.position.set(cabinWidth * 0.38, groundClear + lowerH + cabinH + 0.07, cabinZ);
    const rrR = rrL.clone();
    rrR.position.x = -cabinWidth * 0.38;
    bodyGroup.add(rrL, rrR);
  }

  // Sports rear wing spoiler
  if (spec.id === 'sports') {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.05, 0.26), trimMat);
    wing.position.set(0, groundClear + lowerH + 0.22, -len * 0.45);
    const strutGeo = new THREE.BoxGeometry(0.06, 0.22, 0.1);
    const sL = new THREE.Mesh(strutGeo, trimMat);
    sL.position.set(w * 0.26, groundClear + lowerH + 0.11, -len * 0.45);
    const sR = sL.clone();
    sR.position.x = -w * 0.26;
    bodyGroup.add(wing, sL, sR);
  }

  // Side mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.22, 0.11, 0.14);
  const mirrorL = new THREE.Mesh(mirrorGeo, paintMat);
  mirrorL.position.set(w * 0.52, groundClear + lowerH + 0.12, cabinZ + cHalf * 0.52);
  const mirrorR = mirrorL.clone();
  mirrorR.position.x = -w * 0.52;
  bodyGroup.add(mirrorL, mirrorR);

  // Headlights & Taillights
  const hlGeo = new THREE.BoxGeometry(0.36, 0.14, 0.08);
  const hlLeft = new THREE.Mesh(hlGeo, headlightMat);
  hlLeft.position.set(w * 0.35, groundClear + lowerH * 0.72, len * 0.5 + 0.02);
  const hlRight = hlLeft.clone();
  hlRight.position.x = -w * 0.35;
  bodyGroup.add(hlLeft, hlRight);

  const tlBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.12, 0.08), brakeLightMat);
  tlBar.position.set(0, groundClear + lowerH * 0.75, -len * 0.5 - 0.02);
  bodyGroup.add(tlBar);

  // Indian license plate (yellow/white style plate)
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf0ede2, roughness: 0.4 });
  const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.13, 0.04), plateMat);
  rearPlate.position.set(0, groundClear + lowerH * 0.44, -len * 0.5 - 0.03);
  bodyGroup.add(rearPlate);

  // Interior RHD dashboard & steering wheel (driver sits on RIGHT side in India -> -X!)
  const dash = new THREE.Mesh(new THREE.BoxGeometry(cabinWidth * 0.9, 0.18, 0.34), trimMat);
  dash.position.set(0, groundClear + lowerH + 0.02, cabinZ + cHalf * 0.48);
  bodyGroup.add(dash);

  // Subtle illuminated digital gauge strip on dashboard in front of driver
  const gaugeStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.06, 0.03),
    new THREE.MeshStandardMaterial({
      color: 0x0e1822,
      emissive: 0xe8b838,
      emissiveIntensity: 0.65,
      roughness: 0.2,
    })
  );
  gaugeStrip.position.set(-w * 0.22, groundClear + lowerH + 0.12, cabinZ + cHalf * 0.35);
  bodyGroup.add(gaugeStrip);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(-w * 0.22, groundClear + lowerH + 0.12, cabinZ + cHalf * 0.24);
  const swRim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.015, 8, 20), trimMat);
  const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.028, 12), trimMat);
  swHub.rotation.x = Math.PI / 2;
  const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.016), trimMat);
  steeringWheel.add(swRim, swHub, swSpoke);
  steeringWheel.rotation.x = -0.32;
  bodyGroup.add(steeringWheel);

  // Real directional spotlights for night driving
  const headlightSpotLeft = new THREE.SpotLight(0xfff1cc, 0, 55, Math.PI / 5.5, 0.5, 1.4);
  headlightSpotLeft.position.set(w * 0.35, groundClear + lowerH * 0.7, len * 0.5);
  headlightSpotLeft.target.position.set(w * 0.2, 0.0, len * 0.5 + 22);
  bodyGroup.add(headlightSpotLeft, headlightSpotLeft.target);

  const headlightSpotRight = new THREE.SpotLight(0xfff1cc, 0, 55, Math.PI / 5.5, 0.5, 1.4);
  headlightSpotRight.position.set(-w * 0.35, groundClear + lowerH * 0.7, len * 0.5);
  headlightSpotRight.target.position.set(-w * 0.2, 0.0, len * 0.5 + 22);
  bodyGroup.add(headlightSpotRight, headlightSpotRight.target);

  // 3. Four rotating wheels with front steering pivots
  const wheelWidth = spec.id === 'sports' || spec.id === 'suv' ? 0.28 : 0.22;
  const frontZ = spec.wheelbase * 0.5;
  const rearZ = -spec.wheelbase * 0.5;
  const trackHalf = w * 0.5 - 0.04;

  const frontWheelPivots: THREE.Group[] = [];
  const wheelSpinMeshes: THREE.Group[] = [];

  const corners: Array<{ x: number; z: number; front: boolean }> = [
    { x: trackHalf, z: frontZ, front: true }, // Front-Left
    { x: -trackHalf, z: frontZ, front: true }, // Front-Right
    { x: trackHalf, z: rearZ, front: false }, // Rear-Left
    { x: -trackHalf, z: rearZ, front: false }, // Rear-Right
  ];

  for (const c of corners) {
    const pivot = new THREE.Group();
    pivot.position.set(c.x, r, c.z);
    const wheelMesh = makeWheelGroup(r, wheelWidth, wheelStyle, rimMat, tireMat);
    pivot.add(wheelMesh);
    root.add(pivot);
    wheelSpinMeshes.push(wheelMesh);
    if (c.front) frontWheelPivots.push(pivot);
  }

  // Indian right-hand-drive cockpit eye position (-X is right!) clear above dashboard & wheel
  const cockpitAnchor = new THREE.Vector3(
    -w * 0.22,
    groundClear + lowerH + cabinH * 0.62,
    cabinZ + cHalf * 0.08
  );
  const hoodAnchor = new THREE.Vector3(0, groundClear + lowerH + 0.34, len * 0.34);

  return {
    root,
    bodyGroup,
    paintMaterials: [paintMat],
    rimMaterials: [rimMat],
    brakeLightMat,
    headlightMat,
    frontWheelPivots,
    wheelSpinMeshes,
    steeringWheel,
    headlightSpotLeft,
    headlightSpotRight,
    cockpitAnchor,
    hoodAnchor,
    dispose: () => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    },
  };
}

/**
 * Build a distinct composite Indian traffic vehicle (auto-rickshaw, hatchback, city bus, cargo truck).
 */
export function buildTrafficMesh(
  tv: TrafficVehicle,
  contactShadowMap: THREE.Texture
): THREE.Group {
  const g = new THREE.Group();
  const bodyColor = new THREE.Color(tv.color);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: tv.archetype === 'auto' ? 0.55 : 0.36,
    metalness: 0.32,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1c2832,
    roughness: 0.14,
    metalness: 0.2,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1b1d21,
    roughness: 0.9,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xb92222,
    emissive: 0xcc2020,
    emissiveIntensity: 0.3,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c4,
    emissive: 0xffe49c,
    emissiveIntensity: 0.5,
  });

  // Contact shadow
  const sh = new THREE.Mesh(
    new THREE.PlaneGeometry(tv.width * 1.35, tv.length * 1.2),
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    })
  );
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.03;
  g.add(sh);

  const arch: TrafficArchetype = tv.archetype;
  if (arch === 'auto') {
    // Classic Indian green-and-yellow 3-wheel auto-rickshaw
    const lower = new THREE.Mesh(new THREE.BoxGeometry(tv.width, 0.72, tv.length * 0.92), bodyMat);
    lower.position.y = 0.58;
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xe8b923, roughness: 0.6 });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.98, 0.74, tv.length * 0.86), canopyMat);
    canopy.position.set(0, 1.32, -0.05);
    const wind = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.84, 0.45, 0.08), glassMat);
    wind.position.set(0, 1.18, tv.length * 0.4);
    const singleWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 10), tireMat);
    singleWheel.rotation.z = Math.PI / 2;
    singleWheel.position.set(0, 0.24, tv.length * 0.34);
    const rearL = singleWheel.clone();
    rearL.position.set(tv.width * 0.46, 0.24, -tv.length * 0.28);
    const rearR = singleWheel.clone();
    rearR.position.set(-tv.width * 0.46, 0.24, -tv.length * 0.28);
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.08), headMat);
    hl.position.set(0, 0.72, tv.length * 0.46);
    g.add(lower, canopy, wind, singleWheel, rearL, rearR, hl);
  } else if (arch === 'bus') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(tv.width, tv.height * 0.86, tv.length), bodyMat);
    body.position.y = tv.height * 0.54;
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xebe8de, roughness: 0.45 });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(tv.width + 0.04, 0.36, tv.length * 0.99), stripeMat);
    stripe.position.y = tv.height * 0.42;
    const winBand = new THREE.Mesh(new THREE.BoxGeometry(tv.width + 0.03, 0.85, tv.length * 0.92), glassMat);
    winBand.position.y = tv.height * 0.72;
    const wGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.32, 12);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [tv.width * 0.46, tv.length * 0.31],
      [-tv.width * 0.46, tv.length * 0.31],
      [tv.width * 0.46, -tv.length * 0.28],
      [-tv.width * 0.46, -tv.length * 0.28],
    ]) {
      const wh = new THREE.Mesh(wGeo, tireMat);
      wh.position.set(wx, 0.48, wz);
      g.add(wh);
    }
    const hl = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.7, 0.22, 0.08), headMat);
    hl.position.set(0, 0.9, tv.length * 0.5 + 0.02);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.8, 0.22, 0.08), tailMat);
    tl.position.set(0, 1.0, -tv.length * 0.5 - 0.02);
    g.add(body, stripe, winBand, hl, tl);
  } else if (arch === 'truck') {
    const cab = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.92, 1.9, 2.2), bodyMat);
    cab.position.set(0, 1.48, tv.length * 0.32);
    const cargoMat = new THREE.MeshStandardMaterial({ color: 0x3f6e49, roughness: 0.78 });
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(tv.width, 2.5, tv.length * 0.68), cargoMat);
    cargo.position.set(0, 1.9, -tv.length * 0.14);
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.86, 0.42, tv.length * 0.96), tireMat);
    chassis.position.y = 0.68;
    const wind = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.82, 0.68, 0.08), glassMat);
    wind.position.set(0, 1.85, tv.length * 0.46);
    const wGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.36, 12);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [tv.width * 0.46, tv.length * 0.3],
      [-tv.width * 0.46, tv.length * 0.3],
      [tv.width * 0.46, -tv.length * 0.28],
      [-tv.width * 0.46, -tv.length * 0.28],
    ]) {
      const wh = new THREE.Mesh(wGeo, tireMat);
      wh.position.set(wx, 0.5, wz);
      g.add(wh);
    }
    const hl = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.7, 0.22, 0.08), headMat);
    hl.position.set(0, 0.95, tv.length * 0.46);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.8, 0.24, 0.08), tailMat);
    tl.position.set(0, 0.9, -tv.length * 0.49);
    g.add(cab, cargo, chassis, wind, hl, tl);
  } else {
    // Hatchback
    const body = new THREE.Mesh(new THREE.BoxGeometry(tv.width, 0.68, tv.length), bodyMat);
    body.position.y = 0.62;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.86, 0.56, tv.length * 0.58), glassMat);
    cabin.position.set(0, 1.2, -0.18);
    const wGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.22, 10);
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [
      [tv.width * 0.47, tv.length * 0.32],
      [-tv.width * 0.47, tv.length * 0.32],
      [tv.width * 0.47, -tv.length * 0.32],
      [-tv.width * 0.47, -tv.length * 0.32],
    ]) {
      const wh = new THREE.Mesh(wGeo, tireMat);
      wh.position.set(wx, 0.31, wz);
      g.add(wh);
    }
    const hl = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.72, 0.14, 0.08), headMat);
    hl.position.set(0, 0.72, tv.length * 0.5 + 0.01);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(tv.width * 0.78, 0.12, 0.08), tailMat);
    tl.position.set(0, 0.74, -tv.length * 0.5 - 0.01);
    g.add(body, cabin, hl, tl);
  }

  return g;
}

/**
 * Build an overhead Indian green highway gantry signboard spanning the road.
 */
export function buildOverheadGantry(
  spanWidth: number,
  label: string,
  sublabel?: string
): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x868d94,
    metalness: 0.78,
    roughness: 0.38,
  });

  const height = 7.4;
  const postGeo = new THREE.CylinderGeometry(0.22, 0.26, height, 8);
  const leftPost = new THREE.Mesh(postGeo, steelMat);
  leftPost.position.set(spanWidth * 0.5 + 0.8, height * 0.5, 0);
  const rightPost = leftPost.clone();
  rightPost.position.x = -(spanWidth * 0.5 + 0.8);

  const truss = new THREE.Mesh(
    new THREE.BoxGeometry(spanWidth + 2.2, 0.42, 0.42),
    steelMat
  );
  truss.position.set(0, height - 0.35, 0);

  const signTex = createHighwaySignTexture(label, sublabel);
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    roughness: 0.38,
    metalness: 0.08,
  });
  const board = new THREE.Mesh(new THREE.BoxGeometry(Math.min(11, spanWidth * 0.72), 2.5, 0.18), signMat);
  board.position.set(0, height - 0.4, 0.28);

  g.add(leftPost, rightPost, truss, board);
  return g;
}

/**
 * Build a roadside Indian petrol station canopy (procedural landmark).
 */
export function buildPetrolCanopy(): THREE.Group {
  const g = new THREE.Group();
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.55 });
  const fasciaMat = new THREE.MeshStandardMaterial({ color: 0x164c82, roughness: 0.32 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xc9312a, roughness: 0.32 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x45494e, roughness: 0.88 });

  const pad = new THREE.Mesh(new THREE.BoxGeometry(16, 0.25, 22), padMat);
  pad.position.y = 0.12;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(14, 0.85, 16), fasciaMat);
  canopy.position.y = 5.4;
  const accent = new THREE.Mesh(new THREE.BoxGeometry(14.1, 0.32, 16.1), stripeMat);
  accent.position.y = 5.0;

  for (const [px, pz] of [
    [-4.8, -5.5],
    [4.8, -5.5],
    [-4.8, 5.5],
    [4.8, 5.5],
  ]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.2, 0.45), pillarMat);
    p.position.set(px, 2.6, pz);
    g.add(p);
  }
  const booth = new THREE.Mesh(new THREE.BoxGeometry(4.5, 3.4, 8), pillarMat);
  booth.position.set(4.6, 1.7, 0);
  g.add(pad, canopy, accent, booth);
  return g;
}

/**
 * Build an Indian NH milestone stone marker.
 */
export function buildMilestoneMarker(code: string, km: string): THREE.Group {
  const g = new THREE.Group();
  const tex = createMilestoneTexture(code, km);
  const stoneMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72 });
  const stone = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.3, 0.35), stoneMat);
  stone.position.y = 0.65;
  g.add(stone);
  return g;
}

export interface SignalGantryRig {
  group: THREE.Group;
  redMat: THREE.MeshStandardMaterial;
  amberMat: THREE.MeshStandardMaterial;
  greenMat: THREE.MeshStandardMaterial;
}

/**
 * Build a live traffic signal gantry whose red/amber/green lenses track simulation state.
 */
export function buildSignalGantry(spanWidth: number): SignalGantryRig {
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b4047, metalness: 0.7, roughness: 0.42 });

  const h = 6.2;
  const poleL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, h, 8), poleMat);
  poleL.position.set(spanWidth * 0.5 + 0.6, h * 0.5, 0);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(spanWidth * 0.55, 0.22, 0.22), poleMat);
  arm.position.set(spanWidth * 0.25, h - 0.25, 0);

  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.65, 0.42), poleMat);
  housing.position.set(spanWidth * 0.14, h - 0.55, 0.2);

  const redMat = new THREE.MeshStandardMaterial({
    color: 0x551212,
    emissive: 0xff2a2a,
    emissiveIntensity: 0.1,
    roughness: 0.18,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0x594210,
    emissive: 0xffb824,
    emissiveIntensity: 0.1,
    roughness: 0.18,
  });
  const greenMat = new THREE.MeshStandardMaterial({
    color: 0x104c24,
    emissive: 0x22e068,
    emissiveIntensity: 0.1,
    roughness: 0.18,
  });

  const lensGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.1, 14);
  lensGeo.rotateX(Math.PI / 2);

  const rLens = new THREE.Mesh(lensGeo, redMat);
  rLens.position.set(spanWidth * 0.14, h - 0.1, 0.42);
  const aLens = new THREE.Mesh(lensGeo, amberMat);
  aLens.position.set(spanWidth * 0.14, h - 0.55, 0.42);
  const gLens = new THREE.Mesh(lensGeo, greenMat);
  gLens.position.set(spanWidth * 0.14, h - 1.0, 0.42);

  group.add(poleL, arm, housing, rLens, aLens, gLens);
  return { group, redMat, amberMat, greenMat };
}
