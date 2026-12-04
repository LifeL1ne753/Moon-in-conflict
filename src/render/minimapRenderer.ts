import type { Camera2D } from '../camera/camera';
import {
  DEFAULT_EARTH_CONTINENT,
  getPlanetTheme,
  resolveOwnerColor,
  TACTICAL_COLORS,
  type EarthContinentId,
  type OwnerColorMap,
  type TeamColorPreset
} from '../config/themes';
import { isZoneActiveOnPlanet } from '../map/zones';
import { isBuildingVisibleTo } from '../simulation/fogOfWar';
import { isUnitVisibleAndDetectedTo } from '../simulation/stealth';
import { isEnemyTeamOwner } from '../simulation/teams';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  PlanetId,
  UnitEntity
} from '../types/game';
import type { FogRenderer } from './fogRenderer';

/**
 * Interaktive Minimap (oben rechts) für Erde & Mond mit 3-stufigem Fog of War:
 * - Gecachter Terrain-Layer pro Planet
 * - Zeigt Berge, Erzquellen / ³He-Adern, Bau- & Sperrzonen, eigene Gebäude/Einheiten,
 *   nur aktiv aufgeklärte Gegner und den Kamera-Rahmen.
 */
export class MinimapRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly staticCache: HTMLCanvasElement;
  private readonly staticCtx: CanvasRenderingContext2D;

  private map: GameMapData;
  private readonly camera: Camera2D;

  private cachedKey = '';
  private isDragging = false;
  private collapsed = false;

  constructor(canvas: HTMLCanvasElement, map: GameMapData, camera: Camera2D) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.map = map;
    this.camera = camera;

    this.staticCache = document.createElement('canvas');
    this.staticCache.width = canvas.width;
    this.staticCache.height = canvas.height;
    this.staticCtx = this.staticCache.getContext('2d')!;

    this.attachEvents();
  }

  setCollapsed(collapsed: boolean): void {
    this.collapsed = collapsed;
    if (collapsed) {
      this.isDragging = false;
    }
  }

  isCollapsed(): boolean {
    return this.collapsed;
  }

  setMap(map: GameMapData): void {
    if (this.map !== map) {
      this.map = map;
      const targetW = 220;
      const targetH = Math.max(120, Math.min(220, Math.round((targetW * map.rows) / Math.max(1, map.cols))));
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
        this.staticCache.width = targetW;
        this.staticCache.height = targetH;
      }
      this.cachedKey = '';
    }
  }

  render(
    planet: PlanetId,
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    buildings: BuildingEntity[],
    units: UnitEntity[],
    playerFog: FogOfWarState,
    fogRenderer: FogRenderer,
    revealEnemyMoonHq: boolean,
    continent: EarthContinentId = DEFAULT_EARTH_CONTINENT,
    ownerColors?: OwnerColorMap
  ): void {
    if (this.collapsed) return;
    const colorSig = ownerColors
      ? `${ownerColors.player.id}:${ownerColors.ally.id}:${ownerColors.ally2.id}:${ownerColors.opponent.id}:${ownerColors.opponent2.id}:${ownerColors.opponent3.id}`
      : `${playerColor.id}:${opponentColor.id}`;
    const key = `${planet}:${continent}:${this.map.cols}x${this.map.rows}:${this.map.zones.length}:${colorSig}`;
    if (key !== this.cachedKey) {
      this.rebuildStaticLayer(planet, playerColor, opponentColor, continent, ownerColors);
      this.cachedKey = key;
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const scaleX = w / this.map.worldWidth;
    const scaleY = h / this.map.worldHeight;
    const sx = w / this.map.cols;
    const sy = h / this.map.rows;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.staticCache, 0, 0);

    // Dynamische Bauzonen (Radar-Außenposten + Mond-HQs des eigenen Teams)
    for (const zone of this.map.zones) {
      if (!isZoneActiveOnPlanet(zone, planet)) continue;
      if (zone.kind === 'center_no_build') continue;
      if (zone.kind === 'hq_build' && planet === 'earth') continue;
      if (zone.owner && isEnemyTeamOwner(zone.owner)) continue;
      const c = resolveOwnerColor(zone.owner, ownerColors, playerColor, opponentColor);
      ctx.strokeStyle = c.glow;
      ctx.lineWidth = 1;
      ctx.strokeRect(
        zone.bounds.minX * sx,
        zone.bounds.minY * sy,
        (zone.bounds.maxX - zone.bounds.minX + 1) * sx,
        (zone.bounds.maxY - zone.bounds.minY + 1) * sy
      );
    }

    // Fog-of-War-Overlay auf der Minimap
    fogRenderer.renderMinimap(ctx, playerFog, planet, w, h);

    // Gebäude (Gegner nur bei aktiver Sicht, aufgedecktem Mond-HQ oder permanenter Basis-Artillerie)
    const nowPulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.008);
    for (const b of buildings) {
      if (
        isEnemyTeamOwner(b.owner) &&
        !isBuildingVisibleTo(b, playerFog, this.map, revealEnemyMoonHq)
      ) {
        continue;
      }
      const c = resolveOwnerColor(b.owner, ownerColors, playerColor, opponentColor);
      ctx.fillStyle = b.status === 'constructing' ? c.glow : c.primary;
      const bx = b.footprint.minX * sx;
      const by = b.footprint.minY * sy;
      const bw = Math.max(2.5, b.widthTiles * sx + 0.8);
      const bh = Math.max(2.5, b.heightTiles * sy + 0.8);
      ctx.fillRect(bx, by, bw, bh);

      if (b.type === 'base_artillery') {
        const cx = bx + bw * 0.5;
        const cy = by + bh * 0.5;
        ctx.save();
        ctx.strokeStyle = isEnemyTeamOwner(b.owner) ? '#EF4444' : '#FACC15';
        ctx.globalAlpha = nowPulse;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(bw, bh) * 0.95 + 2.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Einheiten (Gegner nur bei aktiver Sicht & nicht unenttarnt getarnt)
    for (const unit of units) {
      if (isEnemyTeamOwner(unit.owner) && !isUnitVisibleAndDetectedTo(unit, playerFog, this.map)) {
        continue;
      }
      const color = resolveOwnerColor(unit.owner, ownerColors, playerColor, opponentColor);
      const mx = unit.x * scaleX;
      const my = unit.y * scaleY;

      ctx.fillStyle = unit.selected
        ? '#FFFFFF'
        : unit.type === 'ore_harvester'
          ? '#FBBF24'
          : color.highlight;
      ctx.beginPath();
      ctx.arc(mx, my, unit.selected ? 3.0 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Weißer Rahmen des aktuellen Kamera-Ausschnitts
    const vb = this.camera.getVisibleWorldBounds();
    const rx = Math.max(0, vb.left * scaleX);
    const ry = Math.max(0, vb.top * scaleY);
    const rw = Math.min(w - rx, (vb.right - Math.max(0, vb.left)) * scaleX);
    const rh = Math.min(h - ry, (vb.bottom - Math.max(0, vb.top)) * scaleY);

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(4, rw), Math.max(4, rh));
  }

  private rebuildStaticLayer(
    planet: PlanetId,
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    continent: EarthContinentId,
    ownerColors?: OwnerColorMap
  ): void {
    const ctx = this.staticCtx;
    const w = this.staticCache.width;
    const h = this.staticCache.height;
    const sx = w / this.map.cols;
    const sy = h / this.map.rows;
    const theme = getPlanetTheme(planet, continent);

    ctx.fillStyle = theme.minimapBg;
    ctx.fillRect(0, 0, w, h);

    const cols = this.map.cols;
    const rows = this.map.rows;
    const mountain = this.map.mountainLevel;
    const variant = this.map.terrainVariant;

    for (let ty = 0; ty < rows; ty++) {
      const rowOffset = ty * cols;
      for (let tx = 0; tx < cols; tx++) {
        const idx = rowOffset + tx;
        if (mountain[idx] > 0) {
          ctx.fillStyle = theme.minimapMountain;
          ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.ceil(sy));
        } else if (variant[idx] === 1) {
          ctx.fillStyle = theme.minimapAlt;
          ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.ceil(sy));
        }
      }
    }

    for (const zone of this.map.zones) {
      if (zone.kind === 'radar_outpost' || !isZoneActiveOnPlanet(zone, planet)) continue;
      if (zone.kind === 'hq_build' && planet === 'moon') continue;
      const zx = zone.bounds.minX * sx;
      const zy = zone.bounds.minY * sy;
      const zw = (zone.bounds.maxX - zone.bounds.minX + 1) * sx;
      const zh = (zone.bounds.maxY - zone.bounds.minY + 1) * sy;

      if (zone.kind === 'hq_build') {
        const c = resolveOwnerColor(zone.owner, ownerColors, playerColor, opponentColor);
        ctx.strokeStyle = c.glow;
        ctx.lineWidth = 1.1;
        ctx.strokeRect(zx, zy, zw, zh);
      } else {
        ctx.fillStyle = 'rgba(230, 57, 70, 0.22)';
        ctx.fillRect(zx, zy, zw, zh);
        ctx.strokeStyle = TACTICAL_COLORS.blockedRed;
        ctx.lineWidth = 1;
        ctx.strokeRect(zx, zy, zw, zh);
      }
    }

    if (planet === 'earth') {
      for (const dep of this.map.oreDeposits) {
        ctx.fillStyle =
          dep.tier === 'tier3_center'
            ? TACTICAL_COLORS.oreTier3Gold
            : dep.tier === 'tier2_mid'
              ? TACTICAL_COLORS.oreTier2Bronze
              : TACTICAL_COLORS.oreTier1;
        ctx.fillRect(dep.topLeft.tx * sx - 1, dep.topLeft.ty * sy - 1, sx * 2 + 2, sy * 2 + 2);
      }
    } else {
      for (const vein of this.map.he3Veins) {
        ctx.fillStyle = TACTICAL_COLORS.he3Glow;
        ctx.fillRect(vein.topLeft.tx * sx - 1, vein.topLeft.ty * sy - 1, sx * 2 + 2, sy * 2 + 2);
      }
    }
  }

  private attachEvents(): void {
    const moveCameraToEvent = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      this.camera.jumpToWorld(nx * this.map.worldWidth, ny * this.map.worldHeight, true);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.isDragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      moveCameraToEvent(e);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      e.preventDefault();
      e.stopPropagation();
      moveCameraToEvent(e);
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.isDragging) return;
      e.stopPropagation();
      this.isDragging = false;
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }
}
