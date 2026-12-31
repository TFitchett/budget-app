/** The few Node calls the server tests use, declared here so the app's own code never sees Node's types. */
declare module 'node:fs' { export function readFileSync(path: string, encoding: 'utf8'): string }
declare module 'node:sqlite' {
  export type SQLInputValue = null | number | bigint | string | Uint8Array;
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): { all(...values: SQLInputValue[]): unknown[]; get(...values: SQLInputValue[]): unknown; run(...values: SQLInputValue[]): unknown };
  }
}
