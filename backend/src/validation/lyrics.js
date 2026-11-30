import { OFFSET_MAX_MS, OFFSET_MIN_MS, parseLrc } from "../lrc.js";

export const SOURCE_MAX_CHARS = 200;
const ALLOWED = ["text", "offsetMs", "source", "rightsConfirmed"];

/**
 * Valide le corps de PUT /api/tracks/:id/lyrics :
 *   { text: string, offsetMs?: integer, source?: string, rightsConfirmed: true }
 * Le texte est reparsé ici : le serveur ne fait jamais confiance aux lignes
 * qu'aurait pu calculer le client.
 *
 * @returns {{ value: { lines, offsetMs, source } }
 *         | { error: string, errors?: {line: number, message: string}[] }}
 */
export function parseLyricsBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Corps JSON attendu" };
  }

  const unknown = Object.keys(body).filter((key) => !ALLOWED.includes(key));
  if (unknown.length > 0) {
    return { error: `Champ(s) non accepté(s) : ${unknown.join(", ")}` };
  }

  if (body.rightsConfirmed !== true) {
    return { error: "Vous devez confirmer avoir le droit d'utiliser ces paroles" };
  }

  if (typeof body.text !== "string") {
    return { error: "Le texte des paroles est requis" };
  }

  let source = "";
  if (body.source !== undefined && body.source !== null) {
    if (typeof body.source !== "string") return { error: "La source doit être un texte" };
    source = body.source.trim();
    if (source.length > SOURCE_MAX_CHARS) {
      return { error: `Source limitée à ${SOURCE_MAX_CHARS} caractères` };
    }
  }

  if (body.offsetMs !== undefined && body.offsetMs !== null) {
    if (
      !Number.isInteger(body.offsetMs) ||
      body.offsetMs < OFFSET_MIN_MS ||
      body.offsetMs > OFFSET_MAX_MS
    ) {
      return { error: `Décalage invalide (entier entre ${OFFSET_MIN_MS} et ${OFFSET_MAX_MS} ms)` };
    }
  }

  const parsed = parseLrc(body.text);
  if (parsed.errors.length > 0) {
    return { error: "Paroles invalides", errors: parsed.errors };
  }
  if (parsed.lines.length === 0) {
    return { error: "Les paroles sont vides" };
  }

  return {
    value: {
      lines: parsed.lines,
      // Priorité au champ explicite, puis à la balise [offset:], sinon 0.
      offsetMs: body.offsetMs ?? parsed.offsetMs ?? 0,
      source,
    },
  };
}

/** Middleware Express : 400 (avec les erreurs ligne par ligne) ou req.lyrics. */
export function validateLyricsBody(req, res, next) {
  const result = parseLyricsBody(req.body);
  if (result.error) {
    console.warn(
      `[lyrics] PUT refusé : ${result.error}${result.errors ? ` (${result.errors.length} erreur(s))` : ""}`,
    );
    return res
      .status(400)
      .json({ message: result.error, ...(result.errors ? { errors: result.errors } : {}) });
  }
  req.lyrics = result.value;
  next();
}
