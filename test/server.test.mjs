import test from "node:test";
import assert from "node:assert/strict";
import {
  createAppServer,
  filterSupportedProviders,
  formatGeminiError,
  parseModelPicks,
  validateProviderSelection,
  validateRecommendationRequest,
} from "../server.mjs";

const candidates = [
  { id: 11, mediaType: "movie", title: "Movie" },
  { id: 11, mediaType: "tv", title: "Series" },
  { id: 12, mediaType: "movie", title: "Another movie" },
];

test("model picks are restricted to candidate IDs and media types", () => {
  const picks = parseModelPicks(JSON.stringify({
    recommendations: [
      { id: 11, mediaType: "movie", reason: "A match" },
      { id: 11, mediaType: "tv", reason: "Also a match" },
      { id: 999, mediaType: "movie", reason: "Not a candidate" },
      { id: 12, mediaType: "person", reason: "Invalid type" },
    ],
  }), candidates);
  assert.deepEqual(picks, [
    { id: 11, mediaType: "movie", reason: "A match" },
    { id: 11, mediaType: "tv", reason: "Also a match" },
  ]);
});

test("model picks are deduplicated and limited to six", () => {
  const moreCandidates = Array.from({ length: 8 }, (_, index) => ({
    id: index + 1,
    mediaType: "movie",
  }));
  const recommendations = [
    ...moreCandidates,
    moreCandidates[0],
  ].map(({ id, mediaType }) => ({ id, mediaType, reason: "Reason" }));
  const picks = parseModelPicks(JSON.stringify({ recommendations }), moreCandidates);
  assert.equal(picks.length, 6);
  assert.equal(new Set(picks.map((pick) => pick.id)).size, 6);
});

test("malformed model JSON is reported", () => {
  assert.throws(() => parseModelPicks("not JSON", candidates), /unreadable response/);
});

test("Gemini 404 explains how to select a supported model", () => {
  const message = formatGeminiError(
    404,
    JSON.stringify({ error: { message: "Model not found for generateContent." } }),
    "retired-model",
  );
  assert.match(message, /retired-model/);
  assert.match(message, /GEMINI_MODEL/);
  assert.match(message, /gemini-3\.8-flash/);
  assert.match(message, /Model not found for generateContent/);
});

test("Gemini quota errors include the provider's explanation", () => {
  const message = formatGeminiError(
    429,
    JSON.stringify({ error: { message: "Quota exceeded." } }),
    "gemini-3.8-flash",
  );
  assert.match(message, /quota limit reached/);
  assert.match(message, /Quota exceeded/);
});

test("provider list is limited to the requested services", () => {
  const providers = filterSupportedProviders([
    { provider_id: 8, provider_name: "Netflix" },
    { provider_id: 9, provider_name: "Amazon Prime Video" },
    { provider_id: 10, provider_name: "Amazon Video" },
    { provider_id: 11, provider_name: "Crave" },
    { provider_id: 12, provider_name: "Pluto TV" },
    { provider_id: 13, provider_name: "Disney Plus" },
  ]);
  assert.deepEqual(providers.map(({ provider_id, provider_name }) => [provider_id, provider_name]), [
    [8, "Netflix"],
    [9, "Amazon Prime Video"],
    [11, "Crave"],
    [12, "Pluto TV"],
  ]);
  assert.throws(() => validateProviderSelection([10], providers), /Only Netflix, Amazon Prime Video, Crave, and Pluto TV/);
  assert.throws(() => validateProviderSelection([13], providers), /Only Netflix, Amazon Prime Video, Crave, and Pluto TV/);
  assert.doesNotThrow(() => validateProviderSelection([8, 11, 12], providers));
});

test("recommendation request accepts anonymous suggestions and ignores blank entries", () => {
  const request = validateRecommendationRequest({
    region: "US",
    providerIds: [8],
    suggestions: ["  Cozy mystery  ", "", "Space adventure"],
  });
  assert.deepEqual(request, {
    region: "CA",
    providerIds: [8],
    suggestions: ["Cozy mystery", "Space adventure"],
  });
});

test("recommendation request requires at least one non-empty suggestion", () => {
  assert.throws(() => validateRecommendationRequest({
    region: "CA",
    providerIds: [8],
    suggestions: ["", "  "],
  }), /at least one suggestion/);
});

test("server serves the TV app and exposes health and Gemini configuration", async (context) => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const [pageResponse, healthResponse, configResponse] = await Promise.all([
    fetch(baseUrl),
    fetch(`${baseUrl}/api/health`),
    fetch(`${baseUrl}/api/config`),
  ]);
  assert.equal(pageResponse.status, 200);
  assert.match(await pageResponse.text(), /What are/);
  assert.equal(healthResponse.status, 200);
  assert.deepEqual(await healthResponse.json(), { ok: true });
  assert.equal(configResponse.status, 200);
  assert.deepEqual(await configResponse.json(), { region: "CA", llmConfigured: false });
});
