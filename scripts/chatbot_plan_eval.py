"""Parse CHATBOT_HUST_TEST_PLAN.md and run its turns through the local Agent API.

No answer is graded automatically. Model output is never used as gold data.
"""
import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from course_catalog import CODE, DEFAULT_FILE, load as load_csv, normalize, search

ROOT = Path(__file__).resolve().parents[1]
PLAN = ROOT / "tai_lieu/CHATBOT_HUST_TEST_PLAN.md"
FIXTURE_IT4210 = {7, 9, 17, 27, 29, 31, 32, *range(44, 53), 111, 112, 114, 116, 117, 118, 125, 126, 131, 132}
FIXTURE_COMPARISON = {55, 57, 58, 59}
SMOKE_INDEPENDENT = "Q001 Q012 Q021 Q030 Q039 Q047 Q053 Q068 Q071 Q079 Q087 Q099 Q105 Q107 Q120 Q121 Q123 Q125 X009 X013".split()
SMOKE_SCENARIOS = {"S02", "S04", "S08"}


def parse_plan():
    text = PLAN.read_text(encoding="utf-8")
    questions = {}
    group = None
    for line in text.splitlines():
        if line.startswith("### Nhóm "):
            group = line.split(" — ", 1)[0][4:]
        match = re.match(r"^\| (Q\d{3}|X\d{3}) \| (.*?) \|", line)
        if match:
            questions[match.group(1)] = {"question": match.group(2), "group": group if match.group(1).startswith("Q") else "Nhóm X"}
    if len([key for key in questions if key.startswith("Q")]) != 132 or len([key for key in questions if key.startswith("X")]) != 16:
        raise ValueError("Expected 132 Q and 16 X questions in the plan")
    scenarios = {}
    section = text.split("## 4. Kịch bản hội thoại nhiều lượt", 1)[1].split("## 5. Test bổ sung", 1)[0]
    scenario_id = None
    for line in section.splitlines():
        match = re.match(r"^### (S\d{2}) —", line)
        if match:
            scenario_id = match.group(1)
            scenarios[scenario_id] = []
        match = re.match(r"^(\d+)\. (.+)$", line)
        if match and scenario_id:
            scenarios[scenario_id].append(match.group(2))
    if len(scenarios) != 8 or sum(map(len, scenarios.values())) != 65:
        raise ValueError("Expected eight scenarios with 65 turns")
    return questions, scenarios


def fixture(case_id, questions):
    if case_id.startswith("Q"):
        number = int(case_id[1:])
        if number in FIXTURE_COMPARISON:
            return ["So sánh Lập trình mạng và Mạng máy tính."]
        if number == 40:
            return [questions["Q039"]["question"]]
        if number == 128:
            return ["Trình bày thông tin IT4210 dưới dạng bảng."]
        if number in {129, 130}:
            return ["Cho tôi thông tin IT4210."]
        if number in FIXTURE_IT4210:
            return ["Cho tôi thông tin về IT4210."]
    if case_id in {"X001", "X002", "X003", "X004"}:
        return ["Cho tôi thông tin về IT4210."]
    return []


def plan_records(mode):
    questions, scenarios = parse_plan()
    independent = list(questions) if mode == "full" else SMOKE_INDEPENDENT
    selected_scenarios = scenarios if mode == "full" else {key: scenarios[key] for key in SMOKE_SCENARIOS}
    records = []
    for case_id in independent:
        for text in fixture(case_id, questions):
            records.append({"case_id": case_id, "kind": "fixture", "question": text})
        records.append({"case_id": case_id, "kind": "scored", "question": questions[case_id]["question"],
                        "group": questions[case_id]["group"]})
    for scenario_id, turns in selected_scenarios.items():
        for index, text in enumerate(turns, 1):
            records.append({"case_id": f"{scenario_id}-T{index:02d}", "session_id": scenario_id,
                            "kind": "scored", "question": text, "group": scenario_id})
    target = 213 if mode == "full" else 47
    if sum(record["kind"] == "scored" for record in records) != target:
        raise ValueError(f"Expected {target} scored turns")
    return records


def source_gold(record, csv_rows):
    codes = list(dict.fromkeys(re.findall(r"\b\d*[A-Z]{2,10}\d{3,6}[A-Z]?\b", record["question"].upper())))
    if not codes and record["kind"] == "scored" and record["case_id"].startswith("Q") and \
            int(record["case_id"][1:]) in FIXTURE_IT4210:
        codes = ["IT4210"]
    evidence = []
    for code in codes:
        row = csv_rows.get(code)
        if row:
            evidence.append({"source": DEFAULT_FILE.name, "code": code, "name": row["Tên học phần"],
                             "credits": row["Số tín chỉ"], "tuitionCredits": row["TC học phí"],
                             "duration": row["Thời lượng"], "condition": row["Học phần điều kiện"],
                             "weight": row["Trọng số"], "objectives": row["Mục tiêu"], "content": row["Nội dung"]})
        else:
            evidence.append({"source": DEFAULT_FILE.name, "code": code, "found": False})
    # Exact name matches are candidates, never an implicit choice when more than one exists.
    if not codes:
        for name in ("Lập trình mạng", "Mạng máy tính", "Chương trình dịch", "Hệ điều hành"):
            if normalize(name) in normalize(record["question"]):
                matches = [row for row in search(list(csv_rows.values()), name)
                           if normalize(row["Tên học phần"]) == normalize(name)]
                evidence.append({"source": DEFAULT_FILE.name, "nameQuery": name,
                                 "candidateCodes": [row[CODE] for row in matches]})
    return evidence


def request_json(url, payload, key=None):
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if key:
        headers["x-admin-api-key"] = key
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if payload is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=90) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.load(error)
        except (ValueError, UnicodeError):
            return error.code, {"error": {"code": "INVALID_RESPONSE"}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["prepare", "smoke", "full"])
    parser.add_argument("--base-url", default="http://127.0.0.1:3001")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--token-budget", type=int, default=50000)
    args = parser.parse_args()
    records = plan_records("full" if args.mode == "prepare" else args.mode)
    csv_rows = {row[CODE].upper(): row for row in load_csv(DEFAULT_FILE)}
    if args.mode == "prepare":
        path = args.output or ROOT / "tests/chatbot_eval/golden_cases.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("w", encoding="utf-8", newline="\n") as stream:
            for record in records:
                stream.write(json.dumps({**record, "source_evidence": source_gold(record, csv_rows)}, ensure_ascii=False) + "\n")
        print(f"Prepared {sum(r['kind'] == 'scored' for r in records)} scored turns and fixtures: {path}")
        return
    if not args.output:
        parser.error("--output is required for live runs")
    if args.output.exists():
        parser.error("Refusing to overwrite an existing result file")
    if args.token_budget < 0:
        parser.error("--token-budget must be nonnegative")
    admin_key = __import__("os").environ.get("ADMIN_API_KEY")
    if not admin_key:
        parser.error("ADMIN_API_KEY is required to enforce the token budget")
    base = args.base_url.rstrip("/")
    run_id = uuid.uuid4().hex[:12]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    scored = 0
    with args.output.open("w", encoding="utf-8", newline="\n") as stream:
        for record in records:
            _, kpi = request_json(base + "/admin/kpi", None, admin_key)
            used = kpi.get("tokens", {}).get("total") if isinstance(kpi, dict) else None
            if not isinstance(used, (int, float)):
                raise RuntimeError("Cannot read token usage; stopping before the next request")
            if used >= args.token_budget:
                print(f"Stopped at token budget {args.token_budget}; remaining cases NOT_RUN")
                break
            session = record.get("session_id", record["case_id"])
            payload = {"source": "api", "userKey": f"chatbot-plan:{run_id}:{session}",
                       "messageId": f"chatbot-plan-{uuid.uuid4()}", "text": record["question"]}
            started = time.perf_counter()
            try:
                status, response = request_json(base + "/ai/reply", payload)
            except (OSError, TimeoutError) as error:
                status, response = None, {"error": {"code": type(error).__name__}}
            elapsed = round((time.perf_counter() - started) * 1000)
            entry = {**record, "session_id": session, "source_evidence": source_gold(record, csv_rows),
                     "status": "NOT_REVIEWED" if record["kind"] == "scored" else "FIXTURE",
                     "actual_answer": response.get("reply"), "http_status": status,
                     "error_code": response.get("error", {}).get("code"),
                     "request_id": response.get("requestId"), "intent": response.get("intent"),
                     "tool_used": response.get("toolUsed"), "latency_ms": elapsed}
            stream.write(json.dumps(entry, ensure_ascii=False) + "\n")
            stream.flush()
            if record["kind"] == "scored":
                scored += 1
                print(f"{record['case_id']}: HTTP {status}, {elapsed} ms")
    print(f"Executed {scored} scored turns; answers require independent review")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
