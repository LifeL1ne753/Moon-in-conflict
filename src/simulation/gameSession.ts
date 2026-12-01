import {
  BUILDING_DISPLAY_NAMES,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_DISPLAY_NAMES,
  type BuildingTypeId,
  type UnitTypeId
} from '../config';
import { generateGameMap } from '../map/mapGenerator';
import { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  FloatingText,
  GameMapData,
  OwnerId,
  PlacementPreviewState,
  PlayerEconomy,
  TargetFeedback,
  TileCoord,
  UnitEntity,
  Vec2
} from '../types/game';
import { SkirmishBotAI } from './botAi';
import { validateBuildingPlacement } from './buildingPlacement';
import {
  cancelQueuedUnit,
  createInitialHqBuildings,
  enqueueUnitProduction,
  placeBuilding,
  startOrCancelSellBuilding,
  updateBuildings
} from './buildings';
import {
  createPlayerEconomy,
  recalculateEconomyStats,
  updateEconomy
} from './economy';
import { spawnHarvesterForRefinery, updateHarvesters } from './harvester';
import { issueMoveOrder, updateUnits } from './units';

export type ToastNotifier = (message: string, variant?: 'info' | 'danger') => void;

/**
 * Kapselt den kompletten Spielzustand & alle Spielerbefehle für Meilenstein 2
 * (Basisbau, Wirtschaft, Sammler, Einheitenproduktion und lokaler 1vComputer-Bot).
 */
export class GameSession {
  readonly map: GameMapData;
  readonly pathfinder: AStarPathfinder;
  readonly buildings: BuildingEntity[];
  readonly units: UnitEntity[] = [];
  readonly economies: Record<OwnerId, PlayerEconomy>;
  readonly feedbacks: TargetFeedback[] = [];
  readonly floatingTexts: FloatingText[] = [];
  private readonly botAi = new SkirmishBotAI();
  private readonly notify: ToastNotifier;

  selectedBuildingId: number | null = null;
  placementType: BuildingTypeId | null = null;
  placementTile: TileCoord | null = null;
  private simTimeSec = 0;

  constructor(notify: ToastNotifier) {
    this.notify = notify;
    this.map = generateGameMap();
    this.pathfinder = new AStarPathfinder(this.map);
    this.buildings = createInitialHqBuildings(this.map);
    this.economies = {
      player: createPlayerEconomy('player'),
      opponent: createPlayerEconomy('opponent')
    };
    recalculateEconomyStats(this.economies.player, this.buildings);
    recalculateEconomyStats(this.economies.opponent, this.buildings);
  }

  getSelectedUnits(): UnitEntity[] {
    return this.units.filter((u) => u.selected);
  }

  getSelectedBuilding(): BuildingEntity | null {
    return this.selectedBuildingId !== null
      ? this.buildings.find((b) => b.id === this.selectedBuildingId && b.owner === 'player') ?? null
      : null;
  }

  isProductionBuildingSelected(): boolean {
    const b = this.getSelectedBuilding();
    return b !== null && b.status === 'completed' && getProducibleUnitsForBuilding(b.type).length > 0;
  }

  clearUnitSelection(): void {
    for (const u of this.units) u.selected = false;
  }

  cancelPlacement(): void {
    this.placementType = null;
    this.placementTile = null;
  }

  deselectAll(): void {
    if (this.placementType !== null) {
      this.cancelPlacement();
      return;
    }
    this.clearUnitSelection();
    this.selectedBuildingId = null;
  }

  selectSingleUnit(target: UnitEntity): void {
    this.selectedBuildingId = null;
    for (const u of this.units) u.selected = u.id === target.id;
  }

  selectBuilding(building: BuildingEntity): void {
    this.clearUnitSelection();
    this.selectedBuildingId = building.id;
  }

  selectAllVisibleOfType(
    type: UnitTypeId,
    isVisible: (wx: number, wy: number) => boolean
  ): void {
    this.selectedBuildingId = null;
    let count = 0;
    for (const u of this.units) {
      const def = getUnitDefinition(u.type);
      const match = u.owner === 'player' && def.controllable && u.type === type && isVisible(u.x, u.y);
      u.selected = match;
      if (match) count++;
    }
    if (count > 0) {
      this.notify(`${count}× ${UNIT_DISPLAY_NAMES[type]} im Sichtfeld ausgewählt`, 'info');
    }
  }

  snapWorldToPlacementTile(worldPos: Vec2, type: BuildingTypeId): TileCoord {
    const [w, h] = getBuildingDefinition(type).size;
    const rawX = Math.floor(worldPos.x / this.map.tileSize - (w - 1) * 0.5);
    const rawY = Math.floor(worldPos.y / this.map.tileSize - (h - 1) * 0.5);
    return {
      tx: Math.max(0, Math.min(this.map.cols - w, rawX)),
      ty: Math.max(0, Math.min(this.map.rows - h, rawY))
    };
  }

  startPlacement(type: BuildingTypeId, cameraWorldCenter: Vec2): void {
    if (this.placementType === type) {
      this.cancelPlacement();
      return;
    }
    this.clearUnitSelection();
    this.selectedBuildingId = null;
    this.placementType = type;
    this.placementTile = this.snapWorldToPlacementTile(cameraWorldCenter, type);
  }

  setPlacementFromWorldTap(worldPos: Vec2): void {
    if (!this.placementType) return;
    this.placementTile = this.snapWorldToPlacementTile(worldPos, this.placementType);
  }

  confirmPlacement(): void {
    if (!this.placementType || !this.placementTile) return;
    const type = this.placementType;
    const result = placeBuilding(
      'player',
      type,
      this.placementTile,
      this.map,
      this.buildings,
      this.units,
      this.economies.player
    );
    if (!result.building) {
      this.notify(result.reason, 'danger');
      return;
    }
    this.notify(`Bau gestartet: ${BUILDING_DISPLAY_NAMES[type]}`, 'info');
    this.cancelPlacement();
    this.selectBuilding(result.building);
  }

  getPlacementPreview(): PlacementPreviewState | null {
    if (!this.placementType || !this.placementTile) return null;
    return {
      buildingType: this.placementType,
      topLeft: this.placementTile,
      validation: validateBuildingPlacement(
        'player',
        this.placementType,
        this.placementTile,
        this.map,
        this.buildings,
        this.units,
        this.economies.player,
        true
      )
    };
  }

  setRallyPoint(worldPos: Vec2, nowMs: number): void {
    const selected = this.getSelectedBuilding();
    if (!selected || selected.status !== 'completed') return;
    const tile = this.pathfinder.worldToTile(worldPos.x, worldPos.y);

    if (selected.type !== 'airfield' && !this.pathfinder.isTilePassable(tile.tx, tile.ty)) {
      this.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 650, kind: 'blocked' });
      this.notify('Sammelpunkt blockiert (Berg / Gebäude)', 'danger');
      return;
    }

    selected.rallyPoint = { x: worldPos.x, y: worldPos.y };
    this.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 550, kind: 'valid' });
    this.notify(`Sammelpunkt für ${BUILDING_DISPLAY_NAMES[selected.type]} gesetzt`, 'info');
  }

  issueMove(worldPos: Vec2, nowMs: number): void {
    const selected = this.getSelectedUnits();
    if (selected.length === 0) return;
    const result = issueMoveOrder(selected, worldPos, this.map, this.pathfinder);

    if (result.blockedGroundCount > 0 && result.movedCount === 0) {
      this.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 650, kind: 'blocked' });
      this.notify('Blockiertes Feld (Berg / Gebäude) – Bodentruppen bleiben stehen', 'danger');
      return;
    }
    if (result.movedCount > 0) {
      this.feedbacks.push({ x: worldPos.x, y: worldPos.y, createdAt: nowMs, durationMs: 550, kind: 'valid' });
    }
    if (result.blockedGroundCount > 0) {
      this.notify('Lufteinheiten fliegen zum Ziel – Bodentruppen können Feld nicht betreten', 'danger');
    }
  }

  enqueueUnit(buildingId: number, unitType: UnitTypeId): void {
    const b = this.buildings.find((item) => item.id === buildingId && item.owner === 'player');
    if (!b) return;
    const res = enqueueUnitProduction(b, unitType, this.economies.player);
    if (!res.ok) this.notify(res.reason, 'danger');
  }

  cancelQueue(buildingId: number, queueIndex: number): void {
    const b = this.buildings.find((item) => item.id === buildingId && item.owner === 'player');
    if (b && cancelQueuedUnit(b, queueIndex, this.economies.player)) {
      this.notify('Produktion abgebrochen (100 % Metall erstattet)', 'info');
    }
  }

  toggleHarvesterRespawn(buildingId: number): void {
    const b = this.buildings.find((item) => item.id === buildingId && item.owner === 'player');
    if (!b || b.type !== 'metal_refinery') return;
    b.autoRespawnEnabled = !b.autoRespawnEnabled;
    this.notify(
      b.autoRespawnEnabled
        ? 'Sammler Auto-Respawn aktiviert (100 Metall)'
        : 'Sammler Auto-Respawn pausiert',
      'info'
    );
  }

  toggleSellBuilding(buildingId: number): void {
    const b = this.buildings.find((item) => item.id === buildingId && item.owner === 'player');
    if (!b) return;
    const state = startOrCancelSellBuilding(b);
    if (state === 'started') {
      this.notify('Abriss gestartet (3 s zum Abbrechen · +50 % Metall)', 'info');
    } else if (state === 'cancelled') {
      this.notify('Gebäude-Abriss abgebrochen', 'info');
    }
  }

  step(dtSec: number, nowMs: number): void {
    this.simTimeSec += dtSec;

    updateEconomy(this.economies.player, dtSec, this.simTimeSec);
    updateEconomy(this.economies.opponent, dtSec, this.simTimeSec);

    updateBuildings(dtSec, this.map, this.buildings, this.units, this.economies, this.pathfinder, {
      onBuildingCompleted: (b) => {
        if (b.type === 'metal_refinery') {
          spawnHarvesterForRefinery(b, this.map, this.units);
        }
        if (b.owner === 'player') {
          this.notify(`Fertiggestellt: ${BUILDING_DISPLAY_NAMES[b.type]}`, 'info');
        }
      },
      onBuildingSold: (b, refund) => {
        if (this.selectedBuildingId === b.id) this.selectedBuildingId = null;
        if (b.owner === 'player') {
          this.notify(`${BUILDING_DISPLAY_NAMES[b.type]} abgerissen (+${refund} Metall)`, 'info');
        }
      }
    });

    updateHarvesters(
      dtSec,
      this.simTimeSec,
      this.map,
      this.buildings,
      this.units,
      this.economies,
      this.pathfinder,
      (refinery, amount, owner) => {
        const rx = (refinery.footprint.minX + refinery.footprint.maxX + 1) * 0.5 * this.map.tileSize;
        const ry = refinery.footprint.minY * this.map.tileSize - 6;
        this.floatingTexts.push({
          x: rx,
          y: ry,
          text: `+${amount} M`,
          color: owner === 'player' ? '#FDE68A' : '#FCA5A5',
          createdAt: nowMs,
          durationMs: 1400
        });
      }
    );

    this.botAi.update(
      dtSec,
      this.simTimeSec,
      this.map,
      this.buildings,
      this.units,
      this.economies.opponent,
      this.pathfinder
    );

    this.pathfinder.processFrameBudget();
    updateUnits(this.units, dtSec, this.map.tileSize);

    for (let i = this.feedbacks.length - 1; i >= 0; i--) {
      if (nowMs - this.feedbacks[i].createdAt > this.feedbacks[i].durationMs) {
        this.feedbacks.splice(i, 1);
      }
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      if (nowMs - this.floatingTexts[i].createdAt > this.floatingTexts[i].durationMs) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }
}
