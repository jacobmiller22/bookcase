import type { AppUpdateCheckResult, AppUpdatePort } from '../../ports/AppUpdatePort';
import type { PwaAutoUpdateHandle } from './pwaAutoUpdate';

export class PwaAppUpdateAdapter implements AppUpdatePort {
  constructor(
    private readonly handle: PwaAutoUpdateHandle | null,
    private readonly unavailableReason = 'Update checks are only available in production builds.',
  ) {}

  async checkForUpdate(): Promise<AppUpdateCheckResult> {
    if (!this.handle) {
      return {
        status: 'unavailable',
        reason: this.unavailableReason,
      };
    }
    return this.handle.checkNow();
  }
}
