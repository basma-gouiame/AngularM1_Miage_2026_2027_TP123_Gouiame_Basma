import { Component, inject, OnDestroy, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { HttpEventType } from '@angular/common/http';
import { Track } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';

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

@Component({
  imports: [ReactiveFormsModule],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.css',
})
export class TracksPageComponent implements OnDestroy {
  private readonly service = inject(TrackService);
  private noticeTimer?: ReturnType<typeof setTimeout>;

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

  readonly playingId = signal<string | null>(null);
  readonly audioUrl = signal('');
  readonly audioError = signal('');

  readonly notice = signal<Notice | null>(null);

  readonly title = new FormControl('', { nonNullable: true });
  file?: File;

  constructor() {
    this.load();
  }

  ngOnDestroy(): void {
    // Évite une fuite mémoire : l'ObjectURL reste vivante tant qu'elle n'est pas révoquée.
    const url = this.audioUrl();
    if (url) URL.revokeObjectURL(url);
    clearTimeout(this.noticeTimer);
  }

  choose(event: Event): void {
    const selected = (event.target as HTMLInputElement).files?.[0];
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
    this.loading.set(true);
    this.error.set('');
    this.service.list(this.page()).subscribe({
      next: (response) => {
        console.debug('[TracksPage] Pistes chargées', response.items.length);
        this.tracks.set(response.items);
        this.pages.set(response.pages);
        this.loading.set(false);
      },
      error: (error: { error?: { message?: string } }) => {
        console.error('[TracksPage] Chargement impossible', error);
        this.error.set(error.error?.message ?? 'Chargement de la bibliothèque impossible.');
        this.loading.set(false);
      },
    });
  }

  go(page: number): void {
    this.page.set(page);
    this.load();
  }

  upload(): void {
    if (!this.file || this.uploading()) return; // empêche les doubles soumissions

    this.uploading.set(true);
    this.uploadProgress.set(0);
    this.uploadError.set('');
    this.uploadSuccess.set('');

    this.service.upload(this.file, this.title.value || this.file.name).subscribe({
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
          this.file = undefined;
          this.page.set(1);
          this.load();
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