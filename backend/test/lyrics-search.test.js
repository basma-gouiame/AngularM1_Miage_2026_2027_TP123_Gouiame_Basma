import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";
import {
  createLrclibClient,
  createRateLimiter,
  PROVIDER_MAX_CANDIDATES,
  PROVIDER_USER_AGENT,
  selectCandidates,
  toCandidate,
} from "../src/lyrics-provider.js";

/*
 * Recherche automatique de paroles (étape 5b). Le service LRCLIB est
 * SIMULÉ : une fausse fonction fetch renvoie de vrais objets Response.
 * Aucun appel réseau réel n'est fait dans ce fichier.
 */

const SYNCED = "[00:12.00]Refrain\n[00:20.50]Couplet";
const record = (overrides = {}) => ({
  id: 1,
  trackName: "Blues en Mi",
  artistName: "Alice Band",
  albumName: "Démo",
  duration: 182.4,
  instrumental: false,
  plainLyrics: "Refrain\nCouplet",
  syncedLyrics: SYNCED,
  ...overrides,
});

const json = (body, init = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });

/** Faux fetch : enregistre chaque appel et répond avec `handler(url)`. */
function fakeFetch(handler) {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url: new URL(url), options });
    return handler(new URL(url), options);
  };
  impl.calls = calls;
  return impl;
}

// ---------------------------------------------------------------- client : fonctions pures

test("toCandidate : paroles synchronisées passées dans notre parseur, champs limités", () => {
  const c = toCandidate(record());
  assert.deepEqual(c, {
    id: 1,
    trackName: "Blues en Mi",
    artistName: "Alice Band",
    albumName: "Démo",
    durationSec: 182,
    synced: true,
    lineCount: 2,
    text: "[00:12.00]Refrain\n[00:20.50]Couplet",
    offsetMs: 0,
  });
  assert.equal(toCandidate(record({ trackName: "x".repeat(500) })).trackName.length, 200);
});

test("toCandidate : repli sur le texte brut si le LRC est invalide ; rejets", () => {
  const plain = toCandidate(record({ syncedLyrics: "[00:01.00]a\nsans temps" }));
  assert.equal(plain.synced, false);
  assert.equal(plain.text, "Refrain\nCouplet");
  assert.equal(toCandidate(record({ instrumental: true })), null);
  assert.equal(toCandidate(record({ syncedLyrics: null, plainLyrics: "  " })), null);
  assert.equal(toCandidate(record({ syncedLyrics: "a".repeat(20_001), plainLyrics: null })), null);
  assert.equal(toCandidate(record({ syncedLyrics: "[00:01.00]a\u0000", plainLyrics: null })), null);
  assert.equal(toCandidate(null), null);
});

test("selectCandidates : synchronisées d'abord, ordre conservé, 5 au plus", () => {
  const records = [
    record({ id: 1, syncedLyrics: null }),
    record({ id: 2 }),
    record({ id: 3, instrumental: true }),
    ...Array.from({ length: 6 }, (_, i) => record({ id: 10 + i })),
  ];
  const ids = selectCandidates(records).map((c) => c.id);
  assert.equal(ids.length, PROVIDER_MAX_CANDIDATES);
  assert.deepEqual(ids, [2, 10, 11, 12, 13]);
});

test("createRateLimiter : 10 par minute et par utilisateur, puis la fenêtre glisse", () => {
  let t = 0;
  const limiter = createRateLimiter({ max: 2, windowMs: 1000, now: () => t });
  assert.equal(limiter.take("a"), true);
  assert.equal(limiter.take("a"), true);
  assert.equal(limiter.take("a"), false);
  assert.equal(limiter.take("b"), true); // autre utilisateur
  t = 1000;
  assert.equal(limiter.take("a"), true);
});

// ---------------------------------------------------------------- client : appels au faux service

test("client : URL et paramètres LRCLIB, User-Agent générique, rien d'autre envoyé", async () => {
  const fetch = fakeFetch(() => json([record()]));
  const client = createLrclibClient({ fetch });
  const result = await client.search({ trackName: "Blues & Mi?", artistName: "Alice Band" });

  assert.equal(result.artistIgnored, false);
  assert.equal(result.items.length, 1);
  const [{ url, options }] = fetch.calls;
  assert.equal(url.origin, "https://lrclib.net");
  assert.equal(url.pathname, "/api/search");
  assert.deepEqual(Object.fromEntries(url.searchParams), { track_name: "Blues & Mi?", artist_name: "Alice Band" });
  assert.equal(options.headers["User-Agent"], PROVIDER_USER_AGENT);
  assert.equal(PROVIDER_USER_AGENT, "GuitarPracticeCloud-TP/1.0");
  assert.equal(options.redirect, "error");
  assert.ok(options.signal instanceof AbortSignal);
});

test("client : rien avec l'artiste → UN seul nouvel essai sans l'artiste", async () => {
  const fetch = fakeFetch((url) => (url.searchParams.has("artist_name") ? json([]) : json([record()])));
  const result = await createLrclibClient({ fetch }).search({ trackName: "Blues", artistName: "Inconnu" });
  assert.equal(fetch.calls.length, 2);
  assert.equal(fetch.calls[1].url.searchParams.has("artist_name"), false);
  assert.equal(result.artistIgnored, true);
  assert.equal(result.items.length, 1);
});

test("client : toujours rien sans l'artiste → liste vide, pas de troisième essai", async () => {
  const fetch = fakeFetch(() => json([]));
  const result = await createLrclibClient({ fetch }).search({ trackName: "Blues", artistName: "X" });
  assert.equal(fetch.calls.length, 2);
  assert.deepEqual(result, { items: [], artistIgnored: true });
});

test("client : sans artiste saisi, un seul appel ; 404 du service = aucun résultat", async () => {
  const fetch = fakeFetch(() => json({ message: "Failed to find specified track" }, { status: 404 }));
  const result = await createLrclibClient({ fetch }).search({ trackName: "Blues" });
  assert.equal(fetch.calls.length, 1);
  assert.deepEqual(result, { items: [], artistIgnored: false });
});

test("client : des résultats seulement instrumentaux ou invalides comptent comme « rien » (nouvel essai)", async () => {
  const fetch = fakeFetch((url) =>
    url.searchParams.has("artist_name") ? json([record({ instrumental: true })]) : json([record({ id: 9 })]),
  );
  const result = await createLrclibClient({ fetch }).search({ trackName: "Blues", artistName: "A" });
  assert.equal(result.artistIgnored, true);
  assert.equal(result.items[0].id, 9);
});

test("client : délai dépassé → 504", async () => {
  // Le faux service ne répond jamais, sauf à l'annulation par le signal.
  const fetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  await assert.rejects(createLrclibClient({ fetch, timeoutMs: 30 }).search({ trackName: "x" }), {
    name: "LyricsProviderError",
    status: 504,
  });
});

test("client : erreurs du service traduites (injoignable, 429, 500, texte brut, JSON cassé, pas un tableau)", async () => {
  const cases = [
    [() => Promise.reject(new TypeError("fetch failed")), 502],
    [() => json({}, { status: 429, headers: { "retry-after": "30", "content-type": "application/json" } }), 503],
    [() => json({ message: "boom" }, { status: 500 }), 502],
    [() => new Response("Failed to deserialize query string", { status: 200, headers: { "content-type": "text/plain" } }), 502],
    [() => new Response("{pas du json", { status: 200, headers: { "content-type": "application/json" } }), 502],
    [() => json({ items: [] }), 502],
  ];
  for (const [handler, status] of cases) {
    await assert.rejects(createLrclibClient({ fetch: fakeFetch(handler) }).search({ trackName: "x" }), { status });
  }
});

test("client : réponse trop volumineuse refusée (Content-Length ou lecture)", async () => {
  const big = JSON.stringify([record({ plainLyrics: "x".repeat(2000) })]);
  const declared = fakeFetch(
    () => new Response(big, { headers: { "content-type": "application/json", "content-length": "5000000" } }),
  );
  await assert.rejects(createLrclibClient({ fetch: declared }).search({ trackName: "x" }), { status: 502 });

  const streamed = fakeFetch(() => new Response(big, { headers: { "content-type": "application/json" } }));
  await assert.rejects(createLrclibClient({ fetch: streamed, maxBytes: 500 }).search({ trackName: "x" }), {
    status: 502,
  });
});

// ---------------------------------------------------------------- route

let mongo, server, base;
let alice, bob, carol;
let provider; // faux client, remplacé selon le test
let counter = 0;

async function api(method, url, token) {
  const response = await fetch(base + url, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

async function user(name) {
  counter += 1;
  const response = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email: `search${counter}@example.com`, password: "motdepasse" }),
  });
  const body = await response.json();
  return { id: body.user.id, token: body.token };
}

const createTrack = async (owner, title, extra = {}) =>
  (
    await Track.create({
      ownerId: owner.id,
      title,
      originalName: "a.mp3",
      storedName: "x.mp3",
      mimeType: "audio/mpeg",
      size: 1,
      ...extra,
    })
  ).id;

const search = (who, id, query = "") => api("GET", `/api/tracks/${id}/lyrics/search${query}`, who?.token);

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const app = createApp({
    lyricsProvider: { search: (args) => provider(args) },
    lyricsSearchLimiter: createRateLimiter({ max: 3, windowMs: 60_000 }),
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await user("Alice");
  bob = await user("Bob");
  carol = await user("Carol");
});

test.after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

test("route : le propriétaire obtient les candidats ; titre en base et artiste nettoyé transmis", async () => {
  const id = await createTrack(alice, "Blues en Mi");
  const calls = [];
  provider = async (args) => {
    calls.push(args);
    return { items: [toCandidate(record())], artistIgnored: false };
  };

  const res = await search(alice, id, "?artist=%20Alice%20Band%20");
  assert.equal(res.status, 200);
  assert.deepEqual(calls, [{ trackName: "Blues en Mi", artistName: "Alice Band" }]);
  assert.equal(res.body.items[0].text, "[00:12.00]Refrain\n[00:20.50]Couplet");
  assert.deepEqual(res.body.query, { trackName: "Blues en Mi", artistName: "Alice Band" });
  assert.equal(res.body.artistIgnored, false);
  // Rien n'est enregistré par la recherche.
  assert.equal((await Track.findById(id).lean()).hasLyrics, false);
});

test("route : destinataire d'un partage, inconnu, piste publique d'autrui → 404 SANS appel au service", async () => {
  const shared = await createTrack(alice, "Partagée", { sharedWith: [bob.id] });
  const pub = await createTrack(alice, "Publique", { visibility: "public" });
  let called = 0;
  provider = async () => {
    called += 1;
    return { items: [], artistIgnored: false };
  };
  assert.equal((await search(bob, shared)).status, 404);
  assert.equal((await search(carol, shared)).status, 404);
  assert.equal((await search(carol, pub)).status, 404);
  assert.equal((await search(alice, new mongoose.Types.ObjectId().toString())).status, 404);
  assert.equal((await search(alice, "pas-un-id")).status, 404);
  assert.equal(called, 0);
});

test("route : artiste invalide → 400 ; sans JWT → 401", async () => {
  const id = await createTrack(alice, "Validation");
  provider = async () => ({ items: [], artistIgnored: false });
  assert.equal((await search(alice, id, `?artist=${"a".repeat(101)}`)).status, 400);
  assert.equal((await search(alice, id, "?artist=a&artist=b")).status, 400);
  assert.equal((await search(null, id)).status, 401);
});

test("route : erreurs du service renvoyées avec leur statut et un message français", async () => {
  const id = await createTrack(carol, "Panne");
  for (const status of [502, 503, 504]) {
    provider = async () => {
      const { LyricsProviderError } = await import("../src/lyrics-provider.js");
      throw new LyricsProviderError(status, "Le service de paroles ne répond pas");
    };
    const res = await search(carol, id);
    assert.equal(res.status, status);
    assert.equal(res.body.message, "Le service de paroles ne répond pas");
  }
});

test("route : limite par utilisateur → 429 avec Retry-After (les refus 404 ne comptent pas)", async () => {
  const dave = await user("Dave");
  const id = await createTrack(dave, "Limite");
  provider = async () => ({ items: [], artistIgnored: false });
  for (let i = 0; i < 3; i += 1) assert.equal((await search(dave, id)).status, 200);
  const limited = await search(dave, id);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  // Un autre utilisateur n'est pas concerné.
  const erin = await user("Erin");
  assert.equal((await search(erin, await createTrack(erin, "Autre"))).status, 200);
});

test("route + vrai client sur faux service : relance sans l'artiste, de bout en bout", async () => {
  const fetch = fakeFetch((url) => (url.searchParams.has("artist_name") ? json([]) : json([record({ id: 42 })])));
  const client = createLrclibClient({ fetch });
  provider = (args) => client.search(args);
  const id = await createTrack(alice, "Bout en bout");

  const res = await search(alice, id, "?artist=Personne");
  assert.equal(res.status, 200);
  assert.equal(res.body.artistIgnored, true);
  assert.equal(res.body.items[0].id, 42);
  assert.equal(fetch.calls.length, 2);
  assert.equal(fetch.calls[0].url.searchParams.get("track_name"), "Bout en bout");
});
