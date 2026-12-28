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
        subscribers: "Subscribers only",
        purchase: "Pay to unlock",
        purchase_or_subscribers: "Pay to unlock or subscribe"
    };

    let tab = "overview";
    let renderId = 0;
    let account = null;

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
                <li>Creator subscriptions and earnings (coming soon)</li>
            </ul>`;
        target.parentNode.insertBefore(note, target);
    }

    /* ---------- entry point ---------- */
    async function render(tries = 0) {
        const box = root();
        if (!box || !onPage("exclusive")) return;
        const id = ++renderId;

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

        if (tier === "none") {
            flag.set(true);
            box.innerHTML = "";
            // replace, so the phone Back button does not bounce between the two pages
            history.replaceState({ page: "premium" }, "", "#premium");
            navigatePATRIODX("premium");
            return;
        }

        flag.set(false);

        const { data, error } = await supabaseClient
            .from("creator_accounts").select("status, agreement_accepted_at")
            .eq("user_id", currentUser.id).maybeSingle();

        if (id !== renderId) return;
        if (error) { box.innerHTML = card(`<p>${esc(friendly(error))}</p>`); return; }

        account = data;
        if (!account) { renderActivation(box); return; }
        renderStudio(box, id);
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
                tab = button.dataset.exTab;
                renderStudio(box, ++renderId);
            });
        });

        const body = box.querySelector("#pxExBody");
        const soon = (title, text) => card(`<h3>${title}</h3><p class="px-ex-muted">${text}</p>`);
        const stats = list => `<div class="px-ex-grid">${list.map(([label, value]) =>
            card(`<div class="px-ex-stat">${label}<strong>${value}</strong></div>`)).join("")}</div>`;

        if (tab === "posts" || tab === "videos") return renderPosts(body, id);
        if (tab === "discover") return renderDiscover(body, id);

        if (tab === "overview") {
            const { count, error } = await supabaseClient.from("exclusive_posts")
                .select("id", { count: "exact", head: true }).eq("creator_id", currentUser.id);
            if (id !== renderId) return;
            body.innerHTML = (error ? card(`<p>${esc(friendly(error))}</p>`) : "") + stats([
                ["Exclusive posts", error ? "-" : count || 0],
                ["Total earnings", money(0)], ["Available balance", money(0)],
                ["Pending balance", money(0)], ["Content sales", 0],
                ["Active subscribers", 0], ["New subscribers", 0],
                ["Content views", "Not tracked yet"], ["Revenue this month", money(0)]
            ]) + soon("Recent transactions", "Nothing yet. Buying is not open, so no money has moved.");
        } else if (tab === "earnings") {
            body.innerHTML = stats(["Pending", "Available", "Processing", "Paid", "Refunded", "Disputed"]
                .map(label => [label, money(0)]))
                + soon("Earnings", "Sales start once a marketplace payment provider is connected.");
        } else if (tab === "payouts") {
            body.innerHTML = card(`
                <h3>Payout accounts</h3>
                <p class="px-ex-muted">No payout provider is connected yet.</p>
                <p>ID verification: <strong>${currentProfile?.id_verified ? "Verified" : "Not verified"}</strong></p>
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
                subscribers: ["Subscribers", "Creator subscriptions are not open yet."],
                transactions: ["Transactions", "No transactions yet."],
                plans: ["Subscription plans", "Recurring plans arrive with creator subscriptions."],
                analytics: ["Analytics", "Sales and content performance appear once buying is open."]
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

        const form = account.status !== "active" ? card("<p>Your creator account is suspended.</p>") : card(`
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
                    ${mediaHTML(post, signed.get(post.media_path))}
                    ${details(post)}
                    ${post.status === "removed" ? "<p><strong>Removed by PATRIODX</strong></p>" : ""}
                    <button type="button" class="px-ex-btn is-plain" data-ex-delete="${esc(post.id)}">Delete</button>
                </article>`).join("")}</div>`
            : card(`<p class="px-ex-muted">No exclusive ${videosOnly ? "videos" : "posts"} yet.</p>`));

        const publishForm = body.querySelector("#pxExPublish");
        if (publishForm) {
            const mode = publishForm.elements.mode;
            const price = body.querySelector("[data-ex-price]");
            mode.addEventListener("change", () => { price.hidden = !mode.value.startsWith("purchase"); price.style.display = price.hidden ? "none" : ""; });
            publishForm.addEventListener("submit", publish);
        }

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

    /* ---------- discover (what customers see) ---------- */
    async function renderDiscover(body, id) {
        const { data, error } = await supabaseClient.from("exclusive_posts").select("*")
            .eq("status", "published").neq("creator_id", currentUser.id)
            .order("created_at", { ascending: false }).limit(30);
        if (id !== renderId) return;
        if (error) { body.innerHTML = card(`<p>${esc(friendly(error))}</p>`); return; }
        if (!data?.length) { body.innerHTML = card('<p class="px-ex-muted">No creators have published yet.</p>'); return; }

        const [profiles, signed] = await Promise.all([
            supabaseClient.from("profiles").select(PROFILE_COLUMNS).in("id", [...new Set(data.map(p => p.creator_id))]),
            signedUrls(data.filter(p => p.access_mode === "public"))
        ]);
        if (id !== renderId) return;

        const byId = new Map((profiles.data || []).map(p => [p.id, p]));

        body.innerHTML = `<div class="px-ex-posts">${data.map(post => {
            const creator = byId.get(post.creator_id);
            const open = post.access_mode === "public";
            const label = post.access_mode === "subscribers" ? "Subscribe to unlock"
                : `Unlock for ${money(post.price_minor || 0)}`;
            return `
                <article class="px-ex-card px-ex-post">
                    <p><strong>${esc(creator?.display_name || creator?.username || "PATRIODX creator")}</strong>
                        ${creator ? getPATRIODXBadge(creator) : ""}</p>
                    ${mediaHTML(post, signed.get(post.media_path))}
                    ${details(post)}
                    <div class="px-ex-actions">
                        ${open ? "" : `<button type="button" class="px-ex-btn" data-ex-unlock>${label}</button>`}
                        <button type="button" class="px-ex-btn is-plain" data-ex-report="${esc(post.id)}">Report</button>
                    </div>
                </article>`;
        }).join("")}</div>`;

        body.querySelectorAll("[data-ex-unlock]").forEach(button =>
            button.addEventListener("click", () => toast("Buying is not open yet. You have not been charged.")));

        body.querySelectorAll("[data-ex-report]").forEach(button =>
            button.addEventListener("click", async () => {
                const reason = window.prompt("Why are you reporting this post?");
                if (!reason?.trim()) return;
                const { error: failed } = await supabaseClient.from("exclusive_reports").insert({
                    post_id: button.dataset.exReport, reporter_id: currentUser.id, reason: reason.trim().slice(0, 500)
                });
                if (failed && failed.code !== "23505") return toast(friendly(failed), "error");
                toast("Report received.", "success");
            }));
        icons();
    }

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
