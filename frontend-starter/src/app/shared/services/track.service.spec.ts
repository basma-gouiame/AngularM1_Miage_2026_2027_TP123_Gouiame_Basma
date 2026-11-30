import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TrackService } from './track.service';

describe('TrackService', () => {
  let service: TrackService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(TrackService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('list() transmet page et limit en paramètres de requête', () => {
    service.list(2, 10).subscribe();

    const req = httpMock.expectOne((r) => r.url === '/api/tracks');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('limit')).toBe('10');

    req.flush({ items: [], page: 2, limit: 10, total: 0, pages: 1 });
  });

  it('delete() appelle DELETE /api/tracks/:id', () => {
    service.delete('abc123').subscribe();

    const req = httpMock.expectOne('/api/tracks/abc123');
    expect(req.request.method).toBe('DELETE');

    req.flush(null);
  });

  it('upload() envoie un FormData en POST avec le suivi de progression activé', () => {
    const file = new File(['abc'], 'song.mp3', { type: 'audio/mpeg' });
    service.upload(file, 'Ma piste').subscribe();

    const req = httpMock.expectOne('/api/tracks');
    expect(req.request.method).toBe('POST');
    expect(req.request.reportProgress).toBe(true);
    expect(req.request.body instanceof FormData).toBe(true);
    expect((req.request.body as FormData).get('title')).toBe('Ma piste');
    expect((req.request.body as FormData).get('visibility')).toBe('private');

    req.flush({});
  });

  it('upload() transmet la visibilité choisie', () => {
    const file = new File(['abc'], 'song.mp3', { type: 'audio/mpeg' });
    service.upload(file, 'Ma piste', 'public').subscribe();

    const req = httpMock.expectOne('/api/tracks');
    expect((req.request.body as FormData).get('visibility')).toBe('public');

    req.flush({});
  });

  it("list() envoie scope=mine par défaut", () => {
    service.list().subscribe();

    const req = httpMock.expectOne((r) => r.url === '/api/tracks');
    expect(req.request.params.get('scope')).toBe('mine');

    req.flush({ items: [], page: 1, limit: 5, total: 0, pages: 1 });
  });

  it("list() transmet scope=public pour l'onglet Public", () => {
    service.list(1, 5, 'public').subscribe();

    const req = httpMock.expectOne((r) => r.url === '/api/tracks');
    expect(req.request.params.get('scope')).toBe('public');

    req.flush({ items: [], page: 1, limit: 5, total: 0, pages: 1 });
  });

  it("list() n'envoie pas q quand la recherche est vide ou blanche", () => {
    service.list(1, 5, 'mine', '   ').subscribe();

    const req = httpMock.expectOne((r) => r.url === '/api/tracks');
    expect(req.request.params.has('q')).toBe(false);

    req.flush({ items: [], page: 1, limit: 5, total: 0, pages: 1 });
  });

  it('list() transmet q nettoyé des espaces avec le scope', () => {
    service.list(1, 5, 'public', '  été  ').subscribe();

    const req = httpMock.expectOne((r) => r.url === '/api/tracks');
    expect(req.request.params.get('q')).toBe('été');
    expect(req.request.params.get('scope')).toBe('public');

    req.flush({ items: [], page: 1, limit: 5, total: 0, pages: 1 });
  });

  it('recent() appelle GET /api/tracks/recent avec limit=8 par défaut', () => {
    let count = -1;
    service.recent().subscribe((response) => (count = response.items.length));

    const req = httpMock.expectOne((r) => r.url === '/api/tracks/recent');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('limit')).toBe('8');

    req.flush({ items: [{ id: 'a' }, { id: 'b' }] });
    expect(count).toBe(2);
  });

  it('update() envoie PATCH /api/tracks/:id avec les champs modifiés', () => {
    let result: unknown;
    service.update('abc123', { visibility: 'public' }).subscribe((track) => (result = track));

    const req = httpMock.expectOne('/api/tracks/abc123');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ visibility: 'public' });

    req.flush({ id: 'abc123', visibility: 'public' });
    expect(result).toEqual({ id: 'abc123', visibility: 'public' });
  });
  // ------------------------------------------------------------ partages (étape 4)

  it("list() transmet scope=shared pour l'onglet « Partagées avec moi »", () => {
    service.list(1, 5, 'shared').subscribe();
    const req = httpMock.expectOne((r) => r.url === '/api/tracks');
    expect(req.request.params.get('scope')).toBe('shared');
    req.flush({ items: [], page: 1, limit: 5, total: 0, pages: 1 });
  });

  it('shares() appelle GET /api/tracks/:id/shares', () => {
    let result: unknown;
    service.shares('t1').subscribe((value) => (result = value));
    const req = httpMock.expectOne('/api/tracks/t1/shares');
    expect(req.request.method).toBe('GET');
    req.flush({ items: [{ id: 'u2', name: 'Bob' }] });
    expect(result).toEqual({ items: [{ id: 'u2', name: 'Bob' }] });
  });

  it('setShares() envoie PUT /api/tracks/:id/shares avec { userIds }', () => {
    service.setShares('t1', ['u2', 'u3']).subscribe();
    const req = httpMock.expectOne('/api/tracks/t1/shares');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ userIds: ['u2', 'u3'] });
    req.flush({ items: [] });
  });

  it('revokeShare() appelle DELETE /api/tracks/:id/shares/:userId', () => {
    service.revokeShare('t1', 'u2').subscribe();
    const req = httpMock.expectOne('/api/tracks/t1/shares/u2');
    expect(req.request.method).toBe('DELETE');
    req.flush(null);
  });
  // ------------------------------------------------------------ likes et commentaires

  it('like() / unlike() : PUT et DELETE /api/tracks/:id/like', () => {
    service.like('t1').subscribe();
    const put = httpMock.expectOne('/api/tracks/t1/like');
    expect(put.request.method).toBe('PUT');
    put.flush({ likeCount: 1, likedByMe: true });

    service.unlike('t1').subscribe();
    const del = httpMock.expectOne('/api/tracks/t1/like');
    expect(del.request.method).toBe('DELETE');
    del.flush({ likeCount: 0, likedByMe: false });
  });

  it('comments(), addComment() (texte nettoyé) et deleteComment()', () => {
    service.comments('t1').subscribe();
    const get = httpMock.expectOne('/api/tracks/t1/comments');
    expect(get.request.method).toBe('GET');
    get.flush({ items: [] });

    service.addComment('t1', '  Bravo  ').subscribe();
    const post = httpMock.expectOne('/api/tracks/t1/comments');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ text: 'Bravo' });
    post.flush({});

    service.deleteComment('t1', 'c1').subscribe();
    const del = httpMock.expectOne('/api/tracks/t1/comments/c1');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
  });
  it('likers() appelle GET /api/tracks/:id/likes', () => {
    service.likers('t1').subscribe();
    const req = httpMock.expectOne('/api/tracks/t1/likes');
    expect(req.request.method).toBe('GET');
    req.flush({ items: [] });
  });
});
