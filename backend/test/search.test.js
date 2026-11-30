import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";
import {
  escapeRegex,
  normalizeText,
  QUERY_MAX_LENGTH,
  QUERY_MAX_TERMS,
  searchFilter,
  searchTerms,
  wordPrefixRegex,
} from "../src/search.js";

/*
 * Tests de l'étape 2 : recherche (?q=) et « récemment ajoutés ».
 * Base MongoDB temporaire en mémoire (mongodb-memory-server). Ces tests ne lisent
 * aucun fichier audio : les pistes sont créées directement en base.
 */

let mongo, server, base;
let alice, bob;
const ids = {};

async function api(url, token) {
  const response = await fetch(base + url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: response.status, body: await response.json() };
}

async function patch(url, token, body) {
  const response = await fetch(base + url, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function register(name) {
  const response = await fetch(base + "/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.com`, password: "motdepasse" }),
  });
  const body = await response.json();
  return { token: body.token, id: body.user.id };
}

function trackData(owner, title, originalName, visibility = "private") {
  return {
    ownerId: owner.id,
    title,
    originalName,
    storedName: `${new mongoose.Types.ObjectId()}.mp3`,
    mimeType: "audio/mpeg",
    size: 1,
    visibility,
  };
}

async function createTrack(key, owner, title, originalName, visibility) {
  ids[key] = (await Track.create(trackData(owner, title, originalName, visibility))).id;
}

/** Titres renvoyés par une recherche, triés pour des comparaisons stables. */
async function titles(url, token) {
  const { status, body } = await api(url, token);
  assert.equal(status, 200, JSON.stringify(body));
  return body.items.map((t) => t.title).sort();
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  alice = await register("Alice");
  bob = await register("Bob");

  await createTrack("aliceBlues", alice, "Blues en Mi", "blues_en_mi.mp3");
  await createTrack("aliceEte", alice, "Été Indien", "indien.mp3", "public");
  await createTrack("aliceBallade", alice, "Ballade", "Chanson-Été.mp3", "public");
  await createTrack("bobSecret", bob, "Blues secret", "secret.mp3", "private");
  await createTrack("bobBossa", bob, "Bossa nova", "bossa.mp3", "public");
  await createTrack("bobCafe", bob, "Café Blues", "cafe.mp3", "public");
});

test.after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

// ---------------------------------------------------------------- fonctions pures

test("normalizeText : minuscules, sans accents, ligatures, espaces", () => {
  assert.equal(normalizeText("  Été   À l'ŒUVRE  "), "ete a l'oeuvre");
  assert.equal(normalizeText("Ça BOUGE"), "ca bouge");
  assert.equal(normalizeText(undefined), "");
});

test("escapeRegex neutralise tous les caractères spéciaux", () => {
  const special = ".*+?^${}()|[]\\/-";
  const regex = new RegExp(`^${escapeRegex(special)}$`);
  assert.ok(regex.test(special));
  assert.ok(!regex.test("abc"));
});

test("wordPrefixRegex : début de mot uniquement, saisie prise littéralement", () => {
  assert.ok(wordPrefixRegex("blu").test("blues en mi"));
  assert.ok(wordPrefixRegex("mi").test("blues en mi"));
  assert.ok(!wordPrefixRegex("lues").test("blues en mi"));
  assert.ok(wordPrefixRegex("ete").test("chanson-ete.mp3"));
  assert.ok(!wordPrefixRegex(".*(").test("blues en mi"));
  assert.ok(wordPrefixRegex(".*(").test("titre .*( bizarre"));
});

test("searchTerms : mots normalisés, vides retirés, longueur et nombre bornés", () => {
  assert.deepEqual(searchTerms("  Blues   ÉTÉ  "), ["blues", "ete"]);
  assert.deepEqual(searchTerms(""), []);
  assert.deepEqual(searchTerms("   "), []);
  assert.deepEqual(searchTerms(undefined), []);
  assert.deepEqual(searchTerms(".*( x"), [".*(", "x"]); // pris tels quels : l'échappement vient après
  assert.deepEqual(searchTerms("a b c d e f g"), ["a", "b", "c", "d", "e"]);
  assert.equal(searchTerms("a b c d e f g").length, QUERY_MAX_TERMS);

  // Troncature AVANT découpage : 100 caractères au plus sont pris en compte.
  const [only] = searchTerms("x".repeat(QUERY_MAX_LENGTH + 50));
  assert.equal(only.length, QUERY_MAX_LENGTH);
  const cut = searchTerms(`${"y".repeat(QUERY_MAX_LENGTH - 2)} abcdef`);
  assert.deepEqual(cut, ["y".repeat(QUERY_MAX_LENGTH - 2), "a"]);
});

test("searchFilter utilise exactement les mots de searchTerms", () => {
  const terms = searchTerms("Blu  Mi");
  const filter = searchFilter("Blu  Mi");
  assert.equal(filter.$and.length, terms.length);
  terms.forEach((term, i) => {
    assert.equal(filter.$and[i].$or[0].searchTitle.source, wordPrefixRegex(term).source);
  });
});

test("searchFilter : null si vide, un $or par mot, nombre de mots borné", () => {
  assert.equal(searchFilter(""), null);
  assert.equal(searchFilter("   "), null);
  assert.equal(searchFilter("blu mi").$and.length, 2);
  assert.equal(searchFilter("a b c d e f g h").$and.length, QUERY_MAX_TERMS);
});

// ---------------------------------------------------------------- recherche ?q=

test("recherche insensible à la casse", async () => {
  assert.deepEqual(await titles("/api/tracks?q=BLUES", alice.token), ["Blues en Mi"]);
});

test("recherche insensible aux accents, dans les deux sens", async () => {
  const expected = ["Ballade", "Été Indien"]; // « Ballade » via le nom de fichier Chanson-Été.mp3
  assert.deepEqual(await titles("/api/tracks?q=ete", alice.token), expected);
  assert.deepEqual(await titles(`/api/tracks?q=${encodeURIComponent("ÉTÉ")}`, alice.token), expected);
});

test("recherche par préfixe de mot (pas au milieu d'un mot)", async () => {
  assert.deepEqual(await titles("/api/tracks?q=blu", alice.token), ["Blues en Mi"]);
  assert.deepEqual(await titles("/api/tracks?q=lues", alice.token), []);
  // « Café Blues » : le deuxième mot commence par « blu ».
  assert.deepEqual(await titles("/api/tracks?scope=public&q=blu", alice.token), ["Café Blues"]);
});

test("plusieurs mots : chacun doit correspondre", async () => {
  assert.deepEqual(await titles("/api/tracks?q=blu%20mi", alice.token), ["Blues en Mi"]);
  assert.deepEqual(await titles("/api/tracks?q=blu%20xyz", alice.token), []);
});

test("recherche sur le nom de fichier d'origine", async () => {
  assert.deepEqual(await titles("/api/tracks?q=indien.mp3", alice.token), ["Été Indien"]);
});

test("saisies spéciales : aucune erreur et aucun résultat abusif", async () => {
  for (const q of [".*(", "(a+)+$", "[", "\\", ".*", "$where", "{\"$gt\":\"\"}"]) {
    const { status, body } = await api(`/api/tracks?scope=public&q=${encodeURIComponent(q)}`, alice.token);
    assert.equal(status, 200, `q=${q}`);
    assert.equal(body.total, 0, `q=${q} ne doit rien trouver`);
  }
});

test("saisie très longue : tronquée, réponse rapide (pas de ReDoS)", async () => {
  const q = encodeURIComponent("a".repeat(5000) + "!(".repeat(500));
  const started = Date.now();
  const { status } = await api(`/api/tracks?scope=public&q=${q}`, alice.token);
  assert.equal(status, 200);
  assert.ok(Date.now() - started < 1000);
});

test("q vide ou blanc = liste normale", async () => {
  assert.equal((await titles("/api/tracks?q=%20%20", alice.token)).length, 3);
});

test("q multiple (?q=a&q=b) → 400", async () => {
  assert.equal((await api("/api/tracks?q=a&q=b", alice.token)).status, 400);
});

test("la piste privée d'autrui n'apparaît jamais dans une recherche", async () => {
  for (const scope of ["mine", "public"]) {
    const { body } = await api(`/api/tracks?scope=${scope}&q=secret&limit=20`, alice.token);
    assert.equal(body.total, 0);
    const blues = await api(`/api/tracks?scope=${scope}&q=blues&limit=20`, alice.token);
    assert.ok(!blues.body.items.some((t) => t.id === ids.bobSecret));
  }
  // Bob, lui, la trouve.
  assert.deepEqual(await titles("/api/tracks?q=secret", bob.token), ["Blues secret"]);
});

test("recherche paginée comme la liste", async () => {
  const first = await api("/api/tracks?scope=public&q=b&limit=1&page=1", alice.token);
  const second = await api("/api/tracks?scope=public&q=b&limit=1&page=2", alice.token);
  // Publiques commençant par « b » : Ballade, Bossa nova, Café Blues.
  assert.equal(first.body.total, 3);
  assert.equal(first.body.pages, 3);
  assert.notEqual(first.body.items[0].id, second.body.items[0].id);
});

test("les champs de recherche ne sont jamais renvoyés au client", async () => {
  const { body } = await api("/api/tracks?scope=public&limit=20", alice.token);
  const raw = JSON.stringify(body);
  assert.ok(!raw.includes("searchTitle"));
  assert.ok(!raw.includes("searchName"));
});

test("PATCH du titre recalcule searchTitle", async () => {
  await createTrack("rename", alice, "Ancien titre", "rename.mp3");
  const res = await patch(`/api/tracks/${ids.rename}`, alice.token, { title: "Requiem Été" });
  assert.equal(res.status, 200);

  assert.deepEqual(await titles("/api/tracks?q=requiem", alice.token), ["Requiem Été"]);
  assert.deepEqual(await titles("/api/tracks?q=ancien", alice.token), []);
  const stored = await Track.findById(ids.rename).select("+searchTitle");
  assert.equal(stored.searchTitle, "requiem ete");
});

test("PATCH de la visibilité seule ne touche pas searchTitle", async () => {
  const before = await Track.findById(ids.aliceBlues).select("+searchTitle");
  await patch(`/api/tracks/${ids.aliceBlues}`, alice.token, { visibility: "private" });
  const after = await Track.findById(ids.aliceBlues).select("+searchTitle");
  assert.equal(after.searchTitle, before.searchTitle);
});

// ---------------------------------------------------------------- anciennes pistes

test("backfillSearchFields() complète une piste insérée sans searchTitle ni searchName", async () => {
  // Insertion brute, sans passer par Mongoose : comme une piste d'avant l'étape 2.
  const { insertedId } = await Track.collection.insertOne({
    ownerId: new mongoose.Types.ObjectId(alice.id),
    title: "Vieille Mélodie",
    originalName: "Archive-Noël.mp3",
    storedName: "ancien.mp3",
    mimeType: "audio/mpeg",
    size: 1,
    createdAt: new Date("2020-01-01"),
  });

  // Avant remplissage : introuvable par la recherche.
  assert.deepEqual(await titles("/api/tracks?q=melodie", alice.token), []);

  const filled = await Track.backfillSearchFields();
  assert.equal(filled, 1);

  const stored = await Track.findById(insertedId).select("+searchTitle +searchName").lean();
  assert.equal(stored.searchTitle, "vieille melodie");
  assert.equal(stored.searchName, "archive-noel.mp3");

  // Après : trouvée par le titre et par le nom de fichier, sans accents.
  assert.deepEqual(await titles("/api/tracks?q=melodie", alice.token), ["Vieille Mélodie"]);
  assert.deepEqual(await titles("/api/tracks?q=noel", alice.token), ["Vieille Mélodie"]);

  // Deuxième appel : plus rien à compléter.
  assert.equal(await Track.backfillSearchFields(), 0);

  await Track.deleteOne({ _id: insertedId });
});

// ---------------------------------------------------------------- /api/tracks/recent

test("recent : mes pistes et les publiques, jamais la privée d'autrui, triées par date", async () => {
  const { status, body } = await api("/api/tracks/recent?limit=20", alice.token);
  assert.equal(status, 200);
  const found = body.items.map((t) => t.id);

  assert.ok(found.includes(ids.aliceBlues)); // la mienne, privée
  assert.ok(found.includes(ids.bobCafe)); // publique de Bob
  assert.ok(!found.includes(ids.bobSecret)); // privée de Bob

  const dates = body.items.map((t) => new Date(t.createdAt).getTime());
  assert.deepEqual(dates, [...dates].sort((a, b) => b - a));
});

test("recent : ownerName et visibility présents, ni email ni champs internes", async () => {
  const { body } = await api("/api/tracks/recent?limit=20", alice.token);
  const cafe = body.items.find((t) => t.id === ids.bobCafe);
  assert.equal(cafe.ownerName, "Bob");
  assert.equal(cafe.ownerId, bob.id);
  assert.equal(cafe.visibility, "public");
  const raw = JSON.stringify(body);
  for (const hidden of ["@example.com", "storedName", "searchTitle", "searchName"]) {
    assert.ok(!raw.includes(hidden), hidden);
  }
});

test("recent : limit borné (défaut 8, minimum 1, maximum 20)", async () => {
  await Track.insertMany(
    Array.from({ length: 25 }, (_, i) => trackData(bob, `Remplissage ${i}`, `r${i}.mp3`, "public")),
  );

  assert.equal((await api("/api/tracks/recent", alice.token)).body.items.length, 8);
  assert.equal((await api("/api/tracks/recent?limit=3", alice.token)).body.items.length, 3);
  assert.equal((await api("/api/tracks/recent?limit=1000", alice.token)).body.items.length, 20);
  assert.equal((await api("/api/tracks/recent?limit=-5", alice.token)).body.items.length, 1);
  assert.equal((await api("/api/tracks/recent?limit=abc", alice.token)).body.items.length, 8);

  await Track.deleteMany({ title: /^Remplissage / });
});

// ---------------------------------------------------------------- authentification

test("401 sans JWT sur la recherche et sur recent", async () => {
  assert.equal((await api("/api/tracks?q=blues")).status, 401);
  assert.equal((await api("/api/tracks/recent")).status, 401);
});
