# Build shared package
$ErrorActionPreference = 'Continue'
$sharedPath = Join-Path $env:USERPROFILE 'Desktop\aivis\aivis\shared'
Write-Host "Building shared from: $sharedPath"
Set-Location $sharedPath
npm run build 2>&1
Write-Host "Exit code: $LASTEXITCODE"
