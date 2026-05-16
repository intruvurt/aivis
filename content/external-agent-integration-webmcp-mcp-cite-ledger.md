---
title: "External Agent Integration Guide: WebMCP + MCP + Cite Ledger On AiVIS Cite Ledger"
excerpt: "A full implementation guide for external agents integrating with aivis.biz, including WebMCP tool registration, secure audit endpoints, quota enforcement, agent-first permissions, and human-access controls."
slug: "external-agent-integration-webmcp-mcp-cite-ledger"
meta_description: "Implement secure external agent workflows on aivis.biz with WebMCP and MCP fallback, Cite Ledger responses, tiered quotas, and structured audit output for autonomous systems."
cta_blocks:
  - id: "cta-primary-start-agent"
    title: "Start Agent-Ready Integration"
    body: "Implement detection, fallback, and secure audit orchestration in one stack."
    cta_label: "Open Integration Checklist"
    cta_url: "https://aivis.biz/docs"
  - id: "cta-secondary-run-live-audit"
    title: "Run A Live Audit"
    body: "Validate the full WebMCP-to-MCP flow against a real target URL and inspect cite-ledger output."
    cta_label: "Run Audit"
    cta_url: "https://aivis.biz/analyze"
---

# External Agent Integration Guide: WebMCP + MCP + Cite Ledger On AiVIS Cite Ledger

## Overview

WebMCP turns AiVIS Cite Ledger into a native AI agent tool that users and assistants can invoke directly from the browser with natural language or structured calls.

Instead of copying URLs into a form, agents can execute:

"Run an AiVIS Cite Ledger audit on https://example.com and summarize the top 3 issues."

This guide defines the full external integration flow:

- WebMCP for in-browser, low-latency agent calls
- MCP/API fallback for reliability and heavy operations
- Cite Ledger output shaping for agent consumption
- agent-first permission controls with human-access continuity

## System Model

### Gap

Most "AI integrations" stop at tool registration and ignore consent, quotas, attribution, and failure routing.

### Evidence

In production, agent traffic and human traffic have different behavior profiles, risk envelopes, and cost patterns. Treating both identically creates abuse windows or blocks legitimate users.

### Fix

Use a dual-path model:

- Path A: WebMCP native calls when modelContext is available
- Path B: MCP/API secure fallback when unavailable or when Path A fails

Apply identical policy controls across both paths:

- authentication
- quota enforcement
- response shaping
- ledger traceability

## Core WebMCP Tool Definition

```javascript
// Register in your main app shell or audit page
navigator.modelContext.registerTool({
  name: "runAivisAudit",
  description:
    "Performs a complete AI visibility audit on any URL. Returns CITE LEDGER score, BRAG findings, " +
    "dimension grades, and prioritized remediation steps. Supports force refresh.",
  inputSchema: {
    type: "object",
    properties: {
      url: {
        type: "string",
        format: "uri",
        description: "The full URL to audit",
      },
      forceRefresh: {
        type: "boolean",
        default: false,
        description: "Bypass cache and force a fresh crawl",
      },
      includeCompetitors: {
        type: "boolean",
        default: false,
        description: "Also run competitor gap analysis",
      },
    },
    required: ["url"],
  },
  handler: async (params) => {
    const result = await callSecureAuditEndpoint(params);
    return result;
  },
});
```

## Production Multi-Tool Workflow Registration

Use three tools as one chained execution path: audit, analyze, and PR creation.

```javascript
// webmcp-tools.js
async function registerAivisMultiToolWorkflow() {
  if (!("modelContext" in navigator)) return;

  // Tool 1: Run Audit
  navigator.modelContext.registerTool({
    name: "runAivisAudit",
    description:
      "Run a full AI visibility audit and return CITE LEDGER score with findings",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", format: "uri" },
        forceRefresh: { type: "boolean", default: false },
        includeCompetitors: { type: "boolean", default: false },
      },
      required: ["url"],
    },
    handler: async (params) => {
      const res = await fetch("/api/webmcp/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      return res.json();
    },
  });

  // Tool 2: Analyze Findings
  navigator.modelContext.registerTool({
    name: "analyzeAuditFindings",
    description:
      "Analyze audit results and prioritize the top 3 highest-impact fixes",
    inputSchema: {
      type: "object",
      properties: { scanId: { type: "string" } },
      required: ["scanId"],
    },
    handler: async (params) => {
      const res = await fetch("/api/webmcp/analyze-findings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      return res.json();
    },
  });

  // Tool 3: Create GitHub Fix PR
  navigator.modelContext.registerTool({
    name: "createGithubFixPR",
    description: "Create a GitHub PR with AiVIS Cite Ledger-recommended fixes",
    inputSchema: {
      type: "object",
      properties: {
        scanId: { type: "string" },
        repoOwner: { type: "string" },
        repoName: { type: "string" },
      },
      required: ["scanId", "repoOwner", "repoName"],
    },
    handler: async (params) => {
      const res = await fetch("/api/webmcp/create-pr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      return res.json();
    },
  });
}
```

## Feature Detection + Fallback Pattern

```javascript
async function initWebMCPWithFallback() {
  const hasWebMCP = "modelContext" in navigator;

  if (hasWebMCP) {
    await registerAivisTools();
  } else {
    showWebMCPFallbackUI();
  }
}

function showWebMCPFallbackUI() {
  const notice = document.createElement("div");
  notice.className = "webmcp-notice";
  notice.innerHTML = `
    <div style="background:#0a0f1c; border:1px solid #22d3ee; padding:12px 16px; border-radius:12px; margin:16px 0;">
      <strong>Agent Mode Available</strong><br>
      <small style="color:#94a3b8">
        For best agent performance, use Chrome Canary 146+ with WebMCP enabled.<br>
        Standard tools remain available below.
      </small>
    </div>
  `;
  document.getElementById("main-content")?.prepend(notice);
}
```

## Seamless WebMCP + MCP/API Combination

```javascript
async function smartToolHandler(toolName, params) {
  if ("modelContext" in navigator) {
    try {
      return await navigator.modelContext.callTool(toolName, params);
    } catch (e) {
      console.warn("WebMCP call failed, falling back to MCP/API", e);
    }
  }

  const response = await fetch(`/api/mcp/${toolName}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  return response.json();
}
```

Why this matters:

- WebMCP path gives speed and native context
- MCP/API path guarantees execution and central policy enforcement

## Backend Secure Handler: /api/webmcp/audit

```javascript
app.post("/api/webmcp/audit", requireAuth, async (req, res) => {
  const { url, forceRefresh, includeCompetitors } = req.body;
  const user = req.user;

  // Agent detection
  const isAgent = detectAgent(req); // User-Agent + headers + behavior

  // Tiered quota enforcement
  const limit = isAgent
    ? getAgentDailyLimit(user.tier)
    : getHumanDailyLimit(user.tier);

  const quota = await quotaService.checkQuota(user.id, "audit", limit, "day");
  if (!quota.allowed) {
    return res.status(429).json({
      error: `Daily ${isAgent ? "agent" : "human"} quota exceeded.`,
      remaining: 0,
      upgradeUrl: "/pricing",
    });
  }

  try {
    const auditResult = await runFullAudit({
      url,
      forceRefresh,
      userId: user.id,
      includeCompetitors,
    });

    await quotaService.recordUsage(
      user.id,
      "audit",
      isAgent ? "agent" : "human",
    );

    res.json({
      success: true,
      scanId: auditResult.scanId,
      citeLedgerScore: auditResult.score,
      summary: generateAgentSummary(auditResult),
      topIssues: auditResult.topFindings.slice(0, 5),
      recommendedFixes: auditResult.prioritizedFixes,
      fullReportUrl: `https://aivis.biz/reports/${auditResult.scanId}`,
    });
  } catch (error) {
    res.status(500).json({ error: "Audit failed. Please try again." });
  }
});
```

## Backend Handlers: Analysis + PR Creation

```javascript
// /api/webmcp/analyze-findings
app.post("/api/webmcp/analyze-findings", requireAuth, async (req, res) => {
  const { scanId } = req.body;
  const analysis = await prioritizeFindings(scanId);
  res.json(analysis);
});

// /api/webmcp/create-pr
app.post("/api/webmcp/create-pr", requireAuth, async (req, res) => {
  const { scanId, repoOwner, repoName } = req.body;

  // Strict quota for PR creation
  if (await exceedsQuota(req.user.id, "pr_creation", 15, "month")) {
    return res.status(429).json({ error: "Monthly PR limit reached" });
  }

  const pr = await generateFixPR(scanId, repoOwner, repoName);
  await recordUsage(req.user.id, "pr_creation");

  res.json({ success: true, prUrl: pr.html_url });
});
```

## Agent-Friendly Response Design

Design output for deterministic parsing:

- include stable keys
- include short summary + structured arrays
- include scan identifier and report URL

```javascript
function generateAgentSummary(result) {
  return `
Score: ${result.score}/100 (${result.grade})
${result.topFindings.length} critical issues found.

Top recommendations:
${result.prioritizedFixes.map((f, i) => `${i + 1}. ${f.title} - ${f.impact}`).join("\n")}
  `;
}
```

## Agent-First Permissions + Human-Access Model

### Principle

Agents are first-class execution clients.
Humans retain full access to the same tool capabilities with explicit consent and transparent limits.

### Policy Shape

- Separate quota lanes:
  - agent quota per tier per action
  - human quota per tier per action
- Shared entitlement origin:
  - both lanes derived from one account tier
- Shared audit object:
  - both lanes resolve to same scan lifecycle and cite-ledger outputs

### Recommended Access Controls

- explicit consent prompt before browser-side execution
- authenticated user context required for all stateful operations
- agent detection via headers + behavior profile
- daily and monthly limits by action type
- global cost-spike breaker thresholds
- alerting at 70 percent utilization

### Why This Model Works

- protects against autonomous abuse bursts
- preserves UX for normal human usage
- keeps pricing and enforcement consistent
- keeps evidence lineage auditable

## Expanded AiVIS Cite Ledger Audit Use Cases With WebMCP

### 1) Multi-URL Batch Audit

- agent audits a target and 3 to 5 competitors in one workflow
- output includes comparative gaps and remediation order

### 2) Continuous Monitoring Agent

- scheduled checks detect score decay
- alert stream notifies on structural drift and citation drops

### 3) Fix Generation + PR Creation Chain

- runAivisAudit -> createGithubFixPR
- combines diagnosis and remediation in one automated loop

### 4) Competitor Intelligence Agent

- compares schema depth, extraction readiness, and trust signals
- returns opportunity map by highest expected citation gain

## Example Agent Workflow (End-To-End)

User prompt:

"Audit https://example.com, analyze the biggest issues, and create a GitHub PR with fixes if possible."

Execution chain:

1. runAivisAudit -> returns score and scan context (example: 42/100)
2. analyzeAuditFindings -> returns top issues in impact order
3. createGithubFixPR -> opens remediation PR from validated findings

Structured response pattern:

"I audited https://example.com (Score: 42/100). Top issues: Missing Organization schema and weak heading structure. I created a GitHub PR with recommended fixes: [link]."

## Benefits Of The Multi-Tool Chain

- Natural: agents can chain tools in one conversation
- Controlled: GitHub operations and heavy logic stay backend-side
- Safe: auth, quotas, and consent gates are enforced every step
- Extensible: add citation tests, competitor scans, and entity-resolution checks without changing agent UX

## User Experience Flow

1. User or agent triggers tool call
2. Browser prompts consent for agent execution
3. Request runs secure audit endpoint
4. Quota and policy checks execute before crawl
5. Results return in structured agent-readable format
6. UI displays output and agent-ready status indicator

## Agent-Ready Badge Snippet

```html
<div class="agent-ready-badge">
  <span class="agent-dot"></span>
  <span>Agent-Ready</span>
  <span class="agent-info">WebMCP + MCP supported</span>
</div>

<style>
  .agent-ready-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: rgba(34, 211, 238, 0.1);
    border: 1px solid rgba(34, 211, 238, 0.3);
    color: #22d3ee;
    font-size: 13px;
    padding: 4px 12px;
    border-radius: 9999px;
    font-weight: 500;
  }

  .agent-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    background: #22d3ee;
    border-radius: 50%;
    animation: pulse 2s infinite;
  }

  @keyframes pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.4;
    }
  }

  .agent-info {
    font-size: 11px;
    color: #67e8f9;
    opacity: 0.85;
  }
</style>
```

## Implementation Checklist

- register WebMCP tools with strict input schemas
- enforce auth, quota, and agent detection server-side
- implement MCP/API fallback for runtime reliability
- return stable agent-readable response objects
- preserve scanId and full report linkage for evidence traceability
- expose agent-ready UX signals with clear consent language

## CTA Blocks

### CTA 1: Start Integration

Implement external agent access with policy-safe controls and deterministic output contracts.

[Open Integration Checklist](https://aivis.biz/docs)

### CTA 2: Validate Live Flow

Run a real URL through the full stack and inspect cite-ledger outputs, top findings, and remediation chain.

[Run Audit](https://aivis.biz/analyze)

