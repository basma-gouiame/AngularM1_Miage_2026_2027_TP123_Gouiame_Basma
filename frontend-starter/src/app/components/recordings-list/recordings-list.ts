import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { Performance } from '../../shared/models/performance.model';
import { PerformanceService } from '../../shared/services/performance.service';
import { formatDate } from '../../shared/utils/format-date';
import { formatSize } from '../../shared/utils/format-size';
import { IconComponent } from '../icon/icon';

/** Nombre d'enregistrements par page. */
export const RECORDINGS_PAGE_SIZE = 6;

/** Durée en m:ss. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

type HttpError = { status?: number; error?: { message?: string } };

/**
 * Onglet « Enregistrements » de la bibliothèque : mes vidéos play-back
 * sauvegardées (lecture, titre, suppression). La vidéo est chargée en Blob
 * (le JWT passe dans l'en-tête) puis lue par une ObjectURL, révoquée ensuite.
 */
@Component({
  imports: [IconComponent],
  selector: 'app-recordings-list',
  templateUrl: './recordings-list.html',
  styleUrl: './recordings-list.css',
})
export class RecordingsListComponent implements OnInit, OnDestroy {
  private readonly service = inject(PerformanceService);

  readonly items = signal<Performance[]>([]);
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly notice = signal('');

  readonly playingId = signal<string | null>(null);
  readonly videoUrl = signal('');
  readonly loadingVideoId = signal<string | null>(null);
  readonly deletingId = signal<string | null>(null);

  readonly formatDate = formatDate;
  readonly formatSize = formatSize;
  readonly formatDuration = formatDuration;

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.closePlayer();
  }

  /** `keepError` : rechargement après un échec, le message reste affiché. */
  load(keepError = false): void {
    this.loading.set(true);
    if (!keepError) this.error.set('');
    this.service.list(this.page(), RECORDINGS_PAGE_SIZE).subscribe({
      next: (response) => {
        this.items.set(response.items);
        this.pages.set(response.pages);
        this.total.set(response.total);
        this.loading.set(false);
      },
      error: (error: HttpError) => {
        console.error('[Recordings] Chargement impossible', error);
        this.error.set(error.error?.message ?? 'Impossible de charger vos enregistrements.');
        this.items.set([]);
        this.loading.set(false);
      },
    });
  }

  go(page: number): void {
    this.page.set(page);
    this.load();
  }

  play(item: Performance): void {
    if (this.loadingVideoId()) return;
    this.loadingVideoId.set(item.id);
    this.error.set('');
    this.service.media(item.id).subscribe({
      next: (blob) => {
        this.closePlayer();
        this.videoUrl.set(URL.createObjectURL(blob));
        this.playingId.set(item.id);
        this.loadingVideoId.set(null);
      },
      error: (error: HttpError) => {
        console.error('[Recordings] Lecture impossible', error);
        this.loadingVideoId.set(null);
        this.error.set(
          error.status === 404
            ? "Cet enregistrement n'est plus accessible (supprimé, ou piste plus partagée)."
            : (error.error?.message ?? 'Lecture impossible.'),
        );
        if (error.status === 404) this.load(true);
      },
    });
  }

  closePlayer(): void {
    const url = this.videoUrl();
    if (url) URL.revokeObjectURL(url);
    this.videoUrl.set('');
    this.playingId.set(null);
  }

  remove(item: Performance): void {
    if (this.deletingId()) return;
    if (!window.confirm(`Supprimer définitivement « ${item.title} » ?`)) return;
    this.deletingId.set(item.id);
    this.notice.set('');
    this.service.delete(item.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        if (this.playingId() === item.id) this.closePlayer();
        this.notice.set(`« ${item.title} » supprimé.`);
        if (this.items().length === 1 && this.page() > 1) this.page.update((p) => p - 1);
        this.load();
      },
      error: (error: HttpError) => {
        console.error('[Recordings] Suppression impossible', error);
        this.deletingId.set(null);
        this.error.set(
          error.status === 404 ? 'Cet enregistrement a déjà été supprimé.' : (error.error?.message ?? 'Suppression impossible.'),
        );
        this.load(true);
      },
    });
  }
}
