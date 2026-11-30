import { vi } from 'vitest';

/*
 * Faux Web Audio pour les tests du Studio : jsdom ne fournit pas AudioContext.
 * Chaque nœud créé est mémorisé (`ctx.nodes`) pour vérifier ce qui a été joué.
 * `installFakeStudioAudio()` l'installe avec vi.stubGlobal (penser à
 * vi.unstubAllGlobals() dans afterEach).
 */

export class FakeParam {
  value = 0;
  readonly setValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  readonly linearRampToValueAtTime = vi.fn();
  readonly exponentialRampToValueAtTime = vi.fn();
}

export class FakeNode {
  readonly connections: unknown[] = [];
  readonly connect = vi.fn((target: unknown) => {
    this.connections.push(target);
    return target;
  });
  readonly start = vi.fn();
  readonly stop = vi.fn();
  type = '';
  buffer: unknown = null;
  readonly gain = new FakeParam();
  readonly frequency = new FakeParam();
  constructor(readonly kind: string) {}
}

export class FakeAudioBuffer {
  private readonly data: Float32Array[];
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  getChannelData(i: number) {
    return this.data[i];
  }
}

export class FakeStudioAudioContext {
  static instances: FakeStudioAudioContext[] = [];
  /** Ce que renverra decodeAudioData (ou une erreur si `decodeError`). */
  static decoded = new FakeAudioBuffer(2, 4800, 48000);
  static decodeError: unknown = null;

  state: 'suspended' | 'running' | 'closed' = 'suspended';
  currentTime = 0;
  readonly sampleRate = 48000;
  readonly destination = new FakeNode('destination');
  readonly nodes: FakeNode[] = [];
  readonly streamDestination = Object.assign(new FakeNode('mediaStreamDestination'), {
    stream: { id: 'flux-studio', getTracks: () => [] },
  });

  readonly createGain = vi.fn(() => this.track(new FakeNode('gain')));
  readonly createOscillator = vi.fn(() => this.track(new FakeNode('oscillator')));
  readonly createBiquadFilter = vi.fn(() => this.track(new FakeNode('filter')));
  readonly createBufferSource = vi.fn(() => this.track(new FakeNode('bufferSource')));
  readonly createBuffer = vi.fn((channels: number, length: number, rate: number) => new FakeAudioBuffer(channels, length, rate));
  readonly createMediaStreamDestination = vi.fn(() => this.streamDestination);
  readonly decodeAudioData = vi.fn(async () => {
    if (FakeStudioAudioContext.decodeError) throw FakeStudioAudioContext.decodeError;
    return FakeStudioAudioContext.decoded;
  });
  readonly resume = vi.fn(async () => {
    this.state = 'running';
  });
  readonly close = vi.fn(async () => {
    this.state = 'closed';
  });

  constructor() {
    FakeStudioAudioContext.instances.push(this);
  }

  private track(node: FakeNode) {
    this.nodes.push(node);
    return node;
  }

  /** Oscillateurs créés, avec leur première fréquence. */
  oscillators() {
    return this.nodes.filter((n) => n.kind === 'oscillator');
  }
}

export function installFakeStudioAudio(): void {
  FakeStudioAudioContext.instances = [];
  FakeStudioAudioContext.decoded = new FakeAudioBuffer(2, 4800, 48000);
  FakeStudioAudioContext.decodeError = null;
  vi.stubGlobal('AudioContext', FakeStudioAudioContext);
}
