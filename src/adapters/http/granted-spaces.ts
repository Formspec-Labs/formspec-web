import { parseJsonExact } from '@formspec-org/integrity-canonical';
import type {
  GrantedSpace,
  GrantedSpacesPort,
  GrantedSpacesReadResult,
} from '../../ports/granted-spaces.ts';
import { isRecord } from '../../shared/is-record.ts';
import { defaultFetch, type AccessTokenProvider, type FetchLike } from './http-client.ts';

export interface HttpGrantedSpacesAdapterConfig {
  readonly baseUrl: string;
  readonly accessToken?: string | AccessTokenProvider;
  readonly fetchImpl?: FetchLike;
}

function isTrimmedNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === value.trim();
}

function parseGrantedSpace(value: unknown): GrantedSpace | undefined {
  if (!isRecord(value)) return undefined;
  if (
    !isTrimmedNonEmpty(value.scopeId) ||
    !isTrimmedNonEmpty(value.tenant) ||
    !isTrimmedNonEmpty(value.workspace) ||
    !isTrimmedNonEmpty(value.label)
  ) {
    return undefined;
  }
  if (value.environment !== undefined && !isTrimmedNonEmpty(value.environment)) {
    return undefined;
  }
  return Object.freeze({
    scopeId: value.scopeId,
    tenant: value.tenant,
    workspace: value.workspace,
    ...(value.environment !== undefined ? { environment: value.environment } : {}),
    label: value.label,
  });
}

function parseGrantedSpacesResponse(value: unknown): readonly GrantedSpace[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.spaces)) return undefined;
  const seen = new Set<string>();
  const spaces: GrantedSpace[] = [];
  for (const item of value.spaces) {
    const parsed = parseGrantedSpace(item);
    if (!parsed || seen.has(parsed.scopeId)) return undefined;
    seen.add(parsed.scopeId);
    spaces.push(parsed);
  }
  return Object.freeze(spaces);
}

/**
 * HTTP `GrantedSpacesPort` adapter calling `GET /spaces` for principal-scoped
 * multi-space enumeration.
 */
export class HttpGrantedSpacesAdapter implements GrantedSpacesPort {
  private readonly baseUrl: string;
  private readonly accessToken?: string | AccessTokenProvider;
  private readonly fetchImpl: FetchLike;

  constructor(config: HttpGrantedSpacesAdapterConfig) {
    if (!config.baseUrl.trim()) {
      throw new Error('HttpGrantedSpacesAdapter baseUrl is required');
    }
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.accessToken = config.accessToken;
    this.fetchImpl = config.fetchImpl ?? defaultFetch();
  }

  async listSpaces(signal?: AbortSignal): Promise<GrantedSpacesReadResult> {
    try {
      signal?.throwIfAborted();
      const headers = new Headers();
      headers.set('accept', 'application/json');
      const token =
        typeof this.accessToken === 'function' ? await this.accessToken() : this.accessToken;
      signal?.throwIfAborted();
      if (token) {
        headers.set('authorization', `Bearer ${token}`);
      }
      const response = await this.fetchImpl(`${this.baseUrl}/spaces`, {
        method: 'GET',
        redirect: 'error',
        headers,
        signal,
      });
      if (response.status === 401 || response.status === 403) {
        void response.body?.cancel?.().catch(() => {});
        return { status: 'denied' };
      }
      if (response.status !== 200) {
        void response.body?.cancel?.().catch(() => {});
        return { status: 'unavailable' };
      }
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (!contentType.includes('json')) {
        void response.body?.cancel?.().catch(() => {});
        return { status: 'unavailable' };
      }
      let rawText = '';
      try {
        signal?.throwIfAborted();
        rawText = await response.text();
        signal?.throwIfAborted();
      } catch (error) {
        void response.body?.cancel?.().catch(() => {});
        throw error;
      }
      if (!rawText) return { status: 'unavailable' };
      const parsed = parseJsonExact(rawText);
      const spaces = parseGrantedSpacesResponse(parsed);
      if (!spaces) return { status: 'unavailable' };
      return { status: 'loaded', spaces };
    } catch {
      return { status: 'unavailable' };
    }
  }
}

export function createHttpGrantedSpacesAdapter(
  config: HttpGrantedSpacesAdapterConfig,
): HttpGrantedSpacesAdapter {
  return new HttpGrantedSpacesAdapter(config);
}
