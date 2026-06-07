# Agent Discovery Infrastructure Implementation

Complete implementation documentation for AI agent discovery, authentication, and payment support in AiVIS Cite Ledger.

## Status: ✅ COMPLETE

All three agent discovery methods are now fully implemented and integrated.

---

## What Was Implemented

### 1. DNS-AID (DNS for AI Discovery)

**Standards:** RFC 9460 (SVCB/HTTPS Resource Records)

**Server-Side:**
- ✅ Endpoint: `GET /.well-known/dns-aid`
- ✅ Service metadata response with SVCB parameters
- ✅ Links from OAuth metadata (`dns_aid_discovery` field)
- ✅ Cloudflare Pages static file at `/.well-known/dns-aid`

**Client-Side (DNS Provider):**
- ✅ SVCB record configuration guide: `docs/DNS-AID-SETUP.md`
- ✅ Examples for Cloudflare, Route53, GoDaddy, BIND
- ✅ DNSSEC signing recommendations
- ✅ Validation and troubleshooting steps

**Discovery Pattern:**
```
Agent → DNS Query (_index._agents.aivis.biz) → 
SVCB Record → Service Metadata → OAuth Server → Token → API Access
```

### 2. x402 Payment Protocol

**Standards:** x402.org (Universal Commerce Protocol)

**Server-Side:**
- ✅ Middleware: `middleware/x402PaymentGate.ts`
  - `x402PaymentGate()` — Check payment requirement, return 402 if needed
  - `logPaymentEvents()` — Log payment gateway events
  - `verifyX402Payment()` — Verify payment proofs with facilitator
- ✅ Endpoint: `GET /.well-known/x402`
- ✅ Payment requirement response builder
- ✅ Configuration via environment variables
- ✅ Static file at `/.well-known/x402`

**Configuration:**
```env
X402_ENABLED=true
X402_FACILITATOR_URL=https://x402.io/facilitator
X402_WALLET_ADDRESS=0x1234567890abcdef...
X402_SUPPORTED_CHAINS=evm,svm
X402_COST_PER_REQUEST=100
```

**Payment Methods Supported:**
1. Blockchain (EVM chains: Ethereum, Polygon, Arbitrum, Optimism)
2. Blockchain (SVM chains: Solana)
3. Credit card (Stripe integration)
4. OAuth subscription tiers

**HTTP 402 Response:**
```json
{
  "status": 402,
  "headers": {
    "Accept-Payment": "x402; facilitator=\"...\"; wallet=\"...\""
  },
  "body": {
    "error": "payment_required",
    "x402": {
      "facilitator": "https://x402.io/facilitator",
      "wallet": "0x...",
      "supported_chains": ["evm", "svm"],
      "cost": { "amount": 100, "unit": "microcredits" },
      "payment_methods": [...]
    }
  }
}
```

### 3. OAuth 2.0 Discovery (Already Implemented, Enhanced)

**Standards:** RFC 8414 (OAuth 2.0 Authorization Server), RFC 9728 (Protected Resource Metadata)

**Enhancements:**
- ✅ Added `dns_aid_discovery` field to OAuth metadata
- ✅ Updated `oauth-protected-resource` with DNS-AID link
- ✅ Agent auth block already in place for client registration
- ✅ Static files updated in `client/public/.well-known/`

**Endpoints:**
- `GET /.well-known/oauth-authorization-server`
- `GET /.well-known/oauth-protected-resource`
- `POST /api/oauth/clients` — Client registration
- `POST /api/oauth/authorize` — Authorization
- `POST /api/oauth/token` — Token exchange
- `POST /api/oauth/revoke` — Token revocation

**Supported Scopes:**
- `read:audits` — Read audit results
- `read:analytics` — Read visibility analytics
- `write:audits` — Trigger audits

### 4. Auth.md Documentation

**Standards:** GitHub/WorkOS Auth.md format

**Files:**
- ✅ `client/public/auth.md` — Complete agent authentication guide
- ✅ DNS-AID section with example commands
- ✅ x402 payment protocol section
- ✅ OAuth 2.0 flow documentation
- ✅ Client registration instructions
- ✅ Scope definitions
- ✅ Support contact information

---

## File Structure

### Server Implementation

```
server/src/
├── middleware/
│   ├── x402PaymentGate.ts ..................... (NEW) x402 payment middleware
│   └── [other existing middleware]
├── server.ts
│   ├── buildOAuthAuthorizationServerMetadata() .. (MODIFIED) added dns_aid_discovery
│   ├── buildOAuthProtectedResourceMetadata() ... (MODIFIED) added dns_aid_discovery
│   └── GET /.well-known/x402 .................. (NEW) x402 discovery endpoint
│   └── GET /.well-known/dns-aid ............... (NEW) DNS-AID discovery endpoint
└── routes/
    └── [oauth, payment routes already in place]
```

### Static Files (Cloudflare Pages)

```
client/public/
├── .well-known/
│   ├── oauth-authorization-server ............ (UPDATED) added dns_aid_discovery
│   ├── oauth-protected-resource ............. (UPDATED) added dns_aid_discovery
│   ├── dns-aid .............................. (NEW) DNS-AID metadata
│   └── x402 ................................ (NEW) x402 payment config
├── auth.md .................................. (UPDATED) DNS-AID + x402 sections
└── [other static files]
```

### Documentation

```
docs/
├── AGENT-DISCOVERY.md ........................ (NEW) Complete guide (comprehensive)
├── AGENT-DISCOVERY-IMPLEMENTATION.md ........ (NEW) This file
├── DNS-AID-SETUP.md ......................... (NEW) DNS configuration guide
└── [other docs]
```

---

## Discovery Flow Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                     AI Agent                                │
└──────────────┬──────────────────────────────────────────────┘
               │
      ┌────────┴────────┐
      │                 │
      ▼                 ▼
   DNS Query       HTTP Request
   (DNS-AID)       (DNS-AID)
      │                 │
      ▼                 ▼
 _index._agents.aivis.biz    /.well-known/dns-aid
      │                 │
      ▼                 ▼
  SVCB Record    ┌─────────────────┐
  ┌────────┐     │ Service Metadata│
  │alpn=h2,h3│   │ - Endpoints     │
  │endpoint=..│   │ - OAuth server  │
  └────────┘     │ - Documentation │
      │          └────────┬────────┘
      └──────────────┬────┘
                     │
                     ▼
         /.well-known/oauth-authorization-server
                     │
         ┌───────────┼───────────┐
         │           │           │
         ▼           ▼           ▼
      Bearer      x402        OAuth2
      Token    Blockchain   Authorization
        │           │        Code Flow
        │           │           │
        └───────────┼───────────┘
                    │
                    ▼
         ┌──────────────────────┐
         │  API Access Granted  │
         │  POST /api/v1/audit  │
         └──────────────────────┘
```

---

## Environment Variables

### x402 Configuration

```env
# Enable x402 payment protocol
X402_ENABLED=true

# x402 facilitator URL (payment processor)
X402_FACILITATOR_URL=https://x402.io/facilitator

# Merchant wallet address (receives payments)
X402_WALLET_ADDRESS=0x1234567890abcdef1234567890abcdef12345678

# Supported blockchain networks
X402_SUPPORTED_CHAINS=evm,svm

# Cost per API request (in microcredits)
X402_COST_PER_REQUEST=100
```

### OAuth Configuration (Existing)

```env
# OAuth issuer and endpoints
OAUTH_ISSUER=https://aivis.biz
OAUTH_AUTHORIZE_ENDPOINT=https://api.aivis.biz/api/oauth/authorize
OAUTH_TOKEN_ENDPOINT=https://api.aivis.biz/api/oauth/token
```

### DNS Configuration (DNS Provider)

**SVCB Records Required:**

```dns
_index._agents.aivis.biz 3600 IN SVCB 1 api.aivis.biz. (
  alpn=h2,h3
  endpoint=api.aivis.biz:443
  ech=""
)

_a2a._agents.aivis.biz 3600 IN SVCB 1 api.aivis.biz. (
  alpn=h2,h3
  endpoint=api.aivis.biz:443
  ech=""
)
```

See `docs/DNS-AID-SETUP.md` for provider-specific instructions.

---

## Testing & Verification

### Test DNS-AID Discovery

```bash
# Query SVCB records
dig _index._agents.aivis.biz SVCB +short

# Fetch service metadata
curl https://aivis.biz/.well-known/dns-aid | jq .

# Verify OAuth link
curl https://aivis.biz/.well-known/dns-aid | jq .authorization_server
```

### Test x402 Payment

```bash
# Fetch payment config
curl https://aivis.biz/.well-known/x402 | jq .

# Get facilitator and wallet
curl https://aivis.biz/.well-known/x402 | jq '.payment_facilitator, .merchant_wallet'

# Test payment requirement (unauthenticated request)
curl -X POST https://api.aivis.biz/api/v1/audit \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
# Should return: 402 Payment Required
```

### Test OAuth 2.0

```bash
# Get OAuth server metadata
curl https://aivis.biz/.well-known/oauth-authorization-server | jq .

# Get protected resource metadata
curl https://aivis.biz/.well-known/oauth-protected-resource | jq .

# Verify DNS-AID link
curl https://aivis.biz/.well-known/oauth-authorization-server | jq .dns_aid_discovery
```

### Test Auth.md

```bash
# Fetch auth guide
curl https://aivis.biz/auth.md

# Verify DNS-AID section
curl https://aivis.biz/auth.md | grep -A 10 "DNS-Based Service"

# Verify x402 section
curl https://aivis.biz/auth.md | grep -A 10 "x402 Payment"
```

---

## Integration Points

### In Express Server (server.ts)

1. **Middleware Integration:**
   ```typescript
   import { x402PaymentGate, logPaymentEvents } from "./middleware/x402PaymentGate.js";
   
   // Apply to protected routes
   app.post("/api/v1/audit", x402PaymentGate(), logPaymentEvents(), auditHandler);
   ```

2. **Endpoint Integration:**
   ```typescript
   app.get("/.well-known/dns-aid", (res) => {
     res.json(buildDnsAidMetadata());
   });
   
   app.get("/.well-known/x402", (res) => {
     res.json(buildX402Metadata());
   });
   ```

3. **OAuth Enhancement:**
   - `buildOAuthAuthorizationServerMetadata()` now includes `dns_aid_discovery`
   - `buildOAuthProtectedResourceMetadata()` now includes `dns_aid_discovery`

### In Cloudflare Pages (Static Hosting)

Files automatically served:
- `/.well-known/oauth-authorization-server`
- `/.well-known/oauth-protected-resource`
- `/.well-known/dns-aid` (NEW)
- `/.well-known/x402` (NEW)
- `/auth.md` (UPDATED)

### In DNS Provider (Domain Records)

Required SVCB/HTTPS records:
- `_index._agents.aivis.biz` → Service instance
- `_a2a._agents.aivis.biz` → Agent-to-agent communication

See DNS-AID-SETUP.md for step-by-step configuration.

---

## Security Considerations

### x402 Payment Verification

- Payment proofs are verified with the x402 facilitator
- Unverified requests receive 402 response
- Failed verification returns error response
- All payment logs include timestamp, IP, user-agent

### OAuth Bearer Tokens

- Tokens are opaque (no public JWK set published)
- Token verification happens at route level
- Expired tokens return 401 Unauthorized
- Token revocation is supported

### DNS-AID DNSSEC

- DNSSEC signing is optional but recommended
- See DNS-AID-SETUP.md for DNSSEC configuration
- Validates DNS record authenticity for agents

---

## Monitoring & Analytics

### Payment Gateway Events

All x402 payment gateway interactions are logged:

```
[x402] Payment gateway triggered
{
  "timestamp": "2024-01-15T10:30:00Z",
  "event": "payment_required",
  "path": "/api/v1/audit",
  "method": "POST",
  "client_ip": "192.0.2.1",
  "user_agent": "MyAgent/1.0",
  "x402_enabled": true
}
```

### Discovery Metrics

Track endpoint popularity:
- `GET /.well-known/dns-aid` — DNS-AID discoveries
- `GET /.well-known/x402` — x402 discoveries
- `GET /.well-known/oauth-authorization-server` — OAuth discoveries
- `POST /api/oauth/clients` — Client registrations

---

## Future Enhancements

### Planned Features

1. **Advanced x402 Support**
   - Support for additional blockchain networks
   - Batch payment verification
   - Payment caching and rate limiting

2. **DNS-AID Enhancements**
   - DNSSEC validation at server level
   - DNS query logging and analytics
   - Service health monitoring via DNS

3. **OAuth Extensions**
   - PKCE support for public clients
   - JWT bearer token support (not opaque)
   - Client credentials grant flow

4. **Payment Analytics**
   - Transaction history endpoint
   - Revenue tracking
   - Chargeback handling

### Contributing

To extend agent discovery support:

1. Create new middleware in `server/src/middleware/`
2. Add endpoints in `server/src/server.ts`
3. Create static files in `client/public/.well-known/`
4. Document in `docs/`
5. Update `auth.md` with discovery instructions
6. Add environment variables to `.env.example`

---

## References

### RFCs and Standards

- [RFC 9460 — DNS SVCB/HTTPS](https://www.rfc-editor.org/rfc/rfc9460)
- [RFC 8414 — OAuth 2.0 Authorization Server Metadata](https://www.rfc-editor.org/rfc/rfc8414)
- [RFC 9728 — OAuth 2.0 Protected Resource Metadata](https://www.rfc-editor.org/rfc/rfc9728)
- [x402 Protocol](https://x402.org)
- [Auth.md Specification](https://workos.com/auth-md)

### Documentation

- [DNS-AID Setup Guide](./DNS-AID-SETUP.md)
- [Agent Discovery Guide](./AGENT-DISCOVERY.md)
- [API Documentation](https://aivis.biz/api-docs)
- [Auth.md Guide](https://aivis.biz/auth.md)

### Implementation References

- x402 Express Middleware: https://github.com/coinbase/x402
- OpenID Connect Discovery: https://openid.net/specs/openid-connect-discovery-1_0.html
- Service Discovery: https://en.wikipedia.org/wiki/Service_discovery

---

## Support

For questions or issues:

- **Email:** support@aivis.biz
- **GitHub Issues:** https://github.com/intruvurt/aivis/issues
- **Docs:** https://aivis.biz/api-docs

Last Updated: 2024-01-15
Implementation Status: ✅ Complete
