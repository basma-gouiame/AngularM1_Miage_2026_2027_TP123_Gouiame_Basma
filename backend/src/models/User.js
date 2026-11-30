import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { normalizeText } from "../search.js";

/*
 * Un schéma Mongoose décrit la forme des documents MongoDB et leurs règles de
 * validation. `timestamps` ajoute automatiquement createdAt et updatedAt.
 */
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    // select:false empêche de renvoyer le hash par défaut dans les requêtes.
    passwordHash: { type: String, required: true, select: false },
    // Nom normalisé (minuscules, sans accents) pour la recherche d'amis.
    // Calculé automatiquement, jamais renvoyé au client.
    searchName: { type: String, select: false },
    // Photo de profil : nom du fichier dans data/avatars (aléatoire), jamais renvoyé au client.
    avatar: { type: String },
  },
  { timestamps: true },
);

/** Création ou modification par document : recalcul du nom de recherche. */
schema.pre("validate", function () {
  if (this.isNew || this.isModified("name")) this.searchName = normalizeText(this.name);
});

/**
 * Modification par requête (findByIdAndUpdate dans PUT /users/me) : les hooks
 * de document ne s'exécutent pas, on complète la mise à jour quand le nom change.
 */
schema.pre("findOneAndUpdate", function () {
  const update = this.getUpdate() ?? {};
  const name = update.$set?.name ?? update.name;
  if (typeof name === "string") {
    this.setUpdate({ ...update, $set: { ...update.$set, searchName: normalizeText(name) } });
  }
});

/**
 * Remplit searchName des comptes créés avant l'étape 3 (appelé au démarrage).
 * @returns {Promise<number>} nombre de comptes complétés
 */
schema.statics.backfillSearchNames = async function () {
  const missing = await this.find({ searchName: { $exists: false } }).select("name").lean();
  if (missing.length === 0) return 0;

  await this.bulkWrite(
    missing.map((user) => ({
      updateOne: {
        filter: { _id: user._id },
        update: { $set: { searchName: normalizeText(user.name) } },
      },
    })),
  );
  return missing.length;
};

/**
 * Virtual property : `password` n'est pas stocké dans MongoDB.
 * Le setter conserve temporairement le mot de passe en mémoire pour que le
 * hook pre('validate') puisse le hacher avant la sauvegarde.
 */
schema.virtual("password").set(function (value) {
  this._plainPassword = value;
});

/**
 * Hook exécuté avant la validation d'un nouvel utilisateur.
 * bcrypt transforme le mot de passe en hash irréversible ; le mot de passe
 * original ne doit jamais être écrit dans la base ni dans les logs.
 */
schema.pre("validate", async function () {
  if (this.isNew && this._plainPassword) {
    console.debug(`[user-model] Hachage du mot de passe pour ${this.email}`);
    this.passwordHash = await bcrypt.hash(this._plainPassword, 10);
  }
});

/** Compare un mot de passe reçu avec le hash stocké. */
schema.methods.verifyPassword = function (value) {
  console.debug(`[user-model] Vérification du mot de passe pour ${this.email}`);
  return bcrypt.compare(value, this.passwordHash);
};

/** Retourne uniquement les champs qu'une réponse HTTP peut exposer. */
schema.methods.toPublic = function () {
  return {
    id: this.id,
    name: this.name,
    email: this.email,
    createdAt: this.createdAt,
    hasAvatar: Boolean(this.avatar),
  };
};

export const User = mongoose.model("User", schema);
