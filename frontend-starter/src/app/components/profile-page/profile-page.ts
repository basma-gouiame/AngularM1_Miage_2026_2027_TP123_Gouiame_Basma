import { Component, effect, inject, OnDestroy, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../shared/services/auth.service';
import { AvatarService, avatarFileError } from '../../shared/services/avatar.service';
import { AvatarComponent } from '../avatar/avatar';
import { IconComponent } from '../icon/icon';
import { formatDate } from '../../shared/utils/format-date';

type HttpError = { status?: number; error?: { message?: string } };

/** Profil : photo (aperçu avant envoi, suppression) et nom. */
@Component({
  imports: [ReactiveFormsModule, AvatarComponent, IconComponent],
  templateUrl: './profile-page.html',
  styleUrl: './profile-page.css',
})
export class ProfilePageComponent implements OnDestroy {
  readonly auth = inject(AuthService);
  private readonly avatars = inject(AvatarService);
  readonly formatDate = formatDate;

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  readonly saveMessage = signal('');
  readonly saveError = signal('');

  /** Photo choisie, pas encore envoyée, et son aperçu (ObjectURL locale). */
  private chosen?: File;
  readonly preview = signal('');
  readonly photoBusy = signal(false);
  readonly photoError = signal('');
  readonly photoMessage = signal('');

  constructor() {
    // Le formulaire est prérempli dès que le profil est connu.
    effect(() => {
      const user = this.auth.currentUser();
      if (user && !this.form.dirty) this.form.setValue({ name: user.name });
    });
  }

  ngOnDestroy(): void {
    this.clearPreview();
  }

  /** Compatibilité : recharge le profil depuis le serveur. */
  load(): void {
    this.auth.profile().subscribe({
      next: (user) => this.form.setValue({ name: user.name }),
      error: (error) => console.error('[ProfilePage] Chargement impossible', error),
    });
  }

  save(): void {
    this.saveMessage.set('');
    this.saveError.set('');
    this.auth.update(this.form.getRawValue().name).subscribe({
      next: () => {
        this.form.markAsPristine();
        this.saveMessage.set('Nom enregistré.');
      },
      error: (error: HttpError) => {
        console.error('[ProfilePage] Enregistrement impossible', error);
        this.saveError.set(error.error?.message ?? 'Enregistrement impossible.');
      },
    });
  }

  /** Choix d'une image : validation (format, taille) puis aperçu, sans envoi. */
  choosePhoto(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    this.photoError.set('');
    this.photoMessage.set('');
    if (!file) return;
    const error = avatarFileError(file);
    if (error) {
      this.photoError.set(error);
      return;
    }
    this.clearPreview();
    this.chosen = file;
    this.preview.set(URL.createObjectURL(file));
  }

  cancelPhoto(): void {
    this.clearPreview();
  }

  sendPhoto(): void {
    const user = this.auth.currentUser();
    if (!this.chosen || !user || this.photoBusy()) return;
    this.photoBusy.set(true);
    this.photoError.set('');
    this.avatars.upload(user.id, this.chosen).subscribe({
      next: () => {
        this.photoBusy.set(false);
        this.clearPreview();
        this.avatars.invalidate(user.id); // la nouvelle photo sera rechargée partout
        this.auth.currentUser.update((u) => (u ? { ...u, hasAvatar: true } : u));
        this.photoMessage.set('Photo de profil enregistrée.');
      },
      error: (error: HttpError) => {
        console.error('[ProfilePage] Envoi de la photo impossible', error);
        this.photoBusy.set(false);
        this.photoError.set(error.error?.message ?? 'Envoi de la photo impossible.');
      },
    });
  }

  deletePhoto(): void {
    const user = this.auth.currentUser();
    if (!user || this.photoBusy() || !window.confirm('Supprimer votre photo de profil ?')) return;
    this.photoBusy.set(true);
    this.photoError.set('');
    this.avatars.remove().subscribe({
      next: () => {
        this.photoBusy.set(false);
        this.avatars.invalidate(user.id);
        this.auth.currentUser.update((u) => (u ? { ...u, hasAvatar: false } : u));
        this.photoMessage.set('Photo supprimée.');
      },
      error: (error: HttpError) => {
        console.error('[ProfilePage] Suppression de la photo impossible', error);
        this.photoBusy.set(false);
        this.photoError.set(error.status === 404 ? 'Aucune photo à supprimer.' : (error.error?.message ?? 'Suppression impossible.'));
      },
    });
  }

  private clearPreview(): void {
    const url = this.preview();
    if (url) URL.revokeObjectURL(url);
    this.preview.set('');
    this.chosen = undefined;
  }
}
