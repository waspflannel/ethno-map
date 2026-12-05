/**
 * Pure-Node Hybrid Sub-National Spoken Language Regions Pyramid Builder.
 *
 * Combines two open authoritative layers onto the exact Web Mercator voxel grid (Level 0..3):
 *   1. IMB Open Data (2026) — Language-aggregated per pixel (aggregates overlapping caste/people
 *      polygons by canonical language so single pan-national groups like Shaikh (Urdu) cannot
 *      overwrite fragmented regional majority languages like Marathi, Gujarati, Kannada, or Konkani).
 *   2. Natural Earth 10m Admin-1 States & Provinces (public domain) joined with official
 *      sub-national census majority & co-official languages for major multilingual nations
 *      (Canada: Quebec French, Nunavut Inuktitut; India: all 36 states/UTs incl. Goa Konkani;
 *      Spain: Galician/Catalan/Basque; UK/Ireland: Welsh/Gaelic/Irish; Belgium; Switzerland;
 *      China; Pakistan; South Africa; Sri Lanka; Ukraine; Belarus; Italy; Finland; Russia; USA).
 *
 * Pixel encoding (24-bit lossless RGB PNG, Levels 0..3):
 *   primaryIdx   (12-bit, 0..4095) = (R << 4) | (G >>> 4)
 *   secondaryIdx (12-bit, 0..4095) = ((G & 0x0f) << 8) | B
 *
 * Output:
 *   public/languages/regions/{0..3}.png
 *   public/languages/regions.json
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'world.json'), 'utf8'));
const { width: BASE_W, rows: BASE_H, bounds } = WORLD_CFG;
const { west, east, north, south } = bounds;

const MAX_LEVEL = 3;
const W3 = BASE_W * (1 << MAX_LEVEL);
const H3 = BASE_H * (1 << MAX_LEVEL);

const CACHE_DIR = '/tmp/languages-raw';
const ADMIN1_FILE = path.join(CACHE_DIR, 'ne_10m_admin_1.geojson');
const ADMIN1_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson';

const OUT_DIR = path.join(ROOT, 'public', 'languages', 'regions');
const OUT_META = path.join(ROOT, 'public', 'languages', 'regions.json');

fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

function downloadIfMissing(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 10000) return;
  console.log(`Downloading ${url} -> ${file}`);
  execFileSync('curl', ['-fsSL', '-o', file, url], { stdio: 'inherit' });
}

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

function decodePng(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8;
  let w = 0;
  let h = 0;
  let colorType = 2;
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
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
        recon = (val + pr) & 0xff;
      }
      out[rowOut + x] = recon;
    }
  }
  return { width: w, height: h, channels: ch, data: out };
}

// ---------- Web Mercator projection & scanline rasterizer ----------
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
  let minY = h;
  let maxY = -1;
  let minX = w;
  let maxX = -1;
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
        const x0 = ring[j][0];
        const y0 = ring[j][1];
        const x1 = ring[i][0];
        const y1 = ring[i][1];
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

function rasterizeGeoJsonFeature(geom, w, h, onRowSpan) {
  if (!geom || !geom.coordinates) return;
  const polys = geom.type === 'Polygon'
    ? [geom.coordinates]
    : geom.type === 'MultiPolygon'
      ? geom.coordinates
      : [];
  for (const poly of polys) {
    const ringsPx = [];
    for (const ring of poly) {
      if (!ring || ring.length < 3) continue;
      const pts = new Array(ring.length);
      for (let i = 0; i < ring.length; i++) {
        pts[i] = [lonToPx(ring[i][0], w), latToPy(ring[i][1], h)];
      }
      ringsPx.push(pts);
    }
    if (ringsPx.length > 0) {
      rasterizePolygonRings(ringsPx, w, h, onRowSpan);
    }
  }
}

/**
 * Authoritative sub-national census language rules keyed by Natural Earth Admin-1 properties.
 *
 * Modes:
 *   - 'override': Authoritative state/province census majority language replaces noisy/missing
 *     IMB polygons (while optionally preserving specific indigenous/minority IMB languages in
 *     `preserveCodes` or recording `secondary` co-official language).
 *   - 'fill': Only fills unmapped (NONE) voxels or adds `secondary` co-official language without
 *     overwriting existing mapped regional/indigenous IMB polygons.
 *   - 'secondaryOnly': Keeps existing primary language, attaches co-spoken/regional `secondary`
 *     (and fills NONE with `primary`).
 */
function resolveAdmin1Rule(props) {
  const cc = props.iso_a2 || '';
  const iso2 = props.iso_3166_2 || '';
  const region = props.region || '';
  const geonunit = props.geonunit || '';

  // ---------- CANADA (Statistics Canada Census) ----------
  if (cc === 'CA') {
    if (iso2 === 'CA-QC') {
      // Quebec: ~79% French majority across the province; preserve northern Nunavik Inuktitut/Cree pockets
      return { primary: 'fr', secondary: 'en', mode: 'override', preserveCodes: new Set(['iu', 'ike', 'crl', 'nsk']) };
    }
    if (iso2 === 'CA-NU') {
      // Nunavut: Inuktitut majority & official language
      return { primary: 'iu', secondary: 'en', mode: 'override' };
    }
    if (iso2 === 'CA-NB') {
      // New Brunswick: officially bilingual (Acadian French polygons stay French primary, rest English + French)
      return { primary: 'en', secondary: 'fr', mode: 'fill', addSecondary: true };
    }
    // Other Canadian provinces/territories: fill sparse boreal/arctic NONE pixels with English while keeping Indigenous/French polygons
    return { primary: 'en', secondary: '', mode: 'fill' };
  }

  // ---------- INDIA (Census of India + IMB 2026 Regional & Indigenous Languages) ----------
  if (cc === 'IN') {
    const INDIA_STATES = {
      'IN-GA': { primary: 'kok', secondary: 'mr', mode: 'override' }, // Goa: Konkani official majority
      'IN-MH': {
        primary: 'mr', secondary: 'hi', mode: 'override',
        regionalCodes: new Set(['kok', 'vav', 'khn', 'kfq', 'kfb', 'mrr', 'pch', 'bhb']),
        top2OnlyCodes: new Set(['bhb']),
      },
      'IN-KA': {
        primary: 'kn', secondary: '', mode: 'override',
        regionalCodes: new Set(['kok', 'tcy', 'kfa']),
      },
      'IN-TN': {
        primary: 'ta', secondary: '', mode: 'override',
        regionalCodes: new Set(['saz']),
      },
      'IN-PY': { primary: 'ta', secondary: '', mode: 'override' },
      'IN-KL': { primary: 'ml', secondary: '', mode: 'override' },
      'IN-LD': { primary: 'ml', secondary: '', mode: 'override' },
      'IN-AP': {
        primary: 'te', secondary: '', mode: 'override',
        regionalCodes: new Set(['kff', 'kfc', 'kxv', 'srb', 'yeu', 'bfw']),
      },
      'IN-TG': {
        primary: 'te', secondary: 'ur', mode: 'override',
        regionalCodes: new Set(['kff', 'kfb', 'mrr', 'yeu']),
      },
      'IN-GJ': {
        primary: 'gu', secondary: '', mode: 'override',
        regionalCodes: new Set(['kfr', 'wbr', 'vav', 'cdi', 'rtw', 'bhb']),
        top2OnlyCodes: new Set(['bhb']),
      },
      'IN-DH': { primary: 'gu', secondary: 'hi', mode: 'override' },
      'IN-OR': {
        primary: 'or', secondary: '', mode: 'override',
        regionalCodes: new Set(['sat', 'srb', 'kxv', 'kui', 'kru', 'hoc', 'unx', 'unr', 'bfw', 'bdv', 'bgw', 'khr', 'jun', 'sck', 'uki']),
      },
      'IN-WB': {
        primary: 'bn', secondary: '', mode: 'override',
        regionalCodes: new Set(['sat', 'ne', 'sck', 'kru', 'unx', 'unr', 'rah']),
      },
      'IN-TR': {
        primary: 'bn', secondary: 'trp', mode: 'override',
        regionalCodes: new Set(['trp', 'ria', 'bpy']),
      },
      'IN-PB': {
        primary: 'pa', secondary: '', mode: 'override',
        regionalCodes: new Set(['doi', 'bgc']),
      },
      'IN-AS': {
        primary: 'as', secondary: 'bn', mode: 'override',
        regionalCodes: new Set(['brx', 'bn', 'mrg', 'rah', 'ajz', 'mjw', 'bpy', 'aio', 'xac', 'nzm', 'nst']),
        top2OnlyCodes: new Set(['bn']),
      },
      'IN-MN': {
        primary: 'mni', secondary: '', mode: 'fill',
      },
      'IN-MZ': {
        primary: 'lus', secondary: '', mode: 'fill',
      },
      'IN-ML': {
        primary: 'kha', secondary: 'grt', mode: 'override',
        regionalCodes: new Set(['grt', 'kha', 'pbv', 'rah']),
      },
      'IN-SK': {
        primary: 'ne', secondary: '', mode: 'override',
        regionalCodes: new Set(['lep', 'sip', 'mgp']),
      },
      'IN-JK': {
        primary: 'ks', secondary: 'doi', mode: 'override',
        regionalCodes: new Set(['doi', 'dgo', 'gju', 'ks', 'scl', 'pnb', 'lah']),
      },
      'IN-LA': {
        primary: 'lbj', secondary: 'bo', mode: 'override',
        regionalCodes: new Set(['lbj', 'bft', 'bo', 'scl']),
      },
      'IN-UP': {
        primary: 'hi', secondary: 'ur', mode: 'override',
        regionalCodes: new Set(['bho', 'awa', 'bns', 'bra', 'tkb']),
      },
      'IN-BR': {
        primary: 'hi', secondary: '', mode: 'override',
        regionalCodes: new Set(['mai', 'bho', 'mag', 'anp', 'sat', 'mkb']),
      },
      'IN-MP': {
        primary: 'hi', secondary: '', mode: 'override',
        regionalCodes: new Set(['mup', 'bns', 'bfy', 'noe', 'kfq', 'mrr', 'gon', 'gno', 'bhb', 'pch']),
        top2OnlyCodes: new Set(['bhb']),
      },
      'IN-RJ': {
        primary: 'hi', secondary: '', mode: 'override',
        regionalCodes: new Set(['rwr', 'mwr', 'mtr', 'dhd', 'hoj', 'swv', 'wbr', 'bgq', 'bhb', 'gas']),
        top2OnlyCodes: new Set(['bhb']),
      },
      'IN-HR': {
        primary: 'hi', secondary: '', mode: 'override',
        regionalCodes: new Set(['bgc', 'pa']),
        top2OnlyCodes: new Set(['pa']),
      },
      'IN-HP': {
        primary: 'hi', secondary: '', mode: 'override',
        regionalCodes: new Set(['kfs', 'xnr', 'mjl', 'gbk', 'cdh', 'kfx', 'kfk', 'gju', 'doi']),
      },
      'IN-UT': {
        primary: 'hi', secondary: '', mode: 'override',
        regionalCodes: new Set(['gbm', 'kfy', 'cdn', 'tkb', 'gju']),
      },
      'IN-JH': {
        primary: 'hi', secondary: 'sat', mode: 'override',
        regionalCodes: new Set(['sat', 'hoc', 'kru', 'unr', 'unx', 'sck', 'khr', 'mag', 'bho', 'anp', 'bn', 'mkb']),
        top2OnlyCodes: new Set(['bn']),
      },
      'IN-CT': {
        primary: 'hi', secondary: 'hne', mode: 'override',
        regionalCodes: new Set(['hne', 'hlb', 'bgw', 'mrr', 'gno', 'kru', 'sck', 'khr', 'kyw']),
      },
      'IN-DL': { primary: 'hi', secondary: 'pa', mode: 'override' },
      'IN-CH': { primary: 'hi', secondary: 'pa', mode: 'override' },
      'IN-NL': { primary: 'en', secondary: '', mode: 'fill' }, // Nagaland: preserve rich Naga diversity
      'IN-AR': { primary: 'hi', secondary: '', mode: 'fill' }, // Arunachal Pradesh: preserve tribal languages
      'IN-AN': { primary: 'bn', secondary: 'hi', mode: 'fill' }, // Andaman & Nicobar
    };
    return INDIA_STATES[iso2] || { primary: 'hi', secondary: '', mode: 'fill' };
  }

  // ---------- SPAIN (Autonomous Communities) ----------
  if (cc === 'ES') {
    if (region === 'Galicia') return { primary: 'gl', secondary: 'es', mode: 'override' };
    if (region === 'Cataluña' || region === 'Islas Baleares') return { primary: 'ca', secondary: 'es', mode: 'override' };
    if (region === 'Valenciana') return { primary: 'ca', secondary: 'es', mode: 'override' };
    if (region === 'País Vasco') return { primary: 'eu', secondary: 'es', mode: 'override' };
    if (region === 'Foral de Navarra') return { primary: 'es', secondary: 'eu', mode: 'override' };
    if (region === 'Asturias') return { primary: 'es', secondary: 'ast', mode: 'override' };
    return { primary: 'es', secondary: '', mode: 'override' };
  }

  // ---------- BELGIUM (Language Regions) ----------
  if (cc === 'BE') {
    if (iso2 === 'BE-BRU') return { primary: 'fr', secondary: 'nl', mode: 'override' };
    if (region === 'Flemish') return { primary: 'nl', secondary: '', mode: 'override' };
    if (region === 'Walloon') return { primary: 'fr', secondary: 'wa', mode: 'override' };
    return null;
  }

  // ---------- SWITZERLAND (26 Cantons) ----------
  if (cc === 'CH') {
    if (iso2 === 'CH-TI') return { primary: 'it', secondary: '', mode: 'override' };
    if (iso2 === 'CH-GE' || iso2 === 'CH-VD' || iso2 === 'CH-NE' || iso2 === 'CH-JU') {
      return { primary: 'fr', secondary: '', mode: 'override' };
    }
    if (iso2 === 'CH-FR' || iso2 === 'CH-VS') {
      return { primary: 'fr', secondary: 'de', mode: 'override' };
    }
    if (iso2 === 'CH-GR') {
      return { primary: 'gsw', secondary: 'rm', mode: 'override' };
    }
    return { primary: 'gsw', secondary: 'de', mode: 'override' };
  }

  // ---------- UNITED KINGDOM ----------
  if (cc === 'GB') {
    if (geonunit === 'Wales') {
      // Welsh-speaking heartland counties (Gwynedd, Anglesey, Carmarthenshire, Ceredigion)
      if (iso2 === 'GB-GWN' || iso2 === 'GB-AGY' || iso2 === 'GB-CMN' || iso2 === 'GB-CGN') {
        return { primary: 'cy', secondary: 'en', mode: 'override' };
      }
      return { primary: 'en', secondary: 'cy', mode: 'override' };
    }
    if (geonunit === 'Scotland' && region === 'Highlands and Islands') {
      return { primary: 'en', secondary: 'gd', mode: 'override' };
    }
    return { primary: 'en', secondary: '', mode: 'fill' };
  }

  // ---------- IRELAND ----------
  if (cc === 'IE') {
    const gaeltacht = new Set(['IE-G', 'IE-MO', 'IE-DL', 'IE-KY', 'IE-CO', 'IE-WD', 'IE-MH']);
    if (gaeltacht.has(iso2)) return { primary: 'en', secondary: 'ga', mode: 'override' };
    return { primary: 'en', secondary: 'ga', mode: 'fill' };
  }

  // ---------- BELARUS ----------
  if (cc === 'BY') {
    return { primary: 'ru', secondary: 'be', mode: 'override' };
  }

  // ---------- UKRAINE ----------
  if (cc === 'UA') {
    if (iso2 === 'UA-43' || iso2 === 'UA-14' || iso2 === 'UA-09') {
      return { primary: 'ru', secondary: 'uk', mode: 'override' };
    }
    if (iso2 === 'UA-63' || iso2 === 'UA-51' || iso2 === 'UA-23' || iso2 === 'UA-12' || iso2 === 'UA-48' || iso2 === 'UA-65') {
      return { primary: 'uk', secondary: 'ru', mode: 'override' };
    }
    return { primary: 'uk', secondary: '', mode: 'fill' };
  }

  // ---------- ITALY ----------
  if (cc === 'IT') {
    if (iso2 === 'IT-BZ') return { primary: 'de', secondary: 'it', mode: 'override' }; // South Tyrol
    if (iso2 === 'IT-AO') return { primary: 'it', secondary: 'fr', mode: 'override' }; // Aosta Valley
    if (region === 'Sardegna') return { primary: 'it', secondary: 'sc', mode: 'override' };
    if (region === 'Sicily') return { primary: 'it', secondary: 'scn', mode: 'override' };
    if (region === 'Veneto') return { primary: 'it', secondary: 'vec', mode: 'override' };
    if (region === 'Lombardia') return { primary: 'it', secondary: 'lmo', mode: 'override' };
    return { primary: 'it', secondary: '', mode: 'fill' };
  }

  // ---------- FINLAND & ÅLAND ----------
  if (cc === 'AX' || iso2 === 'FI-12') {
    return { primary: 'sv', secondary: 'fi', mode: 'override' };
  }
  if (cc === 'FI') {
    return { primary: 'fi', secondary: '', mode: 'fill' };
  }

  // ---------- SRI LANKA ----------
  if (cc === 'LK') {
    if (region === 'Uturu paḷāta' || region === 'Næ̆gĕnahira paḷāta') {
      return { primary: 'ta', secondary: 'si', mode: 'override' };
    }
    return { primary: 'si', secondary: '', mode: 'fill' };
  }

  // ---------- PAKISTAN (Census Provinces) ----------
  if (cc === 'PK') {
    if (iso2 === 'PK-PB') return { primary: 'lah', secondary: 'ur', mode: 'override', preserveCodes: new Set(['skr']) };
    if (iso2 === 'PK-SD') return { primary: 'sd', secondary: 'ur', mode: 'override' };
    if (iso2 === 'PK-KP' || iso2 === 'PK-TA') return { primary: 'ps', secondary: '', mode: 'override', preserveCodes: new Set(['hno', 'khw']) };
    if (iso2 === 'PK-BA') return { primary: 'bal', secondary: 'ps', mode: 'override', preserveCodes: new Set(['brh', 'ps']) };
    return { primary: 'ur', secondary: '', mode: 'fill' };
  }

  // ---------- CHINA (Autonomous Regions & Major Regional Varieties) ----------
  if (cc === 'CN') {
    if (iso2 === 'CN-XZ') return { primary: 'bo', secondary: 'zh', mode: 'override' }; // Tibet
    if (iso2 === 'CN-XJ') return { primary: 'ug', secondary: 'zh', mode: 'override', preserveCodes: new Set(['kk', 'mn']) }; // Xinjiang
    if (iso2 === 'CN-GD') return { primary: 'yue', secondary: 'zh', mode: 'override', preserveCodes: new Set(['hak', 'nan']) }; // Guangdong: Cantonese
    if (iso2 === 'CN-SH' || iso2 === 'CN-ZJ') return { primary: 'wuu', secondary: 'zh', mode: 'override' }; // Wu Chinese
    if (iso2 === 'CN-FJ') return { primary: 'nan', secondary: 'zh', mode: 'override', preserveCodes: new Set(['hak']) }; // Min Nan
    if (iso2 === 'CN-HN') return { primary: 'hsn', secondary: 'zh', mode: 'override' }; // Xiang Chinese
    if (iso2 === 'CN-GX') return { primary: 'za', secondary: 'yue', mode: 'fill', addSecondary: true }; // Guangxi: Zhuang / Cantonese / Mandarin
    return { primary: 'zh', secondary: '', mode: 'fill' };
  }

  // ---------- SOUTH AFRICA (Stats SA Census Provinces) ----------
  if (cc === 'ZA') {
    const ZA_PROVS = {
      'ZA-NL': { primary: 'zu', secondary: 'en', mode: 'override' },
      'ZA-EC': { primary: 'xh', secondary: 'af', mode: 'override' },
      'ZA-WC': { primary: 'af', secondary: 'en', mode: 'override', preserveCodes: new Set(['xh']) },
      'ZA-NC': { primary: 'af', secondary: 'tn', mode: 'override', preserveCodes: new Set(['tn']) },
      'ZA-NW': { primary: 'tn', secondary: 'af', mode: 'override' },
      'ZA-FS': { primary: 'st', secondary: 'af', mode: 'override' },
      'ZA-LP': { primary: 'nso', secondary: 'ts', mode: 'override', preserveCodes: new Set(['ts', 've']) },
      'ZA-MP': { primary: 'ss', secondary: 'zu', mode: 'override', preserveCodes: new Set(['zu', 'nr']) },
      'ZA-GT': { primary: 'zu', secondary: 'en', mode: 'override' },
    };
    return ZA_PROVS[iso2] || null;
  }

  // ---------- UNITED STATES ----------
  if (cc === 'US') {
    const highSpanish = new Set(['US-NM', 'US-CA', 'US-TX', 'US-AZ', 'US-FL', 'US-NV', 'US-NY']);
    if (highSpanish.has(iso2)) {
      return { primary: 'en', secondary: 'es', mode: 'fill', addSecondary: true };
    }
    return { primary: 'en', secondary: '', mode: 'fill' };
  }

  // ---------- RUSSIA (Ethnic Republics + Sparse Siberia Fill) ----------
  if (cc === 'RU') {
    const RU_REPUBLICS = {
      'RU-TA': { primary: 'tt', secondary: 'ru', mode: 'override' },
      'RU-BA': { primary: 'ba', secondary: 'ru', mode: 'override' },
      'RU-CE': { primary: 'ce', secondary: 'ru', mode: 'override' },
      'RU-IN': { primary: 'inh', secondary: 'ru', mode: 'override' },
      'RU-TY': { primary: 'tyv', secondary: 'ru', mode: 'override' },
      'RU-SA': { primary: 'sah', secondary: 'ru', mode: 'fill', addSecondary: true },
      'RU-CU': { primary: 'cv', secondary: 'ru', mode: 'override' },
      'RU-DA': { primary: 'av', secondary: 'ru', mode: 'fill', addSecondary: true },
    };
    return RU_REPUBLICS[iso2] || { primary: 'ru', secondary: '', mode: 'fill' };
  }

  // ---------- SPARSE-INTERIOR COUNTRIES (fill unmapped desert/outback/rainforest with country primary, keeping IMB indigenous polygons) ----------
  const SPARSE_FILL = {
    AU: 'en',
    BR: 'pt',
    AR: 'es',
    CL: 'es',
    MX: 'es',
    PE: 'es',
    CO: 'es',
    VE: 'es',
    KZ: 'kk',
    DZ: 'ar',
    LY: 'ar',
    EG: 'ar',
    SA: 'ar',
    OM: 'ar',
    MR: 'ar',
    SD: 'ar',
    GL: 'kl',
    IS: 'is',
    NO: 'no',
    SE: 'sv',
    FR: 'fr',
    DE: 'de',
    PL: 'pl',
    RO: 'ro',
    JP: 'ja',
    KR: 'ko',
    NZ: 'en',
  };
  if (SPARSE_FILL[cc]) {
    return { primary: SPARSE_FILL[cc], secondary: '', mode: 'fill' };
  }

  return null;
}

// Supplemental canonical metadata for regional Admin-1 & South Asian languages absent from CLDR's top-spoken table
// (prevents caste/religious IMB group names from leaking as language labels and keeps distinct regional languages separate)
const EXTRA_LANG_META = {
  lus: { name: 'Mizo', family: 'Sino-Tibetan', color: '#e0604c', iso3: 'lus' },
  lbj: { name: 'Ladakhi', family: 'Sino-Tibetan', color: '#d45870', iso3: 'lbj' },
  trp: { name: 'Kokborok', family: 'Sino-Tibetan', color: '#d86c58', iso3: 'trp' },
  sip: { name: 'Sikkimese', family: 'Sino-Tibetan', color: '#cf5a68', iso3: 'sip' },
  gbm: { name: 'Garhwali', family: 'Indo-European', color: '#d98842', iso3: 'gbm' },
  bft: { name: 'Balti', family: 'Sino-Tibetan', color: '#c85e78', iso3: 'bft' },
  dhd: { name: 'Dhundari', family: 'Indo-European', color: '#e6a83a', iso3: 'dhd', preferDirect: true },
  mup: { name: 'Malvi', family: 'Indo-European', color: '#c45e38', iso3: 'mup', preferDirect: true },
  bgq: { name: 'Bagri', family: 'Indo-European', color: '#e0be4c', iso3: 'bgq', preferDirect: true },
  bns: { name: 'Bundeli', family: 'Indo-European', color: '#cf5842', iso3: 'bns' },
  anp: { name: 'Angika', family: 'Indo-European', color: '#e39658', iso3: 'anp' },
  kfs: { name: 'Bilaspuri Pahari', family: 'Indo-European', color: '#cfa346', iso3: 'kfs' },
  mjl: { name: 'Mandeali', family: 'Indo-European', color: '#bf7c48', iso3: 'mjl' },
  cdh: { name: 'Chambeali', family: 'Indo-European', color: '#d9a85c', iso3: 'cdh' },
  kfx: { name: 'Kullu Pahari', family: 'Indo-European', color: '#c29242', iso3: 'kfx' },
  gbk: { name: 'Gaddi', family: 'Indo-European', color: '#dba952', iso3: 'gbk' },
  kfk: { name: 'Kinnauri', family: 'Sino-Tibetan', color: '#c95f76', iso3: 'kfk' },
  cdn: { name: 'Chaudangsi', family: 'Sino-Tibetan', color: '#ba637c', iso3: 'cdn' },
  tkb: { name: 'Buksa', family: 'Indo-European', color: '#c77f4e', iso3: 'tkb' },
  scl: { name: 'Shina', family: 'Indo-European', color: '#b87654', iso3: 'scl' },
  vav: { name: 'Varli', family: 'Indo-European', color: '#d46648', iso3: 'vav' },
  hlb: { name: 'Halbi', family: 'Indo-European', color: '#df8c48', iso3: 'hlb' },
  bgw: { name: 'Bhatri', family: 'Indo-European', color: '#c46246', iso3: 'bgw' },
  bdv: { name: 'Bodo Parja', family: 'Indo-European', color: '#d98a58', iso3: 'bdv' },
  kyw: { name: 'Kudmali', family: 'Indo-European', color: '#cf964a', iso3: 'kyw' },
  mkb: { name: 'Mal Paharia', family: 'Indo-European', color: '#ba7748', iso3: 'mkb' },
  rtw: { name: 'Rathawi', family: 'Indo-European', color: '#d88b48', iso3: 'rtw' },
  cdi: { name: 'Chodri', family: 'Indo-European', color: '#cf9546', iso3: 'cdi' },
  gas: { name: 'Garasia', family: 'Indo-European', color: '#de9d46', iso3: 'gas' },
  unx: { name: 'Munda', family: 'Austroasiatic', color: '#45b874', iso3: 'unx' },
  srb: { name: 'Sora', family: 'Austroasiatic', color: '#3aa668', iso3: 'srb' },
  kfq: { name: 'Korku', family: 'Austroasiatic', color: '#54c47a', iso3: 'kfq' },
  khr: { name: 'Kharia', family: 'Austroasiatic', color: '#3fb382', iso3: 'khr' },
  bfw: { name: 'Bonda (Gadaba)', family: 'Austroasiatic', color: '#349c6e', iso3: 'bfw' },
  jun: { name: 'Juang', family: 'Austroasiatic', color: '#4ec496', iso3: 'jun' },
  pbv: { name: 'Pnar', family: 'Austroasiatic', color: '#58b884', iso3: 'pbv' },
  kxv: { name: 'Kuvi', family: 'Dravidian', color: '#c9528b', iso3: 'kxv' },
  mrr: { name: 'Maria Gondi', family: 'Dravidian', color: '#b856a8', iso3: 'mrr' },
  pch: { name: 'Pardhan Gondi', family: 'Dravidian', color: '#d660a0', iso3: 'pch' },
  kfb: { name: 'Kolami', family: 'Dravidian', color: '#a8559e', iso3: 'kfb' },
  kff: { name: 'Koya', family: 'Dravidian', color: '#e06c8e', iso3: 'kff' },
  kfc: { name: 'Konda-Dora', family: 'Dravidian', color: '#c44b7a', iso3: 'kfc' },
  yeu: { name: 'Yerukula', family: 'Dravidian', color: '#d45a9e', iso3: 'yeu' },
  uki: { name: 'Kui', family: 'Dravidian', color: '#b44c8c', iso3: 'uki' },
  adi: { name: 'Adi', family: 'Sino-Tibetan', color: '#d95b5b', iso3: 'adi' },
  adl: { name: 'Galo', family: 'Sino-Tibetan', color: '#e06e5a', iso3: 'adl' },
  mrg: { name: 'Mishing', family: 'Sino-Tibetan', color: '#cf5368', iso3: 'mrg' },
  ria: { name: 'Riang (Bru)', family: 'Sino-Tibetan', color: '#d66574', iso3: 'ria' },
  nbu: { name: 'Rongmei Naga', family: 'Sino-Tibetan', color: '#cc5260', iso3: 'nbu' },
  rah: { name: 'Rabha', family: 'Sino-Tibetan', color: '#c45c7a', iso3: 'rah' },
  ajz: { name: 'Amri Karbi', family: 'Sino-Tibetan', color: '#db636e', iso3: 'ajz' },
  mjw: { name: 'Karbi', family: 'Sino-Tibetan', color: '#d45a6a', iso3: 'mjw' },
  pck: { name: 'Paite', family: 'Sino-Tibetan', color: '#e36b64', iso3: 'pck' },
  tgj: { name: 'Tagin', family: 'Sino-Tibetan', color: '#c95058', iso3: 'tgj' },
  tcz: { name: 'Thadou Kuki', family: 'Sino-Tibetan', color: '#db5860', iso3: 'tcz' },
  nzm: { name: 'Zeme Naga', family: 'Sino-Tibetan', color: '#c74c5e', iso3: 'nzm' },
  nst: { name: 'Tangsa', family: 'Sino-Tibetan', color: '#d96352', iso3: 'nst' },
  nnp: { name: 'Wancho', family: 'Sino-Tibetan', color: '#cf584c', iso3: 'nnp' },
  xac: { name: 'Kachari', family: 'Sino-Tibetan', color: '#cc647a', iso3: 'xac' },
  aio: { name: 'Aiton', family: 'Tai-Kadai', color: '#b478d6', iso3: 'aio' },
  mgp: { name: 'Eastern Magar', family: 'Sino-Tibetan', color: '#c96272', iso3: 'mgp' },
};

function main() {
  downloadIfMissing(ADMIN1_URL, ADMIN1_FILE);

  const langsAtlas = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'languages', 'countries_languages.json'), 'utf8'));
  const imbMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'ethno', 'imb2026.json'), 'utf8'));
  const world3 = decodePng(path.join(ROOT, 'public', 'world', '3.png'));
  const imb3 = decodePng(path.join(ROOT, 'public', 'ethno', 'imb2026', '3.png'));
  const admin1Geo = JSON.parse(fs.readFileSync(ADMIN1_FILE, 'utf8'));

  if (world3.width !== W3 || world3.height !== H3 || imb3.width !== W3 || imb3.height !== H3) {
    throw new Error(`Unexpected raster size: world=${world3.width}x${world3.height}, imb=${imb3.width}x${imb3.height}, expected ${W3}x${H3}`);
  }

  const iso3ToLang = langsAtlas.iso3ToLang || {};
  const cldrLangs = langsAtlas.languages || {};
  const cldrFamilies = langsAtlas.families || {};
  const imbGroups = imbMeta.groups || [];
  const imbCombos = imbMeta.combos || [];
  const imbFamilies = imbMeta.families || [];

  // Registry of region languages indexed 1..N (max 4095 for 12-bit packing)
  // Entry format: [code, name, family, color, iso3]
  const langEntries = [];
  const keyToIdx = new Map(); // canonical key (CLDR code or `iso:<iso3>`) -> 1..N

  function registerLangByCode(code, fallbackMeta = null) {
    if (!code) return 0;
    const existing = keyToIdx.get(code);
    if (existing) return existing;
    const cldr = cldrLangs[code];
    const extra = EXTRA_LANG_META[code];
    let name;
    let family;
    let color;
    let iso3;
    if (cldr) {
      name = cldr.name;
      family = cldr.family;
      color = cldr.color;
      iso3 = cldr.iso3 || (code.length === 3 ? code : '');
    } else if (extra) {
      name = extra.name;
      family = extra.family;
      color = extra.color;
      iso3 = extra.iso3;
    } else if (fallbackMeta) {
      name = fallbackMeta.name;
      family = fallbackMeta.family;
      color = fallbackMeta.color;
      iso3 = fallbackMeta.iso3 || '';
    } else {
      return 0;
    }
    const idx = langEntries.length + 1;
    if (idx > 65535) throw new Error('Exceeded 16-bit pre-compaction language index cap');
    langEntries.push([code, name, family, color, iso3]);
    keyToIdx.set(code, idx);
    return idx;
  }

  // Pre-register all CLDR languages so their indices are deterministic and compact
  for (const code of Object.keys(cldrLangs)) {
    registerLangByCode(code);
  }
  for (const code of Object.keys(EXTRA_LANG_META)) {
    registerLangByCode(code);
  }

  // Map every IMB groupId (1..G) -> canonical language index (1..N)
  const imbGroupToLangIdx = new Uint16Array(imbGroups.length + 1);
  const imbGroupLogPop = new Float32Array(imbGroups.length + 1);
  for (let i = 0; i < imbGroups.length; i++) {
    const gid = i + 1;
    const g = imbGroups[i];
    const iso3 = (g[3] || '').toLowerCase();
    const famIdx = g[2];
    const famName = famIdx >= 0 && imbFamilies[famIdx] ? imbFamilies[famIdx].name : 'Unclassified';
    const extraDirect = iso3 ? EXTRA_LANG_META[iso3] : null;
    const cldrCode = iso3 ? (iso3ToLang[iso3] || '') : '';
    let lIdx = 0;
    if (extraDirect?.preferDirect) {
      lIdx = registerLangByCode(iso3);
    } else if (cldrCode && cldrLangs[cldrCode]) {
      lIdx = registerLangByCode(cldrCode);
    } else if (extraDirect) {
      lIdx = registerLangByCode(iso3);
    } else if (iso3) {
      const key = `iso:${iso3}`;
      lIdx = keyToIdx.get(key) || 0;
      if (!lIdx) {
        const famColor = cldrFamilies[famName]?.color || g[6] || '#7c6a96';
        lIdx = registerLangByCode(key, {
          name: g[0],
          family: famName,
          color: g[6] || famColor,
          iso3,
        });
      }
    }
    imbGroupToLangIdx[gid] = lIdx;
    const pop = Number(g[11]) || 0;
    imbGroupLogPop[gid] = pop > 0 ? Math.log10(pop + 10) : 1.0;
  }

  // Precompute language-aggregated [primaryIdx, secondaryIdx] for every IMB signature (1..G+C)
  // Aggregating by language prevents single pan-national caste/religious groups (e.g. Shaikh Urdu)
  // from overriding fragmented regional majority languages (e.g. Marathi, Gujarati, Kannada, Konkani).
  const totalSigs = imbGroups.length + imbCombos.length;
  const sigPrimary = new Uint16Array(totalSigs + 1);
  const sigSecondary = new Uint16Array(totalSigs + 1);

  for (let gid = 1; gid <= imbGroups.length; gid++) {
    sigPrimary[gid] = imbGroupToLangIdx[gid];
  }

  const scoreByLang = new Map();
  const countByLang = new Map();
  for (let c = 0; c < imbCombos.length; c++) {
    const members = imbCombos[c];
    const sigId = imbGroups.length + 1 + c;
    scoreByLang.clear();
    countByLang.clear();
    for (let m = 0; m < members.length; m++) {
      const gid = members[m];
      const lIdx = imbGroupToLangIdx[gid];
      if (!lIdx) continue;
      countByLang.set(lIdx, (countByLang.get(lIdx) || 0) + 1);
      // Weight: each distinct community speaking the language contributes strongly,
      // with mild log-population tie-breaking so majorities win without pan-national outliers dominating
      const weight = 1.0 + 0.14 * imbGroupLogPop[gid] + (m === 0 ? 0.15 : 0);
      scoreByLang.set(lIdx, (scoreByLang.get(lIdx) || 0) + weight);
    }
    let best1 = 0;
    let best1Score = -1;
    let best2 = 0;
    let best2Score = -1;
    for (const [lIdx, sc] of scoreByLang) {
      if (sc > best1Score) {
        best2 = best1;
        best2Score = best1Score;
        best1 = lIdx;
        best1Score = sc;
      } else if (sc > best2Score) {
        best2 = lIdx;
        best2Score = sc;
      }
    }
    sigPrimary[sigId] = best1;
    sigSecondary[sigId] = best2;
  }

  // Step 1: Initialize Level 3 grid from IMB 2026 language-aggregated signatures
  const totalPx = W3 * H3;
  const primGrid = new Uint16Array(totalPx);
  const secGrid = new Uint16Array(totalPx);
  const sigGrid = new Uint32Array(totalPx);
  const wCh = world3.channels;
  const iCh = imb3.channels;
  const wData = world3.data;
  const iData = imb3.data;

  // Also precompute deduplicated [lIdx, bestRank] list per IMB signature and global pixel footprint
  // so Admin-1 states with `regionalCodes` (like India) can surface authentic regional/indigenous
  // languages buried beneath stacked pan-state caste polygons.
  const sigLangEntries = new Array(totalSigs + 1);
  for (let gid = 1; gid <= imbGroups.length; gid++) {
    const lIdx = imbGroupToLangIdx[gid];
    if (lIdx) sigLangEntries[gid] = [[lIdx, 0]];
  }
  for (let c = 0; c < imbCombos.length; c++) {
    const members = imbCombos[c];
    const sigId = imbGroups.length + 1 + c;
    const firstRank = new Map();
    for (let m = 0; m < members.length; m++) {
      const lIdx = imbGroupToLangIdx[members[m]];
      if (lIdx && !firstRank.has(lIdx)) firstRank.set(lIdx, m);
    }
    if (firstRank.size > 0) sigLangEntries[sigId] = [...firstRank.entries()];
  }

  const langGlobalPresence = new Uint32Array(langEntries.length + 1);
  for (let p = 0; p < totalPx; p++) {
    const cid = wData[p * wCh + 2];
    if (cid === 0) continue; // water
    const io = p * iCh;
    const sig = ((iData[io + 2] & 0x0f) << 16) | (iData[io] << 8) | iData[io + 1];
    if (sig > 0 && sig <= totalSigs) {
      sigGrid[p] = sig;
      primGrid[p] = sigPrimary[sig];
      secGrid[p] = sigSecondary[sig];
      const entries = sigLangEntries[sig];
      if (entries) {
        for (let k = 0; k < entries.length; k++) {
          langGlobalPresence[entries[k][0]]++;
        }
      }
    }
  }

  // Step 2: Apply Natural Earth 10m Admin-1 authoritative census language layer
  let appliedAdminFeatures = 0;
  let overriddenPixels = 0;
  let filledPixels = 0;
  const adminOverrideMask = new Uint8Array(totalPx);

  function resolveCodeSet(codeSet) {
    if (!codeSet || codeSet.size === 0) return null;
    const out = new Set();
    for (const code of codeSet) {
      const cldrMapped = EXTRA_LANG_META[code]?.preferDirect ? code : (iso3ToLang[code] || code);
      const idx = keyToIdx.get(code) || keyToIdx.get(cldrMapped) || keyToIdx.get(`iso:${code}`);
      if (idx) out.add(idx);
    }
    return out.size > 0 ? out : null;
  }

  for (const feat of admin1Geo.features || []) {
    const rule = resolveAdmin1Rule(feat.properties || {});
    if (!rule) continue;
    const pIdx = registerLangByCode(rule.primary);
    const sIdx = rule.secondary ? registerLangByCode(rule.secondary) : 0;
    if (!pIdx) continue;

    const preserveSet = resolveCodeSet(rule.preserveCodes);
    const regionalSet = resolveCodeSet(rule.regionalCodes);
    const top2OnlySet = resolveCodeSet(rule.top2OnlyCodes);

    appliedAdminFeatures++;
    rasterizeGeoJsonFeature(feat.geometry, W3, H3, (y, x0, x1) => {
      const rowOff = y * W3;
      for (let x = x0; x <= x1; x++) {
        const p = rowOff + x;
        if (wData[p * wCh + 2] === 0) continue; // clip cleanly to terrain land mask

        const curP = primGrid[p];
        const curS = secGrid[p];

        if (rule.mode === 'override') {
          adminOverrideMask[p] = 1;

          // Rich sub-state regional & indigenous language surfacing (e.g. India):
          // inspect the full IMB combo at this voxel so stacked pan-state caste polygons don't bury local languages.
          if (regionalSet) {
            const sig = sigGrid[p];
            const entries = sig ? sigLangEntries[sig] : null;
            if (entries) {
              let bestReg = 0;
              let bestScore = -1e9;
              let secondReg = 0;
              let secondScore = -1e9;
              for (let k = 0; k < entries.length; k++) {
                const [lIdx, rank] = entries[k];
                if (!regionalSet.has(lIdx)) continue;
                if (top2OnlySet && top2OnlySet.has(lIdx) && rank > 1) continue;
                // Prefer localized homelands (smaller global footprint) and higher combo prominence
                const footprint = Math.max(1, langGlobalPresence[lIdx]);
                const score = -Math.log10(footprint) * 1.45 - rank * 0.42 + (lIdx === curP ? 0.55 : 0);
                if (score > bestScore) {
                  secondReg = bestReg;
                  secondScore = bestScore;
                  bestReg = lIdx;
                  bestScore = score;
                } else if (score > secondScore) {
                  secondReg = lIdx;
                  secondScore = score;
                }
              }
              if (bestReg > 0) {
                primGrid[p] = bestReg;
                secGrid[p] = bestReg !== pIdx ? pIdx : (secondReg || (sIdx !== bestReg ? sIdx : 0));
                overriddenPixels++;
                continue;
              }
            }
          }

          if (preserveSet && curP > 0 && preserveSet.has(curP)) {
            // Keep preserved authentic regional/indigenous language as primary, attach state language as secondary
            if (!curS && pIdx !== curP) secGrid[p] = pIdx;
            continue;
          }
          if (preserveSet && curS > 0 && preserveSet.has(curS)) {
            // A preserved minority (e.g. Konkani on coastal Karnataka/Maharashtra) was in secondary -> keep it visible!
            primGrid[p] = pIdx;
            secGrid[p] = curS !== pIdx ? curS : sIdx;
            overriddenPixels++;
            continue;
          }
          primGrid[p] = pIdx;
          secGrid[p] = sIdx !== pIdx ? sIdx : 0;
          overriddenPixels++;
        } else if (rule.mode === 'fill') {
          if (curP === 0) {
            primGrid[p] = pIdx;
            secGrid[p] = sIdx !== pIdx ? sIdx : 0;
            filledPixels++;
          } else if (rule.addSecondary && sIdx > 0 && curP !== sIdx && curS === 0) {
            secGrid[p] = sIdx;
          }
        }
      }
    });
  }

  // Step 2b: Seal 1-pixel estuary / coastal slivers where Natural Earth 10m coastline sits
  // 1 voxel inland of world/3.png (e.g. St. Lawrence at Quebec City, South Goa coast, Frobisher Bay).
  // Pass A: Seal enclosed non-overridden pixels surrounded on >=3 orthogonal sides by the same override language
  // Pass B: Dilate same-country mapped pixels into unmapped coastal slivers (4 passes) before country fallback
  const dirs = [-1, 1, -W3, W3];
  for (let pass = 0; pass < 3; pass++) {
    const patchP = [];
    const patchS = [];
    const patchIdx = [];
    for (let y = 1; y < H3 - 1; y++) {
      const rowOff = y * W3;
      for (let x = 1; x < W3 - 1; x++) {
        const p = rowOff + x;
        if (adminOverrideMask[p]) continue;
        const cid = wData[p * wCh + 2];
        if (cid === 0) continue;
        // Count orthogonal same-country neighbors that were set by Admin-1 override
        let bestP = 0;
        let bestS = 0;
        let bestCnt = 0;
        let ovNeighbors = 0;
        for (let d = 0; d < 4; d++) {
          const np = p + dirs[d];
          if (!adminOverrideMask[np] || wData[np * wCh + 2] !== cid) continue;
          ovNeighbors++;
          const v = primGrid[np];
          if (!v) continue;
          let cnt = 0;
          for (let d2 = 0; d2 < 4; d2++) {
            const np2 = p + dirs[d2];
            if (adminOverrideMask[np2] && wData[np2 * wCh + 2] === cid && primGrid[np2] === v) cnt++;
          }
          if (cnt > bestCnt) {
            bestCnt = cnt;
            bestP = v;
            bestS = secGrid[np];
          }
        }
        // Seal if surrounded on >=3 sides OR if coastal sliver (primGrid===0) touching >=1 same-country override neighbor
        if (bestP > 0 && (bestCnt >= 3 || (primGrid[p] === 0 && ovNeighbors >= 1))) {
          patchIdx.push(p);
          patchP.push(bestP);
          patchS.push(bestS);
        }
      }
    }
    if (patchIdx.length === 0) break;
    for (let i = 0; i < patchIdx.length; i++) {
      const p = patchIdx[i];
      primGrid[p] = patchP[i];
      secGrid[p] = patchS[i];
      adminOverrideMask[p] = 1;
    }
  }

  // Pass B: Same-country coastal dilation for any remaining unmapped (0) land pixels
  for (let pass = 0; pass < 4; pass++) {
    const patchIdx = [];
    const patchP = [];
    const patchS = [];
    for (let y = 1; y < H3 - 1; y++) {
      const rowOff = y * W3;
      for (let x = 1; x < W3 - 1; x++) {
        const p = rowOff + x;
        if (primGrid[p] !== 0) continue;
        const cid = wData[p * wCh + 2];
        if (cid === 0) continue;
        for (let d = 0; d < 4; d++) {
          const np = p + dirs[d];
          if (wData[np * wCh + 2] === cid && primGrid[np] > 0) {
            patchIdx.push(p);
            patchP.push(primGrid[np]);
            patchS.push(secGrid[np]);
            break;
          }
        }
      }
    }
    if (patchIdx.length === 0) break;
    for (let i = 0; i < patchIdx.length; i++) {
      const p = patchIdx[i];
      primGrid[p] = patchP[i];
      secGrid[p] = patchS[i];
    }
  }

  // Step 3: Fill any remaining unmapped inhabited country pixels (micro-states / tiny islands)
  // with the country's CLDR primary language so inhabited nations never show broken holes
  const countryPrimaryIdx = new Uint16Array(256);
  for (const rec of Object.values(langsAtlas.countries || {})) {
    if (rec.id > 0 && rec.id < 256 && rec.primaryLanguage?.code) {
      countryPrimaryIdx[rec.id] = registerLangByCode(rec.primaryLanguage.code);
    }
  }
  let countryFallbackPixels = 0;
  for (let p = 0; p < totalPx; p++) {
    if (primGrid[p] !== 0) continue;
    const cid = wData[p * wCh + 2];
    if (cid > 0 && countryPrimaryIdx[cid] > 0) {
      primGrid[p] = countryPrimaryIdx[cid];
      countryFallbackPixels++;
    }
  }

  // Step 4: Compact language palette to only languages actually referenced in Level 3
  // (and guarantee <= 4095 entries for 12-bit RGB packing by prioritizing CLDR/Admin-1 + highest-coverage languages)
  const primCounts = new Uint32Array(langEntries.length + 1);
  const usedCounts = new Uint32Array(langEntries.length + 1);
  for (let p = 0; p < totalPx; p++) {
    if (primGrid[p] > 0) {
      primCounts[primGrid[p]]++;
      usedCounts[primGrid[p]]++;
    }
    if (secGrid[p] > 0) usedCounts[secGrid[p]]++;
  }
  const activeIndices = [];
  for (let i = 1; i <= langEntries.length; i++) {
    if (usedCounts[i] > 0) activeIndices.push(i);
  }
  let keptIndices = activeIndices;
  if (activeIndices.length > 4095) {
    // Keep all canonical CLDR / EXTRA_LANG_META codes first, then rank remaining by primary+total pixel count
    activeIndices.sort((a, b) => {
      const aCanonical = !langEntries[a - 1][0].startsWith('iso:') ? 1 : 0;
      const bCanonical = !langEntries[b - 1][0].startsWith('iso:') ? 1 : 0;
      if (aCanonical !== bCanonical) return bCanonical - aCanonical;
      if (primCounts[b] !== primCounts[a]) return primCounts[b] - primCounts[a];
      return usedCounts[b] - usedCounts[a];
    });
    keptIndices = activeIndices.slice(0, 4095).sort((a, b) => a - b);
    console.log(`  Compacted ${activeIndices.length} active regional languages to 12-bit cap (4095)`);
  }
  const oldToNew = new Uint16Array(langEntries.length + 1);
  const compactLangs = [];
  for (const oldIdx of keptIndices) {
    const nextIdx = compactLangs.length + 1;
    oldToNew[oldIdx] = nextIdx;
    compactLangs.push(langEntries[oldIdx - 1]);
  }
  for (let p = 0; p < totalPx; p++) {
    if (primGrid[p] > 0) primGrid[p] = oldToNew[primGrid[p]];
    if (secGrid[p] > 0) secGrid[p] = oldToNew[secGrid[p]];
  }

  // Helper to pack [prim, sec] arrays into RGB PNG buffer
  function writeLevelPng(level, w, h, pArr, sArr) {
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const pVal = pArr[i] & 0x0fff;
      const sVal = sArr[i] & 0x0fff;
      const o = i * 3;
      rgb[o] = (pVal >>> 4) & 0xff;
      rgb[o + 1] = ((pVal & 0x0f) << 4) | ((sVal >>> 8) & 0x0f);
      rgb[o + 2] = sVal & 0xff;
    }
    const outPath = path.join(OUT_DIR, `${level}.png`);
    writeRgbPng(outPath, w, h, rgb);
    return (fs.statSync(outPath).size / 1024).toFixed(1);
  }

  // Write Level 3 and downsample 2x2 majority vote to Levels 2, 1, 0
  const sizes = {};
  sizes[3] = writeLevelPng(3, W3, H3, primGrid, secGrid);

  let prevP = primGrid;
  let prevS = secGrid;
  let prevW = W3;
  let prevH = H3;

  for (let lvl = MAX_LEVEL - 1; lvl >= 0; lvl--) {
    const w = prevW >> 1;
    const h = prevH >> 1;
    const curP = new Uint16Array(w * h);
    const curS = new Uint16Array(w * h);
    for (let y = 0; y < h; y++) {
      const py0 = (y << 1) * prevW;
      const py1 = py0 + prevW;
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        const px = x << 1;
        const p0 = prevP[py0 + px];
        const p1 = prevP[py0 + px + 1];
        const p2 = prevP[py1 + px];
        const p3 = prevP[py1 + px + 1];

        // Pick majority non-zero primary across 2x2 children
        const vals = [p0, p1, p2, p3];
        let winP = 0;
        let winCount = 0;
        for (let a = 0; a < 4; a++) {
          const v = vals[a];
          if (v === 0) continue;
          let c = 1;
          for (let b = a + 1; b < 4; b++) if (vals[b] === v) c++;
          if (c > winCount) {
            winCount = c;
            winP = v;
          }
        }
        curP[rowOff + x] = winP;

        // Pick best distinct secondary across children (either a runner-up primary or child's secondary)
        let winS = 0;
        for (let a = 0; a < 4; a++) {
          const v = vals[a];
          if (v > 0 && v !== winP) {
            winS = v;
            break;
          }
        }
        if (winS === 0) {
          const sVals = [prevS[py0 + px], prevS[py0 + px + 1], prevS[py1 + px], prevS[py1 + px + 1]];
          for (let a = 0; a < 4; a++) {
            if (sVals[a] > 0 && sVals[a] !== winP) {
              winS = sVals[a];
              break;
            }
          }
        }
        curS[rowOff + x] = winS;
      }
    }
    sizes[lvl] = writeLevelPng(lvl, w, h, curP, curS);
    prevP = curP;
    prevS = curS;
    prevW = w;
    prevH = h;
  }

  const metaOut = {
    meta: {
      maxLevel: MAX_LEVEL,
      languageCount: compactLangs.length,
      admin1FeaturesApplied: appliedAdminFeatures,
      sources: 'Natural Earth 10m Admin-1 + National Census + IMB 2026 (Language-Aggregated) + CLDR v49 + SIL ISO 639-3',
    },
    // [code, name, family, color, iso3]
    languages: compactLangs,
  };
  fs.writeFileSync(OUT_META, JSON.stringify(metaOut));
  const metaKb = (fs.statSync(OUT_META).size / 1024).toFixed(1);

  console.log(`Built ${OUT_META} (${metaKb} KB) | ${compactLangs.length} regional languages`);
  console.log(`  Pyramid PNG sizes (KB): L0=${sizes[0]}, L1=${sizes[1]}, L2=${sizes[2]}, L3=${sizes[3]}`);
  console.log(`  Admin-1 features applied: ${appliedAdminFeatures} | Overridden px: ${overriddenPixels.toLocaleString()} | Filled px: ${filledPixels.toLocaleString()} | Country fallback px: ${countryFallbackPixels.toLocaleString()}`);
}

main();
