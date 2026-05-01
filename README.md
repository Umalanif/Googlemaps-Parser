# Google Maps B2B Parser

Production-style data pipeline for discovering and enriching business leads from Google Maps.

This project demonstrates end-to-end engineering for scraping workflows:
- Discovery pipeline (grid-based crawl by bounding box)
- Enrichment pipeline (details augmentation for collected places)
- Structured persistence with Prisma + SQLite
- Dockerized runtime with Playwright dependencies
- CI verification of container build via GitHub Actions

## Why this project matters

For portfolio/recruiter review, this repo highlights:
- Real-world crawler architecture instead of toy scripts
- Defensive parsing for unstable third-party payloads
- Separation of concerns between parsing, orchestration, and storage
- Reproducible execution in Docker
- Automated build validation in CI

## Tech stack

- Node.js 20+
- TypeScript (strict mode)
- Crawlee + PlaywrightCrawler
- Prisma ORM + SQLite
- Docker (Playwright-ready base image)
- GitHub Actions (Buildx + docker/build-push-action)

## Project structure

```text
src/
  index.ts          # CLI entry + crawl orchestration
  payload.ts        # Google Maps payload parsing
  place.ts          # Domain types/schema mapping
  grid.ts           # Bounding-box grid generation
  enricher.ts       # Enrichment flow
  payload-smoke.ts  # Fixture-driven smoke check
prisma/
  schema.prisma     # Place model
fixtures/
  google-maps-payload.sample.txt
.github/workflows/
  docker-build.yml  # CI: Docker image build verification
Dockerfile
```

## Local run (without Docker)

Install dependencies:

```bash
npm ci
```

Type check and build:

```bash
npm run check
npm run build
```

Run discovery scrape:

```bash
npm run scrape -- --query="dental clinics" --bbox="-0.24,51.45,0.06,51.60" --gridSize=2
```

Run enrichment:

```bash
npm run enrich
```

Run parser smoke test:

```bash
npx tsx src/payload-smoke.ts
```

## Docker usage

Build image:

```bash
docker build -t b2b-scraper:test .
```

Run discovery in container:

```bash
docker run --rm -v "${PWD}/storage:/usr/src/app/storage" b2b-scraper:test scrape --query="dentist" --bbox="-0.24,51.45,0.06,51.60" --gridSize=2
```

Run enrichment in container:

```bash
docker run --rm -v "${PWD}/storage:/usr/src/app/storage" b2b-scraper:test enrich
```

Notes:
- `storage` is mounted to persist crawl outputs between runs.
- Image uses Playwright-ready base (`apify/actor-node-playwright-chrome:20`).

## CI pipeline

Workflow: `.github/workflows/docker-build.yml`

Triggers:
- Push to `main`
- Pull request to `main`

What CI verifies:
- Repository checks out correctly
- Docker Buildx setup succeeds
- Docker image builds successfully (`b2b-scraper:test`) without pushing to registry

## Portfolio summary

This repository showcases how to design a maintainable scraping service:
- scalable collection strategy (grid scanning)
- data normalization and enrichment
- reproducible containerized delivery
- CI-backed reliability checks

If you want, I can also add a short "Results" section with example metrics/output format from a real run.