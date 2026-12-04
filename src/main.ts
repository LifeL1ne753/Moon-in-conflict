import './ui/styles.css';
import './ui/hudDock.css';
import './ui/buildMenu.css';
import './ui/overlays.css';
import './ui/combatAlarm.css';
import './ui/lobby.css';
import './ui/lobbySelectors.css';
import './ui/lobbyRoom.css';
import './ui/teamMenu.css';

import { Camera2D } from './camera/camera';
import {
  getAllyHqJumpTarget,
  getEnemyJumpTarget,
  getOwnHqJumpTarget,
  getStartCameraViews
} from './camera/cameraViews';
import {
  createOwnerColorMap,
  DEFAULT_EARTH_CONTINENT,
  getOpponentColor,
  TEAM_COLOR_PRESETS,
  type EarthContinentId,
  type OwnerColorMap
} from './config/themes';
import { InputController } from './input/inputController';
import type { PauseStatePayload } from './network/protocol';
import { RemoteGameSession } from './network/remoteSession';
import { ServerStatusClient } from './network/serverStatusClient';
import { GameWsClient, type ConnectionState } from './network/wsClient';
import { BattlefieldRenderer } from './render/frameRenderer';
import { OrbitView3D } from './render/orbitView3d';
import { GameSession } from './simulation/gameSession';
import { hasMoonOutpostOrDeploying } from './simulation/orbital';
import type { ISimulationSession } from './simulation/sessionInterface';
import {
  deriveMatchModeFromSlots,
  formatMatchupLabel,
  getTeammatesInActiveSlots,
  getTeamOfOwner,
  mapOwnerToViewerPerspective
} from './simulation/teams';
import type { MatchMode, MatchSlotSetup, OwnerId, PlanetId, TeamColorId } from './types/game';
import { BuildMenuController } from './ui/buildMenu';
import { HudController, type TeamSupplyAllyInfo } from './ui/hud';
import { LobbyController } from './ui/lobbyController';

function bootstrap(): void {
  const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  const ctx = gameCanvas.getContext('2d')!;

  let hud!: HudController;
  let lobby!: LobbyController;
  let input!: InputController;
  let session: ISimulationSession = new GameSession((msg, v) => hud.showToast(msg, v));
  let remoteSession: RemoteGameSession | null = null;
  let activeContinent: EarthContinentId = DEFAULT_EARTH_CONTINENT;
  let activeMode: MatchMode = '1v1';
  let hasAllyInMatch = false;
  let lastLocalSlots: MatchSlotSetup[] = [
    { slot: 'player', kind: 'human', name: 'Du', color: 'cyan' },
    { slot: 'opponent', kind: 'bot', name: 'Bot (Mittel)', color: 'crimson', botDifficulty: 'medium' }
  ];
  let playerColorId: TeamColorId = 'cyan';
  let opponentColorId: TeamColorId = getOpponentColor('cyan').id;
  let ownerColors: OwnerColorMap = createOwnerColorMap(
    TEAM_COLOR_PRESETS[playerColorId],
    TEAM_COLOR_PRESETS[opponentColorId]
  );
  let localSlot: OwnerId = 'player';
  let showGrid = true;
  let inMatch = false;
  let pauseState: PauseStatePayload | null = null;
  let wsConnState: ConnectionState = 'disconnected';

  let savedViews = getStartCameraViews(session, 'player');
  const camera = new Camera2D(
    session.planets.earth.map.worldWidth,
    session.planets.earth.map.worldHeight,
    savedViews.earth.x,
    savedViews.earth.y
  );
  const battlefield = new BattlefieldRenderer(minimapCanvas, session, camera);

  const syncSelectionHud = (nowMs = performance.now()): void => {
    const hasMoonOutpost = hasMoonOutpostOrDeploying(
      'player',
      session.planets.moon.buildings,
      session.planets.moon.units
    );
    const allBuildings = [
      ...session.planets.earth.buildings,
      ...session.planets.moon.buildings
    ];
    hud.updateSelection(
      session.getSelectedUnits(),
      session.getSelectedBuilding(),
      session.economies.player,
      session.activePlanet,
      hasMoonOutpost,
      allBuildings,
      nowMs,
      session.artilleryTargetBuildingId
    );
  };

  const resetCameraToSession = (slot: OwnerId): void => {
    savedViews = getStartCameraViews(session, slot);
    const earthMap = session.planets.earth.map;
    camera.setWorldSize(earthMap.worldWidth, earthMap.worldHeight);
    battlefield.minimapRenderer.setMap(earthMap);
    camera.zoom = savedViews.earth.zoom;
    camera.jumpToWorld(savedViews.earth.x, savedViews.earth.y, true);
  };

  const switchPlanetView = (targetPlanet: PlanetId): void => {
    if (session.activePlanet === targetPlanet) return;
    savedViews[session.activePlanet] = { x: camera.x, y: camera.y, zoom: camera.zoom };
    const alert = session.planetAlerts[targetPlanet];
    session.switchPlanet(targetPlanet);
    const nextMap = session.getActiveWorld().map;
    camera.setWorldSize(nextMap.worldWidth, nextMap.worldHeight);
    battlefield.minimapRenderer.setMap(nextMap);

    const nextView = savedViews[targetPlanet];
    camera.zoom = nextView.zoom;
    camera.jumpToWorld(alert ? alert.x : nextView.x, alert ? alert.y : nextView.y, true);
    syncSelectionHud();
  };

  const startLocalMatch = (slots: MatchSlotSetup[], continent: EarthContinentId): void => {
    wsClient.leaveRoomOrMatch();
    remoteSession = null;
    lastLocalSlots = slots.map((s) => ({ ...s }));
    localSlot = 'player';
    const activeSlots = slots.map((s) => s.slot);
    activeMode = deriveMatchModeFromSlots(activeSlots);
    const allySlot = slots.find((s) => s.slot === 'ally') ?? null;
    const ally2Slot = slots.find((s) => s.slot === 'ally2') ?? null;
    hasAllyInMatch = allySlot !== null || ally2Slot !== null;

    const pSlot = slots.find((s) => s.slot === 'player');
    const oppSlot =
      slots.find((s) => s.slot === 'opponent') ??
      slots.find((s) => s.slot === 'opponent2') ??
      slots.find((s) => s.slot === 'opponent3');
    const opp2Slot = slots.find((s) => s.slot === 'opponent2');
    const opp3Slot = slots.find((s) => s.slot === 'opponent3');

    playerColorId = pSlot?.color ?? 'cyan';
    opponentColorId = oppSlot?.color ?? getOpponentColor(playerColorId).id;
    ownerColors = createOwnerColorMap(
      TEAM_COLOR_PRESETS[playerColorId],
      TEAM_COLOR_PRESETS[opponentColorId],
      TEAM_COLOR_PRESETS[allySlot?.color ?? playerColorId],
      TEAM_COLOR_PRESETS[opp2Slot?.color ?? opponentColorId],
      TEAM_COLOR_PRESETS[ally2Slot?.color ?? allySlot?.color ?? playerColorId],
      TEAM_COLOR_PRESETS[opp3Slot?.color ?? opp2Slot?.color ?? opponentColorId]
    );
    activeContinent = continent;
    pauseState = null;
    inMatch = true;

    session = new GameSession((msg, variant) => hud.showToast(msg, variant), slots, continent);
    resetCameraToSession('player');
    hud.setTeamColor(playerColorId);
    buildMenu.setTeamColor(TEAM_COLOR_PRESETS[playerColorId]);
    const matchup = formatMatchupLabel(activeSlots);
    const localTeam = getTeamOfOwner('player');
    const localAllies: TeamSupplyAllyInfo[] = slots
      .filter((s) => s.slot !== 'player' && getTeamOfOwner(s.slot) === localTeam)
      .map((s) => ({
        playerId: s.slot,
        name: s.name,
        color: ownerColors[s.slot]
      }));
    hud.setMatchContext(
      false,
      null,
      activeContinent,
      activeMode,
      localAllies,
      hasAllyInMatch,
      matchup
    );
    hud.syncPauseState(null, false);
    hud.syncMatchResult(null, 0);
    hud.resetCombatAlarm();
    hud.setMinimapCollapsed(false);
    lobby.hide();
    syncSelectionHud();
    hud.showToast(`Lokales Gefecht (${matchup}) gestartet`, 'info');
  };

  const returnToMainMenu = (): void => {
    if (session.isOnline) wsClient.leaveRoomOrMatch();
    remoteSession = null;
    inMatch = false;
    pauseState = null;
    orbitView.close();
    hud.closeTeamMenu();
    hud.syncPauseState(null, false);
    hud.syncMatchResult(null, 0);
    hud.resetCombatAlarm();
    lobby.showMainMenu();
  };

  const statusClient = new ServerStatusClient((status, conn) => {
    lobby.setServerStatus(status, conn);
  });

  const wsClient = new GameWsClient({
    onConnectionChange: (state) => {
      wsConnState = state;
      lobby.setConnectionBusy(state);
      if (inMatch && session.isOnline) {
        hud.syncPauseState(pauseState, state === 'reconnecting');
      }
    },
    onServerStatus: (status) => lobby.setServerStatus(status, 'online'),
    onRoomJoined: (_roomCode, slot, lobbyState) => {
      localSlot = slot;
      lobby.showRoomLobby(slot, lobbyState);
    },
    onLobbyUpdate: (lobbyState) => lobby.updateLobby(lobbyState),
    onRoomClosed: (reason) => {
      lobby.showMainMenu();
      lobby.showError(reason);
    },
    onMatchStarted: (payload) => {
      localSlot = payload.slot;
      const activeSlots: OwnerId[] =
        payload.activeSlots && payload.activeSlots.length >= 2
          ? payload.activeSlots
          : payload.mode === '3v3'
            ? ['player', 'ally', 'ally2', 'opponent', 'opponent2', 'opponent3']
            : payload.mode === '2v2'
              ? ['player', 'ally', 'opponent', 'opponent2']
              : ['player', 'opponent'];
      activeMode = payload.mode ?? deriveMatchModeFromSlots(activeSlots);
      const teammateRawSlots = getTeammatesInActiveSlots(payload.slot, activeSlots);
      hasAllyInMatch = teammateRawSlots.length > 0;
      activeContinent = payload.continent;
      playerColorId = payload.playerColor;
      opponentColorId = payload.opponentColor;
      ownerColors = createOwnerColorMap(
        TEAM_COLOR_PRESETS[payload.ownerColors?.player ?? payload.playerColor],
        TEAM_COLOR_PRESETS[payload.ownerColors?.opponent ?? payload.opponentColor],
        TEAM_COLOR_PRESETS[payload.ownerColors?.ally ?? payload.playerColor],
        TEAM_COLOR_PRESETS[payload.ownerColors?.opponent2 ?? payload.opponentColor],
        TEAM_COLOR_PRESETS[payload.ownerColors?.ally2 ?? payload.playerColor],
        TEAM_COLOR_PRESETS[payload.ownerColors?.opponent3 ?? payload.opponentColor]
      );
      pauseState = null;

      remoteSession = new RemoteGameSession(
        payload.slot,
        activeMode,
        wsClient,
        (msg, v) => hud.showToast(msg, v),
        activeSlots,
        activeContinent
      );
      remoteSession.applySnapshot(payload.snapshot, performance.now());
      session = remoteSession;
      inMatch = true;

      resetCameraToSession(payload.slot);
      hud.setTeamColor(playerColorId);
      buildMenu.setTeamColor(TEAM_COLOR_PRESETS[playerColorId]);
      const onlineAllies: TeamSupplyAllyInfo[] = teammateRawSlots.map((rawSlot) => {
        const viewerId = mapOwnerToViewerPerspective(rawSlot, payload.slot);
        return {
          playerId: viewerId,
          name:
            payload.playerNames?.[viewerId] ??
            (viewerId === 'ally2' ? 'Verbündeter 2' : 'Verbündeter'),
          color: ownerColors[viewerId]
        };
      });
      hud.setMatchContext(
        true,
        payload.roomCode,
        activeContinent,
        activeMode,
        onlineAllies,
        hasAllyInMatch,
        formatMatchupLabel(activeSlots)
      );
      hud.syncPauseState(null, false);
      hud.syncMatchResult(session.matchResult, session.economies.player.he3TotalHarvested);
      hud.resetCombatAlarm();
      hud.setMinimapCollapsed(false);
      lobby.hide();
      syncSelectionHud();
    },
    onSnapshot: (snapshot) => {
      const now = performance.now();
      remoteSession?.applySnapshot(snapshot, now);
      if (inMatch) syncSelectionHud(now);
    },
    onPauseState: (pause) => {
      pauseState = pause.paused ? pause : null;
      if (inMatch && session.isOnline) {
        hud.syncPauseState(pauseState, wsConnState === 'reconnecting');
      }
    },
    onToast: (message, variant) => hud.showToast(message, variant),
    onError: (message) => {
      if (lobby.isVisible()) lobby.showError(message);
      else hud.showToast(message, 'danger');
    }
  });

  lobby = new LobbyController({
    onStartLocalMatch: (slots, continent) => startLocalMatch(slots, continent),
    onCreateOnlineRoom: (wsUrl, name, color, continent) => {
      wsClient.setServerUrl(wsUrl);
      wsClient.createRoom('3v3', name, color, continent);
    },
    onJoinOnlineRoom: (wsUrl, code, name) => {
      wsClient.setServerUrl(wsUrl);
      wsClient.joinRoom(code, name);
    },
    onReconnectStored: (info) => wsClient.reconnectWithStored(info),
    onSelectOnlineColor: (color) => wsClient.selectColor(color),
    onSelectOnlineTeam: (team) => wsClient.selectTeam(team),
    onSelectOnlineSlot: (slot) => wsClient.selectSlot(slot),
    onConfigureOnlineSlot: (slot, kind, diff, color) =>
      wsClient.configureSlot(slot, kind, diff, color),
    onSelectOnlineContinent: (continent) => wsClient.selectContinent(continent),
    onToggleReady: (ready) => wsClient.setReady(ready),
    onHostStartMatch: () => wsClient.startMatch(),
    onLeaveLobby: () => {
      wsClient.leaveRoomOrMatch();
      lobby.showMainMenu();
    },
    onServerUrlChange: (wsUrl) => statusClient.setServerUrl(wsUrl),
    onMainMenuVisibilityChange: (visible, wsUrl) => {
      if (visible) statusClient.start(wsUrl);
      else statusClient.stop();
    },
    onToast: (msg, variant) => hud.showToast(msg, variant)
  });

  const orbitView = new OrbitView3D({
    onZoomIntoPlanet: (planet) => switchPlanetView(planet),
    onClose: () => {}
  });

  const buildMenu = new BuildMenuController({
    onSelectBuildingToPlace: (type) => {
      session.startPlacement(type, { x: camera.x, y: camera.y });
      syncSelectionHud();
    },
    onToggleWallBend: () => session.toggleWallBendMode(),
    onResetWallStart: () => session.resetWallStart(),
    onConfirmPlacement: () => {
      session.confirmPlacement();
      syncSelectionHud();
    },
    onCancelPlacement: () => {
      session.cancelPlacement();
      syncSelectionHud();
    },
    onToggleTab: (tab) => hud.toggleBuildingTab(tab)
  });

  hud = new HudController({
    onSwitchPlanet: (planet) => switchPlanetView(planet),
    onSendTeamSupply: (targetPlayerId, cargoKind, amount) =>
      session.sendTeamSupply?.(targetPlayerId, cargoKind, amount),
    onJumpToCombat: (planet, x, y) => {
      const switched = session.activePlanet !== planet;
      if (switched) switchPlanetView(planet);
      camera.jumpToWorld(x, y, switched);
    },
    onFilterUnitType: (type) => {
      const matching = session.getSelectedUnits().filter((u) => u.type === type);
      if (matching.length > 0) {
        session.selectUnits(matching);
        syncSelectionHud();
      }
    },
    onOpenOrbitView: () =>
      void orbitView.open(
        session,
        TEAM_COLOR_PRESETS[playerColorId],
        TEAM_COLOR_PRESETS[opponentColorId],
        ownerColors
      ),
    onToggleGrid: () => {
      showGrid = !showGrid;
      hud.setGridVisible(showGrid);
    },
    onZoomIn: () => camera.zoomByStep(1),
    onZoomOut: () => camera.zoomByStep(-1),
    onJumpHq: () => {
      const p = getOwnHqJumpTarget(session, localSlot);
      camera.jumpToWorld(p.x, p.y);
    },
    onJumpCenter: () => {
      const { map } = session.getActiveWorld();
      camera.jumpToWorld(map.worldWidth * 0.5, map.worldHeight * 0.5);
    },
    onJumpEnemyHq: () => {
      const p = getEnemyJumpTarget(session, localSlot, activeMode);
      camera.jumpToWorld(p.x, p.y);
    },
    onJumpAllyHq: () => {
      const target = getAllyHqJumpTarget(session);
      const switched = session.activePlanet !== target.planet;
      if (switched) switchPlanetView(target.planet);
      camera.jumpToWorld(target.pos.x, target.pos.y, switched);
    },
    onDeselect: () => { session.deselectAll(); syncSelectionHud(); },
    onLassoHoldChange: (held) => input?.setTouchLassoHeld(held),
    onEnqueueUnit: (id, t) => { session.enqueueUnit(id, t); syncSelectionHud(); },
    onCancelQueueItem: (id, idx) => { session.cancelQueue(id, idx); syncSelectionHud(); },
    onToggleHarvesterRespawn: (id) => { session.toggleHarvesterRespawn(id); syncSelectionHud(); },
    onToggleSellBuilding: (id) => { session.toggleSellBuilding(id); syncSelectionHud(); },
    onToggleRepairBuilding: (id) => {
      const now = performance.now();
      session.toggleRepairBuilding(id, now);
      syncSelectionHud(now);
    },
    onUpgradeBuilding: (id) => { session.upgradeBuilding(id); syncSelectionHud(); },
    onBuyBuildingExtension: (id, extId) => {
      session.buyBuildingExtension(id, extId);
      syncSelectionHud();
    },
    onActivateReactorOverclock: (id) => {
      session.activateReactorOverclock(id);
      syncSelectionHud();
    },
    onSwitchTurretMode: (id) => {
      session.switchTurretMode(id);
      syncSelectionHud();
    },
    onSwitchBuildingWeaponMode: (id) => {
      session.switchBuildingWeaponMode(id);
      syncSelectionHud();
    },
    onSwitchUnitWeaponMode: (targetMode) => {
      session.switchSelectedUnitsWeaponMode(targetMode);
      syncSelectionHud();
    },
    onToggleStealth: (enabled) => {
      session.toggleSelectedUnitsStealth(enabled);
      syncSelectionHud();
    },
    onBuyTechUpgrade: (upgradeId, buildingId) => {
      session.buyTechUpgrade(upgradeId, buildingId);
      syncSelectionHud();
    },
    onToggleArtilleryTargetMode: (id) => {
      session.toggleArtilleryTargetMode(id);
      syncSelectionHud();
    },
    onLoadNearbyTransport: (id) => { session.loadNearbyForTransport(id); syncSelectionHud(); },
    onUnloadTransport: (id) => { session.unloadTransport(id); syncSelectionHud(); },
    onLoadMoonHqKit: (id) => { session.loadMoonHqKit(id); syncSelectionHud(); },
    onLoadMetalOrbital: (id) => { session.loadMetalIntoOrbital(id); syncSelectionHud(); },
    onUnloadMetalOrbital: (id) => { session.unloadMetalFromOrbital(id); syncSelectionHud(); },
    onLoadHe3Orbital: (id) => { session.loadHe3IntoOrbital(id); syncSelectionHud(); },
    onLaunchOrbital: (id) => { session.launchOrbital(id); syncSelectionHud(); },
    onToggleAutoHe3: (id) => { session.toggleAutoHe3Transport(id); syncSelectionHud(); },
    onDeployMoonHq: (id) => { session.deployMoonHq(id); syncSelectionHud(); },
    onRestartMatch: () => startLocalMatch(lastLocalSlots, activeContinent),
    onBackToMenu: () => returnToMainMenu(),
    onLeaveMatch: () => {
      if (session.isOnline && !session.matchResult) {
        const prompt =
          activeMode !== '1v1'
            ? 'Team-Match wirklich verlassen? Dein Teamkollege übernimmt deine Einheiten, Gebäude und Ressourcen.'
            : '1v1-Match wirklich verlassen? Der Gegner gewinnt dadurch automatisch.';
        if (!window.confirm(prompt)) return;
      }
      returnToMainMenu();
    },
    onRetryReconnect: () => wsClient.retryReconnectNow(),
    onMinimapCollapsedChange: (collapsed) => battlefield.minimapRenderer.setCollapsed(collapsed)
  });

  hud.bindBuildMenuAccordion((expanded) => buildMenu.setExpanded(expanded));
  hud.setTeamColor(playerColorId);
  buildMenu.setTeamColor(TEAM_COLOR_PRESETS[playerColorId]);
  hud.setGridVisible(showGrid);
  hud.setMatchContext(false, null, activeContinent, '1v1');
  lobby.showMainMenu();
  syncSelectionHud();

  input = new InputController(gameCanvas, camera, {
    getMap: () => session.getActiveWorld().map,
    getUnits: () => session.getActiveWorld().units,
    getBuildings: () => session.getActiveWorld().buildings,
    getPlayerFog: () => session.getActiveWorld().fog.player,
    isEnemyMoonHqRevealed: () => session.isEnemyMoonHqRevealedToPlayer(),
    isPlacementActive: () => session.placementType !== null,
    isUnloadModeActive: () => session.unloadModeTransportId !== null,
    isArtilleryTargetModeActive: () => session.artilleryTargetBuildingId !== null,
    isProductionBuildingSelected: () => session.isProductionBuildingSelected(),
    isInputBlocked: () =>
      !inMatch || lobby.isVisible() || orbitView.openState || pauseState !== null,
    onPlacementTap: (worldPos) => session.setPlacementFromWorldTap(worldPos),
    onArtilleryTargetTap: (worldPos) => {
      session.fireBaseArtilleryAt(worldPos, performance.now());
      syncSelectionHud();
    },
    onToggleWallBend: () => session.toggleWallBendMode(),
    onConfirmPlacement: () => { session.confirmPlacement(); syncSelectionHud(); },
    onSingleSelectUnit: (u) => { session.selectSingleUnit(u); syncSelectionHud(); },
    onSelectUnits: (units) => { session.selectUnits(units); syncSelectionHud(); },
    onSelectVisibleType: (type) => {
      session.selectAllVisibleOfType(type, (wx, wy) => camera.isWorldPointVisible(wx, wy, 12));
      syncSelectionHud();
    },
    onSelectBuilding: (b) => { session.selectBuilding(b); syncSelectionHud(); },
    onSetRallyPoint: (worldPos) => session.setRallyPoint(worldPos, performance.now()),
    onMoveCommand: (worldPos) => { session.issueMove(worldPos, performance.now()); syncSelectionHud(); },
    onAttackUnit: (enemy) => session.issueAttackEnemyUnit(enemy, performance.now()),
    onAttackBuilding: (enemy) => session.issueAttackEnemyBuilding(enemy, performance.now()),
    onBoardTransport: (t) => session.issueBoardFriendlyTransport(t, performance.now()),
    onDeselect: () => { session.deselectAll(); syncSelectionHud(); },
    onTogglePlanet: () => switchPlanetView(session.activePlanet === 'earth' ? 'moon' : 'earth')
  });

  const resizeCanvas = (): void => {
    camera.resize(window.innerWidth, window.innerHeight);
    gameCanvas.width = Math.round(window.innerWidth * camera.dpr);
    gameCanvas.height = Math.round(window.innerHeight * camera.dpr);
  };
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  document.addEventListener('fullscreenchange', resizeCanvas);

  let lastFrameMs = performance.now();
  let lastSelectedBuildingId: number | null = null;
  let hadSelectedUnits = false;
  const frame = (nowMs: number): void => {
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    if (inMatch && !orbitView.openState && !lobby.isVisible()) {
      input.updateKeyboardPan(dtSec);
      camera.update(dtSec);
    }
    if (inMatch && !pauseState) session.step(dtSec, nowMs);

    const world = session.getActiveWorld();
    if (!orbitView.openState) {
      battlefield.renderFrame(ctx, camera, {
        session,
        continent: activeContinent,
        showGrid,
        playerColor: TEAM_COLOR_PRESETS[playerColorId],
        opponentColor: TEAM_COLOR_PRESETS[opponentColorId],
        ownerColors,
        timeSec: nowMs * 0.001,
        nowMs,
        selectionOverlay: input.getSelectionOverlay()
      });
    }

    hud.setZoomPercent(camera.zoom);
    hud.syncPlanetBar(session.activePlanet, session.planetAlerts, session.orbitalMissions);
    hud.updateEconomy(session.economies.player, session.activePlanet);
    hud.updateScore(session.getPlayerScore());
    if (inMatch && hasAllyInMatch) {
      hud.syncTeamMenu(
        session.activePlanet,
        session.economies.player,
        session.planets.earth.buildings,
        session.planets.moon.buildings,
        session.planets.earth.units,
        session.planets.moon.units,
        remoteSession?.delegatedTeammateActive ?? false
      );
    }
    if (inMatch) {
      hud.syncCombatAlarm(session.consumeCombatAlarmEvents(), session.activePlanet, camera, nowMs);
      hud.syncArtilleryHud(
        session.planets.earth.buildings,
        session.planets.moon.buildings,
        session.planets.earth.map.tileSize,
        session.planets.moon.map.tileSize,
        session.planets.earth.artilleryStrikes,
        session.planets.moon.artilleryStrikes,
        session.artilleryTargetBuildingId !== null
      );
    }
    hud.syncMatchResult(session.matchResult, session.economies.player.he3TotalHarvested);
    const allBuildings = [
      ...session.planets.earth.buildings,
      ...session.planets.moon.buildings
    ];
    buildMenu.sync(
      world.planet,
      world.map,
      world.buildings,
      session.getSelectedBuilding(),
      session.placementSourceBuildingId,
      session.economies.player,
      session.getPlacementPreview(),
      allBuildings
    );

    const hasSelectedUnits = world.units.some((u) => u.selected && u.hp > 0);
    if (
      inMatch &&
      (session.selectedBuildingId !== null ||
        session.selectedBuildingId !== lastSelectedBuildingId ||
        hasSelectedUnits ||
        hadSelectedUnits)
    ) {
      lastSelectedBuildingId = session.selectedBuildingId;
      hadSelectedUnits = hasSelectedUnits;
      syncSelectionHud(nowMs);
    }
    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

bootstrap();
