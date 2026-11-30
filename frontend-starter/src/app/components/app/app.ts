import { Component, computed, effect, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AuthService } from '../../shared/services/auth.service';
import { NotificationService } from '../../shared/services/notification.service';
import { NotificationBellComponent } from '../notification-bell/notification-bell';
import { IconComponent } from '../icon/icon';
import { UsageService } from '../../shared/services/usage.service';
import { formatSize } from '../../shared/utils/format-size';
import { AvatarComponent } from '../avatar/avatar';
import { AvatarService } from '../../shared/services/avatar.service';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, NotificationBellComponent, IconComponent, AvatarComponent],
  host: { '(document:keydown)': 'onKeydown($event)' },
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationService);
  readonly usage = inject(UsageService);
  private readonly avatars = inject(AvatarService);

  /** Barre latérale repliée sur mobile : ouverte par le bouton menu. */
  readonly menuOpen = signal(false);
  readonly exact = { paths: 'exact', queryParams: 'exact', matrixParams: 'ignored', fragment: 'ignored' } as const;
  readonly isMac = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');
  readonly formatSize = formatSize;
  /** Part du quota réel des enregistrements (0 à 100). */
  readonly recordingsPercent = computed(() => {
    const u = this.usage.usage();
    if (!u || u.performancesQuotaBytes <= 0) return 0;
    return Math.min(100, Math.round((100 * u.performancesBytes) / u.performancesQuotaBytes));
  });

  constructor() {
    // L'espace utilisé change après un envoi ou une suppression : rafraîchi à chaque navigation.
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => {
        if (this.auth.currentUser()) this.usage.refresh();
      });

    // Interrogation des notifications seulement quand on est connecté :
    // démarrée à la connexion, arrêtée à la déconnexion.
    effect(() => {
      if (this.auth.currentUser()) {
        this.notifications.start();
        this.usage.refresh();
      } else {
        this.notifications.stop();
        this.usage.clear();
        this.avatars.clear(); // ObjectURL des photos libérées à la déconnexion
      }
    });
  }

  /** En quittant l'application, on arrête l'interrogation. */
  ngOnDestroy(): void {
    this.notifications.stop();
  }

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

  toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  closeMenu(): void {
    this.menuOpen.set(false);
  }

  /** ⌘K / Ctrl+K : focus sur la recherche de la bibliothèque (Échap ferme le menu mobile). */
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') this.closeMenu();
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && this.auth.currentUser()) {
      event.preventDefault();
      this.focusLibrarySearch();
    }
  }

  /** Depuis une autre page, on va d'abord à la bibliothèque, puis on donne le focus au champ. */
  focusLibrarySearch(): void {
    const focus = () => document.getElementById('track-search')?.focus();
    if (this.router.url.split('?')[0] === '/tracks') {
      focus();
      return;
    }
    void this.router.navigateByUrl('/tracks').then(() => setTimeout(focus));
  }

  logout(): void {
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}