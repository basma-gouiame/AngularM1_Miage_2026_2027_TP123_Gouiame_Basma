import { inject } from '@angular/core';
import { HttpInterceptorFn } from '@angular/common/http';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

/**
 * Intercepte les réponses HTTP. Si l'API renvoie un 401 (token absent, invalide
 * ou expiré), on nettoie l'état local et on renvoie l'utilisateur vers /login.
 * L'erreur est ensuite re-propagée pour que le composant appelant puisse aussi
 * afficher un message si besoin (ex: mauvais identifiants au login).
 */
export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return next(request).pipe(
    catchError((error) => {
      if (error?.status === 401) {
        console.warn('[errorInterceptor] 401 reçu, session invalide ou expirée');
        auth.logout();
        void router.navigateByUrl('/login');
      }
      return throwError(() => error);
    }),
  );
};