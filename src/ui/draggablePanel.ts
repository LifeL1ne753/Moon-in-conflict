const VIEWPORT_MARGIN = 10;

/**
 * Synchronisiert die CSS-Variable `--top-hud-height` live mit der tatsächlichen
 * Unterkante von `#top-bar`, damit schwebende Panels niemals HUD-Buttons überdecken.
 */
export function observeTopHudHeight(topBar: HTMLElement, onChange?: () => void): void {
  const sync = (): void => {
    const rect = topBar.getBoundingClientRect();
    const bottomPx = Math.max(58, Math.ceil(rect.bottom));
    document.documentElement.style.setProperty('--top-hud-height', `${bottomPx}px`);
    onChange?.();
  };

  sync();
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(sync);
    observer.observe(topBar);
  }
  window.addEventListener('resize', sync);
  document.addEventListener('fullscreenchange', sync);
}

/**
 * Macht ein HUD-Panel (wie das Baumenü) sowohl ein- als auch ausgeklappt über einen
 * Drag-Handle frei innerhalb der sichtbaren Kartenfläche unterhalb der oberen HUD-Leiste verschiebbar.
 */
export class DraggablePanelController {
  private readonly panel: HTMLElement;
  private readonly handle: HTMLElement;
  private readonly getMinTop: () => number;

  private pointerId: number | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private hasCustomPosition = false;
  private currentLeft = VIEWPORT_MARGIN;
  private currentTop = 78;

  constructor(panel: HTMLElement, handle: HTMLElement, getMinTop: () => number) {
    this.panel = panel;
    this.handle = handle;
    this.getMinTop = getMinTop;

    this.handle.addEventListener('pointerdown', this.onPointerDown);
    this.handle.addEventListener('pointermove', this.onPointerMove);
    this.handle.addEventListener('pointerup', this.onPointerUp);
    this.handle.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('resize', () => this.clampToViewport());
    document.addEventListener('fullscreenchange', () => this.clampToViewport());
  }

  /** Hält das Panel nach Ein-/Ausklappen oder Fenster-Resize innerhalb der sichtbaren Kartenfläche. */
  clampToViewport(): void {
    const minTop = this.getMinTop();
    if (!this.hasCustomPosition) {
      this.panel.style.left = '';
      this.panel.style.top = '';
      this.updateDynamicMaxHeight(minTop);
      return;
    }
    this.applyPosition(this.currentLeft, this.currentTop);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const rect = this.panel.getBoundingClientRect();
    this.pointerId = e.pointerId;
    this.dragOffsetX = e.clientX - rect.left;
    this.dragOffsetY = e.clientY - rect.top;
    this.hasCustomPosition = true;
    this.panel.classList.add('dragging');
    this.handle.setPointerCapture(e.pointerId);
    this.applyPosition(rect.left, rect.top);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    this.applyPosition(e.clientX - this.dragOffsetX, e.clientY - this.dragOffsetY);
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.pointerId) return;
    e.stopPropagation();
    this.pointerId = null;
    this.panel.classList.remove('dragging');
    if (this.handle.hasPointerCapture(e.pointerId)) {
      this.handle.releasePointerCapture(e.pointerId);
    }
    this.clampToViewport();
  };

  private applyPosition(rawLeft: number, rawTop: number): void {
    const minTop = this.getMinTop();
    const rect = this.panel.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const maxLeft = Math.max(VIEWPORT_MARGIN, vw - rect.width - VIEWPORT_MARGIN);
    const left = Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, rawLeft));

    // Maximale Höhe berücksichtigen, damit das Panel unterhalb des Top-HUD bleibt
    const maxTop = Math.max(minTop, vh - Math.min(rect.height, vh - minTop - VIEWPORT_MARGIN) - VIEWPORT_MARGIN);
    const top = Math.max(minTop, Math.min(maxTop, rawTop));

    this.currentLeft = Math.round(left);
    this.currentTop = Math.round(top);
    this.panel.style.left = `${this.currentLeft}px`;
    this.panel.style.top = `${this.currentTop}px`;
    this.updateDynamicMaxHeight(this.currentTop);
  }

  private updateDynamicMaxHeight(topPx: number): void {
    const available = Math.max(120, window.innerHeight - topPx - 76);
    this.panel.style.maxHeight = `${Math.round(available)}px`;
  }
}
