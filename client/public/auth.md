# Auth.md

AiVIS Cite Ledger, Agent Authentication.

> Machine-readable authentication guide (auth.md) for AI agents that want to call
> the AiVIS Cite Ledger API. See https://github.com/workos/auth.md for the format.

AiVIS Cite Ledger exposes a protected HTTP API at `https://api.aivis.biz/api`.
Agents authenticate with **OAuth 2.0 (Authorization Code flow)** and present a
bearer access token on each request.

## Discovery

| Document                                 | URL                                                                  |
| ---------------------------------------- | -------------------------------------------------------------------- |
| Protected resource metadata (RFC 9728)   | `https://aivis.biz/.well-known/oauth-protected-resource`             |
| Authorization server metadata (RFC 8414) | `https://aivis.biz/.well-known/oauth-authorization-server`           |
| OpenID Connect discovery                 | `https://aivis.biz/.well-known/openid-configuration`                 |
| DNS for AI Discovery metadata (RFC 9460) | `https://aivis.biz/.well-known/dns-aid`                              |
| DNS SRV/SVCB Service Discovery           | `_index._agents.aivis.biz` / `_a2a._agents.aivis.biz` (SVCB records) |
| API catalog (RFC 9727)                   | `https://aivis.biz/.well-known/api-catalog`                          |
| OpenAPI service description              | `https://api.aivis.biz/api/v1/openapi.json`                          |
| JWKS                                     | `https://api.aivis.biz/.well-known/jwks.json`                        |

### DNS-Based Service Discovery (DNS-AID)

Agents can discover the AiVIS API via DNS SVCB records (RFC 9460):

```bash
# Query for service index
dig _index._agents.aivis.biz SVCB +short
# Returns: 1 api.aivis.biz alpn=h2,h3 endpoint=api.aivis.biz:443

# Query for agent-to-agent communication
dig _a2a._agents.aivis.biz SVCB +short
```

See [DNS-AID Setup Guide](https://github.com/intruvurt/aivis/blob/main/docs/DNS-AID-SETUP.md) for configuring these records at your DNS provider.

### x402 Payment Protocol Discovery

Agents can pay per-request for API access without registration via the x402 protocol:

```bash
# Discover x402 payment configuration
curl https://aivis.biz/.well-known/x402 | jq .

# Extract merchant wallet and payment facilitator
curl https://aivis.biz/.well-known/x402 | jq '.merchant_wallet, .payment_facilitator'
```

**Cost:** 100 microcredits per API request (~$0.001-0.01)

**Supported Chains:** EVM (Ethereum, Polygon, Arbitrum, Optimism), SVM (Solana)

See [Agent Discovery Guide](https://github.com/intruvurt/aivis/blob/main/docs/AGENT-DISCOVERY.md) for x402 implementation details.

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

## Register an agent (A2A)

For agent-to-agent (A2A) access, agents register directly at the identity
endpoint advertised in the authorization server metadata. Three registration
methods are supported:

| Method             | `type`               | When to use                                                                                                              |
| ------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Identity assertion | `identity_assertion` | Present an ID-JAG JWT (`urn:ietf:params:oauth:token-type:id-jag`) from a trusted issuer, or a `verified_email` assertion |
| Service auth       | `service_auth`       | Email-based sign-in; user completes a claim ceremony to bind the agent                                                   |
| Anonymous          | `anonymous`          | Unauthenticated, read-only scopes; a later claim ceremony upgrades to full scopes                                        |

### Identity assertion (ID-JAG / verified email)

```
POST https://api.aivis.biz/agent/identity
Content-Type: application/json

{
  "type": "identity_assertion",
  "id_jag": "<signed ID-JAG JWT>"
}
```

On success the response returns `agent_id` and a signed `identity_assertion`
JWT. Exchange it for an access token at the token endpoint using the
`urn:ietf:params:oauth:grant-type:jwt-bearer` grant.

### Service auth (email)

```
POST https://api.aivis.biz/agent/identity
Content-Type: application/json

{
  "type": "service_auth",
  "email": "agent@example.com"
}
```

The response returns a `claim_token` and a `verification_uri`. The user signs in
at that URI, then the agent completes the claim ceremony:

```
POST https://api.aivis.biz/agent/identity/claim
Content-Type: application/json

{
  "claim_token": "<claim_token>",
  "user_code": "<user_code>"
}
```

Poll at the advertised `interval` until the response returns an access token
(`authorization_pending` means the user has not yet verified).

### Anonymous

```
POST https://api.aivis.biz/agent/identity
Content-Type: application/json

{ "type": "anonymous" }
```

Returns a read-only access token plus a `claim_token` for a later upgrade via
the same claim ceremony.

### Revoke an agent token

```
POST https://api.aivis.biz/oauth2/revoke
Content-Type: application/json

{ "token": "<access-or-refresh-token>" }
```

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

| Scope            | Grants                              |
| ---------------- | ----------------------------------- |
| `read:audits`    | Read audit results and reports      |
| `read:analytics` | Read visibility/analytics data      |
| `write:audits`   | Trigger audits and write audit data |

## Revoke

```
POST https://api.aivis.biz/api/oauth/revoke
Content-Type: application/json

{ "token": "<access-or-refresh-token>", "client_id": "<id>", "client_secret": "<secret>" }
```

## Contact

- API documentation: https://aivis.biz/api-docs
- Support: support@aivis.biz
