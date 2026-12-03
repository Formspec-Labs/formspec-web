import type { NotificationDeliveryState } from '../../ports/notification-delivery.ts';
import { assertUuidV7IdempotencyKey } from '../../shared/idempotency-key.ts';
import { isRecord } from '../../shared/is-record.ts';
import { HttpClient, type HttpClientConfig } from './http-client.ts';

export type WosNotificationDeliveryChannel = 'in-app' | 'email' | 'sms' | 'push';

export interface WosNotificationDeliveryStatus {
  readonly state: NotificationDeliveryState;
  readonly channel: WosNotificationDeliveryChannel;
  readonly attemptCount: number;
  readonly outboxJobId?: string;
  readonly lastAttemptAt?: string;
  readonly nextAttemptAt?: string;
  readonly deliveredAt?: string;
  readonly lastError?: string;
}

export interface WosLifecycleNotification {
  readonly id: string;
  readonly type: string;
  readonly severity: 'info' | 'success' | 'warning' | 'critical';
  readonly status: 'unread' | 'read' | 'archived' | 'dismissed';
  readonly source: string;
  readonly title: string;
  readonly body: string;
  readonly createdAt: string;
  readonly readAt?: string;
  readonly actorRef?: string;
  readonly processId?: string;
  readonly taskId?: string;
  readonly delivery?: WosNotificationDeliveryStatus;
}

export interface WosNotificationPage {
  readonly items: readonly WosLifecycleNotification[];
  readonly hasMore: boolean;
  readonly cursor?: string;
}

export interface WosUnreadCount {
  readonly count: number;
  readonly asOf: string;
}

export interface WosNotificationListOptions {
  readonly includeRead?: boolean;
  readonly cursor?: string;
  readonly limit?: number;
}

export type HttpWosNotificationsConfig = HttpClientConfig;

/**
 * Domain-neutral HTTP client for WOS notification feed endpoints
 * (`/api/v1/notifications`, `/api/v1/notifications/unread-count`,
 * `/api/v1/notifications/{id}/read`), preserving truthful outbox delivery status.
 */
export class HttpWosNotificationsClient {
  private readonly client: HttpClient;

  constructor(config: HttpWosNotificationsConfig) {
    this.client = new HttpClient(config);
  }

  async list(options: WosNotificationListOptions = {}): Promise<WosNotificationPage> {
    const params = new URLSearchParams();
    if (options.includeRead !== undefined) {
      params.set('includeRead', String(options.includeRead));
    }
    if (options.cursor !== undefined) {
      params.set('cursor', options.cursor);
    }
    if (options.limit !== undefined) {
      params.set('limit', String(options.limit));
    }
    const query = params.toString();
    const path = query ? `/api/v1/notifications?${query}` : '/api/v1/notifications';
    const raw = await this.client.getJson<unknown>(path, { requireNoStore: true });
    return parseNotificationPage(raw);
  }

  async unreadCount(): Promise<WosUnreadCount> {
    const raw = await this.client.getJson<unknown>('/api/v1/notifications/unread-count', {
      requireNoStore: true,
    });
    if (
      !isRecord(raw) ||
      typeof raw.count !== 'number' ||
      !Number.isInteger(raw.count) ||
      raw.count < 0 ||
      typeof raw.asOf !== 'string'
    ) {
      throw new Error('WOS unread-count response is malformed');
    }
    return { count: raw.count, asOf: raw.asOf };
  }

  async markRead(
    notificationId: string,
    idempotencyKey: string,
    readAt?: string,
  ): Promise<void> {
    assertUuidV7IdempotencyKey(idempotencyKey);
    const trimmed = notificationId.trim();
    if (!trimmed) {
      throw new Error('notificationId must be a non-empty string');
    }
    await this.client.postJson<unknown>(
      `/api/v1/notifications/${encodeURIComponent(trimmed)}/read`,
      readAt ? { readAt } : {},
      { idempotencyKey, requireJson: false, requireNoStore: true },
    );
  }
}

export function createHttpWosNotificationsClient(
  config: HttpWosNotificationsConfig,
): HttpWosNotificationsClient {
  return new HttpWosNotificationsClient(config);
}

function parseNotificationPage(raw: unknown): WosNotificationPage {
  if (!isRecord(raw) || !Array.isArray(raw.items) || typeof raw.hasMore !== 'boolean') {
    throw new Error('WOS notification page response is malformed');
  }
  return {
    items: raw.items.map(parseNotificationItem),
    hasMore: raw.hasMore,
    ...(typeof raw.cursor === 'string' ? { cursor: raw.cursor } : {}),
  };
}

function parseSeverity(value: unknown): WosLifecycleNotification['severity'] {
  switch (value) {
    case 'info':
    case 'success':
    case 'warning':
    case 'critical':
      return value;
    default:
      throw new Error(`Unsupported WOS notification severity: ${String(value)}`);
  }
}

function parseItemStatus(value: unknown): WosLifecycleNotification['status'] {
  switch (value) {
    case 'unread':
    case 'read':
    case 'archived':
    case 'dismissed':
      return value;
    default:
      throw new Error(`Unsupported WOS notification status: ${String(value)}`);
  }
}

function parseDeliveryChannel(value: unknown): WosNotificationDeliveryChannel {
  switch (value) {
    case 'in-app':
    case 'email':
    case 'sms':
    case 'push':
      return value;
    default:
      throw new Error(`Unsupported WOS notification delivery channel: ${String(value)}`);
  }
}

function parseDeliveryState(value: unknown): NotificationDeliveryState {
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
      throw new Error(`Unsupported WOS notification delivery state: ${String(value)}`);
  }
}

function parseNotificationItem(raw: unknown): WosLifecycleNotification {
  if (
    !isRecord(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.type !== 'string' ||
    typeof raw.source !== 'string' ||
    typeof raw.title !== 'string' ||
    typeof raw.body !== 'string' ||
    typeof raw.createdAt !== 'string'
  ) {
    throw new Error('WOS notification item is malformed');
  }
  return {
    id: raw.id,
    type: raw.type,
    severity: parseSeverity(raw.severity),
    status: parseItemStatus(raw.status),
    source: raw.source,
    title: raw.title,
    body: raw.body,
    createdAt: raw.createdAt,
    ...(typeof raw.readAt === 'string' ? { readAt: raw.readAt } : {}),
    ...(typeof raw.actorRef === 'string' ? { actorRef: raw.actorRef } : {}),
    ...(typeof raw.processId === 'string' ? { processId: raw.processId } : {}),
    ...(typeof raw.taskId === 'string' ? { taskId: raw.taskId } : {}),
    ...(raw.delivery !== undefined ? { delivery: parseDeliveryStatus(raw.delivery) } : {}),
  };
}

function parseDeliveryStatus(raw: unknown): WosNotificationDeliveryStatus {
  if (
    !isRecord(raw) ||
    typeof raw.attemptCount !== 'number' ||
    !Number.isInteger(raw.attemptCount) ||
    raw.attemptCount < 0
  ) {
    throw new Error('WOS notification delivery status is malformed');
  }
  return {
    state: parseDeliveryState(raw.state),
    channel: parseDeliveryChannel(raw.channel),
    attemptCount: raw.attemptCount,
    ...(typeof raw.outboxJobId === 'string' ? { outboxJobId: raw.outboxJobId } : {}),
    ...(typeof raw.lastAttemptAt === 'string' ? { lastAttemptAt: raw.lastAttemptAt } : {}),
    ...(typeof raw.nextAttemptAt === 'string' ? { nextAttemptAt: raw.nextAttemptAt } : {}),
    ...(typeof raw.deliveredAt === 'string' ? { deliveredAt: raw.deliveredAt } : {}),
    ...(typeof raw.lastError === 'string' ? { lastError: raw.lastError } : {}),
  };
}
