import {
  BUILDING_DISPLAY_NAMES,
  BUILDING_SHORT_NAMES,
  EARTH_BUILDABLE_BUILDINGS,
  getBuildingDefinition,
  type BuildingTypeId
} from '../config';
import { checkTechRequirements } from '../simulation/buildingPlacement';
import type { BuildingEntity, PlacementPreviewState, PlayerEconomy } from '../types/game';

export interface BuildMenuCallbacks {
  onSelectBuildingToPlace: (type: BuildingTypeId) => void;
  onConfirmPlacement: () => void;
  onCancelPlacement: () => void;
}

interface BuildButtonRefs {
  type: BuildingTypeId;
  button: HTMLButtonElement;
  lockEl: HTMLDivElement;
}

/**
 * Steuert das mobile-freundliche, ausklappbare Erd-Baumenü am linken Bildschirmrand
 * sowie die feste Platzierungs-Bestätigungsleiste (konfliktfrei mit Touch-Panning).
 */
export class BuildMenuController {
  private readonly menuRoot = document.getElementById('build-menu') as HTMLElement;
  private readonly toggleBtn = document.getElementById('btn-build-menu-toggle') as HTMLButtonElement;
  private readonly chevron = document.getElementById('build-menu-chevron') as HTMLSpanElement;
  private readonly listEl = document.getElementById('build-menu-list') as HTMLDivElement;

  private readonly placementBar = document.getElementById('placement-bar') as HTMLDivElement;
  private readonly placementTitle = document.getElementById('placement-title') as HTMLDivElement;
  private readonly placementReason = document.getElementById('placement-reason') as HTMLDivElement;
  private readonly btnConfirm = document.getElementById('btn-placement-confirm') as HTMLButtonElement;
  private readonly btnCancel = document.getElementById('btn-placement-cancel') as HTMLButtonElement;

  private readonly items: BuildButtonRefs[] = [];
  private collapsed = false;
  private lastSyncKey = '';

  constructor(callbacks: BuildMenuCallbacks) {
    // Auf kleinen Smartphone-Screens standardmäßig kompakt eingeklappt starten? Nein, kurz sichtbar oder bequem umschaltbar.
    this.collapsed = window.innerWidth < 700;
    this.applyCollapseState();

    this.toggleBtn.addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      this.applyCollapseState();
    });

    this.btnConfirm.addEventListener('click', () => callbacks.onConfirmPlacement());
    this.btnCancel.addEventListener('click', () => callbacks.onCancelPlacement());

    for (const type of EARTH_BUILDABLE_BUILDINGS) {
      const def = getBuildingDefinition(type);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'build-card';

      const energyVal = type === 'fusion_reactor' ? (def.energyIdle ?? 20) : def.energy;
      const energyText = energyVal >= 0 ? `+${energyVal} E` : `${energyVal} E`;
      const energyClass = energyVal >= 0 ? 'stat-energy-pos' : 'stat-energy-neg';

      btn.innerHTML = `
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
      `;

      const lockEl = btn.querySelector('.build-card-lock') as HTMLDivElement;

      btn.addEventListener('click', () => {
        callbacks.onSelectBuildingToPlace(type);
        if (window.innerWidth < 700) {
          this.collapsed = true;
          this.applyCollapseState();
        }
      });

      this.listEl.appendChild(btn);
      this.items.push({ type, button: btn, lockEl });
    }
  }

  /**
   * Synchronisiert Tech-Tree-Freischaltungen, Metall-Verfügbarkeit und aktiven Platzierungs-Button.
   */
  sync(
    buildings: BuildingEntity[],
    economy: PlayerEconomy,
    preview: PlacementPreviewState | null
  ): void {
    const activeType = preview?.buildingType ?? null;
    const completedTypes = buildings
      .filter((b) => b.owner === 'player' && b.status === 'completed')
      .map((b) => b.type)
      .sort()
      .join(',');
    const metalBucket = Math.floor(economy.metal / 10);
    const key = `${completedTypes}|${metalBucket}|${activeType ?? 'none'}`;

    if (key !== this.lastSyncKey) {
      this.lastSyncKey = key;
      for (const item of this.items) {
        const def = getBuildingDefinition(item.type);
        const tech = checkTechRequirements('player', item.type, buildings);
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

    // Feste Platzierungs-Leiste aktualisieren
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
  }
}
