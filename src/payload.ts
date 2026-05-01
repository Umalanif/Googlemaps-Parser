import { googleMapsPlaceSchema, type GoogleMapsPlace } from "./place.js";

const ANTI_XSSI_PREFIX = /^\)\]\}'\s*/;
const PLACE_ID_PATTERN = /^ChIJ[a-zA-Z0-9_-]{20,}$/;
const URL_PATTERN = /^https?:\/\/\S+/i;
const PHONE_PATTERN = /^\+?[0-9][0-9\s()-]{6,}$/;

function stripAntiXssiPrefix(rawBody: string): string {
  return rawBody.replace(ANTI_XSSI_PREFIX, "");
}

function tryParseJson(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractJsonCandidates(rawBody: string): string[] {
  const stripped = stripAntiXssiPrefix(rawBody).trim();
  const candidates = new Set<string>();

  if (stripped.length > 0) {
    candidates.add(stripped);
  }

  // batchexecute often includes length-prefixed lines followed by JSON-like blobs.
  for (const line of stripped.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      candidates.add(trimmed);
    }
  }

  // Recover nested JSON strings embedded inside envelope arrays.
  const quotedJson = stripped.match(/"(?:\\.|[^"\\])*"/g) ?? [];
  for (const token of quotedJson) {
    const decoded = tryParseJson(token);
    if (typeof decoded !== "string") {
      continue;
    }

    const nested = decoded.trim();
    if (nested.startsWith("[") || nested.startsWith("{")) {
      candidates.add(nested);
    }
  }

  return [...candidates];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function flattenPrimitiveValues(value: unknown, output: unknown[] = [], seen = new WeakSet<object>()): unknown[] {
  if (typeof value !== "object" || value === null) {
    output.push(value);
    return output;
  }

  if (seen.has(value)) {
    return output;
  }

  seen.add(value);

  if (Array.isArray(value)) {
    for (const entry of value) {
      flattenPrimitiveValues(entry, output, seen);
    }
    return output;
  }

  for (const entry of Object.values(value)) {
    flattenPrimitiveValues(entry, output, seen);
  }

  return output;
}

function coerceText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  return null;
}

function coerceUrl(value: unknown): string | null {
  const text = coerceText(value);
  if (!text || !URL_PATTERN.test(text)) {
    return null;
  }

  const lower = text.toLowerCase();
  if (
    lower.includes("googleusercontent.com") ||
    lower.includes("search.google.com/local/reviews") ||
    lower.includes("/maps/place/") ||
    lower.includes("google.com/maps")
  ) {
    return null;
  }

  return text;
}

function coercePhone(value: unknown): string | null {
  const text = coerceText(value);
  if (!text || !PHONE_PATTERN.test(text) || text.includes(".")) {
    return null;
  }

  if (!text.startsWith("+") && !text.startsWith("0")) {
    return null;
  }

  const digitsCount = text.replace(/\D/g, "").length;
  if (digitsCount < 8) {
    return null;
  }

  return text;
}

function coerceAddress(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d[\d,]*\s+reviews?,/i.test(trimmed)) {
      return null;
    }
    return trimmed.length > 0 ? trimmed : null;
  }

  if (Array.isArray(value)) {
    const parts = flattenPrimitiveValues(value)
      .filter((part): part is string => typeof part === "string")
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .filter((part) => !URL_PATTERN.test(part))
      .filter((part) => !PHONE_PATTERN.test(part));

    return parts.length > 0 ? parts.join(", ") : null;
  }

  return null;
}

function coerceFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function collectStringArrays(value: unknown, output: string[][] = [], seen = new WeakSet<object>()): string[][] {
  if (typeof value !== "object" || value === null) {
    return output;
  }
  if (seen.has(value)) {
    return output;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    if (value.length > 1 && value.every((entry) => typeof entry === "string" && entry.trim().length > 0)) {
      output.push(value.map((entry) => entry.trim()));
    }
    for (const entry of value) {
      collectStringArrays(entry, output, seen);
    }
    return output;
  }

  for (const entry of Object.values(value)) {
    collectStringArrays(entry, output, seen);
  }

  return output;
}

type RobustExtractResult = {
  placeId: string | null;
  rating: number | null;
  reviewsCount: number | null;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  website: string | null;
  name: string | null;
  category: string | null;
  address: string | null;
};

function isLikelyLondonLatLng(lat: number, lng: number): boolean {
  return lat >= 51 && lat <= 52 && lng >= -1 && lng <= 0.5;
}

function isLikelyName(value: string): boolean {
  return (
    value.length >= 3 &&
    !PLACE_ID_PATTERN.test(value) &&
    !URL_PATTERN.test(value) &&
    !PHONE_PATTERN.test(value) &&
    !/^\d+(\.\d+)?$/.test(value) &&
    !/^\d+\s+reviews?/i.test(value) &&
    !/[{}[\]]/.test(value)
  );
}

function isLikelyAddress(value: string): boolean {
  return /,/.test(value) && /\d/.test(value) && !URL_PATTERN.test(value) && !PLACE_ID_PATTERN.test(value);
}

function isBlacklistedTextToken(value: string): boolean {
  return value.includes("0ahUKE") || value.includes("AQ") || /^[A-Za-z0-9_-]{15,}$/.test(value);
}

function sanitizeTextCandidate(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (isBlacklistedTextToken(trimmed)) {
    return null;
  }

  return trimmed;
}

function pickNameFromPlaceContainer(placeContainer: unknown[]): string | null {
  const preferred = sanitizeTextCandidate(placeContainer[11]);
  if (
    preferred &&
    !preferred.startsWith("0ah") &&
    !preferred.toLowerCase().includes("reviews") &&
    preferred.includes(" ")
  ) {
    return preferred;
  }

  for (const child of placeContainer) {
    const candidate = sanitizeTextCandidate(child);
    if (!candidate) {
      continue;
    }
    if (candidate.startsWith("0ah")) {
      continue;
    }
    if (candidate.toLowerCase().includes("reviews")) {
      continue;
    }
    if (!candidate.includes(" ")) {
      continue;
    }
    return candidate;
  }

  return null;
}

function pickCategoryFromPlaceContainer(placeContainer: unknown[]): string | null {
  if (Array.isArray(placeContainer[13])) {
    const preferred = sanitizeTextCandidate(placeContainer[13][0]);
    if (preferred) {
      return preferred;
    }
  }

  return null;
}

function pickAddressFromPlaceContainer(placeContainer: unknown[]): string | null {
  if (Array.isArray(placeContainer[2])) {
    const parts = placeContainer[2]
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .filter((entry) => !isBlacklistedTextToken(entry));
    if (parts.length > 0) {
      return parts.join(", ");
    }
  }

  for (const child of placeContainer) {
    if (!Array.isArray(child)) {
      continue;
    }

    const parts = child
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .filter((entry) => !isBlacklistedTextToken(entry));
    if (parts.length === 0) {
      continue;
    }

    const joined = parts.join(" ");
    if (/\b(london|uk)\b/i.test(joined)) {
      return parts.join(", ");
    }
  }

  return null;
}

function robustExtract(value: unknown): RobustExtractResult {
  const payloadText = JSON.stringify(value);
  const leaves = flattenPrimitiveValues(value);
  const numericLeaves = leaves
    .map((entry) => coerceFiniteNumber(entry))
    .filter((entry): entry is number => entry !== null);

  const placeId = payloadText.match(/ChIJ[a-zA-Z0-9_-]{20,}/)?.[0] ?? null;

  const websiteMatches = payloadText.match(/https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}[^\s"\\]*/g) ?? [];
  const website =
    websiteMatches.find((entry) => {
      const lower = entry.toLowerCase();
      return !lower.includes("google.com");
    }) ?? null;

  const phone =
    payloadText.match(/(?:(?:\+|00)\d{1,3}[\s-]?|0)\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}/)?.[0] ?? null;

  let lat: number | null = null;
  let lng: number | null = null;
  for (let index = 0; index < numericLeaves.length - 1; index += 1) {
    const maybeLat = numericLeaves[index];
    const maybeLng = numericLeaves[index + 1];
    if (isLikelyLondonLatLng(maybeLat, maybeLng)) {
      lat = maybeLat;
      lng = maybeLng;
      break;
    }
  }

  let rating: number | null = null;
  let reviewsCount: number | null = null;
  for (let index = 0; index < numericLeaves.length; index += 1) {
    const maybeRating = numericLeaves[index];
    const hasDecimal = !Number.isInteger(maybeRating);
    if (!hasDecimal || maybeRating < 1 || maybeRating > 5) {
      continue;
    }

    for (let offset = 1; offset <= 6 && index + offset < numericLeaves.length; offset += 1) {
      const maybeReviews = numericLeaves[index + offset];
      if (Number.isInteger(maybeReviews) && maybeReviews >= 0) {
        rating = maybeRating;
        reviewsCount = maybeReviews;
        break;
      }
    }

    if (rating !== null) {
      break;
    }
  }

  const placeContainer = Array.isArray(value) ? value : [];
  let name = pickNameFromPlaceContainer(placeContainer);
  let category = pickCategoryFromPlaceContainer(placeContainer);
  let address = pickAddressFromPlaceContainer(placeContainer);

  // Conservative fallback for partial containers.
  if (!name || !category || !address) {
    const stringLeaves = leaves
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .filter((entry) => !isBlacklistedTextToken(entry));
    if (!address) {
      address = stringLeaves.find((entry) => isLikelyAddress(entry)) ?? null;
    }
    if (!name) {
      name =
        stringLeaves.find(
          (entry) => isLikelyName(entry) && !entry.startsWith("0ah") && !entry.toLowerCase().includes("reviews"),
        ) ?? null;
    }
    if (!category) {
      category =
        stringLeaves.find(
          (entry) => isLikelyName(entry) && entry !== name && entry !== address && !entry.toLowerCase().includes("review"),
        ) ?? null;
    }
  }

  return {
    placeId,
    rating,
    reviewsCount,
    lat,
    lng,
    phone,
    website,
    name,
    category,
    address,
  };
}

function findPlaceContainers(value: unknown, containers: unknown[][], seen = new WeakSet<object>()): void {
  if (typeof value !== "object" || value === null) {
    return;
  }

  if (seen.has(value)) {
    return;
  }

  seen.add(value);

  if (Array.isArray(value)) {
    if (value.length >= 10) {
      containers.push(value);
    }

    for (const entry of value) {
      findPlaceContainers(entry, containers, seen);
    }

    return;
  }

  if (isPlainObject(value)) {
    for (const entry of Object.values(value)) {
      findPlaceContainers(entry, containers, seen);
    }
  }
}

function normalizePlaceContainer(container: unknown): GoogleMapsPlace | null {
  try {
    if (!Array.isArray(container)) {
      return null;
    }

    const extracted = robustExtract(container);
    const placeId = extracted.placeId;
    if (!placeId) {
      return null;
    }

    const name = extracted.name;
    if (!name) {
      return null;
    }

    const category = extracted.category;
    const address = extracted.address ? coerceAddress(extracted.address) : null;
    const lat = extracted.lat;
    const lng = extracted.lng;

    if (lat === null || lng === null) {
      return null;
    }
    const rating = extracted.rating;
    const reviewsCount = extracted.reviewsCount;
    const website = extracted.website ? coerceUrl(extracted.website) : null;
    const phone = extracted.phone ? coercePhone(extracted.phone) : null;

    const parsed = googleMapsPlaceSchema.safeParse({
      placeId,
      name,
      category,
      address,
      lat,
      lng,
      rating,
      reviewsCount,
      website,
      phone,
    });

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function parseGoogleMapsPayload(rawBody: string): unknown {
  const candidates = extractJsonCandidates(rawBody);

  for (const candidate of candidates) {
    const parsed = tryParseJson(candidate);
    if (parsed !== null) {
      return parsed;
    }
  }

  throw new Error("Failed to parse Google Maps payload: no JSON candidate could be decoded.");
}

function collectObjects(value: unknown, output: unknown[] = [], seen = new WeakSet<object>()): unknown[] {
  if (typeof value !== "object" || value === null) {
    return output;
  }

  if (seen.has(value)) {
    return output;
  }

  seen.add(value);
  output.push(value);

  if (Array.isArray(value)) {
    for (const entry of value) {
      collectObjects(entry, output, seen);
    }
    return output;
  }

  for (const entry of Object.values(value)) {
    collectObjects(entry, output, seen);
  }

  return output;
}

export function extractGoogleMapsPlacesFromPayload(payload: unknown): GoogleMapsPlace[] {
  const containers: unknown[][] = [];
  findPlaceContainers(payload, containers);

  return containers.map((container) => normalizePlaceContainer(container)).filter(
    (place): place is GoogleMapsPlace => place !== null,
  );
}

export function extractGoogleMapsPlaces(rawBody: string): GoogleMapsPlace[] {
  const candidates = extractJsonCandidates(rawBody);
  const byPlaceId = new Map<string, GoogleMapsPlace>();
  const coordPairs = [...rawBody.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)]
    .map((match) => ({
      lat: Number(match[1]),
      lng: Number(match[2]),
    }))
    .filter((pair) => Number.isFinite(pair.lat) && Number.isFinite(pair.lng));

  for (const candidate of candidates) {
    const parsed = tryParseJson(candidate);
    if (parsed === null) {
      continue;
    }

    const payloadRoots = collectObjects(parsed);
    for (const root of payloadRoots) {
      const places = extractGoogleMapsPlacesFromPayload(root);
      for (const place of places) {
        let normalized = place;
        if (coordPairs.length > 0 && Math.abs(place.lng) <= 5) {
          const pair = coordPairs.find((entry) => Math.abs(entry.lat - place.lat) < 0.0005);
          if (pair) {
            normalized = {
              ...place,
              lng: pair.lng,
            };
          }
        }

        byPlaceId.set(normalized.placeId, normalized);
      }
    }
  }

  return [...byPlaceId.values()];
}
