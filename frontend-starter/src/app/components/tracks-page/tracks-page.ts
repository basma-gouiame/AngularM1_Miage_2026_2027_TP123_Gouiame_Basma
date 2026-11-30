import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { HttpEventType } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { debounceTime, map } from 'rxjs';
import { Track, TrackScope, TrackVisibility } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';
import { AuthService } from '../../shared/services/auth.service';
import { RecentTracksComponent } from '../recent-tracks/recent-tracks';
import { ShareDialogComponent, ShareUpdate } from '../share-dialog/share-dialog';
import { RecordingsListComponent } from '../recordings-list/recordings-list';
import { CommentsPanelComponent } from '../comments-panel/comments-panel';
import { IconComponent } from '../icon/icon';
import { LikersListComponent } from '../likers-list/likers-list';
import { publicConfirmation } from '../../shared/utils/public-confirmation';

/** Délai entre la dernière frappe et l'envoi de la recherche, en ms. */
export const SEARCH_DEBOUNCE_MS = 300;

/** Types MIME acceptés, alignés sur la liste vérifiée côté backend (multer). */
const ACCEPTED_TYPES = ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/x-m4a'];

/** Taille maximale, alignée sur MAX_FILE_SIZE côté backend. */
const MAX_FILE_SIZE = 25 * 1024 * 1024;

/** Durée d'affichage de la notice (snackbar maison), en ms. */
const NOTICE_DURATION = 4000;

export interface Notice {
  kind: 'success' | 'error';
  text: string;
}

// Déplacé dans shared/utils pour être partagé avec la fenêtre Partager ;
// ré-exporté ici pour ne pas casser les imports existants.
export { publicConfirmation };

@Component({
  imports: [
    ReactiveFormsModule,
    RouterLink,
    RecentTracksComponent,
    ShareDialogComponent,
    RecordingsListComponent,
    CommentsPanelComponent,
    LikersListComponent,
    IconComponent,
  ],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.css',
})
export class TracksPageComponent implements OnDestroy {
  private readonly service = inject(TrackService);
  private readonly auth = inject(AuthService);
  private noticeTimer?: ReturnType<typeof setTimeout>;

  /** Onglet affiché : mes pistes, partagées avec moi, ou pistes publiques. */
  readonly scope = signal<TrackScope>('mine');
  /**
   * 4ᵉ onglet « Enregistrements » (bloc B) : mes vidéos play-back. Ouvert
   * directement par /tracks?tab=recordings (lien de la page play-back).
   */
  private readonly route = inject(ActivatedRoute);
  readonly recordingsTab = signal(this.route.snapshot.queryParamMap.get('tab') === 'recordings');
  readonly tracks = signal<Track[]>([]);
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly loading = signal(false);
  readonly error = signal('');

  readonly uploading = signal(false);
  readonly uploadProgress = signal<number | null>(null);
  readonly uploadError = signal('');
  readonly uploadSuccess = signal('');

  readonly deletingId = signal<string | null>(null);
  readonly updatingId = signal<string | null>(null);

  readonly playingId = signal<string | null>(null);
  readonly audioUrl = signal('');
  readonly audioError = signal('');

  readonly notice = signal<Notice | null>(null);

  /** Like en cours d'envoi (empêche les doubles clics). */
  readonly likingId = signal<string | null>(null);
  /** Mes pistes dont la liste « Aimé par … » est dépliée. */
  readonly openLikers = signal<ReadonlySet<string>>(new Set());
  /** Pistes dont le panneau de commentaires est déplié. */
  readonly openComments = signal<ReadonlySet<string>>(new Set());
  /** Nombre de commentaires connu (après ouverture du panneau), par piste. */
  readonly commentCounts = signal<Record<string, number>>({});

  /** Piste dont la fenêtre « Partager » est ouverte (null = fermée). */
  readonly sharingTrack = signal<Track | null>(null);

  readonly title = new FormControl('', { nonNullable: true });
  readonly uploadVisibility = new FormControl<TrackVisibility>('private', { nonNullable: true });
  file?: File;

  /** Champ de recherche (valeur brute, à chaque frappe). */
  readonly query = new FormControl('', { nonNullable: true });
  readonly queryText = toSignal(this.query.valueChanges, { initialValue: '' });
  /** Recherche réellement appliquée (après debounce), envoyée à l'API. */
  readonly searchTerm = signal('');

  /** Bandeau « Récemment ajoutés ». */
  readonly recent = signal<Track[]>([]);
  readonly recentLoading = signal(false);
  readonly recentError = signal('');
  readonly currentUserId = computed(() => this.auth.currentUser()?.id ?? null);

  /** Numéro de la dernière requête de liste : une réponse plus ancienne est ignorée. */
  private loadSequence = 0;

  constructor() {
    // Debounce : on attend 300 ms sans frappe avant de chercher, pour n'envoyer
    // qu'une requête quand on tape vite. On compare à la recherche appliquée
    // (et non à la frappe précédente) pour que « Effacer » reste cohérent.
    this.query.valueChanges
      .pipe(
        debounceTime(SEARCH_DEBOUNCE_MS),
        map((value) => value.trim()),
        takeUntilDestroyed(),
      )
      .subscribe((term) => this.applySearch(term));

    // Liens de la barre latérale (/tracks?tab=…) : l'onglet suit le paramètre,
    // y compris quand on reste sur la page.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const tab = params.get('tab');
      if (tab === 'recordings') this.showRecordings();
      else if (tab === 'mine' || tab === 'shared' || tab === 'public') this.setScope(tab);
    });

    this.load();
    this.loadRecent();
  }

  ngOnDestroy(): void {
    // Évite une fuite mémoire : l'ObjectURL reste vivante tant qu'elle n'est pas révoquée.
    const url = this.audioUrl();
    if (url) URL.revokeObjectURL(url);
    clearTimeout(this.noticeTimer);
  }

  /** Fichier survolé au-dessus de la zone d'import (état visuel). */
  readonly dragging = signal(false);

  onDragOver(event: DragEvent): void {
    event.preventDefault(); // autorise le dépôt
    if (!this.uploading()) this.dragging.set(true);
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
  }

  /** Dépôt d'un fichier : même validation que le sélecteur (format, taille). */
  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    if (this.uploading()) return;
    this.selectFile(event.dataTransfer?.files?.[0]);
  }

  /** « Commencer à écouter » : lance la première piste de la liste affichée. */
  startListening(): void {
    const first = this.tracks()[0];
    if (first) this.play(first);
  }

  choose(event: Event): void {
    this.selectFile((event.target as HTMLInputElement).files?.[0]);
  }

  /** Validation commune au clic et au glisser-déposer. */
  selectFile(selected: File | undefined): void {
    this.uploadError.set('');
    this.uploadSuccess.set('');

    if (!selected) {
      this.file = undefined;
      return;
    }

    // Validation frontend = confort UX ; la vraie barrière reste le backend.
    if (!ACCEPTED_TYPES.includes(selected.type)) {
      this.uploadError.set(`Format non supporté : ${selected.type || 'inconnu'}.`);
      this.file = undefined;
      return;
    }
    if (selected.size > MAX_FILE_SIZE) {
      this.uploadError.set('Fichier trop volumineux (25 Mo maximum).');
      this.file = undefined;
      return;
    }

    this.file = selected;
    console.debug('[TracksPage] Fichier sélectionné', this.file.name);
  }

  load(): void {
    const sequence = ++this.loadSequence;
    this.loading.set(true);
    this.error.set('');
    this.service.list(this.page(), 5, this.scope(), this.searchTerm()).subscribe({
      next: (response) => {
        // Une réponse lente d'une ancienne recherche ne doit pas écraser la nouvelle.
        if (sequence !== this.loadSequence) return;
        console.debug('[TracksPage] Pistes chargées', response.items.length);
        this.tracks.set(response.items);
        this.pages.set(response.pages);
        this.loading.set(false);
      },
      error: (error: { error?: { message?: string } }) => {
        if (sequence !== this.loadSequence) return;
        console.error('[TracksPage] Chargement impossible', error);
        this.error.set(error.error?.message ?? 'Chargement de la bibliothèque impossible.');
        this.tracks.set([]);
        this.loading.set(false);
      },
    });
  }

  /** Applique une recherche (après debounce) : retour à la page 1, onglet conservé. */
  applySearch(term: string): void {
    if (term === this.searchTerm()) return;
    this.searchTerm.set(term);
    this.page.set(1);
    this.load();
  }

  /** Bouton « Effacer » : vide le champ et recharge tout de suite, sans attendre le debounce. */
  clearSearch(): void {
    this.query.setValue('');
    this.applySearch('');
  }

  /** Recharge le bandeau « Récemment ajoutés ». */
  loadRecent(): void {
    this.recentLoading.set(true);
    this.recentError.set('');
    this.service.recent().subscribe({
      next: (response) => {
        this.recent.set(response.items);
        this.recentLoading.set(false);
      },
      error: (error: { error?: { message?: string } }) => {
        console.error('[TracksPage] Récemment ajoutés indisponibles', error);
        this.recentError.set(error.error?.message ?? 'Impossible de charger les pistes récentes.');
        this.recentLoading.set(false);
      },
    });
  }

  go(page: number): void {
    this.page.set(page);
    this.load();
  }

  /** Onglet de pistes actif (faux quand « Enregistrements » est affiché). */
  isTab(scope: TrackScope): boolean {
    return !this.recordingsTab() && this.scope() === scope;
  }

  showRecordings(): void {
    this.recordingsTab.set(true);
  }

  /** Change d'onglet et repart de la première page. */
  setScope(scope: TrackScope): void {
    if (scope === this.scope() && !this.recordingsTab()) return;
    this.recordingsTab.set(false);
    this.scope.set(scope);
    this.page.set(1);
    this.load();
  }

  /**
   * Confort d'affichage seulement : masque les boutons de modification sur les
   * pistes d'autrui. Le serveur refuse de toute façon (404) PATCH et DELETE
   * venant d'un autre utilisateur. Dans l'onglet « Mes pistes », le serveur ne
   * renvoie que nos pistes, même si le profil n'est pas encore chargé.
   */
  isOwner(track: Track): boolean {
    const me = this.auth.currentUser()?.id;
    return me ? track.ownerId === me : this.scope() === 'mine';
  }

  /** ♥ : aime / n'aime plus. L'état affiché est celui renvoyé par le serveur. */
  toggleLike(track: Track): void {
    if (this.likingId()) return;
    this.likingId.set(track.id);
    const request = track.likedByMe ? this.service.unlike(track.id) : this.service.like(track.id);
    request.subscribe({
      next: (state) => {
        this.likingId.set(null);
        this.tracks.update((list) => list.map((t) => (t.id === track.id ? { ...t, ...state } : t)));
        // La liste « Aimé par » ouverte serait périmée : on la referme (rechargée à la prochaine ouverture).
        this.setOpen(this.openLikers, track.id, false);
      },
      error: (error: { status?: number; error?: { message?: string } }) => {
        console.error('[TracksPage] Like impossible', error);
        this.likingId.set(null);
        this.notify(
          'error',
          error.status === 404
            ? "Cette piste n'est plus accessible."
            : (error.error?.message ?? "Impossible d'enregistrer votre « j'aime »."),
        );
        if (error.status === 404) this.load();
      },
    });
  }

  /** 💬 : déplie / replie le panneau de commentaires sous la piste. */
  toggleComments(track: Track): void {
    this.setOpen(this.openComments, track.id, !this.openComments().has(track.id));
  }

  /** Compteur ♥ de MES pistes : déplie / replie « Aimé par … ». */
  toggleLikers(track: Track): void {
    if (!this.isOwner(track)) return;
    this.setOpen(this.openLikers, track.id, !this.openLikers().has(track.id));
  }

  private setOpen(target: typeof this.openLikers, id: string, open: boolean): void {
    target.update((set) => {
      const next = new Set(set);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  onCommentCount(trackId: string, count: number): void {
    this.commentCounts.update((counts) => ({ ...counts, [trackId]: count }));
  }

  /** Ouvre la fenêtre « Partager » (bouton affiché au propriétaire seulement). */
  openShare(track: Track): void {
    this.sharingTrack.set(track);
  }

  closeShare(): void {
    this.sharingTrack.set(null);
  }

  /**
   * Visibilité ou partages modifiés dans la fenêtre : on met à jour la carte
   * (badges) et le bandeau, et l'onglet Public perd une piste redevenue privée.
   */
  onShareChanged(update: ShareUpdate): void {
    this.loadRecent();
    this.sharingTrack.update((track) =>
      track?.id === update.id ? { ...track, visibility: update.visibility, sharedCount: update.sharedCount } : track,
    );
    if (this.scope() === 'public' && update.visibility === 'private') {
      this.load();
      return;
    }
    this.tracks.update((list) =>
      list.map((item) =>
        item.id === update.id
          ? { ...item, visibility: update.visibility, sharedCount: update.sharedCount }
          : item,
      ),
    );
  }

  /** Titre de la carte de liste selon l'onglet. */
  readonly listTitle = computed(
    () => ({ mine: 'Mes pistes', shared: 'Partagées avec moi', public: 'Pistes publiques' })[this.scope()],
  );

  /** Fin du message « Aucun résultat pour … » selon l'onglet. */
  readonly scopeLabel = computed(
    () =>
      ({
        mine: 'dans mes pistes',
        shared: 'dans les pistes partagées avec moi',
        public: 'dans les pistes publiques',
      })[this.scope()],
  );

  /** Message d'un onglet vide (sans recherche). */
  readonly emptyLabel = computed(
    () =>
      ({
        mine: "Aucune piste pour l'instant.",
        shared: "Aucune piste n'est partagée avec vous pour le moment.",
        public: 'Aucune piste publique pour le moment.',
      })[this.scope()],
  );

  /** Bascule privée ↔ publique, avec confirmation avant de rendre publique. */
  toggleVisibility(track: Track): void {
    if (this.updatingId()) return;

    const next: TrackVisibility = track.visibility === 'public' ? 'private' : 'public';
    if (next === 'public' && !window.confirm(publicConfirmation(track.title))) return;

    this.updatingId.set(track.id);
    this.service.update(track.id, { visibility: next }).subscribe({
      next: (updated) => {
        console.debug('[TracksPage] Visibilité modifiée', updated.id, updated.visibility);
        this.updatingId.set(null);
        this.notify(
          'success',
          updated.visibility === 'public'
            ? `« ${updated.title} » est maintenant publique.`
            : `« ${updated.title} » est maintenant privée.`,
        );

        // Le badge de visibilité du bandeau doit suivre.
        this.loadRecent();

        // Dans l'onglet Public, une piste redevenue privée doit disparaître.
        if (this.scope() === 'public' && updated.visibility === 'private') {
          this.load();
          return;
        }
        this.tracks.update((list) =>
          list.map((item) => (item.id === updated.id ? { ...item, visibility: updated.visibility } : item)),
        );
      },
      error: (error: { status?: number; error?: { message?: string } }) => {
        console.error('[TracksPage] Changement de visibilité impossible', error);
        this.updatingId.set(null);
        this.notify(
          'error',
          error.status === 404
            ? "Cette piste n'existe plus ou ne vous appartient pas."
            : (error.error?.message ?? 'Changement de visibilité impossible.'),
        );
        this.load();
      },
    });
  }

  upload(): void {
    if (!this.file || this.uploading()) return; // empêche les doubles soumissions

    const visibility = this.uploadVisibility.value;
    const title = this.title.value || this.file.name;
    if (visibility === 'public' && !window.confirm(publicConfirmation(title))) return;

    this.uploading.set(true);
    this.uploadProgress.set(0);
    this.uploadError.set('');
    this.uploadSuccess.set('');

    this.service.upload(this.file, title, visibility).subscribe({
      next: (event) => {
        // Un upload émet plusieurs événements (progression puis réponse finale),
        // contrairement à une requête classique qui n'émet que la réponse.
        if (event.type === HttpEventType.UploadProgress) {
          if (event.total) {
            this.uploadProgress.set(Math.round((100 * event.loaded) / event.total));
          }
          return;
        }

        if (event.type === HttpEventType.Response) {
          const track = event.body as Track;
          console.debug('[TracksPage] Piste envoyée', track.id);
          this.uploading.set(false);
          this.uploadProgress.set(null);
          this.uploadSuccess.set(`« ${track.title} » envoyée avec succès.`);
          this.notify('success', `« ${track.title} » ajoutée à la bibliothèque.`);
          this.title.setValue('');
          this.uploadVisibility.setValue('private');
          this.file = undefined;
          this.page.set(1);
          this.load();
          this.loadRecent();
        }
      },
      error: (error: { error?: { message?: string } }) => {
        console.error('[TracksPage] Envoi impossible', error);
        this.uploading.set(false);
        this.uploadProgress.set(null);
        const message = error.error?.message ?? 'Envoi impossible.';
        this.uploadError.set(message);
        this.notify('error', message);
      },
    });
  }

  play(track: Track): void {
    this.audioError.set('');
    this.service.audio(track.id).subscribe({
      next: (blob) => {
        console.debug('[TracksPage] Audio chargé', track.id);
        const previousUrl = this.audioUrl();
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        this.audioUrl.set(URL.createObjectURL(blob));
        this.playingId.set(track.id);
      },
      error: (error: { error?: { message?: string } }) => {
        console.error('[TracksPage] Lecture impossible', error);
        this.audioError.set(error.error?.message ?? 'Lecture impossible pour cette piste.');
        this.playingId.set(null);
      },
    });
  }

  remove(track: Track): void {
    if (this.deletingId()) return; // empêche les doubles clics

    if (!window.confirm(`Supprimer définitivement « ${track.title} » ?`)) return;

    this.deletingId.set(track.id);
    this.service.delete(track.id).subscribe({
      next: () => {
        console.debug('[TracksPage] Piste supprimée', track.id);
        this.deletingId.set(null);
        this.notify('success', `« ${track.title} » supprimée.`);

        if (this.playingId() === track.id) {
          this.playingId.set(null);
          const url = this.audioUrl();
          if (url) URL.revokeObjectURL(url);
          this.audioUrl.set('');
        }

        // Dernière piste d'une page (hors page 1) : on recule d'une page.
        if (this.tracks().length === 1 && this.page() > 1) {
          this.page.set(this.page() - 1);
        }
        this.load();
        this.loadRecent();
      },
      error: (error: { status?: number; error?: { message?: string } }) => {
        console.error('[TracksPage] Suppression impossible', error);
        this.deletingId.set(null);

        // Piste déjà supprimée ailleurs, ou appartenant à un autre utilisateur :
        // le backend reste la seule source de vérité.
        const message =
          error.status === 404
            ? 'Cette piste a déjà été supprimée (peut-être depuis un autre onglet).'
            : error.status === 403
              ? "Vous n'êtes pas autorisé à supprimer cette piste."
              : (error.error?.message ?? 'Suppression impossible.');

        this.notify('error', message);
        this.load(); // resynchronise la liste avec le serveur
      },
    });
  }

  /** Affiche une notice (snackbar maison) pendant quelques secondes. */
  private notify(kind: Notice['kind'], text: string): void {
    clearTimeout(this.noticeTimer);
    this.notice.set({ kind, text });
    this.noticeTimer = setTimeout(() => this.notice.set(null), NOTICE_DURATION);
  }

  formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  }

  formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
}