import { describe, expect, it } from 'vitest';
import { encodeWav, karplusStrong, mixToMono } from './wav';

const ascii = (view: DataView, offset: number, length: number) =>
  String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(offset + i)));

describe('wav (encodage pur)', () => {
  it('mixToMono : moyenne des canaux, longueur du plus court', () => {
    expect(Array.from(mixToMono([new Float32Array([1, 0.5, 0]), new Float32Array([0, 0.5])]))).toEqual([0.5, 0.5]);
    const mono = new Float32Array([0.2]);
    expect(mixToMono([mono])).toBe(mono);
    expect(mixToMono([])).toHaveLength(0);
  });

  it('encodeWav : en-tête RIFF/WAVE PCM 16 bits mono correct', () => {
    const buffer = encodeWav(new Float32Array(100), 48000);
    const view = new DataView(buffer);
    expect(buffer.byteLength).toBe(44 + 200);
    expect(ascii(view, 0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + 200);
    expect(ascii(view, 8, 4)).toBe('WAVE');
    expect(ascii(view, 12, 4)).toBe('fmt ');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(28, true)).toBe(96000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(view, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(200);
  });

  it('encodeWav : échantillons convertis en entiers 16 bits, écrêtés hors [-1, 1]', () => {
    const view = new DataView(encodeWav(new Float32Array([0, 1, -1, 2, -3, 0.5]), 8000));
    const sample = (i: number) => view.getInt16(44 + i * 2, true);
    expect([sample(0), sample(1), sample(2), sample(3), sample(4)]).toEqual([0, 32767, -32768, 32767, -32768]);
    expect(sample(5)).toBe(16383);
  });

  it('karplusStrong : période = sampleRate / fréquence, son qui s’amortit, déterministe avec un random injecté', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const out = karplusStrong(441, 44100, 1, { random });
    expect(out).toHaveLength(44100);
    // Énergie du début > énergie de la fin : la corde s'éteint.
    const energy = (from: number, to: number) => out.slice(from, to).reduce((sum, v) => sum + v * v, 0);
    expect(energy(0, 4410)).toBeGreaterThan(energy(39690, 44100) * 10);
    expect(Math.max(...Array.from(out).map(Math.abs))).toBeLessThanOrEqual(1);
    // Récurrence : y[n] = d × (y[n−p] + y[n−p+1]) / 2, avec p = 100.
    expect(out[150]).toBeCloseTo(0.996 * 0.5 * (out[50] + out[51]), 6);
  });
});
