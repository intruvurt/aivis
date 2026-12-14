/**
 * ADVANCED FEATURES - Replay, Diff Mode, Entity Gravity, GitHub Integration
 *
 * Production-grade forensic tools for audit visualization and remediation.
 */

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useCiteLedgerStore } from '../store/citeLedgerStore.js';
import {
  getGitHubAppStatus,
  listGitHubAppRepos,
  listGitHubAppBranches,
  createGitHubAppPR,
  type GitHubAppStatus,
  type GitHubAppRepo,
  type GitHubAppBranch,
} from '../api.js';
import '../styles/AdvancedFeatures.css';

/**
 * REPLAY - Time slider to watch visibility evolve
 *
 * Seek through the timeline and see state rebuild.
 */
export const Replay: React.FC = () => {
  const timeline = useCiteLedgerStore((s) => s.timeline);
  const currentIndex = useCiteLedgerStore((s) => s.currentTimelineIndex);
  const seekTimeline = useCiteLedgerStore((s) => s.seekTimeline);
  const [playing, setPlaying] = useState(false);

  const handleSeek = (index: number) => {
    seekTimeline(Math.max(0, Math.min(index, timeline.length - 1)));
  };

  if (timeline.length === 0) {
    return (
      <div className="replay replay--empty">
        <p>No timeline data yet. Events will appear as audit runs.</p>
      </div>
    );
  }

  return (
    <div className="replay">
      <div className="replay__header">
        <h3>Timeline Replay</h3>
        <button
          className={`replay__btn ${playing ? 'replay__btn--pause' : 'replay__btn--play'}`}
          onClick={() => setPlaying(!playing)}
          title={playing ? 'Pause' : 'Play'}
        >
          {playing ? '⏸' : '▶'}
        </button>
      </div>

      <div className="replay__slider-container">
        <input
          type="range"
          min="0"
          max={timeline.length - 1}
          value={currentIndex}
          onChange={(e) => handleSeek(parseInt(e.target.value))}
          className="replay__slider"
        />
      </div>

      <div className="replay__info">
        <span className="replay__position">
          Event {currentIndex + 1} of {timeline.length}
        </span>
        <span className="replay__event-type">{timeline[currentIndex]?.event}</span>
      </div>
    </div>
  );
};

/**
 * DIFF MODE - Before/after cite delta visualization
 *
 * See which cites changed between snapshots.
 */
export const DiffMode: React.FC = () => {
  const cites = useCiteLedgerStore((s) => Object.values(s.cites));
  const [baselineIdx, setBaselineIdx] = useState(0);
  const [comparisonIdx, setComparisonIdx] = useState(Math.min(1, Math.max(0, cites.length - 1)));
  const baselineSelectId = 'diffmode-baseline-select';
  const comparisonSelectId = 'diffmode-comparison-select';

  if (cites.length < 2) {
    return (
      <div className="diff-mode diff-mode--empty">
        <p>Need at least 2 cites to compare.</p>
      </div>
    );
  }

  const baseline = cites[baselineIdx];
  const comparison = cites[comparisonIdx];

  const added = comparison && !baseline ? [comparison] : [];
  const removed = baseline && !comparison ? [baseline] : [];
  const changed =
    baseline && comparison && baseline.id !== comparison.id
      ? [{ from: baseline, to: comparison }]
      : [];

  return (
    <div className="diff-mode">
      <div className="diff-mode__header">
        <h3>Diff Mode</h3>
      </div>

      <div className="diff-mode__controls">
        <div className="diff-mode__selector">
          <label htmlFor={baselineSelectId}>Baseline</label>
          <select
            id={baselineSelectId}
            value={baselineIdx}
            onChange={(e) => setBaselineIdx(parseInt(e.target.value, 10))}
          >
            {cites.map((_, idx) => (
              <option key={idx} value={idx}>
                Cite {idx + 1}
              </option>
            ))}
          </select>
        </div>

        <div className="diff-mode__arrow">→</div>

        <div className="diff-mode__selector">
          <label htmlFor={comparisonSelectId}>Compare</label>
          <select
            id={comparisonSelectId}
            value={comparisonIdx}
            onChange={(e) => setComparisonIdx(parseInt(e.target.value, 10))}
          >
            {cites.map((_, idx) => (
              <option key={idx} value={idx}>
                Cite {idx + 1}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="diff-mode__results">
        {added.length > 0 && (
          <div className="diff-mode__section diff-mode__section--added">
            <h4>Added</h4>
            {added.map((cite) => (
              <div key={cite.id} className="diff-mode__item">
                <span className="diff-mode__badge diff-mode__badge--added">+</span>
                {cite.extracted_signal}
              </div>
            ))}
          </div>
        )}

        {removed.length > 0 && (
          <div className="diff-mode__section diff-mode__section--removed">
            <h4>Removed</h4>
            {removed.map((cite) => (
              <div key={cite.id} className="diff-mode__item">
                <span className="diff-mode__badge diff-mode__badge--removed">−</span>
                {cite.extracted_signal}
              </div>
            ))}
          </div>
        )}

        {added.length === 0 && removed.length === 0 && (
          <div className="diff-mode__empty-result">No differences</div>
        )}
      </div>
    </div>
  );
};

/**
 * ENTITY GRAVITY MAP - Which entities dominate citation weight?
 *
 * Visualize entity influence across cites.
 */
export const EntityGravityMap: React.FC = () => {
  const cites = useCiteLedgerStore((s) => Object.values(s.cites));

  const entityWeights = useMemo(() => {
    const weights: Record<string, number> = {};

    cites.forEach((cite) => {
      // Extract entity references from raw evidence
      // This is a simplified extraction; real implementation would use NLP
      const entities = extractEntities(cite.raw_evidence);
      entities.forEach((entity) => {
        weights[entity] = (weights[entity] || 0) + (cite.confidence_score ?? 0);
      });
    });

    return Object.entries(weights)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 20); // Top 20
  }, [cites]);

  if (entityWeights.length === 0) {
    return (
      <div className="entity-gravity entity-gravity--empty">
        <p>No entities detected.</p>
      </div>
    );
  }

  const maxWeight = Math.max(...entityWeights.map(([, w]) => w));

  return (
    <div className="entity-gravity">
      <div className="entity-gravity__header">
        <h3>Entity Gravity</h3>
        <span className="entity-gravity__subtitle">Top entities by citation weight</span>
      </div>

      <div className="entity-gravity__map">
        {entityWeights.map(([entity, weight], idx) => (
          <div key={entity} className="entity-gravity__item">
            <div className="entity-gravity__rank">{idx + 1}</div>
            <div className="entity-gravity__name">{entity}</div>
            <div
              className="entity-gravity__bar"
              style={{ width: `${(weight / maxWeight) * 100}%` }}
            >
              <span className="entity-gravity__weight">{Math.round(weight * 100) / 100}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * GITHUB PR INTEGRATION - Apply fix → PR with cite references
 *
 * Bidirectional sync: fix justification in commit message.
 */
const DEFAULT_INSTALL_URL = 'https://github.com/apps/aivis-auto-score-fix-pr/installations/new';

export const GitHubIntegration: React.FC<{
  fixId: string;
  onApply?: (prUrl: string) => void;
}> = ({ fixId, onApply }) => {
  const fix = useCiteLedgerStore((s) => s.fixes.find((f) => f.id === fixId));
  const cites = useCiteLedgerStore((s) => s.cites);
  const setFixPrUrl = useCiteLedgerStore((s) => s.setFixPrUrl);

  // Installation status
  const [appStatus, setAppStatus] = useState<GitHubAppStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [statusError, setStatusError] = useState('');

  // Repo + branch selection
  const [repos, setRepos] = useState<GitHubAppRepo[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [selectedRepo, setSelectedRepo] = useState<GitHubAppRepo | null>(null);
  const [branches, setBranches] = useState<GitHubAppBranch[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState('');

  // PR creation
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const loadRepos = useCallback(async () => {
    setLoadingRepos(true);
    setStatusError('');
    try {
      const { repos: list } = await listGitHubAppRepos();
      setRepos(list || []);
    } catch (err) {
      console.error('[GitHubIntegration] Failed to load repos:', err);
      setStatusError('Could not load repositories. Check your GitHub App installation.');
    } finally {
      setLoadingRepos(false);
    }
  }, []);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError('');
    try {
      const status = await getGitHubAppStatus();
      setAppStatus(status);
      if (status.configured && status.installed) {
        await loadRepos();
      }
    } catch (err) {
      console.error('[GitHubIntegration] Status check failed:', err);
      setStatusError('Could not reach the GitHub integration service.');
      setAppStatus(null);
    } finally {
      setLoadingStatus(false);
    }
  }, [loadRepos]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const selectRepo = useCallback(async (repo: GitHubAppRepo) => {
    setSelectedRepo(repo);
    setSelectedBranch(repo.default_branch);
    setBranches([]);
    setCreateError('');
    setLoadingBranches(true);
    try {
      const { branches: list } = await listGitHubAppBranches(repo.owner, repo.name);
      setBranches(list || []);
    } catch (err) {
      console.error('[GitHubIntegration] Failed to load branches:', err);
      // Non-fatal: fall back to the repo default branch.
      setBranches([{ name: repo.default_branch, protected: false }]);
    } finally {
      setLoadingBranches(false);
    }
  }, []);

  if (!fix) return null;

  // The Contents API commits the FULL file content, not a unified diff, so we
  // prefer the resolved patchContent and fall back to patch.
  const fileContent = fix.patchContent ?? fix.patch;
  const canSubmit =
    !!selectedRepo && !!selectedBranch && !!fix.targetPath && !!fileContent && !creating;

  const buildCommitBody = () => {
    const citeRefs = fix.citeRefs
      .map((h) => cites[h])
      .filter(Boolean)
      .map((c) => `- ${c.source_type}: ${c.extracted_signal}`)
      .join('\n');

    return `Fix AI Visibility: ${fix.targetPath}

## Evidence Chain
${citeRefs}

## Why This Matters
This fix directly addresses visibility issues backed by multiple cite entries in the CITE LEDGER.
Each piece of evidence above is immutable and traceable.

Generated by AiVIS Cite Ledger
Cite Count: ${fix.citeRefs.length}`;
  };

  const handleCreatePR = async () => {
    if (!selectedRepo || !selectedBranch) return;
    if (!fix.targetPath || !fileContent) {
      setCreateError('This fix has no target path or patch content to commit.');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const { pr_url } = await createGitHubAppPR({
        owner: selectedRepo.owner,
        repo: selectedRepo.name,
        baseBranch: selectedBranch,
        title: `Fix AI Visibility: ${fix.targetPath}`,
        body: buildCommitBody(),
        files: [
          {
            path: fix.targetPath,
            content: fileContent,
            operation: 'update',
            justification: `AiVIS visibility fix backed by ${fix.citeRefs.length} cite(s)`,
          },
        ],
      });
      setFixPrUrl(fix.id, pr_url);
      onApply?.(pr_url);
    } catch (err) {
      console.error('[GitHubIntegration] Create PR error:', err);
      setCreateError(
        (err instanceof Error && err.message) || 'Failed to create pull request. Try again.'
      );
    } finally {
      setCreating(false);
    }
  };

  const installUrl = appStatus?.app?.installUrl || DEFAULT_INSTALL_URL;

  return (
    <div className="github-integration">
      <div className="github-integration__header">
        <h4>Create GitHub PR</h4>
        <span className="github-integration__cites">{fix.citeRefs.length} cites</span>
      </div>

      {/* Already created — show PR link */}
      {fix.prUrl ? (
        <div className="github-integration__applied">
          <span>✓ PR Created</span>
          <a href={fix.prUrl} target="_blank" rel="noopener noreferrer">
            View PR
          </a>
        </div>
      ) : loadingStatus ? (
        <div className="github-integration__loading">Checking GitHub connection…</div>
      ) : statusError ? (
        <div className="github-integration__notice github-integration__notice--error">
          <p>{statusError}</p>
          <button className="github-integration__btn" onClick={() => void loadStatus()}>
            Retry
          </button>
        </div>
      ) : appStatus && !appStatus.configured ? (
        <div className="github-integration__notice">
          <p>The GitHub App is not configured on this server. Contact your administrator.</p>
        </div>
      ) : appStatus && !appStatus.installed ? (
        /* No installation — clear install CTA */
        <div className="github-integration__notice">
          <p>
            Install the AiVIS Auto Score Fix GitHub App to open pull requests against your repos.
            Fine-grained, per-repo permissions only.
          </p>
          <div className="github-integration__actions">
            <a
              className="github-integration__btn github-integration__btn--primary"
              href={installUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Install GitHub App ↗
            </a>
            <button className="github-integration__btn" onClick={() => void loadStatus()}>
              I installed it — refresh
            </button>
          </div>
        </div>
      ) : (
        /* Installed — repo + branch picker + create */
        <div className="github-integration__picker">
          {appStatus?.installation?.account_login && (
            <div className="github-integration__account">
              Connected as <strong>{appStatus.installation.account_login}</strong>
            </div>
          )}

          {loadingRepos ? (
            <div className="github-integration__loading">Loading repositories…</div>
          ) : repos.length === 0 ? (
            <p className="github-integration__hint">
              No repositories accessible. Adjust the app installation on GitHub, then refresh.
              <button className="github-integration__link" onClick={() => void loadRepos()}>
                Refresh
              </button>
            </p>
          ) : (
            <>
              <label className="github-integration__field">
                <span>Repository</span>
                <select
                  value={selectedRepo?.full_name || ''}
                  onChange={(e) => {
                    const repo = repos.find((r) => r.full_name === e.target.value);
                    if (repo) void selectRepo(repo);
                  }}
                >
                  <option value="" disabled>
                    Select a repository…
                  </option>
                  {repos.map((r) => (
                    <option key={r.full_name} value={r.full_name}>
                      {r.full_name}
                      {r.private ? ' (private)' : ''}
                    </option>
                  ))}
                </select>
              </label>

              {selectedRepo && (
                <label className="github-integration__field">
                  <span>Base branch</span>
                  {loadingBranches ? (
                    <div className="github-integration__loading">Loading branches…</div>
                  ) : (
                    <select
                      value={selectedBranch}
                      onChange={(e) => setSelectedBranch(e.target.value)}
                    >
                      {branches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                          {b.protected ? ' 🔒' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              )}
            </>
          )}

          {!fileContent && (
            <p className="github-integration__hint">
              This fix has no committable patch content yet.
            </p>
          )}

          <div className="github-integration__actions">
            <button
              className="github-integration__btn github-integration__btn--primary"
              onClick={handleCreatePR}
              disabled={!canSubmit}
            >
              {creating ? 'Creating PR…' : 'Create PR with Evidence'}
            </button>
          </div>

          {createError && <span className="github-integration__error">{createError}</span>}
        </div>
      )}
    </div>
  );
};

/**
 * Stopwords that frequently appear capitalised at the start of a sentence or as
 * generic connectors, and must NOT be treated as entities.
 */
const ENTITY_STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'this',
  'that',
  'these',
  'those',
  'it',
  'its',
  'their',
  'our',
  'your',
  'his',
  'her',
  'and',
  'or',
  'but',
  'for',
  'nor',
  'so',
  'yet',
  'as',
  'at',
  'by',
  'in',
  'of',
  'on',
  'to',
  'up',
  'off',
  'out',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'has',
  'have',
  'had',
  'do',
  'does',
  'did',
  'will',
  'would',
  'can',
  'could',
  'should',
  'if',
  'then',
  'than',
  'when',
  'while',
  'where',
  'what',
  'who',
  'why',
  'how',
  'which',
  'here',
  'there',
  'also',
  'not',
  'no',
  'yes',
  'we',
  'you',
  'they',
  'according',
  'based',
  'however',
  'therefore',
  'meanwhile',
  'overall',
  'generally',
  'typically',
  'note',
  'source',
  'results',
  'result',
]);

/**
 * Heuristic named-entity extraction for citation evidence text.
 *
 * Dependency-free and precision-oriented for the short snippets the Cite Ledger
 * stores. It captures the three entity shapes that actually occur in evidence —
 * Title-Case proper-noun runs ("Search Engine Land"), mixed-case brand tokens
 * ("AiVIS", "OpenAI", "GraphQL"), and acronyms ("AI", "SEO", "API", "B2B") — then
 * strips leading/standalone stopwords and generic single Title-Case words that
 * are not entities. Deduplicates case-insensitively, keeping the first casing.
 *
 * This is a lexical extractor, not a statistical NER model; it trades recall for
 * precision so the gravity map is dominated by real named entities rather than
 * sentence-initial noise.
 */
function extractEntities(text: string): string[] {
  if (!text || typeof text !== 'string') return [];

  // Title-Case runs (joined by space, hyphen or ampersand) and all-caps acronyms.
  const candidateRe = /\b(?:[A-Z][a-zA-Z0-9]*(?:[ &-][A-Z][a-zA-Z0-9]+)*|[A-Z]{2,}[0-9]*)\b/g;
  const seen = new Map<string, string>(); // lowercased key → preferred display form

  let match: RegExpExecArray | null;
  while ((match = candidateRe.exec(text)) !== null) {
    const candidate = match[0];
    // Sentence-initial = at text start or right after sentence-ending punctuation.
    // Capitalisation there is ambiguous (ordinary sentence case); mid-sentence
    // capitalisation is a strong proper-noun signal.
    const preceding = text.slice(0, match.index).replace(/\s+$/, '');
    const sentenceInitial = preceding === '' || /[.!?]$/.test(preceding);

    const tokens = candidate
      .trim()
      .split(/[\s&-]+/)
      .filter(Boolean);

    // Drop leading/trailing stopwords ("The New York Times" → "New York Times").
    const meaningful = tokens.filter((t) => !ENTITY_STOPWORDS.has(t.toLowerCase()));
    if (meaningful.length === 0) continue;

    // A single surviving token is kept when it's an acronym ("SEO"), a mixed-case
    // brand token with internal capitals ("AiVIS", "PostgreSQL"), OR a plain
    // Title-Case word capitalised MID-sentence ("…dominated by Semrush and Ahrefs").
    // Plain Title-Case words at sentence start are dropped as ambiguous sentence case.
    if (meaningful.length === 1) {
      const tok = meaningful[0];
      const isAcronym = /^[A-Z0-9]{2,}$/.test(tok);
      const isMixedBrand = /[a-z]/.test(tok) && /[A-Z]/.test(tok.slice(1));
      if (!isAcronym && !isMixedBrand && sentenceInitial) continue;
    }

    // Cap span length so a long Title-Case heading doesn't become one "entity".
    const display = meaningful.slice(0, 5).join(' ');
    const key = display.toLowerCase();
    if (!seen.has(key)) seen.set(key, display);
  }

  return [...seen.values()];
}

export default Replay;
