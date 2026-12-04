import {
  DEFAULT_EARTH_CONTINENT,
  getContinentInfo,
  type EarthContinentId
} from '../config/themes';
import type { PlayerIntent } from '../network/protocol';
import { SkirmishBotAI } from '../simulation/botAi';
import { createPlayerEconomy, recalculateEconomyStats } from '../simulation/economy';
import { syncFogOfWarIfDirty } from '../simulation/fogOfWar';
import {
  createInitialMatchStats,
  createPlanetWorld,
  getRevealedEnemyMoonOwners,
  type PlanetWorldState
} from '../simulation/matchState';
import { runSessionStep } from '../simulation/sessionStep';
import {
  createOwnerRecord,
  deriveMatchModeFromSlots,
  getActiveOwners,
  getTeamOfOwner
} from '../simulation/teams';
import {
  delegateOwnerAssetsToTeammate,
  restoreDelegatedAssetsToOwner
} from '../simulation/teamDelegation';
import { rerouteUnitsForRevealedObstacles } from '../simulation/units';
import type {
  BotDifficulty,
  MatchMode,
  MatchResult,
  MatchStats,
  OrbitalTransitMission,
  OwnerId,
  PlanetAlert,
  PlanetId,
  PlayerEconomy,
  TeamId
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

export interface BotSlotAssignment {
  owner: OwnerId;
  difficulty: BotDifficulty;
}

/**
 * Autoritative serverseitige Spielsimulation für 1v1, 1v2, 2v1 & 2v2 Online-Multiplayer
 * inklusive optionaler Bot-Slots (Leicht/Mittel/Schwer).
 */
export class AuthoritativeSimulation {
  readonly mode: MatchMode;
  readonly continent: EarthContinentId;
  readonly activeSlots: OwnerId[];
  readonly planets: Record<PlanetId, PlanetWorldState>;
  readonly economies: Record<OwnerId, PlayerEconomy>;
  readonly orbitalMissions: OrbitalTransitMission[] = [];
  readonly stats: MatchStats;
  readonly delegatedTo = new Map<OwnerId, OwnerId>();
  readonly defeatedOwners = new Set<OwnerId>();

  simTimeSec = 0;
  matchResult: MatchResult | null = null;

  private fogAccumulatorSec = FOG_UPDATE_INTERVAL_SEC;
  private readonly callbacks: SimCallbacks;
  private readonly bots: SkirmishBotAI[];

  constructor(
    callbacks: SimCallbacks,
    mode: MatchMode = '1v1',
    activeSlots?: OwnerId[],
    botAssignments: BotSlotAssignment[] = [],
    continent: EarthContinentId = DEFAULT_EARTH_CONTINENT
  ) {
    this.continent = continent;
    const contInfo = getContinentInfo(continent);
    this.activeSlots =
      activeSlots && activeSlots.length >= 2 ? [...activeSlots] : [...getActiveOwners(mode)];
    this.mode = deriveMatchModeFromSlots(this.activeSlots);
    this.callbacks = callbacks;
    this.bots = botAssignments
      .filter((b) => this.activeSlots.includes(b.owner))
      .map((b) => new SkirmishBotAI(b.owner, b.difficulty, contInfo.cols, contInfo.rows));
    this.planets = {
      earth: createPlanetWorld('earth', continent, this.activeSlots),
      moon: createPlanetWorld('moon', continent, this.activeSlots)
    };
    this.economies = createOwnerRecord((o) => createPlayerEconomy(o));
    this.stats = createInitialMatchStats();
    for (const owner of this.activeSlots) {
      this.syncEconomy(owner);
    }
    this.refreshAllFog();
  }

  step(dtSec: number, nowMs: number): void {
    if (this.matchResult) return;
    this.simTimeSec += dtSec;
    this.stats.durationSec = this.simTimeSec;

    this.matchResult = runSessionStep(
      {
        matchMode: this.mode,
        activeSlots: this.activeSlots,
        planets: this.planets,
        economies: this.economies,
        orbitalMissions: this.orbitalMissions,
        planetAlerts: { earth: null, moon: null },
        stats: this.stats,
        bots: this.bots,
        activePlanet: 'earth',
        selectedBuildingId: null,
        unloadModeTransportId: null,
        defeatedOwners: this.defeatedOwners,
        clearSelectedBuilding: () => {},
        clearUnloadMode: () => {},
        syncEconomy: (owner) => this.syncEconomy(owner),
        notify: () => {},
        notifyOwner: this.callbacks.onNotifyOwner,
        onOwnerDefeated: () => this.refreshAllFog(),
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
    return this.forceTeamVictory(getTeamOfOwner(winner), reason);
  }

  forceTeamVictory(winnerTeam: TeamId, reason: string): MatchResult {
    const winner: OwnerId = winnerTeam === 'teamLeft' ? 'player' : 'opponent';
    this.matchResult = {
      winner,
      winnerTeam,
      reason,
      stats: {
        durationSec: this.stats.durationSec,
        unitsBuilt: { ...this.stats.unitsBuilt },
        unitsLost: { ...this.stats.unitsLost },
        buildingsDestroyed: { ...this.stats.buildingsDestroyed },
        feHarvested: this.stats.feHarvested
          ? { ...this.stats.feHarvested }
          : createOwnerRecord(() => 0),
        scores: { ...this.stats.scores }
      }
    };
    return this.matchResult;
  }

  delegateDisconnectedOwner(fromOwner: OwnerId, toOwner: OwnerId): boolean {
    if (this.mode === '1v1' || fromOwner === toOwner) return false;
    if (this.delegatedTo.get(fromOwner) === toOwner) return false;
    delegateOwnerAssetsToTeammate(
      fromOwner,
      toOwner,
      this.planets,
      this.economies,
      this.orbitalMissions
    );
    this.delegatedTo.set(fromOwner, toOwner);
    this.refreshAllFog();
    return true;
  }

  restoreReconnectedOwner(owner: OwnerId): OwnerId | null {
    const holder = this.delegatedTo.get(owner);
    if (!holder) return null;
    restoreDelegatedAssetsToOwner(
      owner,
      holder,
      this.planets,
      this.economies,
      this.orbitalMissions
    );
    this.delegatedTo.delete(owner);
    this.refreshAllFog();
    return holder;
  }

  hasDelegatedTeammate(owner: OwnerId): boolean {
    for (const holder of this.delegatedTo.values()) {
      if (holder === owner) return true;
    }
    return false;
  }

  isOwnerDefeated(owner: OwnerId): boolean {
    return this.defeatedOwners.has(owner);
  }

  applyIntent(
    owner: OwnerId,
    planet: PlanetId,
    intent: PlayerIntent,
    nowMs: number
  ): IntentValidationOutcome {
    if (this.matchResult) return { ok: false, reason: 'Match ist bereits beendet' };
    if (this.defeatedOwners.has(owner)) {
      return { ok: false, reason: 'Du wurdest besiegt – dein HQ wurde zerstört' };
    }
    if (planet !== 'earth' && planet !== 'moon') return { ok: false, reason: 'Ungültiger Planet' };

    return executeAuthoritativeIntent(
      {
        matchMode: this.mode,
        activeSlots: this.activeSlots,
        planets: this.planets,
        economies: this.economies,
        orbitalMissions: this.orbitalMissions,
        notifyOwner: this.callbacks.onNotifyOwner,
        refreshAllFog: () => this.refreshAllFog(),
        syncEconomy: (o) => this.syncEconomy(o)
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
    const revealToLeft = getRevealedEnemyMoonOwners(
      'teamLeft',
      this.mode,
      this.planets.earth.buildings,
      this.activeSlots
    );
    const revealToRight = getRevealedEnemyMoonOwners(
      'teamRight',
      this.mode,
      this.planets.earth.buildings,
      this.activeSlots
    );

    for (const world of [this.planets.earth, this.planets.moon]) {
      const lowPowerMap = createOwnerRecord(
        (o) => this.economies[o].planets[world.planet].isLowPower
      );

      syncFogOfWarIfDirty(
        world.fog.player,
        'player',
        world.map,
        world.buildings,
        world.units,
        lowPowerMap,
        revealToLeft,
        () => {
          for (const member of this.activeSlots.filter((o) => getTeamOfOwner(o) === 'teamLeft')) {
            rerouteUnitsForRevealedObstacles(world.units, member, world.map, world.pathfinder);
          }
        }
      );

      syncFogOfWarIfDirty(
        world.fog.opponent,
        'opponent',
        world.map,
        world.buildings,
        world.units,
        lowPowerMap,
        revealToRight,
        () => {
          for (const member of this.activeSlots.filter((o) => getTeamOfOwner(o) === 'teamRight')) {
            rerouteUnitsForRevealedObstacles(world.units, member, world.map, world.pathfinder);
          }
        }
      );
    }
  }
}
