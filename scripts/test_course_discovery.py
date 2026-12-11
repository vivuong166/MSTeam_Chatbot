"""Run after npm run rag:ingest against the actual snapshot."""
import unittest

from course_discovery import DEFAULT_FILE, load, normalize, search


class DiscoveryEvaluation(unittest.TestCase):
    def test_positive_and_citations(self):
        rows = {row["Mã học phần"]: row for row in load(DEFAULT_FILE)}
        for need, relevant in [
            ("Em muốn học cách vi xử lý giao tiếp với cảm biến", {"IT4160", "ET3300"}),
            ("lap trinh vi dieu khien", {"EE3481", "IT4210"}),
            ("điều khiển robot", {"ME4282", "ME4198"}),
        ]:
            with self.subTest(need=need):
                hits = search(need)["hits"]
                codes = {hit["code"] for hit in hits}
                self.assertTrue(relevant & codes)
                self.assertEqual(len(hits), len(codes))
                self.assertLessEqual(len(hits), 3)
                for hit in hits:
                    row = rows[hit["code"]]
                    self.assertNotEqual(hit["code"], "BF1016")
                    self.assertEqual(row["Tên học phần"], hit["name"])
                    self.assertIn(normalize(hit["excerpt"]), normalize(row[hit["field"]]))

    def test_abstention(self):
        for need in ["Em muốn học cách bói bài tarot", "Em muốn học", "zzzzxxxx"]:
            with self.subTest(need=need):
                self.assertEqual(search(need)["hits"], [])


if __name__ == "__main__":
    unittest.main()
