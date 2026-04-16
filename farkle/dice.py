"""Dice rolling."""

from __future__ import annotations

import random


def roll_dice(n: int, rng: random.Random) -> list[int]:
    if n <= 0:
        return []
    return [rng.randint(1, 6) for _ in range(n)]
