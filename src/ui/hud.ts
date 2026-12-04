import type { Camera2D } from '../camera/camera';
import { BUILDING_DISPLAY_NAMES, type UnitTypeId } from '../config';
import {
  EARTH_CONTINENT_THEMES,
  TEAM_COLOR_PRESETS,
  type EarthContinentId
} from '../config/themes';
import type { PauseStatePayload } from '../network/protocol';
import { getPlanetHe3, getPlanetMetal, getPlanetMetalIncomeRate } from '../simulation/economy';
import type {
  ArtilleryStrike,
  BuildingEntity,
  CombatAlarmEvent,
  MatchMode,
  MatchResult,
  OrbitalTransitMission,
  OwnerId,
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
  getDefaultBuildingTab,
  renderBuildingContextActions,
  type BuildingContextCallbacks,
  type BuildingMenuTabId
} from './buildingContextActions';
import { isBuildZoneProvider } from '../simulation/buildingUpgrades';
import { ArtilleryHudController } from './artilleryHud';
import { BuildingUpgradePanelController } from './buildingUpgradePanel';
import { CombatAlarmController } from './combatAlarm';
import { FullscreenController } from './fullscreen';
import { HudOverlayController } from './hudOverlays';
import { MinimapCollapseController } from './minimapCollapse';
import { RecruitmentPanelController } from './recruitmentPanel';
import { SelectedUnitsPanelController } from './selectedUnitsPanel';
import { TeamMenuController, type TeamSupplyAllyInfo } from './teamMenu';
export type { TeamSupplyAllyInfo } from './teamMenu';
import {
  buildUnitContextKey,
  formatUnitSelectionSummary,
  renderUnitContextActions,
  type UnitContextCallbacks
} from './unitContextActions';

export interface HudCallbacks extends UnitContextCallbacks, BuildingContextCallbacks {
  onSwitchPlanet: (planet: PlanetId) => void;
  onSendTeamSupply: (targetPlayerId: OwnerId, cargoKind: SupplyCargoKind, amount: number) => void;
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
  onMinimapCollapsedChange?: (collapsed: boolean) => void;
}

export class HudController {
  private readonly callbacks: HudCallbacks;
  private readonly overlays: HudOverlayController;
  private readonly recruitment: RecruitmentPanelController;
  private readonly buildingUpgradePanel: BuildingUpgradePanelController;
  private readonly selectedUnitsPanel: SelectedUnitsPanelController;
  private readonly combatAlarm: CombatAlarmController;
  private readonly artilleryHud: ArtilleryHudController;
  private readonly minimapCollapse: MinimapCollapseController;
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
  private readonly scoreValue = document.getElementById('res-score-value') as HTMLSpanElement;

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

  private readonly onlineRoomBadge = document.getElementById('online-room-badge') as HTMLSpanElement;
  private readonly btnLeaveMatch = document.getElementById('btn-leave-match') as HTMLButtonElement;

  private activePlanetCache: PlanetId = 'earth';
  private hasAllyInMatch = false;
  private hasPlanetAttackAlert = false;
  private lassoPointerId: number | null = null;
  private lastZoomText = '';
  private lastScoreValue = -1;
  private lastResourceKey = '';
  private lastContextKey = '';
  private activeBuildingTab: BuildingMenuTabId | null = null;
  private lastTabBuildingId: number | null = null;
  private onBuildTabExpandedChange: ((expanded: boolean) => void) | null = null;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.overlays = new HudOverlayController(callbacks);
    this.recruitment = new RecruitmentPanelController(callbacks, (tab) => this.toggleBuildingTab(tab));
    this.buildingUpgradePanel = new BuildingUpgradePanelController(callbacks, (tab) =>
      this.toggleBuildingTab(tab)
    );
    this.selectedUnitsPanel = new SelectedUnitsPanelController((t) => callbacks.onFilterUnitType(t));
    this.combatAlarm = new CombatAlarmController((p, x, y) => callbacks.onJumpToCombat(p, x, y));
    this.artilleryHud = new ArtilleryHudController(
      (p, x, y) => callbacks.onJumpToCombat(p, x, y),
      () => callbacks.onDeselect()
    );
    this.minimapCollapse = new MinimapCollapseController((collapsed) =>
      callbacks.onMinimapCollapsedChange?.(collapsed)
    );
    this.teamMenu = new TeamMenuController(
      (targetPlayerId, kind, amount) => callbacks.onSendTeamSupply(targetPlayerId, kind, amount),
      this.btnJumpCenter
    );
    new FullscreenController(this.btnFullscreen, (msg, variant) => this.showToast(msg, variant));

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
  }

  setTeamColor(colorId: TeamColorId): void {
    const preset = TEAM_COLOR_PRESETS[colorId];
    const root = document.documentElement;
    root.style.setProperty('--team-primary', preset.primary);
    root.style.setProperty('--team-glow', preset.glow);
    root.style.setProperty('--team-highlight', preset.highlight);
    this.recruitment.setTeamColor(preset);
    this.selectedUnitsPanel.setTeamColor(preset);
  }

  setGridVisible(visible: boolean): void { this.btnGrid.classList.toggle('active', visible); }

  setMatchContext(
    online: boolean,
    roomCode: string | null,
    continent: EarthContinentId,
    mode: MatchMode = '1v1',
    allies: TeamSupplyAllyInfo[] = [],
    hasAlly = allies.length > 0,
    matchupLabel?: string
  ): void {
    this.hasAllyInMatch = hasAlly;
    const badgeMode = matchupLabel ?? mode;
    this.onlineRoomBadge.classList.toggle('hidden', !online);
    this.onlineRoomBadge.textContent = online && roomCode ? `${badgeMode} · ${roomCode}` : badgeMode;
    this.btnLeaveMatch.textContent = online ? 'Aufgeben' : 'Menü';
    this.overlays.setOnlineMode(online);
    this.btnPlanetEarth.title = `${EARTH_CONTINENT_THEMES[continent].name} · TAB`;
    this.teamMenu.setModeContext(hasAlly, allies);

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
    earthBuildings: BuildingEntity[],
    moonBuildings: BuildingEntity[],
    earthUnits: UnitEntity[],
    moonUnits: UnitEntity[],
    delegatedTeammateActive: boolean
  ): void {
    this.teamMenu.sync(
      activePlanet,
      economy,
      earthBuildings,
      moonBuildings,
      earthUnits,
      moonUnits,
      delegatedTeammateActive
    );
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
    this.syncMinimapAlertBadge();
  }

  resetCombatAlarm(): void {
    this.combatAlarm.reset();
    this.artilleryHud.reset();
    this.hasPlanetAttackAlert = false;
    this.syncMinimapAlertBadge();
  }

  setMinimapCollapsed(collapsed: boolean): void {
    this.minimapCollapse.setCollapsed(collapsed);
  }

  updateScore(score: number): void {
    const clean = Math.max(0, Math.floor(score));
    if (clean === this.lastScoreValue) return;
    this.lastScoreValue = clean;
    this.scoreValue.textContent = clean.toLocaleString('de-DE');
  }

  syncArtilleryHud(
    earthBuildings: readonly BuildingEntity[],
    moonBuildings: readonly BuildingEntity[],
    earthTileSize: number,
    moonTileSize: number,
    earthStrikes: readonly ArtilleryStrike[],
    moonStrikes: readonly ArtilleryStrike[],
    targetModeActive: boolean
  ): void {
    this.artilleryHud.sync(
      earthBuildings,
      moonBuildings,
      earthTileSize,
      moonTileSize,
      earthStrikes,
      moonStrikes,
      targetModeActive
    );
    this.syncMinimapAlertBadge();
  }

  private syncMinimapAlertBadge(): void {
    const label = this.artilleryHud.hasActiveWarning()
      ? '☢ ALARM'
      : this.combatAlarm.isActive()
        ? 'GEFECHT'
        : this.hasPlanetAttackAlert
          ? 'ANGRIFF'
          : null;
    this.minimapCollapse.syncAlert(label);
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
    this.activePlanetCache = activePlanet;
    this.btnPlanetEarth.classList.toggle('active', activePlanet === 'earth');
    this.btnPlanetMoon.classList.toggle('active', activePlanet === 'moon');
    this.alertDotEarth.classList.toggle('hidden', alerts.earth === null);
    this.alertDotMoon.classList.toggle('hidden', alerts.moon === null);
    this.hasPlanetAttackAlert =
      alerts.earth?.kind === 'attack' || alerts.moon?.kind === 'attack';
    this.syncMinimapAlertBadge();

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

  bindBuildMenuAccordion(onExpandedChange: (expanded: boolean) => void): void {
    this.onBuildTabExpandedChange = onExpandedChange;
    onExpandedChange(this.activeBuildingTab === 'build');
  }

  toggleBuildingTab(tab: BuildingMenuTabId): void {
    this.activeBuildingTab = this.activeBuildingTab === tab ? null : tab;
    this.onBuildTabExpandedChange?.(this.activeBuildingTab === 'build');
    this.recruitment.setExpanded(this.activeBuildingTab === 'recruit');
    this.applyUpgradeAccordionVisibility();
  }

  private applyUpgradeAccordionVisibility(): void {
    const upPanel = document.getElementById('building-upgrade-panel');
    const upToggle = document.getElementById('building-upgrade-toggle') as HTMLButtonElement | null;
    const extPanel = document.getElementById('building-extensions-panel');
    const extToggle = document.getElementById('building-extensions-toggle') as HTMLButtonElement | null;
    if (upPanel) {
      const open = this.activeBuildingTab === 'upgrade';
      upPanel.classList.toggle('collapsed', !open);
      if (upToggle) {
        upToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        const c = upToggle.querySelector('.accordion-chevron');
        if (c) c.textContent = open ? '▾' : '▸';
      }
    }
    if (extPanel) {
      const open = this.activeBuildingTab === 'extensions';
      extPanel.classList.toggle('collapsed', !open);
      if (extToggle) {
        extToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        const c = extToggle.querySelector('.accordion-chevron');
        if (c) c.textContent = open ? '▾' : '▸';
      }
    }
  }

  updateSelection(
    selectedUnits: UnitEntity[],
    selectedBuilding: BuildingEntity | null,
    economy: PlayerEconomy,
    activePlanet: PlanetId,
    hasMoonOutpost = false,
    allBuildings: BuildingEntity[] = [],
    nowMs = performance.now(),
    artilleryTargetBuildingId: number | null = null
  ): void {
    if (selectedBuilding) {
      this.selectedUnitsPanel.clear();
      this.renderBuildingSelection(
        selectedBuilding,
        economy,
        activePlanet,
        allBuildings,
        nowMs,
        artilleryTargetBuildingId
      );
      return;
    }

    this.lastTabBuildingId = null;
    this.recruitment.clear();
    this.buildingUpgradePanel.clear();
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
    const summary = formatUnitSelectionSummary(selectedUnits, economy);
    this.selectionTitle.textContent = summary.title;
    this.selectionMeta.textContent = summary.meta;

    if (summary.isHarvester) {
      this.clearContextActions();
      return;
    }

    const unitCtxKey = buildUnitContextKey(selectedUnits, economy, hasMoonOutpost, allBuildings);
    if (unitCtxKey !== this.lastContextKey) {
      this.lastContextKey = unitCtxKey;
      renderUnitContextActions(
        this.contextActions,
        selectedUnits,
        economy,
        this.callbacks,
        hasMoonOutpost,
        allBuildings
      );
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
    activePlanet: PlanetId,
    allBuildings: BuildingEntity[],
    nowMs: number,
    artilleryTargetBuildingId: number | null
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
      building.status === 'constructing'
        ? `${name} (Im Bau · ${progressPct}%)`
        : `${name} (Stufe ${building.level ?? 1})`;
    this.selectionMeta.textContent = formatBuildingSelectionMeta(building, economy, activePlanet);

    const contextKey = buildBuildingContextKey(building, economy, nowMs);
    if (contextKey !== this.lastContextKey) {
      this.lastContextKey = contextKey;
      renderBuildingContextActions(this.contextActions, building, economy, this.callbacks, nowMs);
    }

    if (building.id !== this.lastTabBuildingId) {
      this.lastTabBuildingId = building.id;
      this.activeBuildingTab = getDefaultBuildingTab(building, isBuildZoneProvider(building));
      this.onBuildTabExpandedChange?.(this.activeBuildingTab === 'build');
    }

    this.recruitment.sync(building, economy, this.activeBuildingTab === 'recruit');
    this.buildingUpgradePanel.sync(
      building,
      economy,
      allBuildings,
      this.activeBuildingTab,
      artilleryTargetBuildingId
    );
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
