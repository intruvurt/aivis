param(
  [string]$ApiBase = 'https://api.aivis.biz',
  [string]$AuditUrl = '',
  [string]$ApiToken = $env:API_TOKEN
)

if (-not $AuditUrl) {
  Write-Error "AuditUrl parameter is required. Example: -AuditUrl 'https://aivis.biz/reports/public/citation-readiness-audit-for-aivis-biz-scan-44'"
  exit 1
}

Write-Output "Building server and client..."
npm --prefix server run build
npm --prefix client run build

Write-Output "NOTE: Please restart your server process/service now to pick up the build changes. Press Enter when ready to continue..."
[void][System.Console]::ReadLine()

if (-not $ApiToken) {
  Write-Error "API token required: set environment variable API_TOKEN or pass -ApiToken"
  exit 1
}

Write-Output "Triggering re-scan for $AuditUrl"
$body = @{ url = $AuditUrl } | ConvertTo-Json
$res = Invoke-RestMethod -Method Post -Uri "$ApiBase/api/audits" -Headers @{ Authorization = "Bearer $ApiToken"; 'Content-Type' = 'application/json' } -Body $body -ErrorAction Stop

$auditId = $res.data.id
Write-Output "Audit created: $auditId, polling for completion..."

for ($i=0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 6
  try {
    $check = Invoke-RestMethod -Method Get -Uri "$ApiBase/api/audits/$auditId" -Headers @{ Authorization = "Bearer $ApiToken" } -ErrorAction Stop
    $status = $check.data?.status
    Write-Output "Status: $status"
    if ($status -eq 'completed' -or $status -eq 'failed') { break }
  } catch {
    Write-Warning "Failed to fetch audit status: $_"
  }
}

if ($status -ne 'completed') {
  Write-Warning "Audit did not complete within the polling window. Current status: $status"
} else {
  Write-Output "Audit completed (score: $($check.data?.overallScore)). Saving cohort snapshot..."
  $publicReportUrl = "$($ApiBase -replace '/api$','')/reports/public/citation-readiness-audit-for-$(($AuditUrl -replace '^https?://','') -replace '/','-' )"
  Write-Output "Public report URL: $publicReportUrl"
  # Save cohort as URL snapshot
  $saveBody = @{ name = "audit-snapshot-$((Get-Date).ToString('yyyyMMdd-HHmm'))"; description = 'Auto-saved before/after snapshot'; urls = @($AuditUrl) } | ConvertTo-Json -Depth 5
  $saveRes = Invoke-RestMethod -Method Post -Uri "$ApiBase/api/benchmarks/cohorts" -Headers @{ Authorization = "Bearer $ApiToken"; 'Content-Type' = 'application/json' } -Body $saveBody -ErrorAction Stop
  Write-Output "Cohort saved: $($saveRes.cohort.id)"
}

Write-Output "Done."
