/**
 * Left Map-Type Sidebar Rail (Ethnicity, Terrain, Genome) + Collapsible Ethno-Map Drawer
 * with dataset layer switcher and multi-group coordinate Location Inspector.
 */
import {
  ETHNO_LAYER_SPECS,
  formatPopulation,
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
  onViewInGenome,
  onGenomeDrawerToggle,
  onLanguagesDrawerToggle,
}) {
  const ethnoBtn = document.querySelector('#mode-ethnicity');
  const terrainBtn = document.querySelector('#mode-terrain');
  const genomeBtn = document.querySelector('#mode-genome');
  const languagesBtn = document.querySelector('#mode-languages');
  const railIndicator = document.querySelector('#rail-indicator');
  const railDrawerSlot = document.querySelector('#rail-drawer-slot');
  const drawerToggleBtn = document.querySelector('#toggle-ethno-drawer');
  const drawerEl = document.querySelector('#ethno-drawer');
  const drawerCloseBtn = document.querySelector('#ethno-drawer-close');
  const summaryEl = document.querySelector('#ethno-summary');
  const layerListEl = document.querySelector('#ethno-layer-list');
  const loadingWrapEl = document.querySelector('#ethno-loading-wrap');
  const loadingBannerEl = document.querySelector('#ethno-loading');
  const inspectorWrapEl = document.querySelector('#ethno-inspector-wrap');
  const inspectorHeadEl = document.querySelector('#ethno-inspector-head');
  const inspectorListEl = document.querySelector('#ethno-inspector-list');
  const inspectorGenomeLinkEl = document.querySelector('#ethno-genome-link');
  const inspectorClearBtn = document.querySelector('#ethno-inspector-clear');

  let currentMode = 'ethnicity';
  let drawerOpen = true;
  let genomeDrawerOpen = true;
  let languagesDrawerOpen = true;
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
      if (currentMode === 'genome') {
        setGenomeDrawerOpen(!genomeDrawerOpen);
      } else {
        onMapModeChange('genome');
      }
    });
  }

  if (languagesBtn) {
    languagesBtn.addEventListener('click', () => {
      if (currentMode === 'languages') {
        setLanguagesDrawerOpen(!languagesDrawerOpen);
      } else {
        onMapModeChange('languages');
      }
    });
  }

  drawerToggleBtn.addEventListener('click', () => {
    if (currentMode === 'genome') setGenomeDrawerOpen(!genomeDrawerOpen);
    else if (currentMode === 'languages') setLanguagesDrawerOpen(!languagesDrawerOpen);
    else setDrawerOpen(!drawerOpen);
  });
  drawerCloseBtn.addEventListener('click', () => setDrawerOpen(false));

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

  if (inspectorGenomeLinkEl) {
    inspectorGenomeLinkEl.addEventListener('click', e => {
      const btn = e.target.closest('button[data-genome-pop-idx]');
      if (!btn) return;
      const idx = Number(btn.dataset.genomePopIdx);
      if (Number.isInteger(idx) && onViewInGenome) onViewInGenome(idx);
    });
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
    if (currentMode === 'ethnicity') {
      syncDrawerToggleBtn(shouldShow, 'ethno');
    }
    if (shouldShow) {
      requestAnimationFrame(() => updateLayerIndicator());
    }
  }

  function setGenomeDrawerOpen(open) {
    genomeDrawerOpen = !!open;
    const shouldShow = currentMode === 'genome' && genomeDrawerOpen;
    if (currentMode === 'genome') {
      syncDrawerToggleBtn(shouldShow, 'genome');
    }
    if (onGenomeDrawerToggle) onGenomeDrawerToggle(shouldShow);
  }

  function setLanguagesDrawerOpen(open) {
    languagesDrawerOpen = !!open;
    const shouldShow = currentMode === 'languages' && languagesDrawerOpen;
    if (currentMode === 'languages') {
      syncDrawerToggleBtn(shouldShow, 'languages');
    }
    if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(shouldShow);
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
    setOpenState(railDrawerSlot, isEthno || isGenome || isLanguages);
    document.body.dataset.mapMode = mode;
    updateRailIndicator();
    if (isEthno) {
      setDrawerOpen(drawerOpen);
      if (onGenomeDrawerToggle) onGenomeDrawerToggle(false);
      if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(false);
    } else if (isGenome) {
      setOpenState(drawerEl, false);
      setGenomeDrawerOpen(genomeDrawerOpen);
      if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(false);
    } else if (isLanguages) {
      setOpenState(drawerEl, false);
      if (onGenomeDrawerToggle) onGenomeDrawerToggle(false);
      setLanguagesDrawerOpen(languagesDrawerOpen);
    } else {
      setOpenState(drawerEl, false);
      if (onGenomeDrawerToggle) onGenomeDrawerToggle(false);
      if (onLanguagesDrawerToggle) onLanguagesDrawerToggle(false);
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
    if (layerChanged) {
      replayAnim(summaryEl, 'is-updating');
    }
  }

  function setLoading(isLoading, message = 'Loading dataset…') {
    if (isLoading) loadingBannerEl.textContent = message;
    setOpenState(loadingWrapEl, !!isLoading);
  }

  function setFilter(filter) {
    currentFilter = filter || { familyIdx: -1, groupId: 0 };
    for (const card of inspectorListEl.querySelectorAll('button[data-focus-gid]')) {
      card.classList.toggle('active', Number(card.dataset.focusGid) === currentFilter.groupId);
    }
  }

  function setInspectedCell(info) {
    if (!info || !info.groups || info.groups.length === 0) {
      setOpenState(inspectorWrapEl, false);
      if (inspectorGenomeLinkEl) inspectorGenomeLinkEl.hidden = true;
      return;
    }
    const { countryName, elevation, groups, nearestGenome } = info;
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
          title="Focus map on ${escapeHtml(g.name)}"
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

    if (inspectorGenomeLinkEl) {
      if (nearestGenome && nearestGenome.pop) {
        const { pop, idx, km } = nearestGenome;
        const distStr = km < 100 ? `${Math.round(km)} km` : `${Math.round(km / 10) * 10} km`;
        inspectorGenomeLinkEl.innerHTML = `
          <button type="button" class="ethno-genome-link-btn" data-genome-pop-idx="${idx}" title="Inspect ${escapeHtml(pop.fullName)} in Genome Atlas">
            <span class="ethno-swatch" style="--sw:${pop.color}"></span>
            <span class="ethno-genome-link-text">
              <span class="ethno-genome-link-title">Nearest genome: ${escapeHtml(pop.fullName)}</span>
              <span class="ethno-genome-link-meta">${escapeHtml(pop.id)} · ${distStr} away · View in Genome →</span>
            </span>
          </button>
        `;
        inspectorGenomeLinkEl.hidden = false;
      } else {
        inspectorGenomeLinkEl.hidden = true;
      }
    }
    setOpenState(inspectorWrapEl, true);
  }

  return {
    setMapMode,
    setDrawerOpen,
    setGenomeDrawerOpen,
    setLanguagesDrawerOpen,
    setActiveLayer,
    setLoading,
    setFilter,
    setInspectedCell,
  };
}
