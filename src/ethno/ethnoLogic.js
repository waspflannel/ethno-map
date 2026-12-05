/**
 * Pure domain logic for the Ethno-Map:
 * cell-signature decoding, multi-group overlap resolution, taxonomy & population enrichment,
 * search/filtering, and linear-space terrain+ethnicity color compositing.
 */

export const AES_LABELS = [
  null,
  'Not endangered',
  'Threatened',
  'Shifting',
  'Moribund',
  'Nearly extinct',
  'Extinct',
];

export const ETHNO_LAYER_SPECS = [
  {
    id: 'imb2026',
    label: 'Ethnolinguistic · 2026 (IMB)',
    shortLabel: 'Ethnolinguistic 2026',
    subtitle: 'Modern ethnic and language groups living worldwide today',
    license: 'Open Data',
  },
  {
    id: 'geoepr',
    label: 'Political Ethnicity · GeoEPR 2023',
    shortLabel: 'Political (GeoEPR)',
    subtitle: 'Politically active ethnic groups within each country',
    license: 'CC BY-NC-SA 4.0',
  },
  {
    id: 'native_land',
    label: 'Indigenous Territories · Native Land',
    shortLabel: 'Indigenous Territories',
    subtitle: 'Traditional Indigenous homelands and overlapping territories',
    license: 'Non-Commercial',
  },
  {
    id: 'contact',
    label: 'Ancestral · Contact Era',
    shortLabel: 'Contact Era',
    subtitle: 'Historical language homelands before modern colonial shifts',
    license: 'CC BY 4.0',
  },
];

export function formatPopulation(pop, compact = true) {
  if (!Number.isFinite(pop) || pop <= 0) return '';
  if (!compact) return Math.round(pop).toLocaleString();
  if (pop >= 1_000_000_000) return `${(pop / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '')}B`;
  if (pop >= 100_000_000) return `${Math.round(pop / 1_000_000)}M`;
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (pop >= 10_000) return `${Math.round(pop / 1_000).toLocaleString()}K`;
  return Math.round(pop).toLocaleString();
}

export function decodeCellSignature(r, g, b) {
  const sigId = ((b & 0x0f) << 16) | (r << 8) | g;
  const overlapCount = (b >>> 4) & 0x0f;
  return { sigId, overlapCount };
}

export function getPrimaryGroupId(sigId, dataset) {
  if (!sigId || !dataset) return 0;
  const gc = dataset.groups.length;
  if (sigId <= gc) return sigId;
  const combo = dataset.combos[sigId - gc - 1];
  return combo && combo.length > 0 ? combo[0] : 0;
}

export function getGroupIdsAtSignature(sigId, dataset) {
  if (!sigId || !dataset) return [];
  const gc = dataset.groups.length;
  if (sigId <= gc) return [sigId];
  const combo = dataset.combos[sigId - gc - 1];
  return combo || [];
}

export function hydrateGroup(gid, dataset) {
  if (!gid || !dataset) return null;
  const raw = dataset.groups[gid - 1];
  if (!raw) return null;
  const fam = dataset.families[raw[2]] || { name: 'Unclassified', color: '#8f7ba6', code: '' };
  return {
    id: gid,
    name: raw[0],
    code: raw[1],
    familyIdx: raw[2],
    familyName: fam.name,
    familyColor: fam.color,
    iso3: raw[3],
    aesIdx: raw[4],
    aesLabel: AES_LABELS[raw[4]] || null,
    macroarea: raw[5],
    color: raw[6],
    voxels: raw[7],
    cx: raw[8],
    cz: raw[9],
    detail: raw[10],
    population: raw[11] || 0,
    popSource: raw[12] || '',
  };
}

export function resolveGroupsAtSignature(sigId, dataset) {
  const ids = getGroupIdsAtSignature(sigId, dataset);
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    const g = hydrateGroup(ids[i], dataset);
    if (g) out.push(g);
  }
  return out;
}

export function doesSignatureMatchFilter(sigId, dataset, filter) {
  const hasGroupIds = Boolean(filter?.groupIds && filter.groupIds.size > 0);
  if (!filter || (filter.familyIdx < 0 && !filter.groupId && !hasGroupIds)) return true;
  if (!sigId || !dataset) return false;
  const ids = getGroupIdsAtSignature(sigId, dataset);
  if (hasGroupIds) {
    for (let i = 0; i < ids.length; i++) {
      if (filter.groupIds.has(ids[i])) return true;
    }
    return false;
  }
  if (filter.groupId > 0) {
    return ids.includes(filter.groupId);
  }
  if (filter.familyIdx >= 0) {
    for (let i = 0; i < ids.length; i++) {
      const raw = dataset.groups[ids[i] - 1];
      if (raw && raw[2] === filter.familyIdx) return true;
    }
  }
  return false;
}

export function searchEthnoGroups(dataset, query, limit = 24) {
  if (!dataset || !query) return [];
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const matches = [];
  const { groups, families } = dataset;
  for (let i = 0; i < groups.length; i++) {
    const raw = groups[i];
    if (raw[7] <= 0) continue; // Only active rasterized groups
    const nameL = raw[0].toLowerCase();
    const codeL = raw[1].toLowerCase();
    const isoL = raw[3].toLowerCase();
    const areaL = raw[5].toLowerCase();
    const fam = families[raw[2]];
    const famL = fam ? fam.name.toLowerCase() : '';

    let score = 0;
    if (nameL === q || isoL === q || codeL === q) score = 100;
    else if (nameL.startsWith(q)) score = 80;
    else if (nameL.includes(q)) score = 60;
    else if (famL.startsWith(q)) score = 45;
    else if (famL.includes(q) || areaL.includes(q) || codeL.includes(q)) score = 30;

    if (score > 0) {
      matches.push({ gid: i + 1, score, pop: raw[11] || 0, voxels: raw[7] });
    }
  }

  matches.sort((a, b) => b.score - a.score || b.pop - a.pop || b.voxels - a.voxels);
  return matches.slice(0, limit).map(m => hydrateGroup(m.gid, dataset));
}

export function getSortedFamilies(dataset) {
  if (!dataset) return [];
  return dataset.families
    .map((f, idx) => ({ ...f, idx }))
    .filter(f => f.voxels > 0)
    .sort((a, b) => b.voxels - a.voxels);
}

export function hexToLinearRgb(hex) {
  const clean = hex.charCodeAt(0) === 35 ? hex.slice(1) : hex;
  const n = parseInt(clean, 16);
  const sr = ((n >>> 16) & 255) / 255;
  const sg = ((n >>> 8) & 255) / 255;
  const sb = (n & 255) / 255;
  return [Math.pow(sr, 2.2), Math.pow(sg, 2.2), Math.pow(sb, 2.2)];
}

export function buildGroupColorLut(dataset) {
  const n = dataset.groups.length;
  const lut = new Float32Array((n + 1) * 3);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = hexToLinearRgb(dataset.groups[i][6]);
    const o = (i + 1) * 3;
    lut[o] = r;
    lut[o + 1] = g;
    lut[o + 2] = b;
  }
  return lut;
}

const clamp01 = v => (v < 0 ? 0 : (v > 1 ? 1 : v));

/**
 * Composites an ethnic group's linear RGB over the terrain's linear RGB (already hillshaded).
 * Supports 'multiply', 'color', and 'normal' cartographic blend modes.
 */
export function blendEthnoColorLinear(tr, tg, tb, er, eg, eb, opacity, blendMode, out) {
  const alpha = clamp01(opacity);
  let br, bg, bb;

  if (blendMode === 'normal') {
    br = er;
    bg = eg;
    bb = eb;
  } else if (blendMode === 'color') {
    // Preserve terrain luminance/relief while shifting hue/chroma to the ethnic palette
    const tLum = 0.2126 * tr + 0.7152 * tg + 0.0722 * tb;
    const eLum = Math.max(0.06, 0.2126 * er + 0.7152 * eg + 0.0722 * eb);
    const ratio = Math.min(1.45, Math.max(0.45, (tLum * 0.85 + 0.14) / eLum));
    br = er * ratio;
    bg = eg * ratio;
    bb = eb * ratio;
  } else {
    // 'multiply' (default): terrain hillshade luminance modulates ethnic hue cleanly
    const tLum = 0.2126 * tr + 0.7152 * tg + 0.0722 * tb;
    const reliefMod = Math.min(1.30, Math.max(0.42, 0.48 + tLum * 1.38));
    br = er * reliefMod;
    bg = eg * reliefMod;
    bb = eb * reliefMod;
  }

  out[0] = tr + (br - tr) * alpha;
  out[1] = tg + (bg - tg) * alpha;
  out[2] = tb + (bb - tb) * alpha;
  return out;
}
