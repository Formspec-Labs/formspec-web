import { HttpNotificationDelivery } from '../../../src/adapters/http/notification-delivery.ts';
import type { NotificationMessage } from '../../../src/ports/notification-delivery.ts';
import { stubNotificationDelivery } from '../../../src/adapters/stub/notification-delivery.ts';
import { defineNotificationDeliveryConformance } from '../_framework/conformance.ts';

defineNotificationDeliveryConformance('stub NotificationDelivery conformance', () => {
  const adapter = stubNotificationDelivery();
  return {
    adapter,
    deliveries: () => adapter.sent,
  };
});

defineNotificationDeliveryConformance('HttpNotificationDelivery conformance', () => {
  const seen = new Map<string, NotificationMessage>();
  const deliveries: Array<{ key: string; message: NotificationMessage }> = [];

  const adapter = new HttpNotificationDelivery({
    baseUrl: 'https://formspec.example.test',
    fetchImpl: async (_input, init) => {
      const headers = new Headers(init?.headers);
      const key = headers.get('Idempotency-Key') ?? '';
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        channel: NotificationMessage['channel'];
        to: string;
        subject?: string;
        body: string;
        extensions?: Record<string, unknown>;
      };
      if (!seen.has(key)) {
        const message: NotificationMessage = {
          channel: body.channel,
          to: body.to,
          ...(body.subject !== undefined ? { subject: body.subject } : {}),
          body: body.body,
          ...(body.extensions !== undefined ? { extensions: body.extensions } : {}),
        };
        seen.set(key, message);
        deliveries.push({ key, message });
      }
      return new Response(
        JSON.stringify({
          notification_id: `notif_${key.replace(/-/g, '').slice(0, 32)}`,
          outbox_job_id: `outbox_${key.replace(/-/g, '').slice(0, 32)}`,
          idempotency_key: key,
          channel: body.channel,
          status: 'queued',
          attempt_count: 0,
        }),
        {
          status: 202,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          },
        },
      );
    },
  });

  return {
    adapter,
    deliveries: () => deliveries,
  };
});
