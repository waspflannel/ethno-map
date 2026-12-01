/**
 * Pure-Node global voxel terrain + country ID builder.
 * Combines Natural Earth 10m Admin-0 countries, NASA MODIS IGBP 2024 land cover,
 * and Mapzen Terrarium elevation tiles into public/world/{0..4}.png + public/world/countries.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'world.json'), 'utf8'));
const { width: BASE_W, rows: BASE_H, maxLevel: MAX_LEVEL, bounds } = WORLD_CFG;
const { west, east, north, south } = bounds;

const SOURCE_LEVEL = 5;
const SIDE = 256 * (1 << SOURCE_LEVEL); // 8192 px across 360 deg (22.75 px/deg > 16 px/deg at L4)
const TILE_CACHE = '/tmp/voxel-world-z5';
fs.mkdirSync(TILE_CACHE, { recursive: true });

const COUNTRIES_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson';
const COVER_BASE = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual/default/2024-01-01/GoogleMapsCompatible_Level8';
const DEM_BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

// Merge uninhabited reefs, military bases, and tiny buffer enclaves into host sovereigns so total IDs <= 255
const ISO_ALIAS = {
  KAB: 'KAZ', // Baikonur -> Kazakhstan
  CNM: 'CYP', // UN Buffer Zone -> Cyprus
  ESB: 'CYP', // Dhekelia -> Cyprus
  WSB: 'CYP', // Akrotiri -> Cyprus
  USG: 'CUB', // Guantanamo Bay -> Cuba
  BRI: 'URY', // Brazilian Island -> Uruguay
  SPI: 'ARG', // Southern Patagonian Ice Field -> Argentina
  BRT: 'SDN', // Bir Tawil -> Sudan
  KAS: 'IND', // Siachen Glacier -> India
  CSI: 'AUS', // Coral Sea Islands -> Australia
  ATC: 'AUS', // Ashmore & Cartier -> Australia
  PGA: 'PHL', // Spratly Islands -> Philippines
  SCR: 'PHL', // Scarborough Reef -> Philippines
  CLP: 'FRA', // Clipperton Island -> France
  BJN: 'COL', // Bajo Nuevo Bank -> Colombia
  SER: 'COL', // Serranilla Bank -> Colombia
};

const NAME_OVERRIDES = {
  USA: 'United States',
  GBR: 'United Kingdom',
  CYP: 'Cyprus',
  CYN: 'Northern Cyprus',
  PSX: 'Palestine',
  KOR: 'South Korea',
  PRK: 'North Korea',
  TLS: 'Timor-Leste',
  ARE: 'United Arab Emirates',
  COD: 'DR Congo',
  COG: 'Republic of the Congo',
  CAF: 'Central African Republic',
  SSD: 'South Sudan',
  BIH: 'Bosnia & Herzegovina',
  DOM: 'Dominican Republic',
  GNQ: 'Equatorial Guinea',
  SWZ: 'Eswatini',
  MKD: 'North Macedonia',
  SAH: 'Western Sahara',
  FLK: 'Falkland Islands',
  FRO: 'Faroe Islands',
  PYF: 'French Polynesia',
  ATF: 'French Southern Lands',
  SGS: 'South Georgia',
  IOA: 'Indian Ocean Territories',
  IOT: 'British Indian Ocean Territory',
  MNP: 'Northern Mariana Islands',
  VGB: 'British Virgin Islands',
  VIR: 'U.S. Virgin Islands',
  TCA: 'Turks & Caicos',
  UMI: 'U.S. Minor Outlying Islands',
  SPM: 'St. Pierre & Miquelon',
  HMD: 'Heard & McDonald Islands',
  COK: 'Cook Islands',
  PCN: 'Pitcairn Islands',
  WLF: 'Wallis & Futuna',
  CYM: 'Cayman Islands',
};

// NASA MODIS IGBP Land Cover colormap RGB -> class index (0..17)
const MODIS_COLORS = [
  [0, 0, 0], [33, 138, 33], [49, 204, 49], [152, 204, 49], [150, 250, 150], [141, 186, 141],
  [186, 141, 141], [245, 222, 179], [218, 235, 157], [255, 213, 0], [240, 185, 103], [71, 131, 181],
  [250, 239, 115], [255, 0, 0], [153, 147, 86], [255, 255, 255], [191, 191, 189], [134, 202, 227],
];
const MODIS_LOOKUP = new Uint8Array(256 * 256 * 256);
for (let i = 0; i < MODIS_COLORS.length; i++) {
  const [r, g, b] = MODIS_COLORS[i];
  MODIS_LOOKUP[(r << 16) | (g << 8) | b] = i;
}

// ---------- Pure-Node PNG decoder (supports RGB, RGBA, Gray, Gray+Alpha, and Indexed PLTE+tRNS) ----------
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

function decodePngToRgba(buf) {
  let pos = 8;
  let w = 0, h = 0, bitDepth = 8, colorType = 0;
  let plte = null;
  let trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'PLTE') {
      plte = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const bpp = Math.max(1, Math.ceil((channels * bitDepth) / 8));
  const stride = Math.ceil((w * channels * bitDepth) / 8);
  const scan = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + x];
      const a = x >= bpp ? scan[rowOut + x - bpp] : 0;
      const b = y > 0 ? scan[rowOut - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? scan[rowOut - stride + x - bpp] : 0;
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
      scan[rowOut + x] = recon;
    }
  }

  const rgba = new Uint8Array(w * h * 4);
  if (colorType === 6) {
    rgba.set(scan);
  } else if (colorType === 2) {
    for (let i = 0, j = 0; i < scan.length; i += 3, j += 4) {
      rgba[j] = scan[i];
      rgba[j + 1] = scan[i + 1];
      rgba[j + 2] = scan[i + 2];
      rgba[j + 3] = 255;
    }
  } else if (colorType === 3) {
    const mask = (1 << bitDepth) - 1;
    const perByte = 8 / bitDepth;
    for (let y = 0; y < h; y++) {
      const rowIn = y * stride;
      const rowOut = y * w * 4;
      for (let x = 0; x < w; x++) {
        let idx;
        if (bitDepth === 8) {
          idx = scan[rowIn + x];
        } else {
          const byte = scan[rowIn + Math.floor(x / perByte)];
          const shift = 8 - bitDepth * ((x % perByte) + 1);
          idx = (byte >> shift) & mask;
        }
        const o = rowOut + x * 4;
        rgba[o] = plte ? plte[idx * 3] : idx;
        rgba[o + 1] = plte ? plte[idx * 3 + 1] : idx;
        rgba[o + 2] = plte ? plte[idx * 3 + 2] : idx;
        rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
  } else if (colorType === 4) {
    for (let i = 0, j = 0; i < scan.length; i += 2, j += 4) {
      rgba[j] = rgba[j + 1] = rgba[j + 2] = scan[i];
      rgba[j + 3] = scan[i + 1];
    }
  } else {
    for (let i = 0, j = 0; i < scan.length; i++, j += 4) {
      rgba[j] = rgba[j + 1] = rgba[j + 2] = scan[i];
      rgba[j + 3] = 255;
    }
  }
  return { width: w, height: h, rgba };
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
    raw[rowOut] = 1; // Sub filter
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

// ---------- Web Mercator Geometry & Tile Fetching ----------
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

function rasterizePolygonRings(ringsPx, w, h, onRowSpan) {
  let minY = h, maxY = -1;
  for (const ring of ringsPx) {
    for (let i = 0; i < ring.length; i++) {
      const y = ring[i][1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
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

async function fetchTileCached(kind, x, y, url) {
  const file = path.join(TILE_CACHE, `${kind}-${SOURCE_LEVEL}-${x}-${y}.png`);
  if (fs.existsSync(file)) {
    const buf = fs.readFileSync(file);
    return buf.length === 0 ? null : buf;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 404 && kind === 'cover') {
        fs.writeFileSync(file, Buffer.alloc(0));
        return null;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(file, buf);
      return buf;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  return null;
}

async function runPool(items, concurrency, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

function downsample(atlas, w, h) {
  const pw = w >> 1;
  const ph = h >> 1;
  const out = new Uint8Array(pw * ph * 3);
  for (let y = 0; y < ph; y++) {
    const sy0 = (y << 1) * w;
    const sy1 = sy0 + w;
    const rowOut = y * pw;
    for (let x = 0; x < pw; x++) {
      const sx = x << 1;
      const i0 = (sy0 + sx) * 3;
      const i1 = (sy0 + sx + 1) * 3;
      const i2 = (sy1 + sx) * 3;
      const i3 = (sy1 + sx + 1) * 3;

      const c0 = atlas[i0], c1 = atlas[i1], c2 = atlas[i2], c3 = atlas[i3];
      // Majority non-water cover (matching asia.py)
      let bestCover = 0;
      let bestCount = 0;
      const covers = [c0, c1, c2, c3];
      for (let k = 0; k < 4; k++) {
        const cv = covers[k];
        if (cv === 0 || cv === 17) continue;
        let cnt = 1;
        for (let m = k + 1; m < 4; m++) if (covers[m] === cv) cnt++;
        if (cnt > bestCount) {
          bestCount = cnt;
          bestCover = cv;
        }
      }
      if (bestCount === 0) {
        // Check if any water (17) vs ocean (0); keep 0 if all 0
        bestCover = c0;
      }

      const maxElev = Math.max(atlas[i0 + 1], atlas[i1 + 1], atlas[i2 + 1], atlas[i3 + 1]);

      // Majority non-zero countryId
      let bestCid = 0;
      if (bestCover !== 0 && bestCover !== 17) {
        const id0 = atlas[i0 + 2], id1 = atlas[i1 + 2], id2 = atlas[i2 + 2], id3 = atlas[i3 + 2];
        const ids = [id0, id1, id2, id3];
        let bestIdCnt = 0;
        for (let k = 0; k < 4; k++) {
          const v = ids[k];
          if (v === 0) continue;
          let cnt = 1;
          for (let m = k + 1; m < 4; m++) if (ids[m] === v) cnt++;
          if (cnt > bestIdCnt) {
            bestIdCnt = cnt;
            bestCid = v;
          }
        }
      }

      const o = (rowOut + x) * 3;
      out[o] = bestCover;
      out[o + 1] = bestCover === 17 || bestCover === 0 ? 0 : maxElev;
      out[o + 2] = bestCid;
    }
  }
  return out;
}

async function main() {
  const tStart = performance.now();
  const countriesPath = '/tmp/ne_10m_countries.json';
  if (!fs.existsSync(countriesPath)) {
    const res = await fetch(COUNTRIES_URL);
    if (!res.ok) throw new Error(`Failed to fetch countries: ${res.status}`);
    fs.writeFileSync(countriesPath, await res.text());
  }
  const cJson = JSON.parse(fs.readFileSync(countriesPath, 'utf8'));

  const W4 = BASE_W * (1 << MAX_LEVEL);
  const H4 = BASE_H * (1 << MAX_LEVEL);
  console.log(`Building world atlas ${W4}x${H4} (base ${BASE_W}x${BASE_H}, maxLevel ${MAX_LEVEL})...`);

  // 1) Assign canonical 1-based country IDs (<= 255)
  const isoToId = new Map();
  const countryList = [];
  for (const f of cJson.features) {
    const rawIso = f.properties.ADM0_A3;
    const iso = ISO_ALIAS[rawIso] || rawIso;
    let entry;
    if (!isoToId.has(iso)) {
      const id = countryList.length + 1;
      isoToId.set(iso, id);
      entry = {
        id,
        iso,
        name: NAME_OVERRIDES[iso] || f.properties.NAME || iso,
        canonicalNamed: rawIso === iso,
      };
      countryList.push(entry);
    } else {
      entry = countryList[isoToId.get(iso) - 1];
      if (!entry.canonicalNamed && rawIso === iso) {
        entry.name = NAME_OVERRIDES[iso] || f.properties.NAME || iso;
        entry.canonicalNamed = true;
      }
    }
  }
  if (countryList.length > 255) {
    throw new Error(`Too many country IDs (${countryList.length} > 255)`);
  }
  console.log(`Assigned ${countryList.length} canonical country IDs (1..${countryList.length}).`);
  const ataId = isoToId.get('ATA') || 0;

  // 2) Rasterize all country polygons at Level 4
  const countryGrid4 = new Uint8Array(W4 * H4);
  for (const f of cJson.features) {
    const rawIso = f.properties.ADM0_A3;
    const iso = ISO_ALIAS[rawIso] || rawIso;
    const cid = isoToId.get(iso);
    const geom = f.geometry;
    if (!geom) continue;
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    for (const rings of polys) {
      const pxRings = rings.map(ring => ring.map(([lon, lat]) => [lonToPx(lon, W4), latToPy(lat, H4)]));
      rasterizePolygonRings(pxRings, W4, H4, (y, x0, x1) => {
        countryGrid4.fill(cid, y * W4 + x0, y * W4 + x1 + 1);
      });
    }
  }
  console.log(`Rasterized country polygons in ${((performance.now() - tStart) / 1000).toFixed(2)}s.`);

  // 3) Precompute Web Mercator tile lookup tables for every column and row
  const xs = new Int32Array(W4);
  const tileX = new Int32Array(W4);
  const localX = new Int32Array(W4);
  const colsByTx = new Map();
  for (let x = 0; x < W4; x++) {
    const lon = west + ((x + 0.5) * (east - west)) / W4;
    const mx = Math.floor(((lon + 180) * SIDE) / 360) % SIDE;
    xs[x] = mx;
    const tx = mx >> 8;
    tileX[x] = tx;
    localX[x] = mx & 255;
    let list = colsByTx.get(tx);
    if (!list) { list = []; colsByTx.set(tx, list); }
    list.push(x);
  }

  const ys = new Int32Array(H4);
  const tileY = new Int32Array(H4);
  const localY = new Int32Array(H4);
  const rowsByTy = new Map();
  for (let y = 0; y < H4; y++) {
    const myNorm = MERC_NORTH + ((y + 0.5) / H4) * MERC_SPAN;
    const my = Math.max(0, Math.min(SIDE - 1, Math.floor(myNorm * SIDE)));
    ys[y] = my;
    const ty = my >> 8;
    tileY[y] = ty;
    localY[y] = my & 255;
    let list = rowsByTy.get(ty);
    if (!list) { list = []; rowsByTy.set(ty, list); }
    list.push(y);
  }

  // Find which zoom-5 tiles actually overlap land
  const pairs = [];
  for (const [ty, rList] of rowsByTy) {
    for (const [tx, cList] of colsByTx) {
      let hasLand = false;
      for (let ri = 0; ri < rList.length && !hasLand; ri++) {
        const rowOff = rList[ri] * W4;
        for (let ci = 0; ci < cList.length; ci++) {
          if (countryGrid4[rowOff + cList[ci]] > 0) {
            hasLand = true;
            break;
          }
        }
      }
      if (hasLand) pairs.push([tx, ty]);
    }
  }
  console.log(`Fetching ${pairs.length} zoom-${SOURCE_LEVEL} land tiles (MODIS cover + Terrarium DEM)...`);

  // 4) Fetch & sample MODIS + Terrarium into Level-4 atlas RGB buffer
  const atlas4 = new Uint8Array(W4 * H4 * 3);
  let done = 0;
  await runPool(pairs, 24, async ([tx, ty]) => {
    const [coverBuf, demBuf] = await Promise.all([
      fetchTileCached('cover', tx, ty, `${COVER_BASE}/${SOURCE_LEVEL}/${ty}/${tx}.png`),
      fetchTileCached('dem', tx, ty, `${DEM_BASE}/${SOURCE_LEVEL}/${tx}/${ty}.png`),
    ]);

    const coverTile = coverBuf ? decodePngToRgba(coverBuf) : null;
    const demTile = demBuf ? decodePngToRgba(demBuf) : null;
    const cRgba = coverTile ? coverTile.rgba : null;
    const dRgba = demTile ? demTile.rgba : null;
    const rList = rowsByTy.get(ty);
    const cList = colsByTx.get(tx);

    for (let ri = 0; ri < rList.length; ri++) {
      const y = rList[ri];
      const ly = localY[y];
      const rowOff = y * W4;
      const tileRowOff = ly * 256;
      for (let ci = 0; ci < cList.length; ci++) {
        const x = cList[ci];
        const cellIdx = rowOff + x;
        const cid = countryGrid4[cellIdx];
        if (cid === 0) continue;

        const pixOff = (tileRowOff + localX[x]) * 4;
        let cls = 0;
        if (cRgba && cRgba[pixOff + 3] > 0) {
          cls = MODIS_LOOKUP[(cRgba[pixOff] << 16) | (cRgba[pixOff + 1] << 8) | cRgba[pixOff + 2]];
        }
        let elev = 0;
        if (dRgba) {
          const meters = dRgba[pixOff] * 256 + dRgba[pixOff + 1] - 32768;
          elev = meters <= 0 ? 0 : Math.min(255, meters >> 5);
        }
        const o = cellIdx * 3;
        atlas4[o] = cls;
        atlas4[o + 1] = elev;
        atlas4[o + 2] = cid;
      }
    }

    done++;
    if (done % 100 === 0 || done === pairs.length) {
      console.log(`  tiles ${done}/${pairs.length} (${((performance.now() - tStart) / 1000).toFixed(1)}s)`);
    }
  });

  // 5) Preserve vector coastlines, paint Antarctica fallback as Snow & Ice (15), clear lakes (17)
  for (let y = 0; y < H4; y++) {
    const rowOff = y * W4;
    const hasN = y > 0;
    const hasS = y + 1 < H4;
    for (let x = 0; x < W4; x++) {
      const idx = rowOff + x;
      const cid = countryGrid4[idx];
      if (cid === 0) continue;
      const o = idx * 3;
      let cover = atlas4[o];
      if (cid === ataId) {
        if (cover === 0 || cover === 17 || cover === 18) {
          cover = 15; // Snow & Ice
          atlas4[o] = 15;
        }
      } else {
        const inland =
          x > 0 && x + 1 < W4 && hasN && hasS &&
          countryGrid4[idx - 1] > 0 && countryGrid4[idx + 1] > 0 &&
          countryGrid4[idx - W4] > 0 && countryGrid4[idx + W4] > 0;
        if (cover === 0 || (cover === 17 && !inland)) {
          cover = 18;
          atlas4[o] = 18;
        }
      }
      if (cover === 17) {
        atlas4[o + 1] = 0;
        atlas4[o + 2] = 0;
        countryGrid4[idx] = 0;
      }
    }
  }

  // 6) Compute Level-4 centroids, bboxes, adjacency, and DSatur 8-coloring
  const counts = new Int32Array(countryList.length + 1);
  const sumX = new Float64Array(countryList.length + 1);
  const sumZ = new Float64Array(countryList.length + 1);
  const bboxes = Array.from({ length: countryList.length + 1 }, () => [1e9, -1e9, 1e9, -1e9]);
  const adj = Array.from({ length: countryList.length + 1 }, () => new Set());
  const scale4 = 1 << MAX_LEVEL;

  for (let y = 0; y < H4; y++) {
    const wz = (y + 0.5) / scale4 - BASE_H / 2;
    const rowOff = y * W4;
    for (let x = 0; x < W4; x++) {
      const idx = rowOff + x;
      const cid = countryGrid4[idx];
      if (cid === 0) continue;
      const wx = (x + 0.5) / scale4 - BASE_W / 2;
      counts[cid]++;
      sumX[cid] += wx;
      sumZ[cid] += wz;
      const bb = bboxes[cid];
      if (wx < bb[0]) bb[0] = wx;
      if (wx > bb[1]) bb[1] = wx;
      if (wz < bb[2]) bb[2] = wz;
      if (wz > bb[3]) bb[3] = wz;
      if (x + 1 < W4) {
        const right = countryGrid4[idx + 1];
        if (right && right !== cid) { adj[cid].add(right); adj[right].add(cid); }
      }
      if (y + 1 < H4) {
        const down = countryGrid4[idx + W4];
        if (down && down !== cid) { adj[cid].add(down); adj[down].add(cid); }
      }
    }
  }

  const colorIdx = new Int8Array(countryList.length + 1).fill(-1);
  const order = Array.from({ length: countryList.length }, (_, k) => k + 1)
    .sort((a, b) => adj[b].size - adj[a].size || counts[b] - counts[a]);
  for (const cid of order) {
    const used = new Set();
    for (const nb of adj[cid]) {
      if (colorIdx[nb] >= 0) used.add(colorIdx[nb]);
    }
    let pick = 0;
    while (used.has(pick)) pick++;
    colorIdx[cid] = pick % 8;
  }

  // 7) Write PNG pyramid 4 -> 0 and compact countries.json
  const dest = path.join(ROOT, 'public', 'world');
  fs.mkdirSync(dest, { recursive: true });
  let cur = atlas4;
  let cw = W4, ch = H4;
  for (let level = MAX_LEVEL; level >= 0; level--) {
    const outPath = path.join(dest, `${level}.png`);
    writeRgbPng(outPath, cw, ch, cur);
    const sz = (fs.statSync(outPath).size / 1024).toFixed(0);
    console.log(`Wrote public/world/${level}.png (${cw}x${ch}, ${sz} KB)`);
    if (level > 0) {
      cur = downsample(cur, cw, ch);
      cw >>= 1;
      ch >>= 1;
    }
  }

  const countriesOut = countryList.map(c => {
    const cnt = counts[c.id];
    const bb = bboxes[c.id];
    return {
      id: c.id,
      iso: c.iso,
      name: c.name,
      color: colorIdx[c.id],
      voxels: cnt,
      center: cnt > 0
        ? [Math.round((sumX[c.id] / cnt) * 100) / 100, Math.round((sumZ[c.id] / cnt) * 100) / 100]
        : [0, 0],
      bbox: cnt > 0 ? bb.map(v => Math.round(v * 100) / 100) : [0, 0, 0, 0],
    };
  });

  const jsonPath = path.join(dest, 'countries.json');
  fs.writeFileSync(jsonPath, JSON.stringify({ countries: countriesOut }));
  console.log(`Wrote ${jsonPath} (${(fs.statSync(jsonPath).size / 1024).toFixed(1)} KB, ${countriesOut.length} countries) in ${((performance.now() - tStart) / 1000).toFixed(1)}s!`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
