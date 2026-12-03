import { MAP_ECONOMY_CONFIG } from '../config';
import { isTileInAABB } from './zones';
import type { GameMapData, GridAABB, He3Vein, MoonCrater, TileCoord } from '../types/game';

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

function mirrorTopLeft2x2(topLeft: TileCoord, cols: number, rows: number): TileCoord {
  return {
    tx: cols - 2 - topLeft.tx,
    ty: rows - 2 - topLeft.ty
  };
}

/**
 * Generiert die parallele 200×150 Mond-Karte gemäß docs/05 & docs/06:
 * - Keine Start-HQs (Mond-HQs werden per Orbital-Transporter-Bausatz gelandet)
 * - Keine Erzadern und keine Zentrums-Sperrzone
 * - Punktsymmetrische ³He-Regolith-Adern (2×2) in Reichweite guter Landeplateaus
 * - Basalt-Kraterwälle (unpassierbare Berge) mit >= 3 breiten Bodenkorridoren
 */
export function generateMoonMap(): GameMapData {
  const mapCfg = MAP_ECONOMY_CONFIG.map;
  const cols = mapCfg.gridCols;
  const rows = mapCfg.gridRows;
  const tileSize = mapCfg.tileSizePx;
  const totalTiles = cols * rows;

  const blocked = new Uint8Array(totalTiles);
  const terrainVariant = new Uint8Array(totalTiles);
  const mountainLevel = new Uint8Array(totalTiles);
  const rng = mulberry32(20260711);

  // Regolith-Boden-Variation
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const dx = tx - (cols - 1) * 0.5;
      const dy = ty - (rows - 1) * 0.5;
      const v =
        Math.sin(dx * 0.07 - dy * 0.05) * Math.cos(dy * 0.09 + dx * 0.04) +
        Math.cos(dx * 0.14 + dy * 0.11) * 0.4;
      terrainVariant[ty * cols + tx] = v > 0.48 ? 2 : v < -0.28 ? 1 : 0;
    }
  }

  // Punktsymmetrische ³He-Adern:
  // Nahe Spieler-Landeplateau (30, 119) -> Adern innerhalb der 41×41 HQ-Zone bei (38, 112) & (22, 108)
  // sowie strategische Mittel- und Zentrums-Adern für Expansion/Konflikte.
  const he3LeftSeeds: Array<{ id: string; topLeft: TileCoord }> = [
    { id: 'he3_sw_1', topLeft: { tx: 39, ty: 112 } },
    { id: 'he3_sw_2', topLeft: { tx: 22, ty: 108 } },
    { id: 'he3_mid_1', topLeft: { tx: 66, ty: 94 } },
    { id: 'he3_mid_2', topLeft: { tx: 80, ty: 58 } }
  ];

  const he3Veins: He3Vein[] = [];
  for (const seed of he3LeftSeeds) {
    const mirrored = mirrorTopLeft2x2(seed.topLeft, cols, rows);
    he3Veins.push({
      id: seed.id,
      topLeft: seed.topLeft,
      tiles: makeFootprint2x2(seed.topLeft)
    });
    he3Veins.push({
      id: `${seed.id}_mirror`,
      topLeft: mirrored,
      tiles: makeFootprint2x2(mirrored)
    });
  }
  const centerTopLeft: TileCoord = { tx: 99, ty: 74 };
  he3Veins.push({
    id: 'he3_center',
    topLeft: centerTopLeft,
    tiles: makeFootprint2x2(centerTopLeft)
  });

  // Bergfreie Plateaus: Standard-Landegebiete (41×41 um 30,119 & 169,30) + alle ³He-Adern
  const mountainFreeZones: GridAABB[] = [
    { minX: 10, maxX: 52, minY: 97, maxY: 141 },
    { minX: 147, maxX: 189, minY: 8, maxY: 52 },
    { minX: 86, maxX: 113, minY: 62, maxY: 87 }
  ];
  for (const vein of he3Veins) {
    mountainFreeZones.push({
      minX: vein.topLeft.tx - 6,
      maxX: vein.topLeft.tx + 7,
      minY: vein.topLeft.ty - 6,
      maxY: vein.topLeft.ty + 7
    });
  }

  // Punktsymmetrische Basalt-Kraterwälle mit mindestens 3 breiten Bodenkorridoren
  const ridgeSeeds: CraterRidgeSeed[] = [
    { cx: 56, cy: 132, rx: 8.5, ry: 5.5, angle: 0.25 },
    { cx: 48, cy: 78, rx: 10.5, ry: 7.5, angle: -0.35 },
    { cx: 26, cy: 52, rx: 9.0, ry: 7.5, angle: 0.45 },
    { cx: 92, cy: 32, rx: 14.5, ry: 6.5, angle: 0.12 },
    { cx: 88, cy: 118, rx: 13.0, ry: 6.0, angle: -0.16 },
    { cx: 64, cy: 40, rx: 7.5, ry: 6.0, angle: 0.3 }
  ];

  const isProtected = (tx: number, ty: number): boolean => {
    if (tx < 4 || tx >= cols - 4 || ty < 4 || ty >= rows - 4) return true;
    for (let i = 0; i < mountainFreeZones.length; i++) {
      if (isTileInAABB(tx, ty, mountainFreeZones[i])) return true;
    }
    return false;
  };

  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const mx = cols - 1 - tx;
      const my = rows - 1 - ty;
      if (isProtected(tx, ty) || isProtected(mx, my)) continue;

      let bestVal = 0;
      for (const seed of ridgeSeeds) {
        const cosA = Math.cos(seed.angle);
        const sinA = Math.sin(seed.angle);
        const dx = tx - seed.cx;
        const dy = ty - seed.cy;
        const lx = (dx * cosA + dy * sinA) / seed.rx;
        const ly = (-dx * sinA + dy * cosA) / seed.ry;
        const jitter =
          0.14 * Math.sin(tx * 0.5 + ty * 0.4) + 0.1 * Math.cos(tx * 0.28 - ty * 0.6);
        const d = Math.hypot(lx, ly) + jitter;
        if (d < 1.0) {
          const strength = 1.0 - d;
          if (strength > bestVal) bestVal = strength;
        }
      }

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

  const craters: MoonCrater[] = [];
  const worldW = cols * tileSize;
  const worldH = rows * tileSize;
  for (let i = 0; i < 64; i++) {
    const x = rng() * worldW;
    const y = rng() * (worldH * 0.5);
    const radius = 40 + rng() * 125;
    craters.push({ x, y, radius });
    craters.push({ x: worldW - x, y: worldH - y, radius });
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
