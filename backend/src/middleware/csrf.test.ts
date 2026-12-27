import { describe, expect, it } from 'vitest';
import { assertSameOriginCsrf } from './csrf.js';

describe('assertSameOriginCsrf', () => {
  const allowed = ['http://localhost:3000', 'https://shabankyo.co.uk'];

  it('allows safe GET requests and unauthenticated mutations', () => {
    expect(() =>
      assertSameOriginCsrf(
        {
          method: 'GET',
          url: '/api/v1/orders',
          headers: { origin: 'https://evil.example' },
          cookies: { sbk_session: 'jwt' },
        },
        allowed,
      ),
    ).not.toThrow();

    expect(() =>
      assertSameOriginCsrf(
        {
          method: 'POST',
          url: '/api/v1/reservations',
          headers: { origin: 'https://evil.example' },
          cookies: {},
        },
        allowed,
      ),
    ).not.toThrow();
  });

  it('allows same-origin mutations with session cookie and rejects cross-origin ones', () => {
    expect(() =>
      assertSameOriginCsrf(
        {
          method: 'POST',
          url: '/api/v1/pos/orders',
          headers: { origin: 'http://localhost:3000' },
          cookies: { sbk_session: 'jwt' },
        },
        allowed,
      ),
    ).not.toThrow();

    expect(() =>
      assertSameOriginCsrf(
        {
          method: 'DELETE',
          url: '/api/v1/admin/promos/1',
          headers: { origin: 'https://attacker.example' },
          cookies: { sbk_session: 'jwt' },
        },
        allowed,
      ),
    ).toThrow(/Cross-origin mutation rejected/);
  });

  it('protects platform admin cookie mutations against cross-origin CSRF', () => {
    expect(() =>
      assertSameOriginCsrf(
        {
          method: 'PATCH',
          url: '/api/v1/platform/tenants/t1',
          headers: { origin: 'https://shabankyo.co.uk' },
          cookies: { shabankyo_platform: 'jwt' },
        },
        allowed,
      ),
    ).not.toThrow();

    expect(() =>
      assertSameOriginCsrf(
        {
          method: 'PATCH',
          url: '/api/v1/platform/tenants/t1',
          headers: { origin: 'https://evil.example' },
          cookies: { shabankyo_platform: 'jwt' },
        },
        allowed,
      ),
    ).toThrow(/Cross-origin mutation rejected/);
  });

  it('exempts webhook endpoints from cookie CSRF checks', () => {
    expect(() =>
      assertSameOriginCsrf(
        {
          method: 'POST',
          url: '/api/v1/webhooks/stripe',
          headers: { origin: 'https://stripe.com' },
          cookies: { sbk_session: 'jwt' },
        },
        allowed,
      ),
    ).not.toThrow();
  });
});
