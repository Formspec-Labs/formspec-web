import type {
  FormStatusObservation,
  MatchedFilingObservation,
  StatusReader,
} from '@formspec-org/surface';
import type { DecidedDisposition } from '@formspec-org/types';
import { isRecord } from '../../shared/is-record.ts';
import { parseScopeKey, type ScopeKey } from '../../shared/scope-key.ts';
import { HttpClient, type FetchLike } from './http-client.ts';

type CanonicalDispositionState = DecidedDisposition['review'];

export interface WosReviewDispositionStatusReaderConfig {
  readonly baseReadSummaries: StatusReader;
  readonly wosBaseUrl: string;
  readonly scopeKey?: ScopeKey;
  readonly scopeKeys?: Readonly<Record<string, ScopeKey>>;
  readonly defaultScopeKey?: ScopeKey;
  readonly accessToken?:
    | string
    | ((scope?: string) => Promise<string | undefined> | string | undefined);
  readonly fetchImpl?: FetchLike;
  readonly includeComments?: boolean;
}

function parseCanonicalDispositionState(
  value: unknown,
): CanonicalDispositionState | undefined {
  switch (value) {
    case 'returned':
    case 'accepted':
    case 'accepted-with-comments':
    case 'best-and-final':
    case 'closed-without-acceptance':
    case 'reopened':
      return value;
    default:
      return undefined;
  }
}

function resolveWosScopeKey(
  previewScope: string | undefined,
  explicitScopeKey: ScopeKey | undefined,
  scopeKeys: Readonly<Record<string, ScopeKey>> | undefined,
  defaultScopeKey: ScopeKey | undefined,
): ScopeKey | undefined {
  if (previewScope !== undefined) {
    if (scopeKeys && Object.hasOwn(scopeKeys, previewScope)) {
      return parseScopeKey(scopeKeys[previewScope]);
    }
    if (/^[0-9a-f]{64}$/.test(previewScope)) {
      return parseScopeKey(previewScope);
    }
    if (scopeKeys && Object.keys(scopeKeys).length > 0) {
      return undefined;
    }
  }
  return explicitScopeKey ?? defaultScopeKey;
}

function extractCommentBodies(rawComments: unknown): readonly string[] {
  if (!Array.isArray(rawComments)) return [];
  const comments: string[] = [];
  for (const entry of rawComments) {
    if (isRecord(entry) && typeof entry.body === 'string') {
      const trimmed = entry.body.trim();
      if (trimmed.length > 0) {
        comments.push(trimmed);
      }
    }
  }
  return comments;
}

/**
 * Wraps a `StatusReader` to enrich filed `FormStatusObservation` items with
 * byte-hash-verified review dispositions from `POST /api/v1/review-dispositions/query`.
 * Fails closed (`review: 'unavailable'`, empty comments) if WOS refuses or returns
 * malformed data so stale/unverified statuses are never presented.
 */
export function createWosReviewDispositionStatusReader(
  config: WosReviewDispositionStatusReaderConfig,
): StatusReader {
  const wosBaseUrl = config.wosBaseUrl.trim().replace(/\/+$/, '');
  if (!wosBaseUrl) {
    return config.baseReadSummaries;
  }
  const includeComments = config.includeComments ?? true;

  return async (queries, ctx) => {
    const base = await config.baseReadSummaries(queries, ctx);
    if (base.size === 0) {
      return base;
    }

    const filingKeys = new Map<string, { responseId: string; responseHash: string }>();
    for (const obs of base.values()) {
      if (obs.subjectMatch === 'none' || obs.subjectMatch === 'ambiguous') continue;
      const filing = obs.filing;
      if (filing.status === 'filed' && filing.receiptRef && filing.responseHash) {
        const pairKey = `${filing.receiptRef}\0${filing.responseHash}`;
        if (!filingKeys.has(pairKey)) {
          filingKeys.set(pairKey, {
            responseId: filing.receiptRef,
            responseHash: filing.responseHash,
          });
        }
      }
    }
    if (filingKeys.size === 0) {
      return base;
    }

    const byPair = new Map<
      string,
      { readonly state: CanonicalDispositionState; readonly comments: readonly string[] }
    >();
    let queryFailed = false;

    try {
      const scopeKey = resolveWosScopeKey(
        ctx.previewScope,
        config.scopeKey,
        config.scopeKeys,
        config.defaultScopeKey,
      );
      const tokenInput = config.accessToken;
      const client = new HttpClient({
        baseUrl: wosBaseUrl,
        ...(scopeKey !== undefined ? { scopeKey } : {}),
        ...(tokenInput !== undefined
          ? {
              accessToken:
                typeof tokenInput === 'function'
                  ? () => tokenInput(ctx.previewScope)
                  : tokenInput,
            }
          : {}),
        ...(config.fetchImpl ? { fetchImpl: config.fetchImpl } : {}),
      });

      const batches = Array.from(filingKeys.values());
      for (let offset = 0; offset < batches.length; offset += 200) {
        const payload = await client.postJson<unknown>(
          '/api/v1/review-dispositions/query',
          {
            filings: batches.slice(offset, offset + 200),
            includeComments,
          },
          {
            signal: ctx.signal,
            requireJson: true,
            successStatuses: [200],
          },
        );
        if (!isRecord(payload) || !Array.isArray(payload.items)) {
          queryFailed = true;
          break;
        }
        for (const item of payload.items) {
          if (!isRecord(item)) continue;
          if (typeof item.responseId !== 'string' || typeof item.responseHash !== 'string') {
            continue;
          }
          const pairKey = `${item.responseId}\0${item.responseHash}`;
          if (!filingKeys.has(pairKey)) continue;
          const state = parseCanonicalDispositionState(item.state);
          if (item.mappingStatus === 'mapped' && state !== undefined) {
            byPair.set(pairKey, {
              state,
              comments: extractCommentBodies(item.comments),
            });
          }
        }
      }
    } catch {
      queryFailed = true;
    }

    const enriched = new Map<string, FormStatusObservation>(base);
    for (const [key, obs] of base.entries()) {
      if (obs.subjectMatch === 'none' || obs.subjectMatch === 'ambiguous') continue;
      const filing = obs.filing;
      if (filing.status !== 'filed' || !filing.receiptRef || !filing.responseHash) continue;
      const pairKey = `${filing.receiptRef}\0${filing.responseHash}`;
      const match = byPair.get(pairKey);
      if (!match && !queryFailed) continue;
      const nextFiling: MatchedFilingObservation = match
        ? { ...filing, status: match.state, review: 'available', comments: match.comments }
        : { ...filing, review: 'unavailable', comments: [] };
      enriched.set(
        key,
        obs.subjectMatch === 'matched'
          ? {
              draft: obs.draft,
              filing: nextFiling,
              subject: obs.subject,
              subjectMatch: 'matched',
            }
          : { draft: obs.draft, filing: nextFiling },
      );
    }
    return enriched;
  };
}
