import { createCollectionUseCases } from "./collections.js";
import { createEntryUseCases } from "./entries.js";
import { createMediaUseCases } from "./media.js";
import { createPlaceUseCases } from "./places.js";
import type { UseCases, UseCasesDeps } from "./types.js";
import { createVisitUseCases } from "./visits.js";

export * from "./types.js";
export * from "./collections.js";
export * from "./places.js";
export * from "./entries.js";
export * from "./visits.js";
export * from "./media.js";

export function createUseCases(deps: UseCasesDeps): UseCases {
  return {
    collections: createCollectionUseCases(deps),
    places: createPlaceUseCases(deps),
    entries: createEntryUseCases(deps),
    visits: createVisitUseCases(deps),
    media: createMediaUseCases(deps)
  };
}
