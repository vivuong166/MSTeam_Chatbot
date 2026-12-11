import { getCsvCatalogRows } from "./csvCatalog";

type SourceRow = Record<string, string>;

export type ConditionMention = {
  courseCode: string;
  courseName: string;
  /** Unchanged field from the source; no operator or relation type is inferred. */
  condition: string;
};

export type ConditionMentionResult = {
  courseCode: string;
  /** A mention can exist even when its code has no own row in the catalog. */
  found: boolean;
  hasQuestionMarkVariant: boolean;
  matches: ConditionMention[];
  total: number;
  emptyConditions: number;
  scannedRows: number;
  offset: number;
  truncated: boolean;
};

export type ConditionMentionOptions = {
  destinationCodes?: ReadonlySet<string>;
  offset?: number;
  limit?: number;
  loadRows?: () => Promise<SourceRow[]>;
};

/**
 * Find literal code mentions in CSV condition fields. These are not verified
 * prerequisite edges: symbols and the complete source expression retain their
 * original meaning, which has not yet been confirmed for this snapshot.
 * destinationCodes filters only destination rows, not codes within conditions.
 */
export async function findConditionMentions(
  courseCode: string,
  options: ConditionMentionOptions = {}
): Promise<ConditionMentionResult> {
  const code = courseCode.trim().toUpperCase();
  if (!code || code.length > 64 || !/^[A-Z0-9?]+$/.test(code)) {
    throw new Error("Invalid course code");
  }
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50 ||
      !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error("Invalid pagination");
  }

  const rows = await (options.loadRows ?? getCsvCatalogRows)();
  const ownRows = rows.filter(row => row["Mã học phần"].trim().toUpperCase() === code);
  if (ownRows.length > 1) throw new Error("Duplicate course code in CSV");
  const allowed = options.destinationCodes
    ? new Set([...options.destinationCodes].map(value => value.trim().toUpperCase()))
    : undefined;
  const destinations = allowed
    ? rows.filter(row => allowed.has(row["Mã học phần"].trim().toUpperCase()))
    : rows;
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Some source identifiers contain '?'; never silently turn such an identifier
  // into a different code by treating that character as a boundary.
  const mention = new RegExp(`(?:^|[^A-Za-z0-9?])${escaped}(?=$|[^A-Za-z0-9?])`, "i");
  const matching = destinations.filter(row => mention.test(row["Học phần điều kiện"]));
  const destinationCounts = new Map<string, number>();
  for (const row of destinations) {
    const destinationCode = row["Mã học phần"].trim().toUpperCase();
    destinationCounts.set(destinationCode, (destinationCounts.get(destinationCode) || 0) + 1);
  }
  if (matching.some(row => (destinationCounts.get(row["Mã học phần"].trim().toUpperCase()) || 0) > 1)) {
    throw new Error("Duplicate destination code in CSV");
  }
  const matches = matching.slice(offset, offset + limit).map(row => ({
    courseCode: row["Mã học phần"],
    courseName: row["Tên học phần"],
    condition: row["Học phần điều kiện"]
  }));
  return {
    courseCode: code,
    found: ownRows.length === 1,
    hasQuestionMarkVariant: !code.endsWith("?") && rows.some(row => row["Mã học phần"].trim().toUpperCase() === `${code}?`),
    matches,
    total: matching.length,
    emptyConditions: destinations.filter(row => !row["Học phần điều kiện"].trim()).length,
    scannedRows: destinations.length,
    offset,
    truncated: offset + matches.length < matching.length
  };
}
