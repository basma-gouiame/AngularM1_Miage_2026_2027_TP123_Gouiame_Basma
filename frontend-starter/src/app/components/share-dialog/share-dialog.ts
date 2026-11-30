import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { forkJoin } from 'rxjs';
import { ShareRecipient, Track, TrackVisibility } from '../../shared/models/track.model';
import { PublicUser } from '../../shared/models/friend.model';
import { TrackService } from '../../shared/services/track.service';
import { FriendService } from '../../shared/services/friend.service';
import { publicConfirmation } from '../../shared/utils/public-confirmation';
import { IconComponent } from '../icon/icon';

/** Changement transmis à la page pour mettre à jour la carte de la piste. */
export interface ShareUpdate {
  id: string;
  visibility: TrackVisibility;
  sharedCount: number;
}

type HttpError = { status?: number; error?: { message?: string } };

/** Message d'erreur affiché à l'utilisateur pour une action de la fenêtre. */
export function shareErrorMessage(error: HttpError, fallback: string): string {
  if (error.status === 404) return "Cette piste n'existe plus ou ne vous appartient pas.";
  return error.error?.message ?? fallback;
}

/**
 * Fenêtre « Partager » d'une piste (propriétaire uniquement) :
 *   - visibilité Privé / Public (confirmation avant de rendre publique) ;
 *   - amis à cocher, puis « Partager » (PUT de la liste complète) ;
 *   - liste « Partagée avec » et un bouton « Révoquer » par personne (DELETE).
 * Après chaque action, l'état affiché est celui renvoyé par le serveur, qui
 * reste la seule barrière (amis acceptés seulement, propriétaire seulement).
 */
@Component({
  imports: [IconComponent],
  selector: 'app-share-dialog',
  templateUrl: './share-dialog.html',
  styleUrl: './share-dialog.css',
  host: { '(document:keydown.escape)': 'close()' },
})
export class ShareDialogComponent implements OnInit {
  private readonly tracks = inject(TrackService);
  private readonly friendService = inject(FriendService);

  readonly track = input.required<Track>();
  readonly changed = output<ShareUpdate>();
  readonly closed = output<void>();

  readonly visibility = signal<TrackVisibility>('private');
  readonly friends = signal<PublicUser[]>([]);
  readonly recipients = signal<ShareRecipient[]>([]);
  readonly selected = signal<ReadonlySet<string>>(new Set());

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly updatingVisibility = signal(false);
  readonly revokingId = signal<string | null>(null);
  readonly error = signal('');
  readonly success = signal('');

  /** Amis qui n'ont pas encore accès : ceux que l'on peut cocher. */
  readonly candidates = computed(() => {
    const already = new Set(this.recipients().map((r) => r.id));
    return this.friends().filter((friend) => !already.has(friend.id));
  });

  ngOnInit(): void {
    this.visibility.set(this.track().visibility);
    this.load();
  }

  /**
   * Charge mes amis et les destinataires actuels de la piste.
   * `keepError` : resynchronisation après un échec, le message d'erreur reste affiché.
   */
  load(keepError = false): void {
    this.loading.set(true);
    if (!keepError) this.error.set('');
    forkJoin({
      overview: this.friendService.overview(),
      shares: this.tracks.shares(this.track().id),
    }).subscribe({
      next: ({ overview, shares }) => {
        this.friends.set(overview.friends);
        this.recipients.set(shares.items);
        this.loading.set(false);
      },
      error: (error: HttpError) => {
        console.error('[ShareDialog] Chargement impossible', error);
        this.error.set(shareErrorMessage(error, 'Impossible de charger les partages.'));
        this.loading.set(false);
      },
    });
  }

  isSelected(id: string): boolean {
    return this.selected().has(id);
  }

  toggle(id: string): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next);
  }

  /** Ajoute les amis cochés aux destinataires actuels (PUT remplace la liste entière). */
  share(): void {
    if (this.saving() || this.selected().size === 0) return;
    const userIds = [...this.recipients().map((r) => r.id), ...this.selected()];

    this.saving.set(true);
    this.error.set('');
    this.success.set('');
    this.tracks.setShares(this.track().id, userIds).subscribe({
      next: ({ items }) => {
        const added = this.selected().size;
        this.recipients.set(items);
        this.selected.set(new Set());
        this.saving.set(false);
        this.success.set(added > 1 ? `Piste partagée avec ${added} amis.` : 'Piste partagée.');
        this.emitChange();
      },
      error: (error: HttpError) => {
        console.error('[ShareDialog] Partage impossible', error);
        this.saving.set(false);
        this.error.set(shareErrorMessage(error, 'Partage impossible.'));
        this.load(true); // resynchronise avec le serveur (ex. ami retiré entre-temps)
      },
    });
  }

  /** Révoque l'accès d'une personne. */
  revoke(recipient: ShareRecipient): void {
    if (this.revokingId()) return;
    this.revokingId.set(recipient.id);
    this.error.set('');
    this.success.set('');
    this.tracks.revokeShare(this.track().id, recipient.id).subscribe({
      next: () => {
        this.recipients.update((list) => list.filter((r) => r.id !== recipient.id));
        this.revokingId.set(null);
        this.success.set(`Partage avec ${recipient.name} révoqué.`);
        this.emitChange();
      },
      error: (error: HttpError) => {
        console.error('[ShareDialog] Révocation impossible', error);
        this.revokingId.set(null);
        this.error.set(
          error.status === 404
            ? `${recipient.name} n'avait déjà plus accès à cette piste.`
            : (error.error?.message ?? 'Révocation impossible.'),
        );
        this.load(true);
      },
    });
  }

  /** Bascule Privé / Public, avec confirmation avant de rendre publique. */
  setVisibility(next: TrackVisibility): void {
    if (next === this.visibility() || this.updatingVisibility()) return;
    if (next === 'public' && !window.confirm(publicConfirmation(this.track().title))) return;

    this.updatingVisibility.set(true);
    this.error.set('');
    this.success.set('');
    this.tracks.update(this.track().id, { visibility: next }).subscribe({
      next: (updated) => {
        this.visibility.set(updated.visibility);
        this.updatingVisibility.set(false);
        this.success.set(
          updated.visibility === 'public' ? 'La piste est maintenant publique.' : 'La piste est maintenant privée.',
        );
        this.emitChange();
      },
      error: (error: HttpError) => {
        console.error('[ShareDialog] Changement de visibilité impossible', error);
        this.updatingVisibility.set(false);
        this.error.set(shareErrorMessage(error, 'Changement de visibilité impossible.'));
      },
    });
  }

  close(): void {
    this.closed.emit();
  }

  private emitChange(): void {
    this.changed.emit({
      id: this.track().id,
      visibility: this.visibility(),
      sharedCount: this.recipients().length,
    });
  }
}
