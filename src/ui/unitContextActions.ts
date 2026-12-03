import { getUnitDefinition, UNIT_COUNTER_HINTS, UNIT_DISPLAY_NAMES } from '../config';
import { HARVESTER_STATE_LABELS } from '../simulation/harvester';
import { formatSupplyCargoLabel } from '../simulation/teamSupply';
import { getTransportCapacityInfo } from '../simulation/transport';
import type { PlayerEconomy, UnitEntity } from '../types/game';

/**
 * Formatiert Titel und Detailzeile für die ausgewählte(n) Einheit(en) im unteren Auswahl-Chip.
 */
export function formatUnitSelectionSummary(selectedUnits: UnitEntity[]): {
  title: string;
  meta: string;
  isHarvester: boolean;
} {
  const count = selectedUnits.length;
  const first = selectedUnits[0];
  const firstDef = getUnitDefinition(first.type);

  if (first.type === 'ore_harvester' && first.harvester) {
    const stateLabel = first.harvester.waitingAtRefinery
      ? 'Wartet an Raffinerie (Quellen voll)'
      : (HARVESTER_STATE_LABELS[first.harvester.state] ?? first.harvester.state);
    const cargoPct = Math.round(first.harvester.cargoRatio * 100);
    return {
      title: `${UNIT_DISPLAY_NAMES.ore_harvester} (Autonom)`,
      meta: `HP ${Math.ceil(first.hp)}/${first.maxHp} · Status: ${stateLabel} · Ladung: ${cargoPct}%`,
      isHarvester: true
    };
  }

  if (first.type === 'team_supply_transporter' && first.supply) {
    const cargoLabel = formatSupplyCargoLabel(first.supply.cargoKind, first.supply.amount);
    return {
      title: `${UNIT_DISPLAY_NAMES.team_supply_transporter} (Autonom)`,
      meta: `HP ${Math.ceil(first.hp)}/${first.maxHp} · Fracht: ${cargoLabel} → Verbündetes HQ (nicht steuerbar)`,
      isHarvester: true
    };
  }

  if (selectedUnits.every((u) => u.type === first.type)) {
    const name = UNIT_DISPLAY_NAMES[first.type];
    const domainLabel = firstDef.domain === 'air' ? 'Luft (VTOL)' : 'Boden (A*)';
    const cap = getTransportCapacityInfo(first);
    const extraCargo = cap.isTransport ? ` · Fracht: ${cap.label}` : '';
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
      meta: `HP ${Math.ceil(first.hp)}/${first.maxHp} · DPS ${firstDef.dps} · RW ${firstDef.range} · ${domainLabel}${extraCargo}${orbitalExtra} · ${UNIT_COUNTER_HINTS[first.type]}`,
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
}

/**
 * Erzeugt die Kontext-Schaltflächen für ausgewählte Transporter
 * (Taktischer Transporter / Dropship, Aufklärungs-Buggy, Orbital-Transporter).
 */
export function buildUnitContextKey(
  unit: UnitEntity,
  economy: PlayerEconomy,
  hasMoonOutpost = false
): string {
  const cap = getTransportCapacityInfo(unit);
  if (!cap.isTransport) return '';
  const orb = unit.orbital;
  return [
    unit.id,
    unit.type,
    unit.planet,
    cap.usedSlots,
    orb?.hasMoonHqKit ? 'kit' : '-',
    orb?.he3Cargo ?? 0,
    orb?.metalCargo ?? 0,
    orb?.autoHe3Transport ? 'auto1' : 'auto0',
    orb?.deployingHqSec !== null && orb?.deployingHqSec !== undefined
      ? Math.ceil(orb.deployingHqSec)
      : '-',
    hasMoonOutpost ? 'mo1' : 'mo0',
    Math.floor(economy.metalEarth / 50)
  ].join('|');
}

export function renderUnitContextActions(
  container: HTMLElement,
  unit: UnitEntity,
  economy: PlayerEconomy,
  callbacks: UnitContextCallbacks,
  hasMoonOutpost = false
): void {
  const cap = getTransportCapacityInfo(unit);
  if (!cap.isTransport) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.innerHTML = '';
  container.classList.remove('hidden');

  const addBtn = (label: string, className: string, disabled: boolean, onClick: () => void) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hud-btn ${className}`;
    btn.disabled = disabled;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    container.appendChild(btn);
  };

  if (unit.type === 'tactical_dropship' || unit.type === 'recon_buggy') {
    addBtn(
      `Einladen (${cap.usedSlots}/${cap.maxSlots})`,
      'btn-transport',
      cap.usedSlots >= cap.maxSlots,
      () => callbacks.onLoadNearbyTransport(unit.id)
    );
    addBtn(
      `Ausladen (${unit.cargo.length})`,
      'btn-transport',
      unit.cargo.length === 0,
      () => callbacks.onUnloadTransport(unit.id)
    );
    return;
  }

  if (unit.type === 'orbital_transporter' && unit.orbital) {
    const def = getUnitDefinition('orbital_transporter');
    const kitCost = def.moonHqKitCost ?? 1000;
    const metalCargoAmount = def.cargoMetal ?? 500;
    const currentMetalCargo = unit.orbital.metalCargo ?? 0;
    const isDeploying = unit.orbital.deployingHqSec !== null;
    const autoHe3On = Boolean(unit.orbital.autoHe3Transport);
    const autoHe3Disabled =
      !autoHe3On &&
      (isDeploying || unit.orbital.hasMoonHqKit || unit.cargo.length > 0 || currentMetalCargo > 0);

    addBtn(
      autoHe3On ? 'Auto-³He-Transport: AN' : 'Auto-³He-Transport: AUS',
      autoHe3On ? 'btn-respawn-on' : 'btn-respawn-off',
      autoHe3Disabled,
      () => callbacks.onToggleAutoHe3(unit.id)
    );

    if (unit.planet === 'earth') {
      const kitLabel = unit.orbital.hasMoonHqKit
        ? 'Außenposten-Kit geladen'
        : hasMoonOutpost
          ? 'Max. 1 Mond-Außenposten'
          : `Mond-Außenposten-Kit (${kitCost} Fe)`;
      addBtn(
        kitLabel,
        'btn-orbital-action',
        unit.orbital.hasMoonHqKit ||
          hasMoonOutpost ||
          unit.cargo.length > 0 ||
          currentMetalCargo > 0 ||
          economy.metalEarth < kitCost,
        () => callbacks.onLoadMoonHqKit(unit.id)
      );
      if (currentMetalCargo > 0) {
        addBtn(
          `Fe entladen (${currentMetalCargo} Fe)`,
          'btn-orbital-action',
          false,
          () => callbacks.onUnloadMetalOrbital(unit.id)
        );
      } else {
        addBtn(
          `Fe laden (${metalCargoAmount} Fe)`,
          'btn-orbital-action',
          unit.orbital.hasMoonHqKit ||
            unit.cargo.length > 0 ||
            unit.orbital.he3Cargo > 0 ||
            economy.metalEarth < metalCargoAmount,
          () => callbacks.onLoadMetalOrbital(unit.id)
        );
      }
      addBtn(
        `Truppen laden (${cap.usedSlots}/${cap.maxSlots})`,
        'btn-transport',
        unit.orbital.hasMoonHqKit || currentMetalCargo > 0 || cap.usedSlots >= cap.maxSlots,
        () => callbacks.onLoadNearbyTransport(unit.id)
      );
      if (unit.cargo.length > 0) {
        addBtn(`Ausladen (${unit.cargo.length})`, 'btn-transport', false, () =>
          callbacks.onUnloadTransport(unit.id)
        );
      }
      addBtn(
        `Zum Mond starten (${def.orbitTransitSec ?? 15}s)`,
        'btn-orbital-action',
        false,
        () => callbacks.onLaunchOrbital(unit.id)
      );
    } else {
      if (unit.orbital.hasMoonHqKit) {
        const deployLabel = isDeploying
          ? `Entfaltet Außenposten (${Math.ceil(unit.orbital.deployingHqSec!)}s)`
          : hasMoonOutpost
            ? 'Max. 1 Mond-Außenposten aktiv'
            : `Mond-Außenposten entfalten (${def.moonHqDeploySec ?? 10}s)`;
        addBtn(
          deployLabel,
          'btn-orbital-action',
          isDeploying || hasMoonOutpost,
          () => callbacks.onDeployMoonHq(unit.id)
        );
      } else {
        addBtn(
          `³He laden (${unit.orbital.he3Cargo}/${def.cargoHe3 ?? 150})`,
          'btn-orbital-action',
          unit.cargo.length > 0 || unit.orbital.he3Cargo >= (def.cargoHe3 ?? 150),
          () => callbacks.onLoadHe3Orbital(unit.id)
        );
      }

      if (unit.cargo.length > 0) {
        addBtn(`Truppen ausladen (${unit.cargo.length})`, 'btn-transport', isDeploying, () =>
          callbacks.onUnloadTransport(unit.id)
        );
      }

      addBtn(
        `Zur Erde starten (${def.orbitTransitSec ?? 15}s)`,
        'btn-orbital-action',
        isDeploying,
        () => callbacks.onLaunchOrbital(unit.id)
      );
    }
  }
}
