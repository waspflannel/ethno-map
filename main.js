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
  shared,
} from './terrain.js';

const $ = selector => document.querySelector(selector);
const status = $('#status');
const MIN_ZOOM = 1;
const MAX_ZOOM = 160;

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

  // Deep dusk plum-obsidian bathymetric backdrop tailored for orange-red-purple relief
  const g = ctx.createRadialGradient(size * 0.5, size * 0.49, size * 0.04, size * 0.5, size * 0.5, size * 0.48);
  g.addColorStop(0, '#22132e');
  g.addColorStop(0.28, '#190e24');
  g.addColorStop(0.62, '#110919');
  g.addColorStop(1, '#09050e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(206, 152, 232, 0.05)';
  ctx.lineWidth = 1;
  const step = size / 32;
  ctx.beginPath();
  for (let i = 1; i < 32; i++) {
    const p = i * step + 0.5;
    ctx.moveTo(p, 0); ctx.lineTo(p, size);
    ctx.moveTo(0, p); ctx.lineTo(size, p);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(228, 156, 184, 0.045)';
  for (const r of [0.16, 0.28, 0.40]) {
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, size * r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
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
  canvas.setAttribute('aria-label', 'Asia terrain. Use arrow keys to pan, plus and minus to zoom.');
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
    new THREE.PlaneGeometry(width * 4, rows * 4).rotateX(-Math.PI / 2),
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
  const selectHalo = makeHalo();

  // ---------- camera ----------
  const elevationFor = zoom => THREE.MathUtils.degToRad(lerp(54, 38, smooth(Math.log2(zoom), 0.7, 5.2)));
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

  function resize() {
    const w = innerWidth, h = innerHeight;
    const hs = Math.sin(elevationFor(1));
    const fitHeight = Math.max(rows * hs * 1.16, width * 1.12 * h / w);
    camera.top = fitHeight / 2;
    camera.bottom = -camera.top;
    camera.right = fitHeight * w / h / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    wake();
  }

  function clampTarget() {
    const hx = camera.right / camera.zoom;
    const hz = camera.top / camera.zoom / Math.sin(elevation);
    const lx = Math.max(0, width / 2 - hx * 0.6);
    const lz = Math.max(0, rows / 2 - hz * 0.6);
    controls.target.x = clamp(controls.target.x, -lx, lx);
    controls.target.z = clamp(controls.target.z, -lz, lz);
    controls.target.y = 0;
  }

  // ---------- buttery zoom & dedicated smooth reset flight ----------
  const clock = new THREE.Clock();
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
      start: clock.elapsedTime,
      duration,
      fromLogZ,
      fromTarget: controls.target.clone(),
    };
    zoomGoal = 1;
    logZoomVel = 0;
    zoomFocusWorld.set(0, 0, 0);
    // Clear any hover state immediately so the flight is clean
    hoverCell = null;
    hoverAmt.target = 0;
    wake(duration + 0.5);
  }

  const pointer = new THREE.Vector2();
  let pointerInside = false;
  const pointerPx = { x: 0, y: 0 };
  const toNdc = (e, out = new THREE.Vector2()) => out.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);

  mapEl.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    zoomTo(zoomGoal * Math.exp(-clamp(delta, -300, 300) * 0.0018), toNdc(e), false);
  }, { capture: true, passive: false });

  $('#plus').onclick = () => zoomTo(zoomGoal * 1.85, null, true);
  $('#minus').onclick = () => zoomTo(zoomGoal / 1.85, null, true);
  $('#reset').onclick = resetView;

  controls.addEventListener('start', () => { cancelResetFlight(); wake(); });
  controls.addEventListener('change', wake);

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

  const rayPoint = new THREE.Vector3();
  const rayTopPt = new THREE.Vector3();
  const rayBotPt = new THREE.Vector3();
  const pickCandidates = [];

  function activePlateLiftCells(cid) {
    if (!cid || cid !== shared.uFocusCountry.value) return 0;
    return shared.uFocusAmt.value * shared.uPlateLift.value * lerp(1.0, 1.28, shared.uLockedAmt.value);
  }

  function pick(ndc) {
    const surface = terrain?.surfaceAt(ndc);
    if (!surface) return null;
    raycaster.setFromCamera(ndc, camera);
    const { origin, direction } = raycaster.ray;
    const { scale, maxTop } = surface;
    const yTop = (maxTop + 3.5) / scale;
    const sTop = (yTop - origin.y) / direction.y;
    const sBottom = (0 - origin.y) / direction.y;
    const horizontal = Math.hypot(direction.x, direction.z) * Math.abs(sBottom - sTop);
    const steps = Math.min(400, Math.ceil(horizontal * scale * 4) + 2);
    const pushes = shared.uCountryPush.value;

    // When a country is locked, only pick voxels inside the locked country so clicking away unlocks cleanly.
    if (selCountryId > 0) {
      const p = pushes[selCountryId];
      const liftWorld = activePlateLiftCells(selCountryId) / scale;
      for (let i = 0; i <= steps; i++) {
        const s = lerp(sTop, sBottom, i / steps);
        rayPoint.copy(origin).addScaledVector(direction, s);
        const cell = terrain.cellAt(rayPoint.x - p.x, rayPoint.z - p.y, surface);
        if (cell && cell.countryId === selCountryId && rayPoint.y <= cell.top + liftWorld) return cell;
      }
      return null;
    }

    // Pre-filter any visibly pushed countries whose shifted bounding box overlaps this ray
    pickCandidates.length = 0;
    const hasPush = shared.uFocusAmt.value > 0.02;
    if (hasPush) {
      rayTopPt.copy(origin).addScaledVector(direction, sTop);
      rayBotPt.copy(origin).addScaledVector(direction, sBottom);
      const rMinX = Math.min(rayTopPt.x, rayBotPt.x) - 1.0;
      const rMaxX = Math.max(rayTopPt.x, rayBotPt.x) + 1.0;
      const rMinZ = Math.min(rayTopPt.z, rayBotPt.z) - 1.0;
      const rMaxZ = Math.max(rayTopPt.z, rayBotPt.z) + 1.0;
      const ids = terrain.countryIds;
      for (let k = 0; k < ids.length; k++) {
        const cid = ids[k];
        const p = pushes[cid];
        if (p.x * p.x + p.y * p.y < 0.04) continue;
        const c = terrain.countriesById[cid];
        if (!c || c.cellCount === 0) continue;
        if (c.maxX + p.x < rMinX || c.minX + p.x > rMaxX || c.maxZ + p.y < rMinZ || c.minZ + p.y > rMaxZ) continue;
        pickCandidates.push(cid);
      }
    }

    for (let i = 0; i <= steps; i++) {
      const s = lerp(sTop, sBottom, i / steps);
      rayPoint.copy(origin).addScaledVector(direction, s);
      const cell = terrain.cellAt(rayPoint.x, rayPoint.z, surface);
      if (cell) {
        const cid = cell.countryId || 0;
        const p = cid > 0 ? pushes[cid] : null;
        if (!p || p.x * p.x + p.y * p.y < 0.09) {
          const liftWorld = activePlateLiftCells(cid) / scale;
          if (rayPoint.y <= cell.top + liftWorld) return cell;
        }
      }
      if (pickCandidates.length > 0) {
        for (let k = 0; k < pickCandidates.length; k++) {
          const cid = pickCandidates[k];
          const p = pushes[cid];
          const shifted = terrain.cellAt(rayPoint.x - p.x, rayPoint.z - p.y, surface);
          if (shifted && shifted.countryId === cid && rayPoint.y <= shifted.top) return shifted;
        }
      }
    }
    return null;
  }

  let hoverCell = null;
  let selected = null;
  const hoverAmt = spring(235, 14);
  const selAmt = spring(165, 12);
  const hoverPos = new THREE.Vector2(1e5, 1e5);

  let down = null;
  canvas.addEventListener('pointermove', e => {
    toNdc(e, pointer);
    pointerPx.x = e.clientX; pointerPx.y = e.clientY;
    pointerInside = true;
    wake();
  });
  canvas.addEventListener('pointerleave', () => { pointerInside = false; wake(); });
  canvas.addEventListener('pointerdown', e => {
    cancelResetFlight();
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  canvas.addEventListener('pointerup', e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 5 || e.button !== 0) return;
    const cell = pick(toNdc(e));
    if (cell && cell.countryId) select(cell);
    else clearSelection();
  });
  canvas.addEventListener('dblclick', e => {
    zoomTo(zoomGoal * 2.4, toNdc(e), true);
  });
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === '+' || e.key === '=') zoomTo(zoomGoal * 1.85, null, true);
    else if (e.key === '-' || e.key === '_') zoomTo(zoomGoal / 1.85, null, true);
    else if (e.key === '0') resetView();
    else if (e.key === 'b' || e.key === 'B') setBordersOn(!bordersOn);
    else if (e.key === 'Escape') clearSelection();
  });

  function select(cell) {
    selected = cell;
    selCountryId = cell.countryId || 0;
    const p = selCountryId > 0 ? shared.uCountryPush.value[selCountryId] : null;
    const sx = cell.cx + (p ? p.x : 0);
    const sz = cell.cz + (p ? p.y : 0);
    shared.uSel.value.set(sx, sz);
    shared.uRipple.value.set(sx, sz, clock.elapsedTime, 1);
    selAmt.x = 0; selAmt.v = 10; selAmt.target = 1;
    updateCountryChip();
    wake(2);
  }
  function clearSelection() {
    if (!selected && !selCountryId) return;
    selected = null;
    selCountryId = 0;
    selAmt.target = 0;
    updateCountryChip();
    wake(1.4);
  }

  // ---------- Minimal HUD (Top voxel scale + ephemeral hover tooltip) ----------
  const scaleReadout = $('#voxel-scale');
  const tooltip = $('#tooltip');
  const countryRowEl = tooltip.querySelector('[data-country-row]');
  const countryNameEl = tooltip.querySelector('[data-country]');
  const tip = { x: 0, y: 0, shown: false, placed: false, key: '' };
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
    tooltip.querySelector('[data-name]').textContent = biome.name;
    tooltip.querySelector('[data-elev]').textContent = `${fmtElevation(cell.elevation)} · ${band.name}`;
  }

  function updateScale() {
    const lat = lerp(bounds.north, bounds.south, controls.target.z / rows + 0.5);
    const cellDeg = (bounds.east - bounds.west) / (width * terrain.scale);
    const km = cellDeg * 111.32 * Math.cos(THREE.MathUtils.degToRad(lat));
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
    const rect = tooltip.getBoundingClientRect();
    let tx = pointerPx.x + 18, ty = pointerPx.y + 18;
    if (tx + rect.width > innerWidth - 12) tx = pointerPx.x - rect.width - 18;
    if (ty + rect.height > innerHeight - 12) ty = pointerPx.y - rect.height - 18;
    const k = damp(dt, 24);
    tip.x += (tx - tip.x) * k;
    tip.y += (ty - tip.y) * k;
    tooltip.style.transform = `translate3d(${tip.x.toFixed(1)}px, ${tip.y.toFixed(1)}px, 0)`;
  }

  // ---------- render loop (zero GC allocations + software-WebGL paced) ----------
  let awakeUntil = 0;
  function wake(seconds = 1.2) { awakeUntil = Math.max(awakeUntil, clock.elapsedTime + seconds); }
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

  let swBusy = false;
  function scheduleNext() {
    if (isSoftwareGl) {
      if (swBusy) return;
      swBusy = true;
      afterDraw(() => {
        swBusy = false;
        requestAnimationFrame(frame);
      });
    } else {
      requestAnimationFrame(frame);
    }
  }

  function frame() {
    const dt = Math.min(clock.getDelta(), 1 / 20);
    const time = clock.elapsedTime;
    shared.uTime.value = time;

    let zoomingFast = false;

    if (resetFlight) {
      // Fly back to the continent overview without MapControls inertia.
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
        // Cleanly sync MapControls internal state without leftover damping velocity
        const prevDamp = controls.enableDamping;
        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = prevDamp;
      }
      wake(0.5);
    } else {
      // Critically-damped spring on log(zoom) for crisp, zero-lag wheel & button zoom
      const lz = Math.log(camera.zoom), lg = Math.log(zoomGoal);
      const zoomDiff = lg - lz;
      if (Math.abs(zoomDiff) > 1e-4 || Math.abs(logZoomVel) > 1e-4) {
        const hadAnchor = hasZoomAnchor && ground(zoomAnchor, before);
        const omega = Math.sqrt(zoomStiffness);
        const dampCoeff = 2 * omega;
        logZoomVel += (zoomDiff * zoomStiffness - logZoomVel * dampCoeff) * dt;
        let nextLog = lz + logZoomVel * dt;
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
        wake(0.6);
      }
      setPose();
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

    if (terrain) {
      const transitioning = terrain.update({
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
      if (transitioning) wake(0.7);

      // Skip heavy raymarch picking while flying/zooming rapidly so zoom animations stay locked at 60fps
      let pushSettling = false;
      const cell = (pointerInside && !down && !resetFlight && !zoomingFast)
        ? pick(pointer)
        : (down ? hoverCell : null);
      if (cell?.key !== hoverCell?.key) {
        if (cell && (!hoverCell || hoverAmt.x < 0.05)) {
          const p0 = cell.countryId ? shared.uCountryPush.value[cell.countryId] : null;
          hoverPos.set(cell.cx + (p0 ? p0.x : 0), cell.cz + (p0 ? p0.y : 0));
        }
        if (cell && hoverCell) { hoverAmt.v += 2.2; }
        hoverCell = cell;
        canvas.style.cursor = cell ? 'pointer' : (selCountryId ? 'zoom-out' : '');
      }
      hoverAmt.target = hoverCell ? 1 : 0;
      if (hoverCell) {
        const hp = hoverCell.countryId ? shared.uCountryPush.value[hoverCell.countryId] : null;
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

      const hoverDetail = Math.log(camera.zoom) / Math.log(MAX_ZOOM);
      const zoomedOutWeight = Math.pow(1 - hoverDetail, 1.35);
      shared.uHoverCore.value = lerp(0.58, 1.45, zoomedOutWeight);
      shared.uHoverSpread.value = lerp(1.6, 4.4, zoomedOutWeight);
      shared.uHoverScale.value = lerp(0.16, 0.44, zoomedOutWeight);
      shared.uHoverLift.value = lerp(0.85, 2.2, zoomedOutWeight);
      shared.uSelLift.value = lerp(0.45, 1.1, zoomedOutWeight);
      shared.uPlateLift.value = lerp(0.55, 2.0, zoomedOutWeight);

      // Update focused country center & smoothly push all other countries radially outward
      const focusEntry = shared.uFocusCountry.value > 0 ? terrain.countriesById[shared.uFocusCountry.value] : null;
      if (focusEntry && focusEntry.cellCount > 0) {
        const kCenter = shared.uFocusAmt.value < 0.12 ? 1 : damp(dt, 14);
        shared.uFocusCenter.value.x = lerp(shared.uFocusCenter.value.x, focusEntry.cx, kCenter);
        shared.uFocusCenter.value.y = lerp(shared.uFocusCenter.value.y, focusEntry.cz, kCenter);
      }

      const pushes = shared.uCountryPush.value;
      const ids = terrain.countryIds;
      const kPush = damp(dt, targetFocusId > 0 ? 9.5 : 7.5);
      const basePush = lerp(0.60, 2.65, zoomedOutWeight) * lerp(1.0, 1.55, shared.uLockedAmt.value);
      const pushDirs = targetFocusId > 0 ? terrain.getPushDirections(targetFocusId) : null;
      let maxPushErr = 0;

      for (let k = 0; k < ids.length; k++) {
        const cid = ids[k];
        const p = pushes[cid];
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
      }
      pushSettling = maxPushErr > 0.008;

      shared.uSelAmt.value = Math.max(0, selAmt.step(dt));

      const pulse = 0.9 + 0.1 * Math.sin(time * 4.2);
      hoverHalo.visible = shared.uHoverAmt.value > 0.01 && !!hoverCell;
      if (hoverHalo.visible) {
        const s = hoverCell.scale;
        const pLift = activePlateLiftCells(hoverCell.countryId);
        hoverHalo.position.set(
          hoverPos.x,
          hoverCell.top + (pLift + shared.uHoverLift.value * 0.22 * shared.uHoverAmt.value) / s + 0.04,
          hoverPos.y,
        );
        const haloSpread = lerp(2.2, 6.2, zoomedOutWeight) + 0.25 * pulse;
        hoverHalo.scale.setScalar(haloSpread / s);
        hoverHalo.material.opacity = lerp(0.24, 0.34, zoomedOutWeight) * pulse * Math.min(1, shared.uHoverAmt.value);
        const subHex = altitudeTintHex(biomes[hoverCell.cover].color, hoverCell.elevation);
        hoverHalo.material.color.copy(tmpColor.set(subHex));
      }

      selectHalo.visible = shared.uSelAmt.value > 0.01 && !!selected;
      if (selectHalo.visible) {
        const s = selected.scale;
        const sp = selected.countryId ? pushes[selected.countryId] : null;
        const sx = selected.cx + (sp ? sp.x : 0);
        const sz = selected.cz + (sp ? sp.y : 0);
        shared.uSel.value.set(sx, sz);
        const pLift = activePlateLiftCells(selected.countryId);
        selectHalo.position.set(
          sx,
          selected.top + (pLift + shared.uSelLift.value * 0.28 * shared.uSelAmt.value) / s + 0.05,
          sz,
        );
        selectHalo.scale.setScalar((lerp(2.4, 4.4, zoomedOutWeight) + 0.22 * Math.sin(time * 2.6)) / s);
        selectHalo.material.opacity = 0.72 * Math.min(1, shared.uSelAmt.value);
        selectHalo.material.color.set('#ffd479');
      }

      updateScale();
      updateTooltip(dt, zoomingFast);

      const settlingModes =
        pushSettling ||
        Math.abs(shared.uBorderSeam.value - seamTarget) > 0.004 ||
        Math.abs(shared.uFocusAmt.value - focusTarget) > 0.005 ||
        Math.abs(shared.uLockedAmt.value - lockedTarget) > 0.005;

      const glowingActive = shared.uFocusAmt.value > 0.005;

      const animating = time < awakeUntil || !!resetFlight || !hoverAmt.settled || !selAmt.settled
        || settlingModes || glowingActive || hoverHalo.visible || selectHalo.visible
        || time - shared.uRipple.value.z < 3
        || time - terrain.appear.time < 1.2;
      if (animating) renderer.render(scene, camera);
    } else if (time < awakeUntil) {
      renderer.render(scene, camera);
    }

    scheduleNext();
  }

  addEventListener('resize', resize);
  resize();
  setPose();
  requestAnimationFrame(frame);

  terrain = await createTerrain(scene);
  // Pre-warm all pooled shaders once on GPU so zooming never stutters on first level jump
  if (!isSoftwareGl) terrain.prewarm(renderer, camera);

  status.classList.add('done');
  setTimeout(() => (status.hidden = true), 550);
  wake(3.2);
}

start().catch(error => {
  console.error(error);
  status.querySelector('span').textContent = 'The map could not load. Check WebGL support and reload.';
});
