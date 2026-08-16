// Final server starter that sets all required environment variables
// This is a CommonJS script to work with ES module project

// Set all required environment variables
process.env.INDEXNOW_KEY = 'e31a4b8c5d2f6709a0c3b7e8f9d1a4b5';
process.env.NODE_ENV = 'production';
process.env.FRONTEND_URL = 'https://aivis.biz';
process.env.DATABASE_URL = 'postgresql://aivis_user:aivis_password@localhost:5432/aivis_db';
process.env.SESSION_SECRET = '22e8294836afbf874b0e384d3e2d8f398ae68cb40a2b8cd77717fa6bd28a231103c7475b758553151436093475f250be5469c35cde2ddeb86499d7e73039b026';
process.env.JWT_SECRET = 'Zf369a420fb4855538e5e74630Rc_9c52128cff7eb0854bb16f14Yc04a85a4b89fabfd77efa6d5ee31e390fc874199b26278e8173pa8537893e1b6f5a5c63b1c6';
process.env.STRIPE_SECRET_KEY = 'sk_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2';
process.env.REDIS_URL = 'redis://localhost:6379';
process.env.RESEND_API_KEY = 're_test_51H8j2jL2L2L2L2L2L2L2L2L2L2L2L2L2';
process.env.TURNSTILE_SECRET_KEY = '1x00000000000000000000000000000000AA';
process.env.RECAPTCHA_SECRET_KEY = '6Le-test-123456789';
process.env.SERP_API_KEY = 'test_key_123456789';
process.env.DATAFORSEO_LOGIN = 'test';
process.env.DATAFORSEO_PASSWORD = 'test';
process.env.GOOGLE_KG_KEY = 'test';
process.env.A2A_OWN_ISSUER = 'test';
process.env.URLSCAN_API_KEY = 'test';
process.env.OPENROUTER_API_KEY = 'test';
process.env.DEEPSEEK_API_KEY = 'test';
process.env.OLLAMA_BASE_URL = 'http://localhost:11434';
process.env.POSTHOG_API_KEY = 'test';
process.env.INTERNAL_API_SECRET = 'test';
process.env.API_KEY_PEPPER = 'test';
process.env.STRIPE_WEBHOOK_SECRET = 'test';
process.env.DATABASE_CA_CERT = 'test';
process.env.LICENSE_ENCRYPTION_SECRET = 'test_license_encryption_secret_123456789';
process.env.SENTRY_DSN = 'https://943b80d862e33358b0ac7120677406f2@o4510206281121792.ingest.us.sentry.io/4510206287020032';
process.env.GA4_MEASUREMENT_ID = 'test';
process.env.GA4_API_SECRET = 'test';
process.env.ANALYTICS_ENDPOINT = 'test';
process.env.ANALYTICS_API_KEY = 'test';

console.log('Starting server with environment variables...');
console.log('INDEXNOW_KEY:', process.env.INDEXNOW_KEY ? 'Set' : 'Not set');
console.log('DATABASE_URL:', process.env.DATABASE_URL ? 'Set' : 'Not set');
console.log('SESSION_SECRET:', process.env.SESSION_SECRET ? 'Set' : 'Not set');
console.log('JWT_SECRET:', process.env.JWT_SECRET ? 'Set' : 'Not set');

// Start the server
require('./server/startup/entry.mjs');