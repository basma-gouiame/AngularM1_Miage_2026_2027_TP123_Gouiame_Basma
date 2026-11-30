import mongoose from "mongoose";

export const COMMENT_MAX = 500;

/*
 * Commentaire sur une piste. Le texte est stocké tel quel (après nettoyage
 * des espaces) : c'est l'affichage, par interpolation, qui garantit qu'il
 * n'est jamais interprété comme du HTML.
 */
const schema = new mongoose.Schema(
  {
    trackId: { type: mongoose.Schema.Types.ObjectId, ref: "Track", required: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    text: { type: String, required: true, trim: true, minlength: 1, maxlength: COMMENT_MAX },
  },
  { timestamps: true },
);

// Commentaires d'une piste, du plus ancien au plus récent.
schema.index({ trackId: 1, createdAt: 1 });

export const Comment = mongoose.model("Comment", schema);
