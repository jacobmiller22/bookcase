import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

interface CompiledStatement {
  readonly query: string;
  readonly params: unknown[];
  executeRun: () => D1Result<unknown>;
  executeAll: <T>() => D1Result<T>;
  executeFirst: <T>() => T | null;
}

export interface TestSqliteD1Handle {
  readonly db: D1Database;
  readonly sqlite: DatabaseSync;
  readonly close: () => void;
}

function loadAllMigrations(migrationsDir: string): string[] {
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  return files.map((file) => readFileSync(resolve(migrationsDir, file), 'utf8'));
}

export function createTestSqliteD1(
  migrationsDir: string = resolve(process.cwd(), 'migrations'),
): TestSqliteD1Handle {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  for (const sql of loadAllMigrations(migrationsDir)) {
    sqlite.exec(sql);
  }

  const buildStatement = (query: string, params: unknown[] = []): CompiledStatement => ({
    query,
    params,
    executeRun() {
      const info = sqlite.prepare(query).run(...(params as never[]));
      const changes = Number(info.changes ?? 0);
      return {
        results: [],
        success: true,
        meta: {
          duration: 0,
          size_after: 0,
          rows_read: 0,
          rows_written: changes,
          last_row_id: Number(info.lastInsertRowid ?? 0),
          changed_db: changes > 0,
          changes,
        },
      };
    },
    executeAll<T>() {
      const results = sqlite.prepare(query).all(...(params as never[])) as T[];
      return {
        results,
        success: true,
        meta: {
          duration: 0,
          size_after: 0,
          rows_read: results.length,
          rows_written: 0,
          last_row_id: 0,
          changed_db: false,
          changes: 0,
        },
      };
    },
    executeFirst<T>() {
      const row = sqlite.prepare(query).get(...(params as never[])) as T | undefined;
      return row ?? null;
    },
  });

  const wrapStatement = (compiled: CompiledStatement): D1PreparedStatement => {
    const api = {
      __compiled: compiled,
      bind(...values: unknown[]) {
        return wrapStatement(buildStatement(compiled.query, values));
      },
      async first<T = unknown>(colName?: string) {
        const row = compiled.executeFirst<Record<string, unknown>>();
        if (!row) return null;
        if (colName !== undefined) {
          return (row[colName] ?? null) as T;
        }
        return row as T;
      },
      async run<T = Record<string, unknown>>() {
        return compiled.executeRun() as D1Result<T>;
      },
      async all<T = Record<string, unknown>>() {
        return compiled.executeAll<T>();
      },
    };
    return api as unknown as D1PreparedStatement;
  };

  const db = {
    prepare(query: string) {
      return wrapStatement(buildStatement(query));
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
      sqlite.exec('BEGIN IMMEDIATE;');
      try {
        const results = statements.map((stmt) => {
          const compiled = (stmt as unknown as { __compiled: CompiledStatement }).__compiled;
          return compiled.executeRun() as D1Result<T>;
        });
        sqlite.exec('COMMIT;');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK;');
        throw error;
      }
    },
  } as unknown as D1Database;

  return {
    db,
    sqlite,
    close: () => sqlite.close(),
  };
}
