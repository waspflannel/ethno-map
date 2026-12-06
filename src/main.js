import * as THREE from 'three';
import { width, rows, biomes, altitudeTintHex, COUNTRY_PALETTE, elevationBandFor } from './config/worldConfig.js';
import { createScene, detectSoftwareWebGL, MAX_ZOOM } from './scene/createScene.js';
import { createCameraRig } from './scene/cameraRig.js';
import { createTerrain } from './terrain/index.js';
import { shared } from './terrain/shaders.js';
import { createHud } from './ui/hud.js';
import { createTooltip } from './ui/tooltip.js';
import { createInspectorPanel } from './ui/inspectorPanel.js';
import { createEthnoStore } from './ethno/ethnoStore.js';
import { hydrateGroup, resolveGroupsAtSignature } from './ethno/ethnoLogic.js';
import { loadEthnoGuides } from './ethno/ethnoKnowledgeService.js';
import { createEthnoSidebar } from './ui/ethnoSidebar.js';
import { createTerrainSidebar } from './ui/terrainSidebar.js';
import { createGenomeSidebar } from './ui/genomeSidebar.js';
import { createLanguagesSidebar } from './ui/languagesSidebar.js';
import { createKnowledgeOverlay } from './ui/knowledgeOverlay.js';
import { createLanguageInfoPanel } from './ui/languageInfoPanel.js';
import { createEthnoInfoPanel } from './ui/ethnoInfoPanel.js';
import { loadGenomeAtlas } from './genome/genomeStore.js';
import { createGenomeOverlay } from './genome/genomeOverlay.js';
import { loadLanguageRegionsLayer, loadLanguagesAtlas } from './languages/languagesStore.js';
import {
  buildLanguageAreaIndex,
  getCountryLanguageHex,
  resolveLocalSpokenLanguages,
} from './languages/languagesLogic.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const damp = (dt, rate) => 1 - Math.exp(-dt * rate);
const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const GENOME_MORPH_SEC = 0.58;

/** Under-damped spring for tactile hover response. */
function createSpring(stiffness = 235, damping = 14) {
  return {
    x: 0,
    v: 0,
    target: 0,
    step(dt) {
      this.v += (this.target - this.x) * stiffness * dt;
      this.v *= Math.exp(-damping * dt);
      this.x += this.v * dt;
      return this.x;
    },
    get settled() {
      return Math.abs(this.target - this.x) < 1e-3 && Math.abs(this.v) < 1e-3;
    },
  };
}

async function start() {
  const isSoftwareGl = detectSoftwareWebGL();
  const mapEl = document.querySelector('#map');
  const { renderer, canvas, scene, camera, controls, hoverHalo } = createScene(mapEl, isSoftwareGl);

  const t0 = performance.now() * 0.001;
  const nowSec = () => performance.now() * 0.001 - t0;

  let terrain = null;
  let genome = null;
  let genomeOverlay = null;
  let bordersOn = true;
  let selFocusId = 0;
  let hoverCell = null;
  let hoverGnomadPop = null;

  // Map-First Genome Atlas overlay blend & Modern / Ancient DNA toggle
  let morphTarget = 0;
  let morphCurrent = 0;
  let morphAnim = null;
  let genomeEra = 'modern'; // 'modern' | 'ancient'

  // Ethno-map & Languages state
  const ethnoStore = createEthnoStore();
  let mapMode = 'ethnicity';
  let ethnoLayerId = 'imb2026';
  let ethnoLayer = null;
  let ethnoOpacity = 0.82;
  let ethnoBlend = 'multiply';
  let ethnoFilter = { familyIdx: -1, groupId: 0, groupIds: null };
  let layerRequestSeq = 0;

  let languages = null;
  let languagesAreaLayer = null;
  let languagesAreaIndex = null;
  let languagesColorMode = 'areas'; // 'areas' | 'family'
  let languagesFilter = { langCode: '', familyName: '', diversityBand: '' };
  let inspectedLangCountryId = 0;
  let showLangCountryAreas = true;

  const hoverAmt = createSpring(235, 14);
  const hoverPos = new THREE.Vector2(1e5, 1e5);
  const hoverTarget = new THREE.Vector2();
  const tmpPush = { x: 0, y: 0 };
  const tmpColor = new THREE.Color();

  let awakeUntil = 0;
  let rafId = 0;
  let inFrame = false;
  let swBusy = false;
  let forceRenderNext = true;
  let lastFrameSec = nowSec();

  function ensureLoop(resetClock = false) {
    if (rafId || swBusy || inFrame) return;
    if (resetClock) lastFrameSec = nowSec();
    rafId = requestAnimationFrame(frame);
  }

  function wake(seconds = 1.2) {
    const dur = typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : 1.2;
    const base = Number.isFinite(awakeUntil) ? awakeUntil : 0;
    awakeUntil = Math.max(base, nowSec() + dur);
    ensureLoop(true);
  }

  const tooltip = createTooltip();
  const rig = createCameraRig({
    camera,
    controls,
    renderer,
    nowSec,
    wake,
    onWrapShift(shiftX) {
      if (hoverCell) hoverCell.cx += shiftX;
      hoverPos.x += shiftX;
      hoverTarget.x += shiftX;
      shared.uHover.value.x += shiftX;
      shared.uRipple.value.x += shiftX;
      shared.uModeWave.value.x += shiftX;
      if (terrain) terrain.shiftHorizontal(shiftX);
    },
  });

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function drawerOffsetWorldX(targetZoom) {
    if (innerWidth <= 900) return 0;
    const panelPx = innerWidth > 960 && inspectorPanel.isOpen ? 290 : 155;
    return (panelPx / innerWidth) * ((camera.right * 2) / targetZoom);
  }

  function triggerModeWave() {
    if (prefersReducedMotion()) return;
    const z = Math.max(0.25, camera.zoom);
    const halfSpan = Math.hypot((camera.right - camera.left) * 0.5 / z, (camera.top - camera.bottom) * 0.5 / z);
    shared.uModeWave.value.set(controls.target.x, controls.target.z, nowSec(), Math.max(24, halfSpan * 1.15));
    wake(0.95);
  }

  function syncTerrainEthno() {
    if (!terrain) return;
    terrain.setEthnoState({
      enabled: mapMode === 'ethnicity' && !!ethnoLayer,
      layer: ethnoLayer,
      opacity: ethnoOpacity,
      blendMode: ethnoBlend,
      filter: ethnoFilter,
    }, false);
    terrain.setLanguagesState({
      enabled: mapMode === 'languages' && !!languages,
      dataset: languages,
      areaLayer: languagesAreaLayer,
      areaIndex: languagesAreaIndex,
      colorMode: languagesColorMode,
      filter: languagesFilter,
      inspectedCountryId: inspectedLangCountryId,
      showCountryAreas: showLangCountryAreas,
    });
    forceRenderNext = true;
    wake(0.8);
  }

  function syncTerrainLanguages() {
    if (!terrain) return;
    terrain.setLanguagesState({
      enabled: mapMode === 'languages' && !!languages,
      dataset: languages,
      areaLayer: languagesAreaLayer,
      areaIndex: languagesAreaIndex,
      colorMode: languagesColorMode,
      filter: languagesFilter,
      inspectedCountryId: inspectedLangCountryId,
      showCountryAreas: showLangCountryAreas,
    });
    forceRenderNext = true;
    wake(0.8);
  }

  function setBordersOn(next) {
    bordersOn = next;
    hud.setBordersActive(next);
    wake(0.8);
  }

  function setGenomeOverlayActive(enabled) {
    const nextGenome = !!enabled;
    morphTarget = nextGenome ? 1 : 0;
    if (prefersReducedMotion()) {
      morphCurrent = morphTarget;
      morphAnim = null;
    } else if (Math.abs(morphTarget - morphCurrent) > 1e-4) {
      morphAnim = {
        start: nowSec(),
        duration: Math.max(0.28, GENOME_MORPH_SEC * Math.abs(morphTarget - morphCurrent)),
        from: morphCurrent,
        to: morphTarget,
      };
    }
    hud.setGenomeActive(nextGenome);

    if (!nextGenome) {
      hoverGnomadPop = null;
      if (genomeOverlay) {
        genomeOverlay.clearHover();
        genomeOverlay.setSelectedPopulation(-1);
        genomeOverlay.setFilterRegion(-1);
      }
      genomeSidebar.setSelectedPopulation(-1);
      genomeSidebar.setFilterRegion(-1);
    }

    pointerDirty = true;
    forceRenderNext = true;
    wake(GENOME_MORPH_SEC + 0.6);
  }

  function setGenomeEra(nextEra) {
    const normalized = nextEra === 'ancient' ? 'ancient' : 'modern';
    if (normalized === genomeEra) return;
    genomeEra = normalized;
    hoverGnomadPop = null;
    selFocusId = 0;
    hud.setGenomeEraUi(genomeEra);
    hud.setSelectedCountry(null);
    if (genomeOverlay) {
      genomeOverlay.setEraMode(genomeEra);
    }
    genomeSidebar.setEraMode(genomeEra);
    pointerDirty = true;
    forceRenderNext = true;
    wake(1.2);
  }

  function chipLabelForPop(pop) {
    if (pop.datasetKey === 'ancient') {
      return `${pop.fullName} · ${pop.dateLabel}`;
    }
    return pop.countryName ? `${pop.fullName} · ${pop.countryName}` : `${pop.fullName} · ${pop.id}`;
  }

  function selectGenomePopulation(popIdx, fly = true) {
    if (!genome || !genomeOverlay) return;
    const layer = genome.getLayer(genomeEra);
    const pop = layer.populations[popIdx];
    if (!pop) return;

    genomeOverlay.setFilterRegion(-1);
    genomeSidebar.setFilterRegion(-1);
    genomeOverlay.setSelectedPopulation(popIdx);
    genomeSidebar.setSelectedPopulation(popIdx);
    ethnoSidebar.setGenomeDrawerOpen(true);

    selFocusId = pop.countryId || 0;
    hud.setSelectedCountry({
      name: chipLabelForPop(pop),
      hexColor: pop.color,
    });

    if (fly) {
      const targetZoom = clamp(camera.zoom, 1.85, 4.2);
      rig.flyTo(pop.pinX - drawerOffsetWorldX(targetZoom), pop.pinZ, targetZoom);
    }
    pointerDirty = true;
    wake(1.6);
  }

  function selectCrossTimeCohort(targetEra, popIdx) {
    if (!genome || !genomeOverlay) return;
    const normalized = targetEra === 'ancient' ? 'ancient' : 'modern';
    if (genomeEra !== normalized) {
      setGenomeEra(normalized);
    }
    selectGenomePopulation(popIdx, true);
  }

  function filterGenomeRegion(regIdx) {
    if (!genome || !genomeOverlay) return;
    const next = Number.isInteger(regIdx) ? regIdx : -1;
    genomeOverlay.setSelectedPopulation(-1);
    genomeSidebar.setSelectedPopulation(-1);
    genomeOverlay.setFilterRegion(next);
    genomeSidebar.setFilterRegion(next);
    selFocusId = 0;

    if (next >= 0) {
      const layer = genome.getLayer(genomeEra);
      const grp = layer.groups[next];
      const unit = genomeEra === 'ancient' ? 'cohorts' : 'populations';
      hud.setSelectedCountry({
        name: `${grp.short} · ${grp.popCount.toLocaleString()} ${unit}`,
        hexColor: grp.color,
      });
      if (Number.isFinite(grp.geoCx) && Number.isFinite(grp.geoCz)) {
        const targetZoom = clamp(118 / Math.max(grp.geoSpan || 45, 26), 1.15, 2.75);
        rig.flyTo(grp.geoCx - drawerOffsetWorldX(targetZoom), grp.geoCz, targetZoom);
      }
    } else {
      hud.setSelectedCountry(null);
      rig.startResetFlight();
    }
    pointerDirty = true;
    wake(1.5);
  }

  function locatePopulationOnMap(popIdx) {
    if (!genome || !genomeOverlay) return;
    const layer = genome.getLayer(genomeEra);
    const pop = layer.populations[popIdx];
    if (!pop) return;

    const targetZoom = 3.4;
    const destX = pop.wx - drawerOffsetWorldX(targetZoom);
    const destZ = pop.wz;

    genomeOverlay.setLocatedPopulation(pop);
    if (ethnoFilter.familyIdx >= 0 || ethnoFilter.groupId > 0 || (ethnoFilter.groupIds && ethnoFilter.groupIds.size > 0)) {
      ethnoFilter = { familyIdx: -1, groupId: 0, groupIds: null };
      ethnoSidebar.setFilter(ethnoFilter);
    }

    mapMode = 'ethnicity';
    selFocusId = 0;
    ethnoSidebar.setMapMode('ethnicity');
    ethnoSidebar.setDrawerOpen(true);
    setGenomeOverlayActive(false);
    syncTerrainEthno();
    rig.flyTo(destX, destZ, targetZoom);

    shared.uRipple.value.set(pop.wx, pop.wz, nowSec() + 0.35, 1);
    hud.setSelectedCountry({
      name: chipLabelForPop(pop),
      hexColor: pop.color,
    });

    if (ethnoLayer) {
      const gx = clamp(Math.floor(pop.wx + width * 0.5), 0, width - 1);
      const gy = clamp(Math.floor(pop.wz + rows * 0.5), 0, rows - 1);
      const { sigId } = ethnoLayer.sampleAt(0, gx, gy);
      const groups = resolveGroupsAtSignature(sigId, ethnoLayer.dataset);
      if (groups.length > 0) {
        const nearestModern = genome.findNearestPopulationsAtWorldXZ(pop.wx, pop.wz, 1, false, 'modern')[0];
        ethnoSidebar.setInspectedCell({
          countryName: pop.countryName || `${pop.fullName} sampling site`,
          elevation: null,
          groups,
          nearestGenome: nearestModern || null,
        });
      }
    }
    wake(2.2);
  }

  function viewPopulationInGenome(popIdx) {
    if (!genome || !genomeOverlay) return;
    const pop = genome.getLayer('modern').populations[popIdx];
    if (!pop) return;

    genomeOverlay.setLocatedPopulation(null);
    mapMode = 'genome';
    selFocusId = 0;
    resetFocusUniforms();
    ethnoSidebar.setMapMode('genome');
    ethnoSidebar.setGenomeDrawerOpen(true);
    syncTerrainEthno();
    setGenomeOverlayActive(true);
    if (genomeEra !== 'modern') setGenomeEra('modern');

    selectGenomePopulation(popIdx, true);
    wake(2.0);
  }

  function resetFocusUniforms() {
    shared.uFocusCountry.value = 0;
    shared.uFocusAmt.value = 0;
    shared.uLockedAmt.value = 0;
  }

  function clearSelection() {
    let changed = false;
    if (selFocusId) {
      selFocusId = 0;
      changed = true;
    }
    if (genomeOverlay) {
      if (genomeOverlay.selectedPopIdx >= 0 || genomeOverlay.filterRegionIdx >= 0 || genomeOverlay.hasLocatedPop) {
        changed = true;
      }
      genomeOverlay.setSelectedPopulation(-1);
      genomeOverlay.setFilterRegion(-1);
      genomeOverlay.setLocatedPopulation(null);
    }
    genomeSidebar.setSelectedPopulation(-1);
    genomeSidebar.setFilterRegion(-1);
    hud.setSelectedCountry(null);

    if (ethnoFilter.familyIdx >= 0 || ethnoFilter.groupId > 0 || (ethnoFilter.groupIds && ethnoFilter.groupIds.size > 0)) {
      ethnoFilter = { familyIdx: -1, groupId: 0, groupIds: null };
      ethnoSidebar.setFilter(ethnoFilter);
      syncTerrainEthno();
      changed = true;
    }
    let languagesTerrainDirty = false;
    if (languagesFilter.langCode || languagesFilter.familyName || languagesFilter.diversityBand) {
      languagesFilter = { langCode: '', familyName: '', diversityBand: '' };
      languagesSidebar.setFilter(languagesFilter);
      languagesTerrainDirty = true;
      changed = true;
    }
    if (inspectedLangCountryId) {
      inspectedLangCountryId = 0;
      languagesTerrainDirty = true;
      changed = true;
    }
    if (languagesTerrainDirty) {
      syncTerrainLanguages();
    }
    ethnoSidebar.setInspectedCell(null);
    languagesSidebar.setInspectedCountry(null);
    inspectorPanel.hide();
    if (changed) {
      pointerDirty = true;
      wake(1.4);
    }
  }

  function resetView() {
    clearSelection();
    if (rig.startResetFlight()) {
      hoverCell = null;
      hoverAmt.target = 0;
    }
  }

  async function switchEthnoLayer(nextLayerId) {
    const reqId = ++layerRequestSeq;
    ethnoLayerId = nextLayerId;
    selFocusId = 0;
    hud.setSelectedCountry(null);
    resetFocusUniforms();
    ethnoFilter = { familyIdx: -1, groupId: 0, groupIds: null };
    ethnoSidebar.setFilter(ethnoFilter);
    ethnoSidebar.setInspectedCell(null);

    const cached = ethnoStore.getCached(nextLayerId);
    if (!cached) {
      ethnoSidebar.setLoading(true, 'Loading dataset…');
    }
    try {
      const loaded = await ethnoStore.loadLayer(nextLayerId);
      if (reqId !== layerRequestSeq) return;
      ethnoLayer = loaded;
      ethnoSidebar.setActiveLayer(nextLayerId, loaded.dataset);
      knowledgeOverlay.setEthnoDataset(loaded.dataset);
      ethnoInfoPanel.setContext({ dataset: loaded.dataset });
      ethnoSidebar.setLoading(false);
      syncTerrainEthno();
      triggerModeWave();
      pointerDirty = true;
    } catch (err) {
      console.error(err);
      if (reqId === layerRequestSeq) {
        ethnoSidebar.setLoading(true, 'Dataset failed to load.');
      }
    }
  }

  function setMapMode(nextMode) {
    if (nextMode === mapMode) return;
    mapMode = nextMode;
    selFocusId = 0;
    inspectedLangCountryId = 0;
    hud.setSelectedCountry(null);
    resetFocusUniforms();
    languagesSidebar.setInspectedCountry(null);
    ethnoSidebar.setInspectedCell(null);
    inspectorPanel.hide();
    ethnoSidebar.setMapMode(mapMode);

    if (mapMode === 'genome') {
      if (genomeOverlay) genomeOverlay.setLocatedPopulation(null);
      syncTerrainEthno();
      setGenomeOverlayActive(true);
    } else {
      setGenomeOverlayActive(false);
      syncTerrainEthno();
      triggerModeWave();
    }
    pointerDirty = true;
  }

  const inspectorPanel = createInspectorPanel({
    onClose(activeMode) {
      if (activeMode === 'genome') {
        if (genomeOverlay) genomeOverlay.setSelectedPopulation(-1);
        genomeSidebar.setSelectedPopulation(-1);
        selFocusId = 0;
        if (genomeOverlay && genomeOverlay.filterRegionIdx < 0) hud.setSelectedCountry(null);
        wake(0.8);
      } else if (activeMode === 'languages') {
        languagesSidebar.setInspectedCountry(null);
        if (inspectedLangCountryId) {
          inspectedLangCountryId = 0;
          syncTerrainLanguages();
        }
        if (mapMode === 'languages' && selFocusId) {
          selFocusId = 0;
          hud.setSelectedCountry(null);
          wake(1.2);
        }
      } else if (activeMode === 'ethnicity') {
        ethnoSidebar.setInspectedCell(null);
        if (mapMode === 'ethnicity' && selFocusId) {
          selFocusId = 0;
          hud.setSelectedCountry(null);
          wake(1.2);
        }
      } else {
        inspectorPanel.hide();
        if (selFocusId) {
          selFocusId = 0;
          hud.setSelectedCountry(null);
          wake(1.2);
        }
      }
    },
  });

  const terrainSidebar = createTerrainSidebar({
    onCloseDrawer: () => ethnoSidebar.setTerrainDrawerOpen(false),
  });

  const genomeSidebar = createGenomeSidebar({
    inspectorPanel,
    onSelectPopulation: popIdx => selectGenomePopulation(popIdx, true),
    onSelectCrossPopulation: selectCrossTimeCohort,
    onFilterRegion: filterGenomeRegion,
    onCloseDrawer: () => ethnoSidebar.setGenomeDrawerOpen(false),
  });

  const languagesSidebar = createLanguagesSidebar({
    inspectorPanel,
    onColorModeChange(nextColorMode) {
      languagesColorMode = nextColorMode;
      syncTerrainLanguages();
      triggerModeWave();
      pointerDirty = true;
    },
    onFilterChange(nextFilter) {
      languagesFilter = {
        langCode: nextFilter?.langCode || '',
        familyName: nextFilter?.familyName || '',
        diversityBand: nextFilter?.diversityBand || '',
      };
      languagesSidebar.setFilter(languagesFilter);
      syncTerrainLanguages();
      triggerModeWave();
      pointerDirty = true;
    },
    onSelectCountry(rec, fly = true) {
      if (!terrain || !rec) return;
      const c = terrain.countriesById[rec.id];
      if (!c) return;
      if (mapMode !== 'languages') setMapMode('languages');
      selFocusId = rec.id;
      inspectedLangCountryId = rec.id;
      const hexColor = getCountryLanguageHex(rec, languages, languagesColorMode);
      const primLabel = rec.primaryLanguage ? ` · ${rec.primaryLanguage.name}` : '';
      hud.setSelectedCountry({ name: `${rec.name}${primLabel}`, hexColor });
      languagesSidebar.setInspectedCountry(rec);
      syncTerrainLanguages();
      if (fly && c.cellCount > 0 && Number.isFinite(c.cx) && Number.isFinite(c.cz)) {
        shared.uRipple.value.set(c.cx, c.cz, nowSec(), 1);
        const targetZoom = c.cellCount > 80000 ? 1.55 : c.cellCount > 12000 ? 2.4 : c.cellCount > 1500 ? 3.8 : 5.6;
        rig.flyTo(c.cx - drawerOffsetWorldX(targetZoom), c.cz, targetZoom);
      }
      pointerDirty = true;
      wake(2.2);
    },
    onToggleCountryAreas(nextShow) {
      showLangCountryAreas = !!nextShow;
      syncTerrainLanguages();
      pointerDirty = true;
      wake(1.0);
    },
    onOpenLanguageGuide(langCode) {
      if (langCode) languageInfoPanel.openLanguage(langCode);
    },
    onCloseDrawer: () => ethnoSidebar.setLanguagesDrawerOpen(false),
  });

  function setKnowledgeOpen(open) {
    const next = !!open;
    knowledgeOverlay.setOpen(next);
    ethnoSidebar.setKnowledgeActive(next);
    if (!next) {
      pointerDirty = true;
      forceRenderNext = true;
      wake(0.8);
    }
  }

  function showLanguageOnMap(langCode) {
    if (!languages || !langCode) return;
    setKnowledgeOpen(false);
    if (mapMode !== 'languages') {
      setMapMode('languages');
    }
    ethnoSidebar.setLanguagesDrawerOpen(true);
    selFocusId = 0;
    inspectedLangCountryId = 0;
    resetFocusUniforms();
    languagesSidebar.setInspectedCountry(null);
    languagesFilter = { langCode, familyName: '', diversityBand: '' };
    languagesSidebar.setFilter(languagesFilter);
    syncTerrainLanguages();
    triggerModeWave();

    const langInfo = languages.languages[langCode];
    const matchedCountries = languages.getCountriesForLanguage(langCode);
    const anchorCountry = matchedCountries[0]?.country || null;
    if (langInfo) {
      hud.setSelectedCountry({
        name: `${langInfo.name} · ${matchedCountries.length} ${matchedCountries.length === 1 ? 'country' : 'countries'}`,
        hexColor: langInfo.color,
      });
    }
    if (anchorCountry && terrain?.countriesById[anchorCountry.id]) {
      const c = terrain.countriesById[anchorCountry.id];
      if (c.cellCount > 0 && Number.isFinite(c.cx) && Number.isFinite(c.cz)) {
        shared.uRipple.value.set(c.cx, c.cz, nowSec(), 1);
        const targetZoom = matchedCountries.length > 8 ? 1.45 : c.cellCount > 40000 ? 1.7 : 2.6;
        rig.flyTo(c.cx - drawerOffsetWorldX(targetZoom), c.cz, targetZoom);
      }
    }
    pointerDirty = true;
    wake(2.2);
  }

  const languageInfoPanel = createLanguageInfoPanel({
    onShowOnMap: showLanguageOnMap,
    onSelectCountry(rec) {
      if (!rec) return;
      setKnowledgeOpen(false);
      if (mapMode !== 'languages') setMapMode('languages');
      ethnoSidebar.setLanguagesDrawerOpen(true);
      const c = terrain?.countriesById[rec.id];
      if (!c) return;
      selFocusId = rec.id;
      inspectedLangCountryId = rec.id;
      const hexColor = getCountryLanguageHex(rec, languages, languagesColorMode);
      const primLabel = rec.primaryLanguage ? ` · ${rec.primaryLanguage.name}` : '';
      hud.setSelectedCountry({ name: `${rec.name}${primLabel}`, hexColor });
      languagesSidebar.setInspectedCountry(rec);
      syncTerrainLanguages();
      if (c.cellCount > 0 && Number.isFinite(c.cx) && Number.isFinite(c.cz)) {
        shared.uRipple.value.set(c.cx, c.cz, nowSec(), 1);
        const targetZoom = c.cellCount > 80000 ? 1.55 : c.cellCount > 12000 ? 2.4 : c.cellCount > 1500 ? 3.8 : 5.6;
        rig.flyTo(c.cx - drawerOffsetWorldX(targetZoom), c.cz, targetZoom);
      }
      pointerDirty = true;
      wake(2.2);
    },
  });

  function focusEthnoGroupOnMap(gid) {
    if (!ethnoLayer || !gid) return;
    const g = hydrateGroup(gid, ethnoLayer.dataset);
    if (!g) return;
    setKnowledgeOpen(false);
    if (mapMode !== 'ethnicity') setMapMode('ethnicity');
    ethnoSidebar.setDrawerOpen(true);
    if (genomeOverlay) genomeOverlay.setLocatedPopulation(null);
    if (ethnoFilter.familyIdx >= 0 || ethnoFilter.groupId > 0 || (ethnoFilter.groupIds && ethnoFilter.groupIds.size > 0)) {
      ethnoFilter = { familyIdx: -1, groupId: 0, groupIds: null };
      ethnoSidebar.setFilter(ethnoFilter);
      syncTerrainEthno();
    }
    selFocusId = gid;
    hud.setSelectedCountry({ name: g.name, hexColor: g.color });
    const nearestGenome =
      genome && Number.isFinite(g.cx) && Number.isFinite(g.cz)
        ? genome.findNearestPopulationsAtWorldXZ(g.cx, g.cz, 1, false, 'modern')[0]
        : null;
    ethnoSidebar.setInspectedCell({
      countryName: g.macroarea || '',
      elevation: null,
      groups: [g],
      nearestGenome,
    });
    if (Number.isFinite(g.cx) && Number.isFinite(g.cz)) {
      shared.uRipple.value.set(g.cx, g.cz, nowSec(), 1);
      const targetZoom = g.voxels > 25000 ? 2.1 : g.voxels > 4500 ? 3.4 : 5.4;
      const drawerShift = innerWidth > 800 ? (145 / innerWidth) * (camera.right * 2 / targetZoom) : 0;
      rig.flyTo(g.cx - drawerShift, g.cz, targetZoom);
    }
    pointerDirty = true;
    wake(2.2);
  }

  function showEthnoOnMap(dossier) {
    if (!dossier || !ethnoLayer) return;
    setKnowledgeOpen(false);
    if (mapMode !== 'ethnicity') setMapMode('ethnicity');
    ethnoSidebar.setDrawerOpen(true);
    if (genomeOverlay) genomeOverlay.setLocatedPopulation(null);

    const gids = dossier.mappedGroupIds;
    if (!gids || gids.size === 0) return;

    if (gids.size === 1) {
      focusEthnoGroupOnMap([...gids][0]);
      return;
    }

    selFocusId = 0;
    resetFocusUniforms();
    ethnoFilter = { familyIdx: -1, groupId: 0, groupIds: new Set(gids) };
    ethnoSidebar.setFilter(ethnoFilter);
    syncTerrainEthno();
    triggerModeWave();

    hud.setSelectedCountry({
      name: `${dossier.name} · ${gids.size} mapped groups`,
      hexColor: dossier.color,
    });
    if (dossier.mappedSubgroups && dossier.mappedSubgroups.length > 0) {
      ethnoSidebar.setInspectedCell({
        countryName: `${dossier.name} · ${dossier.region}`,
        elevation: null,
        groups: dossier.mappedSubgroups.slice(0, 14),
      });
    }
    if (Number.isFinite(dossier.anchorCx) && Number.isFinite(dossier.anchorCz)) {
      shared.uRipple.value.set(dossier.anchorCx, dossier.anchorCz, nowSec(), 1);
      const targetZoom = gids.size > 10 ? 1.55 : gids.size > 3 ? 2.0 : 2.6;
      rig.flyTo(dossier.anchorCx - drawerOffsetWorldX(targetZoom), dossier.anchorCz, targetZoom);
    }
    pointerDirty = true;
    wake(2.2);
  }

  const ethnoInfoPanel = createEthnoInfoPanel({
    onShowOnMap: showEthnoOnMap,
    onSelectSubgroup: focusEthnoGroupOnMap,
    onOpenGenomeCohort(popIdx) {
      setKnowledgeOpen(false);
      viewPopulationInGenome(popIdx);
    },
    onOpenLanguageGuide(langCode) {
      if (langCode) languageInfoPanel.openLanguage(langCode);
    },
  });

  const knowledgeOverlay = createKnowledgeOverlay({
    onSelectLanguage(langCode) {
      languageInfoPanel.openLanguage(langCode);
    },
    onSelectEthnoGuide(guideId) {
      ethnoInfoPanel.openGuide(guideId, null);
    },
    onSelectEthnoGroup(gid) {
      if (!ethnoLayer) return;
      const g = hydrateGroup(gid, ethnoLayer.dataset);
      if (g) ethnoInfoPanel.openGroup(g);
    },
    onClose() {
      ethnoSidebar.setKnowledgeActive(false);
      pointerDirty = true;
      forceRenderNext = true;
      wake(0.8);
    },
  });

  const ethnoSidebar = createEthnoSidebar({
    inspectorPanel,
    onMapModeChange: setMapMode,
    onLayerChange: switchEthnoLayer,
    onFilterChange(nextFilter) {
      ethnoFilter = { familyIdx: -1, groupId: 0, groupIds: null, ...nextFilter };
      ethnoSidebar.setFilter(ethnoFilter);
      if (ethnoFilter.familyIdx >= 0 && ethnoLayer) {
        selFocusId = 0;
        resetFocusUniforms();
        const fam = ethnoLayer.dataset.families[ethnoFilter.familyIdx];
        if (fam) {
          const count = fam.groups || 0;
          const unit = ethnoLayer.dataset.meta?.isIndigenous
            ? (count === 1 ? 'territory' : 'territories')
            : (count === 1 ? 'group' : 'groups');
          hud.setSelectedCountry({
            name: `${fam.name} · ${count.toLocaleString()} ${unit}`,
            hexColor: fam.color,
          });
        }
      } else if (!selFocusId && !ethnoFilter.groupId && !(ethnoFilter.groupIds && ethnoFilter.groupIds.size > 0)) {
        hud.setSelectedCountry(null);
      }
      syncTerrainEthno();
      triggerModeWave();
    },
    onSelectSearchGroup: focusEthnoGroupOnMap,
    onOpenEthnoGuide(gid) {
      if (!ethnoLayer) return;
      const g = hydrateGroup(gid, ethnoLayer.dataset);
      if (g) ethnoInfoPanel.openGroup(g);
    },
    onTerrainDrawerToggle: open => terrainSidebar.setOpen(open),
    onGenomeDrawerToggle: open => genomeSidebar.setOpen(open),
    onLanguagesDrawerToggle: open => languagesSidebar.setOpen(open),
    onKnowledgeToggle: open => setKnowledgeOpen(open),
  });

  const hud = createHud({
    onZoomIn: () => rig.zoomTo(rig.zoomGoal * 1.85, null, true),
    onZoomOut: () => rig.zoomTo(rig.zoomGoal / 1.85, null, true),
    onReset: resetView,
    onToggleBorders: () => setBordersOn(!bordersOn),
    onClearSelection: clearSelection,
    onEraChange: setGenomeEra,
  });

  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    hud.showStatus('Graphics context paused. Restoring view…');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    hud.hideStatus();
    wake(1.5);
  });

  controls.addEventListener('start', () => {
    rig.cancelResetFlight();
    rig.clearZoomAnchor();
    wake(1.2);
  });
  controls.addEventListener('change', () => wake(1.2));

  // Pointer, wheel & keyboard input
  const pointer = new THREE.Vector2();
  const tmpNdc = new THREE.Vector2();
  const pointerPx = { x: 0, y: 0 };
  let pointerInside = false;
  let pointerDirty = false;
  let dragStart = null;
  const toNdc = (e, out = tmpNdc) => out.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);

  function activePlateLiftCells(cid) {
    if (!cid || cid !== shared.uFocusCountry.value) return 0;
    return shared.uFocusAmt.value * shared.uPlateLift.value * lerp(1.0, 1.28, shared.uLockedAmt.value);
  }

  function pick(ndc) {
    if (!terrain) return null;
    const { origin, direction } = rig.rayFromNdc(ndc);
    return terrain.pickRay(origin, direction, selFocusId, activePlateLiftCells);
  }

  function lockFocus(cell) {
    const fid = cell.focusId || 0;
    if (!fid || selFocusId === fid) return;
    selFocusId = fid;
    if (genomeOverlay) genomeOverlay.setLocatedPopulation(null);
    terrain.samplePush(cell.cx, cell.cz, selFocusId, tmpPush);
    shared.uRipple.value.set(cell.cx + tmpPush.x, cell.cz + tmpPush.y, nowSec(), 1);
    if (mapMode === 'ethnicity' && ethnoLayer) {
      if (ethnoFilter.familyIdx >= 0 || ethnoFilter.groupId > 0 || (ethnoFilter.groupIds && ethnoFilter.groupIds.size > 0)) {
        ethnoFilter = { familyIdx: -1, groupId: 0, groupIds: null };
        ethnoSidebar.setFilter(ethnoFilter);
        syncTerrainEthno();
      }
      const g = hydrateGroup(selFocusId, ethnoLayer.dataset);
      hud.setSelectedCountry(g ? { name: g.name, hexColor: g.color } : null);
    } else if (mapMode === 'languages' && languages) {
      const rec = languages.getByCountryId(selFocusId);
      if (rec) {
        const hexColor = getCountryLanguageHex(rec, languages, languagesColorMode);
        const primLabel = rec.primaryLanguage ? ` · ${rec.primaryLanguage.name}` : '';
        hud.setSelectedCountry({ name: `${rec.name}${primLabel}`, hexColor });
      } else {
        hud.setSelectedCountry(terrain.countriesById[selFocusId] || null);
      }
    } else {
      hud.setSelectedCountry(terrain.countriesById[selFocusId] || null);
    }
    wake(2.2);
  }

  function inspectEthnoCell(cell) {
    if (!ethnoLayer || !cell) return;
    const { sigId } = ethnoLayer.sampleAt(cell.lvl, cell.gx, cell.gy);
    const groups = resolveGroupsAtSignature(sigId, ethnoLayer.dataset);
    const country = cell.countryId ? terrain.countriesById[cell.countryId] : null;
    ethnoSidebar.setInspectedCell({
      countryName: country ? country.name : '',
      elevation: cell.elevation,
      groups,
    });
    wake(1.8);
  }

  function inspectTerrainCell(cell) {
    if (!terrain || !cell || !cell.countryId) return;
    const country = terrain.countriesById[cell.countryId];
    if (!country) return;
    const biome = biomes[cell.cover] || { name: 'Land', color: '#6b7f5a' };
    const band = elevationBandFor(cell.elevation);
    inspectorPanel.setTerrainSelection({
      country,
      countryColor: COUNTRY_PALETTE[country.color] || '#e06828',
      elevation: cell.elevation,
      bandName: band.name,
      biomeName: biome.name,
      biomeColor: altitudeTintHex(biome.color, cell.elevation),
    });
    wake(1.4);
  }

  mapEl.addEventListener('wheel', e => {
    e.preventDefault();
    e.stopPropagation();
    const delta = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    rig.zoomTo(rig.zoomGoal * Math.exp(-clamp(delta, -300, 300) * 0.0018), toNdc(e, tmpNdc), false);
  }, { capture: true, passive: false });

  canvas.addEventListener('pointermove', e => {
    if (dragStart && e.buttons === 0) dragStart = null;
    toNdc(e, pointer);
    pointerPx.x = e.clientX;
    pointerPx.y = e.clientY;
    pointerInside = true;
    pointerDirty = true;
    wake(0.8);
  });
  canvas.addEventListener('pointerleave', () => {
    pointerInside = false;
    pointerDirty = true;
    wake(0.8);
  });
  canvas.addEventListener('pointerdown', e => {
    rig.cancelResetFlight();
    rig.clearZoomAnchor();
    dragStart = { x: e.clientX, y: e.clientY };
    wake(0.8);
  });
  addEventListener('pointerup', e => {
    if (!dragStart) return;
    const prev = dragStart;
    dragStart = null;
    pointerDirty = true;
    wake(0.8);
    if (e.target !== canvas || e.button !== 0) return;
    if (Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 5) return;

    const ndc = toNdc(e, tmpNdc);

    // Map-First Genome mode click: pick a 3D pin OR click any country to select a cohort inside it
    if (mapMode === 'genome' && genomeOverlay && genome) {
      const popHit = genomeOverlay.pickPopulation(ndc, camera, morphCurrent);
      if (popHit) {
        selectGenomePopulation(popHit.idx, false);
        wake(1.4);
        return;
      }
      const cell = pick(ndc);
      if (cell) {
        const idx = genome.findPopulationForCountry(
          cell.countryId,
          cell.cx,
          cell.cz,
          genomeEra,
          genomeOverlay.filterRegionIdx,
        );
        if (idx >= 0) {
          selectGenomePopulation(idx, false);
          wake(1.4);
          return;
        }
      }
      genomeOverlay.setSelectedPopulation(-1);
      genomeSidebar.setSelectedPopulation(-1);
      selFocusId = 0;
      if (genomeOverlay.filterRegionIdx < 0) hud.setSelectedCountry(null);
      wake(1.2);
      return;
    }

    const cell = pick(ndc);
    if (mapMode === 'ethnicity') {
      if (cell && cell.focusId) {
        lockFocus(cell);
        inspectEthnoCell(cell);
      } else if (selFocusId || (genomeOverlay && genomeOverlay.hasLocatedPop)) {
        clearSelection();
      } else {
        ethnoSidebar.setInspectedCell(null);
      }
    } else if (mapMode === 'languages') {
      if (cell && cell.focusId) {
        lockFocus(cell);
        const rec = languages ? languages.getByCountryId(cell.countryId) : null;
        if (rec) {
          const prevInspected = inspectedLangCountryId;
          inspectedLangCountryId = rec.id;
          languagesSidebar.setInspectedCountry(rec);
          if (prevInspected !== inspectedLangCountryId) {
            syncTerrainLanguages();
          }
        }
      } else if (selFocusId || inspectedLangCountryId || languagesFilter.langCode || languagesFilter.familyName || languagesFilter.diversityBand) {
        clearSelection();
      } else {
        languagesSidebar.setInspectedCountry(null);
      }
    } else if (cell && cell.focusId) {
      lockFocus(cell);
      inspectTerrainCell(cell);
    } else {
      clearSelection();
    }
  });
  addEventListener('pointercancel', () => { dragStart = null; pointerDirty = true; wake(0.6); });
  addEventListener('blur', () => { dragStart = null; pointerInside = false; pointerDirty = true; wake(0.6); });

  canvas.addEventListener('dblclick', e => rig.zoomTo(rig.zoomGoal * 2.4, toNdc(e, tmpNdc), true));
  addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === 'Escape') {
      if (ethnoInfoPanel.isOpen) {
        ethnoInfoPanel.close();
        return;
      }
      if (languageInfoPanel.isOpen) {
        languageInfoPanel.close();
        return;
      }
      if (knowledgeOverlay.isOpen) {
        setKnowledgeOpen(false);
        return;
      }
      clearSelection();
      return;
    }
    if (e.key === '5' || e.key === 'k' || e.key === 'K') {
      if (ethnoInfoPanel.isOpen) ethnoInfoPanel.close();
      if (languageInfoPanel.isOpen) languageInfoPanel.close();
      setKnowledgeOpen(!knowledgeOverlay.isOpen);
      return;
    }
    if (ethnoInfoPanel.isOpen || languageInfoPanel.isOpen || knowledgeOverlay.isOpen) {
      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        ethnoInfoPanel.close();
        languageInfoPanel.close();
        setKnowledgeOpen(false);
        if (e.key === '1') setMapMode('ethnicity');
        else if (e.key === '2') setMapMode('terrain');
        else if (e.key === '3') setMapMode('genome');
        else if (e.key === '4') setMapMode('languages');
      }
      return;
    }
    if (e.key === '+' || e.key === '=') rig.zoomTo(rig.zoomGoal * 1.85, null, true);
    else if (e.key === '-' || e.key === '_') rig.zoomTo(rig.zoomGoal / 1.85, null, true);
    else if (e.key === '0') resetView();
    else if (e.key === '1') setMapMode('ethnicity');
    else if (e.key === '2') setMapMode('terrain');
    else if (e.key === '3' || e.key === 'g' || e.key === 'G') setMapMode(mapMode === 'genome' ? 'ethnicity' : 'genome');
    else if (e.key === '4' || e.key === 'l' || e.key === 'L') setMapMode(mapMode === 'languages' ? 'ethnicity' : 'languages');
    else if (mapMode === 'genome' && (e.key === 'm' || e.key === 'M')) setGenomeEra('modern');
    else if (mapMode === 'genome' && (e.key === 'a' || e.key === 'A')) setGenomeEra('ancient');
    else if (e.key === 'b' || e.key === 'B') setBordersOn(!bordersOn);
    else if (e.key.startsWith('Arrow')) wake(1.2);
  });

  function afterSoftwareDraw(cb) {
    const gl = renderer.getContext();
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        setTimeout(cb, 80);
      }
    };
    setTimeout(poll, 5);
  }

  function frame() {
    rafId = 0;
    inFrame = true;
    const time = nowSec();
    const dt = clamp(time - lastFrameSec, 1 / 240, 1 / 20);
    lastFrameSec = time;
    shared.uTime.value = time;

    if (morphAnim) {
      const rawT = clamp((time - morphAnim.start) / morphAnim.duration, 0, 1);
      morphCurrent = lerp(morphAnim.from, morphAnim.to, easeInOutCubic(rawT));
      if (rawT >= 1) {
        morphCurrent = morphAnim.to;
        morphAnim = null;
      }
    }
    const morphDiff = Math.abs(morphTarget - morphCurrent);
    shared.uGenomeMorph.value = morphCurrent;

    const cam = rig.step(dt, time);
    let didRender = false;
    let keepAnimating = false;

    if (terrain) {
      const terrainActive = terrain.update({
        zoom: camera.zoom,
        zoomGoal: rig.zoomGoal,
        zooming: cam.zoomingFast,
        center: controls.target,
        focus: rig.focusWorld,
        halfX: cam.halfX,
        halfZ: cam.halfZ,
        time,
        forceBase: cam.inResetFlight,
      });

      let cell = hoverCell;
      if (mapMode === 'genome') {
        if (!pointerInside || dragStart || cam.inFlight || cam.zoomingFast) {
          hoverGnomadPop = null;
          if (genomeOverlay) genomeOverlay.clearHover();
          cell = null;
          pointerDirty = false;
        } else if (pointerDirty || cam.cameraMoved || terrainActive) {
          const hit = genomeOverlay ? genomeOverlay.pickPopulation(pointer, camera, morphCurrent) : null;
          hoverGnomadPop = hit ? hit.pop : null;
          cell = hoverGnomadPop ? null : pick(pointer);
          pointerDirty = false;
        }
      } else {
        hoverGnomadPop = null;
        if (genomeOverlay && genomeOverlay.hoveredPopIdx >= 0) genomeOverlay.clearHover();
        if (!pointerInside || cam.inFlight || cam.zoomingFast) {
          cell = null;
          pointerDirty = false;
        } else if (!dragStart) {
          if (
            pointerDirty ||
            cam.cameraMoved ||
            terrainActive ||
            shared.uFocusAmt.value > 0.01 ||
            shared.uPushWeightCurr.value > 0.006 ||
            shared.uPushWeightPrev.value > 0.006
          ) {
            cell = pick(pointer);
            pointerDirty = false;
          }
        }
      }

      if (cell?.key !== hoverCell?.key) {
        if (cell && (!hoverCell || hoverAmt.x < 0.05)) {
          terrain.samplePush(cell.cx, cell.cz, cell.focusId || 0, tmpPush);
          hoverPos.set(cell.cx + tmpPush.x, cell.cz + tmpPush.y);
        }
        if (cell && hoverCell) hoverAmt.v += 2.2;
        hoverCell = cell;
        if (cell) {
          if (mapMode === 'ethnicity' && ethnoLayer) {
            const primaryGid = cell.focusId || 0;
            const g = primaryGid ? ethnoLayer.dataset.groups[primaryGid - 1] : null;
            tmpColor.set(g ? g[6] : '#b79be8');
          } else if (mapMode === 'languages' && languages) {
            const inInspected =
              showLangCountryAreas &&
              inspectedLangCountryId > 0 &&
              cell.countryId === inspectedLangCountryId &&
              languagesColorMode !== 'diversity';
            let swatchHex = '';
            if ((languagesColorMode === 'areas' || inInspected) && languagesAreaLayer) {
              const { primaryIdx, secondaryIdx } = languagesAreaLayer.sampleAt(cell.lvl, cell.gx, cell.gy);
              const local = resolveLocalSpokenLanguages(primaryIdx, secondaryIdx, languagesAreaLayer, languages)[0];
              if (local) swatchHex = local.color;
            }
            if (!swatchHex) {
              const rec = cell.countryId ? languages.getByCountryId(cell.countryId) : null;
              swatchHex = getCountryLanguageHex(rec, languages, languagesColorMode);
            }
            tmpColor.set(swatchHex);
          } else {
            tmpColor.set(altitudeTintHex(biomes[cell.cover].color, cell.elevation));
          }
        }
      }

      if (mapMode === 'genome') {
        canvas.style.cursor = hoverGnomadPop || hoverCell ? 'pointer' : (selFocusId ? 'zoom-out' : '');
      } else {
        canvas.style.cursor = hoverCell ? 'pointer' : (selFocusId ? 'zoom-out' : '');
      }

      hoverAmt.target = hoverCell && mapMode !== 'genome' ? 1 : 0;
      if (hoverCell && mapMode !== 'genome') {
        terrain.samplePush(hoverCell.cx, hoverCell.cz, hoverCell.focusId || 0, tmpPush);
        hoverTarget.set(hoverCell.cx + tmpPush.x, hoverCell.cz + tmpPush.y);
        hoverPos.lerp(hoverTarget, damp(dt, 28));
      }
      shared.uHover.value.copy(hoverPos);
      shared.uHoverAmt.value = Math.max(0, hoverAmt.step(dt));

      // Unified hover isolation, plate lift, harmonic parting, and click-to-lock
      // Disabled in Genome Map mode so terrain stays completely stationary under pins & DNA arcs
      let targetFocusId = 0;
      let lockedTarget = 0;
      if (mapMode !== 'genome') {
        targetFocusId = selFocusId || (hoverCell?.focusId || 0);
        lockedTarget = selFocusId > 0 ? 1 : 0;
      }

      if (targetFocusId > 0) shared.uFocusCountry.value = targetFocusId;

      const focusTarget = targetFocusId > 0 ? 1 : 0;
      const seamTarget = bordersOn ? 1 : 0;

      shared.uFocusAmt.value = lerp(shared.uFocusAmt.value, focusTarget, damp(dt, targetFocusId > 0 ? 11 : 7.5));
      if (focusTarget === 0 && shared.uFocusAmt.value < 0.008) {
        shared.uFocusAmt.value = 0;
        shared.uFocusCountry.value = 0;
      }
      shared.uLockedAmt.value = lerp(shared.uLockedAmt.value, lockedTarget, damp(dt, 12));
      if (Math.abs(shared.uLockedAmt.value - lockedTarget) < 0.005) shared.uLockedAmt.value = lockedTarget;

      shared.uBorderSeam.value = lerp(shared.uBorderSeam.value, seamTarget, damp(dt, 12));
      if (Math.abs(shared.uBorderSeam.value - seamTarget) < 0.004) shared.uBorderSeam.value = seamTarget;

      const hoverDetail = clamp(Math.log(Math.max(1, camera.zoom)) / Math.log(MAX_ZOOM), 0, 1);
      const zoomedOutWeight = Math.pow(1 - hoverDetail, 1.35);
      shared.uHoverCore.value = lerp(0.58, 1.45, zoomedOutWeight);
      shared.uHoverSpread.value = lerp(1.6, 4.4, zoomedOutWeight);
      shared.uHoverScale.value = lerp(0.16, 0.44, zoomedOutWeight);
      shared.uHoverLift.value = lerp(0.85, 2.2, zoomedOutWeight);

      const activeFocusId = shared.uFocusCountry.value;
      let focusIsEnclave = false;
      let focusCx = NaN;
      let focusCz = NaN;
      if (activeFocusId > 0) {
        if (mapMode === 'ethnicity' && ethnoLayer) {
          const g = ethnoLayer.dataset.groups[activeFocusId - 1];
          if (g && g[7] > 0) {
            focusIsEnclave = g[7] < 450;
            focusCx = g[8];
            focusCz = g[9];
          }
        } else {
          focusIsEnclave = terrain.isEnclave(activeFocusId);
          const entry = terrain.countriesById[activeFocusId];
          if (entry && entry.cellCount > 0) {
            focusCx = entry.cx;
            focusCz = entry.cz;
          }
        }
      }

      const plateLiftTarget = focusIsEnclave ? lerp(0.95, 2.75, zoomedOutWeight) : lerp(0.55, 1.65, zoomedOutWeight);
      shared.uPlateLift.value = lerp(shared.uPlateLift.value, plateLiftTarget, damp(dt, 14));

      if (Number.isFinite(focusCx) && Number.isFinite(focusCz)) {
        const kCenter = shared.uFocusAmt.value < 0.12 ? 1 : damp(dt, 14);
        let dcx = focusCx - shared.uFocusCenter.value.x;
        dcx -= Math.round(dcx / width) * width;
        shared.uFocusCenter.value.x += dcx * kCenter;
        shared.uFocusCenter.value.y = lerp(shared.uFocusCenter.value.y, focusCz, kCenter);
      }

      const basePush = lerp(0.65, 2.35, zoomedOutWeight) * lerp(1.0, 1.28, shared.uLockedAmt.value);
      const pushSettling = terrain.updatePush(dt, targetFocusId, basePush);

      const pulse = 0.9 + 0.1 * Math.sin(time * 4.2);
      hoverHalo.visible = shared.uHoverAmt.value > 0.01 && !!hoverCell && mapMode !== 'genome';
      if (hoverHalo.visible) {
        const s = hoverCell.scale;
        const bs = hoverCell.baseScale || s;
        const pLift = activePlateLiftCells(hoverCell.focusId);
        hoverHalo.position.set(
          hoverPos.x,
          hoverCell.top + (pLift + shared.uHoverLift.value * 0.22 * shared.uHoverAmt.value) / bs + 0.04,
          hoverPos.y,
        );
        hoverHalo.scale.setScalar((lerp(2.2, 6.2, zoomedOutWeight) + 0.25 * pulse) / s);
        hoverHalo.material.opacity = lerp(0.24, 0.34, zoomedOutWeight) * pulse * Math.min(1, shared.uHoverAmt.value);
        hoverHalo.material.color.copy(tmpColor);
      }

      let overlayAnimating = false;
      if (genomeOverlay) {
        const res = genomeOverlay.update({
          morph: morphCurrent,
          camera,
          targetX: controls.target.x,
          terrainLevel: terrain.currentLevel,
          dt,
          time,
        });
        overlayAnimating = !!(res && res.animating);
      }

      hud.updateScale(controls.target.z, terrain.scale, {
        morph: morphCurrent,
        genomeLayer: genome ? genome.getLayer(genomeEra) : null,
      });

      tooltip.update({
        cell: hoverCell,
        gnomadPop: hoverGnomadPop,
        countriesById: terrain.countriesById,
        ethnoLayer: mapMode === 'ethnicity' ? ethnoLayer : null,
        languages: mapMode === 'languages' ? languages : null,
        languagesColorMode,
        languagesAreaLayer: mapMode === 'languages' ? languagesAreaLayer : null,
        languagesAreaIndex: mapMode === 'languages' ? languagesAreaIndex : null,
        inspectedLangCountryId,
        showLangCountryAreas,
        genome: mapMode === 'genome' ? genome : null,
        pointerPx,
        visible: pointerInside && !dragStart && !cam.inFlight && !cam.zoomingFast,
        dt,
      });

      const settlingModes =
        pushSettling ||
        overlayAnimating ||
        morphDiff > 1e-4 ||
        Math.abs(shared.uBorderSeam.value - seamTarget) > 0.004 ||
        Math.abs(shared.uFocusAmt.value - focusTarget) > 0.005 ||
        Math.abs(shared.uLockedAmt.value - lockedTarget) > 0.005;

      keepAnimating =
        cam.cameraMoved ||
        terrainActive ||
        cam.zoomSettling ||
        time < awakeUntil ||
        cam.inFlight ||
        !hoverAmt.settled ||
        settlingModes ||
        shared.uFocusAmt.value > 0.005 ||
        hoverHalo.visible ||
        (mapMode === 'genome' && genomeOverlay && (genomeOverlay.hoveredPopIdx >= 0 || genomeOverlay.selectedPopIdx >= 0)) ||
        time - shared.uRipple.value.z < 3 ||
        time - shared.uModeWave.value.z < 0.75 ||
        time - terrain.appearTime < 1.2;

      if (keepAnimating || forceRenderNext) {
        forceRenderNext = false;
        renderer.render(scene, camera);
        didRender = true;
      }
    } else if (time < awakeUntil || forceRenderNext) {
      forceRenderNext = false;
      renderer.render(scene, camera);
      didRender = true;
      keepAnimating = time < awakeUntil;
    }

    inFrame = false;

    if (keepAnimating) {
      if (isSoftwareGl && didRender) {
        swBusy = true;
        afterSoftwareDraw(() => {
          swBusy = false;
          ensureLoop(false);
        });
      } else {
        ensureLoop(false);
      }
    }
  }

  const handleResize = () => {
    rig.resize();
    tooltip.markSizeDirty();
    forceRenderNext = true;
  };
  addEventListener('resize', handleResize);
  handleResize();
  rig.setPose();

  const [loadedTerrain, loadedEthno, loadedGenome, loadedLanguages, loadedLangRegions] = await Promise.all([
    createTerrain(scene),
    ethnoStore.loadLayer(ethnoLayerId),
    loadGenomeAtlas(),
    loadLanguagesAtlas(),
    loadLanguageRegionsLayer(),
    loadEthnoGuides(),
  ]);
  terrain = loadedTerrain;
  ethnoLayer = loadedEthno;
  genome = loadedGenome;
  languages = loadedLanguages;

  // Bind Languages sub-national area layer to the dedicated hybrid Census Admin-1 + IMB 2026 pyramid
  languagesAreaLayer = loadedLangRegions;
  languagesAreaIndex = buildLanguageAreaIndex(languages, languagesAreaLayer);
  terrain.bindLanguageAreaPresence(languagesAreaLayer, languagesAreaIndex);

  // Bind all Modern & Ancient cohorts to their real underlying Country & terrain surface elevation
  genome.bindTerrain(terrain);
  genomeSidebar.setData(genome);
  genomeSidebar.setEraMode(genomeEra);
  hud.setGenomeEraUi(genomeEra);
  languagesSidebar.setData(languages);
  languagesSidebar.setAreaIndex(languagesAreaIndex);
  languagesSidebar.setShowCountryAreas(showLangCountryAreas);
  languagesSidebar.setColorMode(languagesColorMode);
  knowledgeOverlay.setLanguagesData(languages);
  knowledgeOverlay.setEthnoDataset(ethnoLayer.dataset);
  languageInfoPanel.setData(languages);
  ethnoInfoPanel.setContext({
    dataset: ethnoLayer.dataset,
    genome,
    languages,
  });

  genomeOverlay = createGenomeOverlay({
    scene,
    genome,
    onSelectPopulation(pop, idx) {
      genomeSidebar.setSelectedPopulation(idx);
      hud.setSelectedCountry({
        name: chipLabelForPop(pop),
        hexColor: pop.color,
      });
      wake(1.2);
    },
  });

  ethnoSidebar.setMapMode(mapMode);
  ethnoSidebar.setActiveLayer(ethnoLayerId, ethnoLayer.dataset);
  syncTerrainEthno();
  if (!isSoftwareGl) terrain.prewarm(renderer, camera);

  hud.hideStatus();
  forceRenderNext = true;
  wake(2.8);
}

start().catch(error => {
  console.error(error);
  const el = document.querySelector('#status span');
  if (el) el.textContent = 'The map could not load. Check WebGL support and reload.';
});
