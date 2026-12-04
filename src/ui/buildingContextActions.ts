import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  UNIT_SHORT_NAMES,
  type TechUpgradeId,
  type UnitTypeId
} from '../config';
import { describeBaseArtillery } from '../simulation/baseArtillery';
import { getBuildingTotalInvestedFe } from '../simulation/buildingUpgrades';
import {
  getEffectiveWeaponMode,
  getTurretWeaponModeExtraMw,
  hasEnergyShieldsUnlocked,
  hasGlobalBuildingExtension,
  hasRecruitmentRegenExtension,
  hasTechUpgrade,
  hasTurretWeaponTypeExtension
} from '../simulation/combatSystems';
import {
  computeReactorEffectiveEnergy,
  getPlanetMetal,
  getReactorEfficiencyBonusRatio
} from '../simulation/economy';
import {
  formatTimerMMSS,
  getEffectiveTurretMode,
  getTurretModeWeaponSpec
} from '../simulation/reactorAndTurretMechanics';
import { describeManualBuildingRepair } from '../simulation/repairAndHealing';
import type {
  BuildingEntity,
  BuildingExtensionId,
  PlanetId,
  PlayerEconomy
} from '../types/game';

/**
 * Formatiert die kompakte Detailzeile für das aktuell ausgewählte Gebäude im unteren HUD.
 */
export function formatBuildingSelectionMeta(
  building: BuildingEntity,
  economy: PlayerEconomy,
  activePlanet: PlanetId
): string {
  const def = getBuildingDefinition(building.type);
  const pEnergy = economy.planets[activePlanet];
  const energyEff =
    building.type === 'fusion_reactor'
      ? economy.he3BoostActive
        ? def.energy
        : (def.energyIdle ?? 20)
      : building.type === 'reactor' && building.status === 'completed'
        ? computeReactorEffectiveEnergy(building, economy, activePlanet)
        : def.energy;
  const extraWeaponMw = getTurretWeaponModeExtraMw(building);
  const effectiveDisplayEnergy =
    extraWeaponMw > 0 ? energyEff - extraWeaponMw : energyEff;
  const energyLabel =
    effectiveDisplayEnergy === 0
      ? '0 MW'
      : effectiveDisplayEnergy > 0
        ? `+${effectiveDisplayEnergy} MW`
        : `${effectiveDisplayEnergy} MW`;
  const level = building.level ?? 1;
  const upgradeNote =
    building.upgradingToLevel !== null && building.upgradeTimeSec > 0
      ? ` · Ausbau → St. ${building.upgradingToLevel} (${Math.round((building.upgradeProgressSec / building.upgradeTimeSec) * 100)}%)`
      : '';
  const shieldText =
    (building.maxShield ?? 0) > 0
      ? ` · Schild ${Math.ceil(building.shield ?? 0)}/${building.maxShield}`
      : '';
  const repairNote = building.repairActive ? ' · Reparatur AKTIV' : '';
  const hpText = `St. ${level}/3 · HP ${Math.ceil(building.hp)}/${building.maxHp}${shieldText}${upgradeNote}${repairNote}`;

  if (building.status === 'constructing') {
    return `Bauzeit ${building.buildTimeSec}s${pEnergy.isLowPower ? ' (Energiemangel: -25 % Bau)' : ''} · ${hpText}`;
  }
  if (getProducibleUnitsForBuilding(building.type).length > 0) {
    const lowNote = pEnergy.isLowPower ? ' · Energiemangel: -50 % Rekrutierung' : '';
    const regenNote = hasRecruitmentRegenExtension(economy, building.type)
      ? ' · HP-Regen 5F AKTIV'
      : '';
    return `${hpText} · ${energyLabel}${lowNote}${regenNote} · Kurzes Tippen auf Karte setzt Sammelpunkt`;
  }
  if (building.type === 'metal_refinery') {
    const harvStatus = building.harvesterId
      ? 'Erzsammler aktiv'
      : building.harvesterRespawnActive
        ? `Nachbau läuft (${Math.ceil(12 - building.harvesterRespawnTimer)}s)`
        : building.autoRespawnEnabled
          ? 'Wartet auf 100 Fe'
          : 'Auto-Respawn pausiert';
    return `${hpText} · ${energyLabel} · ${harvStatus}`;
  }
  if (building.type === 'he3_extractor') {
    const nextPodSec = Math.max(0, Math.ceil((def.catapultIntervalSec ?? 30) - building.catapultTimerSec));
    const lowNote = pEnergy.isLowPower ? ' · -50 % Förderung' : '';
    return `${hpText} · ${energyLabel} · Lager: ${Math.floor(building.storedHe3)} ³He · Katapult in ${nextPodSec}s${lowNote}`;
  }
  if (building.type === 'fusion_reactor') {
    const shieldStatus = hasEnergyShieldsUnlocked(economy) ? 'Schilde AN' : 'Schilde AUS';
    const weaponStatus = hasTechUpgrade(economy, 'energy_weapons')
      ? 'Energiewaffen AN'
      : 'Energiewaffen AUS';
    const fusionStatus = economy.he3BoostActive
      ? '³He-Boost AKTIV (+25 % Reaktor-MW · +30 % Turm-Feuerrate)'
      : 'Grundbetrieb +20 MW';
    return `${hpText} · ${energyLabel} · ${shieldStatus} · ${weaponStatus} · ${fusionStatus}`;
  }
  if (building.type === 'reactor') {
    const extras: string[] = [];
    const effRatio = getReactorEfficiencyBonusRatio(building);
    if (effRatio > 0) extras.push(`Effizienz +${Math.round(effRatio * 100)} %`);
    if ((building.overclockRemainingSec ?? 0) > 0) {
      extras.push(`Overclock AKTIV (${formatTimerMMSS(building.overclockRemainingSec ?? 0)})`);
    } else if ((building.overclockCooldownSec ?? 0) > 0) {
      extras.push(`OC-Cooldown ${formatTimerMMSS(building.overclockCooldownSec ?? 0)}`);
    }
    if (economy.reactorExplosionProtected) {
      extras.push('Ex-Schutz AKTIV');
    } else {
      const blastCfg = BUILDINGS_CONFIG.upgradeRules.reactor.explosion;
      const blastDmg = Math.round(def.hp * blastCfg.damageBaseHpRatio);
      extras.push(`Explosion ${blastCfg.radiusTiles}F (${blastDmg} DMG)`);
    }
    return `${hpText} · ${energyLabel} · ${extras.join(' · ')}`;
  }
  if (building.type === 'turret_ground' || building.type === 'turret_aa') {
    const spike = def.firingEnergySpike ?? 5;
    const mode = getEffectiveTurretMode(building);
    const modeSpec = getTurretModeWeaponSpec(mode);
    const modeLabel = mode === 'air' ? 'LUFT (Flak)' : 'BODEN (Kanone)';
    const switchRem = building.turretSwitchRemainingSec ?? 0;
    const switchCd = building.turretSwitchCooldownSec ?? 0;
    const modeStatus =
      switchRem > 0
        ? `Umbau → ${building.turretTargetMode === 'air' ? 'LUFT' : 'BODEN'} (${switchRem.toFixed(1)}s · feuert nicht)`
        : switchCd > 0
          ? `Modus: ${modeLabel} · Umschalt-CD ${Math.ceil(switchCd)}s`
          : `Modus: ${modeLabel}`;
    const wUnlocked = hasTurretWeaponTypeExtension(economy, building.type);
    const wMode = getEffectiveWeaponMode(building);
    const wRem = building.weaponSwitchRemainingSec ?? 0;
    const weaponTag = !wUnlocked
      ? 'Waffentyp: Kinetik (Erw. ³He)'
      : wRem > 0
        ? `Waffentyp → ${building.weaponTargetMode === 'energy' ? 'Energie' : 'Kinetik'} (${wRem.toFixed(1)}s)`
        : wMode === 'energy'
          ? `Waffentyp: Energie (+${extraWeaponMw} MW)`
          : 'Waffentyp: Kinetik';
    const fireEnergy = building.isFiring
      ? `${effectiveDisplayEnergy - spike} MW (FEUERT +${spike} MW)`
      : `${energyLabel} (+${spike} MW im Feuer)`;
    const lowPowerNote = pEnergy.isLowPower ? ' · Energiemangel: -50 % Feuerrate' : '';
    return `${hpText} · ${modeStatus} · ${weaponTag} · ${fireEnergy} · RW ${modeSpec.range}F${lowPowerNote}`;
  }
  if (building.type === 'wall') {
    const hasSelfRepair = hasGlobalBuildingExtension(economy, 'wall_self_repair');
    const repairText = hasSelfRepair
      ? pEnergy.isLowPower
        ? ' · Selbstreparatur pausiert (Energiemangel)'
        : ' · Globale Selbstreparatur AKTIV'
      : '';
    return `${hpText} · 0 MW · Blockiert Bodentruppen & lenkt Bodenfeuer um${repairText}`;
  }
  if (building.type === 'hq') {
    return `${hpText} · ${energyLabel} · +${def.passiveMetalPerSec ?? 5} Erd-Fe/s · Sicht ${def.sight}F · Boden/Luft-Turm 2×`;
  }
  if (building.type === 'moon_outpost') {
    return `${hpText} · ${energyLabel} · +${def.passiveMetalPerSec ?? 5} Mond-Fe/s · Boden/Luft-Turm 2× · 41×41 Zone`;
  }
  if (building.type === 'moon_miner') {
    const effRate = pEnergy.isLowPower
      ? (def.passiveMetalPerSec ?? 10) * (pEnergy.harvestMultiplier ?? 0.5)
      : (def.passiveMetalPerSec ?? 10);
    return `${hpText} · ${energyLabel} · +${effRate} Mond-Fe/s${pEnergy.isLowPower ? ' (-50 % Mangel)' : ''} (passiv · max. 2)`;
  }
  if (building.type === 'base_artillery') {
    const spec = describeBaseArtillery(building);
    const statusText = spec ? spec.statusLabel : 'Lade...';
    return `${hpText} · ${energyLabel} · ${statusText} · Globale Reichweite (5F Flächenschaden · max. 80 % HQ-HP)`;
  }
  return `${hpText} · ${energyLabel} · Sicht ${def.sight}F`;
}

export type BuildingMenuTabId = 'build' | 'recruit' | 'upgrade' | 'extensions';

/**
 * Bestimmt den sinnvollsten Standard-Reiter bei Auswahl eines neuen Gebäudes,
 * sodass immer genau ein Reiter aufgeklappt ist und sich Menüs nie überdecken.
 */
export function getDefaultBuildingTab(
  building: BuildingEntity,
  isZoneProvider: boolean
): BuildingMenuTabId {
  if (isZoneProvider) return 'build';
  if (building.status === 'completed' && getProducibleUnitsForBuilding(building.type).length > 0) {
    return 'recruit';
  }
  if (building.type === 'fusion_reactor') return 'extensions';
  return 'upgrade';
}

export function applyAccordionExpanded(
  panel: HTMLElement,
  toggleBtn: HTMLButtonElement | null,
  expanded: boolean
): void {
  panel.classList.toggle('collapsed', !expanded);
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    const chevron = toggleBtn.querySelector('.accordion-chevron');
    if (chevron) chevron.textContent = expanded ? '▾' : '▸';
  }
}

export interface BuildingContextCallbacks {
  onEnqueueUnit: (buildingId: number, unitType: UnitTypeId) => void;
  onCancelQueueItem: (buildingId: number, queueIndex: number) => void;
  onToggleHarvesterRespawn: (buildingId: number) => void;
  onToggleSellBuilding: (buildingId: number) => void;
  onToggleRepairBuilding: (buildingId: number) => void;
  onUpgradeBuilding: (buildingId: number) => void;
  onBuyBuildingExtension: (buildingId: number, extensionId: BuildingExtensionId) => void;
  onActivateReactorOverclock: (buildingId: number) => void;
  onSwitchTurretMode: (buildingId: number) => void;
  onSwitchBuildingWeaponMode: (buildingId: number) => void;
  onBuyTechUpgrade: (upgradeId: TechUpgradeId, buildingId?: number) => void;
  onToggleArtilleryTargetMode: (buildingId: number) => void;
}

/**
 * Schlüssel ausschließlich für die festen unteren Gebäude-Schaltflächen (ohne Warteschlangen-Fortschritt),
 * damit Rekrutierungsbuttons beim Hinzufügen oder Trainieren weder verrutschen noch neu gebaut werden.
 */
export function buildBuildingContextKey(
  building: BuildingEntity,
  economy: PlayerEconomy,
  nowMs: number
): string {
  const sellKey = building.sellingRemainingSec !== null ? building.sellingRemainingSec.toFixed(0) : '-';
  const planetMetal = getPlanetMetal(economy, building.planet);
  const extCount = building.extensions?.length ?? 0;
  const repairSpec = describeManualBuildingRepair(building, economy, nowMs);
  const repairKey = repairSpec
    ? `${repairSpec.active ? 1 : 0}:${repairSpec.canToggle ? 1 : 0}:${Math.ceil(repairSpec.combatCooldownSec)}:${Math.ceil(repairSpec.estimatedRemainingFe / 5)}`
    : '-';
  return `B|${building.id}|${building.status}|${building.level ?? 1}|${extCount}|${building.autoRespawnEnabled}|${sellKey}|${repairKey}|${Math.floor(planetMetal / 20)}`;
}

/**
 * Separater Schlüssel für das Warteschlangen-Band direkt über den Rekrutierungsbuttons.
 */
export function buildProductionQueueKey(building: BuildingEntity): string {
  if (building.status !== 'completed' || building.productionQueue.length === 0) {
    return '';
  }
  return building.productionQueue
    .map((q, idx) =>
      idx === 0
        ? `${q.id}:${Math.floor((q.elapsedSec / Math.max(0.1, q.totalTimeSec)) * 25)}`
        : `${q.id}`
    )
    .join(',');
}

/**
 * Erzeugt die schwebenden Gebäude-Kontextaktionen (Auto-Respawn für Raffinerie, Abriss).
 * Einheiten-Rekrutierung und Warteschlange sitzen im kompakten Panel unter der Minimap.
 */
export function renderBuildingContextActions(
  container: HTMLElement,
  building: BuildingEntity,
  economy: PlayerEconomy,
  callbacks: BuildingContextCallbacks,
  nowMs: number
): void {
  const def = getBuildingDefinition(building.type);
  container.innerHTML = '';

  let hasAny = false;

  const repairSpec = describeManualBuildingRepair(building, economy, nowMs);
  if (repairSpec) {
    const repairBtn = document.createElement('button');
    repairBtn.type = 'button';
    repairBtn.className = repairSpec.active
      ? 'hud-btn btn-repair-active'
      : repairSpec.canToggle
        ? 'hud-btn btn-repair'
        : 'hud-btn btn-repair-locked';
    repairBtn.disabled = !repairSpec.canToggle;
    repairBtn.textContent = repairSpec.active
      ? `Reparatur pausieren (~${repairSpec.estimatedRemainingFe} Fe)`
      : repairSpec.combatCooldownSec > 0
        ? `Reparieren (Beschuss ${Math.ceil(repairSpec.combatCooldownSec)}s)`
        : `Reparieren (~${repairSpec.estimatedRemainingFe} Fe)`;
    repairBtn.title = repairSpec.active
      ? 'Erneut klicken zum Pausieren · Stoppt automatisch bei Beschuss (4 s) oder Fe-Mangel'
      : 'Manuelle Gebäudereparatur (75 % Gebäudepreis für 100 % HP · pausierbar · 4 s nach Beschuss)';
    repairBtn.addEventListener('click', () => callbacks.onToggleRepairBuilding(building.id));
    container.appendChild(repairBtn);
    hasAny = true;
  }

  if (building.type === 'metal_refinery' && building.status === 'completed') {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = building.autoRespawnEnabled
      ? 'hud-btn btn-respawn-on'
      : 'hud-btn btn-respawn-off';
    toggleBtn.textContent = building.autoRespawnEnabled
      ? 'Auto-Respawn: AN (100 Fe)'
      : 'Auto-Respawn: AUS';
    toggleBtn.addEventListener('click', () => callbacks.onToggleHarvesterRespawn(building.id));
    container.appendChild(toggleBtn);
    hasAny = true;
  }

  if (def.sellable) {
    const refund = Math.round(
      getBuildingTotalInvestedFe(building) * BUILDINGS_CONFIG.buildingRules.sellRefundRatio
    );
    const sellBtn = document.createElement('button');
    sellBtn.type = 'button';
    sellBtn.className =
      building.sellingRemainingSec !== null ? 'hud-btn btn-sell-active' : 'hud-btn btn-sell';
    sellBtn.textContent =
      building.sellingRemainingSec !== null
        ? `Abriss abbrechen (${Math.ceil(building.sellingRemainingSec)}s)`
        : `Abreißen (+${refund} Fe)`;
    sellBtn.addEventListener('click', () => callbacks.onToggleSellBuilding(building.id));
    container.appendChild(sellBtn);
    hasAny = true;
  }

  container.classList.toggle('hidden', !hasAny);
}

/**
 * Rendert das getrennte Produktions-Warteschlangen-Band direkt über den festen Rekrutierungsbuttons.
 */
export function renderProductionQueueBand(
  queueBar: HTMLElement,
  building: BuildingEntity,
  callbacks: BuildingContextCallbacks
): void {
  if (building.status !== 'completed' || building.productionQueue.length === 0) {
    queueBar.classList.add('hidden');
    queueBar.innerHTML = '';
    return;
  }

  queueBar.innerHTML = '';
  queueBar.classList.remove('hidden');

  const label = document.createElement('span');
  label.className = 'queue-band-label';
  label.textContent = `WARTESCHLANGE (${building.productionQueue.length}/6)`;
  queueBar.appendChild(label);

  const strip = document.createElement('div');
  strip.className = 'queue-strip';

  building.productionQueue.forEach((item, idx) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = idx === 0 ? 'queue-pill queue-active' : 'queue-pill';
    const pct = Math.min(100, Math.round((item.elapsedSec / Math.max(0.1, item.totalTimeSec)) * 100));
    if (idx === 0) {
      pill.style.setProperty('--queue-progress', `${pct}%`);
      pill.textContent = `${UNIT_SHORT_NAMES[item.unitType]} ${pct}% ✕`;
    } else {
      pill.textContent = `${UNIT_SHORT_NAMES[item.unitType]} ✕`;
    }
    pill.title = 'Klicken zum Abbrechen (100 % Fe erstattet)';
    pill.addEventListener('click', () => callbacks.onCancelQueueItem(building.id, idx));
    strip.appendChild(pill);
  });

  queueBar.appendChild(strip);
}
