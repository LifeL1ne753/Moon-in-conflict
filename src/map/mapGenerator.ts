import { BUILDINGS_CONFIG, MAP_ECONOMY_CONFIG } from '../config';
import type {
  GameMapData,
  GridAABB,
  He3Vein,
  HqPlacement,
  MapZone,
  MoonCrater,
  OreDeposit,
  OreTier,
  TileCoord
} from '../types/game';
import { createCenterNoBuildZone, createHqBuildZone, doZonesOverlap, isTileInAABB } from './zones';

interface MountainSeed {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angle: number;
}

/** Deterministic PRNG (Mulberry32) so the map layout is stable and reproducible. */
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

function createDeposit(
  id: string,
  tier: OreTier,
  topLeft: TileCoord,
  payloadMetal: number,
  harvestTimeSec: number
): OreDeposit {
  return {
    id,
    tier,
    topLeft,
    tiles: makeFootprint2x2(topLeft),
    payloadMetal,
    harvestTimeSec,
    occupiedByHarvesterId: null,
    queuedHarvesterIds: [],
    assignedHarvesterCount: 0
  };
}

/**
 * Generiert die 200×150-Karte gemäß docs/06 mit strikter 180°-Punktsymmetrie,
 * 41×41 HQ-Bauzonen, 20×20 Zentrums-Sperrzone, 3-Stufen-Erzquellen,
 * mindestens 3 breiten Bodenkorridoren und Mond-Kratern / ³He-Adern.
 */
export function generateGameMap(): GameMapData {
  const mapCfg = MAP_ECONOMY_CONFIG.map;
  const econCfg = MAP_ECONOMY_CONFIG.economy;
  const cols = mapCfg.gridCols;
  const rows = mapCfg.gridRows;
  const tileSize = mapCfg.tileSizePx;
  const totalTiles = cols * rows;

  const blocked = new Uint8Array(totalTiles);
  const buildingOwner = new Uint8Array(totalTiles);
  const terrainVariant = new Uint8Array(totalTiles);
  const mountainLevel = new Uint8Array(totalTiles);

  const rng = mulberry32(20260401);

  // 1. Subtile prozedurale Boden-Variation (entsättigte Wiesen/Acker-Flecken & Mond-Regolith)
  generateTerrainPatches(terrainVariant, cols, rows);

  // 2. HQs & Bauzonen aus map_economy.json (1v1 Spawns)
  const leftSpawn = mapCfg.spawns['1v1'].teamLeft[0].hqCenter;
  const rightSpawn = mapCfg.spawns['1v1'].teamRight[0].hqCenter;
  const hqHalf = Math.floor(BUILDINGS_CONFIG.buildings.hq.size[0] / 2);

  const playerHqZone = createHqBuildZone('hq_zone_player', 'player', leftSpawn[0], leftSpawn[1]);
  const opponentHqZone = createHqBuildZone(
    'hq_zone_opponent',
    'opponent',
    rightSpawn[0],
    rightSpawn[1]
  );
  const centerNoBuild = createCenterNoBuildZone();

  const zones: MapZone[] = [playerHqZone, opponentHqZone, centerNoBuild];

  // Sicherstellen, dass keine Zonen überlappen (docs/06 Abschnitt 2.1)
  if (
    doZonesOverlap(playerHqZone.bounds, opponentHqZone.bounds) ||
    doZonesOverlap(playerHqZone.bounds, centerNoBuild.bounds) ||
    doZonesOverlap(opponentHqZone.bounds, centerNoBuild.bounds)
  ) {
    throw new Error('Ungültige Kartenkonfiguration: Bau- oder Sperrzonen überlappen sich.');
  }

  const hqs: HqPlacement[] = [
    {
      id: 'hq_player',
      owner: 'player',
      centerTile: { tx: leftSpawn[0], ty: leftSpawn[1] },
      footprint: {
        minX: leftSpawn[0] - hqHalf,
        maxX: leftSpawn[0] + hqHalf,
        minY: leftSpawn[1] - hqHalf,
        maxY: leftSpawn[1] + hqHalf
      },
      buildZone: playerHqZone
    },
    {
      id: 'hq_opponent',
      owner: 'opponent',
      centerTile: { tx: rightSpawn[0], ty: rightSpawn[1] },
      footprint: {
        minX: rightSpawn[0] - hqHalf,
        maxX: rightSpawn[0] + hqHalf,
        minY: rightSpawn[1] - hqHalf,
        maxY: rightSpawn[1] + hqHalf
      },
      buildZone: opponentHqZone
    }
  ];

  // 3. 3-Stufen-Erzquellen (2×2, punktsymmetrisch)
  const tiers = econCfg.oreDepositsEarth.tiers;
  const tier1PlayerTopLeft: TileCoord = { tx: 58, ty: 108 }; // ~30.4 Felder vom HQ (30,119), 8 Felder außerhalb 41×41
  const tier1OpponentTopLeft = mirrorTopLeft2x2(tier1PlayerTopLeft, cols, rows);

  const tier2PlayerTopLeft: TileCoord = { tx: 74, ty: 86 };
  const tier2OpponentTopLeft = mirrorTopLeft2x2(tier2PlayerTopLeft, cols, rows);

  const centerTilesCfg = tiers.tier3_center.tiles;
  const centerTopLeft: TileCoord = { tx: centerTilesCfg[0][0], ty: centerTilesCfg[0][1] };

  const oreDeposits: OreDeposit[] = [
    createDeposit(
      'ore_t1_player',
      'tier1_start',
      tier1PlayerTopLeft,
      tiers.tier1_start.payloadMetal,
      tiers.tier1_start.harvestTimeSec
    ),
    createDeposit(
      'ore_t1_opponent',
      'tier1_start',
      tier1OpponentTopLeft,
      tiers.tier1_start.payloadMetal,
      tiers.tier1_start.harvestTimeSec
    ),
    createDeposit(
      'ore_t2_player',
      'tier2_mid',
      tier2PlayerTopLeft,
      tiers.tier2_mid.payloadMetal,
      tiers.tier2_mid.harvestTimeSec
    ),
    createDeposit(
      'ore_t2_opponent',
      'tier2_mid',
      tier2OpponentTopLeft,
      tiers.tier2_mid.payloadMetal,
      tiers.tier2_mid.harvestTimeSec
    ),
    createDeposit(
      'ore_t3_center',
      'tier3_center',
      centerTopLeft,
      tiers.tier3_center.payloadMetal,
      tiers.tier3_center.harvestTimeSec
    )
  ];

  // 4. Mond ³He-Regolith-Adern (punktsymmetrisch für Mond-Vorschau)
  const he3LeftA: TileCoord = { tx: 58, ty: 108 };
  const he3LeftB: TileCoord = { tx: 72, ty: 78 };
  const he3Veins: He3Vein[] = [
    { id: 'he3_p1', topLeft: he3LeftA, tiles: makeFootprint2x2(he3LeftA) },
    {
      id: 'he3_p2',
      topLeft: mirrorTopLeft2x2(he3LeftA, cols, rows),
      tiles: makeFootprint2x2(mirrorTopLeft2x2(he3LeftA, cols, rows))
    },
    { id: 'he3_mid1', topLeft: he3LeftB, tiles: makeFootprint2x2(he3LeftB) },
    {
      id: 'he3_mid2',
      topLeft: mirrorTopLeft2x2(he3LeftB, cols, rows),
      tiles: makeFootprint2x2(mirrorTopLeft2x2(he3LeftB, cols, rows))
    },
    { id: 'he3_center', topLeft: centerTopLeft, tiles: makeFootprint2x2(centerTopLeft) }
  ];

  // 5. Punktsymmetrische Bergketten mit garantierten 3 Korridoren (Nord, Mitte, Süd)
  //    und garantiert bergfreien Sicherheitszonen
  const mountainFreeZones: GridAABB[] = [
    playerHqZone.bounds,
    opponentHqZone.bounds,
    {
      minX: centerNoBuild.bounds.minX - mapCfg.mountainFreeBorderAroundCenterNoBuild,
      maxX: centerNoBuild.bounds.maxX + mapCfg.mountainFreeBorderAroundCenterNoBuild,
      minY: centerNoBuild.bounds.minY - mapCfg.mountainFreeBorderAroundCenterNoBuild,
      maxY: centerNoBuild.bounds.maxY + mapCfg.mountainFreeBorderAroundCenterNoBuild
    }
  ];

  for (const dep of oreDeposits) {
    mountainFreeZones.push({
      minX: dep.topLeft.tx - 6,
      maxX: dep.topLeft.tx + 7,
      minY: dep.topLeft.ty - 6,
      maxY: dep.topLeft.ty + 7
    });
  }

  // Kuratierte Bergmassive in der linken/unteren Hälfte (werden exakt 180° gespiegelt):
  // Lassen Nord-Pass (y < 24), breiten Zentral-Korridor und Süd-Flanke (y > 136) frei.
  const ridgeSeeds: MountainSeed[] = [
    // Markantes Bergmassiv knapp nordöstlich / östlich der Spieler-HQ-Zone (direkt testbar für A*)
    { cx: 59, cy: 126, rx: 6.5, ry: 8.5, angle: 0.35 },
    { cx: 65, cy: 121, rx: 5.5, ry: 5.0, angle: -0.2 },
    // Nordwest-Massiv zwischen Spieler-HQ und Nord-Pass
    { cx: 42, cy: 74, rx: 11.5, ry: 8.0, angle: -0.45 },
    { cx: 30, cy: 64, rx: 8.0, ry: 7.0, angle: 0.25 },
    // Zentral-Nordwest-Grat (trennt Nord-Pass vom Zentralkorridor)
    { cx: 88, cy: 38, rx: 14.0, ry: 7.0, angle: 0.2 },
    { cx: 103, cy: 42, rx: 8.5, ry: 5.5, angle: -0.15 },
    // Süd-Mitte-Felsriegel (trennt Zentralkorridor von Süd-Flanke)
    { cx: 92, cy: 116, rx: 12.5, ry: 6.5, angle: -0.18 },
    // Westliche Randfelsen (tiefe taktische Flanke)
    { cx: 18, cy: 36, rx: 7.5, ry: 9.0, angle: 0.4 }
  ];

  stampSymmetricMountains(blocked, mountainLevel, cols, rows, ridgeSeeds, mountainFreeZones);

  // 6. HQ-Grundflächen als unpassierbare Struktur (blocked = 2) markieren
  for (const hq of hqs) {
    const ownerCode = hq.owner === 'player' ? 1 : 2;
    for (let ty = hq.footprint.minY; ty <= hq.footprint.maxY; ty++) {
      for (let tx = hq.footprint.minX; tx <= hq.footprint.maxX; tx++) {
        const idx = ty * cols + tx;
        blocked[idx] = 2;
        buildingOwner[idx] = ownerCode;
      }
    }
  }

  // 7. Mondkrater (rein visuell, punktsymmetrisch)
  const craters: MoonCrater[] = [];
  const worldW = cols * tileSize;
  const worldH = rows * tileSize;
  for (let i = 0; i < 48; i++) {
    const x = rng() * worldW;
    const y = rng() * (worldH * 0.5);
    const radius = 38 + rng() * 115;
    craters.push({ x, y, radius });
    craters.push({ x: worldW - x, y: worldH - y, radius });
  }

  return {
    planet: 'earth',
    cols,
    rows,
    tileSize,
    worldWidth: worldW,
    worldHeight: worldH,
    blocked,
    buildingOwner,
    terrainVariant,
    mountainLevel,
    hqs,
    zones,
    oreDeposits,
    he3Veins,
    craters
  };
}

function generateTerrainPatches(
  terrainVariant: Uint8Array,
  cols: number,
  rows: number
): void {
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      // Punkt-symmetrisches, glattes 2D-Muster für ruhige Wiesen- & Ackerflächen
      const dx = tx - (cols - 1) * 0.5;
      const dy = ty - (rows - 1) * 0.5;
      const waveA = Math.sin(dx * 0.085 + dy * 0.045) * Math.cos(dy * 0.075 - dx * 0.03);
      const waveB = Math.cos(dx * 0.16 - dy * 0.12) * 0.45;
      const v = waveA + waveB;
      let variant = 0;
      if (v > 0.55) {
        variant = 2; // gedämpfte Acker-/Erdfläche
      } else if (v < -0.25) {
        variant = 1; // dunkleres Wald-/Wiesengrün
      }
      terrainVariant[ty * cols + tx] = variant;
    }
  }
}

function stampSymmetricMountains(
  blocked: Uint8Array,
  mountainLevel: Uint8Array,
  cols: number,
  rows: number,
  seeds: MountainSeed[],
  freeZones: GridAABB[]
): void {
  const isProtected = (tx: number, ty: number): boolean => {
    // 4 Felder Kartenrand immer passierbar halten (für Flankenwege)
    if (tx < 4 || tx >= cols - 4 || ty < 4 || ty >= rows - 4) return true;
    for (let i = 0; i < freeZones.length; i++) {
      if (isTileInAABB(tx, ty, freeZones[i])) return true;
    }
    return false;
  };

  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const mx = cols - 1 - tx;
      const my = rows - 1 - ty;
      if (isProtected(tx, ty) || isProtected(mx, my)) continue;

      let bestVal = 0;
      for (let s = 0; s < seeds.length; s++) {
        const seed = seeds[s];
        const cosA = Math.cos(seed.angle);
        const sinA = Math.sin(seed.angle);
        const dx = tx - seed.cx;
        const dy = ty - seed.cy;
        const lx = (dx * cosA + dy * sinA) / seed.rx;
        const ly = (-dx * sinA + dy * cosA) / seed.ry;
        // Organische Felskanten-Modulation
        const jitter =
          0.16 * Math.sin(tx * 0.55 + ty * 0.35) + 0.1 * Math.cos(tx * 0.3 - ty * 0.65);
        const d = Math.hypot(lx, ly) + jitter;
        if (d < 1.0) {
          const strength = 1.0 - d;
          if (strength > bestVal) bestVal = strength;
        }
      }

      if (bestVal > 0.08) {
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
