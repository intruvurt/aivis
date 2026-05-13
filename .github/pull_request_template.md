## Summary

- Actor impacted: PLATFORM OWNER | WORKSPACE MEMBER | AGENT RUNTIME
- Change type: feature | fix | refactor | docs | infra
- Scope: discovery | sampling | analysis | telemetry | ui

## Telemetry Contract Checklist (Audit v1.0.0)

- [ ] Payload emits `audit_telemetry_contract_version: "1.0.0"`
- [ ] Payload includes `discovery`, `sampling`, and `analysis` objects
- [ ] `discovery.urls_discovered` is emitted and is not inferred from sampled count
- [ ] `sampling.audit_sampling_cap` is emitted separately from discovered count
- [ ] `sampling.selected_target_count` is emitted and represents sampled pages only
- [ ] `analysis.pages_fully_audited` is emitted and represents deep audit completions
- [ ] API/UI language does not imply sampled count == domain size
- [ ] Contract example validated against JSON Schema:
  - [ ] `docs/runtime/schemas/audit-telemetry.example.json`
  - [ ] `docs/runtime/schemas/audit-telemetry-1.0.0.schema.json`

## Validation Commands

```bash
# JSON parse sanity check
node -e "JSON.parse(require('fs').readFileSync('docs/runtime/schemas/audit-telemetry-1.0.0.schema.json','utf8')); JSON.parse(require('fs').readFileSync('docs/runtime/schemas/audit-telemetry.example.json','utf8')); console.log('json ok')"

# Optional (if ajv-cli is available in CI):
# npx.cmd ajv-cli validate -s docs/runtime/schemas/audit-telemetry-1.0.0.schema.json -d docs/runtime/schemas/audit-telemetry.example.json --spec=draft2020
```

## Evidence

- [ ] Attach sample runtime payload showing discovered vs sampled vs audited counts
- [ ] Link artifact snapshot or test output
