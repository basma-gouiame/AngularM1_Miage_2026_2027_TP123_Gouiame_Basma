/** Public user data returned by the API. */
export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  /** Vrai si l'utilisateur a une photo de profil (GET /users/:id/avatar). */
  hasAvatar?: boolean;
}
