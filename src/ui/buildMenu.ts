import {
  BUILDING_DISPLAY_NAMES,
  BUILDING_SHORT_NAMES,
  BUILDINGS_CONFIG,
  getBuildableBuildingsForPlanet,
  getBuildingDefinition,
  MAP_ECONOMY_CONFIG,
  type BuildingTypeId
} from '../config';
import { TEAM_COLOR_PRESETS, type TeamColorPreset } from '../config/themes';
import {
  countEarthRadars,
  countMoonMiners,
  countMoonRadars,
  getRadarOutpostBuildingCounts,
  isBuildingAllowedInRadarOutpost
} from '../map/zones';
import { renderBuildingMenuIconUrl } from '../render/buildingSprites';
import { countBaseArtilleryForOwner, getBaseArtilleryConfig } from '../simulation/baseArtillery';
import { checkTechRequirements } from '../simulation/buildingPlacement';
import { isBuildZoneProvider } from '../simulation/buildingUpgrades';
import { canAffordHe3, getPlanetMetal } from '../simulation/economy';
import type {
  BuildingEntity,
  GameMapData,
  MapZone,
  PlacementPreviewState,
  PlanetId,
  PlayerEconomy
} from '../types/game';
import {
  applyAccordionExpanded,
  type BuildingMenuTabId
} from './buildingContextActions';
import { observeTopHudHeight } from './draggablePanel';

export interface BuildMenuCallbacks {
  onSelectBuildingToPlace: (type: BuildingTypeId) => void;
  onToggleWallBend: () => void;
  onResetWallStart: () => void;
  onConfirmPlacement: () => void;
  onCancelPlacement: () => void;
  onToggleTab?: (tab: BuildingMenuTabId) => void;
}

interface BuildButtonRefs {
  type: BuildingTypeId;
  button: HTMLButtonElement;
  iconImg: HTMLImageElement;
  nameEl: HTMLSpanElement;
  lockEl: HTMLDivElement;
}

/**
 * Kontextabhängiges Baumenü direkt unter der Minimap:
 * - Sichtbar nur bei Auswahl eines Bauzonengebäudes (`hq`, `moon_outpost` oder Außenposten-`radar`)
 *   oder während einer daraus gestarteten Gebäudeplatzierung.
 * - Listet ausschließlich Gebäude auf, die in der Bauzone genau dieses ausgewählten Gebäudes
 *   errichtet werden dürfen (inkl. Top-Down-Grafik, Kosten, Bauzeit & Tech-Voraussetzungen).
 * - Steuert zudem die feste Platzierungs-Bestätigungsleiste.
 */
export class BuildMenuController {
  private readonly callbacks: BuildMenuCallbacks;
  private readonly topBar = document.getElementById('top-bar') as HTMLElement;
  private readonly menuRoot = document.getElementById('context-build-menu') as HTMLElement;
  private readonly toggleBtn = document.getElementById('build-menu-toggle') as HTMLButtonElement;
  private readonly titleEl = document.getElementById('build-menu-title') as HTMLSpanElement;
  private readonly zoneTagEl = document.getElementById('build-menu-zone-tag') as HTMLSpanElement;
  private readonly listEl = document.getElementById('build-menu-list') as HTMLDivElement;

  private readonly placementBar = document.getElementById('placement-bar') as HTMLDivElement;
  private readonly placementTitle = document.getElementById('placement-title') as HTMLDivElement;
  private readonly placementReason = document.getElementById('placement-reason') as HTMLDivElement;
  private readonly btnWallBend = document.getElementById('btn-wall-bend') as HTMLButtonElement;
  private readonly btnWallReset = document.getElementById('btn-wall-reset') as HTMLButtonElement;
  private readonly btnConfirm = document.getElementById('btn-placement-confirm') as HTMLButtonElement;
  private readonly btnCancel = document.getElementById('btn-placement-cancel') as HTMLButtonElement;

  private items: BuildButtonRefs[] = [];
  private currentContextKey = '';
  private playerColor: TeamColorPreset = TEAM_COLOR_PRESETS.cyan;
  private lastSyncKey = '';
  private expanded = true;

  constructor(callbacks: BuildMenuCallbacks) {
    this.callbacks = callbacks;
    observeTopHudHeight(this.topBar);

    this.toggleBtn.addEventListener('click', () => {
      if (this.callbacks.onToggleTab) {
        this.callbacks.onToggleTab('build');
      } else {
        this.setExpanded(!this.expanded);
      }
    });
    this.btnWallBend.addEventListener('click', () => callbacks.onToggleWallBend());
    this.btnWallReset.addEventListener('click', () => callbacks.onResetWallStart());
    this.btnConfirm.addEventListener('click', () => callbacks.onConfirmPlacement());
    this.btnCancel.addEventListener('click', () => callbacks.onCancelPlacement());
  }

  setExpanded(expanded: boolean): void {
    this.expanded = expanded;
    applyAccordionExpanded(this.menuRoot, this.toggleBtn, expanded);
  }

  setTeamColor(color: TeamColorPreset): void {
    if (this.playerColor.id === color.id) return;
    this.playerColor = color;
    for (const item of this.items) {
      item.iconImg.src = renderBuildingMenuIconUrl(item.type, this.playerColor, 36);
    }
  }

  private getAllowedBuildingsForZoneProvider(
    provider: BuildingEntity,
    planet: PlanetId
  ): BuildingTypeId[] {
    const planetBuildings = getBuildableBuildingsForPlanet(planet);
    if (provider.type === 'radar') {
      return planetBuildings.filter((type) => isBuildingAllowedInRadarOutpost(type, planet));
    }
    return planetBuildings;
  }

  private rebuildList(provider: BuildingEntity, planet: PlanetId): void {
    this.currentContextKey = `${planet}|${provider.type}|${provider.id}`;
    this.lastSyncKey = '';

    if (provider.type === 'hq') {
      this.titleEl.textContent = 'BAUMENÜ · ERD-HQ';
      this.zoneTagEl.textContent = '41×41 Zone';
    } else if (provider.type === 'moon_outpost') {
      this.titleEl.textContent = 'BAUMENÜ · MOND-AP';
      this.zoneTagEl.textContent = '41×41 Zone';
    } else {
      this.titleEl.textContent = 'BAUMENÜ · RADAR-AP';
      this.zoneTagEl.textContent = '12×12 Zone';
    }

    this.listEl.innerHTML = '';
    this.items = [];

    const allowedTypes = this.getAllowedBuildingsForZoneProvider(provider, planet);
    for (const type of allowedTypes) {
      const def = getBuildingDefinition(type);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'build-card';

      const energyVal = type === 'fusion_reactor' ? (def.energyIdle ?? 20) : def.energy;
      const energyText =
        energyVal === 0 ? '0 MW' : energyVal > 0 ? `+${energyVal} MW` : `${energyVal} MW`;
      const energyClass = energyVal >= 0 ? 'stat-energy-pos' : 'stat-energy-neg';
      const iconUrl = renderBuildingMenuIconUrl(type, this.playerColor, 36);
      const spikeHint = def.firingEnergySpike
        ? ` · +${def.firingEnergySpike} MW im Feuer`
        : '';
      const hqHint =
        def.requiresHqLevel && def.requiresHqLevel > 1
          ? ` · Ab HQ Stufe ${def.requiresHqLevel}`
          : '';
      btn.title = `${BUILDING_DISPLAY_NAMES[type]} (${def.size[0]}×${def.size[1]})${hqHint}${spikeHint}`;

      const costLabel =
        (def.costHe3 ?? 0) > 0
          ? `${def.cost ?? 0} Fe · ${def.costHe3} ³He`
          : `${def.cost ?? 0} Fe`;

      btn.innerHTML = `
        <div class="build-card-icon">
          <img class="build-card-img" src="${iconUrl}" width="36" height="36" alt="" draggable="false" />
        </div>
        <div class="build-card-body">
          <div class="build-card-top">
            <span class="build-card-name">${BUILDING_SHORT_NAMES[type]}</span>
            <span class="build-card-size">${def.size[0]}×${def.size[1]}</span>
          </div>
          <div class="build-card-stats">
            <span class="stat-cost">${costLabel}</span>
            <span class="${energyClass}">${energyText}</span>
            <span class="stat-time">${def.buildTime ?? 0}s</span>
          </div>
          <div class="build-card-lock hidden"></div>
        </div>
      `;

      const iconImg = btn.querySelector('.build-card-img') as HTMLImageElement;
      const nameEl = btn.querySelector('.build-card-name') as HTMLSpanElement;
      const lockEl = btn.querySelector('.build-card-lock') as HTMLDivElement;

      btn.addEventListener('click', () => {
        this.callbacks.onSelectBuildingToPlace(type);
      });

      this.listEl.appendChild(btn);
      this.items.push({ type, button: btn, iconImg, nameEl, lockEl });
    }
  }

  private resolveZoneProvider(
    map: GameMapData,
    buildings: BuildingEntity[],
    selectedBuilding: BuildingEntity | null,
    placementSourceBuildingId: number | null,
    preview: PlacementPreviewState | null
  ): BuildingEntity | null {
    if (selectedBuilding && selectedBuilding.owner === 'player' && isBuildZoneProvider(selectedBuilding, map)) {
      return selectedBuilding;
    }
    if (preview && placementSourceBuildingId !== null) {
      const src = buildings.find(
        (b) => b.id === placementSourceBuildingId && b.owner === 'player' && b.hp > 0
      );
      if (src && isBuildZoneProvider(src, map)) return src;
    }
    return null;
  }

  sync(
    planet: PlanetId,
    map: GameMapData,
    buildings: BuildingEntity[],
    selectedBuilding: BuildingEntity | null,
    placementSourceBuildingId: number | null,
    economy: PlayerEconomy,
    preview: PlacementPreviewState | null,
    allBuildings: BuildingEntity[] = buildings
  ): void {
    const provider = this.resolveZoneProvider(
      map,
      buildings,
      selectedBuilding,
      placementSourceBuildingId,
      preview
    );

    if (!provider) {
      this.menuRoot.classList.add('hidden');
      this.currentContextKey = '';
      this.lastSyncKey = '';
    } else {
      this.menuRoot.classList.remove('hidden');
      if (preview !== null && !this.expanded) {
        this.setExpanded(true);
      }
      const ctxKey = `${planet}|${provider.type}|${provider.id}`;
      if (ctxKey !== this.currentContextKey) {
        this.rebuildList(provider, planet);
      }
      this.syncBuildCards(
        provider,
        planet,
        map,
        buildings,
        allBuildings,
        economy,
        preview?.buildingType ?? null
      );
    }

    this.syncPlacementBar(preview);
  }

  private syncBuildCards(
    provider: BuildingEntity,
    planet: PlanetId,
    map: GameMapData,
    buildings: BuildingEntity[],
    allBuildings: BuildingEntity[],
    economy: PlayerEconomy,
    activeType: BuildingTypeId | null
  ): void {
    const completedTypes = buildings
      .filter((b) => b.owner === 'player' && b.status === 'completed')
      .map((b) => `${b.type}:${b.level ?? 1}`)
      .sort()
      .join(',');
    const earthRadarCount = planet === 'earth' ? countEarthRadars('player', buildings) : 0;
    const maxEarthRadars = BUILDINGS_CONFIG.buildingRules.maxEarthRadarsPerPlayer ?? 3;
    const moonRadarCount = planet === 'moon' ? countMoonRadars('player', buildings) : 0;
    const maxMoonRadars = BUILDINGS_CONFIG.buildingRules.maxMoonRadarsPerPlayer ?? 1;
    const moonMinerCount = planet === 'moon' ? countMoonMiners('player', buildings) : 0;
    const maxMoonMiners = BUILDINGS_CONFIG.buildingRules.maxMoonMinersPerPlayer ?? 2;
    const baseArtilleryCount = countBaseArtilleryForOwner('player', allBuildings);
    const maxBaseArtillery = getBaseArtilleryConfig().maxPerPlayer;

    let outpostZone: MapZone | null = null;
    let outpostCounts = { turrets: 0, refineries: 0, moonMiners: 0 };
    if (provider.type === 'radar') {
      outpostZone =
        map.zones.find(
          (z) =>
            z.kind === 'radar_outpost' &&
            z.owner === 'player' &&
            (z.sourceBuildingId === provider.id || z.id === provider.zoneId)
        ) ?? null;
      if (outpostZone) {
        outpostCounts = getRadarOutpostBuildingCounts(outpostZone, 'player', buildings);
      }
    }

    const outpostCfg = MAP_ECONOMY_CONFIG.map.zones.radarOutpostZone;
    const maxOutpostTurrets = outpostCfg.maxTurretsPerOutpost ?? 10;
    const maxOutpostRefineries = outpostCfg.maxRefineriesPerOutpost ?? 2;

    const planetMetal = getPlanetMetal(economy, planet);
    const metalBucket = Math.floor(planetMetal / 10);
    const he3Bucket = Math.floor((economy.he3Earth + economy.he3Moon) / 10);
    const key = [
      this.currentContextKey,
      completedTypes,
      `hq${economy.hqTechLevel ?? 1}`,
      `r${earthRadarCount}`,
      `mr${moonRadarCount}`,
      `m${moonMinerCount}`,
      `ba${baseArtilleryCount}`,
      `ot${outpostCounts.turrets}`,
      `or${outpostCounts.refineries}`,
      metalBucket,
      he3Bucket,
      activeType ?? 'none'
    ].join('|');

    if (key === this.lastSyncKey) return;
    this.lastSyncKey = key;

    for (const item of this.items) {
      const def = getBuildingDefinition(item.type);
      const tech = checkTechRequirements(
        'player',
        item.type,
        buildings,
        planet,
        economy.hqTechLevel,
        allBuildings
      );
      const earthRadarCapped =
        planet === 'earth' && item.type === 'radar' && earthRadarCount >= maxEarthRadars;
      const moonRadarCapped =
        planet === 'moon' && item.type === 'radar' && moonRadarCount >= maxMoonRadars;
      const moonMinerCapped =
        planet === 'moon' && item.type === 'moon_miner' && moonMinerCount >= maxMoonMiners;
      const baseArtilleryCapped =
        item.type === 'base_artillery' && baseArtilleryCount >= maxBaseArtillery;
      const outpostTurretCapped =
        provider.type === 'radar' &&
        (item.type === 'turret_ground' || item.type === 'turret_aa') &&
        outpostCounts.turrets >= maxOutpostTurrets;
      const outpostRefCapped =
        provider.type === 'radar' &&
        item.type === 'metal_refinery' &&
        outpostCounts.refineries >= maxOutpostRefineries;

      const unlocked =
        tech.unlocked &&
        !earthRadarCapped &&
        !moonRadarCapped &&
        !moonMinerCapped &&
        !baseArtilleryCapped &&
        !outpostTurretCapped &&
        !outpostRefCapped;
      const affordable =
        planetMetal >= (def.cost ?? 0) &&
        ((def.costHe3 ?? 0) <= 0 || canAffordHe3(economy, def.costHe3 ?? 0, planet));

      item.nameEl.textContent =
        planet === 'earth' && item.type === 'radar'
          ? `${BUILDING_SHORT_NAMES.radar} (${earthRadarCount}/${maxEarthRadars})`
          : planet === 'moon' && item.type === 'radar'
            ? `${BUILDING_SHORT_NAMES.radar} (${moonRadarCount}/${maxMoonRadars})`
            : planet === 'moon' && item.type === 'moon_miner'
              ? `${BUILDING_SHORT_NAMES.moon_miner} (${moonMinerCount}/${maxMoonMiners})`
              : item.type === 'base_artillery'
                ? `${BUILDING_SHORT_NAMES.base_artillery} (${baseArtilleryCount}/${maxBaseArtillery})`
                : provider.type === 'radar' && item.type === 'metal_refinery'
                  ? `${BUILDING_SHORT_NAMES.metal_refinery} (${outpostCounts.refineries}/${maxOutpostRefineries})`
                  : BUILDING_SHORT_NAMES[item.type];

      item.button.classList.toggle('active', activeType === item.type);
      item.button.classList.toggle('locked', !unlocked);
      item.button.classList.toggle('unaffordable', unlocked && !affordable);
      item.button.disabled = !unlocked;

      if (!tech.unlocked) {
        const parts: string[] = [];
        if (tech.missingHqLevel) parts.push(`HQ St. ${tech.missingHqLevel}`);
        for (const id of tech.missing) parts.push(BUILDING_SHORT_NAMES[id]);
        item.lockEl.textContent = `Benötigt: ${parts.join(' + ')}`;
        item.lockEl.classList.remove('hidden');
      } else if (earthRadarCapped) {
        item.lockEl.textContent = `Limit: ${earthRadarCount}/${maxEarthRadars} auf Erde`;
        item.lockEl.classList.remove('hidden');
      } else if (moonRadarCapped) {
        item.lockEl.textContent = `Limit: ${moonRadarCount}/${maxMoonRadars} auf Mond`;
        item.lockEl.classList.remove('hidden');
      } else if (moonMinerCapped) {
        item.lockEl.textContent = `Limit: ${moonMinerCount}/${maxMoonMiners} auf Mond`;
        item.lockEl.classList.remove('hidden');
      } else if (baseArtilleryCapped) {
        item.lockEl.textContent = `Limit: ${baseArtilleryCount}/${maxBaseArtillery} aktiv`;
        item.lockEl.classList.remove('hidden');
      } else if (outpostTurretCapped) {
        item.lockEl.textContent = `Zone voll: ${outpostCounts.turrets}/${maxOutpostTurrets} Türme`;
        item.lockEl.classList.remove('hidden');
      } else if (outpostRefCapped) {
        item.lockEl.textContent = `Zone voll: ${outpostCounts.refineries}/${maxOutpostRefineries} Raff.`;
        item.lockEl.classList.remove('hidden');
      } else {
        item.lockEl.classList.add('hidden');
      }
    }
  }

  private syncPlacementBar(preview: PlacementPreviewState | null): void {
    if (!preview) {
      this.placementBar.classList.add('hidden');
      this.btnWallBend.classList.add('hidden');
      this.btnWallReset.classList.add('hidden');
      return;
    }

    const def = getBuildingDefinition(preview.buildingType);
    this.placementBar.classList.remove('hidden');

    if (preview.buildingType === 'wall' && preview.wallChain) {
      const chain = preview.wallChain;
      this.btnWallBend.classList.remove('hidden');
      this.btnWallBend.textContent = chain.bendMode === 'hv' ? 'Knick: H→V' : 'Knick: V→H';
      this.btnWallReset.classList.toggle('hidden', !chain.hasExplicitStart);
      this.placementTitle.textContent =
        chain.segments.length > 1
          ? `Schutzmauer L-Winkel (${chain.validCount}/${chain.segments.length} · ${chain.totalCost} Fe)`
          : `Schutzmauer (1×1 · ${chain.totalCost} Fe)`;
      this.placementReason.textContent = `${preview.validation.reason} · Ziehen: Karte schieben`;
      this.placementReason.classList.toggle('reason-valid', preview.validation.valid);
      this.placementReason.classList.toggle('reason-invalid', !preview.validation.valid);
      this.btnConfirm.disabled = !preview.validation.valid;
      this.btnConfirm.textContent = `Bauen (${chain.validCount}× · ${chain.totalCost} Fe)`;
      return;
    }

    this.btnWallBend.classList.add('hidden');
    this.btnWallReset.classList.add('hidden');
    this.placementTitle.textContent = `${BUILDING_DISPLAY_NAMES[preview.buildingType]} (${def.size[0]}×${def.size[1]})`;
    this.placementReason.textContent = `${preview.validation.reason} · Tippen: Position setzen · Ziehen: Karte schieben`;
    this.placementReason.classList.toggle('reason-valid', preview.validation.valid);
    this.placementReason.classList.toggle('reason-invalid', !preview.validation.valid);

    this.btnConfirm.disabled = !preview.validation.valid;
    this.btnConfirm.textContent =
      (def.costHe3 ?? 0) > 0
        ? `Bauen (${def.cost ?? 0} Fe · ${def.costHe3} ³He)`
        : `Bauen (${def.cost ?? 0} Fe)`;
  }
}
