import type { Library } from '../domain/models';
import type { CloudLibrarySnapshot, SyncTombstones } from '../domain/sync';

export interface SaveCloudLibraryInput {
  readonly baseRevision: number;
  readonly library: Library;
  readonly tombstones: SyncTombstones;
}

export type SaveCloudLibraryResult =
  | {
      readonly ok: true;
      readonly revision: number;
      readonly updatedAt: string;
    }
  | {
      readonly ok: false;
      readonly code: 'REVISION_CONFLICT';
      readonly revision: number;
      readonly library: Library;
      readonly tombstones: SyncTombstones;
    };

export interface CloudLibrarySyncPort {
  getLibrary(
    sinceRevision?: number,
    signal?: AbortSignal,
  ): Promise<CloudLibrarySnapshot>;
  saveLibrary(
    input: SaveCloudLibraryInput,
    signal?: AbortSignal,
  ): Promise<SaveCloudLibraryResult>;
}
