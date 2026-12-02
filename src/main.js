import * as THREE from 'three';
import { width, biomes, altitudeTintHex } from './config/worldConfig.js';
import { createScene, detectSoftwareWebGL, MAX_ZOOM } from './scene/createScene.js';
import { createCameraRig } from './scene/cameraRig.js';
import { createTerrain } from './terrain/index.js';
import { shared } from './terrain/shaders.js';
import { createHud } from './ui/hud.js';
import { createTooltip } from './ui/tooltip.js';
import { createEthnoStore } from './ethno/ethnoStore.js';
import { hydrateGroup, resolveGroupsAtSignature } from './ethno/ethnoLogic.js';
import { createEthnoSidebar } from './ui/ethnoSidebar.js';
import { loadGenomeAtlas, PCA_PLANES } from './genome/genomeStore.js';
import { createGenomeOverlay } from './genome/genomeOverlay.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smoothstep = THREE.MathUtils.smoothstep;
const damp = (dt, rate) => 1 - Math.exp(-dt * rate);
const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const GENOME_MORPH_SEC = 1.35;

/** Under-damped spring for tactile hover response. */
function createSpring(stiffness = 235, damping = 14) {
  return {
    x: 0,
    v: 0,
    target: 0,
    step(dt) {
      this.v += (this.target - this.x) * stiffness * dt;
      this.v *= Math.exp(-damping * dt);
      this.x += this.v * dt;
      return this.x;
    },
    get settled() {
      return Math.abs(this.target - this.x) < 1e-3 && Math.abs(this.v) < 1e-3;
    },
  };
}

async function start() {
  const isSoftwareGl = detectSoftwareWebGL();
  const mapEl = document.querySelector('#map');
  const { renderer, canvas, scene, camera, controls, hoverHalo, ocean } = createScene(mapEl, isSoftwareGl);

  const t0 = performance.now() * 0.001;
  const nowSec = () => performance.now() * 0.001 - t0;

  let terrain = null;
  let genome = null;
  let genomeOverlay = null;
  let regionsById = null;
  let bordersOn = true;
  let selFocusId = 0;
  let hoverCell = null;
  let hoverGnomadPop = null;

  // Geography-to-Genome 2D Flat PCA Plane state
  let morphTarget = 0;
  let morphCurrent = 0;
  let morphAnim = null;
  let activePlaneId = 'pc12';
  const axisXCurrent = PCA_PLANES.pc12.axisX.clone();
  const axisZCurrent = PCA_PLANES.pc12.axisZ.clone();
  const axisXTarget = PCA_PLANES.pc12.axisX.clone();
  const axisZTarget = PCA_PLANES.pc12.axisZ.clone();
  const tmpFocusVec = new THREE.Vector3();

  // Ethno-map state
  const ethnoStore = createEthnoStore();
  let mapMode = 'ethnicity';
  let ethnoLayerId = 'imb2026';
  let ethnoLayer = null;
  let ethnoOpacity = 0.82;
  let ethnoBlend = 'multiply';
  let ethnoFilter = { familyIdx: -1, groupId: 0 };
  let layerRequestSeq = 0;

  const hoverAmt = createSpring(235, 14);
  const hoverPos = new THREE.Vector2(1e5, 1e5);
  const hoverTarget = new THREE.Vector2();
  const tmpPush = { x: 0, y: 0 };
  const tmpColor = new THREE.Color();

  let awakeUntil = 0;
  let rafId = 0;
  let inFrame = false;
  let swBusy = false;
  let forceRenderNext = true;
  let lastFrameSec = nowSec();

  function ensureLoop(resetClock = false) {
    if (rafId || swBusy || inFrame) return;
    if (resetClock) lastFrameSec = nowSec();
    rafId = requestAnimationFrame(frame);
  }

  function wake(seconds = 1.2) {
    const dur = typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : 1.2;
    const base = Number.isFinite(awakeUntil) ? awakeUntil : 0;
    awakeUntil = Math.max(base, nowSec() + dur);
    ensureLoop(true);
  }

  const tooltip = createTooltip();
  const rig = createCameraRig({
    camera,
    controls,
    renderer,
    nowSec,
    wake,
    onWrapShift(shiftX) {
      if (hoverCell) hoverCell.cx += shiftX;
      hoverPos.x += shiftX;
      hoverTarget.x += shiftX;
      shared.uHover.value.x += shiftX;
      shared.uRipple.value.x += shiftX;
      shared.uModeWave.value.x += shiftX;
      if (terrain) terrain.shiftHorizontal(shiftX);
    },
  });

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function triggerModeWave() {
    if (prefersReducedMotion() || morphCurrent > 0.1) return;
    const z = Math.max(0.25, camera.zoom);
    const halfSpan = Math.hypot((camera.right - camera.left) * 0.5 / z, (camera.top - camera.bottom) * 0.5 / z);
    shared.uModeWave.value.set(controls.target.x, controls.target.z, nowSec(), Math.max(24, halfSpan * 1.15));
    wake(0.95);
  }

  function syncTerrainEthno() {
    if (!terrain) return;
    terrain.setEthnoState({
      enabled: mapMode === 'ethnicity' && !!ethnoLayer,
      layer: ethnoLayer,
      opacity: ethnoOpacity,
      blendMode: ethnoBlend,
      filter: ethnoFilter,
    });
    forceRenderNext = true;
    wake(0.8);
  }

  function setBordersOn(next) {
    bordersOn = next;
    hud.setBordersActive(next);
    wake(0.8);
  }

  function setGenomeActive(enabled) {
    const nextGenome = !!enabled;
    const prevGenome = morphTarget > 0.5;
    morphTarget = nextGenome ? 1 : 0;
    if (prefersReducedMotion()) {
      morphCurrent = morphTarget;
      morphAnim = null;
    } else if (Math.abs(morphTarget - morphCurrent) > 1e-4) {
      morphAnim = {
        start: nowSec(),
        duration: Math.max(0.45, GENOME_MORPH_SEC * Math.abs(morphTarget - morphCurrent)),
        from: morphCurrent,
        to: morphTarget,
      };
    }
    hud.setGenomeActive(nextGenome);

    if (nextGenome !== prevGenome) {
      if (nextGenome) {
        selFocusId = 0;
        hoverCell = null;
        hoverAmt.target = 0;
        resetFocusUniforms();
        hud.setSelectedCountry(null);
      } else {
        hoverGnomadPop = null;
        if (genomeOverlay) genomeOverlay.setSelectedPopulation(-1, axisXCurrent, axisZCurrent, morphCurrent);
        hud.setSelectedCountry(null);
      }
      rig.setGenomeMode(nextGenome);
    }
    pointerDirty = true;
    forceRenderNext = true;
    wake(GENOME_MORPH_SEC + 0.8);
  }

  function setPcaPlane(planeId) {
    const spec = PCA_PLANES[planeId];
    if (!spec) return;
    activePlaneId = planeId;
    axisXTarget.copy(spec.axisX);
    axisZTarget.copy(spec.axisZ);
    if (prefersReducedMotion()) {
      axisXCurrent.copy(axisXTarget);
      axisZCurrent.copy(axisZTarget);
    }
    hud.setPlaneUi(planeId);
    pointerDirty = true;
    forceRenderNext = true;
    wake(1.4);
  }

  function resetFocusUniforms() {
    shared.uFocusCountry.value = 0;
    shared.uFocusAmt.value = 0;
    shared.uLockedAmt.value = 0;
  }

  function clearSelection() {
    let changed = false;
    if (selFocusId) {
      selFocusId = 0;
      hud.setSelectedCountry(null);
      changed = true;
    }
    if (genomeOverlay) {
      genomeOverlay.setSelectedPopulation(-1, axisXCurrent, axisZCurrent, morphCurrent);
      hud.setSelectedCountry(null);
    }
    if (ethnoFilter.familyIdx >= 0 || ethnoFilter.groupId > 0) {
      ethnoFilter = { familyIdx: -1, groupId: 0 };
      ethnoSidebar.setFilter(ethnoFilter);
      syncTerrainEthno();
      changed = true;
    }
    ethnoSidebar.setInspectedCell(null);
    if (changed) {
      pointerDirty = true;
      wake(1.4);
    }
  }

  function resetView() {
    clearSelection();
    if (rig.startResetFlight()) {
      hoverCell = null;
      hoverAmt.target = 0;
    }
  }

  async function switchEthnoLayer(nextLayerId) {
    const reqId = ++layerRequestSeq;
    ethnoLayerId = nextLayerId;
    selFocusId = 0;
    hud.setSelectedCountry(null);
    resetFocusUniforms();
    ethnoFilter = { familyIdx: -1, groupId: 0 };
    ethnoSidebar.setFilter(ethnoFilter);
    ethnoSidebar.setInspectedCell(null);

    const cached = ethnoStore.getCached(nextLayerId);
    if (!cached) {
      ethnoSidebar.setLoading(true, 'Loading dataset…');
    }
    try {
      const loaded = await ethnoStore.loadLayer(nextLayerId);
      if (reqId !== layerRequestSeq) return;
      ethnoLayer = loaded;
      ethnoSidebar.setActiveLayer(nextLayerId, loaded.dataset);
      ethnoSidebar.setLoading(false);
      syncTerrainEthno();
      triggerModeWave();
      pointerDirty = true;
    } catch (err) {
      console.error(err);
      if (reqId === layerRequestSeq) {
        ethnoSidebar.setLoading(true, 'Dataset failed to load.');
      }
    }
  }

  function setMapMode(nextMode) {
    if (nextMode === mapMode) return;
    const prevMode = mapMode;
    mapMode = nextMode;
    selFocusId = 0;
    hud.setSelectedCountry(null);
    resetFocusUniforms();
    ethnoSidebar.setMapMode(mapMode);

    if (mapMode === 'genome') {
      setGenomeActive(true);
    } else {
      if (prevMode === 'genome') setGenomeActive(false);
      syncTerrainEthno();
      triggerModeWave();
    }
    pointerDirty = true;
  }

  const ethnoSidebar = createEthnoSidebar({
    onMapModeChange: setMapMode,
    onLayerChange: switchEthnoLayer,
    onFilterChange(nextFilter) {
      ethnoFilter = nextFilter;
      ethnoSidebar.setFilter(ethnoFilter);
      syncTerrainEthno();
      triggerModeWave();
    },
    onSelectSearchGroup(gid) {
      if (!ethnoLayer) return;
      const g = hydrateGroup(gid, ethnoLayer.dataset);
      if (!g) return;
      if (mapMode === 'genome') setMapMode('ethnicity');
      if (ethnoFilter.familyIdx >= 0 || ethnoFilter.groupId > 0) {
        ethnoFilter = { familyIdx: -1, groupId: 0 };
        ethnoSidebar.setFilter(ethnoFilter);
        syncTerrainEthno();
      }
      selFocusId = gid;
      hud.setSelectedCountry({ name: g.name, hexColor: g.color });
      ethnoSidebar.setInspectedCell({
        countryName: g.macroarea || '',
        elevation: null,
        groups: [g],
      });
      if (Number.isFinite(g.cx) && Number.isFinite(g.cz)) {
        shared.uRipple.value.set(g.cx, g.cz, nowSec(), 1);
        const targetZoom = g.voxels > 25000 ? 2.1 : g.voxels > 4500 ? 3.4 : 5.4;
        const drawerShift = innerWidth > 800 ? (145 / innerWidth) * (camera.right * 2 / targetZoom) : 0;
        rig.flyTo(g.cx - drawerShift, g.cz, targetZoom);
      }
      pointerDirty = true;
      wake(2.2);
    },
    onClearInspector() {
      ethnoSidebar.setInspectedCell(null);
    },
  });

  const hud = createHud({
    onZoomIn: () => rig.zoomTo(rig.zoomGoal * 1.85, null, true),
    onZoomOut: () => rig.zoomTo(rig.zoomGoal / 1.85, null, true),
    onReset: resetView,
    onToggleBorders: () => setBordersOn(!bordersOn),
    onClearSelection: clearSelection,
    onPlaneChange: setPcaPlane,
  });

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    hud.showStatus('Graphics context paused. Restoring view…');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    hud.hideStatus();
    wake(1.5);
  });

  controls.addEventListener('start', () => {
    rig.cancelResetFlight();
    rig.clearZoomAnchor();
    wake(1.2);
  });
  controls.addEventListener('change', () => wake(1.2));

  // Pointer, wheel & keyboard input
  const pointer = new THREE.Vector2();
  const tmpNdc = new THREE.Vector2();
  const pointerPx = { x: 0, y: 0 };
  let pointerInside = false;
  let pointerDirty = false;
  let dragStart = null;
  const toNdc = (e, out = tmpNdc) => out.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);

  function activePlateLiftCells(cid) {
    if (!cid || cid !== shared.uFocusCountry.value || morphCurrent > 0.05) return 0;
    return shared.uFocusAmt.value * shared.uPlateLift.value * lerp(1.0, 1.28, shared.uLockedAmt.value);
  }

  function pick(ndc) {
    if (!terrain || morphCurrent > 0.15) return null;
    const { origin, direction } = rig.rayFromNdc(ndc);
    return terrain.pickRay(origin, direction, selFocusId, activePlateLiftCells);
  }

  function lockFocus(cell) {
    const fid = cell.focusId || 0;
    if (!fid || selFocusId === fid) return;
    selFocusId = fid;
    terrain.samplePush(cell.cx, cell.cz, selFocusId, tmpPush);
    shared.uRipple.value.set(cell.cx + tmpPush.x, cell.cz + tmpPush.y, nowSec(), 1);
    if (mapMode === 'ethnicity' && ethnoLayer) {
      if (ethnoFilter.familyIdx >= 0 || ethnoFilter.groupId > 0) {
        ethnoFilter = { familyIdx: -1, groupId: 0 };
        ethnoSidebar.setFilter(ethnoFilter);
        syncTerrainEthno();
      }
      const g = hydrateGroup(selFocusId, ethnoLayer.dataset);
      hud.setSelectedCountry(g ? { name: g.name, hexColor: g.color } : null);
    } else {
      hud.setSelectedCountry(terrain.countriesById[selFocusId] || null);
    }
    wake(2.2);
  }

  function inspectEthnoCell(cell) {
    if (!ethnoLayer || !cell) return;
    const { sigId } = ethnoLayer.sampleAt(cell.lvl, cell.gx, cell.gy);
    const groups = resolveGroupsAtSignature(sigId, ethnoLayer.dataset);
    const country = cell.countryId ? terrain.countriesById[cell.countryId] : null;
    ethnoSidebar.setDrawerOpen(true);
    ethnoSidebar.setInspectedCell({
      countryName: country ? country.name : '',
      elevation: cell.elevation,
      groups,
    });
    wake(1.8);
  }

  mapEl.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    rig.zoomTo(rig.zoomGoal * Math.exp(-clamp(delta, -300, 300) * 0.0018), toNdc(e, tmpNdc), false);
  }, { capture: true, passive: false });

  canvas.addEventListener('pointermove', e => {
    if (dragStart && e.buttons === 0) dragStart = null;
    toNdc(e, pointer);
    pointerPx.x = e.clientX;
    pointerPx.y = e.clientY;
    pointerInside = true;
    pointerDirty = true;
    wake(0.8);
  });
  canvas.addEventListener('pointerleave', () => {
    pointerInside = false;
    pointerDirty = true;
    wake(0.8);
  });
  canvas.addEventListener('pointerdown', e => {
    rig.cancelResetFlight();
    rig.clearZoomAnchor();
    dragStart = { x: e.clientX, y: e.clientY };
    wake(0.8);
  });
  addEventListener('pointerup', e => {
    if (!dragStart) return;
    const prev = dragStart;
    dragStart = null;
    pointerDirty = true;
    wake(0.8);
    if (e.target !== canvas || e.button !== 0) return;
    if (Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 5) return;

    const ndc = toNdc(e, tmpNdc);

    // 2D Genome Plane click: focus on real gnomAD HGDP+1KG population marker
    if (morphCurrent > 0.35 && genomeOverlay) {
      const popHit = genomeOverlay.pickPopulation(ndc, camera, morphCurrent, axisXCurrent, axisZCurrent);
      if (popHit) {
        genomeOverlay.setSelectedPopulation(popHit.idx, axisXCurrent, axisZCurrent, morphCurrent);
        rig.flyTo(popHit.pos.x, popHit.pos.z, Math.max(camera.zoom, 2.4));
      } else {
        genomeOverlay.setSelectedPopulation(-1, axisXCurrent, axisZCurrent, morphCurrent);
        hud.setSelectedCountry(null);
      }
      wake(1.4);
      return;
    }

    const cell = pick(ndc);
    if (mapMode === 'ethnicity') {
      if (cell && cell.focusId) {
        lockFocus(cell);
        inspectEthnoCell(cell);
      } else if (selFocusId) {
        clearSelection();
      } else {
        ethnoSidebar.setInspectedCell(null);
      }
    } else if (cell && cell.focusId) {
      lockFocus(cell);
    } else {
      clearSelection();
    }
  });
  addEventListener('pointercancel', () => { dragStart = null; pointerDirty = true; wake(0.6); });
  addEventListener('blur', () => { dragStart = null; pointerInside = false; pointerDirty = true; wake(0.6); });

  canvas.addEventListener('dblclick', e => rig.zoomTo(rig.zoomGoal * 2.4, toNdc(e, tmpNdc), true));
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === '+' || e.key === '=') rig.zoomTo(rig.zoomGoal * 1.85, null, true);
    else if (e.key === '-' || e.key === '_') rig.zoomTo(rig.zoomGoal / 1.85, null, true);
    else if (e.key === '0') resetView();
    else if (e.key === '1') setMapMode('ethnicity');
    else if (e.key === '2') setMapMode('terrain');
    else if (e.key === '3' || e.key === 'g' || e.key === 'G') setMapMode(mapMode === 'genome' ? 'ethnicity' : 'genome');
    else if (e.key === 'b' || e.key === 'B') setBordersOn(!bordersOn);
    else if (e.key === 'Escape') clearSelection();
    else if (e.key.startsWith('Arrow')) wake(1.2);
  });

  function afterSoftwareDraw(cb) {
    const gl = renderer.getContext();
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        setTimeout(cb, 80);
      }
    };
    setTimeout(poll, 5);
  }

  function frame() {
    rafId = 0;
    inFrame = true;
    const time = nowSec();
    const dt = clamp(time - lastFrameSec, 1 / 240, 1 / 20);
    lastFrameSec = time;
    shared.uTime.value = time;

    // Smoothly animate Geography <-> 2D Genome Plane morph & PCA plane axis vectors
    if (morphAnim) {
      const rawT = clamp((time - morphAnim.start) / morphAnim.duration, 0, 1);
      morphCurrent = lerp(morphAnim.from, morphAnim.to, easeInOutCubic(rawT));
      if (rawT >= 1) {
        morphCurrent = morphAnim.to;
        morphAnim = null;
      }
    }
    const morphDiff = Math.abs(morphTarget - morphCurrent);
    const vec4Diff = (a, b) =>
      Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) + Math.abs(a.w - b.w);
    const axisDiff = vec4Diff(axisXCurrent, axisXTarget) + vec4Diff(axisZCurrent, axisZTarget);
    if (axisDiff > 1e-4) {
      const k = damp(dt, 5.2);
      axisXCurrent.lerp(axisXTarget, k);
      axisZCurrent.lerp(axisZTarget, k);
      if (vec4Diff(axisXCurrent, axisXTarget) + vec4Diff(axisZCurrent, axisZTarget) < 6e-4) {
        axisXCurrent.copy(axisXTarget);
        axisZCurrent.copy(axisZTarget);
      }
    }
    shared.uGenomeMorph.value = morphCurrent;
    shared.uGenomeAxisX.value.copy(axisXCurrent);
    shared.uGenomeAxisZ.value.copy(axisZCurrent);

    // Fade ocean grid smoothly as voxels glide onto the flat 2D genetic plane
    const oceanAlpha = 1 - smoothstep(morphCurrent, 0.04, 0.52);
    ocean.material.opacity = oceanAlpha;
    ocean.material.depthWrite = oceanAlpha > 0.95;
    ocean.visible = oceanAlpha > 0.005;

    const cam = rig.step(dt, time);
    let didRender = false;
    let keepAnimating = false;

    if (terrain) {
      const inGenomeSpace = morphCurrent > 0.005 || morphTarget > 0.005;
      terrain.setGenomeMorph(inGenomeSpace);

      const terrainActive = terrain.update({
        zoom: camera.zoom,
        zoomGoal: rig.zoomGoal,
        zooming: cam.zoomingFast,
        center: controls.target,
        focus: rig.focusWorld,
        halfX: cam.halfX,
        halfZ: cam.halfZ,
        time,
        forceBase: cam.inResetFlight || inGenomeSpace,
      });

      let cell = hoverCell;
      if (morphCurrent > 0.35) {
        cell = null;
        if (!pointerInside || dragStart || cam.inFlight) {
          hoverGnomadPop = null;
        } else if (pointerDirty || cam.cameraMoved) {
          const hit = genomeOverlay
            ? genomeOverlay.pickPopulation(pointer, camera, morphCurrent, axisXCurrent, axisZCurrent)
            : null;
          hoverGnomadPop = hit ? hit.pop : null;
          pointerDirty = false;
        }
        canvas.style.cursor = hoverGnomadPop ? 'pointer' : '';
      } else {
        hoverGnomadPop = null;
        if (!pointerInside || cam.inFlight || cam.zoomingFast) {
          cell = null;
          pointerDirty = false;
        } else if (!dragStart) {
          if (
            pointerDirty ||
            cam.cameraMoved ||
            terrainActive ||
            shared.uFocusAmt.value > 0.01 ||
            shared.uPushWeightCurr.value > 0.006 ||
            shared.uPushWeightPrev.value > 0.006
          ) {
            cell = pick(pointer);
            pointerDirty = false;
          }
        }
      }

      if (cell?.key !== hoverCell?.key) {
        if (cell && (!hoverCell || hoverAmt.x < 0.05)) {
          terrain.samplePush(cell.cx, cell.cz, cell.focusId || 0, tmpPush);
          hoverPos.set(cell.cx + tmpPush.x, cell.cz + tmpPush.y);
        }
        if (cell && hoverCell) hoverAmt.v += 2.2;
        hoverCell = cell;
        if (cell) {
          if (mapMode === 'ethnicity' && ethnoLayer) {
            const primaryGid = cell.focusId || 0;
            const g = primaryGid ? ethnoLayer.dataset.groups[primaryGid - 1] : null;
            tmpColor.set(g ? g[6] : '#b79be8');
          } else {
            tmpColor.set(altitudeTintHex(biomes[cell.cover].color, cell.elevation));
          }
        }
      }
      if (morphCurrent <= 0.35) {
        canvas.style.cursor = hoverCell ? 'pointer' : (selFocusId ? 'zoom-out' : '');
      }

      hoverAmt.target = hoverCell && morphCurrent <= 0.15 ? 1 : 0;
      if (hoverCell && morphCurrent <= 0.15) {
        terrain.samplePush(hoverCell.cx, hoverCell.cz, hoverCell.focusId || 0, tmpPush);
        hoverTarget.set(hoverCell.cx + tmpPush.x, hoverCell.cz + tmpPush.y);
        hoverPos.lerp(hoverTarget, damp(dt, 28));
      }
      shared.uHover.value.copy(hoverPos);
      shared.uHoverAmt.value = Math.max(0, hoverAmt.step(dt));

      // Unified hover isolation, plate lift, harmonic parting, and click-to-lock (paused in 3D Genome Cloud)
      const targetFocusId = morphCurrent > 0.15 ? 0 : (selFocusId || (hoverCell?.focusId || 0));
      if (targetFocusId > 0) shared.uFocusCountry.value = targetFocusId;

      const focusTarget = targetFocusId > 0 ? 1 : 0;
      const lockedTarget = morphCurrent > 0.15 ? 0 : (selFocusId > 0 ? 1 : 0);
      const seamTarget = bordersOn ? 1 : 0;

      shared.uFocusAmt.value = lerp(shared.uFocusAmt.value, focusTarget, damp(dt, targetFocusId > 0 ? 11 : 7.5));
      if (focusTarget === 0 && shared.uFocusAmt.value < 0.008) {
        shared.uFocusAmt.value = 0;
        shared.uFocusCountry.value = 0;
      }
      shared.uLockedAmt.value = lerp(shared.uLockedAmt.value, lockedTarget, damp(dt, 12));
      if (Math.abs(shared.uLockedAmt.value - lockedTarget) < 0.005) shared.uLockedAmt.value = lockedTarget;

      shared.uBorderSeam.value = lerp(shared.uBorderSeam.value, seamTarget, damp(dt, 12));
      if (Math.abs(shared.uBorderSeam.value - seamTarget) < 0.004) shared.uBorderSeam.value = seamTarget;

      const hoverDetail = clamp(Math.log(Math.max(1, camera.zoom)) / Math.log(MAX_ZOOM), 0, 1);
      const zoomedOutWeight = Math.pow(1 - hoverDetail, 1.35);
      shared.uHoverCore.value = lerp(0.58, 1.45, zoomedOutWeight);
      shared.uHoverSpread.value = lerp(1.6, 4.4, zoomedOutWeight);
      shared.uHoverScale.value = lerp(0.16, 0.44, zoomedOutWeight);
      shared.uHoverLift.value = lerp(0.85, 2.2, zoomedOutWeight);

      const activeFocusId = shared.uFocusCountry.value;
      let focusIsEnclave = false;
      let focusCx = NaN;
      let focusCz = NaN;
      if (activeFocusId > 0) {
        if (mapMode === 'ethnicity' && ethnoLayer) {
          const g = ethnoLayer.dataset.groups[activeFocusId - 1];
          if (g && g[7] > 0) {
            focusIsEnclave = g[7] < 450;
            focusCx = g[8];
            focusCz = g[9];
          }
        } else {
          focusIsEnclave = terrain.isEnclave(activeFocusId);
          const entry = terrain.countriesById[activeFocusId];
          if (entry && entry.cellCount > 0) {
            focusCx = entry.cx;
            focusCz = entry.cz;
          }
        }
      }

      const plateLiftTarget = focusIsEnclave ? lerp(0.95, 2.75, zoomedOutWeight) : lerp(0.55, 1.65, zoomedOutWeight);
      shared.uPlateLift.value = lerp(shared.uPlateLift.value, plateLiftTarget, damp(dt, 14));

      if (Number.isFinite(focusCx) && Number.isFinite(focusCz)) {
        const kCenter = shared.uFocusAmt.value < 0.12 ? 1 : damp(dt, 14);
        let dcx = focusCx - shared.uFocusCenter.value.x;
        dcx -= Math.round(dcx / width) * width;
        shared.uFocusCenter.value.x += dcx * kCenter;
        shared.uFocusCenter.value.y = lerp(shared.uFocusCenter.value.y, focusCz, kCenter);
      }

      const basePush = lerp(0.65, 2.35, zoomedOutWeight) * lerp(1.0, 1.28, shared.uLockedAmt.value);
      const pushSettling = terrain.updatePush(dt, targetFocusId, basePush);

      const pulse = 0.9 + 0.1 * Math.sin(time * 4.2);
      hoverHalo.visible = shared.uHoverAmt.value > 0.01 && !!hoverCell && morphCurrent < 0.15;
      if (hoverHalo.visible) {
        const s = hoverCell.scale;
        const bs = hoverCell.baseScale || s;
        const pLift = activePlateLiftCells(hoverCell.focusId);
        hoverHalo.position.set(
          hoverPos.x,
          hoverCell.top + (pLift + shared.uHoverLift.value * 0.22 * shared.uHoverAmt.value) / bs + 0.04,
          hoverPos.y,
        );
        hoverHalo.scale.setScalar((lerp(2.2, 6.2, zoomedOutWeight) + 0.25 * pulse) / s);
        hoverHalo.material.opacity = lerp(0.24, 0.34, zoomedOutWeight) * pulse * Math.min(1, shared.uHoverAmt.value);
        hoverHalo.material.color.copy(tmpColor);
      }

      if (genomeOverlay) {
        genomeOverlay.update({
          morph: morphCurrent,
          axisX: axisXCurrent,
          axisZ: axisZCurrent,
          planeId: activePlaneId,
          camera,
        });
      }

      hud.updateScale(controls.target.z, terrain.scale, {
        morph: morphCurrent,
        planeId: activePlaneId,
        genomeMeta: genome ? genome.atlas.meta : null,
      });

      tooltip.update({
        cell: hoverCell,
        gnomadPop: hoverGnomadPop,
        regionsById,
        countriesById: terrain.countriesById,
        ethnoLayer: mapMode === 'ethnicity' ? ethnoLayer : null,
        genome,
        pointerPx,
        visible: pointerInside && !dragStart && !cam.inFlight && !cam.zoomingFast,
        dt,
      });

      const settlingModes =
        pushSettling ||
        cam.tiltSettling ||
        morphDiff > 1e-4 ||
        axisDiff > 1e-4 ||
        Math.abs(shared.uBorderSeam.value - seamTarget) > 0.004 ||
        Math.abs(shared.uFocusAmt.value - focusTarget) > 0.005 ||
        Math.abs(shared.uLockedAmt.value - lockedTarget) > 0.005;

      keepAnimating =
        cam.cameraMoved ||
        terrainActive ||
        cam.zoomSettling ||
        time < awakeUntil ||
        cam.inFlight ||
        !hoverAmt.settled ||
        settlingModes ||
        shared.uFocusAmt.value > 0.005 ||
        hoverHalo.visible ||
        time - shared.uRipple.value.z < 3 ||
        time - shared.uModeWave.value.z < 0.75 ||
        time - terrain.appearTime < 1.2;

      if (keepAnimating || forceRenderNext) {
        forceRenderNext = false;
        renderer.render(scene, camera);
        didRender = true;
      }
    } else if (time < awakeUntil || forceRenderNext) {
      forceRenderNext = false;
      renderer.render(scene, camera);
      didRender = true;
      keepAnimating = time < awakeUntil;
    }

    inFrame = false;

    if (keepAnimating) {
      if (isSoftwareGl && didRender) {
        swBusy = true;
        afterSoftwareDraw(() => {
          swBusy = false;
          ensureLoop(false);
        });
      } else {
        ensureLoop(false);
      }
    }
  }

  const handleResize = () => {
    rig.resize();
    tooltip.markSizeDirty();
    forceRenderNext = true;
  };
  addEventListener('resize', handleResize);
  handleResize();
  rig.setPose();

  const [loadedTerrain, loadedEthno, loadedGenome] = await Promise.all([
    createTerrain(scene),
    ethnoStore.loadLayer(ethnoLayerId),
    loadGenomeAtlas(),
  ]);
  terrain = loadedTerrain;
  ethnoLayer = loadedEthno;
  genome = loadedGenome;

  // Bind real gnomAD HGDP+1KG PCA DataTextures to GPU voxel shaders
  shared.uPca123.value = genome.pca123Tex;
  shared.uPca456.value = genome.pca456Tex;
  regionsById = Object.fromEntries(genome.atlas.regions.map(r => [r.id, r]));

  genomeOverlay = createGenomeOverlay({
    scene,
    atlas: genome.atlas,
    onSelectRegion(region) {
      genomeOverlay.getRegionPlanePos(region, axisXCurrent, axisZCurrent, tmpFocusVec);
      rig.flyTo(tmpFocusVec.x, tmpFocusVec.z, 2.1);
      hud.setSelectedCountry({
        name: `${region.name} · ${region.n.toLocaleString()} genomes`,
        hexColor: region.color,
      });
      wake(1.6);
    },
    onSelectPopulation(pop) {
      hud.setSelectedCountry({
        name: `${pop.id} · ${pop.region} (n=${pop.n})`,
        hexColor: pop.color,
      });
      wake(1.2);
    },
  });

  ethnoSidebar.setMapMode(mapMode);
  ethnoSidebar.setActiveLayer(ethnoLayerId, ethnoLayer.dataset);
  syncTerrainEthno();
  if (!isSoftwareGl) terrain.prewarm(renderer, camera);

  hud.hideStatus();
  forceRenderNext = true;
  wake(2.8);
}

start().catch(error => {
  console.error(error);
  const el = document.querySelector('#status span');
  if (el) el.textContent = 'The map could not load. Check WebGL support and reload.';
});
