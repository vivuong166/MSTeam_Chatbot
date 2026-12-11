"""Read-only importer for the supplied XLSX course-program workbooks.

Uses the Python standard library; no workbook is modified. XLSX values are
read by header and original row numbers are retained as provenance.
"""
import argparse
import json
import posixpath
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from course_catalog import CODE, DEFAULT_FILE, load as load_csv, normalize

ROOT = Path(__file__).resolve().parents[1]
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      'p': 'http://schemas.openxmlformats.org/package/2006/relationships'}
REQUIRED = ('Chương trình đào tạo', 'Khối Module', 'Mã Học phần', 'Tên Học phần',
            'Số tín chỉ', 'Phân bố tín chỉ', 'Học phần điều kiện', 'Bắt buộc/Tự chọn',
            'Học kỳ chuẩn', 'Học kỳ giảng dạy')


def text_cell(cell, shared):
    kind = cell.get('t')
    if kind == 'inlineStr':
        return ''.join(t.text or '' for t in cell.findall('.//m:is//m:t', NS)).strip()
    value = cell.find('m:v', NS)
    if value is None or value.text is None:
        return ''
    if kind == 's':
        return shared[int(value.text)].strip()
    return value.text.strip()


def read_workbook(path):
    with zipfile.ZipFile(path) as archive:
        workbook = ET.fromstring(archive.read('xl/workbook.xml'))
        sheets = workbook.findall('m:sheets/m:sheet', NS)
        matches = [sheet for sheet in sheets if sheet.get('name') == 'Courses']
        if len(matches) != 1:
            raise ValueError(f'{path.name}: sheet Courses missing or duplicated')
        rels = ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
        relationship = matches[0].get(f'{{{NS["r"]}}}id')
        targets = [r.get('Target') for r in rels.findall('p:Relationship', NS)
                   if r.get('Id') == relationship and r.get('TargetMode') != 'External']
        if len(targets) != 1:
            raise ValueError(f'{path.name}: invalid worksheet relationship')
        target = targets[0].lstrip('/')
        worksheet = target if target.startswith('xl/') else posixpath.normpath('xl/' + target)
        if not worksheet.startswith('xl/'):
            raise ValueError(f'{path.name}: invalid worksheet path')
        shared = []
        if 'xl/sharedStrings.xml' in archive.namelist():
            root = ET.fromstring(archive.read('xl/sharedStrings.xml'))
            shared = [''.join(t.text or '' for t in entry.findall('.//m:t', NS))
                      for entry in root.findall('m:si', NS)]
        sheet = ET.fromstring(archive.read(worksheet))
        parsed = []
        for row in sheet.findall('m:sheetData/m:row', NS):
            cells = {}
            for cell in row.findall('m:c', NS):
                match = re.match(r'^([A-Z]+)\d+$', cell.get('r', ''))
                if not match:
                    raise ValueError(f'{path.name}: invalid cell reference')
                cells[match.group(1)] = text_cell(cell, shared)
            parsed.append((int(row.get('r')), cells))
    header_matches = [(i, cells) for i, cells in parsed if 'Mã Học phần' in cells.values()]
    if len(header_matches) != 1:
        raise ValueError(f'{path.name}: expected exactly one header row')
    header_row, header_cells = header_matches[0]
    headers = [v for v in header_cells.values() if v]
    if len(headers) != len(set(headers)):
        raise ValueError(f'{path.name}: duplicate headers')
    columns = {value: col for col, value in header_cells.items() if value}
    missing = set(REQUIRED) - set(columns)
    if missing:
        raise ValueError(f'{path.name}: missing required columns {sorted(missing)}')
    version = re.search(r'\.v(\d{4})\.', path.name, re.I)
    version = 'v' + version.group(1) if version else None
    records = []
    for row_number, cells in parsed:
        if row_number <= header_row:
            continue
        values = {name: cells.get(column, '') for name, column in columns.items()}
        source_code = values['Mã Học phần']
        if not source_code:
            continue
        records.append({
            'courseCode': source_code.upper(), 'originalCourseCode': source_code,
            'courseName': values['Tên Học phần'], 'programName': values['Chương trình đào tạo'],
            'moduleName': values['Khối Module'], 'classification': values['Bắt buộc/Tự chọn'],
            'credits': values['Số tín chỉ'], 'duration': values['Phân bố tín chỉ'],
            'condition': values['Học phần điều kiện'], 'standardSemester': values['Học kỳ chuẩn'],
            'teachingSemester': values['Học kỳ giảng dạy'],
            'source': {'file': path.name, 'sheet': 'Courses', 'row': row_number, 'version': version}
        })
    return records, {'file': path.name, 'headerRow': header_row, 'headers': headers,
                     'optionalMissing': [h for h in ('Sách giáo trình', 'Tài liệu tham khảo') if h not in columns]}


def build_catalog(directory, csv_path=DEFAULT_FILE):
    files = sorted(directory.glob('*.xlsx'))
    if not files:
        raise ValueError('No XLSX workbooks found')
    all_records, workbooks = [], []
    for file in files:
        records, metadata = read_workbook(file)
        all_records.extend(records)
        workbooks.append(metadata)
    csv_rows = {}
    for row in load_csv(csv_path):
        code = row[CODE].upper()
        if not code:
            continue
        if code in csv_rows:
            raise ValueError(f'Duplicate course code in CSV: {code}')
        csv_rows[code] = row
    diffs, missing_codes, invalid_semesters, missing_fields = [], set(), [], Counter()
    empty_conditions_with_csv = []
    occurrences = {}
    for record in all_records:
        occurrences.setdefault((record['source']['file'], record['courseCode']), []).append(record['source'])
        for field in ('courseName', 'programName', 'moduleName', 'classification', 'credits'):
            if not record[field]:
                missing_fields[field] += 1
        csv_row = csv_rows.get(record['courseCode'])
        if csv_row is None:
            missing_codes.add(record['courseCode'])
        else:
            if not record['condition'] and csv_row['Học phần điều kiện']:
                empty_conditions_with_csv.append({'courseCode': record['courseCode'],
                    'csvCondition': csv_row['Học phần điều kiện'], 'source': record['source']})
            for field, csv_name in [('courseName', 'Tên học phần'), ('credits', 'Số tín chỉ'),
                                    ('duration', 'Thời lượng'), ('condition', 'Học phần điều kiện')]:
                excel_value, csv_value = record[field], csv_row[csv_name]
                # An empty Excel cell never erases a populated CSV value.
                if excel_value and csv_value and normalize(excel_value) != normalize(csv_value):
                    if field == 'credits':
                        try:
                            if float(excel_value) == float(csv_value):
                                continue
                        except ValueError:
                            pass
                    diffs.append({'courseCode': record['courseCode'], 'field': field,
                                  'excel': excel_value, 'csv': csv_value, 'source': record['source']})
        value = record['teachingSemester']
        if value and value != '-' and any(not re.fullmatch(r'\d{5}', p.strip()) for p in value.split(',')):
            invalid_semesters.append({'courseCode': record['courseCode'], 'value': value, 'source': record['source']})
    programs = sorted({(r['programName'], r['source']['file'], r['source']['version']) for r in all_records})
    return {'importedAt': datetime.now(timezone.utc).isoformat(),
            'records': all_records,
            'programs': [{'name': name, 'file': file, 'version': version} for name, file, version in programs],
            'report': {'workbooks': workbooks, 'courseRows': len(all_records),
                       'uniqueCourseCodes': len({r['courseCode'] for r in all_records}),
                       'missingFromCsv': sorted(missing_codes), 'missingFields': dict(missing_fields),
                       'differentValues': diffs, 'invalidTeachingSemesters': invalid_semesters,
                       'emptyConditionsWithCsv': empty_conditions_with_csv,
                       'repeatedInWorkbook': [{'file': file, 'courseCode': code, 'occurrences': sources}
                                              for (file, code), sources in occurrences.items() if len(sources) > 1],
                       'csvSource': csv_path.name}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=ROOT / 'excel')
    parser.add_argument('--csv', type=Path, default=DEFAULT_FILE)
    parser.add_argument('--report', action='store_true', help='Print audit summary only')
    args = parser.parse_args()
    try:
        catalog = build_catalog(args.directory, args.csv)
        print(json.dumps(catalog['report'] if args.report else catalog, ensure_ascii=False))
    except (OSError, ValueError, KeyError, IndexError, zipfile.BadZipFile, ET.ParseError) as error:
        parser.exit(1, f'Program catalog error: {error}\n')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
