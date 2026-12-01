import * as THREE from 'three';
import { width, biomes, altitudeTintHex } from './config/worldConfig.js';
import { createScene, detectSoftwareWebGL, MAX_ZOOM } from './scene/createScene.js';
import { createCameraRig } from './scene/cameraRig.js';
import { createTerrain } from './terrain/index.js';
import { shared } from './terrain/shaders.js';
import { createHud } from './ui/hud.js';
import { createTooltip } from './ui/tooltip.js';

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
  let selCountryId = 0;
  let hoverCell = null;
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
      if (terrain) terrain.shiftHorizontal(shiftX);
    },
  });

  function setBordersOn(next) {
    bordersOn = next;
    hud.setBordersActive(next);
    wake(0.8);
  }

  function clearSelection() {
    if (!selCountryId) return;
    selCountryId = 0;
    pointerDirty = true;
    hud.setSelectedCountry(null);
    wake(1.4);
  }

  function resetView() {
    clearSelection();
    if (rig.startResetFlight()) {
      hoverCell = null;
      hoverAmt.target = 0;
    }
  }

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
    return terrain.pickRay(origin, direction, selCountryId, activePlateLiftCells);
  }

  function selectCountry(cell) {
    const cid = cell.countryId || 0;
    if (!cid || selCountryId === cid) return;
    selCountryId = cid;
    terrain.samplePush(cell.cx, cell.cz, selCountryId, tmpPush);
    shared.uRipple.value.set(cell.cx + tmpPush.x, cell.cz + tmpPush.y, nowSec(), 1);
    hud.setSelectedCountry(terrain.countriesById[selCountryId] || null);
    wake(2.2);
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
    if (cell && cell.countryId) selectCountry(cell);
    else clearSelection();
  });
  addEventListener('pointercancel', () => { dragStart = null; pointerDirty = true; wake(0.6); });
  addEventListener('blur', () => { dragStart = null; pointerInside = false; pointerDirty = true; wake(0.6); });

  canvas.addEventListener('dblclick', e => rig.zoomTo(rig.zoomGoal * 2.4, toNdc(e, tmpNdc), true));
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === '+' || e.key === '=') rig.zoomTo(rig.zoomGoal * 1.85, null, true);
    else if (e.key === '-' || e.key === '_') rig.zoomTo(rig.zoomGoal / 1.85, null, true);
    else if (e.key === '0') resetView();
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
      if (!pointerInside || cam.inResetFlight || cam.zoomingFast) {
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
          terrain.samplePush(cell.cx, cell.cz, cell.countryId || 0, tmpPush);
          hoverPos.set(cell.cx + tmpPush.x, cell.cz + tmpPush.y);
        }
        if (cell && hoverCell) hoverAmt.v += 2.2;
        hoverCell = cell;
        if (cell) tmpColor.set(altitudeTintHex(biomes[cell.cover].color, cell.elevation));
        canvas.style.cursor = cell ? 'pointer' : (selCountryId ? 'zoom-out' : '');
      }

      hoverAmt.target = hoverCell ? 1 : 0;
      if (hoverCell) {
        terrain.samplePush(hoverCell.cx, hoverCell.cz, hoverCell.countryId || 0, tmpPush);
        hoverTarget.set(hoverCell.cx + tmpPush.x, hoverCell.cz + tmpPush.y);
        hoverPos.lerp(hoverTarget, damp(dt, 28));
      }
      shared.uHover.value.copy(hoverPos);
      shared.uHoverAmt.value = Math.max(0, hoverAmt.step(dt));

      // Country isolation, border seams & continuous parting field
      const targetFocusId = selCountryId || (hoverCell?.countryId || 0);
      if (targetFocusId > 0) shared.uFocusCountry.value = targetFocusId;

      const focusTarget = targetFocusId > 0 ? 1 : 0;
      const lockedTarget = selCountryId > 0 ? 1 : 0;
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

      const focusIsEnclave = shared.uFocusCountry.value > 0 && terrain.isEnclave(shared.uFocusCountry.value);
      const plateLiftTarget = focusIsEnclave ? lerp(0.95, 2.75, zoomedOutWeight) : lerp(0.55, 1.65, zoomedOutWeight);
      shared.uPlateLift.value = lerp(shared.uPlateLift.value, plateLiftTarget, damp(dt, 14));

      const focusEntry = shared.uFocusCountry.value > 0 ? terrain.countriesById[shared.uFocusCountry.value] : null;
      if (focusEntry && focusEntry.cellCount > 0) {
        const kCenter = shared.uFocusAmt.value < 0.12 ? 1 : damp(dt, 14);
        let dcx = focusEntry.cx - shared.uFocusCenter.value.x;
        dcx -= Math.round(dcx / width) * width;
        shared.uFocusCenter.value.x += dcx * kCenter;
        shared.uFocusCenter.value.y = lerp(shared.uFocusCenter.value.y, focusEntry.cz, kCenter);
      }

      const basePush = lerp(0.65, 2.35, zoomedOutWeight) * lerp(1.0, 1.28, shared.uLockedAmt.value);
      const pushSettling = terrain.updatePush(dt, targetFocusId, basePush);

      const pulse = 0.9 + 0.1 * Math.sin(time * 4.2);
      hoverHalo.visible = shared.uHoverAmt.value > 0.01 && !!hoverCell;
      if (hoverHalo.visible) {
        const s = hoverCell.scale;
        const bs = hoverCell.baseScale || s;
        const pLift = activePlateLiftCells(hoverCell.countryId);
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
        pointerPx,
        visible: pointerInside && !dragStart && !cam.inResetFlight && !cam.zoomingFast,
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
        cam.inResetFlight ||
        !hoverAmt.settled ||
        settlingModes ||
        shared.uFocusAmt.value > 0.005 ||
        hoverHalo.visible ||
        time - shared.uRipple.value.z < 3 ||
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

  terrain = await createTerrain(scene);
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
