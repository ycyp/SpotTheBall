import type { MessageDictionary } from "./zh-Hant.js";

/**
 * Phase 1 reserved English dictionary.
 * Missing keys automatically fall back to zh-Hant per Spec v1.2 §6.4.
 */
export const enMessages: MessageDictionary = {
  "app.name": "Collection Mania",
  "nav.home": "Collections",
  "nav.map": "Map",
  "nav.timeline": "Timeline",
  "nav.settings": "Settings & Backup",
  "status.not_visited": "Not Visited",
  "status.planned": "Planned",
  "status.collected": "Collected",
  "status.excluded": "Excluded",
  "badge.visited": "Visited",
  "badge.visitedCount": "Visited ({count}x)",
  "settings.title": "Settings & Backup"
};
