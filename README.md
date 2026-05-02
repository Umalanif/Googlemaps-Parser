# Google Maps Parser — grid-based Google Maps lead discovery and enrichment pipeline.

[Features](#features) · [Tech Stack](#tech-stack) · [Quick Start](#quick-start) · [Environment Variables](#environment-variables)

│ TypeScript crawler with Crawlee, Playwright, Prisma, SQLite, and email enrichment workflows.

## Features

- Generates search coverage from a bounding-box grid strategy.
- Intercepts Google Maps payloads and extracts normalized place records.
- Stores places and discovered emails in SQLite through Prisma.
- Supports a separate enrichment pass for collected businesses.
- Includes Docker packaging and GitHub Actions build verification.

## Tech Stack

```text
┌────────────┬──────────────────────────────────────────────┐
│ Layer      │ Technology                                   │
├────────────┼──────────────────────────────────────────────┤
│ Runtime    │ Node.js 20 / TypeScript                     │
├────────────┼──────────────────────────────────────────────┤
│ Crawling   │ Crawlee / PlaywrightCrawler                 │
├────────────┼──────────────────────────────────────────────┤
│ Geospatial │ @turf/turf                                   │
├────────────┼──────────────────────────────────────────────┤
│ Database   │ Prisma ORM / SQLite / better-sqlite3        │
├────────────┼──────────────────────────────────────────────┤
│ Validation │ Zod                                          │
├────────────┼──────────────────────────────────────────────┤
│ Infra      │ Docker / GitHub Actions                     │
└────────────┴──────────────────────────────────────────────┘
```

## Quick Start

```bash
git clone https://github.com/Umalanif/Googlemaps-Parser.git
cd Googlemaps-Parser
npm ci
export DATABASE_URL=file:./prisma/dev.db
npm run build
npm run scrape -- --query="dental clinics" --bbox="-0.24,51.45,0.06,51.60" --gridSize=2
npm run enrich
```

## Environment Variables

```text
┌────────────────────┬──────────────────────────────────────────────┬──────────┐
│ Variable           │ Description                                  │ Required │
├────────────────────┼──────────────────────────────────────────────┼──────────┤
│ DATABASE_URL       │ SQLite database path for Prisma              │ Yes      │
├────────────────────┼──────────────────────────────────────────────┼──────────┤
│ MAPS_NETWORK_DEBUG │ Enables response body previews in crawler log│ No       │
└────────────────────┴──────────────────────────────────────────────┴──────────┘
```

## Project Structure

```text
src/
  enricher.ts
  grid.ts
  index.ts
  payload-smoke.ts
  payload.ts
  place.ts
prisma/
  schema.prisma
fixtures/
  google-maps-payload.sample.txt
.github/workflows/
  docker-build.yml
```

## License

Not specified.
