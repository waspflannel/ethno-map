import * as THREE from 'three';
import { width, rows } from '../config/worldConfig.js';

function createPushDataTexture() {
  const data = new Uint8Array(width * rows * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 128;
    data[i + 1] = 128;
    data[i + 2] = 128;
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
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

function createDummyGenomeTexture() {
  const data = new Uint8Array([128, 128, 128, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const shared = {
  uTime: { value: 0 },
  uWorldW: { value: width },
  uWorldH: { value: rows },
  uHover: { value: new THREE.Vector2(1e5, 1e5) },
  uHoverAmt: { value: 0 },
  uHoverCore: { value: 1.65 },
  uHoverSpread: { value: 5.8 },
  uHoverScale: { value: 0.55 },
  uHoverLift: { value: 2.2 },
  uRipple: { value: new THREE.Vector4(0, 0, -100, 0) },
  uBorderSeam: { value: 1 },
  uFocusCountry: { value: 0 },
  uFocusAmt: { value: 0 },
  uLockedAmt: { value: 0 },
  uFocusCenter: { value: new THREE.Vector2(0, 0) },
  uPlateLift: { value: 1.6 },
  uPushPrev: { value: createPushDataTexture() },
  uPushCurr: { value: createPushDataTexture() },
  uPushPrevId: { value: 0 },
  uPushCurrId: { value: 0 },
  uPushWeightPrev: { value: 0 },
  uPushWeightCurr: { value: 0 },
  uEthnoMode: { value: 0 },
  uModeWave: { value: new THREE.Vector4(0, 0, -100, 120) },
  // Geography-to-Genome 2D Flat PCA Plane Morph uniforms (gnomAD HGDP+1KG v3.1.2)
  uGenomeMorph: { value: 0 },
  uGenomeAxisX: { value: new THREE.Vector4(1, 0, 0, 0) },
  uGenomeAxisZ: { value: new THREE.Vector4(0, 1, 0, 0) },
  uPca123: { value: createDummyGenomeTexture() },
  uPca456: { value: createDummyGenomeTexture() },
};

const VERT_HEAD = /* glsl */`
attribute vec4 aInst;   // world x, world z, column extra height (base cells), horizontal cell size (world units)
attribute vec3 aColor;  // precomputed linear RGB (hypsometric color + subtle hillshade)
attribute vec4 aBorder; // x: countryId, y: landFrontierMask(W,E,N,S), z: southPerim, w: borderFlag
uniform float uTime, uWorldW, uWorldH, uCell, uHoverAmt, uAppear, uAppearR;
uniform float uHoverCore, uHoverSpread, uHoverScale, uHoverLift;
uniform float uTransMode, uTransDir, uTransTime, uTransRadius;
uniform float uBorderSeam, uHalfSize, uDetail, uEthnoMode;
uniform float uFocusCountry, uFocusAmt, uLockedAmt, uPlateLift;
uniform float uPushPrevId, uPushCurrId, uPushWeightPrev, uPushWeightCurr;
uniform float uGenomeMorph;
uniform vec2 uHover, uAppearC, uTransCenter, uFocusCenter;
uniform sampler2D uPushPrev, uPushCurr, uPca123, uPca456;
uniform vec4 uRipple, uModeWave, uGenomeAxisX, uGenomeAxisZ;
varying vec3 vTint;
varying float vCountryId;
varying float vGlow;
varying float vAO;
varying float vTopFace;
varying float vHeightFrac;
varying float vDistFromTop;
varying float vElevNorm;
varying float vSouthPerim;
varying float vOverlap;
varying float vGenConf;
varying vec2 vLocalXZ;
varying vec2 vWorldXZ;
varying vec3 vLocalNormal;
varying vec4 vLandEdges;

vec3 hash32(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx) * 2.0 - 1.0;
}

vec4 unpackMask4(float m) {
  float f = floor(m + 0.5);
  float w = mod(f, 2.0);
  float e = mod(floor(f * 0.5), 2.0);
  float n = mod(floor(f * 0.25), 2.0);
  float s = mod(floor(f * 0.125), 2.0);
  return vec4(w, e, n, s);
}

vec2 wrapDeltaXZ(vec2 a, vec2 b) {
  vec2 d = a - b;
  d.x -= floor(d.x / uWorldW + 0.5) * uWorldW;
  return d;
}
`;

const VERT_BODY = /* glsl */`
vec3 transformed = position;
float gMorph = clamp(uGenomeMorph, 0.0, 1.0);
float mEaseGlobal = gMorph * gMorph * (3.0 - 2.0 * gMorph);
float extra = aInst.z * (1.0 - mEaseGlobal);
float cellSize = aInst.w;
float upper = step(0.41, position.y);
transformed.y += extra * upper;

vLocalXZ = position.xz / uHalfSize;
vLocalNormal = normal;
vTopFace = smoothstep(0.45, 0.82, normal.y);
vHeightFrac = smoothstep(0.0, 0.82 + extra, transformed.y);
vDistFromTop = max(0.0, (0.82 + extra) - transformed.y);
vElevNorm = clamp(extra / mix(5.2, 3.2, uDetail), 0.0, 1.0);
float elevLift = smoothstep(0.0, 7.5, extra) * 0.10;
vAO = mix(
  mix(0.56, 0.96, vHeightFrac) * mix(0.73, 1.07 + elevLift, vTopFace),
  mix(0.76, 1.08, vTopFace),
  mEaseGlobal
);
vTint = aColor;
vCountryId = aBorder.x;
vGenConf = 1.0;

vec4 landEdges = unpackMask4(aBorder.y);
vLandEdges = landEdges;
vSouthPerim = aBorder.z;
float borderBits = floor(aBorder.w + 0.5);
float hasBorder = mod(borderBits, 2.0);
vOverlap = step(1.5, borderBits);

// Tectonic seam padding: asymmetrically retract faces touching a foreign country or ethnic zone
float effBorderSeam = uBorderSeam * (1.0 - mEaseGlobal);
if (effBorderSeam > 0.001 && hasBorder > 0.5) {
  float singleTrim = mix(0.26, 0.23, uDetail) * effBorderSeam;
  float dualTrim = mix(0.18, 0.16, uDetail) * effBorderSeam;
  float tX = mix(singleTrim, dualTrim, landEdges.x * landEdges.y);
  float tZ = mix(singleTrim, dualTrim, landEdges.z * landEdges.w);
  float trimW = landEdges.x * tX;
  float trimE = landEdges.y * tX;
  float trimN = landEdges.z * tZ;
  float trimS = landEdges.w * tZ;
  float span = 2.0 * uHalfSize;
  transformed.x = transformed.x * max(0.54, 1.0 - (trimW + trimE) / span) + 0.5 * (trimW - trimE);
  transformed.z = transformed.z * max(0.54, 1.0 - (trimN + trimS) / span) + 0.5 * (trimN - trimS);
}

// Continuous harmonic parting field (collision-free across all countries + seamless ±180° wrap)
vec2 pushOffset = vec2(0.0);
if (uPushWeightPrev > 0.0005 || uPushWeightCurr > 0.0005) {
  vec2 pushUv = vec2((aInst.x + uWorldW * 0.5) / uWorldW, (aInst.y + uWorldH * 0.5) / uWorldH);
  if (uPushWeightPrev > 0.0005) {
    float isPrevC = uPushPrevId > 0.5 ? (1.0 - step(0.4, abs(vCountryId - uPushPrevId))) : 0.0;
    vec2 prevV = (texture2D(uPushPrev, pushUv).rg * 255.0 - 128.0) * (1.0 / 127.0);
    pushOffset += prevV * (1.0 - isPrevC) * uPushWeightPrev;
  }
  if (uPushWeightCurr > 0.0005) {
    float isCurrC = uPushCurrId > 0.5 ? (1.0 - step(0.4, abs(vCountryId - uPushCurrId))) : 0.0;
    vec2 currV = (texture2D(uPushCurr, pushUv).rg * 255.0 - 128.0) * (1.0 / 127.0);
    pushOffset += currV * (1.0 - isCurrC) * uPushWeightCurr;
  }
}
vec2 displacedXZ = aInst.xy + pushOffset;
vWorldXZ = displacedXZ;

float isFocusC = uFocusCountry > 0.5 ? (1.0 - step(0.4, abs(vCountryId - uFocusCountry))) : 0.0;
float focusWeight = isFocusC * uFocusAmt;
float otherWeight = (1.0 - isFocusC) * uFocusAmt;
float plateLift = focusWeight * uPlateLift * mix(1.0, 1.28, uLockedAmt);
float otherCompress = mix(1.0, mix(0.76, 0.66, uLockedAmt), otherWeight);

// Localized cursor micro-lift
float hero = 0.0;
float collar = 0.0;
if (uHoverAmt > 0.001) {
  vec2 dc = wrapDeltaXZ(displacedXZ, uHover) / uCell;
  float d2 = dot(dc, dc);
  hero = exp(-d2 / max(uHoverCore * uHoverCore, 0.05));
  float dome = exp(-d2 / max(uHoverSpread * uHoverSpread, 0.25));
  collar = dome * (1.0 - hero * 0.65);
}
float lift = uHoverAmt * (hero * uHoverLift + collar * uHoverLift * 0.36);

// Click ripple
float wave = 0.0;
float rt = uTime - uRipple.z;
if (rt >= 0.0 && rt < 3.0) {
  float rd = length(wrapDeltaXZ(displacedXZ, uRipple.xy)) / uCell;
  float waveOffset = rd - rt * 26.0;
  wave = exp(-waveOffset * waveOffset / 10.0) * exp(-rt * 1.9) * uRipple.w;
  lift += wave * 0.65;
}

// Mode & dataset-layer switch sweep pulse
float modePulse = 0.0;
float mt = uTime - uModeWave.z;
if (mt >= 0.0 && mt < 0.72) {
  float mNorm = clamp(length(wrapDeltaXZ(displacedXZ, uModeWave.xy)) / max(uModeWave.w, 1.0), 0.0, 1.0);
  float mDelay = mNorm * 0.24;
  float mp = clamp((mt - mDelay) / 0.34, 0.0, 1.0);
  if (mp > 0.0 && mp < 1.0) {
    modePulse = sin(mp * 3.14159265);
    lift += modePulse * 0.42;
  }
}

// Initial map reveal
float grow = 1.0;
float appearElapsed = uTime - uAppear;
if (appearElapsed < 1.0) {
  float delay = length(wrapDeltaXZ(aInst.xy, uAppearC)) / max(uAppearR, 0.001) * 0.32;
  float a = clamp((appearElapsed - delay) / 0.48, 0.0, 1.0) - 1.0;
  grow = 1.0 + 2.4 * a * a * a + 1.4 * a * a;
}

// Focal-point cascade for zoom LOD transitions
float transScaleXZ = 1.0;
float transScaleY = 1.0;
float transShimmer = 0.0;
if (uTransMode != 0.0) {
  float normDist = clamp(length(wrapDeltaXZ(displacedXZ, uTransCenter)) / max(uTransRadius, 0.001), 0.0, 1.0);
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

float hoverExpand = (hero * uHoverScale + collar * uHoverScale * 0.24) * uHoverAmt * (1.0 - mEaseGlobal);
vec3 flatHash = hash32(aInst.xy * 1.37 + vec2(17.3, 9.1));
// Low-profile deterministic micro-height layering (strictly < 0.6 world units) eliminates z-fighting
// while staying well below the foreground gnomAD population pins
float flatTileScaleY = 0.22 + (flatHash.y * 0.5 + 0.5) * 0.30;
float tileScaleXZ = mix(1.0, 0.58, mEaseGlobal);
transformed.xz *= (1.0 + hoverExpand) * mix(0.42, 1.0, clamp(grow, 0.0, 1.0)) * transScaleXZ * cellSize * tileScaleXZ;
transformed.y = (transformed.y * mix(otherCompress, flatTileScaleY, mEaseGlobal) * grow * transScaleY + (plateLift * upper + lift * (0.22 + 0.78 * upper)) * transScaleY * (1.0 - mEaseGlobal)) * uCell;
transformed.xz += mix(displacedXZ, aInst.xy, mEaseGlobal);

// Geography-to-Genome 2D Flat PCA Plane Morph (gnomAD HGDP+1KG v3.1.2 real PCA)
if (gMorph > 0.0005) {
  vec2 genomeUv = vec2(fract((aInst.x + uWorldW * 0.5) / uWorldW), clamp((aInst.y + uWorldH * 0.5) / uWorldH, 0.0, 1.0));
  vec4 p123 = texture2D(uPca123, genomeUv);
  vec4 p456 = texture2D(uPca456, genomeUv);
  vGenConf = p123.a;

  vec3 norm123 = p123.rgb * 2.0 - 1.0;
  float norm5 = p456.g * 2.0 - 1.0;

  // Monotonic edge expansion matching src/genome/genomeStore.js bit-for-bit
  float w0 = sign(norm123.r) * pow(max(abs(norm123.r), 1e-5), 2.2);
  float w1 = pow(clamp(p123.g, 0.0, 1.0), 0.72) * 2.0 - 1.0;
  float w2 = pow(clamp(p123.b, 0.0, 1.0), 1.32) * 2.0 - 1.0;
  vec4 pcs = vec4(w0, w1, w2, norm5);

  // Spacious 480x320 flat 2D PCA plane XZ coordinates
  vec2 genXZ = vec2(
    dot(pcs, uGenomeAxisX) * 240.0,
    dot(pcs, uGenomeAxisZ) * 160.0
  );

  // Tight, readable 2D dispersion scaled by real within-population PCA spread
  float spreadScale = mix(1.8, 5.2, p456.a);
  genXZ += flatHash.xz * vec2(spreadScale * 1.15, spreadScale * 0.95);

  // Smooth organic wave stagger + gentle mid-flight hop landing cleanly on y = 0
  float geoDistNorm = clamp(length(aInst.xy) / 215.0, 0.0, 1.0);
  float mLocal = clamp((gMorph * 1.18 - geoDistNorm * 0.18), 0.0, 1.0);
  float mEase = mLocal * mLocal * (3.0 - 2.0 * mLocal);
  float hopLift = sin(mEase * 3.14159265) * (9.0 + 7.0 * geoDistNorm);

  transformed.xz += (genXZ - aInst.xy) * mEase;
  transformed.y += hopLift;
}

vGlow = ((hero * 0.85 + collar * 0.24) * uHoverAmt + wave * 0.65 + transShimmer + modePulse * 0.26) * (1.0 - mEaseGlobal);
`;

const FRAG_HEAD = /* glsl */`
uniform float uTime, uWorldW, uBorderSeam, uDetail, uEthnoMode, uGenomeMorph;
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
varying float vOverlap;
varying float vGenConf;
varying vec2 vLocalXZ;
varying vec2 vWorldXZ;
varying vec3 vLocalNormal;
varying vec4 vLandEdges;

vec2 wrapDeltaXZ(vec2 a, vec2 b) {
  vec2 d = a - b;
  d.x -= floor(d.x / uWorldW + 0.5) * uWorldW;
  return d;
}
`;

const FRAG_COLOR = /* glsl */`
#include <color_fragment>
vec3 tint = vTint * vAO;

float isFocusC = uFocusCountry > 0.5 ? (1.0 - step(0.4, abs(vCountryId - uFocusCountry))) : 0.0;
float focusWeight = isFocusC * uFocusAmt;
float otherWeight = (1.0 - isFocusC) * uFocusAmt;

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

  vec2 rel = wrapDeltaXZ(vWorldXZ, uFocusCenter);
  float ang = atan(rel.y, rel.x);
  float w1 = 0.5 + 0.5 * sin(rel.x * 0.24 - uTime * 3.2 + rel.y * 0.09);
  float w2 = 0.5 + 0.5 * sin(ang * 3.0 - uTime * 2.4);
  flowWave = pow(w1, 1.5) * 0.65 + pow(w2, 1.4) * 0.35;
  float sweep = 0.5 + 0.5 * sin((rel.x * 0.15 + rel.y * 0.10) - uTime * 2.2);
  surfaceSheen = pow(sweep, 3.2) * vTopFace * 0.10;
}

// Elevation-adaptive top-face obsidian ink seam + chamfer shadow along international frontiers
float fragBorderSeam = uBorderSeam * (1.0 - smoothstep(0.02, 0.35, uGenomeMorph));
if (fragBorderSeam > 0.002) {
  float highMask = smoothstep(0.08, 0.45, vElevNorm);
  float topMask = smoothstep(0.35, 0.82, vTopFace);
  float inkW = mix(mix(0.24, 0.46, highMask), mix(0.16, 0.30, highMask), uDetail);

  float dW = vLandEdges.x > 0.5 ? (vLocalXZ.x + 1.0) : 2.0;
  float dE = vLandEdges.y > 0.5 ? (1.0 - vLocalXZ.x) : 2.0;
  float dN = vLandEdges.z > 0.5 ? (vLocalXZ.y + 1.0) : 2.0;
  float dS = vLandEdges.w > 0.5 ? (1.0 - vLocalXZ.y) : 2.0;
  float edgeDist = min(min(dW, dE), min(dN, dS));

  float landTop = (1.0 - smoothstep(inkW * 0.40, inkW, edgeDist)) * topMask;
  float innerRim = smoothstep(inkW * 0.72, inkW * 1.10, edgeDist)
    * (1.0 - smoothstep(inkW * 1.10, inkW * 1.68, edgeDist)) * topMask;

  float landWall = max(
    max(vLandEdges.x * smoothstep(0.45, 0.90, -vLocalNormal.x),
        vLandEdges.y * smoothstep(0.45, 0.90,  vLocalNormal.x)),
    max(vLandEdges.z * smoothstep(0.45, 0.90, -vLocalNormal.z),
        vLandEdges.w * smoothstep(0.45, 0.90,  vLocalNormal.z))
  );
  float seamMask = (1.0 - min(1.0, focusWeight * perimRim * 1.4)) * fragBorderSeam;
  vec3 obsidianInk = vec3(0.012, 0.005, 0.022);
  tint = mix(tint, obsidianInk, mix(0.26, 0.92, highMask) * landTop * seamMask);
  tint *= 1.0 - landWall * mix(0.26, 0.42, highMask) * seamMask;
  tint += vec3(0.055, 0.042, 0.068) * innerRim * highMask * seamMask * (1.0 - otherWeight);
}

// Subtle diagonal cartographic micro-hatch on multilingual / multi-group overlap zones
if (uEthnoMode > 0.5 && vOverlap > 0.5 && vTopFace > 0.45 && uGenomeMorph < 0.35) {
  float stripe = smoothstep(0.15, 0.55, sin((vLocalXZ.x + vLocalXZ.y) * 9.42478));
  tint *= mix(0.90, 1.11, stripe * vTopFace * (1.0 - uGenomeMorph * 2.5));
}

// Recede morphed voxel field gently into a refined cartographic mosaic substrate
// so foreground gnomAD reference pins and labels stand out cleanly
if (uGenomeMorph > 0.02) {
  float gm = smoothstep(0.02, 0.75, uGenomeMorph);
  float confBoost = mix(0.36, 0.66, smoothstep(0.08, 0.82, vGenConf));
  tint *= mix(1.0, confBoost, gm);
}

if (vGlow > 0.002) {
  tint *= 1.0 + min(vGlow, 1.1) * mix(0.07, 0.14, vTopFace);
}
if (perimRim > 0.002 && focusWeight > 0.002 && uGenomeMorph < 0.25) {
  vec3 warmRim = mix(vec3(0.95, 0.58, 0.24), vec3(1.0, 0.76, 0.42), flowWave);
  tint = mix(tint, warmRim, perimRim * focusWeight * mix(0.24, 0.34, uLockedAmt));
}

diffuseColor.rgb = tint;
`;

const FRAG_EMISSIVE = /* glsl */`
#include <emissivemap_fragment>
if (vGlow > 0.002) {
  vec3 glowCol = vTint * mix(0.09, 0.18, vTopFace);
  totalEmissiveRadiance += glowCol * min(vGlow, 1.10);
}
if (uGenomeMorph > 0.04) {
  float gmEm = smoothstep(0.04, 0.85, uGenomeMorph);
  totalEmissiveRadiance += vTint * mix(0.02, 0.08, smoothstep(0.15, 0.85, vGenConf)) * gmEm;
}
if (focusWeight > 0.002 && uGenomeMorph < 0.25) {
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

export function createVoxelMaterial(detail, cell) {
  const material = new THREE.MeshPhongMaterial({
    shininess: detail ? 34 : 10,
    specular: new THREE.Color(detail ? '#3c2544' : '#1f1426'),
  });
  const local = {
    uCell: { value: cell },
    uHalfSize: { value: detail ? 0.45 : 0.455 },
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
  material.customProgramCacheKey = () => (detail ? 'voxel-phong-detail-v23-genome2d' : 'voxel-phong-simple-v23-genome2d');
  material.userData.local = local;
  return material;
}
