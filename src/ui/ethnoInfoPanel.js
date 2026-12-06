/**
 * Reusable Slide-Over Ethno Side Guide (#ethno-info-sheet):
 *   Mirrors the Language Info Panel component architecture and visual hierarchy,
 *   reading directly from public/ethno/ethno_guides.json alongside live Ethno-Map
 *   subgroups and AADR v66.p1 Genome Atlas data.
 */
import { buildEthnoDossier } from '../ethno/ethnoKnowledgeService.js';
import { formatPopulation } from '../ethno/ethnoLogic.js';

function escapeHtml(str) {
  return String(str ?? '')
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

export function createEthnoInfoPanel({
  onShowOnMap,
  onSelectSubgroup,
  onOpenGenomeCohort,
  onOpenLanguageGuide,
  onOpenChange,
}) {
  const backdropEl = document.querySelector('#ethno-info-backdrop');
  const sheetEl = document.querySelector('#ethno-info-sheet');
  const closeBtn = document.querySelector('#ethno-info-close');
  const bodyEl = document.querySelector('#ethno-info-body');
  const topTitleEl = document.querySelector('#ethno-info-top-title');
  const topSwatchEl = document.querySelector('#ethno-info-top-swatch');
  const showMapBtn = document.querySelector('#ethno-info-show-map');

  let ethnoDataset = null;
  let genomeData = null;
  let languagesData = null;
  let activeDossier = null;
  let isOpen = false;
  let showAllSubgroups = false;

  function close() {
    if (!isOpen) return;
    isOpen = false;
    activeDossier = null;
    showAllSubgroups = false;
    setOpenState(backdropEl, false);
    setOpenState(sheetEl, false);
    document.body.classList.remove('ethno-info-open');
    if (onOpenChange) onOpenChange(false);
  }

  function renderHeroSection(d) {
    const dirAttr = d.direction === 'rtl' ? 'rtl' : 'ltr';
    const kickerParts = [
      d.region,
      d.languageFamily,
      d.isUmbrella && d.mappedSubgroups.length > 0
        ? `${d.mappedSubgroups.length} mapped ${d.mappedSubgroups.length === 1 ? 'subgroup' : 'subgroups'}`
        : d.layerTitle,
    ].filter(Boolean);

    const subMetaParts = [
      d.populationEstimate ||
        (d.mappedPopulation > 0 ? `Est. ${formatPopulation(d.mappedPopulation, false)} mapped (2026)` : ''),
      d.homeland || '',
      d.mappedMacroareas.length > 0
        ? `${d.mappedMacroareas.length} ${d.mappedMacroareas.length === 1 ? 'country / territory' : 'countries & territories'}`
        : '',
    ].filter(Boolean);

    const routedNote =
      d.isUmbrella && d.selectedSubgroup && d.selectedSubgroup.name !== d.name
        ? `
          <div class="k-ethno-routed-note">
            <span>Linked from map group:</span>
            <strong>${escapeHtml(d.selectedSubgroup.name)}</strong>
            ${d.selectedSubgroup.macroarea ? `<span>· ${escapeHtml(d.selectedSubgroup.macroarea)}</span>` : ''}
          </div>
        `
        : '';

    const photoHtml = d.imageUrl
      ? `
        <figure class="k-ethno-figure">
          <div class="k-ethno-photo-frame" style="--ethno-tint:${d.color}">
            <img
              class="k-ethno-photo"
              src="${escapeHtml(d.imageUrl)}"
              alt="${escapeHtml(d.name)}"
              referrerpolicy="no-referrer"
              loading="eager"
              onerror="this.closest('.k-ethno-figure').remove();"
            >
          </div>
          ${d.imageCaption ? `<figcaption class="k-ethno-caption">${escapeHtml(d.imageCaption)}</figcaption>` : ''}
        </figure>
      `
      : '';

    return `
      <section class="k-sheet-hero">
        ${routedNote}
        ${photoHtml}
        <p class="k-sheet-kicker">${escapeHtml(kickerParts.join(' · '))}</p>
        <div class="k-script-specimen" dir="${dirAttr}">${escapeHtml(d.nativeName || d.name)}</div>
        ${d.nativeName && d.nativeName !== d.name
          ? `<p class="k-script-romanized">${escapeHtml(d.name)}${d.romanized && d.romanized !== d.name ? ` · ${escapeHtml(d.romanized)}` : ''}</p>`
          : ''}
        ${subMetaParts.length > 0 ? `
          <div class="k-sheet-submeta">
            ${subMetaParts.map((part, idx) => `${idx > 0 ? '<span aria-hidden="true">·</span>' : ''}<span>${escapeHtml(part)}</span>`).join('')}
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderOverviewSection(d) {
    if (d.overview || d.originsAndHistory) {
      return `
        <section class="k-section" aria-label="Overview and origins">
          <h3 class="k-section-title">Overview &amp; Origins</h3>
          ${d.overview ? `<p class="k-prose">${escapeHtml(d.overview)}</p>` : ''}
          ${d.originsAndHistory ? `
            <h4 class="k-subsection-title">History &amp; Background</h4>
            <p class="k-prose">${escapeHtml(d.originsAndHistory)}</p>
          ` : ''}
        </section>
      `;
    }

    const hint = `${d.name} is mapped in ${d.layerTitle} under ${d.languageFamily}${d.region ? ` in ${d.region}` : ''}.`;

    return `
      <section class="k-section" aria-label="Overview and origins">
        <h3 class="k-section-title">Overview &amp; Origins</h3>
        <p class="k-prose k-muted-copy">${escapeHtml(hint)}</p>
      </section>
    `;
  }

  function renderProfileSection(d) {
    const g = d.selectedSubgroup;
    const rows = [
      d.region ? ['Region', d.region] : null,
      d.homeland ? ['Homeland', d.homeland] : null,
      d.languageFamily ? ['Language family', d.languageFamily] : null,
      d.populationEstimate ? ['Population estimate', d.populationEstimate] : null,
      d.mappedPopulation > 0
        ? ['Mapped 2026 total', `${formatPopulation(d.mappedPopulation, false)} across ${d.mappedSubgroups.length} ${d.mappedSubgroups.length === 1 ? 'group' : 'groups'}`]
        : null,
      !d.isUmbrella && g?.iso3 ? ['ISO 639-3 code', g.iso3.toUpperCase()] : null,
      !d.isUmbrella && g?.aesLabel ? ['Language vitality', g.aesLabel] : null,
    ].filter(Boolean);

    if (rows.length === 0) return '';

    return `
      <section class="k-section" aria-label="Ethnographic profile">
        <h3 class="k-section-title">Profile</h3>
        <dl class="k-dna-list">
          ${rows.map(([label, val]) => `
            <div class="k-dna-row">
              <dt>${escapeHtml(label)}</dt>
              <dd>${escapeHtml(val)}</dd>
            </div>
          `).join('')}
        </dl>
      </section>
    `;
  }

  function renderCulturalHeritageSection(d) {
    if (!d.culturalHeritage || d.culturalHeritage.length === 0) return '';
    return `
      <section class="k-section" aria-label="Cultural heritage">
        <h3 class="k-section-title">Cultural Heritage</h3>
        <div class="k-loan-list">
          ${d.culturalHeritage.map(item => `
            <div class="k-loan-row">
              <div class="k-loan-head">
                <strong class="k-loan-word">${escapeHtml(item.title)}</strong>
                ${item.category ? `<span class="k-loan-origin">${escapeHtml(item.category)}</span>` : ''}
              </div>
              ${item.detail ? `<p class="k-loan-meaning">${escapeHtml(item.detail)}</p>` : ''}
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderSubgroupsSection(d) {
    const subs = d.mappedSubgroups || [];
    if (!d.geographyAndSubregions && subs.length === 0) return '';

    const limit = showAllSubgroups ? subs.length : 12;
    const visibleSubs = subs.slice(0, limit);
    const maxPop = Math.max(1, subs[0]?.population || 0);
    const maxVox = Math.max(1, subs[0]?.voxels || 0);
    const selectedGid = d.selectedSubgroup?.id || 0;

    return `
      <section class="k-section" aria-label="Mapped subgroups">
        <div class="k-section-head-row">
          <h3 class="k-section-title">Where They Live</h3>
          ${subs.length > 0
            ? `<span class="k-section-note">${subs.length} in ${escapeHtml(d.layerTitle)} · Click to locate on 3D map</span>`
            : ''}
        </div>
        ${d.geographyAndSubregions ? `<p class="k-prose k-subgroups-prose">${escapeHtml(d.geographyAndSubregions)}</p>` : ''}
        ${visibleSubs.length > 0 ? `
          <div class="k-country-list">
            ${visibleSubs.map(sub => {
              const isSelected = selectedGid === sub.id;
              const popText = sub.population > 0 ? formatPopulation(sub.population, true) : '';
              const barPct = sub.population > 0
                ? Math.max(3, Math.min(100, (sub.population / maxPop) * 100))
                : Math.max(4, Math.min(100, (sub.voxels / maxVox) * 100));
              const metaText = [
                isSelected ? 'Selected' : '',
                sub.macroarea,
                sub.iso3 ? `ISO ${sub.iso3.toUpperCase()}` : '',
              ].filter(Boolean).join(' · ');

              return `
                <button
                  type="button"
                  class="k-country-row${isSelected ? ' is-highlighted' : ''}"
                  data-jump-ethno-gid="${sub.id}"
                  title="Locate ${escapeHtml(sub.name)} on the 3D map"
                >
                  <div class="k-country-top">
                    <span class="ethno-swatch" style="--sw:${sub.color}"></span>
                    <span class="k-country-name">${escapeHtml(sub.name)}</span>
                    ${metaText ? `<span class="k-country-status">${escapeHtml(metaText)}</span>` : ''}
                    ${popText ? `<span class="k-country-pct k-mono">${escapeHtml(popText)}</span>` : ''}
                  </div>
                  <div class="lang-bar-track" aria-hidden="true">
                    <span class="lang-bar-fill" style="width:${barPct.toFixed(1)}%; background:${sub.color}"></span>
                  </div>
                </button>
              `;
            }).join('')}
          </div>
          ${subs.length > 12 ? `
            <div class="k-subgroups-more">
              <button type="button" class="k-btn-secondary" data-toggle-all-subgroups>
                ${showAllSubgroups ? 'Show fewer subgroups' : `Show all ${subs.length} subgroups`}
              </button>
            </div>
          ` : ''}
        ` : ''}
      </section>
    `;
  }

  function renderLanguagesSection(d) {
    if (!d.relatedLanguages || d.relatedLanguages.length === 0) return '';
    return `
      <section class="k-section" aria-label="Spoken language guides">
        <div class="k-section-head-row">
          <h3 class="k-section-title">Spoken Languages</h3>
          <span class="k-section-note">CLDR v49 · Open language guide</span>
        </div>
        <div class="k-sister-grid">
          ${d.relatedLanguages.map(lang => `
            <button
              type="button"
              class="k-sister-btn"
              data-open-lang-code="${escapeHtml(lang.code)}"
              title="Open ${escapeHtml(lang.name)} language guide"
            >
              <span class="ethno-swatch" style="--sw:${lang.color}"></span>
              <span class="k-sister-name">${escapeHtml(lang.name)}</span>
              <span class="k-sister-count k-mono">${escapeHtml(lang.code)}</span>
            </button>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderGenomeSection(d) {
    if (!d.nearbyGenome || d.nearbyGenome.length === 0) return '';
    return `
      <section class="k-section" aria-label="Nearby Genome Atlas cohorts">
        <div class="k-section-head-row">
          <h3 class="k-section-title">Nearby Genome Cohorts</h3>
          <span class="k-section-note">AADR v66.p1 · Geographic proximity</span>
        </div>
        <div class="k-sister-grid">
          ${d.nearbyGenome.map(({ pop, idx, km }) => `
            <button
              type="button"
              class="k-sister-btn"
              data-open-genome-idx="${idx}"
              title="Inspect ${escapeHtml(pop.fullName)} in Genome Atlas"
            >
              <span class="ethno-swatch" style="--sw:${pop.color}"></span>
              <span class="k-sister-name">${escapeHtml(pop.fullName)}</span>
              <span class="k-sister-count k-mono">${Math.round(km).toLocaleString()} km</span>
            </button>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderRelatedSection(d) {
    if (d.relatedPeoples && d.relatedPeoples.length > 0) {
      return `
        <section class="k-section" aria-label="Related peoples">
          <div class="k-section-head-row">
            <h3 class="k-section-title">Related Peoples</h3>
            <span class="k-section-note">Select to compare</span>
          </div>
          <div class="k-sister-grid">
            ${d.relatedPeoples.map(rp => `
              <button
                type="button"
                class="k-sister-btn"
                data-open-ethno-guide="${escapeHtml(rp.id)}"
                title="Open ${escapeHtml(rp.name)} guide"
              >
                <span class="ethno-swatch" style="--sw:${rp.color}"></span>
                <span class="k-sister-name">${escapeHtml(rp.name)}</span>
              </button>
            `).join('')}
          </div>
        </section>
      `;
    }

    if (d.sameFamilyPeers && d.sameFamilyPeers.length > 0) {
      return `
        <section class="k-section" aria-label="Same-family groups">
          <div class="k-section-head-row">
            <h3 class="k-section-title">Related in ${escapeHtml(d.languageFamily)}</h3>
            <span class="k-section-note">Select to inspect</span>
          </div>
          <div class="k-sister-grid">
            ${d.sameFamilyPeers.map(peer => `
              <button
                type="button"
                class="k-sister-btn"
                data-open-ethno-gid="${peer.id}"
                title="Open ${escapeHtml(peer.name)} profile"
              >
                <span class="ethno-swatch" style="--sw:${peer.color}"></span>
                <span class="k-sister-name">${escapeHtml(peer.name)}</span>
              </button>
            `).join('')}
          </div>
        </section>
      `;
    }

    return '';
  }

  function renderReferencesSection(d) {
    if (!d.references || d.references.length === 0) return '';
    return `
      <section class="k-section" aria-label="Literature and references">
        <h3 class="k-section-title">Literature &amp; References</h3>
        <ul class="k-ref-list">
          ${d.references.map(ref => `<li>${escapeHtml(ref)}</li>`).join('')}
        </ul>
      </section>
    `;
  }

  function renderDossier(dossier) {
    if (!bodyEl || !dossier) return;
    activeDossier = dossier;

    if (topTitleEl) topTitleEl.textContent = dossier.name;
    if (topSwatchEl) {
      topSwatchEl.style.setProperty('--sw', dossier.color);
      topSwatchEl.hidden = false;
    }
    if (showMapBtn) {
      const hasMapped = dossier.mappedGroupIds && dossier.mappedGroupIds.size > 0;
      showMapBtn.hidden = !hasMapped;
      showMapBtn.textContent =
        dossier.isUmbrella && dossier.mappedSubgroups.length > 1
          ? `Show All ${dossier.mappedSubgroups.length} on Map`
          : 'Show on 3D Map';
    }

    bodyEl.innerHTML = [
      renderHeroSection(dossier),
      renderOverviewSection(dossier),
      renderProfileSection(dossier),
      renderCulturalHeritageSection(dossier),
      renderSubgroupsSection(dossier),
      renderLanguagesSection(dossier),
      renderGenomeSection(dossier),
      renderRelatedSection(dossier),
      renderReferencesSection(dossier),
    ].join('');
  }

  function openGuide(guideId, clickedGroup = null) {
    if (!guideId && !clickedGroup) return;
    const dossier = buildEthnoDossier({
      guideId,
      group: clickedGroup,
      dataset: ethnoDataset,
      genome: genomeData,
      languages: languagesData,
    });
    if (!dossier) return;

    showAllSubgroups = false;
    isOpen = true;
    setOpenState(backdropEl, true);
    setOpenState(sheetEl, true);
    document.body.classList.add('ethno-info-open');
    if (onOpenChange) onOpenChange(true, dossier.id);

    renderDossier(dossier);
    if (bodyEl) bodyEl.scrollTop = 0;
  }

  function openGroup(group) {
    if (!group) return;
    openGuide('', group);
  }

  if (closeBtn) closeBtn.addEventListener('click', close);
  if (backdropEl) backdropEl.addEventListener('click', close);

  if (showMapBtn) {
    showMapBtn.addEventListener('click', () => {
      if (!activeDossier) return;
      const d = activeDossier;
      close();
      if (onShowOnMap) onShowOnMap(d);
    });
  }

  if (bodyEl) {
    bodyEl.addEventListener('click', e => {
      const toggleSubBtn = e.target.closest('button[data-toggle-all-subgroups]');
      if (toggleSubBtn && activeDossier) {
        showAllSubgroups = !showAllSubgroups;
        const prevScroll = bodyEl.scrollTop;
        renderDossier(activeDossier);
        bodyEl.scrollTop = prevScroll;
        return;
      }

      const guideBtn = e.target.closest('button[data-open-ethno-guide]');
      if (guideBtn) {
        const nextId = guideBtn.dataset.openEthnoGuide;
        if (nextId) openGuide(nextId, null);
        return;
      }

      const peerBtn = e.target.closest('button[data-open-ethno-gid]');
      if (peerBtn && ethnoDataset) {
        const gid = Number(peerBtn.dataset.openEthnoGid);
        const peer = activeDossier?.sameFamilyPeers?.find(p => p.id === gid);
        if (peer) openGroup(peer);
        return;
      }

      const jumpSubBtn = e.target.closest('button[data-jump-ethno-gid]');
      if (jumpSubBtn) {
        const gid = Number(jumpSubBtn.dataset.jumpEthnoGid);
        if (gid > 0) {
          close();
          if (onSelectSubgroup) onSelectSubgroup(gid);
        }
        return;
      }

      const langBtn = e.target.closest('button[data-open-lang-code]');
      if (langBtn) {
        const code = langBtn.dataset.openLangCode;
        if (code && onOpenLanguageGuide) {
          close();
          onOpenLanguageGuide(code);
        }
        return;
      }

      const genomeBtn = e.target.closest('button[data-open-genome-idx]');
      if (genomeBtn) {
        const idx = Number(genomeBtn.dataset.openGenomeIdx);
        if (Number.isInteger(idx) && onOpenGenomeCohort) {
          close();
          onOpenGenomeCohort(idx);
        }
      }
    });
  }

  return {
    setContext({ dataset, genome, languages }) {
      if (dataset !== undefined) ethnoDataset = dataset;
      if (genome !== undefined) genomeData = genome;
      if (languages !== undefined) languagesData = languages;
      if (isOpen && activeDossier) {
        const refreshed = buildEthnoDossier({
          guideId: activeDossier.isUmbrella ? activeDossier.id : '',
          group: activeDossier.selectedSubgroup,
          dataset: ethnoDataset,
          genome: genomeData,
          languages: languagesData,
        });
        if (refreshed) renderDossier(refreshed);
      }
    },
    openGuide,
    openGroup,
    close,
    get isOpen() {
      return isOpen;
    },
  };
}
