# Chrome DevTools MCP Setup for AiVIS Cite Ledger (May 2026)

This guide defines a reproducible setup for `chrome-devtools-mcp` in AiVIS Cite Ledger workflows.

## Intent

- **Gap:** Browser-native evidence collection is inconsistent when agent runtime tools cannot inspect live DOM and network behavior.
- **Evidence:** Chrome DevTools MCP exposes deterministic browser actions through MCP + CDP (`navigate`, script evaluation, network inspection, screenshots, tracing).
- **Fix:** Configure `chrome-devtools-mcp` as a standard MCP server and bind it to AiVIS Cite Ledger scan and ledger verification workflows.

## Scope and actor boundaries

- **Platform owner:** installs and governs MCP server configuration standards.
- **Workspace member:** consumes resulting scan evidence inside AiVIS Cite Ledger outputs.
- **Agent runtime:** executes browser probes, captures artifacts, and passes structured signals into evidence flows.

## Requirements

- Node.js `v20.19.0+`.
- Google Chrome stable or newer (Chrome for Testing preferred in CI).
- `npm`/`npx` available on host runtime.

## Baseline MCP configuration

Use this MCP server entry in local agent configuration:

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": ["-y", "chrome-devtools-mcp@latest"]
    }
  }
}
```

### Slim/headless execution profile

Recommended for CI and high-throughput runtime workers:

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": ["-y", "chrome-devtools-mcp@latest", "--slim", "--headless"]
    }
  }
}
```

## Attach to an existing Chrome instance

Start Chrome with remote debugging:

```bash
chrome --remote-debugging-port=9222
```

Then start MCP with browser URL binding:

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": [
        "-y",
        "chrome-devtools-mcp@latest",
        "--browser-url=http://127.0.0.1:9222"
      ]
    }
  }
}
```

## AiVIS Cite Ledger evidence workflow mapping

Map MCP operations into the canonical evidence pipeline:

1. **Input validation layer:** sanitize target URL before browser navigation.
2. **Execution layer:** run MCP actions (`navigate_page`, `evaluate_script`, network logs, screenshots, traces).
3. **Citation resolution gate:** separate citation-backed findings from uncited findings.
4. **Ledger commit:** persist browser-derived citation artifacts with `scan_id` traceability.
5. **Registry derivation:** compute aggregates from committed rows only.

## Recommended MCP operations for CITE LEDGER

- `navigate_page`: load audited URL and prompt-rendered sources.
- `take_screenshot`: capture reproducible evidence snapshots.
- `evaluate_script`: test extractability, schema visibility, and rendered entity markup.
- `list_network_requests`: verify fetch paths and citation-source retrieval.
- `performance_start_trace` + insight analysis: identify execution friction affecting crawl/render reliability.

## Verification checklist

- MCP server starts without argument errors.
- Browser session opens and responds to navigation commands.
- Screenshot capture succeeds and artifacts are stored.
- Script evaluation returns stable data across repeat runs.
- Network request listing includes expected citation-source requests.

## Notes

- Keep MCP configuration under platform-owner control to avoid drift.
- Keep scan outputs evidence-bound; browser findings should be linked to `scan_id` and ledger records before visibility claims are surfaced.

