import type { DataSource, DataSourcesDocument, ResponseSelection, ResponseSelector, Sha256Digest } from '@formspec-org/types';
import type { DataSourceLoader } from './data-source-loader.js';
export interface ResponseSelectionListRequest {
    readonly catalogRef: string;
    readonly catalogDigest: string;
    readonly sourceRef: string;
    readonly routeParams?: Readonly<Record<string, string>>;
    readonly consumerSubject?: Readonly<Record<string, string | number>>;
    readonly scope?: string;
    readonly limit?: number;
    readonly cursor?: string;
}
export interface ResponseSelectionListItem {
    readonly responseId: string;
    readonly definitionVersion: string;
    readonly responseHash?: Sha256Digest | undefined;
    readonly authored?: string | undefined;
    readonly kind?: 'filing' | 'open-draft' | undefined;
    readonly subject?: {
        readonly id: string;
        readonly type: string;
        readonly keys: Readonly<Record<string, string | number>>;
    } | undefined;
    readonly data: unknown;
}
export interface ResponseSelectionListPage {
    readonly items: readonly ResponseSelectionListItem[];
    readonly nextCursor?: string | undefined;
    readonly searchIncomplete: boolean;
}
export type ResponseSelectionListOutcome = ({
    readonly status: 'available';
} & ResponseSelectionListPage) | {
    readonly status: 'unavailable';
};
export interface PaginatedResponseSelector extends ResponseSelector {
    selectList?(request: ResponseSelectionListRequest, signal?: AbortSignal): Promise<ResponseSelectionListOutcome>;
}
export interface CollectCatalogResponseListInput {
    readonly selector: PaginatedResponseSelector;
    readonly catalogRef: string;
    readonly catalog: DataSourcesDocument;
    readonly sourceRef: string;
    readonly routeParams?: Readonly<Record<string, string>>;
    readonly consumerSubject?: Readonly<Record<string, string | number>>;
    readonly scope?: string;
    readonly pageLimit?: number;
    readonly maxPages?: number;
    readonly signal?: AbortSignal;
}
export type CollectCatalogResponseListResult = {
    readonly status: 'ok';
    readonly items: readonly ResponseSelectionListItem[];
    readonly truncated: boolean;
    readonly pagesLoaded: number;
} | {
    readonly status: 'unavailable';
    readonly reason: string;
};
export interface ResponseSourceLoaderOptions {
    /**
     * When true and the selector supports `selectList`, unpinned `latest-per-subject`
     * catalog sources paginate through `selectList` instead of single-shot `select`.
     */
    readonly paginateList?: boolean;
    readonly pageLimit?: number;
    readonly maxPages?: number;
}
export declare function catalogResponseProjection(schema: DataSource['schema'], cardinality: ResponseSelection['cardinality']): string[] | undefined;
/** Match the server's SHA-256 over integrity-canonical JSON for the entire catalog. */
export declare function catalogResponseDigest(catalog: DataSourcesDocument): Promise<string>;
/**
 * Paginates a sealed catalog `selectList` response source to completion (or `maxPages`),
 * caching canonical catalog digests and failing closed on cursor cycles or incomplete searches.
 */
export declare function collectCatalogResponseList(input: CollectCatalogResponseListInput): Promise<CollectCatalogResponseListResult>;
export declare function responseSourceLoader(selector: PaginatedResponseSelector, options?: ResponseSourceLoaderOptions): DataSourceLoader;
