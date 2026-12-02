import {
  BUILDING_DISPLAY_NAMES,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_COUNTER_HINTS,
  UNIT_DISPLAY_NAMES,
  type UnitTypeId
} from '../config';
import {
  EARTH_CONTINENT_THEMES,
  TEAM_COLOR_PRESETS,
  type EarthContinentId
} from '../config/themes';
import type { PauseStatePayload } from '../network/protocol';
import { HARVESTER_STATE_LABELS } from '../simulation/harvester';
import { getTransportCapacityInfo } from '../simulation/transport';
import type {
  BuildingEntity,
  MatchResult,
  OrbitalTransitMission,
  PlanetAlert,
  PlanetId,
  PlayerEconomy,
  TeamColorId,
  UnitEntity
} from '../types/game';
import {
  buildBuildingContextKey,
  buildProductionQueueKey,
  renderBuildingContextActions,
  renderProductionQueueBand,
  type BuildingContextCallbacks
} from './buildingContextActions';
import { HudOverlayController } from './hudOverlays';
import {
  buildUnitContextKey,
  renderUnitContextActions,
  type UnitContextCallbacks
} from './unitContextActions';

export interface HudCallbacks extends UnitContextCallbacks, BuildingContextCallbacks {
  onColorChange: (color: TeamColorId) => void;
  onSwitchPlanet: (planet: PlanetId) => void;
  onOpenOrbitView: () => void;
  onToggleGrid: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onJumpHq: () => void;
  onJumpCenter: () => void;
  onJumpEnemyHq: () => void;
  onSelectVisibleType: (type: UnitTypeId) => void;
  onDeselect: () => void;
  onLassoHoldChange: (held: boolean) => void;
  onRestartMatch: () => void;
  onBackToMenu: () => void;
  onLeaveMatch: () => void;
  onRetryReconnect: () => void;
}

export class HudController {
  private readonly callbacks: HudCallbacks;
  private readonly overlays: HudOverlayController;

  private readonly btnPlanetEarth = document.getElementById('btn-planet-earth') as HTMLButtonElement;
  private readonly btnPlanetMoon = document.getElementById('btn-planet-moon') as HTMLButtonElement;
  private readonly alertDotEarth = document.getElementById('alert-dot-earth') as HTMLSpanElement;
  private readonly alertDotMoon = document.getElementById('alert-dot-moon') as HTMLSpanElement;

  private readonly metalValue = document.getElementById('res-metal-value') as HTMLSpanElement;
  private readonly metalRate = document.getElementById('res-metal-rate') as HTMLSpanElement;
  private readonly energyPill = document.getElementById('res-energy-pill') as HTMLDivElement;
  private readonly energyLabel = document.getElementById('res-energy-label') as HTMLSpanElement;
  private readonly energyBalance = document.getElementById('res-energy-balance') as HTMLSpanElement;
  private readonly energyDetail = document.getElementById('res-energy-detail') as HTMLSpanElement;
  private readonly lowPowerBadge = document.getElementById('res-low-power-badge') as HTMLSpanElement;
  private readonly he3Value = document.getElementById('res-he3-value') as HTMLSpanElement;
  private readonly he3Boost = document.getElementById('res-he3-boost') as HTMLSpanElement;
  private readonly orbitalPill = document.getElementById('orbital-transit-pill') as HTMLDivElement;

  private readonly btnOrbitView = document.getElementById('btn-orbit-view') as HTMLButtonElement;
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
  private readonly productionQueueBar = document.getElementById('production-queue-bar') as HTMLDivElement;
  private readonly btnLassoHold = document.getElementById('btn-lasso-hold') as HTMLButtonElement;
  private readonly btnSelectVisibleType = document.getElementById('btn-select-visible-type') as HTMLButtonElement;
  private readonly btnDeselect = document.getElementById('btn-deselect') as HTMLButtonElement;
  private readonly toastContainer = document.getElementById('toast-container') as HTMLDivElement;

  private readonly hudColorPicker = document.getElementById('hud-color-picker') as HTMLDivElement;
  private readonly onlineRoomBadge = document.getElementById('online-room-badge') as HTMLSpanElement;
  private readonly btnLeaveMatch = document.getElementById('btn-leave-match') as HTMLButtonElement;

  private readonly colorButtons: HTMLButtonElement[];
  private activeSelectType: UnitTypeId | null = null;
  private lassoPointerId: number | null = null;
  private lastZoomText = '';
  private lastResourceKey = '';
  private lastContextKey = '';
  private lastQueueKey = '';

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.overlays = new HudOverlayController(callbacks);
    this.colorButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.color-swatch'));

    this.btnPlanetEarth.addEventListener('click', () => callbacks.onSwitchPlanet('earth'));
    this.btnPlanetMoon.addEventListener('click', () => callbacks.onSwitchPlanet('moon'));
    this.btnOrbitView.addEventListener('click', () => callbacks.onOpenOrbitView());
    this.btnGrid.addEventListener('click', () => callbacks.onToggleGrid());
    this.btnZoomIn.addEventListener('click', () => callbacks.onZoomIn());
    this.btnZoomOut.addEventListener('click', () => callbacks.onZoomOut());

    this.btnJumpHq.addEventListener('click', () => callbacks.onJumpHq());
    this.btnJumpCenter.addEventListener('click', () => callbacks.onJumpCenter());
    this.btnJumpEnemy.addEventListener('click', () => callbacks.onJumpEnemyHq());

    this.btnSelectVisibleType.addEventListener('click', () => {
      if (this.activeSelectType) callbacks.onSelectVisibleType(this.activeSelectType);
    });
    this.btnDeselect.addEventListener('click', () => callbacks.onDeselect());
    this.btnLeaveMatch.addEventListener('click', () => callbacks.onLeaveMatch());

    const releaseLasso = (e?: PointerEvent) => {
      if (this.lassoPointerId === null) return;
      if (e && e.pointerId !== this.lassoPointerId) return;
      this.lassoPointerId = null;
      this.btnLassoHold.classList.remove('active');
      callbacks.onLassoHoldChange(false);
    };
    this.btnLassoHold.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.btnLassoHold.setPointerCapture(e.pointerId);
      this.lassoPointerId = e.pointerId;
      this.btnLassoHold.classList.add('active');
      callbacks.onLassoHoldChange(true);
    });
    this.btnLassoHold.addEventListener('pointerup', releaseLasso);
    this.btnLassoHold.addEventListener('pointercancel', releaseLasso);
    this.btnLassoHold.addEventListener('lostpointercapture', releaseLasso);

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

  setMatchContext(online: boolean, roomCode: string | null, continent: EarthContinentId): void {
    this.hudColorPicker.classList.toggle('hidden', online);
    this.onlineRoomBadge.classList.toggle('hidden', !online);
    this.onlineRoomBadge.textContent = online && roomCode ? `1v1 · ${roomCode}` : '1v1';
    this.btnLeaveMatch.textContent = online ? 'Aufgeben' : 'Menü';
    this.overlays.setOnlineMode(online);
    this.btnPlanetEarth.title = `${EARTH_CONTINENT_THEMES[continent].name} · TAB`;
  }

  syncPauseState(pause: PauseStatePayload | null, isLocalReconnecting: boolean): void {
    this.overlays.syncPauseState(pause, isLocalReconnecting);
  }

  syncMatchResult(result: MatchResult | null, playerHe3Harvested: number): void {
    this.overlays.syncMatchResult(result, playerHe3Harvested);
  }

  setZoomPercent(zoom: number): void {
    const text = `${Math.round(zoom * 100)}%`;
    if (text === this.lastZoomText) return;
    this.lastZoomText = text;
    this.zoomLabel.textContent = text;
  }

  syncPlanetBar(
    activePlanet: PlanetId,
    alerts: Record<PlanetId, PlanetAlert | null>,
    missions: OrbitalTransitMission[]
  ): void {
    this.btnPlanetEarth.classList.toggle('active', activePlanet === 'earth');
    this.btnPlanetMoon.classList.toggle('active', activePlanet === 'moon');
    this.alertDotEarth.classList.toggle('hidden', alerts.earth === null);
    this.alertDotMoon.classList.toggle('hidden', alerts.moon === null);

    const playerMissions = missions.filter((m) => m.unit.owner === 'player');
    if (playerMissions.length === 0) {
      this.orbitalPill.classList.add('hidden');
    } else {
      const m = playerMissions[0];
      const dest = m.toPlanet === 'moon' ? 'Mond' : 'Erde';
      this.orbitalPill.textContent = `Transit → ${dest} ${Math.ceil(m.remainingSec)}s`;
      this.orbitalPill.classList.remove('hidden');
    }
  }

  updateEconomy(economy: PlayerEconomy, activePlanet: PlanetId): void {
    const pEnergy = economy.planets[activePlanet];
    const metalInt = Math.floor(economy.metal);
    const he3Int = Math.floor(economy.he3);
    const totalRate = Math.round(economy.passiveMetalPerSec + economy.recentOreMetalPerSec);
    const key = `${activePlanet}|${metalInt}|${totalRate}|${pEnergy.energyProduced}|${pEnergy.energyConsumed}|${he3Int}|${economy.he3BoostActive}`;
    if (key === this.lastResourceKey) return;
    this.lastResourceKey = key;

    this.metalValue.textContent = metalInt.toLocaleString('de-DE');
    this.metalRate.textContent = `+${totalRate}/s`;

    this.energyLabel.textContent = activePlanet === 'earth' ? 'E (ERDE)' : 'E (MOND)';
    const bal = pEnergy.energyBalance;
    this.energyBalance.textContent = bal >= 0 ? `+${bal}` : `${bal}`;
    this.energyDetail.textContent = `${pEnergy.energyProduced} / ${pEnergy.energyConsumed}`;
    this.energyPill.classList.toggle('low-power', pEnergy.isLowPower);
    this.lowPowerBadge.classList.toggle('hidden', !pEnergy.isLowPower);

    this.he3Value.textContent = he3Int.toLocaleString('de-DE');
    this.he3Boost.classList.toggle('hidden', !economy.he3BoostActive);
  }

  updateSelection(
    selectedUnits: UnitEntity[],
    selectedBuilding: BuildingEntity | null,
    economy: PlayerEconomy,
    activePlanet: PlanetId
  ): void {
    if (selectedBuilding) {
      this.renderBuildingSelection(selectedBuilding, economy, activePlanet);
      return;
    }

    const count = selectedUnits.length;
    this.btnDeselect.disabled = count === 0;

    if (count === 0) {
      this.clearContextActions();
      this.activeSelectType = null;
      this.btnSelectVisibleType.disabled = true;
      this.selectionTitle.textContent = 'Keine Auswahl';
      this.selectionMeta.textContent =
        'PC: Rechtsklick schiebt Karte · Linksklick zieht Rahmen · Touch: Lasso halten zum Einkreisen';
      return;
    }

    const first = selectedUnits[0];
    const firstDef = getUnitDefinition(first.type);

    if (first.type === 'ore_harvester' && first.harvester) {
      this.clearContextActions();
      this.activeSelectType = null;
      this.btnSelectVisibleType.disabled = true;
      const stateLabel = HARVESTER_STATE_LABELS[first.harvester.state] ?? first.harvester.state;
      const cargoPct = Math.round(first.harvester.cargoRatio * 100);
      this.selectionTitle.textContent = `${UNIT_DISPLAY_NAMES.ore_harvester} (Autonom)`;
      this.selectionMeta.textContent = `HP ${Math.ceil(first.hp)}/${first.maxHp} · Status: ${stateLabel} · Ladung: ${cargoPct}%`;
      return;
    }

    const allSameType = selectedUnits.every((u) => u.type === first.type);
    this.activeSelectType = firstDef.controllable ? first.type : null;
    this.btnSelectVisibleType.disabled = !firstDef.controllable;

    if (allSameType) {
      const name = UNIT_DISPLAY_NAMES[first.type];
      const domainLabel = firstDef.domain === 'air' ? 'Luft (VTOL)' : 'Boden (A*)';
      const cap = getTransportCapacityInfo(first);
      const extraCargo = cap.isTransport ? ` · Fracht: ${cap.label}` : '';
      this.selectionTitle.textContent = count === 1 ? name : `${count}× ${name}`;
      this.selectionMeta.textContent =
        `HP ${Math.ceil(first.hp)}/${first.maxHp} · DPS ${firstDef.dps} · RW ${firstDef.range} · ${domainLabel}${extraCargo} · ${UNIT_COUNTER_HINTS[first.type]}`;
    } else {
      const typesCount = new Set(selectedUnits.map((u) => u.type)).size;
      this.selectionTitle.textContent = `${count} Einheiten ausgewählt (${typesCount} Typen)`;
      this.selectionMeta.textContent =
        'Kurzes Tippen auf Feld bewegt · Tippen auf Feind greift gezielt an · Tippen auf Transporter lädt ein';
    }

    if (count === 1) {
      this.clearProductionQueue();
      const unitCtxKey = buildUnitContextKey(first, economy);
      if (unitCtxKey !== this.lastContextKey) {
        this.lastContextKey = unitCtxKey;
        renderUnitContextActions(this.contextActions, first, economy, this.callbacks);
      }
    } else {
      this.clearContextActions();
    }
  }

  private clearProductionQueue(): void {
    if (this.lastQueueKey === '') return;
    this.productionQueueBar.classList.add('hidden');
    this.productionQueueBar.innerHTML = '';
    this.lastQueueKey = '';
  }

  private clearContextActions(): void {
    this.clearProductionQueue();
    if (this.lastContextKey === '') return;
    this.contextActions.classList.add('hidden');
    this.contextActions.innerHTML = '';
    this.lastContextKey = '';
  }

  private renderBuildingSelection(
    building: BuildingEntity,
    economy: PlayerEconomy,
    activePlanet: PlanetId
  ): void {
    const def = getBuildingDefinition(building.type);
    const pEnergy = economy.planets[activePlanet];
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

    const energyEff =
      building.type === 'fusion_reactor'
        ? economy.he3BoostActive
          ? def.energy
          : (def.energyIdle ?? 20)
        : def.energy;
    const energyLabel = energyEff >= 0 ? `+${energyEff} E` : `${energyEff} E`;
    const producibleUnits = getProducibleUnitsForBuilding(building.type);

    if (building.status === 'constructing') {
      this.selectionMeta.textContent = `Bauzeit ${building.buildTimeSec}s${pEnergy.isLowPower ? ' (Energiemangel: -50%)' : ''} · HP ${Math.ceil(building.hp)}/${building.maxHp}`;
    } else if (producibleUnits.length > 0) {
      this.selectionMeta.textContent = `HP ${Math.ceil(building.hp)}/${building.maxHp} · ${energyLabel} · Kurzes Tippen auf Karte setzt Sammelpunkt`;
    } else if (building.type === 'metal_refinery') {
      const harvStatus = building.harvesterId
        ? 'Erzsammler aktiv'
        : building.harvesterRespawnActive
          ? `Nachbau läuft (${Math.ceil(12 - building.harvesterRespawnTimer)}s)`
          : building.autoRespawnEnabled
            ? 'Wartet auf 100 Metall'
            : 'Auto-Respawn pausiert';
      this.selectionMeta.textContent = `HP ${Math.ceil(building.hp)}/${building.maxHp} · ${energyLabel} · ${harvStatus}`;
    } else if (building.type === 'he3_extractor') {
      const nextPodSec = Math.max(0, Math.ceil((def.catapultIntervalSec ?? 30) - building.catapultTimerSec));
      this.selectionMeta.textContent = `HP ${Math.ceil(building.hp)}/${building.maxHp} · ${energyLabel} · Lager: ${Math.floor(building.storedHe3)} ³He · Katapult in ${nextPodSec}s`;
    } else if (building.type === 'fusion_reactor') {
      const status = economy.he3BoostActive
        ? '³He-Fusionsboost AKTIV (+25% Reaktor-E · +30% Turm-Feuerrate · -25% Turm-Schaden)'
        : 'Kein ³He auf Erde (Grundbetrieb +20 E)';
      this.selectionMeta.textContent = `HP ${Math.ceil(building.hp)}/${building.maxHp} · ${energyLabel} · ${status}`;
    } else {
      this.selectionMeta.textContent = `HP ${Math.ceil(building.hp)}/${building.maxHp} · ${energyLabel} · Sicht ${def.sight}F`;
    }

    const contextKey = buildBuildingContextKey(building, economy);
    if (contextKey !== this.lastContextKey) {
      this.lastContextKey = contextKey;
      renderBuildingContextActions(this.contextActions, building, economy, this.callbacks);
    }

    const queueKey = buildProductionQueueKey(building);
    if (queueKey !== this.lastQueueKey) {
      this.lastQueueKey = queueKey;
      renderProductionQueueBand(this.productionQueueBar, building, this.callbacks);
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
    }, 2200);
  }
}
