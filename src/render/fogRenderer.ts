import type { FogOfWarState, GameMapData } from '../types/game';

/**
 * Mobilfreundlicher Offscreen-Canvas-Renderer für den 3-stufigen Nebel des Krieges:
 * - 0 (unerkundet): dunkler Schleier (alpha ~0.58, Konturen bleiben grob orientierbar)
 * - 1 (erkundet): abgedunkelt (alpha ~0.34, Terrain/Berge/Quellen klar lesbar, Gegner verborgen)
 * - 2 (aktiv sichtbar): vollständig klar (alpha 0)
 */
export class FogRenderer {
  private readonly offscreen: HTMLCanvasElement;
  private readonly offCtx: CanvasRenderingContext2D;
  private imageData: ImageData | null = null;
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
    }

    if (!this.imageData) {
      this.imageData = this.offCtx.createImageData(fog.cols, fog.rows);
    }

    const data = this.imageData.data;
    const tiles = fog.tiles;
    const isMoon = planetKey === 'moon';
    const r = isMoon ? 6 : 11;
    const g = isMoon ? 9 : 15;
    const b = isMoon ? 16 : 23;

    for (let i = 0; i < tiles.length; i++) {
      const state = tiles[i];
      const off = i * 4;
      data[off] = r;
      data[off + 1] = g;
      data[off + 2] = b;
      if (state === 2) {
        data[off + 3] = 0;
      } else if (state === 1) {
        data[off + 3] = isMoon ? 105 : 92; // erkundet / abgedunkelt (~36–41%)
      } else {
        data[off + 3] = isMoon ? 175 : 152; // unerkundet (~60–68%)
      }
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
