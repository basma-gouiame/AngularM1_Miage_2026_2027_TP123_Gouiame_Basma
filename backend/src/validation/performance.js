import { VISIBILITIES } from "../access.js";

export const PERFORMANCE_TITLE_MAX = 120;
/** 5 min (plan) + 2 s de tolérance : la durée est mesurée côté navigateur. */
export const PERFORMANCE_MAX_DURATION_MS = 5 * 60_000 + 2000;

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/**
 * Champs texte de POST /api/performances (multipart, donc des chaînes).
 * @returns {{ value: { trackId, title, durationMs, visibility } } | { error: string, status?: number }}
 */
export function parsePerformanceFields(body) {
  const { trackId, title, durationMs, visibility } = body ?? {};

  // Une piste absente ou mal formée est traitée comme inconnue (404), comme partout.
  if (typeof trackId !== "string" || !OBJECT_ID.test(trackId)) {
    return { error: "Piste inconnue", status: 404 };
  }

  const duration = Number(durationMs);
  if (!Number.isInteger(duration) || duration < 1 || duration > PERFORMANCE_MAX_DURATION_MS) {
    return { error: "Durée invalide (5 minutes au plus)" };
  }

  let cleanTitle = "";
  if (title !== undefined) {
    if (typeof title !== "string") return { error: "Le titre doit être un texte" };
    cleanTitle = title.trim();
    if (cleanTitle.length > PERFORMANCE_TITLE_MAX) {
      return { error: `Titre limité à ${PERFORMANCE_TITLE_MAX} caractères` };
    }
  }

  const vis = visibility === undefined || visibility === "" ? "private" : visibility;
  if (!VISIBILITIES.includes(vis)) {
    return { error: `Visibilité invalide (attendu : ${VISIBILITIES.join(" ou ")})` };
  }

  return { value: { trackId, title: cleanTitle, durationMs: duration, visibility: vis } };
}

/** Corps de PATCH /api/performances/:id : `title` et/ou `visibility`, rien d'autre. */
export function parsePerformancePatch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Corps JSON attendu" };
  const unknown = Object.keys(body).filter((key) => key !== "title" && key !== "visibility");
  if (unknown.length > 0) return { error: `Champ(s) non modifiable(s) : ${unknown.join(", ")}` };

  const value = {};
  if ("title" in body) {
    if (typeof body.title !== "string" || body.title.trim() === "") {
      return { error: "Le titre doit être un texte non vide" };
    }
    if (body.title.trim().length > PERFORMANCE_TITLE_MAX) {
      return { error: `Titre limité à ${PERFORMANCE_TITLE_MAX} caractères` };
    }
    value.title = body.title.trim();
  }
  if ("visibility" in body) {
    if (!VISIBILITIES.includes(body.visibility)) {
      return { error: `Visibilité invalide (attendu : ${VISIBILITIES.join(" ou ")})` };
    }
    value.visibility = body.visibility;
  }
  if (Object.keys(value).length === 0) return { error: "Rien à modifier : envoyer title et/ou visibility" };
  return { value };
}
