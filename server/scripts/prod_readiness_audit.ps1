param(
  [switch]$RunDeployAndRescan,
  [switch]$RunExportCompare,
  [string]$ApiToken = $env:API_TOKEN,
  [string]$BeforeCohort,
  [string]$AfterCohort,
  [string]$OutDir = '.'
)

function Run-Command($cmd, $args) {
  Write-Output "Running: $cmd $args"
  $p = Start-Process -FilePath $cmd -ArgumentList $args -NoNewWindow -PassThru -Wait -RedirectStandardOutput stdout.txt -RedirectStandardError stderr.txt
  $out = Get-Content stdout.txt -Raw -ErrorAction SilentlyContinue
  $err = Get-Content stderr.txt -Raw -ErrorAction SilentlyContinue
  Remove-Item stdout.txt, stderr.txt -ErrorAction SilentlyContinue
  return @{ exit = $p.ExitCode; out = $out; err = $err }
}

Write-Output "1) Typecheck (server)"
$r = Run-Command 'npm.cmd' '--prefix server run typecheck'
if ($r.exit -ne 0) { Write-Error "Typecheck failed:\n$r.err"; exit 1 }
Write-Output "Typecheck OK"

Write-Output "2) Lint (server)"
$r = Run-Command 'npm.cmd' '--prefix server run lint'
if ($r.exit -ne 0) { Write-Warning "Lint reported issues:\n$r.err" } else { Write-Output "Lint OK" }

Write-Output "3) Build server and client"
$r = Run-Command 'npm.cmd' '--prefix server run build'
if ($r.exit -ne 0) { Write-Error "Server build failed:\n$r.err"; exit 1 }
$r = Run-Command 'npm.cmd' '--prefix client run build'
if ($r.exit -ne 0) { Write-Error "Client build failed:\n$r.err"; exit 1 }
Write-Output "Builds OK"

Write-Output "4) Migration dry-run"
$r = Run-Command 'npm.cmd' '--prefix server run db:migrate:canonical:dry'
if ($r.exit -ne 0) { Write-Warning "Migration dry-run reported issues:\n$r.err" } else { Write-Output "Migration dry-run OK" }

Write-Output "5) Determinism checks"
$r = Run-Command 'npm.cmd' '--prefix server run verify:determinism'
if ($r.exit -ne 0) { Write-Warning "verify:determinism reported issues:\n$r.err" } else { Write-Output "verify:determinism OK" }
$r = Run-Command 'npm.cmd' '--prefix server run verify:audit-trace-determinism'
if ($r.exit -ne 0) { Write-Warning "verify:audit-trace-determinism reported issues:\n$r.err" } else { Write-Output "verify:audit-trace-determinism OK" }

Write-Output "6) Smoke analyze (non-destructive)"
$r = Run-Command 'npm.cmd' '--prefix server run smoke:analyze:e2e'
if ($r.exit -ne 0) { Write-Warning "Smoke analyze reported issues:\n$r.err" } else { Write-Output "Smoke analyze OK" }

if ($RunDeployAndRescan) {
  if (-not $ApiToken) { Write-Error "API token required for deploy/rescan"; exit 1 }
  Write-Output "Running deploy_and_rescan (interactive)..."
  pwsh .\scripts\deploy_and_rescan.ps1 -AuditUrl 'https://aivis.biz/reports/public/citation-readiness-audit-for-aivis-biz-scan-44' -ApiBase 'https://api.aivis.biz' -ApiToken $ApiToken
}

if ($RunExportCompare) {
  if (-not $ApiToken) { Write-Error "API token required for export/compare"; exit 1 }
  if (-not $BeforeCohort -or -not $AfterCohort) { Write-Error "Provide -BeforeCohort and -AfterCohort or run deploy flow first"; exit 1 }
  Write-Output "Running export and compare..."
  pwsh .\run_export_and_compare.ps1 -ApiBase 'https://api.aivis.biz' -Token $ApiToken -Before $BeforeCohort -After $AfterCohort -OutDir $OutDir
}

Write-Output "Production readiness audit complete. Review output for warnings/errors."
