import { Component, computed, effect, ElementRef, inject, viewChild } from '@angular/core';
import { RecorderService } from '../../shared/services/recorder.service';
import { formatSize } from '../../shared/utils/format-size';

/** Durée de l'enregistrement de test. */
export const STUDIO_TEST_DURATION_MS = 5000;

/** Durée du compte à rebours avant l'enregistrement, en secondes. */
export const STUDIO_TEST_COUNTDOWN = 3;

/**
 * Page technique isolée : vérifie que caméra, micro et MediaRecorder
 * fonctionnent dans le navigateur avant de construire le karaoké.
 */
@Component({
  templateUrl: './studio-test-page.html',
  styleUrl: './studio-test-page.css',
  // Instance propre à la page : son ngOnDestroy coupe la caméra en quittant la page.
  providers: [RecorderService],
})
export class StudioTestPageComponent {
  readonly recorder = inject(RecorderService);
  readonly duration = STUDIO_TEST_DURATION_MS / 1000;

  /** Incompatibilité détectée dès l'ouverture (HTTPS, MediaRecorder…). */
  readonly unsupported = this.recorder.unsupportedReason();

  readonly hasStream = computed(() => this.recorder.stream() !== null);
  readonly canRequest = computed(() => {
    const state = this.recorder.state();
    return !this.unsupported && (state === 'idle' || state === 'error');
  });
  readonly canRecord = computed(() => {
    const state = this.recorder.state();
    return this.hasStream() && (state === 'ready' || state === 'recorded');
  });
  readonly busy = computed(() => {
    const state = this.recorder.state();
    return state === 'countdown' || state === 'recording';
  });
  readonly formatLabel = computed(() => this.recorder.mimeType() || 'format par défaut du navigateur');
  readonly sizeLabel = computed(() => formatSize(this.recorder.recording()?.size ?? 0));
  readonly durationLabel = computed(() => (this.recorder.recordingDurationMs() / 1000).toFixed(1));

  private readonly preview = viewChild<ElementRef<HTMLVideoElement>>('preview');

  constructor() {
    // Angular ne sait pas lier [srcObject] dans un template : on l'affecte à la main.
    effect(() => {
      const video = this.preview()?.nativeElement;
      if (video) video.srcObject = this.recorder.stream();
    });
  }

  allow(): void {
    void this.recorder.requestAccess(true);
  }

  record(): void {
    this.recorder.record(STUDIO_TEST_DURATION_MS, STUDIO_TEST_COUNTDOWN);
  }

  restart(): void {
    this.recorder.reset();
  }
}
