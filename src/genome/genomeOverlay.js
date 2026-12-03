/**
 * Map-First 3D Genome Atlas Overlay (Modern + Ancient DNA):
 *   1. Pre-allocated GPU InstancedMesh pins supporting both Modern (304 populations)
 *      and Ancient (1,159 excavation cohorts) with zero per-frame allocations
 *   2. 5 volumetric 3D curved genetic connection arcs linking the hovered or selected
 *      cohort to its top 5 closest 25-D PCA genetic relatives across the globe
 *   3. Selection & connected-relative halos + clean collision-free DOM map labels
 *   4. Optional World-Map beacon when jumping from a cohort to Ethno-Map inspection
 */
import * as THREE from 'three';
import { width, worldTopLut } from '../config/worldConfig.js';

const MAX_ARCS = 5;
const ARC_SEGS = 36;
const ARC_RADIAL = 6;
const ARC_VERTS_PER_RING = ARC_RADIAL + 1;
const MAX_DOM_TAGS = 28; // Pool of reusable DOM tags (1 focus + 5 relatives + up to 22 nearby zoomed-in tags)

const _v3 = new THREE.Vector3();
const _v3b = new THREE.Vector3();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _ctrl = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _side = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
const _colA = new THREE.Color();
const _colB = new THREE.Color();
const _colMid = new THREE.Color(0xfff1dc);
const _colTmp = new THREE.Color();
const _ray = new THREE.Raycaster();

function wrapNear(x, refX) {
  return x + Math.round((refX - x) / width) * width;
}

function createArcTubeMesh() {
  const ringCount = ARC_SEGS + 1;
  const vertCount = ringCount * ARC_VERTS_PER_RING;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];

  for (let s = 0; s < ARC_SEGS; s++) {
    const row0 = s * ARC_VERTS_PER_RING;
    const row1 = (s + 1) * ARC_VERTS_PER_RING;
    for (let r = 0; r < ARC_RADIAL; r++) {
      const a = row0 + r;
      const b = row1 + r;
      const c = row1 + r + 1;
      const d = row0 + r + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 8;
  return { mesh, geo, mat, positions, colors };
}

function updateArcTube(arc, srcPos, dstPos, srcHex, dstHex, baseRadius, revealT) {
  const { positions, colors, geo } = arc;
  _colA.set(srcHex).lerp(_colMid, 0.22);
  _colB.set(dstHex).lerp(_colMid, 0.18);

  const dist = Math.hypot(dstPos.x - srcPos.x, dstPos.z - srcPos.z);
  const apexY = Math.max(srcPos.y, dstPos.y) + THREE.MathUtils.clamp(dist * 0.22, 6.0, 34.0);

  _p0.copy(srcPos);
  _p1.copy(dstPos);
  _ctrl.set((srcPos.x + dstPos.x) * 0.5, apexY, (srcPos.z + dstPos.z) * 0.5);

  const maxT = THREE.MathUtils.clamp(revealT, 0.02, 1.0);
  let ptr = 0;

  for (let s = 0; s <= ARC_SEGS; s++) {
    const u = s / ARC_SEGS;
    const t = u * maxT;
    const omt = 1 - t;

    _pt.set(
      omt * omt * _p0.x + 2 * omt * t * _ctrl.x + t * t * _p1.x,
      omt * omt * _p0.y + 2 * omt * t * _ctrl.y + t * t * _p1.y,
      omt * omt * _p0.z + 2 * omt * t * _ctrl.z + t * t * _p1.z,
    );

    _tan.set(
      2 * omt * (_ctrl.x - _p0.x) + 2 * t * (_p1.x - _ctrl.x),
      2 * omt * (_ctrl.y - _p0.y) + 2 * t * (_p1.y - _ctrl.y),
      2 * omt * (_ctrl.z - _p0.z) + 2 * t * (_p1.z - _ctrl.z),
    );
    if (_tan.lengthSq() < 1e-6) _tan.set(1, 0, 0);
    else _tan.normalize();

    _side.crossVectors(_tan, _up);
    if (_side.lengthSq() < 1e-5) _side.set(1, 0, 0);
    else _side.normalize();
    _binorm.crossVectors(_side, _tan).normalize();

    const taper = 0.52 + 0.48 * Math.sin(u * Math.PI);
    const rad = baseRadius * taper;

    const midGlow = Math.sin(t * Math.PI) * 0.45;
    _colTmp.copy(_colA).lerp(_colB, t).lerp(_colMid, midGlow);

    for (let r = 0; r <= ARC_RADIAL; r++) {
      const ang = (r / ARC_RADIAL) * Math.PI * 2;
      const ca = Math.cos(ang) * rad;
      const sa = Math.sin(ang) * rad;
      positions[ptr] = _pt.x + _side.x * ca + _binorm.x * sa;
      positions[ptr + 1] = _pt.y + _side.y * ca + _binorm.y * sa;
      positions[ptr + 2] = _pt.z + _side.z * ca + _binorm.z * sa;
      colors[ptr] = _colTmp.r;
      colors[ptr + 1] = _colTmp.g;
      colors[ptr + 2] = _colTmp.b;
      ptr += 3;
    }
  }

  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
}

function makeWorldMapBeacon() {
  const group = new THREE.Group();

  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(2.4, 3.3, 36).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0xffd2a6,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  outerRing.position.y = 4.2;
  outerRing.renderOrder = 10;

  const innerDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.05, 0.36, 24),
    new THREE.MeshBasicMaterial({
      color: 0xe06828,
      transparent: true,
      opacity: 0.96,
    }),
  );
  innerDisc.position.y = 4.35;
  innerDisc.renderOrder = 11;

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 4.2, 12),
    new THREE.MeshBasicMaterial({
      color: 0xffe4c4,
      transparent: true,
      opacity: 0.85,
    }),
  );
  stem.position.y = 2.1;
  stem.renderOrder = 10;

  group.add(outerRing, innerDisc, stem);
  group.visible = false;
  return { group, outerRing, innerDisc, stem };
}

export function createGenomeOverlay({ scene, genome, onSelectPopulation }) {
  const maxPins = Math.max(genome.atlas.modern.length, genome.atlas.ancient.length);

  // 1. Pre-allocated GPU InstancedMeshes for up to 1,159+ grounded 3D pins
  const stemGeo = new THREE.CylinderGeometry(0.12, 0.18, 1.0, 8);
  stemGeo.translate(0, 0.5, 0);
  const stemMat = new THREE.MeshBasicMaterial({
    color: 0xe9dcf4,
    transparent: true,
    opacity: 0,
  });
  const stemMesh = new THREE.InstancedMesh(stemGeo, stemMat, maxPins);
  stemMesh.frustumCulled = false;
  stemMesh.visible = false;
  stemMesh.renderOrder = 6;
  scene.add(stemMesh);

  const rimGeo = new THREE.CylinderGeometry(1.22, 1.28, 0.30, 18);
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0x12091c,
    transparent: true,
    opacity: 0,
  });
  const rimMesh = new THREE.InstancedMesh(rimGeo, rimMat, maxPins);
  rimMesh.frustumCulled = false;
  rimMesh.visible = false;
  rimMesh.renderOrder = 6;
  scene.add(rimMesh);

  const headGeo = new THREE.CylinderGeometry(0.92, 0.96, 0.42, 18);
  const headMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
  });
  const headMesh = new THREE.InstancedMesh(headGeo, headMat, maxPins);
  headMesh.frustumCulled = false;
  headMesh.visible = false;
  headMesh.renderOrder = 7;
  scene.add(headMesh);

  const hitGeo = new THREE.CylinderGeometry(2.4, 2.4, 4.2, 10);
  hitGeo.translate(0, 2.1, 0);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMesh = new THREE.InstancedMesh(hitGeo, hitMat, maxPins);
  hitMesh.frustumCulled = false;
  hitMesh.visible = false;
  scene.add(hitMesh);

  // 2. Focus Halo Ring + 5 Connected-Relative Rings
  const popHalo = new THREE.Mesh(
    new THREE.RingGeometry(1.55, 2.25, 36).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0xffc688,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  popHalo.visible = false;
  popHalo.renderOrder = 9;
  scene.add(popHalo);

  const relRingGeo = new THREE.RingGeometry(1.28, 1.72, 28).rotateX(-Math.PI / 2);
  const relRings = Array.from({ length: MAX_ARCS }, () => {
    const ring = new THREE.Mesh(
      relRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf7e6ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    ring.visible = false;
    ring.renderOrder = 8;
    scene.add(ring);
    return ring;
  });

  // 3. Pool of 5 Volumetric 3D Genetic Connection Arcs
  const arcPool = Array.from({ length: MAX_ARCS }, () => {
    const arc = createArcTubeMesh();
    scene.add(arc.mesh);
    return arc;
  });

  // 4. Geographic Beacon (shown only when locating a cohort in Ethno/Terrain mode)
  const worldBeacon = makeWorldMapBeacon();
  scene.add(worldBeacon.group);
  let locatedPop = null;

  // Reusable per-pin buffers sized to maxPins
  const pinHeadPos = Array.from({ length: maxPins }, () => new THREE.Vector3());
  const popBaseScales = new Float32Array(maxPins);
  const popSeeds = new Float32Array(maxPins);
  for (let i = 0; i < maxPins; i++) popSeeds[i] = (i * 0.6180339887) % 1;

  // 5. Pooled DOM Map Labels (#genome-labels) — only 28 DOM nodes even for 1,159 ancient cohorts!
  const labelLayer = document.querySelector('#genome-labels');
  const tagPool = [];
  let worldBeaconEl = null;

  if (labelLayer) {
    labelLayer.innerHTML = '';
    for (let i = 0; i < MAX_DOM_TAGS; i++) {
      const el = document.createElement('div');
      el.className = 'genome-pop-tag';
      el.style.visibility = 'hidden';
      labelLayer.appendChild(el);
      tagPool.push({ el, lastText: '' });
    }
    worldBeaconEl = document.createElement('div');
    worldBeaconEl.className = 'world-beacon-tag';
    worldBeaconEl.style.visibility = 'hidden';
    labelLayer.appendChild(worldBeaconEl);
  }

  let eraMode = 'modern';
  let populations = genome.getLayer('modern').populations;
  let popPriorityOrder = [];
  let hoveredPopIdx = -1;
  let selectedPopIdx = -1;
  let filterRegionIdx = -1;
  let lastTargetX = 0;
  let activeArcSourceKey = '';
  let arcReveal = 1;
  let switchReveal = 1;
  const connectedSet = new Map();

  function syncActiveLayer(nextEraMode) {
    eraMode = nextEraMode === 'ancient' ? 'ancient' : 'modern';
    populations = genome.getLayer(eraMode).populations;
    const count = populations.length;

    stemMesh.count = count;
    rimMesh.count = count;
    headMesh.count = count;
    hitMesh.count = count;

    const isAncient = eraMode === 'ancient';
    for (let i = 0; i < count; i++) {
      const p = populations[i];
      _colA.set(p.color);
      headMesh.setColorAt(i, _colA);
      // Sleeker pins in dense Ancient mode (1,159 sites) vs Modern (304 populations)
      popBaseScales[i] = isAncient
        ? 0.44 + Math.min(0.28, Math.log10(p.n + 1) * 0.16)
        : 0.60 + Math.min(0.36, Math.log10(p.n + 1) * 0.17);
    }
    if (headMesh.instanceColor) headMesh.instanceColor.needsUpdate = true;

    popPriorityOrder = populations.map((_, i) => i).sort((a, b) => populations[b].n - populations[a].n);
    hoveredPopIdx = -1;
    selectedPopIdx = -1;
    filterRegionIdx = -1;
    activeArcSourceKey = '';
    connectedSet.clear();
    switchReveal = 0.04;
  }

  syncActiveLayer('modern');

  function rebuildConnectedMap(focusIdx) {
    connectedSet.clear();
    if (focusIdx < 0 || !populations[focusIdx]) return;
    const rels = populations[focusIdx].relatives || [];
    for (let k = 0; k < Math.min(MAX_ARCS, rels.length); k++) {
      connectedSet.set(rels[k].idx, { rank: k, affinity: rels[k].affinity });
    }
  }

  function updatePinMatrices(morph, zoomScale, targetX, terrainLevel) {
    const focusIdx = hoveredPopIdx >= 0 ? hoveredPopIdx : selectedPopIdx;
    const hasFocus = focusIdx >= 0;
    const isAncient = eraMode === 'ancient';
    const count = populations.length;
    const effectiveMorph = morph * switchReveal;
    const topLut = worldTopLut[terrainLevel] || worldTopLut[0];

    for (let i = 0; i < count; i++) {
      const p = populations[i];
      const wx = wrapNear(p.pinX, targetX);
      const baseY = topLut[p.elevation || 0];

      const isFocus = i === focusIdx;
      const relInfo = connectedSet.get(i);
      const inFilter = filterRegionIdx < 0 || p.regionIdx === filterRegionIdx;

      // Hide pins outside the active Super-Region / Archaeological Era filter (except active focus/relatives)
      if (!inFilter && !isFocus && !relInfo) {
        pinHeadPos[i].set(wx, baseY, p.pinZ);
        stemMesh.setMatrixAt(i, _zeroMat);
        rimMesh.setMatrixAt(i, _zeroMat);
        headMesh.setMatrixAt(i, _zeroMat);
        hitMesh.setMatrixAt(i, _zeroMat);
        continue;
      }

      const delay = popSeeds[i] * 0.16;
      const rawT = THREE.MathUtils.clamp((effectiveMorph - delay) / (1.0 - delay), 0, 1);
      const rise = rawT * rawT * (3 - 2 * rawT);

      let emphasis = 1.0;
      if (isFocus) emphasis = isAncient ? 1.85 : 1.55;
      else if (relInfo) emphasis = isAncient ? 1.48 : 1.24;
      else if (hasFocus) emphasis = 0.72;

      const headR = Math.max(0.001, popBaseScales[i] * zoomScale * emphasis * rise);
      const stemBase = isAncient ? (isFocus ? 2.4 : relInfo ? 1.8 : 1.05) : (isFocus ? 2.6 : relInfo ? 1.9 : 1.25);
      const stemH = Math.max(0.01, stemBase * zoomScale * rise);
      const headY = baseY + stemH;

      pinHeadPos[i].set(wx, headY, p.pinZ);

      _quat.identity();

      // Stem
      const stemR = Math.max(0.10, zoomScale * (isFocus ? 1.15 : isAncient ? 0.68 : 0.85));
      _v3.set(wx, baseY, p.pinZ);
      _scale.set(stemR, stemH, stemR);
      _mat4.compose(_v3, _quat, _scale);
      stemMesh.setMatrixAt(i, _mat4);

      // Rim collar
      _v3.set(wx, headY - 0.04 * zoomScale, p.pinZ);
      _scale.set(headR, Math.max(0.22, zoomScale * 0.85), headR);
      _mat4.compose(_v3, _quat, _scale);
      rimMesh.setMatrixAt(i, _mat4);

      // Colored pin head
      _v3.set(wx, headY + 0.04 * zoomScale, p.pinZ);
      _scale.set(headR, Math.max(0.24, zoomScale * 0.90), headR);
      _mat4.compose(_v3, _quat, _scale);
      headMesh.setMatrixAt(i, _mat4);

      // Invisible hit cylinder
      const hitS = Math.max(0.24, zoomScale * (isAncient ? 0.76 : 0.95));
      _v3.set(wx, baseY, p.pinZ);
      _scale.set(hitS, Math.max(0.45, zoomScale * 1.05), hitS);
      _mat4.compose(_v3, _quat, _scale);
      hitMesh.setMatrixAt(i, _mat4);
    }

    stemMesh.instanceMatrix.needsUpdate = true;
    rimMesh.instanceMatrix.needsUpdate = true;
    headMesh.instanceMatrix.needsUpdate = true;
    hitMesh.instanceMatrix.needsUpdate = true;
    hitMesh.computeBoundingSphere();
  }

  function update({ morph, camera, targetX = 0, terrainLevel = 0, dt = 0.016, time = 0 }) {
    const w = innerWidth;
    const h = innerHeight;
    lastTargetX = targetX;
    const safeLevel = Math.max(0, Math.min(worldTopLut.length - 1, terrainLevel | 0));

    if (switchReveal < 1) {
      switchReveal = Math.min(1, switchReveal + dt * 2.8);
    }

    const focusIdx = hoveredPopIdx >= 0 ? hoveredPopIdx : selectedPopIdx;
    const srcKey = focusIdx >= 0 ? `${eraMode}:${focusIdx}` : '';
    if (srcKey !== activeArcSourceKey) {
      activeArcSourceKey = srcKey;
      arcReveal = focusIdx >= 0 ? 0.04 : 1.0;
      rebuildConnectedMap(focusIdx);
    } else if (focusIdx >= 0 && arcReveal < 1) {
      arcReveal = Math.min(1, arcReveal + dt * 3.1);
    }

    const pinsVis = morph > 0.02;
    stemMesh.visible = pinsVis;
    rimMesh.visible = pinsVis;
    headMesh.visible = pinsVis;
    hitMesh.visible = pinsVis;

    const zoomScale = THREE.MathUtils.clamp(1.04 / Math.pow(Math.max(camera.zoom, 0.72), 0.72), 0.085, 1.24);

    if (pinsVis) {
      const fade = THREE.MathUtils.smoothstep(morph, 0.02, 0.52);
      stemMat.opacity = fade * 0.72;
      rimMat.opacity = fade * 0.94;
      headMat.opacity = fade * 0.98;
      updatePinMatrices(morph, zoomScale, targetX, safeLevel);
    }

    // Focus halo & 5 Genetic Connection Arcs
    const showArcs = pinsVis && focusIdx >= 0 && focusIdx < populations.length && morph > 0.25;
    if (showArcs) {
      const arcAlpha = THREE.MathUtils.smoothstep(morph, 0.25, 0.72);
      const srcPos = pinHeadPos[focusIdx];
      const srcPop = populations[focusIdx];
      const pulse = 1.0 + 0.06 * Math.sin(time * 4.0);
      const isAncient = eraMode === 'ancient';

      popHalo.visible = true;
      popHalo.position.set(srcPos.x, srcPos.y + 0.26 * zoomScale, srcPos.z);
      popHalo.scale.setScalar(popBaseScales[focusIdx] * zoomScale * (isAncient ? 1.85 : 1.55) * pulse);
      popHalo.material.color.set(srcPop.color).lerp(_colMid, 0.45);
      popHalo.material.opacity = arcAlpha * 0.92;

      const rels = srcPop.relatives || [];
      const easeReveal = 1 - Math.pow(1 - arcReveal, 3);

      for (let k = 0; k < MAX_ARCS; k++) {
        const arc = arcPool[k];
        const ring = relRings[k];
        if (k < rels.length) {
          const rel = rels[k];
          const dstPop = populations[rel.idx];
          const rawDst = pinHeadPos[rel.idx];

          let dx = rawDst.x - srcPos.x;
          dx -= Math.round(dx / width) * width;
          _v3b.set(srcPos.x + dx, rawDst.y, rawDst.z);

          const rankWeight = 1.0 - k * 0.14;
          const radius = THREE.MathUtils.clamp((0.34 - k * 0.04) * Math.pow(zoomScale, 0.85), 0.05, 0.42);
          updateArcTube(arc, srcPos, _v3b, srcPop.color, dstPop.color, radius, easeReveal);
          arc.mesh.visible = true;
          arc.mat.opacity = arcAlpha * (0.34 + 0.56 * rankWeight);

          ring.visible = true;
          ring.position.set(rawDst.x, rawDst.y + 0.18 * zoomScale, rawDst.z);
          ring.scale.setScalar(popBaseScales[rel.idx] * zoomScale * (isAncient ? 1.52 : 1.28));
          ring.material.color.set(dstPop.color).lerp(_colMid, 0.35);
          ring.material.opacity = arcAlpha * (0.45 + 0.42 * rankWeight) * easeReveal;
        } else {
          arc.mesh.visible = false;
          ring.visible = false;
        }
      }
    } else {
      popHalo.visible = false;
      for (let k = 0; k < MAX_ARCS; k++) {
        arcPool[k].mesh.visible = false;
        relRings[k].visible = false;
      }
    }

    // Optional Geographic Beacon when jumping to Ethno/Terrain mode
    const showBeacon = !!locatedPop && morph < 0.25;
    worldBeacon.group.visible = showBeacon;
    if (showBeacon) {
      const bx = wrapNear(locatedPop.wx, targetX);
      const by = worldTopLut[safeLevel][locatedPop.elevation || 0];
      const beaconScale = THREE.MathUtils.clamp(1.15 / Math.pow(Math.max(camera.zoom, 0.72), 0.58), 0.22, 1.35);
      worldBeacon.group.position.set(bx, by, locatedPop.wz);
      worldBeacon.group.scale.set(beaconScale, beaconScale, beaconScale);
      const fade = 1 - THREE.MathUtils.smoothstep(morph, 0.02, 0.25);
      worldBeacon.outerRing.material.opacity = 0.9 * fade;
      worldBeacon.innerDisc.material.opacity = 0.96 * fade;
      worldBeacon.stem.material.opacity = 0.85 * fade;
    }

    // Pooled Semantic DOM Map Labels
    if (labelLayer) {
      const genomeAlpha = THREE.MathUtils.smoothstep(morph, 0.28, 0.82);
      const showGenomeLabels = genomeAlpha > 0.01;
      labelLayer.style.opacity = showGenomeLabels || showBeacon ? '1' : '0';

      if (worldBeaconEl) {
        if (showBeacon) {
          const bx = wrapNear(locatedPop.wx, targetX);
          const by = worldTopLut[safeLevel][locatedPop.elevation || 0] + 4.8 * zoomScale;
          _v3.set(bx, by, locatedPop.wz).project(camera);
          const sx = (_v3.x * 0.5 + 0.5) * w;
          const sy = (-_v3.y * 0.5 + 0.5) * h - 14;
          const onScreen = _v3.z >= -1 && _v3.z <= 1 && sx > 20 && sx < w - 20 && sy > 40 && sy < h - 60;
          worldBeaconEl.style.visibility = onScreen ? 'visible' : 'hidden';
          if (onScreen) {
            worldBeaconEl.style.opacity = (1 - THREE.MathUtils.smoothstep(morph, 0.02, 0.22)).toFixed(3);
            worldBeaconEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          }
        } else {
          worldBeaconEl.style.visibility = 'hidden';
        }
      }

      if (!showGenomeLabels) {
        for (let i = 0; i < tagPool.length; i++) tagPool[i].el.style.visibility = 'hidden';
        return { animating: switchReveal < 1 };
      }

      let poolIdx = 0;
      const placedBoxes = [];
      const showNearbyTags = camera.zoom > (eraMode === 'ancient' ? 2.6 : 2.0);
      const nearbyOpacity =
        THREE.MathUtils.smoothstep(camera.zoom, eraMode === 'ancient' ? 2.6 : 2.0, eraMode === 'ancient' ? 4.0 : 3.2) *
        genomeAlpha;

      const tryPlaceTag = (idx, mode, relAffinity = 0) => {
        if (poolIdx >= tagPool.length) return;
        const p = populations[idx];
        if (!p) return;
        const pos = pinHeadPos[idx];
        _v3.set(pos.x, pos.y + 0.65 * zoomScale, pos.z).project(camera);
        const sx = (_v3.x * 0.5 + 0.5) * w;
        const sy = (-_v3.y * 0.5 + 0.5) * h - (mode === 'focus' ? 14 : 10);
        if (_v3.z < -1 || _v3.z > 1 || sx < 24 || sx > w - 24 || sy < 44 || sy > h - 68) return;

        let labelText;
        if (mode === 'focus') {
          if (eraMode === 'ancient') {
            const shortName = p.fullName.length > 26 ? `${p.fullName.slice(0, 24)}…` : p.fullName;
            labelText = `${shortName} · ${p.dateLabel}`;
          } else {
            labelText = p.countryName ? `${p.fullName} · ${p.countryName}` : p.fullName;
          }
        } else if (mode === 'relative') {
          const shortName = p.fullName.length > 20 ? `${p.fullName.slice(0, 18)}…` : p.fullName;
          labelText = eraMode === 'ancient' ? `${shortName} · ${relAffinity}%` : `${p.id} · ${relAffinity}%`;
        } else {
          labelText = p.fullName.length > 18 ? `${p.fullName.slice(0, 16)}…` : p.fullName;
        }

        const halfW = Math.max(28, labelText.length * 4.1 + 14);
        const box = { x0: sx - halfW, x1: sx + halfW, y0: sy - 25, y1: sy + 5 };

        if (mode !== 'focus') {
          for (let b = 0; b < placedBoxes.length; b++) {
            const o = placedBoxes[b];
            if (box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0) return;
          }
        }

        const slot = tagPool[poolIdx++];
        if (slot.lastText !== labelText) {
          slot.el.textContent = labelText;
          slot.lastText = labelText;
        }
        placedBoxes.push(box);
        slot.el.style.visibility = 'visible';
        slot.el.classList.toggle('is-focus', mode === 'focus');
        slot.el.classList.toggle('is-relative', mode === 'relative');
        slot.el.style.opacity = (mode === 'nearby' ? nearbyOpacity * 0.85 : genomeAlpha).toFixed(3);
        slot.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      };

      const handled = new Set();
      if (focusIdx >= 0 && focusIdx < populations.length) {
        tryPlaceTag(focusIdx, 'focus');
        handled.add(focusIdx);
        const rels = populations[focusIdx].relatives || [];
        for (let k = 0; k < Math.min(MAX_ARCS, rels.length); k++) {
          tryPlaceTag(rels[k].idx, 'relative', rels[k].affinity);
          handled.add(rels[k].idx);
        }
      }

      if (showNearbyTags) {
        for (let k = 0; k < popPriorityOrder.length && poolIdx < tagPool.length; k++) {
          const i = popPriorityOrder[k];
          if (handled.has(i)) continue;
          if (filterRegionIdx >= 0 && populations[i].regionIdx !== filterRegionIdx) continue;
          tryPlaceTag(i, 'nearby');
        }
      }

      for (let i = poolIdx; i < tagPool.length; i++) {
        tagPool[i].el.style.visibility = 'hidden';
      }
    }

    return { animating: (showArcs && arcReveal < 1) || switchReveal < 1 };
  }

  function pickPopulation(ndc, camera, morph) {
    if (morph < 0.25 || !hitMesh.visible) {
      hoveredPopIdx = -1;
      return null;
    }

    const mx = (ndc.x * 0.5 + 0.5) * innerWidth;
    const my = (-ndc.y * 0.5 + 0.5) * innerHeight;

    // Screen-space nearest pin within 16px (far more accurate than 3D cylinder raycast in dense regions like Europe!)
    let idx = -1;
    let bestDist2 = (eraMode === 'ancient' ? 14 : 17) ** 2;
    const count = populations.length;

    for (let i = 0; i < count; i++) {
      const p = populations[i];
      if (filterRegionIdx >= 0 && p.regionIdx !== filterRegionIdx && i !== selectedPopIdx && !connectedSet.has(i)) {
        continue;
      }
      _v3b.copy(pinHeadPos[i]).project(camera);
      if (_v3b.z < -1 || _v3b.z > 1) continue;
      const sx = (_v3b.x * 0.5 + 0.5) * innerWidth;
      const sy = (-_v3b.y * 0.5 + 0.5) * innerHeight;
      const d2 = (sx - mx) * (sx - mx) + (sy - my) * (sy - my);
      if (d2 < bestDist2) {
        bestDist2 = d2;
        idx = i;
      }
    }

    // Fallback 3D cylinder raycast if zoomed very close
    if (idx < 0) {
      _ray.setFromCamera(ndc, camera);
      const hits = _ray.intersectObject(hitMesh, false);
      if (hits.length > 0 && Number.isInteger(hits[0].instanceId)) {
        const cand = hits[0].instanceId;
        if (filterRegionIdx < 0 || populations[cand].regionIdx === filterRegionIdx) {
          idx = cand;
        }
      }
    }

    hoveredPopIdx = idx;
    return idx >= 0 ? { idx, pop: populations[idx], pos: pinHeadPos[idx] } : null;
  }

  function clearHover() {
    hoveredPopIdx = -1;
  }

  function setEraMode(nextEraMode) {
    const normalized = nextEraMode === 'ancient' ? 'ancient' : 'modern';
    if (normalized === eraMode) return;
    syncActiveLayer(normalized);
  }

  function setSelectedPopulation(idx) {
    const next = Number.isInteger(idx) && idx >= 0 && idx < populations.length ? idx : -1;
    if (selectedPopIdx === next) return;
    selectedPopIdx = next;
    if (next >= 0 && onSelectPopulation) onSelectPopulation(populations[next], next);
  }

  function setFilterRegion(regIdx) {
    filterRegionIdx = Number.isInteger(regIdx) ? regIdx : -1;
  }

  function setLocatedPopulation(pop) {
    locatedPop = pop || null;
    if (worldBeaconEl && locatedPop) {
      worldBeacon.innerDisc.material.color.set(locatedPop.color);
      const codeOrDate = locatedPop.dateLabel || locatedPop.id;
      worldBeaconEl.innerHTML = `
        <span class="world-beacon-swatch" style="--sw:${locatedPop.color}"></span>
        <span class="world-beacon-name">${locatedPop.fullName}</span>
        <span class="world-beacon-code">${codeOrDate}</span>
      `;
    }
  }

  return {
    update,
    pickPopulation,
    clearHover,
    setEraMode,
    setSelectedPopulation,
    setFilterRegion,
    setLocatedPopulation,
    get eraMode() { return eraMode; },
    get hoveredPopIdx() { return hoveredPopIdx; },
    get selectedPopIdx() { return selectedPopIdx; },
    get filterRegionIdx() { return filterRegionIdx; },
    get hasLocatedPop() { return !!locatedPop; },
  };
}
