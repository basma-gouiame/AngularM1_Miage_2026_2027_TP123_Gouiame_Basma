import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";
import { Performance } from "../src/models/Performance.js";
import { canReadPerformance } from "../src/access.js";
import {
  baseMimeType,
  cleanupOrphanPerformanceFiles,
  matchesSignature,
  PERFORMANCES_DIR,
} from "../src/performance-storage.js";
import {
  parsePerformanceFields,
  parsePerformancePatch,
  PERFORMANCE_MAX_DURATION_MS,
} from "../src/validation/performance.js";
import { PERFORMANCE_MAX_BYTES } from "../src/routes/performances.js";

/*
 * Performances play-back (bloc B), sur une base MongoDB en mémoire.
 *   - Alice : propriétaire des pistes ;
 *   - Bob   : ami d'Alice, destinataire de partages ;
 *   - Carol : inconnue.
 * Règle : une performance n'est lisible que si sa PISTE est lisible ET que
 * l'on en est propriétaire ou qu'elle est publique. Tout refus = 404.
 */

const UPLOADS = path.resolve("data/uploads");
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from("fausse-video-webm")]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom-fausse-video")]);

let mongo, server, quotaServer, base, quotaBase;
let alice, bob, carol;
let counter = 0;
const createdAudio = [];

async function api(method, url, token, body, { root = base } = {}) {
  const response = await fetch(root + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!url.startsWith("/api/auth/")) {
    for (const forbidden of ["storedName", "@", "email"]) {
      assert.ok(!text.includes(forbidden), `${method} ${url} expose « ${forbidden} » : ${text.slice(0, 200)}`);
    }
  }
  let json = text;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* flux vidéo */
  }
  return { status: response.status, body: json, type: response.headers.get("content-type") };
}

async function user(name) {
  counter += 1;
  const { body } = await api("POST", "/api/auth/register", null, {
    name,
    email: `perf${counter}@example.com`,
    password: "motdepasse",
  });
  return { id: body.user.id, name, token: body.token };
}

async function makeFriends(a, b) {
  const sent = await api("POST", "/api/friends/requests", a.token, { userId: b.id });
  await api("POST", `/api/friends/requests/${sent.body.id}/accept`, b.token);
}

/** Piste avec un vrai fichier audio (la suppression d'une piste efface son fichier). */
async function createTrack(owner, title, extra = {}) {
  const storedName = `test-${crypto.randomUUID()}.mp3`;
  await fs.writeFile(path.join(UPLOADS, storedName), "audio");
  createdAudio.push(storedName);
  const track = await Track.create({
    ownerId: owner.id,
    title,
    originalName: `${title}.mp3`,
    storedName,
    mimeType: "audio/mpeg",
    size: 5,
    ...extra,
  });
  return track.id;
}

/** Envoi d'une vidéo ; `fields` complète ou remplace les champs par défaut. */
function send(who, trackId, { bytes = WEBM, type = "video/webm", fields = {}, root } = {}) {
  const form = new FormData();
  const values = { trackId, durationMs: "12345", ...fields };
  for (const [key, value] of Object.entries(values)) if (value !== undefined) form.append(key, value);
  if (bytes) form.append("video", new Blob([bytes], { type }), "prise.webm");
  return api("POST", "/api/performances", who?.token, form, { root });
}

const files = async () => (await fs.readdir(PERFORMANCES_DIR)).sort();
const getPerf = (who, id) => api("GET", `/api/performances/${id}`, who.token);
const media = (who, id) => api("GET", `/api/performances/${id}/media`, who.token);
const unknownId = () => new mongoose.Types.ObjectId().toString();

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = createApp().listen(0);
  quotaServer = createApp({ performanceQuotaBytes: 60 }).listen(0);
  await Promise.all([server, quotaServer].map((s) => new Promise((resolve) => s.once("listening", resolve))));
  base = `http://127.0.0.1:${server.address().port}`;
  quotaBase = `http://127.0.0.1:${quotaServer.address().port}`;
  alice = await user("Alice");
  bob = await user("Bob");
  carol = await user("Carol");
  await makeFriends(alice, bob);
});

test.after(async () => {
  server?.close();
  quotaServer?.close();
  const known = new Set((await Performance.find().select("+storedName").lean()).map((p) => p.storedName));
  await Promise.all([...known].map((name) => fs.rm(path.join(PERFORMANCES_DIR, name), { force: true })));
  await Promise.all(createdAudio.map((name) => fs.rm(path.join(UPLOADS, name), { force: true })));
  await mongoose.disconnect();
  await mongo?.stop();
});

// ---------------------------------------------------------------- fonctions pures

test("baseMimeType et matchesSignature : type de base, octets réels WebM / MP4", () => {
  assert.equal(baseMimeType("Video/WebM;codecs=vp9,opus"), "video/webm");
  assert.equal(matchesSignature(WEBM, "video/webm"), true);
  assert.equal(matchesSignature(MP4, "video/mp4"), true);
  assert.equal(matchesSignature(MP4, "video/webm"), false);
  assert.equal(matchesSignature(Buffer.from("<html>pas une video"), "video/mp4"), false);
  assert.equal(matchesSignature(Buffer.from([1, 2]), "video/webm"), false);
});

test("canReadPerformance : piste lisible ET (propriétaire ou publique)", () => {
  const track = { ownerId: "a", visibility: "private", sharedWith: ["b"] };
  assert.equal(canReadPerformance({ ownerId: "b", visibility: "private" }, track, "b"), true);
  assert.equal(canReadPerformance({ ownerId: "b", visibility: "private" }, track, "a"), false);
  assert.equal(canReadPerformance({ ownerId: "b", visibility: "public" }, track, "a"), true);
  // Publique, mais piste illisible pour c : refus.
  assert.equal(canReadPerformance({ ownerId: "b", visibility: "public" }, track, "c"), false);
  // Propriétaire de la performance, mais piste plus lisible (partage révoqué) : refus.
  assert.equal(canReadPerformance({ ownerId: "b", visibility: "private" }, { ...track, sharedWith: [] }, "b"), false);
  assert.equal(canReadPerformance(null, track, "a"), false);
  assert.equal(canReadPerformance({ ownerId: "a" }, null, "a"), false);
});

test("parsePerformanceFields / parsePerformancePatch", () => {
  const id = "507f1f77bcf86cd799439011";
  assert.deepEqual(parsePerformanceFields({ trackId: id, durationMs: "1000", title: "  Prise 1 " }).value, {
    trackId: id,
    title: "Prise 1",
    durationMs: 1000,
    visibility: "private",
  });
  assert.equal(parsePerformanceFields({ trackId: "x", durationMs: "1" }).status, 404);
  for (const durationMs of ["0", "abc", "1.5", String(PERFORMANCE_MAX_DURATION_MS + 1), undefined]) {
    assert.ok(parsePerformanceFields({ trackId: id, durationMs }).error, `durée ${durationMs}`);
  }
  assert.ok(parsePerformanceFields({ trackId: id, durationMs: "1", visibility: "friends" }).error);
  assert.ok(parsePerformanceFields({ trackId: id, durationMs: "1", title: "x".repeat(121) }).error);

  assert.deepEqual(parsePerformancePatch({ title: " Nouveau " }).value, { title: "Nouveau" });
  assert.ok(parsePerformancePatch({ ownerId: "x" }).error);
  assert.ok(parsePerformancePatch({ title: "  " }).error);
  assert.ok(parsePerformancePatch({ visibility: "friends" }).error);
  assert.ok(parsePerformancePatch({}).error);
});

// ---------------------------------------------------------------- envoi

test("POST : vidéo WebM sur ma piste → 201, privée par défaut, titre par défaut, fichier sur disque", async () => {
  const trackId = await createTrack(alice, "Blues en Mi");
  const before = await files();
  const { status, body } = await send(alice, trackId);
  assert.equal(status, 201);
  assert.equal(body.ownerId, alice.id);
  assert.equal(body.trackId, trackId);
  assert.equal(body.title, "Play-back — Blues en Mi");
  assert.equal(body.trackTitle, "Blues en Mi");
  assert.equal(body.visibility, "private");
  assert.equal(body.mimeType, "video/webm");
  assert.equal(body.size, WEBM.length);
  assert.equal(body.durationMs, 12345);
  assert.equal((await files()).length, before.length + 1);
});

test("POST : MP4 (Safari) accepté, titre et visibilité choisis", async () => {
  const trackId = await createTrack(alice, "Bossa", { visibility: "public" });
  const { status, body } = await send(carol, trackId, {
    bytes: MP4,
    type: "video/mp4",
    fields: { title: "Ma prise", visibility: "public" },
  });
  assert.equal(status, 201);
  assert.equal(body.title, "Ma prise");
  assert.equal(body.visibility, "public");
  assert.equal(body.mimeType, "video/mp4");
});

test("POST : sur une piste partagée avec moi → 201 ; piste privée d'autrui ou inconnue → 404 sans fichier", async () => {
  const shared = await createTrack(alice, "Partagée", { sharedWith: [bob.id] });
  assert.equal((await send(bob, shared)).status, 201);

  const before = await files();
  assert.equal((await send(carol, shared)).status, 404);
  assert.equal((await send(carol, unknownId())).status, 404);
  assert.equal((await send(carol, "pas-un-id")).status, 404);
  assert.equal((await send(carol, undefined)).status, 404);
  assert.deepEqual(await files(), before);
});

test("POST : refus de format, de contenu, de champs → 400 et aucun fichier ne reste", async () => {
  const trackId = await createTrack(alice, "Refus");
  const before = await files();
  const cases = [
    { type: "video/x-msvideo" }, // type déclaré refusé
    { type: "text/html", bytes: Buffer.from("<script>") },
    { bytes: Buffer.from("ce n'est pas une vidéo webm") }, // type déclaré webm, octets faux
    { bytes: WEBM, type: "video/mp4" }, // octets WebM déclarés MP4
    { fields: { durationMs: "0" } },
    { fields: { durationMs: String(PERFORMANCE_MAX_DURATION_MS + 1) } },
    { fields: { durationMs: "abc" } },
    { fields: { visibility: "friends" } },
    { fields: { title: "x".repeat(121) } },
    { bytes: null }, // pas de fichier
    // Multer (busboy) ne sait pas lire « ;codecs=vp9,opus » (virgule) et y voit
    // du text/plain : le client doit envoyer le type de base (video/webm).
    { type: "video/webm;codecs=vp9,opus" },
  ];
  for (const options of cases) {
    const res = await send(alice, trackId, options);
    assert.equal(res.status, 400, JSON.stringify({ ...options, bytes: undefined }));
  }
  assert.deepEqual(await files(), before);
});

test("POST : vidéo de plus de 50 Mo → 413, fichier partiel supprimé", async () => {
  const trackId = await createTrack(alice, "Trop gros");
  const before = await files();
  const big = Buffer.alloc(PERFORMANCE_MAX_BYTES + 1024);
  WEBM.copy(big);
  const res = await send(alice, trackId, { bytes: big });
  assert.equal(res.status, 413);
  assert.match(res.body.message, /50 Mo/);
  assert.deepEqual(await files(), before);
});

test("POST : quota par utilisateur dépassé → 413, fichier supprimé ; autre utilisateur non concerné", async () => {
  const dave = await user("Dave");
  const erin = await user("Erin");
  const trackId = await createTrack(dave, "Quota", { visibility: "public" });
  // Serveur de test avec un quota de 60 octets : une vidéo de test en fait ~21.
  assert.equal((await send(dave, trackId, { root: quotaBase })).status, 201);
  assert.equal((await send(dave, trackId, { root: quotaBase })).status, 201);
  const before = await files();
  const refused = await send(dave, trackId, { root: quotaBase });
  assert.equal(refused.status, 413);
  assert.match(refused.body.message, /Quota dépassé/);
  assert.deepEqual(await files(), before);
  assert.equal((await send(erin, trackId, { root: quotaBase })).status, 201);
});

test("POST sans JWT → 401 et rien n'est écrit", async () => {
  const trackId = await createTrack(alice, "Sans JWT");
  const before = await files();
  assert.equal((await send(null, trackId)).status, 401);
  assert.deepEqual(await files(), before);
});

// ---------------------------------------------------------------- matrice d'accès

test("accès : performance privée sur ma piste — moi 200, ami et inconnu 404 (métadonnées et vidéo)", async () => {
  const trackId = await createTrack(alice, "Matrice");
  const { body: perf } = await send(alice, trackId);

  const own = await media(alice, perf.id);
  assert.equal(own.status, 200);
  assert.match(own.type, /video\/webm/);
  assert.equal((await getPerf(alice, perf.id)).status, 200);
  for (const who of [bob, carol]) {
    assert.equal((await getPerf(who, perf.id)).status, 404);
    assert.equal((await media(who, perf.id)).status, 404);
  }
});

test("accès : performance d'un ami sur ma piste partagée — privée : invisible pour moi ; publique : visible", async () => {
  const trackId = await createTrack(alice, "Partagée 2", { sharedWith: [bob.id] });
  const { body: perf } = await send(bob, trackId);
  assert.equal((await media(bob, perf.id)).status, 200);
  assert.equal((await media(alice, perf.id)).status, 404); // propriétaire de la piste, pas de la vidéo
  assert.equal((await api("PATCH", `/api/performances/${perf.id}`, bob.token, { visibility: "public" })).status, 200);
  assert.equal((await media(alice, perf.id)).status, 200);
  assert.equal((await media(carol, perf.id)).status, 404); // publique, mais piste illisible pour Carol
});

test("accès : performance publique sur une piste publique → lisible par un inconnu", async () => {
  const trackId = await createTrack(alice, "Publique", { visibility: "public" });
  const { body: perf } = await send(alice, trackId, { fields: { visibility: "public" } });
  assert.equal((await media(carol, perf.id)).status, 200);
  // La piste redevient privée : la vidéo (qui contient sa musique) aussi.
  await api("PATCH", `/api/tracks/${trackId}`, alice.token, { visibility: "private" });
  assert.equal((await media(carol, perf.id)).status, 404);
  assert.equal((await getPerf(carol, perf.id)).status, 404);
});

test("accès après révocation du partage : 404 pour le propriétaire de la vidéo, absente de sa liste ; il peut la supprimer", async () => {
  const trackId = await createTrack(alice, "Révoquée", { sharedWith: [bob.id] });
  const { body: perf } = await send(bob, trackId);
  assert.equal((await api("DELETE", `/api/tracks/${trackId}/shares/${bob.id}`, alice.token)).status, 204);

  assert.equal((await getPerf(bob, perf.id)).status, 404);
  assert.equal((await media(bob, perf.id)).status, 404);
  assert.equal((await api("PATCH", `/api/performances/${perf.id}`, bob.token, { title: "x" })).status, 404);
  const list = await api("GET", "/api/performances?limit=20", bob.token);
  assert.ok(!list.body.items.some((p) => p.id === perf.id));
  assert.equal((await api("DELETE", `/api/performances/${perf.id}`, bob.token)).status, 204);
});

test("identifiant inconnu ou mal formé → 404 ; sans JWT → 401", async () => {
  for (const id of [unknownId(), "pas-un-id"]) {
    assert.equal((await getPerf(alice, id)).status, 404);
    assert.equal((await media(alice, id)).status, 404);
    assert.equal((await api("PATCH", `/api/performances/${id}`, alice.token, { title: "x" })).status, 404);
    assert.equal((await api("DELETE", `/api/performances/${id}`, alice.token)).status, 404);
  }
  assert.equal((await api("GET", "/api/performances")).status, 401);
  assert.equal((await api("GET", `/api/performances/${unknownId()}/media`)).status, 401);
});

// ---------------------------------------------------------------- PATCH / DELETE / liste

test("PATCH : le propriétaire renomme ; un autre → 404 (même publique) ; corps invalide → 400", async () => {
  const trackId = await createTrack(alice, "Renommage", { visibility: "public" });
  const { body: perf } = await send(alice, trackId, { fields: { visibility: "public" } });
  const ok = await api("PATCH", `/api/performances/${perf.id}`, alice.token, { title: "Prise finale" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.title, "Prise finale");
  assert.equal((await api("PATCH", `/api/performances/${perf.id}`, carol.token, { title: "piraté" })).status, 404);
  assert.equal((await api("PATCH", `/api/performances/${perf.id}`, alice.token, { ownerId: carol.id })).status, 400);
  assert.equal((await Performance.findById(perf.id)).title, "Prise finale");
});

test("DELETE : un autre → 404 ; le propriétaire → 204, fichier supprimé, vidéo 404", async () => {
  const trackId = await createTrack(alice, "Suppression", { visibility: "public" });
  const { body: perf } = await send(alice, trackId, { fields: { visibility: "public" } });
  const { storedName } = await Performance.findById(perf.id).select("+storedName").lean();

  assert.equal((await api("DELETE", `/api/performances/${perf.id}`, carol.token)).status, 404);
  assert.equal((await api("DELETE", `/api/performances/${perf.id}`, alice.token)).status, 204);
  assert.ok(!(await files()).includes(storedName));
  assert.equal((await media(alice, perf.id)).status, 404);
});

test("liste : seulement mes enregistrements, avec le titre de la piste, paginée", async () => {
  const frank = await user("Frank");
  const trackId = await createTrack(frank, "Liste");
  for (const title of ["Un", "Deux", "Trois"]) await send(frank, trackId, { fields: { title } });
  await send(alice, await createTrack(alice, "Autre"));

  const first = await api("GET", "/api/performances?limit=2&page=1", frank.token);
  assert.equal(first.status, 200);
  assert.equal(first.body.total, 3);
  assert.equal(first.body.pages, 2);
  assert.deepEqual(first.body.items.map((p) => p.title), ["Trois", "Deux"]);
  assert.equal(first.body.items[0].trackTitle, "Liste");
  const second = await api("GET", "/api/performances?limit=2&page=2", frank.token);
  assert.deepEqual(second.body.items.map((p) => p.title), ["Un"]);
  assert.ok(first.body.items.every((p) => p.ownerId === frank.id));
});

// ---------------------------------------------------------------- fichiers orphelins

test("supprimer une piste supprime les performances liées (de tous) et leurs fichiers", async () => {
  const trackId = await createTrack(alice, "Cascade", { sharedWith: [bob.id] });
  const { body: mine } = await send(alice, trackId);
  const { body: his } = await send(bob, trackId);
  const stored = (await Performance.find({ trackId }).select("+storedName").lean()).map((p) => p.storedName);
  assert.equal(stored.length, 2);

  assert.equal((await api("DELETE", `/api/tracks/${trackId}`, alice.token)).status, 204);
  assert.equal(await Performance.countDocuments({ _id: { $in: [mine.id, his.id] } }), 0);
  const left = await files();
  assert.ok(stored.every((name) => !left.includes(name)));
});

test("cleanupOrphanPerformanceFiles : supprime les fichiers sans document anciens, garde les récents et les connus", async () => {
  const trackId = await createTrack(alice, "Orphelins");
  const { body: kept } = await send(alice, trackId);
  const { storedName: keptName } = await Performance.findById(kept.id).select("+storedName").lean();

  const oldOrphan = `orphelin-${crypto.randomUUID()}.webm`;
  const recentOrphan = `en-cours-${crypto.randomUUID()}.webm`;
  await fs.writeFile(path.join(PERFORMANCES_DIR, oldOrphan), WEBM);
  await fs.writeFile(path.join(PERFORMANCES_DIR, recentOrphan), WEBM);
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000);
  await fs.utimes(path.join(PERFORMANCES_DIR, oldOrphan), twoHoursAgo, twoHoursAgo);
  await fs.utimes(path.join(PERFORMANCES_DIR, keptName), twoHoursAgo, twoHoursAgo);

  const removed = await cleanupOrphanPerformanceFiles();
  assert.equal(removed, 1);
  const left = await files();
  assert.ok(!left.includes(oldOrphan));
  assert.ok(left.includes(recentOrphan));
  assert.ok(left.includes(keptName));
  await fs.rm(path.join(PERFORMANCES_DIR, recentOrphan), { force: true });
});
