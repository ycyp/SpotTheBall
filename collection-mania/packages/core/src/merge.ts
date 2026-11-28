import type { ISODateTime } from "./types.js";

/**
 * Minimal persisted row contract for Phase 3 UUID-based merge (Spec v1.2 §11.2, ARCHITECTURE.md §7).
 * Matches all BaseEntity rows as well as singleton `app_settings` (`id: "singleton"`).
 */
export interface MergeableRow {
  id: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime;
}

export type MergeConflictReason = "both-edited" | "same-updated-at";

export interface RowMergeConflict<T extends MergeableRow> {
  id: string;
  local: T;
  incoming: T;
  reason: MergeConflictReason;
}

export type RowMergeDecision<T extends MergeableRow> =
  | {
      kind: "insert";
      id: string;
      row: T;
    }
  | {
      kind: "keep-local";
      id: string;
      row: T;
      reason: "local-only" | "identical" | "local-newer";
    }
  | {
      kind: "take-incoming";
      id: string;
      row: T;
      previousLocal: T;
    }
  | {
      kind: "conflict";
      id: string;
      local: T;
      incoming: T;
      reason: MergeConflictReason;
    };

export interface TableMergeResult<T extends MergeableRow> {
  /** Rows kept from local (local-only, canonical-equal no-op, or local newer when not both edited). */
  kept: T[];
  /** Rows present only in incoming backup. */
  inserted: T[];
  /** Rows updated from incoming because incoming was newer and not both edited. */
  takenIncoming: T[];
  /** Rows with unresolved conflicts; NEVER included in kept, inserted, or takenIncoming. */
  conflicts: RowMergeConflict<T>[];
  /** Full per-ID decision trace in deterministic order. */
  decisions: RowMergeDecision<T>[];
}

export type MergeableTableMap = Record<string, readonly MergeableRow[]>;

type RowOf<T> = T extends readonly (infer R extends MergeableRow)[] ? R : never;

export interface MultiTableMergeConflict {
  table: string;
  id: string;
  local: MergeableRow;
  incoming: MergeableRow;
  reason: MergeConflictReason;
}

export interface MultiTableMergeSummary {
  keptCount: number;
  insertedCount: number;
  takenIncomingCount: number;
  conflictCount: number;
}

export interface MultiTableMergeResult<TMap extends MergeableTableMap> {
  tables: {
    [K in keyof TMap]: TableMergeResult<RowOf<TMap[K]>>;
  };
  conflicts: MultiTableMergeConflict[];
  hasConflicts: boolean;
  summary: MultiTableMergeSummary;
}

/**
 * Compares two ISO 8601 datetime strings chronologically.
 * Uses parsed epoch ms when both are valid dates (so `...Z` and `...000Z` compare equal),
 * falling back to standard lexicographical comparison if unparseable.
 */
export function compareIsoDateTimes(a: ISODateTime, b: ISODateTime): number {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isNaN(ta) && !Number.isNaN(tb)) {
    if (ta < tb) return -1;
    if (ta > tb) return 1;
    return 0;
  }
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Phase 3 operational definition of "modified after creation" (ARCHITECTURE.md §7):
 *   editedAfterCreate(row) = row.updatedAt > row.createdAt
 */
export function editedAfterCreate(row: Pick<MergeableRow, "createdAt" | "updatedAt">): boolean {
  return compareIsoDateTimes(row.updatedAt, row.createdAt) > 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Deep canonical equality for persisted row values.
 * - Object key order does not matter.
 * - Omitted optional keys and explicit `undefined` values are treated as equivalent
 *   (matching JSON persistence semantics), while `null` is distinct from `undefined`.
 * - Compares all persisted fields including `deletedAt`, `status`, `sha256`, `notes`, etc.
 */
export function canonicalEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }

  if (typeof a === "number" && typeof b === "number") {
    return Number.isNaN(a) && Number.isNaN(b);
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!canonicalEqual(a[i], b[i])) {
        return false;
      }
    }
    return true;
  }

  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
    const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
    if (keysA.length !== keysB.length) {
      return false;
    }
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key) || b[key] === undefined) {
        return false;
      }
      if (!canonicalEqual(a[key], b[key])) {
        return false;
      }
    }
    return true;
  }

  return false;
}

/**
 * Computes the Phase 3 merge decision for a single UUID (Spec v1.2 §11.2, ARCHITECTURE.md §7).
 * Pure function: never mutates inputs, never picks a winner on conflict, never writes status="visited".
 */
export function decideRowMerge<T extends MergeableRow>(
  local: T | undefined,
  incoming: T | undefined
): RowMergeDecision<T> {
  if (!local && !incoming) {
    throw new Error("At least one of local or incoming row must be provided");
  }

  if (!local && incoming) {
    return { kind: "insert", id: incoming.id, row: incoming };
  }

  if (local && !incoming) {
    return { kind: "keep-local", id: local.id, row: local, reason: "local-only" };
  }

  // Both local and incoming exist
  const localRow = local!;
  const incomingRow = incoming!;

  if (localRow.id !== incomingRow.id) {
    throw new Error(
      `Cannot merge rows with different ids: local='${localRow.id}', incoming='${incomingRow.id}'`
    );
  }

  if (canonicalEqual(localRow, incomingRow)) {
    return {
      kind: "keep-local",
      id: localRow.id,
      row: localRow,
      reason: "identical"
    };
  }

  if (editedAfterCreate(localRow) && editedAfterCreate(incomingRow)) {
    return {
      kind: "conflict",
      id: localRow.id,
      local: localRow,
      incoming: incomingRow,
      reason: "both-edited"
    };
  }

  const cmp = compareIsoDateTimes(incomingRow.updatedAt, localRow.updatedAt);
  if (cmp > 0) {
    return {
      kind: "take-incoming",
      id: incomingRow.id,
      row: incomingRow,
      previousLocal: localRow
    };
  }

  if (cmp < 0) {
    return {
      kind: "keep-local",
      id: localRow.id,
      row: localRow,
      reason: "local-newer"
    };
  }

  return {
    kind: "conflict",
    id: localRow.id,
    local: localRow,
    incoming: incomingRow,
    reason: "same-updated-at"
  };
}

function indexById<T extends MergeableRow>(
  rows: readonly T[],
  side: "local" | "incoming"
): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    if (map.has(row.id)) {
      throw new Error(
        `Duplicate row id '${row.id}' found in ${side} table rows`
      );
    }
    map.set(row.id, row);
  }
  return map;
}

/**
 * Merges a single table's local and incoming rows by `id` (UUIDv7 or `"singleton"`).
 * Conflicted rows are placed exclusively in `conflicts` and NEVER in `kept`, `inserted`, or `takenIncoming`.
 */
export function mergeTable<T extends MergeableRow>(
  localRows: readonly T[],
  incomingRows: readonly T[]
): TableMergeResult<T> {
  const localById = indexById(localRows, "local");
  const incomingById = indexById(incomingRows, "incoming");

  const allIds: string[] = [];
  const seen = new Set<string>();
  for (const row of localRows) {
    seen.add(row.id);
    allIds.push(row.id);
  }
  for (const row of incomingRows) {
    if (!seen.has(row.id)) {
      seen.add(row.id);
      allIds.push(row.id);
    }
  }

  const kept: T[] = [];
  const inserted: T[] = [];
  const takenIncoming: T[] = [];
  const conflicts: RowMergeConflict<T>[] = [];
  const decisions: RowMergeDecision<T>[] = [];

  for (const id of allIds) {
    const decision = decideRowMerge(localById.get(id), incomingById.get(id));
    decisions.push(decision);

    switch (decision.kind) {
      case "insert":
        inserted.push(decision.row);
        break;
      case "keep-local":
        kept.push(decision.row);
        break;
      case "take-incoming":
        takenIncoming.push(decision.row);
        break;
      case "conflict":
        conflicts.push({
          id: decision.id,
          local: decision.local,
          incoming: decision.incoming,
          reason: decision.reason
        });
        break;
    }
  }

  return {
    kept,
    inserted,
    takenIncoming,
    conflicts,
    decisions
  };
}

/**
 * Pure multi-table UUID merge helper without coupling to `@collection-mania/database`.
 * Accepts any record mapping table names to arrays of `MergeableRow`.
 */
export function mergeById<TMap extends MergeableTableMap>(
  localTables: TMap,
  incomingTables: TMap
): MultiTableMergeResult<TMap> {
  const tableNames = Array.from(
    new Set([...Object.keys(localTables), ...Object.keys(incomingTables)])
  ) as Array<keyof TMap>;

  const tables = {} as {
    [K in keyof TMap]: TableMergeResult<RowOf<TMap[K]>>;
  };
  const conflicts: MultiTableMergeConflict[] = [];
  const summary: MultiTableMergeSummary = {
    keptCount: 0,
    insertedCount: 0,
    takenIncomingCount: 0,
    conflictCount: 0
  };

  for (const tableName of tableNames) {
    const localRows = (localTables[tableName] ?? []) as readonly RowOf<
      TMap[typeof tableName]
    >[];
    const incomingRows = (incomingTables[tableName] ?? []) as readonly RowOf<
      TMap[typeof tableName]
    >[];
    const result = mergeTable(localRows, incomingRows);
    tables[tableName] = result;

    summary.keptCount += result.kept.length;
    summary.insertedCount += result.inserted.length;
    summary.takenIncomingCount += result.takenIncoming.length;
    summary.conflictCount += result.conflicts.length;

    for (const conflict of result.conflicts) {
      conflicts.push({
        table: String(tableName),
        id: conflict.id,
        local: conflict.local,
        incoming: conflict.incoming,
        reason: conflict.reason
      });
    }
  }

  return {
    tables,
    conflicts,
    hasConflicts: conflicts.length > 0,
    summary
  };
}
