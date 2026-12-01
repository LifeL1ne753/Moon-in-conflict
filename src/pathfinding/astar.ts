import type { GameMapData, TileCoord, Vec2 } from '../types/game';
import { TypedMinHeap } from './minHeap';

const SQRT2 = Math.SQRT2;
const DIRS_X = new Int8Array([1, -1, 0, 0, 1, 1, -1, -1]);
const DIRS_Y = new Int8Array([0, 0, 1, -1, 1, -1, 1, -1]);
const DIRS_COST = new Float32Array([1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2]);

export interface PathRequest {
  unitId: number;
  startWorld: Vec2;
  goalWorld: Vec2;
  onComplete: (unitId: number, path: Vec2[] | null) => void;
}

/**
 * Hochleistungs-A* mit binärem Min-Heap und flachen TypedArrays (keine JS-Objekte pro Feld)
 * sowie Frame-Budgetierung (2–3 Einheiten pro Frame) gemäß docs/07 Abschnitt 3.1 & 3.2.
 */
export class AStarPathfinder {
  private readonly cols: number;
  private readonly rows: number;
  private readonly tileSize: number;
  private readonly blocked: Uint8Array;

  private readonly gScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly visitedStamp: Uint32Array;
  private readonly closedStamp: Uint32Array;
  private readonly heap: TypedMinHeap;
  private readonly rawPathBuffer: Int32Array;

  private currentStamp = 0;
  private readonly pendingQueue: PathRequest[] = [];
  private readonly maxPathsPerFrame = 3;

  constructor(map: GameMapData) {
    this.cols = map.cols;
    this.rows = map.rows;
    this.tileSize = map.tileSize;
    this.blocked = map.blocked;

    const total = this.cols * this.rows;
    this.gScore = new Float32Array(total);
    this.cameFrom = new Int32Array(total);
    this.visitedStamp = new Uint32Array(total);
    this.closedStamp = new Uint32Array(total);
    this.heap = new TypedMinHeap(total * 2);
    this.rawPathBuffer = new Int32Array(total);
  }

  isTilePassable(tx: number, ty: number): boolean {
    if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return false;
    return this.blocked[ty * this.cols + tx] === 0;
  }

  worldToTile(wx: number, wy: number): TileCoord {
    return {
      tx: Math.max(0, Math.min(this.cols - 1, Math.floor(wx / this.tileSize))),
      ty: Math.max(0, Math.min(this.rows - 1, Math.floor(wy / this.tileSize)))
    };
  }

  tileToWorldCenter(tx: number, ty: number): Vec2 {
    return {
      x: (tx + 0.5) * this.tileSize,
      y: (ty + 0.5) * this.tileSize
    };
  }

  /**
   * Reicht eine Pfadanfrage in die Frame-budgetierte Warteschlange ein.
   * Überschreibt ggf. eine noch offene ältere Anfrage derselben Einheit.
   */
  enqueueRequest(request: PathRequest): void {
    const existingIdx = this.pendingQueue.findIndex((r) => r.unitId === request.unitId);
    if (existingIdx >= 0) {
      this.pendingQueue[existingIdx] = request;
    } else {
      this.pendingQueue.push(request);
    }
  }

  /**
   * Arbeitet bis zu maxPathsPerFrame (3) Pfadberechnungen pro Frame ab.
   */
  processFrameBudget(): void {
    let processed = 0;
    while (processed < this.maxPathsPerFrame && this.pendingQueue.length > 0) {
      const req = this.pendingQueue.shift()!;
      const path = this.findPath(req.startWorld, req.goalWorld);
      req.onComplete(req.unitId, path);
      processed++;
    }
  }

  /**
   * Berechnet einen A*-Pfad in Weltkoordinaten inklusive Sichtlinien-Glättung.
   */
  findPath(startWorld: Vec2, goalWorld: Vec2): Vec2[] | null {
    const startTile = this.worldToTile(startWorld.x, startWorld.y);
    const goalTile = this.worldToTile(goalWorld.x, goalWorld.y);

    if (!this.isTilePassable(goalTile.tx, goalTile.ty)) {
      return null;
    }

    const startIdx = startTile.ty * this.cols + startTile.tx;
    const goalIdx = goalTile.ty * this.cols + goalTile.tx;

    if (startIdx === goalIdx) {
      return [{ x: goalWorld.x, y: goalWorld.y }];
    }

    // Schneller Direktweg, wenn freie Sichtlinie existiert
    if (this.hasLineOfSight(startTile.tx, startTile.ty, goalTile.tx, goalTile.ty)) {
      return [{ x: goalWorld.x, y: goalWorld.y }];
    }

    // Generation-Stamp inkrementieren (spart O(30000) Array-Fill pro Suche!)
    this.currentStamp++;
    if (this.currentStamp === 0xffffffff) {
      this.visitedStamp.fill(0);
      this.closedStamp.fill(0);
      this.currentStamp = 1;
    }

    const stamp = this.currentStamp;
    const cols = this.cols;
    const rows = this.rows;
    const blocked = this.blocked;
    const gScore = this.gScore;
    const cameFrom = this.cameFrom;
    const visited = this.visitedStamp;
    const closed = this.closedStamp;
    const heap = this.heap;

    heap.clear();
    visited[startIdx] = stamp;
    gScore[startIdx] = 0;
    cameFrom[startIdx] = -1;
    heap.push(startIdx, octileDistance(startTile.tx, startTile.ty, goalTile.tx, goalTile.ty));

    let found = false;

    while (heap.size > 0) {
      const current = heap.pop();
      if (closed[current] === stamp) continue;
      if (current === goalIdx) {
        found = true;
        break;
      }
      closed[current] = stamp;

      const cx = current % cols;
      const cy = (current - cx) / cols;
      const currentG = gScore[current];

      for (let d = 0; d < 8; d++) {
        const nx = cx + DIRS_X[d];
        const ny = cy + DIRS_Y[d];
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;

        const nIdx = ny * cols + nx;
        if (blocked[nIdx] !== 0 || closed[nIdx] === stamp) continue;

        // Kein diagonaler Eckenschnitt durch Berge/Gebäude
        if (d >= 4) {
          if (blocked[cy * cols + nx] !== 0 || blocked[ny * cols + cx] !== 0) {
            continue;
          }
        }

        const tentativeG = currentG + DIRS_COST[d];
        if (visited[nIdx] !== stamp || tentativeG < gScore[nIdx]) {
          visited[nIdx] = stamp;
          gScore[nIdx] = tentativeG;
          cameFrom[nIdx] = current;
          const f = tentativeG + octileDistance(nx, ny, goalTile.tx, goalTile.ty);
          heap.push(nIdx, f);
        }
      }
    }

    if (!found) return null;

    // Pfad rückwärts in flachen Buffer schreiben
    let len = 0;
    let cur = goalIdx;
    while (cur !== -1) {
      this.rawPathBuffer[len++] = cur;
      if (cur === startIdx) break;
      cur = cameFrom[cur];
    }

    // Umkehren + String-Pulling-Glättung für saubere, natürliche Fahrtwege
    const smoothedTiles: TileCoord[] = [];
    let anchorPos = len - 1; // Start-Tile
    while (anchorPos > 0) {
      const ax = this.rawPathBuffer[anchorPos] % cols;
      const ay = (this.rawPathBuffer[anchorPos] - ax) / cols;

      let furthest = anchorPos - 1;
      for (let probe = 0; probe < anchorPos - 1; probe++) {
        const px = this.rawPathBuffer[probe] % cols;
        const py = (this.rawPathBuffer[probe] - px) / cols;
        if (this.hasLineOfSight(ax, ay, px, py)) {
          furthest = probe;
          break;
        }
      }

      const fx = this.rawPathBuffer[furthest] % cols;
      const fy = (this.rawPathBuffer[furthest] - fx) / cols;
      smoothedTiles.push({ tx: fx, ty: fy });
      anchorPos = furthest;
    }

    const result: Vec2[] = smoothedTiles.map((t) => this.tileToWorldCenter(t.tx, t.ty));
    if (result.length > 0) {
      result[result.length - 1] = { x: goalWorld.x, y: goalWorld.y };
    }
    return result;
  }

  /**
   * Supercover-Bresenham Sichtlinien-Test gegen blockierte Felder.
   */
  private hasLineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0;
    let y = y0;

    while (true) {
      if (this.blocked[y * this.cols + x] !== 0) return false;
      if (x === x1 && y === y1) return true;

      const e2 = err * 2;
      const prevX = x;
      const prevY = y;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
      // Diagonalschritt nur zulässig, wenn beide orthogonale Nachbarn frei sind
      if (x !== prevX && y !== prevY) {
        if (
          this.blocked[prevY * this.cols + x] !== 0 ||
          this.blocked[y * this.cols + prevX] !== 0
        ) {
          return false;
        }
      }
    }
  }
}

function octileDistance(x0: number, y0: number, x1: number, y1: number): number {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  return dx > dy ? dx + (SQRT2 - 1) * dy : dy + (SQRT2 - 1) * dx;
}
