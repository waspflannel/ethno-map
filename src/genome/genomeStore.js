/**
 * Runtime loader & 2D PCA plane math for the real gnomAD HGDP+1KG v3.1.2 atlas.
 * Uses a spacious 480x320 2D canvas and monotonic edge expansion on PC1/PC2 so both
 * Sub-Saharan African and Out-of-Africa population structures read clearly without compression.
 * Matches src/terrain/shaders.js bit-for-bit.
 */
import * as THREE from 'three';
import { width, rows } from '../config/worldConfig.js';

// Spacious 2D Genetic Scatter Plane dimensions (mirrored identically in shaders.js)
export const PLANE_HALF_X = 240.0;
export const PLANE_HALF_Z = 160.0;

// Monotonic axis expansion curves (preserves 100% of real gnomAD ordering & cluster topology
// while trimming the empty Out-of-Africa void so Eurasia & Africa both fan out readably).
export function warpPcaNormalized(n0, n1, n2, n4, out = new THREE.Vector4()) {
  const w0 = Math.sign(n0) * Math.pow(Math.abs(n0), 2.2);
  const t1 = THREE.MathUtils.clamp((n1 + 1) * 0.5, 0, 1);
  const w1 = Math.pow(t1, 0.72) * 2 - 1;
  const t2 = THREE.MathUtils.clamp((n2 + 1) * 0.5, 0, 1);
  const w2 = Math.pow(t2, 1.32) * 2 - 1;
  const w4 = n4;
  return out.set(w0, w1, w2, w4);
}

// 4 selectable 2D PCA planes from real gnomAD HGDP+1KG v3.1.2 eigenvectors.
export const PCA_PLANES = {
  pc12: {
    id: 'pc12',
    label: 'PC1 × PC2',
    axisX: new THREE.Vector4(1, 0, 0, 0),
    axisZ: new THREE.Vector4(0, 1, 0, 0),
    xNeg: 'PC1− · Africa',
    xPos: 'PC1+ · Out-of-Africa',
    zNeg: 'PC2− · W. Eurasia',
    zPos: 'PC2+ · East Asia',
  },
  pc13: {
    id: 'pc13',
    label: 'PC1 × PC3',
    axisX: new THREE.Vector4(1, 0, 0, 0),
    axisZ: new THREE.Vector4(0, 0, 1, 0),
    xNeg: 'PC1− · Africa',
    xPos: 'PC1+ · Out-of-Africa',
    zNeg: 'PC3− · Americas',
    zPos: 'PC3+ · Eurasia / East Asia',
  },
  pc23: {
    id: 'pc23',
    label: 'PC2 × PC3',
    axisX: new THREE.Vector4(0, 1, 0, 0),
    axisZ: new THREE.Vector4(0, 0, 1, 0),
    xNeg: 'PC2− · W. Eurasia',
    xPos: 'PC2+ · East Asia',
    zNeg: 'PC3− · Americas',
    zPos: 'PC3+ · Eurasia / East Asia',
  },
  pc25: {
    id: 'pc25',
    label: 'PC2 × PC5',
    axisX: new THREE.Vector4(0, 1, 0, 0),
    axisZ: new THREE.Vector4(0, 0, 0, -1),
    xNeg: 'PC2− · W. Eurasia',
    xPos: 'PC2+ · East Asia',
    zNeg: 'PC5+ · South Asia / Oceania',
    zPos: 'PC5− · Europe / East Asia',
  },
};

const _warped = new THREE.Vector4();

async function loadRgbaPng(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Missing genome raster: ${url}`);
  const bitmap = await createImageBitmap(await res.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function makeDataTexture(imageData) {
  const tex = new THREE.DataTexture(
    new Uint8Array(imageData.data),
    imageData.width,
    imageData.height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Maps a raw 6-dim gnomAD PCA vector onto the spacious 2D plane (X, y, Z).
 * Matches src/terrain/shaders.js bit-for-bit.
 */
export function pcaToPlaneXYZ(pc, pcMin, pcMax, axisX, axisZ, y = 0, out = new THREE.Vector3()) {
  const n0 = ((pc[0] - pcMin[0]) / (pcMax[0] - pcMin[0])) * 2 - 1;
  const n1 = ((pc[1] - pcMin[1]) / (pcMax[1] - pcMin[1])) * 2 - 1;
  const n2 = ((pc[2] - pcMin[2]) / (pcMax[2] - pcMin[2])) * 2 - 1;
  const n4 = ((pc[4] - pcMin[4]) / (pcMax[4] - pcMin[4])) * 2 - 1;

  warpPcaNormalized(n0, n1, n2, n4, _warped);
  const xNorm = _warped.dot(axisX);
  const zNorm = _warped.dot(axisZ);

  out.set(xNorm * PLANE_HALF_X, y, zNorm * PLANE_HALF_Z);
  return out;
}

export async function loadGenomeAtlas() {
  const base = `${import.meta.env.BASE_URL}genome/`;
  const [atlas, img123, img456] = await Promise.all([
    fetch(`${base}genome_atlas.json`).then(r => {
      if (!r.ok) throw new Error('Missing genome_atlas.json');
      return r.json();
    }),
    loadRgbaPng(`${base}pca_123.png`),
    loadRgbaPng(`${base}pca_456.png`),
  ]);

  const pca123Tex = makeDataTexture(img123);
  const pca456Tex = makeDataTexture(img456);
  const data123 = img123.data;
  const data456 = img456.data;
  const gw = img123.width;
  const gh = img123.height;
  const { pcMin, pcMax } = atlas;

  function sampleAtWorldXZ(wx, wz) {
    const u = ((wx + width * 0.5) / width % 1 + 1) % 1;
    const v = THREE.MathUtils.clamp((wz + rows * 0.5) / rows, 0, 0.9999);
    const gx = Math.min(gw - 1, Math.floor(u * gw));
    const gy = Math.min(gh - 1, Math.floor(v * gh));
    const o = (gy * gw + gx) << 2;

    const pc = [
      pcMin[0] + (data123[o] / 255) * (pcMax[0] - pcMin[0]),
      pcMin[1] + (data123[o + 1] / 255) * (pcMax[1] - pcMin[1]),
      pcMin[2] + (data123[o + 2] / 255) * (pcMax[2] - pcMin[2]),
      pcMin[3] + (data456[o] / 255) * (pcMax[3] - pcMin[3]),
      pcMin[4] + (data456[o + 1] / 255) * (pcMax[4] - pcMin[4]),
      pcMin[5] + (data456[o + 2] / 255) * (pcMax[5] - pcMin[5]),
    ];
    const confidence = data123[o + 3] / 255;
    const spread = data456[o + 3] / 255;

    let nearest = null;
    let bestD2 = Infinity;
    for (let i = 0; i < atlas.populations.length; i++) {
      const p = atlas.populations[i];
      const d0 = p.pc[0] - pc[0];
      const d1 = p.pc[1] - pc[1];
      const d2 = p.pc[2] - pc[2];
      const dist2 = d0 * d0 + d1 * d1 + d2 * d2;
      if (dist2 < bestD2) {
        bestD2 = dist2;
        nearest = p;
      }
    }
    return { pc, confidence, spread, nearest };
  }

  return {
    atlas,
    pca123Tex,
    pca456Tex,
    sampleAtWorldXZ,
  };
}
