# Run AiVIS Testing Agent
$ErrorActionPreference = "Continue"
$desktop = [Environment]::GetFolderPath('Desktop')
$script = Join-Path $desktop "aivis\testing-agent\aivis_testing_agent.py"
$storage = Join-Path $desktop "aivis\testing-agent\storage_state.json"
$env:AIVIS_STORAGE_STATE = $storage
$env:AIVIS_BASE_URL = "https://aivis.biz"
Write-Host "Running: $script"
Write-Host "AIVIS_STORAGE_STATE=$env:AIVIS_STORAGE_STATE"
Write-Host "AIVIS_BASE_URL=$env:AIVIS_BASE_URL"
& python $script --mode deterministic
