import { TACTICAL_COLORS, type PlanetTheme, type TeamColorPreset } from '../config/themes';
import {
  hasGlobalBuildingExtension,
  hasRecruitmentRegenExtension,
  hasTurretWeaponTypeExtension
} from '../simulation/combatSystems';
import {
  getEffectiveTurretMode,
  isSwitchableTurret
} from '../simulation/reactorAndTurretMechanics';
import type { BuildingEntity, GameMapData, PlacementPreviewState, PlayerEconomy } from '../types/game';
import { drawBaseArtilleryOverlay } from './artilleryRenderer';
import {
  drawBuildingProgressBar,
  drawLevelRankBars,
  drawManualRepairOverlay,
  drawReactorStatusOverlay,
  drawRecruitmentRegenOverlay,
  drawTurretModeOverlay,
  drawWallSelfRepairOverlay
} from './buildingOverlays';
import { drawEarthBuildingSprite } from './buildingSprites';
import { drawPlacementPreview } from './placementPreviewRenderer';
import { drawBuildingShieldAndWeaponMode } from './shieldAndStealthOverlays';
import { drawHqDualTurret } from './specialBuildingSprites';

/**
 * Zeichnet alle Gebäude (HQs & platzierte Erd-Gebäude) inkl. Baugerüst,
 * Produktions-Fortschrittsbalken, Auswahlrahmen, Sammelpunkt & Platzierungsvorschau.
 */
export class StructureRenderer {
  private hazardPattern: CanvasPattern | null = null;

  drawBuilding(
    ctx: CanvasRenderingContext2D,
    building: BuildingEntity,
    ts: number,
    theme: PlanetTheme,
    color: TeamColorPreset,
    timeSec: number,
    isSelected: boolean,
    isLowPower: boolean,
    reactorProtected = false,
    ownerEconomy?: PlayerEconomy
  ): void {
    this.ensureHazardPattern(ctx);

    const x = building.footprint.minX * ts;
    const y = building.footprint.minY * ts;
    const w = building.widthTiles * ts;
    const h = building.heightTiles * ts;

    ctx.save();
    ctx.fillStyle = theme.shadowColor;
    ctx.fillRect(x + 5, y + 6, w, h);

    if (building.status === 'constructing') {
      ctx.globalAlpha = 0.58;
    }

    if (building.type === 'hq') {
      this.drawHqSprite(ctx, x, y, w, color, timeSec, building.turretAngle);
    } else {
      const spriteType = isSwitchableTurret(building.type)
        ? getEffectiveTurretMode(building) === 'air'
          ? 'turret_aa'
          : 'turret_ground'
        : building.type;
      drawEarthBuildingSprite(
        ctx,
        spriteType,
        x,
        y,
        w,
        h,
        color,
        this.hazardPattern,
        timeSec,
        isLowPower,
        building.turretAngle
      );
    }

    ctx.globalAlpha = 1;

    // 90°-Top-Down Gebäudestufe (1–3 Rang-Balken), Mauer-Selbstreparatur, Reaktor-, Turm- & Regen-Overlays
    if (building.status === 'completed') {
      drawLevelRankBars(ctx, x, y, w, building.level ?? 1, color);
      if (building.type === 'wall' && hasGlobalBuildingExtension(ownerEconomy, 'wall_self_repair')) {
        drawWallSelfRepairOverlay(ctx, x, y, w, h, timeSec, building.hp < building.maxHp, isLowPower);
      } else if (building.type === 'reactor') {
        drawReactorStatusOverlay(ctx, building, x, y, w, h, timeSec, reactorProtected);
      } else if (isSwitchableTurret(building.type)) {
        drawTurretModeOverlay(ctx, building, x, y, w, h, timeSec);
      } else if (hasRecruitmentRegenExtension(ownerEconomy, building.type)) {
        drawRecruitmentRegenOverlay(ctx, x, y, w, h, ts, timeSec, isSelected);
      }
    }

    if (building.repairActive) {
      drawManualRepairOverlay(ctx, x, y, w, h, timeSec);
    }

    // HP-Balken bei beschädigten oder ausgewählten Gebäuden (docs/05 Abschnitt 4)
    if (building.hp < building.maxHp || isSelected) {
      const hpRatio = Math.max(0, Math.min(1, building.hp / building.maxHp));
      const hpColor =
        hpRatio > 0.55 ? '#22C55E' : hpRatio > 0.25 ? '#F59E0B' : '#EF4444';
      drawBuildingProgressBar(ctx, x + 4, y - 9, w - 8, 5, hpRatio, hpColor);
    }

    // Energieschild-Rahmen, Schildbalken & Waffentyp-Anzeige
    const weaponTypeUnlocked = hasTurretWeaponTypeExtension(ownerEconomy, building.type);
    drawBuildingShieldAndWeaponMode(
      ctx,
      building,
      x,
      y,
      w,
      h,
      timeSec,
      isSelected,
      weaponTypeUnlocked
    );

    // ³He-Extraktor: Katapult-Ladebalken
    if (building.type === 'he3_extractor' && building.status === 'completed') {
      const ratio = Math.min(1, building.catapultTimerSec / 30);
      drawBuildingProgressBar(ctx, x + 6, y + h + 3, w - 12, 5, ratio, '#22D3EE');
    }

    // Basis-Artillerie: Lade-/Cooldown-Anzeige & Feuerbereit-Warnring
    if (building.type === 'base_artillery' && building.status === 'completed') {
      drawBaseArtilleryOverlay(ctx, building, x, y, w, h, timeSec);
    }

    if (building.status === 'constructing') {
      const ratio =
        building.buildTimeSec > 0
          ? Math.min(1, building.buildProgressSec / building.buildTimeSec)
          : 1;

      ctx.strokeStyle = color.highlight;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
      ctx.setLineDash([]);

      drawBuildingProgressBar(
        ctx,
        x + 6,
        y + h * 0.5 - 5,
        w - 12,
        10,
        ratio,
        color.highlight,
        `${Math.round(ratio * 100)}%`
      );
    }

    if (building.status === 'completed' && building.productionQueue.length > 0) {
      const front = building.productionQueue[0];
      const ratio = Math.min(1, front.elapsedSec / Math.max(0.1, front.totalTimeSec));
      drawBuildingProgressBar(
        ctx,
        x + 6,
        y - 18,
        w - 12,
        7,
        ratio,
        color.highlight,
        building.productionQueue.length > 1 ? `×${building.productionQueue.length}` : undefined
      );
    }

    if (building.status === 'completed' && building.upgradingToLevel !== null && building.upgradeTimeSec > 0) {
      const ratio = Math.min(1, building.upgradeProgressSec / building.upgradeTimeSec);
      drawBuildingProgressBar(
        ctx,
        x + 4,
        y + h - 14,
        w - 8,
        9,
        ratio,
        '#F59E0B',
        `ST.${building.upgradingToLevel} ${Math.round(ratio * 100)}%`
      );
    }

    if (building.sellingRemainingSec !== null) {
      ctx.fillStyle = 'rgba(230, 57, 70, 0.88)';
      ctx.fillRect(x + 4, y + h * 0.5 - 9, w - 8, 18);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`ABRISS ${building.sellingRemainingSec.toFixed(1)}s`, x + w * 0.5, y + h * 0.5);
    }

    if (isSelected) {
      this.drawSelectionAndRally(ctx, building, x, y, w, h, color, timeSec);
    }

    ctx.restore();
  }

  renderPlacementPreview(
    ctx: CanvasRenderingContext2D,
    preview: PlacementPreviewState,
    map: GameMapData,
    ts: number,
    playerColor: TeamColorPreset,
    timeSec: number,
    zoom: number
  ): void {
    this.ensureHazardPattern(ctx);
    drawPlacementPreview(ctx, preview, map, ts, playerColor, this.hazardPattern, timeSec, zoom);
  }

  private drawSelectionAndRally(
    ctx: CanvasRenderingContext2D,
    building: BuildingEntity,
    x: number,
    y: number,
    w: number,
    h: number,
    color: TeamColorPreset,
    timeSec: number
  ): void {
    const pulse = 0.75 + 0.25 * Math.sin(timeSec * 6);
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 5;
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);

    ctx.strokeStyle = color.highlight;
    ctx.globalAlpha = pulse;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
    ctx.globalAlpha = 1;

    if (!building.rallyPoint) return;

    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const rx = building.rallyPoint.x;
    const ry = building.rallyPoint.y;

    ctx.strokeStyle = 'rgba(11, 15, 23, 0.65)';
    ctx.lineWidth = 4.2;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -timeSec * 24;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(rx, ry);
    ctx.stroke();

    ctx.strokeStyle = color.highlight;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = color.highlight;
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, ry - 9);
    ctx.lineTo(rx + 9, ry);
    ctx.lineTo(rx, ry + 9);
    ctx.lineTo(rx - 9, ry);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private drawHqSprite(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    color: TeamColorPreset,
    timeSec: number,
    turretAngle: number
  ): void {
    const cx = x + size * 0.5;
    const cy = y + size * 0.5;
    const pad = Math.max(3, size * 0.018);

    // Gepanzerte 5×5-Grundplatte
    ctx.fillStyle = TACTICAL_COLORS.hullDark;
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 3.2;
    ctx.fillRect(x + pad, y + pad, size - pad * 2, size - pad * 2);
    ctx.strokeRect(x + pad, y + pad, size - pad * 2, size - pad * 2);

    // Nord- & Süd-Warnstreifen sowie West-/Ost-Anflugmarkierungen
    const stripH = Math.max(10, size * 0.06);
    if (this.hazardPattern) {
      ctx.fillStyle = this.hazardPattern;
      ctx.fillRect(x + size * 0.16, y + pad + 3, size * 0.68, stripH);
      ctx.fillRect(x + size * 0.16, y + size - pad - stripH - 3, size * 0.68, stripH);
    }

    // Inneres Kommandodeck (abgeschrägte gepanzerte Plattform)
    const deckInset = size * 0.11;
    ctx.fillStyle = TACTICAL_COLORS.hullMid;
    ctx.fillRect(x + deckInset, y + deckInset + 4, size - deckInset * 2, size - deckInset * 2 - 8);
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2.4;
    ctx.strokeRect(x + deckInset, y + deckInset + 4, size - deckInset * 2, size - deckInset * 2 - 8);

    // Energieleitungen von den 4 Eck-Bastionen zum zentralen Reaktorkern
    ctx.strokeStyle = color.primary;
    ctx.lineWidth = Math.max(3, size * 0.022);
    ctx.beginPath();
    ctx.moveTo(x + size * 0.19, y + size * 0.19);
    ctx.lineTo(x + size * 0.81, y + size * 0.81);
    ctx.moveTo(x + size * 0.81, y + size * 0.19);
    ctx.lineTo(x + size * 0.19, y + size * 0.81);
    ctx.stroke();

    // 4 gepanzerte Eck-Bastionen / Reaktorkuppeln
    const cornerOff = size * 0.175;
    const bastionR = size * 0.095;
    for (const [bx, by] of [
      [x + cornerOff, y + cornerOff],
      [x + size - cornerOff, y + cornerOff],
      [x + cornerOff, y + size - cornerOff],
      [x + size - cornerOff, y + size - cornerOff]
    ]) {
      ctx.fillStyle = TACTICAL_COLORS.hullLight;
      ctx.beginPath();
      ctx.arc(bx, by, bastionR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = TACTICAL_COLORS.outline;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.strokeStyle = color.glow;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(bx, by, bastionR * 0.64, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = TACTICAL_COLORS.outline;
      ctx.beginPath();
      ctx.arc(bx, by, bastionR * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Seitliche Kommando-Module links & rechts
    const wingW = size * 0.11;
    const wingH = size * 0.34;
    ctx.fillStyle = TACTICAL_COLORS.hullLight;
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2;
    ctx.fillRect(x + size * 0.05, cy - wingH * 0.5, wingW, wingH);
    ctx.strokeRect(x + size * 0.05, cy - wingH * 0.5, wingW, wingH);
    ctx.fillRect(x + size * 0.95 - wingW, cy - wingH * 0.5, wingW, wingH);
    ctx.strokeRect(x + size * 0.95 - wingW, cy - wingH * 0.5, wingW, wingH);
    ctx.fillStyle = color.highlight;
    ctx.fillRect(x + size * 0.05 + 3, cy - wingH * 0.36, wingW - 6, 4);
    ctx.fillRect(x + size * 0.95 - wingW + 3, cy - wingH * 0.36, wingW - 6, 4);

    // Zentraler verstärkter Kommandosockel mit Teamfarben-Kern
    const coreHalf = size * 0.23;
    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 3.5);
    ctx.fillStyle = TACTICAL_COLORS.outline;
    ctx.fillRect(cx - coreHalf, cy - coreHalf, coreHalf * 2, coreHalf * 2);
    ctx.fillStyle = color.primary;
    ctx.globalAlpha = pulse * 0.6;
    ctx.fillRect(cx - coreHalf + 5, cy - coreHalf + 5, coreHalf * 2 - 10, coreHalf * 2 - 10);
    ctx.globalAlpha = 1;

    // Integrierter Boden-/Luft-Geschützturm (2× Stärke) zentral auf dem 5×5 HQ
    drawHqDualTurret(ctx, cx, cy, size * 0.19, color, turretAngle);

    ctx.fillStyle = color.highlight;
    ctx.font = `800 ${Math.max(11, Math.round(size * 0.065))}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HQ', cx, y + size - pad - stripH * 0.5 - 3);
  }

  private ensureHazardPattern(ctx: CanvasRenderingContext2D): void {
    if (this.hazardPattern) return;
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 16;
    pCanvas.height = 16;
    const pCtx = pCanvas.getContext('2d')!;
    pCtx.fillStyle = TACTICAL_COLORS.hazardDark;
    pCtx.fillRect(0, 0, 16, 16);
    pCtx.strokeStyle = TACTICAL_COLORS.hazardYellow;
    pCtx.lineWidth = 5;
    pCtx.beginPath();
    pCtx.moveTo(-4, 16);
    pCtx.lineTo(16, -4);
    pCtx.moveTo(4, 20);
    pCtx.lineTo(20, 4);
    pCtx.stroke();
    this.hazardPattern = ctx.createPattern(pCanvas, 'repeat');
  }
}
