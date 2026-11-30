import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STUDIO_MAX_RECORDING_MS, STUDIO_RECORDER_MESSAGES, StudioRecorderService } from './studio-recorder.service';
import { FakeMediaRecorder, installFakeMedia, FakeMedia } from '../testing/fake-media';
import { FakeAudioBuffer, FakeStudioAudioContext, installFakeStudioAudio } from '../testing/fake-studio-audio';

describe('StudioRecorderService', () => {
  let service: StudioRecorderService;
  let media: FakeMedia;
  let ctx: FakeStudioAudioContext;
  const stream = { id: 'flux' } as unknown as MediaStream;
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };

  beforeEach(() => {
    media = installFakeMedia(['audio/webm;codecs=opus']);
    installFakeStudioAudio();
    ctx = new FakeStudioAudioContext();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), StudioRecorderService] });
    service = TestBed.inject(StudioRecorderService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('enregistre le flux du Studio en audio (WebM/Opus) puis le convertit en WAV mono', async () => {
    const decoded = new FakeAudioBuffer(2, 4800, 48000);
    decoded.getChannelData(0).fill(0.5);
    decoded.getChannelData(1).fill(-0.5);
    FakeStudioAudioContext.decoded = decoded;

    service.start(stream, ctx as unknown as BaseAudioContext);
    const recorder = FakeMediaRecorder.instances[0];
    expect(recorder.stream).toBe(stream);
    expect(recorder.options.mimeType).toBe('audio/webm;codecs=opus');
    expect(service.state()).toBe('recording');

    service.stop();
    await settle();
    expect(ctx.decodeAudioData).toHaveBeenCalled();
    expect(service.state()).toBe('recorded');
    const wav = service.wav()!;
    expect(wav.type).toBe('audio/wav');
    expect(wav.size).toBe(44 + 4800 * 2); // mono 16 bits
    // Moyenne des deux canaux (0,5 et -0,5) = silence.
    const view = new DataView(await wav.arrayBuffer());
    expect(view.getInt16(44, true)).toBe(0);
    expect(service.wavUrl()).toBe('blob:fake-recording');
    expect(service.durationMs()).toBe(100);
  });

  it('arrêt automatique à la durée maximale (2 min) et décompte', async () => {
    vi.useFakeTimers();
    service.start(stream, ctx as unknown as BaseAudioContext);
    vi.advanceTimersByTime(1000);
    expect(service.secondsLeft()).toBe(STUDIO_MAX_RECORDING_MS / 1000 - 1);
    vi.advanceTimersByTime(STUDIO_MAX_RECORDING_MS);
    expect(FakeMediaRecorder.instances[0].state).toBe('inactive');
  });

  it('conversion impossible → message français', async () => {
    FakeStudioAudioContext.decodeError = new DOMException('x', 'EncodingError');
    service.start(stream, ctx as unknown as BaseAudioContext);
    service.stop();
    await settle();
    expect(service.state()).toBe('error');
    expect(service.error()).toBe(STUDIO_RECORDER_MESSAGES.conversion);
  });

  it('Recommencer révoque l’URL ; sans MediaRecorder → message ; nom de fichier', async () => {
    service.start(stream, ctx as unknown as BaseAudioContext);
    service.stop();
    await settle();
    service.reset();
    expect(media.revokeObjectURL).toHaveBeenCalledWith('blob:fake-recording');
    expect(service.state()).toBe('idle');
    expect(service.fileName('Ma Création n°1')).toBe('studio-ma-creation-n-1.wav');
    expect(service.fileName('')).toBe('studio-creation.wav');

    vi.stubGlobal('MediaRecorder', undefined);
    expect(service.unsupportedReason()).toBe(STUDIO_RECORDER_MESSAGES.noMediaRecorder);
    service.start(stream, ctx as unknown as BaseAudioContext);
    expect(service.error()).toBe(STUDIO_RECORDER_MESSAGES.noMediaRecorder);
  });
});
