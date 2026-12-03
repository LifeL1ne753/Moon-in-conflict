import {
  BUILDING_DISPLAY_NAMES,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_SHORT_NAMES,
  type UnitTypeId
} from '../config';
import { TEAM_COLOR_PRESETS, type TeamColorPreset } from '../config/themes';
import { renderUnitMenuIconUrl } from '../render/unitIconCache';
import { getEffectiveUnitCost, getUnitFirepowerMultiplier } from '../simulation/combatSystems';
import { getPlanetMetal } from '../simulation/economy';
import type { BuildingEntity, PlayerEconomy } from '../types/game';
import {
  applyAccordionExpanded,
  buildProductionQueueKey,
  renderProductionQueueBand,
  type BuildingContextCallbacks,
  type BuildingMenuTabId
} from './buildingContextActions';

/**
 * Steuert den aufklappbaren Truppen-/Rekrutierungs-Reiter direkt unter der Minimap
 * inklusive gecachter Top-Down-Einheitengrafik, Name, Metallkosten und separatem
 * Warteschlangen-Band direkt darunter.
 */
export class RecruitmentPanelController {
  private readonly panel = document.getElementById('recruitment-panel') as HTMLElement;
  private readonly toggleBtn = document.getElementById('recruitment-toggle') as HTMLButtonElement;
  private readonly titleEl = document.getElementById('recruitment-title') as HTMLSpanElement;
  private readonly badgeEl = document.getElementById('recruitment-badge') as HTMLSpanElement;
  private readonly listEl = document.getElementById('recruitment-list') as HTMLDivElement;
  private readonly queueBar = document.getElementById('production-queue-bar') as HTMLDivElement;

  private readonly callbacks: BuildingContextCallbacks;
  private readonly onToggleTab: (tab: BuildingMenuTabId) => void;
  private playerColor: TeamColorPreset = TEAM_COLOR_PRESETS.cyan;
  private lastMenuKey = '';
  private lastQueueKey = '';

  constructor(
    callbacks: BuildingContextCallbacks,
    onToggleTab: (tab: BuildingMenuTabId) => void
  ) {
    this.callbacks = callbacks;
    this.onToggleTab = onToggleTab;
    this.toggleBtn.addEventListener('click', () => this.onToggleTab('recruit'));
  }

  setTeamColor(color: TeamColorPreset): void {
    if (this.playerColor.id === color.id) return;
    this.playerColor = color;
    this.lastMenuKey = '';
  }

  setExpanded(expanded: boolean): void {
    applyAccordionExpanded(this.panel, this.toggleBtn, expanded);
  }

  clear(): void {
    if (this.lastMenuKey !== '') {
      this.panel.classList.add('hidden');
      this.listEl.innerHTML = '';
      this.lastMenuKey = '';
    }
    if (this.lastQueueKey !== '') {
      this.queueBar.classList.add('hidden');
      this.queueBar.innerHTML = '';
      this.lastQueueKey = '';
    }
  }

  sync(building: BuildingEntity | null, economy: PlayerEconomy, expanded: boolean): void {
    if (!building || building.status !== 'completed') {
      this.clear();
      return;
    }

    const producibleUnits = getProducibleUnitsForBuilding(building.type);
    if (producibleUnits.length === 0) {
      this.clear();
      return;
    }

    this.setExpanded(expanded);
    this.badgeEl.textContent =
      building.productionQueue.length > 0
        ? `Warteschl. ${building.productionQueue.length}/6`
        : `${producibleUnits.length} Typen`;

    const planetMetal = getPlanetMetal(economy, building.planet);
    const metalBucket = Math.floor(planetMetal / 10);
    const upSig = (economy.techUpgrades ?? []).join(',');
    const menuKey = `${building.id}|${building.type}|${building.planet}|${this.playerColor.id}|${metalBucket}|${upSig}`;

    if (menuKey !== this.lastMenuKey) {
      this.lastMenuKey = menuKey;
      this.renderRecruitmentButtons(building, producibleUnits, economy);
    }

    const queueKey = buildProductionQueueKey(building);
    if (queueKey !== this.lastQueueKey) {
      this.lastQueueKey = queueKey;
      renderProductionQueueBand(this.queueBar, building, this.callbacks);
    }
  }

  private renderRecruitmentButtons(
    building: BuildingEntity,
    units: UnitTypeId[],
    economy: PlayerEconomy
  ): void {
    this.titleEl.textContent = `TRUPPEN · ${BUILDING_DISPLAY_NAMES[building.type].toUpperCase()}`;
    this.listEl.innerHTML = '';
    this.panel.classList.remove('hidden');

    const planetMetal = getPlanetMetal(economy, building.planet);
    for (const unitType of units) {
      const def = getUnitDefinition(unitType);
      const baseCost = def.cost ?? 0;
      const cost = getEffectiveUnitCost(unitType, economy);
      const dmgMult = getUnitFirepowerMultiplier(unitType, economy);
      const upgraded = cost > baseCost || dmgMult > 1.0;
      const affordable = planetMetal >= cost;
      const iconUrl = renderUnitMenuIconUrl(unitType, this.playerColor, 36);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = affordable ? 'recruit-card' : 'recruit-card unaffordable';
      btn.disabled = !affordable;
      const dpsNote = dmgMult > 1.0 ? ` · +${Math.round((dmgMult - 1) * 100)} % DMG` : '';
      btn.title = `${UNIT_SHORT_NAMES[unitType]} · ${cost} Fe · ${def.buildTime ?? 0}s Bauzeit${dpsNote}`;

      btn.innerHTML = `
        <div class="recruit-card-icon">
          <img class="recruit-card-img" src="${iconUrl}" width="36" height="36" alt="" draggable="false" />
        </div>
        <div class="recruit-card-body">
          <span class="recruit-card-name">${UNIT_SHORT_NAMES[unitType]}${upgraded ? ' ↑' : ''}</span>
          <span class="recruit-card-meta">
            <span class="recruit-card-cost">${cost} Fe</span>
            <span class="recruit-card-time">${def.buildTime ?? 0}s</span>
          </span>
        </div>
      `;

      btn.addEventListener('click', () => this.callbacks.onEnqueueUnit(building.id, unitType));
      this.listEl.appendChild(btn);
    }
  }
}
