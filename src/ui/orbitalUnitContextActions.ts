import { getTechUpgradeDefinition, getUnitDefinition } from '../config';
import { hasTechUpgrade } from '../simulation/combatSystems';
import { getPlanetMetal } from '../simulation/economy';
import { hasRequiredBuildingForTechUpgrade } from '../simulation/techUpgrades';
import type { TransportCapacityInfo } from '../simulation/transport';
import type { BuildingEntity, PlayerEconomy, UnitEntity } from '../types/game';
import type { UnitContextCallbacks } from './unitContextActions';

export type ContextBtnAdder = (
  label: string,
  className: string,
  disabled: boolean,
  onClick: () => void,
  title?: string
) => void;

/**
 * Rendert die Orbital-Transporter-Kontextaktionen (Auto-³He, Fahrzeugtransport-Upgrade,
 * Mond-Außenposten-Kit, Fe-Fracht, Truppen- & ³He-Verladung sowie Planeten-Transit).
 */
export function renderOrbitalContextButtons(
  unit: UnitEntity,
  cap: TransportCapacityInfo,
  economy: PlayerEconomy,
  callbacks: UnitContextCallbacks,
  hasMoonOutpost: boolean,
  addBtn: ContextBtnAdder,
  allBuildings: BuildingEntity[] = []
): void {
  if (!unit.orbital) return;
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

  if (!hasTechUpgrade(economy, 'vehicle_transport')) {
    const vt = getTechUpgradeDefinition('vehicle_transport');
    const hasReqBuilding = hasRequiredBuildingForTechUpgrade(
      'vehicle_transport',
      'player',
      allBuildings
    );
    const affordable = getPlanetMetal(economy, unit.planet) >= vt.costMetal;
    addBtn(
      hasReqBuilding
        ? `Fahrzeugtransport (${vt.costMetal} Fe)`
        : 'Fahrzeugtransport (Flugfeld/Raumh. St. 2)',
      hasReqBuilding ? 'btn-orbital-action' : 'btn-weapon-locked',
      !hasReqBuilding || !affordable,
      () => callbacks.onBuyTechUpgrade('vehicle_transport'),
      hasReqBuilding ? vt.description : 'Benötigt Flugfeld oder Raumhafen auf Stufe 2'
    );
  }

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
      addBtn(`Fe entladen (${currentMetalCargo} Fe)`, 'btn-orbital-action', false, () =>
        callbacks.onUnloadMetalOrbital(unit.id)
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
    addBtn(`Zum Mond starten (${def.orbitTransitSec ?? 15}s)`, 'btn-orbital-action', false, () =>
      callbacks.onLaunchOrbital(unit.id)
    );
  } else {
    if (unit.orbital.hasMoonHqKit) {
      const deployLabel = isDeploying
        ? `Entfaltet Außenposten (${Math.ceil(unit.orbital.deployingHqSec!)}s)`
        : hasMoonOutpost
          ? 'Max. 1 Mond-Außenposten aktiv'
          : `Mond-Außenposten entfalten (${def.moonHqDeploySec ?? 10}s)`;
      addBtn(deployLabel, 'btn-orbital-action', isDeploying || hasMoonOutpost, () =>
        callbacks.onDeployMoonHq(unit.id)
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

    addBtn(`Zur Erde starten (${def.orbitTransitSec ?? 15}s)`, 'btn-orbital-action', isDeploying, () =>
      callbacks.onLaunchOrbital(unit.id)
    );
  }
}
