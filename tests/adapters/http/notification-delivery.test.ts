import { describe, expect, it } from 'vitest';
import {
  HttpNotificationDelivery,
  HttpWosNotificationsClient,
  HttpAdapterError,
} from '../../../src/adapters/http/index.ts';
import { resolveActiveConfig } from '../../../src/config/runtime.ts';
import { createDefaultComposition } from '../../../src/composition/default.ts';
import { departmentAppProfile, publicPortalProfile } from '../../../src/profiles/profiles.ts';
import { generateIdempotencyKey } from '../../../src/shared/idempotency-key.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';

const TEST_SCOPE_KEY = parseScopeKey('a'.repeat(64));
const OTHER_SCOPE_KEY = parseScopeKey('b'.repeat(64));

describe('durable outbox notification profiles and composition', () => {
  it('replaces stub notificationDelivery with outbox on reference profiles', () => {
    expect(departmentAppProfile.ports.notificationDelivery).toBe('outbox');
    expect(publicPortalProfile.ports.notificationDelivery).toBe('outbox');
  });

  it('wires HttpNotificationDelivery by default when formspecServerUrl is configured', () => {
    const config = resolveActiveConfig(publicPortalProfile, {
      formspecServerUrl: 'https://source.example.test',
      scopeKey: TEST_SCOPE_KEY,
    });
    expect(config.ports.notificationDelivery).toBe('outbox');

    const composition = createDefaultComposition(config, {
      initialDefinitionUrl: 'formspec://example/filing',
      fetchImpl: async () =>
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        }),
    });
    expect(composition.notificationDelivery).toBeInstanceOf(HttpNotificationDelivery);
    expect(composition.notificationDelivery?.capabilities?.email).toBe('real');
  });
});

describe('HttpNotificationDelivery', () => {
  it('queues idempotently and surfaces truthful retry and failure visibility', async () => {
    const requests: Array<{ url: string; method: string; key: string | null; scope: string | null }> = [];
    const adapter = new HttpNotificationDelivery({
      baseUrl: 'https://source.example.test',
      scopeKey: TEST_SCOPE_KEY,
      accessToken: 'bearer-token',
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const headers = new Headers(init?.headers);
        requests.push({
          url,
          method,
          key: headers.get('Idempotency-Key'),
          scope: headers.get('x-stack-scope-key'),
        });
        if (method === 'POST' && url.endsWith('/notifications')) {
          return new Response(
            JSON.stringify({
              notification_id: 'notif_01',
              outbox_job_id: 'outbox_01',
              idempotency_key: headers.get('Idempotency-Key'),
              channel: 'email',
              event: 'filing-submitted',
              status: 'queued',
              attempt_count: 0,
            }),
            {
              status: 202,
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            },
          );
        }
        if (method === 'GET' && url.endsWith('/notifications/notif_01')) {
          return new Response(
            JSON.stringify({
              notification_id: 'notif_01',
              outbox_job_id: 'outbox_01',
              idempotency_key: 'key-1',
              channel: 'email',
              event: 'filing-submitted',
              status: 'retrying',
              attempt_count: 2,
              last_error: 'smtp relay temporarily unavailable',
            }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            },
          );
        }
        if (method === 'GET' && url.endsWith('/responses/resp_01/notification-audit')) {
          return new Response(
            JSON.stringify({
              response_id: 'resp_01',
              delivery_state: 'failed',
              subprocessor_tier: 'email',
              audit_events: ['notification.respondent'],
              outbox_intents: [
                {
                  outbox_job_id: 'outbox_resp_01',
                  intent_type: 'notification.respondent',
                  status: 'dead_letter',
                  delivery_state: 'failed',
                  dedupe_key: 'resp_01:notification.respondent',
                  attempt_count: 5,
                  last_error: 'recipient mailbox rejected',
                  channel: 'email',
                  event: 'response.accepted',
                },
              ],
            }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            },
          );
        }
        return new Response(JSON.stringify({ title: 'Not Found', status: 404 }), {
          status: 404,
          headers: { 'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store' },
        });
      },
    });

    const key = generateIdempotencyKey();
    const queued = await adapter.queue(
      {
        channel: 'email',
        to: 'respondent@example.test',
        subject: 'Filing submitted',
        body: 'Your filing was received.',
        event: 'filing-submitted',
        responseId: 'resp_01',
      },
      key,
    );
    expect(queued).toEqual({
      notificationId: 'notif_01',
      outboxJobId: 'outbox_01',
      idempotencyKey: key,
      channel: 'email',
      event: 'filing-submitted',
      status: 'queued',
      attemptCount: 0,
    });
    expect(requests[0]?.scope).toBe(TEST_SCOPE_KEY);

    const status = await adapter.getStatus('notif_01');
    expect(status?.status).toBe('retrying');
    expect(status?.attemptCount).toBe(2);
    expect(status?.lastError).toBe('smtp relay temporarily unavailable');

    const audit = await adapter.getResponseAudit('resp_01');
    expect(audit?.deliveryState).toBe('failed');
    expect(audit?.outboxIntents[0]?.attemptCount).toBe(5);
    expect(audit?.outboxIntents[0]?.lastError).toBe('recipient mailbox rejected');
  });

  it('suppresses cross-scope lookups as null on 404 and propagates 403 fail-closed', async () => {
    const adapter = new HttpNotificationDelivery({
      baseUrl: 'https://source.example.test',
      scopeKey: OTHER_SCOPE_KEY,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/notifications/notif_foreign')) {
          return new Response(JSON.stringify({ title: 'Not Found', status: 404 }), {
            status: 404,
            headers: { 'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store' },
          });
        }
        return new Response(JSON.stringify({ title: 'Forbidden', status: 403 }), {
          status: 403,
          headers: { 'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store' },
        });
      },
    });

    expect(await adapter.getStatus('notif_foreign')).toBeNull();
    await expect(
      adapter.queue(
        { channel: 'email', to: 'user@example.test', body: 'Denied cross-scope' },
        generateIdempotencyKey(),
      ),
    ).rejects.toBeInstanceOf(HttpAdapterError);
  });
});

describe('HttpWosNotificationsClient', () => {
  it('reads lifecycle notifications with truthful delivery status and marks read idempotently', async () => {
    let markReadKey: string | null = null;
    const client = new HttpWosNotificationsClient({
      baseUrl: 'https://wos.example.test',
      scopeKey: TEST_SCOPE_KEY,
      accessToken: 'staff-token',
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (method === 'GET' && url.includes('/api/v1/notifications?')) {
          return new Response(
            JSON.stringify({
              items: [
                {
                  id: 'urn:wos:tenant-example_x-wos-notification_01m8qf874behr99sm8769qgark',
                  type: 'filing-returned',
                  severity: 'warning',
                  status: 'unread',
                  source: 'workflow',
                  title: 'Filing returned for revision',
                  body: 'Clarify section 2 totals.',
                  createdAt: '2026-12-03T12:00:00Z',
                  delivery: {
                    state: 'retrying',
                    channel: 'email',
                    outboxJobId: 'outbox_01m8qf874behr99sm8769qgark',
                    attemptCount: 1,
                    nextAttemptAt: '2026-12-03T12:05:00Z',
                    lastError: 'relay timeout',
                  },
                },
              ],
              hasMore: false,
            }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            },
          );
        }
        if (method === 'GET' && url.endsWith('/api/v1/notifications/unread-count')) {
          return new Response(
            JSON.stringify({ count: 1, asOf: '2026-12-03T12:01:00Z' }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            },
          );
        }
        if (method === 'POST' && url.endsWith('/read')) {
          markReadKey = new Headers(init?.headers).get('Idempotency-Key');
          return new Response(null, {
            status: 204,
            headers: { 'Cache-Control': 'no-store' },
          });
        }
        return new Response(null, { status: 404 });
      },
    });

    const page = await client.list({ includeRead: false, limit: 20 });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.type).toBe('filing-returned');
    expect(page.items[0]?.delivery?.state).toBe('retrying');
    expect(page.items[0]?.delivery?.attemptCount).toBe(1);
    expect(page.items[0]?.delivery?.lastError).toBe('relay timeout');

    const unread = await client.unreadCount();
    expect(unread.count).toBe(1);

    const key = generateIdempotencyKey();
    await client.markRead(page.items[0]!.id, key);
    expect(markReadKey).toBe(key);

    await expect(client.markRead(page.items[0]!.id, 'not-a-uuid')).rejects.toThrow();
  });
});
