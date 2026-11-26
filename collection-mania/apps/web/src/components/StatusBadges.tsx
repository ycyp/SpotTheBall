"use client";

import type { EntryDisplayProjection, Locale } from "@collection-mania/core";
import { t } from "@collection-mania/i18n";

interface StatusBadgesProps {
  display: EntryDisplayProjection;
  locale: Locale;
}

/**
 * Renders persisted EntryStatus + derived Visit badges strictly per Spec v1.2 §4.2:
 * - collected + active Visit renders BOTH "已收藏" and "已造訪（N 次）" simultaneously.
 * - excluded renders "已排除" while keeping visit history count visible if visits exist.
 */
export function StatusBadges({ display, locale }: StatusBadgesProps) {
  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      data-testid="entry-status-badges"
    >
      {display.badges.map((badge) => {
        if (badge === "visited") {
          const label =
            display.visitCount > 1
              ? t(locale, "badge.visitedCount", { count: display.visitCount })
              : t(locale, "badge.visited");
          return (
            <span
              key="visited"
              data-testid="badge-visited"
              className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800"
            >
              {label}
            </span>
          );
        }

        if (badge === "collected") {
          return (
            <span
              key="collected"
              data-testid="badge-collected"
              className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800"
            >
              {t(locale, "status.collected")}
            </span>
          );
        }

        if (badge === "planned") {
          return (
            <span
              key="planned"
              data-testid="badge-planned"
              className="inline-flex items-center rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-800"
            >
              {t(locale, "status.planned")}
            </span>
          );
        }

        if (badge === "excluded") {
          return (
            <span
              key="excluded"
              data-testid="badge-excluded"
              className="inline-flex items-center rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700"
            >
              {t(locale, "status.excluded")}
            </span>
          );
        }

        return (
          <span
            key="not_visited"
            data-testid="badge-not_visited"
            className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600"
          >
            {t(locale, "status.not_visited")}
          </span>
        );
      })}

      {display.isExcluded && display.isVisited ? (
        <span
          data-testid="badge-excluded-visit-history"
          className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500"
        >
          {t(locale, "badge.visitedCount", { count: display.visitCount })}
        </span>
      ) : null}
    </div>
  );
}
