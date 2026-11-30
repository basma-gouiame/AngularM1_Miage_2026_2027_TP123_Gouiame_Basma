import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import path from "node:path";
import crypto from "node:crypto";
import { Performance } from "../models/Performance.js";
import { Track } from "../models/Track.js";
import { accessFilter, canRead, canReadPerformance } from "../access.js";
import { isObjectId } from "./friends.js";
import {
  baseMimeType,
  matchesSignature,
  PERFORMANCES_DIR,
  readHeader,
  removePerformanceFile,
  VIDEO_TYPES,
} from "../performance-storage.js";
import { parsePerformanceFields, parsePerformancePatch } from "../validation/performance.js";

/*
 * Performances (bloc B) : vidéos play-back enregistrées par les utilisateurs.
 * Règles :
 *   - JWT obligatoire ; auth passe AVANT Multer : sans JWT, rien n'est écrit ;
 *   - lecture (GET, media) : canReadPerformance (piste lisible ET propriétaire
 *     ou performance publique) ; tout refus répond 404 ;
 *   - écriture (PATCH) : propriétaire ET piste encore lisible ;
 *   - suppression : propriétaire (même s'il n'a plus accès à la piste : il
 *     doit pouvoir effacer ses propres données) ;
 *   - tout envoi refusé supprime le fichier déjà écrit sur disque.
 */

export const PERFORMANCE_MAX_BYTES = 50 * 1024 * 1024;
export const PERFORMANCE_QUOTA_BYTES = 500 * 1024 * 1024;
const LIST_DEFAULT = 6;
const LIST_MAX = 20;

const notFound = (res, message = "Enregistrement inconnu") => res.status(404).json({ message });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, PERFORMANCES_DIR),
    // Nom aléatoire : jamais le nom fourni par le client.
    filename: (_req, file, cb) => {
      const ext = baseMimeType(file.mimetype) === "video/mp4" ? ".mp4" : ".webm";
      cb(null, crypto.randomUUID() + ext);
    },
  }),
  limits: { fileSize: PERFORMANCE_MAX_BYTES, files: 1, fields: 10 },
  fileFilter: (_req, file, cb) => {
    if (VIDEO_TYPES.includes(baseMimeType(file.mimetype))) return cb(null, true);
    const error = new Error("Format vidéo non accepté (WebM ou MP4)");
    error.code = "BAD_VIDEO_TYPE";
    return cb(error);
  },
});

/** Multer avec des erreurs traduites en réponses claires (413 pour la taille). */
function receiveVideo(req, res, next) {
  upload.single("video")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      console.warn(`[performances] Vidéo trop volumineuse refusée pour ${req.auth.sub}`);
      return res.status(413).json({ message: "Vidéo trop volumineuse (50 Mo au plus)" });
    }
    console.warn(`[performances] Envoi refusé : ${error.message}`);
    return res.status(400).json({ message: error.message });
  });
}

/** Piste réduite aux champs utiles à la règle d'accès. */
const loadTrack = (id) => Track.findById(id).select("ownerId visibility sharedWith title").lean();

/** Performance + piste, ou null si `me` ne peut pas la lire. */
async function readable(id, me, { withFile = false } = {}) {
  if (!isObjectId(id)) return null;
  const performance = await Performance.findById(id).select(withFile ? "+storedName" : "");
  if (!performance) return null;
  const track = await loadTrack(performance.trackId);
  return canReadPerformance(performance, track, me) ? { performance, track } : null;
}

export function performancesRouter(auth, { quotaBytes } = {}) {
  quotaBytes ??= PERFORMANCE_QUOTA_BYTES;
  const router = express.Router();

  /** Envoi d'une vidéo play-back. */
  router.post("/performances", auth, receiveVideo, async (req, res, next) => {
    const file = req.file;
    // Tout refus après l'écriture du fichier passe par ici : on le supprime.
    const reject = async (status, message) => {
      await removePerformanceFile(file?.filename);
      console.warn(`[performances] Envoi refusé (${status}) : ${message}`);
      return res.status(status).json({ message });
    };

    try {
      const me = req.auth.sub;
      if (!file) return reject(400, "Fichier vidéo requis (champ « video »)");

      const fields = parsePerformanceFields(req.body);
      if (fields.error) return reject(fields.status ?? 400, fields.error);

      const mimeType = baseMimeType(file.mimetype);
      const header = await readHeader(path.join(PERFORMANCES_DIR, file.filename));
      if (!matchesSignature(header, mimeType)) {
        return reject(400, "Le contenu du fichier ne correspond pas à une vidéo WebM ou MP4");
      }

      // Droit sur la piste : il faut pouvoir la lire (même règle que l'audio).
      const track = await loadTrack(fields.value.trackId);
      if (!canRead(track, me)) return reject(404, "Piste inconnue");

      // Quota : somme de mes vidéos déjà enregistrées + celle-ci.
      const [usage] = await Performance.aggregate([
        { $match: { ownerId: new mongoose.Types.ObjectId(me) } },
        { $group: { _id: null, total: { $sum: "$size" } } },
      ]);
      if ((usage?.total ?? 0) + file.size > quotaBytes) {
        return reject(413, `Quota dépassé : ${Math.round(quotaBytes / 1024 / 1024)} Mo d'enregistrements au plus par utilisateur`);
      }

      const performance = await Performance.create({
        ownerId: me,
        trackId: fields.value.trackId,
        title: fields.value.title || `Play-back — ${track.title}`.slice(0, 120),
        storedName: file.filename,
        mimeType,
        size: file.size,
        durationMs: fields.value.durationMs,
        visibility: fields.value.visibility,
      });
      console.log(`[performances] Enregistrement ${performance.id} créé par ${me} (${file.size} o)`);
      res.status(201).json({ ...performance.toPublic(), trackTitle: track.title });
    } catch (error) {
      console.error("[performances] Erreur d'envoi", error);
      await removePerformanceFile(file?.filename);
      next(error);
    }
  });

  /** Mes enregistrements, paginés, dont la piste m'est encore lisible. */
  router.get("/performances", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const page = Math.max(1, Math.trunc(Number(req.query.page)) || 1);
      const limit = Math.min(LIST_MAX, Math.max(1, Math.trunc(Number(req.query.limit)) || LIST_DEFAULT));

      // Pistes de mes enregistrements que je peux encore lire (règle appliquée dans la requête).
      const trackIds = await Performance.distinct("trackId", { ownerId: me });
      const readableTracks = await Track.find({ $and: [{ _id: { $in: trackIds } }, accessFilter(me)] })
        .select("title")
        .lean();
      const titles = new Map(readableTracks.map((t) => [String(t._id), t.title]));
      const filter = { ownerId: me, trackId: { $in: readableTracks.map((t) => t._id) } };

      const [items, total] = await Promise.all([
        Performance.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
        Performance.countDocuments(filter),
      ]);

      res.json({
        items: items.map((p) => ({ ...p.toPublic(), trackTitle: titles.get(String(p.trackId)) ?? "" })),
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
      });
    } catch (error) {
      console.error("[performances] Erreur de lecture de la liste", error);
      next(error);
    }
  });

  /** Métadonnées d'un enregistrement. */
  router.get("/performances/:id", auth, async (req, res, next) => {
    try {
      const found = await readable(req.params.id, req.auth.sub);
      if (!found) return notFound(res);
      res.json({ ...found.performance.toPublic(), trackTitle: found.track.title });
    } catch (error) {
      console.error("[performances] Erreur de lecture", error);
      next(error);
    }
  });

  /** Renommer ou changer la visibilité (propriétaire, piste encore lisible). */
  router.patch("/performances/:id", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const found = await readable(req.params.id, me);
      if (!found || String(found.performance.ownerId) !== me) return notFound(res);

      const patch = parsePerformancePatch(req.body);
      if (patch.error) return res.status(400).json({ message: patch.error });

      Object.assign(found.performance, patch.value);
      await found.performance.save();
      console.log(`[performances] Enregistrement ${found.performance.id} modifié`);
      res.json({ ...found.performance.toPublic(), trackTitle: found.track.title });
    } catch (error) {
      console.error("[performances] Erreur de modification", error);
      next(error);
    }
  });

  /** Suppression : document puis fichier (propriétaire uniquement). */
  router.delete("/performances/:id", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res);
      const deleted = await Performance.findOneAndDelete({ _id: req.params.id, ownerId: me }).select(
        "+storedName",
      );
      if (!deleted) return notFound(res);
      await removePerformanceFile(deleted.storedName);
      console.log(`[performances] Enregistrement ${deleted.id} supprimé par ${me}`);
      res.status(204).end();
    } catch (error) {
      console.error("[performances] Erreur de suppression", error);
      next(error);
    }
  });

  /** La vidéo elle-même, avec la même règle que les métadonnées. */
  router.get("/performances/:id/media", auth, async (req, res, next) => {
    try {
      const found = await readable(req.params.id, req.auth.sub, { withFile: true });
      if (!found) return notFound(res);
      const { performance } = found;
      res.type(performance.mimeType);
      res.sendFile(path.join(PERFORMANCES_DIR, path.basename(performance.storedName)), (error) => {
        if (error) {
          console.error(`[performances] Erreur d'envoi de la vidéo ${performance.id}`, error);
          if (!res.headersSent) notFound(res);
        }
      });
    } catch (error) {
      console.error("[performances] Erreur de préparation de la vidéo", error);
      next(error);
    }
  });

  return router;
}
