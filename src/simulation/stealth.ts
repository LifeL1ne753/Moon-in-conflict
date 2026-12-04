import { getUnitDefinition, UNITS_CONFIG } from '../config';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  OwnerId,
  PlayerEconomy,
  UnitEntity
} from '../types/game';
import { isUnitVisibleTo } from './fogOfWar';
import { getUnitIndividualSpeed } from './groupMovement';
import { areAllies, areEnemies } from './teams';
import { hasStealthUnlocked } from './techUpgrades';

export function canUnitStealth(unit: UnitEntity): boolean {
  return Boolean(getUnitDefinition(unit.type).canStealth);
}

export function getUnitEffectiveSight(unit: UnitEntity): number {
  const def = getUnitDefinition(unit.type);
  if (!unit.stealthed || !def.canStealth) return def.sight;
  return def.sight + (def.stealthSightBonus ?? UNITS_CONFIG.stealthRules.defaultSightBonus);
}

export function getUnitEffectiveSpeed(unit: UnitEntity): number {
  const baseSpeed = getUnitIndividualSpeed(unit);
  if (typeof unit.groupMoveSpeed === 'number' && unit.groupMoveSpeed > 0) {
    return Math.min(baseSpeed, unit.groupMoveSpeed);
  }
  return baseSpeed;
}

export function toggleUnitsStealth(
  units: UnitEntity[],
  economy?: PlayerEconomy,
  explicitEnabled?: boolean
): { ok: boolean; changedCount: number; enabled: boolean; reason: string } {
  const eligible = units.filter((u) => u.hp > 0 && canUnitStealth(u));
  if (eligible.length === 0) {
    return {
      ok: false,
      changedCount: 0,
      enabled: false,
      reason: 'Tarnmodus ist nur für Aufklärer und Buggies verfügbar'
    };
  }

  const nextEnabled =
    explicitEnabled !== undefined ? explicitEnabled : eligible.some((u) => !u.stealthed);

  if (nextEnabled && !hasStealthUnlocked(economy)) {
    return {
      ok: false,
      changedCount: 0,
      enabled: false,
      reason: 'Benötigt Upgrade: Tarnmodus (Kaserne oder Fabrik Stufe 2)'
    };
  }

  let changedCount = 0;
  for (const u of eligible) {
    if (Boolean(u.stealthed) === nextEnabled) continue;
    u.stealthed = nextEnabled;
    if (nextEnabled) {
      // Getarnte Einheiten greifen nicht von selbst an und halten Position
      u.manualTargetUnitId = null;
      u.manualTargetBuildingId = null;
      u.aggroTargetUnitId = null;
      u.returningToAnchor = false;
      u.anchorPos = { x: u.x, y: u.y };
    } else {
      u.stealthRevealedSec = 0;
      u.detectedByEnemy = false;
      u.detectedByProximity = false;
      u.detectedByScout = false;
    }
    changedCount++;
  }

  if (changedCount === 0) {
    return {
      ok: false,
      changedCount: 0,
      enabled: nextEnabled,
      reason: nextEnabled ? 'Tarnmodus ist bereits aktiv' : 'Tarnmodus ist bereits deaktiviert'
    };
  }

  return {
    ok: true,
    changedCount,
    enabled: nextEnabled,
    reason: nextEnabled
      ? `Tarnmodus aktiviert (${changedCount} Einheit(en) · langsamer, +Sicht, kein Auto-Angriff)`
      : `Tarnmodus deaktiviert (${changedCount} Einheit(en))`
  };
}

/**
 * Markiert eine getarnte Einheit bei Kampfhandlung (Feuern) für `combatRevealDurationSec`
 * als für Gegner sichtbar und angreifbar.
 */
export function revealUnitByCombat(unit: UnitEntity): void {
  if (!unit.stealthed) return;
  const dur = UNITS_CONFIG.stealthRules.combatRevealDurationSec;
  unit.stealthRevealedSec = Math.max(unit.stealthRevealedSec ?? 0, dur);
  unit.detectedByEnemy = true;
}

/**
 * Aktualisiert server- & clientseitig die Enttarnung getarnter Einheiten:
 * - Kampfhandlung (`stealthRevealedSec > 0`)
 * - Nähe <= 3 Felder zu gegnerischen Truppen oder fertigen gegnerischen Gebäuden
 * - Früherkennung (> 3 Felder, Standard 6 Felder) durch gegnerische getarnte Aufklärer/Buggies
 */
export function updateStealthDetection(
  dtSec: number,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  map: GameMapData
): void {
  const rules = UNITS_CONFIG.stealthRules;
  const ts = map.tileSize;
  const proxPx = rules.proximityRevealTiles * ts;
  const proxSq = proxPx * proxPx;

  const stealthedScouts: UnitEntity[] = [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (dtSec > 0 && (u.stealthRevealedSec ?? 0) > 0) {
      u.stealthRevealedSec = Math.max(0, (u.stealthRevealedSec ?? 0) - dtSec);
    }
    if (u.hp > 0 && u.stealthed && canUnitStealth(u)) {
      stealthedScouts.push(u);
    }
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.hp <= 0 || !u.stealthed) {
      u.detectedByEnemy = false;
      u.detectedByProximity = false;
      u.detectedByScout = false;
      continue;
    }

    const byCombat = (u.stealthRevealedSec ?? 0) > 0;
    let byProximity = false;
    let byScout = false;

    for (let j = 0; j < units.length; j++) {
      const other = units[j];
      if (other.hp <= 0 || !areEnemies(u.owner, other.owner)) continue;
      const dx = other.x - u.x;
      const dy = other.y - u.y;
      if (dx * dx + dy * dy <= proxSq) {
        byProximity = true;
        break;
      }
    }

    if (!byProximity) {
      for (let j = 0; j < buildings.length; j++) {
        const b = buildings[j];
        if (b.hp <= 0 || b.status !== 'completed' || !areEnemies(u.owner, b.owner)) continue;
        if (distancePointToBuildingRectPx(u.x, u.y, b, ts) <= proxPx) {
          byProximity = true;
          break;
        }
      }
    }

    for (let j = 0; j < stealthedScouts.length; j++) {
      const scout = stealthedScouts[j];
      if (!areEnemies(u.owner, scout.owner)) continue;
      const detectTiles =
        getUnitDefinition(scout.type).stealthDetectRange ?? rules.scoutDetectTiles;
      const detPx = detectTiles * ts;
      const dx = scout.x - u.x;
      const dy = scout.y - u.y;
      if (dx * dx + dy * dy <= detPx * detPx) {
        byScout = true;
        break;
      }
    }

    u.detectedByProximity = byProximity;
    u.detectedByScout = byScout;
    u.detectedByEnemy = byCombat || byProximity || byScout;
  }
}

/**
 * Prüft, ob eine feindliche Einheit sowohl im aktiven Fog-of-War liegt als auch
 * (falls getarnt) aktuell vom gegnerischen Team aufgedeckt wurde.
 */
export function isUnitVisibleAndDetectedTo(
  unit: UnitEntity,
  fog: FogOfWarState,
  map: GameMapData
): boolean {
  if (!isUnitVisibleTo(unit, fog, map)) return false;
  if (unit.stealthed && !unit.detectedByEnemy) return false;
  return true;
}

/**
 * Prüft für Kampf & Zielerfassung, ob ein konkreter Angreifer eine getarnte Einheit sehen/angreifen darf:
 * - Ungetarnte Ziele: immer ja
 * - Durch Kampf oder <= 3F Nähe enttarnt: für alle Gegner im Sichtfeld sichtbar
 * - Durch getarnten Aufklärer/Buggy (> 3F) erkannt: sichtbar für den Aufklärer selbst
 *   sowie für verbündete Einheiten/Türme im direkten Umfeld (`spotShareRadiusTiles`).
 */
export function canAttackerSeeStealthedTarget(
  attackerX: number,
  attackerY: number,
  attackerOwner: OwnerId,
  target: UnitEntity,
  units: UnitEntity[],
  ts: number
): boolean {
  if (!target.stealthed) return true;
  if ((target.stealthRevealedSec ?? 0) > 0 || target.detectedByProximity) return true;
  if (!target.detectedByScout) return false;

  const rules = UNITS_CONFIG.stealthRules;
  const shareSq = (rules.spotShareRadiusTiles * ts) ** 2;

  for (let i = 0; i < units.length; i++) {
    const scout = units[i];
    if (scout.hp <= 0 || !scout.stealthed || !canUnitStealth(scout)) continue;
    if (!areAllies(scout.owner, attackerOwner)) continue;

    const detPx = (getUnitDefinition(scout.type).stealthDetectRange ?? rules.scoutDetectTiles) * ts;
    const tdx = target.x - scout.x;
    const tdy = target.y - scout.y;
    if (tdx * tdx + tdy * tdy > detPx * detPx) continue;

    const adx = attackerX - scout.x;
    const ady = attackerY - scout.y;
    if (adx * adx + ady * ady <= shareSq) {
      return true;
    }
  }
  return false;
}

function distancePointToBuildingRectPx(
  px: number,
  py: number,
  building: BuildingEntity,
  ts: number
): number {
  const minX = building.footprint.minX * ts;
  const maxX = (building.footprint.maxX + 1) * ts;
  const minY = building.footprint.minY * ts;
  const maxY = (building.footprint.maxY + 1) * ts;
  const cx = Math.max(minX, Math.min(maxX, px));
  const cy = Math.max(minY, Math.min(maxY, py));
  return Math.hypot(px - cx, py - cy);
}
