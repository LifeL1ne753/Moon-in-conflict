import type { FogOfWarState, GameMapData } from '../types/game';

/**
 * Mobilfreundlicher Offscreen-Canvas-Renderer für den 3-stufigen Nebel des Krieges:
 * - Synchronisiert ImageData nur bei geänderter `fog.version` (Dirty-Flag in `fogOfWar.ts`).
 * - Nutzt eine 32-Bit-Uint32Array-View (1 Schreibvorgang pro Feld statt 4 Byte-Writes).
 */
export class FogRenderer {
  private readonly offscreen: HTMLCanvasElement;
  private readonly offCtx: CanvasRenderingContext2D;
  private imageData: ImageData | null = null;
  private pixelBuf32: Uint32Array | null = null;
  private lastVersion = -1;
  private lastPlanetKey = '';

  constructor(cols = 200, rows = 150) {
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = cols;
    this.offscreen.height = rows;
    this.offCtx = this.offscreen.getContext('2d')!;
  }

  private ensureSynced(fog: FogOfWarState, planetKey: string): void {
    if (fog.version === this.lastVersion && planetKey === this.lastPlanetKey) {
      return;
    }

    if (this.offscreen.width !== fog.cols || this.offscreen.height !== fog.rows) {
      this.offscreen.width = fog.cols;
      this.offscreen.height = fog.rows;
      this.imageData = null;
      this.pixelBuf32 = null;
    }

    if (!this.imageData || !this.pixelBuf32) {
      this.imageData = this.offCtx.createImageData(fog.cols, fog.rows);
      this.pixelBuf32 = new Uint32Array(this.imageData.data.buffer);
    }

    const buf32 = this.pixelBuf32;
    const tiles = fog.tiles;
    const isMoon = planetKey === 'moon';
    const r = isMoon ? 6 : 11;
    const g = isMoon ? 9 : 15;
    const b = isMoon ? 16 : 23;

    // Little-endian ABGR-Packing für schnelle 32-Bit-Pixel-Zuweisung
    const unexploredColor = ((isMoon ? 175 : 152) << 24) | (b << 16) | (g << 8) | r;
    const exploredColor = ((isMoon ? 105 : 92) << 24) | (b << 16) | (g << 8) | r;
    const visibleColor = (b << 16) | (g << 8) | r; // alpha = 0

    for (let i = 0; i < tiles.length; i++) {
      const state = tiles[i];
      buf32[i] = state === 2 ? visibleColor : state === 1 ? exploredColor : unexploredColor;
    }

    this.offCtx.putImageData(this.imageData, 0, 0);
    this.lastVersion = fog.version;
    this.lastPlanetKey = planetKey;
  }

  renderWorld(ctx: CanvasRenderingContext2D, fog: FogOfWarState, map: GameMapData): void {
    this.ensureSynced(fog, map.planet);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.offscreen, 0, 0, map.worldWidth, map.worldHeight);
    ctx.restore();
  }

  renderMinimap(
    ctx: CanvasRenderingContext2D,
    fog: FogOfWarState,
    planetKey: string,
    width: number,
    height: number
  ): void {
    this.ensureSynced(fog, planetKey);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.offscreen, 0, 0, width, height);
    ctx.restore();
  }
}
