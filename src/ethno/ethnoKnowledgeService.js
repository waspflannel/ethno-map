/**
 * Ethno Knowledge Service:
 *   - Loads editable umbrella ethnic profiles from public/ethno/ethno_guides.json
 *   - Links regional Ethno-Map subgroups (e.g. Hijazi Saudi Arabs, Saudi Shia Arabs, Egyptian Arabs)
 *     to their canonical umbrella entry (e.g. "arabs") across all 4 Ethno-Map layers
 *   - Combines user-edited JSON fields with live Ethno-Map & Genome Atlas data
 */
import { hydrateGroup } from './ethnoLogic.js';

let guidesList = [];
let guidesById = new Map();
let guidesLoaded = false;
let inflightPromise = null;

const datasetIndexCache = new WeakMap();

function compileRegexList(patterns) {
  if (!Array.isArray(patterns)) return [];
  const out = [];
  for (const p of patterns) {
    if (typeof p !== 'string' || !p.trim()) continue;
    try {
      out.push(new RegExp(p, 'i'));
    } catch {
      // Ignore malformed pattern in user-edited JSON
    }
  }
  return out;
}

function resolveImageUrl(rawImage) {
  if (typeof rawImage !== 'string') return '';
  const trimmed = rawImage.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:')) return trimmed;
  const base = import.meta.env.BASE_URL || '/';
  return `${base}${trimmed.replace(/^\/+/, '')}`;
}

function normalizeCulturalHeritage(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(item => item && typeof item === 'object' && (String(item.title || '').trim() || String(item.detail || '').trim()))
    .map(item => ({
      title: String(item.title || '').trim(),
      category: String(item.category || '').trim(),
      detail: String(item.detail || '').trim(),
    }));
}

function normalizeGuide(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) return null;
  const match = raw.match && typeof raw.match === 'object' ? raw.match : {};
  const toLowerSet = arr =>
    new Set(Array.isArray(arr) ? arr.map(s => String(s).trim().toLowerCase()).filter(Boolean) : []);
  const exactNames = toLowerSet(match.exactNames);
  const iso3Set = toLowerSet(match.iso3);
  const families = toLowerSet(match.families);
  const excludeFamilies = toLowerSet(match.excludeFamilies);
  const macroareas = toLowerSet(match.macroareas);
  const patterns = compileRegexList(match.patterns);
  const detailPatterns = compileRegexList(match.detailPatterns);
  const excludePatterns = compileRegexList(match.excludePatterns);
  const requireBoth = Boolean(match.requireBoth);

  const overview = typeof raw.overview === 'string' ? raw.overview.trim() : '';
  const originsAndHistory = typeof raw.originsAndHistory === 'string' ? raw.originsAndHistory.trim() : '';
  const geographyAndSubregions = typeof raw.geographyAndSubregions === 'string' ? raw.geographyAndSubregions.trim() : '';
  const culturalHeritage = normalizeCulturalHeritage(raw.culturalHeritage);
  const references = Array.isArray(raw.references)
    ? raw.references.map(r => String(r ?? '').trim()).filter(Boolean)
    : [];
  const imageUrl = resolveImageUrl(raw.image);

  const isFilled = Boolean(
    overview ||
    originsAndHistory ||
    geographyAndSubregions ||
    imageUrl ||
    culturalHeritage.length > 0 ||
    references.length > 0
  );

  return {
    id: String(raw.id).trim(),
    name: String(raw.name).trim(),
    nativeName: typeof raw.nativeName === 'string' ? raw.nativeName.trim() : '',
    romanized: typeof raw.romanized === 'string' ? raw.romanized.trim() : '',
    direction: raw.direction === 'rtl' ? 'rtl' : 'ltr',
    region: typeof raw.region === 'string' && raw.region.trim() ? raw.region.trim() : 'Global',
    languageFamily: typeof raw.languageFamily === 'string' ? raw.languageFamily.trim() : '',
    color: typeof raw.color === 'string' && raw.color.trim() ? raw.color.trim() : '',
    imageUrl,
    imageCaption: typeof raw.imageCaption === 'string' ? raw.imageCaption.trim() : '',
    populationEstimate: typeof raw.populationEstimate === 'string' ? raw.populationEstimate.trim() : '',
    homeland: typeof raw.homeland === 'string' ? raw.homeland.trim() : '',
    overview,
    originsAndHistory,
    geographyAndSubregions,
    culturalHeritage,
    primaryLanguageCodes: Array.isArray(raw.primaryLanguageCodes)
      ? raw.primaryLanguageCodes.map(s => String(s ?? '').trim()).filter(Boolean)
      : [],
    relatedPeoples: Array.isArray(raw.relatedPeoples)
      ? raw.relatedPeoples.map(s => String(s ?? '').trim()).filter(Boolean)
      : [],
    references,
    isFilled,
    _compiledMatch: {
      exactNames,
      iso3Set,
      families,
      excludeFamilies,
      macroareas,
      patterns,
      detailPatterns,
      excludePatterns,
      requireBoth,
    },
  };
}

export async function loadEthnoGuides() {
  if (guidesLoaded) return guidesList;
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}ethno/ethno_guides.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const arr = Array.isArray(json?.guides) ? json.guides : [];
      const nextList = [];
      const nextMap = new Map();
      for (const item of arr) {
        const g = normalizeGuide(item);
        if (!g) continue;
        nextList.push(g);
        nextMap.set(g.id, g);
      }
      guidesList = nextList;
      guidesById = nextMap;
      guidesLoaded = true;
    } catch (err) {
      console.warn('Could not load public/ethno/ethno_guides.json:', err);
      guidesList = [];
      guidesById = new Map();
      guidesLoaded = true;
    } finally {
      inflightPromise = null;
    }
    return guidesList;
  })();

  return inflightPromise;
}

export function getEthnoGuides() {
  return guidesList;
}

export function getEthnoGuideById(guideId) {
  return guideId ? (guidesById.get(guideId) || null) : null;
}

function matchesGuide(group, guide) {
  const m = guide._compiledMatch;
  if (!m) return false;
  const groupName = Array.isArray(group) ? (group[0] || '') : (group.name || '');
  const groupIso3 = Array.isArray(group) ? (group[3] || '') : (group.iso3 || '');
  const groupFamily = Array.isArray(group) ? '' : (group.familyName || '');
  const groupArea = Array.isArray(group) ? (group[5] || '') : (group.macroarea || '');
  const groupDetail = Array.isArray(group) ? (group[10] || '') : (group.detail || '');
  if (!groupName) return false;

  const nameLower = groupName.toLowerCase();
  const isoLower = groupIso3.toLowerCase();
  const famLower = groupFamily.toLowerCase();
  const areaLower = groupArea.toLowerCase();

  if (famLower && m.excludeFamilies.has(famLower)) return false;
  for (let i = 0; i < m.excludePatterns.length; i++) {
    if (m.excludePatterns[i].test(groupName)) return false;
  }

  if (m.exactNames.has(nameLower)) return true;
  if (isoLower && m.iso3Set.has(isoLower)) return true;
  for (let i = 0; i < m.patterns.length; i++) {
    if (m.patterns[i].test(groupName)) return true;
  }

  const hasLineageRule = m.families.size > 0 || m.detailPatterns.length > 0;
  const hasAreaRule = m.macroareas.size > 0;

  let lineageHit = false;
  if (hasLineageRule) {
    if (famLower && m.families.has(famLower)) lineageHit = true;
    if (!lineageHit && groupDetail) {
      for (let i = 0; i < m.detailPatterns.length; i++) {
        if (m.detailPatterns[i].test(groupDetail)) {
          lineageHit = true;
          break;
        }
      }
    }
  }

  const areaHit = hasAreaRule ? (areaLower && m.macroareas.has(areaLower)) : false;

  if (m.requireBoth && hasLineageRule && hasAreaRule) {
    return Boolean(lineageHit && areaHit);
  }
  if (lineageHit || areaHit) return true;
  return false;
}

export function resolveUmbrellaGuideForGroup(group) {
  if (!group || guidesList.length === 0) return null;
  for (let i = 0; i < guidesList.length; i++) {
    if (matchesGuide(group, guidesList[i])) {
      return guidesList[i];
    }
  }
  return null;
}

export function getDatasetUmbrellaIndex(dataset) {
  if (!dataset || !Array.isArray(dataset.groups)) {
    return {
      gidToGuideId: new Map(),
      guideAggregates: new Map(),
      allActiveGroups: [],
    };
  }
  const cached = datasetIndexCache.get(dataset);
  if (cached && cached.guideCount === guidesList.length) return cached;

  const gidToGuideId = new Map();
  const guideToSubgroups = new Map();
  const allActiveGroups = [];

  for (const g of guidesList) {
    guideToSubgroups.set(g.id, []);
  }

  for (let i = 0; i < dataset.groups.length; i++) {
    const raw = dataset.groups[i];
    if (!raw || raw[7] <= 0) continue;
    const gid = i + 1;
    const hydrated = hydrateGroup(gid, dataset);
    if (!hydrated) continue;

    const umbrella = resolveUmbrellaGuideForGroup(hydrated);
    const umbrellaId = umbrella ? umbrella.id : '';
    if (umbrellaId) {
      gidToGuideId.set(gid, umbrellaId);
      guideToSubgroups.get(umbrellaId).push(hydrated);
    }

    allActiveGroups.push({
      ...hydrated,
      umbrellaId,
      umbrellaName: umbrella ? umbrella.name : '',
    });
  }

  const guideAggregates = new Map();
  for (const guide of guidesList) {
    const subs = guideToSubgroups.get(guide.id) || [];
    subs.sort((a, b) => (b.population || 0) - (a.population || 0) || (b.voxels || 0) - (a.voxels || 0));

    let totalPopulation = 0;
    let totalVoxels = 0;
    const macroareas = new Set();
    const groupIds = new Set();

    for (const s of subs) {
      groupIds.add(s.id);
      totalPopulation += s.population || 0;
      totalVoxels += s.voxels || 0;
      if (s.macroarea) macroareas.add(s.macroarea);
    }

    const primarySub = subs[0] || null;
    guideAggregates.set(guide.id, {
      subgroups: subs,
      groupIds,
      subgroupCount: subs.length,
      totalPopulation,
      totalVoxels,
      macroareas: [...macroareas],
      primarySubgroup: primarySub,
      color: guide.color || primarySub?.color || '#d9823b',
      anchorCx: primarySub && Number.isFinite(primarySub.cx) ? primarySub.cx : NaN,
      anchorCz: primarySub && Number.isFinite(primarySub.cz) ? primarySub.cz : NaN,
    });
  }

  const index = {
    guideCount: guidesList.length,
    gidToGuideId,
    guideAggregates,
    allActiveGroups,
  };
  datasetIndexCache.set(dataset, index);
  return index;
}

export function buildEthnoCatalogIndex(dataset) {
  const index = getDatasetUmbrellaIndex(dataset);

  const curated = guidesList.map(guide => {
    const agg = index.guideAggregates.get(guide.id) || {
      subgroups: [],
      groupIds: new Set(),
      subgroupCount: 0,
      totalPopulation: 0,
      totalVoxels: 0,
      macroareas: [],
      color: guide.color || '#d9823b',
    };

    const subgroupNames = agg.subgroups.map(s => s.name);
    const searchBlob = [
      guide.name,
      guide.nativeName,
      guide.romanized,
      guide.region,
      guide.languageFamily,
      guide.homeland,
      guide.overview,
      ...subgroupNames.slice(0, 60),
      ...agg.macroareas,
    ]
      .join(' ')
      .toLowerCase();

    return {
      type: 'umbrella',
      id: guide.id,
      name: guide.name,
      nativeName: guide.nativeName,
      romanized: guide.romanized,
      direction: guide.direction,
      region: guide.region,
      languageFamily: guide.languageFamily,
      color: agg.color,
      imageUrl: guide.imageUrl,
      populationEstimate: guide.populationEstimate,
      mappedPopulation: agg.totalPopulation,
      mappedVoxels: agg.totalVoxels,
      subgroupCount: agg.subgroupCount,
      subgroupPreview: subgroupNames.slice(0, 3),
      subgroups: agg.subgroups,
      isFilled: guide.isFilled,
      searchBlob,
    };
  });

  const mapped = index.allActiveGroups.map(g => ({
    type: 'mapped',
    gid: g.id,
    name: g.name,
    code: g.code,
    iso3: g.iso3,
    familyName: g.familyName,
    macroarea: g.macroarea,
    color: g.color,
    population: g.population || 0,
    voxels: g.voxels || 0,
    umbrellaId: g.umbrellaId,
    umbrellaName: g.umbrellaName,
    searchBlob: [g.name, g.familyName, g.macroarea, g.iso3, g.umbrellaName].join(' ').toLowerCase(),
  }));

  const regions = [...new Set(guidesList.map(g => g.region).filter(Boolean))].sort();
  const filledCount = curated.filter(g => g.isFilled).length;
  return { curated, mapped, regions, filledCount };
}

function resolveRelatedLanguages({ guide = null, subgroups = [], group = null, languages = null }) {
  if (!languages || !languages.languages) return [];
  const scores = new Map();
  const addCode = (code, weight) => {
    if (!code || !languages.languages[code]) return;
    scores.set(code, (scores.get(code) || 0) + weight);
  };

  if (guide?.primaryLanguageCodes?.length) {
    for (const code of guide.primaryLanguageCodes) {
      addCode(code, 1e12);
    }
  }

  const allSubs = [];
  if (group) allSubs.push(group);
  for (const s of subgroups) {
    if (!group || s.id !== group.id) allSubs.push(s);
  }

  const iso3Map = languages.iso3ToLang || {};
  for (let i = 0; i < allSubs.length; i++) {
    const sub = allSubs[i];
    const iso3 = (sub?.iso3 || '').trim().toLowerCase();
    if (!iso3) continue;
    const cldrCode = iso3Map[iso3] || (languages.languages[iso3] ? iso3 : '');
    if (cldrCode) {
      const weight = Math.max(1000, sub.population || 0) + (sub === group ? 5e9 : 0);
      addCode(cldrCode, weight);
    }
  }

  // Fallback exact name match when ISO 639-3 metadata is absent (e.g. GeoEPR / Native Land)
  if (scores.size === 0 && languages.languagesList) {
    const candidates = new Set();
    const addCandidate = raw => {
      if (!raw) return;
      const clean = raw.toLowerCase().replace(/\s+peoples?$/i, '').trim();
      if (clean.length >= 3) {
        candidates.add(clean);
        if (clean.endsWith('s') && clean.length > 4) candidates.add(clean.slice(0, -1));
      }
    };
    addCandidate(guide?.name);
    addCandidate(group?.name);
    for (const lang of languages.languagesList) {
      const n = lang.name.toLowerCase();
      if (candidates.has(n)) {
        addCode(lang.code, 1e6 + (lang.countryCount || 0) * 100);
      }
    }
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([code]) => {
      const info = languages.languages[code];
      return {
        code: info.code,
        name: info.name,
        family: info.family,
        color: info.color,
        countryCount: info.countryCount || 0,
      };
    });
}

export function buildEthnoDossier({
  guideId = '',
  group = null,
  dataset = null,
  genome = null,
  languages = null,
}) {
  const index = getDatasetUmbrellaIndex(dataset);

  let resolvedGuide = guideId ? getEthnoGuideById(guideId) : null;
  if (!resolvedGuide && group) {
    resolvedGuide = resolveUmbrellaGuideForGroup(group);
  }

  if (resolvedGuide) {
    const agg = index.guideAggregates.get(resolvedGuide.id) || {
      subgroups: [],
      groupIds: new Set(),
      subgroupCount: 0,
      totalPopulation: 0,
      totalVoxels: 0,
      macroareas: [],
      primarySubgroup: null,
      color: resolvedGuide.color || '#d9823b',
      anchorCx: NaN,
      anchorCz: NaN,
    };

    const anchorX = group && Number.isFinite(group.cx) ? group.cx : agg.anchorCx;
    const anchorZ = group && Number.isFinite(group.cz) ? group.cz : agg.anchorCz;

    const nearbyGenome =
      genome && Number.isFinite(anchorX) && Number.isFinite(anchorZ)
        ? genome.findNearestPopulationsAtWorldXZ(anchorX, anchorZ, 4, false, 'modern')
        : [];

    const related = resolvedGuide.relatedPeoples
      .map(id => getEthnoGuideById(id))
      .filter(Boolean)
      .map(rg => ({
        id: rg.id,
        name: rg.name,
        color: index.guideAggregates.get(rg.id)?.color || rg.color || '#d9823b',
      }));

    const relatedLanguages = resolveRelatedLanguages({
      guide: resolvedGuide,
      subgroups: agg.subgroups,
      group,
      languages,
    });

    return {
      isUmbrella: true,
      isFilled: resolvedGuide.isFilled,
      id: resolvedGuide.id,
      name: resolvedGuide.name,
      nativeName: resolvedGuide.nativeName,
      romanized: resolvedGuide.romanized,
      direction: resolvedGuide.direction,
      region: resolvedGuide.region,
      languageFamily: resolvedGuide.languageFamily,
      color: agg.color,
      imageUrl: resolvedGuide.imageUrl,
      imageCaption: resolvedGuide.imageCaption,
      populationEstimate: resolvedGuide.populationEstimate,
      homeland: resolvedGuide.homeland,
      overview: resolvedGuide.overview,
      originsAndHistory: resolvedGuide.originsAndHistory,
      geographyAndSubregions: resolvedGuide.geographyAndSubregions,
      culturalHeritage: resolvedGuide.culturalHeritage,
      references: resolvedGuide.references,
      selectedSubgroup: group || null,
      mappedSubgroups: agg.subgroups,
      mappedGroupIds: agg.groupIds,
      mappedPopulation: agg.totalPopulation,
      mappedMacroareas: agg.macroareas,
      layerTitle: dataset?.meta?.shortTitle || dataset?.meta?.title || 'Ethno-Map',
      anchorCx: anchorX,
      anchorCz: anchorZ,
      nearbyGenome,
      relatedLanguages,
      relatedPeoples: related,
    };
  }

  if (!group) return null;

  const nearbyGenome =
    genome && Number.isFinite(group.cx) && Number.isFinite(group.cz)
      ? genome.findNearestPopulationsAtWorldXZ(group.cx, group.cz, 4, false, 'modern')
      : [];

  const sameFamilyPeers = (dataset?.groups || [])
    .map((raw, idx) => ({ raw, gid: idx + 1 }))
    .filter(({ raw, gid }) => raw[7] > 0 && raw[2] === group.familyIdx && gid !== group.id)
    .sort((a, b) => (b.raw[11] || 0) - (a.raw[11] || 0) || b.raw[7] - a.raw[7])
    .slice(0, 8)
    .map(({ gid }) => hydrateGroup(gid, dataset))
    .filter(Boolean);

  const relatedLanguages = resolveRelatedLanguages({
    guide: null,
    subgroups: [group],
    group,
    languages,
  });

  return {
    isUmbrella: false,
    isFilled: false,
    id: `gid-${group.id}`,
    gid: group.id,
    name: group.name,
    nativeName: '',
    romanized: '',
    direction: 'ltr',
    region: group.macroarea || 'Mapped Region',
    languageFamily: group.familyName || 'Unclassified',
    color: group.color || '#b79be8',
    imageUrl: '',
    imageCaption: '',
    populationEstimate: group.population > 0 ? `~${Math.round(group.population).toLocaleString()} (2026 est.)` : '',
    homeland: group.macroarea || '',
    overview: '',
    originsAndHistory: '',
    geographyAndSubregions: '',
    culturalHeritage: [],
    references: [],
    selectedSubgroup: group,
    mappedSubgroups: [group],
    mappedGroupIds: new Set([group.id]),
    mappedPopulation: group.population || 0,
    mappedMacroareas: group.macroarea ? [group.macroarea] : [],
    layerTitle: dataset?.meta?.shortTitle || dataset?.meta?.title || 'Ethno-Map',
    anchorCx: group.cx,
    anchorCz: group.cz,
    nearbyGenome,
    relatedLanguages,
    relatedPeoples: [],
    sameFamilyPeers,
  };
}
