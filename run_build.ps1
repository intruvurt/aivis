# Build script
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Set-Location 'c:\dev\aivis.git\aivis\server'
$output = & npm run build 2>&1
$output | Out-File -FilePath 'c:\dev\aivis.git\aivis\build_result.txt' -Encoding UTF8
Write-Host "Done. Exit code: $LASTEXITCODE"
