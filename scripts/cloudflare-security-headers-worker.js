const BASE_SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), " +
    "magnetometer=(), gyroscope=(), accelerometer=(), " +
    "ambient-light-sensor=(), battery=(), display-capture=(), " +
    "document-domain=(), fullscreen=(self), idle-detection=(), " +
    "screen-wake-lock=(), serial=(), web-share=(self), xr-spatial-tracking=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "cross-origin", // allows api.aivis.biz
};

const SCRIPT_SRC = [
  "'self'",
  "https://www.googletagmanager.com",
  "https://www.google-analytics.com",
  "https://www.clarity.ms",
  "https://static.cloudflareinsights.com",
  "https://recaptcha.google.com",
  "https://www.google.com",
  "https://cdn-cgi.octolane.com",
  "https://www.gstatic.com",
  "https://js.stripe.com",
  "https://us-assets.i.posthog.com",
  "https://*.posthog.com",
];

const IMG_SRC = [
  "'self'",
  "data:",
  "blob:",
  "https://*.google-analytics.com",
  "https://*.googletagmanager.com",
  "https://www.google.com",
  "https://stats.g.doubleclick.net",
  "https://c.clarity.ms",
  "https://c.bing.com",
  "https://codetrendy.com",
];

const CONNECT_SRC = [
  "'self'",
  "https://aivis.biz",
  "https://www.aivis.biz",
  "https://api.aivis.biz",
  "https://aivis.biz/cdn-cgi/rum",
  "https://*.google-analytics.com",
  "https://*.analytics.google.com",
  "https://*.googletagmanager.com",
  "https://tagmanager.google.com",
  "https://c.clarity.ms",
  "https://d.clarity.ms",
  "https://*.clarity.ms",
  "https://*.sentry.io",
  "https://*.ingest.sentry.io",
  "https://www.google.com",
  "https://cloudflareinsights.com",
  "https://static.cloudflareinsights.com",
  "https://challenges.cloudflare.com",
  "https://api.stripe.com",
  "https://us.i.posthog.com",
  "https://us-assets.i.posthog.com",
  "https://*.posthog.com",
];

const FRAME_SRC = [
  "'self'",
  "https:",
  "https://www.google.com",
  "https://recaptcha.google.com",
  "https://js.stripe.com",
  "https://checkout.stripe.com",
  "https://hooks.stripe.com",
  "https://challenges.cloudflare.com",
];

function buildCspValue(nonce, { reportOnly = false } = {}) {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${SCRIPT_SRC.filter((source) => source !== "'self'").join(" ")}`,
    `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`,
    `img-src ${IMG_SRC.join(" ")}`,
    `connect-src ${CONNECT_SRC.join(" ")}`,
    "font-src 'self' data: https://fonts.gstatic.com",
    `frame-src ${FRAME_SRC.join(" ")}`,
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self' https://api.aivis.biz",
  ];

  if (!reportOnly) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}

// Only applied to HTML documents
function buildDocumentHeaders(nonce) {
  return {
    "Content-Security-Policy": buildCspValue(nonce),
    // Override any stale origin report-only policy. A leftover `connect-src 'none'`
    // report-only header creates noisy console violations for legitimate API, SSE,
    // analytics, and payment connections even though the enforced policy is valid.
    "Content-Security-Policy-Report-Only": buildCspValue(nonce, {
      reportOnly: true,
    }),
  };
}

const REMOVE_HEADERS = [
  "X-Powered-By",
  "Server",
  "X-Aspnet-Version",
  "X-Aspnetmvc-Version",
];

function generateNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export default {
  async fetch(request) {
    let response;
    try {
      response = await fetch(request);
    } catch {
      return new Response("Origin unavailable", { status: 502 });
    }

    const newResponse = new Response(response.body, response);
    const contentType = newResponse.headers.get("Content-Type") || "";
    const isHtml = contentType.includes("text/html");

    for (const header of REMOVE_HEADERS) {
      newResponse.headers.delete(header);
    }

    // Apply base headers to all responses
    for (const [key, value] of Object.entries(BASE_SECURITY_HEADERS)) {
      newResponse.headers.set(key, value);
    }

    // Apply document-only headers (CSP with nonce) to HTML only
    if (isHtml) {
      const nonce = generateNonce();
      for (const [key, value] of Object.entries(buildDocumentHeaders(nonce))) {
        newResponse.headers.set(key, value);
      }
      // Expose nonce via header so SSR/edge can inject it into <script> tags
      newResponse.headers.set("X-CSP-Nonce", nonce);
    }

    return newResponse;
  },
};
