import { beforeEach, describe, expect, it, vi } from 'vitest';

type UserRow = {
    id: string;
    email: string;
    name: string;
    tier: string;
    stripe_subscription_id: string | null;
    stripe_customer_id: string | null;
    trial_ends_at: string | null;
    created_at: string;
};

type WorkspaceRow = {
    id: string;
    organization_id: string;
    created_by_user_id: string;
};

type OrganizationRow = {
    id: string;
    owner_user_id: string;
};

type SubscriptionRow = {
    user_id: string;
    workspace_id: string | null;
    stripe_subscription_id: string;
    stripe_customer_id: string | null;
    stripe_price_id: string | null;
    price_id: string | null;
    plan_key: string | null;
    billing_interval: string | null;
    status: string;
    current_period_start: string | null;
    current_period_end: string | null;
    cancel_at_period_end: boolean;
    trial_end: string | null;
    updated_at: string;
};

type PaymentRow = {
    id: string;
    user_id: string;
    tier: string;
    status: string;
    stripe_customer_id: string | null;
    stripe_subscription_id: string | null;
    subscription_status: string | null;
    current_period_end: string | null;
    cancel_at_period_end: boolean;
    updated_at: string;
    failed_invoice_id?: string | null;
    last_invoice_id?: string | null;
};

const state = vi.hoisted(() => ({
    users: new Map<string, UserRow>(),
    organizations: new Map<string, OrganizationRow>(),
    workspaces: new Map<string, WorkspaceRow>(),
    subscriptions: new Map<string, SubscriptionRow>(),
    payments: new Map<string, PaymentRow>(),
    usageDaily: [] as Array<{ user_id: string; date: string; requests: number }>,
    workspaceUsage: [] as Array<Record<string, unknown>>,
    paymentMutations: [] as Array<Record<string, unknown>>,
    notifications: [] as Array<Record<string, unknown>>,
    growthEvents: [] as Array<Record<string, unknown>>,
    agencyEvents: [] as Array<Record<string, unknown>>,
}));

function resetState() {
    state.users.clear();
    state.organizations.clear();
    state.workspaces.clear();
    state.subscriptions.clear();
    state.payments.clear();
    state.usageDaily.length = 0;
    state.workspaceUsage.length = 0;
    state.paymentMutations.length = 0;
    state.notifications.length = 0;
    state.growthEvents.length = 0;
    state.agencyEvents.length = 0;
}

const fakeDb = {
    async query(sql: string, params: unknown[] = []) {
        const text = String(sql);

        if (text.includes('SELECT tier FROM users WHERE id = $1 FOR UPDATE')) {
            const user = state.users.get(String(params[0]));
            return { rows: user ? [{ tier: user.tier }] : [] };
        }

        if (text.includes('UPDATE users\n     SET tier = $2')) {
            const user = state.users.get(String(params[0]));
            if (user) {
                user.tier = String(params[1]);
                user.stripe_subscription_id = params[2] ? String(params[2]) : null;
            }
            return { rows: [] };
        }

        if (text.includes('UPDATE users\n       SET stripe_customer_id = COALESCE')) {
            const user = state.users.get(String(params[0]));
            if (user) {
                user.stripe_customer_id = user.stripe_customer_id || String(params[1] || '');
                user.stripe_subscription_id = String(params[2] || '');
            }
            return { rows: [] };
        }

        if (text.includes('UPDATE users SET trial_ends_at = NULL')) {
            const user = state.users.get(String(params[0]));
            if (user) user.trial_ends_at = null;
            return { rows: [] };
        }

        if (text.includes('SELECT id, status, tier, user_id FROM payments WHERE stripe_subscription_id = $1 LIMIT 1')) {
            const payment = state.payments.get(String(params[0]));
            return { rows: payment ? [{ id: payment.id, status: payment.status, tier: payment.tier, user_id: payment.user_id }] : [] };
        }

        if (text.includes('INSERT INTO payments (') && text.includes('ON CONFLICT (stripe_subscription_id)')) {
            const subscriptionId = String(params[4]);
            const existing = state.payments.get(subscriptionId);
            const row: PaymentRow = existing ?? {
                id: `payment-${subscriptionId}`,
                user_id: String(params[0]),
                tier: String(params[1]),
                status: String(params[2]),
                stripe_customer_id: params[3] ? String(params[3]) : null,
                stripe_subscription_id: subscriptionId,
                subscription_status: String(params[5]),
                current_period_end: params[6] instanceof Date ? params[6].toISOString() : (params[6] ? String(params[6]) : null),
                cancel_at_period_end: Boolean(params[7]),
                updated_at: new Date().toISOString(),
            };
            row.user_id = String(params[0]);
            row.tier = String(params[1]);
            row.status = String(params[2]);
            row.stripe_customer_id = params[3] ? String(params[3]) : null;
            row.subscription_status = String(params[5]);
            row.current_period_end = params[6] instanceof Date ? params[6].toISOString() : (params[6] ? String(params[6]) : null);
            row.cancel_at_period_end = Boolean(params[7]);
            row.updated_at = new Date().toISOString();
            state.payments.set(subscriptionId, row);
            return { rows: [] };
        }

        if (text.includes('UPDATE payments\n     SET subscription_status = \'canceled\'')) {
            const payment = state.payments.get(String(params[0]));
            if (payment) {
                payment.subscription_status = 'canceled';
                payment.updated_at = new Date().toISOString();
            }
            return { rows: [] };
        }

        if (text.includes('UPDATE payments\n     SET last_payment_at = NOW()')) {
            const payment = state.payments.get(String(params[0]));
            if (payment) {
                payment.subscription_status = 'active';
                payment.last_invoice_id = String(params[1]);
                payment.updated_at = new Date().toISOString();
            }
            return { rows: [] };
        }

        if (text.includes('UPDATE payments\n     SET subscription_status = \'past_due\'')) {
            const payment = state.payments.get(String(params[0]));
            if (payment) {
                payment.subscription_status = 'past_due';
                payment.failed_invoice_id = String(params[1]);
                payment.updated_at = new Date().toISOString();
                return { rows: [payment] };
            }
            return { rows: [] };
        }

        if (text.includes('INSERT INTO subscriptions (')) {
            const subscriptionId = String(params[3]);
            state.subscriptions.set(subscriptionId, {
                user_id: String(params[0]),
                workspace_id: params[1] ? String(params[1]) : null,
                stripe_customer_id: params[2] ? String(params[2]) : null,
                stripe_subscription_id: subscriptionId,
                status: String(params[4]),
                price_id: params[5] ? String(params[5]) : null,
                stripe_price_id: params[5] ? String(params[5]) : null,
                plan_key: params[6] ? String(params[6]) : null,
                billing_interval: params[7] ? String(params[7]) : null,
                current_period_start: params[8] ? String(params[8]) : null,
                current_period_end: params[9] ? String(params[9]) : null,
                cancel_at_period_end: Boolean(params[10]),
                trial_end: params[11] ? String(params[11]) : null,
                updated_at: new Date().toISOString(),
            });
            return { rows: [] };
        }

        if (text.includes('SELECT COALESCE(o.owner_user_id, w.created_by_user_id) AS owner_user_id')) {
            const workspace = state.workspaces.get(String(params[0]));
            const org = workspace ? state.organizations.get(workspace.organization_id) : null;
            return { rows: org ? [{ owner_user_id: org.owner_user_id }] : [] };
        }

        if (text.includes('SELECT *\n     FROM subscriptions')) {
            const workspaceId = String(params[0]);
            const ownerUserId = String(params[1]);
            const subscription = [...state.subscriptions.values()].find((row) =>
                (row.workspace_id === workspaceId || (row.workspace_id === null && row.user_id === ownerUserId))
                && ['active', 'trialing', 'past_due'].includes(row.status),
            );
            return { rows: subscription ? [subscription] : [] };
        }

        if (text.includes('SELECT *\n     FROM one_time_purchases')) {
            return { rows: [] };
        }

        if (text.includes('SELECT tier FROM users WHERE id = $1 LIMIT 1')) {
            const user = state.users.get(String(params[0]));
            return { rows: user ? [{ tier: user.tier }] : [] };
        }

        if (text.includes('SELECT COALESCE(SUM(requests), 0)::int AS used')) {
            const userId = String(params[0]);
            const used = state.usageDaily
                .filter((row) => row.user_id === userId)
                .reduce((sum, row) => sum + row.requests, 0);
            return { rows: [{ used }] };
        }

        if (text.includes('INSERT INTO workspace_usage')) {
            state.workspaceUsage.push({ sql: text, params });
            return { rows: [] };
        }

        if (text.includes('SELECT user_id, tier\n     FROM payments')) {
            const payment = state.payments.get(String(params[0]));
            return { rows: payment ? [{ user_id: payment.user_id, tier: payment.tier }] : [] };
        }

        if (text.includes('UPDATE api_keys')) {
            return { rows: [] };
        }

        if (text.includes('SELECT created_at FROM users WHERE id = $1')) {
            const user = state.users.get(String(params[0]));
            return { rows: user ? [{ created_at: user.created_at }] : [] };
        }

        if (text.includes('INSERT INTO scan_pack_credits') || text.includes('INSERT INTO scan_pack_transactions') || text.includes('INSERT INTO tier_credit_bonus_grants')) {
            return { rows: [] };
        }

        return { rows: [] };
    },
};

vi.mock('../services/postgresql.js', () => ({
    getPool: () => fakeDb,
    executeTransaction: async (fn: (client: typeof fakeDb) => Promise<unknown>) => fn(fakeDb),
}));

vi.mock('../models/User.js', () => ({
    default: {
        findById: vi.fn(async (userId: string) => state.users.get(userId) || null),
    },
}));

vi.mock('../models/Payment.js', () => ({
    default: {
        findLatestByUser: vi.fn(),
    },
}));

vi.mock('../services/notificationService.js', () => ({
    createUserNotification: vi.fn(async (payload: Record<string, unknown>) => {
        state.notifications.push(payload);
    }),
}));

vi.mock('../services/emailService.js', () => ({
    sendPaymentConfirmationEmail: vi.fn(async () => undefined),
    sendSubscriptionActivatedEmail: vi.fn(async () => undefined),
    sendSubscriptionCancelledEmail: vi.fn(async () => undefined),
    sendPaymentFailedEmail: vi.fn(async () => undefined),
}));

vi.mock('../services/creditLedger.js', () => ({
    appendCreditLedgerEvent: vi.fn(async () => ({ inserted: true })),
    getCreditLedgerBalance: vi.fn(async () => 0),
}));

vi.mock('../services/paymentStateLedger.js', () => ({
    recordPaymentMutation: vi.fn(async (_client: unknown, payload: Record<string, unknown>) => {
        state.paymentMutations.push(payload);
    }),
}));

vi.mock('../services/growthEngineService.js', () => ({
    recordGrowthWorkflowEvent: vi.fn(async (payload: Record<string, unknown>) => {
        state.growthEvents.push(payload);
    }),
}));

vi.mock('../services/agencyEventBus.js', () => ({
    emitAgencyEvent: vi.fn(async (_eventType: string, payload: Record<string, unknown>) => {
        state.agencyEvents.push(payload);
    }),
}));

vi.mock('../services/referralCredits.js', () => ({
    settleReferralCreditsIfEligible: vi.fn(),
}));

vi.mock('../services/trialService.js', () => ({
    handleTrialConversionFromStripe: vi.fn(),
}));

vi.mock('../lib/analytics.js', () => ({
    trackEvent: vi.fn(async () => undefined),
}));

vi.mock('../lib/utils/stripe.js', () => ({
    getStripeInstance: vi.fn(),
}));

vi.mock('../services/scanPackCredits.js', () => ({
    SCAN_PACKS: {},
    getAvailablePackCredits: vi.fn(async () => 0),
    getEffectivePackScans: vi.fn(),
    getPackBonusPercentForTier: vi.fn(() => 0),
    getScanPackByKey: vi.fn(),
    getScanPacksForTier: vi.fn(() => []),
    isTierEligibleForPack: vi.fn(() => false),
    grantPackCreditsFromCheckoutSession: vi.fn(),
}));

import { CANONICAL_BILLING_PLANS } from '@aivis/shared-types/server';
import { getWorkspaceEntitlements } from '../services/entitlements.js';
import {
    handleInvoicePaymentFailed,
    handleSubscriptionDeleted,
    handleSubscriptionUpdated,
} from '../controllers/paymentController.js';

describe('billing lifecycle simulation', () => {
    beforeEach(() => {
        resetState();
        state.users.set('user-1', {
            id: 'user-1',
            email: 'owner@example.com',
            name: 'Owner',
            tier: 'observer',
            stripe_subscription_id: null,
            stripe_customer_id: null,
            trial_ends_at: null,
            created_at: '2026-08-01T00:00:00.000Z',
        });
        state.organizations.set('org-1', { id: 'org-1', owner_user_id: 'user-1' });
        state.workspaces.set('ws-1', { id: 'ws-1', organization_id: 'org-1', created_by_user_id: 'user-1' });
    });

    it('upgrades entitlements on active subscription and exposes higher limits', async () => {
        await handleSubscriptionUpdated({
            id: 'sub_123',
            customer: 'cus_123',
            status: 'active',
            current_period_start: 1754006400,
            current_period_end: 1756684800,
            cancel_at_period_end: false,
            metadata: {
                userId: 'user-1',
                workspaceId: 'ws-1',
                tier_key: 'starter',
                billing_period: 'monthly',
            },
            items: { data: [{ price: { id: '' } }] },
        }, fakeDb as any);

        const entitlements = await getWorkspaceEntitlements('ws-1');

        expect(state.users.get('user-1')?.tier).toBe('starter');
        expect(entitlements.planKey).toBe('starter');
        expect(entitlements.auditLimit).toBe(CANONICAL_BILLING_PLANS.starter.auditLimit);
        expect(entitlements.remainingAudits).toBe(CANONICAL_BILLING_PLANS.starter.auditLimit);
        expect(entitlements.evidenceCreditLimit).toBe(CANONICAL_BILLING_PLANS.starter.auditLimit);
        expect(entitlements.usedEvidenceCredits).toBe(0);
        expect(entitlements.remainingEvidenceCredits).toBe(CANONICAL_BILLING_PLANS.starter.auditLimit);
        expect(entitlements.evidenceUsageBreakdown.image_ocr).toBe(0);
        expect(entitlements.evidenceUsageBreakdown.pdf_page).toBe(0);
        expect(state.subscriptions.get('sub_123')?.status).toBe('active');
        expect(state.payments.get('sub_123')?.subscription_status).toBe('active');
    });

    it('normalizes legacy owner tiers from the database before deriving entitlements', async () => {
        state.users.get('user-1')!.tier = 'premium';

        const entitlements = await getWorkspaceEntitlements('ws-1');

        expect(entitlements.planKey).toBe('signal');
        expect(entitlements.auditLimit).toBe(CANONICAL_BILLING_PLANS.signal.auditLimit);
        expect(entitlements.remainingAudits).toBe(CANONICAL_BILLING_PLANS.signal.auditLimit);
    });

    it('downgrades to observer on cancellation', async () => {
        await handleSubscriptionUpdated({
            id: 'sub_cancel',
            customer: 'cus_123',
            status: 'active',
            current_period_start: 1754006400,
            current_period_end: 1756684800,
            cancel_at_period_end: false,
            metadata: { userId: 'user-1', workspaceId: 'ws-1', tier_key: 'signal', billing_period: 'monthly' },
            items: { data: [{ price: { id: '' } }] },
        }, fakeDb as any);

        await handleSubscriptionDeleted({
            id: 'sub_cancel',
            customer: 'cus_123',
            current_period_start: 1754006400,
            current_period_end: 1756684800,
            cancel_at_period_end: true,
            metadata: { userId: 'user-1', workspaceId: 'ws-1', tier_key: 'signal' },
            items: { data: [{ price: { id: '' } }] },
        }, fakeDb as any);

        const entitlements = await getWorkspaceEntitlements('ws-1');
        expect(state.users.get('user-1')?.tier).toBe('observer');
        expect(entitlements.planKey).toBe('observer');
        expect(state.payments.get('sub_cancel')?.subscription_status).toBe('canceled');
    });

    it('downgrades only after repeated failed payments', async () => {
        state.users.get('user-1')!.tier = 'alignment';
        state.payments.set('sub_fail', {
            id: 'payment-sub_fail',
            user_id: 'user-1',
            tier: 'alignment',
            status: 'active',
            stripe_customer_id: 'cus_123',
            stripe_subscription_id: 'sub_fail',
            subscription_status: 'active',
            current_period_end: new Date('2026-08-31T00:00:00.000Z').toISOString(),
            cancel_at_period_end: false,
            updated_at: new Date().toISOString(),
        });

        await handleInvoicePaymentFailed({
            id: 'in_fail_1',
            subscription: 'sub_fail',
            attempt_count: 3,
            hosted_invoice_url: 'https://stripe.example/invoice',
        }, fakeDb as any);

        expect(state.payments.get('sub_fail')?.subscription_status).toBe('past_due');
        expect(state.users.get('user-1')?.tier).toBe('observer');
    });

    it('treats a delayed subscription webhook as an idempotent state refresh', async () => {
        await handleSubscriptionUpdated({
            id: 'sub_delayed',
            customer: 'cus_123',
            status: 'active',
            current_period_start: 1754006400,
            current_period_end: 1756684800,
            cancel_at_period_end: false,
            metadata: { userId: 'user-1', workspaceId: 'ws-1', tier_key: 'starter', billing_period: 'monthly' },
            items: { data: [{ price: { id: '' } }] },
        }, fakeDb as any);

        await handleSubscriptionUpdated({
            id: 'sub_delayed',
            customer: 'cus_123',
            status: 'active',
            current_period_start: 1754006400,
            current_period_end: 1756684800,
            cancel_at_period_end: false,
            metadata: { userId: 'user-1', workspaceId: 'ws-1', tier_key: 'starter', billing_period: 'monthly' },
            items: { data: [{ price: { id: '' } }] },
        }, fakeDb as any);

        expect(state.subscriptions.size).toBe(1);
        expect(state.payments.size).toBe(1);
        expect(state.users.get('user-1')?.tier).toBe('starter');
    });
});