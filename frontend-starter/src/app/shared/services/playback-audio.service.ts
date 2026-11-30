import { Injectable, OnDestroy } from '@angular/core';

export const PLAYBACK_AUDIO_MESSAGES = {
  unsupported:
    "Votre navigateur ne permet pas d'ajouter la musique à la vidéo (Web Audio absent). Essayez une version récente de Chrome, Firefox ou Safari.",
  failed: 'Impossible de préparer la musique pour l’enregistrement.',
} as const;

type AudioContextClass = typeof AudioContext;

/** Constructeur AudioContext du navigateur (préfixé sur d'anciens Safari), ou null. */
function audioContextClass(): AudioContextClass | null {
  const g = globalThis as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

/**
 * Branche la musique d'une balise <audio> sur Web Audio pour l'enregistrer
 * (play-back) tout en la laissant audible :
 *
 *   <audio> ──createMediaElementSource──┬──> haut-parleurs (ctx.destination)
 *                                       └──> MediaStreamDestination ──> piste audio
 *
 * La piste audio obtenue est ajoutée à la vidéo de la caméra dans le flux
 * donné à MediaRecorder. Le micro n'est jamais utilisé.
 *
 * Fourni par le composant (`providers`) : `ngOnDestroy` ferme l'AudioContext
 * en quittant la page.
 */
@Injectable()
export class PlaybackAudioService implements OnDestroy {
  private context?: AudioContext;
  private element?: HTMLMediaElement;
  private track?: MediaStreamTrack;

  /** Message si le navigateur ne fournit pas Web Audio, sinon null. */
  unsupportedReason(): string | null {
    return audioContextClass() ? null : PLAYBACK_AUDIO_MESSAGES.unsupported;
  }

  /**
   * Retourne la piste audio de `element`, en créant le branchement au premier
   * appel. createMediaElementSource ne peut être appelé qu'UNE fois par
   * balise : les appels suivants réutilisent le même branchement.
   */
  connect(element: HTMLMediaElement): MediaStreamTrack {
    if (this.track && this.element === element) return this.track;

    const Ctor = audioContextClass();
    if (!Ctor) throw new Error(PLAYBACK_AUDIO_MESSAGES.unsupported);

    this.context ??= new Ctor();
    const source = this.context.createMediaElementSource(element);
    const destination = this.context.createMediaStreamDestination();
    source.connect(this.context.destination); // reste audible (haut-parleurs ou casque)
    source.connect(destination); // et part dans l'enregistrement

    const [track] = destination.stream.getAudioTracks();
    if (!track) throw new Error(PLAYBACK_AUDIO_MESSAGES.failed);
    this.element = element;
    this.track = track;
    return track;
  }

  /** Les navigateurs créent parfois l'AudioContext « suspendu » : à appeler depuis un clic. */
  async resume(): Promise<void> {
    if (this.context?.state === 'suspended') await this.context.resume();
  }

  /** Ferme l'AudioContext et libère la piste. */
  close(): void {
    this.track?.stop();
    if (this.context && this.context.state !== 'closed') {
      this.context.close().catch((error: unknown) => console.error('[PlaybackAudio] Fermeture impossible', error));
    }
    this.context = undefined;
    this.element = undefined;
    this.track = undefined;
  }

  ngOnDestroy(): void {
    this.close();
  }
}
