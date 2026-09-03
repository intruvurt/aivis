$ErrorActionPreference = 'Continue'
$dir = 'c:\Users\Ma$e\Desktop\aivis\aivis'
Write-Host "Working directory: $dir"
Write-Host "Exists: $(Test-Path $dir)"
Set-Location $dir
npm ci --include=optional
Write-Host "Exit code: $LASTEXITCODE"
