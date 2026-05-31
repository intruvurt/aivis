import type { CanonicalTier } from '../../../shared/types.js';

export type AgentBlueprintKey = 'competitor-monitor' | 'citation-guardian' | 'brand-sentinel';

export type AgentWorkerType =
  | 'competitor-autopilot'
  | 'citation-revalidation'
  | 'scheduled-deep-audit';

export type AgentFrequency = '6h' | 'daily' | 'weekly';

export interface AgentBlueprint {
  key: AgentBlueprintKey;
  name: string;
  description: string;
  workerType: AgentWorkerType;
  minimumTier: CanonicalTier;
  defaultConfig: {
    frequency: AgentFrequency;
    maxTargets: number;
  };
  systemPrompt: string;
  evidenceContract: string;
}

export const agentBlueprints: Record<AgentBlueprintKey, AgentBlueprint> = {
  'competitor-monitor': {
    key: 'competitor-monitor',
    name: 'Competitor Monitor',
    description: 'Tracks competitive citation displacement by scheduling evidence-producing rescans for target and competitor URLs.',
    workerType: 'competitor-autopilot',
    minimumTier: 'alignment',
    defaultConfig: { frequency: 'daily', maxTargets: 5 },
    systemPrompt:
      'Agent Runtime role: compare target and competitor citation evidence only after scans commit ledger rows. Never create visibility claims outside citation_ledger or derived registry state.',
    evidenceContract:
      'Outputs must reference scheduled audit IDs, scan IDs, or citation_ledger.evidence_hash values before surfacing displacement insights.',
  },
  'citation-guardian': {
    key: 'citation-guardian',
    name: 'Citation Guardian',
    description: 'Revalidates priority prompt patterns and flags citation loss as an evidence gap instead of a fabricated score.',
    workerType: 'citation-revalidation',
    minimumTier: 'signal',
    defaultConfig: { frequency: '6h', maxTargets: 10 },
    systemPrompt:
      'Agent Runtime role: monitor citation presence across configured prompts. Treat uncited claims as gaps and link any alert to stored citation tests or ledger evidence hashes.',
    evidenceContract:
      'Outputs must remain tied to citation tests, scan IDs, and citation_ledger.evidence_hash values; uncited outcomes are labeled as gaps.',
  },
  'brand-sentinel': {
    key: 'brand-sentinel',
    name: 'Brand Sentinel',
    description: 'Runs scheduled brand integrity checks through the scan lifecycle and records traceability before summarizing drift.',
    workerType: 'scheduled-deep-audit',
    minimumTier: 'alignment',
    defaultConfig: { frequency: 'weekly', maxTargets: 25 },
    systemPrompt:
      'Agent Runtime role: schedule deterministic deep audits for configured brand URLs. Summaries are projections of committed ledger and registry data only.',
    evidenceContract:
      'Outputs must use scan lifecycle events, audit IDs, scan IDs, registry aggregates, or citation_ledger.evidence_hash values as traceability anchors.',
  },
};

export function isAgentBlueprintKey(value: string): value is AgentBlueprintKey {
  return Object.prototype.hasOwnProperty.call(agentBlueprints, value);
}

export function listAgentBlueprints(): AgentBlueprint[] {
  return Object.values(agentBlueprints);
}
