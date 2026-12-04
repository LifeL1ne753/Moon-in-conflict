import type { Camera2D } from '../camera/camera';
import { getUnitDefinition, type UnitTypeId } from '../config';
import { isTransportUnit } from '../simulation/transport';
import type { InputCallbacks } from './inputController';
import { findHitBuilding, findHitUnit } from './hitTesting';

const DOUBLE_TAP_WINDOW_MS = 380;

export interface TapMemory {
  lastTapTime: number;
  lastTapUnitType: UnitTypeId | null;
}

/**
 * Verarbeitet kurzes Tippen / Linksklicken (< 10 px Bewegung & < 300 ms):
 * Platzierung, Ausladeziel, gezielter Angriff, Transporter-Einstieg, Einzel-/Doppeltipp-Auswahl,
 * Gebäudeauswahl, Sammelpunkt und Bewegungsbefehl.
 */
export function dispatchShortTap(
  screenX: number,
  screenY: number,
  camera: Camera2D,
  callbacks: InputCallbacks,
  memory: TapMemory
): void {
  const worldPos = camera.screenToWorld(screenX, screenY);

  if (callbacks.isPlacementActive()) {
    callbacks.onPlacementTap(worldPos);
    return;
  }

  if (callbacks.isArtilleryTargetModeActive?.()) {
    callbacks.onArtilleryTargetTap?.(worldPos);
    return;
  }

  if (callbacks.isUnloadModeActive()) {
    callbacks.onMoveCommand(worldPos);
    return;
  }

  const map = callbacks.getMap();
  const units = callbacks.getUnits();
  const buildings = callbacks.getBuildings();
  const fog = callbacks.getPlayerFog();
  const revealMoonHq = callbacks.isEnemyMoonHqRevealed();
  const selectedControllable = units.filter(
    (u) => u.selected && getUnitDefinition(u.type).controllable
  );

  if (selectedControllable.length > 0) {
    const enemyUnit = findHitUnit(worldPos, 'opponent', units, map, fog, camera.zoom);
    if (enemyUnit) {
      memory.lastTapUnitType = null;
      callbacks.onAttackUnit(enemyUnit);
      return;
    }
    const enemyBuilding = findHitBuilding(
      worldPos,
      'opponent',
      buildings,
      map,
      fog,
      camera.zoom,
      revealMoonHq
    );
    if (enemyBuilding) {
      memory.lastTapUnitType = null;
      callbacks.onAttackBuilding(enemyBuilding);
      return;
    }
  }

  const hitOwnUnit = findHitUnit(worldPos, 'player', units, map, fog, camera.zoom);
  if (hitOwnUnit) {
    if (
      isTransportUnit(hitOwnUnit) &&
      selectedControllable.length > 0 &&
      selectedControllable.some(
        (u) => u.id !== hitOwnUnit.id && getUnitDefinition(u.type).domain === 'ground'
      ) &&
      callbacks.onBoardTransport(hitOwnUnit)
    ) {
      memory.lastTapUnitType = null;
      return;
    }

    const def = getUnitDefinition(hitOwnUnit.type);
    const now = performance.now();
    const isDoubleTap =
      def.controllable &&
      memory.lastTapUnitType === hitOwnUnit.type &&
      now - memory.lastTapTime < DOUBLE_TAP_WINDOW_MS;

    memory.lastTapTime = now;
    memory.lastTapUnitType = def.controllable ? hitOwnUnit.type : null;

    if (isDoubleTap) {
      callbacks.onSelectVisibleType(hitOwnUnit.type);
    } else {
      callbacks.onSingleSelectUnit(hitOwnUnit);
    }
    return;
  }

  const hitOwnBuilding = findHitBuilding(
    worldPos,
    'player',
    buildings,
    map,
    fog,
    camera.zoom,
    revealMoonHq
  );
  if (hitOwnBuilding) {
    memory.lastTapUnitType = null;
    callbacks.onSelectBuilding(hitOwnBuilding);
    return;
  }

  memory.lastTapUnitType = null;
  if (callbacks.isProductionBuildingSelected()) {
    callbacks.onSetRallyPoint(worldPos);
    return;
  }

  if (selectedControllable.length > 0) {
    callbacks.onMoveCommand(worldPos);
  }
}
