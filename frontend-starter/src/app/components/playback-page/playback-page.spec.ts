import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatClock,
  PLAYBACK_MAX_MS,
  PlaybackPageComponent,
  playbackFilePrefix,
  recordingLimitMs,
} from './playback-page';
import { TrackService } from '../../shared/services/track.service';
import { PerformanceService } from '../../shared/services/performance.service';
import { HttpEventType } from '@angular/common/http';
import { Subject } from 'rxjs';
import { FakeMedia, FakeMediaRecorder, installFakeMedia } from '../../shared/testing/fake-media';
import { FakeAudioContext, installFakeAudioContext } from '../../shared/testing/fake-audio-context';
import { RECORDER_MESSAGES } from '../../shared/services/recorder.service';
import { PLAYBACK_AUDIO_MESSAGES } from '../../shared/services/playback-audio.service';

describe('PlaybackPageComponent', () => {
  let media: FakeMedia;
  let service: { audio: ReturnType<typeof vi.fn> };
  let performances: { upload: ReturnType<typeof vi.fn> };
  let upload$: Subject<unknown>;
  let harness: RouterTestingHarness;
  let component: PlaybackPageComponent;
  let root: HTMLElement;
  let play: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let pause: ReturnType<typeof vi.fn<() => void>>;

  async function open(url = '/tracks/t1/playback?title=Blues%20en%20Mi') {
    harness = await RouterTestingHarness.create();
    component = await harness.navigateByUrl(url, PlaybackPageComponent);
    root = harness.routeNativeElement as HTMLElement;
    await harness.fixture.whenStable();
  }
  const render = () => harness.fixture.detectChanges();
  const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector);

  /** Page ouverte, caméra activée, faux minuteurs installés (pour le compte à rebours). */
  async function readyToRecord() {
    await open();
    button('button.enable')!.click();
    await harness.fixture.whenStable();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    render();
  }

  beforeEach(() => {
    media = installFakeMedia();
    media.createObjectURL.mockReturnValueOnce('blob:piste'); // 1er appel : la musique
    installFakeAudioContext();
    service = {
      audio: vi.fn(() => of(new Blob(['musique'], { type: 'audio/mpeg' }))),
    };
    upload$ = new Subject();
    performances = { upload: vi.fn(() => upload$) };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: 'tracks/:id/playback', component: PlaybackPageComponent }]),
        { provide: TrackService, useValue: service },
        { provide: PerformanceService, useValue: performances },
      ],
    });
    play = vi.fn<() => Promise<void>>(() => Promise.resolve());
    pause = vi.fn<() => void>();
    vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(play);
    vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // ------------------------------------------------------------ fonctions pures

  it('recordingLimitMs : durée de la piste (+0,5 s), 5 min au plus ; inconnue → 5 min', () => {
    expect(recordingLimitMs(10)).toBe(10_500);
    expect(recordingLimitMs(600)).toBe(PLAYBACK_MAX_MS);
    expect(recordingLimitMs(NaN)).toBe(PLAYBACK_MAX_MS);
    expect(recordingLimitMs(Infinity)).toBe(PLAYBACK_MAX_MS);
  });

  it('playbackFilePrefix : titre simplifié, sans accents ni caractères spéciaux', () => {
    expect(playbackFilePrefix('Blues en Mi !')).toBe('playback-blues-en-mi');
    expect(playbackFilePrefix('Été / Noël')).toBe('playback-ete-noel');
    expect(playbackFilePrefix('***')).toBe('playback-piste');
  });

  // ------------------------------------------------------------ chargement et compatibilité

  it('sans titre dans l’URL : « Piste »', async () => {
    await open('/tracks/t1/playback');
    expect(root.querySelector('h1')?.textContent).toBe('Piste');
  });

  it('charge le titre (transmis par la bibliothèque) et la piste ; caméra éteinte au départ', async () => {
    await open();
    expect(service.audio).toHaveBeenCalledWith('t1');
    expect(root.querySelector('h1')?.textContent).toBe('Blues en Mi');
    expect(root.querySelector('audio')?.getAttribute('src')).toBe('blob:piste');
    expect(root.textContent).toContain('Caméra éteinte');
    expect(button('button.start')).toBeNull();
  });

  it('piste inaccessible (404) : message', async () => {
    service.audio.mockReturnValue(throwError(() => ({ status: 404 })));
    await open();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe('Piste introuvable ou inaccessible.');
  });

  it('navigateur sans Web Audio : message français, aucun bouton', async () => {
    vi.stubGlobal('AudioContext', undefined);
    await open();
    expect(root.querySelector('.unsupported')?.textContent).toBe(PLAYBACK_AUDIO_MESSAGES.unsupported);
    expect(button('button.enable')).toBeNull();
  });

  it('navigateur sans MediaRecorder : message français, aucun bouton', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    await open();
    expect(root.querySelector('.unsupported')?.textContent).toBe(RECORDER_MESSAGES.noMediaRecorder);
    expect(button('button.enable')).toBeNull();
  });

  it('caméra refusée : message sans mention du micro, bouton Réessayer', async () => {
    media.getUserMedia.mockRejectedValueOnce(new DOMException('x', 'NotAllowedError'));
    await open();
    button('button.enable')!.click();
    await harness.fixture.whenStable();
    expect(root.textContent).toContain(RECORDER_MESSAGES.cameraDenied);
    expect(button('button.enable')?.textContent?.trim()).toBe('Réessayer');
  });

  // ------------------------------------------------------------ parcours d'enregistrement

  it('le micro n’est jamais demandé : getUserMedia({ video, audio: false })', async () => {
    await open();
    button('button.enable')!.click();
    await harness.fixture.whenStable();
    expect(media.getUserMedia).toHaveBeenCalledTimes(1);
    expect(media.getUserMedia.mock.calls[0][0]).toMatchObject({ audio: false });
    expect(root.querySelector('video.preview')).not.toBeNull();
  });

  it('3-2-1 puis musique ET enregistrement ensemble ; fin de piste → aperçu', async () => {
    await readyToRecord();
    await component.start();
    render();

    const ctx = FakeAudioContext.instances[0];
    expect(ctx.resume).toHaveBeenCalled();
    expect(ctx.sourceConnections).toEqual([ctx.destination, ctx.streamDestination]); // audible + enregistrée
    expect(root.querySelector('.countdown')?.textContent).toBe('3');
    expect(play).not.toHaveBeenCalled();
    expect(FakeMediaRecorder.instances).toHaveLength(0);

    vi.advanceTimersByTime(3000);
    render();
    expect(play).toHaveBeenCalledTimes(1);
    const recorder = FakeMediaRecorder.instances[0];
    expect(recorder.state).toBe('recording');
    // Image de la caméra + son de la piste ; aucune piste micro.
    const tracks = (recorder.stream as unknown as { getTracks(): { kind: string }[] }).getTracks();
    expect(tracks.map((t) => t.kind)).toEqual(['video', 'audio']);
    expect(tracks[1]).toBe(ctx.track);
    expect(root.querySelector('.rec')).not.toBeNull();

    root.querySelector('audio')!.dispatchEvent(new Event('ended'));
    render();
    expect(component.state()).toBe('recorded');
    expect(pause).toHaveBeenCalled();
    expect(root.querySelector('video.playback')?.getAttribute('src')).toBe('blob:fake-recording');
    expect(root.querySelector('a.download')?.getAttribute('download')).toBe('playback-blues-en-mi.webm');
  });

  it('Arrêter pendant l’enregistrement : arrêt manuel et musique en pause', async () => {
    await readyToRecord();
    await component.start();
    vi.advanceTimersByTime(3000);
    render();
    button('button.stop')!.click();
    render();
    expect(component.state()).toBe('recorded');
    expect(pause).toHaveBeenCalled();
  });

  it('durée maximale atteinte : arrêt automatique et musique en pause', async () => {
    await readyToRecord();
    await component.start();
    vi.advanceTimersByTime(3000 + PLAYBACK_MAX_MS);
    render();
    expect(component.state()).toBe('recorded');
    expect(pause).toHaveBeenCalled();
  });

  it('Recommencer relance aussitôt le compte à rebours ; Jeter revient à l’aperçu caméra', async () => {
    await readyToRecord();
    await component.start();
    vi.advanceTimersByTime(3000);
    component.stop();
    render();

    button('button.restart')!.click();
    await Promise.resolve();
    await Promise.resolve();
    render();
    expect(component.state()).toBe('countdown');
    expect(media.revokeObjectURL).toHaveBeenCalledWith('blob:fake-recording');
    // Le branchement Web Audio est réutilisé (une seule source par balise).
    expect(FakeAudioContext.instances[0].createMediaElementSource).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3000);
    component.stop();
    render();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    button('button.discard')!.click();
    expect(component.state()).toBe('recorded'); // annulé

    button('button.discard')!.click();
    render();
    expect(component.state()).toBe('ready');
    expect(root.querySelector('video.playback')).toBeNull();
    expect(root.textContent).toContain('Enregistrement jeté.');
  });

  it('quitter la page : caméra coupée, AudioContext fermé, ObjectURL révoquées', async () => {
    await readyToRecord();
    await component.start();
    vi.advanceTimersByTime(3000);
    const ctx = FakeAudioContext.instances[0];

    harness.fixture.destroy();

    expect(media.tracks.every((t) => t.stop.mock.calls.length > 0)).toBe(true);
    expect(ctx.close).toHaveBeenCalled();
    expect(media.revokeObjectURL).toHaveBeenCalledWith('blob:piste');
  });
  // ------------------------------------------------------------ point de départ de la musique

  /** jsdom ne gère pas la durée ni la position : on les simule sur la balise. */
  function fakeAudioTiming(durationSec: number) {
    const audio = root.querySelector('audio')!;
    Object.defineProperty(audio, 'duration', { value: durationSec, configurable: true });
    Object.defineProperty(audio, 'currentTime', { value: 0, writable: true, configurable: true });
    audio.dispatchEvent(new Event('loadedmetadata'));
    return audio;
  }

  it('recordingLimitMs tient compte du départ ; formatClock en mm:ss', () => {
    expect(recordingLimitMs(120, 30)).toBe(90_500);
    expect(recordingLimitMs(120, 500)).toBe(500);
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(95.7)).toBe('01:35');
    expect(formatClock(NaN)).toBe('00:00');
  });

  it('curseur « Commencer la musique à » : borné entre 0 et la durée de la piste', async () => {
    await open();
    fakeAudioTiming(120);
    harness.fixture.detectChanges();
    const slider = root.querySelector<HTMLInputElement>('#start-at')!;
    expect(slider.max).toBe('120');
    expect(root.querySelector('.start-label')?.textContent).toBe('00:00');

    slider.value = '90';
    slider.dispatchEvent(new Event('input'));
    harness.fixture.detectChanges();
    expect(component.startSec()).toBe(90);
    expect(root.querySelector('.start-label')?.textContent).toBe('01:30');

    component.setStart(500);
    expect(component.startSec()).toBe(120);
    component.setStart(-4);
    expect(component.startSec()).toBe(0);
  });

  it('« Écouter à partir d’ici » joue depuis le point choisi, puis s’arrête', async () => {
    await open();
    const audio = fakeAudioTiming(120);
    component.setStart(45);
    harness.fixture.detectChanges();

    root.querySelector<HTMLButtonElement>('button.listen')!.click();
    harness.fixture.detectChanges();
    expect(audio.currentTime).toBe(45);
    expect(play).toHaveBeenCalledTimes(1);
    expect(root.querySelector('button.listen')?.textContent?.trim()).toBe('■ Arrêter l’écoute');

    root.querySelector<HTMLButtonElement>('button.listen')!.click();
    harness.fixture.detectChanges();
    expect(pause).toHaveBeenCalled();
    expect(component.previewing()).toBe(false);
  });

  it("l'enregistrement démarre au 3-2-1 et la musique au point choisi ; durée = reste de la piste", async () => {
    await readyToRecord();
    const audio = fakeAudioTiming(120);
    component.setStart(30);
    await component.start();
    expect(audio.currentTime).toBe(30);
    harness.fixture.detectChanges();
    expect(root.querySelector<HTMLInputElement>('#start-at')!.disabled).toBe(true);

    vi.advanceTimersByTime(3000);
    expect(play).toHaveBeenCalledTimes(1);
    expect(component.state()).toBe('recording');

    vi.advanceTimersByTime(90_499);
    expect(component.state()).toBe('recording');
    vi.advanceTimersByTime(1);
    expect(component.state()).toBe('recorded');
  });
  // ------------------------------------------------------------ sauvegarde (bloc B)

  async function recordOnce() {
    await readyToRecord();
    await component.start();
    vi.advanceTimersByTime(3000);
    component.stop();
    vi.useRealTimers();
    await harness.fixture.whenStable();
  }

  it('« Enregistrer dans mes enregistrements » envoie la vidéo, la piste, la durée et le titre', async () => {
    await recordOnce();
    const titleInput = root.querySelector<HTMLInputElement>('#save-title')!;
    expect(titleInput.placeholder).toBe('Play-back — Blues en Mi');
    titleInput.value = 'Ma prise';
    titleInput.dispatchEvent(new Event('input'));

    root.querySelector<HTMLButtonElement>('button.save')!.click();
    expect(performances.upload).toHaveBeenCalledWith(component.recorder.recording(), {
      trackId: 't1',
      durationMs: component.recorder.recordingDurationMs(),
      title: 'Ma prise',
    });

    upload$.next({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 });
    await harness.fixture.whenStable();
    expect(root.querySelector('button.save')?.textContent?.trim()).toBe('Envoi… 50 %');
    expect(root.querySelector<HTMLButtonElement>('button.discard')!.disabled).toBe(true);

    upload$.next({ type: HttpEventType.Response, body: { id: 'p1' } });
    await harness.fixture.whenStable();
    expect(root.querySelector('.saved')?.textContent).toContain('Enregistrée dans vos enregistrements');
    expect(root.querySelector('.saved a')?.getAttribute('href')).toBe('/tracks?tab=recordings');
    expect(root.querySelector('button.save')).toBeNull(); // pas de double envoi
  });

  it("erreur d'envoi (quota, taille) : message du serveur, on peut réessayer", async () => {
    await recordOnce();
    component.save();
    upload$.error({ status: 413, error: { message: "Quota dépassé : 500 Mo d'enregistrements au plus par utilisateur" } });
    await harness.fixture.whenStable();
    expect(root.querySelector('.save-error')?.textContent).toContain('Quota dépassé');
    expect(root.querySelector('button.save')).not.toBeNull();
  });

  it('piste devenue inaccessible (404) : message clair', async () => {
    await recordOnce();
    component.save();
    upload$.error({ status: 404 });
    await harness.fixture.whenStable();
    expect(component.saveError()).toBe('Piste introuvable ou inaccessible : la vidéo ne peut pas être enregistrée.');
  });

  it('une nouvelle prise (Recommencer) peut être enregistrée à nouveau', async () => {
    await recordOnce();
    component.save();
    upload$.next({ type: HttpEventType.Response, body: { id: 'p1' } });
    expect(component.saved()).toBe(true);

    media.createObjectURL.mockReturnValueOnce('blob:seconde-prise');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    component.restart();
    await Promise.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(3000);
    component.stop();
    expect(component.recorder.recordingUrl()).toBe('blob:seconde-prise');
    expect(component.saved()).toBe(false);
  });
});
