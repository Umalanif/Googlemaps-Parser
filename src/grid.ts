import { bbox as turfBBox, center, squareGrid } from "@turf/turf";

export type BoundingBox = readonly [number, number, number, number];

export interface GridCenter {
  lat: number;
  lng: number;
}

export interface GridCell {
  bbox: BoundingBox;
  center: GridCenter;
  zoom: number;
  url: string;
}

export interface GridUrlOptions {
  bbox: BoundingBox;
  cellSizeKm: number;
  query: string;
  zoom?: number;
}

const DEFAULT_ZOOM = 14;

function assertValidBoundingBox(bbox: BoundingBox): void {
  const [minLng, minLat, maxLng, maxLat] = bbox;

  if (
    !Number.isFinite(minLng) ||
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLng) ||
    !Number.isFinite(maxLat)
  ) {
    throw new Error("Bounding box coordinates must be finite numbers.");
  }

  if (minLng >= maxLng || minLat >= maxLat) {
    throw new Error("Bounding box must be ordered as [minLng, minLat, maxLng, maxLat].");
  }
}

function assertValidCellSize(cellSizeKm: number): void {
  if (!Number.isFinite(cellSizeKm) || cellSizeKm <= 0) {
    throw new Error("Cell size must be a positive finite number of kilometers.");
  }
}

function encodeGoogleMapsQuery(query: string): string {
  return encodeURIComponent(query.trim()).replace(/%20/g, "+");
}

export function buildGoogleMapsSearchUrl(
  query: string,
  centerPoint: GridCenter,
  zoom = DEFAULT_ZOOM,
): string {
  const encodedQuery = encodeGoogleMapsQuery(query);

  return `https://www.google.com/maps/search/${encodedQuery}/@${centerPoint.lat},${centerPoint.lng},${zoom}z?hl=en&gl=gb`;
}

export function generateGridCells(options: GridUrlOptions): GridCell[] {
  const { bbox, cellSizeKm, query, zoom = DEFAULT_ZOOM } = options;

  assertValidBoundingBox(bbox);
  assertValidCellSize(cellSizeKm);

  const grid = squareGrid([...bbox] as [number, number, number, number], cellSizeKm, {
    units: "kilometers",
  });

  return grid.features.map((feature) => {
    const cellBBox = turfBBox(feature) as BoundingBox;
    const [lng, lat] = center(feature).geometry.coordinates;
    const centerPoint: GridCenter = { lat, lng };

    return {
      bbox: cellBBox,
      center: centerPoint,
      zoom,
      url: buildGoogleMapsSearchUrl(query, centerPoint, zoom),
    };
  });
}

export function generateGridUrls(options: GridUrlOptions): string[] {
  return generateGridCells(options).map((cell) => cell.url);
}
