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
      return repos.places.softDelete(id, deletedAt);
    }
  };
}
