# MapsCodex Docker Guide

## Build the image

```bash
docker build -t b2b-scraper:test .
```

## Run scraper in Docker

```bash
docker run --rm -v "${PWD}/storage:/usr/src/app/storage" b2b-scraper:test scrape --query="dentist" --bbox="-0.24,51.45,0.06,51.60" --gridSize=2
```

## Run enrichment in Docker

```bash
docker run --rm -v "${PWD}/storage:/usr/src/app/storage" b2b-scraper:test enrich
```