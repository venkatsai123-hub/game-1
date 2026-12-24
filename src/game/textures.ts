import * as THREE from 'three';
import type { EnvironmentTheme } from '../sim/types';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  terrainMap: THREE.CanvasTexture;
  windowMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Create tileable procedural road asphalt, Indian yellow-black curb, terrain, building facade,
 * and soft radial contact shadow textures with zero external network dependencies.
 */
export function createTexturePack(
  anisotropy: number,
  lanesPerSide: number,
  hasMedian: boolean,
  theme: EnvironmentTheme
): ProceduralTexturePack {
  const disposables: THREE.Texture[] = [];

  // 1. Road asphalt texture (U across road width, V along driving direction)
  const [roadC, rCtx] = makeCanvas(512, 512);
  rCtx.fillStyle = theme === 'practice' ? '#2c3138' : '#30343a';
  rCtx.fillRect(0, 0, 512, 512);

  // Subtle aggregate noise & wheel-track wear
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 36 + Math.floor(Math.random() * 28);
    rCtx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 4})`;
    rCtx.fillRect(x, y, 2, 2);
  }
  // Darker tire wear tracks per lane
  rCtx.fillStyle = 'rgba(18, 20, 24, 0.24)';
  const totalLanes = lanesPerSide * 2;
  const medianFrac = hasMedian ? 0.08 : 0.0;
  const sideFrac = (1 - medianFrac) * 0.5;
  for (let side = 0; side < 2; side++) {
    const startU = side === 0 ? 0.05 : 0.5 + medianFrac * 0.5;
    const usable = sideFrac - 0.05;
    for (let l = 0; l < lanesPerSide; l++) {
      const centerU = startU + ((l + 0.5) / lanesPerSide) * usable;
      const px = centerU * 512;
      rCtx.fillRect(px - 18, 0, 10, 512);
      rCtx.fillRect(px + 8, 0, 10, 512);
    }
  }

  // Crisp edge lines (white shoulder lines)
  rCtx.fillStyle = 'rgba(235, 232, 222, 0.9)';
  rCtx.fillRect(14, 0, 7, 512);
  rCtx.fillRect(512 - 21, 0, 7, 512);

  // Dashed lane separators on each side
  rCtx.fillStyle = 'rgba(238, 236, 226, 0.85)';
  for (let side = 0; side < 2; side++) {
    const startU = side === 0 ? 0.05 : 0.5 + medianFrac * 0.5;
    const usable = sideFrac - 0.05;
    for (let l = 1; l < lanesPerSide; l++) {
      const sepX = (startU + (l / lanesPerSide) * usable) * 512;
      for (let y = 16; y < 512; y += 128) {
        rCtx.fillRect(sepX - 3, y, 6, 68);
      }
    }
  }

  // Center yellow lines (median border or practice center double yellow)
  rCtx.fillStyle = hasMedian ? 'rgba(224, 178, 52, 0.92)' : 'rgba(226, 176, 48, 0.9)';
  if (hasMedian) {
    const leftEdge = (0.5 - medianFrac * 0.5) * 512;
    const rightEdge = (0.5 + medianFrac * 0.5) * 512;
    rCtx.fillRect(leftEdge - 6, 0, 6, 512);
    rCtx.fillRect(rightEdge, 0, 6, 512);
  } else {
    rCtx.fillRect(250, 0, 4, 512);
    rCtx.fillRect(258, 0, 4, 512);
  }
  void totalLanes;

  const asphaltMap = finalizeTexture(roadC, anisotropy, true, 1, 1);
  disposables.push(asphaltMap);

  // 2. Asphalt micro-relief bump texture
  const [bumpC, bCtx] = makeCanvas(256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const v = 90 + Math.floor(Math.random() * 76);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const asphaltBump = finalizeTexture(bumpC, anisotropy, false, 2, 2);
  disposables.push(asphaltBump);

  // 3. Indian black-and-yellow painted concrete curb/median
  const [curbC, cCtx] = makeCanvas(256, 64);
  for (let x = 0; x < 256; x += 64) {
    cCtx.fillStyle = (x / 64) % 2 === 0 ? '#dfb132' : '#26292e';
    cCtx.fillRect(x, 0, 64, 64);
  }
  const curbMap = finalizeTexture(curbC, anisotropy, true, 1, 1);
  disposables.push(curbMap);

  // 4. Regional terrain texture (Deccan soil/scrub for NH-44, cooler grass/urban for Hyderabad)
  const [terC, tCtx] = makeCanvas(256, 256);
  if (theme === 'highway') {
    tCtx.fillStyle = '#5c5838';
  } else if (theme === 'lakeside') {
    tCtx.fillStyle = '#3b5230';
  } else if (theme === 'urban') {
    tCtx.fillStyle = '#434a3e';
  } else {
    tCtx.fillStyle = '#445836';
  }
  tCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const sz = 2 + Math.random() * 6;
    if (theme === 'highway') {
      const palette = ['#6e5a3b', '#4d5232', '#786240', '#41462c'];
      tCtx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
    } else {
      const palette = ['#36482b', '#4b5e3b', '#3e4a38', '#313f29'];
      tCtx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
    }
    tCtx.globalAlpha = 0.45;
    tCtx.fillRect(x, y, sz, sz);
  }
  tCtx.globalAlpha = 1;
  const terrainMap = finalizeTexture(terC, anisotropy, true, 32, 32);
  disposables.push(terrainMap);

  // 5. Building facade window grid texture
  const [winC, wCtx] = makeCanvas(256, 256);
  wCtx.fillStyle = theme === 'urban' ? '#364452' : '#c9c1b0';
  wCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 6; col++) {
      const lit = Math.random() < 0.25;
      wCtx.fillStyle =
        theme === 'urban'
          ? lit
            ? '#d9c79a'
            : '#22313f'
          : lit
            ? '#b8a885'
            : '#34414a';
      wCtx.fillRect(10 + col * 40, 10 + row * 30, 26, 18);
    }
  }
  const windowMap = finalizeTexture(winC, anisotropy, true, 1, 2);
  disposables.push(windowMap);

  // 6. Soft radial contact shadow map
  const [shC, sCtx] = makeCanvas(128, 128);
  const grad = sCtx.createRadialGradient(64, 64, 14, 64, 64, 60);
  grad.addColorStop(0, 'rgba(8, 10, 14, 0.72)');
  grad.addColorStop(0.55, 'rgba(8, 10, 14, 0.32)');
  grad.addColorStop(1, 'rgba(8, 10, 14, 0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shC);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  disposables.push(contactShadowMap);

  return {
    asphaltMap,
    asphaltBump,
    curbMap,
    terrainMap,
    windowMap,
    contactShadowMap,
    dispose: () => {
      for (const tex of disposables) tex.dispose();
    },
  };
}

/**
 * Create a crisp NH-44 / Telangana highway green directional signboard texture.
 */
export function createHighwaySignTexture(title: string, subtitle?: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 160);
  // Official Indian National Highway deep green
  ctx.fillStyle = '#0d5e3a';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#f2f0e8';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 492, 140);

  ctx.fillStyle = '#f7f5ed';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 44px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText(title, 256, subtitle ? 62 : 82);

  if (subtitle) {
    ctx.fillStyle = '#e8c448';
    ctx.font = '600 28px "Barlow Condensed", Arial, sans-serif';
    ctx.fillText(subtitle, 256, 112);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create an Indian NH milestone marker texture (yellow top + white lower body).
 */
export function createMilestoneTexture(code: string, km: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 192);
  ctx.fillStyle = '#e0b12b';
  ctx.fillRect(0, 0, 128, 66);
  ctx.fillStyle = '#ece9df';
  ctx.fillRect(0, 66, 128, 126);
  ctx.strokeStyle = '#25292e';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 122, 186);

  ctx.fillStyle = '#1d2024';
  ctx.textAlign = 'center';
  ctx.font = '700 32px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText(code, 64, 42);
  ctx.font = '700 34px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText(km, 64, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
