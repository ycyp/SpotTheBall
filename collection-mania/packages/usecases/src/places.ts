import { createId, type ISODateTime, type Place, type UUID } from "@collection-mania/core";
import type {
  CreatePlaceInput,
  PlaceUseCases,
  UpdatePlacePatch,
  UseCasesDeps
} from "./types.js";

export function createPlaceUseCases(deps: UseCasesDeps): PlaceUseCases {
  const { repos } = deps;

  return {
    async createPlace(input: CreatePlaceInput): Promise<Place> {
      const now = input.now ?? new Date().toISOString();
      const place: Place = {
        id: input.id ?? createId(),
        name: input.name,
        createdAt: now,
        updatedAt: now,
        ...(input.countryCode !== undefined
          ? { countryCode: input.countryCode }
          : {}),
        ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
        ...(input.longitude !== undefined
          ? { longitude: input.longitude }
          : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {})
      };

      return repos.places.create(place);
    },

    async getPlace(id: UUID): Promise<Place | undefined> {
      return repos.places.getById(id);
    },

    async listPlaces(): Promise<Place[]> {
      return repos.places.list();
    },

    async updatePlace(id: UUID, patch: UpdatePlacePatch): Promise<Place> {
      const existing = await repos.places.getById(id);
      if (!existing) {
        throw new Error(`Place not found: ${id}`);
      }

      const now = patch.now ?? new Date().toISOString();
      const next: Place = {
        ...existing,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        countryCode:
          patch.countryCode === null
            ? undefined
            : patch.countryCode !== undefined
              ? patch.countryCode
              : existing.countryCode,
        latitude:
          patch.latitude === null
            ? undefined
            : patch.latitude !== undefined
              ? patch.latitude
              : existing.latitude,
        longitude:
          patch.longitude === null
            ? undefined
            : patch.longitude !== undefined
              ? patch.longitude
              : existing.longitude,
        address:
          patch.address === null
            ? undefined
            : patch.address !== undefined
              ? patch.address
              : existing.address,
        timezone:
          patch.timezone === null
            ? undefined
            : patch.timezone !== undefined
              ? patch.timezone
              : existing.timezone,
        updatedAt: now
      };

      return repos.places.update(next);
    },

    async deletePlace(id: UUID, deletedAt?: ISODateTime): Promise<boolean> {
      return repos.runTransaction(async () => {
        // A Place can be shared by several CollectionEntries (spec v1.2 §8.2).
        // Refuse to soft-delete it while any active entry still points at it,
        // so entries never end up referencing a deleted Place.
        const existing = await repos.places.getById(id);
        if (!existing) {
          return false;
        }
        const referencing = await repos.entries.listByPlace(id);
        if (referencing.length > 0) {
          throw new Error(
            `Place is still used by ${referencing.length} active entr${referencing.length === 1 ? "y" : "ies"}: ${id}`
          );
        }
        return repos.places.softDelete(id, deletedAt);
      });
    }
  };
}
