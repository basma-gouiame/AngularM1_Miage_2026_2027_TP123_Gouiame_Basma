import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, UrlTree } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeStorage } from '../testing/fake-storage';
import { authGuard } from './auth.guard';
import { AuthService } from '../services/auth.service';

describe('authGuard', () => {
  let auth: AuthService;

  const runGuard = () => TestBed.runInInjectionContext(() => authGuard({} as never, {} as never));

  beforeEach(() => {
    vi.stubGlobal('localStorage', createFakeStorage());
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('laisse passer un utilisateur avec un token', () => {
    auth.token.set('mon-jwt');
    expect(runGuard()).toBe(true);
  });

  it('redirige vers /login un utilisateur sans token', () => {
    auth.token.set(null);
    const result = runGuard();
    expect(result instanceof UrlTree).toBe(true);
    expect((result as UrlTree).toString()).toBe('/login');
  });
});