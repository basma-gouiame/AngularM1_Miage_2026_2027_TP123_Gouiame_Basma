import mongoose from "mongoose";
import { VISIBILITIES } from "../access.js";

/*
 * Performance (bloc B) : une vidéo play-back (image de la caméra + musique de
 * la piste) enregistrée par un utilisateur. Le fichier reste sur le disque du
 * serveur ; storedName n'est jamais renvoyé au client.
 * Pour la lire, il faut avoir accès à la performance ET à sa piste
 * (canReadPerformance dans access.js).
 */
const schema = new mongoose.Schema(
  {
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    trackId: { type: mongoose.Schema.Types.ObjectId, ref: "Track", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    storedName: { type: String, required: true, select: false },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    durationMs: { type: Number, required: true, min: 1 },
    visibility: {
      type: String,
      enum: { values: VISIBILITIES, message: "Visibilité invalide" },
      default: "private",
    },
  },
  { timestamps: true },
);

// « Mes enregistrements » triés par date.
schema.index({ ownerId: 1, createdAt: -1 });

/** Objet sûr pour le client (sans storedName). */
schema.methods.toPublic = function () {
  return {
    id: this.id,
    ownerId: String(this.ownerId),
    trackId: String(this.trackId?._id ?? this.trackId),
    title: this.title,
    mimeType: this.mimeType,
    size: this.size,
    durationMs: this.durationMs,
    visibility: this.visibility ?? "private",
    createdAt: this.createdAt,
  };
};

export const Performance = mongoose.model("Performance", schema);
