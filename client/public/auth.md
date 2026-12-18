# auth.md: how agents authenticate with AiVIS

You are an agent. This page tells you how to get credentials for the AiVIS API at `https://api.aivis.biz`, what works today, and what does not.

**Short version:** AiVIS does not support agent self-registration yet. A signed-in AiVIS user (Alignment plan or higher) creates an API key and gives it to you. You send it as `Authorization: Bearer avis_...`.

## What you can do without credentials

- **Search this site:** `GET https://aivis.biz/.well-known/search?q={query}` returns Markdown search results across aivis.biz pages. No key needed.
- **Read any page as Markdown:** request any aivis.biz page with `Accept: text/markdown`.
- **Run one free scan:** `POST https://api.aivis.biz/api/public/scan` with JSON `{"url": "example.com"}`. Limited to 1 scan per IP per day.
- **Read the API description:** `GET https://api.aivis.biz/api/v1/openapi.json`.

## Option 1: API key (recommended)

1. A human with an AiVIS account on the Alignment plan or higher signs in at `https://aivis.biz/app/profile` and creates an API key in the **API keys** panel.
2. The key starts with `avis_` and is shown once. The user gives it to you.
3. Call the API with it:

```http
GET /api/v1/audits HTTP/1.1
Host: api.aivis.biz
Authorization: Bearer avis_xxxxxxxxxxxxxxxx
```

API keys carry the scopes `read:audits` and/or `read:analytics`. Write actions such as `POST /api/v1/audit/run` need an OAuth token with `write:audits` (Option 2).

The same key also works on the AiVIS MCP server: list tools with `GET https://api.aivis.biz/api/mcp/tools` and call one with `POST https://api.aivis.biz/api/mcp/call`. Server card: `https://aivis.biz/.well-known/mcp/server-card.json`.

The user can disable or delete the key at any time from the same panel. A disabled, deleted or expired key returns `401` with code `INVALID_API_KEY` or `API_KEY_EXPIRED`. A plan without API access returns `403` with code `FEATURE_LOCKED`.

## Option 2: OAuth 2.0 authorization code

For an application acting for an AiVIS user. Metadata (RFC 8414): `https://api.aivis.biz/.well-known/oauth-authorization-server`.

- Issuer: `https://api.aivis.biz`
- Client registration: a signed-in Alignment-or-higher user calls `POST https://api.aivis.biz/api/oauth/clients` with `name` and `redirect_uris`. The response includes a one-time `client_secret`. There is no dynamic (anonymous) client registration.
- Authorization: `https://api.aivis.biz/api/oauth/authorize` (`response_type=code`). The user must be signed in to AiVIS. There is no hosted consent page yet, so this step is currently driven through the API by the signed-in user.
- Token: `POST https://api.aivis.biz/api/oauth/token`, form-encoded, `grant_type=authorization_code`, with `code`, `redirect_uri`, `client_id`, `client_secret`. Tokens start with `avist_`.
- Revocation (RFC 7009): `POST https://api.aivis.biz/api/oauth/revoke` with `token`.
- Scopes: `read:audits`, `read:analytics`, `write:audits`.
- Not supported: PKCE, refresh tokens, client credentials grant, device authorization grant, OpenID Connect ID tokens.

## Not available yet

- **Agent self-registration** (the auth.md `agent_auth` flow: anonymous, verified email or ID-JAG registration, and the claim ceremony). It is not offered. Discovery metadata deliberately has no `agent_auth` block until it works end to end.
- **x402 pay-per-call.** Not enabled.

## Discovery documents

- Protected resource metadata (RFC 9728): `https://aivis.biz/.well-known/oauth-protected-resource` and `https://api.aivis.biz/.well-known/oauth-protected-resource`
- Authorization server metadata (RFC 8414): `https://api.aivis.biz/.well-known/oauth-authorization-server`
- Capability catalog (ARD): `https://aivis.biz/.well-known/ai-catalog.json`
- Personal Agent Protocol: `https://aivis.biz/.well-known/poppy.json`
- Human-readable API docs: `https://aivis.biz/api-docs`

## Errors and retries

- `401`: the credential is missing, wrong, revoked or expired. Ask the user for a new key. Do not retry with the same one.
- `403 FEATURE_LOCKED`: the user's plan has no API access.
- `429`: back off and retry later.
- `5xx`: retry with exponential backoff.

Contact: support@aivis.biz
