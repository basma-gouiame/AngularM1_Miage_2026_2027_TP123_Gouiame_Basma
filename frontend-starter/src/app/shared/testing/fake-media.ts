import { vi } from 'vitest';

/**
 * Faux getUserMedia / MediaRecorder pour les tests : jsdom ne fournit aucune
 * de ces API. `installFakeMedia()` les installe avec `vi.stubGlobal` ; penser à
 * appeler `vi.unstubAllGlobals()` dans `afterEach`.
 */
export interface FakeTrack {
  kind: string;
  stop: ReturnType<typeof vi.fn>;
}

export function createFakeStream(): { stream: MediaStream; tracks: FakeTrack[] } {
  const tracks: FakeTrack[] = [
    { kind: 'video', stop: vi.fn() },
    { kind: 'audio', stop: vi.fn() },
  ];
  const stream = {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  } as unknown as MediaStream;
  return { stream, tracks };
}

/** Faux MediaStream : jsdom n'en fournit pas. Conserve simplement les pistes reçues. */
export class FakeMediaStream {
  constructor(readonly tracks: unknown[] = []) {}
  getTracks() {
    return this.tracks;
  }
}

export class FakeMediaRecorder {
  static supported: string[] = [];
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = vi.fn((type: string) => FakeMediaRecorder.supported.includes(type));

  state: 'inactive' | 'recording' = 'inactive';
  readonly mimeType: string;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(
    readonly stream: MediaStream,
    readonly options: MediaRecorderOptions = {},
  ) {
    this.mimeType = options.mimeType ?? 'video/webm';
    FakeMediaRecorder.instances.push(this);
  }

  start(): void {
    this.state = 'recording';
  }

  stop(): void {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['donnees-video'], { type: this.mimeType }) });
    this.onstop?.();
  }
}

export interface FakeMedia {
  getUserMedia: ReturnType<typeof vi.fn>;
  tracks: FakeTrack[];
  createObjectURL: ReturnType<typeof vi.fn>;
  revokeObjectURL: ReturnType<typeof vi.fn>;
}

/** Installe un environnement média complet et fonctionnel (page sécurisée, WebM supporté). */
export function installFakeMedia(supported = ['video/webm;codecs=vp9,opus', 'video/webm']): FakeMedia {
  const { stream, tracks } = createFakeStream();
  const getUserMedia = vi.fn(() => Promise.resolve(stream));
  const createObjectURL = vi.fn(() => 'blob:fake-recording');
  const revokeObjectURL = vi.fn();

  FakeMediaRecorder.supported = supported;
  FakeMediaRecorder.instances = [];
  FakeMediaRecorder.isTypeSupported.mockClear();

  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal('MediaStream', FakeMediaStream);
  vi.stubGlobal('navigator', { userAgent: 'vitest', mediaDevices: { getUserMedia } });
  // On remplace seulement les deux méthodes statiques utilisées, pas tout l'objet URL.
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));

  return { getUserMedia, tracks, createObjectURL, revokeObjectURL };
}
