/**
 * Granted-spaces host binding port (fs-1jd0).
 *
 * Enumerates the spaces explicitly granted to the authenticated principal.
 * Hosts must issue independent per-space scoped reads and refuse any ungranted
 * scope without crossing scope boundaries.
 */

export interface GrantedSpace {
  readonly scopeId: string;
  readonly tenant: string;
  readonly workspace: string;
  readonly environment?: string;
  readonly label: string;
}

export type GrantedSpacesReadResult =
  | { readonly status: 'loaded'; readonly spaces: readonly GrantedSpace[] }
  | { readonly status: 'denied' | 'unavailable' };

export interface GrantedSpacesPort {
  listSpaces(signal?: AbortSignal): Promise<GrantedSpacesReadResult>;
}
