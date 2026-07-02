import { emit } from "./eventHub.js";
import { registerReceiver, sendMessage } from "./messageHub.js";
import { indexCrossPageContent, type SourcePage } from "./semanticIndexing.js";

type BusEvent = {
    id: string;
    job_id: string;
    type: string;
    payload: unknown;
    ts: number;
};

interface AnalyzeCreatedPayload {
    pages?: SourcePage[];
    [key: string]: unknown;
}

registerReceiver<AnalyzeCreatedPayload, { indexed: boolean; pageCount: number; chunkCount: number }>(
    "SCAN_REQUEST",
    async (payload) => {
        const pages = Array.isArray(payload.pages) ? payload.pages : [];

        if (pages.length === 0) {
            return { indexed: false, pageCount: 0, chunkCount: 0 };
        }

        const summary = indexCrossPageContent(crypto.randomUUID(), pages);

        return {
            indexed: true,
            pageCount: summary.pageCount,
            chunkCount: summary.chunkCount,
        };
    },
);

export async function publish(event: BusEvent): Promise<void> {
    await emit(event);

    if (event.type === "ANALYZE_CREATED") {
        const delivery = await sendMessage("SCAN_REQUEST", event.payload, {
            timeoutMs: 4000,
            retries: 2,
        });

        const completionEvent: BusEvent = {
            id: crypto.randomUUID(),
            job_id: event.job_id,
            type: delivery.ok ? "SCAN_COMPLETED" : "SCAN_DEGRADED",
            payload: delivery,
            ts: Date.now(),
        };

        await emit(completionEvent);
    }
}
