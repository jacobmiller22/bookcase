import { describe, expect, it } from 'vitest';
import type { AppBuildInfo } from '../../ports/AppMetadataPort';
import type { ClockPort } from '../../ports/SystemPorts';
import {
  APP_META_STORAGE_KEY,
  LocalStorageAppMetadataAdapter,
} from '../system/LocalStorageAppMetadataAdapter';

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
}

function makeClock(iso: string): ClockPort {
  return { nowIso: () => iso };
}

describe('LocalStorageAppMetadataAdapter', () => {
  const buildV1: AppBuildInfo = {
    version: '0.1.0',
    buildId: 'abc1234',
    releasedAt: '2026-12-27T15:00:00.000Z',
  };

  it('records installedAt with updatedAt: null on first boot', () => {
    const storage = new MemoryStorage();
    const adapter = new LocalStorageAppMetadataAdapter(
      buildV1,
      makeClock('2026-12-27T16:00:00.000Z'),
      storage,
    );

    expect(adapter.getMetadata()).toEqual({
      ...buildV1,
      installedAt: '2026-12-27T16:00:00.000Z',
      updatedAt: null,
      previousVersion: null,
    });
  });

  it('preserves installedAt and updatedAt on repeat boot of the same build', () => {
    const storage = new MemoryStorage();
    new LocalStorageAppMetadataAdapter(
      buildV1,
      makeClock('2026-12-27T16:00:00.000Z'),
      storage,
    );

    const secondBoot = new LocalStorageAppMetadataAdapter(
      buildV1,
      makeClock('2026-12-28T09:00:00.000Z'),
      storage,
    );

    expect(secondBoot.getMetadata()).toEqual({
      ...buildV1,
      installedAt: '2026-12-27T16:00:00.000Z',
      updatedAt: null,
      previousVersion: null,
    });
  });

  it('preserves installedAt and records updatedAt + previousVersion when build changes', () => {
    const storage = new MemoryStorage();
    new LocalStorageAppMetadataAdapter(
      { version: '0.0.9', buildId: 'oldsha', releasedAt: '2026-12-20T12:00:00.000Z' },
      makeClock('2026-12-21T10:00:00.000Z'),
      storage,
    );

    const upgraded = new LocalStorageAppMetadataAdapter(
      buildV1,
      makeClock('2026-12-27T16:30:00.000Z'),
      storage,
    );

    expect(upgraded.getMetadata()).toEqual({
      ...buildV1,
      installedAt: '2026-12-21T10:00:00.000Z',
      updatedAt: '2026-12-27T16:30:00.000Z',
      previousVersion: '0.0.9',
    });
  });

  it('recovers safely if stored metadata JSON is corrupt', () => {
    const storage = new MemoryStorage();
    storage.setItem(APP_META_STORAGE_KEY, '{corrupt');

    const adapter = new LocalStorageAppMetadataAdapter(
      buildV1,
      makeClock('2026-12-27T16:00:00.000Z'),
      storage,
    );

    expect(adapter.getMetadata().installedAt).toBe('2026-12-27T16:00:00.000Z');
    expect(adapter.getMetadata().updatedAt).toBeNull();
  });
});
