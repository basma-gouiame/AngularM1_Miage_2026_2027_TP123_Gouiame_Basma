import express from "express";
import multer from "multer";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { User } from "../models/User.js";
import { isObjectId } from "./friends.js";

/*
 * Photos de profil. Fichiers sur disque (data/avatars), nom aléatoire, une
 * seule photo par utilisateur : l'ancienne est supprimée après l'envoi de la
 * nouvelle. Le contenu réel du fichier est vérifié (premiers octets), pas
 * seulement le type déclaré. JWT obligatoire partout ; jamais d'email exposé.
 */

export const AVATARS_DIR = path.resolve("data/avatars");
fs.mkdirSync(AVATARS_DIR, { recursive: true });
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const TYPES = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const CONTENT_TYPES = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

/** Vrai si les premiers octets correspondent au type annoncé (JPEG, PNG ou WebP). */
export function isImageSignature(header, mimeType) {
  if (!header || header.length < 12) return false;
  if (mimeType === "image/jpeg") return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  if (mimeType === "image/png") {
    return header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mimeType === "image/webp") {
    return header.subarray(0, 4).toString("latin1") === "RIFF" && header.subarray(8, 12).toString("latin1") === "WEBP";
  }
  return false;
}

async function removeAvatarFile(name) {
  if (!name) return;
  try {
    await fsPromises.unlink(path.join(AVATARS_DIR, path.basename(name)));
  } catch (error) {
    if (error?.code !== "ENOENT") console.error(`[avatars] Fichier non supprimé : ${name}`, error);
  }
}

async function readHeader(file) {
  const handle = await fsPromises.open(file, "r");
  try {
    const buffer = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buffer, 0, 12, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, AVATARS_DIR),
    filename: (_req, file, cb) => cb(null, crypto.randomUUID() + TYPES[file.mimetype]),
  }),
  limits: { fileSize: AVATAR_MAX_BYTES, files: 1, fields: 2 },
  fileFilter: (_req, file, cb) => {
    if (TYPES[file.mimetype]) return cb(null, true);
    return cb(Object.assign(new Error("Format d'image non accepté (JPEG, PNG ou WebP)"), { code: "BAD_IMAGE_TYPE" }));
  },
});

function receiveImage(req, res, next) {
  upload.single("avatar")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ message: "Image trop volumineuse (2 Mo au plus)" });
    }
    console.warn(`[avatars] Envoi refusé : ${error.message}`);
    return res.status(400).json({ message: error.message });
  });
}

export function avatarsRouter(auth) {
  const router = express.Router();

  /** Envoyer ou remplacer ma photo. */
  router.put("/users/me/avatar", auth, receiveImage, async (req, res, next) => {
    const file = req.file;
    try {
      if (!file) return res.status(400).json({ message: "Image requise (champ « avatar »)" });
      if (!isImageSignature(await readHeader(file.path), file.mimetype)) {
        await removeAvatarFile(file.filename);
        return res.status(400).json({ message: "Le contenu du fichier n'est pas une image JPEG, PNG ou WebP" });
      }
      const user = await User.findById(req.auth.sub);
      if (!user) {
        await removeAvatarFile(file.filename);
        return res.status(404).json({ message: "Utilisateur inconnu" });
      }
      const previous = user.avatar;
      user.avatar = file.filename;
      await user.save();
      await removeAvatarFile(previous); // une seule photo par utilisateur
      console.log(`[avatars] Photo mise à jour pour ${user.id}`);
      // Réponse minimale : ce dont l'interface a besoin, sans email.
      res.json({ id: user.id, name: user.name, hasAvatar: true });
    } catch (error) {
      console.error("[avatars] Erreur d'envoi", error);
      await removeAvatarFile(file?.filename);
      next(error);
    }
  });

  /** Supprimer ma photo. */
  router.delete("/users/me/avatar", auth, async (req, res, next) => {
    try {
      const user = await User.findById(req.auth.sub);
      if (!user?.avatar) return res.status(404).json({ message: "Aucune photo" });
      const previous = user.avatar;
      user.avatar = undefined;
      await user.save();
      await removeAvatarFile(previous);
      res.status(204).end();
    } catch (error) {
      console.error("[avatars] Erreur de suppression", error);
      next(error);
    }
  });

  /** Photo d'un utilisateur (JWT obligatoire) ; 404 s'il n'en a pas. */
  router.get("/users/:id/avatar", auth, async (req, res, next) => {
    try {
      if (!isObjectId(req.params.id)) return res.status(404).json({ message: "Aucune photo" });
      const user = await User.findById(req.params.id).select("avatar").lean();
      if (!user?.avatar) return res.status(404).json({ message: "Aucune photo" });
      const name = path.basename(user.avatar);
      res.set({ "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" });
      res.type(CONTENT_TYPES[path.extname(name)] ?? "application/octet-stream");
      res.sendFile(path.join(AVATARS_DIR, name), (error) => {
        if (error && !res.headersSent) res.status(404).json({ message: "Aucune photo" });
      });
    } catch (error) {
      console.error("[avatars] Erreur de lecture", error);
      next(error);
    }
  });

  return router;
}
