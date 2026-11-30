import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShareDialogComponent, ShareUpdate, shareErrorMessage } from './share-dialog';
import { TrackService } from '../../shared/services/track.service';
import { FriendService } from '../../shared/services/friend.service';
import { Track } from '../../shared/models/track.model';
import { publicConfirmation } from '../../shared/utils/public-confirmation';

describe('ShareDialogComponent', () => {
  const track: Track = {
    id: 't1',
    ownerId: 'u1',
    title: 'Blues en Mi',
    originalName: 'blues.mp3',
    mimeType: 'audio/mpeg',
    size: 1,
    createdAt: '2026-11-30T10:00:00.000Z',
    visibility: 'private',
    sharedCount: 1,
  };
  const bob = { id: 'u2', name: 'Bob' };
  const carol = { id: 'u3', name: 'Carol' };
  const dave = { id: 'u4', name: 'Dave' };

  let tracks: {
    shares: ReturnType<typeof vi.fn>;
    setShares: ReturnType<typeof vi.fn>;
    revokeShare: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let friends: { overview: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<ShareDialogComponent>;
  let component: ShareDialogComponent;
  let root: HTMLElement;
  let changes: ShareUpdate[];
  let closedCount: number;

  async function render(input: Track = track) {
    fixture = TestBed.createComponent(ShareDialogComponent);
    component = fixture.componentInstance;
    root = fixture.nativeElement as HTMLElement;
    changes = [];
    closedCount = 0;
    component.changed.subscribe((change) => changes.push(change));
    component.closed.subscribe(() => (closedCount += 1));
    fixture.componentRef.setInput('track', input);
    await fixture.whenStable();
  }

  const text = (selector: string) => root.querySelector(selector)?.textContent?.trim() ?? '';
  const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;

  beforeEach(() => {
    tracks = {
      shares: vi.fn(() => of({ items: [bob] })),
      setShares: vi.fn((_id: string, ids: string[]) =>
        of({ items: [bob, carol, dave].filter((u) => ids.includes(u.id)) }),
      ),
      revokeShare: vi.fn(() => of(undefined)),
      update: vi.fn((id: string, patch: Partial<Track>) => of({ ...track, id, ...patch })),
    };
    friends = { overview: vi.fn(() => of({ friends: [bob, carol, dave], received: [], sent: [] })) };

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: TrackService, useValue: tracks },
        { provide: FriendService, useValue: friends },
      ],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => vi.restoreAllMocks());

  // ------------------------------------------------------------ chargement

  it('charge mes amis et les destinataires ; seuls les amis sans accès sont à cocher', async () => {
    await render();

    expect(tracks.shares).toHaveBeenCalledWith('t1');
    expect(friends.overview).toHaveBeenCalled();
    expect(text('#share-title')).toBe('Partager « Blues en Mi »');

    const boxes = [...root.querySelectorAll('.friends li')].map((li) => li.textContent?.trim());
    expect(boxes).toEqual(['Carol', 'Dave']);
    const recipients = [...root.querySelectorAll('.recipients li')];
    expect(recipients).toHaveLength(1);
    expect(recipients[0].textContent).toContain('Bob');
    expect(recipients[0].querySelector('button.revoke')?.textContent?.trim()).toBe('Révoquer');
    expect(text('#share-recipients')).toBe('Partagée avec (1)');
  });

  it('états vides : aucun ami, tous les amis ont accès, aucun destinataire', async () => {
    friends.overview.mockReturnValue(of({ friends: [], received: [], sent: [] }));
    tracks.shares.mockReturnValue(of({ items: [] }));
    await render();
    expect(text('.empty-friends')).toContain("Vous n'avez pas encore d'amis");
    expect(text('.no-recipient')).toBe("Cette piste n'est partagée avec personne.");

    friends.overview.mockReturnValue(of({ friends: [bob], received: [], sent: [] }));
    tracks.shares.mockReturnValue(of({ items: [bob] }));
    await render();
    expect(text('.all-shared')).toBe('Tous vos amis ont déjà accès à cette piste.');
  });

  it('erreur de chargement affichée (404 → message explicite)', async () => {
    tracks.shares.mockReturnValue(throwError(() => ({ status: 404 })));
    await render();
    expect(text('[role="alert"]')).toBe("Cette piste n'existe plus ou ne vous appartient pas.");
  });

  // ------------------------------------------------------------ partager

  it('« Partager » est désactivé tant que rien n’est coché', async () => {
    await render();
    expect(button('button.share').disabled).toBe(true);
    component.share();
    expect(tracks.setShares).not.toHaveBeenCalled();
  });

  it('cocher puis Partager envoie la liste COMPLÈTE (existants + cochés) et met à jour l’affichage', async () => {
    await render();
    const [carolBox, daveBox] = [...root.querySelectorAll<HTMLInputElement>('.friends input')];
    carolBox.click();
    daveBox.click();
    await fixture.whenStable();
    expect(button('button.share').disabled).toBe(false);

    button('button.share').click();
    await fixture.whenStable();

    expect(tracks.setShares).toHaveBeenCalledWith('t1', ['u2', 'u3', 'u4']);
    expect(text('#share-recipients')).toBe('Partagée avec (3)');
    expect(text('.all-shared')).toBe('Tous vos amis ont déjà accès à cette piste.');
    expect(text('[role="status"]')).toBe('Piste partagée avec 2 amis.');
    expect(changes).toEqual([{ id: 't1', visibility: 'private', sharedCount: 3 }]);
  });

  it('décocher retire un ami de la sélection', async () => {
    await render();
    component.toggle('u3');
    component.toggle('u3');
    expect(component.isSelected('u3')).toBe(false);
    expect(component.selected().size).toBe(0);
  });

  it('refus du serveur (400 non-ami) : message affiché, rien n’est émis, état rechargé', async () => {
    tracks.setShares.mockReturnValue(
      throwError(() => ({ status: 400, error: { message: "Vous ne pouvez partager une piste qu'avec vos amis" } })),
    );
    await render();
    tracks.shares.mockClear();
    component.toggle('u3');
    component.share();
    await fixture.whenStable();

    expect(text('[role="alert"]')).toBe("Vous ne pouvez partager une piste qu'avec vos amis");
    expect(changes).toEqual([]);
    expect(tracks.shares).toHaveBeenCalledTimes(1);
  });

  // ------------------------------------------------------------ révoquer

  it('Révoquer appelle DELETE, retire la personne et émet le nouveau compte', async () => {
    await render();
    button('button.revoke').click();
    await fixture.whenStable();

    expect(tracks.revokeShare).toHaveBeenCalledWith('t1', 'u2');
    expect(text('.no-recipient')).toBe("Cette piste n'est partagée avec personne.");
    expect(text('[role="status"]')).toBe('Partage avec Bob révoqué.');
    expect(changes).toEqual([{ id: 't1', visibility: 'private', sharedCount: 0 }]);
    // Bob redevient cochable.
    expect([...root.querySelectorAll('.friends li')].map((li) => li.textContent?.trim())).toContain('Bob');
  });

  it('Révoquer un partage déjà révoqué ailleurs (404) : message et rechargement', async () => {
    tracks.revokeShare.mockReturnValue(throwError(() => ({ status: 404 })));
    await render();
    tracks.shares.mockClear();
    component.revoke(bob);
    await fixture.whenStable();

    expect(text('[role="alert"]')).toBe("Bob n'avait déjà plus accès à cette piste.");
    expect(tracks.shares).toHaveBeenCalledTimes(1);
    expect(component.revokingId()).toBeNull();
  });

  // ------------------------------------------------------------ visibilité

  it('Public : confirmation puis PATCH, bouton actif et changement émis', async () => {
    await render();
    button('button.vis-public').click();
    await fixture.whenStable();

    expect(window.confirm).toHaveBeenCalledWith(publicConfirmation('Blues en Mi'));
    expect(tracks.update).toHaveBeenCalledWith('t1', { visibility: 'public' });
    expect(button('button.vis-public').getAttribute('aria-pressed')).toBe('true');
    expect(changes).toEqual([{ id: 't1', visibility: 'public', sharedCount: 1 }]);
  });

  it('Public annulé à la confirmation : rien n’est envoyé, Privé reste actif', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await render();
    button('button.vis-public').click();
    await fixture.whenStable();

    expect(tracks.update).not.toHaveBeenCalled();
    expect(button('button.vis-private').getAttribute('aria-pressed')).toBe('true');
  });

  it('Privé depuis Public : sans confirmation ; même valeur : aucun appel', async () => {
    await render({ ...track, visibility: 'public' });
    component.setVisibility('public');
    expect(tracks.update).not.toHaveBeenCalled();

    component.setVisibility('private');
    expect(window.confirm).not.toHaveBeenCalled();
    expect(tracks.update).toHaveBeenCalledWith('t1', { visibility: 'private' });
    expect(component.visibility()).toBe('private');
  });

  it('erreur de changement de visibilité affichée', async () => {
    tracks.update.mockReturnValue(throwError(() => ({ status: 500, error: { message: 'Erreur serveur' } })));
    await render();
    component.setVisibility('public');
    await fixture.whenStable();
    expect(text('[role="alert"]')).toBe('Erreur serveur');
    expect(component.visibility()).toBe('private');
  });

  // ------------------------------------------------------------ fermeture

  it('✕, clic sur le fond et Échap ferment la fenêtre', async () => {
    await render();
    button('.close').click();
    root.querySelector<HTMLElement>('.backdrop')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closedCount).toBe(3);
  });

  it('shareErrorMessage : 404 explicite, sinon message serveur ou repli', () => {
    expect(shareErrorMessage({ status: 404 }, 'x')).toContain("n'existe plus");
    expect(shareErrorMessage({ status: 400, error: { message: 'Non' } }, 'x')).toBe('Non');
    expect(shareErrorMessage({ status: 500 }, 'Repli')).toBe('Repli');
  });
});
