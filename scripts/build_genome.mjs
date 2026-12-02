/**
 * Pure-Node Global Genomic Latent Space ETL Builder.
 *
 * Fetches and processes the real public gnomAD HGDP + 1000 Genomes v3.1.2 dataset:
 *   - 4,119 QC-passing whole genomes across 78 populations & 7 super-regions
 *   - Pre-computed 16-dimensional PCA coordinates, geographic coordinates, QC metadata
 *
 * Output:
 *   public/genome/pca_123.png      (320x256 RGBA: R=PC1, G=PC2, B=PC3, A=spatial confidence)
 *   public/genome/pca_456.png      (320x256 RGBA: R=PC4, G=PC5, B=PC6, A=within-pop PCA spread)
 *   public/genome/genome_atlas.json (populations, super-regions, bounds, QC stats)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'world.json'), 'utf8'));
const { width: W, rows: H, bounds } = WORLD_CFG;
const { west, east, north, south } = bounds;

const CACHE_DIR = '/tmp/genome-raw';
const OUT_DIR = path.join(ROOT, 'public', 'genome');
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const GNOMAD_URL =
  'https://storage.googleapis.com/gcp-public-data--gnomad/release/3.1/secondary_analyses/hgdp_1kg_v2/metadata_and_qc/gnomad_meta_updated.tsv';
const GNOMAD_FILE = path.join(CACHE_DIR, 'gnomad_meta_updated.tsv');

const DEG2RAD = Math.PI / 180;
const EARTH_R_KM = 6371.0;

// ---------- Mercator projection matching worldConfig.js ----------
const mercY = lat => (1 - Math.asinh(Math.tan(Math.max(-85, Math.min(85, lat)) * DEG2RAD)) / Math.PI) * 0.5;
const invMercY = my => Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) / DEG2RAD;
const MERC_NORTH = mercY(north);
const MERC_SOUTH = mercY(south);
const MERC_SPAN = MERC_SOUTH - MERC_NORTH;

function gridToLatLon(gx, gy) {
  const lon = west + ((gx + 0.5) / W) * (east - west);
  const my = MERC_NORTH + ((gy + 0.5) / H) * MERC_SPAN;
  const lat = invMercY(my);
  return [lat, lon];
}

function latLonToWorldXZ(lat, lon) {
  const wx = ((lon - west) / (east - west) - 0.5) * W;
  const wz = ((mercY(lat) - MERC_NORTH) / MERC_SPAN - 0.5) * H;
  return [wx, wz];
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const dp = (lat2 - lat1) * DEG2RAD;
  const dl = (lon2 - lon1) * DEG2RAD;
  const a = Math.sin(dp * 0.5) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl * 0.5) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

// ---------- Pure-Node RGBA PNG writer ----------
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
function writeRgbaPng(filePath, w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const rowOut = y * (stride + 1);
    const rowIn = y * stride;
    raw[rowOut] = 1; // Sub filter
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? rgba[rowIn + x - 4] : 0;
      raw[rowOut + 1 + x] = (rgba[rowIn + x] - a) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const compressed = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(
    filePath,
    Buffer.concat([sig, makeChunk('IHDR', ihdr), makeChunk('IDAT', compressed), makeChunk('IEND', Buffer.alloc(0))]),
  );
}

function downloadIfMissing(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) return;
  console.log(`Downloading ${url} -> ${dest}`);
  execFileSync('curl', ['-fsSL', '-o', dest, url], { stdio: 'inherit' });
}

function ensureDatasets() {
  downloadIfMissing(GNOMAD_URL, GNOMAD_FILE);
}

// ---------- Super-region metadata (harmonized with dusk-cartographic atlas) ----------
const REGION_META = {
  AFR: { name: 'Sub-Saharan Africa', short: 'Africa (AFR)', color: '#e6a838' },
  MID: { name: 'Middle East & North Africa', short: 'MENA (MID)', color: '#d874b8' },
  EUR: { name: 'Europe', short: 'Europe (EUR)', color: '#5fa4e6' },
  CSA: { name: 'Central & South Asia', short: 'Central / S. Asia (CSA)', color: '#e87d45' },
  EAS: { name: 'East Asia & Siberia', short: 'East Asia (EAS)', color: '#45c798' },
  OCE: { name: 'Oceania', short: 'Oceania (OCE)', color: '#a878f0' },
  AMR: { name: 'Americas', short: 'Americas (AMR)', color: '#e0586d' },
};

// Diaspora 1000 Genomes cohorts sampled outside their ancestral continental home
const DIASPORA_POPS = new Set(['CEU', 'ASW', 'ACB']);

function classifyGeoRealm(lat, lon) {
  // Americas (Greenland + North/Central/South America)
  if (lon < -26 && lon > -170) {
    if (lat > 58 && lon > -62) return 'EUR'; // Greenland coastal/Nordic
    return 'AMR';
  }
  // Oceania & Sahul (Australia, New Guinea, Melanesia, Polynesia)
  if ((lon >= 112 && lat <= -9.5) || (lon >= 130 && lat <= 2) || (lon <= -170 && lat <= 25)) {
    return 'OCE';
  }
  // Sub-Saharan Africa (below the Saharan transition belt)
  if (lon >= -26 && lon <= 54 && lat <= 18.5) {
    // Arabian Peninsula stays in Eurasia/MENA
    if (lon >= 35 && lat >= 11.5 && (lon - 35) * 0.9 > (18.5 - lat) * 0.65) {
      return 'AFROEURASIA';
    }
    return 'AFR';
  }
  return 'AFROEURASIA';
}

function popRealm(pop) {
  if (pop.region === 'AMR') return 'AMR';
  if (pop.region === 'OCE') return 'OCE';
  if (pop.region === 'AFR') return 'AFR';
  return 'AFROEURASIA';
}

// ---------- 1. Parse gnomAD HGDP + 1000 Genomes v3.1.2 ----------
function parseGnomad() {
  const text = fs.readFileSync(GNOMAD_FILE, 'utf8').trim();
  const lines = text.split('\n');
  const headers = lines[0].split('\t');
  const idx = name => headers.indexOf(name);

  const iSample = idx('s');
  const iPca = idx('population_inference.pca_scores');
  const iHard = idx('sample_filters.hard_filtered');
  const iPop = idx('hgdp_tgp_meta.Population');
  const iPopFallback = idx('population');
  const iReg = idx('hgdp_tgp_meta.Genetic.region');
  const iRegFallback = idx('region');
  const iStudyReg = idx('hgdp_tgp_meta.Study.region');
  const iProj = idx('hgdp_tgp_meta.Project');
  const iLat = idx('hgdp_tgp_meta.Latitude');
  const iLon = idx('hgdp_tgp_meta.Longitude');

  const popsMap = new Map();
  const regMap = new Map();
  let totalRows = 0;
  let qcPass = 0;

  const pcMin = [Infinity, Infinity, Infinity, Infinity, Infinity, Infinity];
  const pcMax = [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity];

  for (let r = 1; r < lines.length; r++) {
    totalRows++;
    const c = lines[r].split('\t');
    if (c[iHard] === 'true') continue;
    const pcaStr = c[iPca];
    if (!pcaStr || pcaStr === 'NA') continue;
    let pca;
    try {
      pca = JSON.parse(pcaStr);
    } catch {
      continue;
    }
    if (!Array.isArray(pca) || pca.length < 6) continue;

    const pop = c[iPop] && c[iPop] !== 'NA' ? c[iPop] : c[iPopFallback];
    const reg = c[iReg] && c[iReg] !== 'NA' ? c[iReg] : c[iRegFallback];
    const lat = parseFloat(c[iLat]);
    const lon = parseFloat(c[iLon]);
    if (!pop || pop === 'NA' || !reg || !REGION_META[reg] || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    qcPass++;
    const pc6 = [pca[0], pca[1], pca[2], pca[3], pca[4], pca[5]];

    if (!popsMap.has(pop)) {
      popsMap.set(pop, {
        id: pop,
        region: reg,
        studyRegion: (c[iStudyReg] || '').replace(/_/g, ' '),
        project: c[iProj] || 'HGDP/1KG',
        diaspora: DIASPORA_POPS.has(pop),
        latSum: 0,
        lonSum: 0,
        n: 0,
        sum: [0, 0, 0, 0, 0, 0],
        sumSq: [0, 0, 0, 0, 0, 0],
        sampleId: c[iSample] || '',
      });
    }
    const p = popsMap.get(pop);
    p.n++;
    p.latSum += lat;
    p.lonSum += lon;
    for (let k = 0; k < 6; k++) {
      p.sum[k] += pc6[k];
      p.sumSq[k] += pc6[k] * pc6[k];
      if (pc6[k] < pcMin[k]) pcMin[k] = pc6[k];
      if (pc6[k] > pcMax[k]) pcMax[k] = pc6[k];
    }

    if (!regMap.has(reg)) {
      regMap.set(reg, { id: reg, n: 0, sum: [0, 0, 0, 0, 0, 0], popCount: 0 });
    }
    const rg = regMap.get(reg);
    rg.n++;
    for (let k = 0; k < 6; k++) rg.sum[k] += pc6[k];
  }

  const populations = [];
  for (const p of popsMap.values()) {
    const mean = p.sum.map(v => v / p.n);
    const std = p.sumSq.map((sq, k) => Math.sqrt(Math.max(0, sq / p.n - mean[k] * mean[k])));
    const lat = p.latSum / p.n;
    const lon = p.lonSum / p.n;
    const [wx, wz] = latLonToWorldXZ(lat, lon);
    regMap.get(p.region).popCount++;
    populations.push({
      id: p.id,
      region: p.region,
      studyRegion: p.studyRegion,
      project: p.project,
      diaspora: p.diaspora,
      n: p.n,
      lat: +lat.toFixed(3),
      lon: +lon.toFixed(3),
      wx: +wx.toFixed(2),
      wz: +wz.toFixed(2),
      pc: mean.map(v => +v.toFixed(5)),
      std: std.map(v => +v.toFixed(5)),
      spread: +Math.hypot(std[0], std[1], std[2]).toFixed(5),
      color: REGION_META[p.region].color,
    });
  }
  populations.sort((a, b) => a.region.localeCompare(b.region) || b.n - a.n);

  // Add slight padding to PCA min/max bounds so extreme samples never clip at 0 or 255
  const padMin = pcMin.map((mn, k) => +(mn - (pcMax[k] - mn) * 0.04).toFixed(5));
  const padMax = pcMax.map((mx, k) => +(mx + (mx - pcMin[k]) * 0.04).toFixed(5));

  const regions = Object.entries(REGION_META).map(([id, meta]) => {
    const rg = regMap.get(id);
    const pc = rg.sum.map(v => +(v / rg.n).toFixed(5));
    return {
      id,
      name: meta.name,
      short: meta.short,
      color: meta.color,
      n: rg.n,
      popCount: rg.popCount,
      pc,
    };
  });

  console.log(`Parsed gnomAD HGDP+1KG: ${qcPass} QC-pass samples (${totalRows} total), ${populations.length} populations`);
  return { totalRows, qcPass, populations, regions, pcMin: padMin, pcMax: padMax };
}

// ---------- 2. Build 320x256 GPU PCA Data Textures ----------
function buildPcaTextures(gnomad) {
  const { populations, pcMin, pcMax } = gnomad;
  const spatialPops = populations.filter(p => !p.diaspora);
  const byRealm = {
    AFR: spatialPops.filter(p => popRealm(p) === 'AFR'),
    AMR: spatialPops.filter(p => popRealm(p) === 'AMR'),
    OCE: spatialPops.filter(p => popRealm(p) === 'OCE'),
    AFROEURASIA: spatialPops.filter(p => popRealm(p) === 'AFROEURASIA'),
  };

  const maxSpread = Math.max(...spatialPops.map(p => p.spread), 0.01);
  const rgba123 = new Uint8Array(W * H * 4);
  const rgba456 = new Uint8Array(W * H * 4);

  const quant = (val, k) => {
    const t = (val - pcMin[k]) / (pcMax[k] - pcMin[k]);
    return Math.max(0, Math.min(255, Math.round(t * 255)));
  };

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [lat, lon] = gridToLatLon(x, y);
      const realm = classifyGeoRealm(lat, lon);
      const candidates = byRealm[realm] || spatialPops;

      // Compute great-circle distances to all populations in this biogeographic realm
      let minDist = Infinity;
      const dists = new Float64Array(candidates.length);
      for (let i = 0; i < candidates.length; i++) {
        const d = haversineKm(lat, lon, candidates[i].lat, candidates[i].lon);
        dists[i] = d;
        if (d < minDist) minDist = d;
      }

      // Adaptive Gaussian kernel bandwidth: tight near real samples, smooth across sparse expanses
      const sigma = Math.max(680, minDist * 0.85 + 420);
      const inv2Sig2 = 1 / (2 * sigma * sigma);

      let wSum = 0;
      const pc = [0, 0, 0, 0, 0, 0];
      let spreadSum = 0;
      for (let i = 0; i < candidates.length; i++) {
        const d = dists[i];
        // Slight log-sample-size stabilization so small HGDP groups (e.g. San n=6, Papuan n=17) aren't drowned by 1KG
        const popW = Math.exp(-d * d * inv2Sig2) * (0.75 + 0.25 * Math.min(1, Math.log10(candidates[i].n + 1) / 2.2));
        if (popW < 1e-9) continue;
        wSum += popW;
        const p = candidates[i];
        for (let k = 0; k < 6; k++) pc[k] += p.pc[k] * popW;
        spreadSum += p.spread * popW;
      }

      if (wSum > 0) {
        for (let k = 0; k < 6; k++) pc[k] /= wSum;
        spreadSum /= wSum;
      }

      // Soft Saharan & Wallacea ecological transition (within 450 km of Sahel/Sahara edge, gently blend MENA <-> AFR)
      if (realm === 'AFR' && lat > 14.5 && lon >= -18 && lon <= 38) {
        const t = Math.min(1, (lat - 14.5) / 4.2) * 0.35;
        const menaRef = byRealm.AFROEURASIA;
        let mMin = Infinity;
        let mBest = null;
        for (let i = 0; i < menaRef.length; i++) {
          const d = haversineKm(lat, lon, menaRef[i].lat, menaRef[i].lon);
          if (d < mMin) { mMin = d; mBest = menaRef[i]; }
        }
        if (mBest) {
          for (let k = 0; k < 6; k++) pc[k] = pc[k] * (1 - t) + mBest.pc[k] * t;
        }
      }

      const confidence = Math.exp(-minDist / 2800);
      const spreadNorm = Math.min(1, spreadSum / maxSpread);

      const o = (y * W + x) << 2;
      rgba123[o] = quant(pc[0], 0);
      rgba123[o + 1] = quant(pc[1], 1);
      rgba123[o + 2] = quant(pc[2], 2);
      rgba123[o + 3] = Math.max(12, Math.min(255, Math.round(confidence * 255)));

      rgba456[o] = quant(pc[3], 3);
      rgba456[o + 1] = quant(pc[4], 4);
      rgba456[o + 2] = quant(pc[5], 5);
      rgba456[o + 3] = Math.max(16, Math.min(255, Math.round(spreadNorm * 255)));
    }
  }

  writeRgbaPng(path.join(OUT_DIR, 'pca_123.png'), W, H, rgba123);
  writeRgbaPng(path.join(OUT_DIR, 'pca_456.png'), W, H, rgba456);
  console.log(`Wrote public/genome/pca_123.png and pca_456.png (${W}x${H})`);
}

// ---------- Main ----------
ensureDatasets();
const gnomad = parseGnomad();
buildPcaTextures(gnomad);

const atlas = {
  meta: {
    gnomadVersion: 'v3.1.2 (HGDP + 1000 Genomes)',
    gnomadSamples: gnomad.qcPass,
    gnomadPopulations: gnomad.populations.length,
    gridW: W,
    gridH: H,
  },
  pcMin: gnomad.pcMin,
  pcMax: gnomad.pcMax,
  regions: gnomad.regions,
  populations: gnomad.populations,
};

const outJsonPath = path.join(OUT_DIR, 'genome_atlas.json');
fs.writeFileSync(outJsonPath, JSON.stringify(atlas));
const sizeKb = (fs.statSync(outJsonPath).size / 1024).toFixed(1);
const p123Kb = (fs.statSync(path.join(OUT_DIR, 'pca_123.png')).size / 1024).toFixed(1);
const p456Kb = (fs.statSync(path.join(OUT_DIR, 'pca_456.png')).size / 1024).toFixed(1);
console.log(`Built public/genome assets: genome_atlas.json (${sizeKb} KB), pca_123.png (${p123Kb} KB), pca_456.png (${p456Kb} KB)`);
