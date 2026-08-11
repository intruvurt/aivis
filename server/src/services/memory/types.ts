/**
 * Agent memory architecture types.
 *
 * Separates active operational memory (0-72h, high relevance) from historical
 * knowledge storage (compressed archives), with a memory graph for
 * concept-attached associations and an append-only event trail for
 * consolidation/conflict auditing.
 */

export type MemoryType =
  | 'active'
  | 'decision'
  | 'bug'
  | 'task'
  | 'architecture'
  | 'preference';

export type MemoryStatus = 'active' | 'superseded' | 'archived';

export interface MemoryFact {
  text: string;
  confidence?: number;
  source?: string;
}

export interface ActiveMemory {
  id: string;
  workspaceId?: string | null;
  userId?: string | null;
  scope: string;
  memoryType: MemoryType;
  priority: number; // 0..1
  facts: MemoryFact[];
  entities: string[];
  fileRefs: string[];
  commitRef?: string | null;
  confidence: number; // 0..1
  status: MemoryStatus;
  supersedes?: string | null;
  supersededBy?: string | null;
  importance: number;
  recency: number;
  projectRelevance: number;
  reuseProbability: number;
  risk: number;
  valueScore: number; // combined relevance score
  expiresAt: string;
  lastAccessedAt?: string | null;
  accessCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveMemoryInput {
  scope?: string;
  memoryType?: MemoryType;
  priority?: number;
  facts: MemoryFact[];
  entities?: string[];
  fileRefs?: string[];
  commitRef?: string | null;
  confidence?: number;
  importance?: number;
  projectRelevance?: number;
  reuseProbability?: number;
  risk?: number;
  expiresInHours?: number;
}

export interface MemoryArchive {
  id: string;
  workspaceId?: string | null;
  userId?: string | null;
  scope: string;
  summary: string;
  entities: string[];
  references: string[];
  fileRefs: string[];
  recoverable: boolean;
  sourceMemoryIds: string[];
  embedding?: number[] | null;
  tokenEstimate: number;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryGraphNode {
  id: string;
  workspaceId?: string | null;
  label: string;
  kind: 'concept' | 'entity' | 'file' | 'incident';
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface MemoryGraphEdge {
  id: string;
  workspaceId?: string | null;
  fromNode: string;
  toNode: string;
  relation: string;
  weight: number;
  createdAt: string;
}

export interface MemoryEvent {
  id: string;
  workspaceId?: string | null;
  eventType:
    | 'created'
    | 'consolidated'
    | 'archived'
    | 'superseded'
    | 'merged'
    | 'retrieved';
  memoryId?: string | null;
  archiveId?: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

/** Relevance scoring dimensions (decay-aware). */
export interface RelevanceScore {
  importance: number;
  recency: number;
  projectRelevance: number;
  reuseProbability: number;
  risk: number;
  combined: number;
}

/** Duplicate-detection result (multi-factor, not text-similarity alone). */
export interface DuplicateMatch {
  memoryId: string;
  similarity: number; // 0..1
  relationship: string; // e.g. 'same_incident', 'same_entity', 'supersedes'
  signals: string[]; // which signals fired
}

export interface RetrievalQuery {
  task: string;
  scope?: string;
  entities?: string[];
  fileRefs?: string[];
  limit?: number;
  includeArchives?: boolean;
}

export interface RetrievalResult {
  active: ActiveMemory[];
  archives: MemoryArchive[];
  graphContext: string[]; // related concept labels
}

export interface ConsolidationResult {
  archived: MemoryArchive[];
  merged: number;
  superseded: number;
  expired: number;
}