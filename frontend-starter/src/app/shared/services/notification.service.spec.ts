import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTIFICATIONS_POLL_MS, NotificationService } from './notification.service';

describe('NotificationService', () => {
  let service: NotificationService;
  let http: HttpTestingController;
  const response = {
    unreadCount: 2,
    items: [{ id: 'n1', type: 'track-liked', read: false, createdAt: '2026-11-30', actor: { id: 'u2', name: 'Bob' }, track: null }],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(NotificationService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    service.stop();
    http.verify();
    vi.useRealTimers();
  });

  it('start() charge aussitôt puis interroge toutes les 30 s ; stop() arrête et vide', () => {
    vi.useFakeTimers();
    service.start();
    http.expectOne('/api/notifications').flush(response);
    expect(service.unreadCount()).toBe(2);
    expect(service.items()).toHaveLength(1);

    service.start(); // déjà démarré : pas de seconde minuterie
    vi.advanceTimersByTime(NOTIFICATIONS_POLL_MS - 1);
    http.expectNone('/api/notifications');
    vi.advanceTimersByTime(1);
    http.expectOne('/api/notifications').flush(response);

    service.stop();
    expect(service.polling).toBe(false);
    expect(service.unreadCount()).toBe(0);
    expect(service.items()).toEqual([]);
    vi.advanceTimersByTime(NOTIFICATIONS_POLL_MS * 3);
    http.expectNone('/api/notifications');
  });

  it('une erreur de rafraîchissement affiche un message sans arrêter l’interrogation', () => {
    vi.useFakeTimers();
    service.start();
    http.expectOne('/api/notifications').flush(null, { status: 500, statusText: 'Erreur' });
    expect(service.error()).toBe('Notifications indisponibles pour le moment.');
    vi.advanceTimersByTime(NOTIFICATIONS_POLL_MS);
    http.expectOne('/api/notifications').flush(response);
    expect(service.error()).toBe('');
  });

  it('markAllRead() : POST /api/notifications/read puis tout est lu localement', () => {
    service.refresh();
    http.expectOne('/api/notifications').flush(response);
    service.markAllRead();
    const req = http.expectOne('/api/notifications/read');
    expect(req.request.method).toBe('POST');
    req.flush({ unreadCount: 0 });
    expect(service.unreadCount()).toBe(0);
    expect(service.items().every((n) => n.read)).toBe(true);
  });
});
