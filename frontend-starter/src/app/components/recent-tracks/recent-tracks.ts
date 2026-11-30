import { Component, computed, input, output } from '@angular/core';
import { Track } from '../../shared/models/track.model';
import { formatDate } from '../../shared/utils/format-date';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../icon/icon';

/** Pochette en dégradé rouge-rose, stable pour une piste donnée (déduite de son id). */
export function coverGradient(id: string): string {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const hue = 330 + (hash % 40); // 330° à 369° : du magenta au rouge
  const angle = hash % 360;
  return `linear-gradient(${angle}deg, hsl(${hue % 360} 85% 52%), hsl(${(hue + 25) % 360} 80% 30%))`;
}

/** Nombre maximal de cartes affichées dans le bandeau. */
export const RECENT_MAX_CARDS = 8;

/**
 * Bandeau « Récemment ajoutés ». Composant d'affichage : il ne charge rien
 * lui-même, la page lui fournit les pistes et gère la lecture (sortie `play`).
 */
@Component({
  selector: 'app-recent-tracks',
  imports: [RouterLink, IconComponent],
  templateUrl: './recent-tracks.html',
  styleUrl: './recent-tracks.css',
})
export class RecentTracksComponent {
  readonly tracks = input.required<Track[]>();
  readonly loading = input(false);
  readonly error = input('');
  /** Identifiant de l'utilisateur connecté, pour afficher « vous » sur ses pistes. */
  readonly currentUserId = input<string | null>(null);
  /** Piste en cours de lecture, mise en évidence. */
  readonly playingId = input<string | null>(null);

  readonly play = output<Track>();

  readonly visible = computed(() => this.tracks().slice(0, RECENT_MAX_CARDS));

  readonly formatDate = formatDate;
  readonly cover = coverGradient;

  /** Piste privée d'autrui : si elle est dans le bandeau, c'est qu'elle m'est partagée. */
  sharedWithMe(track: Track): boolean {
    const me = this.currentUserId();
    return !!me && track.ownerId !== me && track.visibility !== 'public';
  }

  author(track: Track): string {
    return track.ownerId === this.currentUserId() ? 'vous' : (track.ownerName ?? 'un autre utilisateur');
  }
}
