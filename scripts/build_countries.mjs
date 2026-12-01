import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASIA_CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'asia.json'), 'utf8'));
const { width: BASE_W, rows: BASE_H, maxLevel: MAX_LEVEL, bounds } = ASIA_CFG;
const { west, east, north, south } = bounds;

const COUNTRIES_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson';
const BORDERS_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_boundary_lines_land.geojson';

const ASIAN_SIDES = {
  RUS: [
    [50, 45], [51.9, 47.1], [51.4, 51.2], [56.5, 51.0],
    [58.6, 51.2], [59.5, 53.4], [59.9, 56.8], [59.5, 60.0],
    [60.0, 64.0], [65.0, 67.2], [68.0, 70.0], [68.0, 83.0],
    [east, 83.0], [east, 45.0], [130.0, 40.0], [50.0, 40.0],
  ],
  EGY: [
    [32.25, 32.0], [32.30, 31.27], [32.35, 30.58], [32.56, 29.93],
    [32.70, 29.6], [33.25, 28.9], [33.70, 28.2], [34.0, 27.6],
    [36.0, 27.6], [36.0, 32.0],
  ],
};

// Merge tiny leased/buffer enclaves into their host sovereign territory for clean map interaction.
const ISO_ALIAS = {
  KAB: 'KAZ', // Baikonur -> Kazakhstan
  CNM: 'CYP', // UN Buffer Zone -> Cyprus
  ESB: 'CYP', // Dhekelia -> Cyprus
  WSB: 'CYP', // Akrotiri -> Cyprus
};

const NAME_OVERRIDES = {
  CYN: 'Northern Cyprus',
  PSX: 'Palestine',
  KOR: 'South Korea',
  PRK: 'North Korea',
  TLS: 'Timor-Leste',
  ARE: 'United Arab Emirates',
  IOA: 'Christmas Island',
};

// ---------- Minimal pure-Node lossless RGB PNG reader & writer ----------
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
function readPng(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8;
  let w = 0, h = 0, colorType = 0;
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
    } else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = colorType === 2 ? 3 : 4;
  const stride = w * bpp;
  const pixels = new Uint8Array(w * h * bpp);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + x];
      const a = x >= bpp ? pixels[rowOut + x - bpp] : 0;
      const b = y > 0 ? pixels[rowOut - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? pixels[rowOut - stride + x - bpp] : 0;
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
      pixels[rowOut + x] = recon;
    }
  }
  return { width: w, height: h, bpp, pixels };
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
    raw[rowOut] = 1; // Sub filter compresses terrain strips cleanly
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? rgb[rowIn + x - 3] : 0;
      raw[rowOut + 1 + x] = (rgb[rowIn + x] - a) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const compressed = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(filePath, Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]));
}

async function loadJsonCached(tmpFile, url) {
  if (fs.existsSync(tmpFile)) return JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const text = await res.text();
  fs.writeFileSync(tmpFile, text);
  return JSON.parse(text);
}

// ---------- Geometry helpers ----------
const lonToPx = (lon, w) => (lon - west) * w / (east - west);
const latToPy = (lat, h) => (north - lat) * h / (north - south);
const lonToWorldX = lon => ((lon - west) / (east - west) - 0.5) * BASE_W;
const latToWorldZ = lat => ((north - lat) / (north - south) - 0.5) * BASE_H;

function wrapRingLon(ring) {
  return ring.map(([lon, lat]) => [lon < west - 180 ? lon + 360 : lon, lat]);
}

function rasterizePolygonRings(ringsPx, w, h, onRowSpan) {
  let minY = h, maxY = -1;
  for (const ring of ringsPx) {
    for (const [, y] of ring) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(h - 1, Math.ceil(maxY));
  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5;
    const xs = [];
    for (const ring of ringsPx) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x0, y0] = ring[j];
        const [x1, y1] = ring[i];
        if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) {
          xs.push(x0 + (sy - y0) * (x1 - x0) / (y1 - y0));
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil(xs[k] - 0.5));
      const x1 = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
      if (x1 >= x0) onRowSpan(y, x0, x1);
    }
  }
}

function douglasPeucker(pts, tol) {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let idx = 0;
  const [ax, az] = pts[0];
  const [bx, bz] = pts[pts.length - 1];
  const dx = bx - ax, dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, pz] = pts[i];
    let distSq;
    if (lenSq < 1e-12) {
      distSq = (px - ax) ** 2 + (pz - az) ** 2;
    } else {
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
      distSq = (px - (ax + t * dx)) ** 2 + (pz - (az + t * dz)) ** 2;
    }
    if (distSq > maxDist) {
      maxDist = distSq;
      idx = i;
    }
  }
  if (maxDist > tol * tol) {
    const left = douglasPeucker(pts.slice(0, idx + 1), tol);
    const right = douglasPeucker(pts.slice(idx), tol);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[pts.length - 1]];
}

function roundPts(pts) {
  const out = [];
  for (const [x, z] of pts) {
    out.push(Math.round(x * 100) / 100, Math.round(z * 100) / 100);
  }
  return out;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

async function main() {
  const cJson = await loadJsonCached('/tmp/ne_10m_countries.json', COUNTRIES_URL);
  const bJson = await loadJsonCached('/tmp/ne_10m_borders.json', BORDERS_URL);

  const rawAsian = cJson.features.filter(f => {
    const p = f.properties;
    return p.ADM0_A3 === 'RUS' || p.ADM0_A3 === 'EGY' || p.CONTINENT === 'Asia' || p.REGION_UN === 'Asia';
  });

  // Load level-4 raster (4096 x 2304)
  const level4Path = path.join(ROOT, 'public', 'asia', `${MAX_LEVEL}.png`);
  const lvl4 = readPng(level4Path);
  const W4 = lvl4.width, H4 = lvl4.height;
  const countryGrid4 = new Uint8Array(W4 * H4);

  // Build canonical country table (1-indexed)
  const isoToId = new Map();
  const countryList = []; // index 0 unused; 1..N
  for (const f of rawAsian) {
    const rawIso = f.properties.ADM0_A3;
    const iso = ISO_ALIAS[rawIso] || rawIso;
    if (!isoToId.has(iso)) {
      const id = countryList.length + 1;
      isoToId.set(iso, id);
      countryList.push({
        id,
        iso,
        name: NAME_OVERRIDES[iso] || f.properties.NAME || iso,
        mapcolor: f.properties.MAPCOLOR7 || 1,
        ringsWorld: [],
      });
    }
  }

  // Pre-rasterize Asian clip masks for RUS & EGY at level 4
  const clipMasks = {};
  for (const [iso, poly] of Object.entries(ASIAN_SIDES)) {
    const mask = new Uint8Array(W4 * H4);
    const pxRing = poly.map(([lon, lat]) => [lonToPx(lon, W4), latToPy(lat, H4)]);
    rasterizePolygonRings([pxRing], W4, H4, (y, x0, x1) => {
      mask.fill(1, y * W4 + x0, y * W4 + x1 + 1);
    });
    clipMasks[iso] = mask;
  }

  // Rasterize each country feature at level 4
  for (const f of rawAsian) {
    const rawIso = f.properties.ADM0_A3;
    const iso = ISO_ALIAS[rawIso] || rawIso;
    const cid = isoToId.get(iso);
    const clip = clipMasks[rawIso] || null;
    const geom = f.geometry;
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    for (const rings of polys) {
      const wrappedRings = rings.map(wrapRingLon);
      const pxRings = wrappedRings.map(r => r.map(([lon, lat]) => [lonToPx(lon, W4), latToPy(lat, H4)]));
      rasterizePolygonRings(pxRings, W4, H4, (y, x0, x1) => {
        const rowOff = y * W4;
        for (let x = x0; x <= x1; x++) {
          const idx = rowOff + x;
          if (!clip || clip[idx]) countryGrid4[idx] = cid;
        }
      });

      // Keep simplified outer/inner world rings for hover/select coast highlight
      for (const wr of wrappedRings) {
        let worldPts = wr.map(([lon, lat]) => [lonToWorldX(lon), latToWorldZ(lat)]);
        if (rawIso === 'RUS') {
          worldPts = worldPts.filter(([wx, wz], k) => {
            const [lon, lat] = wr[k];
            return pointInRing(lon, lat, ASIAN_SIDES.RUS) && lon >= west - 0.5 && lon <= east + 0.5 && lat >= south - 0.5 && lat <= north + 0.5;
          });
        } else if (rawIso === 'EGY') {
          worldPts = worldPts.filter(([, ], k) => pointInRing(wr[k][0], wr[k][1], ASIAN_SIDES.EGY));
        }
        if (worldPts.length >= 3) {
          const simp = douglasPeucker(worldPts, 0.045);
          if (simp.length >= 3) countryList[cid - 1].ringsWorld.push(roundPts(simp));
        }
      }
    }
  }

  // Clear ocean pixels & multi-source BFS fill any drawable land pixels at level 4 missing a countryId
  const queue = [];
  for (let i = 0; i < W4 * H4; i++) {
    const cover = lvl4.pixels[i * 3];
    const isLand = cover !== 0 && cover !== 17;
    if (!isLand) {
      countryGrid4[i] = 0;
    } else if (countryGrid4[i] > 0) {
      queue.push(i);
    }
  }
  // BFS from labeled land pixels into adjacent unlabeled land pixels
  let head = 0;
  const dirs = [-1, 1, -W4, W4, -W4 - 1, -W4 + 1, W4 - 1, W4 + 1];
  while (head < queue.length) {
    const idx = queue[head++];
    const cid = countryGrid4[idx];
    const x = idx % W4;
    for (const d of dirs) {
      const ni = idx + d;
      if (ni < 0 || ni >= W4 * H4) continue;
      const nx = ni % W4;
      if (Math.abs(nx - x) > 1) continue;
      const cover = lvl4.pixels[ni * 3];
      if (cover === 0 || cover === 17) continue;
      if (countryGrid4[ni] === 0) {
        countryGrid4[ni] = cid;
        queue.push(ni);
      }
    }
  }

  // Fallback for tiny offshore islets (1-2 px away across water): spiral search to nearest labeled pixel
  let missing4 = 0;
  for (let y = 0; y < H4; y++) {
    for (let x = 0; x < W4; x++) {
      const i = y * W4 + x;
      const cover = lvl4.pixels[i * 3];
      if (cover === 0 || cover === 17 || countryGrid4[i] !== 0) continue;
      let found = 0;
      for (let r = 1; r <= 24 && !found; r++) {
        for (let dy = -r; dy <= r && !found; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= H4) continue;
          const rowOff = ny * W4;
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= W4) continue;
            const cid = countryGrid4[rowOff + nx];
            if (cid > 0) { found = cid; break; }
          }
        }
      }
      if (found) countryGrid4[i] = found;
      else {
        const wx = (x + 0.5) / 16 - BASE_W / 2;
        const wz = (y + 0.5) / 16 - BASE_H / 2;
        let bestCid = 0, bestD2 = 1e9;
        for (const c of countryList) {
          for (const r of c.ringsWorld) {
            for (let k = 0; k < r.length; k += 2) {
              const dx = r[k] - wx, dz = r[k + 1] - wz;
              const d2 = dx * dx + dz * dz;
              if (d2 < bestD2) { bestD2 = d2; bestCid = c.id; }
            }
          }
        }
        if (bestCid) countryGrid4[i] = bestCid;
        else missing4++;
      }
    }
  }
  console.log('Level 4 unassigned land pixels after vertex fallback:', missing4);

  // Build level pyramids 4 -> 0 and write Blue channel into public/asia/{0..4}.png
  const grids = new Array(MAX_LEVEL + 1);
  grids[MAX_LEVEL] = countryGrid4;
  for (let l = MAX_LEVEL - 1; l >= 0; l--) {
    const child = grids[l + 1];
    const cw = BASE_W * (2 ** (l + 1));
    const pw = BASE_W * (2 ** l);
    const ph = BASE_H * (2 ** l);
    const parent = new Uint8Array(pw * ph);
    const img = readPng(path.join(ROOT, 'public', 'asia', `${l}.png`));
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const pi = y * pw + x;
        const cover = img.pixels[pi * 3];
        if (cover === 0 || cover === 17) continue;
        const a = child[(y * 2) * cw + (x * 2)];
        const b = child[(y * 2) * cw + (x * 2 + 1)];
        const c = child[(y * 2 + 1) * cw + (x * 2)];
        const d = child[(y * 2 + 1) * cw + (x * 2 + 1)];
        const vals = [a, b, c, d].filter(v => v > 0);
        if (vals.length === 0) continue;
        if (vals.length === 1) { parent[pi] = vals[0]; continue; }
        let best = vals[0], bestCount = 0;
        for (const v of vals) {
          let cnt = 0;
          for (const u of vals) if (u === v) cnt++;
          if (cnt > bestCount) { bestCount = cnt; best = v; }
        }
        parent[pi] = best;
      }
    }
    grids[l] = parent;
  }

  for (let l = 0; l <= MAX_LEVEL; l++) {
    const file = path.join(ROOT, 'public', 'asia', `${l}.png`);
    const img = readPng(file);
    const g = grids[l];
    for (let i = 0; i < img.width * img.height; i++) {
      img.pixels[i * 3 + 2] = g[i];
    }
    writeRgbPng(file, img.width, img.height, img.pixels);
    console.log(`Updated Blue channel in public/asia/${l}.png`);
  }

  // Compute pixel counts, bboxes, centroids, and adjacency from level 4
  const counts = new Int32Array(countryList.length + 1);
  const sumX = new Float64Array(countryList.length + 1);
  const sumZ = new Float64Array(countryList.length + 1);
  const bboxes = Array.from({ length: countryList.length + 1 }, () => [1e9, -1e9, 1e9, -1e9]);
  const adj = Array.from({ length: countryList.length + 1 }, () => new Set());
  const scale4 = 2 ** MAX_LEVEL;
  for (let y = 0; y < H4; y++) {
    const wz = (y + 0.5) / scale4 - BASE_H / 2;
    for (let x = 0; x < W4; x++) {
      const idx = y * W4 + x;
      const cid = countryGrid4[idx];
      if (!cid) continue;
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

  // Extract international land borders inside Asia
  const landBorders = [];
  for (const f of bJson.features) {
    const p = f.properties;
    const isoL = ISO_ALIAS[p.ADM0_A3_L] || p.ADM0_A3_L;
    const isoR = ISO_ALIAS[p.ADM0_A3_R] || p.ADM0_A3_R;
    const lId = isoToId.get(isoL) || 0;
    const rId = isoToId.get(isoR) || 0;
    if (lId === 0 && rId === 0) continue;
    // Skip borders that only touch non-Asian countries outside the Asia mask unless inside footprint
    if (lId === rId && lId > 0) continue;

    if (lId > 0 && rId > 0) {
      adj[lId].add(rId);
      adj[rId].add(lId);
    }

    const isDisputed = /Disputed|Indefinite|Line of control|Unrecognized|Indeterminant|Lease/i.test(p.FEATURECLA || '') ? 1 : 0;
    const geom = f.geometry;
    const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.coordinates;
    for (const line of lines) {
      // Split polyline into contiguous runs that stay inside the Asia bounds & near Asia land
      let run = [];
      const flush = () => {
        if (run.length >= 2) {
          const simp = douglasPeucker(run, 0.035);
          if (simp.length >= 2) {
            landBorders.push({ l: lId, r: rId, d: isDisputed, pts: roundPts(simp) });
          }
        }
        run = [];
      };
      for (const [rawLon, lat] of line) {
        const lon = rawLon < west - 180 ? rawLon + 360 : rawLon;
        const inBounds = lon >= west && lon <= east && lat >= south && lat <= north;
        if (!inBounds) { flush(); continue; }
        // Check if near Asian land (exclude European RUS-FIN/UKR or African EGY-LBY/SDN)
        const px = Math.min(W4 - 1, Math.max(0, Math.round(lonToPx(lon, W4))));
        const py = Math.min(H4 - 1, Math.max(0, Math.round(latToPy(lat, H4))));
        let nearLand = false;
        for (let dy = -6; dy <= 6 && !nearLand; dy += 3) {
          for (let dx = -6; dx <= 6; dx += 3) {
            const nx = px + dx, ny = py + dy;
            if (nx >= 0 && nx < W4 && ny >= 0 && ny < H4 && countryGrid4[ny * W4 + nx] > 0) {
              nearLand = true;
              break;
            }
          }
        }
        if (nearLand) {
          run.push([lonToWorldX(lon), latToWorldZ(lat)]);
        } else {
          flush();
        }
      }
      flush();
    }
  }

  // DSatur 8-color graph coloring so adjacent countries always get distinct hues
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
      rings: c.ringsWorld,
    };
  });

  const outPath = path.join(ROOT, 'public', 'asia', 'countries.json');
  const payload = { countries: countriesOut, landBorders };
  fs.writeFileSync(outPath, JSON.stringify(payload));
  const stats = fs.statSync(outPath);
  console.log(`Wrote ${outPath} (${(stats.size / 1024).toFixed(1)} KB): ${countriesOut.length} countries, ${landBorders.length} border segments`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
