/** Nombre maximal de destinataires d'un partage. */
export const SHARES_MAX = 50;

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/**
 * Valide le corps de PUT /api/tracks/:id/shares : `{ userIds: string[] }`.
 * La liste REMPLACE les partages existants ; elle peut être vide (plus aucun
 * partage). Les doublons sont retirés, les identifiants mis en minuscules.
 * La vérification « est-ce un ami accepté ? » se fait ensuite en base, dans la route.
 *
 * @param {unknown} body corps JSON reçu
 * @param {string} me identifiant de l'utilisateur connecté
 * @returns {{ value: string[] } | { error: string }}
 */
export function parseShareBody(body, me) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Corps JSON attendu : { userIds: [...] }" };
  }

  const unknown = Object.keys(body).filter((key) => key !== "userIds");
  if (unknown.length > 0) {
    return { error: `Champ(s) non accepté(s) : ${unknown.join(", ")}` };
  }

  if (!Array.isArray(body.userIds)) {
    return { error: "userIds doit être une liste d'identifiants" };
  }

  if (!body.userIds.every((id) => typeof id === "string" && OBJECT_ID.test(id))) {
    return { error: "Identifiant d'utilisateur invalide dans userIds" };
  }

  const ids = [...new Set(body.userIds.map((id) => id.toLowerCase()))];

  if (ids.length > SHARES_MAX) {
    return { error: `Partage limité à ${SHARES_MAX} personnes` };
  }
  if (ids.includes(String(me).toLowerCase())) {
    return { error: "Vous ne pouvez pas partager une piste avec vous-même" };
  }

  return { value: ids };
}

/** Middleware Express : 400 si invalide, sinon la liste est placée dans req.shareIds. */
export function validateShareBody(req, res, next) {
  const result = parseShareBody(req.body, req.auth.sub);
  if (result.error) {
    console.warn(`[shares] PUT refusé : ${result.error}`);
    return res.status(400).json({ message: result.error });
  }
  req.shareIds = result.value;
  next();
}
