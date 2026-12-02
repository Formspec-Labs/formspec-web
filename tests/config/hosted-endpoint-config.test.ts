// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FetchLike } from '../../src/adapters/http/http-client.ts';
import { loadHostedJsonConfig, normalizeHostedEndpoint, resolvePinnedEndpointOverride } from '../../src/config/index.ts';

const appOrigin = 'https://app.example';
const configuredBase = 'https://service.example:8443/deployed';
const invalidEndpoint = 'Invalid endpoint. Use an HTTP(S) base URL or a same-origin path.';
const untrustedOrigin = "Untrusted endpoint origin. Use this site's origin or the origin set in /config.json.";

afterEach(() => vi.unstubAllGlobals());

describe('normalizeHostedEndpoint', () => {
  it.each([undefined, '', ' \t\n '])('treats %j as an unset endpoint', (raw) => {
    expect(normalizeHostedEndpoint(raw, 'endpoint')).toBe('');
  });

  it.each([
    [' http://localhost:8080/api/// ', 'http://localhost:8080/api'],
    ['https://SERVICE.example/', 'https://service.example'],
    ['https://service.example/encoded%3Fpath%23name/', 'https://service.example/encoded%3Fpath%23name'],
  ])('normalizes %s to %s without a browser', (raw, expected) => {
    expect(normalizeHostedEndpoint(raw, 'endpoint')).toBe(expected);
  });

  it('resolves relative paths with the browser origin or an explicit base', () => {
    vi.stubGlobal('window', { location: { origin: appOrigin } });
    expect(normalizeHostedEndpoint('/api///', 'endpoint')).toBe(`${appOrigin}/api`);
    expect(normalizeHostedEndpoint('api/', 'endpoint')).toBe(`${appOrigin}/api`);
    expect(normalizeHostedEndpoint('/api/', 'endpoint', 'http://localhost:8080')).toBe('http://localhost:8080/api');
  });

  it('requires a base for relative endpoints outside a browser', () => {
    expect(() => normalizeHostedEndpoint('/api', 'endpoint')).toThrow(invalidEndpoint);
  });

  it.each([
    'https://[',
    'ftp://service.example/api',
    'javascript:alert(1)',
    'https://guest@service.example/api',
    'https://:secret@service.example/api',
    '/api?key=value',
    '/api#section',
    '/api?',
    '/api#',
  ])('rejects %s', (raw) => {
    expect(() => normalizeHostedEndpoint(raw, 'endpoint', appOrigin)).toThrow(invalidEndpoint);
  });

  it.each([[null], [42], [true], [{}], [[]]])('rejects non-string endpoint %j', (raw) => {
    expect(() => normalizeHostedEndpoint(raw, 'endpoint', appOrigin)).toThrow('Invalid endpoint in workspace settings.');
  });
});

describe('resolvePinnedEndpointOverride', () => {
  it('accepts empty and same-origin overrides with the browser origin', () => {
    vi.stubGlobal('window', { location: { origin: appOrigin } });
    expect(resolvePinnedEndpointOverride('', 'endpoint', configuredBase)).toBe('');
    expect(resolvePinnedEndpointOverride('/other/', 'endpoint', '')).toBe(`${appOrigin}/other`);
    expect(resolvePinnedEndpointOverride(`${appOrigin}:443/other`, 'endpoint', configuredBase)).toBe(`${appOrigin}/other`);
  });

  it('uses the explicit app origin and accepts another path on the configured service origin', () => {
    vi.stubGlobal('window', { location: { origin: 'https://different.example' } });
    expect(resolvePinnedEndpointOverride('/other/', 'endpoint', '/deployed', appOrigin)).toBe(`${appOrigin}/other`);
    expect(resolvePinnedEndpointOverride('//service.example:8443/other/', 'endpoint', configuredBase, appOrigin))
      .toBe('https://service.example:8443/other');
  });

  it.each([
    '//evil.example',
    'https://app.example.evil.example',
    'https://sub.app.example',
    'https://sub.service.example:8443',
    'https://service.example:8444',
    'http://service.example:8443',
  ])('rejects the unpinned origin in %s', (raw) => {
    expect(() => resolvePinnedEndpointOverride(raw, 'endpoint', configuredBase, appOrigin)).toThrow(untrustedOrigin);
  });

  it('requires the service origin to be configured', () => {
    expect(() => resolvePinnedEndpointOverride(configuredBase, 'endpoint', '', appOrigin)).toThrow(untrustedOrigin);
  });
});

describe('loadHostedJsonConfig', () => {
  it('loads the default config without caching', async () => {
    const transport = vi.fn<FetchLike>().mockResolvedValue(Response.json({ endpoint: '/api' }));
    vi.stubGlobal('fetch', transport);

    await expect(loadHostedJsonConfig<{ endpoint: string }>()).resolves.toEqual({ endpoint: '/api' });
    expect(transport).toHaveBeenCalledWith('/config.json', { cache: 'no-store' });
  });

  it('uses an injected transport and custom URL', async () => {
    const fetchImpl = vi.fn<FetchLike>().mockResolvedValue(Response.json({}));
    await expect(loadHostedJsonConfig({ url: '/settings.json', fetchImpl })).resolves.toEqual({});
    expect(fetchImpl).toHaveBeenCalledWith('/settings.json', { cache: 'no-store' });
  });

  it('accepts a missing config when enabled', async () => {
    const fetchImpl = async () => new Response(null, { status: 404 });
    await expect(loadHostedJsonConfig({ fetchImpl, allowMissing: true })).resolves.toEqual({});
  });

  it('requires the config by default', async () => {
    const fetchImpl = async () => new Response(null, { status: 404 });
    await expect(loadHostedJsonConfig({ fetchImpl })).rejects.toThrow('Could not load /config.json (HTTP 404).');
  });

  it('reports other HTTP errors even when missing config is allowed', async () => {
    const fetchImpl = async () => new Response(null, { status: 503 });
    await expect(loadHostedJsonConfig({ fetchImpl, allowMissing: true }))
      .rejects.toThrow('Could not load /config.json (HTTP 503).');
  });

  it('reports network errors with the config URL', async () => {
    const fetchImpl = vi.fn<FetchLike>().mockRejectedValue(new Error('offline'));
    await expect(loadHostedJsonConfig({ url: '/settings.json', fetchImpl })).rejects.toThrow('Could not fetch /settings.json.');
  });

  it('reports invalid JSON', async () => {
    const fetchImpl = async () => new Response('{');
    await expect(loadHostedJsonConfig({ fetchImpl })).rejects.toThrow('/config.json contains invalid JSON.');
  });

  it.each([[null], [[]], ['settings'], [42], [false]])('rejects non-object JSON %j', async (value) => {
    const fetchImpl = async () => Response.json(value);
    await expect(loadHostedJsonConfig({ fetchImpl })).rejects.toThrow('/config.json must contain a JSON object.');
  });
});
