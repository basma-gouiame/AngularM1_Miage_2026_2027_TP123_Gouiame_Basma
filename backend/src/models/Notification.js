import mongoose from "mongoose";

export const NOTIFICATION_TYPES = [
  "friend-request",
  "friend-accepted",
  "track-shared",
  "track-liked",
  "track-commented",
];

/*
 * Notification dans l'application : `userId` la reçoit, `actorId` en est
 * l'auteur, `trackId` (facultatif) la piste concernée.
 */
const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    trackId: { type: mongoose.Schema.Types.ObjectId, ref: "Track" },
    read: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// « Mes 30 dernières notifications » et le compteur de non lues.
schema.index({ userId: 1, createdAt: -1 });

export const Notification = mongoose.model("Notification", schema);
