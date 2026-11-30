import { inject, Injectable, OnDestroy, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AppNotification, NotificationsResponse } from '../models/notification.model';

/** Fréquence d'interrogation du serveur (ms). */
export const NOTIFICATIONS_POLL_MS = 30_000;

/**
 * Notifications de l'utilisateur connecté, rafraîchies toutes les 30 s.
 * `start()` à la connexion, `stop()` à la déconnexion et en quittant
 * l'application (AppComponent). Une erreur de rafraîchissement est
 * journalisée sans interrompre l'interrogation.
 */
@Injectable({ providedIn: 'root' })
export class NotificationService implements OnDestroy {
  private readonly http = inject(HttpClient);
  private timer?: ReturnType<typeof setInterval>;

  readonly items = signal<AppNotification[]>([]);
  readonly unreadCount = signal(0);
  readonly error = signal('');

  get polling(): boolean {
    return this.timer !== undefined;
  }

  start(): void {
    if (this.timer) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), NOTIFICATIONS_POLL_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.items.set([]);
    this.unreadCount.set(0);
    this.error.set('');
  }

  refresh(): void {
    this.http.get<NotificationsResponse>('/api/notifications').subscribe({
      next: ({ items, unreadCount }) => {
        this.items.set(items);
        this.unreadCount.set(unreadCount);
        this.error.set('');
      },
      error: (error: unknown) => {
        console.error('[Notifications] Rafraîchissement impossible', error);
        this.error.set('Notifications indisponibles pour le moment.');
      },
    });
  }

  /** « Tout marquer comme lu » : mise à jour locale après la réponse du serveur. */
  markAllRead(): void {
    this.http.post<{ unreadCount: number }>('/api/notifications/read', {}).subscribe({
      next: () => {
        this.unreadCount.set(0);
        this.items.update((list) => list.map((n) => ({ ...n, read: true })));
      },
      error: (error: unknown) => {
        console.error('[Notifications] Marquage impossible', error);
        this.error.set('Impossible de marquer les notifications comme lues.');
      },
    });
  }

  ngOnDestroy(): void {
    this.stop();
  }
}
