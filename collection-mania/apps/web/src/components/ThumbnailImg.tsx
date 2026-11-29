"use client";

import { useEffect, useState } from "react";
import type { UUID } from "@collection-mania/core";
import { getClientRuntime } from "@/lib/runtime";
import { useUiStore } from "@/lib/ui-store";

export interface ThumbnailImgProps {
  mediaId: UUID;
  alt: string;
  testId?: string;
  className?: string;
}

/**
 * Renders a photo thumbnail strictly via `useCases.media.getThumbnailBlob`.
 * - Revokes the object URL on change or unmount.
 * - Renders nothing when thumbnail cannot be loaded (NEVER falls back to `getPhotoBlob`).
 */
export function ThumbnailImg({
  mediaId,
  alt,
  testId,
  className
}: ThumbnailImgProps) {
  const revision = useUiStore((s) => s.revision);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    (async () => {
      try {
        const runtime = await getClientRuntime();
        const result = await runtime.useCases.media.getThumbnailBlob(mediaId);
        if (!active) {
          return;
        }
        if (result?.blob) {
          objectUrl = URL.createObjectURL(result.blob);
          setSrc(objectUrl);
        } else {
          setSrc(null);
        }
      } catch {
        if (active) {
          setSrc(null);
        }
      }
    })();

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [mediaId, revision]);

  if (!src) {
    return null;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} data-testid={testId} className={className} />
  );
}
