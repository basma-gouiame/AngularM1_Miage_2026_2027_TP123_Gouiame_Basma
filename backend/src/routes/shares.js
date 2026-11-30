import express from "express";
import { Track } from "../models/Track.js";
import { User } from "../models/User.js";
import { isObjectId } from "./friends.js";
import { acceptedFriendIds } from "../sharing.js";
import { validateShareBody } from "../validation/shares.js";
import { notify } from "../notify.js";

/*
 * Partage ciblé d'une piste avec des amis (étape 4).
 * Règles communes :
 *   - JWT obligatoire (middleware `auth` fourni par app.js, passé route par route) ;
 *   - PROPRIÉTAIRE UNIQUEMENT : la piste est toujours cherchée avec
 *     { _id, ownerId: moi }. Pour tout autre utilisateur (destinataire du
 *     partage compris), la piste « n'existe pas » → 404 ;
 *   - seuls des amis ACCEPTÉS peuvent recevoir un partage, sinon 400 ;
 *   - d'un destinataire, on ne renvoie que son identifiant et son nom.
 */

function notFound(res, message = "Piste inconnue") {
  return res.status(404).json({ message });
}

/** Destinataires d'une piste, triés par nom. Les comptes supprimés sont ignorés. */
async function recipientsOf(ids) {
  if (ids.length === 0) return [];
  const users = await User.find({ _id: { $in: ids } })
    .select("name")
    .sort({ name: 1 })
    .lean();
  return users.map((user) => ({ id: String(user._id), name: user.name }));
}

export function sharesRouter(auth) {
  const router = express.Router();

  /** Liste des personnes avec qui la piste est partagée. */
  router.get("/tracks/:id/shares", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res);

      const track = await Track.findOne({ _id: req.params.id, ownerId: me })
        .select("sharedWith")
        .lean();
      if (!track) {
        console.warn(`[shares] Lecture des partages refusée : ${req.params.id} par ${me}`);
        return notFound(res);
      }

      const items = await recipientsOf(track.sharedWith ?? []);
      console.log(`[shares] Partages de ${req.params.id} : ${items.length} personne(s)`);
      res.json({ items });
    } catch (error) {
      console.error("[shares] Erreur de lecture des partages", error);
      next(error);
    }
  });

  /**
   * Remplace la liste des destinataires. Tout est vérifié AVANT d'écrire :
   * si un seul identifiant n'est pas un ami accepté, rien n'est modifié (400).
   */
  router.put("/tracks/:id/shares", auth, validateShareBody, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res);

      const before = await Track.findOne({ _id: req.params.id, ownerId: me }).select("sharedWith").lean();
      if (!before) {
        console.warn(`[shares] Modification des partages refusée : ${req.params.id} par ${me}`);
        return notFound(res);
      }

      const ids = req.shareIds;
      const friends = await acceptedFriendIds(me, ids);
      const notFriends = ids.filter((id) => !friends.has(id));
      if (notFriends.length > 0) {
        console.warn(`[shares] ${notFriends.length} destinataire(s) non ami(s) refusé(s) pour ${req.params.id}`);
        return res
          .status(400)
          .json({ message: "Vous ne pouvez partager une piste qu'avec vos amis" });
      }

      const track = await Track.findOneAndUpdate(
        { _id: req.params.id, ownerId: me },
        { $set: { sharedWith: ids } },
        { returnDocument: "after" },
      )
        .select("sharedWith")
        .lean();
      // Supprimée entre-temps (autre onglet) : même réponse qu'une piste inconnue.
      if (!track) return notFound(res);

      const items = await recipientsOf(track.sharedWith);
      // Seuls les NOUVEAUX destinataires sont prévenus.
      const already = new Set((before.sharedWith ?? []).map(String));
      for (const id of ids.filter((id) => !already.has(id))) {
        await notify({ userId: id, type: "track-shared", actorId: me, trackId: track._id });
      }
      console.log(`[shares] Piste ${req.params.id} partagée avec ${items.length} personne(s)`);
      res.json({ items });
    } catch (error) {
      console.error("[shares] Erreur de modification des partages", error);
      next(error);
    }
  });

  /** Révoque le partage avec une personne : son accès suivant renverra 404. */
  router.delete("/tracks/:id/shares/:userId", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const { id, userId } = req.params;
      if (!isObjectId(id)) return notFound(res);

      if (!(await Track.exists({ _id: id, ownerId: me }))) {
        console.warn(`[shares] Révocation refusée : ${id} par ${me}`);
        return notFound(res);
      }
      if (!isObjectId(userId)) return notFound(res, "Partage inconnu");

      const result = await Track.updateOne(
        { _id: id, ownerId: me, sharedWith: userId },
        { $pull: { sharedWith: userId } },
      );
      if (result.modifiedCount === 0) {
        console.warn(`[shares] Révocation sans effet : ${id} n'est pas partagée avec ${userId}`);
        return notFound(res, "Partage inconnu");
      }

      console.log(`[shares] Partage de ${id} révoqué pour ${userId}`);
      res.status(204).end();
    } catch (error) {
      console.error("[shares] Erreur de révocation", error);
      next(error);
    }
  });

  return router;
}
