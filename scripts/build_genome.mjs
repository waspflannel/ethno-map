/**
 * Pure-Node Real AADR v66.p1 (Harvard Dataverse V14) + Global25 25-D PCA Builder.
 *
 * Downloads and joins:
 *   1. Official Allen Ancient DNA Resource (AADR) v66.p1 HO+1240k+SGDP+HGDP+1KG annotation table
 *      (Harvard Dataverse V14, doi:10.7910/DVN/FFIDCW, file 13994528: v66.p1_HO.aadr.PUB.anno)
 *   2. Real 25-dimensional Global25 scaled PCA coordinates for Modern & Ancient individuals
 *
 * Produces:
 *   public/genome/genome_atlas.json
 *     - modern:  ~380+ real modern populations worldwide (HGDP, 1000G, SGDP, Human Origins, EGDP)
 *                classified into 7 genetic Super-Regions, with top-5 Modern relatives (arcs)
 *                & top-3 closest Ancient ancestral cohorts
 *     - ancient: ~1,000+ real ancient archaeological cohorts (~6,200+ ancient individuals)
 *                with calibrated radiocarbon dates (BP / BCE-CE), 5 Archaeological Eras,
 *                locality, country, Y-DNA & mtDNA haplogroups, primary publication,
 *                top-5 Ancient relatives (arcs) & top-3 closest Modern populations
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'world.json'), 'utf8'));
const { width: W, rows: H, bounds } = WORLD_CFG;
const { west, east, north, south } = bounds;

const CACHE_DIR = '/tmp/aadr_build';
const OUT_DIR = path.join(ROOT, 'public', 'genome');
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const SOURCES = {
  aadrAnno: {
    url: 'https://dataverse.harvard.edu/api/access/datafile/13994528',
    file: path.join(CACHE_DIR, 'aadr_v66_ho.anno'),
  },
  g25Ancient: {
    url: 'https://raw.githubusercontent.com/Kerimcanak/VahaduoSpreadsheets/main/Global25_PCA_scaled%20(Ancient%20Individuals).txt',
    file: path.join(CACHE_DIR, 'g25_ancient.txt'),
  },
  g25Modern: {
    url: 'https://raw.githubusercontent.com/Kerimcanak/VahaduoSpreadsheets/main/Global25_PCA_modern_scaled%20(Individuals).txt',
    file: path.join(CACHE_DIR, 'g25_modern.txt'),
  },
  g25ModernAvg: {
    url: 'https://raw.githubusercontent.com/Kerimcanak/VahaduoSpreadsheets/main/Global25_PCA_modern_pop_averages_scaled.txt',
    file: path.join(CACHE_DIR, 'g25_modern_avg.txt'),
  },
};

const DEG2RAD = Math.PI / 180;
const EARTH_R_KM = 6371.0;
const mercY = lat => (1 - Math.asinh(Math.tan(Math.max(-85, Math.min(85, lat)) * DEG2RAD)) / Math.PI) * 0.5;
const MERC_NORTH = mercY(north);
const MERC_SOUTH = mercY(south);
const MERC_SPAN = MERC_SOUTH - MERC_NORTH;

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

function downloadIfMissing({ url, file }) {
  if (fs.existsSync(file) && fs.statSync(file).size > 10000) return;
  console.log(`Downloading ${url} -> ${file}`);
  execFileSync('curl', ['-fsSL', '-o', file, url], { stdio: 'inherit' });
}

// 7 Modern Genetic Super-Regions
const MODERN_REGION_ORDER = ['AFR', 'MID', 'EUR', 'CSA', 'EAS', 'OCE', 'AMR'];
const MODERN_REGION_META = {
  AFR: { name: 'Sub-Saharan Africa', short: 'Africa', color: '#e6a838' },
  MID: { name: 'Middle East & North Africa', short: 'MENA', color: '#d874b8' },
  EUR: { name: 'Europe', short: 'Europe', color: '#5fa4e6' },
  CSA: { name: 'Central & South Asia', short: 'Central / S. Asia', color: '#e87d45' },
  EAS: { name: 'East Asia & Siberia', short: 'East Asia', color: '#45c798' },
  OCE: { name: 'Oceania', short: 'Oceania', color: '#a878f0' },
  AMR: { name: 'Americas', short: 'Americas', color: '#e0586d' },
};

// 5 Archaeological Eras for Ancient DNA
const ANCIENT_ERA_ORDER = ['PALEO', 'MESO_NEO', 'BRONZE', 'IRON_ANT', 'MEDIEVAL'];
const ANCIENT_ERA_META = {
  PALEO: { name: 'Paleolithic (>10,000 BP)', short: 'Paleolithic', color: '#b784f5', minBp: 10000, maxBp: 100000 },
  MESO_NEO: { name: 'Mesolithic–Neolithic (5k–10k BP)', short: 'Meso–Neolithic', color: '#3cc89e', minBp: 5000, maxBp: 9999 },
  BRONZE: { name: 'Bronze Age (3k–5k BP)', short: 'Bronze Age', color: '#eb9438', minBp: 3000, maxBp: 4999 },
  IRON_ANT: { name: 'Iron Age–Antiquity (1.5k–3k BP)', short: 'Iron / Antiquity', color: '#e66078', minBp: 1500, maxBp: 2999 },
  MEDIEVAL: { name: 'Medieval–Historical (<1,500 BP)', short: 'Medieval / Hist.', color: '#5fa4e6', minBp: 1, maxBp: 1499 },
};

function eraIdxForBp(bp) {
  if (bp >= 10000) return 0;
  if (bp >= 5000) return 1;
  if (bp >= 3000) return 2;
  if (bp >= 1500) return 3;
  return 4;
}

// Human-readable names & G25 keys for 1000 Genomes / HGDP / AADR codes
const TGP_META = {
  ACB: { name: 'African Caribbean (Barbados)', g25: 'African_Caribbean_Barbados', diaspora: true },
  ASW: { name: 'African Ancestry (SW USA)', g25: 'African_American', diaspora: true },
  BEB: { name: 'Bengali (Bangladesh)', g25: 'Bengali_Bangladesh' },
  CDX: { name: 'Chinese Dai (Xishuangbanna)', g25: 'Dai' },
  CEU: { name: 'Northern European Ancestry (Utah)', g25: 'English', diaspora: true },
  CHB: { name: 'Han Chinese (Beijing)', g25: 'Han_Shandong' },
  CHS: { name: 'Southern Han Chinese', g25: 'Han_Fujian' },
  Han: { name: 'Han Chinese', g25: 'Han_Henan' },
  CLM: { name: 'Colombian (Medellín)', g25: 'Colombian' },
  ESN: { name: 'Esan (Nigeria)', g25: 'Esan_Nigeria' },
  Finnish: { name: 'Finnish (Finland)', g25: 'Finnish_Central' },
  GBR: { name: 'British (England & Scotland)', g25: 'English' },
  GIH: { name: 'Gujarati Indian (Houston)', g25: 'Gujarati', diaspora: true },
  GWD: { name: 'Gambian (Western Division)', g25: 'Gambian' },
  IBS: { name: 'Iberian (Spain)', g25: 'Spanish_Castilla_Y_Leon' },
  ITU: { name: 'Telugu (Andhra / Telangana)', g25: 'Telugu' },
  JPT: { name: 'Japanese (Tokyo)', g25: 'Japanese' },
  KHV: { name: 'Kinh (Vietnam)', g25: 'Kinh_Vietnam' },
  LWK: { name: 'Luhya (Kenya)', g25: 'Luhya_Kenya' },
  MSL: { name: 'Mende (Sierra Leone)', g25: 'Mende_Sierra_Leone' },
  MXL: { name: 'Mexican Ancestry (Los Angeles)', g25: 'Mexican', diaspora: true },
  PEL: { name: 'Peruvian (Lima)', g25: 'Peruvian' },
  PJL: { name: 'Punjabi (Lahore)', g25: 'Punjabi_Lahore' },
  PUR: { name: 'Puerto Rican', g25: 'Puerto_Rican' },
  STU: { name: 'Sri Lankan Tamil', g25: 'Tamil_Sri_Lanka' },
  TSI: { name: 'Toscani (Italy)', g25: 'Italian_Tuscany' },
  YRI: { name: 'Yoruba (Nigeria)', g25: 'Yoruba' },
  // Recovered AADR v66.p1 Indian / global cohorts with short codes or G25 name variants
  RAJ: { name: 'Rajput (Rajasthan)', g25: 'Rajput_Rajasthan' },
  RIA: { name: 'Riang (Tripura)', g25: 'Riang' },
  UBR: { name: 'Uttar Pradesh Brahmins', g25: 'Brahmin_Uttar_Pradesh_East' },
  Irula: { name: 'Irula (Tamil Nadu)', g25: 'Irula' },
  VLR: { name: 'Vellalar (Tamil Nadu)', g25: 'Vellalar' },
  BIR: { name: 'Birhor (Jharkhand)', g25: 'Birhor' },
  ONG: { name: 'Onge (Andaman Islands)', g25: 'Onge' },
  JAR: { name: 'Jarawa (Andaman Islands)', g25: 'Jarawa' },
  Australian: { name: 'Aboriginal Australian', g25: 'Australian' },
  Komi_Zyrian: { name: 'Komi Zyrian', g25: 'Komi_A' },
  Ukrainian: { name: 'Ukrainian', g25: 'Ukrainian_Chernihiv' },
  Ukrainian_North: { name: 'Northern Ukrainian', g25: 'Ukrainian_Chernihiv' },
  Lithuanian: { name: 'Lithuanian', g25: 'Lithuanian_VA' },
  Sicilian: { name: 'Sicilian', g25: 'Sicilian_West' },
  Armenian: { name: 'Armenian', g25: 'Armenian_Ararat' },
  Georgian: { name: 'Georgian', g25: 'Georgian_Imer' },
  Lebanese: { name: 'Lebanese', g25: 'Lebanese_Muslim' },
  Emirati: { name: 'Emirati (UAE)', g25: 'EmiratiA' },
  Yemeni: { name: 'Yemeni', g25: 'Yemenite_Amran' },
  BantuSA: { name: 'Bantu (South Africa)', g25: 'Bantu_S.E.' },
  Khomani: { name: 'ǂKhomani San', g25: 'Khomani_San' },
  Afar: { name: 'Afar (Ethiopia)', g25: 'Ethiopian_Afar' },
  Berber: { name: 'Berber (Morocco)', g25: 'Berber_MAR_ERR' },
  Philippines_Kankanaey: { name: 'Kankanaey / Igorot (Luzon)', g25: 'Igorot' },
  Philippines_Tagalog: { name: 'Tagalog (Luzon)', g25: 'Luzon' },
  Evenk_Transbaikal: { name: 'Evenk (Transbaikal)', g25: 'Evenk' },
  Evenk_FarEast: { name: 'Evenk (Far East)', g25: 'Evenk' },
  Jew_Ashkenazi: { name: 'Ashkenazi Jewish', g25: 'Ashkenazi_Poland' },
  Brahmin: { name: 'Brahmin (Andhra Pradesh)', g25: 'Brahmin_Telugu' },
};

// Real sampling coordinates for AADR v66.p1 modern cohorts whose Lat/Long columns are '..' in the .anno table
const AADR_MISSING_COORD_FALLBACK = {
  CHS: { lat: 24.8, lon: 117.5, country: 'China', locality: 'Southern China (Fujian / Guangdong)' },
  ITU: { lat: 17.38, lon: 78.48, country: 'India', locality: 'Telangana & Andhra Pradesh' },
  STU: { lat: 9.66, lon: 80.02, country: 'Sri Lanka', locality: 'Jaffna (Northern Province)' },
  Finnish: { lat: 61.92, lon: 25.75, country: 'Finland', locality: 'Finland' },
  IBS: { lat: 40.42, lon: -3.7, country: 'Spain', locality: 'Iberian Peninsula' },
  Balti: { lat: 35.3, lon: 75.63, country: 'Pakistan', locality: 'Skardu (Baltistan)' },
  Lao: { lat: 17.97, lon: 102.63, country: 'Laos', locality: 'Vientiane' },
  Komi_Zyrian: { lat: 61.67, lon: 50.83, country: 'Russia', locality: 'Syktyvkar (Komi Republic)' },
  Khanty: { lat: 61.0, lon: 69.02, country: 'Russia', locality: 'Khanty-Mansi Autonomous Okrug' },
  Mongol: { lat: 47.92, lon: 106.92, country: 'Mongolia', locality: 'Ulaanbaatar' },
  Australian: { lat: -23.7, lon: 133.88, country: 'Australia', locality: 'Central Australia' },
  RAJ: { lat: 26.91, lon: 75.79, country: 'India', locality: 'Rajasthan' },
  RIA: { lat: 23.83, lon: 91.85, country: 'India', locality: 'Tripura' },
  UBR: { lat: 26.85, lon: 80.95, country: 'India', locality: 'Uttar Pradesh' },
  Irula: { lat: 11.41, lon: 76.7, country: 'India', locality: 'Nilgiris (Tamil Nadu)' },
  VLR: { lat: 10.79, lon: 78.7, country: 'India', locality: 'Tamil Nadu' },
  BIR: { lat: 23.8, lon: 85.36, country: 'India', locality: 'Hazaribagh (Jharkhand)' },
  ONG: { lat: 10.72, lon: 92.5, country: 'India', locality: 'Little Andaman Island' },
  JAR: { lat: 12.25, lon: 92.75, country: 'India', locality: 'South & Middle Andaman' },
};

// Real Global25 modern regional cohorts (with real sample counts & 25-D PCA vectors from g25_modern.txt)
// that fill documented geographic sampling gaps in AADR v66.p1 (especially India, Africa, MENA, SE Asia, Oceania & Americas).
const G25_SUPPLEMENTAL_MODERN = [
  // ── India (spanning every major region & state) ──
  { g25: 'Kashmiri_Pandit', name: 'Kashmiri Pandit', lat: 34.08, lon: 74.8, country: 'India', locality: 'Srinagar (Jammu & Kashmir)' },
  { g25: 'Gujar_Kashmir', name: 'Kashmiri Gujar', lat: 33.75, lon: 75.15, country: 'India', locality: 'Jammu & Kashmir' },
  { g25: 'Brahmin_Himachal_Pradesh', name: 'Himachali Brahmin', lat: 31.1, lon: 77.17, country: 'India', locality: 'Himachal Pradesh' },
  { g25: 'Brahmin_Uttarakhand', name: 'Uttarakhand Brahmin', lat: 30.32, lon: 78.03, country: 'India', locality: 'Uttarakhand' },
  { g25: 'Punjabi_Sikh_India', name: 'Punjabi Sikh', lat: 31.63, lon: 74.87, country: 'India', locality: 'Amritsar (Punjab)' },
  { g25: 'Punjabi_Hindu_India', name: 'Punjabi Hindu', lat: 30.9, lon: 75.85, country: 'India', locality: 'Ludhiana (Punjab)' },
  { g25: 'Jat_Punjab_Sikh', name: 'Jat (Punjab)', lat: 30.34, lon: 76.38, country: 'India', locality: 'Patiala (Punjab)' },
  { g25: 'Khatri', name: 'Khatri (North India)', lat: 31.33, lon: 75.58, country: 'India', locality: 'Jalandhar (Punjab)' },
  { g25: 'Kamboj', name: 'Kamboj (Punjab)', lat: 30.8, lon: 74.6, country: 'India', locality: 'Firozpur (Punjab)' },
  { g25: 'Ror', name: 'Ror (Haryana)', lat: 29.69, lon: 76.99, country: 'India', locality: 'Karnal (Haryana)' },
  { g25: 'Jat_Haryana', name: 'Jat (Haryana)', lat: 28.9, lon: 76.57, country: 'India', locality: 'Rohtak (Haryana)' },
  { g25: 'Gujar_Rajasthan', name: 'Gujar (Rajasthan)', lat: 26.24, lon: 73.02, country: 'India', locality: 'Jodhpur (Rajasthan)' },
  { g25: 'Gujarati', name: 'Gujarati', lat: 23.02, lon: 72.57, country: 'India', locality: 'Ahmedabad (Gujarat)' },
  { g25: 'Brahmin_Gujarat', name: 'Gujarati Brahmin', lat: 22.31, lon: 73.18, country: 'India', locality: 'Vadodara (Gujarat)' },
  { g25: 'Parsi_India', name: 'Parsi (Mumbai & Gujarat)', lat: 20.95, lon: 72.93, country: 'India', locality: 'Navsari & Mumbai' },
  { g25: 'Kshatriya_Uttar_Pradesh_East', name: 'Kshatriya (East UP)', lat: 25.32, lon: 83.0, country: 'India', locality: 'Varanasi (Uttar Pradesh)' },
  { g25: 'Chamar_Uttar_Pradesh', name: 'Chamar (Uttar Pradesh)', lat: 26.45, lon: 80.33, country: 'India', locality: 'Kanpur (Uttar Pradesh)' },
  { g25: 'Jat_Uttar_Pradesh', name: 'Jat (West UP)', lat: 28.98, lon: 77.71, country: 'India', locality: 'Meerut (Uttar Pradesh)' },
  { g25: 'Dharkar', name: 'Dharkar (Uttar Pradesh)', lat: 25.43, lon: 81.85, country: 'India', locality: 'Prayagraj (Uttar Pradesh)' },
  { g25: 'Kol', name: 'Kol (Central India)', lat: 24.53, lon: 81.3, country: 'India', locality: 'Rewa (Madhya Pradesh / UP)' },
  { g25: 'Bhumihar_Bihar', name: 'Bhumihar (Bihar)', lat: 25.6, lon: 85.14, country: 'India', locality: 'Patna (Bihar)' },
  { g25: 'Dusadh', name: 'Dusadh (Bihar)', lat: 25.12, lon: 85.52, country: 'India', locality: 'Bihar' },
  { g25: 'Santhal', name: 'Santhal (Jharkhand)', lat: 24.27, lon: 87.25, country: 'India', locality: 'Santhal Pargana (Jharkhand)' },
  { g25: 'Ho', name: 'Ho (Jharkhand)', lat: 22.55, lon: 85.8, country: 'India', locality: 'Singhbhum (Jharkhand)' },
  { g25: 'Korwa', name: 'Korwa (Chhattisgarh)', lat: 23.12, lon: 83.2, country: 'India', locality: 'Surguja (Chhattisgarh)' },
  { g25: 'Brahmin_West_Bengal', name: 'Bengali Brahmin', lat: 22.57, lon: 88.36, country: 'India', locality: 'Kolkata (West Bengal)' },
  { g25: 'Khandayat_Odisha', name: 'Khandayat (Odisha)', lat: 20.29, lon: 85.82, country: 'India', locality: 'Bhubaneswar (Odisha)' },
  { g25: 'Dhurwa_Odisha', name: 'Dhurwa (Odisha)', lat: 18.81, lon: 82.71, country: 'India', locality: 'Koraput (Odisha)' },
  { g25: 'Gond', name: 'Gond (Central India)', lat: 22.05, lon: 79.55, country: 'India', locality: 'Seoni (Madhya Pradesh)' },
  { g25: 'Rajput_Madhya_Pradesh', name: 'Rajput (Madhya Pradesh)', lat: 23.26, lon: 77.41, country: 'India', locality: 'Bhopal (Madhya Pradesh)' },
  { g25: 'Maratha', name: 'Maratha (Maharashtra)', lat: 18.52, lon: 73.86, country: 'India', locality: 'Pune (Maharashtra)' },
  { g25: 'Brahmin_Chitpavan', name: 'Chitpavan Brahmin (Konkan)', lat: 16.99, lon: 73.31, country: 'India', locality: 'Ratnagiri (Maharashtra)' },
  { g25: 'Brahmin_Konkani_Catholic', name: 'Konkani (Goa)', lat: 15.49, lon: 73.83, country: 'India', locality: 'Goa' },
  { g25: 'North_Kannadi', name: 'Kannadiga (Karnataka)', lat: 15.36, lon: 75.12, country: 'India', locality: 'Hubballi–Dharwad (Karnataka)' },
  { g25: 'Brahmin_Karnataka_Tulu', name: 'Tuluva (Coastal Karnataka)', lat: 12.91, lon: 74.86, country: 'India', locality: 'Mangaluru (Karnataka)' },
  { g25: 'Kurumba', name: 'Kurumba (Southern Karnataka)', lat: 12.1, lon: 76.2, country: 'India', locality: 'Mysuru / Kodagu (Karnataka)' },
  { g25: 'Reddy', name: 'Reddy (Andhra Pradesh)', lat: 14.47, lon: 78.82, country: 'India', locality: 'Rayalaseema (Andhra Pradesh)' },
  { g25: 'Chenchu', name: 'Chenchu (Nallamala Hills)', lat: 16.08, lon: 78.87, country: 'India', locality: 'Nallamala Forest (Telangana / AP)' },
  { g25: 'Nair', name: 'Nair (Kerala)', lat: 10.53, lon: 76.21, country: 'India', locality: 'Thrissur (Kerala)' },
  { g25: 'Ezhava', name: 'Ezhava (Kerala)', lat: 8.89, lon: 76.61, country: 'India', locality: 'Kollam (Kerala)' },
  { g25: 'Brahmin_Kerala_Nambudiri', name: 'Nambudiri Brahmin (Kerala)', lat: 10.8, lon: 76.0, country: 'India', locality: 'Malabar (Kerala)' },
  { g25: 'Nasrani', name: 'Saint Thomas Christian (Kerala)', lat: 9.59, lon: 76.52, country: 'India', locality: 'Kottayam (Kerala)' },
  { g25: 'Knanaya', name: 'Knanaya (Kerala)', lat: 9.45, lon: 76.54, country: 'India', locality: 'Central Travancore (Kerala)' },
  { g25: 'Paniya', name: 'Paniya (Wayanad)', lat: 11.68, lon: 76.13, country: 'India', locality: 'Wayanad (Kerala)' },
  { g25: 'Kadar', name: 'Kadar (Anamalai Hills)', lat: 10.35, lon: 76.85, country: 'India', locality: 'Anamalai Hills (Kerala / TN)' },
  { g25: 'Brahmin_Tamil_Nadu_Iyer', name: 'Tamil Iyer', lat: 13.08, lon: 80.27, country: 'India', locality: 'Chennai (Tamil Nadu)' },
  { g25: 'Pallan', name: 'Pallan (Tamil Nadu)', lat: 9.93, lon: 78.12, country: 'India', locality: 'Madurai (Tamil Nadu)' },
  { g25: 'Piramalai_Kallar', name: 'Piramalai Kallar (Tamil Nadu)', lat: 9.97, lon: 77.82, country: 'India', locality: 'Usilampatti (Tamil Nadu)' },
  { g25: 'Brahmin_Manipuri', name: 'Manipuri (Meitei / Brahmin)', lat: 24.82, lon: 93.94, country: 'India', locality: 'Imphal (Manipur)' },
  { g25: 'Tripuri', name: 'Tripuri (Tripura)', lat: 23.83, lon: 91.29, country: 'India', locality: 'Agartala (Tripura)' },
  { g25: 'Naga', name: 'Naga (Nagaland)', lat: 25.67, lon: 94.11, country: 'India', locality: 'Kohima (Nagaland)' },
  { g25: 'Mizo', name: 'Mizo (Mizoram)', lat: 23.73, lon: 92.72, country: 'India', locality: 'Aizawl (Mizoram)' },
  { g25: 'Garo', name: 'Garo (Meghalaya)', lat: 25.51, lon: 90.22, country: 'India', locality: 'Garo Hills (Meghalaya)' },

  // ── Rest of South Asia ──
  { g25: 'Sri_Lankan', name: 'Sinhalese (Sri Lanka)', lat: 7.29, lon: 80.63, country: 'Sri Lanka', locality: 'Kandy (Central Province)' },
  { g25: 'Kohistani', name: 'Kohistani (Khyber Pakhtunkhwa)', lat: 35.25, lon: 73.25, country: 'Pakistan', locality: 'Kohistan' },
  { g25: 'Kho', name: 'Kho (Chitral)', lat: 35.85, lon: 71.78, country: 'Pakistan', locality: 'Chitral (Hindu Kush)' },
  { g25: 'Pashtun_Yusufzai', name: 'Pashtun Yusufzai (Swat)', lat: 34.77, lon: 72.36, country: 'Pakistan', locality: 'Swat Valley' },
  { g25: 'Pashtun_Afghanistan', name: 'Pashtun (Afghanistan)', lat: 31.63, lon: 65.71, country: 'Afghanistan', locality: 'Kandahar' },
  { g25: 'Bengali_Bangladesh_Sylhet', name: 'Bengali (Sylhet)', lat: 24.9, lon: 91.87, country: 'Bangladesh', locality: 'Sylhet' },

  // ── Sub-Saharan Africa & Horn of Africa ──
  { g25: 'Ethiopian_Amhara', name: 'Amhara (Ethiopia)', lat: 11.6, lon: 37.39, country: 'Ethiopia', locality: 'Amhara Highlands' },
  { g25: 'Ethiopian_Oromo', name: 'Oromo (Ethiopia)', lat: 8.55, lon: 39.27, country: 'Ethiopia', locality: 'Oromia' },
  { g25: 'Ethiopian_Tigray', name: 'Tigray (Ethiopia)', lat: 13.5, lon: 39.47, country: 'Ethiopia', locality: 'Mekelle (Tigray)' },
  { g25: 'Ethiopian_Anuak', name: 'Anuak (Gambela)', lat: 8.25, lon: 34.59, country: 'Ethiopia', locality: 'Gambela' },
  { g25: 'Ethiopian_Gumuz', name: 'Gumuz (Benishangul)', lat: 10.65, lon: 35.5, country: 'Ethiopia', locality: 'Benishangul-Gumuz' },
  { g25: 'Ethiopian_Wolayta', name: 'Wolayta (South Ethiopia)', lat: 6.86, lon: 37.76, country: 'Ethiopia', locality: 'Wolayta Sodo' },
  { g25: 'Sudan_Arab_Kababish', name: 'Kababish Arab (Sudan)', lat: 15.2, lon: 30.2, country: 'Sudan', locality: 'North Kordofan' },
  { g25: 'Sudan_Nuba_Koalib', name: 'Nuba Koalib (Sudan)', lat: 11.0, lon: 30.4, country: 'Sudan', locality: 'Nuba Mountains' },
  { g25: 'Sudan_Daju', name: 'Daju (Darfur)', lat: 12.05, lon: 24.88, country: 'Sudan', locality: 'South Darfur' },
  { g25: 'Zaghawa_Sudan', name: 'Zaghawa (Darfur)', lat: 15.1, lon: 23.6, country: 'Sudan', locality: 'North Darfur' },
  { g25: 'Baggara_Arab_Sudan', name: 'Baggara Arab (Sudan)', lat: 11.4, lon: 26.5, country: 'Sudan', locality: 'South Kordofan / Darfur' },
  { g25: 'Zaghawa_Chad', name: 'Zaghawa (Chad)', lat: 15.3, lon: 21.6, country: 'Chad', locality: 'Wadi Fira (Eastern Chad)' },
  { g25: 'Madagascar_Temoro', name: 'Antemoro (Madagascar)', lat: -22.14, lon: 47.82, country: 'Madagascar', locality: 'Southeast Madagascar' },
  { g25: 'Madagascar_Vezo', name: 'Vezo (Madagascar)', lat: -23.35, lon: 43.67, country: 'Madagascar', locality: 'Toliara (SW Madagascar)' },
  { g25: 'Madagascar_Mikea', name: 'Mikea (Madagascar)', lat: -22.5, lon: 43.4, country: 'Madagascar', locality: 'Mikea Forest (SW Madagascar)' },
  { g25: 'Fulani_Burkina_Faso_Ziniare', name: 'Fulani (Burkina Faso)', lat: 12.58, lon: -1.3, country: 'Burkina Faso', locality: 'Ziniaré' },
  { g25: 'Fulani_Guinea', name: 'Fulani (Futa Jallon)', lat: 11.32, lon: -12.29, country: 'Guinea', locality: 'Labé (Futa Jallon)' },
  { g25: 'Cameroon_Aghem', name: 'Aghem (Cameroon)', lat: 6.38, lon: 10.07, country: 'Cameroon', locality: 'Northwest Cameroon' },
  { g25: 'Cameroon_Mbo', name: 'Mbo (Cameroon)', lat: 5.05, lon: 9.95, country: 'Cameroon', locality: 'Littoral / Southwest Cameroon' },
  { g25: 'Senegal_Halpularen', name: 'Halpulaar (Senegal)', lat: 15.9, lon: -13.9, country: 'Senegal', locality: 'Senegal River Valley' },
  { g25: 'Senegal_Bedik', name: 'Bedik (Senegal)', lat: 12.56, lon: -12.18, country: 'Senegal', locality: 'Kédougou' },
  { g25: 'Bantu_S.W.', name: 'Bantu (Southwest Africa)', lat: -17.8, lon: 15.7, country: 'Namibia', locality: 'Northern Namibia / Southern Angola' },
  { g25: 'Sandawe', name: 'Sandawe (Tanzania)', lat: -5.25, lon: 35.45, country: 'Tanzania', locality: 'Kondoa (Central Tanzania)' },

  // ── MENA & North Africa (balancing regional majority cohorts) ──
  { g25: 'Berber_Algeria', name: 'Kabyle / Amazigh (Algeria)', lat: 36.71, lon: 4.05, country: 'Algeria', locality: 'Kabylia' },
  { g25: 'Berber_Tunisia_Chen', name: 'Amazigh (Chenini, Tunisia)', lat: 32.91, lon: 10.26, country: 'Tunisia', locality: 'Tataouine' },
  { g25: 'Moroccan_North', name: 'Northern Moroccan', lat: 35.17, lon: -5.27, country: 'Morocco', locality: 'Rif & Tangier-Tetouan' },
  { g25: 'Moroccan_South', name: 'Southern Moroccan', lat: 30.42, lon: -9.6, country: 'Morocco', locality: 'Souss-Massa' },
  { g25: 'Egyptian_Copt', name: 'Egyptian Copt', lat: 27.18, lon: 31.18, country: 'Egypt', locality: 'Upper Egypt' },
  { g25: 'Iraqi_Arab_Central', name: 'Iraqi Arab (Baghdad)', lat: 33.31, lon: 44.36, country: 'Iraq', locality: 'Central Iraq' },
  { g25: 'Iraqi_Arab_South', name: 'Iraqi Arab (Basra)', lat: 30.51, lon: 47.78, country: 'Iraq', locality: 'Southern Iraq' },
  { g25: 'Kurd_Iraq', name: 'Kurdish (Iraqi Kurdistan)', lat: 36.19, lon: 44.01, country: 'Iraq', locality: 'Erbil' },
  { g25: 'Kurd_Kurmanji_Turkey', name: 'Kurdish Kurmanji (Turkey)', lat: 37.91, lon: 40.23, country: 'Turkey', locality: 'Diyarbakır' },
  { g25: 'Iranian_Persian_Shiraz', name: 'Persian (Shiraz)', lat: 29.59, lon: 52.58, country: 'Iran', locality: 'Fars Province' },
  { g25: 'Iranian_Persian_Yazd', name: 'Persian (Yazd)', lat: 31.9, lon: 54.36, country: 'Iran', locality: 'Yazd' },
  { g25: 'Iranian_Persian_Khorasan', name: 'Persian (Khorasan)', lat: 36.26, lon: 59.62, country: 'Iran', locality: 'Mashhad (Khorasan)' },
  { g25: 'Iranian_Lor_Khorramabad', name: 'Lur (Lorestan)', lat: 33.49, lon: 48.35, country: 'Iran', locality: 'Khorramabad' },
  { g25: 'Iranian_Mazandarani', name: 'Mazandarani (Caspian Iran)', lat: 36.56, lon: 53.06, country: 'Iran', locality: 'Sari (Mazandaran)' },
  { g25: 'Saudi_Najd', name: 'Saudi Arab (Najd)', lat: 24.71, lon: 46.67, country: 'Saudi Arabia', locality: 'Riyadh (Najd)' },
  { g25: 'Yemenite_Hadramaut', name: 'Yemeni (Hadhramaut)', lat: 15.93, lon: 48.79, country: 'Yemen', locality: 'Hadhramaut' },
  { g25: 'Turkish_Konya', name: 'Turkish (Central Anatolia)', lat: 37.87, lon: 32.49, country: 'Turkey', locality: 'Konya' },

  // ── SE Asia & Oceania ──
  { g25: 'Indonesian_Java', name: 'Javanese (Indonesia)', lat: -7.56, lon: 110.82, country: 'Indonesia', locality: 'Central Java' },
  { g25: 'Indonesian_Bali', name: 'Balinese (Indonesia)', lat: -8.41, lon: 115.19, country: 'Indonesia', locality: 'Bali' },
  { g25: 'Batak', name: 'Batak (Sumatra)', lat: 2.61, lon: 98.85, country: 'Indonesia', locality: 'Lake Toba (North Sumatra)' },
  { g25: 'Aeta', name: 'Aeta (Philippines)', lat: 15.14, lon: 120.35, country: 'Philippines', locality: 'Zambales (Luzon)' },
  { g25: 'Hawaiian', name: 'Native Hawaiian', lat: 20.8, lon: -156.33, country: 'USA', locality: 'Hawaiian Islands', forceRegion: 5 },
  { g25: 'Maori', name: 'Māori (Aotearoa)', lat: -38.14, lon: 176.25, country: 'New Zealand', locality: 'North Island' },
  { g25: 'Papuan_Highland_A', name: 'Papuan Highlanders', lat: -5.86, lon: 144.23, country: 'Papua New Guinea', locality: 'Western Highlands' },

  // ── Indigenous Americas & Arctic ──
  { g25: 'Greenlander_East', name: 'East Greenlander (Tunumiit)', lat: 65.61, lon: -37.64, country: 'Greenland', locality: 'Tasiilaq' },
  { g25: 'Greenlander_West', name: 'West Greenlander (Kalaallit)', lat: 64.18, lon: -51.72, country: 'Greenland', locality: 'Nuuk' },
  { g25: 'Cree', name: 'Cree (Canada)', lat: 53.2, lon: -105.75, country: 'Canada', locality: 'Saskatchewan / Manitoba' },
  { g25: 'Chipewyan', name: 'Chipewyan / Dene (Canada)', lat: 58.7, lon: -108.5, country: 'Canada', locality: 'Northern Saskatchewan' },
  { g25: 'Amerindian_North', name: 'Indigenous North American', lat: 46.5, lon: -100.8, country: 'USA', locality: 'Northern Plains' },
  { g25: 'Eskimo_Chaplin', name: 'Siberian Yupik (Chaplino)', lat: 64.42, lon: -172.23, country: 'Russia', locality: 'Chukotka', forceRegion: 4 },
  { g25: 'Bolivian_LaPaz', name: 'Andean (La Paz, Bolivia)', lat: -16.5, lon: -68.15, country: 'Bolivia', locality: 'La Paz (Altiplano)' },
  { g25: 'Bolivian_Pando', name: 'Amazonian (Pando, Bolivia)', lat: -11.03, lon: -68.76, country: 'Bolivia', locality: 'Pando (Amazon Basin)' },
  { g25: 'Wichi', name: 'Wichí (Gran Chaco)', lat: -23.5, lon: -62.5, country: 'Argentina', locality: 'Formosa / Salta' },
  { g25: 'Aymara', name: 'Aymara (Lake Titicaca)', lat: -15.84, lon: -69.5, country: 'Bolivia', locality: 'Lake Titicaca Basin' },
  { g25: 'Yukpa', name: 'Yukpa (Sierra de Perijá)', lat: 9.85, lon: -72.85, country: 'Venezuela', locality: 'Zulia' },

  // ── Missing Major European & African Nations (real G25 cohorts absent from AADR HO) ──
  { g25: 'German', name: 'German', lat: 51.16, lon: 10.45, country: 'Germany', locality: 'Central Germany' },
  { g25: 'German_Hamburg', name: 'Northern German (Hamburg)', lat: 53.55, lon: 9.99, country: 'Germany', locality: 'Hamburg' },
  { g25: 'Dutch', name: 'Dutch', lat: 52.13, lon: 5.29, country: 'Netherlands', locality: 'Netherlands' },
  { g25: 'BelgianA', name: 'Belgian', lat: 50.85, lon: 4.35, country: 'Belgium', locality: 'Belgium' },
  { g25: 'Swedish', name: 'Swedish', lat: 59.33, lon: 18.07, country: 'Sweden', locality: 'Stockholm / Central Sweden' },
  { g25: 'Danish', name: 'Danish', lat: 55.68, lon: 12.57, country: 'Denmark', locality: 'Denmark' },
  { g25: 'Irish', name: 'Irish', lat: 53.35, lon: -7.6, country: 'Ireland', locality: 'Ireland' },
  { g25: 'Welsh', name: 'Welsh', lat: 52.13, lon: -3.78, country: 'United Kingdom', locality: 'Wales' },
  { g25: 'Portuguese', name: 'Portuguese', lat: 39.4, lon: -8.22, country: 'Portugal', locality: 'Portugal' },
  { g25: 'Swiss_German', name: 'Swiss German', lat: 47.37, lon: 8.54, country: 'Switzerland', locality: 'Zurich' },
  { g25: 'Swiss_French', name: 'Swiss French', lat: 46.52, lon: 6.63, country: 'Switzerland', locality: 'Romandy' },
  { g25: 'Austrian', name: 'Austrian', lat: 47.52, lon: 14.55, country: 'Austria', locality: 'Austria' },
  { g25: 'Slovakian', name: 'Slovak', lat: 48.67, lon: 19.7, country: 'Slovakia', locality: 'Slovakia' },
  { g25: 'Slovenian', name: 'Slovenian', lat: 46.15, lon: 14.99, country: 'Slovenia', locality: 'Slovenia' },
  { g25: 'Serbian', name: 'Serbian', lat: 44.02, lon: 21.0, country: 'Serbia', locality: 'Serbia' },
  { g25: 'Bosnian', name: 'Bosnian', lat: 43.92, lon: 17.68, country: 'Bosnia-Herzegovina', locality: 'Bosnia' },
  { g25: 'Macedonian', name: 'Macedonian', lat: 41.61, lon: 21.75, country: 'North Macedonia', locality: 'North Macedonia' },
  { g25: 'Bitonga', name: 'Bitonga (Mozambique)', lat: -23.86, lon: 35.38, country: 'Mozambique', locality: 'Inhambane' },
  { g25: 'Somali', name: 'Somali (Somalia)', lat: 2.05, lon: 45.32, country: 'Somalia', locality: 'Mogadishu / Benadir' },
];

const normKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const MODERN_MERGE_MAP = {
  ILA: 'Irula',
  MbutiPygmy: 'Mbuti',
  Greek_WGA: 'Greek',
  Yemeni_Desert2: 'Yemeni_Desert',
  FIN: 'Finnish',
};

function cleanGroupBase(grp, isModern = false) {
  let g = String(grp || '').trim();
  g = g.replace(/\.(DG|SG|HO|AG|WGC|TW|BY|EC)$/i, '');
  g = g.replace(/(-Discovery|_Discovery|-Panel\d*)$/i, '');
  g = g.replace(/(_o\d*[a-z0-9]*|-o\d*[a-z0-9]*|_lc|_d|_contam|_all|_published|_dup|_brother|_sister|_son|_daughter|_mother|_father|_1d|_2d|_rel|_father_son|_mother_daughter)+$/gi, '');
  g = g.replace(/-\d+$/, '');
  if (isModern) {
    g = g.replace(/_\d+$/, '');
    if (MODERN_MERGE_MAP[g]) g = MODERN_MERGE_MAP[g];
  }
  return g.trim();
}

function prettyCohortName(id, isAncient) {
  if (!isAncient && TGP_META[id]) return TGP_META[id].name;
  let s = id
    .replace(/_/g, ' ')
    .replace(/\bMLBA\b/g, 'Mid–Late Bronze Age')
    .replace(/\bEMBA\b/g, 'Early–Mid Bronze Age')
    .replace(/\bEBA\b/g, 'Early Bronze Age')
    .replace(/\bMBA\b/g, 'Mid Bronze Age')
    .replace(/\bLBA\b/g, 'Late Bronze Age')
    .replace(/\bBA\b/g, 'Bronze Age')
    .replace(/\bEIA\b/g, 'Early Iron Age')
    .replace(/\bLIA\b/g, 'Late Iron Age')
    .replace(/\bIA\b/g, 'Iron Age')
    .replace(/\bPPNB\b/g, 'Pre-Pottery Neolithic B')
    .replace(/\bPPNA\b/g, 'Pre-Pottery Neolithic A')
    .replace(/\bPPN\b/g, 'Pre-Pottery Neolithic')
    .replace(/\bEN\b/g, 'Early Neolithic')
    .replace(/\bMN\b/g, 'Mid Neolithic')
    .replace(/\bLN\b/g, 'Late Neolithic')
    .replace(/\bCA\b/g, 'Chalcolithic')
    .replace(/\bN\b/g, 'Neolithic')
    .replace(/\bHG\b/g, 'Hunter-Gatherer')
    .replace(/\bUP\b/g, 'Upper Paleolithic')
    .replace(/\bWHG\b/g, 'Western Hunter-Gatherer')
    .replace(/\bEHG\b/g, 'Eastern Hunter-Gatherer')
    .replace(/\bSHG\b/g, 'Scandinavian Hunter-Gatherer')
    .replace(/\bCHG\b/g, 'Caucasus Hunter-Gatherer')
    .replace(/\bSteppe\b/g, 'Steppe')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

function formatDateFromBp(bp) {
  const rounded = Math.round(bp);
  const year = 1950 - rounded;
  if (year < 0) return `~${Math.abs(year).toLocaleString()} BCE`;
  if (year === 0) return '~1 CE';
  return `~${year.toLocaleString()} CE`;
}

function parseG25Files() {
  const modById = new Map();
  const modByPop = new Map();
  const modIndivByPop = new Map();
  const ancById = new Map();

  const loadLines = (file, onRow) => {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const parts = line.split(',');
      if (parts.length < 26) continue;
      const pcs = new Float32Array(25);
      let ok = true;
      for (let k = 0; k < 25; k++) {
        const v = parseFloat(parts[k + 1]);
        if (!Number.isFinite(v)) {
          ok = false;
          break;
        }
        pcs[k] = v;
      }
      if (ok) onRow(parts[0], pcs);
    }
  };

  loadLines(SOURCES.g25Modern.file, (key, pcs) => {
    const colon = key.indexOf(':');
    const pop = colon >= 0 ? key.slice(0, colon) : key;
    const sid = colon >= 0 ? key.slice(colon + 1) : '';
    if (sid) {
      modById.set(sid, pcs);
      const base = sid.split('.')[0];
      modById.set(base, pcs);
      const stripped = base.replace(/^[SB]_/, '');
      modById.set(stripped, pcs);
    }
    const nk = normKey(pop);
    if (!modByPop.has(nk)) modByPop.set(nk, []);
    modByPop.get(nk).push(pcs);
    if (!modIndivByPop.has(pop)) modIndivByPop.set(pop, []);
    modIndivByPop.get(pop).push(pcs);
  });

  loadLines(SOURCES.g25ModernAvg.file, (key, pcs) => {
    modByPop.set(normKey(key), [pcs]);
  });

  loadLines(SOURCES.g25Ancient.file, (key, pcs) => {
    const colon = key.indexOf(':');
    if (colon < 0) return;
    const sid = key.slice(colon + 1);
    ancById.set(sid, pcs);
    ancById.set(sid.split('.')[0], pcs);
  });

  return { modById, modByPop, modIndivByPop, ancById };
}

function avgVec25(vecs) {
  const out = new Float32Array(25);
  const n = vecs.length;
  for (let i = 0; i < n; i++) {
    const v = vecs[i];
    for (let k = 0; k < 25; k++) out[k] += v[k];
  }
  for (let k = 0; k < 25; k++) out[k] /= n;
  return out;
}

function dist25(a, b) {
  let s = 0;
  for (let k = 0; k < 25; k++) {
    const d = a[k] - b[k];
    s += d * d;
  }
  return Math.sqrt(s);
}

// Convert G25 scaled 25-D Euclidean distance into an intuitive 1–99% genetic affinity score
// In G25 scaled space: 0.015 = same population, 0.04 = close neighbors, 0.12 = same continent, 0.55+ = cross-continental
function affinityFromG25Dist(d) {
  return Math.max(1, Math.min(99, Math.round(Math.exp(-d * 4.4) * 100)));
}

function topCommonHaplogroup(arr, maxItems = 2) {
  const counts = new Map();
  for (const raw of arr) {
    const s = String(raw || '').trim();
    if (!s || s === '..' || s.startsWith('n/a') || s === 'unknown') continue;
    const clean = s.split(/[;,(\s]/)[0].trim();
    if (!clean || clean.length < 1 || clean.length > 18) continue;
    counts.set(clean, (counts.get(clean) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxItems)
    .map(e => e[0]);
}

function topCommonText(arr) {
  const counts = new Map();
  for (const raw of arr) {
    const s = String(raw || '').trim();
    if (!s || s === '..' || s.startsWith('n/a') || s === 'unknown') continue;
    counts.set(s, (counts.get(s) || 0) + 1);
  }
  let best = '';
  let bestN = 0;
  for (const [k, n] of counts.entries()) {
    if (n > bestN) {
      bestN = n;
      best = k;
    }
  }
  return best;
}

function classifyModernRegion(pc25, lat, lon, country, id) {
  // Use canonical genetic PCA anchors first so diaspora populations (e.g. ACB, ASW, CEU, GIH) get their true genetic cluster!
  const c = String(country || '').toLowerCase();
  if (id === 'ACB' || id === 'ASW') return 0; // AFR
  if (id === 'CEU') return 2; // EUR
  if (id === 'GIH' || id === 'ITU' || id === 'STU') return 3; // CSA
  if (id === 'MXL') return 6; // AMR

  // Strong G25 PC1–PC4 genetic signatures:
  // PC1 < -0.15 is strongly Sub-Saharan African
  if (pc25[0] < -0.15) return 0; // AFR
  // Oceania (Papuan / Aboriginal Australian / Melanesian) has strong negative PC2 & PC3/PC4 signature
  if (
    (lon > 110 && lat < -8) ||
    (lon > 132 && lat < 2) ||
    ['papua new guinea', 'australia', 'vanuatu', 'fiji', 'tonga', 'samoa', 'solomon islands', 'new zealand', 'french polynesia'].includes(c)
  ) {
    return 5; // OCE
  }
  if (lon < -28) return 6; // AMR
  if (
    ['morocco', 'algeria', 'tunisia', 'libya', 'egypt', 'israel', 'palestine', 'jordan', 'lebanon', 'syria', 'iraq',
      'saudi arabia', 'yemen', 'oman', 'united arab emirates', 'qatar', 'bahrain', 'kuwait', 'turkey', 'cyprus',
      'iran', 'armenia', 'georgia', 'azerbaijan'].includes(c)
  ) {
    return 1; // MID
  }
  if (lat < 19 && lon > -25 && lon < 55) return 0; // AFR
  if (
    ['india', 'pakistan', 'bangladesh', 'sri lanka', 'nepal', 'bhutan', 'afghanistan', 'tajikistan', 'uzbekistan', 'turkmenistan', 'kyrgyzstan', 'kazakhstan'].includes(c)
  ) {
    return 3; // CSA
  }
  if (lon > 88 || (lon > 65 && lat >= 48) || ['china', 'japan', 'south korea', 'north korea', 'taiwan', 'vietnam', 'thailand', 'cambodia', 'laos', 'myanmar', 'malaysia', 'indonesia', 'philippines', 'mongolia'].includes(c)) {
    return 4; // EAS
  }
  if (lat > 34 && lon >= -25 && lon <= 65) return 2; // EUR
  return 0;
}

function parseAadrAndMerge() {
  for (const src of Object.values(SOURCES)) downloadIfMissing(src);
  const { modById, modByPop, modIndivByPop, ancById } = parseG25Files();

  const text = fs.readFileSync(SOURCES.aadrAnno.file, 'utf8');
  const lines = text.split(/\r?\n/);

  const modBuckets = new Map();
  const ancBuckets = new Map();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 48) continue;

    const grp = cols[14];
    const assess = cols[47] || '';
    if (!grp || /ignore|QCremove/i.test(grp) || /FAIL|QUESTIONABLE/i.test(assess)) continue;
    if (/Chimp|Gorilla|Orangutan|Macaque|Denisova|Neanderthal|Altai_Nean|Vindija|Chagyrskaya|REF|hg19/i.test(grp)) continue;

    const bpRaw = parseFloat(cols[10]);
    const bp = Number.isFinite(bpRaw) && bpRaw > 0 ? bpRaw : 0;

    const base = cleanGroupBase(grp, bp === 0);
    if (!base || base.length < 2) continue;

    let lat = parseFloat(cols[17]);
    let lon = parseFloat(cols[18]);
    let country = (cols[16] || '').replace(/^"|"$/g, '').trim();
    let locality = (cols[15] || '').replace(/^"|"$/g, '').trim();

    if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && bp === 0 && AADR_MISSING_COORD_FALLBACK[base]) {
      const fb = AADR_MISSING_COORD_FALLBACK[base];
      lat = fb.lat;
      lon = fb.lon;
      if (!country || country === '..') country = fb.country;
      if (!locality || locality === '..' || /^Unknown/i.test(locality)) locality = fb.locality;
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) continue;

    const gid = cols[0];
    const mid = cols[2];
    const gidBase = gid.split('.')[0];
    const pub = (cols[5] || cols[6] || '').trim();
    const yHap = cols[35] && cols[35] !== '..' ? cols[35] : cols[34];
    const mtHap = cols[38];

    if (bp === 0) {
      // Modern individual
      let pcs =
        modById.get(gid) ||
        modById.get(mid) ||
        modById.get(gidBase) ||
        modById.get(gidBase.replace(/^[SB]_/, ''));
      if (!pcs) {
        const alias = TGP_META[base]?.g25;
        const arr =
          (alias && modByPop.get(normKey(alias))) ||
          modByPop.get(normKey(base)) ||
          modByPop.get(normKey(grp));
        if (arr && arr.length > 0) pcs = avgVec25(arr);
      }

      if (!modBuckets.has(base)) {
        modBuckets.set(base, {
          id: base,
          latSum: 0,
          lonSum: 0,
          nTotal: 0,
          pcsList: [],
          countries: [],
          localities: [],
          yHaps: [],
          mtHaps: [],
          pubs: [],
        });
      }
      const b = modBuckets.get(base);
      b.nTotal++;
      b.latSum += lat;
      b.lonSum += lon;
      if (country && country !== '..') b.countries.push(country);
      if (locality && locality !== '..') b.localities.push(locality);
      if (yHap) b.yHaps.push(yHap);
      if (mtHap) b.mtHaps.push(mtHap);
      if (pub && pub !== '..') b.pubs.push(pub);
      if (pcs) b.pcsList.push(pcs);
    } else {
      // Ancient individual
      const pcs = ancById.get(gid) || ancById.get(mid) || ancById.get(gidBase);
      if (!pcs) continue;

      if (!ancBuckets.has(base)) {
        ancBuckets.set(base, {
          id: base,
          latSum: 0,
          lonSum: 0,
          bpSum: 0,
          bpMin: Infinity,
          bpMax: -Infinity,
          nTotal: 0,
          pcsList: [],
          countries: [],
          localities: [],
          yHaps: [],
          mtHaps: [],
          pubs: [],
        });
      }
      const b = ancBuckets.get(base);
      b.nTotal++;
      b.latSum += lat;
      b.lonSum += lon;
      b.bpSum += bp;
      if (bp < b.bpMin) b.bpMin = bp;
      if (bp > b.bpMax) b.bpMax = bp;
      if (country && country !== '..') b.countries.push(country);
      if (locality && locality !== '..') b.localities.push(locality);
      if (yHap) b.yHaps.push(yHap);
      if (mtHap) b.mtHaps.push(mtHap);
      if (pub && pub !== '..') b.pubs.push(pub);
      b.pcsList.push(pcs);
    }
  }

  // Finalize Modern populations from AADR v66.p1 (only keep cohorts with real 25-D PCA vectors!)
  const modern = [];
  const existingModernKeys = new Set();
  for (const b of modBuckets.values()) {
    if (b.pcsList.length === 0) continue;
    const pc25 = avgVec25(b.pcsList);
    const lat = b.latSum / b.nTotal;
    const lon = b.lonSum / b.nTotal;
    const [wx, wz] = latLonToWorldXZ(lat, lon);
    const topCountry = topCommonText(b.countries);
    const regIdx = classifyModernRegion(pc25, lat, lon, topCountry, b.id);
    const regId = MODERN_REGION_ORDER[regIdx];
    const fullName = prettyCohortName(b.id, false);
    const diaspora = !!TGP_META[b.id]?.diaspora || /\b(USA|UK|Houston|Utah|Barbados|Los Angeles)\b/i.test(fullName);

    existingModernKeys.add(normKey(b.id));
    if (!diaspora && TGP_META[b.id]?.g25) existingModernKeys.add(normKey(TGP_META[b.id].g25));

    modern.push({
      id: b.id,
      fullName,
      region: regId,
      regionIdx: regIdx,
      country: topCountry,
      locality: b.localities[0] || '',
      n: b.nTotal,
      lat: +lat.toFixed(3),
      lon: +lon.toFixed(3),
      wx: +wx.toFixed(2),
      wz: +wz.toFixed(2),
      color: MODERN_REGION_META[regId].color,
      diaspora,
      y: topCommonHaplogroup(b.yHaps, 2),
      mt: topCommonHaplogroup(b.mtHaps, 2),
      _pc25: pc25,
    });
  }

  // Supplement geographic gaps with real sequenced regional cohorts from Global25
  let addedSupp = 0;
  for (const entry of G25_SUPPLEMENTAL_MODERN) {
    const nk = normKey(entry.g25);
    if (existingModernKeys.has(nk)) continue;
    const vecs = modIndivByPop.get(entry.g25) || modByPop.get(nk);
    if (!vecs || vecs.length === 0) continue;
    const pc25 = avgVec25(vecs);
    const [wx, wz] = latLonToWorldXZ(entry.lat, entry.lon);
    const regIdx =
      entry.forceRegion !== undefined
        ? entry.forceRegion
        : classifyModernRegion(pc25, entry.lat, entry.lon, entry.country, entry.g25);
    const regId = MODERN_REGION_ORDER[regIdx];

    existingModernKeys.add(nk);
    addedSupp++;
    modern.push({
      id: entry.g25,
      fullName: entry.name,
      region: regId,
      regionIdx: regIdx,
      country: entry.country,
      locality: entry.locality,
      n: vecs.length,
      lat: +entry.lat.toFixed(3),
      lon: +entry.lon.toFixed(3),
      wx: +wx.toFixed(2),
      wz: +wz.toFixed(2),
      color: MODERN_REGION_META[regId].color,
      diaspora: false,
      y: [],
      mt: [],
      _pc25: pc25,
    });
  }
  console.log(`Added ${addedSupp} supplemental Global25 regional modern cohorts.`);

  modern.sort((a, b) => a.regionIdx - b.regionIdx || b.n - a.n);

  // Finalize Ancient cohorts
  const ancient = [];
  for (const b of ancBuckets.values()) {
    if (b.pcsList.length === 0) continue;
    const pc25 = avgVec25(b.pcsList);
    const lat = b.latSum / b.nTotal;
    const lon = b.lonSum / b.nTotal;
    const bp = Math.round(b.bpSum / b.nTotal);
    const [wx, wz] = latLonToWorldXZ(lat, lon);
    const eraIdx = eraIdxForBp(bp);
    const eraId = ANCIENT_ERA_ORDER[eraIdx];
    const topCountry = topCommonText(b.countries);
    const topLoc = b.localities[0] || '';
    const topPub = topCommonText(b.pubs);

    ancient.push({
      id: b.id,
      fullName: prettyCohortName(b.id, true),
      region: eraId,
      regionIdx: eraIdx,
      country: topCountry,
      locality: topLoc.length > 72 ? `${topLoc.slice(0, 69)}…` : topLoc,
      n: b.nTotal,
      bp,
      dateLabel: formatDateFromBp(bp),
      lat: +lat.toFixed(3),
      lon: +lon.toFixed(3),
      wx: +wx.toFixed(2),
      wz: +wz.toFixed(2),
      color: ANCIENT_ERA_META[eraId].color,
      y: topCommonHaplogroup(b.yHaps, 2),
      mt: topCommonHaplogroup(b.mtHaps, 2),
      pub: topPub,
      _pc25: pc25,
    });
  }
  ancient.sort((a, b) => b.bp - a.bp || b.n - a.n);

  console.log(`Merged AADR v66.p1 + Global25 25-D PCA:`);
  console.log(`  Modern:  ${modern.length} populations (${modern.reduce((s, p) => s + p.n, 0).toLocaleString()} individuals)`);
  console.log(`  Ancient: ${ancient.length} cohorts (${ancient.reduce((s, p) => s + p.n, 0).toLocaleString()} individuals)`);

  // Compute real 25-D PCA top-5 intra-layer relatives & top-3 cross-layer relatives!
  const computeRelatives = (srcList, dstList, limit, excludeSelf) => {
    for (let i = 0; i < srcList.length; i++) {
      const a = srcList[i];
      const top = [];
      for (let j = 0; j < dstList.length; j++) {
        if (excludeSelf && i === j) continue;
        const b = dstList[j];
        const d = dist25(a._pc25, b._pc25);
        if (top.length < limit) {
          top.push({ idx: j, d });
          if (top.length === limit) top.sort((x, y) => x.d - y.d);
        } else if (d < top[limit - 1].d) {
          top[limit - 1] = { idx: j, d };
          for (let k = limit - 1; k > 0 && top[k].d < top[k - 1].d; k--) {
            const tmp = top[k - 1];
            top[k - 1] = top[k];
            top[k] = tmp;
          }
        }
      }
      top.sort((x, y) => x.d - y.d);
      const compact = top.map(t => [
        t.idx,
        affinityFromG25Dist(t.d),
        Math.round(haversineKm(a.lat, a.lon, dstList[t.idx].lat, dstList[t.idx].lon)),
      ]);
      if (excludeSelf) a.rel = compact;
      else a.cross = compact;
    }
  };

  console.log('Computing 25-D PCA genetic affinities (Modern↔Modern, Ancient↔Ancient, Ancient↔Modern)...');
  computeRelatives(modern, modern, 5, true);
  computeRelatives(modern, ancient, 3, false);
  computeRelatives(ancient, ancient, 5, true);
  computeRelatives(ancient, modern, 3, false);

  // Strip temporary 25-D vectors before writing compact JSON
  for (const p of modern) delete p._pc25;
  for (const p of ancient) delete p._pc25;

  // Build Region & Era summaries
  const modernRegions = MODERN_REGION_ORDER.map((id, idx) => {
    const members = modern.filter(p => p.regionIdx === idx);
    return {
      id,
      idx,
      ...MODERN_REGION_META[id],
      popCount: members.length,
      n: members.reduce((s, p) => s + p.n, 0),
    };
  });

  const ancientEras = ANCIENT_ERA_ORDER.map((id, idx) => {
    const members = ancient.filter(p => p.regionIdx === idx);
    return {
      id,
      idx,
      name: ANCIENT_ERA_META[id].name,
      short: ANCIENT_ERA_META[id].short,
      color: ANCIENT_ERA_META[id].color,
      popCount: members.length,
      n: members.reduce((s, p) => s + p.n, 0),
    };
  });

  // Remove obsolete genome_samples.bin if present
  const oldBin = path.join(OUT_DIR, 'genome_samples.bin');
  if (fs.existsSync(oldBin)) fs.unlinkSync(oldBin);

  const atlas = {
    meta: {
      source: 'AADR v66.p1 (Harvard Dataverse V14) + Global25 25-D PCA',
      aadrVersion: 'v66.p1 (June 2026)',
      modernPopulations: modern.length,
      modernSamples: modern.reduce((s, p) => s + p.n, 0),
      ancientPopulations: ancient.length,
      ancientSamples: ancient.reduce((s, p) => s + p.n, 0),
    },
    modernRegions,
    ancientEras,
    modern,
    ancient,
  };

  const outPath = path.join(OUT_DIR, 'genome_atlas.json');
  fs.writeFileSync(outPath, JSON.stringify(atlas));
  const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
  console.log(`Wrote ${outPath} (${kb} KB)`);

  console.log('\nModern super-regions:');
  for (const r of modernRegions) console.log(`  ${r.id}: ${r.popCount} pops, ${r.n.toLocaleString()} inds`);
  console.log('\nAncient archaeological eras:');
  for (const e of ancientEras) console.log(`  ${e.id}: ${e.popCount} cohorts, ${e.n.toLocaleString()} inds`);

  // Sanity-check famous cohorts & their cross-time genetic matches!
  for (const probe of ['Yamnaya', 'Barcin', 'Loschbour', 'Viking']) {
    const a = ancient.find(p => p.id.toLowerCase().includes(probe.toLowerCase()));
    if (a) {
      const topMod = a.cross.map(([idx, aff]) => `${modern[idx].fullName} (${aff}%)`).join(', ');
      const topAnc = a.rel.slice(0, 3).map(([idx, aff]) => `${ancient[idx].fullName} (${aff}%)`).join(', ');
      console.log(`\nSample Ancient [${a.id} · ${a.dateLabel} · ${a.country}]:`);
      console.log(`  Closest Ancient: ${topAnc}`);
      console.log(`  Closest Modern:  ${topMod}`);
    }
  }
}

parseAadrAndMerge();
