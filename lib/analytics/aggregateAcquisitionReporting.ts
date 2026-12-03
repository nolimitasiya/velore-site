/*
 * Pre-launch acquisition reporting.
 *
 * These counters represent qualifying landing
 * requests, not unique visitors or sessions.
 *
 * Never combine these counts with individual
 * attribution or session-based conversions.
 */

const APPROVED_SOURCES = [
  "instagram",
  "tiktok",
  "linkedin",
  "pinterest",
  "facebook",
  "google",
  "bing",
  "youtube",
  "referral",
  "unknown",
] as const;

type ReportingSource =
  (typeof APPROVED_SOURCES)[number];

const SOURCE_SET =
  new Set<string>(APPROVED_SOURCES);

const MAX_SAFE_COUNT =
  BigInt(Number.MAX_SAFE_INTEGER);

export type AggregateReportingInput = Readonly<{
  source: string;
  requestCount: bigint;
}>;

export type AggregateSourceReport = {
  source: ReportingSource;
  requests: number;
  percentage: number;
};

export type AggregateAcquisitionReport = {
  measurement: "landing_requests";
  totalRequests: number;
  sources: AggregateSourceReport[];
};

function normalizeSource(
  source: string
): ReportingSource {
  if (SOURCE_SET.has(source)) {
    return source as ReportingSource;
  }

  /*
   * Unexpected labels must not be exposed in
   * the administrator reporting response.
   */
  return "unknown";
}

function safeCount(value: bigint): number {
  if (
    value < BigInt(0) ||
    value > MAX_SAFE_COUNT
  ) {
    throw new RangeError(
      "Aggregate request count is outside the safe reporting range"
    );
  }

  return Number(value);
}

function percentage(
  count: bigint,
  total: bigint
): number {
  if (total === BigInt(0)) {
    return 0;
  }

  /*
   * Calculate rounded tenths of a percentage
   * using integer arithmetic before conversion.
   */
  const tenths =
    (count * BigInt(1000) + total / BigInt(2)) /
    total;

  return Number(tenths) / 10;
}

export function buildAggregateAcquisitionReport(
  rows: readonly AggregateReportingInput[]
): AggregateAcquisitionReport {
  const counts =
    new Map<ReportingSource, bigint>();

  let total = BigInt(0);

  for (const row of rows) {
    if (
      typeof row.requestCount !== "bigint" ||
      row.requestCount < BigInt(0)
    ) {
      throw new RangeError(
        "Invalid aggregate request count"
      );
    }

    if (row.requestCount === BigInt(0)) {
      continue;
    }

    const source = normalizeSource(row.source);

    counts.set(
      source,
      (counts.get(source) ?? BigInt(0)) +
        row.requestCount
    );

    total += row.requestCount;
  }

  const totalRequests = safeCount(total);

  const sources = Array.from(counts.entries())
    .map(([source, count]) => ({
      source,
      requests: safeCount(count),
      percentage: percentage(count, total),
    }))
    .sort(
      (a, b) =>
        b.requests - a.requests ||
        a.source.localeCompare(b.source, "en")
    );

  return {
    measurement: "landing_requests",
    totalRequests,
    sources,
  };
}
