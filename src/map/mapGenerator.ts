import { BUILDINGS_CONFIG, MAP_ECONOMY_CONFIG } from '../config';
import {
  DEFAULT_EARTH_CONTINENT,
  getContinentInfo,
  type EarthContinentId
} from '../config/themes';
import {
  getAllowedSlotsForSize,
  getSlotHqCenter,
  getTeamCode
} from '../simulation/teams';
import type {
  GameMapData,
  GridAABB,
  He3Vein,
  HqPlacement,
  MapSizePresetId,
  MapZone,
  MoonCrater,
  OreDeposit,
  OreTier,
  OwnerId,
  TileCoord
} from '../types/game';
import { CONTINENT_MAP_LAYOUTS, type ContinentMapLayout } from './continentLayouts';
import { stampPointSymmetricRidges } from './mountainStamping';
import {
  assertNoZoneOverlaps,
  createCenterNoBuildZone,
  createHqBuildZone,
  getCenterDepositTopLeft,
  mirrorPointTopLeft2x2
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
  center: TileCoord,
  hqHalf: number
): { hq: HqPlacement; zone: MapZone } {
  const zone = createHqBuildZone(`hq_zone_${owner}`, owner, center.tx, center.ty);
  const hq: HqPlacement = {
    id: `hq_${owner}`,
    owner,
    centerTile: { tx: center.tx, ty: center.ty },
    footprint: {
      minX: center.tx - hqHalf,
      maxX: center.tx + hqHalf,
      minY: center.ty - hqHalf,
      maxY: center.ty + hqHalf
    },
    buildZone: zone
  };
  return { hq, zone };
}

/**
 * Punktsymmetrische Tier-1-Starter-Erzader (außerhalb der 41×41-HQ-Zone, Abstand ~29–31 F).
 */
function getTier1DepositForSlot(slot: OwnerId, cols: number, rows: number): TileCoord {
  const edge = MAP_ECONOMY_CONFIG.map.hqEdgeMargin;
  const bl: TileCoord = { tx: edge + 28, ty: rows - 1 - edge - 11 };
  const tl: TileCoord = { tx: edge + 28, ty: edge + 10 };
  const ml: TileCoord = { tx: edge + 29, ty: Math.floor(rows / 2) - 1 };

  switch (slot) {
    case 'player':
      return bl;
    case 'opponent':
      return mirrorPointTopLeft2x2(bl, cols, rows);
    case 'ally':
      return tl;
    case 'opponent2':
      return mirrorPointTopLeft2x2(tl, cols, rows);
    case 'ally2':
      return ml;
    case 'opponent3':
      return mirrorPointTopLeft2x2(ml, cols, rows);
  }
}

/**
 * Punktsymmetrische Tier-2-Mittelquellen passend zur Kartengröße (2 / 4 / 6 Quellen).
 */
function getTier2DepositsForSize(
  sizePreset: MapSizePresetId,
  cols: number,
  rows: number
): Array<{ id: string; topLeft: TileCoord }> {
  const out: Array<{ id: string; topLeft: TileCoord }> = [];
  const addPair = (idA: string, idB: string, tl: TileCoord) => {
    out.push(
      { id: idA, topLeft: tl },
      { id: idB, topLeft: mirrorPointTopLeft2x2(tl, cols, rows) }
    );
  };

  if (sizePreset === 'small') {
    addPair('ore_t2_player', 'ore_t2_opponent', { tx: 74, ty: 86 });
  } else if (sizePreset === 'medium') {
    addPair('ore_t2_player', 'ore_t2_opponent', { tx: 86, ty: 154 });
    addPair('ore_t2_ally', 'ore_t2_opponent2', { tx: 86, ty: 44 });
  } else {
    addPair('ore_t2_player', 'ore_t2_opponent', { tx: 96, ty: 242 });
    addPair('ore_t2_ally', 'ore_t2_opponent2', { tx: 96, ty: 56 });
    addPair('ore_t2_ally2', 'ore_t2_opponent3', { tx: 98, ty: 150 });
  }
  return out;
}

/**
 * Generiert eine punktsymmetrische Erdkarte für einen der 7 Kontinente und seine Kartengröße:
 * - Groß (`300×300`, bis 6 Slots / 3v3): Asien, Afrika, Nordamerika
 * - Mittel (`250×200`, bis 4 Slots / 2v2): Südamerika, Antarktika
 * - Klein (`200×150`, 2 Slots / 1v1): Europa, Australien / Ozeanien
 */
export function generateGameMap(
  continent: EarthContinentId = DEFAULT_EARTH_CONTINENT,
  activeSlots?: readonly OwnerId[]
): GameMapData {
  const info = getContinentInfo(continent);
  const sizePreset = info.sizePreset;
  const layout = CONTINENT_MAP_LAYOUTS[info.id];
  const allowedSlots = getAllowedSlotsForSize(sizePreset);
  const occupiedSlots =
    activeSlots && activeSlots.length > 0
      ? activeSlots.filter((s) => allowedSlots.includes(s))
      : allowedSlots.slice(0, 2);

  const mapCfg = MAP_ECONOMY_CONFIG.map;
  const econCfg = MAP_ECONOMY_CONFIG.economy;
  const cols = info.cols;
  const rows = info.rows;
  const tileSize = mapCfg.tileSizePx;
  const totalTiles = cols * rows;

  const blocked = new Uint8Array(totalTiles);
  const buildingOwner = new Uint8Array(totalTiles);
  const terrainVariant = new Uint8Array(totalTiles);
  const mountainLevel = new Uint8Array(totalTiles);
  const rng = mulberry32(layout.seed);

  generatePointSymmetricTerrain(terrainVariant, cols, rows, layout);

  const hqHalf = Math.floor(BUILDINGS_CONFIG.buildings.hq.size[0] / 2);
  const centerNoBuild = createCenterNoBuildZone(cols, rows);
  const hqs: HqPlacement[] = [];
  const zones: MapZone[] = [];
  const allPossibleHqZones: GridAABB[] = [];

  for (const slot of allowedSlots) {
    const center = getSlotHqCenter(slot, cols, rows);
    const built = buildHqPlacement(slot, center, hqHalf);
    allPossibleHqZones.push(built.zone.bounds);
    if (occupiedSlots.includes(slot)) {
      hqs.push(built.hq);
      zones.push(built.zone);
    }
  }
  zones.push(centerNoBuild);
  assertNoZoneOverlaps(zones);

  const tiers = econCfg.oreDepositsEarth.tiers;
  const centerTopLeft = getCenterDepositTopLeft(cols, rows);
  const oreDeposits: OreDeposit[] = [];
  const he3Veins: He3Vein[] = [];

  // Tier 1: 1 Starter-Quelle je besetztem Slot (punktsymmetrisch, 28–32 F Abstand)
  for (const slot of occupiedSlots) {
    const tl = getTier1DepositForSlot(slot, cols, rows);
    oreDeposits.push(
      createDeposit(
        `ore_t1_${slot}`,
        'tier1_start',
        tl,
        tiers.tier1_start.payloadMetal,
        tiers.tier1_start.harvestTimeSec
      )
    );
  }

  // Tier 2: Alle Mittelquellen der Kartengröße (punktsymmetrische Paare)
  for (const entry of getTier2DepositsForSize(sizePreset, cols, rows)) {
    oreDeposits.push(
      createDeposit(
        entry.id,
        'tier2_mid',
        entry.topLeft,
        tiers.tier2_mid.payloadMetal,
        tiers.tier2_mid.harvestTimeSec
      )
    );
  }

  // Tier 3: 1 globale Zentrums-Quelle
  oreDeposits.push(
    createDeposit(
      'ore_t3_center',
      'tier3_center',
      centerTopLeft,
      tiers.tier3_center.payloadMetal,
      tiers.tier3_center.harvestTimeSec
    )
  );

  const mountainFreeZones: GridAABB[] = [
    ...allPossibleHqZones,
    {
      minX: centerNoBuild.bounds.minX - mapCfg.mountainFreeBorderAroundCenterNoBuild,
      maxX: centerNoBuild.bounds.maxX + mapCfg.mountainFreeBorderAroundCenterNoBuild,
      minY: centerNoBuild.bounds.minY - mapCfg.mountainFreeBorderAroundCenterNoBuild,
      maxY: centerNoBuild.bounds.maxY + mapCfg.mountainFreeBorderAroundCenterNoBuild
    }
  ];

  // Offene Verbündeten-Flankenkorridore links & rechts auf mittleren/großen Karten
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

  // Puffer um alle möglichen Starter- und Mittelquellen
  for (const slot of allowedSlots) {
    const tl = getTier1DepositForSlot(slot, cols, rows);
    mountainFreeZones.push({ minX: tl.tx - 6, maxX: tl.tx + 7, minY: tl.ty - 6, maxY: tl.ty + 7 });
  }
  for (const dep of oreDeposits) {
    mountainFreeZones.push({
      minX: dep.topLeft.tx - 6,
      maxX: dep.topLeft.tx + 7,
      minY: dep.topLeft.ty - 6,
      maxY: dep.topLeft.ty + 7
    });
  }

  stampPointSymmetricRidges(
    blocked,
    mountainLevel,
    cols,
    rows,
    layout.ridgeSeeds,
    mountainFreeZones,
    0.08
  );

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
  for (let i = 0; i < layout.craterPairCount; i++) {
    const x = rng() * worldW;
    const y = rng() * (worldH * 0.5);
    const radius = 38 + rng() * 115;
    craters.push({ x, y, radius }, { x: worldW - x, y: worldH - y, radius });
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

function generatePointSymmetricTerrain(
  terrainVariant: Uint8Array,
  cols: number,
  rows: number,
  layout: ContinentMapLayout
): void {
  const halfX = (cols - 1) * 0.5;
  const halfY = (rows - 1) * 0.5;
  const [faX, faY] = layout.waveFreqA;
  const [fbX, fbY] = layout.waveFreqB;
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const dx = tx - halfX;
      const dy = ty - halfY;
      // Gerade Funktion f(-dx, -dy) === f(dx, dy) -> exakte 180°-Punktsymmetrie!
      const waveA = Math.cos(dx * faX + dy * faY) * Math.cos(dy * (faX * 0.9) - dx * (faY * 0.7));
      const waveB = Math.cos(dx * fbX - dy * fbY) * 0.45;
      const v = waveA + waveB;
      terrainVariant[ty * cols + tx] =
        v > layout.patchHighThreshold ? 2 : v < layout.patchLowThreshold ? 1 : 0;
    }
  }
}
