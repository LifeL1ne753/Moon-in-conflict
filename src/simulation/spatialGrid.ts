import { getUnitDefinition } from '../config';
import type { GameMapData, UnitEntity } from '../types/game';

/**
 * Sektor-Größe in Kacheln (4×4 Felder -> 50×38 Sektoren für eine 200×150 Karte).
 * Jede Einheit prüft ausschließlich Einheiten im eigenen Sektor und den 8 Nachbarsektoren.
 */
const SECTOR_TILES = 4;
const MAX_PUSH_PER_TICK_PX = 3.2;

/**
 * Grobes Sektor-Raster für räumliche Einheiten-Kollisionsprüfung ohne O(n²)-Schleifen
 * und ohne GC-Allokationen pro Frame (Int32Array Linked-Lists).
 */
export class SpatialUnitSeparator {
  private sectorCols = 0;
  private sectorRows = 0;
  private cellHead = new Int32Array(0);
  private nextIndex = new Int32Array(0);
  private unitRadius = new Float32Array(0);
  private unitDomain = new Uint8Array(0); // 0 = ground, 1 = air
  private unitPinned = new Uint8Array(0);

  separate(units: UnitEntity[], map: GameMapData, dtSec: number): void {
    const count = units.length;
    if (count < 2) return;

    const ts = map.tileSize;
    const cellSizePx = SECTOR_TILES * ts;
    const sCols = Math.ceil(map.cols / SECTOR_TILES);
    const sRows = Math.ceil(map.rows / SECTOR_TILES);
    const totalCells = sCols * sRows;

    if (sCols !== this.sectorCols || sRows !== this.sectorRows) {
      this.sectorCols = sCols;
      this.sectorRows = sRows;
      this.cellHead = new Int32Array(totalCells);
    }
    if (this.nextIndex.length < count) {
      const nextCap = Math.max(count + 32, this.nextIndex.length * 2);
      this.nextIndex = new Int32Array(nextCap);
      this.unitRadius = new Float32Array(nextCap);
      this.unitDomain = new Uint8Array(nextCap);
      this.unitPinned = new Uint8Array(nextCap);
    }

    this.cellHead.fill(-1);

    // 1. Einheiten in das grobe Sektor-Raster einsortieren (O(n))
    for (let i = 0; i < count; i++) {
      const u = units[i];
      const def = getUnitDefinition(u.type);
      const isAir = def.domain === 'air';
      this.unitDomain[i] = isAir ? 1 : 0;
      this.unitRadius[i] = getSeparationRadiusPx(u.type);
      this.unitPinned[i] =
        (u.orbital?.deployingHqSec !== null && u.orbital?.deployingHqSec !== undefined) ||
        (u.harvester !== undefined &&
          (u.harvester.state === 'HARVEST' || u.harvester.state === 'UNLOAD'))
          ? 1
          : 0;

      const sx = clampInt(Math.floor(u.x / cellSizePx), 0, sCols - 1);
      const sy = clampInt(Math.floor(u.y / cellSizePx), 0, sRows - 1);
      const cell = sy * sCols + sx;
      this.nextIndex[i] = this.cellHead[cell];
      this.cellHead[cell] = i;
    }

    // 2. Paarweise Abstoßung nur innerhalb eigener + 8 Nachbarzellen
    const strength = Math.min(1, dtSec * 6.5);
    const minWorld = ts * 0.5;
    const maxWorldX = map.worldWidth - ts * 0.5;
    const maxWorldY = map.worldHeight - ts * 0.5;

    for (let i = 0; i < count; i++) {
      const uA = units[i];
      const domA = this.unitDomain[i];
      const radA = this.unitRadius[i];
      const pinnedA = this.unitPinned[i] === 1;

      const sx = clampInt(Math.floor(uA.x / cellSizePx), 0, sCols - 1);
      const sy = clampInt(Math.floor(uA.y / cellSizePx), 0, sRows - 1);

      const minNy = Math.max(0, sy - 1);
      const maxNy = Math.min(sRows - 1, sy + 1);
      const minNx = Math.max(0, sx - 1);
      const maxNx = Math.min(sCols - 1, sx + 1);

      for (let ny = minNy; ny <= maxNy; ny++) {
        const rowOff = ny * sCols;
        for (let nx = minNx; nx <= maxNx; nx++) {
          let j = this.cellHead[rowOff + nx];
          while (j !== -1) {
            if (j > i && this.unitDomain[j] === domA) {
              const uB = units[j];
              const minDist = radA + this.unitRadius[j];
              const dx = uB.x - uA.x;
              const dy = uB.y - uA.y;
              const distSq = dx * dx + dy * dy;

              if (distSq < minDist * minDist) {
                let ux: number;
                let uy: number;
                let overlap: number;

                if (distSq < 0.0001) {
                  // Deterministische Spreizrichtung bei exaktem Overlap (z. B. Spawn)
                  const angle = ((uA.id * 2654435761) ^ (uB.id * 40503)) % 360;
                  const rad = (angle * Math.PI) / 180;
                  ux = Math.cos(rad);
                  uy = Math.sin(rad);
                  overlap = minDist * 0.5;
                } else {
                  const dist = Math.sqrt(distSq);
                  ux = dx / dist;
                  uy = dy / dist;
                  overlap = minDist - dist;
                }

                const push = Math.min(MAX_PUSH_PER_TICK_PX, overlap * 0.5 * strength);
                const pinnedB = this.unitPinned[j] === 1;

                if (!pinnedA) {
                  applyClampedPush(
                    uA,
                    -ux * (pinnedB ? push * 1.4 : push),
                    -uy * (pinnedB ? push * 1.4 : push),
                    domA === 1,
                    map,
                    minWorld,
                    maxWorldX,
                    maxWorldY
                  );
                }
                if (!pinnedB) {
                  applyClampedPush(
                    uB,
                    ux * (pinnedA ? push * 1.4 : push),
                    uy * (pinnedA ? push * 1.4 : push),
                    domA === 1,
                    map,
                    minWorld,
                    maxWorldX,
                    maxWorldY
                  );
                }
              }
            }
            j = this.nextIndex[j];
          }
        }
      }
    }
  }
}

function applyClampedPush(
  unit: UnitEntity,
  dx: number,
  dy: number,
  isAir: boolean,
  map: GameMapData,
  minWorld: number,
  maxWorldX: number,
  maxWorldY: number
): void {
  const nextX = Math.max(minWorld, Math.min(maxWorldX, unit.x + dx));
  const nextY = Math.max(minWorld, Math.min(maxWorldY, unit.y + dy));

  if (!isAir) {
    const tx = Math.floor(nextX / map.tileSize);
    const ty = Math.floor(nextY / map.tileSize);
    if (tx < 0 || tx >= map.cols || ty < 0 || ty >= map.rows) return;
    if (map.blocked[ty * map.cols + tx] !== 0) return;
  }

  unit.x = nextX;
  unit.y = nextY;
}

function getSeparationRadiusPx(type: UnitEntity['type']): number {
  switch (type) {
    case 'orbital_transporter':
      return 22;
    case 'battle_tank':
      return 18;
    case 'gunship':
    case 'tactical_dropship':
    case 'interceptor':
      return 17;
    case 'flak_tank':
    case 'ore_harvester':
      return 16;
    case 'recon_buggy':
      return 14;
    default:
      return 12;
  }
}

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
