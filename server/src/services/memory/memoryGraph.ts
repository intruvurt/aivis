/**
 * Memory graph — concept-attached associations.
 *
 * Instead of a flat list of memories, each memory attaches to concepts/entities/
 * files/incidents. This enables graph-based retrieval: given a task, walk the
 * graph to surface related context.
 */
import { randomUUID } from 'crypto';
import { memoryQuery, memoryQueryOne } from './db.js';
import type { MemoryGraphNode, MemoryGraphEdge } from './types.js';

function rowToNode(row: Record<string, unknown>): MemoryGraphNode {
    return {
        id: String(row.id),
        workspaceId: row.workspace_id ? String(row.workspace_id) : null,
        label: String(row.label),
        kind: (row.kind as MemoryGraphNode['kind']) ?? 'concept',
        metadata: (row.metadata as Record<string, unknown>) ?? {},
        createdAt: String(row.created_at),
    };
}

function rowToEdge(row: Record<string, unknown>): MemoryGraphEdge {
    return {
        id: String(row.id),
        workspaceId: row.workspace_id ? String(row.workspace_id) : null,
        fromNode: String(row.from_node),
        toNode: String(row.to_node),
        relation: String(row.relation ?? 'related_to'),
        weight: Number(row.weight ?? 1),
        createdAt: String(row.created_at),
    };
}

/** Upsert a graph node by (workspace, label). Returns the node. */
export async function upsertNode(
    label: string,
    kind: MemoryGraphNode['kind'] = 'concept',
    metadata: Record<string, unknown> = {},
    opts: { workspaceId?: string | null } = {}
): Promise<MemoryGraphNode> {
    const existing = await memoryQueryOne(
        `SELECT * FROM memory_graph_nodes WHERE workspace_id IS NOT DISTINCT FROM $1 AND label = $2`,
        [opts.workspaceId ?? null, label]
    );
    if (existing) return rowToNode(existing);

    const id = randomUUID();
    const rows = await memoryQuery(
        `INSERT INTO memory_graph_nodes (id, workspace_id, label, kind, metadata)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (workspace_id, label) DO UPDATE SET kind = EXCLUDED.kind
     RETURNING *`,
        [id, opts.workspaceId ?? null, label, kind, JSON.stringify(metadata)]
    );
    return rowToNode(rows[0]);
}

/** Upsert a directed edge between two nodes. */
export async function upsertEdge(
    fromLabel: string,
    toLabel: string,
    relation = 'related_to',
    weight = 1,
    opts: { workspaceId?: string | null } = {}
): Promise<MemoryGraphEdge | null> {
    const from = await upsertNode(fromLabel, 'concept', {}, opts);
    const to = await upsertNode(toLabel, 'concept', {}, opts);
    const rows = await memoryQuery(
        `INSERT INTO memory_graph_edges (id, workspace_id, from_node, to_node, relation, weight)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (from_node, to_node, relation)
     DO UPDATE SET weight = EXCLUDED.weight
     RETURNING *`,
        [randomUUID(), opts.workspaceId ?? null, from.id, to.id, relation, weight]
    );
    return rows[0] ? rowToEdge(rows[0]) : null;
}

/** Attach a memory's entities to the graph (nodes + edges to scope). */
export async function attachMemoryToGraph(
    entities: string[],
    scope: string,
    opts: { workspaceId?: string | null } = {}
): Promise<void> {
    if (!entities.length) return;
    const scopeNode = await upsertNode(scope, 'concept', {}, opts);
    for (const entity of entities) {
        const node = await upsertNode(entity, 'entity', {}, opts);
        await upsertEdge(scope, entity, 'contains', 1, opts);
        await upsertEdge(entity, scope, 'part_of', 1, opts);
        void node;
    }
    void scopeNode;
}

/** Get related node labels for a set of seed labels (1-hop graph walk). */
export async function getRelatedLabels(
    seeds: string[],
    opts: { workspaceId?: string | null; maxHops?: number } = {}
): Promise<string[]> {
    if (!seeds.length) return [];
    const maxHops = opts.maxHops ?? 1;
    const related = new Set<string>();

    for (const seed of seeds) {
        const node = await memoryQueryOne(
            `SELECT * FROM memory_graph_nodes WHERE workspace_id IS NOT DISTINCT FROM $1 AND label = $2`,
            [opts.workspaceId ?? null, seed]
        );
        if (!node) continue;

        // 1-hop neighbors
        const neighbors = await memoryQuery(
            `SELECT n.label
       FROM memory_graph_edges e
       JOIN memory_graph_nodes n ON n.id = e.to_node
       WHERE e.from_node = $1
       UNION
       SELECT n.label
       FROM memory_graph_edges e
       JOIN memory_graph_nodes n ON n.id = e.from_node
       WHERE e.to_node = $1`,
            [node.id]
        );
        for (const n of neighbors) {
            if (String(n.label) !== seed) related.add(String(n.label));
        }

        if (maxHops >= 2) {
            // 2-hop neighbors
            const twoHop = await memoryQuery(
                `SELECT DISTINCT n2.label
         FROM memory_graph_edges e1
         JOIN memory_graph_edges e2 ON e1.to_node = e2.from_node
         JOIN memory_graph_nodes n2 ON n2.id = e2.to_node
         WHERE e1.from_node = $1 AND n2.id <> $1`,
                [node.id]
            );
            for (const n of twoHop) related.add(String(n.label));
        }
    }

    return Array.from(related).slice(0, 20);
}