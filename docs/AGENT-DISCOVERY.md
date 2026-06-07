# Agent Discovery & Authentication Guide

Complete reference for enabling AI agents to discover, authenticate with, and pay for access to the AiVIS Cite Ledger API.

## Table of Contents

1. [Overview](#overview)
2. [Discovery Methods](#discovery-methods)
3. [Authentication Methods](#authentication-methods)
4. [Payment Methods](#payment-methods)
5. [Implementation Examples](#implementation-examples)
6. [Verification](#verification)

---

## Overview

AiVIS Cite Ledger supports **three complementary agent discovery and access methods**:

| Method | Protocol | Discovery | Authentication | Payment | Use Case |
|--------|----------|-----------|-----------------|---------|----------|
| **DNS-AID** | RFC 9460 | DNS SVCB records | OAuth 2.0 | Credit/Card | Enterprise agents, DNS-aware clients |
| **OAuth 2.0** | RFC 8414/9728 | HTTP well-known | Bearer tokens | Free tier + paid plans | Web apps, authenticated users |
| **x402 Protocol** | x402.org | HTTP `.well-known/x402` | Blockchain/credit | Micropayments | Autonomous agents, pay-per-request |

## Discovery Methods

### 1. DNS-AID Discovery (RFC 9460)

Agents can discover the API via DNS SVCB/HTTPS records without making HTTP requests.

**Service Discovery Names:**
- `_index._agents.aivis.biz` — Full API index (general discovery)
- `_a2a._agents.aivis.biz` — Agent-to-agent communication

**How It Works:**
```bash
# Agent queries DNS for service discovery
dig _index._agents.aivis.biz SVCB +short
# Returns: 1 api.aivis.biz alpn=h2,h3 endpoint=api.aivis.biz:443

# Agent fetches service metadata
curl https://aivis.biz/.well-known/dns-aid
```

**Required DNS Records:**

At your DNS provider, add these SVCB records:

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

**DNS Provider Setup:**
- [Cloudflare](https://developers.cloudflare.com/dns/manage-dns-records/reference/dns-record-types/#svcb)
- [Route53 (AWS)](https://docs.aws.amazon.com/route53/latest/developerguide/ResourceRecordTypes.html)
- [GoDaddy](https://www.godaddy.com/help/manage-dns-records-695)

See [DNS-AID Setup Guide](./DNS-AID-SETUP.md) for detailed configuration instructions.

**Service Metadata Endpoint:**

```
GET https://aivis.biz/.well-known/dns-aid
Content-Type: application/json
Cache-Control: public, max-age=600
```

Response includes:
- SVCB record parameters (alpn, endpoint, port)
- OAuth authorization server endpoint
- Agent authentication documentation
- Support contact information

### 2. OAuth 2.0 Discovery (RFC 8414 / RFC 9728)

Standard HTTP-based discovery for authentication and authorization.

**Authorization Server Metadata:**

```
GET https://aivis.biz/.well-known/oauth-authorization-server
```

Response includes:
- Authorization endpoint: `https://api.aivis.biz/api/oauth/authorize`
- Token endpoint: `https://api.aivis.biz/api/oauth/token`
- Revocation endpoint: `https://api.aivis.biz/api/oauth/revoke`
- JWKS URI: `https://api.aivis.biz/.well-known/jwks.json`
- Agent registration metadata (`agent_auth` block)

**Protected Resource Metadata (RFC 9728):**

```
GET https://aivis.biz/.well-known/oauth-protected-resource
```

Response includes:
- Resource identifier: `https://api.aivis.biz/api`
- Trusted authorization servers
- Supported scopes
- DNS-AID discovery link

### 3. x402 Payment Protocol Discovery

Discover payment capabilities and methods for API access.

**Payment Configuration Endpoint:**

```
GET https://aivis.biz/.well-known/x402
Content-Type: application/json
Cache-Control: public, max-age=600
```

Response includes:
- Payment facilitator URL
- Supported blockchain chains (EVM, SVM)
- Cost per request (in microcredits)
- Alternative payment methods (credit card, OAuth)
- Protected endpoints and costs

---

## Authentication Methods

### Method 1: OAuth 2.0 Authorization Code Flow

For authenticated users and registered applications.

#### Step 1: Register Client

```bash
curl -X POST https://api.aivis.biz/api/oauth/clients \
  -H "Authorization: Bearer <user-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My Agent",
    "redirect_uris": ["https://my-agent.example.com/callback"]
  }'

# Response:
{
  "client_id": "client_abc123xyz",
  "client_secret": "secret_def456uvw",
  "created_at": "2024-01-15T10:30:00Z"
}
```

#### Step 2: Get Authorization Code

Redirect user to authorization endpoint:

```
https://api.aivis.biz/api/oauth/authorize?
  response_type=code&
  client_id=client_abc123xyz&
  redirect_uri=https://my-agent.example.com/callback&
  scope=read:audits,read:analytics&
  state=random_state_value
```

#### Step 3: Exchange Code for Token

```bash
curl -X POST https://api.aivis.biz/api/oauth/token \
  -H "Content-Type: application/json" \
  -d '{
    "grant_type": "authorization_code",
    "code": "code_returned_from_authorize",
    "client_id": "client_abc123xyz",
    "client_secret": "secret_def456uvw",
    "redirect_uri": "https://my-agent.example.com/callback"
  }'

# Response:
{
  "access_token": "eyJhbGc...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "read:audits read:analytics"
}
```

#### Step 4: Use Access Token

```bash
curl -X POST https://api.aivis.biz/api/v1/audit \
  -H "Authorization: Bearer eyJhbGc..." \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
```

**Scopes:**
- `read:audits` — Read audit results
- `read:analytics` — Read visibility analytics
- `write:audits` — Trigger audits and write data

### Method 2: x402 Protocol (Blockchain Payments)

For autonomous agents paying per-request with cryptocurrency.

#### Step 1: Discover Payment Configuration

```bash
curl https://aivis.biz/.well-known/x402 | jq .
```

Key fields:
- `payment_facilitator` — x402 facilitator URL
- `merchant_wallet` — Recipient wallet address
- `supported_chains` — ["evm", "svm"]
- `pricing` → `cost_per_request` — Cost in microcredits

#### Step 2: Make Payment Request

Agent initiates payment via facilitator:

```bash
curl -X POST https://x402.io/facilitator/pay \
  -H "Content-Type: application/json" \
  -d '{
    "chain": "evm",
    "recipient": "0x1234567890abcdef",
    "amount": 100,
    "currency": "microcredits",
    "reference": "aivis-audit-request",
    "callback": "https://my-agent.example.com/payment-callback"
  }'
```

#### Step 3: Request API with Payment Proof

Once payment is confirmed, include payment proof in request:

```bash
curl -X POST https://api.aivis.biz/api/v1/audit \
  -H "Content-Type: application/json" \
  -H "X402-Payment: <payment-proof>" \
  -d '{"url": "https://example.com"}'
```

**Response:** `200 OK` with audit results

**No Payment:** `402 Payment Required` with payment options

### Method 3: Bearer Token (Free Tier)

For unauthenticated access with usage limits.

Free tier includes:
- 5 audits/month
- Read-only access to public results
- Rate limit: 10 requests/minute

```bash
curl -X GET https://api.aivis.biz/api/v1/audits \
  -H "Authorization: Bearer free_tier_token"
```

---

## Payment Methods

### 1. Blockchain Micropayments (x402)

**Supported Chains:**
- **EVM:** Ethereum, Polygon, Arbitrum, Optimism
- **SVM:** Solana

**Flow:**
```
Agent → Initiates payment → x402 Facilitator → Smart contract → Payment confirmed → API call
```

**Cost:** ~100 microcredits per request (~$0.001-0.01)

### 2. Credit Pack Purchase (Stripe)

**Endpoint:**
```
POST https://api.aivis.biz/api/billing/stripe/checkout
```

**Payload:**
```json
{
  "credit_pack": "small",
  "quantity": 1,
  "currency": "usd"
}
```

**Packs:**
- Small: 1,000 credits — $5
- Medium: 5,000 credits — $20
- Large: 20,000 credits — $75

**Pricing:** 1 credit = $0.001

### 3. Subscription Plans

**Endpoint:**
```
POST https://api.aivis.biz/api/billing/subscription
```

**Plans:**
- **Starter:** $29/month — 10,000 credits
- **Professional:** $99/month — 50,000 credits + priority support
- **Enterprise:** Custom — Contact sales@aivis.biz

---

## Implementation Examples

### Example 1: Python Agent with OAuth

```python
import requests
from urllib.parse import urlencode

class AiVISAgent:
    def __init__(self, client_id, client_secret, redirect_uri):
        self.client_id = client_id
        self.client_secret = client_secret
        self.redirect_uri = redirect_uri
        self.api_base = "https://api.aivis.biz/api"
        self.access_token = None

    def get_authorization_code(self, state):
        """Step 1: Get authorization code"""
        params = {
            "response_type": "code",
            "client_id": self.client_id,
            "redirect_uri": self.redirect_uri,
            "scope": "read:audits read:analytics write:audits",
            "state": state
        }
        auth_url = f"https://api.aivis.biz/api/oauth/authorize?{urlencode(params)}"
        print(f"Visit: {auth_url}")
        # In real scenario, handle callback and extract code

    def exchange_code_for_token(self, code):
        """Step 2: Exchange authorization code for access token"""
        response = requests.post(
            f"{self.api_base}/oauth/token",
            json={
                "grant_type": "authorization_code",
                "code": code,
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "redirect_uri": self.redirect_uri
            }
        )
        self.access_token = response.json()["access_token"]
        return self.access_token

    def audit_url(self, url):
        """Step 3: Call API with access token"""
        response = requests.post(
            f"{self.api_base}/v1/audit",
            headers={
                "Authorization": f"Bearer {self.access_token}",
                "Content-Type": "application/json"
            },
            json={"url": url}
        )
        return response.json()

# Usage
agent = AiVISAgent(
    client_id="client_abc123",
    client_secret="secret_def456",
    redirect_uri="https://agent.example.com/callback"
)

# Get token
agent.exchange_code_for_token(code="auth_code_from_callback")

# Make audit request
result = agent.audit_url("https://example.com")
print(result)
```

### Example 2: Node.js Agent with x402

```javascript
import fetch from "node-fetch";

class X402Agent {
  constructor(chain = "evm") {
    this.x402Base = "https://x402.io/facilitator";
    this.aivisBase = "https://api.aivis.biz/api";
    this.chain = chain;
  }

  async getPaymentConfig() {
    const res = await fetch("https://aivis.biz/.well-known/x402");
    return res.json();
  }

  async makePayment(recipientWallet, amountMicrocredits) {
    const res = await fetch(`${this.x402Base}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chain: this.chain,
        recipient: recipientWallet,
        amount: amountMicrocredits,
        currency: "microcredits",
        reference: `aivis-request-${Date.now()}`
      })
    });
    return res.json();
  }

  async auditUrl(url, paymentProof) {
    const res = await fetch(`${this.aivisBase}/v1/audit`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X402-Payment": paymentProof
      },
      body: JSON.stringify({ url })
    });

    if (res.status === 402) {
      console.log("Payment required. Available methods:", await res.json());
      return null;
    }

    return res.json();
  }
}

// Usage
const agent = new X402Agent("evm");

// Get payment config
const config = await agent.getPaymentConfig();
console.log(`Cost: ${config.pricing.cost_per_request} microcredits`);

// Make payment
const payment = await agent.makePayment(config.merchant_wallet, 100);
console.log(`Payment proof: ${payment.proof}`);

// Call API
const result = await agent.auditUrl("https://example.com", payment.proof);
console.log(result);
```

### Example 3: CLI Tool with DNS-AID Discovery

```bash
#!/bin/bash

# Query DNS for service discovery
SERVICE=$(dig _index._agents.aivis.biz SVCB +short | head -1)
echo "Discovered service: $SERVICE"

# Extract endpoint from SVCB record
ENDPOINT=$(echo "$SERVICE" | grep -oP 'endpoint=\K[^ ]+')
echo "Service endpoint: $ENDPOINT"

# Fetch metadata
METADATA=$(curl -s https://aivis.biz/.well-known/dns-aid)
echo "Service metadata: $METADATA"

# Get authorization server
AUTH_SERVER=$(echo "$METADATA" | jq -r '.authorization_server')
echo "Authorization server: $AUTH_SERVER"

# Fetch OAuth metadata
OAUTH=$(curl -s "$AUTH_SERVER")
echo "OAuth scopes: $(echo "$OAUTH" | jq -r '.scopes_supported | join(", ")')"

# Example: Audit with OAuth token
TOKEN="eyJhbGc..."  # Obtained via OAuth flow
curl -X POST https://api.aivis.biz/api/v1/audit \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
```

---

## Verification

### Verify DNS-AID Records

```bash
# Check SVCB records
dig _index._agents.aivis.biz SVCB +short
dig _a2a._agents.aivis.biz SVCB +short

# Expected output:
# 1 api.aivis.biz alpn=h2,h3 endpoint=api.aivis.biz:443

# Verify DNS propagation
nslookup _index._agents.aivis.biz 8.8.8.8
```

### Verify OAuth Configuration

```bash
# Check OAuth authorization server
curl -s https://aivis.biz/.well-known/oauth-authorization-server | jq .

# Check protected resource metadata
curl -s https://aivis.biz/.well-known/oauth-protected-resource | jq .

# Verify DNS-AID link is present
curl -s https://aivis.biz/.well-known/oauth-authorization-server | jq .dns_aid_discovery
```

### Verify x402 Configuration

```bash
# Check x402 payment config
curl -s https://aivis.biz/.well-known/x402 | jq .

# Verify facilitator URL
curl -s https://aivis.biz/.well-known/x402 | jq .payment_facilitator

# Check supported chains
curl -s https://aivis.biz/.well-known/x402 | jq .supported_chains
```

### Test API Access

```bash
# Test unauthenticated (free tier)
curl -X POST https://api.aivis.biz/api/v1/audit \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'

# Test with OAuth token (replace TOKEN)
curl -X POST https://api.aivis.biz/api/v1/audit \
  -H "Authorization: Bearer TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'

# Test payment requirement (no auth, x402 enabled)
curl -X POST https://api.aivis.biz/api/v1/audit \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com"}'
# Expected: 402 Payment Required with payment options
```

---

## Support & Resources

- **API Documentation:** https://aivis.biz/api-docs
- **Auth.md Guide:** https://aivis.biz/auth.md
- **DNS-AID Setup:** [DNS-AID-SETUP.md](./DNS-AID-SETUP.md)
- **x402 Protocol:** https://x402.org
- **RFC 9460 (DNS SVCB):** https://www.rfc-editor.org/rfc/rfc9460
- **RFC 8414 (OAuth Discovery):** https://www.rfc-editor.org/rfc/rfc8414
- **RFC 9728 (Protected Resource):** https://www.rfc-editor.org/rfc/rfc9728
- **Support:** support@aivis.biz
