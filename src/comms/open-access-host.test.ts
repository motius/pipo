import { describe, expect, test } from 'bun:test';
import { isOpenAccessHostAllowed } from './open-access-host.ts';

describe('isOpenAccessHostAllowed', () => {
  test('accepts localhost names and IP literals on any port', () => {
    for (const host of [
      'localhost', 'localhost:1846', 'app.localhost:1846', 'LOCALHOST.',
      '127.0.0.1:1846', '192.168.1.4', '[::1]:1846', '[fe80::1]',
    ]) {
      expect(isOpenAccessHostAllowed(host)).toBe(true);
    }
  });

  test('rejects DNS names that can be rebound, including LAN hostnames', () => {
    for (const host of [
      'evil.example', 'evil.example:1846', 'mybox.local', 'mybox', 'localhost.evil.example',
      '127.0.0.1.evil.example', '', '   ',
    ]) {
      expect(isOpenAccessHostAllowed(host)).toBe(false);
    }
  });

  test('accepts the host of the configured external origin', () => {
    const opts = { corsOrigin: 'https://pipo.example.com' };
    expect(isOpenAccessHostAllowed('pipo.example.com', opts)).toBe(true);
    expect(isOpenAccessHostAllowed('pipo.example.com:8443', opts)).toBe(true);
    expect(isOpenAccessHostAllowed('other.example.com', opts)).toBe(false);
    expect(isOpenAccessHostAllowed('pipo.example.com', { corsOrigin: 'not a url' })).toBe(false);
    expect(isOpenAccessHostAllowed(null, opts)).toBe(false);
  });
});
