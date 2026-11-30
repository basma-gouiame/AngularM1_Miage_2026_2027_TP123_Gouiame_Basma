import { describe, expect, it } from 'vitest';
import { badgeLabel, notificationText } from './notification-text';
import { AppNotification, NotificationType } from '../models/notification.model';

const n = (type: NotificationType, track: AppNotification['track'] = { id: 't1', title: 'Blues en Mi' }): AppNotification => ({
  id: 'n1',
  type,
  read: false,
  createdAt: '2026-11-30T10:00:00.000Z',
  actor: { id: 'u2', name: 'Bob' },
  track,
});

describe('notificationText', () => {
  it('une phrase française par type', () => {
    expect(notificationText(n('friend-request', null))).toBe('Bob vous a invité');
    expect(notificationText(n('friend-accepted', null))).toBe('Bob a accepté votre invitation');
    expect(notificationText(n('track-shared'))).toBe('Bob a partagé « Blues en Mi » avec vous');
    expect(notificationText(n('track-liked'))).toBe('Bob a aimé « Blues en Mi »');
    expect(notificationText(n('track-commented'))).toBe('Bob a commenté « Blues en Mi »');
  });

  it('piste devenue inaccessible : aucun titre', () => {
    expect(notificationText(n('track-shared', null))).toBe('Bob a partagé une piste (plus accessible) avec vous');
  });

  it('badgeLabel : 1 à 9 puis 9+', () => {
    expect(badgeLabel(3)).toBe('3');
    expect(badgeLabel(9)).toBe('9');
    expect(badgeLabel(12)).toBe('9+');
  });
});
