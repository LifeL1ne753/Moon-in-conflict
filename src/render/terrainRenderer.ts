import type { Camera2D } from '../camera/camera';
import {
  PLANET_THEMES,
  TACTICAL_COLORS,
  type PlanetTheme,
  type TeamColorPreset
} from '../config/themes';
import { isZoneActiveOnPlanet } from '../map/zones';
import type { GameMapData, MapZone, PlanetId } from '../types/game';
import { StructureRenderer } from './structureRenderer';

export interface TerrainRenderOptions {
  planet: PlanetId;
  showGrid: boolean;
  playerColor: TeamColorPreset;
  opponentColor: TeamColorPreset;
  timeSec: number;
}

/**
 * Viewport-gecullter 90°-Top-Down-Renderer für Terrain, Krater, Berge,
 * Bau- & Sperrzonen und das 10×10-Bauraster.
 */
export class TerrainRenderer {
  private readonly structureRenderer = new StructureRenderer();
  private noBuildPattern: CanvasPattern | null = null;

  render(
    ctx: CanvasRenderingContext2D,
    map: GameMapData,
    camera: Camera2D,
    options: TerrainRenderOptions
  ): void {
    const theme = PLANET_THEMES[options.planet];
    this.ensureNoBuildPattern(ctx);

    const bounds = camera.getVisibleWorldBounds();
    const ts = map.tileSize;
    const minCol = Math.max(0, Math.floor(bounds.left / ts));
    const maxCol = Math.min(map.cols - 1, Math.ceil(bounds.right / ts));
    const minRow = Math.max(0, Math.floor(bounds.top / ts));
    const maxRow = Math.min(map.rows - 1, Math.ceil(bounds.bottom / ts));

    // 1. Hintergrundfläche innerhalb der Karte
    ctx.fillStyle = theme.groundBase;
    ctx.fillRect(0, 0, map.worldWidth, map.worldHeight);

    // 2. Boden-Variationen (Viewport-Culling)
    this.drawTerrainPatches(ctx, map, theme, minCol, maxCol, minRow, maxRow);

    // 3. Mondkrater (nur auf dem Mond)
    if (options.planet === 'moon') {
      this.drawMoonCraters(ctx, map, theme, bounds);
    }

    // 4. Ein-/ausblendbares 10×10-Bauraster
    if (options.showGrid) {
      this.drawBuildGrid(ctx, map, theme, camera.zoom, minCol, maxCol, minRow, maxRow);
    }

    // 5. Bau- & Sperrzonen (41×41 HQ-Zonen & 20×20 Zentrums-Sperrzone)
    for (const zone of map.zones) {
      if (!isZoneActiveOnPlanet(zone, options.planet)) continue;
      this.drawZone(ctx, zone, ts, theme, options.playerColor, options.opponentColor, camera.zoom);
    }

    // 6. Ressourcenquellen (Erde: 3-Stufen-Erz; Mond: ³He-Adern)
    if (options.planet === 'earth') {
      for (const dep of map.oreDeposits) {
        if (
          dep.topLeft.tx + 2 < minCol ||
          dep.topLeft.tx > maxCol ||
          dep.topLeft.ty + 2 < minRow ||
          dep.topLeft.ty > maxRow
        ) {
          continue;
        }
        this.structureRenderer.drawOreDeposit(ctx, dep, ts, options.timeSec);
      }
    } else {
      for (const vein of map.he3Veins) {
        if (
          vein.topLeft.tx + 2 < minCol ||
          vein.topLeft.tx > maxCol ||
          vein.topLeft.ty + 2 < minRow ||
          vein.topLeft.ty > maxRow
        ) {
          continue;
        }
        this.structureRenderer.drawHe3Vein(ctx, vein, ts, options.timeSec);
      }
    }

    // 7. Unpassierbare Berge (Viewport-Culling)
    this.drawMountains(ctx, map, theme, minCol, maxCol, minRow, maxRow);

    // 8. Start-HQs (3×3 in strikter 90°-Draufsicht)
    for (const hq of map.hqs) {
      const color = hq.owner === 'player' ? options.playerColor : options.opponentColor;
      this.structureRenderer.drawHq(ctx, hq, ts, theme, color, options.timeSec);
    }

    // 9. Kartenrand-Begrenzung
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = Math.max(2, 3 / camera.zoom);
    ctx.strokeRect(0, 0, map.worldWidth, map.worldHeight);
    ctx.restore();
  }

  private drawTerrainPatches(
    ctx: CanvasRenderingContext2D,
    map: GameMapData,
    theme: PlanetTheme,
    minCol: number,
    maxCol: number,
    minRow: number,
    maxRow: number
  ): void {
    const ts = map.tileSize;
    const cols = map.cols;
    const variants = map.terrainVariant;

    ctx.fillStyle = theme.groundAlt;
    for (let ty = minRow; ty <= maxRow; ty++) {
      const rowOffset = ty * cols;
      for (let tx = minCol; tx <= maxCol; tx++) {
        if (variants[rowOffset + tx] === 1) {
          ctx.fillRect(tx * ts, ty * ts, ts + 0.5, ts + 0.5);
        }
      }
    }

    ctx.fillStyle = theme.groundPatch;
    for (let ty = minRow; ty <= maxRow; ty++) {
      const rowOffset = ty * cols;
      for (let tx = minCol; tx <= maxCol; tx++) {
        if (variants[rowOffset + tx] === 2) {
          ctx.fillRect(tx * ts, ty * ts, ts + 0.5, ts + 0.5);
        }
      }
    }
  }

  private drawMoonCraters(
    ctx: CanvasRenderingContext2D,
    map: GameMapData,
    theme: PlanetTheme,
    bounds: { left: number; top: number; right: number; bottom: number }
  ): void {
    ctx.save();
    for (const crater of map.craters) {
      if (
        crater.x + crater.radius < bounds.left ||
        crater.x - crater.radius > bounds.right ||
        crater.y + crater.radius < bounds.top ||
        crater.y - crater.radius > bounds.bottom
      ) {
        continue;
      }
      ctx.beginPath();
      ctx.arc(crater.x, crater.y, crater.radius, 0, Math.PI * 2);
      ctx.fillStyle = theme.craterFill;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = theme.craterRim;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(crater.x, crater.y, crater.radius * 0.72, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBuildGrid(
    ctx: CanvasRenderingContext2D,
    map: GameMapData,
    theme: PlanetTheme,
    zoom: number,
    minCol: number,
    maxCol: number,
    minRow: number,
    maxRow: number
  ): void {
    const ts = map.tileSize;
    const startX = minCol * ts;
    const endX = (maxCol + 1) * ts;
    const startY = minRow * ts;
    const endY = (maxRow + 1) * ts;

    ctx.save();

    if (zoom >= 0.4) {
      ctx.beginPath();
      ctx.strokeStyle = theme.gridFine;
      ctx.lineWidth = Math.max(0.8, 1 / zoom);
      for (let c = minCol; c <= maxCol + 1; c++) {
        if (c % 10 === 0) continue;
        const x = c * ts;
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
      }
      for (let r = minRow; r <= maxRow + 1; r++) {
        if (r % 10 === 0) continue;
        const y = r * ts;
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
      }
      ctx.stroke();
    }

    const firstSectorCol = Math.ceil(minCol / 10) * 10;
    const firstSectorRow = Math.ceil(minRow / 10) * 10;

    ctx.beginPath();
    ctx.strokeStyle = theme.gridSector;
    ctx.lineWidth = Math.max(1.5, 1.8 / zoom);
    for (let c = firstSectorCol; c <= maxCol + 1; c += 10) {
      const x = c * ts;
      ctx.moveTo(x, startY);
      ctx.lineTo(x, endY);
    }
    for (let r = firstSectorRow; r <= maxRow + 1; r += 10) {
      const y = r * ts;
      ctx.moveTo(startX, y);
      ctx.lineTo(endX, y);
    }
    ctx.stroke();

    if (zoom >= 0.34) {
      ctx.fillStyle = theme.isLightTerrain
        ? 'rgba(15, 23, 42, 0.52)'
        : 'rgba(203, 213, 225, 0.42)';
      ctx.font = `600 ${Math.round(11 / Math.min(zoom, 1))}px ui-monospace, monospace`;
      ctx.textBaseline = 'top';
      for (let r = firstSectorRow; r <= maxRow; r += 10) {
        for (let c = firstSectorCol; c <= maxCol; c += 10) {
          ctx.fillText(`${c},${r}`, c * ts + 4, r * ts + 4);
        }
      }
    }

    ctx.restore();
  }

  private drawZone(
    ctx: CanvasRenderingContext2D,
    zone: MapZone,
    ts: number,
    theme: PlanetTheme,
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    zoom: number
  ): void {
    const x = zone.bounds.minX * ts;
    const y = zone.bounds.minY * ts;
    const w = (zone.bounds.maxX - zone.bounds.minX + 1) * ts;
    const h = (zone.bounds.maxY - zone.bounds.minY + 1) * ts;

    ctx.save();
    if (zone.kind === 'hq_build') {
      const color = zone.owner === 'player' ? playerColor : opponentColor;
      const [r, g, b] = color.rgb;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${theme.isLightTerrain ? 0.08 : 0.07})`;
      ctx.fillRect(x, y, w, h);

      ctx.strokeStyle = color.glow;
      ctx.lineWidth = Math.max(2.5, 3 / zoom);
      ctx.setLineDash([14, 9]);
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(11, 15, 23, 0.72)';
      ctx.fillRect(x + 8, y + 8, 178, 22);
      ctx.strokeStyle = color.primary;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 8, y + 8, 178, 22);

      ctx.fillStyle = color.highlight;
      ctx.font = '700 12px ui-monospace, monospace';
      ctx.textBaseline = 'middle';
      const sideLabel = zone.owner === 'player' ? 'EIGENE HQ-ZONE' : 'GEGNER HQ-ZONE';
      ctx.fillText(`${sideLabel} 41×41`, x + 15, y + 19);
    } else if (zone.kind === 'center_no_build') {
      ctx.fillStyle = this.noBuildPattern ?? theme.zoneNoBuildFill;
      ctx.fillRect(x, y, w, h);

      ctx.strokeStyle = theme.zoneNoBuildStroke;
      ctx.lineWidth = Math.max(2.5, 3 / zoom);
      ctx.setLineDash([10, 8]);
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
      ctx.fillRect(x + 8, y + 8, 178, 22);
      ctx.strokeStyle = TACTICAL_COLORS.blockedRed;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 8, y + 8, 178, 22);

      ctx.fillStyle = '#FF5C6C';
      ctx.font = '700 12px ui-monospace, monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText('SPERRZONE 20×20', x + 15, y + 19);
    }
    ctx.restore();
  }

  private drawMountains(
    ctx: CanvasRenderingContext2D,
    map: GameMapData,
    theme: PlanetTheme,
    minCol: number,
    maxCol: number,
    minRow: number,
    maxRow: number
  ): void {
    const ts = map.tileSize;
    const cols = map.cols;
    const levels = map.mountainLevel;

    ctx.save();
    for (let ty = minRow; ty <= maxRow; ty++) {
      const rowOffset = ty * cols;
      for (let tx = minCol; tx <= maxCol; tx++) {
        const lvl = levels[rowOffset + tx];
        if (lvl === 0) continue;
        const x = tx * ts;
        const y = ty * ts;

        ctx.fillStyle = TACTICAL_COLORS.outline;
        ctx.fillRect(x - 1, y - 1, ts + 2, ts + 2);

        ctx.fillStyle = theme.mountainBase;
        ctx.fillRect(x + 1, y + 1, ts - 2, ts - 2);

        if (lvl >= 2) {
          ctx.fillStyle = theme.mountainMid;
          ctx.fillRect(x + 6, y + 6, ts - 12, ts - 12);
        }
        if (lvl >= 3) {
          ctx.fillStyle = theme.mountainPeak;
          ctx.beginPath();
          ctx.moveTo(x + ts * 0.5, y + 9);
          ctx.lineTo(x + ts - 9, y + ts * 0.5);
          ctx.lineTo(x + ts * 0.5, y + ts - 9);
          ctx.lineTo(x + 9, y + ts * 0.5);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  private ensureNoBuildPattern(ctx: CanvasRenderingContext2D): void {
    if (this.noBuildPattern) return;
    const nCanvas = document.createElement('canvas');
    nCanvas.width = 24;
    nCanvas.height = 24;
    const nCtx = nCanvas.getContext('2d')!;
    nCtx.fillStyle = 'rgba(230, 57, 70, 0.06)';
    nCtx.fillRect(0, 0, 24, 24);
    nCtx.strokeStyle = 'rgba(230, 57, 70, 0.24)';
    nCtx.lineWidth = 2;
    nCtx.beginPath();
    nCtx.moveTo(-4, 24);
    nCtx.lineTo(24, -4);
    nCtx.moveTo(8, 28);
    nCtx.lineTo(28, 8);
    nCtx.stroke();
    this.noBuildPattern = ctx.createPattern(nCanvas, 'repeat');
  }
}
