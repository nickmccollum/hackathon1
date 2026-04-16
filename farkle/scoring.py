"""Farkle scoring: full table from farkle-rules.md, valid-keep checks, bust / hot-dice helpers."""

from __future__ import annotations

from functools import lru_cache
from typing import Iterable

# counts[1]..counts[6]
Counts = tuple[int, int, int, int, int, int]


def _to_counts(dice: Iterable[int]) -> list[int]:
    c = [0] * 7
    for d in dice:
        if d < 1 or d > 6:
            raise ValueError(f"Die out of range: {d}")
        c[d] += 1
    return c


def _ct(c: list[int]) -> Counts:
    return (c[1], c[2], c[3], c[4], c[5], c[6])


def triple_points(face: int) -> int:
    if face == 1:
        return 1000
    return face * 100


def _can_form_three_pair(c: list[int]) -> bool:
    """Exactly six dice, partitionable into three pairs (same rank per pair)."""
    if sum(c[1:]) != 6:
        return False

    def dfs(cur: list[int], pairs: int) -> bool:
        if pairs == 3:
            return sum(cur[1:]) == 0
        for v in range(1, 7):
            if cur[v] >= 2:
                nxt = cur[:]
                nxt[v] -= 2
                if dfs(nxt, pairs + 1):
                    return True
        return False

    return dfs(c[:], 0)


@lru_cache(maxsize=None)
def max_score_complete(counts: Counts) -> int:
    """
    Maximum score achievable using every die in the multiset exactly once.
    Returns -1 if the dice cannot be fully partitioned into scoring combinations.
    """
    c = [0, *counts]
    total = sum(c[1:])
    if total == 0:
        return 0
    best = -1

    # Run 1-2-3-4-5-6
    if all(c[i] >= 1 for i in range(1, 7)):
        nc = c[:]
        for i in range(1, 7):
            nc[i] -= 1
        s = max_score_complete(_ct(nc))
        if s >= 0:
            best = max(best, 2500 + s)

    # Six / five / four of a kind
    for v in range(1, 7):
        if c[v] >= 6:
            nc = c[:]
            nc[v] -= 6
            s = max_score_complete(_ct(nc))
            if s >= 0:
                best = max(best, 3000 + s)
        if c[v] >= 5:
            nc = c[:]
            nc[v] -= 5
            s = max_score_complete(_ct(nc))
            if s >= 0:
                best = max(best, 2000 + s)
        if c[v] >= 4:
            nc = c[:]
            nc[v] -= 4
            s = max_score_complete(_ct(nc))
            if s >= 0:
                best = max(best, 1000 + s)

    # Three pair (six dice only; e.g. 2-2-4-4-6-6)
    if total == 6 and _can_form_three_pair(c):
        best = max(best, 1500)

    # Three of a kind
    for v in range(1, 7):
        if c[v] >= 3:
            nc = c[:]
            nc[v] -= 3
            s = max_score_complete(_ct(nc))
            if s >= 0:
                best = max(best, triple_points(v) + s)

    # Only 1s and 5s left (singles); faces 2–4 and 6 must be empty
    if c[2] == c[3] == c[4] == c[6] == 0 and (c[1] or c[5]):
        pts = c[1] * 100 + c[5] * 50
        best = max(best, pts)

    return best


def score_kept_dice(dice: list[int]) -> int:
    """Points for a kept set, or 0 if invalid."""
    if not dice:
        return 0
    c = _to_counts(dice)
    s = max_score_complete(_ct(c))
    return s if s >= 0 else 0


def roll_has_any_score(dice: list[int]) -> bool:
    """True iff at least one non-empty subset of this roll can be fully scored."""
    n = len(dice)
    if n == 0:
        return False
    for mask in range(1, 1 << n):
        sub = [dice[i] for i in range(n) if mask & (1 << i)]
        if score_kept_dice(sub) > 0:
            return True
    return False


def all_dice_in_roll_scored(dice: list[int]) -> bool:
    """True iff every die in this roll can be used in valid scoring combinations."""
    if not dice:
        return False
    c = _to_counts(dice)
    return max_score_complete(_ct(c)) >= 0


def best_keep_choice(dice: list[int]) -> tuple[list[int], int] | None:
    """
    Best subset to keep: maximum score; ties broken by larger subset (favor hot dice).
    Returns (indices into dice, score) or None if bust.
    """
    n = len(dice)
    best_score = -1
    best_mask = 0
    best_size = -1
    for mask in range(1, 1 << n):
        sub = [dice[i] for i in range(n) if mask & (1 << i)]
        sc = score_kept_dice(sub)
        if sc <= 0:
            continue
        sz = len(sub)
        if sc > best_score or (sc == best_score and sz > best_size):
            best_score = sc
            best_mask = mask
            best_size = sz
    if best_score < 0:
        return None
    indices = [i for i in range(n) if best_mask & (1 << i)]
    return (indices, best_score)


def describe_roll(dice: list[int]) -> str:
    return "[" + ", ".join(str(d) for d in dice) + "]"
