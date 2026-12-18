"""Citation quality scorer for AiVIS Cite Ledger audits.

Input shape: citation-quality-audit.schema.json (same folder). Field names
follow the real Cite Ledger export; see README.md for the mapping and for the
fields AiVIS does not produce (scores, expected_citation, brands_mentioned,
attributes, page_readiness), which must be supplied by an auditor or grader.
"""
from __future__ import annotations
from collections import defaultdict
from statistics import mean
from urllib.parse import urlparse

CRS_WEIGHTS = {"robots": .10, "schema": .15, "entity_clarity": .15,
               "extractability": .15, "accuracy": .25, "claim_fidelity": .20}
GRADE_WEIGHTS = {"crs": .40, "cf": .20, "soc": .15, "aas": .15, "brr": .10}
LETTERS = [(90, "A"), (80, "B"), (70, "C"), (60, "D"), (0, "F")]


def _domain(url: str) -> str:
    return (urlparse(url or "").hostname or "").lower().removeprefix("www.")

def _on_target(url: str, target: str) -> bool:
    d = _domain(url)
    return d == target or d.endswith("." + target)

def _pct(n: float, d: float) -> float:
    return 100.0 * n / d if d else 0.0

def _avg(xs: list[float]) -> float:
    return mean(xs) if xs else 0.0


def _metrics(runs, target, brand, readiness, thr):
    c = defaultdict(float)
    acc, fid, attr, expl, sent = [], [], [], [], []

    for run in runs:
        ours = [e for e in run.get("entries", [])
                if e.get("cited") is True and _on_target(e.get("url"), target)]
        good = [e for e in ours if e["scores"]["accuracy"] >= thr]
        c["our_cites"] += len(ours)
        c["valid"] += len(good)
        if run.get("expected_citation"):
            c["tp" if good else "fn"] += 1

        for e in ours:  # per-citation layer
            s = e["scores"]
            acc.append(s["accuracy"] / 2)
            if "claim_fidelity" in s: fid.append(s["claim_fidelity"] / 3)
            if "attribution_correct" in s: attr.append(float(s["attribution_correct"]))
            if "source_explicitness" in s: expl.append(s["source_explicitness"] / 2)

        urls = run.get("citation_urls", [])
        c["all_urls"] += len(urls)
        c["our_urls"] += sum(_on_target(u, target) for u in urls)

        mentions = run.get("brands_mentioned", [])
        ours_m = [m for m in mentions if m["brand"].lower() == brand]
        c["all_mentions"] += sum(m.get("count", 1) for m in mentions)
        c["our_mentions"] += sum(m.get("count", 1) for m in ours_m)
        if ours_m or ours: c["mir"] += 1
        if any(m.get("recommended") for m in ours_m): c["brr"] += 1
        sent += [m["sentiment"] for m in ours_m if "sentiment" in m]

        for a in run.get("attributes", []):
            c["attrs"] += 1
            c["attrs_ok"] += bool(a["correct"])

    n = len(runs)
    m = {
        "runs": n,
        # per-citation (0-100)
        "accuracy": 100 * _avg(acc),
        "claim_fidelity": 100 * _avg(fid),
        "attribution_correctness": 100 * _avg(attr),
        "source_explicitness": 100 * _avg(expl),
        "precision": _pct(c["valid"], c["our_cites"]),
        "recall": _pct(c["tp"], c["tp"] + c["fn"]),
        # page/site
        "cf": _pct(c["our_cites"], n),
        "mir": _pct(c["mir"], n),
        "aas": _pct(c["attrs_ok"], c["attrs"]),
        "sentiment": _avg(sent),  # -1..1
        # executive
        "ai_sov": _pct(c["our_mentions"], c["all_mentions"]),
        "soc": _pct(c["our_urls"], c["all_urls"]),
        "brr": _pct(c["brr"], n),
    }

    # CRS: renormalize over components that actually have data
    parts = dict(readiness or {})
    if acc: parts["accuracy"] = m["accuracy"]
    if fid: parts["claim_fidelity"] = m["claim_fidelity"]
    w = {k: v for k, v in CRS_WEIGHTS.items() if k in parts}
    m["crs"] = sum(parts[k] * w[k] for k in w) / sum(w.values()) if w else 0.0

    g = {"crs": m["crs"], "cf": min(m["cf"], 100), "soc": m["soc"],
         "aas": m["aas"], "brr": m["brr"]}
    m["grade_score"] = sum(g[k] * GRADE_WEIGHTS[k] for k in g)
    m["grade"] = next(L for cut, L in LETTERS if m["grade_score"] >= cut)
    return {k: round(v, 1) if isinstance(v, float) else v for k, v in m.items()}


def score_audit(audit: dict, valid_threshold: int = 1) -> dict:
    """valid_threshold: min accuracy (0-2) that counts as a valid citation."""
    target = audit["domain"].lower().removeprefix("www.")
    brand = audit["input_brand"].lower()
    ready = audit.get("page_readiness")
    runs = audit["runs"]

    by_model = defaultdict(list)
    for r in runs:
        by_model[r["model"]].append(r)

    return {
        "overall": _metrics(runs, target, brand, ready, valid_threshold),
        "by_model": {e: _metrics(rs, target, brand, ready, valid_threshold)
                     for e, rs in sorted(by_model.items())},
    }


def vti(current: dict, baseline: dict,
        keys=("mir", "cf", "ai_sov", "soc")) -> float:
    """Visibility Trend Index: baseline = 100."""
    ratios = [current[k] / baseline[k] for k in keys if baseline.get(k)]
    return round(100 * _avg(ratios), 1)


if __name__ == "__main__":
    import json
    import sys
    with open(sys.argv[1], encoding="utf-8") as fh:
        print(json.dumps(score_audit(json.load(fh)), indent=2))
