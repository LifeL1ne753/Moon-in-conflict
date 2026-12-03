import { getUnitDefinition } from '../config';
import type {
  BuildingEntity,
  GameMapData,
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  UnitEntity
} from '../types/game';
import { deliverHe3ToEarth } from './economy';

const EARTH_TURNAROUND_SEC = 1.5;

export interface AutoHe3LaunchFn {
  (
    transporter: UnitEntity,
    sourceUnits: UnitEntity[],
    missions: OrbitalTransitMission[],
    preserveAuto: boolean
  ): { ok: boolean; reason: string };
}

/**
 * Schaltet den automatischen ³He-Pendelmodus eines Orbital-Transporters um.
 */
export function toggleAutoHe3Transport(
  transporter: UnitEntity
): { ok: boolean; enabled: boolean; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, enabled: false, reason: 'Kein Orbital-Transporter' };
  }

  if (transporter.orbital.autoHe3Transport) {
    transporter.orbital.autoHe3Transport = false;
    transporter.orbital.autoHe3WaitSec = 0;
    return { ok: true, enabled: false, reason: 'Auto-³He-Transport deaktiviert' };
  }

  if (transporter.orbital.deployingHqSec !== null) {
    return { ok: false, enabled: false, reason: 'Mond-Außenposten-Entfaltung läuft bereits' };
  }
  if (transporter.orbital.hasMoonHqKit) {
    return {
      ok: false,
      enabled: false,
      reason: 'Mond-Außenposten-Kit erst entfalten, bevor Auto-³He aktiviert wird'
    };
  }
  if (transporter.cargo.length > 0 || (transporter.orbital.metalCargo ?? 0) > 0) {
    return {
      ok: false,
      enabled: false,
      reason: 'Frachtraum erst entladen, bevor Auto-³He aktiviert wird'
    };
  }

  transporter.orbital.autoHe3Transport = true;
  transporter.orbital.autoHe3WaitSec = transporter.planet === 'earth' ? 0.4 : 0;
  transporter.path = [];
  return {
    ok: true,
    enabled: true,
    reason: 'Auto-³He-Transport aktiviert (pendelt ab ≥ 50 % ³He Mond ↔ Erde)'
  };
}

/**
 * Aktualisiert alle Orbital-Transporter mit aktiviertem Auto-³He-Transport:
 * - Auf dem Mond: lädt gespeichertes ³He aus eigenen Extraktoren und startet ab >= 50 % Kapazität zur Erde.
 * - Auf der Erde: entlädt ggf. restliches ³He ans Erdkonto und startet nach kurzer Wendezeit zurück zum Mond.
 */
export function updateAutoHe3Transporters(
  dtSec: number,
  moonMap: GameMapData,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  earthUnits: UnitEntity[],
  moonUnits: UnitEntity[],
  economies: Record<OwnerId, PlayerEconomy>,
  missions: OrbitalTransitMission[],
  launchMission: AutoHe3LaunchFn,
  onAutoLaunch?: (unit: UnitEntity, toPlanet: PlanetId, he3Cargo: number) => void
): void {
  const maxCargo = getUnitDefinition('orbital_transporter').cargoHe3 ?? 150;
  const minLaunchCargo = Math.ceil(maxCargo * 0.5);

  // 1. Transporter auf dem Mond: ³He aufnehmen, bei >= 50 % Kapazität automatisch zur Erde starten
  for (let i = moonUnits.length - 1; i >= 0; i--) {
    const unit = moonUnits[i];
    if (unit.type !== 'orbital_transporter' || !unit.orbital?.autoHe3Transport) continue;

    if (
      unit.orbital.hasMoonHqKit ||
      unit.cargo.length > 0 ||
      (unit.orbital.metalCargo ?? 0) > 0 ||
      unit.orbital.deployingHqSec !== null
    ) {
      unit.orbital.autoHe3Transport = false;
      continue;
    }

    const freeSpace = maxCargo - unit.orbital.he3Cargo;
    let richestExtractor: BuildingEntity | null = null;
    if (freeSpace > 0) {
      for (const b of moonBuildings) {
        if (
          b.owner !== unit.owner ||
          (b.type !== 'he3_extractor' && b.type !== 'moon_outpost') ||
          b.status !== 'completed'
        ) {
          continue;
        }
        if (!richestExtractor || b.storedHe3 > richestExtractor.storedHe3) {
          richestExtractor = b;
        }
        const wholeAvailable = Math.floor(Math.min(maxCargo - unit.orbital.he3Cargo, b.storedHe3));
        if (wholeAvailable >= 1) {
          b.storedHe3 -= wholeAvailable;
          unit.orbital.he3Cargo += wholeAvailable;
        }
      }
    }

    if (unit.orbital.he3Cargo >= minLaunchCargo) {
      const cargo = unit.orbital.he3Cargo;
      const res = launchMission(unit, moonUnits, missions, true);
      if (res.ok) onAutoLaunch?.(unit, 'earth', cargo);
      continue;
    }

    // Optisches Positionieren über dem nächsten eigenen ³He-Extraktor während des Wartens
    if (richestExtractor && unit.path.length === 0) {
      const ts = moonMap.tileSize;
      const ex = (richestExtractor.footprint.minX + richestExtractor.widthTiles * 0.5) * ts;
      const ey = (richestExtractor.footprint.minY + richestExtractor.heightTiles * 0.5) * ts;
      if (Math.hypot(ex - unit.x, ey - unit.y) > ts * 3.2) {
        unit.path = [{ x: ex, y: ey }];
      }
    }
  }

  // 2. Transporter auf der Erde: ggf. entladen und nach kurzer Wendezeit zurück zum Mond starten
  for (let i = earthUnits.length - 1; i >= 0; i--) {
    const unit = earthUnits[i];
    if (unit.type !== 'orbital_transporter' || !unit.orbital?.autoHe3Transport) continue;

    if (unit.orbital.hasMoonHqKit || unit.cargo.length > 0 || (unit.orbital.metalCargo ?? 0) > 0) {
      unit.orbital.autoHe3Transport = false;
      continue;
    }

    if (unit.orbital.he3Cargo > 0) {
      const delivered = unit.orbital.he3Cargo;
      unit.orbital.he3Cargo = 0;
      deliverHe3ToEarth(economies[unit.owner], delivered, earthBuildings, moonBuildings);
    }

    const wait = unit.orbital.autoHe3WaitSec ?? 0;
    if (wait > 0) {
      unit.orbital.autoHe3WaitSec = Math.max(0, wait - dtSec);
      continue;
    }

    const res = launchMission(unit, earthUnits, missions, true);
    if (res.ok) onAutoLaunch?.(unit, 'moon', 0);
  }
}

export function getEarthTurnaroundSec(): number {
  return EARTH_TURNAROUND_SEC;
}
