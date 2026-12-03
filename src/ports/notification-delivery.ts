/**
 * NotificationDelivery port — web ADR-0009 §MVP port inventory.
 *
 * Transport only. Opaque to formspec-web. Does NOT shape templates,
 * audience, or delivery semantics — template authoring lives upstream
 * (e.g., `work-spec/schemas/sidecars/wos-delivery.schema.json#/$defs/NotificationsBlock`
 * for the formspec-stack composition).
 *
 * Cross-port composition (web ADR-0009 §Composition lifecycle): adapters
 * that need to send messages (e.g., `MagicLinkAdapter` of `IdentityProvider`)
 * consume this port via constructor injection from the composition root.
 *
 * Conformance invariant: idempotency-key dedup; the same `idempotencyKey`
 * passed twice MUST NOT result in two deliveries.
 */

export type NotificationChannel = 'email' | 'sms' | 'push';
export type NotificationDeliveryCapability = 'real' | 'test';
export type NotificationDeliveryCapabilities = Partial<
  Record<NotificationChannel, NotificationDeliveryCapability>
>;

/** Truthful outbox delivery state reported by durable notification adapters. */
export type NotificationDeliveryState =
  | 'queued'
  | 'in_progress'
  | 'retrying'
  | 'delivered'
  | 'failed'
  | 'suppressed';

/** Closed domain-neutral lifecycle notification event names. */
export type NotificationLifecycleEvent =
  | 'filing-submitted'
  | 'filing-returned'
  | 'filing-accepted'
  | 'filing-reopened'
  | 'official-designated';

export interface NotificationMessage {
  channel: NotificationChannel;
  /** Channel-specific addressee (email, phone, push token). */
  to: string;
  /** Pre-rendered subject (channel may ignore — e.g., SMS). */
  subject?: string;
  /** Pre-rendered body. */
  body: string;
  /** Optional lifecycle event classifier (e.g., `filing-submitted`). */
  event?: string;
  /** Optional scoped response identifier associated with the notification. */
  responseId?: string;
  /** Channel-specific extension fields (e.g., HTML body for email). */
  extensions?: Record<string, unknown>;
}

/** Truthful delivery status record backed by a durable outbox job. */
export interface NotificationDeliveryRecord {
  readonly notificationId: string;
  readonly outboxJobId: string;
  readonly idempotencyKey: string;
  readonly channel: NotificationChannel;
  readonly status: NotificationDeliveryState;
  readonly attemptCount: number;
  readonly lastError?: string;
  readonly event?: string;
}

/** Truthful per-intent entry from a response notification audit view. */
export interface NotificationOutboxIntent {
  readonly outboxJobId: string;
  readonly intentType: string;
  readonly status: string;
  readonly deliveryState: NotificationDeliveryState;
  readonly dedupeKey: string;
  readonly attemptCount: number;
  readonly lastError?: string;
  readonly channel?: string;
  readonly event?: string;
}

/** Truthful aggregate notification audit for one filed response. */
export interface ResponseNotificationAudit {
  readonly responseId: string;
  readonly deliveryState: NotificationDeliveryState | 'missing';
  readonly subprocessorTier: string;
  readonly auditEvents: readonly string[];
  readonly outboxIntents: readonly NotificationOutboxIntent[];
}

export interface NotificationDelivery {
  /**
   * Channel capability provenance. UI may only claim respondent-visible
   * delivery for channels marked `real`; `test` covers no-op/capture stubs.
   */
  readonly capabilities?: NotificationDeliveryCapabilities;
  /**
   * Send a pre-rendered message.
   *
   * `idempotencyKey` enables dedup at the transport layer (per
   * stack-common-idempotency conventions — queue EXT-14). Same key, same
   * message → single delivery; same key, different message → undefined.
   */
  send(message: NotificationMessage, idempotencyKey: string): Promise<void>;
  /**
   * Queue a pre-rendered message on the durable outbox and return its
   * truthful initial delivery status record.
   */
  queue?(
    message: NotificationMessage,
    idempotencyKey: string,
  ): Promise<NotificationDeliveryRecord>;
  /**
   * Read the current truthful delivery status of a previously queued
   * notification within the caller's scope, or `null` when absent/unauthorized.
   */
  getStatus?(notificationId: string): Promise<NotificationDeliveryRecord | null>;
  /**
   * Read the truthful outbox notification audit for a filed response within
   * the caller's scope, or `null` when absent/unauthorized.
   */
  getResponseAudit?(responseId: string): Promise<ResponseNotificationAudit | null>;
}
