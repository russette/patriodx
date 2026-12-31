/* =========================================================
   PATRIODX EXCLUSIVE (phases 1-3)
   Self-contained. Load AFTER script.js. script.js is not edited.
========================================================= */
(function setupPATRIODXExclusive() {
    "use strict";

    const RETURN_KEY = "patriodxReturnToExclusive";
    const AGREEMENT_VERSION = "2026-12-draft";
    const MAX_PHOTO = 20 * 1024 * 1024;
    const MAX_VIDEO = 300 * 1024 * 1024;
    const MAX_SECONDS = 600;
    const PROFILE_COLUMNS =
        "id, username, display_name, avatar_url, is_owner, is_verified, " +
        "verification_tier, verification_expires_at, show_badge, identity_changed_at";

    const TABS = [
        ["overview", "Overview"], ["posts", "Exclusive Posts"], ["videos", "Videos"],
        ["discover", "Discover"], ["subscribers", "Subscribers"], ["earnings", "Earnings"],
        ["transactions", "Transactions"], ["payouts", "Payout Accounts"],
        ["plans", "Subscription Plans"], ["analytics", "Analytics"], ["settings", "Settings"]
    ];
    const MODES = {
        public: "Public",
        followers: "Followers only",
        subscribers: "Subscribers only",
        purchase: "Pay to unlock",
        purchase_or_subscribers: "Pay to unlock or subscribe"
    };

    let tab = "overview";
    let renderId = 0;
    let account = null;
    let verified = false;
    let ready = false;          // true only when the current section has finished loading
    const scrolls = {};         // last scroll position of each section

    const root = () => document.getElementById("exclusiveRoot");
    const esc = value => String(value ?? "").replace(/[&<>"']/g, c =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const toast = (message, type) => showPATRIODXToast(message, type || "info");
    const icons = () => { if (window.lucide) window.lucide.createIcons(); };
    const onPage = page => window.location.hash.replace("#", "") === page;
    const money = minor => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(minor / 100);
    const card = html => `<div class="px-ex-card">${html}</div>`;

    const flag = {
        get() { try { return sessionStorage.getItem(RETURN_KEY) === "1"; } catch (e) { return false; } },
        set(on) { try { on ? sessionStorage.setItem(RETURN_KEY, "1") : sessionStorage.removeItem(RETURN_KEY); } catch (e) {} }
    };

    function friendly(error) {
        const message = String(error?.message || "Something went wrong.");
        if (/does not exist|schema cache|bucket not found/i.test(message)) {
            return "Exclusive is not switched on in the database yet. Run exclusive.sql in Supabase.";
        }
        if (/maximum allowed size|too large|413/i.test(message)) {
            return "That file is larger than your Supabase storage limit allows.";
        }
        return message;
    }

    /* ---------- creator identity, used everywhere Exclusive content shows ---------- */
    function creatorHTML(profile) {
        if (!profile) return '<p class="px-creator"><strong>PATRIODX creator</strong></p>';
        const name = profile.display_name || profile.username || "PATRIODX creator";
        const id = esc(profile.id);
        const avatar = profile.avatar_url
            ? `<img src="${esc(profile.avatar_url)}" alt="">`
            : `<span>${esc(name.charAt(0).toUpperCase())}</span>`;
        return `<div class="px-creator">
            <button type="button" class="px-creator-avatar" data-px-profile="${id}" aria-label="Open ${esc(name)}'s profile">${avatar}</button>
            <div>
                <div class="px-creator-name"><button type="button" data-px-profile="${id}">${esc(name)}</button> ${getPATRIODXBadge(profile)}</div>
                ${profile.username ? `<button type="button" class="px-creator-handle" data-px-profile="${id}">@${esc(profile.username)}</button>` : ""}
            </div></div>`;
    }
    window.patriodxCreatorHTML = creatorHTML;

    document.addEventListener("click", async event => {
        const link = event.target.closest("[data-px-profile]");
        if (!link || !currentUser) return;
        const userId = link.dataset.pxProfile;
        if (userId === currentUser.id) return navigatePATRIODX("profile");
        // Back from the profile returns to this page and position.
        mobileProfileReturnSection = window.location.hash.replace("#", "") || "social";
        mobileProfileReturnScrollY = window.scrollY;
        window.patriodxChatProfileReturnConversationId = null;
        window.patriodxAuthorProfileReturnPostData = null;
        try {
            await loadPublicProfile(userId);
        } catch (error) {
            console.error("Could not open creator profile:", error);
            toast("Could not open this profile.", "error");
        }
    });

    /* ---------- PATRIODX dialog (phone Back closes it) ---------- */
    function dialog(title, inner, submitLabel, onSubmit) {
        const wrap = document.createElement("div");
        wrap.className = "px-dialog";
        wrap.innerHTML = `<form role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate>
            <header><h3>${esc(title)}</h3><button type="button" data-close aria-label="Close">×</button></header>
            ${inner}
            <button type="submit" class="px-dialog-submit">${esc(submitLabel)}</button></form>`;
        document.body.appendChild(wrap);
        const at = window.scrollY;
        history.pushState({ ...(history.state || {}), pxDialog: true }, "");

        let open = true;
        const onBack = event => {
            event.stopImmediatePropagation();   // only the dialog closes; the page stays as it is
            window.removeEventListener("popstate", onBack, true);
            open = false;
            wrap.remove();
            // the browser may move the page when stepping back; put it where it was
            requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: at, behavior: "instant" })));
        };
        window.addEventListener("popstate", onBack, true);
        const close = () => { if (open) { open = false; history.back(); } };

        wrap.addEventListener("click", event => {
            if (event.target === wrap || event.target.closest("[data-close]")) close();
        });
        const form = wrap.querySelector("form");
        form.addEventListener("submit", async event => {
            event.preventDefault();
            const button = form.querySelector(".px-dialog-submit");
            button.disabled = true;
            if (await onSubmit(form)) close();
            else button.disabled = false;
        });
        return form;
    }

    const REPORT_REASONS = ["Nudity or sexual content", "Harassment or bullying", "Violence or dangerous content",
        "Scam or fraud", "Copyright violation", "Hate or abusive content", "Spam or misleading information", "Other"];

    function openReport(postId) {
        const form = dialog("Report Content", `
            <fieldset><legend>Why are you reporting this?</legend>
                ${REPORT_REASONS.map(reason =>
                    `<label><input type="radio" name="reason" value="${reason}"> <span>${reason}</span></label>`).join("")}
            </fieldset>
            <label class="px-dialog-field">Explanation (optional)<textarea name="details" maxlength="400" rows="3"></textarea></label>`,
            "Submit Report", async () => {
                const reason = form.elements.reason.value;
                const details = form.elements.details.value.trim();
                const { error } = await supabaseClient.from("exclusive_reports").insert({
                    post_id: postId, reporter_id: currentUser.id,
                    reason: (details ? `${reason}: ${details}` : reason).slice(0, 500)
                });
                if (error?.code === "23505") { toast("You have already reported this post."); return true; }
                if (error) { toast(friendly(error), "error"); return false; }
                toast("Your report has been submitted.", "success");
                return true;
            });
        const submit = form.querySelector(".px-dialog-submit");
        submit.disabled = true;
        form.addEventListener("change", () => { submit.disabled = !form.elements.reason.value; });
    }

    function openPriceChange(post) {
        const form = dialog("Change price", `
            <label class="px-dialog-field">New price in USD
                <input name="price" inputmode="decimal" value="${(post.price_minor / 100).toFixed(2)}"></label>`,
            "Save price", async () => {
                const price = toMinor(form.elements.price.value);
                if (price === null || price < 99 || price > 9999) { toast("Enter a price from $0.99 to $99.99.", "warning"); return false; }
                const { error } = await supabaseClient.from("exclusive_posts").update({ price_minor: price }).eq("id", post.id);
                if (error) {
                    toast(/row-level security/i.test(error.message)
                        ? "To change prices you need Premium, an active creator account and a verified ID."
                        : friendly(error), "error");
                    return false;
                }
                toast("Price updated.", "success");
                setTimeout(render, 100);
                return true;
            });
    }

    const verifyCard = () => card(`
        <h3>Verify your ID to start selling</h3>
        <p class="px-ex-muted">PATRIODX checks your ID before you can sell in Exclusive or Marketplace.</p>
        <button type="button" class="px-ex-btn" data-ex-verify>Verify my ID</button>`);
    const wireVerify = body => body.querySelector("[data-ex-verify]")
        ?.addEventListener("click", () => navigatePATRIODX("premium-settings"));

    /* ---------- note shown to free users on the Premium page ---------- */
    function premiumNote(show) {
        document.getElementById("pxExPremiumNote")?.remove();
        const target = document.getElementById("premiumRoot");
        if (!show || !target) return;

        const note = document.createElement("div");
        note.id = "pxExPremiumNote";
        note.className = "px-ex-note";
        note.innerHTML = `
            <h3>Creator Studio is a Premium benefit</h3>
            <p>Choose Blue, Pro or Business to unlock PATRIODX EXCLUSIVE. You will come straight back here after upgrading.</p>
            <ul>
                <li>Publish exclusive photos and videos</li>
                <li>Set your own price per post</li>
                <li>Creator subscriptions and earnings</li>
            </ul>`;
        target.parentNode.insertBefore(note, target);
    }

    /* ---------- entry point ---------- */
    async function render(tries = 0) {
        const box = root();
        if (!box || !onPage("exclusive")) return;
        const id = ++renderId;
        ready = false;

        if (!currentUser) {
            box.innerHTML = card("<p>Loading Exclusive...</p>");
            if (tries < 40) setTimeout(() => render(tries + 1), 400);
            return;
        }

        box.innerHTML = card("<p>Loading Exclusive...</p>");

        let tier;
        try {
            tier = (await getPATRIODXPremiumContext(true)).tier;
        } catch (error) {
            box.innerHTML = card(`<p>${esc(friendly(error))}</p>`);
            return;
        }
        if (id !== renderId || !onPage("exclusive")) return;

        if (tier === "none") { renderBuyer(box, id); return; }

        flag.set(false);

        const { data, error } = await supabaseClient
            .from("creator_accounts").select("status, agreement_accepted_at")
            .eq("user_id", currentUser.id).maybeSingle();

        if (id !== renderId) return;
        if (error) { box.innerHTML = card(`<p>${esc(friendly(error))}</p>`); return; }

        const me = await supabaseClient.from("profiles")
            .select("id_verified, is_owner").eq("id", currentUser.id).maybeSingle();
        if (id !== renderId) return;
        verified = Boolean(me.data?.id_verified || me.data?.is_owner);

        account = data;
        if (!account) { renderActivation(box); return; }
        renderStudio(box, id);
    }

    // Free members: browse, buy and subscribe. Selling still needs Premium.
    function renderBuyer(box, id) {
        flag.set(false);
        tab = "discover";
        box.innerHTML = `<div class="px-ex-actions">
                <button type="button" class="px-ex-btn" data-ex-money>My purchases and subscriptions</button>
                <button type="button" class="px-ex-btn is-plain" data-ex-sell>Sell your own content</button>
            </div><div class="px-ex" id="pxExBody">${card("<p>Loading...</p>")}</div>`;
        box.querySelector("[data-ex-money]").onclick = () => window.patriodxPlus.openMoney();
        box.querySelector("[data-ex-sell]").onclick = () => { flag.set(true); navigatePATRIODX("premium"); };
        renderDiscover(box.querySelector("#pxExBody"), id);
    }

    function renderActivation(box) {
        box.innerHTML = card(`
            <h3>Activate Creator Studio</h3>
            <p class="px-ex-muted">Publish paid photos and videos from your PATRIODX account.</p>
            <form class="px-ex-form" id="pxExActivate">
                <p>By activating you agree that you own or have permission to sell everything you upload,
                that you will not post illegal, exploitative, harassing or impersonating content, that
                PATRIODX may remove content or suspend creators, and that earnings are not guaranteed.</p>
                <label class="px-ex-check"><input type="checkbox" required> I accept the creator monetization agreement</label>
                <button class="px-ex-btn" type="submit">Activate Creator Studio</button>
            </form>`);

        box.querySelector("#pxExActivate").addEventListener("submit", async event => {
            event.preventDefault();
            const button = event.target.querySelector("button");
            button.disabled = true;
            const { error } = await supabaseClient.from("creator_accounts")
                .insert({ user_id: currentUser.id, agreement_version: AGREEMENT_VERSION });
            if (error) { button.disabled = false; toast(friendly(error), "error"); return; }
            render();
        });
    }

    /* ---------- studio ---------- */
    async function renderStudio(box, id) {
        box.innerHTML = `
            <div class="px-ex-tabs">${TABS.map(([key, label]) =>
                `<button type="button" data-ex-tab="${key}" class="${key === tab ? "is-on" : ""}">${label}</button>`).join("")}
            </div>
            <div class="px-ex" id="pxExBody">${card("<p>Loading...</p>")}</div>`;

        box.querySelectorAll("[data-ex-tab]").forEach(button => {
            button.addEventListener("click", () => {
                const from = window.scrollY;
                tab = button.dataset.exTab;
                ready = false;
                // A section not opened yet starts where the tabs are, not at the top of the page.
                if (scrolls[tab] === undefined) {
                    const tabsTop = box.getBoundingClientRect().top + window.scrollY - 80;
                    scrolls[tab] = Math.max(0, Math.min(from, tabsTop));
                }
                renderStudio(box, ++renderId);
            });
        });
        box.querySelector(".px-ex-tabs .is-on")?.scrollIntoView({ block: "nearest", inline: "nearest" });

        const body = box.querySelector("#pxExBody");
        await fillSection(body, id);
        if (id !== renderId) return;
        const y = scrolls[tab] || 0;
        requestAnimationFrame(() => {
            window.scrollTo({ top: y, behavior: "instant" });
            requestAnimationFrame(() => { ready = true; });
        });
    }

    async function fillSection(body, id) {
        const soon = (title, text) => card(`<h3>${title}</h3><p class="px-ex-muted">${text}</p>`);
        const stats = list => `<div class="px-ex-grid">${list.map(([label, value]) =>
            card(`<div class="px-ex-stat">${label}<strong>${value}</strong></div>`)).join("")}</div>`;

        if (tab === "posts" || tab === "videos") return renderPosts(body, id);
        if (tab === "plans") return renderPlans(body, id);
        if (tab === "discover") return renderDiscover(body, id);

        const moneyCard = soon("Earnings and subscribers",
            '<button type="button" class="px-ex-btn" onclick="window.patriodxPlus.openMoney()">Open</button>');
        if (tab === "overview") {
            const { count, error } = await supabaseClient.from("exclusive_posts")
                .select("id", { count: "exact", head: true }).eq("creator_id", currentUser.id);
            if (id !== renderId) return;
            body.innerHTML = (error ? card(`<p>${esc(friendly(error))}</p>`) : "")
                + stats([["Exclusive posts", error ? "-" : count || 0]]) + moneyCard;
        } else if (tab === "earnings") {
            body.innerHTML = moneyCard;
        } else if (tab === "payouts") {
            body.innerHTML = card(`
                <h3>Payout accounts</h3>
                <p class="px-ex-muted">No payout provider is connected yet.</p>
                <p>ID verification: <strong>${verified ? "Verified" : "Not verified"}</strong></p>
                <button type="button" class="px-ex-btn is-plain" id="pxExId">Open Premium settings</button>`);
            body.querySelector("#pxExId").addEventListener("click", () => navigatePATRIODX("premium-settings"));
        } else if (tab === "settings") {
            body.innerHTML = card(`
                <h3>Monetization settings</h3>
                <p>Status: <strong>${account.status === "active" ? "Active" : "Suspended"}</strong></p>
                <p class="px-ex-muted">Agreement accepted ${esc(new Date(account.agreement_accepted_at).toLocaleDateString())}.
                Prices are in USD, from ${money(99)} to ${money(9999)}.</p>`);
        } else {
            const text = {
                subscribers: ["Subscribers", 'Set your monthly offer and see your subscribers. <button type="button" class="px-ex-btn" onclick="window.patriodxPlus.openMoney()">Open</button>'],
                transactions: ["Transactions", '<button type="button" class="px-ex-btn" onclick="window.patriodxPlus.openMoney()">View payments</button>'],
                analytics: ["Analytics", "Content performance is not tracked yet."]
            }[tab];
            body.innerHTML = soon(text[0], text[1]);
        }
    }

    /* ---------- post cards ---------- */
    function previewUrl(path) {
        return path ? supabaseClient.storage.from("exclusive-previews").getPublicUrl(path).data.publicUrl : "";
    }

    function mediaHTML(post, signed) {
        if (signed) {
            return post.media_type === "video"
                ? `<video class="px-ex-media" src="${esc(signed)}" controls playsinline preload="metadata"></video>`
                : `<img class="px-ex-media" src="${esc(signed)}" alt="${esc(post.title)}" loading="lazy">`;
        }
        return post.preview_path
            ? `<img class="px-ex-media" src="${esc(previewUrl(post.preview_path))}" alt="Locked preview" loading="lazy">`
            : `<div class="px-ex-media"></div>`;
    }

    async function signedUrls(posts) {
        const map = new Map();
        if (!posts.length) return map;
        const { data } = await supabaseClient.storage.from("exclusive-media")
            .createSignedUrls(posts.map(p => p.media_path), 900);
        (data || []).forEach(item => { if (item.signedUrl) map.set(item.path, item.signedUrl); });
        return map;
    }

    function details(post) {
        const length = post.duration_seconds
            ? ` · ${Math.floor(post.duration_seconds / 60)}:${String(post.duration_seconds % 60).padStart(2, "0")}` : "";
        return `<h4>${esc(post.title)}</h4>
            <p class="px-ex-muted">${esc(post.description)}</p>
            <p class="px-ex-muted">${post.media_type === "video" ? "Video" : "Photo"}${length} · ${MODES[post.access_mode]}
            ${post.price_minor ? " · " + money(post.price_minor) : ""}</p>`;
    }

    /* ---------- my posts + publishing ---------- */
    async function renderPosts(body, id) {
        const videosOnly = tab === "videos";
        let query = supabaseClient.from("exclusive_posts").select("*")
            .eq("creator_id", currentUser.id).order("created_at", { ascending: false });
        if (videosOnly) query = query.eq("media_type", "video");

        const { data, error } = await query;
        if (id !== renderId) return;
        if (error) { body.innerHTML = card(`<p>${esc(friendly(error))}</p>`); return; }

        const signed = await signedUrls(data || []);
        if (id !== renderId) return;

        const mine = await supabaseClient.from("profiles").select(PROFILE_COLUMNS).eq("id", currentUser.id).maybeSingle();
        if (id !== renderId) return;

        const form = account.status !== "active" ? card("<p>Your creator account is suspended.</p>")
            : !verified ? verifyCard() : card(`
            <h3>New exclusive ${videosOnly ? "video" : "post"}</h3>
            <form class="px-ex-form" id="pxExPublish">
                <label>File
                    <input type="file" name="file" required accept="${videosOnly ? "video/mp4" : "image/jpeg,image/png,image/webp,video/mp4"}">
                </label>
                <p class="px-ex-muted">Photos up to 20 MB. MP4 videos up to 300 MB and 10 minutes.</p>
                <label>Title <input name="title" maxlength="120" required></label>
                <label>Description <textarea name="description" maxlength="1000" rows="3"></textarea></label>
                <label>Who can see it
                    <select name="mode">${Object.entries(MODES).map(([key, label]) =>
                        `<option value="${key}" ${key === "purchase" ? "selected" : ""}>${label}</option>`).join("")}</select>
                </label>
                <label data-ex-price>Price (USD) <input name="price" inputmode="decimal" placeholder="4.99"></label>
                <button class="px-ex-btn" type="submit">Publish</button>
            </form>`);

        body.innerHTML = form + ((data || []).length
            ? `<div class="px-ex-posts">${data.map(post => `
                <article class="px-ex-card px-ex-post">
                    ${creatorHTML(mine.data)}
                    ${mediaHTML(post, signed.get(post.media_path))}
                    ${details(post)}
                    ${post.status === "removed" ? "<p><strong>Removed by PATRIODX</strong></p>" : ""}
                    <div class="px-ex-actions">
                        ${post.price_minor && verified && account.status === "active" ? `<button type="button" class="px-ex-btn is-plain" data-ex-price-edit="${esc(post.id)}">Change price</button>` : ""}
                        <button type="button" class="px-ex-btn is-plain" data-ex-delete="${esc(post.id)}">Delete</button>
                    </div>
                </article>`).join("")}</div>`
            : card(`<p class="px-ex-muted">No exclusive ${videosOnly ? "videos" : "posts"} yet.</p>`));

        wireVerify(body);
        const publishForm = body.querySelector("#pxExPublish");
        if (publishForm) {
            const mode = publishForm.elements.mode;
            const price = body.querySelector("[data-ex-price]");
            mode.addEventListener("change", () => { price.hidden = !mode.value.startsWith("purchase"); price.style.display = price.hidden ? "none" : ""; });
            publishForm.addEventListener("submit", publish);
        }

        body.querySelectorAll("[data-ex-price-edit]").forEach(button => {
            button.addEventListener("click", () =>
                openPriceChange(data.find(p => p.id === button.dataset.exPriceEdit)));
        });

        body.querySelectorAll("[data-ex-delete]").forEach(button => {
            button.addEventListener("click", async () => {
                const post = data.find(p => p.id === button.dataset.exDelete);
                const ok = await showPATRIODXConfirm("Delete post?", "This removes the post and its file.");
                if (!ok || !post) return;
                const result = await supabaseClient.from("exclusive_posts").delete().eq("id", post.id);
                if (result.error) { toast(friendly(result.error), "error"); return; }
                await removeFiles(post.media_path, post.preview_path);
                render();
            });
        });
    }

    async function removeFiles(mediaPath, previewPath) {
        if (mediaPath) await supabaseClient.storage.from("exclusive-media").remove([mediaPath]);
        if (previewPath) await supabaseClient.storage.from("exclusive-previews").remove([previewPath]);
    }

    // crypto.randomUUID only exists on https; this also works on a plain-http test server.
    function newId() {
        const b = crypto.getRandomValues(new Uint8Array(16));
        b[6] = (b[6] & 15) | 64;
        b[8] = (b[8] & 63) | 128;
        const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }

    // "1,5" or "abc" are rejected; no floating point is used for money.
    function toMinor(text) {
        const match = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(String(text).trim());
        return match ? Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0")) : null;
    }

    // A tiny copy scaled back up: real blur that works on every phone browser.
    function blurred(source, width, height) {
        const small = document.createElement("canvas");
        small.width = 32;
        small.height = Math.max(1, Math.round(32 * height / width));
        small.getContext("2d").drawImage(source, 0, 0, small.width, small.height);

        const big = document.createElement("canvas");
        big.width = 480;
        big.height = Math.max(1, Math.round(480 * height / width));
        big.getContext("2d").drawImage(small, 0, 0, big.width, big.height);
        return new Promise(resolve => big.toBlob(resolve, "image/jpeg", 0.7));
    }

    // Returns { preview, duration }. A video without a readable frame has no preview.
    function inspect(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const isVideo = file.type.startsWith("video/");
            const element = isVideo ? document.createElement("video") : new Image();
            let done = false;
            let duration = null;
            let timer = null;

            const finish = async (preview, error) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                URL.revokeObjectURL(url);
                error ? reject(error) : resolve({ preview, duration });
            };

            element.onerror = () => finish(null, new Error("This file could not be read."));

            if (isVideo) {
                element.muted = true;
                element.playsInline = true;
                element.preload = "auto";
                element.onloadedmetadata = () => {
                    duration = Math.ceil(element.duration);
                    if (!Number.isFinite(duration)) return finish(null, new Error("Could not read the video length."));
                    if (duration > MAX_SECONDS) return finish(null, new Error("Videos can be 10 minutes at most."));
                    timer = setTimeout(() => finish(null), 6000);
                    element.currentTime = Math.min(1, element.duration / 2);
                };
                element.onseeked = async () =>
                    finish(await blurred(element, element.videoWidth || 4, element.videoHeight || 3));
            } else {
                element.onload = async () => finish(await blurred(element, element.naturalWidth, element.naturalHeight));
            }

            element.src = url;
        });
    }

    async function publish(event) {
        event.preventDefault();
        const form = event.target;
        const button = form.querySelector('button[type="submit"]');
        const file = form.elements.file.files[0];
        const mode = form.elements.mode.value;
        const paid = mode.startsWith("purchase");
        const price = paid ? toMinor(form.elements.price.value) : null;
        const isVideo = file?.type === "video/mp4";

        if (!file || !["image/jpeg", "image/png", "image/webp", "video/mp4"].includes(file.type)) {
            return toast("Use a JPEG, PNG, WebP or MP4 file.", "warning");
        }
        if (file.size > (isVideo ? MAX_VIDEO : MAX_PHOTO)) {
            return toast(isVideo ? "Videos can be 300 MB at most." : "Photos can be 20 MB at most.", "warning");
        }
        if (paid && (price === null || price < 99 || price > 9999)) {
            return toast("Enter a price from $0.99 to $99.99.", "warning");
        }
        if (!form.elements.title.value.trim()) return toast("Add a title.", "warning");

        button.disabled = true;
        button.textContent = "Uploading...";

        const postId = newId();
        const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4" }[file.type];
        const mediaPath = `${currentUser.id}/${postId}.${extension}`;
        let previewPath = null;
        let uploaded = false;

        try {
            const info = await inspect(file);

            let result = await supabaseClient.storage.from("exclusive-media")
                .upload(mediaPath, file, { contentType: file.type });
            if (result.error) throw result.error;
            uploaded = true;

            if (info.preview) {
                const path = `${currentUser.id}/${postId}.jpg`;
                result = await supabaseClient.storage.from("exclusive-previews")
                    .upload(path, info.preview, { contentType: "image/jpeg" });
                if (result.error) throw result.error;
                previewPath = path;
            }

            result = await supabaseClient.from("exclusive_posts").insert({
                id: postId,
                creator_id: currentUser.id,
                title: form.elements.title.value.trim(),
                description: form.elements.description.value.trim(),
                media_type: isVideo ? "video" : "photo",
                access_mode: mode,
                price_minor: price,
                media_path: mediaPath,
                preview_path: previewPath,
                duration_seconds: info.duration
            });
            if (result.error) throw result.error;

            toast("Published to Exclusive.", "success");
            render();
        } catch (error) {
            console.error("Exclusive publish failed:", error);
            if (uploaded) await removeFiles(mediaPath, previewPath);
            toast(friendly(error), "error");
            button.disabled = false;
            button.textContent = "Publish";
        }
    }

    /* ---------- subscription prices, set by the creator ---------- */
    async function renderPlans(body, id) {
        if (!verified) { body.innerHTML = verifyCard(); wireVerify(body); return; }
        const [plan, settings] = await Promise.all([
            supabaseClient.from("creator_plans").select("*").eq("creator_id", currentUser.id).maybeSingle(),
            supabaseClient.from("exclusive_settings").select("commission_bps").eq("id", 1).maybeSingle()
        ]);
        if (id !== renderId) return;
        const failed = plan.error || settings.error;
        if (failed) {
            body.innerHTML = card(`<p>${esc(/does not exist|schema cache/i.test(failed.message)
                ? "Run exclusive-2.sql in Supabase to switch on subscription prices." : friendly(failed))}</p>`);
            return;
        }

        const bps = settings.data?.commission_bps ?? 1000;
        const value = minor => minor ? (minor / 100).toFixed(2) : "";

        body.innerHTML = card(`
            <h3>Your subscription prices</h3>
            <p class="px-ex-muted">You decide the price. The yearly price must be less than 12 monthly payments.</p>
            <form class="px-ex-form" id="pxExPlan">
                <label>Monthly (USD) <input name="monthly" inputmode="decimal" value="${value(plan.data?.monthly_minor)}" placeholder="5.00" required></label>
                <label>Yearly (USD) <input name="yearly" inputmode="decimal" value="${value(plan.data?.yearly_minor)}" placeholder="55.00" required></label>
                <label>Extra benefits <textarea name="benefits" maxlength="500" rows="3">${esc(plan.data?.benefits || "")}</textarea></label>
                <p class="px-ex-muted" id="pxExShare"></p>
                <button class="px-ex-btn" type="submit">Save prices</button>
            </form>`);

        const form = body.querySelector("#pxExPlan");
        const share = () => {
            const line = (name, minor) => minor
                ? `${name}: you receive ${money(minor - Math.round(minor * bps / 10000))}` : "";
            form.querySelector("#pxExShare").textContent =
                [line("Monthly", toMinor(form.elements.monthly.value)), line("Yearly", toMinor(form.elements.yearly.value))]
                    .filter(Boolean).join(" · ") +
                ` (after ${bps / 100}% PATRIODX commission, before payment fees and taxes)`;
        };
        form.addEventListener("input", share);
        share();

        form.addEventListener("submit", async event => {
            event.preventDefault();
            const monthly = toMinor(form.elements.monthly.value);
            const yearly = toMinor(form.elements.yearly.value);
            if (monthly === null || monthly < 99 || monthly > 9999) return toast("Monthly price: $0.99 to $99.99.", "warning");
            if (yearly === null || yearly < 99 || yearly > 99999) return toast("Yearly price: $0.99 to $999.99.", "warning");
            if (yearly >= monthly * 12) return toast("Yearly must be cheaper than 12 months.", "warning");

            const result = await supabaseClient.from("creator_plans").upsert({
                creator_id: currentUser.id, monthly_minor: monthly, yearly_minor: yearly,
                benefits: form.elements.benefits.value.trim(), updated_at: new Date().toISOString(),
                published: true // without this the Subscribe button stays closed
            });
            if (result.error) return toast(friendly(result.error), "error");
            toast("Saved. People can now subscribe from your profile.", "success");
        });
    }

    /* ---------- discover (what customers see) ---------- */
    async function renderDiscover(body, id) {
        const { data, error } = await supabaseClient.from("exclusive_posts").select("*")
            .eq("status", "published").neq("creator_id", currentUser.id)
            .order("created_at", { ascending: false }).limit(30);
        if (id !== renderId) return;
        if (error) { body.innerHTML = card(`<p>${esc(friendly(error))}</p>`); return; }
        if (!data?.length) { body.innerHTML = card('<p class="px-ex-muted">No creators have published yet.</p>'); return; }

        const [plans, profiles, signed] = await Promise.all([
            supabaseClient.from("creator_plans").select("creator_id, monthly_minor, published")
                .in("creator_id", [...new Set(data.map(p => p.creator_id))]),
            supabaseClient.from("profiles").select(PROFILE_COLUMNS).in("id", [...new Set(data.map(p => p.creator_id))]),
            signedUrls(data.filter(p => p.access_mode === "public"))
        ]);
        if (id !== renderId) return;

        const byId = new Map((profiles.data || []).map(p => [p.id, p]));
        const planBy = new Map((plans.data || []).map(p => [p.creator_id, p]));

        body.innerHTML = `<div class="px-ex-posts">${data.map(post => {
            const creator = byId.get(post.creator_id);
            const open = post.access_mode === "public";
            const plan = post.access_mode.includes("subscribers") && planBy.get(post.creator_id)?.published
                ? planBy.get(post.creator_id) : null;
            const buttons = [];
            if (post.price_minor) buttons.push(`Unlock for ${money(post.price_minor)}`);
            if (plan) buttons.push(`${money(plan.monthly_minor)} / month`);
            else if (post.access_mode === "subscribers") buttons.push("Subscribers only");
            return `
                <article class="px-ex-card px-ex-post">
                    ${creatorHTML(creator)}
                    ${mediaHTML(post, signed.get(post.media_path))}
                    ${details(post)}
                    <div class="px-ex-actions">
                        ${open ? "" : buttons.map(text => `<button type="button" class="px-ex-btn" data-ex-unlock="${esc(post.id)}">${text}</button>`).join("")}
                        <button type="button" class="px-ex-btn is-plain" data-ex-report="${esc(post.id)}">Report</button>
                    </div>
                </article>`;
        }).join("")}</div>`;

        body.querySelectorAll("[data-ex-unlock]").forEach(button =>
            button.addEventListener("click", () => window.patriodxPlus.openPost(button.dataset.exUnlock)));

        body.querySelectorAll("[data-ex-report]").forEach(button =>
            button.addEventListener("click", () => openReport(button.dataset.exReport)));
        icons();
    }

    window.addEventListener("scroll", () => {
        if (ready && onPage("exclusive") && !document.querySelector(".px-dialog")) scrolls[tab] = window.scrollY;
    }, { passive: true });

    // Lets the Social "+" button open a chosen Studio tab.
    window.patriodxOpenExclusive = which => { tab = which || "overview"; navigatePATRIODX("exclusive"); };

    /* ---------- plug into the existing app ---------- */
    PATRIODX_PAGES.push("exclusive");

    const baseNavigate = navigatePATRIODX;
    navigatePATRIODX = function (page) {
        const result = baseNavigate.apply(this, arguments);

        if (page === "exclusive") {
            premiumNote(false);
            render();
        } else if (page === "premium") {
            premiumNote(flag.get());
            // Came from Exclusive and now has a plan (for example, back from payment).
            if (flag.get() && currentUser) {
                getPATRIODXPremiumContext(true).then(context => {
                    if (context.tier !== "none" && flag.get() && onPage("premium")) {
                        flag.set(false);
                        navigatePATRIODX("exclusive");
                    }
                });
            }
        } else if (!String(page).startsWith("premium")) {
            flag.set(false);
        }

        return result;
    };

    document.getElementById("ownProfileExclusiveButton")?.addEventListener("click", () => {
        const backdrop = document.getElementById("ownProfileMenuBackdrop");
        if (typeof closeOwnProfileMenu === "function") closeOwnProfileMenu();
        else if (backdrop) backdrop.hidden = true;
        navigatePATRIODX("exclusive");
    });

    // Refreshing the page while on #exclusive
    if (onPage("exclusive")) navigatePATRIODX("exclusive", { preserveHistory: true });
})();
