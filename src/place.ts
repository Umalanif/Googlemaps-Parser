import { z } from "zod";

const nonEmptyText = z.string().trim().min(1);

export const googleMapsPlaceSchema = z
  .object({
    placeId: nonEmptyText,
    name: nonEmptyText,
    category: nonEmptyText.nullable(),
    address: nonEmptyText.nullable(),
    lat: z.number().finite(),
    lng: z.number().finite(),
    rating: z.number().finite().min(0).max(5).nullable(),
    reviewsCount: z.number().int().nonnegative().nullable(),
    website: nonEmptyText.nullable(),
    phone: nonEmptyText.nullable(),
  })
  .strict();

export type GoogleMapsPlace = z.infer<typeof googleMapsPlaceSchema>;
