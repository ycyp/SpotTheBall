import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  unlink,
  writeFile
} from "node:fs/promises";
import { dirname, extname, relative, resolve, sep } from "node:path";
import { storageKeySchema } from "@collection-mania/core";
import type { BlobStore } from "./blob-store.js";
import { toUint8Array, type BinaryInput } from "./hash.js";

export interface FileBlobStoreOptions {
  /** Root directory on disk where relative `storageKey` files are stored. */
  rootDir: string;
}

const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif"
};

function inferMimeTypeFromKey(storageKey: string): string {
  const ext = extname(storageKey).toLowerCase();
  return EXT_TO_MIME[ext] ?? "application/octet-stream";
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

/**
 * Filesystem-backed `BlobStore` adapter for native / Node environments.
 *
 * - Strictly validates every key with `storageKeySchema` (rejects `C:\`, `/var/mobile`, `file://`, `..`).
 * - Supports relative keys including derived thumbnails (`thumbnails/{originalStorageKey}`).
 * - Never exposes or persists device absolute paths as `storageKey`.
 */
export class FileBlobStore implements BlobStore {
  readonly rootDir: string;

  constructor(options: FileBlobStoreOptions) {
    if (!options?.rootDir || options.rootDir.trim().length === 0) {
      throw new Error("FileBlobStore requires a non-empty rootDir");
    }
    this.rootDir = resolve(options.rootDir);
  }

  private resolveSafePath(storageKey: string): {
    validKey: string;
    fullPath: string;
  } {
    const validKey = storageKeySchema.parse(storageKey);
    const fullPath = resolve(this.rootDir, ...validKey.split("/"));
    const rel = relative(this.rootDir, fullPath);
    if (
      rel === "" ||
      rel.startsWith("..") ||
      rel.includes(`..${sep}`) ||
      resolve(this.rootDir, rel) !== fullPath
    ) {
      throw new Error(
        `Storage key '${storageKey}' escapes FileBlobStore root directory`
      );
    }
    return { validKey, fullPath };
  }

  async put(
    storageKey: string,
    data: BinaryInput,
    _mimeType?: string
  ): Promise<void> {
    const { fullPath } = this.resolveSafePath(storageKey);
    const bytes = await toUint8Array(data);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, bytes);
  }

  async get(storageKey: string): Promise<Blob | undefined> {
    const { validKey, fullPath } = this.resolveSafePath(storageKey);
    try {
      const buf = await readFile(fullPath);
      const copy = new Uint8Array(buf.byteLength);
      copy.set(buf);
      return new Blob([copy], { type: inferMimeTypeFromKey(validKey) });
    } catch (error) {
      if (isEnoent(error)) {
        return undefined;
      }
      throw error;
    }
  }

  async has(storageKey: string): Promise<boolean> {
    const { fullPath } = this.resolveSafePath(storageKey);
    try {
      const info = await stat(fullPath);
      return info.isFile();
    } catch (error) {
      if (isEnoent(error)) {
        return false;
      }
      throw error;
    }
  }

  async delete(storageKey: string): Promise<boolean> {
    const { fullPath } = this.resolveSafePath(storageKey);
    try {
      await unlink(fullPath);
      return true;
    } catch (error) {
      if (isEnoent(error)) {
        return false;
      }
      throw error;
    }
  }

  async listKeys(): Promise<string[]> {
    const keys: string[] = [];

    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        if (isEnoent(error)) {
          return;
        }
        throw error;
      }

      for (const entry of entries) {
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
        } else if (entry.isFile()) {
          const posixKey = relative(this.rootDir, full).split(sep).join("/");
          keys.push(posixKey);
        }
      }
    };

    await walk(this.rootDir);
    return keys.sort();
  }

  async clear(): Promise<void> {
    let entries;
    try {
      entries = await readdir(this.rootDir);
    } catch (error) {
      if (isEnoent(error)) {
        return;
      }
      throw error;
    }

    for (const name of entries) {
      await rm(resolve(this.rootDir, name), { recursive: true, force: true });
    }
  }
}
