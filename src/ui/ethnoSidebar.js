/**
 * Left Map-Type Sidebar Rail (Ethnicity, Terrain, Genome) + Collapsible Ethno-Map Drawer
 * with dataset layer switcher and multi-group coordinate Location Inspector.
 */
import {
  ETHNO_LAYER_SPECS,
  formatPopulation,
  getSortedFamilies,
  hydrateGroup,
  searchEthnoGroups,
} from '../ethno/ethnoLogic.js';
import { resolveUmbrellaGuideForGroup } from '../ethno/ethnoKnowledgeService.js';

const fmtElev = e => (e >= 255 ? '8,000+ m' : `${(e * 32).toLocaleString()} m`);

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

function replayAnim(el, className) {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

export function createEthnoSidebar({
  inspectorPanel,
  onMapModeChange,
  onLayerChange,
  onFilterChange,
  onSelectSearchGroup,
  onOpenEthnoGuide,
  onTerrainDrawerToggle,
  onGenomeDrawerToggle,
  onLanguagesDrawerToggle,
  onKnowledgeToggle,
}) {
  const ethnoBtn = document.querySelector('#mode-ethnicity');
  const terrainBtn = document.querySelector('#mode-terrain');
  const genomeBtn = document.querySelector('#mode-genome');
  const languagesBtn = document.querySelector('#mode-languages');
  const knowledgeBtn = document.querySelector('#mode-knowledge');
  const railIndicator = document.querySelector('#rail-indicator');
  const railDrawerSlot = document.querySelector('#rail-drawer-slot');
  const drawerToggleBtn = document.querySelector('#toggle-ethno-drawer');
  const drawerEl = document.querySelector('#ethno-drawer');
  const drawerCloseBtn = document.querySelector('#ethno-drawer-close');
  const summaryEl = document.querySelector('#ethno-summary');
  const layerListEl = document.querySelector('#ethno-layer-list');
  const loadingWrapEl = document.querySelector('#ethno-loading-wrap');
  const loadingBannerEl = document.querySelector('#ethno-loading');
  const searchSectionEl = document.querySelector('.ethno-search-section');
  const searchInput = document.querySelector('#ethno-search');
  const searchClearBtn = document.querySelector('#ethno-search-clear');
  const searchResultsEl = document.querySelector('#ethno-search-results');
  const filterWrapEl = document.querySelector('#ethno-active-filter-wrap');
  const filterLabelEl = document.querySelector('#ethno-active-filter-label');
  const filterClearBtn = document.querySelector('#ethno-active-filter-clear');
  const legendHeadingEl = document.querySelector('#ethno-legend-heading');
  const legendListEl = document.querySelector('#ethno-legend-list');
  const inspectorHeadEl = document.querySelector('#ethno-inspector-head');
  const inspectorListEl = document.querySelector('#ethno-inspector-list');

  let currentMode = 'ethnicity';
  let knowledgeActive = false;
  let drawerOpen = true;
  let terrainDrawerOpen = true;
  let genomeDrawerOpen = true;
  let languagesDrawerOpen = true;
  let activeLayerId = 'imb2026';
  let renderedLayerId = '';
  let currentDataset = null;
  let currentFilter = { familyIdx: -1, groupId: 0, groupIds: null };

  // Render gliding highlight indicator + dataset layer switcher buttons
  layerListEl.innerHTML = `<span class="ethno-layer-indicator" aria-hidden="true"></span>${ETHNO_LAYER_SPECS.map(spec => `
    <button
      type="button"
      class="ethno-layer-btn${spec.id === activeLayerId ? ' active' : ''}"
      data-layer-id="${spec.id}"
      aria-pressed="${spec.id === activeLayerId}"
    >
      <span class="ethno-layer-title">${escapeHtml(spec.label)}</span>
      <span class="ethno-layer-meta">${escapeHtml(spec.subtitle)}</span>
    </button>
  `).join('')}`;

  const layerIndicatorEl = layerListEl.querySelector('.ethno-layer-indicator');

  function updateRailIndicator() {
    if (!railIndicator) return;
    const targetBtn =
      currentMode === 'ethnicity' ? ethnoBtn :
      currentMode === 'genome' ? genomeBtn :
      currentMode === 'languages' ? languagesBtn :
      terrainBtn;
    if (!targetBtn) return;
    const y = Math.max(0, targetBtn.offsetTop - 6);
    railIndicator.style.setProperty('--rail-y', `${y}px`);
  }

  function updateLayerIndicator(layerId = activeLayerId) {
    if (!layerIndicatorEl) return;
    const btn = layerListEl.querySelector(`button[data-layer-id="${layerId}"]`);
    if (!btn || btn.offsetHeight === 0) return;
    layerIndicatorEl.style.setProperty('--layer-y', `${btn.offsetTop}px`);
    layerIndicatorEl.style.setProperty('--layer-h', `${btn.offsetHeight}px`);
    layerIndicatorEl.classList.add('is-ready');
  }

  function highlightLayerButton(layerId) {
    for (const btn of layerListEl.querySelectorAll('button[data-layer-id]')) {
      const active = btn.dataset.layerId === layerId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    updateLayerIndicator(layerId);
  }

  // Keep gliding indicators pixel-aligned after fonts load or viewport resizes
  requestAnimationFrame(() => {
    updateRailIndicator();
    updateLayerIndicator();
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      updateRailIndicator();
      updateLayerIndicator();
    });
  }
  addEventListener('resize', () => {
    updateRailIndicator();
    updateLayerIndicator();
  });

  layerListEl.addEventListener('click', e => {
    const btn = e.target.closest('button[data-layer-id]');
    if (!btn) return;
    const nextId = btn.dataset.layerId;
    if (nextId && nextId !== activeLayerId) {
      activeLayerId = nextId;
      highlightLayerButton(nextId);
      onLayerChange(nextId);
    }
  });

  ethnoBtn.addEventListener('click', () => {
    if (knowledgeActive && onKnowledgeToggle) {
      onKnowledgeToggle(false);
      if (currentMode !== 'ethnicity') onMapModeChange('ethnicity');
      return;
    }
    if (currentMode === 'ethnicity') {
      setDrawerOpen(!drawerOpen);
    } else {
      onMapModeChange('ethnicity');
    }
  });

  terrainBtn.addEventListener('click', () => {
    if (knowledgeActive && onKnowledgeToggle) {
      onKnowledgeToggle(false);
      if (currentMode !== 'terrain') onMapModeChange('terrain');
      return;
    }
    if (currentMode === 'terrain') {
      setTerrainDrawerOpen(!terrainDrawerOpen);
    } else {
      onMapModeChange('terrain');
    }
  });

  if (genomeBtn) {
    genomeBtn.addEventListener('click', () => {
      if (knowledgeActive && onKnowledgeToggle) {
        onKnowledgeToggle(false);
        if (currentMode !== 'genome') onMapModeChange('genome');
        return;
      }
      if (currentMode === 'genome') {
        setGenomeDrawerOpen(!genomeDrawerOpen);
      } else {
        onMapModeChange('genome');
      }
    });
  }

  if (languagesBtn) {
    languagesBtn.addEventListener('click', () => {
      if (knowledgeActive && onKnowledgeToggle) {
        onKnowledgeToggle(false);
        if (currentMode !== 'languages') onMapModeChange('languages');
        return;
      }
      if (currentMode === 'languages') {
        setLanguagesDrawerOpen(!languagesDrawerOpen);
      } else {
        onMapModeChange('languages');
      }
    });
  }

  if (knowledgeBtn) {
    knowledgeBtn.addEventListener('click', () => {
      if (onKnowledgeToggle) onKnowledgeToggle(!knowledgeActive);
    });
  }

  drawerToggleBtn.addEventListener('click', () => {
    if (currentMode === 'terrain') setTerrainDrawerOpen(!terrainDrawerOpen);
    else if (currentMode === 'genome') setGenomeDrawerOpen(!genomeDrawerOpen);
    else if (currentMode === 'languages') setLanguagesDrawerOpen(!languagesDrawerOpen);
    else setDrawerOpen(!drawerOpen);
  });
  drawerCloseBtn.addEventListener('click', () => setDrawerOpen(false));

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

    if (!hasQuery || !currentDataset) {
      setSearchResultsOpen(false);
      return;
    }

    const qLow = q.toLowerCase();
    const famUnit = currentDataset.meta?.isPolitical
      ? 'Pattern'
      : currentDataset.meta?.isIndigenous
        ? 'Region'
        : 'Family';
    const familyHits = getSortedFamilies(currentDataset)
      .filter(f => f.name.toLowerCase().includes(qLow))
      .slice(0, 4);
    const groupHits = searchEthnoGroups(currentDataset, q, 18);

    if (familyHits.length === 0 && groupHits.length === 0) {
      searchResultsEl.innerHTML = '<div class="ethno-empty">No matching groups or families in this layer.</div>';
      setSearchResultsOpen(true);
      return;
    }

    const famHtml = familyHits.map(fam => {
      const count = fam.groups || 0;
      const unit = currentDataset.meta?.isIndigenous
        ? (count === 1 ? 'territory' : 'territories')
        : (count === 1 ? 'group' : 'groups');
      return `
        <button type="button" class="ethno-result-item" data-search-family="${fam.idx}">
          <span class="ethno-swatch" style="--sw:${fam.color}"></span>
          <span class="ethno-result-text">
            <span class="ethno-result-name">${escapeHtml(fam.name)}</span>
            <span class="ethno-result-meta">${famUnit} · ${count.toLocaleString()} ${unit}</span>
          </span>
        </button>
      `;
    }).join('');

    const groupHtml = groupHits.map(g => {
      const meta = [g.familyName];
      if (g.macroarea) meta.push(g.macroarea);
      if (g.population > 0) meta.push(formatPopulation(g.population, true));
      return `
        <button type="button" class="ethno-result-item" data-search-gid="${g.id}">
          <span class="ethno-swatch" style="--sw:${g.color}"></span>
          <span class="ethno-result-text">
            <span class="ethno-result-name">${escapeHtml(g.name)}</span>
            <span class="ethno-result-meta">${escapeHtml(meta.join(' · '))}</span>
          </span>
        </button>
      `;
    }).join('');

    searchResultsEl.innerHTML = `${famHtml}${groupHtml}`;
    setSearchResultsOpen(true);
  }

  function applySearchHit(btn) {
    if (!btn) return;
    setSearchResultsOpen(false);
    if (btn.dataset.searchFamily !== undefined) {
      const famIdx = Number(btn.dataset.searchFamily);
      if (Number.isInteger(famIdx)) {
        onFilterChange({ familyIdx: famIdx, groupId: 0, groupIds: null });
      }
      return;
    }
    const gid = Number(btn.dataset.searchGid);
    if (gid > 0) {
      onSelectSearchGroup(gid);
    }
  }

  if (searchInput) {
    searchInput.addEventListener('input', renderSearchResults);
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim().length > 0 && currentDataset) renderSearchResults();
    });
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const firstBtn = searchResultsEl?.querySelector('button.ethno-result-item');
        if (firstBtn) {
          e.preventDefault();
          applySearchHit(firstBtn);
        }
      } else if (e.key === 'Escape') {
        if (searchResultsEl?.classList.contains('is-open')) {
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
      if (searchInput) searchInput.value = '';
      renderSearchResults();
      searchInput?.focus();
    });
  }

  if (searchResultsEl) {
    searchResultsEl.addEventListener('click', e => {
      const btn = e.target.closest('button.ethno-result-item');
      if (btn) applySearchHit(btn);
    });
  }

  if (filterClearBtn) {
    filterClearBtn.addEventListener('click', () => {
      onFilterChange({ familyIdx: -1, groupId: 0, groupIds: null });
    });
  }

  if (legendListEl) {
    legendListEl.addEventListener('click', e => {
      const btn = e.target.closest('button[data-family-idx]');
      if (!btn) return;
      const famIdx = Number(btn.dataset.familyIdx);
      if (!Number.isInteger(famIdx)) return;
      const next = currentFilter.familyIdx === famIdx ? -1 : famIdx;
      onFilterChange({ familyIdx: next, groupId: 0, groupIds: null });
    });
  }

  function renderFilterBar() {
    if (!filterWrapEl || !filterLabelEl) return;
    let label = '';
    if (currentFilter.familyIdx >= 0 && currentDataset) {
      const fam = currentDataset.families[currentFilter.familyIdx];
      const prefix = currentDataset.meta?.isPolitical
        ? 'Pattern'
        : currentDataset.meta?.isIndigenous
          ? 'Region'
          : 'Family';
      label = fam ? `${prefix}: ${fam.name}` : 'Filtered';
    } else if (currentFilter.groupIds && currentFilter.groupIds.size > 0) {
      const n = currentFilter.groupIds.size;
      label = `Filtered · ${n} mapped ${n === 1 ? 'group' : 'groups'}`;
    } else if (currentFilter.groupId > 0 && currentDataset) {
      const g = hydrateGroup(currentFilter.groupId, currentDataset);
      label = g ? g.name : 'Filtered';
    }
    if (label) {
      filterLabelEl.textContent = label;
    }
    setOpenState(filterWrapEl, !!label);
  }

  function renderLegend(animate = false) {
    if (!legendListEl || !currentDataset) return;
    const m = currentDataset.meta || {};
    if (legendHeadingEl) {
      legendHeadingEl.textContent = m.isPolitical
        ? 'Power Status Patterns'
        : m.isIndigenous
          ? 'Indigenous Regions'
          : 'Language Families';
    }
    const families = getSortedFamilies(currentDataset);
    legendListEl.innerHTML = families.map(fam => {
      const active = currentFilter.familyIdx === fam.idx;
      const count = fam.groups || 0;
      const unit = m.isIndigenous
        ? (count === 1 ? 'territory' : 'territories')
        : (count === 1 ? 'group' : 'groups');
      return `
        <button
          type="button"
          class="ethno-legend-row${active ? ' active' : ''}"
          data-family-idx="${fam.idx}"
          aria-pressed="${active}"
          title="${escapeHtml(`${fam.name} — ${count.toLocaleString()} ${unit}`)}"
        >
          <span class="ethno-swatch" style="--sw:${fam.color}"></span>
          <span class="ethno-legend-name">${escapeHtml(fam.name)}</span>
          <span class="ethno-legend-count">${count.toLocaleString()}</span>
        </button>
      `;
    }).join('');
    if (animate) replayAnim(legendListEl, 'is-swapping');
  }

  inspectorListEl.addEventListener('click', e => {
    const guideBtn = e.target.closest('button[data-open-ethno-gid]');
    if (guideBtn) {
      const gid = Number(guideBtn.dataset.openEthnoGid);
      if (gid > 0 && onOpenEthnoGuide) onOpenEthnoGuide(gid);
      return;
    }
    const btn = e.target.closest('button[data-focus-gid]');
    if (!btn) return;
    const gid = Number(btn.dataset.focusGid);
    if (!gid) return;
    if (currentFilter.groupId === gid) {
      onFilterChange({ familyIdx: -1, groupId: 0, groupIds: null });
    } else {
      onSelectSearchGroup(gid);
    }
  });

  function syncBodyDrawerClass() {
    const anyOpen =
      (currentMode === 'ethnicity' && drawerOpen) ||
      (currentMode === 'terrain' && terrainDrawerOpen) ||
      (currentMode === 'genome' && genomeDrawerOpen) ||
      (currentMode === 'languages' && languagesDrawerOpen);
    document.body.classList.toggle('drawer-open', anyOpen);
  }

  function syncDrawerToggleBtn(isOpen, label) {
    drawerToggleBtn.setAttribute('aria-expanded', String(isOpen));
    drawerToggleBtn.title = isOpen ? `Collapse ${label} panel` : `Expand ${label} panel`;
    drawerToggleBtn.classList.toggle('active', isOpen);
  }

  function setDrawerOpen(open) {
    drawerOpen = !!open;
    const shouldShow = currentMode === 'ethnicity' && drawerOpen;
    setOpenState(drawerEl, shouldShow);
    if (!shouldShow) setSearchResultsOpen(false);
    if (currentMode === 'ethnicity') {
      syncDrawerToggleBtn(shouldShow, 'ethno');
    }
    syncBodyDrawerClass();
    if (shouldShow) {
      requestAnimationFrame(() => updateLayerIndicator());
    }
  }

  function setTerrainDrawerOpen(open) {
    terrainDrawerOpen = !!open;
    const shouldShow = currentMode === 'terrain' && terrainDrawerOpen;
    if (currentMode === 'terrain') {
      syncDrawerToggleBtn(shouldShow, 'terrain');
    }
    if (onTerrainDrawerToggle) onTerrainDrawerToggle(shouldShow);
    syncBodyDrawerClass();
  }

  function setGenomeDrawerOpen(open) {
    genomeDrawerOpen = !!open;
    const shouldShow = currentMode === 'genome' && genomeDrawerOpen;
    if (currentMode === 'genome') {
      syncDrawerToggleBtn(shouldShow, 'genome');
    }
    if (onGenomeDrawerToggle) onGenomeDrawerToggle(shouldShow);
    syncBodyDrawerClass();
  }

  function setLanguagesDrawerOpen(open) {
    languagesDrawerOpen = !!open;
    const shouldShow = currentMode === 'languages' && languagesDrawerOpen;
    if (currentMode === 'languages') {
      syncDrawerToggleBtn(shouldShow, 'languages');
    }
    if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(shouldShow);
    syncBodyDrawerClass();
  }

  function setMapMode(mode) {
    currentMode = mode;
    const isEthno = mode === 'ethnicity';
    const isTerrain = mode === 'terrain';
    const isGenome = mode === 'genome';
    const isLanguages = mode === 'languages';
    ethnoBtn.classList.toggle('active', isEthno);
    ethnoBtn.setAttribute('aria-pressed', String(isEthno));
    terrainBtn.classList.toggle('active', isTerrain);
    terrainBtn.setAttribute('aria-pressed', String(isTerrain));
    if (genomeBtn) {
      genomeBtn.classList.toggle('active', isGenome);
      genomeBtn.setAttribute('aria-pressed', String(isGenome));
    }
    if (languagesBtn) {
      languagesBtn.classList.toggle('active', isLanguages);
      languagesBtn.setAttribute('aria-pressed', String(isLanguages));
    }
    setOpenState(railDrawerSlot, isEthno || isTerrain || isGenome || isLanguages);
    document.body.dataset.mapMode = mode;
    updateRailIndicator();
    if (isEthno) {
      setDrawerOpen(drawerOpen);
      if (onTerrainDrawerToggle) onTerrainDrawerToggle(false);
      if (onGenomeDrawerToggle) onGenomeDrawerToggle(false);
      if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(false);
    } else if (isTerrain) {
      setOpenState(drawerEl, false);
      setTerrainDrawerOpen(terrainDrawerOpen);
      if (onGenomeDrawerToggle) onGenomeDrawerToggle(false);
      if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(false);
    } else if (isGenome) {
      setOpenState(drawerEl, false);
      if (onTerrainDrawerToggle) onTerrainDrawerToggle(false);
      setGenomeDrawerOpen(genomeDrawerOpen);
      if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(false);
    } else if (isLanguages) {
      setOpenState(drawerEl, false);
      if (onTerrainDrawerToggle) onTerrainDrawerToggle(false);
      if (onGenomeDrawerToggle) onGenomeDrawerToggle(false);
      setLanguagesDrawerOpen(languagesDrawerOpen);
    } else {
      setOpenState(drawerEl, false);
      if (onTerrainDrawerToggle) onTerrainDrawerToggle(false);
      if (onGenomeDrawerToggle) onGenomeDrawerToggle(false);
      if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(false);
    }
    syncBodyDrawerClass();
  }

  function setActiveLayer(layerId, dataset) {
    const layerChanged = renderedLayerId !== '' && renderedLayerId !== layerId;
    activeLayerId = layerId;
    renderedLayerId = layerId;
    currentDataset = dataset;
    highlightLayerButton(layerId);
    setSearchResultsOpen(false);
    if (layerChanged && searchInput && searchInput.value) {
      searchInput.value = '';
      if (searchClearBtn) {
        searchClearBtn.classList.remove('is-visible');
        searchClearBtn.tabIndex = -1;
        searchClearBtn.setAttribute('aria-hidden', 'true');
      }
    }

    if (!dataset) return;
    const m = dataset.meta;
    const groupUnit = m.isIndigenous ? 'territories' : 'groups';
    const famUnit = m.isPolitical ? 'patterns' : m.isIndigenous ? 'regions' : 'families';
    summaryEl.textContent = `${m.activeGroupCount.toLocaleString()} ${groupUnit} · ${m.familyCount.toLocaleString()} ${famUnit}`;
    if (searchInput) {
      searchInput.placeholder = m.isIndigenous
        ? 'Search Indigenous territory, region…'
        : m.isPolitical
          ? 'Search political group, country…'
          : 'Search ethnic group, family, region…';
    }
    if (layerChanged) {
      replayAnim(summaryEl, 'is-updating');
    }
    renderFilterBar();
    renderLegend(layerChanged);
  }

  function setLoading(isLoading, message = 'Loading dataset…') {
    if (isLoading) loadingBannerEl.textContent = message;
    setOpenState(loadingWrapEl, !!isLoading);
  }

  function setFilter(filter) {
    currentFilter = filter || { familyIdx: -1, groupId: 0, groupIds: null };
    renderFilterBar();
    if (legendListEl) {
      for (const row of legendListEl.querySelectorAll('button[data-family-idx]')) {
        const active = currentFilter.familyIdx === Number(row.dataset.familyIdx);
        row.classList.toggle('active', active);
        row.setAttribute('aria-pressed', String(active));
      }
    }
    for (const card of inspectorListEl.querySelectorAll('[data-card-gid]')) {
      const gid = Number(card.dataset.cardGid);
      const active = currentFilter.groupId === gid || Boolean(currentFilter.groupIds?.has(gid));
      card.classList.toggle('active', active);
    }
  }

  function setInspectedCell(info) {
    if (!info || !info.groups || info.groups.length === 0) {
      if (inspectorPanel) inspectorPanel.hide('ethnicity');
      return;
    }
    const { countryName, elevation, groups } = info;
    const isIndigenous = !!currentDataset?.meta?.isIndigenous;
    const unit = isIndigenous ? (groups.length === 1 ? 'territory' : 'overlapping territories') : (groups.length === 1 ? 'group' : 'overlapping groups');
    const countText = `${groups.length} ${unit}`;
    const elevText = typeof elevation === 'number' ? fmtElev(elevation) : '';
    const locMeta = [elevText, countText].filter(Boolean).join(' · ');
    inspectorHeadEl.textContent = locMeta;

    inspectorListEl.innerHTML = groups.map((g, idx) => {
      const meta = [];
      if (g.population > 0) meta.push(`Est. ${formatPopulation(g.population, false)} (2026)`);
      if (g.iso3) meta.push(`ISO ${g.iso3}`);
      if (g.code && !currentDataset?.meta?.isPolitical && !isIndigenous) meta.push(g.code);
      if (g.aesLabel) meta.push(g.aesLabel);
      const branchLine = g.detail && g.detail !== g.name ? g.detail : g.familyName;
      const isFocused = currentFilter.groupId === g.id || Boolean(currentFilter.groupIds?.has(g.id));
      const umbrella = resolveUmbrellaGuideForGroup(g);
      const guideTitle = umbrella ? `Open ${umbrella.name} guide` : `Open ${g.name} guide`;
      return `
        <div
          class="ethno-inspect-card lang-inspect-card${isFocused ? ' active' : ''}"
          style="--i:${Math.min(idx, 6)}"
          data-card-gid="${g.id}"
        >
          <button
            type="button"
            class="lang-inspect-main"
            data-focus-gid="${g.id}"
            title="Focus map on ${escapeHtml(g.name)}"
          >
            <div class="ethno-inspect-top">
              <span class="ethno-swatch" style="--sw:${g.color}"></span>
              <span class="ethno-inspect-name">${escapeHtml(g.name)}</span>
              ${idx === 0 && groups.length > 1 ? '<span class="ethno-inspect-rank">Primary</span>' : ''}
            </div>
            <div class="ethno-inspect-branch">${escapeHtml(branchLine)}</div>
            ${meta.length > 0 ? `<div class="ethno-inspect-meta">${escapeHtml(meta.join(' · '))}</div>` : ''}
            ${umbrella && umbrella.name !== g.name ? `<div class="ethno-umbrella-hint">Guide · ${escapeHtml(umbrella.name)}</div>` : ''}
          </button>
          <button
            type="button"
            class="lang-learn-btn"
            data-open-ethno-gid="${g.id}"
            aria-label="${escapeHtml(guideTitle)}"
            title="${escapeHtml(guideTitle)}"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M9 6l6 6-6 6"/>
            </svg>
          </button>
        </div>
      `;
    }).join('');

    if (inspectorPanel) {
      const layerTitle = currentDataset?.meta?.shortTitle || currentDataset?.meta?.title || 'Ethno-Map';
      inspectorPanel.showMode('ethnicity', {
        kicker: `${layerTitle} · Location`,
        title: countryName || groups[0].name,
        swatch: groups[0].color,
      });
    }
  }

  function setKnowledgeActive(open) {
    knowledgeActive = !!open;
    if (knowledgeBtn) {
      knowledgeBtn.classList.toggle('active', knowledgeActive);
      knowledgeBtn.setAttribute('aria-pressed', String(knowledgeActive));
    }
    if (!knowledgeActive) {
      requestAnimationFrame(() => updateRailIndicator());
    }
  }

  return {
    setMapMode,
    setKnowledgeActive,
    setDrawerOpen,
    setTerrainDrawerOpen,
    setGenomeDrawerOpen,
    setLanguagesDrawerOpen,
    setActiveLayer,
    setLoading,
    setFilter,
    setInspectedCell,
  };
}
