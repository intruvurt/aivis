# Provider Verification Evidence

> **Updated per verified runtime run.** Provider, environment label, capability checked, command/request class, sanitized result.

## Run 1

**Environment:** ___________  
**Operator:** ___________  
**Timestamp:** ___________  
**Commit SHA:** ___________

### OpenRouter

| Capability Checked               | Command/Request Class | Sanitized Result |
| -------------------------------- | --------------------- | ---------------- |
| Authenticated model request      |                       |                  |
| Model routing (primary/fallback) |                       |                  |
| Rate limit handling              |                       |                  |
| Error response handling          |                       |                  |

### Resend

| Capability Checked          | Command/Request Class | Sanitized Result |
| --------------------------- | --------------------- | ---------------- |
| Email verification delivery |                       |                  |
| Welcome onboarding email    |                       |                  |
| Password reset email        |                       |                  |
| Newsletter delivery         |                       |                  |

### Stripe

| Capability Checked             | Command/Request Class | Sanitized Result |
| ------------------------------ | --------------------- | ---------------- |
| Checkout session creation      |                       |                  |
| Scan pack checkout             |                       |                  |
| Evidence pack checkout         |                       |                  |
| Agent suite checkout           |                       |                  |
| Customer portal                |                       |                  |
| Subscription retrieval         |                       |                  |
| Webhook signature verification |                       |                  |
| Trial start                    |                       |                  |

### URLScan / Cloudflare URL Scanner

| Capability Checked    | Command/Request Class | Sanitized Result |
| --------------------- | --------------------- | ---------------- |
| URL scan submission   |                       |                  |
| Scan result retrieval |                       |                  |
| Health check          |                       |                  |

### Other Providers

| Provider              | Capability Checked  | Command/Request Class | Sanitized Result |
| --------------------- | ------------------- | --------------------- | ---------------- |
| Exa                   | Deep web search     |                       |                  |
| Google Safe Browsing  | Threat intelligence |                       |                  |
| Google Search Console | OAuth + data pull   |                       |                  |
| GitHub                | OAuth + repo access |                       |                  |

---

## Run 2

**Environment:** ___________  
**Operator:** ___________  
**Timestamp:** ___________  
**Commit SHA:** ___________

### OpenRouter

| Capability Checked               | Command/Request Class | Sanitized Result |
| -------------------------------- | --------------------- | ---------------- |
| Authenticated model request      |                       |                  |
| Model routing (primary/fallback) |                       |                  |
| Rate limit handling              |                       |                  |
| Error response handling          |                       |                  |

### Resend

| Capability Checked          | Command/Request Class | Sanitized Result |
| --------------------------- | --------------------- | ---------------- |
| Email verification delivery |                       |                  |
| Welcome onboarding email    |                       |                  |
| Password reset email        |                       |                  |
| Newsletter delivery         |                       |                  |

### Stripe

| Capability Checked             | Command/Request Class | Sanitized Result |
| ------------------------------ | --------------------- | ---------------- |
| Checkout session creation      |                       |                  |
| Scan pack checkout             |                       |                  |
| Evidence pack checkout         |                       |                  |
| Agent suite checkout           |                       |                  |
| Customer portal                |                       |                  |
| Subscription retrieval         |                       |                  |
| Webhook signature verification |                       |                  |
| Trial start                    |                       |                  |

### URLScan / Cloudflare URL Scanner

| Capability Checked    | Command/Request Class | Sanitized Result |
| --------------------- | --------------------- | ---------------- |
| URL scan submission   |                       |                  |
| Scan result retrieval |                       |                  |
| Health check          |                       |                  |

### Other Providers

| Provider              | Capability Checked  | Command/Request Class | Sanitized Result |
| --------------------- | ------------------- | --------------------- | ---------------- |
| Exa                   | Deep web search     |                       |                  |
| Google Safe Browsing  | Threat intelligence |                       |                  |
| Google Search Console | OAuth + data pull   |                       |                  |
| GitHub                | OAuth + repo access |                       |                  |

---

## Sanitization Rules Applied

- No `OPENROUTER_API_KEY` values
- No `RESEND_API_KEY` values
- No `STRIPE_SECRET_KEY` values
- No `STRIPE_WEBHOOK_SECRET` values
- No `CF_API_TOKEN` values
- No `EXA_API_KEY` values
- No `GOOGLE_SAFE_BROWSING_API_KEY` values
- No `GSC_GOOGLE_CLIENT_SECRET` values
- No `GITHUB_CLIENT_SECRET` values
- No raw authorization headers
- No raw session cookies
- No raw customer URLs when confidential
- No raw user prompts
- No raw LLM/provider responses
- Request IDs redacted or hashed
- HTTP status codes only
- Model route names only (e.g., `configured-primary-provider`)
