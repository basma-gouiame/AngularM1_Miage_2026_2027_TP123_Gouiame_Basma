/** Visibilité d'une piste : privée (défaut) ou visible par tous les utilisateurs connectés. */
export type TrackVisibility = 'private' | 'public';

/**
 * Onglet de la bibliothèque, transmis à l'API dans le paramètre `scope` :
 * mes pistes, celles partagées avec moi, ou les pistes publiques.
 */
export type TrackScope = 'mine' | 'shared' | 'public';

/** Audio track metadata returned by the API. */
export interface Track {
  id: string;
  ownerId: string;
  /** Présent dans les listes : nom du propriétaire (jamais son email). */
  ownerName?: string;
  title: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  visibility: TrackVisibility;
  /**
   * Nombre de personnes avec qui la piste est partagée. Fourni par l'API
   * uniquement au propriétaire ; absent pour les pistes d'autrui.
   */
  sharedCount?: number;
  /** Nombre de « j'aime » (dans les listes). */
  likeCount?: number;
  /** Vrai si l'utilisateur connecté aime la piste (dans les listes). */
  likedByMe?: boolean;
}

/** Champs modifiables par le propriétaire (PATCH /api/tracks/:id). */
export interface TrackPatch {
  title?: string;
  visibility?: TrackVisibility;
}

/** Destinataire d'un partage : identifiant et nom seulement (jamais l'email). */
export interface ShareRecipient {
  id: string;
  name: string;
}
