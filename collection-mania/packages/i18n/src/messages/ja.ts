import type { MessageDictionary } from "./zh-Hant.js";

/**
 * Phase 1 reserved Japanese dictionary.
 * Missing keys automatically fall back to zh-Hant per Spec v1.2 §6.4.
 */
export const jaMessages: MessageDictionary = {
  "app.name": "コレクションマニア Collection Mania",
  "nav.home": "コレクション一覧",
  "nav.map": "マップ",
  "nav.timeline": "タイムライン",
  "nav.settings": "設定・バックアップ",
  "status.not_visited": "未完了",
  "status.planned": "予定中",
  "status.collected": "コレクション済み",
  "status.excluded": "除外",
  "badge.visited": "訪問済み",
  "badge.visitedCount": "訪問済み（{count}回）",
  "settings.title": "設定・バックアップ"
};
