import {
  createId,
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
  assertPhase1Photo,
  buildPhotoStorageKey,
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
  now?: ISODateTime;
}

export interface DeleteMediaOptions {
  deletedAt?: ISODateTime;
  /**
   * Whether to remove the binary blob from BlobStore after media row is
   * safely soft-deleted with 0 active references. Defaults to true.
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

export interface MediaServiceDeps {
  repos: Pick<Repositories, "media">;
  blobStore: BlobStore;
  compressor?: PhotoCompressor;
}

export interface MediaService {
  savePhoto(input: SavePhotoInput): Promise<Media>;
  getPhotoBlob(
    mediaId: UUID
  ): Promise<{ media: Media; blob: Blob } | undefined>;
  verifyIntegrity(mediaId: UUID): Promise<MediaIntegrityResult>;
  /**
   * Safely soft-deletes a Media record via database `softDeleteIfUnreferenced`
   * and ONLY deletes the binary blob from BlobStore if remainingRefs === 0.
   * Never touches BlobStore while referenced by entry_media, visit_media, or collection cover.
   */
  deleteIfUnreferenced(
    mediaId: UUID,
    options?: DeleteMediaOptions
  ): Promise<DeleteMediaResult>;
}

export function createMediaService(deps: MediaServiceDeps): MediaService {
  const { repos, blobStore, compressor } = deps;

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

      const finalBytes = await toUint8Array(finalBlob);
      const sha256 = await computeSha256(finalBytes);
      const now = input.now ?? new Date().toISOString();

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

      try {
        return await repos.media.create(media);
      } catch (error) {
        // Avoid leaking an orphan blob if DB insert failed
        await blobStore.delete(storageKey);
        throw error;
      }
    },

    async getPhotoBlob(
      mediaId: UUID
    ): Promise<{ media: Media; blob: Blob } | undefined> {
      const media = await repos.media.getById(mediaId);
      if (!media) {
        return undefined;
      }
      const blob = await blobStore.get(media.storageKey);
      if (!blob) {
        return undefined;
      }
      return { media, blob };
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
      }

      return {
        deleted: true,
        blobDeleted,
        remainingRefs: 0
      };
    }
  };
}
