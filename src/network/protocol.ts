import type { BuildingTypeId, TechUpgradeId, UnitTypeId } from '../config';
import type { EarthContinentId } from '../config/themes';
import type {
  ArtilleryStrike,
  BotDifficulty,
  BuildingEntity,
  BuildingExtensionId,
  CombatProjectile,
  ExplosionEffect,
  FloatingText,
  MapZone,
  MatchMode,
  MatchResult,
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  SlotKind,
  SupplyCargoKind,
  TeamColorId,
  TeamId,
  TileCoord,
  UnitEntity,
  Vec2,
  WallBendMode,
  WeaponDamageMode
} from '../types/game';

export const DISCONNECT_GRACE_SEC = 30;
export const EMPTY_LOBBY_GRACE_SEC = 15;
export const WAITING_LOBBY_IDLE_TIMEOUT_SEC = 300;
export const MAX_ACTIVE_ROOMS = 2;
export const DEFAULT_WS_PORT = 8080;

export interface LeaderboardEntry {
  name: string;
  score: number;
}

export interface ServerCapacityStatus {
  activeRooms: number;
  maxRooms: number;
  leaderboard?: LeaderboardEntry[];
}

export interface LobbyPlayerInfo {
  slot: OwnerId;
  team: TeamId;
  kind: 'human' | 'bot';
  botDifficulty?: BotDifficulty;
  name: string;
  color: TeamColorId;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
}

export interface LobbyState {
  roomCode: string;
  mode: MatchMode;
  continent: EarthContinentId;
  maxSlots: number;
  status: 'waiting' | 'countdown' | 'in_match' | 'finished';
  countdownSec: number | null;
  players: LobbyPlayerInfo[];
}

export type PlayerIntent =
  | { type: 'MOVE'; unitIds: number[]; target: Vec2 }
  | { type: 'ATTACK'; unitIds: number[]; targetUnitId?: number; targetBuildingId?: number }
  | { type: 'BUILD'; buildingType: BuildingTypeId; topLeft: TileCoord }
  | { type: 'BUILD_WALL_CHAIN'; start: TileCoord; end: TileCoord; bendMode: WallBendMode }
  | { type: 'PRODUCE'; buildingId: number; unitType: UnitTypeId }
  | { type: 'CANCEL_PRODUCTION'; buildingId: number; queueIndex: number }
  | { type: 'SELL_BUILDING'; buildingId: number }
  | { type: 'TOGGLE_REPAIR_BUILDING'; buildingId: number }
  | { type: 'UPGRADE_BUILDING'; buildingId: number }
  | { type: 'BUY_BUILDING_EXTENSION'; buildingId: number; extensionId: BuildingExtensionId }
  | { type: 'ACTIVATE_REACTOR_OVERCLOCK'; buildingId: number }
  | { type: 'SWITCH_TURRET_MODE'; buildingId: number }
  | { type: 'SWITCH_BUILDING_WEAPON_MODE'; buildingId: number }
  | { type: 'SWITCH_UNIT_WEAPON_MODE'; unitIds: number[]; targetMode?: WeaponDamageMode }
  | { type: 'TOGGLE_STEALTH'; unitIds: number[]; enabled?: boolean }
  | { type: 'BUY_TECH_UPGRADE'; upgradeId: TechUpgradeId; buildingId?: number }
  | { type: 'TOGGLE_RESPAWN'; buildingId: number }
  | { type: 'SET_RALLY_POINT'; buildingId: number; target: Vec2 }
  | { type: 'BOARD_TRANSPORT'; unitIds: number[]; transportId: number }
  | { type: 'LOAD_TRANSPORT'; transportId: number }
  | { type: 'UNLOAD_TRANSPORT'; transportId: number; destination?: Vec2 }
  | { type: 'LOAD_MOON_HQ_KIT'; transportId: number }
  | { type: 'LOAD_METAL_ORBITAL'; transportId: number }
  | { type: 'UNLOAD_METAL_ORBITAL'; transportId: number }
  | { type: 'DEPLOY_MOON_HQ'; transportId: number }
  | { type: 'LAUNCH_ORBITAL'; transportId: number }
  | { type: 'TOGGLE_AUTO_HE3'; transportId: number }
  | { type: 'SEND_HE3'; transportId?: number; buildingId?: number }
  | {
      type: 'SEND_TEAM_SUPPLY';
      targetPlayerId: OwnerId;
      cargoKind: SupplyCargoKind;
      amount: number;
    }
  | {
      type: 'FIRE_BASE_ARTILLERY';
      buildingId: number;
      target: Vec2;
    };

export type ClientMessage =
  | {
      type: 'CREATE_ROOM';
      mode?: MatchMode;
      playerName?: string;
      preferredColor?: TeamColorId;
      continent?: EarthContinentId;
    }
  | { type: 'JOIN_ROOM'; roomCode: string; playerName?: string }
  | { type: 'RECONNECT'; roomCode: string; sessionToken: string }
  | { type: 'SELECT_COLOR'; color: TeamColorId }
  | { type: 'SELECT_TEAM'; team: TeamId }
  | { type: 'SELECT_SLOT'; slot: OwnerId }
  | {
      type: 'CONFIGURE_SLOT';
      slot: OwnerId;
      kind: SlotKind;
      botDifficulty?: BotDifficulty;
      color?: TeamColorId;
    }
  | { type: 'SELECT_CONTINENT'; continent: EarthContinentId }
  | { type: 'SET_READY'; ready: boolean }
  | { type: 'START_MATCH' }
  | { type: 'LEAVE_MATCH' }
  | { type: 'COMMAND'; planet: PlanetId; intent: PlayerIntent }
  | { type: 'PING'; clientTimeMs: number };

export interface FilteredPlanetSnapshot {
  planet: PlanetId;
  buildings: BuildingEntity[];
  units: UnitEntity[];
  projectiles: CombatProjectile[];
  artilleryStrikes?: ArtilleryStrike[];
  explosions: ExplosionEffect[];
  floatingTexts: FloatingText[];
  zones: MapZone[];
  oreOccupied: Record<string, number | null>;
  oreAssignedCount?: Record<string, number>;
  fogVersion: number;
  /** Run-Length-Encoded Fog-of-War (nur gesendet wenn fogVersion geändert oder Full-Resync) */
  fogRle?: number[];
}

export interface FilteredMatchSnapshot {
  tick: number;
  serverNowMs: number;
  simTimeSec: number;
  playerEconomy: PlayerEconomy;
  playerScore: number;
  ownerScores?: Record<OwnerId, number>;
  opponentLowPower: Record<PlanetId, boolean>;
  ownerLowPower?: Record<PlanetId, Record<OwnerId, boolean>>;
  orbitalMissions: OrbitalTransitMission[];
  revealEnemyMoonHq: boolean;
  revealedEnemyMoonOwners?: OwnerId[];
  defeatedOwners?: OwnerId[];
  delegatedTeammateActive?: boolean;
  matchResult: MatchResult | null;
  planets: Record<PlanetId, FilteredPlanetSnapshot>;
}

export interface PauseStatePayload {
  paused: boolean;
  reason: string;
  disconnectedSlot: OwnerId | null;
  remainingSec: number;
}

export type ServerMessage =
  | {
      type: 'ROOM_JOINED';
      roomCode: string;
      sessionToken: string;
      slot: OwnerId;
      lobby: LobbyState;
    }
  | { type: 'LOBBY_UPDATE'; lobby: LobbyState }
  | {
      type: 'MATCH_STARTED';
      roomCode: string;
      mode: MatchMode;
      activeSlots: OwnerId[];
      slot: OwnerId;
      team: TeamId;
      continent: EarthContinentId;
      playerColor: TeamColorId;
      opponentColor: TeamColorId;
      ownerColors: Record<OwnerId, TeamColorId>;
      playerNames: Partial<Record<OwnerId, string>>;
      teammateName: string | null;
      snapshot: FilteredMatchSnapshot;
    }
  | { type: 'STATE_SNAPSHOT'; snapshot: FilteredMatchSnapshot }
  | { type: 'PAUSE_STATE'; pause: PauseStatePayload }
  | { type: 'SERVER_STATUS'; activeRooms: number; maxRooms: number; leaderboard?: LeaderboardEntry[] }
  | { type: 'ROOM_CLOSED'; reason: string }
  | { type: 'TOAST'; message: string; variant: 'info' | 'danger' }
  | { type: 'COMMAND_REJECTED'; reason: string }
  | { type: 'ERROR'; message: string }
  | { type: 'PONG'; clientTimeMs: number; serverTimeMs: number };

export function encodeFogRle(tiles: Uint8Array): number[] {
  if (tiles.length === 0) return [];
  const out: number[] = [];
  let current = tiles[0];
  let run = 1;
  for (let i = 1; i < tiles.length; i++) {
    const v = tiles[i];
    if (v === current) {
      run++;
    } else {
      out.push(current, run);
      current = v;
      run = 1;
    }
  }
  out.push(current, run);
  return out;
}

export function decodeFogRle(rle: number[], target: Uint8Array): void {
  let offset = 0;
  for (let i = 0; i + 1 < rle.length; i += 2) {
    const val = rle[i];
    const count = rle[i + 1];
    const end = Math.min(target.length, offset + count);
    target.fill(val, offset, end);
    offset = end;
    if (offset >= target.length) break;
  }
}
