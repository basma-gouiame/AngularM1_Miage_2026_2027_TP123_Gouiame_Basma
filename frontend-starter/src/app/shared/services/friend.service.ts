import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  FriendRequestResult,
  FriendsOverview,
  UserSearchResult,
} from '../models/friend.model';

/** Opérations HTTP liées aux amis et à la recherche d'utilisateurs. */
@Injectable({ providedIn: 'root' })
export class FriendService {
  private readonly http = inject(HttpClient);

  /** Mes amis, mes invitations reçues et envoyées. */
  overview() {
    return this.http.get<FriendsOverview>('/api/friends');
  }

  /** Recherche d'utilisateurs par nom (2 caractères minimum côté serveur). */
  search(q: string) {
    return this.http.get<{ items: UserSearchResult[] }>('/api/users/search', {
      params: { q: q.trim() },
    });
  }

  /**
   * Invite un utilisateur. Si lui m'avait déjà invité, le serveur accepte son
   * invitation (status 'accepted') : c'est ce qu'utilise « Accepter » dans la recherche.
   */
  invite(userId: string) {
    return this.http.post<FriendRequestResult>('/api/friends/requests', { userId });
  }

  /** Accepte une invitation reçue. */
  accept(requestId: string) {
    return this.http.post<FriendRequestResult>(`/api/friends/requests/${requestId}/accept`, {});
  }

  /** Refuse (reçue) ou annule (envoyée) une invitation. */
  deleteRequest(requestId: string) {
    return this.http.delete<void>(`/api/friends/requests/${requestId}`);
  }

  /** Retire un ami. */
  removeFriend(userId: string) {
    return this.http.delete<void>(`/api/friends/${userId}`);
  }
}
