import type { Camera2D } from '../camera/camera';
import type { Vec2 } from '../types/game';
import {
  findUnitsInSelectionOverlay,
  type SelectionOverlayState
} from './lassoGeometry';
import { dispatchShortTap, type TapMemory } from './tapDispatcher';
import type { InputCallbacks } from './inputController';

const TAP_MAX_MOVE_PX = 10;
const TAP_MAX_DURATION_MS = 300;

type MouseLeftMode = 'none' | 'pending' | 'pan' | 'select';

/**
 * Kapselt die PC-Maussteuerung:
 * - Linke Maustaste gedrückt halten & ziehen (>= 10 px, ohne Shift): Karte verschieben
 * - Shift + linke Maustaste gedrückt halten & ziehen (>= 10 px): Auswahlwerkzeug in Teamfarbe
 *   (bleibt bis zum Loslassen der Maustaste aktiv, auch wenn Shift vorher losgelassen wird)
 * - Kurzer Linksklick (< 10 px & < 300 ms): Einzelauswahl, Bewegung & Angriff
 * - Rechte / mittlere Maustaste: zusätzliches Karten-Verschieben
 */
export class MouseInputHandler {
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: Camera2D;
  private readonly callbacks: InputCallbacks;
  private readonly tapMemory: TapMemory;

  private panPointerId: number | null = null;
  private panLastX = 0;
  private panLastY = 0;

  private leftPointerId: number | null = null;
  private leftMode: MouseLeftMode = 'none';
  private shiftAtDown = false;
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private lastY = 0;
  private startTime = 0;
  private maxMove = 0;
  private boxStartWorld: Vec2 | null = null;
  private boxEndWorld: Vec2 | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    camera: Camera2D,
    callbacks: InputCallbacks,
    tapMemory: TapMemory
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.callbacks = callbacks;
    this.tapMemory = tapMemory;
  }

  getSelectionOverlay(): SelectionOverlayState | null {
    if (this.leftMode === 'select' && this.boxStartWorld && this.boxEndWorld) {
      return { kind: 'box', startWorld: this.boxStartWorld, endWorld: this.boxEndWorld };
    }
    return null;
  }

  reset(): void {
    this.panPointerId = null;
    this.resetLeft();
  }

  handlePointerDown(e: PointerEvent, sx: number, sy: number): void {
    if (e.button === 2 || e.button === 1) {
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.panPointerId = e.pointerId;
      this.panLastX = sx;
      this.panLastY = sy;
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    if (e.button === 0) {
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.leftPointerId = e.pointerId;
      this.leftMode = 'pending';
      this.shiftAtDown = e.shiftKey;
      this.startX = sx;
      this.startY = sy;
      this.lastX = sx;
      this.lastY = sy;
      this.startTime = performance.now();
      this.maxMove = 0;
      const worldPos = this.camera.screenToWorld(sx, sy);
      this.boxStartWorld = worldPos;
      this.boxEndWorld = worldPos;
    }
  }

  handlePointerMove(e: PointerEvent, sx: number, sy: number): boolean {
    if (e.pointerId === this.panPointerId) {
      const dx = sx - this.panLastX;
      const dy = sy - this.panLastY;
      this.panLastX = sx;
      this.panLastY = sy;
      if (dx !== 0 || dy !== 0) this.camera.panByScreenDelta(dx, dy);
      return true;
    }

    if (e.pointerId !== this.leftPointerId) return false;

    const dist = Math.hypot(sx - this.startX, sy - this.startY);
    if (dist > this.maxMove) this.maxMove = dist;

    if (this.leftMode === 'pending') {
      if (dist >= TAP_MAX_MOVE_PX) {
        if (
          (this.shiftAtDown || e.shiftKey) &&
          !this.callbacks.isPlacementActive() &&
          !this.callbacks.isArtilleryTargetModeActive?.()
        ) {
          this.leftMode = 'select';
          this.canvas.style.cursor = 'crosshair';
          this.boxEndWorld = this.camera.screenToWorld(sx, sy);
        } else {
          this.leftMode = 'pan';
          this.canvas.style.cursor = 'grabbing';
          this.camera.panByScreenDelta(sx - this.startX, sy - this.startY);
        }
      }
      this.lastX = sx;
      this.lastY = sy;
      return true;
    }

    if (this.leftMode === 'select') {
      this.boxEndWorld = this.camera.screenToWorld(sx, sy);
      return true;
    }

    if (this.leftMode === 'pan') {
      const dx = sx - this.lastX;
      const dy = sy - this.lastY;
      this.lastX = sx;
      this.lastY = sy;
      if (dx !== 0 || dy !== 0) this.camera.panByScreenDelta(dx, dy);
    }
    return true;
  }

  handlePointerUp(e: PointerEvent, sx: number, sy: number): boolean {
    if (e.pointerId === this.panPointerId) {
      this.panPointerId = null;
      this.canvas.style.cursor = '';
      return true;
    }

    if (e.pointerId !== this.leftPointerId) return false;

    const mode = this.leftMode;
    const startWorld = this.boxStartWorld;
    const totalMaxMove = Math.max(this.maxMove, Math.hypot(sx - this.startX, sy - this.startY));
    const elapsedMs = performance.now() - this.startTime;
    this.resetLeft();

    if (mode === 'select' && startWorld) {
      const matched = findUnitsInSelectionOverlay(this.callbacks.getUnits(), {
        kind: 'box',
        startWorld,
        endWorld: this.camera.screenToWorld(sx, sy)
      });
      this.tapMemory.lastTapUnitType = null;
      this.callbacks.onSelectUnits(matched);
      return true;
    }

    if (mode === 'pan') return true;

    if (totalMaxMove < TAP_MAX_MOVE_PX && elapsedMs < TAP_MAX_DURATION_MS) {
      dispatchShortTap(sx, sy, this.camera, this.callbacks, this.tapMemory);
    }
    return true;
  }

  handlePointerCancel(e: PointerEvent): boolean {
    if (e.pointerId === this.panPointerId) {
      this.panPointerId = null;
      this.canvas.style.cursor = '';
      return true;
    }
    if (e.pointerId === this.leftPointerId) {
      this.resetLeft();
      return true;
    }
    return false;
  }

  private resetLeft(): void {
    this.leftPointerId = null;
    this.leftMode = 'none';
    this.shiftAtDown = false;
    this.boxStartWorld = null;
    this.boxEndWorld = null;
    this.canvas.style.cursor = '';
  }
}
