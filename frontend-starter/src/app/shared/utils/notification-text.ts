import { AppNotification } from '../models/notification.model';

/**
 * Phrase française d'une notification (texte brut, affiché par interpolation).
 * Si la piste n'est plus accessible, son titre n'est pas connu : « une piste ».
 */
export function notificationText(notification: AppNotification): string {
  const who = notification.actor.name;
  const track = notification.track ? `« ${notification.track.title} »` : 'une piste (plus accessible)';
  switch (notification.type) {
    case 'friend-request':
      return `${who} vous a invité`;
    case 'friend-accepted':
      return `${who} a accepté votre invitation`;
    case 'track-shared':
      return `${who} a partagé ${track} avec vous`;
    case 'track-liked':
      return `${who} a aimé ${track}`;
    case 'track-commented':
      return `${who} a commenté ${track}`;
    default:
      return `${who} a fait une action`;
  }
}

/** Libellé de la pastille : 1 à 9, puis « 9+ ». */
export function badgeLabel(unread: number): string {
  return unread > 9 ? '9+' : String(Math.max(0, unread));
}
