import {
  BUILDING_DISPLAY_NAMES,
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_COUNTER_HINTS,
  UNIT_DISPLAY_NAMES,
  UNIT_SHORT_NAMES,
  type UnitTypeId
} from '../config';
import { TEAM_COLOR_PRESETS } from '../config/themes';
import { HARVESTER_STATE_LABELS } from '../simulation/harvester';
import type {
  BuildingEntity,
  PlayerEconomy,
  TeamColorId,
  UnitEntity
} from '../types/game';

export interface HudCallbacks {
  onColorChange: (color: TeamColorId) => void;
  onToggleGrid: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onJumpHq: () => void;
  onJumpCenter: () => void;
  onJumpEnemyHq: () => void;
  onSelectVisibleType: (type: UnitTypeId) => void;
  onDeselect: () => void;
  onEnqueueUnit: (buildingId: number, unitType: UnitTypeId) => void;
  onCancelQueueItem: (buildingId: number, queueIndex: number) => void;
  onToggleHarvesterRespawn: (buildingId: number) => void;
  onToggleSellBuilding: (buildingId: number) => void;
}

export class HudController {
  private readonly callbacks: HudCallbacks;

  private readonly metalValue = document.getElementById('res-metal-value') as HTMLSpanElement;
  private readonly metalRate = document.getElementById('res-metal-rate') as HTMLSpanElement;
  private readonly energyPill = document.getElementById('res-energy-pill') as HTMLDivElement;
  private readonly energyBalance = document.getElementById('res-energy-balance') as HTMLSpanElement;
  private readonly energyDetail = document.getElementById('res-energy-detail') as HTMLSpanElement;
  private readonly lowPowerBadge = document.getElementById('res-low-power-badge') as HTMLSpanElement;

  private readonly btnGrid = document.getElementById('btn-grid-toggle') as HTMLButtonElement;
  private readonly btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement;
  private readonly btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement;
  private readonly zoomLabel = document.getElementById('zoom-label') as HTMLSpanElement;

  private readonly btnJumpHq = document.getElementById('btn-jump-hq') as HTMLButtonElement;
  private readonly btnJumpCenter = document.getElementById('btn-jump-center') as HTMLButtonElement;
  private readonly btnJumpEnemy = document.getElementById('btn-jump-enemy') as HTMLButtonElement;

  private readonly selectionTitle = document.getElementById('selection-title') as HTMLDivElement;
  private readonly selectionMeta = document.getElementById('selection-meta') as HTMLDivElement;
  private readonly contextActions = document.getElementById('context-actions') as HTMLDivElement;
  private readonly btnSelectVisibleType = document.getElementById(
    'btn-select-visible-type'
  ) as HTMLButtonElement;
  private readonly btnDeselect = document.getElementById('btn-deselect') as HTMLButtonElement;
  private readonly toastContainer = document.getElementById('toast-container') as HTMLDivElement;

  private readonly colorButtons: HTMLButtonElement[];
  private activeSelectType: UnitTypeId | null = null;
  private lastZoomText = '';
  private lastResourceKey = '';
  private lastContextKey = '';

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.colorButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.color-swatch'));

    this.btnGrid.addEventListener('click', () => callbacks.onToggleGrid());
    this.btnZoomIn.addEventListener('click', () => callbacks.onZoomIn());
    this.btnZoomOut.addEventListener('click', () => callbacks.onZoomOut());

    this.btnJumpHq.addEventListener('click', () => callbacks.onJumpHq());
    this.btnJumpCenter.addEventListener('click', () => callbacks.onJumpCenter());
    this.btnJumpEnemy.addEventListener('click', () => callbacks.onJumpEnemyHq());

    this.btnSelectVisibleType.addEventListener('click', () => {
      if (this.activeSelectType) {
        callbacks.onSelectVisibleType(this.activeSelectType);
      }
    });

    this.btnDeselect.addEventListener('click', () => callbacks.onDeselect());

    for (const btn of this.colorButtons) {
      const colorId = btn.dataset.color as TeamColorId;
      const preset = TEAM_COLOR_PRESETS[colorId];
      if (preset) {
        btn.style.setProperty('--swatch-color', preset.primary);
        btn.style.setProperty('--swatch-glow', preset.highlight);
      }
      btn.addEventListener('click', () => {
        if (colorId) callbacks.onColorChange(colorId);
      });
    }
  }

  setTeamColor(colorId: TeamColorId): void {
    const preset = TEAM_COLOR_PRESETS[colorId];
    const root = document.documentElement;
    root.style.setProperty('--team-primary', preset.primary);
    root.style.setProperty('--team-glow', preset.glow);
    root.style.setProperty('--team-highlight', preset.highlight);

    for (const btn of this.colorButtons) {
      btn.classList.toggle('active', btn.dataset.color === colorId);
    }
  }

  setGridVisible(visible: boolean): void {
    this.btnGrid.classList.toggle('active', visible);
  }

  setZoomPercent(zoom: number): void {
    const text = `${Math.round(zoom * 100)}%`;
    if (text === this.lastZoomText) return;
    this.lastZoomText = text;
    this.zoomLabel.textContent = text;
  }

  /**
   * Aktualisiert Metall- und Energie-Anzeige (inkl. Energiemangel-Warnung -50 %).
   */
  updateEconomy(economy: PlayerEconomy): void {
    const metalInt = Math.floor(economy.metal);
    const totalRate = Math.round(economy.passiveMetalPerSec + economy.recentOreMetalPerSec);
    const key = `${metalInt}|${totalRate}|${economy.energyProduced}|${economy.energyConsumed}`;
    if (key === this.lastResourceKey) return;
    this.lastResourceKey = key;

    this.metalValue.textContent = metalInt.toLocaleString('de-DE');
    this.metalRate.textContent = `+${totalRate}/s`;

    const bal = economy.energyBalance;
    this.energyBalance.textContent = bal >= 0 ? `+${bal}` : `${bal}`;
    this.energyDetail.textContent = `${economy.energyProduced} / ${economy.energyConsumed}`;
    this.energyPill.classList.toggle('low-power', economy.isLowPower);
    this.lowPowerBadge.classList.toggle('hidden', !economy.isLowPower);
  }

  /**
   * Synchronisiert die untere Aktionsleiste für Einheiten ODER Gebäude (inkl. Produktion,
   * Raffinerie-Auto-Respawn-Toggle und Gebäude-Abriss).
   */
  updateSelection(
    selectedUnits: UnitEntity[],
    selectedBuilding: BuildingEntity | null,
    economy: PlayerEconomy
  ): void {
    if (selectedBuilding) {
      this.renderBuildingSelection(selectedBuilding, economy);
      return;
    }

    this.contextActions.classList.add('hidden');
    this.contextActions.innerHTML = '';
    this.lastContextKey = '';

    const count = selectedUnits.length;
    this.btnDeselect.disabled = count === 0;

    if (count === 0) {
      this.activeSelectType = null;
      this.btnSelectVisibleType.disabled = true;
      this.selectionTitle.textContent = 'Keine Auswahl';
      this.selectionMeta.textContent =
        'Baumenü links öffnen · Halten & Ziehen verschiebt die Karte · Kurzes Tippen wählt Gebäude & Einheiten';
      return;
    }

    const first = selectedUnits[0];
    const firstDef = getUnitDefinition(first.type);

    // Sonderregel autonomer Erzsammler: Nur Status-Anzeige, keine Bewegungsbefehle
    if (first.type === 'ore_harvester' && first.harvester) {
      this.activeSelectType = null;
      this.btnSelectVisibleType.disabled = true;
      const stateLabel = HARVESTER_STATE_LABELS[first.harvester.state] ?? first.harvester.state;
      const cargoPct = Math.round(first.harvester.cargoRatio * 100);
      this.selectionTitle.textContent = `${UNIT_DISPLAY_NAMES.ore_harvester} (Autonom)`;
      this.selectionMeta.textContent = `HP ${first.hp}/${first.maxHp} · Status: ${stateLabel} · Ladung: ${cargoPct}% · Nicht manuell steuerbar`;
      return;
    }

    const allSameType = selectedUnits.every((u) => u.type === first.type);
    this.activeSelectType = firstDef.controllable ? first.type : null;
    this.btnSelectVisibleType.disabled = !firstDef.controllable;

    if (allSameType) {
      const name = UNIT_DISPLAY_NAMES[first.type];
      const domainLabel = firstDef.domain === 'air' ? 'Luft (VTOL)' : 'Boden (A*)';
      this.selectionTitle.textContent = count === 1 ? name : `${count}× ${name}`;
      this.selectionMeta.textContent =
        `HP ${first.hp}/${first.maxHp} · Tempo ${firstDef.speed} F/s · ${domainLabel} · ${UNIT_COUNTER_HINTS[first.type]}`;
    } else {
      const typesCount = new Set(selectedUnits.map((u) => u.type)).size;
      this.selectionTitle.textContent = `${count} Einheiten ausgewählt (${typesCount} Typen)`;
      this.selectionMeta.textContent =
        'Kurzes Tippen auf freies Feld erteilt Bewegungsbefehl · Halten & Ziehen verschiebt die Karte.';
    }
  }

  private renderBuildingSelection(building: BuildingEntity, economy: PlayerEconomy): void {
    const def = getBuildingDefinition(building.type);
    this.activeSelectType = null;
    this.btnSelectVisibleType.disabled = true;
    this.btnDeselect.disabled = false;

    const name = BUILDING_DISPLAY_NAMES[building.type];
    const progressPct =
      building.status === 'constructing' && building.buildTimeSec > 0
        ? Math.round((building.buildProgressSec / building.buildTimeSec) * 100)
        : 100;

    this.selectionTitle.textContent =
      building.status === 'constructing' ? `${name} (Im Bau · ${progressPct}%)` : name;

    const energyEff = building.type === 'fusion_reactor' ? (def.energyIdle ?? 20) : def.energy;
    const energyLabel = energyEff >= 0 ? `+${energyEff} Energie` : `${energyEff} Energie`;

    const producibleUnits = getProducibleUnitsForBuilding(building.type);
    if (building.status === 'constructing') {
      this.selectionMeta.textContent = `Bauzeit ${building.buildTimeSec}s${economy.isLowPower ? ' (Energiemangel: -50% Tempo)' : ''} · HP ${building.hp}/${building.maxHp}`;
    } else if (producibleUnits.length > 0) {
      this.selectionMeta.textContent = `HP ${building.hp}/${building.maxHp} · ${energyLabel} · Kurzes Tippen auf Karte setzt Sammelpunkt`;
    } else if (building.type === 'metal_refinery') {
      const harvStatus = building.harvesterId
        ? 'Erzsammler aktiv'
        : building.harvesterRespawnActive
          ? `Nachbau läuft (${Math.ceil(12 - building.harvesterRespawnTimer)}s)`
          : building.autoRespawnEnabled
            ? 'Wartet auf 100 Metall'
            : 'Auto-Respawn pausiert';
      this.selectionMeta.textContent = `HP ${building.hp}/${building.maxHp} · ${energyLabel} · ${harvStatus}`;
    } else if (building.type === 'spaceport') {
      this.selectionMeta.textContent = `HP ${building.hp}/${building.maxHp} · ${energyLabel} · Raumhafen bereit (Mond-Flug folgt in Meilenstein 3)`;
    } else if (building.type === 'radar') {
      const zoneNote = building.isOutpostRadar
        ? '12×12 Außenposten aktiv (nur Raffinerien)'
        : 'HQ-Radar (Voraussetzung für Raumhafen)';
      this.selectionMeta.textContent = `HP ${building.hp}/${building.maxHp} · ${energyLabel} · ${zoneNote}`;
    } else {
      this.selectionMeta.textContent = `HP ${building.hp}/${building.maxHp} · ${energyLabel}`;
    }

    // Kontext-Buttons nur bei Zustandsänderung neu aufbauen (verhindert Click-Verlust im 60-FPS-Loop!)
    const queueKey = building.productionQueue
      .map((q) => `${q.id}:${Math.floor((q.elapsedSec / Math.max(0.1, q.totalTimeSec)) * 20)}`)
      .join(',');
    const sellKey = building.sellingRemainingSec !== null ? building.sellingRemainingSec.toFixed(0) : '-';
    const contextKey = `${building.id}|${building.status}|${building.autoRespawnEnabled}|${sellKey}|${queueKey}|${Math.floor(economy.metal / 20)}`;
    if (contextKey === this.lastContextKey) return;
    this.lastContextKey = contextKey;

    this.contextActions.innerHTML = '';
    this.contextActions.classList.remove('hidden');

    // 1. Produktions-Buttons + Warteschlange
    if (building.status === 'completed' && producibleUnits.length > 0) {
      const prodRow = document.createElement('div');
      prodRow.className = 'prod-buttons';

      for (const unitType of producibleUnits) {
        const uDef = getUnitDefinition(unitType);
        const cost = uDef.cost ?? 0;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hud-btn prod-btn';
        btn.disabled = economy.metal < cost;
        btn.innerHTML = `<span class="prod-name">${UNIT_SHORT_NAMES[unitType]}</span><span class="prod-cost">${cost} M · ${uDef.buildTime ?? 0}s</span>`;
        btn.addEventListener('click', () => this.callbacks.onEnqueueUnit(building.id, unitType));
        prodRow.appendChild(btn);
      }
      this.contextActions.appendChild(prodRow);

      if (building.productionQueue.length > 0) {
        const qRow = document.createElement('div');
        qRow.className = 'queue-strip';
        building.productionQueue.forEach((item, idx) => {
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.className = idx === 0 ? 'queue-pill queue-active' : 'queue-pill';
          const pct = Math.round((item.elapsedSec / Math.max(0.1, item.totalTimeSec)) * 100);
          pill.title = 'Klicken zum Abbrechen (100 % Rückerstattung)';
          pill.textContent =
            idx === 0
              ? `${UNIT_SHORT_NAMES[item.unitType]} ${pct}% ✕`
              : `${UNIT_SHORT_NAMES[item.unitType]} ✕`;
          pill.addEventListener('click', () => this.callbacks.onCancelQueueItem(building.id, idx));
          qRow.appendChild(pill);
        });
        this.contextActions.appendChild(qRow);
      }
    }

    // 2. Raffinerie Auto-Respawn Toggle (docs/03 & docs/04 Pflichtfeature)
    if (building.type === 'metal_refinery' && building.status === 'completed') {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = building.autoRespawnEnabled
        ? 'hud-btn btn-respawn-on'
        : 'hud-btn btn-respawn-off';
      toggleBtn.textContent = building.autoRespawnEnabled
        ? 'Auto-Respawn: AN (100 M)'
        : 'Auto-Respawn: AUS';
      toggleBtn.addEventListener('click', () =>
        this.callbacks.onToggleHarvesterRespawn(building.id)
      );
      this.contextActions.appendChild(toggleBtn);
    }

    // 3. Gebäude-Abriss / Verkauf (+50 % Metall, 3 s Bestätigung, HQ ausgenommen)
    if (def.sellable) {
      const refund = Math.round((def.cost ?? 0) * BUILDINGS_CONFIG.buildingRules.sellRefundRatio);
      const sellBtn = document.createElement('button');
      sellBtn.type = 'button';
      sellBtn.className =
        building.sellingRemainingSec !== null ? 'hud-btn btn-sell-active' : 'hud-btn btn-sell';
      sellBtn.textContent =
        building.sellingRemainingSec !== null
          ? `Abriss abbrechen (${Math.ceil(building.sellingRemainingSec)}s)`
          : `Abreißen (+${refund} M)`;
      sellBtn.addEventListener('click', () => this.callbacks.onToggleSellBuilding(building.id));
      this.contextActions.appendChild(sellBtn);
    }
  }

  showToast(message: string, variant: 'info' | 'danger' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast-item toast-${variant}`;
    el.textContent = message;
    this.toastContainer.appendChild(el);

    window.setTimeout(() => {
      el.classList.add('toast-fade');
      window.setTimeout(() => el.remove(), 260);
    }, 2100);
  }
}
