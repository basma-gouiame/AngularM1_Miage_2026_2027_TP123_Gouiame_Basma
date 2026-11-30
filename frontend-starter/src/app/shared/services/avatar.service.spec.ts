import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVATAR_MAX_BYTES, avatarFileError, AvatarService } from './avatar.service';

describe('AvatarService', () => {
  let service: AvatarService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AvatarService);
    http = TestBed.inject(HttpTestingController);
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() });
  });
  afterEach(() => http.verify());

  it('charge la photo en Blob (le JWT passe par HttpClient) et met en cache : une seule requête', () => {
    const a = service.avatar('u1');
    const b = service.avatar('u1');
    expect(a).toBe(b);
    expect(a()).toEqual({ status: 'loading' });
    const req = http.expectOne('/api/users/u1/avatar');
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['png']));
    expect(a()).toEqual({ status: 'ready', url: 'blob:photo' });
  });

  it('404 mémorisé comme « pas de photo » : pas de nouvelle requête', () => {
    const state = service.avatar('u2');
    http.expectOne('/api/users/u2/avatar').flush(null, { status: 404, statusText: 'Not Found' });
    expect(state()).toEqual({ status: 'none' });
    service.avatar('u2');
    http.expectNone('/api/users/u2/avatar');
  });

  it('invalidate() libère l’ObjectURL et force un rechargement ; clear() vide tout', () => {
    service.avatar('u1');
    http.expectOne('/api/users/u1/avatar').flush(new Blob(['x']));
    service.invalidate('u1');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo');
    service.avatar('u1');
    http.expectOne('/api/users/u1/avatar').flush(new Blob(['x']));
    service.clear();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });

  it('upload() : PUT multipart champ « avatar » ; remove() : DELETE', () => {
    const file = new File(['x'], 'moi.png', { type: 'image/png' });
    service.upload('u1', file).subscribe();
    const put = http.expectOne('/api/users/me/avatar');
    expect(put.request.method).toBe('PUT');
    expect((put.request.body as FormData).get('avatar')).toBeInstanceOf(File);
    put.flush({ id: 'u1', name: 'A', hasAvatar: true });
    service.remove().subscribe();
    const del = http.expectOne('/api/users/me/avatar');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
  });

  it('avatarFileError : JPEG/PNG/WebP de 2 Mo au plus', () => {
    expect(avatarFileError(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull();
    expect(avatarFileError(new File(['x'], 'a.gif', { type: 'image/gif' }))).toContain('JPEG, PNG ou WebP');
    const big = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: AVATAR_MAX_BYTES + 1 });
    expect(avatarFileError(big)).toBe('Image trop volumineuse (2 Mo au plus).');
  });
});
