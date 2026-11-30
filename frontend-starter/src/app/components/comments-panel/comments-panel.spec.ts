import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommentsPanelComponent, commentErrorMessage } from './comments-panel';
import { TrackService } from '../../shared/services/track.service';
import { TrackComment } from '../../shared/models/comment.model';

describe('CommentsPanelComponent', () => {
  const c = (id: string, overrides: Partial<TrackComment> = {}): TrackComment => ({
    id,
    text: `Commentaire ${id}`,
    createdAt: '2026-11-30T10:00:00.000Z',
    author: { id: 'u2', name: 'Bob' },
    canDelete: false,
    ...overrides,
  });

  let service: {
    comments: ReturnType<typeof vi.fn>;
    addComment: ReturnType<typeof vi.fn>;
    deleteComment: ReturnType<typeof vi.fn>;
  };
  let fixture: ComponentFixture<CommentsPanelComponent>;
  let component: CommentsPanelComponent;
  let root: HTMLElement;
  let counts: number[];

  async function create() {
    fixture = TestBed.createComponent(CommentsPanelComponent);
    component = fixture.componentInstance;
    root = fixture.nativeElement as HTMLElement;
    counts = [];
    component.count.subscribe((n) => counts.push(n));
    fixture.componentRef.setInput('trackId', 't1');
    await fixture.whenStable();
  }
  const type = async (value: string) => {
    const area = root.querySelector<HTMLTextAreaElement>('textarea')!;
    area.value = value;
    area.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };

  beforeEach(() => {
    service = {
      comments: vi.fn(() => of({ items: [c('c1'), c('c2', { author: { id: 'u1', name: 'Alice' }, canDelete: true })] })),
      addComment: vi.fn((_id: string, text: string) =>
        of(c('c3', { text: text.trim(), author: { id: 'u1', name: 'Alice' }, canDelete: true })),
      ),
      deleteComment: vi.fn(() => of(undefined)),
    };
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: TrackService, useValue: service }],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => vi.restoreAllMocks());

  it('charge les commentaires de la piste : auteur (nom seulement), date, texte ; émet le nombre', async () => {
    await create();
    expect(service.comments).toHaveBeenCalledWith('t1');
    const items = [...root.querySelectorAll('.comment')];
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('.author')?.textContent).toBe('Bob');
    expect(items[0].querySelector('.text')?.textContent).toBe('Commentaire c1');
    expect(items[0].textContent).toContain('30/11/2026');
    expect(counts).toEqual([2]);
  });

  it('🗑 seulement sur les commentaires que je peux supprimer', async () => {
    await create();
    const items = [...root.querySelectorAll('.comment')];
    expect(items[0].querySelector('.delete')).toBeNull();
    expect(items[1].querySelector('.delete')).not.toBeNull();
  });

  it("un commentaire qui ressemble à du HTML est affiché comme du texte, sans créer d'élément", async () => {
    service.comments.mockReturnValue(of({ items: [c('x', { text: '<img src=x onerror="alert(1)"><b>gras</b>' })] }));
    await create();
    const text = root.querySelector('.text')!;
    expect(text.textContent).toBe('<img src=x onerror="alert(1)"><b>gras</b>');
    expect(root.querySelector('.text img, .text b')).toBeNull();
  });

  it('Publier : désactivé si vide ou blanc ; envoie le texte, l’ajoute à la liste et vide le champ', async () => {
    await create();
    const post = root.querySelector<HTMLButtonElement>('button.post')!;
    expect(post.disabled).toBe(true);
    await type('    ');
    expect(post.disabled).toBe(true);

    await type('  Super piste  ');
    expect(post.disabled).toBe(false);
    expect(root.querySelector('.counter')?.textContent?.trim()).toBe('485 / 500');
    post.click();
    await fixture.whenStable();

    expect(service.addComment).toHaveBeenCalledWith('t1', '  Super piste  ');
    expect([...root.querySelectorAll('.text')].map((t) => t.textContent)).toContain('Super piste');
    expect(root.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('');
    expect(counts.at(-1)).toBe(3);
  });

  it('500 caractères au plus (attribut maxlength) ; refus du serveur affiché', async () => {
    service.addComment.mockReturnValue(throwError(() => ({ status: 400, error: { message: 'Commentaire limité à 500 caractères' } })));
    await create();
    expect(root.querySelector('textarea')?.getAttribute('maxlength')).toBe('500');
    await type('Trop long côté serveur');
    component.post();
    await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('Commentaire limité à 500 caractères');
  });

  it('Supprimer : confirmation, DELETE, retiré de la liste ; annuler ne fait rien', async () => {
    await create();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    component.remove(component.comments()[1]);
    expect(service.deleteComment).not.toHaveBeenCalled();

    root.querySelector<HTMLButtonElement>('.delete')!.click();
    await fixture.whenStable();
    expect(service.deleteComment).toHaveBeenCalledWith('t1', 'c2');
    expect(root.querySelectorAll('.comment')).toHaveLength(1);
    expect(counts.at(-1)).toBe(1);
  });

  it('piste devenue inaccessible (404) : message clair, conservé après la resynchronisation', async () => {
    await create();
    service.deleteComment.mockReturnValue(throwError(() => ({ status: 404 })));
    service.comments.mockReturnValue(throwError(() => ({ status: 404 })));
    component.remove(component.comments()[1]);
    await fixture.whenStable();
    expect(component.error()).toBe("Cette piste ou ce commentaire n'est plus accessible.");
    expect(commentErrorMessage({ status: 500 }, 'Repli')).toBe('Repli');
  });

  it('aucun commentaire : message vide', async () => {
    service.comments.mockReturnValue(of({ items: [] }));
    await create();
    expect(root.querySelector('.empty')?.textContent).toBe("Aucun commentaire pour l'instant.");
  });
});
