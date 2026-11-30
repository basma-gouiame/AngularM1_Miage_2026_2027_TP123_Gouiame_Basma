import { Component, inject, input, OnInit, signal } from '@angular/core';
import { Liker } from '../../shared/models/comment.model';
import { TrackService } from '../../shared/services/track.service';
import { formatDate } from '../../shared/utils/format-date';
import { IconComponent } from '../icon/icon';

type HttpError = { status?: number; error?: { message?: string } };

/**
 * Petite liste « Aimé par … » d'une de MES pistes (le serveur la réserve au
 * propriétaire : 404 pour les autres). Noms affichés par interpolation.
 */
@Component({
  imports: [IconComponent],
  selector: 'app-likers-list',
  templateUrl: './likers-list.html',
  styleUrl: './likers-list.css',
})
export class LikersListComponent implements OnInit {
  private readonly service = inject(TrackService);

  readonly trackId = input.required<string>();
  readonly likers = signal<Liker[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly formatDate = formatDate;

  ngOnInit(): void {
    this.service.likers(this.trackId()).subscribe({
      next: ({ items }) => {
        this.likers.set(items);
        this.loading.set(false);
      },
      error: (error: HttpError) => {
        console.error('[Likers] Chargement impossible', error);
        this.error.set(
          error.status === 404
            ? "Cette piste n'existe plus ou ne vous appartient pas."
            : (error.error?.message ?? 'Impossible de charger la liste.'),
        );
        this.loading.set(false);
      },
    });
  }
}
