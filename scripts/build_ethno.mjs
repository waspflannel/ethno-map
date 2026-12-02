/**
 * Pure-Node global Ethno-Map ETL & Multi-Resolution Voxel Pyramid Builder (2026 Data Stack).
 *
 * Acquires, normalizes (WGS84 -> Web Mercator voxel grid), enriches, and rasterizes:
 *   1. ETH Zurich GeoEPR 2023 Beta Political Ethnicity (EPSG:4326, latest period per group)
 *   2. IMB pgOrgPolygonsStaging (2026, 12,386 global people-group polygons via ArcGIS GeoJSON)
 *      + Glottolog v5.4 (Nov 2026) taxonomy & AES
 *   3. Native Land Digital Indigenous Territories (offline build-time GeoJSON snapshot)
 *      with multi-nation overlap preservation & non-official boundary disclaimer
 *   4. Glottography `asher2007world` Traditional / Contact Era + Glottolog v5.4
 *
 * Output:
 *   public/ethno/{geoepr,imb2026,native_land,contact}/{0..3}.png
 *   public/ethno/{geoepr,imb2026,native_land,contact}.json
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'world.json'), 'utf8'));
const { width: BASE_W, rows: BASE_H, bounds } = WORLD_CFG;
const { west, east, north, south } = bounds;

// Level 3 (2560x2048, ~15 km at equator / ~9 km mid-latitudes) matches regional/global
// ethnographic cartographic precision. Level 4 terrain voxels sample cleanly from Level 3.
const ETHNO_MAX_LEVEL = 3;
const W3 = BASE_W * (1 << ETHNO_MAX_LEVEL);
const H3 = BASE_H * (1 << ETHNO_MAX_LEVEL);

const CACHE_DIR = '/tmp/ethno-raw';
fs.mkdirSync(CACHE_DIR, { recursive: true });

const IMB_FEATURE_URL =
  'https://services2.arcgis.com/S4ydGgujXcif36k3/arcgis/rest/services/pgOrgPolygonsStaging/FeatureServer/0';

const SOURCES = {
  glottologLanguages: {
    file: 'glottolog_v5.4_languages.csv',
    url: 'https://raw.githubusercontent.com/glottolog/glottolog-cldf/v5.4/cldf/languages.csv',
  },
  glottologValues: {
    file: 'glottolog_v5.4_values.csv',
    url: 'https://raw.githubusercontent.com/glottolog/glottolog-cldf/v5.4/cldf/values.csv',
  },
  geoepr2023: {
    file: 'geoepr_2023.geojson',
    url: 'https://icr.ethz.ch/data/epr/geoepr/GeoEPR-2023.geojson',
  },
  nativeLand: {
    file: 'native_land_territories.geojson',
    url: 'https://native-land.ca/api/polygons/geojson/territories',
  },
  tradFeatures: {
    file: 'trad_features.geojson',
    url: 'https://raw.githubusercontent.com/Glottography/asher2007world/main/cldf/traditional/features.geojson',
  },
  tradLanguages: {
    file: 'trad_languages.csv',
    url: 'https://raw.githubusercontent.com/Glottography/asher2007world/main/cldf/traditional/languages.csv',
  },
};

// ---------- Pure-Node PNG codec ----------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function writeRgbPng(filePath, w, h, rgb) {
  const stride = w * 3;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const rowOut = y * (stride + 1);
    const rowIn = y * stride;
    raw[rowOut] = 1; // Sub filter compresses flat polygon regions tightly
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? rgb[rowIn + x - 3] : 0;
      raw[rowOut + 1 + x] = (rgb[rowIn + x] - a) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const compressed = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(filePath, Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]));
}

function decodeRgbPng(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8;
  let w = 0, h = 0, colorType = 2;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ch = colorType === 6 ? 4 : 3;
  const stride = w * ch;
  const out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + x];
      const a = x >= ch ? out[rowOut + x - ch] : 0;
      const b = y > 0 ? out[rowOut - stride + x] : 0;
      const c = (x >= ch && y > 0) ? out[rowOut - stride + x - ch] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
        recon = (val + pr) & 0xff;
      }
      out[rowOut + x] = recon;
    }
  }
  return { width: w, height: h, channels: ch, data: out };
}

// ---------- RFC-4180 CSV parser ----------
function parseCsv(text) {
  let clean = text;
  if (clean.charCodeAt(0) === 0xfeff) clean = clean.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length === 0) return [];
  const header = rows[0].map(h => h.trim());
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const obj = {};
    for (let j = 0; j < header.length; j++) obj[header[j]] = r[j] ?? '';
    out.push(obj);
  }
  return out;
}

// ---------- Web Mercator projection & polygon scanline rasterizer ----------
const DEG2RAD = Math.PI / 180;
const mercY = lat => {
  const clamped = Math.max(-85, Math.min(85, lat));
  return (1 - Math.asinh(Math.tan(clamped * DEG2RAD)) / Math.PI) * 0.5;
};
const MERC_NORTH = mercY(north);
const MERC_SOUTH = mercY(south);
const MERC_SPAN = MERC_SOUTH - MERC_NORTH;
const lonToPx = (lon, w) => ((lon - west) * w) / (east - west);
const latToPy = (lat, h) => ((mercY(lat) - MERC_NORTH) / MERC_SPAN) * h;

function estimateGeomAreaAndCenter(geom) {
  if (!geom || !geom.coordinates) return { area: 0.0001, lon: 0, lat: 0 };
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  let total = 0;
  let lonSum = 0;
  let latSum = 0;
  let pts = 0;
  for (const rings of polys) {
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      if (!ring || ring.length < 3) continue;
      let a = 0;
      let rLat = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        a += (ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]);
        rLat += ring[i][1];
        if (r === 0) {
          lonSum += ring[i][0];
          latSum += ring[i][1];
          pts++;
        }
      }
      const cosLat = Math.max(0.15, Math.cos((rLat / ring.length) * DEG2RAD));
      const area = Math.abs(a) * 0.5 * cosLat;
      total += r === 0 ? area : -area;
    }
  }
  return {
    area: Math.max(0.0001, total),
    lon: pts > 0 ? lonSum / pts : 0,
    lat: pts > 0 ? latSum / pts : 0,
  };
}

function rasterizePolygonRings(ringsPx, w, h, onRowSpan) {
  let minY = h, maxY = -1, minX = w, maxX = -1;
  for (const ring of ringsPx) {
    for (let i = 0; i < ring.length; i++) {
      const x = ring[i][0];
      const y = ring[i][1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0 || minX >= w || maxY < 0 || minY >= h) return;
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(h - 1, Math.ceil(maxY));
  const xs = [];
  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5;
    xs.length = 0;
    for (const ring of ringsPx) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const x0 = ring[j][0], y0 = ring[j][1];
        const x1 = ring[i][0], y1 = ring[i][1];
        if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) {
          xs.push(x0 + ((sy - y0) * (x1 - x0)) / (y1 - y0));
        }
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil(xs[k] - 0.5));
      const x1 = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
      if (x1 >= x0) onRowSpan(y, x0, x1);
    }
  }
}

// ---------- Deterministic dusk-cartographic color palette ----------
function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(1, s));
  l = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = v => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const FAMILY_HSL_PRESETS = {
  'Indo-European': [28, 0.68, 0.56],
  'Sino-Tibetan': [4, 0.66, 0.56],
  'Atlantic-Congo': [152, 0.58, 0.48],
  'Afro-Asiatic': [44, 0.70, 0.55],
  'Austronesian': [192, 0.64, 0.51],
  'Turkic': [74, 0.56, 0.50],
  'Uralic': [224, 0.62, 0.60],
  'Dravidian': [332, 0.62, 0.56],
  'Austroasiatic': [112, 0.52, 0.51],
  'Tai-Kadai': [168, 0.62, 0.50],
  'Japonic': [348, 0.68, 0.62],
  'Koreanic': [242, 0.58, 0.61],
  'Mongolic-Khitan': [16, 0.64, 0.52],
  'Tungusic': [140, 0.46, 0.49],
  'Nilo-Saharan': [290, 0.54, 0.58],
  'Nilotic': [284, 0.56, 0.57],
  'Central Sudanic': [304, 0.52, 0.55],
  'Mande': [174, 0.56, 0.48],
  'Khoe-Kwadi': [38, 0.58, 0.54],
  'Quechuan': [36, 0.74, 0.56],
  'Tupian': [146, 0.62, 0.48],
  'Arawakan': [182, 0.60, 0.49],
  'Cariban': [88, 0.56, 0.50],
  'Uto-Aztecan': [14, 0.68, 0.55],
  'Mayan': [124, 0.58, 0.49],
  'Otomanguean': [316, 0.58, 0.56],
  'Algic': [164, 0.56, 0.48],
  'Athabaskan-Eyak-Tlingit': [212, 0.58, 0.56],
  'Siouan': [26, 0.66, 0.54],
  'Iroquoian': [340, 0.60, 0.56],
  'Eskimo-Aleut': [204, 0.62, 0.62],
  'Pama-Nyungan': [20, 0.68, 0.54],
  'Nuclear Trans New Guinea': [354, 0.62, 0.56],
  'Sepik': [268, 0.56, 0.58],
  'Kartvelian': [274, 0.60, 0.60],
  'Nakh-Daghestanian': [256, 0.56, 0.58],
  'Abkhaz-Adyge': [296, 0.56, 0.58],
  'Chukotko-Kamchatkan': [198, 0.54, 0.56],
  'Language Isolate': [268, 0.48, 0.64],
  // Macro-region presets for Native Land Digital
  'North America': [26, 0.66, 0.54],
  'South America': [146, 0.58, 0.49],
  'Australia & Oceania': [348, 0.64, 0.56],
  'Europe & Arctic': [214, 0.60, 0.58],
  'Asia': [46, 0.66, 0.54],
  'Africa': [168, 0.58, 0.49],
};

function getFamilyHsl(familyName) {
  if (FAMILY_HSL_PRESETS[familyName]) return FAMILY_HSL_PRESETS[familyName];
  const h = hashStr(familyName || 'Unknown');
  const hue = (h * 137.508) % 360;
  const sat = 0.50 + ((h >>> 8) % 20) * 0.01;
  const light = 0.48 + ((h >>> 16) % 14) * 0.01;
  return [hue, sat, light];
}

function getGroupColorInFamily(familyHsl, key, hueSpread = 28) {
  const h = hashStr(key);
  const dh = (((h & 0xff) / 255) - 0.5) * hueSpread;
  const ds = ((((h >>> 8) & 0xff) / 255) - 0.5) * 0.14;
  const dl = ((((h >>> 16) & 0xff) / 255) - 0.5) * 0.16;
  return hslToHex(
    familyHsl[0] + dh,
    Math.max(0.36, Math.min(0.82, familyHsl[1] + ds)),
    Math.max(0.38, Math.min(0.68, familyHsl[2] + dl)),
  );
}

// ---------- Download helpers ----------
async function ensureCached({ file, url }) {
  const dest = path.join(CACHE_DIR, file);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) return dest;
  console.log(`Downloading ${url}...`);
  const res = await fetch(url, { headers: { 'User-Agent': 'VoxelEthnoAtlas/2.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return dest;
}

async function ensureImbPolygonsCached() {
  const dest = path.join(CACHE_DIR, 'imb_2026_polygons.geojson');
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1_000_000) return dest;

  console.log('Downloading IMB pgOrgPolygonsStaging (2026) via ArcGIS FeatureServer GeoJSON...');
  const countRes = await (await fetch(`${IMB_FEATURE_URL}/query?where=1%3D1&returnCountOnly=true&f=json`)).json();
  const total = countRes.count || 0;
  if (!total) throw new Error('IMB FeatureServer returned 0 features');

  const outFields = [
    'PGID', 'Name', 'DisplayName', 'CountryName', 'UNm49RegionName', 'UNm49SubRegionName',
    'imbAffinityName', 'ROP3Code', 'Indigenous', 'Population',
    'LanguageCode', 'LanguageName', 'LanguageFamily', 'Lat', 'Long', 'SHAPE__Area',
  ].join(',');

  const pageSize = 2000;
  const offsets = [];
  for (let off = 0; off < total; off += pageSize) offsets.push(off);

  // Fetch in controlled concurrency (3 at a time) so ArcGIS responds fast & cleanly
  const allFeatures = [];
  for (let i = 0; i < offsets.length; i += 3) {
    const batch = offsets.slice(i, i + 3);
    const results = await Promise.all(batch.map(async off => {
      const q = `${IMB_FEATURE_URL}/query?where=1%3D1&outFields=${outFields}&resultOffset=${off}&resultRecordCount=${pageSize}&maxAllowableOffset=0.04&geometryPrecision=3&f=geojson`;
      const res = await fetch(q, { headers: { 'User-Agent': 'VoxelEthnoAtlas/2.0' } });
      if (!res.ok) throw new Error(`IMB page offset=${off} HTTP ${res.status}`);
      const fc = await res.json();
      console.log(`  IMB page offset=${off}: ${(fc.features || []).length} polygons`);
      return fc.features || [];
    }));
    for (const feats of results) allFeatures.push(...feats);
  }

  fs.writeFileSync(dest, JSON.stringify({ type: 'FeatureCollection', features: allFeatures }));
  const mb = (fs.statSync(dest).size / 1024 / 1024).toFixed(1);
  console.log(`  Cached ${allFeatures.length} IMB 2026 polygons (${mb} MB).`);
  return dest;
}

// ---------- Pack & Downsample Cell Signatures ----------
function encodeSignatureRgb(sigId, overlapCount, rgbOut, pixOffset) {
  rgbOut[pixOffset] = (sigId >>> 8) & 0xff;
  rgbOut[pixOffset + 1] = sigId & 0xff;
  rgbOut[pixOffset + 2] = ((sigId >>> 16) & 0x0f) | (Math.min(15, overlapCount) << 4);
}

function decodeSignatureRgb(rgb, pixOffset) {
  const r = rgb[pixOffset];
  const g = rgb[pixOffset + 1];
  const b = rgb[pixOffset + 2];
  return ((b & 0x0f) << 16) | (r << 8) | g;
}

function downsampleEthno(srcRgb, w, h) {
  const pw = w >> 1;
  const ph = h >> 1;
  const out = new Uint8Array(pw * ph * 3);
  for (let y = 0; y < ph; y++) {
    const sy0 = (y << 1) * w;
    const sy1 = sy0 + w;
    const rowOut = y * pw;
    for (let x = 0; x < pw; x++) {
      const sx = x << 1;
      const p0 = (sy0 + sx) * 3;
      const p1 = (sy0 + sx + 1) * 3;
      const p2 = (sy1 + sx) * 3;
      const p3 = (sy1 + sx + 1) * 3;

      const s0 = decodeSignatureRgb(srcRgb, p0);
      const s1 = decodeSignatureRgb(srcRgb, p1);
      const s2 = decodeSignatureRgb(srcRgb, p2);
      const s3 = decodeSignatureRgb(srcRgb, p3);

      const sigs = [s0, s1, s2, s3];
      const offs = [p0, p1, p2, p3];
      let bestSig = 0;
      let bestOff = p0;
      let bestCnt = 0;
      for (let k = 0; k < 4; k++) {
        const s = sigs[k];
        if (s === 0) continue;
        let cnt = 1;
        for (let m = k + 1; m < 4; m++) if (sigs[m] === s) cnt++;
        if (cnt > bestCnt) {
          bestCnt = cnt;
          bestSig = s;
          bestOff = offs[k];
        }
      }

      const o = (rowOut + x) * 3;
      if (bestSig > 0) {
        out[o] = srcRgb[bestOff];
        out[o + 1] = srcRgb[bestOff + 1];
        out[o + 2] = srcRgb[bestOff + 2];
      }
    }
  }
  return out;
}

/**
 * Rasterize prepared group records with geometries onto the W3xH3 land mask,
 * tracking ALL overlapping groups per pixel.
 * Draw order is ascending by `sortKey` (lower sortKey wins g1 / top display color).
 */
function buildLayerPyramid(layerId, metaInfo, families, groups, featuresByGroupId, landMask3, customSortKey = null) {
  const t0 = performance.now();
  const N = W3 * H3;
  const g1 = new Uint16Array(N);
  const g2 = new Uint16Array(N);
  const g3 = new Uint16Array(N);
  const extraOverlaps = new Map();

  const drawList = [];
  for (const [gid, feats] of featuresByGroupId) {
    let totalArea = 0;
    for (const f of feats) totalArea += estimateGeomAreaAndCenter(f.geometry).area;
    const g = groups[gid - 1];
    g.areaDeg2 = totalArea;
    const sortKey = customSortKey ? customSortKey(g, totalArea) : totalArea;
    for (const f of feats) {
      drawList.push({ gid, geom: f.geometry, sortKey });
    }
  }
  drawList.sort((a, b) => a.sortKey - b.sortKey);

  const voxelCounts = new Int32Array(groups.length + 1);
  const sumX = new Float64Array(groups.length + 1);
  const sumZ = new Float64Array(groups.length + 1);
  const scale3 = 1 << ETHNO_MAX_LEVEL;

  for (let d = 0; d < drawList.length; d++) {
    const { gid, geom } = drawList[d];
    if (!geom || !geom.coordinates) continue;
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (let p = 0; p < polys.length; p++) {
      const rings = polys[p];
      const pxRings = rings.map(ring => ring.map(([lon, lat]) => [lonToPx(lon, W3), latToPy(lat, H3)]));
      rasterizePolygonRings(pxRings, W3, H3, (y, x0, x1) => {
        const rowOff = y * W3;
        const wz = (y + 0.5) / scale3 - BASE_H * 0.5;
        for (let x = x0; x <= x1; x++) {
          const idx = rowOff + x;
          if (!landMask3[idx]) continue;
          const cur1 = g1[idx];
          if (cur1 === 0) {
            g1[idx] = gid;
          } else if (cur1 === gid) {
            continue;
          } else {
            const cur2 = g2[idx];
            if (cur2 === 0) {
              g2[idx] = gid;
            } else if (cur2 === gid) {
              continue;
            } else {
              const cur3 = g3[idx];
              if (cur3 === 0) {
                g3[idx] = gid;
              } else if (cur3 === gid) {
                continue;
              } else {
                let arr = extraOverlaps.get(idx);
                if (!arr) { arr = [gid]; extraOverlaps.set(idx, arr); }
                else if (arr.length < 10 && !arr.includes(gid)) arr.push(gid);
                else continue;
              }
            }
          }
          voxelCounts[gid]++;
          sumX[gid] += (x + 0.5) / scale3 - BASE_W * 0.5;
          sumZ[gid] += wz;
        }
      });
    }
  }

  // Deduplicate cell signatures into 20-bit sigId + 4-bit overlap count
  const groupCount = groups.length;
  const comboMap = new Map();
  const combos = [];
  const rgb3 = new Uint8Array(N * 3);

  for (let i = 0; i < N; i++) {
    const a = g1[i];
    if (a === 0) continue;
    const b = g2[i];
    if (b === 0) {
      encodeSignatureRgb(a, 1, rgb3, i * 3);
      continue;
    }
    const c = g3[i];
    const ex = extraOverlaps.get(i);
    let key;
    let list;
    if (c === 0) {
      key = `${a},${b}`;
      list = [a, b];
    } else if (!ex) {
      key = `${a},${b},${c}`;
      list = [a, b, c];
    } else {
      list = [a, b, c, ...ex];
      key = list.join(',');
    }
    let sigId = comboMap.get(key);
    if (!sigId) {
      combos.push(list);
      sigId = groupCount + combos.length;
      comboMap.set(key, sigId);
    }
    encodeSignatureRgb(sigId, list.length, rgb3, i * 3);
  }

  const layerDir = path.join(ROOT, 'public', 'ethno', layerId);
  fs.mkdirSync(layerDir, { recursive: true });
  let cur = rgb3;
  let cw = W3, ch = H3;
  for (let level = ETHNO_MAX_LEVEL; level >= 0; level--) {
    const outPng = path.join(layerDir, `${level}.png`);
    writeRgbPng(outPng, cw, ch, cur);
    const kb = (fs.statSync(outPng).size / 1024).toFixed(0);
    console.log(`  [${layerId}] level ${level} (${cw}x${ch}) -> ${kb} KB`);
    if (level > 0) {
      cur = downsampleEthno(cur, cw, ch);
      cw >>= 1;
      ch >>= 1;
    }
  }

  const familyVoxels = new Int32Array(families.length);
  const familyGroupActive = new Int32Array(families.length);
  let popEnrichedCount = 0;
  const compactGroups = groups.map((g, idx) => {
    const gid = idx + 1;
    const cnt = voxelCounts[gid];
    const cx = cnt > 0 ? Math.round((sumX[gid] / cnt) * 100) / 100 : g.fallbackCx;
    const cz = cnt > 0 ? Math.round((sumZ[gid] / cnt) * 100) / 100 : g.fallbackCz;
    if (cnt > 0) {
      familyVoxels[g.familyIdx] += cnt;
      familyGroupActive[g.familyIdx]++;
      if (g.population > 0) popEnrichedCount++;
    }
    // Compact tuple (13 fields):
    // [0:name, 1:code, 2:familyIdx, 3:iso3, 4:aesIdx, 5:macroarea, 6:colorHex,
    //  7:voxels, 8:cx, 9:cz, 10:detail, 11:population, 12:popSource]
    return [
      g.name,
      g.code,
      g.familyIdx,
      g.iso3,
      g.aesIdx,
      g.macroarea,
      g.color,
      cnt,
      cx,
      cz,
      g.detail,
      g.population || 0,
      g.popSource || '',
    ];
  });

  const familiesOut = families.map((f, i) => ({
    name: f.name,
    code: f.code,
    color: f.color,
    groups: familyGroupActive[i],
    voxels: familyVoxels[i],
  }));

  const payload = {
    meta: {
      ...metaInfo,
      maxLevel: ETHNO_MAX_LEVEL,
      groupCount,
      activeGroupCount: compactGroups.filter(g => g[7] > 0).length,
      popEnrichedCount,
      familyCount: familiesOut.filter(f => f.voxels > 0).length,
      comboCount: combos.length,
    },
    families: familiesOut,
    groups: compactGroups,
    combos,
  };

  const jsonPath = path.join(ROOT, 'public', 'ethno', `${layerId}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(payload));
  const jsonKb = (fs.statSync(jsonPath).size / 1024).toFixed(1);
  console.log(
    `  [${layerId}] wrote ${jsonPath} (${jsonKb} KB | ${payload.meta.activeGroupCount} active groups | ${popEnrichedCount} with 2026 pop | ${combos.length} overlap combos) in ${((performance.now() - t0) / 1000).toFixed(1)}s`,
  );
}

// ---------- Load Glottolog v5.4 (Nov 2026) Taxonomy & AES Endangerment ----------
function loadGlottolog(langPath, valPath) {
  console.log('Indexing Glottolog v5.4 (Nov 2026) CLDF taxonomy & AES endangerment...');
  const langRows = parseCsv(fs.readFileSync(langPath, 'utf8'));
  const byId = new Map();
  const byIso3 = new Map();

  for (const r of langRows) {
    const entry = {
      id: r.ID,
      name: r.Name,
      macroarea: r.Macroarea || '',
      lat: parseFloat(r.Latitude),
      lon: parseFloat(r.Longitude),
      iso3: (r.ISO639P3code || r.Closest_ISO369P3code || '').toLowerCase(),
      level: r.Level || '',
      familyId: r.Family_ID || '',
      isIsolate: r.Is_Isolate === 'true',
      aes: 0,
      classification: '',
    };
    byId.set(r.ID, entry);

    if (entry.iso3) {
      const prev = byIso3.get(entry.iso3);
      // Prefer canonical language-level entries over dialects or sub-families
      if (!prev || (entry.level === 'language' && prev.level !== 'language')) {
        byIso3.set(entry.iso3, entry);
      }
    }
  }

  const valText = fs.readFileSync(valPath, 'utf8');
  const lines = valText.split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const c1 = line.indexOf(',');
    if (c1 < 0) continue;
    const c2 = line.indexOf(',', c1 + 1);
    if (c2 < 0) continue;
    const c3 = line.indexOf(',', c2 + 1);
    if (c3 < 0) continue;
    const param = line.slice(c2 + 1, c3);
    if (param !== 'aes' && param !== 'classification') continue;
    const langId = line.slice(c1 + 1, c2);
    const entry = byId.get(langId);
    if (!entry) continue;
    const c4 = line.indexOf(',', c3 + 1);
    const val = c4 >= 0 ? line.slice(c3 + 1, c4) : line.slice(c3 + 1);
    if (param === 'aes') {
      const n = parseInt(val, 10);
      if (n >= 1 && n <= 6) entry.aes = n;
    } else if (param === 'classification') {
      entry.classification = val;
    }
  }

  function branchPathFor(entry) {
    if (!entry || !entry.classification) return '';
    const ids = entry.classification.split('/').filter(Boolean).slice(0, 3);
    return ids.map(id => byId.get(id)?.name || id).join(' › ');
  }

  function familyFor(entry) {
    if (!entry) return { name: '', code: '' };
    if (entry.familyId) {
      const fam = byId.get(entry.familyId);
      return { name: fam ? fam.name : entry.familyId, code: entry.familyId };
    }
    if (entry.level === 'family') return { name: entry.name, code: entry.id };
    if (entry.isIsolate) return { name: 'Language Isolate', code: '' };
    return { name: '', code: '' };
  }

  console.log(`  Indexed ${byId.size.toLocaleString()} Glottolog v5.4 entries (${byIso3.size.toLocaleString()} ISO 639-3 codes).`);
  return { byId, byIso3, branchPathFor, familyFor };
}

// ---------- Build Layer 1: ETH Zurich GeoEPR 2023 Beta Political Ethnicity ----------
function processGeoEprLayer({ featuresPath, landMask3 }) {
  console.log('\nProcessing ETH Zurich GeoEPR 2023 Beta (Primary Political Ethnicity)...');
  const fc = JSON.parse(fs.readFileSync(featuresPath, 'utf8'));

  // Filter strictly to each group's latest geographic period (prevent stacking 1946..2023 periods)
  const latestByGroup = new Map();
  for (const f of fc.features) {
    const p = f.properties || {};
    const key = p.gwgroupid || `${p.gwid}:${p.group}`;
    const prev = latestByGroup.get(key);
    if (!prev || (p.to || 0) > (prev.properties.to || 0)) {
      latestByGroup.set(key, f);
    }
  }
  const activeFeatures = [...latestByGroup.values()].filter(f => (f.properties?.to || 0) >= 2020);
  console.log(`  Filtered ${fc.features.length} historical rows -> ${activeFeatures.length} latest-period political groups.`);

  const SETTLEMENT_COLORS = {
    'Regionally based': [26, 0.72, 0.56],
    'Regional & urban': [192, 0.66, 0.52],
    'Statewide': [152, 0.56, 0.48],
    'Urban': [332, 0.66, 0.58],
    'Dispersed': [266, 0.60, 0.60],
    'Migrant': [46, 0.70, 0.56],
    'Aggregate': [214, 0.54, 0.56],
  };

  const familyIndex = new Map();
  const families = [];
  function ensureType(typeName) {
    const key = typeName || 'Regionally based';
    let idx = familyIndex.get(key);
    if (idx === undefined) {
      idx = families.length;
      const hsl = SETTLEMENT_COLORS[key] || getFamilyHsl(key);
      families.push({
        name: key,
        code: key.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        hsl,
        color: hslToHex(hsl[0], hsl[1], hsl[2]),
      });
      familyIndex.set(key, idx);
    }
    return idx;
  }

  const stateSlot = new Map();
  const groups = [];
  const featuresByGroupId = new Map();
  activeFeatures.sort((a, b) => (a.properties.gwid - b.properties.gwid) || (a.properties.sqkm - b.properties.sqkm));

  for (const f of activeFeatures) {
    const p = f.properties || {};
    const familyIdx = ensureType(p.type);
    const slot = stateSlot.get(p.gwid) || 0;
    stateSlot.set(p.gwid, slot + 1);

    const stateBaseHue = (hashStr(String(p.statename || p.gwid)) * 137.508) % 360;
    const hue = (stateBaseHue + slot * 137.508) % 360;
    const sat = 0.56 + (slot % 3) * 0.08;
    const light = 0.48 + ((slot >> 1) % 3) * 0.06;
    const color = hslToHex(hue, sat, light);

    const gid = groups.length + 1;
    const period = p.from && p.to ? `${p.from}–${p.to}` : '2023';
    const sqkm = p.sqkm ? `${Math.round(p.sqkm).toLocaleString()} km²` : '';
    groups.push({
      name: p.group || 'Unnamed group',
      code: String(p.gwgroupid || gid),
      familyIdx,
      iso3: '',
      aesIdx: 0,
      macroarea: p.statename || '',
      color,
      fallbackCx: 0,
      fallbackCz: 0,
      detail: [p.statename, p.type, period, sqkm].filter(Boolean).join(' · '),
      population: 0,
      popSource: '',
    });
    featuresByGroupId.set(gid, [f]);
  }

  buildLayerPyramid(
    'geoepr',
    {
      id: 'geoepr',
      title: 'Political Ethnicity · GeoEPR 2023',
      source: 'ETH Zurich GeoEPR 2023 Beta',
      license: 'CC BY-NC-SA 4.0',
      citation: 'Wucherpfennig et al. / ETH Zurich ICR — GeoEPR 2023 Beta (latest period)',
      isPolitical: true,
    },
    families,
    groups,
    featuresByGroupId,
    landMask3,
  );
}

// ---------- Build Layer 2: IMB pgOrgPolygonsStaging (2026) Ethnolinguistic ----------
function processImb2026Layer({ featuresPath, glottolog, landMask3 }) {
  console.log('\nProcessing IMB pgOrgPolygonsStaging (2026) Ethnolinguistic layer...');
  const fc = JSON.parse(fs.readFileSync(featuresPath, 'utf8'));

  const familyIndex = new Map();
  const families = [];
  function ensureFamily(name, code) {
    const key = name || 'Unclassified';
    let idx = familyIndex.get(key);
    if (idx === undefined) {
      idx = families.length;
      const hsl = getFamilyHsl(key);
      families.push({
        name: key,
        code: code || '',
        hsl,
        color: hslToHex(hsl[0], hsl[1], hsl[2]),
      });
      familyIndex.set(key, idx);
    }
    return idx;
  }

  const groups = [];
  const featuresByGroupId = new Map();
  let glotMatches = 0;
  let skippedOverlays = 0;

  for (const f of fc.features || []) {
    if (!f.geometry) continue;
    const p = f.properties || {};
    const displayName = (p.DisplayName || p.Name || '').trim();
    if (!displayName) continue;

    // Exclude nationwide Sign Language & Diaspora bounding overlays so territorial homelands stay crisp
    const isDiaspora = (p.Indigenous || '').toLowerCase() === 'diaspora';
    const isSignLang = /sign language/i.test(p.LanguageName || '') || /\bdeaf\b/i.test(displayName);
    if (isDiaspora || isSignLang) {
      skippedOverlays++;
      continue;
    }

    const iso3 = (p.LanguageCode || '').trim().toLowerCase();
    const glot = iso3 ? glottolog.byIso3.get(iso3) : null;
    if (glot) glotMatches++;

    let famName = '';
    let famCode = '';
    if (glot) {
      const fam = glottolog.familyFor(glot);
      famName = fam.name;
      famCode = fam.code;
    }
    if (!famName) famName = (p.LanguageFamily || '').trim() || 'Unclassified';

    const familyIdx = ensureFamily(famName, famCode);
    const country = (p.CountryName || '').trim();

    let pop = 0;
    let popSource = '';
    if (p.Population && Number(p.Population) > 0) {
      pop = Math.round(Number(p.Population));
      popSource = 'IMB2026';
    }

    const branch = glot ? glottolog.branchPathFor(glot) : '';
    const langName = (p.LanguageName || glot?.name || '').trim();
    const detailParts = [];
    if (country) detailParts.push(country);
    if (langName && langName.toLowerCase() !== displayName.toLowerCase()) detailParts.push(langName);
    if (branch) detailParts.push(branch);
    else if (famName) detailParts.push(famName);

    const lat = Number(p.Lat);
    const lon = Number(p.Long);
    const fallbackCx = Number.isFinite(lon) ? Math.round((((lon - west) / (east - west)) * BASE_W - BASE_W * 0.5) * 100) / 100 : 0;
    const fallbackCz = Number.isFinite(lat) ? Math.round((((mercY(lat) - MERC_NORTH) / MERC_SPAN) * BASE_H - BASE_H * 0.5) * 100) / 100 : 0;

    const gid = groups.length + 1;
    const keyForColor = `${p.PGID || displayName}:${iso3 || famName}`;
    const color = getGroupColorInFamily(families[familyIdx].hsl, keyForColor, 32);

    groups.push({
      name: displayName,
      code: glot?.id || p.PGID || String(gid),
      familyIdx,
      iso3,
      aesIdx: glot?.aes || 0,
      macroarea: country || p.UNm49RegionName || '',
      color,
      fallbackCx,
      fallbackCz,
      detail: detailParts.join(' · '),
      population: pop,
      popSource,
      shapeAreaKm2: Math.max(10, Number(p.SHAPE__Area || 0) / 1e6),
    });
    featuresByGroupId.set(gid, [f]);
  }

  console.log(`  Kept ${groups.length.toLocaleString()} territorial groups (skipped ${skippedOverlays.toLocaleString()} diaspora/sign overlays); matched ${glotMatches.toLocaleString()} to Glottolog v5.4.`);

  // Sort draw priority by territorial population density DESC (negative density -> wins g1)
  // so majorities hold their national core while dense indigenous/regional homelands pop crisply.
  const imbSortKey = (g, areaDeg2) => {
    const areaKm2 = Math.max(25, g.shapeAreaKm2 || areaDeg2 * 10000);
    const density = Math.max(0.01, (g.population || 1000) / areaKm2);
    return -density;
  };

  buildLayerPyramid(
    'imb2026',
    {
      id: 'imb2026',
      title: 'Ethnolinguistic · 2026 (IMB)',
      source: 'IMB pgOrgPolygonsStaging (2026) + Glottolog v5.4',
      license: 'Non-Commercial Open Data · CC BY 4.0',
      citation: 'IMB peoplegroups.org (2026) · Glottolog v5.4 (Nov 2026)',
    },
    families,
    groups,
    featuresByGroupId,
    landMask3,
    imbSortKey,
  );
}

// ---------- Build Layer 3: Native Land Digital Indigenous Territories (Offline Snapshot) ----------
function classifyMacroRegion(lon, lat) {
  if (lon < -30) {
    return lat >= 12 ? 'North America' : 'South America';
  }
  if (lon >= 108 && lat <= 8) return 'Australia & Oceania';
  if (lon >= -25 && lon <= 52 && lat >= 36) return 'Europe & Arctic';
  if (lon >= -20 && lon <= 52 && lat < 36) return 'Africa';
  return 'Asia';
}

function processNativeLandLayer({ featuresPath, landMask3 }) {
  console.log('\nProcessing Native Land Digital Indigenous Territories (offline snapshot)...');
  const fc = JSON.parse(fs.readFileSync(featuresPath, 'utf8'));

  const familyIndex = new Map();
  const families = [];
  function ensureRegion(regionName) {
    let idx = familyIndex.get(regionName);
    if (idx === undefined) {
      idx = families.length;
      const hsl = getFamilyHsl(regionName);
      families.push({
        name: regionName,
        code: regionName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        hsl,
        color: hslToHex(hsl[0], hsl[1], hsl[2]),
      });
      familyIndex.set(regionName, idx);
    }
    return idx;
  }

  const groups = [];
  const featuresByGroupId = new Map();

  for (const f of fc.features || []) {
    if (!f.geometry) continue;
    const p = f.properties || {};
    const name = (p.Name || p.name || '').trim();
    if (!name) continue;
    const slug = (p.Slug || p.slug || String(groups.length + 1)).trim();
    const { lon, lat } = estimateGeomAreaAndCenter(f.geometry);
    const region = classifyMacroRegion(lon, lat);
    const familyIdx = ensureRegion(region);

    // Rich dusk-cartographic color per territory with wider hue variation so adjacent nations pop
    const color = getGroupColorInFamily(families[familyIdx].hsl, `${slug}:${name}`, 56);
    const fallbackCx = Math.round((((lon - west) / (east - west)) * BASE_W - BASE_W * 0.5) * 100) / 100;
    const fallbackCz = Math.round((((mercY(lat) - MERC_NORTH) / MERC_SPAN) * BASE_H - BASE_H * 0.5) * 100) / 100;

    const gid = groups.length + 1;
    groups.push({
      name,
      code: slug,
      familyIdx,
      iso3: '',
      aesIdx: 0,
      macroarea: region,
      color,
      fallbackCx,
      fallbackCz,
      detail: `${region} · Native Land Digital (non-official boundary)`,
      population: 0,
      popSource: '',
    });
    featuresByGroupId.set(gid, [f]);
  }

  buildLayerPyramid(
    'native_land',
    {
      id: 'native_land',
      title: 'Indigenous Territories · Native Land',
      source: 'Native Land Digital (offline build snapshot)',
      license: 'Non-Commercial · Non-official boundaries',
      citation: 'Native Land Digital — Does not represent official or legal boundaries',
      isIndigenous: true,
    },
    families,
    groups,
    featuresByGroupId,
    landMask3,
  );
}

// ---------- Build Layer 4: Glottography Traditional / Contact Era (+ Glottolog v5.4) ----------
function processContactEraLayer({ featuresPath, languagesPath, glottolog, landMask3 }) {
  console.log('\nProcessing Glottography Traditional / Contact Era layer (Glottolog v5.4)...');
  const langCsv = parseCsv(fs.readFileSync(languagesPath, 'utf8'));
  const langCsvById = new Map();
  for (const r of langCsv) langCsvById.set(r.ID, r);

  const fc = JSON.parse(fs.readFileSync(featuresPath, 'utf8'));
  const familyIndex = new Map();
  const families = [];
  function ensureFamily(name, code) {
    const key = name || 'Language Isolate';
    let idx = familyIndex.get(key);
    if (idx === undefined) {
      idx = families.length;
      const hsl = getFamilyHsl(key);
      families.push({
        name: key,
        code: code || '',
        hsl,
        color: hslToHex(hsl[0], hsl[1], hsl[2]),
      });
      familyIndex.set(key, idx);
    }
    return idx;
  }

  const groupKeyToId = new Map();
  const groups = [];
  const featuresByGroupId = new Map();

  for (const f of fc.features) {
    const props = f.properties || {};
    const glottocode = (props['cldf:languageReference'] || '').trim();
    const rawName = (props.name || '').trim();
    const csvRow = langCsvById.get(glottocode);
    const glot = glottolog.byId.get(glottocode);

    const groupKey = glottocode || `name:${rawName.toLowerCase()}`;
    let gid = groupKeyToId.get(groupKey);
    if (!gid) {
      const fam = glottolog.familyFor(glot);
      const famName = fam.name || csvRow?.Family || 'Language Isolate';
      const familyIdx = ensureFamily(famName, fam.code);
      const displayName = glot?.name || csvRow?.Name || rawName || glottocode || 'Unnamed';
      const iso3 = (glot?.iso3 || csvRow?.ISO639P3code || '').toLowerCase();
      const aesIdx = glot?.aes || 0;
      const macroarea = glot?.macroarea || csvRow?.Macroarea || '';
      const branch = glottolog.branchPathFor(glot);
      const lat = Number.isFinite(glot?.lat) ? glot.lat : parseFloat(csvRow?.Latitude || '0');
      const lon = Number.isFinite(glot?.lon) ? glot.lon : parseFloat(csvRow?.Longitude || '0');
      const fallbackCx = Number.isFinite(lon) ? Math.round((((lon - west) / (east - west)) * BASE_W - BASE_W * 0.5) * 100) / 100 : 0;
      const fallbackCz = Number.isFinite(lat) ? Math.round((((mercY(lat) - MERC_NORTH) / MERC_SPAN) * BASE_H - BASE_H * 0.5) * 100) / 100 : 0;

      const color = getGroupColorInFamily(families[familyIdx].hsl, groupKey);
      gid = groups.length + 1;
      groupKeyToId.set(groupKey, gid);
      groups.push({
        name: displayName,
        code: glottocode,
        familyIdx,
        iso3,
        aesIdx,
        macroarea,
        color,
        fallbackCx,
        fallbackCz,
        detail: branch || famName,
        population: 0,
        popSource: '',
      });
      featuresByGroupId.set(gid, []);
    }
    featuresByGroupId.get(gid).push(f);
  }

  buildLayerPyramid(
    'contact',
    {
      id: 'contact',
      title: 'Ancestral · Contact Era',
      source: 'Glottography asher2007world Traditional + Glottolog v5.4',
      license: 'CC BY 4.0',
      citation: 'Ranacher et al. (2025) · Time-of-contact distributions · Glottolog v5.4 (Nov 2026)',
    },
    families,
    groups,
    featuresByGroupId,
    landMask3,
  );
}

async function main() {
  const tStart = performance.now();
  console.log(`Building 2026 Ethno-Map pyramid (${W3}x${H3}, levels 0..${ETHNO_MAX_LEVEL})...`);

  // 1) Read Level-3 world land mask so ethno coastlines match 3D voxels pixel-for-pixel
  const world3Path = path.join(ROOT, 'public', 'world', '3.png');
  const world3 = decodeRgbPng(world3Path);
  if (world3.width !== W3 || world3.height !== H3) {
    throw new Error(`Expected public/world/3.png to be ${W3}x${H3}, got ${world3.width}x${world3.height}`);
  }
  const landMask3 = new Uint8Array(W3 * H3);
  let landPixels = 0;
  for (let i = 0; i < W3 * H3; i++) {
    const cover = world3.data[i * world3.channels];
    if (cover !== 0 && cover !== 17) {
      landMask3[i] = 1;
      landPixels++;
    }
  }
  console.log(`Loaded terrain land mask (${landPixels.toLocaleString()} land pixels at L3).`);

  // 2) Ensure all 2024-2026 datasets are cached locally
  const paths = {};
  await Promise.all([
    ...Object.entries(SOURCES).map(async ([k, spec]) => {
      paths[k] = await ensureCached(spec);
    }),
    ensureImbPolygonsCached().then(p => { paths.imb2026 = p; }),
  ]);

  // 3) Load Glottolog v5.4 (Nov 2026) taxonomy & AES
  const glottolog = loadGlottolog(paths.glottologLanguages, paths.glottologValues);

  // 4) Build Primary Political Ethnicity layer (GeoEPR 2023 Beta)
  processGeoEprLayer({
    featuresPath: paths.geoepr2023,
    landMask3,
  });

  // 5) Build 2026 Ethnolinguistic layer (IMB pgOrgPolygonsStaging + Glottolog v5.4)
  processImb2026Layer({
    featuresPath: paths.imb2026,
    glottolog,
    landMask3,
  });

  // 6) Build Toggleable Indigenous Territories layer (Native Land Digital offline snapshot)
  processNativeLandLayer({
    featuresPath: paths.nativeLand,
    landMask3,
  });

  // 7) Build Ancestral / Contact Era reference layer (Glottography Traditional + Glottolog v5.4)
  processContactEraLayer({
    featuresPath: paths.tradFeatures,
    languagesPath: paths.tradLanguages,
    glottolog,
    landMask3,
  });

  // Clean up deprecated contemporary/ files if present
  const oldContJson = path.join(ROOT, 'public', 'ethno', 'contemporary.json');
  const oldContDir = path.join(ROOT, 'public', 'ethno', 'contemporary');
  if (fs.existsSync(oldContJson)) fs.rmSync(oldContJson, { force: true });
  if (fs.existsSync(oldContDir)) fs.rmSync(oldContDir, { recursive: true, force: true });

  console.log(`\n2026 Ethno-Map build complete in ${((performance.now() - tStart) / 1000).toFixed(1)}s!`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
