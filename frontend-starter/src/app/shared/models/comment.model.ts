import { PublicUser } from './friend.model';

/** Commentaire sur une piste (texte brut, à afficher par interpolation). */
export interface TrackComment {
  id: string;
  text: string;
  createdAt: string;
  author: PublicUser;
  /** Auteur ou propriétaire de la piste : indication d'interface, revérifiée par le serveur. */
  canDelete: boolean;
}

/** État d'un « j'aime » renvoyé par PUT / DELETE /tracks/:id/like. */
export interface LikeState {
  likeCount: number;
  likedByMe: boolean;
}

/** Longueur maximale d'un commentaire (même règle que le serveur). */
export const COMMENT_MAX = 500;

/** Personne qui a aimé une piste (GET /tracks/:id/likes, propriétaire uniquement). */
export interface Liker {
  id: string;
  name: string;
  /** Date du « j'aime ». */
  createdAt: string;
}
