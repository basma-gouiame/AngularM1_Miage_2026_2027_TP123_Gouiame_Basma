import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpEventType } from '@angular/common/http';
import { PerformanceService } from '../../shared/services/performance.service';
import { RecorderService } from '../../shared/services/recorder.service';
import { PlaybackAudioService } from '../../shared/services/playback-audio.service';
import { TrackService } from '../../shared/services/track.service';
import { formatSize } from '../../shared/utils/format-size';
import { IconComponent } from '../icon/icon';

/** Durée maximale d'une performance (plan : 5 min). */
export const PLAYBACK_MAX_MS = 5 * 60_000;
/** Compte à rebours avant le départ de la musique et de l'enregistrement. */
export const PLAYBACK_COUNTDOWN = 3;

/**
 * Durée d'enregistrement : ce qui reste de la piste après le point de départ
 * (si la durée est connue), 5 min au plus.
 */
export function recordingLimitMs(trackDurationSec: number, startSec = 0): number {
  if (!Number.isFinite(trackDurationSec) || trackDurationSec <= 0) return PLAYBACK_MAX_MS;
  const remaining = Math.max(0, trackDurationSec - Math.max(0, startSec));
  return Math.min(PLAYBACK_MAX_MS, Math.ceil(remaining * 1000) + 500);
}

/** Formate des secondes en mm:ss. */
export function formatClock(totalSec: number): string {
  const sec = Math.max(0, Math.floor(Number.isFinite(totalSec) ? totalSec : 0));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

/** Nom de fichier proposé : titre de la piste simplifié. */
export function playbackFilePrefix(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `playback-${slug || 'piste'}`;
}

type HttpError = { status?: number; error?: { message?: string } };

/**
 * Play-back `/tracks/:id/playback` : on se filme pendant que la musique de la
 * piste joue. La vidéo enregistrée contient l'IMAGE de la caméra et le SON de
 * la piste (branchée par Web Audio) ; le micro n'est jamais demandé.
 * L'envoi au serveur viendra au bloc B : ici, aperçu, Recommencer, Télécharger, Jeter.
 */
@Component({
  imports: [IconComponent, RouterLink],
  templateUrl: './playback-page.html',
  styleUrl: './playback-page.css',
  // Instances propres à la page : leur ngOnDestroy coupe caméra et AudioContext.
  providers: [RecorderService, PlaybackAudioService],
})
export class PlaybackPageComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly tracks = inject(TrackService);
  private readonly mixer = inject(PlaybackAudioService);
  private readonly performances = inject(PerformanceService);
  readonly recorder = inject(RecorderService);

  readonly trackId = this.route.snapshot.paramMap.get('id') ?? '';
  /**
   * Titre transmis par la bibliothèque (?title=…) : simple affichage, par
   * interpolation. L'accès réel à la piste est vérifié par le serveur (audio).
   */
  readonly title = signal((this.route.snapshot.queryParamMap.get('title') ?? '').slice(0, 200));
  /** Durée de la piste (s), connue au chargement des métadonnées audio. */
  readonly durationSec = signal(0);
  /** Point de départ de la musique dans la piste (s). */
  readonly startSec = signal(0);
  /** Écoute du point de départ en cours (hors enregistrement). */
  readonly previewing = signal(false);
  readonly formatClock = formatClock;

  // ------------------------------------------------------------ sauvegarde (bloc B)
  /** Titre saisi pour l'enregistrement (vide = titre par défaut côté serveur). */
  readonly saveTitle = signal('');
  readonly saving = signal(false);
  readonly saveProgress = signal<number | null>(null);
  readonly saveError = signal('');
  /** URL de la prise déjà envoyée : une nouvelle prise peut être enregistrée à nouveau. */
  private readonly savedUrl = signal('');
  readonly saved = computed(() => !!this.recorder.recordingUrl() && this.savedUrl() === this.recorder.recordingUrl());
  readonly audioUrl = signal('');
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly startError = signal('');
  readonly notice = signal('');

  /** Incompatibilité du navigateur (HTTPS, caméra, MediaRecorder, Web Audio), ou null. */
  readonly unsupported = this.recorder.unsupportedReason(true) ?? this.mixer.unsupportedReason();

  readonly state = this.recorder.state;
  readonly canEnableCamera = computed(() => {
    const state = this.state();
    return !this.unsupported && !!this.audioUrl() && (state === 'idle' || state === 'error');
  });
  readonly canStart = computed(() => this.state() === 'ready' && !!this.audioUrl());
  readonly busy = computed(() => this.state() === 'countdown' || this.state() === 'recording');
  readonly fileName = computed(() => this.recorder.fileName(playbackFilePrefix(this.title())));
  readonly sizeLabel = computed(() => formatSize(this.recorder.recording()?.size ?? 0));
  readonly durationLabel = computed(() => (this.recorder.recordingDurationMs() / 1000).toFixed(1));

  private readonly preview = viewChild<ElementRef<HTMLVideoElement>>('preview');
  private readonly music = viewChild<ElementRef<HTMLAudioElement>>('music');

  constructor() {
    // Angular ne sait pas lier [srcObject] : on branche la caméra à la main.
    effect(() => {
      const video = this.preview()?.nativeElement;
      if (video) video.srcObject = this.recorder.stream();
    });
    // Enregistrement terminé (bouton, fin de piste ou durée maximale) : la musique s'arrête.
    effect(() => {
      if (this.state() === 'recorded' || this.state() === 'error') this.music()?.nativeElement.pause();
    });
  }

  ngOnInit(): void {
    this.tracks.audio(this.trackId).subscribe({
      next: (blob) => {
        this.audioUrl.set(URL.createObjectURL(blob));
        this.loading.set(false);
      },
      error: (error: HttpError) => {
        console.error('[Playback] Piste indisponible', error);
        this.loadError.set(
          error.status === 404
            ? 'Piste introuvable ou inaccessible.'
            : (error.error?.message ?? 'Impossible de charger la piste.'),
        );
        this.loading.set(false);
      },
    });
  }

  ngOnDestroy(): void {
    this.music()?.nativeElement.pause();
    const url = this.audioUrl();
    if (url) URL.revokeObjectURL(url);
    // RecorderService et PlaybackAudioService sont détruits avec la page :
    // caméra coupée, ObjectURL de la vidéo révoquée, AudioContext fermé.
  }

  /** Métadonnées chargées : on connaît la durée, borne du curseur de départ. */
  onMetadata(): void {
    const duration = this.music()?.nativeElement.duration ?? 0;
    this.durationSec.set(Number.isFinite(duration) ? Math.floor(duration) : 0);
    this.startSec.update((start) => Math.min(start, this.durationSec()));
  }

  /** Curseur « Commencer la musique à » : borné entre 0 et la durée de la piste. */
  setStart(value: number | string): void {
    const sec = Math.floor(Number(value));
    const max = this.durationSec();
    this.startSec.set(Number.isFinite(sec) ? Math.min(Math.max(0, sec), max) : 0);
    // Pendant l'écoute, on suit le curseur.
    const music = this.music()?.nativeElement;
    if (music && this.previewing()) music.currentTime = this.startSec();
  }

  onStartInput(event: Event): void {
    this.setStart((event.target as HTMLInputElement).value);
  }

  /** « Écouter à partir d'ici » / « Arrêter l'écoute ». */
  togglePreview(): void {
    const music = this.music()?.nativeElement;
    if (!music || this.busy()) return;
    if (this.previewing()) {
      music.pause();
      this.previewing.set(false);
      return;
    }
    music.currentTime = this.startSec();
    this.previewing.set(true);
    music.play().catch((error: unknown) => {
      console.error('[Playback] Écoute impossible', error);
      this.previewing.set(false);
      this.startError.set("Impossible d'écouter la piste.");
    });
  }

  /** Caméra seule : le micro n'est jamais demandé (audio: false). */
  enableCamera(): void {
    void this.recorder.requestAccess(true, false);
  }

  /**
   * Compte à rebours 3-2-1, puis la musique et l'enregistrement démarrent
   * ensemble. La musique est branchée sur Web Audio pour être à la fois
   * entendue et enregistrée.
   */
  async start(): Promise<void> {
    const music = this.music()?.nativeElement;
    if (!music || !this.canStart()) return;
    this.startError.set('');
    this.notice.set('');

    let audioTrack: MediaStreamTrack;
    try {
      audioTrack = this.mixer.connect(music);
      await this.mixer.resume(); // appelé depuis le clic : autorisé par les navigateurs
    } catch (error) {
      console.error('[Playback] Branchement de la musique impossible', error);
      this.startError.set(error instanceof Error ? error.message : 'Impossible de préparer la musique.');
      return;
    }

    music.pause();
    this.previewing.set(false);
    // La musique démarrera au point choisi, au même instant que l'enregistrement.
    music.currentTime = this.startSec();
    this.recorder.record(recordingLimitMs(music.duration, this.startSec()), PLAYBACK_COUNTDOWN, {
      audioTracks: [audioTrack],
      onStart: () => {
        music.play().catch((error: unknown) => {
          console.error('[Playback] Lecture impossible', error);
          this.recorder.stop();
          this.startError.set('La musique n’a pas pu démarrer. Réessayez.');
        });
      },
    });
  }

  /** Arrêt manuel. */
  stop(): void {
    this.recorder.stop();
    this.music()?.nativeElement.pause();
  }

  /** Fin de la piste : l'enregistrement s'arrête aussi. */
  onMusicEnded(): void {
    this.previewing.set(false);
    if (this.state() === 'recording') this.recorder.stop();
  }

  /** « Recommencer » : on jette la prise et on relance aussitôt le compte à rebours. */
  restart(): void {
    this.recorder.reset();
    void this.start();
  }

  onSaveTitle(event: Event): void {
    this.saveTitle.set((event.target as HTMLInputElement).value);
  }

  /** « Enregistrer dans mes enregistrements » : envoi de la vidéo au serveur. */
  save(): void {
    const video = this.recorder.recording();
    const url = this.recorder.recordingUrl();
    if (!video || this.saving() || this.saved()) return;

    this.saving.set(true);
    this.saveProgress.set(0);
    this.saveError.set('');
    this.performances
      .upload(video, {
        trackId: this.trackId,
        durationMs: this.recorder.recordingDurationMs(),
        title: this.saveTitle(),
      })
      .subscribe({
        next: (event) => {
          if (event.type === HttpEventType.UploadProgress && event.total) {
            this.saveProgress.set(Math.round((100 * event.loaded) / event.total));
          }
          if (event.type === HttpEventType.Response) {
            this.saving.set(false);
            this.saveProgress.set(null);
            this.savedUrl.set(url);
          }
        },
        error: (error: HttpError) => {
          console.error('[Playback] Envoi de la vidéo impossible', error);
          this.saving.set(false);
          this.saveProgress.set(null);
          this.saveError.set(
            error.status === 404
              ? 'Piste introuvable ou inaccessible : la vidéo ne peut pas être enregistrée.'
              : (error.error?.message ?? "Envoi impossible. Téléchargez la vidéo pour ne pas la perdre."),
          );
        },
      });
  }

  /** « Jeter » : on supprime la prise et on revient à l'aperçu de la caméra. */
  discard(): void {
    if (!window.confirm('Jeter cet enregistrement ?')) return;
    this.recorder.reset();
    this.notice.set('Enregistrement jeté.');
  }
}
