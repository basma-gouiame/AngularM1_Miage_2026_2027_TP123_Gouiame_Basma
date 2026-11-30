import { describe, expect, it } from 'vitest';
import {
  CHORDS,
  chordNotes,
  FRET_COUNT,
  fretCenter,
  fretFrequency,
  fretMidi,
  fretPositions,
  isWound,
  OPEN_STRINGS,
  pitchClasses,
  STANDARD_TUNING,
  stringGauge,
  strumTimes,
} from './guitar';
import { noteName } from './music';

describe('guitar (logique pure du manche)', () => {
  it('accordage standard : Mi2 La2 Ré3 Sol3 Si3 Mi4', () => {
    expect(STANDARD_TUNING.map((m) => noteName(m))).toEqual(['Mi2', 'La2', 'Ré3', 'Sol3', 'Si3', 'Mi4']);
  });

  it('note d’une case = corde à vide + case ; fréquences connues', () => {
    expect(fretMidi(0, 0)).toBe(40);
    expect(fretMidi(0, 5)).toBe(fretMidi(1, 0)); // case 5 de Mi = La à vide
    expect(fretMidi(3, 4)).toBe(fretMidi(4, 0)); // case 4 de Sol = Si à vide (exception de l'accordage)
    expect(fretMidi(5, 12)).toBe(76); // octave du Mi aigu
    expect(fretFrequency(1, 0)).toBeCloseTo(110, 6); // La2
    expect(fretFrequency(5, 5)).toBeCloseTo(440, 6); // La4 sur le Mi aigu, case 5
    expect(fretFrequency(0, 0)).toBeCloseTo(82.407, 3);
    expect(fretFrequency(0, 12) / fretFrequency(0, 0)).toBeCloseTo(2, 9);
  });

  it('corde ou case invalide → erreur', () => {
    expect(() => fretMidi(6, 0)).toThrow(RangeError);
    expect(() => fretMidi(-1, 0)).toThrow(RangeError);
    expect(() => fretMidi(0, FRET_COUNT + 1)).toThrow(RangeError);
    expect(() => fretMidi(0, 1.5)).toThrow(RangeError);
  });

  it('frettes : de 0 à 1, cases de plus en plus étroites, 12ᵉ frette à la moitié de la corde', () => {
    const p = fretPositions(12);
    expect(p).toHaveLength(13);
    expect(p[0]).toBe(0);
    expect(p[12]).toBe(1);
    const widths = p.slice(1).map((x, i) => x - p[i]);
    widths.slice(1).forEach((w, i) => expect(w).toBeLessThan(widths[i]));
    // Rapport entre deux cases voisines : 2^(-1/12).
    expect(widths[1] / widths[0]).toBeCloseTo(Math.pow(2, -1 / 12), 9);
    expect(fretCenter(1, p)).toBeCloseTo(p[1] / 2, 9);
  });

  it('cordes : graves plus épaisses et filées', () => {
    const gauges = [0, 1, 2, 3, 4, 5].map(stringGauge);
    gauges.slice(1).forEach((g, i) => expect(g).toBeLessThan(gauges[i]));
    expect([0, 1, 2, 3, 4, 5].map(isWound)).toEqual([true, true, true, false, false, false]);
  });

  it('accords : les bonnes notes (classes de hauteur), cordes étouffées exclues', () => {
    const pcs = Object.fromEntries(CHORDS.map((c) => [c.id, pitchClasses(c.shape)]));
    expect(pcs['Em']).toEqual([4, 7, 11]); // mi sol si
    expect(pcs['C']).toEqual([0, 4, 7]); // do mi sol
    expect(pcs['G']).toEqual([2, 7, 11]); // sol si ré
    expect(pcs['D']).toEqual([2, 6, 9]); // ré fa# la
    expect(pcs['Am']).toEqual([0, 4, 9]); // la do mi
    expect(chordNotes(CHORDS[1].shape).map((n) => n.string)).toEqual([1, 2, 3, 4, 5]); // Do : 6ᵉ corde étouffée
    expect(chordNotes(OPEN_STRINGS).map((n) => n.midi)).toEqual([...STANDARD_TUNING]);
  });

  it('grattage : une corde toutes les 30 ms', () => {
    expect(strumTimes(3, 1)).toEqual([1, 1.03, 1.06]);
    expect(strumTimes(0, 1)).toEqual([]);
  });
});
