import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppComponent } from './app';
import { AuthService } from '../../shared/services/auth.service';
import { User } from '../../shared/models/user.model';
import { NotificationService } from '../../shared/services/notification.service';
import { UsageService } from '../../shared/services/usage.service';
import { AvatarService } from '../../shared/services/avatar.service';

describe('AppComponent (navigation)', () => {
  const me: User = { id: 'u1', name: 'Alice', email: 'alice@example.com', createdAt: '2026-01-01' };
  let currentUser: ReturnType<typeof signal<User | null>>;
  let notifications: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; refresh: ReturnType<typeof vi.fn>; markAllRead: ReturnType<typeof vi.fn>; items: ReturnType<typeof signal>; unreadCount: ReturnType<typeof signal<number>>; error: ReturnType<typeof signal<string>> };

  beforeEach(() => {
    currentUser = signal<User | null>(null);
    notifications = {
      start: vi.fn(),
      stop: vi.fn(),
      refresh: vi.fn(),
      markAllRead: vi.fn(),
      items: signal([]),
      unreadCount: signal(0),
      error: signal(''),
    };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: NotificationService, useValue: notifications },
        { provide: UsageService, useValue: { usage: signal(null), refresh: vi.fn(), clear: vi.fn() } },
        { provide: AvatarService, useValue: { avatar: () => signal({ status: 'none' }), clear: vi.fn() } },
        {
          provide: AuthService,
          useValue: { currentUser, token: signal(null), profile: vi.fn(() => of(me)), logout: vi.fn() },
        },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(AppComponent);
    await fixture.whenStable();
    return fixture;
  }

  const friendsLink = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) => a.textContent?.trim() === 'Amis');

  it('n’affiche pas le lien « Amis » quand on n’est pas connecté', async () => {
    const fixture = await render();
    expect(friendsLink(fixture.nativeElement)).toBeUndefined();
  });

  it('affiche le lien « Amis » vers /friends quand on est connecté', async () => {
    currentUser.set(me);
    const fixture = await render();
    expect(friendsLink(fixture.nativeElement)?.getAttribute('href')).toBe('/friends');
  });

  it('le lien disparaît à la déconnexion', async () => {
    currentUser.set(me);
    const fixture = await render();
    currentUser.set(null);
    await fixture.whenStable();
    expect(friendsLink(fixture.nativeElement)).toBeUndefined();
  });
  it('accès au Studio par « Ouvrir le Studio » (carte de la barre latérale), seulement quand on est connecté', async () => {
    const studio = (root: HTMLElement) =>
      [...root.querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.textContent?.trim() === 'Ouvrir le Studio');
    const fixture = await render();
    expect(studio(fixture.nativeElement)).toBeUndefined();
    currentUser.set(me);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(studio(root)?.getAttribute('href')).toBe('/studio');
    expect(studio(root)?.closest('aside.sidebar .promo')).not.toBeNull();
    // Plus de doublon : ni dans la navigation latérale, ni dans la barre du haut.
    const others = [...root.querySelectorAll<HTMLAnchorElement>('nav a, .topbar a')].filter(
      (a) => a.getAttribute('href') === '/studio',
    );
    expect(others).toEqual([]);
  });
  it('notifications : cloche et interrogation seulement connecté ; arrêt à la déconnexion et en quittant', async () => {
    const fixture = await render();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-notification-bell')).toBeNull();
    expect(notifications.start).not.toHaveBeenCalled();

    currentUser.set(me);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-notification-bell .bell')).not.toBeNull();
    expect(notifications.start).toHaveBeenCalledTimes(1);

    notifications.stop.mockClear();
    currentUser.set(null); // déconnexion
    await fixture.whenStable();
    expect(notifications.stop).toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).querySelector('app-notification-bell')).toBeNull();

    notifications.stop.mockClear();
    fixture.destroy(); // on quitte l'application
    expect(notifications.stop).toHaveBeenCalled();
  });
  it('barre latérale : jauge de l’espace réellement utilisé (quota réel des enregistrements), masquée sans données', async () => {
    const usage = TestBed.inject(UsageService) as unknown as { usage: ReturnType<typeof signal> };
    currentUser.set(me);
    const fixture = await render();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.usage')).toBeNull();
    usage.usage.set({ usedBytes: 3 * 1024 * 1024, tracksBytes: 1024 * 1024, performancesBytes: 2 * 1024 * 1024, performancesQuotaBytes: 8 * 1024 * 1024 });
    await fixture.whenStable();
    expect(root.querySelector('.usage-line')?.textContent).toContain('3.0 Mo utilisés');
    expect(root.querySelector('.gauge')?.getAttribute('aria-valuenow')).toBe('25');
    expect(root.querySelector('.promo a')?.getAttribute('href')).toBe('/studio');
    // Le vrai nom est affiché en haut (« Profil (…) ») ; plus de bloc utilisateur en bas de la barre latérale.
    expect(root.querySelector('.profile-link')?.textContent).toContain('Profil (Alice)');
    expect(root.querySelector('.profile-link')?.getAttribute('href')).toBe('/profile');
    expect(root.querySelector('aside .me')).toBeNull();
  });

  it('Ctrl+K met le focus sur la recherche de la bibliothèque (navigation si besoin)', async () => {
    currentUser.set(me);
    const fixture = await render();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    expect(navigate).toHaveBeenCalledWith('/tracks');
    fixture.destroy();
  });
});
