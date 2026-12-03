/**
 * Shared 3rd-column Selection Inspector Panel (#inspector-drawer) that slides out from the
 * active explorer drawer whenever a country, territory, or population cohort is clicked.
 *
 * Displays mode-specific content (Ethno, Languages, Genome, Terrain) to keep the second
 * explorer drawer clean and uncluttered.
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

const fmtElev = e => (e >= 255 ? '8,000+ m' : `${(e * 32).toLocaleString()} m`);

export function createInspectorPanel({ onClose }) {
  const panelEl = document.querySelector('#inspector-drawer');
  const closeBtn = document.querySelector('#inspector-drawer-close');
  const kickerEl = document.querySelector('#inspector-kicker');
  const titleEl = document.querySelector('#inspector-title');
  const swatchEl = document.querySelector('#inspector-title-swatch');

  const views = {
    ethnicity: document.querySelector('#inspector-view-ethno'),
    languages: document.querySelector('#inspector-view-languages'),
    genome: document.querySelector('#inspector-view-genome'),
    terrain: document.querySelector('#inspector-view-terrain'),
  };

  const terrainBodyEl = document.querySelector('#terrain-inspector-body');

  let activeMode = '';
  let isOpen = false;

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      if (onClose) onClose(activeMode);
    });
  }

  function showMode(mode, { kicker = '', title = '', swatch = '' } = {}) {
    activeMode = mode;
    isOpen = true;
    for (const [key, el] of Object.entries(views)) {
      if (el) el.hidden = key !== mode;
    }
    if (kickerEl) kickerEl.textContent = kicker;
    if (titleEl) titleEl.textContent = title;
    if (swatchEl) {
      if (swatch) {
        swatchEl.style.setProperty('--sw', swatch);
        swatchEl.hidden = false;
      } else {
        swatchEl.hidden = true;
      }
    }
    setOpenState(panelEl, true);
    document.body.classList.add('inspector-open');
  }

  function hide(modeFilter = '') {
    if (modeFilter && activeMode && activeMode !== modeFilter) return;
    isOpen = false;
    activeMode = '';
    setOpenState(panelEl, false);
    document.body.classList.remove('inspector-open');
  }

  function setTerrainSelection(info) {
    if (!info || !info.country) {
      hide('terrain');
      return;
    }
    const { country, countryColor, elevation, bandName, biomeName, biomeColor } = info;

    if (terrainBodyEl) {
      terrainBodyEl.innerHTML = `
        <div class="genome-pop-card">
          <div class="genome-pop-coords">
            <span>Land cover</span>
            <b class="terrain-inline-swatch"><span class="ethno-swatch" style="--sw:${biomeColor}"></span>${escapeHtml(biomeName)}</b>
          </div>
          <div class="genome-pop-coords">
            <span>Elevation</span>
            <b>${escapeHtml(fmtElev(elevation))}</b>
          </div>
          <div class="genome-pop-coords">
            <span>Relief zone</span>
            <b>${escapeHtml(bandName)}</b>
          </div>
        </div>
      `;
    }

    showMode('terrain', {
      kicker: 'Terrain · Country',
      title: country.name,
      swatch: countryColor,
    });
  }

  return {
    showMode,
    hide,
    setTerrainSelection,
    get isOpen() { return isOpen; },
    get activeMode() { return activeMode; },
  };
}
