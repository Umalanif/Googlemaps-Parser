# Repository Guidelines

## Project Structure & Module Organization
- `src/` contains all TypeScript runtime code.
- Core modules: `index.ts` (CLI + crawler orchestration), `payload.ts` (Google Maps payload parsing), `place.ts` (schema/types), `grid.ts` (bbox grid URL generation).
- `prisma/schema.prisma` defines the SQLite data model (`Place`).
- `fixtures/` stores deterministic sample payloads used for smoke checks.
- `dist/` is build output from TypeScript compiler; do not edit manually.

## Build, Test, and Development Commands
- `npm run start -- --query="dental clinics" --bbox="-0.24,51.45,0.06,51.60" --gridSize=2` runs the scraper CLI locally.
- `npm run scrape -- ...` alias of `start` for scraping workflows.
- `npm run build` compiles `src/**/*.ts` into `dist/`.
- `npm run check` runs strict type-checking with no emit.
- `npx tsx src/payload-smoke.ts` executes the payload parser smoke test against `fixtures/google-maps-payload.sample.txt`.
- `npx prisma generate` regenerates Prisma client after schema updates.

## Coding Style & Naming Conventions
- Language: TypeScript (`strict` mode, `NodeNext`, ES2022 target).
- Indentation: 2 spaces; keep imports grouped (Node built-ins, third-party, local).
- Naming: `camelCase` for variables/functions, `PascalCase` for types/interfaces, `UPPER_SNAKE_CASE` for constants.
- Keep modules focused: parsing logic in `payload.ts`, persistence/crawling in `index.ts`.

## Testing Guidelines
- Current baseline is a smoke test (`src/payload-smoke.ts`) using Node `assert/strict`.
- Add fixture-driven tests for parser changes; keep fixtures in `fixtures/` and assertions deterministic.
- Before opening a PR, run `npm run check`, `npm run build`, and `npx tsx src/payload-smoke.ts`.

## Commit & Pull Request Guidelines
- Git history is not available in this workspace, so use Conventional Commit style by default (e.g., `feat: add bbox validation`, `fix: harden payload parsing`).
- Keep commits scoped to one concern (parser, crawler, schema, etc.).
- PRs should include: purpose, behavior changes, commands run for verification, and any schema/data impact.
- If CLI output or scrape behavior changes, include a short example invocation and resulting summary line.

## Security & Configuration Tips
- Keep secrets out of source; use `.env` for local configuration.
- Validate CLI arguments defensively; avoid logging raw sensitive payload data.
- Treat third-party response formats as unstable and preserve graceful failure paths.
