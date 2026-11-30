import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCHEDULER_INTERVAL_MS, STUDIO_AUDIO_MESSAGES, StudioAudioService } from './studio-audio.service';
import { FakeStudioAudioContext, installFakeStudioAudio } from '../testing/fake-studio-audio';
import { defaultPattern, emptyPattern, noteFrequency, toggleStep } from '../utils/music';

describe('StudioAudioService', () => {
  let service: StudioAudioService;
  const ctx = () => FakeStudioAudioContext.instances[0];
  /** Fait avancer l'horloge audio progressivement (comme en vrai), avec la minuterie. */
  const runUntil = (seconds: number) => {
    while (ctx().currentTime < seconds) {
      ctx().currentTime = Math.round((ctx().currentTime + 0.025) * 1000) / 1000;
      vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
    }
  };

  beforeEach(() => {
    installFakeStudioAudio();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), StudioAudioService] });
    service = TestBed.inject(StudioAudioService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('crée un seul AudioContext ; volume général → haut-parleurs ET flux d’enregistrement', () => {
    service.context();
    service.context();
    expect(FakeStudioAudioContext.instances).toHaveLength(1);
    const master = ctx().nodes[0];
    expect(master.connections).toEqual([ctx().destination, ctx().streamDestination]);
    expect(service.stream()).toBe(ctx().streamDestination.stream);
  });

  it('resume() réveille un contexte suspendu', async () => {
    await service.resume();
    expect(ctx().resume).toHaveBeenCalled();
  });

  it('piano : oscillateurs à la fréquence de la note (et à l’octave), reliés au volume général', () => {
    service.playNote(69);
    const [fundamental, octave] = ctx().oscillators();
    expect(fundamental.frequency.setValueAtTime).toHaveBeenCalledWith(440, 0);
    expect(octave.frequency.setValueAtTime).toHaveBeenCalledWith(880, 0);
    expect(fundamental.start).toHaveBeenCalledWith(0);
    expect(fundamental.stop).toHaveBeenCalled();
  });

  it('guitare : tampon Karplus-Strong lu par une source', () => {
    service.playNote(69, 'guitar');
    expect(ctx().createBuffer).toHaveBeenCalledWith(1, 72000, 48000);
    const source = ctx().nodes.find((n) => n.kind === 'bufferSource')!;
    expect(source.buffer).not.toBeNull();
    expect(source.start).toHaveBeenCalledWith(0);
    expect(ctx().oscillators()).toHaveLength(0);
  });

  it('séquenceur : joue les instruments du pas au bon instant, en boucle', () => {
    vi.useFakeTimers();
    let pattern = toggleStep(emptyPattern(), 'kick', 0);
    pattern = toggleStep(pattern, 'bass', 1);
    service.start({ pattern: () => pattern, bpm: () => 120, bassNote: () => 36 });
    expect(service.playing()).toBe(true);

    // Premier passage : pas 0 à 0,05 s (grosse caisse).
    const kick = ctx().oscillators()[0];
    expect(kick.frequency.setValueAtTime).toHaveBeenCalledWith(150, 0.05);

    // L'horloge audio avance : le pas 1 (basse do2) est planifié à 0,05 + 0,125.
    ctx().currentTime = 0.1;
    vi.advanceTimersByTime(SCHEDULER_INTERVAL_MS);
    const bass = ctx().oscillators()[1];
    expect(bass.type).toBe('sawtooth');
    expect(bass.frequency.setValueAtTime).toHaveBeenCalledWith(noteFrequency(36), 0.175);

    // Surbrillance du pas courant.
    vi.advanceTimersByTime(200);
    expect(service.currentStep()).toBeGreaterThanOrEqual(0);

    // Boucle : après 16 pas (2 s à 120 BPM), la grosse caisse revient, à 2,05 s.
    runUntil(2.0);
    const kicks = ctx().oscillators().filter((o) => o.frequency.setValueAtTime.mock.calls.some(([f]) => f === 150));
    expect(kicks.length).toBe(2);
    expect(kicks[1].frequency.setValueAtTime).toHaveBeenCalledWith(150, expect.closeTo(2.05, 6));
  });

  it('caisse claire et charleston : bruit filtré (passe-haut)', () => {
    vi.useFakeTimers();
    const pattern = defaultPattern();
    service.start({ pattern: () => pattern, bpm: () => 120, bassNote: () => 36 });
    runUntil(0.6); // jusqu'au pas 4 (caisse claire, à 0,55 s)
    const filters = ctx().nodes.filter((n) => n.kind === 'filter' && n.type === 'highpass');
    expect(filters.map((f) => f.frequency.value)).toEqual(expect.arrayContaining([7000, 1200]));
  });

  it('stop() arrête la boucle ; ngOnDestroy ferme l’AudioContext', () => {
    vi.useFakeTimers();
    service.start({ pattern: () => defaultPattern(), bpm: () => 120, bassNote: () => 36 });
    service.stop();
    const created = ctx().nodes.length;
    ctx().currentTime = 5;
    vi.advanceTimersByTime(1000);
    expect(ctx().nodes.length).toBe(created);
    expect(service.playing()).toBe(false);
    expect(service.currentStep()).toBe(-1);

    service.ngOnDestroy();
    expect(ctx().close).toHaveBeenCalled();
  });

  it('navigateur sans Web Audio : message français, context() lève une erreur explicite', () => {
    vi.stubGlobal('AudioContext', undefined);
    expect(service.unsupportedReason()).toBe(STUDIO_AUDIO_MESSAGES.unsupported);
    expect(() => service.context()).toThrow(STUDIO_AUDIO_MESSAGES.unsupported);
  });
});
