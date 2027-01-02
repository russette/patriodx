// Shared helpers for creator payments. Secrets come only from Vercel environment variables.
export const env = name => {
    const value = process.env[name];
    if (!value) throw Object.assign(new Error(`Server setting ${name} is missing.`), { status: 500 });
    return value;
};
export const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export async function paystack(path, body) {
    const res = await fetch(`https://api.paystack.co${path}`, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${env("PAYSTACK_SECRET_KEY")}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.status) throw fail(json.message || "The payment provider refused the request.", 502);
    return json.data;
}

// Database access with the service key (server only).
export async function db(path, { method = "GET", body, prefer } = {}) {
    const key = env("SUPABASE_SERVICE_ROLE_KEY");
    const res = await fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, {
        method,
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(prefer && { Prefer: prefer }) },
        body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    if (!res.ok) throw fail("Database request failed.", 500);
    return text ? JSON.parse(text) : null;
}

export async function signedInUser(req) {
    const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
    if (!token) throw fail("Please sign in.", 401);
    const res = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, {
        headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${token}` }
    });
    if (!res.ok) throw fail("Please sign in again.", 401);
    return res.json();
}

// Ask Paystack what really happened, then settle. Never trust the browser.
export async function settle(reference) {
    const tx = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
    if (tx.status !== "success") return false;
    const paid = await db("rpc/px_settle_payment", { method: "POST", body: { p_reference: reference, p_amount: tx.amount, p_currency: tx.currency } });
    // Saving a card must never undo or fail a payment that already went through.
    if (paid) await rememberCard(reference, tx).catch(error => console.error("save card:", error.message));
    return paid;
}

// Keeps Paystack's reusable token (never a card number), only when the buyer ticked "Save this card".
async function rememberCard(reference, tx) {
    const card = tx.authorization;
    if (!card?.reusable || !card.authorization_code || !card.signature || !tx.customer?.email) return;
    const row = (await db(`creator_payments?reference=eq.${encodeURIComponent(reference)}&select=buyer_id,save_card`))[0];
    if (!row?.save_card || !row.buyer_id) return;
    await db("px_saved_cards?on_conflict=user_id,signature", { method: "POST", prefer: "resolution=merge-duplicates", body: {
        user_id: row.buyer_id, authorization_code: card.authorization_code, signature: card.signature, email: tx.customer.email,
        brand: String(card.brand || card.card_type || "").trim(), last4: String(card.last4 || ""), bank: String(card.bank || ""),
        exp_month: String(card.exp_month || ""), exp_year: String(card.exp_year || "") } });
}
