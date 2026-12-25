import * as THREE from 'three';

export interface FloorBloodCanvas {
  colorTexture: THREE.CanvasTexture;
  roughnessTexture: THREE.CanvasTexture;
  paintSplatter: (worldX: number, worldZ: number, radius: number, dirX?: number, dirZ?: number, intensity?: number) => void;
  paintPool: (worldX: number, worldZ: number, radius: number, grow?: boolean) => void;
  paintSmear: (x1: number, z1: number, x2: number, z2: number, width: number) => void;
  flush: () => void;
  clear: () => void;
  getBloodCoverage: () => number;
  dispose: () => void;
}

export const FLOOR_WORLD_SIZE = 32;

function createBaseConcreteCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Warm pale architectural concrete so crimson blood reads with maximum contrast
  ctx.fillStyle = '#aeb3b7';
  ctx.fillRect(0, 0, size, size);

  // Subtle multi-scale mottling / weathering
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 18 + Math.random() * 110;
    const shade = 148 + Math.floor(Math.random() * 44);
    const warm = Math.floor(Math.random() * 8);
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(${shade + warm}, ${shade + 2}, ${shade - 2}, 0.14)`);
    g.addColorStop(1, 'rgba(165, 168, 171, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Fine aggregate speckle
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const dark = Math.random() > 0.5;
    ctx.fillStyle = dark ? 'rgba(65, 68, 72, 0.16)' : 'rgba(235, 236, 232, 0.14)';
    const s = 1 + Math.random() * 2;
    ctx.fillRect(x, y, s, s);
  }

  // Expansion joint grid (2m intervals on 32m floor -> 16 cells)
  const cells = 16;
  const step = size / cells;
  ctx.strokeStyle = 'rgba(72, 76, 80, 0.42)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= cells; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Center ballistic range markings
  const cx = size / 2;
  const cy = size / 2;
  ctx.save();
  ctx.strokeStyle = 'rgba(58, 62, 66, 0.35)';
  ctx.lineWidth = 3;
  [2.5, 5.5, 9.0, 12.2].forEach((m) => {
    const r = (m / FLOOR_WORLD_SIZE) * size;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Crosshair axis marks
  ctx.strokeStyle = 'rgba(58, 62, 66, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.38, cy);
  ctx.lineTo(cx + size * 0.38, cy);
  ctx.moveTo(cx, cy - size * 0.38);
  ctx.lineTo(cx, cy + size * 0.38);
  ctx.stroke();

  // Hazard perimeter stripe frame
  const pad = (2.1 / FLOOR_WORLD_SIZE) * size;
  const stripeW = 18;
  ctx.save();
  ctx.strokeStyle = 'rgba(196, 152, 52, 0.55)';
  ctx.lineWidth = stripeW;
  ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);
  ctx.strokeStyle = 'rgba(42, 46, 50, 0.45)';
  ctx.lineWidth = stripeW;
  ctx.setLineDash([28, 28]);
  ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);
  ctx.restore();

  // Range labels stenciled subtly onto concrete
  ctx.fillStyle = 'rgba(54, 58, 62, 0.42)';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('05M', cx, cy + (5.5 / FLOOR_WORLD_SIZE) * size - 8);
  ctx.fillText('09M', cx, cy + (9.0 / FLOOR_WORLD_SIZE) * size - 8);
  ctx.fillText('ZONE A', cx - 180, cy - 180);
  ctx.fillText('TEST BAY 01', cx + 190, cy + 205);
  ctx.restore();

  return canvas;
}

export function createFloorBloodCanvas(maxAnisotropy: number): FloorBloodCanvas {
  const size = 1024;
  const baseCanvas = createBaseConcreteCanvas(size);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;
  cCtx.drawImage(baseCanvas, 0, 0);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  // Dry concrete base roughness ~0.88 (value 224)
  rCtx.fillStyle = 'rgb(224, 224, 224)';
  rCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 600; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 10 + Math.random() * 44;
    const v = 205 + Math.floor(Math.random() * 38);
    rCtx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  const colorTexture = new THREE.CanvasTexture(colorCanvas);
  colorTexture.colorSpace = THREE.SRGBColorSpace;
  colorTexture.anisotropy = maxAnisotropy;
  colorTexture.needsUpdate = true;

  const roughnessTexture = new THREE.CanvasTexture(roughCanvas);
  roughnessTexture.colorSpace = THREE.NoColorSpace;
  roughnessTexture.anisotropy = maxAnisotropy;
  roughnessTexture.needsUpdate = true;

  let dirty = false;
  let bloodAccum = 0;

  const toPx = (wx: number, wz: number): [number, number] => {
    const u = wx / FLOOR_WORLD_SIZE + 0.5;
    const v = wz / FLOOR_WORLD_SIZE + 0.5;
    return [u * size, v * size];
  };

  const drawOrganicBlob = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const wobble = 0.72 + Math.sin(a * 3 + x * 0.13) * 0.16 + Math.cos(a * 5 + y * 0.17) * 0.12;
      const px = x + Math.cos(a) * r * wobble;
      const py = y + Math.sin(a) * r * wobble;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  };

  const paintSplatter = (worldX: number, worldZ: number, radius: number, dirX = 0, dirZ = 0, intensity = 1) => {
    const [px, py] = toPx(worldX, worldZ);
    if (px < -40 || px > size + 40 || py < -40 || py > size + 40) return;
    const pxR = Math.max(2, (radius / FLOOR_WORLD_SIZE) * size);

    const redTone = Math.floor(88 + Math.random() * 44);
    const darkTone = Math.floor(50 + Math.random() * 28);
    drawOrganicBlob(
      cCtx,
      px,
      py,
      pxR * (0.65 + Math.random() * 0.4),
      `rgba(${redTone}, ${Math.floor(Math.random() * 8)}, ${Math.floor(Math.random() * 10)}, ${Math.min(0.96, 0.72 * intensity)})`
    );

    // Glossy wet blood roughness (very shiny ~0.12 -> rgb 30)
    drawOrganicBlob(rCtx, px, py, pxR * 0.95, 'rgba(28, 28, 28, 0.85)');

    // Inner darker coagulated core
    if (pxR > 5) {
      drawOrganicBlob(cCtx, px, py, pxR * 0.48, `rgba(${darkTone}, 2, 4, 0.78)`);
    }

    // Directional satellite droplets
    const dirLen = Math.hypot(dirX, dirZ);
    const nx = dirLen > 0.01 ? dirX / dirLen : Math.random() * 2 - 1;
    const nz = dirLen > 0.01 ? dirZ / dirLen : Math.random() * 2 - 1;
    const drops = Math.floor(3 + intensity * 6);
    for (let i = 0; i < drops; i++) {
      const spread = (Math.random() - 0.5) * 1.1;
      const dist = pxR * (0.8 + Math.random() * 2.6);
      const dx = (nx * Math.cos(spread) - nz * Math.sin(spread)) * dist;
      const dz = (nx * Math.sin(spread) + nz * Math.cos(spread)) * dist;
      const dr = Math.max(1.2, pxR * (0.12 + Math.random() * 0.28));
      const dt = Math.floor(96 + Math.random() * 48);
      cCtx.fillStyle = `rgba(${dt}, 5, 8, ${0.58 + Math.random() * 0.34})`;
      cCtx.beginPath();
      cCtx.ellipse(px + dx, py + dz, dr * (dirLen > 0.1 ? 1.5 : 1), dr * 0.82, Math.atan2(dz, dx), 0, Math.PI * 2);
      cCtx.fill();

      rCtx.fillStyle = 'rgba(34, 34, 34, 0.75)';
      rCtx.beginPath();
      rCtx.arc(px + dx, py + dz, dr * 1.1, 0, Math.PI * 2);
      rCtx.fill();
    }

    bloodAccum = Math.min(100, bloodAccum + radius * 0.85 * intensity);
    dirty = true;
  };

  const paintPool = (worldX: number, worldZ: number, radius: number, grow = false) => {
    const [px, py] = toPx(worldX, worldZ);
    if (px < -40 || px > size + 40 || py < -40 || py > size + 40) return;
    const pxR = Math.max(3, (radius / FLOOR_WORLD_SIZE) * size);
    const ox = (Math.random() - 0.5) * pxR * 0.22;
    const oy = (Math.random() - 0.5) * pxR * 0.22;

    const grad = cCtx.createRadialGradient(px + ox, py + oy, pxR * 0.1, px + ox, py + oy, pxR);
    grad.addColorStop(0, grow ? 'rgba(62, 3, 5, 0.34)' : 'rgba(68, 4, 6, 0.88)');
    grad.addColorStop(0.65, grow ? 'rgba(102, 6, 9, 0.26)' : 'rgba(108, 6, 10, 0.82)');
    grad.addColorStop(0.92, grow ? 'rgba(128, 10, 12, 0.14)' : 'rgba(126, 9, 12, 0.65)');
    grad.addColorStop(1, 'rgba(92, 4, 6, 0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(px + ox, py + oy, pxR, 0, Math.PI * 2);
    cCtx.fill();

    // Very glossy wet sheen on pools
    rCtx.fillStyle = grow ? 'rgba(22, 22, 22, 0.28)' : 'rgba(20, 20, 20, 0.82)';
    rCtx.beginPath();
    rCtx.arc(px + ox, py + oy, pxR * 0.9, 0, Math.PI * 2);
    rCtx.fill();

    bloodAccum = Math.min(100, bloodAccum + radius * (grow ? 0.18 : 1.1));
    dirty = true;
  };

  const paintSmear = (x1: number, z1: number, x2: number, z2: number, width: number) => {
    const [p1x, p1y] = toPx(x1, z1);
    const [p2x, p2y] = toPx(x2, z2);
    const dist = Math.hypot(p2x - p1x, p2y - p1y);
    if (dist < 0.8 || dist > 90) return;

    const pxW = Math.max(2, (width / FLOOR_WORLD_SIZE) * size);
    cCtx.save();
    cCtx.strokeStyle = 'rgba(104, 5, 8, 0.34)';
    cCtx.lineWidth = pxW;
    cCtx.lineCap = 'round';
    cCtx.beginPath();
    cCtx.moveTo(p1x, p1y);
    cCtx.lineTo(p2x, p2y);
    cCtx.stroke();

    cCtx.strokeStyle = 'rgba(66, 3, 5, 0.22)';
    cCtx.lineWidth = pxW * 0.45;
    cCtx.beginPath();
    cCtx.moveTo(p1x, p1y);
    cCtx.lineTo(p2x, p2y);
    cCtx.stroke();
    cCtx.restore();

    rCtx.save();
    rCtx.strokeStyle = 'rgba(34, 34, 34, 0.35)';
    rCtx.lineWidth = pxW;
    rCtx.lineCap = 'round';
    rCtx.beginPath();
    rCtx.moveTo(p1x, p1y);
    rCtx.lineTo(p2x, p2y);
    rCtx.stroke();
    rCtx.restore();

    bloodAccum = Math.min(100, bloodAccum + 0.08);
    dirty = true;
  };

  const flush = () => {
    if (!dirty) return;
    colorTexture.needsUpdate = true;
    roughnessTexture.needsUpdate = true;
    dirty = false;
  };

  const clear = () => {
    cCtx.drawImage(baseCanvas, 0, 0);
    rCtx.fillStyle = 'rgb(224, 224, 224)';
    rCtx.fillRect(0, 0, size, size);
    bloodAccum = 0;
    colorTexture.needsUpdate = true;
    roughnessTexture.needsUpdate = true;
    dirty = false;
  };

  return {
    colorTexture,
    roughnessTexture,
    paintSplatter,
    paintPool,
    paintSmear,
    flush,
    clear,
    getBloodCoverage: () => bloodAccum,
    dispose: () => {
      colorTexture.dispose();
      roughnessTexture.dispose();
    },
  };
}

export function createWallConcreteTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9aa1a7';
  ctx.fillRect(0, 0, size, size);

  // Horizontal formwork bands
  for (let y = 0; y < size; y += 64) {
    ctx.fillStyle = `rgba(70, 74, 78, ${0.06 + Math.random() * 0.06})`;
    ctx.fillRect(0, y, size, 64);
    ctx.fillStyle = 'rgba(55, 60, 65, 0.25)';
    ctx.fillRect(0, y, size, 2);
  }

  // Tie holes
  ctx.fillStyle = 'rgba(42, 46, 50, 0.45)';
  for (let y = 32; y < size; y += 64) {
    for (let x = 64; x < size; x += 128) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Grit
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(50,54,58,0.14)' : 'rgba(220,222,224,0.12)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle vertical rain streaks
  for (let i = 0; i < 24; i++) {
    const x = Math.random() * size;
    const w = 4 + Math.random() * 14;
    const g = ctx.createLinearGradient(x, 0, x, size * 0.55);
    g.addColorStop(0, 'rgba(65, 70, 74, 0.16)');
    g.addColorStop(1, 'rgba(65, 70, 74, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w, size * 0.55);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(c);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

export function createBloodSplatterDecalTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  // Main irregular splat
  ctx.fillStyle = 'rgba(112, 5, 9, 0.92)';
  ctx.beginPath();
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const r = 46 + Math.sin(a * 3.1) * 18 + Math.cos(a * 7.3) * 14 + Math.random() * 8;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Drip streaks running downwards
  for (let i = 0; i < 6; i++) {
    const dx = cx + (Math.random() - 0.5) * 68;
    const len = 32 + Math.random() * 72;
    const w = 3 + Math.random() * 6;
    ctx.fillStyle = `rgba(${86 + Math.floor(Math.random() * 34)}, 4, 7, 0.86)`;
    ctx.beginPath();
    ctx.roundRect(dx - w / 2, cy + 8, w, len, w / 2);
    ctx.fill();
  }

  // Scattered outer droplets
  for (let i = 0; i < 24; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = 58 + Math.random() * 60;
    const r = 2 + Math.random() * 7;
    ctx.fillStyle = `rgba(${104 + Math.floor(Math.random() * 38)}, 6, 9, ${0.65 + Math.random() * 0.3})`;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createWoodCrateTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9c7853';
  ctx.fillRect(0, 0, size, size);

  // Horizontal planks
  for (let y = 0; y < size; y += 32) {
    const tint = (Math.random() - 0.5) * 18;
    ctx.fillStyle = `rgb(${152 + tint}, ${116 + tint * 0.8}, ${80 + tint * 0.6})`;
    ctx.fillRect(0, y, size, 30);
    ctx.fillStyle = 'rgba(54, 36, 20, 0.45)';
    ctx.fillRect(0, y + 30, size, 2);
  }

  // Diagonal brace and frame
  ctx.strokeStyle = '#7b5b3a';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);
  ctx.beginPath();
  ctx.moveTo(22, 22);
  ctx.lineTo(size - 22, size - 22);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(18, 22, 26, 0.48)');
  g.addColorStop(0.55, 'rgba(18, 22, 26, 0.18)');
  g.addColorStop(1, 'rgba(18, 22, 26, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
