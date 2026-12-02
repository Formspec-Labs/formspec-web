import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { initFormspecEngine, responseSubjectId } from '@formspec-org/engine';
import { parseJsonExact } from '@formspec-org/integrity-canonical';
import { canonicalDraftProgress, type DraftKey } from '@formspec-org/surface';
import {
  checkMintedDraftStart,
  draftPortConformance,
  type DraftPortFixture,
} from '@formspec-org/surface/draft-port-conformance';
import type {
  FormDefinition,
  ResponseSelectionDelivery,
  ResponseSelectionOutcome,
  Sha256Digest,
} from '@formspec-org/types';
import {
  HttpDraftPort,
  extractJsonObjectMember,
} from '../../../src/adapters/http/draft-port.ts';
import { stubDraftPort } from '../../../src/adapters/stub/draft-port.ts';
import { stubDraftStore } from '../../../src/adapters/stub/draft-store.ts';
import { setFieldRefValue } from '../../../src/shared/field-ref-path.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';

function shaDigest(label: string): Sha256Digest {
  return `sha256:${createHash('sha256').update(label).digest('hex')}` as Sha256Digest;
}

const PIN_INSTANCE = 'upstreamList';
const INITIAL_RESP_ID = 'resp-conformance-initial-1';
const NEWER_RESP_ID = 'resp-conformance-newer-2';
const EMPTY_DIGEST = shaDigest('empty-pin');
const INITIAL_DIGEST = shaDigest(INITIAL_RESP_ID);
const NEWER_DIGEST = shaDigest(NEWER_RESP_ID);
const DEF_URL = 'https://example.test/definition';
const MINTED_DEF_URL = 'https://example.test/minted-definition';

function conformanceDefinition(): FormDefinition {
  return {
    $formspec: '1.0',
    status: 'active',
    url: DEF_URL,
    version: '1.0.0',
    title: 'Conformance Definition',
    subject: {
      type: 'urn:test:unit',
      keys: { year: { dataType: 'integer' } },
    },
    instances: {
      [PIN_INSTANCE]: {
        schema: { carried: 'string' },
        response: {
          definition: { url: 'https://example.test/upstream' },
          subject: [{ key: 'year', op: 'eq', from: { subject: 'year' } }],
          status: 'completed',
          cardinality: 'latest',
          whenNone: 'empty',
          pin: 'at-open',
        },
      },
    },
    items: [{ key: 'answer', type: 'field', dataType: 'string', label: 'Answer' }],
  };
}

function unpinnedConformanceDefinition(): FormDefinition {
  const { instances: _ignored, ...rest } = conformanceDefinition();
  return rest;
}

function mintedConformanceDefinition(): FormDefinition {
  return {
    $formspec: '1.0',
    status: 'active',
    url: MINTED_DEF_URL,
    version: '1.0.0',
    title: 'Minted Unit Form',
    subject: {
      type: 'urn:test:unit',
      keys: {
        year: { dataType: 'integer' },
        initiative_id: { dataType: 'string', minted: true },
      },
    },
    items: [{ key: 'answer', type: 'field', dataType: 'string', label: 'Answer' }],
  };
}

function createPinTracker(whenNone: 'empty' | 'refuse' = 'empty') {
  let stage: 'empty' | 'initial' | 'newer' = 'empty';
  const emptyDelivery: ResponseSelectionDelivery = {
    value: null,
    records: [],
    valueDigest: EMPTY_DIGEST,
    none: true,
    pinned: true,
  };
  const initialDelivery: ResponseSelectionDelivery = {
    value: { carried: 'from-initial' },
    records: [{ responseId: INITIAL_RESP_ID, definitionVersion: '1.0.0', responseHash: INITIAL_DIGEST }],
    valueDigest: INITIAL_DIGEST,
    none: false,
    pinned: true,
  };
  const newerDelivery: ResponseSelectionDelivery = {
    value: { carried: 'from-newer' },
    records: [{ responseId: NEWER_RESP_ID, definitionVersion: '1.0.0', responseHash: NEWER_DIGEST }],
    valueDigest: NEWER_DIGEST,
    none: false,
    pinned: true,
  };

  function select(pin?: ResponseSelectionDelivery): ResponseSelectionOutcome {
    const live =
      stage === 'newer' ? newerDelivery : stage === 'initial' ? initialDelivery : whenNone === 'empty' ? emptyDelivery : undefined;
    if (pin) {
      const newer =
        stage === 'newer' && pin.valueDigest !== NEWER_DIGEST
          ? { responseId: NEWER_RESP_ID, responseHash: NEWER_DIGEST }
          : stage === 'initial' && pin.none
            ? { responseId: INITIAL_RESP_ID, responseHash: INITIAL_DIGEST }
            : undefined;
      return {
        status: 'available',
        ...structuredClone(pin),
        ...(newer ? { newer } : {}),
      };
    }
    if (!live) return { status: 'unavailable' };
    return {
      status: 'available',
      ...structuredClone(live),
    };
  }

  return {
    get stage() {
      return stage;
    },
    addInitial: async () => {
      stage = 'initial';
    },
    addNewer: async () => {
      stage = 'newer';
    },
    select: async (pin?: ResponseSelectionDelivery) => select(pin),
  };
}

function createStubFixture(name: string): DraftPortFixture {
  const isMissingPinTest = name.includes('when its at-open filing is missing');
  const needsAtOpenPins =
    isMissingPinTest ||
    name.includes('at-open pin') ||
    name.includes('re-pins an at-open filing');

  let denied = false;
  const pinTracker = createPinTracker(isMissingPinTest ? 'refuse' : 'empty');
  const definitions = new Map<string, FormDefinition>();
  if (needsAtOpenPins) {
    definitions.set(DEF_URL, conformanceDefinition());
  } else {
    definitions.set(DEF_URL, unpinnedConformanceDefinition());
  }

  const port = stubDraftPort({
    definitions,
    isDenied: () => denied,
    ...(needsAtOpenPins ? { selectResponse: async (_inst, _key, pin) => pinTracker.select(pin) } : {}),
  });

  const subject = {
    id: 'unit-a',
    type: 'urn:test:unit',
    keys: { year: 2025 },
  };

  return {
    port,
    deny: () => {
      denied = true;
    },
    key: { scope: 'scope-a', definitionUrl: DEF_URL, subject },
    ...(needsAtOpenPins
      ? {
          pins: {
            instance: PIN_INSTANCE,
            initialResponseId: INITIAL_RESP_ID,
            newerResponseId: NEWER_RESP_ID,
            addInitial: pinTracker.addInitial,
            addNewer: pinTracker.addNewer,
            select: pinTracker.select,
          },
        }
      : {}),
  };
}

function createHttpFixture(name: string): DraftPortFixture {
  const isMissingPinTest = name.includes('when its at-open filing is missing');
  const needsAtOpenPins =
    isMissingPinTest ||
    name.includes('at-open pin') ||
    name.includes('re-pins an at-open filing');

  let denied = false;
  let counter = 0;
  const pinTracker = createPinTracker(isMissingPinTest ? 'refuse' : 'empty');

  interface ServerDraft {
    scope: string;
    definitionUrl: string;
    definitionVersion: string;
    subject?: DraftKey['subject'];
    draftId: string;
    version: number;
    initializedOnly: boolean;
    snapshotJson: string;
    responseJson: string;
    pins: Record<string, ResponseSelectionDelivery>;
    summary: { sections: unknown[]; progress: unknown } | null;
  }

  const drafts = new Map<string, ServerDraft>();
  const byId = new Map<string, string>();
  const startedAttempts = new Map<string, ServerDraft>();

  const draftKeyFor = (scope: string, defUrl: string, subject?: { type: string; keys: Record<string, string | number> }) => {
    if (!subject) return JSON.stringify([scope, defUrl, null]);
    const sortedKeys = Object.fromEntries(Object.entries(subject.keys).sort(([a], [b]) => a.localeCompare(b)));
    return JSON.stringify([scope, defUrl, subject.type, sortedKeys]);
  };

  const jsonRawResponse = (payload: string, status = 200) =>
    new Response(payload, { status, headers: { 'content-type': 'application/json' } });

  const problem = (status: number, detail: string) => {
    const errorCode =
      status === 403
        ? 'FORMSPEC-4030'
        : status === 404
          ? 'FORMSPEC-4040'
          : status === 409
            ? 'FORMSPEC-4090'
            : 'FORMSPEC-4000';
    return new Response(
      JSON.stringify({
        type: `https://schemas.formspec.io/wos-api/errors/${errorCode}`,
        title: detail,
        status,
        error_code: errorCode,
        detail,
      }),
      {
        status,
        headers: { 'content-type': 'application/problem+json' },
      },
    );
  };

  const renderDraftViewJson = (d: ServerDraft): string =>
    `{"draft_id":${JSON.stringify(d.draftId)},"draft_version":${d.version},"definition_version":${JSON.stringify(d.definitionVersion)},"is_initialization_only":${d.initializedOnly},"canonical_response":${d.initializedOnly ? 'null' : d.responseJson},"draft_snapshot":${d.initializedOnly ? 'null' : d.snapshotJson},"selection_pins":${JSON.stringify(d.pins)}${d.subject ? `,"subject":${JSON.stringify(d.subject)}` : ''}}`;

  const serverFetch: typeof fetch = async (input, init = {}) => {
    if (denied) {
      return problem(403, 'denied');
    }
    const url = new URL(String(input));
    const method = (init.method ?? 'GET').toUpperCase();
    const rawBody = typeof init.body === 'string' ? init.body : '';
    const headers = new Headers(init.headers);
    const scope = headers.get('x-stack-scope-key') ?? headers.get('x-test-scope') ?? 'scope-a';

    const formDraftsMatch = /^\/runtime\/forms\/([^/]+)\/drafts$/.exec(url.pathname);
    if (method === 'POST' && formDraftsMatch) {
      const formId = decodeURIComponent(formDraftsMatch[1]!);
      const parsed = JSON.parse(rawBody) as {
        form_version_id: string;
        resume_existing: boolean;
        subject?: { type: string; keys: Record<string, string | number> };
        expected_selection_pins?: Record<string, string>;
      };
      const defUrl =
        formId === 'minted-definition'
          ? MINTED_DEF_URL
          : formId === 'definition-other'
            ? `${DEF_URL}/other`
            : DEF_URL;
      const version = parsed.form_version_id.startsWith('fv-2') ? '2.0.0' : '1.0.0';

      if (parsed.resume_existing) {
        const stored = drafts.get(draftKeyFor(scope, defUrl, parsed.subject));
        if (!stored) return problem(404, 'absent');
        return jsonRawResponse(renderDraftViewJson(stored));
      }

      // Minted start if subject lacks minted key `initiative_id` on minted definition
      if (formId === 'minted-definition' && parsed.subject && !Object.hasOwn(parsed.subject.keys, 'initiative_id')) {
        const attemptId = headers.get('idempotency-key') ?? '';
        const attemptKey = JSON.stringify([scope, formId, attemptId]);
        const prior = startedAttempts.get(attemptKey);
        if (prior) {
          return jsonRawResponse(renderDraftViewJson(prior));
        }
        counter += 1;
        const mintedKeys = { ...parsed.subject.keys, initiative_id: `init-${counter}` };
        const subId = responseSubjectId(parsed.subject.type, mintedKeys);
        const fullSubject = { id: subId, type: parsed.subject.type, keys: mintedKeys };
        const draftId = `http-draft-${counter}`;
        const keyStr = draftKeyFor(scope, defUrl, fullSubject);
        const created: ServerDraft = {
          scope,
          definitionUrl: defUrl,
          definitionVersion: version,
          subject: fullSubject,
          draftId,
          version: 1,
          initializedOnly: true,
          snapshotJson: '',
          responseJson: '',
          pins: {},
          summary: null,
        };
        drafts.set(keyStr, created);
        byId.set(draftId, keyStr);
        startedAttempts.set(attemptKey, created);
        return jsonRawResponse(renderDraftViewJson(created));
      }

      const keyStr = draftKeyFor(scope, defUrl, parsed.subject);
      if (drafts.has(keyStr)) {
        return problem(409, 'draft already exists');
      }

      const nextPins: Record<string, ResponseSelectionDelivery> = {};
      if (needsAtOpenPins) {
        const live = await pinTracker.select();
        if (live.status !== 'available' || !live.pinned) {
          return problem(409, `PIN_UNAVAILABLE:${PIN_INSTANCE}: missing upstream filing`);
        }
        if (parsed.expected_selection_pins?.[PIN_INSTANCE] !== live.valueDigest) {
          return problem(409, `PIN_UNAVAILABLE:${PIN_INSTANCE}: observed pin mismatch`);
        }
        const { status: _s, newer: _n, ...del } = live;
        nextPins[PIN_INSTANCE] = del;
      }

      counter += 1;
      const draftId = `http-draft-${counter}`;
      const subId = parsed.subject ? responseSubjectId(parsed.subject.type, parsed.subject.keys) : 'anon';
      const created: ServerDraft = {
        scope,
        definitionUrl: defUrl,
        definitionVersion: version,
        subject: parsed.subject ? { id: subId, ...parsed.subject } : undefined,
        draftId,
        version: 1,
        initializedOnly: true,
        snapshotJson: '',
        responseJson: '',
        pins: nextPins,
        summary: null,
      };
      drafts.set(keyStr, created);
      byId.set(draftId, keyStr);
      return jsonRawResponse(renderDraftViewJson(created));
    }

    const patchMatch = /^\/drafts\/([^/]+)$/.exec(url.pathname);
    if (method === 'PATCH' && patchMatch) {
      const draftId = decodeURIComponent(patchMatch[1]!);
      const keyStr = byId.get(draftId);
      const stored = keyStr ? drafts.get(keyStr) : undefined;
      if (!stored) return problem(404, 'absent');
      const parsed = parseJsonExact(rawBody) as Record<string, unknown>;
      const expVer = parsed.expected_draft_version;
      if (typeof expVer !== 'number' || stored.version !== expVer) {
        return problem(409, 'conflict');
      }
      const responseSlice = extractJsonObjectMember(rawBody, 'canonical_response');
      const snapshotSlice = extractJsonObjectMember(rawBody, 'draft_snapshot');
      if (!responseSlice || !snapshotSlice) return problem(400, 'missing response/snapshot');

      stored.version += 1;
      stored.initializedOnly = false;
      stored.responseJson = responseSlice;
      stored.snapshotJson = snapshotSlice;
      if (parsed.progress_summary === null) {
        stored.summary = null;
      } else if (parsed.progress_summary && typeof parsed.progress_summary === 'object') {
        const ps = parsed.progress_summary as { sections: unknown[]; progress: unknown };
        stored.summary = {
          sections: structuredClone(ps.sections),
          progress: canonicalDraftProgress(ps.progress) ?? null,
        };
      }
      return jsonRawResponse(renderDraftViewJson(stored));
    }

    const repinMatch = /^\/drafts\/([^/]+)\/repin$/.exec(url.pathname);
    if (method === 'POST' && repinMatch) {
      const draftId = decodeURIComponent(repinMatch[1]!);
      const keyStr = byId.get(draftId);
      const stored = keyStr ? drafts.get(keyStr) : undefined;
      if (!stored) return problem(404, 'absent');
      const body = parseJsonExact(rawBody) as {
        expected_draft_version: number;
        instances: Array<{
          instance: string;
          prior_value_digest: string;
          prior_records?: Array<{ response_id: string; response_hash?: string }>;
        }>;
        refill_fields?: string[];
        refill_values?: Record<string, unknown>;
      };
      if (body.expected_draft_version !== stored.version) {
        return problem(409, 'conflict');
      }
      const nextPins = { ...stored.pins };
      for (const reqInst of body.instances) {
        const prior = stored.pins[reqInst.instance];
        if (!prior || prior.valueDigest !== reqInst.prior_value_digest) {
          return problem(409, 'prior pin digest mismatch');
        }
        if (reqInst.prior_records) {
          if (reqInst.prior_records.length !== prior.records.length) {
            return problem(409, 'prior records length mismatch');
          }
          for (let i = 0; i < prior.records.length; i += 1) {
            const p = reqInst.prior_records[i]!;
            const s = prior.records[i]!;
            if (p.response_id !== s.responseId || (p.response_hash && p.response_hash !== s.responseHash)) {
              return problem(409, 'prior records mismatch');
            }
          }
        }
        const live = await pinTracker.select();
        if (live.status !== 'available' || !live.pinned) {
          return problem(409, `PIN_UNAVAILABLE:${reqInst.instance}: unavailable`);
        }
        const { status: _s, newer: _n, ...del } = live;
        nextPins[reqInst.instance] = del;
      }

      const snapObj = parseJsonExact(stored.snapshotJson) as Record<string, unknown>;
      const respObj = parseJsonExact(stored.responseJson) as Record<string, unknown>;
      let snapData = (snapObj.data as Record<string, unknown>) ?? {};
      let respData = (respObj.data as Record<string, unknown>) ?? {};
      for (const field of body.refill_fields ?? []) {
        if (body.refill_values && Object.hasOwn(body.refill_values, field)) {
          snapData = setFieldRefValue(snapData, field, body.refill_values[field]);
          respData = setFieldRefValue(respData, field, body.refill_values[field]);
        }
      }
      snapObj.data = snapData;
      respObj.data = respData;
      stored.version += 1;
      stored.pins = nextPins;
      stored.summary = null;
      stored.snapshotJson = JSON.stringify(snapObj);
      stored.responseJson = JSON.stringify(respObj);
      return jsonRawResponse(renderDraftViewJson(stored));
    }

    if (method === 'POST' && url.pathname === '/drafts/progress') {
      const body = JSON.parse(rawBody) as {
        queries: Array<{
          key: string;
          definitionUrl: string;
          definitionVersion: string;
          subject?: { type: string; keys: Record<string, string | number> };
          sections: unknown[];
        }>;
      };
      const results: Record<string, unknown> = {};
      const filings: Record<string, unknown> = {};
      for (const q of body.queries) {
        const stored = drafts.get(draftKeyFor(scope, q.definitionUrl, q.subject));
        if (!stored || stored.initializedOnly) {
          results[q.key] = { status: 'absent' };
          filings[q.key] = { status: 'none' };
        } else if (!stored.summary) {
          results[q.key] = { status: 'unavailable' };
          filings[q.key] = { status: 'none' };
        } else if (
          stored.definitionVersion !== q.definitionVersion ||
          JSON.stringify(stored.summary.sections) !== JSON.stringify(q.sections)
        ) {
          results[q.key] = { status: 'stale' };
          filings[q.key] = { status: 'none' };
        } else {
          results[q.key] = stored.summary.progress;
          filings[q.key] = { status: 'none' };
        }
      }
      return jsonRawResponse(JSON.stringify({ results, filings }));
    }

    return problem(404, `unhandled ${method} ${url.pathname}`);
  };

  const port = new HttpDraftPort({
    baseUrl: 'https://conformance.example.test',
    scopeKeys: {
      'scope-a': parseScopeKey('a'.repeat(64)),
      'scope-a-other': parseScopeKey('b'.repeat(64)),
    },
    fetchImpl: serverFetch,
    resolveForm: (_scope, definitionUrl, definitionVersion) => ({
      formId: definitionUrl.endsWith('/minted-definition')
        ? 'minted-definition'
        : definitionUrl.endsWith('/other')
          ? 'definition-other'
          : 'definition',
      formVersionId: definitionVersion === '2.0.0' ? 'fv-2' : 'fv-1',
    }),
  });

  const subject = {
    id: 'unit-a',
    type: 'urn:test:unit',
    keys: { year: 2025 },
  };

  return {
    port,
    deny: () => {
      denied = true;
    },
    key: { scope: 'scope-a', definitionUrl: DEF_URL, subject },
    ...(needsAtOpenPins
      ? {
          pins: {
            instance: PIN_INSTANCE,
            initialResponseId: INITIAL_RESP_ID,
            newerResponseId: NEWER_RESP_ID,
            addInitial: pinTracker.addInitial,
            addNewer: pinTracker.addNewer,
            select: pinTracker.select,
          },
        }
      : {}),
  };
}

describe('@formspec-org/surface/draft-port-conformance', () => {
  beforeAll(async () => {
    await initFormspecEngine();
  });

  for (const [name, runCheck] of Object.entries(draftPortConformance)) {
    it(`stubDraftPort: ${name}`, async () => {
      await runCheck(createStubFixture(name));
    });

    it(`HttpDraftPort: ${name}`, async () => {
      await runCheck(createHttpFixture(name));
    });
  }

  it('stubDraftPort passes checkMintedDraftStart using Definition minted key and Core subject id', async () => {
    const port = stubDraftPort({
      definitions: new Map([[MINTED_DEF_URL, mintedConformanceDefinition()]]),
    });
    await checkMintedDraftStart(port, {
      scope: 'scope-a',
      definitionUrl: MINTED_DEF_URL,
      definitionVersion: '1.0.0',
      subject: { type: 'urn:test:unit', keys: { year: 2026 } },
    });
  });

  it('HttpDraftPort passes checkMintedDraftStart', async () => {
    const { port } = createHttpFixture('minted-start');
    await checkMintedDraftStart(port, {
      scope: 'scope-a',
      definitionUrl: MINTED_DEF_URL,
      definitionVersion: '1.0.0',
      subject: { type: 'urn:test:unit', keys: { year: 2026 } },
    });
  });

  it('stubDraftStore serializes concurrent saves and interoperates with shared stubDraftPort', async () => {
    const port = stubDraftPort();
    const store = stubDraftStore(port);
    const key = {
      formUrl: DEF_URL,
      formVersion: '1.0.0',
      subjectRef: 'user|a',
      partyRef: 'party|b',
    };
    const mkResp = (answer: string) => ({
      $formspecResponse: '1.0' as const,
      id: 'urn:uuid:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      definitionUrl: DEF_URL,
      definitionVersion: '1.0.0',
      status: 'in-progress' as const,
      authored: '2026-01-01T00:00:00Z',
      data: { answer },
    });

    await Promise.all([store.save(key, mkResp('first')), store.save(key, mkResp('second'))]);
    const afterConcurrent = await store.load(key);
    expect(afterConcurrent?.data).toEqual({ answer: 'second' });

    // Direct save via shared stubDraftPort must not desync subsequent stubDraftStore.save calls.
    const scopeKey = JSON.stringify([key.subjectRef, key.partyRef, key.formVersion]);
    const directLoaded = await port.load({ scope: scopeKey, definitionUrl: DEF_URL }, '1.0.0');
    expect(directLoaded.status).toBe('loaded');
    if (directLoaded.status !== 'loaded') throw new Error('expected loaded');

    const thirdResp = mkResp('third-direct');
    const directSaved = await port.save({
      key: { scope: scopeKey, definitionUrl: DEF_URL },
      definitionVersion: '1.0.0',
      expectedRevision: directLoaded.draft.revision,
      snapshotJson: JSON.stringify({ definitionUrl: DEF_URL, definitionVersion: '1.0.0', data: thirdResp.data }),
      responseJson: JSON.stringify(thirdResp),
      summary: null,
    });
    expect(directSaved.status).toBe('saved');

    await store.save(key, mkResp('fourth-store'));
    expect((await store.load(key))?.data).toEqual({ answer: 'fourth-store' });
  });
});
