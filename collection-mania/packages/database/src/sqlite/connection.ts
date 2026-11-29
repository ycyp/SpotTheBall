/**
 * Platform-agnostic SQLite connection contract shared by:
 * - Node `BetterSqlite3Connection` (`@collection-mania/database/sqlite`)
 * - Native `CapacitorSqliteConnection` (`@collection-mania/database/capacitor-sqlite`)
 *
 * Must NOT import `better-sqlite3`, `@capacitor-community/sqlite`, or `sql.js`.
 */
export interface SqliteRunResult {
  changes: number;
}

export interface SqliteStatement {
  get<T = Record<string, unknown>>(
    params?: readonly unknown[]
  ): Promise<T | undefined>;
  all<T = Record<string, unknown>>(params?: readonly unknown[]): Promise<T[]>;
  run(params?: readonly unknown[]): Promise<SqliteRunResult>;
}

export interface SqliteConnection {
  /** Ensures underlying connection is open (idempotent). */
  open?(): Promise<void>;
  /** Executes one or more raw SQL statements (DDL, batch DELETE, etc.). */
  exec(sql: string): Promise<void>;
  /** Prepares a parameterized SQL statement using positional `?` placeholders. */
  prepare(sql: string): SqliteStatement;
  /** Runs a PRAGMA statement (e.g. `foreign_keys = ON`). */
  pragma(pragma: string): Promise<unknown>;
  beginTransaction(): Promise<void>;
  commitTransaction(): Promise<void>;
  rollbackTransaction(): Promise<void>;
  savepoint(name: string): Promise<void>;
  releaseSavepoint(name: string): Promise<void>;
  rollbackToSavepoint(name: string): Promise<void>;
  close(): Promise<void>;
}
