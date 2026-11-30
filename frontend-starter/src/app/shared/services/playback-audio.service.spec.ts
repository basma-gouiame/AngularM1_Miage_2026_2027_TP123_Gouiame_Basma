import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAYBACK_AUDIO_MESSAGES, PlaybackAudioService } from './playback-audio.service';
import { FakeAudioContext, installFakeAudioContext } from '../testing/fake-audio-context';

describe('PlaybackAudioService', () => {
  let service: PlaybackAudioService;
  const audio = () => document.createElement('audio');

  beforeEach(() => {
    installFakeAudioContext();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), PlaybackAudioService] });
    service = TestBed.inject(PlaybackAudioService);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("branche la balise sur les haut-parleurs ET sur un flux, et renvoie sa piste audio", () => {
    const element = audio();
    const track = service.connect(element);
    const ctx = FakeAudioContext.instances[0];

    expect(ctx.createMediaElementSource).toHaveBeenCalledWith(element);
    expect(ctx.sourceConnections).toEqual([ctx.destination, ctx.streamDestination]);
    expect(track).toBe(ctx.track);
  });

  it('createMediaElementSource une seule fois par balise : le second appel réutilise la piste', () => {
    const element = audio();
    const first = service.connect(element);
    const second = service.connect(element);
    expect(second).toBe(first);
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(FakeAudioContext.instances[0].createMediaElementSource).toHaveBeenCalledTimes(1);
  });

  it('resume() réveille un contexte suspendu', async () => {
    service.connect(audio());
    await service.resume();
    expect(FakeAudioContext.instances[0].resume).toHaveBeenCalled();
    expect(FakeAudioContext.instances[0].state).toBe('running');
  });

  it('ngOnDestroy() ferme le contexte et arrête la piste', () => {
    service.connect(audio());
    const ctx = FakeAudioContext.instances[0];
    service.ngOnDestroy();
    expect(ctx.close).toHaveBeenCalled();
    expect(ctx.track.stop).toHaveBeenCalled();
    service.ngOnDestroy(); // sans effet la seconde fois
    expect(ctx.close).toHaveBeenCalledTimes(1);
  });

  it('navigateur sans Web Audio : message français, connect() lève une erreur explicite', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(service.unsupportedReason()).toBe(PLAYBACK_AUDIO_MESSAGES.unsupported);
    expect(() => service.connect(audio())).toThrow(PLAYBACK_AUDIO_MESSAGES.unsupported);
  });

  it('webkitAudioContext (ancien Safari) est accepté', () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', FakeAudioContext);
    expect(service.unsupportedReason()).toBeNull();
  });
});
