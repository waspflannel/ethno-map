/**
 * Consolidates South Asian caste/jati/sectarian splits in the Ethno-Map layers
 * (`imb2026` and `geoepr`) into authentic ethnolinguistic & indigenous peoples,
 * while leaving all non-South-Asian regions 100% untouched.
 *
 * Usage:
 *   node scripts/decaste_ethno.mjs            # apply to public/ethno/imb2026 and geoepr
 *   node scripts/decaste_ethno.mjs --dry-run  # inspect results without writing files
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY_RUN = process.argv.includes('--dry-run');
const MAX_LEVEL = 3;

// ---------- Pure-Node lossless PNG codec (matches build_ethno.mjs) ----------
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
function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function writeRgbPng(filePath, w, h, rgb) {
  const stride = w * 3;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 1; // Sub filter
    const srcOff = y * stride;
    raw[rowOff + 1] = rgb[srcOff];
    raw[rowOff + 2] = rgb[srcOff + 1];
    raw[rowOff + 3] = rgb[srcOff + 2];
    for (let i = 3; i < stride; i++) {
      raw[rowOff + 1 + i] = (rgb[srcOff + i] - rgb[srcOff + i - 3]) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
}
function decodePng(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8, w = 0, h = 0, ct = 0;
  const idats = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    if (type === 'IHDR') {
      w = buf.readUInt32BE(pos + 8);
      h = buf.readUInt32BE(pos + 12);
      ct = buf[pos + 17];
    } else if (type === 'IDAT') {
      idats.push(buf.subarray(pos + 8, pos + 8 + len));
    } else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const ch = ct === 6 ? 4 : ct === 2 ? 3 : 1;
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const out = new Uint8Array(w * h * ch);
  const stride = w * ch;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const rs = y * (stride + 1) + 1;
    const os = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rs + i];
      const a = i >= ch ? out[os + i - ch] : 0;
      const b = y > 0 ? out[os - stride + i] : 0;
      const c = (i >= ch && y > 0) ? out[os - stride + i - ch] : 0;
      let v = x;
      if (f === 1) v = (x + a) & 255;
      else if (f === 2) v = (x + b) & 255;
      else if (f === 3) v = (x + ((a + b) >> 1)) & 255;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        v = (x + pr) & 255;
      }
      out[os + i] = v;
    }
  }
  return { w, h, ch, data: out };
}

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
      const sigs = [
        decodeSignatureRgb(srcRgb, p0),
        decodeSignatureRgb(srcRgb, p1),
        decodeSignatureRgb(srcRgb, p2),
        decodeSignatureRgb(srcRgb, p3),
      ];
      const offs = [p0, p1, p2, p3];
      let bestSig = 0, bestOff = p0, bestCnt = 0;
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

// ---------- Color helpers ----------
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

// Distinct, rich cartographic palette for major South Asian ethnolinguistic peoples
// so adjacent Indian regions read as crisply as Africa or Europe on the Ethno-Map.
const CANONICAL_COLORS = {
  'Hindi-speaking Peoples': '#e08b46',
  'Marathi': '#d66b52',
  'Telugu': '#d84f86',
  'Tamil': '#c43e78',
  'Kannadiga': '#e0649b',
  'Malayali': '#b5468d',
  'Bengali': '#e2a346',
  'Gujarati': '#d97c3a',
  'Odia': '#c99342',
  'Punjabi': '#e3b24f',
  'Assamese': '#d96b6b',
  'Kashmiri': '#d18a5c',
  'Rajasthani (Marwari)': '#e89643',
  'Mewari': '#db8139',
  'Dhundhari': '#e2a556',
  'Hadoti': '#cc7b3f',
  'Shekhawati': '#e39e54',
  'Chhattisgarhi': '#c78348',
  'Bhojpuri': '#d69747',
  'Awadhi': '#e3a652',
  'Maithili': '#cf8440',
  'Magahi': '#c27a3d',
  'Angika': '#d99e4c',
  'Haryanvi': '#e5b158',
  'Bundeli': '#cf7f44',
  'Bagheli': '#bf7a47',
  'Braj': '#e0994f',
  'Malvi': '#d48742',
  'Nimadi': '#c97c3e',
  'Dogra': '#d89b52',
  'Konkani': '#e67855',
  'Tuluva': '#d95796',
  'Kutchi': '#e08c3e',
  'Garhwali': '#cc9452',
  'Kumaoni': '#d69f5c',
  'Kangri': '#cfa157',
  'Pahari': '#c48f50',
  'Ladakhi': '#d65249',
  'Sadani (Nagpuri)': '#c78d4a',
  'Khandeshi': '#d47448',
  'Nepali': '#d98f4a',
  'Sylheti': '#d49d46',
  'Urdu-speaking Peoples': '#c9885b',
};

function colorForEthnonym(name, fallbackHex) {
  if (CANONICAL_COLORS[name]) return CANONICAL_COLORS[name];
  if (fallbackHex) return fallbackHex;
  const h = hashStr(name);
  return hslToHex((h * 137.508) % 360, 0.58, 0.54);
}

// ---------- South Asian Ethnolinguistic Consolidation Rules ----------
// Maps ISO-639-3 code (within India/Nepal/Bangladesh) -> canonical regional ethnolinguistic people name
// for caste / jati / religious-sect polygons.
const INDIA_ISO_TO_ETHNONYM = {
  hin: 'Hindi-speaking Peoples',
  mar: 'Marathi',
  tel: 'Telugu',
  tam: 'Tamil',
  kan: 'Kannadiga',
  mal: 'Malayali',
  ben: 'Bengali',
  guj: 'Gujarati',
  ory: 'Odia',
  pan: 'Punjabi',
  asm: 'Assamese',
  kas: 'Kashmiri',
  urd: 'Urdu-speaking Peoples',
  hne: 'Chhattisgarhi',
  rwr: 'Rajasthani (Marwari)',
  mtr: 'Mewari',
  dhd: 'Dhundhari',
  hoj: 'Hadoti',
  swv: 'Shekhawati',
  mai: 'Maithili',
  awa: 'Awadhi',
  bho: 'Bhojpuri',
  mag: 'Magahi',
  anp: 'Angika',
  bgc: 'Haryanvi',
  bns: 'Bundeli',
  bfy: 'Bagheli',
  bra: 'Braj',
  bjj: 'Kanauji',
  mup: 'Malvi',
  noe: 'Nimadi',
  dgo: 'Dogra',
  kfr: 'Kutchi',
  knn: 'Konkani',
  tcy: 'Tuluva',
  sck: 'Sadani (Nagpuri)',
  phr: 'Pahari',
  gbm: 'Garhwali',
  kfy: 'Kumaoni',
  xnr: 'Kangri',
  kfs: 'Bilaspuri (Pahari)',
  kfx: 'Kullui (Pahari)',
  mjl: 'Mandeali',
  srx: 'Sirmauri',
  cdh: 'Chambeali',
  pgg: 'Pangwali',
  lbj: 'Ladakhi',
  khn: 'Khandeshi',
  vah: 'Varhadi (Marathi)',
  wbr: 'Wagdi',
  bgq: 'Bagri',
  tdb: 'Kudmali',
  sjp: 'Surjapuri',
  snd: 'Sindhi',
  pnb: 'Punjabi',
  npi: 'Nepali',
  hca: 'Andamanese Settlers',
  kft: 'Kanjari',
  key: 'Kupia',
};

// Authentic indigenous / Adivasi / Scheduled Tribe / Himalayan / Northeast / distinct ethnic
// communities inside those multi-group ISO3 codes that MUST be preserved as their own peoples
// (not merged into the regional majority). Maps regex -> canonical clean name (or null to keep trimmed name).
const PRESERVED_ETHNIC_PATTERNS = [
  // Pan-Indian / Central / Eastern Adivasi & Tribal Peoples
  [/^gond\b/i, 'Gond'],
  [/^bhil(\s*\(|$)/i, 'Bhil'],
  [/^bhilala\b/i, 'Bhilala'],
  [/^santal\b/i, 'Santal'],
  [/^munda\b/i, 'Munda'],
  [/^oraon\b/i, 'Oraon'],
  [/^kisan\b/i, 'Kisan'],
  [/^kondh\b/i, 'Kondh'],
  [/^korku\b/i, 'Korku'],
  [/^baiga\b/i, 'Baiga'],
  [/^saharia\b/i, 'Saharia'],
  [/^meena\b/i, 'Meena'],
  [/^kawar\b/i, 'Kawar'],
  [/^halba\b/i, 'Halba'],
  [/^binjhwar\b|^binjhal\b/i, 'Binjhwar'],
  [/^kol\b/i, 'Kol'],
  [/^kharwar\b|^khairwar\b/i, 'Kharwar'],
  [/^bhumij/i, 'Bhumij'],
  [/^korwa\b/i, 'Korwa'],
  [/^nagesia\b/i, 'Nagesia'],
  [/^chik baraik\b/i, 'Chik Baraik'],
  [/^bedia\b/i, 'Bedia'],
  [/^bharia bhumi/i, 'Bharia'],
  [/^bhaina\b/i, 'Bhaina'],
  [/^didayi\b/i, 'Didayi'],
  [/^bondo\b|^bonda\b/i, 'Bonda'],
  [/^gadaba\b/i, 'Gadaba'],
  [/^sounti\b/i, 'Sounti'],
  [/^bathudi\b/i, 'Bathudi'],
  [/^bhumia\b/i, 'Bhumia'],
  [/^nadua shabar\b|^saora\b/i, 'Saora'],
  [/^konda reddi\b/i, 'Konda Reddi'],
  [/^konda kapu\b/i, 'Konda Kapu'],
  [/^yenadi\b/i, 'Yanadi'],
  [/^bagata\b/i, 'Bagata'],
  [/^irular\b/i, 'Irula'],
  [/^paniyan\b/i, 'Paniya'],
  [/^kurichian\b/i, 'Kurichiya'],
  [/^malai arayan\b/i, 'Malai Arayan'],
  [/^jenu kuruba\b/i, 'Jenu Kuruba'],
  [/^koli mahadev\b/i, 'Mahadev Koli'],
  [/^koli malhar\b/i, 'Malhar Koli'],
  [/^koli dhor\b/i, 'Dhor Koli'],
  [/^kokna\b/i, 'Kokna'],
  [/^andh\b/i, 'Andh'],
  [/^kathodi\b/i, 'Katkari'],
  [/^dubla\b/i, 'Dubla'],
  [/^dhodia\b/i, 'Dhodia'],
  [/^patelia\b/i, 'Patelia'],
  [/^pardhi\b/i, 'Pardhi'],
  [/^nahal\b/i, 'Nahal'],
  [/^damor\b/i, 'Damor (Bhil)'],
  [/^andamanese$/i, 'Andamanese'],
  [/^bhattra\b/i, 'Bhattra'],
  [/^bhottada\b/i, 'Bhottada'],
  [/^sauria paharia\b/i, 'Sauria Paharia'],
  [/^mal paharia\b/i, 'Mal Paharia'],
  [/^mawasi\b/i, 'Mawasi'],
  [/^agariya\b/i, 'Agariya'],
  // Northeast, Himalayan & Distinct Ethnic Peoples
  [/^ahom\b/i, 'Ahom'],
  [/^mishmi\b/i, 'Mishmi'],
  [/^khamyang\b/i, 'Khamyang'],
  [/^boro\b|^bodo\b/i, 'Bodo'],
  [/^dimasa\b/i, 'Dimasa'],
  [/^kachari\b/i, 'Kachari'],
  [/^koch\b/i, 'Koch'],
  [/^rajbanshi\b|^rajbansi\b/i, 'Rajbongshi'],
  [/^meithei\b/i, 'Meitei'],
  [/^tipera\b|^tripuri\b/i, 'Tripuri'],
  [/^jamatia\b/i, 'Jamatia'],
  [/^noatia\b/i, 'Noatia'],
  [/^ucai\b/i, 'Uchai'],
  [/^adi$/i, 'Adi'],
  [/^memba\b/i, 'Memba'],
  [/^rai$/i, 'Rai'],
  [/^newar$/i, 'Newar'],
  [/^sonowar$/i, 'Sunuwar'],
  [/^bhujel$/i, 'Bhujel'],
  [/^magar$/i, 'Magar'],
  [/^eastern tharu$/i, 'Tharu'],
  [/^gujjar\b/i, 'Gujjar'],
  [/^bakkarwal\b/i, 'Bakarwal'],
  [/^gaddi\b/i, 'Gaddi'],
  [/^kodava\b/i, 'Kodava'],
  [/^parsi$/i, 'Parsi'],
  [/^siddi$/i, 'Siddi'],
  [/^rabari$/i, 'Rabari'],
  [/^banjara\b/i, 'Banjara'],
  [/^campa$/i, 'Changpa'],
  [/^dokhpa$/i, 'Brokpa'],
  [/^brukpa$/i, 'Brokpa'],
  [/^shina$/i, 'Shina'],
  [/^pangwala$/i, 'Pangwali'],
];

// Dispersed minority groups in India that should stay in overlaps (g2+) rather than
// overriding regional/indigenous majorities as g1
const DISPERSED_IN_INDIA = new Set([
  'Urdu-speaking Peoples',
  'Banjara',
  'Parsi',
  'Siddi',
  'Andamanese Settlers',
]);

// Groups in Pakistan that are caste splits of an existing clean ethnolinguistic group
const PAKISTAN_CASTE_REMAP = {
  'Rajput (Punjabi)': 'Western Punjabis',
  'Shaikh (Punjabi)': 'Western Punjabis',
  'Teli (Punjabi)': 'Western Punjabis',
  'Shaikh (Sindhi)': 'Sindhi',
  'Rajput (Sindhi)': 'Sindhi',
  'Shaikh (Urdu)': 'Urdu',
  'Rajput (Urdu)': 'Urdu',
  'Teli (Urdu)': 'Urdu',
  'Rajput (Kashmiri)': 'Kashmiri',
  'Chandala': 'Southern Punjabis',
};

function matchPreservedEthnic(name) {
  for (const [re, canonical] of PRESERVED_ETHNIC_PATTERNS) {
    if (re.test(name)) return canonical;
  }
  return null;
}

function classifyImbGroup(raw) {
  const name = raw[0];
  const iso3 = (raw[3] || '').toLowerCase();
  const macro = raw[5] || '';

  // 1) Pakistan: only remap explicit caste polygons into existing ethnolinguistic groups
  if (macro === 'Pakistan') {
    if (PAKISTAN_CASTE_REMAP[name]) {
      return { action: 'merge_into_existing_name', targetName: PAKISTAN_CASTE_REMAP[name], macro: 'Pakistan' };
    }
    return { action: 'keep' };
  }

  // 2) Bangladesh: consolidate Bengali & Sylheti religious-sect splits into Bengali / Sylheti
  if (macro === 'Bangladesh') {
    if (iso3 === 'ben' && /bengali/i.test(name)) {
      return { action: 'consolidate', key: 'BGD:ben', name: 'Bengali', iso3: 'ben', macro: 'Bangladesh' };
    }
    if (iso3 === 'syl') {
      return { action: 'consolidate', key: 'BGD:syl', name: 'Sylheti', iso3: 'syl', macro: 'Bangladesh' };
    }
    return { action: 'keep' };
  }

  // 3) Nepal: consolidate Nepali / Maithili / Bhojpuri / Urdu / Hindi / Awadhi / Kumaoni caste splits
  if (macro === 'Nepal') {
    if (['npi', 'bho', 'mai', 'urd', 'hin', 'awa', 'kfy'].includes(iso3)) {
      const preserved = matchPreservedEthnic(name);
      if (preserved && preserved !== 'Bhujel') {
        return { action: 'consolidate', key: `NPL:eth:${preserved}`, name: preserved, iso3, macro: 'Nepal', isIndigenous: true };
      }
      if (preserved === 'Bhujel') {
        return { action: 'consolidate', key: 'NPL:eth:Bhujel', name: 'Bhujel', iso3, macro: 'Nepal', isIndigenous: false };
      }
      const ethMap = {
        npi: 'Nepali',
        bho: 'Bhojpuri',
        mai: 'Maithili',
        urd: 'Urdu-speaking Peoples',
        hin: 'Hindi-speaking Peoples',
        awa: 'Awadhi',
        kfy: 'Kumaoni',
      };
      return { action: 'consolidate', key: `NPL:${iso3}`, name: ethMap[iso3], iso3, macro: 'Nepal' };
    }
    return { action: 'keep', isIndigenous: true };
  }

  // 4) India: consolidate caste/jati/sect groups into ethnolinguistic peoples while preserving
  //    authentic indigenous/Adivasi/Northeast/Himalayan peoples!
  if (macro === 'India') {
    // Unify cross-ISO tribal duplicates so Saora/Munda/Bhil/Santal/Gond never appear twice
    if (iso3 === 'srb') {
      return { action: 'consolidate', key: 'IND:eth:Saora', name: 'Saora', iso3: 'srb', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'unx') {
      return { action: 'consolidate', key: 'IND:eth:Munda', name: 'Munda', iso3: 'unx', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'bhb' && /^bhil$/i.test(name)) {
      return { action: 'consolidate', key: 'IND:eth:Bhil', name: 'Bhil', iso3: 'bhb', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'mni') {
      return { action: 'consolidate', key: 'IND:eth:Meitei', name: 'Meitei', iso3: 'mni', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'kfa') {
      return { action: 'consolidate', key: 'IND:eth:Kodava', name: 'Kodava', iso3: 'kfa', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'gju') {
      const isBak = /bakkarwal/i.test(name);
      const target = isBak ? 'Bakarwal' : 'Gujjar';
      return { action: 'consolidate', key: `IND:eth:${target}`, name: target, iso3: 'gju', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'hlb') {
      return { action: 'consolidate', key: 'IND:eth:Halba', name: 'Halba', iso3: 'hlb', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'sat') {
      return { action: 'consolidate', key: 'IND:eth:Santal', name: 'Santal', iso3: 'sat', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'kru') {
      const target = /kisan/i.test(name) ? 'Kisan' : 'Oraon';
      return { action: 'consolidate', key: `IND:eth:${target}`, name: target, iso3: 'kru', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'kxv') {
      return { action: 'consolidate', key: 'IND:eth:Kondh', name: 'Kondh', iso3: 'kxv', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'brx') {
      return { action: 'consolidate', key: 'IND:eth:Bodo', name: 'Bodo', iso3: 'brx', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'gbk') {
      return { action: 'consolidate', key: 'IND:eth:Gaddi', name: 'Gaddi', iso3: 'gbk', macro: 'India', isIndigenous: true };
    }
    if (iso3 === 'lbj') {
      const preserved = matchPreservedEthnic(name);
      if (preserved) {
        return { action: 'consolidate', key: `IND:eth:${preserved}`, name: preserved, iso3: 'lbj', macro: 'India', isIndigenous: true };
      }
      return { action: 'consolidate', key: 'IND:iso:Ladakhi', name: 'Ladakhi', iso3: 'lbj', macro: 'India', isIndigenous: true };
    }

    if (INDIA_ISO_TO_ETHNONYM[iso3]) {
      const preserved = matchPreservedEthnic(name);
      if (preserved) {
        return {
          action: 'consolidate',
          key: `IND:eth:${preserved}`,
          name: preserved,
          iso3: preserved === 'Gond' ? 'gon' : preserved === 'Santal' ? 'sat' : preserved === 'Munda' ? 'unx' : preserved === 'Saora' ? 'srb' : iso3,
          macro: 'India',
          isIndigenous: !DISPERSED_IN_INDIA.has(preserved),
        };
      }
      const targetName = INDIA_ISO_TO_ETHNONYM[iso3];
      return {
        action: 'consolidate',
        key: `IND:iso:${targetName}`,
        name: targetName,
        iso3,
        macro: 'India',
        isIndigenous: false,
      };
    }

    // All other India groups (130+ authentic Northeast, Adivasi, Himalayan, Andaman/Nicobar peoples)
    // Exclude Tibetans (wide diaspora/border polygon) from overriding Ladakhi as compact indigenous
    return { action: 'keep', isIndigenous: iso3 !== 'bod' };
  }

  // Outside South Asia -> 100% untouched
  return { action: 'keep' };
}

function processImb2026() {
  console.log('=== Processing public/ethno/imb2026 ===');
  const jsonPath = path.join(ROOT, 'public', 'ethno', 'imb2026.json');
  const png3Path = path.join(ROOT, 'public', 'ethno', 'imb2026', '3.png');
  const dataset = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const img3 = decodePng(png3Path);
  const { w, h, ch, data } = img3;
  const N = w * h;
  const oldGroups = dataset.groups;
  const oldGc = oldGroups.length;

  // Index existing Pakistan target group IDs by name
  const existingNameToOldGid = new Map();
  for (let i = 0; i < oldGc; i++) {
    const g = oldGroups[i];
    const k = `${g[5]}::${g[0]}`;
    if (!existingNameToOldGid.has(k)) existingNameToOldGid.set(k, i + 1);
  }

  // Build new group list and oldGid -> newGid mapping
  const newGroups = [];
  const oldToNewGid = new Int32Array(oldGc + 1);
  const isConsolidatedRegional = new Uint8Array(oldGc + 2000);
  const isIndigenousGid = new Uint8Array(oldGc + 2000);
  const isDispersedGid = new Uint8Array(oldGc + 2000);
  const isSouthAsiaGid = new Uint8Array(oldGc + 2000);
  const consolidatedByKey = new Map(); // key -> { newGid, members: [oldGid...] }

  // First pass: register kept groups & consolidated buckets
  const pendingExistingMerge = []; // { oldGid, targetKey }
  const oldGidKeptNewGid = new Map();

  for (let i = 0; i < oldGc; i++) {
    const oldGid = i + 1;
    const raw = oldGroups[i];
    const cls = classifyImbGroup(raw);

    if (cls.action === 'keep') {
      const newGid = newGroups.length + 1;
      newGroups.push([...raw]);
      oldToNewGid[oldGid] = newGid;
      oldGidKeptNewGid.set(oldGid, newGid);
      if (raw[5] === 'India' || raw[5] === 'Nepal' || raw[5] === 'Bangladesh') {
        isSouthAsiaGid[newGid] = 1;
        if (cls.isIndigenous) isIndigenousGid[newGid] = 1;
      }
    } else if (cls.action === 'merge_into_existing_name') {
      pendingExistingMerge.push({ oldGid, targetKey: `${cls.macro}::${cls.targetName}` });
    } else if (cls.action === 'consolidate') {
      let bucket = consolidatedByKey.get(cls.key);
      if (!bucket) {
        const newGid = newGroups.length + 1;
        const familyIdx = raw[2];
        const famName = dataset.families[familyIdx]?.name || 'Unclassified';
        const branch = raw[10].split(' · ').slice(2).join(' · ') || famName;
        const color = colorForEthnonym(cls.name, raw[6]);
        // Clone tuple with canonical ethnonym; pop & voxels will be recomputed
        newGroups.push([
          cls.name,
          cls.iso3 || raw[1],
          familyIdx,
          cls.iso3 || raw[3],
          raw[4],
          cls.macro,
          color,
          0, // voxels recomputed below
          raw[8],
          raw[9],
          [cls.macro, branch].filter(Boolean).join(' · '),
          0, // population summed below
          'IMB2026',
        ]);
        bucket = { newGid, members: [], maxMemberVox: -1 };
        consolidatedByKey.set(cls.key, bucket);
        isSouthAsiaGid[newGid] = 1;
        if (cls.isIndigenous) {
          isIndigenousGid[newGid] = 1;
        } else {
          isConsolidatedRegional[newGid] = 1;
        }
        if (DISPERSED_IN_INDIA.has(cls.name)) {
          isDispersedGid[newGid] = 1;
        }
      }
      bucket.members.push(oldGid);
      oldToNewGid[oldGid] = bucket.newGid;
      // Accumulate population
      newGroups[bucket.newGid - 1][11] += (raw[11] || 0);
      if (raw[7] > bucket.maxMemberVox) {
        bucket.maxMemberVox = raw[7];
      }
    }
  }

  // Resolve Pakistan caste merges into existing kept groups
  for (const { oldGid, targetKey } of pendingExistingMerge) {
    const targetOldGid = existingNameToOldGid.get(targetKey);
    const targetNewGid = targetOldGid ? oldGidKeptNewGid.get(targetOldGid) : 0;
    if (targetNewGid) {
      oldToNewGid[oldGid] = targetNewGid;
      newGroups[targetNewGid - 1][11] += (oldGroups[oldGid - 1][11] || 0);
    } else {
      const newGid = newGroups.length + 1;
      newGroups.push([...oldGroups[oldGid - 1]]);
      oldToNewGid[oldGid] = newGid;
    }
  }

  // Ensure key pan-Indian tribal peoples carry their canonical language family metadata
  const dravidianFamIdx = dataset.families.findIndex(f => f.name === 'Dravidian');
  const austroFamIdx = dataset.families.findIndex(f => f.name === 'Austroasiatic');
  const sinoFamIdx = dataset.families.findIndex(f => f.name === 'Sino-Tibetan');
  for (let i = 0; i < newGroups.length; i++) {
    const g = newGroups[i];
    if (g[5] === 'India') {
      if (g[0] === 'Gond' && dravidianFamIdx >= 0) {
        g[2] = dravidianFamIdx;
        g[10] = 'India · Dravidian';
      } else if ((g[0] === 'Santal' || g[0] === 'Munda' || g[0] === 'Saora') && austroFamIdx >= 0) {
        g[2] = austroFamIdx;
        g[10] = 'India · Austroasiatic';
      } else if (g[0] === 'Ladakhi' && sinoFamIdx >= 0) {
        g[2] = sinoFamIdx;
        g[10] = 'India · Sino-Tibetan';
      }
    }
  }

  // Compute approximate spatial footprint per newGid
  const newGidApproxVox = new Float64Array(newGroups.length + 1);
  for (let oldGid = 1; oldGid <= oldGc; oldGid++) {
    const ng = oldToNewGid[oldGid];
    const v = oldGroups[oldGid - 1][7] || 0;
    if (v > newGidApproxVox[ng]) newGidApproxVox[ng] = v;
  }

  // Read world config for centroid computation
  const worldCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'world.json'), 'utf8'));
  const BASE_W = worldCfg.width;
  const BASE_H = worldCfg.rows;
  const scale3 = 1 << MAX_LEVEL;

  // Second pass: remap every pixel in L3
  const newGc = newGroups.length;
  const comboMap = new Map();
  const newCombos = [];
  const rgb3 = new Uint8Array(N * 3);
  const voxelCounts = new Int32Array(newGc + 1);
  const sumX = new Float64Array(newGc + 1);
  const sumZ = new Float64Array(newGc + 1);
  const sigCache = new Map();

  for (let i = 0; i < N; i++) {
    const o = i * ch;
    const oldSig = ((data[o + 2] & 0x0f) << 16) | (data[o] << 8) | data[o + 1];
    if (oldSig === 0) continue;

    let cached = sigCache.get(oldSig);
    if (!cached) {
      const oldList = oldSig <= oldGc ? [oldSig] : (dataset.combos[oldSig - oldGc - 1] || []);
      let touchesSouthAsia = false;
      const votes = new Map();
      const order = [];
      for (let k = 0; k < oldList.length; k++) {
        const ng = oldToNewGid[oldList[k]];
        if (!ng) continue;
        if (isSouthAsiaGid[ng]) touchesSouthAsia = true;
        const prev = votes.get(ng);
        if (prev) {
          prev.count++;
        } else {
          votes.set(ng, { count: 1, firstIdx: k });
          order.push(ng);
        }
      }

      if (touchesSouthAsia && order.length > 1) {
        const hasTerritorial = order.some(ng => !isDispersedGid[ng]);
        order.sort((a, b) => {
          const dispA = hasTerritorial && isDispersedGid[a] ? 1 : 0;
          const dispB = hasTerritorial && isDispersedGid[b] ? 1 : 0;
          if (dispA !== dispB) return dispA - dispB;

          const va = votes.get(a);
          const vb = votes.get(b);
          // Preserve indigenous homelands that already held primary priority (firstIdx === 0)
          // or tight indigenous territories (<= 240px)
          const indA = isIndigenousGid[a] && (va.firstIdx === 0 || newGidApproxVox[a] <= 240) ? 1 : 0;
          const indB = isIndigenousGid[b] && (vb.firstIdx === 0 || newGidApproxVox[b] <= 240) ? 1 : 0;
          if (indA !== indB) return indB - indA;

          // Consolidated regional vote count (how many caste polygons on this pixel belonged to this people)
          if (va.count !== vb.count) return vb.count - va.count;

          // Tie-break by original IMB priority order
          return va.firstIdx - vb.firstIdx;
        });
      }

      let newSig = 0;
      if (order.length === 1) {
        newSig = order[0];
      } else if (order.length > 1) {
        const key = order.join(',');
        newSig = comboMap.get(key);
        if (!newSig) {
          newCombos.push(order);
          newSig = newGc + newCombos.length;
          comboMap.set(key, newSig);
        }
      }
      cached = { newSig, list: order };
      sigCache.set(oldSig, cached);
    }

    if (cached.newSig > 0) {
      encodeSignatureRgb(cached.newSig, cached.list.length, rgb3, i * 3);
      const x = i % w;
      const y = (i / w) | 0;
      const wx = (x + 0.5) / scale3 - BASE_W * 0.5;
      const wz = (y + 0.5) / scale3 - BASE_H * 0.5;
      for (let k = 0; k < cached.list.length; k++) {
        const gid = cached.list[k];
        voxelCounts[gid]++;
        sumX[gid] += wx;
        sumZ[gid] += wz;
      }
    }
  }

  // Recompute group voxel counts, centroids, and family totals
  const familyVoxels = new Int32Array(dataset.families.length);
  const familyGroups = new Int32Array(dataset.families.length);
  let activeCount = 0;
  let popEnriched = 0;
  for (let i = 0; i < newGc; i++) {
    const gid = i + 1;
    const g = newGroups[i];
    const cnt = voxelCounts[gid];
    g[7] = cnt;
    if (cnt > 0) {
      g[8] = Math.round((sumX[gid] / cnt) * 100) / 100;
      g[9] = Math.round((sumZ[gid] / cnt) * 100) / 100;
      activeCount++;
      familyVoxels[g[2]] += cnt;
      familyGroups[g[2]]++;
      if (g[11] > 0) popEnriched++;
    }
  }

  const newFamilies = dataset.families.map((f, idx) => ({
    ...f,
    groups: familyGroups[idx],
    voxels: familyVoxels[idx],
  }));

  // Diagnostic report on India, Nepal, Bangladesh, Pakistan, Nigeria + caste leak audit
  const countries = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'world', 'countries.json'), 'utf8'));
  const cidByIso = new Map();
  for (const c of countries.countries || countries) if (c.iso) cidByIso.set(c.iso, c.id);
  const world3 = decodePng(path.join(ROOT, 'public', 'world', '3.png'));

  for (const iso of ['IND', 'NPL', 'BGD', 'PAK', 'NGA']) {
    const cid = cidByIso.get(iso);
    const prim = new Map();
    for (let i = 0; i < N; i++) {
      if (world3.data[i * world3.ch + 2] !== cid) continue;
      const sig = decodeSignatureRgb(rgb3, i * 3);
      if (!sig) continue;
      const gid = sig <= newGc ? sig : newCombos[sig - newGc - 1][0];
      prim.set(gid, (prim.get(gid) || 0) + 1);
    }
    console.log(`\n  [${iso}] primary groups: ${prim.size}`);
    const top = [...prim.entries()].sort((a, b) => b[1] - a[1]).slice(0, iso === 'IND' ? 35 : 10);
    for (const [gid, cnt] of top) {
      const g = newGroups[gid - 1];
      console.log(`    ${String(cnt).padStart(5)}px  ${g[0]} [${g[3]}] (pop=${(g[11] / 1e6).toFixed(1)}M)`);
    }
  }

  // Caste leak audit across all active South Asian groups
  const casteAuditRe = /\b(brahmin|rajput|chamar|reddy|vokkaliga|lingayat|mahishya|kunbi|kamma|kapu|ezhava|nayar|vellalar|vanniyar|nadar|adi dravida|viswakarma|satnami|chhetri|bhumihar|kayastha|bania|kurmi|yadava|kahar|madiga|mahar|parayan|pallan|khandait|patel|shaikh|sayyid|ansari|mappilla|moravian|syrian christians|scheduled caste|jatav|balmiki|bhangi|khatri|arora|agarwal|julaha|teli|lohar|kumhar|dhoba|dhobi)\b/i;
  const leaks = newGroups.filter(g => g[7] > 0 && ['India', 'Nepal', 'Bangladesh', 'Pakistan'].includes(g[5]) && casteAuditRe.test(g[0]));
  console.log(`\n  Caste leak audit (IND/NPL/BGD/PAK): ${leaks.length} matches${leaks.length ? ' -> ' + leaks.map(g => `${g[0]} (${g[5]})`).join(', ') : ' (CLEAN!)'}`);
  console.log(`  imb2026 summary: ${oldGc} -> ${newGc} groups (${activeCount} active), ${dataset.combos.length} -> ${newCombos.length} combos.`);

  if (DRY_RUN) {
    console.log('  [--dry-run] Skipping writes for imb2026.');
    return;
  }

  // Write levels 3..0 PNGs
  const layerDir = path.join(ROOT, 'public', 'ethno', 'imb2026');
  let cur = rgb3;
  let cw = w, chH = h;
  for (let level = MAX_LEVEL; level >= 0; level--) {
    const outPng = path.join(layerDir, `${level}.png`);
    writeRgbPng(outPng, cw, chH, cur);
    console.log(`  [imb2026] wrote level ${level} (${cw}x${chH}) -> ${(fs.statSync(outPng).size / 1024).toFixed(0)} KB`);
    if (level > 0) {
      cur = downsampleEthno(cur, cw, chH);
      cw >>= 1;
      chH >>= 1;
    }
  }

  const outPayload = {
    meta: {
      ...dataset.meta,
      groupCount: newGc,
      activeGroupCount: activeCount,
      popEnrichedCount: popEnriched,
      familyCount: newFamilies.filter(f => f.voxels > 0).length,
      comboCount: newCombos.length,
    },
    families: newFamilies,
    groups: newGroups,
    combos: newCombos,
  };
  fs.writeFileSync(jsonPath, JSON.stringify(outPayload));
  console.log(`  [imb2026] wrote ${jsonPath} (${(fs.statSync(jsonPath).size / 1024).toFixed(1)} KB)`);
}

// ---------- Clean GeoEPR 2023 India Caste Labels ----------
function processGeoEpr() {
  console.log('\n=== Processing public/ethno/geoepr ===');
  const jsonPath = path.join(ROOT, 'public', 'ethno', 'geoepr.json');
  const png3Path = path.join(ROOT, 'public', 'ethno', 'geoepr', '3.png');
  const dataset = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const img3 = decodePng(png3Path);
  const { w, h, ch, data } = img3;
  const N = w * h;
  const oldGroups = dataset.groups;
  const oldGc = oldGroups.length;

  const GEOEPR_RENAME = {
    'Hindi (Non SC/ST OBCs)': 'Hindi-speaking Peoples',
    'Marathi (non-SC/ST/OBCs)': 'Marathi',
    'Telugu (Non SC/ST/OBCs)': 'Telugu',
    'Gujarati (non-SC/ST)': 'Gujarati',
    'Oriya (non-SC/ST/OBCs)': 'Odia',
    'Kannada (non-SC/ST)': 'Kannadiga',
    'Bengali (non-SC/ST/OBCs)': 'Bengali',
    'Tamil (non-SC/ST)': 'Tamil',
    'Punjabi-Sikhs (non-SC/ST)': 'Punjabi',
    'Assamese (non-SC/ST/OBCs)': 'Assamese',
    'Malyalam (non-SC/ST/OBCs)': 'Malayali',
    'Kashmiri Muslims': 'Kashmiri',
    'Scheduled Tribes': 'Indigenous Adivasi Peoples',
    'Other Muslims': 'Indian Muslims',
  };

  // Remove statewide "Scheduled Castes" polygon so GeoEPR shows regional ethnic groups cleanly
  const newGroups = [];
  const oldToNewGid = new Int32Array(oldGc + 1);
  for (let i = 0; i < oldGc; i++) {
    const oldGid = i + 1;
    const raw = oldGroups[i];
    if (raw[5] === 'India' && raw[0] === 'Scheduled Castes') {
      continue;
    }
    const copy = [...raw];
    if (raw[5] === 'India' && GEOEPR_RENAME[raw[0]]) {
      copy[0] = GEOEPR_RENAME[raw[0]];
    }
    const newGid = newGroups.length + 1;
    newGroups.push(copy);
    oldToNewGid[oldGid] = newGid;
  }

  const newGc = newGroups.length;
  const comboMap = new Map();
  const newCombos = [];
  const rgb3 = new Uint8Array(N * 3);
  const voxelCounts = new Int32Array(newGc + 1);
  const sigCache = new Map();

  for (let i = 0; i < N; i++) {
    const o = i * ch;
    const oldSig = ((data[o + 2] & 0x0f) << 16) | (data[o] << 8) | data[o + 1];
    if (oldSig === 0) continue;

    let cached = sigCache.get(oldSig);
    if (!cached) {
      const oldList = oldSig <= oldGc ? [oldSig] : (dataset.combos[oldSig - oldGc - 1] || []);
      const outList = [];
      for (let k = 0; k < oldList.length; k++) {
        const ng = oldToNewGid[oldList[k]];
        if (ng && !outList.includes(ng)) outList.push(ng);
      }
      let newSig = 0;
      if (outList.length === 1) newSig = outList[0];
      else if (outList.length > 1) {
        const key = outList.join(',');
        newSig = comboMap.get(key);
        if (!newSig) {
          newCombos.push(outList);
          newSig = newGc + newCombos.length;
          comboMap.set(key, newSig);
        }
      }
      cached = { newSig, list: outList };
      sigCache.set(oldSig, cached);
    }

    if (cached.newSig > 0) {
      encodeSignatureRgb(cached.newSig, cached.list.length, rgb3, i * 3);
      for (let k = 0; k < cached.list.length; k++) voxelCounts[cached.list[k]]++;
    }
  }

  const familyVoxels = new Int32Array(dataset.families.length);
  const familyGroups = new Int32Array(dataset.families.length);
  let activeCount = 0;
  for (let i = 0; i < newGc; i++) {
    const g = newGroups[i];
    g[7] = voxelCounts[i + 1];
    if (g[7] > 0) {
      activeCount++;
      familyVoxels[g[2]] += g[7];
      familyGroups[g[2]]++;
    }
  }

  const countries = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'world', 'countries.json'), 'utf8'));
  const indCid = (countries.countries || countries).find(c => c.iso === 'IND')?.id;
  const world3 = decodePng(path.join(ROOT, 'public', 'world', '3.png'));
  const prim = new Map();
  for (let i = 0; i < N; i++) {
    if (world3.data[i * world3.ch + 2] !== indCid) continue;
    const sig = decodeSignatureRgb(rgb3, i * 3);
    if (!sig) continue;
    const gid = sig <= newGc ? sig : newCombos[sig - newGc - 1][0];
    prim.set(gid, (prim.get(gid) || 0) + 1);
  }
  console.log(`  geoepr IND primary groups after clean:`);
  [...prim.entries()].sort((a, b) => b[1] - a[1]).forEach(([gid, cnt]) => {
    console.log(`    ${String(cnt).padStart(5)}px  ${newGroups[gid - 1][0]}`);
  });

  if (DRY_RUN) {
    console.log('  [--dry-run] Skipping writes for geoepr.');
    return;
  }

  const layerDir = path.join(ROOT, 'public', 'ethno', 'geoepr');
  let cur = rgb3;
  let cw = w, chH = h;
  for (let level = MAX_LEVEL; level >= 0; level--) {
    const outPng = path.join(layerDir, `${level}.png`);
    writeRgbPng(outPng, cw, chH, cur);
    console.log(`  [geoepr] wrote level ${level} (${cw}x${chH}) -> ${(fs.statSync(outPng).size / 1024).toFixed(0)} KB`);
    if (level > 0) {
      cur = downsampleEthno(cur, cw, chH);
      cw >>= 1;
      chH >>= 1;
    }
  }

  const outPayload = {
    meta: {
      ...dataset.meta,
      groupCount: newGc,
      activeGroupCount: activeCount,
      comboCount: newCombos.length,
    },
    families: dataset.families.map((f, idx) => ({ ...f, groups: familyGroups[idx], voxels: familyVoxels[idx] })),
    groups: newGroups,
    combos: newCombos,
  };
  fs.writeFileSync(jsonPath, JSON.stringify(outPayload));
  console.log(`  [geoepr] wrote ${jsonPath} (${(fs.statSync(jsonPath).size / 1024).toFixed(1)} KB)`);
}

processImb2026();
processGeoEpr();
