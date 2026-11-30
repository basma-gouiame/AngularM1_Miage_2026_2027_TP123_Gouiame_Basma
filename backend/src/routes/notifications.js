import express from "express";
import { Notification } from "../models/Notification.js";
import { Track } from "../models/Track.js";
import { canRead } from "../access.js";

export const NOTIFICATIONS_LIMIT = 30;

/*
 * Notifications de l'utilisateur connecté. Chacun ne voit que les siennes
 * (filtre userId : moi). D'un acteur, seuls l'id et le nom sont renvoyés ; le
 * titre d'une piste n'est renvoyé que si elle m'est encore lisible (canRead) :
 * après la révocation d'un partage, `track` vaut null.
 */
export function notificationsRouter(auth) {
  const router = express.Router();

  router.get("/notifications", auth, async (req, res, next) => {
    try {
      const me = req.auth.sub;
      const [items, unreadCount] = await Promise.all([
        Notification.find({ userId: me })
          .sort({ createdAt: -1, _id: -1 })
          .limit(NOTIFICATIONS_LIMIT)
          .populate("actorId", "name")
          .lean(),
        Notification.countDocuments({ userId: me, read: false }),
      ]);

      const trackIds = [...new Set(items.filter((n) => n.trackId).map((n) => String(n.trackId)))];
      const tracks = await Track.find({ _id: { $in: trackIds } })
        .select("ownerId visibility sharedWith title")
        .lean();
      const readable = new Map(tracks.filter((t) => canRead(t, me)).map((t) => [String(t._id), t.title]));

      res.json({
        unreadCount,
        items: items.map((n) => {
          const trackId = n.trackId ? String(n.trackId) : null;
          return {
            id: String(n._id),
            type: n.type,
            read: n.read,
            createdAt: n.createdAt,
            actor: { id: String(n.actorId?._id ?? n.actorId), name: n.actorId?.name ?? "Utilisateur supprimé" },
            track: trackId && readable.has(trackId) ? { id: trackId, title: readable.get(trackId) } : null,
          };
        }),
      });
    } catch (error) {
      console.error("[notifications] Erreur de lecture", error);
      next(error);
    }
  });

  /** Tout marquer comme lu. */
  router.post("/notifications/read", auth, async (req, res, next) => {
    try {
      const result = await Notification.updateMany({ userId: req.auth.sub, read: false }, { $set: { read: true } });
      console.log(`[notifications] ${result.modifiedCount} notification(s) lue(s) par ${req.auth.sub}`);
      res.json({ unreadCount: 0 });
    } catch (error) {
      console.error("[notifications] Erreur de mise à jour", error);
      next(error);
    }
  });

  return router;
}
