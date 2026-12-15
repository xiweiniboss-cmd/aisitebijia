// Snapshot imports use source-specific product mappings. The large AI价网
// archive uses database aggregates. PriceAI only publishes short rankings.
export const IMPORT_SOURCE_IDS = ["aiprice-club-snapshot", "priceai-cc-snapshot"];

const IMPORT_SOURCE_IN_LIST = `(${IMPORT_SOURCE_IDS.join(",")})`;

/** PostgREST or() filter that keeps rows NOT belonging to an import source. */
export const NOT_IMPORTED_FILTER = `source_id.is.null,source_id.not.in.${IMPORT_SOURCE_IN_LIST}`;

export function isImportedSourceId(id: string | null | undefined): boolean {
  return Boolean(id && IMPORT_SOURCE_IDS.includes(id));
}
