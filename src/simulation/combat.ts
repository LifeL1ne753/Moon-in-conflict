import {
  getBuildingDefinition,
  getDamageMultiplier,
  getUnitDefinition,
  MAP_ECONOMY_CONFIG
} from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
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
import {
  chaseTarget,
  collectDistressedAllies,
  evaluateActiveDefense,
  findBestAutoTarget,
  getBuildingCenterPx,
  repairAirUnitsNearAirfields,
  resolveManualTarget,
  type CombatTarget
} from './combatTargeting';
import { rotateToward } from './units';

export { getBuildingCenterPx } from './combatTargeting';

let nextProjectileId = 1;

/** Schussintervalle pro Waffentyp (Schaden pro Schuss = DPS × Intervall × Multiplikator) */
const WEAPON_FIRE_INTERVAL: Record<WeaponTypeId, number> = {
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

export interface CombatCallbacks {
  onUnitDestroyed: (unit: UnitEntity, killer: OwnerId) => void;
  onBuildingDestroyed: (building: BuildingEntity, killer: OwnerId) => void;
  onPlanetUnderAttack: (planet: PlanetId, victimOwner: OwnerId, x: number, y: number) => void;
}

/**
 * Erteilt ausgewählten Einheiten einen manuellen Angriffsbefehl (übersteuert automatische Zielpriorität).
 */
export function issueManualAttackOrder(
  selectedUnits: UnitEntity[],
  target: { kind: 'unit'; unit: UnitEntity } | { kind: 'building'; building: BuildingEntity }
): { acceptedCount: number; incompatibleCount: number } {
  const targetArmor =
    target.kind === 'unit' ? getUnitDefinition(target.unit.type).armor : 'structure';

  let acceptedCount = 0;
  let incompatibleCount = 0;

  for (const unit of selectedUnits) {
    const def = getUnitDefinition(unit.type);
    if (!def.controllable || !def.weapon || def.dps <= 0) {
      incompatibleCount++;
      continue;
    }
    const mult = getDamageMultiplier(def.weapon, targetArmor);
    if (mult <= 0) {
      incompatibleCount++;
      continue;
    }
    unit.boardingTargetId = null;
    unit.unloadDestination = null;
    unit.aggroTargetUnitId = null;
    unit.returningToAnchor = false;
    unit.anchorPos = { x: unit.x, y: unit.y };
    unit.manualTargetUnitId = target.kind === 'unit' ? target.unit.id : null;
    unit.manualTargetBuildingId = target.kind === 'building' ? target.building.id : null;
    unit.chaseRepathCooldown = 0;
    acceptedCount++;
  }

  return { acceptedCount, incompatibleCount };
}

/**
 * Aktualisiert Echtzeit-Kampf für einen Planeten (Zielerfassung, Schere-Stein-Papier-Schaden,
 * Türme, ³He-Boost, Projektile, Explosionen, VTOL-Reparatur und Zerstörung).
 */
export function updatePlanetCombat(
  dtSec: number,
  nowMs: number,
  planet: PlanetId,
  map: GameMapData,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  projectiles: CombatProjectile[],
  explosions: ExplosionEffect[],
  economies: Record<OwnerId, PlayerEconomy>,
  fogByOwner: Record<OwnerId, FogOfWarState>,
  pathfinder: AStarPathfinder,
  callbacks: CombatCallbacks
): void {
  const ts = map.tileSize;
  const he3Cfg = MAP_ECONOMY_CONFIG.economy.he3Boost;

  repairAirUnitsNearAirfields(dtSec, ts, units, buildings);

  // Einmalig pro Tick: Index für O(1)-Unit-Lookup & Liste kürzlich beschossener Verbündeter
  const unitById = new Map<number, UnitEntity>();
  for (let i = 0; i < units.length; i++) {
    unitById.set(units[i].id, units[i]);
  }
  const distressedByOwner: Record<OwnerId, ReturnType<typeof collectDistressedAllies>> = {
    player: collectDistressedAllies('player', nowMs, units, buildings, ts),
    opponent: collectDistressedAllies('opponent', nowMs, units, buildings, ts)
  };

  // 1. Einheiten-Kampf, manuelle Verfolgung & aktive Truppen-Verteidigung (10-Felder-Freiraum)
  for (const unit of units) {
    if (unit.hp <= 0) continue;
    const def = getUnitDefinition(unit.type);
    if (!def.weapon || def.dps <= 0) continue;

    if (unit.attackCooldownSec > 0) unit.attackCooldownSec = Math.max(0, unit.attackCooldownSec - dtSec);
    if (unit.chaseRepathCooldown > 0) unit.chaseRepathCooldown = Math.max(0, unit.chaseRepathCooldown - dtSec);

    const isAir = def.domain === 'air';
    const rangePx = def.range * ts;
    const sightPx = def.sight * ts;
    const enemyOwner: OwnerId = unit.owner === 'player' ? 'opponent' : 'player';
    const ownerFog = fogByOwner[unit.owner];

    let chosen: CombatTarget | null = resolveManualTarget(
      unit,
      def.weapon,
      units,
      buildings,
      ts,
      ownerFog,
      map
    );

    if (chosen) {
      const targetRadiusPad = chosen.kind === 'building' ? ts * 0.85 : ts * 0.25;
      if (chosen.distPx > rangePx + targetRadiusPad) {
        chaseTarget(unit, chosen.x, chosen.y, isAir, map, pathfinder);
        chosen = null;
      } else if (unit.path.length > 0) {
        unit.path = [];
      }
    } else {
      const isGuarding =
        def.controllable &&
        unit.boardingTargetId === null &&
        (unit.path.length === 0 || unit.aggroTargetUnitId !== null || unit.returningToAnchor);

      if (isGuarding) {
        chosen = evaluateActiveDefense(
          unit,
          def.weapon,
          rangePx,
          sightPx,
          isAir,
          enemyOwner,
          distressedByOwner[unit.owner],
          units,
          unitById,
          ts,
          ownerFog,
          map,
          pathfinder
        );
      }

      if (!chosen) {
        chosen = findBestAutoTarget(
          unit.x,
          unit.y,
          rangePx,
          def.weapon,
          enemyOwner,
          units,
          buildings,
          ts,
          ownerFog,
          map
        );
      }
    }

    if (!chosen) continue;

    const aimAngle = Math.atan2(chosen.y - unit.y, chosen.x - unit.x);
    unit.turretAngle = rotateToward(unit.turretAngle, aimAngle, dtSec * 9.5);
    if (unit.path.length === 0) {
      unit.angle = rotateToward(unit.angle, aimAngle, dtSec * 6.5);
    }

    if (unit.attackCooldownSec <= 0) {
      const interval = WEAPON_FIRE_INTERVAL[def.weapon];
      unit.attackCooldownSec = interval;
      fireWeapon(
        unit.owner,
        unit.id,
        planet,
        unit.x,
        unit.y,
        def.weapon,
        def.dps * interval,
        chosen,
        economies,
        projectiles,
        explosions,
        nowMs,
        he3Cfg.turretDamageReduction,
        callbacks
      );
    }
  }

  // 2. Verteidigungstürme (Boden-Turm & Flak-Turm)
  for (const b of buildings) {
    if (b.hp <= 0 || b.status !== 'completed') continue;
    const def = getBuildingDefinition(b.type);
    if (!def.weapon || !def.dps || !def.range) continue;

    if (b.attackCooldownSec > 0) b.attackCooldownSec = Math.max(0, b.attackCooldownSec - dtSec);

    const center = getBuildingCenterPx(b, ts);
    const enemyOwner: OwnerId = b.owner === 'player' ? 'opponent' : 'player';
    const target = findBestAutoTarget(
      center.x,
      center.y,
      def.range * ts,
      def.weapon,
      enemyOwner,
      units,
      buildings,
      ts,
      fogByOwner[b.owner],
      map
    );
    if (!target) continue;

    b.turretAngle = rotateToward(
      b.turretAngle,
      Math.atan2(target.y - center.y, target.x - center.x),
      dtSec * 8.0
    );

    if (b.attackCooldownSec <= 0) {
      const econ = economies[b.owner];
      let fireRateMult = econ.planets[planet].speedMultiplier;
      if (planet === 'earth' && econ.he3BoostActive) {
        fireRateMult *= def.boostTurretFireRateMult ?? he3Cfg.turretFireRateMult;
      }

      const baseInterval = WEAPON_FIRE_INTERVAL[def.weapon];
      b.attackCooldownSec = baseInterval / Math.max(0.25, fireRateMult);

      fireWeapon(
        b.owner,
        null,
        planet,
        center.x,
        center.y,
        def.weapon,
        def.dps * baseInterval,
        target,
        economies,
        projectiles,
        explosions,
        nowMs,
        he3Cfg.turretDamageReduction,
        callbacks
      );
    }
  }

  // 3. Zerstörte Einheiten & Gebäude entfernen
  for (let i = units.length - 1; i >= 0; i--) {
    const u = units[i];
    if (u.hp > 0) continue;
    explosions.push({
      x: u.x,
      y: u.y,
      radius: getUnitDefinition(u.type).domain === 'air' ? 28 : 24,
      color: '#F97316',
      createdAt: nowMs,
      durationMs: 420,
      kind: 'unit'
    });
    units.splice(i, 1);
    callbacks.onUnitDestroyed(u, u.owner === 'player' ? 'opponent' : 'player');
  }

  for (let i = buildings.length - 1; i >= 0; i--) {
    const b = buildings[i];
    if (b.hp > 0) continue;
    const center = getBuildingCenterPx(b, ts);
    explosions.push({
      x: center.x,
      y: center.y,
      radius: Math.max(b.widthTiles, b.heightTiles) * ts * 0.58,
      color: '#EF4444',
      createdAt: nowMs,
      durationMs: 650,
      kind: 'building'
    });
    buildings.splice(i, 1);
    callbacks.onBuildingDestroyed(b, b.owner === 'player' ? 'opponent' : 'player');
  }

  // 4. Projektile & Explosionen fortschreiben
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.lifeSec += dtSec;
    const ratio = Math.min(1, p.lifeSec / Math.max(0.02, p.maxLifeSec));
    p.x = p.startX + (p.targetX - p.startX) * ratio;
    p.y = p.startY + (p.targetY - p.startY) * ratio;
    if (p.lifeSec >= p.maxLifeSec) projectiles.splice(i, 1);
  }

  for (let i = explosions.length - 1; i >= 0; i--) {
    if (nowMs - explosions[i].createdAt > explosions[i].durationMs) explosions.splice(i, 1);
  }
}

function fireWeapon(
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
  callbacks: CombatCallbacks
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
