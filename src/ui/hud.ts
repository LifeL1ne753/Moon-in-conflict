import type { Camera2D } from '../camera/camera';
import { BUILDING_DISPLAY_NAMES, type UnitTypeId } from '../config';
import {
  EARTH_CONTINENT_THEMES,
  TEAM_COLOR_PRESETS,
  type EarthContinentId,
  type TeamColorPreset
} from '../config/themes';
import type { PauseStatePayload } from '../network/protocol';
import { getPlanetHe3, getPlanetMetal, getPlanetMetalIncomeRate } from '../simulation/economy';
import type {
  BuildingEntity,
  CombatAlarmEvent,
  MatchMode,
  MatchResult,
  OrbitalTransitMission,
  PlanetAlert,
  PlanetId,
  PlayerEconomy,
  SupplyCargoKind,
  TeamColorId,
  UnitEntity
} from '../types/game';
import {
  buildBuildingContextKey,
  formatBuildingSelectionMeta,
  renderBuildingContextActions,
  type BuildingContextCallbacks
} from './buildingContextActions';
import { CombatAlarmController } from './combatAlarm';
import { FullscreenController } from './fullscreen';
import { HudOverlayController } from './hudOverlays';
import { RecruitmentPanelController } from './recruitmentPanel';
import { SelectedUnitsPanelController } from './selectedUnitsPanel';
import { TeamMenuController } from './teamMenu';
import {
  buildUnitContextKey,
  formatUnitSelectionSummary,
  renderUnitContextActions,
  type UnitContextCallbacks
} from './unitContextActions';

export interface HudCallbacks extends UnitContextCallbacks, BuildingContextCallbacks {
  onColorChange: (color: TeamColorId) => void;
  onSwitchPlanet: (planet: PlanetId) => void;
  onSendTeamSupply: (cargoKind: SupplyCargoKind, amount: number) => void;
  onJumpToCombat: (planet: PlanetId, x: number, y: number) => void;
  onFilterUnitType: (type: UnitTypeId) => void;
  onOpenOrbitView: () => void;
  onToggleGrid: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onJumpHq: () => void;
  onJumpCenter: () => void;
  onJumpEnemyHq: () => void;
  onJumpAllyHq: () => void;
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
  private readonly recruitment: RecruitmentPanelController;
  private readonly selectedUnitsPanel: SelectedUnitsPanelController;
  private readonly combatAlarm: CombatAlarmController;
  private readonly teamMenu: TeamMenuController;

  private readonly btnPlanetEarth = document.getElementById('btn-planet-earth') as HTMLButtonElement;
  private readonly btnPlanetMoon = document.getElementById('btn-planet-moon') as HTMLButtonElement;
  private readonly alertDotEarth = document.getElementById('alert-dot-earth') as HTMLSpanElement;
  private readonly alertDotMoon = document.getElementById('alert-dot-moon') as HTMLSpanElement;

  private readonly metalLabel = document.getElementById('res-metal-label') as HTMLSpanElement;
  private readonly metalValue = document.getElementById('res-metal-value') as HTMLSpanElement;
  private readonly metalRate = document.getElementById('res-metal-rate') as HTMLSpanElement;
  private readonly energyPill = document.getElementById('res-energy-pill') as HTMLDivElement;
  private readonly energyLabel = document.getElementById('res-energy-label') as HTMLSpanElement;
  private readonly energyBalance = document.getElementById('res-energy-balance') as HTMLSpanElement;
  private readonly energyDetail = document.getElementById('res-energy-detail') as HTMLSpanElement;
  private readonly lowPowerBadge = document.getElementById('res-low-power-badge') as HTMLSpanElement;
  private readonly he3Label = document.getElementById('res-he3-label') as HTMLSpanElement;
  private readonly he3Value = document.getElementById('res-he3-value') as HTMLSpanElement;
  private readonly he3Boost = document.getElementById('res-he3-boost') as HTMLSpanElement;
  private readonly otherPlanetPill = document.getElementById('res-other-planet-pill') as HTMLButtonElement;
  private readonly otherLabel = document.getElementById('res-other-label') as HTMLSpanElement;
  private readonly otherMetal = document.getElementById('res-other-metal') as HTMLSpanElement;
  private readonly otherHe3 = document.getElementById('res-other-he3') as HTMLSpanElement;
  private readonly orbitalPill = document.getElementById('orbital-transit-pill') as HTMLDivElement;

  private readonly btnOrbitView = document.getElementById('btn-orbit-view') as HTMLButtonElement;
  private readonly btnGrid = document.getElementById('btn-grid-toggle') as HTMLButtonElement;
  private readonly btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement;
  private readonly btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement;
  private readonly zoomLabel = document.getElementById('zoom-label') as HTMLSpanElement;
  private readonly btnFullscreen = document.getElementById('btn-fullscreen') as HTMLButtonElement;

  private readonly btnJumpHq = document.getElementById('btn-jump-hq') as HTMLButtonElement;
  private readonly btnJumpCenter = document.getElementById('btn-jump-center') as HTMLButtonElement;
  private readonly btnJumpEnemy = document.getElementById('btn-jump-enemy') as HTMLButtonElement;

  private readonly selectionChip = document.getElementById('selection-chip') as HTMLDivElement;
  private readonly selectionTitle = document.getElementById('selection-title') as HTMLDivElement;
  private readonly selectionMeta = document.getElementById('selection-meta') as HTMLDivElement;
  private readonly contextActions = document.getElementById('context-actions') as HTMLDivElement;
  private readonly btnLassoHold = document.getElementById('btn-lasso-hold') as HTMLButtonElement;
  private readonly btnDeselect = document.getElementById('btn-deselect') as HTMLButtonElement;
  private readonly selectionCountBadge = document.getElementById('selection-count-badge') as HTMLSpanElement;
  private readonly toastContainer = document.getElementById('toast-container') as HTMLDivElement;

  private readonly hudColorPicker = document.getElementById('hud-color-picker') as HTMLDivElement;
  private readonly onlineRoomBadge = document.getElementById('online-room-badge') as HTMLSpanElement;
  private readonly btnLeaveMatch = document.getElementById('btn-leave-match') as HTMLButtonElement;

  private readonly colorButtons: HTMLButtonElement[];
  private activePlanetCache: PlanetId = 'earth';
  private hasAllyInMatch = false;
  private lassoPointerId: number | null = null;
  private lastZoomText = '';
  private lastResourceKey = '';
  private lastContextKey = '';

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.overlays = new HudOverlayController(callbacks);
    this.recruitment = new RecruitmentPanelController(callbacks);
    this.selectedUnitsPanel = new SelectedUnitsPanelController((t) => callbacks.onFilterUnitType(t));
    this.combatAlarm = new CombatAlarmController((p, x, y) => callbacks.onJumpToCombat(p, x, y));
    this.teamMenu = new TeamMenuController(
      (kind, amount) => callbacks.onSendTeamSupply(kind, amount),
      this.btnJumpCenter
    );
    new FullscreenController(this.btnFullscreen, (msg, variant) => this.showToast(msg, variant));
    this.colorButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.color-swatch'));

    this.btnPlanetEarth.addEventListener('click', () => callbacks.onSwitchPlanet('earth'));
    this.btnPlanetMoon.addEventListener('click', () => callbacks.onSwitchPlanet('moon'));
    this.otherPlanetPill.addEventListener('click', () =>
      callbacks.onSwitchPlanet(this.activePlanetCache === 'earth' ? 'moon' : 'earth')
    );
    this.btnOrbitView.addEventListener('click', () => callbacks.onOpenOrbitView());
    this.btnGrid.addEventListener('click', () => callbacks.onToggleGrid());
    this.btnZoomIn.addEventListener('click', () => callbacks.onZoomIn());
    this.btnZoomOut.addEventListener('click', () => callbacks.onZoomOut());

    this.btnJumpHq.addEventListener('click', () => callbacks.onJumpHq());
    this.btnJumpCenter.addEventListener('click', () => {
      if (this.hasAllyInMatch) this.teamMenu.toggle();
      else callbacks.onJumpCenter();
    });
    this.btnJumpEnemy.addEventListener('click', () => {
      if (this.hasAllyInMatch) callbacks.onJumpAllyHq();
      else callbacks.onJumpEnemyHq();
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
    this.recruitment.setTeamColor(preset);
    this.selectedUnitsPanel.setTeamColor(preset);
    for (const btn of this.colorButtons) {
      btn.classList.toggle('active', btn.dataset.color === colorId);
    }
  }

  setGridVisible(visible: boolean): void { this.btnGrid.classList.toggle('active', visible); }

  setMatchContext(
    online: boolean,
    roomCode: string | null,
    continent: EarthContinentId,
    mode: MatchMode = '1v1',
    teammateName: string | null = null,
    teammateColor: TeamColorPreset | null = null,
    hasAlly = false,
    matchupLabel?: string
  ): void {
    this.hasAllyInMatch = hasAlly;
    const badgeMode = matchupLabel ?? mode;
    this.hudColorPicker.classList.toggle('hidden', online);
    this.onlineRoomBadge.classList.toggle('hidden', !online);
    this.onlineRoomBadge.textContent = online && roomCode ? `${badgeMode} · ${roomCode}` : badgeMode;
    this.btnLeaveMatch.textContent = online ? 'Aufgeben' : 'Menü';
    this.overlays.setOnlineMode(online);
    this.btnPlanetEarth.title = `${EARTH_CONTINENT_THEMES[continent].name} · TAB`;
    this.teamMenu.setModeContext(hasAlly, teammateName, teammateColor);

    // Minimap-Schnellsprung-Buttons: bei vorhandenem Verbündeten -> HQ / Team / Verbündetes HQ
    // Im reinen 1v1 sowie beim Solo-Spieler im 1v2 ohne Verbündeten -> HQ / Zentrum / Gegner
    this.btnJumpCenter.classList.toggle('btn-team-menu', hasAlly);
    this.btnJumpCenter.textContent = hasAlly ? 'Team' : 'Zentrum';
    this.btnJumpCenter.title = hasAlly
      ? 'Team-Logistik-Menü (Fe, ³He & +40 MW Kondensator senden)'
      : 'Kamera auf Kartenmitte zentrieren';
    this.btnJumpEnemy.textContent = hasAlly ? 'Verb. HQ' : 'Gegner';
    this.btnJumpEnemy.title = hasAlly
      ? 'Verbündetes HQ fokussieren (inkl. Planetenwechsel falls nötig)'
      : 'Kamera Richtung Gegnerbasis bewegen';
  }

  syncTeamMenu(
    activePlanet: PlanetId,
    economy: PlayerEconomy,
    buildings: BuildingEntity[],
    units: UnitEntity[],
    delegatedTeammateActive: boolean
  ): void {
    this.teamMenu.sync(activePlanet, economy, buildings, units, delegatedTeammateActive);
  }

  closeTeamMenu(): void {
    this.teamMenu.close();
  }

  syncPauseState(pause: PauseStatePayload | null, isLocalReconnecting: boolean): void {
    this.overlays.syncPauseState(pause, isLocalReconnecting);
  }

  syncMatchResult(result: MatchResult | null, playerHe3Harvested: number): void {
    this.overlays.syncMatchResult(result, playerHe3Harvested);
  }

  syncCombatAlarm(
    events: CombatAlarmEvent[],
    activePlanet: PlanetId,
    camera: Camera2D,
    nowMs: number
  ): void {
    this.combatAlarm.sync(events, activePlanet, camera, nowMs);
  }

  resetCombatAlarm(): void { this.combatAlarm.reset(); }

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
    this.activePlanetCache = activePlanet;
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
    const otherPlanet: PlanetId = activePlanet === 'earth' ? 'moon' : 'earth';
    const pEnergy = economy.planets[activePlanet];
    const activeMetalInt = Math.floor(getPlanetMetal(economy, activePlanet));
    const activeHe3Int = Math.floor(getPlanetHe3(economy, activePlanet));
    const otherMetalInt = Math.floor(getPlanetMetal(economy, otherPlanet));
    const otherHe3Int = Math.floor(getPlanetHe3(economy, otherPlanet));
    const totalRate = Math.round(getPlanetMetalIncomeRate(economy, activePlanet));
    const spike = pEnergy.turretSpikeEnergy ?? 0;
    const capBoost = (pEnergy.capacitorBoostRemainingSec ?? 0) > 0 ? Math.round(pEnergy.capacitorBoostEnergy ?? 0) : 0;
    const capSec = Math.ceil(pEnergy.capacitorBoostRemainingSec ?? 0);

    const key = `${activePlanet}|${activeMetalInt}|${totalRate}|${pEnergy.energyProduced}|${pEnergy.energyConsumed}|${spike}|${capBoost}|${capSec}|${activeHe3Int}|${otherMetalInt}|${otherHe3Int}|${economy.he3BoostActive}`;
    if (key === this.lastResourceKey) return;
    this.lastResourceKey = key;

    const activeTag = activePlanet === 'earth' ? 'ERDE' : 'MOND';
    const otherTag = otherPlanet === 'earth' ? 'ERDE' : 'MOND';

    this.metalLabel.textContent = `Fe (${activeTag})`;
    this.metalValue.textContent = activeMetalInt.toLocaleString('de-DE');
    this.metalRate.textContent = `+${totalRate}/s`;

    this.energyLabel.textContent = `E (${activeTag})`;
    const bal = pEnergy.energyBalance;
    const balStr = bal >= 0 ? `+${bal} MW` : `${bal} MW`;
    this.energyBalance.textContent = balStr;
    const extras: string[] = [];
    if (capBoost > 0) extras.push(`⚡+${capBoost} MW/${capSec}s`);
    if (spike > 0) extras.push(`Turm+${spike} MW`);
    this.energyDetail.textContent =
      extras.length > 0
        ? `${pEnergy.energyProduced} / ${pEnergy.energyConsumed} MW (${extras.join(' · ')})`
        : `${pEnergy.energyProduced} / ${pEnergy.energyConsumed} MW`;
    this.energyPill.title =
      spike > 0
        ? `Stromnetz: ${pEnergy.energyProduced} / ${pEnergy.energyConsumed} MW (${balStr}) · Turm-Feuerspitze: +${spike} MW`
        : `Stromnetz: ${pEnergy.energyProduced} / ${pEnergy.energyConsumed} MW (${balStr}) · Energiemangel (< 0 MW): -50 % Abbau/Rekrut./Türme · -25 % Bau`;
    this.energyPill.classList.toggle('low-power', pEnergy.isLowPower);
    this.lowPowerBadge.classList.toggle('hidden', !pEnergy.isLowPower);

    this.he3Label.textContent = `³He (${activeTag})`;
    this.he3Value.textContent = activeHe3Int.toLocaleString('de-DE');
    this.he3Boost.classList.toggle('hidden', !(activePlanet === 'earth' && economy.he3BoostActive));

    this.otherLabel.textContent = otherTag;
    this.otherMetal.textContent = `${otherMetalInt.toLocaleString('de-DE')} Fe`;
    this.otherHe3.textContent = `${otherHe3Int.toLocaleString('de-DE')} ³He`;
  }

  updateSelection(
    selectedUnits: UnitEntity[],
    selectedBuilding: BuildingEntity | null,
    economy: PlayerEconomy,
    activePlanet: PlanetId,
    hasMoonOutpost = false
  ): void {
    if (selectedBuilding) {
      this.selectedUnitsPanel.clear();
      this.renderBuildingSelection(selectedBuilding, economy, activePlanet);
      return;
    }

    this.recruitment.clear();
    const count = selectedUnits.length;
    this.btnDeselect.disabled = count === 0;
    this.selectionCountBadge.textContent = String(count);
    this.selectionCountBadge.classList.toggle('hidden', count === 0);

    if (count === 0) {
      this.selectedUnitsPanel.clear();
      this.clearContextActions();
      this.selectionChip.classList.add('hidden');
      return;
    }

    this.selectedUnitsPanel.sync(selectedUnits);
    this.selectionChip.classList.remove('hidden');
    const summary = formatUnitSelectionSummary(selectedUnits);
    this.selectionTitle.textContent = summary.title;
    this.selectionMeta.textContent = summary.meta;

    if (summary.isHarvester || count !== 1) {
      this.clearContextActions();
      return;
    }

    const first = selectedUnits[0];
    const unitCtxKey = buildUnitContextKey(first, economy, hasMoonOutpost);
    if (unitCtxKey !== this.lastContextKey) {
      this.lastContextKey = unitCtxKey;
      renderUnitContextActions(this.contextActions, first, economy, this.callbacks, hasMoonOutpost);
    }
  }

  private clearContextActions(): void {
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
    this.btnDeselect.disabled = false;
    this.selectionCountBadge.classList.add('hidden');
    this.selectionChip.classList.remove('hidden');

    const name = BUILDING_DISPLAY_NAMES[building.type];
    const progressPct =
      building.status === 'constructing' && building.buildTimeSec > 0
        ? Math.round((building.buildProgressSec / building.buildTimeSec) * 100)
        : 100;

    this.selectionTitle.textContent =
      building.status === 'constructing' ? `${name} (Im Bau · ${progressPct}%)` : name;
    this.selectionMeta.textContent = formatBuildingSelectionMeta(building, economy, activePlanet);

    const contextKey = buildBuildingContextKey(building, economy);
    if (contextKey !== this.lastContextKey) {
      this.lastContextKey = contextKey;
      renderBuildingContextActions(this.contextActions, building, economy, this.callbacks);
    }

    this.recruitment.sync(building, economy);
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
