import express from "express";
import { User } from "../models/User.js";
import { Friendship, sortedPair } from "../models/Friendship.js";
import { normalizeText, searchTerms, wordPrefixRegex } from "../search.js";
import { revokeSharesBetween } from "../sharing.js";
import { notify } from "../notify.js";

/*
 * Routes des amis et de la recherche d'utilisateurs (étape 3).
 * Règles communes :
 *   - JWT obligatoire partout (middleware `auth` fourni par app.js) ;
 *   - une ressource qui ne me concerne pas répond 404, comme si elle n'existait pas ;
 *   - seuls l'identifiant et le NOM d'un utilisateur sont renvoyés, jamais son email.
 */

export const USER_SEARCH_MIN_LENGTH = 2;
export const USER_SEARCH_LIMIT = 10;

/** Identifiant MongoDB bien formé (24 caractères hexadécimaux). */
export function isObjectId(value) {
  return typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
}

/** Relation entre moi et l'autre utilisateur d'une Friendship. */
export function relationFor(friendship, me) {
  if (!friendship) return "none";
  if (friendship.status === "accepted") return "friend";
  return String(friendship.requester) === String(me) ? "request-sent" : "request-received";
}

/** Utilisateur réduit à ce qui peut être montré : id et nom. */
function publicUser(user) {
  return { id: String(user._id), name: user.name };
}

/** Invitation présentée du point de vue de l'utilisateur connecté (`user` = l'autre). */
function requestItem(friendship, other) {
  return { id: String(friendship._id), user: publicUser(other), createdAt: friendship.createdAt };
}

function notFound(res, message = "Ressource inconnue") {
  return res.status(404).json({ message });
}

export function friendsRouter(auth) {
  const router = express.Router();
  // `auth` est passé route par route (et non avec router.use) : ce routeur est
  // monté sur /api, un router.use(auth) s'appliquerait à toute requête qui le
  // traverse, y compris des routes publiques non encore traitées.

  /** Recherche d'utilisateurs par préfixe de mot du nom, avec la relation de chacun avec moi. */
  router.get("/users/search", auth, async (req, res, next) => {
    try {
      const q = req.query.q ?? "";
      if (typeof q !== "string") {
        return res.status(400).json({ message: "La recherche doit être un texte simple" });
      }
      if (normalizeText(q).length < USER_SEARCH_MIN_LENGTH) {
        return res
          .status(400)
          .json({ message: `Saisissez au moins ${USER_SEARCH_MIN_LENGTH} caractères` });
      }

      const me = req.auth.sub;
      const users = await User.find({
        _id: { $ne: me },
        $and: searchTerms(q).map((term) => ({ searchName: wordPrefixRegex(term) })),
      })
        .sort({ name: 1 })
        .limit(USER_SEARCH_LIMIT)
        .select("name")
        .lean();

      const ids = users.map((user) => user._id);
      const relations = await Friendship.find({
        $or: [
          { requester: me, recipient: { $in: ids } },
          { recipient: me, requester: { $in: ids } },
        ],
      }).lean();

      const byOther = new Map(
        relations.map((f) => [String(f.requester) === me ? String(f.recipient) : String(f.requester), f]),
      );

      console.log(`[friends] Recherche d'utilisateurs : ${users.length} résultat(s) pour ${me}`);
      res.json({
        items: users.map((user) => ({
          ...publicUser(user),
          relation: relationFor(byOther.get(String(user._id)), me),
        })),
      });
    } catch (error) {
      console.error("[friends] Erreur de recherche d'utilisateurs", error);
      next(error);
    }
  });

  /** Mes amis, mes invitations reçues et envoyées. */
  router.get("/friends", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const all = await Friendship.find({ $or: [{ requester: me }, { recipient: me }] })
        .sort({ createdAt: -1 })
        .populate("requester", "name")
        .populate("recipient", "name")
        .lean();

      const friends = [];
      const received = [];
      const sent = [];

      for (const f of all) {
        // Un compte supprimé laisse une référence vide : on l'ignore.
        if (!f.requester || !f.recipient) continue;
        const iAmRequester = String(f.requester._id) === me;
        const other = iAmRequester ? f.recipient : f.requester;

        if (f.status === "accepted") friends.push(publicUser(other));
        else if (iAmRequester) sent.push(requestItem(f, other));
        else received.push(requestItem(f, other));
      }

      friends.sort((a, b) => a.name.localeCompare(b.name, "fr"));
      console.log(
        `[friends] Liste pour ${me} : ${friends.length} ami(s), ${received.length} reçue(s), ${sent.length} envoyée(s)`,
      );
      res.json({ friends, received, sent });
    } catch (error) {
      console.error("[friends] Erreur de lecture des amis", error);
      next(error);
    }
  });

  /**
   * Inviter un utilisateur. Si lui m'avait déjà invité (invitation croisée),
   * on accepte directement son invitation : nous devenons amis.
   */
  router.post("/friends/requests", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const userId = req.body?.userId;

      if (userId === undefined || userId === null || userId === "") {
        return res.status(400).json({ message: "userId requis" });
      }
      if (!isObjectId(userId)) return notFound(res, "Utilisateur inconnu");
      if (userId === me) {
        return res.status(400).json({ message: "Vous ne pouvez pas vous inviter vous-même" });
      }

      const other = await User.findById(userId).select("name").lean();
      if (!other) return notFound(res, "Utilisateur inconnu");

      const existing = await Friendship.findOne(sortedPair(me, userId));

      if (existing?.status === "accepted") {
        return res.status(409).json({ message: "Vous êtes déjà amis" });
      }
      if (existing && String(existing.requester) === me) {
        return res.status(409).json({ message: "Invitation déjà envoyée" });
      }
      if (existing) {
        existing.status = "accepted";
        await existing.save();
        // L'autre m'avait invité : il apprend que j'accepte.
        await notify({ userId: userId, type: "friend-accepted", actorId: me });
        console.log(`[friends] Invitation croisée : ${me} et ${userId} deviennent amis`);
        return res.json({ ...requestItem(existing, other), status: "accepted" });
      }

      const created = await Friendship.create({ requester: me, recipient: userId });
      await notify({ userId, type: "friend-request", actorId: me });
      console.log(`[friends] Invitation ${created.id} envoyée par ${me} à ${userId}`);
      res.status(201).json({ ...requestItem(created, other), status: "pending" });
    } catch (error) {
      // Deux invitations simultanées : l'index unique refuse la seconde.
      if (error?.code === 11000) {
        console.warn("[friends] Invitation en double refusée par l'index unique");
        return res.status(409).json({ message: "Une relation existe déjà avec cet utilisateur" });
      }
      console.error("[friends] Erreur d'envoi d'invitation", error);
      next(error);
    }
  });

  /** Accepter une invitation : seul son destinataire le peut. */
  router.post("/friends/requests/:id/accept", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res, "Invitation inconnue");

      const friendship = await Friendship.findOneAndUpdate(
        { _id: req.params.id, recipient: me, status: "pending" },
        { $set: { status: "accepted" } },
        { returnDocument: "after" },
      ).populate("requester", "name");

      if (!friendship || !friendship.requester) {
        console.warn(`[friends] Acceptation impossible : ${req.params.id} par ${me}`);
        return notFound(res, "Invitation inconnue");
      }

      await notify({ userId: friendship.requester._id, type: "friend-accepted", actorId: me });
      console.log(`[friends] Invitation ${friendship.id} acceptée par ${me}`);
      res.json({ ...requestItem(friendship, friendship.requester), status: "accepted" });
    } catch (error) {
      console.error("[friends] Erreur d'acceptation", error);
      next(error);
    }
  });

  /** Refuser (destinataire) ou annuler (expéditeur) une invitation en attente. */
  router.delete("/friends/requests/:id", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      if (!isObjectId(req.params.id)) return notFound(res, "Invitation inconnue");

      const deleted = await Friendship.findOneAndDelete({
        _id: req.params.id,
        status: "pending",
        $or: [{ requester: me }, { recipient: me }],
      });

      if (!deleted) {
        console.warn(`[friends] Suppression d'invitation impossible : ${req.params.id} par ${me}`);
        return notFound(res, "Invitation inconnue");
      }

      console.log(`[friends] Invitation ${deleted.id} supprimée par ${me}`);
      res.status(204).end();
    } catch (error) {
      console.error("[friends] Erreur de suppression d'invitation", error);
      next(error);
    }
  });

  /** Retirer un ami : l'un ou l'autre des deux peut le faire. */
  router.delete("/friends/:userId", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const { userId } = req.params;
      if (!isObjectId(userId) || userId === me) return notFound(res, "Ami inconnu");

      const deleted = await Friendship.findOneAndDelete({
        ...sortedPair(me, userId),
        status: "accepted",
      });

      if (!deleted) {
        console.warn(`[friends] Retrait impossible : ${me} n'est pas ami avec ${userId}`);
        return notFound(res, "Ami inconnu");
      }

      // Étape 4 : plus amis = plus de partages entre les deux comptes, dans les
      // deux sens. L'accès suivant de l'un aux pistes privées de l'autre → 404.
      const revoked = await revokeSharesBetween(me, userId);
      console.log(
        `[friends] Amitié retirée entre ${me} et ${userId} (${revoked} partage(s) annulé(s))`,
      );
      res.status(204).end();
    } catch (error) {
      console.error("[friends] Erreur de retrait d'ami", error);
      next(error);
    }
  });

  return router;
}
