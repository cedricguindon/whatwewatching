import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const WEB_ROOT = join(ROOT, "app");
const TMDB_API = "https://api.themoviedb.org/3";
const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_BODY_BYTES = 16_384;
const MAX_PARTICIPANTS = 8;
const MAX_PROVIDERS = 4;
const WATCH_MONETIZATION_TYPES = ["flatrate", "free", "ads"];
const providerCache = new Map();
const SUPPORTED_PROVIDERS = [
  { name: "Netflix", aliases: ["netflix"] },
  { name: "Amazon Prime Video", aliases: ["amazon prime video"] },
  { name: "Crave", aliases: ["crave"] },
  { name: "Pluto TV", aliases: ["pluto tv"] },
];

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function getTmdbKey() {
  const key = process.env.TMDB_API_KEY;
  if (!key) throw new HttpError(503, "The backend is missing its TMDB_API_KEY.");
  return key;
}

async function tmdbRequest(path, params = {}) {
  const url = new URL(`${TMDB_API}${path}`);
  url.search = new URLSearchParams({ api_key: getTmdbKey(), ...params });
  const response = await fetch(url);
  if (!response.ok) {
    throw new HttpError(502, `TMDB request failed (${response.status}). Check the TMDB API key and try again.`);
  }
  return response.json();
}

function validateRegion(value) {
  if (typeof value !== "string" || !/^[A-Z]{2}$/.test(value)) {
    throw new HttpError(400, "Choose a valid two-letter country/region code.");
  }
  return value;
}

export function filterSupportedProviders(providers) {
  const seen = new Set();
  return providers.flatMap((provider) => {
    const name = provider.provider_name?.trim().toLowerCase();
    const supported = SUPPORTED_PROVIDERS.find((service) => service.aliases.includes(name));
    if (!supported || seen.has(provider.provider_id)) return [];
    seen.add(provider.provider_id);
    return [{ ...provider, provider_name: supported.name }];
  });
}

export function validateProviderSelection(providerIds, supportedProviders) {
  const allowedIds = new Set(supportedProviders.map((provider) => provider.provider_id));
  if (providerIds.some((id) => !allowedIds.has(id))) {
    throw new HttpError(400, "Only Netflix, Amazon Prime Video, Crave, and Pluto TV are supported. Reload the service list and select again.");
  }
}

function validateRecommendationRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  const region = validateRegion(body.region);
  if (!Array.isArray(body.providerIds) || body.providerIds.length < 1 || body.providerIds.length > MAX_PROVIDERS) {
    throw new HttpError(400, `Select between 1 and ${MAX_PROVIDERS} streaming services.`);
  }
  const providerIds = [...new Set(body.providerIds)];
  if (providerIds.some((id) => !Number.isInteger(id) || id < 1)) {
    throw new HttpError(400, "Streaming service selection is invalid. Reload the service list and try again.");
  }
  if (!Array.isArray(body.participants) || body.participants.length < 1 || body.participants.length > MAX_PARTICIPANTS) {
    throw new HttpError(400, `Add between 1 and ${MAX_PARTICIPANTS} viewers.`);
  }
  const participants = body.participants.map((participant, index) => {
    if (!participant || typeof participant !== "object") {
      throw new HttpError(400, `Viewer ${index + 1} is invalid.`);
    }
    const name = typeof participant.name === "string" ? participant.name.trim().slice(0, 60) : "";
    const preferences = typeof participant.preferences === "string" ? participant.preferences.trim().slice(0, 500) : "";
    if (!name || !preferences) {
      throw new HttpError(400, `Enter a name and what each viewer would like to watch (viewer ${index + 1}).`);
    }
    return { name, preferences };
  });
  return { region, providerIds, participants };
}

async function getSupportedProviders(region) {
  const cached = providerCache.get(region);
  if (cached && cached.expiresAt > Date.now()) return cached.providers;
  const params = { watch_region: region, language: `en-${region}` };
  const [tvData, movieData] = await Promise.all([
    tmdbRequest("/watch/providers/tv", params),
    tmdbRequest("/watch/providers/movie", params),
  ]);
  const providers = filterSupportedProviders([...(tvData.results || []), ...(movieData.results || [])]);
  providerCache.set(region, { providers, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
  return providers;
}

function normalizeCandidate(item, mediaType) {
  const title = item.title || item.name;
  const releaseDate = item.release_date || item.first_air_date || "";
  if (!item.id || !title) return null;
  return {
    id: item.id,
    mediaType,
    title,
    overview: (item.overview || "").slice(0, 500),
    year: releaseDate.slice(0, 4),
    rating: Number.isFinite(item.vote_average) ? item.vote_average : 0,
    popularity: Number.isFinite(item.popularity) ? item.popularity : 0,
    posterPath: item.poster_path || null,
  };
}

export function parseModelPicks(text, candidates) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(502, "The recommendation model returned an unreadable response. Try again.");
  }
  if (!parsed || !Array.isArray(parsed.recommendations)) {
    throw new HttpError(502, "The recommendation model returned an unexpected response. Try again.");
  }
  const candidateKeys = new Set(candidates.map((candidate) => `${candidate.mediaType}:${candidate.id}`));
  const seen = new Set();
  return parsed.recommendations
    .filter((pick) => {
      if (!pick || !Number.isInteger(pick.id) || !["movie", "tv"].includes(pick.mediaType)) return false;
      const key = `${pick.mediaType}:${pick.id}`;
      if (!candidateKeys.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 6)
    .map((pick) => ({
      id: pick.id,
      mediaType: pick.mediaType,
      reason: typeof pick.reason === "string" ? pick.reason.slice(0, 500) : "",
    }));
}

export function formatGeminiError(status, responseBody, model) {
  let detail = "";
  try {
    const parsed = JSON.parse(responseBody);
    if (typeof parsed.error?.message === "string") detail = parsed.error.message.slice(0, 500);
  } catch {
    detail = "";
  }

  if (status === 404) {
    return `Gemini model "${model}" was not found or is unavailable to this API key. Set GEMINI_MODEL to a model available for generateContent (for example gemini-3.8-flash).${detail ? ` Google says: ${detail}` : ""}`;
  }
  if (status === 401 || status === 403) {
    return `Gemini rejected the API key or project (${status}). Check the key and confirm the Gemini API is enabled.${detail ? ` Google says: ${detail}` : ""}`;
  }
  if (status === 429) {
    return `Gemini rate or quota limit reached (429). Check the project's quota and free-tier availability.${detail ? ` Google says: ${detail}` : ""}`;
  }
  return `Gemini request failed (${status}).${detail ? ` Google says: ${detail}` : " Check the backend's Gemini API key, model, and API configuration."}`;
}

function rankWithoutModel(candidates) {
  return [...candidates]
    .sort((a, b) => (b.rating * 2 + Math.log1p(b.popularity)) - (a.rating * 2 + Math.log1p(a.popularity)))
    .slice(0, 6)
    .map((candidate) => ({
      id: candidate.id,
      mediaType: candidate.mediaType,
      reason: "Popular and well rated on TMDB. Add a Gemini API key to get picks tailored to everyone's requests.",
    }));
}

async function getModelPicks(candidates, participants) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { picks: rankWithoutModel(candidates), usedModel: false };

  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const response = await fetch(`${GEMINI_API}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{
        role: "user",
        parts: [{
          text: [
            "Recommend up to 6 movie or TV-show candidates for this group.",
            "Balance the viewers' preferences, and explain briefly why each title may work for the group.",
            "Only choose candidates from the supplied list. Never invent titles, streaming availability, or facts.",
            'Return only JSON in this shape: {"recommendations":[{"id":123,"mediaType":"movie","reason":"..."}]}.',
            `Viewers: ${JSON.stringify(participants)}`,
            `Candidates: ${JSON.stringify(candidates.map(({ id, mediaType, title, overview, year, rating }) => ({ id, mediaType, title, overview, year, rating })))}`,
          ].join("\n\n"),
        }],
      }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
    }),
  });
  if (!response.ok) {
    const responseBody = await response.text();
    throw new HttpError(502, formatGeminiError(response.status, responseBody, model));
  }
  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("");
  if (!text) throw new HttpError(502, "Gemini returned no recommendations. Try again.");
  return { picks: parseModelPicks(text, candidates), usedModel: true };
}

async function getAvailability(pick, region, providerIds) {
  const data = await tmdbRequest(`/${pick.mediaType}/${pick.id}/watch/providers`);
  const countryOffers = data.results?.[region] || {};
  const offers = WATCH_MONETIZATION_TYPES.flatMap((type) => countryOffers[type] || []);
  const seen = new Set();
  return offers
    .filter((provider) => {
      if (!providerIds.includes(provider.provider_id) || seen.has(provider.provider_id)) return false;
      seen.add(provider.provider_id);
      return true;
    })
    .map((provider) => ({
      id: provider.provider_id,
      name: provider.provider_name,
      logoPath: provider.logo_path || null,
    }));
}

async function readJsonBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Request body is too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(data));
}

async function handleApi(request, response, pathname) {
  if (request.method === "OPTIONS") {
    sendJson(response, 204, {});
    return;
  }
  if (request.method === "GET" && pathname === "/api/health") {
    sendJson(response, 200, { ok: true });
    return;
  }
  if (request.method === "GET" && pathname === "/api/config") {
    sendJson(response, 200, {
      region: process.env.DEFAULT_REGION || "CA",
      llmConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
    return;
  }
  if (request.method === "GET" && pathname === "/api/providers") {
    const region = validateRegion(new URL(request.url, "http://localhost").searchParams.get("region") || "");
    const providers = await getSupportedProviders(region);
    sendJson(response, 200, { providers });
    return;
  }
  if (request.method === "POST" && pathname === "/api/recommendations") {
    const input = validateRecommendationRequest(await readJsonBody(request));
    const supportedProviders = await getSupportedProviders(input.region);
    validateProviderSelection(input.providerIds, supportedProviders);
    const language = input.region === "CA" ? "en-CA" : `en-${input.region}`;
    const discoverParams = {
      language,
      watch_region: input.region,
      with_watch_providers: input.providerIds.join("|"),
      with_watch_monetization_types: WATCH_MONETIZATION_TYPES.join(","),
      sort_by: "popularity.desc",
      include_adult: "false",
      page: "1",
    };
    const [movies, shows] = await Promise.all([
      tmdbRequest("/discover/movie", discoverParams),
      tmdbRequest("/discover/tv", discoverParams),
    ]);
    const candidates = [
      ...(movies.results || []).map((item) => normalizeCandidate(item, "movie")),
      ...(shows.results || []).map((item) => normalizeCandidate(item, "tv")),
    ].filter(Boolean);
    if (candidates.length === 0) {
      sendJson(response, 200, { recommendations: [], usedModel: false, message: "No titles were found for those services. Try selecting more services." });
      return;
    }
    const { picks, usedModel } = await getModelPicks(candidates, input.participants);
    const byKey = new Map(candidates.map((candidate) => [`${candidate.mediaType}:${candidate.id}`, candidate]));
    const recommendations = await Promise.all(picks.map(async (pick) => {
      const candidate = byKey.get(`${pick.mediaType}:${pick.id}`);
      return {
        ...candidate,
        reason: pick.reason,
        availableOn: await getAvailability(pick, input.region, input.providerIds),
      };
    }));
    sendJson(response, 200, {
      recommendations,
      usedModel,
      message: recommendations.length ? "" : "No recommendations were returned. Try adjusting the viewers' requests.",
    });
    return;
  }
  sendJson(response, 404, { error: "API route not found." });
}

async function handleStatic(request, response, pathname) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { error: "Method not allowed." });
    return;
  }
  const relativePath = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  const filePath = normalize(join(WEB_ROOT, relativePath));
  if (!filePath.startsWith(`${WEB_ROOT}/`)) {
    sendJson(response, 403, { error: "Forbidden." });
    return;
  }
  try {
    const content = await readFile(filePath);
    response.writeHead(200, {
      "content-type": mimeTypes[extname(filePath)] || "application/octet-stream",
      "x-content-type-options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : content);
  } catch {
    sendJson(response, 404, { error: "File not found." });
  }
}

export function createAppServer() {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) {
        await handleApi(request, response, url.pathname);
      } else {
        await handleStatic(request, response, url.pathname);
      }
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 502;
      const message = error instanceof Error ? error.message : "Unexpected server error.";
      sendJson(response, status, { error: message });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = createAppServer();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "0.0.0.0";
  server.listen(port, host, () => {
    console.log(`What We Watching backend listening on http://${host}:${port}`);
  });
}
