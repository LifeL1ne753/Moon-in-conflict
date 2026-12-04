/**
 * Steuert das Ein- und Ausklappen der Minimap im oberen rechten Dock (#top-right-dock):
 * - Touch-freundliche Schaltfläche direkt im Minimap-Kopf
 * - Gibt im eingeklappten Zustand Spielfläche frei und erweitert den verfügbaren Platz für das Gebäudemenü
 * - Zeigt aktive Gefechts-, Planetenangriffs- und Superwaffen-Hinweise auch im eingeklappten Zustand an
 */
export class MinimapCollapseController {
  private readonly dock = document.getElementById('top-right-dock') as HTMLElement;
  private readonly container = document.getElementById('minimap-container') as HTMLElement;
  private readonly toggleBtn = document.getElementById('btn-minimap-toggle') as HTMLButtonElement;
  private readonly toggleLabel = document.getElementById('minimap-toggle-label') as HTMLSpanElement;
  private readonly toggleChevron = document.getElementById('minimap-toggle-chevron') as HTMLSpanElement;
  private readonly alertBadge = document.getElementById('minimap-alert-badge') as HTMLSpanElement;
  private readonly alertText = document.getElementById('minimap-alert-text') as HTMLSpanElement;

  private readonly onCollapsedChange?: (collapsed: boolean) => void;
  private collapsed = false;
  private lastAlertLabel: string | null = null;

  constructor(onCollapsedChange?: (collapsed: boolean) => void) {
    this.onCollapsedChange = onCollapsedChange;
    this.toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setCollapsed(!this.collapsed);
    });
    this.applyCollapsedDom();
  }

  isCollapsed(): boolean {
    return this.collapsed;
  }

  setCollapsed(collapsed: boolean): void {
    if (this.collapsed === collapsed) return;
    this.collapsed = collapsed;
    this.applyCollapsedDom();
    this.onCollapsedChange?.(collapsed);
  }

  syncAlert(alertLabel: string | null): void {
    if (alertLabel === this.lastAlertLabel) return;
    this.lastAlertLabel = alertLabel;
    const hasAlert = alertLabel !== null;
    this.container.classList.toggle('has-alert', hasAlert);
    this.alertBadge.classList.toggle('hidden', !hasAlert);
    if (alertLabel !== null) {
      this.alertText.textContent = alertLabel;
    }
  }

  private applyCollapsedDom(): void {
    this.container.classList.toggle('collapsed', this.collapsed);
    this.dock.classList.toggle('minimap-collapsed', this.collapsed);
    this.toggleBtn.setAttribute('aria-expanded', this.collapsed ? 'false' : 'true');
    this.toggleBtn.title = this.collapsed ? 'Minimap ausklappen' : 'Minimap einklappen';
    this.toggleLabel.textContent = this.collapsed ? 'Ausklappen' : 'Einklappen';
    this.toggleChevron.textContent = this.collapsed ? '▾' : '▴';
  }
}
