/**
 * Language Knowledge Service:
 *   - Loads static language side-guide profiles from public/languages/language_guides.json
 *   - Combines JSON guide profiles with live CLDR v49 + Glottolog v5.4 atlas data
 *   - Provides writing-system & autonym fallbacks across all 732 CLDR languages
 */

/**
 * Lightweight autonym & writing-system metadata for additional major CLDR languages
 * when not overridden in public/languages/language_guides.json.
 */
const SCRIPT_FALLBACK_META = {
  bg: { autonym: 'Български', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'bg-BG' },
  sr: { autonym: 'Српски / Srpski', scriptName: 'Cyrillic & Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'sr-RS' },
  be: { autonym: 'Беларуская', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'be-BY' },
  mk: { autonym: 'Македонски', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'mk-MK' },
  ky: { autonym: 'Кыргызча', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'ky-KG' },
  tg: { autonym: 'Тоҷикӣ', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'tg-TJ' },
  ab: { autonym: 'Аԥсуа', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr' },
  av: { autonym: 'Авар', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr' },
  ba: { autonym: 'Башҡортса', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr' },
  os: { autonym: 'Ирон', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr' },
  ady: { autonym: 'Адыгабзэ', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr' },
  kbd: { autonym: 'Адыгэбзэ', scriptName: 'Cyrillic', scriptType: 'Alphabet', dir: 'ltr' },
  apc: { autonym: 'عربي شامي', scriptName: 'Arabic', scriptType: 'Abjad', dir: 'rtl', bcp47: 'ar-LB' },
  arq: { autonym: 'الدارجة الجزائرية', scriptName: 'Arabic', scriptType: 'Abjad', dir: 'rtl', bcp47: 'ar-DZ' },
  ary: { autonym: 'الدارجة المغربية', scriptName: 'Arabic', scriptType: 'Abjad', dir: 'rtl', bcp47: 'ar-MA' },
  mey: { autonym: 'حسانية', scriptName: 'Arabic', scriptType: 'Abjad', dir: 'rtl', bcp47: 'ar-MR' },
  ps: { autonym: 'پښتو', scriptName: 'Perso-Arabic', scriptType: 'Abjad', dir: 'rtl', bcp47: 'ps-AF' },
  sd: { autonym: 'سنڌي / सिन्धी', scriptName: 'Perso-Arabic & Devanagari', scriptType: 'Abjad / Abugida', dir: 'rtl', bcp47: 'sd-PK' },
  ug: { autonym: 'ئۇيغۇرچە', scriptName: 'Perso-Arabic (Uyghur)', scriptType: 'Alphabet', dir: 'rtl', bcp47: 'ug-CN' },
  ckb: { autonym: 'کوردیی ناوەندی', scriptName: 'Perso-Arabic (Sorani)', scriptType: 'Alphabet', dir: 'rtl', bcp47: 'ckb-IQ' },
  bal: { autonym: 'بلوچی', scriptName: 'Perso-Arabic', scriptType: 'Abjad', dir: 'rtl' },
  ks: { autonym: 'कॉशुर / کٲشُر', scriptName: 'Perso-Arabic & Devanagari', scriptType: 'Abjad / Abugida', dir: 'rtl' },
  dv: { autonym: 'ދިވެހި', scriptName: 'Thaana', scriptType: 'Abugida', dir: 'rtl', bcp47: 'dv-MV' },
  syr: { autonym: 'ܣܘܪܝܝܐ', scriptName: 'Syriac', scriptType: 'Abjad', dir: 'rtl' },
  yi: { autonym: 'ייִדיש', scriptName: 'Hebrew', scriptType: 'Alphabet', dir: 'rtl', bcp47: 'yi' },
  ti: { autonym: 'ትግርኛ', scriptName: 'Geʽez (Ethiopic)', scriptType: 'Abugida', dir: 'ltr', bcp47: 'ti-ER' },
  gu: { autonym: 'ગુજરાતી', scriptName: 'Gujarati', scriptType: 'Abugida', dir: 'ltr', bcp47: 'gu-IN' },
  mr: { autonym: 'मराठी', scriptName: 'Devanagari', scriptType: 'Abugida', dir: 'ltr', bcp47: 'mr-IN' },
  bho: { autonym: 'भोजपुरी', scriptName: 'Devanagari', scriptType: 'Abugida', dir: 'ltr' },
  mai: { autonym: 'मैथिली', scriptName: 'Devanagari', scriptType: 'Abugida', dir: 'ltr' },
  awa: { autonym: 'अवधी', scriptName: 'Devanagari', scriptType: 'Abugida', dir: 'ltr' },
  te: { autonym: 'తెలుగు', scriptName: 'Telugu', scriptType: 'Abugida', dir: 'ltr', bcp47: 'te-IN' },
  kn: { autonym: 'ಕನ್ನಡ', scriptName: 'Kannada', scriptType: 'Abugida', dir: 'ltr', bcp47: 'kn-IN' },
  or: { autonym: 'ଓଡ଼ିଆ', scriptName: 'Odia', scriptType: 'Abugida', dir: 'ltr', bcp47: 'or-IN' },
  as: { autonym: 'অসমীয়া', scriptName: 'Bengali–Assamese', scriptType: 'Abugida', dir: 'ltr', bcp47: 'as-IN' },
  dz: { autonym: 'རྫོང་ཁ', scriptName: 'Tibetan', scriptType: 'Abugida', dir: 'ltr', bcp47: 'dz-BT' },
  yue: { autonym: '粵語 / 廣東話', scriptName: 'Hanzi (Traditional)', scriptType: 'Logographic', dir: 'ltr', bcp47: 'zh-HK' },
  nan: { autonym: '閩南語 / 臺語', scriptName: 'Hanzi & Pe̍h-ōe-jī', scriptType: 'Logographic / Alphabet', dir: 'ltr', bcp47: 'zh-TW' },
  hak: { autonym: '客家語', scriptName: 'Hanzi', scriptType: 'Logographic', dir: 'ltr' },
  shn: { autonym: 'လိၵ်ႈတႆး', scriptName: 'Myanmar (Shan)', scriptType: 'Abugida', dir: 'ltr' },
  mnw: { autonym: 'ဘာသာမန်', scriptName: 'Myanmar (Mon)', scriptType: 'Abugida', dir: 'ltr' },
  mni: { autonym: 'ꯃꯩꯇꯩꯂꯣꯟ', scriptName: 'Meitei Mayek', scriptType: 'Abugida', dir: 'ltr' },
  ccp: { autonym: '𑄌𑄋𑄴𑄟𑄳𑄦', scriptName: 'Chakma', scriptType: 'Abugida', dir: 'ltr' },
  da: { autonym: 'Dansk', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'da-DK' },
  et: { autonym: 'Eesti', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'et-EE' },
  lt: { autonym: 'Lietuvių', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'lt-LT' },
  lv: { autonym: 'Latviešu', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'lv-LV' },
  sk: { autonym: 'Slovenčina', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'sk-SK' },
  sl: { autonym: 'Slovenščina', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'sl-SI' },
  hr: { autonym: 'Hrvatski', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'hr-HR' },
  bs: { autonym: 'Bosanski', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'bs-BA' },
  sq: { autonym: 'Shqip', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'sq-AL' },
  ca: { autonym: 'Català', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'ca-ES' },
  gl: { autonym: 'Galego', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'gl-ES' },
  af: { autonym: 'Afrikaans', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'af-ZA' },
  az: { autonym: 'Azərbaycan dili', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'az-AZ' },
  tk: { autonym: 'Türkmençe', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'tk-TM' },
  mt: { autonym: 'Malti', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'mt-MT' },
  ht: { autonym: 'Kreyòl ayisyen', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'ht-HT' },
  mg: { autonym: 'Malagasy', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'mg-MG' },
  rw: { autonym: 'Ikinyarwanda', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'rw-RW' },
  sn: { autonym: 'chiShona', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'sn-ZW' },
  st: { autonym: 'Sesotho', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'st-LS' },
  xh: { autonym: 'isiXhosa', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'xh-ZA' },
  wo: { autonym: 'Wolof', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'wo-SN' },
  kl: { autonym: 'Kalaallisut', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'kl-GL' },
  fo: { autonym: 'Føroyskt', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'fo-FO' },
  to: { autonym: 'Lea faka-Tonga', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'to-TO' },
  om: { autonym: 'Afaan Oromoo', scriptName: 'Latin (Qubee)', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'om-ET' },
  ak: { autonym: 'Akan / Twi', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'ak-GH' },
  bm: { autonym: 'Bamanankan', scriptName: 'Latin & N’Ko', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'bm-ML' },
  ln: { autonym: 'Lingála', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'ln-CD' },
  se: { autonym: 'Davvisámegiella', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'se-NO' },
  ay: { autonym: 'Aymar aru', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'ay-BO' },
  gsw: { autonym: 'Schwyzerdütsch', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr', bcp47: 'de-CH' },
  pap: { autonym: 'Papiamentu', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr' },
  tpi: { autonym: 'Tok Pisin', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr' },
  bi: { autonym: 'Bislama', scriptName: 'Latin', scriptType: 'Alphabet', dir: 'ltr' },
  rif: { autonym: 'ⵜⴰⵔⵉⴼⵉⵜ / Tarifit', scriptName: 'Tifinagh & Latin', scriptType: 'Alphabet', dir: 'ltr' },
  tmh: { autonym: 'ⵜⴰⵎⴰⵌⴰⵆ / Tamasheq', scriptName: 'Tifinagh & Latin', scriptType: 'Alphabet', dir: 'ltr' },
};

export const SCRIPT_FILTER_OPTIONS = [
  'All Scripts',
  'Latin',
  'Arabic & Perso-Arabic',
  'Cyrillic',
  'Devanagari & Indic',
  'East Asian (Hanzi / Kana / Hangul)',
  'Southeast Asian & Tibetan',
  'Ethiopic & Semitic',
  'Greek, Georgian & Armenian',
];

let loadedEntries = {};
let filledGuideCodes = new Set();
let guidesLoaded = false;
let inflightGuidesPromise = null;

function cleanStr(val) {
  return typeof val === 'string' ? val.trim() : '';
}

function normalizeGuideEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const rawScript = raw.script && typeof raw.script === 'object' ? raw.script : {};
  const characters = Array.isArray(rawScript.characters)
    ? rawScript.characters
        .map(ch => ({
          glyph: cleanStr(ch?.glyph),
          reading: cleanStr(ch?.reading),
          note: cleanStr(ch?.note),
        }))
        .filter(ch => ch.glyph)
    : [];

  const rawTypology = raw.typology && typeof raw.typology === 'object' ? raw.typology : {};
  const typology = {
    wordOrder: cleanStr(rawTypology.wordOrder),
    phonology: cleanStr(rawTypology.phonology),
    grammar: cleanStr(rawTypology.grammar),
    distinctiveTrait: cleanStr(rawTypology.distinctiveTrait),
  };

  const phrases = Array.isArray(raw.phrases)
    ? raw.phrases
        .map(p => ({
          native: cleanStr(p?.native),
          romanization: cleanStr(p?.romanization),
          english: cleanStr(p?.english),
          literal: cleanStr(p?.literal),
        }))
        .filter(p => p.native && p.english)
    : [];

  const numbers = Array.isArray(raw.numbers)
    ? raw.numbers
        .map((n, idx) => {
          if (Array.isArray(n)) {
            return [
              cleanStr(n[0]) || String(idx + 1),
              cleanStr(n[1]),
              cleanStr(n[2]),
            ];
          }
          if (n && typeof n === 'object') {
            return [
              cleanStr(n.digit) || String(idx + 1),
              cleanStr(n.nativeWord ?? n.native),
              cleanStr(n.romanization),
            ];
          }
          return null;
        })
        .filter(n => n && n[1])
    : [];

  const loanwords = Array.isArray(raw.loanwords)
    ? raw.loanwords
        .map(lw => ({
          word: cleanStr(lw?.word),
          origin: cleanStr(lw?.origin),
          meaning: cleanStr(lw?.meaning),
        }))
        .filter(lw => lw.word && lw.meaning)
    : [];

  const script = {
    name: cleanStr(rawScript.name),
    type: cleanStr(rawScript.type),
    direction: rawScript.direction === 'rtl' ? 'rtl' : 'ltr',
    sample: cleanStr(rawScript.sample),
    sampleTranslit: cleanStr(rawScript.sampleTranslit),
    sampleMeaning: cleanStr(rawScript.sampleMeaning),
    characters,
  };

  const overview = cleanStr(raw.overview);
  const hasEditorialContent = Boolean(
    overview ||
    script.sample ||
    characters.length > 0 ||
    typology.wordOrder ||
    typology.phonology ||
    typology.grammar ||
    typology.distinctiveTrait ||
    phrases.length > 0 ||
    numbers.length > 0 ||
    loanwords.length > 0
  );

  return {
    autonym: cleanStr(raw.autonym),
    romanizedAutonym: cleanStr(raw.romanizedAutonym),
    bcp47: cleanStr(raw.bcp47),
    speakers: cleanStr(raw.speakers),
    branch: cleanStr(raw.branch),
    originRegion: cleanStr(raw.originRegion),
    overview,
    script,
    typology,
    phrases,
    numbers,
    loanwords,
    hasEditorialContent,
  };
}

/**
 * Loads static language guide entries from public/languages/language_guides.json.
 * Accepts either { guides: { [code]: {...} } } or a flat { [code]: {...} } map.
 */
export async function loadLanguageGuides() {
  if (guidesLoaded) return loadedEntries;
  if (inflightGuidesPromise) return inflightGuidesPromise;

  inflightGuidesPromise = (async () => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}languages/language_guides.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const raw = await res.json();
      const map = raw && typeof raw.guides === 'object' && !Array.isArray(raw.guides)
        ? raw.guides
        : (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});

      const nextEntries = {};
      const nextFilled = new Set();

      for (const [code, entry] of Object.entries(map)) {
        if (!code || code === 'meta' || code.startsWith('_')) continue;
        const normalized = normalizeGuideEntry(entry);
        if (!normalized) continue;
        nextEntries[code] = normalized;
        if (normalized.hasEditorialContent) {
          nextFilled.add(code);
        }
      }

      loadedEntries = nextEntries;
      filledGuideCodes = nextFilled;
      guidesLoaded = true;
    } catch (err) {
      console.warn('Could not load public/languages/language_guides.json:', err);
      loadedEntries = {};
      filledGuideCodes = new Set();
      guidesLoaded = true;
    } finally {
      inflightGuidesPromise = null;
    }
    return loadedEntries;
  })();

  return inflightGuidesPromise;
}

export function classifyScriptBucket(scriptName = '') {
  const s = scriptName.toLowerCase();
  if (!s) return 'Latin';
  if (s.includes('arabic') || s.includes('nasta') || s.includes('thaana')) return 'Arabic & Perso-Arabic';
  if (s.includes('cyrillic')) return 'Cyrillic';
  if (
    s.includes('devanagari') ||
    s.includes('bengali') ||
    s.includes('tamil') ||
    s.includes('gurmukhi') ||
    s.includes('malayalam') ||
    s.includes('sinhala') ||
    s.includes('gujarati') ||
    s.includes('telugu') ||
    s.includes('kannada') ||
    s.includes('odia') ||
    s.includes('chakma') ||
    s.includes('meitei') ||
    s.includes('ol chiki') ||
    s.includes('lepcha') ||
    s.includes('limbu')
  ) {
    return 'Devanagari & Indic';
  }
  if (
    s.includes('hanzi') ||
    s.includes('kanji') ||
    s.includes('hiragana') ||
    s.includes('katakana') ||
    s.includes('hangul') ||
    s.includes('chinese') ||
    s.includes('yi syllabary')
  ) {
    return 'East Asian (Hanzi / Kana / Hangul)';
  }
  if (
    s.includes('thai') ||
    s.includes('lao') ||
    s.includes('khmer') ||
    s.includes('myanmar') ||
    s.includes('tibetan') ||
    s.includes('hanacaraka') ||
    s.includes('tai ') ||
    s.includes('shan') ||
    s.includes('hanun') ||
    s.includes('lisu')
  ) {
    return 'Southeast Asian & Tibetan';
  }
  if (s.includes('geʽez') || s.includes('ethiopic') || s.includes('hebrew') || s.includes('syriac') || s.includes('tifinagh')) {
    return 'Ethiopic & Semitic';
  }
  if (s.includes('greek') || s.includes('georgian') || s.includes('armenian') || s.includes('coptic')) {
    return 'Greek, Georgian & Armenian';
  }
  return 'Latin';
}

export function getCuratedLanguageCount() {
  return filledGuideCodes.size;
}

export function isCuratedLanguage(code) {
  return Boolean(code && filledGuideCodes.has(code));
}

/**
 * Hydrates a complete knowledge view model for any of the 732 CLDR languages
 * directly from public/languages/language_guides.json and the CLDR/Glottolog atlas.
 */
export function buildLanguageDossier(dataset, langCode) {
  if (!dataset || !langCode) return null;
  const cldr = dataset.languages[langCode];
  if (!cldr) return null;

  const entry = loadedEntries[langCode] || null;
  const hasGuide = Boolean(entry?.hasEditorialContent);
  const profile = hasGuide ? entry : null;
  const fallback = SCRIPT_FALLBACK_META[langCode] || null;

  const autonym = entry?.autonym || fallback?.autonym || cldr.name;
  const romanizedAutonym = entry?.romanizedAutonym || (autonym !== cldr.name ? cldr.name : '');
  const scriptName = entry?.script?.name || fallback?.scriptName || 'Latin (Standard)';
  const scriptType = entry?.script?.type || fallback?.scriptType || 'Alphabet';
  const direction = entry?.script?.direction === 'rtl'
    ? 'rtl'
    : (fallback?.dir || 'ltr');
  const bcp47 = entry?.bcp47 || fallback?.bcp47 || cldr.code;
  const scriptBucket = classifyScriptBucket(scriptName);

  const countries = dataset.getCountriesForLanguage(langCode);
  const primaryCountries = countries.filter(c => c.isPrimary);
  const officialCountries = countries.filter(c => c.entry.officialStatus === 'official' || c.entry.officialStatus === 'de_facto_official');

  // Sister languages in the same Glottolog family (prioritizing filled guides & widely spoken)
  const sisters = dataset.languagesList
    .filter(l => l.family === cldr.family && l.code !== cldr.code)
    .sort((a, b) => {
      const aCur = isCuratedLanguage(a.code) ? 1 : 0;
      const bCur = isCuratedLanguage(b.code) ? 1 : 0;
      if (bCur !== aCur) return bCur - aCur;
      if (b.primaryCountryCount !== a.primaryCountryCount) return b.primaryCountryCount - a.primaryCountryCount;
      return b.countryCount - a.countryCount || a.name.localeCompare(b.name);
    })
    .slice(0, 10);

  return {
    code: cldr.code,
    iso3: cldr.iso3 || '',
    iso3Codes: cldr.iso3Codes || (cldr.iso3 ? [cldr.iso3] : []),
    name: cldr.name,
    family: cldr.family,
    familyMeta: dataset.families[cldr.family] || null,
    color: cldr.color || dataset.families[cldr.family]?.color || '#e06828',
    lat: cldr.lat,
    lon: cldr.lon,
    primaryCountryCount: cldr.primaryCountryCount || 0,
    countryCount: cldr.countryCount || 0,
    isCurated: hasGuide,
    autonym,
    romanizedAutonym,
    bcp47,
    scriptName,
    scriptType,
    direction,
    scriptBucket,
    curated: profile,
    profile,
    countries,
    primaryCountries,
    officialCountries,
    sisters,
  };
}

/**
 * Lightweight card summary for fast catalog filtering & rendering across all 732 languages.
 */
export function buildCatalogIndex(dataset) {
  if (!dataset) return [];
  return dataset.languagesList.map(lang => {
    const entry = loadedEntries[lang.code] || null;
    const hasGuide = Boolean(entry?.hasEditorialContent);
    const fallback = SCRIPT_FALLBACK_META[lang.code] || null;
    const autonym = entry?.autonym || fallback?.autonym || lang.name;
    const scriptName = entry?.script?.name || fallback?.scriptName || 'Latin';
    const direction = entry?.script?.direction === 'rtl'
      ? 'rtl'
      : (fallback?.dir || 'ltr');
    const scriptBucket = classifyScriptBucket(scriptName);
    const previewPhrase = hasGuide && entry?.phrases?.[0] ? entry.phrases[0] : null;

    const searchBlob = [
      lang.name,
      lang.code,
      lang.iso3 || '',
      lang.family,
      autonym,
      entry?.romanizedAutonym || '',
      entry?.branch || '',
      entry?.originRegion || '',
      scriptName,
      scriptBucket,
    ]
      .join(' ')
      .toLowerCase();

    return {
      code: lang.code,
      iso3: lang.iso3 || '',
      name: lang.name,
      family: lang.family,
      color: lang.color || dataset.families[lang.family]?.color || '#b79be8',
      primaryCountryCount: lang.primaryCountryCount || 0,
      countryCount: lang.countryCount || 0,
      isCurated: hasGuide,
      autonym,
      scriptName,
      scriptBucket,
      direction,
      speakers: entry?.speakers || '',
      previewPhrase,
      searchBlob,
    };
  });
}
