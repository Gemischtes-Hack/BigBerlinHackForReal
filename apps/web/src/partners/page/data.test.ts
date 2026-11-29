import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PARTNER_NAMES } from '../client.ts';
import { AIKIDO, PARTNER_CARDS } from './data.ts';

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const publicDir = resolve(import.meta.dirname, '../../../public');

describe('partner page data', () => {
  it('has a card for every partner the API checks', () => {
    expect(PARTNER_CARDS.map((card) => card.status).sort()).toEqual(PARTNER_NAMES.map((p) => p.id).sort());
  });

  it('links only code paths that exist on this branch', () => {
    // SECURITY.md at the root lands with the security PR; the deploy copy exists already.
    const paths = [...PARTNER_CARDS, AIKIDO].flatMap((card) => card.code).filter((path) => path !== 'SECURITY.md');
    expect(paths.filter((path) => !existsSync(resolve(repoRoot, path)))).toEqual([]);
  });

  it('has a thumbnail for every card that names one', () => {
    const missing = PARTNER_CARDS.filter((card) => card.shot && !existsSync(resolve(publicDir, 'partners', `${card.key}.webp`)));
    expect(missing.map((card) => card.key)).toEqual([]);
  });
});
