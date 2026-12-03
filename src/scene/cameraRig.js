import * as THREE from 'three';
import { width, rows } from '../config/worldConfig.js';
import { MIN_ZOOM, MAX_ZOOM } from './createScene.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
const DIST = 900;

export function createCameraRig({ camera, controls, renderer, nowSec, wake, onWrapShift }) {
  const elevationFor = zoom =>
    THREE.MathUtils.degToRad(lerp(66, 44, smooth(Math.log2(Math.max(zoom, MIN_ZOOM)), 0.4, 5.2)));

  let elevation = elevationFor(1);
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

  function ground(ndc, out) {
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(groundPlane, out);
  }

  function setPose() {
    elevation = elevationFor(camera.zoom);
    const t = controls.target;
    camera.position.set(t.x, t.y + DIST * Math.sin(elevation), t.z + DIST * Math.cos(elevation));
    camera.lookAt(t);
    camera.updateMatrixWorld();
  }

  function resize() {
    const w = innerWidth;
    const h = innerHeight;
    const hs = Math.sin(elevationFor(1));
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
      zoomGoal = clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM);
      logZoomVel = 0;
    }
  }

  function clearZoomAnchor() {
    hasZoomAnchor = false;
  }

  function zoomTo(goal, anchor = null, buttonMode = false) {
    cancelResetFlight();
    zoomGoal = clamp(goal, MIN_ZOOM, MAX_ZOOM);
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

  function flyTo(targetX, targetZ, targetZoom = 3.2, durationOverride = null) {
    const goalZoom = clamp(targetZoom, MIN_ZOOM, MAX_ZOOM);
    const fromLogZ = Math.log(camera.zoom);
    const toLogZ = Math.log(goalZoom);
    let dx = targetX - controls.target.x;
    dx -= Math.round(dx / width) * width;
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
      isReset: false,
    };
    zoomGoal = goalZoom;
    logZoomVel = 0;
    hasZoomAnchor = false;
    zoomFocusWorld.set(destX, 0, targetZ);
    wake(duration + 0.5);
    return true;
  }

  function startResetFlight() {
    const alreadyHome =
      Math.abs(camera.zoom - 1) < 0.01 &&
      Math.hypot(controls.target.x, controls.target.z) < 0.2;
    if (alreadyHome) return false;
    const fromLogZ = Math.log(camera.zoom);
    const dist = Math.hypot(controls.target.x, controls.target.z);
    const duration = clamp(0.48 + Math.abs(fromLogZ) * 0.08 + dist * 0.0025, 0.52, 0.90);
    resetFlight = {
      start: nowSec(),
      duration,
      fromLogZ,
      toLogZ: 0,
      fromTarget: controls.target.clone(),
      toTarget: new THREE.Vector3(0, 0, 0),
      toZoom: 1,
      isReset: true,
    };
    zoomGoal = 1;
    logZoomVel = 0;
    hasZoomAnchor = false;
    zoomFocusWorld.set(0, 0, 0);
    wake(duration + 0.5);
    return true;
  }

  function step(dt, time) {
    let zoomingFast = false;

    if (resetFlight) {
      const rawT = clamp((time - resetFlight.start) / resetFlight.duration, 0, 1);
      const zEase = easeInOutCubic(rawT);
      const pEase = easeOutCubic(rawT);
      camera.zoom = clamp(Math.exp(lerp(resetFlight.fromLogZ, resetFlight.toLogZ, zEase)), MIN_ZOOM, MAX_ZOOM);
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

        const prevDamp = controls.enableDamping;
        controls.enableDamping = false;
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
        camera.zoom = clamp(Math.exp(nextLog), MIN_ZOOM, MAX_ZOOM);
        camera.updateProjectionMatrix();
        setPose();
        if (hadAnchor && ground(zoomAnchor, after)) {
          controls.target.add(before.sub(after));
        }
        zoomingFast = Math.abs(zoomDiff) > 0.06 || Math.abs(logZoomVel) > 0.35;
      }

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
    rayFromNdc,
    get zoomGoal() { return zoomGoal; },
    get focusWorld() { return zoomFocusWorld; },
  };
}
