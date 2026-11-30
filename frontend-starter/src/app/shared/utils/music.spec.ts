import { describe, expect, it } from 'vitest';
import {
  ALL_KEYBOARD_KEYS,
  clampBpm,
  defaultPattern,
  emptyPattern,
  isBlackKey,
  KEYBOARD_MAP,
  keyLabel,
  noteFrequency,
  noteName,
  PIANO_RANGE,
  pianoLayout,
  scheduleSteps,
  stepDuration,
  STEPS,
  toggleStep,
  voicesAt,
} from './music';

describe('music (logique pure du Studio)', () => {
  it('noteFrequency : la4 = 440 Hz, octave = ×2, do4 ≈ 261,63 Hz', () => {
    expect(noteFrequency(69)).toBe(440);
    expect(noteFrequency(81)).toBeCloseTo(880, 6);
    expect(noteFrequency(57)).toBeCloseTo(220, 6);
    expect(noteFrequency(60)).toBeCloseTo(261.6256, 3);
  });

  it('noteName et isBlackKey', () => {
    expect(noteName(60)).toBe('Do4');
    expect(noteName(61)).toBe('Do#4');
    expect(noteName(69)).toBe('La4');
    expect(noteName(36)).toBe('Do2');
    expect(isBlackKey(61)).toBe(true);
    expect(isBlackKey(64)).toBe(false);
  });

  it('clavier d’ordinateur : 13 touches de do4 à do5, libellés AZERTY', () => {
    expect(Object.values(KEYBOARD_MAP)).toEqual(Array.from({ length: 13 }, (_, i) => 60 + i));
    expect(keyLabel(60)).toBe('Q');
    expect(keyLabel(61)).toBe('Z');
    expect(keyLabel(62)).toBe('S');
    expect(keyLabel(90)).toBe('');
  });

  it('stepDuration : double croche ; BPM borné entre 60 et 180', () => {
    expect(stepDuration(120)).toBeCloseTo(0.125, 9);
    expect(stepDuration(60)).toBeCloseTo(0.25, 9);
    expect(clampBpm(20)).toBe(60);
    expect(clampBpm(400)).toBe(180);
    expect(clampBpm(99.6)).toBe(100);
    expect(clampBpm(NaN)).toBe(100);
    expect(stepDuration(1000)).toBeCloseTo(60 / 180 / 4, 9);
  });

  it('motifs : vide, par défaut, toggleStep sans mutation, voicesAt', () => {
    const empty = emptyPattern();
    expect(empty.kick).toHaveLength(STEPS);
    expect(voicesAt(empty, 0)).toEqual([]);

    const pattern = defaultPattern();
    expect(voicesAt(pattern, 0)).toEqual(['kick', 'hat', 'bass']);
    expect(voicesAt(pattern, 4)).toEqual(['snare', 'hat']);

    const toggled = toggleStep(empty, 'snare', 3);
    expect(toggled.snare[3]).toBe(true);
    expect(empty.snare[3]).toBe(false); // l'original n'est pas modifié
    expect(toggleStep(toggled, 'snare', 3).snare[3]).toBe(false);
  });

  it('scheduleSteps : planifie les pas avant now + lookahead, au bon instant', () => {
    // 120 BPM : un pas toutes les 0,125 s.
    const { steps, state } = scheduleSteps({ nextStep: 0, nextTime: 1 }, 1, 0.3, 120);
    expect(steps).toEqual([
      { step: 0, time: 1 },
      { step: 1, time: 1.125 },
      { step: 2, time: 1.25 },
    ]);
    expect(state).toEqual({ nextStep: 3, nextTime: 1.375 });

    // Appel suivant : rien de nouveau tant que l'horizon n'avance pas.
    expect(scheduleSteps(state, 1.05, 0.3, 120).steps).toEqual([]);
  });

  it('scheduleSteps : boucle après le 16ᵉ pas', () => {
    const { steps, state } = scheduleSteps({ nextStep: 15, nextTime: 2 }, 2, 0.2, 120);
    expect(steps.map((s) => s.step)).toEqual([15, 0]);
    expect(state.nextStep).toBe(1);
  });

  it('scheduleSteps : après un long retard (onglet en arrière-plan), repart de maintenant', () => {
    const { steps } = scheduleSteps({ nextStep: 4, nextTime: 1 }, 10, 0.1, 120);
    expect(steps).toEqual([{ step: 4, time: 10 }]);
  });
});


describe('piano 2 octaves', () => {
  it('do4 à do6 : 25 touches, 15 blanches et 10 noires bien placées', () => {
    expect(PIANO_RANGE[0]).toBe(60);
    expect(PIANO_RANGE.at(-1)).toBe(84);
    const { whites, blacks } = pianoLayout(PIANO_RANGE);
    expect(whites).toHaveLength(15);
    expect(blacks).toHaveLength(10);
    // Do#4 entre do4 (blanche 0) et ré4 ; Fa#4 entre fa4 (blanche 3) et sol4.
    expect(blacks[0]).toEqual({ midi: 61, afterWhite: 0 });
    expect(blacks[2]).toEqual({ midi: 66, afterWhite: 3 });
    // Pas de touche noire entre mi et fa, ni entre si et do.
    expect(blacks.map((b) => b.afterWhite)).toEqual([0, 1, 3, 4, 5, 7, 8, 10, 11, 12]);
  });

  it('clavier d’ordinateur prolongé jusqu’à fa5 (O L P M Ù en AZERTY)', () => {
    expect(ALL_KEYBOARD_KEYS['KeyL']).toBe(74);
    expect(keyLabel(74)).toBe('L');
    expect(keyLabel(76)).toBe('M');
    expect(keyLabel(77)).toBe('Ù');
  });
});
