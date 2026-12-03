/**
 * Collapsible Genome Atlas Explorer Drawer (Modern + Ancient AADR v66.p1):
 *   - Searches the active Modern (304 populations) or Ancient (1,159 cohorts) dataset
 *     by name, country, site locality, date, or super-region/era
 *   - Selected Cohort Inspector with Country, Date (Ancient), Locality, Y-DNA & mtDNA
 *     haplogroups, top-5 genetic relatives (matching 3D arcs), and top-3 cross-time
 *     matches (Ancient ancestors <-> Modern populations)
 *   - Dynamic legend switching cleanly between 7 Modern Super-Regions & 5 Archaeological Eras
 */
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

function fmtLatLon(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(1)}° ${ns}, ${Math.abs(lon).toFixed(1)}° ${ew}`;
}

export function createGenomeSidebar({
  onSelectPopulation,
  onSelectCrossPopulation,
  onLocateOnMap,
  onFilterRegion,
  onClearSelection,
  onCloseDrawer,
}) {
  const drawerEl = document.querySelector('#genome-drawer');
  const closeBtn = document.querySelector('#genome-drawer-close');
  const summaryEl = document.querySelector('#genome-summary');
  const regionHeadingEl = document.querySelector('#genome-region-heading');
  const searchSectionEl = document.querySelector('.genome-search-section');
  const searchInput = document.querySelector('#genome-search');
  const searchClearBtn = document.querySelector('#genome-search-clear');
  const searchResultsEl = document.querySelector('#genome-search-results');
  const filterWrapEl = document.querySelector('#genome-active-filter-wrap');
  const filterLabelEl = document.querySelector('#genome-active-filter-label');
  const filterClearBtn = document.querySelector('#genome-active-filter-clear');
  const inspectorWrapEl = document.querySelector('#genome-inspector-wrap');
  const inspectorBodyEl = document.querySelector('#genome-inspector-body');
  const inspectorClearBtn = document.querySelector('#genome-inspector-clear');
  const regionListEl = document.querySelector('#genome-region-list');

  let genomeData = null;
  let eraMode = 'modern';
  let selectedPopIdx = -1;
  let filterRegIdx = -1;

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      if (onCloseDrawer) onCloseDrawer();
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

    if (!hasQuery || !genomeData) {
      setSearchResultsOpen(false);
      return;
    }

    const hits = genomeData.searchPopulations(q, eraMode, 20);
    if (hits.length === 0) {
      searchResultsEl.innerHTML = `<div class="ethno-empty">No matching ${eraMode === 'ancient' ? 'ancient cohorts' : 'populations'} or countries.</div>`;
      setSearchResultsOpen(true);
      return;
    }

    const layer = genomeData.getLayer(eraMode);
    searchResultsEl.innerHTML = hits.map(({ pop, idx }) => {
      const grp = layer.groups[pop.regionIdx];
      const metaParts = eraMode === 'ancient'
        ? [pop.countryName || grp?.short || '', pop.dateLabel, `n = ${pop.n}`].filter(Boolean)
        : [pop.countryName || grp?.short || '', pop.id !== pop.fullName ? pop.id : '', `n = ${pop.n}`].filter(Boolean);
      return `
        <button type="button" class="ethno-result-item" data-pop-idx="${idx}">
          <span class="ethno-swatch" style="--sw:${pop.color}"></span>
          <span class="ethno-result-text">
            <span class="ethno-result-name">${escapeHtml(pop.fullName)}</span>
            <span class="ethno-result-meta">${escapeHtml(metaParts.join(' · '))}</span>
          </span>
        </button>
      `;
    }).join('');
    setSearchResultsOpen(true);
  }

  if (searchInput) {
    searchInput.addEventListener('input', renderSearchResults);
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim().length > 0 && genomeData) renderSearchResults();
    });
    searchInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const firstBtn = searchResultsEl?.querySelector('button[data-pop-idx]');
        if (firstBtn) {
          e.preventDefault();
          const idx = Number(firstBtn.dataset.popIdx);
          if (Number.isInteger(idx)) {
            setSearchResultsOpen(false);
            if (onSelectPopulation) onSelectPopulation(idx);
          }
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
      const btn = e.target.closest('button[data-pop-idx]');
      if (!btn) return;
      const idx = Number(btn.dataset.popIdx);
      if (!Number.isInteger(idx)) return;
      setSearchResultsOpen(false);
      if (onSelectPopulation) onSelectPopulation(idx);
    });
  }

  if (filterClearBtn) {
    filterClearBtn.addEventListener('click', () => {
      if (onFilterRegion) onFilterRegion(-1);
    });
  }
  if (inspectorClearBtn) {
    inspectorClearBtn.addEventListener('click', () => {
      if (onClearSelection) onClearSelection();
    });
  }
  if (inspectorBodyEl) {
    inspectorBodyEl.addEventListener('click', e => {
      const locBtn = e.target.closest('button[data-locate-pop]');
      if (locBtn) {
        const idx = Number(locBtn.dataset.locatePop);
        if (Number.isInteger(idx) && onLocateOnMap) onLocateOnMap(idx);
        return;
      }
      const neighborBtn = e.target.closest('button[data-neighbor-pop]');
      if (neighborBtn) {
        const idx = Number(neighborBtn.dataset.neighborPop);
        if (Number.isInteger(idx) && onSelectPopulation) onSelectPopulation(idx);
        return;
      }
      const crossBtn = e.target.closest('button[data-cross-pop]');
      if (crossBtn) {
        const idx = Number(crossBtn.dataset.crossPop);
        const targetEra = crossBtn.dataset.crossEra;
        if (Number.isInteger(idx) && targetEra && onSelectCrossPopulation) {
          onSelectCrossPopulation(targetEra, idx);
        }
      }
    });
  }
  if (regionListEl) {
    regionListEl.addEventListener('click', e => {
      const btn = e.target.closest('button[data-region-idx]');
      if (!btn) return;
      const rIdx = Number(btn.dataset.regionIdx);
      if (!Number.isInteger(rIdx)) return;
      if (onFilterRegion) onFilterRegion(filterRegIdx === rIdx ? -1 : rIdx);
    });
  }

  function renderHeaderAndGroups() {
    if (!genomeData) return;
    const layer = genomeData.getLayer(eraMode);
    if (summaryEl) {
      const unit = eraMode === 'ancient' ? 'cohorts' : 'populations';
      summaryEl.textContent = `${layer.totalPopulations.toLocaleString()} ${unit} · ${layer.totalSamples.toLocaleString()} individuals`;
    }
    if (regionHeadingEl) {
      regionHeadingEl.textContent = layer.groupHeading;
    }
    if (searchInput) {
      searchInput.placeholder =
        eraMode === 'ancient'
          ? 'Search ancient site, era, country…'
          : 'Search modern population, country…';
    }
    if (regionListEl) {
      regionListEl.innerHTML = layer.groups.map(g => {
        const active = filterRegIdx === g.idx;
        return `
          <button
            type="button"
            class="ethno-legend-row${active ? ' active' : ''}"
            data-region-idx="${g.idx}"
            aria-pressed="${active}"
          >
            <span class="ethno-swatch" style="--sw:${g.color}"></span>
            <span class="ethno-legend-name">${escapeHtml(g.name)}</span>
            <span class="ethno-legend-count">${g.popCount.toLocaleString()}</span>
          </button>
        `;
      }).join('');
    }
  }

  function setData(genome) {
    genomeData = genome;
    if (!genome) return;
    renderHeaderAndGroups();
  }

  function setEraMode(nextEra) {
    eraMode = nextEra === 'ancient' ? 'ancient' : 'modern';
    selectedPopIdx = -1;
    filterRegIdx = -1;
    setOpenState(inspectorWrapEl, false);
    setOpenState(filterWrapEl, false);
    setSearchResultsOpen(false);
    if (searchInput && searchInput.value) {
      renderSearchResults();
    }
    renderHeaderAndGroups();
  }

  function setOpen(open) {
    setOpenState(drawerEl, !!open);
    if (!open) setSearchResultsOpen(false);
  }

  function setFilterRegion(regIdx) {
    filterRegIdx = Number.isInteger(regIdx) ? regIdx : -1;
    const layer = genomeData ? genomeData.getLayer(eraMode) : null;
    const active = filterRegIdx >= 0 && layer;
    if (active && filterLabelEl) {
      const g = layer.groups[filterRegIdx];
      const prefix = eraMode === 'ancient' ? 'Era' : 'Region';
      filterLabelEl.textContent = g ? `${prefix}: ${g.short}` : 'Filtered';
    }
    setOpenState(filterWrapEl, !!active);
    renderHeaderAndGroups();
  }

  function setSelectedPopulation(popIdx) {
    selectedPopIdx = Number.isInteger(popIdx) ? popIdx : -1;
    if (selectedPopIdx < 0 || !genomeData || !inspectorBodyEl) {
      setOpenState(inspectorWrapEl, false);
      return;
    }
    const layer = genomeData.getLayer(eraMode);
    const otherEra = eraMode === 'ancient' ? 'modern' : 'ancient';
    const otherLayer = genomeData.getLayer(otherEra);
    const pop = layer.populations[selectedPopIdx];
    if (!pop) {
      setOpenState(inspectorWrapEl, false);
      return;
    }

    const isAncient = eraMode === 'ancient';
    const grp = layer.groups[pop.regionIdx];
    const relatives = (pop.relatives || [])
      .map(r => ({ ...r, pop: layer.populations[r.idx] }))
      .filter(r => r.pop);
    const crossRels = (pop.crossRelatives || [])
      .map(r => ({ ...r, pop: otherLayer.populations[r.idx] }))
      .filter(r => r.pop);

    const metaParts = isAncient
      ? [grp ? grp.short : pop.region, `${pop.bp.toLocaleString()} BP`, `n = ${pop.n.toLocaleString()}`]
      : [pop.id !== pop.fullName ? pop.id : '', grp ? grp.short : pop.region, `n = ${pop.n.toLocaleString()}`].filter(Boolean);

    const hapParts = [];
    if (pop.y && pop.y.length) hapParts.push(`Y: ${pop.y.join(', ')}`);
    if (pop.mt && pop.mt.length) hapParts.push(`mt: ${pop.mt.join(', ')}`);

    inspectorBodyEl.innerHTML = `
      <div class="genome-pop-card">
        <div class="ethno-inspect-top">
          <span class="ethno-swatch" style="--sw:${pop.color}"></span>
          <span class="ethno-inspect-name">${escapeHtml(pop.fullName)}</span>
        </div>
        <div class="ethno-inspect-meta">${escapeHtml(metaParts.join(' · '))}</div>
        ${isAncient ? `
          <div class="genome-pop-coords">
            <span>Date</span>
            <b>${escapeHtml(pop.dateLabel)}</b>
          </div>
        ` : ''}
        ${pop.countryName ? `
          <div class="genome-pop-coords">
            <span>Country</span>
            <b>${escapeHtml(pop.countryName)}</b>
          </div>
        ` : ''}
        ${isAncient && pop.locality ? `
          <div class="genome-pop-coords genome-pop-locality">
            <span>Site</span>
            <b>${escapeHtml(pop.locality)}</b>
          </div>
        ` : ''}
        ${hapParts.length > 0 ? `
          <div class="genome-pop-coords">
            <span>Haplogroups</span>
            <b>${escapeHtml(hapParts.join(' · '))}</b>
          </div>
        ` : ''}
        <div class="genome-pop-coords">
          <span>Coordinates</span>
          <b>${escapeHtml(fmtLatLon(pop.lat, pop.lon))}</b>
        </div>
        ${pop.diaspora ? `<p class="genome-diaspora-note">Diaspora cohort sampled outside its ancestral genetic cluster — follow the arcs to its ancestral origin.</p>` : ''}
        <button type="button" class="genome-locate-btn" data-locate-pop="${selectedPopIdx}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 5.5L10.5 3.5L15 7L20 5V16.5L14 19L9.5 16L4 18.5V5.5Z"/>
            <path d="M10.5 3.5V16"/>
            <path d="M15 7V18.6"/>
          </svg>
          <span>Inspect Ethnic Groups Here</span>
        </button>
        ${relatives.length > 0 ? `
          <div class="genome-neighbors">
            <span class="genome-neighbors-label">${isAncient ? 'Closest ancient relatives (arcs)' : 'Closest modern relatives (arcs)'}</span>
            <div class="genome-neighbors-list">
              ${relatives.map(rel => {
                const sub = isAncient
                  ? [rel.pop.countryName, rel.pop.dateLabel].filter(Boolean).join(' · ')
                  : (rel.pop.countryName || rel.pop.id);
                return `
                  <button type="button" class="genome-neighbor-btn" data-neighbor-pop="${rel.idx}">
                    <span class="ethno-swatch" style="--sw:${rel.pop.color}"></span>
                    <span class="genome-neighbor-text">
                      <span class="genome-neighbor-name">${escapeHtml(rel.pop.fullName)}</span>
                      <span class="genome-neighbor-sub">${escapeHtml(sub)}</span>
                    </span>
                    <span class="genome-neighbor-affinity">${rel.affinity}%</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
        ${crossRels.length > 0 ? `
          <div class="genome-neighbors">
            <span class="genome-neighbors-label">${isAncient ? 'Closest modern populations' : 'Closest ancient cohorts'}</span>
            <div class="genome-neighbors-list">
              ${crossRels.map(rel => {
                const sub = otherEra === 'ancient'
                  ? [rel.pop.countryName, rel.pop.dateLabel].filter(Boolean).join(' · ')
                  : (rel.pop.countryName || rel.pop.id);
                return `
                  <button type="button" class="genome-neighbor-btn" data-cross-era="${otherEra}" data-cross-pop="${rel.idx}">
                    <span class="ethno-swatch" style="--sw:${rel.pop.color}"></span>
                    <span class="genome-neighbor-text">
                      <span class="genome-neighbor-name">${escapeHtml(rel.pop.fullName)}</span>
                      <span class="genome-neighbor-sub">${escapeHtml(sub)}</span>
                    </span>
                    <span class="genome-neighbor-affinity">${rel.affinity}%</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
    setOpenState(inspectorWrapEl, true);
  }

  return {
    setData,
    setEraMode,
    setOpen,
    setFilterRegion,
    setSelectedPopulation,
  };
}
