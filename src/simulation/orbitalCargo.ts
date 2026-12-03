import { getBuildingDefinition, getUnitDefinition } from '../config';
import type { BuildingEntity, PlayerEconomy, UnitEntity } from '../types/game';
import { addMetal, spendMetal } from './economy';
import { hasMoonOutpostOrDeploying } from './moonOutpostRules';

/**
 * Lädt das Mond-Außenposten-Kit (1.000 Erd-Fe) in einen freien Orbital-Transporter auf der Erde.
 */
export function loadMoonHqKitOntoTransporter(
  transporter: UnitEntity,
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  moonUnits: UnitEntity[]
): { ok: boolean; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'earth') {
    return { ok: false, reason: 'Mond-Außenposten-Kit kann nur auf der Erde geladen werden' };
  }
  if (transporter.orbital.hasMoonHqKit) {
    return { ok: false, reason: 'Mond-Außenposten-Kit ist bereits geladen' };
  }
  if (hasMoonOutpostOrDeploying(transporter.owner, moonBuildings, moonUnits)) {
    return {
      ok: false,
      reason: 'Maximal 1 Mond-Außenposten gleichzeitig erlaubt (bereits aktiv oder in Entfaltung)'
    };
  }
  if (
    transporter.cargo.length > 0 ||
    transporter.orbital.he3Cargo > 0 ||
    (transporter.orbital.metalCargo ?? 0) > 0
  ) {
    return { ok: false, reason: 'Frachtraum erst entladen, bevor Außenposten-Kit geladen wird' };
  }
  const hasSpaceport = earthBuildings.some(
    (b) => b.owner === transporter.owner && b.type === 'spaceport' && b.status === 'completed'
  );
  if (!hasSpaceport) {
    return { ok: false, reason: 'Fertiger Raumhafen auf der Erde erforderlich' };
  }

  const outpostDef = getBuildingDefinition('moon_outpost');
  const unitDef = getUnitDefinition('orbital_transporter');
  const kitCost = outpostDef.moonKitCost ?? unitDef.moonHqKitCost ?? 1000;
  if (!spendMetal(economy, kitCost, 'earth')) {
    return { ok: false, reason: `Nicht genug Erd-Fe (${kitCost} Fe benötigt)` };
  }

  transporter.orbital.autoHe3Transport = false;
  transporter.orbital.hasMoonHqKit = true;
  return { ok: true, reason: `Mond-Außenposten-Kit geladen (-${kitCost} Erd-Fe)` };
}

/**
 * Lädt 500 Erd-Fe in einen freien Orbital-Transporter auf der Erde für den Transport zum Mond.
 */
export function loadMetalOntoOrbitalTransporter(
  transporter: UnitEntity,
  economy: PlayerEconomy
): { ok: boolean; loaded: number; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, loaded: 0, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'earth') {
    return { ok: false, loaded: 0, reason: 'Fe-Verladung ist nur auf der Erde möglich' };
  }
  if ((transporter.orbital.metalCargo ?? 0) > 0) {
    return {
      ok: false,
      loaded: 0,
      reason: `${transporter.orbital.metalCargo} Erd-Fe sind bereits geladen`
    };
  }
  if (
    transporter.orbital.hasMoonHqKit ||
    transporter.cargo.length > 0 ||
    transporter.orbital.he3Cargo > 0
  ) {
    return { ok: false, loaded: 0, reason: 'Frachtraum ist bereits belegt' };
  }

  const cargoAmount = getUnitDefinition('orbital_transporter').cargoMetal ?? 500;
  if (!spendMetal(economy, cargoAmount, 'earth')) {
    return { ok: false, loaded: 0, reason: `Nicht genug Erd-Fe (${cargoAmount} Fe benötigt)` };
  }

  transporter.orbital.autoHe3Transport = false;
  transporter.orbital.metalCargo = cargoAmount;
  return {
    ok: true,
    loaded: cargoAmount,
    reason: `${cargoAmount} Erd-Fe geladen – bereit für Mond-Transit (15s)`
  };
}

/**
 * Entlädt geladene Fe-Fracht (500 Fe) eines auf der Erde gelandeten Orbital-Transporters
 * zurück ins Erd-Lager (feEarth), damit z. B. das 1.000-Fe-Mond-Außenposten-Kit geladen werden kann.
 */
export function unloadMetalFromOrbitalTransporter(
  transporter: UnitEntity,
  economy: PlayerEconomy
): { ok: boolean; unloaded: number; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, unloaded: 0, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'earth') {
    return {
      ok: false,
      unloaded: 0,
      reason: 'Fe kann nur entladen werden, solange der Transporter auf der Erde gelandet ist'
    };
  }
  const amount = transporter.orbital.metalCargo ?? 0;
  if (amount <= 0) {
    return { ok: false, unloaded: 0, reason: 'Kein Fe im Frachtraum geladen' };
  }

  transporter.orbital.metalCargo = 0;
  addMetal(economy, amount, 'earth');
  return {
    ok: true,
    unloaded: amount,
    reason: `${amount} Fe zurück ins Erd-Lager entladen`
  };
}

/**
 * Lädt gespeichertes ³He aus eigenen Mond-Extraktoren in den Orbital-Transporter.
 */
export function loadHe3FromMoonExtractors(
  transporter: UnitEntity,
  moonBuildings: BuildingEntity[]
): { ok: boolean; loaded: number; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, loaded: 0, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'moon') {
    return { ok: false, loaded: 0, reason: '³He-Aufnahme ist nur auf dem Mond möglich' };
  }
  if (
    transporter.orbital.hasMoonHqKit ||
    transporter.cargo.length > 0 ||
    (transporter.orbital.metalCargo ?? 0) > 0
  ) {
    return { ok: false, loaded: 0, reason: 'Frachtraum ist bereits belegt' };
  }

  const maxCargo = getUnitDefinition('orbital_transporter').cargoHe3 ?? 150;
  const freeSpace = maxCargo - transporter.orbital.he3Cargo;
  if (freeSpace <= 0) {
    return { ok: false, loaded: 0, reason: `³He-Tank voll (${maxCargo} ³He)` };
  }

  let gathered = 0;
  for (const b of moonBuildings) {
    if (
      b.owner !== transporter.owner ||
      (b.type !== 'he3_extractor' && b.type !== 'moon_outpost') ||
      b.status !== 'completed'
    ) {
      continue;
    }
    if (b.storedHe3 <= 0) continue;
    const take = Math.min(freeSpace - gathered, b.storedHe3);
    b.storedHe3 -= take;
    gathered += take;
    if (gathered >= freeSpace) break;
  }

  const rounded = Math.floor(gathered);
  if (rounded <= 0) {
    return { ok: false, loaded: 0, reason: 'Noch kein gespeichertes ³He in Mond-Extraktoren' };
  }

  transporter.orbital.he3Cargo += rounded;
  return {
    ok: true,
    loaded: rounded,
    reason: `${rounded} ³He in Orbital-Transporter geladen`
  };
}
