/**
 * Reusable Slide-Over Language Side Guide (#lang-info-sheet):
 *   Consistent 8-section editorial component layout shared across every language in the atlas:
 *     1. Script Specimen Hero
 *     2. Overview & Origins
 *     3. Writing System & Script
 *     4. Linguistic Profile
 *     5. Common Words & Phrases
 *     6. Counting 1–10
 *     7. Notable Words & Roots
 *     8. Where It's Spoken & Related Languages
 *     + Disclaimer footer
 *
 *   All editorial profiles load statically from public/languages/language_guides.json
 *   and render instantaneously alongside live CLDR v49 & Glottolog v5.4 atlas data.
 */
import { buildLanguageDossier } from '../languages/languageKnowledgeService.js';
import {
  formatOfficialStatus,
  formatSpeakerPercent,
} from '../languages/languagesLogic.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setOpenState(el, open) {
  if (!el) return;
  el.classList.toggle('is-open', open);
  el.inert = !open;
  el.setAttribute('aria-hidden', String(!open));
}

export function createLanguageInfoPanel({
  onShowOnMap,
  onSelectCountry,
  onOpenChange,
}) {
  const backdropEl = document.querySelector('#lang-info-backdrop');
  const sheetEl = document.querySelector('#lang-info-sheet');
  const closeBtn = document.querySelector('#lang-info-close');
  const bodyEl = document.querySelector('#lang-info-body');
  const topTitleEl = document.querySelector('#lang-info-top-title');
  const topSwatchEl = document.querySelector('#lang-info-top-swatch');
  const showMapBtn = document.querySelector('#lang-info-show-map');

  let dataset = null;
  let activeCode = '';
  let isOpen = false;

  function close() {
    if (!isOpen) return;
    isOpen = false;
    activeCode = '';
    setOpenState(backdropEl, false);
    setOpenState(sheetEl, false);
    document.body.classList.remove('lang-info-open');
    if (onOpenChange) onOpenChange(false);
  }

  function renderHeroSection(dossier) {
    const p = dossier.profile;
    const dirAttr = dossier.direction === 'rtl' ? 'rtl' : 'ltr';
    const isoMeta = [
      dossier.code ? `CLDR ${dossier.code}` : '',
      dossier.iso3 ? `ISO ${dossier.iso3.toUpperCase()}` : '',
    ].filter(Boolean).join(' · ');

    const headerMeta = [
      p?.branch || dossier.family,
      `${dossier.scriptName} · ${dossier.scriptType}`,
      dossier.direction === 'rtl' ? 'Right-to-Left' : 'Left-to-Right',
    ].join(' · ');

    const speakerLabel = p?.speakers ||
      `${dossier.countryCount} ${dossier.countryCount === 1 ? 'country' : 'countries'} in CLDR`;

    return `
      <section class="k-sheet-hero">
        <p class="k-sheet-kicker">${escapeHtml(headerMeta)}</p>
        <div class="k-script-specimen" dir="${dirAttr}" lang="${escapeHtml(dossier.bcp47)}">
          ${escapeHtml(dossier.autonym)}
        </div>
        ${dossier.romanizedAutonym && dossier.romanizedAutonym !== dossier.autonym
          ? `<p class="k-script-romanized">${escapeHtml(dossier.romanizedAutonym)}</p>`
          : ''}
        <div class="k-sheet-submeta">
          <span>${escapeHtml(speakerLabel)}</span>
          ${p?.originRegion ? `<span aria-hidden="true">·</span><span>${escapeHtml(p.originRegion)}</span>` : ''}
          ${isoMeta ? `<span aria-hidden="true">·</span><span class="k-mono">${escapeHtml(isoMeta)}</span>` : ''}
        </div>
      </section>
    `;
  }

  function renderOverviewSection(dossier) {
    const p = dossier.profile;
    if (p?.overview) {
      return `
        <section class="k-section" aria-label="Overview and origins">
          <h3 class="k-section-title">Overview &amp; Origins</h3>
          <p class="k-prose">${escapeHtml(p.overview)}</p>
        </section>
      `;
    }
    return `
      <section class="k-section" aria-label="Overview and origins">
        <h3 class="k-section-title">Overview &amp; Origins</h3>
        <p class="k-prose k-muted-copy">
          ${escapeHtml(dossier.name)} belongs to the ${escapeHtml(dossier.family)} family and is recorded in Unicode CLDR v49 across ${dossier.countryCount} ${dossier.countryCount === 1 ? 'country' : 'countries'}.
        </p>
      </section>
    `;
  }

  function renderScriptSection(dossier) {
    const p = dossier.profile;
    const dirAttr = dossier.direction === 'rtl' ? 'rtl' : 'ltr';
    const sampleText = p?.script?.sample || '';
    const chars = Array.isArray(p?.script?.characters) ? p.script.characters : [];

    if (!sampleText && chars.length === 0) return '';

    return `
      <section class="k-section" aria-label="Writing system and script">
        <div class="k-section-head-row">
          <h3 class="k-section-title">Writing System &amp; Script</h3>
          <span class="k-section-note">${escapeHtml(dossier.scriptName)} · ${escapeHtml(dossier.scriptType)}</span>
        </div>
        ${sampleText ? `
          <div class="k-sample-quote">
            <p class="k-sample-native" dir="${dirAttr}" lang="${escapeHtml(dossier.bcp47)}">${escapeHtml(sampleText)}</p>
            ${p.script.sampleTranslit ? `<p class="k-sample-translit">${escapeHtml(p.script.sampleTranslit)}</p>` : ''}
            ${p.script.sampleMeaning ? `<p class="k-sample-meaning">“${escapeHtml(p.script.sampleMeaning)}”</p>` : ''}
          </div>
        ` : ''}
        ${chars.length > 0 ? `
          <div class="k-char-grid">
            ${chars.map(ch => `
              <div class="k-char-item">
                <div class="k-char-glyph" dir="${dirAttr}" lang="${escapeHtml(dossier.bcp47)}">${escapeHtml(ch.glyph)}</div>
                <div class="k-char-reading k-mono">${escapeHtml(ch.reading)}</div>
                <p class="k-char-note">${escapeHtml(ch.note)}</p>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderProfileSection(dossier) {
    const p = dossier.profile;
    const dnaRows = [
      ['Language family', p?.branch || dossier.family],
      ['Writing system', `${dossier.scriptName} · ${dossier.scriptType} (${dossier.direction === 'rtl' ? 'Right-to-Left' : 'Left-to-Right'})`],
      p?.typology?.wordOrder ? ['Word order', p.typology.wordOrder] : null,
      p?.typology?.phonology ? ['Sound & melody', p.typology.phonology] : null,
      p?.typology?.grammar ? ['Grammar structure', p.typology.grammar] : null,
      p?.typology?.distinctiveTrait ? ['Distinctive feature', p.typology.distinctiveTrait] : null,
      ['Atlas footprint', dossier.primaryCountryCount > 0
        ? `Primary in ${dossier.primaryCountryCount}, spoken in ${dossier.countryCount} ${dossier.countryCount === 1 ? 'country' : 'countries'}`
        : `Spoken across ${dossier.countryCount} ${dossier.countryCount === 1 ? 'country' : 'countries'}`],
      dossier.iso3Codes.length > 1
        ? ['ISO 639-3 varieties', `${dossier.iso3Codes.slice(0, 8).join(', ')}${dossier.iso3Codes.length > 8 ? ` +${dossier.iso3Codes.length - 8} more` : ''}`]
        : (dossier.iso3 ? ['ISO 639-3 code', dossier.iso3.toUpperCase()] : null),
    ].filter(Boolean);

    return `
      <section class="k-section" aria-label="Linguistic profile">
        <h3 class="k-section-title">Linguistic Profile</h3>
        <dl class="k-dna-list">
          ${dnaRows.map(([label, val]) => `
            <div class="k-dna-row">
              <dt>${escapeHtml(label)}</dt>
              <dd>${escapeHtml(val)}</dd>
            </div>
          `).join('')}
        </dl>
      </section>
    `;
  }

  function renderPhrasesSection(dossier) {
    const p = dossier.profile;
    const dirAttr = dossier.direction === 'rtl' ? 'rtl' : 'ltr';

    if (!p?.phrases || p.phrases.length === 0) return '';

    return `
      <section class="k-section" aria-label="Common words and phrases">
        <div class="k-section-head-row">
          <h3 class="k-section-title">Common Words &amp; Phrases</h3>
          <span class="k-section-note">Script · Phonetics · Meaning</span>
        </div>
        <div class="k-phrase-list">
          ${p.phrases.map(item => `
            <div class="k-phrase-row">
              <div class="k-phrase-main">
                <div class="k-phrase-native" dir="${dirAttr}" lang="${escapeHtml(dossier.bcp47)}">${escapeHtml(item.native)}</div>
                <div class="k-phrase-roman">${escapeHtml(item.romanization)}</div>
              </div>
              <div class="k-phrase-meaning">
                <div class="k-phrase-en">${escapeHtml(item.english)}</div>
                ${item.literal ? `<div class="k-phrase-lit">${escapeHtml(item.literal)}</div>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderNumbersSection(dossier) {
    const p = dossier.profile;
    const dirAttr = dossier.direction === 'rtl' ? 'rtl' : 'ltr';

    if (!p?.numbers || p.numbers.length === 0) return '';

    return `
      <section class="k-section" aria-label="Counting 1 to 10">
        <h3 class="k-section-title">Counting 1–10</h3>
        <div class="k-num-grid">
          ${p.numbers.map(([digit, nativeWord, roman], i) => `
            <div class="k-num-cell">
              <span class="k-num-idx k-mono">${i + 1}${digit && digit !== String(i + 1) ? ` · ${escapeHtml(digit)}` : ''}</span>
              <span class="k-num-native" dir="${dirAttr}" lang="${escapeHtml(dossier.bcp47)}">${escapeHtml(nativeWord)}</span>
              <span class="k-num-roman">${escapeHtml(roman)}</span>
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderLoanwordsSection(dossier) {
    const p = dossier.profile;

    if (!p?.loanwords || p.loanwords.length === 0) return '';

    return `
      <section class="k-section" aria-label="Notable words and roots">
        <h3 class="k-section-title">Notable Words &amp; Roots</h3>
        <div class="k-loan-list">
          ${p.loanwords.map(lw => `
            <div class="k-loan-row">
              <div class="k-loan-head">
                <strong class="k-loan-word">${escapeHtml(lw.word)}</strong>
                <span class="k-loan-origin">${escapeHtml(lw.origin)}</span>
              </div>
              <p class="k-loan-meaning">${escapeHtml(lw.meaning)}</p>
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderCountriesSection(dossier) {
    if (dossier.countries.length === 0) return '';
    const topCountries = dossier.countries.slice(0, 14);
    const extraCount = dossier.countries.length - topCountries.length;
    return `
      <section class="k-section" aria-label="Countries where spoken">
        <div class="k-section-head-row">
          <h3 class="k-section-title">Where It’s Spoken</h3>
          <span class="k-section-note">${dossier.countries.length} ${dossier.countries.length === 1 ? 'country' : 'countries'} · Click to locate on 3D map</span>
        </div>
        <div class="k-country-list">
          ${topCountries.map(({ country, entry, isPrimary }) => {
            const status = formatOfficialStatus(entry.officialStatus);
            const pct = formatSpeakerPercent(entry.percent);
            const barW = Math.max(2, Math.min(100, entry.percent));
            const metaText = [isPrimary ? 'Primary' : '', status].filter(Boolean).join(' · ');
            return `
              <button
                type="button"
                class="k-country-row"
                data-jump-country-iso="${escapeHtml(country.iso)}"
                title="Locate ${escapeHtml(country.name)} on the 3D globe"
              >
                <div class="k-country-top">
                  <span class="k-country-name">${escapeHtml(country.name)}</span>
                  ${metaText ? `<span class="k-country-status">${escapeHtml(metaText)}</span>` : ''}
                  <span class="k-country-pct k-mono">${escapeHtml(pct)}</span>
                </div>
                <div class="lang-bar-track" aria-hidden="true">
                  <span class="lang-bar-fill" style="width:${barW.toFixed(1)}%; background:${dossier.color}"></span>
                </div>
              </button>
            `;
          }).join('')}
        </div>
        ${extraCount > 0 ? `<p class="k-more-note">+ ${extraCount} additional countries &amp; territories in CLDR v49</p>` : ''}
      </section>
    `;
  }

  function renderSistersSection(dossier) {
    if (dossier.sisters.length === 0) return '';
    return `
      <section class="k-section" aria-label="Related sister languages">
        <div class="k-section-head-row">
          <h3 class="k-section-title">Related in ${escapeHtml(dossier.family)}</h3>
          <span class="k-section-note">Select to compare</span>
        </div>
        <div class="k-sister-grid">
          ${dossier.sisters.map(sis => `
            <button
              type="button"
              class="k-sister-btn"
              data-open-lang="${escapeHtml(sis.code)}"
              title="Open ${escapeHtml(sis.name)} guide"
            >
              <span class="ethno-swatch" style="--sw:${sis.color}"></span>
              <span class="k-sister-name">${escapeHtml(sis.name)}</span>
              <span class="k-sister-count k-mono">${sis.countryCount}</span>
            </button>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderDisclaimerFooter() {
    return `
      <footer class="k-sheet-footer-note">
        * Some content may be AI-generated and could be inaccurate.
      </footer>
    `;
  }

  function renderDossier(dossier) {
    if (!bodyEl || !dossier) return;

    if (topTitleEl) topTitleEl.textContent = dossier.name;
    if (topSwatchEl) {
      topSwatchEl.style.setProperty('--sw', dossier.color);
      topSwatchEl.hidden = false;
    }

    bodyEl.innerHTML = [
      renderHeroSection(dossier),
      renderOverviewSection(dossier),
      renderScriptSection(dossier),
      renderProfileSection(dossier),
      renderPhrasesSection(dossier),
      renderNumbersSection(dossier),
      renderLoanwordsSection(dossier),
      renderCountriesSection(dossier),
      renderSistersSection(dossier),
      renderDisclaimerFooter(),
    ].join('');

    bodyEl.scrollTop = 0;
  }

  function openLanguage(langCode) {
    if (!dataset || !langCode) return;
    const dossier = buildLanguageDossier(dataset, langCode);
    if (!dossier) return;

    activeCode = langCode;
    isOpen = true;

    setOpenState(backdropEl, true);
    setOpenState(sheetEl, true);
    document.body.classList.add('lang-info-open');
    if (onOpenChange) onOpenChange(true, langCode);

    renderDossier(dossier);
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', close);
  }
  if (backdropEl) {
    backdropEl.addEventListener('click', close);
  }
  if (showMapBtn) {
    showMapBtn.addEventListener('click', () => {
      if (!activeCode) return;
      const code = activeCode;
      close();
      if (onShowOnMap) onShowOnMap(code);
    });
  }

  if (bodyEl) {
    bodyEl.addEventListener('click', e => {
      const sisterBtn = e.target.closest('button[data-open-lang]');
      if (sisterBtn) {
        const nextCode = sisterBtn.dataset.openLang;
        if (nextCode) openLanguage(nextCode);
        return;
      }

      const countryBtn = e.target.closest('button[data-jump-country-iso]');
      if (countryBtn && dataset) {
        const iso = countryBtn.dataset.jumpCountryIso;
        const rec = dataset.getByIso(iso);
        if (rec) {
          close();
          if (onSelectCountry) onSelectCountry(rec);
        }
      }
    });
  }

  return {
    setData(nextDataset) {
      dataset = nextDataset;
    },
    openLanguage,
    close,
    get isOpen() {
      return isOpen;
    },
    get activeCode() {
      return activeCode;
    },
  };
}
