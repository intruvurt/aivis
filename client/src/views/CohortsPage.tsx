import React, { useEffect, useState } from 'react';
import apiFetch from '../utils/api.js';
import toast from 'react-hot-toast';

export default function CohortsPage() {
  const [cohorts, setCohorts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const run = async () => {
      setLoading(true);
      try {
        const res = await apiFetch('/api/benchmarks/cohorts');
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Failed to load cohorts');
        if (mounted) setCohorts(json.cohorts || []);
      } catch (err: any) {
        if (mounted) setError(err?.message || 'Failed to load cohorts');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void run();
    return () => {
      mounted = false;
    };
  }, []);

  const refresh = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/benchmarks/cohorts');
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || 'Failed to load cohorts');
      setCohorts(j.cohorts || []);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load cohorts');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this cohort?')) return;
    try {
      const res = await apiFetch(`/api/benchmarks/cohorts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || 'Delete failed');
      toast.success('Cohort deleted');
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || 'Delete failed');
    }
  };

  return (
    <div className="cohorts-page">
      <h1 className="text-xl font-bold">Saved Cohorts</h1>
      {loading && <p>Loading…</p>}
      {error && <p className="text-red-500">{error}</p>}
      {!loading && !error && (
        <ul className="space-y-3 mt-4">
          {cohorts.length === 0 && <li>No cohorts saved yet.</li>}
          {cohorts.map((c) => (
            <li key={c.id} className="p-3 border rounded">
              <div className="flex justify-between items-center">
                <div>
                  <div className="font-semibold">{c.name}</div>
                  <div className="text-xs text-slate-500">{c.description}</div>
                </div>
                <div className="flex gap-2">
                  <a
                    className="text-sm text-teal-600"
                    href={`/api/benchmarks/export?cohortId=${encodeURIComponent(c.id)}`}
                  >
                    Export CSV
                  </a>
                  <button className="text-sm text-red-600" onClick={() => handleDelete(c.id)}>
                    Delete
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
