import * as THREE from 'three';
import { width, bounds, COUNTRY_PALETTE, latFromWorldZ } from '../config/worldConfig.js';

const fmtKm = km => (km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`);

export function createHud({
  onZoomIn,
  onZoomOut,
  onReset,
  onToggleBorders,
  onClearSelection,
  onEraChange,
}) {
  const statusEl = document.querySelector('#status');
  const statusTextEl = statusEl.querySelector('span');
  const scaleReadout = document.querySelector('#voxel-scale');
  const bordersBtn = document.querySelector('#toggle-borders');
  const countryChip = document.querySelector('#country-chip');
  const countryChipName = document.querySelector('#country-chip-name');

  const eraToolsEl = document.querySelector('#genome-era-tools');
  const eraBtns = [...document.querySelectorAll('button[data-genome-era]')];

  const sourcesControlEl = document.querySelector('#sources-control');
  const sourcesToggleBtn = document.querySelector('#sources-toggle');
  const sourcesPopoverEl = document.querySelector('#sources-popover');

  document.querySelector('#plus').onclick = onZoomIn;
  document.querySelector('#minus').onclick = onZoomOut;
  document.querySelector('#reset').onclick = onReset;
  bordersBtn.onclick = onToggleBorders;
  document.querySelector('#country-clear').onclick = onClearSelection;

  for (const btn of eraBtns) {
    btn.addEventListener('click', () => {
      const nextEra = btn.dataset.genomeEra;
      setGenomeEraUi(nextEra);
      if (onEraChange) onEraChange(nextEra);
    });
  }

  function setSourcesOpen(open) {
    if (!sourcesToggleBtn || !sourcesPopoverEl) return;
    sourcesToggleBtn.setAttribute('aria-expanded', String(open));
    sourcesPopoverEl.classList.toggle('is-open', open);
    sourcesPopoverEl.inert = !open;
    sourcesPopoverEl.setAttribute('aria-hidden', String(!open));
  }

  if (sourcesToggleBtn && sourcesPopoverEl) {
    sourcesToggleBtn.addEventListener('click', () => {
      const next = sourcesToggleBtn.getAttribute('aria-expanded') !== 'true';
      setSourcesOpen(next);
    });
    document.addEventListener('pointerdown', e => {
      if (sourcesControlEl && !sourcesControlEl.contains(e.target)) {
        setSourcesOpen(false);
      }
    });
    addEventListener('keydown', e => {
      if (e.key === 'Escape' && sourcesPopoverEl.classList.contains('is-open')) {
        setSourcesOpen(false);
      }
    });
  }

  let lastScaleText = '';

  function setBordersActive(active) {
    bordersBtn.classList.toggle('active', active);
    bordersBtn.setAttribute('aria-pressed', String(active));
  }

  function setGenomeActive(active) {
    const show = !!active;
    if (eraToolsEl) {
      eraToolsEl.classList.toggle('is-open', show);
      eraToolsEl.inert = !show;
      eraToolsEl.setAttribute('aria-hidden', String(!show));
    }
  }

  function setGenomeEraUi(eraMode) {
    const mode = eraMode === 'ancient' ? 'ancient' : 'modern';
    for (const btn of eraBtns) {
      const active = btn.dataset.genomeEra === mode;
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

  function updateScale(targetZ, terrainScale, { morph = 0, genomeLayer = null } = {}) {
    let text;
    if (morph > 0.35 && genomeLayer) {
      const unit = genomeLayer.key === 'ancient' ? 'cohorts' : 'populations';
      text = `${genomeLayer.label} · ${genomeLayer.totalPopulations.toLocaleString()} ${unit} · ${genomeLayer.totalSamples.toLocaleString()} individuals`;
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
    setGenomeEraUi,
    setSelectedCountry,
    updateScale,
    showStatus,
    hideStatus,
  };
}
