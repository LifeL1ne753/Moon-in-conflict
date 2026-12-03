import type { GridAABB } from '../types/game';
import { isTileInAABB } from './zones';

export interface RidgeSeed {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angle: number;
}

export function isTerrainTileProtected(
  tx: number,
  ty: number,
  cols: number,
  rows: number,
  freeZones: GridAABB[]
): boolean {
  if (tx < 4 || tx >= cols - 4 || ty < 4 || ty >= rows - 4) return true;
  for (let i = 0; i < freeZones.length; i++) {
    if (isTileInAABB(tx, ty, freeZones[i])) return true;
  }
  return false;
}

function evalRidgeStrength(
  tx: number,
  ty: number,
  seeds: RidgeSeed[],
  jitterScaleA: number,
  jitterScaleB: number
): number {
  let bestVal = 0;
  for (let s = 0; s < seeds.length; s++) {
    const seed = seeds[s];
    const cosA = Math.cos(seed.angle);
    const sinA = Math.sin(seed.angle);
    const dx = tx - seed.cx;
    const dy = ty - seed.cy;
    const lx = (dx * cosA + dy * sinA) / seed.rx;
    const ly = (-dx * sinA + dy * cosA) / seed.ry;
    const jitter =
      jitterScaleA * Math.sin(tx * 0.55 + ty * 0.35) +
      jitterScaleB * Math.cos(tx * 0.3 - ty * 0.65);
    const d = Math.hypot(lx, ly) + jitter;
    if (d < 1.0 && 1.0 - d > bestVal) bestVal = 1.0 - d;
  }
  return bestVal;
}

export function stampPointSymmetricRidges(
  blocked: Uint8Array,
  mountainLevel: Uint8Array,
  cols: number,
  rows: number,
  seeds: RidgeSeed[],
  freeZones: GridAABB[],
  minThreshold = 0.08
): void {
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const mx = cols - 1 - tx;
      const my = rows - 1 - ty;
      if (
        isTerrainTileProtected(tx, ty, cols, rows, freeZones) ||
        isTerrainTileProtected(mx, my, cols, rows, freeZones)
      ) {
        continue;
      }
      const bestVal = evalRidgeStrength(tx, ty, seeds, 0.16, 0.1);
      if (bestVal > minThreshold) {
        const level = bestVal > 0.56 ? 3 : bestVal > 0.3 ? 2 : 1;
        const idx = ty * cols + tx;
        const mirrorIdx = my * cols + mx;
        blocked[idx] = 1;
        blocked[mirrorIdx] = 1;
        if (level > mountainLevel[idx]) mountainLevel[idx] = level;
        if (level > mountainLevel[mirrorIdx]) mountainLevel[mirrorIdx] = level;
      }
    }
  }
}

export function stampQuadSymmetricRidges(
  blocked: Uint8Array,
  mountainLevel: Uint8Array,
  cols: number,
  rows: number,
  seeds: RidgeSeed[],
  freeZones: GridAABB[],
  minThreshold = 0.08
): void {
  const halfCols = Math.ceil(cols * 0.5);
  const halfRows = Math.ceil(rows * 0.5);
  for (let ty = 0; ty < halfRows; ty++) {
    for (let tx = 0; tx < halfCols; tx++) {
      const mx = cols - 1 - tx;
      const my = rows - 1 - ty;
      if (
        isTerrainTileProtected(tx, ty, cols, rows, freeZones) ||
        isTerrainTileProtected(mx, ty, cols, rows, freeZones) ||
        isTerrainTileProtected(tx, my, cols, rows, freeZones) ||
        isTerrainTileProtected(mx, my, cols, rows, freeZones)
      ) {
        continue;
      }
      const bestVal = evalRidgeStrength(tx, ty, seeds, 0.16, 0.1);
      if (bestVal > minThreshold) {
        const level = bestVal > 0.56 ? 3 : bestVal > 0.3 ? 2 : 1;
        for (const idx of [ty * cols + tx, ty * cols + mx, my * cols + tx, my * cols + mx]) {
          blocked[idx] = 1;
          if (level > mountainLevel[idx]) mountainLevel[idx] = level;
        }
      }
    }
  }
}
