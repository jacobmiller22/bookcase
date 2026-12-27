import type { HapticsPort } from '../../ports/HapticsPort';

/**
 * Triggers tactile feedback on mobile browsers:
 * - Uses `navigator.vibrate` where supported (Android / Chrome).
 * - Falls back to the iOS 17.4+ Safari `<input type="checkbox" switch />`
 *   Taptic Engine trigger when `navigator.vibrate` is unavailable.
 */
export class BrowserHapticsAdapter implements HapticsPort {
  private iosSwitchLabel: HTMLLabelElement | null = null;

  private triggerIosSwitchHaptic(): void {
    if (typeof document === 'undefined' || !document.body) {
      return;
    }
    try {
      if (!this.iosSwitchLabel || !document.body.contains(this.iosSwitchLabel)) {
        const label = document.createElement('label');
        label.setAttribute('aria-hidden', 'true');
        label.style.position = 'fixed';
        label.style.left = '-9999px';
        label.style.top = '-9999px';
        label.style.opacity = '0';
        label.style.pointerEvents = 'none';

        const input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('switch', '');
        input.tabIndex = -1;

        label.appendChild(input);
        document.body.appendChild(label);
        this.iosSwitchLabel = label;
      }
      this.iosSwitchLabel.click();
    } catch {
      // Ignore in restricted or non-DOM environments.
    }
  }

  triggerScanSuccess(): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        if (navigator.vibrate(50)) {
          return;
        }
      } catch {
        // Fall through to iOS switch haptic.
      }
    }
    this.triggerIosSwitchHaptic();
  }

  triggerScanWarning(): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        if (navigator.vibrate([40, 60, 40])) {
          return;
        }
      } catch {
        // Fall through to iOS switch haptic.
      }
    }
    this.triggerIosSwitchHaptic();
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        this.triggerIosSwitchHaptic();
      }, 90);
    }
  }
}
