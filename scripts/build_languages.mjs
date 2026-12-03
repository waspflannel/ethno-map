/**
 * Pure-Node Global Spoken Languages ETL & Palette Compiler.
 *
 * Downloads, joins, and compiles:
 *   1. Unicode CLDR v49 — supplemental/territoryInfo.json
 *      (spoken language percentages & official status per ISO-2 territory)
 *   2. Unicode CLDR v49 — main/en/languages.json
 *      (English display names for BCP-47 / ISO language tags)
 *   3. Unicode CLDR v49 — supplemental/codeMappings.json
 *      (ISO-3 <-> ISO-2 territory code mapping)
 *   4. Glottolog v5.4 (CLDF) — cldf/languages.csv
 *      (top-level language family taxonomy, ISO 639-3 mapping, isolates, coordinates, and
 *       total living spoken languages per country)
 *   5. SIL ISO 639-3 (iso-639-3.tab & iso-639-3-macrolanguages.tab)
 *      (official ISO 639-1 <-> ISO 639-3 and macrolanguage -> individual member code mappings
 *       used to join CLDR languages with sub-national spoken-area polygons)
 *
 * Joins against public/world/countries.json and writes:
 *   public/languages/countries_languages.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = '/tmp/languages-raw';
const OUT_DIR = path.join(ROOT, 'public', 'languages');
const OUT_FILE = path.join(OUT_DIR, 'countries_languages.json');
const COUNTRIES_FILE = path.join(ROOT, 'public', 'world', 'countries.json');
const IMB_FILE = path.join(ROOT, 'public', 'ethno', 'imb2026.json');

fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const SOURCES = {
  territoryInfo: {
    url: 'https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-core/supplemental/territoryInfo.json',
    file: path.join(CACHE_DIR, 'territoryInfo.json'),
  },
  languagesEn: {
    url: 'https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-localenames-full/main/en/languages.json',
    file: path.join(CACHE_DIR, 'languages.json'),
  },
  codeMappings: {
    url: 'https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-core/supplemental/codeMappings.json',
    file: path.join(CACHE_DIR, 'codeMappings.json'),
  },
  glottologLanguages: {
    url: 'https://raw.githubusercontent.com/glottolog/glottolog-cldf/master/cldf/languages.csv',
    file: path.join(CACHE_DIR, 'glottolog_languages.csv'),
  },
  silIso639: {
    url: 'https://iso639-3.sil.org/sites/iso639-3/files/downloads/iso-639-3.tab',
    file: path.join(CACHE_DIR, 'iso-639-3.tab'),
  },
  silMacrolanguages: {
    url: 'https://iso639-3.sil.org/sites/iso639-3/files/downloads/iso-639-3-macrolanguages.tab',
    file: path.join(CACHE_DIR, 'iso-639-3-macrolanguages.tab'),
  },
};

function downloadIfMissing({ url, file }) {
  if (fs.existsSync(file) && fs.statSync(file).size > 1000) return;
  console.log(`Downloading ${url} -> ${file}`);
  execFileSync('curl', ['-fsSL', '-o', file, url], { stdio: 'inherit' });
}

function parseTsv(text) {
  let clean = text;
  if (clean.charCodeAt(0) === 0xfeff) clean = clean.slice(1);
  const lines = clean.split(/\r?\n/);
  if (lines.length === 0) return [];
  const header = lines[0].split('\t').map(h => h.trim());
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const cols = line.split('\t');
    const obj = {};
    for (let j = 0; j < header.length; j++) obj[header[j]] = (cols[j] ?? '').trim();
    out.push(obj);
  }
  return out;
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
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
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

// Natural Earth custom / non-standard ISO-3 codes -> ISO-2 codes used in CLDR & Glottolog
const ISO3_TO_ISO2_OVERRIDES = {
  PSX: 'PS', // Palestine
  SDS: 'SS', // South Sudan
  SOL: 'SO', // Somaliland
  SAH: 'EH', // Western Sahara
  KOS: 'XK', // Kosovo
  CYN: 'CY', // Northern Cyprus (handled with Turkish primary adjustment below)
  ALD: 'AX', // Åland
  IOA: 'CX', // Indian Ocean Territories (Christmas / Cocos Islands)
};

// Complete ISO 639-1 (2-letter) -> representative ISO 639-3 code in Glottolog v5.4
const ISO1_TO_ISO3 = {
  aa: 'aar', ab: 'abk', ae: 'ave', af: 'afr', ak: 'aka', am: 'amh', an: 'arg', ar: 'arb',
  as: 'asm', av: 'ava', ay: 'ayr', az: 'azj', ba: 'bak', be: 'bel', bg: 'bul', bh: 'bho',
  bi: 'bis', bm: 'bam', bn: 'ben', bo: 'bod', br: 'bre', bs: 'bos', ca: 'cat', ce: 'che',
  ch: 'cha', co: 'cos', cr: 'crj', cs: 'ces', cu: 'chu', cv: 'chv', cy: 'cym', da: 'dan',
  de: 'deu', dv: 'div', dz: 'dzo', ee: 'ewe', el: 'ell', en: 'eng', eo: 'epo', es: 'spa',
  et: 'ekk', eu: 'eus', fa: 'pes', ff: 'fuc', fi: 'fin', fj: 'fij', fo: 'fao', fr: 'fra',
  fy: 'fry', ga: 'gle', gd: 'gla', gl: 'glg', gn: 'gug', gu: 'guj', gv: 'glv', ha: 'hau',
  he: 'heb', hi: 'hin', ho: 'hmo', hr: 'hrv', ht: 'hat', hu: 'hun', hy: 'hye', hz: 'her',
  ia: 'ina', id: 'ind', ie: 'ile', ig: 'ibo', ii: 'iii', ik: 'esi', io: 'ido', is: 'isl',
  it: 'ita', iu: 'ike', ja: 'jpn', jv: 'jav', ka: 'kat', kg: 'kng', ki: 'kik', kj: 'kua',
  kk: 'kaz', kl: 'kal', km: 'khm', kn: 'kan', ko: 'kor', kr: 'knc', ks: 'kas', ku: 'kmr',
  kv: 'kpv', kw: 'cor', ky: 'kir', la: 'lat', lb: 'ltz', lg: 'lug', li: 'lim', ln: 'lin',
  lo: 'lao', lt: 'lit', lu: 'lub', lv: 'lvs', mg: 'plt', mh: 'mah', mi: 'mri', mk: 'mkd',
  ml: 'mal', mn: 'khk', mr: 'mar', ms: 'zsm', mt: 'mlt', my: 'mya', na: 'nau', nb: 'nob',
  nd: 'nde', ne: 'npi', ng: 'ndo', nl: 'nld', nn: 'nno', no: 'nob', nr: 'nbl', nv: 'nav',
  ny: 'nya', oc: 'oci', oj: 'ojs', om: 'gaz', or: 'ory', os: 'oss', pa: 'pan', pi: 'pli',
  pl: 'pol', ps: 'pbu', pt: 'por', qu: 'quz', rm: 'roh', rn: 'run', ro: 'ron', ru: 'rus',
  rw: 'kin', sa: 'san', sc: 'sro', sd: 'snd', se: 'sme', sg: 'sag', sh: 'hrv', si: 'sin',
  sk: 'slk', sl: 'slv', sm: 'smo', sn: 'sna', so: 'som', sq: 'als', sr: 'srp', ss: 'ssw',
  st: 'sot', su: 'sun', sv: 'swe', sw: 'swh', ta: 'tam', te: 'tel', tg: 'tgk', th: 'tha',
  ti: 'tir', tk: 'tuk', tl: 'tgl', tn: 'tsn', to: 'ton', tr: 'tur', ts: 'tso', tt: 'tat',
  tw: 'aka', ty: 'tah', ug: 'uig', uk: 'ukr', ur: 'urd', uz: 'uzn', ve: 'ven', vi: 'vie',
  vo: 'vol', wa: 'wln', wo: 'wol', xh: 'xho', yi: 'ydd', yo: 'yor', za: 'zyb', zh: 'cmn',
  zu: 'zul',
};

// Macrolanguage / alias ISO 639-3 codes in CLDR -> individual language ISO 639-3 in Glottolog
const ISO3_MACROLANG_FALLBACK = {
  ara: 'arb', aym: 'ayr', aze: 'azj', bal: 'bgp', ber: 'tzm', bik: 'bcl', bua: 'bxr',
  chm: 'mhr', cre: 'crj', del: 'unm', din: 'dik', doi: 'dgo', est: 'ekk', fas: 'pes',
  fil: 'tgl', ful: 'fuc', gba: 'gbp', gon: 'gno', grn: 'gug', hai: 'hdn', hbs: 'hrv',
  hmn: 'mww', iku: 'ike', ipk: 'esi', jrb: 'aju', kau: 'knc', kln: 'sgc', kok: 'knn',
  kom: 'kpv', kon: 'kng', kpe: 'gkp', kur: 'kmr', lah: 'pnb', lav: 'lvs', luy: 'lkb',
  man: 'mnk', mlg: 'plt', mon: 'khk', msa: 'zsm', mwr: 'rwr', nah: 'nhe', nep: 'npi',
  nor: 'nob', oji: 'ojs', ori: 'ory', orm: 'gaz', pus: 'pbu', que: 'quz', raj: 'mup',
  rom: 'rmy', sqi: 'als', srd: 'sro', swa: 'swh', syr: 'aii', tmh: 'thv', uzb: 'uzn',
  yid: 'ydd', zap: 'zai', zha: 'zyb', zho: 'cmn', zza: 'diq',
  // Specific regional / historical / CLDR varieties
  als: 'als', // Tosk Albanian
  aln: 'aln', // Gheg Albanian
  ar: 'arb',
  bho: 'bho',
  ckb: 'ckb',
  cnr: 'srp', // Montenegrin
  dtp: 'dtp',
  egl: 'egl',
  fit: 'fit',
  fkv: 'fkv',
  frc: 'frc',
  gsw: 'gsw',
  ksh: 'ksh',
  lzh: 'lzh',
  mol: 'ron',
  mwl: 'mwl',
  nds: 'nds',
  nso: 'nso',
  pcd: 'pcd',
  pdc: 'pdc',
  pfl: 'pfl',
  pms: 'pms',
  prg: 'prg',
  quc: 'quc',
  rgn: 'rgn',
  rmf: 'rmf',
  rmo: 'rmo',
  rue: 'rue',
  scn: 'scn',
  sco: 'sco',
  sdc: 'sdc',
  sdn: 'sdn',
  sli: 'sli',
  sma: 'sma',
  smj: 'smj',
  smn: 'smn',
  sms: 'sms',
  stq: 'stq',
  szl: 'szl',
  vec: 'vec',
  vls: 'vls',
  vmf: 'vmf',
  wae: 'wae',
  wbp: 'wbp',
  wuu: 'wuu',
  yue: 'yue',
  zea: 'zea',
  // Additional CLDR macrolanguages / retired ISO codes
  bh: 'bho',
  bnt: 'swh',
  cpe: 'jam',
  cpf: 'hat',
  cpp: 'kea',
  crp: 'tpi',
  inc: 'hin',
  ine: 'eng',
  ira: 'pes',
  khi: 'naq',
  map: 'ind',
  nic: 'yor',
  paa: 'tpi',
  phi: 'tgl',
  roa: 'spa',
  sai: 'quz',
  sem: 'arb',
  sit: 'cmn',
  sla: 'rus',
  ssa: 'luo',
  tai: 'tha',
  tut: 'tur',
  unr: 'unr',
  bhb: 'bhb',
  bgn: 'bgn',
  bgc: 'bgc',
  bra: 'bra',
  bsk: 'bsk',
  ccp: 'ccp',
  crh: 'crh',
  dty: 'dty',
  esu: 'esu',
  gbz: 'gbz',
  gom: 'gom',
  grt: 'grt',
  hnj: 'hnj',
  hsn: 'hsn',
  kcg: 'kcg',
  kfy: 'kfy',
  khw: 'khw',
  kru: 'kru',
  lrc: 'lrc',
  mai: 'mai',
  mni: 'mni',
  mzn: 'mzn',
  new: 'new',
  sat: 'sat',
  tcy: 'tcy',
  trw: 'trw',
  wsg: 'wsg',
  xnr: 'xnr',
  // Glottolog bookkeeping/merged ISO codes
  sh: 'hrv',
  no: 'nob',
  iw: 'heb',
  in: 'ind',
  ji: 'ydd',
  jw: 'jav',
  // A few CLDR codes mapped to Glottolog equivalents
  him: 'kfy',
  tw: 'aka',
  eml: 'egl',
  // Retired/split codes in CLDR territoryInfo
  aao: 'arq',
  abh: 'taj',
  acm: 'acm',
  acq: 'acq',
  acw: 'acw',
  acx: 'acx',
  acy: 'acy',
  adf: 'adf',
  aeb: 'aeb',
  aec: 'aec',
  afb: 'afb',
  ajp: 'apc',
  apc: 'apc',
  apd: 'apd',
  arb: 'arb',
  arq: 'arq',
  ars: 'ars',
  ary: 'ary',
  arz: 'arz',
  auz: 'auz',
  avl: 'avl',
  ayh: 'ayh',
  ayl: 'ayl',
  ayn: 'ayn',
  ayp: 'ayp',
  bbz: 'shu',
  pga: 'pga',
  shu: 'shu',
  ssh: 'ssh',
  // Additional CLDR macro/regional tags
  swa: 'swh',
  swc: 'swc',
  swh: 'swh',
  zsm: 'zsm',
  zlm: 'zsm',
  zmi: 'zmi',
  meo: 'meo',
  mfa: 'mfa',
  msi: 'msi',
  bjn: 'bjn',
  min: 'min',
  ljp: 'ljp',
  // Chinese varieties
  cmn: 'cmn',
  cjy: 'cjy',
  cpx: 'cpx',
  czh: 'czh',
  czo: 'czo',
  gan: 'gan',
  hak: 'hak',
  mnp: 'mnp',
  nan: 'nan',
  // Additional Glottolog fallbacks
  khb: 'khb',
  lcp: 'lcp',
  stu: 'stu',
  tdd: 'tdd',
  nxq: 'nxq',
  kpe: 'gkp',
  men: 'men',
  tem: 'tem',
  fub: 'fub',
  fuf: 'fuf',
  fuq: 'fuq',
  fuv: 'fuv',
  gaz: 'gaz',
  hae: 'hae',
  gax: 'gax',
  knc: 'knc',
  kby: 'kby',
  pbu: 'pbu',
  pbt: 'pbt',
  pst: 'pst',
  pes: 'pes',
  prs: 'prs',
  azb: 'azb',
  azj: 'azj',
  kmr: 'kmr',
  sdh: 'sdh',
  uzn: 'uzn',
  uzs: 'uzs',
  quz: 'quz',
  quy: 'quy',
  quh: 'quh',
  qvi: 'qvi',
  quw: 'quw',
  quf: 'quf',
  qub: 'qub',
  qup: 'qup',
  qve: 'qve',
  qwh: 'qwh',
  qxo: 'qxo',
  qxr: 'qxr',
  gug: 'gug',
  nhn: 'nhn',
  nhe: 'nhe',
  nhw: 'nhw',
  ncj: 'ncj',
  ngu: 'ngu',
  azg: 'azg',
  sro: 'sro',
  src: 'src',
  sdc: 'sdc',
  sdn: 'sdn',
  ekk: 'ekk',
  vro: 'vro',
  lvs: 'lvs',
  ltg: 'ltg',
  npi: 'npi',
  ory: 'ory',
  ydd: 'ydd',
  yih: 'yih',
  diq: 'diq',
  kiu: 'kiu',
  pnb: 'pnb',
  skr: 'skr',
  hnd: 'hnd',
  hno: 'hno',
  phr: 'phr',
  rmy: 'rmy',
  rmn: 'rmn',
  rml: 'rml',
  rmw: 'rmw',
  rmc: 'rmc',
  rmf: 'rmf',
  rmo: 'rmo',
  aii: 'aii',
  cld: 'cld',
  tru: 'tru',
  thv: 'thv',
  taq: 'taq',
  ttq: 'ttq',
  thz: 'thz',
  bcl: 'bcl',
  bik: 'bcl',
  bxr: 'bxr',
  bxu: 'bxu',
  bxm: 'bxm',
  mhr: 'mhr',
  mrj: 'mrj',
  dik: 'dik',
  dip: 'dip',
  diw: 'diw',
  dib: 'dib',
  dks: 'dks',
  dgo: 'dgo',
  gno: 'gno',
  gon: 'gno',
  ggo: 'esg',
  mww: 'mww',
  hnj: 'hnj',
  sgc: 'sgc',
  niq: 'niq',
  pko: 'pko',
  spy: 'spy',
  eyo: 'eyo',
  oki: 'oki',
  knn: 'knn',
  gom: 'gom',
  kpv: 'kpv',
  koi: 'koi',
  kng: 'kng',
  kwy: 'kwy',
  ldi: 'ldi',
  lkb: 'lkb',
  bxk: 'bxk',
  rag: 'rag',
  mnk: 'mnk',
  emk: 'emk',
  mlq: 'mlq',
  plt: 'plt',
  bhr: 'bhr',
  msh: 'msh',
  skg: 'skg',
  tdx: 'tdx',
  tkg: 'tkg',
  txy: 'txy',
  xmv: 'xmv',
  xmw: 'xmw',
  khk: 'khk',
  mvf: 'mvf',
  rwr: 'rwr',
  mve: 'mve',
  swv: 'swv',
  mtr: 'mtr',
  dhd: 'dhd',
  mup: 'mup',
  hoq: 'hoq',
  bgq: 'bgq',
  gju: 'gju',
  lmn: 'lmn',
  wbr: 'wbr',
  ojs: 'ojs',
  ojg: 'ojg',
  ojb: 'ojb',
  ojc: 'ojc',
  ojw: 'ojw',
  otw: 'otw',
  ciw: 'ciw',
  crj: 'crj',
  crk: 'crk',
  crl: 'crl',
  crm: 'crm',
  csw: 'csw',
  cwd: 'cwd',
  ike: 'ike',
  ikt: 'ikt',
  esi: 'esi',
  esk: 'esk',
  ayr: 'ayr',
  ayc: 'ayc',
  zyb: 'zyb',
  zch: 'zch',
  zeh: 'zeh',
  zgb: 'zgb',
  zgm: 'zgm',
  zgn: 'zgn',
  zhd: 'zhd',
  zhn: 'zhn',
  zlj: 'zlj',
  zln: 'zln',
  zlq: 'zlq',
  zqe: 'zqe',
  zyd: 'zyd',
  zyj: 'zyj',
  zyn: 'zyn',
  zzj: 'zzj',
  // Additional specific codes that may appear in CLDR
  bar: 'bar',
  frp: 'frp',
  fur: 'fur',
  lij: 'lij',
  lmo: 'lmo',
  nap: 'nap',
  rup: 'rup',
  sgs: 'sgs',
  ext: 'ext',
  mzn: 'mzn',
  tly: 'tly',
  glk: 'glk',
  bqi: 'bqi',
  lki: 'lki',
  khq: 'khq',
  ses: 'ses',
  twq: 'twq',
  dje: 'dje',
  // Non-standard / macro codes sometimes in CLDR
  gsw: 'gsw',
  kea: 'kea',
  pap: 'pap',
  pis: 'pis',
  tpi: 'tpi',
  bi: 'bis',
  srn: 'srn',
  srm: 'srm',
  crs: 'crs',
  mfe: 'mfe',
  rcf: 'rcf',
  acf: 'acf',
  gcr: 'gcr',
  gcf: 'gcf',
  jam: 'jam',
  kri: 'kri',
  pcm: 'pcm',
  fpe: 'fpe',
  wes: 'wes',
  bjs: 'bjs',
  bah: 'bah',
  gyn: 'gyn',
  vic: 'vic',
  aig: 'aig',
  svc: 'svc',
  gcl: 'gcl',
  tgh: 'tgh',
  trf: 'trf',
  bzj: 'bzj',
  icr: 'icr',
  bzk: 'bzk',
  rop: 'rop',
  tcs: 'tcs',
  pih: 'pih',
  hwc: 'hwc',
  ngm: 'ngm',
  pre: 'pre',
  cri: 'cri',
  fab: 'fab',
  pov: 'pov',
  aoa: 'aoa',
  cpe: 'jam',
  // Remaining Glottolog-specific ISO mappings
  ecy: 'ecy',
  mey: 'mey',
  apd: 'apd',
  abq: 'abq',
  lzz: 'lzz',
  pnt: 'pnt',
  rif: 'rif',
  shi: 'shi',
  vai: 'vai',
};

// Direct family overrides for historical/creole/artificial/meta tags not directly in Glottolog ISO639P3code
const DIRECT_FAMILY_OVERRIDES = {
  eo: 'Constructed',
  ia: 'Constructed',
  ie: 'Constructed',
  io: 'Constructed',
  jbo: 'Constructed',
  vo: 'Constructed',
  la: 'Indo-European',
  cu: 'Indo-European',
  pi: 'Indo-European',
  sa: 'Indo-European',
  ae: 'Indo-European',
  lzh: 'Sino-Tibetan',
  // Creoles (classified by lexifier or Creole family in Glottolog — Glottolog classifies many creoles under Indo-European/Atlantic-Congo)
  gcf: 'Indo-European',
  gcr: 'Indo-European',
  rcf: 'Indo-European',
  mfe: 'Indo-European',
  crs: 'Indo-European',
  acf: 'Indo-European',
  ht: 'Indo-European',
  pap: 'Indo-European',
  kea: 'Indo-European',
  pov: 'Indo-European',
  cri: 'Indo-European',
  srn: 'Indo-European',
  tpi: 'Indo-European',
  bi: 'Indo-European',
  pis: 'Indo-European',
  kri: 'Indo-European',
  pcm: 'Indo-European',
  jam: 'Indo-European',
  pih: 'Indo-European',
  // Additional CLDR tags
  fil: 'Austronesian',
  cnr: 'Indo-European',
  sh: 'Indo-European',
  bh: 'Indo-European',
  him: 'Indo-European',
  unr: 'Austroasiatic',
  stu: 'Austroasiatic',
  ecy: 'Afro-Asiatic',
  man: 'Mande',
  ber: 'Afro-Asiatic',
  nah: 'Uto-Aztecan',
  zap: 'Otomanguean',
  del: 'Algic',
  hai: 'Haida',
  gba: 'Atlantic-Congo',
  fat: 'Atlantic-Congo',
  tw: 'Atlantic-Congo',
  ak: 'Atlantic-Congo',
  unx: 'Austroasiatic',
  rmu: 'Indo-European',
  nqo: 'Mande',
  kro: 'Atlantic-Congo',
  prd: 'Indo-European',
  len: 'Lencan',
  xin: 'Xincan',
};

const DISPLAY_NAME_OVERRIDES = {
  kro: 'Kru',
};

// Non-spoken/meta Glottolog family IDs excluded from `totalLivingLanguages`
const EXCLUDED_GLOTTOLOG_FAMILIES = new Set([
  'book1242', // Bookkeeping
  'unat1236', // Unattested
  'arti1236', // Artificial Language
  'sign1238', // Sign Language
  'spee1234', // Speech Register
  'pseu1234', // Pseudo Family
]);

// Official status precedence when deduplicating script subtags within a territory
const OFFICIAL_RANK = {
  official: 3,
  de_facto_official: 2,
  official_regional: 1,
};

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
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = v => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// Harmonized dusk-cartographic palette aligned with Ethno-Map & Glottolog taxonomy
const FAMILY_HSL_PRESETS = {
  'Indo-European': [28, 0.70, 0.56],
  'Sino-Tibetan': [4, 0.68, 0.56],
  'Atlantic-Congo': [152, 0.60, 0.48],
  'Afro-Asiatic': [44, 0.72, 0.55],
  'Austronesian': [194, 0.66, 0.51],
  'Turkic': [76, 0.58, 0.50],
  'Uralic': [224, 0.64, 0.60],
  'Dravidian': [332, 0.64, 0.56],
  'Austroasiatic': [114, 0.54, 0.50],
  'Tai-Kadai': [168, 0.64, 0.50],
  'Japonic': [348, 0.70, 0.62],
  'Koreanic': [246, 0.60, 0.62],
  'Mongolic-Khitan': [16, 0.66, 0.52],
  'Kartvelian': [312, 0.56, 0.58],
  'Nakh-Daghestanian': [274, 0.56, 0.58],
  'Abkhaz-Adyge': [296, 0.54, 0.56],
  'Nilotic': [284, 0.58, 0.58],
  'Central Sudanic': [304, 0.54, 0.55],
  'Mande': [176, 0.58, 0.48],
  'Songhay': [62, 0.58, 0.52],
  'Saharan': [36, 0.62, 0.52],
  'Khoe-Kwadi': [38, 0.60, 0.54],
  'Quechuan': [40, 0.76, 0.56],
  'Aymaran': [22, 0.68, 0.54],
  'Tupian': [144, 0.62, 0.48],
  'Arawakan': [184, 0.60, 0.49],
  'Mayan': [126, 0.60, 0.49],
  'Uto-Aztecan': [12, 0.68, 0.55],
  'Otomanguean': [318, 0.58, 0.56],
  'Eskimo-Aleut': [208, 0.68, 0.62],
  'Nuclear Trans New Guinea': [354, 0.62, 0.54],
  'Pama-Nyungan': [32, 0.64, 0.54],
  'Language Isolate': [268, 0.56, 0.62],
  'Constructed': [200, 0.30, 0.56],
  'Unclassified': [264, 0.22, 0.52],
};

// Curated visually distinct primary-language colors for major global languages so adjacent
// countries speaking different Indo-European or major languages are effortlessly legible!
const LANGUAGE_COLOR_PRESETS = {
  en: '#4c9be8', // English — crisp cerulean
  es: '#e67d35', // Spanish — warm terracotta amber
  pt: '#2fb878', // Portuguese — emerald
  fr: '#7c74e8', // French — royal iris
  de: '#d6a438', // German — golden ochre
  ru: '#d9535c', // Russian — crimson rose
  zh: '#e04842', // Chinese — vermilion
  ar: '#d8b43c', // Arabic — desert gold
  hi: '#e88b3a', // Hindi — saffron
  bn: '#38b58a', // Bengali — delta jade
  ur: '#48a868', // Urdu — deep emerald
  pa: '#d86e42', // Punjabi — burnt sienna
  id: '#2ab3cf', // Indonesian — archipelago cyan
  ms: '#3bc2b0', // Malay — seafoam teal
  ja: '#e8688c', // Japanese — sakura coral
  ko: '#6c88eb', // Korean — cobalt periwinkle
  vi: '#57c24c', // Vietnamese — bamboo green
  th: '#2cc2a2', // Thai — Andaman turquoise
  tr: '#86c23f', // Turkish — Anatolian olive-lime
  fa: '#c86cd4', // Persian — amethyst
  it: '#4cb896', // Italian — Tuscan sage-teal
  pl: '#e26a78', // Polish — berry coral
  uk: '#4898d8', // Ukrainian — steppe azure
  nl: '#eb8b34', // Dutch — vivid orange
  sv: '#548ae0', // Swedish — Nordic blue
  no: '#4876cc', // Norwegian — fjord indigo
  nb: '#4876cc',
  da: '#cf5c6e', // Danish — Nordic crimson
  fi: '#668ce6', // Finnish — lake blue
  el: '#4faee6', // Greek — Aegean sky
  ro: '#c9a638', // Romanian — Carpathian gold
  hu: '#8c6ee0', // Hungarian — violet
  cs: '#c96b94', // Czech — plum rose
  sk: '#b87cd6', // Slovak — lavender
  bg: '#5bb86c', // Bulgarian — Balkan green
  sr: '#7484d8', // Serbian — slate cobalt
  hr: '#5c9ec9', // Croatian — Adriatic blue
  bs: '#4da8a4', // Bosnian — river teal
  sq: '#d65668', // Albanian — ruby
  sw: '#36c278', // Swahili — savanna emerald
  am: '#d9a446', // Amharic — highland gold
  so: '#c98838', // Somali — Horn amber
  ha: '#cfa63c', // Hausa — Sahel ochre
  yo: '#2ea86a', // Yoruba — forest green
  ig: '#44b882', // Igbo — verdant
  zu: '#3eb868', // Zulu — Natal green
  af: '#6ca8e0', // Afrikaans — Cape blue
  my: '#d96254', // Burmese — lacquer red
  km: '#66bd4a', // Khmer — Angkor green
  lo: '#36baa8', // Lao — Mekong teal
  tl: '#36b5d8', // Tagalog / Filipino
  fil: '#36b5d8',
  kk: '#9ec442', // Kazakh — steppe chartreuse
  uz: '#74bd48', // Uzbek — Samarkand green
  az: '#5cb558', // Azerbaijani — Caspian green
  tk: '#82b546', // Turkmen — oasis lime
  ky: '#a6be44', // Kyrgyz — Tien Shan lime
  mn: '#d66838', // Mongolian — steppe copper
  ka: '#cc62b8', // Georgian — wine magenta
  hy: '#d4745c', // Armenian — apricot coral
  he: '#5c92e6', // Hebrew — Mediterranean blue
  ps: '#b876d4', // Pashto — Hindu Kush violet
  tg: '#c472b8', // Tajik — Pamir orchid
  ne: '#de784c', // Nepali — Himalayan rust
  si: '#d96894', // Sinhala — Ceylon rose
  ta: '#d6548c', // Tamil — magenta rose
  te: '#cf64a4', // Telugu — orchid
  kl: '#5cb4e6', // Kalaallisut — Arctic ice blue
  is: '#5e96dc', // Icelandic — glacier blue
  ga: '#44b86a', // Irish — shamrock
  cy: '#cf5a6a', // Welsh — dragon red
  eu: '#9c72e0', // Basque — isolate purple
  ca: '#db8642', // Catalan — ochre
  gn: '#38bd74', // Guarani — Parana green
  qu: '#e09a38', // Quechua — Andean gold
  ht: '#8e74e0', // Haitian Creole — indigo-violet
  mg: '#38a8c4', // Malagasy — Indian Ocean cyan
  rw: '#42b872', // Kinyarwanda
  rn: '#50bd7c', // Rundi
  sn: '#38ae6e', // Shona
  ny: '#48b578', // Nyanja
  tn: '#3ca668', // Tswana
  st: '#54b884', // Southern Sotho
  ss: '#3ea474', // Swati
  sg: '#4eb87e', // Sango
  ln: '#2ea668', // Lingala
  wo: '#3cb588', // Wolof
  bm: '#3eb8a8', // Bambara
  ff: '#32b07e', // Fulah
  ti: '#d49a42', // Tigrinya
  om: '#c88c42', // Oromo
  be: '#cf6e78', // Belarusian
  lt: '#c98848', // Lithuanian
  lv: '#b86c74', // Latvian
  et: '#6092dc', // Estonian
  sl: '#6896d4', // Slovenian
  mk: '#c47a54', // Macedonian
  mt: '#d69e4e', // Maltese
  dz: '#cf5e54', // Dzongkha
  dv: '#d47e54', // Divehi
  sm: '#3cb6d4', // Samoan
  to: '#48a8d8', // Tongan
  fj: '#2eaac8', // Fijian
  tpi: '#d4626e', // Tok Pisin
  bi: '#48b8d0', // Bislama
  tet: '#3ab4c8', // Tetum
};

function getFamilyColor(familyName) {
  const preset = FAMILY_HSL_PRESETS[familyName];
  if (preset) return hslToHex(preset[0], preset[1], preset[2]);
  const h = hashStr(`fam:${familyName}`);
  const hue = (h % 360);
  const sat = 0.50 + ((h >>> 8) % 18) * 0.01;
  const lig = 0.48 + ((h >>> 16) % 14) * 0.01;
  return hslToHex(hue, sat, lig);
}

function getLanguageColor(code, familyName) {
  if (LANGUAGE_COLOR_PRESETS[code]) return LANGUAGE_COLOR_PRESETS[code];
  const famPreset = FAMILY_HSL_PRESETS[familyName];
  const h = hashStr(`lang:${code}`);
  if (famPreset) {
    // Derive a distinct, readable hue offset near the family hue so related languages feel cohesive yet distinct
    const hueOffset = (((h % 97) / 96) - 0.5) * 56;
    const sat = Math.min(0.76, Math.max(0.42, famPreset[1] + ((((h >>> 8) % 21) / 20) - 0.5) * 0.16));
    const lig = Math.min(0.64, Math.max(0.44, famPreset[2] + ((((h >>> 16) % 21) / 20) - 0.5) * 0.14));
    return hslToHex(famPreset[0] + hueOffset, sat, lig);
  }
  const hue = (h * 137.508) % 360;
  const sat = 0.52 + ((h >>> 8) % 18) * 0.01;
  const lig = 0.48 + ((h >>> 16) % 14) * 0.01;
  return hslToHex(hue, sat, lig);
}

/**
 * Normalize a CLDR language tag (e.g. `zh_Hant` -> `zh`, `ar_001` -> `ar`,
 * `sr_Latn` -> `sr`, `yue_Hans` -> `yue`) to its base spoken language code,
 * keeping distinct ISO-639 spoken varieties (like `yue`, `wuu`, `gsw`, `apc`, `lmo`).
 */
function normalizeCldrCode(rawTag) {
  const clean = String(rawTag || '').trim().replace(/-/g, '_');
  if (!clean) return '';
  const parts = clean.split('_');
  const base = parts[0].toLowerCase();
  // Map deprecated ISO-639-1 aliases if any
  if (base === 'iw') return 'he';
  if (base === 'in') return 'id';
  if (base === 'ji') return 'yi';
  if (base === 'jw') return 'jv';
  if (base === 'mo') return 'ro';
  return base;
}

function roundPercent(val) {
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (val >= 10) return Math.round(val * 10) / 10;
  if (val >= 1) return Math.round(val * 100) / 100;
  return Math.round(val * 1000) / 1000;
}

function main() {
  for (const src of Object.values(SOURCES)) {
    downloadIfMissing(src);
  }

  const worldCountries = JSON.parse(fs.readFileSync(COUNTRIES_FILE, 'utf8')).countries;
  const territoryInfoJson = JSON.parse(fs.readFileSync(SOURCES.territoryInfo.file, 'utf8'));
  const languagesEnJson = JSON.parse(fs.readFileSync(SOURCES.languagesEn.file, 'utf8'));
  const codeMappingsJson = JSON.parse(fs.readFileSync(SOURCES.codeMappings.file, 'utf8'));
  const glottoRows = parseCsv(fs.readFileSync(SOURCES.glottologLanguages.file, 'utf8'));
  const silIsoRows = parseTsv(fs.readFileSync(SOURCES.silIso639.file, 'utf8'));
  const silMacroRows = parseTsv(fs.readFileSync(SOURCES.silMacrolanguages.file, 'utf8'));

  // Official SIL ISO 639-1 -> ISO 639-3 (includes macrolanguage IDs like ar->ara, zh->zho, ms->msa)
  const silPart1ToId = new Map();
  for (const r of silIsoRows) {
    const id = (r.Id || '').toLowerCase();
    const part1 = (r.Part1 || '').toLowerCase();
    if (part1 && id) silPart1ToId.set(part1, id);
  }

  // Official SIL ISO 639-3 macrolanguage -> individual member codes (and reverse)
  const silMacroToMembers = new Map();
  const silMemberToMacro = new Map();
  for (const r of silMacroRows) {
    const mId = (r.M_Id || '').toLowerCase();
    const iId = (r.I_Id || '').toLowerCase();
    if (!mId || !iId) continue;
    let list = silMacroToMembers.get(mId);
    if (!list) {
      list = [];
      silMacroToMembers.set(mId, list);
    }
    list.push(iId);
    silMemberToMacro.set(iId, mId);
  }

  // Spoken alias ISO-639-3 links for polygon matching where CLDR uses a distinct tag for the same spoken language
  const SPOKEN_AREA_ALIAS_ISO3 = {
    fil: ['tgl'],       // Filipino is standardized Tagalog
    cnr: ['srp'],       // Montenegrin shares spoken polygon with Serbian
    sh: ['hrv', 'srp', 'bos'],
    tw: ['aka', 'twi'],
    ak: ['aka', 'twi', 'fat'],
    nb: ['nob', 'nor'],
    nn: ['nno', 'nor'],
    no: ['nor', 'nob', 'nno'],
    sw: ['swa', 'swh', 'swc'],
    ms: ['msa', 'zsm', 'zlm', 'ind'],
    id: ['ind'],
    de: ['deu', 'gsw'], // Swiss/High German spoken continuum when filtering German
    kok: ['kok', 'gom', 'knn'], // Official Konkani (Goa/Konkan coast); IMB tags Goan/Konkani communities as knn
  };

  function resolveAreaIso3Codes(code) {
    const out = new Set();
    const silId = code.length === 2 ? silPart1ToId.get(code) : null;
    if (silId) out.add(silId);
    if (code.length === 2 && ISO1_TO_ISO3[code]) out.add(ISO1_TO_ISO3[code]);
    if (code.length === 3) out.add(code);
    if (ISO3_MACROLANG_FALLBACK[code]) out.add(ISO3_MACROLANG_FALLBACK[code]);

    // Expand SIL macrolanguages to all individual ISO-639-3 member languages
    for (const candidate of [...out]) {
      const members = silMacroToMembers.get(candidate);
      if (members) {
        for (const m of members) out.add(m);
      }
    }
    if (SPOKEN_AREA_ALIAS_ISO3[code]) {
      for (const a of SPOKEN_AREA_ALIAS_ISO3[code]) out.add(a);
    }
    // Keep only valid 3-letter ISO-639-3 codes
    return [...out].filter(c => c.length === 3).sort();
  }

  const cldrVersion = territoryInfoJson.supplemental?.version?._cldrVersion || '49';
  const territoryInfo = territoryInfoJson.supplemental?.territoryInfo || {};
  const cldrNames = languagesEnJson.main?.en?.localeDisplayNames?.languages || {};
  const codeMappings = codeMappingsJson.supplemental?.codeMappings || {};

  // Build ISO-3 -> ISO-2 territory lookup
  const iso3ToIso2 = { ...ISO3_TO_ISO2_OVERRIDES };
  for (const [iso2, info] of Object.entries(codeMappings)) {
    if (iso2.length === 2 && info && info._alpha3 && !iso3ToIso2[info._alpha3]) {
      iso3ToIso2[info._alpha3] = iso2;
    }
  }

  // Parse Glottolog v5.4 CLDF languages.csv
  const familyIdToName = new Map();
  const iso3ToGlotto = new Map();
  const closestIso3ToGlotto = new Map();
  const livingLangsByIso2 = new Map(); // iso2 -> Set(glottocode)

  for (const row of glottoRows) {
    const id = (row.ID || '').trim();
    const name = (row.Name || '').trim();
    const level = (row.Level || '').trim();
    const iso3 = (row.ISO639P3code || '').trim().toLowerCase();
    const closestIso3 = (row.Closest_ISO369P3code || '').trim().toLowerCase();
    const familyId = (row.Family_ID || '').trim();
    const isIsolate = (row.Is_Isolate || '').trim().toLowerCase() === 'true';
    const countries = (row.Countries || '').trim();
    const lat = parseFloat(row.Latitude);
    const lon = parseFloat(row.Longitude);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);

    if (level === 'family' && id && name) {
      familyIdToName.set(id, name);
    }

    if (iso3) {
      const existing = iso3ToGlotto.get(iso3);
      // Prefer 'language' level rows over 'dialect' or 'family'
      if (!existing || (existing.level !== 'language' && level === 'language')) {
        iso3ToGlotto.set(iso3, {
          id,
          name,
          level,
          familyId,
          isIsolate,
          lat: hasCoords ? Math.round(lat * 100) / 100 : null,
          lon: hasCoords ? Math.round(lon * 100) / 100 : null,
        });
      }
    }

    if (closestIso3 && level === 'language' && !closestIso3ToGlotto.has(closestIso3)) {
      closestIso3ToGlotto.set(closestIso3, {
        id,
        name,
        level,
        familyId,
        isIsolate,
        lat: hasCoords ? Math.round(lat * 100) / 100 : null,
        lon: hasCoords ? Math.round(lon * 100) / 100 : null,
      });
    }

    if (level === 'language' && countries && !EXCLUDED_GLOTTOLOG_FAMILIES.has(familyId)) {
      const codes = countries.split(';');
      for (let i = 0; i < codes.length; i++) {
        const cc = codes[i].trim().toUpperCase();
        if (!cc) continue;
        let set = livingLangsByIso2.get(cc);
        if (!set) {
          set = new Set();
          livingLangsByIso2.set(cc, set);
        }
        set.add(id);
      }
    }
  }

  function resolveGlottolog(code) {
    const iso3Candidates = [];
    if (code.length === 2 && ISO1_TO_ISO3[code]) {
      iso3Candidates.push(ISO1_TO_ISO3[code]);
    }
    if (ISO3_MACROLANG_FALLBACK[code]) {
      iso3Candidates.push(ISO3_MACROLANG_FALLBACK[code]);
    }
    if (code.length === 3) {
      iso3Candidates.push(code);
    }

    for (const c3 of iso3Candidates) {
      const hit = iso3ToGlotto.get(c3);
      if (hit) return hit;
    }
    for (const c3 of iso3Candidates) {
      const hit = closestIso3ToGlotto.get(c3);
      if (hit) return hit;
    }
    return null;
  }

  function resolveFamily(code) {
    const g = resolveGlottolog(code);
    if (g) {
      if (g.isIsolate) return 'Language Isolate';
      if (g.familyId && familyIdToName.has(g.familyId)) {
        const famName = familyIdToName.get(g.familyId);
        if (!EXCLUDED_GLOTTOLOG_FAMILIES.has(g.familyId) && famName !== 'Unclassifiable') {
          return famName;
        }
      }
    }
    if (DIRECT_FAMILY_OVERRIDES[code]) return DIRECT_FAMILY_OVERRIDES[code];
    return 'Unclassified';
  }

  function resolveDisplayName(code, rawTag) {
    if (DISPLAY_NAME_OVERRIDES[code]) return DISPLAY_NAME_OVERRIDES[code];
    // Try CLDR English display names first (prefer base normalized tag so `zh_Hant` displays cleanly as "Chinese")
    const candidates = [
      code,
      rawTag,
      rawTag ? rawTag.replace(/_/g, '-') : '',
    ].filter(Boolean);

    for (const key of candidates) {
      if (cldrNames[key]) return cldrNames[key];
    }
    const g = resolveGlottolog(code);
    if (g && g.name) return g.name;
    return code.toUpperCase();
  }

  // Compile country records keyed by country `iso` identifier from public/world/countries.json
  const countriesOut = {};
  const familyStats = new Map(); // familyName -> { countrySet, primaryCountrySet, langSet }
  const langStats = new Map(); // code -> { code, name, family, countryCount, primaryCountryCount, ... }
  const unresolvedFamilies = new Set();

  let mappedCountryCount = 0;

  for (const country of worldCountries) {
    const iso = country.iso;
    const iso2 = iso3ToIso2[iso] || null;
    const tInfo = iso2 ? territoryInfo[iso2] : null;
    const rawLangPop = tInfo?.languagePopulation || {};

    // Deduplicate script/region subtags (e.g. zh_Hant -> zh, yue_Hans -> yue, sr_Latn -> sr)
    const mergedByCode = new Map();
    for (const [rawTag, entry] of Object.entries(rawLangPop)) {
      const code = normalizeCldrCode(rawTag);
      if (!code || code === 'und' || code === 'zxx' || code === 'mul') continue;

      const pct = parseFloat(entry._populationPercent ?? '0');
      const status = entry._officialStatus || null;
      if ((!Number.isFinite(pct) || pct <= 0) && !status) continue;

      const prev = mergedByCode.get(code);
      if (!prev) {
        mergedByCode.set(code, {
          code,
          rawTag,
          percent: Number.isFinite(pct) ? pct : 0,
          officialStatus: status,
        });
      } else {
        // Take max spoken percent (script subtags in CLDR represent overlapping writing populations)
        if (Number.isFinite(pct) && pct > prev.percent) {
          prev.percent = pct;
        }
        if ((OFFICIAL_RANK[status] || 0) > (OFFICIAL_RANK[prev.officialStatus] || 0)) {
          prev.officialStatus = status;
        }
        // Prefer exact base tag for name resolution if available
        if (rawTag === code) prev.rawTag = rawTag;
      }
    }

    // Northern Cyprus (CYN): CLDR merges Cyprus under CY (Greek 79%, Turkish 20%);
    // reflect Turkish as primary de-facto official language in Northern Cyprus
    if (iso === 'CYN' && mergedByCode.has('tr')) {
      const tr = mergedByCode.get('tr');
      tr.percent = 98;
      tr.officialStatus = 'de_facto_official';
      if (mergedByCode.has('el')) {
        const el = mergedByCode.get('el');
        el.percent = 1.5;
        el.officialStatus = null;
      }
    }

    const languages = [];
    for (const item of mergedByCode.values()) {
      const name = resolveDisplayName(item.code, item.rawTag);
      const family = resolveFamily(item.code);
      if (family === 'Unclassified') unresolvedFamilies.add(`${item.code} (${name})`);

      languages.push({
        code: item.code,
        name,
        family,
        percent: roundPercent(item.percent),
        officialStatus: item.officialStatus,
      });
    }

    // Sort by spoken percent desc, then official rank desc, then alphabetical
    languages.sort((a, b) =>
      b.percent - a.percent ||
      (OFFICIAL_RANK[b.officialStatus] || 0) - (OFFICIAL_RANK[a.officialStatus] || 0) ||
      a.name.localeCompare(b.name),
    );

    const primaryLanguage = languages.length > 0 ? { ...languages[0] } : null;

    // Total living spoken languages from Glottolog `Countries` (fall back to CLDR count if Glottolog lacks micro-territory)
    const glottoCount = iso2 && livingLangsByIso2.has(iso2) ? livingLangsByIso2.get(iso2).size : 0;
    const totalLivingLanguages = iso === 'ATA' ? 0 : Math.max(glottoCount, languages.length);

    if (primaryLanguage) {
      mappedCountryCount++;
    }

    countriesOut[iso] = {
      id: country.id,
      iso,
      iso2,
      name: country.name,
      primaryLanguage,
      languages,
      totalLivingLanguages,
    };

    // Accumulate palette/index stats
    for (let i = 0; i < languages.length; i++) {
      const lang = languages[i];
      const isPrimary = i === 0;

      let lStat = langStats.get(lang.code);
      if (!lStat) {
        const g = resolveGlottolog(lang.code);
        const iso3Codes = resolveAreaIso3Codes(lang.code);
        const primaryIso3 = (lang.code.length === 2 ? (silPart1ToId.get(lang.code) || ISO1_TO_ISO3[lang.code]) : lang.code) || iso3Codes[0] || '';
        lStat = {
          code: lang.code,
          name: lang.name,
          family: lang.family,
          color: getLanguageColor(lang.code, lang.family),
          primaryCountryCount: 0,
          countryCount: 0,
          iso3: primaryIso3,
          ...(iso3Codes.length > 1 || (iso3Codes.length === 1 && iso3Codes[0] !== primaryIso3) ? { iso3Codes } : {}),
          ...(g && g.lat !== null && g.lon !== null ? { lat: g.lat, lon: g.lon } : {}),
        };
        langStats.set(lang.code, lStat);
      }
      lStat.countryCount++;
      if (isPrimary) lStat.primaryCountryCount++;

      let fStat = familyStats.get(lang.family);
      if (!fStat) {
        fStat = {
          name: lang.family,
          color: getFamilyColor(lang.family),
          primaryCountrySet: new Set(),
          countrySet: new Set(),
          langSet: new Set(),
        };
        familyStats.set(lang.family, fStat);
      }
      fStat.countrySet.add(iso);
      fStat.langSet.add(lang.code);
      if (isPrimary) fStat.primaryCountrySet.add(iso);
    }
  }

  // Build deterministic sorted top-level `families` and `languages` palettes/indices
  const sortedFamilies = [...familyStats.values()].sort(
    (a, b) =>
      b.primaryCountrySet.size - a.primaryCountrySet.size ||
      b.countrySet.size - a.countrySet.size ||
      a.name.localeCompare(b.name),
  );
  const familiesOut = {};
  for (const f of sortedFamilies) {
    familiesOut[f.name] = {
      name: f.name,
      color: f.color,
      primaryCountryCount: f.primaryCountrySet.size,
      countryCount: f.countrySet.size,
      languageCount: f.langSet.size,
    };
  }

  const sortedLanguages = [...langStats.values()].sort(
    (a, b) =>
      b.primaryCountryCount - a.primaryCountryCount ||
      b.countryCount - a.countryCount ||
      a.name.localeCompare(b.name),
  );
  const languagesOut = {};
  for (const l of sortedLanguages) {
    languagesOut[l.code] = l;
  }

  // Build compact ISO-639-3 -> CLDR code reverse map for sub-national polygon coloring.
  // Priority:
  //   1. Exact 3-letter CLDR language code (e.g. yue -> yue, wuu -> wuu, gsw -> gsw, arz -> arz)
  //   2. Canonical ISO-639-1 -> ISO-639-3 match (e.g. eng -> en, spa -> es, fra -> fr, cmn -> zh)
  //   3. SIL macrolanguage fallback (e.g. zlm -> ms, aln -> sq, acw -> ar, gug -> gn)
  const iso3ToLang = {};
  // Pass 1: exact 3-letter CLDR codes (prefer official Konkani `kok` over `knn` for IMB Goan/Konkani polygons)
  iso3ToLang.knn = 'kok';
  iso3ToLang.gom = 'kok';
  iso3ToLang.kok = 'kok';
  for (const l of sortedLanguages) {
    if (l.code.length === 3 && !iso3ToLang[l.code]) {
      iso3ToLang[l.code] = l.code;
    }
  }
  // Pass 2: 2-letter CLDR codes -> their primary ISO-639-3 & representative Glottolog ISO-639-3
  for (const l of sortedLanguages) {
    if (l.code.length === 2) {
      const silId = silPart1ToId.get(l.code);
      if (silId && !iso3ToLang[silId]) iso3ToLang[silId] = l.code;
      const rep = ISO1_TO_ISO3[l.code];
      if (rep && !iso3ToLang[rep]) iso3ToLang[rep] = l.code;
    }
  }
  // Pass 3: macrolanguage member expansion -> parent CLDR language (only when no specific CLDR code claimed it)
  for (const l of sortedLanguages) {
    const members = l.iso3Codes || [];
    for (const m of members) {
      if (!iso3ToLang[m]) {
        iso3ToLang[m] = l.code;
      }
    }
  }

  // Audit sub-national polygon coverage against public/ethno/imb2026.json if present
  let areaCoverage = null;
  if (fs.existsSync(IMB_FILE)) {
    const imb = JSON.parse(fs.readFileSync(IMB_FILE, 'utf8'));
    const imbIso3 = new Set((imb.groups || []).map(g => (g[3] || '').toLowerCase()).filter(Boolean));
    let matchedLangCount = 0;
    let matchedPrimaryCountries = 0;
    for (const l of sortedLanguages) {
      const codes = l.iso3Codes || (l.iso3 ? [l.iso3] : []);
      if (codes.some(c => imbIso3.has(c))) matchedLangCount++;
    }
    for (const rec of Object.values(countriesOut)) {
      if (!rec.primaryLanguage) continue;
      const l = languagesOut[rec.primaryLanguage.code];
      const codes = l?.iso3Codes || (l?.iso3 ? [l.iso3] : []);
      if (codes.some(c => imbIso3.has(c))) matchedPrimaryCountries++;
    }
    areaCoverage = {
      imbIso3Count: imbIso3.size,
      matchedLanguages: matchedLangCount,
      matchedPrimaryCountries,
    };
  }

  const output = {
    meta: {
      cldrVersion,
      glottologVersion: '5.4',
      silIso639Version: '2026',
      countryCount: worldCountries.length,
      mappedCountryCount,
      languageCount: sortedLanguages.length,
      familyCount: sortedFamilies.length,
      ...(areaCoverage ? { areaCoverage } : {}),
    },
    families: familiesOut,
    languages: languagesOut,
    iso3ToLang,
    countries: countriesOut,
  };

  fs.writeFileSync(OUT_FILE, JSON.stringify(output));
  const sizeKb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);

  console.log(`Built ${OUT_FILE} (${sizeKb} KB)`);
  console.log(
    `  Countries: ${mappedCountryCount}/${worldCountries.length} with primary language | ` +
    `Unique spoken languages: ${sortedLanguages.length} | Families: ${sortedFamilies.length} | ` +
    `ISO-639-3 reverse entries: ${Object.keys(iso3ToLang).length}`,
  );
  if (areaCoverage) {
    console.log(
      `  Sub-national IMB 2026 polygon coverage: ${areaCoverage.matchedLanguages}/${sortedLanguages.length} CLDR languages | ` +
      `${areaCoverage.matchedPrimaryCountries}/${mappedCountryCount} primary country languages`,
    );
  }
  console.log(
    '  Top 10 families (by primary countries):',
    sortedFamilies.slice(0, 10).map(f => `${f.name} (${f.primaryCountrySet.size})`).join(', '),
  );
  console.log(
    '  Top 10 primary languages:',
    sortedLanguages.slice(0, 10).map(l => `${l.name} [${l.code}] (${l.primaryCountryCount})`).join(', '),
  );
  if (unresolvedFamilies.size > 0) {
    console.log(`  Unclassified languages (${unresolvedFamilies.size}):`, [...unresolvedFamilies].slice(0, 30).join(', '));
  } else {
    console.log('  Unclassified languages: 0');
  }
}

main();
