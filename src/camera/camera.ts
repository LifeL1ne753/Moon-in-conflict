import type { Vec2 } from '../types/game';

export interface WorldRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * 2D-Kamera mit stufenlosem Pan, Zoom-zum-Zeiger, DPR-Deckelung (max. 2),
 * Viewport-Culling-Hilfen und weichen Kamera-Schnellsprüngen.
 */
export class Camera2D {
  /** Mittelpunkt des sichtbaren Bereichs in Weltkoordinaten (px) */
  public x: number;
  public y: number;
  public zoom = 0.85;

  public readonly minZoom = 0.12;
  public readonly maxZoom = 2.2;

  public viewportWidth = 1280;
  public viewportHeight = 720;
  public dpr = 1;

  private worldWidth: number;
  private worldHeight: number;

  private targetJump: Vec2 | null = null;

  constructor(worldWidth: number, worldHeight: number, initialX: number, initialY: number) {
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
    this.x = initialX;
    this.y = initialY;
  }

  setWorldSize(worldWidth: number, worldHeight: number): void {
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;
    this.clampPosition();
  }

  resize(cssWidth: number, cssHeight: number): void {
    this.viewportWidth = Math.max(1, cssWidth);
    this.viewportHeight = Math.max(1, cssHeight);
    // DPR-Begrenzung auf maximal 2 (docs/07 Abschnitt 3.6)
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.clampPosition();
  }

  panByScreenDelta(dxScreen: number, dyScreen: number): void {
    this.targetJump = null;
    this.x -= dxScreen / this.zoom;
    this.y -= dyScreen / this.zoom;
    this.clampPosition();
  }

  panByWorldDelta(dxWorld: number, dyWorld: number): void {
    this.targetJump = null;
    this.x += dxWorld;
    this.y += dyWorld;
    this.clampPosition();
  }

  jumpToWorld(wx: number, wy: number, instant = false): void {
    if (instant) {
      this.targetJump = null;
      this.x = wx;
      this.y = wy;
      this.clampPosition();
    } else {
      this.targetJump = { x: wx, y: wy };
    }
  }

  zoomAtScreenPoint(factor: number, screenX: number, screenY: number): void {
    this.targetJump = null;
    const before = this.screenToWorld(screenX, screenY);
    const nextZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
    if (nextZoom === this.zoom) return;

    this.zoom = nextZoom;
    const after = this.screenToWorld(screenX, screenY);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
    this.clampPosition();
  }

  zoomByStep(direction: 1 | -1): void {
    const factor = direction > 0 ? 1.22 : 1 / 1.22;
    this.zoomAtScreenPoint(factor, this.viewportWidth * 0.5, this.viewportHeight * 0.5);
  }

  update(dtSec: number): void {
    if (!this.targetJump) return;
    const lerp = Math.min(1, dtSec * 10);
    const dx = this.targetJump.x - this.x;
    const dy = this.targetJump.y - this.y;
    if (Math.hypot(dx, dy) < 2) {
      this.x = this.targetJump.x;
      this.y = this.targetJump.y;
      this.targetJump = null;
    } else {
      this.x += dx * lerp;
      this.y += dy * lerp;
    }
    this.clampPosition();
  }

  screenToWorld(sx: number, sy: number): Vec2 {
    return {
      x: (sx - this.viewportWidth * 0.5) / this.zoom + this.x,
      y: (sy - this.viewportHeight * 0.5) / this.zoom + this.y
    };
  }

  worldToScreen(wx: number, wy: number): Vec2 {
    return {
      x: (wx - this.x) * this.zoom + this.viewportWidth * 0.5,
      y: (wy - this.y) * this.zoom + this.viewportHeight * 0.5
    };
  }

  getVisibleWorldBounds(): WorldRect {
    const halfW = (this.viewportWidth * 0.5) / this.zoom;
    const halfH = (this.viewportHeight * 0.5) / this.zoom;
    return {
      left: this.x - halfW,
      top: this.y - halfH,
      right: this.x + halfW,
      bottom: this.y + halfH
    };
  }

  isWorldPointVisible(wx: number, wy: number, paddingPx = 0): boolean {
    const b = this.getVisibleWorldBounds();
    const padWorld = paddingPx / this.zoom;
    return (
      wx >= b.left - padWorld &&
      wx <= b.right + padWorld &&
      wy >= b.top - padWorld &&
      wy <= b.bottom + padWorld
    );
  }

  private clampPosition(): void {
    const halfW = (this.viewportWidth * 0.5) / this.zoom;
    const halfH = (this.viewportHeight * 0.5) / this.zoom;
    const margin = 120;

    if (halfW * 2 >= this.worldWidth + margin * 2) {
      this.x = this.worldWidth * 0.5;
    } else {
      const minX = halfW - margin;
      const maxX = this.worldWidth - halfW + margin;
      this.x = Math.max(minX, Math.min(maxX, this.x));
    }

    if (halfH * 2 >= this.worldHeight + margin * 2) {
      this.y = this.worldHeight * 0.5;
    } else {
      const minY = halfH - margin;
      const maxY = this.worldHeight - halfH + margin;
      this.y = Math.max(minY, Math.min(maxY, this.y));
    }
  }
}
