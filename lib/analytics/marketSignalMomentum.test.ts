import { describe, expect, it } from "vitest";
import { compareRankMomentum, rankMomentum } from "./marketSignalMomentum";

const up = { currentRank: 3, previousRank: 8, rankChange: 5 };
const down = { currentRank: 6, previousRank: 2, rankChange: -4 };
const stable = { currentRank: 4, previousRank: 4, rankChange: 0 };
const entrant = { currentRank: 3, previousRank: null, rankChange: null };
const unavailable = { ...up, comparisonAvailable: false };

describe("shared rank momentum", () => {
  it("preserves signed movement and genuine zero", () => {
    expect([up, down, stable].map(rankMomentum)).toEqual([5, -4, 0]);
  });
  it("does not fabricate rank movement", () => {
    expect([entrant, unavailable, { ...up, currentRank: null }, { ...up, rankChange: NaN }].map(rankMomentum)).toEqual([null, null, null, null]);
  });
  it("sorts missing comparisons last in both directions", () => {
    const rows = [entrant, down, stable, unavailable, up];
    expect([...rows].sort((a,b) => compareRankMomentum(a,b,"desc"))).toEqual([up,stable,down,entrant,unavailable]);
    expect([...rows].sort((a,b) => compareRankMomentum(a,b,"asc"))).toEqual([down,stable,up,entrant,unavailable]);
  });
});
