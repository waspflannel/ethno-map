import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';

import {
  createTerrain,
  width,
  rows,
  bounds,
  biomes,
  COUNTRY_PALETTE,
  elevationBandFor,
  altitudeTintHex,
  latFromWorldZ,
  countryPush,
  shared,
} from './terrain.js';

const $ = selector => document.querySelector(selector);
const status = $('#status');
const MIN_ZOOM = 0.72;
const MAX_ZOOM = 220;

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (dt, rate) => 1 - Math.exp(-dt * rate);
const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);

const isSoftwareGl = (() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
})();

/** Under-damped spring for tactile hover & click response. */
function spring(stiffness = 220, damping = 15) {
  return {
    x: 0, v: 0, target: 0,
    step(dt) {
      this.v += (this.target - this.x) * stiffness * dt;
      this.v *= Math.exp(-damping * dt);
      this.x += this.v * dt;
      return this.x;
    },
    get settled() { return Math.abs(this.target - this.x) < 1e-3 && Math.abs(this.v) < 1e-3; },
  };
}

function glowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  // Hollow luminous ring so hovered voxels stay crisp and never get washed out white
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.20, size / 2, size / 2, size * 0.49);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
  g.addColorStop(0.32, 'rgba(255, 255, 255, 0.06)');
  g.addColorStop(0.56, 'rgba(255, 255, 255, 0.82)');
  g.addColorStop(0.74, 'rgba(255, 255, 255, 0.22)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function oceanTexture(maxAnisotropy) {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Horizontally seamless dusk plum-obsidian bathymetric backdrop that tiles cleanly East–West
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0.0, '#09050e');
  g.addColorStop(0.24, '#120a1b');
  g.addColorStop(0.49, '#21122d');
  g.addColorStop(0.76, '#120a1b');
  g.addColorStop(1.0, '#09050e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(206, 152, 232, 0.05)';
  ctx.lineWidth = 1;
  const step = size / 32;
  ctx.beginPath();
  for (let i = 0; i < 32; i++) {
    const p = i * step + 0.5;
    ctx.moveTo(p, 0); ctx.lineTo(p, size);
    if (i > 0) {
      ctx.moveTo(0, p); ctx.lineTo(size, p);
    }
  }
  ctx.stroke();

  // Subtle horizontal latitude reference parallels (equator & tropics) that wrap seamlessly
  ctx.strokeStyle = 'rgba(228, 156, 184, 0.055)';
  for (const frac of [0.36, 0.50, 0.64]) {
    const y = Math.round(size * frac) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.repeat.set(6, 1);
  texture.anisotropy = maxAnisotropy;
  return texture;
}

async function start() {
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  // Cap DPR at 1.5 for crisp edges with 44% fewer fragment invocations on Retina displays
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(devicePixelRatio, 1.5));

  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'World terrain. Use arrow keys to pan, plus and minus to zoom.');
  const mapEl = $('#map');
  mapEl.append(canvas);

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    status.hidden = false;
    status.classList.remove('done');
    status.querySelector('span').textContent = 'Graphics context paused. Restoring view…';
  });
  canvas.addEventListener('webglcontextrestored', () => {
    status.classList.add('done');
    setTimeout(() => (status.hidden = true), 500);
    wake(1.5);
  });

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0612');

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4000);
  const controls = new MapControls(camera, canvas);
  controls.enableRotate = false;
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.minZoom = MIN_ZOOM;
  controls.maxZoom = MAX_ZOOM;
  controls.listenToKeyEvents(canvas);

  // Calibrated raking sunset key + lavender-plum ambient fill + amethyst rim light to sculpt 3D cliffs
  scene.add(new THREE.HemisphereLight(0xd9c2f5, 0x3b1b3a, 1.08));
  const sun = new THREE.DirectionalLight(0xffd6b3, 1.95);
  sun.position.set(-8.5, 7.2, 4.5);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xa374ed, 0.85);
  rim.position.set(7.5, 3.5, -5.5);
  scene.add(rim);

  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 6, rows * 4).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: oceanTexture(renderer.capabilities.getMaxAnisotropy()) }),
  );
  ocean.position.y = -0.02;
  scene.add(ocean);

  const haloTexture = glowTexture();
  const makeHalo = () => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: haloTexture,
        transparent: true,
        blending: THREE.NormalBlending,
        depthTest: true,
        depthWrite: false,
        opacity: 0,
      }),
    );
    mesh.renderOrder = 8;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  };
  const hoverHalo = makeHalo();

  // Monotonic app clock (seconds since start) — never falls stale when the loop sleeps while idle.
  const t0 = performance.now() * 0.001;
  const nowSec = () => performance.now() * 0.001 - t0;

  // ---------- camera ----------
  const elevationFor = zoom => THREE.MathUtils.degToRad(lerp(66, 44, smooth(Math.log2(Math.max(zoom, MIN_ZOOM)), 0.4, 5.2)));
  let elevation = elevationFor(1);
  const DIST = 900;
  function setPose() {
    elevation = elevationFor(camera.zoom);
    const t = controls.target;
    camera.position.set(t.x, t.y + DIST * Math.sin(elevation), t.z + DIST * Math.cos(elevation));
    camera.lookAt(t);
    camera.updateMatrixWorld();
  }

  const raycaster = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function ground(ndc, out) {
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(groundPlane, out);
  }

  let forceRenderNext = true;
  function resize() {
    const w = innerWidth, h = innerHeight;
    const hs = Math.sin(elevationFor(1));
    // Spacious default framing: prioritize accurate, well-spaced continents over squeezing poles to poles
    const fitHeight = Math.max(rows * hs * 0.76, width * 0.92 * h / w);
    camera.top = fitHeight / 2;
    camera.bottom = -camera.top;
    camera.right = fitHeight * w / h / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    tip.sizeDirty = true;
    forceRenderNext = true;
    wake(0.6);
  }

  function clampTarget() {
    const hz = camera.top / camera.zoom / Math.sin(elevation);
    const lz = Math.max(0, rows / 2 - hz * 0.6);
    controls.target.z = clamp(controls.target.z, -lz, lz);
    controls.target.y = 0;

    // Infinite East–West wrapping: keep target.x inside [-width/2, +width/2) seamlessly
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
      if (hoverCell) hoverCell.cx += shiftX;
      hoverPos.x += shiftX;
      hoverTarget.x += shiftX;
      shared.uHover.value.x += shiftX;
      shared.uRipple.value.x += shiftX;
      if (Number.isFinite(lastCamX)) lastCamX += shiftX;
      if (terrain) terrain.shiftHorizontal(shiftX);
    }
  }

  // ---------- buttery zoom & dedicated smooth reset flight ----------
  let zoomGoal = 1;
  let logZoomVel = 0;
  let zoomStiffness = 88;
  const zoomAnchor = new THREE.Vector2();
  const zoomFocusWorld = new THREE.Vector3();
  let resetFlight = null; // { start, duration, fromLogZ, fromTarget }

  function cancelResetFlight() {
    if (!resetFlight) return;
    resetFlight = null;
    zoomGoal = camera.zoom;
    logZoomVel = 0;
  }

  let hasZoomAnchor = false;
  function zoomTo(goal, anchor, buttonMode = false) {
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

  function resetView() {
    clearSelection();
    const alreadyHome = Math.abs(camera.zoom - 1) < 0.01 && controls.target.lengthSq() < 0.04;
    if (alreadyHome) return;

    const fromLogZ = Math.log(camera.zoom);
    const dist = controls.target.length();
    // Scale duration organically with how far zoomed/panned we are (0.55s – 0.90s)
    const duration = clamp(0.50 + Math.abs(fromLogZ) * 0.08 + dist * 0.0025, 0.55, 0.92);

    resetFlight = {
      start: nowSec(),
      duration,
      fromLogZ,
      fromTarget: controls.target.clone(),
    };
    zoomGoal = 1;
    logZoomVel = 0;
    hasZoomAnchor = false;
    zoomFocusWorld.set(0, 0, 0);
    // Clear any hover state immediately so the flight is clean
    hoverCell = null;
    hoverAmt.target = 0;
    wake(duration + 0.5);
  }

  const pointer = new THREE.Vector2();
  const tmpNdc = new THREE.Vector2();
  let pointerInside = false;
  let pointerDirty = false;
  const pointerPx = { x: 0, y: 0 };
  const toNdc = (e, out = tmpNdc) => out.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);

  mapEl.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    zoomTo(zoomGoal * Math.exp(-clamp(delta, -300, 300) * 0.0018), toNdc(e, tmpNdc), false);
  }, { capture: true, passive: false });

  $('#plus').onclick = () => zoomTo(zoomGoal * 1.85, null, true);
  $('#minus').onclick = () => zoomTo(zoomGoal / 1.85, null, true);
  $('#reset').onclick = resetView;

  // IMPORTANT: wrap wake() in an arrow function so the MapControls event object is never passed as `seconds`.
  controls.addEventListener('start', () => {
    cancelResetFlight();
    hasZoomAnchor = false;
    wake(1.2);
  });
  controls.addEventListener('change', () => wake(1.2));

  // ---------- picking, border seam toggle & interaction ----------
  let terrain = null;
  let bordersOn = true;
  let hoverCountryId = 0;
  let selCountryId = 0;
  const bordersBtn = $('#toggle-borders');
  const countryChip = $('#country-chip');
  const countryChipName = $('#country-chip-name');

  function setBordersOn(next) {
    bordersOn = next;
    bordersBtn.classList.toggle('active', next);
    bordersBtn.setAttribute('aria-pressed', String(next));
    wake(0.8);
  }
  bordersBtn.onclick = () => setBordersOn(!bordersOn);
  $('#country-clear').onclick = () => clearSelection();

  function updateCountryChip() {
    const country = selCountryId && terrain ? terrain.countriesById[selCountryId] : null;
    if (!country) {
      countryChip.hidden = true;
      return;
    }
    countryChip.style.setProperty('--country-swatch', COUNTRY_PALETTE[country.color]);
    countryChipName.textContent = country.name;
    countryChip.hidden = false;
  }

  function activePlateLiftCells(cid) {
    if (!cid || cid !== shared.uFocusCountry.value) return 0;
    return shared.uFocusAmt.value * shared.uPlateLift.value * lerp(1.0, 1.28, shared.uLockedAmt.value);
  }

  function pick(ndc) {
    if (!terrain) return null;
    raycaster.setFromCamera(ndc, camera);
    const { origin, direction } = raycaster.ray;
    return terrain.pickRay(origin, direction, selCountryId, activePlateLiftCells);
  }

  let hoverCell = null;
  const hoverAmt = spring(235, 14);
  const hoverPos = new THREE.Vector2(1e5, 1e5);

  let down = null;
  canvas.addEventListener('pointermove', e => {
    if (down && e.buttons === 0) down = null;
    toNdc(e, pointer);
    pointerPx.x = e.clientX; pointerPx.y = e.clientY;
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
    cancelResetFlight();
    hasZoomAnchor = false;
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
    wake(0.8);
  });
  const handlePointerRelease = e => {
    if (!down) return;
    const prevDown = down;
    down = null;
    pointerDirty = true;
    wake(0.8);
    if (e.target !== canvas) return;
    const moved = Math.hypot(e.clientX - prevDown.x, e.clientY - prevDown.y);
    if (moved > 5 || e.button !== 0) return;
    const cell = pick(toNdc(e, tmpNdc));
    if (cell && cell.countryId) select(cell);
    else clearSelection();
  };
  addEventListener('pointerup', handlePointerRelease);
  addEventListener('pointercancel', () => { down = null; pointerDirty = true; wake(0.6); });
  addEventListener('blur', () => { down = null; pointerInside = false; pointerDirty = true; wake(0.6); });

  canvas.addEventListener('dblclick', e => {
    zoomTo(zoomGoal * 2.4, toNdc(e, tmpNdc), true);
  });
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === '+' || e.key === '=') zoomTo(zoomGoal * 1.85, null, true);
    else if (e.key === '-' || e.key === '_') zoomTo(zoomGoal / 1.85, null, true);
    else if (e.key === '0') resetView();
    else if (e.key === 'b' || e.key === 'B') setBordersOn(!bordersOn);
    else if (e.key === 'Escape') clearSelection();
    else if (e.key.startsWith('Arrow')) wake(1.2);
  });

  function select(cell) {
    const cid = cell.countryId || 0;
    if (!cid) return;
    const changed = selCountryId !== cid;
    selCountryId = cid;
    if (changed) {
      const p = countryPush[selCountryId];
      const sx = cell.cx + (p ? p.x : 0);
      const sz = cell.cz + (p ? p.y : 0);
      shared.uRipple.value.set(sx, sz, nowSec(), 1);
      updateCountryChip();
      wake(2.2);
    }
  }
  function clearSelection() {
    if (!selCountryId) return;
    selCountryId = 0;
    pointerDirty = true;
    updateCountryChip();
    wake(1.4);
  }

  // ---------- Minimal HUD (Top voxel scale + ephemeral hover tooltip) ----------
  const scaleReadout = $('#voxel-scale');
  const tooltip = $('#tooltip');
  const countryRowEl = tooltip.querySelector('[data-country-row]');
  const countryNameEl = tooltip.querySelector('[data-country]');
  const tipNameEl = tooltip.querySelector('[data-name]');
  const tipElevEl = tooltip.querySelector('[data-elev]');
  const tip = { x: 0, y: 0, w: 204, h: 72, shown: false, placed: false, key: '', sizeDirty: true };
  const fmtElevation = e => e >= 255 ? '8,000+ m' : `${(e * 32).toLocaleString()} m`;
  const fmtKm = km => km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
  let lastScaleText = '';

  function fillTooltip(cell) {
    const country = cell.countryId && terrain ? terrain.countriesById[cell.countryId] : null;
    if (country) {
      countryRowEl.hidden = false;
      countryRowEl.style.setProperty('--country-swatch', COUNTRY_PALETTE[country.color]);
      countryNameEl.textContent = country.name;
    } else {
      countryRowEl.hidden = true;
    }
    const biome = biomes[cell.cover];
    const band = elevationBandFor(cell.elevation);
    const subColor = altitudeTintHex(biome.color, cell.elevation);
    tooltip.style.setProperty('--swatch', subColor);
    tipNameEl.textContent = biome.name;
    tipElevEl.textContent = `${fmtElevation(cell.elevation)} · ${band.name}`;
    tip.sizeDirty = true;
  }

  function updateScale() {
    const lat = latFromWorldZ(controls.target.z);
    const cellDeg = (bounds.east - bounds.west) / (width * terrain.scale);
    const km = cellDeg * 111.32 * Math.max(0.12, Math.cos(THREE.MathUtils.degToRad(lat)));
    const text = `1 voxel ≈ ${fmtKm(km)}`;
    if (text !== lastScaleText) {
      lastScaleText = text;
      scaleReadout.textContent = text;
    }
  }

  function updateTooltip(dt, zoomingFast) {
    const show = !!hoverCell && pointerInside && !down && !resetFlight && !zoomingFast;
    if (show && hoverCell.key !== tip.key) {
      tip.key = hoverCell.key;
      fillTooltip(hoverCell);
    }
    if (show !== tip.shown) {
      tip.shown = show;
      tooltip.classList.toggle('show', show);
      if (show && !tip.placed) { tip.x = pointerPx.x; tip.y = pointerPx.y; }
      tip.placed = show;
    }
    if (!show) return;
    // Measure tooltip dimensions only when its content or viewport size changed (no per-frame layout reflow)
    if (tip.sizeDirty) {
      tip.w = tooltip.offsetWidth || 204;
      tip.h = tooltip.offsetHeight || 72;
      tip.sizeDirty = false;
    }
    let tx = pointerPx.x + 18, ty = pointerPx.y + 18;
    if (tx + tip.w > innerWidth - 12) tx = pointerPx.x - tip.w - 18;
    if (ty + tip.h > innerHeight - 12) ty = pointerPx.y - tip.h - 18;
    const k = damp(dt, 24);
    tip.x += (tx - tip.x) * k;
    tip.y += (ty - tip.y) * k;
    tooltip.style.transform = `translate3d(${tip.x.toFixed(1)}px, ${tip.y.toFixed(1)}px, 0)`;
  }

  // ---------- True on-demand render loop (zero idle CPU + single-rAF guarded + software-WebGL paced) ----------
  let awakeUntil = 0;
  let rafId = 0;
  let inFrame = false;
  let swBusy = false;
  let lastFrameSec = nowSec();
  let lastCamZoom = -1;
  let lastCamX = NaN;
  let lastCamZ = NaN;

  const before = new THREE.Vector3();
  const after = new THREE.Vector3();
  const hoverTarget = new THREE.Vector2();
  const tmpColor = new THREE.Color();

  function afterDraw(cb) {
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

  function frame() {
    rafId = 0;
    inFrame = true;
    const time = nowSec();
    const dt = clamp(time - lastFrameSec, 1 / 240, 1 / 20);
    lastFrameSec = time;
    shared.uTime.value = time;

    let zoomingFast = false;

    if (resetFlight) {
      const rawT = clamp((time - resetFlight.start) / resetFlight.duration, 0, 1);
      const zEase = easeInOutCubic(rawT);
      const pEase = easeOutCubic(rawT);
      camera.zoom = clamp(Math.exp(lerp(resetFlight.fromLogZ, 0, zEase)), MIN_ZOOM, MAX_ZOOM);
      camera.updateProjectionMatrix();
      controls.target.set(
        lerp(resetFlight.fromTarget.x, 0, pEase),
        0,
        lerp(resetFlight.fromTarget.z, 0, pEase),
      );
      setPose();
      zoomingFast = true;
      if (rawT >= 1) {
        camera.zoom = 1;
        camera.updateProjectionMatrix();
        controls.target.set(0, 0, 0);
        setPose();
        resetFlight = null;
        zoomGoal = 1;
        logZoomVel = 0;
        const prevDamp = controls.enableDamping;
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = prevDamp;
      }
    } else {
      // Exact analytical critically-damped spring on log(zoom): unconditionally stable at any framerate
      const lz = Math.log(camera.zoom), lg = Math.log(zoomGoal);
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
      Math.abs(controls.target.z - lastCamZ) > 1e-5;
    if (cameraMoved) {
      lastCamZoom = camera.zoom;
      lastCamX = controls.target.x;
      lastCamZ = controls.target.z;
    }

    let didRender = false;
    let keepAnimating = false;

    if (terrain) {
      const terrainActive = terrain.update({
        zoom: camera.zoom,
        zoomGoal,
        zooming: zoomingFast,
        center: controls.target,
        focus: zoomFocusWorld,
        halfX: camera.right / camera.zoom,
        halfZ: camera.top / camera.zoom / Math.sin(elevation),
        time,
        forceBase: !!resetFlight,
      });

      // Only run zero-GC raymarch picking when pointer, camera, terrain, or country push actually changed
      let cell = hoverCell;
      if (!pointerInside || resetFlight || zoomingFast) {
        cell = null;
        pointerDirty = false;
      } else if (!down) {
        if (pointerDirty || cameraMoved || terrainActive || shared.uFocusAmt.value > 0.01) {
          cell = pick(pointer);
          pointerDirty = false;
        }
      }

      if (cell?.key !== hoverCell?.key) {
        if (cell && (!hoverCell || hoverAmt.x < 0.05)) {
          const p0 = cell.countryId ? countryPush[cell.countryId] : null;
          hoverPos.set(cell.cx + (p0 ? p0.x : 0), cell.cz + (p0 ? p0.y : 0));
        }
        if (cell && hoverCell) { hoverAmt.v += 2.2; }
        hoverCell = cell;
        if (cell) {
          tmpColor.set(altitudeTintHex(biomes[cell.cover].color, cell.elevation));
        }
        canvas.style.cursor = cell ? 'pointer' : (selCountryId ? 'zoom-out' : '');
      }
      hoverAmt.target = hoverCell ? 1 : 0;
      if (hoverCell) {
        const hp = hoverCell.countryId ? countryPush[hoverCell.countryId] : null;
        hoverTarget.set(hoverCell.cx + (hp ? hp.x : 0), hoverCell.cz + (hp ? hp.y : 0));
        hoverPos.lerp(hoverTarget, damp(dt, 28));
      }
      shared.uHover.value.copy(hoverPos);
      shared.uHoverAmt.value = Math.max(0, hoverAmt.step(dt));

      // Unified country isolation: locked country takes precedence, else hover isolates the country under cursor
      const nextHovCountry = selCountryId ? 0 : (hoverCell?.countryId || 0);
      hoverCountryId = nextHovCountry;
      const targetFocusId = selCountryId || hoverCountryId;
      if (targetFocusId > 0) {
        shared.uFocusCountry.value = targetFocusId;
      }

      const kFocus = damp(dt, targetFocusId > 0 ? 11 : 7.5);
      const kSeam = damp(dt, 12);
      const focusTarget = targetFocusId > 0 ? 1 : 0;
      const lockedTarget = selCountryId > 0 ? 1 : 0;
      const seamTarget = bordersOn ? 1 : 0;

      shared.uFocusAmt.value = lerp(shared.uFocusAmt.value, focusTarget, kFocus);
      if (focusTarget === 0 && shared.uFocusAmt.value < 0.008) {
        shared.uFocusAmt.value = 0;
        shared.uFocusCountry.value = 0;
      }
      shared.uLockedAmt.value = lerp(shared.uLockedAmt.value, lockedTarget, damp(dt, 12));
      if (Math.abs(shared.uLockedAmt.value - lockedTarget) < 0.005) shared.uLockedAmt.value = lockedTarget;

      shared.uBorderSeam.value = lerp(shared.uBorderSeam.value, seamTarget, kSeam);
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

      // Update focused country center & smoothly push all other countries radially outward
      const focusEntry = shared.uFocusCountry.value > 0 ? terrain.countriesById[shared.uFocusCountry.value] : null;
      if (focusEntry && focusEntry.cellCount > 0) {
        const kCenter = shared.uFocusAmt.value < 0.12 ? 1 : damp(dt, 14);
        let dcx = focusEntry.cx - shared.uFocusCenter.value.x;
        dcx -= Math.round(dcx / width) * width;
        shared.uFocusCenter.value.x += dcx * kCenter;
        shared.uFocusCenter.value.y = lerp(shared.uFocusCenter.value.y, focusEntry.cz, kCenter);
      }

      const packedPush = shared.uCountryPush.value;
      const ids = terrain.countryIds;
      const kPush = damp(dt, targetFocusId > 0 ? 9.5 : 7.5);
      const basePush = lerp(0.60, 2.65, zoomedOutWeight) * lerp(1.0, 1.55, shared.uLockedAmt.value);
      const pushDirs = targetFocusId > 0 ? terrain.getPushDirections(targetFocusId) : null;
      let maxPushErr = 0;

      for (let k = 0; k < ids.length; k++) {
        const cid = ids[k];
        const p = countryPush[cid];
        let tx = 0;
        let tz = 0;
        if (pushDirs && cid !== targetFocusId) {
          tx = pushDirs[cid * 2] * basePush;
          tz = pushDirs[cid * 2 + 1] * basePush;
        }
        p.x = lerp(p.x, tx, kPush);
        p.y = lerp(p.y, tz, kPush);
        const err = Math.abs(p.x - tx) + Math.abs(p.y - tz);
        if (err < 0.008) {
          p.x = tx;
          p.y = tz;
        } else if (err > maxPushErr) {
          maxPushErr = err;
        }
        const slot = packedPush[cid >> 1];
        if ((cid & 1) === 0) {
          slot.x = p.x;
          slot.y = p.y;
        } else {
          slot.z = p.x;
          slot.w = p.y;
        }
      }
      const pushSettling = maxPushErr > 0.008;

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
        const haloSpread = lerp(2.2, 6.2, zoomedOutWeight) + 0.25 * pulse;
        hoverHalo.scale.setScalar(haloSpread / s);
        hoverHalo.material.opacity = lerp(0.24, 0.34, zoomedOutWeight) * pulse * Math.min(1, shared.uHoverAmt.value);
        hoverHalo.material.color.copy(tmpColor);
      }

      updateScale();
      updateTooltip(dt, zoomingFast);

      const settlingModes =
        pushSettling ||
        Math.abs(shared.uBorderSeam.value - seamTarget) > 0.004 ||
        Math.abs(shared.uFocusAmt.value - focusTarget) > 0.005 ||
        Math.abs(shared.uLockedAmt.value - lockedTarget) > 0.005;

      const zoomSettling = Math.abs(Math.log(zoomGoal) - Math.log(camera.zoom)) > 1e-4 || Math.abs(logZoomVel) > 1e-4;
      const glowingActive = shared.uFocusAmt.value > 0.005;

      keepAnimating =
        cameraMoved ||
        terrainActive ||
        zoomSettling ||
        time < awakeUntil ||
        !!resetFlight ||
        !hoverAmt.settled ||
        settlingModes ||
        glowingActive ||
        hoverHalo.visible ||
        time - shared.uRipple.value.z < 3 ||
        time - terrain.appear.time < 1.2;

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
        afterDraw(() => {
          swBusy = false;
          ensureLoop(false);
        });
      } else {
        ensureLoop(false);
      }
    }
  }

  addEventListener('resize', resize);
  resize();
  setPose();

  terrain = await createTerrain(scene);
  // Pre-warm both box and chamfered detail shaders once on GPU so zooming never stutters on first level jump
  if (!isSoftwareGl) terrain.prewarm(renderer, camera);

  status.classList.add('done');
  setTimeout(() => (status.hidden = true), 550);
  forceRenderNext = true;
  wake(2.8);
}

start().catch(error => {
  console.error(error);
  status.querySelector('span').textContent = 'The map could not load. Check WebGL support and reload.';
});
