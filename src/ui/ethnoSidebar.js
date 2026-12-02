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

export function createEthnoSidebar({
  onMapModeChange,
  onLayerChange,
  onFilterChange,
  onSelectSearchGroup,
  onClearInspector,
}) {
  const ethnoBtn = document.querySelector('#mode-ethnicity');
  const terrainBtn = document.querySelector('#mode-terrain');
  const railSepEl = document.querySelector('#map-rail .rail-sep');
  const drawerToggleBtn = document.querySelector('#toggle-ethno-drawer');
  const drawerEl = document.querySelector('#ethno-drawer');
  const drawerCloseBtn = document.querySelector('#ethno-drawer-close');
  const summaryEl = document.querySelector('#ethno-summary');
  const layerListEl = document.querySelector('#ethno-layer-list');
  const loadingBannerEl = document.querySelector('#ethno-loading');
  const searchInput = document.querySelector('#ethno-search');
  const searchClearBtn = document.querySelector('#ethno-search-clear');
  const searchResultsEl = document.querySelector('#ethno-search-results');
  const activeFilterBar = document.querySelector('#ethno-active-filter');
  const activeFilterLabel = document.querySelector('#ethno-active-filter-label');
  const activeFilterClear = document.querySelector('#ethno-active-filter-clear');
  const inspectorEl = document.querySelector('#ethno-inspector');
  const inspectorHeadEl = document.querySelector('#ethno-inspector-head');
  const inspectorListEl = document.querySelector('#ethno-inspector-list');
  const inspectorClearBtn = document.querySelector('#ethno-inspector-clear');
  const legendTitleEl = document.querySelector('#ethno-legend-title');
  const legendListEl = document.querySelector('#ethno-legend-list');

  let currentMode = 'ethnicity';
  let drawerOpen = true;
  let activeLayerId = 'imb2026';
  let currentDataset = null;
  let currentFilter = { familyIdx: -1, groupId: 0 };

  // Render static dataset layer switcher buttons
  layerListEl.innerHTML = ETHNO_LAYER_SPECS.map(spec => `
    <button
      type="button"
      class="ethno-layer-btn"
      data-layer-id="${spec.id}"
      aria-pressed="${spec.id === activeLayerId}"
    >
      <span class="ethno-layer-title">${escapeHtml(spec.label)}</span>
      <span class="ethno-layer-meta">${escapeHtml(spec.subtitle)}</span>
    </button>
  `).join('');

  layerListEl.addEventListener('click', e => {
    const btn = e.target.closest('button[data-layer-id]');
    if (!btn) return;
    const nextId = btn.dataset.layerId;
    if (nextId && nextId !== activeLayerId) {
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

  drawerToggleBtn.addEventListener('click', () => setDrawerOpen(!drawerOpen));
  drawerCloseBtn.addEventListener('click', () => setDrawerOpen(false));

  function renderSearchResults() {
    const q = searchInput.value.trim();
    searchClearBtn.hidden = q.length === 0;
    if (!q || !currentDataset) {
      searchResultsEl.hidden = true;
      searchResultsEl.innerHTML = '';
      return;
    }
    const hits = searchEthnoGroups(currentDataset, q, 18);
    searchResultsEl.hidden = false;
    if (hits.length === 0) {
      searchResultsEl.innerHTML = '<div class="ethno-empty">No matching groups in this layer.</div>';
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
  }

  searchInput.addEventListener('input', renderSearchResults);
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
    searchResultsEl.hidden = true;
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
    drawerEl.hidden = !shouldShow;
    drawerToggleBtn.setAttribute('aria-expanded', String(shouldShow));
    drawerToggleBtn.title = shouldShow ? 'Collapse ethno panel' : 'Expand ethno panel';
    drawerToggleBtn.classList.toggle('active', shouldShow);
  }

  function setMapMode(mode) {
    currentMode = mode;
    const isEthno = mode === 'ethnicity';
    ethnoBtn.classList.toggle('active', isEthno);
    ethnoBtn.setAttribute('aria-pressed', String(isEthno));
    terrainBtn.classList.toggle('active', !isEthno);
    terrainBtn.setAttribute('aria-pressed', String(!isEthno));
    drawerToggleBtn.hidden = !isEthno;
    if (railSepEl) railSepEl.hidden = !isEthno;
    document.body.dataset.mapMode = mode;
    if (isEthno) {
      setDrawerOpen(drawerOpen);
    } else {
      drawerEl.hidden = true;
    }
  }

  function setActiveLayer(layerId, dataset) {
    activeLayerId = layerId;
    currentDataset = dataset;
    for (const btn of layerListEl.querySelectorAll('button[data-layer-id]')) {
      const active = btn.dataset.layerId === layerId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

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
    renderSearchResults();
  }

  function setLoading(isLoading, message = 'Loading dataset…') {
    loadingBannerEl.hidden = !isLoading;
    if (isLoading) loadingBannerEl.textContent = message;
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
    activeFilterBar.hidden = !hasFilter;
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
    renderLegend();
  }

  function setInspectedCell(info) {
    if (!info || !info.groups || info.groups.length === 0) {
      inspectorEl.hidden = true;
      inspectorListEl.innerHTML = '';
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
    inspectorEl.hidden = false;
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
