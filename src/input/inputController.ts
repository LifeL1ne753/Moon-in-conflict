import type { Camera2D } from '../camera/camera';
import type { UnitTypeId } from '../config';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  UnitEntity,
  Vec2
} from '../types/game';
import {
  findUnitsInSelectionOverlay,
  type SelectionOverlayState
} from './lassoGeometry';
import { MouseInputHandler } from './mouseHandler';
import { dispatchShortTap, type TapMemory } from './tapDispatcher';
import { PinchZoomTracker, type ActivePointer } from './touchPinch';

export { getUnitVisualRadius } from './hitTesting';
export type { SelectionOverlayState } from './lassoGeometry';

/** Verbindliche Schwellwerte aus docs/04 Abschnitt 1 */
const TAP_MAX_MOVE_PX = 10;
const TAP_MAX_DURATION_MS = 300;
const LASSO_MIN_STEP_PX = 8;

export interface InputCallbacks {
  getMap: () => GameMapData;
  getUnits: () => UnitEntity[];
  getBuildings: () => BuildingEntity[];
  getPlayerFog: () => FogOfWarState;
  isEnemyMoonHqRevealed: () => boolean;
  isPlacementActive: () => boolean;
  isUnloadModeActive: () => boolean;
  isArtilleryTargetModeActive?: () => boolean;
  isProductionBuildingSelected: () => boolean;
  onPlacementTap: (worldPos: Vec2) => void;
  onArtilleryTargetTap?: (worldPos: Vec2) => void;
  onToggleWallBend?: () => void;
  onConfirmPlacement?: () => void;
  onSingleSelectUnit: (unit: UnitEntity) => void;
  onSelectUnits: (units: UnitEntity[]) => void;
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

/**
 * Mobile-First & PC Eingabe-Controller:
 * - Touch: Halten & Ziehen verschiebt IMMER die Karte; gedrückter „Lasso“-Button erlaubt
 *   freies Einkreisen mit einem zweiten Finger.
 * - PC/Maus (via MouseInputHandler): Linke Maustaste ziehen verschiebt die Karte,
 *   Shift + Linksklick ziehen öffnet das Auswahlwerkzeug in Teamfarbe, kurzes Klicken befiehlt.
 */
export class InputController {
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: Camera2D;
  private readonly callbacks: InputCallbacks;

  private readonly pointers = new Map<number, ActivePointer>();
  private readonly keysDown = new Set<string>();
  private readonly tapMemory: TapMemory = { lastTapTime: 0, lastTapUnitType: null };
  private readonly pinch = new PinchZoomTracker();
  private readonly mouse: MouseInputHandler;

  private gesturePointerId: number | null = null;
  private gestureStartX = 0;
  private gestureStartY = 0;
  private gestureStartTime = 0;
  private gestureMaxMove = 0;
  private gestureUsedPinch = false;

  private touchLassoHeld = false;
  private lassoPointerId: number | null = null;
  private lassoPointsWorld: Vec2[] = [];
  private lastLassoScreenX = 0;
  private lastLassoScreenY = 0;

  constructor(canvas: HTMLCanvasElement, camera: Camera2D, callbacks: InputCallbacks) {
    this.canvas = canvas;
    this.camera = camera;
    this.callbacks = callbacks;
    this.mouse = new MouseInputHandler(canvas, camera, callbacks, this.tapMemory);
    this.attachEvents();
  }

  /** Aktiviert/Deaktiviert den Touch-Lasso-Modus solange der HUD-Button „Lasso“ gedrückt wird. */
  setTouchLassoHeld(held: boolean): void {
    if (held === this.touchLassoHeld) return;
    if (held) {
      this.touchLassoHeld = true;
      this.pointers.clear();
      this.gesturePointerId = null;
      this.gestureUsedPinch = false;
      return;
    }
    if (this.lassoPointerId !== null) this.finalizeTouchLasso();
    this.touchLassoHeld = false;
  }

  getSelectionOverlay(): SelectionOverlayState | null {
    if (this.lassoPointerId !== null && this.lassoPointsWorld.length >= 2) {
      return { kind: 'lasso', pointsWorld: this.lassoPointsWorld };
    }
    return this.mouse.getSelectionOverlay();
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
    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.mouse.reset();
      this.setTouchLassoHeld(false);
    });
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (this.touchLassoHeld) {
      e.preventDefault();
      if (this.lassoPointerId === null) {
        this.canvas.setPointerCapture(e.pointerId);
        this.lassoPointerId = e.pointerId;
        this.lassoPointsWorld = [this.camera.screenToWorld(sx, sy)];
        this.lastLassoScreenX = sx;
        this.lastLassoScreenY = sy;
      }
      return;
    }

    if (e.pointerType === 'mouse') {
      this.mouse.handlePointerDown(e, sx, sy);
      return;
    }

    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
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
      this.pinch.sync(this.pointers);
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.pointerId === this.lassoPointerId) {
      if (Math.hypot(sx - this.lastLassoScreenX, sy - this.lastLassoScreenY) >= LASSO_MIN_STEP_PX) {
        this.lassoPointsWorld.push(this.camera.screenToWorld(sx, sy));
        this.lastLassoScreenX = sx;
        this.lastLassoScreenY = sy;
      }
      return;
    }

    if (this.mouse.handlePointerMove(e, sx, sy)) return;

    if (this.touchLassoHeld) return;
    const existing = this.pointers.get(e.pointerId);
    if (!existing) return;

    const dx = sx - existing.x;
    const dy = sy - existing.y;
    existing.x = sx;
    existing.y = sy;

    if (this.pointers.size >= 2) {
      this.pinch.applyMove(this.pointers, this.camera);
      return;
    }

    if (this.gesturePointerId === e.pointerId) {
      const distFromStart = Math.hypot(sx - this.gestureStartX, sy - this.gestureStartY);
      if (distFromStart > this.gestureMaxMove) this.gestureMaxMove = distFromStart;
      if (dx !== 0 || dy !== 0) this.camera.panByScreenDelta(dx, dy);
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.pointerId === this.lassoPointerId) {
      this.lassoPointsWorld.push(this.camera.screenToWorld(sx, sy));
      this.finalizeTouchLasso();
      return;
    }

    if (this.mouse.handlePointerUp(e, sx, sy)) return;

    if (!this.pointers.has(e.pointerId)) return;
    const isGesturePointer = this.gesturePointerId === e.pointerId;
    const totalMaxMove = Math.max(
      this.gestureMaxMove,
      Math.hypot(sx - this.gestureStartX, sy - this.gestureStartY)
    );
    const elapsedMs = performance.now() - this.gestureStartTime;

    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 1) {
      this.gesturePointerId = Array.from(this.pointers.values())[0].id;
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
        dispatchShortTap(sx, sy, this.camera, this.callbacks, this.tapMemory);
      }
    }
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerId === this.lassoPointerId) {
      this.lassoPointerId = null;
      this.lassoPointsWorld = [];
      return;
    }
    if (this.mouse.handlePointerCancel(e)) return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) {
      this.gesturePointerId = null;
      this.gestureUsedPinch = false;
    }
  };

  private finalizeTouchLasso(): void {
    const pts = this.lassoPointsWorld;
    this.lassoPointerId = null;
    this.lassoPointsWorld = [];
    if (pts.length < 3) return;
    const matched = findUnitsInSelectionOverlay(this.callbacks.getUnits(), {
      kind: 'lasso',
      pointsWorld: pts
    });
    this.tapMemory.lastTapUnitType = null;
    this.callbacks.onSelectUnits(matched);
  }

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    this.camera.zoomAtScreenPoint(factor, e.clientX - rect.left, e.clientY - rect.top);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }
    if (this.callbacks.isInputBlocked?.()) return;
    if (e.code === 'Escape') { this.callbacks.onDeselect(); return; }
    if (e.code === 'KeyR' && this.callbacks.isPlacementActive()) {
      this.callbacks.onToggleWallBend?.();
      return;
    }
    if (e.code === 'Enter' && this.callbacks.isPlacementActive()) {
      e.preventDefault();
      this.callbacks.onConfirmPlacement?.();
      return;
    }
    if (e.code === 'Tab') { e.preventDefault(); this.callbacks.onTogglePlanet(); return; }
    if (e.key === '+' || e.key === '=') { this.camera.zoomByStep(1); return; }
    if (e.key === '-') { this.camera.zoomByStep(-1); return; }
    this.keysDown.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };
}
