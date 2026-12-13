type RankedSignal = {
  currentRank?: number | null;
  previousRank?: number | null;
  rankChange?: number | null;
  comparisonAvailable?: boolean;
};

export function rankMomentum(row: RankedSignal): number | null {
  if (row.comparisonAvailable === false || row.currentRank == null ||
      row.previousRank == null || typeof row.rankChange !== "number" ||
      !Number.isFinite(row.rankChange)) return null;
  return row.rankChange;
}

export function compareRankMomentum(a: RankedSignal, b: RankedSignal, direction: "asc" | "desc"): number {
  const left = rankMomentum(a);
  const right = rankMomentum(b);
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  return direction === "asc" ? left - right : right - left;
}
