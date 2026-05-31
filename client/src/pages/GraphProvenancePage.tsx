import { useParams, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import GraphProvenanceView from '../components/GraphProvenanceView';

/**
 * Standalone page for the evidence-bound knowledge graph of a single audit.
 * Reachable from the scan result ("Evidence Graph") and by direct link.
 */
export default function GraphProvenancePage() {
  const { auditId } = useParams<{ auditId: string }>();

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8">
      <Link
        to="/app/reports"
        className="mb-5 inline-flex items-center gap-1.5 text-xs text-white/50 hover:text-white/80"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to reports
      </Link>
      <h1 className="mb-1 text-lg font-semibold text-white/90">Evidence Graph</h1>
      <p className="mb-6 text-sm text-white/50">
        Every entity and relationship extracted from this audit, each resolved to the
        immutable cite ledger row that grounds it.
      </p>
      {auditId ? (
        <GraphProvenanceView auditId={auditId} />
      ) : (
        <p className="text-sm text-white/50">No audit specified.</p>
      )}
    </div>
  );
}
