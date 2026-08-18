/**
 * bixActions.ts
 *
 * Typed BIX action registry — the contract for every target-dependent action
 * BIX may inspect, explain, schedule, initiate, stop, restart, or monitor.
 *
 * Governing rule: BIX may display or act only on real, persisted, authorized,
 * tenant-scoped data. Never infer a target, fabricate a result, or expose
 * internal implementation details in customer-facing UI.
 *
 * Every action defines:
 *   - Required / optional input fields
 *   - Target-resolution requirements
 *   - Authorization policy
 *   - Entitlement and budget policy
 *   - Whether confirmation is required
 *   - Sync vs queued execution
 *   - Idempotency behavior
 *   - Durable result/evidence record
 *   - Customer-safe status messages
 *   - White-label output requirements
 *   - Audit-log events
 *   - Failure and retry behavior
 */

/** Durable BIX invocation lifecycle states. */
export type BixInvocationState =
    | 'draft'
    | 'needs_input'
    | 'needs_confirmation'
    | 'authorized'
    | 'queued'
    | 'running'
    | 'completed'
    | 'failed'
    | 'blocked'
    | 'cancelled';

/** Stream event categories BIX emits to the client. */
export type BixStreamEvent =
    | 'invocation.accepted'
    | 'input.required'
    | 'confirmation.required'
    | 'authorization.completed'
    | 'job.queued'
    | 'step.started'
    | 'step.completed'
    | 'result.available'
    | 'failed'
    | 'cancelled';

/** Explicit source of a resolved target. */
export type BixTargetSource = 'explicit_user_input' | 'confirmed_saved_target';

/** A clearly-labeled, never-auto-executed target suggestion. */
export interface BixTargetSuggestion {
    label: string;
    origin: string;
    kind: 'saved_website' | 'previous_audit' | 'recently_used' | 'platform';
}

/** Target-resolution outcome for a target-dependent action. */
export type BixTargetResolution =
    | {
        status: 'needs_input';
        suggestions: BixTargetSuggestion[];
        prompt: string;
    }
    | {
        status: 'confirmed';
        origin: string;
        source: BixTargetSource;
        confirmation: string;
    }
    | {
        status: 'invalid';
        reason: string;
        message: string;
    };

/** Authorization policy for a BIX action. */
export interface BixAuthorizationPolicy {
    /** Minimum canonical tier required. */
    minTier: string;
    /** Whether the action requires an authenticated session. */
    requiresAuth: boolean;
    /** Whether the action is tenant-scoped (must resolve under active org). */
    tenantScoped: boolean;
}

/** Entitlement and budget policy for a BIX action. */
export interface BixBudgetPolicy {
    /** Whether the action consumes credits. */
    consumesCredits: boolean;
    /** Credit cost per execution, if any. */
    creditCost?: number;
    /** Whether the action is subject to a daily rate limit. */
    rateLimited: boolean;
}

/** A single BIX action definition. */
export interface BixActionDefinition {
    /** Canonical tool id, e.g. `robots.fetch`. */
    id: string;
    /** Human-safe display name. */
    label: string;
    /** Required input fields. */
    requiredInput: string[];
    /** Optional input fields. */
    optionalInput: string[];
    /** Whether the action requires a resolved target. */
    requiresTarget: boolean;
    /** Authorization policy. */
    authorization: BixAuthorizationPolicy;
    /** Entitlement and budget policy. */
    budget: BixBudgetPolicy;
    /** Whether explicit user confirmation is required before execution. */
    requiresConfirmation: boolean;
    /** Whether execution is synchronous or queued. */
    execution: 'sync' | 'queued';
    /** Whether repeated identical invocations are deduplicated. */
    idempotent: boolean;
    /** Durable record type produced (e.g. `agent_task`, `audit`, `evidence`). */
    durableRecord: string;
    /** Customer-safe status messages keyed by state. */
    statusMessages: Partial<Record<BixInvocationState, string>>;
    /** Whether output must be white-label resolved. */
    whiteLabelOutput: boolean;
    /** Audit-log event names. */
    auditEvents: string[];
    /** Failure and retry behavior. */
    failureBehavior: 'retry' | 'fail_fast' | 'degrade';
}

/** The full typed BIX action registry. */
export const BIX_ACTIONS: BixActionDefinition[] = [
    {
        id: 'robots.fetch',
        label: 'Fetch robots.txt',
        requiredInput: [],
        optionalInput: ['target'],
        requiresTarget: true,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: false, rateLimited: true },
        requiresConfirmation: true,
        execution: 'sync',
        idempotent: false,
        durableRecord: 'site_file_fetch',
        statusMessages: {
            needs_input: 'Which website’s robots.txt would you like me to fetch?',
            needs_confirmation: 'Confirm the website before I fetch its robots.txt.',
            running: 'Fetching robots.txt…',
            completed: 'robots.txt fetched.',
            failed: 'Could not fetch robots.txt.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.robots.fetch.requested', 'bix.robots.fetch.completed'],
        failureBehavior: 'degrade',
    },
    {
        id: 'dns.lookup',
        label: 'DNS lookup',
        requiredInput: ['target'],
        optionalInput: [],
        requiresTarget: true,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: false, rateLimited: true },
        requiresConfirmation: true,
        execution: 'sync',
        idempotent: false,
        durableRecord: 'dns_lookup',
        statusMessages: {
            needs_input: 'Which domain would you like me to look up?',
            needs_confirmation: 'Confirm the domain before I run a DNS lookup.',
            running: 'Looking up DNS…',
            completed: 'DNS lookup complete.',
            failed: 'DNS lookup failed.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.dns.lookup.requested', 'bix.dns.lookup.completed'],
        failureBehavior: 'degrade',
    },
    {
        id: 'audit.start',
        label: 'Start audit',
        requiredInput: ['target'],
        optionalInput: [],
        requiresTarget: true,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: true, creditCost: 1, rateLimited: true },
        requiresConfirmation: true,
        execution: 'queued',
        idempotent: false,
        durableRecord: 'agent_task',
        statusMessages: {
            needs_input: 'Which website would you like me to audit?',
            needs_confirmation: 'Confirm the website before I start the audit.',
            queued: 'Audit queued.',
            running: 'Audit in progress…',
            completed: 'Audit complete.',
            failed: 'Audit failed.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.audit.start.requested', 'bix.audit.start.completed'],
        failureBehavior: 'retry',
    },
    {
        id: 'audit.stop',
        label: 'Stop audit',
        requiredInput: ['auditId'],
        optionalInput: [],
        requiresTarget: false,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: false, rateLimited: true },
        requiresConfirmation: true,
        execution: 'sync',
        idempotent: true,
        durableRecord: 'agent_task',
        statusMessages: {
            needs_input: 'Which audit would you like me to stop?',
            needs_confirmation: 'Confirm you want to stop this audit.',
            running: 'Stopping audit…',
            completed: 'Audit stopped.',
            failed: 'Could not stop the audit.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.audit.stop.requested', 'bix.audit.stop.completed'],
        failureBehavior: 'fail_fast',
    },
    {
        id: 'audit.restart',
        label: 'Restart audit',
        requiredInput: ['auditId'],
        optionalInput: [],
        requiresTarget: false,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: true, creditCost: 1, rateLimited: true },
        requiresConfirmation: true,
        execution: 'queued',
        idempotent: false,
        durableRecord: 'agent_task',
        statusMessages: {
            needs_input: 'Which audit would you like me to restart?',
            needs_confirmation: 'Confirm you want to restart this audit.',
            queued: 'Audit restart queued.',
            running: 'Restarting audit…',
            completed: 'Audit restarted.',
            failed: 'Could not restart the audit.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.audit.restart.requested', 'bix.audit.restart.completed'],
        failureBehavior: 'retry',
    },
    {
        id: 'audit.schedule',
        label: 'Schedule audit',
        requiredInput: ['target'],
        optionalInput: ['frequency'],
        requiresTarget: true,
        authorization: { minTier: 'signal', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: true, creditCost: 1, rateLimited: true },
        requiresConfirmation: true,
        execution: 'queued',
        idempotent: false,
        durableRecord: 'agent_task',
        statusMessages: {
            needs_input: 'Which website would you like me to schedule?',
            needs_confirmation: 'Confirm the website and schedule before I set it up.',
            queued: 'Schedule queued.',
            running: 'Setting up schedule…',
            completed: 'Schedule set.',
            failed: 'Could not set up the schedule.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.audit.schedule.requested', 'bix.audit.schedule.completed'],
        failureBehavior: 'retry',
    },
    {
        id: 'citation.run',
        label: 'Run citation test',
        requiredInput: ['query'],
        optionalInput: [],
        requiresTarget: false,
        authorization: { minTier: 'signal', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: true, creditCost: 0.3, rateLimited: true },
        requiresConfirmation: true,
        execution: 'queued',
        idempotent: false,
        durableRecord: 'agent_task',
        statusMessages: {
            needs_input: 'Which query would you like me to test citations for?',
            needs_confirmation: 'Confirm the query before I run the citation test.',
            queued: 'Citation test queued.',
            running: 'Running citation test…',
            completed: 'Citation test complete.',
            failed: 'Citation test failed.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.citation.run.requested', 'bix.citation.run.completed'],
        failureBehavior: 'retry',
    },
    {
        id: 'scorefix.prepare',
        label: 'Prepare ScoreFix',
        requiredInput: ['auditId'],
        optionalInput: [],
        requiresTarget: false,
        authorization: { minTier: 'scorefix', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: true, creditCost: 10, rateLimited: true },
        requiresConfirmation: true,
        execution: 'queued',
        idempotent: false,
        durableRecord: 'agent_task',
        statusMessages: {
            needs_input: 'Which audit would you like me to prepare a fix for?',
            needs_confirmation: 'Confirm the audit before I prepare the fix.',
            queued: 'Fix preparation queued.',
            running: 'Preparing fix…',
            completed: 'Fix prepared.',
            failed: 'Could not prepare the fix.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.scorefix.prepare.requested', 'bix.scorefix.prepare.completed'],
        failureBehavior: 'retry',
    },
    {
        id: 'queue.observe',
        label: 'Observe queue',
        requiredInput: [],
        optionalInput: ['taskId'],
        requiresTarget: false,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: false, rateLimited: true },
        requiresConfirmation: false,
        execution: 'sync',
        idempotent: true,
        durableRecord: 'agent_task',
        statusMessages: {
            running: 'Reading queue status…',
            completed: 'Queue status loaded.',
            failed: 'Could not read queue status.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.queue.observe.requested'],
        failureBehavior: 'degrade',
    },
    {
        id: 'health.check',
        label: 'System health check',
        requiredInput: [],
        optionalInput: [],
        requiresTarget: false,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: false, rateLimited: true },
        requiresConfirmation: false,
        execution: 'sync',
        idempotent: true,
        durableRecord: 'health_check',
        statusMessages: {
            running: 'Checking system health…',
            completed: 'System health checked.',
            failed: 'Could not check system health.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.health.check.requested'],
        failureBehavior: 'degrade',
    },
    {
        id: 'report.generate',
        label: 'Generate report',
        requiredInput: ['auditId'],
        optionalInput: ['format'],
        requiresTarget: false,
        authorization: { minTier: 'starter', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: false, rateLimited: true },
        requiresConfirmation: true,
        execution: 'queued',
        idempotent: false,
        durableRecord: 'report',
        statusMessages: {
            needs_input: 'Which audit would you like me to generate a report for?',
            needs_confirmation: 'Confirm the audit before I generate the report.',
            queued: 'Report generation queued.',
            running: 'Generating report…',
            completed: 'Report generated.',
            failed: 'Could not generate the report.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.report.generate.requested', 'bix.report.generate.completed'],
        failureBehavior: 'retry',
    },
    {
        id: 'memory.save',
        label: 'Save memory',
        requiredInput: ['content'],
        optionalInput: [],
        requiresTarget: false,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: false, rateLimited: true },
        requiresConfirmation: false,
        execution: 'sync',
        idempotent: false,
        durableRecord: 'memory',
        statusMessages: {
            running: 'Saving…',
            completed: 'Saved.',
            failed: 'Could not save.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.memory.save.requested'],
        failureBehavior: 'fail_fast',
    },
    {
        id: 'memory.forget',
        label: 'Forget memory',
        requiredInput: ['memoryId'],
        optionalInput: [],
        requiresTarget: false,
        authorization: { minTier: 'observer', requiresAuth: true, tenantScoped: true },
        budget: { consumesCredits: false, rateLimited: true },
        requiresConfirmation: true,
        execution: 'sync',
        idempotent: true,
        durableRecord: 'memory',
        statusMessages: {
            needs_input: 'Which memory would you like me to forget?',
            needs_confirmation: 'Confirm you want to forget this memory.',
            running: 'Forgetting…',
            completed: 'Forgotten.',
            failed: 'Could not forget.',
        },
        whiteLabelOutput: true,
        auditEvents: ['bix.memory.forget.requested'],
        failureBehavior: 'fail_fast',
    },
];

/** Look up a BIX action definition by id. */
export function getBixAction(id: string): BixActionDefinition | undefined {
    return BIX_ACTIONS.find((a) => a.id === id);
}

/** Whether a BIX action requires a resolved target. */
export function bixActionRequiresTarget(id: string): boolean {
    return getBixAction(id)?.requiresTarget ?? false;
}