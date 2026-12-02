import * as THREE from 'three';
import { width, bounds, COUNTRY_PALETTE, latFromWorldZ } from '../config/worldConfig.js';
import { PCA_PLANES } from '../genome/genomeStore.js';

const fmtKm = km => (km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`);

export function createHud({
  onZoomIn,
  onZoomOut,
  onReset,
  onToggleBorders,
  onClearSelection,
  onPlaneChange,
}) {
  const statusEl = document.querySelector('#status');
  const statusTextEl = statusEl.querySelector('span');
  const scaleReadout = document.querySelector('#voxel-scale');
  const bordersBtn = document.querySelector('#toggle-borders');
  const bordersSep = document.querySelector('#borders-sep');
  const countryChip = document.querySelector('#country-chip');
  const countryChipName = document.querySelector('#country-chip-name');

  const cloudToolsEl = document.querySelector('#genome-cloud-tools');
  const planeBtns = [...document.querySelectorAll('button[data-pca-plane]')];

  document.querySelector('#plus').onclick = onZoomIn;
  document.querySelector('#minus').onclick = onZoomOut;
  document.querySelector('#reset').onclick = onReset;
  bordersBtn.onclick = onToggleBorders;
  document.querySelector('#country-clear').onclick = onClearSelection;

  for (const btn of planeBtns) {
    btn.addEventListener('click', () => {
      const planeId = btn.dataset.pcaPlane;
      setPlaneUi(planeId);
      onPlaneChange(planeId);
    });
  }

  let lastScaleText = '';

  function setBordersActive(active) {
    bordersBtn.classList.toggle('active', active);
    bordersBtn.setAttribute('aria-pressed', String(active));
  }

  function setGenomeActive(active) {
    const showTools = !!active;
    cloudToolsEl.classList.toggle('is-open', showTools);
    cloudToolsEl.inert = !showTools;
    cloudToolsEl.setAttribute('aria-hidden', String(!showTools));
    bordersBtn.hidden = showTools;
    if (bordersSep) bordersSep.hidden = showTools;
  }

  function setPlaneUi(planeId) {
    for (const btn of planeBtns) {
      const active = btn.dataset.pcaPlane === planeId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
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

  function updateScale(targetZ, terrainScale, { morph = 0, planeId = 'pc12', genomeMeta = null } = {}) {
    let text;
    if (morph > 0.35 && genomeMeta) {
      const planeLabel = PCA_PLANES[planeId]?.label || 'PC1 × PC2';
      text = `gnomAD HGDP+1KG v3.1.2 · ${genomeMeta.gnomadSamples.toLocaleString()} genomes · ${genomeMeta.gnomadPopulations} pops · ${planeLabel}`;
    } else {
      const lat = latFromWorldZ(targetZ);
      const cellDeg = (bounds.east - bounds.west) / (width * terrainScale);
      const km = cellDeg * 111.32 * Math.max(0.12, Math.cos(THREE.MathUtils.degToRad(lat)));
      text = `1 voxel ≈ ${fmtKm(km)}`;
    }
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
    setGenomeActive,
    setPlaneUi,
    setSelectedCountry,
    updateScale,
    showStatus,
    hideStatus,
  };
}
