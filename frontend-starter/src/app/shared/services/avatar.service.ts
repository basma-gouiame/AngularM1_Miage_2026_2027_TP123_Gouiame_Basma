import { inject, Injectable, OnDestroy, signal, WritableSignal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

/** État d'une photo : en cours, absente (404 ou erreur) ou ObjectURL prête. */
export type AvatarState = { status: 'loading' } | { status: 'none' } | { status: 'ready'; url: string };

export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Photos de profil. Une <img src="/api/users/:id/avatar"> ne peut pas envoyer
 * le JWT : on charge donc l'image en Blob avec HttpClient (l'intercepteur
 * ajoute le jeton), puis on l'affiche par une ObjectURL.
 * Cache par utilisateur (un Signal partagé par tous les composants) ; un 404
 * est mémorisé comme « pas de photo » pour ne pas redemander à chaque
 * affichage. Le cache est vidé pour moi après un envoi / une suppression, et
 * entièrement à la déconnexion (ObjectURL libérées).
 */
@Injectable({ providedIn: 'root' })
export class AvatarService implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly cache = new Map<string, WritableSignal<AvatarState>>();

  /** Signal de la photo de `userId` ; le premier appel lance le chargement. */
  avatar(userId: string): WritableSignal<AvatarState> {
    let state = this.cache.get(userId);
    if (!state) {
      state = signal<AvatarState>({ status: 'loading' });
      this.cache.set(userId, state);
      const target = state;
      this.http.get(`/api/users/${userId}/avatar`, { responseType: 'blob' }).subscribe({
        next: (blob) => target.set({ status: 'ready', url: URL.createObjectURL(blob) }),
        error: () => target.set({ status: 'none' }), // 404 : pas de photo (mémorisé)
      });
    }
    return state;
  }

  /** Envoie ma photo, puis recharge mon entrée du cache. */
  upload(myId: string, file: File) {
    const body = new FormData();
    body.append('avatar', file, file.name);
    return this.http.put<{ id: string; name: string; hasAvatar: boolean }>('/api/users/me/avatar', body);
  }

  remove() {
    return this.http.delete<void>('/api/users/me/avatar');
  }

  /** Oublie la photo d'un utilisateur (après envoi ou suppression). */
  invalidate(userId: string): void {
    const state = this.cache.get(userId)?.();
    if (state?.status === 'ready') URL.revokeObjectURL(state.url);
    this.cache.delete(userId);
  }

  /** Déconnexion : tout est oublié et les ObjectURL sont libérées. */
  clear(): void {
    for (const id of [...this.cache.keys()]) this.invalidate(id);
  }

  ngOnDestroy(): void {
    this.clear();
  }
}

/** Validation côté navigateur (confort) : le serveur revérifie le contenu réel. */
export function avatarFileError(file: File): string | null {
  if (!AVATAR_TYPES.includes(file.type)) return 'Format non accepté : choisissez une image JPEG, PNG ou WebP.';
  if (file.size > AVATAR_MAX_BYTES) return 'Image trop volumineuse (2 Mo au plus).';
  return null;
}
