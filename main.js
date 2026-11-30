import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';

import { createTerrain, width, rows, biomes, groups, shared } from './terrain.js';

const $ = selector => document.querySelector(selector);
const status = $('#status');
const MIN_ZOOM = 1;
const MAX_ZOOM = 80;
const tiers = [
  { zoom: 1, name: 'Country' },
  { zoom: 2, name: 'Region' },
  { zoom: 4, name: 'District' },
  { zoom: 8, name: 'Local' },
  { zoom: 20, name: 'Voxel' },
];

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (dt, rate) => 1 - Math.exp(-dt * rate);

/** Under-damped spring for bouncy UI values. */
function spring(stiffness = 170, damping = 15) {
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
  const box = (fraction, radius) => {
    const s = size * fraction;
    ctx.beginPath();
    ctx.roundRect((size - s) / 2, (size - s) / 2, s, s, s * radius);
    ctx.fill();
  };
  ctx.fillStyle = '#fff';
  ctx.filter = 'blur(22px)';
  box(0.62, 0.22);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.filter = 'blur(5px)';
  box(0.36, 0.18);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function oceanTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
  g.addColorStop(0, '#16203a');
  g.addColorStop(0.55, '#0e1428');
  g.addColorStop(1, '#080a12');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'India terrain. Use arrow keys to pan, plus and minus to zoom.');
  const mapEl = $('#map');
  mapEl.append(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#080a12');
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4000);
  const controls = new MapControls(camera, canvas);
  controls.enableRotate = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.14;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.minZoom = MIN_ZOOM;
  controls.maxZoom = MAX_ZOOM;
  controls.listenToKeyEvents(canvas);

  // Light the voxel tops and sides from the same direction as the terrain shading.
  scene.add(new THREE.HemisphereLight(0xf4f1ff, 0x5a4a3a, 1.35));
  const sun = new THREE.DirectionalLight(0xfff1e0, 2.1);
  sun.position.set(-4, 8, 3);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x9fb6ff, 0.55);
  fill.position.set(5, 3, -4);
  scene.add(fill);

  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 4, rows * 4).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: oceanTexture() }),
  );
  ocean.position.y = -0.02;
  scene.add(ocean);

  const haloTexture = glowTexture();
  const makeHalo = () => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: haloTexture, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, opacity: 0 }),
    );
    mesh.renderOrder = 10;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  };
  const hoverHalo = makeHalo();
  const selectHalo = makeHalo();

  // ---------- camera ----------
  const elevationFor = zoom => THREE.MathUtils.degToRad(lerp(66, 47, smooth(Math.log2(zoom), 1.2, 5.5)));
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
  function ground(ndc, out = new THREE.Vector3()) {
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(groundPlane, out);
  }

  function resize() {
    const w = innerWidth, h = innerHeight;
    const hs = Math.sin(elevationFor(1));
    const fitHeight = Math.max(rows * hs * 1.1, width * 1.1 * h / w);
    camera.top = fitHeight / 2;
    camera.bottom = -camera.top;
    camera.right = fitHeight * w / h / 2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    renderer.getDrawingBufferSize(shared.uViewport.value);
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

  // ---------- smooth zoom ----------
  let zoomGoal = 1;
  const zoomAnchor = new THREE.Vector2();
  let fly = null; // { target: Vector3 }
  function zoomTo(goal, anchor) {
    zoomGoal = clamp(goal, MIN_ZOOM, MAX_ZOOM);
    if (anchor) zoomAnchor.copy(anchor); else zoomAnchor.set(0, 0);
    wake();
  }
  const pointer = new THREE.Vector2();
  let pointerInside = false;
  const pointerPx = { x: 0, y: 0 };
  const toNdc = (e, out = new THREE.Vector2()) => out.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);

  // Capture-phase listener replaces MapControls' stepped wheel zoom with an eased one.
  mapEl.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    fly = null;
    zoomTo(zoomGoal * Math.exp(-clamp(delta, -300, 300) * 0.0017), toNdc(e));
  }, { capture: true, passive: false });

  function reset() {
    fly = { target: new THREE.Vector3() };
    zoomTo(1);
    clearSelection();
  }
  $('#plus').onclick = () => zoomTo(zoomGoal * 1.8);
  $('#minus').onclick = () => zoomTo(zoomGoal / 1.8);
  $('#reset').onclick = reset;
  controls.addEventListener('start', () => { fly = null; wake(); });
  controls.addEventListener('change', wake);

  // ---------- picking & interaction ----------
  let terrain = null;
  const rayPoint = new THREE.Vector3();
  function pick(ndc) {
    const surface = terrain?.surfaceAt(ndc);
    if (!surface) return null;
    raycaster.setFromCamera(ndc, camera);
    const { origin, direction } = raycaster.ray;
    const { scale, maxTop } = surface;
    const yTop = (maxTop + 0.6) / scale;
    const sTop = (yTop - origin.y) / direction.y;
    const sBottom = (0 - origin.y) / direction.y;
    const horizontal = Math.hypot(direction.x, direction.z) * Math.abs(sBottom - sTop);
    const steps = Math.min(400, Math.ceil(horizontal * scale * 4) + 2);
    for (let i = 0; i <= steps; i++) {
      const s = lerp(sTop, sBottom, i / steps);
      rayPoint.copy(origin).addScaledVector(direction, s);
      const cell = terrain.cellAt(rayPoint.x, rayPoint.z, surface);
      if (cell && rayPoint.y <= cell.top) return cell;
    }
    return null;
  }

  let hoverCell = null;
  let selected = null;
  const hoverAmt = spring(190, 13);
  const selAmt = spring(150, 12);
  const focusAmt = spring(120, 16);
  const hoverPos = new THREE.Vector2(1e5, 1e5);

  let down = null;
  canvas.addEventListener('pointermove', e => {
    toNdc(e, pointer);
    pointerPx.x = e.clientX; pointerPx.y = e.clientY;
    pointerInside = true;
    wake();
  });
  canvas.addEventListener('pointerleave', () => { pointerInside = false; wake(); });
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', e => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 5 || e.button !== 0) return;
    const cell = pick(toNdc(e));
    if (cell) select(cell); else clearSelection();
  });
  canvas.addEventListener('dblclick', e => {
    fly = null;
    zoomTo(zoomGoal * 2.6, toNdc(e));
  });
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === '+' || e.key === '=') zoomTo(zoomGoal * 1.8);
    else if (e.key === '-' || e.key === '_') zoomTo(zoomGoal / 1.8);
    else if (e.key === '0') reset();
    else if (e.key === 'Escape') clearSelection();
  });

  function select(cell) {
    selected = cell;
    shared.uSel.value.set(cell.cx, cell.cz);
    shared.uRipple.value.set(cell.cx, cell.cz, clock.elapsedTime, 1);
    selAmt.x = 0; selAmt.v = 9; selAmt.target = 1;
    showInspector(cell);
    wake();
  }
  function clearSelection() {
    if (!selected) return;
    selected = null;
    selAmt.target = 0;
    $('#inspector').classList.remove('open');
    wake();
  }

  // ---------- UI ----------
  const tooltip = $('#tooltip');
  const tip = { x: 0, y: 0, shown: false, key: '' };
  const fmtLat = lat => `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
  const fmtLon = lon => `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
  const fmtElevation = e => e >= 255 ? '8,000+ m' : `${(e * 32).toLocaleString()} m`;
  const cellKm = cell => cell.cellDeg * 111.32 * Math.cos(THREE.MathUtils.degToRad(cell.lat));
  const fmtKm = km => km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;

  function fillCard(root, cell) {
    const biome = biomes[cell.cover];
    root.style.setProperty('--swatch', biome.color);
    root.querySelector('[data-name]').textContent = biome.name;
    root.querySelector('[data-elev]').textContent = fmtElevation(cell.elevation);
    root.querySelector('[data-coord]').textContent = `${fmtLat(cell.lat)}  ${fmtLon(cell.lon)}`;
    const size = root.querySelector('[data-size]');
    if (size) size.textContent = `${fmtKm(cellKm(cell))} voxel`;
  }
  function showInspector(cell) {
    const panel = $('#inspector');
    fillCard(panel, cell);
    panel.classList.remove('open');
    void panel.offsetWidth; // restart the pop animation
    panel.classList.add('open');
  }
  $('#inspector-close').onclick = clearSelection;

  const legendList = $('#legend-list');
  const tierName = $('#tier-name');
  const tierScale = $('#tier-scale');
  const meterFill = $('#meter-fill');
  const ticks = $('#ticks');
  for (const tier of tiers) {
    const tick = document.createElement('button');
    tick.className = 'tick';
    tick.style.setProperty('--pos', Math.log(tier.zoom) / Math.log(MAX_ZOOM));
    tick.title = tier.name;
    tick.setAttribute('aria-label', `Zoom to ${tier.name} detail`);
    tick.onclick = () => zoomTo(tier.zoom * 1.02);
    ticks.append(tick);
  }
  let lastTier = -1, lastScaleText = '';

  function updateHud() {
    const z = camera.zoom;
    let tier = 0;
    tiers.forEach((t, i) => { if (z >= t.zoom * 0.999) tier = i; });
    if (tier !== lastTier) {
      lastTier = tier;
      tierName.textContent = tiers[tier].name;
      tierName.classList.remove('flip');
      void tierName.offsetWidth;
      tierName.classList.add('flip');
      [...ticks.children].forEach((el, i) => el.classList.toggle('active', i <= tier));
    }
    meterFill.style.transform = `scaleY(${Math.log(z) / Math.log(MAX_ZOOM)})`;
    const lat = 22;
    const km = (29.8 / (width * terrain.scale)) * 111.32 * Math.cos(THREE.MathUtils.degToRad(lat));
    const text = `1 voxel ≈ ${fmtKm(km)}`;
    if (text !== lastScaleText) { lastScaleText = text; tierScale.textContent = text; }
  }

  function updateTooltip(dt) {
    const show = !!hoverCell && pointerInside && !down;
    if (show && hoverCell.key !== tip.key) {
      tip.key = hoverCell.key;
      fillCard(tooltip, hoverCell);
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
    const k = damp(dt, 22);
    tip.x += (tx - tip.x) * k;
    tip.y += (ty - tip.y) * k;
    tooltip.style.transform = `translate3d(${tip.x.toFixed(1)}px, ${tip.y.toFixed(1)}px, 0)`;
  }

  // ---------- render loop ----------
  const clock = new THREE.Clock();
  let awakeUntil = 0;
  function wake(seconds = 1.2) { awakeUntil = Math.max(awakeUntil, clock.elapsedTime + seconds); }
  const before = new THREE.Vector3(), after = new THREE.Vector3();

  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 1 / 20);
    const time = clock.elapsedTime;
    shared.uTime.value = time;

    // Eased zoom that keeps the point under the cursor fixed.
    const lz = Math.log(camera.zoom), lg = Math.log(zoomGoal);
    if (Math.abs(lg - lz) > 1e-4) {
      const hadAnchor = ground(zoomAnchor, before);
      const next = Math.abs(lg - lz) < 2e-3 ? lg : lz + (lg - lz) * damp(dt, 10);
      camera.zoom = Math.exp(next);
      camera.updateProjectionMatrix();
      setPose();
      if (hadAnchor && ground(zoomAnchor, after) && !fly) controls.target.add(before.sub(after));
      wake();
    }
    if (fly) {
      controls.target.lerp(fly.target, damp(dt, 6));
      if (controls.target.distanceTo(fly.target) < 0.01) fly = null;
      wake();
    }
    setPose();
    const zoomBefore = camera.zoom;
    controls.update(dt);
    if (camera.zoom !== zoomBefore) { zoomGoal = camera.zoom; camera.updateProjectionMatrix(); } // pinch
    clampTarget();
    setPose();

    if (terrain) {
      const transitioned = terrain.update({
        zoom: camera.zoom,
        center: controls.target,
        halfX: camera.right / camera.zoom,
        halfZ: camera.top / camera.zoom / Math.sin(elevation),
        time,
      });
      if (transitioned) wake(1);

      const cell = pointerInside && !down ? pick(pointer) : (down ? hoverCell : null);
      if (cell?.key !== hoverCell?.key) {
        if (cell && (!hoverCell || hoverAmt.x < 0.05)) hoverPos.set(cell.cx, cell.cz);
        if (cell && hoverCell) { hoverAmt.v += 2.5; }
        hoverCell = cell;
        canvas.style.cursor = cell ? 'pointer' : '';
      }
      hoverAmt.target = hoverCell ? 1 : 0;
      if (hoverCell) hoverPos.lerp(new THREE.Vector2(hoverCell.cx, hoverCell.cz), damp(dt, 26));
      shared.uHover.value.copy(hoverPos);
      shared.uHoverAmt.value = Math.max(0, hoverAmt.step(dt));
      const hoverDetail = Math.log(camera.zoom) / Math.log(MAX_ZOOM);
      shared.uHoverScale.value = lerp(0.65, 0.16, hoverDetail);
      shared.uHoverLift.value = lerp(2.3, 0.7, hoverDetail);
      shared.uSelAmt.value = Math.max(0, selAmt.step(dt));
      shared.uFocusAmt.value = clamp(focusAmt.step(dt), 0, 1);

      const pulse = 0.85 + 0.15 * Math.sin(time * 4.2);
      hoverHalo.visible = shared.uHoverAmt.value > 0.01 && !!hoverCell;
      if (hoverHalo.visible) {
        const s = hoverCell.scale;
        hoverHalo.position.set(hoverPos.x, hoverCell.top + shared.uHoverLift.value / s * shared.uHoverAmt.value, hoverPos.y);
        hoverHalo.scale.setScalar((lerp(3.5, 2.6, hoverDetail) + 0.25 * pulse) / s);
        hoverHalo.material.opacity = 0.55 * pulse * Math.min(1, shared.uHoverAmt.value);
        hoverHalo.material.color.set(biomes[hoverCell.cover].color).lerp(new THREE.Color('#ffffff'), 0.55);
      }
      selectHalo.visible = shared.uSelAmt.value > 0.01 && !!selected;
      if (selectHalo.visible) {
        selectHalo.position.set(selected.cx, selected.top + 0.4 / selected.scale * shared.uSelAmt.value, selected.cz);
        selectHalo.scale.setScalar((3.2 + 0.4 * Math.sin(time * 2.6)) / selected.scale);
        selectHalo.material.opacity = 0.7 * Math.min(1, shared.uSelAmt.value);
        selectHalo.material.color.set('#ffffff');
      }

      updateHud();
      updateTooltip(dt);
    }

    const animating = time < awakeUntil || !hoverAmt.settled || !selAmt.settled || !focusAmt.settled
      || hoverHalo.visible || selectHalo.visible || time - shared.uRipple.value.z < 3;
    if (animating) renderer.render(scene, camera);
  }

  addEventListener('resize', resize);
  resize();
  setPose();
  frame();

  terrain = await createTerrain(scene);

  // Legend with live biome focus on hover.
  groups.forEach((group, i) => {
    const li = document.createElement('li');
    li.style.setProperty('--swatch', group.color);
    li.tabIndex = 0;
    li.innerHTML = `<span class="sw"></span><span class="label"></span><span class="pct"></span>`;
    li.querySelector('.label').textContent = group.name;
    const share = terrain.shares[i] * 100;
    li.querySelector('.pct').textContent = share < 0.1 ? '<0.1%' : `${share.toFixed(share < 10 ? 1 : 0)}%`;
    li.style.setProperty('--share', Math.min(1, terrain.shares[i] / Math.max(...terrain.shares)));
    const on = () => { shared.uFocusMask.value = group.mask; focusAmt.target = 1; wake(); };
    const off = () => { focusAmt.target = 0; wake(); };
    li.addEventListener('pointerenter', on);
    li.addEventListener('pointerleave', off);
    li.addEventListener('focus', on);
    li.addEventListener('blur', off);
    legendList.append(li);
  });

  status.classList.add('done');
  setTimeout(() => (status.hidden = true), 600);
  wake(2);
}

start().catch(error => {
  console.error(error);
  status.querySelector('span').textContent = 'The map could not load. Check WebGL support and reload.';
});
