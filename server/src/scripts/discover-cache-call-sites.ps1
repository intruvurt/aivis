# P1 Cache Isolation Discovery Script (PowerShell)
# 
# Finds all cache key construction patterns and call sites
# Produces a dependency map for tenant-scope migration

Write-Host "[P1-CACHE] Starting cache call-site discovery..." -ForegroundColor Green
Write-Host ""

$workDir = (Get-Item (Split-Path -Parent $PSScriptRoot)).FullName
Set-Location $workDir

# Create output directory
$auditDir = "_cache_audit"
if (-not (Test-Path $auditDir)) {
    New-Item -ItemType Directory -Path $auditDir | Out-Null
}

# 1. Find all cache.get/set/redis operations
Write-Host "[P1-CACHE] 1. Finding cache operations..." -ForegroundColor Cyan
$cacheOps = @()
Get-ChildItem -Path "server/src" -Recurse -Include "*.ts" -File | Where-Object { 
    $_.FullName -notmatch "test|\.spec" 
} | ForEach-Object {
    $content = Get-Content $_.FullName -Raw
    $matches = [regex]::Matches($content, '(redis\.get|redis\.set|cache\.get|cache\.set)')
    if ($matches.Count -gt 0) {
        $cacheOps += $_.FullName
    }
}
Write-Host "   Found files with cache operations: $($cacheOps.Count)" -ForegroundColor Yellow

# 2. Find all cacheKey construction patterns
Write-Host "[P1-CACHE] 2. Finding cache key patterns..." -ForegroundColor Cyan
$cacheKeys = @()
$patterns = @("cacheKey", "analysis:", "citation:", "firecrawl:", "trust:", "real_test:", "dayKey")

foreach ($file in Get-ChildItem -Path "server/src" -Recurse -Include "*.ts" -File) {
    if ($file.FullName -match "test|\.spec") { continue }
    
    $content = Get-Content $file.FullName -Raw
    foreach ($pattern in $patterns) {
        if ($content -match [regex]::Escape($pattern)) {
            $cacheKeys += $file.FullName
            break
        }
    }
}

$cacheKeys = @($cacheKeys | Select-Object -Unique)
Write-Host "   Found files with cache key patterns: $($cacheKeys.Count)" -ForegroundColor Yellow

Write-Host ""

# 3. Create service map
Write-Host "[P1-CACHE] 3. Creating service map..." -ForegroundColor Cyan
$services = @(
    "cacheService",
    "citationTester",
    "realPlatformTests",
    "firecrawlService",
    "sourceTrustScoringEngine",
    "geekflareService",
    "realtimeVisibilityEngine",
    "guestScanService"
)

$serviceMap = @{}
foreach ($service in $services) {
    $files = Get-ChildItem -Path "server/src" -Recurse -Include "$service.ts" -File
    if ($files) {
        $serviceMap[$service] = $files[0].FullName
        Write-Host "   ✓ $service found" -ForegroundColor Green
    }
}

Write-Host ""

# 4. Identify workspace context in each service
Write-Host "[P1-CACHE] 4. Checking for workspace context..." -ForegroundColor Cyan
$workspaceContext = @()

foreach ($kvp in $serviceMap.GetEnumerator()) {
    $serviceName = $kvp.Key
    $filePath = $kvp.Value
    
    if (Test-Path $filePath) {
        $content = Get-Content $filePath -Raw
        $hasWorkspace = $content -match "(workspaceId|workspace_id|req\.user\.workspace_id)"
        $hasContext = $content -match "(auditId|auditContext|scope)"
        
        $workspaceContext += @{
            Service = $serviceName
            HasWorkspaceId = $hasWorkspace
            HasContext = $hasContext
        }
    }
}

foreach ($ctx in $workspaceContext) {
    $ws = if ($ctx.HasWorkspaceId) { "[OK]" } else { "[NO]" }
    $ctx_indicator = if ($ctx.HasContext) { "[OK]" } else { "[NO]" }
    Write-Host "   $($ctx.Service): workspace=$ws context=$ctx_indicator" -ForegroundColor Yellow
}

Write-Host ""

# 5. Create priority matrix document
Write-Host "[P1-CACHE] 5. Creating priority matrix..." -ForegroundColor Cyan

$priorityMatrix = @"
# P1 Cache Migration Priority Matrix

## CRITICAL (affects all audits, immediate risk)

### AnalysisCacheService
- File: server/src/services/cacheService.ts
- Pattern: analysis: urlHash
- Call sites: citationTester, realPlatformTests, analyzeController
- Workspace context: Available (from req.user)
- Risk: ALL audits can share cache across workspaces
- Migration: Add workspaceId to key
- Target pattern: analysis:workspaceId:urlHash:scan

### citationTester.ts
- File: server/src/services/citationTester.ts
- Pattern: citation:entity:model
- Call sites: audit pipeline (citation testing)
- Workspace context: Available (from audit context)
- Risk: Citation results cached per entity/model, shared across workspaces
- Migration: Add workspaceId to key
- Target pattern: citation:workspaceId:entity:model

## HIGH (sensitive data, production risk)

### firecrawlService.ts
- File: server/src/services/firecrawlService.ts
- Pattern: firecrawl:hash
- Risk: Scraper output (sensitive page content) shared across workspaces
- Workspace context: Available via caller context
- Migration: Add workspaceId to key
- Target pattern: firecrawl:workspaceId:hash

### sourceTrustScoringEngine.ts
- File: server/src/services/sourceTrustScoringEngine.ts
- Pattern: trust:url
- Risk: Trust scores calculated per URL, shared across workspaces
- Workspace context: Available via caller
- Migration: Add workspaceId to key
- Target pattern: trust:workspaceId:url:score

## MEDIUM (non-sensitive or mostly isolated)

### realPlatformTests.ts
- Pattern: real_test:model:hostname
- Risk: Platform test results may vary by workspace auth
- Workspace context: Verify in call site
- Migration: Add workspaceId if available

### realtimeVisibilityEngine.ts
- Pattern: dayKey(domain) [day-level visibility aggregates]
- Risk: May incorrectly combine multiple workspaces
- Action: Audit aggregation scope, verify isolation

### guestScanService.ts
- Pattern: guest:quota:ip
- Risk: Guest quotas should be per-IP (workspace-agnostic)
- Action: Verify isolation model, may be OK as-is

## LOW (safe or verified isolated)

### geekflareService.ts
- Pattern: geekflare:kind:key
- Risk: Security header checks workspace-agnostic
- Action: Verify, likely safe to leave unchanged

---

## Next Steps

1. Review this matrix and confirm priority assessment
2. Phase 1: Migrate CRITICAL (AnalysisCacheService + citationTester)
3. Phase 2: Migrate HIGH (firecrawlService + sourceTrustScoringEngine)
4. Phase 3: Audit MEDIUM (verify isolation, migrate if needed)
5. Phase 4: Verify LOW (confirm unchanged)

Each phase:
- Update cache key construction
- Update all callers to pass workspaceId
- Run regression tests
- Monitor cache effectiveness

Run with fixtures and integration tests to verify no cross-workspace leakage.
"@

Set-Content -Path "$auditDir/PRIORITY_MATRIX.md" -Value $priorityMatrix

Write-Host "   Created PRIORITY_MATRIX.md" -ForegroundColor Green

Write-Host ""
Write-Host "[P1-CACHE] Discovery complete!" -ForegroundColor Green
Write-Host "[P1-CACHE] Output: $auditDir/PRIORITY_MATRIX.md" -ForegroundColor Cyan
Write-Host ""
Write-Host "[P1-CACHE] Next: Review the priority matrix and start Phase 1 migration" -ForegroundColor Yellow
