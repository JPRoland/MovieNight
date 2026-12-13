import { describe, expect, it } from "vitest";
import {
  calculateSelectionWeight,
  rerollSingleSlot,
  sampleWeightedWithoutReplacement,
} from "./weighted-random";

interface TestMovie {
  id: string;
  upvoteCount: number;
}

describe("calculateSelectionWeight", () => {
  it("implements 1 + sqrt(upvote_count)", () => {
    expect(calculateSelectionWeight(0)).toBe(1);
    expect(calculateSelectionWeight(1)).toBe(2);
    expect(calculateSelectionWeight(4)).toBe(3);
    expect(calculateSelectionWeight(9)).toBe(4);
  });

  it("clamps negative and non-finite upvote counts to baseline weight 1", () => {
    expect(calculateSelectionWeight(-5)).toBe(1);
    expect(calculateSelectionWeight(Number.NaN)).toBe(1);
    expect(calculateSelectionWeight(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("sampleWeightedWithoutReplacement", () => {
  const pool: TestMovie[] = [
    { id: "low", upvoteCount: 0 }, // weight = 1
    { id: "mid", upvoteCount: 4 }, // weight = 3
    { id: "high", upvoteCount: 9 }, // weight = 4
  ];

  it("returns an empty array for empty pools or non-positive counts", () => {
    expect(
      sampleWeightedWithoutReplacement([], 5, (item: TestMovie) => item.upvoteCount)
    ).toEqual([]);
    expect(
      sampleWeightedWithoutReplacement(pool, 0, (item) => item.upvoteCount)
    ).toEqual([]);
    expect(
      sampleWeightedWithoutReplacement(pool, -2, (item) => item.upvoteCount)
    ).toEqual([]);
  });

  it("samples without replacement and caps at pool length", () => {
    const selected = sampleWeightedWithoutReplacement(
      pool,
      10,
      (item) => item.upvoteCount,
      () => 0
    );

    expect(selected).toHaveLength(3);
    expect(new Set(selected.map((m) => m.id)).size).toBe(3);
  });

  it("selects items deterministically according to cumulative weight thresholds", () => {
    // Total weight = 1 + 3 + 4 = 8.
    // Cumulative intervals: low [0, 1), mid [1, 4), high [4, 8).
    // Roll 0.0 -> threshold 0.0 -> "low"
    // Remaining: mid (3), high (4), total 7.
    // Roll 0.5 -> threshold 3.5 -> "high"
    const rolls = [0.0, 0.5];
    let idx = 0;

    const selected = sampleWeightedWithoutReplacement(
      pool,
      2,
      (item) => item.upvoteCount,
      () => rolls[idx++] ?? 0
    );

    expect(selected.map((m) => m.id)).toEqual(["low", "high"]);
  });

  it("produces frequencies aligned with 1 + sqrt(upvote_count) weights", () => {
    // Two items: A (0 upvotes => w=1) and B (9 upvotes => w=4) => P(B) = 4/5 = 0.80
    const twoItemPool: TestMovie[] = [
      { id: "A", upvoteCount: 0 },
      { id: "B", upvoteCount: 9 },
    ];

    let seed = 123456789;
    const deterministicRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    let bFirstCount = 0;
    const trials = 2000;
    for (let i = 0; i < trials; i++) {
      const [first] = sampleWeightedWithoutReplacement(
        twoItemPool,
        1,
        (item) => item.upvoteCount,
        deterministicRng
      );
      if (first.id === "B") {
        bFirstCount++;
      }
    }

    const empiricalRate = bFirstCount / trials;
    expect(empiricalRate).toBeGreaterThan(0.74);
    expect(empiricalRate).toBeLessThan(0.86);
  });
});

describe("rerollSingleSlot", () => {
  const pool: TestMovie[] = [
    { id: "m1", upvoteCount: 0 },
    { id: "m2", upvoteCount: 4 },
    { id: "m3", upvoteCount: 9 },
    { id: "m4", upvoteCount: 1 },
  ];

  it("replaces only the targeted slot without introducing duplicates", () => {
    const current = [pool[0], pool[1]];
    const next = rerollSingleSlot({
      pool,
      currentSelection: current,
      slotIndex: 0,
      getKey: (item) => item.id,
      getUpvotes: (item) => item.upvoteCount,
      rng: () => 0.1,
    });

    expect(next).toHaveLength(2);
    expect(next[1].id).toBe("m2");
    expect(["m3", "m4"]).toContain(next[0].id);
    expect(new Set(next.map((m) => m.id)).size).toBe(2);
  });

  it("keeps current selection unchanged if no unselected alternatives exist", () => {
    const smallPool = [pool[0], pool[1]];
    const next = rerollSingleSlot({
      pool: smallPool,
      currentSelection: smallPool,
      slotIndex: 0,
      getKey: (item) => item.id,
      getUpvotes: (item) => item.upvoteCount,
    });

    expect(next.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("returns a shallow copy unchanged for out-of-range slot indices", () => {
    const current = [pool[0], pool[1]];
    expect(
      rerollSingleSlot({
        pool,
        currentSelection: current,
        slotIndex: 5,
        getKey: (item) => item.id,
        getUpvotes: (item) => item.upvoteCount,
      }).map((m) => m.id)
    ).toEqual(["m1", "m2"]);
  });
});
