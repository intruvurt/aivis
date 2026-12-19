/**
 * The Billing page's renewal line.
 *
 * /api/payment/subscription returns currentPeriodEnd only for a Stripe
 * subscription. A plan assigned another way (granted by an admin, or bought
 * without a recurring subscription) has none, and the page used to say
 * "Renews on: Not applicable", which reads as a fault on an active plan.
 */
export interface RenewalInput {
  status: string;
  currentPeriodEnd: string | null;
  trial?: { active?: boolean; endsAt?: string | null };
}

export function renewalLabel(sub: RenewalInput, formatDate: (iso: string) => string): string {
  const date = (iso: string | null | undefined) => {
    if (!iso) return null;
    const t = Date.parse(iso);
    return Number.isFinite(t) ? formatDate(iso) : null;
  };

  const trialEnd = sub.trial?.active ? date(sub.trial.endsAt) : null;
  if (sub.status === 'trialing' && trialEnd) return `Trial ends on ${trialEnd}`;

  const periodEnd = date(sub.currentPeriodEnd);
  if (sub.status === 'canceled') {
    return periodEnd ? `Canceled. Access ends on ${periodEnd}` : 'Canceled. No further renewals';
  }
  if (periodEnd) return `Renews on ${periodEnd}`;
  return 'Does not renew automatically. No recurring card subscription is on file for this plan';
}
