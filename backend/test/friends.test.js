import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Friendship, sortedPair } from "../src/models/Friendship.js";
import { isObjectId, relationFor, USER_SEARCH_LIMIT } from "../src/routes/friends.js";

/*
 * Amis et recherche d'utilisateurs (étape 3), sur une base MongoDB en mémoire.
 * Chaque scénario crée ses propres comptes pour rester indépendant des autres.
 * Le helper `api` vérifie sur CHAQUE réponse qu'aucun email ni champ interne
 * n'est renvoyé.
 */

let mongo, server, base;
let counter = 0;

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
  if (!url.startsWith("/api/auth/")) {
    for (const forbidden of ["@", "email", "searchName", "passwordHash"]) {
      assert.ok(!text.includes(forbidden), `${method} ${url} expose « ${forbidden} » : ${text}`);
    }
  }
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** Crée un compte et renvoie { id, name, token }. */
async function user(name) {
  counter += 1;
  const { status, body } = await api("POST", "/api/auth/register", null, {
    name,
    email: `user${counter}@example.com`,
    password: "motdepasse",
  });
  assert.equal(status, 201);
  return { id: body.user.id, name, token: body.token };
}

const invite = (from, to) => api("POST", "/api/friends/requests", from.token, { userId: to.id });
const overview = async (who) => (await api("GET", "/api/friends", who.token)).body;
const unknownId = () => new mongoose.Types.ObjectId().toString();

async function search(who, q) {
  return api("GET", `/api/users/search?q=${encodeURIComponent(q)}`, who.token);
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Friendship.init(); // construit l'index unique avant les tests de doublons
  server = createApp().listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

// ---------------------------------------------------------------- fonctions pures

test("isObjectId : 24 caractères hexadécimaux uniquement", () => {
  assert.equal(isObjectId("507f1f77bcf86cd799439011"), true);
  assert.equal(isObjectId("abc"), false);
  assert.equal(isObjectId("507f1f77bcf86cd79943901z"), false);
  assert.equal(isObjectId(42), false);
});

test("relationFor : none, friend, request-sent, request-received", () => {
  assert.equal(relationFor(null, "me"), "none");
  assert.equal(relationFor({ status: "accepted", requester: "x" }, "me"), "friend");
  assert.equal(relationFor({ status: "pending", requester: "me" }, "me"), "request-sent");
  assert.equal(relationFor({ status: "pending", requester: "x" }, "me"), "request-received");
});

test("sortedPair donne la même paire dans les deux sens", () => {
  assert.deepEqual(sortedPair("b", "a"), { userA: "a", userB: "b" });
  assert.deepEqual(sortedPair("a", "b"), sortedPair("b", "a"));
});

test("modèle : l'index unique interdit le doublon croisé A→B puis B→A", async () => {
  const a = new mongoose.Types.ObjectId();
  const b = new mongoose.Types.ObjectId();
  await Friendship.create({ requester: a, recipient: b });
  await assert.rejects(Friendship.create({ requester: b, recipient: a }), { code: 11000 });
});

test("modèle : userA < userB est déduit automatiquement de requester / recipient", async () => {
  const [low, high] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()].sort((x, y) =>
    String(x).localeCompare(String(y)),
  );
  const f = await Friendship.create({ requester: high, recipient: low });
  assert.equal(String(f.userA), String(low));
  assert.equal(String(f.userB), String(high));
});

// ---------------------------------------------------------------- invitation

test("invitation : 201 pending, visible dans « envoyées » et « reçues »", async () => {
  const [alice, bob] = [await user("Alice"), await user("Bob")];

  const { status, body } = await invite(alice, bob);
  assert.equal(status, 201);
  assert.equal(body.status, "pending");
  assert.deepEqual(body.user, { id: bob.id, name: "Bob" });

  const a = await overview(alice);
  const b = await overview(bob);
  assert.deepEqual(a.sent.map((r) => r.user.id), [bob.id]);
  assert.deepEqual(b.received.map((r) => r.user.id), [alice.id]);
  assert.equal(a.sent[0].id, b.received[0].id);
  assert.deepEqual(a.friends, []);
  assert.deepEqual(b.friends, []);
});

test("invitation déjà envoyée → 409", async () => {
  const [alice, bob] = [await user("Alice"), await user("Bob")];
  await invite(alice, bob);
  const { status, body } = await invite(alice, bob);
  assert.equal(status, 409);
  assert.equal(body.message, "Invitation déjà envoyée");
});

test("déjà amis → 409, dans les deux sens", async () => {
  const [alice, bob] = [await user("Alice"), await user("Bob")];
  const { body } = await invite(alice, bob);
  await api("POST", `/api/friends/requests/${body.id}/accept`, bob.token);

  for (const [from, to] of [[alice, bob], [bob, alice]]) {
    const res = await invite(from, to);
    assert.equal(res.status, 409);
    assert.equal(res.body.message, "Vous êtes déjà amis");
  }
});

test("s'inviter soi-même → 400", async () => {
  const alice = await user("Alice");
  const { status, body } = await invite(alice, alice);
  assert.equal(status, 400);
  assert.equal(body.message, "Vous ne pouvez pas vous inviter vous-même");
});

test("utilisateur inconnu ou identifiant mal formé → 404 ; userId absent → 400", async () => {
  const alice = await user("Alice");
  assert.equal((await api("POST", "/api/friends/requests", alice.token, { userId: unknownId() })).status, 404);
  assert.equal((await api("POST", "/api/friends/requests", alice.token, { userId: "abc" })).status, 404);
  assert.equal((await api("POST", "/api/friends/requests", alice.token, { userId: { $ne: null } })).status, 404);
  assert.equal((await api("POST", "/api/friends/requests", alice.token, {})).status, 400);
});

test("invitation croisée : si l'autre m'a déjà invité, nous devenons amis", async () => {
  const [carol, dave] = [await user("Carol"), await user("Dave")];
  await invite(carol, dave);

  const { status, body } = await invite(dave, carol);
  assert.equal(status, 200);
  assert.equal(body.status, "accepted");
  assert.deepEqual(body.user, { id: carol.id, name: "Carol" });

  assert.deepEqual((await overview(carol)).friends, [{ id: dave.id, name: "Dave" }]);
  assert.deepEqual((await overview(dave)).friends, [{ id: carol.id, name: "Carol" }]);
  assert.deepEqual((await overview(dave)).received, []);
  assert.equal(await Friendship.countDocuments(sortedPair(carol.id, dave.id)), 1);
});

// ---------------------------------------------------------------- acceptation

test("acceptation : seul le destinataire peut accepter (expéditeur et tiers → 404)", async () => {
  const [alice, bob, eve] = [await user("Alice"), await user("Bob"), await user("Eve")];
  const { body: request } = await invite(alice, bob);
  const url = `/api/friends/requests/${request.id}/accept`;

  assert.equal((await api("POST", url, alice.token)).status, 404); // l'expéditeur
  assert.equal((await api("POST", url, eve.token)).status, 404); // un tiers
  assert.equal((await Friendship.findById(request.id)).status, "pending");

  const accepted = await api("POST", url, bob.token);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.status, "accepted");
  assert.deepEqual(accepted.body.user, { id: alice.id, name: "Alice" });
  assert.deepEqual((await overview(alice)).friends, [{ id: bob.id, name: "Bob" }]);

  // Déjà acceptée : plus rien à accepter.
  assert.equal((await api("POST", url, bob.token)).status, 404);
});

test("acceptation : invitation inconnue ou identifiant mal formé → 404", async () => {
  const bob = await user("Bob");
  assert.equal((await api("POST", `/api/friends/requests/${unknownId()}/accept`, bob.token)).status, 404);
  assert.equal((await api("POST", "/api/friends/requests/abc/accept", bob.token)).status, 404);
});

// ---------------------------------------------------------------- refus et annulation

test("refus : le destinataire supprime l'invitation (204)", async () => {
  const [alice, carol] = [await user("Alice"), await user("Carol")];
  const { body: request } = await invite(alice, carol);

  assert.equal((await api("DELETE", `/api/friends/requests/${request.id}`, carol.token)).status, 204);
  assert.deepEqual((await overview(alice)).sent, []);
  assert.deepEqual((await overview(carol)).received, []);
  // Après un refus, on peut réinviter.
  assert.equal((await invite(alice, carol)).status, 201);
});

test("annulation : l'expéditeur supprime son invitation (204)", async () => {
  const [alice, dave] = [await user("Alice"), await user("Dave")];
  const { body: request } = await invite(alice, dave);

  assert.equal((await api("DELETE", `/api/friends/requests/${request.id}`, alice.token)).status, 204);
  assert.deepEqual((await overview(dave)).received, []);
});

test("un tiers ne peut ni refuser ni annuler l'invitation d'autrui → 404", async () => {
  const [alice, dave, bob] = [await user("Alice"), await user("Dave"), await user("Bob")];
  const { body: request } = await invite(alice, dave);

  assert.equal((await api("DELETE", `/api/friends/requests/${request.id}`, bob.token)).status, 404);
  assert.ok(await Friendship.exists({ _id: request.id }));
  assert.equal((await api("DELETE", "/api/friends/requests/abc", bob.token)).status, 404);
});

test("une amitié acceptée ne se supprime pas par la route des invitations → 404", async () => {
  const [alice, bob] = [await user("Alice"), await user("Bob")];
  const { body: request } = await invite(alice, bob);
  await api("POST", `/api/friends/requests/${request.id}/accept`, bob.token);

  assert.equal((await api("DELETE", `/api/friends/requests/${request.id}`, alice.token)).status, 404);
  assert.equal((await overview(alice)).friends.length, 1);
});

// ---------------------------------------------------------------- retrait d'un ami

test("retrait : l'un ou l'autre peut retirer l'amitié (204), puis 404", async () => {
  for (const remover of ["requester", "recipient"]) {
    const [alice, bob] = [await user("Alice"), await user("Bob")];
    const { body: request } = await invite(alice, bob);
    await api("POST", `/api/friends/requests/${request.id}/accept`, bob.token);

    const [who, other] = remover === "requester" ? [alice, bob] : [bob, alice];
    assert.equal((await api("DELETE", `/api/friends/${other.id}`, who.token)).status, 204);
    assert.deepEqual((await overview(alice)).friends, []);
    assert.deepEqual((await overview(bob)).friends, []);
    assert.equal((await api("DELETE", `/api/friends/${other.id}`, who.token)).status, 404);
  }
});

test("retrait : pas ami, invitation seulement en attente, soi-même ou id mal formé → 404", async () => {
  const [alice, bob, eve] = [await user("Alice"), await user("Bob"), await user("Eve")];
  await invite(alice, bob); // en attente seulement

  assert.equal((await api("DELETE", `/api/friends/${bob.id}`, alice.token)).status, 404);
  assert.equal((await api("DELETE", `/api/friends/${eve.id}`, alice.token)).status, 404);
  assert.equal((await api("DELETE", `/api/friends/${alice.id}`, alice.token)).status, 404);
  assert.equal((await api("DELETE", "/api/friends/abc", alice.token)).status, 404);
  assert.equal((await overview(bob)).received.length, 1); // l'invitation est intacte
});

test("un tiers ne peut pas retirer l'amitié de deux autres → 404", async () => {
  const [alice, bob, eve] = [await user("Alice"), await user("Bob"), await user("Eve")];
  const { body: request } = await invite(alice, bob);
  await api("POST", `/api/friends/requests/${request.id}/accept`, bob.token);

  assert.equal((await api("DELETE", `/api/friends/${bob.id}`, eve.token)).status, 404);
  assert.equal((await overview(alice)).friends.length, 1);
});

// ---------------------------------------------------------------- recherche d'utilisateurs

test("recherche : insensible à la casse et aux accents, par début de mot", async () => {
  const me = await user("Chercheur Unique");
  await user("Élodie Martin");
  await user("ELODIE Durand");

  for (const q of ["elo", "ÉLO", "Élodie"]) {
    const { status, body } = await search(me, q);
    assert.equal(status, 200);
    const names = body.items.map((u) => u.name);
    assert.ok(names.includes("Élodie Martin"), q);
    assert.ok(names.includes("ELODIE Durand"), q);
  }

  const byLastName = (await search(me, "mart")).body.items.map((u) => u.name);
  assert.ok(byLastName.includes("Élodie Martin"));
  assert.equal((await search(me, "odie")).body.items.length, 0); // milieu de mot
});

test("recherche : chaque résultat ne contient que id, name et relation", async () => {
  const me = await user("Formateur Unique");
  await user("Format Ciblé");
  const { body } = await search(me, "format ci");
  assert.deepEqual(Object.keys(body.items[0]).sort(), ["id", "name", "relation"]);
});

test("recherche : 2 caractères minimum (après normalisation) → sinon 400", async () => {
  const me = await user("Mini Unique");
  for (const q of ["", "a", "  b  ", "é"]) {
    const { status, body } = await search(me, q);
    assert.equal(status, 400, `q=${JSON.stringify(q)}`);
    assert.equal(body.message, "Saisissez au moins 2 caractères");
  }
  assert.equal((await search(me, "ab")).status, 200);
  assert.equal((await api("GET", "/api/users/search?q=ab&q=cd", me.token)).status, 400);
});

test("recherche : saisies spéciales sans erreur ni résultat abusif", async () => {
  const me = await user("Spécial Unique");
  for (const q of [".*", "(a+)+$", "[a-z]", "\\w+", "$regex"]) {
    const { status, body } = await search(me, q);
    assert.equal(status, 200, q);
    assert.equal(body.items.length, 0, q);
  }
});

test(`recherche : ${USER_SEARCH_LIMIT} résultats au plus`, async () => {
  const me = await user("Limite Unique");
  for (let i = 0; i < USER_SEARCH_LIMIT + 3; i += 1) await user(`Xylo ${i}`);
  const { body } = await search(me, "xylo");
  assert.equal(body.items.length, USER_SEARCH_LIMIT);
});

test("recherche : je ne me trouve jamais moi-même", async () => {
  const me = await user("Narcisse Solo");
  await user("Narcisse Autre");
  const { body } = await search(me, "narcisse");
  assert.deepEqual(body.items.map((u) => u.name), ["Narcisse Autre"]);
  assert.ok(!body.items.some((u) => u.id === me.id));
});

test("recherche : relation correcte pour chaque utilisateur", async () => {
  const me = await user("Moi Relation");
  const [friend, sent, received, nobody] = [
    await user("Rel Ami"),
    await user("Rel Envoyee"),
    await user("Rel Recue"),
    await user("Rel Aucune"),
  ];

  const { body: toFriend } = await invite(me, friend);
  await api("POST", `/api/friends/requests/${toFriend.id}/accept`, friend.token);
  await invite(me, sent);
  await invite(received, me);

  const { body } = await search(me, "rel");
  const relations = Object.fromEntries(body.items.map((u) => [u.id, u.relation]));
  assert.deepEqual(relations, {
    [friend.id]: "friend",
    [sent.id]: "request-sent",
    [received.id]: "request-received",
    [nobody.id]: "none",
  });

  // Vu de l'autre côté, la relation est inversée.
  const { body: fromSent } = await search(sent, "moi rel");
  assert.equal(fromSent.items[0].relation, "request-received");
});
