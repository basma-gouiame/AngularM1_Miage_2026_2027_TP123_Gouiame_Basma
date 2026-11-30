import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeMedia, FakeMediaRecorder, installFakeMedia } from '../testing/fake-media';
import {
  describeMediaError,
  extensionFor,
  pickMimeType,
  RECORDER_MESSAGES,
  RecorderService,
} from './recorder.service';

describe('RecorderService', () => {
  let media: FakeMedia;
  let service: RecorderService;

  beforeEach(() => {
    media = installFakeMedia();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), RecorderService],
    });
    service = TestBed.inject(RecorderService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('pickMimeType()', () => {
    it('choisit le premier WebM supporté (Chrome, Firefox)', () => {
      expect(pickMimeType(true)).toBe('video/webm;codecs=vp9,opus');
    });

    it('se rabat sur le MP4 quand seul le MP4 est supporté (Safari)', () => {
      FakeMediaRecorder.supported = ['video/mp4'];
      expect(pickMimeType(true)).toBe('video/mp4');
    });

    it("renvoie '' si aucun type n'est supporté (le navigateur choisira)", () => {
      FakeMediaRecorder.supported = [];
      expect(pickMimeType(true)).toBe('');
    });

    it('propose des types audio pour un enregistrement micro seul', () => {
      FakeMediaRecorder.supported = ['audio/mp4'];
      expect(pickMimeType(false)).toBe('audio/mp4');
    });
  });

  it('extensionFor() déduit l’extension du type MIME', () => {
    expect(extensionFor('video/webm;codecs=vp9,opus')).toBe('webm');
    expect(extensionFor('video/mp4')).toBe('mp4');
    expect(extensionFor('audio/ogg')).toBe('ogg');
  });

  it('describeMediaError() traduit les erreurs getUserMedia en français', () => {
    expect(describeMediaError(new DOMException('x', 'NotAllowedError'))).toBe(RECORDER_MESSAGES.denied);
    expect(describeMediaError(new DOMException('x', 'NotFoundError'))).toBe(RECORDER_MESSAGES.noDevice);
    expect(describeMediaError(new DOMException('x', 'NotReadableError'))).toBe(RECORDER_MESSAGES.busy);
    expect(describeMediaError('inconnu')).toBe(RECORDER_MESSAGES.generic);
  });

  describe('unsupportedReason()', () => {
    it('renvoie null quand tout est disponible', () => {
      expect(service.unsupportedReason()).toBeNull();
    });

    it('signale une page non sécurisée', () => {
      vi.stubGlobal('isSecureContext', false);
      expect(service.unsupportedReason()).toBe(RECORDER_MESSAGES.insecure);
    });

    it('signale un navigateur sans accès caméra/micro', () => {
      vi.stubGlobal('navigator', { userAgent: 'vitest' });
      expect(service.unsupportedReason()).toBe(RECORDER_MESSAGES.noMediaDevices);
    });

    it('signale un navigateur sans MediaRecorder', () => {
      vi.stubGlobal('MediaRecorder', undefined);
      expect(service.unsupportedReason()).toBe(RECORDER_MESSAGES.noMediaRecorder);
    });
  });

  describe('requestAccess()', () => {
    it('passe à ready, expose le flux et le format choisi', async () => {
      await service.requestAccess();

      expect(service.state()).toBe('ready');
      expect(service.stream()).not.toBeNull();
      expect(service.mimeType()).toBe('video/webm;codecs=vp9,opus');
      expect(media.getUserMedia).toHaveBeenCalledWith(
        expect.objectContaining({
          video: expect.objectContaining({ width: { ideal: 640 } }),
          audio: expect.objectContaining({ echoCancellation: false }),
        }),
      );
    });

    it('demande video:false pour un enregistrement micro seul', async () => {
      await service.requestAccess(false);
      expect(media.getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: false }));
    });

    it('affiche un message clair si la permission est refusée', async () => {
      media.getUserMedia.mockRejectedValueOnce(new DOMException('refus', 'NotAllowedError'));

      await service.requestAccess();

      expect(service.state()).toBe('error');
      expect(service.error()).toBe(RECORDER_MESSAGES.denied);
      expect(service.stream()).toBeNull();
    });

    it("affiche un message clair s'il n'y a aucun périphérique", async () => {
      media.getUserMedia.mockRejectedValueOnce(new DOMException('absent', 'NotFoundError'));

      await service.requestAccess();

      expect(service.error()).toBe(RECORDER_MESSAGES.noDevice);
    });

    it("n'appelle pas getUserMedia sur une page non sécurisée", async () => {
      vi.stubGlobal('isSecureContext', false);

      await service.requestAccess();

      expect(media.getUserMedia).not.toHaveBeenCalled();
      expect(service.error()).toBe(RECORDER_MESSAGES.insecure);
    });
  });

  describe('record()', () => {
    beforeEach(async () => {
      await service.requestAccess();
      vi.useFakeTimers();
    });

    it('fait un compte à rebours, enregistre 5 s puis produit un Blob et une URL', () => {
      service.record(5000, 3);

      expect(service.state()).toBe('countdown');
      expect(service.secondsLeft()).toBe(3);
      vi.advanceTimersByTime(1000);
      expect(service.secondsLeft()).toBe(2);
      expect(FakeMediaRecorder.instances).toHaveLength(0);

      vi.advanceTimersByTime(2000);
      expect(service.state()).toBe('recording');
      const recorder = FakeMediaRecorder.instances[0];
      expect(recorder.options).toMatchObject({
        mimeType: 'video/webm;codecs=vp9,opus',
        videoBitsPerSecond: 1_000_000,
      });

      vi.advanceTimersByTime(5000);
      expect(service.state()).toBe('recorded');
      expect(service.recording()?.size).toBeGreaterThan(0);
      expect(service.recordingUrl()).toBe('blob:fake-recording');
      expect(service.recordingDurationMs()).toBe(5000);
      expect(service.fileName('studio-test')).toBe('studio-test.webm');
    });

    it("est ignoré tant que l'accès n'a pas été accordé", () => {
      service.release();
      service.record(5000);
      expect(service.state()).toBe('idle');
    });

    it('reset() révoque l’URL et revient à ready', () => {
      service.record(5000, 0);
      vi.advanceTimersByTime(5000);

      service.reset();

      expect(media.revokeObjectURL).toHaveBeenCalledWith('blob:fake-recording');
      expect(service.recordingUrl()).toBe('');
      expect(service.state()).toBe('ready');
    });

    it('passe en erreur si MediaRecorder signale un problème', () => {
      service.record(5000, 0);
      FakeMediaRecorder.instances[0].onerror?.(new Event('error'));

      expect(service.state()).toBe('error');
      expect(service.error()).toBe(RECORDER_MESSAGES.recordingFailed);
    });
  });

  describe('ngOnDestroy()', () => {
    it('arrête les pistes caméra/micro et révoque l’URL', async () => {
      await service.requestAccess();
      vi.useFakeTimers();
      service.record(5000, 0);
      vi.advanceTimersByTime(5000);

      service.ngOnDestroy();

      media.tracks.forEach((track) => expect(track.stop).toHaveBeenCalled());
      expect(media.revokeObjectURL).toHaveBeenCalledWith('blob:fake-recording');
      expect(service.stream()).toBeNull();
      expect(service.state()).toBe('idle');
    });

    it("annule le compte à rebours : aucun enregistrement ne démarre après la destruction", async () => {
      await service.requestAccess();
      vi.useFakeTimers();
      service.record(5000, 3);

      service.ngOnDestroy();
      vi.advanceTimersByTime(10_000);

      expect(FakeMediaRecorder.instances).toHaveLength(0);
      expect(service.state()).toBe('idle');
    });
  });
  // ------------------------------------------------------------ play-back (bloc A)

  describe('play-back : caméra seule + musique de la piste', () => {
    it("requestAccess(true, false) ne demande que la vidéo (audio: false)", async () => {
      await service.requestAccess(true, false);
      expect(media.getUserMedia).toHaveBeenCalledWith({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      expect(service.state()).toBe('ready');
    });

    it('messages sans mention du micro', async () => {
      media.getUserMedia.mockRejectedValueOnce(new DOMException('x', 'NotAllowedError'));
      await service.requestAccess(true, false);
      expect(service.error()).toBe(RECORDER_MESSAGES.cameraDenied);
      expect(describeMediaError(new DOMException('x', 'NotFoundError'), true)).toBe(RECORDER_MESSAGES.cameraNoDevice);
      expect(describeMediaError(new DOMException('x', 'NotReadableError'), true)).toBe(RECORDER_MESSAGES.cameraBusy);
      expect(describeMediaError(new Error('?'), true)).toBe(RECORDER_MESSAGES.cameraGeneric);
      vi.stubGlobal('isSecureContext', false);
      expect(service.unsupportedReason(true)).toBe(RECORDER_MESSAGES.cameraInsecure);
    });

    it('enregistre la vidéo de la caméra + la piste audio fournie ; onStart à la fin du compte à rebours', async () => {
      vi.useFakeTimers();
      await service.requestAccess(true, false);
      const music = { kind: 'audio', id: 'musique' } as unknown as MediaStreamTrack;
      const onStart = vi.fn();

      service.record(60_000, 3, { audioTracks: [music], onStart });
      vi.advanceTimersByTime(2999);
      expect(onStart).not.toHaveBeenCalled();
      expect(FakeMediaRecorder.instances).toHaveLength(0);

      vi.advanceTimersByTime(1);
      expect(onStart).toHaveBeenCalledTimes(1);
      const recorder = FakeMediaRecorder.instances[0];
      const tracks = (recorder.stream as unknown as { getTracks(): { kind: string; id?: string }[] }).getTracks();
      // La piste vidéo de la caméra + la musique ; aucune piste micro.
      expect(tracks.map((t) => t.kind)).toEqual(['video', 'audio']);
      expect(tracks[1]).toBe(music);
      expect(recorder.state).toBe('recording');

      service.stop(); // arrêt manuel avant la durée maximale
      expect(service.state()).toBe('recorded');
    });

    it("sans piste externe, le flux de getUserMedia est enregistré tel quel (studio inchangé)", async () => {
      vi.useFakeTimers();
      await service.requestAccess(true);
      service.record(1000, 0);
      expect(FakeMediaRecorder.instances[0].stream.getTracks()).toHaveLength(2);
    });
  });
});
