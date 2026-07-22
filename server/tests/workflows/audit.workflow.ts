import type { UserWorkflow } from './runner/WorkflowRunner.js';

export const runAuditWorkflow: UserWorkflow = {
    name: 'Complete AI Visibility Audit',
    traceIdPrefix: 'audit-flow',
    steps: [
        { action: 'navigate', url: 'https://example.com' },
        { action: 'waitForSelector', selector: '[data-testid="start-audit"]', timeoutMs: 5000 },
        { action: 'click', selector: '[data-testid="start-audit"]' },
        { action: 'wait', ms: 1000 },
        // Input example: if there were an input box
        // { action: 'fill', selector: '[data-testid="url-input"]', value: 'https://example.com' },
        // { action: 'click', selector: '[data-testid="submit-audit"]' },
        { action: 'waitForSelector', selector: '[data-testid="report"]', timeoutMs: 20000 },
        { action: 'assertVisible', selector: '[data-testid="report"]' }
    ]
};

export default runAuditWorkflow;
