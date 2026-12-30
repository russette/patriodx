import { randomUUID } from "node:crypto";
import { env, fail, paystack, db, signedInUser, settle } from "./_creator.mjs";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const one = async path => (await db(path))[0];

async function startUnlock(user, postId) {
    if (!UUID.test(postId || "")) throw fail("Unknown post.");
    const post = await one(`exclusive_posts?id=eq.${postId}&select=id,creator_id,price_minor,currency,status`);
    if (!post || post.status !== "published" || !post.price_minor) throw fail("This post is not for sale.");
    if (post.creator_id === user.id) throw fail("This is your own post.");
    if (await one(`creator_payments?buyer_id=eq.${user.id}&post_id=eq.${postId}&status=eq.paid&select=reference`)) throw fail("You already own this post.", 409);
    return { creator_id: post.creator_id, post_id: post.id, amount: post.price_minor, currency: post.currency, kind: "unlock" };
}

async function startSubscription(user, creatorId) {
    if (!UUID.test(creatorId || "") || creatorId === user.id) throw fail("Unknown creator.");
    const plan = await one(`creator_plans?creator_id=eq.${creatorId}&published=is.true&select=*`);
    if (!plan) throw fail("This creator has not opened subscriptions.");
    const current = await one(`creator_subscriptions?subscriber_id=eq.${user.id}&creator_id=eq.${creatorId}&select=status,current_period_end`);
    if (current && current.status !== "pending" && new Date(current.current_period_end) > new Date()) throw fail("You are already subscribed.", 409);

    let code = plan.paystack_plan_code;
    if (!code || plan.paystack_plan_amount !== plan.monthly_minor) {
        const made = await paystack("/plan", { name: `PATRIODX creator ${creatorId}`, interval: "monthly", amount: plan.monthly_minor, currency: plan.currency });
        code = made.plan_code;
        await db(`creator_plans?creator_id=eq.${creatorId}`, { method: "PATCH", body: { paystack_plan_code: code, paystack_plan_amount: plan.monthly_minor } });
    }
    await db("creator_subscriptions?on_conflict=subscriber_id,creator_id", {
        method: "POST", prefer: "resolution=merge-duplicates",
        body: { subscriber_id: user.id, creator_id: creatorId, status: "pending", price_minor: plan.monthly_minor,
                current_period_end: null, plan_code: code, subscription_code: null, email_token: null, customer_email: user.email }
    });
    return { creator_id: creatorId, post_id: null, amount: plan.monthly_minor, currency: plan.currency, kind: "subscription", plan: code };
}

async function cancel(user, creatorId) {
    if (!UUID.test(creatorId || "")) throw fail("Unknown creator.");
    const where = `creator_subscriptions?subscriber_id=eq.${user.id}&creator_id=eq.${creatorId}`;
    const sub = await one(`${where}&select=*`);
    if (!sub) throw fail("No subscription found.", 404);
    let { subscription_code: code, email_token: token } = sub;
    if (!code || !token) {
        const customer = await paystack(`/customer/${encodeURIComponent(sub.customer_email)}`);
        const found = (customer.subscriptions || []).find(x => x.status === "active" && x.plan?.plan_code === sub.plan_code);
        if (found) {
            const full = await paystack(`/subscription/${found.subscription_code}`);
            code = full.subscription_code; token = full.email_token;
        }
    }
    // Never report "cancelled" unless the provider really stopped billing.
    if (!code || !token) throw fail("We could not reach your billing record. Please contact Support.", 409);
    await paystack("/subscription/disable", { code, token });
    await db(where, { method: "PATCH", body: { status: "cancelled", subscription_code: code, email_token: token } });
    return { cancelled: true, access_until: sub.current_period_end };
}

export default async function handler(req, res) {
    try {
        if (req.method !== "POST") throw fail("Method not allowed.", 405);
        const user = await signedInUser(req);
        const { action, postId, creatorId, reference } = req.body || {};

        if (action === "verify") {
            const row = await one(`creator_payments?reference=eq.${encodeURIComponent(reference || "")}&select=buyer_id`);
            if (!row || row.buyer_id !== user.id) throw fail("Payment not found.", 404);
            return res.status(200).json({ paid: await settle(reference) });
        }
        if (action === "cancel") return res.status(200).json(await cancel(user, creatorId));
        if (action !== "unlock" && action !== "subscribe") throw fail("Unknown action.");

        const order = action === "unlock" ? await startUnlock(user, postId) : await startSubscription(user, creatorId);
        const ref = `pxc_${randomUUID().replaceAll("-", "")}`;
        await db("creator_payments", { method: "POST", body: {
            reference: ref, buyer_id: user.id, creator_id: order.creator_id, kind: order.kind,
            post_id: order.post_id, amount_minor: order.amount, currency: order.currency } });
        const tx = await paystack("/transaction/initialize", {
            email: user.email, amount: order.amount, currency: order.currency, reference: ref,
            callback_url: `${env("APP_URL")}/index.html?pxpay=${ref}`,
            ...(order.plan && { plan: order.plan }),
            metadata: { px: order.kind }
        });
        res.status(200).json({ reference: ref, access_code: tx.access_code, authorization_url: tx.authorization_url });
    } catch (error) {
        console.error("creator-pay:", error.message);
        res.status(error.status || 500).json({ error: error.status ? error.message : "Something went wrong." });
    }
}
