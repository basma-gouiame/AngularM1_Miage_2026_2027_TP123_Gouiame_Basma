import { Notification } from "./models/Notification.js";

/**
 * Crée une notification. Ne lève JAMAIS d'erreur : un échec est journalisé
 * et l'action principale (invitation, partage, like…) aboutit quand même.
 * Aucune notification pour ses propres actions.
 * @returns {Promise<boolean>} vrai si la notification a été créée
 */
export async function notify({ userId, type, actorId, trackId }) {
  try {
    if (!userId || !actorId || String(userId) === String(actorId)) return false;
    await Notification.create({ userId, type, actorId, ...(trackId ? { trackId } : {}) });
    return true;
  } catch (error) {
    console.error(`[notify] Notification ${type} non créée pour ${userId}`, error);
    return false;
  }
}
