"""Tests for the AI-authenticity detector in nlp_analyzer._ai_authenticity.

Runs without spaCy or pytest: the detector consumes already-extracted
entity and lexical-density dicts, so we feed those directly and check the
scoring, the per-1000-word anchor metrics, and byte-for-byte determinism.

    python test_nlp_authenticity.py
"""

import json
import sys

sys.path.insert(0, ".")
from nlp_analyzer import NLPAnalyzer

# Real human-expert prose: named companies, exact figures, no filler verbs.
HUMAN = (
    "Nike reported $51.2 billion in fiscal 2024 revenue, down 2% from 2023. "
    "CEO John Donahoe cut the Jordan Brand wholesale allocation in March after "
    "Foot Locker flagged a 14% inventory overhang in Q2. The Beaverton team "
    "moved 300 SKUs to direct channels on SNKRS. Adidas and New Balance took "
    "the freed shelf space at Dick's Sporting Goods within six weeks."
)

# Generic machine filler: transitions, buzzwords, spike verbs, no real names.
AI = (
    "In today's digital landscape, it is important to note that businesses must "
    "leverage innovative and scalable solutions. Furthermore, organizations "
    "should utilize cutting-edge tools to streamline operations. Moreover, by "
    "leveraging robust frameworks, teams can optimize workflows. Additionally, "
    "it is worth mentioning that comprehensive strategies empower growth. In "
    "conclusion, the future of technology is bright as we continue to navigate "
    "this dynamic space."
)

HUMAN_ENTS = {"total_entity_count": 11}
AI_ENTS = {"total_entity_count": 1}
HUMAN_SD = {"lexical_diversity": 0.82}
AI_SD = {"lexical_diversity": 0.55}


def main() -> int:
    a = NLPAnalyzer()
    human = a._ai_authenticity(HUMAN, HUMAN_ENTS, HUMAN_SD)
    ai = a._ai_authenticity(AI, AI_ENTS, AI_SD)

    # Human-expert prose passes; generic filler fails.
    assert human["verdict"] == "pass", human["verdict"]
    assert ai["verdict"] == "fail", ai["verdict"]

    # The anchor metrics separate the two by a wide margin.
    assert ai["ai_phrase_density_per_1k"] > human["ai_phrase_density_per_1k"]
    assert human["entity_density_per_1k"] > ai["entity_density_per_1k"]

    # Every phrase bank fired on the AI sample.
    b = ai["breakdown"]
    assert b["transition_words"] >= 3
    assert b["generic_framing"] >= 3
    assert b["buzzwords"] >= 5
    assert b["conclusion_signals"] >= 1
    assert b["spike_verbs"] >= 5
    assert ai["generic_opener"] and ai["generic_closer"]

    # Clean prose trips nothing.
    assert human["cliche_phrase_total"] == 0
    assert not human["generic_opener"]
    assert not human["generic_closer"]

    # Determinism: identical input yields a byte-identical record.
    r1 = json.dumps(a._ai_authenticity(AI, AI_ENTS, AI_SD), sort_keys=True)
    r2 = json.dumps(a._ai_authenticity(AI, AI_ENTS, AI_SD), sort_keys=True)
    assert r1 == r2

    # Empty text never divides by zero.
    empty = a._ai_authenticity("", {"total_entity_count": 0}, {"lexical_diversity": 0})
    assert empty["ai_phrase_density_per_1k"] == 0.0
    assert empty["entity_density_per_1k"] == 0.0

    print("test_nlp_authenticity: all checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
