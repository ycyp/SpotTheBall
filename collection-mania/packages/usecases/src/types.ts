import type {
  CheckinEligibilityResult,
  Collection,
  CollectionEntry,
  CollectionType,
  CompletionKey,
  CompletionStats,
  EntryDisplayProjection,
  EntryMedia,
  EntryStatus,
  ISODateTime,
  ManualVisitInput,
  Media,
  Place,
  UUID,
  Visibility,
  Visit,
  VisitMedia
} from "@collection-mania/core";
import type { Repositories } from "@collection-mania/database";
import type {
  GetPositionOptions,
  LocationProvider
} from "@collection-mania/location";
import type {
  DeleteMediaResult,
  MediaService,
  PhotoCompressionOptions,
  SavePhotoInput,
  ThumbnailBlobResult
} from "@collection-mania/media";

export interface UseCasesDeps {
  repos: Repositories;
  mediaService: MediaService;
  locationProvider?: LocationProvider;
}

export interface CreateCollectionInput {
  id?: UUID;
  name: string;
  description?: string;
  collectionType: CollectionType;
  categoryId?: UUID;
  templateId?: string;
  templateVersion?: string;
  completionStatuses?: CompletionKey[];
  visibility?: Visibility;
  coverMediaId?: UUID;
  now?: ISODateTime;
}

export interface UpdateCollectionPatch {
  name?: string;
  description?: string | null;
  collectionType?: CollectionType;
  categoryId?: UUID | null;
  completionStatuses?: CompletionKey[];
  visibility?: Visibility;
  coverMediaId?: UUID | null;
  now?: ISODateTime;
}

export interface DeleteCollectionOptions {
  /** Whether to cascade soft-delete child entries, visits, and links. Defaults to true. */
  cascadeEntries?: boolean;
  /** Spec §6.3 option: keep photos/media untouched even if references drop to 0. Defaults to false. */
  keepMedia?: boolean;
  deletedAt?: ISODateTime;
}

export interface DeleteCollectionResult {
  deleted: boolean;
  softDeletedEntryCount: number;
  softDeletedVisitCount: number;
  mediaResults: Record<UUID, DeleteMediaResult>;
}

export interface CollectionProgress {
  collection: Collection;
  stats: CompletionStats;
}

export interface CreatePlaceInput {
  id?: UUID;
  name: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  address?: string;
  timezone?: string;
  now?: ISODateTime;
}

export interface UpdatePlacePatch {
  name?: string;
  countryCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  timezone?: string | null;
  now?: ISODateTime;
}

export interface CreateEntryInput {
  id?: UUID;
  collectionId: UUID;
  placeId?: UUID;
  title: string;
  description?: string;
  /** Persisted EntryStatus only; "visited" is strictly forbidden. Defaults to "not_visited". */
  status?: EntryStatus;
  attributes?: Record<string, unknown>;
  sortOrder?: number;
  checkinRadiusMeters?: number;
  templateId?: string;
  templateEntryId?: string;
  templateVersion?: string;
  now?: ISODateTime;
}

export interface UpdateEntryPatch {
  title?: string;
  description?: string | null;
  /** Persisted EntryStatus only; "visited" is strictly forbidden. */
  status?: EntryStatus;
  placeId?: UUID | null;
  attributes?: Record<string, unknown> | null;
  sortOrder?: number;
  checkinRadiusMeters?: number | null;
  now?: ISODateTime;
}

export interface EntryListFilter {
  status?: EntryStatus;
  isVisited?: boolean;
  search?: string;
}

export interface EntryListItem {
  entry: CollectionEntry;
  display: EntryDisplayProjection;
  effectiveCheckinRadiusMeters: number;
  /**
   * Preview photo mediaId derived from active `entry_media` links:
   * prefers `isCover === true`, otherwise lowest `sortOrder`.
   * Omitted when the entry has no active photo links.
   */
  previewMediaId?: UUID;
}

export interface EntryMediaItem {
  link: EntryMedia;
  media: Media;
}

export interface VisitMediaItem {
  link: VisitMedia;
  media: Media;
}

export interface EntryDetail {
  entry: CollectionEntry;
  place?: Place;
  visits: Visit[];
  display: EntryDisplayProjection;
  effectiveCheckinRadiusMeters: number;
  media: EntryMediaItem[];
  visitMediaByVisitId: Record<UUID, VisitMediaItem[]>;
}

export interface DeleteEntryOptions {
  keepMedia?: boolean;
  deletedAt?: ISODateTime;
}

export interface DeleteEntryResult {
  deleted: boolean;
  softDeletedVisitCount: number;
  mediaResults: Record<UUID, DeleteMediaResult>;
}

export interface MarkVisitedManualUseCaseResult {
  entry: CollectionEntry;
  visit: Visit;
  display: EntryDisplayProjection;
}

export interface MarkVisitedGpsInput {
  visitedAt?: ISODateTime;
  timezone?: string;
  notes?: string;
  rating?: number;
  now?: ISODateTime;
  locationProvider?: LocationProvider;
  positionOptions?: GetPositionOptions;
}

export interface MarkVisitedGpsUseCaseResult {
  entry: CollectionEntry;
  visit: Visit;
  display: EntryDisplayProjection;
  eligibility: CheckinEligibilityResult;
}

export interface TimelineVisitItem {
  visit: Visit;
  entry: CollectionEntry;
  collection: Collection;
  place?: Place;
  display: EntryDisplayProjection;
}

export interface MappableEntryFilter extends EntryListFilter {
  collectionId?: UUID;
}

export interface MappablePlace extends Place {
  latitude: number;
  longitude: number;
}

export interface MappableEntryItem {
  entry: CollectionEntry;
  collection: Collection;
  place: MappablePlace;
  display: EntryDisplayProjection;
  effectiveCheckinRadiusMeters: number;
}

export interface DeleteVisitOptions {
  keepMedia?: boolean;
  deletedAt?: ISODateTime;
}

export interface DeleteVisitResult {
  deleted: boolean;
  visitId: UUID;
  entry?: CollectionEntry;
  display?: EntryDisplayProjection;
  mediaResults: Record<UUID, DeleteMediaResult>;
}

export interface AttachEntryPhotoOptions {
  isCover?: boolean;
  sortOrder?: number;
  now?: ISODateTime;
}

export interface AttachVisitPhotoOptions {
  sortOrder?: number;
  now?: ISODateTime;
}

export interface AttachEntryPhotoResult {
  media: Media;
  link: EntryMedia;
}

export interface AttachVisitPhotoResult {
  media: Media;
  link: VisitMedia;
}

export interface DetachMediaOptions {
  keepMedia?: boolean;
  deletedAt?: ISODateTime;
}

export interface DetachMediaResult {
  detached: boolean;
  mediaResult?: DeleteMediaResult;
}

export interface CollectionUseCases {
  createCollection(input: CreateCollectionInput): Promise<Collection>;
  getCollection(id: UUID): Promise<Collection | undefined>;
  listCollections(): Promise<Collection[]>;
  updateCollection(
    id: UUID,
    patch: UpdateCollectionPatch
  ): Promise<Collection>;
  deleteCollection(
    id: UUID,
    options?: DeleteCollectionOptions
  ): Promise<DeleteCollectionResult>;
  getCollectionProgress(
    collectionId: UUID
  ): Promise<CollectionProgress | undefined>;
  listCollectionsWithProgress(): Promise<CollectionProgress[]>;
}

export interface PlaceUseCases {
  createPlace(input: CreatePlaceInput): Promise<Place>;
  getPlace(id: UUID): Promise<Place | undefined>;
  listPlaces(): Promise<Place[]>;
  updatePlace(id: UUID, patch: UpdatePlacePatch): Promise<Place>;
  /**
   * Soft-deletes a Place. Throws "Place is still used by N active entr(y|ies)"
   * while any non-deleted CollectionEntry references it; returns false when the
   * Place does not exist or is already deleted.
   */
  deletePlace(id: UUID, deletedAt?: ISODateTime): Promise<boolean>;
}

export interface EntryUseCases {
  createEntry(input: CreateEntryInput): Promise<CollectionEntry>;
  getEntryDetail(entryId: UUID): Promise<EntryDetail | undefined>;
  listEntriesWithDisplay(
    collectionId: UUID,
    filter?: EntryListFilter
  ): Promise<EntryListItem[]>;
  listMappableEntries(
    filter?: MappableEntryFilter
  ): Promise<MappableEntryItem[]>;
  updateEntry(
    entryId: UUID,
    patch: UpdateEntryPatch
  ): Promise<CollectionEntry>;
  setEntryStatus(
    entryId: UUID,
    status: EntryStatus,
    now?: ISODateTime
  ): Promise<CollectionEntry>;
  deleteEntry(
    entryId: UUID,
    options?: DeleteEntryOptions
  ): Promise<DeleteEntryResult>;
}

export interface VisitUseCases {
  markVisitedManual(
    entryId: UUID,
    input?: ManualVisitInput
  ): Promise<MarkVisitedManualUseCaseResult>;
  markVisitedGps(
    entryId: UUID,
    input?: MarkVisitedGpsInput
  ): Promise<MarkVisitedGpsUseCaseResult>;
  deleteVisit(
    visitId: UUID,
    options?: DeleteVisitOptions
  ): Promise<DeleteVisitResult>;
  listVisitsByEntry(entryId: UUID): Promise<Visit[]>;
  listVisitTimeline(): Promise<TimelineVisitItem[]>;
}

export interface MediaUseCases {
  attachPhotoToEntry(
    entryId: UUID,
    photo: SavePhotoInput,
    options?: AttachEntryPhotoOptions
  ): Promise<AttachEntryPhotoResult>;
  linkExistingMediaToEntry(
    entryId: UUID,
    mediaId: UUID,
    options?: AttachEntryPhotoOptions
  ): Promise<EntryMedia>;
  detachMediaFromEntry(
    entryMediaId: UUID,
    options?: DetachMediaOptions
  ): Promise<DetachMediaResult>;
  attachPhotoToVisit(
    visitId: UUID,
    photo: SavePhotoInput,
    options?: AttachVisitPhotoOptions
  ): Promise<AttachVisitPhotoResult>;
  linkExistingMediaToVisit(
    visitId: UUID,
    mediaId: UUID,
    options?: AttachVisitPhotoOptions
  ): Promise<VisitMedia>;
  detachMediaFromVisit(
    visitMediaId: UUID,
    options?: DetachMediaOptions
  ): Promise<DetachMediaResult>;
  setCollectionCover(
    collectionId: UUID,
    mediaId: UUID | null,
    options?: { deletePreviousIfUnreferenced?: boolean; now?: ISODateTime }
  ): Promise<{
    collection: Collection;
    previousMediaResult?: DeleteMediaResult;
  }>;
  getPhotoBlob(
    mediaId: UUID
  ): Promise<{ media: Media; blob: Blob } | undefined>;
  getThumbnailBlob(
    mediaIdOrStorageKey: string,
    options?: Partial<PhotoCompressionOptions>
  ): Promise<ThumbnailBlobResult | undefined>;
}

export interface UseCases {
  collections: CollectionUseCases;
  places: PlaceUseCases;
  entries: EntryUseCases;
  visits: VisitUseCases;
  media: MediaUseCases;
}
