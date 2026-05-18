param(
  [string]$ApiBase = $env:API_BASE,
  [string]$AuthToken = $env:AUTH_TOKEN,
  [string]$WorkspaceId = $env:WORKSPACE_ID,
  [string]$UserId = $env:USER_ID,
  [string]$AuditRunId = $env:AUDIT_RUN_ID,
  [string]$TargetUrl = $env:TARGET_URL,
  [switch]$RunStripePositive
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($ApiBase)) {
  Write-Error "ApiBase is required. Set -ApiBase or API_BASE env var."
  exit 2
}

$ApiBase = $ApiBase.TrimEnd('/')
if ([string]::IsNullOrWhiteSpace($TargetUrl)) {
  $TargetUrl = 'https://example.com'
}

$results = New-Object System.Collections.Generic.List[object]

function Add-Result {
  param(
    [string]$Check,
    [string]$Status,
    [string]$Detail
  )

  $results.Add([pscustomobject]@{
      Check  = $Check
      Status = $Status
      Detail = $Detail
    })
}

function Read-ErrorBody {
  param([Parameter(Mandatory = $true)]$Response)

  try {
    $stream = $Response.GetResponseStream()
    if ($null -eq $stream) { return '' }
    $reader = New-Object System.IO.StreamReader($stream)
    return $reader.ReadToEnd()
  }
  catch {
    return ''
  }
}

function Invoke-Http {
  param(
    [Parameter(Mandatory = $true)][ValidateSet('GET', 'POST')][string]$Method,
    [Parameter(Mandatory = $true)][string]$Url,
    [hashtable]$Headers,
    [string]$Body
  )

  try {
    $invokeParams = @{
      Method      = $Method
      Uri         = $Url
      TimeoutSec  = 25
      Headers     = $Headers
      ErrorAction = 'Stop'
    }

    if ($Body) {
      $invokeParams['Body'] = $Body
    }

    $response = Invoke-WebRequest @invokeParams
    return [pscustomobject]@{
      Ok      = $true
      Status  = [int]$response.StatusCode
      Content = [string]$response.Content
      Headers = $response.Headers
    }
  }
  catch {
    $status = 0
    $content = $_.Exception.Message

    if ($_.Exception.Response) {
      try {
        $status = [int]$_.Exception.Response.StatusCode
      }
      catch {
        $status = 0
      }
      $body = Read-ErrorBody -Response $_.Exception.Response
      if (-not [string]::IsNullOrWhiteSpace($body)) {
        $content = $body
      }
    }

    return [pscustomobject]@{
      Ok      = $false
      Status  = $status
      Content = [string]$content
      Headers = $null
    }
  }
}

function Try-Json {
  param([string]$Raw)

  if ([string]::IsNullOrWhiteSpace($Raw)) {
    return $null
  }

  try {
    return $Raw | ConvertFrom-Json -Depth 20
  }
  catch {
    return $null
  }
}

function Get-StringProp {
  param(
    [object]$Object,
    [string]$PropertyName,
    [string]$DefaultValue = ''
  )

  if ($null -eq $Object) {
    return $DefaultValue
  }

  $prop = $Object.PSObject.Properties[$PropertyName]
  if ($null -eq $prop) {
    return $DefaultValue
  }

  return [string]$prop.Value
}

# 1) Health checks
$health = Invoke-Http -Method GET -Url "$ApiBase/api/health" -Headers @{}
$healthz = Invoke-Http -Method GET -Url "$ApiBase/healthz" -Headers @{}

$healthPass = ($health.Status -eq 200)
$healthzJson = Try-Json -Raw $healthz.Content
$dbState = Get-StringProp -Object $healthzJson -PropertyName 'db'
$dbConnected = ($healthz.Status -eq 200 -and $dbState -eq 'connected')

if ($healthPass -and $dbConnected) {
  $workersObj = $healthzJson.PSObject.Properties['workers']?.Value
  $workerRole = Get-StringProp -Object $workersObj -PropertyName 'role'
  $fixWorker = Get-StringProp -Object $workersObj -PropertyName 'fix_worker'
  $prWorker = Get-StringProp -Object $workersObj -PropertyName 'pr_worker'

  if ($workerRole -eq 'fix' -and ($fixWorker -ne 'active' -or $prWorker -ne 'active')) {
    Add-Result -Check 'Health Endpoints' -Status 'FAIL' -Detail "health=200, healthz=200, db=connected but fix/pr workers not active (fix_worker=$fixWorker, pr_worker=$prWorker)."
  }
  else {
    Add-Result -Check 'Health Endpoints' -Status 'PASS' -Detail "health=200, healthz=200, db=connected, role=$workerRole."
  }
}
else {
  Add-Result -Check 'Health Endpoints' -Status 'FAIL' -Detail "api_health_status=$($health.Status), healthz_status=$($healthz.Status), db_state=$dbState."
}

# 2) DB query path
if ([string]::IsNullOrWhiteSpace($AuthToken)) {
  Add-Result -Check 'DB Query Path (/api/workspaces)' -Status 'SKIP' -Detail 'Missing AUTH_TOKEN. Set -AuthToken or AUTH_TOKEN env var.'
}
else {
  $dbHeaders = @{ Authorization = "Bearer $AuthToken" }
  $dbResp = Invoke-Http -Method GET -Url "$ApiBase/api/workspaces" -Headers $dbHeaders

  if ($dbResp.Status -eq 200) {
    Add-Result -Check 'DB Query Path (/api/workspaces)' -Status 'PASS' -Detail 'Authenticated DB-backed route returned 200.'
  }
  else {
    Add-Result -Check 'DB Query Path (/api/workspaces)' -Status 'FAIL' -Detail "Status=$($dbResp.Status). Body=$($dbResp.Content)"
  }
}

# 3) Queue-like action: cite-ledger pipeline trigger
if ([string]::IsNullOrWhiteSpace($AuthToken) -or [string]::IsNullOrWhiteSpace($UserId) -or [string]::IsNullOrWhiteSpace($AuditRunId)) {
  Add-Result -Check 'Queue Action (/api/cite-ledger/pipeline/run)' -Status 'SKIP' -Detail 'Requires AuthToken, UserId, and AuditRunId. Provide -UserId and -AuditRunId (or USER_ID/AUDIT_RUN_ID env vars).'
}
else {
  $domain = ''
  try {
    $domain = ([System.Uri]$TargetUrl).Host
  }
  catch {
    $domain = ''
  }

  if ([string]::IsNullOrWhiteSpace($domain)) {
    Add-Result -Check 'Queue Action (/api/cite-ledger/pipeline/run)' -Status 'FAIL' -Detail "Invalid TargetUrl: $TargetUrl"
  }
  else {
    $queueHeaders = @{ Authorization = "Bearer $AuthToken"; 'Content-Type' = 'application/json' }
    if (-not [string]::IsNullOrWhiteSpace($WorkspaceId)) {
      $queueHeaders['X-Workspace-Id'] = $WorkspaceId
    }

    $queueBody = @{
      userId        = $UserId
      domain        = $domain
      url           = $TargetUrl
      auditRunId    = $AuditRunId
      score         = 55
      evidenceCount = 3
      scoreSource   = 'post_boot_verify'
      brandName     = $domain
    } | ConvertTo-Json -Depth 8

    $queueResp = Invoke-Http -Method POST -Url "$ApiBase/api/cite-ledger/pipeline/run" -Headers $queueHeaders -Body $queueBody
    $queueJson = Try-Json -Raw $queueResp.Content

    if ($queueResp.Status -eq 200 -and $null -ne $queueJson -and $queueJson.queued -eq $true) {
      Add-Result -Check 'Queue Action (/api/cite-ledger/pipeline/run)' -Status 'PASS' -Detail "Queued pipeline run for auditRunId=$AuditRunId"
    }
    else {
      Add-Result -Check 'Queue Action (/api/cite-ledger/pipeline/run)' -Status 'FAIL' -Detail "Status=$($queueResp.Status). Body=$($queueResp.Content)"
    }
  }
}

# 4) Stripe webhook sanity (negative signature path)
$badSigHeaders = @{
  'Content-Type'      = 'application/json'
  'Stripe-Signature'  = 't=1,v1=bad'
}
$badSigBody = '{"id":"evt_test_bad_sig","type":"checkout.session.completed","data":{"object":{"id":"cs_test_bad"}}}'
$webhookResp = Invoke-Http -Method POST -Url "$ApiBase/api/payment/webhook" -Headers $badSigHeaders -Body $badSigBody

if ($webhookResp.Status -eq 400 -or $webhookResp.Status -eq 401) {
  Add-Result -Check 'Stripe Webhook Signature Validation' -Status 'PASS' -Detail "Bad signature rejected with status $($webhookResp.Status)."
}
elseif ($webhookResp.Status -ge 200 -and $webhookResp.Status -lt 300) {
  Add-Result -Check 'Stripe Webhook Signature Validation' -Status 'FAIL' -Detail "Bad signature unexpectedly accepted with status $($webhookResp.Status)."
}
else {
  Add-Result -Check 'Stripe Webhook Signature Validation' -Status 'FAIL' -Detail "Unexpected status $($webhookResp.Status). Body=$($webhookResp.Content)"
}

if ($RunStripePositive) {
  $stripeCmd = Get-Command stripe -ErrorAction SilentlyContinue
  if ($null -eq $stripeCmd) {
    Add-Result -Check 'Stripe Positive Test Event' -Status 'SKIP' -Detail 'Stripe CLI not found. Install Stripe CLI, then run: stripe listen --forward-to <api>/api/payment/webhook ; stripe trigger checkout.session.completed'
  }
  else {
    Add-Result -Check 'Stripe Positive Test Event' -Status 'SKIP' -Detail 'Run manually in separate terminal: stripe listen --forward-to <api>/api/payment/webhook ; stripe trigger checkout.session.completed'
  }
}

# Summary
Write-Host ''
Write-Host 'Post-boot verification summary' -ForegroundColor Cyan
Write-Host '------------------------------' -ForegroundColor Cyan

$failCount = 0
$passCount = 0
$skipCount = 0

foreach ($r in $results) {
  switch ($r.Status) {
    'PASS' { $color = 'Green'; $passCount++ }
    'FAIL' { $color = 'Red'; $failCount++ }
    default { $color = 'Yellow'; $skipCount++ }
  }

  Write-Host ("[{0}] {1}`n  {2}" -f $r.Status, $r.Check, $r.Detail) -ForegroundColor $color
}

Write-Host ''
Write-Host ("PASS={0} FAIL={1} SKIP={2}" -f $passCount, $failCount, $skipCount) -ForegroundColor Cyan

if ($failCount -gt 0) {
  exit 1
}

exit 0
