import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { width, rows } from '../config/worldConfig.js';

export const MIN_ZOOM = 0.72;
export const MAX_ZOOM = 220;

export function detectSoftwareWebGL() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function createGlowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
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

function createOceanTexture(maxAnisotropy) {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Horizontally seamless dusk plum-obsidian bathymetric backdrop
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

  // Subtle horizontal latitude reference parallels (equator & tropics)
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

export function createScene(mapEl, isSoftwareGl) {
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(devicePixelRatio, 1.5));

  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'World terrain. Use arrow keys to pan, plus and minus to zoom.');
  mapEl.append(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0612');

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -2000, 4000);
  const controls = new MapControls(camera, canvas);
  controls.enableRotate = false;
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = false;
  controls.minZoom = MIN_ZOOM;
  controls.maxZoom = MAX_ZOOM;
  controls.listenToKeyEvents(canvas);

  // Raking sunset key + lavender-plum ambient fill + amethyst rim light
  scene.add(new THREE.HemisphereLight(0xd9c2f5, 0x3b1b3a, 1.08));
  const sun = new THREE.DirectionalLight(0xffd6b3, 1.95);
  sun.position.set(-8.5, 7.2, 4.5);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xa374ed, 0.85);
  rim.position.set(7.5, 3.5, -5.5);
  scene.add(rim);

  const oceanMat = new THREE.MeshBasicMaterial({
    map: createOceanTexture(renderer.capabilities.getMaxAnisotropy()),
    transparent: true,
    opacity: 1,
    depthWrite: true,
  });
  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 6, rows * 4).rotateX(-Math.PI / 2),
    oceanMat,
  );
  ocean.position.y = -0.02;
  scene.add(ocean);

  const hoverHalo = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: createGlowTexture(),
      transparent: true,
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: false,
      opacity: 0,
    }),
  );
  hoverHalo.renderOrder = 8;
  hoverHalo.visible = false;
  scene.add(hoverHalo);

  return { renderer, canvas, scene, camera, controls, hoverHalo, ocean };
}
