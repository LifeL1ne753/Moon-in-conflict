import type { Camera2D } from '../camera/camera';
import { getUnitDefinition, type UnitTypeId } from '../config';
import type { BuildingEntity, UnitEntity, Vec2 } from '../types/game';

/** Verbindliche Schwellwerte aus docs/04 Abschnitt 1 */
const TAP_MAX_MOVE_PX = 10;
const TAP_MAX_DURATION_MS = 300;
const DOUBLE_TAP_WINDOW_MS = 380;
const TOUCH_HITBOX_BONUS_PX = 16;

export interface InputCallbacks {
  getUnits: () => UnitEntity[];
  getBuildings: () => BuildingEntity[];
  getTileSize: () => number;
  isPlacementActive: () => boolean;
  isProductionBuildingSelected: () => boolean;
  onPlacementTap: (worldPos: Vec2) => void;
  onSingleSelectUnit: (unit: UnitEntity) => void;
  onSelectVisibleType: (type: UnitTypeId) => void;
  onSelectBuilding: (building: BuildingEntity) => void;
  onSetRallyPoint: (worldPos: Vec2) => void;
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
 * - Halten & Ziehen (Finger oder linke Maustaste) verschiebt IMMER die Karte (auch im Baumodus / bei Auswahl).
 * - Auswahl / Platzieren / Bewegen / Sammelpunkt NUR bei kurzem Tippen (< 10 px Bewegung UND < 300 ms).
 * - Zwei-Finger-Pinch & Mausrad zoomen stufenlos.
 * - Doppeltipp (< 380 ms) auf steuerbare Einheit wählt alle sichtbaren desselben Typs (ignoriert Erzsammler).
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

    // 1. Im Baumodus: Kurzes Tippen positioniert die Raster-Vorschau (Bestätigung über festen Bauen-Button)
    if (this.callbacks.isPlacementActive()) {
      this.callbacks.onPlacementTap(worldPos);
      return;
    }

    // 2. Eigene Einheiten prüfen (inkl. Info-Antippen auf Erzsammler; Doppeltipp nur für steuerbare Einheiten)
    const hitUnit = this.findHitUnit(worldPos);
    if (hitUnit) {
      const def = getUnitDefinition(hitUnit.type);
      const now = performance.now();
      const isDoubleTap =
        def.controllable &&
        this.lastTapUnitType === hitUnit.type &&
        now - this.lastTapTime < DOUBLE_TAP_WINDOW_MS;

      this.lastTapTime = now;
      this.lastTapUnitType = def.controllable ? hitUnit.type : null;

      if (isDoubleTap) {
        this.callbacks.onSelectVisibleType(hitUnit.type);
      } else {
        this.callbacks.onSingleSelectUnit(hitUnit);
      }
      return;
    }

    // 3. Eigene Gebäude prüfen (Auswahl für Produktion, Raffinerie-Toggle, Abriss)
    const hitBuilding = this.findHitBuilding(worldPos);
    if (hitBuilding) {
      this.lastTapUnitType = null;
      this.callbacks.onSelectBuilding(hitBuilding);
      return;
    }

    // 4. Freies Feld: Sammelpunkt für Produktionsgebäude ODER Bewegungsbefehl für ausgewählte Einheiten
    this.lastTapUnitType = null;
    if (this.callbacks.isProductionBuildingSelected()) {
      this.callbacks.onSetRallyPoint(worldPos);
      return;
    }

    const hasControllableSelection = this.callbacks
      .getUnits()
      .some((u) => u.selected && getUnitDefinition(u.type).controllable);
    if (hasControllableSelection) {
      this.callbacks.onMoveCommand(worldPos);
    }
  }

  private findHitUnit(worldPos: Vec2): UnitEntity | null {
    const units = this.callbacks.getUnits();
    const bonusWorld = TOUCH_HITBOX_BONUS_PX / this.camera.zoom;

    let closest: UnitEntity | null = null;
    let closestDist = Infinity;

    for (const unit of units) {
      if (unit.owner !== 'player') continue;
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

  private findHitBuilding(worldPos: Vec2): BuildingEntity | null {
    const ts = this.callbacks.getTileSize();
    const pad = 6 / this.camera.zoom;
    const buildings = this.callbacks.getBuildings();

    for (const b of buildings) {
      if (b.owner !== 'player') continue;
      const x0 = b.footprint.minX * ts - pad;
      const y0 = b.footprint.minY * ts - pad;
      const x1 = (b.footprint.maxX + 1) * ts + pad;
      const y1 = (b.footprint.maxY + 1) * ts + pad;
      if (worldPos.x >= x0 && worldPos.x <= x1 && worldPos.y >= y0 && worldPos.y <= y1) {
        return b;
      }
    }
    return null;
  }
}

export function getUnitVisualRadius(type: UnitTypeId): number {
  switch (type) {
    case 'battle_tank':
      return 22;
    case 'gunship':
    case 'tactical_dropship':
      return 21;
    case 'flak_tank':
    case 'interceptor':
    case 'ore_harvester':
      return 19;
    case 'recon_buggy':
      return 18;
    case 'storm_infantry':
    case 'rocket_squad':
      return 16;
    default:
      return 18;
  }
}
