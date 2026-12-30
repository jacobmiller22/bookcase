import { CORE_SCHEMA_TABLES, type DatabaseHealthResult } from './types';

/**
 * Verifies D1 database connectivity and ensures all core online-mode schema
 * tables exist in `sqlite_master`.
 */
export async function checkDatabaseHealth(db: D1Database): Promise<DatabaseHealthResult> {
  const startedAt = Date.now();

  try {
    const placeholders = CORE_SCHEMA_TABLES.map(() => '?').join(', ');
    const queryResult = await db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${placeholders})`,
      )
      .bind(...CORE_SCHEMA_TABLES)
      .all<{ name: string }>();

    const presentTables = new Set((queryResult.results ?? []).map((row) => row.name));
    const missingTables = CORE_SCHEMA_TABLES.filter((table) => !presentTables.has(table));

    if (missingTables.length > 0) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        missingTables,
        error: `Missing core schema tables: ${missingTables.join(', ')}`,
      };
    }

    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      missingTables: [],
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      missingTables: [...CORE_SCHEMA_TABLES],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
