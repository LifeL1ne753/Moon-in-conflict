import './ui/styles.css';
import './ui/buildMenu.css';

import { Camera2D } from './camera/camera';
import { getOpponentColor, TEAM_COLOR_PRESETS } from './config/themes';
import { InputController } from './input/inputController';
import { MinimapRenderer } from './render/minimapRenderer';
import { TerrainRenderer } from './render/terrainRenderer';
import { UnitRenderer } from './render/unitRenderer';
import { GameSession } from './simulation/gameSession';
import type { TeamColorId } from './types/game';
import { BuildMenuController } from './ui/buildMenu';
import { HudController } from './ui/hud';

function bootstrap(): void {
  const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  const ctx = gameCanvas.getContext('2d')!;

  let hud!: HudController;
  const session = new GameSession((msg, variant) => hud.showToast(msg, variant));
  const { map } = session;

  // Kamera auf Spieler-HQ (links unten bei (30, 119)) zentrieren
  const playerHq = map.hqs.find((h) => h.owner === 'player')!;
  const opponentHq = map.hqs.find((h) => h.owner === 'opponent')!;
  const camera = new Camera2D(
    map.worldWidth,
    map.worldHeight,
    (playerHq.centerTile.tx + 6) * map.tileSize,
    (playerHq.centerTile.ty - 2) * map.tileSize
  );

  let playerColorId: TeamColorId = 'cyan';
  let showGrid = true;

  const terrainRenderer = new TerrainRenderer();
  const unitRenderer = new UnitRenderer();
  const minimapRenderer = new MinimapRenderer(minimapCanvas, map, camera);

  const syncSelectionHud = (): void => {
    hud.updateSelection(
      session.getSelectedUnits(),
      session.getSelectedBuilding(),
      session.economies.player
    );
  };

  const buildMenu = new BuildMenuController({
    onSelectBuildingToPlace: (type) => {
      session.startPlacement(type, { x: camera.x, y: camera.y });
      syncSelectionHud();
    },
    onConfirmPlacement: () => {
      session.confirmPlacement();
      syncSelectionHud();
    },
    onCancelPlacement: () => {
      session.cancelPlacement();
      syncSelectionHud();
    }
  });

  hud = new HudController({
    onColorChange: (color) => {
      playerColorId = color;
      hud.setTeamColor(color);
    },
    onToggleGrid: () => {
      showGrid = !showGrid;
      hud.setGridVisible(showGrid);
    },
    onZoomIn: () => camera.zoomByStep(1),
    onZoomOut: () => camera.zoomByStep(-1),
    onJumpHq: () =>
      camera.jumpToWorld(
        (playerHq.centerTile.tx + 0.5) * map.tileSize,
        (playerHq.centerTile.ty + 0.5) * map.tileSize
      ),
    onJumpCenter: () => camera.jumpToWorld(map.worldWidth * 0.5, map.worldHeight * 0.5),
    onJumpEnemyHq: () =>
      camera.jumpToWorld(
        (opponentHq.centerTile.tx + 0.5) * map.tileSize,
        (opponentHq.centerTile.ty + 0.5) * map.tileSize
      ),
    onSelectVisibleType: (type) => {
      session.selectAllVisibleOfType(type, (wx, wy) => camera.isWorldPointVisible(wx, wy, 12));
      syncSelectionHud();
    },
    onDeselect: () => {
      session.deselectAll();
      syncSelectionHud();
    },
    onEnqueueUnit: (buildingId, unitType) => {
      session.enqueueUnit(buildingId, unitType);
      syncSelectionHud();
    },
    onCancelQueueItem: (buildingId, queueIndex) => {
      session.cancelQueue(buildingId, queueIndex);
      syncSelectionHud();
    },
    onToggleHarvesterRespawn: (buildingId) => {
      session.toggleHarvesterRespawn(buildingId);
      syncSelectionHud();
    },
    onToggleSellBuilding: (buildingId) => {
      session.toggleSellBuilding(buildingId);
      syncSelectionHud();
    }
  });

  hud.setTeamColor(playerColorId);
  hud.setGridVisible(showGrid);
  syncSelectionHud();

  const input = new InputController(gameCanvas, camera, {
    getUnits: () => session.units,
    getBuildings: () => session.buildings,
    getTileSize: () => map.tileSize,
    isPlacementActive: () => session.placementType !== null,
    isProductionBuildingSelected: () => session.isProductionBuildingSelected(),
    onPlacementTap: (worldPos) => session.setPlacementFromWorldTap(worldPos),
    onSingleSelectUnit: (u) => {
      session.selectSingleUnit(u);
      syncSelectionHud();
    },
    onSelectVisibleType: (type) => {
      session.selectAllVisibleOfType(type, (wx, wy) => camera.isWorldPointVisible(wx, wy, 12));
      syncSelectionHud();
    },
    onSelectBuilding: (b) => {
      session.selectBuilding(b);
      syncSelectionHud();
    },
    onSetRallyPoint: (worldPos) => session.setRallyPoint(worldPos, performance.now()),
    onMoveCommand: (worldPos) => session.issueMove(worldPos, performance.now()),
    onDeselect: () => {
      session.deselectAll();
      syncSelectionHud();
    }
  });

  const resizeCanvas = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.resize(width, height);
    gameCanvas.width = Math.round(width * camera.dpr);
    gameCanvas.height = Math.round(height * camera.dpr);
  };
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  let lastFrameMs = performance.now();

  const frame = (nowMs: number): void => {
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    const timeSec = nowMs * 0.001;

    input.updateKeyboardPan(dtSec);
    camera.update(dtSec);
    session.step(dtSec, nowMs);

    const placementPreview = session.getPlacementPreview();
    const playerColor = TEAM_COLOR_PRESETS[playerColorId];
    const opponentColor = getOpponentColor(playerColorId);

    ctx.setTransform(camera.dpr, 0, 0, camera.dpr, 0, 0);
    ctx.fillStyle = '#0B0F17';
    ctx.fillRect(0, 0, camera.viewportWidth, camera.viewportHeight);

    ctx.save();
    ctx.translate(camera.viewportWidth * 0.5, camera.viewportHeight * 0.5);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    terrainRenderer.render(ctx, map, camera, {
      planet: 'earth',
      showGrid,
      playerColor,
      opponentColor,
      timeSec,
      nowMs,
      buildings: session.buildings,
      selectedBuildingId: session.selectedBuildingId,
      placementPreview,
      floatingTexts: session.floatingTexts,
      playerLowPower: session.economies.player.isLowPower,
      opponentLowPower: session.economies.opponent.isLowPower
    });

    unitRenderer.render(ctx, session.units, session.feedbacks, camera, {
      planet: 'earth',
      playerColor,
      opponentColor,
      timeSec,
      nowMs
    });

    ctx.restore();

    minimapRenderer.render('earth', playerColor, opponentColor, session.buildings, session.units);
    hud.setZoomPercent(camera.zoom);
    hud.updateEconomy(session.economies.player);
    buildMenu.sync(session.buildings, session.economies.player, placementPreview);

    if (
      session.selectedBuildingId !== null ||
      session.units.some((u) => u.selected && u.type === 'ore_harvester')
    ) {
      syncSelectionHud();
    }

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

bootstrap();
