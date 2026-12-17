import { describe, expect, test } from 'bun:test';
import { markRelayedResponse, withSecurityHeaders } from './security-headers.ts';
import { isServiceWorkerScriptRequest, serviceWorkerKillSwitch } from './service-worker-kill-switch.ts';

describe('withSecurityHeaders', () => {
  test('adds baseline hardening headers to ordinary responses', () => {
    const res = withSecurityHeaders(new Response('ok'));
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('same-origin');
  });

  test('does not overwrite a header a route already set', () => {
    const res = withSecurityHeaders(new Response('ok', { headers: { 'x-frame-options': 'DENY' } }));
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
  });

  test('relayed site-preview responses get framing only, never nosniff/referrer policy', () => {
    const res = withSecurityHeaders(markRelayedResponse(new Response('<html>')));
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('x-content-type-options')).toBeNull();
    expect(res.headers.get('referrer-policy')).toBeNull();
  });

  test('leaves websocket upgrades and network errors untouched', () => {
    const upgrade = new Response(null, { status: 101 });
    expect(withSecurityHeaders(upgrade)).toBe(upgrade);
    const err = Response.error();
    expect(withSecurityHeaders(err)).toBe(err);
  });

  test('rebuilds around immutable response headers', async () => {
    const frozen = new Response('body', { status: 201 });
    Object.freeze(frozen.headers);
    const res = withSecurityHeaders(frozen);
    expect(res.status).toBe(201);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.text()).toBe('body');
  });
});

describe('service worker kill switch', () => {
  test('only answers Service-Worker: script requests', () => {
    expect(isServiceWorkerScriptRequest(new Request('http://localhost/sw.js', { headers: { 'service-worker': 'script' } }))).toBe(true);
    expect(isServiceWorkerScriptRequest(new Request('http://localhost/sw.js'))).toBe(false);
  });

  test('serves a self-unregistering script with root scope allowed', async () => {
    const res = serviceWorkerKillSwitch();
    expect(res.status).toBe(200);
    expect(res.headers.get('service-worker-allowed')).toBe('/');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.text();
    expect(body).toContain('self.registration.unregister()');
    expect(body).toContain('caches.delete');
  });
});
