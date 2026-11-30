import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";
import { Notification } from "../src/models/Notification.js";
import { notify } from "../src/notify.js";
import { NOTIFICATIONS_LIMIT } from "../src/routes/notifications.js";

/*
 * Notifications dans l'application, sur une base MongoDB en mémoire.
 * Chaque scénario crée ses propres comptes. Le helper `api` vérifie qu'aucune
 * réponse n'expose d'email ni de champ interne.
 */

let mongo, server, base;
let counter = 0;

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
    for (const forbidden of ["@", "email", "passwordHash", "storedName"]) {
      assert.ok(!text.includes(forbidden), `${method} ${url} expose « ${forbidden} » : ${text}`);
    }
  }
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function user(name) {
  counter += 1;
  const { body } = await api("POST", "/api/auth/register", null, {
    name,
    email: `notif${counter}@example.com`,
    password: "motdepasse",
  });
  return { id: body.user.id, name, token: body.token };
}

const invite = (from, to) => api("POST", "/api/friends/requests", from.token, { userId: to.id });
async function makeFriends(a, b) {
  const sent = await invite(a, b);
  await api("POST", `/api/friends/requests/${sent.body.id}/accept`, b.token);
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
const inbox = async (who) => (await api("GET", "/api/notifications", who.token)).body;
const summary = (body) => body.items.map((n) => `${n.type}:${n.actor.name}${n.track ? `:${n.track.title}` : ""}`);

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

// ---------------------------------------------------------------- notify()

test("notify : rien pour ses propres actions ; une erreur n'est jamais propagée", async (t) => {
  const id = new mongoose.Types.ObjectId();
  assert.equal(await notify({ userId: id, type: "track-liked", actorId: id }), false);
  t.mock.method(Notification, "create", async () => {
    throw new Error("panne simulée");
  });
  assert.equal(await notify({ userId: id, type: "track-liked", actorId: new mongoose.Types.ObjectId() }), false);
});

// ---------------------------------------------------------------- création au moment de l'action

test("invitation → friend-request chez le destinataire ; acceptation → friend-accepted chez l'expéditeur", async () => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  const sent = await invite(bob, alice);
  assert.deepEqual(summary(await inbox(alice)), ["friend-request:Bob"]);
  assert.deepEqual((await inbox(bob)).items, []); // rien pour sa propre action

  await api("POST", `/api/friends/requests/${sent.body.id}/accept`, alice.token);
  assert.deepEqual(summary(await inbox(bob)), ["friend-accepted:Alice"]);
});

test("invitation croisée : l'autre est prévenu que j'accepte", async () => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  await invite(alice, bob);
  await invite(bob, alice); // Bob accepte en invitant à son tour
  assert.deepEqual(summary(await inbox(alice)), ["friend-accepted:Bob"]);
});

test("partage → track-shared, seulement pour les NOUVEAUX destinataires", async () => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  const carol = await user("Carol");
  await makeFriends(alice, bob);
  await makeFriends(alice, carol);
  const trackId = await createTrack(alice, "Blues");

  await api("PUT", `/api/tracks/${trackId}/shares`, alice.token, { userIds: [bob.id] });
  await api("PUT", `/api/tracks/${trackId}/shares`, alice.token, { userIds: [bob.id, carol.id] });
  assert.deepEqual(summary(await inbox(bob)).filter((s) => s.startsWith("track")), ["track-shared:Alice:Blues"]);
  assert.deepEqual(summary(await inbox(carol)).filter((s) => s.startsWith("track")), ["track-shared:Alice:Blues"]);
});

test("like → track-liked au premier like seulement ; commentaire → track-commented ; rien sur sa propre piste", async () => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  const trackId = await createTrack(alice, "Bossa", { visibility: "public" });

  await api("PUT", `/api/tracks/${trackId}/like`, bob.token);
  await api("PUT", `/api/tracks/${trackId}/like`, bob.token); // répété : pas de doublon
  await api("POST", `/api/tracks/${trackId}/comments`, bob.token, { text: "Super" });
  await api("PUT", `/api/tracks/${trackId}/like`, alice.token); // sa propre piste
  await api("POST", `/api/tracks/${trackId}/comments`, alice.token, { text: "Merci" });

  assert.deepEqual(summary(await inbox(alice)), ["track-commented:Bob:Bossa", "track-liked:Bob:Bossa"]);
  assert.deepEqual((await inbox(bob)).items, []);
});

test("un échec de création de notification ne fait jamais échouer l'action principale", async (t) => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  const trackId = await createTrack(alice, "Résistante", { visibility: "public" });
  t.mock.method(Notification, "create", async () => {
    throw new Error("base des notifications indisponible");
  });

  assert.equal((await api("PUT", `/api/tracks/${trackId}/like`, bob.token)).status, 200);
  assert.equal((await api("POST", `/api/tracks/${trackId}/comments`, bob.token, { text: "Toujours là" })).status, 201);
  assert.equal((await invite(bob, alice)).status, 201);
  assert.equal(await Notification.countDocuments({ userId: alice.id }), 0);
});

// ---------------------------------------------------------------- lecture

test("GET : seulement les miennes, plus récentes d'abord, 30 au plus, unreadCount, acteur id + nom", async () => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  const trackId = await createTrack(alice, "Beaucoup", { visibility: "public" });
  const docs = Array.from({ length: NOTIFICATIONS_LIMIT + 5 }, (_, i) => ({
    userId: alice.id,
    type: "track-liked",
    actorId: bob.id,
    trackId,
    createdAt: new Date(Date.now() - (NOTIFICATIONS_LIMIT + 5 - i) * 1000),
  }));
  await Notification.insertMany(docs);
  await Notification.create({ userId: bob.id, type: "friend-request", actorId: alice.id });

  const body = await inbox(alice);
  assert.equal(body.items.length, NOTIFICATIONS_LIMIT);
  assert.equal(body.unreadCount, NOTIFICATIONS_LIMIT + 5);
  const dates = body.items.map((n) => new Date(n.createdAt).getTime());
  dates.slice(1).forEach((d, i) => assert.ok(d <= dates[i]));
  assert.deepEqual(body.items[0].actor, { id: bob.id, name: "Bob" });
  assert.deepEqual(body.items[0].track, { id: trackId, title: "Beaucoup" });
  assert.ok(body.items.every((n) => n.read === false));
  assert.deepEqual(summary(await inbox(bob)), ["friend-request:Alice"]); // Bob ne voit pas celles d'Alice
});

test("POST /read : tout marquer comme lu, seulement les miennes", async () => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  await invite(bob, alice);
  await invite(alice, await user("Dave"));
  await Notification.create({ userId: bob.id, type: "friend-request", actorId: alice.id });

  assert.deepEqual((await api("POST", "/api/notifications/read", alice.token)).body, { unreadCount: 0 });
  const after = await inbox(alice);
  assert.equal(after.unreadCount, 0);
  assert.ok(after.items.every((n) => n.read));
  assert.equal((await inbox(bob)).unreadCount, 1);
});

test("piste devenue illisible (partage révoqué) : la notification reste, sans le titre", async () => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  await makeFriends(alice, bob);
  const trackId = await createTrack(alice, "Titre secret");
  await api("PUT", `/api/tracks/${trackId}/shares`, alice.token, { userIds: [bob.id] });
  assert.equal((await inbox(bob)).items.find((n) => n.type === "track-shared").track.title, "Titre secret");

  await api("DELETE", `/api/tracks/${trackId}/shares/${bob.id}`, alice.token);
  const res = await api("GET", "/api/notifications", bob.token);
  const shared = res.body.items.find((n) => n.type === "track-shared");
  assert.equal(shared.track, null);
  assert.ok(!JSON.stringify(res.body).includes("Titre secret"));
});

test("sans JWT → 401", async () => {
  assert.equal((await api("GET", "/api/notifications")).status, 401);
  assert.equal((await api("POST", "/api/notifications/read")).status, 401);
});
