"""Run: python3 -I tools/citation-quality/test_citation_quality.py"""
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from citation_quality import score_audit, vti  # noqa: E402

audit = json.loads((HERE / "sample-audit.json").read_text(encoding="utf-8"))

try:
    import jsonschema
    schema = json.loads((HERE / "citation-quality-audit.schema.json").read_text(encoding="utf-8"))
    jsonschema.Draft202012Validator.check_schema(schema)
    jsonschema.Draft202012Validator(schema).validate(audit)
    print("schema: sample validates")
except ImportError:
    print("schema: jsonschema not installed, validation skipped")

r = score_audit(audit)
o = r["overall"]
assert set(r["by_model"]) == {"openai/gpt-5-mini", "perplexity/sonar"}
assert o["runs"] == 2
assert o["cf"] == 100.0            # 2 on-target cited entries / 2 runs
assert o["precision"] == 100.0     # both have accuracy >= 1
assert o["recall"] == 100.0
assert o["accuracy"] == 75.0       # (2/2 + 1/2) / 2
assert o["soc"] == 33.3            # 1 of 3 citation_urls on aivis.biz
assert o["ai_sov"] == 40.0         # 2 of 5 brand mentions
assert o["aas"] == 50.0
assert o["brr"] == 50.0
assert r["by_model"]["perplexity/sonar"]["accuracy"] == 100.0
strict = score_audit(audit, valid_threshold=2)["overall"]
assert strict["precision"] == 50.0 and strict["recall"] == 50.0
assert vti(o, {"mir": 50, "cf": 50, "ai_sov": 20, "soc": 0}) == 200.0
print(json.dumps(o, indent=2))
print("ok")
