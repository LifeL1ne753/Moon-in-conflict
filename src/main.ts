import './ui/styles.css';

import { Camera2D } from './camera/camera';
import { getUnitDefinition, UNIT_DISPLAY_NAMES, type UnitTypeId } from './config';
import { getOpponentColor, TEAM_COLOR_PRESETS } from './config/themes';
import { InputController } from './input/inputController';
import { generateGameMap } from './map/mapGenerator';
import { AStarPathfinder } from './pathfinding/astar';
import { MinimapRenderer } from './render/minimapRenderer';
import { TerrainRenderer } from './render/terrainRenderer';
import { UnitRenderer } from './render/unitRenderer';
import { createInitialTestUnits, issueMoveOrder, updateUnits } from './simulation/units';
import type { PlanetId, TargetFeedback, TeamColorId, UnitEntity, Vec2 } from './types/game';
import { HudController } from './ui/hud';

function bootstrap(): void {
  const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  const ctx = gameCanvas.getContext('2d')!;

  // 1. Karte (200×150) & Min-Heap A* Pathfinding initialisieren
  const map = generateGameMap();
  const pathfinder = new AStarPathfinder(map);
  const units: UnitEntity[] = createInitialTestUnits(map);
  const feedbacks: TargetFeedback[] = [];

  // 2. Kamera auf Spieler-HQ (links unten bei (30, 119)) zentrieren
  const playerHq = map.hqs.find((h) => h.owner === 'player')!;
  const opponentHq = map.hqs.find((h) => h.owner === 'opponent')!;
  const startWorldX = (playerHq.centerTile.tx + 6) * map.tileSize;
  const startWorldY = (playerHq.centerTile.ty - 2) * map.tileSize;

  const camera = new Camera2D(map.worldWidth, map.worldHeight, startWorldX, startWorldY);

  // 3. Laufzeit-Ansichtsstatus
  let activePlanet: PlanetId = 'earth';
  let playerColorId: TeamColorId = 'cyan';
  let showGrid = true;

  // 4. Renderer
  const terrainRenderer = new TerrainRenderer();
  const unitRenderer = new UnitRenderer();
  const minimapRenderer = new MinimapRenderer(minimapCanvas, map, camera);

  // 5. Auswahl-Hilfsfunktionen
  const getSelectedUnits = (): UnitEntity[] => units.filter((u) => u.selected);

  const syncSelectionHud = (): void => {
    hud.updateSelection(getSelectedUnits());
  };

  const deselectAll = (): void => {
    let changed = false;
    for (const u of units) {
      if (u.selected) {
        u.selected = false;
        changed = true;
      }
    }
    if (changed) {
      syncSelectionHud();
    }
  };

  const selectSingleUnit = (target: UnitEntity): void => {
    for (const u of units) {
      u.selected = u.id === target.id;
    }
    syncSelectionHud();
  };

  const selectAllVisibleOfType = (type: UnitTypeId): void => {
    let selectedCount = 0;
    for (const u of units) {
      const def = getUnitDefinition(u.type);
      const match =
        u.owner === 'player' &&
        def.controllable &&
        u.type === type &&
        camera.isWorldPointVisible(u.x, u.y, 12);
      u.selected = match;
      if (match) selectedCount++;
    }
    syncSelectionHud();
    if (selectedCount > 0) {
      hud.showToast(`${selectedCount}× ${UNIT_DISPLAY_NAMES[type]} im Sichtfeld ausgewählt`, 'info');
    }
  };

  const handleMoveCommand = (worldPos: Vec2): void => {
    const selected = getSelectedUnits();
    if (selected.length === 0) return;

    const result = issueMoveOrder(selected, worldPos, map, pathfinder);
    const now = performance.now();

    if (result.blockedGroundCount > 0 && result.movedCount === 0) {
      feedbacks.push({
        x: worldPos.x,
        y: worldPos.y,
        createdAt: now,
        durationMs: 650,
        kind: 'blocked'
      });
      hud.showToast('Blockiertes Feld (Berg / Gebäude) – Bodentruppen bleiben stehen', 'danger');
      return;
    }

    if (result.movedCount > 0) {
      feedbacks.push({
        x: worldPos.x,
        y: worldPos.y,
        createdAt: now,
        durationMs: 550,
        kind: 'valid'
      });
    }

    if (result.blockedGroundCount > 0) {
      hud.showToast(
        'Lufteinheiten fliegen zum Ziel – Bodentruppen können blockiertes Feld nicht betreten',
        'danger'
      );
    }
  };

  // 6. HUD initialisieren
  const hud = new HudController({
    onPlanetChange: (planet) => {
      activePlanet = planet;
      hud.setPlanet(planet);
    },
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
    onSelectVisibleType: (type) => selectAllVisibleOfType(type),
    onDeselect: () => deselectAll()
  });

  hud.setPlanet(activePlanet);
  hud.setTeamColor(playerColorId);
  hud.setGridVisible(showGrid);
  syncSelectionHud();

  // 7. Touch-, Maus- & Tastatur-Eingabe-Controller
  const input = new InputController(gameCanvas, camera, {
    getUnits: () => units,
    onSingleSelect: selectSingleUnit,
    onSelectVisibleType: selectAllVisibleOfType,
    onMoveCommand: handleMoveCommand,
    onDeselect: deselectAll
  });

  // 8. Canvas-Resize mit DPR-Deckelung (max. 2)
  const resizeCanvas = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.resize(width, height);
    gameCanvas.width = Math.round(width * camera.dpr);
    gameCanvas.height = Math.round(height * camera.dpr);
  };
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  // 9. Hauptschleife (60 FPS, Frame-budgetiertes A*, Viewport-Culling)
  let lastFrameMs = performance.now();

  const frame = (nowMs: number): void => {
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    const timeSec = nowMs * 0.001;

    input.updateKeyboardPan(dtSec);
    camera.update(dtSec);
    pathfinder.processFrameBudget();
    updateUnits(units, dtSec, map.tileSize);

    // Abgelaufene Ziel-Feedback-Ringe bereinigen
    for (let i = feedbacks.length - 1; i >= 0; i--) {
      if (nowMs - feedbacks[i].createdAt > feedbacks[i].durationMs) {
        feedbacks.splice(i, 1);
      }
    }

    const playerColor = TEAM_COLOR_PRESETS[playerColorId];
    const opponentColor = getOpponentColor(playerColorId);

    // Spielfeld zeichnen
    ctx.setTransform(camera.dpr, 0, 0, camera.dpr, 0, 0);
    ctx.fillStyle = '#0B0F17';
    ctx.fillRect(0, 0, camera.viewportWidth, camera.viewportHeight);

    ctx.save();
    ctx.translate(camera.viewportWidth * 0.5, camera.viewportHeight * 0.5);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    terrainRenderer.render(ctx, map, camera, {
      planet: activePlanet,
      showGrid,
      playerColor,
      opponentColor,
      timeSec
    });

    unitRenderer.render(ctx, units, feedbacks, camera, {
      planet: activePlanet,
      playerColor,
      opponentColor,
      timeSec,
      nowMs
    });

    ctx.restore();

    // Minimap & Zoom-Anzeige aktualisieren
    minimapRenderer.render(activePlanet, playerColor, opponentColor, units);
    hud.setZoomPercent(camera.zoom);

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

bootstrap();
