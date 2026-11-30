import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationBellComponent } from './notification-bell';
import { NotificationService } from '../../shared/services/notification.service';
import { AppNotification } from '../../shared/models/notification.model';

describe('NotificationBellComponent', () => {
  const items: AppNotification[] = [
    { id: 'n1', type: 'track-liked', read: false, createdAt: '2026-11-30T10:00:00.000Z', actor: { id: 'u2', name: 'Bob' }, track: { id: 't1', title: 'Blues' } },
    { id: 'n2', type: 'friend-request', read: true, createdAt: '2026-11-29T10:00:00.000Z', actor: { id: 'u3', name: '<img src=x onerror=alert(1)>' }, track: null },
  ];
  let fake: {
    items: ReturnType<typeof signal<AppNotification[]>>;
    unreadCount: ReturnType<typeof signal<number>>;
    error: ReturnType<typeof signal<string>>;
    refresh: ReturnType<typeof vi.fn>;
    markAllRead: ReturnType<typeof vi.fn>;
  };
  let fixture: ComponentFixture<NotificationBellComponent>;
  let root: HTMLElement;

  async function create() {
    fixture = TestBed.createComponent(NotificationBellComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  }

  beforeEach(() => {
    fake = {
      items: signal(items),
      unreadCount: signal(1),
      error: signal(''),
      refresh: vi.fn(),
      markAllRead: vi.fn(() => fake.unreadCount.set(0)),
    };
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: NotificationService, useValue: fake }],
    });
  });

  it('pastille du nombre de non lues (absente à 0, « 9+ » au-delà de 9)', async () => {
    await create();
    expect(root.querySelector('.badge')?.textContent).toBe('1');
    fake.unreadCount.set(14);
    await fixture.whenStable();
    expect(root.querySelector('.badge')?.textContent).toBe('9+');
    fake.unreadCount.set(0);
    await fixture.whenStable();
    expect(root.querySelector('.badge')).toBeNull();
  });

  it('ouvrir la liste : rafraîchit, phrases en français, non lues mises en évidence', async () => {
    await create();
    root.querySelector<HTMLButtonElement>('.bell')!.click();
    await fixture.whenStable();
    expect(fake.refresh).toHaveBeenCalled();
    const lines = [...root.querySelectorAll('li')];
    expect(lines[0].querySelector('.text')?.textContent).toBe('Bob a aimé « Blues »');
    expect(lines[0].classList).toContain('unread');
    expect(lines[1].classList).not.toContain('unread');
  });

  it('texte affiché sans HTML : un nom piégé reste du texte', async () => {
    await create();
    root.querySelector<HTMLButtonElement>('.bell')!.click();
    await fixture.whenStable();
    expect(root.querySelectorAll('li .text')[1].textContent).toBe('<img src=x onerror=alert(1)> vous a invité');
    expect(root.querySelector('li img')).toBeNull();
  });

  it('« Tout marquer comme lu » ; Échap ferme la liste ; liste vide', async () => {
    await create();
    root.querySelector<HTMLButtonElement>('.bell')!.click();
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('.mark-read')!.click();
    await fixture.whenStable();
    expect(fake.markAllRead).toHaveBeenCalled();
    expect(root.querySelector<HTMLButtonElement>('.mark-read')!.disabled).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(root.querySelector('.dropdown')).toBeNull();

    fake.items.set([]);
    root.querySelector<HTMLButtonElement>('.bell')!.click();
    await fixture.whenStable();
    expect(root.querySelector('.empty')?.textContent).toBe('Aucune notification.');
  });
});
