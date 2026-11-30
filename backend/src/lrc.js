/*
 * Parseur LRC (fonctions pures, sans dépendance). Une copie TypeScript existe
 * côté Angular (frontend-starter/src/app/shared/utils/lrc.ts) pour l'aperçu en
 * direct ; les deux sont testées avec les mêmes cas. Le serveur reste la
 * référence : il reparse toujours le texte reçu.
 *
 * Format accepté :
 *   [mm:ss] / [mm:ss.x] / [mm:ss.xx] / [mm:ss.xxx] texte
 *   [00:12.00][00:45.50]Refrain      → deux entrées (une par horodatage)
 *   [ar:Artiste] [ti:Titre] …        → métadonnées ignorées
 *   [offset:+250]                    → décalage global en ms
 * Sans aucun horodatage, le texte est accepté tel quel (paroles non
 * synchronisées, timeMs = null). Dès qu'une ligne est horodatée, toutes les
 * lignes de texte doivent l'être.
 */

export const LYRICS_MAX_CHARS = 20_000;
export const LYRICS_MAX_LINES = 500;
export const LYRICS_LINE_MAX_CHARS = 200;
export const LYRICS_MAX_TIME_MS = 99 * 60_000 + 59_999;
export const OFFSET_MIN_MS = -10_000;
export const OFFSET_MAX_MS = 10_000;

// Un horodatage en tête de ligne (les espaces entre horodatages sont tolérés).
const TIMESTAMP = /^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*/;
// Balise de métadonnées : [xx:valeur] où xx est un mot (ar, ti, al, by, offset…).
const METADATA = /^\[([a-z]+):([^\]]*)\]\s*$/i;
const OFFSET_VALUE = /^\s*([+-]?\d{1,6})\s*$/;
// Caractères de contrôle interdits (la tabulation est tolérée).
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;

/** Convertit mm, ss et la fraction (1 à 3 chiffres) en millisecondes. */
function toMs(minutes, seconds, fraction = "") {
  const ms = fraction === "" ? 0 : Number(fraction.padEnd(3, "0"));
  return Number(minutes) * 60_000 + Number(seconds) * 1000 + ms;
}

/** Formate un temps en [mm:ss.xx] (centièmes), le format LRC le plus courant. */
export function formatTimestamp(timeMs) {
  const total = Math.max(0, Math.round(timeMs / 10)); // centièmes
  const minutes = Math.floor(total / 6000);
  const seconds = Math.floor((total % 6000) / 100);
  const hundredths = total % 100;
  const pad = (n) => String(n).padStart(2, "0");
  return `[${pad(minutes)}:${pad(seconds)}.${pad(hundredths)}]`;
}

/**
 * Analyse un texte LRC ou brut.
 * @param {string} text
 * @returns {{ lines: {timeMs: number|null, text: string}[], synced: boolean,
 *             offsetMs: number|null, errors: {line: number, message: string}[] }}
 *   `offsetMs` vaut null si le texte ne contient pas de balise [offset:].
 */
export function parseLrc(text) {
  const errors = [];
  if (typeof text !== "string") {
    return { lines: [], synced: false, offsetMs: null, errors: [{ line: 0, message: "Texte attendu" }] };
  }
  if (text.length > LYRICS_MAX_CHARS) {
    return {
      lines: [],
      synced: false,
      offsetMs: null,
      errors: [{ line: 0, message: `Texte trop long (${LYRICS_MAX_CHARS} caractères au plus)` }],
    };
  }

  const timed = [];
  const plain = [];
  let offsetMs = null;
  const rows = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);

  rows.forEach((raw, index) => {
    const line = index + 1;
    const row = raw.trim();
    if (row === "") return;

    if (CONTROL.test(row)) {
      errors.push({ line, message: "Caractère de contrôle interdit" });
      return;
    }

    const meta = METADATA.exec(row);
    if (meta) {
      if (meta[1].toLowerCase() === "offset") {
        const value = OFFSET_VALUE.exec(meta[2]);
        const parsed = value ? Number(value[1]) : NaN;
        if (!Number.isInteger(parsed) || parsed < OFFSET_MIN_MS || parsed > OFFSET_MAX_MS) {
          errors.push({
            line,
            message: `Décalage invalide (entier entre ${OFFSET_MIN_MS} et ${OFFSET_MAX_MS} ms)`,
          });
        } else {
          offsetMs = parsed;
        }
      }
      return; // [ar:], [ti:], [al:]… : ignorées
    }

    // Lecture des horodatages en tête de ligne.
    const times = [];
    let rest = row;
    let match;
    let invalid = false;
    while ((match = TIMESTAMP.exec(rest))) {
      const [, mm, ss, fraction] = match;
      if (Number(ss) > 59) {
        errors.push({ line, message: `Horodatage invalide « ${match[0].trim()} » (secondes de 00 à 59)` });
        invalid = true;
        break;
      }
      times.push(toMs(mm, ss, fraction));
      rest = rest.slice(match[0].length);
    }
    if (invalid) return;

    // Quelque chose qui ressemble à un horodatage mais n'en est pas un.
    if (times.length === 0 && /^\[[^\]]*\d[^\]]*\]/.test(rest)) {
      errors.push({ line, message: `Horodatage invalide « ${/^\[[^\]]*\]/.exec(rest)[0]} » (attendu [mm:ss.xx])` });
      return;
    }

    const content = rest.trim();
    if (content.length > LYRICS_LINE_MAX_CHARS) {
      errors.push({ line, message: `Ligne trop longue (${LYRICS_LINE_MAX_CHARS} caractères au plus)` });
      return;
    }

    if (times.length === 0) {
      plain.push({ line, text: content });
      return;
    }
    for (const timeMs of times) {
      if (timeMs > LYRICS_MAX_TIME_MS) {
        errors.push({ line, message: "Horodatage trop grand (99:59.999 au plus)" });
        return;
      }
    }
    // Un horodatage sans texte est conservé : c'est une pause (instrumental).
    for (const timeMs of times) timed.push({ timeMs, text: content });
  });

  const synced = timed.length > 0;
  if (synced) {
    // Mélange : chaque ligne de texte sans horodatage est signalée.
    for (const { line } of plain) {
      errors.push({ line, message: "Horodatage manquant (les autres lignes sont synchronisées)" });
    }
  }

  // Tri stable par temps (Array.prototype.sort est stable depuis ES2019).
  const lines = synced
    ? timed.sort((a, b) => a.timeMs - b.timeMs)
    : plain.map(({ text: content }) => ({ timeMs: null, text: content }));

  if (lines.length > LYRICS_MAX_LINES) {
    errors.push({ line: 0, message: `Trop de lignes (${LYRICS_MAX_LINES} au plus)` });
  }

  errors.sort((a, b) => a.line - b.line);
  return { lines, synced, offsetMs, errors };
}

/** Réécrit des lignes en texte LRC (ou brut si elles ne sont pas synchronisées). */
export function toLrc(lines) {
  return lines
    .map(({ timeMs, text }) => (timeMs === null ? text : `${formatTimestamp(timeMs)}${text}`))
    .join("\n");
}
