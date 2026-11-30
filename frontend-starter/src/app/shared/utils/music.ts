/*
 * Logique musicale pure du Studio (aucune dépendance au navigateur) :
 * fréquences, noms de notes, clavier d'ordinateur, séquenceur 16 pas et
 * planification « à anticipation » sur l'horloge audio.
 */

export const STEPS = 16;
export const BPM_MIN = 60;
export const BPM_MAX = 180;
export const BPM_DEFAULT = 100;

/** Fréquence d'une note MIDI (la4 = 69 = 440 Hz, tempérament égal). */
export function noteFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const NAMES = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

/** Nom français d'une note MIDI : 60 → « Do4 ». */
export function noteName(midi: number): string {
  return `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** Vrai pour une touche noire (dièse). */
export function isBlackKey(midi: number): boolean {
  return NAMES[((midi % 12) + 12) % 12].includes('#');
}

/**
 * Clavier d'ordinateur → notes (disposition « piano » habituelle, valable en
 * AZERTY comme en QWERTY grâce à `event.code`) : rangée du milieu = touches
 * blanches de do4 à do5, rangée du haut = touches noires.
 */
export const KEYBOARD_MAP: Record<string, number> = {
  KeyA: 60, KeyW: 61, KeyS: 62, KeyE: 63, KeyD: 64, KeyF: 65, KeyT: 66,
  KeyG: 67, KeyY: 68, KeyH: 69, KeyU: 70, KeyJ: 71, KeyK: 72,
};

/** Notes jouables au clavier d'ordinateur sur la rangée du milieu : do4 à do5. */
export const PIANO_NOTES = Array.from({ length: 13 }, (_, i) => 60 + i);

/** Suite du clavier d'ordinateur, à droite de K : do#5 à fa5 (O L P ; '). */
export const KEYBOARD_MAP_EXTRA: Record<string, number> = {
  KeyO: 73, KeyL: 74, KeyP: 75, Semicolon: 76, Quote: 77,
};

/** Toutes les touches du clavier d'ordinateur utilisées par le piano. */
export const ALL_KEYBOARD_KEYS: Record<string, number> = { ...KEYBOARD_MAP, ...KEYBOARD_MAP_EXTRA };

/** Clavier de piano à l'écran : 2 octaves, do4 à do6 (25 touches). */
export const PIANO_RANGE = Array.from({ length: 25 }, (_, i) => 60 + i);

export interface PianoKeyLayout {
  midi: number;
  /** Pour une touche noire : index de la touche blanche à sa gauche. */
  afterWhite: number;
}

/**
 * Disposition du clavier : les touches blanches côte à côte, et pour chaque
 * touche noire l'index de la blanche qu'elle chevauche à droite. La page la
 * place à cheval sur la frontière entre deux blanches.
 */
export function pianoLayout(notes: readonly number[]): { whites: number[]; blacks: PianoKeyLayout[] } {
  const whites: number[] = [];
  const blacks: PianoKeyLayout[] = [];
  for (const midi of notes) {
    if (isBlackKey(midi)) blacks.push({ midi, afterWhite: whites.length - 1 });
    else whites.push(midi);
  }
  return { whites, blacks };
}

/** Lettre de la touche en AZERTY (position physique identique en QWERTY : A W S…). */
const AZERTY_LABELS: Record<string, string> = { KeyA: 'Q', KeyW: 'Z', Semicolon: 'M', Quote: 'Ù' };

/** Lettre affichée sur une touche du piano à l'écran (clavier AZERTY). */
export function keyLabel(midi: number): string {
  const code = Object.entries(ALL_KEYBOARD_KEYS).find(([, note]) => note === midi)?.[0];
  if (!code) return '';
  return AZERTY_LABELS[code] ?? code.replace('Key', '');
}

/** Durée d'un pas en secondes : un pas = une double croche (4 pas par temps). */
export function stepDuration(bpm: number): number {
  return 60 / clampBpm(bpm) / 4;
}

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return BPM_DEFAULT;
  return Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(bpm)));
}

/** Instruments du séquenceur. */
export type DrumVoice = 'kick' | 'snare' | 'hat' | 'bass';
export const VOICES: DrumVoice[] = ['kick', 'snare', 'hat', 'bass'];
export const VOICE_LABELS: Record<DrumVoice, string> = {
  kick: 'Grosse caisse',
  snare: 'Caisse claire',
  hat: 'Charleston',
  bass: 'Basse',
};

export type Pattern = Record<DrumVoice, boolean[]>;

/** Motif vide, ou motif de départ « rock » simple. */
export function emptyPattern(): Pattern {
  return { kick: Array(STEPS).fill(false), snare: Array(STEPS).fill(false), hat: Array(STEPS).fill(false), bass: Array(STEPS).fill(false) };
}

export function defaultPattern(): Pattern {
  const pattern = emptyPattern();
  [0, 8].forEach((s) => (pattern.kick[s] = true));
  [4, 12].forEach((s) => (pattern.snare[s] = true));
  for (let s = 0; s < STEPS; s += 2) pattern.hat[s] = true;
  [0, 3, 8, 11].forEach((s) => (pattern.bass[s] = true));
  return pattern;
}

/** Inverse une case sans modifier le motif d'origine (immutabilité pour les Signals). */
export function toggleStep(pattern: Pattern, voice: DrumVoice, step: number): Pattern {
  return { ...pattern, [voice]: pattern[voice].map((on, i) => (i === step ? !on : on)) };
}

/** Instruments actifs sur un pas. */
export function voicesAt(pattern: Pattern, step: number): DrumVoice[] {
  return VOICES.filter((voice) => pattern[voice][step]);
}

export interface ScheduledStep {
  step: number;
  time: number;
}

export interface SchedulerState {
  /** Prochain pas à jouer (0 à 15). */
  nextStep: number;
  /** Instant (horloge audio, s) du prochain pas. */
  nextTime: number;
}

/**
 * Planification à anticipation : renvoie tous les pas qui tombent avant
 * `now + lookahead` et l'état suivant. On boucle sur 16 pas. Appelée
 * régulièrement (minuterie), elle laisse l'horloge audio, précise, jouer les
 * sons au bon instant.
 */
export function scheduleSteps(
  state: SchedulerState,
  now: number,
  lookahead: number,
  bpm: number,
): { steps: ScheduledStep[]; state: SchedulerState } {
  const steps: ScheduledStep[] = [];
  let { nextStep, nextTime } = state;
  // Si l'on a pris du retard (onglet en arrière-plan), on repart de maintenant.
  if (nextTime < now - 0.1) nextTime = now;
  const dt = stepDuration(bpm);
  while (nextTime < now + lookahead) {
    steps.push({ step: nextStep, time: nextTime });
    nextStep = (nextStep + 1) % STEPS;
    nextTime += dt;
  }
  return { steps, state: { nextStep, nextTime } };
}
