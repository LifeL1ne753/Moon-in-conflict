import { MAP_ECONOMY_CONFIG } from '../config';
import {
  DEFAULT_EARTH_CONTINENT,
  getContinentInfo,
  MAP_SIZE_SPECS,
  type EarthContinentId
} from '../config/themes';
import { getAllowedSlotsForSize, getSlotHqCenter } from '../simulation/teams';
import type {
  GameMapData,
  GridAABB,
  He3Vein,
  MapSizePresetId,
  MoonCrater,
  TileCoord
} from '../types/game';
import {
  getCenterDepositTopLeft,
  isTileInAABB,
  mirrorPointTopLeft2x2
} from './zones';

interface CraterRidgeSeed {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angle: number;
}

interface MoonSizeLayout {
  seed: number;
  he3LeftSeeds: Array<{ id: string; topLeft: TileCoord }>;
  ridgeSeeds: CraterRidgeSeed[];
  craterPairCount: number;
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

/**
 * Exakt 1 eigenes, 180°-punktsymmetrisches Mond-Layout pro Kartengröße (`small`, `medium`, `large`):
 * - `small` (200×150): Mare Tranquillitatis (2-Slot-Becken)
 * - `medium` (250×200): Tycho-Kraterkette (4-Slot-Becken)
 * - `large` (300×300): Südpol-Aitken-Großbecken (6-Slot-Becken)
 */
const MOON_LAYOUTS_BY_SIZE: Record<MapSizePresetId, MoonSizeLayout> = {
  small: {
    seed: 20260711,
    he3LeftSeeds: [
      { id: 'he3_sw_1', topLeft: { tx: 39, ty: 112 } },
      { id: 'he3_sw_2', topLeft: { tx: 22, ty: 108 } },
      { id: 'he3_mid_1', topLeft: { tx: 66, ty: 94 } },
      { id: 'he3_mid_2', topLeft: { tx: 80, ty: 58 } }
    ],
    ridgeSeeds: [
      { cx: 56, cy: 132, rx: 8.5, ry: 5.5, angle: 0.25 },
      { cx: 48, cy: 78, rx: 10.5, ry: 7.5, angle: -0.35 },
      { cx: 26, cy: 52, rx: 9.0, ry: 7.5, angle: 0.45 },
      { cx: 92, cy: 32, rx: 14.5, ry: 6.5, angle: 0.12 },
      { cx: 88, cy: 118, rx: 13.0, ry: 6.0, angle: -0.16 },
      { cx: 64, cy: 40, rx: 7.5, ry: 6.0, angle: 0.3 }
    ],
    craterPairCount: 64
  },

  medium: {
    seed: 20260722,
    he3LeftSeeds: [
      { id: 'he3_bl_near', topLeft: { tx: 42, ty: 162 } },
      { id: 'he3_tl_near', topLeft: { tx: 42, ty: 38 } },
      { id: 'he3_bl_mid', topLeft: { tx: 82, ty: 148 } },
      { id: 'he3_tl_mid', topLeft: { tx: 82, ty: 50 } },
      { id: 'he3_center_west', topLeft: { tx: 96, ty: 98 } }
    ],
    ridgeSeeds: [
      { cx: 70, cy: 98, rx: 11.5, ry: 8.0, angle: -0.22 },
      { cx: 102, cy: 34, rx: 14.0, ry: 6.5, angle: 0.14 },
      { cx: 112, cy: 166, rx: 13.5, ry: 6.5, angle: -0.16 },
      { cx: 134, cy: 62, rx: 11.0, ry: 6.5, angle: 0.32 },
      { cx: 84, cy: 122, rx: 9.5, ry: 6.5, angle: 0.28 },
      { cx: 160, cy: 120, rx: 10.0, ry: 7.5, angle: -0.3 }
    ],
    craterPairCount: 78
  },

  large: {
    seed: 20260733,
    he3LeftSeeds: [
      { id: 'he3_bl_near', topLeft: { tx: 44, ty: 262 } },
      { id: 'he3_tl_near', topLeft: { tx: 44, ty: 38 } },
      { id: 'he3_ml_near', topLeft: { tx: 44, ty: 150 } },
      { id: 'he3_bl_mid', topLeft: { tx: 94, ty: 236 } },
      { id: 'he3_tl_mid', topLeft: { tx: 94, ty: 62 } },
      { id: 'he3_ml_mid', topLeft: { tx: 96, ty: 150 } },
      { id: 'he3_north_ring', topLeft: { tx: 148, ty: 88 } }
    ],
    ridgeSeeds: [
      { cx: 76, cy: 100, rx: 13.5, ry: 8.5, angle: 0.24 },
      { cx: 76, cy: 200, rx: 13.5, ry: 8.0, angle: -0.24 },
      { cx: 124, cy: 48, rx: 16.5, ry: 7.5, angle: 0.12 },
      { cx: 128, cy: 118, rx: 12.0, ry: 8.0, angle: -0.28 },
      { cx: 118, cy: 184, rx: 12.5, ry: 7.5, angle: 0.22 },
      { cx: 174, cy: 96, rx: 13.0, ry: 7.0, angle: 0.34 },
      { cx: 156, cy: 250, rx: 16.0, ry: 7.5, angle: -0.14 }
    ],
    craterPairCount: 96
  }
};

/**
 * Generiert die separate Mondkarte exakt in einer der 3 Kartengrößen (`small`, `medium`, `large`).
 * Pro Kartengröße existiert genau 1 festes, 180°-punktsymmetrisches Mond-Layout.
 */
export function generateMoonMap(sizePreset: MapSizePresetId = 'large'): GameMapData {
  const spec = MAP_SIZE_SPECS[sizePreset];
  const layout = MOON_LAYOUTS_BY_SIZE[sizePreset];
  const mapCfg = MAP_ECONOMY_CONFIG.map;
  const cols = spec.cols;
  const rows = spec.rows;
  const tileSize = mapCfg.tileSizePx;
  const totalTiles = cols * rows;

  const blocked = new Uint8Array(totalTiles);
  const terrainVariant = new Uint8Array(totalTiles);
  const mountainLevel = new Uint8Array(totalTiles);
  const rng = mulberry32(layout.seed);

  const halfX = (cols - 1) * 0.5;
  const halfY = (rows - 1) * 0.5;
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const dx = tx - halfX;
      const dy = ty - halfY;
      // Gerade Funktion -> exakte 180°-Punktsymmetrie
      const v =
        Math.cos(dx * 0.07 - dy * 0.05) * Math.cos(dy * 0.09 + dx * 0.04) +
        Math.cos(dx * 0.14 + dy * 0.11) * 0.4;
      terrainVariant[ty * cols + tx] = v > 0.48 ? 2 : v < -0.28 ? 1 : 0;
    }
  }

  const he3Veins: He3Vein[] = [];
  const centerTopLeft = getCenterDepositTopLeft(cols, rows);
  for (const seed of layout.he3LeftSeeds) {
    const mirrored = mirrorPointTopLeft2x2(seed.topLeft, cols, rows);
    he3Veins.push(
      { id: seed.id, topLeft: seed.topLeft, tiles: makeFootprint2x2(seed.topLeft) },
      { id: `${seed.id}_mirror`, topLeft: mirrored, tiles: makeFootprint2x2(mirrored) }
    );
  }
  he3Veins.push({
    id: 'he3_center',
    topLeft: centerTopLeft,
    tiles: makeFootprint2x2(centerTopLeft)
  });

  // Geschützte Landezonen (alle möglichen Spawn-Sektoren der Größe + Zentrum + Flankenkorridore)
  const mountainFreeZones: GridAABB[] = [
    {
      minX: centerTopLeft.tx - 13,
      maxX: centerTopLeft.tx + 14,
      minY: centerTopLeft.ty - 12,
      maxY: centerTopLeft.ty + 13
    }
  ];

  const allowedSlots = getAllowedSlotsForSize(sizePreset);
  for (const slot of allowedSlots) {
    const c = getSlotHqCenter(slot, cols, rows);
    mountainFreeZones.push({
      minX: c.tx - 21,
      maxX: c.tx + 21,
      minY: c.ty - 21,
      maxY: c.ty + 21
    });
  }

  if (sizePreset !== 'small') {
    const edge = mapCfg.hqEdgeMargin;
    mountainFreeZones.push(
      { minX: edge - 12, maxX: edge + 12, minY: edge + 18, maxY: rows - 1 - edge - 18 },
      {
        minX: cols - 1 - edge - 12,
        maxX: cols - 1 - edge + 12,
        minY: edge + 18,
        maxY: rows - 1 - edge - 18
      }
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

  stampMoonRidgesPoint(blocked, mountainLevel, cols, rows, layout.ridgeSeeds, isProtected);

  const craters: MoonCrater[] = [];
  const worldW = cols * tileSize;
  const worldH = rows * tileSize;
  for (let i = 0; i < layout.craterPairCount; i++) {
    const x = rng() * worldW;
    const y = rng() * (worldH * 0.5);
    const radius = 40 + rng() * 125;
    craters.push({ x, y, radius }, { x: worldW - x, y: worldH - y, radius });
  }

  return {
    planet: 'moon',
    cols,
    rows,
    tileSize,
    worldWidth: worldW,
    worldHeight: worldH,
    blocked,
    buildingOwner: new Uint8Array(totalTiles),
    terrainVariant,
    mountainLevel,
    hqs: [],
    zones: [],
    oreDeposits: [],
    he3Veins,
    craters
  };
}

/**
 * Hilfsfunktion: Generiert die Mondkarte automatisch in exakt derselben Kartengröße
 * wie der gewählte Erdkontinent.
 */
export function generateMoonMapForContinent(
  continent: EarthContinentId = DEFAULT_EARTH_CONTINENT
): GameMapData {
  return generateMoonMap(getContinentInfo(continent).sizePreset);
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
