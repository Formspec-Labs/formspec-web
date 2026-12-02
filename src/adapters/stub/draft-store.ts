import { parseJsonExact } from '@formspec-org/integrity-canonical';
import type { DraftKey, DraftStore, FormResponse } from '../../ports/draft-store.ts';
import { assertSynchronousGuard } from '../../shared/synchronous-guard.ts';
import { stubDraftPort, type StubDraftPort } from './draft-port.ts';

/**
 * Stub DraftStore — in-memory; routes editable persistence through the shared
 * `@formspec-org/surface` `DraftPort` (`stubDraftPort`).
 * For tests + scaffold smoke test.
 */
export function stubDraftStore(port: StubDraftPort = stubDraftPort()): DraftStore {
  const trackedKeys = new Map<string, { key: DraftKey; definitionVersion: string }>();
  const saveQueues = new Map<string, Promise<void>>();

  const toScope = (key: DraftKey): string =>
    JSON.stringify([key.subjectRef ?? null, key.partyRef ?? null, key.formVersion ?? null]);

  const toSurfaceKey = (key: DraftKey) => ({
    scope: toScope(key),
    definitionUrl: key.formUrl,
  });

  const mapKey = (key: DraftKey): string => JSON.stringify([toScope(key), key.formUrl]);

  return {
    async load(key) {
      const id = mapKey(key);
      const definitionVersion = key.formVersion ?? trackedKeys.get(id)?.definitionVersion ?? 'latest';
      const loaded = await port.load(toSurfaceKey(key), definitionVersion);
      if (loaded.status !== 'loaded') return undefined;
      return parseJsonExact(loaded.draft.responseJson) as FormResponse;
    },
    async save(key, response, options) {
      const guard = options?.assertBeforeDispatch?.bind(options);
      if (guard) assertSynchronousGuard(guard);
      const id = mapKey(key);
      const runSave = async (): Promise<void> => {
        if (guard) assertSynchronousGuard(guard);
        const surfaceKey = toSurfaceKey(key);
        const definitionVersion = key.formVersion ?? response.definitionVersion ?? 'latest';
        const existing = await port.load(surfaceKey, definitionVersion);
        let expectedRevision: string | null = null;
        if (existing.status === 'loaded') {
          expectedRevision = existing.draft.revision;
        } else if (existing.status === 'initialized' || existing.status === 'version-mismatch') {
          expectedRevision = existing.revision;
        }
        const responseJson = JSON.stringify(response);
        const snapshotJson = options?.draftSnapshot
          ? JSON.stringify(options.draftSnapshot)
          : JSON.stringify({
              definitionUrl: response.definitionUrl,
              definitionVersion: response.definitionVersion,
              data: response.data,
            });
        const result = await port.save({
          key: surfaceKey,
          definitionVersion,
          expectedRevision,
          snapshotJson,
          responseJson,
          summary: null,
        });
        if (result.status !== 'saved') {
          throw new Error(`Stub draft save failed (${result.status})`);
        }
        trackedKeys.set(id, { key: { ...key }, definitionVersion });
      };
      const prior = saveQueues.get(id) ?? Promise.resolve();
      const next = prior.catch(() => {}).then(runSave);
      saveQueues.set(id, next);
      try {
        await next;
      } finally {
        if (saveQueues.get(id) === next) {
          saveQueues.delete(id);
        }
      }
    },
    async list(subjectRef) {
      const result: DraftKey[] = [];
      for (const entry of trackedKeys.values()) {
        if (entry.key.subjectRef === subjectRef) {
          result.push({ ...entry.key });
        }
      }
      return result;
    },
    async delete(key) {
      const id = mapKey(key);
      trackedKeys.delete(id);
      port.deleteKey(toSurfaceKey(key));
    },
    async invalidateSubject(subjectRef) {
      for (const [id, entry] of Array.from(trackedKeys.entries())) {
        if (entry.key.subjectRef === subjectRef) {
          trackedKeys.delete(id);
          port.deleteKey(toSurfaceKey(entry.key));
        }
      }
    },
  };
}
