import type { Library } from '../../domain/models';
import type { CloudLibrarySnapshot, SyncTombstones } from '../../domain/sync';
import { ApiClientError } from '../../ports/AuthPort';
import type {
  CloudLibrarySyncPort,
  SaveCloudLibraryInput,
  SaveCloudLibraryResult,
} from '../../ports/CloudLibrarySyncPort';

interface ApiSuccessEnvelope<T> {
  readonly data: T;
}

interface ApiErrorEnvelope {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
    readonly details?: {
      readonly revision?: number;
      readonly library?: Library;
      readonly tombstones?: SyncTombstones;
    };
  };
}

export class HttpCloudLibrarySyncAdapter implements CloudLibrarySyncPort {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: { baseUrl?: string; fetchFn?: typeof fetch }) {
    this.baseUrl = options?.baseUrl ?? '';
    this.fetchFn = options?.fetchFn ?? ((input, init) => fetch(input, init));
  }

  async getLibrary(
    sinceRevision?: number,
    signal?: AbortSignal,
  ): Promise<CloudLibrarySnapshot> {
    const query =
      sinceRevision !== undefined
        ? `?sinceRevision=${encodeURIComponent(String(sinceRevision))}`
        : '';
    const response = await this.fetchFn(
      `${this.baseUrl}/api/me/library${query}`,
      {
        method: 'GET',
        credentials: 'include',
        signal,
      },
    );

    const payload = await this.parseJson(response);
    if (!response.ok) {
      throw this.toApiError(response.status, payload);
    }

    const envelope = payload as ApiSuccessEnvelope<CloudLibrarySnapshot> | null;
    if (!envelope || !('data' in envelope)) {
      throw new ApiClientError(
        response.status,
        'INVALID_RESPONSE',
        'Unexpected server response format.',
      );
    }
    return envelope.data;
  }

  async saveLibrary(
    input: SaveCloudLibraryInput,
    signal?: AbortSignal,
  ): Promise<SaveCloudLibraryResult> {
    const response = await this.fetchFn(`${this.baseUrl}/api/me/library`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal,
    });

    const payload = await this.parseJson(response);

    if (response.status === 409) {
      const err = (payload as ApiErrorEnvelope | null)?.error;
      if (
        err?.code === 'REVISION_CONFLICT' &&
        err.details &&
        typeof err.details.revision === 'number' &&
        err.details.library &&
        err.details.tombstones
      ) {
        return {
          ok: false,
          code: 'REVISION_CONFLICT',
          revision: err.details.revision,
          library: err.details.library,
          tombstones: err.details.tombstones,
        };
      }
    }

    if (!response.ok) {
      throw this.toApiError(response.status, payload);
    }

    const envelope = payload as ApiSuccessEnvelope<{
      readonly revision: number;
      readonly updatedAt: string;
    }> | null;
    if (!envelope || !('data' in envelope)) {
      throw new ApiClientError(
        response.status,
        'INVALID_RESPONSE',
        'Unexpected server response format.',
      );
    }

    return {
      ok: true,
      revision: envelope.data.revision,
      updatedAt: envelope.data.updatedAt,
    };
  }

  private async parseJson(response: Response): Promise<unknown> {
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return null;
    }
    return response.json();
  }

  private toApiError(status: number, payload: unknown): ApiClientError {
    const err = (payload as ApiErrorEnvelope | null)?.error;
    return new ApiClientError(
      status,
      err?.code ?? `HTTP_${status}`,
      err?.message ?? `Request failed with status ${status}`,
    );
  }
}
