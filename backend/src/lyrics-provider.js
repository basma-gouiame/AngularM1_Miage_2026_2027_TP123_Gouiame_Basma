import { LYRICS_MAX_CHARS, parseLrc, toLrc } from "./lrc.js";

/*
 * Client du service public de paroles LRCLIB (étape 5b). Documentation :
 * https://lrclib.net/docs.md — `GET /api/search?track_name=&artist_name=`,
 * sans clé API ; le service demande seulement que le client s'identifie par
 * son User-Agent.
 *
 * Seul le SERVEUR appelle ce service. L'adresse est fixée ici (aucune entrée
 * utilisateur ne choisit l'hôte), seuls le titre de la piste et l'artiste
 * facultatif sont envoyés, jamais d'information sur l'utilisateur.
 * `fetch` est injecté : les tests fournissent un faux service, aucun appel
 * réseau réel n'est fait.
 */

export const LRCLIB_BASE_URL = "https://lrclib.net";
export const PROVIDER_USER_AGENT = "GuitarPracticeCloud-TP/1.0";
export const PROVIDER_TIMEOUT_MS = 5000;
/** Taille maximale de la réponse lue (20 résultats avec paroles tiennent largement). */
export const PROVIDER_MAX_BYTES = 1024 * 1024;
/** Nombre maximal de candidats renvoyés au client. */
export const PROVIDER_MAX_CANDIDATES = 5;
const TEXT_FIELD_MAX = 200;

/** Erreur du service, déjà traduite en statut HTTP et message français pour notre client. */
export class LyricsProviderError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "LyricsProviderError";
    this.status = status;
  }
}

/** Lit le corps en s'arrêtant au-delà de `maxBytes` (protège la mémoire du serveur). */
async function readLimited(response, maxBytes) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new LyricsProviderError(502, "Réponse du service de paroles trop volumineuse");
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new LyricsProviderError(502, "Réponse du service de paroles trop volumineuse");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const shortText = (value) => (typeof value === "string" ? value.slice(0, TEXT_FIELD_MAX) : "");

/**
 * Transforme un enregistrement LRCLIB en candidat, ou null s'il est
 * inutilisable : instrumental, sans texte, texte trop long, ou qui ne passe
 * pas notre parseur LRC. Les paroles synchronisées sont préférées ; si elles
 * sont invalides, on se replie sur la version texte brut.
 */
export function toCandidate(record) {
  if (!record || typeof record !== "object" || record.instrumental === true) return null;

  for (const field of ["syncedLyrics", "plainLyrics"]) {
    const text = record[field];
    if (typeof text !== "string" || text.trim() === "" || text.length > LYRICS_MAX_CHARS) continue;
    const parsed = parseLrc(text);
    if (parsed.errors.length > 0 || parsed.lines.length === 0) continue;
    return {
      id: Number.isInteger(record.id) ? record.id : null,
      trackName: shortText(record.trackName ?? record.name),
      artistName: shortText(record.artistName),
      albumName: shortText(record.albumName),
      durationSec: typeof record.duration === "number" ? Math.round(record.duration) : null,
      synced: parsed.synced,
      lineCount: parsed.lines.length,
      // Texte normalisé par NOTRE parseur : c'est lui qui pré-remplit l'éditeur.
      text: toLrc(parsed.lines),
      offsetMs: parsed.offsetMs ?? 0,
    };
  }
  return null;
}

/**
 * Garde les candidats utilisables, paroles synchronisées d'abord (ordre de
 * pertinence de LRCLIB conservé sinon), 5 au plus.
 */
export function selectCandidates(records) {
  const candidates = records.map(toCandidate).filter(Boolean);
  const synced = candidates.filter((c) => c.synced);
  const plain = candidates.filter((c) => !c.synced);
  return [...synced, ...plain].slice(0, PROVIDER_MAX_CANDIDATES);
}

/**
 * Crée le client LRCLIB.
 * @param {{ fetch?: typeof fetch, baseUrl?: string, timeoutMs?: number, maxBytes?: number }} options
 */
export function createLrclibClient({
  fetch: fetchImpl = globalThis.fetch,
  baseUrl = LRCLIB_BASE_URL,
  timeoutMs = PROVIDER_TIMEOUT_MS,
  maxBytes = PROVIDER_MAX_BYTES,
} = {}) {
  /** Un appel à /api/search ; renvoie les candidats sélectionnés. */
  async function searchOnce(trackName, artistName) {
    const params = new URLSearchParams({ track_name: trackName });
    if (artistName) params.set("artist_name", artistName);
    const url = `${baseUrl}/api/search?${params}`;

    let response;
    try {
      response = await fetchImpl(url, {
        headers: { "User-Agent": PROVIDER_USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "error", // on ne suit pas une redirection vers un autre hôte
      });
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        console.warn(`[lyrics-provider] Délai de ${timeoutMs} ms dépassé`);
        throw new LyricsProviderError(504, "Le service de paroles ne répond pas, réessayez plus tard");
      }
      console.error("[lyrics-provider] Service injoignable", error);
      throw new LyricsProviderError(502, "Service de paroles injoignable");
    }

    if (response.status === 429) {
      console.warn(
        `[lyrics-provider] Limite du service atteinte (Retry-After=${response.headers.get("retry-after") ?? "?"})`,
      );
      throw new LyricsProviderError(503, "Le service de paroles est très sollicité, réessayez dans quelques minutes");
    }
    if (response.status === 404) return [];
    if (!response.ok) {
      console.warn(`[lyrics-provider] Réponse inattendue : ${response.status}`);
      throw new LyricsProviderError(502, "Le service de paroles a renvoyé une erreur");
    }

    // Les erreurs de paramètres de LRCLIB sont en texte brut : on vérifie le type.
    if (!(response.headers.get("content-type") ?? "").includes("application/json")) {
      throw new LyricsProviderError(502, "Réponse du service de paroles illisible");
    }

    const raw = await readLimited(response, maxBytes);
    let records;
    try {
      records = JSON.parse(raw);
    } catch {
      throw new LyricsProviderError(502, "Réponse du service de paroles illisible");
    }
    if (!Array.isArray(records)) {
      throw new LyricsProviderError(502, "Réponse du service de paroles illisible");
    }
    return selectCandidates(records);
  }

  return {
    /**
     * Cherche des paroles pour un titre et un artiste facultatif. Si rien
     * n'est trouvé AVEC l'artiste, on relance une seule fois sans lui.
     * @returns {Promise<{ items: object[], artistIgnored: boolean }>}
     */
    async search({ trackName, artistName = "" }) {
      const items = await searchOnce(trackName, artistName);
      if (items.length > 0 || !artistName) return { items, artistIgnored: false };
      console.log("[lyrics-provider] Aucun résultat avec l'artiste : nouvel essai sans artiste");
      return { items: await searchOnce(trackName, ""), artistIgnored: true };
    },
  };
}

/**
 * Limiteur simple en mémoire : `max` recherches par fenêtre de `windowMs`,
 * par utilisateur. Protège le quota (partagé par IP) du service public.
 * `now` est injectable pour les tests.
 */
export function createRateLimiter({ max = 10, windowMs = 60_000, now = () => Date.now() } = {}) {
  const hits = new Map();
  return {
    /** Vrai si l'appel est autorisé (et le compte) ; faux si la limite est atteinte. */
    take(key) {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((time) => t - time < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return false;
      }
      recent.push(t);
      hits.set(key, recent);
      return true;
    },
  };
}
