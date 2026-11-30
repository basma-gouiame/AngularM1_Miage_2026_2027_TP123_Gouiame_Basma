import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeMedia, installFakeMedia } from '../../shared/testing/fake-media';
import { RECORDER_MESSAGES } from '../../shared/services/recorder.service';
import { StudioTestPageComponent } from './studio-test-page';

describe('StudioTestPageComponent', () => {
  let media: FakeMedia;
  let fixture: ComponentFixture<StudioTestPageComponent>;

  function create(): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(StudioTestPageComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function button(root: HTMLElement, label: string): HTMLButtonElement {
    const found = [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
    if (!found) throw new Error(`Bouton « ${label} » introuvable`);
    return found;
  }

  beforeEach(() => {
    media = installFakeMedia();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('affiche le bouton « Autoriser caméra et micro » au départ', () => {
    const root = create();
    expect(button(root, 'Autoriser caméra et micro')).toBeTruthy();
    expect(media.getUserMedia).not.toHaveBeenCalled();
  });

  it('affiche un message et masque le bouton sur une page non sécurisée', () => {
    vi.stubGlobal('isSecureContext', false);
    const root = create();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain(RECORDER_MESSAGES.insecure);
    expect(root.textContent).not.toContain('Autoriser caméra et micro');
  });

  it('affiche un message si MediaRecorder est absent', () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const root = create();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(RECORDER_MESSAGES.noMediaRecorder);
  });

  it('affiche le refus de permission et propose « Réessayer »', async () => {
    media.getUserMedia.mockRejectedValueOnce(new DOMException('refus', 'NotAllowedError'));
    const root = create();

    button(root, 'Autoriser').click();
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain(RECORDER_MESSAGES.denied);
    expect(button(root, 'Réessayer')).toBeTruthy();
  });

  it('branche le flux sur l’aperçu et affiche le format choisi', async () => {
    const root = create();

    button(root, 'Autoriser').click();
    await fixture.whenStable();

    const preview = root.querySelector<HTMLVideoElement>('video.preview');
    expect(preview?.srcObject).toBe(fixture.componentInstance.recorder.stream());
    expect(root.textContent).toContain('video/webm;codecs=vp9,opus');
  });

  it('enregistre 5 s après le compte à rebours puis propose Télécharger et Recommencer', async () => {
    const root = create();
    button(root, 'Autoriser').click();
    await fixture.whenStable();

    vi.useFakeTimers();
    button(root, 'Enregistrer 5 s').click();
    fixture.detectChanges();
    expect(root.querySelector('.countdown')?.textContent?.trim()).toBe('3');

    vi.advanceTimersByTime(3000);
    fixture.detectChanges();
    expect(root.querySelector('.rec')).not.toBeNull();

    vi.advanceTimersByTime(5000);
    fixture.detectChanges();

    const playback = root.querySelector<HTMLVideoElement>('video.playback');
    expect(playback?.getAttribute('src')).toBe('blob:fake-recording');
    const download = root.querySelector<HTMLAnchorElement>('a[download]');
    expect(download?.getAttribute('href')).toBe('blob:fake-recording');
    expect(download?.getAttribute('download')).toBe('studio-test.webm');
    expect(root.textContent).toContain('Taille');

    button(root, 'Recommencer').click();
    fixture.detectChanges();
    expect(root.querySelector('video.playback')).toBeNull();
    expect(media.revokeObjectURL).toHaveBeenCalledWith('blob:fake-recording');
  });

  it('éteint la caméra quand on quitte la page', async () => {
    const root = create();
    button(root, 'Autoriser').click();
    await fixture.whenStable();

    fixture.destroy();

    media.tracks.forEach((track) => expect(track.stop).toHaveBeenCalled());
  });
});
