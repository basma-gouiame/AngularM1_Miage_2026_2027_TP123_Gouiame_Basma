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

    req.flush({});
  });
});
