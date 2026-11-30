/*
 * Recherche de pistes par préfixe de mot, insensible à la casse et aux accents.
 *
 * Principe : on stocke une copie normalisée du titre (searchTitle) et du nom de
 * fichier (searchName), puis on normalise la saisie de la même façon. La saisie
 * est ÉCHAPPÉE avant d'être placée dans une expression régulière : « .*( »
 * cherche littéralement ces caractères, sans erreur et sans tout renvoyer.
 */

/** Longueur maximale prise en compte pour une recherche. */
export const QUERY_MAX_LENGTH = 100;

/** Nombre maximal de mots pris en compte (chacun doit correspondre). */
export const QUERY_MAX_TERMS = 5;

/**
 * Minuscules, sans accents (é → e, Ç → c), ligatures œ/æ développées, espaces
 * multiples réduits. NFD sépare la lettre de son accent, que l'on retire ensuite.
 */
export function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/\s+/g, " ")
    .trim();
}

/** Échappe tous les caractères spéciaux des expressions régulières. */
export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
}

/**
 * Regex « un mot commence par `term` ». Le motif ne contient qu'un groupe
 * simple et un littéral échappé : aucune répétition imbriquée, donc pas de
 * ReDoS (temps de recherche linéaire).
 */
export function wordPrefixRegex(term) {
  return new RegExp(`(?:^|[^a-z0-9])${escapeRegex(term)}`);
}

/**
 * Découpe une saisie en mots normalisés, bornés en longueur et en nombre.
 * Réutilisé par la recherche de pistes et par la recherche d'utilisateurs.
 */
export function searchTerms(q) {
  return normalizeText(q)
    .slice(0, QUERY_MAX_LENGTH)
    .split(" ")
    .filter(Boolean)
    .slice(0, QUERY_MAX_TERMS);
}

/**
 * Filtre MongoDB pour la saisie `q`, ou null si elle est vide après
 * normalisation. Chaque mot doit être le début d'un mot du titre OU du nom
 * de fichier : « blu mi » trouve « Blues en Mi ».
 * Ce filtre est toujours combiné à la règle d'accès par l'appelant.
 */
export function searchFilter(q) {
  const terms = searchTerms(q);
  if (terms.length === 0) return null;

  return {
    $and: terms.map((term) => {
      const regex = wordPrefixRegex(term);
      return { $or: [{ searchTitle: regex }, { searchName: regex }] };
    }),
  };
}
