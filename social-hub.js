/* =========================================================
   PATRIODX SOCIAL HUB - load after script.js and exclusive.js.
   Five feed tabs, combined Latest, + button, job location picker,
   privacy option sheets and Settings scroll restore.
========================================================= */
(function setupPATRIODXSocialHub() {
    "use strict";

    const $ = id => document.getElementById(id);
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const usd = n => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
    const PROFILE = "id, username, display_name, avatar_url, is_owner, is_verified, verification_tier, " +
        "verification_expires_at, show_badge, identity_changed_at";

    const tier = async () => currentUser ? (await getPATRIODXPremiumContext()).tier : "none";

    // Restricted destinations: free members go to Premium.
    async function premiumOnly(go) {
        if ((await tier()) === "none") return navigatePATRIODX("premium");
        go();
    }

    /* ---------- data for the three extra categories ---------- */
    async function profilesFor(ids) {
        const list = [...new Set(ids.filter(Boolean))];
        if (!list.length) return new Map();
        const { data } = await supabaseClient.from("profiles").select(PROFILE).in("id", list);
        return new Map((data || []).map(p => [p.id, p]));
    }

    const who = p => p
        ? `<strong>${esc(p.display_name || p.username || "PATRIODX member")}</strong> ${getPATRIODXBadge(p)}`
        : "<strong>PATRIODX member</strong>";

    const card = (kind, label, date, inner, owner, ref) => ({
        date: new Date(date || 0).getTime(), owner,
        html: `<article class="px-hub-card" data-px-kind="${kind}" data-px-ref="${esc(ref)}"><span class="px-hub-label">${label}</span>${inner}</article>`
    });
    const button = (kind, text) => `<p><button type="button" class="px-hub-btn" data-px-open="${kind}">${text}</button></p>`;

    const sources = {
        async exclusive() {
            const { data, error } = await supabaseClient.from("exclusive_posts").select("*")
                .eq("status", "published").order("created_at", { ascending: false }).limit(20);
            if (error) throw error;
            const people = await profilesFor((data || []).map(p => p.creator_id));
            return (data || []).map(post => {
                const src = post.preview_path
                    ? supabaseClient.storage.from("exclusive-previews").getPublicUrl(post.preview_path).data.publicUrl : "";
                const access = post.price_minor ? usd(post.price_minor / 100)
                    : post.access_mode === "public" ? "Free" : "Subscribers";
                return card("exclusive", "Exclusive", post.created_at, `
                    ${window.patriodxCreatorHTML(people.get(post.creator_id))}
                    ${src ? `<img src="${esc(src)}" alt="Preview" loading="lazy">` : ""}
                    <h4>${esc(post.title)}</h4>
                    <p>${esc(post.description)}</p>
                    <p><span class="px-hub-price">${access}</span>
                       <span class="px-hub-muted">${post.media_type === "video" ? "Video" : "Photo"}</span></p>
                    ${`<p><button type="button" class="px-hub-btn" onclick="window.patriodxPlus.openPost('${esc(post.id)}')">${post.price_minor ? "Unlock" : "View"}</button></p>`}`,
                    post.creator_id, post.id);
            });
        },

        async marketplace() {
            const { data, error } = await supabaseClient.from("marketplace_products")
                .select("id, business_id, name, category, price, image_url, in_stock, created_at")
                .order("created_at", { ascending: false }).limit(20);
            if (error) throw error;
            if (!data?.length) return [];
            const sellers = await supabaseClient.from("marketplace_seller_profiles")
                .select("business_id, seller_id").in("business_id", [...new Set(data.map(p => p.business_id))]);
            const sellerBy = new Map((sellers.data || []).map(s => [s.business_id, s.seller_id]));
            const people = await profilesFor([...sellerBy.values()]);
            return data.map(item => card("marketplace", "Marketplace", item.created_at, `
                ${window.patriodxCreatorHTML(people.get(sellerBy.get(item.business_id)))}
                ${item.image_url ? `<img src="${esc(item.image_url)}" alt="${esc(item.name)}" loading="lazy">` : ""}
                <h4>${esc(item.name)}</h4>
                <p><span class="px-hub-price">${usd(Number(item.price) || 0)}</span>
                   <span class="px-stock ${item.in_stock === false ? "is-out" : "is-in"}">${item.in_stock === false ? "Out of stock" : "In stock"}</span></p>
                ${button("marketplace", "View product")}`, sellerBy.get(item.business_id), item.id));
        },

        // Read from the job record itself, so a job can never be duplicated as a post.
        async jobs() {
            const { data, error } = await supabaseClient.from("job_posts")
                .select("id, business_id, title, description, location, created_at")
                .eq("status", "open").order("created_at", { ascending: false }).limit(20);
            if (error) throw error;
            const people = await profilesFor((data || []).map(j => j.business_id));
            return (data || []).map(job => {
                const text = String(job.description || "");
                return card("jobs", "Job opportunity", job.created_at, `
                    <p>${who(people.get(job.business_id))}</p>
                    <h4>${esc(job.title)}</h4>
                    <p class="px-hub-muted">${esc(job.location || "Location not stated")}</p>
                    <p>${esc(text.length > 180 ? text.slice(0, 177) + "..." : text)}</p>
                    ${button("jobs", "View and apply")}`, job.business_id, job.id);
            });
        }
    };

    window.patriodxHubSources = sources;

    // Tapping a picture or a job opens that exact item.
    document.addEventListener("click", event => {
        const box = event.target.closest(".px-hub-card");
        if (!box || event.target.closest("button, a, [data-px-profile], [data-profile-user-id]")) return;
        const { pxKind: kind, pxRef: ref } = box.dataset;
        if (kind === "jobs") return window.patriodxJobs?.view(ref);
        if (event.target.tagName !== "IMG" || event.target.closest(".px-creator-avatar")) return;
        if (kind === "exclusive") window.patriodxPlus?.openPost(ref);
        else window.patriodxOpenProduct?.(ref);
    });

    /* ---------- the five tabs ---------- */
    let current = "latest";
    let extras = [];
    let generation = 0;

    function markTab() {
        document.querySelectorAll("#social .social-feed-control").forEach(b => {
            const key = b.dataset.pxTab || (b.id === "socialFeedFollowingButton" ? "following" : "latest");
            b.classList.toggle("active", key === current);
        });
    }

    function showMainFeed(show) {
        $("socialFeed").style.display = show ? "" : "none";
        $("pxCategoryFeed").hidden = show;
        $("pxCategoryFeed").style.display = show ? "none" : "";
    }

    async function showCategory(kind) {
        // Anyone may browse, buy and apply. Publishing is what needs a membership.
        const run = ++generation;
        current = kind;
        markTab();
        showMainFeed(false);
        const box = $("pxCategoryFeed");
        box.innerHTML = '<p class="px-hub-muted">Loading...</p>';
        guidance(kind, box);
        try {
            const items = await sources[kind]();
            if (run !== generation) return;
            box.innerHTML = items.length ? items.map(i => i.html).join("") : '<p class="px-hub-muted">Nothing here yet.</p>';
        } catch (error) {
            console.error("Feed category failed:", error);
            if (run === generation) box.innerHTML = '<p class="px-hub-muted">Could not load this section.</p>';
        }
    }

    /* ---------- what a member can publish ---------- */
    const rights = async () => {
        const level = await tier(), owner = !!currentProfile?.is_owner;
        return { exclusive: owner || level !== "none", business: owner || level === "business" };
    };
    const GUIDE = {
        exclusive: ["exclusive", "Want to earn from your content? Upgrade to an eligible PATRIODX membership to publish Exclusive content and earn from subscribers."],
        marketplace: ["business", "Want to advertise and sell your products on PATRIODX? Get an eligible Business membership to access Seller Hub and publish your products."],
        jobs: ["business", "Want to hire people and publish job opportunities? Get an eligible Business membership to access job publishing."]
    };
    const dismissed = kind => { try { return localStorage.getItem(`pxGuide:${currentUser?.id}:${kind}`) === "1"; } catch { return false; } };
    async function guidance(kind, box) {
        document.getElementById("pxGuide")?.remove();
        if (!GUIDE[kind] || dismissed(kind)) return;
        const [need, text] = GUIDE[kind];
        if ((await rights())[need] || current !== kind) return;
        document.getElementById("pxGuide")?.remove();
        const note = document.createElement("div");
        note.id = "pxGuide";
        note.innerHTML = `<p>${esc(text)}</p><button type="button" data-up>Upgrade</button><button type="button" data-close aria-label="Dismiss">Not now</button>`;
        note.querySelector("[data-up]").onclick = () => navigatePATRIODX("premium");
        note.querySelector("[data-close]").onclick = () => {
            note.remove();
            try { localStorage.setItem(`pxGuide:${currentUser?.id}:${kind}`, "1"); } catch { /* private mode */ }
        };
        box.before(note);
    }

    // Latest: regular posts keep their own paging; other items are placed between them.
    function weave() {
        const feed = $("socialFeed");
        if (!["latest", "following"].includes(current) || !extras.length) return;
        if (feed.querySelector(":scope > .px-hub-card")) return;
        const posts = [...feed.children].filter(el => el.matches(".social-post-card"));
        if (!posts.length) return;
        // Following only mixes in items from people you follow.
        extras.filter(item => current === "latest" || followed.has(item.owner)).forEach((item, i) => {
            const after = posts[i * 3 + 1];
            if (after) after.insertAdjacentHTML("afterend", item.html);
            else feed.insertAdjacentHTML("beforeend", item.html);
        });
    }

    let followed = new Set();
    async function loadExtras() {
        const follows = await supabaseClient.from("profile_follows").select("following_id").eq("follower_id", currentUser?.id);
        followed = new Set((follows.data || []).map(f => f.following_id));
        const results = await Promise.allSettled(Object.values(sources).map(load => load()));
        extras = results.flatMap(r => r.status === "fulfilled" ? r.value : [])
            .sort((a, b) => b.date - a.date).slice(0, 12);
        $("socialFeed").querySelectorAll(":scope > .px-hub-card").forEach(el => el.remove());
        weave();
    }

    function setupTabs() {
        const controls = document.querySelector("#social .social-feed-controls");
        const feed = $("socialFeed");
        if (!controls || !feed) return;

        [["exclusive", "gem", "Exclusive"], ["marketplace", "shopping-bag", "Marketplace"], ["jobs", "briefcase", "Jobs"]]
            .forEach(([key, icon, label]) => {
                const b = document.createElement("button");
                b.type = "button";
                b.className = "social-feed-control";
                b.dataset.pxTab = key;
                b.innerHTML = `<i data-lucide="${icon}"></i> ${label}`;
                b.addEventListener("click", () => showCategory(key));
                controls.appendChild(b);
            });

        const box = document.createElement("div");
        box.id = "pxCategoryFeed";
        box.hidden = true;
        box.style.display = "none";
        feed.parentNode.insertBefore(box, feed.nextSibling);

        ["Latest", "Following"].forEach(name => {
            $(`socialFeed${name}Button`)?.addEventListener("click", () => {
                generation++;
                current = name.toLowerCase();
                markTab();
                document.getElementById("pxGuide")?.remove();
                showMainFeed(true);
                loadExtras();
            });
        });

        new MutationObserver(weave).observe(feed, { childList: true });
        if (window.lucide) window.lucide.createIcons();

        let tries = 0;
        const timer = setInterval(() => {
            if (currentUser) { clearInterval(timer); loadExtras(); }
            else if (++tries > 30) clearInterval(timer);
        }, 500);
    }

    const openers = {
        exclusive: () => window.patriodxOpenExclusive("discover"),
        marketplace: () => navigatePATRIODX("marketplace"),
        jobs: () => navigatePATRIODX("jobs")
    };
    document.addEventListener("click", event => {
        const open = event.target.closest("[data-px-open]");
        if (!open) return;
        const kind = open.dataset.pxOpen;
        const ref = open.closest(".px-hub-card")?.dataset.pxRef;
        if (ref && kind === "marketplace") return window.patriodxOpenProduct?.(ref);
        if (ref && kind === "jobs") return window.patriodxJobs?.view(ref);
        openers[kind]();
    });

    /* ---------- bottom sheet (phone Back closes it) ---------- */
    function sheet(title, note, options, selected) {
        return new Promise(resolve => {
            const wrap = document.createElement("div");
            wrap.className = "px-sheet";
            wrap.innerHTML = `<div role="dialog" aria-modal="true"><h3>${esc(title)}</h3>${note ? `<p>${esc(note)}</p>` : ""}
                ${options.map(([value, label]) => `<button type="button" data-value="${value}" class="${value === selected ? "is-on" : ""}">
                    <span>${esc(label)}</span><span>${value === selected ? "✓" : ""}</span></button>`).join("")}
                <button type="button" data-value=""><span>Cancel</span></button></div>`;
            document.body.appendChild(wrap);
            history.pushState({ ...(history.state || {}), pxSheet: true }, "");

            let chosen = null;
            const closed = () => {
                window.removeEventListener("popstate", closed);
                wrap.remove();
                resolve(chosen);
            };
            window.addEventListener("popstate", closed);
            wrap.addEventListener("click", event => {
                const b = event.target.closest("button[data-value]");
                if (!b && event.target !== wrap) return;
                chosen = b?.dataset.value || null;
                history.back();
            });
        });
    }

    /* ---------- the + button ---------- */
    function setupFab() {
        const fab = document.createElement("button");
        fab.type = "button";
        fab.id = "pxFab";
        fab.textContent = "+";
        fab.setAttribute("aria-label", "Create");
        fab.hidden = true;
        document.body.appendChild(fab);

        const update = () => {
            const social = $("social");
            fab.hidden = !currentUser || !social || getComputedStyle(social).display === "none";
        };
        setInterval(update, 400);

        fab.addEventListener("click", async () => {
            const can = await rights();
            const choice = await sheet("Create", "", [
                ["post", "Post, photo or video"], ["followers", "Post for your followers feed"], ["story", "Story"],
                ...(can.exclusive ? [["paidstory", "Paid story"], ["exclusive", "Exclusive post"]] : []),
                ...(can.business ? [["marketplace", "Marketplace listing"], ["jobs", "Job vacancy"]] : [])
            ]);
            if (!choice) return;
            // wait for the sheet's history step to finish before changing page
            setTimeout(() => {
                if (choice === "post" || choice === "followers") return navigatePATRIODX("createPost");
                if (choice === "story") return document.getElementById("yourStoryButton")?.click();
                if (choice === "paidstory") return window.patriodxSellStory?.();
                if (choice === "exclusive") window.patriodxOpenExclusive("posts");
                if (choice === "jobs") navigatePATRIODX("premium-jobs");
                if (choice === "marketplace") { navigatePATRIODX("products"); openProductModal(); }
            }, 50);
        });
    }

    /* ---------- privacy choices (replaces the type-a-word box) ---------- */
    const PRIVACY = {
        accountPrivacyButton: ["account_privacy", "Account Privacy", [["public", "Public"], ["followers", "Followers"], ["private", "Private"]]],
        messagePrivacyButton: ["message_privacy", "Who can message you", [["everyone", "Everyone"], ["followers", "Followers"], ["nobody", "Nobody"]]],
        mentionPrivacyButton: ["mention_privacy", "Who can mention you", [["everyone", "Everyone"], ["followers", "Followers"], ["nobody", "Nobody"]]]
    };

    // Capture phase: runs before the old handler on the same button and stops it.
    document.addEventListener("click", async event => {
        const tile = event.target.closest("#accountPrivacyButton, #messagePrivacyButton, #mentionPrivacyButton");
        if (!tile || !currentUser) return;
        event.stopPropagation();
        event.preventDefault();

        const [column, title, options] = PRIVACY[tile.id];
        const { data, error } = await supabaseClient.from("user_settings")
            .select(column).eq("user_id", currentUser.id).maybeSingle();
        if (error) return showPATRIODXToast("Could not load your settings.", "error");

        const value = await sheet(title, column === "account_privacy"
            ? "Public: anyone can see your posts. Followers: only followers, and anyone can follow. Private: only followers you approve."
            : "", options, data?.[column]);
        if (!value) return;
        const saved = await supabaseClient.from("user_settings").upsert(
            { user_id: currentUser.id, [column]: value, updated_at: new Date().toISOString() },
            { onConflict: "user_id" });
        showPATRIODXToast(saved.error ? "Could not save this setting." : "Setting saved.", saved.error ? "error" : "success");
    }, true);

    /* ---------- Settings: Back returns to the same scroll position ---------- */
    const positions = {};
    let view = "home";
    let returning = false;

    const baseRender = renderPATRIODXSettingsView;
    renderPATRIODXSettingsView = function (next = "home") {
        baseRender.apply(this, arguments);
        view = next;
        if (returning) {
            const y = positions[next] || 0;
            requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
        }
    };
    ["openPATRIODXSettingsPage", "openPATRIODXSettingsDetail"].forEach(name => {
        const base = window[name];
        window[name] = function () {
            positions[view] = window.scrollY;
            returning = false;
            return base.apply(this, arguments);
        };
    });
    window.addEventListener("popstate", () => {
        if (document.querySelector(".px-sheet")) return; // closing a sheet, not leaving a screen
        returning = true;
        setTimeout(() => { returning = false; }, 300);
    }, true);

    /* ---------- jobs: the publisher chooses the location ---------- */
    const CODES = ("AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ " +
        "EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY " +
        "MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PR PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ " +
        "TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW").split(" ");

    function upgradeLocation() {
        const input = $("pxJobLocation");
        if (!input || input.type === "hidden") return;
        const names = new Intl.DisplayNames(["en"], { type: "region" });
        const countries = CODES.map(c => names.of(c)).sort((a, b) => a.localeCompare(b));

        const block = document.createElement("div");
        block.innerHTML = `
            <label class="px-field">Location type<select data-loc="type">
                <option value="">Choose one</option><option value="remote">Remote</option>
                <option value="state">State or province</option><option value="country">Country</option></select></label>
            <label class="px-field" data-loc-state hidden>State or province<input data-loc="state" maxlength="60" autocomplete="off"></label>
            <label class="px-field" data-loc-country hidden>Country<select data-loc="country">
                <option value="">Choose a country</option>${countries.map(c => `<option>${esc(c)}</option>`).join("")}</select></label>
            <input type="hidden" id="pxJobLocation">`;
        input.closest("label").replaceWith(block);

        const get = key => block.querySelector(`[data-loc="${key}"]`);
        const sync = () => {
            const type = get("type").value;
            const state = get("state").value.trim();
            const country = get("country").value;
            const stateRow = block.querySelector("[data-loc-state]");
            const countryRow = block.querySelector("[data-loc-country]");
            stateRow.style.display = type === "state" ? "" : "none";
            countryRow.style.display = type === "state" || type === "country" ? "" : "none";
            stateRow.hidden = type !== "state";
            countryRow.hidden = !(type === "state" || type === "country");
            block.querySelector("#pxJobLocation").value =
                type === "remote" ? "Remote"
                : type === "country" ? country
                : type === "state" && state && country ? `${state}, ${country}` : "";
        };
        block.addEventListener("input", sync);
        block.addEventListener("change", sync);
        sync();
    }

    document.addEventListener("click", event => {
        const publish = event.target.closest("#pxJobSave");
        if (publish && $("pxJobLocation")?.type === "hidden" && !$("pxJobLocation").value) {
            event.stopPropagation();
            showPATRIODXToast("Choose the job location.", "warning");
        }
    }, true);

    // Selling needs an approved ID (the database enforces it; this explains why).
    document.addEventListener("change", async event => {
        const box = event.target;
        if (box.id !== "productPublish" || !box.checked || !currentUser) return;
        const { data, error } = await supabaseClient.from("profiles")
            .select("id_verified, is_owner").eq("id", currentUser.id).maybeSingle();
        if (error || data?.id_verified || data?.is_owner) return;
        box.checked = false;
        showPATRIODXToast("Verify your ID in Premium settings to publish. You can still save this as a draft.", "warning");
    });

    /* ---------- follow requests for private accounts ---------- */
    async function showFollowRequests() {
        const host = $("notificationsList");
        if (!host || !currentUser) return;
        const { data, error } = await supabaseClient.from("follow_requests")
            .select("requester_id, created_at").eq("target_id", currentUser.id)
            .order("created_at", { ascending: false });
        const people = error ? new Map() : await profilesFor((data || []).map(r => r.requester_id));
        $("pxFollowRequests")?.remove();
        if (error || !data.length) return;

        const box = document.createElement("div");
        box.id = "pxFollowRequests";
        box.className = "px-hub-card";
        box.innerHTML = `<h4>Follow requests (${data.length})</h4>` + data.map(r => `
            <div class="px-request" data-requester="${esc(r.requester_id)}">
                <span>${window.patriodxCreatorHTML(people.get(r.requester_id))}</span>
                <button type="button" class="px-hub-btn" data-accept="true">Approve</button>
                <button type="button" class="px-hub-btn is-quiet" data-accept="false">Decline</button>
            </div>`).join("");
        box.addEventListener("click", async event => {
            const choice = event.target.closest("[data-accept]");
            if (!choice) return;
            const row = choice.closest("[data-requester]");
            row.hidden = true; // respond at once, restore if refused
            const result = await supabaseClient.rpc("px_respond_follow_request",
                { p_requester: row.dataset.requester, p_accept: choice.dataset.accept === "true" });
            if (result.error) {
                row.hidden = false;
                showPATRIODXToast("Could not answer this request.", "error");
            } else showFollowRequests();
        });
        host.before(box);
    }

    function setupFollowRequests() {
        const section = $("notifications");
        if (!section) return;
        let wasShown = false;
        const check = () => {
            const shown = section.offsetParent !== null;
            if (shown && !wasShown) showFollowRequests();
            wasShown = shown;
        };
        new MutationObserver(check).observe(section, { attributes: true, attributeFilter: ["class", "style"] });
        check();
    }

    /* ---------- ID upload: camera for the selfie, previews ---------- */
    document.addEventListener("click", event => {
        const input = event.target.closest?.("#pxSelfieFile");
        if (input) input.setAttribute("capture", "user"); // phones open the front camera
    }, true);
    document.addEventListener("change", event => {
        const input = event.target;
        if (input.id !== "pxIdFile" && input.id !== "pxSelfieFile") return;
        const row = input.closest("label");
        row.querySelector(".px-id-preview")?.remove();
        const file = input.files?.[0];
        if (!file || !file.type.startsWith("image/")) return;
        const img = document.createElement("img");
        img.className = "px-id-preview";
        img.alt = input.id === "pxIdFile" ? "Your ID photo" : "Your selfie";
        img.src = URL.createObjectURL(file);
        img.onload = () => URL.revokeObjectURL(img.src);
        row.appendChild(img);
    });

    function start() {
        setupTabs();
        setupFollowRequests();
        setupFab();
        const jobs = $("premiumJobsRoot");
        if (jobs) new MutationObserver(upgradeLocation).observe(jobs, { childList: true, subtree: true });
    }

    if (document.readyState === "complete") start();
    else window.addEventListener("DOMContentLoaded", start, { once: true });
})();
