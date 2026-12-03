import type { Camera2D } from '../camera/camera';
import { getUnitDefinition } from '../config';
import {
  getPlanetTheme,
  resolveOwnerColor,
  TACTICAL_COLORS,
  type EarthContinentId,
  type OwnerColorMap,
  type PlanetTheme,
  type TeamColorPreset
} from '../config/themes';
import { getUnitVisualRadius } from '../input/hitTesting';
import { isUnitVisibleAndDetectedTo } from '../simulation/stealth';
import { isEnemyTeamOwner } from '../simulation/teams';
import { getTransportCapacityInfo } from '../simulation/transport';
import type {
  FogOfWarState,
  GameMapData,
  PlanetId,
  PlayerEconomy,
  TargetFeedback,
  UnitEntity
} from '../types/game';
import { drawUnitShieldAndStatus } from './shieldAndStealthOverlays';
import { drawUnitSprite } from './unitSprites';

export interface UnitRenderOptions {
  planet: PlanetId;
  continent?: EarthContinentId;
  map: GameMapData;
  playerFog: FogOfWarState;
  playerEconomy?: PlayerEconomy;
  playerColor: TeamColorPreset;
  opponentColor: TeamColorPreset;
  ownerColors?: OwnerColorMap;
  timeSec: number;
  nowMs: number;
}

/**
 * Strikt 90°-Top-Down-Renderer für Einheiten, Höhenschatten (Luft +16 px),
 * Fog-of-War-Filterung, Fracht-Badges, gebündelte Auswahlringe, gebündelte Fahrtwege
 * und Offscreen-gecachte Einheiten-Sprites (ohne teures ctx.shadowBlur).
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

    // 1. Gestrichelte Fahrtwege aller ausgewählten Einheiten gebündelt in einem beginPath()/stroke()
    this.drawUnitPathsBatched(ctx, units, options.playerColor, options.opponentColor, options.timeSec);

    // 2. Animierte Ziel- / Sperr- / Angriffs-Feedback-Ringe
    this.drawFeedbacks(ctx, feedbacks, options.playerColor, options.nowMs);

    // 3. Sichtbare Einheiten nach Ebene (Boden / Luft) sammeln (Fog of War & Viewport-Culling)
    const groundUnits: UnitEntity[] = [];
    const airUnits: UnitEntity[] = [];
    const selectedVisible: UnitEntity[] = [];

    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (
        isEnemyTeamOwner(unit.owner) &&
        !isUnitVisibleAndDetectedTo(unit, options.playerFog, options.map)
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
      if (unit.selected) {
        selectedVisible.push(unit);
      }
      if (getUnitDefinition(unit.type).domain === 'air') {
        airUnits.push(unit);
      } else {
        groundUnits.push(unit);
      }
    }

    // 4. Auswahlringe gebündelt zeichnen
    if (selectedVisible.length > 0) {
      this.drawSelectionRingsBatched(ctx, selectedVisible, options.playerColor, options.timeSec);
    }

    // 5. Bodeneinheiten zuerst, dann VTOL-Lufteinheiten darüber
    for (let i = 0; i < groundUnits.length; i++) {
      const unit = groundUnits[i];
      const color = resolveOwnerColor(
        unit.owner,
        options.ownerColors,
        options.playerColor,
        options.opponentColor
      );
      this.drawUnit(
        ctx,
        unit,
        theme,
        color,
        options.timeSec,
        options.nowMs,
        false,
        options.map.tileSize,
        options.playerEconomy
      );
    }

    for (let i = 0; i < airUnits.length; i++) {
      const unit = airUnits[i];
      const color = resolveOwnerColor(
        unit.owner,
        options.ownerColors,
        options.playerColor,
        options.opponentColor
      );
      this.drawUnit(
        ctx,
        unit,
        theme,
        color,
        options.timeSec,
        options.nowMs,
        true,
        options.map.tileSize,
        options.playerEconomy
      );
    }
  }

  /**
   * Zeichnet alle gestrichelten Fahrtwege ausgewählter Einheiten gebündelt pro Teamfarbe
   * in einem einzigen beginPath()/stroke()-Durchlauf (spart massiv Draw-Calls bei 12+ Drohnen).
   */
  private drawUnitPathsBatched(
    ctx: CanvasRenderingContext2D,
    units: UnitEntity[],
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    timeSec: number
  ): void {
    const playerMoving: UnitEntity[] = [];
    const opponentMoving: UnitEntity[] = [];

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u.selected || u.path.length === 0) continue;
      if (u.owner === 'player') playerMoving.push(u);
      else opponentMoving.push(u);
    }

    if (playerMoving.length === 0 && opponentMoving.length === 0) return;

    ctx.save();
    if (playerMoving.length > 0) {
      this.strokePathGroup(ctx, playerMoving, playerColor, timeSec);
    }
    if (opponentMoving.length > 0) {
      this.strokePathGroup(ctx, opponentMoving, opponentColor, timeSec);
    }
    ctx.restore();
  }

  private strokePathGroup(
    ctx: CanvasRenderingContext2D,
    group: UnitEntity[],
    color: TeamColorPreset,
    timeSec: number
  ): void {
    // 1. Gemeinsamer Linienpfad für alle Einheiten der Gruppe
    ctx.beginPath();
    for (let i = 0; i < group.length; i++) {
      const unit = group[i];
      ctx.moveTo(unit.x, unit.y);
      for (let w = 0; w < unit.path.length; w++) {
        ctx.lineTo(unit.path[w].x, unit.path[w].y);
      }
    }

    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -timeSec * 32;
    ctx.strokeStyle = 'rgba(11, 15, 23, 0.55)';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    ctx.strokeStyle = color.highlight;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Gemeinsamer Zielpunkt-Pfad für alle Endpunkte
    ctx.beginPath();
    for (let i = 0; i < group.length; i++) {
      const goal = group[i].path[group[i].path.length - 1];
      ctx.moveTo(goal.x + 4.5, goal.y);
      ctx.arc(goal.x, goal.y, 4.5, 0, Math.PI * 2);
    }
    ctx.fillStyle = color.highlight;
    ctx.fill();
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  private drawSelectionRingsBatched(
    ctx: CanvasRenderingContext2D,
    selectedUnits: UnitEntity[],
    playerColor: TeamColorPreset,
    timeSec: number
  ): void {
    const pulse = 1 + 0.06 * Math.sin(timeSec * 6);
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < selectedUnits.length; i++) {
      const u = selectedUnits[i];
      const r = (getUnitVisualRadius(u.type) + 6) * pulse;
      ctx.moveTo(u.x + r, u.y);
      ctx.arc(u.x, u.y, r, 0, Math.PI * 2);
    }
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 4.5;
    ctx.stroke();

    ctx.strokeStyle = playerColor.highlight;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }

  private drawFeedbacks(
    ctx: CanvasRenderingContext2D,
    feedbacks: TargetFeedback[],
    playerColor: TeamColorPreset,
    nowMs: number
  ): void {
    if (feedbacks.length === 0) return;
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
    isAir: boolean,
    tileSize: number,
    playerEconomy?: PlayerEconomy
  ): void {
    const radius = getUnitVisualRadius(unit.type);
    const stealthAlpha = unit.stealthed ? (unit.detectedByEnemy ? 0.78 : 0.54) : 1.0;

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
    ctx.globalAlpha = stealthAlpha;
    ctx.translate(unit.x, unit.y);
    if (isAir) ctx.scale(hoverScale, hoverScale);
    drawUnitSprite(ctx, unit, radius, color, timeSec);
    ctx.restore();

    // Kurzer Treffer-Blitz
    if (nowMs - unit.lastDamagedAtMs < 110) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.arc(unit.x, unit.y, radius * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    // Energieschild, Tarnstatus & Kinetik/Energie-Status
    drawUnitShieldAndStatus(ctx, unit, radius, color, timeSec, nowMs, tileSize);

    // Fracht-Badge für Transporter & 2v2 Team-Versorgungstransporter
    let badgeText = '';
    if (unit.type === 'team_supply_transporter' && unit.supply) {
      if (unit.supply.cargoKind === 'metal') badgeText = `${unit.supply.amount} M`;
      else if (unit.supply.cargoKind === 'he3') badgeText = `${unit.supply.amount} ³He`;
      else badgeText = `⚡+${unit.supply.amount}`;
    } else {
      const cap = getTransportCapacityInfo(
        unit,
        unit.owner === 'player' ? playerEconomy : undefined
      );
      if (cap.isTransport) {
        if (unit.orbital?.hasMoonHqKit) {
          badgeText =
            unit.orbital.deployingHqSec !== null
              ? `AP ${Math.ceil(unit.orbital.deployingHqSec)}s`
              : 'AP-KIT';
        } else if ((unit.orbital?.metalCargo ?? 0) > 0) {
          badgeText = `${unit.orbital!.metalCargo} M`;
        } else if ((unit.orbital?.he3Cargo ?? 0) > 0) {
          badgeText = `${unit.orbital!.he3Cargo} ³He`;
        } else if (cap.usedSlots > 0) {
          badgeText = `${cap.usedSlots}/${cap.maxSlots}`;
        }
      }
    }
    if (badgeText) {
      ctx.fillStyle = 'rgba(11, 15, 23, 0.88)';
      ctx.fillRect(unit.x - 24, unit.y + radius + 3, 48, 13);
      ctx.strokeStyle = color.highlight;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(unit.x - 24, unit.y + radius + 3, 48, 13);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '700 9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeText, unit.x, unit.y + radius + 9.5);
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
  }
}
