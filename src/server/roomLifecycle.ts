import { DISCONNECT_GRACE_SEC } from '../network/protocol';
import { getEnemyTeam, getTeamMembers, getTeammateOwner } from '../simulation/teams';
import type { MatchMode, OwnerId } from '../types/game';
import type { AuthoritativeSimulation } from './authoritativeSim';
import { broadcastToastToRoom, sendRoomJoinedToSeat } from './roomMessaging';
import { getOccupiedSeats, type RoomSeat } from './roomSeats';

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
 * Verarbeitet aktives Verlassen eines Sitzplatzes in Lobby (inkl. Host-Promotion)
 * oder im laufenden 1v1-/2v2-Match (im 2v2 sofortige Delegation an Teamkollegen, falls verbunden).
 */
export function processSeatLeave(ctx: RoomDisconnectContext, seat: RoomSeat): void {
  if (ctx.status === 'in_match' && ctx.sim && !ctx.sim.matchResult) {
    seat.connected = false;
    seat.ws = null;
    const nowMs = Date.now();

    if (ctx.mode === '2v2') {
      const mateSlot = getTeammateOwner(seat.slot, '2v2');
      const mateSeat = mateSlot ? ctx.seats[mateSlot] : null;
      if (mateSeat?.connected) {
        ctx.sim.delegateDisconnectedOwner(seat.slot, mateSeat.slot);
        if (ctx.disconnectedSlot === seat.slot) {
          ctx.clearPause();
          ctx.broadcastPauseState();
        }
        broadcastToastToRoom(
          ctx.seats,
          ctx.mode,
          `${seat.name} hat das Match verlassen – ${mateSeat.name} übernimmt Einheiten, Gebäude & Ressourcen!`,
          'danger',
          seat
        );
        ctx.broadcastSnapshots(nowMs, true);
        return;
      }
    }

    const winnerTeam = getEnemyTeam(seat.team);
    ctx.clearPause();
    ctx.sim.forceTeamVictory(
      winnerTeam,
      ctx.mode === '2v2'
        ? 'Alle Spieler des gegnerischen Teams haben das Match verlassen.'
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
    const remaining = getOccupiedSeats(ctx.seats, ctx.mode);
    if (remaining.length > 0) {
      const promoted = remaining[0];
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
 * - Im `1v1`: Sieg für den verbundenen Gegenspieler.
 * - Im `2v2`: Übergibt alle Einheiten, Gebäude & Ressourcen des getrennten Spielers an seinen
 *   verbundenen Teamkollegen bis zum Reconnect (oder beendet das Match, falls ein ganzes Team fehlt).
 */
export function resolveRoomGraceTimeout(ctx: RoomDisconnectContext, nowMs: number): void {
  if (!ctx.sim || ctx.sim.matchResult) return;
  ctx.clearPause();

  if (ctx.mode === '2v2') {
    const leftConn = getTeamMembers('teamLeft', '2v2').filter((s) => ctx.seats[s]?.connected);
    const rightConn = getTeamMembers('teamRight', '2v2').filter((s) => ctx.seats[s]?.connected);

    if (leftConn.length === 0 && rightConn.length === 0) {
      ctx.setStatus('finished');
      return;
    }
    if (leftConn.length === 0) {
      ctx.sim.forceTeamVictory(
        'teamRight',
        `Team Links hat die Verbindung verloren (${DISCONNECT_GRACE_SEC}s Kulanzzeit abgelaufen).`
      );
      ctx.setStatus('finished');
      ctx.broadcastPauseState();
      ctx.broadcastSnapshots(nowMs, true);
      return;
    }
    if (rightConn.length === 0) {
      ctx.sim.forceTeamVictory(
        'teamLeft',
        `Team Rechts hat die Verbindung verloren (${DISCONNECT_GRACE_SEC}s Kulanzzeit abgelaufen).`
      );
      ctx.setStatus('finished');
      ctx.broadcastPauseState();
      ctx.broadcastSnapshots(nowMs, true);
      return;
    }

    for (const seat of getOccupiedSeats(ctx.seats, '2v2')) {
      if (seat.connected) continue;
      const mateSlot = getTeammateOwner(seat.slot, '2v2');
      const mateSeat = mateSlot ? ctx.seats[mateSlot] : null;
      if (mateSeat?.connected && ctx.sim.delegateDisconnectedOwner(seat.slot, mateSeat.slot)) {
        broadcastToastToRoom(
          ctx.seats,
          '2v2',
          `${DISCONNECT_GRACE_SEC}s abgelaufen: ${mateSeat.name} übernimmt Einheiten, Gebäude & Ressourcen von ${seat.name} bis zum Reconnect!`,
          'info'
        );
      }
    }

    ctx.broadcastPauseState();
    ctx.broadcastSnapshots(nowMs, true);
    return;
  }

  const pConn = !!ctx.seats.player?.connected;
  const oConn = !!ctx.seats.opponent?.connected;
  const reason = `Gegner hat die Verbindung verloren (${DISCONNECT_GRACE_SEC}s Kulanzzeit abgelaufen).`;
  if (pConn && !oConn) ctx.sim.forceVictory('player', reason);
  else if (oConn && !pConn) ctx.sim.forceVictory('opponent', reason);
  else {
    ctx.setStatus('finished');
    return;
  }

  ctx.setStatus('finished');
  ctx.broadcastPauseState();
  ctx.broadcastSnapshots(nowMs, true);
}
