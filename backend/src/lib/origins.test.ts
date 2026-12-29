import { describe, expect, it } from 'vitest';
import { isAllowedRequestOrigin } from './origins.js';

describe('isAllowedRequestOrigin', () => {
  const configured = ['http://localhost:3000', 'https://shabankyo.co.uk'];

  it('allows exact configured origins in every environment', () => {
    expect(isAllowedRequestOrigin('http://localhost:3000', configured, 'production')).toBe(true);
    expect(isAllowedRequestOrigin('https://shabankyo.co.uk', configured, 'production')).toBe(true);
  });

  it('allows alternate local ports and *.localhost subdomains outside production', () => {
    expect(isAllowedRequestOrigin('http://localhost:3001', configured, 'development')).toBe(true);
    expect(
      isAllowedRequestOrigin('http://second-kitchen.localhost:3001', configured, 'development'),
    ).toBe(true);
    expect(isAllowedRequestOrigin('http://127.0.0.1:3001', configured, 'development')).toBe(true);
  });

  it('rejects unconfigured localhost ports/subdomains in production and rejects external origins always', () => {
    expect(isAllowedRequestOrigin('http://localhost:3001', configured, 'production')).toBe(false);
    expect(
      isAllowedRequestOrigin('http://second-kitchen.localhost:3001', configured, 'production'),
    ).toBe(false);
    expect(isAllowedRequestOrigin('https://evil.example.com', configured, 'development')).toBe(
      false,
    );
    expect(isAllowedRequestOrigin('https://evil.example.com', configured, 'production')).toBe(
      false,
    );
  });
});
