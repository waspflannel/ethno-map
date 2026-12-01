import * as THREE from 'three';
import asia from './asia.json';

// World units: one level-0 cell = 1 unit. Level L rasters have 2^L cells per unit.
export const { width, rows, maxLevel: MAX_LEVEL, bounds } = asia;
const REGION_BUDGET = 11000;
const DETAIL_BUDGET = 5200;
const WINDOW_MARGIN = 0.22;

// IGBP land-cover classes (index = value stored in the red channel of public/asia/*.png).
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

  // Gentle monochromatic tonal ramp across Plains -> Basins -> Plateaus -> Highlands
  const l0 = l * 0.84;
  const l1 = l * 0.94;
  const l2 = Math.max(l, THREE.MathUtils.lerp(l, 0.72, 0.16));
  const l3 = Math.max(l, THREE.MathUtils.lerp(l, 0.76, 0.28));
  let targetL = l0;
  targetL = THREE.MathUtils.lerp(targetL, l1, b1);
  targetL = THREE.MathUtils.lerp(targetL, l2, b2);
  targetL = THREE.MathUtils.lerp(targetL, l3, b3);

  let targetS = s * THREE.MathUtils.lerp(1.02, 1.03, b1);
  targetS = THREE.MathUtils.lerp(targetS, s * 1.0, b2);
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

// Precompute 20 covers × 256 elevations in linear RGB once so neither CPU fill nor GPU vertex shader runs HSL math.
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

// Harmonious 8-color dusk-cartographic palette used for subtle country identity dots in the tooltip & selection chip
export const COUNTRY_PALETTE = [
  '#ea8642', // warm terracotta-amber
  '#3ec496', // jade emerald
  '#e06388', // coral-rose
  '#9e7ef2', // twilight amethyst
  '#45b4d1', // cerulean teal
  '#deb549', // ochre gold
  '#cc64c7', // orchid plum
  '#8ec252', // spring moss
];

// Subtle graph-colored tonal variations for highland/alpine zones so adjacent mountain nations stay distinct
// while remaining completely cohesive with the dusk purple-rose-slate palette.
const ALPINE_COUNTRY_TINT = [
  [1.16, 0.97, 0.85], // warm rose-sandstone plum
  [0.84, 1.04, 1.18], // cool twilight indigo-slate
  [1.14, 1.08, 1.16], // bright frosted lilac
  [0.86, 0.82, 0.96], // deep dusk amethyst
  [1.08, 0.88, 1.10], // orchid-mauve
  [0.90, 1.10, 0.98], // misty alpine sage-slate
  [1.18, 0.93, 0.98], // sunset alpenglow rose
  [0.82, 0.95, 1.10], // crisp shadow cobalt-plum
];

const alpineWeightLut = new Float32Array(256);
for (let e = 0; e < 256; e++) {
  alpineWeightLut[e] = smoothstepJs(26, 88, e);
}

const drawable = biomes.map(Boolean);

const TOP = 0.82;
export const MAX_COUNTRIES = 64;

export function columnTop(elevation, scale) {
  const t = elevation / 255;
  // Balanced sculptural relief: bold highlands and peaks without noisy skyscraper walls
  const smoothRelief = 7.8 * Math.pow(t, 1.12) / Math.pow(scale, 0.42);
  const terraced = Math.round(smoothRelief * 3.5) / 3.5;
  return TOP + smoothRelief * 0.65 + terraced * 0.35;
}

// Precompute column extra heights and world-space tops per level and elevation.
const extraLut = Array.from({ length: MAX_LEVEL + 1 }, (_, level) => {
  const s = 2 ** level;
  const arr = new Float32Array(256);
  for (let e = 0; e < 256; e++) arr[e] = columnTop(e, s) - TOP;
  return arr;
});

const worldTopLut = Array.from({ length: MAX_LEVEL + 1 }, (_, level) => {
  const s = 2 ** level;
  const arr = new Float32Array(256);
  for (let e = 0; e < 256; e++) arr[e] = columnTop(e, s) / s;
  return arr;
});

export const shared = {
  uTime: { value: 0 },
  uHover: { value: new THREE.Vector2(1e5, 1e5) },
  uHoverAmt: { value: 0 },
  uHoverCore: { value: 1.65 },
  uHoverSpread: { value: 5.8 },
  uHoverScale: { value: 0.55 },
  uHoverLift: { value: 2.2 },
  uSel: { value: new THREE.Vector2(1e5, 1e5) },
  uSelAmt: { value: 0 },
  uSelLift: { value: 1.0 },
  uRipple: { value: new THREE.Vector4(0, 0, -100, 0) },
  uBorderSeam: { value: 1 },
  uFocusCountry: { value: 0 },
  uFocusAmt: { value: 0 },
  uLockedAmt: { value: 0 },
  uFocusCenter: { value: new THREE.Vector2(0, 0) },
  uPlateLift: { value: 1.6 },
  uCountryPush: { value: Array.from({ length: MAX_COUNTRIES }, () => new THREE.Vector2(0, 0)) },
};

// Ultra-lean vertex shader: pre-baked linear RGB + tectonic seams + rigid country repulsion push + isolated plate lift.
const VERT_HEAD = /* glsl */`
attribute vec3 aInst;   // world x, world z, column extra height (cells)
attribute vec3 aColor;  // precomputed linear RGB (hypsometric color + subtle hillshade)
attribute vec4 aBorder; // x: countryId, y: landFrontierMask(W,E,N,S), z: southPerim, w: borderFlag
uniform float uTime, uCell, uHoverAmt, uSelAmt, uSelLift, uAppear, uAppearR;
uniform float uHoverCore, uHoverSpread, uHoverScale, uHoverLift;
uniform float uTransMode, uTransDir, uTransTime, uTransRadius;
uniform float uBorderSeam, uHalfSize, uDetail;
uniform float uFocusCountry, uFocusAmt, uLockedAmt, uPlateLift;
uniform vec2 uHover, uSel, uAppearC, uTransCenter, uFocusCenter;
uniform vec2 uCountryPush[${MAX_COUNTRIES}];
uniform vec4 uRipple;
varying vec3 vTint;
varying float vCountryId;
varying float vGlow;
varying float vAO;
varying float vTopFace;
varying float vHeightFrac;
varying float vDistFromTop;
varying float vElevNorm;
varying float vSouthPerim;
varying vec2 vLocalXZ;
varying vec2 vWorldXZ;
varying vec3 vLocalNormal;
varying vec4 vLandEdges;

vec4 unpackMask4(float m) {
  float f = floor(m + 0.5);
  float w = mod(f, 2.0);
  float e = mod(floor(f * 0.5), 2.0);
  float n = mod(floor(f * 0.25), 2.0);
  float s = mod(floor(f * 0.125), 2.0);
  return vec4(w, e, n, s);
}
`;

const VERT_BODY = /* glsl */`
vec3 transformed = position;
float extra = aInst.z;
float upper = step(0.41, position.y);
transformed.y += extra * upper;

vLocalXZ = position.xz / uHalfSize;
vLocalNormal = normal;
vTopFace = smoothstep(0.45, 0.82, normal.y);
vHeightFrac = smoothstep(0.0, 0.82 + extra, transformed.y);
vDistFromTop = max(0.0, (0.82 + extra) - transformed.y);
vElevNorm = clamp(extra / mix(5.2, 3.2, uDetail), 0.0, 1.0);
float elevLift = smoothstep(0.0, 7.5, extra) * 0.10;
vAO = mix(0.56, 0.96, vHeightFrac) * mix(0.73, 1.07 + elevLift, vTopFace);
vTint = aColor;
vCountryId = aBorder.x;

vec4 landEdges = unpackMask4(aBorder.y);
vLandEdges = landEdges;
vSouthPerim = aBorder.z;

// Tectonic seam padding: asymmetrically retract only the faces touching a foreign country
if (uBorderSeam > 0.001 && aBorder.w > 0.5) {
  float singleTrim = mix(0.32, 0.275, uDetail) * uBorderSeam;
  float dualTrim = mix(0.22, 0.19, uDetail) * uBorderSeam;
  float bothX = landEdges.x * landEdges.y;
  float bothZ = landEdges.z * landEdges.w;
  float tX = mix(singleTrim, dualTrim, bothX);
  float tZ = mix(singleTrim, dualTrim, bothZ);
  float trimW = landEdges.x * tX;
  float trimE = landEdges.y * tX;
  float trimN = landEdges.z * tZ;
  float trimS = landEdges.w * tZ;
  float span = 2.0 * uHalfSize;
  float scaleX = max(0.42, 1.0 - (trimW + trimE) / span);
  float scaleZ = max(0.42, 1.0 - (trimN + trimS) / span);
  float shiftX = 0.5 * (trimW - trimE);
  float shiftZ = 0.5 * (trimN - trimS);
  transformed.x = transformed.x * scaleX + shiftX;
  transformed.z = transformed.z * scaleZ + shiftZ;
}

// Rigid per-country repulsion push + isolated country plate lift
int cidIdx = int(clamp(floor(vCountryId + 0.5), 0.0, ${MAX_COUNTRIES - 1}.0));
vec2 pushOffset = uCountryPush[cidIdx];
vec2 displacedXZ = aInst.xy + pushOffset;
vWorldXZ = displacedXZ;

float isFocusC = uFocusCountry > 0.5 ? (1.0 - step(0.4, abs(vCountryId - uFocusCountry))) : 0.0;
float focusWeight = isFocusC * uFocusAmt;
float otherWeight = (1.0 - isFocusC) * uFocusAmt;
float plateLift = focusWeight * uPlateLift * mix(1.0, 1.28, uLockedAmt);
// Slightly settle pushed-away neighboring relief so the isolated country stands proud
float otherCompress = mix(1.0, mix(0.76, 0.66, uLockedAmt), otherWeight);

// Localized cursor micro-lift (restrained on focused nation so relief stays clean)
float hero = 0.0;
float collar = 0.0;
if (uHoverAmt > 0.001) {
  vec2 dc = (displacedXZ - uHover) / uCell;
  float d2 = dot(dc, dc);
  hero = exp(-d2 / max(uHoverCore * uHoverCore, 0.05));
  float dome = exp(-d2 / max(uHoverSpread * uHoverSpread, 0.25));
  collar = dome * (1.0 - hero * 0.65);
}

float sc = 0.0;
if (uSelAmt > 0.001) {
  vec2 ds = (displacedXZ - uSel) / uCell;
  sc = exp(-dot(ds, ds) * 2.4) * uSelAmt;
}
float lift = uHoverAmt * (hero * uHoverLift + collar * uHoverLift * 0.36) + sc * uSelLift;

// Click ripple (skip math once expired)
float wave = 0.0;
float rt = uTime - uRipple.z;
if (rt >= 0.0 && rt < 3.0) {
  float rd = length(displacedXZ - uRipple.xy) / uCell;
  float waveOffset = rd - rt * 26.0;
  wave = exp(-waveOffset * waveOffset / 10.0) * exp(-rt * 1.9) * uRipple.w;
  lift += wave * 0.65;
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
  float normDist = clamp(length(displacedXZ - uTransCenter) / max(uTransRadius, 0.001), 0.0, 1.0);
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

float hoverExpand = (hero * uHoverScale + collar * uHoverScale * 0.24) * uHoverAmt;
transformed.xz *= (1.0 + hoverExpand + 0.07 * sc) * mix(0.42, 1.0, clamp(grow, 0.0, 1.0)) * transScaleXZ;
transformed.y = transformed.y * otherCompress * grow * transScaleY + (plateLift * upper + lift * (0.22 + 0.78 * upper)) * transScaleY;
transformed *= uCell;
transformed.xz += displacedXZ;

vGlow = (hero * 0.85 + collar * 0.24) * uHoverAmt + sc * 0.75 + wave * 0.65 + transShimmer;
`;

const FRAG_HEAD = /* glsl */`
uniform float uTime, uBorderSeam, uDetail;
uniform float uFocusCountry, uFocusAmt, uLockedAmt;
uniform vec2 uFocusCenter;
varying vec3 vTint;
varying float vCountryId;
varying float vGlow;
varying float vAO;
varying float vTopFace;
varying float vHeightFrac;
varying float vDistFromTop;
varying float vElevNorm;
varying float vSouthPerim;
varying vec2 vLocalXZ;
varying vec2 vWorldXZ;
varying vec3 vLocalNormal;
varying vec4 vLandEdges;
`;

const FRAG_COLOR = /* glsl */`
#include <color_fragment>
vec3 tint = vTint * vAO;

float isFocusC = uFocusCountry > 0.5 ? (1.0 - step(0.4, abs(vCountryId - uFocusCountry))) : 0.0;
float focusWeight = isFocusC * uFocusAmt;
float otherWeight = (1.0 - isFocusC) * uFocusAmt;

// Strongly isolate the focused country: gently boost its richness while dimming and cooling pushed-away neighbors
if (uFocusAmt > 0.002) {
  float lumOther = dot(tint, vec3(0.299, 0.587, 0.114));
  vec3 dimmedOther = mix(tint, vec3(lumOther) * vec3(0.76, 0.64, 0.88), 0.42) * mix(0.48, 0.36, uLockedAmt);
  tint = mix(tint, dimmedOther, otherWeight);
  tint *= mix(1.0, mix(1.10, 1.14, uLockedAmt), focusWeight);
}

// Camera-facing South front-face animated moving glow along the outer silhouette of the isolated country
float perimRim = 0.0;
float flowWave = 0.0;
float surfaceSheen = 0.0;
if (focusWeight > 0.002) {
  float frontFace = smoothstep(0.45, 0.85, vLocalNormal.z);
  float bandHeight = mix(2.2, 1.35, uDetail);
  float crestBand = smoothstep(bandHeight, 0.0, vDistFromTop) * smoothstep(0.0, 0.16, vHeightFrac);
  perimRim = vSouthPerim * frontFace * crestBand;

  vec2 rel = vWorldXZ - uFocusCenter;
  float ang = atan(rel.y, rel.x);
  // Flowing travelling energy wave sweeping across the camera-facing front rim
  float w1 = 0.5 + 0.5 * sin(rel.x * 0.24 - uTime * 3.2 + rel.y * 0.09);
  float w2 = 0.5 + 0.5 * sin(ang * 3.0 - uTime * 2.4);
  flowWave = pow(w1, 1.5) * 0.65 + pow(w2, 1.4) * 0.35;
  float sweep = 0.5 + 0.5 * sin((rel.x * 0.15 + rel.y * 0.10) - uTime * 2.2);
  surfaceSheen = pow(sweep, 3.2) * vTopFace * 0.10;
}

// Elevation-adaptive top-face obsidian ink seam + chamfer shadow along international frontiers
if (uBorderSeam > 0.002) {
  float highMask = smoothstep(0.08, 0.45, vElevNorm);
  float topMask = smoothstep(0.35, 0.82, vTopFace);
  float inkW = mix(mix(0.24, 0.46, highMask), mix(0.16, 0.30, highMask), uDetail);

  float dW = vLandEdges.x > 0.5 ? (vLocalXZ.x + 1.0) : 2.0;
  float dE = vLandEdges.y > 0.5 ? (1.0 - vLocalXZ.x) : 2.0;
  float dN = vLandEdges.z > 0.5 ? (vLocalXZ.y + 1.0) : 2.0;
  float dS = vLandEdges.w > 0.5 ? (1.0 - vLocalXZ.y) : 2.0;
  float edgeDist = min(min(dW, dE), min(dN, dS));

  float landTop = (1.0 - smoothstep(inkW * 0.40, inkW, edgeDist)) * topMask;
  float innerRim = smoothstep(inkW * 0.72, inkW * 1.10, edgeDist) * (1.0 - smoothstep(inkW * 1.10, inkW * 1.68, edgeDist)) * topMask;

  float landWall = max(
    max(vLandEdges.x * smoothstep(0.45, 0.90, -vLocalNormal.x),
        vLandEdges.y * smoothstep(0.45, 0.90,  vLocalNormal.x)),
    max(vLandEdges.z * smoothstep(0.45, 0.90, -vLocalNormal.z),
        vLandEdges.w * smoothstep(0.45, 0.90,  vLocalNormal.z))
  );
  float seamMask = (1.0 - min(1.0, focusWeight * perimRim * 1.4)) * uBorderSeam;
  vec3 obsidianInk = vec3(0.012, 0.005, 0.022);
  float inkStrength = mix(0.26, 0.92, highMask) * landTop * seamMask;
  tint = mix(tint, obsidianInk, inkStrength);
  tint *= 1.0 - landWall * mix(0.26, 0.42, highMask) * seamMask;
  tint += vec3(0.055, 0.042, 0.068) * innerRim * highMask * seamMask * (1.0 - otherWeight);
}

if (vGlow > 0.002) {
  float lum = dot(tint, vec3(0.299, 0.587, 0.114));
  float hov = min(vGlow, 1.0);
  vec3 richTint = mix(vec3(lum), tint, 1.0 + 0.22 * hov);
  tint = mix(tint, richTint * 1.06, hov);
}

if (focusWeight > 0.002 && perimRim > 0.002) {
  vec3 baseRim = mix(vec3(0.96, 0.56, 0.18), vec3(0.98, 0.48, 0.12), uLockedAmt);
  vec3 hotRim  = vec3(1.0, 0.84, 0.50);
  vec3 rimCol = mix(baseRim, hotRim, flowWave * 0.72);
  float rimBlend = clamp(focusWeight * perimRim * (0.58 + 0.30 * flowWave), 0.0, 0.88);
  tint = mix(tint, rimCol, rimBlend);
}

diffuseColor.rgb = tint;
`;

const FRAG_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
if (vGlow > 0.002) {
  vec3 glowCol = vTint * mix(0.09, 0.18, vTopFace);
  totalEmissiveRadiance += glowCol * min(vGlow, 1.10);
}
if (focusWeight > 0.002) {
  // Subtle travelling interior luminance + smooth camera-facing front rim glow
  vec3 auraTint = mix(vec3(1.0, 0.72, 0.38), vec3(1.0, 0.60, 0.20), uLockedAmt);
  totalEmissiveRadiance += mix(vTint, auraTint, 0.45) * surfaceSheen * focusWeight;
  if (perimRim > 0.002) {
    vec3 baseEm = mix(vec3(0.96, 0.54, 0.18), vec3(0.98, 0.46, 0.12), uLockedAmt);
    vec3 peakEm = vec3(1.0, 0.84, 0.50);
    vec3 emCol = mix(baseEm, peakEm, flowWave * 0.75);
    float emPower = mix(0.62, 0.82, uLockedAmt) * (0.55 + 0.65 * flowWave);
    totalEmissiveRadiance += emCol * perimRim * focusWeight * emPower;
  }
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
    uHalfSize: { value: detail ? 0.42 : 0.43 },
    uDetail: { value: detail ? 1.0 : 0.0 },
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
  material.customProgramCacheKey = () => (detail ? 'voxel-phong-detail-v12' : 'voxel-phong-simple-v12');
  material.userData.local = local;
  return material;
}

function cullBottom(geometry, y) {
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

/**
 * Custom 38-triangle chamfered top-bevel voxel prism (2.8× lighter than RoundedBoxGeometry's 106 tris).
 * Bottom ring sits at y=0 (open bottom), upper shoulder at y=TOP-0.095 (>0.41 so extra height stretches cleanly),
 * and top cap at y=TOP with crisp flat top normals and 45° beveled rim normals.
 */
function detailGeometry() {
  const H = 0.42;
  const C = 0.082;
  const A = H - C;
  const BH = 0.095;
  const BI = 0.082;
  const H2 = H - BI;
  const A2 = A - BI * 0.41421356;
  const y0 = 0;
  const y1 = TOP - BH; // 0.725 > 0.41
  const y2 = TOP;

  // 8-point chamfered footprint in CCW order around +Y
  const outer = [
    [ A,  H], [ H,  A], [ H, -A], [ A, -H],
    [-A, -H], [-H, -A], [-H,  A], [-A,  H],
  ];
  const inner = [
    [ A2,  H2], [ H2,  A2], [ H2, -A2], [ A2, -H2],
    [-A2, -H2], [-H2, -A2], [-H2,  A2], [-A2,  H2],
  ];
  const INV_SQRT2 = Math.SQRT1_2;
  const sideNormals = [
    [ INV_SQRT2, 0,  INV_SQRT2], // SE corner (0->1)
    [ 1,         0,  0        ], // E wall    (1->2)
    [ INV_SQRT2, 0, -INV_SQRT2], // NE corner (2->3)
    [ 0,         0, -1        ], // N wall    (3->4)
    [-INV_SQRT2, 0, -INV_SQRT2], // NW corner (4->5)
    [-1,         0,  0        ], // W wall    (5->6)
    [-INV_SQRT2, 0,  INV_SQRT2], // SW corner (6->7)
    [ 0,         0,  1        ], // S wall    (7->0)
  ];

  const positions = [];
  const normals = [];
  const indices = [];

  const pushVert = (x, y, z, nx, ny, nz) => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    return idx;
  };

  // 1) 8 vertical walls/corner chamfers (16 tris)
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) & 7;
    const [nx, ny, nz] = sideNormals[i];
    const [x0, z0] = outer[i];
    const [x1, z1] = outer[j];
    const b0 = pushVert(x0, y0, z0, nx, ny, nz);
    const b1 = pushVert(x1, y0, z1, nx, ny, nz);
    const u1 = pushVert(x1, y1, z1, nx, ny, nz);
    const u0 = pushVert(x0, y1, z0, nx, ny, nz);
    indices.push(b0, b1, u1, b0, u1, u0);
  }

  // 2) 8 top bevel quads angled ~45° upward (16 tris)
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) & 7;
    const [sx, , sz] = sideNormals[i];
    const nx = sx * INV_SQRT2;
    const ny = INV_SQRT2;
    const nz = sz * INV_SQRT2;
    const [ox0, oz0] = outer[i];
    const [ox1, oz1] = outer[j];
    const [ix0, iz0] = inner[i];
    const [ix1, iz1] = inner[j];
    const u0 = pushVert(ox0, y1, oz0, nx, ny, nz);
    const u1 = pushVert(ox1, y1, oz1, nx, ny, nz);
    const t1 = pushVert(ix1, y2, iz1, nx, ny, nz);
    const t0 = pushVert(ix0, y2, iz0, nx, ny, nz);
    indices.push(u0, u1, t1, u0, t1, t0);
  }

  // 3) Flat top octagon cap (6 tris) with strict (0, 1, 0) normal
  const capStart = positions.length / 3;
  for (let i = 0; i < 8; i++) {
    const [ix, iz] = inner[i];
    pushVert(ix, y2, iz, 0, 1, 0);
  }
  for (let i = 1; i < 7; i++) {
    indices.push(capStart, capStart + i, capStart + i + 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

async function loadLevel(level) {
  const response = await fetch(`${import.meta.env.BASE_URL}asia/${level}.png`);
  if (!response.ok) throw new Error(`Missing Asia terrain level ${level}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

async function loadCountries() {
  const response = await fetch(`${import.meta.env.BASE_URL}asia/countries.json`);
  if (!response.ok) throw new Error('Missing Asia countries metadata');
  return response.json();
}

export async function createTerrain(scene) {
  const [countriesData, ...levels] = await Promise.all([
    loadCountries(),
    ...Array.from({ length: MAX_LEVEL + 1 }, (_, level) => loadLevel(level)),
  ]);

  const countriesById = [];
  const countryIds = [];
  const countryColorIdx = new Uint8Array(256);
  for (const c of countriesData.countries) {
    countriesById[c.id] = {
      ...c,
      cx: 0,
      cz: 0,
      minX: Infinity,
      maxX: -Infinity,
      minZ: Infinity,
      maxZ: -Infinity,
      cellCount: 0,
    };
    countryColorIdx[c.id] = c.color & 7;
    countryIds.push(c.id);
  }

  // Compute each country's world-space centroid, bounding box, and shared-border outward normals from level 0
  const borderNormals = new Map();
  const borderEdges = [];
  {
    const r0 = levels[0];
    const { data, width: W, height: H } = r0;
    const halfW = width * 0.5;
    const halfR = rows * 0.5;
    const stride = W << 2;
    const addNormal = (a, b, dx, dz) => {
      const key = (a << 8) | b;
      let v = borderNormals.get(key);
      if (!v) {
        v = [0, 0];
        borderNormals.set(key, v);
      }
      v[0] += dx;
      v[1] += dz;
    };
    for (let y = 0; y < H; y++) {
      const wz = y + 0.5 - halfR;
      const rowOffset = y * W;
      for (let x = 0; x < W; x++) {
        const i = (rowOffset + x) << 2;
        if (!drawable[data[i]]) continue;
        const cid = data[i + 2];
        const entry = countriesById[cid];
        if (!entry) continue;
        const wx = x + 0.5 - halfW;
        entry.cx += wx;
        entry.cz += wz;
        entry.cellCount++;
        if (wx < entry.minX) entry.minX = wx;
        if (wx > entry.maxX) entry.maxX = wx;
        if (wz < entry.minZ) entry.minZ = wz;
        if (wz > entry.maxZ) entry.maxZ = wz;

        if (x + 1 < W && drawable[data[i + 4]]) {
          const eCid = data[i + 6];
          if (eCid > 0 && eCid !== cid) {
            addNormal(cid, eCid, 1, 0);
            addNormal(eCid, cid, -1, 0);
          }
        }
        if (y + 1 < H && drawable[data[i + stride]]) {
          const sCid = data[i + stride + 2];
          if (sCid > 0 && sCid !== cid) {
            addNormal(cid, sCid, 0, 1);
            addNormal(sCid, cid, 0, -1);
          }
        }
      }
    }
    for (const cid of countryIds) {
      const entry = countriesById[cid];
      if (entry.cellCount > 0) {
        entry.cx /= entry.cellCount;
        entry.cz /= entry.cellCount;
      } else {
        entry.minX = entry.maxX = entry.minZ = entry.maxZ = 0;
      }
    }
    for (const [key, v] of borderNormals) {
      const u = key >> 8;
      const w = key & 255;
      if (u >= w) continue;
      const len = Math.hypot(v[0], v[1]);
      if (len >= 0.5) {
        borderEdges.push({ u, v: w, nx: v[0] / len, nz: v[1] / len });
      }
    }
  }

  // Cached collision-free tectonic separation vectors (unit-base push per country) for any focused country
  const pushCache = new Map();
  function getPushDirections(focusId) {
    let cached = pushCache.get(focusId);
    if (cached) return cached;
    cached = new Float32Array(MAX_COUNTRIES * 2);
    const active = countriesById[focusId];
    if (!active || active.cellCount === 0) {
      pushCache.set(focusId, cached);
      return cached;
    }
    const distF = new Float32Array(MAX_COUNTRIES);
    for (let k = 0; k < countryIds.length; k++) {
      const cid = countryIds[k];
      if (cid === focusId) continue;
      const c = countriesById[cid];
      if (!c || c.cellCount === 0) continue;
      const dx = c.cx - active.cx;
      const dz = c.cz - active.cz;
      const d = Math.hypot(dx, dz);
      distF[cid] = d;
      let ux = d > 0.25 ? dx / d : Math.cos(cid * 2.39996);
      let uz = d > 0.25 ? dz / d : Math.sin(cid * 2.39996);
      const bv = borderNormals.get((focusId << 8) | cid);
      if (bv) {
        const bl = Math.hypot(bv[0], bv[1]);
        if (bl >= 1.5) {
          ux = bv[0] / bl;
          uz = bv[1] / bl;
        }
      }
      const mag = 0.92 + 0.16 * (1 - Math.exp(-d / 45));
      cached[cid * 2] = ux * mag;
      cached[cid * 2 + 1] = uz * mag;
    }

    for (let iter = 0; iter < 14; iter++) {
      for (let e = 0; e < borderEdges.length; e++) {
        const edge = borderEdges[e];
        const u = edge.u;
        const v = edge.v;
        const nx = edge.nx;
        const nz = edge.nz;
        const sep = (cached[v * 2] - cached[u * 2]) * nx + (cached[v * 2 + 1] - cached[u * 2 + 1]) * nz;
        if (u === focusId) {
          const need = 1.0 - sep;
          if (need > 0) {
            cached[v * 2] += nx * need;
            cached[v * 2 + 1] += nz * need;
          }
        } else if (v === focusId) {
          const need = 1.0 - sep;
          if (need > 0) {
            cached[u * 2] -= nx * need;
            cached[u * 2 + 1] -= nz * need;
          }
        } else {
          const need = 0.08 - sep;
          if (need > 0) {
            const wv = distF[v] >= distF[u] ? 0.85 : 0.15;
            const wu = 1.0 - wv;
            cached[v * 2] += nx * need * wv;
            cached[v * 2 + 1] += nz * need * wv;
            cached[u * 2] -= nx * need * wu;
            cached[u * 2 + 1] -= nz * need * wu;
          }
        }
      }
    }
    pushCache.set(focusId, cached);
    return cached;
  }

  const templates = {
    false: cullBottom(new THREE.BoxGeometry(0.86, TOP, 0.86).translate(0, TOP / 2, 0), 0.001),
    true: detailGeometry(),
  };

  function createInstancedGeometry(detail, capacity, dynamic) {
    const template = templates[detail];
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(template.index.clone());
    for (const name of ['position', 'normal']) geometry.setAttribute(name, template.attributes[name].clone());
    const usage = dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage;
    const instAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    instAttr.setUsage(usage);
    geometry.setAttribute('aInst', instAttr);
    const colAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    colAttr.setUsage(usage);
    geometry.setAttribute('aColor', colAttr);
    const borderAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    borderAttr.setUsage(usage);
    geometry.setAttribute('aBorder', borderAttr);
    geometry.instanceCount = 0;
    return geometry;
  }

  /**
   * Populate an InstancedBufferGeometry from raster rectangle [left, right, top, bottom].
   * Returns the number of drawable land instances written.
   */
  function fillGeometry(geometry, level, detail, left, right, top, bottom) {
    const raster = levels[level];
    const { data, width: W, height: H } = raster;
    const { aInst: instAttr, aColor: colAttr, aBorder: borderAttr } = geometry.attributes;
    const out = instAttr.array;
    const colOut = colAttr.array;
    const bOut = borderAttr.array;
    const s = 2 ** level;
    const invS = 1 / s;
    const halfW = width * 0.5;
    const halfR = rows * 0.5;
    const extras = extraLut[level];
    const reliefScale = detail ? 0.20 : 0.25;
    const stride = W << 2;
    let n = 0;

    for (let y = top; y < bottom; y++) {
      const rowOffset = y * W;
      const wz = (y + 0.5) * invS - halfR;
      const hasNorth = y > 0;
      const hasSouth = y + 1 < H;
      for (let x = left; x < right; x++) {
        const i = (rowOffset + x) << 2;
        const cover = data[i];
        if (!drawable[cover]) continue;
        const elevation = data[i + 1];
        const countryId = data[i + 2];
        const westDraw = x > 0 && drawable[data[i - 4]];
        const eastDraw = x + 1 < W && drawable[data[i + 4]];
        const northDraw = hasNorth && drawable[data[i - stride]];
        const southDraw = hasSouth && drawable[data[i + stride]];

        const westElev = westDraw ? data[i - 3] : elevation;
        const southElev = southDraw ? data[i + stride + 1] : elevation;
        let relief = (2 * elevation - westElev - southElev) * (1 / 82);
        if (relief < -0.44) relief = -0.44;
        else if (relief > 0.44) relief = 0.44;
        const shade = 1 + relief * reliefScale;

        let landMask = 0;
        let southPerim = 0;
        if (countryId > 0) {
          const wCid = westDraw ? data[i - 2] : 0;
          const eCid = eastDraw ? data[i + 6] : 0;
          const nCid = northDraw ? data[i - stride + 2] : 0;
          const sCid = southDraw ? data[i + stride + 2] : 0;

          if (westDraw && wCid > 0 && wCid !== countryId) landMask |= 1;
          if (eastDraw && eCid > 0 && eCid !== countryId) landMask |= 2;
          if (northDraw && nCid > 0 && nCid !== countryId) landMask |= 4;
          if (southDraw && sCid > 0 && sCid !== countryId) landMask |= 8;

          if (!southDraw || sCid !== countryId) {
            if (southDraw && sCid > 0 && sCid !== countryId) {
              southPerim = 1;
            } else if (!hasSouth) {
              southPerim = 1;
            } else {
              const hasS2 = y + 2 < H;
              const s2Same = hasS2 && drawable[data[i + (stride << 1)]] && data[i + (stride << 1) + 2] === countryId;
              const swSame = x > 0 && drawable[data[i + stride - 4]] && data[i + stride - 2] === countryId;
              const seSame = x + 1 < W && drawable[data[i + stride + 4]] && data[i + stride + 6] === countryId;
              if (!s2Same && !(swSame && seSame)) southPerim = 1;
            }
          }
        }

        const o = n * 3;
        out[o] = (x + 0.5) * invS - halfW;
        out[o + 1] = wz;
        out[o + 2] = extras[elevation];

        const lutIdx = ((cover << 8) + elevation) * 3;
        let cr = colorLutLin[lutIdx] * shade;
        let cg = colorLutLin[lutIdx + 1] * shade;
        let cb = colorLutLin[lutIdx + 2] * shade;
        if (countryId > 0 && elevation > 26) {
          const aw = alpineWeightLut[elevation];
          const at = ALPINE_COUNTRY_TINT[countryColorIdx[countryId]];
          cr *= 1 + (at[0] - 1) * aw;
          cg *= 1 + (at[1] - 1) * aw;
          cb *= 1 + (at[2] - 1) * aw;
        }
        colOut[o] = cr;
        colOut[o + 1] = cg;
        colOut[o + 2] = cb;

        const o4 = n * 4;
        bOut[o4] = countryId;
        bOut[o4 + 1] = landMask;
        bOut[o4 + 2] = southPerim;
        bOut[o4 + 3] = landMask > 0 ? 1 : 0;
        n++;
      }
    }

    instAttr.clearUpdateRanges();
    colAttr.clearUpdateRanges();
    borderAttr.clearUpdateRanges();
    if (n > 0) {
      instAttr.addUpdateRange(0, n * 3);
      colAttr.addUpdateRange(0, n * 3);
      borderAttr.addUpdateRange(0, n * 4);
      instAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      borderAttr.needsUpdate = true;
    }
    geometry.instanceCount = n;
    return n;
  }

  /**
   * Double-buffered single-draw-call layer per dynamic level:
   * - Level 0 uses a single static mesh covering all of Asia (never rewritten after startup).
   * - Levels 1–4 each own TWO pre-allocated InstancedBufferGeometry meshes (ping-pong A/B)
   *   sharing one material. Refilling swaps to the idle buffer so we NEVER overwrite an
   *   in-flight VBO, keeping draw calls at 1 per level and avoiding tile overdraw completely.
   */
  const levelInfos = levels.map((raster, level) => {
    const scale = 2 ** level;
    const detail = level >= 2;
    const material = makeMaterial(detail, 1 / scale);
    const staticFull = level === 0;
    const info = {
      level,
      scale,
      detail,
      maxTop: columnTop(255, scale),
      material,
      staticFull,
      slots: [],
      activeIdx: 0,
      rect: null,
    };

    if (staticFull) {
      let landCount = 0;
      const d0 = raster.data;
      for (let i = 0; i < d0.length; i += 4) {
        if (drawable[d0[i]]) landCount++;
      }
      const geometry = createInstancedGeometry(false, Math.max(1, landCount), false);
      fillGeometry(geometry, 0, false, 0, raster.width, 0, raster.height);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      info.slots.push({ mesh, geometry, capacity: Math.max(1, landCount) });
      info.rect = [0, raster.width, 0, raster.height];
    } else {
      // Pre-allocate above the 1.22× hysteresis ceiling so dragging/zooming never reallocates VBOs
      const initialCap = detail ? Math.ceil(DETAIL_BUDGET * 1.35) : Math.ceil(REGION_BUDGET * 1.35);
      for (let b = 0; b < 2; b++) {
        const geometry = createInstancedGeometry(detail, initialCap, true);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.visible = false;
        scene.add(mesh);
        info.slots.push({ mesh, geometry, capacity: initialCap });
      }
    }
    return info;
  });

  function setLevelVisibility(level, visible) {
    if (level < 0) return;
    const info = levelInfos[level];
    if (!visible) {
      for (let i = 0; i < info.slots.length; i++) info.slots[i].mesh.visible = false;
    } else {
      for (let i = 0; i < info.slots.length; i++) {
        info.slots[i].mesh.visible = i === info.activeIdx;
      }
    }
  }

  function refillLevel(info, rect) {
    const [left, right, top, bottom] = rect;
    const needed = (right - left) * (bottom - top);
    // Swap to the idle buffer (ping-pong) so we never stall on an in-flight GPU VBO
    const nextIdx = info.slots.length > 1 ? (info.activeIdx ^ 1) : 0;
    const prevSlot = info.slots[info.activeIdx];
    const nextSlot = info.slots[nextIdx];

    if (needed > nextSlot.capacity) {
      const nextCap = Math.ceil(needed * 1.2);
      const newGeo = createInstancedGeometry(info.detail, nextCap, true);
      nextSlot.mesh.geometry.dispose();
      nextSlot.mesh.geometry = newGeo;
      nextSlot.geometry = newGeo;
      nextSlot.capacity = nextCap;
    }

    fillGeometry(nextSlot.geometry, info.level, info.detail, left, right, top, bottom);
    const wasVisible = prevSlot.mesh.visible;
    prevSlot.mesh.visible = false;
    nextSlot.mesh.visible = wasVisible;
    info.activeIdx = nextIdx;
    info.rect = rect;
  }

  let currentLevel = -1;
  let outgoingLevel = -1;
  let transitionStart = 0;
  let transitionDuration = 0.28;

  function finishTransition() {
    if (outgoingLevel < 0) return;
    setLevelVisibility(outgoingLevel, false);
    const outLocal = levelInfos[outgoingLevel].material.userData.local;
    outLocal.uTransMode.value = 0;
    outLocal.uTransTime.value = 1;
    outgoingLevel = -1;
    if (currentLevel >= 0) {
      const local = levelInfos[currentLevel].material.userData.local;
      local.uTransMode.value = 0;
      local.uTransTime.value = 1;
    }
  }

  /**
   * Resolve the ideal LOD level with strong hysteresis on BOTH zoom and unclamped viewport cell count.
   * Evaluating unclamped dimensions guarantees dragging near map edges never triggers spurious LOD bounces.
   */
  function resolveLevel(zoom, halfX, halfZ, curLvl) {
    const logZ = Math.log2(zoom);
    let desired = curLvl < 0 ? 0 : curLvl;
    while (desired < MAX_LEVEL && logZ >= desired + 1.02) desired++;
    while (desired > 0 && logZ < desired - 0.16) desired--;

    let lvl = desired;
    const marginScale = 1 + 2 * WINDOW_MARGIN;
    while (lvl > 0) {
      const scale = 2 ** lvl;
      const visW = halfX * 2 * scale + 4;
      const visH = halfZ * 2 * scale + 8;
      const rectArea = (visW * marginScale) * (visH * marginScale);
      const baseBudget = lvl >= 2 ? DETAIL_BUDGET : REGION_BUDGET;
      // Upgrading requires fitting comfortably (0.92×); staying allows up to 1.22× before dropping down
      const limit = lvl === curLvl ? baseBudget * 1.22 : baseBudget * 0.92;
      if (rectArea <= limit) break;
      lvl--;
    }
    return lvl;
  }

  function computeRects(level, view) {
    const raster = levels[level];
    if (level === 0) {
      const full = [0, raster.width, 0, raster.height];
      return { vis: full, rect: full };
    }
    const scale = 2 ** level;
    const vis = [
      Math.max(0, Math.floor((view.center.x - view.halfX + width * 0.5) * scale) - 2),
      Math.min(raster.width, Math.ceil((view.center.x + view.halfX + width * 0.5) * scale) + 2),
      Math.max(0, Math.floor((view.center.z - view.halfZ + rows * 0.5) * scale) - 2),
      Math.min(raster.height, Math.ceil((view.center.z + view.halfZ + rows * 0.5) * scale) + 6),
    ];
    const mx = Math.ceil((vis[1] - vis[0]) * WINDOW_MARGIN);
    const mz = Math.ceil((vis[3] - vis[2]) * WINDOW_MARGIN);
    const rect = [
      Math.max(0, vis[0] - mx),
      Math.min(raster.width, vis[1] + mx),
      Math.max(0, vis[2] - mz),
      Math.min(raster.height, vis[3] + mz),
    ];
    return { vis, rect };
  }

  function rectNeedsFill(info, vis) {
    const r = info.rect;
    return !r || vis[0] < r[0] || vis[1] > r[1] || vis[2] < r[2] || vis[3] > r[3];
  }

  /**
   * view: { zoom, zoomGoal, center, focus, halfX, halfZ, time, forceBase, zooming }
   * Returns true if a transition is active.
   */
  function update(view) {
    let active = false;

    if (outgoingLevel >= 0) {
      const progress = Math.min(1, (view.time - transitionStart) / transitionDuration);
      levelInfos[currentLevel].material.userData.local.uTransTime.value = progress;
      levelInfos[outgoingLevel].material.userData.local.uTransTime.value = progress;
      if (progress >= 1) {
        finishTransition();
      } else {
        active = true;
      }
    }

    let targetLvl;
    if (view.forceBase) {
      targetLvl = 0;
    } else {
      targetLvl = resolveLevel(view.zoom, view.halfX, view.halfZ, currentLevel);

      // Avoid mid-flight intermediate fills when zooming rapidly past a tier toward zoomGoal
      if (currentLevel >= 0 && view.zooming && view.zoomGoal) {
        const ratio = view.zoom / view.zoomGoal;
        const goalLvl = resolveLevel(view.zoomGoal, view.halfX * ratio, view.halfZ * ratio, currentLevel);
        if (targetLvl !== currentLevel && targetLvl !== goalLvl) {
          const curInfo = levelInfos[currentLevel];
          if (curInfo.staticFull) return active;
          const { vis } = computeRects(currentLevel, view);
          if (!rectNeedsFill(curInfo, vis)) return active;
        }
      }
    }

    const { vis, rect } = computeRects(targetLvl, view);

    if (currentLevel !== targetLvl) {
      if (outgoingLevel >= 0 && outgoingLevel !== targetLvl) {
        finishTransition();
      } else if (outgoingLevel === targetLvl) {
        outgoingLevel = -1;
      }

      const previousLevel = currentLevel;
      currentLevel = targetLvl;
      const curInfo = levelInfos[currentLevel];
      if (!curInfo.staticFull && rectNeedsFill(curInfo, vis)) {
        refillLevel(curInfo, rect);
      }
      setLevelVisibility(currentLevel, true);

      const local = curInfo.material.userData.local;
      if (previousLevel >= 0 && previousLevel !== currentLevel) {
        outgoingLevel = previousLevel;
        setLevelVisibility(outgoingLevel, true);
        transitionStart = view.time;
        transitionDuration = view.forceBase ? 0.44 : 0.26;
        const dir = targetLvl < previousLevel ? -1 : 1;
        const fx = view.focus ? view.focus.x : view.center.x;
        const fz = view.focus ? view.focus.z : view.center.z;
        const radius = Math.hypot(view.halfX, view.halfZ) * 1.15;

        local.uTransMode.value = 1;
        local.uTransDir.value = dir;
        local.uTransTime.value = 0;
        local.uTransCenter.value.set(fx, fz);
        local.uTransRadius.value = radius;

        const outLocal = levelInfos[outgoingLevel].material.userData.local;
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

    const curInfo = levelInfos[currentLevel];
    if (!curInfo.staticFull && rectNeedsFill(curInfo, vis)) {
      refillLevel(curInfo, rect);
    }
    return active;
  }

  function surfaceAt() {
    return currentLevel >= 0 ? levelInfos[currentLevel] : null;
  }

  function buildCell(level, scale, x, y) {
    const raster = levels[level];
    const i = (y * raster.width + x) << 2;
    const cover = raster.data[i];
    if (!drawable[cover]) return null;
    const elevation = raster.data[i + 1];
    const countryId = raster.data[i + 2];
    const lon = bounds.west + (x + 0.5) * (bounds.east - bounds.west) / raster.width;
    return {
      level, scale, x, y, cover, elevation, countryId,
      key: `${level}:${x}:${y}`,
      cx: (x + 0.5) / scale - width * 0.5,
      cz: (y + 0.5) / scale - rows * 0.5,
      top: worldTopLut[level][elevation],
      lon: lon > 180 ? lon - 360 : lon,
      lat: bounds.north - (y + 0.5) * (bounds.north - bounds.south) / raster.height,
      cellDeg: (bounds.east - bounds.west) / raster.width,
    };
  }

  function cellAt(wx, wz, { level, scale }) {
    const raster = levels[level];
    const x = Math.floor((wx + width * 0.5) * scale);
    const y = Math.floor((wz + rows * 0.5) * scale);
    if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) return null;
    return buildCell(level, scale, x, y);
  }

  /**
   * Zero-allocation voxel raymarcher: reads typed arrays directly and skips duplicate grid cells,
   * only allocating a cell object once upon an actual hit.
   */
  const pickCandidates = [];
  function pickRay(origin, direction, selCountryId, activePlateLiftCells) {
    const surface = surfaceAt();
    if (!surface) return null;
    const { level, scale, maxTop } = surface;
    const raster = levels[level];
    const data = raster.data;
    const W = raster.width;
    const H = raster.height;
    const tops = worldTopLut[level];
    const halfW = width * 0.5;
    const halfR = rows * 0.5;
    const invScale = 1 / scale;

    const yTop = (maxTop + 3.5) * invScale;
    const sTop = (yTop - origin.y) / direction.y;
    const sBottom = (0 - origin.y) / direction.y;
    const horizontal = Math.hypot(direction.x, direction.z) * Math.abs(sBottom - sTop);
    const steps = Math.min(320, Math.ceil(horizontal * scale * 2.5) + 2);
    const ds = (sBottom - sTop) / steps;
    const pushes = shared.uCountryPush.value;

    const ox = origin.x, oy = origin.y, oz = origin.z;
    const dx = direction.x, dy = direction.y, dz = direction.z;

    if (selCountryId > 0) {
      const p = pushes[selCountryId];
      const px = p.x, pz = p.y;
      const liftWorld = activePlateLiftCells(selCountryId) * invScale;
      let lastX = -1, lastY = -1;
      for (let i = 0; i <= steps; i++) {
        const s = sTop + ds * i;
        const rx = ox + dx * s - px;
        const ry = oy + dy * s;
        const rz = oz + dz * s - pz;
        const gx = Math.floor((rx + halfW) * scale);
        const gy = Math.floor((rz + halfR) * scale);
        if (gx < 0 || gy < 0 || gx >= W || gy >= H) continue;
        if (gx === lastX && gy === lastY) {
          // Still check height because ry decreases along the ray
          const idx = (gy * W + gx) << 2;
          if (drawable[data[idx]] && data[idx + 2] === selCountryId && ry <= tops[data[idx + 1]] + liftWorld) {
            return buildCell(level, scale, gx, gy);
          }
          continue;
        }
        lastX = gx;
        lastY = gy;
        const idx = (gy * W + gx) << 2;
        if (drawable[data[idx]] && data[idx + 2] === selCountryId && ry <= tops[data[idx + 1]] + liftWorld) {
          return buildCell(level, scale, gx, gy);
        }
      }
      return null;
    }

    pickCandidates.length = 0;
    if (shared.uFocusAmt.value > 0.02) {
      const tx0 = ox + dx * sTop, tz0 = oz + dz * sTop;
      const tx1 = ox + dx * sBottom, tz1 = oz + dz * sBottom;
      const rMinX = Math.min(tx0, tx1) - 1.0;
      const rMaxX = Math.max(tx0, tx1) + 1.0;
      const rMinZ = Math.min(tz0, tz1) - 1.0;
      const rMaxZ = Math.max(tz0, tz1) + 1.0;
      for (let k = 0; k < countryIds.length; k++) {
        const cid = countryIds[k];
        const p = pushes[cid];
        if (p.x * p.x + p.y * p.y < 0.04) continue;
        const c = countriesById[cid];
        if (!c || c.cellCount === 0) continue;
        if (c.maxX + p.x < rMinX || c.minX + p.x > rMaxX || c.maxZ + p.y < rMinZ || c.minZ + p.y > rMaxZ) continue;
        pickCandidates.push(cid);
      }
    }

    const candLen = pickCandidates.length;
    for (let i = 0; i <= steps; i++) {
      const s = sTop + ds * i;
      const rx = ox + dx * s;
      const ry = oy + dy * s;
      const rz = oz + dz * s;

      const gx = Math.floor((rx + halfW) * scale);
      const gy = Math.floor((rz + halfR) * scale);
      if (gx >= 0 && gy >= 0 && gx < W && gy < H) {
        const idx = (gy * W + gx) << 2;
        if (drawable[data[idx]]) {
          const cid = data[idx + 2];
          const p = cid > 0 ? pushes[cid] : null;
          if (!p || p.x * p.x + p.y * p.y < 0.09) {
            const liftWorld = activePlateLiftCells(cid) * invScale;
            if (ry <= tops[data[idx + 1]] + liftWorld) {
              return buildCell(level, scale, gx, gy);
            }
          }
        }
      }

      for (let k = 0; k < candLen; k++) {
        const cid = pickCandidates[k];
        const p = pushes[cid];
        const sx = Math.floor((rx - p.x + halfW) * scale);
        const sy = Math.floor((rz - p.y + halfR) * scale);
        if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
        const idx = (sy * W + sx) << 2;
        if (drawable[data[idx]] && data[idx + 2] === cid && ry <= tops[data[idx + 1]]) {
          return buildCell(level, scale, sx, sy);
        }
      }
    }
    return null;
  }

  function prewarm(renderer, camera) {
    // Compile both box (level 0) and chamfered detail (level 2) shader programs once at startup
    const samples = [levelInfos[0].slots[0], levelInfos[2].slots[0]];
    const prev = samples.map(s => ({ vis: s.mesh.visible, count: s.geometry.instanceCount }));
    samples.forEach(s => {
      s.mesh.visible = true;
      if (s.geometry.instanceCount === 0) s.geometry.instanceCount = 1;
    });
    renderer.compile(scene, camera);
    samples.forEach((s, i) => {
      s.mesh.visible = prev[i].vis;
      s.geometry.instanceCount = prev[i].count;
    });
  }

  return {
    update,
    cellAt,
    pickRay,
    surfaceAt,
    prewarm,
    countriesById,
    countryIds,
    getPushDirections,
    get level() { return currentLevel >= 0 ? currentLevel : 0; },
    get scale() { return currentLevel >= 0 ? levelInfos[currentLevel].scale : 1; },
    get detail() { return currentLevel >= 0 ? levelInfos[currentLevel].detail : false; },
    get appear() {
      const l = levelInfos[0].material.userData.local;
      return { time: l.uAppear.value, center: l.uAppearC.value, radius: l.uAppearR.value };
    },
  };
}
