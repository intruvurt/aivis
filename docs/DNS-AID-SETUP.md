# DNS for AI Discovery (DNS-AID) Setup Guide

This document explains how to configure DNS-AID (DNS for AI Discovery) records to enable AI agents to discover and authenticate with the AiVIS Cite Ledger API via DNS-based service discovery.

## Overview

DNS-AID enables AI agents to discover protected APIs and OAuth authentication endpoints using DNS SVCB and HTTPS resource records, as specified in [RFC 9460](https://www.rfc-editor.org/rfc/rfc9460).

The AiVIS Cite Ledger supports two service discovery patterns:
- **`_index._agents.aivis.biz`** — Full API index discovery (general agent discovery)
- **`_a2a._agents.aivis.biz`** — Agent-to-agent (A2A) communication service discovery

## Server-Side Implementation

The AiVIS API publishes DNS-AID metadata at:

```
https://aivis.biz/.well-known/dns-aid
```

This endpoint contains:
- Service name and URI
- SVCB record parameters (alpn, endpoint, port)
- OAuth resource identifier and authorization server metadata
- Agent authentication documentation

The metadata is also linked from:
- `https://aivis.biz/.well-known/oauth-authorization-server` → `dns_aid_discovery` field
- `https://aivis.biz/.well-known/oauth-protected-resource` → `dns_aid_discovery` field

## Client-Side DNS Configuration

To enable DNS-AID discovery, you must publish SVCB and HTTPS records at your DNS provider. The following records are **REQUIRED**:

### Step 1: Add SVCB Records for Service Discovery

Configure your DNS registrar/provider to add the following SVCB records:

#### Record 1: Full API Index Discovery

```dns
_index._agents.aivis.biz. 3600 IN SVCB 1 api.aivis.biz. (
  alpn=h2,h3
  endpoint=api.aivis.biz:443
  ech=""
)
```

**Field Breakdown:**
- **Name:** `_index._agents.aivis.biz` — Service instance label (_index)
- **TTL:** 3600 seconds (1 hour, adjust as needed)
- **Type:** SVCB (Service Binding)
- **Priority:** 1 (highest priority)
- **Target:** `api.aivis.biz` (your API endpoint)
- **Service Parameters:**
  - `alpn=h2,h3` — Supported protocols (HTTP/2, HTTP/3)
  - `endpoint=api.aivis.biz:443` — FQDN and port
  - `ech=""` — Empty (no encrypted client hello required)

#### Record 2: Agent-to-Agent (A2A) Communication

```dns
_a2a._agents.aivis.biz. 3600 IN SVCB 1 api.aivis.biz. (
  alpn=h2,h3
  endpoint=api.aivis.biz:443
  ech=""
)
```

### Step 2: Add HTTPS Records (Optional, for Enhanced Discovery)

For broader compatibility, also add HTTPS records:

```dns
_agents.aivis.biz. 3600 IN HTTPS 1 api.aivis.biz. (
  alpn=h2,h3
  ech=""
)
```

## DNS Provider Examples

### Cloudflare

In Cloudflare Dashboard:

1. Go to your domain → **DNS**
2. **Add record** → Type: **CNAME** (or **SRV** if supported)
3. Fill in:
   ```
   Name: _index._agents
   Type: SVCB (or CNAME to api.aivis.biz)
   Value: api.aivis.biz
   TTL: 3600
   ```
4. Add service parameters as **CAA** record metadata (if supported) or via API

**Example Cloudflare API call:**
```bash
curl -X POST "https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records" \
  -H "Authorization: Bearer {token}" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "SVCB",
    "name": "_index._agents",
    "content": "1 api.aivis.biz alpn=h2,h3 endpoint=api.aivis.biz:443",
    "ttl": 3600,
    "proxied": false
  }'
```

### Route53 (AWS)

In AWS Route 53:

1. Go to **Hosted Zones** → Your domain
2. **Create record**
   ```
   Name: _index._agents.aivis.biz
   Type: SRV (or similar)
   Value: 1 100 443 api.aivis.biz
   TTL: 3600
   ```

### GoDaddy

In GoDaddy DNS Manager:

1. **Add record**
   ```
   Name: _index._agents
   Type: SRV (if available) or CNAME
   Value: api.aivis.biz
   TTL: 3600
   ```

### Manual DNS Configuration (BIND, etc.)

If self-hosting DNS (e.g., BIND, PowerDNS):

```dns
; Zone file snippet (aivis.biz)
_index._agents 3600 IN SVCB 1 api.aivis.biz. alpn=h2,h3 endpoint=api.aivis.biz:443
_a2a._agents   3600 IN SVCB 1 api.aivis.biz. alpn=h2,h3 endpoint=api.aivis.biz:443
_agents        3600 IN HTTPS 1 api.aivis.biz. alpn=h2,h3
```

## DNSSEC Signing (Optional but Recommended)

For enhanced security, sign your DNS zone with DNSSEC:

### Enable DNSSEC at Your Registrar

1. Request DS records from your registrar
2. Add them to your parent domain's nameserver
3. Verify signing: `dig aivis.biz DNSKEY +dnssec`

### Verify DNSSEC

```bash
# Check if zone is signed
dig aivis.biz DNSKEY | grep -i "flags"

# Validate SVCB record
dig _index._agents.aivis.biz. SVCB +dnssec +short
```

## Agent Discovery Flow

Once DNS records are configured, AI agents follow this discovery sequence:

1. **DNS Query:** Agent resolves `_index._agents.aivis.biz` → receives SVCB record
2. **Extract Metadata:** Agent reads SVCB params (alpn, endpoint, port)
3. **Fetch Service Metadata:** Agent HTTP GET to `https://api.aivis.biz/.well-known/dns-aid`
4. **Discover OAuth:** Agent reads `authorization_server` field
5. **Register Client:** Agent POST to OAuth client registration endpoint
6. **Request Token:** Agent obtains access token via OAuth 2.0 Authorization Code flow
7. **Call API:** Agent makes authenticated requests with bearer token

## Validation Checklist

Verify DNS-AID is properly configured:

```bash
# 1. Check SVCB records exist
nslookup -type=SVCB _index._agents.aivis.biz
dig _index._agents.aivis.biz. SVCB +short

# 2. Verify HTTP response
curl -i https://aivis.biz/.well-known/dns-aid
# Expected: 200 OK with JSON metadata

# 3. Verify oauth-authorization-server links DNS-AID
curl https://aivis.biz/.well-known/oauth-authorization-server | jq .dns_aid_discovery

# 4. Verify oauth-protected-resource links DNS-AID
curl https://aivis.biz/.well-known/oauth-protected-resource | jq .dns_aid_discovery

# 5. Test agent discovery simulation
curl -s https://aivis.biz/.well-known/dns-aid | jq '.dns_names[0].svcb_params'
```

## Troubleshooting

### SVCB Records Not Resolving

- **Issue:** `dig _index._agents.aivis.biz SVCB` returns `NXDOMAIN` or no results
- **Fix:**
  1. Verify record exists in registrar DNS panel
  2. Check DNS propagation: `dns.google.com` → search your domain
  3. Wait 24-48 hours for propagation
  4. Flush local DNS cache: `sudo systemd-resolve --flush-caches` (Linux) or `dscacheutil -flushcache` (macOS)

### Port Mismatch

- **Issue:** SVCB record shows wrong port (e.g., 80 instead of 443)
- **Fix:** Update SVCB record to `endpoint=api.aivis.biz:443`

### DNSSEC Validation Failure

- **Issue:** Validating resolvers reject unsigned records
- **Fix:** Enable DNSSEC signing at registrar, wait for propagation

### Agent Cannot Connect

- **Issue:** Agent cannot connect after discovering service
- **Fix:**
  1. Verify SSL/TLS cert is valid: `openssl s_client -connect api.aivis.biz:443`
  2. Check ALPNs are advertised: `openssl s_client -connect api.aivis.biz:443 -alpn h2,h3`
  3. Verify firewall allows port 443

## RFC References

- **RFC 9460:** DNS SVCB and HTTPS Resource Records
- **RFC 8414:** OAuth 2.0 Authorization Server Metadata
- **RFC 9728:** OAuth 2.0 Protected Resource Metadata
- **RFC 6763:** DNS-SD Service Discovery

## Support

- **Documentation:** https://aivis.biz/auth.md
- **API Docs:** https://aivis.biz/api-docs
- **Support Email:** support@aivis.biz
