import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FRIEND_SEARCH_DEBOUNCE_MS,
  FriendsPageComponent,
  removeFriendConfirmation,
} from './friends-page';
import { FriendService } from '../../shared/services/friend.service';
import { AvatarService } from '../../shared/services/avatar.service';
import { signal } from '@angular/core';
import { FriendsOverview, UserSearchResult } from '../../shared/models/friend.model';

describe('FriendsPageComponent', () => {
  const overview: FriendsOverview = {
    friends: [{ id: 'u2', name: 'Bob' }],
    received: [{ id: 'r1', user: { id: 'u3', name: 'Carol' }, createdAt: '2026-11-30' }],
    sent: [{ id: 'r2', user: { id: 'u4', name: 'Dave' }, createdAt: '2026-11-30' }],
  };

  const results: UserSearchResult[] = [
    { id: 'u5', name: 'Élodie Aucune', relation: 'none' },
    { id: 'u4', name: 'Dave', relation: 'request-sent' },
    { id: 'u3', name: 'Carol', relation: 'request-received' },
    { id: 'u2', name: 'Bob', relation: 'friend' },
  ];

  let service: {
    overview: ReturnType<typeof vi.fn>;
    search: ReturnType<typeof vi.fn>;
    invite: ReturnType<typeof vi.fn>;
    accept: ReturnType<typeof vi.fn>;
    deleteRequest: ReturnType<typeof vi.fn>;
    removeFriend: ReturnType<typeof vi.fn>;
  };
  let fixture: ComponentFixture<FriendsPageComponent>;
  let component: FriendsPageComponent;
  let root: HTMLElement;

  function create() {
    fixture = TestBed.createComponent(FriendsPageComponent);
    component = fixture.componentInstance;
    root = fixture.nativeElement as HTMLElement;
  }

  /** Lance une recherche immédiatement (sans attendre le debounce) et rend la page. */
  async function searchNow(term: string) {
    component.query.setValue(term);
    component.applySearch(term);
    await fixture.whenStable();
  }

  const buttonIn = (selector: string, label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>(`${selector} button`)].find((b) => b.textContent?.includes(label));

  beforeEach(() => {
    service = {
      overview: vi.fn(() => of(overview)),
      search: vi.fn(() => of({ items: results })),
      invite: vi.fn(() => of({ id: 'r9', user: { id: 'u5', name: 'Élodie Aucune' }, createdAt: '', status: 'pending' })),
      accept: vi.fn(() => of({ ...overview.received[0], status: 'accepted' })),
      deleteRequest: vi.fn(() => of(undefined)),
      removeFriend: vi.fn(() => of(undefined)),
    };
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: FriendService, useValue: service }, { provide: AvatarService, useValue: { avatar: () => signal({ status: 'none' }) } }],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ------------------------------------------------------------ trois sections

  it('affiche les trois sections : amis, invitations reçues, invitations envoyées', async () => {
    create();
    await fixture.whenStable();

    expect(root.querySelector('.friends')?.textContent).toContain('Bob');
    expect(root.querySelector('.received')?.textContent).toContain('Carol');
    expect(root.querySelector('.sent')?.textContent).toContain('Dave');
    expect(buttonIn('.received', 'Accepter')).toBeTruthy();
    expect(buttonIn('.received', 'Refuser')).toBeTruthy();
    expect(buttonIn('.sent', 'Annuler')).toBeTruthy();
    expect(buttonIn('.friends', 'Retirer')).toBeTruthy();
  });

  it('affiche les états vides', async () => {
    service.overview.mockReturnValue(of({ friends: [], received: [], sent: [] }));
    create();
    await fixture.whenStable();

    expect(root.textContent).toContain("Vous n'avez pas encore d'amis.");
    expect(root.textContent).toContain('Aucune invitation reçue.');
    expect(root.textContent).toContain('Aucune invitation en attente.');
  });

  it('affiche une erreur si les listes ne peuvent pas être chargées', async () => {
    service.overview.mockReturnValue(throwError(() => ({ status: 500, error: { message: 'Serveur indisponible' } })));
    create();
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Serveur indisponible');
  });

  // ------------------------------------------------------------ actions sur les listes

  it('Accepter une invitation reçue appelle accept puis recharge', async () => {
    create();
    await fixture.whenStable();
    service.overview.mockClear();

    buttonIn('.received', 'Accepter')?.click();

    expect(service.accept).toHaveBeenCalledWith('r1');
    expect(service.overview).toHaveBeenCalledTimes(1);
    expect(component.notice()).toEqual({ kind: 'success', text: 'Vous êtes maintenant ami avec Carol.' });
  });

  it('Refuser et Annuler suppriment l’invitation concernée', async () => {
    create();
    await fixture.whenStable();

    buttonIn('.received', 'Refuser')?.click();
    expect(service.deleteRequest).toHaveBeenCalledWith('r1');

    buttonIn('.sent', 'Annuler')?.click();
    expect(service.deleteRequest).toHaveBeenCalledWith('r2');
  });

  it('Retirer demande la confirmation « Ses partages seront annulés » puis retire', async () => {
    create();
    await fixture.whenStable();

    buttonIn('.friends', 'Retirer')?.click();

    expect(window.confirm).toHaveBeenCalledWith('Retirer Bob de vos amis ? Ses partages seront annulés.');
    expect(removeFriendConfirmation('Bob')).toContain('Ses partages seront annulés');
    expect(service.removeFriend).toHaveBeenCalledWith('u2');
  });

  it("Retirer n'appelle pas le serveur si l'on annule la confirmation", async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    create();
    await fixture.whenStable();

    buttonIn('.friends', 'Retirer')?.click();

    expect(service.removeFriend).not.toHaveBeenCalled();
  });

  it('une action en échec affiche le message et resynchronise les listes', async () => {
    service.accept.mockReturnValue(throwError(() => ({ status: 404 })));
    create();
    await fixture.whenStable();
    service.overview.mockClear();

    buttonIn('.received', 'Accepter')?.click();
    await fixture.whenStable();

    expect(component.notice()).toEqual({ kind: 'error', text: "Cette invitation ou cet ami n'existe plus." });
    expect(root.querySelector('.notice[role="alert"]')).not.toBeNull();
    expect(service.overview).toHaveBeenCalledTimes(1);
    expect(component.busyId()).toBeNull();
  });

  it('un 409 affiche le message du serveur', async () => {
    create();
    await searchNow('elo');
    service.invite.mockReturnValue(throwError(() => ({ status: 409, error: { message: 'Invitation déjà envoyée' } })));

    component.actOnResult(results[0]);

    expect(component.notice()?.text).toBe('Invitation déjà envoyée');
  });

  // ------------------------------------------------------------ recherche avec debounce

  it("taper vite n'envoie qu'une requête, 300 ms après la dernière frappe", () => {
    vi.useFakeTimers();
    create();

    for (const value of ['e', 'el', 'elo', 'elod']) {
      component.query.setValue(value);
      vi.advanceTimersByTime(100);
    }
    expect(service.search).not.toHaveBeenCalled();

    vi.advanceTimersByTime(FRIEND_SEARCH_DEBOUNCE_MS - 101);
    expect(service.search).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(service.search).toHaveBeenCalledTimes(1);
    expect(service.search).toHaveBeenCalledWith('elod');
  });

  it('moins de 2 caractères : aucune requête et un message d’aide', async () => {
    vi.useFakeTimers();
    create();
    component.query.setValue(' e ');
    vi.advanceTimersByTime(FRIEND_SEARCH_DEBOUNCE_MS);
    vi.useRealTimers();
    await fixture.whenStable();

    expect(service.search).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Saisissez au moins 2 caractères.');
  });

  it('Effacer vide la recherche et les résultats', async () => {
    create();
    await searchNow('elo');
    expect(component.results().length).toBe(4);

    component.clearSearch();
    await fixture.whenStable();

    expect(component.query.value).toBe('');
    expect(component.results()).toEqual([]);
    expect(root.querySelector('.results')).toBeNull();
  });

  it('une réponse lente d’une ancienne recherche est ignorée', () => {
    const slow$ = new Subject<{ items: UserSearchResult[] }>();
    service.search.mockReturnValueOnce(slow$).mockReturnValueOnce(of({ items: [results[3]] }));
    create();

    component.applySearch('ancienne');
    component.applySearch('nouvelle');
    slow$.next({ items: results });

    expect(component.results()).toEqual([results[3]]);
  });

  it('affiche « aucun utilisateur trouvé » et les erreurs de recherche', async () => {
    service.search.mockReturnValueOnce(of({ items: [] }));
    create();
    await searchNow('zz');
    expect(root.textContent).toContain('Aucun utilisateur trouvé pour « zz ».');

    service.search.mockReturnValueOnce(throwError(() => ({ status: 400, error: { message: 'Saisissez au moins 2 caractères' } })));
    await searchNow('yy');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Saisissez au moins 2 caractères');
  });

  // ------------------------------------------------------------ boutons selon la relation

  it('affiche le bouton adapté à chaque relation', async () => {
    create();
    await searchNow('elo');

    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.results button.relation')];
    const byRelation = Object.fromEntries(buttons.map((b) => [b.dataset['relation'], b]));

    expect(byRelation['none'].textContent?.trim()).toBe('Inviter');
    expect(byRelation['none'].disabled).toBe(false);
    expect(byRelation['request-sent'].textContent?.trim()).toBe('Invitation envoyée');
    expect(byRelation['request-sent'].disabled).toBe(true);
    expect(byRelation['request-received'].textContent?.trim()).toBe('Accepter');
    expect(byRelation['request-received'].disabled).toBe(false);
    expect(byRelation['friend'].textContent?.trim()).toBe('✓ Ami');
    expect(byRelation['friend'].disabled).toBe(true);
  });

  it('Inviter envoie l’invitation puis relance la recherche pour mettre à jour la relation', async () => {
    create();
    await searchNow('elo');
    service.search.mockClear();

    (root.querySelector<HTMLButtonElement>('button[data-relation="none"]'))?.click();

    expect(service.invite).toHaveBeenCalledWith('u5');
    expect(component.notice()?.text).toBe('Invitation envoyée à Élodie Aucune.');
    expect(service.search).toHaveBeenCalledWith('elo');
  });

  it('Accepter dans la recherche passe par l’invitation croisée (invite)', async () => {
    service.invite.mockReturnValue(of({ id: 'r1', user: { id: 'u3', name: 'Carol' }, createdAt: '', status: 'accepted' }));
    create();
    await searchNow('elo');

    (root.querySelector<HTMLButtonElement>('button[data-relation="request-received"]'))?.click();

    expect(service.invite).toHaveBeenCalledWith('u3');
    expect(component.notice()?.text).toBe('Vous êtes maintenant ami avec Carol.');
  });

  it('les relations « envoyée » et « ami » ne déclenchent aucune action', () => {
    create();
    component.actOnResult(results[1]);
    component.actOnResult(results[3]);
    expect(service.invite).not.toHaveBeenCalled();
  });
});
