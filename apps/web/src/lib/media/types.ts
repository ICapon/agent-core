import type { MediaDto, MediaListDto, MediaUploadDto } from "@agent-core/app-api-client";

export type MediaAsset = MediaDto;
export type MediaList = MediaListDto;
export type MediaUpload = MediaUploadDto;
/** Uniones de string propias: los enums generados son nominales; se castean en `queries.ts` al llamar a la API. */
export type MediaKind = "marketing_post" | "menu_item" | "menu_category" | "finance_receipt" | "other";
export const MEDIA_KINDS: readonly MediaKind[] = ["marketing_post", "menu_item", "menu_category", "finance_receipt", "other"];
export type MediaVisibility = "private" | "public";

export interface MediaFilters {
  kind?: MediaKind;
  restaurantId?: string;
  limit?: number;
  offset?: number;
}

/** Mismos limites que la API por defecto (MEDIA_MAX_BYTES / MEDIA_ALLOWED_MIME); la API es la fuente de verdad. */
export const MEDIA_MAX_BYTES = 10 * 1024 * 1024;
export const MEDIA_ACCEPT = ["image/jpeg", "image/png", "image/webp"] as const;
