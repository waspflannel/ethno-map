/**
 * Pure domain logic for the Languages map mode:
 *   - Color-by modes:
 *       'primary'   — primary spoken language per country (CLDR v49)
 *       'areas'     — hybrid sub-national regional spoken areas (Natural Earth Admin-1 Census + IMB 2026)
 *       'family'    — top-level Glottolog v5.4 language family
 *       'diversity' — log-scaled total living languages per country (Glottolog v5.4)
 *   - Linear RGB LUT builders for zero-GC terrain voxel tinting (country & sub-national regions)
 *   - Language / family / country search & filter matching
 *   - Formatting helpers for speaker percentages & CLDR official status labels
 */
import { hexToLinearRgb } from '../ethno/ethnoLogic.js';

export const LANGUAGE_COLOR_MODES = [
  {
    id: 'primary',
    label: 'Primary Language',
    shortLabel: 'Primary',
    subtitle: 'Most widely spoken language per country (CLDR v49)',
  },
  {
    id: 'areas',
    label: 'Regional Areas',
    shortLabel: 'Areas',
    subtitle: 'Sub-national spoken language areas (Census Admin-1 + IMB 2026)',
  },
  {
    id: 'family',
    label: 'Language Family',
    shortLabel: 'Family',
    subtitle: 'Top-level Glottolog v5.4 phylogenetic family',
  },
  {
    id: 'diversity',
    label: 'Linguistic Diversity',
    shortLabel: 'Diversity',
    subtitle: 'Total living languages per country (Glottolog v5.4)',
  },
];

// Multi-stop dusk-cartographic ramp for Linguistic Diversity (low -> hyper-diverse)
const DIVERSITY_STOPS = [
  { t: 0.0, rgb: [0.16, 0.20, 0.36] }, // 1-3 languages: deep indigo slate
  { t: 0.28, rgb: [0.18, 0.44, 0.56] }, // ~10 languages: fjord teal
  { t: 0.52, rgb: [0.24, 0.68, 0.52] }, // ~40 languages: verdant jade
  { t: 0.76, rgb: [0.88, 0.66, 0.24] }, // ~160 languages: warm amber gold
  { t: 1.0, rgb: [0.92, 0.34, 0.28] }, // 500+ languages: vivid vermilion
];

export const DIVERSITY_LEGEND_BANDS = [
  { id: 'single', label: '1–5 languages', min: 1, max: 5, color: '#3b4a78' },
  { id: 'modest', label: '6–20 languages', min: 6, max: 20, color: '#2e7d91' },
  { id: 'diverse', label: '21–75 languages', min: 21, max: 75, color: '#39b380' },
  { id: 'rich', label: '76–250 languages', min: 76, max: 250, color: '#dfaa3c' },
  { id: 'hyper', label: '251+ languages', min: 251, max: 99999, color: '#eb5846' },
];

export function formatOfficialStatus(status) {
  if (status === 'official') return 'Official';
  if (status === 'de_facto_official') return 'De facto official';
  if (status === 'official_regional') return 'Regional official';
  return '';
}

export function formatSpeakerPercent(percent) {
  if (!Number.isFinite(percent) || percent <= 0) return '<0.1%';
  if (percent >= 10) return `${Math.round(percent)}%`;
  if (percent >= 1) return `${percent.toFixed(1).replace(/\.0$/, '')}%`;
  if (percent >= 0.1) return `${percent.toFixed(1)}%`;
  return '<0.1%';
}

/**
 * Returns the expanded list of ISO 639-3 codes representing a CLDR language
 * (including SIL macrolanguage member varieties like ar -> arb/arz/ary/apc/... and kok -> kok/gom/knn).
 */
export function getIso3CodesForLanguage(dataset, langCode) {
  if (!dataset || !langCode) return [];
  const entry = dataset.languages[langCode];
  if (!entry) return langCode.length === 3 ? [langCode.toLowerCase()] : [];
  if (Array.isArray(entry.iso3Codes) && entry.iso3Codes.length > 0) return entry.iso3Codes;
  return entry.iso3 ? [entry.iso3] : [];
}

/**
 * Computes a log-scaled diversity sRGB hex color for a country's living language count.
 */
export function diversityHexForCount(count, maxCount = 883) {
  if (!count || count <= 0) return '#3a3048';
  const denom = Math.log10(Math.max(10, maxCount) + 1);
  const t = Math.max(0, Math.min(1, Math.log10(count + 1) / denom));

  let a = DIVERSITY_STOPS[0];
  let b = DIVERSITY_STOPS[DIVERSITY_STOPS.length - 1];
  for (let i = 0; i < DIVERSITY_STOPS.length - 1; i++) {
    if (t >= DIVERSITY_STOPS[i].t && t <= DIVERSITY_STOPS[i + 1].t) {
      a = DIVERSITY_STOPS[i];
      b = DIVERSITY_STOPS[i + 1];
      break;
    }
  }
  const span = Math.max(1e-5, b.t - a.t);
  const f = (t - a.t) / span;
  const r = a.rgb[0] + (b.rgb[0] - a.rgb[0]) * f;
  const g = a.rgb[1] + (b.rgb[1] - a.rgb[1]) * f;
  const bl = a.rgb[2] + (b.rgb[2] - a.rgb[2]) * f;
  const toHex = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(bl)}`;
}

/**
 * Returns the display sRGB hex color for a country record under the chosen colorMode.
 */
export function getCountryLanguageHex(countryRec, dataset, colorMode = 'primary') {
  if (!countryRec || !dataset) return '#554766';
  if (colorMode === 'diversity') {
    return countryRec.totalLivingLanguages > 0
      ? diversityHexForCount(countryRec.totalLivingLanguages, dataset.maxLivingLanguages)
      : '#423652';
  }
  const prim = countryRec.primaryLanguage;
  if (!prim) return '#423652';
  if (colorMode === 'family') {
    return dataset.families[prim.family]?.color || '#8f7ba6';
  }
  return dataset.languages[prim.code]?.color || dataset.families[prim.family]?.color || '#8f7ba6';
}

/**
 * Evaluates whether a country matches an active Languages filter:
 *   - filter.langCode: country speaks this language (2 if primary, 1 if secondary, 0 if absent)
 *   - filter.familyName: country speaks/primarily uses a language in this family (2 if primary, 1 if secondary)
 *   - filter.diversityBand: country's totalLivingLanguages falls in the chosen diversity band (2 if matched)
 */
export function matchCountryLanguageFilter(countryRec, filter) {
  if (!filter) return 2;
  const hasFilter = !!(filter.langCode || filter.familyName || filter.diversityBand);
  if (!hasFilter) return 2;
  if (!countryRec) return 0;

  if (filter.langCode) {
    const code = filter.langCode;
    if (countryRec.primaryLanguage?.code === code) return 2;
    const langs = countryRec.languages || [];
    for (let i = 0; i < langs.length; i++) {
      if (langs[i].code === code && langs[i].percent >= 0.5) return 1;
    }
    for (let i = 0; i < langs.length; i++) {
      if (langs[i].code === code) return 1;
    }
    return 0;
  }

  if (filter.familyName) {
    const fam = filter.familyName;
    if (countryRec.primaryLanguage?.family === fam) return 2;
    const langs = countryRec.languages || [];
    for (let i = 0; i < langs.length; i++) {
      if (langs[i].family === fam && langs[i].percent >= 1) return 1;
    }
    return 0;
  }

  if (filter.diversityBand) {
    const band = DIVERSITY_LEGEND_BANDS.find(b => b.id === filter.diversityBand);
    if (!band) return 2;
    const n = countryRec.totalLivingLanguages || 0;
    return n >= band.min && n <= band.max ? 2 : 0;
  }

  return 2;
}

/**
 * Builds a Float32Array(MAX_COUNTRIES * 3) linear RGB color LUT and a Uint8Array(MAX_COUNTRIES)
 * match mask (0 = dimmed/unmatched, 1 = secondary match, 2 = primary/full match, 3 = no data)
 * for ultra-fast O(1) terrain voxel coloring per country ID.
 */
export function buildCountryLanguageRenderLuts(dataset, colorMode = 'primary', filter = null, maxCountries = 256) {
  const colorLutLin = new Float32Array(maxCountries * 3);
  const matchLut = new Uint8Array(maxCountries);
  const hasFilter = !!(filter && (filter.langCode || filter.familyName || filter.diversityBand));

  for (let cid = 1; cid < maxCountries; cid++) {
    const rec = dataset.byCountryId[cid];
    if (!rec || (!rec.primaryLanguage && colorMode !== 'diversity') || (colorMode === 'diversity' && rec.totalLivingLanguages <= 0)) {
      matchLut[cid] = 3; // unshaded / uninhabited
      continue;
    }

    let hex = getCountryLanguageHex(rec, dataset, colorMode === 'areas' ? 'primary' : colorMode);
    let match = 2;
    if (hasFilter) {
      match = matchCountryLanguageFilter(rec, filter);
      if (match > 0 && filter.langCode && dataset.languages[filter.langCode]) {
        hex = dataset.languages[filter.langCode].color;
      } else if (match > 0 && filter.familyName && dataset.families[filter.familyName]) {
        hex = dataset.families[filter.familyName].color;
      }
    }

    const [r, g, b] = hexToLinearRgb(hex);
    const o = cid * 3;
    colorLutLin[o] = r;
    colorLutLin[o + 1] = g;
    colorLutLin[o + 2] = b;
    matchLut[cid] = match;
  }

  return { colorLutLin, matchLut, hasFilter };
}

/**
 * Precomputes zero-GC LUTs for the hybrid sub-national spoken language regions layer
 * (`public/languages/regions.json` + `regions/{0..3}.png`).
 *
 * Every region language index (1..N) maps directly to:
 *   - canonical CLDR code (or '' for non-CLDR local ISO-3 languages)
 *   - lowercase ISO 639-3 code
 *   - Glottolog family name
 *   - harmonized linear RGB LUTs for both Regional Areas & Language Family coloring
 *   - boundary IDs for clean internal linguistic borders
 */
export function buildLanguageAreaIndex(languagesDataset, regionsLayer, maxCountries = 256) {
  if (!languagesDataset || !regionsLayer || !Array.isArray(regionsLayer.languages)) return null;

  const entries = regionsLayer.languages;
  const langCount = entries.length;

  const langCode = new Array(langCount + 1).fill('');
  const langIso3 = new Array(langCount + 1).fill('');
  const langName = new Array(langCount + 1).fill('');
  const langFamilyName = new Array(langCount + 1).fill('');
  const langAreaHex = new Array(langCount + 1).fill('#5e4e73');
  const langAreaColorLin = new Float32Array((langCount + 1) * 3);
  const langFamilyColorLin = new Float32Array((langCount + 1) * 3);
  const langBoundaryId = new Uint16Array(langCount + 1);
  const langFamilyBoundaryId = new Uint16Array(langCount + 1);

  const codeToRegionIndices = new Map();
  const iso3ToRegionIndices = new Map();
  const famKeyToBoundaryId = new Map();
  let nextFamBoundaryId = 1;

  for (let i = 0; i < langCount; i++) {
    const idx = i + 1;
    // Entry format from regions.json: [rawCode, name, family, color, iso3]
    const [rawCode, name, family, color, iso3Raw] = entries[i];
    const isIsoKey = rawCode.startsWith('iso:');
    const canonicalCode = isIsoKey ? '' : rawCode;
    const iso3 = (iso3Raw || (isIsoKey ? rawCode.slice(4) : (rawCode.length === 3 ? rawCode : ''))).toLowerCase();
    const cldrEntry = canonicalCode ? languagesDataset.languages[canonicalCode] : null;
    const famName = cldrEntry?.family || family || 'Unclassified';

    langCode[idx] = canonicalCode;
    langIso3[idx] = iso3;
    langName[idx] = cldrEntry?.name || name;
    langFamilyName[idx] = famName;

    const areaHex = cldrEntry?.color || color || languagesDataset.families[famName]?.color || '#7c6a96';
    const famHex = languagesDataset.families[famName]?.color || color || '#7c6a96';
    langAreaHex[idx] = areaHex;

    const [ar, ag, ab] = hexToLinearRgb(areaHex);
    const off = idx * 3;
    langAreaColorLin[off] = ar;
    langAreaColorLin[off + 1] = ag;
    langAreaColorLin[off + 2] = ab;

    const [fr, fg, fb] = hexToLinearRgb(famHex);
    langFamilyColorLin[off] = fr;
    langFamilyColorLin[off + 1] = fg;
    langFamilyColorLin[off + 2] = fb;

    // Each region language entry is already deduplicated per canonical language -> unique boundary ID
    langBoundaryId[idx] = idx;

    let fbId = famKeyToBoundaryId.get(famName);
    if (!fbId) {
      fbId = nextFamBoundaryId++;
      famKeyToBoundaryId.set(famName, fbId);
    }
    langFamilyBoundaryId[idx] = fbId;

    if (canonicalCode) {
      let list = codeToRegionIndices.get(canonicalCode);
      if (!list) {
        list = [];
        codeToRegionIndices.set(canonicalCode, list);
      }
      list.push(idx);
    }
    if (iso3) {
      let list = iso3ToRegionIndices.get(iso3);
      if (!list) {
        list = [];
        iso3ToRegionIndices.set(iso3, list);
      }
      list.push(idx);
    }
  }

  return {
    langCount,
    langCode,
    langIso3,
    langName,
    langFamilyName,
    langAreaHex,
    langAreaColorLin,
    langFamilyColorLin,
    langBoundaryId,
    langFamilyBoundaryId,
    codeToRegionIndices,
    iso3ToRegionIndices,
    // Populated by scanCountryAreaPresence() once terrain rasters are ready
    countryLangCodePresence: Array.from({ length: maxCountries }, () => new Set()),
    countryIso3Presence: Array.from({ length: maxCountries }, () => new Set()),
    countryFamilyPresence: Array.from({ length: maxCountries }, () => new Set()),
    countryRegionalCount: new Uint16Array(maxCountries),
    presenceReady: false,
  };
}

/**
 * Single fast (~3ms) scan of the Level 2 world country raster paired with the hybrid
 * sub-national spoken language regions raster to index which languages and families
 * are mapped inside each country (as either primary or co-spoken secondary language).
 */
export function scanCountryAreaPresence(areaIndex, worldData, worldW, worldH, regionsLayer, scanLevel) {
  if (!areaIndex || !worldData || !regionsLayer || areaIndex.presenceReady) return;
  const rLvl = Math.min(scanLevel, regionsLayer.maxLevel);
  const rW = regionsLayer.levelW[rLvl];
  const rH = regionsLayer.levelH[rLvl];
  const rData = regionsLayer.levelData[rLvl];
  const shift = scanLevel > rLvl ? scanLevel - rLvl : 0;

  const {
    langCount,
    langCode,
    langIso3,
    langFamilyName,
    countryLangCodePresence,
    countryIso3Presence,
    countryFamilyPresence,
    countryRegionalCount,
  } = areaIndex;

  const countryDistinctIdx = Array.from({ length: countryLangCodePresence.length }, () => new Set());

  const recordIdx = (cid, lIdx) => {
    if (lIdx <= 0 || lIdx > langCount) return;
    countryDistinctIdx[cid].add(lIdx);
    const code = langCode[lIdx];
    if (code) countryLangCodePresence[cid].add(code);
    const iso3 = langIso3[lIdx];
    if (iso3) countryIso3Presence[cid].add(iso3);
    const fam = langFamilyName[lIdx];
    if (fam) countryFamilyPresence[cid].add(fam);
  };

  for (let y = 0; y < worldH; y++) {
    const ry = y >> shift;
    if (ry >= rH) continue;
    const wRow = y * worldW;
    const rRow = ry * rW;
    for (let x = 0; x < worldW; x++) {
      const wIdx = (wRow + x) << 2;
      const cid = worldData[wIdx + 2];
      if (cid === 0) continue;

      const rIdx = (rRow + ((x >> shift) % rW)) << 2;
      const r = rData[rIdx];
      const g = rData[rIdx + 1];
      const b = rData[rIdx + 2];
      const pIdx = (r << 4) | (g >>> 4);
      const sIdx = ((g & 0x0f) << 8) | b;
      if (pIdx > 0) recordIdx(cid, pIdx);
      if (sIdx > 0) recordIdx(cid, sIdx);
    }
  }

  for (let cid = 1; cid < countryDistinctIdx.length; cid++) {
    countryRegionalCount[cid] = countryDistinctIdx[cid].size;
  }
  areaIndex.presenceReady = true;
}

/**
 * Checks whether a CLDR language has mapped sub-national regional coverage inside a specific country.
 */
export function countryHasAreaForLanguage(dataset, areaIndex, countryId, langCode) {
  if (!dataset || !areaIndex || !countryId || !langCode) return false;
  if (areaIndex.countryLangCodePresence[countryId]?.has(langCode)) return true;
  const isoSet = areaIndex.countryIso3Presence[countryId];
  if (!isoSet || isoSet.size === 0) return false;
  const codes = getIso3CodesForLanguage(dataset, langCode);
  for (let i = 0; i < codes.length; i++) {
    if (isoSet.has(codes[i])) return true;
  }
  return false;
}

/**
 * Builds fast per-language-index & per-country sub-national match LUTs for the active Languages filter.
 */
export function buildLanguageAreaFilterLuts(dataset, areaIndex, filter, maxCountries = 256) {
  if (!dataset || !areaIndex || !filter) return null;
  const hasLangFilter = !!filter.langCode;
  const hasFamilyFilter = !!filter.familyName;
  if (!hasLangFilter && !hasFamilyFilter) return null;

  const langMatchLut = new Uint8Array(areaIndex.langCount + 1);
  const countryHasLocalMatch = new Uint8Array(maxCountries);
  let filterColorLin = null;

  if (hasLangFilter) {
    const direct = areaIndex.codeToRegionIndices.get(filter.langCode);
    if (direct) {
      for (let i = 0; i < direct.length; i++) langMatchLut[direct[i]] = 1;
    }
    const isoCodes = getIso3CodesForLanguage(dataset, filter.langCode);
    for (let i = 0; i < isoCodes.length; i++) {
      const idxs = areaIndex.iso3ToRegionIndices.get(isoCodes[i]);
      if (idxs) {
        for (let j = 0; j < idxs.length; j++) langMatchLut[idxs[j]] = 1;
      }
    }
    if (areaIndex.presenceReady) {
      for (let cid = 1; cid < maxCountries; cid++) {
        if (countryHasAreaForLanguage(dataset, areaIndex, cid, filter.langCode)) {
          countryHasLocalMatch[cid] = 1;
        }
      }
    }
    const hex = dataset.languages[filter.langCode]?.color || '#e06828';
    filterColorLin = hexToLinearRgb(hex);
  } else if (hasFamilyFilter) {
    const targetFam = filter.familyName;
    for (let idx = 1; idx <= areaIndex.langCount; idx++) {
      if (areaIndex.langFamilyName[idx] === targetFam) {
        langMatchLut[idx] = 1;
      }
    }
    if (areaIndex.presenceReady) {
      for (let cid = 1; cid < maxCountries; cid++) {
        if (areaIndex.countryFamilyPresence[cid]?.has(targetFam)) {
          countryHasLocalMatch[cid] = 1;
        }
      }
    }
    const hex = dataset.families[targetFam]?.color || '#e06828';
    filterColorLin = hexToLinearRgb(hex);
  }

  return { langMatchLut, countryHasLocalMatch, filterColorLin };
}

/**
 * Zero-GC check whether a sub-national language region cell matches the active filter:
 *   2 = primary majority language matches
 *   1 = secondary / co-spoken regional language matches
 *   0 = no match
 */
export function matchLanguageRegionCell(primaryIdx, secondaryIdx, langMatchLut) {
  if (!langMatchLut) return 0;
  if (primaryIdx > 0 && langMatchLut[primaryIdx] === 1) return 2;
  if (secondaryIdx > 0 && langMatchLut[secondaryIdx] === 1) return 1;
  return 0;
}

/**
 * Resolves the local primary (and optional co-spoken secondary) spoken language(s) at a hovered voxel
 * from the hybrid regions layer, enriched with CLDR v49 display names and palette colors.
 */
export function resolveLocalSpokenLanguages(primaryIdx, secondaryIdx, regionsLayer, languagesDataset) {
  if (!regionsLayer || !Array.isArray(regionsLayer.languages)) return [];
  const out = [];
  const hydrate = (idx, isSecondary) => {
    if (!idx || idx <= 0 || idx > regionsLayer.languages.length) return;
    const [rawCode, name, family, color, iso3Raw] = regionsLayer.languages[idx - 1];
    const isIsoKey = rawCode.startsWith('iso:');
    const code = isIsoKey ? '' : rawCode;
    const iso3 = (iso3Raw || (isIsoKey ? rawCode.slice(4) : (rawCode.length === 3 ? rawCode : ''))).toLowerCase();
    const cldr = code && languagesDataset ? languagesDataset.languages[code] : null;
    out.push({
      code,
      iso3,
      name: cldr ? cldr.name : name,
      family: cldr ? cldr.family : family,
      color: cldr ? cldr.color : color,
      isCldrLanguage: !!cldr,
      isSecondary,
    });
  };
  hydrate(primaryIdx, false);
  if (secondaryIdx > 0 && secondaryIdx !== primaryIdx) {
    hydrate(secondaryIdx, true);
  }
  return out;
}

/**
 * Searches languages, language families, and countries in one unified ranked query.
 */
export function searchLanguagesAtlas(dataset, query, limit = 20) {
  if (!dataset || !query) return [];
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results = [];

  // 1. Search spoken languages
  for (const lang of dataset.languagesList) {
    const nameL = lang.name.toLowerCase();
    const codeL = lang.code.toLowerCase();
    const iso3L = (lang.iso3 || '').toLowerCase();
    const famL = lang.family.toLowerCase();
    let score = 0;
    if (nameL === q || codeL === q || (iso3L && iso3L === q)) score = 120;
    else if (nameL.startsWith(q)) score = 95;
    else if (nameL.includes(q)) score = 70;
    else if (famL.startsWith(q)) score = 38;
    if (score > 0) {
      results.push({
        type: 'language',
        key: lang.code,
        title: lang.name,
        subtitle: `${lang.family} · ${lang.primaryCountryCount > 0 ? `Primary in ${lang.primaryCountryCount}` : `Spoken in ${lang.countryCount}`}`,
        color: lang.color,
        score: score + Math.min(20, lang.primaryCountryCount * 0.6 + lang.countryCount * 0.15),
        data: lang,
      });
    }
  }

  // 2. Search language families
  for (const fam of dataset.familiesList) {
    const nameL = fam.name.toLowerCase();
    let score = 0;
    if (nameL === q) score = 115;
    else if (nameL.startsWith(q)) score = 90;
    else if (nameL.includes(q)) score = 62;
    if (score > 0) {
      results.push({
        type: 'family',
        key: fam.name,
        title: fam.name,
        subtitle: `Language family · ${fam.languageCount} languages · ${fam.countryCount} countries`,
        color: fam.color,
        score: score + Math.min(18, fam.primaryCountryCount * 0.4),
        data: fam,
      });
    }
  }

  // 3. Search countries
  for (const c of dataset.countriesList) {
    const nameL = c.name.toLowerCase();
    const isoL = c.iso.toLowerCase();
    const iso2L = (c.iso2 || '').toLowerCase();
    let score = 0;
    if (nameL === q || isoL === q || iso2L === q) score = 118;
    else if (nameL.startsWith(q)) score = 92;
    else if (nameL.includes(q)) score = 65;
    if (score > 0) {
      const prim = c.primaryLanguage;
      results.push({
        type: 'country',
        key: c.iso,
        title: c.name,
        subtitle: prim
          ? `${prim.name} (${formatSpeakerPercent(prim.percent)}) · ${c.totalLivingLanguages} living`
          : 'No permanent spoken language data',
        color: getCountryLanguageHex(c, dataset, 'primary'),
        score: score + (prim ? 4 : 0),
        data: c,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return results.slice(0, limit);
}
