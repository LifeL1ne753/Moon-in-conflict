import { getDamageMultiplier, getUnitDefinition } from '../config';
import type {
  CombatProjectile,
  ExplosionEffect,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  WeaponTypeId
} from '../types/game';
import type { CombatTarget } from './combatTargeting';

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
