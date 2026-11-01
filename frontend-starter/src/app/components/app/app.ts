import { Component, inject, OnInit } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../shared/services/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  ngOnInit(): void {
    // Un token peut survivre à un rechargement de page (localStorage) alors que
    // le Signal currentUser, lui, repart à null. On recharge donc le profil au
    // démarrage si un token existe déjà. Si ce token est expiré, le backend
    // renverra 401 et errorInterceptor se chargera de déconnecter proprement.
    if (this.auth.token() && !this.auth.currentUser()) {
      this.auth.profile().subscribe({
        error: () => console.warn('[AppComponent] Session expirée au démarrage'),
      });
    }
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}