// Sources whose offers come from one-off snapshot imports (scripts/import-export-zip.mjs),
// not from the live collector. They can hold tens of thousands of rows, so the app never
// loads them in full: product cards use the imported_product_stats() RPC and offer lists
// query them with filters and a hard limit.
export const IMPORT_SOURCE_IDS = ["aiprice-club-snapshot", "priceai-cc-snapshot"];

export const IMPORT_SOURCE_IN_LIST = `(${IMPORT_SOURCE_IDS.join(",")})`;

/** PostgREST or() filter that keeps rows NOT belonging to an import source. */
export const NOT_IMPORTED_FILTER = `source_id.is.null,source_id.not.in.${IMPORT_SOURCE_IN_LIST}`;

export function isImportedSourceId(id: string | null | undefined): boolean {
  return Boolean(id && IMPORT_SOURCE_IDS.includes(id));
}
