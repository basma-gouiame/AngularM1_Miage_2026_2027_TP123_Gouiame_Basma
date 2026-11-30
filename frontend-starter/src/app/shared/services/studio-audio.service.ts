import { Injectable, OnDestroy, signal } from '@angular/core';
import {
  DrumVoice,
  noteFrequency,
  Pattern,
  scheduleSteps,
  SchedulerState,
  stepDuration,
  voicesAt,
} from '../utils/music';
import { karplusStrong } from '../utils/wav';

export const STUDIO_AUDIO_MESSAGES = {
  unsupported:
    'Votre navigateur ne permet pas de produire du son (Web Audio absent). Essayez une version récente de Chrome, Firefox ou Safari.',
} as const;

/** Fréquence d'appel du planificateur (ms) et horizon d'anticipation (s). */
export const SCHEDULER_INTERVAL_MS = 25;
export const SCHEDULER_LOOKAHEAD_S = 0.1;

export type Instrument = 'piano' | 'guitar';

type AudioContextClass = typeof AudioContext;
function audioContextClass(): AudioContextClass | null {
  const g = globalThis as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

/** Séquenceur : sources lues à chaque pas (les Signals de la page). */
export interface SequencerSource {
  pattern: () => Pattern;
  bpm: () => number;
  bassNote: () => number;
}

/**
 * Moteur audio du Studio, entièrement synthétisé (aucun fichier de sons).
 *
 *   instruments ──> volume général ──┬──> haut-parleurs (ctx.destination)
 *                                    └──> MediaStreamDestination ──> enregistrement
 *
 * Fourni par la page (`providers`) : `ngOnDestroy` arrête le séquenceur et
 * ferme l'AudioContext en quittant la page.
 */
@Injectable()
export class StudioAudioService implements OnDestroy {
  readonly playing = signal(false);
  /** Pas en cours de lecture (pour la surbrillance), -1 à l'arrêt. */
  readonly currentStep = signal(-1);

  private ctx?: AudioContext;
  private master?: GainNode;
  private recordDestination?: MediaStreamAudioDestinationNode;
  private noise?: AudioBuffer;
  private timer?: ReturnType<typeof setInterval>;
  private uiTimers: ReturnType<typeof setTimeout>[] = [];
  private scheduler: SchedulerState = { nextStep: 0, nextTime: 0 };

  unsupportedReason(): string | null {
    return audioContextClass() ? null : STUDIO_AUDIO_MESSAGES.unsupported;
  }

  /** Crée l'AudioContext au premier besoin (après un geste de l'utilisateur). */
  context(): AudioContext {
    if (this.ctx) return this.ctx;
    const Ctor = audioContextClass();
    if (!Ctor) throw new Error(STUDIO_AUDIO_MESSAGES.unsupported);
    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = 0.8;
    const recordDestination = ctx.createMediaStreamDestination();
    master.connect(ctx.destination); // audible
    master.connect(recordDestination); // et enregistrable
    this.ctx = ctx;
    this.master = master;
    this.recordDestination = recordDestination;
    return ctx;
  }

  /** Les navigateurs créent parfois le contexte « suspendu » : à appeler depuis un geste. */
  async resume(): Promise<void> {
    const ctx = this.context();
    if (ctx.state === 'suspended') await ctx.resume();
  }

  /** Flux audio de tout ce que joue le Studio (pour MediaRecorder). */
  stream(): MediaStream {
    this.context();
    return this.recordDestination!.stream;
  }

  /** Joue une note au clavier (piano ou guitare). */
  playNote(midi: number, instrument: Instrument = 'piano', when?: number): void {
    const ctx = this.context();
    const time = when ?? ctx.currentTime;
    if (instrument === 'guitar') this.pluck(midi, time);
    else this.piano(midi, time);
  }

  /** Lance le séquenceur en boucle (planification à anticipation sur l'horloge audio). */
  start(source: SequencerSource): void {
    if (this.playing()) return;
    const ctx = this.context();
    this.scheduler = { nextStep: 0, nextTime: ctx.currentTime + 0.05 };
    this.playing.set(true);
    const tick = () => {
      const { steps, state } = scheduleSteps(this.scheduler, ctx.currentTime, SCHEDULER_LOOKAHEAD_S, source.bpm());
      this.scheduler = state;
      for (const { step, time } of steps) {
        for (const voice of voicesAt(source.pattern(), step)) this.playVoice(voice, time, source);
        // Surbrillance du pas, synchronisée (approximativement) avec le son.
        const delay = Math.max(0, (time - ctx.currentTime) * 1000);
        this.uiTimers.push(setTimeout(() => this.playing() && this.currentStep.set(step), delay));
      }
    };
    tick();
    this.timer = setInterval(tick, SCHEDULER_INTERVAL_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.uiTimers.forEach((t) => clearTimeout(t));
    this.uiTimers = [];
    this.playing.set(false);
    this.currentStep.set(-1);
  }

  /** Arrête tout et ferme l'AudioContext. */
  close(): void {
    this.stop();
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch((error: unknown) => console.error('[Studio] Fermeture audio impossible', error));
    }
    this.ctx = undefined;
    this.master = undefined;
    this.recordDestination = undefined;
    this.noise = undefined;
  }

  ngOnDestroy(): void {
    this.close();
  }

  // ------------------------------------------------------------ instruments synthétisés

  private playVoice(voice: DrumVoice, time: number, source: SequencerSource): void {
    switch (voice) {
      case 'kick':
        return this.kick(time);
      case 'snare':
        return this.noiseHit(time, 1200, 0.5, 0.15);
      case 'hat':
        return this.noiseHit(time, 7000, 0.2, 0.05);
      case 'bass':
        return this.bass(source.bassNote(), time, stepDuration(source.bpm()) * 1.8);
    }
  }

  /** Enveloppe percussive : attaque très courte puis décroissance exponentielle. */
  private envelope(time: number, peak: number, decay: number): GainNode {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);
    gain.connect(this.master!);
    return gain;
  }

  private piano(midi: number, time: number): void {
    const ctx = this.ctx!;
    const gain = this.envelope(time, 0.3, 1.2);
    // Fondamentale + octave plus douce : un timbre simple de « piano électrique ».
    for (const [type, multiple, level] of [['triangle', 1, 1], ['sine', 2, 0.3]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(noteFrequency(midi) * multiple, time);
      const partial = ctx.createGain();
      partial.gain.value = level;
      osc.connect(partial);
      partial.connect(gain);
      osc.start(time);
      osc.stop(time + 1.3);
    }
  }

  /** Guitare : corde pincée Karplus-Strong calculée puis lue depuis un tampon. */
  private pluck(midi: number, time: number): void {
    const ctx = this.ctx!;
    const samples = karplusStrong(noteFrequency(midi), ctx.sampleRate, 1.5);
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.6;
    source.connect(gain);
    gain.connect(this.master!);
    source.start(time);
  }

  private kick(time: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, time);
    osc.frequency.exponentialRampToValueAtTime(40, time + 0.12);
    osc.connect(this.envelope(time, 0.9, 0.3));
    osc.start(time);
    osc.stop(time + 0.32);
  }

  /** Caisse claire et charleston : bruit blanc filtré, plus ou moins aigu et court. */
  private noiseHit(time: number, highpassHz: number, peak: number, decay: number): void {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer();
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = highpassHz;
    source.connect(filter);
    filter.connect(this.envelope(time, peak, decay));
    source.start(time);
    source.stop(time + decay + 0.02);
  }

  private bass(midi: number, time: number, length: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(noteFrequency(midi), time);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    osc.connect(filter);
    filter.connect(this.envelope(time, 0.35, length));
    osc.start(time);
    osc.stop(time + length + 0.02);
  }

  /** Une demi-seconde de bruit blanc, générée une fois puis réutilisée. */
  private noiseBuffer(): AudioBuffer {
    if (this.noise) return this.noise;
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.5), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    return buffer;
  }
}
