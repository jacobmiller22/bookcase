export interface AppBuildInfo {
  readonly version: string;
  readonly buildId: string;
  readonly releasedAt: string;
}

export interface AppInstallMetadata {
  readonly version: string;
  readonly buildId: string;
  readonly releasedAt: string;
  readonly installedAt: string;
  readonly updatedAt: string | null;
  readonly previousVersion: string | null;
}

export interface AppMetadataPort {
  getMetadata(): AppInstallMetadata;
}
