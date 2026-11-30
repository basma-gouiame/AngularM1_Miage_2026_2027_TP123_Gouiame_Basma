import { describe, expect, it } from 'vitest';
import { routes } from './routes';
import { authGuard } from './shared/guards/auth.guard';

describe('routes', () => {
  it('/studio reste protégée par authGuard', () => {
    const studio = routes.find((route) => route.path === 'studio');
    expect(studio).toBeDefined();
    expect(studio?.canActivate).toContain(authGuard);
  });
});
