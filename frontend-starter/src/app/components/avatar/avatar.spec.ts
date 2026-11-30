import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { AvatarComponent, initialsOf } from './avatar';
import { AvatarService, AvatarState } from '../../shared/services/avatar.service';

describe('AvatarComponent', () => {
  async function render(state: AvatarState, name = 'Julien Dupont') {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: AvatarService, useValue: { avatar: () => signal(state) } }],
    });
    const fixture = TestBed.createComponent(AvatarComponent);
    fixture.componentRef.setInput('userId', 'u1');
    fixture.componentRef.setInput('name', name);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('initialsOf : deux initiales au plus, « ? » si vide', () => {
    expect(initialsOf('Julien Dupont')).toBe('JD');
    expect(initialsOf('alice')).toBe('A');
    expect(initialsOf('  ')).toBe('?');
  });

  it('photo disponible → <img> ; sinon initiales en repli', async () => {
    expect((await render({ status: 'ready', url: 'blob:photo' })).querySelector('img')?.getAttribute('src')).toBe('blob:photo');
    TestBed.resetTestingModule();
    const root = await render({ status: 'none' });
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent?.trim()).toBe('JD');
  });
});
