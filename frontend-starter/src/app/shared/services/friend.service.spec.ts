import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FriendService } from './friend.service';

describe('FriendService', () => {
  let service: FriendService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(FriendService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('overview() appelle GET /api/friends', () => {
    let friends = -1;
    service.overview().subscribe((o) => (friends = o.friends.length));

    const req = httpMock.expectOne('/api/friends');
    expect(req.request.method).toBe('GET');
    req.flush({ friends: [{ id: 'u2', name: 'Bob' }], received: [], sent: [] });
    expect(friends).toBe(1);
  });

  it('search() appelle GET /api/users/search avec q nettoyé', () => {
    service.search('  élo ').subscribe();

    const req = httpMock.expectOne((r) => r.url === '/api/users/search');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('q')).toBe('élo');
    req.flush({ items: [] });
  });

  it('invite() envoie POST /api/friends/requests { userId }', () => {
    service.invite('u2').subscribe();

    const req = httpMock.expectOne('/api/friends/requests');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ userId: 'u2' });
    req.flush({ id: 'r1', user: { id: 'u2', name: 'Bob' }, createdAt: '', status: 'pending' });
  });

  it('accept() envoie POST /api/friends/requests/:id/accept', () => {
    service.accept('r1').subscribe();

    const req = httpMock.expectOne('/api/friends/requests/r1/accept');
    expect(req.request.method).toBe('POST');
    req.flush({ id: 'r1', user: { id: 'u2', name: 'Bob' }, createdAt: '', status: 'accepted' });
  });

  it('deleteRequest() envoie DELETE /api/friends/requests/:id', () => {
    service.deleteRequest('r1').subscribe();

    const req = httpMock.expectOne('/api/friends/requests/r1');
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
  });

  it('removeFriend() envoie DELETE /api/friends/:userId', () => {
    service.removeFriend('u2').subscribe();

    const req = httpMock.expectOne('/api/friends/u2');
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
  });
});
