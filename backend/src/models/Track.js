import mongoose from "mongoose";
import { VISIBILITIES } from "../access.js";
import { normalizeText } from "../search.js";

/*
 * Ce schéma conserve les métadonnées d'une piste. Le fichier audio lui-même
 * reste sur le disque ; storedName contient le nom technique utilisé côté
 * serveur et n'est jamais exposé par toPublic().
 */
const schema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true },
    originalName: { type: String, required: true },
    storedName: { type: String, required: true, select: false },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    // Privée par défaut. Les documents créés avant ce champ ne l'ont pas :
    // ils ne correspondent donc jamais à { visibility: "public" } et restent privés.
    visibility: {
      type: String,
      enum: { values: VISIBILITIES, message: "Visibilité invalide" },
      default: "private",
    },
    // Partage ciblé (étape 4) : amis qui peuvent lire la piste même privée.
    // Modifié uniquement par le propriétaire (routes /shares), vidé
    // automatiquement quand une amitié est retirée. Jamais renvoyé tel quel :
    // le propriétaire ne voit que le nombre (sharedCount) dans les listes.
    sharedWith: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
    // Paroles (étape 5). Exclues par défaut (select: false) : jamais chargées
    // par les listes, les récents ni la route audio. Lecture par
    // GET /tracks/:id/lyrics avec la même règle d'accès que la piste.
    lyrics: {
      type: new mongoose.Schema(
        {
          // timeMs vaut null pour des paroles non synchronisées (texte brut).
          lines: [
            new mongoose.Schema(
              { timeMs: { type: Number, default: null }, text: { type: String, default: "" } },
              { _id: false },
            ),
          ],
          offsetMs: { type: Number, default: 0 },
          source: { type: String, default: "" },
          // Date à laquelle le propriétaire a confirmé avoir le droit de les utiliser.
          rightsConfirmedAt: { type: Date, required: true },
          updatedAt: { type: Date, required: true },
        },
        { _id: false },
      ),
      select: false,
      default: undefined,
    },
    // Copie booléenne pour les listes et le filtre « avec paroles », sans
    // charger les paroles elles-mêmes. Absente des anciennes pistes = false.
    hasLyrics: { type: Boolean, default: false },
    // Copies normalisées (minuscules, sans accents) utilisées par la recherche.
    // Calculées automatiquement (hooks ci-dessous), jamais envoyées au client.
    searchTitle: { type: String, select: false },
    searchName: { type: String, select: false },
  },
  { timestamps: true },
);

/** Création ou modification par document (Track.create, save) : recalcul des champs de recherche. */
schema.pre("validate", function () {
  if (this.isNew || this.isModified("title")) this.searchTitle = normalizeText(this.title);
  if (this.isNew || this.isModified("originalName")) {
    this.searchName = normalizeText(this.originalName);
  }
});

/**
 * Modification par requête (findOneAndUpdate, utilisé par PATCH) : les hooks
 * de document ne s'exécutent pas, on complète donc la mise à jour ici dès que
 * le titre change.
 */
schema.pre("findOneAndUpdate", function () {
  const update = this.getUpdate() ?? {};
  const title = update.$set?.title ?? update.title;
  if (typeof title === "string") {
    this.setUpdate({ ...update, $set: { ...update.$set, searchTitle: normalizeText(title) } });
  }
});

/**
 * Remplit searchTitle / searchName des pistes créées avant l'étape 2. Appelé
 * au démarrage du serveur ; sans effet si tout est déjà rempli.
 * @returns {Promise<number>} nombre de pistes complétées
 */
schema.statics.backfillSearchFields = async function () {
  const missing = await this.find({
    $or: [{ searchTitle: { $exists: false } }, { searchName: { $exists: false } }],
  })
    .select("title originalName")
    .lean();

  if (missing.length === 0) return 0;

  await this.bulkWrite(
    missing.map((track) => ({
      updateOne: {
        filter: { _id: track._id },
        update: {
          $set: {
            searchTitle: normalizeText(track.title),
            searchName: normalizeText(track.originalName),
          },
        },
      },
    })),
  );
  return missing.length;
};

// Cet index accélère la liste des pistes d'un utilisateur triées par date.
schema.index({ ownerId: 1, createdAt: -1 });
// Celui-ci accélère l'onglet « Public », trié par date.
schema.index({ visibility: 1, createdAt: -1 });
// Et celui-ci l'onglet « Partagées avec moi » (index multiclé sur le tableau).
schema.index({ sharedWith: 1, createdAt: -1 });

/**
 * Convertit un document Mongoose en objet sûr pour le frontend.
 * L'identifiant MongoDB devient la propriété simple `id` attendue par Angular.
 */
schema.methods.toPublic = function () {
  console.debug(`[track-model] Préparation de la piste publique ${this.id}`);
  return {
    id: this.id,
    ownerId: String(this.ownerId),
    title: this.title,
    originalName: this.originalName,
    mimeType: this.mimeType,
    size: this.size,
    createdAt: this.createdAt,
    visibility: this.visibility ?? "private",
    // toPublic n'est utilisé que pour le propriétaire (POST, PATCH) : il voit
    // le nombre de partages, jamais la liste des identifiants.
    sharedCount: this.sharedWith?.length ?? 0,
    hasLyrics: this.hasLyrics ?? false,
  };
};

export const Track = mongoose.model("Track", schema);
