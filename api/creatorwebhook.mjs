// Paystack events for creator payments: renewals, cancellations, failures and refunds.
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { env, db, settle } from "./_creator.mjs";

async function rawBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
}

export default async function handler(req, res) {
    try {
        const raw = await rawBody(req);
        const expected = createHmac("sha512", env("PAYSTACK_SECRET_KEY")).update(raw).digest("hex");
        const given = String(req.headers["x-paystack-signature"] || "");
        if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return res.status(401).end();

        const { event, data } = JSON.parse(raw.toString());
        const email = data.customer?.email;
        const planCode = data.plan?.plan_code || data.plan_object?.plan_code || data.subscription?.plan?.plan_code;
        const mine = planCode && email
            ? `creator_subscriptions?plan_code=eq.${encodeURIComponent(planCode)}&customer_email=eq.${encodeURIComponent(email)}` : null;

        if (event?.startsWith("transfer.") && data.reference?.startsWith("pxpo_")) {
            const state = { "transfer.success": "paid", "transfer.failed": "failed", "transfer.reversed": "reversed" }[event];
            if (state) await db("rpc/px_finish_payout", { method: "POST", body: { p_reference: data.reference, p_status: state, p_note: data.reason || null } });
        } else if (event === "charge.success") {
            const known = (await db(`creator_payments?reference=eq.${encodeURIComponent(data.reference)}&select=reference`))[0];
            if (!known && mine) {                       // a monthly renewal
                const sub = (await db(`${mine}&select=subscriber_id,creator_id`))[0];
                if (sub) await db("creator_payments?on_conflict=reference", { method: "POST", prefer: "resolution=ignore-duplicates",
                    body: { reference: data.reference, buyer_id: sub.subscriber_id, creator_id: sub.creator_id,
                            kind: "subscription", amount_minor: data.amount, currency: data.currency } });
            }
            if (known || mine) await settle(data.reference);
        } else if (event === "subscription.create" && mine) {
            await db(mine, { method: "PATCH", body: { subscription_code: data.subscription_code, email_token: data.email_token } });
        } else if ((event === "subscription.disable" || event === "subscription.not_renew") && mine) {
            await db(`${mine}&status=neq.pending`, { method: "PATCH", body: { status: "cancelled" } });
        } else if (event === "invoice.payment_failed" && mine) {
            await db(`${mine}&status=eq.active`, { method: "PATCH", body: { status: "past_due" } });
        } else if (event === "refund.processed") {
            const ref = data.transaction_reference || data.transaction?.reference;
            if (ref) await db(`creator_payments?reference=eq.${encodeURIComponent(ref)}&status=eq.paid`, { method: "PATCH", body: { status: "refunded" } });
        }
        res.status(200).json({ received: true });
    } catch (error) {
        console.error("creator-webhook:", error.message);
        res.status(500).end();           // Paystack retries later
    }
}
