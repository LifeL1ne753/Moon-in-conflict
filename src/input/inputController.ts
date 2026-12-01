import type { Camera2D } from '../camera/camera';
import { getUnitDefinition, type UnitTypeId } from '../config';
import { isTransportUnit } from '../simulation/transport';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  UnitEntity,
  Vec2
} from '../types/game';
import { findHitBuilding, findHitUnit } from './hitTesting';

export { getUnitVisualRadius } from './hitTesting';

/** Verbindliche Schwellwerte aus docs/04 Abschnitt 1 */
const TAP_MAX_MOVE_PX = 10;
const TAP_MAX_DURATION_MS = 300;
const DOUBLE_TAP_WINDOW_MS = 380;

export interface InputCallbacks {
  getMap: () => GameMapData;
  getUnits: () => UnitEntity[];
  getBuildings: () => BuildingEntity[];
  getPlayerFog: () => FogOfWarState;
  isEnemyMoonHqRevealed: () => boolean;
  isPlacementActive: () => boolean;
  isUnloadModeActive: () => boolean;
  isProductionBuildingSelected: () => boolean;
  onPlacementTap: (worldPos: Vec2) => void;
  onSingleSelectUnit: (unit: UnitEntity) => void;
  onSelectVisibleType: (type: UnitTypeId) => void;
  onSelectBuilding: (building: BuildingEntity) => void;
  onSetRallyPoint: (worldPos: Vec2) => void;
  onMoveCommand: (worldPos: Vec2) => void;
  onAttackUnit: (enemy: UnitEntity) => void;
  onAttackBuilding: (enemy: BuildingEntity) => void;
  onBoardTransport: (transport: UnitEntity) => boolean;
  onDeselect: () => void;
  onTogglePlanet: () => void;
  isInputBlocked?: () => boolean;
}

interface ActivePointer {
  id: number;
  x: number;
  y: number;
}

/**
 * Mobile-First & PC Eingabe-Controller gemäß docs/04:
 * - Halten & Ziehen (Finger oder linke Maustaste) verschiebt IMMER die Karte (auch bei Auswahl).
 * - Auswahl / Platzieren / Bewegen / Angreifen / Einsteigen NUR bei kurzem Tippen (< 10 px & < 300 ms).
 */
export class InputController {
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: Camera2D;
  private readonly callbacks: InputCallbacks;

  private readonly pointers = new Map<number, ActivePointer>();
  private readonly keysDown = new Set<string>();

  private gesturePointerId: number | null = null;
  private gestureStartX = 0;
  private gestureStartY = 0;
  private gestureStartTime = 0;
  private gestureMaxMove = 0;
  private gestureUsedPinch = false;

  private lastPinchDist = 0;
  private lastPinchMidX = 0;
  private lastPinchMidY = 0;

  private lastTapTime = 0;
  private lastTapUnitType: UnitTypeId | null = null;

  constructor(canvas: HTMLCanvasElement, camera: Camera2D, callbacks: InputCallbacks) {
    this.canvas = canvas;
    this.camera = camera;
    this.callbacks = callbacks;
    this.attachEvents();
  }

  updateKeyboardPan(dtSec: number): void {
    if (this.keysDown.size === 0) return;
    const speedWorld = (700 / this.camera.zoom) * dtSec;
    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) dx -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) dx += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) dy -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) dy += 1;
    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      this.camera.panByWorldDelta((dx / len) * speedWorld, (dy / len) * speedWorld);
    }
  }

  private attachEvents(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.keysDown.clear());
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);

    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    this.pointers.set(e.pointerId, { id: e.pointerId, x: sx, y: sy });

    if (this.pointers.size === 1) {
      this.gesturePointerId = e.pointerId;
      this.gestureStartX = sx;
      this.gestureStartY = sy;
      this.gestureStartTime = performance.now();
      this.gestureMaxMove = 0;
      this.gestureUsedPinch = false;
    } else if (this.pointers.size === 2) {
      this.gestureUsedPinch = true;
      this.gesturePointerId = null;
      this.syncPinchState();
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const existing = this.pointers.get(e.pointerId);
    if (!existing) return;

    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const dx = sx - existing.x;
    const dy = sy - existing.y;

    existing.x = sx;
    existing.y = sy;

    if (this.pointers.size >= 2) {
      this.handlePinchMove();
      return;
    }

    if (this.gesturePointerId === e.pointerId) {
      const distFromStart = Math.hypot(sx - this.gestureStartX, sy - this.gestureStartY);
      if (distFromStart > this.gestureMaxMove) {
        this.gestureMaxMove = distFromStart;
      }
      if (dx !== 0 || dy !== 0) {
        this.camera.panByScreenDelta(dx, dy);
      }
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const isGesturePointer = this.gesturePointerId === e.pointerId;
    const distFromStart = Math.hypot(sx - this.gestureStartX, sy - this.gestureStartY);
    const totalMaxMove = Math.max(this.gestureMaxMove, distFromStart);
    const elapsedMs = performance.now() - this.gestureStartTime;

    this.pointers.delete(e.pointerId);

    if (this.pointers.size === 1) {
      const remaining = Array.from(this.pointers.values())[0];
      this.gesturePointerId = remaining.id;
      this.gestureUsedPinch = true;
      return;
    }

    if (this.pointers.size === 0) {
      this.gesturePointerId = null;
      if (
        isGesturePointer &&
        !this.gestureUsedPinch &&
        totalMaxMove < TAP_MAX_MOVE_PX &&
        elapsedMs < TAP_MAX_DURATION_MS
      ) {
        this.handleShortTap(sx, sy);
      }
    }
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) {
      this.gesturePointerId = null;
      this.gestureUsedPinch = false;
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    this.camera.zoomAtScreenPoint(factor, e.clientX - rect.left, e.clientY - rect.top);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    ) {
      return;
    }
    if (this.callbacks.isInputBlocked?.()) return;
    if (e.code === 'Escape') {
      this.callbacks.onDeselect();
      return;
    }
    if (e.code === 'Tab') {
      e.preventDefault();
      this.callbacks.onTogglePlanet();
      return;
    }
    if (e.key === '+' || e.key === '=') {
      this.camera.zoomByStep(1);
      return;
    }
    if (e.key === '-') {
      this.camera.zoomByStep(-1);
      return;
    }
    this.keysDown.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private syncPinchState(): void {
    const [p1, p2] = Array.from(this.pointers.values());
    if (!p1 || !p2) return;
    this.lastPinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    this.lastPinchMidX = (p1.x + p2.x) * 0.5;
    this.lastPinchMidY = (p1.y + p2.y) * 0.5;
  }

  private handlePinchMove(): void {
    const [p1, p2] = Array.from(this.pointers.values());
    if (!p1 || !p2) return;

    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const midX = (p1.x + p2.x) * 0.5;
    const midY = (p1.y + p2.y) * 0.5;

    if (this.lastPinchDist > 4 && dist > 4) {
      this.camera.zoomAtScreenPoint(dist / this.lastPinchDist, midX, midY);
    }

    const panDx = midX - this.lastPinchMidX;
    const panDy = midY - this.lastPinchMidY;
    if (panDx !== 0 || panDy !== 0) {
      this.camera.panByScreenDelta(panDx, panDy);
    }

    this.lastPinchDist = dist;
    this.lastPinchMidX = midX;
    this.lastPinchMidY = midY;
  }

  private handleShortTap(screenX: number, screenY: number): void {
    const worldPos = this.camera.screenToWorld(screenX, screenY);

    if (this.callbacks.isPlacementActive()) {
      this.callbacks.onPlacementTap(worldPos);
      return;
    }

    if (this.callbacks.isUnloadModeActive()) {
      this.callbacks.onMoveCommand(worldPos);
      return;
    }

    const map = this.callbacks.getMap();
    const units = this.callbacks.getUnits();
    const buildings = this.callbacks.getBuildings();
    const fog = this.callbacks.getPlayerFog();
    const revealMoonHq = this.callbacks.isEnemyMoonHqRevealed();
    const selectedControllable = units.filter(
      (u) => u.selected && getUnitDefinition(u.type).controllable
    );

    if (selectedControllable.length > 0) {
      const enemyUnit = findHitUnit(worldPos, 'opponent', units, map, fog, this.camera.zoom);
      if (enemyUnit) {
        this.lastTapUnitType = null;
        this.callbacks.onAttackUnit(enemyUnit);
        return;
      }
      const enemyBuilding = findHitBuilding(
        worldPos,
        'opponent',
        buildings,
        map,
        fog,
        this.camera.zoom,
        revealMoonHq
      );
      if (enemyBuilding) {
        this.lastTapUnitType = null;
        this.callbacks.onAttackBuilding(enemyBuilding);
        return;
      }
    }

    const hitOwnUnit = findHitUnit(worldPos, 'player', units, map, fog, this.camera.zoom);
    if (hitOwnUnit) {
      if (
        isTransportUnit(hitOwnUnit) &&
        selectedControllable.length > 0 &&
        selectedControllable.some(
          (u) => u.id !== hitOwnUnit.id && getUnitDefinition(u.type).domain === 'ground'
        ) &&
        this.callbacks.onBoardTransport(hitOwnUnit)
      ) {
        this.lastTapUnitType = null;
        return;
      }

      const def = getUnitDefinition(hitOwnUnit.type);
      const now = performance.now();
      const isDoubleTap =
        def.controllable &&
        this.lastTapUnitType === hitOwnUnit.type &&
        now - this.lastTapTime < DOUBLE_TAP_WINDOW_MS;

      this.lastTapTime = now;
      this.lastTapUnitType = def.controllable ? hitOwnUnit.type : null;

      if (isDoubleTap) {
        this.callbacks.onSelectVisibleType(hitOwnUnit.type);
      } else {
        this.callbacks.onSingleSelectUnit(hitOwnUnit);
      }
      return;
    }

    const hitOwnBuilding = findHitBuilding(
      worldPos,
      'player',
      buildings,
      map,
      fog,
      this.camera.zoom,
      revealMoonHq
    );
    if (hitOwnBuilding) {
      this.lastTapUnitType = null;
      this.callbacks.onSelectBuilding(hitOwnBuilding);
      return;
    }

    this.lastTapUnitType = null;
    if (this.callbacks.isProductionBuildingSelected()) {
      this.callbacks.onSetRallyPoint(worldPos);
      return;
    }

    if (selectedControllable.length > 0) {
      this.callbacks.onMoveCommand(worldPos);
    }
  }
}
