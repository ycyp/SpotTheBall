import {
  createId,
  isUuidV7,
  storageKeySchema,
  type ISODateTime,
  type Media,
  type MediaKind,
  type UUID
} from "@collection-mania/core";
import type { Repositories } from "@collection-mania/database";
import type { BlobStore } from "./blob-store.js";
import { computeSha256, toUint8Array, type BinaryInput } from "./hash.js";
import {
  BrowserCanvasPhotoCompressor,
  DEFAULT_THUMBNAIL_OPTIONS,
  assertPhase1Photo,
  buildPhotoStorageKey,
  buildThumbnailStorageKey,
  type PhotoCompressionOptions,
  type PhotoCompressor
} from "./photo.js";

export interface SavePhotoInput {
  /** Binary photo payload. */
  data: BinaryInput;
  /** MIME type (must be an allowed photo image/* type in Phase 1). */
  mimeType: string;
  /** Optional explicit kind; Phase 1 only accepts "photo" (rejects video/other). */
  kind?: MediaKind | string;
  /** Optional pre-generated UUIDv7 id. */
  id?: UUID;
  /** Optional explicit relative storageKey; defaults to `${id}.jpg` (or matched ext). */
  storageKey?: string;
  width?: number;
  height?: number;
  takenAt?: ISODateTime;
  exifStripped?: boolean;
  /** Whether to run configured PhotoCompressor before storing (default: true if compressor is provided). */
  compress?: boolean;
  compressionOptions?: Partial<PhotoCompressionOptions>;
  /** Optional per-call thumbnail compression overrides (default: 400px, JPEG 0.7). */
  thumbnailOptions?: Partial<PhotoCompressionOptions>;
  now?: ISODateTime;
}

export interface DeleteMediaOptions {
  deletedAt?: ISODateTime;
  /**
   * Whether to remove the original and thumbnail binary blobs from BlobStore
   * after media row is safely soft-deleted with 0 active references. Defaults to true.
   */
  purgeBlob?: boolean;
}

export interface DeleteMediaResult {
  deleted: boolean;
  blobDeleted: boolean;
  remainingRefs: number;
}

export interface MediaIntegrityResult {
  ok: boolean;
  mediaId: UUID;
  storageKey?: string;
  expectedSha256?: string;
  actualSha256?: string;
  reason?: "media_not_found" | "blob_missing" | "sha256_mismatch";
}

export interface ThumbnailBlobResult {
  media?: Media;
  storageKey: string;
  thumbnailKey: string;
  blob: Blob;
  rebuilt: boolean;
}

export interface MediaServiceDeps {
  repos: Pick<Repositories, "media">;
  blobStore: BlobStore;
  compressor?: PhotoCompressor;
  /**
   * Optional dedicated thumbnail generator (defaults to `compressor`, or browser Canvas
   * compressor when available, with passthrough fallback in headless environments).
   */
  thumbnailer?: PhotoCompressor;
  thumbnailOptions?: Partial<PhotoCompressionOptions>;
}

export interface MediaService {
  savePhoto(input: SavePhotoInput): Promise<Media>;
  getPhotoBlob(
    mediaId: UUID
  ): Promise<{ media: Media; blob: Blob } | undefined>;
  /**
   * Retrieves the thumbnail blob (`thumbnails/{storageKey}`) by `mediaId` or original `storageKey`.
   * - If the authoritative original is missing, returns `undefined` (NEVER serves a stale thumbnail
   *   or substitutes a thumbnail for a missing original).
   * - If the thumbnail is missing while the original exists, rebuilds and persists the thumbnail.
   */
  getThumbnailBlob(
    mediaIdOrStorageKey: string,
    options?: Partial<PhotoCompressionOptions>
  ): Promise<ThumbnailBlobResult | undefined>;
  verifyIntegrity(mediaId: UUID): Promise<MediaIntegrityResult>;
  /**
   * Safely soft-deletes a Media record via database `softDeleteIfUnreferenced`
   * and ONLY deletes the original & thumbnail blobs from BlobStore if remainingRefs === 0.
   * Never touches BlobStore while referenced by entry_media, visit_media, or collection cover.
   */
  deleteIfUnreferenced(
    mediaId: UUID,
    options?: DeleteMediaOptions
  ): Promise<DeleteMediaResult>;
}

export function createMediaService(deps: MediaServiceDeps): MediaService {
  const { repos, blobStore, compressor, thumbnailer, thumbnailOptions } = deps;

  async function generateThumbnailBlob(
    originalBlob: Blob,
    overrideOptions?: Partial<PhotoCompressionOptions>
  ): Promise<{ bytes: Uint8Array; mimeType: string; blob: Blob }> {
    const mergedOptions: PhotoCompressionOptions = {
      ...DEFAULT_THUMBNAIL_OPTIONS,
      ...thumbnailOptions,
      ...overrideOptions
    };

    const explicitGenerator = thumbnailer ?? compressor;
    if (explicitGenerator) {
      const compressed = await explicitGenerator.compress(
        originalBlob,
        mergedOptions
      );
      const bytes = await toUint8Array(compressed.blob);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return {
        bytes: copy,
        mimeType: compressed.mimeType,
        blob: new Blob([copy], { type: compressed.mimeType })
      };
    }

    if (typeof globalThis.createImageBitmap === "function") {
      try {
        const browserCompressor = new BrowserCanvasPhotoCompressor();
        const compressed = await browserCompressor.compress(
          originalBlob,
          mergedOptions
        );
        const bytes = await toUint8Array(compressed.blob);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return {
          bytes: copy,
          mimeType: compressed.mimeType,
          blob: new Blob([copy], { type: compressed.mimeType })
        };
      } catch {
        // Fallback cleanly if browser Canvas cannot decode non-image test bytes
      }
    }

    const fallbackBytes = await toUint8Array(originalBlob);
    const copy = new Uint8Array(fallbackBytes.byteLength);
    copy.set(fallbackBytes);
    const mimeType = originalBlob.type || "image/jpeg";
    return {
      bytes: copy,
      mimeType,
      blob: new Blob([copy], { type: mimeType })
    };
  }

  return {
    async savePhoto(input: SavePhotoInput): Promise<Media> {
      assertPhase1Photo(input.kind, input.mimeType);

      const initialBytes = await toUint8Array(input.data);
      const initialCopy = new Uint8Array(initialBytes.byteLength);
      initialCopy.set(initialBytes);

      let finalMimeType = input.mimeType.trim().toLowerCase();
      let finalBlob = new Blob([initialCopy], { type: finalMimeType });
      let width = input.width;
      let height = input.height;
      let exifStripped = input.exifStripped ?? false;

      const shouldCompress = input.compress ?? Boolean(compressor);
      if (shouldCompress && compressor) {
        const compressed = await compressor.compress(
          finalBlob,
          input.compressionOptions
        );
        finalBlob = compressed.blob;
        finalMimeType = compressed.mimeType;
        width = compressed.width ?? width;
        height = compressed.height ?? height;
        exifStripped = compressed.exifStripped;
      }

      assertPhase1Photo("photo", finalMimeType);

      const id = input.id ?? createId();
      const storageKey = input.storageKey
        ? storageKeySchema.parse(input.storageKey)
        : buildPhotoStorageKey(id, finalMimeType);
      const thumbnailKey = buildThumbnailStorageKey(storageKey);

      const finalBytes = await toUint8Array(finalBlob);
      const sha256 = await computeSha256(finalBytes);
      const now = input.now ?? new Date().toISOString();

      // Media row strictly describes the authoritative original (no thumbnailPath / extra columns)
      const media: Media = {
        id,
        kind: "photo",
        mimeType: finalMimeType,
        storageKey,
        sizeBytes: finalBytes.byteLength,
        sha256,
        exifStripped,
        createdAt: now,
        updatedAt: now,
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
        ...(input.takenAt !== undefined ? { takenAt: input.takenAt } : {})
      };

      const existingRecord = await repos.media.getByStorageKey(storageKey, {
        includeDeleted: true
      });
      if (existingRecord) {
        throw new Error(
          `Unique constraint violation: media storageKey '${storageKey}' already exists`
        );
      }

      await blobStore.put(storageKey, finalBytes, finalMimeType);

      let created: Media;
      try {
        created = await repos.media.create(media);
      } catch (error) {
        // Avoid leaking an orphan blob if DB insert failed
        await blobStore.delete(storageKey);
        throw error;
      }

      // Generate and store relative thumbnail after original + media row succeed
      const originalCopy = new Uint8Array(finalBytes.byteLength);
      originalCopy.set(finalBytes);
      const thumb = await generateThumbnailBlob(
        new Blob([originalCopy], { type: finalMimeType }),
        input.thumbnailOptions
      );
      await blobStore.put(thumbnailKey, thumb.bytes, thumb.mimeType);

      return created;
    },

    async getPhotoBlob(
      mediaId: UUID
    ): Promise<{ media: Media; blob: Blob } | undefined> {
      const media = await repos.media.getById(mediaId);
      if (!media) {
        return undefined;
      }
      // Strictly reads authoritative original key; NEVER falls back to thumbnail
      const blob = await blobStore.get(media.storageKey);
      if (!blob) {
        return undefined;
      }
      return { media, blob };
    },

    async getThumbnailBlob(
      mediaIdOrStorageKey: string,
      options?: Partial<PhotoCompressionOptions>
    ): Promise<ThumbnailBlobResult | undefined> {
      let media: Media | undefined;
      let originalStorageKey: string;

      if (isUuidV7(mediaIdOrStorageKey)) {
        media = await repos.media.getById(mediaIdOrStorageKey);
        if (!media) {
          return undefined;
        }
        originalStorageKey = storageKeySchema.parse(media.storageKey);
      } else {
        originalStorageKey = storageKeySchema.parse(mediaIdOrStorageKey);
        media = await repos.media.getByStorageKey(originalStorageKey);
      }

      const thumbnailKey = buildThumbnailStorageKey(originalStorageKey);

      // Authoritative original MUST exist; never serve orphan thumbnail when original is gone
      const hasOriginal = await blobStore.has(originalStorageKey);
      if (!hasOriginal) {
        return undefined;
      }

      const cached = await blobStore.get(thumbnailKey);
      if (cached) {
        return {
          ...(media !== undefined ? { media } : {}),
          storageKey: originalStorageKey,
          thumbnailKey,
          blob: cached,
          rebuilt: false
        };
      }

      const originalBlob = await blobStore.get(originalStorageKey);
      if (!originalBlob) {
        return undefined;
      }

      const rebuilt = await generateThumbnailBlob(originalBlob, options);
      await blobStore.put(thumbnailKey, rebuilt.bytes, rebuilt.mimeType);

      return {
        ...(media !== undefined ? { media } : {}),
        storageKey: originalStorageKey,
        thumbnailKey,
        blob: rebuilt.blob,
        rebuilt: true
      };
    },

    async verifyIntegrity(mediaId: UUID): Promise<MediaIntegrityResult> {
      const media = await repos.media.getById(mediaId);
      if (!media) {
        return { ok: false, mediaId, reason: "media_not_found" };
      }

      const blob = await blobStore.get(media.storageKey);
      if (!blob) {
        return {
          ok: false,
          mediaId,
          storageKey: media.storageKey,
          expectedSha256: media.sha256,
          reason: "blob_missing"
        };
      }

      const actualSha256 = await computeSha256(blob);
      if (actualSha256 !== media.sha256.toLowerCase()) {
        return {
          ok: false,
          mediaId,
          storageKey: media.storageKey,
          expectedSha256: media.sha256,
          actualSha256,
          reason: "sha256_mismatch"
        };
      }

      return {
        ok: true,
        mediaId,
        storageKey: media.storageKey,
        expectedSha256: media.sha256,
        actualSha256
      };
    },

    async deleteIfUnreferenced(
      mediaId: UUID,
      options: DeleteMediaOptions = {}
    ): Promise<DeleteMediaResult> {
      const existing = await repos.media.getById(mediaId);
      const dbResult = await repos.media.softDeleteIfUnreferenced(
        mediaId,
        options.deletedAt
      );

      if (!dbResult.deleted || dbResult.remainingRefs > 0) {
        return {
          deleted: false,
          blobDeleted: false,
          remainingRefs: dbResult.remainingRefs
        };
      }

      let blobDeleted = false;
      const shouldPurgeBlob = options.purgeBlob ?? true;
      if (shouldPurgeBlob && existing) {
        blobDeleted = await blobStore.delete(existing.storageKey);
        const thumbnailKey = buildThumbnailStorageKey(existing.storageKey);
        await blobStore.delete(thumbnailKey);
      }

      return {
        deleted: true,
        blobDeleted,
        remainingRefs: 0
      };
    }
  };
}
