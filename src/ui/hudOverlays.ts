import type { PauseStatePayload } from '../network/protocol';
import type { MatchResult } from '../types/game';

/**
 * Steuert die Pause-/Reconnect- und Match-Ergebnis-Overlays (Sieg/Niederlage) des HUD.
 */
export class HudOverlayController {
  private readonly resultOverlay = document.getElementById('match-result-overlay') as HTMLElement;
  private readonly resultCard = document.getElementById('result-card') as HTMLDivElement;
  private readonly resultHeading = document.getElementById('result-heading') as HTMLHeadingElement;
  private readonly resultReason = document.getElementById('result-reason') as HTMLParagraphElement;
  private readonly resultStats = document.getElementById('result-stats') as HTMLDivElement;
  private readonly btnRestart = document.getElementById('btn-restart-match') as HTMLButtonElement;
  private readonly btnResultMenu = document.getElementById('btn-result-menu') as HTMLButtonElement;

  private readonly pauseOverlay = document.getElementById('pause-overlay') as HTMLElement;
  private readonly pauseTitle = document.getElementById('pause-title') as HTMLHeadingElement;
  private readonly pauseReason = document.getElementById('pause-reason') as HTMLParagraphElement;
  private readonly pauseCountdown = document.getElementById('pause-countdown') as HTMLDivElement;
  private readonly btnPauseRetry = document.getElementById('btn-pause-retry') as HTMLButtonElement;
  private readonly btnPauseLeave = document.getElementById('btn-pause-leave') as HTMLButtonElement;

  private shownResult = false;

  constructor(callbacks: {
    onRestartMatch: () => void;
    onBackToMenu: () => void;
    onLeaveMatch: () => void;
    onRetryReconnect: () => void;
  }) {
    this.btnRestart.addEventListener('click', () => callbacks.onRestartMatch());
    this.btnResultMenu.addEventListener('click', () => callbacks.onBackToMenu());
    this.btnPauseRetry.addEventListener('click', () => callbacks.onRetryReconnect());
    this.btnPauseLeave.addEventListener('click', () => callbacks.onLeaveMatch());
  }

  setOnlineMode(online: boolean): void {
    this.btnRestart.classList.toggle('hidden', online);
  }

  syncPauseState(pause: PauseStatePayload | null, isLocalReconnecting: boolean): void {
    if (!pause?.paused && !isLocalReconnecting) {
      this.pauseOverlay.classList.add('hidden');
      return;
    }
    this.pauseOverlay.classList.remove('hidden');
    if (isLocalReconnecting) {
      this.pauseTitle.textContent = 'VERBINDUNG UNTERBROCHEN';
      this.pauseReason.textContent =
        'Automatischer Reconnect läuft (30s-Kulanzzeit aktiv). Dein Spielstand bleibt erhalten.';
      this.pauseCountdown.textContent = 'Reconnect...';
      this.btnPauseRetry.classList.remove('hidden');
    } else if (pause) {
      this.pauseTitle.textContent = 'MATCH PAUSIERT';
      this.pauseReason.textContent = pause.reason;
      this.pauseCountdown.textContent = `${Math.max(0, pause.remainingSec)} s`;
      this.btnPauseRetry.classList.add('hidden');
    }
  }

  syncMatchResult(result: MatchResult | null, playerHe3Harvested: number): void {
    if (!result) {
      if (this.shownResult) {
        this.shownResult = false;
        this.resultOverlay.classList.add('hidden');
      }
      return;
    }
    if (this.shownResult) return;
    this.shownResult = true;

    const isVictory = result.winner === 'player';
    this.resultCard.classList.toggle('defeat', !isVictory);
    this.resultHeading.textContent = isVictory ? 'SIEG' : 'NIEDERLAGE';
    this.resultReason.textContent = result.reason;

    const mins = Math.floor(result.stats.durationSec / 60);
    const secs = Math.floor(result.stats.durationSec % 60);
    const durStr = `${mins}:${secs.toString().padStart(2, '0')} min`;

    const feCollected = Math.floor(result.stats.feHarvested?.player ?? 0);
    const playerScore = Math.floor(result.stats.scores?.player ?? 0);
    this.resultStats.innerHTML = `
      <div class="stat-box"><div class="stat-box-label">Eigene Punktzahl</div><div class="stat-box-value">${playerScore.toLocaleString('de-DE')} Pkt</div></div>
      <div class="stat-box"><div class="stat-box-label">Spieldauer</div><div class="stat-box-value">${durStr}</div></div>
      <div class="stat-box"><div class="stat-box-label">Fe gefördert</div><div class="stat-box-value">${feCollected.toLocaleString('de-DE')} Fe</div></div>
      <div class="stat-box"><div class="stat-box-label">³He gefördert</div><div class="stat-box-value">${Math.floor(playerHe3Harvested)} ³He</div></div>
      <div class="stat-box"><div class="stat-box-label">Einheiten gebaut / verloren</div><div class="stat-box-value">${result.stats.unitsBuilt.player} / ${result.stats.unitsLost.player}</div></div>
      <div class="stat-box"><div class="stat-box-label">Feind-Gebäude zerstört</div><div class="stat-box-value">${result.stats.buildingsDestroyed.player}</div></div>
    `;
    this.resultOverlay.classList.remove('hidden');
  }
}
