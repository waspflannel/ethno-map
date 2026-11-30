import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// World units: one level-0 cell = 1 unit. Level L rasters have 2^L cells per unit.
export const width = 128;
export const rows = 143;
export const MAX_LEVEL = 3;
export const bounds = { west: 67.8, east: 97.6, north: 37.2, south: 6.4 };

// IGBP land-cover classes (index = value stored in the red channel of public/india/*.png).
// Cohesive dusk orange-red-purple cartographic palette: each biome family owns a distinct hue lane
// so elevation shading stays tonal within the same biome instead of crossing into neighboring biomes.
export const biomes = [
  null,
  { name: 'Evergreen needleleaf forest', color: '#268f78' },
  { name: 'Evergreen broadleaf forest', color: '#34c496' },
  { name: 'Deciduous needleleaf forest', color: '#5ebf7c' },
  { name: 'Deciduous broadleaf forest', color: '#47ad6e' },
  { name: 'Mixed forest', color: '#349e77' },
  { name: 'Closed shrubland', color: '#9c2f6e' },
  { name: 'Open shrubland', color: '#c44382' },
  { name: 'Woody savanna', color: '#7a913b' },
  { name: 'Savanna', color: '#9fa84c' },
  { name: 'Grassland', color: '#86b04d' },
  { name: 'Permanent wetland', color: '#3c9ec4' },
  { name: 'Cropland', color: '#e06828' },
  { name: 'Built-up', color: '#d154d9' },
  { name: 'Cropland / natural mosaic', color: '#d98b34' },
  { name: 'Snow & ice', color: '#bfa3f2' },
  { name: 'Barren ground', color: '#b87c6e' },
  null, // open water: not drawn
  { name: 'Unclassified land', color: '#9e6c6a' },
];

export const elevationBands = [
  { id: 0, name: 'Plains', range: '0–160 m', min: 0, max: 5, sample: 2 },
  { id: 1, name: 'Basins', range: '160–450 m', min: 5, max: 14, sample: 9 },
  { id: 2, name: 'Plateaus', range: '450–1,000 m', min: 14, max: 31, sample: 22 },
  { id: 3, name: 'Highlands', range: '1,000–2,600 m', min: 31, max: 81, sample: 52 },
  { id: 4, name: 'Alpine', range: '2,600–4,800 m', min: 81, max: 150, sample: 112 },
  { id: 5, name: 'High Peaks', range: '4,800+ m', min: 150, max: 256, sample: 190 },
];

export function elevationBandFor(elevation) {
  for (let i = elevationBands.length - 1; i >= 0; i--) {
    if (elevation >= elevationBands[i].min) return elevationBands[i];
  }
  return elevationBands[0];
}

function rgbToHsl(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h, s, l) {
  h = ((h % 1) + 1) % 1;
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = t => {
    t = ((t % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue2rgb(h + 1 / 3), hue2rgb(h), hue2rgb(h - 1 / 3)];
}

const smoothstepJs = (e0, e1, x) => {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function computeHypsometricSrgb(hex, elevation) {
  const c = new THREE.Color(hex);
  const sr = Math.pow(c.r, 1 / 2.2), sg = Math.pow(c.g, 1 / 2.2), sb = Math.pow(c.b, 1 / 2.2);
  let [h, s, l] = rgbToHsl(sr, sg, sb);

  const b1 = smoothstepJs(4.6, 5.4, elevation);
  const b2 = smoothstepJs(13.5, 14.7, elevation);
  const b3 = smoothstepJs(30.0, 32.5, elevation);
  const b4 = smoothstepJs(79.0, 84.5, elevation);
  const b5 = smoothstepJs(146.0, 156.0, elevation);

  const targetH = 0.13;
  const dh = ((targetH - h + 0.5) % 1 + 1) % 1 - 0.5;
  const dir = Math.sign(dh || 1);
  const chromaMask = smoothstepJs(0.16, 0.36, s);

  // Subtle temperature shift (±4–6° max) so each biome keeps its unmistakable color identity across heights
  const hueShift = (-0.011 * (1 - b1) + 0.010 * b2 + 0.008 * b3) * dir * chromaMask;
  h = h + hueShift;

  // Tight monochromatic tonal ramp across Plains -> Basins -> Plateaus -> Highlands
  const l0 = l * 0.78;
  const l1 = l * 0.93;
  const l2 = Math.max(l, THREE.MathUtils.lerp(l, 0.72, 0.19));
  const l3 = Math.max(l, THREE.MathUtils.lerp(l, 0.77, 0.33));
  let targetL = l0;
  targetL = THREE.MathUtils.lerp(targetL, l1, b1);
  targetL = THREE.MathUtils.lerp(targetL, l2, b2);
  targetL = THREE.MathUtils.lerp(targetL, l3, b3);

  let targetS = s * THREE.MathUtils.lerp(1.03, 1.04, b1);
  targetS = THREE.MathUtils.lerp(targetS, s * 1.01, b2);
  targetS = THREE.MathUtils.lerp(targetS, s * 0.96, b3);
  targetS = THREE.MathUtils.clamp(targetS, 0, 1);

  let [rr, rg, rb] = hslToRgb(h, targetS, THREE.MathUtils.clamp(targetL, 0.20, 0.78));
  rr = THREE.MathUtils.lerp(rr, 0.54, 0.45 * b4);
  rg = THREE.MathUtils.lerp(rg, 0.34, 0.45 * b4);
  rb = THREE.MathUtils.lerp(rb, 0.74, 0.45 * b4);
  rr = THREE.MathUtils.lerp(rr, 0.76, 0.76 * b5);
  rg = THREE.MathUtils.lerp(rg, 0.62, 0.76 * b5);
  rb = THREE.MathUtils.lerp(rb, 0.93, 0.76 * b5);

  return [
    THREE.MathUtils.clamp(rr, 0, 1),
    THREE.MathUtils.clamp(rg, 0, 1),
    THREE.MathUtils.clamp(rb, 0, 1),
  ];
}

export function altitudeTintHex(hex, elevation) {
  const [rr, rg, rb] = computeHypsometricSrgb(hex, elevation);
  const toHex = v => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${toHex(rr)}${toHex(rg)}${toHex(rb)}`;
}

// Precompute 20 covers × 256 elevations in linear RGB once so neither CPU fill() nor GPU vertex shader runs HSL math!
const colorLutLin = new Float32Array(20 * 256 * 3);
for (let c = 0; c < biomes.length; c++) {
  if (!biomes[c]) continue;
  for (let e = 0; e < 256; e++) {
    const [sr, sg, sb] = computeHypsometricSrgb(biomes[c].color, e);
    const idx = (c * 256 + e) * 3;
    colorLutLin[idx] = Math.pow(sr, 2.2);
    colorLutLin[idx + 1] = Math.pow(sg, 2.2);
    colorLutLin[idx + 2] = Math.pow(sb, 2.2);
  }
}

const drawable = biomes.map(Boolean);

const TOP = 0.82;
function columnTop(elevation, scale) {
  const bandStep =
    (elevation >= 5 ? 0.48 : 0) +
    (elevation >= 14 ? 0.68 : 0) +
    (elevation >= 31 ? 1.05 : 0) +
    (elevation >= 81 ? 1.45 : 0) +
    (elevation >= 150 ? 1.85 : 0);
  const fineSteps = Math.round(Math.sqrt(elevation) * 1.35) * 0.22;
  const relief = 12.5 * (elevation / 255) ** 1.18 / Math.pow(scale, 1.35);
  return TOP + bandStep + fineSteps + relief;
}

// Precompute column extra heights per level (0..3) × elevation (0..255)
const extraLut = Array.from({ length: MAX_LEVEL + 1 }, (_, level) => {
  const s = 2 ** level;
  const arr = new Float32Array(256);
  for (let e = 0; e < 256; e++) arr[e] = columnTop(e, s) - TOP;
  return arr;
});

export const shared = {
  uTime: { value: 0 },
  uViewport: { value: new THREE.Vector2(1, 1) },
  uHover: { value: new THREE.Vector2(1e5, 1e5) },
  uHoverAmt: { value: 0 },
  uHoverCore: { value: 1.65 },
  uHoverSpread: { value: 5.8 },
  uHoverScale: { value: 0.85 },
  uHoverLift: { value: 7.2 },
  uSel: { value: new THREE.Vector2(1e5, 1e5) },
  uSelAmt: { value: 0 },
  uSelLift: { value: 1.4 },
  uRipple: { value: new THREE.Vector4(0, 0, -100, 0) },
};

// Ultra-lean vertex shader: zero HSL/pow math; reads pre-baked linear RGB directly from aColor!
const VERT_HEAD = /* glsl */`
attribute vec3 aInst;   // world x, world z, column extra height (cells)
attribute vec3 aColor;  // precomputed linear RGB (hypsometric color + subtle hillshade)
uniform float uTime, uCell, uHoverAmt, uSelAmt, uSelLift, uAppear, uAppearR;
uniform float uHoverCore, uHoverSpread, uHoverScale, uHoverLift;
uniform float uTransMode, uTransDir, uTransTime, uTransRadius;
uniform vec2 uHover, uSel, uAppearC, uTransCenter;
uniform vec4 uRipple;
varying vec3 vTint;
varying float vGlow;
varying float vAO;
varying float vTopFace;
`;

const VERT_BODY = /* glsl */`
vec3 transformed = position;
float extra = aInst.z;
float upper = step(0.41, position.y);
transformed.y += extra * upper;

vTopFace = smoothstep(0.45, 0.82, normal.y);
float heightFrac = smoothstep(0.0, 0.82 + extra, transformed.y);
float elevLift = smoothstep(0.0, 14.0, extra) * 0.10;
vAO = mix(0.48, 0.94, heightFrac) * mix(0.70, 1.08 + elevLift, vTopFace);
vTint = aColor;

// Amplified Hover: magnetic hero pop + sweeping neighborhood dome
float hero = 0.0;
float collar = 0.0;
if (uHoverAmt > 0.001) {
  vec2 dc = (aInst.xy - uHover) / uCell;
  float d2 = dot(dc, dc);
  hero = exp(-d2 / max(uHoverCore * uHoverCore, 0.05));
  float dome = exp(-d2 / max(uHoverSpread * uHoverSpread, 0.25));
  collar = dome * (1.0 - hero * 0.65);
}

float sc = 0.0;
if (uSelAmt > 0.001) {
  vec2 ds = (aInst.xy - uSel) / uCell;
  sc = exp(-dot(ds, ds) * 2.4) * uSelAmt;
}
float lift = uHoverAmt * (hero * uHoverLift + collar * uHoverLift * 0.42) + sc * uSelLift;

// Click ripple (skip math once expired)
float wave = 0.0;
float rt = uTime - uRipple.z;
if (rt >= 0.0 && rt < 3.0) {
  float rd = length(aInst.xy - uRipple.xy) / uCell;
  float waveOffset = rd - rt * 26.0;
  wave = exp(-waveOffset * waveOffset / 10.0) * exp(-rt * 1.9) * uRipple.w;
  lift += wave * 0.85;
}

// Initial map reveal (skip math once settled)
float grow = 1.0;
float appearElapsed = uTime - uAppear;
if (appearElapsed < 1.0) {
  float delay = length(aInst.xy - uAppearC) / max(uAppearR, 0.001) * 0.32;
  float a = clamp((appearElapsed - delay) / 0.48, 0.0, 1.0) - 1.0;
  grow = 1.0 + 2.4 * a * a * a + 1.4 * a * a;
}

// Smooth 3D Focal-Point Cascade for zoom LOD transitions
float transScaleXZ = 1.0;
float transScaleY = 1.0;
float transShimmer = 0.0;
if (uTransMode != 0.0) {
  float normDist = clamp(length(aInst.xy - uTransCenter) / max(uTransRadius, 0.001), 0.0, 1.0);
  float tDelay = uTransDir > 0.0 ? normDist * 0.34 : (1.0 - normDist) * 0.30;
  float p = clamp((uTransTime - tDelay) / 0.60, 0.0, 1.0);
  if (uTransMode < 0.0) {
    float outP = clamp(p / 0.50, 0.0, 1.0);
    float easeOut = outP * outP * (3.0 - 2.0 * outP);
    transScaleXZ = mix(1.0, 0.50, easeOut) * step(outP, 0.999);
    transScaleY = (1.0 - easeOut) * step(outP, 0.999);
  } else {
    float inP = clamp((p - 0.16) / 0.84, 0.0, 1.0);
    float inv = inP - 1.0;
    float pop = 1.0 + 1.55 * inv * inv * inv + 0.55 * inv * inv;
    float easeXZ = inP * inP * (3.0 - 2.0 * inP);
    transScaleXZ = mix(0.58, 1.0, easeXZ) * step(0.001, inP);
    transScaleY = max(0.0, pop) * step(0.001, inP);
    transShimmer = sin(inP * 3.14159265) * 0.20 * step(0.001, inP) * step(inP, 0.999);
  }
}

float hoverExpand = (hero * uHoverScale + collar * uHoverScale * 0.28) * uHoverAmt;
transformed.xz *= (1.0 + hoverExpand + 0.10 * sc) * mix(0.42, 1.0, clamp(grow, 0.0, 1.0)) * transScaleXZ;
transformed.y = transformed.y * grow * transScaleY + lift * (0.22 + 0.78 * upper) * transScaleY;
transformed *= uCell;
transformed.xz += aInst.xy;

vGlow = (hero * 1.05 + collar * 0.30) * uHoverAmt + sc * 0.85 + wave * 0.72 + transShimmer;
`;

const FRAG_HEAD = /* glsl */`
varying vec3 vTint;
varying float vGlow;
varying float vAO;
varying float vTopFace;
`;

const FRAG_COLOR = /* glsl */`
#include <color_fragment>
vec3 tint = vTint * vAO;
if (vGlow > 0.002) {
  float lum = dot(tint, vec3(0.299, 0.587, 0.114));
  float hov = min(vGlow, 1.0);
  vec3 richTint = mix(vec3(lum), tint, 1.0 + 0.24 * hov);
  tint = mix(tint, richTint * 1.07, hov);
}
diffuseColor.rgb = tint;
`;

const FRAG_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
if (vGlow > 0.002) {
  vec3 glowCol = vTint * mix(0.11, 0.21, vTopFace);
  totalEmissiveRadiance += glowCol * min(vGlow, 1.15);
}
`;

// MeshPhongMaterial gives rich 3-point sunset/amethyst shading & crisp bevel highlights at ~3.5× the GPU speed of PBR+PMREM!
function makeMaterial(detail, cell) {
  const material = new THREE.MeshPhongMaterial({
    shininess: detail ? 34 : 10,
    specular: new THREE.Color(detail ? '#3c2544' : '#1f1426'),
  });
  const local = {
    uCell: { value: cell },
    uAppear: { value: -100 },
    uAppearC: { value: new THREE.Vector2() },
    uAppearR: { value: 1 },
    uTransMode: { value: 0 },
    uTransDir: { value: 1 },
    uTransTime: { value: 1 },
    uTransCenter: { value: new THREE.Vector2() },
    uTransRadius: { value: 40 },
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, local);
    shader.vertexShader = VERT_HEAD +
      shader.vertexShader.replace('#include <begin_vertex>', VERT_BODY);
    shader.fragmentShader = FRAG_HEAD + shader.fragmentShader
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE);
  };
  material.customProgramCacheKey = () => (detail ? 'voxel-phong-detail-v5' : 'voxel-phong-simple-v5');
  material.userData.local = local;
  return material;
}

function cull(geometry, y) {
  const pos = geometry.attributes.position;
  const src = geometry.index.array;
  const kept = [];
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i], b = src[i + 1], c = src[i + 2];
    if (pos.getY(a) < y && pos.getY(b) < y && pos.getY(c) < y) continue;
    kept.push(a, b, c);
  }
  geometry.setIndex(kept);
  return geometry;
}

function detailGeometry() {
  const tile = new RoundedBoxGeometry(0.83, TOP, 0.83, 1, 0.13).translate(0, TOP / 2, 0);
  tile.deleteAttribute('uv');
  return cull(mergeVertices(tile), 0.001);
}

async function loadLevel(level) {
  const response = await fetch(import.meta.env.BASE_URL + 'india/' + level + '.png');
  if (!response.ok) throw new Error('Missing India terrain');
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export async function createTerrain(scene) {
  const levels = await Promise.all([0, 1, 2, 3].map(loadLevel));
  const templates = {
    false: cull(new THREE.BoxGeometry(0.86, TOP, 0.86).translate(0, TOP / 2, 0), 0.001),
    true: detailGeometry(),
  };

  let current = null;
  let outgoing = null;
  let transitionStart = 0;
  let transitionDuration = 0.30;

  function allocate(layer, capacity) {
    const template = templates[layer.detail];
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(template.index.clone());
    for (const name of ['position', 'normal']) geometry.setAttribute(name, template.attributes[name].clone());
    const instAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    instAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aInst', instAttr);
    const colAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aColor', colAttr);
    geometry.instanceCount = 0;
    layer.mesh.geometry?.dispose();
    layer.mesh.geometry = geometry;
    layer.capacity = capacity;
  }

  // One pooled layer per raster level: levels 0 & 1 use fast BoxGeometry (10 tris/voxel), levels 2 & 3 use crisp beveled RoundedBoxGeometry.
  function createPooledLayer(level, detail, initialCapacity) {
    const scale = 2 ** level;
    const material = makeMaterial(detail, 1 / scale);
    const mesh = new THREE.Mesh(undefined, material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    const layer = {
      level,
      detail,
      scale,
      maxTop: columnTop(255, scale),
      mesh,
      material,
      rect: null,
      capacity: 0,
      staticFull: level === 0,
    };
    allocate(layer, initialCapacity);
    scene.add(mesh);
    return layer;
  }

  function fill(layer, rect) {
    const raster = levels[layer.level];
    const { data, width: W, height: H } = raster;
    const [left, right, top, bottom] = rect;
    const needed = (right - left) * (bottom - top);
    if (needed > layer.capacity) allocate(layer, Math.ceil(needed * 1.2));
    const { aInst: instAttr, aColor: colAttr } = layer.mesh.geometry.attributes;
    const out = instAttr.array;
    const colOut = colAttr.array;
    const s = layer.scale;
    const invS = 1 / s;
    const halfW = width * 0.5;
    const halfR = rows * 0.5;
    const extras = extraLut[layer.level];
    const reliefScale = layer.detail ? 0.24 : 0.34;
    let n = 0;
    for (let y = top; y < bottom; y++) {
      const rowOffset = y * W;
      const wz = (y + 0.5) * invS - halfR;
      const hasSouth = y + 1 < H;
      for (let x = left; x < right; x++) {
        const i = (rowOffset + x) << 2;
        const cover = data[i];
        if (!drawable[cover]) continue;
        const elevation = data[i + 1];
        const west = x > 0 && drawable[data[i - 4]] ? data[i - 3] : elevation;
        const south = hasSouth && drawable[data[i + (W << 2)]] ? data[i + (W << 2) + 1] : elevation;
        let relief = (2 * elevation - west - south) * (1 / 72);
        if (relief < -0.55) relief = -0.55;
        else if (relief > 0.52) relief = 0.52;
        const shade = 1 + relief * reliefScale;

        const o = n * 3;
        out[o] = (x + 0.5) * invS - halfW;
        out[o + 1] = wz;
        out[o + 2] = extras[elevation];

        const lutIdx = ((cover << 8) + elevation) * 3;
        colOut[o] = colorLutLin[lutIdx] * shade;
        colOut[o + 1] = colorLutLin[lutIdx + 1] * shade;
        colOut[o + 2] = colorLutLin[lutIdx + 2] * shade;
        n++;
      }
    }
    instAttr.clearUpdateRanges();
    colAttr.clearUpdateRanges();
    if (n > 0) {
      instAttr.addUpdateRange(0, n * 3);
      colAttr.addUpdateRange(0, n * 3);
    }
    instAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    layer.mesh.geometry.instanceCount = n;
    layer.rect = rect;
  }

  // 4 clean pooled layers — one per zoom tier, zero mid-zoom allocation!
  const layers = [
    createPooledLayer(0, false, 10000), // full India (~6.6k land cells)
    createPooledLayer(1, false, 8000),  // Region (fast crisp boxes)
    createPooledLayer(2, true, 7500),   // District / Local (beveled tiles)
    createPooledLayer(3, true, 7500),   // Voxel close-up (beveled tiles)
  ];
  // Pre-populate Level 0 once forever — zero CPU work on Reset!
  fill(layers[0], [0, levels[0].width, 0, levels[0].height]);

  function finishTransition() {
    if (!outgoing) return;
    outgoing.mesh.visible = false;
    const outLocal = outgoing.material.userData.local;
    outLocal.uTransMode.value = 0;
    outLocal.uTransTime.value = 1;
    outgoing = null;
    if (current) {
      const local = current.material.userData.local;
      local.uTransMode.value = 0;
      local.uTransTime.value = 1;
    }
  }

  function pickLevel(zoom, curLvl) {
    const logZ = Math.log2(zoom);
    let lvl = curLvl;
    while (lvl < MAX_LEVEL && logZ >= lvl + 1.05) lvl++;
    while (lvl > 0 && logZ < lvl - 0.12) lvl--;
    return lvl;
  }

  function computeWindow(level, view) {
    let lvl = level;
    while (true) {
      const scale = 2 ** lvl;
      const raster = levels[lvl];
      const vis = [
        Math.max(0, Math.floor((view.center.x - view.halfX + width / 2) * scale) - 2),
        Math.min(raster.width, Math.ceil((view.center.x + view.halfX + width / 2) * scale) + 2),
        Math.max(0, Math.floor((view.center.z - view.halfZ + rows / 2) * scale) - 2),
        Math.min(raster.height, Math.ceil((view.center.z + view.halfZ + rows / 2) * scale) + 6),
      ];
      if (lvl === 0) {
        return { level: 0, vis: [0, raster.width, 0, raster.height], rect: [0, raster.width, 0, raster.height] };
      }
      // Lean 16% prefetch margin keeps triangle count ~2× lighter while avoiding pan thrashing
      const margin = 0.16;
      const mx = Math.ceil((vis[1] - vis[0]) * margin);
      const mz = Math.ceil((vis[3] - vis[2]) * margin);
      const rect = [
        Math.max(0, vis[0] - mx),
        Math.min(raster.width, vis[1] + mx),
        Math.max(0, vis[2] - mz),
        Math.min(raster.height, vis[3] + mz),
      ];
      // Strict GPU triangle budget: rounded levels stay light and snappy even during double-layer transitions
      const budget = lvl >= 2 ? 4800 : 6200;
      if ((rect[1] - rect[0]) * (rect[3] - rect[2]) <= budget) {
        return { level: lvl, vis, rect };
      }
      lvl--;
    }
  }

  /**
   * view: { zoom, zoomGoal, center, focus, halfX, halfZ, time, forceBase, zooming }
   */
  function update(view) {
    let active = false;
    if (outgoing) {
      const progress = Math.min(1, (view.time - transitionStart) / transitionDuration);
      current.material.userData.local.uTransTime.value = progress;
      outgoing.material.userData.local.uTransTime.value = progress;
      if (progress >= 1) {
        finishTransition();
      } else {
        active = true;
      }
    }

    let targetLvl;
    let vis, rect;

    if (view.forceBase) {
      targetLvl = 0;
      vis = layers[0].rect;
      rect = layers[0].rect;
    } else {
      const curLvl = current ? current.level : 0;
      const desired = pickLevel(view.zoom, curLvl);
      const win = computeWindow(desired, view);
      targetLvl = win.level;
      vis = win.vis;
      rect = win.rect;

      // Avoid mid-click intermediate fill() calls when a zoom button is still flying past an intermediate tier
      if (current && view.zooming && view.zoomGoal) {
        const goalLvl = pickLevel(view.zoomGoal, curLvl);
        if (targetLvl !== current.level && targetLvl !== goalLvl) {
          if (current.staticFull) return active;
          const cs = current.scale;
          const r = current.rect;
          if (
            r &&
            Math.floor((view.center.x - view.halfX + width / 2) * cs) >= r[0] &&
            Math.ceil((view.center.x + view.halfX + width / 2) * cs) <= r[1] &&
            Math.floor((view.center.z - view.halfZ + rows / 2) * cs) >= r[2] &&
            Math.ceil((view.center.z + view.halfZ + rows / 2) * cs) <= r[3]
          ) {
            return active;
          }
        }
      }
    }

    if (!current || current.level !== targetLvl) {
      const next = layers[targetLvl];
      if (outgoing && outgoing !== next) finishTransition();
      else if (outgoing === next) outgoing = null;

      const previous = current;
      current = next;
      if (!current.staticFull) {
        const r = current.rect;
        const needsFill = !r || vis[0] < r[0] || vis[1] > r[1] || vis[2] < r[2] || vis[3] > r[3];
        if (needsFill) fill(current, rect);
      }
      current.mesh.visible = true;

      const local = current.material.userData.local;
      if (previous && previous !== current) {
        outgoing = previous;
        outgoing.mesh.visible = true;
        transitionStart = view.time;
        transitionDuration = view.forceBase ? 0.44 : 0.28;
        const dir = targetLvl < previous.level ? -1 : 1;
        const fx = view.focus ? view.focus.x : view.center.x;
        const fz = view.focus ? view.focus.z : view.center.z;
        const radius = Math.hypot(view.halfX, view.halfZ) * 1.15;

        local.uTransMode.value = 1;
        local.uTransDir.value = dir;
        local.uTransTime.value = 0;
        local.uTransCenter.value.set(fx, fz);
        local.uTransRadius.value = radius;

        const outLocal = outgoing.material.userData.local;
        outLocal.uTransMode.value = -1;
        outLocal.uTransDir.value = dir;
        outLocal.uTransTime.value = 0;
        outLocal.uTransCenter.value.set(fx, fz);
        outLocal.uTransRadius.value = radius;
      } else {
        local.uTransMode.value = 0;
        local.uTransTime.value = 1;
        local.uAppear.value = view.time;
        local.uAppearC.value.set(view.center.x, view.center.z);
        local.uAppearR.value = Math.max(view.halfX, view.halfZ) * 1.25;
      }
      return true;
    }

    if (!current.staticFull) {
      const r = current.rect;
      if (!r || vis[0] < r[0] || vis[1] > r[1] || vis[2] < r[2] || vis[3] > r[3]) {
        fill(current, rect);
      }
    }
    return active;
  }

  function surfaceAt() {
    return current;
  }

  function cellAt(wx, wz, { level, scale }) {
    const raster = levels[level];
    const x = Math.floor((wx + width / 2) * scale);
    const y = Math.floor((wz + rows / 2) * scale);
    if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) return null;
    const i = 4 * (y * raster.width + x);
    const cover = raster.data[i];
    if (!drawable[cover]) return null;
    const elevation = raster.data[i + 1];
    return {
      level, scale, x, y, cover, elevation,
      key: level + ':' + x + ':' + y,
      cx: (x + 0.5) / scale - width / 2,
      cz: (y + 0.5) / scale - rows / 2,
      top: columnTop(elevation, scale) / scale,
      lon: bounds.west + (x + 0.5) * (bounds.east - bounds.west) / raster.width,
      lat: bounds.north - (y + 0.5) * (bounds.north - bounds.south) / raster.height,
      cellDeg: (bounds.east - bounds.west) / raster.width,
    };
  }

  function prewarm(renderer, camera) {
    const samples = [layers[0], layers[2]];
    const prev = samples.map(l => ({ vis: l.mesh.visible, count: l.mesh.geometry.instanceCount }));
    samples.forEach(l => {
      l.mesh.visible = true;
      if (l.mesh.geometry.instanceCount === 0) l.mesh.geometry.instanceCount = 1;
    });
    renderer.compile(scene, camera);
    samples.forEach((l, i) => {
      l.mesh.visible = prev[i].vis;
      l.mesh.geometry.instanceCount = prev[i].count;
    });
  }

  return {
    update,
    cellAt,
    surfaceAt,
    prewarm,
    get scale() { return current ? current.scale : 1; },
    get detail() { return current ? current.detail : false; },
  };
}
