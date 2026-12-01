import type { Camera2D } from '../camera/camera';
import { PLANET_THEMES, TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import { isZoneActiveOnPlanet } from '../map/zones';
import type { GameMapData, PlanetId, UnitEntity } from '../types/game';

/**
 * Interaktive Minimap (oben rechts) gemäß docs/04 Abschnitt 3.1:
 * - Gecachter Offscreen-Terrain-Layer (schnell auf Smartphones).
 * - Zeigt Berge, 3-Stufen-Erzquellen / ³He-Adern, Bau- & Sperrzonen, HQs, Einheiten und weißen Kamera-Rahmen.
 * - Tippen oder Ziehen springt sofort zur entsprechenden Kartenposition.
 */
export class MinimapRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly staticCache: HTMLCanvasElement;
  private readonly staticCtx: CanvasRenderingContext2D;

  private readonly map: GameMapData;
  private readonly camera: Camera2D;

  private cachedKey = '';
  private isDragging = false;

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

  render(
    planet: PlanetId,
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    units: UnitEntity[]
  ): void {
    const key = `${planet}:${playerColor.id}:${opponentColor.id}`;
    if (key !== this.cachedKey) {
      this.rebuildStaticLayer(planet, playerColor, opponentColor);
      this.cachedKey = key;
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const scaleX = w / this.map.worldWidth;
    const scaleY = h / this.map.worldHeight;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.staticCache, 0, 0);

    // Einheiten als klare Punkte in Teamfarbe
    for (const unit of units) {
      const color = unit.owner === 'player' ? playerColor : opponentColor;
      const mx = unit.x * scaleX;
      const my = unit.y * scaleY;

      ctx.fillStyle = unit.selected ? '#FFFFFF' : color.highlight;
      ctx.beginPath();
      ctx.arc(mx, my, unit.selected ? 3.2 : 2.3, 0, Math.PI * 2);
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
    opponentColor: TeamColorPreset
  ): void {
    const ctx = this.staticCtx;
    const w = this.staticCache.width;
    const h = this.staticCache.height;
    const sx = w / this.map.cols;
    const sy = h / this.map.rows;
    const theme = PLANET_THEMES[planet];

    ctx.fillStyle = theme.minimapBg;
    ctx.fillRect(0, 0, w, h);

    // Terrain-Varianten & Berge
    const cols = this.map.cols;
    const rows = this.map.rows;
    const blocked = this.map.blocked;
    const variant = this.map.terrainVariant;

    for (let ty = 0; ty < rows; ty++) {
      const rowOffset = ty * cols;
      for (let tx = 0; tx < cols; tx++) {
        const idx = rowOffset + tx;
        if (blocked[idx] === 1) {
          ctx.fillStyle = theme.minimapMountain;
          ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.ceil(sy));
        } else if (variant[idx] === 1) {
          ctx.fillStyle = theme.minimapAlt;
          ctx.fillRect(tx * sx, ty * sy, Math.ceil(sx), Math.ceil(sy));
        }
      }
    }

    // Bau- & Sperrzonen
    for (const zone of this.map.zones) {
      if (!isZoneActiveOnPlanet(zone, planet)) continue;
      const zx = zone.bounds.minX * sx;
      const zy = zone.bounds.minY * sy;
      const zw = (zone.bounds.maxX - zone.bounds.minX + 1) * sx;
      const zh = (zone.bounds.maxY - zone.bounds.minY + 1) * sy;

      if (zone.kind === 'hq_build') {
        const c = zone.owner === 'player' ? playerColor : opponentColor;
        ctx.strokeStyle = c.glow;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(zx, zy, zw, zh);
      } else {
        ctx.fillStyle = 'rgba(230, 57, 70, 0.22)';
        ctx.fillRect(zx, zy, zw, zh);
        ctx.strokeStyle = TACTICAL_COLORS.blockedRed;
        ctx.lineWidth = 1;
        ctx.strokeRect(zx, zy, zw, zh);
      }
    }

    // Erzquellen bzw. ³He-Adern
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
      ctx.fillStyle = TACTICAL_COLORS.he3Glow;
      for (const vein of this.map.he3Veins) {
        ctx.fillRect(vein.topLeft.tx * sx - 1, vein.topLeft.ty * sy - 1, sx * 2 + 2, sy * 2 + 2);
      }
    }

    // HQs
    for (const hq of this.map.hqs) {
      const c = hq.owner === 'player' ? playerColor : opponentColor;
      ctx.fillStyle = c.primary;
      ctx.fillRect(hq.footprint.minX * sx - 1, hq.footprint.minY * sy - 1, sx * 3 + 2, sy * 3 + 2);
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
