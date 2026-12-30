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
    function panel(title, html = "") {
        const el = document.createElement("div");
        el.className = "pxp";
        el.innerHTML = `<div class="pxp-box" role="dialog" aria-label="${esc(title)}">
            <header><button type="button" class="pxp-back" aria-label="Back">&#8592;</button><h3>${esc(title)}</h3></header>
            <div class="pxp-body">${html}</div></div>`;
        const scrollY = window.scrollY;
        const entry = { el, scrollY };
        entry.remove = () => { el.remove(); stack.splice(stack.indexOf(entry), 1); window.scrollTo(0, scrollY); };
        stack.push(entry);
        history.pushState({ ...(history.state || {}), pxp: stack.length }, "");
        el.querySelector(".pxp-back").onclick = () => history.back();
        el.addEventListener("click", e => { if (e.target === el) history.back(); });
        document.body.appendChild(el);
        return { el, body: el.querySelector(".pxp-body"), close: () => history.back() };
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

    async function checkout(payload, onPaid) {
        const order = await server(payload);
        if (typeof PaystackPop === "function" && order.access_code) {
            new PaystackPop().resumeTransaction(order.access_code, {
                onSuccess: async () => { if (await verify(order.reference)) onPaid(); },
                onCancel: () => toast("Payment cancelled. You have not been charged.")
            });
        } else window.location.href = order.authorization_url;
    }

    function payButton(button, payload, onPaid) {
        button.onclick = async () => {
            button.disabled = true;
            try { await checkout(payload, onPaid); }
            catch (error) { toast(error.message, "error"); }
            finally { button.disabled = false; }
        };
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
            const buy = view.body.querySelector("[data-buy]");
            if (buy) payButton(buy, { action: "unlock", postId: post.id }, () => { view.close(); setTimeout(() => openPost(post.id), 250); });
            view.body.querySelector("[data-sub]")?.addEventListener("click", () => openOffer(post.creator_id));
        } catch (error) { failed(view.body, error); }
    }

    const PLAN = "creator_id, monthly_minor, currency, benefits, description, published";
    async function openOffer(creatorId) {
        const view = panel("Subscribe", empty("Loading..."));
        try {
            const plan = must(await supabaseClient.from("creator_plans").select(PLAN).eq("creator_id", creatorId).maybeSingle());
            if (!plan?.published) { view.body.innerHTML = empty("This creator has not opened subscriptions."); return; }
            const who = (await profiles([creatorId])).get(creatorId);
            const posts = must(await supabaseClient.from("exclusive_posts").select("title, media_type")
                .eq("creator_id", creatorId).eq("status", "published").order("created_at", { ascending: false }).limit(5)) || [];
            view.body.innerHTML = `${creator(who)}
                <p class="pxp-price">${money(plan.monthly_minor, plan.currency)} <small>every month</small></p>
                <p>${esc(plan.description)}</p>
                ${plan.benefits ? `<h4>What you get</h4><p class="pxp-lines">${esc(plan.benefits)}</p>` : ""}
                ${posts.length ? `<h4>Recent exclusive posts</h4><ul>${posts.map(p => `<li>${esc(p.title)} (${p.media_type})</li>`).join("")}</ul>` : ""}
                <p class="pxp-muted">Renews automatically each month until you cancel. Cancel any time under Subscriptions; access lasts until the paid month ends.</p>
                <button type="button" class="pxp-btn" data-go>Subscribe</button>`;
            payButton(view.body.querySelector("[data-go]"), { action: "subscribe", creatorId }, () => view.close());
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
                    <span>${money(p.amount_minor, p.currency)}</span>
                    ${p.kind === "unlock" && p.status === "paid" && p.post_id ? `<button type="button" class="pxp-btn" data-open="${esc(p.post_id)}">Open</button>` : ""}
                </div>`).join("") : empty("No purchases yet.")}
                <h4>Creator earnings</h4>
                <p>Total after commission: <strong>${money(net(earned))}</strong><br>This month: <strong>${money(net(earned.filter(p => new Date(p.paid_at) >= monthStart)))}</strong><br>
                Active subscribers: <strong>${active.length}</strong> &middot; Monthly recurring: <strong>${money(active.filter(s => s.status === "active").reduce((n, s) => n + s.price_minor, 0))}</strong><br>
                Purchases: <strong>${earned.filter(p => p.kind === "unlock").length}</strong></p>
                ${fans.length ? fans.map(s => `<div class="pxp-row">${creator(people.get(s.subscriber_id))}<span><small>${live(s) ? "Active" : "Expired"}</small></span></div>`).join("") : ""}
                <p class="pxp-muted">Payouts are not automated yet. These are records, not a withdrawable balance.</p>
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

    async function subscribeButton() {
        const follow = $("publicProfileFollowButton");
        const target = viewedProfileUserId;
        if (!follow) return;
        $("pxpSubscribe")?.remove();
        if (!currentUser || !target || target === currentUser.id) return;
        const { data } = await supabaseClient.from("creator_plans").select("monthly_minor, currency, published")
            .eq("creator_id", target).maybeSingle();
        if (!data?.published || target !== viewedProfileUserId || $("pxpSubscribe")) return;
        const button = document.createElement("button");
        button.type = "button";
        button.id = "pxpSubscribe";
        button.className = "pxp-btn";
        button.textContent = `Subscribe ${money(data.monthly_minor, data.currency)}`;
        button.onclick = () => openOffer(target);
        follow.parentElement.after(button); // own line, so the price never gets cut off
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
            <div class="pxp-people"></div><button type="button" class="pxp-btn" data-send disabled>Send</button>${extra}`);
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
            list.innerHTML = (data || []).map(p => `<label class="pxp-row"><span>${p.avatar_url ? `<img class="pxp-face" src="${esc(p.avatar_url)}" alt="">` : ""}
                ${esc(nameOf(p))}</span><input type="checkbox" value="${esc(p.id)}" ${chosen.has(p.id) ? "checked" : ""}></label>`).join("") || empty("Nobody found.");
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
            let seen = null;
            new MutationObserver(() => {
                if (viewedProfileUserId !== seen || !$("pxpSubscribe")) { seen = viewedProfileUserId; subscribeButton(); }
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

    window.patriodxPlus = { openPost, openOffer, openMoney, openSupport, showPost };
    if (document.readyState === "complete") start();
    else window.addEventListener("DOMContentLoaded", start, { once: true });
})();
