import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpEvent } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Page } from '../models/page.model';
import { Performance, PerformanceUpload } from '../models/performance.model';
import { extensionFor } from './recorder.service';

/**
 * Type de base d'un type MIME : « video/webm;codecs=vp9,opus » → « video/webm ».
 * Multer (busboy) ne sait pas lire les paramètres avec une virgule et
 * refuserait la vidéo : on envoie donc toujours le type de base.
 */
export function baseVideoType(mimeType: string): string {
  const base = mimeType.split(';')[0].trim().toLowerCase();
  return base.startsWith('video/mp4') ? 'video/mp4' : 'video/webm';
}

/** Opérations HTTP sur les performances (vidéos play-back). */
@Injectable({ providedIn: 'root' })
export class PerformanceService {
  private readonly http = inject(HttpClient);

  /** Envoie la vidéo avec suivi de progression (comme l'envoi d'une piste). */
  upload(video: Blob, meta: PerformanceUpload): Observable<HttpEvent<Performance>> {
    const type = baseVideoType(video.type);
    const body = new FormData();
    body.append('trackId', meta.trackId);
    body.append('durationMs', String(Math.max(1, Math.round(meta.durationMs))));
    if (meta.title?.trim()) body.append('title', meta.title.trim());
    body.append('video', new Blob([video], { type }), `performance.${extensionFor(type)}`);
    return this.http.post<Performance>('/api/performances', body, { reportProgress: true, observe: 'events' });
  }

  /** Mes enregistrements, paginés. */
  list(page = 1, limit = 6) {
    return this.http.get<Page<Performance>>('/api/performances', { params: { page, limit } });
  }

  /** La vidéo, chargée en Blob (le JWT passe dans l'en-tête, comme pour l'audio). */
  media(id: string) {
    return this.http.get(`/api/performances/${id}/media`, { responseType: 'blob' });
  }

  delete(id: string) {
    return this.http.delete<void>(`/api/performances/${id}`);
  }
}
