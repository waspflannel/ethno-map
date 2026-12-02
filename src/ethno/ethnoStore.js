/**
 * Async loader & cache for Ethno-Map pyramids (public/ethno/{layer}/{0..3}.png + {layer}.json).
 * Lazily fetches each layer once on first activation and caches decoded ImageData + linear LUTs.
 */
import { buildGroupColorLut, decodeCellSignature, getPrimaryGroupId } from './ethnoLogic.js';

const ETHNO_MAX_LEVEL = 3;

async function loadEthnoPng(layerId, level) {
  const res = await fetch(`${import.meta.env.BASE_URL}ethno/${layerId}/${level}.png`);
  if (!res.ok) throw new Error(`Missing ethno layer ${layerId} level ${level}`);
  const bitmap = await createImageBitmap(await res.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

async function loadEthnoMeta(layerId) {
  const res = await fetch(`${import.meta.env.BASE_URL}ethno/${layerId}.json`);
  if (!res.ok) throw new Error(`Missing ethno metadata for ${layerId}`);
  return res.json();
}

export function createEthnoStore() {
  const cache = new Map();
  const inflight = new Map();

  async function loadLayer(layerId) {
    if (cache.has(layerId)) return cache.get(layerId);
    if (inflight.has(layerId)) return inflight.get(layerId);

    const promise = (async () => {
      const [dataset, ...rasters] = await Promise.all([
        loadEthnoMeta(layerId),
        ...Array.from({ length: ETHNO_MAX_LEVEL + 1 }, (_, lvl) => loadEthnoPng(layerId, lvl)),
      ]);

      const colorLutLin = buildGroupColorLut(dataset);
      const levelData = rasters.map(r => r.data);
      const levelW = rasters.map(r => r.width);
      const levelH = rasters.map(r => r.height);

      // Pre-decode primary group IDs at L0 and L1 for fast parting-field focus masks
      const buildPrimaryGrid = lvl => {
        const w = levelW[lvl];
        const h = levelH[lvl];
        const src = levelData[lvl];
        const out = new Uint16Array(w * h);
        for (let i = 0; i < out.length; i++) {
          const o = i << 2;
          const sigId = ((src[o + 2] & 0x0f) << 16) | (src[o] << 8) | src[o + 1];
          if (sigId > 0) out[i] = getPrimaryGroupId(sigId, dataset);
        }
        return out;
      };
      const primaryGid0 = buildPrimaryGrid(0);
      const primaryGid1 = buildPrimaryGrid(1);

      // Fast sampling helper supporting terrain levels 0..4 (L4 maps cleanly onto L3 via >> 1)
      function sampleAt(terrainLvl, x, y) {
        const shift = Math.max(0, terrainLvl - ETHNO_MAX_LEVEL);
        const el = Math.min(ETHNO_MAX_LEVEL, terrainLvl);
        const ex = x >> shift;
        const ey = y >> shift;
        const W = levelW[el];
        const H = levelH[el];
        if (ey < 0 || ey >= H) return { sigId: 0, overlapCount: 0, primaryGid: 0 };
        const wx = ((ex % W) + W) % W;
        const idx = (ey * W + wx) << 2;
        const data = levelData[el];
        const { sigId, overlapCount } = decodeCellSignature(data[idx], data[idx + 1], data[idx + 2]);
        const primaryGid = getPrimaryGroupId(sigId, dataset);
        return { sigId, overlapCount, primaryGid };
      }

      const loaded = {
        id: layerId,
        maxLevel: ETHNO_MAX_LEVEL,
        dataset,
        colorLutLin,
        levelData,
        levelW,
        levelH,
        primaryGid0,
        primaryGid1,
        sampleAt,
      };
      cache.set(layerId, loaded);
      inflight.delete(layerId);
      return loaded;
    })().catch(err => {
      inflight.delete(layerId);
      throw err;
    });

    inflight.set(layerId, promise);
    return promise;
  }

  return {
    loadLayer,
    getCached: layerId => cache.get(layerId) || null,
  };
}
