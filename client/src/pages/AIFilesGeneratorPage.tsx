import { useRef, useState } from 'react';
import { generateAIFiles, getAIFilesGenerationJob } from '../api.js';

export default function AIFilesGeneratorPage() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<Record<string, string> | null>(null);
  const [progress, setProgress] = useState('');
  const pollRef = useRef<number | null>(null);

  const clearPoll = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const onGenerate = async () => {
    if (!url.trim()) return;
    clearPoll();
    setLoading(true);
    setError('');
    setProgress('Starting...');
    setFiles(null);
    try {
      const data = await generateAIFiles({ url: url.trim() });
      if (!data?.success || !data?.jobId) throw new Error('Failed to start generation job');

      pollRef.current = window.setInterval(async () => {
        try {
          const jobData = await getAIFilesGenerationJob(data.jobId);
          const job = jobData?.job;
          if (!job) throw new Error('Job response missing');

          setProgress(job.message || `Progress ${job.progress}%`);

          if (job.status === 'completed') {
            setFiles(job.files || null);
            setLoading(false);
            clearPoll();
          } else if (job.status === 'error') {
            setError(job.message || 'Generation failed');
            setLoading(false);
            clearPoll();
          }
        } catch (jobErr: any) {
          setError(String(jobErr?.message || 'Failed to poll generation status'));
          setLoading(false);
          clearPoll();
        }
      }, 800);
    } catch (err: any) {
      setError(String(err?.message || 'Failed to generate files'));
      setLoading(false);
    }
  };

  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <header className="rounded-3xl border border-white/12 bg-[linear-gradient(135deg,rgba(34,255,110,0.1),rgba(95,145,255,0.1))] p-6 sm:p-8">
        <h1 className="text-2xl font-black text-white sm:text-3xl">AI Files Generator</h1>
        <p className="mt-3 text-sm text-white/75">
          Generate robots.txt, llms.txt, llms-full.txt, content-signals.txt, and AGENTS.md from a
          public URL.
        </p>
      </header>

      <div className="mt-6 rounded-2xl border border-white/12 bg-[#0b0f12] p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="url"
            placeholder="https://example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="w-full rounded-xl border border-white/15 bg-[#0f1418] px-4 py-3 text-white outline-none ring-0 placeholder:text-white/40 focus:border-[#22ff6e]/60"
          />
          <button
            type="button"
            onClick={onGenerate}
            disabled={loading}
            className="rounded-xl bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black transition hover:bg-[#55ff90] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? 'Generating…' : 'Generate Files'}
          </button>
        </div>
        {loading && progress ? <p className="mt-3 text-sm text-[#22ff6e]">{progress}</p> : null}
        {error ? <p className="mt-3 text-sm text-red-400">{error}</p> : null}
      </div>

      {files ? (
        <div className="mt-8 space-y-6">
          {Object.entries(files).map(([name, content]) => (
            <article
              key={name}
              className="overflow-hidden rounded-2xl border border-white/12 bg-[#0b0f12]"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <h2 className="text-sm font-semibold text-white">/{name}</h2>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(content)}
                  className="text-xs font-semibold text-[#22ff6e]"
                >
                  Copy
                </button>
              </div>
              <pre className="max-h-[420px] overflow-auto bg-[#080b0d] p-4 text-xs text-white/90">
                {content}
              </pre>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
