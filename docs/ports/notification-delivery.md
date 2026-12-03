# NotificationDelivery

`NotificationDelivery` sends pre-rendered messages for adapters and lifecycle
transitions that need durable outbound delivery, such as filing notifications
and magic-link identity flows. It does not define templates or audience policy.

FW-0041 also consumes this port from the confirmation panel to send a
pre-rendered SMS receipt for public-terminal users. The shell supplies the
reference number, short verifier code, and tracking URL; the adapter remains
transport-only.

Adapter contract:

- Accept pre-rendered channel messages.
- Deduplicate repeated sends by UUIDv7 `Idempotency-Key`.
- Expose truthful outbox delivery status (`queued`, `in_progress`, `retrying`,
  `delivered`, `failed`, `suppressed`), attempt counts, and failure details via
  `queue`, `getStatus`, and `getResponseAudit` when backed by a durable outbox.
- Avoid coupling template authoring to the web shell.

Run the conformance suite with:

```bash
npm test -- tests/adapter-conformance/notification-delivery
```
