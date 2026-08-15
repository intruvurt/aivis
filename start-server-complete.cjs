// Complete server starter that sets all required environment variables
const { spawn } = require('child_process');

// Set all required environment variables
const env = {
    ...process.env,
    INDEXNOW_KEY: 'e31a4b8c5d2f6709a0c3b7e8f9d1a4b5',
    NODE_ENV: 'production',
    FRONTEND_URL: 'https://aivis.biz',
    DATABASE_URL: 'postgresql://aivis_user:aivis_password@localhost:5432/aivis_db',
    SESSION_SECRET: '22e8294836afbf874b0e384d3e2d8f398ae68cb40a2b8cd77717fa6bd28a231103c7475b758553151436093475f250be5469c35cde2ddeb86499d7e73039b026',
    JWT_SECRET: 'Zf369a420fb4855538e5e74630Rc_9c52128cff7eb0854bb16f14Yc04a85a4b89fabfd77efa6d5ee31e390fc874199b26278e8173pa8537893e1b6f5a5c63b1c6',
    STRIPE_SECRET_KEY: 'sk_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2',
    STRIPE_WEBHOOK_SECRET: 'whsec_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2',
    REDIS_URL: 'redis://localhost:6379',
    RESEND_API_KEY: 're_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2',
    TURNSTILE_SECRET_KEY: '1x00000000000000000000000000000000AA',
    RECAPTCHA_SECRET_KEY: '6Le-test-123456789',
    SERP_API_KEY: 'test_key_123456789',
    DATAFORSEO_LOGIN: 'test',
    DATAFORSEO_PASSWORD: 'test',
    GOOGLE_KG_KEY: 'test',
    A2A_OWN_ISSUER: 'test',
    URLSCAN_API_KEY: 'test',
    OPENROUTER_API_KEY: 'test',
    DEEPSEEK_API_KEY: 'test',
    OLLAMA_BASE_URL: 'http://localhost:11434',
    POSTHOG_API_KEY: 'test',
    INTERNAL_API_SECRET: 'test',
    API_KEY_PEPPER: 'test',
    STRIPE_WEBHOOK_SECRET: 'test',
    DATABASE_CA_CERT: 'test',
    LICENSE_ENCRYPTION_SECRET: 'test_license_encryption_secret_123456789',
    SENTRY_DSN: 'https://943b80d862e33358b0ac7120677406f2@o4510206281121792.ingest.us.sentry.io/4510206287020032',
    GA4_MEASUREMENT_ID: 'test',
    GA4_API_SECRET: 'test',
    ANALYTICS_ENDPOINT: 'test',
    ANALYTICS_API_KEY: 'test',
};

console.log('Starting server with environment variables...');
console.log('INDEXNOW_KEY:', env.INDEXNOW_KEY ? 'Set' : 'Not set');
console.log('DATABASE_URL:', env.DATABASE_URL ? 'Set' : 'Not set');
console.log('SESSION_SECRET:', env.SESSION_SECRET ? 'Set' : 'Not set');
console.log('JWT_SECRET:', env.JWT_SECRET ? 'Set' : 'Not set');

// Start the server
const serverProcess = spawn('node', ['server/startup/entry.mjs'], {
    env: env,
    stdio: 'inherit',
    shell: true,
});

serverProcess.on('error', (error) => {
    console.error('Failed to start server:', error);
    process.exit(1);
});

serverProcess.on('exit', (code) => {
    console.log(`Server process exited with code ${code}`);
});