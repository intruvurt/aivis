param(
  [string]$ApiBase = 'https://api.aivis.biz',
  [string]$Token = $env:API_TOKEN,
  [string]$Before,
  [string]$After,
  [string]$OutDir = '.'
)

if (-not $Before -or -not $After) {
  Write-Error "Please provide --Before and --After cohort ids or export URLs. Example: -Before abc -After def"
  exit 1
}

if (-not $Token) {
  Write-Error "API token required via -Token or API_TOKEN env var"
  exit 1
}

$node = (Get-Command node -ErrorAction SilentlyContinue)
if (-not $node) { Write-Error "node not found in PATH"; exit 1 }

node .\scripts\export_and_compare.js --apiBase $ApiBase --token $Token --before $Before --after $After --outDir $OutDir
