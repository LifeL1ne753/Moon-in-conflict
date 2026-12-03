import {
  getTechUpgradeDefinition,
  getUnitDefinition,
  UNIT_COUNTER_HINTS,
  UNIT_DISPLAY_NAMES,
  UNITS_CONFIG,
  type TechUpgradeId
} from '../config';
import {
  canUnitSwitchWeaponMode,
  getEffectiveWeaponMode,
  getUnitFirepowerMultiplier,
  hasStealthUnlocked,
  hasTechUpgrade
} from '../simulation/combatSystems';
import { getPlanetMetal } from '../simulation/economy';
import { HARVESTER_STATE_LABELS } from '../simulation/harvester';
import { canUnitStealth } from '../simulation/stealth';
import { formatSupplyCargoLabel } from '../simulation/teamSupply';
import { hasRequiredBuildingForTechUpgrade } from '../simulation/techUpgrades';
import { getTransportCapacityInfo } from '../simulation/transport';
import type { BuildingEntity, PlayerEconomy, UnitEntity, WeaponDamageMode } from '../types/game';
import { renderOrbitalContextButtons } from './orbitalUnitContextActions';

/**
 * Formatiert Titel und Detailzeile für die ausgewählte(n) Einheit(en) im unteren Auswahl-Chip.
 */
export function formatUnitSelectionSummary(
  selectedUnits: UnitEntity[],
  economy?: PlayerEconomy
): {
  title: string;
  meta: string;
  isHarvester: boolean;
} {
  const count = selectedUnits.length;
  const first = selectedUnits[0];
  const firstDef = getUnitDefinition(first.type);
  const shieldText =
    (first.maxShield ?? 0) > 0
      ? ` · Schild ${Math.ceil(first.shield ?? 0)}/${first.maxShield}`
      : '';

  if (first.type === 'ore_harvester' && first.harvester) {
    const stateLabel = first.harvester.waitingAtRefinery
      ? 'Wartet an Raffinerie (Quellen voll)'
      : (HARVESTER_STATE_LABELS[first.harvester.state] ?? first.harvester.state);
    const cargoPct = Math.round(first.harvester.cargoRatio * 100);
    return {
      title: `${UNIT_DISPLAY_NAMES.ore_harvester} (Autonom)`,
      meta: `HP ${Math.ceil(first.hp)}/${first.maxHp}${shieldText} · Status: ${stateLabel} · Ladung: ${cargoPct}%`,
      isHarvester: true
    };
  }

  if (first.type === 'team_supply_transporter' && first.supply) {
    const cargoLabel = formatSupplyCargoLabel(first.supply.cargoKind, first.supply.amount);
    return {
      title: `${UNIT_DISPLAY_NAMES.team_supply_transporter} (Autonom)`,
      meta: `HP ${Math.ceil(first.hp)}/${first.maxHp}${shieldText} · Fracht: ${cargoLabel} → Verbündetes HQ (nicht steuerbar)`,
      isHarvester: true
    };
  }

  if (selectedUnits.every((u) => u.type === first.type)) {
    const name = UNIT_DISPLAY_NAMES[first.type];
    const domainLabel = firstDef.domain === 'air' ? 'Luft (VTOL)' : 'Boden (A*)';
    const cap = getTransportCapacityInfo(first, economy);
    const extraCargo = cap.isTransport ? ` · Fracht: ${cap.label}` : '';
    const effDps = Math.round(firstDef.dps * getUnitFirepowerMultiplier(first.type, economy));
    const weaponText = canUnitSwitchWeaponMode(first)
      ? (first.weaponSwitchRemainingSec ?? 0) > 0
        ? ` · Umrüstung → ${first.weaponTargetMode === 'energy' ? 'Energie' : 'Kinetik'} (${(first.weaponSwitchRemainingSec ?? 0).toFixed(1)}s)`
        : ` · Waffe: ${getEffectiveWeaponMode(first) === 'energy' ? 'Energie' : 'Kinetik'}`
      : '';
    const stealthText = first.stealthed
      ? first.detectedByEnemy
        ? ' · TARNUNG (ENTTARNT!)'
        : ' · TARNUNG AKTIV (+Sicht)'
      : '';
    const orbitalExtra =
      first.type === 'orbital_transporter' && first.orbital
        ? (first.orbital.metalCargo ?? 0) > 0
          ? ` · Fe: ${first.orbital.metalCargo} Fe`
          : first.orbital.autoHe3Transport
            ? ` · Auto-³He: AN (${first.orbital.he3Cargo}/${firstDef.cargoHe3 ?? 150})`
            : first.orbital.he3Cargo > 0
              ? ` · ³He: ${first.orbital.he3Cargo}/${firstDef.cargoHe3 ?? 150}`
              : ''
        : '';
    return {
      title: count === 1 ? name : `${count}× ${name}`,
      meta: `HP ${Math.ceil(first.hp)}/${first.maxHp}${shieldText} · DPS ${effDps} · RW ${firstDef.range} · ${domainLabel}${weaponText}${stealthText}${extraCargo}${orbitalExtra} · ${UNIT_COUNTER_HINTS[first.type]}`,
      isHarvester: false
    };
  }

  const typesCount = new Set(selectedUnits.map((u) => u.type)).size;
  return {
    title: `${count} Einheiten ausgewählt (${typesCount} Typen)`,
    meta: 'Kurzer Klick bewegt · Klick auf Feind greift an · Shift+Ziehen / Lasso wählt Gruppen',
    isHarvester: false
  };
}

export interface UnitContextCallbacks {
  onLoadNearbyTransport: (unitId: number) => void;
  onUnloadTransport: (unitId: number) => void;
  onLoadMoonHqKit: (unitId: number) => void;
  onLoadMetalOrbital: (unitId: number) => void;
  onUnloadMetalOrbital: (unitId: number) => void;
  onLoadHe3Orbital: (unitId: number) => void;
  onLaunchOrbital: (unitId: number) => void;
  onToggleAutoHe3: (unitId: number) => void;
  onDeployMoonHq: (unitId: number) => void;
  onSwitchUnitWeaponMode: (targetMode?: WeaponDamageMode) => void;
  onToggleStealth: (enabled?: boolean) => void;
  onBuyTechUpgrade: (upgradeId: TechUpgradeId, buildingId?: number) => void;
}

/**
 * Schlüssel für die Kontext-Schaltflächen ausgewählter Einheiten
 * (Tarnmodus, Kinetik/Energie-Waffenwechsel, Fahrzeugtransport & Orbital-Aktionen).
 */
export function buildUnitContextKey(
  selectedUnits: UnitEntity[],
  economy: PlayerEconomy,
  hasMoonOutpost = false,
  allBuildings: BuildingEntity[] = []
): string {
  if (selectedUnits.length === 0) return '';
  const first = selectedUnits[0];
  const stealthUnits = selectedUnits.filter((u) => canUnitStealth(u));
  const stealthOnCount = stealthUnits.filter((u) => u.stealthed).length;
  const switchUnits = selectedUnits.filter((u) => canUnitSwitchWeaponMode(u));
  const energyCount = switchUnits.filter((u) => getEffectiveWeaponMode(u) === 'energy').length;
  const maxSwRem = switchUnits.reduce((m, u) => Math.max(m, u.weaponSwitchRemainingSec ?? 0), 0);
  const maxSwCd = switchUnits.reduce((m, u) => Math.max(m, u.weaponSwitchCooldownSec ?? 0), 0);
  const single = selectedUnits.length === 1 ? first : null;
  const cap = single ? getTransportCapacityInfo(single, economy) : null;
  const orb = single?.orbital;

  if (stealthUnits.length === 0 && switchUnits.length === 0 && !cap?.isTransport) {
    return '';
  }

  return [
    selectedUnits.length,
    single ? single.id : 'multi',
    first.type,
    first.planet,
    stealthUnits.length,
    stealthOnCount,
    hasStealthUnlocked(economy) ? 'st1' : 'st0',
    switchUnits.length,
    energyCount,
    Math.ceil(maxSwRem * 2),
    Math.ceil(maxSwCd),
    hasTechUpgrade(economy, 'energy_weapons') ? 'ew1' : 'ew0',
    hasTechUpgrade(economy, 'vehicle_transport') ? 'vt1' : 'vt0',
    hasRequiredBuildingForTechUpgrade('vehicle_transport', 'player', allBuildings) ? 'vtr1' : 'vtr0',
    cap?.usedSlots ?? 0,
    orb?.hasMoonHqKit ? 'kit' : '-',
    orb?.he3Cargo ?? 0,
    orb?.metalCargo ?? 0,
    orb?.autoHe3Transport ? 'auto1' : 'auto0',
    orb?.deployingHqSec !== null && orb?.deployingHqSec !== undefined
      ? Math.ceil(orb.deployingHqSec)
      : '-',
    hasMoonOutpost ? 'mo1' : 'mo0',
    Math.floor(getPlanetMetal(economy, first.planet) / 25)
  ].join('|');
}

export function renderUnitContextActions(
  container: HTMLElement,
  selectedUnits: UnitEntity[],
  economy: PlayerEconomy,
  callbacks: UnitContextCallbacks,
  hasMoonOutpost = false,
  allBuildings: BuildingEntity[] = []
): void {
  if (selectedUnits.length === 0) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  const stealthUnits = selectedUnits.filter((u) => canUnitStealth(u));
  const switchUnits = selectedUnits.filter((u) => canUnitSwitchWeaponMode(u));
  const single = selectedUnits.length === 1 ? selectedUnits[0] : null;
  const cap = single ? getTransportCapacityInfo(single, economy) : null;

  if (stealthUnits.length === 0 && switchUnits.length === 0 && !cap?.isTransport) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.innerHTML = '';
  container.classList.remove('hidden');

  const addBtn = (
    label: string,
    className: string,
    disabled: boolean,
    onClick: () => void,
    title?: string
  ) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hud-btn ${className}`;
    btn.disabled = disabled;
    btn.textContent = label;
    if (title) btn.title = title;
    btn.addEventListener('click', onClick);
    container.appendChild(btn);
  };

  // 1. Tarnmodus-Umschalter für Aufklärer & Buggy (ab Kaserne/Fabrik Stufe 2 freischaltbar)
  if (stealthUnits.length > 0) {
    const stealthUnlocked = hasStealthUnlocked(economy);
    if (!stealthUnlocked) {
      addBtn(
        'Tarnmodus (St. 2 Upgrade nötig)',
        'btn-weapon-locked',
        true,
        () => {},
        'Tarnmodus in Kaserne oder Fahrzeugfabrik ab Stufe 2 freischalten'
      );
    } else {
      const anyUnstealthed = stealthUnits.some((u) => !u.stealthed);
      const allStealthed = !anyUnstealthed;
      addBtn(
        allStealthed ? 'Tarnmodus: AN' : 'Tarnmodus: AUS',
        allStealthed ? 'btn-stealth-on' : 'btn-stealth-off',
        false,
        () => callbacks.onToggleStealth(anyUnstealthed),
        'Langsamer, +4 Sichtfeld, kein Auto-Angriff, erkennt getarnte Feinde auf 6 F'
      );
    }
  }

  // 2. Kinetik / Energie-Waffenwechsel für Kampfeinheiten
  if (switchUnits.length > 0) {
    const rules = UNITS_CONFIG.weaponModeRules;
    const unlocked = hasTechUpgrade(economy, 'energy_weapons');
    const ready = switchUnits.filter(
      (u) => (u.weaponSwitchRemainingSec ?? 0) <= 0 && (u.weaponSwitchCooldownSec ?? 0) <= 0
    );
    const planetMetal = getPlanetMetal(economy, selectedUnits[0].planet);

    if (!unlocked) {
      addBtn(
        'Energiewaffen (Labor nötig)',
        'btn-weapon-locked',
        true,
        () => {},
        'Im Labor (Fusionsreaktor) Energiewaffen für Einheiten freischalten'
      );
    } else if (ready.length === 0) {
      const remSw = Math.max(...switchUnits.map((u) => u.weaponSwitchRemainingSec ?? 0));
      const remCd = Math.max(...switchUnits.map((u) => u.weaponSwitchCooldownSec ?? 0));
      addBtn(
        remSw > 0 ? `Umrüstung (${remSw.toFixed(1)}s)` : `Waffen-CD (${Math.ceil(remCd)}s)`,
        'btn-weapon-locked',
        true,
        () => {}
      );
    } else {
      const targetMode: WeaponDamageMode = ready.some(
        (u) => getEffectiveWeaponMode(u) === 'kinetic'
      )
        ? 'energy'
        : 'kinetic';
      const switchCount = ready.filter((u) => getEffectiveWeaponMode(u) !== targetMode).length;
      const totalCost = switchCount * rules.unitSwitchCostFe;
      const affordable = planetMetal >= rules.unitSwitchCostFe;
      addBtn(
        targetMode === 'energy'
          ? `⚡ Energie (${totalCost} Fe · ${rules.switchTimeSec}s)`
          : `⇄ Kinetik (${totalCost} Fe · ${rules.switchTimeSec}s)`,
        targetMode === 'energy' ? 'btn-weapon-energy' : 'btn-weapon-kinetic',
        !affordable,
        () => callbacks.onSwitchUnitWeaponMode(targetMode),
        targetMode === 'energy'
          ? 'Stark gegen Energieschilde · 5s Umrüstung + 10s Cooldown'
          : 'Stark gegen Basis-HP/Panzerung · 5s Umrüstung + 10s Cooldown'
      );
    }
  }

  // 3. Transporter-Kontextaktionen (bei Einzelauswahl)
  if (!single || !cap?.isTransport) return;

  if (single.type === 'tactical_dropship' || single.type === 'recon_buggy') {
    addBtn(
      `Einladen (${cap.usedSlots}/${cap.maxSlots})`,
      'btn-transport',
      cap.usedSlots >= cap.maxSlots,
      () => callbacks.onLoadNearbyTransport(single.id)
    );
    addBtn(
      `Ausladen (${single.cargo.length})`,
      'btn-transport',
      single.cargo.length === 0,
      () => callbacks.onUnloadTransport(single.id)
    );
    if (single.type === 'tactical_dropship' && !hasTechUpgrade(economy, 'vehicle_transport')) {
      const vt = getTechUpgradeDefinition('vehicle_transport');
      const hasReqBuilding = hasRequiredBuildingForTechUpgrade(
        'vehicle_transport',
        'player',
        allBuildings
      );
      const affordable = getPlanetMetal(economy, single.planet) >= vt.costMetal;
      addBtn(
        hasReqBuilding
          ? `Fahrzeugtransport (${vt.costMetal} Fe)`
          : 'Fahrzeugtransport (Flugfeld/Raumh. St. 2)',
        hasReqBuilding ? 'btn-orbital-action' : 'btn-weapon-locked',
        !hasReqBuilding || !affordable,
        () => callbacks.onBuyTechUpgrade('vehicle_transport'),
        hasReqBuilding
          ? vt.description
          : 'Benötigt Flugfeld oder Raumhafen auf Stufe 2'
      );
    }
    return;
  }

  if (single.type === 'orbital_transporter' && single.orbital) {
    renderOrbitalContextButtons(
      single,
      cap,
      economy,
      callbacks,
      hasMoonOutpost,
      addBtn,
      allBuildings
    );
  }
}
