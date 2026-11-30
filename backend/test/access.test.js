import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";
import { accessFilter, canRead, scopeFilter } from "../src/access.js";
import { parseTrackPatch } from "../src/validation/track-patch.js";

/*
 * Tests de la règle d'accès (étape 1). Une vraie base MongoDB temporaire est
 * lancée en mémoire par mongodb-memory-server : aucune donnée Atlas n'est touchée.
 */

const UPLOADS = path.resolve("data/uploads");
const AUDIO_BYTES = "fausse-piste-audio";

let mongo, server, base;
let alice, bob; // { token, id }
let alicePrivate, alicePublic, bobPrivate, bobPublic;
const createdFiles = [];

async function api(method, url, token, body) {
  const response = await fetch(base + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text; // flux audio : pas du JSON
  }
  return { status: response.status, body: json };
}

async function register(name) {
  const { status, body } = await api("POST", "/api/auth/register", null, {
    name,
    email: `${name.toLowerCase()}@example.com`,
    password: "motdepasse",
  });
  assert.equal(status, 201);
  return { token: body.token, id: body.user.id };
}

/** Crée une piste et son fichier sur disque, sans passer par Multer. */
async function createTrack(owner, title, visibility) {
  const storedName = `test-${crypto.randomUUID()}.mp3`;
  await fs.writeFile(path.join(UPLOADS, storedName), AUDIO_BYTES);
  createdFiles.push(storedName);
  const track = await Track.create({
    ownerId: owner.id,
    title,
    originalName: `${title}.mp3`,
    storedName,
    mimeType: "audio/mpeg",
    size: AUDIO_BYTES.length,
    ...(visibility ? { visibility } : {}),
  });
  return track.id;
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  alice = await register("Alice");
  bob = await register("Bob");
  alicePrivate = await createTrack(alice, "Alice privée"); // visibilité par défaut
  alicePublic = await createTrack(alice, "Alice publique", "public");
  bobPrivate = await createTrack(bob, "Bob privée", "private");
  bobPublic = await createTrack(bob, "Bob publique", "public");
});

test.after(async () => {
  server?.close();
  await Promise.all(
    createdFiles.map((name) => fs.rm(path.join(UPLOADS, name), { force: true })),
  );
  await mongoose.disconnect();
  await mongo?.stop();
});

// ---------------------------------------------------------------- fonctions pures

test("accessFilter renvoie la règle propriétaire OU public OU partagée avec moi", () => {
  assert.deepEqual(accessFilter("u1"), {
    $or: [{ ownerId: "u1" }, { visibility: "public" }, { sharedWith: "u1" }],
  });
});

test("canRead : propriétaire, public, privé d'autrui, cas vides", () => {
  assert.equal(canRead({ ownerId: "u1", visibility: "private" }, "u1"), true);
  assert.equal(canRead({ ownerId: "u2", visibility: "public" }, "u1"), true);
  assert.equal(canRead({ ownerId: "u2", visibility: "private" }, "u1"), false);
  assert.equal(canRead({ ownerId: "u2" }, "u1"), false); // ancienne piste sans visibility
  assert.equal(canRead(null, "u1"), false);
  assert.equal(canRead({ ownerId: "u1", visibility: "public" }, undefined), false);
});

test("scopeFilter combine toujours la règle d'accès et refuse un scope inconnu", () => {
  assert.deepEqual(scopeFilter("mine", "u1"), {
    $and: [accessFilter("u1"), { ownerId: "u1" }],
  });
  assert.deepEqual(scopeFilter("public", "u1"), {
    $and: [accessFilter("u1"), { visibility: "public" }],
  });
  assert.equal(scopeFilter("all", "u1"), null);
});

test("parseTrackPatch valide title et visibility et refuse les autres champs", () => {
  assert.deepEqual(parseTrackPatch({ title: "  Blues  " }), { value: { title: "Blues" } });
  assert.deepEqual(parseTrackPatch({ visibility: "public" }), {
    value: { visibility: "public" },
  });
  assert.ok(parseTrackPatch({ visibility: "friends" }).error);
  assert.ok(parseTrackPatch({ title: "   " }).error);
  assert.ok(parseTrackPatch({ ownerId: "x" }).error);
  assert.ok(parseTrackPatch({}).error);
  assert.ok(parseTrackPatch(null).error);
});

// ---------------------------------------------------------------- base de données

test("canRead et accessFilter donnent le même résultat sur de vrais documents", async () => {
  for (const user of [alice, bob]) {
    const viaQuery = (await Track.find(accessFilter(user.id)).lean()).map((t) => String(t._id));
    const all = await Track.find().lean();
    const viaPredicate = all.filter((t) => canRead(t, user.id)).map((t) => String(t._id));
    assert.deepEqual(viaQuery.sort(), viaPredicate.sort());
  }
});

test("une piste sans champ visibility (ancienne donnée) reste privée", async () => {
  const { insertedId } = await Track.collection.insertOne({
    ownerId: new mongoose.Types.ObjectId(alice.id),
    title: "Ancienne",
    originalName: "a.mp3",
    storedName: "inexistant.mp3",
    mimeType: "audio/mpeg",
    size: 1,
    createdAt: new Date(),
  });
  const id = String(insertedId);

  const asBob = await api("GET", "/api/tracks?scope=public&limit=20", bob.token);
  assert.ok(!asBob.body.items.some((t) => t.id === id));
  assert.equal((await api("GET", `/api/tracks/${id}/audio`, bob.token)).status, 404);

  const asAlice = await api("GET", "/api/tracks?limit=20", alice.token);
  assert.equal(asAlice.body.items.find((t) => t.id === id).visibility, "private");

  await Track.deleteOne({ _id: insertedId });
});

// ---------------------------------------------------------------- GET /api/tracks

test("sans scope : uniquement mes pistes (comportement inchangé)", async () => {
  const { status, body } = await api("GET", "/api/tracks?limit=20", alice.token);
  assert.equal(status, 200);
  assert.deepEqual(body.items.map((t) => t.id).sort(), [alicePrivate, alicePublic].sort());
  assert.equal(body.total, 2);
});

test("scope=mine équivaut à l'absence de scope", async () => {
  const { body } = await api("GET", "/api/tracks?scope=mine&limit=20", bob.token);
  assert.deepEqual(body.items.map((t) => t.id).sort(), [bobPrivate, bobPublic].sort());
});

test("scope=public : toutes les pistes publiques, aucune privée", async () => {
  const { status, body } = await api("GET", "/api/tracks?scope=public&limit=20", alice.token);
  assert.equal(status, 200);
  const ids = body.items.map((t) => t.id);
  assert.deepEqual(ids.sort(), [alicePublic, bobPublic].sort());
  assert.ok(!ids.includes(bobPrivate));
  assert.ok(!ids.includes(alicePrivate));
});

test("la liste expose le nom du propriétaire, jamais son email ni storedName", async () => {
  const { body } = await api("GET", "/api/tracks?scope=public&limit=20", alice.token);
  const bobTrack = body.items.find((t) => t.id === bobPublic);
  assert.equal(bobTrack.ownerId, bob.id);
  assert.equal(bobTrack.ownerName, "Bob");
  assert.equal(bobTrack.visibility, "public");
  const raw = JSON.stringify(body);
  assert.ok(!raw.includes("@example.com"));
  assert.ok(!raw.includes("storedName"));
});

test("scope inconnu → 400", async () => {
  const { status } = await api("GET", "/api/tracks?scope=friends", alice.token);
  assert.equal(status, 400);
});

test("sans JWT → 401", async () => {
  assert.equal((await api("GET", "/api/tracks?scope=public")).status, 401);
});

// ---------------------------------------------------------------- GET /api/tracks/:id/audio

test("audio : le propriétaire lit sa piste privée", async () => {
  const { status, body } = await api("GET", `/api/tracks/${alicePrivate}/audio`, alice.token);
  assert.equal(status, 200);
  assert.equal(body, AUDIO_BYTES);
});

test("audio : un autre utilisateur lit une piste publique", async () => {
  const { status, body } = await api("GET", `/api/tracks/${alicePublic}/audio`, bob.token);
  assert.equal(status, 200);
  assert.equal(body, AUDIO_BYTES);
});

test("audio : la piste privée d'autrui → 404", async () => {
  assert.equal((await api("GET", `/api/tracks/${bobPrivate}/audio`, alice.token)).status, 404);
});

test("audio : identifiant inexistant ou mal formé → 404", async () => {
  const unknown = new mongoose.Types.ObjectId().toString();
  assert.equal((await api("GET", `/api/tracks/${unknown}/audio`, alice.token)).status, 404);
  assert.equal((await api("GET", "/api/tracks/pas-un-id/audio", alice.token)).status, 404);
});

// ---------------------------------------------------------------- PATCH /api/tracks/:id

test("PATCH : le propriétaire rend sa piste publique puis privée", async () => {
  const id = await createTrack(alice, "Bascule");

  let res = await api("PATCH", `/api/tracks/${id}`, alice.token, { visibility: "public" });
  assert.equal(res.status, 200);
  assert.equal(res.body.visibility, "public");
  assert.equal((await api("GET", `/api/tracks/${id}/audio`, bob.token)).status, 200);

  res = await api("PATCH", `/api/tracks/${id}`, alice.token, { visibility: "private" });
  assert.equal(res.body.visibility, "private");
  // Dès qu'elle redevient privée, Bob perd l'accès au fichier.
  assert.equal((await api("GET", `/api/tracks/${id}/audio`, bob.token)).status, 404);
});

test("PATCH : le propriétaire renomme sa piste", async () => {
  const res = await api("PATCH", `/api/tracks/${alicePrivate}`, alice.token, {
    title: "Nouveau titre",
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.title, "Nouveau titre");
  assert.equal(res.body.visibility, "private");
});

test("PATCH : un autre utilisateur ne peut modifier ni une piste privée ni une publique (404)", async () => {
  for (const id of [alicePrivate, alicePublic]) {
    const res = await api("PATCH", `/api/tracks/${id}`, bob.token, { visibility: "private" });
    assert.equal(res.status, 404);
  }
  assert.equal((await Track.findById(alicePublic)).visibility, "public");
});

test("PATCH : corps invalide → 400 (visibilité inconnue, champ interdit)", async () => {
  const bad = await api("PATCH", `/api/tracks/${alicePrivate}`, alice.token, {
    visibility: "friends",
  });
  assert.equal(bad.status, 400);
  const steal = await api("PATCH", `/api/tracks/${alicePrivate}`, alice.token, {
    ownerId: bob.id,
  });
  assert.equal(steal.status, 400);
  assert.equal(String((await Track.findById(alicePrivate)).ownerId), alice.id);
});

// ---------------------------------------------------------------- DELETE et upload

test("DELETE : une piste publique d'autrui ne peut pas être supprimée (404)", async () => {
  assert.equal((await api("DELETE", `/api/tracks/${bobPublic}`, alice.token)).status, 404);
  assert.ok(await Track.exists({ _id: bobPublic }));
});

test("POST : la visibilité choisie à l'upload est enregistrée, défaut privé", async () => {
  async function upload(visibility) {
    const form = new FormData();
    form.append("audio", new Blob(["xyz"], { type: "audio/mpeg" }), "upload.mp3");
    form.append("title", "Upload");
    if (visibility !== undefined) form.append("visibility", visibility);
    const response = await fetch(base + "/api/tracks", {
      method: "POST",
      headers: { Authorization: `Bearer ${alice.token}` },
      body: form,
    });
    const body = await response.json();
    if (response.status === 201) {
      createdFiles.push((await Track.findById(body.id).select("+storedName")).storedName);
    }
    return { status: response.status, body };
  }

  assert.equal((await upload()).body.visibility, "private");
  assert.equal((await upload("public")).body.visibility, "public");

  const filesBefore = (await fs.readdir(UPLOADS)).length;
  assert.equal((await upload("friends")).status, 400);
  // Le fichier écrit par Multer a été supprimé après l'échec de validation.
  assert.equal((await fs.readdir(UPLOADS)).length, filesBefore);
});
