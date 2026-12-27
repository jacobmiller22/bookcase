import type {
  AppBuildInfo,
  AppInstallMetadata,
  AppMetadataPort,
} from '../../ports/AppMetadataPort';
import type { ClockPort } from '../../ports/SystemPorts';

export const APP_META_STORAGE_KEY = 'bookcase:app-meta:v1';

function isValidStoredMetadata(value: unknown): value is AppInstallMetadata {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.version === 'string' &&
    typeof obj.buildId === 'string' &&
    typeof obj.releasedAt === 'string' &&
    typeof obj.installedAt === 'string' &&
    (obj.updatedAt === null || typeof obj.updatedAt === 'string') &&
    (obj.previousVersion === null ||
      obj.previousVersion === undefined ||
      typeof obj.previousVersion === 'string')
  );
}

export class LocalStorageAppMetadataAdapter implements AppMetadataPort {
  private readonly metadata: AppInstallMetadata;

  constructor(buildInfo: AppBuildInfo, clock: ClockPort, storage?: Storage) {
    const resolvedStorage =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const now = clock.nowIso();

    let stored: AppInstallMetadata | null = null;
    if (resolvedStorage) {
      try {
        const raw = resolvedStorage.getItem(APP_META_STORAGE_KEY);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (isValidStoredMetadata(parsed)) {
            stored = {
              ...parsed,
              previousVersion: parsed.previousVersion ?? null,
            };
          }
        }
      } catch {
        stored = null;
      }
    }

    if (!stored) {
      this.metadata = {
        version: buildInfo.version,
        buildId: buildInfo.buildId,
        releasedAt: buildInfo.releasedAt,
        installedAt: now,
        updatedAt: null,
        previousVersion: null,
      };
    } else if (
      stored.version === buildInfo.version &&
      stored.buildId === buildInfo.buildId &&
      stored.releasedAt === buildInfo.releasedAt
    ) {
      this.metadata = stored;
    } else {
      this.metadata = {
        version: buildInfo.version,
        buildId: buildInfo.buildId,
        releasedAt: buildInfo.releasedAt,
        installedAt: stored.installedAt,
        updatedAt: now,
        previousVersion: stored.version,
      };
    }

    if (resolvedStorage) {
      try {
        resolvedStorage.setItem(APP_META_STORAGE_KEY, JSON.stringify(this.metadata));
      } catch {
        // Ignore storage write failures (e.g. private browsing or quota limits).
      }
    }
  }

  getMetadata(): AppInstallMetadata {
    return this.metadata;
  }
}
