import { width, rows, drawable, MAX_COUNTRIES } from '../config/worldConfig.js';

/**
 * Detects enclosed enclave-host pairs (e.g., Lesotho inside South Africa, San Marino inside Italy)
 * so enclaves get crisp Level-0 quadtree silhouettes and slightly higher vertical lift on hover.
 */
export function detectEnclaves(raster, countriesById, countryIds) {
  const enclaveHost = new Map();
  const { data, width: W, height: H } = raster;
  const stride = W << 2;
  const totalPerim = new Uint32Array(MAX_COUNTRIES);
  const pairDirs = new Map(); // (a << 8) | b -> [W, E, N, S, count]

  const addDir = (a, b, dirIdx) => {
    const key = (a << 8) | b;
    let arr = pairDirs.get(key);
    if (!arr) {
      arr = [0, 0, 0, 0, 0];
      pairDirs.set(key, arr);
    }
    arr[dirIdx]++;
    arr[4]++;
  };

  for (let y = 0; y < H; y++) {
    const rowOffset = y * W;
    for (let x = 0; x < W; x++) {
      const i = (rowOffset + x) << 2;
      if (!drawable[data[i]]) continue;
      const cid = data[i + 2];
      if (!cid) continue;

      const wx = x > 0 ? x - 1 : W - 1;
      const ex = x + 1 < W ? x + 1 : 0;
      const wIdx = (rowOffset + wx) << 2;
      const eIdx = (rowOffset + ex) << 2;
      const wCid = drawable[data[wIdx]] ? data[wIdx + 2] : 0;
      const eCid = drawable[data[eIdx]] ? data[eIdx + 2] : 0;
      const nCid = y > 0 && drawable[data[i - stride]] ? data[i - stride + 2] : 0;
      const sCid = y + 1 < H && drawable[data[i + stride]] ? data[i + stride + 2] : 0;

      if (wCid !== cid) { totalPerim[cid]++; if (wCid > 0) addDir(cid, wCid, 0); }
      if (eCid !== cid) { totalPerim[cid]++; if (eCid > 0) addDir(cid, eCid, 1); }
      if (nCid !== cid) { totalPerim[cid]++; if (nCid > 0) addDir(cid, nCid, 2); }
      if (sCid !== cid) { totalPerim[cid]++; if (sCid > 0) addDir(cid, sCid, 3); }
    }
  }

  const bestHostCount = new Uint32Array(MAX_COUNTRIES);
  for (const [key, arr] of pairDirs) {
    const a = key >> 8;
    const b = key & 255;
    const ca = countriesById[a];
    const cb = countriesById[b];
    if (!ca || !cb || ca.cellCount >= cb.cellCount) continue;
    const frac = arr[4] / Math.max(1, totalPerim[a]);
    const allFourSides = arr[0] > 0 && arr[1] > 0 && arr[2] > 0 && arr[3] > 0;
    if (((frac >= 0.72 && allFourSides) || frac >= 0.85) && arr[4] > bestHostCount[a]) {
      bestHostCount[a] = arr[4];
      enclaveHost.set(a, b);
    }
  }

  // Catch micro-enclaves too small to appear at Level 1 (e.g., San Marino inside Italy)
  for (let k = 0; k < countryIds.length; k++) {
    const cid = countryIds[k];
    if (totalPerim[cid] > 0 || enclaveHost.has(cid)) continue;
    const c = countriesById[cid];
    if (!c || c.cellCount === 0) continue;
    const gx = Math.floor((c.cx + width * 0.5) * 2);
    const gy = Math.floor((c.cz + rows * 0.5) * 2);
    if (gx >= 0 && gx < W && gy >= 0 && gy < H) {
      const hi = (gy * W + gx) << 2;
      const hCid = drawable[data[hi]] ? data[hi + 2] : 0;
      const host = hCid ? countriesById[hCid] : null;
      if (hCid > 0 && hCid !== cid && host && host.cellCount > c.cellCount * 8) {
        enclaveHost.set(cid, hCid);
      }
    }
  }

  return enclaveHost;
}
