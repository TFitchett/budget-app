import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Env } from '../../server/worker';

/** Cloudflare D1's calls over an in-memory SQLite, the engine D1 itself runs, so tests use the Worker's real SQL. */
export function testDatabase(): Env['DB'] {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('server/schema.sql', 'utf8'));
  const statement = (sql: string, values: SQLInputValue[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next as SQLInputValue[]),
    all: async <T>() => ({ results: db.prepare(sql).all(...values) as T[] }),
    first: async <T>() => (db.prepare(sql).get(...values) as T | undefined) ?? null,
    run: async () => db.prepare(sql).run(...values),
    now: () => db.prepare(sql).run(...values),
  });
  return {
    prepare: (sql) => statement(sql),
    batch: async (list) => {
      db.exec('BEGIN');
      try {
        const out = (list as unknown as { now(): unknown }[]).map((s) => s.now());
        db.exec('COMMIT');
        return out;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
