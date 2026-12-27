import type { HapticsPort } from '../../ports/HapticsPort';

/**
 * Triggers tactile and audio sensory feedback on mobile browsers:
 * - Uses `navigator.vibrate` where supported (Android / Chrome).
 * - Uses the iOS 17.4+ Safari `<input type="checkbox" switch />` Taptic Engine
 *   trigger during user gestures (and best-effort on scan).
 * - Plays a subtle Web Audio API confirmation chime (unlocked synchronously on
 *   user tap) because iOS Safari blocks `navigator.vibrate` and async Taptic
 *   triggers from non-gesture camera detection callbacks.
 */
export class BrowserHapticsAdapter implements HapticsPort {
  private iosSwitchLabel: HTMLLabelElement | null = null;
  private audioCtx: AudioContext | null = null;

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) {
      return null;
    }
    if (!this.audioCtx) {
      try {
        this.audioCtx = new Ctor();
      } catch {
        return null;
      }
    }
    return this.audioCtx;
  }

  private triggerIosSwitchHaptic(): void {
    if (typeof document === 'undefined' || !document.body) {
      return;
    }
    try {
      if (!this.iosSwitchLabel || !document.body.contains(this.iosSwitchLabel)) {
        const label = document.createElement('label');
        label.setAttribute('aria-hidden', 'true');
        label.style.position = 'fixed';
        label.style.top = '0';
        label.style.left = '0';
        label.style.width = '1px';
        label.style.height = '1px';
        label.style.overflow = 'hidden';
        label.style.clipPath = 'inset(50%)';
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

  private playTone(freqHz: number, durationMs: number, delayMs = 0): void {
    const ctx = this.getAudioContext();
    if (!ctx) {
      return;
    }
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const startTime = ctx.currentTime + delayMs / 1000;
      const stopTime = startTime + durationMs / 1000;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz, startTime);

      gain.gain.setValueAtTime(0.001, startTime);
      gain.gain.linearRampToValueAtTime(0.12, startTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, stopTime);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(stopTime + 0.01);
    } catch {
      // Ignore audio failures when blocked or unavailable.
    }
  }

  unlock(): void {
    const ctx = this.getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      try {
        void ctx.resume();
      } catch {
        // Ignore resume errors.
      }
    }
    this.triggerIosSwitchHaptic();
  }

  triggerScanSuccess(): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(50);
      } catch {
        // Ignore vibrate errors.
      }
    }
    this.triggerIosSwitchHaptic();
    this.playTone(880, 65, 0);
    this.playTone(1175, 90, 70);
  }

  triggerScanWarning(): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([40, 60, 40]);
      } catch {
        // Ignore vibrate errors.
      }
    }
    this.triggerIosSwitchHaptic();
    this.playTone(440, 70, 0);
    this.playTone(440, 70, 110);
  }
}
