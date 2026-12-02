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

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const damp = (dt, rate) => 1 - Math.exp(-dt * rate);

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
  const { renderer, canvas, scene, camera, controls, hoverHalo } = createScene(mapEl, isSoftwareGl);

  const t0 = performance.now() * 0.001;
  const nowSec = () => performance.now() * 0.001 - t0;

  let terrain = null;
  let bordersOn = true;
  let selFocusId = 0;
  let hoverCell = null;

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
    if (prefersReducedMotion()) return;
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
    mapMode = nextMode;
    selFocusId = 0;
    hud.setSelectedCountry(null);
    resetFocusUniforms();
    ethnoSidebar.setMapMode(mapMode);
    syncTerrainEthno();
    triggerModeWave();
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
        // Offset slightly west so the target centers visually in the canvas area to the right of the drawer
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
    if (!cid || cid !== shared.uFocusCountry.value) return 0;
    return shared.uFocusAmt.value * shared.uPlateLift.value * lerp(1.0, 1.28, shared.uLockedAmt.value);
  }

  function pick(ndc) {
    if (!terrain) return null;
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
    const cell = pick(toNdc(e, tmpNdc));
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

    const cam = rig.step(dt, time);
    let didRender = false;
    let keepAnimating = false;

    if (terrain) {
      const terrainActive = terrain.update({
        zoom: camera.zoom,
        zoomGoal: rig.zoomGoal,
        zooming: cam.zoomingFast,
        center: controls.target,
        focus: rig.focusWorld,
        halfX: cam.halfX,
        halfZ: cam.halfZ,
        time,
        forceBase: cam.inResetFlight,
      });

      let cell = hoverCell;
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
        canvas.style.cursor = cell ? 'pointer' : (selFocusId ? 'zoom-out' : '');
      }

      hoverAmt.target = hoverCell ? 1 : 0;
      if (hoverCell) {
        terrain.samplePush(hoverCell.cx, hoverCell.cz, hoverCell.focusId || 0, tmpPush);
        hoverTarget.set(hoverCell.cx + tmpPush.x, hoverCell.cz + tmpPush.y);
        hoverPos.lerp(hoverTarget, damp(dt, 28));
      }
      shared.uHover.value.copy(hoverPos);
      shared.uHoverAmt.value = Math.max(0, hoverAmt.step(dt));

      // Unified hover isolation, plate lift, harmonic parting, and click-to-lock for both Terrain and Ethno modes
      const targetFocusId = selFocusId || (hoverCell?.focusId || 0);
      if (targetFocusId > 0) shared.uFocusCountry.value = targetFocusId;

      const focusTarget = targetFocusId > 0 ? 1 : 0;
      const lockedTarget = selFocusId > 0 ? 1 : 0;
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
      hoverHalo.visible = shared.uHoverAmt.value > 0.01 && !!hoverCell;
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

      hud.updateScale(controls.target.z, terrain.scale);
      tooltip.update({
        cell: hoverCell,
        countriesById: terrain.countriesById,
        ethnoLayer: mapMode === 'ethnicity' ? ethnoLayer : null,
        pointerPx,
        visible: pointerInside && !dragStart && !cam.inFlight && !cam.zoomingFast,
        dt,
      });

      const settlingModes =
        pushSettling ||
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

  const [loadedTerrain, loadedEthno] = await Promise.all([
    createTerrain(scene),
    ethnoStore.loadLayer(ethnoLayerId),
  ]);
  terrain = loadedTerrain;
  ethnoLayer = loadedEthno;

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
