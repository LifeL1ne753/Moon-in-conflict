import { DISCONNECT_GRACE_SEC } from '../network/protocol';
import { getEnemyTeam, getTeammatesInActiveSlots, TEAM_SLOTS_3V3 } from '../simulation/teams';
import type { MatchMode, OwnerId } from '../types/game';
import type { AuthoritativeSimulation } from './authoritativeSim';
import { broadcastToastToRoom, sendRoomJoinedToSeat } from './roomMessaging';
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

    const mateSlot =
      getTeammatesInActiveSlots(seat.slot, ctx.sim.activeSlots).find((m) => {
        const ms = ctx.seats[m];
        return Boolean(ms && ms.kind === 'human' && ms.connected);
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

  ctx.seats[seat.slot] = null;
  ctx.cancelCountdown();

  if (seat.isHost) {
    const remainingHumans = getHumanSeats(ctx.seats);
    if (remainingHumans.length > 0) {
      const promoted = remainingHumans[0];
      promoted.isHost = true;
      promoted.ready = false;
      sendRoomJoinedToSeat(ctx.roomCode, promoted, ctx.getLobbyState());
      ctx.sendToSeat(promoted, {
        type: 'TOAST',
        message: 'Host hat den Raum verlassen – du bist jetzt der neue Host',
        variant: 'info'
      });
    }
  }

  ctx.broadcastLobby();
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
      return Boolean(seat && (seat.kind === 'bot' || seat.connected));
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
    if (seat.connected) continue;
    const mateSlot =
      getTeammatesInActiveSlots(seat.slot, ctx.sim.activeSlots).find((m) => {
        const ms = ctx.seats[m];
        return Boolean(ms && ms.kind === 'human' && ms.connected);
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
