import WorkflowRunner from './WorkflowRunner.js';
import type { UserWorkflow } from './WorkflowRunner.js';

export async function runWorkflow(workflow: UserWorkflow, opts?: { headless?: boolean }) {
    const runner = new WorkflowRunner({ headless: opts?.headless });
    return runner.run(workflow);
}

export default { runWorkflow };
