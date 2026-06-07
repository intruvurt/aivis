# DNS-AID key65400 Integration Guide

## Overview

The DNS SVCB/HTTPS records for `_index._agents.aivis.biz` and `_a2a._agents.aivis.biz` are configured with both:

1. **RFC 9460 standard parameters** (alpn, port, ech)
2. **Custom key65400 discovery URLs** pointing to agent discovery JSON files

This enables agents to discover comprehensive service information directly from DNS SVCB records without additional HTTP requests.

---

## Current DNS Configuration

### _index._agents SVCB Record

```dns
_index._agents.aivis.biz 3600 IN SVCB 1 api.aivis.biz (
  alpn=h2,h3
  port=443
  ech=""
  key65400=https://aivis.biz/.well-known/agent.json
)
```

**Purpose:** Full API index and capabilities discovery

**key65400 Target:** `https://aivis.biz/.well-known/agent.json`
- Contains: MCP server details, agent skills, authentication methods
- Used by: General agents discovering the service

### _a2a._agents SVCB Record

```dns
_a2a._agents.aivis.biz 3600 IN SVCB 1 api.aivis.biz (
  alpn=h2,h3
  port=443
  ech=""
  key65400=https://aivis.biz/.well-known/a2a.json
)
```

**Purpose:** Agent-to-agent communication discovery

**key65400 Target:** `https://aivis.biz/.well-known/a2a.json`
- Contains: A2A endpoints, payment methods, auth methods, rate limits
- Used by: Autonomous agents needing detailed A2A protocol information

### _agents HTTPS Record

```dns
_agents.aivis.biz 3600 IN HTTPS 1 api.aivis.biz (
  alpn=h2,h3
  ech=""
)
```

**Purpose:** Supplementary HTTPS record for broader compatibility

---

## Discovery Files

### agent.json Structure

**Endpoint:** `https://aivis.biz/.well-known/agent.json`

**Contents:**
```json
{
  "schema_version": "1.0.0",
  "name": "aivis-cite-ledger-agent",
  "display_name": "AiVIS Cite Ledger Agent",
  "url": "https://api.aivis.biz/api/mcp",
  "endpoints": {
    "mcp_manifest": "https://aivis.biz/.well-known/mcp.json",
    "mcp_server": "https://api.aivis.biz/api/mcp"
  },
  "auth": {
    "type": "bearer",
    "instructions": "..."
  },
  "skills": [
    "visibility-audit",
    "citation-test",
    "competitor-comparison",
    "domain-audit",
    "remediation"
  ]
}
```

**Use Case:** Agents discovering basic service information and MCP capabilities

### a2a.json Structure

**Endpoint:** `https://aivis.biz/.well-known/a2a.json`

**Contents:**
```json
{
  "schema_version": "1.0.0",
  "name": "aivis-a2a-discovery",
  "api_base": "https://api.aivis.biz/api",
  "discovery_methods": [
    {
      "method": "dns-aid",
      "endpoint": "/.well-known/dns-aid",
      "priority": 1
    },
    {
      "method": "http-oauth",
      "endpoint": "/.well-known/oauth-authorization-server",
      "priority": 2
    },
    {
      "method": "x402-payment",
      "endpoint": "/.well-known/x402",
      "priority": 3
    }
  ],
  "authentication_methods": [
    {
      "type": "bearer_token",
      "endpoint": "https://api.aivis.biz/api/oauth/token",
      "scopes": ["read:audits", "read:analytics", "write:audits"]
    },
    {
      "type": "x402_blockchain",
      "chains": ["evm", "svm"],
      "facilitator": "https://x402.io/facilitator"
    }
  ],
  "a2a_endpoints": [
    {
      "path": "/api/v1/audit",
      "method": "POST",
      "authentication": ["bearer_token", "x402_blockchain"]
    },
    {
      "path": "/api/v1/analyze",
      "method": "POST",
      "authentication": ["bearer_token", "x402_blockchain"]
    }
  ],
  "payment_methods": [
    {
      "type": "blockchain",
      "chains": ["evm", "svm"],
      "cost_per_request": 100
    },
    {
      "type": "credit_card",
      "endpoint": "https://api.aivis.biz/api/billing/stripe"
    }
  ],
  "network_requirements": {
    "protocol": "HTTPS",
    "alpn": ["h2", "h3"],
    "port": 443,
    "tls_version_min": "1.3"
  }
}
```

**Use Case:** Autonomous agents needing comprehensive A2A protocol details before connecting

---

## Agent Discovery Flow with key65400

### Step 1: DNS Query

```bash
dig _a2a._agents.aivis.biz. SVCB +short
```

**Returns:**
```
1 api.aivis.biz alpn=h2,h3 port=443 ech="" key65400=https://aivis.biz/.well-known/a2a.json
```

### Step 2: Parse SVCB Parameters

Agent extracts:
- `alpn=h2,h3` → Use HTTP/2 or HTTP/3
- `port=443` → Connect to port 443
- `key65400=...` → Fetch detailed metadata from this URL

### Step 3: Fetch Metadata (Optional but Recommended)

Agent can optionally fetch the key65400 URL for comprehensive details:

```bash
curl https://aivis.biz/.well-known/a2a.json
```

**Benefits:**
- Authentication methods available
- Payment options and pricing
- Endpoint specifications
- Rate limits
- Compliance information
- Support contacts

### Step 4: Choose Authentication Method

Based on a2a.json information, agent chooses:
- **bearer_token** → Register OAuth client, obtain token
- **x402_blockchain** → Prepare blockchain payment

### Step 5: Connect & Authenticate

Agent connects to `api.aivis.biz:443` with chosen auth method and makes API call.

---

## Comparison: With vs Without key65400

### Without key65400 (RFC 9460 Only)

```
Agent Query
    ↓
SVCB Response (alpn, port only)
    ↓
Agent connects to api.aivis.biz:443
    ↓
Agent needs to HTTP GET multiple .well-known endpoints
    ↓
/.well-known/oauth-authorization-server
/.well-known/oauth-protected-resource
/.well-known/x402
/.well-known/dns-aid
    ↓
Agent builds full picture
```

**Requests:** 5 HTTP requests minimum

### With key65400 (RFC 9460 + Custom Discovery)

```
Agent Query
    ↓
SVCB Response (alpn, port, key65400=a2a.json URL)
    ↓
Agent optionally fetches a2a.json in single HTTP request
    ↓
Agent has complete picture:
  - Auth methods
  - Endpoints
  - Payment options
  - Rate limits
  - Compliance info
    ↓
Agent connects and authenticates
```

**Requests:** 1 optional HTTP request (SVCB + a2a.json)

**Benefit:** 80% fewer HTTP requests, faster agent startup

---

## Server Implementation

### Static Files

Both files are served statically from Cloudflare Pages:
- `client/public/.well-known/agent.json`
- `client/public/.well-known/a2a.json`

### Dynamic Endpoints

Both files are also available as server endpoints for dynamic generation:

```typescript
app.get("/.well-known/agent.json", (_req, res) => {
  // Returns agent.json with MCP details
  res.json({ ... });
});

app.get("/.well-known/a2a.json", (_req, res) => {
  // Returns a2a.json with A2A protocol details
  res.json({ ... });
});
```

### Environment Variable Substitution

Both endpoints substitute environment variables:
- `X402_FACILITATOR_URL` → Inserted into payment methods
- `X402_WALLET_ADDRESS` → Inserted into payment config
- `X402_COST_PER_REQUEST` → Inserted into pricing
- `FRONTEND_URL` → Inserted into support links
- `API_BASE_URL` → Inserted into endpoint references

---

## Verification

### Step 1: Verify DNS Records

```bash
# Check SVCB records propagated
dig _index._agents.aivis.biz SVCB +short
dig _a2a._agents.aivis.biz SVCB +short

# Expected output includes key65400=...
```

### Step 2: Verify agent.json Endpoint

```bash
curl https://aivis.biz/.well-known/agent.json | jq .schema_version
# Expected: "1.0.0"

curl https://aivis.biz/.well-known/agent.json | jq .endpoints.mcp_server
# Expected: "https://api.aivis.biz/api/mcp"
```

### Step 3: Verify a2a.json Endpoint

```bash
curl https://aivis.biz/.well-known/a2a.json | jq .schema_version
# Expected: "1.0.0"

curl https://aivis.biz/.well-known/a2a.json | jq .a2a_enabled
# Expected: true

curl https://aivis.biz/.well-known/a2a.json | jq '.a2a_endpoints[0].path'
# Expected: "/api/v1/audit"
```

### Step 4: Verify key65400 Links

```bash
# Extract key65400 from SVCB
AGENT_URL=$(dig _index._agents.aivis.biz SVCB +short | grep -oP 'key65400=\K[^ ]+')
echo "Agent discovery URL: $AGENT_URL"

A2A_URL=$(dig _a2a._agents.aivis.biz SVCB +short | grep -oP 'key65400=\K[^ ]+')
echo "A2A discovery URL: $A2A_URL"

# Fetch and verify
curl "$AGENT_URL" | jq .name
curl "$A2A_URL" | jq .name
```

---

## Agent Implementation Example

### Python Agent with key65400 Discovery

```python
import subprocess
import json
import requests

def discover_via_key65400():
    # 1. Query DNS for SVCB record
    result = subprocess.run(
        ["dig", "_a2a._agents.aivis.biz", "SVCB", "+short"],
        capture_output=True,
        text=True
    )
    svcb = result.stdout.strip()
    print(f"SVCB Record: {svcb}")
    
    # 2. Extract key65400 URL
    import re
    match = re.search(r'key65400=(\S+)', svcb)
    if not match:
        print("No key65400 found, falling back to HTTP discovery")
        return fallback_http_discovery()
    
    discovery_url = match.group(1).rstrip(')')
    print(f"Discovery URL: {discovery_url}")
    
    # 3. Fetch metadata from key65400 URL
    response = requests.get(discovery_url)
    metadata = response.json()
    
    # 4. Extract authentication method
    auth_methods = metadata['authentication_methods']
    payment_methods = metadata['payment_methods']
    
    print(f"Available auth methods: {[m['type'] for m in auth_methods]}")
    print(f"Available payment methods: {[m['type'] for m in payment_methods]}")
    
    # 5. Choose authentication
    if is_blockchain_enabled():
        return auth_blockchain(metadata)
    else:
        return auth_oauth(metadata)

def auth_blockchain(metadata):
    # Get blockchain payment details from metadata
    blockchain_method = next(
        m for m in metadata['payment_methods'] 
        if m['type'] == 'blockchain'
    )
    
    facilitator = blockchain_method['facilitator']
    cost = blockchain_method['cost_per_request']
    
    print(f"Using blockchain payment: {cost} microcredits via {facilitator}")
    
    # Make payment and call API
    payment_proof = make_payment(facilitator, cost)
    return call_api_with_payment(payment_proof)

def auth_oauth(metadata):
    # Get OAuth details from metadata
    oauth_method = next(
        m for m in metadata['authentication_methods'] 
        if m['type'] == 'bearer_token'
    )
    
    token_endpoint = oauth_method['endpoint']
    scopes = oauth_method['scopes']
    
    print(f"Using OAuth: {token_endpoint} with scopes {scopes}")
    
    # Get token and call API
    token = get_oauth_token(token_endpoint, scopes)
    return call_api_with_token(token)

# Usage
metadata = discover_via_key65400()
audit_result = call_api(metadata)
print(audit_result)
```

---

## Caching Strategy

### agent.json

- **Cache-Control:** public, max-age=3600
- **Update Frequency:** Changes to MCP capabilities
- **Invalidation:** Manual or event-driven

### a2a.json

- **Cache-Control:** public, max-age=600
- **Update Frequency:** Changes to authentication, payment, or endpoints
- **Invalidation:** When environment variables change

---

## Future Enhancements

### Potential key65400 Improvements

1. **Compressed Metadata**
   - Support gzip compression for large metadata responses
   - Reduce bandwidth for agents with limited connectivity

2. **Metadata Versioning**
   - Include version field for backwards compatibility
   - Allow agents to handle schema evolution

3. **Selective Discovery**
   - Support query parameters for selective metadata
   - Example: `a2a.json?fields=endpoints,auth` (metadata only)

4. **DNSSEC Validation**
   - Sign a2a.json responses with DNSSEC
   - Enable zero-trust verification

5. **Edge Caching**
   - Cache a2a.json on CDN edge locations
   - Improve response time for global agents

---

## Troubleshooting

### key65400 URL Not Resolving

```bash
# Check if SVCB record includes key65400
dig _a2a._agents.aivis.biz SVCB +short

# If missing, update DNS records at Cloudflare
# DNS may need 24-48 hours to fully propagate

# Flush local DNS cache
sudo systemd-resolve --flush-caches  # Linux
dscacheutil -flushcache              # macOS
```

### a2a.json Not Accessible

```bash
# Test endpoint directly
curl -v https://aivis.biz/.well-known/a2a.json

# Check status code (should be 200)
curl -o /dev/null -w "%{http_code}\n" https://aivis.biz/.well-known/a2a.json

# Check Content-Type header
curl -I https://aivis.biz/.well-known/a2a.json | grep Content-Type
```

### Stale Metadata in Agent Cache

- Clear agent's local DNS/HTTP cache
- Wait for max-age TTL to expire (600 seconds for a2a.json)
- Agents can force refresh with `no-cache` header

---

## References

- **RFC 9460:** DNS SVCB and HTTPS Resource Records
  - https://www.rfc-editor.org/rfc/rfc9460
  - Section 2.3: Service Parameters (including custom keys)

- **Custom SVCB Parameters:**
  - Key 65400+ are reserved for experimental/custom use
  - IANA SVCB Parameter Registry

- **Agent.json Discovery:**
  - https://aivis.biz/.well-known/agent.json

- **A2A Discovery:**
  - https://aivis.biz/.well-known/a2a.json

---

## Support

For questions about key65400 integration:

- **Documentation:** https://aivis.biz/api-docs
- **Auth Guide:** https://aivis.biz/auth.md
- **DNS Setup:** docs/DNS-AID-SETUP.md
- **Email:** support@aivis.biz
