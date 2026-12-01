import './ui/styles.css';
import './ui/buildMenu.css';
import './ui/overlays.css';

import { Camera2D } from './camera/camera';
import { getOpponentColor, TEAM_COLOR_PRESETS } from './config/themes';
import { InputController } from './input/inputController';
import { CombatRenderer } from './render/combatRenderer';
import { FogRenderer } from './render/fogRenderer';
import { MinimapRenderer } from './render/minimapRenderer';
import { OrbitView3D } from './render/orbitView3d';
import { TerrainRenderer } from './render/terrainRenderer';
import { UnitRenderer } from './render/unitRenderer';
import { GameSession } from './simulation/gameSession';
import type { PlanetId, TeamColorId } from './types/game';
import { BuildMenuController } from './ui/buildMenu';
import { HudController } from './ui/hud';

interface SavedCameraView {
  x: number;
  y: number;
  zoom: number;
}

function bootstrap(): void {
  const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  const ctx = gameCanvas.getContext('2d')!;

  let hud!: HudController;
  let session = new GameSession((msg, variant) => hud.showToast(msg, variant));

  const getStartCameraViews = (s: GameSession): Record<PlanetId, SavedCameraView> => {
    const earthMap = s.planets.earth.map;
    const playerHq = earthMap.hqs.find((h) => h.owner === 'player')!;
    return {
      earth: {
        x: (playerHq.centerTile.tx + 6) * earthMap.tileSize,
        y: (playerHq.centerTile.ty - 2) * earthMap.tileSize,
        zoom: 0.85
      },
      moon: {
        x: 34 * earthMap.tileSize,
        y: 116 * earthMap.tileSize,
        zoom: 0.78
      }
    };
  };

  let savedViews = getStartCameraViews(session);
  const camera = new Camera2D(
    session.planets.earth.map.worldWidth,
    session.planets.earth.map.worldHeight,
    savedViews.earth.x,
    savedViews.earth.y
  );

  let playerColorId: TeamColorId = 'cyan';
  let showGrid = true;

  const terrainRenderer = new TerrainRenderer();
  const unitRenderer = new UnitRenderer();
  const combatRenderer = new CombatRenderer();
  const fogRenderer = new FogRenderer();
  const minimapRenderer = new MinimapRenderer(minimapCanvas, session.planets.earth.map, camera);

  const syncSelectionHud = (): void => {
    hud.updateSelection(
      session.getSelectedUnits(),
      session.getSelectedBuilding(),
      session.economies.player,
      session.activePlanet
    );
  };

  const switchPlanetView = (targetPlanet: PlanetId): void => {
    if (session.activePlanet === targetPlanet) return;
    savedViews[session.activePlanet] = { x: camera.x, y: camera.y, zoom: camera.zoom };
    const alert = session.planetAlerts[targetPlanet];
    session.switchPlanet(targetPlanet);
    minimapRenderer.setMap(session.getActiveWorld().map);

    const nextView = savedViews[targetPlanet];
    camera.zoom = nextView.zoom;
    if (alert) {
      camera.jumpToWorld(alert.x, alert.y, true);
    } else {
      camera.jumpToWorld(nextView.x, nextView.y, true);
    }
    syncSelectionHud();
  };

  const restartMatch = (): void => {
    session = new GameSession((msg, variant) => hud.showToast(msg, variant));
    savedViews = getStartCameraViews(session);
    minimapRenderer.setMap(session.planets.earth.map);
    camera.zoom = savedViews.earth.zoom;
    camera.jumpToWorld(savedViews.earth.x, savedViews.earth.y, true);
    hud.syncMatchResult(null, 0);
    syncSelectionHud();
    hud.showToast('Neues 1vComputer-Match gestartet', 'info');
  };

  const orbitView = new OrbitView3D({
    onZoomIntoPlanet: (planet) => switchPlanetView(planet),
    onClose: () => {}
  });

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
    onSwitchPlanet: (planet) => switchPlanetView(planet),
    onOpenOrbitView: () => {
      const playerColor = TEAM_COLOR_PRESETS[playerColorId];
      const opponentColor = getOpponentColor(playerColorId);
      void orbitView.open(session, playerColor, opponentColor);
    },
    onToggleGrid: () => {
      showGrid = !showGrid;
      hud.setGridVisible(showGrid);
    },
    onZoomIn: () => camera.zoomByStep(1),
    onZoomOut: () => camera.zoomByStep(-1),
    onJumpHq: () => {
      const world = session.getActiveWorld();
      const ownHq = world.buildings.find((b) => b.owner === 'player' && b.type === 'hq');
      if (ownHq) {
        camera.jumpToWorld(
          (ownHq.footprint.minX + 1.5) * world.map.tileSize,
          (ownHq.footprint.minY + 1.5) * world.map.tileSize
        );
      } else {
        camera.jumpToWorld(30.5 * world.map.tileSize, 119.5 * world.map.tileSize);
      }
    },
    onJumpCenter: () => {
      const { map } = session.getActiveWorld();
      camera.jumpToWorld(map.worldWidth * 0.5, map.worldHeight * 0.5);
    },
    onJumpEnemyHq: () => {
      const world = session.getActiveWorld();
      camera.jumpToWorld(169.5 * world.map.tileSize, 30.5 * world.map.tileSize);
    },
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
    },
    onLoadNearbyTransport: (id) => {
      session.loadNearbyForTransport(id);
      syncSelectionHud();
    },
    onUnloadTransport: (id) => {
      session.unloadTransport(id);
      syncSelectionHud();
    },
    onLoadMoonHqKit: (id) => {
      session.loadMoonHqKit(id);
      syncSelectionHud();
    },
    onLoadHe3Orbital: (id) => {
      session.loadHe3IntoOrbital(id);
      syncSelectionHud();
    },
    onLaunchOrbital: (id) => {
      session.launchOrbital(id);
      syncSelectionHud();
    },
    onDeployMoonHq: (id) => {
      session.deployMoonHq(id);
      syncSelectionHud();
    },
    onRestartMatch: () => restartMatch()
  });

  hud.setTeamColor(playerColorId);
  hud.setGridVisible(showGrid);
  syncSelectionHud();

  const input = new InputController(gameCanvas, camera, {
    getMap: () => session.getActiveWorld().map,
    getUnits: () => session.getActiveWorld().units,
    getBuildings: () => session.getActiveWorld().buildings,
    getPlayerFog: () => session.getActiveWorld().fog.player,
    isEnemyMoonHqRevealed: () => session.isEnemyMoonHqRevealedToPlayer(),
    isPlacementActive: () => session.placementType !== null,
    isUnloadModeActive: () => session.unloadModeTransportId !== null,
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
    onMoveCommand: (worldPos) => {
      session.issueMove(worldPos, performance.now());
      syncSelectionHud();
    },
    onAttackUnit: (enemy) => session.issueAttackEnemyUnit(enemy, performance.now()),
    onAttackBuilding: (enemy) => session.issueAttackEnemyBuilding(enemy, performance.now()),
    onBoardTransport: (t) => session.issueBoardFriendlyTransport(t, performance.now()),
    onDeselect: () => {
      session.deselectAll();
      syncSelectionHud();
    },
    onTogglePlanet: () => switchPlanetView(session.activePlanet === 'earth' ? 'moon' : 'earth')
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

    if (!orbitView.openState) {
      input.updateKeyboardPan(dtSec);
      camera.update(dtSec);
    }

    session.step(dtSec, nowMs);

    const world = session.getActiveWorld();
    const placementPreview = session.getPlacementPreview();
    const playerColor = TEAM_COLOR_PRESETS[playerColorId];
    const opponentColor = getOpponentColor(playerColorId);
    const revealEnemyMoonHq = session.isEnemyMoonHqRevealedToPlayer();

    if (!orbitView.openState) {
      ctx.setTransform(camera.dpr, 0, 0, camera.dpr, 0, 0);
      ctx.fillStyle = '#0B0F17';
      ctx.fillRect(0, 0, camera.viewportWidth, camera.viewportHeight);

      ctx.save();
      ctx.translate(camera.viewportWidth * 0.5, camera.viewportHeight * 0.5);
      ctx.scale(camera.zoom, camera.zoom);
      ctx.translate(-camera.x, -camera.y);

      terrainRenderer.render(ctx, world.map, camera, {
        planet: world.planet,
        showGrid,
        playerColor,
        opponentColor,
        timeSec,
        nowMs,
        buildings: world.buildings,
        selectedBuildingId: session.selectedBuildingId,
        placementPreview,
        floatingTexts: world.floatingTexts,
        playerLowPower: session.economies.player.planets[world.planet].isLowPower,
        opponentLowPower: session.economies.opponent.planets[world.planet].isLowPower,
        playerFog: world.fog.player,
        revealEnemyMoonHq
      });

      unitRenderer.render(ctx, world.units, world.feedbacks, camera, {
        planet: world.planet,
        map: world.map,
        playerFog: world.fog.player,
        playerColor,
        opponentColor,
        timeSec,
        nowMs
      });

      combatRenderer.render(
        ctx,
        world.projectiles,
        world.explosions,
        camera,
        playerColor,
        opponentColor,
        nowMs
      );

      fogRenderer.renderWorld(ctx, world.fog.player, world.map);

      ctx.restore();

      minimapRenderer.render(
        world.planet,
        playerColor,
        opponentColor,
        world.buildings,
        world.units,
        world.fog.player,
        fogRenderer,
        revealEnemyMoonHq
      );
    }

    hud.setZoomPercent(camera.zoom);
    hud.syncPlanetBar(session.activePlanet, session.planetAlerts, session.orbitalMissions);
    hud.updateEconomy(session.economies.player, session.activePlanet);
    hud.syncMatchResult(session.matchResult, session.economies.player.he3TotalHarvested);
    buildMenu.sync(world.planet, world.buildings, session.economies.player, placementPreview);

    if (session.selectedBuildingId !== null || world.units.some((u) => u.selected)) {
      syncSelectionHud();
    }

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

bootstrap();
