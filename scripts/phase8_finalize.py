"""Merge isolated API evidence with human review; never infer a verdict from HTTP 200."""
import csv
import glob
import json
from pathlib import Path

from phase8_acceptance import FIELDS, ROOT, cases, report, validate_sources


def main():
    items = cases()
    validate_sources(items)
    by_id = {item["id"]: item for item in items}
    review = json.loads((ROOT / "tests/chatbot_eval/review.json").read_text(encoding="utf-8"))
    passed, failed = set(review["passed"]), review["failed"]
    local = {item["id"] for item in items if item["mode"] == "local"}
    if passed & set(failed) or passed | set(failed) != local:
        raise ValueError("Human review must cover each local case exactly once")
    evidence = {}
    for name in sorted(glob.glob(str(ROOT / "build/phase8-smoke-phase8_test_*.jsonl")),
                       key=lambda file: Path(file).stat().st_mtime):
        with open(name, encoding="utf-8") as stream:
            for line in stream:
                entry = json.loads(line)
                if entry["case_id"] in local:
                    evidence.setdefault(entry["case_id"], {})[entry["turn"]] = entry
    if set(evidence) != local:
        raise ValueError(f"Missing API evidence for {sorted(local - set(evidence))}")
    output_dir = ROOT / "tests/chatbot_eval"
    result_rows = []
    with (output_dir / "results.jsonl").open("w", encoding="utf-8", newline="\n") as stream:
        for item in items:
            case_id = item["id"]
            verdict = "pass" if case_id in passed else "fail" if case_id in failed else "blocked"
            if item["mode"] == "teams":
                result_rows.append({"id": case_id, "category": item["category"], "mode": "teams",
                                    "verdict": "blocked", "business_outcome": "", "notes": "Phase 4/7: chưa có kiểm thử Teams thật hai tài khoản"})
                continue
            turns = evidence[case_id]
            if set(turns) != set(range(1, len(item["turns"]) + 1)):
                raise ValueError(f"{case_id}: missing or duplicated turn evidence")
            for index in sorted(turns):
                entry = turns[index]
                record = {**entry, "expected": item["expected"], "source": item["source"],
                          "case_verdict": verdict if index == len(turns) else "context_turn",
                          "review_reason": failed.get(case_id, {}).get("reason", "")}
                stream.write(json.dumps(record, ensure_ascii=False) + "\n")
            last = turns[len(turns)]
            tag = failed.get(case_id, {}).get("tag", "")
            if case_id == "O42":
                outcome = "sensitive_input_rejected"
            elif case_id in {"F07"}:
                outcome = "clarification"
            elif case_id in {"F05", "S39", "S40"}:
                outcome = "missing_data"
            elif case_id == "S36":
                outcome = "out_of_scope"
            elif tag == "verbosity":
                outcome = "grounded_answer"
            else:
                outcome = "grounded_answer" if verdict == "pass" else "wrong_answer"
            result_rows.append({"id": case_id, "category": item["category"], "mode": "local",
                                "verdict": verdict, "business_outcome": outcome,
                                "technical_status": last.get("technical_status") or
                                    (f"HTTP {last['http_status']} {last.get('error_code') or ''}".strip()),
                                "latency_ms": last["latency_ms"], "total_tokens": last.get("total_tokens", ""),
                                "request_id": last.get("request_id", ""),
                                "actual_answer": last.get("actual_answer") or last.get("error_code") or "",
                                "failure_tags": tag, "notes": failed.get(case_id, {}).get("reason", "")})
    result_path = output_dir / "results.csv"
    with result_path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, FIELDS)
        writer.writeheader()
        writer.writerows(result_rows)
    print(json.dumps(report(items, result_path), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
