import { TaskCompletionOutcomeUnknown } from '../../ports/response-completion.ts';
import { isRecord } from '../../shared/is-record.ts';
import { assertSynchronousGuard } from '../../shared/synchronous-guard.ts';
import { HttpAdapterError, type HttpClient } from './http-client.ts';

export type TaskSubmitReceipt = { acceptedCommandRef: string; receiptUrl: string };
function pendingReceipt(error: unknown, original?: TaskSubmitReceipt): TaskSubmitReceipt {
  if (!(error instanceof HttpAdapterError) || error.status !== 202) throw error;
  return admittedReceipt(error.responseBody, original);
}
function admittedReceipt(value: unknown, original?: TaskSubmitReceipt): TaskSubmitReceipt {
  if (!isRecord(value) || Object.keys(value).sort().join(',') !== 'acceptedCommandRef,receiptUrl'
    || typeof value.acceptedCommandRef !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value.acceptedCommandRef)
    || typeof value.receiptUrl !== 'string'
    || value.receiptUrl !== `/api/v1/accepted-commands/${value.acceptedCommandRef}?operation=task-submit`
    || original && (value.acceptedCommandRef !== original.acceptedCommandRef || value.receiptUrl !== original.receiptUrl)) {
    throw new Error('Pending task receipt mismatch');
  }
  return { acceptedCommandRef: value.acceptedCommandRef, receiptUrl: value.receiptUrl };
}
async function waitForReceipt(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      timer = setTimeout(resolve, 1000);
    });
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener('abort', abort);
  }
}

/** Sends one task submission or resumes reading an already accepted command. */
export async function submitTaskWithReceipt(
  client: HttpClient,
  request: { taskId: string; body: unknown; operationId: string },
  lifetime: {
    signal: AbortSignal;
    assertCurrent: () => void;
    assertBeforeDispatch?: () => void;
    completionTimeoutMs?: number;
    receipt?: TaskSubmitReceipt;
    onAccepted?: (receipt: TaskSubmitReceipt) => void;
  },
): Promise<unknown> {
  let dispatched = false;
  const timeout = new AbortController();
  const signal = AbortSignal.any([lifetime.signal, timeout.signal]);
  const timer = setTimeout(() => timeout.abort(new DOMException('Task completion timed out', 'TimeoutError')),
    lifetime.completionTimeoutMs ?? 10_000);
  try {
    const check = () => { signal.throwIfAborted(); assertSynchronousGuard(lifetime.assertCurrent); };
    const options = {
      signal, assertCurrent: check, maxResponseBytes: 64 * 1024,
      requireJson: true, requireNoStore: true, successStatuses: [200],
    };
    check();
    let pending = lifetime.receipt && admittedReceipt(lifetime.receipt);
    if (!pending) {
      try {
        return await client.postJson<unknown>(`/api/v1/tasks/${encodeURIComponent(request.taskId)}/response`, request.body, {
          ...options, idempotencyKey: request.operationId,
          assertBeforeDispatch: () => {
            if (lifetime.assertBeforeDispatch) assertSynchronousGuard(lifetime.assertBeforeDispatch);
            dispatched = true;
          },
        });
      } catch (error) {
        pending = pendingReceipt(error);
        lifetime.onAccepted?.(pending);
      }
    }
    dispatched = true;
    const original = pending;
    for (;;) {
      await waitForReceipt(signal); check();
      try {
        return await client.getJson<unknown>(original.receiptUrl, options);
      } catch (error) {
        pendingReceipt(error, original);
      }
    }
  } catch (error) {
    if (dispatched && error instanceof DOMException && error.name === 'TimeoutError') throw new TaskCompletionOutcomeUnknown();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
