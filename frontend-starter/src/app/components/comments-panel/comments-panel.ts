import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { COMMENT_MAX, TrackComment } from '../../shared/models/comment.model';
import { TrackService } from '../../shared/services/track.service';
import { formatDate } from '../../shared/utils/format-date';
import { IconComponent } from '../icon/icon';

type HttpError = { status?: number; error?: { message?: string } };

/** Message d'une erreur des routes de commentaires (404 = piste plus accessible). */
export function commentErrorMessage(error: HttpError, fallback: string): string {
  if (error.status === 404) return "Cette piste ou ce commentaire n'est plus accessible.";
  return error.error?.message ?? fallback;
}

/**
 * Panneau de commentaires d'une piste (déplié sous la carte) : liste, ajout,
 * suppression. Les textes sont affichés uniquement par interpolation : jamais
 * interprétés comme du HTML. Le serveur vérifie tous les droits.
 */
@Component({
  imports: [IconComponent],
  selector: 'app-comments-panel',
  templateUrl: './comments-panel.html',
  styleUrl: './comments-panel.css',
})
export class CommentsPanelComponent implements OnInit {
  private readonly service = inject(TrackService);

  readonly trackId = input.required<string>();
  /** Nombre de commentaires, pour le libellé du bouton de la carte. */
  readonly count = output<number>();

  readonly comments = signal<TrackComment[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly draft = signal('');
  readonly posting = signal(false);
  readonly deletingId = signal<string | null>(null);

  readonly max = COMMENT_MAX;
  readonly remaining = computed(() => COMMENT_MAX - this.draft().length);
  readonly canPost = computed(() => {
    const length = this.draft().trim().length;
    return !this.posting() && length > 0 && length <= COMMENT_MAX;
  });
  readonly formatDate = formatDate;

  ngOnInit(): void {
    this.load();
  }

  load(keepError = false): void {
    this.loading.set(true);
    if (!keepError) this.error.set('');
    this.service.comments(this.trackId()).subscribe({
      next: ({ items }) => {
        this.comments.set(items);
        this.count.emit(items.length);
        this.loading.set(false);
      },
      error: (error: HttpError) => {
        console.error('[Comments] Chargement impossible', error);
        this.error.set(commentErrorMessage(error, 'Impossible de charger les commentaires.'));
        this.loading.set(false);
      },
    });
  }

  onDraft(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement).value);
  }

  post(): void {
    if (!this.canPost()) return;
    this.posting.set(true);
    this.error.set('');
    this.service.addComment(this.trackId(), this.draft()).subscribe({
      next: (comment) => {
        this.posting.set(false);
        this.draft.set('');
        this.comments.update((list) => [...list, comment]);
        this.count.emit(this.comments().length);
      },
      error: (error: HttpError) => {
        console.error('[Comments] Publication impossible', error);
        this.posting.set(false);
        this.error.set(commentErrorMessage(error, 'Publication impossible.'));
      },
    });
  }

  remove(comment: TrackComment): void {
    if (this.deletingId() || !window.confirm('Supprimer ce commentaire ?')) return;
    this.deletingId.set(comment.id);
    this.error.set('');
    this.service.deleteComment(this.trackId(), comment.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        this.comments.update((list) => list.filter((c) => c.id !== comment.id));
        this.count.emit(this.comments().length);
      },
      error: (error: HttpError) => {
        console.error('[Comments] Suppression impossible', error);
        this.deletingId.set(null);
        this.error.set(commentErrorMessage(error, 'Suppression impossible.'));
        this.load(true); // resynchronise sans effacer le message
      },
    });
  }
}
