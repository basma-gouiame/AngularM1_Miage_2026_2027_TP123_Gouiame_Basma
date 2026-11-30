import mongoose from "mongoose";

/*
 * « J'aime » sur une piste : au plus un par utilisateur et par piste, garanti
 * par l'index unique sur la paire (trackId, userId).
 */
const schema = new mongoose.Schema(
  {
    trackId: { type: mongoose.Schema.Types.ObjectId, ref: "Track", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);

schema.index({ trackId: 1, userId: 1 }, { unique: true });

export const Like = mongoose.model("Like", schema);
