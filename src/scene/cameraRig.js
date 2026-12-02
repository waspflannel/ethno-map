import * as THREE from 'three';
import { width, rows } from '../config/worldConfig.js';
import { MIN_ZOOM, MAX_ZOOM } from './createScene.js';
import { PLANE_HALF_X, PLANE_HALF_Z } from '../genome/genomeStore.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
const DIST = 900;
const TOPDOWN_ELEV = THREE.MathUtils.degToRad(86.5);
const GENOME_MIN_ZOOM = 0.52;
const GENOME_MAX_ZOOM = 14;
const GENOME_TRANSITION_SEC = 1.35;

export function createCameraRig({ camera, controls, renderer, nowSec, wake, onWrapShift }) {
  const mapElevationFor = zoom =>
    THREE.MathUtils.degToRad(lerp(66, 44, smooth(Math.log2(Math.max(zoom, MIN_ZOOM)), 0.4, 5.2)));

  let genomeMode = false;
  let genomeTilt = 0; // smoothly blended 0 (map tilt) -> 1 (clean top-down 2D plot)
  let tiltAnim = null;
  let elevation = mapElevationFor(1);
  let zoomGoal = 1;
  let logZoomVel = 0;
  let zoomStiffness = 88;
  let hasZoomAnchor = false;
  let resetFlight = null;

  let lastCamZoom = -1;
  let lastCamX = NaN;
  let lastCamZ = NaN;
  let lastElev = NaN;

  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const zoomAnchor = new THREE.Vector2();
  const zoomFocusWorld = new THREE.Vector3();
  const before = new THREE.Vector3();
  const after = new THREE.Vector3();

  function syncControlZoomBounds(allowCurrentZoom = false) {
    const baseMin = genomeMode ? GENOME_MIN_ZOOM : MIN_ZOOM;
    const baseMax = genomeMode ? GENOME_MAX_ZOOM : MAX_ZOOM;
    controls.minZoom = allowCurrentZoom ? Math.min(baseMin, camera.zoom) : baseMin;
    controls.maxZoom = allowCurrentZoom ? Math.max(baseMax, camera.zoom) : baseMax;
  }

  function ground(ndc, out) {
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(groundPlane, out);
  }

  function currentElevation() {
    return lerp(mapElevationFor(camera.zoom), TOPDOWN_ELEV, genomeTilt);
  }

  function setPose() {
    elevation = currentElevation();
    const t = controls.target;
    camera.position.set(t.x, t.y + DIST * Math.sin(elevation), t.z + DIST * Math.cos(elevation));
    camera.lookAt(t);
    camera.updateMatrixWorld();
  }

  function resize() {
    const w = innerWidth;
    const h = innerHeight;
    const hs = Math.sin(mapElevationFor(1));
    const fitHeight = Math.max(rows * hs * 0.76, width * 0.92 * h / w);
    camera.top = fitHeight / 2;
    camera.bottom = -camera.top;
    camera.right = fitHeight * w / h / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    wake(0.6);
  }

  function clampTarget() {
    controls.target.y = 0;

    if (genomeMode) {
      controls.target.x = clamp(controls.target.x, -PLANE_HALF_X * 1.18, PLANE_HALF_X * 1.18);
      controls.target.z = clamp(controls.target.z, -PLANE_HALF_Z * 1.22, PLANE_HALF_Z * 1.22);
      return;
    }

    const hz = camera.top / camera.zoom / Math.sin(elevation);
    const lz = Math.max(0, rows / 2 - hz * 0.6);
    controls.target.z = clamp(controls.target.z, -lz, lz);

    // Infinite East–West wrapping on geographic map: keep target.x inside [-width/2, +width/2)
    const halfW = width * 0.5;
    if (controls.target.x < -halfW || controls.target.x >= halfW) {
      const wrapped = ((((controls.target.x + halfW) % width) + width) % width) - halfW;
      const shiftX = wrapped - controls.target.x;
      controls.target.x = wrapped;
      camera.position.x += shiftX;
      if (controls._panWorldStart) controls._panWorldStart.x += shiftX;
      if (controls._lastPosition) controls._lastPosition.x += shiftX;
      if (controls._lastTargetPosition) controls._lastTargetPosition.x += shiftX;
      if (hasZoomAnchor) zoomFocusWorld.x += shiftX;
      if (resetFlight) resetFlight.fromTarget.x += shiftX;
      if (Number.isFinite(lastCamX)) lastCamX += shiftX;
      onWrapShift(shiftX);
    }
  }

  function cancelResetFlight() {
    if (resetFlight) {
      resetFlight = null;
      const minZ = genomeMode ? GENOME_MIN_ZOOM : MIN_ZOOM;
      const maxZ = genomeMode ? GENOME_MAX_ZOOM : MAX_ZOOM;
      zoomGoal = clamp(camera.zoom, minZ, maxZ);
      logZoomVel = 0;
      syncControlZoomBounds(true);
    }
  }

  function clearZoomAnchor() {
    hasZoomAnchor = false;
  }

  function genomeFitZoom() {
    const zx = (camera.right * 0.90) / PLANE_HALF_X;
    const zz = (camera.top * 0.84) / PLANE_HALF_Z;
    return clamp(Math.min(zx, zz), GENOME_MIN_ZOOM, 1.35);
  }

  function zoomTo(goal, anchor = null, buttonMode = false) {
    cancelResetFlight();
    const minZ = genomeMode ? GENOME_MIN_ZOOM : MIN_ZOOM;
    const maxZ = genomeMode ? GENOME_MAX_ZOOM : MAX_ZOOM;
    zoomGoal = clamp(goal, minZ, maxZ);
    zoomStiffness = buttonMode ? 96 : 112;
    if (anchor) {
      hasZoomAnchor = true;
      zoomAnchor.copy(anchor);
      ground(zoomAnchor, zoomFocusWorld);
    } else {
      hasZoomAnchor = false;
      zoomAnchor.set(0, 0);
      zoomFocusWorld.copy(controls.target);
    }
    wake(1.4);
  }

  function flyTo(targetX, targetZ, targetZoom = 4.0, durationOverride = null) {
    const minZ = genomeMode ? GENOME_MIN_ZOOM : MIN_ZOOM;
    const maxZ = genomeMode ? GENOME_MAX_ZOOM : MAX_ZOOM;
    const goalZoom = clamp(targetZoom, minZ, maxZ);
    const fromLogZ = Math.log(camera.zoom);
    const toLogZ = Math.log(goalZoom);
    let dx = targetX - controls.target.x;
    if (!genomeMode) dx -= Math.round(dx / width) * width;
    const destX = controls.target.x + dx;
    const dist = Math.hypot(dx, targetZ - controls.target.z);
    const duration =
      durationOverride != null
        ? durationOverride
        : clamp(0.46 + Math.abs(toLogZ - fromLogZ) * 0.08 + dist * 0.0022, 0.48, 0.90);
    resetFlight = {
      start: nowSec(),
      duration,
      fromLogZ,
      toLogZ,
      fromTarget: controls.target.clone(),
      toTarget: new THREE.Vector3(destX, 0, targetZ),
      toZoom: goalZoom,
      minZ: Math.min(camera.zoom, goalZoom, minZ),
      maxZ: Math.max(camera.zoom, goalZoom, maxZ),
      isReset: false,
    };
    zoomGoal = goalZoom;
    logZoomVel = 0;
    hasZoomAnchor = false;
    zoomFocusWorld.set(destX, 0, targetZ);
    syncControlZoomBounds(true);
    wake(duration + 0.5);
    return true;
  }

  function setGenomeMode(enabled) {
    const next = !!enabled;
    if (next === genomeMode) return;
    genomeMode = next;
    const targetTilt = genomeMode ? 1 : 0;
    const dur = Math.max(0.45, GENOME_TRANSITION_SEC * Math.abs(targetTilt - genomeTilt));
    tiltAnim = {
      start: nowSec(),
      duration: dur,
      from: genomeTilt,
      to: targetTilt,
    };
    syncControlZoomBounds(true);
    if (genomeMode) {
      flyTo(0, 0, genomeFitZoom(), dur);
    } else {
      flyTo(0, 0, 1.0, dur);
    }
  }

  function startResetFlight() {
    const minZ = genomeMode ? GENOME_MIN_ZOOM : MIN_ZOOM;
    const maxZ = genomeMode ? GENOME_MAX_ZOOM : MAX_ZOOM;
    const homeZ = genomeMode ? genomeFitZoom() : 1;
    const alreadyHome =
      Math.abs(camera.zoom - homeZ) < 0.01 &&
      controls.target.lengthSq() < 0.04;
    if (alreadyHome) return false;
    const fromLogZ = Math.log(camera.zoom);
    const toLogZ = Math.log(homeZ);
    const dist = controls.target.length();
    const duration = clamp(0.48 + Math.abs(toLogZ - fromLogZ) * 0.08 + dist * 0.0025, 0.52, 0.90);
    resetFlight = {
      start: nowSec(),
      duration,
      fromLogZ,
      toLogZ,
      fromTarget: controls.target.clone(),
      toTarget: new THREE.Vector3(0, 0, 0),
      toZoom: homeZ,
      minZ: Math.min(camera.zoom, homeZ, minZ),
      maxZ: Math.max(camera.zoom, homeZ, maxZ),
      isReset: true,
    };
    zoomGoal = homeZ;
    logZoomVel = 0;
    hasZoomAnchor = false;
    zoomFocusWorld.set(0, 0, 0);
    syncControlZoomBounds(true);
    wake(duration + 0.5);
    return true;
  }

  function step(dt, time) {
    let zoomingFast = false;

    // Smoothly tilt between cartographic elevation and crisp top-down 2D plot view
    let tiltSettling = false;
    if (tiltAnim) {
      const rawT = clamp((time - tiltAnim.start) / tiltAnim.duration, 0, 1);
      genomeTilt = lerp(tiltAnim.from, tiltAnim.to, easeInOutCubic(rawT));
      if (rawT >= 1) {
        genomeTilt = tiltAnim.to;
        tiltAnim = null;
      } else {
        tiltSettling = true;
      }
    }

    if (resetFlight) {
      const rawT = clamp((time - resetFlight.start) / resetFlight.duration, 0, 1);
      const zEase = easeInOutCubic(rawT);
      const pEase = easeOutCubic(rawT);
      camera.zoom = clamp(
        Math.exp(lerp(resetFlight.fromLogZ, resetFlight.toLogZ, zEase)),
        resetFlight.minZ,
        resetFlight.maxZ,
      );
      camera.updateProjectionMatrix();
      controls.target.set(
        lerp(resetFlight.fromTarget.x, resetFlight.toTarget.x, pEase),
        0,
        lerp(resetFlight.fromTarget.z, resetFlight.toTarget.z, pEase),
      );
      clampTarget();
      setPose();
      zoomingFast = true;
      if (rawT >= 1) {
        const finalZoom = resetFlight.toZoom;
        const finalTargetX = resetFlight.toTarget.x;
        const finalTargetZ = resetFlight.toTarget.z;
        resetFlight = null;
        zoomGoal = finalZoom;
        logZoomVel = 0;

        syncControlZoomBounds(false);
        const prevDamp = controls.enableDamping;
        controls.enableDamping = false;
        // Drain any pre-flight MapControls pan/zoom inertia before locking final pose
        controls.update();
        camera.zoom = finalZoom;
        camera.updateProjectionMatrix();
        controls.target.set(finalTargetX, 0, finalTargetZ);
        clampTarget();
        setPose();
        controls.update();
        controls.enableDamping = prevDamp;
      }
    } else {
      // Exact analytical critically-damped spring on log(zoom)
      const baseMin = genomeMode ? GENOME_MIN_ZOOM : MIN_ZOOM;
      const baseMax = genomeMode ? GENOME_MAX_ZOOM : MAX_ZOOM;
      const lz = Math.log(camera.zoom);
      const lg = Math.log(zoomGoal);
      const zoomDiff = lg - lz;
      if (Math.abs(zoomDiff) > 1e-4 || Math.abs(logZoomVel) > 1e-4) {
        const hadAnchor = hasZoomAnchor && ground(zoomAnchor, before);
        const omega = Math.sqrt(zoomStiffness);
        const exp = Math.exp(-omega * dt);
        const c1 = lz - lg;
        const c2 = logZoomVel + omega * c1;
        let nextLog = lg + (c1 + c2 * dt) * exp;
        logZoomVel = (logZoomVel - omega * c2 * dt) * exp;
        if (Math.abs(lg - nextLog) < 1.5e-3 && Math.abs(logZoomVel) < 1.5e-2) {
          nextLog = lg;
          logZoomVel = 0;
        }
        const safeMin = Math.min(baseMin, camera.zoom);
        const safeMax = Math.max(baseMax, camera.zoom);
        camera.zoom = clamp(Math.exp(nextLog), safeMin, safeMax);
        camera.updateProjectionMatrix();
        setPose();
        if (hadAnchor && ground(zoomAnchor, after)) {
          controls.target.add(before.sub(after));
        }
        zoomingFast = Math.abs(zoomDiff) > 0.06 || Math.abs(logZoomVel) > 0.35;
      }

      syncControlZoomBounds(camera.zoom < baseMin || camera.zoom > baseMax);
      const zoomBefore = camera.zoom;
      controls.update(dt);
      if (camera.zoom !== zoomBefore) {
        zoomGoal = camera.zoom;
        logZoomVel = 0;
        camera.updateProjectionMatrix();
      }
      clampTarget();
      setPose();
    }

    const cameraMoved =
      Math.abs(camera.zoom - lastCamZoom) > 1e-5 ||
      Math.abs(controls.target.x - lastCamX) > 1e-5 ||
      Math.abs(controls.target.z - lastCamZ) > 1e-5 ||
      Math.abs(elevation - lastElev) > 1e-5;
    if (cameraMoved) {
      lastCamZoom = camera.zoom;
      lastCamX = controls.target.x;
      lastCamZ = controls.target.z;
      lastElev = elevation;
    }

    const zoomSettling = Math.abs(Math.log(zoomGoal) - Math.log(camera.zoom)) > 1e-4 || Math.abs(logZoomVel) > 1e-4;
    return {
      cameraMoved,
      zoomingFast,
      zoomSettling,
      inResetFlight: !!resetFlight && !!resetFlight.isReset,
      inFlight: !!resetFlight,
      tiltSettling,
      halfX: camera.right / camera.zoom,
      halfZ: camera.top / camera.zoom / Math.sin(elevation),
    };
  }

  function rayFromNdc(ndc) {
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray;
  }

  return {
    resize,
    setPose,
    step,
    zoomTo,
    flyTo,
    startResetFlight,
    cancelResetFlight,
    clearZoomAnchor,
    setGenomeMode,
    rayFromNdc,
    get genomeMode() { return genomeMode; },
    get zoomGoal() { return zoomGoal; },
    get focusWorld() { return zoomFocusWorld; },
  };
}
