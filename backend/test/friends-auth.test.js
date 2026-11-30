import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";

/*
 * Protection des routes de l'étape 3 : chaque route d'amis répond 401 sans JWT
 * et avec un JWT invalide, tandis que les routes publiques (health, login,
 * register) restent accessibles sans JWT : le routeur des amis, monté sur
 * /api, ne doit pas les intercepter.
 */

let mongo, server, base;
const someId = new mongoose.Types.ObjectId().toString();

const FRIEND_ROUTES = [
  ["GET", "/api/users/search?q=al"],
  ["GET", "/api/friends"],
  ["POST", "/api/friends/requests", { userId: someId }],
  ["POST", `/api/friends/requests/${someId}/accept`],
  ["DELETE", `/api/friends/requests/${someId}`],
  ["DELETE", `/api/friends/${someId}`],
];

const INVALID_TOKENS = {
  "jeton illisible": "pas-un-jwt",
  "mauvaise signature": jwt.sign({ sub: someId }, "un-autre-secret"),
  "jeton expiré": jwt.sign(
    { sub: someId, exp: Math.floor(Date.now() / 1000) - 60 },
    process.env.JWT_SECRET || "tp1-development-secret",
  ),
};

async function call(method, url, { token, body } = {}) {
  const response = await fetch(base + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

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

for (const [method, url, body] of FRIEND_ROUTES) {
  test(`${method} ${url.split("?")[0]} → 401 sans JWT`, async () => {
    const { status, body: response } = await call(method, url, { body });
    assert.equal(status, 401);
    assert.equal(response.message, "Authentification requise");
  });

  for (const [label, token] of Object.entries(INVALID_TOKENS)) {
    test(`${method} ${url.split("?")[0]} → 401 avec un ${label}`, async () => {
      const { status, body: response } = await call(method, url, { token, body });
      assert.equal(status, 401);
      assert.equal(response.message, "Jeton invalide ou expiré");
    });
  }
}

test("GET /api/health reste accessible sans JWT", async () => {
  const { status, body } = await call("GET", "/api/health");
  assert.equal(status, 200);
  assert.equal(body.status, "ok");
});

test("POST /api/auth/register et /api/auth/login restent accessibles sans JWT", async () => {
  const credentials = { email: "public@example.com", password: "motdepasse" };

  const registered = await call("POST", "/api/auth/register", {
    body: { name: "Public", ...credentials },
  });
  assert.equal(registered.status, 201);

  const logged = await call("POST", "/api/auth/login", { body: credentials });
  assert.equal(logged.status, 200);
  assert.ok(logged.body.token);

  // Mauvais mot de passe : 401 « Identifiants incorrects », et non le 401 du middleware auth.
  const wrong = await call("POST", "/api/auth/login", {
    body: { ...credentials, password: "mauvais-mdp" },
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.message, "Identifiants incorrects");
});

test("avec un JWT valide, les routes d'amis répondent (plus de 401)", async () => {
  const { body } = await call("POST", "/api/auth/login", {
    body: { email: "public@example.com", password: "motdepasse" },
  });
  const { status } = await call("GET", "/api/friends", { token: body.token });
  assert.equal(status, 200);
});
