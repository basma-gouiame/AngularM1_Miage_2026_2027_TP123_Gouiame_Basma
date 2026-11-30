import { Component, computed, inject, input } from '@angular/core';
import { AvatarService } from '../../shared/services/avatar.service';

/** Initiales d'un nom : « Julien Dupont » → « JD », « alice » → « A ». */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';
}

/** Photo de profil ronde, ou initiales si l'utilisateur n'en a pas. */
@Component({
  selector: 'app-avatar',
  template: `
    @if (url(); as src) {
      <img [src]="src" alt="" />
    } @else {
      <span aria-hidden="true">{{ initials() }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-grid;
      flex-shrink: 0;
      place-items: center;
      width: var(--avatar-size, 2.8rem);
      height: var(--avatar-size, 2.8rem);
      overflow: hidden;
      color: var(--text);
      font-size: calc(var(--avatar-size, 2.8rem) * 0.36);
      font-weight: 700;
      background: var(--surface-3);
      border: 1px solid var(--border-strong);
      border-radius: 50%;
    }
    img { width: 100%; height: 100%; object-fit: cover; }
  `,
})
export class AvatarComponent {
  private readonly avatars = inject(AvatarService);
  readonly userId = input.required<string>();
  readonly name = input('');
  readonly initials = computed(() => initialsOf(this.name()));
  readonly url = computed(() => {
    const state = this.avatars.avatar(this.userId())();
    return state.status === 'ready' ? state.url : null;
  });
}
