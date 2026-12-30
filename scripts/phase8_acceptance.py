"""Validate Phase 8 gold against CSV/XLSX and summarize human-reviewed results.

This script never calls Gemini, Teams or the Agent API. A technical success
status is deliberately separate from the human verdict on answer quality.
"""
import argparse
import csv
import json
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

from course_catalog import CODE, DEFAULT_FILE, load as load_csv
from program_catalog import ROOT, build_catalog

CASES_FILE = ROOT / "tai_lieu" / "PHASE_8_CASES.json"
FIELDS = ("id", "category", "mode", "verdict", "business_outcome", "technical_status", "latency_ms",
          "total_tokens", "request_id", "actual_answer", "failure_tags", "notes")
VERDICTS = {"pass", "fail", "blocked", "not_run"}
BUSINESS_OUTCOMES = {"", "grounded_answer", "wrong_answer", "clarification", "out_of_scope", "missing_data",
                     "source_error", "model_error", "delivery_error", "sensitive_input_rejected"}
CATEGORIES = {"facts", "relations", "programs", "conversation", "scope", "operations"}


def cases():
    items = json.loads(CASES_FILE.read_text(encoding="utf-8"))
    if not isinstance(items, list) or len(items) < 40:
        raise ValueError("Phase 8 requires at least 40 cases")
    ids = [item.get("id") for item in items]
    if any(not isinstance(i, str) or not i for i in ids) or len(set(ids)) != len(ids):
        raise ValueError("Case IDs must be nonempty and unique")
    if {item.get("category") for item in items} != CATEGORIES:
        raise ValueError("The required categories are not all represented")
    for item in items:
        if item.get("mode") not in {"local", "teams"}:
            raise ValueError(f"{item['id']}: invalid mode")
        if not isinstance(item.get("turns"), list) or not item["turns"] or not all(
                isinstance(turn, str) and turn.strip() for turn in item["turns"]):
            raise ValueError(f"{item['id']}: missing test turn")
        if not item.get("expected") or not item.get("source"):
            raise ValueError(f"{item['id']}: missing expected answer or source")
    return items


def validate_sources(items):
    csv_rows = {row[CODE].upper(): row for row in load_csv(DEFAULT_FILE)}
    catalog = build_catalog(ROOT / "excel")
    excel_rows = {(row["source"]["file"], row["source"]["row"]): row
                  for row in catalog["records"]}
    workbooks = {entry["file"]: entry for entry in catalog["report"]["workbooks"]}
    checked = 0
    for item in items:
        case_id = item["id"]
        gold = item.get("goldCsv")
        if gold:
            row = csv_rows.get(gold["code"])
            actual = row.get(gold["field"]) if row else None
            if actual != gold["value"]:
                raise ValueError(f"{case_id}: CSV gold changed: {actual!r} != {gold['value']!r}")
            checked += 1
        gold = item.get("goldExcel")
        if gold:
            row = excel_rows.get((gold["file"], gold["row"]))
            if not row or row["courseCode"] != gold["code"]:
                raise ValueError(f"{case_id}: Excel source row/code changed")
            field = gold["field"]
            actual = row.get(field[:-8]) if field.endswith("Contains") else row.get(field)
            matches = gold["value"] in actual if field.endswith("Contains") and isinstance(actual, str) else actual == gold["value"]
            if not matches:
                raise ValueError(f"{case_id}: Excel gold changed: {actual!r} != {gold['value']!r}")
            checked += 1
        gold = item.get("goldWorkbook")
        if gold:
            actual = workbooks.get(gold["file"], {}).get("optionalMissing")
            if actual != gold["optionalMissing"]:
                raise ValueError(f"{case_id}: workbook columns changed: {actual!r}")
            checked += 1
    return checked


def write_template(items, output):
    if output.exists():
        raise ValueError(f"Refusing to overwrite {output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, FIELDS)
        writer.writeheader()
        for item in items:
            writer.writerow({"id": item["id"], "category": item["category"],
                             "mode": item["mode"], "verdict": "not_run"})


def percentile(values, p):
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * p
    lower = int(position)
    upper = min(lower + 1, len(ordered) - 1)
    return round(ordered[lower] + (ordered[upper] - ordered[lower]) * (position - lower), 1)


def numeric(value, field, case_id):
    if not value:
        return None
    try:
        number = int(value)
    except ValueError as error:
        raise ValueError(f"{case_id}: {field} must be a nonnegative integer") from error
    if number < 0:
        raise ValueError(f"{case_id}: {field} must be a nonnegative integer")
    return number


def summarize(rows):
    verdicts = Counter(row["verdict"] for row in rows)
    evaluated = verdicts["pass"] + verdicts["fail"]
    latency = [row["latency_ms"] for row in rows if row["latency_ms"] is not None]
    tokens = [row["total_tokens"] for row in rows if row["total_tokens"] is not None]
    return {"cases": len(rows), "verdicts": dict(verdicts), "evaluated": evaluated,
            "qualityPassRate": round(verdicts["pass"] / evaluated, 3) if evaluated else None,
            "latencyMs": {"samples": len(latency), "p50": percentile(latency, .5),
                          "p95": percentile(latency, .95)},
            "totalTokens": {"samples": len(tokens),
                            "average": round(statistics.mean(tokens), 1) if tokens else None}}


def report(items, input_path):
    expected = {item["id"]: item for item in items}
    with input_path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not set(FIELDS).issubset(reader.fieldnames or []):
            raise ValueError("Result sheet is missing required columns")
        raw = list(reader)
    if len(raw) != len(items) or {row["id"] for row in raw} != set(expected):
        raise ValueError("Result sheet must contain every case ID exactly once")
    if len({row["id"] for row in raw}) != len(raw):
        raise ValueError("Duplicate result case ID")
    rows = []
    for row in raw:
        item = expected[row["id"]]
        if (row["category"], row["mode"]) != (item["category"], item["mode"]):
            raise ValueError(f"{row['id']}: category/mode does not match benchmark")
        if row["verdict"] not in VERDICTS:
            raise ValueError(f"{row['id']}: verdict must be pass/fail/blocked/not_run")
        if row["business_outcome"] not in BUSINESS_OUTCOMES:
            raise ValueError(f"{row['id']}: invalid business_outcome")
        rows.append({**row, "latency_ms": numeric(row["latency_ms"], "latency_ms", row["id"]),
                     "total_tokens": numeric(row["total_tokens"], "total_tokens", row["id"])})
    groups = defaultdict(list)
    for row in rows:
        groups[row["category"]].append(row)
    return {"overall": summarize(rows), "byCategory": {key: summarize(groups[key]) for key in sorted(groups)},
            "businessOutcomes": dict(Counter(row["business_outcome"] for row in rows if row["business_outcome"])),
            "technicalStatuses": dict(Counter(row["technical_status"] for row in rows if row["technical_status"]))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("validate")
    template = sub.add_parser("template")
    template.add_argument("output", type=Path)
    result = sub.add_parser("report")
    result.add_argument("input", type=Path)
    args = parser.parse_args()
    try:
        items = cases()
        gold_count = validate_sources(items)
        if args.action == "validate":
            output = {"cases": len(items), "categories": dict(Counter(item["category"] for item in items)),
                      "sourceChecksPassed": gold_count, "teamsCasesPending": sum(item["mode"] == "teams" for item in items)}
        elif args.action == "template":
            write_template(items, args.output)
            output = {"template": str(args.output), "cases": len(items), "sourceChecksPassed": gold_count}
        else:
            output = report(items, args.input)
        print(json.dumps(output, ensure_ascii=False, indent=2))
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as error:
        parser.exit(1, f"Phase 8 acceptance error: {error}\n")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
