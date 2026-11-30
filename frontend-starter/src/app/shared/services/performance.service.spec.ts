import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { baseVideoType, PerformanceService } from './performance.service';

describe('PerformanceService', () => {
  let service: PerformanceService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(PerformanceService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('baseVideoType : retire les paramètres de codec (sinon Multer refuse la vidéo)', () => {
    expect(baseVideoType('video/webm;codecs=vp9,opus')).toBe('video/webm');
    expect(baseVideoType('video/mp4;codecs=avc1,mp4a')).toBe('video/mp4');
    expect(baseVideoType('')).toBe('video/webm');
  });

  it('upload() : POST multipart avec progression, type de base et métadonnées', async () => {
    const video = new Blob(['video'], { type: 'video/webm;codecs=vp9,opus' });
    service.upload(video, { trackId: 't1', durationMs: 12345.6, title: '  Ma prise ' }).subscribe();

    const req = http.expectOne('/api/performances');
    expect(req.request.method).toBe('POST');
    expect(req.request.reportProgress).toBe(true);
    const body = req.request.body as FormData;
    expect(body.get('trackId')).toBe('t1');
    expect(body.get('durationMs')).toBe('12346');
    expect(body.get('title')).toBe('Ma prise');
    const file = body.get('video') as File;
    expect(file.type).toBe('video/webm');
    expect(file.name).toBe('performance.webm');
    req.flush({});
  });

  it('upload() sans titre : le champ title est omis (titre par défaut côté serveur)', () => {
    service.upload(new Blob(['v'], { type: 'video/mp4' }), { trackId: 't1', durationMs: 1000 }).subscribe();
    const req = http.expectOne('/api/performances');
    expect((req.request.body as FormData).has('title')).toBe(false);
    expect(((req.request.body as FormData).get('video') as File).name).toBe('performance.mp4');
    req.flush({});
  });

  it('list(), media() et delete() appellent les bonnes routes', () => {
    service.list(2, 6).subscribe();
    const list = http.expectOne((r) => r.url === '/api/performances');
    expect(list.request.params.get('page')).toBe('2');
    expect(list.request.params.get('limit')).toBe('6');
    list.flush({ items: [], page: 2, limit: 6, total: 0, pages: 1 });

    service.media('p1').subscribe();
    const media = http.expectOne('/api/performances/p1/media');
    expect(media.request.responseType).toBe('blob');
    media.flush(new Blob(['v']));

    service.delete('p1').subscribe();
    const del = http.expectOne('/api/performances/p1');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
  });
});
