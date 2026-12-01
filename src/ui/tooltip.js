import { biomes, COUNTRY_PALETTE, elevationBandFor, altitudeTintHex } from '../config/worldConfig.js';

const fmtElevation = e => (e >= 255 ? '8,000+ m' : `${(e * 32).toLocaleString()} m`);

export function createTooltip() {
  const el = document.querySelector('#tooltip');
  const countryRowEl = el.querySelector('[data-country-row]');
  const countryNameEl = el.querySelector('[data-country]');
  const nameEl = el.querySelector('[data-name]');
  const elevEl = el.querySelector('[data-elev]');

  const state = { x: 0, y: 0, w: 204, h: 72, shown: false, placed: false, key: '', sizeDirty: true };

  function fill(cell, countriesById) {
    const country = cell.countryId ? countriesById[cell.countryId] : null;
    if (country) {
      countryRowEl.hidden = false;
      countryRowEl.style.setProperty('--country-swatch', COUNTRY_PALETTE[country.color]);
      countryNameEl.textContent = country.name;
    } else {
      countryRowEl.hidden = true;
    }
    const biome = biomes[cell.cover];
    const band = elevationBandFor(cell.elevation);
    el.style.setProperty('--swatch', altitudeTintHex(biome.color, cell.elevation));
    nameEl.textContent = biome.name;
    elevEl.textContent = `${fmtElevation(cell.elevation)} · ${band.name}`;
    state.sizeDirty = true;
  }

  function update({ cell, countriesById, pointerPx, visible, dt }) {
    const show = !!cell && visible;
    if (show && cell.key !== state.key) {
      state.key = cell.key;
      fill(cell, countriesById);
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
      state.w = el.offsetWidth || 204;
      state.h = el.offsetHeight || 72;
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
