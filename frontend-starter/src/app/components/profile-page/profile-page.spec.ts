import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfilePageComponent } from './profile-page';
import { AuthService } from '../../shared/services/auth.service';
import { AvatarService } from '../../shared/services/avatar.service';
import { User } from '../../shared/models/user.model';

describe('ProfilePageComponent', () => {
  const me: User = { id: 'u1', name: 'Julien Dupont', email: 'julien@example.com', createdAt: '2026-11-01T10:00:00.000Z', hasAvatar: false };
  let currentUser: ReturnType<typeof signal<User | null>>;
  let avatars: { avatar: () => ReturnType<typeof signal>; upload: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn>; invalidate: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<ProfilePageComponent>;
  let root: HTMLElement;
  const pick = (file: File) => {
    const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  };

  beforeEach(async () => {
    currentUser = signal<User | null>(me);
    avatars = {
      avatar: () => signal({ status: 'none' }),
      upload: vi.fn(() => of({ id: 'u1', name: 'Julien Dupont', hasAvatar: true })),
      remove: vi.fn(() => of(undefined)),
      invalidate: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: { currentUser, update: vi.fn(() => of(me)), profile: vi.fn(() => of(me)) } },
        { provide: AvatarService, useValue: avatars },
      ],
    });
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:apercu'), revokeObjectURL: vi.fn() });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fixture = TestBed.createComponent(ProfilePageComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });
  afterEach(() => vi.restoreAllMocks());

  it('affiche le vrai nom, MON email, la date d’inscription, les initiales et le formulaire prérempli', () => {
    expect(root.querySelector('.name')?.textContent).toBe('Julien Dupont');
    expect(root.querySelector('.email')?.textContent).toContain('julien@example.com');
    expect(root.querySelector('.since')?.textContent).toContain('Membre depuis le 01/11/2026');
    expect(root.querySelector('app-avatar')?.textContent?.trim()).toBe('JD');
    expect(root.querySelector<HTMLInputElement>('input[formcontrolname="name"]')!.value).toBe('Julien Dupont');
    expect(root.querySelector('.delete-photo')).toBeNull(); // pas de photo : rien à supprimer
  });

  it('choisir une image : aperçu avant envoi, puis envoi → cache invalidé, hasAvatar', async () => {
    pick(new File(['x'], 'moi.png', { type: 'image/png' }));
    await fixture.whenStable();
    expect(root.querySelector('img.preview')?.getAttribute('src')).toBe('blob:apercu');
    expect(avatars.upload).not.toHaveBeenCalled();

    root.querySelector<HTMLButtonElement>('.send-photo')!.click();
    await fixture.whenStable();
    expect(avatars.upload).toHaveBeenCalled();
    expect(avatars.invalidate).toHaveBeenCalledWith('u1');
    expect(currentUser()?.hasAvatar).toBe(true);
    expect(root.querySelector('img.preview')).toBeNull();
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Photo de profil enregistrée.');
  });

  it('format refusé ou image trop grosse : message, pas d’aperçu ; Annuler retire l’aperçu', async () => {
    pick(new File(['x'], 'a.gif', { type: 'image/gif' }));
    await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('JPEG, PNG ou WebP');
    expect(root.querySelector('img.preview')).toBeNull();

    pick(new File(['x'], 'moi.webp', { type: 'image/webp' }));
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('.cancel-photo')!.click();
    await fixture.whenStable();
    expect(root.querySelector('img.preview')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:apercu');
  });

  it('refus du serveur affiché ; suppression de la photo avec confirmation', async () => {
    avatars.upload.mockReturnValue(throwError(() => ({ status: 400, error: { message: "Le contenu du fichier n'est pas une image JPEG, PNG ou WebP" } })));
    pick(new File(['x'], 'faux.png', { type: 'image/png' }));
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('.send-photo')!.click();
    await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("n'est pas une image");

    currentUser.set({ ...me, hasAvatar: true });
    root.querySelector<HTMLButtonElement>('.cancel-photo')!.click();
    await fixture.whenStable();
    root.querySelector<HTMLButtonElement>('.delete-photo')!.click();
    await fixture.whenStable();
    expect(avatars.remove).toHaveBeenCalled();
    expect(currentUser()?.hasAvatar).toBe(false);
  });
});
