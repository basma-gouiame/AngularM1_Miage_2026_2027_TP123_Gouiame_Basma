import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDuration, RECORDINGS_PAGE_SIZE, RecordingsListComponent } from './recordings-list';
import { PerformanceService } from '../../shared/services/performance.service';
import { Performance } from '../../shared/models/performance.model';

describe('RecordingsListComponent', () => {
  const item = (i: number, overrides: Partial<Performance> = {}): Performance => ({
    id: `p${i}`,
    ownerId: 'u1',
    trackId: 't1',
    trackTitle: 'Blues en Mi',
    title: `Prise ${i}`,
    mimeType: 'video/webm',
    size: 2 * 1024 * 1024,
    durationMs: 75_000,
    visibility: 'private',
    createdAt: '2026-11-30T10:00:00.000Z',
    ...overrides,
  });
  const page = (items: Performance[], extra = {}) => of({ items, page: 1, limit: 6, total: items.length, pages: 1, ...extra });

  let service: { list: ReturnType<typeof vi.fn>; media: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<RecordingsListComponent>;
  let component: RecordingsListComponent;
  let root: HTMLElement;

  async function create() {
    fixture = TestBed.createComponent(RecordingsListComponent);
    component = fixture.componentInstance;
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  }

  beforeEach(() => {
    service = {
      list: vi.fn(() => page([item(1), item(2)])),
      media: vi.fn(() => of(new Blob(['video'], { type: 'video/webm' }))),
      delete: vi.fn(() => of(undefined)),
    };
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: PerformanceService, useValue: service }],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:video'), revokeObjectURL: vi.fn() });
  });

  afterEach(() => vi.restoreAllMocks());

  it('formatDuration en m:ss', () => {
    expect(formatDuration(75_000)).toBe('1:15');
    expect(formatDuration(4_400)).toBe('0:04');
  });

  it('liste mes enregistrements : titre, piste, durée, taille, date', async () => {
    await create();
    expect(service.list).toHaveBeenCalledWith(1, RECORDINGS_PAGE_SIZE);
    const cards = [...root.querySelectorAll('.recording-card')];
    expect(cards).toHaveLength(2);
    expect(cards[0].querySelector('.title')?.textContent).toBe('Prise 1');
    expect(cards[0].querySelector('.track')?.textContent).toContain('Blues en Mi');
    expect(cards[0].textContent).toContain('1:15 · 2.0 Mo · 30/11/2026');
  });

  it('liste vide : invitation à utiliser « 🎥 Enregistrer » ; erreur affichée', async () => {
    service.list.mockReturnValue(page([]));
    await create();
    expect(root.querySelector('.empty')?.textContent).toContain('🎥 Enregistrer');

    service.list.mockReturnValue(throwError(() => ({ status: 500, error: { message: 'Erreur serveur' } })));
    component.load();
    await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('Erreur serveur');
  });

  it('▶ Lire charge la vidéo (Blob → ObjectURL) ; changer de vidéo révoque la précédente ; Fermer', async () => {
    await create();
    (root.querySelectorAll<HTMLButtonElement>('button.play')[0]).click();
    await fixture.whenStable();
    expect(service.media).toHaveBeenCalledWith('p1');
    expect(root.querySelector('video')?.getAttribute('src')).toBe('blob:video');
    expect(root.querySelector('.recording-card')?.classList).toContain('playing');

    component.play(item(2));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video');
    expect(component.playingId()).toBe('p2');

    root.querySelector<HTMLButtonElement>('.close-player')!.click();
    await fixture.whenStable();
    expect(root.querySelector('video')).toBeNull();
  });

  it('lecture refusée (404) : message et liste rechargée', async () => {
    service.media.mockReturnValue(throwError(() => ({ status: 404 })));
    await create();
    service.list.mockClear();
    component.play(item(1));
    await fixture.whenStable();
    expect(component.error()).toContain("n'est plus accessible");
    expect(service.list).toHaveBeenCalled();
  });

  it('🗑 Supprimer : confirmation, DELETE, message et rechargement ; annuler ne fait rien', async () => {
    await create();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    component.remove(item(1));
    expect(service.delete).not.toHaveBeenCalled();

    service.list.mockReturnValue(page([item(2)]));
    root.querySelector<HTMLButtonElement>('button.delete')!.click();
    await fixture.whenStable();
    expect(window.confirm).toHaveBeenLastCalledWith('Supprimer définitivement « Prise 1 » ?');
    expect(service.delete).toHaveBeenCalledWith('p1');
    expect(root.querySelector('[role="status"]')?.textContent).toBe('« Prise 1 » supprimé.');
    expect(root.querySelectorAll('.recording-card')).toHaveLength(1);
  });

  it('supprimer la vidéo en cours de lecture ferme le lecteur', async () => {
    await create();
    component.play(item(1));
    component.remove(item(1));
    expect(component.videoUrl()).toBe('');
  });

  it('pagination : pages suivantes ; quitter révoque la vidéo', async () => {
    service.list.mockReturnValue(page([item(1)], { total: 7, pages: 2 }));
    await create();
    expect(root.querySelector('.pager')?.textContent).toContain('Page 1 / 2');
    component.go(2);
    expect(service.list).toHaveBeenLastCalledWith(2, RECORDINGS_PAGE_SIZE);

    component.play(item(1));
    fixture.destroy();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:video');
  });
});
