import express from "express";
import mongoose from "mongoose";
import { Track } from "../models/Track.js";
import { Like } from "../models/Like.js";
import { Comment, COMMENT_MAX } from "../models/Comment.js";
import { canRead } from "../access.js";
import { isObjectId } from "./friends.js";
import { notify } from "../notify.js";
import { Notification } from "../models/Notification.js";

/*
 * Likes et commentaires (dernière fonctionnalité).
 * Règles :
 *   - JWT obligatoire ;
 *   - TOUTES ces routes exigent de pouvoir lire la piste (canRead : propriétaire,
 *     publique ou partagée avec moi). Sinon 404, y compris après révocation ;
 *   - un commentaire se supprime par son auteur ou par le propriétaire de la piste ;
 *   - d'un utilisateur, seuls l'identifiant et le nom sont renvoyés.
 */

export const COMMENTS_LIMIT = 100;
export const LIKERS_LIMIT = 200;

const notFound = (res, message = "Piste inconnue") => res.status(404).json({ message });

/** Piste lisible par `me`, ou null (inconnue, mal formée ou interdite : même réponse). */
async function readableTrack(id, me) {
  if (!isObjectId(id)) return null;
  const track = await Track.findById(id).select("ownerId visibility sharedWith").lean();
  return canRead(track, me) ? track : null;
}

/** Valide le texte d'un commentaire : chaîne, espaces retirés, 1 à 500 caractères. */
export function parseCommentText(body) {
  const text = body?.text;
  if (typeof text !== "string") return { error: "Le commentaire doit être un texte" };
  const clean = text.trim();
  if (clean.length === 0) return { error: "Le commentaire est vide" };
  if (clean.length > COMMENT_MAX) return { error: `Commentaire limité à ${COMMENT_MAX} caractères` };
  return { value: clean };
}

/** Commentaire présenté au client : auteur réduit à id + nom, droit de suppression calculé. */
function toPublicComment(comment, track, me) {
  const authorId = String(comment.authorId?._id ?? comment.authorId);
  return {
    id: String(comment._id),
    text: comment.text,
    createdAt: comment.createdAt,
    author: { id: authorId, name: comment.authorId?.name ?? "Utilisateur supprimé" },
    canDelete: authorId === String(me) || String(track.ownerId) === String(me),
  };
}

/** État du like pour la réponse : compteur et « aimé par moi ». */
async function likeState(trackId, me) {
  const [likeCount, mine] = await Promise.all([
    Like.countDocuments({ trackId }),
    Like.exists({ trackId, userId: me }),
  ]);
  return { likeCount, likedByMe: Boolean(mine) };
}

/**
 * Ajoute likeCount et likedByMe à des pistes de liste, en deux requêtes pour
 * toute la page (et non une par piste).
 */
export async function withLikes(items, me) {
  if (items.length === 0) return items;
  const ids = items.map((t) => new mongoose.Types.ObjectId(t.id));
  const [counts, mine] = await Promise.all([
    Like.aggregate([{ $match: { trackId: { $in: ids } } }, { $group: { _id: "$trackId", n: { $sum: 1 } } }]),
    Like.find({ trackId: { $in: ids }, userId: me }).select("trackId").lean(),
  ]);
  const countById = new Map(counts.map((c) => [String(c._id), c.n]));
  const mineIds = new Set(mine.map((l) => String(l.trackId)));
  return items.map((t) => ({ ...t, likeCount: countById.get(t.id) ?? 0, likedByMe: mineIds.has(t.id) }));
}

/** Supprime likes et commentaires d'une piste (appelé quand la piste est supprimée). */
export async function deleteTrackSocial(trackId) {
  const [likes, comments] = await Promise.all([
    Like.deleteMany({ trackId }),
    Comment.deleteMany({ trackId }),
    Notification.deleteMany({ trackId }),
  ]);
  return likes.deletedCount + comments.deletedCount;
}

export function socialRouter(auth) {
  const router = express.Router();

  /** J'aime (idempotent : aimer deux fois ne compte qu'une fois). */
  router.put("/tracks/:id/like", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const track = await readableTrack(req.params.id, me);
      if (!track) return notFound(res);
      const result = await Like.updateOne(
        { trackId: track._id, userId: me },
        { $setOnInsert: { trackId: track._id, userId: me } },
        { upsert: true },
      );
      // Seulement au premier « j'aime » (pas à chaque clic répété).
      if (result.upsertedCount === 1) {
        await notify({ userId: track.ownerId, type: "track-liked", actorId: me, trackId: track._id });
      }
      res.json(await likeState(track._id, me));
    } catch (error) {
      // Deux « j'aime » simultanés : l'index unique refuse le second, l'état reste correct.
      if (error?.code === 11000) return res.json(await likeState(req.params.id, req.auth.sub));
      console.error("[social] Erreur de like", error);
      next(error);
    }
  });

  /** Je n'aime plus (idempotent). */
  router.delete("/tracks/:id/like", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const track = await readableTrack(req.params.id, me);
      if (!track) return notFound(res);
      await Like.deleteOne({ trackId: track._id, userId: me });
      res.json(await likeState(track._id, me));
    } catch (error) {
      console.error("[social] Erreur de retrait de like", error);
      next(error);
    }
  });

  /**
   * Qui a aimé ma piste : PROPRIÉTAIRE UNIQUEMENT (la piste est cherchée avec
   * ownerId : moi). Tout autre utilisateur reçoit 404, même sur une piste
   * publique qu'il peut lire. Du plus récent au plus ancien, id + nom seulement.
   */
  router.get("/tracks/:id/likes", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res);
      const track = await Track.findOne({ _id: req.params.id, ownerId: me }).select("_id").lean();
      if (!track) {
        console.warn(`[social] Liste des likes refusée : ${req.params.id} par ${me}`);
        return notFound(res);
      }
      const likes = await Like.find({ trackId: track._id })
        .sort({ createdAt: -1, _id: -1 })
        .limit(LIKERS_LIMIT)
        .populate("userId", "name")
        .lean();
      res.json({
        items: likes
          // Un compte supprimé laisse une référence vide : on l'ignore.
          .filter((like) => like.userId)
          .map((like) => ({ id: String(like.userId._id), name: like.userId.name, createdAt: like.createdAt })),
      });
    } catch (error) {
      console.error("[social] Erreur de lecture des likes", error);
      next(error);
    }
  });

  /** Commentaires d'une piste, du plus ancien au plus récent. */
  router.get("/tracks/:id/comments", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const track = await readableTrack(req.params.id, me);
      if (!track) return notFound(res);
      const comments = await Comment.find({ trackId: track._id })
        .sort({ createdAt: 1, _id: 1 })
        .limit(COMMENTS_LIMIT)
        .populate("authorId", "name")
        .lean();
      res.json({ items: comments.map((c) => toPublicComment(c, track, me)) });
    } catch (error) {
      console.error("[social] Erreur de lecture des commentaires", error);
      next(error);
    }
  });

  /** Ajouter un commentaire. */
  router.post("/tracks/:id/comments", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const track = await readableTrack(req.params.id, me);
      if (!track) return notFound(res);
      const parsed = parseCommentText(req.body);
      if (parsed.error) return res.status(400).json({ message: parsed.error });

      const created = await Comment.create({ trackId: track._id, authorId: me, text: parsed.value });
      await notify({ userId: track.ownerId, type: "track-commented", actorId: me, trackId: track._id });
      const comment = await Comment.findById(created._id).populate("authorId", "name").lean();
      console.log(`[social] Commentaire ${created.id} ajouté sur ${req.params.id} par ${me}`);
      res.status(201).json(toPublicComment(comment, track, me));
    } catch (error) {
      console.error("[social] Erreur d'ajout de commentaire", error);
      next(error);
    }
  });

  /** Supprimer un commentaire : son auteur ou le propriétaire de la piste. */
  router.delete("/tracks/:id/comments/:commentId", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const track = await readableTrack(req.params.id, me);
      if (!track || !isObjectId(req.params.commentId)) return notFound(res, "Commentaire inconnu");

      const filter = { _id: req.params.commentId, trackId: track._id };
      // Le propriétaire de la piste peut tout supprimer ; les autres, seulement les leurs.
      if (String(track.ownerId) !== String(me)) filter.authorId = me;
      const deleted = await Comment.findOneAndDelete(filter);
      if (!deleted) return notFound(res, "Commentaire inconnu");

      console.log(`[social] Commentaire ${deleted.id} supprimé par ${me}`);
      res.status(204).end();
    } catch (error) {
      console.error("[social] Erreur de suppression de commentaire", error);
      next(error);
    }
  });

  return router;
}
