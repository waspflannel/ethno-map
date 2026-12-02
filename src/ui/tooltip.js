import { biomes, COUNTRY_PALETTE, elevationBandFor, altitudeTintHex } from '../config/worldConfig.js';
import { formatPopulation, resolveGroupsAtSignature } from '../ethno/ethnoLogic.js';

const fmtElevation = e => (e >= 255 ? '8,000+ m' : `${(e * 32).toLocaleString()} m`);

export function createTooltip() {
  const el = document.querySelector('#tooltip');
  const countryRowEl = el.querySelector('[data-country-row]');
  const countryNameEl = el.querySelector('[data-country]');
  const nameEl = el.querySelector('[data-name]');
  const ethnoMetaRowEl = el.querySelector('[data-ethno-meta-row]');
  const ethnoMetaEl = el.querySelector('[data-ethno-meta]');
  const popRowEl = el.querySelector('[data-pop-row]');
  const popEl = el.querySelector('[data-pop]');
  const elevEl = el.querySelector('[data-elev]');

  const state = { x: 0, y: 0, w: 224, h: 80, shown: false, placed: false, key: '', sizeDirty: true };

  function fill(cell, countriesById, ethnoLayer) {
    const country = cell.countryId ? countriesById[cell.countryId] : null;
    if (country) {
      countryRowEl.hidden = false;
      countryRowEl.style.setProperty('--country-swatch', COUNTRY_PALETTE[country.color]);
      countryNameEl.textContent = country.name;
    } else {
      countryRowEl.hidden = true;
    }

    const band = elevationBandFor(cell.elevation);
    elevEl.textContent = `${fmtElevation(cell.elevation)} · ${band.name}`;

    if (ethnoLayer) {
      const { sigId } = ethnoLayer.sampleAt(cell.lvl, cell.gx, cell.gy);
      const groups = resolveGroupsAtSignature(sigId, ethnoLayer.dataset);
      const isIndigenous = !!ethnoLayer.dataset.meta?.isIndigenous;
      if (groups.length > 0) {
        const primary = groups[0];
        el.style.setProperty('--swatch', primary.color);
        nameEl.textContent = primary.name;
        const meta = [primary.familyName];
        if (primary.iso3) meta.push(`ISO ${primary.iso3}`);
        if (primary.aesLabel) meta.push(primary.aesLabel);
        if (isIndigenous) meta.push('Non-official');
        if (groups.length > 1) meta.push(`+${groups.length - 1} overlapping`);
        ethnoMetaEl.textContent = meta.join(' · ');
        ethnoMetaRowEl.hidden = false;

        if (primary.population > 0) {
          popEl.textContent = formatPopulation(primary.population, true);
          popRowEl.hidden = false;
        } else {
          popEl.textContent = '';
          popRowEl.hidden = true;
        }
      } else {
        el.style.setProperty('--swatch', '#5a4a6e');
        nameEl.textContent = isIndigenous ? 'No mapped territory here' : 'No mapped group in layer';
        ethnoMetaEl.textContent = ethnoLayer.dataset.meta.title;
        ethnoMetaRowEl.hidden = false;
        popEl.textContent = '';
        popRowEl.hidden = true;
      }
    } else {
      const biome = biomes[cell.cover];
      el.style.setProperty('--swatch', altitudeTintHex(biome.color, cell.elevation));
      nameEl.textContent = biome.name;
      ethnoMetaRowEl.hidden = true;
      popEl.textContent = '';
      popRowEl.hidden = true;
    }
    state.sizeDirty = true;
  }

  function update({ cell, countriesById, ethnoLayer, pointerPx, visible, dt }) {
    const show = !!cell && visible;
    const key = show ? `${cell.key}:${ethnoLayer ? ethnoLayer.id : 'terrain'}` : '';
    if (show && key !== state.key) {
      state.key = key;
      fill(cell, countriesById, ethnoLayer);
    }
    if (show !== state.shown) {
      state.shown = show;
      el.classList.toggle('show', show);
      if (show && !state.placed) {
        state.x = pointerPx.x;
        state.y = pointerPx.y;
      }
      state.placed = show;
    }
    if (!show) return;

    if (state.sizeDirty) {
      state.w = el.offsetWidth || 224;
      state.h = el.offsetHeight || 80;
      state.sizeDirty = false;
    }

    let tx = pointerPx.x + 18;
    let ty = pointerPx.y + 18;
    if (tx + state.w > innerWidth - 12) tx = pointerPx.x - state.w - 18;
    if (ty + state.h > innerHeight - 12) ty = pointerPx.y - state.h - 18;

    const k = 1 - Math.exp(-dt * 24);
    state.x += (tx - state.x) * k;
    state.y += (ty - state.y) * k;
    el.style.transform = `translate3d(${state.x.toFixed(1)}px, ${state.y.toFixed(1)}px, 0)`;
  }

  return {
    update,
    markSizeDirty() { state.sizeDirty = true; },
  };
}
