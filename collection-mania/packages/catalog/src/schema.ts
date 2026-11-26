import { z } from "zod";
import {
  isoDateTimeSchema,
  localeSchema,
  translationFieldSchema
} from "@collection-mania/core";

export const catalogTranslationItemSchema = z.object({
  field: translationFieldSchema,
  locale: localeSchema,
  text: z.string().min(1)
});

export const catalogEntryInputSchema = z.object({
  templateEntryId: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  countryCode: z.string().min(1).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  address: z.string().optional(),
  suggestedCheckinRadiusMeters: z.number().positive().optional(),
  officialUrl: z.string().url().optional(),
  sourceName: z.string().min(1).optional(),
  sourceUrl: z.string().url().optional(),
  license: z.string().min(1).optional(),
  attribution: z.string().min(1).optional(),
  retrievedAt: isoDateTimeSchema.optional(),
  translations: z.array(catalogTranslationItemSchema).optional()
});

/**
 * Static catalog file schema (Spec v1.2 §7 & §14).
 * Requires provenance & license metadata and explicit `isLicenseCleared` flag
 * so unverified dev samples are never treated as cleared official releases.
 */
export const catalogFileSchema = z.object({
  templateId: z.string().min(1),
  templateVersion: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  isLicenseCleared: z.boolean().default(false),
  sourceName: z.string().min(1),
  sourceUrl: z.string().url().optional(),
  license: z.string().min(1),
  attribution: z.string().min(1),
  retrievedAt: isoDateTimeSchema,
  entries: z.array(catalogEntryInputSchema).min(1)
});

export type CatalogEntryInput = z.infer<typeof catalogEntryInputSchema>;
export type CatalogFile = z.infer<typeof catalogFileSchema>;
