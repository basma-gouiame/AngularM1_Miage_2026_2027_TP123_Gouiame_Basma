import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { HttpEventType } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../icon/icon';
import { StudioAudioService } from '../../shared/services/studio-audio.service';
import { StudioRecorderService } from '../../shared/services/studio-recorder.service';
import { TrackService } from '../../shared/services/track.service';
import { formatSize } from '../../shared/utils/format-size';
import {
  BPM_DEFAULT,
  BPM_MAX,
  BPM_MIN,
  clampBpm,
  defaultPattern,
  DrumVoice,
  emptyPattern,
  ALL_KEYBOARD_KEYS,
  keyLabel,
  noteName,
  Pattern,
  PIANO_RANGE,
  pianoLayout,
  STEPS,
  toggleStep,
  VOICE_LABELS,
  VOICES,
} from '../../shared/utils/music';
import {
  Chord,
  chordNotes,
  CHORDS,
  FRET_COUNT,
  FRET_MARKERS,
  fretMidi,
  fretPositions,
  isWound,
  OPEN_STRINGS,
  STRING_NAMES,
  stringGauge,
  strumTimes,
} from '../../shared/utils/guitar';

/** Durée de la vibration visuelle d'une corde (ms). */
export const STRING_VIBRATION_MS = 600;
/** Largeur de la zone « à vide » avant le sillet, en % du manche. */
const OPEN_ZONE = 7;

/** Notes proposées pour la basse du séquenceur : do2 à si2. */
export const BASS_NOTES = Array.from({ length: 12 }, (_, i) => 36 + i);

/** Éléments où le clavier sert à écrire : on n'y joue pas de notes. */
const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

type HttpError = { status?: number; error?: { message?: string } };

/**
 * Studio `/studio` : piano 2 octaves (souris, toucher glissé, clavier) et manche
 * de guitare Karplus-Strong (cases, accords, grattage) affichés ensemble, séquenceur 16 pas (grosse caisse, caisse claire, charleston, basse),
 * enregistrement en WAV et ajout à la bibliothèque. Tout est synthétisé dans
 * le navigateur ; l'AudioContext est fermé en quittant la page.
 */
@Component({
  imports: [RouterLink, IconComponent],
  templateUrl: './studio-page.html',
  styleUrl: './studio-page.css',
  providers: [StudioAudioService, StudioRecorderService],
  host: { '(document:keydown)': 'onKeydown($event)', '(document:keyup)': 'onKeyup($event)' },
})
export class StudioPageComponent implements OnDestroy {
  readonly audio = inject(StudioAudioService);
  readonly recorder = inject(StudioRecorderService);
  private readonly tracks = inject(TrackService);

  readonly unsupported = this.audio.unsupportedReason();
  readonly recordUnsupported = this.recorder.unsupportedReason();

  // ------------------------------------------------------------ piano (2 octaves)
  readonly piano = pianoLayout(PIANO_RANGE);
  readonly pressed = signal<ReadonlySet<number>>(new Set());
  readonly noteName = noteName;
  readonly keyLabel = keyLabel;
  /** Glissé du doigt (ou de la souris bouton enfoncé) sur les touches. */
  private gliding = false;
  private lastGlideNote: number | null = null;

  // ------------------------------------------------------------ guitare
  readonly chords = CHORDS;
  /** Cordes affichées comme en tablature : Mi aigu en haut, Mi grave en bas. */
  readonly displayStrings = [5, 4, 3, 2, 1, 0];
  readonly frets = Array.from({ length: FRET_COUNT }, (_, i) => i + 1);
  readonly stringNames = STRING_NAMES;
  readonly selectedChord = signal<Chord | null>(null);
  readonly vibrating = signal<ReadonlySet<number>>(new Set());
  /** Dernière case touchée (point de doigt éphémère). */
  readonly touched = signal<{ string: number; fret: number } | null>(null);
  private readonly positions = fretPositions();
  private readonly timers: ReturnType<typeof setTimeout>[] = [];
  /** Case occupée par un doigt de l'accord, par corde (null = étouffée). */
  readonly chordShape = computed(() => this.selectedChord()?.shape ?? null);

  // ------------------------------------------------------------ séquenceur
  readonly voices = VOICES;
  readonly voiceLabels = VOICE_LABELS;
  readonly steps = Array.from({ length: STEPS }, (_, i) => i);
  readonly bassNotes = BASS_NOTES;
  readonly pattern = signal<Pattern>(defaultPattern());
  readonly bpm = signal(BPM_DEFAULT);
  readonly bassNote = signal(36);
  readonly BPM_MIN = BPM_MIN;
  readonly BPM_MAX = BPM_MAX;

  // ------------------------------------------------------------ bibliothèque
  readonly title = signal('Création studio');
  readonly uploading = signal(false);
  readonly uploadProgress = signal<number | null>(null);
  readonly uploadError = signal('');
  /** URL de la prise déjà ajoutée : pas de double envoi de la même prise. */
  private readonly addedUrl = signal('');
  readonly added = computed(() => !!this.recorder.wavUrl() && this.addedUrl() === this.recorder.wavUrl());
  readonly sizeLabel = computed(() => formatSize(this.recorder.wav()?.size ?? 0));
  readonly durationLabel = computed(() => (this.recorder.durationMs() / 1000).toFixed(1));
  readonly fileName = computed(() => this.recorder.fileName(this.title()));

  ngOnDestroy(): void {
    // Les services fournis par la page sont détruits avec elle : séquenceur
    // arrêté, AudioContext fermé, MediaRecorder arrêté, ObjectURL révoquée.
    this.audio.stop();
    this.timers.forEach((t) => clearTimeout(t));
  }

  // ------------------------------------------------------------ jouer

  /** Joue une note de piano et enfonce la touche un court instant. */
  play(midi: number): void {
    if (this.unsupported) return;
    void this.audio.resume();
    this.audio.playNote(midi, 'piano');
    this.pressed.update((set) => new Set(set).add(midi));
    this.timers.push(setTimeout(() => this.release(midi), 180));
  }

  release(midi: number): void {
    this.pressed.update((set) => {
      const next = new Set(set);
      next.delete(midi);
      return next;
    });
  }

  // ------------------------------------------------------------ glissé sur le piano

  /** Note de la touche sous le pointeur (attribut data-midi), ou null. */
  private noteAt(x: number, y: number): number | null {
    const element = document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-midi]');
    return element ? Number(element.dataset['midi']) : null;
  }

  onPianoDown(event: PointerEvent): void {
    const midi = this.noteAt(event.clientX, event.clientY);
    if (midi === null) return;
    event.preventDefault();
    this.gliding = true;
    this.lastGlideNote = midi;
    this.play(midi);
  }

  /** En glissant, chaque nouvelle touche survolée est jouée une fois. */
  onPianoMove(event: PointerEvent): void {
    if (!this.gliding) return;
    const midi = this.noteAt(event.clientX, event.clientY);
    if (midi === null || midi === this.lastGlideNote) return;
    this.lastGlideNote = midi;
    this.play(midi);
  }

  onPianoUp(): void {
    this.gliding = false;
    this.lastGlideNote = null;
  }

  // ------------------------------------------------------------ guitare

  /** Position horizontale (en %) du début d'une case ; case 0 = zone « à vide ». */
  fretLeft(fret: number): number {
    return fret === 0 ? 0 : OPEN_ZONE + (100 - OPEN_ZONE) * this.positions[fret - 1];
  }

  fretWidth(fret: number): number {
    return fret === 0 ? OPEN_ZONE : (100 - OPEN_ZONE) * (this.positions[fret] - this.positions[fret - 1]);
  }

  /** Position (en %) d'une frette métallique (1 à 12). */
  fretLine(fret: number): number {
    return OPEN_ZONE + (100 - OPEN_ZONE) * this.positions[fret];
  }

  isMarker(fret: number): boolean {
    return (FRET_MARKERS as readonly number[]).includes(fret);
  }

  gauge(string: number): number {
    return stringGauge(string);
  }

  wound(string: number): boolean {
    return isWound(string);
  }

  cellLabel(string: number, fret: number): string {
    const name = noteName(fretMidi(string, fret));
    return `Corde ${6 - string} (${STRING_NAMES[string]}), ${fret === 0 ? 'à vide' : 'case ' + fret} : ${name}`;
  }

  /** Clic sur une corde à une case : la note sonne et la corde vibre. */
  pluck(string: number, fret: number): void {
    if (this.unsupported) return;
    void this.audio.resume();
    this.audio.playNote(fretMidi(string, fret), 'guitar');
    this.touched.set({ string, fret });
    this.vibrate([string]);
  }

  /** Choisir un accord place les doigts et le gratte aussitôt. */
  chooseChord(chord: Chord | null): void {
    this.selectedChord.set(chord);
    this.strum();
  }

  /** « Gratter » : les cordes de l'accord choisi (ou les 6 cordes à vide), du grave à l'aigu. */
  strum(): void {
    if (this.unsupported) return;
    void this.audio.resume();
    const notes = chordNotes(this.selectedChord()?.shape ?? OPEN_STRINGS);
    const times = strumTimes(notes.length, this.audio.context().currentTime + 0.01);
    notes.forEach((note, i) => this.audio.playNote(note.midi, 'guitar', times[i]));
    this.touched.set(null);
    this.vibrate(notes.map((n) => n.string));
  }

  /** Doigt de l'accord sur cette corde : case (≥ 1), 0 (à vide), null (étouffée), undefined (pas d'accord). */
  chordFret(string: number): number | null | undefined {
    const shape = this.chordShape();
    return shape ? shape[string] : undefined;
  }

  private vibrate(strings: number[]): void {
    this.vibrating.update((set) => new Set([...set, ...strings]));
    this.timers.push(
      setTimeout(() => {
        this.vibrating.update((set) => new Set([...set].filter((s) => !strings.includes(s))));
      }, STRING_VIBRATION_MS),
    );
  }

  /** Clavier d'ordinateur → notes du piano (position physique des touches). */
  onKeydown(event: KeyboardEvent): void {
    const midi = ALL_KEYBOARD_KEYS[event.code];
    if (midi === undefined || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target && (TYPING_TAGS.has(target.tagName) || target.isContentEditable)) return;
    event.preventDefault();
    this.play(midi);
  }

  onKeyup(event: KeyboardEvent): void {
    const midi = ALL_KEYBOARD_KEYS[event.code];
    if (midi !== undefined) this.release(midi);
  }

  // ------------------------------------------------------------ séquenceur

  toggle(voice: DrumVoice, step: number): void {
    this.pattern.update((pattern) => toggleStep(pattern, voice, step));
  }

  clearPattern(): void {
    this.pattern.set(emptyPattern());
  }

  onBpm(event: Event): void {
    this.bpm.set(clampBpm(Number((event.target as HTMLInputElement).value)));
  }

  onBassNote(event: Event): void {
    this.bassNote.set(Number((event.target as HTMLSelectElement).value));
  }

  togglePlay(): void {
    if (this.unsupported) return;
    if (this.audio.playing()) {
      this.audio.stop();
      return;
    }
    void this.audio.resume();
    this.audio.start({ pattern: this.pattern, bpm: this.bpm, bassNote: this.bassNote });
  }

  // ------------------------------------------------------------ enregistrement

  startRecording(): void {
    if (this.unsupported || this.recordUnsupported) return;
    void this.audio.resume();
    this.uploadError.set('');
    this.recorder.start(this.audio.stream(), this.audio.context());
  }

  stopRecording(): void {
    this.recorder.stop();
  }

  restart(): void {
    this.recorder.reset();
    this.uploadError.set('');
  }

  onTitle(event: Event): void {
    this.title.set((event.target as HTMLInputElement).value.slice(0, 200));
  }

  /** « Ajouter à ma bibliothèque » : envoi du WAV comme une piste privée. */
  addToLibrary(): void {
    const wav = this.recorder.wav();
    const url = this.recorder.wavUrl();
    if (!wav || this.uploading() || this.added()) return;
    const title = this.title().trim() || 'Création studio';
    const file = new File([wav], this.recorder.fileName(title), { type: 'audio/wav' });

    this.uploading.set(true);
    this.uploadProgress.set(0);
    this.uploadError.set('');
    this.tracks.upload(file, title, 'private').subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.uploadProgress.set(Math.round((100 * event.loaded) / event.total));
        }
        if (event.type === HttpEventType.Response) {
          this.uploading.set(false);
          this.uploadProgress.set(null);
          this.addedUrl.set(url);
        }
      },
      error: (error: HttpError) => {
        console.error('[Studio] Ajout à la bibliothèque impossible', error);
        this.uploading.set(false);
        this.uploadProgress.set(null);
        this.uploadError.set(error.error?.message ?? 'Envoi impossible. Téléchargez le fichier pour ne pas le perdre.');
      },
    });
  }
}
