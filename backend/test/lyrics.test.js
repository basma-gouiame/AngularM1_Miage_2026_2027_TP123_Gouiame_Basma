import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";

/*
 * Paroles LRC (étape 5), sur une base MongoDB en mémoire.
 *   - Alice : propriétaire ;
 *   - Bob   : ami d'Alice (destinataire de partages) ;
 *   - Carol : inconnue.
 * Règle vérifiée : les paroles ne sont JAMAIS plus visibles que la piste.
 */

let mongo, server, base;
let counter = 0;
let alice, bob, carol;

async function api(method, url, token, body, raw = false) {
  const response = await fetch(base + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await response.text();
  if (!url.startsWith("/api/auth/")) {
    for (const forbidden of ["@", "email", "storedName", "rightsConfirmedAt", "sharedWith"]) {
      assert.ok(!text.includes(forbidden), `${method} ${url} expose « ${forbidden} » : ${text}`);
    }
  }
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function user(name) {
  counter += 1;
  const { status, body } = await api("POST", "/api/auth/register", null, {
    name,
    email: `lyrics${counter}@example.com`,
    password: "motdepasse",
  });
  assert.equal(status, 201);
  return { id: body.user.id, name, token: body.token };
}

async function makeFriends(a, b) {
  const sent = await api("POST", "/api/friends/requests", a.token, { userId: b.id });
  await api("POST", `/api/friends/requests/${sent.body.id}/accept`, b.token);
}

/** Piste sans fichier réel : les paroles ne touchent pas au disque. */
async function createTrack(owner, title, { visibility, sharedWith } = {}) {
  const track = await Track.create({
    ownerId: owner.id,
    title,
    originalName: `${title}.mp3`,
    storedName: "inexistant.mp3",
    mimeType: "audio/mpeg",
    size: 1,
    ...(visibility ? { visibility } : {}),
    ...(sharedWith ? { sharedWith: sharedWith.map((u) => u.id) } : {}),
  });
  return track.id;
}

const LRC = "[ti:Blues]\n[00:12.00][00:40.00]Refrain\n[00:20.50]Couplet";
const body = (overrides = {}) => ({ text: LRC, source: "Écrites par moi", rightsConfirmed: true, ...overrides });
const getLyrics = (who, id) => api("GET", `/api/tracks/${id}/lyrics`, who.token);
const putLyrics = (who, id, payload = body()) => api("PUT", `/api/tracks/${id}/lyrics`, who.token, payload);
const deleteLyrics = (who, id) => api("DELETE", `/api/tracks/${id}/lyrics`, who.token);
const unknownId = () => new mongoose.Types.ObjectId().toString();

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await user("Alice");
  bob = await user("Bob");
  carol = await user("Carol");
  await makeFriends(alice, bob);
});

test.after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

// ---------------------------------------------------------------- PUT / GET

test("PUT : le propriétaire enregistre des paroles synchronisées, triées, avec source et décalage", async () => {
  const id = await createTrack(alice, "Blues");
  const { status, body: lyrics } = await putLyrics(alice, id, body({ offsetMs: 150 }));
  assert.equal(status, 200);
  assert.deepEqual(lyrics.lines, [
    { timeMs: 12000, text: "Refrain" },
    { timeMs: 20500, text: "Couplet" },
    { timeMs: 40000, text: "Refrain" },
  ]);
  assert.equal(lyrics.synced, true);
  assert.equal(lyrics.offsetMs, 150);
  assert.equal(lyrics.source, "Écrites par moi");
  assert.ok(lyrics.updatedAt);

  const read = await getLyrics(alice, id);
  assert.equal(read.status, 200);
  assert.deepEqual(read.body.track, { id, title: "Blues", ownerId: alice.id, ownerName: "Alice" });
  assert.deepEqual(read.body.lyrics.lines, lyrics.lines);

  // La date de confirmation des droits est bien conservée en base.
  const stored = await Track.findById(id).select("+lyrics").lean();
  assert.ok(stored.lyrics.rightsConfirmedAt instanceof Date);
  assert.equal(stored.hasLyrics, true);
});

test("PUT : texte brut sans horodatage accepté (synced = false) ; PUT remplace", async () => {
  const id = await createTrack(alice, "Brut");
  await putLyrics(alice, id);
  const { status, body: lyrics } = await putLyrics(alice, id, body({ text: "Ligne un\nLigne deux" }));
  assert.equal(status, 200);
  assert.equal(lyrics.synced, false);
  assert.deepEqual(lyrics.lines, [
    { timeMs: null, text: "Ligne un" },
    { timeMs: null, text: "Ligne deux" },
  ]);
});

test("GET : piste sans paroles → 200 avec lyrics = null", async () => {
  const id = await createTrack(alice, "Sans paroles");
  const { status, body: res } = await getLyrics(alice, id);
  assert.equal(status, 200);
  assert.equal(res.lyrics, null);
  assert.equal(res.track.title, "Sans paroles");
});

test("PUT : sans la case « droits » → 400 et rien n'est enregistré", async () => {
  const id = await createTrack(alice, "Droits");
  for (const rights of [undefined, false, "true"]) {
    const res = await putLyrics(alice, id, body({ rightsConfirmed: rights }));
    assert.equal(res.status, 400);
    assert.match(res.body.message, /droit/);
  }
  assert.equal((await getLyrics(alice, id)).body.lyrics, null);
});

test("PUT : erreurs de format renvoyées ligne par ligne (400)", async () => {
  const id = await createTrack(alice, "Erreurs");
  const res = await putLyrics(alice, id, body({ text: "[00:01.00]ok\nsans temps\n[00:99.00]faux" }));
  assert.equal(res.status, 400);
  assert.equal(res.body.message, "Paroles invalides");
  assert.deepEqual(res.body.errors.map((e) => e.line), [2, 3]);
  assert.equal((await getLyrics(alice, id)).body.lyrics, null);
});

test("PUT : limites (texte trop long, ligne trop longue, trop de lignes, décalage, champ inconnu)", async () => {
  const id = await createTrack(alice, "Limites");
  const cases = [
    body({ text: "a".repeat(20_001) }),
    body({ text: "x".repeat(201) }),
    body({ text: Array.from({ length: 501 }, (_, i) => `l${i}`).join("\n") }),
    body({ offsetMs: 10_001 }),
    body({ offsetMs: "100" }),
    body({ hasLyrics: false }),
    body({ text: "" }),
  ];
  for (const payload of cases) assert.equal((await putLyrics(alice, id, payload)).status, 400);
});

test("corps JSON au-delà de 100 ko → 413 en JSON", async () => {
  const id = await createTrack(alice, "Énorme");
  const huge = JSON.stringify(body({ text: "é".repeat(120_000) }));
  const res = await api("PUT", `/api/tracks/${id}/lyrics`, alice.token, huge, true);
  assert.equal(res.status, 413);
  assert.equal(res.body.message, "Requête trop volumineuse");
});

test("le texte n'est pas transformé : du HTML reste du texte", async () => {
  const id = await createTrack(alice, "HTML");
  const res = await putLyrics(alice, id, body({ text: "<script>alert(1)</script>" }));
  assert.equal(res.body.lines[0].text, "<script>alert(1)</script>");
});

// ---------------------------------------------------------------- droits de lecture

test("lecture : mêmes droits que la piste (propriétaire, partagée, inconnu, publique)", async () => {
  const privateId = await createTrack(alice, "Privée");
  const sharedId = await createTrack(alice, "Partagée", { sharedWith: [bob] });
  const publicId = await createTrack(alice, "Publique", { visibility: "public" });
  for (const id of [privateId, sharedId, publicId]) await putLyrics(alice, id);

  assert.equal((await getLyrics(alice, privateId)).status, 200);
  // Ami SANS partage sur cette piste, et inconnue : 404
  assert.equal((await getLyrics(bob, privateId)).status, 404);
  assert.equal((await getLyrics(carol, privateId)).status, 404);
  // Ami avec partage : 200
  const shared = await getLyrics(bob, sharedId);
  assert.equal(shared.status, 200);
  assert.equal(shared.body.lyrics.lines.length, 3);
  assert.equal((await getLyrics(carol, sharedId)).status, 404);
  // Publique : tout utilisateur connecté
  assert.equal((await getLyrics(carol, publicId)).status, 200);
});

test("après révocation ou retour en privé, les paroles redeviennent invisibles (404)", async () => {
  const id = await createTrack(alice, "Révocation", { sharedWith: [bob] });
  await putLyrics(alice, id);
  assert.equal((await getLyrics(bob, id)).status, 200);
  assert.equal((await api("DELETE", `/api/tracks/${id}/shares/${bob.id}`, alice.token)).status, 204);
  assert.equal((await getLyrics(bob, id)).status, 404);

  await api("PATCH", `/api/tracks/${id}`, alice.token, { visibility: "public" });
  assert.equal((await getLyrics(carol, id)).status, 200);
  await api("PATCH", `/api/tracks/${id}`, alice.token, { visibility: "private" });
  assert.equal((await getLyrics(carol, id)).status, 404);
});

test("GET : piste inconnue, id mal formé → 404 ; sans JWT → 401", async () => {
  assert.equal((await getLyrics(alice, unknownId())).status, 404);
  assert.equal((await getLyrics(alice, "pas-un-id")).status, 404);
  assert.equal((await api("GET", `/api/tracks/${unknownId()}/lyrics`)).status, 401);
  assert.equal((await api("PUT", `/api/tracks/${unknownId()}/lyrics`, null, body())).status, 401);
  assert.equal((await api("DELETE", `/api/tracks/${unknownId()}/lyrics`)).status, 401);
});

// ---------------------------------------------------------------- écriture réservée au propriétaire

test("PUT / DELETE : un destinataire, un inconnu ou une piste publique d'autrui → 404, paroles intactes", async () => {
  const sharedId = await createTrack(alice, "Intouchable", { sharedWith: [bob] });
  const publicId = await createTrack(alice, "Publique intouchable", { visibility: "public" });
  for (const id of [sharedId, publicId]) await putLyrics(alice, id);

  for (const [who, id] of [[bob, sharedId], [carol, publicId], [bob, publicId]]) {
    assert.equal((await putLyrics(who, id, body({ text: "piraté" }))).status, 404);
    // Même avec un corps invalide, l'appartenance est vérifiée d'abord : 404, pas 400.
    assert.equal((await putLyrics(who, id, { rightsConfirmed: false })).status, 404);
    assert.equal((await deleteLyrics(who, id)).status, 404);
  }
  assert.equal((await getLyrics(alice, sharedId)).body.lyrics.lines[0].text, "Refrain");
  assert.equal((await getLyrics(alice, publicId)).body.lyrics.lines[0].text, "Refrain");
});

test("DELETE : le propriétaire supprime (204), puis 404 ; hasLyrics repasse à false", async () => {
  const id = await createTrack(alice, "À supprimer");
  await putLyrics(alice, id);
  assert.equal((await deleteLyrics(alice, id)).status, 204);
  assert.equal((await getLyrics(alice, id)).body.lyrics, null);
  assert.equal((await Track.findById(id).lean()).hasLyrics, false);
  assert.equal((await deleteLyrics(alice, id)).status, 404);
  assert.equal((await deleteLyrics(alice, "pas-un-id")).status, 404);
});

// ---------------------------------------------------------------- listes et filtre

test("listes : hasLyrics présent, paroles jamais incluses", async () => {
  const id = await createTrack(alice, "Liste paroles");
  await putLyrics(alice, id);
  const list = await api("GET", "/api/tracks?limit=50", alice.token);
  const item = list.body.items.find((t) => t.id === id);
  assert.equal(item.hasLyrics, true);
  assert.ok(!("lyrics" in item));
  assert.ok(!JSON.stringify(list.body).includes("Refrain"));

  const recent = await api("GET", "/api/tracks/recent?limit=20", alice.token);
  assert.equal(recent.body.items.find((t) => t.id === id).hasLyrics, true);
  assert.ok(!JSON.stringify(recent.body).includes("Refrain"));

  const patched = await api("PATCH", `/api/tracks/${id}`, alice.token, { title: "Renommée" });
  assert.equal(patched.body.hasLyrics, true);
  assert.ok(!("lyrics" in patched.body));
});

test("filtre hasLyrics=true : seulement les pistes avec paroles, toujours dans la règle d'accès", async () => {
  const withLyrics = await createTrack(carol, "Carol chante", { visibility: "public" });
  const without = await createTrack(carol, "Carol muette", { visibility: "public" });
  const hidden = await createTrack(carol, "Carol cachée");
  for (const id of [withLyrics, hidden]) await putLyrics(carol, id);

  const ids = async (query) =>
    (await api("GET", `/api/tracks?${query}&limit=50`, alice.token)).body.items.map((t) => t.id);

  const filtered = await ids("scope=public&hasLyrics=true");
  assert.ok(filtered.includes(withLyrics));
  assert.ok(!filtered.includes(without));
  assert.ok(!filtered.includes(hidden)); // privée d'autrui : jamais, même avec paroles
  assert.ok((await ids("scope=public&hasLyrics=false")).includes(without));
  // Combiné avec la recherche
  assert.deepEqual(await ids("scope=public&hasLyrics=true&q=carol"), [withLyrics]);
});

test("filtre hasLyrics invalide ou répété → 400", async () => {
  for (const query of ["hasLyrics=oui", "hasLyrics=1", "hasLyrics=true&hasLyrics=false"]) {
    assert.equal((await api("GET", `/api/tracks?${query}`, alice.token)).status, 400);
  }
});

test("une piste ancienne sans champ hasLyrics est considérée sans paroles", async () => {
  const { insertedId } = await Track.collection.insertOne({
    ownerId: new mongoose.Types.ObjectId(alice.id),
    title: "Ancienne",
    originalName: "a.mp3",
    storedName: "x.mp3",
    mimeType: "audio/mpeg",
    size: 1,
    createdAt: new Date(),
  });
  const list = await api("GET", "/api/tracks?limit=50", alice.token);
  assert.equal(list.body.items.find((t) => t.id === String(insertedId)).hasLyrics, false);
  const filtered = await api("GET", "/api/tracks?hasLyrics=true&limit=50", alice.token);
  assert.ok(!filtered.body.items.some((t) => t.id === String(insertedId)));
  await Track.deleteOne({ _id: insertedId });
});
