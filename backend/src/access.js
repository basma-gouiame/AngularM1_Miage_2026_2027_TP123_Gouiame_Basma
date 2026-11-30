/*
 * Règle d'accès unique aux pistes. Elle existe sous deux formes qui doivent
 * rester équivalentes (un test le vérifie) :
 *   - accessFilter : filtre MongoDB, pour appliquer la règle DANS la requête ;
 *   - canRead      : prédicat JavaScript, pour un document déjà chargé.
 * Lecture autorisée si l'utilisateur est propriétaire, OU si la piste est
 * publique, OU si elle est partagée avec lui (sharedWith, étape 4).
 * Les écritures (PATCH, DELETE, partages) restent réservées au propriétaire.
 */

export const VISIBILITIES = ["private", "public"];
export const SCOPES = ["mine", "shared", "public"];

/** Filtre MongoDB des pistes lisibles par `userId`. */
export function accessFilter(userId) {
  return {
    $or: [{ ownerId: userId }, { visibility: "public" }, { sharedWith: userId }],
  };
}

/** Vrai si `userId` peut lire `track` (propriétaire, piste publique ou partagée avec lui). */
export function canRead(track, userId) {
  if (!track || !userId) return false;
  const me = String(userId);
  return (
    String(track.ownerId) === me ||
    track.visibility === "public" ||
    (Array.isArray(track.sharedWith) && track.sharedWith.some((id) => String(id) === me))
  );
}

/**
 * Filtre d'une liste selon l'onglet demandé, toujours combiné à la règle
 * d'accès : même si scopeFilter évoluait, on ne renverrait jamais une piste
 * illisible. Un scope inconnu renvoie null (la route répond 400).
 *   - mine   : mes pistes ;
 *   - shared : les pistes d'autres utilisateurs partagées avec moi ;
 *   - public : toutes les pistes publiques, y compris les miennes.
 */
export function scopeFilter(scope, userId) {
  const scoped = {
    mine: { ownerId: userId },
    shared: { sharedWith: userId, ownerId: { $ne: userId } },
    public: { visibility: "public" },
  }[scope];
  if (!scoped) return null;
  return { $and: [accessFilter(userId), scoped] };
}

/**
 * Lecture d'une performance (bloc B) : il faut pouvoir lire SA PISTE (règle
 * ci-dessus : propriétaire, publique ou partagée) ET être propriétaire de la
 * performance ou qu'elle soit publique. La vidéo contient la musique de la
 * piste : elle n'est jamais plus visible que la piste elle-même.
 */
export function canReadPerformance(performance, track, userId) {
  if (!performance || !userId || !canRead(track, userId)) return false;
  return String(performance.ownerId) === String(userId) || performance.visibility === "public";
}
