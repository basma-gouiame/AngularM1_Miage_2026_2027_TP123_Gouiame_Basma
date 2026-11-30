import { inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';

/** Espace réellement occupé (GET /api/users/me/usage). */
export interface StorageUsage {
  usedBytes: number;
  tracksBytes: number;
  performancesBytes: number;
  /** Seul quota réel de l'application : celui des enregistrements. */
  performancesQuotaBytes: number;
}

@Injectable({ providedIn: 'root' })
export class UsageService {
  private readonly http = inject(HttpClient);
  readonly usage = signal<StorageUsage | null>(null);

  refresh(): void {
    this.http.get<StorageUsage>('/api/users/me/usage').subscribe({
      next: (usage) => this.usage.set(usage),
      error: (error: unknown) => {
        console.error('[Usage] Espace utilisé indisponible', error);
        this.usage.set(null); // la jauge est masquée plutôt qu'affichée fausse
      },
    });
  }

  clear(): void {
    this.usage.set(null);
  }
}
