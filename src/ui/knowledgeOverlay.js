/**
 * Full-Screen Knowledge Workspace Overlay (#knowledge-overlay):
 *   - Top workspace switcher: Languages | Ethnicities
 *   - Languages tab: Search & filter across 732 CLDR languages + curated language guides
 *   - Ethnicities tab: Search & filter across umbrella entries in public/ethno/ethno_guides.json
 *     (plus All Mapped groups in the active Ethno-Map layer), opening the Ethno Info Panel
 */
import {
  buildCatalogIndex,
  getCuratedLanguageCount,
  SCRIPT_FILTER_OPTIONS,
} from '../languages/languageKnowledgeService.js';
import { buildEthnoCatalogIndex } from '../ethno/ethnoKnowledgeService.js';
import { formatPopulation } from '../ethno/ethnoLogic.js';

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

const PAGE_SIZE = 72;

export function createKnowledgeOverlay({
  onSelectLanguage,
  onSelectEthnoGuide,
  onSelectEthnoGroup,
  onClose,
}) {
  const overlayEl = document.querySelector('#knowledge-overlay');
  const closeBtn = document.querySelector('#knowledge-close');
  const tabBtns = [...document.querySelectorAll('button[data-knowledge-tab]')];
  const languagesViewEl = document.querySelector('#knowledge-view-languages');
  const ethnicitiesViewEl = document.querySelector('#knowledge-view-ethnicities');
  const scrollContainerEl = document.querySelector('#knowledge-scroll');

  // Languages tab controls
  const corpusMetaEl = document.querySelector('#knowledge-corpus-meta');
  const searchInput = document.querySelector('#knowledge-search');
  const searchClearBtn = document.querySelector('#knowledge-search-clear');
  const scopeBtns = [...document.querySelectorAll('button[data-knowledge-scope]')];
  const familySelect = document.querySelector('#knowledge-family-select');
  const scriptSelect = document.querySelector('#knowledge-script-select');
  const sortSelect = document.querySelector('#knowledge-sort-select');
  const resultCountEl = document.querySelector('#knowledge-result-count');
  const gridEl = document.querySelector('#knowledge-lang-grid');
  const loadMoreWrapEl = document.querySelector('#knowledge-load-more-wrap');
  const loadMoreBtn = document.querySelector('#knowledge-load-more');

  // Ethnicities tab controls
  const ethnoMetaEl = document.querySelector('#knowledge-ethno-meta');
  const ethnoSearchInput = document.querySelector('#knowledge-ethno-search');
  const ethnoSearchClearBtn = document.querySelector('#knowledge-ethno-search-clear');
  const ethnoScopeBtns = [...document.querySelectorAll('button[data-ethno-scope]')];
  const ethnoRegionSelect = document.querySelector('#knowledge-ethno-region-select');
  const ethnoSortSelect = document.querySelector('#knowledge-ethno-sort-select');
  const ethnoResultCountEl = document.querySelector('#knowledge-ethno-result-count');
  const ethnoGridEl = document.querySelector('#knowledge-ethno-grid');
  const ethnoLoadMoreWrapEl = document.querySelector('#knowledge-ethno-load-more-wrap');
  const ethnoLoadMoreBtn = document.querySelector('#knowledge-ethno-load-more');

  let dataset = null;
  let ethnoDataset = null;
  let catalog = [];
  let ethnoCatalog = { curated: [], mapped: [], regions: [], filledCount: 0 };
  let isOpen = false;
  let activeTab = 'languages'; // 'languages' | 'ethnicities'

  let filters = {
    query: '',
    scope: 'featured',
    family: '',
    script: 'All Scripts',
    sort: 'countries',
  };
  let visibleLimit = PAGE_SIZE;

  let ethnoFilters = {
    query: '',
    scope: 'umbrella', // 'umbrella' | 'filled' | 'mapped'
    region: '',
    sort: 'population', // 'population' | 'subgroups' | 'alpha'
  };
  let ethnoVisibleLimit = PAGE_SIZE;

  /* ==================== LANGUAGES TAB ==================== */
  function populateSelects() {
    if (scriptSelect) {
      scriptSelect.innerHTML = SCRIPT_FILTER_OPTIONS.map(opt =>
        `<option value="${escapeHtml(opt)}">${escapeHtml(opt)}</option>`
      ).join('');
    }
    if (familySelect && dataset) {
      const fams = [...dataset.familiesList].sort((a, b) => b.languageCount - a.languageCount || a.name.localeCompare(b.name));
      familySelect.innerHTML = [
        '<option value="">All 56 families</option>',
        ...fams.map(f => `<option value="${escapeHtml(f.name)}">${escapeHtml(f.name)} (${f.languageCount})</option>`),
      ].join('');
    }
  }

  function updateScopeTabCounts() {
    if (!catalog.length) return;
    const curatedCount = getCuratedLanguageCount();
    const primaryCount = catalog.filter(item => item.primaryCountryCount > 0).length;
    for (const btn of scopeBtns) {
      const scope = btn.dataset.knowledgeScope;
      const active = scope === filters.scope;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      const countEl = btn.querySelector('.k-tab-count');
      if (countEl) {
        if (scope === 'featured') countEl.textContent = String(curatedCount);
        else if (scope === 'primary') countEl.textContent = String(primaryCount);
        else countEl.textContent = String(catalog.length);
      }
    }
  }

  function getFilteredItems() {
    const q = filters.query.trim().toLowerCase();
    const hasExplicitQuery = q.length > 0;
    const list = [];

    for (let i = 0; i < catalog.length; i++) {
      const item = catalog[i];
      if (!hasExplicitQuery) {
        if (filters.scope === 'featured' && !item.isCurated) continue;
        if (filters.scope === 'primary' && item.primaryCountryCount <= 0) continue;
      }
      if (filters.family && item.family !== filters.family) continue;
      if (filters.script && filters.script !== 'All Scripts' && item.scriptBucket !== filters.script) continue;
      if (hasExplicitQuery && !item.searchBlob.includes(q)) continue;
      list.push(item);
    }

    if (filters.sort === 'alpha') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else if (filters.sort === 'family') {
      list.sort((a, b) => a.family.localeCompare(b.family) || b.primaryCountryCount - a.primaryCountryCount || a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => {
        if (hasExplicitQuery) {
          const aExact = a.name.toLowerCase().startsWith(q) || a.code.toLowerCase() === q ? 1 : 0;
          const bExact = b.name.toLowerCase().startsWith(q) || b.code.toLowerCase() === q ? 1 : 0;
          if (bExact !== aExact) return bExact - aExact;
        }
        if (b.isCurated !== a.isCurated && filters.scope === 'featured') return Number(b.isCurated) - Number(a.isCurated);
        if (b.primaryCountryCount !== a.primaryCountryCount) return b.primaryCountryCount - a.primaryCountryCount;
        if (b.countryCount !== a.countryCount) return b.countryCount - a.countryCount;
        return a.name.localeCompare(b.name);
      });
    }
    return list;
  }

  function renderGrid() {
    if (!gridEl) return;
    if (!dataset) {
      gridEl.innerHTML = '<div class="k-empty-state">Loading language atlas…</div>';
      return;
    }

    const items = getFilteredItems();
    const showing = items.slice(0, visibleLimit);

    if (resultCountEl) {
      const q = filters.query.trim();
      resultCountEl.textContent = q
        ? `${items.length.toLocaleString()} ${items.length === 1 ? 'language' : 'languages'} matching “${q}”`
        : `${items.length.toLocaleString()} ${items.length === 1 ? 'language' : 'languages'}`;
    }

    if (items.length === 0) {
      gridEl.innerHTML = `
        <div class="k-empty-state">
          <p class="k-empty-title">No languages match the current filters.</p>
          <p class="k-empty-sub">Try clearing the search query or switching to All Languages.</p>
          <button type="button" class="k-btn-secondary" data-reset-filters>Reset filters</button>
        </div>
      `;
      if (loadMoreWrapEl) loadMoreWrapEl.hidden = true;
      return;
    }

    gridEl.innerHTML = showing.map(item => {
      const dirAttr = item.direction === 'rtl' ? 'rtl' : 'ltr';
      const countryMeta = item.primaryCountryCount > 0
        ? `Primary in ${item.primaryCountryCount} · ${item.countryCount} total`
        : `${item.countryCount} ${item.countryCount === 1 ? 'country' : 'countries'}`;
      const secondaryLine = item.isCurated && item.previewPhrase
        ? `${item.previewPhrase.native} — ${item.previewPhrase.english}`
        : `${item.scriptName}${item.iso3 ? ` · ${item.iso3.toUpperCase()}` : ''}`;

      return `
        <button
          type="button"
          class="k-lang-card${item.isCurated ? ' is-curated' : ''}"
          data-lang-code="${escapeHtml(item.code)}"
          aria-label="Open ${escapeHtml(item.name)} language guide"
        >
          <div class="k-card-top">
            <span class="k-card-autonym" dir="${dirAttr}">${escapeHtml(item.autonym)}</span>
            <span class="k-card-code k-mono">${escapeHtml(item.code)}</span>
          </div>
          <div class="k-card-title-row">
            <span class="ethno-swatch" style="--sw:${item.color}"></span>
            <span class="k-card-name">${escapeHtml(item.name)}</span>
          </div>
          <div class="k-card-meta">
            <span>${escapeHtml(item.family)}</span>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(countryMeta)}</span>
          </div>
          <div class="k-card-foot" dir="${item.isCurated && item.previewPhrase ? dirAttr : 'ltr'}">
            ${escapeHtml(secondaryLine)}
          </div>
        </button>
      `;
    }).join('');

    if (loadMoreWrapEl && loadMoreBtn) {
      const remaining = items.length - showing.length;
      loadMoreWrapEl.hidden = remaining <= 0;
      if (remaining > 0) {
        loadMoreBtn.textContent = `Show ${Math.min(PAGE_SIZE, remaining)} more (${remaining.toLocaleString()} remaining)`;
      }
    }
  }

  /* ==================== ETHNICITIES TAB ==================== */
  function populateEthnoSelects() {
    if (!ethnoRegionSelect) return;
    const prev = ethnoFilters.region;
    ethnoRegionSelect.innerHTML = [
      '<option value="">All regions</option>',
      ...ethnoCatalog.regions.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`),
    ].join('');
    ethnoRegionSelect.value = ethnoCatalog.regions.includes(prev) ? prev : '';
    ethnoFilters.region = ethnoRegionSelect.value;
  }

  function updateEthnoScopeCounts() {
    for (const btn of ethnoScopeBtns) {
      const scope = btn.dataset.ethnoScope;
      const active = scope === ethnoFilters.scope;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      const countEl = btn.querySelector('.k-tab-count');
      if (countEl) {
        if (scope === 'umbrella') countEl.textContent = String(ethnoCatalog.curated.length);
        else if (scope === 'filled') countEl.textContent = String(ethnoCatalog.filledCount);
        else countEl.textContent = ethnoCatalog.mapped.length.toLocaleString();
      }
    }
  }

  function getFilteredEthnoItems() {
    const q = ethnoFilters.query.trim().toLowerCase();
    const hasQuery = q.length > 0;

    if (ethnoFilters.scope !== 'mapped') {
      const list = ethnoCatalog.curated.filter(item => {
        if (ethnoFilters.scope === 'filled' && !item.isFilled) return false;
        if (ethnoFilters.region && item.region !== ethnoFilters.region) return false;
        if (hasQuery && !item.searchBlob.includes(q)) return false;
        return true;
      });

      if (ethnoFilters.sort === 'alpha') {
        list.sort((a, b) => a.name.localeCompare(b.name));
      } else if (ethnoFilters.sort === 'subgroups') {
        list.sort((a, b) => b.subgroupCount - a.subgroupCount || b.mappedPopulation - a.mappedPopulation || a.name.localeCompare(b.name));
      } else {
        list.sort((a, b) => {
          if (hasQuery) {
            const aStarts = a.name.toLowerCase().startsWith(q) ? 1 : 0;
            const bStarts = b.name.toLowerCase().startsWith(q) ? 1 : 0;
            if (bStarts !== aStarts) return bStarts - aStarts;
          }
          if (b.isFilled !== a.isFilled) return Number(b.isFilled) - Number(a.isFilled);
          if (b.mappedPopulation !== a.mappedPopulation) return b.mappedPopulation - a.mappedPopulation;
          return a.name.localeCompare(b.name);
        });
      }
      return list;
    }

    const list = ethnoCatalog.mapped.filter(item => {
      if (hasQuery && !item.searchBlob.includes(q)) return false;
      return true;
    });

    if (ethnoFilters.sort === 'alpha') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => {
        if (hasQuery) {
          const aStarts = a.name.toLowerCase().startsWith(q) ? 1 : 0;
          const bStarts = b.name.toLowerCase().startsWith(q) ? 1 : 0;
          if (bStarts !== aStarts) return bStarts - aStarts;
        }
        return b.population - a.population || b.voxels - a.voxels || a.name.localeCompare(b.name);
      });
    }
    return list;
  }

  function renderEthnoGrid() {
    if (!ethnoGridEl) return;
    const items = getFilteredEthnoItems();
    const showing = items.slice(0, ethnoVisibleLimit);
    const q = ethnoFilters.query.trim();
    const qLow = q.toLowerCase();

    if (ethnoResultCountEl) {
      const unit = ethnoFilters.scope === 'mapped'
        ? (items.length === 1 ? 'mapped group' : 'mapped groups')
        : (items.length === 1 ? 'umbrella people' : 'umbrella peoples');
      ethnoResultCountEl.textContent = q
        ? `${items.length.toLocaleString()} ${unit} matching “${q}”`
        : `${items.length.toLocaleString()} ${unit}`;
    }

    if (items.length === 0) {
      const emptySub = ethnoFilters.scope === 'filled'
        ? 'No entries have text or images filled in yet inside public/ethno/ethno_guides.json.'
        : 'Try clearing the search query or switching to Umbrella Peoples.';
      ethnoGridEl.innerHTML = `
        <div class="k-empty-state">
          <p class="k-empty-title">No peoples match the current filters.</p>
          <p class="k-empty-sub">${escapeHtml(emptySub)}</p>
          <button type="button" class="k-btn-secondary" data-reset-ethno-filters>Show all umbrella peoples</button>
        </div>
      `;
      if (ethnoLoadMoreWrapEl) ethnoLoadMoreWrapEl.hidden = true;
      return;
    }

    if (ethnoFilters.scope !== 'mapped') {
      ethnoGridEl.innerHTML = showing.map(item => {
        const dirAttr = item.direction === 'rtl' ? 'rtl' : 'ltr';
        const matchedSub = qLow
          ? item.subgroups.find(s => s.name.toLowerCase().includes(qLow))
          : null;
        const subgroupSummary = matchedSub
          ? `Includes ${matchedSub.name}`
          : item.subgroupCount > 1
            ? `${item.subgroupCount} mapped groups · ${item.subgroupPreview.slice(0, 2).join(', ')}`
            : item.subgroupCount === 1
              ? `1 mapped group · ${item.subgroupPreview[0]}`
              : item.languageFamily;
        const popLabel = item.mappedPopulation > 0
          ? `${formatPopulation(item.mappedPopulation, true)} mapped`
          : item.populationEstimate;

        const mediaHtml = item.imageUrl
          ? `
            <div class="k-ethno-card-media" style="--ethno-tint:${item.color}">
              <img
                src="${escapeHtml(item.imageUrl)}"
                alt="${escapeHtml(item.name)}"
                referrerpolicy="no-referrer"
                loading="lazy"
                onerror="this.closest('.k-ethno-card-media').remove();"
              >
            </div>
          `
          : `
            <div class="k-card-top">
              <span class="k-card-autonym" dir="${dirAttr}">${escapeHtml(item.nativeName || item.name)}</span>
              <span class="k-card-code k-mono">${item.subgroupCount > 0 ? `${item.subgroupCount} grp` : escapeHtml(item.id)}</span>
            </div>
          `;

        return `
          <button
            type="button"
            class="k-lang-card k-ethno-card${item.isFilled ? ' is-curated' : ''}${item.imageUrl ? ' has-photo' : ''}"
            data-ethno-guide-id="${escapeHtml(item.id)}"
            aria-label="Open ${escapeHtml(item.name)} guide"
          >
            ${mediaHtml}
            <div class="k-ethno-card-body">
              <div class="k-card-title-row">
                <span class="ethno-swatch" style="--sw:${item.color}"></span>
                <span class="k-card-name">${escapeHtml(item.name)}</span>
              </div>
              <div class="k-card-meta">
                <span>${escapeHtml(item.region)}</span>
                ${popLabel ? `<span aria-hidden="true">·</span><span class="k-mono">${escapeHtml(popLabel)}</span>` : ''}
              </div>
              <div class="k-card-foot">${escapeHtml(subgroupSummary)}</div>
            </div>
          </button>
        `;
      }).join('');
    } else {
      ethnoGridEl.innerHTML = showing.map(item => {
        const popLabel = item.population > 0 ? `${formatPopulation(item.population, true)} (2026)` : '';
        const footText = item.umbrellaName
          ? `Links to guide: ${item.umbrellaName}`
          : [item.familyName, item.iso3 ? `ISO ${item.iso3.toUpperCase()}` : ''].filter(Boolean).join(' · ');

        return `
          <button
            type="button"
            class="k-lang-card"
            data-ethno-gid="${item.gid}"
            aria-label="Open ${escapeHtml(item.name)} guide"
          >
            <div class="k-card-title-row">
              <span class="ethno-swatch" style="--sw:${item.color}"></span>
              <span class="k-card-name">${escapeHtml(item.name)}</span>
            </div>
            <div class="k-card-meta">
              <span>${escapeHtml(item.macroarea || item.familyName)}</span>
              ${popLabel ? `<span aria-hidden="true">·</span><span class="k-mono">${escapeHtml(popLabel)}</span>` : ''}
            </div>
            <div class="k-card-foot">${escapeHtml(footText)}</div>
          </button>
        `;
      }).join('');
    }

    if (ethnoLoadMoreWrapEl && ethnoLoadMoreBtn) {
      const remaining = items.length - showing.length;
      ethnoLoadMoreWrapEl.hidden = remaining <= 0;
      if (remaining > 0) {
        ethnoLoadMoreBtn.textContent = `Show ${Math.min(PAGE_SIZE, remaining)} more (${remaining.toLocaleString()} remaining)`;
      }
    }
  }

  function refreshEthnoCatalog() {
    ethnoCatalog = buildEthnoCatalogIndex(ethnoDataset);
    if (ethnoMetaEl) {
      const layerName = ethnoDataset?.meta?.shortTitle || ethnoDataset?.meta?.title || 'Ethno-Map';
      const mappedTotal = ethnoCatalog.mapped.length;
      ethnoMetaEl.textContent = mappedTotal > 0
        ? `${ethnoCatalog.curated.length} umbrella entries in ethno_guides.json (${ethnoCatalog.filledCount} filled in) · ${mappedTotal.toLocaleString()} mapped groups in ${layerName}`
        : `${ethnoCatalog.curated.length} umbrella entries in public/ethno/ethno_guides.json`;
    }
    populateEthnoSelects();
    updateEthnoScopeCounts();
    renderEthnoGrid();
  }

  function resetEthnoFilters() {
    ethnoFilters = {
      query: '',
      scope: 'umbrella',
      region: '',
      sort: 'population',
    };
    ethnoVisibleLimit = PAGE_SIZE;
    if (ethnoSearchInput) ethnoSearchInput.value = '';
    if (ethnoSearchClearBtn) {
      ethnoSearchClearBtn.classList.remove('is-visible');
      ethnoSearchClearBtn.tabIndex = -1;
      ethnoSearchClearBtn.setAttribute('aria-hidden', 'true');
    }
    if (ethnoRegionSelect) {
      ethnoRegionSelect.disabled = false;
      ethnoRegionSelect.value = '';
    }
    if (ethnoSortSelect) ethnoSortSelect.value = 'population';
    updateEthnoScopeCounts();
    renderEthnoGrid();
  }

  function setTab(nextTab) {
    activeTab = nextTab === 'ethnicities' ? 'ethnicities' : 'languages';
    for (const btn of tabBtns) {
      const active = btn.dataset.knowledgeTab === activeTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    if (languagesViewEl) languagesViewEl.hidden = activeTab !== 'languages';
    if (ethnicitiesViewEl) ethnicitiesViewEl.hidden = activeTab !== 'ethnicities';
    if (scrollContainerEl) scrollContainerEl.scrollTop = 0;
  }

  function resetFilters() {
    filters = {
      query: '',
      scope: 'all',
      family: '',
      script: 'All Scripts',
      sort: 'countries',
    };
    visibleLimit = PAGE_SIZE;
    if (searchInput) searchInput.value = '';
    if (searchClearBtn) {
      searchClearBtn.classList.remove('is-visible');
      searchClearBtn.tabIndex = -1;
      searchClearBtn.setAttribute('aria-hidden', 'true');
    }
    if (familySelect) familySelect.value = '';
    if (scriptSelect) scriptSelect.value = 'All Scripts';
    if (sortSelect) sortSelect.value = 'countries';
    updateScopeTabCounts();
    renderGrid();
  }

  function setOpen(open) {
    isOpen = !!open;
    setOpenState(overlayEl, isOpen);
    document.body.classList.toggle('knowledge-open', isOpen);
    if (isOpen && scrollContainerEl) {
      scrollContainerEl.scrollTop = 0;
    }
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      setOpen(false);
      if (onClose) onClose();
    });
  }

  for (const btn of tabBtns) {
    btn.addEventListener('click', () => setTab(btn.dataset.knowledgeTab));
  }

  // Languages tab events
  for (const btn of scopeBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.knowledgeScope;
      if (!next) return;
      filters.scope = next;
      visibleLimit = PAGE_SIZE;
      updateScopeTabCounts();
      renderGrid();
    });
  }

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      filters.query = searchInput.value;
      visibleLimit = PAGE_SIZE;
      const hasQuery = filters.query.trim().length > 0;
      if (searchClearBtn) {
        searchClearBtn.classList.toggle('is-visible', hasQuery);
        searchClearBtn.tabIndex = hasQuery ? 0 : -1;
        searchClearBtn.setAttribute('aria-hidden', String(!hasQuery));
      }
      renderGrid();
    });
  }

  if (searchClearBtn) {
    searchClearBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      filters.query = '';
      visibleLimit = PAGE_SIZE;
      searchClearBtn.classList.remove('is-visible');
      searchClearBtn.tabIndex = -1;
      searchClearBtn.setAttribute('aria-hidden', 'true');
      renderGrid();
      searchInput?.focus();
    });
  }

  if (familySelect) {
    familySelect.addEventListener('change', () => {
      filters.family = familySelect.value;
      if (filters.family && filters.scope === 'featured') {
        filters.scope = 'all';
        updateScopeTabCounts();
      }
      visibleLimit = PAGE_SIZE;
      renderGrid();
    });
  }

  if (scriptSelect) {
    scriptSelect.addEventListener('change', () => {
      filters.script = scriptSelect.value;
      if (filters.script !== 'All Scripts' && filters.scope === 'featured') {
        filters.scope = 'all';
        updateScopeTabCounts();
      }
      visibleLimit = PAGE_SIZE;
      renderGrid();
    });
  }

  if (sortSelect) {
    sortSelect.addEventListener('change', () => {
      filters.sort = sortSelect.value;
      renderGrid();
    });
  }

  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      visibleLimit += PAGE_SIZE;
      renderGrid();
    });
  }

  if (gridEl) {
    gridEl.addEventListener('click', e => {
      if (e.target.closest('button[data-reset-filters]')) {
        resetFilters();
        return;
      }
      const card = e.target.closest('button[data-lang-code]');
      if (!card) return;
      const code = card.dataset.langCode;
      if (code && onSelectLanguage) onSelectLanguage(code);
    });
  }

  // Ethnicities tab events
  for (const btn of ethnoScopeBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.ethnoScope;
      if (!next) return;
      ethnoFilters.scope = next;
      ethnoVisibleLimit = PAGE_SIZE;
      if (ethnoRegionSelect) ethnoRegionSelect.disabled = next === 'mapped';
      updateEthnoScopeCounts();
      renderEthnoGrid();
    });
  }

  if (ethnoSearchInput) {
    ethnoSearchInput.addEventListener('input', () => {
      ethnoFilters.query = ethnoSearchInput.value;
      ethnoVisibleLimit = PAGE_SIZE;
      const hasQuery = ethnoFilters.query.trim().length > 0;
      if (ethnoSearchClearBtn) {
        ethnoSearchClearBtn.classList.toggle('is-visible', hasQuery);
        ethnoSearchClearBtn.tabIndex = hasQuery ? 0 : -1;
        ethnoSearchClearBtn.setAttribute('aria-hidden', String(!hasQuery));
      }
      renderEthnoGrid();
    });
  }

  if (ethnoSearchClearBtn) {
    ethnoSearchClearBtn.addEventListener('click', () => {
      if (ethnoSearchInput) ethnoSearchInput.value = '';
      ethnoFilters.query = '';
      ethnoVisibleLimit = PAGE_SIZE;
      ethnoSearchClearBtn.classList.remove('is-visible');
      ethnoSearchClearBtn.tabIndex = -1;
      ethnoSearchClearBtn.setAttribute('aria-hidden', 'true');
      renderEthnoGrid();
      ethnoSearchInput?.focus();
    });
  }

  if (ethnoRegionSelect) {
    ethnoRegionSelect.addEventListener('change', () => {
      ethnoFilters.region = ethnoRegionSelect.value;
      ethnoVisibleLimit = PAGE_SIZE;
      renderEthnoGrid();
    });
  }

  if (ethnoSortSelect) {
    ethnoSortSelect.addEventListener('change', () => {
      ethnoFilters.sort = ethnoSortSelect.value;
      renderEthnoGrid();
    });
  }

  if (ethnoLoadMoreBtn) {
    ethnoLoadMoreBtn.addEventListener('click', () => {
      ethnoVisibleLimit += PAGE_SIZE;
      renderEthnoGrid();
    });
  }

  if (ethnoGridEl) {
    ethnoGridEl.addEventListener('click', e => {
      if (e.target.closest('button[data-reset-ethno-filters]')) {
        resetEthnoFilters();
        return;
      }
      const guideCard = e.target.closest('button[data-ethno-guide-id]');
      if (guideCard) {
        const guideId = guideCard.dataset.ethnoGuideId;
        if (guideId && onSelectEthnoGuide) onSelectEthnoGuide(guideId);
        return;
      }
      const mappedCard = e.target.closest('button[data-ethno-gid]');
      if (mappedCard) {
        const gid = Number(mappedCard.dataset.ethnoGid);
        if (gid > 0 && onSelectEthnoGroup) onSelectEthnoGroup(gid);
      }
    });
  }

  return {
    setLanguagesData(nextDataset) {
      dataset = nextDataset;
      catalog = buildCatalogIndex(dataset);
      if (corpusMetaEl && dataset?.meta) {
        const m = dataset.meta;
        corpusMetaEl.textContent =
          `${m.languageCount.toLocaleString()} spoken languages · ${m.familyCount.toLocaleString()} families · ${m.mappedCountryCount.toLocaleString()} countries · ${getCuratedLanguageCount()} curated guides`;
      }
      populateSelects();
      updateScopeTabCounts();
      renderGrid();
    },
    setEthnoDataset(nextEthno) {
      ethnoDataset = nextEthno;
      refreshEthnoCatalog();
    },
    setOpen,
    setTab,
    get isOpen() {
      return isOpen;
    },
  };
}
