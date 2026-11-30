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
import { parseShareBody, SHARES_MAX } from "../src/validation/shares.js";

/*
 * Partage ciblé et révocation (étape 4), sur une base MongoDB en mémoire.
 * Personnages :
 *   - Alice : propriétaire des pistes ;
 *   - Bob   : ami accepté d'Alice ;
 *   - Carol : inconnue (aucune relation avec Alice) ;
 *   - Dave  : a seulement reçu une invitation d'Alice (en attente, pas encore ami).
 * Le helper `api` vérifie sur CHAQUE réponse hors /auth qu'aucun email ni
 * champ interne n'est exposé, et que la liste brute `sharedWith` ne sort jamais.
 */

const UPLOADS = path.resolve("data/uploads");
const AUDIO_BYTES = "fausse-piste-audio";

let mongo, server, base;
let counter = 0;
let alice, bob, carol, dave;
const createdFiles = [];

async function api(method, url, token, body) {
  const response = await fetch(base + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!url.startsWith("/api/auth/")) {
    for (const forbidden of ["@", "email", "passwordHash", "sharedWith", "storedName"]) {
      assert.ok(!text.includes(forbidden), `${method} ${url} expose « ${forbidden} » : ${text}`);
    }
  }
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text; // flux audio : pas du JSON
  }
  return { status: response.status, body: json };
}

async function user(name) {
  counter += 1;
  const { status, body } = await api("POST", "/api/auth/register", null, {
    name,
    email: `share${counter}@example.com`,
    password: "motdepasse",
  });
  assert.equal(status, 201);
  return { id: body.user.id, name, token: body.token };
}

async function makeFriends(a, b) {
  const sent = await api("POST", "/api/friends/requests", a.token, { userId: b.id });
  assert.equal(sent.status, 201);
  const accepted = await api("POST", `/api/friends/requests/${sent.body.id}/accept`, b.token);
  assert.equal(accepted.status, 200);
}

/** Crée une piste et son fichier sur disque, sans passer par Multer. */
async function createTrack(owner, title, { visibility, sharedWith } = {}) {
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
    ...(sharedWith ? { sharedWith: sharedWith.map((u) => u.id) } : {}),
  });
  return track.id;
}

const audio = (who, id) => api("GET", `/api/tracks/${id}/audio`, who.token);
const shares = (who, id) => api("GET", `/api/tracks/${id}/shares`, who.token);
const setShares = (who, id, users) =>
  api("PUT", `/api/tracks/${id}/shares`, who.token, { userIds: users.map((u) => u.id) });
const revoke = (who, id, target) =>
  api("DELETE", `/api/tracks/${id}/shares/${target.id ?? target}`, who.token);
const listIds = async (who, query) =>
  (await api("GET", `/api/tracks?${query}&limit=20`, who.token)).body.items.map((t) => t.id);
const recentIds = async (who) =>
  (await api("GET", "/api/tracks/recent?limit=20", who.token)).body.items.map((t) => t.id);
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
  dave = await user("Dave");
  await makeFriends(alice, bob);
  assert.equal((await api("POST", "/api/friends/requests", alice.token, { userId: dave.id })).status, 201);
});

test.after(async () => {
  server?.close();
  await Promise.all(createdFiles.map((name) => fs.rm(path.join(UPLOADS, name), { force: true })));
  await mongoose.disconnect();
  await mongo?.stop();
});

// ---------------------------------------------------------------- fonctions pures

test("canRead : partagée avec moi → oui ; partagée avec un autre → non", () => {
  const track = { ownerId: "u1", visibility: "private", sharedWith: ["u2"] };
  assert.equal(canRead(track, "u2"), true);
  assert.equal(canRead(track, "u3"), false);
  assert.equal(canRead({ ...track, sharedWith: [] }, "u2"), false);
  assert.equal(canRead({ ownerId: "u1", visibility: "private" }, "u2"), false); // sans champ
  // Les ObjectId Mongoose sont comparés comme des chaînes.
  const oid = new mongoose.Types.ObjectId();
  assert.equal(canRead({ ownerId: "u1", sharedWith: [oid] }, String(oid)), true);
});

test("scopeFilter('shared') : partagées avec moi, pas les miennes, toujours avec la règle d'accès", () => {
  assert.deepEqual(scopeFilter("shared", "u1"), {
    $and: [accessFilter("u1"), { sharedWith: "u1", ownerId: { $ne: "u1" } }],
  });
});

test("parseShareBody : liste valide, doublons retirés, liste vide acceptée", () => {
  const a = "507f1f77bcf86cd799439011";
  const b = "507f1f77bcf86cd799439012";
  assert.deepEqual(parseShareBody({ userIds: [a, b, a.toUpperCase()] }, "me"), { value: [a, b] });
  assert.deepEqual(parseShareBody({ userIds: [] }, "me"), { value: [] });
});

test("parseShareBody : corps invalides refusés", () => {
  const a = "507f1f77bcf86cd799439011";
  assert.ok(parseShareBody(null, "me").error);
  assert.ok(parseShareBody([a], "me").error);
  assert.ok(parseShareBody({}, "me").error);
  assert.ok(parseShareBody({ userIds: a }, "me").error);
  assert.ok(parseShareBody({ userIds: ["pas-un-id"] }, "me").error);
  assert.ok(parseShareBody({ userIds: [{ $ne: null }] }, "me").error);
  assert.ok(parseShareBody({ userIds: [a], ownerId: "x" }, "me").error);
  assert.ok(parseShareBody({ userIds: [a] }, a).error); // soi-même
  const many = Array.from({ length: SHARES_MAX + 1 }, (_, i) => i.toString(16).padStart(24, "0"));
  assert.ok(parseShareBody({ userIds: many }, "me").error);
});

// ---------------------------------------------------------------- matrice d'accès

test("accès : propriétaire, ami avec partage, ami sans partage, inconnu", async () => {
  const shared = await createTrack(alice, "Partagée avec Bob", { sharedWith: [bob] });
  const notShared = await createTrack(alice, "Non partagée");

  // Propriétaire
  assert.equal((await audio(alice, shared)).status, 200);
  // Ami avec partage : fichier, onglet « Partagées avec moi », récents
  const asBob = await audio(bob, shared);
  assert.equal(asBob.status, 200);
  assert.equal(asBob.body, AUDIO_BYTES);
  assert.ok((await listIds(bob, "scope=shared")).includes(shared));
  assert.ok((await recentIds(bob)).includes(shared));
  // Ami SANS partage sur cette piste : 404
  assert.equal((await audio(bob, notShared)).status, 404);
  assert.ok(!(await listIds(bob, "scope=shared")).includes(notShared));
  // Inconnue : rien
  assert.equal((await audio(carol, shared)).status, 404);
  assert.ok(!(await listIds(carol, "scope=shared")).includes(shared));
  assert.ok(!(await recentIds(carol)).includes(shared));
  // Le partage ne rend pas la piste publique
  assert.ok(!(await listIds(bob, "scope=public")).includes(shared));
});

test("accès : une piste publique reste lisible par un inconnu, sans apparaître dans « partagées »", async () => {
  const pub = await createTrack(alice, "Publique", { visibility: "public" });
  assert.equal((await audio(carol, pub)).status, 200);
  assert.ok((await listIds(carol, "scope=public")).includes(pub));
  assert.ok(!(await listIds(carol, "scope=shared")).includes(pub));
});

test("canRead et accessFilter restent équivalents avec des pistes partagées", async () => {
  await createTrack(alice, "Équivalence", { sharedWith: [bob] });
  const all = await Track.find().lean();
  for (const who of [alice, bob, carol, dave]) {
    const viaQuery = (await Track.find(accessFilter(who.id)).lean()).map((t) => String(t._id));
    const viaPredicate = all.filter((t) => canRead(t, who.id)).map((t) => String(t._id));
    assert.deepEqual(viaQuery.sort(), viaPredicate.sort());
  }
});

test("scope=shared ne contient jamais mes propres pistes", async () => {
  const mine = await createTrack(bob, "Piste de Bob");
  assert.ok(!(await listIds(bob, "scope=shared")).includes(mine));
});

// ---------------------------------------------------------------- GET /shares

test("GET /shares : le propriétaire voit id et nom des destinataires", async () => {
  const id = await createTrack(alice, "Lecture partages", { sharedWith: [bob] });
  const { status, body } = await shares(alice, id);
  assert.equal(status, 200);
  assert.deepEqual(body, { items: [{ id: bob.id, name: "Bob" }] });
});

test("GET /shares : destinataire, inconnu, piste inconnue ou id mal formé → 404", async () => {
  const id = await createTrack(alice, "Partages cachés", { sharedWith: [bob] });
  assert.equal((await shares(bob, id)).status, 404);
  assert.equal((await shares(carol, id)).status, 404);
  assert.equal((await shares(alice, unknownId())).status, 404);
  assert.equal((await shares(alice, "pas-un-id")).status, 404);
});

// ---------------------------------------------------------------- PUT /shares

test("PUT /shares : partage avec un ami accepté puis liste vide (remplacement)", async () => {
  const id = await createTrack(alice, "Remplacement");
  let res = await setShares(alice, id, [bob]);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.items, [{ id: bob.id, name: "Bob" }]);
  assert.equal((await audio(bob, id)).status, 200);

  res = await setShares(alice, id, []);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.items, []);
  assert.equal((await audio(bob, id)).status, 404);
});

test("PUT /shares : inconnu, invitation en attente ou mélange ami + non-ami → 400, rien n'est modifié", async () => {
  const id = await createTrack(alice, "Refus", { sharedWith: [bob] });
  for (const targets of [[carol], [dave], [bob, carol]]) {
    const res = await setShares(alice, id, targets);
    assert.equal(res.status, 400);
    assert.match(res.body.message, /amis/);
  }
  assert.deepEqual((await shares(alice, id)).body.items, [{ id: bob.id, name: "Bob" }]);
  assert.equal((await audio(carol, id)).status, 404);
  assert.equal((await audio(dave, id)).status, 404);
});

test("PUT /shares : utilisateur inexistant, soi-même ou corps invalide → 400", async () => {
  const id = await createTrack(alice, "Corps invalides");
  assert.equal((await api("PUT", `/api/tracks/${id}/shares`, alice.token, { userIds: [unknownId()] })).status, 400);
  assert.equal((await setShares(alice, id, [alice])).status, 400);
  assert.equal((await api("PUT", `/api/tracks/${id}/shares`, alice.token, { userIds: "x" })).status, 400);
  assert.equal((await api("PUT", `/api/tracks/${id}/shares`, alice.token, {})).status, 400);
});

test("PUT /shares : un destinataire ne peut pas repartager ; un inconnu non plus → 404", async () => {
  const id = await createTrack(alice, "Pas de repartage", { sharedWith: [bob] });
  await makeFriends(bob, carol);
  assert.equal((await setShares(bob, id, [carol])).status, 404);
  assert.equal((await setShares(carol, id, [])).status, 404);
  assert.equal((await audio(carol, id)).status, 404);
  await api("DELETE", `/api/friends/${carol.id}`, bob.token);
});

test("un destinataire ne peut ni modifier ni supprimer la piste partagée (404)", async () => {
  const id = await createTrack(alice, "Lecture seule", { sharedWith: [bob] });
  assert.equal((await api("PATCH", `/api/tracks/${id}`, bob.token, { visibility: "public" })).status, 404);
  assert.equal((await api("DELETE", `/api/tracks/${id}`, bob.token)).status, 404);
  assert.ok(await Track.exists({ _id: id }));
});

test("PUT /shares : piste inconnue ou id mal formé → 404", async () => {
  assert.equal((await setShares(alice, unknownId(), [bob])).status, 404);
  assert.equal((await setShares(alice, "pas-un-id", [bob])).status, 404);
});

// ---------------------------------------------------------------- DELETE /shares/:userId

test("révocation : 204, puis 404 sur le fichier, absente des listes et des récents", async () => {
  const id = await createTrack(alice, "À révoquer", { sharedWith: [bob] });
  assert.equal((await audio(bob, id)).status, 200);

  assert.equal((await revoke(alice, id, bob)).status, 204);

  assert.equal((await audio(bob, id)).status, 404);
  assert.ok(!(await listIds(bob, "scope=shared")).includes(id));
  assert.ok(!(await recentIds(bob)).includes(id));
  assert.deepEqual((await shares(alice, id)).body.items, []);
  // Le propriétaire garde évidemment l'accès.
  assert.equal((await audio(alice, id)).status, 200);
  // Révoquer une seconde fois : le partage n'existe plus.
  assert.equal((await revoke(alice, id, bob)).status, 404);
});

test("révocation : seul le propriétaire peut révoquer ; cible non partagée ou mal formée → 404", async () => {
  const id = await createTrack(alice, "Révocation protégée", { sharedWith: [bob] });
  assert.equal((await revoke(bob, id, bob)).status, 404); // le destinataire lui-même
  assert.equal((await revoke(carol, id, bob)).status, 404);
  assert.equal((await audio(bob, id)).status, 200); // toujours partagé
  assert.equal((await revoke(alice, id, carol)).status, 404);
  assert.equal((await revoke(alice, id, "pas-un-id")).status, 404);
  assert.equal((await revoke(alice, unknownId(), bob)).status, 404);
});

// ---------------------------------------------------------------- sharedCount

test("sharedCount : visible du propriétaire seulement (listes, récents, PATCH)", async () => {
  const id = await createTrack(alice, "Compteur", { sharedWith: [bob] });

  const mine = (await api("GET", "/api/tracks?limit=50", alice.token)).body.items.find((t) => t.id === id);
  assert.equal(mine.sharedCount, 1);
  const recent = (await api("GET", "/api/tracks/recent?limit=20", alice.token)).body.items.find((t) => t.id === id);
  assert.equal(recent.sharedCount, 1);
  const patched = await api("PATCH", `/api/tracks/${id}`, alice.token, { title: "Compteur 2" });
  assert.equal(patched.body.sharedCount, 1);

  const forBob = (await api("GET", "/api/tracks?scope=shared&limit=50", bob.token)).body.items.find((t) => t.id === id);
  assert.equal(forBob.ownerName, "Alice");
  assert.ok(!("sharedCount" in forBob));
});

// ---------------------------------------------------------------- retrait d'un ami

test("retrait d'un ami : les partages sont annulés dans les deux sens, les autres restent", async () => {
  const erin = await user("Erin");
  const frank = await user("Frank");
  const gina = await user("Gina");
  await makeFriends(erin, frank);
  await makeFriends(erin, gina);

  const erinToFrank = await createTrack(erin, "Erin vers Frank", { sharedWith: [frank, gina] });
  const frankToErin = await createTrack(frank, "Frank vers Erin");
  assert.equal((await setShares(frank, frankToErin, [erin])).status, 200);
  assert.equal((await audio(frank, erinToFrank)).status, 200);
  assert.equal((await audio(erin, frankToErin)).status, 200);

  // C'est Frank qui retire Erin : l'annulation vaut quand même dans les deux sens.
  assert.equal((await api("DELETE", `/api/friends/${erin.id}`, frank.token)).status, 204);

  assert.equal((await audio(frank, erinToFrank)).status, 404);
  assert.equal((await audio(erin, frankToErin)).status, 404);
  assert.ok(!(await listIds(frank, "scope=shared")).includes(erinToFrank));
  assert.ok(!(await listIds(erin, "scope=shared")).includes(frankToErin));
  assert.deepEqual((await shares(erin, erinToFrank)).body.items, [{ id: gina.id, name: "Gina" }]);
  assert.deepEqual((await shares(frank, frankToErin)).body.items, []);
  // Gina, toujours amie d'Erin, garde son accès.
  assert.equal((await audio(gina, erinToFrank)).status, 200);
  // Plus amis : impossible de repartager.
  assert.equal((await setShares(erin, erinToFrank, [frank])).status, 400);
});

// ---------------------------------------------------------------- authentification

for (const [method, suffix, body] of [
  ["GET", "/shares"],
  ["PUT", "/shares", { userIds: [] }],
  ["DELETE", `/shares/${new mongoose.Types.ObjectId()}`],
]) {
  test(`${method} /tracks/:id${suffix.split("/").slice(0, 2).join("/")} → 401 sans JWT`, async () => {
    const res = await api(method, `/api/tracks/${unknownId()}${suffix}`, null, body);
    assert.equal(res.status, 401);
  });
}
