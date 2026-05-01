import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { extractGoogleMapsPlaces } from "./payload.js";

const FIXTURE_URL = new URL("../fixtures/google-maps-payload.sample.txt", import.meta.url);

async function main(): Promise<void> {
  const rawBody = await readFile(FIXTURE_URL, "utf8");
  const places = extractGoogleMapsPlaces(rawBody);

  assert.equal(places.length, 1, "Expected exactly one normalized place");

  const [place] = places;
  assert.ok(place, "Expected a parsed place");

  assert.equal(place.placeId, "ChIJ41gbb8sFdkgRLlm9Bbzg_Oo");
  assert.equal(place.name, "CONDOR DENT DENTISTAS LATINOS, ESPAÑOLES Y PORTUGUESES");
  assert.equal(place.category, "Dental clinic");
  assert.equal(place.address, "1, Holles House, London SW15 3NH, United Kingdom");
  assert.equal(place.lat, 51.4697026);
  assert.equal(place.lng, -0.1114797);
  assert.equal(place.rating, 4.8);
  assert.equal(place.reviewsCount, 324);
  assert.equal(place.website, "http://www.condordent.co.uk/");
  assert.equal(place.phone, "+44 7445 408884");

  console.log(`Parsed ${places.length} place(s) from the Google Maps payload sample.`);
}

void main();
