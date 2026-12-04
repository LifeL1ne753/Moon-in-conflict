import { getBuildingDefinition, type BuildingTypeId } from '../config';
import type {
  BuildingEntity,
  PlacementPreviewState,
  PlayerEconomy,
  TileCoord,
  Vec2,
  WallBendMode
} from '../types/game';
import { validateBuildingPlacement } from './buildingPlacement';
import type { PlanetWorldState } from './matchState';
import { validateWallChainPlacement } from './wallChainPlacement';

/**
 * Gemeinsamer Platzierungs-Planer für lokalen 1vComputer- und Online-1v1-Modus:
 * - Einheitliche Raster-Vorschau für alle Gebäude auf Erde & Mond (Bestätigung erforderlich)
 * - Mauer-L-Winkel-Planung mit Startpunkt, Endpunkt und umschaltbarer Knickrichtung (H→V / V→H)
 */
export class PlacementPlanner {
  placementType: BuildingTypeId | null = null;
  placementTile: TileCoord | null = null;
  wallStartTile: TileCoord | null = null;
  wallEndTile: TileCoord | null = null;
  wallBendMode: WallBendMode = 'hv';

  snapWorldToTile(world: PlanetWorldState, worldPos: Vec2, type: BuildingTypeId): TileCoord {
    const { map } = world;
    const [w, h] = getBuildingDefinition(type).size;
    const rawX = Math.floor(worldPos.x / map.tileSize - (w - 1) * 0.5);
    const rawY = Math.floor(worldPos.y / map.tileSize - (h - 1) * 0.5);
    return {
      tx: Math.max(0, Math.min(map.cols - w, rawX)),
      ty: Math.max(0, Math.min(map.rows - h, rawY))
    };
  }

  start(type: BuildingTypeId, cameraWorldCenter: Vec2, world: PlanetWorldState): boolean {
    if (this.placementType === type) {
      this.cancel();
      return false;
    }
    this.placementType = type;
    this.placementTile = this.snapWorldToTile(world, cameraWorldCenter, type);
    this.wallStartTile = null;
    this.wallEndTile = null;
    this.wallBendMode = 'hv';
    return true;
  }

  cancel(): void {
    this.placementType = null;
    this.placementTile = null;
    this.wallStartTile = null;
    this.wallEndTile = null;
    this.wallBendMode = 'hv';
  }

  setFromWorldTap(worldPos: Vec2, world: PlanetWorldState): void {
    if (!this.placementType) return;
    const snapped = this.snapWorldToTile(world, worldPos, this.placementType);
    this.placementTile = snapped;

    if (this.placementType === 'wall') {
      if (!this.wallStartTile) {
        this.wallStartTile = { ...snapped };
        this.wallEndTile = { ...snapped };
      } else {
        this.wallEndTile = { ...snapped };
      }
    }
  }

  toggleWallBendMode(): void {
    if (this.placementType !== 'wall') return;
    this.wallBendMode = this.wallBendMode === 'hv' ? 'vh' : 'hv';
  }

  resetWallStart(): void {
    if (this.placementType !== 'wall') return;
    this.wallStartTile = null;
    this.wallEndTile = null;
  }

  getWallChainCommand(): { start: TileCoord; end: TileCoord; bendMode: WallBendMode } | null {
    if (this.placementType !== 'wall' || !this.placementTile) return null;
    const start = this.wallStartTile ?? this.placementTile;
    const end = this.wallEndTile ?? start;
    return { start: { ...start }, end: { ...end }, bendMode: this.wallBendMode };
  }

  getPreview(
    world: PlanetWorldState,
    economy: PlayerEconomy,
    allBuildings?: BuildingEntity[]
  ): PlacementPreviewState | null {
    if (!this.placementType || !this.placementTile) return null;

    if (this.placementType === 'wall') {
      const hasExplicitStart = this.wallStartTile !== null;
      const start = this.wallStartTile ?? this.placementTile;
      const end = this.wallEndTile ?? start;
      const { validation, wallChain } = validateWallChainPlacement(
        'player',
        start,
        end,
        this.wallBendMode,
        hasExplicitStart,
        world.map,
        world.buildings,
        world.units,
        economy,
        true
      );
      return {
        planet: world.planet,
        buildingType: 'wall',
        topLeft: { ...end },
        validation,
        wallChain
      };
    }

    return {
      planet: world.planet,
      buildingType: this.placementType,
      topLeft: { ...this.placementTile },
      validation: validateBuildingPlacement(
        'player',
        this.placementType,
        this.placementTile,
        world.map,
        world.buildings,
        world.units,
        economy,
        true,
        false,
        allBuildings
      )
    };
  }
}
