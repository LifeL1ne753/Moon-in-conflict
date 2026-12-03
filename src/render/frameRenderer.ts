import type { Camera2D } from '../camera/camera';
import type { EarthContinentId, OwnerColorMap, TeamColorPreset } from '../config/themes';
import {
  renderSelectionOverlay,
  type SelectionOverlayState
} from '../input/lassoGeometry';
import type { ISimulationSession } from '../simulation/sessionInterface';
import { CombatRenderer } from './combatRenderer';
import { FogRenderer } from './fogRenderer';
import { MinimapRenderer } from './minimapRenderer';
import { TerrainRenderer } from './terrainRenderer';
import { UnitRenderer } from './unitRenderer';

export interface SceneFrameParams {
  session: ISimulationSession;
  continent: EarthContinentId;
  showGrid: boolean;
  playerColor: TeamColorPreset;
  opponentColor: TeamColorPreset;
  ownerColors?: OwnerColorMap;
  timeSec: number;
  nowMs: number;
  selectionOverlay?: SelectionOverlayState | null;
}

/**
 * Kapselt den kompletten 2D-Schlachtfeld- und Minimap-Renderpass pro Frame.
 */
export class BattlefieldRenderer {
  private readonly terrainRenderer = new TerrainRenderer();
  private readonly unitRenderer = new UnitRenderer();
  private readonly combatRenderer = new CombatRenderer();
  private readonly fogRenderer = new FogRenderer();
  readonly minimapRenderer: MinimapRenderer;

  constructor(minimapCanvas: HTMLCanvasElement, session: ISimulationSession, camera: Camera2D) {
    this.minimapRenderer = new MinimapRenderer(minimapCanvas, session.planets.earth.map, camera);
  }

  renderFrame(ctx: CanvasRenderingContext2D, camera: Camera2D, params: SceneFrameParams): void {
    const { session, continent, showGrid, playerColor, opponentColor, ownerColors, timeSec, nowMs } = params;
    const world = session.getActiveWorld();
    const placementPreview = session.getPlacementPreview();
    const revealEnemyMoonHq = session.isEnemyMoonHqRevealedToPlayer();

    ctx.setTransform(camera.dpr, 0, 0, camera.dpr, 0, 0);
    ctx.fillStyle = '#0B0F17';
    ctx.fillRect(0, 0, camera.viewportWidth, camera.viewportHeight);

    ctx.save();
    ctx.translate(camera.viewportWidth * 0.5, camera.viewportHeight * 0.5);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    this.terrainRenderer.render(ctx, world.map, camera, {
      planet: world.planet,
      continent,
      showGrid,
      playerColor,
      opponentColor,
      ownerColors,
      timeSec,
      nowMs,
      buildings: world.buildings,
      selectedBuildingId: session.selectedBuildingId,
      placementPreview,
      floatingTexts: world.floatingTexts,
      playerLowPower: session.economies.player.planets[world.planet].isLowPower,
      opponentLowPower: session.economies.opponent.planets[world.planet].isLowPower,
      ownerLowPower: {
        player: session.economies.player.planets[world.planet].isLowPower,
        ally: session.economies.ally.planets[world.planet].isLowPower,
        opponent: session.economies.opponent.planets[world.planet].isLowPower,
        opponent2: session.economies.opponent2.planets[world.planet].isLowPower
      },
      ownerReactorProtected: {
        player: Boolean(session.economies.player.reactorExplosionProtected),
        ally: Boolean(session.economies.ally.reactorExplosionProtected),
        opponent: Boolean(session.economies.opponent.reactorExplosionProtected),
        opponent2: Boolean(session.economies.opponent2.reactorExplosionProtected)
      },
      ownerEconomies: session.economies,
      playerFog: world.fog.player,
      revealEnemyMoonHq
    });

    this.unitRenderer.render(ctx, world.units, world.feedbacks, camera, {
      planet: world.planet,
      continent,
      map: world.map,
      playerFog: world.fog.player,
      playerEconomy: session.economies.player,
      playerColor,
      opponentColor,
      ownerColors,
      timeSec,
      nowMs
    });

    this.combatRenderer.render(
      ctx,
      world.projectiles,
      world.explosions,
      camera,
      playerColor,
      opponentColor,
      nowMs,
      ownerColors
    );

    this.fogRenderer.renderWorld(ctx, world.fog.player, world.map);

    if (params.selectionOverlay) {
      renderSelectionOverlay(
        ctx,
        params.selectionOverlay,
        playerColor,
        camera.zoom,
        timeSec
      );
    }

    ctx.restore();

    this.minimapRenderer.render(
      world.planet,
      playerColor,
      opponentColor,
      world.buildings,
      world.units,
      world.fog.player,
      this.fogRenderer,
      revealEnemyMoonHq,
      continent,
      ownerColors
    );
  }
}
