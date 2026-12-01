import type { Camera2D } from '../camera/camera';
import { getUnitDefinition } from '../config';
import {
  getPlanetTheme,
  TACTICAL_COLORS,
  type EarthContinentId,
  type PlanetTheme,
  type TeamColorPreset
} from '../config/themes';
import { getUnitVisualRadius } from '../input/inputController';
import { isUnitVisibleTo } from '../simulation/fogOfWar';
import { getTransportCapacityInfo } from '../simulation/transport';
import type {
  FogOfWarState,
  GameMapData,
  PlanetId,
  TargetFeedback,
  UnitEntity
} from '../types/game';
import { drawUnitSprite } from './unitSprites';

export interface UnitRenderOptions {
  planet: PlanetId;
  continent?: EarthContinentId;
  map: GameMapData;
  playerFog: FogOfWarState;
  playerColor: TeamColorPreset;
  opponentColor: TeamColorPreset;
  timeSec: number;
  nowMs: number;
}

/**
 * Strikt 90°-Top-Down-Renderer für Einheiten, Höhenschatten (Luft +16 px),
 * Fog-of-War-Filterung, Fracht-Badges, Auswahlringe, Fahrtwege und Ziel-Feedback.
 */
export class UnitRenderer {
  render(
    ctx: CanvasRenderingContext2D,
    units: UnitEntity[],
    feedbacks: TargetFeedback[],
    camera: Camera2D,
    options: UnitRenderOptions
  ): void {
    const theme = getPlanetTheme(options.planet, options.continent);
    const bounds = camera.getVisibleWorldBounds();
    const cullPad = 90;

    // 1. Gestrichelte Fahrtweganzeige in Teamfarbe für alle ausgewählten bewegenden Einheiten
    this.drawUnitPaths(ctx, units, options.playerColor, options.opponentColor, options.timeSec);

    // 2. Animierte Ziel- / Sperr- / Angriffs-Feedback-Ringe
    this.drawFeedbacks(ctx, feedbacks, options.playerColor, options.nowMs);

    // 3. Bodeneinheiten zuerst, dann VTOL-Lufteinheiten darüber (Fog of War respektieren!)
    const groundUnits: UnitEntity[] = [];
    const airUnits: UnitEntity[] = [];

    for (const unit of units) {
      if (
        unit.owner === 'opponent' &&
        !isUnitVisibleTo(unit, options.playerFog, options.map)
      ) {
        continue;
      }
      if (
        unit.x < bounds.left - cullPad ||
        unit.x > bounds.right + cullPad ||
        unit.y < bounds.top - cullPad ||
        unit.y > bounds.bottom + cullPad
      ) {
        continue;
      }
      const def = getUnitDefinition(unit.type);
      if (def.domain === 'air') {
        airUnits.push(unit);
      } else {
        groundUnits.push(unit);
      }
    }

    for (const unit of groundUnits) {
      const color = unit.owner === 'player' ? options.playerColor : options.opponentColor;
      this.drawUnit(ctx, unit, theme, color, options.timeSec, options.nowMs, false);
    }

    for (const unit of airUnits) {
      const color = unit.owner === 'player' ? options.playerColor : options.opponentColor;
      this.drawUnit(ctx, unit, theme, color, options.timeSec, options.nowMs, true);
    }
  }

  private drawUnitPaths(
    ctx: CanvasRenderingContext2D,
    units: UnitEntity[],
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    timeSec: number
  ): void {
    ctx.save();
    for (const unit of units) {
      if (!unit.selected || unit.path.length === 0) continue;
      const color = unit.owner === 'player' ? playerColor : opponentColor;

      ctx.beginPath();
      ctx.moveTo(unit.x, unit.y);
      for (const wp of unit.path) {
        ctx.lineTo(wp.x, wp.y);
      }
      ctx.strokeStyle = 'rgba(11, 15, 23, 0.55)';
      ctx.lineWidth = 4.5;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -timeSec * 32;
      ctx.stroke();

      ctx.strokeStyle = color.highlight;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.setLineDash([]);

      const goal = unit.path[unit.path.length - 1];
      ctx.fillStyle = color.highlight;
      ctx.beginPath();
      ctx.arc(goal.x, goal.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = TACTICAL_COLORS.outline;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawFeedbacks(
    ctx: CanvasRenderingContext2D,
    feedbacks: TargetFeedback[],
    playerColor: TeamColorPreset,
    nowMs: number
  ): void {
    ctx.save();
    for (const fb of feedbacks) {
      const age = nowMs - fb.createdAt;
      if (age < 0 || age > fb.durationMs) continue;
      const t = age / fb.durationMs;
      const alpha = 1 - t;
      const radius = fb.kind === 'attack' ? 28 - t * 14 : 10 + t * 26;

      ctx.globalAlpha = alpha;
      ctx.strokeStyle =
        fb.kind === 'valid'
          ? playerColor.highlight
          : fb.kind === 'attack'
            ? '#FF3B30'
            : TACTICAL_COLORS.blockedRed;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fb.x, fb.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      if (fb.kind === 'blocked') {
        const s = 9;
        ctx.beginPath();
        ctx.moveTo(fb.x - s, fb.y - s);
        ctx.lineTo(fb.x + s, fb.y + s);
        ctx.moveTo(fb.x + s, fb.y - s);
        ctx.lineTo(fb.x - s, fb.y + s);
        ctx.stroke();
      } else if (fb.kind === 'attack') {
        const r = radius + 5;
        ctx.beginPath();
        ctx.moveTo(fb.x - r, fb.y);
        ctx.lineTo(fb.x - r + 7, fb.y);
        ctx.moveTo(fb.x + r - 7, fb.y);
        ctx.lineTo(fb.x + r, fb.y);
        ctx.moveTo(fb.x, fb.y - r);
        ctx.lineTo(fb.x, fb.y - r + 7);
        ctx.moveTo(fb.x, fb.y + r - 7);
        ctx.lineTo(fb.x, fb.y + r);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawUnit(
    ctx: CanvasRenderingContext2D,
    unit: UnitEntity,
    theme: PlanetTheme,
    color: TeamColorPreset,
    timeSec: number,
    nowMs: number,
    isAir: boolean
  ): void {
    const radius = getUnitVisualRadius(unit.type);
    ctx.save();

    if (unit.selected) {
      const pulse = 1 + 0.06 * Math.sin(timeSec * 6);
      ctx.save();
      ctx.strokeStyle = TACTICAL_COLORS.outline;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(unit.x, unit.y, (radius + 6) * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = color.highlight;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(unit.x, unit.y, (radius + 6) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Bodenschatten (Lufteinheiten: +16 px Höhenversatz)
    if (isAir) {
      ctx.save();
      ctx.translate(unit.x + 16, unit.y + 16);
      ctx.rotate(unit.angle);
      ctx.fillStyle = 'rgba(11, 15, 23, 0.36)';
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 0.95, radius * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = theme.shadowColor;
      ctx.beginPath();
      ctx.ellipse(unit.x + 3, unit.y + 4, radius * 0.92, radius * 0.78, unit.angle, 0, Math.PI * 2);
      ctx.fill();
    }

    const hoverScale = isAir ? 1 + 0.025 * Math.sin(unit.hoverPhase) : 1;
    ctx.save();
    ctx.translate(unit.x, unit.y);
    ctx.scale(hoverScale, hoverScale);
    drawUnitSprite(ctx, unit, radius, color, timeSec);
    ctx.restore();

    // Kurzer Treffer-Blitz
    if (nowMs - unit.lastDamagedAtMs < 110) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.arc(unit.x, unit.y, radius * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fracht-Badge für Transporter (Dropship / Buggy / Orbital-Transporter)
    const cap = getTransportCapacityInfo(unit);
    if (cap.isTransport) {
      let badgeText = '';
      if (unit.orbital?.hasMoonHqKit) {
        badgeText =
          unit.orbital.deployingHqSec !== null
            ? `HQ ${Math.ceil(unit.orbital.deployingHqSec)}s`
            : 'HQ-KIT';
      } else if ((unit.orbital?.he3Cargo ?? 0) > 0) {
        badgeText = `${unit.orbital!.he3Cargo} ³He`;
      } else if (cap.usedSlots > 0) {
        badgeText = `${cap.usedSlots}/${cap.maxSlots}`;
      }
      if (badgeText) {
        ctx.fillStyle = 'rgba(11, 15, 23, 0.88)';
        ctx.fillRect(unit.x - 22, unit.y + radius + 3, 44, 13);
        ctx.strokeStyle = color.highlight;
        ctx.lineWidth = 1.1;
        ctx.strokeRect(unit.x - 22, unit.y + radius + 3, 44, 13);
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '700 9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, unit.x, unit.y + radius + 9.5);
      }
    }

    // Kompakter Lebensbalken (bei beschädigter oder ausgewählter Einheit)
    if (unit.selected || unit.hp < unit.maxHp) {
      const barW = radius * 2.1;
      const barH = 4.5;
      const bx = unit.x - barW * 0.5;
      const by = unit.y - radius - 14;
      const ratio = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
      const barColor =
        ratio > 0.55 ? (unit.owner === 'player' ? color.highlight : '#22C55E') : ratio > 0.25 ? '#F59E0B' : '#EF4444';

      ctx.fillStyle = 'rgba(11, 15, 23, 0.85)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      ctx.fillStyle = barColor;
      ctx.fillRect(bx, by, barW * ratio, barH);
    }

    ctx.restore();
  }
}
