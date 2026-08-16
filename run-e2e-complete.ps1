# PowerShell script to start server and run E2E tests

# Set all required environment variables
$env:INDEXNOW_KEY = 'e31a4b8c5d2f6709a0c3b7e8f9d1a4b5'
$env:NODE_ENV = 'production'
$env:FRONTEND_URL = 'https://aivis.biz'
$env:DATABASE_URL = 'postgresql://aivis_user:aivis_password@localhost:5432/aivis_db'
$env:SESSION_SECRET = '22e8294836afbf874b0e384d3e2d8f398ae68cb40a2b8cd77717fa6bd28a231103c7475b758553151436093475f250be5469c35cde2ddeb86499d7e73039b026'
$env:JWT_SECRET = 'Zf369a420fb4855538e5e74630Rc_9c52128cff7eb0854bb16f14Yc04a85a4b89fabfd77efa6d5ee31e390fc874199b26278e8173pa8537893e1b6f5a5c63b1c6'
$env:STRIPE_SECRET_KEY = 'sk_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2'
$env:STRIPE_WEBHOOK_SECRET = 'whsec_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2'
$env:REDIS_URL = 'redis://localhost:6379'
$env:RESEND_API_KEY = 're_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2'
$env:TURNSTILE_SECRET_KEY = '1x00000000000000000000000000000000AA'
$env:RECAPTCHA_SECRET_KEY = '6Le-test-123456789'
$env:SERP_API_KEY = 'test_key_123456789'
$env:DATAFORSEO_LOGIN = 'test'
$env:DATAFORSEO_PASSWORD = 'test'
$env:GOOGLE_KG_KEY = 'test'
$env:A2A_OWN_ISSUER = 'test'
$env:URLSCAN_API_KEY = 'test'
$env:OPENROUTER_API_KEY = 'test'
$env:DEEPSEEK_API_KEY = 'test'
$env:OLLAMA_BASE_URL = 'http://localhost:11434'
$env:POSTHOG_API_KEY = 'test'
$env:INTERNAL_API_SECRET = 'test'
$env:API_KEY_PEPPER = 'test'
$env:STRIPE_WEBHOOK_SECRET = 'test'
$env:DATABASE_CA_CERT = 'test'
$env:LICENSE_ENCRYPTION_SECRET = 'test_license_encryption_secret_123456789'
$env:SENTRY_DSN = 'https://943b80d862e33358b0ac7120677406f2@o4510206281121792.ingest.us.sentry.io/4510206287020032'
$env:GA4_MEASUREMENT_ID = 'test'
$env:GA4_API_SECRET = 'test'
$env:ANALYTICS_ENDPOINT = 'test'
$env:ANALYTICS_API_KEY = 'test'

Write-Host "Starting server with environment variables..."

# Start the server
$serverProcess = Start-Process -FilePath "node" -ArgumentList "server/startup/entry.mjs" -NoNewWindow -PassThru -RedirectStandardOutput "server.log" -RedirectStandardError "server-error.log"

# Wait for server to be ready
$timeout = 30
$startTime = Get-Date
$serverReady = $false

while (-not $serverReady -and ((Get-Date) - $startTime).TotalSeconds -lt $timeout) {
    try {
        $response = Invoke-WebRequest -Uri "http://localhost:3000/health" -Method GET -TimeoutSec 2 -ErrorAction SilentlyContinue
        if ($response.StatusCode -eq 200) {
            $serverReady = $true
            Write-Host "Server is ready!"
        }
    } catch {
        Write-Host "Waiting for server to be ready..."
        Start-Sleep -Seconds 2
    }
}

if (-not $serverReady) {
    Write-Host "Server failed to start within $timeout seconds"
    Stop-Process -Id $serverProcess.Id -Force
    exit 1
}

Write-Host "Server started successfully"

# Run E2E tests
Write-Host "Running E2E tests..."
$testProcess = Start-Process -FilePath "python" -ArgumentList "testing-agent/aivis_testing_agent.py --mode deterministic --test-url https://example.com" -NoNewWindow -PassThru -RedirectStandardOutput "test-output.log" -RedirectStandardError "test-error.log"

# Wait for tests to complete
$testProcess.WaitForExit()
$testExitCode = $testProcess.ExitCode

# Stop the server
Stop-Process -Id $serverProcess.Id -Force

if ($testExitCode -eq 0) {
    Write-Host "All E2E tests passed!"
    exit 0
} else {
    Write-Host "E2E tests failed with exit code $testExitCode"
    exit 1
}