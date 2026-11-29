import { Directory, Filesystem } from "@capacitor/filesystem";
import { storageKeySchema } from "@collection-mania/core";
import type { BlobStore } from "./blob-store.js";
import { toUint8Array, type BinaryInput } from "./hash.js";

export const CAPACITOR_BLOB_ROOT_DIR = "collectbox-blobs";

export interface CapacitorFilesystemFileInfoLike {
  name: string;
  type?: "file" | "directory" | string;
}

/**
 * Minimal subset of `@capacitor/filesystem` `FilesystemPlugin`
 * required by `CapacitorFilesystemBlobStore` (allows clean mocking in Vitest).
 */
export interface CapacitorFilesystemPluginLike {
  writeFile(options: {
    path: string;
    data: string | Blob;
    directory?: Directory;
    recursive?: boolean;
  }): Promise<{ uri: string }>;
  readFile(options: {
    path: string;
    directory?: Directory;
  }): Promise<{ data: string | Blob }>;
  stat(options: {
    path: string;
    directory?: Directory;
  }): Promise<{ type: "file" | "directory" | string; size: number }>;
  deleteFile(options: {
    path: string;
    directory?: Directory;
  }): Promise<void>;
  readdir(options: {
    path: string;
    directory?: Directory;
  }): Promise<{ files: Array<string | CapacitorFilesystemFileInfoLike> }>;
  rmdir(options: {
    path: string;
    directory?: Directory;
    recursive?: boolean;
  }): Promise<void>;
}

export interface CapacitorFilesystemBlobStoreOptions {
  /** Relative subdirectory under `directory` (defaults to `"collectbox-blobs"`). */
  rootDir?: string;
  /** Capacitor storage directory (defaults to `Directory.Data`). */
  directory?: Directory;
  /** Optional fake plugin for unit tests (defaults to `@capacitor/filesystem` Filesystem). */
  filesystem?: CapacitorFilesystemPluginLike;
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

function inferMimeType(storageKey: string): string {
  const dot = storageKey.lastIndexOf(".");
  if (dot < 0) {
    return "application/octet-stream";
  }
  const ext = storageKey.slice(dot).toLowerCase();
  return EXT_TO_MIME[ext] ?? "application/octet-stream";
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(base64, "base64");
    const copy = new Uint8Array(buf.byteLength);
    copy.set(buf);
    return copy;
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isNotFoundError(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message)
        : String(error);
  const lower = msg.toLowerCase();
  return (
    lower.includes("does not exist") ||
    lower.includes("not found") ||
    lower.includes("enoent") ||
    lower.includes("no such file")
  );
}

/**
 * Native Capacitor `BlobStore` backed by `@capacitor/filesystem` in app private `Directory.Data`.
 *
 * - Strictly validates every key with `storageKeySchema` (rejects `C:\`, `/var/mobile`, `file://`, `..`).
 * - Supports relative keys including thumbnails (`thumbnails/{originalStorageKey}`).
 * - Does NOT import `node:fs` or `FileBlobStore`.
 */
export class CapacitorFilesystemBlobStore implements BlobStore {
  readonly rootDir: string;
  readonly directory: Directory;
  private readonly fs: CapacitorFilesystemPluginLike;

  constructor(options: CapacitorFilesystemBlobStoreOptions = {}) {
    const rawRoot = (options.rootDir ?? CAPACITOR_BLOB_ROOT_DIR).replace(
      /^\/+|\/+$/g,
      ""
    );
    if (!rawRoot || rawRoot.includes("..") || rawRoot.includes("\\")) {
      throw new Error(`Invalid CapacitorFilesystemBlobStore rootDir: '${rawRoot}'`);
    }
    this.rootDir = rawRoot;
    this.directory = options.directory ?? Directory.Data;
    this.fs = options.filesystem ?? Filesystem;
  }

  private toRelativePath(storageKey: string): {
    validKey: string;
    path: string;
  } {
    const validKey = storageKeySchema.parse(storageKey);
    return {
      validKey,
      path: `${this.rootDir}/${validKey}`
    };
  }

  async put(
    storageKey: string,
    data: BinaryInput,
    _mimeType?: string
  ): Promise<void> {
    const { path } = this.toRelativePath(storageKey);
    const bytes = await toUint8Array(data);
    await this.fs.writeFile({
      path,
      data: bytesToBase64(bytes),
      directory: this.directory,
      recursive: true
    });
  }

  async get(storageKey: string): Promise<Blob | undefined> {
    const { validKey, path } = this.toRelativePath(storageKey);
    try {
      const res = await this.fs.readFile({
        path,
        directory: this.directory
      });
      if (typeof res.data === "string") {
        const bytes = base64ToBytes(res.data);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return new Blob([copy], { type: inferMimeType(validKey) });
      }
      const bytes = await toUint8Array(res.data);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return new Blob([copy], {
        type: res.data.type || inferMimeType(validKey)
      });
    } catch (error) {
      if (isNotFoundError(error)) {
        return undefined;
      }
      throw error;
    }
  }

  async has(storageKey: string): Promise<boolean> {
    const { path } = this.toRelativePath(storageKey);
    try {
      const info = await this.fs.stat({
        path,
        directory: this.directory
      });
      return info.type === "file";
    } catch (error) {
      if (isNotFoundError(error)) {
        return false;
      }
      throw error;
    }
  }

  async delete(storageKey: string): Promise<boolean> {
    const { path } = this.toRelativePath(storageKey);
    try {
      await this.fs.deleteFile({
        path,
        directory: this.directory
      });
      return true;
    } catch (error) {
      if (isNotFoundError(error)) {
        return false;
      }
      throw error;
    }
  }

  async listKeys(): Promise<string[]> {
    const keys: string[] = [];

    const walk = async (relPrefix: string): Promise<void> => {
      const dirPath = relPrefix ? `${this.rootDir}/${relPrefix}` : this.rootDir;
      let res: { files: Array<string | CapacitorFilesystemFileInfoLike> };
      try {
        res = await this.fs.readdir({
          path: dirPath,
          directory: this.directory
        });
      } catch (error) {
        if (isNotFoundError(error)) {
          return;
        }
        throw error;
      }

      for (const entry of res.files) {
        const name = typeof entry === "string" ? entry : entry.name;
        const childKey = relPrefix ? `${relPrefix}/${name}` : name;
        const entryType =
          typeof entry === "string"
            ? (
                await this.fs.stat({
                  path: `${this.rootDir}/${childKey}`,
                  directory: this.directory
                })
              ).type
            : entry.type;

        if (entryType === "directory") {
          await walk(childKey);
        } else {
          keys.push(childKey);
        }
      }
    };

    await walk("");
    return keys.sort();
  }

  async clear(): Promise<void> {
    try {
      await this.fs.rmdir({
        path: this.rootDir,
        directory: this.directory,
        recursive: true
      });
    } catch (error) {
      if (!isNotFoundError(error)) {
        throw error;
      }
    }
  }
}
