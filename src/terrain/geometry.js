import * as THREE from 'three';
import { TOP } from '../config/worldConfig.js';

function cullBottomFaces(geometry, yThreshold) {
  const pos = geometry.attributes.position;
  const src = geometry.index.array;
  const kept = [];
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i];
    const b = src[i + 1];
    const c = src[i + 2];
    if (pos.getY(a) < yThreshold && pos.getY(b) < yThreshold && pos.getY(c) < yThreshold) continue;
    kept.push(a, b, c);
  }
  geometry.setIndex(kept);
  return geometry;
}

/**
 * 38-triangle chamfered top-bevel voxel prism.
 * Open bottom at y=0, shoulder at y=TOP-0.095 (>0.41 so extra height stretches cleanly),
 * and flat top octagon cap at y=TOP with crisp 45° beveled rim normals.
 */
function createChamferedVoxelGeometry() {
  const H = 0.45;
  const C = 0.085;
  const A = H - C;
  const BH = 0.095;
  const BI = 0.082;
  const H2 = H - BI;
  const A2 = A - BI * 0.41421356;
  const y0 = 0;
  const y1 = TOP - BH;
  const y2 = TOP;

  const outer = [
    [A, H], [H, A], [H, -A], [A, -H],
    [-A, -H], [-H, -A], [-H, A], [-A, H],
  ];
  const inner = [
    [A2, H2], [H2, A2], [H2, -A2], [A2, -H2],
    [-A2, -H2], [-H2, -A2], [-H2, A2], [-A2, H2],
  ];
  const INV_SQRT2 = Math.SQRT1_2;
  const sideNormals = [
    [INV_SQRT2, 0, INV_SQRT2],
    [1, 0, 0],
    [INV_SQRT2, 0, -INV_SQRT2],
    [0, 0, -1],
    [-INV_SQRT2, 0, -INV_SQRT2],
    [-1, 0, 0],
    [-INV_SQRT2, 0, INV_SQRT2],
    [0, 0, 1],
  ];

  const positions = [];
  const normals = [];
  const indices = [];

  const pushVert = (x, y, z, nx, ny, nz) => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    return idx;
  };

  // Vertical walls & corner chamfers
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) & 7;
    const [nx, ny, nz] = sideNormals[i];
    const [x0, z0] = outer[i];
    const [x1, z1] = outer[j];
    const b0 = pushVert(x0, y0, z0, nx, ny, nz);
    const b1 = pushVert(x1, y0, z1, nx, ny, nz);
    const u1 = pushVert(x1, y1, z1, nx, ny, nz);
    const u0 = pushVert(x0, y1, z0, nx, ny, nz);
    indices.push(b0, b1, u1, b0, u1, u0);
  }

  // 45° top bevel quads
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) & 7;
    const [sx, , sz] = sideNormals[i];
    const nx = sx * INV_SQRT2;
    const ny = INV_SQRT2;
    const nz = sz * INV_SQRT2;
    const [ox0, oz0] = outer[i];
    const [ox1, oz1] = outer[j];
    const [ix0, iz0] = inner[i];
    const [ix1, iz1] = inner[j];
    const u0 = pushVert(ox0, y1, oz0, nx, ny, nz);
    const u1 = pushVert(ox1, y1, oz1, nx, ny, nz);
    const t1 = pushVert(ix1, y2, iz1, nx, ny, nz);
    const t0 = pushVert(ix0, y2, iz0, nx, ny, nz);
    indices.push(u0, u1, t1, u0, t1, t0);
  }

  // Flat top octagon cap
  const capStart = positions.length / 3;
  for (let i = 0; i < 8; i++) {
    const [ix, iz] = inner[i];
    pushVert(ix, y2, iz, 0, 1, 0);
  }
  for (let i = 1; i < 7; i++) {
    indices.push(capStart, capStart + i, capStart + i + 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

const voxelTemplates = {
  false: cullBottomFaces(new THREE.BoxGeometry(0.91, TOP, 0.91).translate(0, TOP / 2, 0), 0.001),
  true: createChamferedVoxelGeometry(),
};

export function createInstancedVoxelGeometry(detail, capacity, dynamic) {
  const template = voxelTemplates[detail];
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(template.index.clone());
  geometry.setAttribute('position', template.attributes.position.clone());
  geometry.setAttribute('normal', template.attributes.normal.clone());

  const usage = dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage;
  const instAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  instAttr.setUsage(usage);
  geometry.setAttribute('aInst', instAttr);

  const colAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  colAttr.setUsage(usage);
  geometry.setAttribute('aColor', colAttr);

  const borderAttr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  borderAttr.setUsage(usage);
  geometry.setAttribute('aBorder', borderAttr);

  geometry.instanceCount = 0;
  return geometry;
}
