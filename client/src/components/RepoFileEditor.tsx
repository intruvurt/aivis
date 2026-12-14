/**
 * RepoFileEditor
 *
 * Side-by-side file browser + Monaco editor for the ScoreFix GitHub import flow.
 * Used in the wizard after repo/branch selection to let users preview (or manually
 * edit) the files that ScoreFix intends to change before committing.
 *
 * Props:
 *   token        – user JWT for API calls
 *   owner        – repo owner (or '__zip__' for a ZIP session)
 *   repo         – repo name (or session name for ZIP)
 *   branch       – target branch
 *   sessionId?   – ZIP import session ID (if owner === '__zip__')
 *   readOnly?    – disable editing (preview-only mode)
 *   onFileSave?  – callback when a file is saved (receives path + new content)
 *   highlightPaths? – file paths to highlight in the tree (changed by ScoreFix)
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { lazy, Suspense } from 'react';
import {
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  Loader2,
  RotateCcw,
  Save,
} from 'lucide-react';
import { API_URL } from '../config.js';

const MonacoEditor = lazy(() => import('@monaco-editor/react'));

// ─── Types ───────────────────────────────────────────────────────────────────

interface FileNode {
  name: string;
  path: string;
  type: 'file' | 'dir';
  children?: FileNode[];
}

interface OpenFile {
  path: string;
  content: string;
  originalContent: string;
  sha: string;
  dirty: boolean;
  loading: boolean;
  error?: string;
}

export interface FileSaveEvent {
  path: string;
  content: string;
  sha: string;
}

export interface RepoFileEditorProps {
  token: string;
  owner: string;
  repo: string;
  branch: string;
  sessionId?: string;
  readOnly?: boolean;
  onFileSave?: (event: FileSaveEvent) => void;
  highlightPaths?: string[];
  className?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function apiBase() {
  return (API_URL || '').replace(/\/+$/, '');
}

function authHeaders(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

/** Infer Monaco language ID from file extension */
function langFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const MAP: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    html: 'html',
    htm: 'html',
    css: 'css',
    scss: 'scss',
    sass: 'scss',
    less: 'less',
    json: 'json',
    jsonc: 'json',
    yaml: 'yaml',
    yml: 'yaml',
    md: 'markdown',
    mdx: 'markdown',
    py: 'python',
    rb: 'ruby',
    php: 'php',
    go: 'go',
    java: 'java',
    kt: 'kotlin',
    swift: 'swift',
    rs: 'rust',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    xml: 'xml',
    svg: 'xml',
    toml: 'toml',
    ini: 'ini',
  };
  return MAP[ext] ?? 'plaintext';
}

/** Build a nested tree from flat file paths */
function buildTree(paths: string[]): FileNode[] {
  const root: FileNode[] = [];
  for (const path of paths.sort()) {
    const parts = path.split('/');
    let level = root;
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      const isFile = i === parts.length - 1;
      let existing = level.find((n) => n.name === name);
      if (!existing) {
        existing = {
          name,
          path: parts.slice(0, i + 1).join('/'),
          type: isFile ? 'file' : 'dir',
          children: isFile ? undefined : [],
        };
        level.push(existing);
      }
      if (!isFile) level = existing.children!;
    }
  }
  return root;
}

// ─── TreeNode ─────────────────────────────────────────────────────────────────

function TreeNode({
  node,
  depth,
  openPath,
  dirtyPaths,
  highlightPaths,
  expandedDirs,
  onFileClick,
  onToggleDir,
}: {
  node: FileNode;
  depth: number;
  openPath: string;
  dirtyPaths: Set<string>;
  highlightPaths?: Set<string>;
  expandedDirs: Set<string>;
  onFileClick: (path: string) => void;
  onToggleDir: (path: string) => void;
}) {
  const isOpen = node.path === openPath;
  const isDirty = dirtyPaths.has(node.path);
  const isHighlighted = highlightPaths?.has(node.path);
  const isExpanded = expandedDirs.has(node.path);
  const indent = depth * 12;

  if (node.type === 'dir') {
    return (
      <div>
        <button
          onClick={() => onToggleDir(node.path)}
          className="flex w-full items-center gap-1 px-2 py-1 text-left text-xs text-white/60 hover:bg-white/5 hover:text-white transition-colors"
          style={{ paddingLeft: `${8 + indent}px` }}
        >
          {isExpanded ? (
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400/70" />
          ) : (
            <Folder className="h-3.5 w-3.5 shrink-0 text-white/40" />
          )}
          <ChevronRight
            className={`h-3 w-3 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
          />
          <span className="truncate">{node.name}</span>
        </button>
        {isExpanded &&
          (node.children || []).map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              openPath={openPath}
              dirtyPaths={dirtyPaths}
              highlightPaths={highlightPaths}
              expandedDirs={expandedDirs}
              onFileClick={onFileClick}
              onToggleDir={onToggleDir}
            />
          ))}
      </div>
    );
  }

  return (
    <button
      onClick={() => onFileClick(node.path)}
      className={`flex w-full items-center gap-1.5 px-2 py-1 text-left text-xs transition-colors ${
        isOpen
          ? 'bg-amber-400/15 text-amber-200'
          : isHighlighted
            ? 'bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
            : 'text-white/60 hover:bg-white/5 hover:text-white'
      }`}
      style={{ paddingLeft: `${8 + indent}px` }}
    >
      <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-60" />
      <span className="truncate flex-1">{node.name}</span>
      {isDirty && (
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" title="Unsaved changes" />
      )}
      {isHighlighted && !isDirty && (
        <span className="rounded px-1 text-[10px] font-medium bg-emerald-500/20 text-emerald-300">
          fix
        </span>
      )}
    </button>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function RepoFileEditor({
  token,
  owner,
  repo,
  branch,
  sessionId,
  readOnly = false,
  onFileSave,
  highlightPaths,
  className = '',
}: RepoFileEditorProps) {
  const [tree, setTree] = useState<FileNode[]>([]);
  const [treeLoading, setTreeLoading] = useState(true);
  const [treeError, setTreeError] = useState('');
  const [openFiles, setOpenFiles] = useState<Map<string, OpenFile>>(new Map());
  const [activePath, setActivePath] = useState('');
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const editorRef = useRef<unknown>(null);

  const isZip = owner === '__zip__';
  const highlightSet = new Set(highlightPaths ?? []);
  const dirtyPaths = new Set(
    Array.from(openFiles.values())
      .filter((f) => f.dirty)
      .map((f) => f.path)
  );

  // Load file tree
  useEffect(() => {
    (async () => {
      setTreeLoading(true);
      setTreeError('');
      try {
        let url: string;
        if (isZip && sessionId) {
          url = `${apiBase()}/api/scorefix/import/zip/${sessionId}/tree`;
        } else {
          url = `${apiBase()}/api/github-app/tree?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}&branch=${encodeURIComponent(branch)}`;
        }
        const res = await fetch(url, { headers: authHeaders(token), credentials: 'include' });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          setTreeError(d.error || 'Failed to load file tree');
          return;
        }
        const data = await res.json();
        const paths: string[] = data.tree || [];
        setTree(buildTree(paths));
        // Auto-expand top-level dirs
        const topDirs = new Set(
          paths
            .map((p) => p.split('/')[0])
            .filter((seg) => paths.some((p) => p.startsWith(seg + '/')))
        );
        setExpandedDirs(topDirs);
        // Auto-open first highlighted file if any
        if (highlightPaths?.length) {
          loadFile(highlightPaths[0]);
        }
      } catch {
        setTreeError('Network error loading file tree');
      } finally {
        setTreeLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, repo, branch, sessionId]);

  async function loadFile(path: string) {
    if (openFiles.has(path)) {
      setActivePath(path);
      return;
    }

    // Placeholder while loading
    setOpenFiles((prev) =>
      new Map(prev).set(path, {
        path,
        content: '',
        originalContent: '',
        sha: '',
        dirty: false,
        loading: true,
      })
    );
    setActivePath(path);

    try {
      let url: string;
      if (isZip && sessionId) {
        url = `${apiBase()}/api/scorefix/import/zip/${sessionId}/file?path=${encodeURIComponent(path)}`;
      } else {
        url = `${apiBase()}/api/github-app/file?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}&path=${encodeURIComponent(path)}&branch=${encodeURIComponent(branch)}`;
      }
      const res = await fetch(url, { headers: authHeaders(token), credentials: 'include' });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setOpenFiles((prev) => {
          const next = new Map(prev);
          next.set(path, {
            path,
            content: '',
            originalContent: '',
            sha: '',
            dirty: false,
            loading: false,
            error: d.error || 'Failed to load file',
          });
          return next;
        });
        return;
      }
      const data = await res.json();
      setOpenFiles((prev) => {
        const next = new Map(prev);
        next.set(path, {
          path,
          content: data.content,
          originalContent: data.content,
          sha: data.sha || '',
          dirty: false,
          loading: false,
        });
        return next;
      });
    } catch {
      setOpenFiles((prev) => {
        const next = new Map(prev);
        next.set(path, {
          path,
          content: '',
          originalContent: '',
          sha: '',
          dirty: false,
          loading: false,
          error: 'Network error',
        });
        return next;
      });
    }
  }

  function handleEditorChange(value: string | undefined) {
    if (!activePath || readOnly) return;
    setOpenFiles((prev) => {
      const file = prev.get(activePath);
      if (!file) return prev;
      const next = new Map(prev);
      next.set(activePath, {
        ...file,
        content: value ?? '',
        dirty: value !== file.originalContent,
      });
      return next;
    });
    setSaveError('');
  }

  function handleRevert() {
    const file = openFiles.get(activePath);
    if (!file) return;
    setOpenFiles((prev) => {
      const next = new Map(prev);
      next.set(activePath, { ...file, content: file.originalContent, dirty: false });
      return next;
    });
  }

  async function handleSave() {
    const file = openFiles.get(activePath);
    if (!file || !file.dirty || readOnly || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      onFileSave?.({ path: file.path, content: file.content, sha: file.sha });
      // Optimistically mark clean
      setOpenFiles((prev) => {
        const next = new Map(prev);
        next.set(activePath, { ...file, originalContent: file.content, dirty: false });
        return next;
      });
    } catch (err: any) {
      setSaveError(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  const toggleDir = useCallback((path: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const activeFile = openFiles.get(activePath) ?? null;

  return (
    <div
      className={`flex h-full min-h-[400px] overflow-hidden rounded-xl border border-white/10 bg-[#0d1117] ${className}`}
    >
      {/* File tree sidebar */}
      <div className="flex w-48 shrink-0 flex-col border-r border-white/10 overflow-y-auto">
        <div className="border-b border-white/10 px-3 py-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/40">
            {isZip ? repo : `${owner}/${repo}`}
          </p>
          <p className="text-[10px] text-white/30 mt-0.5">{branch}</p>
        </div>
        {treeLoading ? (
          <div className="flex items-center gap-2 px-3 py-4 text-xs text-white/40">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
          </div>
        ) : treeError ? (
          <p className="px-3 py-3 text-xs text-red-400">{treeError}</p>
        ) : (
          <div className="py-1">
            {tree.map((node) => (
              <TreeNode
                key={node.path}
                node={node}
                depth={0}
                openPath={activePath}
                dirtyPaths={dirtyPaths}
                highlightPaths={highlightSet}
                expandedDirs={expandedDirs}
                onFileClick={loadFile}
                onToggleDir={toggleDir}
              />
            ))}
          </div>
        )}
      </div>

      {/* Editor pane */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Editor toolbar */}
        <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 min-h-[36px]">
          <span className="truncate text-xs text-white/50 font-mono">
            {activePath || 'Select a file'}
            {activeFile?.dirty && <span className="ml-1 text-amber-400">●</span>}
          </span>
          {!readOnly && activeFile && !activeFile.loading && (
            <div className="flex items-center gap-1.5">
              {saveError && <span className="text-xs text-red-400">{saveError}</span>}
              {activeFile.dirty && (
                <button
                  onClick={handleRevert}
                  className="flex items-center gap-1 rounded px-2 py-1 text-xs text-white/50 hover:bg-white/8 hover:text-white transition-colors"
                  title="Revert changes"
                >
                  <RotateCcw className="h-3 w-3" />
                  Revert
                </button>
              )}
              <button
                onClick={handleSave}
                disabled={!activeFile.dirty || saving}
                className="flex items-center gap-1 rounded bg-amber-500/20 px-2 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/30 disabled:opacity-40 transition-colors"
                title="Save (Ctrl+S)"
              >
                {saving ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Save className="h-3 w-3" />
                )}
                Save
              </button>
            </div>
          )}
        </div>

        {/* Monaco / loading / empty state */}
        {!activePath ? (
          <div className="flex flex-1 items-center justify-center text-sm text-white/30">
            Select a file to view
          </div>
        ) : activeFile?.loading ? (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-white/40">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : activeFile?.error ? (
          <div className="flex flex-1 items-center justify-center text-sm text-red-400/70 px-4 text-center">
            {activeFile.error}
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center gap-2 text-sm text-white/40">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading editor…
              </div>
            }
          >
            <MonacoEditor
              height="100%"
              language={langFromPath(activePath)}
              value={activeFile?.content ?? ''}
              theme="vs-dark"
              onChange={handleEditorChange}
              onMount={(editor) => {
                editorRef.current = editor;
              }}
              options={{
                readOnly,
                minimap: { enabled: false },
                fontSize: 12,
                lineNumbers: 'on',
                wordWrap: 'on',
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 2,
                insertSpaces: true,
                padding: { top: 8 },
                renderLineHighlight: 'line',
                folding: true,
                contextmenu: !readOnly,
              }}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
