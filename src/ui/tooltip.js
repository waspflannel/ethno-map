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
  const popLabelEl = el.querySelector('[data-pop-label]');
  const popEl = el.querySelector('[data-pop]');
  const genomeRowEl = el.querySelector('[data-genome-row]');
  const genomeLabelEl = el.querySelector('[data-genome-label]');
  const genomeValEl = el.querySelector('[data-genome-val]');
  const elevRowEl = el.querySelector('[data-elev-row]');
  const elevLabelEl = el.querySelector('[data-elev-label]');
  const elevEl = el.querySelector('[data-elev]');

  const state = { x: 0, y: 0, w: 224, h: 80, shown: false, placed: false, key: '', sizeDirty: true };

  function fillGnomadPop(pop, genome) {
    const isAncient = pop.datasetKey === 'ancient';
    const layer = genome ? genome.getLayer(pop.datasetKey) : null;
    const grp = layer?.groupsById?.[pop.region];

    countryRowEl.hidden = false;
    countryRowEl.style.setProperty('--country-swatch', pop.color);
    if (isAncient) {
      const place = pop.countryName || (grp ? grp.short : 'Ancient site');
      countryNameEl.textContent = `${place} · ${pop.dateLabel}`;
    } else {
      countryNameEl.textContent = pop.countryName || (grp ? grp.name : pop.region);
    }

    el.style.setProperty('--swatch', pop.color);
    nameEl.textContent = pop.fullName || pop.id;

    const meta = [];
    if (isAncient) {
      if (grp) meta.push(grp.short);
      if (pop.bp) meta.push(`${pop.bp.toLocaleString()} BP`);
      meta.push(`n = ${pop.n.toLocaleString()}`);
    } else {
      if (pop.id !== pop.fullName) meta.push(pop.id);
      if (grp) meta.push(grp.short);
      meta.push(`n = ${pop.n.toLocaleString()}`);
      if (pop.diaspora) meta.push('Diaspora');
    }
    ethnoMetaEl.textContent = meta.join(' · ');
    ethnoMetaRowEl.hidden = false;

    const topRel = pop.relatives?.[0];
    const topRelPop = topRel && layer ? layer.populations[topRel.idx] : null;
    if (topRelPop) {
      popLabelEl.textContent = isAncient ? 'Closest Ancient' : 'Closest DNA';
      const relLabel = topRelPop.fullName.length > 22 ? `${topRelPop.fullName.slice(0, 20)}…` : topRelPop.fullName;
      popEl.textContent = `${relLabel} · ${topRel.affinity}%`;
      popRowEl.hidden = false;
    } else {
      popRowEl.hidden = true;
    }

    genomeRowEl.hidden = true;

    if (isAncient && pop.locality) {
      elevLabelEl.textContent = 'Site';
      elevEl.textContent = pop.locality.length > 34 ? `${pop.locality.slice(0, 32)}…` : pop.locality;
    } else {
      elevLabelEl.textContent = 'Connections';
      elevEl.textContent = 'Click to pin DNA arcs';
    }
    elevRowEl.hidden = false;
    state.sizeDirty = true;
  }

  function fillCell(cell, countriesById, ethnoLayer, genome) {
    const country = cell.countryId ? countriesById[cell.countryId] : null;
    if (country) {
      countryRowEl.hidden = false;
      countryRowEl.style.setProperty('--country-swatch', COUNTRY_PALETTE[country.color]);
      countryNameEl.textContent = country.name;
    } else {
      countryRowEl.hidden = true;
    }

    elevLabelEl.textContent = 'Elevation';
    const band = elevationBandFor(cell.elevation);
    elevEl.textContent = `${fmtElevation(cell.elevation)} · ${band.name}`;
    elevRowEl.hidden = false;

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
          popLabelEl.textContent = 'Est. Pop. (2026)';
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

    if (genome) {
      const nearest = genome.findNearestPopulationsAtWorldXZ(cell.cx, cell.cz, 1, false, 'modern')[0];
      if (nearest) {
        genomeLabelEl.textContent = 'Nearest DNA';
        const shortName = nearest.pop.fullName.length > 20 ? `${nearest.pop.fullName.slice(0, 18)}…` : nearest.pop.fullName;
        genomeValEl.textContent = `${shortName} · ${Math.round(nearest.km)} km`;
        genomeRowEl.hidden = false;
      } else {
        genomeRowEl.hidden = true;
      }
    } else {
      genomeRowEl.hidden = true;
    }

    state.sizeDirty = true;
  }

  function update({ cell, gnomadPop, countriesById, ethnoLayer, genome, pointerPx, visible, dt }) {
    const show = visible && !!(gnomadPop || cell);
    let key = '';
    if (show) {
      if (gnomadPop) key = `pop:${gnomadPop.datasetKey}:${gnomadPop.id}`;
      else key = `${cell.key}:${ethnoLayer ? ethnoLayer.id : 'terrain'}`;
    }

    if (show && key !== state.key) {
      state.key = key;
      if (gnomadPop) fillGnomadPop(gnomadPop, genome);
      else fillCell(cell, countriesById, ethnoLayer, genome);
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
