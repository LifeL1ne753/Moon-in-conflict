import type { Camera2D } from '../camera/camera';
import {
  getPlanetTheme,
  resolveOwnerColor,
  TACTICAL_COLORS,
  type EarthContinentId,
  type OwnerColorMap,
  type PlanetTheme,
  type TeamColorPreset
} from '../config/themes';
import { isZoneActiveOnPlanet } from '../map/zones';
import { isBuildingVisibleTo } from '../simulation/fogOfWar';
import { isEnemyTeamOwner } from '../simulation/teams';
import type {
  BuildingEntity,
  FloatingText,
  FogOfWarState,
  GameMapData,
  OwnerId,
  PlacementPreviewState,
  PlanetId,
  PlayerEconomy
} from '../types/game';
import { drawEarthBiomeDetails } from './biomeSurfaceRenderer';
import { drawHe3Vein, drawOreDeposit } from './depositRenderer';
import { StructureRenderer } from './structureRenderer';
import { ZoneRenderer } from './zoneRenderer';

export interface TerrainRenderOptions {
  planet: PlanetId;
  continent?: EarthContinentId;
  showGrid: boolean;
  playerColor: TeamColorPreset;
  opponentColor: TeamColorPreset;
  ownerColors?: OwnerColorMap;
  timeSec: number;
  nowMs: number;
  buildings: BuildingEntity[];
  selectedBuildingId: number | null;
  placementPreview: PlacementPreviewState | null;
  floatingTexts: FloatingText[];
  playerLowPower: boolean;
  opponentLowPower: boolean;
  ownerLowPower?: Partial<Record<OwnerId, boolean>>;
  ownerReactorProtected?: Partial<Record<OwnerId, boolean>>;
  ownerEconomies?: Record<OwnerId, PlayerEconomy>;
  playerFog: FogOfWarState;
  revealEnemyMoonHq: boolean;
}

/**
 * Viewport-gecullter 90°-Top-Down-Renderer für Terrain, Berge, Zonen,
 * Erzquellen, Gebäude, Platzierungsvorschau und 10×10-Bauraster.
 */
export class TerrainRenderer {
  private readonly structureRenderer = new StructureRenderer();
  private readonly zoneRenderer = new ZoneRenderer();

  render(
    ctx: CanvasRenderingContext2D,
    map: GameMapData,
    camera: Camera2D,
    options: TerrainRenderOptions
  ): void {
    const theme = getPlanetTheme(options.planet, options.continent);
    const bounds = camera.getVisibleWorldBounds();
    const ts = map.tileSize;
    const minCol = Math.max(0, Math.floor(bounds.left / ts));
    const maxCol = Math.min(map.cols - 1, Math.ceil(bounds.right / ts));
    const minRow = Math.max(0, Math.floor(bounds.top / ts));
    const maxRow = Math.min(map.rows - 1, Math.ceil(bounds.bottom / ts));

    ctx.fillStyle = theme.groundBase;
    ctx.fillRect(0, 0, map.worldWidth, map.worldHeight);

    this.drawTerrainPatches(ctx, map, theme, minCol, maxCol, minRow, maxRow);

    if (options.planet === 'moon') {
      this.drawMoonCraters(ctx, map, theme, bounds);
    } else {
      drawEarthBiomeDetails(ctx, map, theme, camera.zoom, minCol, maxCol, minRow, maxRow);
    }

    if (options.showGrid || options.placementPreview !== null) {
      this.drawBuildGrid(ctx, map, theme, camera.zoom, minCol, maxCol, minRow, maxRow);
    }

    for (const zone of map.zones) {
      if (!isZoneActiveOnPlanet(zone, options.planet)) continue;
      this.zoneRenderer.drawZone(
        ctx,
        zone,
        ts,
        theme,
        options.playerColor,
        options.opponentColor,
        camera.zoom,
        options.ownerColors
      );
    }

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
        drawOreDeposit(ctx, dep, ts, options.timeSec);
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
        drawHe3Vein(ctx, vein, ts, options.timeSec);
      }
    }

    this.drawMountains(ctx, map, theme, minCol, maxCol, minRow, maxRow);

    for (const b of options.buildings) {
      if (
        isEnemyTeamOwner(b.owner) &&
        !isBuildingVisibleTo(b, options.playerFog, map, options.revealEnemyMoonHq)
      ) {
        continue;
      }
      const selected = b.id === options.selectedBuildingId;
      if (
        !selected &&
        (b.footprint.maxX < minCol ||
          b.footprint.minX > maxCol ||
          b.footprint.maxY < minRow ||
          b.footprint.minY > maxRow)
      ) {
        continue;
      }
      const color = resolveOwnerColor(
        b.owner,
        options.ownerColors,
        options.playerColor,
        options.opponentColor
      );
      const isLowPower =
        options.ownerLowPower?.[b.owner] ??
        (b.owner === 'player' ? options.playerLowPower : options.opponentLowPower);
      const reactorProtected = Boolean(options.ownerReactorProtected?.[b.owner]);
      const ownerEconomy = options.ownerEconomies?.[b.owner];
      this.structureRenderer.drawBuilding(
        ctx,
        b,
        ts,
        theme,
        color,
        options.timeSec,
        selected,
        isLowPower,
        reactorProtected,
        ownerEconomy
      );
    }

    if (options.placementPreview) {
      this.structureRenderer.renderPlacementPreview(
        ctx,
        options.placementPreview,
        map,
        ts,
        options.playerColor,
        options.timeSec,
        camera.zoom
      );
    }

    this.drawFloatingTexts(ctx, options.floatingTexts, options.nowMs);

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
    for (const c of map.craters) {
      if (
        c.x + c.radius < bounds.left ||
        c.x - c.radius > bounds.right ||
        c.y + c.radius < bounds.top ||
        c.y - c.radius > bounds.bottom
      ) {
        continue;
      }
      ctx.fillStyle = theme.craterFill;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = theme.craterRim;
      ctx.lineWidth = 2.2;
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

  private drawFloatingTexts(
    ctx: CanvasRenderingContext2D,
    texts: FloatingText[],
    nowMs: number
  ): void {
    if (texts.length === 0) return;
    ctx.save();
    ctx.font = '800 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const ft of texts) {
      const age = nowMs - ft.createdAt;
      if (age < 0 || age > ft.durationMs) continue;
      const t = age / ft.durationMs;
      const y = ft.y - t * 34;

      ctx.globalAlpha = 1 - t * 0.85;
      ctx.fillStyle = '#0B0F17';
      ctx.fillText(ft.text, ft.x + 1.5, y + 1.5);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, y);
    }
    ctx.restore();
  }
}
