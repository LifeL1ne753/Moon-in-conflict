import { getUnitDefinition, UNITS_CONFIG } from '../config';
import type { UnitEntity } from '../types/game';

let nextMoveGroupId = 1;

export function resetMoveGroupIdCounter(): void {
  nextMoveGroupId = 1;
}

/**
 * Berechnet das individuelle Grund-Bewegungstempo einer Einheit (Felder/s)
 * inklusive aktiver Modifikatoren wie dem Tarnmodus (ohne Gruppen-Deckelung).
 */
export function getUnitIndividualSpeed(unit: UnitEntity): number {
  const def = getUnitDefinition(unit.type);
  if (!unit.stealthed || !def.canStealth) return def.speed;
  return def.speed * (def.stealthSpeedMult ?? UNITS_CONFIG.stealthRules.defaultSpeedMult);
}

/**
 * Aktualisiert die Gruppen-Tempo-Deckelung eines bestehenden Verbands:
 * - >= 2 verbleibende lebende Einheiten -> einheitlich auf das minimale Tempo des Verbands gedeckelt
 * - <= 1 verbleibende Einheit -> Deckelung sofort aufheben
 */
export function recomputeMoveGroupSpeed(groupId: number, allUnits: UnitEntity[]): void {
  const members: UnitEntity[] = [];
  for (let i = 0; i < allUnits.length; i++) {
    const u = allUnits[i];
    if (u.hp > 0 && u.moveGroupId === groupId) {
      members.push(u);
    }
  }

  if (members.length <= 1) {
    for (let i = 0; i < members.length; i++) {
      members[i].moveGroupId = null;
      members[i].groupMoveSpeed = null;
    }
    return;
  }

  let minSpeed = Infinity;
  for (let i = 0; i < members.length; i++) {
    const speed = getUnitIndividualSpeed(members[i]);
    if (speed < minSpeed) minSpeed = speed;
  }

  const cap = Number.isFinite(minSpeed) && minSpeed > 0 ? minSpeed : null;
  for (let i = 0; i < members.length; i++) {
    members[i].groupMoveSpeed = cap;
  }
}

/**
 * Weist einer Gruppe von Einheiten, die gemeinsam einen MOVE-Befehl erhalten, eine gemeinsame
 * Verbands-ID und das minimale Bewegungstempo aller Verbandsmitglieder zu.
 * Zuvor verlassene Verbände werden sofort neu berechnet (oder bei Einzelrest aufgehoben).
 */
export function assignMoveGroup(orderedUnits: UnitEntity[], allUnits?: UnitEntity[]): void {
  const affectedOldGroups = new Set<number>();
  for (let i = 0; i < orderedUnits.length; i++) {
    const prevId = orderedUnits[i].moveGroupId;
    if (typeof prevId === 'number' && prevId > 0) {
      affectedOldGroups.add(prevId);
    }
  }

  if (orderedUnits.length <= 1) {
    for (let i = 0; i < orderedUnits.length; i++) {
      orderedUnits[i].moveGroupId = null;
      orderedUnits[i].groupMoveSpeed = null;
    }
  } else {
    const groupId = nextMoveGroupId++;
    let minSpeed = Infinity;
    for (let i = 0; i < orderedUnits.length; i++) {
      const speed = getUnitIndividualSpeed(orderedUnits[i]);
      if (speed < minSpeed) minSpeed = speed;
    }
    const cap = Number.isFinite(minSpeed) && minSpeed > 0 ? minSpeed : null;
    for (let i = 0; i < orderedUnits.length; i++) {
      orderedUnits[i].moveGroupId = groupId;
      orderedUnits[i].groupMoveSpeed = cap;
    }
  }

  if (allUnits && affectedOldGroups.size > 0) {
    for (const oldGroupId of affectedOldGroups) {
      recomputeMoveGroupSpeed(oldGroupId, allUnits);
    }
  }
}

/**
 * Entfernt eine oder mehrere Einheiten aus ihrem aktuellen Bewegungsverband
 * und hebt/aktualisiert die Gruppen-Tempo-Deckelung der übrigen Verbandsmitglieder sofort.
 */
export function removeUnitsFromMoveGroups(
  unitsToDetach: UnitEntity[],
  allUnits?: UnitEntity[]
): void {
  const affectedOldGroups = new Set<number>();
  for (let i = 0; i < unitsToDetach.length; i++) {
    const u = unitsToDetach[i];
    if (typeof u.moveGroupId === 'number' && u.moveGroupId > 0) {
      affectedOldGroups.add(u.moveGroupId);
    }
    u.moveGroupId = null;
    u.groupMoveSpeed = null;
  }

  if (allUnits && affectedOldGroups.size > 0) {
    for (const oldGroupId of affectedOldGroups) {
      recomputeMoveGroupSpeed(oldGroupId, allUnits);
    }
  }
}

/**
 * Berechnet alle Bewegungsverbände neu, denen mindestens eine der angegebenen Einheiten angehört
 * (z. B. nach Aktivieren/Deaktivieren des Tarnmodus während des Marsches).
 */
export function refreshMoveGroupsForUnits(
  changedUnits: UnitEntity[],
  allUnits: UnitEntity[]
): void {
  const affected = new Set<number>();
  for (let i = 0; i < changedUnits.length; i++) {
    const gid = changedUnits[i].moveGroupId;
    if (typeof gid === 'number' && gid > 0) {
      affected.add(gid);
    }
  }
  for (const gid of affected) {
    recomputeMoveGroupSpeed(gid, allUnits);
  }
}
