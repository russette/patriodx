/* =========================================================
   PATRIODX PLUS - load after social-hub.js.
   Subscriptions and unlocking, sharing, reply and forward,
   profile Exclusive / Jobs / Saved, saved grid, support, speed.
   Needs platform.sql and the /api/creator-* files.
========================================================= */
(function setupPATRIODXPlus() {
    "use strict";

    const $ = id => document.getElementById(id);
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const toast = (m, t = "info") => showPATRIODXToast(m, t);
    const money = (minor, currency = "USD") =>
        new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);
    const PROFILE = "id, username, display_name, avatar_url, is_owner, is_verified, verification_tier, " +
        "verification_expires_at, show_badge, identity_changed_at";
    const nameOf = p => p?.display_name || p?.username || "PATRIODX member";
    const creator = p => window.patriodxCreatorHTML ? window.patriodxCreatorHTML(p) : `<strong>${esc(nameOf(p))}</strong>`;
    const must = result => { if (result.error) throw result.error; return result.data; };

    async function profiles(ids) {
        const list = [...new Set(ids.filter(Boolean))];
        if (!list.length) return new Map();
        const { data } = await supabaseClient.from("profiles").select(PROFILE).in("id", list);
        return new Map((data || []).map(p => [p.id, p]));
    }

    /* ---------- one full-screen panel used by every screen here ---------- */
    const stack = [];
    let lockedAt = 0;
    // Freeze the page behind any sheet, and let Back close the sheet first.
    function overlay(el, onClose) {
        const entry = { el };
        if (!stack.length) {
            lockedAt = window.scrollY;
            Object.assign(document.body.style, { position: "fixed", top: `-${lockedAt}px`, left: "0", right: "0" });
        }
        entry.remove = () => {
            stack.splice(stack.indexOf(entry), 1);
            el.remove();
            onClose?.();
            if (!stack.length) {
                Object.assign(document.body.style, { position: "", top: "", left: "", right: "" });
                window.scrollTo({ top: lockedAt, behavior: "instant" });
            }
        };
        stack.push(entry);
        history.pushState({ ...(history.state || {}), pxp: stack.length }, "");
        // call to close (same path as the Back button)
        return () => { if (stack[stack.length - 1] === entry) history.back(); };
    }
    window.patriodxOverlay = overlay;
    window.patriodxOverlayOpen = () => stack.length > 0;

    // Swipe in from the left edge to go back (iPhone apps have no built-in gesture).
    function edgeSwipe(el) {
        let start = null;
        el.addEventListener("touchstart", e => { start = e.touches[0].clientX < 28 ? e.touches[0] : null; }, { passive: true });
        el.addEventListener("touchend", e => {
            const end = e.changedTouches[0];
            if (start && end.clientX - start.clientX > 80 && Math.abs(end.clientY - start.clientY) < 70) history.back();
            start = null;
        }, { passive: true });
    }

    // A creator's name inside a sheet or page: close it first, then open the profile.
    document.addEventListener("click", event => {
        const link = event.target.closest(".pxp [data-px-profile]");
        if (!link) return;
        event.stopPropagation();
        history.back();
        setTimeout(() => loadPublicProfile(link.dataset.pxProfile), 120);
    }, true);

    function panel(title, html = "", kind = "page") {
        const el = document.createElement("div");
        el.className = `pxp is-${kind}`;
        el.innerHTML = `<div class="pxp-box" role="dialog" aria-label="${esc(title)}">
            <header><button type="button" class="pxp-back" aria-label="Back">&#8592;</button><h3>${esc(title)}</h3></header>
            <div class="pxp-body">${html}</div></div>`;
        const close = overlay(el);
        if (kind === "page") edgeSwipe(el);
        else {
            let from = null; // drag the sheet's header down to close it
            const head = el.querySelector("header");
            head.addEventListener("touchstart", e => { from = e.touches[0].clientY; }, { passive: true });
            head.addEventListener("touchend", e => { if (from !== null && e.changedTouches[0].clientY - from > 60) close(); from = null; }, { passive: true });
        }
        el.querySelector(".pxp-back").onclick = () => history.back();
        el.addEventListener("click", e => { if (e.target === el) history.back(); });
        document.body.appendChild(el);
        return { el, body: el.querySelector(".pxp-body"), close };
    }
    window.addEventListener("popstate", event => {
        const top = stack[stack.length - 1];
        if (!top) return;
        event.stopImmediatePropagation(); // Back closes the panel, not the page
        top.remove();
    }, true);
    const empty = text => `<p class="pxp-muted">${esc(text)}</p>`;
    const failed = (body, error) => {
        console.error(error);
        body.innerHTML = empty(/does not exist|schema cache/i.test(error?.message || "")
            ? "This is not switched on yet. Run platform.sql in Supabase." : "Could not load this. Please try again.");
    };

    /* ======================= payments ======================= */
    async function server(payload) {
        const { data } = await supabaseClient.auth.getSession();
        const token = data?.session?.access_token;
        if (!token) throw new Error("Please sign in again.");
        const res = await fetch("/api/creator-pay", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify(payload)
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json) throw new Error(json?.error || "Payments are not set up yet. You have not been charged.");
        return json;
    }

    async function verify(reference) {
        try {
            const { paid } = await server({ action: "verify", reference });
            toast(paid ? "Payment confirmed." : "Payment not completed. Nothing was unlocked.", paid ? "success" : "info");
            return paid;
        } catch (error) { toast(error.message, "error"); return false; }
    }

    async function openPost(postId) {
        const view = panel("Exclusive", empty("Loading..."));
        try {
            const post = must(await supabaseClient.from("exclusive_posts").select("*").eq("id", postId).maybeSingle());
            if (!post) { view.body.innerHTML = empty("This post is not available to you."); return; }
            const who = (await profiles([post.creator_id])).get(post.creator_id);
            const access = must(await supabaseClient.rpc("px_has_access", { p_post: post.id })) === true;
            const preview = post.preview_path
                ? supabaseClient.storage.from("exclusive-previews").getPublicUrl(post.preview_path).data.publicUrl : "";
            let media = preview ? `<img src="${esc(preview)}" alt="Preview">` : "";
            if (access) {
                const url = must(await supabaseClient.storage.from("exclusive-media").createSignedUrl(post.media_path, 600)).signedUrl;
                media = post.media_type === "video"
                    ? `<video src="${esc(url)}" controls playsinline controlsList="nodownload"></video>`
                    : `<img src="${esc(url)}" alt="${esc(post.title)}">`;
            }
            const sells = post.price_minor && !access;
            const subscribers = !access && /subscribers/.test(post.access_mode);
            view.body.innerHTML = `${creator(who)}${media}<h4>${esc(post.title)}</h4><p>${esc(post.description)}</p>
                ${sells ? `<p class="pxp-price">${money(post.price_minor, post.currency)} <small>one-time payment, no renewal</small></p>
                    <button type="button" class="pxp-btn" data-buy>Unlock content</button>` : ""}
                ${subscribers ? `<button type="button" class="pxp-btn is-quiet" data-sub>See subscription</button>` : ""}
                ${!access && post.access_mode === "followers" ? empty("Follow this creator to see this post.") : ""}`;
            if (access) community(view.body, post);
            const buy = view.body.querySelector("[data-buy]");
            if (buy) payButton(buy, { action: "unlock", postId: post.id }, () => { view.close(); setTimeout(() => openPost(post.id), 250); },
                { title: post.title, minor: post.price_minor, currency: post.currency });
            if (post.creator_id !== currentUser?.id) supabaseClient.rpc("px_track", { p_creator: post.creator_id, p_type: "post_view", p_ref: post.id }).then(() => { }, () => { });
            view.body.querySelector("[data-sub]")?.addEventListener("click", () => openOffer(post.creator_id));
        } catch (error) { failed(view.body, error); }
    }

    /* Likes, reviews, comments and replies. The database only lets people with access read or write them. */
    async function community(root, post) {
        const box = document.createElement("div");
        box.className = "px-community";
        root.appendChild(box);
        const me = currentUser.id, mine = post.creator_id === me;
        const draw = async () => {
            const [likes, reviews, comments] = await Promise.all([
                supabaseClient.from("exclusive_likes").select("user_id").eq("post_id", post.id),
                supabaseClient.from("exclusive_reviews").select("user_id, rating, body").eq("post_id", post.id),
                supabaseClient.from("exclusive_comments").select("id, user_id, parent_id, body, created_at").eq("post_id", post.id).order("created_at").limit(200)
            ]);
            if (likes.error || reviews.error || comments.error) { box.innerHTML = ""; return; }
            const L = likes.data || [], R = reviews.data || [], C = comments.data || [];
            const people = await profiles([...R.map(r => r.user_id), ...C.map(c => c.user_id)]);
            const liked = L.some(l => l.user_id === me), own = R.find(r => r.user_id === me);
            const average = R.length ? (R.reduce((n, r) => n + r.rating, 0) / R.length).toFixed(1) : "";
            const line = (c, reply) => `<div class="px-comment${reply ? " is-reply" : ""}"><strong data-person="${esc(c.user_id)}" role="button" tabindex="0">${esc(nameOf(people.get(c.user_id)))}</strong>
                <small>${esc(window.patriodxAgo?.(c.created_at) || "")}</small><p>${esc(c.body)}</p>
                ${reply ? "" : `<button type="button" data-reply="${esc(c.id)}">Reply</button>`}
                ${c.user_id === me || mine ? `<button type="button" data-delete="${esc(c.id)}">Delete</button>` : ""}</div>`;
            box.innerHTML = `
                <p><button type="button" class="pxp-btn is-quiet" data-like aria-pressed="${liked}">${liked ? "\u2665 Liked" : "\u2661 Like"} &middot; ${L.length}</button>
                    <span class="pxp-muted">${C.length} comment${C.length === 1 ? "" : "s"}${R.length ? ` &middot; \u2605 ${average} (${R.length})` : ""}</span></p>
                ${mine ? "" : `<form class="pxp-form" data-review><label>Your rating<select name="rating">${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${own?.rating === n ? "selected" : ""}>${"\u2605".repeat(n)}</option>`).join("")}</select></label>
                    <label>Review (optional)<textarea name="body" maxlength="1000" rows="2">${esc(own?.body || "")}</textarea></label>
                    <button type="submit" class="pxp-btn is-quiet">${own ? "Update review" : "Post review"}</button></form>`}
                ${R.filter(r => r.body).map(r => `<div class="px-comment"><strong>${esc(nameOf(people.get(r.user_id)))}</strong> ${"\u2605".repeat(r.rating)}<p>${esc(r.body)}</p></div>`).join("")}
                <h4>Comments</h4>
                ${C.filter(c => !c.parent_id).map(c => line(c) + C.filter(r => r.parent_id === c.id).map(r => line(r, true)).join("")).join("") || empty("No comments yet.")}
                <form class="pxp-form" data-comment><p class="pxp-muted" data-replying hidden></p>
                    <label>Add a comment<textarea name="body" maxlength="1000" rows="2" required></textarea></label>
                    <button type="submit" class="pxp-btn">Send</button></form>`;
            let parent = null;
            box.querySelectorAll("[data-person]").forEach(name => name.onclick = () => {
                history.back(); // close the post, then open the person
                setTimeout(() => loadPublicProfile(name.dataset.person), 250);
            });
            const check = result => { if (result.error) toast("That could not be saved. Your access may have ended.", "error"); return draw(); };
            box.querySelector("[data-like]").onclick = async () => check(liked
                ? await supabaseClient.from("exclusive_likes").delete().eq("post_id", post.id).eq("user_id", me)
                : await supabaseClient.from("exclusive_likes").insert({ post_id: post.id }));
            const review = box.querySelector("[data-review]");
            if (review) review.onsubmit = async e => {
                e.preventDefault();
                const row = { rating: Number(review.elements.rating.value), body: review.elements.body.value.trim() };
                check(own ? await supabaseClient.from("exclusive_reviews").update(row).eq("post_id", post.id).eq("user_id", me)
                    : await supabaseClient.from("exclusive_reviews").insert({ post_id: post.id, ...row }));
            };
            const form = box.querySelector("[data-comment]");
            box.querySelectorAll("[data-reply]").forEach(b => b.onclick = () => {
                parent = b.dataset.reply;
                const note = box.querySelector("[data-replying]");
                note.hidden = false;
                note.textContent = `Replying to ${b.parentElement.querySelector("strong").textContent}`;
                form.elements.body.focus();
            });
            box.querySelectorAll("[data-delete]").forEach(b => b.onclick = async () => {
                if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to delete"; return; }
                check(await supabaseClient.from("exclusive_comments").delete().eq("id", b.dataset.delete));
            });
            form.onsubmit = async e => {
                e.preventDefault();
                const body = form.elements.body.value.trim();
                if (!body) return;
                form.querySelector("button").disabled = true;
                check(await supabaseClient.from("exclusive_comments").insert({ post_id: post.id, parent_id: parent, body }));
            };
        };
        draw().catch(error => console.warn("Comments:", error));
    }

    async function viewJob(jobId) {
        const view = panel("Job", empty("Loading..."));
        const { data: job } = await supabaseClient.from("job_posts").select("*").eq("id", jobId).maybeSingle();
        if (!job) { view.body.innerHTML = empty("This job is no longer available."); return; }
        const who = (await profiles([job.business_id])).get(job.business_id);
        const own = job.business_id === currentUser?.id;
        view.body.innerHTML = `${creator(who)}<h4>${esc(job.title)}</h4><p class="pxp-muted">${esc(job.location || "Location not stated")}</p>
            <p class="pxp-lines">${esc(job.description)}</p>
            <button type="button" class="pxp-btn" data-go>${own ? "View applications" : job.status === "open" ? "Apply" : "Closed"}</button>`;
        const go = view.body.querySelector("[data-go]");
        go.disabled = !own && job.status !== "open";
        go.onclick = () => own ? applicants(jobId) : applyForJob(jobId);
    }

    const PLAN = "creator_id, monthly_minor, currency, benefits, description, published";
    async function openOffer(creatorId) {
        const view = panel("Subscribe", empty("Loading..."));
        try {
            const plan = must(await supabaseClient.from("creator_plans").select(PLAN).eq("creator_id", creatorId).maybeSingle());
            const who = (await profiles([creatorId])).get(creatorId);
            if (!plan?.published) {
                view.body.innerHTML = `
                    <div class="pxp-hero"><span class="pxp-avatar">${who?.avatar_url ? `<img src="${esc(who.avatar_url)}" alt="">` : esc(nameOf(who).charAt(0).toUpperCase())}</span>
                        <h2>${esc(nameOf(who))}${who ? getPATRIODXBadge(who) : ""}</h2></div>
                    <div class="pxp-card"><h4>Subscriptions are not open yet</h4>
                        <p>${esc(nameOf(who))} has not set a monthly price, so there is nothing to pay for yet.</p></div>`;
                return;
            }
            const posts = must(await supabaseClient.from("exclusive_posts").select("title, media_type")
                .eq("creator_id", creatorId).eq("status", "published").order("created_at", { ascending: false }).limit(5)) || [];
            view.body.innerHTML = `
                <div class="pxp-hero"><span class="pxp-avatar">${who?.avatar_url ? `<img src="${esc(who.avatar_url)}" alt="">` : esc(nameOf(who).charAt(0).toUpperCase())}</span>
                    <h2>${esc(nameOf(who))}${who ? getPATRIODXBadge(who) : ""}</h2><p>${esc(plan.description)}</p></div>
                <div class="pxp-card"><h4>Subscription perks</h4><p>Exclusive posts for subscribers</p>
                    ${plan.benefits ? `<p class="pxp-lines">${esc(plan.benefits)}</p>` : ""}</div>
                ${posts.length ? `<div class="pxp-card"><h4>Recent exclusive posts</h4>${posts.map(p => `<p>${esc(p.title)} <small class="pxp-muted">${esc(p.media_type)}</small></p>`).join("")}</div>` : ""}
                <div class="pxp-cta"><button type="button" class="pxp-btn" data-go>Subscribe &middot; ${money(plan.monthly_minor, plan.currency)}/month</button>
                    <small class="pxp-muted">Renews every month until you cancel. Access lasts until the paid month ends.</small></div>`;
            payButton(view.body.querySelector("[data-go]"), { action: "subscribe", creatorId }, () => view.close(),
                { title: `Monthly subscription to ${nameOf(who)}`, minor: plan.monthly_minor, currency: plan.currency });
        } catch (error) { failed(view.body, error); }
    }

    async function openMoney() {
        const view = panel("Subscriptions and purchases", empty("Loading..."));
        try {
            const me = currentUser.id;
            const [subs, pays, plan] = await Promise.all([
                supabaseClient.from("creator_subscriptions").select("subscriber_id, creator_id, status, price_minor, current_period_end"),
                supabaseClient.from("creator_payments").select("*").order("created_at", { ascending: false }).limit(200),
                supabaseClient.from("creator_plans").select(PLAN).eq("creator_id", me).maybeSingle()
            ]);
            const S = must(subs) || [], P = must(pays) || [];
            const mine = S.filter(s => s.subscriber_id === me), fans = S.filter(s => s.creator_id === me);
            const bought = P.filter(p => p.buyer_id === me), earned = P.filter(p => p.creator_id === me && p.status === "paid");
            const people = await profiles([...mine.map(s => s.creator_id), ...fans.map(s => s.subscriber_id)]);
            const live = s => new Date(s.current_period_end) > new Date();
            const day = d => new Date(d).toLocaleDateString();
            const net = rows => rows.reduce((n, p) => n + p.amount_minor - p.commission_minor, 0);
            const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
            const active = fans.filter(live);

            view.body.innerHTML = `
                <h4>My subscriptions</h4>${mine.length ? mine.map(s => `<div class="pxp-row">${creator(people.get(s.creator_id))}
                    <span>${money(s.price_minor)} / month<br><small>${live(s)
                        ? (s.status === "cancelled" ? "Ends " : "Renews ") + day(s.current_period_end) : "Expired"}</small></span>
                    ${live(s) && s.status !== "cancelled" ? `<button type="button" class="pxp-btn is-quiet" data-cancel="${esc(s.creator_id)}">Cancel</button>` : ""}
                </div>`).join("") : empty("No subscriptions yet.")}
                <h4>My purchases and payments</h4>${bought.length ? bought.map(p => `<div class="pxp-row">
                    <span>${p.kind === "unlock" ? "Unlocked post" : "Subscription"}<br><small>${day(p.created_at)} &middot; ${esc(p.status)}</small></span>
                    <span>${money(p.amount_minor, p.currency)}${p.charge_currency ? `<br><small>charged ${money(p.charge_amount_minor, p.charge_currency)}</small>` : ""}</span>
                    ${p.kind === "unlock" && p.status === "paid" && p.post_id ? `<button type="button" class="pxp-btn" data-open="${esc(p.post_id)}">Open</button>` : ""}
                </div>`).join("") : empty("No purchases yet.")}
                <h4>Saved cards</h4><div data-cards>${empty("Loading...")}</div>
                <div data-currencies></div>
                <h4>Creator earnings</h4>
                <p>Total after commission: <strong>${money(net(earned))}</strong><br>This month: <strong>${money(net(earned.filter(p => new Date(p.paid_at) >= monthStart)))}</strong><br>
                Active subscribers: <strong>${active.length}</strong> &middot; Monthly recurring: <strong>${money(active.filter(s => s.status === "active").reduce((n, s) => n + s.price_minor, 0))}</strong><br>
                Purchases: <strong>${earned.filter(p => p.kind === "unlock").length}</strong></p>
                ${fans.length ? fans.map(s => `<div class="pxp-row">${creator(people.get(s.subscriber_id))}<span><small>${live(s) ? "Active" : "Expired"}</small></span></div>`).join("") : ""}
                <h4>Payouts</h4><div data-payouts>${empty("Loading...")}</div>
                <h4>My subscription offer</h4>
                <form class="pxp-form">
                    <label>Monthly price (USD)<input name="price" inputmode="decimal" required value="${plan.data ? (plan.data.monthly_minor / 100).toFixed(2) : ""}"></label>
                    <label>Description<textarea name="description" maxlength="500" rows="2">${esc(plan.data?.description || "")}</textarea></label>
                    <label>Benefits, one per line<textarea name="benefits" maxlength="500" rows="4">${esc(plan.data?.benefits || "")}</textarea></label>
                    <label class="pxp-check"><input type="checkbox" name="published" ${plan.data?.published ? "checked" : ""}> Show the Subscribe button on my profile</label>
                    <button type="submit" class="pxp-btn">Save offer</button>
                </form>`;

            view.body.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openPost(b.dataset.open));
            view.body.querySelectorAll("[data-cancel]").forEach(b => b.onclick = async () => {
                if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to cancel"; return; }
                b.disabled = true;
                try { await server({ action: "cancel", creatorId: b.dataset.cancel }); b.textContent = "Cancelled"; toast("Subscription cancelled.", "success"); }
                catch (error) { b.disabled = false; toast(error.message, "error"); }
            });
            fillCards(view.body.querySelector("[data-cards]"));
            fillCurrencies(view.body.querySelector("[data-currencies]"));
            fillPayouts(view.body.querySelector("[data-payouts]"));
            view.body.querySelector("form").onsubmit = async e => {
                e.preventDefault();
                const f = e.target.elements;
                const monthly = Math.round(Number(f.price.value) * 100);
                if (!(monthly >= 99 && monthly <= 9999)) return toast("Enter a price from $0.99 to $99.99.", "warning");
                const row = { creator_id: me, monthly_minor: monthly, description: f.description.value.trim(),
                    benefits: f.benefits.value.trim(), published: f.published.checked, updated_at: new Date().toISOString() };
                // yearly_minor is required by the older table; monthly is what is sold.
                row.yearly_minor = Math.max(99, monthly * 10);
                const saved = await supabaseClient.from("creator_plans").upsert(row, { onConflict: "creator_id" });
                toast(!saved.error ? "Offer saved."
                    : /row-level|violates/i.test(saved.error.message) ? "You need Premium, an active creator account and a verified ID."
                    : saved.error.message, saved.error ? "error" : "success");
            };
        } catch (error) { failed(view.body, error); }
    }

    async function fillPayouts(box) {
        const [account, history] = await Promise.all([
            supabaseClient.from("creator_payout_accounts").select("bank_name, account_last4, currency").maybeSingle(),
            supabaseClient.from("creator_payouts").select("amount_minor, currency, status, created_at")
                .eq("creator_id", currentUser.id).order("created_at", { ascending: false }).limit(50)
        ]);
        if (account.error || history.error) { box.innerHTML = empty("Payouts are not switched on yet."); return; }
        const a = account.data;
        box.innerHTML = `
            <p class="pxp-muted">${a ? `Paying to ${esc(a.bank_name)} ••••${esc(a.account_last4)} (${esc(a.currency)}).`
                : "Add a bank account to be paid."} Earnings are sent automatically once they pass the refund hold and minimum, when payouts are switched on.</p>
            ${(history.data || []).map(p => `<div class="pxp-row"><span>${new Date(p.created_at).toLocaleDateString()}<br><small>${esc(p.status)}</small></span>
                <span>${money(p.amount_minor, p.currency)}</span></div>`).join("")}
            <form class="pxp-form" data-account>
                <label>Currency<select name="currency">${["USD", "NGN", "GHS", "ZAR", "KES"].map(c => `<option>${c}</option>`).join("")}</select></label>
                <label>Bank<select name="bank" required><option value="">Choose currency first</option></select></label>
                <label>Account number<input name="number" inputmode="numeric" autocomplete="off" required></label>
                <label>Account holder name<input name="holder" autocomplete="name" required></label>
                <button type="submit" class="pxp-btn">${a ? "Change bank account" : "Save bank account"}</button>
            </form>
            <p class="pxp-muted">Your earnings are paid in the currency they were charged in (USD for Exclusive). Paystack only sends to banks in the countries it supports.</p>`;
        const form = box.querySelector("form"), f = form.elements;
        const loadBanks = async () => {
            f.bank.innerHTML = `<option value="">Loading banks...</option>`;
            try {
                const { banks } = await server({ action: "banks", currency: f.currency.value });
                f.bank.innerHTML = `<option value="">${banks.length ? "Choose your bank" : "No banks for this currency"}</option>` +
                    banks.map(b => `<option value="${esc(b.code)}">${esc(b.name)}</option>`).join("");
            } catch (error) { f.bank.innerHTML = `<option value="">${esc(error.message)}</option>`; }
        };
        f.currency.value = a?.currency || "USD";
        f.currency.onchange = loadBanks;
        f.bank.onfocus = () => { if (f.bank.options.length === 1) loadBanks(); };
        loadBanks();
        form.onsubmit = async e => {
            e.preventDefault();
            const button = form.querySelector("button");
            button.disabled = true;
            try {
                await server({ action: "payout-account", currency: f.currency.value, bankCode: f.bank.value,
                    accountNumber: f.number.value, accountName: f.holder.value });
                toast("Bank account saved.", "success");
                fillPayouts(box);
            } catch (error) { button.disabled = false; toast(error.message, "error"); }
        };
    }

    /* ======================= profiles ======================= */
    async function fillProfileTab(box, userId, kind) {
        const stale = () => box.dataset.key !== `${userId}:${kind}`;
        box.dataset.key = `${userId}:${kind}`;
        box.innerHTML = empty("Loading...");
        const tile = (attr, src, label) => `<button type="button" ${attr}>${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ""}<span>${label}</span></button>`;
        try {
            let html;
            if (kind === "exclusive") {
                const rows = must(await supabaseClient.from("exclusive_posts").select("*").eq("creator_id", userId)
                    .eq("status", "published").order("created_at", { ascending: false }).limit(60)) || [];
                html = rows.length ? `<div class="pxp-grid">${rows.map(p => tile(`data-open="${esc(p.id)}"`,
                    p.preview_path ? supabaseClient.storage.from("exclusive-previews").getPublicUrl(p.preview_path).data.publicUrl : "",
                    esc(p.title) + (p.price_minor ? " &middot; " + money(p.price_minor) : ""))).join("")}</div>` : empty("No exclusive posts.");
            } else if (kind === "marketplace") {
                const shops = must(await supabaseClient.from("marketplace_seller_profiles").select("business_id").eq("seller_id", userId)) || [];
                const rows = shops.length ? must(await supabaseClient.from("marketplace_products").select("id, name, price, image_url")
                    .in("business_id", shops.map(s => s.business_id)).order("created_at", { ascending: false }).limit(60)) || [] : [];
                html = rows.length ? `<div class="pxp-grid">${rows.map(p => tile("data-shop", p.image_url,
                    esc(p.name) + " &middot; " + money(Math.round(Number(p.price) * 100)))).join("")}</div>` : empty("No Marketplace listings.");
            } else {
                const rows = must(await supabaseClient.from("job_posts").select("*").eq("business_id", userId)
                    .order("created_at", { ascending: false }).limit(30)) || [];
                html = rows.length ? rows.map(j => `<article class="pxp-card"><h4>${esc(j.title)}</h4>
                    <p class="pxp-muted">${esc(j.location)} &middot; ${esc(j.status)}</p><p class="pxp-lines">${esc(j.description)}</p>
                    ${/^https:\/\//i.test(j.apply_link || "") ? `<a class="pxp-btn" href="${esc(j.apply_link)}" target="_blank" rel="noopener noreferrer">Apply</a>` : ""}
                </article>`).join("") : empty("No job posts.");
            }
            if (stale()) return;
            box.innerHTML = html;
            box.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openPost(b.dataset.open));
            box.querySelectorAll("[data-shop]").forEach(b => b.onclick = () => navigatePATRIODX("marketplace"));
        } catch (error) { if (!stale()) failed(box, error); }
    }

    // Exclusive, Marketplace and Jobs sit in the same line as Posts, Media and Reposts.
    function profileTabs(bar, own) {
        if (!bar) return;
        const holder = bar.parentElement;
        const box = document.createElement("div");
        box.className = "pxp-tabpanel";
        holder.appendChild(box);
        bar.classList.add("pxp-tabline");
        [["exclusive", "gem", "Exclusive"], ["marketplace", "shopping-bag", "Market"], ["jobs", "briefcase", "Jobs"]].forEach(([kind, icon, label]) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "public-profile-tab";
            b.setAttribute("role", "tab");
            b.dataset.pxpTab = kind;
            b.setAttribute("aria-label", label);
            b.title = label;
            b.innerHTML = `<i data-lucide="${icon}"></i><span>${label}</span>`;
            bar.appendChild(b);
        });
        const reset = () => {
            holder.classList.remove("pxp-showing");
            bar.querySelectorAll("[data-pxp-tab]").forEach(b => b.classList.remove("is-active"));
            box.dataset.key = "";
        };
        bar.addEventListener("click", e => {
            const tab = e.target.closest(".public-profile-tab");
            if (!tab) return;
            if (!tab.dataset.pxpTab) return reset(); // the original tabs take over
            const userId = own ? currentUser?.id : viewedProfileUserId;
            if (!userId) return;
            bar.querySelectorAll(".public-profile-tab").forEach(b => {
                b.classList.toggle("is-active", b === tab);
                b.setAttribute("aria-selected", String(b === tab));
            });
            holder.classList.add("pxp-showing");
            fillProfileTab(box, userId, tab.dataset.pxpTab);
        });
        // A different person's profile starts on Posts again.
        const name = $("publicProfileFollowButton");
        if (!own && name) new MutationObserver(() => {
            if (box.dataset.key && !box.dataset.key.startsWith(viewedProfileUserId + ":")) {
                reset();
                bar.querySelector('[data-public-profile-tab="posts"]')?.click();
            }
        }).observe(name, { childList: true, characterData: true, subtree: true });
        if (window.lucide) window.lucide.createIcons();
    }

    // Only a Premium member who has set up a subscription gets the button.
    const premium = p => !!p && (p.is_owner === true || (
        !(p.verification_expires_at && new Date(p.verification_expires_at) <= new Date())
        && (["blue", "pro", "business"].includes(p.verification_tier) || p.is_verified === true)));
    let subscribeRun = 0;
    async function subscribeButton() {
        const follow = $("publicProfileFollowButton");
        const target = viewedProfileUserId;
        const run = ++subscribeRun;
        const old = $("pxpSubscribe");
        if (old && old.dataset.creator !== String(target)) old.remove();
        if (!follow || !currentUser || !target || target === currentUser.id) return $("pxpSubscribe")?.remove();
        const [plan, who] = await Promise.all([
            supabaseClient.from("creator_plans").select("published").eq("creator_id", target).maybeSingle(),
            supabaseClient.from("profiles").select("is_owner, is_verified, verification_tier, verification_expires_at").eq("id", target).maybeSingle()
        ]);
        if (run !== subscribeRun || target !== viewedProfileUserId) return;
        if (!plan.data?.published || !premium(who.data)) return $("pxpSubscribe")?.remove();
        if ($("pxpSubscribe")) return;
        const button = document.createElement("button");
        button.type = "button";
        button.id = "pxpSubscribe";
        button.className = "pxp-btn";
        button.dataset.creator = String(target);
        button.textContent = "Subscribe";
        button.onclick = () => openOffer(target);
        follow.after(button); // Following, Subscribe, Message, menu
    }

    /* ======================= saved posts grid ======================= */
    window.loadSavedPosts = async function () {
        const box = $("savedPostsList");
        if (!box || !currentUser) return;
        box.innerHTML = empty("Loading saved posts...");
        try {
            const saved = must(await supabaseClient.from("saved_posts").select("post_id").eq("user_id", currentUser.id)) || [];
            const ids = [...new Set(saved.map(s => s.post_id))];
            const posts = ids.length ? must(await supabaseClient.from("posts").select("id, content, image_url, video_url, created_at")
                .in("id", ids).order("created_at", { ascending: false })) || [] : [];
            if (!posts.length) { box.innerHTML = empty("No saved posts yet. Save a post and it will appear here. Only you can see this."); return; }
            box.innerHTML = `<div class="pxp-grid">${posts.map(p => `<button type="button" data-post="${esc(p.id)}">
                ${p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy">`
                    : p.video_url ? `<video src="${esc(p.video_url)}#t=0.1" muted playsinline preload="metadata"></video>`
                    : `<span>${esc((p.content || "").slice(0, 90))}</span>`}</button>`).join("")}</div>`;
            box.querySelectorAll("[data-post]").forEach(b => b.onclick = () => showPost(b.dataset.post, true));
        } catch (error) { failed(box, error); }
    };

    /* ======================= posts and sharing ======================= */
    window.patriodxShowPost = id => showPost(id);
    async function showPost(postId, fromSaved) {
        const view = panel("Post", empty("Loading..."));
        try {
            const post = must(await supabaseClient.from("posts").select("*").eq("id", postId).maybeSingle());
            if (!post) { view.body.innerHTML = empty("This post is private or was deleted."); return; }
            const who = (await profiles([post.user_id])).get(post.user_id);
            view.body.innerHTML = `${creator(who)}<p class="pxp-lines">${esc(post.content)}</p>
                ${post.image_url ? `<img src="${esc(post.image_url)}" alt="">` : ""}
                ${post.video_url ? `<video src="${esc(post.video_url)}" controls playsinline></video>` : ""}
                <div class="pxp-actions"><button type="button" class="pxp-btn" data-share>Share</button>
                ${fromSaved ? `<button type="button" class="pxp-btn is-quiet" data-unsave>Remove from saved</button>` : ""}</div>`;
            view.body.querySelector("[data-share]").onclick = () => window.shareSocialPost(post.id);
            view.body.querySelector("[data-unsave]")?.addEventListener("click", async () => {
                const gone = await supabaseClient.from("saved_posts").delete().eq("user_id", currentUser.id).eq("post_id", post.id);
                if (gone.error) return toast("Could not remove it.", "error");
                view.close();
                window.loadSavedPosts();
            });
        } catch (error) { failed(view.body, error); }
    }

    // Pick people, then send them the same message.
    function picker(title, content, extra = "") {
        const view = panel(title, `<input class="pxp-search" type="search" placeholder="Search people" aria-label="Search people">
            <div class="pxp-people"></div><div class="pxp-share-bar">${extra}<button type="button" class="pxp-btn" data-send disabled>Send</button></div>`, "sheet");
        const list = view.body.querySelector(".pxp-people");
        const send = view.body.querySelector("[data-send]");
        const chosen = new Set();
        let turn = 0;
        const load = async term => {
            const id = ++turn;
            let query = supabaseClient.from("profiles").select(PROFILE).neq("id", currentUser.id).limit(20);
            const clean = term.replace(/[^\w .-]/g, "").trim();
            if (clean) query = query.or(`username.ilike.%${clean}%,display_name.ilike.%${clean}%`);
            const { data } = await query;
            if (id !== turn) return;
            list.innerHTML = (data || []).map(p => `<label class="pxp-person">
                <input type="checkbox" value="${esc(p.id)}" ${chosen.has(p.id) ? "checked" : ""}>
                <span class="pxp-avatar">${p.avatar_url ? `<img src="${esc(p.avatar_url)}" alt="">` : esc(nameOf(p).charAt(0).toUpperCase())}</span>
                <span class="pxp-name">${esc(nameOf(p))}</span></label>`).join("") || empty("Nobody found.");
        };
        list.onchange = e => {
            e.target.checked ? chosen.add(e.target.value) : chosen.delete(e.target.value);
            send.disabled = !chosen.size;
            send.textContent = chosen.size ? `Send (${chosen.size})` : "Send";
        };
        let timer;
        view.body.querySelector(".pxp-search").oninput = e => { clearTimeout(timer); timer = setTimeout(() => load(e.target.value), 250); };
        send.onclick = async () => {
            send.disabled = true;
            let sent = 0;
            for (const id of chosen) {
                const chat = await supabaseClient.rpc("create_or_get_direct_conversation", { p_other_user_id: id });
                const conversation = typeof chat.data === "string" ? chat.data : chat.data?.[0]?.id || chat.data?.id;
                if (chat.error || !conversation) continue;
                const result = await supabaseClient.from("messages").insert({ conversation_id: conversation, sender_id: currentUser.id, content });
                if (!result.error) sent++;
            }
            toast(sent === chosen.size ? "Sent." : `Sent to ${sent} of ${chosen.size}. Some people do not accept messages from you.`,
                sent ? "success" : "error");
            if (sent) view.close(); else send.disabled = false;
        };
        load("");
        return view;
    }

    window.shareSocialPost = async function (postId) {
        const { data: post } = await supabaseClient.from("posts").select("id, user_id, image_url, video_url").eq("id", postId).maybeSingle();
        if (!post) return toast("This post is not available.", "error");
        const who = (await profiles([post.user_id])).get(post.user_id);
        const media = post.video_url || post.image_url;
        const view = picker("Share", "PATRIODX_POST_SHARE:" + JSON.stringify({ post_id: post.id, creator_name: nameOf(who) }),
            `<div class="pxp-actions">${media ? `<button type="button" class="pxp-btn is-quiet" data-story>Add to story</button>` : ""}
             <button type="button" class="pxp-btn is-quiet" data-link>Copy link</button></div>`);
        view.body.querySelector("[data-link]").onclick = async () => {
            const url = `${location.origin}${location.pathname}#social-post-${encodeURIComponent(post.id)}`;
            try { await navigator.clipboard.writeText(url); toast("Link copied.", "success"); }
            catch { toast(url); }
        };
        view.body.querySelector("[data-story]")?.addEventListener("click", async event => {
            event.target.disabled = true;
            const result = await supabaseClient.from("stories").insert({ user_id: currentUser.id, media_url: media,
                media_type: post.video_url ? "video" : "image", shared_post_id: post.id });
            if (result.error) { event.target.disabled = false; return toast("This post cannot be shared to your story.", "error"); }
            toast("Added to your story.", "success");
            view.close();
            loadPATRIODXStories();
        });
    };

    // "View original post" on a story that shares a post.
    function storyOrigin() {
        const content = $("storyViewerContent");
        if (!content) return;
        new MutationObserver(() => {
            $("pxpOrigin")?.remove();
            const story = patriodxStoryViewerStories[patriodxStoryViewerIndex];
            if (!story?.shared_post_id) return;
            const button = document.createElement("button");
            button.type = "button";
            button.id = "pxpOrigin";
            button.className = "pxp-btn";
            button.textContent = "View original post";
            button.onclick = e => { e.stopPropagation(); closePATRIODXStoryViewer(); setTimeout(() => showPost(story.shared_post_id), 200); };
            content.after(button);
        }).observe(content, { childList: true });
    }

    /* ======================= messages ======================= */
    const POST = "PATRIODX_POST_SHARE:", REPLY = "PATRIODX_REPLY:";
    const unpack = (content, prefix) => {
        if (typeof content !== "string" || !content.startsWith(prefix)) return null;
        try { return JSON.parse(content.slice(prefix.length)); } catch { return null; }
    };
    const plain = content => unpack(content, REPLY)?.text
        ?? (unpack(content, POST) ? "Shared a post" : content?.startsWith("PATRIODX_STORY_SHARE:") ? "Shared a story" : content || "Attachment");

    const baseRender = renderPATRIODXMessageContent;
    renderPATRIODXMessageContent = function (message) {
        const post = unpack(message.content, POST);
        if (post) return `<button type="button" class="pxp-share" data-pxp-post="${esc(post.post_id)}">
            <strong>${esc(post.creator_name)}</strong><span>Shared a post &middot; View</span></button>`;
        const reply = unpack(message.content, REPLY);
        if (reply) return `<div class="pxp-quote">${esc(reply.quote)}</div><div class="pxp-reply-text">${esc(reply.text)}</div>`;
        return baseRender(message);
    };

    let replyingTo = null;
    function stopReply() { replyingTo = null; $("pxpReplyBar")?.remove(); }

    function messageActions() {
        const list = $("messageList") || (typeof messageList !== "undefined" ? messageList : null);
        const input = typeof messageInput !== "undefined" ? messageInput : null;
        if (!list || !input?.form) return;
        const raw = new Map();

        const decorate = () => list.querySelectorAll(".message-row[data-message-id] .patriodx-message-actions:not([data-pxp])").forEach(actions => {
            actions.dataset.pxp = "1";
            actions.insertAdjacentHTML("afterbegin", `<button type="button" class="patriodx-message-action" data-pxp-reply>Reply</button>
                <button type="button" class="patriodx-message-action" data-pxp-forward>Forward</button>`);
        });
        new MutationObserver(decorate).observe(list, { childList: true, subtree: true });
        decorate();

        list.addEventListener("click", async e => {
            const shared = e.target.closest("[data-pxp-post]");
            if (shared) return showPost(shared.dataset.pxpPost);
            const button = e.target.closest("[data-pxp-reply], [data-pxp-forward]");
            if (!button) return;
            const row = button.closest("[data-message-id]");
            const { data } = await supabaseClient.from("messages").select("content, attachment_url")
                .eq("id", row.dataset.messageId).maybeSingle();
            if (!data) return;
            if (button.hasAttribute("data-pxp-forward")) {
                if (data.attachment_url || !data.content) return toast("Photos and voice notes cannot be forwarded yet.");
                return void picker("Forward", data.content);
            }
            stopReply();
            replyingTo = plain(data.content).slice(0, 120);
            input.form.insertAdjacentHTML("beforebegin", `<div id="pxpReplyBar"><span>Replying to: ${esc(replyingTo)}</span>
                <button type="button" aria-label="Cancel reply">&#10005;</button></div>`);
            $("pxpReplyBar").querySelector("button").onclick = stopReply;
            input.focus();
        });

        // Runs before the existing send handler reads the box.
        document.addEventListener("submit", e => {
            if (e.target !== input.form || !replyingTo || !input.value.trim()) return;
            input.value = REPLY + JSON.stringify({ quote: replyingTo, text: input.value.trim() });
            stopReply();
        }, true);
        window.addEventListener("hashchange", stopReply);
    }

    /* ======================= support ======================= */
    const FAQ = [
        ["How do I make my account private?", "Open Settings, then Account Privacy, and choose Private. New followers must be approved by you."],
        ["How do I get ID verified?", "With a Premium plan, open Premium settings and send an ID photo and a selfie under ID verification."],
        ["How do I cancel a creator subscription?", "Open your profile, then Subscriptions, and tap Cancel. You keep access until the paid month ends."],
        ["I paid but cannot see the content", "Reopen the post after a minute. If it is still locked, open a ticket under Payments and include the date."]
    ];
    async function openSupport() {
        const view = panel("Help and Support", `<h4>Common questions</h4>${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}
            <h4>Contact support</h4><form class="pxp-form">
                <label>Category<select name="category"><option value="account">Account</option><option value="payments">Payments</option>
                    <option value="privacy">Privacy</option><option value="content">Content report</option><option value="bug">Problem or bug</option><option value="other">Other</option></select></label>
                <label>Subject<input name="subject" required minlength="3" maxlength="120"></label>
                <label>What happened?<textarea name="body" required maxlength="2000" rows="4"></textarea></label>
                <button type="submit" class="pxp-btn">Send ticket</button></form>
            <h4>Tickets</h4><div data-tickets></div>`);
        const box = view.body.querySelector("[data-tickets]");
        const load = async () => {
            try {
                const rows = must(await supabaseClient.from("support_tickets").select("*").order("created_at", { ascending: false }).limit(50)) || [];
                box.innerHTML = rows.length ? rows.map(t => `<button type="button" class="pxp-row" data-ticket="${esc(t.id)}">
                    <span>${esc(t.subject)}<br><small>${esc(t.category)} &middot; ${new Date(t.created_at).toLocaleDateString()}</small></span><span>${esc(t.status)}</span></button>`).join("")
                    : empty("No tickets yet.");
                box.querySelectorAll("[data-ticket]").forEach(b => b.onclick = () => openTicket(rows.find(t => t.id === b.dataset.ticket)));
            } catch (error) { failed(box, error); }
        };
        view.body.querySelector("form").onsubmit = async e => {
            e.preventDefault();
            const form = e.target, f = form.elements;
            const button = form.querySelector("button");
            button.disabled = true;
            const ticket = await supabaseClient.from("support_tickets").insert({ category: f.category.value, subject: f.subject.value.trim() }).select("id").single();
            const note = ticket.error ? ticket : await supabaseClient.from("support_messages").insert({ ticket_id: ticket.data.id, body: f.body.value.trim() });
            button.disabled = false;
            if (note.error) return toast("Could not send your ticket. Please try again.", "error");
            form.reset();
            toast("Ticket sent.", "success");
            load();
        };
        load();
    }
    async function openTicket(ticket) {
        const view = panel(ticket.subject, `<div data-thread></div><form class="pxp-form">
            <label>Reply<textarea name="body" required maxlength="2000" rows="3"></textarea></label>
            <button type="submit" class="pxp-btn">Send</button></form>
            <button type="button" class="pxp-btn is-quiet" data-close>Close ticket</button>`);
        const thread = view.body.querySelector("[data-thread]");
        const load = async () => {
            const rows = (await supabaseClient.from("support_messages").select("*").eq("ticket_id", ticket.id).order("created_at")).data || [];
            thread.innerHTML = rows.map(m => `<div class="pxp-card"><strong>${m.sender_id === currentUser.id ? "You" : "Reply"}</strong>
                <p class="pxp-lines">${esc(m.body)}</p><small>${new Date(m.created_at).toLocaleString()}</small></div>`).join("");
        };
        view.body.querySelector("form").onsubmit = async e => {
            e.preventDefault();
            const form = e.target;
            const result = await supabaseClient.from("support_messages").insert({ ticket_id: ticket.id, body: form.elements.body.value.trim() });
            if (result.error) return toast("Could not send. The ticket may be closed.", "error");
            form.reset();
            load();
        };
        view.body.querySelector("[data-close]").onclick = async () => {
            const result = await supabaseClient.from("support_tickets").update({ status: "closed" }).eq("id", ticket.id);
            if (result.error) return toast("Could not close the ticket.", "error");
            view.close();
        };
        load();
    }

    /* ======================= speed and instant repost ======================= */
    const baseRepost = togglePostRepost;
    togglePostRepost = async function (postId) {
        const buttons = [...document.querySelectorAll("[data-post-repost-button]")].filter(b => b.dataset.postId === String(postId));
        const was = buttons.some(b => b.getAttribute("aria-pressed") === "true");
        const paint = on => buttons.forEach(b => { b.setAttribute("aria-pressed", String(on)); b.classList.toggle("reposted", on); });
        paint(!was); // show it at once; the server's answer is applied right after
        try { await baseRepost.apply(this, arguments); }
        finally { try { await refreshPostRepostButtons([String(postId)]); } catch { paint(was); } }
    };

    const offscreen = "IntersectionObserver" in window && new IntersectionObserver(entries =>
        entries.forEach(e => { if (!e.isIntersecting && !e.target.paused) e.target.pause(); }), { threshold: 0.25 });
    let queued = false;
    function tune() {
        queued = false;
        document.querySelectorAll("img:not([loading])").forEach(img => { img.loading = "lazy"; img.decoding = "async"; });
        document.querySelectorAll("#social video:not([data-pxp]), #profile video:not([data-pxp])").forEach(video => {
            video.dataset.pxp = "1";
            video.setAttribute("playsinline", "");
            if (!video.autoplay) video.preload = "metadata";
            if (offscreen) offscreen.observe(video);
        });
    }

    function start() {
        profileTabs(document.querySelector(".own-profile-tabs"), true);
        profileTabs(document.querySelector(".public-profile-tabs:not(.own-profile-tabs)"), false);
        const follow = $("publicProfileFollowButton");
        if (follow) {
            new MutationObserver(() => {
                subscribeButton();
            }).observe(follow, { childList: true, characterData: true, subtree: true });
        }
        // The old Help Center button now opens the support centre.
        document.addEventListener("click", e => {
            if (!e.target.closest("#helpCenterButton, #reportProblemButton")) return;
            e.preventDefault(); e.stopImmediatePropagation(); openSupport();
        }, true);
        messageActions();
        storyOrigin();
        new MutationObserver(() => { if (!queued) { queued = true; setTimeout(tune, 200); } })
            .observe(document.body, { childList: true, subtree: true });
        tune();

        const paid = new URLSearchParams(location.search).get("pxpay");
        const shared = location.hash.match(/^#social-post-(.+)$/);
        const waitForUser = setInterval(() => {
            if (!currentUser) return;
            clearInterval(waitForUser);
            if (paid) {
                history.replaceState(history.state, "", location.pathname + location.hash);
                verify(paid).then(ok => { if (ok) openMoney(); });
            } else if (shared) showPost(decodeURIComponent(shared[1]));
        }, 400);
        setTimeout(() => clearInterval(waitForUser), 30000);
    }

    /* ======================= checkout: currency, saved card, then Paystack ======================= */
    const DISPLAY_KEY = "px_display_currency";
    const remember = value => { try { localStorage.setItem(DISPLAY_KEY, value); } catch { /* private mode */ } };
    const remembered = () => { try { return localStorage.getItem(DISPLAY_KEY) || ""; } catch { return ""; } };
    const approx = (amount, code) => new Intl.NumberFormat(undefined, { style: "currency", currency: code }).format(amount);
    const cardName = c => `${c.brand ? c.brand.toUpperCase() : "Card"} •••• ${c.last4}`;

    function payButton(button, payload, onPaid, item) {
        button.onclick = () => openCheckout(payload, onPaid, item);
    }

    async function openCheckout(payload, onPaid, item) {
        const view = panel("Checkout", empty("Loading..."), "sheet");
        const oneOff = payload.action === "unlock";
        const [list, cards] = await Promise.all([
            server({ action: "currencies" }).catch(() => ({ payable: [item.currency], rates: {}, date: "" })),
            oneOff ? supabaseClient.from("px_saved_cards").select("id, brand, last4, exp_month, exp_year").order("created_at", { ascending: false })
                .then(r => r.data || [], () => []) : []
        ]);
        if (!view.el.isConnected) return;
        const rates = list.rates || {};
        const payable = oneOff && item.currency === "USD" ? list.payable : [item.currency];
        const known = Object.keys(rates).filter(c => c !== item.currency).sort();
        const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(undefined, { type: "currency" }) : null;
        const label = code => { try { return names ? `${code} - ${names.of(code)}` : code; } catch { return code; } };

        view.body.innerHTML = `
            <div class="px-pay-stage"><div class="px-pay-card">
                <span class="px-pay-brand">PATRIODX</span><span class="px-pay-chip"></span>
                <strong data-total></strong><small>${esc(item.title)}</small></div></div>
            <div class="pxp-form">
                ${payable.length > 1 ? `<label>Pay in<select data-pay>${payable.map(c => `<option value="${c}">${esc(label(c))}</option>`).join("")}</select></label>` : ""}
                ${known.length ? `<label>Also show the price in<select data-show><option value="">Off</option>${known.map(c => `<option value="${c}">${esc(label(c))}</option>`).join("")}</select></label>
                    <p class="pxp-muted" data-estimate></p>` : ""}
                ${cards.length ? `<fieldset class="px-pay-methods"><legend>Pay with</legend>
                    ${cards.map(c => `<label class="pxp-check"><input type="radio" name="card" value="${esc(c.id)}"> ${esc(cardName(c))} <small class="pxp-muted">${esc(c.exp_month)}/${esc(c.exp_year)}</small></label>`).join("")}
                    <label class="pxp-check"><input type="radio" name="card" value="" checked> A new card or another method</label></fieldset>` : ""}
                <label class="pxp-check" data-save-row><input type="checkbox" data-save> Save this card for next time</label>
                <button type="button" class="pxp-btn px-pay-go" data-go></button>
                <p class="pxp-muted">Card details are typed on Paystack's secure screen and never reach PATRIODX. It shows the methods available for your currency.</p>
                ${known.length ? `<p class="pxp-muted">Estimates use daily rates. <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">Rates By Exchange Rate API</a></p>` : ""}
            </div>`;

        const q = selector => view.body.querySelector(selector);
        const pay = q("[data-pay]"), show = q("[data-show]"), save = q("[data-save]"), go = q("[data-go]");
        const chosenCard = () => view.body.querySelector('input[name="card"]:checked')?.value || "";
        const update = () => {
            const code = pay?.value || item.currency;
            const minor = code === item.currency ? item.minor : Math.ceil(item.minor * rates[code]);
            const text = money(minor, code);
            q("[data-total]").textContent = text;
            go.textContent = `Pay ${text}`;
            q("[data-save-row]").hidden = Boolean(chosenCard());
            if (show) {
                const other = show.value;
                q("[data-estimate]").textContent = other && rates[other]
                    ? `About ${approx(item.minor / 100 / (rates[item.currency] || 1) * rates[other], other)}. You are charged ${text}.` : "";
            }
        };
        if (show) { show.value = known.includes(remembered()) ? remembered() : ""; show.addEventListener("change", () => { remember(show.value); update(); }); }
        view.body.addEventListener("change", update);
        update();

        const tilt = q(".px-pay-card");
        tilt.parentElement.addEventListener("pointermove", e => {
            const box = tilt.getBoundingClientRect();
            tilt.style.transform = `rotateY(${((e.clientX - box.left) / box.width - .5) * 18}deg) rotateX(${(.5 - (e.clientY - box.top) / box.height) * 14}deg)`;
        });
        tilt.parentElement.addEventListener("pointerleave", () => { tilt.style.transform = ""; });

        const done = reference => {
            if (view.el.isConnected) view.close();
            setTimeout(() => { onPaid(); window.patriodxReceipt?.(reference, true); }, 250);
        };
        go.onclick = async () => {
            go.disabled = true;
            try {
                const order = await server({ ...payload, currency: pay?.value || item.currency, cardId: chosenCard() || undefined,
                    saveCard: !chosenCard() && save.checked });
                if (order.paid) done(order.reference);
                else if (order.pending) toast("Your bank is still processing this. We will notify you when it is confirmed.", "info");
                else if (typeof PaystackPop === "function" && order.access_code) {
                    new PaystackPop().resumeTransaction(order.access_code, {
                        onSuccess: async () => { if (await verify(order.reference)) done(order.reference); },
                        onCancel: () => toast("Payment cancelled. You have not been charged.")
                    });
                } else window.location.href = order.authorization_url;
            } catch (error) { toast(error.message, "error"); }
            go.disabled = false;
        };
    }

    async function fillCards(box) {
        const { data, error } = await supabaseClient.from("px_saved_cards")
            .select("id, brand, last4, exp_month, exp_year").order("created_at", { ascending: false });
        if (error) { box.innerHTML = empty("Saved cards are not switched on yet."); return; }
        box.innerHTML = data?.length ? data.map(c => `<div class="pxp-row"><span>${esc(cardName(c))}<br><small>Expires ${esc(c.exp_month)}/${esc(c.exp_year)}</small></span>
            <button type="button" class="pxp-btn is-quiet" data-remove="${esc(c.id)}">Remove</button></div>`).join("")
            : empty("No saved cards. Tick \u201cSave this card\u201d when you pay.");
        box.querySelectorAll("[data-remove]").forEach(b => b.onclick = async () => {
            if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to remove"; return; }
            b.disabled = true;
            try { await server({ action: "remove-card", cardId: b.dataset.remove }); toast("Card removed.", "success"); fillCards(box); }
            catch (error) { b.disabled = false; toast(error.message, "error"); }
        });
    }

    // Founder only: which currencies buyers may be charged in.
    async function fillCurrencies(box) {
        if (!currentProfile?.is_owner) return;
        const { data, error } = await supabaseClient.from("px_currencies").select("code, enabled").order("code");
        if (error) return;
        box.innerHTML = `<h4>Payment currencies (founder)</h4>
            <p class="pxp-muted">Switch one on only after your Paystack account accepts it, or payments in it will fail. Prices and earnings stay in USD.</p>
            ${data.map(c => `<label class="pxp-check"><input type="checkbox" data-code="${esc(c.code)}" ${c.enabled ? "checked" : ""} ${c.code === "USD" ? "disabled" : ""}> ${esc(c.code)}</label>`).join("")}`;
        box.querySelectorAll("[data-code]").forEach(input => input.onchange = async () => {
            const saved = await supabaseClient.from("px_currencies")
                .update({ enabled: input.checked, updated_at: new Date().toISOString() }).eq("code", input.dataset.code);
            if (saved.error) input.checked = !input.checked;
            toast(saved.error ? "Could not save." : `${input.dataset.code} ${input.checked ? "switched on" : "switched off"}.`, saved.error ? "error" : "success");
        });
    }

    /* ======================= paid stories ======================= */
    const lockedCard = price => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#BF00FF"/><stop offset="1" stop-color="#16001f"/></linearGradient></defs><rect width="720" height="1280" fill="url(#g)"/><g fill="none" stroke="#fff" stroke-width="18" stroke-linecap="round"><rect x="270" y="520" width="180" height="150" rx="28"/><path d="M305 520v-48a55 55 0 0 1 110 0v48"/></g><g fill="#fff" font-family="sans-serif" text-anchor="middle"><text x="360" y="760" font-size="54" font-weight="700">Paid story</text><text x="360" y="830" font-size="40">${price}</text></g></svg>`);

    async function sellStory() {
        const view = panel("Sell a story", empty("Loading..."));
        const me = currentUser.id;
        const [account, allowed] = await Promise.all([
            supabaseClient.from("creator_accounts").select("status").eq("user_id", me).maybeSingle(),
            supabaseClient.rpc("px_exclusive_can_publish")
        ]);
        if (account.data?.status !== "active" || allowed.data !== true) {
            view.body.innerHTML = `${empty("To sell a story you need Premium, a verified ID and an active creator account.")}
                <button type="button" class="pxp-btn" data-ex>Open Exclusive</button>`;
            view.body.querySelector("[data-ex]").onclick = () => { view.close(); setTimeout(() => window.patriodxOpenExclusive?.("overview"), 150); };
            return;
        }
        view.body.innerHTML = `<form class="pxp-form">
            <label>Photo or video<input type="file" name="file" accept="image/jpeg,image/png,image/webp,video/mp4" required></label>
            <label>Title<input name="title" maxlength="120" required></label>
            <label>Price (USD)<input name="price" inputmode="decimal" placeholder="1.99" required></label>
            <p class="pxp-muted">Your story shows a locked card for 24 hours. The real file stays private. Buyers keep access, and it also appears in your Exclusive posts.</p>
            <button type="submit" class="pxp-btn">Share paid story</button></form>`;
        const form = view.body.querySelector("form");
        form.onsubmit = async event => {
            event.preventDefault();
            const f = form.elements, file = f.file.files[0], price = Math.round(Number(f.price.value) * 100);
            const video = file?.type === "video/mp4";
            const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4" }[file?.type];
            if (!ext) return toast("Use a JPEG, PNG, WebP or MP4 file.", "warning");
            if (file.size > (video ? 60 : 20) * 1048576) return toast(video ? "Videos can be 60 MB at most." : "Photos can be 20 MB at most.", "warning");
            if (!(price >= 99 && price <= 9999)) return toast("Enter a price from $0.99 to $99.99.", "warning");
            if (!f.title.value.trim()) return toast("Add a title.", "warning");
            const button = form.querySelector("button[type=submit]");
            button.disabled = true;
            button.textContent = "Uploading...";
            const id = crypto.randomUUID(), path = `${me}/${id}.${ext}`;
            let uploaded = false, posted = false;
            try {
                must(await supabaseClient.storage.from("exclusive-media").upload(path, file, { contentType: file.type }));
                uploaded = true;
                must(await supabaseClient.from("exclusive_posts").insert({ id, creator_id: me, title: f.title.value.trim(),
                    media_type: video ? "video" : "photo", access_mode: "purchase", price_minor: price, media_path: path, from_story: true }));
                posted = true;
                must(await supabaseClient.from("stories").insert({ user_id: me, media_url: lockedCard(money(price)), media_type: "image", exclusive_post_id: id }));
                toast("Paid story shared.", "success");
                view.close();
                if (typeof loadPATRIODXStories === "function") loadPATRIODXStories();
            } catch (error) {
                console.error("Paid story:", error);
                if (posted) await supabaseClient.from("exclusive_posts").delete().eq("id", id);
                if (uploaded) await supabaseClient.storage.from("exclusive-media").remove([path]);
                toast("Could not share the paid story. Nothing was published.", "error");
                button.disabled = false;
                button.textContent = "Share paid story";
            }
        };
    }
    window.patriodxSellStory = sellStory;

    if (typeof renderPATRIODXStoryViewer === "function") {
        const show = renderPATRIODXStoryViewer;
        renderPATRIODXStoryViewer = async function () {
            document.querySelector(".px-story-buy")?.remove();
            await show.apply(this, arguments);
            const story = patriodxStoryViewerStories[patriodxStoryViewerIndex];
            const content = $("storyViewerContent");
            document.querySelector(".px-story-buy")?.remove();
            if (!story?.exclusive_post_id || !content) return;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "pxp-btn px-story-buy";
            button.textContent = story.user_id === currentUser?.id ? "View your content" : "Unlock this story";
            button.onclick = event => {
                event.stopPropagation();
                $("storyViewerClose")?.click();
                setTimeout(() => openPost(story.exclusive_post_id), 200);
            };
            content.appendChild(button);
        };
    }

    /* ======================= job applications ======================= */
    async function applyForJob(jobId) {
        const view = panel("Apply for this job", empty("Loading..."));
        const me = currentUser.id;
        const mine = await supabaseClient.from("job_applications").select("id, status, created_at").eq("job_id", jobId).eq("applicant_id", me).maybeSingle();
        if (mine.error) { view.body.innerHTML = empty("Applications are not switched on yet."); return; }
        if (mine.data) {
            view.body.innerHTML = `<div class="pxp-card"><h4>You have applied</h4><p>Status: ${esc(mine.data.status)}</p></div>
                ${mine.data.status === "withdrawn" ? "" : '<button type="button" class="pxp-btn is-quiet" data-withdraw>Withdraw application</button>'}`;
            const out = view.body.querySelector("[data-withdraw]");
            if (out) out.onclick = async () => {
                if (out.dataset.sure !== "1") { out.dataset.sure = "1"; out.textContent = "Tap again to withdraw"; return; }
                const done = await supabaseClient.rpc("px_set_application", { p_id: mine.data.id, p_status: "withdrawn" });
                toast(done.data === true ? "Application withdrawn." : "Could not withdraw.", done.data === true ? "success" : "error");
                if (done.data === true) view.close();
            };
            return;
        }
        view.body.innerHTML = `<form class="pxp-form">
            <label>Full name<input name="name" minlength="2" maxlength="100" required value="${esc(currentProfile?.display_name || "")}"></label>
            <label>Email<input name="email" type="email" maxlength="200" required value="${esc(currentUser.email || "")}"></label>
            <label>Message<textarea name="message" maxlength="2000" rows="5"></textarea></label>
            <label>CV, PDF up to 5 MB (optional)<input name="cv" type="file" accept="application/pdf"></label>
            <p class="pxp-muted">Only you and the employer can read this.</p>
            <button type="submit" class="pxp-btn">Send application</button></form>`;
        const form = view.body.querySelector("form");
        form.onsubmit = async event => {
            event.preventDefault();
            const f = form.elements, file = f.cv.files[0];
            if (file && (file.type !== "application/pdf" || file.size > 5242880)) return toast("The CV must be a PDF of 5 MB or less.", "warning");
            const button = form.querySelector("button[type=submit]");
            button.disabled = true;
            const path = file ? `${me}/${crypto.randomUUID()}.pdf` : null;
            try {
                if (path) must(await supabaseClient.storage.from("job-files").upload(path, file, { contentType: "application/pdf" }));
                const sent = await supabaseClient.from("job_applications").insert({ job_id: jobId, full_name: f.name.value.trim(),
                    email: f.email.value.trim(), message: f.message.value.trim(), cv_path: path });
                if (sent.error) { if (path) await supabaseClient.storage.from("job-files").remove([path]); throw sent.error; }
                toast("Application sent.", "success");
                view.close();
            } catch (error) {
                console.error("Apply:", error);
                toast("Could not send your application. Check your details and that the job is still open.", "error");
                button.disabled = false;
            }
        };
    }

    async function applicants(jobId) {
        const view = panel("Applications", empty("Loading..."));
        const { data, error } = await supabaseClient.from("job_applications")
            .select("id, applicant_id, full_name, email, message, cv_path, status, created_at")
            .eq("job_id", jobId).neq("status", "withdrawn").order("created_at", { ascending: false });
        if (error) { view.body.innerHTML = empty("Applications are not switched on yet."); return; }
        view.body.innerHTML = data.length ? data.map(a => `<div class="pxp-card" data-id="${esc(a.id)}">
            <h4>${esc(a.full_name)}</h4><p><a href="mailto:${esc(a.email)}">${esc(a.email)}</a></p>
            <p class="pxp-lines">${esc(a.message)}</p>
            <p class="pxp-muted">${esc(new Date(a.created_at).toLocaleDateString())} &middot; <span data-status>${esc(a.status)}</span></p>
            ${a.cv_path ? `<button type="button" class="pxp-btn is-quiet" data-cv="${esc(a.cv_path)}">Get CV</button>` : ""}
            ${["reviewed", "shortlisted", "rejected"].map(s => `<button type="button" class="pxp-btn is-quiet" data-set="${s}">${s === "rejected" ? "Reject" : s === "reviewed" ? "Mark reviewed" : "Shortlist"}</button>`).join("")}
            </div>`).join("") : empty("No applications yet.");
        view.body.querySelectorAll("[data-cv]").forEach(b => b.onclick = async () => {
            const link = await supabaseClient.storage.from("job-files").createSignedUrl(b.dataset.cv, 300);
            if (link.error) return toast("Could not open the CV.", "error");
            // a real link the person taps, so phones do not block it as a pop-up
            const a = document.createElement("a");
            Object.assign(a, { href: link.data.signedUrl, target: "_blank", rel: "noopener", className: "pxp-btn", textContent: "Open CV" });
            b.replaceWith(a);
        });
        view.body.querySelectorAll("[data-set]").forEach(b => b.onclick = async () => {
            const card = b.closest("[data-id]");
            const done = await supabaseClient.rpc("px_set_application", { p_id: card.dataset.id, p_status: b.dataset.set });
            if (done.data !== true) return toast("Could not update this application.", "error");
            card.querySelector("[data-status]").textContent = b.dataset.set;
            toast("Updated. The applicant was notified.", "success");
        });
    }

    async function myApplications() {
        const view = panel("My applications", empty("Loading..."));
        const { data, error } = await supabaseClient.from("job_applications")
            .select("job_id, status, created_at").eq("applicant_id", currentUser.id).order("created_at", { ascending: false });
        if (error) { view.body.innerHTML = empty("Applications are not switched on yet."); return; }
        const jobs = data.length ? (await supabaseClient.from("job_posts").select("id, title").in("id", data.map(a => a.job_id))).data || [] : [];
        view.body.innerHTML = data.length ? data.map(a => `<div class="pxp-row"><span>${esc(jobs.find(j => j.id === a.job_id)?.title || "Job")}<br>
            <small>${esc(new Date(a.created_at).toLocaleDateString())}</small></span><strong>${esc(a.status)}</strong></div>`).join("")
            : empty("You have not applied for a job yet.");
    }
    window.patriodxJobs = { apply: applyForJob, applicants, mine: myApplications, view: viewJob };
    window.patriodxPanel = panel;

    /* ---------- count profile views (totals only are ever shown) ---------- */
    const track = (creator, type, ref) => { supabaseClient.rpc("px_track", { p_creator: creator, p_type: type, p_ref: ref || null }).then(() => { }, () => { }); };
    if (typeof loadPublicProfile === "function") {
        const open = loadPublicProfile;
        loadPublicProfile = function (id) {
            if (currentUser && id && id !== currentUser.id) track(id, "profile_view");
            return open.apply(this, arguments);
        };
    }

    window.patriodxPlus = { openPost, openOffer, openMoney, openSupport, showPost };
    if (document.readyState === "complete") start();
    else window.addEventListener("DOMContentLoaded", start, { once: true });
})();

/* PATRIODX: delivery status, one story ring per person, upload preview and progress. */
(function () {
    "use strict";
    const $ = id => document.getElementById(id);
    const signedIn = () => typeof currentUser !== "undefined" && currentUser;

    /* ======================= delivery status ======================= */
    let deliverTimer, statusTimer, channel, deliveryReady = true;

    function markDelivered() {
        clearTimeout(deliverTimer);
        deliverTimer = setTimeout(async () => {
            if (!signedIn() || !deliveryReady || document.visibilityState === "hidden") return;
            const { error } = await supabaseClient.rpc("px_mark_delivered");
            if (error && /function|schema cache|does not exist/i.test(error.message || "")) deliveryReady = false;
        }, 500);
    }

    // One status line under my newest message: Sent, Delivered or Seen.
    function showStatus() {
        clearTimeout(statusTimer);
        statusTimer = setTimeout(async () => {
            const list = $("messageList");
            const conversation = typeof activeConversationId !== "undefined" && activeConversationId;
            if (!list || !conversation || !signedIn()) return;
            const { data, error } = await supabaseClient.from("messages").select("*")
                .eq("conversation_id", conversation).eq("sender_id", currentUser.id)
                .order("created_at", { ascending: false }).limit(1);
            const last = !error && data && data[0];
            if (!last || activeConversationId !== conversation) return;
            const row = list.querySelector(`[data-message-id="${CSS.escape(String(last.id))}"]`);
            if (!row) return;
            const text = last.is_read ? "Seen" : last.delivered_at ? "Delivered" : "Sent";
            list.querySelectorAll(".px-status, .message-seen-status").forEach(el => {
                if (el.parentElement !== row || el.classList.contains("message-seen-status")) el.remove();
            });
            let status = row.querySelector(".px-status");
            if (!status) { status = document.createElement("div"); status.className = "px-status"; row.appendChild(status); }
            if (status.textContent !== text) status.textContent = text;
        }, 250);
    }

    // Day separators, and tighter spacing for messages sent in a row.
    function decorate() {
        const list = $("messageList");
        if (!list) return;
        let previous = null;
        list.querySelectorAll(":scope > .message-row").forEach(row => {
            const mine = row.classList.contains("mine");
            row.classList.toggle("px-follow", previous === mine);
            previous = mine;
        });
    }

    function setupMessages() {
        const list = $("messageList");
        if (!list) return;
        new MutationObserver(records => {
            if (!records.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && !n.classList.contains("px-status")))) return;
            decorate();
            showStatus();
            markDelivered();
        }).observe(list, { childList: true });
    }

    function listen() {
        if (channel || !signedIn()) return;
        channel = supabaseClient.channel(`px-delivery-${currentUser.id}`)
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, payload => {
                if (payload.new?.sender_id !== currentUser.id) markDelivered();
            })
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, payload => {
                if (payload.new?.sender_id === currentUser.id) showStatus();
            })
            .subscribe();
        markDelivered();
    }

    /* ======================= stories ======================= */
    // One ring per person; their stories play oldest first, starting at the first unseen one.
    function groupStories() {
        const host = $("socialOtherStories");
        if (!host || typeof patriodxStoryViewerStories === "undefined") return;
        const stories = patriodxStoryViewerStories;
        const bubbles = [...host.querySelectorAll(":scope > .social-story-item")];
        const others = stories.filter(s => s.user_id !== currentUser.id);
        if (bubbles.length !== others.length) return;   // already grouped, or nothing to do

        const groups = new Map();
        stories.forEach(story => {
            if (!groups.has(story.user_id)) groups.set(story.user_id, { user: story.user_id, stories: [], bubble: null, unseen: null });
            groups.get(story.user_id).stories.push(story);
        });
        others.forEach((story, i) => {
            const group = groups.get(story.user_id);
            group.bubble = group.bubble || bubbles[i];
            if (bubbles[i].classList.contains("story-unviewed")) group.unseen = story; // newest first, so ends on the oldest
        });
        const ordered = [...groups.values()].sort((a, b) => (b.unseen ? 1 : 0) - (a.unseen ? 1 : 0));
        ordered.forEach(g => g.stories.reverse());
        stories.splice(0, stories.length, ...ordered.flatMap(g => g.stories));

        host.textContent = "";
        ordered.filter(g => g.bubble).forEach(group => {
            const bubble = group.bubble.cloneNode(true); // a clone drops the old one-story click handler
            bubble.classList.toggle("story-unviewed", !!group.unseen);
            bubble.classList.toggle("story-viewed", !group.unseen);
            bubble.addEventListener("click", () =>
                openPATRIODXStoryViewer(stories.indexOf(group.unseen || group.stories[0])));
            host.appendChild(bubble);
        });
    }

    if (typeof renderPATRIODXStories === "function") {
        const render = renderPATRIODXStories;
        renderPATRIODXStories = async function (...args) {
            const result = await render.apply(this, args);
            if (signedIn()) groupStories();
            return result;
        };
    }

    // Swipe down to close.
    function setupSwipe() {
        const viewer = $("patriodxStoryViewer");
        if (!viewer) return;
        let start = null;
        viewer.addEventListener("touchstart", e => {
            start = e.target.closest("input, .story-viewer-views-panel") ? null : e.touches[0];
        }, { passive: true });
        viewer.addEventListener("touchend", e => {
            if (!start) return;
            const end = e.changedTouches[0];
            if (end.clientY - start.clientY > 110 && Math.abs(end.clientX - start.clientX) < 90) closePATRIODXStoryViewer();
            start = null;
        }, { passive: true });
    }

    /* ======================= photo and video preview ======================= */
    const accepted = new WeakSet();

    function fits(file, accept) {
        const rules = String(accept || "").split(",").map(r => r.trim().toLowerCase()).filter(Boolean);
        return !rules.length || rules.some(rule => rule.startsWith(".") ? file.name.toLowerCase().endsWith(rule)
            : rule.endsWith("/*") ? file.type.startsWith(rule.slice(0, -1)) : file.type === rule);
    }

    function review(input) {
        let files = [...input.files];
        const urls = new Map(files.map(f => [f, URL.createObjectURL(f)]));
        const sheet = document.createElement("div");
        sheet.className = "px-pick";
        sheet.setAttribute("role", "dialog");
        sheet.setAttribute("aria-label", "Preview");
        let crop = null, dismiss = () => {}, chosen = false;
        const close = () => dismiss();
        const problem = file => !file.size ? "This file is empty."
            : !fits(file, input.accept) ? "This type of file is not supported here."
            : file.size > 100 * 1024 * 1024 ? "Larger than 100 MB." : "";

        function draw() {
            sheet.innerHTML = `<header><button type="button" data-cancel>Cancel</button>
                <strong>${files.length > 1 ? files.length + " selected" : "Preview"}</strong>
                <button type="button" data-use ${files.some(problem) ? "disabled" : ""}>Use</button></header><div class="px-pick-list"></div>`;
            const list = sheet.querySelector(".px-pick-list");
            files.forEach((file, i) => {
                const item = document.createElement("figure");
                const media = document.createElement(file.type.startsWith("video/") ? "video" : "img");
                media.src = urls.get(file);
                if (media.tagName === "VIDEO") { media.controls = true; media.playsInline = true; }
                else media.alt = file.name;
                const note = document.createElement("figcaption");
                note.textContent = problem(file) || `${(file.size / 1048576).toFixed(1)} MB`;
                item.append(media, note);
                if (files.length > 1) {
                    const remove = document.createElement("button");
                    remove.type = "button";
                    remove.textContent = "Remove";
                    remove.onclick = () => { files.splice(i, 1); draw(); };
                    item.appendChild(remove);
                }
                list.appendChild(item);
            });
            const only = files.length === 1 && files[0];
            crop = only && /^image\/(jpeg|png|webp)$/.test(only.type) && !problem(only) && !/^pxId/.test(input.id)
                ? framer(list, urls.get(only), input.id) : null;
            sheet.querySelector("[data-cancel]").onclick = () => { input.value = ""; close(); };
            sheet.querySelector("[data-use]").onclick = async () => {
                const framed = crop && await crop();
                if (framed) files = [new File([framed], files[0].name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" })];
                if (framed || files.length !== input.files.length) {
                    const keep = new DataTransfer();
                    files.forEach(f => keep.items.add(f));
                    input.files = keep.files;
                }
                chosen = true;
                close();
                accepted.add(input);
                input.dispatchEvent(new Event("change", { bubbles: true }));
            };
        }
        draw();
        // inside an open dialog the sheet must join it, or it would be hidden behind
        (input.closest("dialog[open]") || document.body).appendChild(sheet);
        dismiss = window.patriodxOverlay(sheet, () => {
            if (!chosen) input.value = "";
            urls.forEach(u => URL.revokeObjectURL(u));
        });
    }

    // Instagram-style framing: pick a shape, drag to position, zoom. Returns the new picture or null.
    function framer(list, url, inputId) {
        const shapes = inputId === "profileAvatarInput" ? [["1:1", 1]]
            : inputId === "profileBannerInput" ? [["3:1", 3]]
            : [["Original", 0], ["1:1", 1], ["4:5", 0.8], ["16:9", 16 / 9]];
        const figure = list.querySelector("figure");
        const img = figure.querySelector("img");
        const frame = document.createElement("div");
        frame.className = "px-frame";
        const tools = document.createElement("div");
        tools.className = "px-frame-tools";
        tools.innerHTML = `<div>${shapes.map(([name], i) => `<button type="button" data-shape="${i}">${name}</button>`).join("")}</div>
            <input type="range" min="1" max="3" step="0.01" value="1" aria-label="Zoom">`;
        frame.appendChild(img);
        figure.prepend(frame, tools);
        let ratio = shapes[0][1], zoom = 1, x = 0, y = 0, ready = false;

        function paint() {
            if (!ready) return;
            const shape = ratio || img.naturalWidth / img.naturalHeight;
            const width = Math.min(list.clientWidth - 16, 520, (window.innerHeight * 0.6) * shape);
            const height = width / shape;
            const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight) * zoom;
            const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
            x = Math.min(0, Math.max(width - w, x));
            y = Math.min(0, Math.max(height - h, y));
            Object.assign(frame.style, { width: width + "px", height: height + "px" });
            Object.assign(img.style, { width: w + "px", height: h + "px", transform: `translate(${x}px, ${y}px)` });
            tools.querySelectorAll("[data-shape]").forEach(b => b.classList.toggle("is-on", shapes[b.dataset.shape][1] === ratio));
        }
        img.onload = () => { ready = true; paint(); };
        if (img.complete && img.naturalWidth) img.onload();
        tools.onclick = e => {
            const b = e.target.closest("[data-shape]");
            if (b) { ratio = shapes[b.dataset.shape][1]; x = y = 0; paint(); }
        };
        tools.querySelector("input").oninput = e => { zoom = Number(e.target.value); paint(); };
        let last = null;
        frame.onpointerdown = e => { last = e; frame.setPointerCapture(e.pointerId); };
        frame.onpointermove = e => { if (!last) return; x += e.clientX - last.clientX; y += e.clientY - last.clientY; last = e; paint(); };
        frame.onpointerup = frame.onpointercancel = () => { last = null; };

        return () => {
            if (!ready || (!ratio && zoom === 1)) return Promise.resolve(null);
            const scale = parseFloat(img.style.width) / img.naturalWidth;
            const sw = frame.clientWidth / scale, sh = frame.clientHeight / scale;
            const out = Math.min(1, 2048 / Math.max(sw, sh));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(sw * out);
            canvas.height = Math.round(sh * out);
            canvas.getContext("2d").drawImage(img, -x / scale, -y / scale, sw, sh, 0, 0, canvas.width, canvas.height);
            return new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
        };
    }

    window.addEventListener("change", event => {
        const input = event.target;
        if (!input || input.type !== "file" || input.id === "pxSelfieFile" || !input.files?.length) return;
        if (accepted.delete(input)) return;
        if (![...input.files].every(f => /^(image|video)\//.test(f.type))) return;
        event.stopImmediatePropagation();
        review(input);
    }, true);

    /* ======================= upload progress ======================= */
    function progressPill(name, abort) {
        let host = $("pxUploads");
        if (!host) { host = document.createElement("div"); host.id = "pxUploads"; host.setAttribute("aria-live", "polite"); document.body.appendChild(host); }
        const pill = document.createElement("div");
        pill.className = "px-upload";
        pill.innerHTML = `<span>Uploading ${name}</span><b>0%</b><button type="button" aria-label="Cancel upload">&#10005;</button><i></i>`;
        pill.querySelector("button").onclick = abort;
        host.appendChild(pill);
        return {
            set(percent) { pill.querySelector("b").textContent = percent + "%"; pill.querySelector("i").style.width = percent + "%"; },
            done() { pill.remove(); }
        };
    }

    async function uploadWithProgress(api, bucket, path, file, options = {}) {
        const { data } = await supabaseClient.auth.getSession();
        const token = data?.session?.access_token;
        // Supabase adds the project key inside its own fetch, so a direct upload must add it too.
        const headers = new Headers(api.headers || {});
        if (!headers.has("apikey")) headers.set("apikey", SUPABASE_KEY);
        headers.set("Authorization", `Bearer ${token || SUPABASE_KEY}`);
        const clean = String(path).replace(/^\/+|\/+$/g, "").replace(/\/+/g, "/");
        return new Promise(resolve => {
            const xhr = new XMLHttpRequest();
            const pill = progressPill(file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "photo", () => xhr.abort());
            const fail = (message, statusCode) => { pill.done(); resolve({ data: null, error: { message, statusCode } }); };
            xhr.open("POST", `${api.url}/object/${bucket}/${clean.split("/").map(encodeURIComponent).join("/")}`);
            headers.forEach((value, key) => xhr.setRequestHeader(key, value));
            xhr.setRequestHeader("x-upsert", String(!!options.upsert));
            const form = new FormData();
            form.append("cacheControl", options.cacheControl || "3600");
            form.append("", file);
            xhr.upload.onprogress = e => { if (e.lengthComputable) pill.set(Math.round(e.loaded / e.total * 100)); };
            xhr.onerror = () => fail("The upload failed. Check your connection.");
            xhr.onabort = () => fail("Upload cancelled.");
            xhr.onload = () => {
                let body = {};
                try { body = JSON.parse(xhr.responseText); } catch (_) { /* not JSON */ }
                if (xhr.status < 200 || xhr.status >= 300) return fail(body.message || body.error || "The upload failed.", xhr.status);
                pill.done();
                resolve({ data: { path: clean, id: body.Id, fullPath: body.Key }, error: null });
            };
            xhr.send(form);
        });
    }

    const from = supabaseClient.storage.from.bind(supabaseClient.storage);
    supabaseClient.storage.from = bucket => {
        const api = from(bucket);
        if (!api.url) return api;
        const plain = api.upload.bind(api);
        api.upload = (path, body, options) => body instanceof Blob && body.size > 100 * 1024
            ? uploadWithProgress(api, bucket, path, body, options) : plain(path, body, options);
        return api;
    };

    /* ======================= start ======================= */
    setupMessages();
    setupSwipe();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") markDelivered(); });
    let tries = 0;
    const wait = setInterval(() => {
        if (signedIn()) listen();
        if (channel || ++tries > 60) clearInterval(wait);
    }, 1000);
})();

/* PATRIODX: live camera selfie with on-device face detection, and ID photo quality hints.
   Face detection is NOT identity proof: it only checks that one face is clearly in the picture.
   The check runs on the applicant's own device, so it is guidance, never a verdict.
   The founder still reviews every request and premium_review_id() still decides. */
(function () {
    "use strict";
    const VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
    const MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
    let loading = null;

    function loadDetector() {
        loading = loading || (async () => {
            const { FilesetResolver, FaceDetector } = await import(`${VISION}/vision_bundle.mjs`);
            const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
            return FaceDetector.createFromOptions(files, {
                baseOptions: { modelAssetPath: MODEL, delegate: "CPU" }, runningMode: "IMAGE", minDetectionConfidence: 0.6
            });
        })().catch(error => { loading = null; throw error; });
        return loading;
    }

    /* ---------- picture quality ---------- */
    function measure(source, width, height) {
        const scale = Math.min(1, 640 / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const w = canvas.width, h = canvas.height, grey = new Float32Array(w * h);
        let light = 0;
        for (let i = 0; i < w * h; i++) {
            grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
            light += grey[i];
        }
        let sum = 0, squares = 0, n = 0;
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            const edge = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
            sum += edge; squares += edge * edge; n++;
        }
        return { light: light / (w * h), sharpness: squares / n - (sum / n) ** 2 };
    }

    function idProblems(width, height, quality) {
        const problems = [];
        if (Math.max(width, height) < 900) problems.push("the picture is small, so the text may not be readable");
        if (quality.sharpness < 60) problems.push("it looks blurry");
        if (quality.light < 55) problems.push("it is very dark");
        if (quality.light > 225) problems.push("it is washed out or has glare");
        return problems;
    }

    async function checkId(input) {
        const file = input.files[0];
        const note = input.closest("label")?.parentElement?.querySelector("#pxIdQuality") || document.createElement("p");
        note.id = "pxIdQuality";
        note.className = "px-prem-muted";
        input.closest("label").after(note);
        if (!file) { note.textContent = ""; return; }
        try {
            const image = await createImageBitmap(file);
            const problems = idProblems(image.width, image.height, measure(image, image.width, image.height));
            note.textContent = problems.length
                ? `Please consider retaking the ID photo: ${problems.join(", ")}.`
                : "ID photo looks clear. A person will still check that it can be read.";
        } catch (_) { note.textContent = "This image could not be opened. Please choose a JPG or PNG."; }
    }

    // What to tell the applicant about one frame. "" means ready.
    function advice(faces, width, height, light) {
        if (light < 50) return "Too dark. Face a light.";
        if (light > 230) return "Too bright. Move away from the light.";
        if (!faces.length) return "Place your face in the oval.";
        if (faces.length > 1) return "Only one person can be in the picture.";
        const box = faces[0].boundingBox;
        const size = box.width / Math.min(width, height);
        if (size < 0.3) return "Move closer.";
        if (size > 0.85) return "Move back a little.";
        const dx = Math.abs(box.originX + box.width / 2 - width / 2) / width;
        const dy = Math.abs(box.originY + box.height / 2 - height / 2) / height;
        if (dx > 0.18 || dy > 0.2) return "Centre your face.";
        return "";
    }

    function setFile(input, blob) {
        const transfer = new DataTransfer();
        transfer.items.add(new File([blob], "selfie.jpg", { type: "image/jpeg" }));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    async function openCamera(input, status) {
        const sheet = document.createElement("div");
        sheet.className = "px-cam";
        sheet.setAttribute("role", "dialog");
        sheet.setAttribute("aria-label", "Take your selfie");
        sheet.innerHTML = `<header><button type="button" data-close>Cancel</button><strong>Selfie</strong><span></span></header>
            <div class="px-cam-view"><video playsinline muted autoplay></video><div class="px-cam-oval"></div></div>
            <p class="px-cam-hint" aria-live="polite">Starting the camera...</p>
            <button type="button" class="px-cam-shot" aria-label="Take photo" disabled></button>`;
        (input.closest("dialog[open]") || document.body).appendChild(sheet);
        const video = sheet.querySelector("video"), hint = sheet.querySelector(".px-cam-hint"), shot = sheet.querySelector(".px-cam-shot");
        let stream, timer, closed = false;
        const close = window.patriodxOverlay(sheet, () => {
            closed = true;
            clearTimeout(timer);
            stream?.getTracks().forEach(track => track.stop());
        });
        sheet.querySelector("[data-close]").onclick = close;

        try {
            if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: "NotSupportedError" });
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false
            });
            if (closed) return stream.getTracks().forEach(track => track.stop());
            video.srcObject = stream;
            await video.play();
        } catch (error) {
            close();
            status.textContent = error.name === "NotAllowedError"
                ? "Camera access was refused. Allow the camera for PATRIODX in your settings, then try again."
                : "No camera is available. Use a device with a camera to verify your ID.";
            return;
        }

        hint.textContent = "Loading face check...";
        let detector = null;
        try { detector = await loadDetector(); }
        catch (error) { console.warn("Face detection unavailable:", error); }
        if (closed) return;

        let steady = 0;
        const frame = () => {
            if (closed) return;
            const w = video.videoWidth, h = video.videoHeight;
            if (w && h) {
                let text;
                try {
                    text = detector ? advice(detector.detect(video).detections, w, h, measure(video, w, h).light) : "";
                }
                catch (error) { console.warn(error); text = "The face check stopped. Close and try again."; }
                steady = text ? 0 : steady + 1;
                hint.textContent = text || (detector ? "Hold still, then take the photo."
                    : "Face check unavailable. Centre your face; a person will check it.");
                shot.disabled = steady < 3;
                sheet.classList.toggle("is-ready", !shot.disabled);
            }
            timer = setTimeout(frame, 200);
        };
        frame();

        shot.onclick = () => {
            const canvas = document.createElement("canvas");
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext("2d").drawImage(video, 0, 0);
            // check the captured picture itself, not only the preview before it
            const problem = detector && advice(detector.detect(canvas).detections, canvas.width, canvas.height,
                measure(canvas, canvas.width, canvas.height).light);
            if (problem) { hint.textContent = problem; return; }
            canvas.toBlob(blob => {
                setFile(input, blob);
                window.patriodxSelfie = input.files[0];
                status.textContent = detector ? "Selfie taken. One face was found (this is not an identity check)."
                    : "Selfie taken. A person will check it.";
                close();
            }, "image/jpeg", 0.92);
        };
    }

    function enhance() {
        const input = document.getElementById("pxSelfieFile");
        if (!input || input.dataset.pxCamera) return;
        input.dataset.pxCamera = "1";
        const label = input.closest("label");
        const box = document.createElement("div");
        box.innerHTML = `<button type="button" class="px-prem-save px-cam-open">Take selfie with camera</button>
            <p class="px-prem-muted" aria-live="polite">The face check happens on your device. No face measurements are saved or sent.</p>`;
        label.before(box);
        label.classList.add("px-gone"); // no choosing or uploading an old picture
        const status = box.querySelector("p");
        box.querySelector("button").onclick = () => openCamera(input, status);
        const id = document.getElementById("pxIdFile");
        id?.addEventListener("change", () => checkId(id));
    }

    new MutationObserver(enhance).observe(document.body, { childList: true, subtree: true });
    enhance();
    window.patriodxVerifyChecks = { advice, idProblems, measure };
})();

/* PATRIODX: feels like an app. Refresh stays put, hardware Back, keyboard. */
(function () {
    "use strict";
    const root = document.documentElement;
    const KEY = "pxScroll";

    /* Refreshing someone's profile must not flash your own first. */
    let viewing = null;
    try { viewing = sessionStorage.getItem("patriodxViewedPublicProfileId"); } catch (_) { /* private mode */ }
    if (viewing && location.hash === "#profile") {
        root.classList.add("px-restoring");
        const card = document.getElementById("publicProfileCard");
        window.patriodxPreservePublicProfileOnNavigation = true; // start-up must not swap in your own profile
        const done = () => {
            root.classList.remove("px-restoring");
            window.patriodxPreservePublicProfileOnNavigation = false;
        };
        const early = setInterval(() => {
            if (!currentUser || !supabaseClient) return;
            clearInterval(early);
            if (viewing !== String(currentUser.id)) {
                window.patriodxRestoredProfile = viewing; // set first, so it is not loaded twice
                Promise.resolve(loadPublicProfile(viewing)).finally(done);
            }
            else done();
        }, 100);
        setTimeout(() => { clearInterval(early); done(); }, 8000);
        if (!card) done();
    }

    /* Return to the same place in the feed after a refresh. */
    const navigation = performance.getEntriesByType("navigation")[0];
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.addEventListener("pagehide", () => {
        const y = document.body.style.position === "fixed" ? -parseInt(document.body.style.top, 10) : window.scrollY;
        try { sessionStorage.setItem(KEY, JSON.stringify({ hash: location.hash, y })); } catch (_) { /* ignore */ }
    });
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY)); } catch (_) { /* ignore */ }
    if (navigation?.type === "reload" && saved?.y > 0 && saved.hash === location.hash) {
        let tries = 0, stopped = false;
        ["touchstart", "wheel", "keydown"].forEach(type => window.addEventListener(type, () => { stopped = true; }, { once: true, passive: true }));
        const timer = setInterval(() => {
            if (stopped || ++tries > 50) return clearInterval(timer);
            if (document.documentElement.scrollHeight - window.innerHeight < saved.y) return; // still loading
            window.scrollTo({ top: saved.y, behavior: "instant" });
            clearInterval(timer);
        }, 150);
    }

    /* Android hardware Back (needs the @capacitor/app plugin in the app project). */
    const app = window.Capacitor?.Plugins?.App;
    if (app?.addListener && window.Capacitor.isNativePlatform?.()) {
        app.addListener("backButton", ({ canGoBack }) => {
            if (canGoBack || history.state?.pxp) history.back();
            else app.exitApp();
        });
    }

    /* Keep the box you are typing in above the keyboard. */
    window.visualViewport?.addEventListener("resize", () => {
        const field = document.activeElement;
        if (field?.closest?.(".pxp") && /^(INPUT|TEXTAREA)$/.test(field.tagName)) field.scrollIntoView({ block: "center" });
    });
})();

/* In-app "are you sure?" sheet, used instead of the browser's own pop-up. */
window.patriodxConfirm = function (message, yesLabel = "Yes") {
    return new Promise(resolve => {
        const wrap = document.createElement("div");
        wrap.className = "px-confirm";
        wrap.innerHTML = '<div role="alertdialog" aria-modal="true"><p></p><button type="button" data-yes></button><button type="button" data-no>Cancel</button></div>';
        wrap.querySelector("p").textContent = message;
        wrap.querySelector("[data-yes]").textContent = yesLabel;
        let answer = false;
        const close = window.patriodxOverlay(wrap, () => resolve(answer));
        wrap.addEventListener("click", event => {
            const button = event.target.closest("button");
            if (!button && event.target !== wrap) return;
            answer = !!button?.hasAttribute("data-yes");
            close();
        });
        (document.querySelector("dialog[open]") || document.body).appendChild(wrap);
        wrap.querySelector("[data-no]").focus();
    });
};

/* PATRIODX: privacy and active status, drafts and scheduled posts, dashboard, wider search. */
(function () {
    "use strict";
    const $ = id => document.getElementById(id);
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const toast = (m, t = "info") => showPATRIODXToast(m, t);
    const money = (amount, currency = "USD") => new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
    const missing = error => /does not exist|schema cache|could not find/i.test(error?.message || "");
    const SETUP = "Run platform-4.sql in Supabase to switch this on.";

    // A sheet or full page that Back and tap-outside close.
    function screen(title, html, kind = "page") {
        const el = document.createElement("div");
        el.className = `pxp is-${kind}`;
        el.innerHTML = `<section class="pxp-box" role="dialog" aria-modal="true" aria-label="${esc(title)}">
            <header><button type="button" class="pxp-back" aria-label="Back">←</button><h3>${esc(title)}</h3></header>
            <div class="pxp-body">${html}</div></section>`;
        document.body.appendChild(el);
        const close = window.patriodxOverlay(el);
        el.querySelector(".pxp-back").onclick = close;
        el.addEventListener("click", e => { if (e.target === el) close(); });
        return { el, body: el.querySelector(".pxp-body"), close };
    }

    function choose(title, options, current) {
        return new Promise(resolve => {
            let picked = null;
            const wrap = document.createElement("div");
            wrap.className = "px-confirm";
            wrap.innerHTML = `<div role="dialog" aria-modal="true" aria-label="${esc(title)}"><p>${esc(title)}</p>
                ${options.map(([value, label]) => `<button type="button" data-value="${value}" class="${value === current ? "is-on" : ""}">${esc(label)}${value === current ? " ✓" : ""}</button>`).join("")}
                <button type="button" data-value="">Cancel</button></div>`;
            const close = window.patriodxOverlay(wrap, () => resolve(picked));
            wrap.addEventListener("click", e => {
                const b = e.target.closest("button");
                if (!b && e.target !== wrap) return;
                picked = b?.dataset.value || null;
                close();
            });
            document.body.appendChild(wrap);
        });
    }

    /* ======================= privacy ======================= */
    // Message and mention choices are already handled by social-hub.js; tags were not.
    const PRIVACY = { tagPrivacyButton: ["tag_privacy", "Who can tag you"] };
    const AUDIENCE = [["everyone", "Everyone"], ["followers", "People who follow you"], ["nobody", "Nobody"]];

    async function mySettings() {
        const { data, error } = await supabaseClient.from("user_settings").select("*").eq("user_id", currentUser.id).maybeSingle();
        if (error) throw error;
        return data || {};
    }
    async function save(column, value) {
        const { error } = await supabaseClient.from("user_settings")
            .upsert({ user_id: currentUser.id, [column]: value, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        if (error) toast(missing(error) ? SETUP : "Could not save that setting.", "error");
        return !error;
    }

    // Capture phase: this replaces the old "type everyone, followers or nobody" box.
    document.addEventListener("click", async event => {
        const button = event.target.closest("#tagPrivacyButton, #pxActiveStatusButton");
        if (!button || !currentUser) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        try {
            const settings = await mySettings();
            if (button.id === "pxActiveStatusButton") {
                const shown = settings.show_active_status !== false;
                const value = await choose("Show when you are online", [["on", "On"], ["off", "Off"]], shown ? "on" : "off");
                if (!value || !(await save("show_active_status", value === "on"))) return;
                hidden = value === "off";
                if (hidden) await patriodxGlobalPresenceChannel?.untrack();
                else await patriodxGlobalPresenceChannel?.track({ user_id: String(currentUser.id), online_at: new Date().toISOString() });
                labelStatus();
                return toast(hidden ? "Your active status is hidden." : "People can see when you are online.", "success");
            }
            const [column, title] = PRIVACY[button.id];
            const value = await choose(title, AUDIENCE, settings[column] || "everyone");
            if (value && await save(column, value)) toast(`${title}: ${AUDIENCE.find(a => a[0] === value)[1]}`, "success");
        } catch (error) {
            console.error("Privacy setting failed:", error);
            toast("Could not load your settings.", "error");
        }
    }, true);

    // Active status: never announce yourself as online when you have switched it off.
    let hidden = null;
    async function isHidden() {
        if (hidden === null) {
            try { hidden = (await mySettings()).show_active_status === false; }
            catch (_) { return false; }
        }
        return hidden;
    }
    if (supabaseClient?.channel) {
        const channel = supabaseClient.channel.bind(supabaseClient);
        supabaseClient.channel = function (name, options) {
            const made = channel(name, options);
            if (name === "patriodx-global-presence" && made.track) {
                const track = made.track.bind(made);
                made.track = async (...args) => (await isHidden()) ? "ok" : track(...args);
            }
            return made;
        };
    }
    function labelStatus() {
        const small = document.querySelector("#pxActiveStatusButton small");
        if (small) small.textContent = hidden ? "Hidden" : "Visible to others";
    }

    // In a chat you may not write to, say so before the message is typed.
    let checked = null;
    async function checkChat() {
        const id = typeof activeConversationId === "undefined" ? null : activeConversationId;
        const input = typeof messageInput === "undefined" ? null : messageInput;
        if (!input || id === checked) return;
        checked = id;
        const note = $("pxNoMessage");
        note?.remove();
        if (input.dataset.pxLocked) { input.disabled = false; delete input.dataset.pxLocked; }
        if (!id) return;
        const { data } = await supabaseClient.rpc("px_can_message", { p_conversation: id });
        if (data !== false || id !== activeConversationId) return;
        input.disabled = true;
        input.dataset.pxLocked = "1";
        const line = document.createElement("p");
        line.id = "pxNoMessage";
        line.textContent = "This person limits who can message them.";
        (input.closest("form") || input.parentElement).before(line);
    }

    /* ======================= drafts and scheduled posts ======================= */
    const composer = () => ({
        text: $("socialPostContent"), link: $("socialPostLink"),
        file: typeof selectedSocialFile === "undefined" ? null : selectedSocialFile
    });

    async function keep(publishAt, button) {
        const { text, link, file } = composer();
        const content = text?.value.trim() || "";
        const url = normalizePATRIODXLink(link?.value);
        if (url === null) return toast("Please enter a valid post link.", "warning");
        if (!content && !file && !url) return toast("Write something or add a photo first.", "warning");
        if (button) button.disabled = true;
        try {
            // check the table first, so no file is uploaded when the feature is not set up
            const ready = await supabaseClient.from("post_drafts").select("id").limit(1);
            if (ready.error) throw ready.error;
            const uploaded = file ? await uploadSocialMedia(file) : null;
            const image = file?.type.startsWith("image/");
            const { error } = await supabaseClient.from("post_drafts").insert({
                business_id: (typeof currentBusiness !== "undefined" && currentBusiness?.id) || null,
                content: content || null, link_url: url || null,
                image_url: file && image ? uploaded : null, video_url: file && !image ? uploaded : null,
                reply_policy: window.patriodxPendingReplyPolicy || "everyone",
                publish_at: publishAt
            });
            if (error) throw error;
            text.value = "";
            if (link) link.value = "";
            clearSocialMedia();
            toast(publishAt ? `Scheduled for ${new Date(publishAt).toLocaleString()}.` : "Draft saved.", "success");
            return true;
        } catch (error) {
            console.error("Draft failed:", error);
            toast(missing(error) ? SETUP : "Could not save the draft.", "error");
        } finally {
            if (button) button.disabled = false;
        }
    }

    const localInput = date => new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

    function askTime(start) {
        return new Promise(resolve => {
            let answer = null;
            const view = screen("Schedule post", `<form class="pxp-form"><label>Publish on
                <input type="datetime-local" required value="${localInput(start || new Date(Date.now() + 3600000))}" min="${localInput(new Date())}"></label>
                <button class="pxp-btn" type="submit">Schedule</button></form>`, "sheet");
            const observer = new MutationObserver(() => { if (!view.el.isConnected) { observer.disconnect(); resolve(answer); } });
            observer.observe(document.body, { childList: true });
            view.body.querySelector("form").onsubmit = e => {
                e.preventDefault();
                const when = new Date(e.target.querySelector("input").value);
                if (!(when > new Date())) return toast("Choose a time in the future.", "warning");
                answer = when.toISOString();
                view.close();
            };
        });
    }

    async function openDrafts() {
        const view = screen("Drafts and scheduled", '<p class="pxp-muted">Loading...</p>');
        const load = async () => {
            const { data, error } = await supabaseClient.from("post_drafts").select("*").order("created_at", { ascending: false });
            if (error) { view.body.innerHTML = `<p class="pxp-muted">${esc(missing(error) ? SETUP : "Could not load your drafts.")}</p>`; return; }
            view.body.innerHTML = (data || []).map(d => `<article class="pxp-card" data-id="${esc(d.id)}">
                <p class="pxp-muted">${d.publish_at ? "Scheduled: " + esc(new Date(d.publish_at).toLocaleString()) : "Draft"}</p>
                ${d.error ? `<p class="px-error">Not published: ${esc(d.error)}</p>` : ""}
                ${d.image_url ? `<img src="${esc(d.image_url)}" alt="">` : ""}
                ${d.video_url ? `<video src="${esc(d.video_url)}" controls playsinline></video>` : ""}
                <textarea rows="3" aria-label="Post text">${esc(d.content || "")}</textarea>
                <div class="pxp-actions"><button type="button" class="pxp-btn" data-do="post">Post now</button>
                    <button type="button" class="pxp-btn is-quiet" data-do="save">Save</button>
                    <button type="button" class="pxp-btn is-quiet" data-do="time">${d.publish_at ? "Change time" : "Schedule"}</button>
                    <button type="button" class="pxp-btn is-quiet" data-do="delete">Delete</button></div></article>`).join("")
                || '<p class="pxp-muted">Nothing saved yet. Write a post, then tap Save draft or Schedule.</p>';
        };
        view.body.addEventListener("click", async e => {
            const button = e.target.closest("[data-do]");
            if (!button) return;
            const card = button.closest("[data-id]"), id = card.dataset.id, what = button.dataset.do;
            const table = () => supabaseClient.from("post_drafts");
            const content = card.querySelector("textarea").value.trim() || null;
            let result;
            if (what === "delete") {
                if (!await patriodxConfirm("Delete this draft?", "Delete")) return;
                result = await table().delete().eq("id", id);
            } else if (what === "time") {
                const when = await askTime();
                if (!when) return;
                result = await table().update({ content, publish_at: when, error: null }).eq("id", id);
            } else {
                button.disabled = true;
                result = await table().update({ content, error: null }).eq("id", id);
                if (what === "post" && !result.error) {
                    result = await supabaseClient.rpc("px_publish_draft", { p_id: id });
                    if (!result.error && !result.data) result = { error: { message: "rejected" } };
                    if (!result.error) { toast("Posted.", "success"); window.loadSocialPosts?.(); }
                }
                if (what === "save" && !result.error) toast("Saved.", "success");
            }
            button.disabled = false;
            if (result.error) toast("That did not work. Check the draft and try again.", "error");
            await load();
        });
        await load();
    }

    function composerTools() {
        const form = $("socialPostForm");
        if (!form || $("pxDraftBar")) return;
        const bar = document.createElement("div");
        bar.id = "pxDraftBar";
        bar.innerHTML = `<button type="button" data-draft="save">Save draft</button>
            <button type="button" data-draft="schedule">Schedule</button>
            <button type="button" data-draft="list">Drafts</button>`;
        bar.onclick = async e => {
            const b = e.target.closest("[data-draft]");
            if (!b || !currentUser) return;
            if (b.dataset.draft === "list") return openDrafts();
            if (b.dataset.draft === "save") return keep(null, b);
            const { text, link, file } = composer();
            if (!text.value.trim() && !file && !link?.value.trim()) return toast("Write something or add a photo first.", "warning");
            const when = await askTime();
            if (when) keep(when, b);
        };
        form.appendChild(bar);
    }

    /* ======================= seller and creator dashboard ======================= */
    const DAYS = 30;
    function series(rows, dateOf, amountOf) {
        const days = Array.from({ length: DAYS }, (_, i) => {
            const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (DAYS - 1 - i));
            return { day: d, total: 0 };
        });
        rows.forEach(row => {
            const i = Math.floor((new Date(dateOf(row)) - days[0].day) / 86400000);
            if (i >= 0 && i < DAYS) days[i].total += amountOf(row);
        });
        return days;
    }
    function chart(days, currency) {
        const top = Math.max(...days.map(d => d.total), 0);
        const sum = days.reduce((n, d) => n + d.total, 0);
        if (!top) return '<p class="pxp-muted">Nothing in the last 30 days.</p>';
        const short = d => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
        return `<p class="px-total">${money(sum, currency)} <small>last 30 days</small></p>
            <div class="px-chart" role="img" aria-label="${esc(money(sum, currency))} over the last 30 days">${days.map(d =>
                `<i style="height:${Math.max(d.total ? 6 : 1, d.total / top * 100)}%" title="${esc(short(d.day))}: ${esc(money(d.total, currency))}"></i>`).join("")}</div>
            <div class="px-axis"><span>${short(days[0].day)}</span><span>Best day ${money(top, currency)}</span><span>Today</span></div>`;
    }
    const tile = (value, label) => `<div><strong>${esc(value)}</strong><small>${esc(label)}</small></div>`;

    async function openDashboard() {
        const view = screen("Dashboard", '<p class="pxp-muted">Loading...</p>');
        const me = currentUser.id;
        const creator = async () => {
            const [pays, subs] = await Promise.all([
                supabaseClient.from("creator_payments").select("*").eq("creator_id", me).eq("status", "paid").order("paid_at", { ascending: false }).limit(1000),
                supabaseClient.from("creator_subscriptions").select("status, current_period_end").eq("creator_id", me)
            ]);
            if (pays.error || subs.error) return '<p class="pxp-muted">Creator earnings are not switched on yet.</p>';
            const rows = pays.data || [];
            const net = p => (p.amount_minor - p.commission_minor) / 100;
            const summary = await supabaseClient.rpc("px_my_earnings");
            const account = await supabaseClient.from("creator_payout_accounts").select("bank_name, account_last4, currency").maybeSingle();
            const totals = (summary.data || []).map(t => `<h4>${esc(t.currency)}</h4><div class="px-tiles">
                ${[["Available", t.available], ["Pending", t.pending], ["Paid out", t.paid_out], ["Being sent", t.sending], ["PATRIODX commission", t.commission]]
                    .map(([name, minor]) => tile(money(Number(minor) / 100, t.currency), name)).join("")}${tile(t.failed, "Failed payouts")}</div>`).join("");
            const method = `<p class="pxp-muted">Payout method: ${account.data ? `${esc(account.data.bank_name)} \u2022\u2022\u2022\u2022${esc(account.data.account_last4)} (${esc(account.data.currency)})` : "not set. Add one under Subscriptions and purchases."}
                Paystack's card fees come out of PATRIODX's commission, not your share.</p>`;
            return `${totals}${method}${chart(series(rows, p => p.paid_at, net), "USD")}
                <div class="px-tiles">${tile(money(rows.reduce((n, p) => n + net(p), 0)), "Earned in total")}
                ${tile((subs.data || []).filter(s => new Date(s.current_period_end) > new Date()).length, "Active subscribers")}
                ${tile(rows.filter(p => p.kind === "unlock").length, "Posts unlocked")}</div>`;
        };
        const seller = async () => {
            const owned = await supabaseClient.from("businesses").select("id").eq("owner_id", me);
            const ids = (owned.data || []).map(b => b.id);
            if (owned.error || !ids.length) return '<p class="pxp-muted">You have no store yet.</p>';
            const orders = await supabaseClient.from("marketplace_orders").select("id, total, currency, payment_status, status, created_at")
                .in("business_id", ids).order("created_at", { ascending: false }).limit(1000);
            if (orders.error) return '<p class="pxp-muted">Could not load your orders.</p>';
            const all = orders.data || [], paid = all.filter(o => o.payment_status === "paid");
            const items = paid.length ? await supabaseClient.from("marketplace_order_items")
                .select("product_name, quantity").in("order_id", paid.slice(0, 200).map(o => o.id)) : { data: [] };
            const best = Object.entries((items.data || []).reduce((map, i) => (map[i.product_name] = (map[i.product_name] || 0) + i.quantity, map), {}))
                .sort((a, b) => b[1] - a[1]).slice(0, 5);
            const currencies = [...new Set(paid.map(o => o.currency || "USD"))];
            return `${(currencies.length ? currencies : ["USD"]).map(c => chart(series(paid.filter(o => (o.currency || "USD") === c), o => o.created_at, o => Number(o.total) || 0), c)).join("")}
                <div class="px-tiles">${tile(paid.length, "Paid orders")}${tile(all.length - paid.length, "Not paid")}</div>
                ${best.length ? `<h4>Best sellers</h4>${best.map(([name, n]) => `<div class="pxp-row"><span>${esc(name)}</span><strong>${n} sold</strong></div>`).join("")}` : ""}`;
        };
        const stories = async () => {
            const { data, error } = await supabaseClient.rpc("px_my_story_stats");
            if (error) return '<p class="pxp-muted">Story figures are not switched on yet.</p>';
            if (!data?.length) return '<p class="pxp-muted">You have not posted a story yet.</p>';
            const sum = key => data.reduce((n, s) => n + Number(s[key]), 0);
            const sold = await supabaseClient.from("creator_payments").select("amount_minor, commission_minor")
                .eq("creator_id", me).eq("status", "paid").eq("from_story", true).limit(1000);
            const sales = sold.data || [];
            return `<div class="px-tiles">${tile(data.length, "Stories")}${tile(sum("views"), "Views")}${tile(sum("likes"), "Likes")}
                ${sold.error ? "" : tile(sales.length, "Story sales") + tile(money(sales.reduce((n, p) => n + p.amount_minor - p.commission_minor, 0) / 100), "Story earnings")}</div>
                ${data.slice(0, 5).map(s => `<div class="pxp-row"><span>${esc(new Date(s.created_at).toLocaleDateString())}</span><strong>${s.views} views &middot; ${s.likes} likes</strong></div>`).join("")}
                `;
        };
        const analytics = async () => {
            const { data, error } = await supabaseClient.rpc("px_my_analytics", { p_days: 30 });
            if (error) return '<p class="pxp-muted">Analytics are not switched on yet.</p>';
            const total = type => Number(data?.find(r => r.type === type)?.total || 0);
            return `<div class="px-tiles">${[["profile_view", "Profile views"], ["follow", "New followers"], ["post_view", "Exclusive views"], ["story_view", "Story views"],
                ["unlock", "Unlocks"], ["story_sale", "Story sales"], ["subscribe", "Subscriptions"], ["job_apply", "Job applications"]]
                .map(([type, name]) => tile(total(type), name)).join("")}</div>
                <p class="pxp-muted">Counted from the day this was switched on. One person counts once a day.</p>`;
        };
        const ledger = async () => {
            const { data, error } = await supabaseClient.from("px_transactions")
                .select("user_id, kind, amount_minor, currency, charge_amount_minor, charge_currency, status, created_at")
                .or(`user_id.eq.${me},counterparty_id.eq.${me}`).neq("status", "pending").order("created_at", { ascending: false }).limit(30);
            if (error) return "";
            const names = { unlock: "Post", story: "Story", subscription: "Subscription", premium: "Premium", payout: "Payout" };
            return data.map(t => {
                const paid = t.kind !== "payout" && t.user_id === me;
                const own = paid && t.charge_currency;
                return `<div class="pxp-row"><span>${esc(names[t.kind] || t.kind)} ${t.kind === "payout" ? "to your bank" : paid ? "you paid" : "sale"}<br>
                    <small>${esc(new Date(t.created_at).toLocaleDateString())} &middot; ${esc(t.status)}</small></span>
                    <strong>${t.amount_minor == null ? "" : esc(money((own ? t.charge_amount_minor : t.amount_minor) / 100, (own ? t.charge_currency : t.currency) || "USD"))}</strong></div>`;
            }).join("") || '<p class="pxp-muted">No transactions yet.</p>';
        };
        const history = async () => {
            const { data } = await supabaseClient.from("creator_payments").select("kind, amount_minor, commission_minor, currency, paid_at")
                .eq("creator_id", me).eq("status", "paid").order("paid_at", { ascending: false }).limit(20);
            return (data || []).map(p => `<div class="pxp-row"><span>${p.kind === "unlock" ? "Post unlocked" : "Subscription"} &middot; ${esc(new Date(p.paid_at).toLocaleDateString())}</span>
                <strong>${esc(money((p.amount_minor - p.commission_minor) / 100, p.currency || "USD"))}</strong></div>`).join("")
                || '<p class="pxp-muted">No payments yet.</p>';
        };
        const eligibility = () => {
            const p = currentProfile || {}, missing = [];
            if (!p.is_owner && (typeof getPATRIODXTier !== "function" || getPATRIODXTier(p) === "none")) missing.push("an active Premium plan");
            if (!p.is_owner && !p.id_verified) missing.push("a verified ID");
            return missing.length ? `<div class="pxp-card"><h4>Earning on PATRIODX</h4><p>To sell Exclusive content you need ${missing.join(" and ")}.</p></div>` : "";
        };
        const [a, b, c, d, e, f] = await Promise.all([creator, seller, stories, history, analytics, ledger].map(load => load().catch(() => "")));
        view.body.innerHTML = eligibility() + `<div class="pxp-card"><h4>Stories</h4>${c}</div><div class="pxp-card"><h4>Last 30 days</h4>${e}</div><div class="pxp-card"><h4>${f ? "Transactions" : "Payment history"}</h4>${f || d}</div>` + `<div class="pxp-card"><h4>Creator earnings</h4>${a}</div><div class="pxp-card"><h4>Store sales</h4>${b}</div>`;
    }
    window.patriodxDashboard = openDashboard;

    /* ======================= jobs in search ======================= */
    // The search already covers people, posts, media and products. Jobs were missing.
    let searchRun = 0, jobsHtml = "";
    function showJobs() {
        const box = $("globalSearchResults");
        const tab = box?.querySelector(".px-sr-tabs .is-active")?.dataset.pxTab;
        if (!box || !jobsHtml || (tab && tab !== "top") || box.querySelector(".px-more")) return;
        if (!tab) return;
        const more = document.createElement("div");
        more.className = "px-more";
        more.innerHTML = jobsHtml;
        box.appendChild(more);
    }
    async function searchJobs(query) {
        const run = ++searchRun;
        jobsHtml = "";
        const clean = String(query).replace(/[%_,()#@]/g, " ").trim();
        if (clean.length < 2) return;
        const { data } = await supabaseClient.from("job_posts").select("id, title, location")
            .eq("status", "open").ilike("title", `%${clean}%`).limit(5);
        if (run !== searchRun || !data?.length) return;
        jobsHtml = "<h4>Jobs</h4>" + data.map(j => `<button type="button" class="px-found" data-found="job">
            <span><strong>${esc(j.title)}</strong><small>${esc(j.location || "Location not stated")}</small></span></button>`).join("");
        showJobs();
    }
    document.addEventListener("click", event => {
        if (!event.target.closest("[data-found]")) return;
        event.stopPropagation();
        $("closeGlobalSearch")?.click();
        navigatePATRIODX("jobs");
    }, true);
    if (typeof performGlobalSearch === "function") {
        const search = performGlobalSearch;
        performGlobalSearch = async function (query) {
            jobsHtml = "";
            await search.apply(this, arguments);
            searchJobs(query).catch(error => console.warn("Job search:", error));
        };
        const box = $("globalSearchResults");
        if (box) new MutationObserver(showJobs).observe(box, { childList: true });
    }

    /* ======================= places to open these from ======================= */
    function place() {
        composerTools();
        const tag = $("tagPrivacyButton");
        if (tag && !$("pxActiveStatusButton")) {
            const b = document.createElement("button");
            b.type = "button"; b.id = "pxActiveStatusButton"; b.className = "settings-tile";
            b.innerHTML = '<i data-lucide="activity"></i><strong>Active status</strong><small>Show when you are online</small>';
            tag.after(b);
            window.lucide?.createIcons();
        }
        const own = $("ownProfileContent");
        if (own && !$("pxDashboardButton")) {
            const b = document.createElement("button");
            b.type = "button"; b.id = "pxDashboardButton"; b.textContent = "Dashboard";
            b.onclick = () => currentUser && openDashboard();
            const tabs = own.querySelector(".own-profile-header-actions");
            tabs ? tabs.after(b) : own.appendChild(b);
        }
    }

    function start() {
        place();
        if (typeof messageList !== "undefined" && messageList)
            new MutationObserver(checkChat).observe(messageList, { childList: true });
        setInterval(checkChat, 1500);
        let tries = 0;
        const due = setInterval(() => {
            if (++tries > 30) return clearInterval(due);
            if (!currentUser) return;
            clearInterval(due);
            supabaseClient.rpc("px_publish_my_due").then(r => { if (!r.error && r.data > 0) window.loadSocialPosts?.(); });
        }, 1000);
    }
    document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})();

/* PATRIODX: profile sections, story likes, notification pictures, square avatars, hidden counts, PAL. */
(function () {
    "use strict";
    const $ = id => document.getElementById(id);
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const signedIn = () => typeof currentUser !== "undefined" && currentUser?.id && typeof supabaseClient !== "undefined" && supabaseClient;

    /* ---------- profile sections appear only when there is something in them ---------- */
    const head = q => q.select("id", { count: "exact", head: true });
    const filled = {
        media: async id => (await head(supabaseClient.from("posts")).eq("user_id", id).or("image_url.not.is.null,video_url.not.is.null")).count,
        reposts: async id => (await head(supabaseClient.from("post_reposts")).eq("user_id", id)).count,
        exclusive: async id => (await head(supabaseClient.from("exclusive_posts")).eq("creator_id", id).eq("status", "published")).count,
        marketplace: async id => {
            const shops = (await supabaseClient.from("marketplace_seller_profiles").select("business_id").eq("seller_id", id)).data || [];
            return shops.length ? (await head(supabaseClient.from("marketplace_products")).in("business_id", shops.map(s => s.business_id))).count : 0;
        },
        jobs: async id => (await head(supabaseClient.from("job_posts")).eq("business_id", id)).count
    };
    const known = new Map(); // "user:section" -> has content
    const bars = () => [...document.querySelectorAll(".public-profile-tabs")];
    const kindOf = b => b.dataset.pxpTab || b.dataset.publicProfileTab || b.dataset.ownProfileTab;
    async function sections(bar, fresh) {
        if (!signedIn()) return;
        const own = bar.classList.contains("own-profile-tabs");
        const id = own ? currentUser.id : viewedProfileUserId;
        if (!id) return;
        bar.dataset.user = id;
        const optional = [...bar.querySelectorAll(".public-profile-tab")].filter(b => filled[kindOf(b)]);
        const apply = () => optional.forEach(b => b.classList.toggle("px-gone", !known.get(`${id}:${kindOf(b)}`)));
        apply(); // unknown sections stay hidden, so nothing flashes and disappears
        await Promise.all(optional.map(async b => {
            const key = `${id}:${kindOf(b)}`;
            if (!fresh && known.has(key)) return;
            try { known.set(key, (await filled[kindOf(b)](id)) > 0); } catch { known.set(key, true); }
        }));
        if (bar.dataset.user !== String(id)) return;
        apply();
        restoreTab(bar);
        const active = bar.querySelector(".public-profile-tab.is-active");
        if (active?.classList.contains("px-gone")) bar.querySelector(".public-profile-tab")?.click();
    }

    /* ---------- the chosen profile tab survives a refresh; swipe between tabs ---------- */
    const TAB = "pxProfileTab";
    let wanted = null;
    try {
        if (performance.getEntriesByType("navigation")[0]?.type === "reload") wanted = JSON.parse(sessionStorage.getItem(TAB));
    } catch { /* private mode */ }
    function restoreTab(bar) {
        if (!wanted || wanted.user !== bar.dataset.user) return;
        const button = [...bar.querySelectorAll(".public-profile-tab")].find(b => kindOf(b) === wanted.tab);
        wanted = null;
        if (button && !button.classList.contains("px-gone")) button.click();
    }
    document.addEventListener("click", e => {
        const button = e.target.closest?.(".public-profile-tab");
        const bar = button?.closest(".public-profile-tabs");
        if (!bar?.dataset.user || !e.isTrusted) return;
        wanted = null;
        try { sessionStorage.setItem(TAB, JSON.stringify({ user: bar.dataset.user, tab: kindOf(button) })); } catch { /* ignore */ }
    }, true);
    let swipe = null;
    document.addEventListener("touchstart", e => {
        const area = e.target.closest?.("#publicProfilePostsContainer, #ownProfilePostsContent");
        const t = e.touches[0];
        swipe = area && t.clientX > 30 && !e.target.closest("video, input, textarea, .public-profile-tabs") ? { area, x: t.clientX, y: t.clientY } : null;
    }, { passive: true });
    document.addEventListener("touchend", e => {
        if (!swipe) return;
        const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
        const buttons = [...swipe.area.querySelectorAll(".public-profile-tab:not(.px-gone)")];
        swipe = null;
        if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) / 2) return;
        const at = buttons.findIndex(b => b.classList.contains("is-active"));
        buttons[at + (dx < 0 ? 1 : -1)]?.click();
    }, { passive: true });

    function watchProfiles() {
        const follow = $("publicProfileFollowButton"), card = $("profile");
        const publicBar = () => bars().find(b => !b.classList.contains("own-profile-tabs"));
        const ownBar = () => bars().find(b => b.classList.contains("own-profile-tabs"));
        let last = null;
        if (follow) new MutationObserver(() => {
            if (viewedProfileUserId === last) return;
            last = viewedProfileUserId;
            const bar = publicBar();
            if (bar) sections(bar, true);
        }).observe(follow, { childList: true, characterData: true, subtree: true });
        let shown = false;
        const check = () => {
            const visible = !!card && card.offsetParent !== null && !!signedIn();
            if (visible && !shown && ownBar()) sections(ownBar(), true);
            shown = visible;
        };
        if (card) new MutationObserver(check).observe(card, { attributes: true, attributeFilter: ["class", "style"] });
        const wait = setInterval(() => { if (signedIn()) { clearInterval(wait); check(); } }, 300);
        setTimeout(() => clearInterval(wait), 30000);
        bars().forEach(bar => bar.querySelectorAll(".public-profile-tab").forEach(b => { if (filled[kindOf(b)]) b.classList.add("px-gone"); }));
    }

    /* ---------- story viewers show who liked ---------- */
    let likesChannel = null;
    if (typeof loadPATRIODXStoryViewers === "function") {
        const base = loadPATRIODXStoryViewers;
        loadPATRIODXStoryViewers = async function (storyId) {
            await base.apply(this, arguments);
            const list = $("storyViewerViewsList");
            if (!list || !storyId) return;
            list.dataset.story = storyId;
            const likes = (await supabaseClient.from("story_likes").select("user_id").eq("story_id", storyId)).data || [];
            const people = likes.length ? (await supabaseClient.from("profiles").select("id, username, display_name, avatar_url")
                .in("id", likes.map(l => l.user_id))).data || [] : [];
            if (list.dataset.story !== String(storyId)) return;
            list.querySelectorAll(".px-liked, .px-likes-total").forEach(n => n.remove());
            people.forEach(person => {
                let row = [...list.querySelectorAll(".story-viewer-person")]
                    .find(r => r.querySelector("small")?.textContent === `@${person.username}`);
                if (!row) { // liked before the view was saved
                    row = document.createElement("button");
                    row.type = "button";
                    row.className = "story-viewer-person";
                    row.innerHTML = `<span class="story-viewer-person-avatar">${person.avatar_url ? `<img src="${esc(person.avatar_url)}" alt="">` : ""}</span>
                        <span class="story-viewer-person-details"><strong>${esc(person.display_name || person.username)}</strong><small>@${esc(person.username)}</small></span>`;
                    row.onclick = async () => { closePATRIODXStoryViewer(); await loadPublicProfile(person.id); };
                    list.querySelector(".story-viewers-empty")?.remove();
                    list.appendChild(row);
                }
                row.insertAdjacentHTML("beforeend", '<span class="px-liked" role="img" aria-label="Liked your story">&#9829;</span>');
                list.prepend(row);
            });
            if (people.length) list.insertAdjacentHTML("afterbegin", `<p class="px-likes-total">&#9829; ${people.length} ${people.length === 1 ? "like" : "likes"}</p>`);
        };
    }
    function watchLikes() {
        if (likesChannel || !signedIn()) return;
        likesChannel = supabaseClient.channel("px-story-likes")
            .on("postgres_changes", { event: "*", schema: "public", table: "story_likes" }, () => {
                const panel = $("storyViewerViewsPanel"), id = $("storyViewerViewsButton")?.dataset.storyId;
                if (panel && !panel.hidden && id) loadPATRIODXStoryViewers(id);
            }).subscribe();
    }

    /* ---------- notifications carry a picture of what they are about ---------- */
    const thumbs = new Map(); // "type:related_id" -> {src, video, text}
    async function fetchThumbs(items) {
        const need = types => [...new Set(items.filter(n => types.includes(n.type) && n.related_id && !thumbs.has(`${n.type}:${n.related_id}`)).map(n => n.related_id))];
        const put = (types, id, value) => types.forEach(t => thumbs.set(`${t}:${id}`, value));
        const run = async (types, query, value) => {
            const ids = need(types);
            if (!ids.length) return;
            const { data, error } = await query(ids);
            if (error) return;
            ids.forEach(id => put(types, id, null));
            (data || []).forEach(row => put(types, row.id, value(row)));
        };
        await Promise.all([
            run(["like", "comment", "repost", "tag"], ids => supabaseClient.from("posts").select("id, image_url, video_url, content").in("id", ids),
                p => p.image_url ? { src: p.image_url } : p.video_url ? { src: p.video_url, video: true } : { text: p.content }),
            run(["story_like"], ids => supabaseClient.from("stories").select("id, media_url, media_type").in("id", ids),
                s => ({ src: s.media_url, video: /video/i.test(s.media_type || "") })),
            run(["unlock", "payment"], ids => supabaseClient.from("exclusive_posts").select("id, preview_path").in("id", ids),
                p => p.preview_path ? { src: supabaseClient.storage.from("exclusive-previews").getPublicUrl(p.preview_path).data.publicUrl } : null),
            (async () => {
                const ids = need(["sale"]);
                if (!ids.length) return;
                const lines = (await supabaseClient.from("marketplace_order_items").select("order_id, product_id").in("order_id", ids)).data || [];
                const products = lines.length ? (await supabaseClient.from("products").select("id, image_url").in("id", lines.map(l => l.product_id))).data || [] : [];
                ids.forEach(id => {
                    const line = lines.find(l => l.order_id === id), p = products.find(x => x.id === line?.product_id);
                    put(["sale"], id, p?.image_url ? { src: p.image_url } : null);
                });
            })()
        ]);
    }
    function paintThumbs() {
        document.querySelectorAll("#notificationsList .notification-item").forEach(item => {
            const id = item.getAttribute("onclick")?.match(/'([^']+)'/)?.[1];
            const n = notificationsCache.find(x => x.id === id);
            const t = n && thumbs.get(`${n.type}:${n.related_id}`);
            if (!t || item.querySelector(".px-notif-thumb")) return;
            const box = document.createElement("span");
            box.className = "px-notif-thumb";
            box.innerHTML = t.video ? `<video src="${esc(t.src)}#t=0.1" muted playsinline preload="metadata"></video>`
                : t.src ? `<img src="${esc(t.src)}" alt="" loading="lazy">` : `<span>${esc(String(t.text || "").slice(0, 40))}</span>`;
            item.insertBefore(box, item.querySelector(".notification-unread-dot"));
        });
    }
    if (typeof renderNotifications === "function") {
        const render = renderNotifications;
        renderNotifications = function () {
            render.apply(this, arguments);
            paintThumbs();
            fetchThumbs(notificationsCache.slice(0, 60)).then(paintThumbs).catch(error => console.warn("Notification pictures:", error));
        };
    }
    if (typeof handleNotificationClick === "function") {
        const click = handleNotificationClick;
        handleNotificationClick = async function (id) {
            const n = notificationsCache.find(x => x.id === id);
            const idCheck = n?.type === "system" && n.title === "ID verification";
            if (["exclusive_comment", "exclusive_like", "product_review"].includes(n?.type)) {
                if (!n.is_read) await markNotificationRead(id, false);
                return n.type === "product_review" ? window.patriodxOpenProduct?.(n.related_id) : window.patriodxPlus.openPost(n.related_id);
            }
            const job = n?.type === "job_application" || n?.type === "job_status";
            if (n?.type !== "story_like" && !idCheck && !job) return click.apply(this, arguments);
            if (!n.is_read) await markNotificationRead(id, false);
            if (idCheck) return navigatePATRIODX("premium");
            if (job) {
                if (n.type === "job_status") return window.patriodxJobs?.mine();
                return window.patriodxJobs?.applicants(n.related_id);
            }
            if (!patriodxStoryViewerStories.some(s => s.id === n.related_id) && typeof loadPATRIODXStories === "function") await loadPATRIODXStories();
            const at = patriodxStoryViewerStories.findIndex(s => s.id === n.related_id);
            if (at < 0) return showPATRIODXToast("That story has ended.", "info");
            openPATRIODXStoryViewer(at);
        };
    }

    /* ---------- square pictures stay square everywhere ---------- */
    const square = new Set(); // picture addresses of business accounts
    const plainUrl = url => String(url || "").split("?")[0];
    function shape(img) {
        const yes = square.has(plainUrl(img.getAttribute("src")));
        if (!yes && !img.dataset.pxSq) return;
        img.classList.toggle("px-sq", yes);
        const holder = img.parentElement;
        if (holder && /avatar|ring|photo/i.test(holder.className || "")) holder.classList.toggle("px-sq", yes);
        if (yes) img.dataset.pxSq = "1"; else delete img.dataset.pxSq;
    }
    const shapeAll = root => { if (root.tagName === "IMG") shape(root); else root.querySelectorAll?.("img").forEach(shape); };
    async function loadSquares() {
        const { data, error } = await supabaseClient.from("profiles")
            .select("id, avatar_url, is_verified, is_owner, verification_expires_at, verification_tier")
            .or("verification_tier.eq.business,is_owner.eq.true").limit(1000);
        if (error) return;
        square.clear();
        (data || []).forEach(p => { if (p.avatar_url && getPATRIODXTier(p) === "business") square.add(plainUrl(p.avatar_url)); });
        shapeAll(document.body);
    }

    /* ---------- hidden counts are never painted first and removed later ---------- */
    const hiders = new Set();
    let viewerPost = null, viewerOwner = null;
    const authorOf = card => card.querySelector(".social-post-author[data-profile-user-id], .social-post-avatar[data-profile-user-id], .patriodx-reel-creator[data-profile-user-id]")?.dataset.profileUserId
        || (card.closest("#publicProfilePosts") ? viewedProfileUserId : "");
    const hidden = id => !!id && String(id) !== String(currentUser?.id) && hiders.has(String(id));
    function hideCounts(root) {
        const card = root.closest?.(".social-post-card, .patriodx-reel-item");
        (card ? [card] : [...(root.querySelectorAll?.(".social-post-card, .patriodx-reel-item") || [])]).forEach(c => {
            const author = authorOf(c);
            if (author) c.classList.toggle("patriodx-counts-hidden", hidden(author));
        });
        const viewer = $("profilePostViewer"), post = window.currentProfileViewerPostId;
        if (!viewer || !post || post === viewerPost) return;
        viewerPost = post; viewerOwner = null;
        viewer.classList.add("px-counts-wait");
        supabaseClient.from("posts").select("user_id").eq("id", post).maybeSingle().then(({ data }) => {
            if (viewerPost !== post) return;
            viewerOwner = data?.user_id || null;
            viewer.classList.toggle("patriodx-counts-hidden", hidden(viewerOwner));
            viewer.classList.remove("px-counts-wait");
        });
    }
    async function loadHiders() {
        const { data, error } = await supabaseClient.rpc("px_count_hiders");
        if (!error) {
            hiders.clear();
            (data || []).forEach(row => {
                const id = String(row?.px_count_hiders || row);
                hiders.add(id);
                window.patriodxCountPrivacy?.set(id, true);
            });
        }
        document.documentElement.classList.remove("px-counts-loading");
        viewerPost = null;
        hideCounts(document.body);
    }

    /* ---------- PAL: status for the applicant, overview for the founder ---------- */
    const API = "https://businessos-wine-eight.vercel.app/api/review-id";
    async function askPal(requestId) {
        const { data } = await supabaseClient.auth.getSession();
        if (!data?.session) return;
        await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
            body: JSON.stringify({ request_id: requestId }) });
    }
    const tried = new Set();
    window.patriodxPalStatus = async function (box, tier) {
        const note = box.querySelector("[data-pal]");
        if (!note) return;
        const { data, error } = await supabaseClient.rpc("px_my_pal_status");
        if (!note.isConnected) return;
        if (error || !data) { note.textContent = "Your request was received and is waiting for review."; return; }
        if (data.status !== "pending") {
            if (data.status === "approved" && currentProfile) currentProfile.id_verified = true;
            return window.patriodxRenderIdCard(box, tier);
        }
        note.textContent = data.pal === "completed" ? "PAL finished its checks. A person at PATRIODX now needs to confirm your identity."
            : data.pal === "processing" ? "PAL is checking your photos now."
            : data.pal === "failed" ? "PAL could not check your photos, so a person will review them."
            : "PAL has your request and is starting its checks.";
        if (!data.pal && !tried.has(data.request_id)) { tried.add(data.request_id); askPal(data.request_id).catch(() => { }); }
        setTimeout(() => { if (note.isConnected && note.offsetParent) window.patriodxPalStatus(box, tier); }, 10000);
    };

    window.patriodxPalPanel = async function (root) {
        const panel = document.createElement("div");
        panel.className = "chart-card px-prem-card-block px-pal";
        panel.innerHTML = "<h3>PAL</h3><p>Loading...</p>";
        root.querySelector(".px-prem-pagebar").after(panel);
        const draw = async () => {
            const { data, error } = await supabaseClient.rpc("px_pal_overview");
            if (error || !data) { panel.innerHTML = "<h3>PAL</h3><p>Run platform-5.sql in Supabase to switch PAL on.</p>"; return; }
            const tiles = [["total", "Submitted"], ["approved", "Approved"], ["rejected", "Rejected"], ["waiting", "Waiting for you"], ["failed", "Failed"]];
            const state = c => c.status === "pending" ? (c.processing_status === "completed" ? "Manual review" : c.processing_status || "Not checked")
                : c.status === "rejected" && c.pal_decision ? "Rejected by PAL" : c.status;
            panel.innerHTML = `<h3>PAL</h3>
                <div class="px-tiles">${tiles.map(([k, label]) => `<div><strong>${Number(data[k]) || 0}</strong><small>${label}</small></div>`).join("")}</div>
                ${data.unchecked.length ? `<button type="button" class="px-prem-save" data-run>Run PAL on ${data.unchecked.length} unchecked</button>` : ""}
                ${data.cases.map(c => `<details data-case="${esc(c.id)}"><summary><strong>@${esc(c.username || "user")}</strong> ${esc(state(c))} <small>${esc(new Date(c.created_at).toLocaleDateString())}</small></summary>
                    <p>${esc(c.summary || "PAL has not reported on this one.")}</p>
                    ${c.note ? `<p>Reason sent: ${esc(c.note)}</p>` : ""}
                    ${c.warnings.length ? `<ul>${c.warnings.map(w => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
                    ${c.open ? `<div data-photos></div><div class="px-review-actions"><button type="button" class="px-prem-save" data-override>Approve anyway</button>
                        <button type="button" class="px-prem-subscribe" data-keep>Keep rejected and delete photos</button></div>` : ""}</details>`).join("")}`;
            panel.querySelector("[data-run]")?.addEventListener("click", async e => {
                e.currentTarget.disabled = true;
                for (const [i, id] of data.unchecked.entries()) {
                    e.target.textContent = `Checking ${i + 1} of ${data.unchecked.length}...`;
                    await askPal(id).catch(error2 => console.warn("PAL:", error2));
                }
                navigatePATRIODX("premium-id-review");
                draw();
            });
            panel.querySelectorAll("details[data-case]").forEach(row => {
                const resolve = async approve => {
                    const { data: paths, error: failed } = await supabaseClient.rpc("px_pal_resolve", { p_request: row.dataset.case, p_approve: approve });
                    if (failed) return showPATRIODXToast(failed.message, "error");
                    const removed = await supabaseClient.storage.from("id-verifications").remove(paths);
                    if (removed.error) showPATRIODXToast("Saved, but the photos could not be deleted.", "warning");
                    draw();
                };
                row.querySelector("[data-override]")?.addEventListener("click", () => resolve(true));
                row.querySelector("[data-keep]")?.addEventListener("click", () => resolve(false));
                row.addEventListener("toggle", async () => {
                    const box = row.querySelector("[data-photos]");
                    if (!row.open || !box || box.childElementCount) return;
                    const { data: request } = await supabaseClient.from("id_verifications").select("id_path, selfie_path").eq("id", row.dataset.case).maybeSingle();
                    if (!request?.id_path) return;
                    const urls = await Promise.all([request.id_path, request.selfie_path].map(p => supabaseClient.storage.from("id-verifications").createSignedUrl(p, 300)));
                    box.className = "px-review-images";
                    box.innerHTML = urls.map((u, i) => `<figure><img src="${esc(u.data?.signedUrl || "")}" alt="${i ? "Selfie" : "ID photo"}"><figcaption>${i ? "Selfie" : "ID photo"}</figcaption></figure>`).join("");
                });
            });
        };
        draw();
    };

    function start() {
        watchProfiles();
        document.documentElement.classList.add("px-counts-loading");
        setTimeout(() => document.documentElement.classList.remove("px-counts-loading"), 6000);
        new MutationObserver(records => {
            records.forEach(r => {
                if (r.type === "attributes") return shape(r.target);
                r.addedNodes.forEach(node => {
                    if (node.nodeType !== 1) return;
                    if (square.size) shapeAll(node);
                    if (signedIn()) hideCounts(node);
                });
            });
        }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
        const wait = setInterval(() => {
            if (!signedIn()) return;
            clearInterval(wait);
            loadHiders(); loadSquares(); watchLikes();
            setInterval(() => { if (!document.hidden) { loadHiders(); loadSquares(); } }, 120000);
        }, 200);
        setTimeout(() => clearInterval(wait), 30000);
    }
    if (document.readyState === "complete") start();
    else window.addEventListener("DOMContentLoaded", start, { once: true });
})();

/* PATRIODX: earlier messages, calmer Reels, a receipt after paying. */
(function () {
    "use strict";
    const $ = id => document.getElementById(id);

    if (typeof loadMessages === "function") {
        const base = loadMessages;
        loadMessages = async function (conversationId) {
            await base.apply(this, arguments);
            const list = messageList;
            if (!list || list.dataset.earlier !== String(conversationId) || list.querySelector(".px-earlier")) return;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "px-earlier";
            button.textContent = "Load earlier messages";
            button.onclick = async () => {
                button.disabled = true;
                button.textContent = "Loading...";
                const limits = window.patriodxMessageLimits;
                limits.set(conversationId, (limits.get(conversationId) || 50) + 50);
                const fromEnd = list.scrollHeight - list.scrollTop;
                await loadMessages(conversationId);
                list.scrollTop = list.scrollHeight - fromEnd; // stay where you were reading
            };
            list.prepend(button);
        };
    }

    /* Reels: only the video on screen and its neighbours are kept loaded. */
    function reels() {
        const track = $("patriodxReelsTrack");
        if (!track) return;
        let observer = null;
        const trim = active => {
            const items = [...track.querySelectorAll(".patriodx-reel-item")];
            const at = items.indexOf(active);
            items.forEach((item, i) => {
                const video = item.querySelector("video");
                if (!video) return;
                const near = Math.abs(i - at) <= 1;
                if (near) {
                    if (video.dataset.src) { video.src = video.dataset.src; delete video.dataset.src; video.load(); }
                    video.preload = "auto";
                } else if (video.getAttribute("src") && Math.abs(i - at) > 2) {
                    video.dataset.src = video.getAttribute("src");
                    video.removeAttribute("src");
                    video.load(); // frees the memory
                }
            });
        };
        const watch = () => {
            observer?.disconnect();
            observer = new IntersectionObserver(entries => entries.forEach(entry => {
                if (entry.intersectionRatio >= 0.65) {
                    trim(entry.target);
                    const video = entry.target.querySelector("video");
                    if (video?.paused) video.play().catch(() => { });
                }
            }), { root: track, threshold: 0.65 });
            track.querySelectorAll(".patriodx-reel-item").forEach(item => {
                const video = item.querySelector("video");
                if (video && !video.dataset.pxReady) {
                    video.dataset.pxReady = "1";
                    video.preload = "metadata";
                    video.addEventListener("waiting", () => item.classList.add("px-buffering"));
                    ["playing", "canplay"].forEach(type => video.addEventListener(type, () => item.classList.remove("px-buffering", "px-failed")));
                    video.addEventListener("error", () => { if (video.getAttribute("src")) item.classList.add("px-failed"); });
                }
                observer.observe(item);
            });
        };
        new MutationObserver(watch).observe(track, { childList: true });
        let resume = null;
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) {
                resume = [...document.querySelectorAll("video")].find(v => !v.paused && track.contains(v)) || null;
                document.querySelectorAll("video").forEach(v => v.pause());
            } else if (resume?.isConnected && $("patriodxReelsViewer")?.getAttribute("aria-hidden") === "false") resume.play().catch(() => { });
        });
    }

    /* A receipt for a payment the server has confirmed. */
    async function receipt(reference, inPlace) {
        const { data: pay } = await supabaseClient.from("creator_payments").select("*").eq("reference", reference).maybeSingle();
        if (pay?.status !== "paid") return false;
        const view = document.createElement("div");
        view.className = "px-receipt";
        view.innerHTML = `<div role="dialog" aria-modal="true" aria-label="Payment successful">
            <svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg>
            <h3>Payment successful</h3><p class="px-amount"></p><p></p><small></small>
            <button type="button" data-next></button><button type="button" data-done>Done</button></div>`;
        view.querySelector(".px-amount").textContent = new Intl.NumberFormat(undefined, { style: "currency", currency: pay.currency }).format(pay.amount_minor / 100);
        if (pay.charge_currency) view.querySelector(".px-amount").textContent =
            new Intl.NumberFormat(undefined, { style: "currency", currency: pay.charge_currency }).format(pay.charge_amount_minor / 100);
        view.querySelector("h3 + p + p").textContent = pay.kind === "unlock" ? "Your Exclusive post is unlocked." : "Your subscription is active.";
        view.querySelector("small").textContent = `Reference ${pay.reference}${pay.save_card ? " · Card saved for next time" : ""}`;
        const next = view.querySelector("[data-next]");
        next.textContent = pay.kind === "unlock" && pay.post_id ? "Open the post" : "See my subscriptions";
        const close = () => view.remove();
        view.querySelector("[data-done]").onclick = close;
        if (inPlace) next.hidden = true;   // the post is already open behind this
        next.onclick = () => { close(); pay.kind === "unlock" && pay.post_id ? window.patriodxPlus?.openPost(pay.post_id) : window.patriodxPlus?.openMoney(); };
        document.body.appendChild(view);
        return true;
    }
    window.patriodxReceipt = receipt;

    function start() {
        reels();
        const reference = new URLSearchParams(location.search).get("pxpay");
        if (!reference) return;
        let tries = 0;
        const timer = setInterval(() => {
            if (++tries > 40) return clearInterval(timer);
            if (!currentUser) return;
            receipt(reference).then(shown => { if (shown) clearInterval(timer); });
        }, 700);
    }
    if (document.readyState === "complete") start();
    else window.addEventListener("DOMContentLoaded", start, { once: true });
})();

/* PATRIODX: PAL's identity, Message Seller, keeping your place, search categories and seller ads. */
(function () {
    "use strict";
    const $ = id => document.getElementById(id);
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const wait = ms => new Promise(done => setTimeout(done, ms));
    const toast = (m, t = "info") => showPATRIODXToast(m, t);
    const usd = n => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
    const ready = fn => {
        let tries = 0;
        const timer = setInterval(() => {
            if (currentUser && supabaseClient) { clearInterval(timer); fn(); }
            else if (++tries > 60) clearInterval(timer);
        }, 500);
    };

    /* ======================= PAL ======================= */
    let palId = null;
    // The same ten-point check as the gold Business badge, drawn in black or white.
    const badge = () => `<span class="patriodx-verification-badge px-pal-badge" title="Official PAL" aria-label="Official PAL"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="patriodx-badge-shield" d="${PATRIODX_BUSINESS_SEAL_PATH}"/><path class="patriodx-badge-symbol" d="${PATRIODX_BADGE_CHECK_PATH}"/></svg></span>`;
    const logo = () => '<span class="px-pal-logo" aria-hidden="true"><svg viewBox="0 0 200 200"><path d="M100 26l62 24v46c0 42-27 66-62 80-35-14-62-38-62-80V50z" fill="none" stroke="#BF00FF" stroke-width="11"/><text x="100" y="118" font-family="Arial,sans-serif" font-size="46" font-weight="700" fill="#fff" text-anchor="middle">PAL</text></svg></span>';
    const ago = date => {
        const s = Math.max(0, (Date.now() - new Date(date).getTime()) / 1000);
        const n = size => Math.floor(s / size);
        if (s < 60) return "Just now";
        if (s < 3600) return `${n(60)} min ago`;
        if (s < 86400) return `${n(3600)} hr ago`;
        if (s < 2592000) return `${n(86400)} ${n(86400) === 1 ? "day" : "days"} ago`;
        if (s < 31536000) return `${Math.min(11, n(2592000))} mon ago`;
        return `${n(31536000)} yr ago`;
    };
    window.patriodxAgo = ago;
    const signature = date => `<button type="button" class="px-pal-sign" data-pal-open>${logo()}<span class="px-pal-who"><span class="px-pal-name"><strong>PAL</strong>${badge()}${date ? `<small>&middot; ${ago(date)}</small>` : ""}</span><small>Official Identity Verification Assistant</small></span></button>`;
    const publication = p => `<article class="px-pal-post"><span class="px-pal-tag">Official announcement</span><h4>${esc(p.title)}</h4>
        <p class="pxp-lines">${esc(p.body)}</p>${signature(p.created_at)}</article>`;

    if (typeof getPATRIODXBadge === "function") {
        const original = getPATRIODXBadge;
        getPATRIODXBadge = window.getPATRIODXBadge = function (profile) {
            return palId && profile?.id === palId ? badge() : original.apply(this, arguments);
        };
    }

    async function messageUser(userId) {
        navigatePATRIODX("messaging");
        await wait(60);
        return createConversationWithUser(userId);
    }

    async function palProfile() {
        const view = window.patriodxPanel("PAL", '<p class="pxp-muted">Loading...</p>');
        const posts = await supabaseClient.from("px_pal_posts").select("*").order("created_at", { ascending: false }).limit(20);
        view.body.innerHTML = `
            <div class="px-pal-head">${logo()}<h2>PAL ${badge()}</h2><p class="pxp-muted">@pal &middot; Official PATRIODX system account</p>
                <p>PAL receives identity verification requests, checks that what you sent is usable, and tells you what happens next. A person at PATRIODX makes the final decision.</p>
                <button type="button" class="pxp-btn" data-pal-message>Message PAL</button>
                <button type="button" class="pxp-btn is-quiet" data-pal-verify>ID verification</button></div>
            <div class="pxp-card"><h4>Questions</h4>
                <details><summary>What do I send?</summary><p>A clear photo of a government ID, and a selfie taken with the camera in the app.</p></details>
                <details><summary>Who sees my images?</summary><p>You and the PATRIODX reviewer. They are deleted after the review is finished.</p></details>
                <details><summary>Does PAL approve me by itself?</summary><p>No. PAL cannot yet match faces or test that a selfie is live, so a person decides.</p></details></div>
            <h4>Announcements</h4>${(posts.data || []).map(publication).join("") || '<p class="pxp-muted">No announcements yet.</p>'}`;
        view.body.querySelector("[data-pal-message]").onclick = () => { view.close(); setTimeout(() => messageUser(palId), 200); };
        view.body.querySelector("[data-pal-verify]").onclick = () => { view.close(); setTimeout(() => navigatePATRIODX("premium"), 200); };
    }
    document.addEventListener("click", event => {
        if (palId && event.target.closest("[data-pal-open]")) palProfile();
    });

    if (typeof loadPublicProfile === "function") {
        const open = loadPublicProfile;
        loadPublicProfile = function (id) {
            if (palId && id === palId) return palProfile(); // PAL has no followers, likes or ordinary profile
            return open.apply(this, arguments);
        };
    }
    if (typeof openGlobalSearchProfile === "function") {
        const open = openGlobalSearchProfile;
        openGlobalSearchProfile = function (id) {
            if (palId && id === palId) return palProfile();
            return open.apply(this, arguments);
        };
    }

    async function announcement() {
        const feed = $("socialFeed");
        if (!palId || !feed) return;
        const week = new Date(Date.now() - 7 * 864e5).toISOString();
        const { data } = await supabaseClient.from("px_pal_posts").select("*").gt("created_at", week).order("created_at", { ascending: false }).limit(1);
        $("pxPalFeed")?.remove();
        if (!data?.[0]) return;
        const box = document.createElement("div");
        box.id = "pxPalFeed";
        box.innerHTML = publication(data[0]);
        feed.before(box);
    }

    // Founder tools sit inside the PAL panel on the ID review page.
    if (window.patriodxPalPanel) {
        const panel = window.patriodxPalPanel;
        window.patriodxPalPanel = async function (root) {
            await panel.apply(this, arguments);
            const box = document.createElement("div");
            box.className = "chart-card px-prem-card-block";
            root.appendChild(box);
            if (!palId) {
                box.innerHTML = '<h3>PAL\'s official account</h3><p>Create it once. PAL will then message people from its own identity.</p><button type="button" class="pxp-btn">Create PAL</button>';
                const button = box.querySelector("button");
                button.onclick = async () => {
                    button.disabled = true;
                    const { data } = await supabaseClient.auth.getSession();
                    const res = await fetch("https://businessos-wine-eight.vercel.app/api/review-id", { method: "POST",
                        headers: { "Content-Type": "application/json", Authorization: `Bearer ${data?.session?.access_token}` },
                        body: JSON.stringify({ action: "setup-pal" }) });
                    const result = await res.json().catch(() => ({}));
                    if (!res.ok) { button.disabled = false; return toast(result.error || "Could not create PAL.", "error"); }
                    palId = result.id;
                    box.remove();
                    toast("PAL's account is ready.", "success");
                };
                return;
            }
            box.innerHTML = `<h3>Publish as PAL</h3><form class="pxp-form"><label>Title<input name="title" maxlength="120" required></label>
                <label>Message<textarea name="body" maxlength="2000" rows="3" required></textarea></label>
                <button type="submit" class="pxp-btn">Publish</button></form>`;
            box.querySelector("form").onsubmit = async event => {
                event.preventDefault();
                const f = event.target.elements;
                const saved = await supabaseClient.from("px_pal_posts").insert({ title: f.title.value.trim(), body: f.body.value.trim() });
                toast(saved.error ? "Could not publish." : "Published as PAL.", saved.error ? "error" : "success");
                if (!saved.error) { event.target.reset(); announcement(); }
            };
        };
    }

    ready(async () => {
        const { data } = await supabaseClient.from("px_system_accounts").select("user_id").eq("kind", "pal").maybeSingle();
        palId = data?.user_id || null;
        if (!palId) return;
        const style = document.createElement("style");
        const id = String(palId).replace(/[^a-zA-Z0-9-]/g, "");
        style.textContent = `[data-global-search-follow="${id}"], [data-follow-user-id="${id}"] { display: none !important; }`;
        document.head.appendChild(style);
        announcement();
    });

    /* ======================= Message seller, View product ======================= */
    let returnToShop = false;
    window.patriodxMessageSeller = async function (sellerId, product) {
        if (sellerId === currentUser?.id) return toast("This is your own product.", "info");
        returnToShop = true;
        if (!await messageUser(sellerId)) return;
        const input = $("messageInput");
        if (input && product?.name) {
            input.value = `Hi, I'm asking about "${String(product.name).slice(0, 120)}" (${product.price}). Is it available?`;
            input.dispatchEvent(new Event("input", { bubbles: true }));
        }
    };
    // Leaving that chat goes back to the product you were looking at.
    document.addEventListener("click", event => {
        if (!returnToShop || !event.target.closest("#mobileChatBackButton")) return;
        returnToShop = false;
        setTimeout(() => navigatePATRIODX("marketplace"), 450);
    }, true);

    window.patriodxOpenProduct = async function (id) {
        navigatePATRIODX("marketplace");
        const frame = $("patriodxMarketplaceFrame");
        if (!frame) return;
        frame.loading = "eager";
        let opened = false;
        const heard = event => { if (event.source === frame.contentWindow && event.data?.type === "patriodx-product-opened") opened = true; };
        window.addEventListener("message", heard);
        for (let i = 0; i < 16 && !opened; i++) {
            frame.contentWindow?.postMessage({ type: "px-open-product", id }, location.origin);
            await wait(400);
        }
        window.removeEventListener("message", heard);
    };

    // Story name or picture opens that person.
    document.addEventListener("click", event => {
        if (!event.target.closest("#storyViewerAvatar, #storyViewerUsername")) return;
        const story = patriodxStoryViewerStories[patriodxStoryViewerIndex];
        if (!story || story.user_id === currentUser?.id) return;
        $("storyViewerClose")?.click();
        setTimeout(() => loadPublicProfile(story.user_id), 200);
    });

    /* ======================= Back returns you to the same spot ======================= */
    const places = {};
    const here = () => location.hash.slice(1) || "home";
    let shown = here();
    const navigate = navigatePATRIODX;
    navigatePATRIODX = function (page) {
        if (!window.patriodxOverlayOpen?.() && shown !== page) places[shown] = window.scrollY;
        const result = navigate.apply(this, arguments);
        shown = here();
        return result;
    };
    // Capture phase: this runs before the app's own Back handler moves the page.
    window.addEventListener("popstate", () => {
        if (window.patriodxOverlayOpen?.()) return;
        const from = shown;
        setTimeout(() => {
            const page = here(), y = places[page];
            shown = page;
            if (page === from || !y) return;
            let tries = 0;
            const restore = () => {
                if (here() !== page) return;
                // the page may still be loading, or scroll itself to the top once; check again
                if (Math.abs(window.scrollY - y) > 4) window.scrollTo({ top: y, behavior: "instant" });
                if (++tries < 8) setTimeout(restore, 150);
            };
            restore();
        }, 60);
    }, true);

    /* ======================= Search: Exclusive, Marketplace, Jobs ======================= */
    // Added to the tabs Search already has, so its own tab switching drives them.
    function addSearchTabs() {
        const discovery = $("patriodxSearchDiscovery");
        const bar = discovery?.querySelector(".patriodx-discovery-tabs");
        const panels = discovery?.querySelector(".patriodx-discovery-tab-panels");
        if (!bar || !panels || !window.patriodxHubSources || bar.querySelector('[data-discovery-tab="jobs"]')) return;
        [["exclusive", "Exclusive"], ["marketplace", "Marketplace"], ["jobs", "Jobs"]].forEach(([key, name]) => {
            bar.insertAdjacentHTML("beforeend", `<button type="button" class="patriodx-discovery-tab" data-discovery-tab="${key}" role="tab" aria-selected="false">${name}</button>`);
            panels.insertAdjacentHTML("beforeend", `<section class="patriodx-discovery-tab-panel px-discover" data-discovery-panel="${key}" role="tabpanel" hidden></section>`);
        });
        if (discovery.dataset.pxReady) return;
        discovery.dataset.pxReady = "1";
        discovery.addEventListener("click", async event => {
            const tab = event.target.closest("[data-discovery-tab]");
            const key = tab?.dataset.discoveryTab;
            if (!window.patriodxHubSources[key]) return;
            const box = discovery.querySelector(`[data-discovery-panel="${key}"]`);
            box.innerHTML = '<p class="pxp-muted">Loading...</p>';
            try {
                const items = await window.patriodxHubSources[key]();
                box.innerHTML = items.map(i => i.html).join("") || '<p class="pxp-muted">Nothing here yet.</p>';
            } catch (error) {
                console.warn("Discover:", error);
                box.innerHTML = '<p class="pxp-muted">Could not load this. Tap the tab to try again.</p>';
            }
        });
        discovery.addEventListener("click", event => {
            const person = event.target.closest(".px-discover [data-px-profile]");
            if (person) { event.stopPropagation(); openGlobalSearchProfile(person.dataset.pxProfile); return; }
            const card = event.target.closest(".px-discover .px-hub-card");
            // leaving Search for another page: release the frozen background first
            if (card && card.dataset.pxKind !== "exclusive" && event.target.closest("[data-px-open], img")) unlockPATRIODXSearchBackground();
        }, true);
    }
    if (typeof renderPATRIODXSearchDiscovery === "function") {
        const render = renderPATRIODXSearchDiscovery;
        renderPATRIODXSearchDiscovery = function () {
            const done = render.apply(this, arguments);
            addSearchTabs();
            return done;
        };
    }

    /* ======================= sponsored products in Stories and Reels ======================= */
    let showing = false;
    async function showAd(resume) {
        if (showing) return;
        showing = true;
        const { data: ad } = await supabaseClient.rpc("px_next_ad");
        if (!ad) { showing = false; return resume?.(false); }
        const view = document.createElement("div");
        view.className = "px-ad";
        view.setAttribute("role", "dialog");
        view.setAttribute("aria-label", "Sponsored");
        view.innerHTML = `<div class="px-ad-top"><span>Sponsored</span><button type="button" data-skip>Skip</button></div>
            ${ad.image_url ? `<img src="${esc(ad.image_url)}" alt="${esc(ad.name)}">` : ""}
            <h3>${esc(ad.name)}</h3><p>${usd(Number(ad.price) || 0)}</p>
            <button type="button" data-seller>${esc(ad.seller_name)}${ad.verified ? ' <span title="Verified seller">\u2714 Verified seller</span>' : ""}</button>
            <button type="button" class="pxp-btn" data-view>View product</button>`;
        document.body.appendChild(view);
        supabaseClient.rpc("px_ad_track", { p_id: ad.id, p_type: "impression" }).then(() => { });
        const close = (again = true) => { view.remove(); showing = false; if (again) resume?.(true); };
        const leave = go => {
            supabaseClient.rpc("px_ad_track", { p_id: ad.id, p_type: "click" }).then(() => { });
            close(false);
            $("storyViewerClose")?.click();
            $("patriodxReelsViewer")?.querySelector("[data-reels-close], .patriodx-reels-close, #patriodxReelsClose")?.click();
            setTimeout(go, 200);
        };
        view.querySelector("[data-skip]").onclick = () => close();
        view.querySelector("[data-view]").onclick = () => leave(() => window.patriodxOpenProduct(ad.product_id));
        view.querySelector("[data-seller]").onclick = () => leave(() => loadPublicProfile(ad.seller_id));
    }

    if (typeof renderPATRIODXStoryViewer === "function") {
        const render = renderPATRIODXStoryViewer;
        const seen = new Set();
        renderPATRIODXStoryViewer = async function () {
            const result = await render.apply(this, arguments);
            const story = patriodxStoryViewerStories[patriodxStoryViewerIndex];
            if (!story || seen.has(story.id) || story.user_id === currentUser?.id) return result;
            seen.add(story.id);
            if (seen.size % 4 === 0) { // after every third story
                clearTimeout(patriodxStoryViewerTimer);
                const video = document.querySelector("#storyViewerContent video");
                video?.pause();
                showAd(() => renderPATRIODXStoryViewer());
            }
            return result;
        };
    }
    const reels = new Set();
    setInterval(() => {
        const viewer = $("patriodxReelsViewer");
        const id = window.patriodxReelsActivePostId;
        if (!viewer || viewer.getAttribute("aria-hidden") !== "false" || !id || reels.has(id)) return;
        reels.add(id);
        if (reels.size % 6 !== 0) return; // after every fifth reel
        const video = viewer.querySelector(`.patriodx-reel-item[data-post-id="${CSS.escape(String(id))}"] video`);
        video?.pause();
        showAd(() => video?.play().catch(() => { }));
    }, 700);

    // Sellers see their results; the founder approves.
    async function ads() {
        const view = window.patriodxPanel("Sponsored ads", '<p class="pxp-muted">Loading...</p>');
        const draw = async () => {
            const { data, error } = await supabaseClient.rpc("px_ad_list");
            if (error) { view.body.innerHTML = '<p class="pxp-muted">Ads are not switched on yet.</p>'; return; }
            view.body.innerHTML = `<p class="pxp-muted">Promote a product in Seller Hub. It appears between Stories and Reels after PATRIODX approves it, until it ends or reaches its view limit.</p>
                ${data.map(a => `<div class="pxp-card"><h4>${esc(a.product)}</h4>
                    <p>${a.approved ? "Approved" : "Waiting for approval"} &middot; ends ${esc(new Date(a.ends_at).toLocaleDateString())}</p>
                    <p>${a.views} views &middot; ${a.clicks} taps &middot; ${a.sales} orders</p>
                    ${currentProfile?.is_owner ? `<button type="button" class="pxp-btn${a.approved ? " is-quiet" : ""}" data-id="${esc(a.id)}" data-ok="${a.approved ? "" : "1"}">${a.approved ? "Withdraw approval" : "Approve"}</button>` : ""}
                </div>`).join("") || '<p class="pxp-muted">No promotions yet.</p>'}`;
            view.body.querySelectorAll("[data-id]").forEach(b => b.onclick = async () => {
                await supabaseClient.rpc("px_review_ad", { p_id: b.dataset.id, p_approve: Boolean(b.dataset.ok) });
                draw();
            });
        };
        draw();
    }
    window.patriodxAds = ads;
    if (window.patriodxDashboard) {
        const dashboard = window.patriodxDashboard;
        window.patriodxDashboard = async function () {
            await dashboard.apply(this, arguments);
            const body = [...document.querySelectorAll(".pxp-body")].pop();
            if (!body || body.querySelector("[data-ads]")) return;
            body.insertAdjacentHTML("beforeend", '<button type="button" class="pxp-btn is-quiet" data-ads>Sponsored ads</button>');
            body.querySelector("[data-ads]").onclick = ads;
        };
    }
})();

/* PATRIODX: a private account shows a lock, not empty tabs, everywhere on its profile. */
(function () {
    "use strict";
    if (typeof loadPublicProfile !== "function") return;
    const $ = id => document.getElementById(id);
    let lockedId = null, turn = 0;

    function show(locked, userId) {
        const box = $("publicProfilePostsContainer");
        if (!box) return;
        lockedId = locked ? userId : null;
        box.classList.toggle("px-locked", locked);
        box.querySelector(".px-lock")?.remove();
        if (!locked) return;
        box.querySelector(".public-profile-tabs")?.insertAdjacentHTML("afterend", `<div class="px-lock">
            <span aria-hidden="true">&#128274;</span><h3>This account is private</h3>
            <p>Follow this account to see their posts, photos, videos and reposts.</p></div>`);
        const count = $("publicProfilePostCount");
        if (count) count.textContent = "\u2014";
    }

    // The database decides who may see the account.
    async function check(userId) {
        const mine = ++turn;
        if (!userId || userId === currentUser?.id) return show(false);
        const { data, error } = await supabaseClient.rpc("px_can_view", { p_owner: userId });
        if (mine !== turn) return;
        if (error) console.warn("Privacy check:", error.message);
        show(!error && data === false, userId);
    }

    const open = loadPublicProfile;
    loadPublicProfile = async function (userId) {
        if (userId !== lockedId) show(false);
        const checking = check(userId);
        const result = await open.apply(this, arguments);
        await checking;
        if (lockedId === userId && $("publicProfilePostCount")) $("publicProfilePostCount").textContent = "\u2014";
        return result;
    };

    // Following, unfollowing or an approved request changes what you may see.
    const follow = $("publicProfileFollowButton");
    let label = "";
    if (follow) new MutationObserver(() => {
        if (follow.textContent === label) return;
        label = follow.textContent;
        setTimeout(async () => {
            const id = viewedProfileUserId, was = lockedId;
            await check(id);
            if (was === id && !lockedId) loadPublicProfile(id); // just got access: fetch their posts
        }, 900);
    }).observe(follow, { childList: true, characterData: true, subtree: true });

    // Their follower and following lists stay closed too.
    window.addEventListener("click", event => {
        if (!lockedId || !event.target.closest("#publicProfileFollowersButton, #publicProfileFollowingButton")) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        showPATRIODXToast("This account is private.", "info");
    }, true);
})();
