import { handleInvoicePaid } from "../controllers/paymentController.js";

function createFakeClient() {
  const state = { insertedKeys: new Set() };
  const calls = [];

  const query = async (sql, params) => {
    calls.push({ sql: String(sql || ""), params });
    const s = String(sql || "");

    if (s.includes("SELECT user_id, tier FROM payments")) {
      return { rows: [{ user_id: "user-abc", tier: "agent_suite_pro" }] };
    }

    if (
      s.startsWith("UPDATE payments") ||
      s.startsWith("INSERT INTO stripe_events") ||
      s.startsWith("UPDATE stripe_events") ||
      s.startsWith("SELECT id FROM stripe_events") ||
      s.startsWith("INSERT INTO scan_pack_transactions") ||
      s.startsWith("INSERT INTO scan_pack_credits") ||
      s.startsWith("UPDATE scan_pack_credits") ||
      s.startsWith("INSERT INTO credit_usage_ledger")
    ) {
      return { rows: [] };
    }

    if (s.includes("INSERT INTO credit_ledger")) {
      const requestId = params?.[4] || null;
      const stripeEventId = params?.[5] || null;
      const key = requestId || stripeEventId || `${params?.[0]}:${params?.[2]}`;
      if (state.insertedKeys.has(key)) {
        return { rows: [] };
      }
      state.insertedKeys.add(key);
      return { rows: [{ id: "uuid-1" }] };
    }

    return { rows: [] };
  };

  return { query, state, calls };
}

(async function main() {
  const { query, state, calls } = createFakeClient();
  const client = { query };

  const invoice = {
    id: "inv_replay_1",
    subscription: "sub_replay_1",
    billing_reason: "subscription_cycle",
  };

  for (let i = 0; i < 3; i++) {
    // eslint-disable-next-line no-await-in-loop
    await handleInvoicePaid(invoice, client);
  }

  console.log("insertedKeys.size =", state.insertedKeys.size);
  console.log("calls:");
  for (const c of calls) {
    console.log("---");
    console.log(c.sql);
    console.log("params:", c.params);
  }
})();
