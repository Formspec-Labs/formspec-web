import type {
  NotificationChannel,
  NotificationDelivery,
  NotificationDeliveryCapabilities,
  NotificationDeliveryRecord,
  NotificationDeliveryState,
  NotificationMessage,
  NotificationOutboxIntent,
  ResponseNotificationAudit,
} from '../../ports/notification-delivery.ts';
import { assertUuidV7IdempotencyKey } from '../../shared/idempotency-key.ts';
import { isRecord } from '../../shared/is-record.ts';
import { HttpAdapterError, HttpClient, type HttpClientConfig } from './http-client.ts';

export interface HttpNotificationDeliveryConfig extends HttpClientConfig {
  /** Channel capabilities declared to callers; defaults to `{ email: 'real' }`. */
  readonly capabilities?: NotificationDeliveryCapabilities;
}

/**
 * Durable outbox-backed HTTP NotificationDelivery adapter for `formspec-server`.
 *
 * Queues pre-rendered notifications idempotently through `POST /notifications`
 * with UUIDv7 `Idempotency-Key` deduplication and exposes truthful outbox status
 * and failure visibility via `GET /notifications/{notification_id}` and
 * `GET /responses/{response_id}/notification-audit`.
 */
export class HttpNotificationDelivery implements NotificationDelivery {
  readonly capabilities: NotificationDeliveryCapabilities;
  private readonly client: HttpClient;

  constructor(config: HttpNotificationDeliveryConfig) {
    this.client = new HttpClient(config);
    this.capabilities = config.capabilities ?? { email: 'real' };
  }

  async send(message: NotificationMessage, idempotencyKey: string): Promise<void> {
    await this.queue(message, idempotencyKey);
  }

  async queue(
    message: NotificationMessage,
    idempotencyKey: string,
  ): Promise<NotificationDeliveryRecord> {
    assertUuidV7IdempotencyKey(idempotencyKey);
    const body: Record<string, unknown> = {
      channel: message.channel,
      to: message.to,
      body: message.body,
      ...(message.subject !== undefined ? { subject: message.subject } : {}),
      ...(message.event !== undefined ? { event: message.event } : {}),
      ...(message.responseId !== undefined ? { response_id: message.responseId } : {}),
      ...(message.extensions !== undefined ? { extensions: message.extensions } : {}),
    };
    const raw = await this.client.postJson<unknown>('/notifications', body, {
      idempotencyKey,
      requireNoStore: true,
    });
    return parseNotificationDeliveryRecord(raw);
  }

  async getStatus(notificationId: string): Promise<NotificationDeliveryRecord | null> {
    const trimmed = notificationId.trim();
    if (!trimmed) {
      throw new Error('notificationId must be a non-empty string');
    }
    try {
      const raw = await this.client.getJson<unknown>(
        `/notifications/${encodeURIComponent(trimmed)}`,
        { requireNoStore: true },
      );
      return parseNotificationDeliveryRecord(raw);
    } catch (error) {
      if (error instanceof HttpAdapterError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  async getResponseAudit(responseId: string): Promise<ResponseNotificationAudit | null> {
    const trimmed = responseId.trim();
    if (!trimmed) {
      throw new Error('responseId must be a non-empty string');
    }
    try {
      const raw = await this.client.getJson<unknown>(
        `/responses/${encodeURIComponent(trimmed)}/notification-audit`,
        { requireNoStore: true },
      );
      return parseResponseNotificationAudit(raw);
    } catch (error) {
      if (error instanceof HttpAdapterError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }
}

export function createHttpNotificationDelivery(
  config: HttpNotificationDeliveryConfig,
): HttpNotificationDelivery {
  return new HttpNotificationDelivery(config);
}

function parseDeliveryState(value: unknown, field: string): NotificationDeliveryState {
  switch (value) {
    case 'queued':
    case 'in_progress':
    case 'retrying':
    case 'delivered':
    case 'failed':
    case 'suppressed':
      return value;
    case 'in-progress':
      return 'in_progress';
    default:
      throw new Error(`Unsupported notification ${field}: ${String(value)}`);
  }
}

function parseNotificationChannel(value: unknown): NotificationChannel {
  switch (value) {
    case 'email':
    case 'sms':
    case 'push':
      return value;
    default:
      throw new Error(`Unsupported notification channel: ${String(value)}`);
  }
}

function parseNotificationDeliveryRecord(raw: unknown): NotificationDeliveryRecord {
  if (!isRecord(raw)) {
    throw new Error('Notification delivery response must be a JSON object');
  }
  if (
    typeof raw.notification_id !== 'string' ||
    typeof raw.outbox_job_id !== 'string' ||
    typeof raw.idempotency_key !== 'string' ||
    typeof raw.attempt_count !== 'number' ||
    !Number.isInteger(raw.attempt_count) ||
    raw.attempt_count < 0
  ) {
    throw new Error('Notification delivery response is missing required outbox fields');
  }
  return {
    notificationId: raw.notification_id,
    outboxJobId: raw.outbox_job_id,
    idempotencyKey: raw.idempotency_key,
    channel: parseNotificationChannel(raw.channel),
    status: parseDeliveryState(raw.status, 'status'),
    attemptCount: raw.attempt_count,
    ...(typeof raw.last_error === 'string' ? { lastError: raw.last_error } : {}),
    ...(typeof raw.event === 'string' ? { event: raw.event } : {}),
  };
}

function parseResponseNotificationAudit(raw: unknown): ResponseNotificationAudit {
  if (!isRecord(raw)) {
    throw new Error('Notification audit response must be a JSON object');
  }
  if (
    typeof raw.response_id !== 'string' ||
    typeof raw.delivery_state !== 'string' ||
    typeof raw.subprocessor_tier !== 'string' ||
    !Array.isArray(raw.audit_events) ||
    !Array.isArray(raw.outbox_intents)
  ) {
    throw new Error('Notification audit response is missing required fields');
  }
  const deliveryState: NotificationDeliveryState | 'missing' =
    raw.delivery_state === 'missing'
      ? 'missing'
      : parseDeliveryState(raw.delivery_state, 'delivery_state');
  const auditEvents = raw.audit_events.map((event) => {
    if (typeof event !== 'string') {
      throw new Error('Notification audit event entries must be strings');
    }
    return event;
  });
  const outboxIntents: NotificationOutboxIntent[] = raw.outbox_intents.map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.outbox_job_id !== 'string' ||
      typeof entry.intent_type !== 'string' ||
      typeof entry.status !== 'string' ||
      typeof entry.dedupe_key !== 'string' ||
      typeof entry.attempt_count !== 'number' ||
      !Number.isInteger(entry.attempt_count) ||
      entry.attempt_count < 0
    ) {
      throw new Error('Notification audit outbox intent entry is malformed');
    }
    return {
      outboxJobId: entry.outbox_job_id,
      intentType: entry.intent_type,
      status: entry.status,
      deliveryState: parseDeliveryState(entry.delivery_state, 'delivery_state'),
      dedupeKey: entry.dedupe_key,
      attemptCount: entry.attempt_count,
      ...(typeof entry.last_error === 'string' ? { lastError: entry.last_error } : {}),
      ...(typeof entry.channel === 'string' ? { channel: entry.channel } : {}),
      ...(typeof entry.event === 'string' ? { event: entry.event } : {}),
    };
  });
  return {
    responseId: raw.response_id,
    deliveryState,
    subprocessorTier: raw.subprocessor_tier,
    auditEvents,
    outboxIntents,
  };
}
