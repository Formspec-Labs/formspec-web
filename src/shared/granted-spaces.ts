import type {
  GrantedSpace,
  GrantedSpacesPort,
  GrantedSpacesReadResult,
} from '../ports/granted-spaces.ts';

export const SPACE_QUERY_PARAM = 'space';

export type SpaceSelectionResult =
  | { readonly status: 'selected'; readonly space: GrantedSpace }
  | { readonly status: 'refused' };

export type ScopedSpaceReadResult<T> =
  | { readonly status: 'loaded'; readonly space: GrantedSpace; readonly value: T }
  | { readonly status: 'refused' };

export interface GrantedSpacesHostBindingOptions {
  readonly port: GrantedSpacesPort;
  /** Optional requested initial scope (admitted only if present in enumerated granted spaces). */
  readonly initialScopeId?: string;
}

export interface GrantedSpacesHostBinding {
  load(signal?: AbortSignal): Promise<GrantedSpacesReadResult>;
  getGrantedSpaces(): readonly GrantedSpace[];
  isGranted(scopeId: string): boolean;
  getActiveSpace(): GrantedSpace | undefined;
  getActiveScopeId(): string | undefined;
  selectSpace(scopeId: string): SpaceSelectionResult;
  /**
   * Resolves a workspace navigation href while preserving the active granted scope.
   * Refuses (returns `undefined`) if no space is active/granted, the href is not
   * workspace-local, or the href explicitly targets an invalid or ungranted scope.
   */
  resolveWorkspaceHref(href: string, targetScopeId?: string): string | undefined;
  /**
   * Executes a single read strictly scoped to one granted space.
   * Refuses immediately (without invoking `reader`) for any ungranted space.
   */
  readScoped<T>(
    scopeId: string,
    reader: (space: GrantedSpace) => Promise<T>,
  ): Promise<ScopedSpaceReadResult<T>>;
  /**
   * Issues independent per-space scoped reads across every granted space, never crossing scopes
   * and never issuing reads for ungranted spaces.
   */
  readAllGrantedSpaces<T>(
    reader: (space: GrantedSpace) => Promise<T>,
  ): Promise<ReadonlyMap<string, { readonly space: GrantedSpace; readonly value: T }>>;
}

function isWorkspaceRelativeHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('//') || /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed, 'https://workspace.local');
    return parsed.origin === 'https://workspace.local';
  } catch {
    return false;
  }
}

type ExplicitSpaceParse =
  | { readonly local: false }
  | { readonly local: true; readonly present: false }
  | { readonly local: true; readonly present: true; readonly valid: false }
  | { readonly local: true; readonly present: true; readonly valid: true; readonly scopeId: string };

function parseExplicitSpaceParam(href: string): ExplicitSpaceParse {
  if (!isWorkspaceRelativeHref(href)) return { local: false };
  try {
    const parsed = new URL(href.trim(), 'https://workspace.local');
    if (parsed.origin !== 'https://workspace.local') return { local: false };
    if (!parsed.searchParams.has(SPACE_QUERY_PARAM)) {
      return { local: true, present: false };
    }
    const rawValue = parsed.searchParams.get(SPACE_QUERY_PARAM);
    if (rawValue === null || rawValue.length === 0 || rawValue !== rawValue.trim()) {
      return { local: true, present: true, valid: false };
    }
    return { local: true, present: true, valid: true, scopeId: rawValue };
  } catch {
    return { local: false };
  }
}

/** Extracts the requested `space` query parameter from a workspace-relative URL. */
export function parseActiveSpaceFromHref(href: string): string | undefined {
  const parsed = parseExplicitSpaceParam(href);
  if (!parsed.local || !parsed.present || !parsed.valid) return undefined;
  return parsed.scopeId;
}

/** Attaches or updates `space=<scopeId>` on a workspace-local path/query/hash href. */
export function attachSpaceToHref(href: string, scopeId: string): string {
  if (!isWorkspaceRelativeHref(href)) {
    throw new Error('Workspace navigation href must be relative to the current origin');
  }
  if (!scopeId || scopeId !== scopeId.trim()) {
    throw new Error('Workspace scopeId must be a non-empty trimmed identifier');
  }
  const parsed = new URL(href.trim(), 'https://workspace.local');
  if (parsed.origin !== 'https://workspace.local') {
    throw new Error('Workspace navigation href must be relative to the current origin');
  }
  parsed.searchParams.set(SPACE_QUERY_PARAM, scopeId);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/**
 * Host binding that enumerates granted spaces via `GrantedSpacesPort`, tracks active
 * scope across workspace navigation, and enforces independent per-space scoped reads.
 */
export function createGrantedSpacesHostBinding(
  options: GrantedSpacesHostBindingOptions,
): GrantedSpacesHostBinding {
  let grantedSpaces: readonly GrantedSpace[] = Object.freeze([]);
  let byScopeId = new Map<string, GrantedSpace>();
  let activeScopeId: string | undefined = undefined;

  return {
    async load(signal?: AbortSignal): Promise<GrantedSpacesReadResult> {
      const result = await options.port.listSpaces(signal);
      if (result.status !== 'loaded') {
        grantedSpaces = Object.freeze([]);
        byScopeId = new Map();
        activeScopeId = undefined;
        return result;
      }
      const nextSpaces = Object.freeze(result.spaces.map((space) => Object.freeze({ ...space })));
      const nextMap = new Map<string, GrantedSpace>();
      for (const space of nextSpaces) {
        nextMap.set(space.scopeId, space);
      }
      grantedSpaces = nextSpaces;
      byScopeId = nextMap;

      if (activeScopeId !== undefined && nextMap.has(activeScopeId)) {
        // Keep current active space if still granted.
      } else if (options.initialScopeId !== undefined && nextMap.has(options.initialScopeId)) {
        activeScopeId = options.initialScopeId;
      } else {
        activeScopeId = nextSpaces[0]?.scopeId;
      }
      return { status: 'loaded', spaces: grantedSpaces };
    },

    getGrantedSpaces(): readonly GrantedSpace[] {
      return grantedSpaces;
    },

    isGranted(scopeId: string): boolean {
      return byScopeId.has(scopeId);
    },

    getActiveSpace(): GrantedSpace | undefined {
      return activeScopeId !== undefined ? byScopeId.get(activeScopeId) : undefined;
    },

    getActiveScopeId(): string | undefined {
      return activeScopeId;
    },

    selectSpace(scopeId: string): SpaceSelectionResult {
      const space = byScopeId.get(scopeId);
      if (!space) {
        return { status: 'refused' };
      }
      activeScopeId = space.scopeId;
      return { status: 'selected', space };
    },

    resolveWorkspaceHref(href: string, targetScopeId?: string): string | undefined {
      const explicit = parseExplicitSpaceParam(href);
      if (!explicit.local) return undefined;
      if (targetScopeId === undefined && explicit.present && !explicit.valid) {
        return undefined;
      }
      const chosenScope =
        targetScopeId ??
        (explicit.present && explicit.valid ? explicit.scopeId : undefined) ??
        activeScopeId;
      if (chosenScope === undefined || !byScopeId.has(chosenScope)) {
        return undefined;
      }
      try {
        return attachSpaceToHref(href, chosenScope);
      } catch {
        return undefined;
      }
    },

    async readScoped<T>(
      scopeId: string,
      reader: (space: GrantedSpace) => Promise<T>,
    ): Promise<ScopedSpaceReadResult<T>> {
      const space = byScopeId.get(scopeId);
      if (!space) {
        return { status: 'refused' };
      }
      const value = await reader(space);
      return { status: 'loaded', space, value };
    },

    async readAllGrantedSpaces<T>(
      reader: (space: GrantedSpace) => Promise<T>,
    ): Promise<ReadonlyMap<string, { readonly space: GrantedSpace; readonly value: T }>> {
      const snapshot = [...grantedSpaces];
      const entries = await Promise.all(
        snapshot.map(async (space) => {
          const value = await reader(space);
          return [space.scopeId, { space, value }] as const;
        }),
      );
      return new Map(entries);
    },
  };
}
