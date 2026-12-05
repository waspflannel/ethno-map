/**
 * Async loaders & indexed stores for:
 *   1. Spoken Languages Country Atlas (public/languages/countries_languages.json)
 *   2. Hybrid Sub-National Spoken Language Regions Pyramid (public/languages/regions.json + regions/{0..3}.png)
 *
 * Regions PNG pixel encoding (24-bit lossless RGB, unpacked to RGBA by Canvas):
 *   primaryIdx   (12-bit, 0..4095) = (R << 4) | (G >>> 4)
 *   secondaryIdx (12-bit, 0..4095) = ((G & 0x0f) << 8) | B
 */
import { MAX_COUNTRIES } from '../config/worldConfig.js';
import { DIVERSITY_LEGEND_BANDS } from './languagesLogic.js';
import { loadLanguageGuides } from './languageKnowledgeService.js';

const REGIONS_MAX_LEVEL = 3;

let cachedDataset = null;
let inflightPromise = null;
let cachedRegions = null;
let inflightRegionsPromise = null;

async function loadRegionsPng(level) {
  const res = await fetch(`${import.meta.env.BASE_URL}languages/regions/${level}.png`);
  if (!res.ok) throw new Error(`Missing language regions raster level ${level}`);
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

export async function loadLanguageRegionsLayer() {
  if (cachedRegions) return cachedRegions;
  if (inflightRegionsPromise) return inflightRegionsPromise;

  inflightRegionsPromise = (async () => {
    const [metaRes, ...rasters] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}languages/regions.json`),
      ...Array.from({ length: REGIONS_MAX_LEVEL + 1 }, (_, lvl) => loadRegionsPng(lvl)),
    ]);
    if (!metaRes.ok) throw new Error('Missing language regions metadata (regions.json)');
    const raw = await metaRes.json();

    const maxLevel = raw.meta?.maxLevel ?? REGIONS_MAX_LEVEL;
    const languages = raw.languages || [];
    const levelData = rasters.map(r => r.data);
    const levelW = rasters.map(r => r.width);
    const levelH = rasters.map(r => r.height);

    function sampleAt(terrainLvl, x, y) {
      const shift = Math.max(0, terrainLvl - maxLevel);
      const rl = Math.min(maxLevel, terrainLvl);
      const rx = x >> shift;
      const ry = y >> shift;
      const W = levelW[rl];
      const H = levelH[rl];
      if (ry < 0 || ry >= H) return { primaryIdx: 0, secondaryIdx: 0 };
      const wx = ((rx % W) + W) % W;
      const idx = (ry * W + wx) << 2;
      const data = levelData[rl];
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const primaryIdx = (r << 4) | (g >>> 4);
      const secondaryIdx = ((g & 0x0f) << 8) | b;
      return { primaryIdx, secondaryIdx };
    }

    const layer = {
      id: 'language_regions',
      maxLevel,
      meta: raw.meta || {},
      languages,
      levelData,
      levelW,
      levelH,
      sampleAt,
    };
    cachedRegions = layer;
    inflightRegionsPromise = null;
    return layer;
  })().catch(err => {
    inflightRegionsPromise = null;
    throw err;
  });

  return inflightRegionsPromise;
}

export async function loadLanguagesAtlas() {
  if (cachedDataset) return cachedDataset;
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    const [res] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}languages/countries_languages.json`),
      loadLanguageGuides(),
    ]);
    if (!res.ok) throw new Error('Missing languages dataset (countries_languages.json)');
    const raw = await res.json();

    const byCountryId = new Array(MAX_COUNTRIES).fill(null);
    const countriesList = [];
    let maxLivingLanguages = 1;

    for (const rec of Object.values(raw.countries || {})) {
      countriesList.push(rec);
      if (rec.id > 0 && rec.id < MAX_COUNTRIES) {
        byCountryId[rec.id] = rec;
      }
      if (rec.totalLivingLanguages > maxLivingLanguages) {
        maxLivingLanguages = rec.totalLivingLanguages;
      }
    }

    countriesList.sort((a, b) => a.name.localeCompare(b.name));

    const familiesList = Object.values(raw.families || {});
    const languagesList = Object.values(raw.languages || {});

    // Compute counts per diversity legend band
    const diversityBands = DIVERSITY_LEGEND_BANDS.map(band => {
      let count = 0;
      for (const rec of countriesList) {
        const n = rec.totalLivingLanguages || 0;
        if (n >= band.min && n <= band.max) count++;
      }
      return { ...band, countryCount: count };
    });

    const dataset = {
      meta: raw.meta || {},
      families: raw.families || {},
      languages: raw.languages || {},
      iso3ToLang: raw.iso3ToLang || {},
      countries: raw.countries || {},
      byCountryId,
      countriesList,
      familiesList,
      languagesList,
      diversityBands,
      maxLivingLanguages,
      getByCountryId(cid) {
        return cid > 0 && cid < MAX_COUNTRIES ? byCountryId[cid] : null;
      },
      getByIso(iso) {
        return iso ? (raw.countries[iso] || null) : null;
      },
      getCountriesForLanguage(code) {
        if (!code) return [];
        const matched = [];
        for (const rec of countriesList) {
          const hit = (rec.languages || []).find(l => l.code === code);
          if (hit) matched.push({ country: rec, entry: hit, isPrimary: rec.primaryLanguage?.code === code });
        }
        matched.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || b.entry.percent - a.entry.percent);
        return matched;
      },
      getCountriesForFamily(familyName) {
        if (!familyName) return [];
        const matched = [];
        for (const rec of countriesList) {
          const isPrimary = rec.primaryLanguage?.family === familyName;
          const hasAny = isPrimary || (rec.languages || []).some(l => l.family === familyName && l.percent >= 1);
          if (hasAny) matched.push({ country: rec, isPrimary });
        }
        matched.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || b.country.totalLivingLanguages - a.country.totalLivingLanguages);
        return matched;
      },
    };

    cachedDataset = dataset;
    inflightPromise = null;
    return dataset;
  })().catch(err => {
    inflightPromise = null;
    throw err;
  });

  return inflightPromise;
}

export function getCachedLanguagesAtlas() {
  return cachedDataset;
}
