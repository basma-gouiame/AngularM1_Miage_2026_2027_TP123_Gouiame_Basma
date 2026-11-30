import { Injectable, OnDestroy, signal } from '@angular/core';

/** États possibles de l'enregistreur, exposés à l'interface via un Signal. */
export type RecorderState =
  | 'idle'
  | 'requesting'
  | 'ready'
  | 'countdown'
  | 'recording'
  | 'recorded'
  | 'error';

/**
 * Types MIME essayés dans l'ordre. Chrome, Edge et Firefox enregistrent en WebM ;
 * Safari n'accepte que le MP4 (H.264 + AAC). Le premier type accepté par
 * `MediaRecorder.isTypeSupported` est retenu.
 */
export const VIDEO_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
];

/** Équivalent pour un enregistrement micro seul (réutilisé par le karaoké). */
export const AUDIO_MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];

/** Débits imposés : ~1 Mbps en vidéo, soit environ 8 Mo par minute. */
const VIDEO_BITS_PER_SECOND = 1_000_000;
const AUDIO_BITS_PER_SECOND = 128_000;

export const RECORDER_MESSAGES = {
  insecure:
    'La caméra et le micro ne sont accessibles que sur une page sécurisée (HTTPS ou localhost).',
  noMediaDevices: 'Votre navigateur ne donne pas accès à la caméra et au micro.',
  noMediaRecorder:
    "Votre navigateur ne permet pas l'enregistrement (MediaRecorder absent). Essayez une version récente de Chrome, Firefox ou Safari.",
  denied:
    "Accès à la caméra et au micro refusé. Autorisez-les dans les réglages du navigateur (icône à gauche de l'adresse), puis réessayez.",
  noDevice: 'Aucune caméra ou aucun micro détecté. Branchez un périphérique puis réessayez.',
  busy: 'La caméra ou le micro est déjà utilisé par une autre application.',
  generic: "Impossible d'accéder à la caméra et au micro.",
  recordingFailed: "L'enregistrement a échoué. Réessayez.",
  // Variantes « caméra seule » (play-back : le micro n'est jamais demandé).
  cameraNoMediaDevices: 'Votre navigateur ne donne pas accès à la caméra.',
  cameraDenied:
    "Accès à la caméra refusé. Autorisez-la dans les réglages du navigateur (icône à gauche de l'adresse), puis réessayez.",
  cameraNoDevice: 'Aucune caméra détectée. Branchez une caméra puis réessayez.',
  cameraBusy: 'La caméra est déjà utilisée par une autre application.',
  cameraGeneric: "Impossible d'accéder à la caméra.",
  cameraInsecure: 'La caméra n\'est accessible que sur une page sécurisée (HTTPS ou localhost).',
} as const;

/** Options d'un enregistrement (play-back : musique de la piste à la place du micro). */
export interface RecordOptions {
  /**
   * Pistes audio à enregistrer avec l'image de la caméra (ex. la musique de la
   * piste via un AudioContext). Absentes : on enregistre le flux obtenu tel quel.
   */
  audioTracks?: MediaStreamTrack[];
  /** Appelé au démarrage réel de l'enregistrement (fin du compte à rebours). */
  onStart?: () => void;
}

/** Retourne le premier type MIME accepté par le navigateur, ou '' (choix par défaut du navigateur). */
export function pickMimeType(video: boolean): string {
  const candidates = video ? VIDEO_MIME_CANDIDATES : AUDIO_MIME_CANDIDATES;
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

/** Extension de fichier correspondant à un type MIME enregistré. */
export function extensionFor(mimeType: string): string {
  if (mimeType.includes('mp4')) return 'mp4';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'webm';
}

/**
 * Traduit une erreur de getUserMedia en message français compréhensible.
 * `cameraOnly` : messages sans mention du micro (play-back).
 */
export function describeMediaError(error: unknown, cameraOnly = false): string {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  const m = RECORDER_MESSAGES;
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return cameraOnly ? m.cameraDenied : m.denied;
    case 'NotFoundError':
    case 'OverconstrainedError':
      return cameraOnly ? m.cameraNoDevice : m.noDevice;
    case 'NotReadableError':
    case 'AbortError':
      return cameraOnly ? m.cameraBusy : m.busy;
    default:
      return cameraOnly ? m.cameraGeneric : m.generic;
  }
}

/**
 * Encapsule getUserMedia et MediaRecorder.
 *
 * Volontairement non `providedIn: 'root'` : chaque page le déclare dans ses
 * `providers`, ce qui lie sa durée de vie à celle du composant. Angular appelle
 * alors `ngOnDestroy` en quittant la page : la caméra s'éteint et l'ObjectURL
 * de l'enregistrement est libérée.
 */
@Injectable()
export class RecorderService implements OnDestroy {
  readonly state = signal<RecorderState>('idle');
  readonly error = signal('');
  readonly stream = signal<MediaStream | null>(null);
  readonly mimeType = signal('');
  /** Secondes restantes, pendant le compte à rebours puis pendant l'enregistrement. */
  readonly secondsLeft = signal(0);
  readonly recording = signal<Blob | null>(null);
  readonly recordingUrl = signal('');
  readonly recordingDurationMs = signal(0);

  private recorder?: MediaRecorder;
  private chunks: Blob[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private startedAt = 0;
  private video = true;
  private options: RecordOptions = {};

  /**
   * Message d'incompatibilité du navigateur, ou null si l'enregistrement est possible.
   * `cameraOnly` : messages sans mention du micro (play-back).
   */
  unsupportedReason(cameraOnly = false): string | null {
    const m = RECORDER_MESSAGES;
    if (globalThis.isSecureContext === false) return cameraOnly ? m.cameraInsecure : m.insecure;
    if (typeof globalThis.navigator?.mediaDevices?.getUserMedia !== 'function') {
      return cameraOnly ? m.cameraNoMediaDevices : m.noMediaDevices;
    }
    if (typeof globalThis.MediaRecorder === 'undefined') return m.noMediaRecorder;
    return null;
  }

  /**
   * Demande l'accès à la caméra (facultative) et au micro. À appeler depuis un clic.
   * `microphone = false` (play-back) : seule la caméra est demandée, `audio: false`.
   */
  async requestAccess(video = true, microphone = true): Promise<void> {
    const cameraOnly = !microphone;
    const reason = this.unsupportedReason(cameraOnly);
    if (reason) {
      this.fail(reason);
      return;
    }

    this.stopStream();
    this.video = video;
    this.error.set('');
    this.state.set('requesting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: video ? { width: { ideal: 640 }, height: { ideal: 480 } } : false,
        // Le traitement « visio » (annulation d'écho, réduction de bruit) abîme la voix chantée.
        audio: microphone
          ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
          : false,
      });
      this.stream.set(stream);
      this.mimeType.set(pickMimeType(video));
      this.state.set('ready');
      console.debug('[RecorderService] Accès accordé, format :', this.mimeType() || 'défaut du navigateur');
    } catch (error) {
      console.error('[RecorderService] getUserMedia refusé ou impossible', error);
      this.fail(describeMediaError(error, cameraOnly));
    }
  }

  /**
   * Lance un compte à rebours puis enregistre pendant `durationMs` millisecondes
   * au plus (arrêt manuel possible avec `stop()`).
   */
  record(durationMs: number, countdownSeconds = 3, options: RecordOptions = {}): void {
    if (!this.stream() || (this.state() !== 'ready' && this.state() !== 'recorded')) return;

    this.options = options;
    this.discardRecording();
    this.state.set('countdown');
    this.secondsLeft.set(countdownSeconds);
    this.tick(countdownSeconds, () => this.start(durationMs));
  }

  /** Arrête l'enregistrement en cours (le Blob est produit par l'événement `stop`). */
  stop(): void {
    this.clearTimers();
    if (this.recorder?.state === 'recording') this.recorder.stop();
  }

  /** « Recommencer » : jette l'enregistrement et revient à l'aperçu. */
  reset(): void {
    this.clearTimers();
    this.discardRecording();
    this.error.set('');
    this.state.set(this.stream() ? 'ready' : 'idle');
  }

  /** Libère tout : minuteries, enregistreur, pistes caméra/micro et ObjectURL. */
  release(): void {
    this.clearTimers();
    if (this.recorder?.state === 'recording') {
      // On ne veut plus du résultat : on détache les gestionnaires avant d'arrêter.
      this.recorder.ondataavailable = null;
      this.recorder.onstop = null;
      this.recorder.stop();
    }
    this.recorder = undefined;
    this.stopStream();
    this.discardRecording();
    this.state.set('idle');
  }

  ngOnDestroy(): void {
    console.debug('[RecorderService] Libération des ressources');
    this.release();
  }

  /** Nom de fichier proposé au téléchargement. */
  fileName(prefix = 'enregistrement'): string {
    return `${prefix}.${extensionFor(this.recording()?.type || this.mimeType())}`;
  }

  private tick(remaining: number, done: () => void): void {
    if (remaining <= 0) {
      done();
      return;
    }
    this.timers.push(
      setTimeout(() => {
        this.secondsLeft.set(remaining - 1);
        this.tick(remaining - 1, done);
      }, 1000),
    );
  }

  /**
   * Flux donné à MediaRecorder : celui de getUserMedia, ou, avec des pistes
   * audio externes (play-back), la vidéo de la caméra + ces pistes.
   */
  private recordedStream(stream: MediaStream): MediaStream {
    const extra = this.options.audioTracks ?? [];
    if (extra.length === 0) return stream;
    return new MediaStream([...stream.getVideoTracks(), ...extra]);
  }

  private start(durationMs: number): void {
    const stream = this.stream();
    if (!stream) return;

    try {
      const mimeType = this.mimeType();
      this.recorder = new MediaRecorder(this.recordedStream(stream), {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
        ...(this.video ? { videoBitsPerSecond: VIDEO_BITS_PER_SECOND } : {}),
      });
    } catch (error) {
      console.error('[RecorderService] Création de MediaRecorder impossible', error);
      this.fail(RECORDER_MESSAGES.recordingFailed);
      return;
    }

    this.chunks = [];
    this.recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.onstop = () => this.finish();
    this.recorder.onerror = (event: Event) => {
      console.error('[RecorderService] Erreur MediaRecorder', event);
      this.clearTimers();
      this.fail(RECORDER_MESSAGES.recordingFailed);
    };

    this.recorder.start();
    this.startedAt = Date.now();
    this.state.set('recording');
    // Ex. lancer la musique : elle démarre au même instant que l'enregistrement.
    this.options.onStart?.();

    const seconds = Math.ceil(durationMs / 1000);
    this.secondsLeft.set(seconds);
    this.tick(seconds, () => undefined);
    this.timers.push(setTimeout(() => this.stop(), durationMs));
  }

  private finish(): void {
    if (this.state() === 'error') return;

    // Le navigateur peut préciser le type réel (ex. codecs) dans recorder.mimeType.
    const type = this.recorder?.mimeType || this.mimeType() || 'video/webm';
    const blob = new Blob(this.chunks, { type });
    this.chunks = [];

    if (blob.size === 0) {
      this.fail(RECORDER_MESSAGES.recordingFailed);
      return;
    }

    this.recording.set(blob);
    this.recordingUrl.set(URL.createObjectURL(blob));
    // Les WebM de MediaRecorder n'indiquent souvent pas leur durée : on la mesure ici.
    this.recordingDurationMs.set(Date.now() - this.startedAt);
    this.secondsLeft.set(0);
    this.state.set('recorded');
    console.debug('[RecorderService] Enregistrement terminé', blob.type, blob.size);
  }

  private discardRecording(): void {
    const url = this.recordingUrl();
    if (url) URL.revokeObjectURL(url);
    this.recordingUrl.set('');
    this.recording.set(null);
    this.recordingDurationMs.set(0);
  }

  private stopStream(): void {
    this.stream()?.getTracks().forEach((track) => track.stop());
    this.stream.set(null);
  }

  private clearTimers(): void {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers = [];
  }

  private fail(message: string): void {
    this.error.set(message);
    this.state.set('error');
  }
}
