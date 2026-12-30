export interface R2DoubleOptions {
  readonly failHead?: boolean;
  readonly failGet?: boolean;
  readonly failPut?: boolean;
}

interface StoredR2Object {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly httpMetadata?: R2HTTPMetadata;
  readonly customMetadata?: Record<string, string>;
  readonly uploaded: Date;
}

function toUint8Array(
  value: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
): Promise<Uint8Array> {
  if (value === null) {
    return Promise.resolve(new Uint8Array(0));
  }
  if (typeof value === 'string') {
    return Promise.resolve(new TextEncoder().encode(value));
  }
  if (value instanceof ArrayBuffer) {
    return Promise.resolve(new Uint8Array(value.slice(0)));
  }
  if (ArrayBuffer.isView(value)) {
    return Promise.resolve(
      new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)),
    );
  }
  if (value instanceof Blob) {
    return value.arrayBuffer().then((buf) => new Uint8Array(buf));
  }
  return new Response(value).arrayBuffer().then((buf) => new Uint8Array(buf));
}

function toR2Object(entry: StoredR2Object): R2Object {
  return {
    key: entry.key,
    version: 'v1',
    size: entry.bytes.byteLength,
    etag: `etag-${entry.key}`,
    httpEtag: `"etag-${entry.key}"`,
    checksums: { toJSON: () => ({}) },
    uploaded: entry.uploaded,
    httpMetadata: entry.httpMetadata,
    customMetadata: entry.customMetadata,
    storageClass: 'Standard',
    writeHttpMetadata(headers: Headers) {
      if (entry.httpMetadata?.contentType) {
        headers.set('content-type', entry.httpMetadata.contentType);
      }
      if (entry.httpMetadata?.cacheControl) {
        headers.set('cache-control', entry.httpMetadata.cacheControl);
      }
    },
  } as unknown as R2Object;
}

function toR2ObjectBody(entry: StoredR2Object): R2ObjectBody {
  const base = toR2Object(entry);
  return {
    ...base,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(entry.bytes);
        controller.close();
      },
    }),
    bodyUsed: false,
    async arrayBuffer() {
      return entry.bytes.buffer.slice(
        entry.bytes.byteOffset,
        entry.bytes.byteOffset + entry.bytes.byteLength,
      );
    },
    async bytes() {
      return new Uint8Array(entry.bytes);
    },
    async text() {
      return new TextDecoder().decode(entry.bytes);
    },
    async json<T = unknown>() {
      return JSON.parse(new TextDecoder().decode(entry.bytes)) as T;
    },
    async blob() {
      return new Blob([entry.bytes], {
        type: entry.httpMetadata?.contentType ?? 'application/octet-stream',
      });
    },
  } as unknown as R2ObjectBody;
}

export function createR2Double(
  options?: R2DoubleOptions,
): R2Bucket & { readonly store: Map<string, StoredR2Object> } {
  const store = new Map<string, StoredR2Object>();

  const bucket = {
    store,
    async head(key: string): Promise<R2Object | null> {
      if (options?.failHead) {
        throw new Error('R2 unavailable');
      }
      const entry = store.get(key);
      return entry ? toR2Object(entry) : null;
    },
    async get(key: string): Promise<R2ObjectBody | null> {
      if (options?.failGet) {
        throw new Error('R2 unavailable');
      }
      const entry = store.get(key);
      return entry ? toR2ObjectBody(entry) : null;
    },
    async put(
      key: string,
      value: ReadableStream | ArrayBuffer | ArrayBufferView | string | Blob | null,
      putOptions?: R2PutOptions,
    ): Promise<R2Object | null> {
      if (options?.failPut) {
        throw new Error('R2 unavailable');
      }
      const bytes = await toUint8Array(value);
      const entry: StoredR2Object = {
        key,
        bytes,
        httpMetadata: putOptions?.httpMetadata as R2HTTPMetadata | undefined,
        customMetadata: putOptions?.customMetadata,
        uploaded: new Date(),
      };
      store.set(key, entry);
      return toR2Object(entry);
    },
    async delete(keys: string | string[]): Promise<void> {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        store.delete(k);
      }
    },
    async list(listOptions?: R2ListOptions): Promise<R2Objects> {
      const prefix = listOptions?.prefix ?? '';
      const limit = listOptions?.limit ?? 1000;
      const objects = Array.from(store.values())
        .filter((entry) => entry.key.startsWith(prefix))
        .slice(0, limit)
        .map((entry) => toR2Object(entry));
      return {
        objects,
        truncated: false,
        delimitedPrefixes: [],
      } as unknown as R2Objects;
    },
  };

  return bucket as unknown as R2Bucket & { readonly store: Map<string, StoredR2Object> };
}
