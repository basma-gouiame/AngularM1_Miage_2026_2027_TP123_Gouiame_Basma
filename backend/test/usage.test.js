import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Track } from "../src/models/Track.js";
import { Performance } from "../src/models/Performance.js";
import { PERFORMANCE_QUOTA_BYTES } from "../src/routes/performances.js";

/* GET /api/users/me/usage : espace réellement occupé, calculé en base. */

let mongo, server, base;
const call = async (url, token) => {
  const response = await fetch(base + url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const text = await response.text();
  assert.ok(!text.includes("@"), `email exposé : ${text}`);
  return { status: response.status, body: JSON.parse(text) };
};
async function user(name) {
  const response = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email: `${name}@usage.test`, password: "motdepasse" }),
  });
  return (await response.json());
}

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
});

test("usage : somme de MES pistes et de MES enregistrements, quota réel des enregistrements", async () => {
  const alice = await user("alice");
  const bob = await user("bob");
  const track = (ownerId, size) =>
    Track.create({ ownerId, title: "t", originalName: "t.mp3", storedName: "x.mp3", mimeType: "audio/mpeg", size });
  const t1 = await track(alice.user.id, 1000);
  await track(alice.user.id, 500);
  await track(bob.user.id, 99_999); // pas à moi
  await Performance.create({ ownerId: alice.user.id, trackId: t1.id, title: "p", storedName: "p.webm", mimeType: "video/webm", size: 250, durationMs: 1 });

  const { status, body } = await call("/api/users/me/usage", alice.token);
  assert.equal(status, 200);
  assert.deepEqual(body, {
    usedBytes: 1750,
    tracksBytes: 1500,
    performancesBytes: 250,
    performancesQuotaBytes: PERFORMANCE_QUOTA_BYTES,
  });
  assert.equal((await call("/api/users/me/usage", bob.token)).body.usedBytes, 99_999);
});

test("usage : compte vide → 0 ; sans JWT → 401", async () => {
  const carol = await user("carol");
  assert.equal((await call("/api/users/me/usage", carol.token)).body.usedBytes, 0);
  const response = await fetch(`${base}/api/users/me/usage`);
  assert.equal(response.status, 401);
});
