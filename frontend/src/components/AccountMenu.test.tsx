import { describe, expect, it } from 'vitest';

import { initialOf } from './AccountMenu.tsx';

describe('initialOf', () => {
  it.each([
    ['danilo@admin.com', 'D'],
    ['giulia@admin.com', 'G'],
    ['  ana@x.com', 'A'],
    ['Zeta@x.com', 'Z'],
  ])('usa a primeira letra de %s em maiúscula', (email, expected) => {
    expect(initialOf(email)).toBe(expected);
  });

  it('degrada para ? em e-mail vazio em vez de renderizar nada', () => {
    expect(initialOf('   ')).toBe('?');
    expect(initialOf('')).toBe('?');
  });
});
