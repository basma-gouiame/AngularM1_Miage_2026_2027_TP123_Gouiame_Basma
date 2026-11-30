import express from "express";
import { Track } from "../models/Track.js";
import { canRead } from "../access.js";
import { isObjectId } from "./friends.js";
import { validateLyricsBody } from "../validation/lyrics.js";
import { LyricsProviderError } from "../lyrics-provider.js";

/** Longueur maximale de l'artiste saisi pour la recherche automatique. */
export const ARTIST_MAX_CHARS = 100;

/*
 * Paroles LRC d'une piste (étape 5).
 *   - Lecture (GET) : EXACTEMENT la règle d'accès de la piste (canRead) :
 *     les paroles ne sont jamais plus visibles que la piste.
 *   - Écriture (PUT, DELETE) : propriétaire uniquement, piste cherchée avec
 *     { _id, ownerId: moi }. Tout autre utilisateur reçoit 404.
 * Le texte est stocké tel quel : c'est l'affichage (interpolation Angular) qui
 * garantit qu'il n'est jamais interprété comme du HTML.
 */

function notFound(res, message = "Piste inconnue") {
  return res.status(404).json({ message });
}

/** Paroles telles qu'envoyées au client (rightsConfirmedAt reste interne). */
function publicLyrics(lyrics) {
  if (!lyrics) return null;
  const lines = (lyrics.lines ?? []).map(({ timeMs, text }) => ({ timeMs: timeMs ?? null, text }));
  return {
    lines,
    synced: lines.some((line) => line.timeMs !== null),
    offsetMs: lyrics.offsetMs ?? 0,
    source: lyrics.source ?? "",
    updatedAt: lyrics.updatedAt,
  };
}

export function lyricsRouter(auth, { provider, limiter } = {}) {
  const router = express.Router();

  /**
   * Recherche automatique de paroles (étape 5b) auprès du service public
   * (LRCLIB). Propriétaire uniquement, vérifié AVANT tout appel externe.
   * N'enregistre rien : le résultat pré-remplit l'éditeur, le propriétaire
   * confirme ses droits puis enregistre avec PUT.
   */
  router.get("/tracks/:id/lyrics/search", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res);

      const artist = req.query.artist ?? "";
      if (typeof artist !== "string") {
        return res.status(400).json({ message: "L'artiste doit être un texte simple" });
      }
      const artistName = artist.trim();
      if (artistName.length > ARTIST_MAX_CHARS) {
        return res.status(400).json({ message: `Artiste limité à ${ARTIST_MAX_CHARS} caractères` });
      }

      const track = await Track.findOne({ _id: req.params.id, ownerId: me }).select("title").lean();
      if (!track) {
        console.warn(`[lyrics] Recherche refusée : ${req.params.id} par ${me}`);
        return notFound(res);
      }

      if (!limiter.take(me)) {
        console.warn(`[lyrics] Trop de recherches de paroles pour ${me}`);
        res.set("Retry-After", "60");
        return res.status(429).json({ message: "Trop de recherches de paroles, réessayez dans une minute" });
      }

      const { items, artistIgnored } = await provider.search({ trackName: track.title, artistName });
      console.log(
        `[lyrics] Recherche automatique pour ${req.params.id} : ${items.length} candidat(s)${artistIgnored ? " (sans l'artiste)" : ""}`,
      );
      res.json({ items, artistIgnored, query: { trackName: track.title, artistName: artistName || null } });
    } catch (error) {
      if (error instanceof LyricsProviderError) {
        return res.status(error.status).json({ message: error.message });
      }
      console.error("[lyrics] Erreur de recherche automatique", error);
      next(error);
    }
  });

  /** Paroles + résumé de la piste (titre, propriétaire) pour l'éditeur. */
  router.get("/tracks/:id/lyrics", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res);

      const track = await Track.findById(req.params.id)
        .select("+lyrics title ownerId visibility sharedWith")
        .populate("ownerId", "name")
        .lean();

      // canRead attend ownerId sous forme d'identifiant, populate l'a remplacé.
      const ownerId = track ? String(track.ownerId?._id ?? track.ownerId) : null;
      if (!track || !canRead({ ...track, ownerId }, me)) {
        console.warn(`[lyrics] Lecture refusée ou piste inconnue : ${req.params.id} par ${me}`);
        return notFound(res);
      }

      console.log(`[lyrics] Paroles de ${req.params.id} envoyées (${track.lyrics ? "présentes" : "aucune"})`);
      res.json({
        track: {
          id: String(track._id),
          title: track.title,
          ownerId,
          ownerName: track.ownerId?.name ?? "Utilisateur supprimé",
        },
        lyrics: publicLyrics(track.lyrics),
      });
    } catch (error) {
      console.error("[lyrics] Erreur de lecture des paroles", error);
      next(error);
    }
  });

  /** Crée ou remplace les paroles (propriétaire uniquement). */
  router.put("/tracks/:id/lyrics", auth, async (req, res, next) => {
    // L'appartenance est vérifiée AVANT la validation du corps : un
    // non-propriétaire reçoit 404 même si son corps est invalide.
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res);
      if (!(await Track.exists({ _id: req.params.id, ownerId: me }))) {
        console.warn(`[lyrics] Écriture refusée : ${req.params.id} par ${me}`);
        return notFound(res);
      }
      next();
    } catch (error) {
      console.error("[lyrics] Erreur de vérification du propriétaire", error);
      next(error);
    }
  }, validateLyricsBody, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const now = new Date();
      const track = await Track.findOneAndUpdate(
        { _id: req.params.id, ownerId: me },
        {
          $set: {
            lyrics: { ...req.lyrics, rightsConfirmedAt: now, updatedAt: now },
            hasLyrics: true,
          },
        },
        { returnDocument: "after", runValidators: true },
      )
        .select("+lyrics")
        .lean();
      // Supprimée entre-temps : même réponse qu'une piste inconnue.
      if (!track) return notFound(res);

      console.log(
        `[lyrics] Paroles enregistrées pour ${req.params.id} : ${req.lyrics.lines.length} ligne(s)`,
      );
      res.json(publicLyrics(track.lyrics));
    } catch (error) {
      console.error("[lyrics] Erreur d'enregistrement des paroles", error);
      next(error);
    }
  });

  /** Supprime les paroles (propriétaire uniquement). */
  router.delete("/tracks/:id/lyrics", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res);
      if (!(await Track.exists({ _id: req.params.id, ownerId: me }))) {
        console.warn(`[lyrics] Suppression refusée : ${req.params.id} par ${me}`);
        return notFound(res);
      }

      const result = await Track.updateOne(
        { _id: req.params.id, ownerId: me, hasLyrics: true },
        { $unset: { lyrics: 1 }, $set: { hasLyrics: false } },
      );
      if (result.modifiedCount === 0) {
        return notFound(res, "Aucune parole pour cette piste");
      }

      console.log(`[lyrics] Paroles supprimées pour ${req.params.id}`);
      res.status(204).end();
    } catch (error) {
      console.error("[lyrics] Erreur de suppression des paroles", error);
      next(error);
    }
  });

  return router;
}
