"""Attach human smoke verdicts to captured API turns; report coverage and metrics."""
import argparse
import json
import statistics
from collections import Counter, defaultdict
from pathlib import Path

from chatbot_plan_eval import ROOT, plan_records


def percentile(values, portion):
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * portion
    low = int(position)
    return round(ordered[low] + (ordered[min(low + 1, len(ordered) - 1)] - ordered[low]) * (position - low), 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "tests/chatbot_eval/plan_smoke_results.jsonl")
    args = parser.parse_args()
    review = json.loads((ROOT / "tests/chatbot_eval/plan_smoke_review.json").read_text(encoding="utf-8"))
    passed = set(review["passed"])
    failed = review["failed"]
    expected = {record["case_id"] for record in plan_records("smoke") if record["kind"] == "scored"}
    if passed & set(failed) or passed | set(failed) != expected:
        raise ValueError("Review must cover all 47 scored IDs exactly once")
    rows = [json.loads(line) for line in args.input.read_text(encoding="utf-8").splitlines() if line.strip()]
    scored = [row for row in rows if row["kind"] == "scored"]
    if {row["case_id"] for row in scored} != expected or len(scored) != 47:
        raise ValueError("API result must contain all 47 scored turns")
    groups = defaultdict(Counter)
    for row in rows:
        case_id = row["case_id"]
        if row["kind"] == "fixture":
            row["status"] = "FIXTURE"
            continue
        row["status"] = "PASS" if case_id in passed else "FAIL"
        row["failure_tags"] = [] if case_id in passed else [failed[case_id].split(":", 1)[0]]
        row["review_reason"] = "" if case_id in passed else failed[case_id].split(":", 1)[-1].strip()
        key = case_id.split("-")[0] if case_id.startswith("S") else row["group"]
        groups[key][row["status"]] += 1
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8")
    latency = [row["latency_ms"] for row in scored]
    total_tokens = sum(row.get("total_tokens") or 0 for row in rows)
    scenarios = {key: all(row["status"] == "PASS" for row in scored if row["case_id"].startswith(key + "-"))
                 for key in ("S02", "S04", "S08")}
    summary = {"scored": 47, "fixtures": len(rows) - 47, "pass": len(passed), "fail": len(failed),
               "passRate": round(len(passed) / 47, 3), "scenarioAllPass": scenarios,
               "byGroup": {key: dict(value) for key, value in groups.items()},
               "latencyMs": {"p50": percentile(latency, .5), "p95": percentile(latency, .95)},
               "totalGeminiTokens": total_tokens, "output": str(args.output)}
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
