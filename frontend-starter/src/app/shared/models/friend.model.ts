/** Relation entre l'utilisateur connecté et un autre utilisateur. */
export type UserRelation = 'none' | 'friend' | 'request-sent' | 'request-received';

/** Ce que l'API montre d'un autre utilisateur : jamais son email. */
export interface PublicUser {
  id: string;
  name: string;
}

/** Résultat de GET /api/users/search. */
export interface UserSearchResult extends PublicUser {
  relation: UserRelation;
}

/** Invitation vue de l'utilisateur connecté : `user` est l'autre personne. */
export interface FriendRequest {
  id: string;
  user: PublicUser;
  createdAt: string;
}

/** Réponse d'une invitation : `accepted` en cas d'invitation croisée. */
export interface FriendRequestResult extends FriendRequest {
  status: 'pending' | 'accepted';
}

/** Réponse de GET /api/friends. */
export interface FriendsOverview {
  friends: PublicUser[];
  received: FriendRequest[];
  sent: FriendRequest[];
}
