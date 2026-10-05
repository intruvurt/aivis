var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.ts
var HARDCODED_TRUSTED = /* @__PURE__ */ new Set([
  "https://aivis.biz",
  "https://www.aivis.biz",
  "https://api.aivis.biz"
]);
var LOCAL_DEV_ORIGINS = /* @__PURE__ */ new Set([
  "http://localhost:5173",
  "http://localhost:3000"
]);
function sanitizeOriginInput(raw) {
  return String(raw || "").trim().replace(/^['"]+|['"]+$/g, "");
}
__name(sanitizeOriginInput, "sanitizeOriginInput");
function normalizeOrigin(raw) {
  const s = sanitizeOriginInput(raw).replace(/\/+$/, "");
  try {
    return new URL(s).origin.toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}
__name(normalizeOrigin, "normalizeOrigin");
function readEnvOrigins(rawEnvValue) {
  return String(rawEnvValue || "").split(",").map((value) => sanitizeOriginInput(value)).filter(Boolean);
}
__name(readEnvOrigins, "readEnvOrigins");
function getAllowedOriginsNormalized(env) {
  return [
    .../* @__PURE__ */ new Set([
      ...Array.from(HARDCODED_TRUSTED),
      ...readEnvOrigins(env.EXTRA_CORS_ORIGINS).map((value) => normalizeOrigin(value)).filter(Boolean)
    ])
  ];
}
__name(getAllowedOriginsNormalized, "getAllowedOriginsNormalized");
function buildCorsStartupDiagnostics(env) {
  const envOriginsSanitized = readEnvOrigins(env.EXTRA_CORS_ORIGINS);
  const envOriginsNormalized = [...new Set(envOriginsSanitized.map((value) => normalizeOrigin(value)).filter(Boolean))];
  const allowedOriginsNormalized = getAllowedOriginsNormalized(env);
  const rawTrailingSlashEntries = envOriginsSanitized.filter((origin) => /\/$/.test(origin));
  const normalizedTrailingSlashEntries = allowedOriginsNormalized.filter((origin) => /\/$/.test(origin));
  return {
    frontend_url_env_raw: null,
    extra_cors_origins_env_raw: String(env.EXTRA_CORS_ORIGINS || ""),
    env_origins_sanitized: envOriginsSanitized,
    env_origins_normalized: envOriginsNormalized,
    allowed_origins_normalized: allowedOriginsNormalized,
    raw_has_trailing_slash: rawTrailingSlashEntries.length > 0,
    raw_trailing_slash_entries: rawTrailingSlashEntries,
    normalized_has_trailing_slash: normalizedTrailingSlashEntries.length > 0,
    normalized_trailing_slash_entries: normalizedTrailingSlashEntries
  };
}
__name(buildCorsStartupDiagnostics, "buildCorsStartupDiagnostics");
var corsStartupDiagnosticsLogged = false;
function isTrustedOrigin(origin, env) {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  const allowedOriginsNormalized = getAllowedOriginsNormalized(env);
  if (HARDCODED_TRUSTED.has(normalized)) return true;
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    if (host === "aivis.biz" || host.endsWith(".aivis.biz")) return true;
  } catch {
  }
  const allowPreviews = String(env.ALLOW_CLOUDFLARE_PAGES_PREVIEW_ORIGINS ?? "true").trim().toLowerCase() !== "false";
  const prefix = (env.CLOUDFLARE_PAGES_PREVIEW_PREFIX ?? "aivis-").trim().toLowerCase();
  if (allowPreviews && prefix) {
    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();
      if (parsed.protocol === "https:" && host.endsWith(".pages.dev") && host.startsWith(prefix)) {
        return true;
      }
    } catch {
    }
  }
  if (allowedOriginsNormalized.includes(normalized)) return true;
  const allowLocalDev = String(env.ALLOW_LOCAL_DEV_ORIGINS ?? "false").trim().toLowerCase() !== "false";
  if (allowLocalDev && LOCAL_DEV_ORIGINS.has(normalized)) return true;
  return false;
}
__name(isTrustedOrigin, "isTrustedOrigin");
var ALLOW_METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
var ALLOW_HEADERS = "Content-Type, Authorization, X-Admin-Key, X-CSRF-Token, X-Requested-With, X-Request-Id, X-Client-Version, X-Environment, X-Workspace-Id, Cache-Control, Pragma";
var MAX_AGE = "86400";
var EXPOSE_HEADERS = "X-Request-Id, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset";
function buildCorsHeaders(origin, env) {
  if (!origin) return null;
  if (!isTrustedOrigin(origin, env)) return null;
  const h = new Headers();
  h.set("Access-Control-Allow-Origin", origin);
  h.set("Access-Control-Allow-Credentials", "true");
  h.set("Access-Control-Allow-Methods", ALLOW_METHODS);
  h.set("Access-Control-Allow-Headers", ALLOW_HEADERS);
  h.set("Access-Control-Expose-Headers", EXPOSE_HEADERS);
  h.set("Access-Control-Max-Age", MAX_AGE);
  h.set("Vary", "Origin");
  return h;
}
__name(buildCorsHeaders, "buildCorsHeaders");
function injectCors(response, corsHeaders) {
  if (!corsHeaders) return response;
  const merged = new Headers(response.headers);
  for (const [key, value] of corsHeaders.entries()) {
    merged.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: merged
  });
}
__name(injectCors, "injectCors");
var index_default = {
  async fetch(request, env) {
    if (!corsStartupDiagnosticsLogged) {
      const diagnostics = buildCorsStartupDiagnostics(env);
      console.log("[CORS] Startup diagnostics:", JSON.stringify(diagnostics));
      if (diagnostics.raw_has_trailing_slash) {
        console.warn(
          "[CORS] Startup warning: env origin inputs contain trailing slash entries; normalization will trim them at runtime:",
          diagnostics.raw_trailing_slash_entries
        );
      }
      if (diagnostics.normalized_has_trailing_slash) {
        console.warn(
          "[CORS] Startup warning: normalized allowlist still contains trailing slash entries after normalization; inspect origin builder for runtime drift:",
          diagnostics.normalized_trailing_slash_entries
        );
      }
      corsStartupDiagnosticsLogged = true;
    }
    const origin = request.headers.get("Origin");
    const corsHeaders = buildCorsHeaders(origin, env);
    if (origin && !corsHeaders) {
      const normalizedOrigin = normalizeOrigin(origin);
      console.warn(
        `[CORS] \u2717 Rejected origin: ${origin} (normalized: ${normalizedOrigin}). Allowed: ${getAllowedOriginsNormalized(env).join(", ")}`
      );
    }
    if (request.method === "OPTIONS") {
      if (!corsHeaders) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    let backendBase = (env.RAILWAY_BACKEND_URL ?? "").trim().replace(/\/+$/, "");
    if (backendBase && !backendBase.startsWith("http://") && !backendBase.startsWith("https://")) {
      backendBase = `https://${backendBase}`;
    }
    if (!backendBase) {
      const errHeaders = corsHeaders ?? new Headers();
      errHeaders.set("Content-Type", "application/json");
      return new Response(
        JSON.stringify({ error: "Gateway misconfigured: RAILWAY_BACKEND_URL not set" }),
        { status: 502, headers: errHeaders }
      );
    }
    try {
      new URL(backendBase);
    } catch {
      const errHeaders = corsHeaders ?? new Headers();
      errHeaders.set("Content-Type", "application/json");
      return new Response(
        JSON.stringify({ error: "Gateway misconfigured: RAILWAY_BACKEND_URL is not a valid URL", value: backendBase }),
        { status: 502, headers: errHeaders }
      );
    }
    const url = new URL(request.url);
    const backendUrl = `${backendBase}${url.pathname}${url.search}`;
    let proxyRequest;
    try {
      proxyRequest = new Request(backendUrl, {
        method: request.method,
        headers: (() => {
          const h = new Headers(request.headers);
          h.delete("host");
          h.set("X-Forwarded-Host", url.hostname);
          h.set("X-Forwarded-Proto", url.protocol.replace(":", ""));
          h.set(
            "X-Real-IP",
            request.headers.get("CF-Connecting-IP") ?? ""
          );
          return h;
        })(),
        body: ["GET", "HEAD"].includes(request.method) ? null : request.body,
        redirect: "manual"
      });
    } catch (err) {
      const errHeaders = corsHeaders ?? new Headers();
      errHeaders.set("Content-Type", "application/json");
      return new Response(
        JSON.stringify({
          error: "Gateway: failed to construct proxy request",
          detail: err instanceof Error ? err.message : String(err),
          backendUrl
        }),
        { status: 502, headers: errHeaders }
      );
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15e3);
    let upstream;
    try {
      upstream = await fetch(proxyRequest, { signal: controller.signal });
    } catch (err) {
      clearTimeout(timeout);
      const isTimeout = err instanceof Error && err.name === "AbortError";
      const errHeaders = corsHeaders ?? new Headers();
      errHeaders.set("Content-Type", "application/json");
      return new Response(
        JSON.stringify({
          error: isTimeout ? "API gateway: upstream timed out after 15 seconds" : "API gateway: upstream unreachable",
          detail: err instanceof Error ? err.message : String(err)
        }),
        { status: isTimeout ? 504 : 503, headers: errHeaders }
      );
    }
    clearTimeout(timeout);
    return injectCors(upstream, corsHeaders);
  }
};
export {
  index_default as default
};
