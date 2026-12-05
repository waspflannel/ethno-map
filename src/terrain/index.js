import * as THREE from 'three';
import {
  width,
  rows,
  MAX_LEVEL,
  MAX_COUNTRIES,
  bounds,
  drawable,
  ALPINE_COUNTRY_TINT,
  alpineWeightLut,
  colorLutLin,
  columnTop,
  extraLut,
  worldTopLut,
} from '../config/worldConfig.js';
import { createInstancedVoxelGeometry } from './geometry.js';
import { shared, createVoxelMaterial } from './shaders.js';
import { detectEnclaves } from './enclaves.js';
import { createPartingField } from './partingField.js';
import {
  blendEthnoColorLinear,
  decodeCellSignature,
  doesSignatureMatchFilter,
  getPrimaryGroupId,
} from '../ethno/ethnoLogic.js';
import {
  buildCountryLanguageRenderLuts,
  buildLanguageAreaFilterLuts,
  matchLanguageRegionCell,
  scanCountryAreaPresence,
} from '../languages/languagesLogic.js';

const REGION_BUDGET = 84000;
const DETAIL_BUDGET = 54000;
const WINDOW_MARGIN = 0.16;
const QUAD_MAX_DEPTH = [1, 1, 1, 1, 0];
const DYNAMIC_INITIAL_CAP = [0, 56000, 36000, 36000, 36000];

async function loadLevel(level) {
  const response = await fetch(`${import.meta.env.BASE_URL}world/${level}.png?v=${bounds.north}`);
  if (!response.ok) throw new Error(`Missing World terrain level ${level}`);
  const bitmap = await createImageBitmap(await response.blob(), {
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

async function loadCountries() {
  const response = await fetch(`${import.meta.env.BASE_URL}world/countries.json?v=${bounds.north}`);
  if (!response.ok) throw new Error('Missing World countries metadata');
  return response.json();
}

export async function createTerrain(scene) {
  const [countriesData, ...levels] = await Promise.all([
    loadCountries(),
    ...Array.from({ length: MAX_LEVEL + 1 }, (_, level) => loadLevel(level)),
  ]);

  const countriesById = [];
  const countryIds = [];
  const countryColorIdx = new Uint8Array(MAX_COUNTRIES);
  for (const c of countriesData.countries) {
    const hasMeta = c.voxels > 0 && Array.isArray(c.center) && Array.isArray(c.bbox);
    countriesById[c.id] = {
      ...c,
      cx: hasMeta ? c.center[0] : 0,
      cz: hasMeta ? c.center[1] : 0,
      cellCount: c.voxels || 0,
    };
    countryColorIdx[c.id] = c.color & 7;
    countryIds.push(c.id);
  }

  const enclaveHost = detectEnclaves(levels[1] || levels[0], countriesById, countryIds);
  const partingField = createPartingField(levels, countriesById);

  // Active ethno-map overlay state (null or disabled -> pure Terrain or Languages mode)
  let ethnoState = {
    enabled: false,
    layer: null,
    opacity: 0.82,
    blendMode: 'multiply',
    filter: { familyIdx: -1, groupId: 0 },
  };
  // Active languages-map overlay state (CLDR v49 + Glottolog v5.4 + IMB 2026 sub-national areas)
  let languagesState = {
    enabled: false,
    dataset: null,
    areaLayer: null,
    areaIndex: null,
    colorMode: 'primary', // 'primary' | 'areas' | 'family' | 'diversity'
    opacity: 0.84,
    filter: { langCode: '', familyName: '', diversityBand: '' },
    inspectedCountryId: 0,
    showCountryAreas: true,
    colorLutLin: null,
    matchLut: null,
    hasFilter: false,
    areaFilterLuts: null,
  };
  const tmpBlend = [0, 0, 0];

  // Ground-truth land coverage pyramid from the finest raster for adaptive quadtree coastlines
  const levelData = levels.map(r => r.data);
  const levelW = levels.map(r => r.width);
  const levelH = levels.map(r => r.height);
  const levelInvScale = levels.map((_, lvl) => 1 / (1 << lvl));
  const maxSubPerCell = levels.map((_, lvl) => 1 << ((MAX_LEVEL - lvl) * 2));
  const solidThreshold = maxSubPerCell.map(m => Math.ceil(m * 0.92));
  const minSubThreshold = maxSubPerCell.map(m => (m >= 16 ? 3 : 1));
  const neighborThreshold = maxSubPerCell.map((m, lvl) => (lvl < 2 ? (m >> 2) : minSubThreshold[lvl]));

  const smallEnclave = new Uint8Array(MAX_COUNTRIES);
  for (const eid of enclaveHost.keys()) {
    const c = countriesById[eid];
    if (c && c.cellCount > 0 && c.cellCount < 2500) smallEnclave[eid] = 1;
  }

  const landCount = new Array(MAX_LEVEL + 1);
  const subdivideHint = new Array(MAX_LEVEL + 1);
  {
    const finest = levels[MAX_LEVEL];
    const fd = finest.data;
    const fW = finest.width;
    const prevLvl = MAX_LEVEL - 1;
    const pW = levelW[prevLvl];
    const pH = levelH[prevLvl];
    const lcPrev = new Uint8Array(pW * pH);
    const shPrev = new Uint8Array(pW * pH);
    for (let y = 0; y < pH; y++) {
      const fy0 = (y << 1) * fW;
      const fy1 = fy0 + fW;
      const rowOff = y * pW;
      for (let x = 0; x < pW; x++) {
        const fx = x << 1;
        let c = 0;
        let enc = 0;
        const i00 = (fy0 + fx) << 2;
        const i10 = (fy0 + fx + 1) << 2;
        const i01 = (fy1 + fx) << 2;
        const i11 = (fy1 + fx + 1) << 2;
        if (drawable[fd[i00]]) { c++; if (smallEnclave[fd[i00 + 2]]) enc = 1; }
        if (drawable[fd[i10]]) { c++; if (smallEnclave[fd[i10 + 2]]) enc = 1; }
        if (drawable[fd[i01]]) { c++; if (smallEnclave[fd[i01 + 2]]) enc = 1; }
        if (drawable[fd[i11]]) { c++; if (smallEnclave[fd[i11 + 2]]) enc = 1; }
        lcPrev[rowOff + x] = c;
        shPrev[rowOff + x] = enc;
      }
    }
    landCount[prevLvl] = lcPrev;
    subdivideHint[prevLvl] = shPrev;

    for (let lvl = prevLvl - 1; lvl >= 0; lvl--) {
      const W = levelW[lvl];
      const H = levelH[lvl];
      const cW = levelW[lvl + 1];
      const child = landCount[lvl + 1];
      const childHint = subdivideHint[lvl + 1];
      const cur = maxSubPerCell[lvl] > 255 ? new Uint16Array(W * H) : new Uint8Array(W * H);
      const curHint = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) {
        const cy0 = (y << 1) * cW;
        const cy1 = cy0 + cW;
        const rowOff = y * W;
        for (let x = 0; x < W; x++) {
          const cx = x << 1;
          cur[rowOff + x] =
            child[cy0 + cx] + child[cy0 + cx + 1] +
            child[cy1 + cx] + child[cy1 + cx + 1];
          curHint[rowOff + x] =
            childHint[cy0 + cx] | childHint[cy0 + cx + 1] |
            childHint[cy1 + cx] | childHint[cy1 + cx + 1];
        }
      }
      landCount[lvl] = cur;
      subdivideHint[lvl] = curHint;
    }
  }

  function isRenderedNeighbor(lvl, x, y) {
    if (y < 0 || y >= levelH[lvl]) return false;
    const W = levelW[lvl];
    const wx = ((x % W) + W) % W;
    const cellIdx = y * W + wx;
    if (!drawable[levelData[lvl][cellIdx << 2]]) return false;
    if (lvl === MAX_LEVEL) return true;
    return landCount[lvl][cellIdx] >= neighborThreshold[lvl];
  }

  function countQuadInstances(baseLevel, left, right, top, bottom) {
    const leafLevel = Math.min(MAX_LEVEL, baseLevel + QUAD_MAX_DEPTH[baseLevel]);
    let count = 0;
    function visitCount(lvl, x, y) {
      const W = levelW[lvl];
      const cellIdx = y * W + x;
      const c = lvl === MAX_LEVEL
        ? (drawable[levelData[lvl][cellIdx << 2]] ? 1 : 0)
        : landCount[lvl][cellIdx];
      if (c === 0) return;
      if (lvl < leafLevel && (c < solidThreshold[lvl] || (lvl === 0 && subdivideHint[0][cellIdx]))) {
        const nx = x << 1;
        const ny = y << 1;
        const nl = lvl + 1;
        visitCount(nl, nx, ny);
        visitCount(nl, nx + 1, ny);
        visitCount(nl, nx, ny + 1);
        visitCount(nl, nx + 1, ny + 1);
        return;
      }
      if (c >= minSubThreshold[lvl] && drawable[levelData[lvl][cellIdx << 2]]) count++;
    }
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) visitCount(baseLevel, x, y);
    }
    return count;
  }

  function fillGeometry(geometry, baseLevel, detail, left, right, top, bottom, capacity) {
    const { aInst: instAttr, aColor: colAttr, aBorder: borderAttr } = geometry.attributes;
    const out = instAttr.array;
    const colOut = colAttr.array;
    const bOut = borderAttr.array;
    const halfW = width * 0.5;
    const halfR = rows * 0.5;
    const baseW = levelW[baseLevel];
    const invBaseScale = levelInvScale[baseLevel];
    const extras = extraLut[baseLevel];
    const reliefScale = detail ? 0.20 : 0.25;
    const leafLevel = Math.min(MAX_LEVEL, baseLevel + QUAD_MAX_DEPTH[baseLevel]);
    let n = 0;
    let overflow = false;

    function emitCell(lvl, x, y, cellIdx, xWrapShift) {
      const data = levelData[lvl];
      const i = cellIdx << 2;
      const cover = data[i];
      if (!drawable[cover]) return;
      if (n >= capacity) {
        overflow = true;
        return;
      }

      const W = levelW[lvl];
      const H = levelH[lvl];
      const stride = W << 2;
      const invS = levelInvScale[lvl];
      const elevation = data[i + 1];
      const countryId = data[i + 2];

      const hasSouth = y + 1 < H;
      const wx = x > 0 ? x - 1 : W - 1;
      const ex = x + 1 < W ? x + 1 : 0;
      const rowBase = y * W;
      const wIdx = (rowBase + wx) << 2;
      const eIdx = (rowBase + ex) << 2;

      const westDraw = isRenderedNeighbor(lvl, wx, y);
      const eastDraw = isRenderedNeighbor(lvl, ex, y);
      const northDraw = isRenderedNeighbor(lvl, x, y - 1);
      const southDraw = isRenderedNeighbor(lvl, x, y + 1);

      const westElev = westDraw ? data[wIdx + 1] : elevation;
      const southElev = southDraw ? data[i + stride + 1] : elevation;
      let relief = (2 * elevation - westElev - southElev) * (1 / 82);
      if (relief < -0.44) relief = -0.44;
      else if (relief > 0.44) relief = 0.44;
      const shade = 1 + relief * reliefScale;

      const ethnoActive = ethnoState.enabled && !!ethnoState.layer;
      const languagesActive = !ethnoActive && languagesState.enabled && !!languagesState.colorLutLin;
      const hasLangArea = languagesActive && !!languagesState.areaLayer && !!languagesState.areaIndex;
      const inInspectedLangCountry =
        hasLangArea &&
        languagesState.showCountryAreas &&
        languagesState.inspectedCountryId > 0 &&
        countryId === languagesState.inspectedCountryId &&
        languagesState.colorMode !== 'diversity';
      const useLangAreasColor = hasLangArea && (languagesState.colorMode === 'areas' || inInspectedLangCountry);
      const useLangAreaFilter = hasLangArea && !!languagesState.areaFilterLuts;
      const sampleLangArea = useLangAreasColor || useLangAreaFilter;

      let ethnoSigId = 0;
      let ethnoPrimaryGid = 0;
      let ethnoOverlap = 0;
      let langAreaPrimaryIdx = 0;
      let langAreaSecondaryIdx = 0;

      if (ethnoActive) {
        const layer = ethnoState.layer;
        const shift = lvl > layer.maxLevel ? lvl - layer.maxLevel : 0;
        const el = lvl > layer.maxLevel ? layer.maxLevel : lvl;
        const eW = layer.levelW[el];
        const eH = layer.levelH[el];
        const eData = layer.levelData[el];
        const ex0 = x >> shift;
        const ey0 = y >> shift;
        if (ey0 >= 0 && ey0 < eH) {
          const eIdx = (ey0 * eW + (ex0 % eW)) << 2;
          const dec = decodeCellSignature(eData[eIdx], eData[eIdx + 1], eData[eIdx + 2]);
          ethnoSigId = dec.sigId;
          ethnoOverlap = dec.overlapCount;
          ethnoPrimaryGid = getPrimaryGroupId(ethnoSigId, layer.dataset);
        }
      } else if (sampleLangArea) {
        const layer = languagesState.areaLayer;
        const shift = lvl > layer.maxLevel ? lvl - layer.maxLevel : 0;
        const el = lvl > layer.maxLevel ? layer.maxLevel : lvl;
        const eW = layer.levelW[el];
        const eH = layer.levelH[el];
        const eData = layer.levelData[el];
        const ex0 = x >> shift;
        const ey0 = y >> shift;
        if (ey0 >= 0 && ey0 < eH) {
          const aIdx = (ey0 * eW + (ex0 % eW)) << 2;
          const r = eData[aIdx];
          const g = eData[aIdx + 1];
          const b = eData[aIdx + 2];
          langAreaPrimaryIdx = (r << 4) | (g >>> 4);
          langAreaSecondaryIdx = ((g & 0x0f) << 8) | b;
        }
      }

      let landMask = 0;
      let southPerim = 0;
      if (ethnoActive) {
        const layer = ethnoState.layer;
        const isPolitical = !!layer.dataset.meta?.isPolitical;
        const useFamilyBoundary = !isPolitical && lvl <= 1;
        const shift = lvl > layer.maxLevel ? lvl - layer.maxLevel : 0;
        const el = lvl > layer.maxLevel ? layer.maxLevel : lvl;
        const eW = layer.levelW[el];
        const eH = layer.levelH[el];
        const eData = layer.levelData[el];
        const groupsArr = layer.dataset.groups;

        const samplePrimaryGid = (nx, ny) => {
          if (ny < 0 || ny >= H) return 0;
          const ey = ny >> shift;
          if (ey < 0 || ey >= eH) return 0;
          const ex = (nx >> shift) % eW;
          const idx = (ey * eW + ex) << 2;
          const s = ((eData[idx + 2] & 0x0f) << 16) | (eData[idx] << 8) | eData[idx + 1];
          return getPrimaryGroupId(s, layer.dataset);
        };
        const sampleBoundaryKey = (nx, ny) => {
          const gid = samplePrimaryGid(nx, ny);
          if (!gid) return 0;
          return useFamilyBoundary ? (groupsArr[gid - 1][2] + 1) : gid;
        };

        if (countryId > 0) {
          const wCid = westDraw ? data[wIdx + 2] : 0;
          const eCid = eastDraw ? data[eIdx + 2] : 0;
          const nCid = northDraw ? data[i - stride + 2] : 0;
          const sCid = southDraw ? data[i + stride + 2] : 0;
          const primaryKey = ethnoPrimaryGid > 0
            ? (useFamilyBoundary ? (groupsArr[ethnoPrimaryGid - 1][2] + 1) : ethnoPrimaryGid)
            : 0;
          if (westDraw && ((wCid > 0 && wCid !== countryId) || (primaryKey > 0 && sampleBoundaryKey(wx, y) !== primaryKey))) landMask |= 1;
          if (eastDraw && ((eCid > 0 && eCid !== countryId) || (primaryKey > 0 && sampleBoundaryKey(ex, y) !== primaryKey))) landMask |= 2;
          if (northDraw && ((nCid > 0 && nCid !== countryId) || (primaryKey > 0 && sampleBoundaryKey(x, y - 1) !== primaryKey))) landMask |= 4;
          if (southDraw && ((sCid > 0 && sCid !== countryId) || (primaryKey > 0 && sampleBoundaryKey(x, y + 1) !== primaryKey))) landMask |= 8;
        }

        if (ethnoPrimaryGid > 0) {
          const sGid = southDraw ? samplePrimaryGid(x, y + 1) : 0;
          if (!southDraw || sGid !== ethnoPrimaryGid) {
            if ((southDraw && sGid > 0 && sGid !== ethnoPrimaryGid) || !hasSouth) {
              southPerim = 1;
            } else {
              const s2Same = isRenderedNeighbor(lvl, x, y + 2) && samplePrimaryGid(x, y + 2) === ethnoPrimaryGid;
              const swSame = isRenderedNeighbor(lvl, wx, y + 1) && samplePrimaryGid(wx, y + 1) === ethnoPrimaryGid;
              const seSame = isRenderedNeighbor(lvl, ex, y + 1) && samplePrimaryGid(ex, y + 1) === ethnoPrimaryGid;
              if (!s2Same && !(swSame && seSame)) southPerim = 1;
            }
          }
        }
      } else if (countryId > 0) {
        const wCid = westDraw ? data[wIdx + 2] : 0;
        const eCid = eastDraw ? data[eIdx + 2] : 0;
        const nCid = northDraw ? data[i - stride + 2] : 0;
        const sCid = southDraw ? data[i + stride + 2] : 0;

        if (westDraw && wCid > 0 && wCid !== countryId) landMask |= 1;
        if (eastDraw && eCid > 0 && eCid !== countryId) landMask |= 2;
        if (northDraw && nCid > 0 && nCid !== countryId) landMask |= 4;
        if (southDraw && sCid > 0 && sCid !== countryId) landMask |= 8;

        // Add internal sub-national language boundary seams in Areas mode (when zoomed in or inside inspected country)
        if (useLangAreasColor && langAreaPrimaryIdx > 0 && (inInspectedLangCountry || lvl >= 1)) {
          const layer = languagesState.areaLayer;
          const areaIdx = languagesState.areaIndex;
          const boundaryLut = languagesState.colorMode === 'family'
            ? areaIdx.langFamilyBoundaryId
            : areaIdx.langBoundaryId;
          const primaryKey = boundaryLut[langAreaPrimaryIdx];
          if (primaryKey > 0) {
            const shift = lvl > layer.maxLevel ? lvl - layer.maxLevel : 0;
            const el = lvl > layer.maxLevel ? layer.maxLevel : lvl;
            const eW = layer.levelW[el];
            const eH = layer.levelH[el];
            const eData = layer.levelData[el];
            const sampleLangKey = (nx, ny) => {
              if (ny < 0 || ny >= H) return 0;
              const ey = ny >> shift;
              if (ey < 0 || ey >= eH) return 0;
              const ex = (nx >> shift) % eW;
              const idx = (ey * eW + ex) << 2;
              const pIdx = (eData[idx] << 4) | (eData[idx + 1] >>> 4);
              return pIdx > 0 ? boundaryLut[pIdx] : 0;
            };
            if (westDraw && wCid === countryId && sampleLangKey(wx, y) !== primaryKey) landMask |= 1;
            if (eastDraw && eCid === countryId && sampleLangKey(ex, y) !== primaryKey) landMask |= 2;
            if (northDraw && nCid === countryId && sampleLangKey(x, y - 1) !== primaryKey) landMask |= 4;
            if (southDraw && sCid === countryId && sampleLangKey(x, y + 1) !== primaryKey) landMask |= 8;
          }
        }

        if (!southDraw || sCid !== countryId) {
          if ((southDraw && sCid > 0 && sCid !== countryId) || !hasSouth) {
            southPerim = 1;
          } else {
            const nextRowBase = (y + 1) * W;
            const s2Same = isRenderedNeighbor(lvl, x, y + 2) && data[i + (stride << 1) + 2] === countryId;
            const swSame = isRenderedNeighbor(lvl, wx, y + 1) && data[((nextRowBase + wx) << 2) + 2] === countryId;
            const seSame = isRenderedNeighbor(lvl, ex, y + 1) && data[((nextRowBase + ex) << 2) + 2] === countryId;
            if (!s2Same && !(swSame && seSame)) southPerim = 1;
          }
        }
      }

      const o4 = n * 4;
      out[o4] = (x + 0.5) * invS - halfW + xWrapShift;
      out[o4 + 1] = (y + 0.5) * invS - halfR;
      out[o4 + 2] = extras[elevation];
      out[o4 + 3] = invS;

      const o3 = n * 3;
      const lutIdx = ((cover << 8) + elevation) * 3;
      let cr = colorLutLin[lutIdx] * shade;
      let cg = colorLutLin[lutIdx + 1] * shade;
      let cb = colorLutLin[lutIdx + 2] * shade;

      if (ethnoActive) {
        const layer = ethnoState.layer;
        const filter = ethnoState.filter;
        const hasFilter = filter && (filter.familyIdx >= 0 || filter.groupId > 0 || (filter.groupIds && filter.groupIds.size > 0));
        if (ethnoPrimaryGid > 0) {
          const eOff = ethnoPrimaryGid * 3;
          const er = layer.colorLutLin[eOff] * shade;
          const eg = layer.colorLutLin[eOff + 1] * shade;
          const eb = layer.colorLutLin[eOff + 2] * shade;
          blendEthnoColorLinear(cr, cg, cb, er, eg, eb, ethnoState.opacity, ethnoState.blendMode, tmpBlend);
          cr = tmpBlend[0];
          cg = tmpBlend[1];
          cb = tmpBlend[2];
          if (hasFilter) {
            const matched = doesSignatureMatchFilter(ethnoSigId, layer.dataset, filter);
            if (matched) {
              cr *= 1.18;
              cg *= 1.18;
              cb *= 1.18;
            } else {
              const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
              cr = (cr * 0.22 + lum * 0.78 * 0.78) * 0.30;
              cg = (cg * 0.22 + lum * 0.78 * 0.68) * 0.30;
              cb = (cb * 0.22 + lum * 0.78 * 0.90) * 0.30;
            }
          }
        } else {
          // Unshaded region in active ethno dataset (e.g., polar ice, uninhabited desert, or non-salient GeoEPR state)
          const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
          const dim = hasFilter ? 0.26 : 0.48;
          cr = (cr * 0.25 + lum * 0.75 * 0.80) * dim;
          cg = (cg * 0.25 + lum * 0.75 * 0.72) * dim;
          cb = (cb * 0.25 + lum * 0.75 * 0.92) * dim;
        }
      } else if (languagesActive) {
        const match = countryId > 0 ? languagesState.matchLut[countryId] : 3;
        if (useLangAreaFilter) {
          const af = languagesState.areaFilterLuts;
          const localMatch = matchLanguageRegionCell(langAreaPrimaryIdx, langAreaSecondaryIdx, af.langMatchLut);
          const countryHasLocal = countryId > 0 && af.countryHasLocalMatch[countryId] === 1;

          if (localMatch > 0) {
            let lr, lg, lb;
            if (languagesState.filter.familyName && useLangAreasColor && langAreaPrimaryIdx > 0) {
              const gOff = langAreaPrimaryIdx * 3;
              const lut = languagesState.colorMode === 'areas'
                ? languagesState.areaIndex.langAreaColorLin
                : languagesState.areaIndex.langFamilyColorLin;
              lr = lut[gOff] * shade;
              lg = lut[gOff + 1] * shade;
              lb = lut[gOff + 2] * shade;
            } else {
              lr = af.filterColorLin[0] * shade;
              lg = af.filterColorLin[1] * shade;
              lb = af.filterColorLin[2] * shade;
            }
            const alpha = localMatch === 2 ? languagesState.opacity : languagesState.opacity * 0.78;
            const boost = localMatch === 2 ? 1.18 : 0.94;
            blendEthnoColorLinear(cr, cg, cb, lr, lg, lb, alpha, 'multiply', tmpBlend);
            cr = tmpBlend[0] * boost;
            cg = tmpBlend[1] * boost;
            cb = tmpBlend[2] * boost;
          } else if (countryId > 0 && match > 0 && match !== 3 && !countryHasLocal) {
            // Country speaks this language per CLDR without a dedicated sub-national region polygon:
            // render soft secondary country wash
            const lOff = countryId * 3;
            const lr = languagesState.colorLutLin[lOff] * shade;
            const lg = languagesState.colorLutLin[lOff + 1] * shade;
            const lb = languagesState.colorLutLin[lOff + 2] * shade;
            blendEthnoColorLinear(cr, cg, cb, lr, lg, lb, languagesState.opacity * 0.56, 'multiply', tmpBlend);
            cr = tmpBlend[0] * 0.84;
            cg = tmpBlend[1] * 0.84;
            cb = tmpBlend[2] * 0.84;
          } else {
            const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
            cr = (cr * 0.20 + lum * 0.80 * 0.78) * 0.28;
            cg = (cg * 0.20 + lum * 0.80 * 0.68) * 0.28;
            cb = (cb * 0.20 + lum * 0.80 * 0.90) * 0.28;
          }
        } else if (useLangAreasColor && langAreaPrimaryIdx > 0) {
          const areaIdx = languagesState.areaIndex;
          const lut = languagesState.colorMode === 'family'
            ? areaIdx.langFamilyColorLin
            : areaIdx.langAreaColorLin;
          const gOff = langAreaPrimaryIdx * 3;
          const lr = lut[gOff] * shade;
          const lg = lut[gOff + 1] * shade;
          const lb = lut[gOff + 2] * shade;
          blendEthnoColorLinear(cr, cg, cb, lr, lg, lb, languagesState.opacity, 'multiply', tmpBlend);
          const lift = inInspectedLangCountry && languagesState.colorMode !== 'areas' ? 1.08 : 1.0;
          cr = tmpBlend[0] * lift;
          cg = tmpBlend[1] * lift;
          cb = tmpBlend[2] * lift;
        } else if (countryId > 0 && match !== 3) {
          const lOff = countryId * 3;
          const lr = languagesState.colorLutLin[lOff] * shade;
          const lg = languagesState.colorLutLin[lOff + 1] * shade;
          const lb = languagesState.colorLutLin[lOff + 2] * shade;
          const blendAlpha = languagesState.hasFilter && match === 1
            ? languagesState.opacity * 0.68
            : (useLangAreasColor ? languagesState.opacity * 0.62 : languagesState.opacity);
          blendEthnoColorLinear(cr, cg, cb, lr, lg, lb, blendAlpha, 'multiply', tmpBlend);
          cr = tmpBlend[0];
          cg = tmpBlend[1];
          cb = tmpBlend[2];
          if (languagesState.hasFilter) {
            if (match === 2) {
              cr *= 1.18;
              cg *= 1.18;
              cb *= 1.18;
            } else if (match === 1) {
              cr *= 0.86;
              cg *= 0.86;
              cb *= 0.86;
            } else {
              const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
              cr = (cr * 0.20 + lum * 0.80 * 0.78) * 0.28;
              cg = (cg * 0.20 + lum * 0.80 * 0.68) * 0.28;
              cb = (cb * 0.20 + lum * 0.80 * 0.90) * 0.28;
            }
          }
        } else {
          // Uninhabited / unmapped territory (e.g. Antarctica, Heard & McDonald Islands)
          const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
          const dim = languagesState.hasFilter ? 0.24 : 0.44;
          cr = (cr * 0.25 + lum * 0.75 * 0.80) * dim;
          cg = (cg * 0.25 + lum * 0.75 * 0.72) * dim;
          cb = (cb * 0.25 + lum * 0.75 * 0.92) * dim;
        }
      } else if (countryId > 0 && elevation > 26) {
        const aw = alpineWeightLut[elevation];
        const at = ALPINE_COUNTRY_TINT[countryColorIdx[countryId]];
        cr *= 1 + (at[0] - 1) * aw;
        cg *= 1 + (at[1] - 1) * aw;
        cb *= 1 + (at[2] - 1) * aw;
      }

      colOut[o3] = cr;
      colOut[o3 + 1] = cg;
      colOut[o3 + 2] = cb;

      const hasOverlapHatch =
        (ethnoActive && ethnoOverlap >= 2) ||
        (useLangAreasColor && !useLangAreaFilter && langAreaSecondaryIdx > 0);
      bOut[o4] = ethnoActive ? ethnoPrimaryGid : countryId;
      bOut[o4 + 1] = landMask;
      bOut[o4 + 2] = southPerim;
      bOut[o4 + 3] = (landMask > 0 ? 1 : 0) + (hasOverlapHatch ? 2 : 0);
      n++;
    }

    function visit(lvl, x, y, xWrapShift) {
      if (overflow) return;
      const W = levelW[lvl];
      const cellIdx = y * W + x;
      const c = lvl === MAX_LEVEL
        ? (drawable[levelData[lvl][cellIdx << 2]] ? 1 : 0)
        : landCount[lvl][cellIdx];
      if (c === 0) return;
      if (lvl < leafLevel && (c < solidThreshold[lvl] || (lvl === 0 && subdivideHint[0][cellIdx]))) {
        const nx = x << 1;
        const ny = y << 1;
        const nl = lvl + 1;
        visit(nl, nx, ny, xWrapShift);
        visit(nl, nx + 1, ny, xWrapShift);
        visit(nl, nx, ny + 1, xWrapShift);
        visit(nl, nx + 1, ny + 1, xWrapShift);
        return;
      }
      if (c >= minSubThreshold[lvl]) emitCell(lvl, x, y, cellIdx, xWrapShift);
    }

    for (let y = top; y < bottom && !overflow; y++) {
      for (let x = left; x < right && !overflow; x++) {
        const bx = ((x % baseW) + baseW) % baseW;
        const xWrapShift = (x - bx) * invBaseScale;
        visit(baseLevel, bx, y, xWrapShift);
      }
    }

    if (overflow) return -1;

    instAttr.clearUpdateRanges();
    colAttr.clearUpdateRanges();
    borderAttr.clearUpdateRanges();
    if (n > 0) {
      instAttr.addUpdateRange(0, n * 4);
      colAttr.addUpdateRange(0, n * 3);
      borderAttr.addUpdateRange(0, n * 4);
      instAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      borderAttr.needsUpdate = true;
    }
    geometry.instanceCount = n;
    return n;
  }

  // Level 0 uses one static quadtree mesh shared across wrapped copies (-2W..+2W).
  // Levels 1–4 use double-buffered (ping-pong) instanced meshes so refills never stall in-flight VBOs.
  const levelInfos = levels.map((raster, level) => {
    const scale = 2 ** level;
    const detail = level >= 2;
    const material = createVoxelMaterial(detail, 1 / scale);
    const staticFull = level === 0;
    const info = {
      level,
      scale,
      detail,
      maxTop: columnTop(255, scale),
      material,
      staticFull,
      slots: [],
      activeIdx: 0,
      rect: null,
    };

    if (staticFull) {
      const exactCount = Math.max(1, countQuadInstances(0, 0, raster.width, 0, raster.height));
      const geometry = createInstancedVoxelGeometry(false, exactCount, false);
      fillGeometry(geometry, 0, false, 0, raster.width, 0, raster.height, exactCount);
      info.twinMeshes = [];
      for (let k = -2; k <= 2; k++) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.x = k * width;
        mesh.frustumCulled = false;
        mesh.visible = false;
        scene.add(mesh);
        info.twinMeshes.push({ mesh, offsetX: k * width });
      }
      info.staticVisible = false;
      info.slots.push({ mesh: info.twinMeshes[2].mesh, geometry, capacity: exactCount });
      info.rect = [0, raster.width, 0, raster.height];
    } else {
      const initialCap = DYNAMIC_INITIAL_CAP[level] || Math.ceil(DETAIL_BUDGET * 1.5);
      for (let b = 0; b < 2; b++) {
        const geometry = createInstancedVoxelGeometry(detail, initialCap, true);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.visible = false;
        scene.add(mesh);
        info.slots.push({ mesh, geometry, capacity: initialCap });
      }
    }
    return info;
  });

  let lastViewCenterX = 0;
  let lastViewHalfX = width * 0.5;
  let genomeMorphActive = false;

  function updateStaticTwins(centerX, halfX) {
    const info = levelInfos[0];
    const vis = info.staticVisible;
    const minX = centerX - halfX;
    const maxX = centerX + halfX;
    const pad = width * 0.5 + 8;
    for (let i = 0; i < info.twinMeshes.length; i++) {
      const twin = info.twinMeshes[i];
      if (genomeMorphActive) {
        twin.mesh.visible = false;
      } else {
        twin.mesh.visible = vis && twin.offsetX + pad >= minX && twin.offsetX - pad <= maxX;
      }
    }
  }

  function setGenomeMorph() {
    // Genome Atlas renders directly on the 3D World Map; terrain stays visible.
  }

  const SURFACE_LVL = Math.min(3, MAX_LEVEL);

  function checkLandAt(wx, wz) {
    const lvl = levels[SURFACE_LVL] ? SURFACE_LVL : (levels[1] ? 1 : 0);
    const scale = 1 << lvl;
    const W = levelW[lvl];
    const H = levelH[lvl];
    const data = levelData[lvl];
    const cx0 = ((((Math.floor((wx + width * 0.5) * scale)) % W) + W) % W);
    const cy0 = THREE.MathUtils.clamp(Math.floor((wz + rows * 0.5) * scale), 0, H - 1);
    const idx = (cy0 * W + cx0) * 4;
    const cover = data[idx];
    if (!drawable[cover]) return { isLand: false, countryId: 0, topY: 1.0, elevation: 0 };
    const elev = data[idx + 1];
    const cid = data[idx + 2];
    return {
      isLand: true,
      countryId: cid,
      topY: worldTopLut[0][elev],
      elevation: elev,
    };
  }

  function sampleSurfaceAt(wx, wz) {
    const lvl = levels[SURFACE_LVL] ? SURFACE_LVL : (levels[1] ? 1 : 0);
    const scale = 1 << lvl;
    const invScale = 1 / scale;
    const W = levelW[lvl];
    const H = levelH[lvl];
    const data = levelData[lvl];
    const cx0 = ((((Math.floor((wx + width * 0.5) * scale)) % W) + W) % W);
    const cy0 = THREE.MathUtils.clamp(Math.floor((wz + rows * 0.5) * scale), 0, H - 1);

    const cellToWorld = (gx, gy) => {
      let lx = (gx + 0.5) * invScale - width * 0.5;
      lx += Math.round((wx - lx) / width) * width;
      const lz = (gy + 0.5) * invScale - rows * 0.5;
      return [lx, lz];
    };

    const readCell = (gx, gy) => {
      const idx = (gy * W + gx) * 4;
      const cover = data[idx];
      if (!drawable[cover]) return null;
      const elev = data[idx + 1];
      const cid = data[idx + 2];
      return { cover, elev, cid, gx, gy };
    };

    const direct = readCell(cx0, cy0);
    if (direct && direct.cid > 0) {
      const c = countriesById[direct.cid];
      return {
        isLand: true,
        countryId: direct.cid,
        countryName: c ? c.name : '',
        topY: worldTopLut[0][direct.elev],
        elevation: direct.elev,
        landX: wx,
        landZ: wz,
      };
    }

    // Coastal / small-island fallback search up to 5 world units at high resolution
    let fallbackLand = direct;
    const maxR = 5 * scale;
    for (let r = 1; r <= maxR; r++) {
      let bestCid = null;
      let bestD2 = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        const gy = cy0 + dy;
        if (gy < 0 || gy >= H) continue;
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const gx = (cx0 + dx + W) % W;
          const cell = readCell(gx, gy);
          if (!cell) continue;
          const d2 = dx * dx + dy * dy;
          if (!fallbackLand) fallbackLand = cell;
          if (cell.cid > 0 && d2 < bestD2) {
            bestD2 = d2;
            bestCid = cell;
          }
        }
      }
      if (bestCid) {
        const c = countriesById[bestCid.cid];
        const [lx, lz] = direct ? [wx, wz] : cellToWorld(bestCid.gx, bestCid.gy);
        return {
          isLand: !!direct,
          countryId: bestCid.cid,
          countryName: c ? c.name : '',
          topY: worldTopLut[0][bestCid.elev],
          elevation: bestCid.elev,
          landX: lx,
          landZ: lz,
        };
      }
    }

    if (fallbackLand) {
      const [lx, lz] = direct ? [wx, wz] : cellToWorld(fallbackLand.gx, fallbackLand.gy);
      return {
        isLand: !!direct,
        countryId: 0,
        countryName: '',
        topY: worldTopLut[0][fallbackLand.elev],
        elevation: fallbackLand.elev,
        landX: lx,
        landZ: lz,
      };
    }
    return { isLand: false, countryId: 0, countryName: '', topY: 1.0, elevation: 0, landX: wx, landZ: wz };
  }

  function setLevelVisibility(level, visible) {
    if (level < 0) return;
    const info = levelInfos[level];
    if (info.staticFull) {
      info.staticVisible = visible;
      updateStaticTwins(lastViewCenterX, lastViewHalfX);
      return;
    }
    for (let i = 0; i < info.slots.length; i++) {
      info.slots[i].mesh.visible = !genomeMorphActive && visible && i === info.activeIdx;
    }
  }

  function refillLevel(info, rect) {
    const [left, right, top, bottom] = rect;
    const nextIdx = info.slots.length > 1 ? (info.activeIdx ^ 1) : 0;
    const prevSlot = info.slots[info.activeIdx];
    const nextSlot = info.slots[nextIdx];

    let written = fillGeometry(nextSlot.geometry, info.level, info.detail, left, right, top, bottom, nextSlot.capacity);
    while (written < 0) {
      const nextCap = Math.ceil(nextSlot.capacity * 1.6);
      const newGeo = createInstancedVoxelGeometry(info.detail, nextCap, true);
      nextSlot.mesh.geometry.dispose();
      nextSlot.mesh.geometry = newGeo;
      nextSlot.geometry = newGeo;
      nextSlot.capacity = nextCap;
      written = fillGeometry(nextSlot.geometry, info.level, info.detail, left, right, top, bottom, nextSlot.capacity);
    }

    const wasVisible = prevSlot.mesh.visible;
    prevSlot.mesh.visible = false;
    nextSlot.mesh.position.x = 0;
    nextSlot.mesh.visible = wasVisible;
    info.activeIdx = nextIdx;
    info.rect = rect;
  }

  function shiftHorizontal(shiftX) {
    if (!shiftX) return;
    lastViewCenterX += shiftX;
    for (let lvl = 0; lvl < levelInfos.length; lvl++) {
      const info = levelInfos[lvl];
      const local = info.material.userData.local;
      local.uTransCenter.value.x += shiftX;
      local.uAppearC.value.x += shiftX;
      if (!info.staticFull && info.rect) {
        const shiftCells = Math.round(shiftX * info.scale);
        info.rect[0] += shiftCells;
        info.rect[1] += shiftCells;
        info.slots[info.activeIdx].mesh.position.x += shiftX;
      }
    }
    if (levelInfos[0].staticVisible) {
      updateStaticTwins(lastViewCenterX, lastViewHalfX);
    }
  }

  let currentLevel = -1;
  let outgoingLevel = -1;
  let transitionStart = 0;
  let transitionDuration = 0.28;

  function finishTransition() {
    if (outgoingLevel < 0) return;
    setLevelVisibility(outgoingLevel, false);
    const outLocal = levelInfos[outgoingLevel].material.userData.local;
    outLocal.uTransMode.value = 0;
    outLocal.uTransTime.value = 1;
    outgoingLevel = -1;
    if (currentLevel >= 0) {
      const local = levelInfos[currentLevel].material.userData.local;
      local.uTransMode.value = 0;
      local.uTransTime.value = 1;
    }
  }

  function resolveLevel(zoom, halfX, halfZ, curLvl) {
    const logZ = Math.log2(zoom);
    let desired = curLvl < 0 ? 0 : curLvl;
    while (desired < MAX_LEVEL && logZ >= desired + 1.02) desired++;
    while (desired > 0 && logZ < desired - 0.16) desired--;

    let lvl = desired;
    const marginScale = 1 + 2 * WINDOW_MARGIN;
    while (lvl > 0) {
      const scale = 2 ** lvl;
      const rectArea = ((halfX * 2 * scale + 4) * marginScale) * ((halfZ * 2 * scale + 8) * marginScale);
      const baseBudget = lvl >= 2 ? DETAIL_BUDGET : REGION_BUDGET;
      const limit = lvl === curLvl ? baseBudget * 1.22 : baseBudget * 0.92;
      if (rectArea <= limit) break;
      lvl--;
    }
    return lvl;
  }

  function computeRects(level, view) {
    const raster = levels[level];
    if (level === 0) {
      const full = [0, raster.width, 0, raster.height];
      return { vis: full, rect: full };
    }
    const scale = 2 ** level;
    let vLeft = Math.floor((view.center.x - view.halfX + width * 0.5) * scale) - 2;
    let vRight = Math.ceil((view.center.x + view.halfX + width * 0.5) * scale) + 2;
    if (vRight - vLeft > raster.width) {
      const mid = Math.round((vLeft + vRight) * 0.5);
      vLeft = mid - (raster.width >> 1);
      vRight = vLeft + raster.width;
    }
    const vis = [
      vLeft,
      vRight,
      Math.max(0, Math.floor((view.center.z - view.halfZ + rows * 0.5) * scale) - 2),
      Math.min(raster.height, Math.ceil((view.center.z + view.halfZ + rows * 0.5) * scale) + 6),
    ];
    const mx = Math.ceil((vis[1] - vis[0]) * WINDOW_MARGIN);
    const mz = Math.ceil((vis[3] - vis[2]) * WINDOW_MARGIN);
    let rLeft = vis[0] - mx;
    let rRight = vis[1] + mx;
    if (rRight - rLeft > raster.width) {
      const mid = Math.round((rLeft + rRight) * 0.5);
      rLeft = mid - (raster.width >> 1);
      rRight = rLeft + raster.width;
    }
    return {
      vis,
      rect: [rLeft, rRight, Math.max(0, vis[2] - mz), Math.min(raster.height, vis[3] + mz)],
    };
  }

  function rectNeedsFill(info, vis) {
    const r = info.rect;
    return !r || vis[0] < r[0] || vis[1] > r[1] || vis[2] < r[2] || vis[3] > r[3];
  }

  function update(view) {
    lastViewCenterX = view.center.x;
    lastViewHalfX = view.halfX;
    if (levelInfos[0].staticVisible) updateStaticTwins(lastViewCenterX, lastViewHalfX);

    let active = false;
    if (outgoingLevel >= 0) {
      const progress = Math.min(1, (view.time - transitionStart) / transitionDuration);
      levelInfos[currentLevel].material.userData.local.uTransTime.value = progress;
      levelInfos[outgoingLevel].material.userData.local.uTransTime.value = progress;
      if (progress >= 1) finishTransition();
      else active = true;
    }

    let targetLvl;
    if (view.forceBase) {
      targetLvl = 0;
    } else {
      targetLvl = resolveLevel(view.zoom, view.halfX, view.halfZ, currentLevel);
      if (currentLevel >= 0 && view.zooming && view.zoomGoal) {
        const ratio = view.zoom / view.zoomGoal;
        const goalLvl = resolveLevel(view.zoomGoal, view.halfX * ratio, view.halfZ * ratio, currentLevel);
        if (targetLvl !== currentLevel && targetLvl !== goalLvl) {
          const curInfo = levelInfos[currentLevel];
          if (curInfo.staticFull) return active;
          const { vis } = computeRects(currentLevel, view);
          if (!rectNeedsFill(curInfo, vis)) return active;
        }
      }
    }

    const { vis, rect } = computeRects(targetLvl, view);
    if (currentLevel !== targetLvl) {
      if (outgoingLevel >= 0 && outgoingLevel !== targetLvl) finishTransition();
      else if (outgoingLevel === targetLvl) outgoingLevel = -1;

      const previousLevel = currentLevel;
      currentLevel = targetLvl;
      const curInfo = levelInfos[currentLevel];
      if (!curInfo.staticFull && rectNeedsFill(curInfo, vis)) refillLevel(curInfo, rect);
      setLevelVisibility(currentLevel, true);

      const local = curInfo.material.userData.local;
      if (previousLevel >= 0 && previousLevel !== currentLevel) {
        outgoingLevel = previousLevel;
        setLevelVisibility(outgoingLevel, true);
        transitionStart = view.time;
        transitionDuration = view.forceBase ? 0.44 : 0.26;
        const dir = targetLvl < previousLevel ? -1 : 1;
        const fx = view.focus ? view.focus.x : view.center.x;
        const fz = view.focus ? view.focus.z : view.center.z;
        const radius = Math.hypot(view.halfX, view.halfZ) * 1.15;

        for (const [l, mode] of [[local, 1], [levelInfos[outgoingLevel].material.userData.local, -1]]) {
          l.uTransMode.value = mode;
          l.uTransDir.value = dir;
          l.uTransTime.value = 0;
          l.uTransCenter.value.set(fx, fz);
          l.uTransRadius.value = radius;
        }
      } else {
        local.uTransMode.value = 0;
        local.uTransTime.value = 1;
        local.uAppear.value = view.time;
        local.uAppearC.value.set(view.center.x, view.center.z);
        local.uAppearR.value = Math.max(view.halfX, view.halfZ) * 1.25;
      }
      return true;
    }

    const curInfo = levelInfos[currentLevel];
    if (!curInfo.staticFull && rectNeedsFill(curInfo, vis)) refillLevel(curInfo, rect);
    return active;
  }

  // Quadtree voxel lookup & continuous parting-field raymarch picker
  const quadHit = { lvl: 0, gx: 0, gy: 0, idx: 0, wrapOffsetX: 0 };
  function resolveQuadAt(baseLevel, wx, wz) {
    const halfW = width * 0.5;
    const halfR = rows * 0.5;
    const wrappedX = ((((wx + halfW) % width) + width) % width) - halfW;
    const wrapOffsetX = Math.round((wx - wrappedX) / width) * width;
    const leafLevel = Math.min(MAX_LEVEL, baseLevel + QUAD_MAX_DEPTH[baseLevel]);
    let lvl = baseLevel;
    let s = 1 << lvl;
    let gx = Math.floor((wrappedX + halfW) * s);
    if (gx >= levelW[lvl]) gx = 0;
    let gy = Math.floor((wz + halfR) * s);
    if (gx < 0 || gy < 0 || gx >= levelW[lvl] || gy >= levelH[lvl]) return false;

    while (true) {
      const cellIdx = gy * levelW[lvl] + gx;
      const c = lvl === MAX_LEVEL
        ? (drawable[levelData[lvl][cellIdx << 2]] ? 1 : 0)
        : landCount[lvl][cellIdx];
      if (c === 0) return false;
      if (lvl < leafLevel && (c < solidThreshold[lvl] || (lvl === 0 && subdivideHint[0][cellIdx]))) {
        lvl++;
        s = 1 << lvl;
        gx = Math.floor((wrappedX + halfW) * s);
        if (gx >= levelW[lvl]) gx = levelW[lvl] - 1;
        gy = Math.floor((wz + halfR) * s);
        if (gx < 0 || gy < 0 || gx >= levelW[lvl] || gy >= levelH[lvl]) return false;
        continue;
      }
      if (c < minSubThreshold[lvl]) return false;
      const pixIdx = cellIdx << 2;
      if (!drawable[levelData[lvl][pixIdx]]) return false;
      quadHit.lvl = lvl;
      quadHit.gx = gx;
      quadHit.gy = gy;
      quadHit.idx = pixIdx;
      quadHit.wrapOffsetX = wrapOffsetX;
      return true;
    }
  }

  function readFocusId(lvl, gx, gy, pixIdx) {
    if (ethnoState.enabled && ethnoState.layer) {
      return ethnoState.layer.sampleAt(lvl, gx, gy).primaryGid;
    }
    return levelData[lvl][pixIdx + 2];
  }

  function buildCell(baseLevel, childLevel, x, y, wrapOffsetX = 0) {
    const raster = levels[childLevel];
    const scale = 1 << childLevel;
    const baseScale = 1 << baseLevel;
    const i = (y * raster.width + x) << 2;
    const cover = raster.data[i];
    if (!drawable[cover]) return null;
    const elevation = raster.data[i + 1];
    const countryId = raster.data[i + 2];
    const focusId = ethnoState.enabled && ethnoState.layer
      ? ethnoState.layer.sampleAt(childLevel, x, y).primaryGid
      : countryId;
    return {
      lvl: childLevel,
      gx: x,
      gy: y,
      scale,
      baseScale,
      cover,
      elevation,
      countryId,
      focusId,
      key: `${baseLevel}:${childLevel}:${x}:${y}`,
      cx: (x + 0.5) / scale - width * 0.5 + wrapOffsetX,
      cz: (y + 0.5) / scale - rows * 0.5,
      top: worldTopLut[baseLevel][elevation],
    };
  }

  const pickPush = { x: 0, y: 0 };
  const invXZ = { x: 0, y: 0 };
  function invertPush(rx, rz, cid) {
    partingField.sample(rx, rz, cid, pickPush);
    const wx = rx - pickPush.x;
    const wz = rz - pickPush.y;
    partingField.sample(wx, wz, cid, pickPush);
    invXZ.x = rx - pickPush.x;
    invXZ.y = rz - pickPush.y;
  }

  function pickRay(origin, direction, selCountryId, activePlateLiftCells) {
    if (currentLevel < 0) return null;
    const { level, scale: baseScale, maxTop } = levelInfos[currentLevel];
    const tops = worldTopLut[level];
    const invBaseScale = 1 / baseScale;
    const effectiveScale = 1 << Math.min(MAX_LEVEL, level + QUAD_MAX_DEPTH[level]);

    const yTop = (maxTop + 4.5) * invBaseScale;
    const sTop = (yTop - origin.y) / direction.y;
    const sBottom = -origin.y / direction.y;
    const horizontal = Math.hypot(direction.x, direction.z) * Math.abs(sBottom - sTop);
    const steps = Math.min(400, Math.ceil(horizontal * effectiveScale * 1.8) + 2);
    const ds = (sBottom - sTop) / steps;

    const ox = origin.x, oy = origin.y, oz = origin.z;
    const dx = direction.x, dy = direction.y, dz = direction.z;
    const pushPrevId = partingField.prevId;
    const pushCurrId = partingField.currId;
    const hasPrev = partingField.weightPrev > 0.004;
    const hasCurr = partingField.weightCurr > 0.004;
    const hasPush = hasPrev || hasCurr;

    if (selCountryId > 0) {
      const liftWorld = activePlateLiftCells(selCountryId) * invBaseScale;
      const selMoves = (hasPrev && selCountryId !== pushPrevId) || (hasCurr && selCountryId !== pushCurrId);
      for (let i = 0; i <= steps; i++) {
        const s = sTop + ds * i;
        let rx = ox + dx * s;
        const ry = oy + dy * s;
        let rz = oz + dz * s;
        if (selMoves) {
          invertPush(rx, rz, selCountryId);
          rx = invXZ.x;
          rz = invXZ.y;
        }
        if (resolveQuadAt(level, rx, rz)) {
          const hitData = levelData[quadHit.lvl];
          if (readFocusId(quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.idx) === selCountryId && ry <= tops[hitData[quadHit.idx + 1]] + liftWorld) {
            return buildCell(level, quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.wrapOffsetX);
          }
        }
      }
      return null;
    }

    const focusCid = shared.uFocusCountry.value;
    const focusAmt = shared.uFocusAmt.value;
    const otherCompressVal = focusCid > 0 && focusAmt > 0.002
      ? 1 - (1 - (0.76 - 0.10 * shared.uLockedAmt.value)) * focusAmt
      : 1;
    const focusLiftWorld = focusCid > 0 ? activePlateLiftCells(focusCid) * invBaseScale : 0;

    if (!hasPush) {
      for (let i = 0; i <= steps; i++) {
        const s = sTop + ds * i;
        const rx = ox + dx * s;
        const ry = oy + dy * s;
        const rz = oz + dz * s;
        if (resolveQuadAt(level, rx, rz)) {
          const hitData = levelData[quadHit.lvl];
          const cid = readFocusId(quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.idx);
          const liftWorld = cid === focusCid ? focusLiftWorld : 0;
          const comp = focusCid > 0 && cid !== focusCid ? otherCompressVal : 1;
          if (ry <= tops[hitData[quadHit.idx + 1]] * comp + liftWorld) {
            return buildCell(level, quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.wrapOffsetX);
          }
        }
      }
      return null;
    }

    const currMoves = hasPrev && pushCurrId > 0 && pushCurrId !== pushPrevId;
    const prevAlive = hasPrev && pushPrevId > 0 && pushPrevId !== pushCurrId;

    for (let i = 0; i <= steps; i++) {
      const s = sTop + ds * i;
      const rx = ox + dx * s;
      const ry = oy + dy * s;
      const rz = oz + dz * s;

      if (pushCurrId > 0) {
        let fx = rx;
        let fz = rz;
        if (currMoves) {
          invertPush(rx, rz, pushCurrId);
          fx = invXZ.x;
          fz = invXZ.y;
        }
        if (resolveQuadAt(level, fx, fz)) {
          const hitData = levelData[quadHit.lvl];
          const cid = readFocusId(quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.idx);
          if (cid === pushCurrId) {
            const liftWorld = cid === focusCid ? focusLiftWorld : 0;
            const comp = focusCid > 0 && cid !== focusCid ? otherCompressVal : 1;
            if (ry <= tops[hitData[quadHit.idx + 1]] * comp + liftWorld) {
              return buildCell(level, quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.wrapOffsetX);
            }
          }
        }
      }

      invertPush(rx, rz, 0);
      if (resolveQuadAt(level, invXZ.x, invXZ.y)) {
        const hitData = levelData[quadHit.lvl];
        const cid = readFocusId(quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.idx);
        if (cid !== pushCurrId && (!prevAlive || cid !== pushPrevId)) {
          const liftWorld = cid === focusCid ? focusLiftWorld : 0;
          const comp = focusCid > 0 && cid !== focusCid ? otherCompressVal : 1;
          if (ry <= tops[hitData[quadHit.idx + 1]] * comp + liftWorld) {
            return buildCell(level, quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.wrapOffsetX);
          }
        }
      }

      if (prevAlive) {
        invertPush(rx, rz, pushPrevId);
        if (resolveQuadAt(level, invXZ.x, invXZ.y)) {
          const hitData = levelData[quadHit.lvl];
          if (readFocusId(quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.idx) === pushPrevId) {
            const liftWorld = pushPrevId === focusCid ? focusLiftWorld : 0;
            const comp = focusCid > 0 && pushPrevId !== focusCid ? otherCompressVal : 1;
            if (ry <= tops[hitData[quadHit.idx + 1]] * comp + liftWorld) {
              return buildCell(level, quadHit.lvl, quadHit.gx, quadHit.gy, quadHit.wrapOffsetX);
            }
          }
        }
      }
    }
    return null;
  }

  function prewarm(renderer, camera) {
    const samples = [levelInfos[0].slots[0], levelInfos[2].slots[0]];
    const prev = samples.map(s => ({ vis: s.mesh.visible, count: s.geometry.instanceCount }));
    samples.forEach(s => {
      s.mesh.visible = true;
      if (s.geometry.instanceCount === 0) s.geometry.instanceCount = 1;
    });
    renderer.compile(scene, camera);
    samples.forEach((s, i) => {
      s.mesh.visible = prev[i].vis;
      s.geometry.instanceCount = prev[i].count;
    });
  }

  function refreshAllLevels() {
    // Immediately re-tint static Level 0 geometry (shared across wrapped twin meshes)
    const info0 = levelInfos[0];
    fillGeometry(
      info0.slots[0].geometry,
      0,
      false,
      0,
      levels[0].width,
      0,
      levels[0].height,
      info0.slots[0].capacity,
    );

    // Invalidate cached rects on dynamic levels 1..4 and immediately refill active zoomed level
    for (let lvl = 1; lvl < levelInfos.length; lvl++) {
      const info = levelInfos[lvl];
      if (lvl === currentLevel && info.rect) {
        refillLevel(info, info.rect);
      } else {
        info.rect = null;
      }
    }
  }

  function setEthnoState(next, refresh = true) {
    ethnoState = {
      ...ethnoState,
      ...next,
    };
    const activeLayer = ethnoState.enabled && ethnoState.layer ? ethnoState.layer : null;
    shared.uEthnoMode.value = activeLayer ? 1 : 0;
    partingField.setEthnoLayer(activeLayer);
    if (refresh) refreshAllLevels();
  }

  function bindLanguageAreaPresence(areaLayer, areaIndex) {
    if (!areaLayer || !areaIndex || areaIndex.presenceReady) return;
    const scanLvl = Math.min(2, MAX_LEVEL, areaLayer.maxLevel);
    scanCountryAreaPresence(areaIndex, levelData[scanLvl], levelW[scanLvl], levelH[scanLvl], areaLayer, scanLvl);
  }

  function setLanguagesState(next) {
    languagesState = {
      ...languagesState,
      ...next,
    };
    if (languagesState.areaLayer && languagesState.areaIndex && !languagesState.areaIndex.presenceReady) {
      bindLanguageAreaPresence(languagesState.areaLayer, languagesState.areaIndex);
    }
    if (languagesState.enabled && languagesState.dataset) {
      const { colorLutLin, matchLut, hasFilter } = buildCountryLanguageRenderLuts(
        languagesState.dataset,
        languagesState.colorMode,
        languagesState.filter,
        MAX_COUNTRIES,
      );
      languagesState.colorLutLin = colorLutLin;
      languagesState.matchLut = matchLut;
      languagesState.hasFilter = hasFilter;
      languagesState.areaFilterLuts =
        languagesState.areaLayer && languagesState.areaIndex
          ? buildLanguageAreaFilterLuts(
            languagesState.dataset,
            languagesState.areaIndex,
            languagesState.filter,
            MAX_COUNTRIES,
          )
          : null;
    } else {
      languagesState.colorLutLin = null;
      languagesState.matchLut = null;
      languagesState.hasFilter = false;
      languagesState.areaFilterLuts = null;
    }
    refreshAllLevels();
  }

  return {
    update,
    shiftHorizontal,
    pickRay,
    prewarm,
    setEthnoState,
    setLanguagesState,
    bindLanguageAreaPresence,
    setGenomeMorph,
    checkLandAt,
    sampleSurfaceAt,
    countriesById,
    updatePush: partingField.update,
    samplePush: partingField.sample,
    isEnclave: cid => enclaveHost.has(cid),
    get scale() { return currentLevel >= 0 ? levelInfos[currentLevel].scale : 1; },
    get currentLevel() { return currentLevel >= 0 ? currentLevel : 0; },
    get appearTime() { return levelInfos[0].material.userData.local.uAppear.value; },
  };
}
