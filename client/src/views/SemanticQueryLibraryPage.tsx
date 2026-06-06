import React from 'react';
import { Layers } from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame';
import SemanticQueryPanel from '../components/SemanticQueryPanel';
import { useAnalysisStore } from '../stores/analysisStore';

export default function SemanticQueryLibraryPage() {
  const latestUrl = useAnalysisStore((s) => s.latestResult?.url ?? '');

  return (
    <AppPageFrame
      icon={Layers}
      title="Semantic Query Library"
      subtitle="25 semantic search operators aligned to the 4-layer citation model (Presence · Persistence · Displacement · Decay). Fill in your brand and competitor, then copy or fire directly into the Answer Presence scanner."
    >
      <SemanticQueryPanel
        entity={latestUrl}
        showInputs
        showRunButton
        compact={false}
      />
    </AppPageFrame>
  );
}
