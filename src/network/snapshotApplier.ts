import { getBuildingDefinition, type BuildingTypeId } from '../config';
import { getBuildingCenterPx } from '../simulation/combat';
import type { PlanetWorldState } from '../simulation/matchState';
import { getTeamCode } from '../simulation/teams';
import { updateUnits } from '../simulation/units';
import type { CombatAlarmEvent, PlanetAlert, PlanetId, TileCoord, Vec2 } from '../types/game';
import { decodeFogRle, type FilteredPlanetSnapshot } from './protocol';

export interface PlanetSnapshotApplyState {
  activePlanet: PlanetId;
  selectedUnitIds: Set<number>;
  selectedBuildingId: number | null;
  unloadModeTransportId: number | null;
  lastKnownDamageMs: Record<PlanetId, number>;
  planetAlerts: Record<PlanetId, PlanetAlert | null>;
  combatAlarms: CombatAlarmEvent[];
}

/**
 * Wendet einen FoW-gefilterten Planeten-Snapshot auf den lokalen `PlanetWorldState` an:
 * - Dekodiert RLE-Fog-of-War
 * - Synchronisiert Zonen & Gebäude-Blocked-Maske für lokale Bauvorschau
 * - Bewahrt lokale Einheiten-/Gebäudeauswahl und passt Server-Zeitstempel an lokale Uhr an
 */
export function applyPlanetSnapshotToWorld(
  world: PlanetWorldState,
  snap: FilteredPlanetSnapshot,
  timeDeltaMs: number,
  clientNowMs: number,
  state: PlanetSnapshotApplyState
): void {
  if (snap.fogRle) {
    decodeFogRle(snap.fogRle, world.fog.player.tiles);
    world.fog.player.version = snap.fogVersion;
  }

  world.map.zones = snap.zones;
  const blocked = world.map.blocked;
  const buildingOwner = world.map.buildingOwner;
  for (let i = 0; i < blocked.length; i++) {
    if (blocked[i] === 2) {
      blocked[i] = 0;
      buildingOwner[i] = 0;
    }
  }

  let newestDamageAt = state.lastKnownDamageMs[world.planet];
  let alertPos: Vec2 | null = null;

  for (const b of snap.buildings) {
    b.lastDamagedAtMs = b.lastDamagedAtMs + timeDeltaMs;
    if (b.status === 'completed') {
      const ownerCode = getTeamCode(b.owner);
      for (let ty = b.footprint.minY; ty <= b.footprint.maxY; ty++) {
        for (let tx = b.footprint.minX; tx <= b.footprint.maxX; tx++) {
          if (tx >= 0 && tx < world.map.cols && ty >= 0 && ty < world.map.rows) {
            const idx = ty * world.map.cols + tx;
            blocked[idx] = 2;
            buildingOwner[idx] = ownerCode;
          }
        }
      }
    }
    if (b.owner === 'player' && b.lastDamagedAtMs > newestDamageAt) {
      newestDamageAt = b.lastDamagedAtMs;
      alertPos = getBuildingCenterPx(b, world.map.tileSize);
    }
  }
  world.buildings = snap.buildings;

  if (
    world.planet === state.activePlanet &&
    state.selectedBuildingId !== null &&
    !world.buildings.some((b) => b.id === state.selectedBuildingId && b.owner === 'player')
  ) {
    state.selectedBuildingId = null;
  }

  const survivingSelected = new Set<number>();
  for (const u of snap.units) {
    u.lastDamagedAtMs = u.lastDamagedAtMs + timeDeltaMs;
    if (
      world.planet === state.activePlanet &&
      u.owner === 'player' &&
      u.hp > 0 &&
      state.selectedUnitIds.has(u.id)
    ) {
      u.selected = true;
      survivingSelected.add(u.id);
    } else {
      u.selected = false;
    }
    if (u.owner === 'player' && u.lastDamagedAtMs > newestDamageAt) {
      newestDamageAt = u.lastDamagedAtMs;
      alertPos = { x: u.x, y: u.y };
    }
  }
  world.units = snap.units;

  if (world.planet === state.activePlanet) {
    state.selectedUnitIds.clear();
    for (const id of survivingSelected) state.selectedUnitIds.add(id);
    if (
      state.unloadModeTransportId !== null &&
      !world.units.some((u) => u.id === state.unloadModeTransportId)
    ) {
      state.unloadModeTransportId = null;
    }
  }

  if (alertPos && newestDamageAt > state.lastKnownDamageMs[world.planet]) {
    state.lastKnownDamageMs[world.planet] = newestDamageAt;
    if (state.combatAlarms.length < 32) {
      state.combatAlarms.push({
        planet: world.planet,
        x: alertPos.x,
        y: alertPos.y,
        atMs: clientNowMs
      });
    }
    if (world.planet !== state.activePlanet) {
      state.planetAlerts[world.planet] = {
        planet: world.planet,
        x: alertPos.x,
        y: alertPos.y,
        kind: 'attack',
        createdAtMs: clientNowMs
      };
    }
  }

  for (const dep of world.map.oreDeposits) {
    dep.occupiedByHarvesterId = snap.oreOccupied[dep.id] ?? null;
    dep.assignedHarvesterCount =
      snap.oreAssignedCount?.[dep.id] ?? (dep.occupiedByHarvesterId !== null ? 1 : 0);
  }

  world.projectiles = snap.projectiles.map((p) => ({
    ...p,
    createdAtMs: p.createdAtMs + timeDeltaMs
  }));
  world.artilleryStrikes = (snap.artilleryStrikes ?? []).map((s) => ({ ...s }));
  world.explosions = snap.explosions.map((ex) => ({
    ...ex,
    createdAt: ex.createdAt + timeDeltaMs
  }));
  world.floatingTexts = snap.floatingTexts.map((ft) => ({
    ...ft,
    createdAt: ft.createdAt + timeDeltaMs
  }));
}

/**
 * Interpoliert Bewegungen, Projektile und zeitgesteuerte Effekte zwischen Server-Snapshots (60 FPS).
 */
export function stepRemotePlanetVisuals(
  worlds: PlanetWorldState[],
  dtSec: number,
  nowMs: number
): void {
  for (const world of worlds) {
    updateUnits(world.units, dtSec, world.map.tileSize);

    for (let i = world.projectiles.length - 1; i >= 0; i--) {
      const p = world.projectiles[i];
      p.lifeSec += dtSec;
      const ratio = Math.min(1, p.lifeSec / Math.max(0.02, p.maxLifeSec));
      p.x = p.startX + (p.targetX - p.startX) * ratio;
      p.y = p.startY + (p.targetY - p.startY) * ratio;
      if (p.lifeSec >= p.maxLifeSec) world.projectiles.splice(i, 1);
    }

    for (let i = world.artilleryStrikes.length - 1; i >= 0; i--) {
      const s = world.artilleryStrikes[i];
      s.elapsedSec += dtSec;
      if (s.elapsedSec >= s.flightTimeSec + 0.25) {
        world.artilleryStrikes.splice(i, 1);
      }
    }

    pruneByAge(world.feedbacks, nowMs);
    pruneByAge(world.explosions, nowMs);
    pruneByAge(world.floatingTexts, nowMs);
  }
}

export function snapWorldPosToBuildingTile(
  world: PlanetWorldState,
  worldPos: Vec2,
  type: BuildingTypeId
): TileCoord {
  const { map } = world;
  const [w, h] = getBuildingDefinition(type).size;
  const rawX = Math.floor(worldPos.x / map.tileSize - (w - 1) * 0.5);
  const rawY = Math.floor(worldPos.y / map.tileSize - (h - 1) * 0.5);
  return {
    tx: Math.max(0, Math.min(map.cols - w, rawX)),
    ty: Math.max(0, Math.min(map.rows - h, rawY))
  };
}

function pruneByAge(list: Array<{ createdAt: number; durationMs: number }>, nowMs: number): void {
  for (let i = list.length - 1; i >= 0; i--) {
    if (nowMs - list[i].createdAt > list[i].durationMs) list.splice(i, 1);
  }
}
