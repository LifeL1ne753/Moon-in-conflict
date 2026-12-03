import {
  BUILDING_DISPLAY_NAMES,
  BUILDING_SHORT_NAMES,
  getBuildableBuildingsForPlanet,
  getBuildingDefinition,
  type BuildingTypeId
} from '../config';
import { TEAM_COLOR_PRESETS, type TeamColorPreset } from '../config/themes';
import { isBuildingAllowedInRadarOutpost } from '../map/zones';
import { renderBuildingMenuIconUrl } from '../render/buildingSprites';
import { checkTechRequirements } from '../simulation/buildingPlacement';
import type {
  BuildingEntity,
  PlacementPreviewState,
  PlanetId,
  PlayerEconomy
} from '../types/game';
import { DraggablePanelController, observeTopHudHeight } from './draggablePanel';

export interface BuildMenuCallbacks {
  onSelectBuildingToPlace: (type: BuildingTypeId) => void;
  onConfirmPlacement: () => void;
  onCancelPlacement: () => void;
}

interface BuildButtonRefs {
  type: BuildingTypeId;
  button: HTMLButtonElement;
  iconImg: HTMLImageElement;
  lockEl: HTMLDivElement;
}

/**
 * Steuert das mobile-freundliche, ausklappbare Baumenü (dynamisch für Erde & Mond)
 * mit 44×44 px Top-Down-Gebäudegrafiken in Spielerfarbe und vergrößertem Touch-Toggle
 * sowie die feste Platzierungs-Bestätigungsleiste.
 */
export class BuildMenuController {
  private readonly callbacks: BuildMenuCallbacks;
  private readonly topBar = document.getElementById('top-bar') as HTMLElement;
  private readonly menuRoot = document.getElementById('build-menu') as HTMLElement;
  private readonly dragHandle = document.getElementById('build-menu-drag-handle') as HTMLElement;
  private readonly toggleBtn = document.getElementById('btn-build-menu-toggle') as HTMLButtonElement;
  private readonly titleEl = document.getElementById('build-menu-title') as HTMLSpanElement;
  private readonly chevron = document.getElementById('build-menu-chevron') as HTMLSpanElement;
  private readonly listEl = document.getElementById('build-menu-list') as HTMLDivElement;

  private readonly placementBar = document.getElementById('placement-bar') as HTMLDivElement;
  private readonly placementTitle = document.getElementById('placement-title') as HTMLDivElement;
  private readonly placementReason = document.getElementById('placement-reason') as HTMLDivElement;
  private readonly btnConfirm = document.getElementById('btn-placement-confirm') as HTMLButtonElement;
  private readonly btnCancel = document.getElementById('btn-placement-cancel') as HTMLButtonElement;

  private readonly draggable: DraggablePanelController;
  private items: BuildButtonRefs[] = [];
  private activePlanet: PlanetId = 'earth';
  private playerColor: TeamColorPreset = TEAM_COLOR_PRESETS.cyan;
  private collapsed = false;
  private lastSyncKey = '';

  constructor(callbacks: BuildMenuCallbacks) {
    this.callbacks = callbacks;
    this.draggable = new DraggablePanelController(
      this.menuRoot,
      this.dragHandle,
      () => Math.max(58, Math.ceil(this.topBar.getBoundingClientRect().bottom)) + 10
    );
    observeTopHudHeight(this.topBar, () => this.draggable.clampToViewport());

    this.collapsed = window.innerWidth < 700;
    this.applyCollapseState();

    this.toggleBtn.addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      this.applyCollapseState();
    });

    this.btnConfirm.addEventListener('click', () => callbacks.onConfirmPlacement());
    this.btnCancel.addEventListener('click', () => callbacks.onCancelPlacement());

    this.rebuildList('earth');
    this.draggable.clampToViewport();
  }

  setTeamColor(color: TeamColorPreset): void {
    if (this.playerColor.id === color.id) return;
    this.playerColor = color;
    for (const item of this.items) {
      item.iconImg.src = renderBuildingMenuIconUrl(item.type, this.playerColor, 44);
    }
  }

  private rebuildList(planet: PlanetId): void {
    this.activePlanet = planet;
    this.lastSyncKey = '';
    this.titleEl.textContent = planet === 'earth' ? 'BAUMENÜ · ERDE' : 'BAUMENÜ · MOND';
    this.listEl.innerHTML = '';
    this.items = [];

    for (const type of getBuildableBuildingsForPlanet(planet)) {
      const def = getBuildingDefinition(type);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'build-card';

      const energyVal = type === 'fusion_reactor' ? (def.energyIdle ?? 20) : def.energy;
      const energyText =
        energyVal === 0 ? '0 E' : energyVal > 0 ? `+${energyVal} E` : `${energyVal} E`;
      const energyClass = energyVal >= 0 ? 'stat-energy-pos' : 'stat-energy-neg';
      const iconUrl = renderBuildingMenuIconUrl(type, this.playerColor, 44);
      const outpostHint =
        planet === 'earth' && isBuildingAllowedInRadarOutpost(type)
          ? ' · Auch in 12×12 Radar-Außenposten baubar'
          : '';
      const spikeHint = def.firingEnergySpike
        ? ` · +${def.firingEnergySpike} E Verbrauch beim Feuern`
        : '';
      btn.title = `${BUILDING_DISPLAY_NAMES[type]}${outpostHint}${spikeHint}`;

      btn.innerHTML = `
        <div class="build-card-icon">
          <img class="build-card-img" src="${iconUrl}" width="44" height="44" alt="" draggable="false" />
        </div>
        <div class="build-card-body">
          <div class="build-card-top">
            <span class="build-card-name">${BUILDING_SHORT_NAMES[type]}</span>
            <span class="build-card-size">${def.size[0]}×${def.size[1]}</span>
          </div>
          <div class="build-card-stats">
            <span class="stat-cost">${def.cost ?? 0} M</span>
            <span class="${energyClass}">${energyText}</span>
            <span class="stat-time">${def.buildTime ?? 0}s</span>
          </div>
          <div class="build-card-lock hidden"></div>
        </div>
      `;

      const iconImg = btn.querySelector('.build-card-img') as HTMLImageElement;
      const lockEl = btn.querySelector('.build-card-lock') as HTMLDivElement;

      btn.addEventListener('click', () => {
        this.callbacks.onSelectBuildingToPlace(type);
        if (window.innerWidth < 700) {
          this.collapsed = true;
          this.applyCollapseState();
        }
      });

      this.listEl.appendChild(btn);
      this.items.push({ type, button: btn, iconImg, lockEl });
    }
  }

  sync(
    planet: PlanetId,
    buildings: BuildingEntity[],
    economy: PlayerEconomy,
    preview: PlacementPreviewState | null
  ): void {
    if (planet !== this.activePlanet) {
      this.rebuildList(planet);
    }

    const activeType = preview?.buildingType ?? null;
    const completedTypes = buildings
      .filter((b) => b.owner === 'player' && b.status === 'completed')
      .map((b) => b.type)
      .sort()
      .join(',');
    const metalBucket = Math.floor(economy.metal / 10);
    const key = `${planet}|${completedTypes}|${metalBucket}|${activeType ?? 'none'}`;

    if (key !== this.lastSyncKey) {
      this.lastSyncKey = key;
      for (const item of this.items) {
        const def = getBuildingDefinition(item.type);
        const tech = checkTechRequirements('player', item.type, buildings, planet);
        const affordable = economy.metal >= (def.cost ?? 0);

        item.button.classList.toggle('active', activeType === item.type);
        item.button.classList.toggle('locked', !tech.unlocked);
        item.button.classList.toggle('unaffordable', tech.unlocked && !affordable);
        item.button.disabled = !tech.unlocked;

        if (!tech.unlocked) {
          const reqNames = tech.missing.map((id) => BUILDING_SHORT_NAMES[id]).join(' + ');
          item.lockEl.textContent = `Benötigt: ${reqNames}`;
          item.lockEl.classList.remove('hidden');
        } else {
          item.lockEl.classList.add('hidden');
        }
      }
    }

    if (!preview) {
      this.placementBar.classList.add('hidden');
      return;
    }

    const def = getBuildingDefinition(preview.buildingType);
    this.placementBar.classList.remove('hidden');
    this.placementTitle.textContent = `${BUILDING_DISPLAY_NAMES[preview.buildingType]} (${def.size[0]}×${def.size[1]})`;
    this.placementReason.textContent = `${preview.validation.reason} · Tippen: Position setzen · Ziehen: Karte schieben`;
    this.placementReason.classList.toggle('reason-valid', preview.validation.valid);
    this.placementReason.classList.toggle('reason-invalid', !preview.validation.valid);

    this.btnConfirm.disabled = !preview.validation.valid;
    this.btnConfirm.textContent = `Bauen (${def.cost ?? 0} M)`;
  }

  private applyCollapseState(): void {
    this.menuRoot.classList.toggle('collapsed', this.collapsed);
    this.chevron.textContent = this.collapsed ? '▸' : '▾';
    this.draggable.clampToViewport();
  }
}
