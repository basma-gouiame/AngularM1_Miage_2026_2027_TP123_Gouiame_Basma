import { PublicUser } from './friend.model';

export type NotificationType =
  | 'friend-request'
  | 'friend-accepted'
  | 'track-shared'
  | 'track-liked'
  | 'track-commented';

/** Notification renvoyée par GET /api/notifications. */
export interface AppNotification {
  id: string;
  type: NotificationType;
  read: boolean;
  createdAt: string;
  actor: PublicUser;
  /** null pour une invitation, ou si la piste ne m'est plus lisible (titre masqué). */
  track: { id: string; title: string } | null;
}

export interface NotificationsResponse {
  unreadCount: number;
  items: AppNotification[];
}
