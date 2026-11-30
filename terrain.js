import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// World units: one level-0 cell = 1 unit. Level L rasters have 2^L cells per unit.
export const width = 128;
export const rows = 143;
export const MAX_LEVEL = 3;
export const bounds = { west: 67.8, east: 97.6, north: 37.2, south: 6.4 };

// IGBP land-cover classes (index = value stored in the red channel of public/india/*.png).
export const biomes = [
  null,
  { name: 'Evergreen needleleaf forest', color: '#2e8b57' },
  { name: 'Evergreen broadleaf forest', color: '#1f7f4f' },
  { name: 'Deciduous needleleaf forest', color: '#4f9d5a' },
  { name: 'Deciduous broadleaf forest', color: '#3f9a55' },
  { name: 'Mixed forest', color: '#348f5e' },
  { name: 'Closed shrubland', color: '#c07a45' },
  { name: 'Open shrubland', color: '#d9a05b' },
  { name: 'Woody savanna', color: '#8fb04e' },
  { name: 'Savanna', color: '#bdb24f' },
  { name: 'Grassland', color: '#a8c85c' },
  { name: 'Permanent wetland', color: '#2fa6a0' },
  { name: 'Cropland', color: '#ff8a1f' },
  { name: 'Built-up', color: '#ff4d5e' },
  { name: 'Cropland / natural mosaic', color: '#f5a836' },
  { name: 'Snow & ice', color: '#f2f6fb' },
  { name: 'Barren ground', color: '#e9cf9f' },
  null, // open water: not drawn
  { name: 'Unclassified land', color: '#d39a6a' },
];

export const groups = [
  { name: 'Forest', ids: [1, 2, 3, 4, 5] },
  { name: 'Shrubland', ids: [6, 7] },
  { name: 'Savanna & grassland', ids: [8, 9, 10] },
  { name: 'Cropland', ids: [12, 14] },
  { name: 'Wetland', ids: [11] },
  { name: 'Built-up', ids: [13] },
  { name: 'Barren ground', ids: [16, 18] },
  { name: 'Snow & ice', ids: [15] },
].map(g => ({ ...g, color: biomes[g.ids[0]].color, mask: g.ids.reduce((m, id) => m | (1 << id), 0) }));

const palette = Array.from({ length: 20 }, (_, i) => new THREE.Color(biomes[i]?.color ?? '#000000'));
const drawable = biomes.map(Boolean);

// Column geometry (in cell units). Tiles share the same top height in both tiers.
const TOP = 0.82;
function columnTop(elevation, scale) {
  const steps = Math.round(Math.sqrt(elevation) * 1.2) * 0.2;
  // Exaggerate high terrain in coarse rasters so ranges read at country scale.
  const relief = 7 * (elevation / 255) ** 1.25 / (scale * scale);
  return TOP + steps + relief;
}

// Uniforms shared by every voxel layer; main.js animates these.
export const shared = {
  uTime: { value: 0 },
  uViewport: { value: new THREE.Vector2(1, 1) },
  uDetailRadius: { value: 0 },
  uHover: { value: new THREE.Vector2(1e5, 1e5) },
  uHoverAmt: { value: 0 },
  uHoverScale: { value: 0.65 },
  uHoverLift: { value: 2.3 },
  uSel: { value: new THREE.Vector2(1e5, 1e5) },
  uSelAmt: { value: 0 },
  uRipple: { value: new THREE.Vector4(0, 0, -100, 0) },
  uFocusMask: { value: 0 },
  uFocusAmt: { value: 0 },
  uPalette: { value: palette },
};

const VERT_HEAD = /* glsl */`
attribute vec4 aInst;   // world x, world z, column extra height (cells), cover + relief
attribute float aElevation;
uniform float uTime, uCell, uHoverAmt, uSelAmt, uAppear, uAppearR, uFocusAmt;
uniform float uHoverScale, uHoverLift;
uniform vec2 uHover, uSel, uAppearC;
uniform vec4 uRipple;
uniform vec3 uPalette[20];
uniform int uFocusMask;
varying vec3 vTint;
varying float vGlow;
varying float vAO;
varying float vDim;
`;

const VERT_BODY = /* glsl */`
vec3 transformed = position;
int cover = int(aInst.w);
float relief = fract(aInst.w) - 0.5;
float extra = aInst.z;
float upper = step(0.41, position.y);
transformed.y += extra * upper;
vAO = mix(0.74, 1.0, smoothstep(0.0, 0.82 + extra, transformed.y));
#ifdef DETAIL
  vTint = uPalette[cover] * (1.0 + relief * 0.45);
#else
  vTint = uPalette[cover] * (1.0 + relief);
#endif
// Elevation is stored in 32 m steps. Keep the land-cover hue as the base.
float lowlands = smoothstep(6.0, 10.0, aElevation);
float hills = smoothstep(27.0, 35.0, aElevation);
float mountains = smoothstep(72.0, 84.0, aElevation);
float highPeaks = smoothstep(145.0, 165.0, aElevation);
vTint *= 0.64 + 0.25 * lowlands + 0.23 * hills;
vTint = mix(vTint, vec3(0.76, 0.64, 0.49), 0.22 * mountains);
vTint = mix(vTint, vec3(0.9, 0.92, 0.96), 0.28 * highPeaks);

// Hover: a soft bump that follows the (animated) hover point, plus a gentle ring around it.
vec2 dc = (aInst.xy - uHover) / uCell;
float d2 = dot(dc, dc);
float hc = exp(-d2 * 2.2);
float ring = exp(-d2 / 7.0) * (1.0 - hc);
vec2 ds = (aInst.xy - uSel) / uCell;
float sc = exp(-dot(ds, ds) * 3.0) * uSelAmt;
float lift = uHoverAmt * (hc * uHoverLift + ring * 0.22) + sc * 0.4;

// Click ripple.
float rt = uTime - uRipple.z;
float rd = length(aInst.xy - uRipple.xy) / uCell;
float waveOffset = rd - rt * 24.0;
float wave = exp(-waveOffset * waveOffset / 12.0) * exp(-rt * 1.8) * uRipple.w * step(0.0, rt);
lift += wave * 0.7;

// Initial map reveal, staggered from the view centre.
float delay = length(aInst.xy - uAppearC) / uAppearR * 0.3;
float a = clamp((uTime - uAppear - delay) / 0.45, 0.0, 1.0) - 1.0;
float grow = 1.0 + 2.70158 * a * a * a + 1.70158 * a * a;

transformed.xz *= (1.0 + uHoverScale * hc * uHoverAmt + 0.05 * sc) * mix(0.4, 1.0, clamp(grow, 0.0, 1.0));
transformed.y = transformed.y * grow + lift * upper;
transformed *= uCell;
transformed.xz += aInst.xy;

vDim = uFocusAmt * (1.0 - float((uFocusMask >> cover) & 1));
vGlow = hc * uHoverAmt + sc * 0.7 + wave * 0.6;
`;

const FRAG_HEAD = /* glsl */`
uniform vec2 uViewport;
uniform float uDetailRadius, uDetailSide;
varying vec3 vTint;
varying float vGlow;
varying float vAO;
varying float vDim;
`;

const FRAG_COLOR = /* glsl */`
#include <color_fragment>
if (uDetailSide != 0.0) {
  vec2 ndc = 2.0 * gl_FragCoord.xy / uViewport - 1.0;
  bool inside = length(ndc) < uDetailRadius;
  if (inside != (uDetailSide > 0.0)) discard;
}
vec3 tint = vTint * vAO;
float lum = dot(tint, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = mix(tint, vec3(lum) * 0.35, vDim * 0.85);
`;

const FRAG_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
totalEmissiveRadiance += (vTint * 0.5 + 0.1) * vGlow * (1.0 - vDim * 0.8);
`;

function makeMaterial(detail, cell) {
  const material = new THREE.MeshStandardMaterial({ roughness: detail ? 0.42 : 0.8, metalness: 0 });
  const local = {
    uCell: { value: cell },
    uAppear: { value: -100 },
    uAppearC: { value: new THREE.Vector2() },
    uAppearR: { value: 1 },
    uDetailSide: { value: 0 },
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, local);
    shader.vertexShader = (detail ? '#define DETAIL\n' : '') + VERT_HEAD +
      shader.vertexShader.replace('#include <begin_vertex>', VERT_BODY);
    shader.fragmentShader = FRAG_HEAD + shader.fragmentShader
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE);
  };
  material.customProgramCacheKey = () => (detail ? 'voxel-detail' : 'voxel-simple');
  material.userData.local = local;
  return material;
}

// Drop the tile undersides, which the camera never sees.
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
  const tile = new RoundedBoxGeometry(0.78, TOP, 0.78, 1, 0.14).translate(0, TOP / 2, 0);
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
    false: cull(new THREE.BoxGeometry(0.84, TOP, 0.84).translate(0, TOP / 2, 0), 0.001),
    true: detailGeometry(),
  };
  let current = null;
  let outgoing = null;
  let transitionStart = 0;

  // Land-cover share per group (from the finest raster) for the legend.
  const counts = new Float64Array(20);
  const fine = levels[MAX_LEVEL].data;
  for (let i = 0; i < fine.length; i += 4) counts[fine[i]]++;
  const land = counts.reduce((s, c, i) => s + (drawable[i] ? c : 0), 0);
  const shares = groups.map(g => g.ids.reduce((s, id) => s + counts[id], 0) / land);

  function allocate(layer, capacity) {
    const template = templates[layer.detail];
    const geometry = new THREE.InstancedBufferGeometry();
    // Own copies of the (small) template buffers so disposing a layer never frees another layer's buffers.
    geometry.setIndex(template.index.clone());
    for (const name of ['position', 'normal']) geometry.setAttribute(name, template.attributes[name].clone());
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    attr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aInst', attr);
    geometry.setAttribute('aElevation', new THREE.InstancedBufferAttribute(new Uint8Array(capacity), 1).setUsage(THREE.DynamicDrawUsage));
    geometry.instanceCount = 0;
    layer.mesh.geometry?.dispose();
    layer.mesh.geometry = geometry;
    layer.capacity = capacity;
  }

  function createLayer(level, detail) {
    const scale = 2 ** level;
    const material = makeMaterial(detail, 1 / scale);
    const mesh = new THREE.Mesh(undefined, material);
    mesh.frustumCulled = false;
    const layer = { level, detail, scale, maxTop: columnTop(255, scale), mesh, material, rect: null, capacity: 0 };
    allocate(layer, 4096);
    scene.add(mesh);
    return layer;
  }

  function fill(layer, rect) {
    const raster = levels[layer.level];
    const { data, width: W, height: H } = raster;
    const [left, right, top, bottom] = rect;
    const needed = (right - left) * (bottom - top);
    if (needed > layer.capacity) allocate(layer, Math.ceil(needed * 1.3));
    const { aInst: attr, aElevation } = layer.mesh.geometry.attributes;
    const out = attr.array;
    const s = layer.scale;
    let n = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = 4 * (y * W + x);
        const cover = data[i];
        if (!drawable[cover]) continue;
        const elevation = data[i + 1];
        const west = x > 0 && drawable[data[i - 4]] ? data[i - 3] : elevation;
        const south = y + 1 < H && drawable[data[i + 4 * W]] ? data[i + 4 * W + 1] : elevation;
        const relief = THREE.MathUtils.clamp((2 * elevation - west - south) / 96, -0.4, 0.38);
        const o = n * 4;
        out[o] = (x + 0.5) / s - width / 2;
        out[o + 1] = (y + 0.5) / s - rows / 2;
        out[o + 2] = columnTop(elevation, s) - TOP;
        out[o + 3] = cover + 0.5 + relief;
        aElevation.array[n] = elevation;
        n++;
      }
    }
    for (const attribute of [attr, aElevation]) {
      attribute.clearUpdateRanges();
      if (n > 0) attribute.addUpdateRange(0, n * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    layer.mesh.geometry.instanceCount = n;
    layer.rect = rect;
  }

  function disposeLayer(layer) {
    scene.remove(layer.mesh);
    layer.mesh.geometry.dispose();
    layer.material.dispose();
  }

  /**
   * view: { zoom, center, halfX, halfZ, time }
   * Picks the data level + geometry tier for the current zoom and (re)builds the visible window.
   * Returns true when a level/tier transition started.
   */
  function update(view) {
    if (outgoing) {
      const progress = Math.min(1, (view.time - transitionStart) / 0.32);
      const eased = progress * progress * (3 - 2 * progress);
      const inward = current.material.userData.local.uDetailSide.value < 0;
      shared.uDetailRadius.value = Math.SQRT2 * (inward ? 1 - eased : eased);
      if (progress === 1) {
        disposeLayer(outgoing);
        outgoing = null;
        current.material.userData.local.uDetailSide.value = 0;
      }
    }
    let level = Math.max(0, Math.min(MAX_LEVEL, Math.floor(Math.log2(view.zoom) + 1e-6)));
    let detail = view.zoom >= (current?.detail ? 2.8 : 3);
    let vis, rect;
    while (true) {
      const scale = 2 ** level;
      const raster = levels[level];
      vis = [
        Math.max(0, Math.floor((view.center.x - view.halfX + width / 2) * scale) - 2),
        Math.min(raster.width, Math.ceil((view.center.x + view.halfX + width / 2) * scale) + 2),
        Math.max(0, Math.floor((view.center.z - view.halfZ + rows / 2) * scale) - 2),
        Math.min(raster.height, Math.ceil((view.center.z + view.halfZ + rows / 2) * scale) + 7),
      ];
      const margin = 0.1;
      const mx = Math.ceil((vis[1] - vis[0]) * margin), mz = Math.ceil((vis[3] - vis[2]) * margin);
      rect = [Math.max(0, vis[0] - mx), Math.min(raster.width, vis[1] + mx),
        Math.max(0, vis[2] - mz), Math.min(raster.height, vis[3] + mz)];
      // Apply the same tile budget before and after rounding so zooming in never
      // briefly jumps to a fine raster and then drops back when rounding starts.
      const budget = current?.level === level ? 7200 : 6000;
      if ((rect[1] - rect[0]) * (rect[3] - rect[2]) <= budget) break;
      if (level === 0) {
        detail = false;
        break;
      }
      level--;
    }

    if (!outgoing && (!current || current.level !== level || current.detail !== detail)) {
      const previous = current;
      current = createLayer(level, detail);
      fill(current, rect);
      const local = current.material.userData.local;
      if (previous) {
        outgoing = previous;
        transitionStart = view.time;
        const inward = level < previous.level || (level === previous.level && !detail);
        shared.uDetailRadius.value = inward ? Math.SQRT2 : 0;
        local.uDetailSide.value = inward ? -1 : 1;
        outgoing.material.userData.local.uDetailSide.value = -local.uDetailSide.value;
      } else {
        local.uAppear.value = view.time;
        local.uAppearC.value.set(view.center.x, view.center.z);
        local.uAppearR.value = Math.max(view.halfX, view.halfZ) * 1.2;
      }
      return true;
    }
    const r = current.rect;
    if (current.level === level && current.detail === detail &&
        (vis[0] < r[0] || vis[1] > r[1] || vis[2] < r[2] || vis[3] > r[3])) fill(current, rect);
    return false;
  }

  function surfaceAt(ndc) {
    if (!outgoing) return current;
    const inside = ndc.length() < shared.uDetailRadius.value;
    return inside === (current.material.userData.local.uDetailSide.value > 0) ? current : outgoing;
  }

  /** Cell under a world-space ground position for the visible layer, or null for sea / outside. */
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

  return {
    update,
    cellAt,
    surfaceAt,
    shares,
    get scale() { return current ? current.scale : 1; },
    get detail() { return current ? current.detail : false; },
  };
}
