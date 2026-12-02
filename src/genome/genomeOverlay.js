/**
 * 2D Flat PCA Plane Overlays for Geography-to-Genome Morphing:
 *   1. Spacious 480x320 rectilinear PCA coordinate frame, gridlines, and 4 edge axis labels
 *   2. 78 high-contrast two-layer gnomAD HGDP+1KG v3.1.2 population pins (dark moat + bright disc)
 *      hovering cleanly above the receded voxel mosaic substrate
 *   3. Zoom-revealed non-overlapping gnomAD population labels + 7 Super-Region cluster headers
 */
import * as THREE from 'three';
import {
  PLANE_HALF_X,
  PLANE_HALF_Z,
  PCA_PLANES,
  pcaToPlaneXYZ,
} from './genomeStore.js';

const _v3 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _ray = new THREE.Raycaster();

function make2dPlotGrid() {
  const group = new THREE.Group();
  const y = 0.04;
  const hx = PLANE_HALF_X * 1.04;
  const hz = PLANE_HALF_Z * 1.06;

  // Primary X=0 and Z=0 axes + outer plot frame
  const axisPos = [
    -hx, y, 0, hx, y, 0,
    0, y, -hz, 0, y, hz,
    -hx, y, -hz, hx, y, -hz,
    hx, y, -hz, hx, y, hz,
    hx, y, hz, -hx, y, hz,
    -hx, y, hz, -hx, y, -hz,
  ];
  const axisGeo = new THREE.BufferGeometry();
  axisGeo.setAttribute('position', new THREE.Float32BufferAttribute(axisPos, 3));
  const axisMat = new THREE.LineBasicMaterial({
    color: 0xd6a4f0,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  group.add(new THREE.LineSegments(axisGeo, axisMat));

  // Subtle minor rectilinear scatter-plot gridlines
  const gridVerts = [];
  for (const t of [-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]) {
    const gx = t * PLANE_HALF_X;
    gridVerts.push(gx, y, -hz, gx, y, hz);
    const gz = t * PLANE_HALF_Z;
    gridVerts.push(-hx, y, gz, hx, y, gz);
  }
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
  const gridMat = new THREE.LineBasicMaterial({
    color: 0xa67bc4,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  group.add(new THREE.LineSegments(gridGeo, gridMat));

  group.visible = false;
  return { group, axisMat, gridMat };
}

export function createGenomeOverlay({ scene, atlas, onSelectRegion, onSelectPopulation }) {
  const { populations, regions, pcMin, pcMax } = atlas;

  // 1. Flat 2D PCA Coordinate Grid
  const grid = make2dPlotGrid();
  scene.add(grid.group);

  // 2. High-Contrast Foreground Population Pins (strictly above voxel substrate at y = 3.2..3.6)
  // Layer A: Dark obsidian contrast moat disc so pins NEVER blend into multicolored voxels
  const moatGeo = new THREE.CylinderGeometry(2.45, 2.55, 0.24, 24);
  const moatMat = new THREE.MeshBasicMaterial({
    color: 0x0b0612,
    transparent: true,
    opacity: 0,
  });
  const moatMesh = new THREE.InstancedMesh(moatGeo, moatMat, populations.length);
  moatMesh.frustumCulled = false;
  moatMesh.visible = false;
  moatMesh.renderOrder = 5;
  scene.add(moatMesh);

  // Layer B: Crisp warm-white outer ring collar for unmistakable figure-ground separation
  const rimGeo = new THREE.CylinderGeometry(1.92, 1.98, 0.28, 24);
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0xf4eaf8,
    transparent: true,
    opacity: 0,
  });
  const rimMesh = new THREE.InstancedMesh(rimGeo, rimMat, populations.length);
  rimMesh.frustumCulled = false;
  rimMesh.visible = false;
  rimMesh.renderOrder = 6;
  scene.add(rimMesh);

  // Layer C: Vibrant colored inner population beacon (raycast target)
  const popGeo = new THREE.CylinderGeometry(1.52, 1.56, 0.34, 24);
  const popMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
  });
  const popMesh = new THREE.InstancedMesh(popGeo, popMat, populations.length);
  popMesh.frustumCulled = false;
  popMesh.visible = false;
  popMesh.renderOrder = 7;

  const popPositions = populations.map(() => new THREE.Vector3());
  const popBaseScales = populations.map(p => 0.78 + Math.min(0.95, Math.log10(p.n + 1) * 0.42));

  for (let i = 0; i < populations.length; i++) {
    _color.set(populations[i].color);
    popMesh.setColorAt(i, _color);
  }
  if (popMesh.instanceColor) popMesh.instanceColor.needsUpdate = true;
  scene.add(popMesh);

  // Selection ring halo around hovered/selected gnomAD population marker
  const popHalo = new THREE.Mesh(
    new THREE.RingGeometry(2.65, 3.6, 32),
    new THREE.MeshBasicMaterial({
      color: 0xf7b272,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  popHalo.rotation.x = -Math.PI * 0.5;
  popHalo.visible = false;
  popHalo.renderOrder = 9;
  scene.add(popHalo);

  // 3. Semantic DOM Overlay Layer: 7 Super-Region Headers + 78 Zoom-Revealed Pop Tags + 4 Edge Axis Labels
  const labelLayer = document.querySelector('#genome-labels');
  const regionNodes = [];
  const popTagNodes = [];
  const axisNodes = [];

  // Sort populations by sample count descending for collision-free tag priority
  const popPriorityOrder = populations.map((_, i) => i).sort((a, b) => populations[b].n - populations[a].n);

  if (labelLayer) {
    labelLayer.innerHTML = '';

    for (let i = 0; i < populations.length; i++) {
      const p = populations[i];
      const tag = document.createElement('div');
      tag.className = 'genome-pop-tag';
      tag.textContent = p.id;
      tag.style.visibility = 'hidden';
      labelLayer.appendChild(tag);
      popTagNodes.push({ idx: i, pop: p, el: tag });
    }

    for (const r of regions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'genome-cluster-label';
      btn.dataset.regionId = r.id;
      btn.innerHTML = `
        <span class="genome-cluster-swatch" style="--sw:${r.color}"></span>
        <span class="genome-cluster-name">${r.name}</span>
        <span class="genome-cluster-n">${r.n.toLocaleString()}</span>
      `;
      btn.addEventListener('click', () => {
        if (onSelectRegion) onSelectRegion(r);
      });
      labelLayer.appendChild(btn);
      regionNodes.push({ region: r, el: btn, pos: new THREE.Vector3() });
    }

    const hx = PLANE_HALF_X * 1.02;
    const hz = PLANE_HALF_Z * 1.07;
    const axisSpecs = [
      { id: 'xNeg', text: PCA_PLANES.pc12.xNeg, pos: new THREE.Vector3(-hx, 0.5, 0) },
      { id: 'xPos', text: PCA_PLANES.pc12.xPos, pos: new THREE.Vector3(hx, 0.5, 0) },
      { id: 'zNeg', text: PCA_PLANES.pc12.zNeg, pos: new THREE.Vector3(0, 0.5, -hz) },
      { id: 'zPos', text: PCA_PLANES.pc12.zPos, pos: new THREE.Vector3(0, 0.5, hz) },
    ];
    for (const spec of axisSpecs) {
      const el = document.createElement('div');
      el.className = 'genome-axis-label';
      el.textContent = spec.text;
      labelLayer.appendChild(el);
      axisNodes.push({ ...spec, el });
    }
  }

  let lastMorphVis = -1;
  let lastZoomScale = -1;
  let lastPlaneId = '';
  const lastAxisX = new THREE.Vector4(NaN, NaN, NaN, NaN);
  const lastAxisZ = new THREE.Vector4(NaN, NaN, NaN, NaN);
  let hoveredPopIdx = -1;
  let selectedPopIdx = -1;

  function updatePopulationMatrices(axisX, axisZ, morph, zoomScale) {
    const nodeScale = THREE.MathUtils.smoothstep(morph, 0.22, 0.90);
    for (let i = 0; i < populations.length; i++) {
      const p = populations[i];
      const layerLift = (i === hoveredPopIdx || i === selectedPopIdx) ? 0.45 : (i % 9) * 0.02;
      pcaToPlaneXYZ(p.pc, pcMin, pcMax, axisX, axisZ, 3.25 + layerLift, popPositions[i]);
      const highlight = (i === hoveredPopIdx || i === selectedPopIdx) ? 1.42 : 1.0;
      const s = Math.max(0.001, popBaseScales[i] * nodeScale * zoomScale * highlight);

      _quat.identity();
      _scale.set(s, 1, s);

      _v3.set(popPositions[i].x, 2.85 + layerLift, popPositions[i].z);
      _mat4.compose(_v3, _quat, _scale);
      moatMesh.setMatrixAt(i, _mat4);

      _v3.set(popPositions[i].x, 3.06 + layerLift, popPositions[i].z);
      _mat4.compose(_v3, _quat, _scale);
      rimMesh.setMatrixAt(i, _mat4);

      _mat4.compose(popPositions[i], _quat, _scale);
      popMesh.setMatrixAt(i, _mat4);
    }
    moatMesh.instanceMatrix.needsUpdate = true;
    rimMesh.instanceMatrix.needsUpdate = true;
    popMesh.instanceMatrix.needsUpdate = true;
    moatMesh.computeBoundingSphere();
    popMesh.computeBoundingSphere();
  }

  function update({ morph, axisX, axisZ, planeId, camera }) {
    // 1. 2D Coordinate Grid visibility & fade
    const gridVis = morph > 0.06;
    grid.group.visible = gridVis;
    if (gridVis) {
      const f = THREE.MathUtils.smoothstep(morph, 0.06, 0.72);
      grid.axisMat.opacity = f * 0.36;
      grid.gridMat.opacity = f * 0.14;
    }

    // 2. Two-Layer High-Contrast gnomAD Reference Population Pins
    const popVis = morph > 0.22;
    popMesh.visible = popVis;
    moatMesh.visible = popVis;
    rimMesh.visible = popVis;

    const zoomScale = THREE.MathUtils.clamp(1.25 / Math.pow(Math.max(camera.zoom, 0.55), 0.62), 0.24, 1.55);
    if (popVis) {
      const f = THREE.MathUtils.smoothstep(morph, 0.22, 0.85);
      const fading = f < 0.99;
      if (popMat.transparent !== fading) {
        popMat.transparent = fading;
        moatMat.transparent = fading;
        rimMat.transparent = fading;
        popMat.needsUpdate = true;
        moatMat.needsUpdate = true;
        rimMat.needsUpdate = true;
      }
      moatMat.opacity = f * 0.94;
      rimMat.opacity = f * 0.92;
      popMat.opacity = f;

      const axisChanged =
        !axisX.equals(lastAxisX) ||
        !axisZ.equals(lastAxisZ) ||
        Math.abs(morph - lastMorphVis) > 1e-3 ||
        Math.abs(zoomScale - lastZoomScale) > 0.015;
      if (axisChanged) {
        updatePopulationMatrices(axisX, axisZ, morph, zoomScale);
        lastAxisX.copy(axisX);
        lastAxisZ.copy(axisZ);
        lastMorphVis = morph;
        lastZoomScale = zoomScale;
      }
    }

    // Selection halo around hovered/selected population pin
    const focusIdx = hoveredPopIdx >= 0 ? hoveredPopIdx : selectedPopIdx;
    if (popVis && focusIdx >= 0) {
      popHalo.visible = true;
      popHalo.position.set(popPositions[focusIdx].x, 3.85, popPositions[focusIdx].z);
      popHalo.scale.setScalar(popBaseScales[focusIdx] * zoomScale * 1.25);
      popHalo.material.opacity = THREE.MathUtils.smoothstep(morph, 0.3, 0.85) * 0.95;
    } else {
      popHalo.visible = false;
    }

    // 3. Project Semantic DOM Cluster Headers, Zoom-Revealed Pop Tags, & Axis Labels
    if (labelLayer) {
      const labelAlpha = THREE.MathUtils.smoothstep(morph, 0.36, 0.88);
      const showLabels = labelAlpha > 0.01;
      labelLayer.style.opacity = showLabels ? labelAlpha.toFixed(3) : '0';
      labelLayer.classList.toggle('is-interactive', labelAlpha > 0.5);

      if (showLabels) {
        const w = innerWidth;
        const h = innerHeight;

        if (planeId && planeId !== lastPlaneId && PCA_PLANES[planeId]) {
          lastPlaneId = planeId;
          const spec = PCA_PLANES[planeId];
          for (const an of axisNodes) {
            an.el.textContent = spec[an.id] || '';
          }
        }

        // Fade super-region headers gently away when zoomed deep into individual populations
        const regionFade = 1 - THREE.MathUtils.smoothstep(camera.zoom, 2.0, 3.4);
        const placedBoxes = [];

        for (let i = 0; i < regionNodes.length; i++) {
          const rn = regionNodes[i];
          if (regionFade < 0.04) {
            rn.el.style.visibility = 'hidden';
            continue;
          }
          pcaToPlaneXYZ(rn.region.pc, pcMin, pcMax, axisX, axisZ, 4.0, rn.pos);
          _v3.copy(rn.pos).project(camera);
          const sx = (_v3.x * 0.5 + 0.5) * w;
          const sy = (-_v3.y * 0.5 + 0.5) * h - 18;
          const onScreen = _v3.z >= -1 && _v3.z <= 1 && sx > -80 && sx < w + 80 && sy > 36 && sy < h - 50;
          rn.el.style.visibility = onScreen ? 'visible' : 'hidden';
          rn.el.style.opacity = regionFade.toFixed(3);
          if (onScreen) {
            rn.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
            placedBoxes.push({ x0: sx - 72, x1: sx + 72, y0: sy - 30, y1: sy + 4 });
          }
        }

        // Collision-free inline population code tags (e.g. YRI, FIN, TSI, GIH, CHB, Maya, Papuan)
        const showPopTags = camera.zoom > 1.05;
        const popTagOpacity = THREE.MathUtils.smoothstep(camera.zoom, 1.05, 1.85);
        for (let k = 0; k < popPriorityOrder.length; k++) {
          const i = popPriorityOrder[k];
          const tn = popTagNodes[i];
          if (!showPopTags && i !== hoveredPopIdx && i !== selectedPopIdx) {
            tn.el.style.visibility = 'hidden';
            continue;
          }
          _v3.copy(popPositions[i]).project(camera);
          const sx = (_v3.x * 0.5 + 0.5) * w;
          const sy = (-_v3.y * 0.5 + 0.5) * h + 11;
          if (_v3.z < -1 || _v3.z > 1 || sx < 24 || sx > w - 24 || sy < 42 || sy > h - 76) {
            tn.el.style.visibility = 'hidden';
            continue;
          }
          const isFocus = i === hoveredPopIdx || i === selectedPopIdx;
          const halfW = Math.max(24, tn.pop.id.length * 4.2 + 8);
          const box = { x0: sx - halfW, x1: sx + halfW, y0: sy - 2, y1: sy + 16 };
          let collides = false;
          if (!isFocus) {
            for (let b = 0; b < placedBoxes.length; b++) {
              const o = placedBoxes[b];
              if (box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0) {
                collides = true;
                break;
              }
            }
          }
          if (collides) {
            tn.el.style.visibility = 'hidden';
            continue;
          }
          placedBoxes.push(box);
          tn.el.style.visibility = 'visible';
          tn.el.style.opacity = isFocus ? '1' : popTagOpacity.toFixed(3);
          tn.el.classList.toggle('is-focus', isFocus);
          tn.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, 0)`;
        }

        for (let i = 0; i < axisNodes.length; i++) {
          const an = axisNodes[i];
          _v3.copy(an.pos).project(camera);
          const sx = THREE.MathUtils.clamp((_v3.x * 0.5 + 0.5) * w, 88, w - 88);
          const sy = THREE.MathUtils.clamp((-_v3.y * 0.5 + 0.5) * h, 64, h - 88);
          const onScreen = _v3.z >= -1 && _v3.z <= 1;
          an.el.style.visibility = onScreen ? 'visible' : 'hidden';
          if (onScreen) {
            an.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
          }
        }
      }
    }
  }

  function pickPopulation(ndc, camera, morph, axisX, axisZ) {
    if (morph < 0.35 || !popMesh.visible) return null;
    const zoomScale = lastZoomScale > 0 ? lastZoomScale : 1.0;
    _ray.setFromCamera(ndc, camera);
    const hits = _ray.intersectObject(moatMesh, false);
    if (hits.length > 0 && Number.isInteger(hits[0].instanceId)) {
      const idx = hits[0].instanceId;
      if (idx !== hoveredPopIdx) {
        hoveredPopIdx = idx;
        updatePopulationMatrices(axisX, axisZ, morph, zoomScale);
      }
      return { idx, pop: populations[idx], pos: popPositions[idx] };
    }
    if (hoveredPopIdx !== -1) {
      hoveredPopIdx = -1;
      updatePopulationMatrices(axisX, axisZ, morph, zoomScale);
    }
    return null;
  }

  function setSelectedPopulation(idx, axisX, axisZ, morph) {
    if (selectedPopIdx === idx) return;
    selectedPopIdx = idx;
    if (popMesh.visible) {
      updatePopulationMatrices(axisX, axisZ, morph, lastZoomScale > 0 ? lastZoomScale : 1.0);
    }
    if (idx >= 0 && onSelectPopulation) onSelectPopulation(populations[idx]);
  }

  function getRegionPlanePos(region, axisX, axisZ, out = new THREE.Vector3()) {
    return pcaToPlaneXYZ(region.pc, pcMin, pcMax, axisX, axisZ, 0, out);
  }

  return {
    update,
    pickPopulation,
    setSelectedPopulation,
    getRegionPlanePos,
  };
}
