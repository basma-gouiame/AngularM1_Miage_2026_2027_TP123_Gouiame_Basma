import { Injectable, OnDestroy, signal } from '@angular/core';
import { pickMimeType } from './recorder.service';
import { encodeWav, mixToMono } from '../utils/wav';

/** Durée maximale d'une prise : 2 min de WAV mono 16 bits ≈ 11,5 Mo (< 25 Mo côté serveur). */
export const STUDIO_MAX_RECORDING_MS = 2 * 60_000;

export const STUDIO_RECORDER_MESSAGES = {
  noMediaRecorder:
    "Votre navigateur ne permet pas d'enregistrer (MediaRecorder absent). Vous pouvez quand même jouer.",
  failed: "L'enregistrement a échoué. Réessayez.",
  conversion: "La conversion en WAV a échoué. Réessayez, ou utilisez un autre navigateur.",
  empty: 'Rien n’a été enregistré. Jouez quelques notes pendant l’enregistrement.',
} as const;

export type StudioRecorderState = 'idle' | 'recording' | 'encoding' | 'recorded' | 'error';

/**
 * Enregistre le flux audio du Studio avec MediaRecorder (WebM/Opus ou MP4/AAC
 * selon le navigateur), puis le convertit en WAV PCM 16 bits mono :
 * décodage par l'AudioContext (decodeAudioData) puis encodeWav (fonction pure).
 * Le backend n'accepte que MP3, WAV, OGG et M4A : le WAV passe sans changer l'API.
 */
@Injectable()
export class StudioRecorderService implements OnDestroy {
  readonly state = signal<StudioRecorderState>('idle');
  readonly error = signal('');
  readonly secondsLeft = signal(0);
  readonly wav = signal<Blob | null>(null);
  readonly wavUrl = signal('');
  readonly durationMs = signal(0);

  private recorder?: MediaRecorder;
  private chunks: Blob[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private startedAt = 0;
  private ctx?: BaseAudioContext;

  unsupportedReason(): string | null {
    return typeof globalThis.MediaRecorder === 'undefined' ? STUDIO_RECORDER_MESSAGES.noMediaRecorder : null;
  }

  /** Démarre l'enregistrement du flux ; `ctx` servira à décoder la prise. */
  start(stream: MediaStream, ctx: BaseAudioContext, maxMs = STUDIO_MAX_RECORDING_MS): void {
    if (this.state() === 'recording' || this.state() === 'encoding') return;
    const reason = this.unsupportedReason();
    if (reason) return this.fail(reason);

    this.discard();
    this.ctx = ctx;
    try {
      const mimeType = pickMimeType(false);
      this.recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
    } catch (error) {
      console.error('[StudioRecorder] Création de MediaRecorder impossible', error);
      return this.fail(STUDIO_RECORDER_MESSAGES.failed);
    }

    this.chunks = [];
    this.recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.onstop = () => void this.finish();
    this.recorder.onerror = () => this.fail(STUDIO_RECORDER_MESSAGES.failed);
    this.recorder.start();
    this.startedAt = Date.now();
    this.error.set('');
    this.state.set('recording');

    const seconds = Math.ceil(maxMs / 1000);
    this.secondsLeft.set(seconds);
    for (let s = 1; s <= seconds; s += 1) {
      this.timers.push(setTimeout(() => this.secondsLeft.set(seconds - s), s * 1000));
    }
    this.timers.push(setTimeout(() => this.stop(), maxMs));
  }

  stop(): void {
    this.clearTimers();
    if (this.recorder?.state === 'recording') this.recorder.stop();
  }

  /** « Recommencer » : on jette la prise. */
  reset(): void {
    this.stop();
    this.discard();
    this.error.set('');
    this.state.set('idle');
  }

  ngOnDestroy(): void {
    this.clearTimers();
    if (this.recorder?.state === 'recording') {
      this.recorder.ondataavailable = null;
      this.recorder.onstop = null;
      this.recorder.stop();
    }
    this.discard();
  }

  /** Nom de fichier proposé. */
  fileName(title: string): string {
    const slug = title
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    return `studio-${slug || 'creation'}.wav`;
  }

  /** Fin de la prise : décodage puis encodage WAV. */
  private async finish(): Promise<void> {
    if (this.state() === 'error') return;
    const recorded = new Blob(this.chunks, { type: this.recorder?.mimeType || 'audio/webm' });
    this.chunks = [];
    this.durationMs.set(Date.now() - this.startedAt);
    if (recorded.size === 0 || !this.ctx) return this.fail(STUDIO_RECORDER_MESSAGES.empty);

    this.state.set('encoding');
    try {
      const decoded = await this.ctx.decodeAudioData(await recorded.arrayBuffer());
      const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
      const wav = new Blob([encodeWav(mixToMono(channels), decoded.sampleRate)], { type: 'audio/wav' });
      this.wav.set(wav);
      this.wavUrl.set(URL.createObjectURL(wav));
      this.durationMs.set(Math.round(decoded.duration * 1000));
      this.state.set('recorded');
    } catch (error) {
      console.error('[StudioRecorder] Conversion en WAV impossible', error);
      this.fail(STUDIO_RECORDER_MESSAGES.conversion);
    }
  }

  private discard(): void {
    const url = this.wavUrl();
    if (url) URL.revokeObjectURL(url);
    this.wavUrl.set('');
    this.wav.set(null);
    this.durationMs.set(0);
  }

  private clearTimers(): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
  }

  private fail(message: string): void {
    this.clearTimers();
    this.error.set(message);
    this.state.set('error');
  }
}
