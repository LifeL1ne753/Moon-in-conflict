import { BUILDINGS_CONFIG, MAP_ECONOMY_CONFIG } from '../config';
import { getActiveOwners, getTeamCode, isClassic1v1Slots } from '../simulation/teams';
import type {
  GameMapData,
  GridAABB,
  He3Vein,
  HqPlacement,
  MapZone,
  MatchMode,
  MoonCrater,
  OreDeposit,
  OreTier,
  OwnerId,
  TileCoord
} from '../types/game';
import {
  stampPointSymmetricRidges,
  stampQuadSymmetricRidges,
  type RidgeSeed
} from './mountainStamping';
import {
  assertNoZoneOverlaps,
  createCenterNoBuildZone,
  createHqBuildZone,
  mirrorQuadTopLeft2x2
} from './zones';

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

function buildHqPlacement(
  owner: OwnerId,
  center: readonly number[],
  hqHalf: number
): { hq: HqPlacement; zone: MapZone } {
  const zone = createHqBuildZone(`hq_zone_${owner}`, owner, center[0], center[1]);
  const hq: HqPlacement = {
    id: `hq_${owner}`,
    owner,
    centerTile: { tx: center[0], ty: center[1] },
    footprint: {
      minX: center[0] - hqHalf,
      maxX: center[0] + hqHalf,
      minY: center[1] - hqHalf,
      maxY: center[1] + hqHalf
    },
    buildZone: zone
  };
  return { hq, zone };
}

/**
 * Generiert die 200×150-Erdkarte gemäß docs/06:
 * - Klassisches `1v1` (`player` vs. `opponent`): 180°-Punktsymmetrie (2 HQs, 4 Außenquellen + 1 Zentrumsquelle)
 * - 4-Slot-Layout (`1v2`, `2v1`, `2v2` oder benutzerdefinierte Ecken): 4-Quadranten-Symmetrie;
 *   HQs (5×5) & Starter-Erzadern (Stufe 1) werden nur für tatsächlich besetzte Slots erzeugt,
 *   während alle 4 Mittelquellen (Stufe 2) und die Zentrumsquelle (Stufe 3) zur Kartenbalance erhalten bleiben.
 */
export function generateGameMap(
  mode: MatchMode = '1v1',
  activeSlots?: readonly OwnerId[]
): GameMapData {
  const occupiedSlots = getActiveOwners(mode, activeSlots);
  const useQuadLayout = !isClassic1v1Slots(occupiedSlots);
  const layoutMode: MatchMode = useQuadLayout ? '2v2' : '1v1';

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
  const rng = mulberry32(useQuadLayout ? 20260402 : 20260401);

  generateTerrainPatches(terrainVariant, cols, rows, layoutMode);

  const hqHalf = Math.floor(BUILDINGS_CONFIG.buildings.hq.size[0] / 2);
  const centerNoBuild = createCenterNoBuildZone();
  const hqs: HqPlacement[] = [];
  const zones: MapZone[] = [];
  const allQuadZoneBounds: GridAABB[] = [];

  if (useQuadLayout) {
    const spawns = mapCfg.spawns['2v2'];
    const entries: Array<[OwnerId, readonly number[]]> = [
      ['player', spawns.teamLeft[0].hqCenter],
      ['ally', spawns.teamLeft[1].hqCenter],
      ['opponent', spawns.teamRight[0].hqCenter],
      ['opponent2', spawns.teamRight[1].hqCenter]
    ];
    for (const [owner, center] of entries) {
      const built = buildHqPlacement(owner, center, hqHalf);
      allQuadZoneBounds.push(built.zone.bounds);
      if (occupiedSlots.includes(owner)) {
        hqs.push(built.hq);
        zones.push(built.zone);
      }
    }
  } else {
    const spawns = mapCfg.spawns['1v1'];
    const pBuilt = buildHqPlacement('player', spawns.teamLeft[0].hqCenter, hqHalf);
    const oBuilt = buildHqPlacement('opponent', spawns.teamRight[0].hqCenter, hqHalf);
    hqs.push(pBuilt.hq, oBuilt.hq);
    zones.push(pBuilt.zone, oBuilt.zone);
  }
  zones.push(centerNoBuild);
  assertNoZoneOverlaps(zones);

  const tiers = econCfg.oreDepositsEarth.tiers;
  const centerTilesCfg = tiers.tier3_center.tiles;
  const centerTopLeft: TileCoord = { tx: centerTilesCfg[0][0], ty: centerTilesCfg[0][1] };
  const oreDeposits: OreDeposit[] = [];
  const he3Veins: He3Vein[] = [];

  if (useQuadLayout) {
    const nearQuad = mirrorQuadTopLeft2x2({ tx: 58, ty: 39 }, cols, rows);
    const midQuad = mirrorQuadTopLeft2x2({ tx: 76, ty: 20 }, cols, rows);
    const nearPayload = tiers.tier1_start.payloadMetal;
    const nearHarvest = tiers.tier1_start.harvestTimeSec;

    const starterByOwner: Array<[OwnerId, string, TileCoord]> = [
      ['ally', 'ore_t1_ally', nearQuad.tl],
      ['player', 'ore_t1_player', nearQuad.bl],
      ['opponent', 'ore_t1_opponent', nearQuad.tr],
      ['opponent2', 'ore_t1_opponent2', nearQuad.br]
    ];
    for (const [owner, depId, tl] of starterByOwner) {
      if (occupiedSlots.includes(owner)) {
        oreDeposits.push(createDeposit(depId, 'tier1_start', tl, nearPayload, nearHarvest));
      }
    }

    oreDeposits.push(
      createDeposit('ore_t2_ally', 'tier2_mid', midQuad.tl, nearPayload, nearHarvest),
      createDeposit('ore_t2_player', 'tier2_mid', midQuad.bl, nearPayload, nearHarvest),
      createDeposit('ore_t2_opponent', 'tier2_mid', midQuad.tr, nearPayload, nearHarvest),
      createDeposit('ore_t2_opponent2', 'tier2_mid', midQuad.br, nearPayload, nearHarvest),
      createDeposit(
        'ore_t3_center',
        'tier3_center',
        centerTopLeft,
        tiers.tier3_center.payloadMetal,
        tiers.tier3_center.harvestTimeSec
      )
    );
  } else {
    const t1P: TileCoord = { tx: 58, ty: 108 };
    const t2P: TileCoord = { tx: 74, ty: 86 };
    oreDeposits.push(
      createDeposit('ore_t1_player', 'tier1_start', t1P, tiers.tier1_start.payloadMetal, tiers.tier1_start.harvestTimeSec),
      createDeposit('ore_t1_opponent', 'tier1_start', mirrorPointTopLeft2x2(t1P, cols, rows), tiers.tier1_start.payloadMetal, tiers.tier1_start.harvestTimeSec),
      createDeposit('ore_t2_player', 'tier2_mid', t2P, tiers.tier2_mid.payloadMetal, tiers.tier2_mid.harvestTimeSec),
      createDeposit('ore_t2_opponent', 'tier2_mid', mirrorPointTopLeft2x2(t2P, cols, rows), tiers.tier2_mid.payloadMetal, tiers.tier2_mid.harvestTimeSec),
      createDeposit('ore_t3_center', 'tier3_center', centerTopLeft, tiers.tier3_center.payloadMetal, tiers.tier3_center.harvestTimeSec)
    );
  }

  const mountainFreeZones: GridAABB[] = [
    ...(useQuadLayout ? allQuadZoneBounds : hqs.map((h) => h.buildZone.bounds)),
    {
      minX: centerNoBuild.bounds.minX - mapCfg.mountainFreeBorderAroundCenterNoBuild,
      maxX: centerNoBuild.bounds.maxX + mapCfg.mountainFreeBorderAroundCenterNoBuild,
      minY: centerNoBuild.bounds.minY - mapCfg.mountainFreeBorderAroundCenterNoBuild,
      maxY: centerNoBuild.bounds.maxY + mapCfg.mountainFreeBorderAroundCenterNoBuild
    }
  ];

  if (useQuadLayout) {
    mountainFreeZones.push(
      { minX: 18, maxX: 42, minY: 50, maxY: 99 },
      { minX: 157, maxX: 181, minY: 50, maxY: 99 }
    );
  }
  for (const dep of oreDeposits) {
    mountainFreeZones.push({
      minX: dep.topLeft.tx - 6,
      maxX: dep.topLeft.tx + 7,
      minY: dep.topLeft.ty - 6,
      maxY: dep.topLeft.ty + 7
    });
  }

  if (useQuadLayout) {
    const quadSeeds: RidgeSeed[] = [
      { cx: 11, cy: 64, rx: 5.5, ry: 7.5, angle: 0.2 },
      { cx: 58, cy: 62, rx: 8.5, ry: 6.5, angle: -0.25 },
      { cx: 92, cy: 36, rx: 10.0, ry: 6.0, angle: 0.15 }
    ];
    stampQuadSymmetricRidges(blocked, mountainLevel, cols, rows, quadSeeds, mountainFreeZones, 0.08);
  } else {
    const ridgeSeeds: RidgeSeed[] = [
      { cx: 59, cy: 126, rx: 6.5, ry: 8.5, angle: 0.35 },
      { cx: 65, cy: 121, rx: 5.5, ry: 5.0, angle: -0.2 },
      { cx: 42, cy: 74, rx: 11.5, ry: 8.0, angle: -0.45 },
      { cx: 30, cy: 64, rx: 8.0, ry: 7.0, angle: 0.25 },
      { cx: 88, cy: 38, rx: 14.0, ry: 7.0, angle: 0.2 },
      { cx: 103, cy: 42, rx: 8.5, ry: 5.5, angle: -0.15 },
      { cx: 92, cy: 116, rx: 12.5, ry: 6.5, angle: -0.18 },
      { cx: 18, cy: 36, rx: 7.5, ry: 9.0, angle: 0.4 }
    ];
    stampPointSymmetricRidges(blocked, mountainLevel, cols, rows, ridgeSeeds, mountainFreeZones, 0.08);
  }

  for (const hq of hqs) {
    const teamCode = getTeamCode(hq.owner);
    for (let ty = hq.footprint.minY; ty <= hq.footprint.maxY; ty++) {
      for (let tx = hq.footprint.minX; tx <= hq.footprint.maxX; tx++) {
        const idx = ty * cols + tx;
        blocked[idx] = 2;
        buildingOwner[idx] = teamCode;
      }
    }
  }

  const craters: MoonCrater[] = [];
  const worldW = cols * tileSize;
  const worldH = rows * tileSize;
  if (useQuadLayout) {
    for (let i = 0; i < 24; i++) {
      const x = rng() * (worldW * 0.5);
      const y = rng() * (worldH * 0.5);
      const radius = 38 + rng() * 115;
      craters.push(
        { x, y, radius },
        { x: worldW - x, y, radius },
        { x, y: worldH - y, radius },
        { x: worldW - x, y: worldH - y, radius }
      );
    }
  } else {
    for (let i = 0; i < 48; i++) {
      const x = rng() * worldW;
      const y = rng() * (worldH * 0.5);
      const radius = 38 + rng() * 115;
      craters.push({ x, y, radius }, { x: worldW - x, y: worldH - y, radius });
    }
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
  rows: number,
  mode: MatchMode
): void {
  const halfX = (cols - 1) * 0.5;
  const halfY = (rows - 1) * 0.5;
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const dx = mode === '2v2' ? Math.abs(tx - halfX) : tx - halfX;
      const dy = mode === '2v2' ? Math.abs(ty - halfY) : ty - halfY;
      const waveA = Math.sin(dx * 0.085 + dy * 0.045) * Math.cos(dy * 0.075 - dx * 0.03);
      const waveB = Math.cos(dx * 0.16 - dy * 0.12) * 0.45;
      const v = waveA + waveB;
      terrainVariant[ty * cols + tx] = v > 0.55 ? 2 : v < -0.25 ? 1 : 0;
    }
  }
}
