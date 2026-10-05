<# 
.SYNOPSIS
    Gate 0 - API Origin Health Check for AiVIS
.DESCRIPTION
    Verifies https://api.aivis.biz/api/health returns a successful application response.
    Run from any machine with curl.exe (Windows 10+ includes it).
#>

param(
    [string]$ApiOrigin = "https://api.aivis.biz"
)

$HealthEndpoint = "$ApiOrigin/api/health"

Write-Host "=== Gate 0: API Origin Health ===" -ForegroundColor Cyan
Write-Host "Target: $HealthEndpoint" -ForegroundColor Gray
Write-Host ""

# 1. TLS + HTTP response
Write-Host "1. TLS handshake + HTTP response..." -ForegroundColor Yellow
try {
    $response = curl.exe -sS -w "`n%{http_code}`n%{time_total}" $HealthEndpoint 2>&1
    $lines = $response -split "`n"
    $httpCode = $lines[-2]
    $totalTime = $lines[-1]
    $body = $lines[0..($lines.Count - 3)] -join "`n"
    
    Write-Host "   HTTP $httpCode ($totalTime s)"
    
    if ($httpCode -ne "200") {
        Write-Host "   ❌ FAIL: Expected 200, got $httpCode" -ForegroundColor Red
        Write-Host "   Response body:" -ForegroundColor Red
        Write-Host ($body | Select-Object -First 20) -ForegroundColor Red
        exit 1
    }
} catch {
    Write-Host "   ❌ FAIL: curl.exe failed - $_" -ForegroundColor Red
    exit 1
}

# 2. Validate response structure
Write-Host "2. Validating response structure..." -ForegroundColor Yellow
if ($body -match '"status"') {
    Write-Host "   ✅ Response contains 'status' field" -ForegroundColor Green
} else {
    Write-Host "   ❌ FAIL: Response missing 'status' field" -ForegroundColor Red
    Write-Host "   Body: $body" -ForegroundColor Red
    exit 1
}

# 3. Check for application-level health
if ($body -match '"ok"|"healthy"|"ready"') {
    Write-Host "   ✅ Application reports healthy" -ForegroundColor Green
} else {
    Write-Host "   ⚠️  WARNING: No explicit healthy/ok/ready indicator" -ForegroundColor Yellow
}

# 4. Verify it's not a Cloudflare/Railway error page
if ($body -match "(?i)cloudflare|railway|502|bad gateway|error") {
    Write-Host "   ❌ FAIL: Response appears to be an error page" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "=== Gate 0: PASS ===" -ForegroundColor Green
Write-Host "API origin is healthy at $ApiOrigin" -ForegroundColor Green
exit 0