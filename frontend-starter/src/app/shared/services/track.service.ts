import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpEvent } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Page } from '../models/page.model';
import { Liker, LikeState, TrackComment } from '../models/comment.model';
import {
  ShareRecipient,
  Track,
  TrackPatch,
  TrackScope,
  TrackVisibility,
} from '../models/track.model';

/** Encapsulates all HTTP operations for backing tracks. */
@Injectable({ providedIn: 'root' })
export class TrackService {
  private readonly http = inject(HttpClient);

  /**
   * `scope` : 'mine' (mes pistes), 'shared' (partagées avec moi) ou 'public'.
   * `q` : recherche facultative ; le paramètre n'est envoyé que s'il est non vide.
   */
  list(page = 1, limit = 5, scope: TrackScope = 'mine', q = '') {
    const search = q.trim();
    return this.http.get<Page<Track>>('/api/tracks', {
      params: {
        page,
        limit,
        scope,
        ...(search ? { q: search } : {}),
      },
    });
  }

  /** Dernières pistes accessibles (les miennes et les publiques). */
  recent(limit = 8) {
    return this.http.get<{ items: Track[] }>('/api/tracks/recent', { params: { limit } });
  }

  /** Modifie titre et/ou visibilité ; le serveur refuse (404) si l'on n'est pas propriétaire. */
  update(id: string, patch: TrackPatch) {
    return this.http.patch<Track>(`/api/tracks/${id}`, patch);
  }

  /**
   * Envoie un morceau. `reportProgress: true` + `observe: 'events'` donnent
   * accès au flux d'événements HTTP (dont HttpEventType.UploadProgress), et
   * pas seulement à la réponse finale comme avec un appel HTTP classique :
   * c'est ce qui permet d'afficher un pourcentage pendant l'envoi.
   */
  upload(
    file: File,
    title: string,
    visibility: TrackVisibility = 'private',
  ): Observable<HttpEvent<Track>> {
    const body = new FormData();
    body.append('audio', file);
    body.append('title', title);
    body.append('visibility', visibility);
    return this.http.post<Track>('/api/tracks', body, {
      reportProgress: true,
      observe: 'events',
    });
  }

  audio(id: string) {
    return this.http.get(`/api/tracks/${id}/audio`, {
      responseType: 'blob',
    });
  }

  delete(id: string) {
    return this.http.delete<void>(`/api/tracks/${id}`);
  }

  /** Personnes avec qui la piste est partagée (propriétaire uniquement, sinon 404). */
  shares(id: string) {
    return this.http.get<{ items: ShareRecipient[] }>(`/api/tracks/${id}/shares`);
  }

  /**
   * Remplace la liste des destinataires. Le serveur refuse (400) tout
   * identifiant qui n'est pas un ami accepté, et ne modifie alors rien.
   */
  setShares(id: string, userIds: string[]) {
    return this.http.put<{ items: ShareRecipient[] }>(`/api/tracks/${id}/shares`, { userIds });
  }

  /** J'aime (idempotent). Le serveur renvoie le compteur à jour. */
  like(id: string) {
    return this.http.put<LikeState>(`/api/tracks/${id}/like`, {});
  }

  /** Je n'aime plus (idempotent). */
  unlike(id: string) {
    return this.http.delete<LikeState>(`/api/tracks/${id}/like`);
  }

  /** Qui a aimé ma piste, du plus récent au plus ancien (propriétaire uniquement, sinon 404). */
  likers(id: string) {
    return this.http.get<{ items: Liker[] }>(`/api/tracks/${id}/likes`);
  }

  /** Commentaires d'une piste, du plus ancien au plus récent (404 si la piste est illisible). */
  comments(id: string) {
    return this.http.get<{ items: TrackComment[] }>(`/api/tracks/${id}/comments`);
  }

  addComment(id: string, text: string) {
    return this.http.post<TrackComment>(`/api/tracks/${id}/comments`, { text: text.trim() });
  }

  /** Auteur du commentaire ou propriétaire de la piste ; sinon 404. */
  deleteComment(id: string, commentId: string) {
    return this.http.delete<void>(`/api/tracks/${id}/comments/${commentId}`);
  }

  /** Révoque le partage avec une personne : son accès suivant renverra 404. */
  revokeShare(id: string, userId: string) {
    return this.http.delete<void>(`/api/tracks/${id}/shares/${userId}`);
  }
}