import { getDamageMultiplier, getUnitDefinition, type BuildingDefinition } from '../config';
import type {
  BuildingEntity,
  CombatProjectile,
  ExplosionEffect,
  FogOfWarState,
  GameMapData,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  UnitEntity,
  WeaponTypeId
} from '../types/game';
import { findBestAutoTarget, type CombatTarget } from './combatTargeting';

export interface BuildingWeaponEngagement {
  target: CombatTarget;
  weapon: WeaponTypeId;
  dps: number;
}

/**
 * Wählt für Verteidigungstürme sowie die integrierten Boden-/Luft-Geschütztürme der HQs
 * (`hq`, `moon_outpost`) das beste Ziel samt passender Waffe & DPS aus.
 */
export function findBestBuildingTarget(
  def: BuildingDefinition,
  fromX: number,
  fromY: number,
  attackerOwner: OwnerId,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  ts: number,
  ownerFog: FogOfWarState,
  map: GameMapData
): BuildingWeaponEngagement | null {
  let primary: BuildingWeaponEngagement | null = null;
  if (def.weapon && def.dps && def.range) {
    const t = findBestAutoTarget(
      fromX,
      fromY,
      def.range * ts,
      def.weapon,
      attackerOwner,
      units,
      buildings,
      ts,
      ownerFog,
      map,
      false
    );
    if (t) primary = { target: t, weapon: def.weapon, dps: def.dps };
  }

  let antiAir: BuildingWeaponEngagement | null = null;
  if (def.aaWeapon && def.aaDps && def.aaRange) {
    const t = findBestAutoTarget(
      fromX,
      fromY,
      def.aaRange * ts,
      def.aaWeapon,
      attackerOwner,
      units,
      buildings,
      ts,
      ownerFog,
      map,
      true
    );
    if (t) antiAir = { target: t, weapon: def.aaWeapon, dps: def.aaDps };
  }

  if (primary && antiAir) {
    if (
      antiAir.target.priority < primary.target.priority ||
      (antiAir.target.priority === primary.target.priority &&
        antiAir.target.distPx < primary.target.distPx)
    ) {
      return antiAir;
    }
    return primary;
  }
  return primary ?? antiAir;
}

let nextProjectileId = 1;

/** Schussintervalle pro Waffentyp (Schaden pro Schuss = DPS × Intervall × Multiplikator) */
export const WEAPON_FIRE_INTERVAL: Record<WeaponTypeId, number> = {
  rifle_mg: 0.28,
  rocket: 1.05,
  cannon: 1.35,
  flak: 0.36,
  air_ground: 0.85,
  air_air: 0.72
};

const WEAPON_PROJECTILE_SPEED: Record<WeaponTypeId, number> = {
  rifle_mg: 760,
  rocket: 440,
  cannon: 620,
  flak: 860,
  air_ground: 520,
  air_air: 680
};

export interface WeaponImpactCallback {
  onPlanetUnderAttack: (planet: PlanetId, victimOwner: OwnerId, x: number, y: number) => void;
}

/**
 * Feuert ein Projektil, wendet die Schere-Stein-Papier-Schadensmatrix an
 * (inkl. Erd-³He-Turmschutz) und erzeugt den Treffer-Effekt.
 */
export function fireWeapon(
  attackerOwner: OwnerId,
  attackerUnitId: number | null,
  planet: PlanetId,
  fromX: number,
  fromY: number,
  weapon: WeaponTypeId,
  baseDamage: number,
  target: CombatTarget,
  economies: Record<OwnerId, PlayerEconomy>,
  projectiles: CombatProjectile[],
  explosions: ExplosionEffect[],
  nowMs: number,
  turretDamageReduction: number,
  callbacks: WeaponImpactCallback
): void {
  const dist = Math.hypot(target.x - fromX, target.y - fromY);
  const speed = WEAPON_PROJECTILE_SPEED[weapon];
  const travelSec = Math.max(0.05, Math.min(0.45, dist / speed));

  projectiles.push({
    id: nextProjectileId++,
    owner: attackerOwner,
    weapon,
    startX: fromX,
    startY: fromY,
    x: fromX,
    y: fromY,
    targetX: target.x,
    targetY: target.y,
    speedPx: speed,
    createdAtMs: nowMs,
    lifeSec: 0,
    maxLifeSec: travelSec
  });

  if (target.kind === 'unit' && target.unit) {
    const uDef = getUnitDefinition(target.unit.type);
    const dmg = Math.max(1, Math.round(baseDamage * getDamageMultiplier(weapon, uDef.armor)));
    target.unit.hp -= dmg;
    target.unit.lastDamagedAtMs = nowMs;
    target.unit.lastAttackerUnitId = attackerUnitId;
    target.unit.lastAttackerOwner = attackerOwner;
    callbacks.onPlanetUnderAttack(planet, target.unit.owner, target.x, target.y);
  } else if (target.kind === 'building' && target.building) {
    let dmg = baseDamage * getDamageMultiplier(weapon, 'structure');
    const victimEcon = economies[target.building.owner];
    if (
      planet === 'earth' &&
      victimEcon.he3BoostActive &&
      (target.building.type === 'turret_ground' || target.building.type === 'turret_aa')
    ) {
      dmg *= 1 - turretDamageReduction;
    }
    target.building.hp -= Math.max(1, Math.round(dmg));
    target.building.lastDamagedAtMs = nowMs;
    target.building.lastAttackerUnitId = attackerUnitId;
    target.building.lastAttackerOwner = attackerOwner;
    callbacks.onPlanetUnderAttack(planet, target.building.owner, target.x, target.y);
  }

  explosions.push({
    x: target.x,
    y: target.y,
    radius: weapon === 'flak' ? 14 : weapon === 'cannon' || weapon === 'rocket' ? 12 : 7,
    color: weapon === 'flak' ? '#38BDF8' : weapon === 'rifle_mg' ? '#FDE68A' : '#FB923C',
    createdAt: nowMs,
    durationMs: weapon === 'flak' ? 210 : 160,
    kind: weapon === 'flak' ? 'flak' : 'hit'
  });
}
