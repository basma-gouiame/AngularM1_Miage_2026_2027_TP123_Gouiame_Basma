import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { debounceTime, map, Observable } from 'rxjs';
import {
  FriendRequest,
  PublicUser,
  UserRelation,
  UserSearchResult,
} from '../../shared/models/friend.model';
import { FriendService } from '../../shared/services/friend.service';
import { AvatarComponent } from '../avatar/avatar';
import { IconComponent } from '../icon/icon';

/** Délai entre la dernière frappe et la recherche, en ms. */
export const FRIEND_SEARCH_DEBOUNCE_MS = 300;

/** Longueur minimale d'une recherche (même règle que le serveur). */
export const FRIEND_SEARCH_MIN_LENGTH = 2;

/** Texte de confirmation avant de retirer un ami. */
export function removeFriendConfirmation(name: string): string {
  return `Retirer ${name} de vos amis ? Ses partages seront annulés.`;
}

/** Libellé et action du bouton d'un résultat de recherche, selon la relation. */
export const RELATION_ACTIONS: Record<UserRelation, { label: string; actionable: boolean }> = {
  none: { label: 'Inviter', actionable: true },
  'request-sent': { label: 'Invitation envoyée', actionable: false },
  'request-received': { label: 'Accepter', actionable: true },
  friend: { label: '✓ Ami', actionable: false },
};

export interface FriendsNotice {
  kind: 'success' | 'error';
  text: string;
}

type HttpError = { status?: number; error?: { message?: string } };

@Component({
  imports: [ReactiveFormsModule, AvatarComponent, IconComponent],
  templateUrl: './friends-page.html',
  styleUrl: './friends-page.css',
})
export class FriendsPageComponent {
  private readonly service = inject(FriendService);

  readonly friends = signal<PublicUser[]>([]);
  readonly received = signal<FriendRequest[]>([]);
  readonly sent = signal<FriendRequest[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly notice = signal<FriendsNotice | null>(null);
  /** Identifiant (invitation ou utilisateur) dont l'action est en cours. */
  readonly busyId = signal<string | null>(null);

  readonly query = new FormControl('', { nonNullable: true });
  readonly queryText = toSignal(this.query.valueChanges, { initialValue: '' });
  /** Recherche réellement envoyée (après debounce). */
  readonly searchedTerm = signal('');
  readonly results = signal<UserSearchResult[]>([]);
  readonly searching = signal(false);
  readonly searchError = signal('');

  readonly relationActions = RELATION_ACTIONS;
  readonly minLength = FRIEND_SEARCH_MIN_LENGTH;

  private searchSequence = 0;

  constructor() {
    this.query.valueChanges
      .pipe(
        debounceTime(FRIEND_SEARCH_DEBOUNCE_MS),
        map((value) => value.trim()),
        takeUntilDestroyed(),
      )
      .subscribe((term) => this.applySearch(term));

    this.loadOverview();
  }

  loadOverview(): void {
    this.loading.set(true);
    this.error.set('');
    this.service.overview().subscribe({
      next: (overview) => {
        this.friends.set(overview.friends);
        this.received.set(overview.received);
        this.sent.set(overview.sent);
        this.loading.set(false);
      },
      error: (error: HttpError) => {
        console.error('[FriendsPage] Chargement impossible', error);
        this.error.set(error.error?.message ?? 'Impossible de charger vos amis.');
        this.loading.set(false);
      },
    });
  }

  /** Recherche après debounce ; en dessous de 2 caractères, aucune requête. */
  applySearch(term: string): void {
    if (term === this.searchedTerm()) return;
    this.searchedTerm.set(term);
    this.runSearch();
  }

  clearSearch(): void {
    this.query.setValue('');
    this.applySearch('');
  }

  private runSearch(): void {
    const term = this.searchedTerm();
    const sequence = ++this.searchSequence;
    this.searchError.set('');

    if (term.length < FRIEND_SEARCH_MIN_LENGTH) {
      this.results.set([]);
      this.searching.set(false);
      return;
    }

    this.searching.set(true);
    this.service.search(term).subscribe({
      next: (response) => {
        if (sequence !== this.searchSequence) return; // réponse d'une ancienne saisie
        this.results.set(response.items);
        this.searching.set(false);
      },
      error: (error: HttpError) => {
        if (sequence !== this.searchSequence) return;
        console.error('[FriendsPage] Recherche impossible', error);
        this.results.set([]);
        this.searchError.set(error.error?.message ?? 'Recherche impossible.');
        this.searching.set(false);
      },
    });
  }

  /** Bouton d'un résultat : « Inviter », ou « Accepter » (invitation croisée côté serveur). */
  actOnResult(result: UserSearchResult): void {
    if (!this.relationActions[result.relation].actionable) return;
    this.run(result.id, this.service.invite(result.id), (response) =>
      response.status === 'accepted'
        ? `Vous êtes maintenant ami avec ${result.name}.`
        : `Invitation envoyée à ${result.name}.`,
    );
  }

  accept(request: FriendRequest): void {
    this.run(request.id, this.service.accept(request.id), () => `Vous êtes maintenant ami avec ${request.user.name}.`);
  }

  decline(request: FriendRequest): void {
    this.run(request.id, this.service.deleteRequest(request.id), () => `Invitation de ${request.user.name} refusée.`);
  }

  cancel(request: FriendRequest): void {
    this.run(request.id, this.service.deleteRequest(request.id), () => `Invitation à ${request.user.name} annulée.`);
  }

  remove(friend: PublicUser): void {
    if (!window.confirm(removeFriendConfirmation(friend.name))) return;
    this.run(friend.id, this.service.removeFriend(friend.id), () => `${friend.name} a été retiré de vos amis.`);
  }

  /**
   * Exécute une action, puis resynchronise les listes et la recherche avec le
   * serveur (succès comme échec) : l'écran reflète toujours l'état réel.
   */
  private run<T>(id: string, action: Observable<T>, success: (response: T) => string): void {
    if (this.busyId()) return; // empêche les doubles clics
    this.busyId.set(id);
    this.notice.set(null);

    action.subscribe({
      next: (response) => {
        this.busyId.set(null);
        this.notice.set({ kind: 'success', text: success(response) });
        this.refresh();
      },
      error: (error: HttpError) => {
        console.error('[FriendsPage] Action impossible', error);
        this.busyId.set(null);
        this.notice.set({ kind: 'error', text: this.describeError(error) });
        this.refresh();
      },
    });
  }

  private refresh(): void {
    this.loadOverview();
    if (this.searchedTerm().length >= FRIEND_SEARCH_MIN_LENGTH) this.runSearch();
  }

  private describeError(error: HttpError): string {
    if (error.status === 404) return "Cette invitation ou cet ami n'existe plus.";
    return error.error?.message ?? 'Action impossible pour le moment.';
  }
}
