import * as THREE from 'three';
import { width, bounds, COUNTRY_PALETTE, latFromWorldZ } from '../config/worldConfig.js';

const fmtKm = km => (km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`);

export function createHud({ onZoomIn, onZoomOut, onReset, onToggleBorders, onClearSelection }) {
  const statusEl = document.querySelector('#status');
  const statusTextEl = statusEl.querySelector('span');
  const scaleReadout = document.querySelector('#voxel-scale');
  const bordersBtn = document.querySelector('#toggle-borders');
  const countryChip = document.querySelector('#country-chip');
  const countryChipName = document.querySelector('#country-chip-name');

  document.querySelector('#plus').onclick = onZoomIn;
  document.querySelector('#minus').onclick = onZoomOut;
  document.querySelector('#reset').onclick = onReset;
  bordersBtn.onclick = onToggleBorders;
  document.querySelector('#country-clear').onclick = onClearSelection;

  let lastScaleText = '';

  function setBordersActive(active) {
    bordersBtn.classList.toggle('active', active);
    bordersBtn.setAttribute('aria-pressed', String(active));
  }

  function setSelectedCountry(country) {
    if (!country) {
      countryChip.classList.remove('is-visible');
      countryChip.inert = true;
      countryChip.setAttribute('aria-hidden', 'true');
      return;
    }
    const swatch = country.hexColor || COUNTRY_PALETTE[country.color] || '#f4e8dc';
    countryChip.style.setProperty('--country-swatch', swatch);
    countryChipName.textContent = country.name;
    countryChip.inert = false;
    countryChip.setAttribute('aria-hidden', 'false');
    countryChip.classList.add('is-visible');
  }

  function updateScale(targetZ, terrainScale) {
    const lat = latFromWorldZ(targetZ);
    const cellDeg = (bounds.east - bounds.west) / (width * terrainScale);
    const km = cellDeg * 111.32 * Math.max(0.12, Math.cos(THREE.MathUtils.degToRad(lat)));
    const text = `1 voxel ≈ ${fmtKm(km)}`;
    if (text !== lastScaleText) {
      lastScaleText = text;
      scaleReadout.textContent = text;
    }
  }

  function showStatus(message) {
    statusEl.hidden = false;
    statusEl.classList.remove('done');
    statusTextEl.textContent = message;
  }

  function hideStatus() {
    document.body.classList.add('app-ready');
    statusEl.classList.add('done');
    setTimeout(() => { statusEl.hidden = true; }, 540);
  }

  return {
    setBordersActive,
    setSelectedCountry,
    updateScale,
    showStatus,
    hideStatus,
  };
}
