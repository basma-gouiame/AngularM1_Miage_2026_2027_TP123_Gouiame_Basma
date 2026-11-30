import { VISIBILITIES } from "../access.js";

export const TITLE_MAX_LENGTH = 200;

/**
 * Valide le corps de PATCH /api/tracks/:id. Seuls `title` et `visibility`
 * sont modifiables : tout autre champ (ownerId, storedName…) est refusé pour
 * qu'un client ne puisse pas, par exemple, s'approprier la piste d'un autre.
 *
 * @returns {{ value: { title?: string, visibility?: string } } | { error: string }}
 */
export function parseTrackPatch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Corps JSON attendu" };
  }

  const unknown = Object.keys(body).filter((key) => key !== "title" && key !== "visibility");
  if (unknown.length > 0) {
    return { error: `Champ(s) non modifiable(s) : ${unknown.join(", ")}` };
  }

  const value = {};

  if ("title" in body) {
    if (typeof body.title !== "string" || body.title.trim() === "") {
      return { error: "Le titre doit être un texte non vide" };
    }
    if (body.title.trim().length > TITLE_MAX_LENGTH) {
      return { error: `Titre limité à ${TITLE_MAX_LENGTH} caractères` };
    }
    value.title = body.title.trim();
  }

  if ("visibility" in body) {
    if (!VISIBILITIES.includes(body.visibility)) {
      return { error: `Visibilité invalide (attendu : ${VISIBILITIES.join(" ou ")})` };
    }
    value.visibility = body.visibility;
  }

  if (Object.keys(value).length === 0) {
    return { error: "Rien à modifier : envoyer title et/ou visibility" };
  }

  return { value };
}

/** Middleware Express : 400 si invalide, sinon le résultat est placé dans req.trackPatch. */
export function validateTrackPatch(req, res, next) {
  const result = parseTrackPatch(req.body);
  if (result.error) {
    console.warn(`[tracks] PATCH refusé : ${result.error}`);
    return res.status(400).json({ message: result.error });
  }
  req.trackPatch = result.value;
  next();
}
