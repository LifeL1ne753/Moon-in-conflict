import { getBuildingCenterPx } from '../simulation/combat';
import type { PlanetWorldState } from '../simulation/matchState';
import type { PlanetAlert, PlanetId, Vec2 } from '../types/game';
import { decodeFogRle, type FilteredPlanetSnapshot } from './protocol';

export interface PlanetSnapshotApplyState {
  activePlanet: PlanetId;
  selectedUnitIds: Set<number>;
  selectedBuildingId: number | null;
  unloadModeTransportId: number | null;
  lastKnownDamageMs: Record<PlanetId, number>;
  planetAlerts: Record<PlanetId, PlanetAlert | null>;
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
  for (let i = 0; i < blocked.length; i++) {
    if (blocked[i] === 2) blocked[i] = 0;
  }

  let newestDamageAt = state.lastKnownDamageMs[world.planet];
  let alertPos: Vec2 | null = null;

  for (const b of snap.buildings) {
    b.lastDamagedAtMs = b.lastDamagedAtMs + timeDeltaMs;
    if (b.status === 'completed') {
      for (let ty = b.footprint.minY; ty <= b.footprint.maxY; ty++) {
        for (let tx = b.footprint.minX; tx <= b.footprint.maxX; tx++) {
          if (tx >= 0 && tx < world.map.cols && ty >= 0 && ty < world.map.rows) {
            blocked[ty * world.map.cols + tx] = 2;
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
  world.explosions = snap.explosions.map((ex) => ({
    ...ex,
    createdAt: ex.createdAt + timeDeltaMs
  }));
  world.floatingTexts = snap.floatingTexts.map((ft) => ({
    ...ft,
    createdAt: ft.createdAt + timeDeltaMs
  }));
}
