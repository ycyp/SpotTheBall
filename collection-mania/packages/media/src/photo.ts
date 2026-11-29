import {
  phase1MediaKindSchema,
  storageKeySchema,
  type MediaKind,
  type UUID
} from "@collection-mania/core";

export const ALLOWED_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
  "image/heic",
  "image/heif"
] as const;

export type AllowedPhotoMimeType = (typeof ALLOWED_PHOTO_MIME_TYPES)[number];

const MIME_TO_EXTENSION: Record<AllowedPhotoMimeType, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/gif": ".gif",
  "image/heic": ".heic",
  "image/heif": ".heif"
};

export interface PhotoCompressionOptions {
  maxDimension: number;
  jpegQuality: number;
  stripExif: boolean;
}

/**
 * Phase 1 provisional defaults per ARCHITECTURE.md §6.
 */
export const DEFAULT_PHOTO_COMPRESSION_OPTIONS: Readonly<PhotoCompressionOptions> =
  {
    maxDimension: 1600,
    jpegQuality: 0.8,
    stripExif: true
  };

/**
 * Phase 3 thumbnail provisional defaults per ARCHITECTURE.md §6.
 */
export const DEFAULT_THUMBNAIL_OPTIONS: Readonly<PhotoCompressionOptions> = {
  maxDimension: 400,
  jpegQuality: 0.7,
  stripExif: true
};

export const THUMBNAIL_KEY_PREFIX = "thumbnails/";

export interface CompressedPhotoResult {
  blob: Blob;
  mimeType: AllowedPhotoMimeType;
  width?: number;
  height?: number;
  exifStripped: boolean;
}

export interface PhotoCompressor {
  compress(
    input: Blob,
    options?: Partial<PhotoCompressionOptions>
  ): Promise<CompressedPhotoResult>;
}

/**
 * Enforces Phase 1 photo-only policy (Spec v1.2 §10.4, ARCHITECTURE.md §3):
 * rejects kind="video" / "other" and any non-photo MIME type.
 */
export function assertPhase1Photo(
  kind: MediaKind | string | undefined,
  mimeType: string
): "photo" {
  const effectiveKind = kind ?? "photo";
  const parsedKind = phase1MediaKindSchema.safeParse(effectiveKind);
  if (!parsedKind.success) {
    throw new Error(
      `Phase 1 only supports media kind 'photo'; received '${String(effectiveKind)}'`
    );
  }

  const normalizedMime = mimeType.trim().toLowerCase();
  if (
    !(ALLOWED_PHOTO_MIME_TYPES as readonly string[]).includes(normalizedMime)
  ) {
    throw new Error(
      `Unsupported photo MIME type in Phase 1: '${mimeType}'`
    );
  }

  return "photo";
}

/**
 * Generates a validated relative storageKey (default `${mediaId}.jpg` per ARCHITECTURE.md §6).
 */
export function buildPhotoStorageKey(
  mediaId: UUID,
  mimeType: string = "image/jpeg"
): string {
  const normalized = mimeType.trim().toLowerCase() as AllowedPhotoMimeType;
  const ext = MIME_TO_EXTENSION[normalized];
  if (!ext) {
    throw new Error(`Unsupported photo MIME type: '${mimeType}'`);
  }
  const key = `${mediaId}${ext}`;
  return storageKeySchema.parse(key);
}

export function isThumbnailStorageKey(storageKey: string): boolean {
  return storageKey.startsWith(THUMBNAIL_KEY_PREFIX);
}

/**
 * Derives the relative BlobStore thumbnail key (`thumbnails/{originalStorageKey}`)
 * from an original photo's `storageKey` (ARCHITECTURE.md §6).
 * Validates both input and output via `storageKeySchema` (rejects device absolute paths).
 */
export function buildThumbnailStorageKey(originalStorageKey: string): string {
  const validOriginal = storageKeySchema.parse(originalStorageKey);
  if (isThumbnailStorageKey(validOriginal)) {
    throw new Error(
      `Cannot derive thumbnail storageKey from an existing thumbnail key: '${validOriginal}'`
    );
  }
  return storageKeySchema.parse(`${THUMBNAIL_KEY_PREFIX}${validOriginal}`);
}

/**
 * Browser Canvas compressor (OffscreenCanvas / HTMLCanvasElement).
 * Re-encoding to JPEG naturally strips EXIF metadata.
 */
export class BrowserCanvasPhotoCompressor implements PhotoCompressor {
  async compress(
    input: Blob,
    options: Partial<PhotoCompressionOptions> = {}
  ): Promise<CompressedPhotoResult> {
    const merged: PhotoCompressionOptions = {
      ...DEFAULT_PHOTO_COMPRESSION_OPTIONS,
      ...options
    };

    if (typeof globalThis.createImageBitmap !== "function") {
      throw new Error(
        "BrowserCanvasPhotoCompressor requires browser createImageBitmap API"
      );
    }

    const bitmap = await globalThis.createImageBitmap(input);
    try {
      const longest = Math.max(bitmap.width, bitmap.height);
      const scale =
        longest > merged.maxDimension ? merged.maxDimension / longest : 1;
      const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
      const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

      let blob: Blob;
      if (typeof globalThis.OffscreenCanvas === "function") {
        const canvas = new globalThis.OffscreenCanvas(
          targetWidth,
          targetHeight
        );
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Unable to acquire 2D context on OffscreenCanvas");
        }
        ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
        blob = await canvas.convertToBlob({
          type: "image/jpeg",
          quality: merged.jpegQuality
        });
      } else if (typeof globalThis.document !== "undefined") {
        const canvas = globalThis.document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Unable to acquire 2D context on HTMLCanvasElement");
        }
        ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
        blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (result) => {
              if (result) {
                resolve(result);
              } else {
                reject(new Error("Canvas failed to encode JPEG blob"));
              }
            },
            "image/jpeg",
            merged.jpegQuality
          );
        });
      } else {
        throw new Error(
          "BrowserCanvasPhotoCompressor requires OffscreenCanvas or document"
        );
      }

      return {
        blob,
        mimeType: "image/jpeg",
        width: targetWidth,
        height: targetHeight,
        exifStripped: true
      };
    } finally {
      bitmap.close();
    }
  }
}
