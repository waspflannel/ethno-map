/**
 * Collapsible Terrain Mode Drawer (#terrain-drawer):
 *   - Compact land-cover color legend derived directly from worldConfig biomes (MODIS IGBP 2024)
 *   - Hypsometric elevation tint ramp derived from altitudeTintHex (Mapzen Terrarium DEM)
 *   - Concise terrain dataset provenance block
 */
import { biomes, altitudeTintHex } from '../config/worldConfig.js';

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

const TERRAIN_LEGEND_GROUPS = [
  {
    label: 'Forest',
    swatch: `linear-gradient(135deg, ${biomes[1].color}, ${biomes[2].color})`,
    detail: 'MODIS IGBP 1–5: Evergreen & deciduous needleleaf/broadleaf, mixed forest',
  },
  {
    label: 'Grass & Savanna',
    swatch: `linear-gradient(135deg, ${biomes[8].color}, ${biomes[10].color})`,
    detail: 'MODIS IGBP 8–10: Woody savanna, savanna, grassland',
  },
  {
    label: 'Cropland',
    swatch: `linear-gradient(135deg, ${biomes[12].color}, ${biomes[14].color})`,
    detail: 'MODIS IGBP 12 & 14: Cropland, cropland / natural vegetation mosaic',
  },
  {
    label: 'Shrubland',
    swatch: `linear-gradient(135deg, ${biomes[6].color}, ${biomes[7].color})`,
    detail: 'MODIS IGBP 6–7: Closed & open shrubland',
  },
  {
    label: 'Barren',
    swatch: biomes[16].color,
    detail: 'MODIS IGBP 16: Barren ground, desert, exposed rock & sand',
  },
  {
    label: 'Wetland',
    swatch: biomes[11].color,
    detail: 'MODIS IGBP 11: Permanent wetland & marsh',
  },
  {
    label: 'Built-up',
    swatch: biomes[13].color,
    detail: 'MODIS IGBP 13: Urban & built-up land',
  },
  {
    label: 'Snow & Ice',
    swatch: biomes[15].color,
    detail: 'MODIS IGBP 15: Permanent snow, glaciers & ice sheets',
  },
];

export function createTerrainSidebar({ onCloseDrawer }) {
  const drawerEl = document.querySelector('#terrain-drawer');
  const closeBtn = document.querySelector('#terrain-drawer-close');
  const legendGridEl = document.querySelector('#terrain-legend-grid');
  const elevBarEl = document.querySelector('#terrain-elev-bar');

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      if (onCloseDrawer) onCloseDrawer();
    });
  }

  if (legendGridEl) {
    legendGridEl.innerHTML = TERRAIN_LEGEND_GROUPS.map(item => `
      <div class="terrain-legend-item" title="${escapeHtml(item.detail)}">
        <span class="terrain-swatch" style="--sw:${item.swatch}" aria-hidden="true"></span>
        <span class="terrain-legend-label">${escapeHtml(item.label)}</span>
      </div>
    `).join('');
  }

  if (elevBarEl) {
    const baseHex = biomes[10].color;
    const cLow = altitudeTintHex(baseHex, 0);
    const cMid = altitudeTintHex(baseHex, 32);
    const cAlpine = altitudeTintHex(baseHex, 92);
    const cPeak = altitudeTintHex(baseHex, 180);
    elevBarEl.style.background = `linear-gradient(90deg, ${cLow} 0%, ${cMid} 36%, ${cAlpine} 72%, ${cPeak} 100%)`;
  }

  function setOpen(open) {
    setOpenState(drawerEl, !!open);
  }

  return {
    setOpen,
  };
}
