#!/usr/bin/env python3
"""Check Python service boundaries: fail if ML inference deps appear in analysis-api requirements."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REQ = ROOT / "python" / "requirements.txt"

FORBIDDEN = (
    "torch",
    "tensorflow",
    "sentence-transformers",
    "transformers",
    "faiss",
    "faiss-gpu",
)


def main() -> int:
    if not REQ.exists():
        print("requirements.txt not found, skipping boundary check")
        return 0

    text = REQ.read_text(encoding="utf-8")
    found = []
    for line in text.splitlines():
        l = line.strip().lower()
        if not l or l.startswith("#"):
            continue
        for f in FORBIDDEN:
            if l.startswith(f) or l.startswith(f + "==") or f in l:
                found.append((f, line.strip()))

    if found:
        print("ERROR:\n")
        print("ML inference dependency detected in analysis-api requirements:\n")
        for f, line in found:
            print(f" - {f}: {line}")
        print("\nMove these dependencies to the reranker service (python/reranker) or obtain explicit approval.")
        return 2

    print("Boundary check passed: no ML inference deps in python/requirements.txt")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
