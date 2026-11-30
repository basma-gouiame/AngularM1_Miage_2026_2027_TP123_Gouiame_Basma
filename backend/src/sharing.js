import { Track } from "./models/Track.js";
import { Friendship } from "./models/Friendship.js";

/*
 * Règles métier du partage ciblé (étape 4), utilisées par les routes des
 * partages et par le retrait d'un ami.
 */

/**
 * Parmi `ids`, renvoie l'ensemble de ceux qui sont des amis ACCEPTÉS de `me`.
 * Une invitation en attente ne compte pas.
 * @returns {Promise<Set<string>>}
 */
export async function acceptedFriendIds(me, ids) {
  if (ids.length === 0) return new Set();
  const friendships = await Friendship.find({
    status: "accepted",
    $or: [
      { requester: me, recipient: { $in: ids } },
      { recipient: me, requester: { $in: ids } },
    ],
  })
    .select("requester recipient")
    .lean();

  return new Set(
    friendships.map((f) =>
      String(f.requester) === String(me) ? String(f.recipient) : String(f.requester),
    ),
  );
}

/**
 * Annule les partages entre deux comptes, DANS LES DEUX SENS : les pistes de
 * `a` partagées avec `b`, et celles de `b` partagées avec `a`.
 * @returns {Promise<number>} nombre de pistes modifiées
 */
export async function revokeSharesBetween(a, b) {
  const [fromA, fromB] = await Promise.all([
    Track.updateMany({ ownerId: a, sharedWith: b }, { $pull: { sharedWith: b } }),
    Track.updateMany({ ownerId: b, sharedWith: a }, { $pull: { sharedWith: a } }),
  ]);
  return fromA.modifiedCount + fromB.modifiedCount;
}
