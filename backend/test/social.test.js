import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";
import { Like } from "../src/models/Like.js";
import { Comment } from "../src/models/Comment.js";
import { parseCommentText } from "../src/routes/social.js";

/*
 * Likes et commentaires, sur une base MongoDB en mémoire.
 *   - Alice : propriétaire des pistes ;
 *   - Bob   : ami d'Alice, destinataire de partages ;
 *   - Carol : inconnue.
 * Règle : sans droit de lecture sur la piste, toutes les routes répondent 404.
 * Le helper `api` vérifie qu'aucune réponse n'expose d'email ni de champ interne.
 */

const UPLOADS = path.resolve("data/uploads");
let mongo, server, base;
let alice, bob, carol;
let counter = 0;
const createdAudio = [];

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
    for (const forbidden of ["@", "email", "passwordHash", "storedName", "sharedWith"]) {
      assert.ok(!text.includes(forbidden), `${method} ${url} expose « ${forbidden} » : ${text}`);
    }
  }
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function user(name) {
  counter += 1;
  const { body } = await api("POST", "/api/auth/register", null, {
    name,
    email: `social${counter}@example.com`,
    password: "motdepasse",
  });
  return { id: body.user.id, name, token: body.token };
}

async function makeFriends(a, b) {
  const sent = await api("POST", "/api/friends/requests", a.token, { userId: b.id });
  await api("POST", `/api/friends/requests/${sent.body.id}/accept`, b.token);
}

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

const like = (who, id) => api("PUT", `/api/tracks/${id}/like`, who.token);
const unlike = (who, id) => api("DELETE", `/api/tracks/${id}/like`, who.token);
const comments = (who, id) => api("GET", `/api/tracks/${id}/comments`, who.token);
const comment = (who, id, text) => api("POST", `/api/tracks/${id}/comments`, who.token, { text });
const removeComment = (who, id, commentId) => api("DELETE", `/api/tracks/${id}/comments/${commentId}`, who.token);
const unknownId = () => new mongoose.Types.ObjectId().toString();

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Like.init(); // index unique construit avant les tests de doublon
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
  await Promise.all(createdAudio.map((n) => fs.rm(path.join(UPLOADS, n), { force: true })));
  await mongoose.disconnect();
  await mongo?.stop();
});

// ---------------------------------------------------------------- fonction pure et modèle

test("parseCommentText : espaces retirés, 1 à 500 caractères, texte uniquement", () => {
  assert.deepEqual(parseCommentText({ text: "  Super  " }), { value: "Super" });
  assert.equal(parseCommentText({ text: "x".repeat(500) }).value.length, 500);
  assert.ok(parseCommentText({ text: "x".repeat(501) }).error);
  assert.ok(parseCommentText({ text: "   \n " }).error);
  assert.ok(parseCommentText({ text: 42 }).error);
  assert.ok(parseCommentText({}).error);
  assert.ok(parseCommentText(null).error);
});

test("modèle : l'index unique interdit deux likes du même utilisateur sur la même piste", async () => {
  const trackId = await createTrack(alice, "Index");
  await Like.create({ trackId, userId: bob.id });
  await assert.rejects(Like.create({ trackId, userId: bob.id }), { code: 11000 });
});

// ---------------------------------------------------------------- likes

test("like : idempotent, compteur et likedByMe par utilisateur, retrait idempotent", async () => {
  const trackId = await createTrack(alice, "Aimée", { visibility: "public" });
  assert.deepEqual((await like(bob, trackId)).body, { likeCount: 1, likedByMe: true });
  assert.deepEqual((await like(bob, trackId)).body, { likeCount: 1, likedByMe: true }); // deux fois = une
  assert.deepEqual((await like(carol, trackId)).body, { likeCount: 2, likedByMe: true });
  assert.deepEqual((await unlike(bob, trackId)).body, { likeCount: 1, likedByMe: false });
  assert.deepEqual((await unlike(bob, trackId)).body, { likeCount: 1, likedByMe: false });
});

test("listes : likeCount et likedByMe sur /tracks (tous les onglets) et /tracks/recent", async () => {
  const trackId = await createTrack(alice, "Liste likes", { visibility: "public", sharedWith: [bob.id] });
  const other = await createTrack(alice, "Sans like", { visibility: "public" });
  await like(bob, trackId);
  await like(carol, trackId);

  const find = (body, id) => body.items.find((t) => t.id === id);
  const forBob = await api("GET", "/api/tracks?scope=public&limit=50", bob.token);
  assert.equal(find(forBob.body, trackId).likeCount, 2);
  assert.equal(find(forBob.body, trackId).likedByMe, true);
  assert.deepEqual([find(forBob.body, other).likeCount, find(forBob.body, other).likedByMe], [0, false]);

  const forAlice = await api("GET", "/api/tracks?scope=mine&limit=50", alice.token);
  assert.equal(find(forAlice.body, trackId).likeCount, 2);
  assert.equal(find(forAlice.body, trackId).likedByMe, false);

  const shared = await api("GET", "/api/tracks?scope=shared&limit=50", bob.token);
  assert.equal(find(shared.body, trackId).likedByMe, true);

  const recent = await api("GET", "/api/tracks/recent?limit=20", carol.token);
  assert.equal(find(recent.body, trackId).likeCount, 2);
  assert.equal(find(recent.body, trackId).likedByMe, true);
});

// ---------------------------------------------------------------- qui a aimé (propriétaire)

const likers = (who, id) => api("GET", `/api/tracks/${id}/likes`, who?.token);

test("GET /likes : la propriétaire voit qui a aimé (id, nom, date), du plus récent au plus ancien", async () => {
  const trackId = await createTrack(alice, "Qui aime", { visibility: "public", sharedWith: [bob.id] });
  await like(bob, trackId);
  await like(carol, trackId);
  await like(alice, trackId); // la propriétaire peut aimer sa propre piste

  const { status, body } = await likers(alice, trackId);
  assert.equal(status, 200);
  assert.deepEqual(body.items.map((u) => u.name), ["Alice", "Carol", "Bob"]);
  assert.deepEqual(Object.keys(body.items[0]).sort(), ["createdAt", "id", "name"]);
  assert.equal(body.items[2].id, bob.id);
  const dates = body.items.map((u) => new Date(u.createdAt).getTime());
  dates.slice(1).forEach((d, i) => assert.ok(d <= dates[i]));
});

test("GET /likes : tout autre utilisateur → 404, même sur une piste publique ou partagée qu'il peut lire", async () => {
  const trackId = await createTrack(alice, "Likes privés", { visibility: "public", sharedWith: [bob.id] });
  await like(bob, trackId);
  assert.equal((await likers(bob, trackId)).status, 404); // a aimé, ami, partage : 404 quand même
  assert.equal((await likers(carol, trackId)).status, 404); // piste publique : 404
  assert.equal((await likers(alice, unknownId())).status, 404);
  assert.equal((await likers(alice, "pas-un-id")).status, 404);
  assert.equal((await likers(null, trackId)).status, 401);
});

test("GET /likes : un like retiré disparaît de la liste ; liste vide sans like", async () => {
  const trackId = await createTrack(alice, "Retrait", { visibility: "public" });
  assert.deepEqual((await likers(alice, trackId)).body, { items: [] });
  await like(bob, trackId);
  await like(carol, trackId);
  await unlike(bob, trackId);
  assert.deepEqual((await likers(alice, trackId)).body.items.map((u) => u.id), [carol.id]);
});

// ---------------------------------------------------------------- commentaires

test("commentaires : ajout nettoyé, auteur réduit à id + nom, ordre chronologique", async () => {
  const trackId = await createTrack(alice, "Commentée", { visibility: "public" });
  const first = await comment(bob, trackId, "  Belle piste !  ");
  assert.equal(first.status, 201);
  assert.equal(first.body.text, "Belle piste !");
  assert.deepEqual(first.body.author, { id: bob.id, name: "Bob" });
  assert.equal(first.body.canDelete, true);
  await comment(carol, trackId, "Merci");

  const list = await comments(alice, trackId);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.items.map((c) => c.text), ["Belle piste !", "Merci"]);
  // Vue de la propriétaire : elle peut supprimer tous les commentaires de sa piste.
  assert.ok(list.body.items.every((c) => c.canDelete));
  // Vue de Carol : seulement le sien.
  const asCarol = await comments(carol, trackId);
  assert.deepEqual(asCarol.body.items.map((c) => c.canDelete), [false, true]);
});

test("commentaires : texte vide, blanc, trop long ou non textuel → 400 ; 500 caractères OK", async () => {
  const trackId = await createTrack(alice, "Validation", { visibility: "public" });
  for (const text of ["", "    ", "x".repeat(501), 12, null]) {
    assert.equal((await comment(bob, trackId, text)).status, 400, JSON.stringify(text));
  }
  assert.equal((await comment(bob, trackId, "x".repeat(500))).status, 201);
  assert.equal(await Comment.countDocuments({ trackId }), 1);
});

test("le texte est conservé tel quel, même s'il ressemble à du HTML", async () => {
  const trackId = await createTrack(alice, "HTML", { visibility: "public" });
  const res = await comment(bob, trackId, "<img src=x onerror=alert(1)>");
  assert.equal(res.body.text, "<img src=x onerror=alert(1)>");
});

test("suppression : l'auteur 204 ; le propriétaire de la piste 204 ; un autre commentateur → 404", async () => {
  const trackId = await createTrack(alice, "Modération", { visibility: "public" });
  const { body: byBob } = await comment(bob, trackId, "de Bob");
  const { body: byCarol } = await comment(carol, trackId, "de Carol");
  const { body: byBob2 } = await comment(bob, trackId, "encore Bob");

  assert.equal((await removeComment(carol, trackId, byBob.id)).status, 404); // pas le sien
  assert.equal((await removeComment(bob, trackId, byBob.id)).status, 204); // auteur
  assert.equal((await removeComment(alice, trackId, byCarol.id)).status, 204); // propriétaire de la piste
  assert.equal((await removeComment(bob, trackId, byBob.id)).status, 404); // déjà supprimé
  assert.equal((await removeComment(alice, trackId, "pas-un-id")).status, 404);
  assert.equal((await removeComment(alice, trackId, unknownId())).status, 404);
  assert.deepEqual((await comments(alice, trackId)).body.items.map((c) => c.id), [byBob2.id]);
});

test("un commentaire ne se supprime pas via l'URL d'une autre piste → 404", async () => {
  const mine = await createTrack(carol, "Piste de Carol", { visibility: "public" });
  const theirs = await createTrack(alice, "Piste d'Alice", { visibility: "public" });
  const { body: onAlice } = await comment(bob, theirs, "sur la piste d'Alice");
  // Carol est propriétaire de SA piste, mais le commentaire est sur celle d'Alice.
  assert.equal((await removeComment(carol, mine, onAlice.id)).status, 404);
  assert.equal(await Comment.countDocuments({ _id: onAlice.id }), 1);
});

// ---------------------------------------------------------------- règle d'accès (canRead)

/** Les 5 routes, avec le statut attendu quand l'accès est refusé : toujours 404. */
async function allRoutesStatus(who, trackId, commentId) {
  return [
    (await like(who, trackId)).status,
    (await unlike(who, trackId)).status,
    (await comments(who, trackId)).status,
    (await comment(who, trackId, "test")).status,
    (await removeComment(who, trackId, commentId)).status,
  ];
}

test("piste privée : un inconnu ou un ami sans partage reçoit 404 partout ; rien n'est créé", async () => {
  const trackId = await createTrack(alice, "Privée");
  const { body: c } = await comment(alice, trackId, "note perso");
  assert.deepEqual(await allRoutesStatus(carol, trackId, c.id), [404, 404, 404, 404, 404]);
  assert.deepEqual(await allRoutesStatus(bob, trackId, c.id), [404, 404, 404, 404, 404]);
  assert.equal(await Like.countDocuments({ trackId }), 0);
  assert.equal(await Comment.countDocuments({ trackId }), 1);
});

test("piste partagée : l'ami peut aimer et commenter ; après révocation, 404 partout", async () => {
  const trackId = await createTrack(alice, "Partagée", { sharedWith: [bob.id] });
  assert.equal((await like(bob, trackId)).status, 200);
  const { status, body: c } = await comment(bob, trackId, "Merci du partage");
  assert.equal(status, 201);
  assert.equal((await comments(bob, trackId)).status, 200);

  assert.equal((await api("DELETE", `/api/tracks/${trackId}/shares/${bob.id}`, alice.token)).status, 204);
  assert.deepEqual(await allRoutesStatus(bob, trackId, c.id), [404, 404, 404, 404, 404]);
  // La propriétaire voit toujours le like et le commentaire de Bob, et peut le supprimer.
  assert.deepEqual((await comments(alice, trackId)).body.items.map((x) => x.text), ["Merci du partage"]);
  assert.equal((await removeComment(alice, trackId, c.id)).status, 204);
});

test("piste publique : tout utilisateur connecté ; redevenue privée → 404", async () => {
  const trackId = await createTrack(alice, "Publique", { visibility: "public" });
  assert.equal((await like(carol, trackId)).status, 200);
  const { body: c } = await comment(carol, trackId, "Top");
  await api("PATCH", `/api/tracks/${trackId}`, alice.token, { visibility: "private" });
  assert.deepEqual(await allRoutesStatus(carol, trackId, c.id), [404, 404, 404, 404, 404]);
});

test("piste inconnue ou id mal formé → 404 ; sans JWT → 401", async () => {
  for (const id of [unknownId(), "pas-un-id"]) {
    assert.equal((await like(alice, id)).status, 404);
    assert.equal((await comments(alice, id)).status, 404);
    assert.equal((await comment(alice, id, "x")).status, 404);
  }
  const id = unknownId();
  for (const [method, url] of [
    ["PUT", `/api/tracks/${id}/like`],
    ["DELETE", `/api/tracks/${id}/like`],
    ["GET", `/api/tracks/${id}/comments`],
    ["POST", `/api/tracks/${id}/comments`],
    ["DELETE", `/api/tracks/${id}/comments/${id}`],
  ]) {
    assert.equal((await api(method, url)).status, 401);
  }
});

// ---------------------------------------------------------------- suppression de la piste

test("supprimer une piste supprime ses likes et ses commentaires (et seulement les siens)", async () => {
  const trackId = await createTrack(alice, "À supprimer", { visibility: "public" });
  const kept = await createTrack(alice, "Gardée", { visibility: "public" });
  await like(bob, trackId);
  await like(carol, trackId);
  await comment(bob, trackId, "bientôt supprimé");
  await like(bob, kept);
  await comment(bob, kept, "reste");

  assert.equal((await api("DELETE", `/api/tracks/${trackId}`, alice.token)).status, 204);
  assert.equal(await Like.countDocuments({ trackId }), 0);
  assert.equal(await Comment.countDocuments({ trackId }), 0);
  assert.equal(await Like.countDocuments({ trackId: kept }), 1);
  assert.equal(await Comment.countDocuments({ trackId: kept }), 1);
});
