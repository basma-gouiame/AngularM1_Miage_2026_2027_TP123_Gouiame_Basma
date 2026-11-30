import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { Performance } from "./models/Performance.js";

/*
 * Stockage des vidéos de performances (bloc B) : un dossier dédié, séparé des
 * pistes audio. Fonctions utilitaires : vérification des octets réels,
 * suppression sûre et nettoyage des fichiers orphelins.
 */

export const PERFORMANCES_DIR = path.resolve("data/uploads/performances");
fs.mkdirSync(PERFORMANCES_DIR, { recursive: true });

/** Types acceptés (type de base, sans les paramètres « ;codecs=… »). */
export const VIDEO_TYPES = ["video/webm", "video/mp4"];

/** Type de base d'un type MIME : "video/webm;codecs=vp9,opus" → "video/webm". */
export function baseMimeType(mimeType) {
  return String(mimeType ?? "").split(";")[0].trim().toLowerCase();
}

/**
 * Vérifie les premiers octets du fichier, et pas seulement le type déclaré :
 *   - WebM (EBML)  : 1A 45 DF A3 au début ;
 *   - MP4 (ISO BMFF) : « ftyp » aux octets 4 à 7.
 */
export function matchesSignature(header, mimeType) {
  if (!header || header.length < 8) return false;
  if (mimeType === "video/webm") {
    return header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
  }
  if (mimeType === "video/mp4") return header.subarray(4, 8).toString("latin1") === "ftyp";
  return false;
}

/** Lit les 12 premiers octets d'un fichier. */
export async function readHeader(filePath) {
  const handle = await fsPromises.open(filePath, "r");
  try {
    const buffer = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buffer, 0, 12, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Supprime un fichier vidéo ; une erreur est journalisée, jamais ignorée en silence. */
export async function removePerformanceFile(storedName) {
  if (!storedName) return;
  const filePath = path.join(PERFORMANCES_DIR, path.basename(storedName));
  try {
    await fsPromises.unlink(filePath);
    console.log(`[performances] Fichier supprimé : ${path.basename(filePath)}`);
  } catch (error) {
    if (error?.code !== "ENOENT") {
      console.error(`[performances] Fichier non supprimé : ${filePath}`, error);
    }
  }
}

/**
 * Supprime les fichiers du dossier qui ne correspondent à aucune performance
 * en base (envoi interrompu, plantage entre l'écriture et la base…). Les
 * fichiers récents (moins de `graceMs`) sont épargnés : un envoi peut être en cours.
 * @returns {Promise<number>} nombre de fichiers supprimés
 */
export async function cleanupOrphanPerformanceFiles({ graceMs = 60 * 60_000, now = Date.now() } = {}) {
  const names = await fsPromises.readdir(PERFORMANCES_DIR);
  if (names.length === 0) return 0;

  const known = new Set(
    (await Performance.find({ storedName: { $in: names } }).select("+storedName").lean()).map(
      (p) => p.storedName,
    ),
  );

  let removed = 0;
  for (const name of names) {
    if (known.has(name)) continue;
    const stat = await fsPromises.stat(path.join(PERFORMANCES_DIR, name));
    if (!stat.isFile() || now - stat.mtimeMs < graceMs) continue;
    await removePerformanceFile(name);
    removed += 1;
  }
  return removed;
}
