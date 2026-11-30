import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { HttpEventType } from '@angular/common/http';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publicConfirmation, TracksPageComponent } from './tracks-page';
import { TrackService } from '../../shared/services/track.service';
import { AuthService } from '../../shared/services/auth.service';
import { FriendService } from '../../shared/services/friend.service';
import { PerformanceService } from '../../shared/services/performance.service';
import { Track } from '../../shared/models/track.model';
import { User } from '../../shared/models/user.model';

describe('TracksPageComponent', () => {
  const me: User = { id: 'u1', name: 'Alice', email: 'alice@example.com', createdAt: '2026-01-01' };

  const sampleTrack: Track = {
    id: 't1',
    ownerId: 'u1',
    ownerName: 'Alice',
    title: 'Blues en Mi',
    originalName: 'blues.mp3',
    mimeType: 'audio/mpeg',
    size: 2048,
    createdAt: '2026-01-01T00:00:00.000Z',
    visibility: 'private',
  };

  const othersPublicTrack: Track = {
    ...sampleTrack,
    id: 't2',
    ownerId: 'u2',
    ownerName: 'Bob',
    title: 'Funk en La',
    visibility: 'public',
  };

  const pageValue = (items: Track[]) => ({ items, page: 1, limit: 5, total: items.length, pages: 1 });
  const page = (items: Track[]) => of(pageValue(items));

  let fakeService: {
    list: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    upload: ReturnType<typeof vi.fn>;
    audio: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    recent: ReturnType<typeof vi.fn>;
    shares: ReturnType<typeof vi.fn>;
    setShares: ReturnType<typeof vi.fn>;
    revokeShare: ReturnType<typeof vi.fn>;
    likers: ReturnType<typeof vi.fn>;
    like: ReturnType<typeof vi.fn>;
    unlike: ReturnType<typeof vi.fn>;
    comments: ReturnType<typeof vi.fn>;
  };
  let currentUser: ReturnType<typeof signal<User | null>>;
  let component: TracksPageComponent;

  function createComponent() {
    const fixture = TestBed.createComponent(TracksPageComponent);
    component = fixture.componentInstance;
    return fixture;
  }

  beforeEach(() => {
    fakeService = {
      list: vi.fn(() => page([sampleTrack])),
      delete: vi.fn(() => of(undefined)),
      upload: vi.fn(() => NEVER),
      audio: vi.fn(),
      update: vi.fn((id: string, patch: Partial<Track>) => of({ ...sampleTrack, id, ...patch })),
      recent: vi.fn(() => of({ items: [sampleTrack, othersPublicTrack] })),
      shares: vi.fn(() => of({ items: [] })),
      setShares: vi.fn(() => of({ items: [] })),
      revokeShare: vi.fn(() => of(undefined)),
      likers: vi.fn(() => of({ items: [{ id: 'u2', name: 'Bob', createdAt: '2026-11-30T10:00:00.000Z' }] })),
      like: vi.fn(() => of({ likeCount: 4, likedByMe: true })),
      unlike: vi.fn(() => of({ likeCount: 2, likedByMe: false })),
      comments: vi.fn(() => of({ items: [] })),
    };
    currentUser = signal<User | null>(me);

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: TrackService, useValue: fakeService },
        { provide: AuthService, useValue: { currentUser } },
        {
          provide: PerformanceService,
          useValue: { list: vi.fn(() => of({ items: [], page: 1, limit: 6, total: 0, pages: 1 })) },
        },
        {
          provide: FriendService,
          useValue: { overview: vi.fn(() => of({ friends: [], received: [], sent: [] })) },
        },
      ],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    createComponent();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ------------------------------------------------------------ recherche (étape 2)

  describe('recherche', () => {
    /** Le debounce est créé dans le constructeur : les faux timers doivent être installés avant. */
    function createWithFakeTimers() {
      vi.useFakeTimers();
      const fixture = createComponent();
      fakeService.list.mockClear();
      return fixture;
    }

    it("taper vite n'envoie qu'une seule requête, 300 ms après la dernière frappe", () => {
      createWithFakeTimers();

      for (const value of ['b', 'bl', 'blu', 'blue']) {
        component.query.setValue(value);
        vi.advanceTimersByTime(100);
      }
      expect(fakeService.list).not.toHaveBeenCalled();

      vi.advanceTimersByTime(199);
      expect(fakeService.list).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(fakeService.list).toHaveBeenCalledTimes(1);
      expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'mine', 'blue');
      expect(component.searchTerm()).toBe('blue');
    });

    it('la recherche remet la page à 1 et garde l’onglet actif', () => {
      createWithFakeTimers();
      component.setScope('public');
      component.go(3);
      fakeService.list.mockClear();

      component.query.setValue('  été ');
      vi.advanceTimersByTime(300);

      expect(component.page()).toBe(1);
      expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'public', 'été');
    });

    it("changer d'onglet conserve la recherche en cours", () => {
      createWithFakeTimers();
      component.query.setValue('blues');
      vi.advanceTimersByTime(300);
      fakeService.list.mockClear();

      component.setScope('public');

      expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'public', 'blues');
    });

    it('ajouter seulement des espaces ne relance pas la recherche', () => {
      createWithFakeTimers();
      component.query.setValue('blues');
      vi.advanceTimersByTime(300);
      fakeService.list.mockClear();

      component.query.setValue('blues  ');
      vi.advanceTimersByTime(300);

      expect(fakeService.list).not.toHaveBeenCalled();
    });

    it("Effacer vide le champ et recharge immédiatement, sans requête en double après le debounce", () => {
      createWithFakeTimers();
      component.query.setValue('blues');
      vi.advanceTimersByTime(300);
      fakeService.list.mockClear();

      component.clearSearch();

      expect(component.query.value).toBe('');
      expect(component.searchTerm()).toBe('');
      expect(fakeService.list).toHaveBeenCalledTimes(1);
      expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'mine', '');

      vi.advanceTimersByTime(300);
      expect(fakeService.list).toHaveBeenCalledTimes(1);
    });

    it('après Effacer, retaper la même recherche la relance', () => {
      createWithFakeTimers();
      component.query.setValue('blues');
      vi.advanceTimersByTime(300);
      component.clearSearch();
      fakeService.list.mockClear();

      component.query.setValue('blues');
      vi.advanceTimersByTime(300);

      expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'mine', 'blues');
    });

    it('une réponse lente d’une ancienne recherche n’écrase pas la nouvelle', () => {
      const slow$ = new Subject<ReturnType<typeof pageValue>>();
      fakeService.list.mockReturnValueOnce(slow$).mockReturnValueOnce(page([othersPublicTrack]));

      component.applySearch('ancienne');
      component.applySearch('nouvelle');
      slow$.next(pageValue([sampleTrack]));

      expect(component.tracks()).toEqual([othersPublicTrack]);
    });

    it('affiche « aucun résultat » avec la recherche et l’onglet', async () => {
      fakeService.list.mockReturnValue(page([]));
      const fixture = createComponent();
      component.applySearch('zzz');
      await fixture.whenStable();

      const message = (fixture.nativeElement as HTMLElement).querySelector('.no-results');
      expect(message?.textContent).toContain('Aucun résultat pour « zzz »');
      expect(message?.textContent).toContain('dans mes pistes');
    });

    it('affiche l’erreur renvoyée par le serveur', async () => {
      fakeService.list.mockReturnValue(
        throwError(() => ({ status: 400, error: { message: 'La recherche doit être un texte simple' } })),
      );
      const fixture = createComponent();
      component.applySearch('x');
      await fixture.whenStable();

      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[role="alert"]')?.textContent).toContain('La recherche doit être un texte simple');
      expect(root.querySelector('.no-results')).toBeNull();
    });

    it('le bouton ✕ apparaît dès la saisie et efface la recherche', async () => {
      const fixture = createComponent();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('.clear')).toBeNull();

      component.query.setValue('blu');
      await fixture.whenStable();
      const clear = root.querySelector<HTMLButtonElement>('.clear');
      expect(clear?.getAttribute('aria-label')).toBe('Effacer la recherche');

      clear?.click();
      await fixture.whenStable();
      expect(component.query.value).toBe('');
      expect(root.querySelector('.clear')).toBeNull();
    });
  });

  // ------------------------------------------------------------ récemment ajoutés (étape 2)

  describe('récemment ajoutés', () => {
    it("charge le bandeau à l'ouverture et l'affiche", async () => {
      const fixture = createComponent();
      await fixture.whenStable();

      expect(fakeService.recent).toHaveBeenCalled();
      const cards = (fixture.nativeElement as HTMLElement).querySelectorAll('app-recent-tracks .recent-card');
      expect(cards.length).toBe(2);
    });

    it('recharge le bandeau après un changement de visibilité', () => {
      fakeService.recent.mockClear();
      component.toggleVisibility(sampleTrack);
      expect(fakeService.recent).toHaveBeenCalledTimes(1);
    });

    it('recharge le bandeau après un envoi réussi', () => {
      fakeService.upload.mockReturnValue(of({ type: HttpEventType.Response, body: sampleTrack }));
      fakeService.recent.mockClear();
      component.file = new File(['abc'], 'song.mp3', { type: 'audio/mpeg' });

      component.upload();

      expect(fakeService.recent).toHaveBeenCalledTimes(1);
    });

    it('recharge le bandeau après une suppression', () => {
      fakeService.recent.mockClear();
      component.remove(sampleTrack);
      expect(fakeService.recent).toHaveBeenCalledTimes(1);
    });

    it('expose une erreur si le bandeau ne peut pas être chargé', () => {
      fakeService.recent.mockReturnValue(throwError(() => ({ error: { message: 'Indisponible' } })));
      component.loadRecent();
      expect(component.recentError()).toBe('Indisponible');
      expect(component.recentLoading()).toBe(false);
    });

    it('▶ dans le bandeau lance la lecture de la piste', async () => {
      fakeService.audio.mockReturnValue(NEVER);
      const fixture = createComponent();
      await fixture.whenStable();

      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('app-recent-tracks .recent-card:nth-child(2) .play')
        ?.click();

      expect(fakeService.audio).toHaveBeenCalledWith('t2');
    });
  });

  // ------------------------------------------------------------ suppression (existant)

  it('remove() confirme, appelle TrackService.delete puis recharge la liste', () => {
    fakeService.list.mockClear(); // ignore le chargement initial du constructeur

    component.remove(sampleTrack);

    expect(window.confirm).toHaveBeenCalled();
    expect(fakeService.delete).toHaveBeenCalledWith('t1');
    expect(fakeService.list).toHaveBeenCalledTimes(1);
    expect(component.notice()?.kind).toBe('success');
  });

  it("remove() n'appelle pas delete si l'utilisateur annule", () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    component.remove(sampleTrack);

    expect(fakeService.delete).not.toHaveBeenCalled();
  });

  it("remove() affiche une erreur et recharge la liste si la piste n'existe plus (404)", () => {
    fakeService.delete.mockReturnValue(throwError(() => ({ status: 404 })));
    fakeService.list.mockClear();

    component.remove(sampleTrack);

    expect(component.notice()?.kind).toBe('error');
    expect(fakeService.list).toHaveBeenCalledTimes(1);
  });

  it('load() expose un message après un échec HTTP', () => {
    fakeService.list.mockReturnValue(throwError(() => ({ error: { message: 'Boom' } })));

    component.load();

    expect(component.error()).toBe('Boom');
    expect(component.loading()).toBe(false);
  });

  // ------------------------------------------------------------ onglets

  it("charge l'onglet « Mes pistes » (scope=mine) à l'ouverture", () => {
    expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'mine', '');
    expect(component.scope()).toBe('mine');
  });

  it("setScope('public') recharge la page 1 avec scope=public", () => {
    component.go(2);
    fakeService.list.mockClear();

    component.setScope('public');

    expect(component.scope()).toBe('public');
    expect(component.page()).toBe(1);
    expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'public', '');
  });

  it("setScope() sur l'onglet déjà actif ne recharge pas", () => {
    fakeService.list.mockClear();
    component.setScope('mine');
    expect(fakeService.list).not.toHaveBeenCalled();
  });

  it('les onglets indiquent aria-selected et changent le titre de la carte', async () => {
    const fixture = createComponent();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const [mine, , pub] = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];

    expect(mine.getAttribute('aria-selected')).toBe('true');
    expect(pub.getAttribute('aria-selected')).toBe('false');

    fakeService.list.mockReturnValue(page([]));
    pub.click();
    await fixture.whenStable();

    expect(pub.getAttribute('aria-selected')).toBe('true');
    expect(root.querySelector('.row h2')?.textContent).toBe('Pistes publiques');
    expect(root.textContent).toContain('Aucune piste publique pour le moment.');
  });

  // ------------------------------------------------------------ propriétaire / autrui

  it('isOwner() compare ownerId à l’utilisateur connecté', () => {
    expect(component.isOwner(sampleTrack)).toBe(true);
    expect(component.isOwner(othersPublicTrack)).toBe(false);
  });

  it("isOwner() : profil pas encore chargé → vrai seulement dans l'onglet « Mes pistes »", () => {
    currentUser.set(null);
    expect(component.isOwner(sampleTrack)).toBe(true);
    component.setScope('public');
    expect(component.isOwner(sampleTrack)).toBe(false);
  });

  it("affiche ▶ partout, mais 🗑 et cadenas seulement sur mes pistes ; le nom du propriétaire sur celles d'autrui", async () => {
    fakeService.list.mockReturnValue(page([sampleTrack, othersPublicTrack]));
    const fixture = createComponent();
    await fixture.whenStable();
    const cards = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.track-card')];
    const [mine, others] = cards;

    expect(mine.querySelector('button.play')).not.toBeNull();
    expect(mine.querySelector('button.danger')).not.toBeNull();
    expect(mine.querySelector('button.lock')).not.toBeNull();
    expect(mine.querySelector('.owner')).toBeNull();
    expect(mine.querySelector('.badge')?.textContent).toContain('Privée');

    expect(others.querySelector('button.play')).not.toBeNull();
    expect(others.querySelector('button.danger')).toBeNull();
    expect(others.querySelector('button.lock')).toBeNull();
    expect(others.querySelector('.owner')?.textContent).toContain('par Bob');
    expect(others.querySelector('.badge')?.textContent).toContain('Publique');
  });

  // ------------------------------------------------------------ visibilité

  it('toggleVisibility() demande confirmation puis rend la piste publique', () => {
    component.toggleVisibility(sampleTrack);

    expect(window.confirm).toHaveBeenCalledWith(publicConfirmation('Blues en Mi'));
    expect(fakeService.update).toHaveBeenCalledWith('t1', { visibility: 'public' });
    expect(component.tracks()[0].visibility).toBe('public');
    expect(component.notice()?.kind).toBe('success');
    expect(component.updatingId()).toBeNull();
  });

  it("toggleVisibility() n'appelle pas le serveur si l'utilisateur annule", () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    component.toggleVisibility(sampleTrack);

    expect(fakeService.update).not.toHaveBeenCalled();
    expect(component.tracks()[0].visibility).toBe('private');
  });

  it('toggleVisibility() repasse en privé sans confirmation', () => {
    const publicTrack: Track = { ...sampleTrack, visibility: 'public' };

    component.toggleVisibility(publicTrack);

    expect(window.confirm).not.toHaveBeenCalled();
    expect(fakeService.update).toHaveBeenCalledWith('t1', { visibility: 'private' });
  });

  it("toggleVisibility() dans l'onglet Public : une piste redevenue privée déclenche un rechargement", () => {
    component.setScope('public');
    fakeService.list.mockClear();

    component.toggleVisibility({ ...sampleTrack, visibility: 'public' });

    expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'public', '');
  });

  it('toggleVisibility() affiche une erreur si le serveur répond 404', () => {
    fakeService.update.mockReturnValue(throwError(() => ({ status: 404 })));

    component.toggleVisibility(sampleTrack);

    expect(component.notice()).toEqual({
      kind: 'error',
      text: "Cette piste n'existe plus ou ne vous appartient pas.",
    });
    expect(component.updatingId()).toBeNull();
  });

  // ------------------------------------------------------------ upload

  it('upload() transmet la visibilité « public » choisie à service.upload après confirmation', () => {
    const file = new File(['abc'], 'song.mp3', { type: 'audio/mpeg' });
    component.file = file;
    component.title.setValue('Ma piste');
    component.uploadVisibility.setValue('public');

    component.upload();

    expect(window.confirm).toHaveBeenCalledWith(publicConfirmation('Ma piste'));
    expect(fakeService.upload).toHaveBeenCalledWith(file, 'Ma piste', 'public');
  });

  it("upload() en public n'envoie rien si l'utilisateur annule la confirmation", () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    component.file = new File(['abc'], 'song.mp3', { type: 'audio/mpeg' });
    component.uploadVisibility.setValue('public');

    component.upload();

    expect(fakeService.upload).not.toHaveBeenCalled();
    expect(component.uploading()).toBe(false);
  });

  it('upload() en privé (défaut) ne demande pas de confirmation', () => {
    const file = new File(['abc'], 'song.mp3', { type: 'audio/mpeg' });
    component.file = file;

    component.upload();

    expect(window.confirm).not.toHaveBeenCalled();
    expect(fakeService.upload).toHaveBeenCalledWith(file, 'song.mp3', 'private');
  });
  // ------------------------------------------------------------ partage (étape 4)

  describe('partage', () => {
    const sharedWithMe: Track = {
      ...sampleTrack,
      id: 't3',
      ownerId: 'u2',
      ownerName: 'Bob',
      title: 'Bossa de Bob',
      visibility: 'private',
    };
    const mineShared: Track = { ...sampleTrack, sharedCount: 2 };

    it('trois onglets ; « Partagées avec moi » charge scope=shared, avec titre et message vide', async () => {
      const fixture = createComponent();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Mes pistes', 'Partagées avec moi', 'Public', 'Enregistrements']);

      fakeService.list.mockClear();
      fakeService.list.mockReturnValue(page([]));
      tabs[1].click();
      await fixture.whenStable();

      expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'shared', '');
      expect(tabs[1].getAttribute('aria-selected')).toBe('true');
      expect(root.querySelector('.row h2')?.textContent).toBe('Partagées avec moi');
      expect(root.textContent).toContain("Aucune piste n'est partagée avec vous pour le moment.");
    });

    it('« aucun résultat » dans l’onglet partagé', async () => {
      fakeService.list.mockReturnValue(page([]));
      const fixture = createComponent();
      component.setScope('shared');
      component.applySearch('zzz');
      await fixture.whenStable();
      const message = (fixture.nativeElement as HTMLElement).querySelector('.no-results');
      expect(message?.textContent).toContain('dans les pistes partagées avec moi');
    });

    it('piste partagée avec moi : badge 👥, propriétaire affiché, ni Partager ni cadenas ni 🗑', async () => {
      fakeService.list.mockReturnValue(page([sharedWithMe]));
      const fixture = createComponent();
      component.setScope('shared');
      await fixture.whenStable();
      const card = (fixture.nativeElement as HTMLElement).querySelector('.track-card')!;

      expect(card.querySelector('.badge.shared')?.textContent).toContain('Partagée avec vous');
      expect(card.textContent).not.toContain('Privée');
      expect(card.querySelector('.owner')?.textContent).toContain('par Bob');
      expect(card.querySelector('button.play')).not.toBeNull();
      expect(card.querySelector('button.share-btn')).toBeNull();
      expect(card.querySelector('button.lock')).toBeNull();
      expect(card.querySelector('button.danger')).toBeNull();
    });

    it('ma piste partagée : badge « partagée avec N » ; aucun badge si N = 0', async () => {
      fakeService.list.mockReturnValue(page([mineShared, { ...sampleTrack, id: 't9', sharedCount: 0 }]));
      const fixture = createComponent();
      await fixture.whenStable();
      const [shared, notShared] = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.track-card')];

      expect(shared.querySelector('.shared-count')?.textContent).toContain('partagée avec 2');
      expect(shared.textContent).toContain('Privée');
      expect(notShared.querySelector('.shared-count')).toBeNull();
    });

    it('le bouton 👥 ouvre la fenêtre Partager pour cette piste, ✕ la ferme', async () => {
      fakeService.list.mockReturnValue(page([mineShared]));
      const fixture = createComponent();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('app-share-dialog')).toBeNull();

      root.querySelector<HTMLButtonElement>('button.share-btn')!.click();
      await fixture.whenStable();

      expect(component.sharingTrack()?.id).toBe('t1');
      expect(root.querySelector('[role="dialog"]')?.textContent).toContain('Partager « Blues en Mi »');
      expect(fakeService.shares).toHaveBeenCalledWith('t1');

      root.querySelector<HTMLButtonElement>('[role="dialog"] .close')!.click();
      await fixture.whenStable();
      expect(root.querySelector('app-share-dialog')).toBeNull();
    });

    it('onShareChanged() met à jour la carte et recharge le bandeau', () => {
      component.tracks.set([mineShared]);
      fakeService.recent.mockClear();
      fakeService.list.mockClear();

      component.onShareChanged({ id: 't1', visibility: 'private', sharedCount: 1 });

      expect(component.tracks()[0].sharedCount).toBe(1);
      expect(fakeService.recent).toHaveBeenCalledTimes(1);
      expect(fakeService.list).not.toHaveBeenCalled();
    });

    it("onShareChanged() dans l'onglet Public : une piste redevenue privée déclenche un rechargement", () => {
      component.setScope('public');
      fakeService.list.mockClear();
      component.onShareChanged({ id: 't1', visibility: 'private', sharedCount: 0 });
      expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'public', '');
    });
  });
  it('bouton « 🎥 Enregistrer » vers le play-back (titre transmis) sur chaque piste lisible', async () => {
    fakeService.list.mockReturnValue(page([sampleTrack, othersPublicTrack]));
    const fixture = createComponent();
    await fixture.whenStable();
    const links = [...(fixture.nativeElement as HTMLElement).querySelectorAll('a.sing-link')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/tracks/t1/playback?title=Blues%20en%20Mi',
      '/tracks/t2/playback?title=Funk%20en%20La',
    ]);
    expect(links[0].textContent?.trim()).toBe('Enregistrer');
  });
  it('onglet « 🎥 Enregistrements » : affiche mes enregistrements à la place de la liste des pistes', async () => {
    const fixture = createComponent();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    fakeService.list.mockClear();

    tabs[3].click();
    await fixture.whenStable();
    expect(tabs[3].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('aria-selected')).toBe('false');
    expect(root.querySelector('app-recordings-list')).not.toBeNull();
    expect(root.querySelector('#track-search')).toBeNull();
    expect(fakeService.list).not.toHaveBeenCalled();

    tabs[0].click(); // retour sur « Mes pistes », même onglet de pistes qu'avant : rechargement quand même
    await fixture.whenStable();
    expect(root.querySelector('app-recordings-list')).toBeNull();
    expect(fakeService.list).toHaveBeenCalledWith(1, 5, 'mine', '');
  });
  // ------------------------------------------------------------ likes et commentaires

  describe('likes et commentaires', () => {
    it('♥ avec compteur sur chaque carte ; état « aimé » visible', async () => {
      fakeService.list.mockReturnValue(
        page([{ ...sampleTrack, likeCount: 3, likedByMe: false }, { ...othersPublicTrack, likeCount: 5, likedByMe: true }]),
      );
      const fixture = createComponent();
      await fixture.whenStable();
      const likes = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button.like')];
      expect(likes.map((b) => b.classList.contains('liked'))).toEqual([false, true]);
      const counts = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.like-count')];
      expect(counts.map((c) => c.textContent?.trim())).toEqual(['3', '5']);
      expect(likes.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    });

    it('cliquer ♥ aime (PUT), puis n’aime plus (DELETE) ; la carte prend l’état renvoyé', async () => {
      fakeService.list.mockReturnValue(page([{ ...sampleTrack, likeCount: 3, likedByMe: false }]));
      const fixture = createComponent();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;

      root.querySelector<HTMLButtonElement>('button.like')!.click();
      await fixture.whenStable();
      expect(fakeService.like).toHaveBeenCalledWith('t1');
      expect(root.querySelector('button.like')?.classList).toContain('liked');
      expect(root.querySelector('.like-count')?.textContent?.trim()).toBe('4');

      root.querySelector<HTMLButtonElement>('button.like')!.click();
      await fixture.whenStable();
      expect(fakeService.unlike).toHaveBeenCalledWith('t1');
      expect(root.querySelector('button.like')?.classList).not.toContain('liked');
      expect(root.querySelector('.like-count')?.textContent?.trim()).toBe('2');
    });

    it('like sur une piste devenue inaccessible (404) : message et rechargement', async () => {
      fakeService.like.mockReturnValue(throwError(() => ({ status: 404 })));
      const fixture = createComponent();
      await fixture.whenStable();
      fakeService.list.mockClear();
      component.toggleLike({ ...sampleTrack, likedByMe: false });
      await fixture.whenStable();
      expect(component.notice()?.text).toBe("Cette piste n'est plus accessible.");
      expect(fakeService.list).toHaveBeenCalled();
    });

    it('💬 déplie le panneau de commentaires sous la piste, puis le replie ; affiche le nombre', async () => {
      fakeService.comments.mockReturnValue(of({ items: [{ id: 'c1', text: 'Bravo', createdAt: '2026-11-30', author: { id: 'u2', name: 'Bob' }, canDelete: false }] }));
      const fixture = createComponent();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      const toggle = root.querySelector<HTMLButtonElement>('button.comments-toggle')!;
      expect(toggle.getAttribute('aria-expanded')).toBe('false');

      toggle.click();
      await fixture.whenStable();
      expect(root.querySelector('.track-card app-comments-panel')).not.toBeNull();
      expect(fakeService.comments).toHaveBeenCalledWith('t1');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(toggle.textContent?.trim()).toBe('1');

      toggle.click();
      await fixture.whenStable();
      expect(root.querySelector('app-comments-panel')).toBeNull();
    });
  });
  // ------------------------------------------------------------ « Aimé par »

  describe('aimé par', () => {
    it('sur mes pistes, le compteur ♥ est cliquable ; sur celles des autres, simple nombre', async () => {
      fakeService.list.mockReturnValue(page([{ ...sampleTrack, likeCount: 1 }, { ...othersPublicTrack, likeCount: 7 }]));
      const fixture = createComponent();
      await fixture.whenStable();
      const [mine, others] = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.track-card')];
      expect(mine.querySelector('button.likers-toggle')?.textContent?.trim()).toBe('1');
      expect(others.querySelector('button.likers-toggle')).toBeNull();
      expect(others.querySelector('span.like-count')?.textContent?.trim()).toBe('7');
    });

    it('cliquer le compteur ouvre « Aimé par … » (noms et dates), puis le referme', async () => {
      fakeService.list.mockReturnValue(page([{ ...sampleTrack, likeCount: 1 }]));
      const fixture = createComponent();
      await fixture.whenStable();
      const root = fixture.nativeElement as HTMLElement;
      const toggle = root.querySelector<HTMLButtonElement>('button.likers-toggle')!;

      toggle.click();
      await fixture.whenStable();
      expect(fakeService.likers).toHaveBeenCalledWith('t1');
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(root.querySelector('.track-card app-likers-list .name')?.textContent).toBe('Bob');

      toggle.click();
      await fixture.whenStable();
      expect(root.querySelector('app-likers-list')).toBeNull();
    });

    it("toggleLikers() ne fait rien sur la piste d'un autre (aucune requête)", () => {
      component.toggleLikers(othersPublicTrack);
      expect(component.openLikers().size).toBe(0);
      expect(fakeService.likers).not.toHaveBeenCalled();
    });

    it("aimer ma piste referme la liste ouverte (elle serait périmée)", async () => {
      fakeService.list.mockReturnValue(page([{ ...sampleTrack, likeCount: 1, likedByMe: false }]));
      const fixture = createComponent();
      await fixture.whenStable();
      component.toggleLikers(component.tracks()[0]);
      expect(component.openLikers().has('t1')).toBe(true);
      component.toggleLike(component.tracks()[0]);
      expect(component.openLikers().has('t1')).toBe(false);
    });
  });
  // ------------------------------------------------------------ glisser-déposer et nouvelle maquette

  describe('import par glisser-déposer', () => {
    const drop = (type: string, files: File[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(event, 'dataTransfer', { value: { files } });
      return event;
    };

    it('survol avec un fichier : état visuel, puis dépôt d’un MP3 valide sélectionné', async () => {
      const fixture = createComponent();
      await fixture.whenStable();
      const zone = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.dropzone')!;

      zone.dispatchEvent(drop('dragover', []));
      await fixture.whenStable();
      expect(zone.classList).toContain('dragging');
      zone.dispatchEvent(drop('dragleave', []));
      await fixture.whenStable();
      expect(zone.classList).not.toContain('dragging');

      const file = new File(['abc'], 'jam.mp3', { type: 'audio/mpeg' });
      zone.dispatchEvent(drop('drop', [file]));
      await fixture.whenStable();
      expect(component.file).toBe(file);
      expect(zone.querySelector('.file-button span')?.textContent).toBe('jam.mp3');
      expect(component.dragging()).toBe(false);
    });

    it('même validation qu’au clic : format refusé et fichier trop gros → message en français', () => {
      component.onDrop(drop('drop', [new File(['x'], 'image.png', { type: 'image/png' })]));
      expect(component.uploadError()).toBe('Format non supporté : image/png.');
      expect(component.file).toBeUndefined();

      const big = new File(['x'], 'gros.wav', { type: 'audio/wav' });
      Object.defineProperty(big, 'size', { value: 26 * 1024 * 1024 });
      component.onDrop(drop('drop', [big]));
      expect(component.uploadError()).toBe('Fichier trop volumineux (25 Mo maximum).');
    });

    it('le dépôt est ignoré pendant un envoi', () => {
      component.uploading.set(true);
      component.onDrop(drop('drop', [new File(['abc'], 'jam.mp3', { type: 'audio/mpeg' })]));
      expect(component.file).toBeUndefined();
    });
  });

  it('« Commencer à écouter » lance la première piste de la liste', async () => {
    fakeService.audio.mockReturnValue(of(new Blob(['a'])));
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    const fixture = createComponent();
    await fixture.whenStable();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.start-listening')!.click();
    expect(fakeService.audio).toHaveBeenCalledWith('t1');
  });
});
