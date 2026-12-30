"""Run selected Phase 8 cases through the real local /ai/reply endpoint.

Requires an explicit test-database flag because every request writes synthetic
conversation data and may spend Gemini tokens. No model or retrieval is mocked.
"""
import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from phase8_acceptance import cases


def local_base_url(value):
    parsed = urllib.parse.urlparse(value)
    if parsed.scheme != "http" or parsed.hostname not in {"localhost", "127.0.0.1"} or parsed.username or parsed.password:
        raise ValueError("API URL must be HTTP localhost/127.0.0.1 without credentials")
    return value.rstrip("/")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://localhost:3001")
    parser.add_argument("--ids", required=True, help="Comma-separated case IDs, e.g. F01,R10,H30")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--test-database-confirmed", action="store_true")
    args = parser.parse_args()
    if not args.test_database_confirmed:
        parser.error("Confirm a separate test database with --test-database-confirmed")
    try:
        base = local_base_url(args.base_url)
        by_id = {item["id"]: item for item in cases()}
        selected_ids = [value.strip() for value in args.ids.split(",") if value.strip()]
        if not selected_ids or len(set(selected_ids)) != len(selected_ids):
            raise ValueError("Case IDs must be present and unique")
        selected = [by_id[case_id] for case_id in selected_ids]
        if any(item["mode"] != "local" for item in selected):
            raise ValueError("Teams cases cannot be run through the local API")
        if args.output.exists():
            raise ValueError(f"Refusing to overwrite {args.output}")
        args.output.parent.mkdir(parents=True, exist_ok=True)
        run_id = uuid.uuid4().hex[:12]
        count = 0
        with args.output.open("w", encoding="utf-8", newline="\n") as stream:
            for item in selected:
                user_key = f"phase8:{run_id}:{item['id']}"
                first_message_id = None
                for index, turn in enumerate(item["turns"], 1):
                    repeated = item["id"] == "O43" and index == 2
                    message_id = first_message_id if repeated else f"phase8-{uuid.uuid4()}"
                    if first_message_id is None:
                        first_message_id = message_id
                    text = item["turns"][0] if repeated else turn
                    payload = json.dumps({"source": "api", "userKey": user_key,
                                          "messageId": message_id, "text": text}, ensure_ascii=False).encode("utf-8")
                    request = urllib.request.Request(base + "/ai/reply", data=payload,
                                                     headers={"Content-Type": "application/json"}, method="POST")
                    started = time.perf_counter()
                    try:
                        with urllib.request.urlopen(request, timeout=90) as response:
                            http_status = response.status
                            body = response.read().decode("utf-8")
                    except urllib.error.HTTPError as error:
                        http_status = error.code
                        body = error.read().decode("utf-8")
                    except (OSError, UnicodeError) as error:
                        http_status = None
                        body = json.dumps({"error": {"code": "TRANSPORT_ERROR", "message": type(error).__name__}})
                    latency_ms = round((time.perf_counter() - started) * 1000)
                    try:
                        result = json.loads(body)
                    except json.JSONDecodeError:
                        result = {"error": {"code": "INVALID_RESPONSE"}}
                    if not isinstance(result, dict):
                        result = {"error": {"code": "INVALID_RESPONSE"}}
                    error_body = result.get("error")
                    if not isinstance(error_body, dict):
                        error_body = {}
                    entry = {"case_id": item["id"], "turn": index, "question": text,
                             "actual_answer": result.get("reply"), "http_status": http_status,
                             "error_code": error_body.get("code"),
                             "request_id": result.get("requestId"), "intent": result.get("intent"),
                             "tool_used": result.get("toolUsed"), "deduplicated": result.get("deduplicated"),
                             "latency_ms": latency_ms, "verdict": "NOT_REVIEWED"}
                    stream.write(json.dumps(entry, ensure_ascii=False) + "\n")
                    stream.flush()
                    count += 1
                    print(f"{item['id']} turn {index}: HTTP {http_status}, {latency_ms} ms")
        print(f"Wrote {count} turns to {args.output}; answers still need independent review")
    except (KeyError, OSError, ValueError) as error:
        parser.exit(1, f"Phase 8 local run error: {error}\n")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
