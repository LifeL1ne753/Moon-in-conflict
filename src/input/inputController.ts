import type { Camera2D } from '../camera/camera';
import { getUnitDefinition, type UnitTypeId } from '../config';
import type { UnitEntity, Vec2 } from '../types/game';

/** Verbindliche Schwellwerte aus docs/04 Abschnitt 1 */
const TAP_MAX_MOVE_PX = 10;
const TAP_MAX_DURATION_MS = 300;
const DOUBLE_TAP_WINDOW_MS = 380;
const TOUCH_HITBOX_BONUS_PX = 16;

export interface InputCallbacks {
  getUnits: () => UnitEntity[];
  onSingleSelect: (unit: UnitEntity) => void;
  onSelectVisibleType: (type: UnitTypeId) => void;
  onMoveCommand: (worldPos: Vec2) => void;
  onDeselect: () => void;
}

interface ActivePointer {
  id: number;
  x: number;
  y: number;
}

/**
 * Mobile-First & PC Eingabe-Controller gemäß docs/04:
 * - Halten & Ziehen (Finger oder linke Maustaste) verschiebt IMMER die Karte (auch bei Auswahl).
 * - Auswahl / Bewegungsbefehl NUR bei kurzem Tippen/Klicken (< 10 px Bewegung UND < 300 ms).
 * - Zwei-Finger-Pinch & Mausrad zoomen stufenlos.
 * - Doppeltipp (< 380 ms) auf Einheit wählt alle sichtbaren Einheiten desselben Typs.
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
    // Bei Maus nur linke Taste für Pan / Kurz-Klick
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

    // 1 Finger / Linke Maustaste: Karte IMMER verschieben!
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
      // Nach Pinch verbleibenden Finger sauber als neuen Pan-Anker setzen (kein Tap)
      const remaining = Array.from(this.pointers.values())[0];
      this.gesturePointerId = remaining.id;
      this.gestureUsedPinch = true;
      return;
    }

    if (this.pointers.size === 0) {
      this.gesturePointerId = null;
      // Strikte Kurz-Tipp-Regel: < 10 px Bewegung UND < 300 ms Dauer!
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
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    this.camera.zoomAtScreenPoint(factor, sx, sy);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      this.callbacks.onDeselect();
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
      const factor = dist / this.lastPinchDist;
      this.camera.zoomAtScreenPoint(factor, midX, midY);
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
    const hitUnit = this.findHitUnit(worldPos);

    if (hitUnit) {
      const now = performance.now();
      const isDoubleTap =
        this.lastTapUnitType === hitUnit.type && now - this.lastTapTime < DOUBLE_TAP_WINDOW_MS;

      this.lastTapTime = now;
      this.lastTapUnitType = hitUnit.type;

      if (isDoubleTap) {
        this.callbacks.onSelectVisibleType(hitUnit.type);
      } else {
        this.callbacks.onSingleSelect(hitUnit);
      }
      return;
    }

    // Kein Einheitentreffer -> NICHT abwählen! Falls Einheiten ausgewählt sind, Bewegungsbefehl auslösen.
    this.lastTapUnitType = null;
    const hasSelection = this.callbacks.getUnits().some((u) => u.selected);
    if (hasSelection) {
      this.callbacks.onMoveCommand(worldPos);
    }
  }

  private findHitUnit(worldPos: Vec2): UnitEntity | null {
    const units = this.callbacks.getUnits();
    // Großzügige, zoom-skalierte Touch-Hitbox (+16 px gemäß docs/04 Abschnitt 1)
    const bonusWorld = TOUCH_HITBOX_BONUS_PX / this.camera.zoom;

    let closest: UnitEntity | null = null;
    let closestDist = Infinity;

    for (const unit of units) {
      if (unit.owner !== 'player') continue;
      const def = getUnitDefinition(unit.type);
      if (!def.controllable) continue;

      const baseRadius = getUnitVisualRadius(unit.type);
      const hitRadius = baseRadius + bonusWorld;
      const dist = Math.hypot(unit.x - worldPos.x, unit.y - worldPos.y);
      if (dist <= hitRadius && dist < closestDist) {
        closest = unit;
        closestDist = dist;
      }
    }

    return closest;
  }
}

export function getUnitVisualRadius(type: UnitTypeId): number {
  switch (type) {
    case 'battle_tank':
      return 22;
    case 'gunship':
      return 21;
    case 'recon_buggy':
      return 18;
    case 'storm_infantry':
    case 'rocket_squad':
      return 16;
    default:
      return 18;
  }
}
