import { vi } from 'vitest';

/**
 * Faux AudioContext pour les tests : jsdom ne fournit pas Web Audio.
 * `installFakeAudioContext()` l'installe avec `vi.stubGlobal` ; penser à
 * `vi.unstubAllGlobals()` dans `afterEach`.
 */
export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];

  state: 'suspended' | 'running' | 'closed' = 'suspended';
  readonly destination = { name: 'haut-parleurs' };
  readonly track = { kind: 'audio', id: 'piste-musique', stop: vi.fn() };
  readonly sourceConnections: unknown[] = [];
  readonly createMediaElementSource = vi.fn((element: HTMLMediaElement) => ({
    element,
    connect: (node: unknown) => this.sourceConnections.push(node),
  }));
  readonly streamDestination = { stream: { getAudioTracks: () => [this.track] } };
  readonly createMediaStreamDestination = vi.fn(() => this.streamDestination);
  readonly resume = vi.fn(async () => {
    this.state = 'running';
  });
  readonly close = vi.fn(async () => {
    this.state = 'closed';
  });

  constructor() {
    FakeAudioContext.instances.push(this);
  }
}

export function installFakeAudioContext(): void {
  FakeAudioContext.instances = [];
  vi.stubGlobal('AudioContext', FakeAudioContext);
}
