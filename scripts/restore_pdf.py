#!/usr/bin/env python3
"""
Attempt to locate the original whitepaper in the user's Downloads folder and copy
it into client/public to restore the original PDF layout.
"""
import os
import shutil
from pathlib import Path

candidates = [
    'AiVIS_WhitePaper_2026 (May) (1).pdf',
    'AiVIS_WhitePaper_2026 (May).pdf',
    'AiVIS_WhitePaper_2026.pdf',
    'AiVIS_WhitePaper_2026_May_1.pdf',
    'AiVIS_WhitePaper_2026_May.pdf',
]

home = Path.home()
downloads = home / 'Downloads'
dest = Path.cwd() / 'client' / 'public' / 'aivis-cite-ledger-ai-citation-readiness-white-paper.pdf'

found = None
for name in candidates:
    src = downloads / name
    if src.exists():
        found = src
        break

if found:
    try:
        shutil.copy2(found, dest)
        print('COPIED', found, '->', dest)
        print('DEST_SIZE', dest.stat().st_size)
    except Exception as e:
        print('ERROR_COPY', e)
        raise
else:
    print('NOT_FOUND in', downloads)
    # show matching AiVIS files to help diagnose
    try:
        for p in downloads.iterdir():
            if 'AiVIS' in p.name:
                print('CAND', p.name)
    except Exception as e:
        print('ERR_LIST', e)
    raise SystemExit(2)
