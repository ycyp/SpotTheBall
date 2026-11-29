import {
  createId,
  type EntryMedia,
  type Media,
  type UUID,
  type VisitMedia
} from "@collection-mania/core";
import type {
  DeleteMediaResult,
  PhotoCompressionOptions,
  SavePhotoInput,
  ThumbnailBlobResult
} from "@collection-mania/media";
import type {
  AttachEntryPhotoOptions,
  AttachEntryPhotoResult,
  AttachVisitPhotoOptions,
  AttachVisitPhotoResult,
  DetachMediaOptions,
  DetachMediaResult,
  MediaUseCases,
  UseCasesDeps
} from "./types.js";

export function createMediaUseCases(deps: UseCasesDeps): MediaUseCases {
  const { repos, mediaService } = deps;

  const linkExistingMediaToEntry = async (
    entryId: UUID,
    mediaId: UUID,
    options: AttachEntryPhotoOptions = {}
  ): Promise<EntryMedia> => {
    const now = options.now ?? new Date().toISOString();

    return repos.runTransaction(async () => {
      const [entry, media] = await Promise.all([
        repos.entries.getById(entryId),
        repos.media.getById(mediaId)
      ]);
      if (!entry) {
        throw new Error(`CollectionEntry not found: ${entryId}`);
      }
      if (!media) {
        throw new Error(`Media not found: ${mediaId}`);
      }

      const existingLinks = await repos.entryMedia.listByEntry(entryId);
      const sortOrder = options.sortOrder ?? existingLinks.length;

      const link: EntryMedia = {
        id: createId(),
        entryId,
        mediaId,
        sortOrder,
        isCover: options.isCover ?? false,
        createdAt: now,
        updatedAt: now
      };

      return repos.entryMedia.link(link);
    });
  };

  const linkExistingMediaToVisit = async (
    visitId: UUID,
    mediaId: UUID,
    options: AttachVisitPhotoOptions = {}
  ): Promise<VisitMedia> => {
    const now = options.now ?? new Date().toISOString();

    return repos.runTransaction(async () => {
      const [visit, media] = await Promise.all([
        repos.visits.getById(visitId),
        repos.media.getById(mediaId)
      ]);
      if (!visit) {
        throw new Error(`Visit not found: ${visitId}`);
      }
      if (!media) {
        throw new Error(`Media not found: ${mediaId}`);
      }

      const existingLinks = await repos.visitMedia.listByVisit(visitId);
      const sortOrder = options.sortOrder ?? existingLinks.length;

      const link: VisitMedia = {
        id: createId(),
        visitId,
        mediaId,
        sortOrder,
        createdAt: now,
        updatedAt: now
      };

      return repos.visitMedia.link(link);
    });
  };

  return {
    async attachPhotoToEntry(
      entryId: UUID,
      photo: SavePhotoInput,
      options: AttachEntryPhotoOptions = {}
    ): Promise<AttachEntryPhotoResult> {
      const entry = await repos.entries.getById(entryId);
      if (!entry) {
        throw new Error(`CollectionEntry not found: ${entryId}`);
      }

      const media = await mediaService.savePhoto(photo);

      try {
        const link = await linkExistingMediaToEntry(entryId, media.id, options);
        return { media, link };
      } catch (error) {
        // Avoid leaving an unreferenced media + blob if linking fails
        await mediaService.deleteIfUnreferenced(media.id);
        throw error;
      }
    },

    linkExistingMediaToEntry,

    async detachMediaFromEntry(
      entryMediaId: UUID,
      options: DetachMediaOptions = {}
    ): Promise<DetachMediaResult> {
      const keepMedia = options.keepMedia ?? false;
      const deletedAt = options.deletedAt ?? new Date().toISOString();

      const detachedMediaId = await repos.runTransaction(async () => {
        const link = await repos.entryMedia.getById(entryMediaId);
        if (!link) {
          return undefined;
        }
        const ok = await repos.entryMedia.softDelete(entryMediaId, deletedAt);
        return ok ? link.mediaId : undefined;
      });

      if (!detachedMediaId) {
        return { detached: false };
      }

      if (keepMedia) {
        return { detached: true };
      }

      const mediaResult = await mediaService.deleteIfUnreferenced(
        detachedMediaId,
        { deletedAt }
      );
      return { detached: true, mediaResult };
    },

    async attachPhotoToVisit(
      visitId: UUID,
      photo: SavePhotoInput,
      options: AttachVisitPhotoOptions = {}
    ): Promise<AttachVisitPhotoResult> {
      const visit = await repos.visits.getById(visitId);
      if (!visit) {
        throw new Error(`Visit not found: ${visitId}`);
      }

      const media = await mediaService.savePhoto(photo);

      try {
        const link = await linkExistingMediaToVisit(visitId, media.id, options);
        return { media, link };
      } catch (error) {
        await mediaService.deleteIfUnreferenced(media.id);
        throw error;
      }
    },

    linkExistingMediaToVisit,

    async detachMediaFromVisit(
      visitMediaId: UUID,
      options: DetachMediaOptions = {}
    ): Promise<DetachMediaResult> {
      const keepMedia = options.keepMedia ?? false;
      const deletedAt = options.deletedAt ?? new Date().toISOString();

      const detachedMediaId = await repos.runTransaction(async () => {
        const link = await repos.visitMedia.getById(visitMediaId);
        if (!link) {
          return undefined;
        }
        const ok = await repos.visitMedia.softDelete(visitMediaId, deletedAt);
        return ok ? link.mediaId : undefined;
      });

      if (!detachedMediaId) {
        return { detached: false };
      }

      if (keepMedia) {
        return { detached: true };
      }

      const mediaResult = await mediaService.deleteIfUnreferenced(
        detachedMediaId,
        { deletedAt }
      );
      return { detached: true, mediaResult };
    },

    async setCollectionCover(
      collectionId: UUID,
      mediaId: UUID | null,
      options: { deletePreviousIfUnreferenced?: boolean; now?: string } = {}
    ) {
      const now = options.now ?? new Date().toISOString();
      let previousCoverId: UUID | undefined;

      const updated = await repos.runTransaction(async () => {
        const collection = await repos.collections.getById(collectionId);
        if (!collection) {
          throw new Error(`Collection not found: ${collectionId}`);
        }
        if (mediaId !== null) {
          const media = await repos.media.getById(mediaId);
          if (!media) {
            throw new Error(`Media not found: ${mediaId}`);
          }
        }

        previousCoverId = collection.coverMediaId;
        return repos.collections.update({
          ...collection,
          coverMediaId: mediaId === null ? undefined : mediaId,
          updatedAt: now
        });
      });

      let previousMediaResult: DeleteMediaResult | undefined;
      if (
        options.deletePreviousIfUnreferenced &&
        previousCoverId &&
        previousCoverId !== mediaId
      ) {
        previousMediaResult = await mediaService.deleteIfUnreferenced(
          previousCoverId,
          { deletedAt: now }
        );
      }

      return {
        collection: updated,
        ...(previousMediaResult !== undefined ? { previousMediaResult } : {})
      };
    },

    async getPhotoBlob(
      mediaId: UUID
    ): Promise<{ media: Media; blob: Blob } | undefined> {
      return mediaService.getPhotoBlob(mediaId);
    },

    async getThumbnailBlob(
      mediaIdOrStorageKey: string,
      options?: Partial<PhotoCompressionOptions>
    ): Promise<ThumbnailBlobResult | undefined> {
      return mediaService.getThumbnailBlob(mediaIdOrStorageKey, options);
    }
  };
}
