/**
 * api/forge.ts — Entity graph extraction
 */
import { apiFetch } from './core.js';

export interface ForgeSourcePagePayload {
  id: string;
  title: string;
  content: string;
}

export interface ForgeEntityNode {
  id: string;
  name: string;
  type: 'entity' | 'metric' | 'topic';
  relevance: number;
  mentions: number;
  pageCount: number;
}

export interface ForgeRelation {
  source: string;
  target: string;
  type: 'co_occurrence';
  weight: number;
}

export interface ForgeGraphData {
  nodes: ForgeEntityNode[];
  links: ForgeRelation[];
}

export function extractForgeEntityGraph(pages: ForgeSourcePagePayload[]) {
  return apiFetch<{ success: boolean; data: ForgeGraphData }>('/api/simulate/entity-graph', {
    method: 'POST',
    body: JSON.stringify({ pages }),
  });
}
