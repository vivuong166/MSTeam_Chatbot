import csv
import tempfile
import unittest
from pathlib import Path

from course_catalog import CODE, NAME, ENGLISH, COLUMNS, load, report, search


class CatalogTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "courses.csv"
        with self.path.open("w", encoding="utf-8-sig", newline="") as stream:
            writer = csv.DictWriter(stream, fieldnames=COLUMNS)
            writer.writeheader()
            writer.writerow({CODE: " A12 ", NAME: "Điện tử", ENGLISH: "Electronics",
                             "Nội dung": 'Mạch, "tín hiệu"\nvà đo lường'})
            writer.writerow({CODE: "A123", NAME: "Điện tử nâng cao"})

    def test_lookup(self):
        rows = load(self.path)
        for query in ("a12", " dien   tu ", "Electronics"):
            self.assertEqual(search(rows, query)[0][CODE], "A12")
        self.assertEqual(len(search(rows, "dien tu")), 2)
        self.assertEqual(search(rows, "XYZ"), [])
        with self.assertRaises(ValueError):
            search(rows, "  ")
        self.assertEqual(rows[0]["Nội dung"], 'Mạch, "tín hiệu"\nvà đo lường')

    def test_quality(self):
        rows = load(self.path)
        summary = report(rows + [rows[0]])
        self.assertEqual(summary["uniqueCodes"], 2)
        self.assertEqual(summary["duplicateCodes"], ["A12"])
        self.assertEqual(summary["missingByColumn"][ENGLISH], 1)

    def test_invalid_input(self):
        with self.path.open("a", encoding="utf-8") as stream:
            stream.write("A12,short\n")
        with self.assertRaises(ValueError):
            load(self.path)
        self.path.write_text("unexpected\n", encoding="utf-8")
        with self.assertRaises(ValueError):
            load(self.path)


if __name__ == "__main__":
    unittest.main()
