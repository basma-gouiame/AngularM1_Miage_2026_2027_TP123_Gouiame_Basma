import { noteFrequency } from './music';

/*
 * Logique pure de la guitare du Studio : accordage, notes du manche,
 * position des frettes, accords et grattage. Aucune dépendance au navigateur.
 *
 * Les cordes sont numérotées de 0 (Mi grave, 6ᵉ corde) à 5 (Mi aigu, 1ʳᵉ corde).
 */

/** Accordage standard, du grave à l'aigu : Mi2 La2 Ré3 Sol3 Si3 Mi4 (notes MIDI). */
export const STANDARD_TUNING = [40, 45, 50, 55, 59, 64] as const;
export const STRING_NAMES = ['Mi', 'La', 'Ré', 'Sol', 'Si', 'Mi'] as const;
export const STRING_COUNT = 6;
export const FRET_COUNT = 12;
/** Cases repérées par un point (12 : double point). */
export const FRET_MARKERS = [3, 5, 7, 9, 12] as const;

/** Note MIDI jouée sur `string` à la case `fret` (0 = corde à vide). */
export function fretMidi(string: number, fret: number): number {
  if (!Number.isInteger(string) || string < 0 || string >= STRING_COUNT) throw new RangeError('Corde invalide');
  if (!Number.isInteger(fret) || fret < 0 || fret > FRET_COUNT) throw new RangeError('Case invalide');
  return STANDARD_TUNING[string] + fret;
}

/** Fréquence (Hz) d'une corde à une case. */
export function fretFrequency(string: number, fret: number): number {
  return noteFrequency(fretMidi(string, fret));
}

/**
 * Position de chaque frette, de 0 (sillet) à 1 (frette `count`), selon la règle
 * réelle : distance au sillet = L × (1 − 2^(−n/12)). Les cases rétrécissent
 * vers l'aigu, comme sur une vraie guitare.
 */
export function fretPositions(count = FRET_COUNT): number[] {
  const at = (n: number) => 1 - Math.pow(2, -n / 12);
  const last = at(count);
  return Array.from({ length: count + 1 }, (_, n) => at(n) / last);
}

/** Centre de la case `fret` (1 à count), entre ses deux frettes, en fraction du manche. */
export function fretCenter(fret: number, positions = fretPositions()): number {
  return (positions[fret - 1] + positions[fret]) / 2;
}

/** Épaisseur affichée d'une corde (px) : les graves sont plus épaisses. */
export function stringGauge(string: number): number {
  return [4.5, 3.8, 3.1, 2.4, 1.7, 1.2][string];
}

/** Cordes filées (bronze) pour les trois graves, acier pour les aiguës. */
export function isWound(string: number): boolean {
  return string <= 2;
}

/** Forme d'accord : case par corde (grave → aigu), `null` = corde étouffée. */
export type ChordShape = readonly (number | null)[];

export interface Chord {
  id: string;
  name: string;
  shape: ChordShape;
}

export const CHORDS: readonly Chord[] = [
  { id: 'Em', name: 'Mi mineur', shape: [0, 2, 2, 0, 0, 0] },
  { id: 'C', name: 'Do', shape: [null, 3, 2, 0, 1, 0] },
  { id: 'G', name: 'Sol', shape: [3, 2, 0, 0, 0, 3] },
  { id: 'D', name: 'Ré', shape: [null, null, 0, 2, 3, 2] },
  { id: 'Am', name: 'La mineur', shape: [null, 0, 2, 2, 1, 0] },
];

/** « Cordes à vide » : les 6 cordes sans doigt. */
export const OPEN_STRINGS: ChordShape = [0, 0, 0, 0, 0, 0];

/** Notes jouées par une forme, du grave à l'aigu (cordes étouffées exclues). */
export function chordNotes(shape: ChordShape): { string: number; fret: number; midi: number }[] {
  return shape.flatMap((fret, string) => (fret === null ? [] : [{ string, fret, midi: fretMidi(string, fret) }]));
}

/** Classes de hauteur (0 = do … 11 = si) d'une forme, sans doublon : pour vérifier un accord. */
export function pitchClasses(shape: ChordShape): number[] {
  return [...new Set(chordNotes(shape).map((n) => n.midi % 12))].sort((a, b) => a - b);
}

/** Instants d'un grattage vers le bas : une corde toutes les `spacing` secondes. */
export function strumTimes(count: number, start: number, spacing = 0.03): number[] {
  return Array.from({ length: count }, (_, i) => start + i * spacing);
}
