import { TrackVisibility } from './track.model';

/** Vidéo play-back sauvegardée (image de la caméra + musique de la piste). */
export interface Performance {
  id: string;
  ownerId: string;
  trackId: string;
  /** Titre de la piste jouée. */
  trackTitle: string;
  title: string;
  mimeType: string;
  size: number;
  durationMs: number;
  visibility: TrackVisibility;
  createdAt: string;
}

/** Métadonnées envoyées avec la vidéo. */
export interface PerformanceUpload {
  trackId: string;
  durationMs: number;
  title?: string;
}
