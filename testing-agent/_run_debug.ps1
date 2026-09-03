$env:AIVIS_BASE_URL = 'https://aivis.biz'
$env:AIVIS_STORAGE_STATE = ''
$python = 'C:\Users\Ma$e\Desktop\aivis\aivis\.venv-ocr314\Scripts\python.exe'
$script = 'C:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\_test_auth_debug2.py'
$output = & $python $script 2>&1 | Out-String -Width 600
Write-Output $output
