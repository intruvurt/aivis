import { readdir, stat, readFile } from 'fs/promises';
import path from 'path';
import { createHash } from 'crypto';

export type AgentDefinition = {
    id: string;
    name: string;
    title?: string;
    description?: string;
    skillPath: string;
    sha256: string;
    tags?: string[];
};

let _cache: AgentDefinition[] | null = null;

async function exists(p: string): Promise<boolean> {
    try {
        await stat(p);
        return true;
    } catch {
        return false;
    }
}

async function findSkillFiles(dir: string): Promise<string[]> {
    const out: string[] = [];
    try {
        const entries = await readdir(dir, { withFileTypes: true });
        for (const e of entries) {
            const p = path.join(dir, e.name);
            if (e.isFile() && e.name.toLowerCase() === 'skill.md') {
                out.push(p);
                continue;
            }
            if (e.isDirectory()) {
                if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
                const subs = await findSkillFiles(p);
                out.push(...subs);
            }
        }
    } catch (err) {
        // swallow and return what we have
    }
    return out;
}

function parseFrontmatter(text: string): Record<string, string> {
    const result: Record<string, string> = {};
    if (!text.startsWith('---')) return result;
    const end = text.indexOf('\n---', 3);
    if (end === -1) return result;
    const block = text.slice(3, end + 1).trim();
    const lines = block.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line || !line.trim()) continue;
        const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
        if (!m) continue;
        const key = m[1];
        let val = m[2] || '';
        // multiline folded '>' support
        if (val === '>' || val === '|') {
            const acc: string[] = [];
            let j = i + 1;
            while (j < lines.length && /^\s+/.test(lines[j])) {
                acc.push(lines[j].replace(/^\s+/, ''));
                j += 1;
            }
            val = acc.join('\n').trim();
            i = j - 1;
        }
        result[key] = String(val).trim();
    }
    return result;
}

function extractBriefFromBody(text: string): string | undefined {
    // Remove frontmatter if present
    const body = text.startsWith('---') ? text.replace(/^---[\s\S]*?\n---\s*/m, '') : text;
    // Find first paragraph (non-heading)
    const lines = body.split(/\r?\n/);
    const acc: string[] = [];
    for (const l of lines) {
        const t = l.trim();
        if (!t) {
            if (acc.length) break;
            continue;
        }
        if (t.startsWith('#')) continue;
        acc.push(t);
        if (acc.join(' ').length > 200) break;
    }
    if (!acc.length) return undefined;
    return acc.join(' ').slice(0, 600);
}

export async function loadAgentDefinitions(): Promise<AgentDefinition[]> {
    if (_cache) return _cache;
    const root = process.cwd();
    const skillsDir = path.join(root, 'agent-skills');
    const defs: AgentDefinition[] = [];
    if (!(await exists(skillsDir))) {
        _cache = defs;
        return _cache;
    }

    const files = await findSkillFiles(skillsDir);
    for (const f of files) {
        try {
            const content = await readFile(f, 'utf8');
            const sha256 = createHash('sha256').update(content).digest('hex');
            const fm = parseFrontmatter(content);
            const folder = path.basename(path.dirname(f));
            const id = (fm.name || folder).toLowerCase();
            const title = fm.title || fm.name || folder;
            const description = fm.description || extractBriefFromBody(content) || '';
            defs.push({ id, name: id, title, description, skillPath: f, sha256, tags: [] });
        } catch (err: unknown) {
            // skip on error
            const message = err instanceof Error ? err.message : String(err);
            console.warn('[agentRegistry] failed to read skill:', f, message);
        }
    }

    // sort by id for determinism
    defs.sort((a, b) => a.id.localeCompare(b.id));
    _cache = defs;
    return _cache;
}

export async function getAgentDefinitionById(id: string): Promise<AgentDefinition | undefined> {
    const defs = await loadAgentDefinitions();
    return defs.find((d) => d.id === id || d.name === id || d.title === id);
}

export async function refreshAgentCache(): Promise<void> {
    _cache = null;
    await loadAgentDefinitions();
}
