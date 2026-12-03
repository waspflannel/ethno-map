/**
 * Runtime loader & geographic + 25-D PCA proximity engine for the real
 * AADR v66.p1 (Harvard Dataverse V14) + Global25 Modern & Ancient DNA Atlas.
 *
 * Exposes two seamlessly switchable datasets sharing one 25-D genetic space:
 *   - 'modern':  304 real modern populations (HGDP + 1000G + SGDP + Human Origins)
 *   - 'ancient': 1,159 real ancient archaeological cohorts with radiocarbon dates (BP)
 */
import { bounds, latFromWorldZ, width } from '../config/worldConfig.js';

const DEG2RAD = Math.PI / 180;
const EARTH_R_KM = 6371.0;

export function haversineKm(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const dp = (lat2 - lat1) * DEG2RAD;
  const dl = (lon2 - lon1) * DEG2RAD;
  const a = Math.sin(dp * 0.5) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl * 0.5) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function lonFromWorldX(wx) {
  const wrapped = ((((wx + width * 0.5) % width) + width) % width) / width;
  return bounds.west + wrapped * (bounds.east - bounds.west);
}

/**
 * Land-locked, country-respecting spatial-grid micro-decluster for co-located sites
 * (e.g. multiple cohorts sampled in the same city or region).
 * Never pushes a pin off dry land into the sea, and strongly prefers keeping pins
 * within their original country boundary and tight radius.
 */
function computePinCoordinates(populations, terrain, minSep = 0.28, maxDrift = 0.48, iterations = 6) {
  const n = populations.length;
  const px = new Float32Array(n);
  const pz = new Float32Array(n);
  const ox = new Float32Array(n);
  const oz = new Float32Array(n);
  const onLand = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const p = populations[i];
    ox[i] = Number.isFinite(p.anchorX) ? p.anchorX : p.wx;
    oz[i] = Number.isFinite(p.anchorZ) ? p.anchorZ : p.wz;
    px[i] = ox[i];
    pz[i] = oz[i];
    if (terrain && terrain.checkLandAt) {
      onLand[i] = terrain.checkLandAt(ox[i], oz[i]).isLand ? 1 : 0;
    }
  }

  // Try stepping a pin toward (dx, dz); if that lands on water or leaves its country,
  // probe rotated inland angles so coastal pins stay strictly on dry land.
  const ANGLE_OFFSETS = [0, 0.55, -0.55, 1.15, -1.15, 1.85, -1.85, 2.55, -2.55, Math.PI];
  const tryMove = (idx, stepX, stepZ) => {
    const stepLen = Math.hypot(stepX, stepZ);
    if (stepLen < 1e-5) return;
    const baseAng = Math.atan2(stepZ, stepX);
    const cid = populations[idx].countryId || 0;
    const requireLand = onLand[idx] === 1 && terrain && terrain.checkLandAt;

    let bestAnyLand = null;

    for (let a = 0; a < ANGLE_OFFSETS.length; a++) {
      const ang = baseAng + ANGLE_OFFSETS[a];
      let nx = px[idx] + Math.cos(ang) * stepLen;
      let nz = pz[idx] + Math.sin(ang) * stepLen;

      // Clamp tightly to maxDrift from the true geographic anchor
      const dOx = nx - ox[idx];
      const dOz = nz - oz[idx];
      const dr = Math.hypot(dOx, dOz);
      if (dr > maxDrift) {
        const s = maxDrift / dr;
        nx = ox[idx] + dOx * s;
        nz = oz[idx] + dOz * s;
      }

      if (!requireLand) {
        px[idx] = nx;
        pz[idx] = nz;
        return;
      }

      const hit = terrain.checkLandAt(nx, nz);
      if (!hit.isLand) continue;
      if (cid === 0 || hit.countryId === cid) {
        px[idx] = nx;
        pz[idx] = nz;
        return;
      }
      if (!bestAnyLand) bestAnyLand = [nx, nz];
    }

    // Fallback: only accept another country's land if same-country land was completely blocked (tiny border enclave)
    if (bestAnyLand && Math.hypot(bestAnyLand[0] - ox[idx], bestAnyLand[1] - oz[idx]) <= minSep * 0.85) {
      px[idx] = bestAnyLand[0];
      pz[idx] = bestAnyLand[1];
    }
  };

  const cellSize = Math.max(minSep * 1.4, 0.45);

  for (let iter = 0; iter < iterations; iter++) {
    const grid = new Map();
    for (let i = 0; i < n; i++) {
      const cx = Math.floor(px[i] / cellSize);
      const cz = Math.floor(pz[i] / cellSize);
      const key = `${cx},${cz}`;
      let list = grid.get(key);
      if (!list) {
        list = [];
        grid.set(key, list);
      }
      list.push(i);
    }

    for (let i = 0; i < n; i++) {
      const cx = Math.floor(px[i] / cellSize);
      const cz = Math.floor(pz[i] / cellSize);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const bucket = grid.get(`${cx + dx},${cz + dz}`);
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const j = bucket[b];
            if (j <= i) continue;
            let ddx = px[j] - px[i];
            let ddz = pz[j] - pz[i];
            let d = Math.hypot(ddx, ddz);
            if (d < minSep) {
              if (d < 1e-4) {
                const ang = ((i * 2.39996 + j * 1.1) % (Math.PI * 2));
                ddx = Math.cos(ang);
                ddz = Math.sin(ang);
                d = 1;
              }
              const push = (minSep - d) * 0.46;
              const ux = ddx / d;
              const uz = ddz / d;
              tryMove(i, -ux * push, -uz * push);
              tryMove(j, ux * push, uz * push);
            }
          }
        }
      }
    }
  }

  for (let i = 0; i < n; i++) {
    populations[i].pinX = px[i];
    populations[i].pinZ = pz[i];
    if (terrain && terrain.checkLandAt) {
      const finalHit = terrain.checkLandAt(px[i], pz[i]);
      if (finalHit.isLand) {
        populations[i].surfaceY = finalHit.topY;
        populations[i].elevation = finalHit.elevation || 0;
      }
    }
  }
}

function hydrateCohortList(list, datasetKey) {
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    p.datasetKey = datasetKey;
    p.idx = i;
    p.countryId = 0;
    p.countryName = p.country || '';
    p.anchorX = p.wx;
    p.anchorZ = p.wz;
    p.pinX = p.wx;
    p.pinZ = p.wz;
    p.surfaceY = 1.0;
    p.elevation = 0;
    p.relatives = (p.rel || []).map(([idx, affinity, km]) => ({ idx, affinity, km }));
    p.crossRelatives = (p.cross || []).map(([idx, affinity, km]) => ({ idx, affinity, km }));
    delete p.rel;
    delete p.cross;
  }
}

export async function loadGenomeAtlas() {
  const base = `${import.meta.env.BASE_URL}genome/`;
  const atlas = await fetch(`${base}genome_atlas.json`).then(r => {
    if (!r.ok) throw new Error('Missing genome_atlas.json');
    return r.json();
  });

  hydrateCohortList(atlas.modern, 'modern');
  hydrateCohortList(atlas.ancient, 'ancient');

  const layers = {
    modern: {
      key: 'modern',
      label: 'Modern DNA',
      groupHeading: 'Super-Regions · AADR v66.p1',
      populations: atlas.modern,
      groups: atlas.modernRegions,
      groupsById: Object.fromEntries(atlas.modernRegions.map(r => [r.id, r])),
      totalPopulations: atlas.meta.modernPopulations,
      totalSamples: atlas.meta.modernSamples,
    },
    ancient: {
      key: 'ancient',
      label: 'Ancient DNA',
      groupHeading: 'Archaeological Eras · AADR v66.p1',
      populations: atlas.ancient,
      groups: atlas.ancientEras,
      groupsById: Object.fromEntries(atlas.ancientEras.map(r => [r.id, r])),
      totalPopulations: atlas.meta.ancientPopulations,
      totalSamples: atlas.meta.ancientSamples,
    },
  };

  // Non-diaspora modern cohorts for geographic proximity lookups on the Ethno-Map
  const localModern = atlas.modern
    .map((pop, idx) => ({ pop, idx }))
    .filter(e => !e.pop.diaspora);

  function getLayer(eraMode = 'modern') {
    return eraMode === 'ancient' ? layers.ancient : layers.modern;
  }

  function bindTerrain(terrain) {
    if (!terrain || !terrain.sampleSurfaceAt) return;

    const bindList = list => {
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const hit = terrain.sampleSurfaceAt(p.wx, p.wz);
        p.countryId = hit.countryId || 0;
        if (!p.countryName && hit.countryName) p.countryName = hit.countryName;
        p.surfaceY = Number.isFinite(hit.topY) ? hit.topY : 1.0;
        p.elevation = hit.elevation || 0;
        // Snap any coastal/rounded water-grazing coordinate cleanly onto the nearest dry-land voxel
        p.anchorX = Number.isFinite(hit.landX) ? hit.landX : p.wx;
        p.anchorZ = Number.isFinite(hit.landZ) ? hit.landZ : p.wz;
      }
    };
    bindList(atlas.modern);
    bindList(atlas.ancient);

    // Run land-locked micro-declustering AFTER terrain binding so pins stay strictly on land
    computePinCoordinates(atlas.modern, terrain, 0.28, 0.48, 6);
    computePinCoordinates(atlas.ancient, terrain, 0.18, 0.34, 5);

    const computeGroupGeoBounds = (groups, list, excludeDiaspora) => {
      for (const g of groups) {
        const native = excludeDiaspora
          ? list.filter(p => p.regionIdx === g.idx && !p.diaspora)
          : list.filter(p => p.regionIdx === g.idx);
        const src = native.length > 0 ? native : list.filter(p => p.regionIdx === g.idx);
        if (src.length === 0) continue;
        let sx = 0;
        let sz = 0;
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (const m of src) {
          sx += m.wx;
          sz += m.wz;
          if (m.wx < minX) minX = m.wx;
          if (m.wx > maxX) maxX = m.wx;
          if (m.wz < minZ) minZ = m.wz;
          if (m.wz > maxZ) maxZ = m.wz;
        }
        g.geoCx = sx / src.length;
        g.geoCz = sz / src.length;
        g.geoSpan = Math.max(maxX - minX, maxZ - minZ, 30);
      }
    };
    computeGroupGeoBounds(atlas.modernRegions, atlas.modern, true);
    computeGroupGeoBounds(atlas.ancientEras, atlas.ancient, false);
  }

  function findNearestPopulationsAtWorldXZ(wx, wz, limit = 1, includeDiaspora = false, eraMode = 'modern') {
    const lat = latFromWorldZ(wz);
    const lon = lonFromWorldX(wx);
    const pool =
      eraMode === 'ancient'
        ? atlas.ancient.map((pop, idx) => ({ pop, idx }))
        : includeDiaspora
          ? atlas.modern.map((pop, idx) => ({ pop, idx }))
          : localModern;

    const scored = [];
    for (let i = 0; i < pool.length; i++) {
      const { pop, idx } = pool[i];
      const km = haversineKm(lat, lon, pop.lat, pop.lon);
      scored.push({ pop, idx, km });
    }
    scored.sort((a, b) => a.km - b.km);
    return scored.slice(0, limit);
  }

  function findPopulationForCountry(countryId, wx, wz, eraMode = 'modern', filterGroupIdx = -1) {
    const list = getLayer(eraMode).populations;
    if (countryId > 0) {
      let bestIdx = -1;
      let bestD = Infinity;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (filterGroupIdx >= 0 && p.regionIdx !== filterGroupIdx) continue;
        if (p.countryId === countryId) {
          const d = Math.hypot(p.wx - wx, p.wz - wz);
          if (d < bestD) {
            bestD = d;
            bestIdx = i;
          }
        }
      }
      if (bestIdx >= 0) return bestIdx;
    }

    // Fallback to nearest cohort matching filter
    const lat = latFromWorldZ(wz);
    const lon = lonFromWorldX(wx);
    let bestIdx = -1;
    let bestKm = Infinity;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (filterGroupIdx >= 0 && p.regionIdx !== filterGroupIdx) continue;
      const km = haversineKm(lat, lon, p.lat, p.lon);
      if (km < bestKm) {
        bestKm = km;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function searchPopulations(query, eraMode = 'modern', limit = 20) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const layer = getLayer(eraMode);
    const list = layer.populations;
    const groups = layer.groups;
    const results = [];

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const idLow = p.id.toLowerCase();
      const nameLow = p.fullName.toLowerCase();
      const countryLow = (p.countryName || '').toLowerCase();
      const locLow = (p.locality || '').toLowerCase();
      const dateLow = (p.dateLabel || '').toLowerCase();
      const grpLow = (groups[p.regionIdx]?.name || '').toLowerCase();

      let score = 0;
      if (idLow === q || nameLow === q || countryLow === q) score = 100;
      else if (idLow.startsWith(q) || nameLow.startsWith(q) || countryLow.startsWith(q)) score = 84;
      else if (nameLow.includes(q) || idLow.includes(q) || countryLow.includes(q)) score = 64;
      else if (locLow.includes(q) || dateLow.includes(q)) score = 46;
      else if (grpLow.includes(q)) score = 32;

      if (score > 0) results.push({ pop: p, idx: i, score });
    }
    results.sort((a, b) => b.score - a.score || b.pop.n - a.pop.n);
    return results.slice(0, limit);
  }

  return {
    atlas,
    layers,
    getLayer,
    bindTerrain,
    findNearestPopulationsAtWorldXZ,
    findPopulationForCountry,
    searchPopulations,
  };
}
