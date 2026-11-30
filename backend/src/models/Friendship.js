import mongoose from "mongoose";

export const FRIENDSHIP_STATUSES = ["pending", "accepted"];

/*
 * Relation entre deux utilisateurs.
 * - requester / recipient : qui a invité qui (utile tant que c'est "pending").
 * - userA / userB : la même paire, TRIÉE (userA < userB). L'index unique sur
 *   cette paire interdit d'avoir à la fois A→B et B→A : une seule relation par
 *   couple d'utilisateurs, quel que soit le sens de l'invitation.
 * Refuser, annuler ou retirer un ami supprime simplement le document.
 */
const schema = new mongoose.Schema(
  {
    requester: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    userA: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    userB: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: FRIENDSHIP_STATUSES, default: "pending" },
  },
  { timestamps: true },
);

schema.index({ userA: 1, userB: 1 }, { unique: true });
// Accélèrent « mes invitations reçues / envoyées ».
schema.index({ recipient: 1, status: 1 });
schema.index({ requester: 1, status: 1 });

/** Paire triée de deux identifiants : toujours le même ordre, quel que soit le sens. */
export function sortedPair(a, b) {
  const [first, second] = [String(a), String(b)].sort();
  return { userA: first, userB: second };
}

/** userA / userB sont toujours déduits de requester / recipient : impossible de les incohérer. */
schema.pre("validate", function () {
  if (this.requester && this.recipient) {
    const { userA, userB } = sortedPair(this.requester, this.recipient);
    this.userA = userA;
    this.userB = userB;
  }
  if (this.userA && this.userB && String(this.userA) === String(this.userB)) {
    this.invalidate("recipient", "Impossible de s'inviter soi-même");
  }
});

export const Friendship = mongoose.model("Friendship", schema);
