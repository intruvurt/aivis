/**
 * buildReplayData.ts
 *
 * Converts CognitionData (from buildCognitionData) into the CommitNode[] +
 * CommitDiff[] format that replayStore.loadCommits() accepts.
 *
 * This is the bridge between the cognition data model and the replay store.
 */

import type { CognitionData, CognitionCommit } from './types.js';
import type { CommitNode, CommitDiff } from '../../stores/replayStore.js';


function fallbackCommitNode(): CommitNode {
  return {
    hash: 'scan-init',
    parent: null,
    branch: 'system',
    seq: 0,
    message: 'Awaiting scan events',
    confidence: 0,
    agentId: 'system',
    timestamp: new Date().getTime(),
  };
}

export function buildReplayData(cog: CognitionData): {
  commitNodes: CommitNode[];
  diffs: Record<string, CommitDiff>;
} {
  const commitNodes: CommitNode[] = cog.commits.map((c, i) => ({
    hash: c.id,
    parent: i > 0 ? cog.commits[i - 1].id : null,
    branch: c.isBranch ? 'conflict' : c.agent,
    seq: c.stepIndex,
    message: c.label,
    confidence: c.confidence ?? 0.8,
    agentId: c.agent,
    // Spread commits over a synthetic wall-clock window so they feel organic
    timestamp: new Date().getTime() - (cog.commits.length - i) * 800,
  }));

  const diffs: Record<string, CommitDiff> = {};
  for (const c of cog.commits) {
    diffs[c.id] = {
      added: (c.evidence ?? [])
        .filter((l) => l.startsWith('+'))
        .map((l) => l.replace(/^\+\s*/, '')),
      removed: (c.changes ?? [])
        .filter((l) => l.startsWith('-'))
        .map((l) => l.replace(/^-\s*/, '')),
      modified: (c.changes ?? [])
        .filter((l) => l.startsWith('!'))
        .map((l) => l.replace(/^!\s*/, '')),
      affectedNodeIds: c.relatedNodeIds ?? [],
    };
  }

  return {
    commitNodes: commitNodes.length > 0 ? commitNodes : [fallbackCommitNode()],
    diffs,
  };
}

/**
 * Build placeholder CommitNode[] for the scanning phase from the
 * scanning-phase CognitionCommit[] produced by buildScanningCommits().
 */
export function buildScanReplayNodes(
  commits: CognitionCommit[],
): CommitNode[] {
  const nodes = commits.map((c, i) => ({
    hash: c.id,
    parent: i > 0 ? commits[i - 1].id : null,
    branch: c.agent,
    seq: c.stepIndex,
    message: c.label,
    confidence: 0.5,
    agentId: c.agent,
  }));

  return nodes.length > 0 ? nodes : [fallbackCommitNode()];
}
