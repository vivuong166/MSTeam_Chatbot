"""Tra cứu và kiểm tra snapshot học phần HUST bằng thư viện chuẩn Python."""
import argparse
import csv
import json
import sys
import unicodedata
from collections import Counter
from pathlib import Path

DEFAULT_FILE = Path(__file__).resolve().parents[1] / "courses.20261026 1.csv"
CODE, NAME, ENGLISH = "Mã học phần", "Tên học phần", "Tên tiếng anh"
COLUMNS = (CODE, NAME, ENGLISH, "STT", "Thời lượng", "Số tín chỉ", "TC học phí",
           "Viện Quản lý", "Học phần điều kiện", "Trọng số", "Mục tiêu", "Nội dung")


def normalize(text):
    decomposed = unicodedata.normalize("NFD", text.casefold().replace("đ", "d"))
    return " ".join("".join(c for c in decomposed if not unicodedata.combining(c)).split())


def load(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        headers = reader.fieldnames or []
        missing = set(COLUMNS) - set(headers)
        if missing or len(set(headers)) != len(headers):
            raise ValueError(f"Header trùng hoặc thiếu cột {sorted(missing)}")
        rows = []
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"Sai số cột ở dòng {reader.line_num}")
            rows.append({k: v.strip() for k, v in row.items()})
        return rows


def report(rows):
    codes = Counter(row[CODE].upper() for row in rows if row[CODE])
    return {"records": len(rows), "uniqueCodes": len(codes),
            "duplicateCodes": sorted(k for k, count in codes.items() if count > 1),
            "missingByColumn": {key: sum(not row[key] for row in rows) for key in COLUMNS}}


def search(rows, query):
    query = normalize(query)
    if not query:
        raise ValueError("Cần nhập mã hoặc tên học phần")
    matches = []
    for row in rows:
        code, name, english = (normalize(row[k]) for k in (CODE, NAME, ENGLISH))
        if query == code:
            rank = 0
        elif query in (name, english):
            rank = 1
        elif any(value.startswith(query) for value in (code, name, english)):
            rank = 2
        elif query in name or query in english:
            rank = 3
        else:
            continue
        matches.append((rank, row))
    return [row for _, row in sorted(matches, key=lambda item: (item[0], item[1][CODE]))]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=DEFAULT_FILE)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("report")
    lookup = commands.add_parser("search")
    lookup.add_argument("query")
    lookup.add_argument("--limit", type=int, default=5)
    args = parser.parse_args()
    try:
        rows = load(args.file)
        if args.command == "report":
            result = report(rows)
        else:
            if args.limit < 1:
                parser.error("--limit phải lớn hơn 0")
            found = search(rows, args.query)
            result = {"total": len(found), "results": found[:args.limit]}
        print(json.dumps({"source": args.file.name, **result}, ensure_ascii=False, indent=2))
    except (OSError, ValueError, csv.Error) as error:
        parser.exit(1, f"Lỗi catalog: {error}\n")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
