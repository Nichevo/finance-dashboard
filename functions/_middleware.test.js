import { describe, expect, it } from 'vitest';
import { redirectTarget } from './_middleware.js';

describe('pages.dev redirect', () => {
  const canon = 'dashboard.example.com';
  it('redirects the production pages.dev address, keeping the path', () =>
    expect(redirectTarget('https://my-app-abc.pages.dev/x?y=1', canon)).toBe('https://dashboard.example.com/x?y=1'));
  it('leaves preview builds alone', () =>
    expect(redirectTarget('https://1a2b3c.my-app-abc.pages.dev/', canon)).toBeNull());
  it('leaves the custom domain alone', () =>
    expect(redirectTarget('https://dashboard.example.com/', canon)).toBeNull());
  it('does nothing when the variable is not set', () =>
    expect(redirectTarget('https://my-app-abc.pages.dev/', '')).toBeNull());
});
