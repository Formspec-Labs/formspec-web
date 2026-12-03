# NotificationDelivery Adapters

`formspec-web` ships the durable outbox-backed `HttpNotificationDelivery`
adapter alongside `stubNotificationDelivery` (for offline tests/demos) and
`unavailableNotificationDelivery` (fail-closed sentinel when disabled).

Reference profiles (`departmentApp` and `publicPortal`) configure
`ports.notificationDelivery: 'outbox'`. When a deployment provides
`formspecServerUrl`, `createDefaultComposition` wires `HttpNotificationDelivery`
against `formspec-server`:

- `POST /notifications` (requires UUIDv7 `Idempotency-Key` and scope headers)
  durably enqueues a notification outbox job and returns truthful initial
  status (`NotificationDeliveryRecord`).
- `GET /notifications/{notification_id}` returns the current truthful outbox
  delivery state (`queued`, `in_progress`, `retrying`, `delivered`, `failed`),
  `attempt_count`, and `last_error` within the caller's scope.
- `GET /responses/{response_id}/notification-audit` returns truthful aggregate
  and per-intent outbox delivery status for a submitted response.

For WOS workflow and governance lifecycle notifications (`filing-submitted`,
`filing-returned`, `filing-accepted`, `filing-reopened`, `official-designated`),
`HttpWosNotificationsClient` reads `/api/v1/notifications`,
`/api/v1/notifications/unread-count`, and marks items read with UUIDv7
idempotency keys while preserving `delivery` status visibility.

Run:

```bash
npm test -- tests/adapter-conformance/notification-delivery
```
