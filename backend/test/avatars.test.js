import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { User } from "../src/models/User.js";
import { AVATAR_MAX_BYTES, AVATARS_DIR, isImageSignature } from "../src/routes/avatars.js";

/* Photos de profil : contenu réel vérifié, une seule photo par utilisateur, JWT obligatoire. */

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 2)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.alloc(40, 3)]);

let mongo, server, base;
let counter = 0;

async function user(name) {
  counter += 1;
  const r = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email: `avatar${counter}@example.com`, password: "motdepasse" }),
  });
  const body = await r.json();
  return { id: body.user.id, token: body.token };
}

async function put(who, bytes, type = "image/png", name = "photo.png") {
  const form = new FormData();
  if (bytes) form.append("avatar", new Blob([bytes], { type }), name);
  const r = await fetch(`${base}/api/users/me/avatar`, {
    method: "PUT",
    headers: who ? { Authorization: `Bearer ${who.token}` } : {},
    body: form,
  });
  const text = await r.text();
  assert.ok(!text.includes("@") && !text.includes("avatar\""), `fuite : ${text}`);
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
const get = (who, id) => fetch(`${base}/api/users/${id}/avatar`, { headers: who ? { Authorization: `Bearer ${who.token}` } : {} });
const del = (who) => fetch(`${base}/api/users/me/avatar`, { method: "DELETE", headers: { Authorization: `Bearer ${who.token}` } });
const files = async () => (await fs.readdir(AVATARS_DIR)).sort();

test.before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  server?.close();
  const known = (await User.find({ avatar: { $exists: true } }).lean()).map((u) => u.avatar);
  await Promise.all(known.map((n) => fs.rm(path.join(AVATARS_DIR, n), { force: true })));
  await mongoose.disconnect();
  await mongo?.stop();
});

test("isImageSignature : JPEG, PNG, WebP reconnus ; contenu ou type incohérents refusés", () => {
  assert.equal(isImageSignature(JPEG, "image/jpeg"), true);
  assert.equal(isImageSignature(PNG, "image/png"), true);
  assert.equal(isImageSignature(WEBP, "image/webp"), true);
  assert.equal(isImageSignature(PNG, "image/jpeg"), false);
  assert.equal(isImageSignature(Buffer.from("<svg onload=alert(1)>......"), "image/png"), false);
  assert.equal(isImageSignature(Buffer.from([0xff]), "image/jpeg"), false);
});

test("envoi PNG → 200, hasAvatar, lecture par un autre utilisateur connecté avec le bon type", async () => {
  const alice = await user("Alice");
  const bob = await user("Bob");
  const res = await put(alice, PNG);
  assert.equal(res.status, 200);
  assert.equal(res.body.hasAvatar, true);
  assert.equal(res.body.id, alice.id);

  const image = await get(bob, alice.id);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal(image.headers.get("x-content-type-options"), "nosniff");
  assert.ok(Buffer.from(await image.arrayBuffer()).equals(PNG));
  // /users/me renvoie aussi hasAvatar, jamais le nom du fichier.
  const me = await (await fetch(`${base}/api/users/me`, { headers: { Authorization: `Bearer ${alice.token}` } })).json();
  assert.equal(me.hasAvatar, true);
  assert.ok(!("avatar" in me));
});

test("une seule photo par utilisateur : l'ancienne est supprimée du disque", async () => {
  const carol = await user("Carol");
  await put(carol, JPEG, "image/jpeg", "a.jpg");
  const first = (await User.findById(carol.id).lean()).avatar;
  await put(carol, WEBP, "image/webp", "b.webp");
  const second = (await User.findById(carol.id).lean()).avatar;
  assert.notEqual(first, second);
  const list = await files();
  assert.ok(!list.includes(first));
  assert.ok(list.includes(second));
  assert.match(second, /^[0-9a-f-]{36}\.webp$/); // nom aléatoire, pas celui du client
});

test("refus : type non image, contenu falsifié, trop gros, absent → aucun fichier ne reste", async () => {
  const dave = await user("Dave");
  const before = await files();
  assert.equal((await put(dave, Buffer.from("GIF89a......."), "image/gif", "x.gif")).status, 400);
  assert.equal((await put(dave, Buffer.from("<html>pas une image</html>"), "image/png")).status, 400);
  assert.equal((await put(dave, JPEG, "image/png")).status, 400); // octets JPEG déclarés PNG
  const big = Buffer.concat([PNG, Buffer.alloc(AVATAR_MAX_BYTES)]);
  assert.equal((await put(dave, big)).status, 413);
  assert.equal((await put(dave, null)).status, 400);
  assert.deepEqual(await files(), before);
  assert.equal((await User.findById(dave.id).lean()).avatar, undefined);
});

test("suppression : 204 puis 404 ; fichier retiré ; GET → 404", async () => {
  const erin = await user("Erin");
  await put(erin, PNG);
  const name = (await User.findById(erin.id).lean()).avatar;
  assert.equal((await del(erin)).status, 204);
  assert.ok(!(await files()).includes(name));
  assert.equal((await get(erin, erin.id)).status, 404);
  assert.equal((await del(erin)).status, 404);
});

test("GET : sans photo, inconnu, id mal formé → 404 ; sans JWT → 401 (PUT, DELETE, GET)", async () => {
  const frank = await user("Frank");
  assert.equal((await get(frank, frank.id)).status, 404);
  assert.equal((await get(frank, new mongoose.Types.ObjectId().toString())).status, 404);
  assert.equal((await get(frank, "pas-un-id")).status, 404);
  assert.equal((await get(null, frank.id)).status, 401);
  assert.equal((await put(null, PNG)).status, 401);
  assert.equal((await fetch(`${base}/api/users/me/avatar`, { method: "DELETE" })).status, 401);
});
