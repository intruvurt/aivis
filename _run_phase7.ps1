$baseUrl = 'https://aivis.biz'
$desktopPath = [Environment]::GetFolderPath('Desktop')
$scriptPath = Join-Path $desktopPath "aivis\testing-agent\aivis_testing_agent.py"
$env:AIVIS_BASE_URL = $baseUrl
& py $scriptPath --mode deterministic
