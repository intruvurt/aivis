import type { AuditSnapshot, EntityGraph } from '../types.js';

export async function buildEntityGraphAgent(snapshot: AuditSnapshot): Promise<EntityGraph> {
    // Keep the simple heuristic graph builder here as an agent boundary.
    const title = snapshot.title || 'unknown';
    const rootId = `entity:${title.replace(/\s+/g, '-').toLowerCase()}`;
    const root = { id: rootId, label: title, category: snapshot.metadata?.category || 'unknown', sources: [snapshot.url] };
    const nodes = [root];
    const edges: Array<{ from: string; to: string; rel?: string }> = [];

    const keywords = Array.isArray(snapshot.metadata?.keywords) ? snapshot.metadata.keywords as string[] : [];
    keywords.slice(0, 5).forEach((k, i) => {
        const id = `${rootId}:kw:${i}`;
        nodes.push({ id, label: k, category: 'topic', sources: [snapshot.url] });
        edges.push({ from: rootId, to: id, rel: 'has_topic' });
    });

    return { root, nodes, edges };
}

export default { buildEntityGraphAgent };
