import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Response as PlaywrightResponse,
} from '@playwright/test';
import { RESPONSE_REVIEW_COPY_KEYS, RESPONSE_REVIEW_WIDGET_SHAPE } from '@formspec-org/surface-react';
import type { BundleExport } from '@formspec-org/surface';
import type { FormDefinition } from '@formspec-org/types';
import type { ConvergedHostConfig } from './fixtures/converged-surface-host.tsx';

interface HostBanner {
  readonly sourceUrl: string;
  readonly wosUrl: string;
  readonly controlUrl: string;
  readonly scopeA: string;
  readonly scopeB: string;
  readonly formId: string;
  readonly formVersionId: string;
  readonly reviewDefinitionUrl: string;
  readonly priorResponseId: string;
  readonly priorResponseHash: string;
  readonly responseIssuer: string;
  readonly signingContent: Record<string, unknown>;
  readonly signingContentHash: string;
  readonly tokens: {
    readonly coordA: string;
    readonly staffA: string;
    readonly staffB: string;
    readonly reviewer1: string;
    readonly outsider: string;
  };
}

interface ForwardIntakeReply {
  readonly caseLedgerId?: string;
  readonly caseId: string;
  readonly processId?: string;
  readonly taskId?: string;
  readonly handoffId?: string;
  readonly responseId?: string;
  readonly responseHash?: string;
}

const SPEC_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SPEC_DIR, '../../..');
const CARGO_TARGET_DIR = process.env.CARGO_TARGET_DIR || path.join(REPO_ROOT, '.cargo-target');
const HOST_BIN =
  process.env.LIVE_JOURNEY_HOST_BIN ??
  path.join(CARGO_TARGET_DIR, 'debug/examples/live_journey_host');
const SOURCE_BIN =
  process.env.LIVE_JOURNEY_SOURCE_BIN ??
  path.join(CARGO_TARGET_DIR, 'debug/examples/live_journey_source');

const reviewerBundleFile = process.env.LIVE_JOURNEY_REVIEW_BUNDLE_FILE;

const RESPONDENT_SURFACE_URL = 'https://example.org/apps/live-journey/surface/respondent';
const RESPONDENT_REGISTRY_URL = 'https://example.org/apps/live-journey/registry/respondent';
const RESPONDENT_ACTIONS_URL = 'https://example.org/apps/live-journey/actions/respondent';
const RESPONDENT_REVIEW_MODULE = 'x-respondent-review';
const REVIEW_COPY = Object.fromEntries(
  RESPONSE_REVIEW_COPY_KEYS.map((key) => [key, key]),
);

let hostProc: ChildProcessWithoutNullStreams | undefined;
let banner: HostBanner;
let filingDefinition: FormDefinition;
let respondentBundle: BundleExport;
let reviewerBundle: BundleExport;

async function startLiveHost(): Promise<{ proc: ChildProcessWithoutNullStreams; banner: HostBanner }> {
  if (!process.env.LIVE_JOURNEY_REVIEW_DEF_FILE
    || !process.env.LIVE_JOURNEY_REVIEW_MAPPING_FILE
    || !process.env.LIVE_JOURNEY_REVIEW_WORKFLOW_FILE) {
    throw new Error('Set the live journey reviewer Definition, mapping, and workflow files');
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    LIVE_JOURNEY_PG_ADMIN_URL:
      process.env.LIVE_JOURNEY_PG_ADMIN_URL ||
      `postgres://${process.env.PGUSER?.trim() || process.env.USER?.trim() || 'postgres'}@127.0.0.1:5432/postgres`,
    LIVE_JOURNEY_SOURCE_BIN: SOURCE_BIN,
    LIVE_JOURNEY_CORS_ORIGIN: `http://127.0.0.1:${process.env.FORMSPEC_WEB_E2E_PORT ?? '5173'}`,
    TMPDIR: '/private/tmp',
    NO_PROXY: '127.0.0.1,localhost',
  };
  delete env.HTTP_PROXY;
  delete env.HTTPS_PROXY;
  delete env.http_proxy;
  delete env.https_proxy;
  delete env.ALL_PROXY;
  delete env.all_proxy;

  const proc = spawn(HOST_BIN, [], {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const stderrLines: string[] = [];
  proc.stderr.on('data', (chunk) => {
    stderrLines.push(String(chunk));
  });

  const rl = readline.createInterface({ input: proc.stdout });
  const parsed = await new Promise<HostBanner>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for live_journey_host banner. stderr:\n${stderrLines.join('')}`));
    }, 60_000);
    rl.once('line', (line) => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(line) as HostBanner);
      } catch (error) {
        reject(new Error(`Invalid live_journey_host banner "${line}": ${String(error)}`));
      }
    });
    proc.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(
        new Error(
          `live_journey_host exited early (${code ?? signal}). stderr:\n${stderrLines.join('')}`,
        ),
      );
    });
  });

  rl.close();
  return { proc, banner: parsed };
}

function buildRespondentBundle(def: FormDefinition): BundleExport {
  const actionsDoc = {
    $formspecResponseActions: '1.0',
    version: '1.0.0',
    scope: 'response',
    targetDefinition: { url: def.url, compatibleVersions: '^1.0.0' },
    'x-formspec-runtime': {
      version: '1.0',
      requests: [
        {
          id: 'sign-draft',
          adapter: 'http-json',
          operation: 'sign',
          request: { method: 'POST', pathTemplate: '/drafts/{draftId}/sign' },
        },
      ],
    },
    actions: [
      {
        id: 'autosave',
        intent: 'autosave',
        label: { literal: 'Autosave' },
        effects: [{ type: 'hostEvent', eventName: 'saved' }],
      },
      {
        id: 'sign-filing',
        intent: 'x-sign',
        label: { literal: 'Sign filing' },
        validation: {
          profile: 'on-submit',
          blocking: 'block-on-error',
          persistence: 'complete-response',
        },
        effects: [
          {
            type: 'serviceRequest',
            requestRef: 'sign-draft',
            idempotencyKey: '@invocation.id',
            onError: 'fail',
          },
        ],
      },
      {
        id: 'submit-filing',
        intent: 'submit',
        label: { literal: 'Submit filing' },
        validation: {
          profile: 'on-submit',
          blocking: 'block-on-error',
          persistence: 'complete-response',
        },
        effects: [{ type: 'hostEvent', eventName: 'submitted' }],
      },
    ],
  };

  const registryDoc = {
    $formspecRegistry: '1.1',
    publisher: { name: 'Live Journey Respondent Host' },
    published: '2026-12-01T00:00:00Z',
    entries: [
      {
        name: RESPONDENT_REVIEW_MODULE,
        category: 'module',
        version: '1.0.0',
        status: 'stable',
        contributes: ['x-respondent-review-widget'],
      },
      {
        name: 'x-respondent-review-widget',
        category: 'widget',
        version: '0.1.0',
        status: 'stable',
        widgetShape: RESPONSE_REVIEW_WIDGET_SHAPE,
      },
    ],
  };

  const surfaceDoc = {
    $formspecSurface: '0.4',
    id: 'respondent-portal',
    entry: 'overview',
    routes: [
      {
        id: 'overview',
        path: '/overview/{org_id}/{period}',
        title: 'Filing Tracker',
        params: [
          { name: 'org_id', type: 'string' },
          { name: 'period', type: 'string' },
        ],
        navigation: { visible: true, label: 'Tracker', order: 1 },
        slots: [
          {
            id: 'tracker',
            slotType: 'form-status',
            binding: {
              groups: [
                {
                  id: 'filings',
                  label: 'Organization Filings',
                  forms: [
                    {
                      routeRef: 'filing',
                      slotRef: 'form',
                      params: {
                        org_id: { routeParam: 'org_id' },
                        period: { routeParam: 'period' },
                      },
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
      {
        id: 'filing',
        path: '/filing/{org_id}/{period}',
        title: 'Periodic Organization Filing',
        params: [
          { name: 'org_id', type: 'string' },
          { name: 'period', type: 'string' },
        ],
        navigation: { visible: false },
        slots: [
          {
            id: 'form',
            slotType: 'definition-form',
            binding: {
              definitionRef: def.url,
              subjectKeys: { org_id: 'org_id', period: 'period' },
            },
          },
        ],
      },
      {
        id: 'filing-review',
        path: '/filing/{org_id}/{period}/review',
        title: 'Review Saved Filing',
        params: [
          { name: 'org_id', type: 'string' },
          { name: 'period', type: 'string' },
        ],
        navigation: { visible: false },
        slots: [
          {
            id: 'review',
            slotType: 'module-widget',
            binding: {
              moduleId: RESPONDENT_REVIEW_MODULE,
              widgetName: 'ResponseReview',
              config: { copy: { en: REVIEW_COPY } },
              draftReview: { routeRef: 'filing', slotRef: 'form' },
            },
          },
        ],
      },
    ],
  };

  return {
    manifest: {
      $formspecBundle: '2.5',
      id: 'https://example.org/apps/live-journey/respondent',
      title: 'Live Journey Respondent Portal',
      entrySurface: RESPONDENT_SURFACE_URL,
      modules: [{ id: RESPONDENT_REVIEW_MODULE, version: '1.0.0' }],
      definitions: [{ url: def.url }],
      surfaces: [{ url: RESPONDENT_SURFACE_URL }],
      registries: [{ url: RESPONDENT_REGISTRY_URL }],
      responseActionDocuments: [{ url: RESPONDENT_ACTIONS_URL }],
    },
    documents: {
      [def.url]: def,
      [RESPONDENT_SURFACE_URL]: surfaceDoc,
      [RESPONDENT_REGISTRY_URL]: registryDoc,
      [RESPONDENT_ACTIONS_URL]: actionsDoc,
    },
  } as unknown as BundleExport;
}

function loadReviewerBundle(): BundleExport {
  if (!reviewerBundleFile) {
    throw new Error('LIVE_JOURNEY_REVIEW_BUNDLE_FILE must name the reviewer bundle');
  }
  return JSON.parse(fs.readFileSync(reviewerBundleFile, 'utf8')) as BundleExport;
}

async function openConvergedPage(
  browser: Browser,
  config: ConvergedHostConfig,
  routeHash: string,
  onResponse?: (res: PlaywrightResponse) => void,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (onResponse) {
    page.on('response', onResponse);
  }
  page.on('pageerror', (err) => {
    console.error('[browser pageerror]', err.message);
  });
  if (process.env.DEBUG_E2E_HTTP === '1') {
    page.on('console', (msg) => {
      if (msg.type() === 'error') console.error('[browser console.error]', msg.text());
    });
    page.on('requestfailed', (req) => {
      console.error('[browser requestfailed]', req.method(), req.url(), req.failure()?.errorText);
    });
    page.on('response', async (res) => {
      if (res.url().startsWith(config.sourceUrl) || res.url().startsWith(config.wosUrl)) {
        console.error('[browser HTTP]', res.status(), res.request().method(), res.url(), res.status() >= 400 ? await res.text().catch(() => '') : '');
      }
    });
  }

  // Route only re-stamps active actor Authorization & x-stack-scope-key and forwards verbatim to loopback backends.
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.startsWith(config.sourceUrl) || url.startsWith(config.wosUrl)) {
      const headers = {
        ...req.headers(),
        authorization: `Bearer ${config.accessToken}`,
        'x-stack-scope-key': config.scopeKey,
      };
      await route.continue({ headers });
      return;
    }
    await route.continue();
  });

  await page.addInitScript((hostCfg) => {
    (window as unknown as { __CONVERGED_HOST_CONFIG__: ConvergedHostConfig }).__CONVERGED_HOST_CONFIG__ =
      hostCfg;
  }, config);

  await page.goto(`/tests/e2e/fixtures/converged-surface-host.html#${routeHash}`);
  return { context, page };
}

async function forwardIntake(responseId: string, responseHash: string): Promise<ForwardIntakeReply> {
  const res = await fetch(`${banner.controlUrl}/forward-intake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ responseId, responseHash }),
  });
  const text = await res.text();
  expect(res.status, `forward-intake failed: ${text}`).toBe(200);
  return JSON.parse(text) as ForwardIntakeReply;
}

async function waitForPostSignDraftSync(
  page: Page,
  signReplies: ReadonlyArray<{ seq: number; status: number }>,
  draftLoadReplies: ReadonlyArray<{ seq: number; status: number }>,
  previousSignCount: number,
): Promise<void> {
  await expect.poll(() => signReplies.length, { timeout: 10_000 }).toBeGreaterThan(previousSignCount);
  const signReply = signReplies.at(-1)!;
  expect(signReply.status).toBe(200);
  // DraftWriter holds its action fence across the post-sign port.load (POST /runtime/forms/{id}/drafts)
  // until its finally block clears `fence`; wait for that sync + frame settle before clicking Submit.
  await expect
    .poll(() => draftLoadReplies.some((r) => r.seq > signReply.seq && r.status === 200), {
      timeout: 10_000,
    })
    .toBe(true);
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))),
  );
}

test.describe('Converged Live Backend + Chromium Multi-Actor Journey', () => {
  test.setTimeout(180_000);

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    reviewerBundle = loadReviewerBundle();
    const started = await startLiveHost();
    hostProc = started.proc;
    banner = started.banner;

    const formRes = await fetch(
      `${banner.sourceUrl}/runtime/forms/${encodeURIComponent(banner.formId)}`,
      {
        headers: {
          authorization: `Bearer ${banner.tokens.coordA}`,
          'x-stack-scope-key': banner.scopeA,
        },
      },
    );
    const formText = await formRes.text();
    expect(formRes.status, `GET /runtime/forms failed: ${formText}`).toBe(200);
    const formJson = JSON.parse(formText) as {
      definition?: FormDefinition;
      latest_definition?: FormDefinition;
      versions?: Array<{ definition?: FormDefinition }>;
    };
    filingDefinition =
      formJson.definition ?? formJson.versions?.[0]?.definition ?? formJson.latest_definition!;
    expect(filingDefinition?.url).toBeTruthy();

    respondentBundle = buildRespondentBundle(filingDefinition);
  });

  test.afterAll(async () => {
    if (hostProc) {
      try {
        hostProc.stdin.end();
      } catch {
        // Ignore already-closed stdin.
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          hostProc?.kill('SIGTERM');
          resolve();
        }, 5_000);
        hostProc?.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  });

  test('executes full respondent -> reviewer -> return -> revise -> accept -> negative gates over live backends', async ({
    browser,
  }) => {
    // -------------------------------------------------------------------------
    // Step a: Respondent Screen (ADR 0172 + ADR 0173 + fs-2cbq + Sign/Edit/Re-Sign/Submit)
    // -------------------------------------------------------------------------
    const respConfig: ConvergedHostConfig = {
      role: 'respondent',
      bundle: respondentBundle,
      sourceUrl: banner.sourceUrl,
      wosUrl: banner.wosUrl,
      scopeKey: banner.scopeA,
      accessToken: banner.tokens.coordA,
      formId: banner.formId,
      formVersionId: banner.formVersionId,
      actorId: 'coord-a',
      actorName: 'Coordinator A',
      signing: {
        issuer: banner.responseIssuer,
        content: banner.signingContent,
        documentHash: banner.signingContentHash,
        actorRef: 'oidc:coord-a',
      },
    };

    const { context: respCtx, page: respPage } = await openConvergedPage(
      browser,
      respConfig,
      '/overview/org-a/2026',
    );

    let respHttpSeq = 0;
    const selectReplies: Array<{ status: number; body: unknown }> = [];
    const patchReplies: Array<{ status: number; body: unknown }> = [];
    const draftLoadReplies: Array<{ seq: number; status: number }> = [];
    const signReplies: Array<{ seq: number; status: number; body: unknown }> = [];
    const submitReplies: Array<{ status: number; body: unknown }> = [];
    const receiptReplies: Array<{ status: number; body: unknown }> = [];

    respPage.on('response', async (res) => {
      const seq = ++respHttpSeq;
      const url = res.url();
      const method = res.request().method();
      if (url.endsWith('/responses/select') && method === 'POST') {
        try {
          selectReplies.push({ status: res.status(), body: await res.json() });
        } catch {
          // Ignore non-JSON body.
        }
      } else if (url.includes('/runtime/forms/') && url.endsWith('/drafts') && method === 'POST') {
        await res.text().catch(() => '');
        draftLoadReplies.push({ seq, status: res.status() });
      } else if (url.includes('/drafts/') && method === 'PATCH') {
        try {
          patchReplies.push({ status: res.status(), body: await res.json() });
        } catch {
          patchReplies.push({ status: res.status(), body: await res.text() });
        }
      } else if (url.endsWith('/sign') && method === 'POST') {
        try {
          signReplies.push({ seq, status: res.status(), body: await res.json() });
        } catch {
          signReplies.push({ seq, status: res.status(), body: await res.text() });
        }
      } else if (url.endsWith('/submit') && method === 'POST') {
        try {
          submitReplies.push({ status: res.status(), body: await res.json() });
        } catch {
          submitReplies.push({ status: res.status(), body: await res.text() });
        }
      } else if (url.includes('/receipt') && res.request().method() === 'GET') {
        try {
          receiptReplies.push({ status: res.status(), body: await res.json() });
        } catch {
          // Ignore.
        }
      }
    });

    const filingLink = respPage.getByRole('link', { name: /Periodic Organization Filing/i });
    await expect(filingLink).toBeVisible({ timeout: 20_000 });
    await filingLink.click();

    await expect(respPage.getByLabel('Organization Name')).toBeVisible({ timeout: 20_000 });

    // Verify ADR 0172 at-open hydration of prior period (2025) filed response.
    await expect
      .poll(() => selectReplies.length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(selectReplies[0]!.status).toBe(200);
    const hydrated = selectReplies[0]!.body as {
      status?: string;
      value?: Record<string, unknown>;
      records?: Array<{ responseId?: string; responseHash?: string; definitionVersion?: string }>;
      valueDigest?: string;
    };
    expect(hydrated.status).toBe('available');
    expect(hydrated.valueDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hydrated.records?.[0]?.responseId).toBe(banner.priorResponseId);
    expect(hydrated.value?.declaredAmount).toBe(420.5);
    expect(hydrated.value?.summary).toBe('Prior period baseline');

    // Fill fields and trigger ADR 0173 highAllocation warning + fs-2cbq hidden answer omission.
    await respPage.getByLabel('Organization Name').fill('Alpha Community Services');
    await respPage.getByLabel('Reporting Period').fill('2026');
    await respPage.getByLabel('Summary').fill('Initial FY2026 operational report');
    await respPage.getByLabel('Declared Amount').fill('650.00');

    const extraToggle = respPage.getByLabel('Include Supplemental Note');
    await extraToggle.check();
    await respPage.getByRole('textbox', { name: 'Supplemental Note' }).fill('Transient note to be hidden');
    await extraToggle.uncheck();

    // Unacknowledged Sign blocks client-side & surfaces explanation prompts; verify server POST /drafts/{id}/sign also rejects 409!
    await respPage.getByRole('button', { name: 'Sign filing' }).click();

    const highAllocRegion = respPage.locator(
      '.formspec-warning-explanation[data-shape-id="highAllocation"][data-explanation-path="declaredAmount"]',
    );
    await expect(highAllocRegion).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => patchReplies.length, { timeout: 10_000 }).toBeGreaterThan(0);

    const savedDraft1 = patchReplies.at(-1)!.body as {
      draft_id: string;
      draft_version: number;
      canonical_response: Record<string, unknown>;
    };
    const completedUnacked = {
      ...savedDraft1.canonical_response,
      status: 'completed',
      displayedLocale: { locale: 'en', version: '1.0' },
      extensions: {
        ...((savedDraft1.canonical_response.extensions as Record<string, unknown> | undefined) ?? {}),
        'x-formspec-signing-content': {
          version: '1.0',
          issuer: banner.responseIssuer,
          draftId: savedDraft1.draft_id,
          draftVersion: savedDraft1.draft_version,
          actorRef: 'oidc:coord-a',
          signerName: 'Coordinator A',
          signedAt: new Date().toISOString(),
          consentAccepted: true,
          content: banner.signingContent,
          documentHash: banner.signingContentHash,
          documentHashAlgorithm: 'sha-256',
        },
      },
    };
    const unackedServerSign = await fetch(
      `${banner.sourceUrl}/drafts/${encodeURIComponent(savedDraft1.draft_id)}/sign`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': `unacked-sign-${Date.now()}`,
          authorization: `Bearer ${banner.tokens.coordA}`,
          'x-stack-scope-key': banner.scopeA,
        },
        body: JSON.stringify({
          draft_version: savedDraft1.draft_version,
          canonical_response: completedUnacked,
        }),
      },
    );
    const unackedText = await unackedServerSign.text();
    expect(unackedServerSign.status, `unacked sign reply: ${unackedText}`).toBe(409);

    // Enter ADR 0173 explanation for HIGH_ALLOCATION and wait for autosave flush before visiting review route.
    const patchCountBeforeExplain = patchReplies.length;
    await highAllocRegion.locator('textarea').fill('Approved supplemental grant expansion');
    await highAllocRegion.getByRole('button', { name: 'Use explanation' }).click();
    await expect(
      highAllocRegion.getByRole('button', { name: 'Explanation entered' }),
    ).toBeVisible();
    await expect.poll(() => patchReplies.length, { timeout: 10_000 }).toBeGreaterThan(patchCountBeforeExplain);

    // Navigate to draft review route to inspect & acknowledge grouped HIDDEN_ANSWERS_OMITTED warning.
    await respPage.goto(
      `${new URL(respPage.url()).origin}/tests/e2e/fixtures/converged-surface-host.html#/filing/org-a/2026/review?acknowledge=HIDDEN_ANSWERS_OMITTED`,
    );
    const reviewAck = respPage.locator(
      '.fs-surface-review-ack[data-explanation-code="HIDDEN_ANSWERS_OMITTED"]',
    );
    await expect(reviewAck).toBeVisible({ timeout: 15_000 });
    const patchCountBeforeAck = patchReplies.length;
    await reviewAck.locator('.fs-surface-review-ack__button').click();
    await expect.poll(() => patchReplies.length, { timeout: 10_000 }).toBeGreaterThan(patchCountBeforeAck);
    await expect(reviewAck.locator('.fs-surface-review-ack__button')).toBeDisabled({
      timeout: 10_000,
    });
    await expect(reviewAck.locator('.fs-surface-review-ack__button')).toContainText('Acknowledged');

    // Return to form and verify mutating declaredAmount invalidates explanation basis (EXPLANATION_STALE).
    await respPage.goto(
      `${new URL(respPage.url()).origin}/tests/e2e/fixtures/converged-surface-host.html#/filing/org-a/2026`,
    );
    await expect(respPage.getByRole('spinbutton', { name: 'Declared Amount' })).toBeVisible({
      timeout: 15_000,
    });
    const patchCountBeforeMutate = patchReplies.length;
    await respPage.getByRole('spinbutton', { name: 'Declared Amount' }).fill('725.00');
    await respPage.getByRole('textbox', { name: 'Summary', exact: true }).click(); // blur to settle engine state
    await expect.poll(() => patchReplies.length, { timeout: 10_000 }).toBeGreaterThan(patchCountBeforeMutate);

    // Verify stale basis moves button back from "Explanation entered" -> "Use explanation" and Sign still refuses until re-explained.
    await respPage.getByRole('button', { name: 'Sign filing' }).click();
    await expect(highAllocRegion.getByRole('button', { name: 'Use explanation' })).toBeVisible({
      timeout: 10_000,
    });

    const patchBeforeReExplain = patchReplies.length;
    await highAllocRegion.locator('textarea').fill('Updated justification for $725.00 allocation');
    await highAllocRegion.getByRole('button', { name: 'Use explanation' }).click();
    await expect(
      highAllocRegion.getByRole('button', { name: 'Explanation entered' }),
    ).toBeVisible();
    await expect.poll(() => patchReplies.length, { timeout: 10_000 }).toBeGreaterThan(patchBeforeReExplain);
    await expect(respPage.getByText('Draft saved.')).toBeVisible({ timeout: 10_000 });

    // First valid Sign succeeds (200).
    const signCountBeforeValid = signReplies.length;
    await respPage.getByRole('button', { name: 'Sign filing' }).click();
    await waitForPostSignDraftSync(respPage, signReplies, draftLoadReplies, signCountBeforeValid);

    // Edit after Sign -> DraftWriter refuses Submit with "Sign this draft before submitting."
    // AND server-side POST /drafts/{id}/submit refuses with 409 until re-signed!
    const patchBeforeEditAfterSign = patchReplies.length;
    await respPage
      .getByRole('textbox', { name: 'Summary', exact: true })
      .fill('Edited FY2026 operational report after first sign');
    await expect.poll(() => patchReplies.length, { timeout: 10_000 }).toBeGreaterThan(patchBeforeEditAfterSign);
    const submitCountBeforeStale = submitReplies.length;
    await respPage.getByRole('button', { name: 'Submit filing' }).click();
    await expect(respPage.getByRole('alert')).toContainText('Sign this draft before submitting.', {
      timeout: 10_000,
    });
    expect(submitReplies.length).toBe(submitCountBeforeStale);

    const editedSavedDraft = patchReplies.at(-1)!.body as {
      draft_id: string;
      draft_version: number;
      canonical_response: Record<string, unknown>;
    };
    const staleSubmitRes = await fetch(
      `${banner.sourceUrl}/drafts/${encodeURIComponent(editedSavedDraft.draft_id)}/submit`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': `stale-submit-${Date.now()}`,
          authorization: `Bearer ${banner.tokens.coordA}`,
          'x-stack-scope-key': banner.scopeA,
        },
        body: JSON.stringify({
          expected_draft_version: editedSavedDraft.draft_version,
          canonical_response: { ...editedSavedDraft.canonical_response, status: 'completed' },
          signing_requested: true,
        }),
      },
    );
    expect(staleSubmitRes.status).toBe(409);

    // Reload the edited draft (clearing the prior in-memory sign/prepare fence) then re-sign & Submit cleanly.
    await respPage.reload();
    await expect(
      respPage.getByRole('textbox', { name: 'Summary', exact: true }),
    ).toHaveValue('Edited FY2026 operational report after first sign', { timeout: 15_000 });
    await expect(
      respPage.locator('.formspec-warning-explanation[data-shape-id="highAllocation"][data-explanation-path="declaredAmount"]')
        .getByRole('button', { name: 'Explanation entered' }),
    ).toBeVisible({ timeout: 10_000 });

    const signCountBeforeResign = signReplies.length;
    await respPage.getByRole('button', { name: 'Sign filing' }).click();
    await waitForPostSignDraftSync(respPage, signReplies, draftLoadReplies, signCountBeforeResign);

    const submitCountBeforeOk = submitReplies.length;
    await respPage.getByRole('button', { name: 'Submit filing' }).click();
    await expect.poll(() => submitReplies.length, { timeout: 10_000 }).toBeGreaterThan(submitCountBeforeOk);
    expect(submitReplies.at(-1)?.status).toBe(200);
    await expect(respPage.locator('.fs-surface-action-banner--submitted')).toBeVisible({
      timeout: 10_000,
    });
    await expect.poll(() => receiptReplies.length, { timeout: 10_000 }).toBeGreaterThan(0);

    const submitPayload = submitReplies.at(-1)!.body as {
      response_id: string;
      response_hash: string;
    };
    const responseId1 = submitPayload.response_id;
    const responseHash1 = submitPayload.response_hash;
    const receiptPayload = receiptReplies.at(-1)!.body as {
      receipt_id?: string;
      response_hash?: string;
      status?: string;
    };
    expect(receiptPayload.receipt_id).toBeTruthy();
    expect(receiptPayload.response_hash).toBe(responseHash1);

    // Submitted banner / receipt ref rendered & hidden extraNote omitted from exact-read canonical response.
    const submittedBanner = respPage.locator('.fs-surface-action-banner--submitted');
    await expect(submittedBanner).toBeVisible({ timeout: 15_000 });
    await expect(submittedBanner.locator('[data-receipt-ref]')).toContainText(responseId1);

    const exactRead1 = await fetch(`${banner.sourceUrl}/responses/exact-read`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${banner.tokens.coordA}`,
        'x-stack-scope-key': banner.scopeA,
      },
      body: JSON.stringify({ responseId: responseId1, responseHash: responseHash1 }),
    });
    expect(exactRead1.status).toBe(200);
    const exactJson1 = (await exactRead1.json()) as {
      canonicalResponse: { id: string; data: Record<string, unknown> };
    };
    const canonicalResponseId1 = exactJson1.canonicalResponse.id;
    expect(exactJson1.canonicalResponse.data.extraNote).toBeUndefined();
    expect(exactJson1.canonicalResponse.data.summary).toBe(
      'Edited FY2026 operational report after first sign',
    );

    // Check form-status tracker displays Filed.
    await respPage.goto(
      `${new URL(respPage.url()).origin}/tests/e2e/fixtures/converged-surface-host.html#/overview/org-a/2026`,
    );
    await expect(
      respPage.locator('.fs-surface-filing__badge[data-filing-status="filed"]'),
    ).toBeVisible({ timeout: 15_000 });
    await respCtx.close();

    // Forward accepted_intake via real backend HTTP endpoints -> WOS Case + Task.
    const forward1 = await forwardIntake(responseId1, responseHash1);
    expect(forward1.caseId).toBeTruthy();
    expect(forward1.taskId).toBeTruthy();
    expect(forward1.responseHash).toBe(responseHash1);
    const caseId1 = forward1.caseId;
    const taskId1 = forward1.taskId!;

    // -------------------------------------------------------------------------
    // Step b: Reviewer Screen (AcceptedResponseReview + Return w/ comment)
    // -------------------------------------------------------------------------
    const reviewerConfig1: ConvergedHostConfig = {
      role: 'reviewer',
      bundle: reviewerBundle,
      sourceUrl: banner.sourceUrl,
      wosUrl: banner.wosUrl,
      scopeKey: banner.scopeA,
      accessToken: banner.tokens.reviewer1,
      formId: banner.formId,
      formVersionId: banner.formVersionId,
      actorId: 'reviewer-1',
      actorName: 'Reviewer 1',
      responseId: responseId1,
      responseHash: responseHash1,
      caseId: caseId1,
      taskId: taskId1,
      handoffId: forward1.handoffId ?? responseId1,
      expectedDefinitionUrl: filingDefinition.url,
      expectedDefinitionVersion: filingDefinition.version,
    };
    const { context: revCtx1, page: revPage1 } = await openConvergedPage(
      browser,
      reviewerConfig1,
      `/review/${encodeURIComponent(caseId1)}`,
    );

    const revReview = revPage1.locator('.fs-response-review');
    await expect(revReview).toBeVisible({ timeout: 20_000 });
    await expect(revReview).toContainText('Alpha Community Services');
    await expect(revReview).toContainText('Edited FY2026 operational report after first sign');
    await expect(revReview).toContainText(canonicalResponseId1);
    await expect(revReview).toContainText('HIDDEN_ANSWERS_OMITTED');

    const taskSubmitReplies1: Array<{ status: number; body: unknown }> = [];
    revPage1.on('response', async (res) => {
      if (res.url().includes('/api/v1/tasks/') && res.url().endsWith('/response')) {
        try {
          taskSubmitReplies1.push({ status: res.status(), body: await res.json() });
        } catch {
          taskSubmitReplies1.push({ status: res.status(), body: await res.text() });
        }
      }
    });

    const returnComment = 'Please clarify line item breakdown for $725.00.';
    await revPage1.getByLabel('Return to state for revision').check();
    await revPage1.getByLabel('Closing review comment').fill(returnComment);
    await revPage1.getByRole('button', { name: 'Submit federal review decision' }).click();

    await expect.poll(() => taskSubmitReplies1.length, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(taskSubmitReplies1[0]?.status).toBe(200);
    await revCtx1.close();

    // -------------------------------------------------------------------------
    // Step c: Respondent Revision & Resubmit -> Reviewer Acceptance
    // -------------------------------------------------------------------------
    const { context: revRespCtx, page: revRespPage } = await openConvergedPage(
      browser,
      respConfig,
      '/overview/org-a/2026',
    );
    await expect(
      revRespPage.locator('.fs-surface-filing__badge[data-filing-status="returned"]'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(revRespPage.locator('.fs-surface-filing__comment')).toContainText(returnComment);

    await revRespPage.getByRole('link', { name: /Periodic Organization Filing/i }).click();
    const reviseBtn = revRespPage.getByRole('button', { name: 'Revise filing' });
    const returnedBanner = revRespPage.locator('.fs-surface-filing-banner[data-filing-status="returned"]');
    await expect(returnedBanner.or(reviseBtn)).toBeVisible({ timeout: 15_000 });
    if (await reviseBtn.isVisible()) {
      await reviseBtn.click();
    }

    await expect(returnedBanner).toBeVisible({ timeout: 15_000 });
    await expect(returnedBanner).toContainText(returnComment);

    let revHttpSeq = 0;
    const patchReplies2: Array<{ status: number; body: unknown }> = [];
    const draftLoadReplies2: Array<{ seq: number; status: number }> = [];
    const signReplies2: Array<{ seq: number; status: number; body: unknown }> = [];
    const submitReplies2: Array<{ status: number; body: unknown }> = [];
    revRespPage.on('response', async (res) => {
      const seq = ++revHttpSeq;
      const url = res.url();
      const method = res.request().method();
      if (url.includes('/runtime/forms/') && url.endsWith('/drafts') && method === 'POST') {
        await res.text().catch(() => '');
        draftLoadReplies2.push({ seq, status: res.status() });
      } else if (url.includes('/drafts/') && method === 'PATCH') {
        patchReplies2.push({ status: res.status(), body: await res.json().catch(() => null) });
      } else if (url.endsWith('/sign') && method === 'POST') {
        signReplies2.push({ seq, status: res.status(), body: await res.json().catch(() => null) });
      } else if (url.endsWith('/submit') && method === 'POST') {
        submitReplies2.push({ status: res.status(), body: await res.json().catch(() => null) });
      }
    });

    const patch2BeforeEdit = patchReplies2.length;
    await revRespPage
      .getByRole('textbox', { name: 'Summary', exact: true })
      .fill('Revised FY2026 report with itemized breakdown');
    const revAllocRegion = revRespPage.locator(
      '.formspec-warning-explanation[data-shape-id="highAllocation"][data-explanation-path="declaredAmount"]',
    );
    if (await revAllocRegion.isVisible()) {
      const btn = revAllocRegion.getByRole('button', { name: 'Use explanation' });
      if (await btn.isVisible()) {
        await revAllocRegion.locator('textarea').fill('Itemized breakdown included per review');
        await btn.click();
      }
    }
    await expect.poll(() => patchReplies2.length, { timeout: 10_000 }).toBeGreaterThan(patch2BeforeEdit);
    await expect(revRespPage.getByText('Draft saved.')).toBeVisible({ timeout: 10_000 });

    const signCountBeforeReviseSign = signReplies2.length;
    await revRespPage.getByRole('button', { name: 'Sign filing' }).click();
    await waitForPostSignDraftSync(
      revRespPage,
      signReplies2,
      draftLoadReplies2,
      signCountBeforeReviseSign,
    );

    await revRespPage.getByRole('button', { name: 'Submit filing' }).click();
    await expect.poll(() => submitReplies2.length, { timeout: 10_000 }).toBeGreaterThan(0);
    expect(submitReplies2.at(-1)?.status).toBe(200);
    await expect(revRespPage.locator('.fs-surface-action-banner--submitted')).toBeVisible({
      timeout: 10_000,
    });

    const submitPayload2 = submitReplies2.at(-1)!.body as {
      response_id: string;
      response_hash: string;
    };
    const responseId2 = submitPayload2.response_id;
    const responseHash2 = submitPayload2.response_hash;
    expect(responseId2).not.toBe(responseId1);
    await revRespCtx.close();

    // Forward revised intake -> WOS Case 2 + Task 2.
    const forward2 = await forwardIntake(responseId2, responseHash2);
    expect(forward2.caseId).toBeTruthy();
    expect(forward2.taskId).toBeTruthy();
    expect(forward2.responseHash).toBe(responseHash2);
    const caseId2 = forward2.caseId;
    const taskId2 = forward2.taskId!;

    // Reviewer accepts revised filing.
    const reviewerConfig2: ConvergedHostConfig = {
      ...reviewerConfig1,
      responseId: responseId2,
      responseHash: responseHash2,
      caseId: caseId2,
      taskId: taskId2,
      handoffId: forward2.handoffId ?? responseId2,
    };
    const { context: revCtx2, page: revPage2 } = await openConvergedPage(
      browser,
      reviewerConfig2,
      `/review/${encodeURIComponent(caseId2)}`,
    );

    const revReview2 = revPage2.locator('.fs-response-review');
    await expect(revReview2).toBeVisible({ timeout: 20_000 });
    await expect(revReview2).toContainText('Revised FY2026 report with itemized breakdown');

    const taskSubmitReplies2: Array<{ status: number; body: unknown }> = [];
    revPage2.on('response', async (res) => {
      if (res.url().includes('/api/v1/tasks/') && res.url().endsWith('/response')) {
        taskSubmitReplies2.push({
          status: res.status(),
          body: await res.json().catch(() => null),
        });
      }
    });

    const acceptComment = 'Accepted after itemized breakdown verification.';
    await revPage2.getByLabel('Accept filing').check();
    await revPage2.getByLabel('Closing review comment').fill(acceptComment);
    await revPage2.getByRole('button', { name: 'Submit federal review decision' }).click();
    await expect.poll(() => taskSubmitReplies2.length, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(taskSubmitReplies2[0]?.status).toBe(200);
    await revCtx2.close();

    // Respondent tracker now displays Accepted + acceptComment!
    const { context: finalRespCtx, page: finalRespPage } = await openConvergedPage(
      browser,
      respConfig,
      '/overview/org-a/2026',
    );
    await expect(
      finalRespPage.locator('.fs-surface-filing__badge[data-filing-status="accepted"]'),
    ).toBeVisible({ timeout: 20_000 });
    await expect(finalRespPage.locator('.fs-surface-filing__comment')).toContainText(acceptComment);
    await finalRespCtx.close();

    // -------------------------------------------------------------------------
    // Step d: Negative Security & Integrity Gates (Fail-Closed in Browser)
    // -------------------------------------------------------------------------
    // 1. outsider fails closed on reviewer exact-read / pinned-records/read (403)
    const outsiderStatuses: number[] = [];
    const { context: outsiderCtx, page: outsiderPage } = await openConvergedPage(
      browser,
      {
        ...reviewerConfig2,
        accessToken: banner.tokens.outsider,
        actorId: 'outsider',
      },
      `/review/${encodeURIComponent(caseId2)}`,
      (res) => {
        if (res.url().includes('/pinned-records/read') || res.url().includes('/responses/exact-read')) {
          outsiderStatuses.push(res.status());
        }
      },
    );
    await expect
      .poll(() => outsiderStatuses.length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(outsiderStatuses.every((s) => s === 403)).toBe(true);
    await expect(
      outsiderPage.getByText('This part of the page cannot load the information it needs.'),
    ).toBeVisible();
    await expect(outsiderPage.locator('.fs-response-review')).toHaveCount(0);
    await expect(outsiderPage.locator('body')).not.toContainText(
      'Revised FY2026 report with itemized breakdown',
    );
    await outsiderCtx.close();

    // 2. Cross-org staff-b in scopeA fails closed when reading org-a tracker / exact-read
    const staffBProgressReplies: number[] = [];
    const { context: staffBCtx, page: staffBPage } = await openConvergedPage(
      browser,
      {
        ...respConfig,
        accessToken: banner.tokens.staffB,
        actorId: 'staff-b',
      },
      '/overview/org-a/2026',
      (res) => {
        if (res.url().endsWith('/drafts/progress')) {
          staffBProgressReplies.push(res.status());
        }
      },
    );
    await expect
      .poll(() => staffBProgressReplies.length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    await expect(staffBPage.locator('body')).not.toContainText(
      'Revised FY2026 report with itemized breakdown',
    );
    await expect(staffBPage.locator('body')).not.toContainText(acceptComment);
    await expect(staffBPage.locator('body')).not.toContainText(responseId2);
    await staffBCtx.close();

    // 3. Cross-scope scopeB token/header fails closed with zero scopeA leakage
    const scopeBStatuses: number[] = [];
    const { context: scopeBCtx, page: scopeBPage } = await openConvergedPage(
      browser,
      {
        ...reviewerConfig2,
        scopeKey: banner.scopeB,
      },
      `/review/${encodeURIComponent(caseId2)}`,
      (res) => {
        if (res.url().includes('/pinned-records/read')) {
          scopeBStatuses.push(res.status());
        }
      },
    );
    await expect
      .poll(() => scopeBStatuses.length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(scopeBStatuses.every((s) => s === 400 || s === 401 || s === 403 || s === 404)).toBe(true);
    await expect(
      scopeBPage.getByText('This part of the page cannot load the information it needs.'),
    ).toBeVisible();
    await expect(scopeBPage.locator('.fs-response-review')).toHaveCount(0);
    await expect(scopeBPage.locator('body')).not.toContainText(
      'Revised FY2026 report with itemized breakdown',
    );
    await scopeBCtx.close();

    // 4. Superseded responseId_1 against caseId_2 fails closed
    const supersededStatuses: number[] = [];
    const { context: supersededCtx, page: supersededPage } = await openConvergedPage(
      browser,
      {
        ...reviewerConfig2,
        responseId: responseId1,
        responseHash: responseHash1,
      },
      `/review/${encodeURIComponent(caseId2)}`,
      (res) => {
        if (res.url().includes('/pinned-records/read')) {
          supersededStatuses.push(res.status());
        }
      },
    );
    await expect
      .poll(() => supersededStatuses.length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(supersededStatuses.some((s) => s === 404 || s === 409)).toBe(true);
    await expect(
      supersededPage.getByText('This part of the page cannot load the information it needs.'),
    ).toBeVisible();
    await expect(supersededPage.locator('.fs-response-review')).toHaveCount(0);
    await expect(supersededPage.locator('body')).not.toContainText(
      'Edited FY2026 operational report after first sign',
    );
    await supersededCtx.close();

    // 5. Mismatched responseHash fails closed (409) and never renders response content
    const badHashStatuses: number[] = [];
    const { context: badHashCtx, page: badHashPage } = await openConvergedPage(
      browser,
      {
        ...reviewerConfig2,
        responseHashOverride: `sha256:${'0'.repeat(64)}`,
      },
      `/review/${encodeURIComponent(caseId2)}`,
      (res) => {
        if (res.url().includes('/pinned-records/read')) {
          badHashStatuses.push(res.status());
        }
      },
    );
    await expect
      .poll(() => badHashStatuses.length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(badHashStatuses.some((s) => s === 409)).toBe(true);
    await expect(
      badHashPage.getByText('This part of the page cannot load the information it needs.'),
    ).toBeVisible();
    await expect(badHashPage.locator('.fs-response-review')).toHaveCount(0);
    await expect(badHashPage.locator('body')).not.toContainText(
      'Revised FY2026 report with itemized breakdown',
    );
    await badHashCtx.close();
  });
});
