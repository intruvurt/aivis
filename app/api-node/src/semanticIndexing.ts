export interface SourcePage {
    url: string;
    title?: string;
    content: string;
    metadata?: Record<string, string | number | boolean | null>;
}

export interface SemanticChunk {
    chunkId: string;
    jobId: string;
    pageUrl: string;
    pageTitle?: string;
    content: string;
    chunkIndex: number;
    tokenCount: number;
    embedding: number[];
    tokens: string[];
}

export interface CrossPageEntity {
    entity: string;
    pageUrls: string[];
    mentions: number;
    connectedEntities: string[];
}

export interface SemanticIndexResult {
    jobId: string;
    pageCount: number;
    chunkCount: number;
    entityCount: number;
    entities: CrossPageEntity[];
}

export interface RetrievalResult {
    chunkId: string;
    pageUrl: string;
    pageTitle?: string;
    content: string;
    semanticScore: number;
    lexicalScore: number;
    hybridScore: number;
    citationState: "citation_backed" | "missing_evidence";
    evidencePath: {
        sourceUrl: string;
        chunkId: string;
    };
}

interface QueryOptions {
    topK?: number;
    lexicalWeight?: number;
    semanticWeight?: number;
}

interface JobStore {
    pages: SourcePage[];
    chunks: SemanticChunk[];
    entityGraph: Map<string, { pages: Set<string>; mentions: number; links: Map<string, number> }>;
}

const INDEX_DIMENSIONS = 96;
const stores = new Map<string, JobStore>();

function tokenize(input: string): string[] {
    return input
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((token) => token.length > 2);
}

function chunkText(text: string, maxTokens = 110, overlap = 22): string[] {
    const tokens = tokenize(text);
    if (tokens.length === 0) return [];

    const chunks: string[] = [];
    let start = 0;

    while (start < tokens.length) {
        const end = Math.min(tokens.length, start + maxTokens);
        chunks.push(tokens.slice(start, end).join(" "));

        if (end >= tokens.length) break;
        start = Math.max(0, end - overlap);
    }

    return chunks;
}

function hashToken(token: string): number {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i += 1) {
        hash ^= token.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }

    return Math.abs(hash);
}

function embedText(text: string): number[] {
    const vector = new Array<number>(INDEX_DIMENSIONS).fill(0);
    const tokens = tokenize(text);

    if (tokens.length === 0) return vector;

    for (const token of tokens) {
        const h = hashToken(token);
        const index = h % INDEX_DIMENSIONS;
        const sign = h % 2 === 0 ? 1 : -1;
        vector[index] += sign * (1 + (token.length % 7) / 10);
    }

    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
    return vector.map((value) => value / norm);
}

function cosineSimilarity(a: number[], b: number[]): number {
    const length = Math.min(a.length, b.length);
    let dot = 0;

    for (let i = 0; i < length; i += 1) {
        dot += a[i] * b[i];
    }

    return dot;
}

function lexicalOverlapScore(queryTokens: string[], chunkTokens: string[]): number {
    if (queryTokens.length === 0 || chunkTokens.length === 0) return 0;

    const querySet = new Set(queryTokens);
    const chunkSet = new Set(chunkTokens);
    let overlap = 0;

    querySet.forEach((token) => {
        if (chunkSet.has(token)) overlap += 1;
    });

    return overlap / Math.max(querySet.size, 1);
}

function extractEntities(text: string): string[] {
    const candidates =
        text.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}|[A-Z]{2,}(?:\s+[A-Z]{2,})*)\b/g) ?? [];

    return [...new Set(candidates.map((value) => value.trim()).filter((value) => value.length >= 3))];
}

function buildEntityGraph(pages: SourcePage[]) {
    const graph = new Map<string, { pages: Set<string>; mentions: number; links: Map<string, number> }>();

    for (const page of pages) {
        const entities = extractEntities(`${page.title ?? ""} ${page.content}`);

        for (const entity of entities) {
            if (!graph.has(entity)) {
                graph.set(entity, {
                    pages: new Set<string>(),
                    mentions: 0,
                    links: new Map<string, number>(),
                });
            }

            const node = graph.get(entity)!;
            node.pages.add(page.url);
            node.mentions += 1;
        }

        for (let i = 0; i < entities.length; i += 1) {
            for (let j = i + 1; j < entities.length; j += 1) {
                const a = entities[i];
                const b = entities[j];

                const nodeA = graph.get(a);
                const nodeB = graph.get(b);
                if (!nodeA || !nodeB) continue;

                nodeA.links.set(b, (nodeA.links.get(b) ?? 0) + 1);
                nodeB.links.set(a, (nodeB.links.get(a) ?? 0) + 1);
            }
        }
    }

    return graph;
}

export function indexCrossPageContent(jobId: string, pages: SourcePage[]): SemanticIndexResult {
    const chunks: SemanticChunk[] = [];

    for (const page of pages) {
        const rawChunks = chunkText(page.content);

        rawChunks.forEach((content, idx) => {
            const chunkId = `${jobId}:${hashToken(page.url)}:${idx}`;
            const tokens = tokenize(content);

            chunks.push({
                chunkId,
                jobId,
                pageUrl: page.url,
                pageTitle: page.title,
                content,
                chunkIndex: idx,
                tokenCount: tokens.length,
                embedding: embedText(content),
                tokens,
            });
        });
    }

    const entityGraph = buildEntityGraph(pages);
    stores.set(jobId, { pages, chunks, entityGraph });

    const entities: CrossPageEntity[] = [...entityGraph.entries()].map(([entity, state]) => ({
        entity,
        pageUrls: [...state.pages],
        mentions: state.mentions,
        connectedEntities: [...state.links.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(([name]) => name),
    }));

    entities.sort((a, b) => b.mentions - a.mentions);

    return {
        jobId,
        pageCount: pages.length,
        chunkCount: chunks.length,
        entityCount: entities.length,
        entities: entities.slice(0, 100),
    };
}

export function querySemanticIndex(
    jobId: string,
    query: string,
    options: QueryOptions = {},
): RetrievalResult[] {
    const store = stores.get(jobId);
    if (!store) return [];

    const topK = Math.max(1, options.topK ?? 8);
    const lexicalWeight = options.lexicalWeight ?? 0.35;
    const semanticWeight = options.semanticWeight ?? 0.65;

    const queryEmbedding = embedText(query);
    const queryTokens = tokenize(query);

    const scored = store.chunks.map((chunk) => {
        const semanticScore = cosineSimilarity(queryEmbedding, chunk.embedding);
        const lexicalScore = lexicalOverlapScore(queryTokens, chunk.tokens);
        const hybridScore = semanticScore * semanticWeight + lexicalScore * lexicalWeight;

        return {
            chunk,
            semanticScore,
            lexicalScore,
            hybridScore,
        };
    });

    return scored
        .sort((a, b) => b.hybridScore - a.hybridScore)
        .slice(0, topK)
        .map(({ chunk, semanticScore, lexicalScore, hybridScore }) => ({
            chunkId: chunk.chunkId,
            pageUrl: chunk.pageUrl,
            pageTitle: chunk.pageTitle,
            content: chunk.content,
            semanticScore: Number(semanticScore.toFixed(4)),
            lexicalScore: Number(lexicalScore.toFixed(4)),
            hybridScore: Number(hybridScore.toFixed(4)),
            citationState: chunk.pageUrl ? "citation_backed" : "missing_evidence",
            evidencePath: {
                sourceUrl: chunk.pageUrl,
                chunkId: chunk.chunkId,
            },
        }));
}

export function getCrossPageEntities(jobId: string): CrossPageEntity[] {
    const store = stores.get(jobId);
    if (!store) return [];

    return [...store.entityGraph.entries()]
        .map(([entity, state]) => ({
            entity,
            pageUrls: [...state.pages],
            mentions: state.mentions,
            connectedEntities: [...state.links.entries()]
                .sort((a, b) => b[1] - a[1])
                .slice(0, 10)
                .map(([name]) => name),
        }))
        .sort((a, b) => b.mentions - a.mentions);
}
