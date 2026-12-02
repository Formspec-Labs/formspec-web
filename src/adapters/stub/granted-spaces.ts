import type {
  GrantedSpace,
  GrantedSpacesPort,
  GrantedSpacesReadResult,
} from '../../ports/granted-spaces.ts';

/**
 * In-memory stub `GrantedSpacesPort` for tests and demo compositions.
 */
export function stubGrantedSpacesPort(
  spaces: readonly GrantedSpace[] = [],
): GrantedSpacesPort {
  const frozen = Object.freeze(spaces.map((space) => Object.freeze({ ...space })));
  return {
    async listSpaces(): Promise<GrantedSpacesReadResult> {
      return { status: 'loaded', spaces: frozen };
    },
  };
}
