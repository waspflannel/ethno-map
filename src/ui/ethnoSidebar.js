/**
 * Left Map-Type Sidebar Rail (1st: Ethnicity, 2nd: Terrain) + Collapsible Ethno-Map Drawer
 * with dataset layer switcher, terrain compositing controls, search/filter, family legend,
 * multi-group coordinate overlap inspector, and data attribution footer.
 */
import {
  ETHNO_LAYER_SPECS,
  formatPopulation,
  getSortedFamilies,
  searchEthnoGroups,
} from '../ethno/ethnoLogic.js';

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
  onMapModeChange,
  onLayerChange,
  onFilterChange,
  onSelectSearchGroup,
  onClearInspector,
}) {
  const ethnoBtn = document.querySelector('#mode-ethnicity');
  const terrainBtn = document.querySelector('#mode-terrain');
  const genomeBtn = document.querySelector('#mode-genome');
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
  const activeFilterWrap = document.querySelector('#ethno-active-filter-wrap');
  const activeFilterLabel = document.querySelector('#ethno-active-filter-label');
  const activeFilterClear = document.querySelector('#ethno-active-filter-clear');
  const inspectorWrapEl = document.querySelector('#ethno-inspector-wrap');
  const inspectorHeadEl = document.querySelector('#ethno-inspector-head');
  const inspectorListEl = document.querySelector('#ethno-inspector-list');
  const inspectorClearBtn = document.querySelector('#ethno-inspector-clear');
  const legendTitleEl = document.querySelector('#ethno-legend-title');
  const legendListEl = document.querySelector('#ethno-legend-list');

  let currentMode = 'ethnicity';
  let drawerOpen = true;
  let activeLayerId = 'imb2026';
  let renderedLayerId = '';
  let currentDataset = null;
  let currentFilter = { familyIdx: -1, groupId: 0 };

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
    if (currentMode === 'ethnicity') {
      setDrawerOpen(!drawerOpen);
    } else {
      onMapModeChange('ethnicity');
    }
  });

  terrainBtn.addEventListener('click', () => {
    if (currentMode !== 'terrain') {
      onMapModeChange('terrain');
    }
  });

  if (genomeBtn) {
    genomeBtn.addEventListener('click', () => {
      if (currentMode !== 'genome') {
        onMapModeChange('genome');
      }
    });
  }

  drawerToggleBtn.addEventListener('click', () => setDrawerOpen(!drawerOpen));
  drawerCloseBtn.addEventListener('click', () => setDrawerOpen(false));

  function setSearchResultsOpen(open) {
    setOpenState(searchResultsEl, open);
  }

  function renderSearchResults() {
    const q = searchInput.value.trim();
    const hasQuery = q.length > 0;
    searchClearBtn.classList.toggle('is-visible', hasQuery);
    searchClearBtn.tabIndex = hasQuery ? 0 : -1;
    searchClearBtn.setAttribute('aria-hidden', String(!hasQuery));

    if (!hasQuery || !currentDataset) {
      setSearchResultsOpen(false);
      return;
    }
    const hits = searchEthnoGroups(currentDataset, q, 18);
    if (hits.length === 0) {
      searchResultsEl.innerHTML = '<div class="ethno-empty">No matching groups in this layer.</div>';
      setSearchResultsOpen(true);
      return;
    }
    searchResultsEl.innerHTML = hits.map(g => {
      const metaParts = [g.familyName];
      if (g.macroarea && g.macroarea !== g.familyName) metaParts.push(g.macroarea);
      if (g.population > 0) metaParts.push(formatPopulation(g.population, true));
      else if (g.iso3) metaParts.push(`ISO ${g.iso3}`);
      return `
        <button type="button" class="ethno-result-item" data-gid="${g.id}">
          <span class="ethno-swatch" style="--sw:${g.color}"></span>
          <span class="ethno-result-text">
            <span class="ethno-result-name">${escapeHtml(g.name)}</span>
            <span class="ethno-result-meta">${escapeHtml(metaParts.join(' · '))}</span>
          </span>
        </button>
      `;
    }).join('');
    setSearchResultsOpen(true);
  }

  searchInput.addEventListener('input', renderSearchResults);
  searchInput.addEventListener('focus', () => {
    if (searchInput.value.trim().length > 0 && currentDataset) {
      renderSearchResults();
    }
  });
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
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
  document.addEventListener('pointerdown', e => {
    if (searchSectionEl && !searchSectionEl.contains(e.target)) {
      setSearchResultsOpen(false);
    }
  });
  searchClearBtn.addEventListener('click', () => {
    searchInput.value = '';
    renderSearchResults();
    searchInput.focus();
  });

  searchResultsEl.addEventListener('click', e => {
    const btn = e.target.closest('button[data-gid]');
    if (!btn || !currentDataset) return;
    const gid = Number(btn.dataset.gid);
    if (!gid) return;
    setSearchResultsOpen(false);
    onSelectSearchGroup(gid);
  });

  activeFilterClear.addEventListener('click', () => {
    onFilterChange({ familyIdx: -1, groupId: 0 });
  });

  inspectorClearBtn.addEventListener('click', () => {
    onClearInspector();
  });

  inspectorListEl.addEventListener('click', e => {
    const btn = e.target.closest('button[data-focus-gid]');
    if (!btn) return;
    const gid = Number(btn.dataset.focusGid);
    if (!gid) return;
    if (currentFilter.groupId === gid) {
      onFilterChange({ familyIdx: -1, groupId: 0 });
    } else {
      onSelectSearchGroup(gid);
    }
  });

  legendListEl.addEventListener('click', e => {
    const btn = e.target.closest('button[data-family-idx]');
    if (!btn) return;
    const fIdx = Number(btn.dataset.familyIdx);
    if (currentFilter.familyIdx === fIdx && !currentFilter.groupId) {
      onFilterChange({ familyIdx: -1, groupId: 0 });
    } else {
      onFilterChange({ familyIdx: fIdx, groupId: 0 });
    }
  });

  function setDrawerOpen(open) {
    drawerOpen = !!open;
    const shouldShow = currentMode === 'ethnicity' && drawerOpen;
    setOpenState(drawerEl, shouldShow);
    drawerToggleBtn.setAttribute('aria-expanded', String(shouldShow));
    drawerToggleBtn.title = shouldShow ? 'Collapse ethno panel' : 'Expand ethno panel';
    drawerToggleBtn.classList.toggle('active', shouldShow);
    if (shouldShow) {
      requestAnimationFrame(() => updateLayerIndicator());
    }
  }

  function setMapMode(mode) {
    currentMode = mode;
    const isEthno = mode === 'ethnicity';
    const isTerrain = mode === 'terrain';
    const isGenome = mode === 'genome';
    ethnoBtn.classList.toggle('active', isEthno);
    ethnoBtn.setAttribute('aria-pressed', String(isEthno));
    terrainBtn.classList.toggle('active', isTerrain);
    terrainBtn.setAttribute('aria-pressed', String(isTerrain));
    if (genomeBtn) {
      genomeBtn.classList.toggle('active', isGenome);
      genomeBtn.setAttribute('aria-pressed', String(isGenome));
    }
    setOpenState(railDrawerSlot, isEthno);
    document.body.dataset.mapMode = mode;
    updateRailIndicator();
    if (isEthno) {
      setDrawerOpen(drawerOpen);
    } else {
      setOpenState(drawerEl, false);
      setSearchResultsOpen(false);
    }
  }

  function setActiveLayer(layerId, dataset) {
    const layerChanged = renderedLayerId !== '' && renderedLayerId !== layerId;
    activeLayerId = layerId;
    renderedLayerId = layerId;
    currentDataset = dataset;
    highlightLayerButton(layerId);

    if (!dataset) return;
    const m = dataset.meta;
    const groupUnit = m.isIndigenous ? 'territories' : 'groups';
    const famUnit = m.isPolitical ? 'patterns' : m.isIndigenous ? 'regions' : 'families';
    summaryEl.textContent = `${m.activeGroupCount.toLocaleString()} ${groupUnit} · ${m.familyCount.toLocaleString()} ${famUnit}`;
    legendTitleEl.textContent = m.isPolitical
      ? 'Settlement Patterns'
      : m.isIndigenous
        ? 'Regions (Native Land)'
        : 'Language Families · Glottolog v5.4';
    renderLegend();
    if (layerChanged) {
      replayAnim(summaryEl, 'is-updating');
      replayAnim(legendListEl, 'is-swapping');
    }
    if (searchInput.value.trim()) {
      renderSearchResults();
    }
  }

  function setLoading(isLoading, message = 'Loading dataset…') {
    if (isLoading) loadingBannerEl.textContent = message;
    setOpenState(loadingWrapEl, !!isLoading);
  }

  function renderLegend() {
    if (!currentDataset) {
      legendListEl.innerHTML = '';
      return;
    }
    const fams = getSortedFamilies(currentDataset);
    legendListEl.innerHTML = fams.map(f => {
      const active = currentFilter.familyIdx === f.idx && !currentFilter.groupId;
      return `
        <button
          type="button"
          class="ethno-legend-row${active ? ' active' : ''}"
          data-family-idx="${f.idx}"
          aria-pressed="${active}"
        >
          <span class="ethno-swatch" style="--sw:${f.color}"></span>
          <span class="ethno-legend-name">${escapeHtml(f.name)}</span>
          <span class="ethno-legend-count">${f.groups.toLocaleString()}</span>
        </button>
      `;
    }).join('');
  }

  function setFilter(filter) {
    currentFilter = filter || { familyIdx: -1, groupId: 0 };
    const hasFilter = currentFilter.familyIdx >= 0 || currentFilter.groupId > 0;
    if (hasFilter && currentDataset) {
      if (currentFilter.groupId > 0) {
        const g = currentDataset.groups[currentFilter.groupId - 1];
        activeFilterLabel.textContent = g ? `Group: ${g[0]}` : 'Filtered group';
      } else if (currentFilter.familyIdx >= 0) {
        const f = currentDataset.families[currentFilter.familyIdx];
        const prefix = currentDataset.meta?.isIndigenous ? 'Region' : 'Family';
        activeFilterLabel.textContent = f ? `${prefix}: ${f.name}` : 'Filtered group';
      }
    }
    setOpenState(activeFilterWrap, hasFilter);
    renderLegend();
  }

  function setInspectedCell(info) {
    if (!info || !info.groups || info.groups.length === 0) {
      setOpenState(inspectorWrapEl, false);
      return;
    }
    const { countryName, elevation, groups } = info;
    const isIndigenous = !!currentDataset?.meta?.isIndigenous;
    const unit = isIndigenous ? (groups.length === 1 ? 'territory' : 'overlapping territories') : (groups.length === 1 ? 'group' : 'overlapping groups');
    const countText = `${groups.length} ${unit}`;
    const elevText = typeof elevation === 'number' ? fmtElev(elevation) : '';
    const locMeta = [countryName, elevText, countText].filter(Boolean).join(' · ');
    inspectorHeadEl.textContent = locMeta;

    inspectorListEl.innerHTML = groups.map((g, idx) => {
      const meta = [];
      if (g.population > 0) meta.push(`Est. ${formatPopulation(g.population, false)} (2026)`);
      if (g.iso3) meta.push(`ISO ${g.iso3}`);
      if (g.code && !currentDataset?.meta?.isPolitical && !isIndigenous) meta.push(g.code);
      if (g.aesLabel) meta.push(g.aesLabel);
      const branchLine = g.detail && g.detail !== g.name ? g.detail : g.familyName;
      const isFocused = currentFilter.groupId === g.id;
      return `
        <button
          type="button"
          class="ethno-inspect-card${isFocused ? ' active' : ''}"
          style="--i:${Math.min(idx, 6)}"
          data-focus-gid="${g.id}"
          title="Filter map to ${escapeHtml(g.name)}"
        >
          <div class="ethno-inspect-top">
            <span class="ethno-swatch" style="--sw:${g.color}"></span>
            <span class="ethno-inspect-name">${escapeHtml(g.name)}</span>
            ${idx === 0 && groups.length > 1 ? '<span class="ethno-inspect-rank">Primary</span>' : ''}
          </div>
          <div class="ethno-inspect-branch">${escapeHtml(branchLine)}</div>
          ${meta.length > 0 ? `<div class="ethno-inspect-meta">${escapeHtml(meta.join(' · '))}</div>` : ''}
        </button>
      `;
    }).join('');
    setOpenState(inspectorWrapEl, true);
  }

  return {
    setMapMode,
    setDrawerOpen,
    setActiveLayer,
    setLoading,
    setFilter,
    setInspectedCell,
  };
}
