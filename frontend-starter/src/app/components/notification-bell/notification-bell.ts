import { Component, computed, inject, signal } from '@angular/core';
import { NotificationService } from '../../shared/services/notification.service';
import { badgeLabel, notificationText } from '../../shared/utils/notification-text';
import { formatDate } from '../../shared/utils/format-date';
import { IconComponent } from '../icon/icon';

/**
 * Cloche 🔔 de la navigation : pastille du nombre de non lues et liste
 * déroulante. Les phrases sont affichées par interpolation, jamais en HTML.
 */
@Component({
  selector: 'app-notification-bell',
  imports: [IconComponent],
  templateUrl: './notification-bell.html',
  styleUrl: './notification-bell.css',
  host: { '(document:keydown.escape)': 'close()' },
})
export class NotificationBellComponent {
  readonly notifications = inject(NotificationService);
  readonly open = signal(false);
  readonly badge = computed(() => badgeLabel(this.notifications.unreadCount()));
  readonly text = notificationText;
  readonly formatDate = formatDate;

  toggle(): void {
    this.open.update((open) => !open);
    if (this.open()) this.notifications.refresh();
  }

  close(): void {
    this.open.set(false);
  }

  markAllRead(): void {
    this.notifications.markAllRead();
  }
}
