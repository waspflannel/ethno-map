import * as THREE from 'three';
import world from '../../world.json';

// World units: one level-0 cell = 1 unit. Level L rasters have 2^L cells per unit.
export const { width, rows, maxLevel: MAX_LEVEL, bounds } = world;
export const MAX_COUNTRIES = 256;
export const TOP = 0.82;

const DEG2RAD = Math.PI / 180;
const mercY = lat => (1 - Math.asinh(Math.tan(Math.max(-85, Math.min(85, lat)) * DEG2RAD)) / Math.PI) * 0.5;
const invMercY = my => Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) / DEG2RAD;
const MERC_NORTH = mercY(bounds.north);
const MERC_SOUTH = mercY(bounds.south);
const MERC_SPAN = MERC_SOUTH - MERC_NORTH;

export function latFromWorldZ(wz) {
  const t = THREE.MathUtils.clamp(wz / rows + 0.5, 0, 1);
  return invMercY(MERC_NORTH + t * MERC_SPAN);
}

// IGBP land-cover classes (index = value stored in the red channel of public/world/*.png).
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

export const drawable = biomes.map(Boolean);

const ELEVATION_BANDS = [
  { name: 'Plains', min: 0 },
  { name: 'Basins', min: 5 },
  { name: 'Plateaus', min: 14 },
  { name: 'Highlands', min: 31 },
  { name: 'Alpine', min: 81 },
  { name: 'High Peaks', min: 150 },
];

export function elevationBandFor(elevation) {
  for (let i = ELEVATION_BANDS.length - 1; i >= 0; i--) {
    if (elevation >= ELEVATION_BANDS[i].min) return ELEVATION_BANDS[i];
  }
  return ELEVATION_BANDS[0];
}

// Harmonious 8-color dusk-cartographic palette for country identity indicators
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

// Graph-colored tonal tints for alpine elevations so neighboring highland nations stay distinct
export const ALPINE_COUNTRY_TINT = [
  [1.16, 0.97, 0.85],
  [0.84, 1.04, 1.18],
  [1.14, 1.08, 1.16],
  [0.86, 0.82, 0.96],
  [1.08, 0.88, 1.10],
  [0.90, 1.10, 0.98],
  [1.18, 0.93, 0.98],
  [0.82, 0.95, 1.10],
];

const smoothstep = (e0, e1, x) => {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function rgbToHsl(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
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

function computeHypsometricSrgb(hex, elevation) {
  const c = new THREE.Color(hex);
  const sr = Math.pow(c.r, 1 / 2.2);
  const sg = Math.pow(c.g, 1 / 2.2);
  const sb = Math.pow(c.b, 1 / 2.2);
  let [h, s, l] = rgbToHsl(sr, sg, sb);

  const b1 = smoothstep(4.6, 5.4, elevation);
  const b2 = smoothstep(13.5, 14.7, elevation);
  const b3 = smoothstep(30.0, 32.5, elevation);
  const b4 = smoothstep(79.0, 84.5, elevation);
  const b5 = smoothstep(146.0, 156.0, elevation);

  const dh = ((0.13 - h + 0.5) % 1 + 1) % 1 - 0.5;
  const dir = Math.sign(dh || 1);
  const chromaMask = smoothstep(0.16, 0.36, s);
  h += (-0.011 * (1 - b1) + 0.010 * b2 + 0.008 * b3) * dir * chromaMask;

  let targetL = l * 0.84;
  targetL = THREE.MathUtils.lerp(targetL, l * 0.94, b1);
  targetL = THREE.MathUtils.lerp(targetL, Math.max(l, THREE.MathUtils.lerp(l, 0.72, 0.16)), b2);
  targetL = THREE.MathUtils.lerp(targetL, Math.max(l, THREE.MathUtils.lerp(l, 0.76, 0.28)), b3);

  let targetS = s * THREE.MathUtils.lerp(1.02, 1.03, b1);
  targetS = THREE.MathUtils.lerp(targetS, s, b2);
  targetS = THREE.MathUtils.lerp(targetS, s * 0.96, b3);

  let [rr, rg, rb] = hslToRgb(
    h,
    THREE.MathUtils.clamp(targetS, 0, 1),
    THREE.MathUtils.clamp(targetL, 0.20, 0.78),
  );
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

// Precomputed linear RGB hypsometric LUT (20 covers × 256 elevations)
export const colorLutLin = new Float32Array(20 * 256 * 3);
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

export const alpineWeightLut = new Float32Array(256);
for (let e = 0; e < 256; e++) {
  alpineWeightLut[e] = smoothstep(26, 88, e);
}

export function columnTop(elevation, scale) {
  const t = elevation / 255;
  const smoothRelief = 7.8 * Math.pow(t, 1.12) / Math.pow(scale, 0.42);
  const terraced = Math.round(smoothRelief * 3.5) / 3.5;
  return TOP + smoothRelief * 0.65 + terraced * 0.35;
}

export const extraLut = Array.from({ length: MAX_LEVEL + 1 }, (_, level) => {
  const s = 2 ** level;
  const arr = new Float32Array(256);
  for (let e = 0; e < 256; e++) arr[e] = columnTop(e, s) - TOP;
  return arr;
});

export const worldTopLut = Array.from({ length: MAX_LEVEL + 1 }, (_, level) => {
  const s = 2 ** level;
  const arr = new Float32Array(256);
  for (let e = 0; e < 256; e++) arr[e] = columnTop(e, s) / s;
  return arr;
});
