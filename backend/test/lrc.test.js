import test from "node:test";
import assert from "node:assert/strict";
import {
  formatTimestamp,
  LYRICS_LINE_MAX_CHARS,
  LYRICS_MAX_CHARS,
  LYRICS_MAX_LINES,
  parseLrc,
  toLrc,
} from "../src/lrc.js";
import { parseLyricsBody } from "../src/validation/lyrics.js";

/*
 * Parseur LRC (fonctions pures). Les MÊMES cas sont rejoués côté Angular
 * (src/app/shared/utils/lrc.spec.ts) pour garder les deux copies alignées.
 */

test("horodatages : [mm:ss], [mm:ss.x], [mm:ss.xx], [mm:ss.xxx]", () => {
  const { lines, synced, errors } = parseLrc(
    "[00:01]a\n[00:02.5]b\n[00:03.25]c\n[01:04.125]d\n[00:05:50]e",
  );
  assert.deepEqual(errors, []);
  assert.equal(synced, true);
  assert.deepEqual(lines.map((l) => l.timeMs), [1000, 2500, 3250, 64125, 5500].sort((a, b) => a - b));
});

test("plusieurs horodatages sur une ligne → une entrée par horodatage, triées", () => {
  const { lines, errors } = parseLrc("[00:30.00][00:10.00]Refrain\n[00:20.00]Couplet");
  assert.deepEqual(errors, []);
  assert.deepEqual(lines, [
    { timeMs: 10000, text: "Refrain" },
    { timeMs: 20000, text: "Couplet" },
    { timeMs: 30000, text: "Refrain" },
  ]);
});

test("tri stable : deux lignes au même temps gardent leur ordre", () => {
  const { lines } = parseLrc("[00:05.00]premier\n[00:05.00]second\n[00:01.00]zéro");
  assert.deepEqual(lines.map((l) => l.text), ["zéro", "premier", "second"]);
});

test("texte brut sans horodatage accepté : timeMs = null, lignes vides ignorées", () => {
  const { lines, synced, errors } = parseLrc("Première ligne\n\n  Deuxième ligne  \r\nTroisième");
  assert.deepEqual(errors, []);
  assert.equal(synced, false);
  assert.deepEqual(lines, [
    { timeMs: null, text: "Première ligne" },
    { timeMs: null, text: "Deuxième ligne" },
    { timeMs: null, text: "Troisième" },
  ]);
});

test("métadonnées ignorées, [offset:] lu, BOM retiré, horodatage seul = pause", () => {
  const { lines, offsetMs, errors } = parseLrc("﻿[ar:Artiste]\n[ti:Titre]\n[offset:-250]\n[00:01.00]a\n[00:04.00]");
  assert.deepEqual(errors, []);
  assert.equal(offsetMs, -250);
  assert.deepEqual(lines, [
    { timeMs: 1000, text: "a" },
    { timeMs: 4000, text: "" },
  ]);
  assert.equal(parseLrc("[00:01.00]a").offsetMs, null);
});

test("erreurs signalées ligne par ligne, avec le bon numéro", () => {
  const { errors } = parseLrc(
    ["[00:01.00]ok", "sans horodatage", "[00:75.00]secondes", "[1:2]mal formé", "[offset:abc]", "[00:02.00]ok"].join("\n"),
  );
  assert.deepEqual(
    errors.map((e) => e.line),
    [2, 3, 4, 5],
  );
  assert.match(errors[0].message, /Horodatage manquant/);
  assert.match(errors[1].message, /secondes de 00 à 59/);
  assert.match(errors[2].message, /attendu \[mm:ss\.xx\]/);
  assert.match(errors[3].message, /Décalage invalide/);
});

test("limites : texte, nombre de lignes, longueur d'une ligne, caractères de contrôle", () => {
  assert.match(parseLrc("a".repeat(LYRICS_MAX_CHARS + 1)).errors[0].message, /trop long/);
  const many = Array.from({ length: LYRICS_MAX_LINES + 1 }, (_, i) => `l${i}`).join("\n");
  assert.ok(parseLrc(many).errors.some((e) => e.line === 0 && /Trop de lignes/.test(e.message)));
  const long = parseLrc(`ok\n${"x".repeat(LYRICS_LINE_MAX_CHARS + 1)}`);
  assert.deepEqual(long.errors.map((e) => e.line), [2]);
  assert.match(parseLrc("a\u0000b").errors[0].message, /contrôle/);
  assert.deepEqual(parseLrc("a\tb").errors, []); // tabulation tolérée
  assert.match(parseLrc(42).errors[0].message, /Texte attendu/);
});

test("le texte est conservé tel quel, même s'il ressemble à du HTML", () => {
  const { lines, errors } = parseLrc("<script>alert(1)</script>\n<b>gras</b>");
  assert.deepEqual(errors, []);
  assert.equal(lines[0].text, "<script>alert(1)</script>");
});

test("formatTimestamp et toLrc : aller-retour", () => {
  assert.equal(formatTimestamp(64125), "[01:04.13]");
  assert.equal(formatTimestamp(0), "[00:00.00]");
  const lrc = "[00:01.00]a\n[00:02.50]b";
  assert.equal(toLrc(parseLrc(lrc).lines), lrc);
  assert.equal(toLrc([{ timeMs: null, text: "brut" }]), "brut");
});

// ---------------------------------------------------------------- corps du PUT

test("parseLyricsBody : corps valide, décalage explicite prioritaire sur [offset:]", () => {
  const { value } = parseLyricsBody({
    text: "[offset:100]\n[00:01.00]a",
    offsetMs: -300,
    source: "  Écrites par moi  ",
    rightsConfirmed: true,
  });
  assert.equal(value.offsetMs, -300);
  assert.equal(value.source, "Écrites par moi");
  assert.equal(parseLyricsBody({ text: "[offset:100]\n[00:01.00]a", rightsConfirmed: true }).value.offsetMs, 100);
  assert.equal(parseLyricsBody({ text: "a", rightsConfirmed: true }).value.offsetMs, 0);
});

test("parseLyricsBody : droits non confirmés, champs invalides, texte vide ou erroné", () => {
  assert.match(parseLyricsBody({ text: "a" }).error, /droit/);
  assert.match(parseLyricsBody({ text: "a", rightsConfirmed: "true" }).error, /droit/);
  assert.ok(parseLyricsBody(null).error);
  assert.ok(parseLyricsBody({ text: "a", rightsConfirmed: true, hasLyrics: true }).error);
  assert.ok(parseLyricsBody({ rightsConfirmed: true }).error);
  assert.ok(parseLyricsBody({ text: "a", rightsConfirmed: true, offsetMs: 1.5 }).error);
  assert.ok(parseLyricsBody({ text: "a", rightsConfirmed: true, offsetMs: 20000 }).error);
  assert.ok(parseLyricsBody({ text: "a", rightsConfirmed: true, source: "x".repeat(201) }).error);
  assert.ok(parseLyricsBody({ text: "a", rightsConfirmed: true, source: 3 }).error);
  assert.match(parseLyricsBody({ text: "  \n ", rightsConfirmed: true }).error, /vides/);
  const invalid = parseLyricsBody({ text: "[00:01.00]a\nb", rightsConfirmed: true });
  assert.equal(invalid.error, "Paroles invalides");
  assert.deepEqual(invalid.errors.map((e) => e.line), [2]);
});
