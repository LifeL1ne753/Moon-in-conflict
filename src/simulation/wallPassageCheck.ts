import { BUILDING_DISPLAY_NAMES } from '../config';
import { isTileInAABB } from '../map/zones';
import type { BuildingEntity, GameMapData, GridAABB, OwnerId } from '../types/game';

const DIR_X = [1, -1, 0, 0];
const DIR_Y = [0, 0, 1, -1];

// Wiederverwendbare flache TypedArrays für GC-freie 60-FPS-BFS-Prüfung (30.000 Felder)
let bfsCapacity = 0;
let bfsQueue = new Int32Array(0);
let visitedStamp = new Uint32Array(0);
let blockedStamp = new Uint32Array(0);
let currentVisitedStamp = 0;
let currentBlockedStamp = 0;

function ensureBuffers(size: number): void {
  if (size <= bfsCapacity) return;
  bfsCapacity = size;
  bfsQueue = new Int32Array(size);
  visitedStamp = new Uint32Array(size);
  blockedStamp = new Uint32Array(size);
  currentVisitedStamp = 0;
  currentBlockedStamp = 0;
}

function nextVisitedStamp(): number {
  currentVisitedStamp++;
  if (currentVisitedStamp >= 0xfffffffe) {
    visitedStamp.fill(0);
    currentVisitedStamp = 1;
  }
  return currentVisitedStamp;
}

function nextBlockedStamp(): number {
  currentBlockedStamp++;
  if (currentBlockedStamp >= 0xfffffffe) {
    blockedStamp.fill(0);
    currentBlockedStamp = 1;
  }
  return currentBlockedStamp;
}

/**
 * Validiert per 4-Wege-Breitensuche (BFS), dass durch das Platzieren einer einzelnen
 * Mauer (oder eines Gebäudes neben Mauern) kein eigenes HQ / Mond-Außenposten / Radar
 * vollständig umschlossen wird.
 */
export function checkWallPassageRule(
  owner: OwnerId,
  candidateFootprint: GridAABB,
  map: GameMapData,
  buildings: BuildingEntity[]
): { valid: boolean; reason?: string } {
  return checkWallPassageRuleMulti(owner, [candidateFootprint], map, buildings);
}

/**
 * Validiert per 4-Wege-Breitensuche (BFS) für beliebig viele geplante Segmente gemeinsam
 * (z. B. komplette Mauer-Linie / L-Winkel), dass weder ein eigenes HQ / ein eigener
 * Mond-Außenposten noch eine eigene Radar-Station vollständig umschlossen wird –
 * es muss immer mindestens 1 begehbares Durchgangsfeld nach außen frei bleiben.
 */
export function checkWallPassageRuleMulti(
  owner: OwnerId,
  candidateFootprints: GridAABB[],
  map: GameMapData,
  buildings: BuildingEntity[]
): { valid: boolean; reason?: string } {
  if (candidateFootprints.length === 0) return { valid: true };

  const protectedStructures = buildings.filter(
    (b) =>
      b.owner === owner &&
      b.hp > 0 &&
      (b.type === 'hq' || b.type === 'moon_outpost' || b.type === 'radar')
  );
  if (protectedStructures.length === 0) return { valid: true };

  const cols = map.cols;
  const rows = map.rows;
  const total = cols * rows;
  ensureBuffers(total);

  const bStamp = nextBlockedStamp();

  // Alle bestehenden Gebäude (auch noch im Bau befindliche!) + alle Kandidaten gemeinsam markieren
  for (let i = 0; i < buildings.length; i++) {
    const fp = buildings[i].footprint;
    for (let ty = fp.minY; ty <= fp.maxY; ty++) {
      const rowOff = ty * cols;
      for (let tx = fp.minX; tx <= fp.maxX; tx++) {
        if (tx >= 0 && tx < cols && ty >= 0 && ty < rows) {
          blockedStamp[rowOff + tx] = bStamp;
        }
      }
    }
  }
  for (let c = 0; c < candidateFootprints.length; c++) {
    const fp = candidateFootprints[c];
    for (let ty = fp.minY; ty <= fp.maxY; ty++) {
      const rowOff = ty * cols;
      for (let tx = fp.minX; tx <= fp.maxX; tx++) {
        if (tx >= 0 && tx < cols && ty >= 0 && ty < rows) {
          blockedStamp[rowOff + tx] = bStamp;
        }
      }
    }
  }

  const ownBuildZones = map.zones.filter(
    (z) =>
      z.owner === owner &&
      (z.kind === 'hq_build' || z.kind === 'radar_outpost') &&
      z.planets.includes(map.planet)
  );

  const isPassable = (tx: number, ty: number): boolean => {
    if (tx < 0 || tx >= cols || ty < 0 || ty >= rows) return false;
    const idx = ty * cols + tx;
    return map.mountainLevel[idx] === 0 && map.blocked[idx] === 0 && blockedStamp[idx] !== bStamp;
  };

  const isOutsideOwnZones = (tx: number, ty: number): boolean => {
    for (let i = 0; i < ownBuildZones.length; i++) {
      if (isTileInAABB(tx, ty, ownBuildZones[i].bounds)) return false;
    }
    return true;
  };

  for (let s = 0; s < protectedStructures.length; s++) {
    const structure = protectedStructures[s];
    const fp = structure.footprint;
    const vStamp = nextVisitedStamp();
    let head = 0;
    let tail = 0;
    let escaped = false;

    const tryEnqueue = (tx: number, ty: number): void => {
      if (!isPassable(tx, ty)) return;
      const idx = ty * cols + tx;
      if (visitedStamp[idx] === vStamp) return;
      visitedStamp[idx] = vStamp;
      if (isOutsideOwnZones(tx, ty)) {
        escaped = true;
        return;
      }
      bfsQueue[tail++] = idx;
    };

    // Startfelder: alle orthogonal angrenzenden begehbaren Kacheln rund um HQ / Radar
    for (let tx = fp.minX; tx <= fp.maxX && !escaped; tx++) {
      tryEnqueue(tx, fp.minY - 1);
      if (!escaped) tryEnqueue(tx, fp.maxY + 1);
    }
    for (let ty = fp.minY; ty <= fp.maxY && !escaped; ty++) {
      tryEnqueue(fp.minX - 1, ty);
      if (!escaped) tryEnqueue(fp.maxX + 1, ty);
    }

    while (head < tail && !escaped) {
      const curIdx = bfsQueue[head++];
      const cx = curIdx % cols;
      const cy = (curIdx - cx) / cols;

      for (let d = 0; d < 4; d++) {
        const nx = cx + DIR_X[d];
        const ny = cy + DIR_Y[d];
        if (!isPassable(nx, ny)) continue;
        const nIdx = ny * cols + nx;
        if (visitedStamp[nIdx] === vStamp) continue;
        visitedStamp[nIdx] = vStamp;
        if (isOutsideOwnZones(nx, ny)) {
          escaped = true;
          break;
        }
        bfsQueue[tail++] = nIdx;
      }
    }

    if (!escaped) {
      return {
        valid: false,
        reason: `Durchgangspflicht: ${BUILDING_DISPLAY_NAMES[structure.type]} darf nicht vollständig eingemauert werden (mind. 1 Feld frei)`
      };
    }
  }

  return { valid: true };
}
