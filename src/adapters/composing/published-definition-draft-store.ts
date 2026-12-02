import canonicalize from 'canonicalize';
import type { FormDefinition } from '@formspec-org/types';
import type { DraftRepinOptions, DraftStore } from '../../ports/draft-store.ts';

/** Keep local package answers bound to the exact current server definition. */
export function publishedDefinitionDraftStore(
  store: DraftStore,
  authored: () => Promise<FormDefinition>,
  published: () => Promise<FormDefinition>,
): DraftStore {
  const checkPublication = async () => {
    const [local, server] = await Promise.all([authored(), published()]);
    if (local.url !== server.url || local.version !== server.version || canonicalize(local) !== canonicalize(server)) {
      throw new Error('This preview differs from the published form. Reload the current package before sending.');
    }
  };
  return {
    load: key => store.load(key),
    list: subject => store.list(subject),
    delete: key => store.delete(key),
    invalidateSubject: subject => store.invalidateSubject(subject),
    ...(store.initializeDraft ? { initializeDraft: async (key, versionId) => { await checkPublication(); return store.initializeDraft!(key, versionId); } } : {}),
    ...(store.repinDraft
      ? {
          repinDraft: async (key, options: DraftRepinOptions) => {
            const guard = options.assertBeforeDispatch?.bind(options);
            await checkPublication();
            return store.repinDraft!(key, {
              ...options,
              ...(guard ? { assertBeforeDispatch: guard } : {}),
            });
          },
        }
      : {}),
    ...(store.readDraftProgress
      ? { readDraftProgress: (queries, key) => store.readDraftProgress!(queries, key) }
      : {}),
    async save(key, response, options) {
      const guard = options?.assertBeforeDispatch?.bind(options);
      await checkPublication();
      await store.save(
        key,
        response,
        options ? { ...options, ...(guard ? { assertBeforeDispatch: guard } : {}) } : undefined,
      );
    },
  };
}
