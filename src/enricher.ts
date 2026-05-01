import process from "node:process";

import { CheerioCrawler, RequestQueue } from "crawlee";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@prisma/client";

type RequestUserData = {
  depth: 0 | 1;
  placeId: string;
  rootUrl: string;
};

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const CONTACT_KEYWORDS = ["contact", "about", "team", "imprint"];
const BLOCKED_DOMAINS = new Set(["example.com", "sentry.io"]);
const BLOCKED_SUFFIXES = [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico"];

function createPrismaClient(): PrismaClient {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing. Set it in .env (for example, file:./dev.db).");
  }

  const adapter = new PrismaBetterSqlite3({ url: databaseUrl });
  return new PrismaClient({ adapter });
}

function normalizeEmailCandidate(rawEmail: string): string {
  return rawEmail.trim().toLowerCase().replace(/[),.;:!?]+$/g, "");
}

function isValidEmail(email: string): boolean {
  if (!email.includes("@")) {
    return false;
  }

  if (BLOCKED_SUFFIXES.some((suffix) => email.endsWith(suffix))) {
    return false;
  }

  const [, domain = ""] = email.split("@");
  if (!domain || BLOCKED_DOMAINS.has(domain)) {
    return false;
  }

  if (!domain.includes(".")) {
    return false;
  }

  return true;
}

function extractEmails(text: string): string[] {
  const matches = text.match(EMAIL_PATTERN) ?? [];
  const unique = new Set<string>();

  for (const match of matches) {
    const email = normalizeEmailCandidate(match);
    if (!isValidEmail(email)) {
      continue;
    }

    unique.add(email);
  }

  return [...unique];
}

function isKeywordLink(url: URL): boolean {
  const haystack = `${url.pathname}${url.search}`.toLowerCase();
  return CONTACT_KEYWORDS.some((keyword) => haystack.includes(keyword));
}

export async function runEmailEnricher(): Promise<void> {
  const prisma = createPrismaClient();
  const requestQueue = await RequestQueue.open("email-enricher");

  const places = await prisma.place.findMany({
    where: {
      website: {
        not: null,
      },
    },
    select: {
      placeId: true,
      website: true,
    },
  });

  let queuedWebsites = 0;
  for (const place of places) {
    if (!place.website) {
      continue;
    }

    try {
      const normalized = new URL(place.website);
      await requestQueue.addRequest({
        url: normalized.toString(),
        uniqueKey: `place:${place.placeId}:depth:0`,
        userData: {
          depth: 0,
          placeId: place.placeId,
          rootUrl: normalized.origin,
        } satisfies RequestUserData,
      });
      queuedWebsites += 1;
    } catch {
      // Invalid website URL in source data.
    }
  }

  let savedEmails = 0;

  const crawler = new CheerioCrawler({
    requestQueue,
    maxConcurrency: 10,
    async requestHandler({ request, $, enqueueLinks, log }) {
      const userData = request.userData as RequestUserData;
      const html = $.html();
      const emails = extractEmails(html);

      for (const address of emails) {
        await prisma.email.upsert({
          where: {
            address_placeId_sourceUrl: {
              address,
              placeId: userData.placeId,
              sourceUrl: request.loadedUrl ?? request.url,
            },
          },
          create: {
            address,
            placeId: userData.placeId,
            sourceUrl: request.loadedUrl ?? request.url,
          },
          update: {},
        });

        savedEmails += 1;
      }

      if (userData.depth === 0) {
        await enqueueLinks({
          selector: "a[href]",
          strategy: "same-domain",
          transformRequestFunction: (nextRequest) => {
            try {
              const candidateUrl = new URL(nextRequest.url);
              const rootUrl = new URL(userData.rootUrl);

              if (candidateUrl.hostname !== rootUrl.hostname) {
                return false;
              }

              if (!isKeywordLink(candidateUrl)) {
                return false;
              }

              return {
                ...nextRequest,
                uniqueKey: `place:${userData.placeId}:depth:1:${candidateUrl.toString()}`,
                userData: {
                  depth: 1,
                  placeId: userData.placeId,
                  rootUrl: userData.rootUrl,
                } satisfies RequestUserData,
              };
            } catch {
              return false;
            }
          },
        });
      }

      log.info(`Processed ${request.loadedUrl ?? request.url}. Found ${emails.length} valid email(s).`);
    },
    failedRequestHandler({ request, error, log }) {
      const message = error instanceof Error ? error.message : "unknown error";
      log.warning(`Failed to process ${request.url}: ${message}`);
    },
  });

  try {
    await crawler.run();
    console.log(`Email enrichment finished. Queued websites: ${queuedWebsites}. Saved email entries: ${savedEmails}.`);
  } finally {
    await prisma.$disconnect();
  }
}
