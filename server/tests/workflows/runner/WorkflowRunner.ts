import type { Browser, Page } from 'playwright';
import * as path from 'path';
import * as fs from 'fs';
import { saveScreenshot, saveDomSnapshot, saveNetworkLog } from './evidenceStore.js';
import type { EvidenceItem } from '../../src/services/visibility/evidenceValidation/types.js';

export type WorkflowStep =
    | { action: 'navigate'; url: string }
    | { action: 'click'; selector: string }
    | { action: 'fill'; selector: string; value: string }
    | { action: 'wait'; ms: number }
    | { action: 'waitForSelector'; selector: string; timeoutMs?: number }
    | { action: 'assertVisible'; selector: string }
    ;

export interface UserWorkflow {
    name: string;
    traceIdPrefix?: string;
    steps: WorkflowStep[];
}

export interface WorkflowResult {
    traceId: string;
    workflowName: string;
    status: 'passed' | 'failed' | 'error';
    evidence: {
        screenshot?: string;
        dom?: string;
        network?: string;
    };
    error?: string;
}

export class WorkflowRunner {
    headless: boolean;

    constructor(opts?: { headless?: boolean }) {
        this.headless = opts?.headless ?? true;
    }

    async run(workflow: UserWorkflow): Promise<WorkflowResult> {
        const traceId = `${workflow.traceIdPrefix ?? 'wf'}-${Date.now()}`;
        let browser: Browser | null = null;
        let page: Page | null = null;
        const networkEvents: any[] = [];

        try {
            const pw = await import('playwright');
            browser = await pw.chromium.launch({ headless: this.headless });
            page = await browser.newPage();

            // capture network
            page.on('requestfinished', async (req) => {
                try {
                    const r = await req.response();
                    networkEvents.push({ url: req.url(), status: r?.status(), method: req.method() });
                } catch (e) {
                    networkEvents.push({ url: req.url(), method: req.method(), error: (e as Error).message });
                }
            });

            for (const step of workflow.steps) {
                if (step.action === 'navigate') {
                    await page.goto(step.url, { waitUntil: 'networkidle' as any });
                } else if (step.action === 'click') {
                    await page.click(step.selector);
                } else if (step.action === 'fill') {
                    await page.fill(step.selector, step.value);
                } else if (step.action === 'wait') {
                    await new Promise(r => setTimeout(r, step.ms));
                } else if (step.action === 'waitForSelector') {
                    await page.waitForSelector(step.selector, { timeout: step.timeoutMs ?? 5000 });
                } else if (step.action === 'assertVisible') {
                    const el = await page.$(step.selector);
                    if (!el) throw new Error(`assertVisible failed: ${step.selector} not found`);
                    const visible = await el.isVisible();
                    if (!visible) throw new Error(`assertVisible failed: ${step.selector} not visible`);
                }
            }

            // capture artifacts
            const screenshotBuf = await page.screenshot({ fullPage: true });
            const domHtml = await page.content();
            const screenshotPath = await saveScreenshot(traceId, screenshotBuf as Buffer);
            const domPath = await saveDomSnapshot(traceId, domHtml);
            const networkPath = await saveNetworkLog(traceId, networkEvents);

            await browser.close();

            const result: WorkflowResult = {
                traceId,
                workflowName: workflow.name,
                status: 'passed',
                evidence: { screenshot: screenshotPath, dom: domPath, network: networkPath }
            };

            return result;
        } catch (e) {
            try { if (browser) await browser.close(); } catch { }
            return {
                traceId,
                workflowName: workflow.name,
                status: 'error',
                evidence: {},
                error: (e as Error).message
            };
        }
    }
}

export default WorkflowRunner;
