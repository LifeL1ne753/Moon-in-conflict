import { MAP_ECONOMY_CONFIG } from '../config';
import { getActiveOwners, isClassic1v1Slots } from '../simulation/teams';
import type { GameMapData, GridAABB, He3Vein, MatchMode, MoonCrater, OwnerId, TileCoord } from '../types/game';
import { isTileInAABB, mirrorQuadTopLeft2x2 } from './zones';

interface CraterRidgeSeed {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angle: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeFootprint2x2(topLeft: TileCoord): TileCoord[] {
  return [
    { tx: topLeft.tx, ty: topLeft.ty },
    { tx: topLeft.tx + 1, ty: topLeft.ty },
    { tx: topLeft.tx, ty: topLeft.ty + 1 },
    { tx: topLeft.tx + 1, ty: topLeft.ty + 1 }
  ];
}

function mirrorPointTopLeft2x2(topLeft: TileCoord, cols: number, rows: number): TileCoord {
  return { tx: cols - 2 - topLeft.tx, ty: rows - 2 - topLeft.ty };
}

/**
 * Generiert die parallele 200×150 Mond-Karte gemäß docs/05 & docs/06:
 * - `1v1` / `1vComputer`: 180°-Punktsymmetrie
 * - `2v2`: 4-Quadranten-Symmetrie mit 1 nahen ³He-Ader im 40-Felder-Radius + 1 mittelnahen
 *   ³He-Ader je Quadrant + 1 umkämpften Zentrums-Ader, offenem Verbündeten-Korridor je Seite
 *   und 4 breiten Durchgängen zur Mitte.
 */
export function generateMoonMap(
  mode: MatchMode = '1v1',
  activeSlots?: readonly OwnerId[]
): GameMapData {
  const occupiedSlots = getActiveOwners(mode, activeSlots);
  const useQuadLayout = !isClassic1v1Slots(occupiedSlots);
  const layoutMode: MatchMode = useQuadLayout ? '2v2' : '1v1';
  const mapCfg = MAP_ECONOMY_CONFIG.map;
  const cols = mapCfg.gridCols;
  const rows = mapCfg.gridRows;
  const tileSize = mapCfg.tileSizePx;
  const totalTiles = cols * rows;

  const blocked = new Uint8Array(totalTiles);
  const terrainVariant = new Uint8Array(totalTiles);
  const mountainLevel = new Uint8Array(totalTiles);
  const rng = mulberry32(layoutMode === '2v2' ? 20260712 : 20260711);

  const halfX = (cols - 1) * 0.5;
  const halfY = (rows - 1) * 0.5;
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const dx = layoutMode === '2v2' ? Math.abs(tx - halfX) : tx - halfX;
      const dy = layoutMode === '2v2' ? Math.abs(ty - halfY) : ty - halfY;
      const v =
        Math.sin(dx * 0.07 - dy * 0.05) * Math.cos(dy * 0.09 + dx * 0.04) +
        Math.cos(dx * 0.14 + dy * 0.11) * 0.4;
      terrainVariant[ty * cols + tx] = v > 0.48 ? 2 : v < -0.28 ? 1 : 0;
    }
  }

  const he3Veins: He3Vein[] = [];
  const centerTopLeft: TileCoord = { tx: 99, ty: 74 };

  if (layoutMode === '2v2') {
    const nearQuad = mirrorQuadTopLeft2x2({ tx: 40, ty: 38 }, cols, rows);
    const midQuad = mirrorQuadTopLeft2x2({ tx: 72, ty: 24 }, cols, rows);
    const quadEntries: Array<[string, TileCoord]> = [
      ['he3_near_ally', nearQuad.tl],
      ['he3_near_player', nearQuad.bl],
      ['he3_near_opponent', nearQuad.tr],
      ['he3_near_opponent2', nearQuad.br],
      ['he3_mid_ally', midQuad.tl],
      ['he3_mid_player', midQuad.bl],
      ['he3_mid_opponent', midQuad.tr],
      ['he3_mid_opponent2', midQuad.br],
      ['he3_center', centerTopLeft]
    ];
    for (const [id, tl] of quadEntries) {
      he3Veins.push({ id, topLeft: tl, tiles: makeFootprint2x2(tl) });
    }
  } else {
    const he3LeftSeeds: Array<{ id: string; topLeft: TileCoord }> = [
      { id: 'he3_sw_1', topLeft: { tx: 39, ty: 112 } },
      { id: 'he3_sw_2', topLeft: { tx: 22, ty: 108 } },
      { id: 'he3_mid_1', topLeft: { tx: 66, ty: 94 } },
      { id: 'he3_mid_2', topLeft: { tx: 80, ty: 58 } }
    ];
    for (const seed of he3LeftSeeds) {
      const mirrored = mirrorPointTopLeft2x2(seed.topLeft, cols, rows);
      he3Veins.push(
        { id: seed.id, topLeft: seed.topLeft, tiles: makeFootprint2x2(seed.topLeft) },
        { id: `${seed.id}_mirror`, topLeft: mirrored, tiles: makeFootprint2x2(mirrored) }
      );
    }
    he3Veins.push({ id: 'he3_center', topLeft: centerTopLeft, tiles: makeFootprint2x2(centerTopLeft) });
  }

  const mountainFreeZones: GridAABB[] = [
    { minX: 10, maxX: 52, minY: 97, maxY: 141 },
    { minX: 147, maxX: 189, minY: 8, maxY: 52 },
    { minX: 86, maxX: 113, minY: 62, maxY: 87 }
  ];
  if (layoutMode === '2v2') {
    mountainFreeZones.push(
      { minX: 10, maxX: 52, minY: 8, maxY: 52 },
      { minX: 147, maxX: 189, minY: 97, maxY: 141 },
      { minX: 18, maxX: 42, minY: 50, maxY: 99 },
      { minX: 157, maxX: 181, minY: 50, maxY: 99 }
    );
  }
  for (const vein of he3Veins) {
    mountainFreeZones.push({
      minX: vein.topLeft.tx - 6,
      maxX: vein.topLeft.tx + 7,
      minY: vein.topLeft.ty - 6,
      maxY: vein.topLeft.ty + 7
    });
  }

  const isProtected = (tx: number, ty: number): boolean => {
    if (tx < 4 || tx >= cols - 4 || ty < 4 || ty >= rows - 4) return true;
    for (let i = 0; i < mountainFreeZones.length; i++) {
      if (isTileInAABB(tx, ty, mountainFreeZones[i])) return true;
    }
    return false;
  };

  if (layoutMode === '2v2') {
    const quadSeeds: CraterRidgeSeed[] = [
      { cx: 11, cy: 65, rx: 5.5, ry: 7.5, angle: 0.25 },
      { cx: 59, cy: 62, rx: 8.5, ry: 6.2, angle: -0.22 },
      { cx: 92, cy: 36, rx: 10.0, ry: 5.8, angle: 0.14 }
    ];
    stampMoonRidgesQuad(blocked, mountainLevel, cols, rows, quadSeeds, isProtected);
  } else {
    const ridgeSeeds: CraterRidgeSeed[] = [
      { cx: 56, cy: 132, rx: 8.5, ry: 5.5, angle: 0.25 },
      { cx: 48, cy: 78, rx: 10.5, ry: 7.5, angle: -0.35 },
      { cx: 26, cy: 52, rx: 9.0, ry: 7.5, angle: 0.45 },
      { cx: 92, cy: 32, rx: 14.5, ry: 6.5, angle: 0.12 },
      { cx: 88, cy: 118, rx: 13.0, ry: 6.0, angle: -0.16 },
      { cx: 64, cy: 40, rx: 7.5, ry: 6.0, angle: 0.3 }
    ];
    stampMoonRidgesPoint(blocked, mountainLevel, cols, rows, ridgeSeeds, isProtected);
  }

  const craters: MoonCrater[] = [];
  const worldW = cols * tileSize;
  const worldH = rows * tileSize;
  if (layoutMode === '2v2') {
    for (let i = 0; i < 32; i++) {
      const x = rng() * (worldW * 0.5);
      const y = rng() * (worldH * 0.5);
      const radius = 40 + rng() * 125;
      craters.push(
        { x, y, radius },
        { x: worldW - x, y, radius },
        { x, y: worldH - y, radius },
        { x: worldW - x, y: worldH - y, radius }
      );
    }
  } else {
    for (let i = 0; i < 64; i++) {
      const x = rng() * worldW;
      const y = rng() * (worldH * 0.5);
      const radius = 40 + rng() * 125;
      craters.push({ x, y, radius }, { x: worldW - x, y: worldH - y, radius });
    }
  }

  return {
    planet: 'moon',
    cols,
    rows,
    tileSize,
    worldWidth: worldW,
    worldHeight: worldH,
    blocked,
    buildingOwner: new Uint8Array(cols * rows),
    terrainVariant,
    mountainLevel,
    hqs: [],
    zones: [],
    oreDeposits: [],
    he3Veins,
    craters
  };
}

function evalCraterStrength(tx: number, ty: number, seeds: CraterRidgeSeed[]): number {
  let bestVal = 0;
  for (const seed of seeds) {
    const cosA = Math.cos(seed.angle);
    const sinA = Math.sin(seed.angle);
    const dx = tx - seed.cx;
    const dy = ty - seed.cy;
    const lx = (dx * cosA + dy * sinA) / seed.rx;
    const ly = (-dx * sinA + dy * cosA) / seed.ry;
    const jitter =
      0.14 * Math.sin(tx * 0.5 + ty * 0.4) + 0.1 * Math.cos(tx * 0.28 - ty * 0.6);
    const d = Math.hypot(lx, ly) + jitter;
    if (d < 1.0 && 1.0 - d > bestVal) bestVal = 1.0 - d;
  }
  return bestVal;
}

function stampMoonRidgesPoint(
  blocked: Uint8Array,
  mountainLevel: Uint8Array,
  cols: number,
  rows: number,
  seeds: CraterRidgeSeed[],
  isProtected: (tx: number, ty: number) => boolean
): void {
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const mx = cols - 1 - tx;
      const my = rows - 1 - ty;
      if (isProtected(tx, ty) || isProtected(mx, my)) continue;
      const bestVal = evalCraterStrength(tx, ty, seeds);
      if (bestVal > 0.1) {
        const level = bestVal > 0.58 ? 3 : bestVal > 0.32 ? 2 : 1;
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

function stampMoonRidgesQuad(
  blocked: Uint8Array,
  mountainLevel: Uint8Array,
  cols: number,
  rows: number,
  seeds: CraterRidgeSeed[],
  isProtected: (tx: number, ty: number) => boolean
): void {
  const halfCols = Math.ceil(cols * 0.5);
  const halfRows = Math.ceil(rows * 0.5);
  for (let ty = 0; ty < halfRows; ty++) {
    for (let tx = 0; tx < halfCols; tx++) {
      const mx = cols - 1 - tx;
      const my = rows - 1 - ty;
      if (
        isProtected(tx, ty) ||
        isProtected(mx, ty) ||
        isProtected(tx, my) ||
        isProtected(mx, my)
      ) {
        continue;
      }
      const bestVal = evalCraterStrength(tx, ty, seeds);
      if (bestVal > 0.1) {
        const level = bestVal > 0.58 ? 3 : bestVal > 0.32 ? 2 : 1;
        for (const idx of [ty * cols + tx, ty * cols + mx, my * cols + tx, my * cols + mx]) {
          blocked[idx] = 1;
          if (level > mountainLevel[idx]) mountainLevel[idx] = level;
        }
      }
    }
  }
}
