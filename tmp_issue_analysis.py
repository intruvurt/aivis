import csv
from pathlib import Path
paths = [
    Path('client/public/url_all.csv'),
    Path('client/public/security_missing_secure_referrerpolicy_header.csv'),
    Path('client/public/security_all.csv'),
    Path('client/public/response_codes_all.csv'),
    Path('client/public/page_titles_same_as_h1.csv'),
    Path('client/public/page_titles_below_30_characters.csv'),
    Path('client/public/page_titles_all.csv'),
    Path('client/public/outlinks.csv'),
    Path('client/public/meta_keywords_all.csv'),
    Path('client/public/meta_description_all.csv'),
    Path('client/public/links_all.csv'),
    Path('client/public/link_metrics_all.csv'),
    Path('client/public/javascript_all.csv'),
    Path('client/public/issues_overview_report.csv'),
    Path('client/public/internal_html.csv'),
    Path('client/public/internal_all.csv'),
    Path('client/public/inlinks.csv'),
    Path('client/public/indexability.csv'),
    Path('client/public/h2_all.csv'),
    Path('client/public/directives_all.csv'),
    Path('client/public/content_all.csv'),
    Path('client/public/canonicals_all.csv'),
]

print('Analyzing issue report CSVs...')
for path in paths:
    print('\nFILE:', path)
    if not path.exists():
        print('  MISSING')
        continue
    with path.open('r', encoding='utf-8', newline='') as f:
        reader = csv.reader(f)
        try:
            header = next(reader)
        except StopIteration:
            print('  EMPTY')
            continue
        print('  headers:', header)
        rows = []
        total = 0
        for row in reader:
            if total < 5:
                rows.append(row)
            total += 1
        print('  total rows:', total)
        print('  sample rows:')
        for row in rows:
            print('   ', row)
