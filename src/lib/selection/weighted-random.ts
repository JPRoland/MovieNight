/**
 * Computes the selection weight for a suggestion using:
 *   weight = 1 + sqrt(upvote_count)
 * Clamps invalid or negative upvote counts to 0 (baseline weight = 1).
 */
export function calculateSelectionWeight(upvoteCount: number): number {
  const safeCount =
    Number.isFinite(upvoteCount) && upvoteCount > 0 ? upvoteCount : 0;
  return 1 + Math.sqrt(safeCount);
}

/**
 * Performs weighted random sampling without replacement.
 * Kept strictly separate from AI theme matching so weights and sampling rules
 * remain deterministic, auditable, and testable.
 */
export function sampleWeightedWithoutReplacement<T>(
  candidates: readonly T[],
  count: number,
  getUpvotes: (item: T) => number,
  rng: () => number = Math.random
): T[] {
  const targetCount = Math.floor(count);
  if (targetCount <= 0 || candidates.length === 0) {
    return [];
  }

  const pool = candidates.map((item) => ({
    item,
    weight: calculateSelectionWeight(getUpvotes(item)),
  }));

  const draws = Math.min(targetCount, pool.length);
  const selected: T[] = [];

  for (let i = 0; i < draws; i++) {
    let totalWeight = 0;
    for (const entry of pool) {
      totalWeight += entry.weight;
    }

    const rawRoll = rng();
    const clampedRoll = Number.isFinite(rawRoll)
      ? Math.min(Math.max(rawRoll, 0), 0.999999999999)
      : 0;
    const threshold = clampedRoll * totalWeight;

    let cumulative = 0;
    let chosenIndex = pool.length - 1;

    for (let j = 0; j < pool.length; j++) {
      cumulative += pool[j].weight;
      if (cumulative > threshold) {
        chosenIndex = j;
        break;
      }
    }

    const [chosen] = pool.splice(chosenIndex, 1);
    selected.push(chosen.item);
  }

  return selected;
}

/**
 * Rerolls a single slot in an existing selection without introducing duplicates.
 * Prefers replacing with a movie not currently in the selection (and different
 * from the slot being rerolled) when unselected candidates exist in the pool.
 */
export function rerollSingleSlot<T>(params: {
  pool: readonly T[];
  currentSelection: readonly T[];
  slotIndex: number;
  getKey: (item: T) => string | number;
  getUpvotes: (item: T) => number;
  rng?: () => number;
}): T[] {
  const {
    pool,
    currentSelection,
    slotIndex,
    getKey,
    getUpvotes,
    rng = Math.random,
  } = params;

  if (slotIndex < 0 || slotIndex >= currentSelection.length) {
    return [...currentSelection];
  }

  const slotKey = getKey(currentSelection[slotIndex]);
  const otherKeys = new Set(
    currentSelection
      .filter((_, idx) => idx !== slotIndex)
      .map((item) => getKey(item))
  );

  // Exclude movies already in other slots, and exclude the current slot movie
  // so rerolling produces a new pick whenever alternatives exist.
  const eligibleAlternatives = pool.filter((item) => {
    const key = getKey(item);
    return !otherKeys.has(key) && key !== slotKey;
  });

  if (eligibleAlternatives.length === 0) {
    return [...currentSelection];
  }

  const [replacement] = sampleWeightedWithoutReplacement(
    eligibleAlternatives,
    1,
    getUpvotes,
    rng
  );

  if (!replacement) {
    return [...currentSelection];
  }

  const next = [...currentSelection];
  next[slotIndex] = replacement;
  return next;
}
