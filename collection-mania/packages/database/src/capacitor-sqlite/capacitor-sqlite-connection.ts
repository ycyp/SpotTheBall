import { CapacitorSQLite } from "@capacitor-community/sqlite";
import { SCHEMA_VERSION } from "@collection-mania/core";
import type {
  SqliteConnection,
  SqliteRunResult,
  SqliteStatement
} from "../sqlite/connection.js";
import { SqliteRepositories } from "../sqlite/sqlite-repository.js";

export const CAPACITOR_SQLITE_DB_NAME = "collectbox";

/**
 * Minimal subset of `@capacitor-community/sqlite` `CapacitorSQLitePlugin`
 * required by `CapacitorSqliteConnection` (allows clean mocking in Vitest).
 */
export interface CapacitorSqlitePluginLike {
  isDBOpen?(options: {
    database?: string;
    readonly?: boolean;
  }): Promise<{ result?: boolean }>;
  createConnection(options: {
    database?: string;
    version?: number;
    encrypted?: boolean;
    mode?: string;
    readonly?: boolean;
  }): Promise<void>;
  open(options: { database?: string; readonly?: boolean }): Promise<void>;
  close(options: { database?: string; readonly?: boolean }): Promise<void>;
  closeConnection(options: {
    database?: string;
    readonly?: boolean;
  }): Promise<void>;
  execute(options: {
    database?: string;
    statements?: string;
    transaction?: boolean;
    readonly?: boolean;
  }): Promise<{ changes?: { changes?: number } }>;
  run(options: {
    database?: string;
    statement?: string;
    values?: unknown[];
    transaction?: boolean;
    readonly?: boolean;
  }): Promise<{ changes?: { changes?: number } }>;
  query(options: {
    database?: string;
    statement?: string;
    values?: unknown[];
    readonly?: boolean;
  }): Promise<{ values?: unknown[] }>;
  beginTransaction?(options: {
    database?: string;
    readonly?: boolean;
  }): Promise<unknown>;
  commitTransaction?(options: {
    database?: string;
    readonly?: boolean;
  }): Promise<unknown>;
  rollbackTransaction?(options: {
    database?: string;
    readonly?: boolean;
  }): Promise<unknown>;
}

export interface CapacitorSqliteRepositoriesOptions {
  /** Native SQLite database name (defaults to `"collectbox"`). */
  databaseName?: string;
  /** Optional mock plugin for unit testing (defaults to `CapacitorSQLite`). */
  plugin?: CapacitorSqlitePluginLike;
}

function isConnectionAlreadyExistsError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && /already exists/i.test(message);
}

/**
 * Native iOS / Android `SqliteConnection` driver backed by `@capacitor-community/sqlite`.
 *
 * - Only this module in the entire workspace imports `@capacitor-community/sqlite`.
 * - Never calls `initWebStore` / `sql.js`; Web continues using Dexie + IndexedDB.
 */
export class CapacitorSqliteConnection implements SqliteConnection {
  readonly databaseName: string;
  private readonly plugin: CapacitorSqlitePluginLike;
  private opened = false;

  constructor(options: CapacitorSqliteRepositoriesOptions = {}) {
    this.databaseName = options.databaseName ?? CAPACITOR_SQLITE_DB_NAME;
    this.plugin = options.plugin ?? CapacitorSQLite;
  }

  async open(): Promise<void> {
    if (this.opened) {
      return;
    }

    // NOTE: `isConnection()` is NOT a native plugin method. It only exists on the
    // JS-side `SQLiteConnection` wrapper, so calling it on the raw `CapacitorSQLite`
    // proxy throws "'CapacitorSQLite.isConnection()' is not implemented on android".
    // Create the connection directly and tolerate "already exists" instead.
    try {
      await this.plugin.createConnection({
        database: this.databaseName,
        version: SCHEMA_VERSION,
        encrypted: false,
        mode: "no-encryption",
        readonly: false
      });
    } catch (error) {
      if (!isConnectionAlreadyExistsError(error)) {
        throw error;
      }
    }

    const openStatus =
      typeof this.plugin.isDBOpen === "function"
        ? await this.plugin.isDBOpen({
            database: this.databaseName,
            readonly: false
          })
        : { result: false };

    if (!openStatus.result) {
      await this.plugin.open({
        database: this.databaseName,
        readonly: false
      });
    }

    this.opened = true;
  }

  async exec(sql: string): Promise<void> {
    await this.open();
    await this.plugin.execute({
      database: this.databaseName,
      statements: sql,
      transaction: false,
      readonly: false
    });
  }

  prepare(sql: string): SqliteStatement {
    return {
      get: async <T = Record<string, unknown>>(
        params: readonly unknown[] = []
      ): Promise<T | undefined> => {
        await this.open();
        const res = await this.plugin.query({
          database: this.databaseName,
          statement: sql,
          values: [...params],
          readonly: false
        });
        return (res.values?.[0] as T | undefined) ?? undefined;
      },
      all: async <T = Record<string, unknown>>(
        params: readonly unknown[] = []
      ): Promise<T[]> => {
        await this.open();
        const res = await this.plugin.query({
          database: this.databaseName,
          statement: sql,
          values: [...params],
          readonly: false
        });
        return (res.values as T[] | undefined) ?? [];
      },
      run: async (params: readonly unknown[] = []): Promise<SqliteRunResult> => {
        await this.open();
        const res = await this.plugin.run({
          database: this.databaseName,
          statement: sql,
          values: [...params],
          transaction: false,
          readonly: false
        });
        return { changes: res.changes?.changes ?? 0 };
      }
    };
  }

  async pragma(pragma: string): Promise<unknown> {
    await this.open();
    const statement = `PRAGMA ${pragma};`;
    if (pragma.includes("=")) {
      await this.plugin.execute({
        database: this.databaseName,
        statements: statement,
        transaction: false,
        readonly: false
      });
      return undefined;
    }
    const res = await this.plugin.query({
      database: this.databaseName,
      statement,
      values: [],
      readonly: false
    });
    return res.values;
  }

  async beginTransaction(): Promise<void> {
    await this.open();
    if (typeof this.plugin.beginTransaction === "function") {
      await this.plugin.beginTransaction({
        database: this.databaseName,
        readonly: false
      });
      return;
    }
    await this.exec("BEGIN IMMEDIATE;");
  }

  async commitTransaction(): Promise<void> {
    await this.open();
    if (typeof this.plugin.commitTransaction === "function") {
      await this.plugin.commitTransaction({
        database: this.databaseName,
        readonly: false
      });
      return;
    }
    await this.exec("COMMIT;");
  }

  async rollbackTransaction(): Promise<void> {
    await this.open();
    if (typeof this.plugin.rollbackTransaction === "function") {
      await this.plugin.rollbackTransaction({
        database: this.databaseName,
        readonly: false
      });
      return;
    }
    await this.exec("ROLLBACK;");
  }

  async savepoint(name: string): Promise<void> {
    await this.exec(`SAVEPOINT ${name};`);
  }

  async releaseSavepoint(name: string): Promise<void> {
    await this.exec(`RELEASE SAVEPOINT ${name};`);
  }

  async rollbackToSavepoint(name: string): Promise<void> {
    await this.exec(`ROLLBACK TO SAVEPOINT ${name};`);
  }

  async close(): Promise<void> {
    if (!this.opened) {
      return;
    }
    this.opened = false;
    await this.plugin.close({
      database: this.databaseName,
      readonly: false
    });
    await this.plugin.closeConnection({
      database: this.databaseName,
      readonly: false
    });
  }
}

export function createCapacitorSqliteRepositories(
  options?: CapacitorSqliteRepositoriesOptions
): SqliteRepositories {
  const connection = new CapacitorSqliteConnection(options);
  return new SqliteRepositories(connection);
}
