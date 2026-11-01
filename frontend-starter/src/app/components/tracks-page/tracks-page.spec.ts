import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TracksPageComponent } from './tracks-page';
import { TrackService } from '../../shared/services/track.service';

describe('TracksPageComponent', () => {
  const sampleTrack = {
    id: 't1',
    title: 'Blues en Mi',
    originalName: 'blues.mp3',
    mimeType: 'audio/mpeg',
    size: 2048,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  let fakeService: {
    list: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    upload: ReturnType<typeof vi.fn>;
    audio: ReturnType<typeof vi.fn>;
  };
  let component: TracksPageComponent;

  beforeEach(() => {
    fakeService = {
      list: vi.fn(() => of({ items: [sampleTrack], page: 1, limit: 5, total: 1, pages: 1 })),
      delete: vi.fn(() => of(undefined)),
      upload: vi.fn(),
      audio: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: TrackService, useValue: fakeService }],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    component = TestBed.createComponent(TracksPageComponent).componentInstance;
  });

  afterEach(() => vi.restoreAllMocks());

  it('remove() confirme, appelle TrackService.delete puis recharge la liste', () => {
    fakeService.list.mockClear(); // ignore le chargement initial du constructeur

    component.remove(sampleTrack as never);

    expect(window.confirm).toHaveBeenCalled();
    expect(fakeService.delete).toHaveBeenCalledWith('t1');
    expect(fakeService.list).toHaveBeenCalledTimes(1);
    expect(component.notice()?.kind).toBe('success');
  });

  it("remove() n'appelle pas delete si l'utilisateur annule", () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    component.remove(sampleTrack as never);

    expect(fakeService.delete).not.toHaveBeenCalled();
  });

  it("remove() affiche une erreur et recharge la liste si la piste n'existe plus (404)", () => {
    fakeService.delete.mockReturnValue(throwError(() => ({ status: 404 })));
    fakeService.list.mockClear();

    component.remove(sampleTrack as never);

    expect(component.notice()?.kind).toBe('error');
    expect(fakeService.list).toHaveBeenCalledTimes(1);
  });

  it('load() expose un message après un échec HTTP', () => {
    fakeService.list.mockReturnValue(throwError(() => ({ error: { message: 'Boom' } })));

    component.load();

    expect(component.error()).toBe('Boom');
    expect(component.loading()).toBe(false);
  });
});
