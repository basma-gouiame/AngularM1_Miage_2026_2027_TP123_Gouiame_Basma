/*
 * Encodage WAV (PCM 16 bits) pur, sans dépendance. Sert à convertir
 * l'enregistrement du Studio (WebM/MP4 produit par MediaRecorder) dans un
 * format accepté par le backend (MP3, WAV, OGG, M4A).
 */

/** Moyenne des canaux → un seul canal (mono : fichier deux fois plus léger). */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const length = Math.min(...channels.map((c) => c.length));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (const channel of channels) sum += channel[i];
    out[i] = sum / channels.length;
  }
  return out;
}

/** Fichier WAV PCM 16 bits mono. Les échantillons hors [-1, 1] sont écrêtés. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) =>
    [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));

  text(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // taille du bloc fmt
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true); // octets par seconde
  view.setUint16(32, bytesPerSample, true); // alignement
  view.setUint16(34, 16, true); // bits par échantillon
  text(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

/**
 * Corde pincée synthétisée (Karplus-Strong) : un bruit initial de la longueur
 * d'une période, puis chaque échantillon = moyenne amortie de deux
 * échantillons d'une période plus tôt. `random` est injectable pour les tests.
 */
export function karplusStrong(
  frequency: number,
  sampleRate: number,
  durationSec: number,
  { damping = 0.996, random = Math.random }: { damping?: number; random?: () => number } = {},
): Float32Array {
  const period = Math.max(2, Math.round(sampleRate / frequency));
  const out = new Float32Array(Math.max(period, Math.round(sampleRate * durationSec)));
  for (let i = 0; i < period; i += 1) out[i] = random() * 2 - 1;
  for (let i = period; i < out.length; i += 1) {
    out[i] = damping * 0.5 * (out[i - period] + out[i - period + 1]);
  }
  return out;
}
