import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { RECENT_MAX_CARDS, RecentTracksComponent } from './recent-tracks';
import { Track } from '../../shared/models/track.model';

describe('RecentTracksComponent', () => {
  const track = (i: number, overrides: Partial<Track> = {}): Track => ({
    id: `t${i}`,
    ownerId: 'u2',
    ownerName: 'Bob',
    title: `Piste ${i}`,
    originalName: `p${i}.mp3`,
    mimeType: 'audio/mpeg',
    size: 1,
    createdAt: '2026-11-30T10:00:00.000Z',
    visibility: 'public',
    ...overrides,
  });

  let fixture: ComponentFixture<RecentTracksComponent>;
  let root: HTMLElement;

  async function render(tracks: Track[], extra: Record<string, unknown> = {}) {
    fixture.componentRef.setInput('tracks', tracks);
    for (const [name, value] of Object.entries(extra)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] });
    fixture = TestBed.createComponent(RecentTracksComponent);
    root = fixture.nativeElement as HTMLElement;
  });

  it('affiche titre, auteur, date et badge de visibilité', async () => {
    await render([track(1), track(2, { ownerId: 'u1', visibility: 'private' })], { currentUserId: 'u1' });

    const [bobs, mine] = [...root.querySelectorAll('.recent-card')];
    expect(bobs.querySelector('.title')?.textContent).toBe('Piste 1');
    expect(bobs.querySelector('.author')?.textContent).toContain('par Bob');
    expect(bobs.querySelector('.date')?.textContent).toBe('30/11/2026');
    expect(bobs.querySelector('.badge')?.textContent).toContain('Publique');
    expect(mine.querySelector('.author')?.textContent).toContain('par vous');
    expect(mine.querySelector('.badge')?.textContent).toContain('Privée');
  });

  it(`n'affiche jamais plus de ${RECENT_MAX_CARDS} cartes`, async () => {
    await render(Array.from({ length: 12 }, (_, i) => track(i)));
    expect(root.querySelectorAll('.recent-card').length).toBe(RECENT_MAX_CARDS);
  });

  it('▶ émet la piste choisie', async () => {
    await render([track(1), track(2)]);
    let played: Track | undefined;
    fixture.componentInstance.play.subscribe((t) => (played = t));

    root.querySelectorAll<HTMLButtonElement>('.play')[1].click();

    expect(played?.id).toBe('t2');
  });

  it('affiche un message quand il n’y a aucune piste', async () => {
    await render([]);
    expect(root.textContent).toContain("Aucune piste pour l'instant.");
  });

  it('affiche l’erreur à la place des cartes', async () => {
    await render([track(1)], { error: 'Indisponible' });
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Indisponible');
    expect(root.querySelector('.recent-card')).toBeNull();
  });

  it('met en évidence la piste en cours de lecture', async () => {
    await render([track(1), track(2)], { playingId: 't2' });
    expect(root.querySelectorAll('.recent-card')[1].classList).toContain('playing');
  });
  it('badges de partage : « Partagée avec vous » et « partagée avec N » sur mes pistes', async () => {
    await render(
      [
        track(1, { visibility: 'private' }), // privée de Bob : forcément partagée avec moi
        track(2, { ownerId: 'u1', visibility: 'private', sharedCount: 3 }),
        track(3, { ownerId: 'u1', visibility: 'private', sharedCount: 0 }),
      ],
      { currentUserId: 'u1' },
    );
    const [shared, mine, notShared] = Array.from(root.querySelectorAll('.recent-card'));
    expect(shared.querySelector('.badge.shared')?.textContent).toContain('Partagée avec vous');
    expect(shared.textContent).not.toContain('Privée');
    expect(mine.querySelector('.shared-count')?.textContent).toContain('partagée avec 3');
    expect(mine.textContent).toContain('Privée');
    expect(notShared.querySelector('.shared-count')).toBeNull();
  });
});
