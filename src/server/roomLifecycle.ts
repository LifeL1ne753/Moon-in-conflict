import type { EarthContinentId } from '../config/themes';
import { DISCONNECT_GRACE_SEC } from '../network/protocol';
import { getEnemyTeam, getTeammatesInActiveSlots, TEAM_SLOTS_3V3 } from '../simulation/teams';
import type { MatchMode, OwnerId } from '../types/game';
import type { AuthoritativeSimulation } from './authoritativeSim';
import {
  broadcastToastToRoom,
  sendMatchStartedToSeat,
  sendPauseStateToSeat,
  sendRoomJoinedToSeat
} from './roomMessaging';
import { getHumanSeats, type RoomSeat } from './roomSeats';

export interface RoomDisconnectContext {
  roomCode: string;
  mode: MatchMode;
  seats: Record<OwnerId, RoomSeat | null>;
  sim: AuthoritativeSimulation | null;
  status: 'waiting' | 'countdown' | 'in_match' | 'finished';
  paused: boolean;
  disconnectedSlot: OwnerId | null;
  graceRemainingSec: number;
  getLobbyState: () => import('../network/protocol').LobbyState;
  cancelCountdown: () => void;
  broadcastLobby: () => void;
  broadcastPauseState: () => void;
  broadcastSnapshots: (nowMs: number, forceFullFog: boolean) => void;
  sendToSeat: (seat: RoomSeat, msg: import('../network/protocol').ServerMessage) => void;
  setStatus: (status: 'waiting' | 'countdown' | 'in_match' | 'finished') => void;
  clearPause: () => void;
}

/**
 * Verarbeitet aktives Verlassen eines menschlichen Sitzplatzes in Lobby (inkl. Host-Promotion)
 * oder im laufenden Match (im Team-Modus Delegation an verbundenen menschlichen Teamkollegen).
 */
export function processSeatLeave(ctx: RoomDisconnectContext, seat: RoomSeat): void {
  if (ctx.status === 'in_match' && ctx.sim && !ctx.sim.matchResult) {
    seat.connected = false;
    seat.ws = null;
    const nowMs = Date.now();

    if (ctx.sim.isOwnerDefeated(seat.slot)) {
      broadcastToastToRoom(
        ctx.seats,
        `${seat.name} (bereits besiegt) hat das Match verlassen.`,
        'info',
        seat
      );
      return;
    }

    const mateSlot =
      getTeammatesInActiveSlots(seat.slot, ctx.sim.activeSlots).find((m) => {
        const ms = ctx.seats[m];
        return Boolean(ms && ms.kind === 'human' && ms.connected && !ctx.sim!.isOwnerDefeated(m));
      }) ?? null;
    const mateSeat = mateSlot ? ctx.seats[mateSlot] : null;
    if (mateSeat && mateSeat.kind === 'human' && mateSeat.connected) {
      ctx.sim.delegateDisconnectedOwner(seat.slot, mateSeat.slot);
      if (ctx.disconnectedSlot === seat.slot) {
        ctx.clearPause();
        ctx.broadcastPauseState();
      }
      broadcastToastToRoom(
        ctx.seats,
        `${seat.name} hat das Match verlassen – ${mateSeat.name} übernimmt Einheiten, Gebäude & Ressourcen!`,
        'danger',
        seat
      );
      ctx.broadcastSnapshots(nowMs, true);
      return;
    }

    const winnerTeam = getEnemyTeam(seat.team);
    ctx.clearPause();
    ctx.sim.forceTeamVictory(
      winnerTeam,
      ctx.sim.activeSlots.length > 2
        ? 'Alle menschlichen Spieler des gegnerischen Teams haben das Match verlassen.'
        : 'Gegner hat das Match aktiv verlassen.'
    );
    ctx.setStatus('finished');
    ctx.broadcastPauseState();
    ctx.broadcastSnapshots(nowMs, true);
    return;
  }

  if (ctx.status === 'finished') {
    ctx.seats[seat.slot] = null;
    return;
  }

  ctx.seats[seat.slot] = null;
  ctx.cancelCountdown();

  if (seat.isHost) {
    const remainingHumans = getHumanSeats(ctx.seats);
    const promoted = remainingHumans.find((h) => h.connected) ?? remainingHumans[0];
    if (promoted) {
      promoted.isHost = true;
      promoted.ready = false;
      if (promoted.connected) {
        sendRoomJoinedToSeat(ctx.roomCode, promoted, ctx.getLobbyState());
        ctx.sendToSeat(promoted, {
          type: 'TOAST',
          message: 'Host hat den Raum verlassen – du bist jetzt der neue Host',
          variant: 'info'
        });
      }
    }
  }

  ctx.broadcastLobby();
}

/**
 * Entfernt getrennte Spieler aus einer offenen Warte-Lobby nach Ablauf der 15s-Gnadenfrist,
 * solange noch mindestens ein anderer Spieler verbunden ist.
 */
export function pruneDisconnectedWaitingSeats(
  ctx: RoomDisconnectContext,
  nowMs: number,
  graceMs: number
): void {
  if (ctx.status !== 'waiting' && ctx.status !== 'countdown') return;
  const expired = getHumanSeats(ctx.seats).filter(
    (s) => !s.connected && s.disconnectedAtMs !== null && nowMs - s.disconnectedAtMs >= graceMs
  );
  for (const seat of expired) {
    processSeatLeave(ctx, seat);
  }
}

/**
 * Synchronisiert einen wiederverbundenen Spieler in einem laufenden oder beendeten Match
 * inkl. Aufhebung der Disconnect-Pause und Rückgabe delegierter Einheiten/Gebäude.
 */
export function syncReconnectedInMatchSeat(
  ctx: RoomDisconnectContext,
  seat: RoomSeat,
  continent: EarthContinentId,
  tickCount: number
): void {
  if (!ctx.sim) return;
  const nowMs = Date.now();
  const restoredFrom = ctx.sim.restoreReconnectedOwner(seat.slot);
  const allHumansConnected = getHumanSeats(ctx.seats).every(
    (s) => s.connected || ctx.sim!.delegatedTo.has(s.slot) || ctx.sim!.isOwnerDefeated(s.slot)
  );

  if (ctx.paused && allHumansConnected) {
    ctx.clearPause();
    ctx.broadcastPauseState();
    broadcastToastToRoom(
      ctx.seats,
      `${seat.name} ist wieder verbunden – Match wird fortgesetzt!`,
      'info',
      seat
    );
  } else if (restoredFrom) {
    broadcastToastToRoom(
      ctx.seats,
      `${seat.name} ist wieder verbunden – Einheiten & Gebäude zurückgegeben!`,
      'info',
      seat
    );
  }

  sendMatchStartedToSeat(
    ctx.sim,
    ctx.roomCode,
    ctx.mode,
    continent,
    seat,
    ctx.seats,
    tickCount,
    nowMs
  );
  ctx.sendToSeat(seat, {
    type: 'TOAST',
    message: 'Verbindung wiederhergestellt – Spielstand synchronisiert',
    variant: 'info'
  });
  if (ctx.paused && !allHumansConnected) {
    const dcName = ctx.disconnectedSlot ? ctx.seats[ctx.disconnectedSlot]?.name ?? null : null;
    sendPauseStateToSeat(
      seat,
      ctx.paused,
      ctx.disconnectedSlot,
      dcName,
      ctx.graceRemainingSec,
      ctx.mode
    );
  }
  if (restoredFrom) ctx.broadcastSnapshots(nowMs, true);
}

/**
 * Löst den Ablauf der 30s-Reconnect-Kulanzzeit auf:
 * Übergibt getrennte Spieler an einen verbundenen menschlichen Teamkollegen (falls vorhanden)
 * oder beendet das Match zugunsten des verbundenen Teams.
 */
export function resolveRoomGraceTimeout(ctx: RoomDisconnectContext, nowMs: number): void {
  if (!ctx.sim || ctx.sim.matchResult) return;
  ctx.clearPause();

  const teamHasActiveMember = (team: 'teamLeft' | 'teamRight') =>
    TEAM_SLOTS_3V3[team].some((s) => {
      const seat = ctx.seats[s];
      return Boolean(seat && !ctx.sim!.isOwnerDefeated(s) && (seat.kind === 'bot' || seat.connected));
    });

  const anyHumanConnected = getHumanSeats(ctx.seats).some((s) => s.connected);
  if (!anyHumanConnected) {
    ctx.setStatus('finished');
    return;
  }

  const leftAlive = teamHasActiveMember('teamLeft');
  const rightAlive = teamHasActiveMember('teamRight');

  if (!leftAlive) {
    ctx.sim.forceTeamVictory(
      'teamRight',
      `Team Links hat die Verbindung verloren (${DISCONNECT_GRACE_SEC}s Kulanzzeit abgelaufen).`
    );
    ctx.setStatus('finished');
    ctx.broadcastPauseState();
    ctx.broadcastSnapshots(nowMs, true);
    return;
  }
  if (!rightAlive) {
    ctx.sim.forceTeamVictory(
      'teamLeft',
      `Team Rechts hat die Verbindung verloren (${DISCONNECT_GRACE_SEC}s Kulanzzeit abgelaufen).`
    );
    ctx.setStatus('finished');
    ctx.broadcastPauseState();
    ctx.broadcastSnapshots(nowMs, true);
    return;
  }

  for (const seat of getHumanSeats(ctx.seats)) {
    if (seat.connected || ctx.sim.isOwnerDefeated(seat.slot)) continue;
    const mateSlot =
      getTeammatesInActiveSlots(seat.slot, ctx.sim.activeSlots).find((m) => {
        const ms = ctx.seats[m];
        return Boolean(ms && ms.kind === 'human' && ms.connected && !ctx.sim!.isOwnerDefeated(m));
      }) ?? null;
    const mateSeat = mateSlot ? ctx.seats[mateSlot] : null;
    if (
      mateSeat &&
      mateSeat.kind === 'human' &&
      mateSeat.connected &&
      ctx.sim.delegateDisconnectedOwner(seat.slot, mateSeat.slot)
    ) {
      broadcastToastToRoom(
        ctx.seats,
        `${DISCONNECT_GRACE_SEC}s abgelaufen: ${mateSeat.name} übernimmt Einheiten, Gebäude & Ressourcen von ${seat.name} bis zum Reconnect!`,
        'info'
      );
    }
  }

  ctx.broadcastPauseState();
  ctx.broadcastSnapshots(nowMs, true);
}
