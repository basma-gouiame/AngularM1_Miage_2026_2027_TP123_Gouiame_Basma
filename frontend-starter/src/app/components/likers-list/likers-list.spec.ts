import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LikersListComponent } from './likers-list';
import { TrackService } from '../../shared/services/track.service';

describe('LikersListComponent', () => {
  let service: { likers: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<LikersListComponent>;
  let root: HTMLElement;

  async function create() {
    fixture = TestBed.createComponent(LikersListComponent);
    root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('trackId', 't1');
    await fixture.whenStable();
  }

  beforeEach(() => {
    service = {
      likers: vi.fn(() =>
        of({
          items: [
            { id: 'u3', name: 'Carol', createdAt: '2026-11-30T12:00:00.000Z' },
            { id: 'u2', name: 'Bob', createdAt: '2026-11-29T10:00:00.000Z' },
          ],
        }),
      ),
    };
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: TrackService, useValue: service }],
    });
  });

  it('affiche « Aimé par » : noms et dates, dans l’ordre du serveur (plus récent d’abord)', async () => {
    await create();
    expect(service.likers).toHaveBeenCalledWith('t1');
    expect(root.querySelector('h3')?.textContent).toContain('Aimé par');
    const items = [...root.querySelectorAll('li')];
    expect(items.map((li) => li.querySelector('.name')?.textContent)).toEqual(['Carol', 'Bob']);
    expect(items[0].querySelector('.date')?.textContent).toBe('30/11/2026');
  });

  it('liste vide : « Personne n’a encore aimé cette piste »', async () => {
    service.likers.mockReturnValue(of({ items: [] }));
    await create();
    expect(root.querySelector('.empty')?.textContent).toBe("Personne n'a encore aimé cette piste.");
  });

  it('un nom qui ressemble à du HTML est affiché comme du texte', async () => {
    service.likers.mockReturnValue(of({ items: [{ id: 'u9', name: '<b>Eve</b>', createdAt: '2026-11-30' }] }));
    await create();
    expect(root.querySelector('.name')?.textContent).toBe('<b>Eve</b>');
    expect(root.querySelector('.name b')).toBeNull();
  });

  it('refus du serveur (404) : message clair', async () => {
    service.likers.mockReturnValue(throwError(() => ({ status: 404 })));
    await create();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe("Cette piste n'existe plus ou ne vous appartient pas.");
  });
});
