import type { ClockPort } from '../../ports/SystemPorts';

export class SystemClockAdapter implements ClockPort {
  nowIso(): string {
    return new Date().toISOString();
  }
}
