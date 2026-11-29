import Database from "better-sqlite3";
import type {
  SqliteConnection,
  SqliteRunResult,
  SqliteStatement
} from "./connection.js";
import { SQLITE_DDL_V1 } from "./schema.js";
import { SqliteRepositories } from "./sqlite-repository.js";

export interface SqliteRepositoriesOptions {
  /** SQLite file path or `":memory:"` (defaults to `":memory:"`). */
  filename?: string;
}

/**
 * Node `better-sqlite3` implementation of `SqliteConnection` for Vitest / Node runtimes.
 * NEVER imported by browser bundles or Capacitor WebView (`apps/web`).
 */
export class BetterSqlite3Connection implements SqliteConnection {
  readonly db: Database.Database;

  constructor(optionsOrDb?: SqliteRepositoriesOptions | Database.Database) {
    if (
      optionsOrDb &&
      typeof (optionsOrDb as Database.Database).prepare === "function"
    ) {
      this.db = optionsOrDb as Database.Database;
    } else {
      const filename =
        (optionsOrDb as SqliteRepositoriesOptions | undefined)?.filename ??
        ":memory:";
      this.db = new Database(filename);
    }
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SQLITE_DDL_V1);
  }

  async open(): Promise<void> {
    // better-sqlite3 opens synchronously in constructor
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql);
  }

  prepare(sql: string): SqliteStatement {
    const stmt = this.db.prepare(sql);
    return {
      get: async <T = Record<string, unknown>>(
        params: readonly unknown[] = []
      ): Promise<T | undefined> => stmt.get(...params) as T | undefined,
      all: async <T = Record<string, unknown>>(
        params: readonly unknown[] = []
      ): Promise<T[]> => stmt.all(...params) as T[],
      run: async (params: readonly unknown[] = []): Promise<SqliteRunResult> => {
        const info = stmt.run(...params);
        return { changes: info.changes };
      }
    };
  }

  async pragma(pragma: string): Promise<unknown> {
    return this.db.pragma(pragma);
  }

  async beginTransaction(): Promise<void> {
    this.db.exec("BEGIN IMMEDIATE");
  }

  async commitTransaction(): Promise<void> {
    this.db.exec("COMMIT");
  }

  async rollbackTransaction(): Promise<void> {
    if (this.db.inTransaction) {
      this.db.exec("ROLLBACK");
    }
  }

  async savepoint(name: string): Promise<void> {
    this.db.exec(`SAVEPOINT ${name}`);
  }

  async releaseSavepoint(name: string): Promise<void> {
    this.db.exec(`RELEASE SAVEPOINT ${name}`);
  }

  async rollbackToSavepoint(name: string): Promise<void> {
    this.db.exec(`ROLLBACK TO SAVEPOINT ${name}`);
  }

  async close(): Promise<void> {
    if (this.db.open) {
      this.db.close();
    }
  }
}

export class NodeSqliteRepositories extends SqliteRepositories {
  readonly db: Database.Database;

  constructor(optionsOrDb?: SqliteRepositoriesOptions | Database.Database) {
    const conn = new BetterSqlite3Connection(optionsOrDb);
    super(conn, { schemaReady: true });
    this.db = conn.db;
  }
}

export function createSqliteRepositories(
  options?: SqliteRepositoriesOptions
): NodeSqliteRepositories {
  return new NodeSqliteRepositories(options);
}
