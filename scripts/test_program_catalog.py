"""Read-only program importer regression tests."""
import csv
import tempfile
import unittest
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from course_catalog import CODE, COLUMNS
from program_catalog import REQUIRED, ROOT, build_catalog, read_workbook


def workbook(path, headers, rows):
    def col(n):
        result = ''
        while n:
            n, r = divmod(n - 1, 26)
            result = chr(65 + r) + result
        return result
    xmlrows = []
    for index, values in enumerate([headers] + rows, 2):
        cells = ''.join(f'<c r="{col(i)}{index}" t="inlineStr"><is><t>{escape(str(v))}</t></is></c>'
                        for i, v in enumerate(values, 1))
        xmlrows.append(f'<row r="{index}">{cells}</row>')
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Courses" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
        z.writestr('xl/worksheets/sheet1.xml', '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + ''.join(xmlrows) + '</sheetData></worksheet>')


class ProgramCatalogTests(unittest.TestCase):
    def test_actual_sources_keep_module_occurrences_and_source_values(self):
        data = build_catalog(ROOT / 'excel')
        report = data['report']
        self.assertEqual((report['courseRows'], report['uniqueCourseCodes']), (955, 284))
        self.assertEqual(report['missingFromCsv'], [])
        file = 'Ky_thuat_May_tinh.v2023.VHV.xlsx'
        found = [r for r in data['records'] if r['courseCode'] == 'IT3160' and r['source']['file'] == file]
        self.assertEqual([r['source']['row'] for r in found], [8, 113, 118])
        self.assertEqual(len({r['moduleName'] for r in found}), 3)
        self.assertTrue(any(r['courseCode'] == 'IT4060' and r['source']['row'] == 33 and r['source']['file'] == file
                            for r in report['emptyConditionsWithCsv']))
        self.assertTrue(any(r['courseCode'] == 'EM1170' and r['field'] == 'duration' for r in report['differentValues']))
        self.assertEqual(len(report['invalidTeachingSemesters']), 198)
        self.assertTrue(any(len(w['optionalMissing']) == 2 for w in report['workbooks']))

    def test_headers_by_name_preserves_zero_and_rejects_missing(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'sample.v2023.xlsx'
            headers = list(reversed(REQUIRED))
            values = {key: 'x' for key in REQUIRED}
            values.update({'Mã Học phần': 'X1234', 'Số tín chỉ': '0', 'Chương trình đào tạo': 'P', 'Khối Module': 'M'})
            workbook(path, headers, [[values[h] for h in headers]])
            records, info = read_workbook(path)
            self.assertEqual(records[0]['credits'], '0')
            self.assertEqual(records[0]['source']['row'], 3)
            self.assertEqual(len(info['optionalMissing']), 2)
            workbook(path, headers[1:], [[values[h] for h in headers[1:]]])
            with self.assertRaises(ValueError):
                read_workbook(path)

    def test_duplicate_csv_codes_fail_closed(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            values = {key: 'x' for key in REQUIRED}
            values['Mã Học phần'] = 'X1234'
            workbook(directory / 'sample.v2023.xlsx', list(REQUIRED), [[values[h] for h in REQUIRED]])
            csv_path = directory / 'source.csv'
            with csv_path.open('w', encoding='utf-8-sig', newline='') as stream:
                writer = csv.DictWriter(stream, fieldnames=COLUMNS)
                writer.writeheader()
                writer.writerow({CODE: 'X1234'})
                writer.writerow({CODE: 'x1234'})
            with self.assertRaisesRegex(ValueError, 'Duplicate course code'):
                build_catalog(directory, csv_path)


if __name__ == '__main__':
    unittest.main()
