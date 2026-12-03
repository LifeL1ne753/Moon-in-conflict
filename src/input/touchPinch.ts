import type { Camera2D } from '../camera/camera';

export interface ActivePointer {
  id: number;
  x: number;
  y: number;
}

/**
 * Verwaltet Zwei-Finger-Pinch-Zoom & -Panning für Touch-Geräte.
 */
export class PinchZoomTracker {
  private lastDist = 0;
  private lastMidX = 0;
  private lastMidY = 0;

  sync(pointers: Map<number, ActivePointer>): void {
    const [p1, p2] = Array.from(pointers.values());
    if (!p1 || !p2) return;
    this.lastDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    this.lastMidX = (p1.x + p2.x) * 0.5;
    this.lastMidY = (p1.y + p2.y) * 0.5;
  }

  applyMove(pointers: Map<number, ActivePointer>, camera: Camera2D): void {
    const [p1, p2] = Array.from(pointers.values());
    if (!p1 || !p2) return;
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const midX = (p1.x + p2.x) * 0.5;
    const midY = (p1.y + p2.y) * 0.5;

    if (this.lastDist > 4 && dist > 4) {
      camera.zoomAtScreenPoint(dist / this.lastDist, midX, midY);
    }
    const panDx = midX - this.lastMidX;
    const panDy = midY - this.lastMidY;
    if (panDx !== 0 || panDy !== 0) {
      camera.panByScreenDelta(panDx, panDy);
    }

    this.lastDist = dist;
    this.lastMidX = midX;
    this.lastMidY = midY;
  }
}
