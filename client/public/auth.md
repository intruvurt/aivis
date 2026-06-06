# Auth.md

AiVIS Cite Ledger , Agent Authentication.

> Machine-readable authentication guide (auth.md) for AI agents that want to call
> the AiVIS Cite Ledger API. See https://github.com/workos/auth.md for the format.

AiVIS Cite Ledger exposes a protected HTTP API at `https://api.aivis.biz/api`.
Agents authenticate with **OAuth 2.0 (Authorization Code flow)** and present a
bearer access token on each request.

## Discovery

| Document | URL |
| --- | --- |
| Protected resource metadata (RFC 9728) | `https://aivis.biz/.well-known/oauth-protected-resource` |
| Authorization server metadata (RFC 8414) | `https://aivis.biz/.well-known/oauth-authorization-server` |
| OpenID Connect discovery | `https://aivis.biz/.well-known/openid-configuration` |
| API catalog (RFC 9727) | `https://aivis.biz/.well-known/api-catalog` |
| OpenAPI service description | `https://api.aivis.biz/api/v1/openapi.json` |
| JWKS | `https://api.aivis.biz/.well-known/jwks.json` |

## Register a client

OAuth client registration is account-scoped and requires an Alignment plan or
higher. Authenticate as a workspace user, then register a client:

```
POST https://api.aivis.biz/api/oauth/clients
Authorization: Bearer <your-user-token>
Content-Type: application/json

{
  "name": "My Agent",
  "redirect_uris": ["https://my-agent.example/callback"]
}
```

The response returns `client_id` and `client_secret`. Store the secret securely.

## Obtain an access token (Authorization Code)

1. Redirect the user to the authorization endpoint:
   `https://api.aivis.biz/api/oauth/authorize?response_type=code&client_id=<id>&redirect_uri=<uri>&scope=read:audits&state=<state>`
2. Exchange the returned `code` at the token endpoint:

```
POST https://api.aivis.biz/api/oauth/token
Content-Type: application/json

{
  "grant_type": "authorization_code",
  "code": "<code>",
  "client_id": "<id>",
  "client_secret": "<secret>",
  "redirect_uri": "<uri>"
}
```

## Call the API

```
GET https://api.aivis.biz/api/v1/...
Authorization: Bearer <access-token>
```

## Scopes

| Scope | Grants |
| --- | --- |
| `read:audits` | Read audit results and reports |
| `read:analytics` | Read visibility/analytics data |
| `write:audits` | Trigger audits and write audit data |

## Revoke

```
POST https://api.aivis.biz/api/oauth/revoke
Content-Type: application/json

{ "token": "<access-or-refresh-token>", "client_id": "<id>", "client_secret": "<secret>" }
```

## Contact

- API documentation: https://aivis.biz/api-docs
- Support: support@aivis.biz
