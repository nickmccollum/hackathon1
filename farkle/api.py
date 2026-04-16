"""UI-facing game API exposed to the pywebview JS layer.

All methods return plain dicts / lists so pywebview can serialize them to JS.
Python is the authoritative game engine; the UI only visualises state and
reports user intent (roll, keep, bank, etc.).
"""

from __future__ import annotations

import random
from typing import Any

from farkle.scoring import best_keep_choice, roll_has_any_score, score_kept_dice

WIN_SCORE = 2000


def _ai_should_bank(turn_total: int, num_remaining_to_roll: int, hot_dice_next: bool) -> bool:
    if turn_total >= 500:
        return True
    if hot_dice_next:
        return turn_total >= 450
    if num_remaining_to_roll <= 2:
        return turn_total >= 250
    if num_remaining_to_roll <= 3:
        return turn_total >= 350
    return turn_total >= 400


class GameApi:
    """Stateful Farkle engine. Methods are invoked by JS via `window.pywebview.api`."""

    def __init__(self, seed: int | None = None) -> None:
        self._base_seed = seed
        self.players: list[dict] = []
        self.current: int = 0
        self.turn_total: int = 0
        self.num_to_roll: int = 6
        self.pending_roll: list[int] | None = None
        self.winner: int | None = None
        self.target_score: int = WIN_SCORE
        self.rng = random.Random(seed)

    def _advance_player(self) -> None:
        if self.players:
            self.current = (self.current + 1) % len(self.players)

    def snapshot(self) -> dict[str, Any]:
        return {
            "players": self.players,
            "current": self.current,
            "turn_total": self.turn_total,
            "num_to_roll": self.num_to_roll,
            "winner": self.winner,
            "target_score": self.target_score,
            "pending_roll": list(self.pending_roll) if self.pending_roll is not None else None,
        }

    def new_game(self, opponents: int = 1) -> dict[str, Any]:
        try:
            opponents = max(0, int(opponents))
        except (TypeError, ValueError):
            opponents = 1
        self.rng = random.Random(self._base_seed)
        self.players = [{"name": "You", "is_human": True, "score": 0}]
        for i in range(opponents):
            self.players.append({"name": f"AI {i + 1}", "is_human": False, "score": 0})
        self.current = 0
        self.turn_total = 0
        self.num_to_roll = 6
        self.pending_roll = None
        self.winner = None
        return self.snapshot()

    def roll(self) -> dict[str, Any]:
        if self.winner is not None:
            return {"error": "game_over"}
        if not self.players:
            return {"error": "no_game"}
        dice = [self.rng.randint(1, 6) for _ in range(self.num_to_roll)]
        self.pending_roll = list(dice)
        bust = not roll_has_any_score(dice)
        return {
            "dice": dice,
            "bust": bust,
            "num_to_roll": self.num_to_roll,
            "turn_total": self.turn_total,
            "current": self.current,
        }

    def validate_keep(self, indices: list[int]) -> dict[str, Any]:
        if self.pending_roll is None:
            return {"valid": False, "points": 0}
        seen: set[int] = set()
        kept: list[int] = []
        for i in indices or []:
            try:
                ix = int(i)
            except (TypeError, ValueError):
                continue
            if 0 <= ix < len(self.pending_roll) and ix not in seen:
                seen.add(ix)
                kept.append(self.pending_roll[ix])
        pts = score_kept_dice(kept)
        return {"valid": pts > 0, "points": pts, "count": len(kept)}

    def commit_keep(self, indices: list[int]) -> dict[str, Any]:
        if self.pending_roll is None:
            return {"ok": False, "error": "no_roll"}
        seen: set[int] = set()
        unique_ix: list[int] = []
        for i in indices or []:
            try:
                ix = int(i)
            except (TypeError, ValueError):
                continue
            if 0 <= ix < len(self.pending_roll) and ix not in seen:
                seen.add(ix)
                unique_ix.append(ix)
        kept_vals = [self.pending_roll[i] for i in unique_ix]
        pts = score_kept_dice(kept_vals)
        if pts <= 0:
            return {"ok": False, "error": "invalid_keep"}
        self.turn_total += pts
        remaining_vals = [self.pending_roll[i] for i in range(len(self.pending_roll)) if i not in seen]
        hot = len(remaining_vals) == 0
        self.num_to_roll = 6 if hot else len(remaining_vals)
        self.pending_roll = None
        return {
            "ok": True,
            "points": pts,
            "turn_total": self.turn_total,
            "hot_dice": hot,
            "num_to_roll": self.num_to_roll,
            "kept_indices": unique_ix,
        }

    def bust(self) -> dict[str, Any]:
        self.turn_total = 0
        self.num_to_roll = 6
        self.pending_roll = None
        self._advance_player()
        return {"next": self.current, "players": self.players}

    def bank(self) -> dict[str, Any]:
        if not self.players:
            return {"ok": False, "error": "no_game"}
        p = self.players[self.current]
        banked = self.turn_total
        if banked <= 0:
            return {"ok": False, "error": "nothing_to_bank"}
        p["score"] += banked
        winner = None
        if p["score"] >= self.target_score:
            self.winner = self.current
            winner = self.current
        self.turn_total = 0
        self.num_to_roll = 6
        self.pending_roll = None
        if winner is None:
            self._advance_player()
        return {
            "ok": True,
            "banked": banked,
            "score": p["score"],
            "winner": winner,
            "next": self.current,
            "players": self.players,
        }

    def ai_decide_keep(self) -> dict[str, Any]:
        """After the current roll, return AI's chosen keep + whether it will bank."""
        if self.pending_roll is None:
            return {"action": "noop"}
        choice = best_keep_choice(self.pending_roll)
        if choice is None:
            return {"action": "bust"}
        keep_ix, pts = choice
        after_keep = len(self.pending_roll) - len(keep_ix)
        hot = after_keep == 0
        post_total = self.turn_total + pts
        bank = _ai_should_bank(post_total, 6 if hot else after_keep, hot_dice_next=hot)
        return {
            "action": "bank" if bank else "roll_again",
            "keep": keep_ix,
            "points": pts,
            "hot_dice": hot,
            "projected_turn_total": post_total,
        }
