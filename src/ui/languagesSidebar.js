/**
 * Collapsible Spoken Languages Atlas Explorer Drawer (Unicode CLDR v49 + Glottolog v5.4 + IMB 2026):
 *   - View mode switcher: Primary Language | Regional Areas | Language Family | Linguistic Diversity
 *   - Unified instant search across spoken languages, language families, and countries
 *   - Country Languages Inspector with speaker percentages, official status, proportional bars,
 *     sub-national regional-area toggle & mapping indicators, and click-to-highlight spoken areas
 *   - Dynamic interactive legend matching the active view mode
 */
import {
  countryHasAreaForLanguage,
  formatOfficialStatus,
  formatSpeakerPercent,
  getCountryLanguageHex,
  searchLanguagesAtlas,
} from '../languages/languagesLogic.js';

function escapeHtml(str) {
  return String(str)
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

export function createLanguagesSidebar({
  inspectorPanel,
  onColorModeChange,
  onFilterChange,
  onSelectCountry,
  onToggleCountryAreas,
  onOpenLanguageGuide,
  onCloseDrawer,
}) {
  const drawerEl = document.querySelector('#languages-drawer');
  const closeBtn = document.querySelector('#languages-drawer-close');
  const summaryEl = document.querySelector('#languages-summary');
  const modeBtns = [...document.querySelectorAll('button[data-lang-color-mode]')];
  const searchSectionEl = document.querySelector('.languages-search-section');
  const searchInput = document.querySelector('#languages-search');
  const searchClearBtn = document.querySelector('#languages-search-clear');
  const searchResultsEl = document.querySelector('#languages-search-results');
  const filterWrapEl = document.querySelector('#languages-active-filter-wrap');
  const filterLabelEl = document.querySelector('#languages-active-filter-label');
  const filterGuideBtn = document.querySelector('#languages-active-filter-guide');
  const filterClearBtn = document.querySelector('#languages-active-filter-clear');
  const inspectorHeadEl = document.querySelector('#languages-inspector-head');
  const countryAreasBtn = document.querySelector('#languages-country-areas-toggle');
  const countryAreasLabelEl = document.querySelector('#languages-country-areas-label');
  const inspectorListEl = document.querySelector('#languages-inspector-list');
  const legendSectionEl = document.querySelector('#languages-legend-section');
  const legendHeadingEl = document.querySelector('#languages-legend-heading');
  const legendListEl = document.querySelector('#languages-legend-list');

  let dataset = null;
  let areaIndex = null;
  let colorMode = 'areas';
  let filter = { langCode: '', familyName: '', diversityBand: '' };
  let inspectedCountry = null;
  let showCountryAreas = true;

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      if (onCloseDrawer) onCloseDrawer();
    });
  }

  for (const btn of modeBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.langColorMode;
      if (next && next !== colorMode) {
        setColorMode(next);
        if (onColorModeChange) onColorModeChange(next);
      }
    });
  }

  if (countryAreasBtn) {
    countryAreasBtn.addEventListener('click', () => {
      showCountryAreas = !showCountryAreas;
      renderCountryAreasToggle();
      if (onToggleCountryAreas) onToggleCountryAreas(showCountryAreas);
    });
  }

  function setSearchResultsOpen(open) {
    setOpenState(searchResultsEl, open);
  }

  function renderSearchResults() {
    if (!searchInput || !searchClearBtn || !searchResultsEl) return;
    const q = searchInput.value.trim();
    const hasQuery = q.length > 0;
    searchClearBtn.classList.toggle('is-visible', hasQuery);
    searchClearBtn.tabIndex = hasQuery ? 0 : -1;
    searchClearBtn.setAttribute('aria-hidden', String(!hasQuery));

    if (!hasQuery || !dataset) {
      setSearchResultsOpen(false);
      return;
    }

    const hits = searchLanguagesAtlas(dataset, q, 20);
    if (hits.length === 0) {
      searchResultsEl.innerHTML = '<div class="ethno-empty">No matching languages, families, or countries.</div>';
      setSearchResultsOpen(true);
      return;
    }

    searchResultsEl.innerHTML = hits.map(hit => `
      <button type="button" class="ethno-result-item" data-search-type="${hit.type}" data-search-key="${escapeHtml(hit.key)}">
        <span class="ethno-swatch" style="--sw:${hit.color}"></span>
        <span class="ethno-result-text">
          <span class="ethno-result-name">${escapeHtml(hit.title)}</span>
          <span class="ethno-result-meta">${escapeHtml(hit.subtitle)}</span>
        </span>
      </button>
    `).join('');
    setSearchResultsOpen(true);
  }

  function applySearchHit(type, key) {
    setSearchResultsOpen(false);
    if (!dataset) return;
    if (type === 'language') {
      if (onFilterChange) onFilterChange({ langCode: key, familyName: '', diversityBand: '' });
    } else if (type === 'family') {
      if (onFilterChange) onFilterChange({ langCode: '', familyName: key, diversityBand: '' });
    } else if (type === 'country') {
      const rec = dataset.getByIso(key);
      if (rec && onSelectCountry) onSelectCountry(rec, true);
    }
  }

  if (searchInput) {
    searchInput.addEventListener('input', renderSearchResults);
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim().length > 0 && dataset) renderSearchResults();
    });
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const firstBtn = searchResultsEl?.querySelector('button[data-search-type]');
        if (firstBtn) {
          e.preventDefault();
          applySearchHit(firstBtn.dataset.searchType, firstBtn.dataset.searchKey);
        }
      } else if (e.key === 'Escape') {
        if (searchResultsEl.classList.contains('is-open')) {
          e.stopPropagation();
          setSearchResultsOpen(false);
        } else if (searchInput.value) {
          e.stopPropagation();
          searchInput.value = '';
          renderSearchResults();
        }
        searchInput.blur();
      }
    });
  }

  document.addEventListener('pointerdown', e => {
    if (searchSectionEl && !searchSectionEl.contains(e.target)) {
      setSearchResultsOpen(false);
    }
  });

  if (searchClearBtn) {
    searchClearBtn.addEventListener('click', () => {
      searchInput.value = '';
      renderSearchResults();
      searchInput.focus();
    });
  }

  if (searchResultsEl) {
    searchResultsEl.addEventListener('click', e => {
      const btn = e.target.closest('button[data-search-type]');
      if (!btn) return;
      applySearchHit(btn.dataset.searchType, btn.dataset.searchKey);
    });
  }

  if (filterGuideBtn) {
    filterGuideBtn.addEventListener('click', () => {
      if (filter.langCode && onOpenLanguageGuide) {
        onOpenLanguageGuide(filter.langCode);
      }
    });
  }

  if (filterClearBtn) {
    filterClearBtn.addEventListener('click', () => {
      if (onFilterChange) onFilterChange({ langCode: '', familyName: '', diversityBand: '' });
    });
  }

  if (inspectorListEl) {
    inspectorListEl.addEventListener('click', e => {
      const learnBtn = e.target.closest('button[data-learn-lang]');
      if (learnBtn) {
        const learnCode = learnBtn.dataset.learnLang;
        if (learnCode && onOpenLanguageGuide) onOpenLanguageGuide(learnCode);
        return;
      }
      const btn = e.target.closest('button[data-lang-code]');
      if (!btn) return;
      const code = btn.dataset.langCode;
      if (!code || !onFilterChange) return;
      if (filter.langCode === code) {
        onFilterChange({ langCode: '', familyName: '', diversityBand: '' });
      } else {
        onFilterChange({ langCode: code, familyName: '', diversityBand: '' });
      }
    });
  }

  if (legendListEl) {
    legendListEl.addEventListener('click', e => {
      const btn = e.target.closest('button[data-legend-type]');
      if (!btn || !onFilterChange) return;
      const type = btn.dataset.legendType;
      const key = btn.dataset.legendKey;
      if (type === 'language') {
        const next = filter.langCode === key ? '' : key;
        onFilterChange({ langCode: next, familyName: '', diversityBand: '' });
      } else if (type === 'family') {
        const next = filter.familyName === key ? '' : key;
        onFilterChange({ langCode: '', familyName: next, diversityBand: '' });
      } else if (type === 'diversity') {
        const next = filter.diversityBand === key ? '' : key;
        onFilterChange({ langCode: '', familyName: '', diversityBand: next });
      }
    });
  }

  function renderFilterBar() {
    if (!filterWrapEl || !filterLabelEl || !dataset) return;
    let label = '';
    if (filter.langCode) {
      const info = dataset.languages[filter.langCode];
      const matches = dataset.getCountriesForLanguage(filter.langCode);
      const primaryCount = matches.filter(m => m.isPrimary).length;
      const name = info ? info.name : filter.langCode.toUpperCase();
      label = primaryCount > 0
        ? `${name} · ${primaryCount} primary, ${matches.length} countries`
        : `${name} · ${matches.length} ${matches.length === 1 ? 'country' : 'countries'}`;
    } else if (filter.familyName) {
      const fam = dataset.families[filter.familyName];
      const count = fam ? fam.countryCount : 0;
      label = `${filter.familyName} · ${count} ${count === 1 ? 'country' : 'countries'}`;
    } else if (filter.diversityBand) {
      const band = dataset.diversityBands.find(b => b.id === filter.diversityBand);
      label = band ? `${band.label} · ${band.countryCount} countries` : 'Filtered';
    }
    if (label) {
      filterLabelEl.textContent = label;
    }
    if (filterGuideBtn) {
      filterGuideBtn.hidden = !filter.langCode;
    }
    setOpenState(filterWrapEl, !!label);
  }

  function renderCountryAreasToggle() {
    if (!countryAreasBtn) return;
    const c = inspectedCountry;
    const regionalCount = c && areaIndex?.presenceReady ? (areaIndex.countryRegionalCount[c.id] || 0) : 0;
    const visible = !!c && colorMode !== 'areas' && colorMode !== 'diversity' && regionalCount > 0;
    countryAreasBtn.hidden = !visible;
    if (!visible) return;
    countryAreasBtn.classList.toggle('active', showCountryAreas);
    countryAreasBtn.setAttribute('aria-pressed', String(showCountryAreas));
    if (countryAreasLabelEl) {
      countryAreasLabelEl.textContent = showCountryAreas
        ? `Showing regional areas (${regionalCount} mapped)`
        : `Show regional areas (${regionalCount} mapped)`;
    }
  }

  function renderLegend() {
    if (!legendListEl || !legendHeadingEl || !dataset) return;

    if (colorMode === 'areas') {
      if (legendSectionEl) legendSectionEl.hidden = true;
      legendListEl.innerHTML = '';
      return;
    }

    if (legendSectionEl) legendSectionEl.hidden = false;

    if (colorMode === 'family') {
      legendHeadingEl.textContent = `Language Families · Glottolog v${dataset.meta.glottologVersion || '5.4'}`;
      const rows = dataset.familiesList.filter(f => f.primaryCountryCount > 0 || f.countryCount >= 2);
      legendListEl.innerHTML = rows.map(fam => {
        const active = filter.familyName === fam.name;
        const countLabel = fam.primaryCountryCount > 0
          ? `${fam.primaryCountryCount}`
          : `${fam.countryCount}`;
        const title = fam.primaryCountryCount > 0
          ? `${fam.name}: primary in ${fam.primaryCountryCount} countries (${fam.languageCount} spoken languages)`
          : `${fam.name}: spoken in ${fam.countryCount} countries (${fam.languageCount} languages)`;
        return `
          <button
            type="button"
            class="ethno-legend-row${active ? ' active' : ''}"
            data-legend-type="family"
            data-legend-key="${escapeHtml(fam.name)}"
            aria-pressed="${active}"
            title="${escapeHtml(title)}"
          >
            <span class="ethno-swatch" style="--sw:${fam.color}"></span>
            <span class="ethno-legend-name">${escapeHtml(fam.name)}</span>
            <span class="ethno-legend-count">${countLabel}</span>
          </button>
        `;
      }).join('');
      return;
    }

    if (colorMode === 'diversity') {
      legendHeadingEl.textContent = 'Living Languages · Glottolog v5.4';
      legendListEl.innerHTML = dataset.diversityBands.map(band => {
        const active = filter.diversityBand === band.id;
        return `
          <button
            type="button"
            class="ethno-legend-row${active ? ' active' : ''}"
            data-legend-type="diversity"
            data-legend-key="${band.id}"
            aria-pressed="${active}"
            title="Filter countries with ${escapeHtml(band.label)}"
          >
            <span class="ethno-swatch" style="--sw:${band.color}"></span>
            <span class="ethno-legend-name">${escapeHtml(band.label)}</span>
            <span class="ethno-legend-count">${band.countryCount}</span>
          </button>
        `;
      }).join('');
      return;
    }

    // Default: 'primary' mode — show all primary spoken languages ranked by countries where primary
    legendHeadingEl.textContent = `Primary Languages · CLDR v${dataset.meta.cldrVersion || '49'}`;
    const primaryLangs = dataset.languagesList.filter(l => l.primaryCountryCount > 0);
    legendListEl.innerHTML = primaryLangs.map(lang => {
      const active = filter.langCode === lang.code;
      return `
        <button
          type="button"
          class="ethno-legend-row${active ? ' active' : ''}"
          data-legend-type="language"
          data-legend-key="${escapeHtml(lang.code)}"
          aria-pressed="${active}"
          title="${escapeHtml(`${lang.name} (${lang.family}) — primary in ${lang.primaryCountryCount}, spoken in ${lang.countryCount} countries`)}"
        >
          <span class="ethno-swatch" style="--sw:${lang.color}"></span>
          <span class="ethno-legend-name">${escapeHtml(lang.name)}</span>
          <span class="ethno-legend-count">${lang.primaryCountryCount}</span>
        </button>
      `;
    }).join('');
  }

  function renderInspector() {
    if (!inspectorListEl || !inspectorHeadEl || !dataset) return;
    if (!inspectedCountry) {
      renderCountryAreasToggle();
      if (inspectorPanel) inspectorPanel.hide('languages');
      return;
    }

    const c = inspectedCountry;
    const livingText = c.totalLivingLanguages > 0
      ? `${c.totalLivingLanguages.toLocaleString()} living ${c.totalLivingLanguages === 1 ? 'language' : 'languages'}`
      : 'No permanent population';
    const regionalCount = areaIndex?.presenceReady ? (areaIndex.countryRegionalCount[c.id] || 0) : 0;
    const areaText = regionalCount > 0 ? `${regionalCount} regional areas` : '';
    const cldrText = c.languages.length > 0 ? `${c.languages.length} in CLDR` : '';
    inspectorHeadEl.textContent = [livingText, areaText || cldrText].filter(Boolean).join(' · ');

    renderCountryAreasToggle();

    const countrySwatch = getCountryLanguageHex(c, dataset, colorMode);

    if (!c.languages || c.languages.length === 0) {
      inspectorListEl.innerHTML = '<div class="ethno-empty">No permanent spoken language records in CLDR v49.</div>';
      if (inspectorPanel) {
        inspectorPanel.showMode('languages', {
          kicker: 'Languages · Country',
          title: c.name,
          swatch: countrySwatch,
        });
      }
      return;
    }

    inspectorListEl.innerHTML = c.languages.map((lang, idx) => {
      const color = dataset.languages[lang.code]?.color || dataset.families[lang.family]?.color || '#b79be8';
      const statusLabel = formatOfficialStatus(lang.officialStatus);
      const pctLabel = formatSpeakerPercent(lang.percent);
      const barWidth = Math.max(2, Math.min(100, lang.percent));
      const hasArea = areaIndex?.presenceReady
        ? countryHasAreaForLanguage(dataset, areaIndex, c.id, lang.code)
        : false;
      const areaHint = areaIndex?.presenceReady
        ? (hasArea ? 'Mapped area' : 'Country-wide')
        : '';
      const metaParts = [lang.family, statusLabel, areaHint].filter(Boolean);
      const isFocused = filter.langCode === lang.code;
      const tooltipTitle = hasArea
        ? `Highlight sub-national areas speaking ${lang.name}`
        : `Highlight countries speaking ${lang.name} (no dedicated sub-national polygon in ${c.name})`;
      return `
        <div
          class="ethno-inspect-card lang-inspect-card${isFocused ? ' active' : ''}"
          style="--i:${Math.min(idx, 6)}; --lang-sw:${color}"
        >
          <button
            type="button"
            class="lang-inspect-main"
            data-lang-code="${escapeHtml(lang.code)}"
            title="${escapeHtml(tooltipTitle)}"
          >
            <div class="ethno-inspect-top">
              <span class="ethno-swatch" style="--sw:${color}"></span>
              <span class="ethno-inspect-name">${escapeHtml(lang.name)}</span>
              <span class="lang-inspect-pct">${escapeHtml(pctLabel)}</span>
            </div>
            <div class="ethno-inspect-branch">${escapeHtml(metaParts.join(' · '))}</div>
            <div class="lang-bar-track" aria-hidden="true">
              <span class="lang-bar-fill" style="width:${barWidth.toFixed(1)}%"></span>
            </div>
          </button>
          <button
            type="button"
            class="lang-learn-btn"
            data-learn-lang="${escapeHtml(lang.code)}"
            aria-label="Open ${escapeHtml(lang.name)} guide"
            title="Open ${escapeHtml(lang.name)} guide"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 6l6 6-6 6"/>
            </svg>
          </button>
        </div>
      `;
    }).join('');

    if (inspectorPanel) {
      inspectorPanel.showMode('languages', {
        kicker: 'Languages · Country',
        title: c.name,
        swatch: countrySwatch,
      });
    }
  }

  function setData(nextDataset) {
    dataset = nextDataset;
    if (!dataset) return;
    if (summaryEl) {
      const m = dataset.meta;
      summaryEl.textContent = `${m.mappedCountryCount.toLocaleString()} countries · ${m.languageCount.toLocaleString()} languages`;
    }
    renderFilterBar();
    renderLegend();
    renderInspector();
  }

  function setAreaIndex(nextAreaIndex) {
    areaIndex = nextAreaIndex || null;
    renderInspector();
  }

  function setColorMode(nextMode) {
    colorMode = nextMode === 'family' ? 'family' : 'areas';
    for (const btn of modeBtns) {
      const active = btn.dataset.langColorMode === colorMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    renderLegend();
    renderCountryAreasToggle();
  }

  function setFilter(nextFilter) {
    filter = {
      langCode: nextFilter?.langCode || '',
      familyName: nextFilter?.familyName || '',
      diversityBand: nextFilter?.diversityBand || '',
    };
    renderFilterBar();
    renderLegend();
    renderInspector();
  }

  function setInspectedCountry(countryRec) {
    inspectedCountry = countryRec || null;
    renderInspector();
  }

  function setShowCountryAreas(next) {
    showCountryAreas = !!next;
    renderCountryAreasToggle();
  }

  function setOpen(open) {
    setOpenState(drawerEl, !!open);
    if (!open) setSearchResultsOpen(false);
  }

  return {
    setData,
    setAreaIndex,
    setColorMode,
    setFilter,
    setInspectedCountry,
    setShowCountryAreas,
    setOpen,
  };
}
