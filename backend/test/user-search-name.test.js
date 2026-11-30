import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.js";

/*
 * Champ interne User.searchName (étape 3) : calculé à la création, recalculé
 * au renommage, rempli pour les anciens comptes, jamais renvoyé au client.
 */

let mongo, server, base;

async function call(method, url, { token, body } = {}) {
  const response = await fetch(base + url, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, text, body: text ? JSON.parse(text) : null };
}

async function storedSearchName(id) {
  return (await User.findById(id).select("+searchName").lean()).searchName;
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

test("la création d'un compte remplit searchName (minuscules, sans accents)", async () => {
  const { status, body } = await call("POST", "/api/auth/register", {
    body: { name: "  Élodie MARTIN ", email: "elodie@example.com", password: "motdepasse" },
  });
  assert.equal(status, 201);
  assert.equal(await storedSearchName(body.user.id), "elodie martin");
});

test("PUT /users/me recalcule searchName, sans l'exposer", async () => {
  const { body: registered } = await call("POST", "/api/auth/register", {
    body: { name: "Ancien Nom", email: "rename@example.com", password: "motdepasse" },
  });

  const { status, text, body } = await call("PUT", "/api/users/me", {
    token: registered.token,
    body: { name: "Zoé Ñuñez" },
  });
  assert.equal(status, 200);
  assert.equal(body.name, "Zoé Ñuñez");
  assert.ok(!text.includes("searchName"));
  assert.equal(await storedSearchName(registered.user.id), "zoe nunez");
});

test("searchName n'apparaît jamais : register, login, GET /users/me, toPublic()", async () => {
  const credentials = { email: "hidden@example.com", password: "motdepasse" };
  const registered = await call("POST", "/api/auth/register", {
    body: { name: "Caché", ...credentials },
  });
  const logged = await call("POST", "/api/auth/login", { body: credentials });
  const me = await call("GET", "/api/users/me", { token: logged.body.token });

  for (const response of [registered, logged, me]) {
    assert.ok(!response.text.includes("searchName"), response.text);
    assert.ok(!response.text.includes("passwordHash"));
  }

  // Même chargé explicitement, toPublic() ne le renvoie pas.
  const user = await User.findById(me.body.id).select("+searchName");
  assert.equal(user.searchName, "cache");
  assert.ok(!("searchName" in user.toPublic()));
});

test("backfillSearchNames() complète un compte inséré sans searchName", async () => {
  const { insertedId } = await User.collection.insertOne({
    name: "Ancienne Cliente Été",
    email: "ancienne@example.com",
    passwordHash: "hash-factice",
    createdAt: new Date("2020-01-01"),
  });

  assert.equal(await storedSearchName(insertedId), undefined);
  assert.equal(await User.backfillSearchNames(), 1);
  assert.equal(await storedSearchName(insertedId), "ancienne cliente ete");
  assert.equal(await User.backfillSearchNames(), 0); // plus rien à compléter
});

/**
 * Lance le vrai server.js contre la base en mémoire et attend sa ligne de
 * démarrage. Vérifie le câblage du remplissage au démarrage, pas seulement la fonction.
 */
function startRealServer(uri) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["src/server.js"], {
      env: { ...process.env, MONGODB_URI: uri, PORT: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`server.js n'a pas démarré :\n${output}`));
    }, 15000);
    const onData = (chunk) => {
      output += chunk;
      if (output.includes("Guitar Practice Cloud API")) {
        clearTimeout(timer);
        child.kill();
        resolve(output);
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", reject);
  });
}

test("au démarrage, server.js remplit searchName des comptes existants et le journalise", async () => {
  const { insertedId } = await User.collection.insertOne({
    name: "Compte Démarrage",
    email: "startup@example.com",
    passwordHash: "hash-factice",
    createdAt: new Date("2020-01-01"),
  });

  const output = await startRealServer(mongo.getUri());

  assert.match(output, /\[startup\] Noms de recherche complétés pour \d+ compte\(s\)/);
  assert.equal(await storedSearchName(insertedId), "compte demarrage");
  assert.ok(!output.includes("motdepasse"));
});
