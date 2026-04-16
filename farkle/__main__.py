"""CLI entry: `python -m farkle` launches the Farkle UI window."""

from __future__ import annotations

import argparse
import sys

from farkle.ui import start_ui


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Farkle — visual 3D dice game (first to 2000).")
    p.add_argument(
        "-o",
        "--opponents",
        type=int,
        default=1,
        metavar="N",
        help="Default number of AI opponents on the title screen (default: 1).",
    )
    p.add_argument(
        "--seed",
        type=int,
        default=None,
        help="Random seed for dice (reproducible games).",
    )
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.opponents < 0:
        print("opponents must be >= 0", file=sys.stderr)
        return 2
    return start_ui(opponents=args.opponents, seed=args.seed)


if __name__ == "__main__":
    raise SystemExit(main())
