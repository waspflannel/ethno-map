import { width, rows, drawable } from '../config/worldConfig.js';
import { shared } from './shaders.js';

const FIELD_W = width;
const FIELD_H = rows;
const FIELD_N = FIELD_W * FIELD_H;
const FIELD_WC = FIELD_W >> 1;
const FIELD_HC = FIELD_H >> 1;
const FIELD_R = 64;
const FIELD_DIFF_SWEEPS = 12;
const FIELD_EPS = 0.015;
const FIELD_CACHE_LIMIT = 64;

/**
 * Creates a continuous, collision-free GPU parting-field controller.
 * Solves (Laplacian - k^2) Phi = 0 with Phi = 1 on the focused country (wrapping X across ±180°),
 * combines normalized harmonic outward flow with gentle linear distance decay (1 - d/R),
 * applies masked Neumann diffusion outside the focus mask, and smoothly cross-fades prev/curr fields.
 */
export function createPartingField(levels, countriesById) {
  const cid0 = new Uint8Array(FIELD_N);
  {
    const d0 = levels[0].data;
    for (let i = 0; i < FIELD_N; i++) {
      const o = i << 2;
      cid0[i] = drawable[d0[o]] ? d0[o + 2] : 0;
    }
  }

  const r1W = levels[1].width;
  const cid1 = new Uint8Array(levels[1].width * levels[1].height);
  {
    const d1 = levels[1].data;
    for (let i = 0; i < cid1.length; i++) {
      const o = i << 2;
      cid1[i] = drawable[d1[o]] ? d1[o + 2] : 0;
    }
  }

  // Reusable zero-GC scratch arrays for the multigrid PDE solver
  const pfMaskF = new Uint8Array(FIELD_N);
  const pfDist = new Float32Array(FIELD_N);
  const pfMaskC = new Uint8Array(FIELD_WC * FIELD_HC);
  const pfPhiC = new Float32Array(FIELD_WC * FIELD_HC);
  const pfPhi = new Float32Array(FIELD_N);
  const pfVx = new Float32Array(FIELD_N);
  const pfVz = new Float32Array(FIELD_N);
  const pfVx2 = new Float32Array(FIELD_N);
  const pfVz2 = new Float32Array(FIELD_N);
  const pfGx0 = new Float32Array(FIELD_N);
  const pfGz0 = new Float32Array(FIELD_N);

  const zeroFieldBytes = new Uint8Array(FIELD_N * 4);
  for (let i = 0; i < zeroFieldBytes.length; i += 4) {
    zeroFieldBytes[i] = 128;
    zeroFieldBytes[i + 1] = 128;
    zeroFieldBytes[i + 2] = 128;
    zeroFieldBytes[i + 3] = 255;
  }

  const fieldCache = new Map(); // LRU: `${scope}:${focusId}` -> Uint8Array(FIELD_N * 4)
  let activeEthnoLayer = null;

  function buildFocusMask(focusId) {
    pfMaskF.fill(0);
    let yMin = FIELD_H;
    let yMax = -1;

    const src0 = activeEthnoLayer ? activeEthnoLayer.primaryGid0 : cid0;
    const src1 = activeEthnoLayer ? activeEthnoLayer.primaryGid1 : cid1;
    const src1W = activeEthnoLayer ? activeEthnoLayer.levelW[1] : r1W;

    for (let y = 0; y < FIELD_H; y++) {
      const row = y * FIELD_W;
      for (let x = 0; x < FIELD_W; x++) {
        if (src0[row + x] === focusId) {
          pfMaskF[row + x] = 1;
          if (y < yMin) yMin = y;
          if (y > yMax) yMax = y;
        }
      }
    }

    // Fallback for small nations/groups absent at Level 0: project from Level 1
    if (yMax < 0) {
      for (let y = 0; y < FIELD_H; y++) {
        const y1 = y << 1;
        const row0 = y * FIELD_W;
        const row1a = y1 * src1W;
        const row1b = row1a + src1W;
        for (let x = 0; x < FIELD_W; x++) {
          const x1 = x << 1;
          if (
            src1[row1a + x1] === focusId ||
            src1[row1a + x1 + 1] === focusId ||
            src1[row1b + x1] === focusId ||
            src1[row1b + x1 + 1] === focusId
          ) {
            pfMaskF[row0 + x] = 1;
            if (y < yMin) yMin = y;
            if (y > yMax) yMax = y;
          }
        }
      }
    }

    // Fallback for micro-states or small enclaves only visible at Level 2+: stamp centroid cell
    if (yMax < 0) {
      let cx = NaN;
      let cz = NaN;
      if (activeEthnoLayer) {
        const g = activeEthnoLayer.dataset.groups[focusId - 1];
        if (g && g[7] > 0) {
          cx = g[8];
          cz = g[9];
        }
      } else {
        const c = countriesById[focusId];
        if (c && c.cellCount > 0) {
          cx = c.cx;
          cz = c.cz;
        }
      }
      if (Number.isFinite(cx) && Number.isFinite(cz)) {
        const gx = ((Math.floor(cx + FIELD_W * 0.5) % FIELD_W) + FIELD_W) % FIELD_W;
        const gy = Math.max(0, Math.min(FIELD_H - 1, Math.floor(cz + FIELD_H * 0.5)));
        pfMaskF[gy * FIELD_W + gx] = 1;
        yMin = gy;
        yMax = gy;
      }
    }

    return { yMin, yMax };
  }

  function computeChamferDistance(yMin, yMax, yLo, yHi) {
    pfDist.fill(1e9);
    for (let y = yMin; y <= yMax; y++) {
      const row = y * FIELD_W;
      for (let x = 0; x < FIELD_W; x++) {
        if (pfMaskF[row + x]) pfDist[row + x] = 0;
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let y = yLo; y <= yHi; y++) {
        const row = y * FIELD_W;
        const up = row - FIELD_W;
        for (let x = 0; x < FIELD_W; x++) {
          let d = pfDist[row + x];
          const xm = x === 0 ? FIELD_W - 1 : x - 1;
          if (pfDist[row + xm] + 1 < d) d = pfDist[row + xm] + 1;
          if (y > yLo) {
            if (pfDist[up + x] + 1 < d) d = pfDist[up + x] + 1;
            if (pfDist[up + xm] + 1.4142 < d) d = pfDist[up + xm] + 1.4142;
            const xp = x === FIELD_W - 1 ? 0 : x + 1;
            if (pfDist[up + xp] + 1.4142 < d) d = pfDist[up + xp] + 1.4142;
          }
          pfDist[row + x] = d;
        }
        for (let x = FIELD_W - 1; x >= 0; x--) {
          const xp = x === FIELD_W - 1 ? 0 : x + 1;
          if (pfDist[row + xp] + 1 < pfDist[row + x]) pfDist[row + x] = pfDist[row + xp] + 1;
        }
      }
      for (let y = yHi; y >= yLo; y--) {
        const row = y * FIELD_W;
        const dn = row + FIELD_W;
        for (let x = FIELD_W - 1; x >= 0; x--) {
          let d = pfDist[row + x];
          const xp = x === FIELD_W - 1 ? 0 : x + 1;
          if (pfDist[row + xp] + 1 < d) d = pfDist[row + xp] + 1;
          if (y < yHi) {
            if (pfDist[dn + x] + 1 < d) d = pfDist[dn + x] + 1;
            if (pfDist[dn + xp] + 1.4142 < d) d = pfDist[dn + xp] + 1.4142;
            const xm = x === 0 ? FIELD_W - 1 : x - 1;
            if (pfDist[dn + xm] + 1.4142 < d) d = pfDist[dn + xm] + 1.4142;
          }
          pfDist[row + x] = d;
        }
        for (let x = 0; x < FIELD_W; x++) {
          const xm = x === 0 ? FIELD_W - 1 : x - 1;
          if (pfDist[row + xm] + 1 < pfDist[row + x]) pfDist[row + x] = pfDist[row + xm] + 1;
        }
      }
    }
  }

  function solveHarmonicPotential(yMin, yMax, yLo, yHi) {
    pfMaskC.fill(0);
    pfPhiC.fill(0);
    const yLoC = Math.max(0, yLo >> 1);
    const yHiC = Math.min(FIELD_HC - 1, (yHi >> 1) + 1);

    for (let y = yMin; y <= yMax; y++) {
      const row = y * FIELD_W;
      const cyRow = (y >> 1) * FIELD_WC;
      for (let x = 0; x < FIELD_W; x++) {
        if (pfMaskF[row + x]) {
          const ci = cyRow + (x >> 1);
          pfMaskC[ci] = 1;
          pfPhiC[ci] = 1;
        }
      }
    }

    const invC = 1 / (4 + 0.0024);
    for (let it = 0; it < 75; it++) {
      for (let y = yLoC; y <= yHiC; y++) {
        const row = y * FIELD_WC;
        const up = (y > 0 ? y - 1 : 0) * FIELD_WC;
        const dn = (y < FIELD_HC - 1 ? y + 1 : FIELD_HC - 1) * FIELD_WC;
        for (let x = 0; x < FIELD_WC; x++) {
          const i = row + x;
          if (pfMaskC[i]) continue;
          const xm = x === 0 ? FIELD_WC - 1 : x - 1;
          const xp = x === FIELD_WC - 1 ? 0 : x + 1;
          const avg = (pfPhiC[row + xm] + pfPhiC[row + xp] + pfPhiC[up + x] + pfPhiC[dn + x]) * invC;
          pfPhiC[i] += 1.65 * (avg - pfPhiC[i]);
        }
      }
    }

    pfPhi.fill(0);
    for (let y = yLo; y <= yHi; y++) {
      const cy = Math.min(FIELD_HC - 1, y >> 1);
      const cy2 = Math.min(FIELD_HC - 1, cy + 1);
      const fy = (y & 1) ? 0.5 : 0.0;
      const row = y * FIELD_W;
      const cRow0 = cy * FIELD_WC;
      const cRow1 = cy2 * FIELD_WC;
      for (let x = 0; x < FIELD_W; x++) {
        const i = row + x;
        if (pfMaskF[i]) {
          pfPhi[i] = 1;
          continue;
        }
        const cx = x >> 1;
        const cx2 = cx + 1 < FIELD_WC ? cx + 1 : 0;
        const fx = (x & 1) ? 0.5 : 0.0;
        const p00 = pfPhiC[cRow0 + cx];
        const p10 = pfPhiC[cRow0 + cx2];
        const p01 = pfPhiC[cRow1 + cx];
        const p11 = pfPhiC[cRow1 + cx2];
        pfPhi[i] = (p00 * (1 - fx) + p10 * fx) * (1 - fy) + (p01 * (1 - fx) + p11 * fx) * fy;
      }
    }

    const invF = 1 / (4 + 0.0006);
    for (let it = 0; it < 28; it++) {
      for (let y = yLo; y <= yHi; y++) {
        const row = y * FIELD_W;
        const up = (y > 0 ? y - 1 : 0) * FIELD_W;
        const dn = (y < FIELD_H - 1 ? y + 1 : FIELD_H - 1) * FIELD_W;
        for (let x = 0; x < FIELD_W; x++) {
          const i = row + x;
          if (pfMaskF[i]) continue;
          const xm = x === 0 ? FIELD_W - 1 : x - 1;
          const xp = x === FIELD_W - 1 ? 0 : x + 1;
          const avg = (pfPhi[row + xm] + pfPhi[row + xp] + pfPhi[up + x] + pfPhi[dn + x]) * invF;
          pfPhi[i] += 1.5 * (avg - pfPhi[i]);
        }
      }
    }
  }

  function getFieldBytes(focusId) {
    if (!focusId) return zeroFieldBytes;
    const cacheKey = activeEthnoLayer ? `${activeEthnoLayer.id}:${focusId}` : `c:${focusId}`;
    const hit = fieldCache.get(cacheKey);
    if (hit) {
      fieldCache.delete(cacheKey);
      fieldCache.set(cacheKey, hit);
      return hit;
    }

    const { yMin, yMax } = buildFocusMask(focusId);
    if (yMax < 0) return zeroFieldBytes;

    const yLo = Math.max(0, yMin - FIELD_R - 8);
    const yHi = Math.min(FIELD_H - 1, yMax + FIELD_R + 8);

    computeChamferDistance(yMin, yMax, yLo, yHi);
    solveHarmonicPotential(yMin, yMax, yLo, yHi);

    // Normalized harmonic outward direction × gentle linear distance decay
    pfVx.fill(0);
    pfVz.fill(0);
    pfGx0.fill(0);
    pfGz0.fill(0);
    const invR = 1 / FIELD_R;
    for (let y = yLo; y <= yHi; y++) {
      const row = y * FIELD_W;
      const up = (y > 0 ? y - 1 : 0) * FIELD_W;
      const dn = (y < FIELD_H - 1 ? y + 1 : FIELD_H - 1) * FIELD_W;
      for (let x = 0; x < FIELD_W; x++) {
        const i = row + x;
        if (pfMaskF[i]) continue;
        const d = pfDist[i];
        if (d >= FIELD_R) continue;
        const xm = x === 0 ? FIELD_W - 1 : x - 1;
        const xp = x === FIELD_W - 1 ? 0 : x + 1;
        const gx = (pfPhi[row + xm] - pfPhi[row + xp]) * 0.5;
        const gz = (pfPhi[up + x] - pfPhi[dn + x]) * 0.5;
        const mag = Math.hypot(gx, gz);
        const s = (1 - d * invR) / (mag + FIELD_EPS);
        pfVx[i] = gx * s;
        pfVz[i] = gz * s;
        if (mag > 1e-6) {
          pfGx0[i] = gx / mag;
          pfGz0[i] = gz / mag;
        }
      }
    }

    // Masked Neumann diffusion outside focusId smooths concave bays without bleeding across thin nations
    let srcX = pfVx;
    let srcZ = pfVz;
    let dstX = pfVx2;
    let dstZ = pfVz2;
    for (let s = 0; s < FIELD_DIFF_SWEEPS; s++) {
      for (let y = yLo; y <= yHi; y++) {
        const row = y * FIELD_W;
        const up = (y > 0 ? y - 1 : 0) * FIELD_W;
        const dn = (y < FIELD_H - 1 ? y + 1 : FIELD_H - 1) * FIELD_W;
        for (let x = 0; x < FIELD_W; x++) {
          const i = row + x;
          if (pfMaskF[i] || pfDist[i] >= FIELD_R + 2) {
            dstX[i] = 0;
            dstZ[i] = 0;
            continue;
          }
          const xm = x === 0 ? FIELD_W - 1 : x - 1;
          const xp = x === FIELD_W - 1 ? 0 : x + 1;
          let sx = srcX[i] * 2;
          let sz = srcZ[i] * 2;
          let w = 2;
          if (!pfMaskF[row + xm]) { sx += srcX[row + xm]; sz += srcZ[row + xm]; w++; }
          if (!pfMaskF[row + xp]) { sx += srcX[row + xp]; sz += srcZ[row + xp]; w++; }
          if (!pfMaskF[up + x]) { sx += srcX[up + x]; sz += srcZ[up + x]; w++; }
          if (!pfMaskF[dn + x]) { sx += srcX[dn + x]; sz += srcZ[dn + x]; w++; }
          dstX[i] = sx / w;
          dstZ[i] = sz / w;
        }
      }
      const tx = srcX; srcX = dstX; dstX = tx;
      const tz = srcZ; srcZ = dstZ; dstZ = tz;
    }

    // Enforce non-penetration along outward normal near focus border
    for (let y = yLo; y <= yHi; y++) {
      const row = y * FIELD_W;
      for (let x = 0; x < FIELD_W; x++) {
        const i = row + x;
        if (pfMaskF[i] || pfDist[i] > 2.5) continue;
        const nx = pfGx0[i];
        const nz = pfGz0[i];
        if (nx === 0 && nz === 0) continue;
        const dot = srcX[i] * nx + srcZ[i] * nz;
        if (dot < 0) {
          srcX[i] -= dot * nx;
          srcZ[i] -= dot * nz;
        }
      }
    }

    // Extrapolate clean one-sided focus perimeter cells so bilinear GPU sampling preserves full outward moat
    for (let y = yMin; y <= yMax; y++) {
      const row = y * FIELD_W;
      const up = (y > 0 ? y - 1 : 0) * FIELD_W;
      const dn = (y < FIELD_H - 1 ? y + 1 : FIELD_H - 1) * FIELD_W;
      for (let x = 0; x < FIELD_W; x++) {
        const i = row + x;
        if (!pfMaskF[i]) continue;
        const xm = x === 0 ? FIELD_W - 1 : x - 1;
        const xp = x === FIELD_W - 1 ? 0 : x + 1;
        const nL = !pfMaskF[row + xm];
        const nR = !pfMaskF[row + xp];
        const nU = !pfMaskF[up + x];
        const nD = !pfMaskF[dn + x];
        if ((nL && nR) || (nU && nD)) continue;
        let sx = 0;
        let sz = 0;
        let cnt = 0;
        if (nL) { sx += srcX[row + xm]; sz += srcZ[row + xm]; cnt++; }
        if (nR) { sx += srcX[row + xp]; sz += srcZ[row + xp]; cnt++; }
        if (nU) { sx += srcX[up + x]; sz += srcZ[up + x]; cnt++; }
        if (nD) { sx += srcX[dn + x]; sz += srcZ[dn + x]; cnt++; }
        if (cnt > 0) {
          srcX[i] = sx / cnt;
          srcZ[i] = sz / cnt;
        }
      }
    }

    // Quantize to RGBA Uint8Array (128 encodes exact 0.0)
    const bytes = new Uint8Array(FIELD_N * 4);
    for (let i = 0; i < FIELD_N; i++) {
      const o = i << 2;
      const vx = srcX[i] < -1 ? -1 : (srcX[i] > 1 ? 1 : srcX[i]);
      const vz = srcZ[i] < -1 ? -1 : (srcZ[i] > 1 ? 1 : srcZ[i]);
      bytes[o] = Math.round(vx * 127 + 128);
      bytes[o + 1] = Math.round(vz * 127 + 128);
      bytes[o + 2] = 128;
      bytes[o + 3] = 255;
    }

    if (fieldCache.size >= FIELD_CACHE_LIMIT) {
      fieldCache.delete(fieldCache.keys().next().value);
    }
    fieldCache.set(cacheKey, bytes);
    return bytes;
  }

  let prevId = 0;
  let currId = 0;
  let prevBytes = zeroFieldBytes;
  let currBytes = zeroFieldBytes;
  let weightPrev = 0;
  let weightCurr = 0;

  function syncUniforms() {
    shared.uPushPrevId.value = prevId;
    shared.uPushCurrId.value = currId;
    shared.uPushWeightPrev.value = weightPrev;
    shared.uPushWeightCurr.value = weightCurr;
  }

  function swapTextures() {
    const tmp = shared.uPushPrev.value;
    shared.uPushPrev.value = shared.uPushCurr.value;
    shared.uPushCurr.value = tmp;
  }

  function setTarget(focusId) {
    if (!focusId || focusId === currId) return;
    if (focusId === prevId && weightPrev > 0.005) {
      swapTextures();
      [prevBytes, currBytes] = [currBytes, prevBytes];
      [prevId, currId] = [currId, prevId];
      [weightPrev, weightCurr] = [weightCurr, weightPrev];
      syncUniforms();
      return;
    }

    swapTextures();
    prevId = currId;
    prevBytes = currBytes;
    weightPrev = weightCurr;

    currId = focusId;
    currBytes = getFieldBytes(focusId);
    weightCurr = 0;

    const tex = shared.uPushCurr.value;
    tex.image.data.set(currBytes);
    tex.needsUpdate = true;
    syncUniforms();
  }

  function update(dt, targetFocusId, basePush) {
    if (targetFocusId > 0) {
      setTarget(targetFocusId);
      weightCurr += (basePush - weightCurr) * (1 - Math.exp(-dt * 9.5));
      if (Math.abs(weightCurr - basePush) < 0.006) weightCurr = basePush;
      weightPrev += (0 - weightPrev) * (1 - Math.exp(-dt * 11.0));
      if (weightPrev < 0.006) {
        weightPrev = 0;
        prevId = 0;
        prevBytes = zeroFieldBytes;
      }
    } else {
      const kOut = 1 - Math.exp(-dt * 7.5);
      weightCurr += (0 - weightCurr) * kOut;
      weightPrev += (0 - weightPrev) * kOut;
      if (weightCurr < 0.006) {
        weightCurr = 0;
        currId = 0;
        currBytes = zeroFieldBytes;
      }
      if (weightPrev < 0.006) {
        weightPrev = 0;
        prevId = 0;
        prevBytes = zeroFieldBytes;
      }
    }
    syncUniforms();
    const targetCurr = targetFocusId > 0 ? basePush : 0;
    return Math.abs(weightCurr - targetCurr) > 0.006 || weightPrev > 0.006;
  }

  function sampleFieldBilinear(bytes, wx, wz, out) {
    let u = (wx + FIELD_W * 0.5) / FIELD_W;
    u -= Math.floor(u);
    let v = (wz + FIELD_H * 0.5) / FIELD_H;
    if (v < 0) v = 0;
    else if (v > 1) v = 1;
    const fx = u * FIELD_W - 0.5;
    const fy = v * FIELD_H - 0.5;
    const fxF = Math.floor(fx);
    const fyF = Math.floor(fy);
    const x0 = ((fxF % FIELD_W) + FIELD_W) % FIELD_W;
    const x1 = x0 + 1 < FIELD_W ? x0 + 1 : 0;
    const y0 = fyF < 0 ? 0 : (fyF >= FIELD_H ? FIELD_H - 1 : fyF);
    const y1 = y0 + 1 < FIELD_H ? y0 + 1 : FIELD_H - 1;
    const tx = fx - fxF;
    const ty = fy < 0 ? 0 : (fy >= FIELD_H - 1 ? 0 : fy - fyF);
    const i00 = (y0 * FIELD_W + x0) << 2;
    const i10 = (y0 * FIELD_W + x1) << 2;
    const i01 = (y1 * FIELD_W + x0) << 2;
    const i11 = (y1 * FIELD_W + x1) << 2;
    const otx = 1 - tx;
    const oty = 1 - ty;
    const rx = (bytes[i00] * otx + bytes[i10] * tx) * oty + (bytes[i01] * otx + bytes[i11] * tx) * ty;
    const rz = (bytes[i00 + 1] * otx + bytes[i10 + 1] * tx) * oty + (bytes[i01 + 1] * otx + bytes[i11 + 1] * tx) * ty;
    out.x = (rx - 128) * (1 / 127);
    out.y = (rz - 128) * (1 / 127);
  }

  const tmpSample = { x: 0, y: 0 };
  function sample(wx, wz, cid, out) {
    let px = 0;
    let pz = 0;
    if (weightPrev > 0.0005 && (cid === 0 || cid !== prevId)) {
      sampleFieldBilinear(prevBytes, wx, wz, tmpSample);
      px += tmpSample.x * weightPrev;
      pz += tmpSample.y * weightPrev;
    }
    if (weightCurr > 0.0005 && (cid === 0 || cid !== currId)) {
      sampleFieldBilinear(currBytes, wx, wz, tmpSample);
      px += tmpSample.x * weightCurr;
      pz += tmpSample.y * weightCurr;
    }
    out.x = px;
    out.y = pz;
    return out;
  }

  function setEthnoLayer(layer) {
    const next = layer || null;
    if (next === activeEthnoLayer) return;
    activeEthnoLayer = next;
    prevId = 0;
    currId = 0;
    prevBytes = zeroFieldBytes;
    currBytes = zeroFieldBytes;
    weightPrev = 0;
    weightCurr = 0;
    shared.uPushPrev.value.image.data.set(zeroFieldBytes);
    shared.uPushPrev.value.needsUpdate = true;
    shared.uPushCurr.value.image.data.set(zeroFieldBytes);
    shared.uPushCurr.value.needsUpdate = true;
    syncUniforms();
  }

  return {
    update,
    sample,
    setEthnoLayer,
    get prevId() { return prevId; },
    get currId() { return currId; },
    get weightPrev() { return weightPrev; },
    get weightCurr() { return weightCurr; },
  };
}
