interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface StandaloneNavigator extends Navigator {
  standalone?: boolean;
}

function getFullscreenElement(): Element | null {
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function isIosDevice(): boolean {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function isStandalonePwa(): boolean {
  const nav = navigator as StandaloneNavigator;
  return Boolean(nav.standalone) || window.matchMedia('(display-mode: fullscreen)').matches || window.matchMedia('(display-mode: standalone)').matches;
}

/**
 * Steuert den Vollbildmodus über die Fullscreen-API (inkl. Fallback-Hinweis auf iOS Safari)
 * zum Ausblenden von Browser-Adressleiste und System-Overlays.
 */
export class FullscreenController {
  private readonly button: HTMLButtonElement;
  private readonly showToast: (msg: string, variant?: 'info' | 'danger') => void;

  constructor(
    button: HTMLButtonElement,
    showToast: (msg: string, variant?: 'info' | 'danger') => void
  ) {
    this.button = button;
    this.showToast = showToast;

    this.button.addEventListener('click', () => {
      void this.toggle();
    });
    document.addEventListener('fullscreenchange', this.syncUi);
    document.addEventListener('webkitfullscreenchange', this.syncUi);
    this.syncUi();
  }

  private readonly syncUi = (): void => {
    const active = getFullscreenElement() !== null || isStandalonePwa();
    this.button.classList.toggle('active', active);
    this.button.setAttribute('aria-pressed', active ? 'true' : 'false');
    this.button.title = active ? 'Vollbildmodus beenden' : 'Vollbildmodus aktivieren (Browser-Leiste ausblenden)';
  };

  private async toggle(): Promise<void> {
    const doc = document as WebkitDocument;
    const root = document.documentElement as WebkitElement;

    if (getFullscreenElement()) {
      try {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } catch {
        // Ignore exit errors
      }
      this.syncUi();
      return;
    }

    if (isIosDevice() && !root.requestFullscreen && !root.webkitRequestFullscreen) {
      if (isStandalonePwa()) {
        this.showToast('Vollbildmodus ist über den Home-Bildschirm bereits aktiv', 'info');
      } else {
        this.showToast('Vollbild auf iOS: Tippe auf „Teilen → Zum Home-Bildschirm“', 'info');
      }
      return;
    }

    try {
      if (root.requestFullscreen) {
        try {
          await root.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await root.requestFullscreen();
        }
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      } else {
        this.showToast('Vollbildmodus wird von diesem Browser nicht unterstützt', 'info');
        return;
      }

      // Landscape-Sperre auf Mobilgeräten best-effort anfordern
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      orientation?.lock?.('landscape').catch(() => {});
    } catch {
      if (isIosDevice()) {
        this.showToast('Vollbild auf iOS: Tippe auf „Teilen → Zum Home-Bildschirm“', 'info');
      } else {
        this.showToast('Vollbild konnte nicht gestartet werden', 'danger');
      }
    } finally {
      this.syncUi();
    }
  }
}
