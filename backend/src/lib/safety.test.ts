import { describe, expect, it } from 'vitest';
import { assertSafeToSeed } from './safety.js';

describe('assertSafeToSeed', () => {
  it('allows local non-production databases', () => {
    expect(() =>
      assertSafeToSeed('postgresql://postgres:pass@localhost:5432/restaurant_shabankyo'),
    ).not.toThrow();
    expect(() =>
      assertSafeToSeed('postgresql://postgres:pass@127.0.0.1:5432/restaurant_control'),
    ).not.toThrow();
  });

  it('blocks remote or production-named databases unless forced', () => {
    expect(() =>
      assertSafeToSeed('postgresql://user:pass@db.example.com:5432/restaurant_shabankyo'),
    ).toThrow(/non-local/);

    expect(() =>
      assertSafeToSeed('postgresql://user:pass@localhost:5432/shabankyo_prod'),
    ).toThrow(/production-named/);

    expect(() =>
      assertSafeToSeed('postgresql://user:pass@db.example.com:5432/shabankyo_prod', true),
    ).not.toThrow();
  });
});
