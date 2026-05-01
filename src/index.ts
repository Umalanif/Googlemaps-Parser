import "dotenv/config";
import process from "node:process";

import { PlaywrightCrawler, RequestQueue } from "crawlee";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";

import { extractGoogleMapsPlaces } from "./payload.js";
import { type BoundingBox, generateGridCells } from "./grid.js";
import { runEmailEnricher } from "./enricher.js";

interface CliOptions {
  query: string;
  bbox: BoundingBox;
  gridSizeKm: number;
  zoom: number;
  maxRequests: number | null;
  dryRun: boolean;
}

const DEFAULT_ZOOM = 14;

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};

  for (const rawArg of argv) {
    if (!rawArg.startsWith("--")) {
      continue;
    }

    const [key, ...valueParts] = rawArg.slice(2).split("=");
    const value = valueParts.join("=");

    if (!key || value.length === 0) {
      continue;
    }

    args[key] = value;
  }

  return args;
}

function parseFiniteNumber(rawValue: string, label: string): number {
  const value = Number(rawValue);
  if (!Number.isFinite(value)) {
    throw new Error(`Expected ${label} to be a finite number, received "${rawValue}".`);
  }

  return value;
}

function parseBoolean(rawValue: string, label: string): boolean {
  if (rawValue === "true") {
    return true;
  }

  if (rawValue === "false") {
    return false;
  }

  throw new Error(`Expected ${label} to be "true" or "false", received "${rawValue}".`);
}

function parseBoundingBox(rawValue: string): BoundingBox {
  const parts = rawValue.split(",").map((part) => part.trim());
  if (parts.length !== 4) {
    throw new Error('Expected --bbox in format "minLng,minLat,maxLng,maxLat".');
  }

  const [minLng, minLat, maxLng, maxLat] = parts.map((part) => parseFiniteNumber(part, "bbox"));
  return [minLng, minLat, maxLng, maxLat];
}

function parseCliOptions(argv: string[]): CliOptions {
  const args = parseArgs(argv);
  const query = args.query?.trim();
  const bboxArg = args.bbox?.trim();
  const gridSizeArg = args.gridSize?.trim();

  if (!query) {
    throw new Error('Missing required argument --query, e.g. --query="dental clinics".');
  }

  if (!bboxArg) {
    throw new Error('Missing required argument --bbox, e.g. --bbox="-0.24,51.45,0.06,51.60".');
  }

  if (!gridSizeArg) {
    throw new Error("Missing required argument --gridSize, e.g. --gridSize=2.");
  }

  const zoom = args.zoom ? parseFiniteNumber(args.zoom, "zoom") : DEFAULT_ZOOM;
  const maxRequests = args.maxRequests ? parseFiniteNumber(args.maxRequests, "maxRequests") : null;
  const dryRun = args.dryRun ? parseBoolean(args.dryRun, "dryRun") : false;

  return {
    query,
    bbox: parseBoundingBox(bboxArg),
    gridSizeKm: parseFiniteNumber(gridSizeArg, "gridSize"),
    zoom,
    maxRequests,
    dryRun,
  };
}

function printUsage(): void {
  console.log(
    [
      "Usage:",
      'npm run scrape -- --query="dental clinics" --bbox="-0.24,51.45,0.06,51.60" --gridSize=2 [--zoom=14] [--maxRequests=20] [--dryRun=true]',
      "npm run enrich",
    ].join("\n"),
  );
}

async function runCrawler(urls: string[], maxRequests: number | null): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing. Set it in .env (for example, file:./dev.db).");
  }

  const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
  const prisma = new PrismaClient({ adapter });
  const requestQueue = await RequestQueue.open();

  for (const url of urls) {
    await requestQueue.addRequest({ url });
  }

  const uniquePlaceIds = new Set<string>();
  let interceptedPayloads = 0;
  let upsertedPlaces = 0;
  const networkDebug = process.env.MAPS_NETWORK_DEBUG === "true";

  const looksLikeGoogleMapsDataResponse = (url: string, contentType: string): boolean => {
    const lowerUrl = url.toLowerCase();
    const lowerType = contentType.toLowerCase();

    if (!lowerUrl.includes("google.")) {
      return false;
    }

    if (lowerUrl.includes("batchexecute") || lowerUrl.includes("/search")) {
      return true;
    }

    return (
      lowerUrl.includes("/maps/preview/") ||
      lowerUrl.includes("/maps/api/") ||
      lowerType.includes("json") ||
      lowerType.includes("javascript") ||
      lowerType.includes("protobuf") ||
      lowerType.includes("octet-stream")
    );
  };

  const crawler = new PlaywrightCrawler({
    requestQueue,
    maxConcurrency: 1,
    maxRequestsPerCrawl: maxRequests ?? undefined,
    async requestHandler({ page, request, log }) {
      const placesForRequest = new Set<string>();
      const acceptConsentIfShown = async (): Promise<void> => {
        if (!page.url().includes("consent.google.com")) {
          return;
        }

        const acceptSelectors = [
          'button:has-text("Accept all")',
          'button:has-text("I agree")',
          'button:has-text("Alle akzeptieren")',
          'button:has-text("Tout accepter")',
          'input[type="submit"][value*="Accept"]',
          'input[type="submit"][value*="Agree"]',
          'input[type="submit"][value*="akzeptieren"]',
        ];

        for (const selector of acceptSelectors) {
          const locator = page.locator(selector).first();
          if ((await locator.count()) === 0) {
            continue;
          }

          try {
            await locator.click({ timeout: 3000 });
            await page.waitForLoadState("domcontentloaded", { timeout: 8000 });
            return;
          } catch {
            // Try next selector.
          }
        }
      };

      page.on("response", async (response) => {
        const responseUrl = response.url();
        const contentType = response.headers()["content-type"] ?? "";
        if (!looksLikeGoogleMapsDataResponse(responseUrl, contentType)) {
          return;
        }

        try {
          const body = await response.text();
          if (networkDebug) {
            const preview = body.slice(0, 200).replace(/\s+/g, " ");
            log.info(`Network debug: ${responseUrl} | content-type=${contentType} | body-preview=${preview}`);
          }

          const places = extractGoogleMapsPlaces(body);

          if (places.length === 0) {
            return;
          }

          interceptedPayloads += 1;

          for (const place of places) {
            await prisma.place.upsert({
              where: { placeId: place.placeId },
              create: place,
              update: place,
            });
            upsertedPlaces += 1;
            placesForRequest.add(place.placeId);
            uniquePlaceIds.add(place.placeId);
          }
        } catch {
          // Non-JSON or incompatible responses are expected and ignored.
        }
      });

      await page.context().addCookies([
        {
          name: "CONSENT",
          value: "YES+cb.20210328-17-p0.en+FX+667",
          domain: ".google.com",
          path: "/",
        },
      ]);

      await page.goto(request.url, { waitUntil: "domcontentloaded" });
      await acceptConsentIfShown();
      if (page.url().includes("consent.google.com")) {
        await page.goto(request.url, { waitUntil: "domcontentloaded" });
      }

      await page.waitForTimeout(5000);
      log.info(
        `Processed ${request.url}; extracted ${placesForRequest.size} unique place id(s) from intercepted payload(s).`,
      );
    },
  });

  try {
    await crawler.run();

    console.log(
      `Crawler finished. Intercepted payloads: ${interceptedPayloads}. Unique place ids extracted: ${uniquePlaceIds.size}. Upsert operations: ${upsertedPlaces}.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

async function runScrape(argv: string[]): Promise<void> {
  const options = parseCliOptions(argv);
  const cells = generateGridCells({
    bbox: options.bbox,
    cellSizeKm: options.gridSizeKm,
    query: options.query,
    zoom: options.zoom,
  });

  const urls = cells.map((cell) => cell.url);
  console.log(`Generated ${urls.length} grid URL(s).`);

  if (options.dryRun) {
    for (const [index, url] of urls.slice(0, 5).entries()) {
      console.log(`${index + 1}. ${url}`);
    }

    console.log("Dry run mode enabled; crawler start was skipped.");
    return;
  }

  await runCrawler(urls, options.maxRequests);
}

async function main(): Promise<void> {
  try {
    const argv = process.argv.slice(2);
    const command = argv[0];

    if (command === "enrich") {
      await runEmailEnricher();
      return;
    }

    const scrapeArgs = command === "scrape" ? argv.slice(1) : argv;
    await runScrape(scrapeArgs);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(`CLI orchestration failed: ${message}`);
    printUsage();
    process.exitCode = 1;
  }
}

void main();
