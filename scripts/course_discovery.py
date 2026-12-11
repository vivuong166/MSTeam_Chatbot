"""Build/query a local latent semantic index for the dated course snapshot."""
import argparse
import json
import os
import re
import sys
from collections import Counter
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np

from course_catalog import CODE, NAME, ENGLISH, DEFAULT_FILE, load, normalize

INDEX = DEFAULT_FILE.parent / "build" / "rag" / "courses-20261026-v1.npz"
DATE = "2026-10-26"
# Name and descriptions refer to different disciplines in this snapshot.
EXCLUDED = {"BF1016"}
FILLER = re.compile(r"\b(em muon hoc|toi muon hoc|nen hoc mon nao|nen tim mon nao|"
                    r"co mon nao|muon tim hieu|hoc phan nao|tim mon|minh muon hoc)\b")


def features(text):
    words = re.findall(r"[a-z0-9]+", normalize(text))
    return Counter(words + [a + "_" + b for a, b in zip(words, words[1:])])


def passages(rows):
    for row in rows:
        if not row[CODE] or not row[NAME] or row[CODE] in EXCLUDED:
            continue
        for field in ("Mục tiêu", "Nội dung"):
            words = row[field].split()
            for start in range(0, len(words), 50):
                excerpt = " ".join(words[start:start + 60])
                if len(excerpt) >= 45 and len(set(excerpt.split())) >= 8:
                    yield (row[CODE], row[NAME], row[ENGLISH], field, excerpt)


def unit_rows(matrix):
    return matrix / np.maximum(np.linalg.norm(matrix, axis=1, keepdims=True), 1e-8)


def build():
    docs = list(passages(load(DEFAULT_FILE)))
    counts = [features(" ".join((name, english, excerpt))) for _, name, english, _, excerpt in docs]
    freq = Counter()
    for count in counts:
        freq.update(count.keys())
    terms = [term for term, n in freq.most_common() if 2 <= n < len(docs) * 0.5][:6000]
    ids = {term: i for i, term in enumerate(terms)}
    idf = np.array([np.log((1 + len(docs)) / (1 + freq[t])) + 1 for t in terms], dtype="f")
    matrix = np.zeros((len(docs), len(terms)), dtype="f")
    for i, count in enumerate(counts):
        for term, n in count.items():
            if term in ids:
                matrix[i, ids[term]] = (1 + np.log(n)) * idf[ids[term]]
    matrix = unit_rows(matrix)
    # Randomized truncated SVD learns topic dimensions from this corpus.
    probe = np.random.default_rng(42).standard_normal((len(terms), 112), dtype=np.float32)
    basis, _ = np.linalg.qr(matrix @ probe)
    basis, _ = np.linalg.qr(matrix @ (matrix.T @ basis))
    _, _, vt = np.linalg.svd(basis.T @ matrix, full_matrices=False)
    projection = vt[:96].T.copy()
    vectors = unit_rows(matrix @ projection)
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=INDEX.parent, suffix=".npz", delete=False) as tmp:
        temp = Path(tmp.name)
    try:
        np.savez_compressed(temp, terms=terms, idf=idf, projection=projection, vectors=vectors,
                            docs=json.dumps(docs, ensure_ascii=False), source=DEFAULT_FILE.name, date=DATE)
        os.replace(temp, INDEX)
    finally:
        temp.unlink(missing_ok=True)
    print(f"{len(set(doc[0] for doc in docs))} courses, {len(docs)} passages -> {INDEX}")


def search(query):
    counts = features(FILLER.sub(" ", normalize(query)))
    with np.load(INDEX, allow_pickle=False) as data:
        terms = data["terms"].tolist()
        idf = data["idf"]
        weights = np.array([(1 + np.log(counts[t])) if t in counts else 0 for t in terms], dtype="f") * idf
        vec = weights @ data["projection"]
        scores = data["vectors"] @ (vec / max(np.linalg.norm(vec), 1e-8))
        docs = json.loads(data["docs"].item())
        source, date = data["source"].item(), data["date"].item()
    # Require textual support from the excerpt as well as a topic match.
    anchors = {t: float(w) for t, w in zip(terms, weights)
               if (w >= 4 and "_" in t) or (w >= 5 and len(t) >= 4)}
    candidates = []
    for i in np.flatnonzero(scores >= 0.48):
        overlap = anchors.keys() & features(docs[i][-1]).keys()
        if overlap:
            coverage = sum(anchors[t] for t in overlap) / sum(anchors.values())
            candidates.append((0.65 * scores[i] + 0.35 * coverage, i))
    hits = []
    used = set()
    for _, i in sorted(candidates, reverse=True):
        if len(hits) == 3:
            break
        code, name, _, field, excerpt = docs[i]
        if code not in used:
            hits.append(dict(code=code, name=name, field=field, excerpt=excerpt))
            used.add(code)
    return dict(source=source, date=date, hits=hits)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    cli = argparse.ArgumentParser()
    commands = cli.add_subparsers(dest="command", required=True)
    commands.add_parser("build")
    commands.add_parser("search").add_argument("query")
    args = cli.parse_args()
    if args.command == "build":
        build()
    else:
        print(json.dumps(search(args.query), ensure_ascii=False))
