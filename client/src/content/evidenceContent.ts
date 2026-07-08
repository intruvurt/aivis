import type { SurfaceVisibility } from './surfaces.js';

export interface EvidenceSource {
  id: string;
  label: string;
  url?: string;
  sourceType: 'internal' | 'external' | 'scan' | 'ledger' | 'benchmark' | 'manual';
  confidence?: number;
  lastVerifiedAt?: string;
}

export interface ContentBlock {
  id: string;
  title: string;
  body: string;
  intendedAudience: 'workspace_member' | 'operator' | 'admin' | 'developer';
  visibility: SurfaceVisibility;
  evidenceIds?: string[];
  cta?: {
    label: string;
    href: string;
  };
}

export interface PublicContentBlock extends ContentBlock {
  visibility: 'public';
  intendedAudience: 'workspace_member';
}

export const selectContentForSurface = (
  blocks: ContentBlock[],
  visibility: SurfaceVisibility
): ContentBlock[] => blocks.filter((block) => block.visibility === visibility);
