import type { PlayerIntent } from '../network/protocol';
import { createPlayerEconomy, recalculateEconomyStats } from '../simulation/economy';
import { syncFogOfWarIfDirty } from '../simulation/fogOfWar';
import {
  createInitialMatchStats,
  createPlanetWorld,
  hasNoEarthHq,
  type PlanetWorldState
} from '../simulation/matchState';
import { runSessionStep } from '../simulation/sessionStep';
import { rerouteUnitsForRevealedObstacles } from '../simulation/units';
import type {
  MatchResult,
  MatchStats,
  OrbitalTransitMission,
  OwnerId,
  PlanetAlert,
  PlanetId,
  PlayerEconomy
} from '../types/game';
import {
  executeAuthoritativeIntent,
  type IntentValidationOutcome
} from './intentHandlers';

const FOG_UPDATE_INTERVAL_SEC = 0.18;

export interface SimCallbacks {
  onNotifyOwner: (owner: OwnerId, message: string, variant?: 'info' | 'danger') => void;
  onPlanetAlert?: (owner: OwnerId, alert: PlanetAlert) => void;
}

/**
 * Autoritative serverseitige Spielsimulation für 1v1 Online-Multiplayer.
 * Nutzt direkt die bestehenden Simulationsmodule unter `src/simulation/` ohne doppelte Logik.
 */
export class AuthoritativeSimulation {
  readonly planets: Record<PlanetId, PlanetWorldState>;
  readonly economies: Record<OwnerId, PlayerEconomy>;
  readonly orbitalMissions: OrbitalTransitMission[] = [];
  readonly stats: MatchStats;

  simTimeSec = 0;
  matchResult: MatchResult | null = null;

  private fogAccumulatorSec = FOG_UPDATE_INTERVAL_SEC;
  private readonly callbacks: SimCallbacks;

  constructor(callbacks: SimCallbacks) {
    this.callbacks = callbacks;
    this.planets = {
      earth: createPlanetWorld('earth'),
      moon: createPlanetWorld('moon')
    };
    this.economies = {
      player: createPlayerEconomy('player'),
      opponent: createPlayerEconomy('opponent')
    };
    this.stats = createInitialMatchStats();
    this.syncEconomy('player');
    this.syncEconomy('opponent');
    this.refreshAllFog();
  }

  step(dtSec: number, nowMs: number): void {
    if (this.matchResult) return;
    this.simTimeSec += dtSec;
    this.stats.durationSec = this.simTimeSec;

    this.matchResult = runSessionStep(
      {
        planets: this.planets,
        economies: this.economies,
        orbitalMissions: this.orbitalMissions,
        planetAlerts: { earth: null, moon: null },
        stats: this.stats,
        botAi: null,
        activePlanet: 'earth',
        selectedBuildingId: null,
        unloadModeTransportId: null,
        clearSelectedBuilding: () => {},
        clearUnloadMode: () => {},
        syncEconomy: (owner) => this.syncEconomy(owner),
        notify: () => {},
        notifyOwner: this.callbacks.onNotifyOwner,
        onPlanetAlert: this.callbacks.onPlanetAlert
      },
      dtSec,
      this.simTimeSec,
      nowMs
    );

    this.fogAccumulatorSec += dtSec;
    if (this.fogAccumulatorSec >= FOG_UPDATE_INTERVAL_SEC) {
      this.fogAccumulatorSec = 0;
      this.refreshAllFog();
    }
  }

  forceVictory(winner: OwnerId, reason: string): MatchResult {
    this.matchResult = {
      winner,
      reason,
      stats: {
        durationSec: this.stats.durationSec,
        unitsBuilt: { ...this.stats.unitsBuilt },
        unitsLost: { ...this.stats.unitsLost },
        buildingsDestroyed: { ...this.stats.buildingsDestroyed }
      }
    };
    return this.matchResult;
  }

  applyIntent(
    owner: OwnerId,
    planet: PlanetId,
    intent: PlayerIntent,
    nowMs: number
  ): IntentValidationOutcome {
    if (this.matchResult) return { ok: false, reason: 'Match ist bereits beendet' };
    if (planet !== 'earth' && planet !== 'moon') return { ok: false, reason: 'Ungültiger Planet' };

    return executeAuthoritativeIntent(
      {
        planets: this.planets,
        economies: this.economies,
        orbitalMissions: this.orbitalMissions,
        notifyOwner: this.callbacks.onNotifyOwner,
        refreshAllFog: () => this.refreshAllFog()
      },
      owner,
      planet,
      intent,
      nowMs
    );
  }

  private syncEconomy(owner: OwnerId): void {
    recalculateEconomyStats(
      this.economies[owner],
      this.planets.earth.buildings,
      this.planets.moon.buildings
    );
  }

  private refreshAllFog(): void {
    const revealEnemyMoonToPlayer = hasNoEarthHq('opponent', this.planets.earth.buildings);
    const revealPlayerMoonToEnemy = hasNoEarthHq('player', this.planets.earth.buildings);

    for (const world of [this.planets.earth, this.planets.moon]) {
      syncFogOfWarIfDirty(
        world.fog.player,
        'player',
        world.map,
        world.buildings,
        world.units,
        this.economies.player.planets[world.planet].isLowPower,
        revealEnemyMoonToPlayer,
        () => rerouteUnitsForRevealedObstacles(world.units, 'player', world.map, world.pathfinder)
      );
      syncFogOfWarIfDirty(
        world.fog.opponent,
        'opponent',
        world.map,
        world.buildings,
        world.units,
        this.economies.opponent.planets[world.planet].isLowPower,
        revealPlayerMoonToEnemy,
        () => rerouteUnitsForRevealedObstacles(world.units, 'opponent', world.map, world.pathfinder)
      );
    }
  }
}
