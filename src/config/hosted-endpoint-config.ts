import { defaultFetch, type FetchLike } from '../adapters/http/http-client.ts';

export function normalizeHostedEndpoint(raw: unknown, name: string, baseOrigin?: string): string {
  if (raw === undefined || raw === '') return '';
  if (typeof raw !== 'string') throw new Error(`Invalid ${name} in workspace settings.`);
  if (!raw.trim()) return '';

  const invalid = () => new Error(`Invalid ${name}. Use an HTTP(S) base URL or a same-origin path.`);
  let url: URL;
  try {
    url = new URL(raw.trim(), baseOrigin ?? (typeof window !== 'undefined' ? window.location.origin : undefined));
  } catch {
    throw invalid();
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password
    || url.search || url.hash || raw.includes('?') || raw.includes('#')) {
    throw invalid();
  }
  return url.href.replace(/\/+$/, '');
}

export function resolvePinnedEndpointOverride(
  override: string, name: string, configuredBase: string, appOrigin?: string,
): string {
  const resolvedAppOrigin = appOrigin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);
  const url = normalizeHostedEndpoint(override, name, resolvedAppOrigin);
  if (url) {
    const origin = new URL(url).origin;
    const configuredOrigin = configuredBase ? new URL(configuredBase, resolvedAppOrigin).origin : undefined;
    if (origin !== resolvedAppOrigin && (!configuredOrigin || origin !== configuredOrigin)) {
      throw new Error(`Untrusted ${name} origin. Use this site's origin or the origin set in /config.json.`);
    }
  }
  return url;
}

export interface LoadHostedJsonConfigOptions {
  url?: string;
  fetchImpl?: FetchLike;
  allowMissing?: boolean;
}

export async function loadHostedJsonConfig<T extends Record<string, unknown>>(
  options?: LoadHostedJsonConfigOptions,
): Promise<Partial<T>> {
  const url = options?.url ?? '/config.json';
  const transport = options?.fetchImpl ?? defaultFetch();
  let res: Response;
  try {
    res = await transport(url, { cache: 'no-store' });
  } catch {
    throw new Error(`Could not fetch ${url}.`);
  }
  if (!res.ok) {
    if (res.status === 404 && options?.allowMissing === true) return {};
    throw new Error(`Could not load ${url} (HTTP ${res.status}).`);
  }

  let value: unknown;
  try {
    value = await res.json();
  } catch {
    throw new Error(`${url} contains invalid JSON.`);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${url} must contain a JSON object.`);
  }
  return value as Partial<T>;
}
