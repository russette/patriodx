const profileViewerCommentsCache = new Map();
const PAYSTACK_PUBLIC_KEY =
    "pk_live_e1462983063e834b226acdca9492e980762a6ddd";
const SUPABASE_URL = "https://saerujjsfzyxkyacbvgr.supabase.co";
const SUPABASE_KEY = "sb_publishable_l50YIYtYLXkjWE1iQSTyoA_GkrIKWn7";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

let products = [];
let customers = [];
let sales = [];
let invoices = [];

let currentUser = null;
let currentBusiness = null;
let currentPlan = "free";
let currentProfile = null;
let editingProductId = null;
/* =========================================================
   PATRIODX — UNIVERSAL POST VIEW TRACKER
   Counts a unique view after 50% visibility for 1 second.
========================================================= */

(function setupPATRIODXPostViewTracking() {

    if (!("IntersectionObserver" in window)) return;

    const observedPosts = new WeakSet();
    const pendingViews = new Map();

    function getPostId(element) {
        return (
            element.dataset.postViewId ||
            element.dataset.postId ||
            element.dataset.discoveryPost ||
            element.id?.match(/^(?:social|home)-post-(.+)$/)?.[1] ||
            null
        );
    }

    function recordVisiblePost(postId) {
        if (!postId || !currentUser?.id) return;

        supabaseClient
            .rpc("record_post_view", {
                p_post_id: postId
            })
            .then(({ error }) => {
                if (error) {
                    console.error(
                        "PATRIODX: Automatic post view failed:",
                        error
                    );
                }
            })
            .catch(error => {
                console.error(
                    "PATRIODX: Post view tracking error:",
                    error
                );
            });
    }

    const observer = new IntersectionObserver(entries => {

        entries.forEach(entry => {
            const element = entry.target;
            const postId = getPostId(element);

            if (!postId) return;

            if (
                entry.isIntersecting &&
                entry.intersectionRatio >= 0.5
            ) {
                if (pendingViews.has(element)) return;

                const timer = setTimeout(() => {
                    pendingViews.delete(element);

                    if (
                        element.isConnected &&
                        currentUser?.id
                    ) {
                        recordVisiblePost(postId);
                    }
                }, 1000);

                pendingViews.set(element, timer);

            } else {
                const timer = pendingViews.get(element);

                if (timer) {
                    clearTimeout(timer);
                    pendingViews.delete(element);
                }
            }
        });

    }, {
        threshold: [0, 0.5]
    });

    function observePostElements(root = document) {

        const selector = [
            ".social-post-card",
            ".patriodx-discovery-post[data-discovery-post]"
        ].join(",");

        if (root.matches?.(selector)) {
            register(root);
        }

        root.querySelectorAll?.(selector).forEach(register);
    }

    function register(element) {
        if (observedPosts.has(element)) return;
        if (!getPostId(element)) return;

        observedPosts.add(element);
        observer.observe(element);
    }

    function startTracking() {
        observePostElements();

        const mutations = new MutationObserver(records => {
            records.forEach(record => {
                record.addedNodes.forEach(node => {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        observePostElements(node);
                    }
                });
            });
        });

        mutations.observe(document.body, {
            childList: true,
            subtree: true
        });

        window.patriodxPostViewObserver = observer;
    }

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            startTracking,
            { once: true }
        );
    } else {
        startTracking();
    }

})();
let socialFeedMode = "latest";

// =========================================================
// PLAN LIMITS
// =========================================================
const PLAN_LIMITS = {
    free: {
        products: 20,
        customers: 20,
        salesPerMonth: 30,
        invoicesPerMonth: 5
    },

    pro: {
        products: 100,
        customers: 250,
        salesPerMonth: 500,
        invoicesPerMonth: 100
    },

    business: {
        products: Infinity,
        customers: Infinity,
        salesPerMonth: Infinity,
        invoicesPerMonth: Infinity
    }
};

// =========================================================
// BASIC HELPERS
// =========================================================

function money(value) {
    return `$${Number(value || 0).toFixed(2)}`;
}

function safe(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
function renderClickableMentions(content) {
    return safe(content)
        .replace(
            /(^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{1,50})(?![\p{L}\p{N}_])/gu,
            function (match, prefix, hashtag) {
                return prefix +
                    `<a href="#"
                        class="patriodx-hashtag-link"
                        data-hashtag="${hashtag}"
                        style="color:var(--primary-color, #6366f1);
                               font-weight:600;
                               text-decoration:none;">
                        #${hashtag}</a>`;
            }
        )
        .replace(
            /(^|[\s(])@([A-Za-z0-9_.-]{2,30})\b/g,
            function (match, prefix, username) {
                return prefix +
                    `<a href="#" class="patriodx-mention-link"
                        data-mention-username="${username}"
                        style="color:var(--primary-color, #6366f1);
                               font-weight:600;
                               text-decoration:none;">
                        @${username}</a>`;
            }
        );
}
document.addEventListener("click", async function (event) {
    const mention = event.target.closest(".patriodx-mention-link");

    if (!mention) {
        return;
    }

    event.preventDefault();
    event.stopPropagation();

    const username = mention.dataset.mentionUsername;

    if (!username) {
        return;
    }

    try {
        const { data: profile, error } = await supabaseClient
            .from("profiles")
            .select("id")
            .ilike("username", username)
            .maybeSingle();

        if (error) {
            throw error;
        }

        if (!profile) {
            showPATRIODXToast(
                "This user could not be found.",
                "info"
            );
            return;
        }

       const viewer = document.getElementById("profilePostViewer");

if (
    viewer &&
    viewer.getAttribute("aria-hidden") !== "true" &&
    window.currentProfileViewerPostData
) {
    window.patriodxAuthorProfileReturnPostData =
        window.currentProfileViewerPostData;

    closeProfilePostViewer();
}

await loadPublicProfile(profile.id);
        const profileCard =
            document.getElementById("publicProfileCard");

        if (profileCard) {
            profileCard.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        }
    } catch (error) {
        console.error("Could not open tagged profile:", error);

        showPATRIODXToast(
            "Could not open this profile. Please try again.",
            "error"
        );
    }
});
// =========================================================
// PATRIODX — GLOBAL HASHTAG CLICK HANDLER
// =========================================================

window.addEventListener("click", function(event) {
    const hashtag = event.composedPath().find(element =>
        element instanceof Element &&
        element.matches(".patriodx-hashtag-link")
    );

    if (!hashtag) return;

    event.preventDefault();
    event.stopPropagation();

    const tag = hashtag.getAttribute("data-hashtag");

    if (tag && typeof openPATRIODXHashtagSearch === "function") {
        openPATRIODXHashtagSearch(tag);
    }

}, true);
function todayString() {
    return new Date().toISOString().split("T")[0];
}

function createReference() {
    return "INV-" + Date.now();
}

function formatDate(date) {
    if (!date) return "—";

    const d = new Date(date);

    if (Number.isNaN(d.getTime())) return "—";

    return d.toLocaleDateString();
}
function formatMessageTime(date) {
    return formatRelativeTime(date);
}
function formatRelativeTime(date) {
    if (!date) return "";

    const timestamp = new Date(date).getTime();

    if (Number.isNaN(timestamp)) return "";

    const seconds = Math.max(
        0,
        Math.floor((Date.now() - timestamp) / 1000)
    );

    if (seconds < 60) return "Just now";

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;

    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks}w ago`;

    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;

    const years = Math.floor(days / 365);
    return `${years}y ago`;
}
// =========================================================
// PLAN CHECKING
// =========================================================

function loadPlan() {

    if (!currentBusiness) {
        currentPlan = "free";
        return;
    }

    currentPlan =
        String(currentBusiness.plan || "free").toLowerCase();

    if (!PLAN_LIMITS[currentPlan]) {
        currentPlan = "free";
    }

    console.log("PATRIODX plan:", currentPlan);
}

function getSalesThisMonth() {

    const now = new Date();

    return sales.filter(sale => {

        if (!sale.created_at) return false;

        const date = new Date(sale.created_at);

        return (
            date.getFullYear() === now.getFullYear() &&
            date.getMonth() === now.getMonth()
        );

    }).length;
}

function getInvoicesThisMonth() {

    const now = new Date();

    return invoices.filter(invoice => {

        if (!invoice.created_at) return false;

        const date = new Date(invoice.created_at);

        return (
            date.getFullYear() === now.getFullYear() &&
            date.getMonth() === now.getMonth()
        );

    }).length;
}
function canCreate(type) {
    const limits = PLAN_LIMITS[currentPlan] || PLAN_LIMITS.free;

    const checks = {
        product: {
            count: products.length,
            limit: limits.products,
            label: "products"
        },
        customer: {
            count: customers.length,
            limit: limits.customers,
            label: "customers"
        },
        sale: {
            count: getSalesThisMonth(),
            limit: limits.salesPerMonth,
            label: "sales this month"
        },
        invoice: {
            count: getInvoicesThisMonth(),
            limit: limits.invoicesPerMonth,
            label: "invoices this month"
        }
    };

    const check = checks[type];

    if (!check) return true;

    if (check.count >= check.limit) {
        showPATRIODXToast(
            `${currentPlan.toUpperCase()} plan limit reached: ${check.limit} ${check.label}. Upgrade your plan to get more capacity.`,
            "warning"
        );

        return false;
    }

    return true;
}
// =========================================================
// AUTH / SUPABASE
// =========================================================

async function loadUser() {

    try {

        const {
            data: { session },
            error
        } = await supabaseClient.auth.getSession();

       if (error) {
    console.error("Session loading error:", error);

    showPATRIODXToast(
        "Unable to connect to PATRIODX.",
        "error"
    );

    return false;
}
        if (!session || !session.user) {
            console.log("No active PATRIODX session.");
            window.location.href = "auth.html";
            return false;
        }

        currentUser = session.user;

        console.log(
            "PATRIODX session restored:",
            currentUser.email
        );

        const userEmail =
            document.getElementById("userEmail");

        if (userEmail) {
            userEmail.textContent =
                currentUser.email || "Account";
        }

       const { data: businesses, error: businessError } =
    await supabaseClient
        .from("businesses")
        .select("*")
        .eq("owner_id", currentUser.id);

const business = businesses?.[0] || null;
        if (businessError) {
            console.error(
                "Business loading error:",
                businessError
            );

           showPATRIODXToast(
    "Your PATRIODX business account could not be loaded.",
    "error"
);
            return false;
        }

            // Social accounts can use PATRIODX without creating
        // a business account first.
        currentBusiness = business;

        if (!currentBusiness) {
            console.log(
                "PATRIODX social account loaded without a business."
            );
        }

loadPlan();

// Update Business & Subscription settings
const accountBusinessName =
    document.getElementById("accountBusinessName");

const accountPlan =
    document.getElementById("accountPlan");

if (accountBusinessName) {
    accountBusinessName.textContent =
        currentBusiness.name || "—";
}

if (accountPlan) {
    accountPlan.textContent =
        currentPlan.toUpperCase();
}
        return true;

    } catch (error) {

        console.error(
            "Unexpected PATRIODX session error:",
            error
        );

       showPATRIODXToast(
    "Unable to restore your PATRIODX account.",
    "error"
);

        return false;
    }
}


// =========================================================
// LOAD DATA
// =========================================================

async function loadData() {

    if (!currentBusiness) return;

    const businessId =
        currentBusiness.id;

    const [
        productsResult,
        customersResult,
        salesResult,
        invoicesResult
    ] = await Promise.all([

        supabaseClient
            .from("products")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", {
                ascending: false
            }),

        supabaseClient
            .from("customers")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", {
                ascending: false
            }),

        supabaseClient
            .from("sales")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", {
                ascending: false
            }),

        supabaseClient
            .from("invoices")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", {
                ascending: false
            })
    ]);

    if (productsResult.error) {
        console.error(productsResult.error);
    }

    if (customersResult.error) {
        console.error(customersResult.error);
    }

    if (salesResult.error) {
        console.error(salesResult.error);
    }

    if (invoicesResult.error) {
        console.error(invoicesResult.error);
    }

    products =
        productsResult.data || [];

    customers =
        customersResult.data || [];

    sales =
        salesResult.data || [];

    invoices =
        invoicesResult.data || [];
        updatePlanUsage();
}

function updatePlanUsage() {
    const limits = PLAN_LIMITS[currentPlan] || PLAN_LIMITS.free;

    const usage = {
        accountProductsUsage: [products.length, limits.products],
        accountCustomersUsage: [customers.length, limits.customers],
        accountSalesUsage: [getSalesThisMonth(), limits.salesPerMonth],
        accountInvoicesUsage: [getInvoicesThisMonth(), limits.invoicesPerMonth]
    };

    Object.entries(usage).forEach(([id, values]) => {
        const element = document.getElementById(id);
        if (!element) return;

        const [used, limit] = values;
        element.textContent =
            `${used.toLocaleString()} / ${
                limit === Infinity ? "Unlimited" : limit.toLocaleString()
            }`;
    });
}
/* =========================================================
   PATRIODX NAVIGATION COMPATIBILITY
   All navigation goes through the app router.
========================================================= */
function setupNavigation() {

    /*
       The main PATRIODX router handles navigation.
       This function intentionally does not add
       another click listener.
    */

    return;
}
// =========================================================
// PATRIODX — HEADER SEARCH
// =========================================================

function setupHeaderSearch() {
    const searchButton = document.getElementById("headerSearchButton");
    const searchPanel = document.getElementById("globalSearchPanel");
    const searchInput = document.getElementById("globalSearchInput");
    const closeButton = document.getElementById("closeGlobalSearch");

    if (!searchButton || !searchPanel || !searchInput || !closeButton) return;
// Keep the existing Search panel outside the transformed header.
// This allows position:fixed to cover the actual phone screen.
if (searchPanel.parentElement !== document.body) {
    document.body.appendChild(searchPanel);
}
    searchButton.addEventListener("click", async function() {

        const pendingQuery = window.patriodxPendingSearchQuery || "";

        window.patriodxPendingSearchQuery = null;

        lockPATRIODXSearchBackground();

        searchPanel.style.display = "block";
        searchInput.value = pendingQuery;

        const discovery = document.getElementById("patriodxSearchDiscovery");
        const results = document.getElementById("globalSearchResults");

        if (results) {
            results.innerHTML = "";
            results.style.display = "none";
        }

        if (discovery) {
            discovery.style.display = "block";
        }

        if (typeof renderPATRIODXSearchDiscovery === "function") {
            await renderPATRIODXSearchDiscovery();
        }

        // Run the existing search after Discover finishes rendering.
        if (pendingQuery && searchPanel.style.display !== "none") {
            searchInput.dispatchEvent(
                new Event("input", { bubbles: true })
            );

            searchInput.focus({ preventScroll: true });
        }

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    });

    closeButton.addEventListener("click", function(event) {
        event.preventDefault();
        event.stopPropagation();

        searchPanel.style.display = "none";
        searchInput.value = "";

        const results = document.getElementById("globalSearchResults");
        const discovery = document.getElementById("patriodxSearchDiscovery");

        if (results) {
            results.style.display = "none";
            results.innerHTML = "";
        }

        if (discovery) {
            discovery.style.display = "none";
        }

        window.patriodxSearchReturnState = null;

        unlockPATRIODXSearchBackground();
    });
}

setupHeaderSearch();
// =========================================================
// PATRIODX — PRESERVE BACKGROUND SCROLL POSITION
// =========================================================

function lockPATRIODXSearchBackground() {

    const body = document.body;

    if (!body) return;

    if (body.dataset.searchScrollLocked === "true") return;

    const scrollY = window.scrollY || window.pageYOffset || 0;

    window.patriodxSearchBackgroundScrollY = scrollY;

    window.patriodxSearchBodyStyles = {
        position: body.style.position,
        top: body.style.top,
        left: body.style.left,
        right: body.style.right,
        width: body.style.width
    };

    body.dataset.searchScrollLocked = "true";

    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";

    document.documentElement.classList.add("patriodx-search-open");
    body.classList.add("patriodx-search-open");
}

function unlockPATRIODXSearchBackground() {

    const body = document.body;

    if (!body) return;

    const scrollY = window.patriodxSearchBackgroundScrollY || 0;
    const previousStyles = window.patriodxSearchBodyStyles;

    document.documentElement.classList.remove("patriodx-search-open");
    body.classList.remove("patriodx-search-open");

    if (previousStyles) {
        body.style.position = previousStyles.position;
        body.style.top = previousStyles.top;
        body.style.left = previousStyles.left;
        body.style.right = previousStyles.right;
        body.style.width = previousStyles.width;
    }

    delete body.dataset.searchScrollLocked;

    window.patriodxSearchBodyStyles = null;

    window.scrollTo({
        top: scrollY,
        left: 0,
        behavior: "instant"
    });
}

// ================================================
// PATRIODX — SEARCH STATE PRESERVATION
// ================================================

function capturePATRIODXSearchState() {
    const panel = document.getElementById("globalSearchPanel");
    const results = document.getElementById("globalSearchResults");
    const discovery = document.getElementById("patriodxSearchDiscovery");
    const carousel = document.getElementById("patriodxDiscoveryPosts");
    const input = document.getElementById("globalSearchInput");

    if (!panel) return;

    window.patriodxSearchReturnState = {
        scrollY: window.patriodxSearchBackgroundScrollY || 0,
        panelScrollTop: panel.scrollTop,
        carouselScrollLeft: carousel ? carousel.scrollLeft : 0,
        inputValue: input ? input.value : "",
        resultsHTML: results ? results.innerHTML : "",
        resultsDisplay: results ? results.style.display : "none",
        discoveryDisplay: discovery ? discovery.style.display : "block"
    };
}

function restorePATRIODXSearchState() {
    const state = window.patriodxSearchReturnState;

    if (!state) return;

    const panel = document.getElementById("globalSearchPanel");
    const results = document.getElementById("globalSearchResults");
    const discovery = document.getElementById("patriodxSearchDiscovery");
    const carousel = document.getElementById("patriodxDiscoveryPosts");
    const input = document.getElementById("globalSearchInput");

    if (!panel) return;

    panel.style.display = "block";

    if (input) {
        input.value = state.inputValue;
    }

    if (results) {
        results.innerHTML = state.resultsHTML;
        results.style.display = state.resultsDisplay;
    }

    if (discovery) {
        discovery.style.display = state.discoveryDisplay;
    }

    document.documentElement.classList.add("patriodx-search-open");
    document.body.classList.add("patriodx-search-open");

    requestAnimationFrame(() => {
        panel.scrollTop = state.panelScrollTop;

        if (carousel) {
            carousel.scrollLeft = state.carouselScrollLeft;
        }

        window.scrollTo({
            top: state.scrollY,
            left: 0,
            behavior: "instant"
        });

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    });
}
// =========================================================
// PATRIODX — OPEN EXISTING SEARCH FOR A HASHTAG
// =========================================================
function openPATRIODXHashtagSearch(tag) {
    const searchButton =
        document.getElementById("headerSearchButton");

    const searchPanel =
        document.getElementById("globalSearchPanel");

    const searchInput =
        document.getElementById("globalSearchInput");

    if (!searchButton || !searchPanel || !searchInput) return;

    const cleanTag = String(tag || "")
        .replace(/^#/, "")
        .trim();

    if (!/^[\p{L}\p{N}_]{1,50}$/u.test(cleanTag)) return;

    const query = "#" + cleanTag;

    const searchIsOpen =
        window.getComputedStyle(searchPanel).display !== "none";

    if (!searchIsOpen) {
        // Let the EXISTING Search button open the full-screen Search.
        window.patriodxPendingSearchQuery = query;
        searchButton.click();
        return;
    }

    // Reuse the existing Search input if Search is already open.
    searchInput.value = query;

    searchInput.dispatchEvent(
        new Event("input", { bubbles: true })
    );

    searchInput.focus({ preventScroll: true });
}
// =========================================================
// PATRIODX - MOBILE SCROLL-AWARE HEADER
// =========================================================
function setupPATRIODXMobileHeaderScroll() {

    const header = document.querySelector(
        ".patriodx-header.patriodx-clean-header"
    );

    if (!header) return;

    const mobileQuery = window.matchMedia("(max-width: 768px)");

    let lastScrollY = window.scrollY;
    let pendingScrollY = lastScrollY;
    let ticking = false;

    function updateHeader() {

        if (!mobileQuery.matches) {
            header.classList.remove(
                "patriodx-scroll-header-hidden"
            );

            ticking = false;
            return;
        }

        const difference = pendingScrollY - lastScrollY;

        if (pendingScrollY <= 12) {

            header.classList.remove(
                "patriodx-scroll-header-hidden"
            );

        } else if (difference > 2) {

            // Scrolling down: hide the header.
            header.classList.add(
                "patriodx-scroll-header-hidden"
            );

        } else if (difference < -2) {

            // Scrolling up: reveal the header immediately.
            header.classList.remove(
                "patriodx-scroll-header-hidden"
            );
        }

        lastScrollY = pendingScrollY;
        ticking = false;
    }

    function handleScroll() {

        if (!mobileQuery.matches) return;

        // Always track the actual page scroll position.
        pendingScrollY = window.scrollY;

        if (ticking) return;

        ticking = true;

        window.requestAnimationFrame(updateHeader);
    }

   window.addEventListener(
    "scroll",
    handleScroll,
    {
        passive: true
    }
);

    window.addEventListener("resize", () => {

        if (!mobileQuery.matches) {
            header.classList.remove(
                "patriodx-scroll-header-hidden"
            );
        }

        lastScrollY = window.scrollY;
        pendingScrollY = lastScrollY;
    });

    lastScrollY = window.scrollY;
    pendingScrollY = lastScrollY;

    updateHeader();
}
/* =========================================================
   PATRIODX POST IMAGE DOUBLE-TAP TO LIKE
========================================================= */

let patriodxPendingImageTap = null;

document.addEventListener("click", function(event) {
    const image = event.target.closest(
        "img.social-post-image"
    );

    if (!image) return;

    const card = image.closest(".social-post-card");

    if (!card) return;

    const supportedSurface =
        card.closest("#profilePosts") ||
        card.closest("#publicProfilePosts") ||
        (
            typeof socialFeed !== "undefined" &&
            socialFeed?.contains(card)
        );

    if (!supportedSurface) return;

    // Prevent the first tap from immediately opening the post.
    event.preventDefault();
    event.stopImmediatePropagation();

    const now = Date.now();

    if (
        patriodxPendingImageTap &&
        patriodxPendingImageTap.image === image &&
        now - patriodxPendingImageTap.time < 350
    ) {
        clearTimeout(patriodxPendingImageTap.timer);
        patriodxPendingImageTap = null;

        const likeButton = card.querySelector(
            ".social-like-button[data-post-id]"
        );

        const postId = likeButton?.dataset.postId;

        if (!postId) return;

        // Show the Instagram-style heart animation.
        const wrapper = image.closest(".social-media-wrapper");

        if (wrapper) {
            const heart = document.createElement("div");

            heart.className = "patriodx-double-tap-heart";
            heart.textContent = "♥";
            heart.setAttribute("aria-hidden", "true");

            wrapper.appendChild(heart);

            setTimeout(() => heart.remove(), 850);
        }

        // Double-tapping an already-liked post must not unlike it.
        hasLikedSocialPost(postId)
            .then(liked => {
                if (!liked) {
                    return likeSocialPost(postId);
                }
            })
            .catch(error => {
                console.error(
                    "Double-tap like failed:",
                    error
                );
            });

        return;
    }

    // Finish a previous single tap if it was on another image.
    if (patriodxPendingImageTap) {
        clearTimeout(patriodxPendingImageTap.timer);
        patriodxPendingImageTap.card.click();
    }

    const timer = setTimeout(() => {
        if (patriodxPendingImageTap?.image !== image) return;

        patriodxPendingImageTap = null;

        if (card.isConnected) {
            card.click();
        }
    }, 350);

    patriodxPendingImageTap = {
        image,
        card,
        time: now,
        timer
    };

}, true);
setupPATRIODXMobileHeaderScroll();
// =========================================================
// DARK MODE — SYSTEM + MANUAL THEME SUPPORT
// =========================================================

function setupDarkMode() {
    const settingsToggle =
        document.getElementById("settingsDarkModeToggle");

    const savedTheme =
        localStorage.getItem("patriodxTheme");

    const systemTheme =
        window.matchMedia("(prefers-color-scheme: dark)");

    function isDarkMode() {
        return document.body.classList.contains("dark-mode");
    }

    function updateThemeUI() {

        const dark = isDarkMode();

        if (settingsToggle) {
            settingsToggle.checked = dark;
        }

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }

    function applyTheme(dark) {

        document.body.classList.toggle("dark-mode", dark);

        document.documentElement.style.colorScheme =
            dark ? "dark" : "light";

        const themeColor =
            document.querySelector('meta[name="theme-color"]');

        if (themeColor) {
            themeColor.setAttribute(
                "content",
                dark ? "#0f172a" : "#ffffff"
            );
        }

        updateThemeUI();
    }

    function setDarkMode(dark) {

        localStorage.setItem(
            "patriodxTheme",
            dark ? "dark" : "light"
        );

        applyTheme(dark);
    }

    // Respect an existing manual preference.
    // Otherwise, follow the device appearance.
    const hasManualPreference =
        savedTheme === "dark" || savedTheme === "light";

    applyTheme(
        hasManualPreference
            ? savedTheme === "dark"
            : systemTheme.matches
    );

    // Follow future iPhone system appearance changes
    // unless the user has manually selected a theme.
    function handleSystemThemeChange(event) {

        const preference =
            localStorage.getItem("patriodxTheme");

        if (preference !== "dark" && preference !== "light") {
            applyTheme(event.matches);
        }
    }

    if (typeof systemTheme.addEventListener === "function") {
        systemTheme.addEventListener(
            "change",
            handleSystemThemeChange
        );
    } else {
        systemTheme.addListener(handleSystemThemeChange);
    }

    // Settings theme toggle
    if (settingsToggle) {

        settingsToggle.addEventListener("change", function() {
            setDarkMode(this.checked);
        });
    }
}
// =========================================================
// PATRIODX — ACCESSIBILITY TEXT SIZE
// =========================================================

function setupPATRIODXTextSize() {

    const selector =
        document.getElementById("settingsTextSize");

    const allowedSizes = [
        "small",
        "default",
        "large",
        "extra-large"
    ];

    const savedSize =
        localStorage.getItem("patriodxTextSize");

    const initialSize =
        allowedSizes.includes(savedSize)
            ? savedSize
            : "default";

   function applyTextSize(size) {

    const textAdjustments = {
        "small": "85%",
        "default": "100%",
        "large": "115%",
        "extra-large": "130%"
    };

    if (!textAdjustments[size]) {
        size = "default";
    }

    const adjustment = textAdjustments[size];

    document.documentElement.dataset.textSize = size;

    // Ask mobile browsers, including iOS Safari,
    // to adjust text sizing.
    document.documentElement.style.webkitTextSizeAdjust =
        adjustment;

    document.documentElement.style.textSizeAdjust =
        adjustment;

    localStorage.setItem(
        "patriodxTextSize",
        size
    );

    if (selector) {
        selector.value = size;
    }
}
    applyTextSize(initialSize);

    if (selector) {
        selector.addEventListener("change", function() {
            applyTextSize(this.value);
        });
    }
}
function calculateProductPerformance() {
const performance = new Map();


products.forEach(product => {
    performance.set(String(product.id), {
        id: product.id,
        name: product.name || "Unnamed product",
        stock: Math.max(0, Number(product.stock) || 0),
        unitsSold: 0,
        revenue: 0,
        saleCount: 0
    });
});

sales.forEach(sale => {
    let item = null;

    if (sale.product_id != null) {
        item = performance.get(String(sale.product_id)) || null;
    }

    // Fall back to the recorded product name for older sales
    // that don't have a matching product_id.
    if (!item && sale.product_name) {
        const matchingName = String(sale.product_name)
            .trim()
            .toLowerCase();

        item = Array.from(performance.values()).find(product =>
            String(product.name).trim().toLowerCase() === matchingName
        ) || null;
    }

    // Keep sales for deleted products out of current-product
    // rankings, but include them in overall recorded totals.
    if (item) {
        item.unitsSold += Math.max(0, Number(sale.quantity) || 0);
        item.revenue += Math.max(0, Number(sale.total) || 0);
        item.saleCount += 1;
    }
});

return Array.from(performance.values());


}

function renderProductPerformance() {
const section = document.getElementById("businessProductPerformance");

if (!section) return;

const bestSellersContainer =
    document.getElementById("performanceBestSellers");

const noSalesContainer =
    document.getElementById("performanceNoSales");

const productPerformance = calculateProductPerformance();

const totalUnits = sales.reduce((sum, sale) => {
    return sum + Math.max(0, Number(sale.quantity) || 0);
}, 0);

const totalRevenue = sales.reduce((sum, sale) => {
    return sum + Math.max(0, Number(sale.total) || 0);
}, 0);

const productsSold = productPerformance.filter(product =>
    product.unitsSold > 0
).length;

const productsWithoutSales = productPerformance.filter(product =>
    product.unitsSold === 0
);

const summary = {
    performanceTotalUnits: totalUnits,
    performanceTotalRevenue: money(totalRevenue),
    performanceProductsSold: productsSold,
    performanceProductsWithoutSales: productsWithoutSales.length
};

Object.entries(summary).forEach(([id, value]) => {
    const element = document.getElementById(id);

    if (element) {
        element.textContent =
            typeof value === "number"
                ? value.toLocaleString()
                : value;
    }
});

const rankedProducts = productPerformance
    .filter(product => product.unitsSold > 0)
    .sort((a, b) =>
        b.unitsSold - a.unitsSold ||
        b.revenue - a.revenue
    )
    .slice(0, 5);

if (bestSellersContainer) {
    if (!rankedProducts.length) {
        bestSellersContainer.innerHTML = `
            <div class="business-performance-empty">
                <i data-lucide="chart-no-axes-column"></i>
                <span>No product sales have been recorded yet.</span>
            </div>
        `;
    } else {
        bestSellersContainer.innerHTML = rankedProducts.map(
            (product, index) => `
                <div class="business-performance-product-row">
                    <span class="business-performance-rank">
                        ${index + 1}
                    </span>

                    <div class="business-performance-product-info">
                        <strong>${safe(product.name)}</strong>
                        <span>${product.unitsSold.toLocaleString()} units sold</span>
                    </div>

                    <div class="business-performance-product-revenue">
                        <strong>${money(product.revenue)}</strong>
                        <span>Revenue</span>
                    </div>
                </div>
            `
        ).join("");
    }
}

if (noSalesContainer) {
    if (!productsWithoutSales.length) {
        noSalesContainer.innerHTML = `
            <div class="business-performance-empty success">
                <i data-lucide="circle-check"></i>
                <span>Every current product has at least one recorded sale.</span>
            </div>
        `;
    } else {
        noSalesContainer.innerHTML = productsWithoutSales
            .slice(0, 5)
            .map(product => `
                <div class="business-performance-no-sales-row">
                    <div class="business-performance-no-sales-icon">
                        <i data-lucide="package"></i>
                    </div>

                    <div class="business-performance-product-info">
                        <strong>${safe(product.name)}</strong>
                        <span>${product.stock.toLocaleString()} units currently in stock</span>
                    </div>

                    <span class="business-performance-no-sales-badge">
                        No sales
                    </span>
                </div>
            `).join("");

        if (productsWithoutSales.length > 5) {
            noSalesContainer.insertAdjacentHTML(
                "beforeend",
                `<p class="business-performance-more">
                    And ${(productsWithoutSales.length - 5).toLocaleString()} more products
                </p>`
            );
        }
    }
}

if (typeof lucide !== "undefined") {
    lucide.createIcons();
}


}

function renderInventorySummary() {
const totalProducts = products.length;


const totalUnits = products.reduce((total, product) => {
    return total + Math.max(0, Number(product.stock) || 0);
}, 0);

const lowStock = products.filter(product => {
    const stock = Math.max(0, Number(product.stock) || 0);
    return stock > 0 && stock <= 5;
}).length;

const outOfStock = products.filter(product => {
    return Math.max(0, Number(product.stock) || 0) === 0;
}).length;

const values = {
    inventoryTotalProducts: totalProducts,
    inventoryTotalUnits: totalUnits,
    inventoryLowStock: lowStock,
    inventoryOutOfStock: outOfStock
};

Object.entries(values).forEach(([id, value]) => {
    const element = document.getElementById(id);

    if (element) {
        element.textContent = value.toLocaleString();
    }
});


}

function setInventorySummaryFilter(filter) {
const stockFilter = document.getElementById("productStockFilter");


if (!stockFilter) return;

stockFilter.value = filter;

const productsSection = document.getElementById("products");

if (productsSection) {
    productsSection.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

renderProducts();


}
function renderInventoryAlerts() {
const list = document.getElementById("inventoryAlertList");
const count = document.getElementById("inventoryAlertCount");


if (!list || !count) return;

const alerts = products
    .map(product => ({
        ...product,
        availableStock: Math.max(0, Number(product.stock) || 0)
    }))
    .filter(product => product.availableStock <= 5)
    .sort((a, b) => a.availableStock - b.availableStock);

count.textContent = `${alerts.length} alert${alerts.length === 1 ? "" : "s"}`;

if (alerts.length === 0) {
    list.innerHTML = `
        <div class="business-inventory-alert-empty">
            <i data-lucide="check-circle"></i>
            <span>Your inventory is looking good. No restocking alerts.</span>
        </div>
    `;

    if (typeof lucide !== "undefined") lucide.createIcons();
    return;
}

list.innerHTML = alerts.map(product => {
    const outOfStock = product.availableStock === 0;

    return `
        <div class="business-inventory-alert-row">

            <div class="business-inventory-alert-symbol ${outOfStock ? "critical" : "warning"}">
                <i data-lucide="${outOfStock ? "package-x" : "alert-triangle"}"></i>
            </div>

            <div class="business-inventory-alert-details">
                <strong>${safe(product.name || "Unnamed product")}</strong>
                <span>${outOfStock ? "Out of stock — restocking needed" : `${product.availableStock} unit${product.availableStock === 1 ? "" : "s"} remaining`}</span>
            </div>

            <span class="business-inventory-alert-status ${outOfStock ? "critical" : "warning"}">
                ${outOfStock ? "Out of stock" : "Low stock"}
            </span>

            <button
                type="button"
                class="business-inventory-alert-action"
                onclick="setInventorySummaryFilter('${outOfStock ? "out-of-stock" : "low-stock"}')"
            >
                View
                <i data-lucide="arrow-up-right"></i>
            </button>

        </div>
    `;
}).join("");

if (typeof lucide !== "undefined") lucide.createIcons();

}


// =========================================================
// PRODUCT DISPLAY
// =========================================================

function renderProducts() {
    const container = document.getElementById("productsList");
if (!container) return;

renderInventorySummary();
renderInventoryAlerts();
renderProductPerformance();
    const searchInput = document.getElementById("productSearch");
    const stockFilter = document.getElementById("productStockFilter");

    const search = searchInput
        ? searchInput.value.toLowerCase().trim()
        : "";

    const selectedStatus = stockFilter
        ? stockFilter.value
        : "all";

    const filtered = products.filter(product => {
        const name = String(product.name || "").toLowerCase();
        const stock = Math.max(0, Number(product.stock) || 0);

        const matchesSearch = name.includes(search);

        let status = "in-stock";

        if (stock === 0) {
            status = "out-of-stock";
        } else if (stock <= 5) {
            status = "low-stock";
        }

        const matchesStatus =
            selectedStatus === "all" ||
            selectedStatus === status;

        return matchesSearch && matchesStatus;
    });

    if (!filtered.length) {
        const hasProducts = products.length > 0;

        container.innerHTML = `
            <div class="empty-state business-products-empty">
                <div class="empty-icon">
                    <i data-lucide="package"></i>
                </div>

                <h3>${
                    hasProducts
                        ? "No matching products"
                        : "Your inventory is empty"
                }</h3>

                <p>${
                    hasProducts
                        ? "Try another search or choose a different stock filter."
                        : "Add your first product to start managing your inventory."
                }</p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }

    container.innerHTML = filtered.map(product => {
        const stock = Math.max(0, Number(product.stock) || 0);
        const price = Math.max(0, Number(product.price) || 0);
        const inventoryValue = stock * price;

        let stockStatus = "In stock";
        let stockClass = "in-stock";
        let stockIcon = "check-circle";

        if (stock === 0) {
            stockStatus = "Out of stock";
            stockClass = "out-of-stock";
            stockIcon = "x-circle";
        } else if (stock <= 5) {
            stockStatus = "Low stock";
            stockClass = "low-stock";
            stockIcon = "alert-triangle";
        }

        return `
            <article class="item-card business-product-card">

                <div class="business-product-top">
                    <div class="business-product-icon">
                        <i data-lucide="package"></i>
                    </div>

                    <span class="business-product-status ${stockClass}">
                        <i data-lucide="${stockIcon}"></i>
                        ${stockStatus}
                    </span>
                </div>

                <div class="business-product-information">
                    <h3>${safe(product.name)}</h3>

                    <p class="business-product-label">
                        Selling price
                    </p>

                    <div class="business-product-price">
                        ${money(price)}
                    </div>
                </div>

                <div class="business-product-metrics">
                    <div class="business-product-metric">
                        <span>Quantity available</span>
                        <strong>${stock.toLocaleString()}</strong>
                    </div>

                    <div class="business-product-metric">
                        <span>Stock value</span>
                        <strong>${money(inventoryValue)}</strong>
                    </div>
                </div>

                <div class="card-actions business-product-actions">
                    <button
                        type="button"
                        onclick="openProductModal('${product.id}')"
                    >
                        <i data-lucide="pencil"></i>
                        Edit product
                    </button>

                    <button
                        type="button"
                        class="danger-btn"
                        onclick="deleteProduct('${product.id}')"
                    >
                        <i data-lucide="trash-2"></i>
                        Delete
                    </button>
                </div>

            </article>
        `;
    }).join("");

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
function showPATRIODXConfirm(title, message, confirmText = "Delete") {
    return new Promise((resolve) => {
        const overlay = document.createElement("div");

        overlay.className = "patriodx-confirm-overlay";

        overlay.innerHTML = `
            <div
                class="patriodx-confirm-modal"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="patriodxConfirmTitle"
                aria-describedby="patriodxConfirmMessage"
            >
                <h3 id="patriodxConfirmTitle"></h3>

                <p id="patriodxConfirmMessage"></p>

                <div class="patriodx-confirm-actions">
                    <button
                        type="button"
                        class="secondary-btn"
                        id="patriodxConfirmCancel"
                    >
                        Cancel
                    </button>

                    <button
    type="button"
    class="danger-btn"
    id="patriodxConfirmDelete"
>
    ${safe(confirmText)}
</button>
                </div>
            </div>
        `;

        overlay.querySelector("#patriodxConfirmTitle").textContent = title;
        overlay.querySelector("#patriodxConfirmMessage").textContent = message;

        const cancelButton = overlay.querySelector("#patriodxConfirmCancel");
        const deleteButton = overlay.querySelector("#patriodxConfirmDelete");

        let finished = false;

        function closeDialog(confirmed) {
            if (finished) return;

            finished = true;

            document.removeEventListener("keydown", handleKeydown);
            overlay.remove();

            resolve(confirmed);
        }

        function handleKeydown(event) {
            if (event.key === "Escape") {
                closeDialog(false);
            }
        }

        cancelButton.addEventListener("click", () => {
            closeDialog(false);
        });

        deleteButton.addEventListener("click", () => {
            closeDialog(true);
        });

        overlay.addEventListener("click", (event) => {
            if (event.target === overlay) {
                closeDialog(false);
            }
        });

        document.addEventListener("keydown", handleKeydown);

        document.body.appendChild(overlay);

        cancelButton.focus();
    });
}
async function deleteProduct(id) {

    const confirmed =
    await showPATRIODXConfirm(
        "Delete Product",
        "Are you sure you want to delete this product?"
    );

if (!confirmed) {
    return;
}

    const { error } =
        await supabaseClient
            .from("products")
            .delete()
            .eq(
                "id",
                id
            )
            .eq(
                "business_id",
                currentBusiness.id
            );

    if (error) {

        console.error(error);

      showPATRIODXToast(
    "Could not delete product.",
    "error"
);

        return;
    }

    await loadData();

    renderAll();
}


// =========================================================
// CUSTOMER MODAL
// =========================================================

function openCustomerModal() {

    const modal =
        document.getElementById(
            "customerModal"
        );

    const form =
        document.getElementById(
            "customerForm"
        );

    if (!modal || !form) return;

    form.reset();

    modal.classList.add("active");
}

function closeCustomerModal() {

    const modal =
        document.getElementById(
            "customerModal"
        );

    if (modal) {
        modal.classList.remove(
            "active"
        );
    }
}
// =========================================================
// PATRIODX PRODUCT IMAGE PREVIEW
// =========================================================

function previewProductImage(input) {
    const file = input.files && input.files[0];

    const container = document.getElementById(
        "productImagePreviewContainer"
    );

    const preview = document.getElementById(
        "productImagePreview"
    );

    if (!container || !preview) return;

    if (!file) {
        container.style.display = "none";
        preview.removeAttribute("src");
        return;
    }

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif"
    ];

    if (!allowedTypes.includes(file.type)) {
        showPATRIODXToast(
            "Please choose a JPG, PNG, WEBP, or GIF image.",
            "warning"
        );

        input.value = "";
        container.style.display = "none";
        preview.removeAttribute("src");
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        showPATRIODXToast(
            "Your picture must be 5 MB or smaller.",
            "warning"
        );

        input.value = "";
        container.style.display = "none";
        preview.removeAttribute("src");
        return;
    }

    preview.src = URL.createObjectURL(file);
    container.style.display = "block";
}
// =========================================================
// SAVE PRODUCT — ADD AND EDIT
// =========================================================

async function saveProduct(event) {
    event.preventDefault();

    if (!currentBusiness) {
        showPATRIODXToast(
            "Your business could not be loaded. Please try again.",
            "error"
        );
        return;
    }

    const productId =
        document.getElementById("productId").value.trim();

    // Apply creation limits only to new products.
    if (!productId && !canCreate("product")) {
        return;
    }

    const name =
        document.getElementById("productName").value.trim();

   const price =
    Number(document.getElementById("productPrice").value);

const costPriceInput =
    document.getElementById("productCostPrice");

const costPriceValue =
    costPriceInput ? costPriceInput.value.trim() : "";

const costPrice =
    costPriceValue === "" ? null : Number(costPriceValue);

const stock =
    Number(document.getElementById("productStock").value);

    if (!name) {
        showPATRIODXToast(
            "Product name is required.",
            "warning"
        );
        return;
    }

    if (
        document.getElementById("productPrice").value === "" ||
        !Number.isFinite(price) ||
        price < 0
    ) {
        showPATRIODXToast(
            "Enter a valid product price.",
            "warning"
        );
        return;
    }
    if (
        costPriceValue !== "" &&
        (!Number.isFinite(costPrice) || costPrice < 0)
    ) {
        showPATRIODXToast(
            "Enter a valid cost price, or leave it blank if unknown.",
            "warning"
        );
        return;
    }
    if (
        document.getElementById("productStock").value === "" ||
        !Number.isInteger(stock) ||
        stock < 0
    ) {
        showPATRIODXToast(
            "Enter a valid stock quantity.",
            "warning"
        );
        return;
    }

     // =========================================================
// UPLOAD PRODUCT IMAGE TO SUPABASE STORAGE
// =========================================================

const imageFileInput = document.getElementById(
    "productImageFile"
);

const imageFile = imageFileInput?.files?.[0];

let productImageUrl = document.getElementById(
    "productImageUrl"
).value.trim() || null;

if (imageFile) {
    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif"
    ];

    if (!allowedTypes.includes(imageFile.type)) {
        showPATRIODXToast(
            "Please select a valid image file.",
            "warning"
        );
        return;
    }

    if (imageFile.size > 5 * 1024 * 1024) {
        showPATRIODXToast(
            "Your picture must be 5 MB or smaller.",
            "warning"
        );
        return;
    }

    const extension = imageFile.name
        .split(".")
        .pop()
        .toLowerCase();

    const safeExtension = [
        "jpg",
        "jpeg",
        "png",
        "webp",
        "gif"
    ].includes(extension)
        ? extension
        : "jpg";

    const imagePath =
        `${currentBusiness.id}/${Date.now()}-${crypto.randomUUID()}.${safeExtension}`;

    showPATRIODXToast(
        "Uploading product picture...",
        "info"
    );

    const { error: uploadError } = await supabaseClient
        .storage
        .from("product-images")
        .upload(imagePath, imageFile, {
            contentType: imageFile.type,
            upsert: false
        });

    if (uploadError) {
        console.error(
            "PATRIODX product image upload error:",
            uploadError
        );

        showPATRIODXToast(
            "Picture upload failed. Please try again.",
            "error"
        );

        return;
    }

    const { data: imageData } = supabaseClient
        .storage
        .from("product-images")
        .getPublicUrl(imagePath);

    productImageUrl = imageData.publicUrl;
}

// =========================================================
// SAVE PRODUCT — EXISTING DATABASE STRUCTURE
// =========================================================

const productData = {
    business_id: currentBusiness.id,
    name,
    price,
    cost_price: costPrice,
    stock,
    description: document.getElementById("productDescription").value.trim(),
    category: document.getElementById("productCategory").value.trim(),
    image_url: productImageUrl,
    is_published: document.getElementById("productPublish").checked
};
    let query;

    if (productId) {
        // Update the existing product belonging to this business.
        query = supabaseClient
            .from("products")
            .update(productData)
            .eq("id", productId)
            .eq("business_id", currentBusiness.id);
    } else {
        // Create a new product.
        query = supabaseClient
            .from("products")
            .insert(productData);
    }

    const { error } = await query;

    if (error) {
        console.error("PATRIODX save product error:", error);

        showPATRIODXToast(
            productId
                ? "Could not update product."
                : "Could not save product.",
            "error"
        );
        return;
    }

    closeProductModal();

    await loadData();

    renderAll();

    showPATRIODXToast(
        productId
            ? "Product updated successfully."
            : "Product saved successfully.",
        "success"
    );
}


async function saveCustomer(event) {

    event.preventDefault();

    if (!currentBusiness) return;

    if (!canCreate("customer")) {
        return;
    }

    const name =
        document.getElementById(
            "customerName"
        ).value.trim();

    const email =
        document.getElementById(
            "customerEmail"
        ).value.trim();

    const phone =
        document.getElementById(
            "customerPhone"
        ).value.trim();

    if (!name) {
showPATRIODXToast(
    "Customer name is required.",
    "warning"
);

        return;
    }

    const { error } =
        await supabaseClient
            .from("customers")
            .insert({
                business_id:
                    currentBusiness.id,
                name,
                email,
                phone
            });

    if (error) {

        console.error(error);

       showPATRIODXToast(
    "Could not save customer.",
    "error"
);

        return;
    }

    closeCustomerModal();

    await loadData();

    renderAll();
}


// =========================================================
// CUSTOMERS DISPLAY
// =========================================================

function renderCustomers() {
    const container = document.getElementById("customersList");

    if (!container) return;

    const searchInput = document.getElementById("customerSearch");

    const search = searchInput
        ? searchInput.value.toLowerCase().trim()
        : "";

    const filtered = customers.filter(customer => {
        const name = String(customer.name || "").toLowerCase();
        const email = String(customer.email || "").toLowerCase();
        const phone = String(customer.phone || "").toLowerCase();

        return (
            name.includes(search) ||
            email.includes(search) ||
            phone.includes(search)
        );
    });

    if (!filtered.length) {
        container.innerHTML = `
            <div class="empty-state business-customers-empty">
                <div class="business-customer-empty-icon">
                    <i data-lucide="users"></i>
                </div>

                <h3>${search ? "No matching customers" : "Your customer directory is empty"}</h3>

                <p>
                    ${
                        search
                            ? "Try searching with another name, email, or phone number."
                            : "Add your first customer to keep important business contacts organised."
                    }
                </p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }

    container.innerHTML = filtered.map(customer => {
        const name = String(customer.name || "Customer");

        const initials = name
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(part => part.charAt(0).toUpperCase())
            .join("") || "C";

        const email = customer.email || "";
        const phone = customer.phone || "";

        return `
            <article class="item-card business-customer-card">

                <div class="business-customer-top">
                    <div class="business-customer-avatar">
                        ${safe(initials)}
                    </div>

                    <span class="business-customer-badge">
                        <i data-lucide="user-round-check"></i>
                        Customer
                    </span>
                </div>

                <div class="business-customer-information">
                    <h3>${safe(name)}</h3>

                    <p class="business-customer-label">
                        Contact information
                    </p>

                    <div class="business-customer-contact">
                        <div class="business-customer-contact-row">
                            <i data-lucide="mail"></i>
                            <span>${safe(email || "No email provided")}</span>
                        </div>

                        <div class="business-customer-contact-row">
                            <i data-lucide="phone"></i>
                            <span>${safe(phone || "No phone provided")}</span>
                        </div>
                    </div>
                </div>

                <div class="business-customer-footer">
                    <div>
                        <span>Customer since</span>
                        <strong>${safe(formatDate(customer.created_at))}</strong>
                    </div>

                    <button
                        type="button"
                        class="danger-btn business-customer-delete"
                        onclick="deleteCustomer('${customer.id}')"
                        aria-label="Delete ${safe(name)}"
                        title="Delete customer"
                    >
                        <i data-lucide="trash-2"></i>
                        Delete
                    </button>
                </div>

            </article>
        `;
    }).join("");

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
async function deleteCustomer(id) {

  const confirmed =
    await showPATRIODXConfirm(
        "Delete Customer",
        "Are you sure you want to delete this customer?"
    );

if (!confirmed) {
    return;
}

    const { error } =
        await supabaseClient
            .from("customers")
            .delete()
            .eq(
                "id",
                id
            )
            .eq(
                "business_id",
                currentBusiness.id
            );

    if (error) {

        console.error(error);

       showPATRIODXToast(
    "Could not delete customer.",
    "error"
);

        return;
    }

    await loadData();

    renderAll();
}


// =========================================================
// SALE MODAL
// =========================================================

function openSaleModal() {

    const modal =
        document.getElementById(
            "saleModal"
        );

    const select =
        document.getElementById(
            "saleProduct"
        );

    if (!modal || !select) return;

    select.innerHTML = `
        <option value="">
            Select a product
        </option>
    `;

    products.forEach(product => {

        select.innerHTML += `
            <option value="${product.id}">
                ${safe(product.name)}
                —
                ${money(product.price)}
                —
                Stock: ${product.stock}
            </option>
        `;
    });

    document.getElementById(
        "saleQuantity"
    ).value = 1;

    updateSaleTotal();

    modal.classList.add("active");
}

function closeSaleModal() {

    const modal =
        document.getElementById(
            "saleModal"
        );

    if (modal) {
        modal.classList.remove(
            "active"
        );
    }
}

function updateSaleTotal() {

    const productId =
        document.getElementById(
            "saleProduct"
        )?.value;

    const quantity =
        Number(
            document.getElementById(
                "saleQuantity"
            )?.value || 0
        );

    const product =
        products.find(
            p => p.id === productId
        );

    const total =
        product
            ? Number(product.price) *
              quantity
            : 0;

    const display =
        document.getElementById(
            "saleTotal"
        );

    if (display) {
        display.textContent =
            money(total);
    }
}

async function saveSale(event) {

    event.preventDefault();

    if (!currentBusiness) return;

    if (!canCreate("sale")) {
        return;
    }

    const productId =
        document.getElementById(
            "saleProduct"
        ).value;

    const quantity =
        Number(
            document.getElementById(
                "saleQuantity"
            ).value
        );

    const product =
        products.find(
            p => p.id === productId
        );

   if (!product) {

    showPATRIODXToast(
        "Please select a product.",
        "warning"
    );

    return;
}

if (quantity <= 0) {

    showPATRIODXToast(
        "Quantity must be at least 1.",
        "warning"
    );

    return;
}

if (quantity > product.stock) {

    showPATRIODXToast(
        "Not enough stock.",
        "warning"
    );

    return;
}

    const total =
        Number(product.price) *
        quantity;

    const {
        data: sale,
        error: saleError
    } =
        await supabaseClient
            .from("sales")
                       .insert({
                business_id:
                    currentBusiness.id,

                product_id:
                    product.id,

                product_name:
                    product.name,

                quantity,

                total,

                unit_cost:
                    product.cost_price == null
                        ? null
                        : Number(product.cost_price)
            })
            .select()
            .single();

    if (saleError) {

        console.error(saleError);

      showPATRIODXToast(
    "Could not record sale.",
    "error"
);
        return;
    }

    const { error: stockError } =
        await supabaseClient
            .from("products")
            .update({
                stock:
                    product.stock -
                    quantity,

                updated_at:
                    new Date().toISOString()
            })
            .eq(
                "id",
                product.id
            )
            .eq(
                "business_id",
                currentBusiness.id
            );

    if (stockError) {

        console.error(stockError);

        await supabaseClient
            .from("sales")
            .delete()
            .eq(
                "id",
                sale.id
            );

     showPATRIODXToast(
    "Sale could not update stock.",
    "error"
);
        return;
    }

    closeSaleModal();

    await loadData();

    renderAll();
}


// =========================================================
// SALES DISPLAY — PATRIODX ORDER MANAGEMENT
// =========================================================

function renderSales() {
    const container = document.getElementById("salesList");

    if (!container) return;

    const searchInput = document.getElementById("salesSearch");
    const search = searchInput
        ? searchInput.value.toLowerCase().trim()
        : "";

    const filtered = sales.filter(sale => {
        const productName = String(sale.product_name || "").toLowerCase();
        const quantity = String(sale.quantity ?? "");
        const date = formatDate(sale.created_at).toLowerCase();
        const total = money(sale.total).toLowerCase();

        return (
            productName.includes(search) ||
            quantity.includes(search) ||
            date.includes(search) ||
            total.includes(search)
        );
    });

    if (!filtered.length) {
        container.innerHTML = `
            <div class="empty-state business-sales-empty">
                <div class="business-sales-empty-icon">
                    <i data-lucide="shopping-bag"></i>
                </div>

                <h3>${search ? "No matching sales" : "No sales recorded yet"}</h3>

                <p>
                    ${
                        search
                            ? "Try searching by product, quantity, date, or total."
                            : "Your completed sales will appear here when you record your first transaction."
                    }
                </p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }

    container.innerHTML = filtered.map(sale => {
        const productName = String(sale.product_name || "Product");
        const quantity = Math.max(0, Number(sale.quantity) || 0);
        const total = Math.max(0, Number(sale.total) || 0);

        return `
            <article class="sale-card business-sale-card">

                <div class="business-sale-product">
                    <div class="business-sale-product-icon">
                        <i data-lucide="package-check"></i>
                    </div>

                    <div class="business-sale-product-info">
                        <span class="business-sale-reference">
                            SALES RECORD
                        </span>

                        <h3>${safe(productName)}</h3>

                        <div class="business-sale-date">
                            <i data-lucide="calendar-days"></i>
                            <span>${safe(formatDate(sale.created_at))}</span>
                        </div>
                    </div>
                </div>

                <div class="business-sale-quantity">
                    <span>Quantity sold</span>
                    <strong>${quantity.toLocaleString()}</strong>
                </div>

                <div class="business-sale-total">
                    <span>Sale total</span>
                    <strong>${money(total)}</strong>
                </div>

                <div class="business-sale-actions">
                    <button
                        type="button"
                        class="danger-btn"
                        onclick="deleteSale('${sale.id}')"
                        aria-label="Delete sale for ${safe(productName)}"
                        title="Delete sale"
                    >
                        <i data-lucide="trash-2"></i>
                        Delete
                    </button>
                </div>

            </article>
        `;
    }).join("");

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}

async function deleteSale(id) {

    const sale =
        sales.find(
            s => s.id === id
        );

    if (!sale) return;

  const confirmed =
    await showPATRIODXConfirm(
        "Delete Sale",
        "Are you sure you want to delete this sale?"
    );

if (!confirmed) {
    return;
}

    const { error } =
        await supabaseClient
            .from("sales")
            .delete()
            .eq(
                "id",
                id
            )
            .eq(
                "business_id",
                currentBusiness.id
            );

    if (error) {

        console.error(error);

     showPATRIODXToast(
    "Could not delete sale.",
    "error"
);
        return;
    }

    if (sale.product_id) {

        const product =
            products.find(
                p => p.id === sale.product_id
            );

        if (product) {

            await supabaseClient
                .from("products")
                .update({
                    stock:
                        Number(product.stock) +
                        Number(sale.quantity),

                    updated_at:
                        new Date().toISOString()
                })
                .eq(
                    "id",
                    product.id
                )
                .eq(
                    "business_id",
                    currentBusiness.id
                );
        }
    }

    await loadData();

    renderAll();
}


// =========================================================
// INVOICE MODAL
// =========================================================

function openInvoiceModal() {

    const modal =
        document.getElementById(
            "invoiceModal"
        );

    if (!modal) return;

    const customerSelect =
        document.getElementById(
            "invoiceCustomer"
        );

    const productSelect =
        document.getElementById(
            "invoiceProduct"
        );

    customerSelect.innerHTML = `
        <option value="">
            Select a customer
        </option>
    `;

    customers.forEach(customer => {

        customerSelect.innerHTML += `
            <option value="${customer.id}">
                ${safe(customer.name)}
            </option>
        `;
    });

    productSelect.innerHTML = `
        <option value="">
            Select a product
        </option>
    `;

    products.forEach(product => {

        productSelect.innerHTML += `
            <option value="${product.id}">
                ${safe(product.name)}
                —
                ${money(product.price)}
            </option>
        `;
    });

    document.getElementById(
        "invoiceNumber"
    ).value =
        createReference();

    document.getElementById(
        "invoiceDueDate"
    ).value =
        todayString();

    document.getElementById(
        "invoiceQuantity"
    ).value = 1;

    document.getElementById(
        "invoiceDiscount"
    ).value = 0;

    document.getElementById(
        "invoiceTax"
    ).value = 0;

    updateInvoiceTotal();

    modal.classList.add("active");
}

function closeInvoiceModal() {

    const modal =
        document.getElementById(
            "invoiceModal"
        );

    if (modal) {
        modal.classList.remove(
            "active"
        );
    }
}

function updateInvoiceTotal() {

    const productId =
        document.getElementById(
            "invoiceProduct"
        )?.value;

    const quantity =
        Number(
            document.getElementById(
                "invoiceQuantity"
            )?.value || 0
        );

    const discount =
        Number(
            document.getElementById(
                "invoiceDiscount"
            )?.value || 0
        );

    const taxRate =
        Number(
            document.getElementById(
                "invoiceTax"
            )?.value || 0
        );

    const product =
        products.find(
            p => p.id === productId
        );

    const subtotal =
        product
            ? Number(product.price) *
              quantity
            : 0;

    const afterDiscount =
        Math.max(
            0,
            subtotal - discount
        );

    const tax =
        afterDiscount *
        (taxRate / 100);

    const total =
        afterDiscount + tax;

    document.getElementById(
        "invoiceSubtotal"
    ).textContent =
        money(subtotal);

    document.getElementById(
        "invoiceDiscountDisplay"
    ).textContent =
        "-" + money(discount);

    document.getElementById(
        "invoiceTaxDisplay"
    ).textContent =
        money(tax);

    document.getElementById(
        "invoiceTotal"
    ).textContent =
        money(total);
}

async function saveInvoice(event) {

    event.preventDefault();

    if (!currentBusiness) return;

    if (!canCreate("invoice")) {
        return;
    }

    const invoiceNumber =
        document.getElementById(
            "invoiceNumber"
        ).value;

    const customerId =
        document.getElementById(
            "invoiceCustomer"
        ).value;

    const productId =
        document.getElementById(
            "invoiceProduct"
        ).value;

    const quantity =
        Number(
            document.getElementById(
                "invoiceQuantity"
            ).value
        );

    const dueDate =
        document.getElementById(
            "invoiceDueDate"
        ).value;

    const discount =
        Number(
            document.getElementById(
                "invoiceDiscount"
            ).value || 0
        );

    const taxRate =
        Number(
            document.getElementById(
                "invoiceTax"
            ).value || 0
        );

    const customer =
        customers.find(
            c => c.id === customerId
        );

    const product =
        products.find(
            p => p.id === productId
        );

    if (!customer || !product) {

      showPATRIODXToast(
    "Please select a customer and product.",
    "warning"
);

        return;
    }

    const subtotal =
        Number(product.price) *
        quantity;

    const afterDiscount =
        Math.max(
            0,
            subtotal - discount
        );

    const tax =
        afterDiscount *
        (taxRate / 100);

    const total =
        afterDiscount + tax;

    const { error } =
        await supabaseClient
            .from("invoices")
            .insert({

                business_id:
                    currentBusiness.id,

                invoice_number:
                    invoiceNumber,

                customer_id:
                    customer.id,

                customer_name:
                    customer.name,

                product_id:
                    product.id,

                product_name:
                    product.name,

                quantity,

                subtotal,

                discount,

                tax_rate:
                    taxRate,

                tax,

                total,

                due_date:
                    dueDate,

                status:
                    "unpaid"
            });

    if (error) {

        console.error(error);

    showPATRIODXToast(
    "Could not create invoice.",
    "error"
);

        return;
    }

    closeInvoiceModal();

    await loadData();

    renderAll();
}

// =========================================================
// PATRIODX — INVOICE FINANCIAL OVERVIEW
// =========================================================

function renderInvoiceSummary() {
    const summaryElements = {
        total: document.getElementById("invoiceSummaryTotal"),
        paid: document.getElementById("invoiceSummaryPaid"),
        outstanding: document.getElementById("invoiceSummaryOutstanding"),
        overdue: document.getElementById("invoiceSummaryOverdue"),
        paidCount: document.getElementById("invoiceSummaryPaidCount"),
        outstandingCount: document.getElementById("invoiceSummaryOutstandingCount"),
        overdueCount: document.getElementById("invoiceSummaryOverdueCount")
    };

    // Do nothing if the summary HTML is not on this page.
    if (!summaryElements.total) return;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const totals = {
        total: 0,
        paid: 0,
        outstanding: 0,
        overdue: 0,
        paidCount: 0,
        outstandingCount: 0,
        overdueCount: 0
    };

    invoices.forEach(invoice => {
        const amount = Math.max(0, Number(invoice.total) || 0);
        const isPaid = invoice.status === "paid";

        const dueDate = invoice.due_date
            ? new Date(`${String(invoice.due_date).slice(0, 10)}T00:00:00`)
            : null;

        const validDueDate =
            dueDate && !Number.isNaN(dueDate.getTime());

        const isOverdue =
            !isPaid &&
            validDueDate &&
            dueDate < today;

        totals.total += amount;

        if (isPaid) {
            totals.paid += amount;
            totals.paidCount++;
        } else {
            totals.outstanding += amount;
            totals.outstandingCount++;

            if (isOverdue) {
                totals.overdue += amount;
                totals.overdueCount++;
            }
        }
    });

    summaryElements.total.textContent = money(totals.total);
    summaryElements.paid.textContent = money(totals.paid);
    summaryElements.outstanding.textContent = money(totals.outstanding);
    summaryElements.overdue.textContent = money(totals.overdue);

    summaryElements.paidCount.textContent =
        `${totals.paidCount} paid invoice${totals.paidCount === 1 ? "" : "s"}`;

    summaryElements.outstandingCount.textContent =
        `${totals.outstandingCount} unpaid invoice${totals.outstandingCount === 1 ? "" : "s"}`;

    summaryElements.overdueCount.textContent =
        `${totals.overdueCount} overdue invoice${totals.overdueCount === 1 ? "" : "s"}`;
}
// =========================================================
// PATRIODX — INVOICE MANAGEMENT DISPLAY
// =========================================================

function renderInvoices() {
    const container = document.getElementById("invoicesList");

    if (!container) return;
renderInvoiceSummary();
    const searchInput = document.getElementById("invoiceSearch");
    const statusFilter = document.getElementById("invoiceStatusFilter");

    const search = searchInput
        ? searchInput.value.toLowerCase().trim()
        : "";

    const status = statusFilter
        ? statusFilter.value
        : "all";

    const filtered = invoices.filter(invoice => {
        const invoiceNumber = String(
            invoice.invoice_number || ""
        ).toLowerCase();

        const customerName = String(
            invoice.customer_name || ""
        ).toLowerCase();

        const productName = String(
            invoice.product_name || ""
        ).toLowerCase();

        const dueDate = formatDate(invoice.due_date).toLowerCase();

        const matchesSearch = [
            invoiceNumber,
            customerName,
            productName,
            dueDate
        ].some(value => value.includes(search));

        const matchesStatus =
            status === "all" || invoice.status === status;

        return matchesSearch && matchesStatus;
    });

    if (!filtered.length) {
        const hasInvoices = invoices.length > 0;

        container.innerHTML = `
            <div class="empty-state business-invoices-empty">
                <div class="business-invoice-empty-icon">
                    <i data-lucide="receipt"></i>
                </div>

                <h3>${
                    hasInvoices
                        ? "No matching invoices"
                        : "No invoices created yet"
                }</h3>

                <p>${
                    hasInvoices
                        ? "Try changing your search or payment-status filter."
                        : "Create an invoice to start tracking customer payments."
                }</p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }

    container.innerHTML = filtered.map(invoice => {
        const isPaid = invoice.status === "paid";

        const dueDate = invoice.due_date
            ? new Date(invoice.due_date)
            : null;

        const validDueDate = dueDate &&
            !Number.isNaN(dueDate.getTime());

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const overdue =
            !isPaid &&
            validDueDate &&
            dueDate < today;

        const statusLabel = isPaid
            ? "Paid"
            : overdue
                ? "Overdue"
                : "Unpaid";

        const statusClass = isPaid
            ? "paid"
            : overdue
                ? "overdue"
                : "unpaid";

        const statusIcon = isPaid
            ? "circle-check"
            : overdue
                ? "alert-circle"
                : "clock-3";

        const invoiceNumber = safe(
            invoice.invoice_number || "Invoice"
        );

        const customerName = safe(
            invoice.customer_name || "Customer"
        );

        const productName = safe(
            invoice.product_name || "Product"
        );

        return `
            <article class="invoice-card business-invoice-card">

                <div class="business-invoice-main">

                    <div class="business-invoice-icon">
                        <i data-lucide="receipt-text"></i>
                    </div>

                    <div class="business-invoice-details">

                        <div class="business-invoice-reference">
                            <span>INVOICE</span>
                            <strong>${invoiceNumber}</strong>
                        </div>

                        <h3>${customerName}</h3>

                        <p class="business-invoice-product">
                            <i data-lucide="package"></i>
                            ${productName}
                            <span>·</span>
                            Qty: ${Math.max(
                                0,
                                Number(invoice.quantity) || 0
                            ).toLocaleString()}
                        </p>

                        <p class="business-invoice-due">
                            <i data-lucide="calendar-days"></i>
                            Due: ${safe(formatDate(invoice.due_date))}
                        </p>

                    </div>
                </div>

                <div class="business-invoice-payment">

                    <span class="business-invoice-status ${statusClass}">
                        <i data-lucide="${statusIcon}"></i>
                        ${statusLabel}
                    </span>

                    <span class="business-invoice-total-label">
                        Invoice total
                    </span>

                    <strong class="business-invoice-total">
                        ${money(invoice.total)}
                    </strong>

                </div>

                <div class="business-invoice-actions">

                    <button
                        type="button"
                        class="business-invoice-view"
                        onclick="viewInvoice('${invoice.id}')"
                    >
                        <i data-lucide="eye"></i>
                        View
                    </button>

                    <button
                        type="button"
                        class="business-invoice-toggle"
                        onclick="toggleInvoiceStatus('${invoice.id}')"
                    >
                        <i data-lucide="${isPaid ? "rotate-ccw" : "check"}"></i>
                        Mark ${isPaid ? "Unpaid" : "Paid"}
                    </button>

                    <button
                        type="button"
                        class="danger-btn business-invoice-delete"
                        onclick="deleteInvoice('${invoice.id}')"
                    >
                        <i data-lucide="trash-2"></i>
                        Delete
                    </button>

                </div>

            </article>
        `;
    }).join("");

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}

async function toggleInvoiceStatus(id) {

    const invoice =
        invoices.find(
            i => i.id === id
        );

    if (!invoice) return;

    const newStatus =
        invoice.status === "paid"
            ? "unpaid"
            : "paid";

    const { error } =
        await supabaseClient
            .from("invoices")
            .update({
                status: newStatus
            })
            .eq(
                "id",
                id
            )
            .eq(
                "business_id",
                currentBusiness.id
            );

    if (error) {

        console.error(error);

       showPATRIODXToast(
    "Could not update invoice.",
    "error"
);
        return;
    }

    await loadData();

    renderAll();
}

async function deleteInvoice(id) {

  const confirmed =
    await showPATRIODXConfirm(
        "Delete Invoice",
        "Are you sure you want to delete this invoice?"
    );

if (!confirmed) {
    return;
}
    const { error } =
        await supabaseClient
            .from("invoices")
            .delete()
            .eq(
                "id",
                id
            )
            .eq(
                "business_id",
                currentBusiness.id
            );

    if (error) {

        console.error(error);

       showPATRIODXToast(
    "Could not delete invoice.",
    "error"
);
        return;
    }

    await loadData();

    renderAll();
}

function viewInvoice(id) {

    const invoice =
        invoices.find(
            i => i.id === id
        );

    if (!invoice) return;

    const modal =
        document.getElementById(
            "invoiceViewModal"
        );

    const content =
        document.getElementById(
            "invoiceViewContent"
        );

    content.innerHTML = `

        <div class="invoice-view">

            <p class="eyebrow">
                PATRIODX INVOICE
            </p>

            <h2>
                ${safe(
                    invoice.invoice_number
                )}
            </h2>

            <hr>

            <p>
                <strong>Customer:</strong>
                ${safe(
                    invoice.customer_name
                )}
            </p>

            <p>
                <strong>Product:</strong>
                ${safe(
                    invoice.product_name
                )}
            </p>

            <p>
                <strong>Quantity:</strong>
                ${invoice.quantity}
            </p>

            <p>
                <strong>Due Date:</strong>
                ${formatDate(
                    invoice.due_date
                )}
            </p>

            <hr>

            <p>
                Subtotal:
                ${money(invoice.subtotal)}
            </p>

            <p>
                Discount:
                -${money(invoice.discount)}
            </p>

            <p>
                Tax:
                ${money(invoice.tax)}
            </p>

            <h2>
                Total:
                ${money(invoice.total)}
            </h2>

            <p>
                Status:
                ${
                    invoice.status === "paid"
    ? '<i data-lucide="circle-check"></i> Paid'
    : '<i data-lucide="clock-3"></i> Unpaid'
                }
            </p>

        </div>
    `;

    modal.classList.add("active");
}

function closeInvoiceViewModal() {

    const modal =
        document.getElementById(
            "invoiceViewModal"
        );

    if (modal) {
        modal.classList.remove(
            "active"
        );
    }
}


// =========================================================
// STATS
// =========================================================

function renderStats() {

    const totalRevenue =
        sales.reduce(
            (sum, sale) =>
                sum +
                Number(sale.total || 0),
            0
        );

    const today =
        todayString();

    const todayRevenue =
        sales
            .filter(sale =>
                sale.created_at &&
                sale.created_at.startsWith(
                    today
                )
            )
            .reduce(
                (sum, sale) =>
                    sum +
                    Number(
                        sale.total || 0
                    ),
                0
            );

    document.getElementById(
        "totalRevenue"
    ).textContent =
        money(totalRevenue);

    document.getElementById(
        "todayRevenue"
    ).textContent =
        money(todayRevenue);

    document.getElementById(
        "totalProducts"
    ).textContent =
        products.length;

    document.getElementById(
        "totalCustomers"
    ).textContent =
        customers.length;

    document.getElementById(
        "totalSales"
    ).textContent =
        sales.length;

    document.getElementById(
        "paidInvoices"
    ).textContent =
        invoices.filter(
            i => i.status === "paid"
        ).length;

    document.getElementById(
        "unpaidInvoices"
    ).textContent =
        invoices.filter(
            i => i.status !== "paid"
        ).length;

    document.getElementById(
        "lowStockProducts"
    ).textContent =
        products.filter(
            p => Number(p.stock) <= 5
        ).length;
}


// =========================================================
// ANALYTICS
// =========================================================

function renderAnalytics() {

    const totalRevenue =
        sales.reduce(
            (sum, sale) =>
                sum +
                Number(sale.total || 0),
            0
        );

    const totalUnits =
        sales.reduce(
            (sum, sale) =>
                sum +
                Number(
                    sale.quantity || 0
                ),
            0
        );

    const average =
        sales.length
            ? totalRevenue /
              sales.length
            : 0;

    const inventoryValue =
        products.reduce(
            (sum, product) =>
                sum +
                Number(
                    product.price || 0
                ) *
                Number(
                    product.stock || 0
                ),
            0
        );

    const largest =
        sales.length
            ? Math.max(
                ...sales.map(
                    s =>
                        Number(
                            s.total || 0
                        )
                )
            )
            : 0;

    document.getElementById(
        "averageSale"
    ).textContent =
        money(average);

    document.getElementById(
        "unitsInStock"
    ).textContent =
        products.reduce(
            (sum, product) =>
                sum +
                Number(
                    product.stock || 0
                ),
            0
        );

    document.getElementById(
        "inventoryValue"
    ).textContent =
        money(inventoryValue);

    document.getElementById(
        "overviewRevenue"
    ).textContent =
        money(totalRevenue);

    document.getElementById(
        "unitsSold"
    ).textContent =
        totalUnits;

    document.getElementById(
        "overviewAverage"
    ).textContent =
        money(average);

    document.getElementById(
        "largestSale"
    ).textContent =
        money(largest);


    // BEST SELLER

    const productSales = {};

    sales.forEach(sale => {

        const name =
            sale.product_name ||
            "Unknown";

        productSales[name] =
            (
                productSales[name] ||
                0
            ) +
            Number(
                sale.quantity || 0
            );
    });

    let bestSeller = "—";

    Object.keys(
        productSales
    ).forEach(name => {

        if (
            bestSeller === "—" ||
            productSales[name] >
            productSales[bestSeller]
        ) {

            bestSeller =
                name;
        }
    });

    document.getElementById(
        "bestSeller"
    ).textContent =
        bestSeller;


    // TOP PRODUCTS

    const topProducts =
        Object.entries(
            productSales
        )
            .sort(
                (a, b) =>
                    b[1] - a[1]
            )
            .slice(0, 5);

    const topContainer =
        document.getElementById(
            "topProducts"
        );

    if (topContainer) {

        if (!topProducts.length) {

            topContainer.innerHTML =
                `<div class="empty-state">No sales yet.</div>`;

        } else {

            topContainer.innerHTML =
                topProducts
                    .map(
                        ([name, quantity]) => `
                            <div class="overview-row">
                                <span>
                                    ${safe(name)}
                                </span>

                                <strong>
                                    ${quantity} sold
                                </strong>
                            </div>
                        `
                    )
                    .join("");
        }
    }


    // INVENTORY ALERTS

    const alertContainer =
        document.getElementById(
            "inventoryAlerts"
        );

    if (alertContainer) {

        const lowStock =
            products.filter(
                p => Number(p.stock) <= 5
            );

        if (!lowStock.length) {

            alertContainer.innerHTML = `
                <div class="success-message">
                  '<i data-lucide="circle-check"></i> All products have healthy stock levels.'
                </div>
            `;

        } else {

            alertContainer.innerHTML =
                lowStock
                    .map(
                        product => `
                            <div class="overview-row">
                                <span>
                                    ${safe(product.name)}
                                </span>

                                <strong>
                                    ${product.stock} left
                                </strong>
                            </div>
                        `
                    )
                    .join("");
        }
    }


   // =====================================================
// REVENUE TREND — DAILY SALES ANALYTICS
// =====================================================

const chart = document.getElementById("revenueChart");

if (!chart) return;

const periodFilter = document.getElementById("revenuePeriodFilter");
const selectedPeriod = periodFilter ? periodFilter.value : "30";

const validSales = sales.filter(sale => {
    if (!sale.created_at) return false;

    const amount = Number(sale.total);

    return Number.isFinite(amount) && amount >= 0;
});

if (!validSales.length) {
    chart.innerHTML = `
        <div class="empty-chart business-chart-empty">
            <i data-lucide="chart-no-axes-combined"></i>
            <h4>Your revenue trend will appear here</h4>
            <p>Record sales to see how your revenue changes over time.</p>
        </div>
    `;

    if (typeof lucide !== "undefined") lucide.createIcons();
    return;
}

const dailyRevenue = new Map();

validSales.forEach(sale => {
    const dateKey = String(sale.created_at).slice(0, 10);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;

    dailyRevenue.set(
        dateKey,
        (dailyRevenue.get(dateKey) || 0) + Number(sale.total)
    );
});

const today = todayString();

let startDate = null;

if (selectedPeriod !== "all") {
    const days = Number(selectedPeriod);
    const start = new Date(`${today}T12:00:00`);

    start.setDate(start.getDate() - days + 1);

    startDate = [
        start.getFullYear(),
        String(start.getMonth() + 1).padStart(2, "0"),
        String(start.getDate()).padStart(2, "0")
    ].join("-");
}

let dates = Array.from(dailyRevenue.keys())
    .filter(date => date <= today)
    .filter(date => !startDate || date >= startDate)
    .sort();

if (selectedPeriod !== "all") {
    const days = Number(selectedPeriod);
    const start = new Date(`${today}T12:00:00`);

    start.setDate(start.getDate() - days + 1);

    const cursor = new Date(start);
    dates = [];

    for (let i = 0; i < days; i++) {
        const key = [
            cursor.getFullYear(),
            String(cursor.getMonth() + 1).padStart(2, "0"),
            String(cursor.getDate()).padStart(2, "0")
        ].join("-");

        dates.push(key);
        cursor.setDate(cursor.getDate() + 1);
    }
}

const chartValues = dates.map(date => ({
    date,
    revenue: dailyRevenue.get(date) || 0
}));

const totalPeriodRevenue = chartValues.reduce(
    (sum, item) => sum + item.revenue,
    0
);

const maxRevenue = Math.max(
    ...chartValues.map(item => item.revenue),
    1
);

const chartBars = chartValues.map(item => {
    const height = item.revenue > 0
        ? Math.max(4, (item.revenue / maxRevenue) * 100)
        : 0;

    const date = new Date(`${item.date}T12:00:00`);

    const label = date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric"
    });

    return `
        <div class="business-revenue-column">

            <div class="business-revenue-value">
                ${money(item.revenue)}
            </div>

            <div class="business-revenue-bar-area">
                <div
                    class="business-revenue-bar"
                    style="height: ${height}%"
                    title="${safe(label)} · ${money(item.revenue)}"
                    aria-label="${safe(label)} revenue: ${money(item.revenue)}"
                ></div>
            </div>

            <div class="business-revenue-date">
                ${safe(label)}
            </div>

        </div>
    `;
}).join("");

chart.innerHTML = `
    <div class="business-revenue-summary">
        <div>
            <span>Revenue in selected period</span>
            <strong>${money(totalPeriodRevenue)}</strong>
        </div>

        <div>
            <span>Days displayed</span>
            <strong>${chartValues.length}</strong>
        </div>
    </div>

    <div class="business-revenue-chart">
        ${chartBars}
    </div>

    <p class="business-revenue-note">
        Revenue is grouped by calendar day. Days without recorded sales
        appear as zero. The chart uses your existing sales records.
    </p>
`;

if (typeof lucide !== "undefined") {
    lucide.createIcons();
}
}
// =====================================================
// RECENT ACTIVITY — BUSINESS DASHBOARD
// =====================================================

function renderRecentActivity() {
    const container = document.getElementById("recentActivity");

    if (!container) return;

    const activity = [
        ...sales.map(sale => ({
            type: "Sale",
            icon: "shopping-cart",
            title: sale.product_name || "Product sale",
            amount: Number(sale.total) || 0,
            date: sale.created_at
        })),

        ...invoices.map(invoice => ({
            type: "Invoice",
            icon: "receipt",
            title: invoice.invoice_number || "Invoice",
            amount: Number(invoice.total) || 0,
            date: invoice.created_at
        }))
    ]
        .filter(item =>
            item.date && !Number.isNaN(new Date(item.date).getTime())
        )
        .sort((a, b) =>
            new Date(b.date) - new Date(a.date)
        )
        .slice(0, 8);

    if (!activity.length) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">
                    <i data-lucide="activity"></i>
                </div>

                <h3>No recent activity</h3>

                <p>
                    Your latest sales and invoices will appear here.
                </p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }

    container.innerHTML = activity.map(item => {
        const dateLabel = formatDate(item.date);

        return `
            <div class="activity-item business-activity-item">

                <div class="business-activity-icon ${item.type.toLowerCase()}">
                    <i data-lucide="${item.icon}"></i>
                </div>

                <div class="business-activity-details">
                    <span class="business-activity-type">
                        ${safe(item.type)}
                    </span>

                    <strong>
                        ${safe(item.title)}
                    </strong>

                    <small>
                        ${safe(String(dateLabel))}
                    </small>
                </div>

                <div class="business-activity-amount">
                    <strong>
                        ${money(item.amount)}
                    </strong>
                </div>

            </div>
        `;
    }).join("");

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
// =========================================================
// GO LIVE
// =========================================================

function openGoLiveModal() {

    const modal =
        document.getElementById("goLiveModal");

   if (!modal) {
    showPATRIODXToast(
        "Live settings are unavailable right now.",
        "error"
    );
    return;
}

    const titleInput =
        document.getElementById("liveTitleInput");

    const privacySelect =
        document.getElementById("livePrivacySelect");

    const message =
        document.getElementById("goLiveMessage");

    if (titleInput) {
        titleInput.value = "";
    }

    if (privacySelect) {
        privacySelect.value = "everyone";
    }

    if (message) {
        message.textContent = "";
        message.style.display = "none";
    }

    modal.style.display = "flex";

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    setTimeout(() => {
        titleInput?.focus();
    }, 100);
}


function closeGoLiveModal() {

    const modal =
        document.getElementById("goLiveModal");

    if (!modal) {
        return;
    }

    modal.style.display = "none";
}
async function startPATRIODXLive() {

    const titleInput =
        document.getElementById("liveTitleInput");

    const privacySelect =
        document.getElementById("livePrivacySelect");

    const message =
        document.getElementById("goLiveMessage");

    const button =
        document.getElementById("startLiveButton");

    const title =
        titleInput?.value.trim() || "";

    const privacy =
        privacySelect?.value || "everyone";


    if (!title) {

        if (message) {
            message.textContent =
                "Please enter a title for your live.";
            message.className =
                "go-live-message error";
            message.style.display = "block";
        }

        titleInput?.focus();

        return;
    }


    button.disabled = true;

    button.innerHTML =
        '<i data-lucide="loader-circle"></i> Starting...';

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }


    try {

        /*
         * Actual video streaming will be connected
         * in the next stage.
         */

        await new Promise(resolve =>
            setTimeout(resolve, 800)
        );


        if (message) {
            message.textContent =
                "Live setup is ready. Streaming will be connected next.";
            message.className =
                "go-live-message success";
            message.style.display = "block";
        }


        button.innerHTML =
            '<i data-lucide="radio"></i> Start Live';

        button.disabled = false;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

    } catch (error) {

        console.error(
            "Go Live error:",
            error
        );

        if (message) {
            message.textContent =
                "Could not start live.";
            message.className =
                "go-live-message error";
            message.style.display = "block";
        }

        button.disabled = false;

        button.innerHTML =
            '<i data-lucide="radio"></i> Start Live';

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }
}

// =========================================================
// CHANGE PASSWORD
// =========================================================
function changePassword() {

    document.getElementById("newPassword").value = "";
    document.getElementById("confirmPassword").value = "";

    const message = document.getElementById(
        "changePasswordMessage"
    );

    if (message) {
        message.textContent = "";
        message.style.display = "none";
    }

    openPATRIODXSettingsDetail("change-password");

    setTimeout(() => {
        document.getElementById("newPassword")?.focus();
    }, 100);
}

function closeChangePasswordModal() {

    if (
        history.state?.settingsDetail === "change-password"
    ) {
        history.back();
        return;
    }

    const modal = document.getElementById(
        "changePasswordModal"
    );

    if (modal) {
        modal.style.display = "none";
    }
}


function togglePasswordVisibility(inputId, button) {

    const input = document.getElementById(inputId);

    if (!input) {
        return;
    }

    const showing = input.type === "password";

    input.type = showing ? "text" : "password";

    button.innerHTML = showing
        ? '<i data-lucide="eye-off"></i>'
        : '<i data-lucide="eye"></i>';

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}


async function updatePATRIODXPassword() {

    const newPassword =
        document.getElementById("newPassword")?.value || "";

    const confirmPassword =
        document.getElementById("confirmPassword")?.value || "";

    const message =
        document.getElementById("changePasswordMessage");

    const button =
        document.getElementById("updatePasswordButton");


    function showMessage(text, type) {

        if (!message) {
            return;
        }

        message.textContent = text;
        message.className =
            "password-modal-message " + type;

        message.style.display = "block";
    }


    if (!currentUser) {

        showMessage(
            "Please sign in again.",
            "error"
        );

        return;
    }


    if (newPassword.length < 8) {

        showMessage(
            "Password must be at least 8 characters.",
            "error"
        );

        return;
    }


    if (newPassword !== confirmPassword) {

        showMessage(
            "Passwords do not match.",
            "error"
        );

        return;
    }


    button.disabled = true;

    button.innerHTML =
        '<i data-lucide="loader-circle"></i> Updating...';

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }


    const { error } =
        await supabaseClient.auth.updateUser({
            password: newPassword
        });


    if (error) {

        console.error(
            "Password update error:",
            error
        );

        showMessage(
            error.message ||
            "Could not update your password.",
            "error"
        );

        button.disabled = false;

        button.innerHTML =
            '<i data-lucide="shield-check"></i> Update Password';

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }


    showMessage(
        "Password updated successfully.",
        "success"
    );


    button.innerHTML =
        '<i data-lucide="check"></i> Password Updated';

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }


    setTimeout(() => {

        closeChangePasswordModal();

    }, 1500);
}
// =========================================================
// DELETE ACCOUNT
// =========================================================

async function deleteAccount() {

   showPATRIODXToast(
    "Account deletion requires a secure server-side process. Your account has not been deleted.",
    "error"
);
}

// =========================================================
// SEARCH
// =========================================================

function setupSearch() {

    document
        .getElementById(
            "productSearch"
        )
        ?.addEventListener(
            "input",
            renderProducts
        );

    document
        .getElementById(
            "customerSearch"
        )
        ?.addEventListener(
            "input",
            renderCustomers
        );

    document
        .getElementById(
            "salesSearch"
        )
        ?.addEventListener(
            "input",
            renderSales
        );

    document
        .getElementById(
            "invoiceSearch"
        )
        ?.addEventListener(
            "input",
            renderInvoices
        );

    document
        .getElementById(
            "invoiceStatusFilter"
        )
        ?.addEventListener(
            "change",
            renderInvoices
        );
}


// =========================================================
// MODAL CLOSE
// =========================================================

function setupModalBehavior() {

    document
        .querySelectorAll(".modal")
        .forEach(modal => {

            modal.addEventListener(
                "click",
                function(event) {

                    if (
                        event.target === modal
                    ) {

                        modal.classList.remove(
                            "active"
                        );
                    }
                }
            );
        });
}

function openAddStoryModal() {
    const modal = document.getElementById("addStoryModal");

    if (!modal) {
        console.error("Add Story modal not found.");
        return;
    }

    modal.style.display = "flex";

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}

function closeAddStoryModal() {
    const modal = document.getElementById("addStoryModal");

    if (!modal) return;

    modal.style.display = "none";
}
// =========================================================
// CONTACT
// =========================================================

function sendContactMessage(event) {

    event.preventDefault();

    const name =
        document.getElementById(
            "contactName"
        ).value.trim();

    const email =
        document.getElementById(
            "contactEmail"
        ).value.trim();

    const subject =
        document.getElementById(
            "contactSubject"
        ).value.trim();

    const message =
        document.getElementById(
            "contactMessage"
        ).value.trim();

    const body =
        `Name: ${name}\nEmail: ${email}\n\n${message}`;

    window.location.href =
        `mailto:patriodx@gmail.com?subject=${encodeURIComponent(
            subject
        )}&body=${encodeURIComponent(
            body
        )}`;
}


// =========================================================
// BACKUP
// =========================================================

async function exportBusinessData() {

    const data = {

        business:
            currentBusiness,

        products,

        customers,

        sales,

        invoices,

        exportedAt:
            new Date().toISOString()
    };

    const blob =
        new Blob(
            [
                JSON.stringify(
                    data,
                    null,
                    2
                )
            ],
            {
                type:
                    "application/json"
            }
        );

    const url =
        URL.createObjectURL(blob);

    const a =
        document.createElement(
            "a"
        );

    a.href = url;

    a.download =
        "patriodx-backup.json";

    a.click();

    URL.revokeObjectURL(url);
}

async function importBusinessData(file) {

    if (!file) return;

  showPATRIODXToast(
    "Import is temporarily disabled while PATRIODX cloud storage is being finalized.",
    "info"
);
}


// =========================================================
// RESET
// =========================================================

async function resetBusinessData() {

    if (!currentBusiness) return;

    const confirmed =
        await showPATRIODXConfirm(
            "Reset Business Data",
            "This will permanently delete your products, customers, sales and invoices. Continue?"
        );

    if (!confirmed) return;
    const businessId =
        currentBusiness.id;

    await supabaseClient
        .from("invoices")
        .delete()
        .eq(
            "business_id",
            businessId
        );

    await supabaseClient
        .from("sales")
        .delete()
        .eq(
            "business_id",
            businessId
        );

    await supabaseClient
        .from("customers")
        .delete()
        .eq(
            "business_id",
            businessId
        );

    await supabaseClient
        .from("products")
        .delete()
        .eq(
            "business_id",
            businessId
        );

    await loadData();

    renderAll();
}

// =========================================================
// PAYMENTS
// =========================================================

async function verifyPatriodxPayment(reference, expectedPlan) {

    try {

        const {
            data: sessionData,
            error: sessionError
        } = await supabaseClient.auth.getSession();

        if (sessionError || !sessionData?.session?.access_token) {

            console.error(
                "Supabase session error:",
                sessionError
            );

          showPATRIODXToast(
    "Your login session has expired. Please log in again and try the payment.",
    "warning"
);

            return false;
        }


       const response = await fetch(
    "https://businessos-wine-eight.vercel.app/api/verify-payment",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization":
                        "Bearer " +
                        sessionData.session.access_token
                },

                body: JSON.stringify({
                    reference: reference,
                    plan: expectedPlan
                })
            }
        );


        const result = await response.json();


        console.log(
            "PATRIODX payment verification:",
            result
        );


        if (!response.ok || !result.status) {

            console.error(
                "Payment verification failed:",
                result
            );

            showPATRIODXToast(
    "Payment was received, but PATRIODX could not verify it. Reference: " +
    reference +
    ". Please contact support.",
    "error"
);

            return false;
        }


     showPATRIODXToast(
    "Payment verified successfully! Your PATRIODX " +
    result.data.plan +
    " plan is now active.",
    "success"
);

// Reload the business from Supabase
// so the dashboard sees the new plan.

if (typeof loadBusiness === "function") {

    await loadBusiness();

} else {

    window.location.reload();

}
        return true;

    } catch (error) {

        console.error(
            "Payment verification error:",
            error
        );

    showPATRIODXToast(
    "Payment was completed, but verification could not be completed. Please contact support if your plan does not update.",
    "error"
);

        return false;
    }
}


async function startPlanCheckout(plan) {
    if (!currentUser) {
        showPATRIODXToast(
            "Please log in before upgrading your plan.",
            "warning"
        );
        return;
    }

    if (!["Pro", "Business"].includes(plan)) {
        showPATRIODXToast(
            "Invalid subscription plan.",
            "error"
        );
        return;
    }

    try {
        showPATRIODXToast(
            "Preparing your secure checkout...",
            "info"
        );

        const {
            data: sessionData,
            error: sessionError
        } = await supabaseClient.auth.getSession();

        const session = sessionData?.session;

        if (sessionError || !session?.access_token) {
            showPATRIODXToast(
                "Your session has expired. Please log in again.",
                "warning"
            );
            return;
        }

        const response = await fetch(
"https://businessos-wine-eight.vercel.app/api/initialize-payment",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${session.access_token}`
                },
                body: JSON.stringify({ plan })
            }
        );

        const result = await response.json();

        if (
            !response.ok ||
            !result.status ||
            !result.data?.authorization_url
        ) {
            console.error(
                "Payment initialization failed:",
                result
            );

            showPATRIODXToast(
                result.error ||
                "Unable to start checkout. Please try again.",
                "error"
            );
            return;
        }

        window.location.href =
            result.data.authorization_url;

    } catch (error) {
        console.error(
            "PATRIODX checkout error:",
            error
        );

        showPATRIODXToast(
            "Unable to connect to the payment service. Please try again.",
            "error"
        );
    }
}

function startProPlan() {
    return startPlanCheckout("Pro");
}

function startBusinessPlan() {
    return startPlanCheckout("Business");
}
// =========================================================
// RENDER EVERYTHING
// =========================================================

function renderAll() {

    renderStats();

    renderProducts();

    renderCustomers();

    renderSales();

    renderInvoices();

    renderAnalytics();

    renderRecentActivity();
}

// =========================================================
// SETTINGS & ACTIVITY
// =========================================================

function setupSettingsActivity() {

    // =========================================================
    // SETTINGS DATABASE HELPERS
    // =========================================================

   async function ensureUserSettings() {

    if (!currentUser) {

        showPATRIODXToast(
            "Please log in again.",
            "warning"
        );

        return null;
    }

    const { data, error } =
        await supabaseClient
            .from("user_settings")
            .select("*")
            .eq("user_id", currentUser.id)
            .maybeSingle();

    if (error) {

        console.error(
            "Settings load error:",
            error
        );

        showPATRIODXToast(
            "Could not load your settings.",
            "error"
        );

        return null;
    }

        if (data) {
            return data;
        }

        const { data: newSettings, error: insertError } =
            await supabaseClient
                .from("user_settings")
                .insert({
                    user_id: currentUser.id
                })
                .select()
                .single();
if (insertError) {

    console.error(
        "Settings creation error:",
        insertError
    );

    showPATRIODXToast(
        "Could not create your settings.",
        "error"
    );

    return null;
}

return newSettings;
}


async function saveSetting(column, value) {

    if (!currentUser) {

        showPATRIODXToast(
            "Please log in again.",
            "warning"
        );

        return false;
    }

    const { error } =
        await supabaseClient
            .from("user_settings")
            .upsert(
                {
                    user_id: currentUser.id,
                    [column]: value,
                    updated_at:
                        new Date().toISOString()
                },
                {
                    onConflict: "user_id"
                }
            );

    if (error) {

        console.error(
            "Settings save error:",
            error
        );

        showPATRIODXToast(
            "Could not save this setting. Please try again.",
            "error"
        );

        return false;
    }
showPATRIODXToast(
    "Your setting has been saved successfully.",
    "success"
);
    return true;
}
    // =========================================================
    // ACCOUNT
    // =========================================================
document
    .getElementById("changeEmailButton")
    ?.addEventListener("click", () => {
        openPATRIODXSettingsDetail("change-email");
    });
    // =========================================================
    // ACCOUNT PRIVACY
    // =========================================================
document
    .getElementById("accountPrivacyButton")
    ?.addEventListener("click", async () => {

        const settings =
            await ensureUserSettings();

        if (!settings) {
            return;
        }

       const choice =
    await showPATRIODXInput(
        "Account Privacy",
        "Choose: public, followers, or private.<br><br>" +
        "Current: " +
        settings.account_privacy
    );

if (!choice) {
    return;
}
        const value =
            choice.trim().toLowerCase();

        if (
            ![
                "public",
                "followers",
                "private"
            ].includes(value)
        ) {

            showPATRIODXToast(
                "Please enter public, followers, or private.",
                "warning"
            );

            return;
        }

        if (
            await saveSetting(
                "account_privacy",
                value
            )
        ) {

            document
                .getElementById(
                    "accountPrivacyButton"
                )
                .textContent =
                "Account Privacy: " +
                value;

        }

    });

    // =========================================================
    // MESSAGE PRIVACY
    // =========================================================

    document
    .getElementById("messagePrivacyButton")
    ?.addEventListener("click", async () => {

        const settings =
            await ensureUserSettings();

        if (!settings) {
            return;
        }

   const choice =
    await showPATRIODXInput(
        "Message Privacy",
        "Choose: everyone, followers, or nobody.<br><br>" +
        "Current: " +
        settings.message_privacy
    );

if (!choice) {
    return;
}
        const value =
            choice.trim().toLowerCase();

        if (
            ![
                "everyone",
                "followers",
                "nobody"
            ].includes(value)
        ) {

            showPATRIODXToast(
                "Please enter everyone, followers, or nobody.",
                "warning"
            );

            return;
        }

        if (
            await saveSetting(
                "message_privacy",
                value
            )
        ) {

            document
                .getElementById(
                    "messagePrivacyButton"
                )
                .textContent =
                "Message Privacy: " +
                value;

        }

    });

    // =========================================================
    // MENTION PRIVACY
    // =========================================================

  document
    .getElementById("mentionPrivacyButton")
    ?.addEventListener("click", async () => {

        const settings =
            await ensureUserSettings();

        if (!settings) {
            return;
        }

      const choice =
    await showPATRIODXInput(
        "Mention Privacy",
        "Choose: everyone, followers, or nobody.<br><br>" +
        "Current: " +
        settings.mention_privacy
    );

if (!choice) {
    return;
}

        const value =
            choice.trim().toLowerCase();

        if (
            ![
                "everyone",
                "followers",
                "nobody"
            ].includes(value)
        ) {

            showPATRIODXToast(
                "Please enter everyone, followers, or nobody.",
                "warning"
            );

            return;
        }

        if (
            await saveSetting(
                "mention_privacy",
                value
            )
        ) {

            document
                .getElementById(
                    "mentionPrivacyButton"
                )
                .textContent =
                "Mention Privacy: " +
                value;

        }

    });
    // =========================================================
    // TAG PRIVACY
    // =========================================================
document
    .getElementById("tagPrivacyButton")
    ?.addEventListener("click", async () => {

        const settings =
            await ensureUserSettings();

        if (!settings) {
            return;
        }

      const choice =
    await showPATRIODXInput(
        "Tag Privacy",
        "Choose: everyone, followers, or nobody.<br><br>" +
        "Current: " +
        settings.tag_privacy
    );

if (!choice) {
    return;
}
        const value =
            choice.trim().toLowerCase();

        if (
            ![
                "everyone",
                "followers",
                "nobody"
            ].includes(value)
        ) {

            showPATRIODXToast(
                "Please enter everyone, followers, or nobody.",
                "warning"
            );

            return;
        }

        if (
            await saveSetting(
                "tag_privacy",
                value
            )
        ) {

            document
                .getElementById(
                    "tagPrivacyButton"
                )
                .textContent =
                "Tag Privacy: " +
                value;

        }

    });


    // =========================================================
    // SOCIAL
    // =========================================================

   document
    .getElementById("followersButton")
    ?.addEventListener("click", () => {

        navigatePATRIODX("profile");

    });


document
    .getElementById("blockedUsersButton")
    ?.addEventListener("click", () => {
        openBlockedUsersManager();
    });


document
    .getElementById("inviteFriendsButton")
    ?.addEventListener("click", async () => {

        const inviteText =
            "Join me on PATRIODX — Run your business smarter.";

        if (
            navigator.share &&
            typeof navigator.share === "function"
        ) {

            try {

                await navigator.share({
                    title: "PATRIODX",
                    text: inviteText,
                    url: window.location.origin
                });

            } catch (error) {

                if (
                    error.name !== "AbortError"
                ) {

                    console.error(error);

                }

            }

        } else {

            showPATRIODXToast(
                inviteText,
                "info"
            );

        }

    });


// =========================================================
// CROSS-POSTING
// =========================================================

document
    .getElementById("crosspostingButton")
    ?.addEventListener("click", async () => {

        const settings =
            await ensureUserSettings();

        if (!settings) {
            return;
        }

        const newValue =
            !Boolean(
                settings.crossposting_enabled
            );

        if (
            await saveSetting(
                "crossposting_enabled",
                newValue
            )
        ) {

            document
                .getElementById(
                    "crosspostingButton"
                )
                .textContent =
                "Cross-posting: " +
                (
                    newValue
                        ? "On"
                        : "Off"
                );

        }

    });
    // =========================================================
    // LIVESTREAM
    // =========================================================

    document
        .getElementById("livestreamButton")
        ?.addEventListener("click", async () => {

            const settings =
                await ensureUserSettings();

            if (!settings) {
                return;
            }

          const choice =
    await showPATRIODXInput(
        "Livestream Privacy",
        "Choose: everyone, followers, or private.<br><br>" +
        "Current: " +
        settings.livestream_privacy
    );

if (!choice) {
    return;
}

            const value =
                choice.trim().toLowerCase();

            if (
                ![
                    "everyone",
                    "followers",
                    "private"
                ].includes(value)
            ) {

               showPATRIODXToast(
    "Please enter everyone, followers, or private.",
    "warning"
);

                return;
            }

            if (
                await saveSetting(
                    "livestream_privacy",
                    value
                )
            ) {

                document
                    .getElementById(
                        "livestreamButton"
                    )
                    .textContent =
                    "Livestream: " +
                    value;

            }

        });


    // =========================================================
    // STORIES
    // =========================================================

    document
        .getElementById("storyPrivacyButton")
        ?.addEventListener("click", async () => {

            const settings =
                await ensureUserSettings();

            if (!settings) {
                return;
            }

           const choice =
    await showPATRIODXInput(
        "Story Privacy",
        "Choose: everyone, followers, or private.<br><br>" +
        "Current: " +
        settings.story_privacy
    );

if (!choice) {
    return;
}
            const value =
                choice.trim().toLowerCase();

          if (
    ![
        "everyone",
        "followers",
        "private"
    ].includes(value)
) {

    showPATRIODXToast(
        "Please enter everyone, followers, or private.",
        "warning"
    );

    return;
}

            if (
                await saveSetting(
                    "story_privacy",
                    value
                )
            ) {

                document
                    .getElementById(
                        "storyPrivacyButton"
                    )
                    .textContent =
                    "Story Privacy: " +
                    value;

            }

        });


    // =========================================================
    // STORY ARCHIVE
    // =========================================================

    document
        .getElementById("storyArchiveButton")
        ?.addEventListener("click", async () => {

            const settings =
                await ensureUserSettings();

            if (!settings) {
                return;
            }

            const newValue =
                !Boolean(
                    settings.story_archive_enabled
                );

            if (
                await saveSetting(
                    "story_archive_enabled",
                    newValue
                )
            ) {

                document
                    .getElementById(
                        "storyArchiveButton"
                    )
                    .textContent =
                    "Story Archive: " +
                    (
                        newValue
                            ? "On"
                            : "Off"
                    );

            }

        });


    // =========================================================
    // LANGUAGE
    // =========================================================

    const settingsLanguage =
        document.getElementById(
            "settingsLanguageSelector"
        );

    if (settingsLanguage) {

        const headerLanguage =
            document.getElementById(
                "languageSelector"
            );

        if (headerLanguage) {

            settingsLanguage.value =
                headerLanguage.value;

        }

        settingsLanguage.addEventListener(
            "change",
            () => {

                const language =
                    settingsLanguage.value;

                if (headerLanguage) {

                    headerLanguage.value =
                        language;

                    headerLanguage.dispatchEvent(
                        new Event("change")
                    );

                }

            }
        );

    }


    // =========================================================
    // NOTIFICATIONS
    // =========================================================

    document
        .getElementById(
            "notificationSettingsButton"
        )
        ?.addEventListener(
            "click",
            async () => {

                const settings =
                    await ensureUserSettings();

                if (!settings) {
                    return;
                }

                const newValue =
                    !Boolean(
                        settings.notification_enabled
                    );

                if (
                    await saveSetting(
                        "notification_enabled",
                        newValue
                    )
                ) {

                    document
                        .getElementById(
                            "notificationSettingsButton"
                        )
                        .textContent =
                        "Notifications: " +
                        (
                            newValue
                                ? "On"
                                : "Off"
                        );

                }

            }
        );


    // =========================================================
    // HELP & SUPPORT
    // =========================================================

    document
        .getElementById("reportProblemButton")
        ?.addEventListener("click", () => {

            navigatePATRIODX("contact");

        });


    document
        .getElementById("helpCenterButton")
        ?.addEventListener("click", () => {

            navigatePATRIODX("contact");

        });


    // =========================================================
    // LOAD SAVED SETTINGS
    // =========================================================

    (async () => {

        const settings =
            await ensureUserSettings();

        if (!settings) {
            return;
        }


        const accountPrivacy =
            document.getElementById(
                "accountPrivacyButton"
            );

        if (accountPrivacy) {
            accountPrivacy.textContent =
                "Account Privacy: " +
                settings.account_privacy;
        }


        const messagePrivacy =
            document.getElementById(
                "messagePrivacyButton"
            );

        if (messagePrivacy) {
            messagePrivacy.textContent =
                "Message Privacy: " +
                settings.message_privacy;
        }


        const mentionPrivacy =
            document.getElementById(
                "mentionPrivacyButton"
            );

        if (mentionPrivacy) {
            mentionPrivacy.textContent =
                "Mention Privacy: " +
                settings.mention_privacy;
        }


        const tagPrivacy =
            document.getElementById(
                "tagPrivacyButton"
            );

        if (tagPrivacy) {
            tagPrivacy.textContent =
                "Tag Privacy: " +
                settings.tag_privacy;
        }


        const crossposting =
            document.getElementById(
                "crosspostingButton"
            );

        if (crossposting) {
            crossposting.textContent =
                "Cross-posting: " +
                (
                    settings.crossposting_enabled
                        ? "On"
                        : "Off"
                );
        }


        const livestream =
            document.getElementById(
                "livestreamButton"
            );

        if (livestream) {
            livestream.textContent =
                "Livestream: " +
                settings.livestream_privacy;
        }


        const storyPrivacy =
            document.getElementById(
                "storyPrivacyButton"
            );

        if (storyPrivacy) {
            storyPrivacy.textContent =
                "Story Privacy: " +
                settings.story_privacy;
        }


        const storyArchive =
            document.getElementById(
                "storyArchiveButton"
            );

        if (storyArchive) {
            storyArchive.textContent =
                "Story Archive: " +
                (
                    settings.story_archive_enabled
                        ? "On"
                        : "Off"
                );
        }


        const notifications =
            document.getElementById(
                "notificationSettingsButton"
            );

        if (notifications) {
            notifications.textContent =
                "Notifications: " +
                (
                    settings.notification_enabled
                        ? "On"
                        : "Off"
                );
        }

    })();


    // =========================================================
    // PLAN USAGE
    // =========================================================

if (typeof updateAccountUI === "function") {
    updateAccountUI();
}

}
// =========================================================
// FORM EVENTS
// =========================================================

function setupForms() {

    document
        .getElementById(
            "productForm"
        )
        ?.addEventListener(
            "submit",
            saveProduct
        );

    document
        .getElementById(
            "customerForm"
        )
        ?.addEventListener(
            "submit",
            saveCustomer
        );

    document
        .getElementById(
            "saleForm"
        )
        ?.addEventListener(
            "submit",
            saveSale
        );

    document
        .getElementById(
            "invoiceForm"
        )
        ?.addEventListener(
            "submit",
            saveInvoice
        );

    document
        .getElementById(
            "saleProduct"
        )
        ?.addEventListener(
            "change",
            updateSaleTotal
        );

    document
        .getElementById(
            "saleQuantity"
        )
        ?.addEventListener(
            "input",
            updateSaleTotal
        );

    document
        .getElementById(
            "invoiceProduct"
        )
        ?.addEventListener(
            "change",
            updateInvoiceTotal
        );

    document
        .getElementById(
            "invoiceQuantity"
        )
        ?.addEventListener(
            "input",
            updateInvoiceTotal
        );

    document
        .getElementById(
            "invoiceDiscount"
        )
        ?.addEventListener(
            "input",
            updateInvoiceTotal
        );

    document
        .getElementById(
            "invoiceTax"
        )
        ?.addEventListener(
            "input",
            updateInvoiceTotal
        );
}

/* =========================================================
   SOCIAL COMMENTS REALTIME
========================================================= */

function setupSocialCommentsRealtime() {

    if (
        !supabaseClient ||
        !currentUser
    ) {
        return;
    }

    supabaseClient
        .channel("patriodx-social-comments")
        .on(
            "postgres_changes",
            {
                event: "INSERT",
                schema: "public",
                table: "comments"
            },
            function(payload) {

                const newComment =
                    payload.new;

                if (!newComment?.post_id) {
                    return;
                }

                const commentsList =
                    document.getElementById(
                        `comments-list-${newComment.post_id}`
                    );

                if (!commentsList) {
                    return;
                }

                loadSocialComments(
                    newComment.post_id
                );
            }
        )
        .subscribe();
}
// =========================================================
// START PATRIODX
// =========================================================
function hidePATRIODXSplash() {
    const splash = document.getElementById("patriodxSplash");

    if (!splash) {
        document.body.classList.remove("patriodx-splash-active");
        return;
    }

    splash.classList.add("is-hidden");

    setTimeout(() => {
        splash.remove();
        document.body.classList.remove("patriodx-splash-active");
    }, 500);
}
// =========================================================
// PATRIODX — REALTIME STORY FEED UPDATES
// =========================================================

let patriodxStoryFeedChannel = null;
let patriodxStoryFeedRefreshTimer = null;
let patriodxStoryFeedRefreshPending = false;

function setupPATRIODXStoryFeedRealtime() {

    if (!currentUser || !supabaseClient) return;

    if (patriodxStoryFeedChannel) {
        supabaseClient.removeChannel(patriodxStoryFeedChannel);
        patriodxStoryFeedChannel = null;
    }

    patriodxStoryFeedChannel = supabaseClient
        .channel(`patriodx-story-feed-${currentUser.id}`)
        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "stories"
            },
            () => {

                clearTimeout(patriodxStoryFeedRefreshTimer);

                patriodxStoryFeedRefreshTimer = setTimeout(() => {

                    const viewer = document.getElementById(
                        "patriodxStoryViewer"
                    );

                    if (viewer && viewer.style.display === "flex") {
                        patriodxStoryFeedRefreshPending = true;
                        return;
                    }

                    loadPATRIODXStories().catch(error => {
                        console.error(
                            "Story feed realtime refresh failed:",
                            error
                        );
                    });

                }, 400);
            }
        )
        .subscribe(status => {

            if (
                status === "CHANNEL_ERROR" ||
                status === "TIMED_OUT"
            ) {
                console.error(
                    "Story feed realtime subscription failed:",
                    status
                );
            }
        });
}
async function startPATRIODX() {

    const authenticated =
        await loadUser();

       if (!authenticated) return;

    await loadData();
    updatePlanUsage();
   await window.loadMyProfile();

  // Load stories and activate live story updates.
await loadPATRIODXStories();
setupPATRIODXStoryFeedRealtime();
setupPATRIODXOwnStoryEngagementRealtime();

await setupPATRIODXGlobalPresence();
    setupNotifications();
    loadPlan();

    setupSearch();

   setupDarkMode();
setupPATRIODXTextSize();

setupModalBehavior();

    setupForms();
setupSettingsActivity();
setupSocialCommentsRealtime();
const settingsLogoutButton =
    document.getElementById(
        "settingsLogoutButton"
    );

if (settingsLogoutButton) {

    settingsLogoutButton.addEventListener(
        "click",
        logoutUser
    );
}
    const addAccountButton =
    document.getElementById(
        "addAccountButton"
    );

if (addAccountButton) {

    addAccountButton.addEventListener(
        "click",
        function() {

            window.location.href =
                "auth.html";

        }
    );
}
  renderAll();
await loadHomePosts();

// Restore a public profile after refresh.
const sharedProfileId = new URLSearchParams(
    window.location.search
).get("profile");

let savedPublicProfileId = null;

try {
    savedPublicProfileId = sessionStorage.getItem(
        "patriodxViewedPublicProfileId"
    );
} catch (error) {
    console.warn("Could not read viewed profile:", error);
}

if (sharedProfileId) {
    await loadPublicProfile(sharedProfileId);
} else if (
    savedPublicProfileId &&
    savedPublicProfileId !== String(currentUser.id)
) {
    await loadPublicProfile(savedPublicProfileId);
} else if (
    savedPublicProfileId === String(currentUser.id)
) {
    sessionStorage.removeItem(
        "patriodxViewedPublicProfileId"
    );
}

console.log(
    "PATRIODX connected successfully."
);
}
// =========================================================
// LOGOUT
// =========================================================
async function logoutUser() {

    const button = document.getElementById("settingsLogoutButton");
    const originalContent = button?.innerHTML;

    if (button) {
        button.disabled = true;
        button.textContent = "Logging out...";
    }

    const { error } = await supabaseClient.auth.signOut();

    if (error) {

        console.error(error);

        showPATRIODXToast(
            "Could not log out. Please try again.",
            "error"
        );

        if (button) {
            button.disabled = false;
            button.innerHTML = originalContent;
        }

        return;
    }

    window.location.href = "auth.html";
}
// =========================================================
// PRODUCT MODAL — RESTORE MISSING FUNCTIONS
// =========================================================
function openProductModal(productIdToEdit = null) {
    const modal = document.getElementById("productModal");
    const form = document.getElementById("productForm");
    const title = document.getElementById("productModalTitle");
    const productIdField = document.getElementById("productId");

    if (!modal) {
        console.error("PATRIODX: Product modal was not found.");
        return;
    }

    if (form) {
        form.reset();
    }

    if (productIdField) {
        productIdField.value = "";
    }

    const costPriceField =
        document.getElementById("productCostPrice");

   if (!productIdToEdit) {
    if (title) {
        title.textContent = "Add Product";
    }

    if (costPriceField) {
        costPriceField.value = "";
    }

    // Publish new products to the Marketplace by default.
    const publishCheckbox =
        document.getElementById("productPublish");

    if (publishCheckbox) {
        publishCheckbox.checked = true;
    }

    modal.style.display = "flex";
    return;
}

    const product = products.find(
        item => String(item.id) === String(productIdToEdit)
    );

    if (!product) {
        showPATRIODXToast(
            "Could not find this product. Please refresh and try again.",
            "error"
        );
        return;
    }

    if (productIdField) {
        productIdField.value = product.id;
    }

    document.getElementById("productName").value =
        product.name || "";

    document.getElementById("productPrice").value =
        product.price ?? "";

    document.getElementById("productStock").value =
        product.stock ?? "";
document.getElementById("productDescription").value =
    product.description || "";

document.getElementById("productCategory").value =
    product.category || "";

document.getElementById("productImageUrl").value =
    product.image_url || "";

document.getElementById("productPublish").checked =
    product.is_published === true;
    if (costPriceField) {
        costPriceField.value =
            product.cost_price ?? "";
    }

    if (title) {
        title.textContent = "Edit Product";
    }

    modal.style.display = "flex";
}
function closeProductModal() {
    const modal = document.getElementById("productModal");

    if (modal) {
        modal.style.display = "none";
    }
}
// =========================================================
// MAKE HTML ONCLICK FUNCTIONS GLOBAL
// =========================================================

window.scrollToSection =
    scrollToSection;

window.openProductModal =
    openProductModal;

window.closeProductModal =
    closeProductModal;

window.deleteProduct =
    deleteProduct;

window.openCustomerModal =
    openCustomerModal;

window.closeCustomerModal =
    closeCustomerModal;

window.deleteCustomer =
    deleteCustomer;

window.openSaleModal =
    openSaleModal;

window.closeSaleModal =
    closeSaleModal;

window.deleteSale =
    deleteSale;

window.openInvoiceModal =
    openInvoiceModal;

window.closeInvoiceModal =
    closeInvoiceModal;

window.closeInvoiceViewModal =
    closeInvoiceViewModal;

window.toggleInvoiceStatus =
    toggleInvoiceStatus;

window.deleteInvoice =
    deleteInvoice;

window.viewInvoice =
    viewInvoice;

window.sendContactMessage =
    sendContactMessage;

window.exportBusinessData =
    exportBusinessData;

window.importBusinessData =
    importBusinessData;

window.resetBusinessData =
    resetBusinessData;

window.startProPlan =
    startProPlan;

window.startBusinessPlan =
    startBusinessPlan;

window.logoutUser =
    logoutUser;
window.changePassword =
    changePassword;

window.deleteAccount =
    deleteAccount;

// =========================================================
// START
// =========================================================

document.addEventListener(
    "DOMContentLoaded",
    startPATRIODX
);
/* =========================================================
   PATRIODX AI
========================================================= */

const aiForm = document.getElementById("aiForm");
const aiInput = document.getElementById("aiInput");
const aiMessages = document.getElementById("aiMessages");
const aiSendButton = document.getElementById("aiSendButton");


function addAIMessage(message, type = "bot") {

    const messageDiv = document.createElement("div");

    messageDiv.className =
        type === "user"
            ? "ai-message ai-message-user"
            : "ai-message ai-message-bot";

    if (type === "user") {

        messageDiv.innerHTML = `
            <strong>You</strong>
           <p>${safe(message)}</p>
        `;

    } else {

        messageDiv.innerHTML = `
            <strong>
    <i data-lucide="sparkles"></i>
    PATRIODX AI
</strong>
            <p>${safe(message)}</p>
        `;

    }

    aiMessages.appendChild(messageDiv);

    aiMessages.scrollTop =
        aiMessages.scrollHeight;
}


if (aiForm) {

    aiForm.addEventListener("submit", async function (event) {

        event.preventDefault();

        const message =
            aiInput.value.trim();

        if (!message) {
            return;
        }


        /* Show user's message */

        addAIMessage(
            message,
            "user"
        );


        /* Clear input */

        aiInput.value = "";


        /* Disable button */

        aiSendButton.disabled = true;
        aiSendButton.textContent = "Thinking...";


        /* Temporary loading message */

        const loadingDiv =
            document.createElement("div");

        loadingDiv.className =
            "ai-message ai-message-bot";

        loadingDiv.innerHTML = `
           <strong>
    <i data-lucide="sparkles"></i>
    PATRIODX AI
</strong>
            <p>Thinking...</p>
        `;

        aiMessages.appendChild(
            loadingDiv
        );


        try {

            /*
             * Get the current Supabase session.
             */

            const {
                data: sessionData
            } =
                await supabaseClient.auth.getSession();


            const session =
                sessionData?.session;


            if (!session) {

                throw new Error(
                    "Please log in to use PATRIODX AI."
                );

            }


            /*
             * Send business data to our
             * secure server endpoint.
             */

            const response =
                await fetch(
                  "https://businessos-wine-eight.vercel.app/api/ai",
                    {
                        method: "POST",

                        headers: {

                            "Content-Type":
                                "application/json",

                            "Authorization":
                                `Bearer ${session.access_token}`

                        },

                        body:
                            JSON.stringify({

                                message:

                                    message,

                                business: {

                                    businessName:
                                        typeof businessName !== "undefined"
                                            ? businessName
                                            : "",

                                    plan:
                                        typeof currentPlan !== "undefined"
                                            ? currentPlan
                                            : "Free",

                                    products:
                                        typeof products !== "undefined"
                                            ? products
                                            : [],

                                    customers:
                                        typeof customers !== "undefined"
                                            ? customers
                                            : [],

                                    sales:
                                        typeof sales !== "undefined"
                                            ? sales
                                            : [],

                                    invoices:
                                        typeof invoices !== "undefined"
                                            ? invoices
                                            : []

                                }

                            })

                    }

                );


            const result =
                await response.json();


            if (!response.ok ||
                !result.status) {

                throw new Error(
                    result.error ||
                    "PATRIODX AI request failed."
                );

            }


            /*
             * Remove loading message.
             */

            loadingDiv.remove();


            /*
             * Display AI response.
             */

            addAIMessage(
                result.answer,
                "bot"
            );


        } catch (error) {

            console.error(
                "PATRIODX AI error:",
                error
            );


            loadingDiv.remove();


            addAIMessage(
                error.message ||
                "Something went wrong while contacting PATRIODX AI.",
                "bot"
            );


        } finally {

            aiSendButton.disabled =
                false;

            aiSendButton.textContent =
                "Ask AI";

            aiInput.focus();

        }

    });

}
/* =========================================================
   PATRIODX SOCIAL 2.0
========================================================= */

const socialPostForm =
    document.getElementById("socialPostForm");

const socialFeed =
    document.getElementById("socialFeed");
/* =========================================================
   PATRIODX — DOUBLE-TAP IMAGE TO LIKE
========================================================= */

let patriodxLastImageTap = {
    time: 0,
    wrapper: null
};

function showPATRIODXDoubleTapHeart(wrapper) {
    if (!wrapper) return;

    const heart = document.createElement("div");

    heart.className = "patriodx-double-tap-heart";

    heart.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>
        </svg>
    `;

    wrapper.appendChild(heart);

    setTimeout(() => heart.remove(), 750);
}
/* =========================================================
   PATRIODX — PROFILE IMAGE DOUBLE-TAP LIKE
   Own profile + public profiles only
========================================================= */
function setupPATRIODXProfileImageDoubleTap(card, postId, openThisPost) {
    if (!card || !postId || typeof openThisPost !== "function") return;

    let lastImage = null;
    let lastTapTime = 0;
    let openTimer = null;

    function handleImageTap(event) {
        const image = event.target.closest("img.social-post-image");

        if (!image || !card.contains(image)) return;

        if (event.target.closest("button, a")) return;

        event.preventDefault();
        event.stopPropagation();

        const now = Date.now();

        const isDoubleTap =
            lastImage === image &&
            now - lastTapTime <= 350;

        if (isDoubleTap) {
            clearTimeout(openTimer);

            lastImage = null;
            lastTapTime = 0;

            let wrapper = image.closest(".patriodx-double-tap-media");

            if (!wrapper) {
                wrapper = document.createElement("div");
                wrapper.className = "patriodx-double-tap-media";

                image.parentNode.insertBefore(wrapper, image);
                wrapper.appendChild(image);
            }

            showPATRIODXDoubleTapHeart(wrapper);

            const likeButton = card.querySelector(
                `.social-like-button[data-post-id="${postId}"]`
            );

            if (likeButton && !likeButton.classList.contains("liked")) {
                likeSocialPost(postId);
            }

            return;
        }

        clearTimeout(openTimer);

        lastImage = image;
        lastTapTime = now;

        openTimer = setTimeout(() => {
            lastImage = null;
            lastTapTime = 0;
            openThisPost();
        }, 350);
    }

    card.addEventListener("pointerup", handleImageTap, true);
}
function handlePATRIODXImageDoubleTap(event) {
    const image = event.target.closest(
        ".social-post-image"
    );

    if (!image || !socialFeed.contains(image)) return;

    const wrapper = image.closest(".social-media-wrapper");

    const post = image.closest(".social-post-card");

    if (!wrapper || !post) return;

    const now = Date.now();

    const isDoubleTap =
        patriodxLastImageTap.wrapper === wrapper &&
        now - patriodxLastImageTap.time < 350;

    patriodxLastImageTap = {
        time: now,
        wrapper: isDoubleTap ? null : wrapper
    };

    if (!isDoubleTap) return;

    patriodxLastImageTap.time = 0;

    showPATRIODXDoubleTapHeart(wrapper);

    const likeButton = post.querySelector(
        ".social-like-button"
    );

       if (
        likeButton &&
        !likeButton.classList.contains("liked")
    ) {
        const originalPostId =
            post.dataset.postViewId ||
            post.id.replace("social-post-", "");

        likeSocialPost(originalPostId);
    }
}

// Mobile double-tap
socialFeed?.addEventListener(
    "pointerup",
    event => {
        if (event.pointerType === "touch") {
            handlePATRIODXImageDoubleTap(event);
        }
    }
);

// Desktop double-click
socialFeed?.addEventListener(
    "dblclick",
    handlePATRIODXImageDoubleTap
);
const socialImageInput =
    document.getElementById("socialImageInput");

const socialVideoInput =
    document.getElementById("socialVideoInput");

const socialMediaPreview =
    document.getElementById("socialMediaPreview");

let selectedSocialFile = null;


/* =========================================================
   MEDIA PREVIEW
========================================================= */

function showSocialMediaPreview(file) {

    if (!socialMediaPreview) return;

    if (!file) {

        socialMediaPreview.innerHTML = "";
        socialMediaPreview.style.display = "none";

        return;
    }

    selectedSocialFile = file;

    const fileUrl =
        URL.createObjectURL(file);


    if (file.type.startsWith("image/")) {

        socialMediaPreview.innerHTML = `
            <div class="social-preview-container">

                <img
                    src="${fileUrl}"
                    class="social-preview-image"
                    alt="Selected photo"
                >

                <div class="social-preview-info">
                    <i data-lucide="image"></i> ${safe(file.name)}
                </div>

                <button
                    type="button"
                    class="social-remove-media"
                    onclick="clearSocialMedia()"
                >
                    Remove
                </button>

            </div>
        `;

    } else if (file.type.startsWith("video/")) {

        socialMediaPreview.innerHTML = `
            <div class="social-preview-container">

                <video
                    src="${fileUrl}"
                    class="social-preview-video"
                    controls
                ></video>

                <div class="social-preview-info">
                    <strong>
                        <i data-lucide="video"></i> ${safe(file.name)}
                    </strong>
                </div>

                <button
                    type="button"
                    class="social-remove-media"
                    onclick="clearSocialMedia()"
                >
                    Remove
                </button>

            </div>
        `;
    }


    socialMediaPreview.style.display = "block";

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
/* =========================================================
   IMAGE SELECTED
========================================================= */

if (socialImageInput) {

    socialImageInput.addEventListener(
        "change",
        function () {

            const file =
                this.files?.[0];

            if (!file) {
                return;
            }

            if (!file.type.startsWith("image/")) {

                showPATRIODXToast(
                    "Please select an image file.",
                    "warning"
                );

                this.value = "";

                return;
            }

            if (file.size > 10 * 1024 * 1024) {

                showPATRIODXToast(
                    "Photo must be smaller than 10 MB.",
                    "warning"
                );

                this.value = "";

                return;
            }

            if (socialVideoInput) {
                socialVideoInput.value = "";
            }

            showSocialMediaPreview(file);

        }
    );
}

/* =========================================================
   VIDEO SELECTED
========================================================= */
if (socialVideoInput) {

    socialVideoInput.addEventListener(
        "change",
        function () {

            const file =
                this.files?.[0];

            if (!file) return;


            if (!file.type.startsWith("video/")) {

                showPATRIODXToast(
                    "Please select a video file.",
                    "warning"
                );

                this.value = "";

                return;
            }


            if (file.size > 50 * 1024 * 1024) {

                showPATRIODXToast(
                    "Video must be smaller than 50 MB.",
                    "warning"
                );

                this.value = "";

                return;
            }


            if (socialImageInput) {
                socialImageInput.value = "";
            }


            showSocialMediaPreview(file);
        }
    );
}
/* =========================================================
   CLEAR MEDIA
========================================================= */

function clearSocialMedia() {

    selectedSocialFile = null;


    if (socialImageInput) {
        socialImageInput.value = "";
    }


    if (socialVideoInput) {
        socialVideoInput.value = "";
    }


    if (socialMediaPreview) {

        socialMediaPreview.innerHTML = "";

        socialMediaPreview.style.display =
            "none";
    }
}


/* =========================================================
   UPLOAD MEDIA
========================================================= */

async function uploadSocialMedia(file) {

    if (!file || !currentUser) {
        return null;
    }


    const extension =
        file.name
            .split(".")
            .pop()
            .toLowerCase();


    const fileName =
        `${crypto.randomUUID()}.${extension}`;


    const filePath =
        `${currentUser.id}/${fileName}`;


    const { error } =
        await supabaseClient
            .storage
            .from("patriodx-media")
            .upload(
                filePath,
                file,
                {
                    cacheControl: "3600",
                    upsert: false
                }
            );


    if (error) {

        console.error(
            "Media upload error:",
            error
        );

        throw error;
    }


    const { data } =
        supabaseClient
            .storage
            .from("patriodx-media")
            .getPublicUrl(filePath);


    return data.publicUrl;
}
// ==========================================
// PATRIODX SHARED COMMENTS SHEET
// ==========================================

let patriodxActiveCommentPostId = null;

async function openPATRIODXComments(postId) {
    if (!postId) return;

    const sheet = document.getElementById("patriodxCommentsSheet");
    const list = document.getElementById("patriodxCommentsList");

    if (!sheet || !list) return;
    // Forward mobile comment profile taps to the existing
    // post-viewer profile navigation handler.
    if (!list.dataset.profileNavigationForwarderBound) {
        list.dataset.profileNavigationForwarderBound = "true";

        const forwardProfileClick = function (event) {
            const clickedLink = event.target.closest(
                "[data-profile-user-id]"
            );

            if (!clickedLink || !list.contains(clickedLink)) return;

            const userId = clickedLink.dataset.profileUserId;
            if (!userId) return;

            event.preventDefault();
            event.stopPropagation();

            const sourceComments = document.getElementById(
                "profilePostViewerComments"
            );

            if (!sourceComments) return;

            const sourceLink = Array.from(
                sourceComments.querySelectorAll("[data-profile-user-id]")
            ).find(link =>
                link.dataset.profileUserId === userId &&
                link.className === clickedLink.className
            );

            sourceLink?.click();
        };

        list.addEventListener("click", forwardProfileClick);

        list.addEventListener("keydown", function (event) {
            if (
                event.key === "Enter" ||
                event.key === " "
            ) {
                if (
                    event.target.closest("[data-profile-user-id]") &&
                    list.contains(event.target)
                ) {
                    event.preventDefault();
                    forwardProfileClick(event);
                }
            }
        });
    }
    const commentAvatar = document.getElementById("patriodxCommentAvatar");
    const sourceAvatar = document.getElementById("socialCreateAvatar");

    if (commentAvatar && sourceAvatar) {
        commentAvatar.innerHTML = sourceAvatar.innerHTML;
    }

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    // Preserve the previous page's scroll state only on first opening.
    if (!sheet.classList.contains("is-open")) {
        window.patriodxCommentsPreviousOverflow =
            document.body.style.overflow;

        window.patriodxCommentsPreviousRootOverflow =
            document.documentElement.style.overflow;
    }

    patriodxActiveCommentPostId = postId;
    window.currentProfileViewerPostId = postId;
        // Give mobile comments their own Back step.
    const postViewer = document.getElementById("profilePostViewer");
    const reelsViewer = document.getElementById("patriodxReelsViewer");

const postViewerOpen = Boolean(
    postViewer &&
    postViewer.getAttribute("aria-hidden") !== "true"
);

const reelsViewerOpen = Boolean(
    reelsViewer &&
    reelsViewer.getAttribute("aria-hidden") !== "true"
);

if (
    window.matchMedia("(max-width: 768px)").matches &&
    (postViewerOpen || reelsViewerOpen) &&
    !window.patriodxCommentsHistoryEntryActive
) {
        history.pushState(
            {
                ...(history.state || {}),
                patriodxCommentsSheet: true
            },
            "",
            window.location.href
        );

        window.patriodxCommentsHistoryEntryActive = true;
    }

    sheet.classList.remove("is-expanded", "keyboard-open");
    sheet.classList.add("is-open");
    sheet.setAttribute("aria-hidden", "false");

    document.body.classList.add("patriodx-comments-active");
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const panel = sheet.querySelector(".patriodx-comments-panel");

    if (panel) {
        panel.style.removeProperty("height");
        panel.style.removeProperty("top");
        panel.style.removeProperty("bottom");
        panel.style.transform = "";
    }

    list.scrollTop = 0;
    list.innerHTML = `
        <p class="patriodx-comments-loading">
            Loading comments...
        </p>
    `;

    try {
       const loaded = await refreshProfilePostViewer(postId, {
    commentsOnly: true,
    forceRefresh: true
});

if (loaded === false) {
    throw new Error(
        "The comments request was superseded. Please reopen comments."
    );
}
        if (String(patriodxActiveCommentPostId) !== String(postId)) {
            return;
        }

        const existingComments = document.getElementById(
            "profilePostViewerComments"
        );

        if (!existingComments) {
            throw new Error("Existing comment renderer is unavailable.");
        }

        list.replaceChildren(
            ...Array.from(existingComments.childNodes).map(node =>
                node.cloneNode(true)
            )
        );

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
} catch (error) {
    // Ignore errors from an older post request.
    if (
        String(patriodxActiveCommentPostId) !== String(postId) ||
        !sheet.classList.contains("is-open")
    ) {
        return;
    }

    console.error("Shared comments loading failed:", error);
    list.textContent = "Could not load comments. Please try again.";
}
}

function closePATRIODXComments(options = {}) {
    const sheet = document.getElementById("patriodxCommentsSheet");

    if (!sheet || !sheet.classList.contains("is-open")) return;

    // Manual close must consume the comments history entry.
    if (
        window.patriodxCommentsHistoryEntryActive &&
        options.fromPopState !== true
    ) {
        history.back();
        return;
    }

    // Browser Back has already consumed this entry.
    window.patriodxCommentsHistoryEntryActive = false;

    const input = document.getElementById("patriodxCommentInput");
    const panel = sheet.querySelector(".patriodx-comments-panel");

    if (input && document.activeElement === input) {
        input.blur();
    }

    sheet.classList.remove(
        "is-open",
        "is-expanded",
        "keyboard-open"
    );

    sheet.setAttribute("aria-hidden", "true");

    patriodxActiveCommentPostId = null;

    if (panel) {
        panel.style.removeProperty("height");
        panel.style.removeProperty("top");
        panel.style.removeProperty("bottom");
        panel.style.removeProperty("transform");
        panel.style.removeProperty("transition");
    }

    document.body.classList.remove("patriodx-comments-active");

    document.body.style.overflow =
        window.patriodxCommentsPreviousOverflow || "";

    document.documentElement.style.overflow =
        window.patriodxCommentsPreviousRootOverflow || "";

    window.patriodxCommentsPreviousOverflow = undefined;
    window.patriodxCommentsPreviousRootOverflow = undefined;
}
// Keep the mobile comments sheet synchronized with
// the profile viewer's refreshed comment renderer.
function capturePATRIODXCommentScroll(container) {
    if (!container) return null;

    const commentRows = Array.from(
        container.querySelectorAll(".social-comment[data-comment-id]")
    );

    const anchorId = window.patriodxCommentScrollAnchorId;

    let row = anchorId
        ? commentRows.find(
            item => String(item.dataset.commentId) === String(anchorId)
        )
        : null;

    if (!row) {
        const containerRect = container.getBoundingClientRect();

        row = commentRows.find(item => {
            const rect = item.getBoundingClientRect();

            return (
                rect.bottom > containerRect.top &&
                rect.top < containerRect.bottom
            );
        });
    }

    return {
        scrollTop: container.scrollTop,
        commentId: row?.dataset.commentId || null,
        offset: row
            ? row.getBoundingClientRect().top -
              container.getBoundingClientRect().top
            : null
    };
}

function restorePATRIODXCommentScroll(container, state) {
    if (!container || !state) return;

    requestAnimationFrame(() => {
        if (state.commentId) {
            const row = Array.from(
                container.querySelectorAll(".social-comment[data-comment-id]")
            ).find(
                item => String(item.dataset.commentId) ===
                    String(state.commentId)
            );

            if (row && state.offset !== null) {
                const newOffset =
                    row.getBoundingClientRect().top -
                    container.getBoundingClientRect().top;

                container.scrollTop += newOffset - state.offset;
                return;
            }
        }

        container.scrollTop = state.scrollTop;
    });
}
async function refreshPATRIODXCommentsSurface(postId) {
    const commentsSheetList = document.getElementById(
    "patriodxCommentsList"
);

const sheetScrollState = capturePATRIODXCommentScroll(
    commentsSheetList
);
  await refreshProfilePostViewer(postId, {
    commentsOnly: true,
    forceRefresh: true
});
    if (
        String(patriodxActiveCommentPostId) !==
        String(postId)
    ) {
        return;
    }

    const source = document.getElementById(
        "profilePostViewerComments"
    );

    const target = document.getElementById(
        "patriodxCommentsList"
    );

    if (!source || !target) return;

    target.replaceChildren(
        ...Array.from(source.childNodes).map(node =>
            node.cloneNode(true)
        )
    );
restorePATRIODXCommentScroll(
    target,
    sheetScrollState
);
    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
// ==========================================
// COMMENTS SHEET INTERACTIONS
// ==========================================

function setupPATRIODXCommentsSheet() {
    const sheet = document.getElementById("patriodxCommentsSheet");
    const input = document.getElementById("patriodxCommentInput");
    const form = document.getElementById("patriodxCommentsForm");

    if (!sheet || !input || !form) {
        console.error("PATRIODX comments sheet elements are missing.");
        return;
    }

    // Prevent duplicate event listeners.
    if (sheet.dataset.initialized === "true") return;
    sheet.dataset.initialized = "true";

    // Close button and backdrop.
    sheet.addEventListener("click", function(event) {
        const target = event.target;

        if (
            target instanceof Element &&
            target.closest("[data-comments-close]")
        ) {
            event.preventDefault();
            closePATRIODXComments();
        }
    });
// Keep the comments sheet aligned with the visible mobile viewport.
const panel = sheet.querySelector(".patriodx-comments-panel");

function syncCommentsKeyboardLayout() {
    if (!sheet.classList.contains("is-open") || !panel) return;

    const viewport = window.visualViewport;

    const keyboardVisible = viewport
        ? viewport.height < window.innerHeight * 0.85
        : document.activeElement === input;

    sheet.classList.toggle("keyboard-open", keyboardVisible);

    if (keyboardVisible && viewport) {
        panel.style.height = `${viewport.height}px`;
        panel.style.top = `${viewport.offsetTop}px`;
        panel.style.bottom = "auto";
    } else {
        panel.style.removeProperty("height");
        panel.style.removeProperty("top");
        panel.style.removeProperty("bottom");
    }
}

input.addEventListener("focus", function() {
    sheet.classList.add("keyboard-open");

    requestAnimationFrame(syncCommentsKeyboardLayout);
});

input.addEventListener("blur", function() {
    setTimeout(syncCommentsKeyboardLayout, 150);
});

if (window.visualViewport) {
    window.visualViewport.addEventListener(
        "resize",
        syncCommentsKeyboardLayout
    );

    window.visualViewport.addEventListener(
        "scroll",
        syncCommentsKeyboardLayout
    );
}
    // Shared comment submission.
   // Fast shared comment submission.
form.addEventListener("submit", async function(event) {
    event.preventDefault();

    const postId = patriodxActiveCommentPostId;
    const content = input.value.trim();
    const button = form.querySelector('button[type="submit"]');

    if (!currentUser) {
        showPATRIODXToast(
            "Please sign in before commenting.",
            "warning"
        );
        return;
    }

    if (!postId || !content || !button) return;

    const originalText = button.textContent;
    button.disabled = true;

    try {
        const savedComment = await createPATRIODXComment(
            postId,
            content
        );

        if (!savedComment) {
            throw new Error("The comment could not be saved.");
        }

        input.value = "";

        // Keep the sheet open and refresh its contents in the background.
        void refreshPATRIODXCommentsSurface(postId).catch(error => {
            console.error("Could not refresh comments:", error);
        });

// Update both surfaces with one count lookup.
void refreshBothPostStats(postId);

        input.focus();

        showPATRIODXToast("Comment posted.", "success");

    } catch (error) {
        console.error("Comment submission failed:", error);

        showPATRIODXToast(
            error.message || "Could not add your comment.",
            "error"
        );
    } finally {
        button.disabled = false;
        button.textContent = originalText;
    }
});
// Controlled Instagram-style comments sheet dragging.
// Resize the panel while keeping its bottom edge anchored.
const handle = sheet.querySelector(".patriodx-comments-handle-area");
const header = sheet.querySelector(".patriodx-comments-header");
const dragSurfaces = [handle, header].filter(Boolean);

if (dragSurfaces.length && panel) {
    let startY = null;
    let currentY = null;
    let startHeight = 0;
    let dragging = false;
    let dragStartExpanded = false;
    let activePointerId = null;

    dragSurfaces.forEach(surface => {
        surface.style.touchAction = "none";
    });

    const getViewportHeight = () =>
        window.visualViewport?.height || window.innerHeight;

    function clearDragSizing() {
        panel.style.removeProperty("height");
        panel.style.removeProperty("top");
        panel.style.removeProperty("bottom");
        panel.style.removeProperty("transform");
    }

    dragSurfaces.forEach(surface => {
        surface.addEventListener("pointerdown", function(event) {
            if (
                !window.matchMedia("(max-width: 768px)").matches ||
                sheet.classList.contains("keyboard-open") ||
                !event.isPrimary ||
                (event.pointerType === "mouse" && event.button !== 0) ||
                event.target.closest("button, input, textarea, a")
            ) {
                return;
            }

            const rect = panel.getBoundingClientRect();

            startY = event.clientY;
            currentY = event.clientY;
            startHeight = rect.height;
            dragging = true;
            dragStartExpanded = sheet.classList.contains("is-expanded");
            activePointerId = event.pointerId;

            panel.style.setProperty("transition", "none");
            panel.style.setProperty("top", "auto", "important");
            panel.style.setProperty("bottom", "0px", "important");
            panel.style.setProperty(
                "height",
                `${startHeight}px`,
                "important"
            );

            try {
                surface.setPointerCapture(event.pointerId);
            } catch (error) {
                console.warn("Comments drag capture failed:", error);
            }

            event.preventDefault();
        });

        surface.addEventListener("pointermove", function(event) {
            if (
                !dragging ||
                startY === null ||
                event.pointerId !== activePointerId
            ) {
                return;
            }

            currentY = event.clientY;

            const distance = currentY - startY;
            const viewportHeight = getViewportHeight();
            const minimumHeight = Math.min(
                180,
                viewportHeight * 0.28
            );

            const nextHeight = Math.max(
                minimumHeight,
                Math.min(viewportHeight, startHeight - distance)
            );

            // The bottom remains anchored; only the top edge moves.
            panel.style.setProperty(
                "height",
                `${nextHeight}px`,
                "important"
            );

            event.preventDefault();
        });
    });

    function finishCommentsDrag(event) {
        if (
            !dragging ||
            startY === null ||
            (event && event.pointerId !== activePointerId)
        ) {
            return;
        }

        const distance = currentY - startY;

        dragging = false;
        startY = null;
        currentY = null;
        activePointerId = null;

        panel.style.setProperty(
            "transition",
            "height 0.25s ease, top 0.25s ease, border-radius 0.25s ease"
        );

        clearDragSizing();

        if (distance < -65) {
            sheet.classList.add("is-expanded");
        } else if (distance > 65) {
            if (dragStartExpanded) {
                sheet.classList.remove("is-expanded");
            } else {
                closePATRIODXComments();
            }
        }

        window.setTimeout(() => {
            if (!dragging && panel.isConnected) {
                panel.style.removeProperty("transition");
            }
        }, 280);
    }

    dragSurfaces.forEach(surface => {
        surface.addEventListener("pointerup", finishCommentsDrag);
        surface.addEventListener("pointercancel", finishCommentsDrag);
        surface.addEventListener("lostpointercapture", finishCommentsDrag);
    });
}
}
// Wait until index.html has created the comments sheet.
if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        setupPATRIODXCommentsSheet,
        { once: true }
    );
} else {
    setupPATRIODXCommentsSheet();
}
/* =========================================================
GET POST COUNTS
========================================================= */
async function getSocialCounts(postId) {
    if (!postId) {
        return {
            likes: 0,
            comments: 0
        };
    }

    const { data, error } = await supabaseClient.rpc(
        "get_social_post_counts",
        {
            p_post_id: postId
        }
    );

    if (error) {
        throw error;
    }

    const counts = Array.isArray(data) ? data[0] : data;

    return {
        likes: Number(counts?.likes ?? 0),
        comments: Number(counts?.comments ?? 0)
    };
}
async function getSocialCountsBatch(postIds) {
    const uniquePostIds = [
        ...new Set(
            (postIds || []).filter(Boolean).map(String)
        )
    ];

    if (!uniquePostIds.length) {
        return new Map();
    }

    const { data, error } = await supabaseClient.rpc(
        "get_social_post_counts_batch",
        {
            p_post_ids: uniquePostIds
        }
    );

    if (error) throw error;

    const countsMap = new Map();

    (data || []).forEach(row => {
        countsMap.set(String(row.post_id), {
            likes: Number(row.likes ?? 0),
            comments: Number(row.comments ?? 0)
        });
    });

    return countsMap;
}
/* =========================================================
   CHECK IF CURRENT USER LIKED A POST
========================================================= */

async function hasLikedSocialPost(postId) {
    if (!currentUser) {
        return false;
    }

    const { data, error } = await supabaseClient
        .from("post_likes")
        .select("id")
        .eq("post_id", postId)
        .eq("user_id", currentUser.id)
        .maybeSingle();

    if (error) {
        console.error("Could not check post like:", error);
        throw error;
    }

    return Boolean(data);
}
async function getLikedSocialPostIds(postIds) {
    if (!currentUser || !postIds?.length) {
        return new Set();
    }

    const uniquePostIds = [...new Set(postIds.map(String))];

    const { data, error } = await supabaseClient
        .from("post_likes")
        .select("post_id")
        .eq("user_id", currentUser.id)
        .in("post_id", uniquePostIds);

    if (error) {
        console.error("Could not load liked posts:", error);
        throw error;
    }

    return new Set(
        (data || []).map(item => String(item.post_id))
    );
}
/* =========================================================
   PATRIODX — POST REPOST SYSTEM
========================================================= */

const patriodxPendingPostReposts = new Set();

function formatPATRIODXCount(value) {
    const number = Number(value);

    if (!Number.isFinite(number)) return "0";

    const absolute = Math.abs(number);
    const sign = number < 0 ? "-" : "";

    if (absolute < 1000) {
        return String(Math.trunc(number));
    }

    let divisor;
    let suffix;

    if (absolute >= 1e9) {
        divisor = 1e9;
        suffix = "B";
    } else if (absolute >= 1e6) {
        divisor = 1e6;
        suffix = "M";
    } else {
        divisor = 1e3;
        suffix = "K";
    }

    const rounded = Math.round((absolute / divisor) * 10) / 10;

    return sign + String(rounded) + suffix;
}
async function getPostRepostState(postIds) {
    const ids = [
        ...new Set((postIds || []).filter(Boolean).map(String))
    ];

    const result = {
        counts: new Map(),
        repostedIds: new Set()
    };

    if (!ids.length) return result;

    const { data, error } = await supabaseClient
        .from("post_reposts")
        .select("post_id, user_id")
        .in("post_id", ids);

    if (error) throw error;

    (data || []).forEach(row => {
        const postId = String(row.post_id);

        result.counts.set(
            postId,
            (result.counts.get(postId) || 0) + 1
        );

        if (
            currentUser &&
            row.user_id === currentUser.id
        ) {
            result.repostedIds.add(postId);
        }
    });

    return result;
}

async function refreshPostRepostButtons(postIds) {
    const ids = [
        ...new Set((postIds || []).filter(Boolean).map(String))
    ];

    if (!ids.length) return;

    try {
        const state = await getPostRepostState(ids);

        document.querySelectorAll(
            "[data-post-repost-button]"
        ).forEach(button => {
            const postId = String(button.dataset.postId || "");

            if (!ids.includes(postId)) return;

            const count = state.counts.get(postId) || 0;
            const reposted = state.repostedIds.has(postId);

            button.dataset.reposted = String(reposted);
            button.classList.toggle("is-reposted", reposted);
            button.setAttribute(
                "aria-pressed",
                String(reposted)
            );

            button.setAttribute(
                "aria-label",
                reposted ? "Undo repost" : "Repost"
            );

            button.title = reposted
                ? "Undo repost"
                : "Repost";

                   let repostIcon = button.querySelector(
    '[data-lucide="repeat-2"]'
);

            if (!repostIcon) {
                repostIcon = document.createElement("i");
                repostIcon.setAttribute("data-lucide", "repeat-2");
                button.prepend(repostIcon);
            }

            let countElement = button.querySelector(
                ".social-repost-count"
            );

            if (!countElement) {
                countElement = document.createElement("span");
                countElement.className = "social-repost-count";
                button.appendChild(countElement);
            }

            countElement.textContent = count > 0
                ? String(count)
                : "";
        });

        if (window.lucide) {
            window.lucide.createIcons();
        }

    } catch (error) {
        console.error("Could not refresh reposts:", error);
    }
}

async function togglePostRepost(postId) {
    if (!currentUser) {
        showPATRIODXToast(
            "Please log in to repost.",
            "warning"
        );
        return;
    }

    if (
        !postId ||
        patriodxPendingPostReposts.has(String(postId))
    ) {
        return;
    }

    postId = String(postId);
    patriodxPendingPostReposts.add(postId);

    const buttons = [
        ...document.querySelectorAll("[data-post-repost-button]")
    ].filter(button => button.dataset.postId === postId);

    buttons.forEach(button => {
        button.disabled = true;
    });

    try {
        const { data: existing, error: lookupError } =
            await supabaseClient
                .from("post_reposts")
                .select("id")
                .eq("post_id", postId)
                .eq("user_id", currentUser.id)
                .maybeSingle();

        if (lookupError) throw lookupError;

        if (existing) {
            const { error } = await supabaseClient
                .from("post_reposts")
                .delete()
                .eq("post_id", postId)
                .eq("user_id", currentUser.id);

            if (error) throw error;

            showPATRIODXToast(
                "Repost removed.",
                "success"
            );

              } else {

            const {
                data: originalPost,
                error: postError
            } = await supabaseClient
                .from("posts")
                .select("user_id")
                .eq("id", postId)
                .maybeSingle();

            if (postError) throw postError;

            if (!originalPost) {
                throw new Error("Original post not found.");
            }

            const { error } = await supabaseClient
                .from("post_reposts")
                .insert({
                    post_id: postId,
                    user_id: currentUser.id
                });

            if (error) throw error;

            if (originalPost.user_id !== currentUser.id) {

                const {
                    error: notificationError
                } = await supabaseClient.rpc(
                    "create_patriodx_notification",
                    {
                        p_recipient_id: originalPost.user_id,
                        p_type: "repost",
                        p_activity_id: postId
                    }
                );

                if (notificationError) {
                    console.error(
                        "Repost notification failed:",
                        notificationError
                    );
                }
            }

            showPATRIODXToast(
                "Post reposted.",
                "success"
            );
        }

    await refreshPostRepostButtons([postId]);

// Refresh Social so repost activity appears immediately.
if (typeof loadSocialPosts === "function") {
    void loadSocialPosts(false);
}

    } catch (error) {
        console.error("Post repost error:", error);

        showPATRIODXToast(
            "Could not update repost. Please try again.",
            "error"
        );

    } finally {
        patriodxPendingPostReposts.delete(postId);

        buttons.forEach(button => {
            button.disabled = false;
        });
    }
}

document.addEventListener("click", function (event) {
    const button = event.target.closest(
        "[data-post-repost-button]"
    );

    if (!button) return;

    event.preventDefault();
    event.stopPropagation();

    togglePostRepost(button.dataset.postId);
});
/* =========================================================
   PATRIODX — LOAD PROFILE REPOSTS
========================================================= */

async function loadProfileReposts(
    profileUserId,
    targetContainerId,
    repostingProfile,
    isPublicProfile = false
) {
    const container = document.getElementById(
        targetContainerId
    );

    if (!container || !profileUserId) return;

    container.innerHTML = `
        <div class="social-empty-state">
            <p>Loading reposts...</p>
        </div>
    `;

    try {
        const { data: repostRows, error: repostError } =
            await supabaseClient
                .from("post_reposts")
                .select("post_id, user_id, created_at")
                .eq("user_id", profileUserId)
                .order("created_at", { ascending: false });

        if (repostError) throw repostError;

        if (!repostRows || !repostRows.length) {
            container.innerHTML = `
                <div class="social-empty-state">
                    <div><i data-lucide="repeat-2"></i></div>
                    <h3>No reposts yet</h3>
                    <p>Reposts will appear here.</p>
                </div>
            `;

            if (window.lucide) window.lucide.createIcons();
            return;
        }

        const postIds = [
            ...new Set(repostRows.map(row => String(row.post_id)))
        ];

        const { data: fetchedPosts, error: postsError } =
            await supabaseClient
                .from("posts")
                .select("*")
                .in("id", postIds);

        if (postsError) throw postsError;

        const postMap = new Map(
            (fetchedPosts || []).map(post => [
                String(post.id),
                post
            ])
        );

        // Preserve the original repost order.
        const repostedPosts = repostRows
            .map(row => ({
                repost: row,
                post: postMap.get(String(row.post_id))
            }))
            .filter(item => item.post);

        if (!repostedPosts.length) {
            container.innerHTML = `
                <div class="social-empty-state">
                    <h3>No available reposts</h3>
                    <p>The original posts are no longer available.</p>
                </div>
            `;
            return;
        }

        const originalUserIds = [
            ...new Set(
                repostedPosts
                    .map(item => item.post.user_id)
                    .filter(Boolean)
            )
        ];

        const { data: authors, error: authorsError } =
            await supabaseClient
                .from("profiles")
                .select(`
                    id,
                    username,
                    display_name,
                    avatar_url,
                    is_verified,
                    is_owner,
                    verification_expires_at
                `)
                .in("id", originalUserIds);

        if (authorsError) throw authorsError;

        const authorMap = new Map(
            (authors || []).map(author => [
                String(author.id),
                author
            ])
        );

        const visiblePostIds = repostedPosts.map(
            item => String(item.post.id)
        );

        const [countsMap, likedIds] = await Promise.all([
            getSocialCountsBatch(visiblePostIds),
            getLikedSocialPostIds(visiblePostIds)
        ]);

              let ownerProfile = repostingProfile;

        if (!ownerProfile && profileUserId) {
            const { data: fetchedOwner, error: ownerError } =
                await supabaseClient
                    .from("profiles")
                    .select("id, username, display_name")
                    .eq("id", profileUserId)
                    .maybeSingle();

            if (ownerError) throw ownerError;

            ownerProfile = fetchedOwner;
        }

        const ownerName =
            ownerProfile?.display_name ||
            ownerProfile?.username ||
            "PATRIODX User";
        container.innerHTML = repostedPosts.map(item => {
            const post = item.post;
            const author = authorMap.get(String(post.user_id)) || {};

            const postId = escapeHTML(String(post.id));

            const authorName = escapeHTML(
                author.display_name ||
                author.username ||
                "PATRIODX User"
            );

            const username = author.username
                ? "@" + escapeHTML(
                    author.username.replace(/^@/, "")
                )
                : "";

            const avatar = author.avatar_url
                ? `
                    <img
                        src="${escapeHTML(author.avatar_url)}"
                        alt="Profile"
                        loading="lazy"
                    >
                `
                : '<i data-lucide="user"></i>';

            const counts = countsMap.get(String(post.id)) || {
                likes: 0,
                comments: 0
            };

            const liked = likedIds.has(String(post.id));

            const image = post.image_url
                ? `
                    <img
                        src="${escapeHTML(post.image_url)}"
                        class="social-post-image"
                        alt="Post image"
                        loading="lazy"
                    >
                `
                : "";

            const video = post.video_url
                ? `
                    <div class="social-media-wrapper">
                        <video
                            src="${escapeHTML(post.video_url)}"
                            class="social-post-video"
                            controls
                            muted
                            playsinline
                            loop
                            preload="metadata"
                        ></video>
                    </div>
                `
                : "";

            return `
               <article
    class="social-post-card"
    data-profile-repost-card
    data-post-id="${postId}"
    data-post-view-id="${postId}"
                    data-profile-post-media="${
                        post.image_url || post.video_url
                            ? "true"
                            : "false"
                    }"
                >

                    <div class="social-post-reposted-by">
                        <i data-lucide="repeat-2"></i>
                        Reposted by ${escapeHTML(ownerName)}
                    </div>

                    <div class="social-post-header">

                        <div class="social-post-avatar">
                            ${avatar}
                        </div>

                        <div>
                            <div class="social-post-author">
                                ${authorName}
                                ${
                                    typeof getPATRIODXBadge === "function"
                                        ? getPATRIODXBadge(author)
                                        : ""
                                }
                            </div>

                            <div class="social-post-username">
                                ${username}
                            </div>

                            <div class="social-post-date">
                                ${formatDate(post.created_at)}
                            </div>
                        </div>
                    </div>

                    ${
                        post.content
                            ? `
                                <div class="social-post-content">
                                    ${renderClickableMentions(post.content)}
                                </div>
                            `
                            : ""
                    }

                    ${image}
                    ${video}

                <div class="social-post-actions-bar">

    <button
        type="button"
        class="social-action-button social-like-button profile-own-like-button ${liked ? "liked" : ""}"
        data-post-id="${postId}"
        aria-label="${liked ? "Unlike post" : "Like post"}"
    >
        <i data-lucide="heart"></i>
        <span class="social-action-count" data-action-count="likes">${formatPATRIODXCount(counts.likes)}</span>
        <span class="social-action-label">${liked ? "Liked" : "Like"}</span>
    </button>

    <button
        type="button"
        class="social-action-button social-repost-button"
        data-post-repost-button
        data-post-id="${postId}"
        aria-label="Repost"
        aria-pressed="false"
        title="Repost"
    >
        <i data-lucide="repeat-2"></i>
        <span>Repost</span>
    </button>

    <button
        type="button"
        class="social-action-button profile-own-comment-button"
        data-post-id="${postId}"
    >
        <i data-lucide="message-circle"></i>
        <span class="social-action-count" data-action-count="comments">${formatPATRIODXCount(counts.comments)}</span>
        <span class="social-action-label">Comment</span>
    </button>

    <button
        type="button"
        class="social-action-button"
        onclick="shareSocialPost('${postId}')"
    >
        <i data-lucide="share-2"></i>
        <span>Share</span>
    </button>

</div>
                </article>
            `;
        }).join("");

        if (window.lucide) {
            window.lucide.createIcons();
        }

        void refreshPostRepostButtons(visiblePostIds);

        // Open the original post, not the reposting user's post.
        container.querySelectorAll(
            "[data-profile-repost-card]"
        ).forEach(card => {
            const post = postMap.get(card.dataset.postId);

            if (!post) return;

            const author = authorMap.get(
                String(post.user_id)
            ) || {};

            function openOriginalPost() {
                openProfilePostViewer({
                    postId: post.id,
                    imageUrl: post.image_url || "",
                    videoUrl: post.video_url || "",
                    author:
                        author.display_name ||
                        author.username ||
                        "PATRIODX User",
                    authorProfile: author,
                    profileUserId: author.id,
                    isPublicProfilePost: true,
                    caption: post.content || "",
                    createdAt: post.created_at || null,
                    sourceSection: "profile"
                });
            }

            card.style.cursor = "pointer";
card.tabIndex = 0;
card.setAttribute("aria-label", "Open original post");

card.addEventListener("click", event => {
    if (event.target.closest("video, button, a")) {
        return;
    }

                openOriginalPost();
            });

            card.addEventListener("keydown", event => {
                if (
                    event.target === card &&
                    (event.key === "Enter" || event.key === " ")
                ) {
                    event.preventDefault();
                    openOriginalPost();
                }
            });
        });

    } catch (error) {
        console.error("Could not load profile reposts:", error);

        container.innerHTML = `
            <div class="social-empty-state">
                <h3>Could not load reposts</h3>
                <p>Please try again.</p>
            </div>
        `;
    }
}
/* =========================================================
   LOAD SOCIAL POSTS
========================================================= */

function setupSocialFeedTabs() {

    const latestButton =
        document.getElementById("socialFeedLatestButton");

    const followingButton =
        document.getElementById("socialFeedFollowingButton");

    if (!latestButton || !followingButton) {
        return;
    }

    if (latestButton.dataset.feedTabsReady === "true") {
        return;
    }

    latestButton.dataset.feedTabsReady = "true";

    latestButton.addEventListener("click", async () => {

        socialFeedMode = "latest";

        latestButton.classList.add("active");
        followingButton.classList.remove("active");

        await loadSocialPosts();
    });

    followingButton.addEventListener("click", async () => {

        socialFeedMode = "following";

        followingButton.classList.add("active");
        latestButton.classList.remove("active");

        await loadSocialPosts();
    });
}

let patriodxStoryViewerStories = [];
let patriodxStoryViewerIndex = 0;
let patriodxStoryViewerTimer = null;
let patriodxStoryProgressDuration = 0;
let patriodxStoryProgressStartedAt = 0;
let patriodxStoryProgressRemaining = 0;
let patriodxStoryProgressPaused = false;

async function loadPATRIODXStories() {

    const storiesContainer =
        document.getElementById("socialOtherStories");

    if (!storiesContainer || !currentUser) {
        return;
    }

    try {

        const { data: stories, error } = await supabaseClient
    .from("stories")
    .select("*")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", {
        ascending: false
    });

           if (error) {
            throw error;
        }

        // AUTOMATIC STORY EXPIRATION
        clearTimeout(window.patriodxStoryExpiryTimer);

        if (stories && stories.length > 0) {

            const expiryTimes = stories
                .map(story => new Date(story.expires_at).getTime())
                .filter(time => Number.isFinite(time) && time > Date.now());

            if (expiryTimes.length > 0) {

                const nextExpiry = Math.min(...expiryTimes);

                window.patriodxStoryExpiryTimer = setTimeout(() => {

                    const viewer = document.getElementById(
                        "patriodxStoryViewer"
                    );

                    if (viewer && viewer.style.display === "flex") {
                        patriodxStoryFeedRefreshPending = true;
                        return;
                    }

                    loadPATRIODXStories().catch(error => {
                        console.error(
                            "Automatic story expiration refresh failed:",
                            error
                        );
                    });

                }, Math.max(0, nextExpiry - Date.now()) + 100);
            }
        }

       storiesContainer.innerHTML = "";

patriodxStoryViewerStories = [];
patriodxStoryViewerIndex = 0;

// YOUR STORY — ALWAYS FIRST
const yourStoryButton =
    document.getElementById("yourStoryButton");

const yourStoryAdd =
    yourStoryButton?.querySelector(".social-story-add");

if (yourStoryButton) {

    yourStoryButton.removeAttribute("onclick");

    yourStoryButton.classList.remove(
        "story-unviewed",
        "story-viewed"
    );

    yourStoryButton.onclick = function () {

        const ownStoryIndex =
            patriodxStoryViewerStories.findIndex(
                story => story.user_id === currentUser.id
            );

        if (ownStoryIndex !== -1) {
            openPATRIODXStoryViewer(ownStoryIndex);
        } else {
            openAddStoryModal();
        }
    };
}

if (yourStoryAdd && yourStoryAdd.dataset.ready !== "true") {

    yourStoryAdd.dataset.ready = "true";

    yourStoryAdd.addEventListener("click", function (event) {
        event.stopPropagation();
        openAddStoryModal();
    });
}

if (!stories || stories.length === 0) {
    return;
}
        const userIds = [
            ...new Set(
                stories.map(
                    story => story.user_id
                )
            )
        ];

       const { data: profiles, error: profileError } =
    await supabaseClient
        .from("profiles")
        .select(
            "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
        )
        .in(
            "id",
            userIds
        );

        if (profileError) {
            throw profileError;
        }

        const profileMap = {};

        (profiles || []).forEach(profile => {
            profileMap[profile.id] = profile;
        });
const viewedStoryIds = new Set();

if (currentUser) {
    const { data: views, error: viewsError } = await supabaseClient
        .from("story_views")
        .select("story_id")
        .eq("viewer_id", currentUser.id);

    if (viewsError) {
        console.error("Could not load viewed stories:", viewsError);
    } else {
        (views || []).forEach(view => {
            viewedStoryIds.add(view.story_id);
        });
    }
}
        stories.forEach(story => {

            const profile =
                profileMap[story.user_id];

            if (!profile) {
                return;
            }

            const name =
                profile.display_name ||
                profile.username ||
                "PATRIODX User";

            const storyData = {
                ...story,
                profile: profile,
                name: name
            };
patriodxStoryViewerStories.push(
    storyData
);

// Keep own stories in the viewer data,
// but never add them to the other-users list.
if (story.user_id === currentUser.id) {

    if (yourStoryButton) {
        yourStoryButton.classList.add("story-unviewed");
    }

    return;
}

const storyButton =
    document.createElement("button");

storyButton.type = "button";

storyButton.className = "social-story-item";

if (currentUser && story.user_id !== currentUser.id) {
    storyButton.classList.add(
        viewedStoryIds.has(story.id)
            ? "story-viewed"
            : "story-unviewed"
    );
}

            const avatar =
                document.createElement("span");

            avatar.className =
                "social-story-avatar";

            if (profile.avatar_url) {

                const image =
                    document.createElement("img");

                image.src =
                    profile.avatar_url;

                image.alt = name;

                avatar.appendChild(image);

            } else {

                avatar.textContent =
                    name
                        .charAt(0)
                        .toUpperCase();
            }

            const nameElement =
    document.createElement("strong");

nameElement.textContent = name;

if (typeof getPATRIODXBadge === "function") {
    nameElement.insertAdjacentHTML(
        "beforeend",
        getPATRIODXBadge(profile)
    );
}

storyButton.appendChild(avatar);
storyButton.appendChild(nameElement);

            const storyIndex =
                patriodxStoryViewerStories.length - 1;

            storyButton.addEventListener(
                "click",
                function () {

                    openPATRIODXStoryViewer(
                        storyIndex
                    );

                }
            );

            storiesContainer.appendChild(
                storyButton
            );

        });

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        console.log(
            "PATRIODX stories loaded:",
            patriodxStoryViewerStories.length
        );

    } catch (error) {

        console.error(
            "PATRIODX stories error:",
            error
        );

    }
}


/* =========================================================
   PATRIODX STORY VIEWER
========================================================= */
async function recordPATRIODXStoryView(story) {

    if (!currentUser || !story) {
        return;
    }

    if (story.user_id === currentUser.id) {
        return;
    }

    try {

        // Check whether this viewer has already viewed this story.
        const { data: existingView, error: checkError } =
            await supabaseClient
                .from("story_views")
                .select("id")
                .eq("story_id", story.id)
                .eq("viewer_id", currentUser.id)
                .maybeSingle();

        if (checkError) {
            console.error(
                "Could not check existing story view:",
                checkError
            );
            return;
        }

        // Do not insert an existing view.
        if (existingView) {
            return;
        }

     const [
    { data: authData, error: authError },
    { data: blockedResult, error: blockedError },
    { data: storyRecord, error: storyError }
] = await Promise.all([
    supabaseClient.auth.getUser(),

    supabaseClient.rpc(
        "is_story_blocked_for_current_user",
        { target_story_id: story.id }
    ),

    supabaseClient
        .from("stories")
        .select("id, user_id, expires_at")
        .eq("id", story.id)
        .maybeSingle()
]);

console.log("STORY VIEW DIAGNOSTICS:", {
    currentUserId: currentUser.id,
    authenticatedUserId: authData?.user?.id,
    authError,
    storyId: story.id,
    storyRecord,
    storyError,
    blockedResult,
    blockedError
});

const { error } =
    await supabaseClient
        .from("story_views")
        .insert({
            story_id: story.id,
            viewer_id: currentUser.id
        });

        if (error && error.code !== "23505") {
            console.error(
                "Could not record story view:",
                error
            );
        }

    } catch (error) {

        console.error(
            "Story view error:",
            error
        );

    }
}
/* =========================================================
   PATRIODX — STORY VIEWER LIST
========================================================= */

async function setupPATRIODXStoryViewers(story) {

    const viewer = document.getElementById(
        "patriodxStoryViewer"
    );

    if (!viewer || !story || !currentUser) return;

    let controls = document.getElementById(
        "storyViewerInsights"
    );

    if (!controls) {

        controls = document.createElement("div");
        controls.id = "storyViewerInsights";
        controls.className = "story-viewer-insights";

        const button = document.createElement("button");
        button.type = "button";
        button.id = "storyViewerViewsButton";
        button.className = "story-viewer-views-button";

        const panel = document.createElement("div");
        panel.id = "storyViewerViewsPanel";
        panel.className = "story-viewer-views-panel";
        panel.hidden = true;

        const heading = document.createElement("div");
        heading.className = "story-viewer-views-heading";

        const title = document.createElement("strong");
        title.textContent = "Story viewers";

        const close = document.createElement("button");
        close.type = "button";
        close.setAttribute("aria-label", "Close viewers");
        close.innerHTML = '<i data-lucide="x"></i>';

        close.addEventListener("click", () => {
            panel.hidden = true;
            resumePATRIODXStoryProgress();
        });

        heading.append(title, close);

        const list = document.createElement("div");
        list.id = "storyViewerViewsList";
        list.className = "story-viewer-views-list";

        panel.append(heading, list);
        controls.append(button, panel);
        viewer.appendChild(controls);

        button.addEventListener("click", async () => {

            if (panel.hidden) {
                panel.hidden = false;
                pausePATRIODXStoryProgress();
                await loadPATRIODXStoryViewers(
                    button.dataset.storyId
                );
            } else {
                panel.hidden = true;
                resumePATRIODXStoryProgress();
            }

        });
    }

    const button = document.getElementById(
        "storyViewerViewsButton"
    );

    const panel = document.getElementById(
        "storyViewerViewsPanel"
    );

    const list = document.getElementById(
        "storyViewerViewsList"
    );

    if (!button || !panel || !list) return;

    panel.hidden = true;
    list.innerHTML = "";

    const isOwner = story.user_id === currentUser.id;

    controls.style.display = isOwner ? "block" : "none";

    if (!isOwner) return;

  button.dataset.storyId = story.id;

button.innerHTML =
    '<i data-lucide="eye"></i><span class="story-view-count">...</span>';

const { count, error } = await supabaseClient
    .from("story_views")
    .select("viewer_id", {
        count: "exact",
        head: true
    })
    .eq("story_id", story.id);

if (error) {
    console.error("Could not load story viewers:", error);
    return;
}

const total = count || 0;

    button.innerHTML =
    `<i data-lucide="eye"></i><span class="story-view-count">${total.toLocaleString()}</span>`;

if (window.lucide) {
    lucide.createIcons();
}
}


/* =========================================================
   LOAD STORY VIEWERS AND THEIR PROFILES
========================================================= */

async function loadPATRIODXStoryViewers(storyId) {

    const list = document.getElementById(
        "storyViewerViewsList"
    );

    if (!list || !storyId) return;

    list.innerHTML = `
        <div class="story-viewers-loading">
            Loading viewers...
        </div>
    `;

    const { data: views, error } = await supabaseClient
        .from("story_views")
        .select("viewer_id")
        .eq("story_id", storyId);

    if (error) {
        console.error("Story viewer list error:", error);

        list.textContent = "Could not load viewers.";
        return;
    }

    const viewerIds = [
        ...new Set(
            (views || []).map(view => view.viewer_id)
        )
    ];

    if (!viewerIds.length) {
        list.innerHTML = `
            <div class="story-viewers-empty">
                Nobody has viewed this story yet.
            </div>
        `;
        return;
    }

    const { data: profiles, error: profileError } =
        await supabaseClient
            .from("profiles")
            .select(
                "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
            )
            .in("id", viewerIds);

    if (profileError) {
        console.error("Story viewer profiles error:", profileError);

        list.textContent = "Could not load viewer profiles.";
        return;
    }

    list.innerHTML = "";

    (profiles || []).forEach(profile => {

        const name =
            profile.display_name ||
            profile.username ||
            "PATRIODX User";

        const row = document.createElement("button");

        row.type = "button";
        row.className = "story-viewer-person";

        const avatar = document.createElement("span");
        avatar.className = "story-viewer-person-avatar";

        if (profile.avatar_url) {

            const image = document.createElement("img");

            image.src = profile.avatar_url;
            image.alt = name;

            avatar.appendChild(image);

        } else {

            avatar.textContent = name.charAt(0).toUpperCase();
        }

        const details = document.createElement("span");
        details.className = "story-viewer-person-details";

        const displayName = document.createElement("strong");
        displayName.textContent = name;

        const username = document.createElement("small");
        username.textContent = profile.username
            ? `@${profile.username}`
            : "PATRIODX User";

        details.append(displayName, username);

        row.append(avatar, details);

        if (typeof getPATRIODXBadge === "function") {
            displayName.insertAdjacentHTML(
                "beforeend",
                getPATRIODXBadge(profile)
            );
        }

        row.addEventListener("click", async () => {

            if (typeof loadPublicProfile !== "function") return;

            closePATRIODXStoryViewer();

            await loadPublicProfile(profile.id);

        });

        list.appendChild(row);
    });

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
let patriodxStoryViewerScrollState = null;

function openPATRIODXStoryViewer(index) {

    const viewer = document.getElementById(
        "patriodxStoryViewer"
    );

    if (!viewer || !patriodxStoryViewerStories.length) {
        return;
    }

    // Save the original page position and body styles.
    if (!patriodxStoryViewerScrollState) {

        patriodxStoryViewerScrollState = {
            scrollY: window.scrollY,

            position: document.body.style.position,
            top: document.body.style.top,
            left: document.body.style.left,
            right: document.body.style.right,
            width: document.body.style.width,
            overflow: document.body.style.overflow,

            htmlOverflow: document.documentElement.style.overflow
        };

        // Completely freeze the background page.
        document.body.style.position = "fixed";
        document.body.style.top =
            `-${patriodxStoryViewerScrollState.scrollY}px`;
        document.body.style.left = "0";
        document.body.style.right = "0";
        document.body.style.width = "100%";
        document.body.style.overflow = "hidden";

        document.documentElement.style.overflow = "hidden";
    }

    patriodxStoryViewerIndex = Math.max(
        0,
        Math.min(
            index,
            patriodxStoryViewerStories.length - 1
        )
    );

    viewer.style.display = "flex";

    renderPATRIODXStoryViewer();
}
async function renderPATRIODXStoryViewer() {

    const story =
        patriodxStoryViewerStories[
            patriodxStoryViewerIndex
        ];

    if (!story) {
        closePATRIODXStoryViewer();
        return;
    }

    const viewerContent =
        document.getElementById(
            "storyViewerContent"
        );

    const avatar =
        document.getElementById(
            "storyViewerAvatar"
        );

    const username =
        document.getElementById(
            "storyViewerUsername"
        );

    const time =
        document.getElementById(
            "storyViewerTime"
        );

    const progress =
        document.getElementById(
            "storyViewerProgress"
        );

    if (
        !viewerContent ||
        !avatar ||
        !username ||
        !time ||
        !progress
    ) {
        return;
    }

    clearTimeout(
        patriodxStoryViewerTimer
    );

    progress.style.transition = "none";
    progress.style.width = "0%";

    const profile =
        story.profile || {};

    const name =
        story.name ||
        profile.display_name ||
        profile.username ||
        "PATRIODX User";

    username.textContent = name;

if (typeof getPATRIODXBadge === "function") {
    username.insertAdjacentHTML(
        "beforeend",
        getPATRIODXBadge(profile)
    );
}

    avatar.innerHTML = "";

    if (profile.avatar_url) {

        const image =
            document.createElement("img");

        image.src =
            profile.avatar_url;

        image.alt = name;

        avatar.appendChild(image);

    } else {

        avatar.textContent =
            name
                .charAt(0)
                .toUpperCase();
    }

    time.textContent =
        formatPATRIODXStoryTime(
            story.created_at
        );

    viewerContent.innerHTML = "";

    if (
        story.media_type &&
        story.media_type
            .toLowerCase()
            .startsWith("video")
    ) {

        const video =
            document.createElement("video");

        video.src =
            story.media_url;

        video.controls = true;

        video.autoplay = true;

        video.playsInline = true;

        viewerContent.appendChild(video);

video.addEventListener("loadedmetadata", function () {
    clearTimeout(patriodxStoryViewerTimer);

    const progress = document.getElementById("storyViewerProgress");

    if (progress) {
        progress.style.transition = "none";
        progress.style.width = "0%";
    }

    function updateVideoStoryProgress() {
        if (
            !progress ||
            !Number.isFinite(video.duration) ||
            video.duration <= 0
        ) {
            return;
        }

        const percent = Math.min(
            100,
            Math.max(0, (video.currentTime / video.duration) * 100)
        );

        progress.style.transition = "none";
        progress.style.width = `${percent}%`;
    }

    video.addEventListener("timeupdate", updateVideoStoryProgress);

    video.addEventListener("ended", function () {
        if (progress) {
            progress.style.width = "100%";
        }

        showNextPATRIODXStory();
    }, { once: true });

}, { once: true });


    } else {

        const image =
            document.createElement("img");

        image.src =
            story.media_url;

        image.alt =
            "PATRIODX Story";

        viewerContent.appendChild(image);

        startPATRIODXStoryProgress(10);
    }
  await recordPATRIODXStoryView(story);

await setupPATRIODXStoryActions(story);

await setupPATRIODXStoryViewers(story);

await subscribePATRIODXStoryEngagement(story);
    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
// =========================================================
// LIVE ENGAGEMENT UPDATES FOR THE STORY OWNER
// =========================================================

function setupPATRIODXOwnStoryEngagementRealtime() {

    if (!currentUser || !supabaseClient) return;

    if (window.patriodxOwnStoryEngagementChannel) {
        supabaseClient.removeChannel(
            window.patriodxOwnStoryEngagementChannel
        );
    }

    const channel = supabaseClient
        .channel(`patriodx-own-story-engagement-${currentUser.id}`)

        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "story_views"
            },
            async payload => {

                const storyId =
                    payload.new?.story_id ||
                    payload.old?.story_id;

                const ownStory =
                    patriodxStoryViewerStories.some(
                        story =>
                            String(story.id) === String(storyId) &&
                            story.user_id === currentUser.id
                    );

                if (!ownStory) return;

                const button = document.getElementById(
                    "storyViewerViewsButton"
                );

                if (
                    button &&
                    button.dataset.storyId === String(storyId)
                ) {
                    const { count, error } = await supabaseClient
                        .from("story_views")
                        .select("viewer_id", {
                            count: "exact",
                            head: true
                        })
                        .eq("story_id", storyId);

                    if (error) {
                        console.error("Own story view update failed:", error);
                        return;
                    }

                    button.innerHTML =
                        `<i data-lucide="eye"></i><span class="story-view-count">${(count || 0).toLocaleString()}</span>`;

                    if (window.lucide) lucide.createIcons();

                    const panel = document.getElementById(
                        "storyViewerViewsPanel"
                    );

                    if (panel && !panel.hidden) {
                        await loadPATRIODXStoryViewers(storyId);
                    }
                }
            }
        )

        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "story_likes"
            },
            async payload => {

                const storyId =
                    payload.new?.story_id ||
                    payload.old?.story_id;

                const ownStory =
                    patriodxStoryViewerStories.some(
                        story =>
                            String(story.id) === String(storyId) &&
                            story.user_id === currentUser.id
                    );

                if (!ownStory) return;

                const likeCount = document.querySelector(
                    "#patriodxStoryActions .patriodx-story-like-count"
                );

                const viewer = document.getElementById(
                    "patriodxStoryViewer"
                );

                const currentStory =
                    patriodxStoryViewerStories[patriodxStoryViewerIndex];

                if (
                    likeCount &&
                    viewer?.style.display === "flex" &&
                    String(currentStory?.id) === String(storyId)
                ) {
                    const { count, error } = await supabaseClient
                        .from("story_likes")
                        .select("id", {
                            count: "exact",
                            head: true
                        })
                        .eq("story_id", storyId);

                    if (error) {
                        console.error("Own story like update failed:", error);
                        return;
                    }

                    likeCount.textContent = `${count || 0} likes`;
                }
            }
        )

        .subscribe(status => {

            if (
                status === "CHANNEL_ERROR" ||
                status === "TIMED_OUT"
            ) {
                console.error(
                    "Own story engagement subscription failed:",
                    status
                );
            }
        });

    window.patriodxOwnStoryEngagementChannel = channel;
}
/* PATRIODX — LIVE STORY ENGAGEMENT */

async function subscribePATRIODXStoryEngagement(story) {

    if (!story || !story.id || !supabaseClient) return;

    if (window.patriodxStoryEngagementChannel) {
        await supabaseClient.removeChannel(
            window.patriodxStoryEngagementChannel
        );

        window.patriodxStoryEngagementChannel = null;
    }

    const channel = supabaseClient
        .channel(`patriodx-story-${story.id}`)
         .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "story_views",
                filter: `story_id=eq.${story.id}`
            },
            async () => {

                const { count, error } = await supabaseClient
                    .from("story_views")
                    .select("viewer_id", {
                        count: "exact",
                        head: true
                    })
                    .eq("story_id", story.id);

                if (error) {
                    console.error("Live story views error:", error);
                    return;
                }

                const button = document.getElementById(
                    "storyViewerViewsButton"
                );

                if (
                    button &&
                    button.dataset.storyId === String(story.id)
                ) {
                    button.innerHTML = `
                        <i data-lucide="eye"></i>
                        <span class="story-view-count">${count || 0}</span>
                    `;

                    if (window.lucide) {
                        lucide.createIcons();
                    }
                }

                const panel = document.getElementById(
                    "storyViewerViewsPanel"
                );

                if (panel && !panel.hidden) {
                    await loadPATRIODXStoryViewers(story.id);
                }
            }
        )

        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "story_likes",
                filter: `story_id=eq.${story.id}`
            },
            async () => {

                const { count, error } = await supabaseClient
                    .from("story_likes")
                    .select("id", {
                        count: "exact",
                        head: true
                    })
                    .eq("story_id", story.id);

                if (error) {
                    console.error("Live story likes error:", error);
                    return;
                }

                const likeCount = document.querySelector(
                    "#patriodxStoryActions .patriodx-story-like-count"
                );

                if (likeCount) {
                    likeCount.textContent = `${count || 0} likes`;
                }
            }
        )

        .subscribe(status => {

            if (
                status === "CHANNEL_ERROR" ||
                status === "TIMED_OUT"
            ) {
                console.error(
                    "Story engagement subscription failed:",
                    status
                );
            }
        });

    window.patriodxStoryEngagementChannel = channel;
}
/* =========================================================
   PATRIODX STORY LIKE, REPLY AND SHARE
========================================================= */

async function setupPATRIODXStoryActions(story) {

    const viewer = document.getElementById("patriodxStoryViewer");

    if (!viewer || !story || !currentUser) return;

    let actions = document.getElementById("patriodxStoryActions");

    if (!actions) {
        actions = document.createElement("div");
        actions.id = "patriodxStoryActions";
        actions.className = "patriodx-story-actions";
        viewer.appendChild(actions);
    }

    actions.innerHTML = "";

    // LIKE
    if (story.user_id !== currentUser.id) {

        const likeButton = document.createElement("button");
        likeButton.type = "button";
        likeButton.className = "patriodx-story-like-button";
        likeButton.textContent = "♡ Like";
        likeButton.disabled = true;

        const count = document.createElement("span");
        count.className = "patriodx-story-like-count";
        count.textContent = "Loading...";

        actions.append(likeButton, count);

        try {

            const [
                { count: likeCount, error: countError },
                { data: existingLike, error: likeError }
            ] = await Promise.all([

                supabaseClient
                    .from("story_likes")
                    .select("*", { count: "exact", head: true })
                    .eq("story_id", story.id),

                supabaseClient
                    .from("story_likes")
                    .select("id")
                    .eq("story_id", story.id)
                    .eq("user_id", currentUser.id)
                    .maybeSingle()
            ]);

            if (countError) throw countError;
            if (likeError) throw likeError;

            let liked = !!existingLike;

            count.textContent = `${likeCount || 0} likes`;

            const updateButton = () => {
                likeButton.textContent = liked ? "♥ Liked" : "♡ Like";
                likeButton.classList.toggle("is-liked", liked);
            };

            updateButton();
            likeButton.disabled = false;

            likeButton.addEventListener("click", async () => {

                if (likeButton.disabled) return;

                likeButton.disabled = true;

                try {

                    if (liked) {

                        const { error } = await supabaseClient
                            .from("story_likes")
                            .delete()
                            .eq("story_id", story.id)
                            .eq("user_id", currentUser.id);

                        if (error) throw error;

                        liked = false;

                        count.textContent =
                            `${Math.max(0, (Number.parseInt(count.textContent) || 0) - 1)} likes`;

                    } else {

                        const { error } = await supabaseClient
                            .from("story_likes")
                            .insert({
                                story_id: story.id,
                                user_id: currentUser.id
                            });

                        if (error) throw error;

                        liked = true;

                        count.textContent =
                            `${(Number.parseInt(count.textContent) || 0) + 1} likes`;
                    }

                    updateButton();

                } catch (error) {

                    console.error("Story like error:", error);

                    showPATRIODXToast(
                        "Could not update story like.",
                        "error"
                    );

                } finally {
                    likeButton.disabled = false;
                }
            });

        } catch (error) {

            console.error("Could not load story likes:", error);
            count.textContent = "Likes unavailable";
        }
    }

    // REPLY
    if (story.user_id !== currentUser.id) {

        const replyForm = document.createElement("form");
        replyForm.className = "patriodx-story-reply-form";

        replyForm.innerHTML = `
            <input type="text"
                   maxlength="1000"
                   placeholder="Reply to story..."
                   aria-label="Reply to story"
                   required>

            <button type="submit">Send</button>
        `;

        replyForm.addEventListener("submit", async event => {

            event.preventDefault();

            const input = replyForm.querySelector("input");
            const button = replyForm.querySelector("button");
            const replyText = input.value.trim();

            if (!replyText) return;

            button.disabled = true;
            button.textContent = "Sending...";

            try {

                const opened = await createConversationWithUser(
                    story.user_id,
                    story.profile
                );

                if (!opened || !activeConversationId) {
                    throw new Error("Could not open conversation.");
                }

                if (!messageInput || !messageForm) {
    throw new Error("Messaging form is unavailable.");
}

// Send a normal text reply, not a shared-story card.
document.getElementById("storyViewerClose")?.click();

messageInput.value = replyText;
messageForm.requestSubmit();

            } catch (error) {

                console.error("Story reply failed:", error);

                showPATRIODXToast(
                    "Could not reply to this story.",
                    "error"
                );

                button.disabled = false;
                button.textContent = "Send";
            }
        });

        actions.appendChild(replyForm);
    }

    // SHARE
    const shareButton = document.createElement("button");

    shareButton.type = "button";
    shareButton.className = "patriodx-story-share-button";
    shareButton.textContent = "↗ Share";

    shareButton.addEventListener("click", () => {
        openPATRIODXStoryShareDialog(story);
    });

    actions.appendChild(shareButton);
}
function startPATRIODXStoryProgress(duration) {
    const progress = document.getElementById("storyViewerProgress");

    if (!progress) return;

    clearTimeout(patriodxStoryViewerTimer);

    patriodxStoryProgressDuration = duration * 1000;
    patriodxStoryProgressRemaining = duration * 1000;
    patriodxStoryProgressStartedAt = Date.now();
    patriodxStoryProgressPaused = false;

    progress.style.transition = "none";
    progress.style.width = "0%";

    requestAnimationFrame(() => {
        if (patriodxStoryProgressPaused) return;

        progress.style.transition = `width ${duration}s linear`;
        progress.style.width = "100%";
    });

    patriodxStoryViewerTimer = setTimeout(() => {
        if (!patriodxStoryProgressPaused) {
            showNextPATRIODXStory();
        }
    }, duration * 1000);
}

function pausePATRIODXStoryProgress() {
    if (patriodxStoryProgressPaused) return;

    patriodxStoryProgressPaused = true;
    clearTimeout(patriodxStoryViewerTimer);

    const progress = document.getElementById("storyViewerProgress");
    const video = document.querySelector("#storyViewerContent video");

    if (video) {
        video.pause();
        return;
    }

    if (progress) {
        const computedWidth = parseFloat(
            window.getComputedStyle(progress).width
        );
        const parentWidth = progress.parentElement?.clientWidth || 0;

        if (parentWidth > 0) {
            const percent = Math.min(
                100,
                Math.max(0, (computedWidth / parentWidth) * 100)
            );

            patriodxStoryProgressRemaining =
                patriodxStoryProgressDuration * (1 - percent / 100);

            progress.style.transition = "none";
            progress.style.width = `${percent}%`;
        }
    }
}


function resumePATRIODXStoryProgress() {
    if (!patriodxStoryProgressPaused) return;

    patriodxStoryProgressPaused = false;

    const progress = document.getElementById("storyViewerProgress");
    const video = document.querySelector("#storyViewerContent video");

    if (video) {
        video.play().catch(() => {});
        return;
    }

    if (!progress) return;

    const remaining = Math.max(0, patriodxStoryProgressRemaining);

    if (remaining <= 0) {
        showNextPATRIODXStory();
        return;
    }

    patriodxStoryProgressStartedAt = Date.now();

    requestAnimationFrame(() => {
        if (patriodxStoryProgressPaused) return;

        progress.style.transition = `width ${remaining}ms linear`;
        progress.style.width = "100%";
    });

    patriodxStoryViewerTimer = setTimeout(() => {
        if (!patriodxStoryProgressPaused) {
            showNextPATRIODXStory();
        }
    }, remaining);
}

function showPreviousPATRIODXStory() {

    const currentStory =
        patriodxStoryViewerStories[patriodxStoryViewerIndex];

    const isViewingOwnStory =
        currentStory?.user_id === currentUser.id;

    let previousIndex = patriodxStoryViewerIndex - 1;

    while (
        previousIndex >= 0 &&
        !isViewingOwnStory &&
        patriodxStoryViewerStories[previousIndex].user_id === currentUser.id
    ) {
        previousIndex--;
    }

    if (previousIndex < 0) return;

    patriodxStoryViewerIndex = previousIndex;

    renderPATRIODXStoryViewer();
}


function showNextPATRIODXStory() {

    const currentStory =
        patriodxStoryViewerStories[patriodxStoryViewerIndex];

    const isViewingOwnStory =
        currentStory?.user_id === currentUser.id;

    let nextIndex = patriodxStoryViewerIndex + 1;

    while (
        nextIndex < patriodxStoryViewerStories.length &&
        !isViewingOwnStory &&
        patriodxStoryViewerStories[nextIndex].user_id === currentUser.id
    ) {
        nextIndex++;
    }

    if (nextIndex >= patriodxStoryViewerStories.length) {

        closePATRIODXStoryViewer();

        return;
    }

    patriodxStoryViewerIndex = nextIndex;

    renderPATRIODXStoryViewer();
}

function closePATRIODXStoryViewer() {

    clearTimeout(patriodxStoryViewerTimer);

    const viewer = document.getElementById(
        "patriodxStoryViewer"
    );

    if (viewer) {
        viewer.style.display = "none";
    }

    const progress = document.getElementById(
        "storyViewerProgress"
    );

    if (progress) {
        progress.style.transition = "none";
        progress.style.width = "0%";
    }

    const viewerContent = document.getElementById(
        "storyViewerContent"
    );

    if (viewerContent) {
        viewerContent.innerHTML = "";
    }

    // Restore the exact background page state.
    if (patriodxStoryViewerScrollState) {

        const saved = patriodxStoryViewerScrollState;

        document.body.style.position = saved.position;
        document.body.style.top = saved.top;
        document.body.style.left = saved.left;
        document.body.style.right = saved.right;
        document.body.style.width = saved.width;
        document.body.style.overflow = saved.overflow;

        document.documentElement.style.overflow =
            saved.htmlOverflow;

        patriodxStoryViewerScrollState = null;

        window.scrollTo(0, saved.scrollY);
    }
        // Remove the current story's engagement subscription.
    if (window.patriodxStoryEngagementChannel) {
        supabaseClient.removeChannel(
            window.patriodxStoryEngagementChannel
        );

        window.patriodxStoryEngagementChannel = null;
    }

    // Refresh story circles if an update arrived while viewing.
    if (patriodxStoryFeedRefreshPending) {

        patriodxStoryFeedRefreshPending = false;

        setTimeout(() => {
            loadPATRIODXStories().catch(error => {
                console.error(
                    "Deferred story refresh failed:",
                    error
                );
            });
        }, 150);
    }
}
function formatPATRIODXStoryTime(
    createdAt
) {

    if (!createdAt) {
        return "Just now";
    }

    const created =
        new Date(createdAt);

    const now =
        new Date();

    const difference =
        Math.floor(
            (now - created) / 1000
        );

    if (difference < 60) {
        return "Just now";
    }

    const minutes =
        Math.floor(
            difference / 60
        );

    if (minutes < 60) {
        return (
            minutes +
            (minutes === 1
                ? " minute ago"
                : " minutes ago")
        );
    }

    const hours =
        Math.floor(
            minutes / 60
        );

    if (hours < 24) {
        return (
            hours +
            (hours === 1
                ? " hour ago"
                : " hours ago")
        );
    }

    const days =
        Math.floor(
            hours / 24
        );

    return (
        days +
        (days === 1
            ? " day ago"
            : " days ago")
    );
}


function setupPATRIODXStoryViewer() {

    const closeButton =
        document.getElementById(
            "storyViewerClose"
        );

    const previousButton =
        document.getElementById(
            "storyViewerPrevious"
        );

    const nextButton =
        document.getElementById(
            "storyViewerNext"
        );

    if (
        !closeButton ||
        !previousButton ||
        !nextButton
    ) {
        return;
    }

    if (
        closeButton.dataset.ready === "true"
    ) {
        return;
    }

    closeButton.dataset.ready = "true";
const storyContent = document.getElementById("storyViewerContent");

if (storyContent && storyContent.dataset.pauseReady !== "true") {
    storyContent.dataset.pauseReady = "true";

    let storyPointerStartX = 0;
    let storyPointerStartY = 0;
    let storyPointerStartTime = 0;

    storyContent.addEventListener("pointerdown", event => {
        if (event.target.closest("video, button, input")) return;

        storyPointerStartX = event.clientX;
        storyPointerStartY = event.clientY;
        storyPointerStartTime = Date.now();

        pausePATRIODXStoryProgress();
    });

    storyContent.addEventListener("pointerup", event => {
        if (event.target.closest("video, button, input")) {
            resumePATRIODXStoryProgress();
            return;
        }

        const deltaX = Math.abs(event.clientX - storyPointerStartX);
        const deltaY = Math.abs(event.clientY - storyPointerStartY);
        const elapsed = Date.now() - storyPointerStartTime;

        // Ignore long presses and swipes.
        if (elapsed > 300 || deltaX > 15 || deltaY > 15) {
            resumePATRIODXStoryProgress();
            return;
        }

        // Resume the current story before navigating.
        resumePATRIODXStoryProgress();

        const bounds = storyContent.getBoundingClientRect();
        const tapX = event.clientX - bounds.left;

        if (tapX < bounds.width / 2) {
            showPreviousPATRIODXStory();
        } else {
            showNextPATRIODXStory();
        }
    });

    ["pointercancel", "pointerleave"].forEach(type => {
        storyContent.addEventListener(type, () => {
            resumePATRIODXStoryProgress();
        });
    });
}
    closeButton.addEventListener(
        "click",
        function () {

            closePATRIODXStoryViewer();

        }
    );

    previousButton.addEventListener(
        "click",
        function () {

            showPreviousPATRIODXStory();

        }
    );

    nextButton.addEventListener(
        "click",
        function () {

            showNextPATRIODXStory();

        }
    );

    document.addEventListener(
        "keydown",
        function (event) {

            const viewer =
                document.getElementById(
                    "patriodxStoryViewer"
                );

            if (
                !viewer ||
                viewer.style.display === "none"
            ) {
                return;
            }

            if (event.key === "Escape") {

                closePATRIODXStoryViewer();

            }

            if (event.key === "ArrowLeft") {

                showPreviousPATRIODXStory();

            }

            if (event.key === "ArrowRight") {

                showNextPATRIODXStory();

            }

        }
    );
}
// =========================================================
// PATRIODX HOME — MARKETPLACE PRODUCTS
// =========================================================

async function loadHomeMarketplaceProducts() {
    try {
        const { data: products, error } = await supabaseClient
            .from("marketplace_products")
            .select(
                "id,business_id,name,description,category,price,image_url,in_stock,created_at"
            )
            .order("created_at", { ascending: false })
            .limit(12);

        if (error) throw error;

        const items = products || [];

        if (!items.length) return [];

        const businessIds = [
            ...new Set(items.map(p => p.business_id).filter(Boolean))
        ];

        let sellerMap = {};

        if (businessIds.length) {
            const { data: sellers, error: sellerError } =
                await supabaseClient
                    .from("marketplace_seller_profiles")
                    .select(`
                business_id,
                seller_id,
                username,
                display_name,
                avatar_url,
                is_verified,
                is_owner,
                verification_expires_at
                    `)
                    .in("business_id", businessIds);

            if (sellerError) throw sellerError;

            (sellers || []).forEach(seller => {
                sellerMap[seller.business_id] = {
                    id: seller.seller_id,
                    username: seller.username,
                    display_name: seller.display_name,
                    avatar_url: seller.avatar_url,
                    is_verified: seller.is_verified,
                    is_owner: seller.is_owner,
                    verification_expires_at:
                        seller.verification_expires_at
                };
            });
        }

        return items.map(product => ({
            ...product,
            seller: sellerMap[product.business_id] || null
        }));
    } catch (error) {
        console.error(
            "PATRIODX Home marketplace products could not load:",
            error
        );

        // Product failures must not stop social posts from loading.
        return [];
    }
}


// =========================================================
// RENDER HOME MARKETPLACE PRODUCTS
// =========================================================

function renderHomeMarketplaceProducts(products) {
    if (!products || !products.length) return "";

    const cards = products.slice(0, 3).map(product => {
        const seller = product.seller;
        const sellerName =
            seller?.display_name ||
            (seller?.username ? `@${seller.username}` : "PATRIODX Seller");

        const image = product.image_url
            ? `<img
                    class="home-marketplace-product-image"
                    src="${safe(product.image_url)}"
                    alt="${safe(product.name || "Product")}"
                    loading="lazy"
                    onerror="this.replaceWith(Object.assign(document.createElement('div'), {className:'home-marketplace-product-image home-marketplace-product-image-placeholder', textContent:'No image'}))"
               >`
            : `<div class="home-marketplace-product-image home-marketplace-product-image-placeholder">No image</div>`;

        const badge =
            seller && typeof getPATRIODXBadge === "function"
                ? getPATRIODXBadge(seller)
                : "";

        const price = Number(product.price);
        const priceText = Number.isFinite(price)
            ? `$${price.toFixed(2)}`
            : "Price unavailable";

        return `
            <article class="home-marketplace-product">
                ${image}

                <div class="home-marketplace-product-details">
                    <h4 class="home-marketplace-product-name">
                        ${safe(product.name || "Unnamed product")}
                    </h4>

                    <div class="home-marketplace-product-price">
                        ${priceText}
                    </div>

                    <div class="home-marketplace-product-seller">
                        Seller:
                        ${
                            seller?.id
                                ? `<button
                                    type="button"
                                    class="home-marketplace-seller-link"
                                    data-home-seller-id="${safe(seller.id)}"
                                   >${safe(sellerName)}</button>`
                                : safe(sellerName)
                        }
                        ${badge}
                    </div>

                    <div class="home-marketplace-product-status ${
                        product.in_stock === false ? "is-unavailable" : ""
                    }">
                        ${
                            product.in_stock === false
                                ? "Out of stock"
                                : "Available"
                        }
                    </div>

                    <a
                        class="home-marketplace-open"
                        href="marketplace.html"
                    >Visit Marketplace</a>
                </div>
            </article>
        `;
    }).join("");

    return `
        <section class="home-marketplace-insert"
                 aria-label="Marketplace picks">
            <div class="home-marketplace-heading">
                <div>
                    <h3>Marketplace Picks</h3>
                    <p>Discover products from PATRIODX sellers.</p>
                </div>

                <a class="home-marketplace-view-all"
                   href="marketplace.html">
                    View all
                </a>
            </div>

            <div class="home-marketplace-grid">
                ${cards}
            </div>
        </section>
    `;
}
// PATRIODX feed video autoplay
const patriodxFeedVideoObserver = new IntersectionObserver(
    entries => {
        entries.forEach(entry => {
            const video = entry.target;

            if (entry.isIntersecting) {
                // Pause other videos so only the visible one plays.
                document.querySelectorAll(".social-post-video").forEach(otherVideo => {
                    if (otherVideo !== video) {
                        otherVideo.pause();
                    }
                });

                             const hasVideoSource =
                   video.currentSrc ||
                   video.querySelector("source[src]")?.src ||
                   video.getAttribute("src");

               if (
                   hasVideoSource &&
                   video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
               ) {
                   video.play().catch(() => {
                       // Autoplay may be restricted by the browser.
                   });
               }
            } else {
                video.pause();
            }
        });
    },
    {
        threshold: 0.6
    }
);

function observePATRIODXFeedVideos(container) {
    if (!container) return;

    container.querySelectorAll(".social-post-video").forEach(video => {
        video.muted = true;
        video.playsInline = true;
        video.loop = true;

        patriodxFeedVideoObserver.observe(video);
    });
}

/* =========================================================
   PATRIODX INFINITE FEED PAGINATION
========================================================= */

const PATRIODX_FEED_PAGE_SIZE = 12;

const patriodxFeedPagination = {
    home: {
        offset: 0,
        hasMore: true,
        loading: false,
        seenIds: new Set(),
        observer: null,
        sentinel: null,
        generation: 0,
        marketplaceLoaded: false
    },

  socialLatest: {
    offset: 0,
    repostOffset: 0,
    hasMore: true,
    loading: false,
    seenIds: new Set(),
    observer: null,
    sentinel: null,
    generation: 0
},

socialFollowing: {
    offset: 0,
    repostOffset: 0,
    hasMore: true,
    loading: false,
    seenIds: new Set(),
    observer: null,
    sentinel: null,
    generation: 0
}
};


/* Reset a feed when it is refreshed or its mode changes. */

function resetPATRIODXFeedPagination(state) {
    if (state.observer) {
        state.observer.disconnect();
        state.observer = null;
    }

    state.sentinel?.remove();
    state.sentinel = null;

   state.offset = 0;
state.repostOffset = 0;
state.hasMore = true;
    state.loading = false;
    state.seenIds.clear();
    state.generation++;

    if ("marketplaceLoaded" in state) {
        state.marketplaceLoaded = false;
    }
}


/* Create and observe the feed's bottom loading indicator. */
function observePATRIODXFeedPagination(
    container,
    state,
    loadMore
) {
    if (!container || !state.hasMore) return;

    if (!state.sentinel) {
        state.sentinel = document.createElement("div");
        state.sentinel.className = "patriodx-feed-pagination";
    }

    state.sentinel.innerHTML = `
        <span>Scroll for more posts</span>
    `;

    state.sentinel.classList.remove("is-finished");

    // Keep the loading indicator after the newest post.
    container.appendChild(state.sentinel);

    if (state.observer) {
        state.observer.disconnect();
    }

    if (!("IntersectionObserver" in window)) return;

    state.observer = new IntersectionObserver(
        entries => {
            if (
                entries.some(entry => entry.isIntersecting) &&
                state.hasMore &&
                !state.loading
            ) {
                loadMore();
            }
        },
        {
            root: null,
            rootMargin: "900px 0px",
            threshold: 0
        }
    );

    state.observer.observe(state.sentinel);
}
/* Update the loading indicator or show the end of the feed. */

function finishPATRIODXFeedPagination(state, message) {
    if (state.observer) {
        state.observer.disconnect();
        state.observer = null;
    }

    state.hasMore = false;

    if (state.sentinel) {
        state.sentinel.innerHTML = `
            <span>${message || "You're all caught up."}</span>
        `;

        state.sentinel.classList.add("is-finished");
    }
}
/* =========================================================
   PATRIODX OFFLINE SOCIAL FEED CACHE
========================================================= */

const PATRIODX_FEED_DB_NAME = "patriodx-offline";
const PATRIODX_FEED_DB_VERSION = 1;
const PATRIODX_FEED_STORE = "social-feeds";

function openPATRIODXFeedDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(
            PATRIODX_FEED_DB_NAME,
            PATRIODX_FEED_DB_VERSION
        );

        request.onupgradeneeded = () => {
            const db = request.result;

            if (!db.objectStoreNames.contains(PATRIODX_FEED_STORE)) {
                db.createObjectStore(PATRIODX_FEED_STORE, {
                    keyPath: "key"
                });
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function savePATRIODXOfflineFeed(key, posts, profiles) {
    try {
        const db = await openPATRIODXFeedDB();

        await new Promise((resolve, reject) => {
            const transaction = db.transaction(
                PATRIODX_FEED_STORE,
                "readwrite"
            );

            transaction.objectStore(PATRIODX_FEED_STORE).put({
                key,
                posts,
                profiles,
                savedAt: Date.now()
            });

            transaction.oncomplete = resolve;
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });

        db.close();
    } catch (error) {
        console.warn("Could not cache PATRIODX feed:", error);
    }
}

async function getPATRIODXOfflineFeed(key) {
    try {
        const db = await openPATRIODXFeedDB();

        const result = await new Promise((resolve, reject) => {
            const transaction = db.transaction(
                PATRIODX_FEED_STORE,
                "readonly"
            );

            const request = transaction
                .objectStore(PATRIODX_FEED_STORE)
                .get(key);

            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error);
        });

        db.close();
        return result;
    } catch (error) {
        console.warn("Could not read PATRIODX offline feed:", error);
        return null;
    }
}
async function loadSocialPosts(loadMore = false) {

    if (!socialFeed) return;

    const mode =
        socialFeedMode === "following"
            ? "following"
            : "latest";

    const state =
        mode === "following"
            ? patriodxFeedPagination.socialFollowing
            : patriodxFeedPagination.socialLatest;
            // Disconnect the observer belonging to the inactive feed.
const inactiveState =
    mode === "following"
        ? patriodxFeedPagination.socialLatest
        : patriodxFeedPagination.socialFollowing;

if (inactiveState.observer) {
    inactiveState.observer.disconnect();
    inactiveState.observer = null;
}

    if (state.loading || (!state.hasMore && loadMore)) {
        return;
    }

    if (!loadMore) {
        resetPATRIODXFeedPagination(state);
        socialFeed.innerHTML = "";
    }

    const requestGeneration = state.generation;

    state.loading = true;

    if (!loadMore) {
        await loadPATRIODXStories();
    await setupPATRIODXGlobalPresence();

        socialFeed.innerHTML = `
            <div class="social-empty-state">
                <div class="social-empty-icon">
                    <i data-lucide="clock-3"></i>
                </div>
                <h3>Loading posts...</h3>
                <p>Please wait.</p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }

 let posts = [];
let error = null;
let followingIds = [];
let fetchedRepostCount = 0;
let fetchedOriginalPostCount = 0;
let usingCachedPosts = false;
let cachedProfiles = [];

const offlineFeedKey =
    `social-${mode}-${currentUser?.id || "guest"}`;

if (!navigator.onLine && !loadMore) {
    const cachedFeed = await getPATRIODXOfflineFeed(
        offlineFeedKey
    );

    if (cachedFeed && Array.isArray(cachedFeed.posts)) {
        posts = cachedFeed.posts;
        cachedProfiles = cachedFeed.profiles || [];
        usingCachedPosts = true;

        console.log("PATRIODX: Loading cached offline feed.");
    }
}
    if (!usingCachedPosts) {
    /* =========================================================
       LATEST FEED
    ========================================================= */

    if (mode === "latest") {

        const result =
    await supabaseClient
        .from("posts")
        .select("*")
        .order("created_at", {
            ascending: false
        })
        .range(
            state.offset,
            state.offset + PATRIODX_FEED_PAGE_SIZE - 1
        );

        posts = result.data || [];
        error = result.error;

    }


    /* =========================================================
       FOLLOWING FEED
    ========================================================= */

    if (!usingCachedPosts && mode === "following") {

        if (!currentUser) {

            socialFeed.innerHTML = `
                <div class="social-empty-state">

                    <div class="social-empty-icon">
                        <i data-lucide="user"></i>
                    </div>

                    <h3>Please sign in</h3>

                    <p>
                        Sign in to see posts from people you follow.
                    </p>

                </div>
            `;

          if (typeof lucide !== "undefined") {
    lucide.createIcons();
}

state.loading = false;
return;
        }


        /* -----------------------------------------------------
           Get people the current user follows
        ----------------------------------------------------- */

        const {
            data: follows,
            error: followsError
        } = await supabaseClient
            .from("profile_follows")
            .select("following_id")
            .eq(
                "follower_id",
                currentUser.id
            );


        if (followsError) {

            console.error(
                "Could not load followed users:",
                followsError
            );

            socialFeed.innerHTML = `
                <div class="social-empty-state">

                    <div class="social-empty-icon">
                        <i data-lucide="triangle-alert"></i>
                    </div>

                    <h3>Could not load Following feed</h3>

                    <p>
                        ${safe(followsError.message)}
                    </p>

                </div>
            `;

            if (typeof lucide !== "undefined") {
                lucide.createIcons();
            }
state.loading = false;
            return;
        }


      followingIds =
    (follows || [])
        .map(row => row.following_id)
        .filter(Boolean);


        /* -----------------------------------------------------
           No followed accounts
        ----------------------------------------------------- */

        if (followingIds.length === 0) {

            socialFeed.innerHTML = `
                <div class="social-empty-state">

                    <div class="social-empty-icon">
                        <i data-lucide="users"></i>
                    </div>

                    <h3>Your Following feed is empty</h3>

                    <p>
                        Follow people on PATRIODX to see
                        their posts here.
                    </p>

                    <button
                        type="button"
                        class="secondary-btn"
                        onclick="navigatePATRIODX('profile')"
                    >
                        <i data-lucide="search"></i>
                        Find People
                    </button>

                </div>
            `;

            if (typeof lucide !== "undefined") {
                lucide.createIcons();
            }
state.loading = false;
            return;
        }


        /* -----------------------------------------------------
           Load posts from followed users
        ----------------------------------------------------- */

       const result =
    await supabaseClient
        .from("posts")
        .select("*")
        .in(
            "user_id",
            followingIds
        )
        .order("created_at", {
            ascending: false
        })
        .range(
            state.offset,
            state.offset + PATRIODX_FEED_PAGE_SIZE - 1
        );

        posts = result.data || [];
        error = result.error;

    }
    }
    // =====================================================
    // INCLUDE REPOST ACTIVITY IN THE SOCIAL FEED
    // =====================================================

    if (!error && !usingCachedPosts) {

        fetchedOriginalPostCount = posts.length;

        let repostQuery = supabaseClient
            .from("post_reposts")
            .select("id, post_id, user_id, created_at")
            .order("created_at", {
                ascending: false
            })
            .range(
                state.repostOffset,
                state.repostOffset + PATRIODX_FEED_PAGE_SIZE - 1
            );

        if (mode === "following") {
            repostQuery = repostQuery.in(
                "user_id",
                followingIds
            );
        }

        const {
            data: repostRows,
            error: repostError
        } = await repostQuery;

        if (repostError) {
            error = repostError;
        } else if (repostRows?.length) {

            fetchedRepostCount = repostRows.length;

            const repostPostIds = [
                ...new Set(
                    repostRows
                        .map(row => String(row.post_id))
                        .filter(Boolean)
                )
            ];

            const {
                data: repostedPosts,
                error: repostedPostsError
            } = await supabaseClient
                .from("posts")
                .select("*")
                .in("id", repostPostIds);

            if (repostedPostsError) {
                error = repostedPostsError;
            } else {

             const repostPostMap = new Map(
    (repostedPosts || []).map(post => [
        String(post.id),
        post
    ])
);

// Keep original posts as their own feed entries.
const originalFeedEntries = (posts || []).map(post => ({
    ...post,
    feedActivityId: `post-${post.id}`,
    reposted_by_user_id: null,
    repost_created_at: null
}));

// Create a separate feed entry for every repost.
const repostFeedEntries = (repostRows || [])
    .map(row => {

        const originalPost = repostPostMap.get(
            String(row.post_id)
        );

        if (!originalPost) return null;

        return {
            ...originalPost,
            feedActivityId:
                `repost-${row.user_id}-${row.post_id}`,
            reposted_by_user_id: row.user_id,
            repost_created_at: row.created_at
        };
    })
    .filter(Boolean);

// Combine both activities without replacing originals.
posts = [
    ...originalFeedEntries,
    ...repostFeedEntries
];

// Display newest activity first.
posts.sort((a, b) => {
    const dateA = new Date(
        a.repost_created_at || a.created_at
    ).getTime();

    const dateB = new Date(
        b.repost_created_at || b.created_at
    ).getTime();

    return dateB - dateA;
});

                // Sort by repost activity time when available.
                posts.sort((a, b) => {
                    const dateA = new Date(
                        a.repost_created_at || a.created_at
                    ).getTime();

                    const dateB = new Date(
                        b.repost_created_at || b.created_at
                    ).getTime();

                    return dateB - dateA;
                });
            }
        }
    }
if (requestGeneration !== state.generation) {
    return;
}

if (
    mode !== (
        socialFeedMode === "following"
            ? "following"
            : "latest"
    )
) {
    state.loading = false;
    return;
}
    /* =========================================================
       POST QUERY ERROR
    ========================================================= */
if (error) {
    state.loading = false;

    console.error(
        "Could not load social posts:",
        error
    );

    if (loadMore) {

        // Keep existing posts visible.
        if (state.observer) {
            state.observer.disconnect();
            state.observer = null;
        }

        if (!state.sentinel) {
            state.sentinel = document.createElement("div");
            state.sentinel.className =
                "patriodx-feed-pagination";

            socialFeed.appendChild(state.sentinel);
        }

        state.sentinel.innerHTML = `
            <span>Couldn't load more posts.</span>
            <button
                type="button"
                class="secondary-btn"
                id="socialFeedRetryButton"
            >
                Try again
            </button>
        `;

    } else {

        socialFeed.innerHTML = `
            <div class="social-empty-state">

                <div class="social-empty-icon">
                    <i data-lucide="triangle-alert"></i>
                </div>

                <h3>Could not load posts</h3>

                <p>${safe(error.message)}</p>

                <button
                    type="button"
                    class="secondary-btn"
                    id="socialFeedRetryButton"
                >
                    Try again
                </button>

            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }

    document
        .getElementById("socialFeedRetryButton")
        ?.addEventListener("click", () => {
           loadSocialPosts(loadMore);
        });

    return;
}
    /* =========================================================
       NO POSTS
    ========================================================= */

    if (!posts || posts.length === 0) {
state.loading = false;

if (loadMore) {
    finishPATRIODXFeedPagination(
        state,
        "You're all caught up."
    );
    return;
}
        const emptyTitle =
            mode === "following"
                ? "No posts from people you follow"
                : "No posts yet";


        const emptyText =
            mode === "following"
                ? "Follow people on PATRIODX to build your feed."
                : "Be the first to share something with the PATRIODX community.";


        socialFeed.innerHTML = `
            <div class="social-empty-state">

                <div class="social-empty-icon">

                    <i data-lucide="${
                        mode === "following"
                            ? "users"
                            : "globe"
                    }"></i>

                </div>

                <h3>${emptyTitle}</h3>

                <p>
                    ${emptyText}
                </p>

                ${
                    mode === "latest"
                        ? `
                            <button
                                type="button"
                                class="secondary-btn"
                                onclick="document.getElementById('socialPostContent')?.focus()"
                            >
                                <i data-lucide="plus"></i>
                                Create Your First Post
                            </button>
                        `
                        : `
                            <button
                                type="button"
                                class="secondary-btn"
                                onclick="navigatePATRIODX('profile')"
                            >
                                <i data-lucide="search"></i>
                                Find People
                            </button>
                        `
                }

            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }
// Track original posts separately from repost activity.
const fetchedPostCount = fetchedOriginalPostCount;

// Prevent posts already displayed from appearing again.
posts = posts.filter(post => {
   const postId = String(
    post.feedActivityId ||
    `post-${post.id}`
);

if (state.seenIds.has(postId)) {
    return false;
}

state.seenIds.add(postId);
    return true;
});
/* =========================================================
   LOAD POST AUTHOR PROFILES
========================================================= */

const postUserIds = [
    ...new Set(
        posts
            .flatMap(post => [
                post.user_id,
                post.reposted_by_user_id
            ])
            .filter(Boolean)
    )
];
let postProfiles = usingCachedPosts
    ? cachedProfiles
    : [];

if (!usingCachedPosts && postUserIds.length) {

    const { data: profileData, error: profileError } =
        await supabaseClient
            .from("profiles")
           .select(
    "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
)
            .in(
                "id",
                postUserIds
            );

    if (profileError) {

        console.error(
            "Could not load post author profiles:",
            profileError
        );

    } else {

        postProfiles =
            profileData || [];

    }
}

const postProfileMap =
    new Map(
        postProfiles.map(
            profile => [
                profile.id,
                profile
            ]
        )
    );
    // Preload comments for the first posts while the feed is displayed.
if (!usingCachedPosts) {
    const postsToPreload = posts.slice(0, 3);

    const preloadComments = () => {
        postsToPreload.forEach(post => {
            preloadProfileViewerComments(post.id);
        });
    };

    if ("requestIdleCallback" in window) {
        requestIdleCallback(preloadComments, {
            timeout: 1500
        });
    } else {
        setTimeout(preloadComments, 300);
    }
}
/* =========================================================
   GET LIKE / COMMENT COUNTS — BATCH
========================================================= */
let postsWithCounts;

if (usingCachedPosts) {

    postsWithCounts = posts;

} else {

    let socialCountsMap = new Map();

    try {
        socialCountsMap = await getSocialCountsBatch(
            posts.map(post => post.id)
        );
    } catch (error) {
        console.error(
            "Could not load social post counts:",
            error
        );
    }

    postsWithCounts = posts.map(post => {
        const counts = socialCountsMap.get(String(post.id));

        return {
            ...post,
            likes: counts?.likes ?? 0,
            comments: counts?.comments ?? 0
        };
    });

    if (!loadMore) {
        await savePATRIODXOfflineFeed(
            offlineFeedKey,
            postsWithCounts,
            postProfiles
        );
    }
}
    /* =========================================================
       RENDER FEED
    ========================================================= */

  const postsHTML =
    postsWithCounts.map((post, postIndex) => {
const feedActivityId =
    post.feedActivityId || `post-${post.id}`;
                const isOwnPost =
                    post.user_id === currentUser?.id;


               const authorProfile =
    postProfileMap.get(
        post.user_id
    );

const author =
    authorProfile?.display_name ||
    authorProfile?.username ||
    (
        isOwnPost
            ? (
                currentBusiness?.name ||
                currentUser?.user_metadata?.business_name ||
                currentUser?.user_metadata?.full_name ||
                currentUser?.email ||
                "You"
            )
            : "PATRIODX User"
    );
const reposterProfile = post.reposted_by_user_id
    ? postProfileMap.get(post.reposted_by_user_id)
    : null;

const reposterName =
    reposterProfile?.display_name ||
    reposterProfile?.username ||
    "PATRIODX User";

                const image =
                    post.image_url
                        ? `
                            <div class="social-media-wrapper">

                                <img
                                    src="${safe(post.image_url)}"
                                    class="social-post-image"
                                    alt="Post image"
                                    loading="lazy"
                                >

                            </div>
                        `
                        : "";


                const video =
                    post.video_url
                        ? `
                            <div class="social-media-wrapper">
<video
    src="${safe(post.video_url)}"
    class="social-post-video"
    controls
    muted
    playsinline
    loop
    preload="metadata"
></video>

                            </div>
                        `
                        : "";


                return `
                  <article
    class="social-post-card"
  id="social-post-${feedActivityId}"
    data-post-view-id="${post.id}"
>

                        <!-- POST HEADER -->

                ${
    post.reposted_by_user_id
        ? `
            <div class="social-repost-attribution">
                <i data-lucide="repeat-2"></i>
                <span>
                    <span
                        class="social-repost-user"
                        role="button"
                        tabindex="0"
                        data-profile-user-id="${safe(post.reposted_by_user_id)}"
                    >${safe(reposterName)}</span>
                    reposted
                </span>
            </div>
        `
        : ""
}

<div class="social-post-header">
                       <div
    class="social-post-avatar"
    ${authorProfile?.id ? `role="button" tabindex="0" data-profile-user-id="${safe(authorProfile.id)}" aria-label="View ${safe(author)}'s profile"` : ""}
>
    ${
        authorProfile?.avatar_url
            ? `
                <img
                    src="${safe(authorProfile.avatar_url)}"
                    alt="${safe(author)}"
                    loading="lazy"
                >
            `
            : `
                <span>
                    ${safe(
                        (author || "P")
                            .charAt(0)
                            .toUpperCase()
                    )}
                </span>
            `
    }
</div>
                           <div class="social-post-author-area">

    <div class="social-post-meta-row">

        <div
            class="social-post-author"
            ${authorProfile?.id ? `role="button" tabindex="0" data-profile-user-id="${safe(authorProfile.id)}"` : ""}
        >
            ${safe(author)}

            ${
                typeof getPATRIODXBadge === "function"
                    ? getPATRIODXBadge(authorProfile)
                    : ""
            }

            ${
                isOwnPost
                    ? `<span class="social-post-you">You</span>`
                    : ""
            }
        </div>

        ${
            authorProfile?.username
                ? `<span class="social-post-username">@${safe(authorProfile.username)}</span>`
                : ""
        }

        <span class="social-post-date">
            · ${formatRelativeTime(post.created_at)}
        </span>

    </div>

</div>
<div class="social-post-menu-actions">

                                <button
                                    type="button"
                                    class="social-post-icon-button social-post-menu-toggle"
                                    onclick="toggleSocialPostMenu('${post.id}', event)"
                                    title="Post options"
                                    aria-label="Post options"
                                    aria-expanded="false"
                                  aria-controls="social-post-menu-${feedActivityId}"
                                >
                                    <i data-lucide="more-horizontal"></i>
                                </button>

                                <div
                                    class="social-post-dropdown"
id="social-post-menu-${feedActivityId}"
                                    hidden
                                >
                                    <button
                                        type="button"
                                        class="social-post-menu-item"
                                        onclick="saveSocialPost('${post.id}')"
                                    >
                                        <i data-lucide="bookmark"></i>
                                        <span>Save post</span>
                                    </button>

                                    ${
                                        isOwnPost
                                            ? `
                                                <button
                                                    type="button"
                                                    class="social-post-menu-item"
                                                    onclick="toggleSocialPostSetting('${post.id}', 'hide_like_count', ${!post.hide_like_count})"
                                                >
                                                    <i data-lucide="heart"></i>
                                                    <span>${post.hide_like_count ? "Show like count" : "Hide like count"}</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    class="social-post-menu-item"
                                                    onclick="toggleSocialPostSetting('${post.id}', 'hide_share_count', ${!post.hide_share_count})"
                                                >
                                                    <i data-lucide="share-2"></i>
                                                    <span>${post.hide_share_count ? "Show share count" : "Hide share count"}</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    class="social-post-menu-item"
                                                    onclick="toggleSocialPostSetting('${post.id}', 'comments_enabled', ${post.comments_enabled === false})"
                                                >
                                                    <i data-lucide="message-circle"></i>
                                                    <span>${post.comments_enabled === false ? "Turn on commenting" : "Turn off commenting"}</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    class="social-post-menu-item"
                                                    onclick="editSocialPost('${post.id}')"
                                                    ${Date.now() - new Date(post.created_at).getTime() > 15 * 60 * 1000 ? "disabled" : ""}
                                                >
                                                    <i data-lucide="pencil"></i>
                                                    <span>Edit post</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    class="social-post-menu-item"
                                                    onclick="toggleSocialPostSetting('${post.id}', 'is_pinned', ${!post.is_pinned})"
                                                >
                                                    <i data-lucide="pin"></i>
                                                    <span>${post.is_pinned ? "Unpin from profile" : "Pin to profile"}</span>
                                                </button>

                                                <button
                                                    type="button"
                                                    class="social-post-menu-item social-post-delete-item"
                                                    onclick="deleteSocialPost('${post.id}')"
                                                >
                                                    <i data-lucide="trash-2"></i>
                                                    <span>Delete post</span>
                                                </button>
                                            `
                                            : `
                                                <button
                                                    type="button"
                                                    class="social-post-menu-item"
                                                    onclick="reportSocialPost('${post.id}')"
                                                >
                                                    <i data-lucide="flag"></i>
                                                    <span>Report post</span>
                                                </button>
                                            `
                                    }
                                                                                </div>

                            </div>

                        </div>

                    </div>
                    <!-- POST CONTENT -->
                        ${
                            post.content
                                ? `
                                   <div class="social-post-content">
    ${renderClickableMentions(post.content)}
</div>
                                `
                                : ""
                        }
${renderPATRIODXPostLink(post.link_url)}

                        <!-- MEDIA -->

                        ${image}

                        ${video}


            <!-- POST ACTIONS -->
<div class="social-post-actions-bar">

    <button
        type="button"
        class="social-action-button social-like-button"
        data-post-id="${post.id}"
        onclick="likeSocialPost('${post.id}')"
        aria-label="Like post"
        title="Like"
    >
        <i data-lucide="heart"></i>
       <span class="social-action-count" data-action-count="likes">${formatPATRIODXCount(Number(post.likes) || 0)}</span>
    </button>

    <button
        type="button"
        class="social-action-button social-comment-button"
        data-post-id="${post.id}"
        onclick="toggleComments('${post.id}')"
        aria-label="View comments"
        title="Comment"
    >
        <i data-lucide="message-circle"></i>
       <span class="social-action-count" data-action-count="comments">${formatPATRIODXCount(Number(post.comments) || 0)}</span>
    </button>
    <button
        type="button"
        class="social-action-button social-repost-button"
        data-post-repost-button
        data-post-id="${post.id}"
        aria-label="Repost"
        aria-pressed="false"
        title="Repost"
    >
        <i data-lucide="repeat-2"></i>
    </button>
    <button
        type="button"
        class="social-action-button"
        onclick="shareSocialPost('${post.id}')"
        aria-label="Share post"
        title="Share"
    >
        <i data-lucide="share-2"></i>
    </button>

</div>

                        <!-- COMMENTS -->

                        <div
                            id="comments-${post.id}"
                            class="social-comments"
                            style="display:none;"
                        >

                            <div
                                id="comments-list-${post.id}"
                                class="social-comments-list"
                            >
                                <p class="social-comments-loading">
                                    Loading comments...
                                </p>
                            </div>


                            <form
                                class="social-comment-form"
                                onsubmit="submitSocialComment(event, '${post.id}')"
                            >

                                <input
                                    type="text"
                                    id="comment-input-${post.id}"
                                    placeholder="Write a comment..."
                                    maxlength="1000"
                                    autocomplete="off"
                                    required
                                >


                                <button
                                    type="submit"
                                    aria-label="Send comment"
                                >
                                    <i data-lucide="send"></i>
                                </button>

                            </form>

                        </div>

                </article>
                       `;

        })
        .join("");
        if (requestGeneration !== state.generation) {
    return;
}

if (loadMore) {
    socialFeed.insertAdjacentHTML(
        "beforeend",
        postsHTML
    );
} else {
    socialFeed.innerHTML = postsHTML;
}
state.offset += fetchedPostCount;
state.repostOffset += fetchedRepostCount;

state.hasMore =
    fetchedPostCount === PATRIODX_FEED_PAGE_SIZE ||
    fetchedRepostCount === PATRIODX_FEED_PAGE_SIZE;
state.loading = false;
observePATRIODXFeedVideos(socialFeed);
// Load repost counts and the current user's repost state.
void refreshPostRepostButtons(
    postsWithCounts.map(post => post.id)
);
// Collect only the cards rendered in this batch.
const renderedCards = posts
    .map(post =>
        socialFeed.querySelector(
            `#social-post-${CSS.escape(
                String(
                    post.feedActivityId ||
                    `post-${post.id}`
                )
            )}`
        )
    )
    .filter(Boolean);

renderedCards.forEach(card => {

    const feedActivityId = card.id.replace(
        "social-post-",
        ""
    );

    const post = postsWithCounts.find(
        item => String(
            item.feedActivityId ||
            `post-${item.id}`
        ) === feedActivityId
    );

    if (!post) return;
    card.addEventListener("click", function (event) {

        if (
            event.target.closest(
                'button, a, input, textarea, select, video, [data-profile-user-id], .social-post-menu-actions, .social-comments'
            )
        ) {
            return;
        }

        const authorProfile = postProfileMap.get(post.user_id);

        const author =
            authorProfile?.display_name ||
            authorProfile?.username ||
            "PATRIODX User";

      openProfilePostViewer({
    postId: post.id,
    imageUrl: post.image_url || "",
    videoUrl: post.video_url || "",
    author: author,
    authorProfile: authorProfile,
    caption: post.content || "",
    createdAt: post.created_at || null,
    sourceSection: "social"
});
    });
});

// Open a user's public profile from their post name or avatar.
renderedCards.forEach(card => {
    card.querySelectorAll("[data-profile-user-id]").forEach(element => {
        element.addEventListener("click", function (event) {
    const userId = this.getAttribute("data-profile-user-id");

    if (!userId) return;

    event.preventDefault();
    event.stopPropagation();

    // YOUR OWN AVATAR → YOUR OWN PROFILE
    if (currentUser && userId === currentUser.id) {
        publicProfileRequestId++;
        viewedProfileUserId = null;

        document.body.classList.remove("mobile-public-profile-view");

        // Hide any previously opened public profile.
        document.getElementById("publicProfileCard")?.style.setProperty("display", "none");
        document.getElementById("publicProfilePostsContainer")?.style.setProperty("display", "none");

        // Restore your own profile elements.
        [
            document.getElementById("profileCover"),
            document.getElementById("profileAvatar")?.closest(".profile-header"),
            document.getElementById("profilePostCount")?.closest(".profile-stats"),
            document.getElementById("profilePosts")?.closest(".profile-posts")
        ].forEach(element => {
            if (element) element.style.display = "";
        });
document.getElementById("ownProfileContent")
    ?.style.removeProperty("display");
    document.getElementById("ownProfilePostsContent")
    ?.style.removeProperty("display");
        document.querySelectorAll("#profile > .section-heading")
            .forEach(heading => heading.style.display = "");

        document.getElementById("profileSearchForm")
            ?.closest(".profile-search-card")
            ?.style.setProperty("display", "");

        navigatePATRIODX("profile");

        requestAnimationFrame(() => {
            document.getElementById("profile")?.scrollIntoView({
                behavior: "auto",
                block: "start"
            });
        });

        return;
    }

   // ANOTHER USER'S AVATAR → THEIR PUBLIC PROFILE
if (typeof loadPublicProfile !== "function") return;

// Always preserve the exact Social origin on mobile and desktop.
mobileProfileReturnSection = "social";
mobileProfileReturnScrollY = window.scrollY;

window.patriodxPublicProfileReturnSection = "social";
window.patriodxPublicProfileReturnScrollY = window.scrollY;

window.patriodxChatProfileReturnConversationId = null;
window.patriodxAuthorProfileReturnPostData = null;

void loadPublicProfile(userId).then(() => {
    document.getElementById("publicProfileCard")?.scrollIntoView({
        behavior: "auto",
        block: "start"
    });
});
});

        element.addEventListener("keydown", function (event) {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                this.click();
            }
        });
    });
});
    /* =========================================================
       LUCIDE
    ========================================================= */

  if (typeof lucide !== "undefined") {

    requestAnimationFrame(() => {
        lucide.createIcons();
    });

}

// Restore each post's saved like state.
if (currentUser && typeof updateSocialLikeButtons === "function") {

    requestAnimationFrame(async () => {

        const likeButtons = renderedCards.flatMap(card =>
    Array.from(
        card.querySelectorAll(
            ".social-like-button[data-post-id]"
        )
    )
);

        const postIds = [
            ...new Set(
                Array.from(likeButtons).map(
                    button => button.dataset.postId
                )
            )
        ];

try {
    await updateSocialLikeButtons(postIds);
} catch (error) {
    console.error(
        "Could not restore post like states:",
        error
    );
}
    });

}

if (requestGeneration !== state.generation) {
    return;
}

if (state.hasMore) {
    observePATRIODXFeedPagination(
        socialFeed,
        state,
       () => {
    if (socialFeedMode === mode) {
        loadSocialPosts(true);
    }
}
    );
} else {
    finishPATRIODXFeedPagination(
        state,
        "You're all caught up."
    );
}

setupSocialFeedTabs();

}

/* =========================================================
   CREATE POST
========================================================= */

if (socialPostForm) {

    socialPostForm.addEventListener(
        "submit",
        async function(event) {

            event.preventDefault();

            if (!currentUser) {
                showPATRIODXToast(
                    "Please log in before creating a post.",
                    "warning"
                );
                return;
            }

            const content =
                document
                    .getElementById("socialPostContent")
                    .value
                    .trim();
const linkUrl = normalizePATRIODXLink(
    document.getElementById("socialPostLink")?.value
);

if (linkUrl === null) {
    showPATRIODXToast(
        "Please enter a valid post link.",
        "warning"
    );
    return;
}
           if (!content && !selectedSocialFile && !linkUrl) {
    showPATRIODXToast(
        "Please write something, add a link, or select a photo/video.",
        "warning"
    );
    return;
}

            const button =
                document.getElementById("socialPostButton");

            button.disabled = true;
            button.textContent = "Uploading...";

            try {

                let imageUrl = null;
                let videoUrl = null;

                if (selectedSocialFile) {

                    const uploadedUrl =
                        await uploadSocialMedia(
                            selectedSocialFile
                        );

                    if (
                        selectedSocialFile.type
                            .startsWith("image/")
                    ) {
                        imageUrl = uploadedUrl;
                    } else {
                        videoUrl = uploadedUrl;
                    }
                }

                // Create the post and retrieve its ID.
                const { data: newPost, error } =
                    await supabaseClient
                        .from("posts")
                        .insert({
                            user_id: currentUser.id,

                            business_id:
                                currentBusiness?.id || null,

                           content: content || null,

link_url: linkUrl || null,

image_url: imageUrl,

video_url: videoUrl
                        })
                        .select("id")
                        .single();

                if (error) {
                    throw error;
                }

                // Notify users tagged in the post.
                if (content && newPost?.id) {

                    try {

                        const usernames = [
                            ...new Set(
                                Array.from(
                                  Array.from(content.matchAll(/(^|[\s(])@([A-Za-z0-9_.-]{2,30})\b/g), m => m[2])
                                )
                            )];

                        if (usernames.length > 0) {

                            const { data: taggedProfiles, error: profileError } =
                                await supabaseClient
                                    .from("profiles")
                                    .select("id, username")
                                    .in("username", usernames);

                       if (profileError) {
    throw profileError;
}

const notificationResults = await Promise.all(
    (taggedProfiles || [])
        .filter(profile =>
            profile.id !== currentUser.id
        )
        .map(profile =>
            supabaseClient.rpc(
                "create_patriodx_notification",
                {
                    p_recipient_id: profile.id,
                    p_type: "tag",
                    p_activity_id: newPost.id
                }
            )
        )
);

const failedNotification = notificationResults.find(
    result => result.error
);

if (failedNotification) {
    console.error(
        "Could not create tag notifications:",
        failedNotification.error
    );

    showPATRIODXToast(
        "Your post was published, but some tag notifications could not be sent.",
        "warning"
    );
}
                        }

                    } catch (notificationError) {

                        // A notification failure must not undo a published post.
                        console.error(
                            "Tag notification error:",
                            notificationError
                        );
                    }
                }

                document
                    .getElementById("socialPostContent")
                    .value = "";
document.getElementById("socialPostLink").value = "";
                clearSocialMedia();

                button.disabled = false;

                button.innerHTML =
                    '<i data-lucide="megaphone"></i> Post';

                if (typeof lucide !== "undefined") {
                    lucide.createIcons();
                }

               await loadSocialPosts();

showPATRIODXToast(
    "Your post was published successfully!",
    "success"
);

window.patriodxCreateReturnPage = "social";
navigatePATRIODX("social");
            } catch (error) {

                console.error(
                    "Could not create post:",
                    error
                );

                showPATRIODXToast(
                    "Could not create your post. " +
                    error.message,
                    "error"
                );

                button.disabled = false;

                button.innerHTML =
                    '<i data-lucide="megaphone"></i> Post';

                if (typeof lucide !== "undefined") {
                    lucide.createIcons();
                }
            }
        }
    );
}



/* =========================================================
   LIKE POST
========================================================= */
const patriodxPendingSocialLikes = new Set();

async function likeSocialPost(postId) {
    if (!currentUser) {
        showPATRIODXToast(
            "Please log in to like posts.",
            "warning"
        );
        return;
    }

    if (!postId || patriodxPendingSocialLikes.has(postId)) {
        return;
    }

    const buttons = document.querySelectorAll(
        `.social-like-button[data-post-id="${postId}"]`
    );

    const wasLiked = Array.from(buttons).some(button =>
        button.classList.contains("liked")
    );

    const nextLiked = !wasLiked;
    const countChange = nextLiked ? 1 : -1;

    patriodxPendingSocialLikes.add(postId);

    function updateLikeUI(liked, delta) {
        buttons.forEach(button => {
            button.classList.toggle("liked", liked);

            button.setAttribute(
                "aria-label",
                liked ? "Unlike post" : "Like post"
            );

            button.title = liked ? "Unlike" : "Like";

            const label = button.querySelector(".social-action-label");

            if (label) {
                label.textContent = liked ? "Liked" : "Like";
            }
            if (liked) {
                button.classList.remove("is-animating");

                void button.offsetWidth;

                button.classList.add("is-animating");

                setTimeout(() => {
                    button.classList.remove("is-animating");
                }, 450);
            }
        });

        const statsElement = document.getElementById(
            `social-stats-${postId}`
        );

        if (statsElement) {
            const firstStat = statsElement.querySelector(
                ".social-like-stat"
            ) || statsElement.querySelector("span");

            const secondStat = statsElement.querySelector(
                ".social-comment-stat"
            ) || statsElement.children[1];

            const extractCount = element => {
                if (!element) return 0;

                const strong = element.querySelector("strong");

                if (strong) {
                    return Number(strong.textContent) || 0;
                }

                const match = element.textContent.match(/\d+/);

                return match ? Number(match[0]) : 0;
            };

            const likes = Math.max(
                0,
                extractCount(firstStat) + delta
            );

            const comments = extractCount(secondStat);

            statsElement.innerHTML = `
                <span>
                    <i data-lucide="heart"></i> ${likes}
                </span>
                <span>
                    <i data-lucide="message-circle"></i> ${comments}
                </span>
            `;

            if (window.lucide) {
                window.lucide.createIcons();
            }
        }
    }

    // Update the interface immediately.
    updateLikeUI(nextLiked, countChange);

    try {
        if (nextLiked) {
            const { error } = await supabaseClient
                .from("post_likes")
                .insert({
                    post_id: postId,
                    user_id: currentUser.id
                });

            if (error) throw error;

        } else {
            const { error } = await supabaseClient
                .from("post_likes")
                .delete()
                .eq("post_id", postId)
                .eq("user_id", currentUser.id);

            if (error) throw error;
        }

      // Refresh authoritative counts and return them to the caller.
return await refreshBothPostStats(postId);

    } catch (error) {
        console.error("Like toggle error:", error);

        // Restore the previous state if saving failed.
        updateLikeUI(wasLiked, -countChange);

        showPATRIODXToast(
            "Could not update your like. " + error.message,
            "error"
        );
return null;
    } finally {
        patriodxPendingSocialLikes.delete(postId);
    }
}
async function updateSocialLikeButtons(postIds) {
    if (!currentUser || !postIds.length) return;

    const uniquePostIds = [...new Set(postIds)];

    const { data, error } = await supabaseClient
        .from("post_likes")
        .select("post_id")
        .eq("user_id", currentUser.id)
        .in("post_id", uniquePostIds);

    if (error) throw error;

    const likedPostIds = new Set(
        (data || []).map(item => String(item.post_id))
    );

    document.querySelectorAll(
        ".social-like-button[data-post-id]"
    ).forEach(button => {
        const postId = button.dataset.postId;

        if (!uniquePostIds.includes(postId)) return;

        const liked = likedPostIds.has(postId);

        button.classList.toggle("liked", liked);
        button.setAttribute(
            "aria-label",
            liked ? "Unlike post" : "Like post"
        );
        button.title = liked ? "Unlike" : "Like";
    });

    if (window.lucide) {
        window.lucide.createIcons();
    }
}
/* =========================================================
REFRESH POST COUNTS
========================================================= */
async function refreshSocialPostStats(postId) {
    if (!postId) return;

    try {
        const stats = await getSocialCounts(postId);

        // Update Like and Comment counts inside post action buttons.
        document.querySelectorAll(
            ".social-post-actions-bar button[data-post-id], .patriodx-reel-actions button[data-post-id]"
        ).forEach(button => {
            if (String(button.dataset.postId) !== String(postId)) {
                return;
            }

            const count = button.querySelector(
                "[data-action-count]"
            );

            if (!count) return;

            if (count.dataset.actionCount === "likes") {
                count.textContent = formatPATRIODXCount(stats.likes);
            }

            if (count.dataset.actionCount === "comments") {
                count.textContent = formatPATRIODXCount(stats.comments);
            }
        });

        // Update the open post viewer.
        if (
            String(window.currentProfileViewerPostId) === String(postId)
        ) {
            const viewerLikes = document.getElementById(
                "profilePostViewerLikeActionCount"
            );

            const viewerComments = document.getElementById(
                "profilePostViewerCommentCount"
            );

            const legacyViewerLikes = document.getElementById(
                "profilePostViewerLikeCount"
            );

            if (viewerLikes) {
                viewerLikes.textContent = formatPATRIODXCount(stats.likes);
            }

            if (viewerComments) {
                viewerComments.textContent = formatPATRIODXCount(stats.comments);
            }

            if (legacyViewerLikes) {
                legacyViewerLikes.textContent =
                    `${formatPATRIODXCount(stats.likes)} ${stats.likes === 1 ? "like" : "likes"}`;
            }
        }

        if (window.lucide) {
            window.lucide.createIcons();
        }

    } catch (error) {
        console.error(
            "PATRIODX: Could not refresh post statistics:",
            error
        );
    }
}
/* =========================================================
   TOGGLE COMMENTS
========================================================= */
async function toggleComments(postId) {
    if (!postId) return;

    window.currentProfileViewerPostId = postId;

    if (window.matchMedia("(max-width: 768px)").matches) {
        await openPATRIODXComments(postId);
        return;
    }

    const commentsBox = document.getElementById(
        `comments-${postId}`
    );

    if (!commentsBox) return;

    const isHidden =
        commentsBox.style.display === "none" ||
        commentsBox.style.display === "";

    if (isHidden) {
        commentsBox.style.display = "block";
        await loadSocialComments(postId);
    } else {
        commentsBox.style.display = "none";
    }
}


/* =========================================================
   LOAD COMMENTS
========================================================= */

async function loadSocialComments(postId) {

    const commentsList =
        document.getElementById(
            `comments-list-${postId}`
        );


    if (!commentsList) return;


    commentsList.innerHTML =
        "<p>Loading comments...</p>";


    const { data: comments, error } =
        await supabaseClient
            .from("comments")
            .select("*")
            .eq(
                "post_id",
                postId
            )
            .order(
                "created_at",
                {
                    ascending: true
                }
            );


    if (error) {

        console.error(
            "Could not load comments:",
            error
        );

        commentsList.innerHTML =
            "<p>Could not load comments.</p>";

        return;
    }


    if (!comments || comments.length === 0) {

        commentsList.innerHTML =
            "<p>No comments yet. Be the first!</p>";

        return;
    }


   const commentUserIds = [
    ...new Set(
        comments
            .map(comment => comment.user_id)
            .filter(Boolean)
    )
];

let commentProfiles = [];

if (commentUserIds.length) {

    const { data: profileData, error: profileError } =
        await supabaseClient
            .from("profiles")
            .select(
                "id, username, display_name, avatar_url"
            )
            .in(
                "id",
                commentUserIds
            );

    if (profileError) {

        console.error(
            "Could not load comment author profiles:",
            profileError
        );

    } else {

        commentProfiles =
            profileData || [];
    }
}

const commentProfileMap =
    new Map(
        commentProfiles.map(
            profile => [
                profile.id,
                profile
            ]
        )
    );


commentsList.innerHTML =
    comments
        .map(comment => {

            const commentProfile =
                commentProfileMap.get(comment.user_id);

           const author =
    commentProfile?.display_name ||
    commentProfile?.username ||
    "PATRIODX User";

const username = commentProfile?.username
    ? `@${safe(commentProfile.username)}`
    : "";

            const profileButton = commentProfile?.id
                ? `
                    data-profile-user-id="${safe(commentProfile.id)}"
                    role="button"
                    tabindex="0"
                    aria-label="View ${safe(author)}'s profile"
                `
                : "";

            return `
                <div class="social-comment">

                    <div
                        class="social-comment-avatar"
                        ${profileButton}
                    >
                        ${
                            commentProfile?.avatar_url
                                ? `
                                    <img
                                        src="${safe(commentProfile.avatar_url)}"
                                        alt="${safe(author)}"
                                        loading="lazy"
                                    >
                                `
                                : `
                                    <span>
                                        ${safe(
                                            (author || "P")
                                                .charAt(0)
                                                .toUpperCase()
                                        )}
                                    </span>
                                `
                        }
                    </div>

                    <div class="social-comment-content">

                      <strong
    ${profileButton}
    class="social-comment-author-name"
>
    ${safe(author)}
    ${username
        ? `<span class="social-comment-username">${username}</span>`
        : ""
    }
    ${commentProfile && typeof getPATRIODXBadge === "function"
        ? getPATRIODXBadge(commentProfile)
        : ""
    }
</strong>

                        <p>${safe(comment.content)}</p>

                       <small>
    ${formatRelativeTime(comment.created_at)}
</small>

                    </div>

                </div>
            `;
        })
        .join("");

// Open the commenter's public profile when clicked.
commentsList
    .querySelectorAll("[data-profile-user-id]")
    .forEach(element => {

        element.style.cursor = "pointer";

        element.addEventListener("click", function () {

            const userId =
                this.getAttribute("data-profile-user-id");

            if (userId && typeof loadPublicProfile === "function") {

                loadPublicProfile(userId);

                const profileCard =
                    document.getElementById("publicProfileCard");

                if (profileCard) {
                    profileCard.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });
                }
            }
        });

        element.addEventListener("keydown", function (event) {

            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                this.click();
            }
        });
    });
   await refreshBothPostStats(postId);
}

// ==========================================
// PATRIODX SHARED COMMENT SUBMISSION
// ==========================================

async function createPATRIODXComment(
    postId,
    content,
    parentCommentId = null
) {
    if (!currentUser) {
        throw new Error("Please log in before commenting.");
    }

    const cleanContent = content?.trim();

    if (!postId || !cleanContent) {
        throw new Error("A post and comment are required.");
    }

    const commentData = {
        post_id: postId,
        user_id: currentUser.id,
        content: cleanContent
    };

    // Only actual replies receive a parent comment ID.
    if (parentCommentId) {
        commentData.parent_comment_id = parentCommentId;
    }

    // Save and immediately return the inserted comment.
    const { data: savedComment, error } =
        await supabaseClient
            .from("comments")
            .insert(commentData)
            .select("*")
            .single();
    if (error) throw error;

    invalidateProfileViewerCommentsCache(postId);

    // Send notification separately without delaying submission.
    if (!parentCommentId) {
        void (async () => {
            try {
                const { data: postData, error: postError } =
                    await supabaseClient
                        .from("posts")
                        .select("user_id")
                        .eq("id", postId)
                        .maybeSingle();

                if (postError) throw postError;

                if (
                    !postData?.user_id ||
                    postData.user_id === currentUser.id
                ) {
                    return;
                }

                const { error: notificationError } =
                    await supabaseClient.rpc(
                        "create_patriodx_notification",
                        {
                            p_recipient_id: postData.user_id,
                            p_type: "comment",
                            p_activity_id: savedComment.id
                        }
                    );

                if (notificationError) {
                    throw notificationError;
                }

            } catch (notificationError) {
                console.error(
                    "Comment notification failed:",
                    notificationError
                );
            }
        })();
    }

    return savedComment;
}

/* =========================================================
   SUBMIT COMMENT
========================================================= */
async function submitSocialComment(event, postId) {
    event.preventDefault();

    if (!currentUser) {
        showPATRIODXToast(
            "Please log in before commenting.",
            "warning"
        );
        return;
    }

    const form = event.currentTarget;
    const input = form.querySelector(
        `#comment-input-${postId}`
    ) || form.querySelector("textarea, input");

    const button = form.querySelector(
        'button[type="submit"]'
    );

    if (!postId || !input || !button) return;

    const content = input.value.trim();
    if (!content) return;

    button.disabled = true;

    try {
        const savedComment = await createPATRIODXComment(
            postId,
            content
        );

        if (!savedComment) {
            throw new Error("The comment could not be saved.");
        }

        input.value = "";

        // Refresh comment content without blocking the Send button.
        void loadSocialComments(postId);

        showPATRIODXToast(
            "Comment posted.",
            "success"
        );

    } catch (error) {
        console.error(
            "Social comment submission failed:",
            error
        );

        showPATRIODXToast(
            error.message || "Could not add comment.",
            "error"
        );
    } finally {
        button.disabled = false;
    }
}
/* =========================================================
   DELETE OWN POST
========================================================= */

async function deleteSocialPost(postId) {
    if (!currentUser) {
        showPATRIODXToast(
            "Please sign in to delete a post.",
            "warning"
        );
        return;
    }

    if (typeof showPATRIODXConfirm !== "function") {
        showPATRIODXToast(
            "The confirmation dialog is unavailable.",
            "error"
        );
        return;
    }

    try {
        const confirmed = await showPATRIODXConfirm(
            "Delete Post",
            "Delete this post? This cannot be undone."
        );

        if (!confirmed) return;

        const { data: post, error: postError } =
            await supabaseClient
                .from("posts")
                .select("id,user_id,image_url,video_url")
                .eq("id", postId)
                .maybeSingle();

        if (postError) throw postError;

        if (!post) {
            showPATRIODXToast(
                "This post could not be found.",
                "error"
            );
            return;
        }

        if (post.user_id !== currentUser.id) {
            showPATRIODXToast(
                "You can only delete your own posts.",
                "warning"
            );
            return;
        }

        const { data: deletedPosts, error: deleteError } =
            await supabaseClient
                .from("posts")
                .delete()
                .eq("id", postId)
                .eq("user_id", currentUser.id)
                .select("id");

        if (deleteError) throw deleteError;

        if (!deletedPosts || deletedPosts.length === 0) {
            showPATRIODXToast(
                "The post was not deleted. Check your permissions and try again.",
                "error"
            );
            return;
        }

        // Remove the associated media file when possible.
        const mediaUrl = post.image_url || post.video_url;

        if (mediaUrl) {
            const marker = "/patriodx-media/";
            const index = mediaUrl.indexOf(marker);

            if (index !== -1) {
                const filePath = mediaUrl.substring(
                    index + marker.length
                );

                const { error: storageError } =
                    await supabaseClient
                        .storage
                        .from("patriodx-media")
                        .remove([filePath]);

                if (storageError) {
                    console.warn(
                        "Post deleted, but media cleanup failed:",
                        storageError
                    );
                }
            }
        }

        await loadSocialPosts();
if (String(window.currentProfileViewerPostId) === String(postId)) closeProfilePostViewer({ restoreOrigin: true });
if (typeof loadMyProfilePosts === "function") loadMyProfilePosts();
if (typeof loadHomePosts === "function") loadHomePosts();
        showPATRIODXToast(
            "Your post was deleted successfully.",
            "success"
        );

    } catch (error) {
        console.error("Delete post error:", error);

        showPATRIODXToast(
            error.message || "Could not delete the post. Please try again.",
            "error"
        );
    }
}


/* =========================================================
   REPORT POST
========================================================= */

async function reportSocialPost(postId) {

    if (!currentUser) {

        showPATRIODXToast(
            "Please log in to report posts.",
            "warning"
        );

        return;
    }

const reason =
    await showPATRIODXInput(
        "Report Post",
        "Why are you reporting this post?<br><br>" +
        "Examples: Spam, Scam, Harassment, " +
        "Inappropriate content, Other"
    );

if (!reason) {
    return;
}

    const cleanReason =
        reason.trim();

    if (!cleanReason) {
        return;
    }

    const { error } =
        await supabaseClient
            .from("reports")
            .insert({

                user_id:
                    currentUser.id,

                type:
                    "post",

                reason:
                    cleanReason,

                related_id:
                    postId

            });

    if (error) {

        console.error(
            "Report error:",
            error
        );

        showPATRIODXToast(
            "Could not submit report. " +
            error.message,
            "error"
        );

        return;
    }

    showPATRIODXToast(
        "Report submitted. Thank you for helping keep PATRIODX safe.",
        "success"
    );
}
/* =========================================================
   SHARE POST
========================================================= */
async function shareSocialPost(postId) {
    const shareUrl =
        `${window.location.origin}${window.location.pathname}#social-post-${encodeURIComponent(postId)}`;

    const shareData = {
        title: "PATRIODX Social",
        text: "Check out this post on PATRIODX.",
        url: shareUrl
    };

    try {
        if (navigator.share && navigator.canShare?.(shareData) !== false) {
            await navigator.share(shareData);
            return;
        }

        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareUrl);
        } else {
            const input = document.createElement("textarea");
            input.value = shareUrl;
            input.style.position = "fixed";
            input.style.opacity = "0";
            document.body.appendChild(input);
            input.select();

            const copied = document.execCommand("copy");
            input.remove();

            if (!copied) throw new Error("Clipboard copy failed");
        }

        showPATRIODXToast(
            "Post link copied to clipboard!",
            "success"
        );

    } catch (error) {
        if (error.name === "AbortError") return;

        console.error("Share error:", error);

        showPATRIODXToast(
            "Could not share this post.",
            "error"
        );
    }
}

/* =========================================================
   SOCIAL POST TAG AND MENTION BUTTONS
========================================================= */

function insertSocialComposerText(text) {
    const composer = document.getElementById("socialPostContent");

    if (!composer) {
        return;
    }

    const start = composer.selectionStart ?? composer.value.length;
    const end = composer.selectionEnd ?? start;

    const before = composer.value.slice(0, start);
    const after = composer.value.slice(end);

    const prefix = before && !/\s$/.test(before) ? " " : "";
    const insertion = prefix + text;

    composer.value = before + insertion + after;

    const cursorPosition = before.length + insertion.length;

    composer.focus();
    composer.setSelectionRange(cursorPosition, cursorPosition);
}
/* =========================================================
   PATRIODX SOCIAL USER PICKER — NO BROWSER POPUPS
========================================================= */

function showPATRIODXUserPicker() {
    return new Promise(function (resolve) {
        if (!currentUser) {
            showPATRIODXToast(
                "Please sign in to tag someone.",
                "warning"
            );
            resolve(null);
            return;
        }

        const overlay = document.createElement("div");

        overlay.id = "patriodxUserPicker";
        overlay.style.cssText = `
            position: fixed;
            inset: 0;
            z-index: 100000;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 18px;
            background: rgba(15, 23, 42, 0.65);
            backdrop-filter: blur(7px);
            -webkit-backdrop-filter: blur(7px);
        `;

        overlay.innerHTML = `
            <section style="
                width: 100%;
                max-width: 440px;
                max-height: 82vh;
                overflow: hidden;
                display: flex;
                flex-direction: column;
                background: var(--card-bg, #ffffff);
                color: var(--text-color, #0f172a);
                border: 1px solid var(--border-color, #e2e8f0);
                border-radius: 22px;
                box-shadow: 0 25px 80px rgba(0,0,0,.25);
            ">
                <header style="
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 12px;
                    padding: 20px;
                    border-bottom: 1px solid var(--border-color, #e2e8f0);
                ">
                    <div>
                        <h2 style="font-size:20px;margin:0 0 4px;">
                            Tag Someone
                        </h2>
                        <p style="
                            margin:0;
                            font-size:13px;
                            color:var(--muted-text,#64748b);
                        ">
                            Find a PATRIODX account
                        </p>
                    </div>

                    <button
                        type="button"
                        data-picker-close
                        aria-label="Close"
                        style="
                            width:40px;
                            min-width:40px;
                            height:40px;
                            padding:0;
                            border-radius:50%;
                            background:var(--input-bg,#f1f5f9);
                            color:var(--text-color,#0f172a);
                            font-size:23px;
                        "
                    >×</button>
                </header>

                <div style="padding:18px 20px 10px;">
                    <input
                        type="search"
                        data-picker-search
                        placeholder="Search by name or @username..."
                        autocomplete="off"
                        style="
                            width:100%;
                            min-height:48px;
                            padding:12px 15px;
                            border:1px solid var(--border-color,#cbd5e1);
                            border-radius:12px;
                            background:var(--input-bg,#f8fafc);
                            color:var(--text-color,#0f172a);
                            font-size:15px;
                            outline-offset:2px;
                        "
                    >
                </div>

                <div
                    data-picker-results
                    aria-live="polite"
                    style="
                        min-height:130px;
                        overflow-y:auto;
                        padding:8px 14px 18px;
                    "
                >
                    <p style="
                        padding:22px 8px;
                        text-align:center;
                        color:var(--muted-text,#64748b);
                        font-size:14px;
                    ">
                        Type a name or username to find people.
                    </p>
                </div>
            </section>
        `;

        document.body.appendChild(overlay);

        const searchInput =
            overlay.querySelector("[data-picker-search]");

        const results =
            overlay.querySelector("[data-picker-results]");

        let finished = false;
        let searchTimer;
        let requestNumber = 0;

        function closePicker(profile = null) {
            if (finished) return;

            finished = true;
            clearTimeout(searchTimer);
            document.removeEventListener("keydown", onKeyDown);
            overlay.remove();
            resolve(profile);
        }

        function onKeyDown(event) {
            if (event.key === "Escape") {
                closePicker();
            }
        }

        function showMessage(message) {
            results.replaceChildren();

            const paragraph = document.createElement("p");

            paragraph.textContent = message;
            paragraph.style.cssText = `
                padding:22px 8px;
                text-align:center;
                color:var(--muted-text,#64748b);
                font-size:14px;
            `;

            results.appendChild(paragraph);
        }

        function addProfileRow(profile) {
            const button = document.createElement("button");

            button.type = "button";
            button.style.cssText = `
                display:flex;
                align-items:center;
                gap:12px;
                width:100%;
                min-height:68px;
                padding:10px;
                margin:0 0 5px;
                text-align:left;
                color:var(--text-color,#0f172a);
                background:transparent;
                border-radius:13px;
                box-shadow:none;
                transform:none;
            `;

            const avatar = document.createElement("img");

            avatar.alt = "";
            avatar.loading = "lazy";
            avatar.style.cssText = `
                width:46px;
                height:46px;
                flex:0 0 46px;
                border-radius:50%;
                object-fit:cover;
                background:var(--input-bg,#e2e8f0);
            `;

            if (profile.avatar_url) {
                avatar.src = profile.avatar_url;
            } else {
                avatar.style.display = "none";
            }

            avatar.addEventListener("error", function () {
                avatar.style.display = "none";
            });

            const details = document.createElement("span");

            details.style.cssText = `
                display:flex;
                flex-direction:column;
                min-width:0;
                flex:1;
            `;

            const displayName = document.createElement("strong");

            displayName.textContent =
                profile.display_name ||
                profile.username ||
                "PATRIODX User";

            displayName.style.cssText = `
                font-size:14px;
                overflow-wrap:anywhere;
            `;

            const username = document.createElement("span");

            username.textContent = profile.username
                ? "@" + profile.username
                : "PATRIODX member";

            username.style.cssText = `
                font-size:12px;
                color:var(--muted-text,#64748b);
                overflow-wrap:anywhere;
            `;

            const selectLabel = document.createElement("span");

            selectLabel.textContent = "Select";
            selectLabel.style.cssText = `
                font-size:12px;
                font-weight:700;
                color:#2563eb;
            `;

            details.append(displayName, username);
            button.append(avatar, details, selectLabel);

            button.addEventListener("mouseenter", function () {
                button.style.background =
                    "var(--input-bg,#f1f5f9)";
            });

            button.addEventListener("mouseleave", function () {
                button.style.background = "transparent";
            });

            button.addEventListener("click", function () {
                closePicker(profile);
            });

            results.appendChild(button);
        }

        async function searchProfiles() {
            const query = searchInput.value
                .trim()
                .replace(/^@+/, "")
                .replace(/[%_,()]/g, "");

            const thisRequest = ++requestNumber;

            if (query.length < 2) {
                showMessage(
                    "Type at least 2 characters to search."
                );
                return;
            }

            showMessage("Searching PATRIODX accounts...");

            try {
                const { data, error } = await supabaseClient
                    .from("profiles")
                    .select(
                        "id, username, display_name, avatar_url"
                    )
                    .neq("id", currentUser.id)
                    .or(
                        "username.ilike.%" + query +
                        "%,display_name.ilike.%" + query + "%"
                    )
                    .order("username", { ascending: true })
                    .limit(10);

                if (finished || thisRequest !== requestNumber) {
                    return;
                }

                if (error) throw error;

                results.replaceChildren();

                if (!data || data.length === 0) {
                    showMessage("No matching PATRIODX accounts found.");
                    return;
                }

                data.forEach(addProfileRow);

            } catch (error) {
                console.error(
                    "PATRIODX tag search failed:",
                    error
                );

                if (thisRequest === requestNumber) {
                    showMessage(
                        "Couldn't load accounts. Please try again."
                    );
                }
            }
        }

        searchInput.addEventListener("input", function () {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(searchProfiles, 250);
        });

        overlay.querySelector("[data-picker-close]")
            .addEventListener("click", function () {
                closePicker();
            });

        overlay.addEventListener("click", function (event) {
            if (event.target === overlay) {
                closePicker();
            }
        });

        document.addEventListener("keydown", onKeyDown);

        searchInput.focus();
    });
}
function setupSocialTagMentionButtons() {
    const tagButton = document.getElementById("socialTagButton");
    const mentionButton = document.getElementById("socialMentionButton");

    if (tagButton && tagButton.dataset.handlerReady !== "true") {
        tagButton.dataset.handlerReady = "true";


      tagButton.addEventListener("click", async function () {
          const profile = await showPATRIODXUserPicker();

          if (!profile || !profile.username) {
              return;
          }

          insertSocialComposerText("@" + profile.username);
      });
    }

    if (mentionButton && mentionButton.dataset.handlerReady !== "true") {
        mentionButton.dataset.handlerReady = "true";

        mentionButton.addEventListener("click", function () {
            insertSocialComposerText("@");
        });
    }
}

setupSocialTagMentionButtons();

/* =========================================================
   START SOCIAL
========================================================= */

if (socialFeed) {

    loadSocialPosts();
}

/* =========================================================
PATRIODX THREE-DOT POST MENU
========================================================= */
function toggleSocialPostMenu(postId, event) {
    event?.preventDefault();
    event?.stopPropagation();

   const menu = event?.currentTarget
    ?.closest(".social-post-menu-actions")
    ?.querySelector(".social-post-dropdown");
    if (!menu) {
        console.error(
            "PATRIODX: Post menu not found:",
            postId
        );
        return;
    }

    const shouldOpen = menu.hidden;

    // Close all other menus first.
    document.querySelectorAll(".social-post-dropdown").forEach(item => {
        item.hidden = true;
        item.style.removeProperty("top");
        item.style.removeProperty("left");
        item.style.removeProperty("right");
        item.style.removeProperty("bottom");
    });

    document.querySelectorAll(".social-post-menu-toggle").forEach(button => {
        button.setAttribute("aria-expanded", "false");
    });

    if (!shouldOpen) {
        return;
    }

    const button = event?.currentTarget;

    if (!button) {
        console.error("PATRIODX: Menu trigger button not found.");
        return;
    }

    // Reveal the menu so its dimensions can be measured.
    menu.hidden = false;

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const margin = 12;
    const gap = 8;

    const buttonRect = button.getBoundingClientRect();

    // Override conflicting CSS positioning rules.
    menu.style.setProperty("position", "fixed", "important");
    menu.style.setProperty("right", "auto", "important");
    menu.style.setProperty("bottom", "auto", "important");
    menu.style.setProperty("width", "min(300px, calc(100vw - 24px))", "important");
    menu.style.setProperty("max-width", "calc(100vw - 24px)", "important");
    menu.style.setProperty(
        "max-height",
        `calc(100dvh - ${margin * 2}px)`,
        "important"
    );
    menu.style.setProperty("overflow-y", "auto", "important");
    menu.style.setProperty("overflow-x", "hidden", "important");
    menu.style.setProperty("z-index", "999999", "important");

    const menuRect = menu.getBoundingClientRect();
    const menuWidth = Math.min(
        menuRect.width,
        viewportWidth - margin * 2
    );
    const menuHeight = Math.min(
        menuRect.height,
        viewportHeight - margin * 2
    );

    // Align the menu's right edge with the trigger button.
    let left = buttonRect.right - menuWidth;

    // Keep the menu inside the horizontal screen edges.
    left = Math.max(
        margin,
        Math.min(left, viewportWidth - menuWidth - margin)
    );

    // Prefer opening below the button.
    let top = buttonRect.bottom + gap;

    // If there isn't enough room below, open above.
    if (
        top + menuHeight >
        viewportHeight - margin
    ) {
        const topPosition = buttonRect.top - menuHeight - gap;

        if (topPosition >= margin) {
            top = topPosition;
        } else {
            // If neither side has enough room, keep it onscreen.
            top = Math.max(
                margin,
                Math.min(
                    top,
                    viewportHeight - menuHeight - margin
                )
            );
        }
    }

    menu.style.setProperty("left", `${left}px`, "important");
    menu.style.setProperty("top", `${top}px`, "important");

    button.setAttribute("aria-expanded", "true");
}

// Keep the function accessible to inline onclick handlers.
window.toggleSocialPostMenu = toggleSocialPostMenu;
// Close post menus when clicking or tapping outside them.
document.addEventListener("click", function (event) {
    if (event.target.closest(".social-post-menu-actions")) {
        return;
    }

    document.querySelectorAll(".social-post-dropdown").forEach(menu => {
        menu.hidden = true;
        menu.style.removeProperty("top");
        menu.style.removeProperty("left");
        menu.style.removeProperty("right");
        menu.style.removeProperty("bottom");
    });

    document.querySelectorAll(".social-post-menu-toggle").forEach(button => {
        button.setAttribute("aria-expanded", "false");
    });
});
/* =========================================================
PATRIODX SAVED POSTS
========================================================= */

async function loadSavedPosts() {
const container = document.getElementById("savedPostsList");
if (!container) return;

if (!currentUser) {
    container.innerHTML = `
        <div class="social-empty-state">
            <h3>Please sign in</h3>
            <p>Sign in to view your saved posts.</p>
        </div>`;
    return;
}

container.innerHTML = `
    <div class="social-empty-state">
        <h3>Loading saved posts...</h3>
    </div>`;

try {
    const { data: savedItems, error: savedError } =
        await supabaseClient
            .from("saved_posts")
            .select("post_id")
            .eq("user_id", currentUser.id);

    if (savedError) throw savedError;

    if (!savedItems?.length) {
        container.innerHTML = `
            <div class="social-empty-state">
                <h3>No saved posts yet</h3>
                <p>Save a post from Social and it will appear here.</p>
            </div>`;
        return;
    }

    const postIds = [...new Set(savedItems.map(item => item.post_id))];

    const { data: posts, error: postsError } =
        await supabaseClient
            .from("posts")
            .select("*")
            .in("id", postIds)
            .order("created_at", { ascending: false });

    if (postsError) throw postsError;

    if (!posts?.length) {
        container.innerHTML = `
            <div class="social-empty-state">
                <h3>No available saved posts</h3>
                <p>The original posts may have been deleted.</p>
            </div>`;
        return;
    }

    const userIds = [...new Set(posts.map(post => post.user_id).filter(Boolean))];
    let profiles = [];

    if (userIds.length) {
        const { data, error } = await supabaseClient
            .from("profiles")
            .select("id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at")
            .in("id", userIds);

        if (error) throw error;
        profiles = data || [];
    }

    const profileMap = new Map(profiles.map(profile => [profile.id, profile]));

    container.innerHTML = posts.map(post => {
        const profile = profileMap.get(post.user_id);
        const author = profile?.display_name || profile?.username || "PATRIODX User";

        return `
            <article
    class="social-post-card saved-post-card"
    data-post-view-id="${safe(post.id)}"
>
                <div class="social-post-header">
                    <div class="social-post-avatar">
                        ${profile?.avatar_url
                            ? `<img src="${safe(profile.avatar_url)}" alt="${safe(author)}" loading="lazy">`
                            : `<span>${safe(author.charAt(0).toUpperCase())}</span>`}
                    </div>

                    <div class="social-post-author-area">
                        <div class="social-post-author">
                            ${safe(author)}
                            ${typeof getPATRIODXBadge === "function"
                                ? getPATRIODXBadge(profile)
                                : ""}
                        </div>
                        <div class="social-post-date">${formatDate(post.created_at)}</div>
                    </div>
                </div>

                ${post.content
                    ? `<div class="social-post-content">${renderClickableMentions(post.content)}</div>`
                    : ""}

                ${post.image_url
                    ? `<div class="social-media-wrapper">
                           <img src="${safe(post.image_url)}" class="social-post-image" alt="Post image" loading="lazy">
                       </div>`
                    : ""}

                ${post.video_url
                    ? `<div class="social-media-wrapper">
                           <video src="${safe(post.video_url)}" class="social-post-video" controls preload="metadata"></video>
                       </div>`
                    : ""}

                <div class="saved-post-actions">
                    <button type="button" class="secondary-btn" data-remove-saved-post="${safe(post.id)}">
                        <i data-lucide="bookmark-minus"></i>
                        Remove saved post
                    </button>
                </div>
            </article>`;
    }).join("");

    if (typeof lucide !== "undefined") lucide.createIcons();

} catch (error) {
    console.error("Load saved posts error:", error);
    container.innerHTML = `
        <div class="social-empty-state">
            <h3>Couldn't load saved posts</h3>
            <p>Please try again.</p>
        </div>`;
    showPATRIODXToast("Could not load saved posts.", "error");
}


}

window.loadSavedPosts = loadSavedPosts;

/* Remove a saved post without deleting the original post. */
async function removeSavedPost(postId, button) {
if (!currentUser || !postId) return;


if (button) {
    button.disabled = true;
    button.textContent = "Removing...";
}

try {
    const { error } = await supabaseClient
        .from("saved_posts")
        .delete()
        .eq("user_id", currentUser.id)
        .eq("post_id", postId);

    if (error) throw error;

    showPATRIODXToast("Post removed from your saved posts.", "success");
    await loadSavedPosts();

} catch (error) {
    console.error("Remove saved post error:", error);
    showPATRIODXToast("Could not remove this saved post.", "error");
    if (button) {
        button.disabled = false;
        button.textContent = "Remove saved post";
    }
}


}

document.getElementById("savedPostsList")?.addEventListener("click", event => {
const button = event.target.closest("[data-remove-saved-post]");
if (!button) return;

removeSavedPost(button.dataset.removeSavedPost, button);


});

/* Update one of the supported settings on a post owned by the user. */
async function toggleSocialPostSetting(postId, setting, value) {
const allowedSettings = [
"hide_like_count",
"hide_share_count",
"comments_enabled",
"is_pinned"
];

if (!currentUser) {
    showPATRIODXToast("Please sign in first.", "warning");
    return;
}

if (!allowedSettings.includes(setting)) {
    showPATRIODXToast("Invalid post setting.", "error");
    return;
}

try {
    const { data: post, error: lookupError } = await supabaseClient
        .from("posts")
        .select("id, user_id")
        .eq("id", postId)
        .maybeSingle();

    if (lookupError) throw lookupError;

    if (!post || post.user_id !== currentUser.id) {
        showPATRIODXToast(
            "You can only change settings on your own posts.",
            "warning"
        );
        return;
    }

    const { error } = await supabaseClient
        .from("posts")
        .update({ [setting]: Boolean(value) })
        .eq("id", postId)
        .eq("user_id", currentUser.id);

    if (error) throw error;

    document.querySelectorAll(".social-post-dropdown").forEach(menu => {
        menu.hidden = true;
    });

    showPATRIODXToast("Post setting updated.", "success");

    await loadSocialPosts();

    if (typeof loadHomePosts === "function") {
        await loadHomePosts();
    }
} catch (error) {
    console.error("Update post setting error:", error);

    showPATRIODXToast(
        error.message || "Could not update this post setting.",
        "error"
    );
}


}

/* Edit a post using an in-app modal; the database trigger enforces 15 minutes. */
async function editSocialPost(postId) {
if (!currentUser) {
showPATRIODXToast("Please sign in first.", "warning");
return;
}


try {
    const { data: post, error } = await supabaseClient
        .from("posts")
        .select("id, user_id, content, created_at")
        .eq("id", postId)
        .maybeSingle();

    if (error) throw error;

    if (!post || post.user_id !== currentUser.id) {
        showPATRIODXToast("You can only edit your own posts.", "warning");
        return;
    }

    const age = Date.now() - new Date(post.created_at).getTime();

    if (!Number.isFinite(age) || age > 15 * 60 * 1000) {
        showPATRIODXToast(
            "Posts can only be edited within 15 minutes of creation.",
            "warning"
        );
        await loadSocialPosts();
        return;
    }

    const overlay = document.createElement("div");
    overlay.className = "patriodx-confirm-overlay";

    overlay.innerHTML = `
        <div class="patriodx-confirm-modal social-post-edit-modal"
             role="dialog"
             aria-modal="true"
             aria-labelledby="socialPostEditTitle">
            <h3 id="socialPostEditTitle">Edit post</h3>
            <p>Update the text of your post.</p>

            <textarea
                class="patriodx-input social-post-edit-textarea"
                aria-label="Post text"
                maxlength="5000"
                rows="7"
            ></textarea>

            <div class="patriodx-confirm-actions">
                <button type="button"
                        class="secondary-btn"
                        data-edit-cancel>
                    Cancel
                </button>
                <button type="button"
                        class="primary-btn"
                        data-edit-save>
                    Save changes
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    const textarea = overlay.querySelector("textarea");
    const cancelButton = overlay.querySelector("[data-edit-cancel]");
    const saveButton = overlay.querySelector("[data-edit-save]");

    textarea.value = post.content || "";
    textarea.focus();

    cancelButton.addEventListener("click", () => overlay.remove());

    overlay.addEventListener("click", event => {
        if (event.target === overlay) overlay.remove();
    });

    saveButton.addEventListener("click", async () => {
        const content = textarea.value.trim();

        if (!content) {
            showPATRIODXToast("Post text cannot be empty.", "warning");
            textarea.focus();
            return;
        }

        saveButton.disabled = true;
        saveButton.textContent = "Saving...";

        try {
            const { error: updateError } = await supabaseClient
                .from("posts")
                .update({
                    content,
                    updated_at: new Date().toISOString()
                })
                .eq("id", postId)
                .eq("user_id", currentUser.id);

            if (updateError) throw updateError;

            overlay.remove();

            showPATRIODXToast("Post updated successfully.", "success");

            await loadSocialPosts();

            if (typeof loadHomePosts === "function") {
                await loadHomePosts();
            }
        } catch (updateError) {
            console.error("Edit post error:", updateError);

            showPATRIODXToast(
                updateError.message ||
                    "Could not edit this post.",
                "error"
            );

            saveButton.disabled = false;
            saveButton.textContent = "Save changes";
        }
    });
} catch (error) {
    console.error("Load post for editing error:", error);

    showPATRIODXToast(
        error.message || "Could not open the post editor.",
        "error"
    );
}


}

/* =========================================================
   GLOBAL FUNCTIONS
========================================================= */

window.likeSocialPost =
    likeSocialPost;

window.toggleComments =
    toggleComments;

window.submitSocialComment =
    submitSocialComment;

window.shareSocialPost =
    shareSocialPost;

window.clearSocialMedia =
    clearSocialMedia;

window.deleteSocialPost =
    deleteSocialPost;

window.reportSocialPost =
    reportSocialPost;
    window.toggleSocialPostMenu = toggleSocialPostMenu;
window.saveSocialPost = saveSocialPost;
window.toggleSocialPostSetting = toggleSocialPostSetting;
window.editSocialPost = editSocialPost;
function getPATRIODXBadge(profile) {
    if (!profile) return "";

    // Gold founder badge — preserve the existing design.
    if (profile.is_owner) {
        return `
            <span
                class="patriodx-verification-badge owner-badge"
                title="PATRIODX Founder"
                aria-label="PATRIODX Founder"
            >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path class="patriodx-badge-shield"
                        d="M12 1.5 14.7 3l3.1-.1 1.1 2.9 2.5 1.8-.8 3 1 2.9-2.1 2.2-.5 3-3 .7L12 21.5l-3-2.1-3-.7-.5-3-2.1-2.2 1-2.9-.8-3 2.5-1.8 1.1-2.9 3.1.1Z"
                    />
                    <path class="patriodx-badge-symbol"
                        d="m8.5 11.5 2.2 2.2 4.8-5"
                    />
                    <path class="patriodx-badge-star"
                        d="m12 5.8.8 1.6 1.8.3-1.3 1.3.3 1.8-1.6-.9-1.6.9.3-1.8-1.3-1.3 1.8-.3Z"
                    />
                </svg>
            </span>
        `;
    }

    if (!profile.is_verified) return "";

    // Hide expired verification.
    if (profile.verification_expires_at) {
        const expiresAt = new Date(profile.verification_expires_at);

        if (
            !Number.isNaN(expiresAt.getTime()) &&
            expiresAt <= new Date()
        ) {
            return "";
        }
    }

    // Blue scalloped verification badge.
    return `
        <span
            class="patriodx-verification-badge verified-badge"
            title="PATRIODX Verified"
            aria-label="PATRIODX Verified"
        >
            <svg viewBox="0 0 24 24" aria-hidden="true">
               <path class="patriodx-badge-shield"
    d="M12 1.5 14.7 3l3.1-.1 1.1 2.9 2.5 1.8-.8 3 1 2.9-2.1 2.2-.5 3-3 .7L12 21.5l-3-2.1-3-.7-.5-3-2.1-2.2 1-2.9-.8-3 2.5-1.8 1.1-2.9 3.1.1Z"
/>
                <path class="patriodx-badge-symbol"
                    d="m7.5 12 3 3 6-6"
                />
            </svg>
        </span>
    `;
}

window.getPATRIODXBadge = getPATRIODXBadge;
/* =========================================================
   PATRIODX HOME FEED
========================================================= */

const homeFeed =
    document.getElementById("homeFeed");
async function loadHomePosts() {
    if (!homeFeed) return;

    homeFeed.innerHTML = `
        <div class="social-empty-state">
            <h3>Loading your feed...</h3>
            <p>Please wait.</p>
        </div>
    `;

    try {
        const { data: posts, error } = await supabaseClient
            .from("posts")
            .select("*")
            .order("created_at", { ascending: false });

        if (error) throw error;

        if (!posts || posts.length === 0) {
           homeFeed.innerHTML = `
    <div class="social-empty-state">
        <h3>No posts yet</h3>
        <p>Be the first to share something with the PATRIODX community.</p>
    </div>
`;

const marketplaceProducts =
    await loadHomeMarketplaceProducts();

homeFeed.insertAdjacentHTML(
    "beforeend",
    renderHomeMarketplaceProducts(marketplaceProducts)
);

return;
        }

        const userIds = [
            ...new Set(posts.map(post => post.user_id).filter(Boolean))
        ];

        let profiles = [];

        if (userIds.length) {
            const { data, error: profileError } = await supabaseClient
                .from("profiles")
                .select(
                    "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
                )
                .in("id", userIds);

            if (profileError) {
                console.error("Home profile lookup failed:", profileError);
            } else {
                profiles = data || [];
            }
        }

        const profileMap = new Map(
            profiles.map(profile => [profile.id, profile])
        );
// Preload comments for the first three Home posts.
const preloadHomeComments = () => {
    posts.slice(0, 3).forEach(post => {
        preloadProfileViewerComments(post.id);
    });
};

if ("requestIdleCallback" in window) {
    requestIdleCallback(preloadHomeComments, {
        timeout: 1500
    });
} else {
    setTimeout(preloadHomeComments, 300);
}
      /* =========================================================
   GET HOME POST COUNTS — BATCH
========================================================= */

let homeCountsMap = new Map();

try {
    homeCountsMap = await getSocialCountsBatch(
        posts.map(post => post.id)
    );
} catch (error) {
    console.error(
        "Could not load Home post counts:",
        error
    );
}

const postsWithCounts = posts.map(post => {
    const counts = homeCountsMap.get(String(post.id));

    return {
        ...post,
        likes: counts?.likes ?? 0,
        comments: counts?.comments ?? 0
    };
});
        homeFeed.innerHTML = postsWithCounts.map(post => {
            const profile = profileMap.get(post.user_id);
            const isOwnPost = post.user_id === currentUser?.id;

            const author =
                profile?.display_name ||
                profile?.username ||
                (isOwnPost
                    ? currentUser?.user_metadata?.full_name || "You"
                    : "PATRIODX User");

            const avatar = profile?.avatar_url
                ? `
                    <img
                        src="${safe(profile.avatar_url)}"
                        alt="${safe(author)}"
                        loading="lazy"
                    >
                `
                : `<i data-lucide="user"></i>`;

            const badge =
                typeof getPATRIODXBadge === "function"
                    ? getPATRIODXBadge(profile)
                    : "";

            const image = post.image_url
                ? `
                    <div class="social-media-wrapper">
                        <img
                            src="${safe(post.image_url)}"
                            class="social-post-image"
                            alt="Photo shared by ${safe(author)}"
                            loading="lazy"
                        >
                    </div>
                `
                : "";

            const video = post.video_url
                ? `
                    <div class="social-media-wrapper">
                       <video
    src="${safe(post.video_url)}"
    class="social-post-video"
    controls
    muted
    playsinline
    loop
    preload="metadata"
></video>
                    </div>
                `
                : "";

            return `
               <article
    class="social-post-card home-feed-post"
    id="home-post-${post.id}"
    data-post-view-id="${post.id}"
>
                    <header class="social-post-header">
                       <div
    class="social-post-avatar"
    data-profile-user-id="${safe(post.user_id)}"
    role="button"
    tabindex="0"
    aria-label="View ${safe(author)}'s profile"
>
                            ${avatar}
                        </div>

                        <div class="social-post-author-area">
                           <div
    class="social-post-author"
    data-profile-user-id="${safe(post.user_id)}"
    role="button"
    tabindex="0"
    aria-label="View ${safe(author)}'s profile"
>
                                ${safe(author)}
                                ${badge}
                                ${
                                    isOwnPost
                                        ? '<span class="social-post-you">You</span>'
                                        : ""
                                }
                            </div>
${profile?.username ? `
    <div class="social-post-username">
        @${safe(profile.username)}
    </div>
` : ""}
                            <div class="social-post-date">
                              ${formatRelativeTime(post.created_at)}
                            </div>
                                               </div>

                        <div class="social-post-menu-actions">
                            <button
                                type="button"
                                class="social-post-icon-button social-post-menu-toggle"
                                onclick="toggleSocialPostMenu('${post.id}', event)"
                                title="Post options"
                                aria-label="Post options"
                                aria-expanded="false"
                                aria-controls="social-post-menu-${post.id}"
                            >
                                <i data-lucide="more-horizontal"></i>
                            </button>

                            <div
                                class="social-post-dropdown"
                                id="social-post-menu-${post.id}"
                                hidden
                            >
                                <button
                                    type="button"
                                    class="social-post-menu-item"
                                    onclick="saveSocialPost('${post.id}')"
                                >
                                    <i data-lucide="bookmark"></i>
                                    <span>Save post</span>
                                </button>

                                ${
                                    isOwnPost
                                        ? `
                                            <button type="button" class="social-post-menu-item"
                                                onclick="toggleSocialPostSetting('${post.id}', 'hide_like_count', ${!post.hide_like_count})">
                                                <i data-lucide="heart"></i>
                                                <span>${post.hide_like_count ? "Show like count" : "Hide like count"}</span>
                                            </button>

                                            <button type="button" class="social-post-menu-item"
                                                onclick="toggleSocialPostSetting('${post.id}', 'hide_share_count', ${!post.hide_share_count})">
                                                <i data-lucide="share-2"></i>
                                                <span>${post.hide_share_count ? "Show share count" : "Hide share count"}</span>
                                            </button>

                                            <button type="button" class="social-post-menu-item"
                                                onclick="toggleSocialPostSetting('${post.id}', 'comments_enabled', ${post.comments_enabled === false})">
                                                <i data-lucide="message-circle"></i>
                                                <span>${post.comments_enabled === false ? "Turn on commenting" : "Turn off commenting"}</span>
                                            </button>

                                            <button type="button" class="social-post-menu-item"
                                                onclick="editSocialPost('${post.id}')"
                                                ${Date.now() - new Date(post.created_at).getTime() > 15 * 60 * 1000 ? "disabled" : ""}>
                                                <i data-lucide="pencil"></i>
                                                <span>Edit post</span>
                                            </button>

                                            <button type="button" class="social-post-menu-item"
                                                onclick="toggleSocialPostSetting('${post.id}', 'is_pinned', ${!post.is_pinned})">
                                                <i data-lucide="pin"></i>
                                                <span>${post.is_pinned ? "Unpin from profile" : "Pin to profile"}</span>
                                            </button>

                                            <button type="button" class="social-post-menu-item social-post-delete-item"
                                                onclick="deleteSocialPost('${post.id}')">
                                                <i data-lucide="trash-2"></i>
                                                <span>Delete post</span>
                                            </button>
                                        `
                                        : `
                                            <button type="button" class="social-post-menu-item"
                                                onclick="reportSocialPost('${post.id}')">
                                                <i data-lucide="flag"></i>
                                                <span>Report post</span>
                                            </button>
                                        `
                                }
                            </div>
                        </div>
                    </header>

                    ${
                        post.content
                            ? `
<div class="social-post-content">
    ${renderClickableMentions(post.content)}
</div>


                            `
                            : ""
                    }
${renderPATRIODXPostLink(post.link_url)}
                    ${image}
                    ${video}

                    <div class="social-post-stats">
                        <span>
                            <i data-lucide="heart"></i>
                            ${formatPATRIODXCount(Number(post.likes) || 0)} likes
                        </span>

                        <span>
                            <i data-lucide="message-circle"></i>
                            ${formatPATRIODXCount(Number(post.comments) || 0)} comments
                        </span>
                    </div>

                    <div class="social-post-actions-bar home-feed-actions">
                        <button
                            type="button"
                           class="social-action-button social-like-button"
data-post-id="${post.id}"
                            onclick="likeSocialPost('${post.id}')"
                            aria-label="Like post"
                        >
                            <i data-lucide="heart"></i>
                            <span>Like</span>
                        </button>

                        <button
                            type="button"
                            class="social-action-button"
                            onclick="toggleHomeComments('${post.id}')"
                            aria-label="Comment on post"
                        >
                            <i data-lucide="message-circle"></i>
                            <span>Comment</span>
                        </button>

                        <button
                            type="button"
                            class="social-action-button"
                            onclick="shareSocialPost('${post.id}')"
                            aria-label="Share post"
                        >
                            <i data-lucide="share-2"></i>
                            <span>Share</span>
                        </button>
                    </div>
                </article>
            `;
               }).join("");

        // Add Marketplace Picks to Home, not Social.
        const marketplaceProducts =
            await loadHomeMarketplaceProducts();

        homeFeed.insertAdjacentHTML(
            "beforeend",
            renderHomeMarketplaceProducts(marketplaceProducts)
        );

        observePATRIODXFeedVideos(homeFeed);
        // Open Home feed posts in the full post-details viewer.
homeFeed.querySelectorAll(".home-feed-post").forEach((card, index) => {
    const post = posts[index];
    if (!post) return;

    card.addEventListener("click", function (event) {
        // Preserve existing post controls and profile navigation.
        if (
            event.target.closest(
                'button, a, input, textarea, select, video, [data-profile-user-id], .social-post-menu-actions'
            )
        ) {
            return;
        }

      openProfilePostViewer({
    postId: post.id,
    imageUrl: post.image_url || "",
    videoUrl: post.video_url || "",
    author: post.author_name || post.display_name || "PATRIODX User",
    caption: post.content || "",
    createdAt: post.created_at || null,
    sourceSection: "home"
});
    });
});
// Open the author's public profile from Home posts.
homeFeed.querySelectorAll("[data-profile-user-id]").forEach(element => {
    element.style.cursor = "pointer";

    element.addEventListener("click", function () {
        const userId = this.getAttribute("data-profile-user-id");

        if (userId) {
            loadPublicProfile(userId);
        }
    });

    element.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            this.click();
        }
    });
});
        if (window.lucide) {
            window.lucide.createIcons();
        }

    } catch (error) {
        console.error("Could not load PATRIODX Home feed:", error);

        homeFeed.innerHTML = `
            <div class="social-empty-state">
                <h3>Could not load your feed</h3>
                <p>Please refresh the page and try again.</p>
            </div>
        `;
    }
}
/* =========================================================
PATRIODX HOME POST STATS
========================================================= */

async function refreshHomePostStats(postId) {
if (!postId) return;


const statsElement = document.querySelector(
    `#home-post-${postId} .social-post-stats`
);

if (!statsElement) return;

try {
    const counts = await getSocialCounts(postId);

    statsElement.innerHTML = `
        <span>
            <i data-lucide="heart"></i> ${formatPATRIODXCount(counts.likes)}
        </span>
        <span>
            <i data-lucide="message-circle"></i> ${formatPATRIODXCount(counts.comments)}
        </span>
    `;

    if (window.lucide) {
        window.lucide.createIcons();
    }
} catch (error) {
    console.error(
        "PATRIODX: Could not refresh home post statistics:",
        error
    );
}


}

window.refreshHomePostStats = refreshHomePostStats;
async function refreshBothPostStats(postId) {
    if (!postId) return null;

    try {
        const counts = await getSocialCounts(postId);

        // Update Like and Comment counts inside post action buttons.
        document.querySelectorAll(
            ".social-post-actions-bar button[data-post-id], .patriodx-reel-actions button[data-post-id]"
        ).forEach(button => {
            if (String(button.dataset.postId) !== String(postId)) {
                return;
            }

            const count = button.querySelector(
                "[data-action-count]"
            );

            if (!count) return;

            if (count.dataset.actionCount === "likes") {
                count.textContent = formatPATRIODXCount(counts.likes);
            }

            if (count.dataset.actionCount === "comments") {
                count.textContent = formatPATRIODXCount(counts.comments);
            }
        });

        // Update the open post viewer.
        if (
            String(window.currentProfileViewerPostId) === String(postId)
        ) {
            const viewerLikeCount = document.getElementById(
                "profilePostViewerLikeCount"
            );

            const viewerLikeActionCount = document.getElementById(
                "profilePostViewerLikeActionCount"
            );

            const viewerCommentActionCount = document.getElementById(
                "profilePostViewerCommentCount"
            );

            if (viewerLikeCount) {
                viewerLikeCount.textContent =
                    `${formatPATRIODXCount(counts.likes)} ${counts.likes === 1 ? "like" : "likes"}`;
            }

            if (viewerLikeActionCount) {
                viewerLikeActionCount.textContent = formatPATRIODXCount(counts.likes);
            }

            if (viewerCommentActionCount) {
                viewerCommentActionCount.textContent = formatPATRIODXCount(counts.comments);
            }
        }

        if (window.lucide) {
            window.lucide.createIcons();
        }

        return counts;

    } catch (error) {
        console.error(
            "PATRIODX: Could not refresh post statistics:",
            error
        );

        return null;
    }
}
/* =========================================================
   PATRIODX HOME COMMENTS
========================================================= */

async function toggleHomeComments(postId) {
    if (window.matchMedia("(max-width: 768px)").matches) {
        openPATRIODXComments(postId);
        return;
    }
    const existing =
        document.getElementById(
            `home-comments-${postId}`
        );

    if (existing) {
        existing.remove();
        return;
    }

    const post =
        document.getElementById(
            `home-post-${postId}`
        );

    if (!post) return;

    const commentsBox =
        document.createElement("div");

    commentsBox.id =
        `home-comments-${postId}`;

    commentsBox.className =
        "social-comments";

    commentsBox.innerHTML = `
        <div class="social-comments-loading">
            Loading comments...
        </div>
    `;

    post.appendChild(commentsBox);

    const {
        data: comments,
        error
    } = await supabaseClient
        .from("comments")
        .select("*")
        .eq("post_id", postId)
        .order("created_at", {
            ascending: true
        });

    if (error) {

        console.error(
            "Could not load Home comments:",
            error
        );

        commentsBox.innerHTML = `
            <div class="social-comments-loading">
                Could not load comments.
            </div>
        `;

        return;
    }
const commentUserIds = [
    ...new Set(
        (comments || [])
            .map(comment => comment.user_id)
            .filter(Boolean)
    )
];

let commentProfiles = [];

if (commentUserIds.length) {
    const { data: profiles, error: profileError } =
        await supabaseClient
            .from("profiles")
   .select(`
    id,
    username,
    display_name,
    avatar_url,
    is_verified,
    is_owner,
    verification_expires_at
`)
            .in("id", commentUserIds);

    if (profileError) {
        console.error(
            "Could not load Home comment profiles:",
            profileError
        );
    } else {
        commentProfiles = profiles || [];
    }
}

const commentProfileMap = new Map(
    commentProfiles.map(profile => [
        profile.id,
        profile
    ])
);
    commentsBox.innerHTML = `
        <div
            id="home-comments-list-${postId}"
            class="social-comments-list"
        >
            ${
                comments?.length
                    ? comments.map(comment => {
    const profile = commentProfileMap.get(comment.user_id);

    const displayName =
        profile?.display_name ||
        profile?.username ||
        "PATRIODX User";

    const username = profile?.username
        ? `@${safe(profile.username)}`
        : "";

  const avatar = profile?.avatar_url
    ? `<img src="${safe(profile.avatar_url)}"
            alt="${safe(displayName)}"
            loading="lazy"
            onerror="this.style.display='none';">`
    : `<span>${safe(displayName.charAt(0).toUpperCase())}</span>`;

const profileUserId = profile?.id || comment.user_id;

    return `
        <div class="social-comment">
          <button
    type="button"
    class="social-comment-avatar"
    data-profile-user-id="${safe(profileUserId)}"
    aria-label="Open ${safe(displayName)}'s profile"
>
    ${avatar}
</button>

            <div class="social-comment-body">
            <strong
    class="social-comment-author-name"
    data-profile-user-id="${safe(profileUserId)}"
    role="button"
    tabindex="0"
>
    ${safe(displayName)}
    ${username
        ? `<span class="social-comment-username">${username}</span>`
        : ""
    }
    ${profile && typeof getPATRIODXBadge === "function"
        ? getPATRIODXBadge(profile)
        : ""
    }
</strong>

                <p>
                    ${renderClickableMentions(comment.content || "")}
                </p>
<small>
    ${formatRelativeTime(comment.created_at)}
</small>
            </div>
        </div>
    `;
}).join("")
                    : `
                        <div class="social-comments-loading">
                            No comments yet.
                        </div>
                    `
            }
        </div>

        <form
            class="social-comment-form"
            onsubmit="submitHomeComment(event, '${postId}')"
        >
            <input
                type="text"
                id="home-comment-input-${postId}"
                placeholder="Write a comment..."
                maxlength="1000"
                autocomplete="off"
                required
            >

            <button type="submit">
                Send
            </button>
        </form>
    `;

    // Make comment avatars and names open the commenter's profile.
    commentsBox.addEventListener("click", function (event) {
        const link = event.target.closest("[data-profile-user-id]");

        if (!link || !commentsBox.contains(link)) return;

        const userId = link.dataset.profileUserId;
        if (!userId) return;

        event.preventDefault();

        loadPublicProfile(userId);
    });
}
async function submitHomeComment(event, postId) {
    event.preventDefault();

    if (!currentUser) {
        showPATRIODXToast(
            "Please sign in before commenting.",
            "warning"
        );
        return;
    }

    const form = event.target;
    const input = document.getElementById(
        `home-comment-input-${postId}`
    );
    const button = event.submitter ||
        form.querySelector('button[type="submit"]');

    if (!postId || !input || !button) return;

    const content = input.value.trim();
    if (!content) return;

    button.disabled = true;
button.setAttribute("aria-busy", "true");

    try {
        await createPATRIODXComment(postId, content);

        const commentsBox = document.getElementById(
            `home-comments-${postId}`
        );

        if (commentsBox) {
            commentsBox.remove();
        }

        await toggleHomeComments(postId);
       await refreshBothPostStats(postId);

    } catch (error) {
        console.error("Home comment submission failed:", error);

        showPATRIODXToast(
            "Could not post comment: " +
            (error.message || "Please try again."),
            "error"
        );

        button.disabled = false;
        button.textContent = "Send";
    }
}
window.toggleHomeComments =
    toggleHomeComments;

window.submitHomeComment =
    submitHomeComment;
/* =========================================================
   PATRIODX MESSAGING
========================================================= */

const conversationList =
    document.getElementById("conversationList");

const messageList =
    document.getElementById("messageList");

const messageForm =
    document.getElementById("messageForm");

const messageInput =
    document.getElementById("messageInput");

const messageSendButton =
    document.getElementById("messageSendButton");

const newConversationButton =
    document.getElementById("newConversationButton");

let activeConversationId = null;

let messagingRealtimeChannel = null;
let messagingInboxRealtimeChannel = null;
let messagingInboxRefreshTimer = null;
let patriodxBlockMonitorTimer = null;
let patriodxBlockMonitorChecking = false;
let patriodxBlockMonitorRunId = 0;
function stopPATRIODXBlockMonitor() {
    patriodxBlockMonitorRunId++;

    if (patriodxBlockMonitorTimer) {
        clearInterval(patriodxBlockMonitorTimer);
        patriodxBlockMonitorTimer = null;
    }

    patriodxBlockMonitorChecking = false;
}
function clearBlockedConversation(conversationId) {
if (activeConversationId !== conversationId) return;


stopPATRIODXBlockMonitor();

// Stop any pending typing indicator.
if (window.patriodxTypingStopTimer) {
    clearTimeout(window.patriodxTypingStopTimer);
    window.patriodxTypingStopTimer = null;
}

if (window.patriodxTypingSendStop) {
    window.patriodxTypingSendStop();
    window.patriodxTypingSendStop = null;
}

// Remove the old conversation's typing handler.
if (messageInput?._patriodxTypingHandler) {
    messageInput.removeEventListener(
        "input",
        messageInput._patriodxTypingHandler
    );

    messageInput._patriodxTypingHandler = null;
}

// Clear the typing indicator.
const typingIndicator = document.getElementById(
    "patriodxTypingIndicator"
);

if (typingIndicator) {
    typingIndicator.textContent = "";
    typingIndicator.classList.remove("is-typing");
}
// Cancel any pending active-chat reconnect.
if (window.patriodxActiveChatReconnectTimer) {
    clearTimeout(window.patriodxActiveChatReconnectTimer);
    window.patriodxActiveChatReconnectTimer = null;
}

// Invalidate pending message loads.
window.patriodxMessageLoadToken =
    (window.patriodxMessageLoadToken || 0) + 1;

// Cancel pending conversation-opening requests.
window.patriodxOpenConversationRequestId =
    (window.patriodxOpenConversationRequestId || 0) + 1;

cancelPATRIODXVoiceRecording();
activeConversationId = null;

// Remove the active conversation's realtime subscription.
if (messagingRealtimeChannel) {
    void supabaseClient.removeChannel(messagingRealtimeChannel);
    messagingRealtimeChannel = null;
}

const chatHeader = document.getElementById("chatHeader");
const messagingSection = document.getElementById("messaging");

if (chatHeader) chatHeader.innerHTML = "";

if (messageList) {
    messageList.innerHTML = `
        <div class="messaging-empty-state">
            <h3>Conversation unavailable</h3>
            <p>This conversation is no longer available.</p>
        </div>
    `;
}

if (messageInput) {
    messageInput.value = "";
    messageInput.disabled = true;
}

if (messageSendButton) {
    messageSendButton.disabled = true;
}

messagingSection?.classList.remove("mobile-chat-open");

showPATRIODXToast(
    "This conversation is no longer available.",
    "info"
);


}
function startPATRIODXBlockMonitor(conversationId) {
    stopPATRIODXBlockMonitor();

    if (!conversationId) return;

    const monitorRunId = patriodxBlockMonitorRunId;
    let checking = false;

    patriodxBlockMonitorTimer = setInterval(async () => {
        if (
            checking ||
            monitorRunId !== patriodxBlockMonitorRunId ||
            activeConversationId !== conversationId
        ) {
            return;
        }

        checking = true;

        try {
            const { data, error } = await supabaseClient.rpc(
                "conversation_has_blocked_member",
                {
                    target_conversation_id: conversationId
                }
            );

            // Ignore responses belonging to an older conversation.
            if (
                monitorRunId !== patriodxBlockMonitorRunId ||
                activeConversationId !== conversationId
            ) {
                return;
            }

            if (error) {
                console.error(
                    "Conversation block check failed:",
                    error
                );
                return;
            }

            if (data === true) {
                clearBlockedConversation(conversationId);
            }

        } catch (error) {
            console.error(
                "Conversation block monitor failed:",
                error
            );
        } finally {
            checking = false;
        }
    }, 5000);
}
// =========================================================
// NEW CONVERSATION USER PICKER
// =========================================================

const newConversationModal =
    document.getElementById(
        "newConversationModal"
    );

const closeNewConversationModal =
    document.getElementById(
        "closeNewConversationModal"
    );
function closeNewConversationPicker() {
    if (!newConversationModal) return;

    newConversationModal.style.display = "none";
    document.body.style.overflow = "";

    if (conversationUserSearch) {
        conversationUserSearch.value = "";
    }
}

if (closeNewConversationModal) {
    closeNewConversationModal.addEventListener(
        "click",
        function (event) {
            event.preventDefault();
            event.stopPropagation();
            closeNewConversationPicker();
        }
    );
}

// Close when clicking the dark backdrop.
if (newConversationModal) {
    newConversationModal.addEventListener("click", function (event) {
        if (event.target === newConversationModal) {
            closeNewConversationPicker();
        }
    });
}

// Close with Escape.
document.addEventListener("keydown", function (event) {
    if (
        event.key === "Escape" &&
        newConversationModal &&
        newConversationModal.style.display !== "none"
    ) {
        closeNewConversationPicker();
    }
});
const conversationUserSearch =
    document.getElementById(
        "conversationUserSearch"
    );
const messagingPeopleSearch =
    document.getElementById("messagingPeopleSearch");

if (messagingPeopleSearch) {
    messagingPeopleSearch.addEventListener("input", function () {
        const query = this.value.trim();

        if (!newConversationModal) return;

        newConversationModal.style.display = "flex";

        if (conversationUserSearch) {
            conversationUserSearch.value = query;
        }

        if (conversationUsers.length) {
            renderConversationUsers();
        } else {
            loadConversationUsers();
        }
    });
}
const conversationUserList =
    document.getElementById(
        "conversationUserList"
    );


let conversationUsers = [];


async function loadConversationUsers() {

    if (!conversationUserList || !currentUser) {
        return;
    }

    conversationUserList.innerHTML = `
        <div class="messaging-empty-state">
            <div>
                <i data-lucide="loader-circle"></i>
            </div>
            <p>Loading users...</p>
        </div>
    `;

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    const { data, error } =
        await supabaseClient
            .from("profiles")
          .select(
    "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
)
            .neq(
                "id",
                currentUser.id
            )
            .order(
                "display_name",
                {
                    ascending: true
                }
            );


    if (error) {

        console.error(
            "Could not load conversation users:",
            error
        );

        conversationUserList.innerHTML = `
            <div class="messaging-empty-state">
                <div>
                    <i data-lucide="triangle-alert"></i>
                </div>

                <p>
                    Could not load users.
                </p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }


    conversationUsers =
        data || [];


    renderConversationUsers();
}


function renderConversationUsers() {
    if (!conversationUserList) return;

    const search = (
        conversationUserSearch?.value ||
        messagingPeopleSearch?.value ||
        ""
    ).trim().toLowerCase();

    const users = conversationUsers.filter(user => {
        const name = (user.display_name || "").toLowerCase();
        const username = (user.username || "").toLowerCase();

        return name.includes(search) || username.includes(search);
    });

    if (!users.length) {
        conversationUserList.innerHTML = `
            <div class="messaging-empty-state">
                <i data-lucide="user-round-x"></i>
                <h3>No people found</h3>
                <p>Try another name or username.</p>
            </div>
        `;

        if (typeof lucide !== "undefined") lucide.createIcons();
        return;
    }

    conversationUserList.innerHTML = users.map(user => {
        const name = user.display_name || user.username || "PATRIODX User";
        const username = user.username ? `@${user.username}` : "";

        const avatar = user.avatar_url
            ? `<img src="${safe(user.avatar_url)}"
                    alt=""
                    loading="lazy"
                    onerror="this.style.display='none';">`
            : `<i data-lucide="user-round"></i>`;

        return `
            <button
                type="button"
                class="conversation-user-item"
                data-user-id="${safe(user.id)}"
            >
                <div class="conversation-user-avatar">
                    ${avatar}
                </div>

                <div class="conversation-user-info">
                   <strong>
    ${safe(name)}
    ${typeof getPATRIODXBadge === "function"
        ? getPATRIODXBadge(user)
        : ""}
</strong>
                    <span>${safe(username || "PATRIODX member")}</span>
                </div>

                <span class="conversation-user-open" aria-hidden="true">
                    <i data-lucide="message-circle"></i>
                </span>
            </button>
        `;
    }).join("");

    conversationUserList
        .querySelectorAll(".conversation-user-item")
        .forEach(button => {
            button.addEventListener("click", async function () {
                const userId = this.dataset.userId;
                if (!userId) return;

                this.disabled = true;

                try {
                    await createConversationWithUser(userId);
                    if (newConversationModal) {
                        newConversationModal.style.display = "none";
                    }
                } finally {
                    this.disabled = false;
                }
            });
        });

    if (typeof lucide !== "undefined") lucide.createIcons();
}

async function createConversationWithUser(
    otherUserId,
    otherUserProfile = null
) {
    if (!currentUser || !otherUserId) {
        return false;
    }

    if (otherUserId === currentUser.id) {
        return false;
    }

    try {
        // Create or retrieve the conversation securely.
        // The database handles blocking, duplicate prevention,
        // and atomic participant creation.
        const { data: conversationId, error } =
            await supabaseClient.rpc(
                "create_or_get_direct_conversation",
                {
                    p_other_user_id: otherUserId
                }
            );

        if (error) {
            console.error(
                "Could not create or retrieve conversation:",
                error
            );

            showPATRIODXToast(
                error.message?.includes("unavailable")
                    ? "This conversation is unavailable."
                    : "Could not start this conversation. Please try again.",
                "error"
            );

            return false;
        }

        if (!conversationId) {
            showPATRIODXToast(
                "Could not start this conversation.",
                "error"
            );

            return false;
        }

        if (newConversationModal) {
            newConversationModal.style.display = "none";
        }

        if (conversationUserSearch) {
            conversationUserSearch.value = "";
        }

        await openConversation(
            conversationId,
            otherUserProfile
        );

        return true;

    } catch (error) {
        console.error(
            "Unexpected conversation creation error:",
            error
        );

        showPATRIODXToast(
            "Something went wrong starting this conversation.",
            "error"
        );

        return false;
    }
}
/* =========================================================
   LOAD CONVERSATIONS — PATRIODX
========================================================= */
function updateMessageUnreadBadge(totalUnread) {

    const unreadCount = Math.max(
        0,
        Number(totalUnread) || 0
    );

    const badges = [
        document.getElementById("messageUnreadBadge"),
        document.getElementById("mobileMessageBadge")
    ].filter(Boolean);

    badges.forEach(badge => {

        if (unreadCount === 0) {
            badge.style.display = "none";
            badge.textContent = "0";
            return;
        }

        badge.textContent =
            unreadCount > 99 ? "99+" : String(unreadCount);

        badge.style.display = "inline-flex";
    });
}
async function loadConversations({ silent = false } = {}) {

    if (!currentUser || !conversationList) {
        return;
    }

       if (!silent) {
        conversationList.innerHTML = `
            <div class="messaging-empty-state">
                <div><i data-lucide="loader-circle"></i></div>
                <p>Loading conversations...</p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }
    try {

        /* GET CONVERSATION MEMBERSHIPS */

        const {
            data: memberships,
            error: membershipError
        } = await supabaseClient
            .from("conversation_members")
            .select("conversation_id, user_id")
            .eq("user_id", currentUser.id);

        if (membershipError) {
            throw membershipError;
        }

        const conversationIds = [
            ...new Set(
                (memberships || []).map(
                    member => member.conversation_id
                )
            )
        ];

      if (!conversationIds.length) {

    updateMessageUnreadBadge(0);

    conversationList.innerHTML = `
                <div class="messaging-empty-state">
                    <div><i data-lucide="message-circle"></i></div>
                    <h3>No conversations yet</h3>
                    <p>Start a conversation with someone on PATRIODX.</p>
                </div>
            `;

            if (typeof lucide !== "undefined") {
                lucide.createIcons();
            }

            return;
        }

       /* GET CONVERSATIONS AND MEMBERS IN PARALLEL */

const [
    { data: conversations, error: conversationError },
    { data: allMembers, error: allMembersError }
] = await Promise.all([

    supabaseClient
        .from("conversations")
        .select("*")
        .in("id", conversationIds),

    supabaseClient
        .from("conversation_members")
        .select("conversation_id, user_id")
        .in("conversation_id", conversationIds)

]);

if (conversationError) {
    throw conversationError;
}

if (allMembersError) {
    throw allMembersError;
}

        /* KEEP DIRECT CONVERSATIONS */

        const visibleConversations =
            (conversations || []).filter(conversation => {

                const members = (allMembers || []).filter(
                    member =>
                        member.conversation_id === conversation.id
                );

                return members.some(
                    member =>
                        member.user_id !== currentUser.id
                );
            });

      if (!visibleConversations.length) {

    updateMessageUnreadBadge(0);

    conversationList.innerHTML = `
                <div class="messaging-empty-state">
                    <div><i data-lucide="message-circle"></i></div>
                    <h3>No conversations yet</h3>
                    <p>Start a conversation with someone on PATRIODX.</p>
                </div>
            `;

            if (typeof lucide !== "undefined") {
                lucide.createIcons();
            }

            return;
        }

        /* FIND OTHER USERS */

        const otherUserIds = [
            ...new Set(
                (allMembers || [])
                    .filter(
                        member =>
                            member.user_id !== currentUser.id
                    )
                    .map(
                        member => member.user_id
                    )
            )
        ];

/* LOAD PROFILES AND LATEST MESSAGES IN PARALLEL */

const profileQuery = otherUserIds.length
    ? supabaseClient
        .from("profiles")
        .select(
            "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
        )
        .in("id", otherUserIds)
    : Promise.resolve({
        data: [],
        error: null
    });

const [
    { data: profileData, error: profileError },
    {
        data: recentMessages,
        error: recentMessagesError
    }
] = await Promise.all([

    profileQuery,

    supabaseClient
        .rpc("get_conversation_summaries")

]);

let profiles = profileData || [];

if (profileError) {
    console.error(
        "Could not load conversation profiles:",
        profileError
    );
}

if (recentMessagesError) {
    console.error(
        "Could not load conversation previews:",
        recentMessagesError
    );
}

const profileMap = new Map(
    profiles.map(profile => [
        profile.id,
        profile
    ])
);
// Reuse inbox profiles when opening conversations.
window.patriodxConversationProfileCache = profileMap;
/* STORE LATEST MESSAGES AND UNREAD COUNTS */

const latestMessageMap = new Map();
const unreadMessageCountMap = new Map();

if (!recentMessagesError) {

    (recentMessages || []).forEach(message => {

        latestMessageMap.set(
            message.conversation_id,
            message
        );

        unreadMessageCountMap.set(
            message.conversation_id,
            Number(message.unread_count) || 0
        );

    });

    const totalUnreadMessages = [
        ...unreadMessageCountMap.values()
    ].reduce((total, count) => total + count, 0);

    updateMessageUnreadBadge(totalUnreadMessages);

} else {
    console.error(
        "Unread counts were not refreshed. Keeping the previous badge value."
    );
}
        /* SORT BY MOST RECENT ACTIVITY */

        visibleConversations.sort((a, b) => {

            const messageA =
                latestMessageMap.get(a.id);

            const messageB =
                latestMessageMap.get(b.id);

            const timeA = new Date(
                messageA?.created_at ||
                a.created_at ||
                0
            ).getTime();

            const timeB = new Date(
                messageB?.created_at ||
                b.created_at ||
                0
            ).getTime();

            return timeB - timeA;
        });

        /* FORMAT CONVERSATION TIME */

        function formatConversationTime(dateString) {

            if (!dateString) {
                return "";
            }

            const date = new Date(dateString);

            if (Number.isNaN(date.getTime())) {
                return "";
            }

            const now = new Date();

            if (
                date.toDateString() === now.toDateString()
            ) {
                return date.toLocaleTimeString([], {
                    hour: "numeric",
                    minute: "2-digit"
                });
            }

            const yesterday = new Date();

            yesterday.setDate(
                yesterday.getDate() - 1
            );

            if (
                date.toDateString() ===
                yesterday.toDateString()
            ) {
                return "Yesterday";
            }

            return date.toLocaleDateString([], {
                month: "short",
                day: "numeric"
            });
        }

        /* RENDER CONVERSATIONS */

        conversationList.innerHTML =
            visibleConversations.map(conversation => {

                const members = (allMembers || []).filter(
                    member =>
                        member.conversation_id === conversation.id
                );

                const otherMember = members.find(
                    member =>
                        member.user_id !== currentUser.id
                );

                const otherProfile = otherMember
                    ? profileMap.get(otherMember.user_id)
                    : null;

                const displayName =
                    otherProfile?.display_name ||
                    otherProfile?.username ||
                    "PATRIODX User";

                const username = otherProfile?.username
                    ? `@${otherProfile.username}`
                    : "";

                const latestMessage =
                    latestMessageMap.get(conversation.id);

                let preview = "Start a conversation";

                if (latestMessage) {

                    const messageContent =
                        latestMessage.content || "";

                    preview =
                        latestMessage.sender_id === currentUser.id
                            ? `You: ${messageContent}`
                            : messageContent;
                }

                const lastActivity =
                    latestMessage?.created_at ||
                    conversation.created_at;

                const timestamp =
                    formatConversationTime(lastActivity);
const unreadCount =
    unreadMessageCountMap.get(conversation.id) || 0;
const isActive = conversation.id === activeConversationId;
const isUnread = unreadCount > 0;

                const avatar = otherProfile?.avatar_url
                    ? `
                        <img
                            src="${safe(otherProfile.avatar_url)}"
                            alt="${safe(displayName)}"
                            loading="lazy"
                            onerror="
                                this.style.display='none';
                                this.nextElementSibling.style.display='flex';
                            "
                        >
                        <span
                            class="conversation-avatar-fallback"
                            style="display:none;"
                        >
                            <i data-lucide="user"></i>
                        </span>
                    `
                    : `
                        <span class="conversation-avatar-fallback">
                            <i data-lucide="user"></i>
                        </span>
                    `;

                return `
                    <button
                        type="button"
                       class="conversation-item ${
    isActive ? "active" : ""
} ${
    isUnread ? "unread" : ""
}"
                        data-conversation-id="${safe(conversation.id)}"
                    >

                        <div class="conversation-avatar">
                            ${avatar}
                        </div>

                        <div class="conversation-info">

                           <strong>
    ${safe(displayName)}
    ${
        otherProfile &&
        typeof getPATRIODXBadge === "function"
            ? getPATRIODXBadge(otherProfile)
            : ""
    }
</strong>

                            ${
                                username
                                    ? `
                                        <span class="conversation-username">
                                            ${safe(username)}
                                        </span>
                                    `
                                    : ""
                            }

                            <span class="conversation-preview">
                                ${safe(preview)}
                            </span>

                        </div>

                      <span class="conversation-time">
    ${safe(timestamp)}
</span>

${
    isUnread
        ? `
            <span class="conversation-unread-indicator">
                ${unreadCount > 1 ? unreadCount : ""}
            </span>
        `
        : ""
}

                    </button>
                `;

            }).join("");

        /* RESTORE CLICK HANDLERS */

        conversationList
            .querySelectorAll(".conversation-item")
            .forEach(button => {

                button.addEventListener("click", function() {

                    const conversationId =
                        this.dataset.conversationId;

                    if (conversationId) {
                        openConversation(conversationId);
                    }
                });
            });

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

    } catch (error) {

        console.error(
            "Could not load conversations:",
            error
        );

        conversationList.innerHTML = `
            <div class="messaging-empty-state">
                <div><i data-lucide="triangle-alert"></i></div>
                <h3>Could not load conversations</h3>
                <p>${safe(error.message || "Please try again.")}</p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }
}
/* =========================================================
OPEN CONVERSATION
========================================================= */
async function openConversation(
    conversationId,
    otherUserProfile = null
) {

   if (!currentUser || !conversationId) return;
// Identify this specific conversation-opening request.
const openRequestId =
    (window.patriodxOpenConversationRequestId || 0) + 1;

window.patriodxOpenConversationRequestId = openRequestId;
/* LOAD ACCESS CHECK AND CONVERSATION DATA IN PARALLEL */

const [
    { data: hasBlockedMember, error: blockCheckError },
    { data: conversation, error },
    { data: members, error: membersError }
] = await Promise.all([

    supabaseClient.rpc(
        "conversation_has_blocked_member",
        { target_conversation_id: conversationId }
    ),

    supabaseClient
        .from("conversations")
        .select("*")
        .eq("id", conversationId)
        .single(),

    supabaseClient
        .from("conversation_members")
        .select("user_id")
        .eq("conversation_id", conversationId)

]);
// Ignore results from an older conversation-opening request.
if (
    openRequestId !==
    window.patriodxOpenConversationRequestId
) {
    return;
}
/* NEVER OPEN A CHAT WITHOUT A SUCCESSFUL BLOCK CHECK */

if (blockCheckError) {
    console.error("Conversation block check error:", blockCheckError);

    showPATRIODXToast(
        "Could not verify conversation access.",
        "error"
    );

    return;
}

if (hasBlockedMember) {
    stopPATRIODXBlockMonitor();

    if (window.patriodxTypingStopTimer) {
        clearTimeout(window.patriodxTypingStopTimer);
        window.patriodxTypingStopTimer = null;
    }

    if (window.patriodxTypingSendStop) {
        window.patriodxTypingSendStop();
        window.patriodxTypingSendStop = null;
    }

    if (messageInput?._patriodxTypingHandler) {
        messageInput.removeEventListener(
            "input",
            messageInput._patriodxTypingHandler
        );

        messageInput._patriodxTypingHandler = null;
    }

    if (window.patriodxActiveChatReconnectTimer) {
        clearTimeout(window.patriodxActiveChatReconnectTimer);
        window.patriodxActiveChatReconnectTimer = null;
    }

    if (messagingRealtimeChannel) {
        void supabaseClient.removeChannel(messagingRealtimeChannel);
        messagingRealtimeChannel = null;
    }

    cancelPATRIODXVoiceRecording();
    activeConversationId = null;

    if (messageList) messageList.innerHTML = "";

    const earlyChatHeader = document.getElementById("chatHeader");

    if (earlyChatHeader) earlyChatHeader.innerHTML = "";

    if (messageInput) messageInput.disabled = true;
    if (messageSendButton) messageSendButton.disabled = true;

    showPATRIODXToast(
        "This conversation is unavailable.",
        "info"
    );

    return;
}
if (error) {
    console.error("Could not open conversation:", error);
    return;
}

if (membersError) {
    console.error("Could not load conversation members:", membersError);
    return;
}

// Clean up the previous conversation when switching chats.
if (
    activeConversationId &&
    String(activeConversationId) !== String(conversationId)
) {
    if (window.patriodxTypingStopTimer) {
        clearTimeout(window.patriodxTypingStopTimer);
        window.patriodxTypingStopTimer = null;
    }

    if (window.patriodxTypingSendStop) {
        window.patriodxTypingSendStop();
        window.patriodxTypingSendStop = null;
    }

    if (messageInput?._patriodxTypingHandler) {
        messageInput.removeEventListener(
            "input",
            messageInput._patriodxTypingHandler
        );

        messageInput._patriodxTypingHandler = null;
    }

    if (window.patriodxActiveChatReconnectTimer) {
        clearTimeout(window.patriodxActiveChatReconnectTimer);
        window.patriodxActiveChatReconnectTimer = null;
    }

    if (messagingRealtimeChannel) {
        void supabaseClient.removeChannel(messagingRealtimeChannel);
        messagingRealtimeChannel = null;
    }

    stopPATRIODXBlockMonitor();
}
// Invalidate any message load belonging to the previous chat.
window.patriodxMessageLoadToken =
    (window.patriodxMessageLoadToken || 0) + 1;

// Start each conversation with the normal reconnect delay.
window.patriodxActiveChatReconnectDelay = 3000;

cancelPATRIODXVoiceRecording();
activeConversationId = conversationId;
messageInput.disabled = false;
messageSendButton.disabled = false;

/* GET THE OTHER PARTICIPANT */
let otherUser = null;
let otherUserId = null;

if (!membersError) {
    const otherMember = (members || []).find(
        member => member.user_id !== currentUser.id
    );

    if (otherMember) {
        otherUserId = otherMember.user_id;

     // Reuse an already-loaded profile whenever possible.
const cachedProfile =
    window.patriodxConversationProfileCache?.get(otherUserId);

if (
    otherUserProfile &&
    otherUserProfile.id === otherUserId
) {
    otherUser = otherUserProfile;
} else if (cachedProfile) {
    otherUser = cachedProfile;
} else {
    const { data: profile, error: profileError } =
        await supabaseClient
            .from("profiles")
            .select(`
                id,
                username,
                display_name,
                avatar_url,
                is_verified,
                is_owner,
                verification_expires_at
            `)
            .eq("id", otherUserId)
            .single();

    if (!profileError) {
        otherUser = profile;

        if (profile) {
            if (!window.patriodxConversationProfileCache) {
                window.patriodxConversationProfileCache = new Map();
            }

                       window.patriodxConversationProfileCache.set(
                otherUserId,
                profile
            );
        }
    }
}
}
}
// Prevent an older profile lookup from replacing the current chat.
if (
    openRequestId !==
    window.patriodxOpenConversationRequestId
) {
    return;
}
/* PREPARE THE HEADER */

const title =
    otherUser?.display_name ||
    otherUser?.username ||
    "PATRIODX User";

const verificationBadge =
    typeof getPATRIODXBadge === "function"
        ? getPATRIODXBadge(otherUser)
        : "";

const username =
    otherUser?.username
        ? `@${otherUser.username}`
        : "PATRIODX";

const avatarHTML = otherUser?.avatar_url
    ? `
        <img
            src="${safe(otherUser.avatar_url)}"
            alt="${safe(title)}"
            class="chat-header-avatar"
            onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
        >
        <span class="chat-header-avatar-fallback" style="display:none;">
            <i data-lucide="user"></i>
        </span>
    `
    : `
        <span class="chat-header-avatar-fallback">
            <i data-lucide="user"></i>
        </span>
    `;

/* DISPLAY THE HEADER */

const chatHeader = document.getElementById("chatHeader");

if (chatHeader) {

    const messagingSection =
        document.getElementById("messaging");

    if (messagingSection) {
        messagingSection.classList.add("mobile-chat-open");
    }

    chatHeader.innerHTML = `
        <button
            type="button"
            id="mobileChatBackButton"
            class="mobile-chat-back"
            aria-label="Back to conversations"
        >
            <i data-lucide="arrow-left"></i>
        </button>
       <div
    class="chat-header-profile"
    role="button"
    tabindex="0"
    data-open-chat-profile="${safe(otherUserId || "")}"
    aria-label="View ${safe(title)}'s profile"
    style="cursor:pointer;"
>

            <div class="chat-header-avatar-wrap">
                ${avatarHTML}
               <span
    id="patriodxChatOnlineDot"
    data-user-id="${safe(otherUserId || "")}"
    class="patriodx-online-dot offline"
    title="Offline"
></span>
            </div>

            <div class="chat-header-details">
                <h3 class="patriodx-chat-title">
    <span>${safe(title)}</span>
    ${verificationBadge}
</h3>
                <p>${safe(username)}</p>
                <small
                    id="patriodxChatOnlineStatus"
                    class="patriodx-chat-online-status"
                >Offline</small>
            </div>

        </div>
    `;

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
/* LOAD MESSAGES AND MARK AS READ IN PARALLEL */

const [messagesResult, readResult] = await Promise.all([
    loadMessages(conversationId),

    supabaseClient.rpc(
        "mark_messages_read",
        {
            p_conversation_id: conversationId
        }
    )
]);
// Stop outdated requests before updating unread state or realtime.
if (
    openRequestId !==
    window.patriodxOpenConversationRequestId ||
    activeConversationId !== conversationId
) {
    return;
}
if (readResult.error) {
    console.error(
        "Could not mark messages as read:",
        readResult.error
    );
}
// Refresh unread indicators without delaying the chat.
if (!readResult.error) {
  loadConversations({ silent: true }).catch(error => {
        console.error("Unread indicator refresh failed:", error);
    });
}
/* KEEP REALTIME MESSAGING */

subscribeToMessages(conversationId);
startPATRIODXBlockMonitor(conversationId);

}

/* =========================================================
   LOAD MESSAGES — OPTIMIZED
========================================================= */
const patriodxReactionCache = window.patriodxReactionCache ||
    (window.patriodxReactionCache = new Map());

const patriodxAttachmentCache = window.patriodxAttachmentCache ||
    (window.patriodxAttachmentCache = new Map());
/* =========================================================
   PATRIODX — SHARED STORY MESSAGES
========================================================= */

const PATRIODX_STORY_MESSAGE_PREFIX = "PATRIODX_STORY_SHARE:";

function createPATRIODXStoryMessageContent(story, replyText = "") {
    return PATRIODX_STORY_MESSAGE_PREFIX + JSON.stringify({
        story_id: story.id,
        creator_id: story.user_id,
        creator_name:
            story.name ||
            story.profile?.display_name ||
            story.profile?.username ||
            "PATRIODX User",
        creator_avatar: story.profile?.avatar_url || "",
        media_url: story.media_url,
        media_type: story.media_type,
        reply_text: replyText
    });
}

function parsePATRIODXStoryMessage(content) {
    if (
        typeof content !== "string" ||
        !content.startsWith(PATRIODX_STORY_MESSAGE_PREFIX)
    ) {
        return null;
    }

    try {
        const data = JSON.parse(
            content.slice(PATRIODX_STORY_MESSAGE_PREFIX.length)
        );

        return data.story_id ? data : null;

    } catch (error) {
        console.error("Invalid shared story message:", error);
        return null;
    }
}

function renderPATRIODXMessageContent(message) {
    const story = parsePATRIODXStoryMessage(message.content);

    if (!story) {
        return `<div class="message-content">${safe(message.content)}</div>`;
    }

    const preview = story.media_type?.toLowerCase().startsWith("video")
        ? `<div class="patriodx-shared-story-video">▶ Video story</div>`
        : `<img src="${safe(story.media_url)}"
                alt="Shared story"
                loading="lazy">`;

    return `
        <div class="patriodx-shared-story-card">

            <button type="button"
                    class="patriodx-shared-story-open"
                    data-open-shared-story="${safe(story.story_id)}">

                <div class="patriodx-shared-story-heading">

                    ${
                        story.creator_avatar
                            ? `<img src="${safe(story.creator_avatar)}"
                                    alt=""
                                    class="patriodx-shared-story-avatar">`
                            : ""
                    }

                    <strong>${safe(story.creator_name)}</strong>

                </div>

                <div class="patriodx-shared-story-preview">
                    ${preview}
                </div>

                <span class="patriodx-shared-story-label">
                    Shared a story · View story
                </span>

            </button>

            ${
                story.reply_text
                    ? `<div class="patriodx-shared-story-reply">
                           ${safe(story.reply_text)}
                       </div>`
                    : ""
            }

        </div>
    `;
}

async function openPATRIODXSharedStory(storyId) {

    const { data: story, error } = await supabaseClient
        .from("stories")
        .select("*")
        .eq("id", storyId)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();

    if (error || !story) {
        showPATRIODXToast(
            "This story is no longer available.",
            "info"
        );
        return;
    }

    const { data: profile, error: profileError } =
        await supabaseClient
            .from("profiles")
            .select("id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at")
            .eq("id", story.user_id)
            .maybeSingle();

    if (profileError || !profile) {
        showPATRIODXToast(
            "Could not load the story creator.",
            "error"
        );
        return;
    }

    const storyData = {
        ...story,
        profile,
        name: profile.display_name || profile.username || "PATRIODX User"
    };

    const existingIndex = patriodxStoryViewerStories.findIndex(
        item => item.id === story.id
    );

    if (existingIndex >= 0) {
        openPATRIODXStoryViewer(existingIndex);
        return;
    }

    patriodxStoryViewerStories.push(storyData);

    openPATRIODXStoryViewer(
        patriodxStoryViewerStories.length - 1
    );
}
/* =========================================================
   PATRIODX — SEND STORY TO A CONVERSATION
========================================================= */
async function sendPATRIODXStoryToConversation(
    story,
    conversationId,
    profile,
    replyText = "",
    conversationAlreadyOpen = false
) {
    if (!story || !conversationId || !currentUser) return;

    const storyMessage = createPATRIODXStoryMessageContent(
        story,
        replyText
    );

    closePATRIODXStoryViewer();

    navigatePATRIODX("messaging");

    if (!conversationAlreadyOpen) {
        await openConversation(conversationId, profile);
    }

    if (activeConversationId !== conversationId) {
        showPATRIODXToast(
            "Could not open the selected conversation.",
            "error"
        );
        return;
    }

    if (!messageInput || !messageForm) return;

    messageInput.value = storyMessage;
    messageForm.requestSubmit();
}

/* =========================================================
   PATRIODX — STORY SHARE RECIPIENTS
========================================================= */
async function openPATRIODXStoryShareDialog(story) {
    if (!currentUser || !story) return;

    document.getElementById("patriodxStoryShareDialog")?.remove();
pausePATRIODXStoryProgress();
    // Load people I follow and people who follow me.
    const [
        { data: followingRows, error: followingError },
        { data: followerRows, error: followerError }
    ] = await Promise.all([
        supabaseClient
            .from("profile_follows")
            .select("following_id")
            .eq("follower_id", currentUser.id),

        supabaseClient
            .from("profile_follows")
            .select("follower_id")
            .eq("following_id", currentUser.id)
    ]);

    if (followingError || followerError) {
        console.error(
            "Could not load story share friends:",
            followingError || followerError
        );

        showPATRIODXToast(
            "Could not load your friends.",
            "error"
        );
        resumePATRIODXStoryProgress();
        return;
    }

    // Friends must follow each other.
    const followingIds = new Set(
        (followingRows || []).map(row => String(row.following_id))
    );

    const friendIds = [
        ...new Set(
            (followerRows || [])
                .map(row => String(row.follower_id))
                .filter(id => followingIds.has(id))
        )
    ];

    if (!friendIds.length) {
        showPATRIODXToast(
            "You don't have any mutual friends to share with yet.",
            "info"
        );
        resumePATRIODXStoryProgress();
        return;
    }

    // Load only mutual friends' profiles.
    const { data: profiles, error: profilesError } =
        await supabaseClient
            .from("profiles")
            .select("id, username, display_name, avatar_url")
            .in("id", friendIds);

    if (profilesError) {
        console.error(
            "Could not load friend profiles:",
            profilesError
        );

        showPATRIODXToast(
            "Could not load your friends.",
            "error"
        );
        resumePATRIODXStoryProgress();
        return;
    }

    const friends = (profiles || []).filter(
        profile => profile.id !== currentUser.id
    );

    const dialog = document.createElement("div");
    dialog.id = "patriodxStoryShareDialog";
    dialog.className = "patriodx-story-share-overlay";

    dialog.innerHTML = `
        <section class="patriodx-story-share-panel">

            <header class="patriodx-story-share-header">
                <button
                    type="button"
                    class="patriodx-story-share-back"
                    data-close-story-share
                    aria-label="Back to story"
                >
                    <i data-lucide="arrow-left"></i>
                </button>

                <div>
                    <strong>Share story</strong>
                    <span>Choose a friend</span>
                </div>
            </header>

            <div class="patriodx-story-share-search">
                <i data-lucide="search"></i>
                <input
                    type="search"
                    id="patriodxStoryShareSearch"
                    placeholder="Search friends..."
                    autocomplete="off"
                >
            </div>

            <div class="patriodx-story-share-list"
                 id="patriodxStoryShareFriends">

            </div>

        </section>
    `;

    const list = dialog.querySelector(
        "#patriodxStoryShareFriends"
    );

    const searchInput = dialog.querySelector(
        "#patriodxStoryShareSearch"
    );

    if (!friends.length) {
        list.innerHTML = `
            <p class="patriodx-story-share-empty">
                No friends available.
            </p>
        `;
    } else {
        friends.sort((a, b) => {
            const nameA = a.display_name || a.username || "";
            const nameB = b.display_name || b.username || "";

            return nameA.localeCompare(nameB);
        });

        friends.forEach(profile => {
            const button = document.createElement("button");

            button.type = "button";
            button.className = "patriodx-story-share-recipient";
            button.dataset.shareUser = profile.id;

            const avatar = document.createElement("span");
            avatar.className = "patriodx-story-share-avatar-placeholder";

            if (profile.avatar_url) {
                const image = document.createElement("img");
                image.src = profile.avatar_url;
                image.alt = "";
                avatar.appendChild(image);
            } else {
                avatar.innerHTML = '<i data-lucide="user"></i>';
            }

            const information = document.createElement("span");
            information.className = "patriodx-story-share-friend-info";

            const name = document.createElement("strong");
            name.textContent =
                profile.display_name ||
                profile.username ||
                "PATRIODX user";

            const username = document.createElement("small");
            username.textContent = profile.username
                ? `@${profile.username}`
                : "";

            information.append(name, username);

            const send = document.createElement("span");
            send.className = "patriodx-story-share-send";
            send.textContent = "Send";

            button.append(avatar, information, send);
            list.appendChild(button);
        });
    }

    document.body.appendChild(dialog);

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    // Search only within mutual friends.
    searchInput.addEventListener("input", function () {
        const query = this.value.trim().toLowerCase();

        list.querySelectorAll(
            ".patriodx-story-share-recipient"
        ).forEach(button => {
            const profile = friends.find(
                item => String(item.id) === button.dataset.shareUser
            );

            if (!profile) return;

            const searchable = [
                profile.display_name,
                profile.username
            ].filter(Boolean).join(" ").toLowerCase();

            button.style.display = searchable.includes(query)
                ? "flex"
                : "none";
        });
    });

    // Back closes only the Share page.
    // The story viewer remains open underneath.
    dialog.addEventListener("click", async function (event) {
        const backButton = event.target.closest(
            "[data-close-story-share]"
        );

     if (backButton) {
    dialog.remove();
    resumePATRIODXStoryProgress();
    return;
}
        const friendButton = event.target.closest(
            "[data-share-user]"
        );

        if (!friendButton || friendButton.disabled) return;

        const userId = friendButton.dataset.shareUser;

        const profile = friends.find(
            item => String(item.id) === String(userId)
        );

        if (!profile) return;

        friendButton.disabled = true;

        const sendLabel = friendButton.querySelector(
            ".patriodx-story-share-send"
        );

        if (sendLabel) {
            sendLabel.textContent = "Opening...";
        }

        // Create or retrieve the direct conversation.
        const conversationCreated =
            await createConversationWithUser(
                profile.id,
                profile
            );

        if (!conversationCreated || !activeConversationId) {
            friendButton.disabled = false;

            if (sendLabel) {
                sendLabel.textContent = "Send";
            }

            return;
        }

        const conversationId = activeConversationId;

        // Close the Share page, then send the story.
        dialog.remove();

        await sendPATRIODXStoryToConversation(
            story,
            conversationId,
            profile,
            "",
            true
        );
    });
}
// Open shared stories from both loaded and realtime messages.
if (!document.documentElement.dataset.storyMessageHandler) {

    document.documentElement.dataset.storyMessageHandler = "true";

    document.addEventListener("click", event => {

        const button = event.target.closest(
            "[data-open-shared-story]"
        );

        if (!button) return;

        openPATRIODXSharedStory(
            button.dataset.openSharedStory
        );
    });
}
async function loadMessages(conversationId) {
    if (!messageList || !currentUser || !conversationId) return;

    const requestedConversation = conversationId;
    const requestedList = messageList;

    // Prevent older requests from replacing a newer conversation.
    window.patriodxMessageLoadToken =
        (window.patriodxMessageLoadToken || 0) + 1;

    const loadToken = window.patriodxMessageLoadToken;

    const isCurrentRequest = () =>
        activeConversationId === requestedConversation &&
        window.patriodxMessageLoadToken === loadToken &&
        messageList === requestedList;

    requestedList.innerHTML = `
        <div class="messaging-empty-state">
            <p>Loading messages...</p>
        </div>
    `;

    const { data: messages, error } = await supabaseClient
        .from("messages")
        .select("*")
        .eq("conversation_id", requestedConversation)
        .order("created_at", { ascending: true });

    if (!isCurrentRequest()) return;

    if (error) {
        console.error("Could not load messages:", error);
        requestedList.innerHTML = `
            <div class="messaging-empty-state">
                <p>Could not load messages. Please try again.</p>
            </div>
        `;
        return;
    }

    if (!messages || messages.length === 0) {
        requestedList.innerHTML = `
            <div class="messaging-empty-state">
                <h3>No messages yet</h3>
                <p>Send the first message.</p>
            </div>
        `;
        return;
    }

    const latestOutgoing = [...messages]
        .reverse()
        .find(message => message.sender_id === currentUser.id);

    // Render text and cached content immediately.
    const renderedMessages = messages.map(message => {
        const mine = message.sender_id === currentUser.id;
        const reactions = patriodxReactionCache.get(message.id) || "";

        const cachedAttachment =
            patriodxAttachmentCache.get(message.attachment_url);

        let attachmentHTML = "";

        if (message.attachment_url && message.message_type !== "voice") {
            if (cachedAttachment) {
                attachmentHTML = `
                    <a href="${safe(cachedAttachment)}"
                       target="_blank"
                       rel="noopener noreferrer">
                        <img class="patriodx-attachment-preview"
                             src="${safe(cachedAttachment)}"
                             alt="Image attachment"
                             loading="lazy">
                    </a>
                `;
            } else {
                attachmentHTML = `
                    <div class="patriodx-attachment-loading"
                         data-attachment-for="${safe(message.id)}">
                    </div>
                `;
            }
        }

        const showSeen =
            mine &&
            latestOutgoing &&
            message.id === latestOutgoing.id &&
            message.is_read === true;

        return `
            <div class="message-row ${mine ? "mine" : "theirs"}"
                 data-message-id="${safe(message.id)}">
                <div class="message-bubble ${mine ? "mine" : "theirs"}">
                    ${
                      message.content
    ? renderPATRIODXMessageContent(message)
    : ""
                    }

                    ${attachmentHTML}

                    <span class="message-time">${safe(formatMessageTime(message.created_at))}</span>
                </div>

                <div class="patriodx-message-actions">
                    <button type="button"
                            class="patriodx-message-action"
                            data-react-heart="${safe(message.id)}"
                            aria-label="React with heart"
                            title="React with heart">❤️</button>

                    <button type="button"
                            class="patriodx-message-action"
                            data-react-laugh="${safe(message.id)}"
                            aria-label="React with laughter"
                            title="React with laughter">😂</button>

                    <button type="button"
                            class="patriodx-message-action"
                            data-react-like="${safe(message.id)}"
                            aria-label="React with thumbs up"
                            title="React with thumbs up">👍</button>

                    ${
                        mine
                            ? `<button type="button"
                                       class="patriodx-message-action danger-btn"
                                       data-delete-message="${safe(message.id)}">Delete</button>`
                            : ""
                    }
                </div>

                <div class="patriodx-reactions"
                     data-reactions-for="${safe(message.id)}">${reactions}</div>

                ${
                    showSeen
                        ? `<div class="message-seen-status">Seen</div>`
                        : ""
                }
            </div>
        `;
    });

    if (!isCurrentRequest()) return;

    requestedList.innerHTML = renderedMessages.join("");
    for (const voiceMessage of messages) {
        if (voiceMessage.message_type !== "voice" || !voiceMessage.attachment_url) continue;
        const voiceRow = requestedList.querySelector(
            `[data-message-id="${CSS.escape(String(voiceMessage.id))}"]`
        );
        if (voiceRow) void attachPATRIODXVoicePlayer(voiceRow, voiceMessage);
    }
    requestedList.scrollTop = requestedList.scrollHeight;

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    // Resolve attachments and reactions after the messages are visible.
    // Keep a bounded number of concurrent requests to avoid flooding Supabase.
    const backgroundTasks = [];

    for (const message of messages) {
        if (message.attachment_url &&
            !patriodxAttachmentCache.has(message.attachment_url)) {
            backgroundTasks.push(async () => {
                try {
                    const url = await getMessageAttachmentUrl(
                        message.attachment_url
                    );

                    if (!url) return;

                    patriodxAttachmentCache.set(
                        message.attachment_url,
                        url
                    );

                    if (!isCurrentRequest()) return;

                    const row = requestedList.querySelector(
                        `[data-message-id="${CSS.escape(String(message.id))}"]`
                    );

                    const placeholder = row?.querySelector(
                        `[data-attachment-for="${CSS.escape(String(message.id))}"]`
                    );

                    if (placeholder) {
                        placeholder.outerHTML = `
                            <a href="${safe(url)}"
                               target="_blank"
                               rel="noopener noreferrer">
                                <img class="patriodx-attachment-preview"
                                     src="${safe(url)}"
                                     alt="Image attachment"
                                     loading="lazy">
                            </a>
                        `;
                    }
                } catch (attachmentError) {
                    console.error(
                        "Could not load message attachment:",
                        attachmentError
                    );
                }
            });
        }

        if (!patriodxReactionCache.has(message.id)) {
            backgroundTasks.push(async () => {
                try {
                    const reactionHTML = await getMessageReactions(message.id);

                    patriodxReactionCache.set(message.id, reactionHTML || "");

                    if (!isCurrentRequest()) return;

                    const reactionContainer = requestedList.querySelector(
                        `[data-reactions-for="${CSS.escape(String(message.id))}"]`
                    );

                    if (reactionContainer) {
                        reactionContainer.innerHTML = reactionHTML || "";
                    }
                } catch (reactionError) {
                    console.error(
                        "Could not load reactions for message:",
                        message.id,
                        reactionError
                    );
                }
            });
        }
    }

  // Run background tasks without delaying conversation opening.
let nextTask = 0;

async function runBackgroundWorker() {
    while (nextTask < backgroundTasks.length) {
        const task = backgroundTasks[nextTask++];
        await task();
    }
}

Promise.all(
    Array.from(
        { length: Math.min(4, backgroundTasks.length) },
        () => runBackgroundWorker()
    )
).catch(error => {
    console.error(
        "Message background loading failed:",
        error
    );
});
}


/* =========================================================
   PATRIODX MESSAGING ENHANCEMENTS
========================================================= */

async function getMessageReactions(messageId) {
    const { data, error } = await supabaseClient
        .from("message_reactions")
        .select("user_id, reaction")
        .eq("message_id", messageId);

    if (error) {
        console.error("Could not load reactions:", error);
        return "";
    }

    const counts = {};

    (data || []).forEach(item => {
        if (!counts[item.reaction]) {
            counts[item.reaction] = {
                count: 0,
                mine: false
            };
        }

        counts[item.reaction].count++;

        if (item.user_id === currentUser?.id) {
            counts[item.reaction].mine = true;
        }
    });

    return Object.entries(counts)
        .map(([emoji, details]) => `
            <button
                type="button"
                class="patriodx-reaction ${details.mine ? "mine" : ""}"
                data-reaction-message="${safe(messageId)}"
                data-reaction-emoji="${safe(emoji)}"
            >${safe(emoji)} ${details.count}</button>
        `)
        .join("");
}


async function toggleMessageReaction(messageId, reaction) {
    if (!currentUser) {
        showPATRIODXToast("Please sign in to react.", "warning");
        return;
    }

    const allowedReactions = ["❤️", "😂", "😮", "😢", "🔥", "👍"];

    if (!messageId || !allowedReactions.includes(reaction)) {
        console.error("Invalid message reaction:", { messageId, reaction });
        return;
    }

    const row = messageList?.querySelector(
        `[data-message-id="${CSS.escape(String(messageId))}"]`
    );

    const container = row?.querySelector(".patriodx-reactions");

    if (!container) return;

    // Save the current UI so we can restore it if saving fails.
    const previousHTML = container.innerHTML;
    const previousCache = patriodxReactionCache.get(messageId);

    // Optimistically update the reaction immediately.
    const existingButton = [...container.querySelectorAll(
        "[data-reaction-emoji]"
    )].find(button => button.dataset.reactionEmoji === reaction);

    if (existingButton?.classList.contains("mine")) {
        const count = parseInt(existingButton.textContent.match(/\d+/)?.[0] || "0", 10);

        if (count <= 1) {
            existingButton.remove();
        } else {
            existingButton.textContent = `${reaction} ${count - 1}`;
            existingButton.classList.remove("mine");
        }
    } else if (existingButton) {
        const count = parseInt(existingButton.textContent.match(/\d+/)?.[0] || "0", 10);
        existingButton.textContent = `${reaction} ${count + 1}`;
        existingButton.classList.add("mine");
    } else {
        container.insertAdjacentHTML(
            "beforeend",
            `<button type="button"
                class="patriodx-reaction mine"
                data-reaction-message="${safe(messageId)}"
                data-reaction-emoji="${safe(reaction)}">${safe(reaction)} 1</button>`
        );
    }

    patriodxReactionCache.set(messageId, container.innerHTML);

    try {
        const { data: existing, error: lookupError } = await supabaseClient
            .from("message_reactions")
            .select("id, reaction")
            .eq("message_id", messageId)
            .eq("user_id", currentUser.id);

        if (lookupError) throw lookupError;

        const userReactions = existing || [];
        const sameReaction = userReactions.find(item => item.reaction === reaction);

        if (sameReaction) {
            const { error } = await supabaseClient
                .from("message_reactions")
                .delete()
                .eq("id", sameReaction.id)
                .eq("user_id", currentUser.id);

            if (error) throw error;
        } else if (userReactions.length > 0) {
            const { error } = await supabaseClient
                .from("message_reactions")
                .update({ reaction })
                .eq("id", userReactions[0].id)
                .eq("user_id", currentUser.id);

            if (error) throw error;
        } else {
            const { error } = await supabaseClient
                .from("message_reactions")
                .insert({
                    message_id: messageId,
                    user_id: currentUser.id,
                    reaction
                });

            if (error) throw error;
        }

        // Refresh this message's reactions only, not the entire chat.
        const updatedHTML = await getMessageReactions(messageId);

        patriodxReactionCache.set(messageId, updatedHTML || "");

        if (activeConversationId && row.isConnected) {
            container.innerHTML = updatedHTML || "";
        }
    } catch (error) {
        console.error("PATRIODX reaction failed:", error);

        // Restore the previous state if Supabase rejects the change.
        if (row.isConnected) {
            container.innerHTML = previousHTML;
        }

        if (previousCache === undefined) {
            patriodxReactionCache.delete(messageId);
        } else {
            patriodxReactionCache.set(messageId, previousCache);
        }

        showPATRIODXToast(
            error.message || "Could not save reaction.",
            "error"
        );
    }
}
async function deleteOwnMessage(messageId) {
    if (!currentUser) return;

    const { data: message, error: lookupError } =
        await supabaseClient
            .from("messages")
            .select("id, sender_id, attachment_url, conversation_id, message_type")
            .eq("id", messageId)
            .single();

    if (lookupError || !message) {
        console.error("Could not find message:", lookupError);
        return;
    }

    if (message.sender_id !== currentUser.id) {
        showPATRIODXToast(
            "You can only delete your own messages.",
            "warning"
        );
        return;
    }

    const confirmed = await showPATRIODXConfirm(
        "Delete Message",
        "Are you sure you want to delete this message?"
    );

    if (!confirmed) return;

    const { error } = await supabaseClient
        .from("messages")
        .delete()
        .eq("id", messageId)
        .eq("sender_id", currentUser.id);

    if (error) {
        console.error("Could not delete message:", error);

        showPATRIODXToast(
            "Could not delete the message.",
            "error"
        );

        return;
    }

    if (message.attachment_url) {
        const storageBucket = message.message_type === "voice"
            ? "message-voice-notes"
            : "message-attachments";
        const { error: storageError } = await supabaseClient.storage
            .from(storageBucket)
            .remove([message.attachment_url]);

        if (storageError) {
            console.warn("Attachment cleanup failed:", storageError);
        }
    }

    if (activeConversationId) {
        await loadMessages(activeConversationId);
    }

    showPATRIODXToast("Message deleted.", "success");
}


async function getMessageAttachmentUrl(path) {
    if (!path) return null;

    const { data, error } = await supabaseClient.storage
        .from("message-attachments")
        .createSignedUrl(path, 1800);

    if (error) {
        console.error("Could not create image link:", error);
        return null;
    }

    return data?.signedUrl || null;
}


async function uploadMessageAttachment(file) {
    if (!currentUser || !file) return null;

    if (!file.type.startsWith("image/")) {
        showPATRIODXToast("Please choose an image.", "warning");
        return null;
    }

    if (file.size > 5 * 1024 * 1024) {
        showPATRIODXToast(
            "Images must be 5 MB or smaller.",
            "warning"
        );
        return null;
    }

    const extension =
        file.name.split(".").pop().replace(/[^a-zA-Z0-9]/g, "") || "jpg";

    const path =
        `${currentUser.id}/${crypto.randomUUID()}.${extension}`;

    const { error } = await supabaseClient.storage
        .from("message-attachments")
        .upload(path, file, {
            upsert: false,
            contentType: file.type
        });

    if (error) {
        console.error("Image upload failed:", error);

        showPATRIODXToast(
            "Image upload failed.",
            "error"
        );

        return null;
    }

    return path;
}


/* ---------- DOUBLE-CLICK / DOUBLE-TAP HEART ---------- */

if (messageList && !messageList.dataset.reactionsReady) {
    messageList.dataset.reactionsReady = "true";

    let lastTapTime = 0;
    let lastTapMessage = null;

    messageList.addEventListener("dblclick", event => {
        const row = event.target.closest("[data-message-id]");

        if (row) {
            toggleMessageReaction(row.dataset.messageId, "❤️");
        }
    });

    messageList.addEventListener("touchend", event => {
        const row = event.target.closest("[data-message-id]");

        if (!row) return;

        const now = Date.now();
        const messageId = row.dataset.messageId;

        if (
            messageId === lastTapMessage &&
            now - lastTapTime < 350
        ) {
            toggleMessageReaction(messageId, "❤️");
            lastTapTime = 0;
            lastTapMessage = null;
        } else {
            lastTapTime = now;
            lastTapMessage = messageId;
        }
    }, { passive: true });

    messageList.addEventListener("click", event => {
        const heart = event.target.closest("[data-react-heart]");
        const laugh = event.target.closest("[data-react-laugh]");
        const like = event.target.closest("[data-react-like]");
        const existing = event.target.closest("[data-reaction-message]");
        const deleteButton = event.target.closest("[data-delete-message]");

        if (heart) {
            toggleMessageReaction(heart.dataset.reactHeart, "❤️");
        } else if (laugh) {
            toggleMessageReaction(laugh.dataset.reactLaugh, "😂");
        } else if (like) {
            toggleMessageReaction(like.dataset.reactLike, "👍");
        } else if (existing) {
            toggleMessageReaction(
                existing.dataset.reactionMessage,
                existing.dataset.reactionEmoji
            );
        } else if (deleteButton) {
            deleteOwnMessage(deleteButton.dataset.deleteMessage);
        }
    });
}

/* ---------- PRESS-AND-HOLD MESSAGE OPTIONS ---------- */

(function setupPATRIODXLongPress() {
    if (!messageList) return;

    if (messageList.dataset.longPressReady === "true") return;

    messageList.dataset.longPressReady = "true";

    let holdTimer = null;
    let heldMessage = null;
    let holdTriggered = false;

    function clearHoldTimer() {
        if (holdTimer) {
            clearTimeout(holdTimer);
            holdTimer = null;
        }
    }

    function closeMessageOptions(exceptRow = null) {
        messageList
            .querySelectorAll(".message-row.actions-open")
            .forEach(row => {
                if (row !== exceptRow) {
                    row.classList.remove("actions-open");
                }
            });
    }

    messageList.addEventListener("pointerdown", event => {
        if (event.target.closest(".patriodx-message-actions")) return;
        if (event.target.closest(".patriodx-reactions")) return;

        const row = event.target.closest(".message-row[data-message-id]");

        if (!row) return;

        heldMessage = row;
        holdTriggered = false;

        clearHoldTimer();

        holdTimer = setTimeout(() => {
            holdTriggered = true;

            closeMessageOptions(row);

            row.classList.toggle("actions-open");

            if (navigator.vibrate) {
                navigator.vibrate(25);
            }
        }, 500);
    });

    ["pointerup", "pointercancel", "pointerleave"].forEach(eventName => {
        messageList.addEventListener(eventName, clearHoldTimer);
    });

    messageList.addEventListener("contextmenu", event => {
        const row = event.target.closest(".message-row[data-message-id]");

        if (!row) return;

        event.preventDefault();

        closeMessageOptions(row);
        row.classList.toggle("actions-open");
    });

    messageList.addEventListener("click", event => {
        const row = event.target.closest(".message-row[data-message-id]");

        if (!row) return;

        if (event.target.closest(".patriodx-message-actions")) return;
        if (event.target.closest(".patriodx-reactions")) return;

        if (holdTriggered && row === heldMessage) {
            event.preventDefault();
            event.stopPropagation();

            holdTriggered = false;
            return;
        }

        if (row.classList.contains("actions-open")) {
            row.classList.remove("actions-open");
        }
    }, true);

    document.addEventListener("click", event => {
        if (!event.target.closest(".message-row")) {
            closeMessageOptions();
        }
    });
})();
/* ---------- ATTACHMENT PICKER ---------- */

(function setupPATRIODXAttachmentPicker() {
    if (!messageForm || !messageInput) return;

    if (document.getElementById("patriodxAttachmentInput")) return;

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.id = "patriodxAttachmentInput";
    fileInput.accept = "image/*";
    fileInput.hidden = true;

    const attachButton = document.createElement("button");
    attachButton.type = "button";
    attachButton.id = "patriodxAttachButton";
    attachButton.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.49-8.48"/></svg>';
    attachButton.setAttribute("aria-label", "Attach image");
    attachButton.title = "Attach image";

    const fileLabel = document.createElement("span");
    fileLabel.id = "patriodxAttachmentName";
    fileLabel.className = "patriodx-attachment-name";

    const sendButton = document.getElementById("messageSendButton");

    messageForm.insertBefore(attachButton, messageInput);
    messageForm.appendChild(fileInput);

    if (sendButton) {
        messageForm.insertBefore(fileLabel, sendButton);
    } else {
        messageForm.appendChild(fileLabel);
    }

    messageInput.required = false;

    attachButton.addEventListener("click", () => {
        fileInput.click();
    });

    fileInput.addEventListener("change", () => {
        const file = fileInput.files?.[0];

        if (!file) {
            fileLabel.textContent = "";
            return;
        }

        if (!file.type.startsWith("image/")) {
            showPATRIODXToast("Choose an image file.", "warning");
            fileInput.value = "";
            fileLabel.textContent = "";
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            showPATRIODXToast(
                "Images must be 5 MB or smaller.",
                "warning"
            );

            fileInput.value = "";
            fileLabel.textContent = "";
            return;
        }

        fileLabel.textContent = file.name;
    });
})();


/* =========================================================
   PATRIODX VOICE NOTES
   Mutual-follow-only access; existing text/image sender
   remains unchanged.
========================================================= */

window.patriodxVoiceUrlCache =
    window.patriodxVoiceUrlCache || new Map();

window.patriodxVoiceSessionId =
    window.patriodxVoiceSessionId || 0;

window.patriodxVoiceRecorder = null;
window.patriodxVoiceStream = null;
window.patriodxVoiceChunks = [];
window.patriodxVoiceTimer = null;
window.patriodxVoiceBlob = null;
window.patriodxVoiceObjectUrl = null;
window.patriodxVoiceConversationId = null;
window.patriodxVoiceCancelled = false;

async function patriodxCanSendVoice(conversationId) {
    if (!currentUser || !conversationId) return false;

    try {
        const result = await supabaseClient.rpc(
            "patriodx_voice_conversation_allowed",
            {
                p_conversation_id: conversationId,
                p_user_id: currentUser.id
            }
        );

        if (result.error || result.data !== true) {
            showPATRIODXToast(
                "Voice notes are available only between mutual followers.",
                "info"
            );
            return false;
        }

        return true;
    } catch (error) {
        console.error("Voice permission check failed:", error);
        showPATRIODXToast(
            "Could not verify voice-note access.",
            "error"
        );
        return false;
    }
}

async function getPATRIODXVoiceUrl(storagePath) {
    if (!storagePath) return null;

    const cached = window.patriodxVoiceUrlCache.get(storagePath);
    if (cached) return cached;

    const { data, error } = await supabaseClient.storage
        .from("message-voice-notes")
        .createSignedUrl(storagePath, 1800);

    if (error) {
        console.error("Could not create voice-note link:", error);
        return null;
    }

    const url = data?.signedUrl || null;

    if (url) {
        window.patriodxVoiceUrlCache.set(storagePath, url);
    }

    return url;
}

async function attachPATRIODXVoicePlayer(row, message) {
    if (!row || !message?.attachment_url) return;

    const bubble = row.querySelector(".message-bubble");
    if (!bubble) return;

    if (bubble.querySelector(".patriodx-voice-placeholder, .patriodx-voice-audio")) {
        return;
    }

    const placeholder = document.createElement("div");
    placeholder.className = "patriodx-voice-placeholder patriodx-voice-loading";
    placeholder.textContent = "Loading voice note…";
    bubble.insertBefore(placeholder, bubble.firstChild);

    const url = await getPATRIODXVoiceUrl(message.attachment_url);

    if (!url || !row.isConnected || !placeholder.isConnected) {
        if (placeholder.isConnected) {
            placeholder.textContent = "Voice note unavailable.";
        }
        return;
    }

    const audio = document.createElement("audio");
    audio.className = "patriodx-voice-audio";
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = url;
    audio.setAttribute("aria-label", "Voice message");

    placeholder.replaceWith(audio);
}

function setPATRIODXVoiceButtonIcon(button, recording = false) {
    if (!button) return;

    button.innerHTML = recording
        ? '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"></rect></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"></rect><path d="M5 10v2a7 7 0 0 0 14 0v-2"></path><path d="M12 19v3"></path><path d="M8 22h8"></path></svg>';
}

function cancelPATRIODXVoiceRecording() {
    window.patriodxVoiceSessionId += 1;
    window.patriodxVoiceCancelled = true;

    if (window.patriodxVoiceTimer) {
        clearInterval(window.patriodxVoiceTimer);
        window.patriodxVoiceTimer = null;
    }

    const recorder = window.patriodxVoiceRecorder;

    if (recorder && recorder.state !== "inactive") {
        try {
            recorder.stop();
        } catch (error) {
            console.warn("Could not stop voice recorder:", error);
        }
    }

    if (window.patriodxVoiceStream) {
        window.patriodxVoiceStream.getTracks().forEach(track => track.stop());
    }

    if (window.patriodxVoiceObjectUrl) {
        URL.revokeObjectURL(window.patriodxVoiceObjectUrl);
    }

    window.patriodxVoiceRecorder = null;
    window.patriodxVoiceStream = null;
    window.patriodxVoiceChunks = [];
    window.patriodxVoiceBlob = null;
    window.patriodxVoiceObjectUrl = null;
    window.patriodxVoiceConversationId = null;

    const panel = document.getElementById("patriodxVoicePanel");
    if (panel) {
        panel.hidden = true;
        panel.innerHTML = "";
    }

    const button = document.getElementById("patriodxVoiceButton");
    if (button) {
        button.disabled = false;
        setPATRIODXVoiceButtonIcon(button);
        button.setAttribute("aria-label", "Record voice note");
        button.title = "Record voice note";
    }
}

window.cancelPATRIODXVoiceRecording = cancelPATRIODXVoiceRecording;

(function setupPATRIODXVoiceNotes() {
    if (!messageForm || !messageInput) return;
    if (document.getElementById("patriodxVoiceButton")) return;

    const voiceButton = document.createElement("button");
    voiceButton.type = "button";
    voiceButton.id = "patriodxVoiceButton";
    voiceButton.className = "patriodx-voice-button";
    setPATRIODXVoiceButtonIcon(voiceButton);
    voiceButton.title = "Record voice note";
    voiceButton.setAttribute("aria-label", "Record voice note");

    const panel = document.createElement("div");
    panel.id = "patriodxVoicePanel";
    panel.className = "patriodx-voice-panel";
    panel.hidden = true;

    const sendButton = messageForm.querySelector("#messageSendButton");
    if (sendButton) {
        messageForm.insertBefore(voiceButton, sendButton);
    } else {
        messageForm.appendChild(voiceButton);
    }
    messageForm.insertAdjacentElement("afterend", panel);

    function showPanel(html) {
        panel.innerHTML = html;
        panel.hidden = false;
    }

    function getRecorderOptions() {
        if (typeof MediaRecorder === "undefined") return null;

        const types = [
            "audio/webm;codecs=opus",
            "audio/webm",
            "audio/mp4",
            "audio/aac",
            "audio/ogg;codecs=opus"
        ];

        for (const type of types) {
            if (MediaRecorder.isTypeSupported(type)) {
                return { mimeType: type };
            }
        }

        return {};
    }

    function updateRecordingTime(startedAt) {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        const display = panel.querySelector("[data-voice-time]");

        if (display) {
            const minutes = String(Math.floor(elapsed / 60)).padStart(2, "0");
            const seconds = String(elapsed % 60).padStart(2, "0");
            display.textContent = minutes + ":" + seconds;
        }

        if (elapsed >= 120 && window.patriodxVoiceRecorder?.state === "recording") {
            window.patriodxVoiceRecorder.stop();
        }
    }

    voiceButton.addEventListener("click", async () => {
        if (window.patriodxVoiceRecorder?.state === "recording") {
            window.patriodxVoiceRecorder.stop();
            return;
        }

        if (window.patriodxVoiceBlob) {
            return;
        }

        const conversationId = activeConversationId;

        if (!conversationId || !currentUser) {
            showPATRIODXToast("Open a conversation first.", "info");
            return;
        }

        if (!navigator.mediaDevices?.getUserMedia ||
            typeof MediaRecorder === "undefined") {
            showPATRIODXToast(
                "Voice recording is not supported by this browser.",
                "warning"
            );
            return;
        }

        voiceButton.disabled = true;

        const allowed = await patriodxCanSendVoice(conversationId);

        if (!allowed || activeConversationId !== conversationId) {
            voiceButton.disabled = false;
            return;
        }

        const sessionId = ++window.patriodxVoiceSessionId;
        window.patriodxVoiceCancelled = false;

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: true
            });

            if (
                sessionId !== window.patriodxVoiceSessionId ||
                activeConversationId !== conversationId
            ) {
                stream.getTracks().forEach(track => track.stop());
                voiceButton.disabled = false;
                return;
            }

            const options = getRecorderOptions();
            if (!options) {
                stream.getTracks().forEach(track => track.stop());
                throw new Error("No supported audio recording format.");
            }

            const recorder = new MediaRecorder(stream, options);

            window.patriodxVoiceStream = stream;
            window.patriodxVoiceRecorder = recorder;
            window.patriodxVoiceChunks = [];
            window.patriodxVoiceConversationId = conversationId;

            showPanel(
                '<div class="patriodx-recording-status">' +
                    '<span class="patriodx-recording-dot" aria-hidden="true"></span>' +
                    '<span>Recording</span> ' +
                    '<strong data-voice-time>00:00</strong>' +
                '</div>' +
                '<div class="patriodx-voice-preview-actions">' +
                    '<button type="button" data-voice-stop>Stop recording</button>' +
                    '<button type="button" data-voice-cancel>Cancel</button>' +
                '</div>'
            );

            panel.querySelector("[data-voice-stop]").addEventListener(
                "click",
                () => recorder.state === "recording" && recorder.stop()
            );

            panel.querySelector("[data-voice-cancel]").addEventListener(
                "click",
                cancelPATRIODXVoiceRecording
            );

            recorder.addEventListener("dataavailable", event => {
                if (event.data?.size) {
                    window.patriodxVoiceChunks.push(event.data);
                }
            });

            recorder.addEventListener("stop", () => {
                if (window.patriodxVoiceStream) {
                    window.patriodxVoiceStream
                        .getTracks()
                        .forEach(track => track.stop());

                    window.patriodxVoiceStream = null;
                }

                voiceButton.disabled = false;
                voiceButton.textContent = "??";
                voiceButton.title = "Record voice note";
                voiceButton.setAttribute("aria-label", "Record voice note");

                if (window.patriodxVoiceCancelled) return;

                if (window.patriodxVoiceTimer) {
                    clearInterval(window.patriodxVoiceTimer);
                    window.patriodxVoiceTimer = null;
                }

                const mime = recorder.mimeType || "audio/webm";
                const blob = new Blob(window.patriodxVoiceChunks, {
                    type: mime
                });

                if (!blob.size || blob.size > 10 * 1024 * 1024) {
                    showPATRIODXToast(
                        "The recording is empty or exceeds 10 MB.",
                        "warning"
                    );
                    cancelPATRIODXVoiceRecording();
                    return;
                }

                window.patriodxVoiceBlob = blob;
                window.patriodxVoiceObjectUrl = URL.createObjectURL(blob);

                panel.innerHTML =
                    '<div class="patriodx-voice-preview">' +
                        '<audio class="patriodx-voice-audio" controls preload="metadata" src="' +
                            window.patriodxVoiceObjectUrl +
                        '"></audio>' +
                    '</div>' +
                    '<div class="patriodx-voice-preview-actions">' +
                        '<button type="button" data-voice-send>Send voice note</button>' +
                        '<button type="button" data-voice-cancel>Discard</button>' +
                    '</div>';

                voiceButton.disabled = false;

                panel.querySelector("[data-voice-cancel]").addEventListener(
                    "click",
                    cancelPATRIODXVoiceRecording
                );

                panel.querySelector("[data-voice-send]").addEventListener(
                    "click",
                    sendVoiceNote
                );
            });

            recorder.start();

            const startedAt = Date.now();
            window.patriodxVoiceTimer = setInterval(
                () => updateRecordingTime(startedAt),
                1000
            );

            voiceButton.disabled = false;
            setPATRIODXVoiceButtonIcon(voiceButton, true);
            voiceButton.title = "Stop recording";
            voiceButton.setAttribute("aria-label", "Stop recording");
        } catch (error) {
            console.error("Voice recording failed:", error);
            cancelPATRIODXVoiceRecording();
            showPATRIODXToast(
                "Could not start recording. Check microphone permission.",
                "error"
            );
        }
    });

    async function sendVoiceNote() {
        const blob = window.patriodxVoiceBlob;
        const conversationId = window.patriodxVoiceConversationId;

        if (!blob || !conversationId || !currentUser) return;
        if (activeConversationId !== conversationId) {
            cancelPATRIODXVoiceRecording();
            return;
        }

        const sendButton = panel.querySelector("[data-voice-send]");
        if (sendButton) sendButton.disabled = true;

        const allowed = await patriodxCanSendVoice(conversationId);

        if (!allowed || activeConversationId !== conversationId) {
            if (sendButton) sendButton.disabled = false;
            return;
        }

        const rawMime = (blob.type || "audio/webm").split(";")[0].toLowerCase();
        const allowedMimes = [
            "audio/webm",
            "audio/mp4",
            "audio/aac",
            "audio/mpeg",
            "audio/ogg",
            "audio/wav",
            "audio/x-wav"
        ];

        if (!allowedMimes.includes(rawMime)) {
            showPATRIODXToast(
                "This browser produced an unsupported audio format.",
                "error"
            );
            if (sendButton) sendButton.disabled = false;
            return;
        }

        if (blob.size > 10 * 1024 * 1024) {
            showPATRIODXToast("Voice notes must be 10 MB or smaller.", "warning");
            if (sendButton) sendButton.disabled = false;
            return;
        }

        const extensions = {
            "audio/webm": "webm",
            "audio/mp4": "mp4",
            "audio/aac": "aac",
            "audio/mpeg": "mp3",
            "audio/ogg": "ogg",
            "audio/wav": "wav",
            "audio/x-wav": "wav"
        };

        const storagePath =
            currentUser.id + "/" +
            conversationId + "/" +
            crypto.randomUUID() + "." +
            extensions[rawMime];

        try {
            const { error: uploadError } = await supabaseClient.storage
                .from("message-voice-notes")
                .upload(storagePath, blob, {
                    upsert: false,
                    contentType: rawMime
                });

            if (uploadError) throw uploadError;

            const { error: insertError } = await supabaseClient
                .from("messages")
                .insert({
                    conversation_id: conversationId,
                    sender_id: currentUser.id,
                    content: "",
                    attachment_url: storagePath,
                    message_type: "voice"
                });

            if (insertError) {
                await supabaseClient.storage
                    .from("message-voice-notes")
                    .remove([storagePath]);
                throw insertError;
            }

            cancelPATRIODXVoiceRecording();

            if (activeConversationId === conversationId) {
                void loadMessages(conversationId);
            }

            showPATRIODXToast("Voice note sent.", "success");
        } catch (error) {
            console.error("Voice note send failed:", error);
            if (sendButton) sendButton.disabled = false;
            showPATRIODXToast("Could not send voice note.", "error");
        }
    }
})();

window.addEventListener("pagehide", () => {
    cancelPATRIODXVoiceRecording();
});
/* ---------- END PATRIODX VOICE NOTES ---------- */

/* ---------- PATRIODX MESSAGING ENHANCEMENT STYLES ---------- */

(function addPATRIODXMessagingStyles() {
    if (document.getElementById("patriodxMessagingStyles")) return;

    const style = document.createElement("style");
    style.id = "patriodxMessagingStyles";

    style.textContent = `
        /* Keep message controls hidden until requested */
        .patriodx-message-actions {
            display: none;
            align-items: center;
            flex-wrap: wrap;
            gap: 7px;
            margin: 8px 0;
            padding: 7px 10px;
            width: fit-content;
            max-width: 100%;
            background: var(--card-bg, #fff);
            border: 1px solid var(--border-color, #e5e7eb);
            border-radius: 24px;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.10);
            animation: patriodxReactionAppear 0.16s ease-out;
        }

        /* Reveal controls on hover or when a message is held */
        .message-row:hover .patriodx-message-actions,
        .message-row.actions-open .patriodx-message-actions {
            display: flex;
        }

        .patriodx-message-action {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 34px;
            min-height: 34px;
            padding: 5px 9px;
            border: none;
            border-radius: 18px;
            background: transparent;
            color: inherit;
            cursor: pointer;
            font-size: 18px;
            transition: background 0.15s, transform 0.15s;
        }

        .patriodx-message-action:hover {
            background: rgba(124, 58, 237, 0.10);
            transform: scale(1.12);
        }

        /* Delete remains accessible in the message options */
        .patriodx-message-action.danger-btn {
            font-size: 12px;
            color: #dc2626;
            padding: 6px 10px;
        }

        /* Existing reactions displayed beneath a message */
        .patriodx-reactions {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 5px;
            margin: 5px 0 8px;
        }

        .patriodx-reaction {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 4px 9px;
            border: 1px solid var(--border-color, #e5e7eb);
            border-radius: 18px;
            background: var(--card-bg, #fff);
            color: inherit;
            cursor: pointer;
            font-size: 12px;
            transition: transform 0.15s;
        }

        .patriodx-reaction:hover {
            transform: scale(1.06);
        }

        .patriodx-reaction.mine {
            border-color: #7c3aed;
            background: #f3e8ff;
            color: #6d28d9;
        }

        /* Subtle indication when a message is selected */
        .message-row.actions-open .message-bubble {
            outline: 2px solid rgba(124, 58, 237, 0.25);
            outline-offset: 2px;
        }

        /* Private image attachments */
        .patriodx-attachment-preview {
            display: block;
            max-width: min(260px, 100%);
            max-height: 280px;
            margin-top: 8px;
            border-radius: 12px;
            object-fit: contain;
        }

        .patriodx-attachment-name {
            overflow-wrap: anywhere;
            font-size: 12px;
        }

        /* Typing indicator — light mode */
.patriodx-typing-indicator {
    display: block;
    min-height: 18px;
    margin: 5px 0 0;
    padding: 0;
    color: #475569 !important;
    font-size: 12px;
    line-height: 1.4;
    font-weight: 500;
}

.patriodx-typing-indicator:empty {
    display: none;
}

.patriodx-typing-indicator.is-typing {
    display: block;
}

/* Typing indicator — dark mode */
body.dark-mode .patriodx-typing-indicator {
    color: #cbd5e1 !important;
}
/* Reaction controls — light mode */
.patriodx-message-actions,
.patriodx-reaction {
    background: var(--card-bg, #ffffff);
    color: var(--text-color, #0f172a);
    border-color: var(--border-color, #e2e8f0);
}

.patriodx-message-action {
    color: var(--text-color, #0f172a);
}

.patriodx-reaction.mine {
    background: var(--reaction-selected-bg, #f3e8ff);
    color: var(--reaction-selected-text, #6d28d9);
    border-color: var(--primary-color, #7c3aed);
}

/* Reaction controls — dark mode */
body.dark-mode .patriodx-message-actions,
body.dark-mode .patriodx-reaction {
    background: #111827;
    color: #f1f5f9;
    border-color: #374151;
}

body.dark-mode .patriodx-message-action {
    color: #f1f5f9;
}

body.dark-mode .patriodx-reaction.mine {
    background: #3b2767;
    color: #e9d5ff;
    border-color: #a78bfa;
}

body.dark-mode .patriodx-message-action:hover,
body.dark-mode .patriodx-reaction:hover {
    background: #273449;
}
        /* Presence indicators */
        .patriodx-online-dot {
            display: inline-block;
            width: 9px;
            height: 9px;
            border-radius: 50%;
            background: #22c55e;
        }

        .patriodx-online-dot.offline {
            background: #9ca3af;
        }

        @keyframes patriodxReactionAppear {
            from {
                opacity: 0;
                transform: translateY(4px) scale(0.96);
            }
            to {
                opacity: 1;
                transform: translateY(0) scale(1);
            }
        }

        @media (max-width: 600px) {
            .patriodx-attachment-preview {
                max-width: 200px;
            }

            .patriodx-message-actions {
                gap: 5px;
                padding: 5px 8px;
            }

            .patriodx-message-action {
                min-width: 38px;
                min-height: 38px;
            }

            /* On touch screens, show controls only for a selected message */
            .message-row:hover .patriodx-message-actions {
                display: none;
            }
.message-row.actions-open .patriodx-message-actions {
    display: flex;
}

.patriodx-message-actions button {
    pointer-events: auto;
    position: relative;
    z-index: 2;
}
            .message-row.actions-open .patriodx-message-actions {
                display: flex;
            }
        }
    `;

    document.head.appendChild(style);
})();

/* =========================================================
SEND MESSAGE — INSTANT TEXT UI + BACKGROUND SAVE
========================================================= */

if (messageForm && !messageForm.dataset.sendHandlerReady) {
    messageForm.dataset.sendHandlerReady = "true";

    messageForm.addEventListener("submit", async function (event) {
        event.preventDefault();

        if (!currentUser || !activeConversationId) {
            showPATRIODXToast(
                "Please sign in and select a conversation.",
                "warning"
            );
            return;
        }

        const content = messageInput.value.trim();
        const attachmentInput =
            document.getElementById("patriodxAttachmentInput");
        const attachmentFile = attachmentInput?.files?.[0] || null;

        if (!content && !attachmentFile) return;

        if (attachmentFile) {
            if (!attachmentFile.type.startsWith("image/")) {
                showPATRIODXToast("Please select an image file.", "warning");
                return;
            }

            if (attachmentFile.size > 5 * 1024 * 1024) {
                showPATRIODXToast("Images must be 5 MB or smaller.", "warning");
                return;
            }
        }

        const conversationId = activeConversationId;
        const temporaryId = `pending-${crypto.randomUUID()}`;
        const createdAt = new Date().toISOString();

        // Snapshot the current message before clearing the composer.
        messageInput.value = "";
        messageInput.required = false;

        if (attachmentInput) attachmentInput.value = "";

        const attachmentName =
            document.getElementById("patriodxAttachmentName");
        if (attachmentName) attachmentName.textContent = "";

        // Text messages appear immediately. Attachments still need uploading.
        let attachmentPath = null;

        const optimisticRow = document.createElement("div");
        optimisticRow.className = "message-row mine pending";
        optimisticRow.dataset.messageId = temporaryId;

        optimisticRow.innerHTML = `
            <div class="message-bubble mine">
                ${content
                    ? `<div class="message-content">${safe(content)}</div>`
                    : ""}
                <span class="message-time">${safe(formatMessageTime(createdAt))}</span>
            </div>
            <div class="message-send-status" aria-live="polite">Sending…</div>
        `;

        if (!attachmentFile && messageList &&
            activeConversationId === conversationId) {
            messageList.querySelector(".messaging-empty-state")?.remove();
            messageList.appendChild(optimisticRow);
            messageList.scrollTop = messageList.scrollHeight;
        }

        messageSendButton.disabled = true;

        try {
            if (attachmentFile) {
                showPATRIODXToast("Uploading image…", "info");
                attachmentPath =
                    await uploadMessageAttachment(attachmentFile);

                if (!attachmentPath) {
                    messageInput.value = content;
                    return;
                }
            }

            const { data: savedMessage, error: messageError } =
                await supabaseClient
                    .from("messages")
                    .insert({
                        conversation_id: conversationId,
                        sender_id: currentUser.id,
                        content: content || "",
                        attachment_url: attachmentPath
                    })
                    .select("*")
                    .single();

if (messageError) throw messageError;

// Remove the temporary message after Supabase confirms saving.
// The realtime subscription should display the confirmed message.
optimisticRow.remove();

// Refresh the sender's inbox preview after a successful send.
void loadConversations({ silent: true });

        } catch (error) {
            console.error("Could not send message:", error);

            optimisticRow.remove();

            // Restore text so the user can retry if saving failed.
            messageInput.value = content;

            showPATRIODXToast(
                "Message wasn't sent. Your text has been restored so you can retry.",
                "error"
            );

        } finally {
            messageSendButton.disabled = false;
            messageInput.focus();
        }
    });
}


/* =========================================================
   REALTIME MESSAGES — OPTIMIZED
========================================================= */
function subscribeToMessages(conversationId) {
    if (messagingRealtimeChannel) {
        supabaseClient.removeChannel(messagingRealtimeChannel);
        messagingRealtimeChannel = null;
    }

    messagingRealtimeChannel = supabaseClient
        .channel(`messages-${conversationId}`, {
            config: {
                presence: {
                    key: currentUser.id
                }
            }
        })

        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "messages",
                filter: `conversation_id=eq.${conversationId}`
            },
            async (payload) => {
                if (activeConversationId !== conversationId) return;

                const message = payload.new;
                const oldMessage = payload.old;

                // Deletions should remove only the affected message.
                if (payload.eventType === "DELETE") {
                    const deletedRow = messageList?.querySelector(
                        `[data-message-id="${CSS.escape(String(oldMessage?.id))}"]`
                    );
                    deletedRow?.remove();
                    return;
                }

                if (!message?.id) return;

                const existingRow = messageList?.querySelector(
                    `[data-message-id="${CSS.escape(String(message.id))}"]`
                );

                // If this is an UPDATE, refresh the conversation only when
                // the message isn't already rendered and cannot be updated safely.
                if (payload.eventType === "UPDATE") {
                    if (!existingRow) {
                        void loadMessages(conversationId);
                        return;
                    }

                    const content = existingRow.querySelector(".message-content");

                    if (content && content.textContent !== (message.content || "")) {
                        content.textContent = message.content || "";
                    }

                    const seen = existingRow.querySelector(".message-seen-status");

                    if (message.sender_id === currentUser.id && message.is_read) {
                        if (!seen) {
                            const status = document.createElement("div");
                            status.className = "message-seen-status";
                            status.textContent = "Seen";
                            existingRow.appendChild(status);
                        }
                    } else {
                        seen?.remove();
                    }

                    return;
                }

                // Ignore an INSERT if the message is already on screen.
                if (existingRow) return;

                const mine = message.sender_id === currentUser.id;

                // Build the new row without reloading the conversation.
                const row = document.createElement("div");
                row.className = `message-row ${mine ? "mine" : "theirs"}`;
                row.dataset.messageId = message.id;

                row.innerHTML = `
                    <div class="message-bubble ${mine ? "mine" : "theirs"}">
                        ${
                           message.content
    ? renderPATRIODXMessageContent(message)
    : ""
                        }
                        <span class="message-time">${safe(formatMessageTime(message.created_at))}</span>
                    </div>

                    <div class="patriodx-message-actions">
                        <button type="button"
                            class="patriodx-message-action"
                            data-react-heart="${safe(message.id)}"
                            aria-label="React with heart">❤️</button>
                        <button type="button"
                            class="patriodx-message-action"
                            data-react-laugh="${safe(message.id)}"
                            aria-label="React with laughter">😂</button>
                        <button type="button"
                            class="patriodx-message-action"
                            data-react-like="${safe(message.id)}"
                            aria-label="React with thumbs up">👍</button>
                        ${
                            mine
                                ? `<button type="button"
                                    class="patriodx-message-action danger-btn"
                                    data-delete-message="${safe(message.id)}">Delete</button>`
                                : ""
                        }
                    </div>

                    <div class="patriodx-reactions"
                        data-reactions-for="${safe(message.id)}"></div>
                `;

                messageList.querySelector(".messaging-empty-state")?.remove();
                messageList.appendChild(row);
                if (message.message_type === "voice" && message.attachment_url) {
                    void attachPATRIODXVoicePlayer(row, message);
                }
                messageList.scrollTop = messageList.scrollHeight;

                // Load this message's reactions in the background.
                void getMessageReactions(message.id)
                    .then(html => {
                        patriodxReactionCache.set(message.id, html || "");

                        if (row.isConnected) {
                            const reactions = row.querySelector(".patriodx-reactions");
                            if (reactions) reactions.innerHTML = html || "";
                        }
                    })
                    .catch(error => {
                        console.error("Could not load new message reactions:", error);
                    });

            // Mark incoming messages read and refresh inbox unread counts.
if (!mine) {
    void supabaseClient.rpc("mark_messages_read", {
        p_conversation_id: conversationId
    }).then(async ({ error }) => {
        if (error) {
            console.error("Read receipt update failed:", error);
            return;
        }

        await loadConversations({
            silent: true
        }).catch(refreshError => {
            console.error(
                "Unread badge refresh failed:",
                refreshError
            );
        });
    });
}
            }
        )

        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "message_reactions"
            },
            async (payload) => {
                if (activeConversationId !== conversationId) return;

                const messageId =
                    payload?.new?.message_id ||
                    payload?.old?.message_id;

                if (!messageId) return;

                try {
                    const html = await getMessageReactions(messageId);
                    patriodxReactionCache.set(messageId, html || "");

                    const row = messageList?.querySelector(
                        `[data-message-id="${CSS.escape(String(messageId))}"]`
                    );

                    const container = row?.querySelector(".patriodx-reactions");

                    if (container) container.innerHTML = html || "";
                } catch (error) {
                    console.error("Could not refresh reactions:", error);
                }
            }
        )

        .on("broadcast", { event: "typing" }, async ({ payload }) => {
            if (!payload || payload.user_id === currentUser.id) return;

            const header = document.getElementById("chatHeader");
            if (!header) return;

            let indicator = document.getElementById("patriodxTypingIndicator");

            if (!indicator) {
                indicator = document.createElement("p");
                indicator.id = "patriodxTypingIndicator";
                indicator.className = "patriodx-typing-indicator";
                header.appendChild(indicator);
            }

            clearTimeout(window.patriodxTypingTimer);

            if (payload.typing === false) {
                indicator.textContent = "";
                indicator.classList.remove("is-typing");
                return;
            }

            let senderName = "";

            try {
                const { data: profile, error } = await supabaseClient
                    .from("profiles")
                    .select("display_name, username")
                    .eq("id", payload.user_id)
                    .maybeSingle();

                if (error) throw error;

                senderName =
                    profile?.display_name?.trim() ||
                    (profile?.username ? `@${profile.username}` : "");
            } catch (error) {
                console.error("Could not load typing user's profile:", error);
            }

            if (activeConversationId !== conversationId) return;

            indicator.textContent = `${senderName || "Someone"} is typing…`;
            indicator.classList.add("is-typing");

            window.patriodxTypingTimer = setTimeout(() => {
                indicator.textContent = "";
                indicator.classList.remove("is-typing");
            }, 3000);
        })

    .on("presence", { event: "sync" }, () => {
    if (
        String(activeConversationId) !== String(conversationId) ||
        !messagingRealtimeChannel
    ) {
        return;
    }

    const states = messagingRealtimeChannel.presenceState();

            document.querySelectorAll("[data-presence-user]").forEach(node => {
                const userId = node.dataset.presenceUser;
                const online = Boolean(states[userId]);

                node.classList.toggle("online", online);
                node.classList.toggle("offline", !online);
                node.title = online ? "Online" : "Offline";
            });

            const onlineDot = document.getElementById("patriodxChatOnlineDot");
            const onlineStatus = document.getElementById("patriodxChatOnlineStatus");

            if (!onlineDot || !onlineStatus) return;

            const otherUserId = onlineDot.dataset.userId;
            const online = Boolean(otherUserId && states[otherUserId]);

            onlineDot.classList.toggle("online", online);
            onlineDot.classList.toggle("offline", !online);
            onlineDot.title = online ? "Online" : "Offline";

            onlineStatus.textContent = online ? "Online" : "Offline";
            onlineStatus.classList.toggle("online", online);
        })

.subscribe(async status => {
    if (status === "SUBSCRIBED") {
        const subscribedChannel = messagingRealtimeChannel;

        if (
            !currentUser ||
            String(activeConversationId) !== String(conversationId) ||
            !subscribedChannel
        ) {
            return;
        }

        await subscribedChannel.track({
            user_id: currentUser.id,
            online_at: new Date().toISOString()
        });

        window.patriodxActiveChatReconnectDelay = 3000;

        if (window.patriodxActiveChatReconnectTimer) {
            clearTimeout(window.patriodxActiveChatReconnectTimer);
            window.patriodxActiveChatReconnectTimer = null;
        }

        return;
    }

    if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT"
    ) {
        console.error(
            "PATRIODX active chat realtime error:",
            status
        );

        if (window.patriodxActiveChatReconnectTimer) return;

        const delay =
            window.patriodxActiveChatReconnectDelay || 3000;

        window.patriodxActiveChatReconnectTimer = setTimeout(() => {
            window.patriodxActiveChatReconnectTimer = null;

            if (
                !currentUser ||
                !navigator.onLine ||
                String(activeConversationId) !== String(conversationId)
            ) {
                return;
            }

            subscribeToMessages(conversationId);

            // Recover messages that may have arrived during disconnection.
            void loadMessages(conversationId);

        }, delay);

        window.patriodxActiveChatReconnectDelay = Math.min(
            delay * 2,
            30000
        );
    }
});

    if (typeof setupPATRIODXTyping === "function") {
        setupPATRIODXTyping(conversationId);
    }
function setupPATRIODXTyping(conversationId) {
    const input = document.getElementById("messageInput");

    if (!input || !messagingRealtimeChannel) return;

    const channel = messagingRealtimeChannel;
    let isTyping = false;

    const sendTyping = typing => channel.send({
        type: "broadcast",
        event: "typing",
        payload: {
            user_id: currentUser.id,
            typing
        }
    });

    const stopTyping = () => {
        if (!isTyping) return;

        isTyping = false;
        void sendTyping(false);
    };

    window.patriodxTypingSendStop = stopTyping;

    input._patriodxTypingHandler = () => {
        if (activeConversationId !== conversationId) return;

        if (!isTyping) {
            isTyping = true;
            void sendTyping(true);
        }

        clearTimeout(window.patriodxTypingStopTimer);

        window.patriodxTypingStopTimer = setTimeout(() => {
            window.patriodxTypingStopTimer = null;
            stopTyping();
        }, 2000);
    };

    input.addEventListener(
        "input",
        input._patriodxTypingHandler
    );
}
}
/* =========================================================
   NEW CONVERSATION — OPEN USER PICKER
========================================================= */

if (newConversationButton) {
    newConversationButton.addEventListener("click", async function () {
        if (!currentUser) {
            showPATRIODXToast("Please log in first.", "warning");
            return;
        }

        if (!newConversationModal) return;

        newConversationModal.style.display = "flex";
        document.body.style.overflow = "hidden";

        if (conversationUserSearch) {
            conversationUserSearch.value = "";
        }

        await loadConversationUsers();

        requestAnimationFrame(() => {
            conversationUserSearch?.focus();
        });

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    });
}
/* =========================================================
   PATRIODX — DEDICATED INCOMING MESSAGE ALERT
========================================================= */

let patriodxMessageAlertChannel = null;
let patriodxMessageAlertTimer = null;
/* =========================================================
   PATRIODX — MESSAGE SOUND PREFERENCE
========================================================= */

let patriodxMessageAudioContext = null;

function getPATRIODXMessageSoundPreference() {
    const key = `patriodxMessageSound:${currentUser?.id || "guest"}`;

    return localStorage.getItem(key) !== "false";
}

function playPATRIODXMessageSound() {
    if (!getPATRIODXMessageSoundPreference()) return;

    // Audio must first be unlocked by a user interaction.
    if (
        !patriodxMessageAudioContext ||
        patriodxMessageAudioContext.state !== "running"
    ) {
        return;
    }

    try {
        const oscillator =
            patriodxMessageAudioContext.createOscillator();

        const gain =
            patriodxMessageAudioContext.createGain();

        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(
            880,
            patriodxMessageAudioContext.currentTime
        );

        gain.gain.setValueAtTime(
            0.0001,
            patriodxMessageAudioContext.currentTime
        );

        gain.gain.exponentialRampToValueAtTime(
            0.12,
            patriodxMessageAudioContext.currentTime + 0.03
        );

        gain.gain.exponentialRampToValueAtTime(
            0.0001,
            patriodxMessageAudioContext.currentTime + 0.22
        );

        oscillator.connect(gain);
        gain.connect(patriodxMessageAudioContext.destination);

        oscillator.start();
        oscillator.stop(
            patriodxMessageAudioContext.currentTime + 0.23
        );

    } catch (error) {
        console.error("Message sound failed:", error);
    }
}

const patriodxMessageSoundToggle =
    document.getElementById("patriodxMessageSoundToggle");

if (patriodxMessageSoundToggle) {
    patriodxMessageSoundToggle.checked =
        getPATRIODXMessageSoundPreference();

    patriodxMessageSoundToggle.addEventListener(
        "change",
        function () {
            const key =
                `patriodxMessageSound:${currentUser?.id || "guest"}`;

            localStorage.setItem(
                key,
                String(this.checked)
            );
        }
    );
}

// Browsers require a user interaction before audio can play.
async function unlockPATRIODXMessageAudio() {
    try {
        const AudioContextClass =
            window.AudioContext || window.webkitAudioContext;

        if (!AudioContextClass) return;

        if (!patriodxMessageAudioContext) {
            patriodxMessageAudioContext =
                new AudioContextClass();
        }

        if (
            patriodxMessageAudioContext.state === "suspended"
        ) {
            await patriodxMessageAudioContext.resume();
        }

    } catch (error) {
        // Browser may restrict audio until another user interaction.
        console.debug(
            "PATRIODX message audio is waiting for user interaction."
        );
    }
}
document.addEventListener(
    "pointerdown",
    unlockPATRIODXMessageAudio,
    { capture: true }
);

document.addEventListener(
    "keydown",
    unlockPATRIODXMessageAudio,
    { capture: true }
);
const patriodxSeenMessageAlerts = new Set();

function showPATRIODXMessageAlert(message, senderProfile = null) {
    if (!message || !message.id) return;

    const senderName =
        senderProfile?.display_name ||
        senderProfile?.username ||
        "Someone";

    const preview =
        message.content?.trim() ||
        (message.attachment_url ? "Sent an attachment" : "New message");

    let alertBox = document.getElementById(
        "patriodxIncomingMessageAlert"
    );

    if (!alertBox) {
        alertBox = document.createElement("button");
        alertBox.type = "button";
        alertBox.id = "patriodxIncomingMessageAlert";

        alertBox.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            z-index: 999999;
            display: flex;
            align-items: center;
            gap: 12px;
            width: min(360px, calc(100vw - 32px));
            padding: 14px;
            border: 1px solid var(--border-color, #e5e7eb);
            border-radius: 16px;
            background: var(--card-bg, #ffffff);
            color: var(--text-color, #111827);
            box-shadow: 0 12px 35px rgba(0,0,0,.18);
            text-align: left;
            cursor: pointer;
            animation: patriodxMessageAlertIn .2s ease-out;
        `;

        document.body.appendChild(alertBox);
    }

    alertBox.innerHTML = `
        <span style="
            width:42px;
            height:42px;
            min-width:42px;
            border-radius:50%;
            display:flex;
            align-items:center;
            justify-content:center;
            background:#ede9fe;
            color:#7c3aed;
        ">
            <i data-lucide="message-circle"></i>
        </span>

        <span style="min-width:0;flex:1;">
            <strong style="display:block;font-size:14px;">
                ${safe(senderName)}
            </strong>
            <span style="
                display:block;
                margin-top:3px;
                font-size:13px;
                opacity:.75;
                overflow:hidden;
                text-overflow:ellipsis;
                white-space:nowrap;
            ">
                ${safe(preview)}
            </span>
            <small style="display:block;margin-top:4px;color:#7c3aed;">
                New message · Open Messages
            </small>
        </span>

        <span aria-hidden="true">›</span>
    `;

    alertBox.onclick = async function () {
        playPATRIODXMessageSound();
        clearTimeout(patriodxMessageAlertTimer);

        alertBox.remove();

        if (typeof navigatePATRIODX === "function") {
            navigatePATRIODX("messaging");
        }

        await openConversation(message.conversation_id);
    };

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    clearTimeout(patriodxMessageAlertTimer);

    patriodxMessageAlertTimer = setTimeout(() => {
        alertBox?.remove();
    }, 6000);
}


/* =========================================================
   REALTIME INBOX UPDATES — PATRIODX
========================================================= */

async function subscribeToMessagingInbox() {

    if (!currentUser) return;

    if (messagingInboxRealtimeChannel) {
        await supabaseClient.removeChannel(
            messagingInboxRealtimeChannel
        );

        messagingInboxRealtimeChannel = null;
    }

    // Only alert for conversations this user belongs to.
    const { data: memberships, error } =
        await supabaseClient
            .from("conversation_members")
            .select("conversation_id")
            .eq("user_id", currentUser.id);

    if (error) {
        console.error(
            "Could not load messaging memberships:",
            error
        );
        return;
    }

    const myConversationIds = new Set(
        (memberships || []).map(
            member => String(member.conversation_id)
        )
    );

    messagingInboxRealtimeChannel = supabaseClient
        .channel(`messaging-inbox-${currentUser.id}`)
        .on(
            "postgres_changes",
            {
                event: "INSERT",
                schema: "public",
                table: "messages"
            },
            async payload => {

                const message = payload.new;

                if (
                    !message?.conversation_id ||
                    message.sender_id === currentUser.id ||
                    !myConversationIds.has(
                        String(message.conversation_id)
                    )
                ) {
                    return;
                }

                // Refresh previews, conversation order and unread badges.
                if (messagingInboxRefreshTimer) {
                    clearTimeout(messagingInboxRefreshTimer);
                }

                messagingInboxRefreshTimer = setTimeout(() => {
                    messagingInboxRefreshTimer = null;

                    loadConversations({
                        silent: true
                    }).catch(error => {
                        console.error(
                            "Realtime inbox refresh failed:",
                            error
                        );
                    });
                }, 200);

               // Do not interrupt the user when this conversation is already open.
if (
    String(activeConversationId) ===
        String(message.conversation_id) &&
    document.visibilityState === "visible"
) {
    return;
}

// Avoid displaying the same alert twice.
if (patriodxSeenMessageAlerts.has(message.id)) {
    return;
}
                patriodxSeenMessageAlerts.add(message.id);

                // Keep the alert cache from growing indefinitely.
                if (patriodxSeenMessageAlerts.size > 200) {
                    const oldest =
                        patriodxSeenMessageAlerts.values().next().value;

                    patriodxSeenMessageAlerts.delete(oldest);
                }

                let senderProfile = null;

                try {
                    const cachedProfile =
                        window.patriodxConversationProfileCache?.get(
                            message.sender_id
                        );

                    if (cachedProfile) {
                        senderProfile = cachedProfile;
                    } else {
                        const { data, error: profileError } =
                            await supabaseClient
                                .from("profiles")
                                .select(
                                    "id, username, display_name, avatar_url"
                                )
                                .eq("id", message.sender_id)
                                .maybeSingle();

                        if (profileError) throw profileError;

                        senderProfile = data;
                    }

                } catch (profileError) {
                    console.error(
                        "Could not load message sender:",
                        profileError
                    );
                }

                showPATRIODXMessageAlert(
                    message,
                    senderProfile
                );
            }
        )
                // Detect conversations added while PATRIODX is open.
        .on(
            "postgres_changes",
            {
                event: "INSERT",
                schema: "public",
                table: "conversation_members",
                filter: `user_id=eq.${currentUser.id}`
            },
            payload => {
                const conversationId =
                    payload.new?.conversation_id;

                if (!conversationId) return;

                myConversationIds.add(
                    String(conversationId)
                );

                // Refresh the inbox for the newly created conversation.
                loadConversations({
                    silent: true
                }).catch(error => {
                    console.error(
                        "New conversation inbox refresh failed:",
                        error
                    );
                });
            }
        )
       .subscribe(status => {

    if (status === "SUBSCRIBED") {
        console.log("PATRIODX messaging inbox connected.");

        window.patriodxMessagingReconnectDelay = 3000;

        if (window.patriodxMessagingReconnectTimer) {
            clearTimeout(
                window.patriodxMessagingReconnectTimer
            );

            window.patriodxMessagingReconnectTimer = null;
        }

        return;
    }

    if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT"
    ) {
        console.error(
            "PATRIODX messaging realtime error:",
            status
        );

        if (window.patriodxMessagingReconnectTimer) {
            return;
        }

        const delay =
            window.patriodxMessagingReconnectDelay || 3000;

        window.patriodxMessagingReconnectTimer = setTimeout(
            async () => {
                window.patriodxMessagingReconnectTimer = null;

                if (!currentUser || !navigator.onLine) {
                    return;
                }

                await subscribeToMessagingInbox();

            },
            delay
        );

        window.patriodxMessagingReconnectDelay = Math.min(
            delay * 2,
            30000
        );
    }
});
}
/* =========================================================
   PATRIODX — MESSAGE REALTIME RECOVERY
========================================================= */

if (!window.patriodxMessagingRecoveryInstalled) {
    window.patriodxMessagingRecoveryInstalled = true;

    // Reconnect and refresh when the network returns.
    window.addEventListener("online", async () => {
        if (!currentUser) return;

        await subscribeToMessagingInbox();

        await loadConversations({
            silent: true
        }).catch(error => {
            console.error(
                "Messages recovery refresh failed:",
                error
            );
        });
    });

    // Refresh the inbox when the user returns to the app.
    document.addEventListener("visibilitychange", () => {
        if (
            document.visibilityState !== "visible" ||
            !currentUser
        ) {
            return;
        }

        loadConversations({
            silent: true
        }).catch(error => {
            console.error(
                "Messages visibility refresh failed:",
                error
            );
        });
    });
}
/* =========================================================
   START MESSAGING
========================================================= */

if (
    conversationList &&
    currentUser
) {
    subscribeToMessagingInbox();
    loadConversations();

}

/* =========================================================
   PATRIODX CALL HISTORY
========================================================= */

let patriodxCallsHistoryRequestId = 0;

async function loadPATRIODXCallHistory() {

    const list = document.getElementById("callsHistoryList");

    if (!list || !currentUser?.id) return;

    const requestId = ++patriodxCallsHistoryRequestId;

    list.innerHTML = `
        <div class="messaging-empty-state">
            <div><i data-lucide="loader-circle"></i></div>
            <p>Loading call history...</p>
        </div>
    `;

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    try {

        const { data: calls, error } = await supabaseClient
            .from("patriodx_calls")
            .select(`
                id,
                conversation_id,
                caller_id,
                callee_id,
                call_type,
                status,
                created_at,
                answered_at,
                ended_at
            `)
            .or(
                `caller_id.eq.${currentUser.id},callee_id.eq.${currentUser.id}`
            )
            .order("created_at", { ascending: false })
            .limit(50);

        if (error) throw error;

        if (
            requestId !== patriodxCallsHistoryRequestId ||
            !list.isConnected
        ) return;

        if (!calls || !calls.length) {

            list.innerHTML = `
                <div class="messaging-empty-state">
                    <div><i data-lucide="phone"></i></div>
                    <h3>No calls yet</h3>
                    <p>Your call history will appear here.</p>
                </div>
            `;

if (typeof lucide !== "undefined") {
    lucide.createIcons();
}
            return;
        }

        const peerIds = [
            ...new Set(
                calls.map(call =>
                    call.caller_id === currentUser.id
                        ? call.callee_id
                        : call.caller_id
                ).filter(Boolean)
            )
        ];

        const { data: profiles, error: profileError } =
            await supabaseClient
                .from("profiles")
                .select("id, username, display_name")
                .in("id", peerIds);

        if (profileError) throw profileError;

        const profileMap = Object.fromEntries(
            (profiles || []).map(profile => [
                profile.id,
                profile
            ])
        );

        if (
            requestId !== patriodxCallsHistoryRequestId ||
            !list.isConnected
        ) return;

        list.innerHTML = calls.map(call => {

            const outgoing = call.caller_id === currentUser.id;

            const otherUserId = outgoing
                ? call.callee_id
                : call.caller_id;

            const profile = profileMap[otherUserId] || {};

            const name =
                profile.display_name ||
                (profile.username
                    ? `@${profile.username}`
                    : "PATRIODX User");

            const type = call.call_type === "video"
                ? "Video call"
                : "Voice call";

            const icon = call.call_type === "video"
                ? "video"
                : "phone";

            let status = call.status;

            if (status === "ended") status = "Completed";
            else if (status === "missed") status = "Missed call";
            else if (status === "declined") status = "Declined";
            else if (status === "cancelled") status = "Cancelled";
            else if (status === "ringing") status = outgoing
                ? "Outgoing"
                : "Incoming";
            else if (status === "accepted") status = "Accepted";

            const date = new Date(call.created_at)
                .toLocaleString([], {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit"
                });

            return `
                <article class="calls-history-item">

                    <div class="calls-history-avatar">
                        <i data-lucide="${icon}"></i>
                    </div>

                    <div class="calls-history-person">
                        <strong>${safe(name)}</strong>
                        <span>
                            ${safe(type)} ·
                            ${outgoing ? "Outgoing" : "Incoming"}
                        </span>
                    </div>

                    <div class="calls-history-meta">
                        <strong class="calls-history-status">
                            ${safe(status)}
                        </strong>

                        <time>${safe(date)}</time>
                    </div>

                </article>
            `;

        }).join("");

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

    } catch (error) {

        console.error(
            "PATRIODX call history error:",
            error
        );

        if (requestId !== patriodxCallsHistoryRequestId) return;

        list.innerHTML = `
            <div class="messaging-empty-state">
                <div><i data-lucide="triangle-alert"></i></div>
                <h3>Could not load calls</h3>
                <p>${safe(error.message || "Please try again.")}</p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
    lucide.createIcons();
}
    }
}

window.loadPATRIODXCallHistory = loadPATRIODXCallHistory;


/* =========================================================
   CALLS PAGE NAVIGATION
========================================================= */

document.addEventListener("click", function(event) {

    const openButton = event.target.closest(
        "#openCallsPageButton"
    );

    if (openButton) {

        event.preventDefault();

        navigatePATRIODX("calls");

        return;
    }

    const backButton = event.target.closest(
        "#callsBackButton"
    );

    if (backButton) {

        event.preventDefault();

        navigatePATRIODX("messaging");

        return;
    }

    const refreshButton = event.target.closest(
        "#callsRefreshButton"
    );

    if (refreshButton) {

        event.preventDefault();

        loadPATRIODXCallHistory();
    }

});
/* =========================================================
   MAKE FUNCTIONS AVAILABLE
========================================================= */

window.openConversation =
    openConversation;
  document.addEventListener("click", async function (event) {
    const profileTarget = event.target.closest(
        "[data-open-chat-profile]"
    );

    if (!profileTarget) return;

    const userId = profileTarget.dataset.openChatProfile;

    if (!userId || !userId.trim()) return;

    event.preventDefault();

    try {
         if (window.matchMedia("(max-width: 768px)").matches) {
            mobileProfileReturnSection = "messaging";
            mobileProfileReturnScrollY = 0;
            window.patriodxChatProfileReturnConversationId =
                activeConversationId || null;
        }
        await loadPublicProfile(userId);

        document.getElementById("publicProfileCard")
            ?.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
    } catch (error) {
        console.error("Could not open chat user's profile:", error);

        showPATRIODXToast(
            "Could not open this profile. Please try again.",
            "error"
        );
    }
});
document.addEventListener("keydown", function (event) {
    const profileTarget = event.target.closest(
        "[data-open-chat-profile]"
    );

    if (!profileTarget) return;

    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        profileTarget.click();
    }
});
/* =========================================================
   PATRIODX NOTIFICATIONS
========================================================= */

const notificationList =
    document.getElementById("notificationList");

const notificationStatus =
    document.getElementById("notificationStatus");

const markAllNotificationsButton =
    document.getElementById(
        "markAllNotificationsButton"
    );


/* ---------------------------------------------------------
   LOAD NOTIFICATIONS
--------------------------------------------------------- */
/* =========================================================
   NOTIFICATIONS
========================================================= */

let notificationsCache = [];
let notificationFilter = "all";


async function loadNotifications() {

    if (!currentUser) {
        return;
    }

    const notificationList =
        document.getElementById("notificationsList");

    if (!notificationList) {
        return;
    }

    notificationList.innerHTML = `
        <div class="notifications-empty">
            <div class="notifications-empty-icon">
                <i data-lucide="loader-circle"></i>
            </div>
            <h3>Loading notifications...</h3>
            <p>Please wait.</p>
        </div>
    `;

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

const { data, error } =
    await supabaseClient
        .from("notifications")
        .select("*")
        .eq("user_id", currentUser.id)
        .neq("type", "message")
        .order("created_at", {
            ascending: false
        });
if (error) {
    console.error("Error loading notifications:", error);
    return;
}

const senderIds = [
    ...new Set(
        (data || [])
            .map(notification => notification.sender_id)
            .filter(Boolean)
    )
];

let senderProfiles = {};

if (senderIds.length > 0) {
    const { data: profiles, error: profilesError } =
        await supabaseClient
            .from("profiles")
.select(
    "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
)
            .in("id", senderIds);

    if (profilesError) {
        console.error(
            "Error loading notification sender profiles:",
            profilesError
        );
    } else {
        senderProfiles = Object.fromEntries(
            (profiles || []).map(profile => [
                profile.id,
                profile
            ])
        );
    }
}

    if (error) {

        console.error(
            "Could not load notifications:",
            error
        );

        notificationList.innerHTML = `
            <div class="notifications-empty">
                <div class="notifications-empty-icon">
                    <i data-lucide="triangle-alert"></i>
                </div>
                <h3>Could not load notifications</h3>
                <p>
                    ${error.message || "Please try again."}
                </p>
            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }
window.notificationSenderProfiles = senderProfiles;

    notificationsCache = data || [];

    renderNotifications();
}


/* ---------------------------------------------------------
   RENDER NOTIFICATIONS
--------------------------------------------------------- */

function renderNotifications() {

    const notificationList =
        document.getElementById("notificationsList");

    if (!notificationList) {
        return;
    }


    let notifications =
        [...notificationsCache];


    if (notificationFilter === "unread") {

        notifications =
            notifications.filter(
                notification =>
                    notification.is_read !== true
            );
    }


    if (!notifications.length) {

        notificationList.innerHTML = `
            <div class="notifications-empty">

                <div class="notifications-empty-icon">
                    <i data-lucide="bell-off"></i>
                </div>

                <h3>
                    ${
                        notificationFilter === "unread"
                            ? "You're all caught up"
                            : "No notifications yet"
                    }
                </h3>

                <p>
                    ${
                        notificationFilter === "unread"
                            ? "You have no unread notifications."
                            : "New activity will appear here."
                    }
                </p>

            </div>
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        return;
    }


    notificationList.innerHTML =
        notifications.map(notification => {

            const isUnread =
                notification.is_read !== true;


            let icon = "bell";


            if (notification.type === "like") {
                icon = "heart";
            }

            if (notification.type === "comment") {
                icon = "message-circle";
            }

            if (notification.type === "message") {
                icon = "mail";
            }

            if (notification.type === "sale") {
                icon = "shopping-cart";
            }

            if (notification.type === "system") {
                icon = "settings";
            }

            if (notification.type === "follow") {
                icon = "user-plus";
            }

            if (notification.type === "repost") {
                icon = "repeat-2";
            }
          const createdAt =
    notification.created_at
        ? formatRelativeTime(notification.created_at)
        : "";

            const sender =
                window.notificationSenderProfiles?.[
                    notification.sender_id
                ];

            const senderName =
                sender?.display_name ||
                sender?.username ||
                "PATRIODX User";
const activityMessages = {
    like: "Liked your post",
    comment: "Commented on your post",
    follow: "Started following you",
    repost: "Reposted your post",
    tag: "Mentioned you in a post"
};

const activityMessage =
    activityMessages[
        String(notification.type || "").toLowerCase()
    ];
            const senderAvatar =
                sender?.avatar_url || "";

            const senderInitial =
                senderName.charAt(0).toUpperCase();

            const badgeHTML =
                sender && typeof getPATRIODXBadge === "function"
                    ? getPATRIODXBadge(sender)
                    : "";

            return `
                <div
                    class="notification-item ${
                        isUnread ? "unread" : ""
                    }"
                    onclick="handleNotificationClick('${notification.id}')"
                >

                    <button
                        type="button"
                        class="notification-avatar-button"
                        data-sender-id="${safe(sender?.id || "")}"
                        aria-label="View ${safe(senderName)}'s profile"
                        onclick="
                            event.stopPropagation();
                            openNotificationSenderProfile(this.dataset.senderId);
                        "
                    >
                                             <div class="notification-avatar">
                            ${
                                senderAvatar
                                    ? `
                                        <img
                                            src="${safe(senderAvatar)}"
                                            alt=""
                                            loading="lazy"
                                            onerror="
                                                this.style.display='none';
                                                this.nextElementSibling.style.display='flex';
                                            "
                                        />
                                    `
                                    : ""
                            }

                            <span
                                class="notification-avatar-fallback"
                                style="display:${senderAvatar ? "none" : "flex"};"
                            >
                                <i data-lucide="user"></i>
                            </span>
                        </div>

                        <span class="notification-avatar-activity">
                            <i data-lucide="${icon}"></i>
                        </span>
                    </button>

                    <div class="notification-content">

                       <p class="notification-text">
    <strong>
        ${safe(senderName)}
        ${badgeHTML}
    </strong>

    ${safe(
        activityMessage ||
        notification.message ||
        notification.title ||
        "Sent you a notification"
    )}
</p>

                        <span class="notification-time">
                            ${createdAt}
                        </span>

                    </div>

                    ${
                        isUnread
                            ? `
                                <span
                                    class="notification-unread-dot"
                                    aria-label="Unread"
                                ></span>
                            `
                            : ""
                    }

                </div>
            `;

        }).join("");


   if (typeof lucide !== "undefined") {
    lucide.createIcons();
}

updateNotificationUnreadBadge();
}

function updateNotificationUnreadBadge() {

    const unreadCount =
        notificationsCache.filter(
            notification =>
                notification.is_read !== true
        ).length;

    const badges = [
        document.getElementById("notificationUnreadBadge"),
        document.getElementById("mobileNotificationBadge")
    ].filter(Boolean);

    badges.forEach(badge => {

        if (unreadCount <= 0) {
            badge.style.display = "none";
            return;
        }

        badge.textContent =
            unreadCount > 99
                ? "99+"
                : unreadCount;

        badge.style.display = "inline-flex";
    });
}
/* ---------------------------------------------------------
MARK NOTIFICATIONS AS READ WHEN OPENING NOTIFICATIONS
--------------------------------------------------------- */
async function markNotificationsReadOnOpen() {

    if (!currentUser) return;

    const unreadNotifications =
        notificationsCache.filter(
            notification => notification.is_read !== true
        );

    if (!unreadNotifications.length) {
        updateNotificationUnreadBadge();
        return;
    }

    const { error } = await supabaseClient
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", currentUser.id)
        .eq("is_read", false);

    if (error) {
        console.error(
            "Failed to mark notifications as read:",
            error
        );
        return;
    }

    notificationsCache =
        notificationsCache.map(notification => ({
            ...notification,
            is_read: true
        }));

    renderNotifications();
}

/* ---------------------------------------------------------
NOTIFICATION CLICK
--------------------------------------------------------- */
let mobileProfileReturnSection = "profile";
let mobileProfileReturnScrollY = 0;
let mobilePostViewerReturnSection = "profile";
async function openNotificationSenderProfile(userId) {

    if (!userId || !currentUser) return;

    mobileProfileReturnSection = "notifications";

    if (typeof navigatePATRIODX === "function") {
        navigatePATRIODX("profile");
    }

    if (typeof loadPublicProfile === "function") {
        await loadPublicProfile(userId);

        const profileCard =
            document.getElementById("publicProfileCard");

        if (profileCard) {
            profileCard.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        }
    }
}
async function handleNotificationClick(notificationId) {


const notification =
    notificationsCache.find(
        item => item.id === notificationId
    );

if (!notification) {
    return;
}

if (notification.is_read !== true) {
    await markNotificationRead(
        notificationId,
        false
    );
}

const type =
    (notification.type || "").toLowerCase();

/* -----------------------------------------------------
LIKE / COMMENT — OPEN THE POST IN THE EXISTING VIEWER
----------------------------------------------------- */

if (
    type === "like" ||
    type === "comment" ||
    type === "tag" ||
    type === "repost"
) {
    mobilePostViewerReturnSection = "notifications";
const postId = notification.related_id;


if (!postId) {
    showPATRIODXToast(
        "This notification has no linked post.",
        "info"
    );
    return;
}

try {
    // Fetch the exact post linked to this notification.
    const { data: post, error: postError } =
        await supabaseClient
            .from("posts")
            .select("*")
            .eq("id", postId)
            .maybeSingle();

    if (postError) throw postError;

    if (!post) {
        showPATRIODXToast(
            "This post is no longer available.",
            "info"
        );
        return;
    }

    // Fetch the post author's profile.
    const { data: authorProfile, error: profileError } =
        await supabaseClient
            .from("profiles")
            .select("display_name, username")
            .eq("id", post.user_id)
            .maybeSingle();

    if (profileError) throw profileError;

    const author =
        authorProfile?.display_name ||
        authorProfile?.username ||
        "PATRIODX User";

    // Reuse the existing Instagram-style post viewer.
   openProfilePostViewer({
    postId: post.id,
    imageUrl: post.image_url || "",
    videoUrl: post.video_url || "",
    author: author,
    caption: post.content || "",
    createdAt: post.created_at || null,
    sourceSection: "social"
});

    // For comment notifications, focus the comment input.
    if (type === "comment") {
        window.setTimeout(() => {
            document
                .getElementById("profilePostViewerCommentInput")
                ?.focus();
        }, 300);
    }

} catch (error) {
    console.error(
        "Could not open notification post:",
        error
    );

    showPATRIODXToast(
        "Could not open this post. Please try again.",
        "error"
    );
}

return;

}

/* -----------------------------------------------------
   MESSAGE
----------------------------------------------------- */

if (type === "message") {
    navigatePATRIODX("messaging");
    return;
}

/* -----------------------------------------------------
   FOLLOW — OPEN THE FOLLOWER'S PUBLIC PROFILE
----------------------------------------------------- */

if (type === "follow") {
mobileProfileReturnSection = "notifications";
    const followerId =
        notification.related_id;

    navigatePATRIODX("profile");

    if (
        followerId &&
        typeof loadPublicProfile === "function"
    ) {

        await loadPublicProfile(followerId);

        const profileCard =
            document.getElementById(
                "publicProfileCard"
            );

        if (profileCard) {
            profileCard.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        }

    }

    return;
}

/* -----------------------------------------------------
   SALE
----------------------------------------------------- */

if (type === "sale") {
    navigatePATRIODX("sales");
    return;
}

/* -----------------------------------------------------
   SYSTEM
----------------------------------------------------- */

if (type === "system") {
    navigatePATRIODX("home");
}


}



/* ---------------------------------------------------------
   MARK ONE AS READ
--------------------------------------------------------- */

async function markNotificationRead(
    notificationId,
    reload = true
) {

    if (!currentUser) {
        return;
    }


    const { error } =
        await supabaseClient
            .from("notifications")
            .update({
                is_read: true
            })
            .eq(
                "id",
                notificationId
            )
            .eq(
                "user_id",
                currentUser.id);


    if (error) {

        console.error(
            "Could not mark notification as read:",
            error
        );

        return;
    }


    const notification =
        notificationsCache.find(
            item =>
                item.id === notificationId
        );


    if (notification) {
        notification.is_read = true;
    }


    if (reload) {
        renderNotifications();
    }
}


/* ---------------------------------------------------------
   MARK ALL AS READ
--------------------------------------------------------- */

function setupNotificationActions() {

    const markAllButton =
        document.getElementById(
            "markAllNotificationsButton"
        );

    if (!markAllButton) {
        return;
    }

    if (
        markAllButton.dataset.ready === "true"
    ) {
        return;
    }

    markAllButton.dataset.ready = "true";

    markAllButton.addEventListener(
        "click",
        async function () {

            if (!currentUser) {
                return;
            }

            const unreadNotifications =
                notificationsCache.filter(
                    notification =>
                        notification.is_read !== true
                );

            if (!unreadNotifications.length) {

                renderNotifications();

                return;
            }

            markAllButton.disabled = true;

            markAllButton.innerHTML =
                '<i data-lucide="loader-circle"></i> Marking...';

            if (typeof lucide !== "undefined") {
                lucide.createIcons();
            }

            const { error } =
                await supabaseClient
                    .from("notifications")
                    .update({
                        is_read: true
                    })
                    .eq(
                        "user_id",
                        currentUser.id
                    )
                    .eq(
                        "is_read",
                        false
                    );

           if (error) {

    console.error(
        "Could not mark all notifications as read:",
        error
    );

    showPATRIODXToast(
        "Could not mark notifications as read. " +
        error.message,
        "error"
    );

    markAllButton.disabled = false;

    markAllButton.innerHTML =
        '<i data-lucide="check-check"></i> Mark all as read';

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    return;
}
            notificationsCache =
                notificationsCache.map(
                    notification => ({
                        ...notification,
                        is_read: true
                    })
                );

            notificationFilter = "all";

            document
                .querySelectorAll(".notification-filter")
                .forEach(button => {
                    button.classList.remove("active");
                });

            const allButton =
                document.querySelector(
                    '[data-notification-filter="all"]'
                );

            if (allButton) {
                allButton.classList.add("active");
            }

            renderNotifications();

            markAllButton.disabled = false;

            markAllButton.innerHTML =
                '<i data-lucide="check-check"></i> Mark all as read';

            if (typeof lucide !== "undefined") {
                lucide.createIcons();
            }

        }
    );
}
/* ---------------------------------------------------------
   NOTIFICATION FILTERS
--------------------------------------------------------- */
function setNotificationFilter(filter, button) {

    notificationFilter = filter;

    document
        .querySelectorAll(".notification-filter")
        .forEach(item => {
            item.classList.remove("active");
        });

    button.classList.add("active");

    renderNotifications();
}
function setupNotificationFilters() {

    const filters =
        document.querySelectorAll(
            ".notification-filter"
        );


    filters.forEach(button => {

        if (
            button.dataset.ready === "true"
        ) {
            return;
        }


        button.dataset.ready = "true";


        button.addEventListener(
            "click",
            function() {

                filters.forEach(
                    item =>
                        item.classList.remove(
                            "active"
                        )
                );


                this.classList.add("active");


                notificationFilter =
                    this.dataset.notificationFilter ||
                    "all";


                renderNotifications();

            }
        );

    });
}


/* ---------------------------------------------------------
   INITIALIZE NOTIFICATIONS
--------------------------------------------------------- */

let patriodxNotificationsChannel = null;
let patriodxNotificationsUserId = null;

function setupPATRIODXNotificationsRealtime() {
    if (!currentUser || !supabaseClient) return;

    const userId = String(currentUser.id);

    if (
        patriodxNotificationsChannel &&
        patriodxNotificationsUserId === userId
    ) {
        return;
    }

    if (patriodxNotificationsChannel) {
        supabaseClient
            .removeChannel(patriodxNotificationsChannel)
            .catch(error => {
                console.error("Notification channel cleanup error:", error);
            });

        patriodxNotificationsChannel = null;
    }

    patriodxNotificationsUserId = userId;

    patriodxNotificationsChannel = supabaseClient
        .channel("patriodx-notifications-" + userId)
        .on(
            "postgres_changes",
            {
                event: "*",
                schema: "public",
                table: "notifications",
                filter: "user_id=eq." + userId
            },
            function () {
                loadNotifications();
            }
        )
        .subscribe(status => {
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                console.error(
                    "PATRIODX notification realtime subscription:",
                    status
                );
            }
        });
}
function setupNotifications() {

    setupNotificationActions();

    setupNotificationFilters();

    loadNotifications();

    setupPATRIODXNotificationsRealtime();
}


if (currentUser) {
    setupNotifications();
}


/* ---------------------------------------------------------
   REALTIME NOTIFICATIONS
--------------------------------------------------------- */

if (currentUser) {

    supabaseClient
        .channel(
            "patriodx-notifications-" +
            currentUser.id
        )
        .on(
            "postgres_changes",
            {
                event: "INSERT",
                schema: "public",
                table: "notifications",
                filter:
                    "user_id=eq." +
                    currentUser.id
            },
            function() {

                loadNotifications();

            }
        )
        .subscribe();
}
/* ---------------------------------------------------------
   GLOBAL FUNCTION
--------------------------------------------------------- */

window.markNotificationRead =
    markNotificationRead;
/* =========================================================
   PATRIODX PROFILE / IDENTITY SYSTEM
========================================================= */

const profileForm =
    document.getElementById("profileForm");

const editProfileButton =
    document.getElementById("editProfileButton");

const cancelProfileButton =
    document.getElementById("cancelProfileButton");

const profileEditor =
    document.getElementById("profileEditor");

const profileUsernameInput =
    document.getElementById("profileUsernameInput");

const profileDisplayNameInput =
    document.getElementById("profileDisplayNameInput");

const profileBioInput =
    document.getElementById("profileBioInput");
const profileWebsiteInput =
    document.getElementById("profileWebsiteInput");

const profileWebsite =
    document.getElementById("profileWebsite");

const publicProfileWebsite =
    document.getElementById("publicProfileWebsite");
const profileAvatarInput =
    document.getElementById("profileAvatarInput");

const profileDisplayName =
    document.getElementById("profileDisplayName");
const profileBadge =
    document.getElementById("profileBadge");
const profileUsername =
    document.getElementById("profileUsername");

const profileBio =
    document.getElementById("profileBio");

const profileAvatar =
    document.getElementById("profileAvatar");

const profilePosts =
    document.getElementById("profilePosts");

const profilePostCount =
    document.getElementById("profilePostCount");
function normalizePATRIODXLink(value) {
    const raw = String(value || "").trim();

    if (!raw) return "";

    try {
        const url = new URL(
            /^https?:\/\//i.test(raw)
                ? raw
                : `https://${raw}`
        );

        if (!["http:", "https:"].includes(url.protocol)) {
            return null;
        }

        return url.href;
    } catch {
        return null;
    }
}

function renderPATRIODXWebsite(element, value) {
    if (!element) return;

    const url = normalizePATRIODXLink(value);

    if (!url) {
        element.hidden = true;
        element.removeAttribute("href");
        element.textContent = "";
        return;
    }

    element.href = url;
    element.textContent = url.replace(/^https?:\/\//i, "");
    element.target = "_blank";
    element.rel = "noopener noreferrer";
    element.hidden = false;
}
function renderPATRIODXPostLink(value) {
    const url = normalizePATRIODXLink(value);

    if (!url) return "";

    return `
        <div class="social-post-link">
            <i data-lucide="link"></i>
            <a
                href="${escapeHTML(url)}"
                target="_blank"
                rel="noopener noreferrer"
                onclick="event.stopPropagation()"
            >${escapeHTML(url)}</a>
        </div>
    `;
}
/* =========================================================
   LOAD PROFILE
========================================================= */

async function loadMyProfile() {

    if (!currentUser) return;


    const { data: profile, error } =
        await supabaseClient
            .from("profiles")
            .select("*")
            .eq(
                "id",
                currentUser.id
            )
            .maybeSingle();


    if (error) {

        console.error(
            "Profile loading error:",
            error
        );

        return;
    }


    currentProfile =
        profile;


    /*
       If profile doesn't exist,
       automatically create a basic one.
    */

    if (!profile) {

        const defaultName =
            currentUser.user_metadata?.full_name ||
            currentUser.email?.split("@")[0] ||
            "PATRIODX User";


        const { data: newProfile, error: createError } =
            await supabaseClient
                .from("profiles")
                .insert({

    id:
        currentUser.id,

    display_name:
        defaultName,

    username:
        currentUser.user_metadata?.username || null

})
                .select()
                .single();


        if (createError) {

            console.error(
                "Could not create profile:",
                createError
            );

            return;
        }


           currentProfile =
            newProfile;
    }

    await processPendingSignupProfile();

    renderMyProfile();
    await loadMyFollowCounts();
    await loadMyProfilePosts();
}
// Make the profile loader available immediately.
window.loadMyProfile = loadMyProfile;
/* =========================================================
   PATRIODX FULL-PAGE PROFILE EDITOR
========================================================= */

if (editProfileButton) {
    editProfileButton.addEventListener(
        "click",
        openProfileEditor
    );
}

if (cancelProfileButton) {
    cancelProfileButton.addEventListener(
        "click",
        closeProfileEditor
    );
}

const profileEditorBack =
    document.getElementById("profileEditorBack");

if (profileEditorBack) {
    profileEditorBack.addEventListener(
        "click",
        closeProfileEditor
    );
}

/* Photo selection buttons */

const chooseProfileAvatar =
    document.getElementById("chooseProfileAvatar");

const chooseProfileBanner =
    document.getElementById("chooseProfileBanner");

if (chooseProfileAvatar && profileAvatarInput) {
    chooseProfileAvatar.addEventListener("click", () => {
        profileAvatarInput.click();
    });
}

if (chooseProfileBanner && profileBannerInput) {
    chooseProfileBanner.addEventListener("click", () => {
        profileBannerInput.click();
    });
}
/* =========================================================
   USERNAME VALIDATION
========================================================= */

function renderMyProfile() {

    if (!currentProfile) return;
setPATRIODXProfileBanner(
    document.getElementById("profileCover"),
    currentProfile.banner_url
);

    const displayName =
        currentProfile.display_name ||
        "PATRIODX User";


    const username =
        currentProfile.username ||
        "username";
        // MOBILE HEADER: SIGNED-IN USER PROFILE AVATAR
const mobileHeaderProfileButton =
    document.getElementById("mobileHeaderProfileButton");

if (mobileHeaderProfileButton) {
    const avatarInitial =
        (displayName.trim().charAt(0) || username.charAt(0) || "U")
            .toUpperCase();

    mobileHeaderProfileButton.innerHTML =
        currentProfile.avatar_url
            ? `<img
                src="${safe(currentProfile.avatar_url)}"
                alt="${safe(displayName)}"
            >`
            : `<span>${safe(avatarInitial)}</span>`;

    // Bind the profile navigation only once.
    if (!mobileHeaderProfileButton.dataset.profileNavigationBound) {
        mobileHeaderProfileButton.addEventListener("click", () => {
            navigatePATRIODX("profile");
        });

        mobileHeaderProfileButton.dataset.profileNavigationBound = "true";
    }
}
/* PATRIODX OWN PROFILE TOP BAR USERNAME */

const ownProfileTopUsername =
    document.getElementById("ownProfileTopUsername");

if (ownProfileTopUsername) {
    ownProfileTopUsername.textContent =
        username.length > 8
            ? username.substring(0, 8) + "..."
            : username;
}

    const bio =
        currentProfile.bio ||
        "Welcome to PATRIODX.";


    if (profileDisplayName) {

        profileDisplayName.textContent =
            displayName;
    }


    /* =====================================================
       PATRIODX VERIFICATION BADGE
    ===================================================== */

if (profileBadge) {

    profileBadge.innerHTML =
        getPATRIODXBadge(currentProfile);
}


if (profileUsername) {

    profileUsername.textContent =
        `@${username}`;
}


if (profileBio) {

    profileBio.textContent =
        bio;
}
renderPATRIODXWebsite(
    profileWebsite,
    currentProfile?.website_url
);

if (profileAvatar) {

    if (currentProfile.avatar_url) {

        profileAvatar.innerHTML = `

            <img
                src="${safe(currentProfile.avatar_url)}"
                alt="Profile picture"
            >

        `;

    } else {

        profileAvatar.innerHTML =
            '<i data-lucide="user"></i>';
    }
}

// =========================================================
// UPDATE STORIES AND CREATE-POST PROFILE AVATARS
// =========================================================

const socialStoryAvatar =
    document.getElementById("socialStoryAvatar");

const socialCreateAvatar =
    document.getElementById("socialCreateAvatar");

const socialCreateName =
    document.getElementById("socialCreateName");

const avatarUrl = currentProfile.avatar_url;

const avatarHTML = avatarUrl
    ? `<img src="${safe(avatarUrl)}" alt="${safe(displayName)}">`
    : '<i data-lucide="user"></i>';

if (socialStoryAvatar) {
    socialStoryAvatar.innerHTML = avatarHTML;
}

if (socialCreateAvatar) {
    socialCreateAvatar.innerHTML = avatarHTML;
}

if (socialCreateName) {
    socialCreateName.textContent = displayName;
}
/* =========================================================
   RENDER ALL PROFILE LUCIDE ICONS
   Run AFTER all profile HTML has been updated.
========================================================= */

if (typeof lucide !== "undefined") {

    lucide.createIcons();

}

} // closes renderMyProfile()
/* =========================================================
   CHECK USERNAME AVAILABILITY
========================================================= */
async function checkPATRIODXUsername(username) {

    const normalized =
        username
            .trim()
            .toLowerCase();


    const { data, error } =
        await supabaseClient
            .from("profiles")
            .select("id, username")
            .ilike(
                "username",
                normalized
            )
            .limit(1);


    if (error) {

        console.error(
            "Username check error:",
            error
        );

        throw error;
    }


    /*
       Username does not exist.
       Therefore it is available.
    */

    if (!data || data.length === 0) {
        return true;
    }


    /*
       Username belongs to the
       currently logged-in user.
       Therefore it is also allowed.
    */

    if (
        data[0].id === currentUser.id
    ) {
        return true;
    }


    /*
       Username belongs to somebody else.
    */

    return false;
}


/* =========================================================
   UPLOAD PROFILE PHOTO
========================================================= */

async function uploadProfileAvatar(file) {

    if (!file || !currentUser) {
        return null;
    }


    if (
        !file.type.startsWith("image/")
    ) {

        throw new Error(
            "Profile picture must be an image."
        );
    }


    if (
        file.size >
        5 * 1024 * 1024
    ) {

        throw new Error(
            "Profile picture must be smaller than 5 MB."
        );
    }


    const extension =
        file.name
            .split(".")
            .pop()
            .toLowerCase();


    const fileName =
        `avatar-${crypto.randomUUID()}.${extension}`;


    const filePath =
        `${currentUser.id}/profile/${fileName}`;


    const { error } =
        await supabaseClient
            .storage
            .from("patriodx-media")
            .upload(
                filePath,
                file,
                {
                    cacheControl: "3600",
                    upsert: false
                }
            );


    if (error) {

        console.error(
            "Profile avatar upload error:",
            error
        );

        throw error;
    }


    const { data } =
        supabaseClient
            .storage
            .from("patriodx-media")
            .getPublicUrl(
                filePath
            );


    return data.publicUrl;
}
/* =========================================================
   PROCESS PROFILE DETAILS SAVED DURING SIGNUP
========================================================= */
async function processPendingSignupProfile() {
    if (!currentUser?.id) return;

    const avatarStorageKey =
        `patriodxPendingSignupProfile:${currentUser.id}`;

    const onboardingStorageKey =
        `patriodxPendingOnboarding:${currentUser.id}`;

    const savedAvatarData =
        localStorage.getItem(avatarStorageKey);

    const savedOnboardingData =
        localStorage.getItem(onboardingStorageKey);

    if (!savedAvatarData && !savedOnboardingData) return;

    try {
        const pendingAvatar = savedAvatarData
            ? JSON.parse(savedAvatarData)
            : {};

        const onboarding = savedOnboardingData
            ? JSON.parse(savedOnboardingData)
            : {};

        const metadata = currentUser.user_metadata || {};
        const updates = {};

        // Save the display name.
        const displayName =
            String(onboarding.full_name || metadata.full_name || "")
                .trim();

        if (displayName) {
            updates.display_name = displayName;
        }

        // Save the username.
        const username =
            String(onboarding.username || metadata.username || "")
                .trim()
                .toLowerCase();

        if (username) {
            if (!/^[a-z0-9_.]{3,30}$/.test(username)) {
                throw new Error("The signup username is invalid.");
            }

            const { data: existingUsername, error: usernameError } =
                await supabaseClient
                    .from("profiles")
                    .select("id")
                    .eq("username", username)
                    .limit(1);

            if (usernameError) throw usernameError;

            const usernameTaken =
                existingUsername?.some(
                    profile => profile.id !== currentUser.id
                );

            if (usernameTaken) {
                throw new Error(
                    `@${username} is already taken. Please contact support to update your username.`
                );
            }

            updates.username = username;
        }

        // Save the bio.
        const bio =
            String(onboarding.bio || metadata.bio || "")
                .trim();

        if (bio) {
            updates.bio = bio;
        }

        // Upload the selected signup photo.
        const avatarData = pendingAvatar.avatar || "";

        if (avatarData) {
            const response = await fetch(avatarData);
            const blob = await response.blob();

            const extensionByType = {
                "image/jpeg": "jpg",
                "image/png": "png",
                "image/webp": "webp"
            };

            const extension = extensionByType[blob.type];

            if (!extension) {
                throw new Error(
                    "Unsupported signup photo format."
                );
            }

            const file = new File(
                [blob],
                `signup-avatar.${extension}`,
                { type: blob.type }
            );

            const avatarUrl = await uploadProfileAvatar(file);

            if (!avatarUrl) {
                throw new Error("Signup photo upload failed.");
            }

            updates.avatar_url = avatarUrl;
        }

        // Update the existing PATRIODX profile.
        if (Object.keys(updates).length > 0) {
            const { data, error } = await supabaseClient
                .from("profiles")
                .update(updates)
                .eq("id", currentUser.id)
                .select()
                .single();

            if (error) throw error;

            currentProfile = data;
        }

        // Remove temporary signup data only after successful saving.
        localStorage.removeItem(avatarStorageKey);
        localStorage.removeItem(onboardingStorageKey);

        console.log(
            "PATRIODX signup profile processed successfully."
        );

    } catch (error) {
        console.error(
            "PATRIODX signup profile processing failed:",
            error
        );
    }
}
async function uploadProfileBanner(file) {

    if (!file || !currentUser) {
        return null;
    }

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif"
    ];

    if (!allowedTypes.includes(file.type)) {
        throw new Error(
            "Banner must be JPG, PNG, WEBP or GIF."
        );
    }

    if (file.size > 5 * 1024 * 1024) {
        throw new Error(
            "Profile banner must be smaller than 5 MB."
        );
    }

    const extensions = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/gif": "gif"
    };

    const filePath =
        `${currentUser.id}/profile/banner-${crypto.randomUUID()}.${extensions[file.type]}`;

    const { error } =
        await supabaseClient
            .storage
            .from("patriodx-media")
            .upload(filePath, file, {
                cacheControl: "3600",
                upsert: false,
                contentType: file.type
            });

    if (error) {
        console.error(
            "Profile banner upload error:",
            error
        );

        throw error;
    }

    const { data } =
        supabaseClient
            .storage
            .from("patriodx-media")
            .getPublicUrl(filePath);

    return data.publicUrl;
}


function setPATRIODXProfileBanner(element, bannerUrl) {

    if (!element) return;

    const url =
        typeof bannerUrl === "string"
            ? bannerUrl.trim()
            : "";

    element.style.backgroundImage = url
        ? `url("${url.replace(/["\\\r\n]/g, "")}")`
        : "";

    element.classList.toggle(
        "has-banner-image",
        Boolean(url)
    );
}

function validatePATRIODXUsername(username) {
    if (!username) {
        return false;
    }

    if (username.length < 3 || username.length > 30) {
        return false;
    }

    return /^[a-z0-9_.]+$/.test(username);
}

window.validatePATRIODXUsername =
    validatePATRIODXUsername;
/* =========================================================
   SAVE PROFILE
========================================================= */

window.savePATRIODXProfile = async function(event) {

    event.preventDefault();

    const form = event.target;

    if (!form || form.id !== "profileForm") {
        return;
    }

    if (!currentUser) {

        showPATRIODXToast(
            "Please log in first.",
            "warning"
        );

        return;
    }

    const usernameInput =
        document.getElementById("profileUsernameInput");

    const displayNameInput =
        document.getElementById("profileDisplayNameInput");

    const bioInput =
        document.getElementById("profileBioInput");

    const avatarInput =
        document.getElementById("profileAvatarInput");
/* =========================================
   PROFILE BANNER
========================================= */
let bannerUrl =
    currentProfile?.banner_url || null;

const bannerInput =
    document.getElementById("profileBannerInput");

const bannerFile =
    bannerInput?.files?.[0] || null;

    const saveButton =
        document.getElementById("saveProfileButton");

    const username =
        usernameInput.value.trim().toLowerCase();

    const displayName =
        displayNameInput.value.trim();

    const bio =
        bioInput.value.trim();

const websiteUrl = normalizePATRIODXLink(
    profileWebsiteInput?.value
);

if (websiteUrl === null) {
    showPATRIODXToast(
        "Please enter a valid website link.",
        "warning"
    );
    return;
}
    if (
        username.length < 3 ||
        username.length > 30 ||
        !/^[a-z0-9_.]+$/.test(username)
    ) {

        showPATRIODXToast(
            "Username must be 3–30 characters and can only contain letters, numbers, underscores, and periods.",
            "warning"
        );

        return;
    }


    if (!displayName) {

        showPATRIODXToast(
            "Please enter a display name.",
            "warning"
        );

        return;
    }


    try {

        if (saveButton) {
            saveButton.disabled = true;
            saveButton.textContent = "Saving...";
        }
if (bannerFile) {

    bannerUrl =
        await uploadProfileBanner(bannerFile);

    if (!bannerUrl) {
        throw new Error(
            "Profile banner upload failed."
        );
    }
}
        /* =========================================
           CHECK USERNAME
        ========================================= */

        const currentUsername =
            (currentProfile?.username || "")
                .trim()
                .toLowerCase();

     if (username !== currentUsername) {

    const usernameUpdatedAt =
        currentProfile?.username_updated_at;

    if (usernameUpdatedAt) {
        const nextUsernameChange =
            new Date(usernameUpdatedAt).getTime() +
            (366 * 24 * 60 * 60 * 1000);

        if (Date.now() < nextUsernameChange) {
            const availableDate =
                new Date(nextUsernameChange)
                    .toLocaleDateString();

            throw new Error(
                `You can change your username again on ${availableDate}.`
            );
        }
    }

    const available =
        await checkPATRIODXUsername(username);

    if (!available) {
        throw new Error(
            `@${username} is already taken. Please choose another username.`
        );
    }
}
        /* =========================================
           PROFILE PICTURE
        ========================================= */

        let avatarUrl =
            currentProfile?.avatar_url || null;

        const avatarFile =
            avatarInput?.files?.[0] || null;

        if (avatarFile) {

            avatarUrl =
                await uploadProfileAvatar(avatarFile);

            if (!avatarUrl) {
                throw new Error(
                    "Profile picture upload failed."
                );
            }
        }

        /* =========================================
           SAVE PROFILE
        ========================================= */

        const { data, error } =
            await supabaseClient
                .from("profiles")
               .update({
    username: username,
    display_name: displayName,
    bio: bio,
    website_url: websiteUrl || null,
    avatar_url: avatarUrl,
    banner_url: bannerUrl
})
                .eq("id", currentUser.id)
                .select("*")
                .single();

        if (error) {
            throw error;
        }

        /* =========================================
           UPDATE PROFILE IMMEDIATELY
        ========================================= */

        currentProfile = data;

renderMyProfile();

if (avatarInput) {
    avatarInput.value = "";
}
if (bannerInput) {
    bannerInput.value = "";
}

setPATRIODXProfileBanner(
    document.getElementById("profileCover"),
    currentProfile.banner_url
);
closeProfileEditor();

showPATRIODXToast(
    "Your PATRIODX profile has been updated!",
    "success"
);

await loadMyProfilePosts();

} catch (error) {

    console.error(
        "PATRIODX PROFILE SAVE ERROR:",
        error
    );

    showPATRIODXToast(
        "Could not save your profile. " +
        error.message,
        "error"
    );

} finally {

    if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = "Save Changes";
    }

}
};


/* =========================================================
   PROFILE FORM SUBMIT
========================================================= */

document.addEventListener("DOMContentLoaded", function () {

    const profileForm =
        document.getElementById("profileForm");

    if (profileForm) {

        profileForm.addEventListener(
            "submit",
            function (event) {
                window.savePATRIODXProfile(event);
            }
        );

    }

});
/* =========================================================
   LOAD MY POSTS
========================================================= */

async function loadMyProfilePosts() {

    if (
        !currentUser ||
        !profilePosts
    ) {
        return;
    }


    profilePosts.innerHTML = `
        <div class="social-empty-state">

           <div><i data-lucide="clock-3"></i></div>

            <h3>
                Loading your posts...
            </h3>

        </div>
    `;


    const { data: posts, error } =
        await supabaseClient
            .from("posts")
            .select("*")
            .eq(
                "user_id",
                currentUser.id
            )
            .order("is_pinned", { ascending: false, nullsFirst: false })
            .order(
                "created_at",
                {
                    ascending: false
                }
            );


    if (error) {

        console.error(
            "Profile posts error:",
            error
        );

        profilePosts.innerHTML = `
            <div class="social-empty-state">

              <div><i data-lucide="triangle-alert"></i></div>
                <h3>
                    Could not load your posts
                </h3>

                <p>
                    ${safe(error.message)}
                </p>

            </div>
        `;

        return;
    }


    if (!posts || posts.length === 0) {

        profilePosts.innerHTML = `
            <div class="social-empty-state">

               <div><i data-lucide="file-pen-line"></i></div>

                <h3>
                    No posts yet
                </h3>

                <p>
                    Your posts will appear here.
                </p>

            </div>
        `;


        if (profilePostCount) {

            profilePostCount.textContent =
                "0";
        }

        return;
    }


    if (profilePostCount) {

        profilePostCount.textContent =
            posts.length;
    }
/* LOAD POST COUNTS IN ONE BATCH */

let profileCountsMap = new Map();

try {
    profileCountsMap = await getSocialCountsBatch(
        posts.map(post => post.id)
    );
} catch (error) {
    console.error(
        "Could not load own profile post counts:",
        error
    );
}

/* LOAD LIKED POST IDS IN ONE BATCH */

let likedPostIds = new Set();

try {
    likedPostIds = await getLikedSocialPostIds(
        posts.map(post => post.id)
    );
} catch (error) {
    console.error(
        "Could not load own profile liked posts:",
        error
    );
}

/* MERGE COUNTS AND LIKE STATUS */

const postsWithCounts = posts.map(post => {
    const counts = profileCountsMap.get(String(post.id));

    return {
        ...post,
        likes: counts?.likes ?? 0,
        comments: counts?.comments ?? 0,
        liked: likedPostIds.has(String(post.id))
    };
});
    window.myProfilePosts = postsWithCounts;

    profilePosts.innerHTML =
        postsWithCounts
            .map(post => {

                const image =
                    post.image_url
                        ? `
                            <img
                                src="${safe(post.image_url)}"
                                class="social-post-image"
                                alt="Post image"
                                loading="lazy"
                            >
                        `
                        : "";


               const video = post.video_url
    ? `
        <div class="social-media-wrapper">
            <video
                src="${safe(post.video_url)}"
                class="social-post-video"
                controls
                muted
                playsinline
                loop
                preload="metadata"
            ></video>
        </div>
    `
    : "";

                return `
<article
    class="social-post-card"
    data-post-view-id="${post.id}"
    data-profile-post-media="${post.image_url || post.video_url ? "true" : "false"}"
>
                        <div
                            class="social-post-header"
                        >

                            <div
                                class="social-post-avatar"
                            >
                                ${
                                    currentProfile?.avatar_url
                                        ? `
                                            <img
                                                src="${safe(currentProfile.avatar_url)}"
                                                alt="Profile"
                                                style="
                                                    width:100%;
                                                    height:100%;
                                                    object-fit:cover;
                                                    border-radius:50%;
                                                "
                                            >
                                        `
                                       : '<i data-lucide="user"></i>'
                                }
                            </div>


                            <div>

                           <div class="social-post-author">
    ${safe(
        currentProfile?.display_name ||
        currentProfile?.username ||
        "PATRIODX User"
    )}


${
    typeof getPATRIODXBadge === "function"
        ? getPATRIODXBadge(currentProfile)
        : ""
}


</div>

<div class="social-post-username">
    ${safe(
        currentProfile?.username
            ? "@" + currentProfile.username.replace(/^@/, "")
            : ""
    )}
</div>



                                <div
                                    class="social-post-date"
                                >
                                    ${formatDate(
                                        post.created_at
                                    )}
                                </div>
${post.is_pinned ? `
    <span class="patriodx-pinned-label">
        <i data-lucide="pin"></i>
        Pinned
    </span>
` : ""}
                                                       </div>

                            <!-- OWN PROFILE POST MENU -->
                            <div class="social-post-menu-actions">
                                <button
                                    type="button"
                                    class="social-post-icon-button social-post-menu-toggle"
                                    onclick="toggleSocialPostMenu('${safe(post.id)}', event)"
                                    title="Post options"
                                    aria-label="Post options"
                                    aria-expanded="false"
                                    aria-controls="social-post-menu-${safe(post.id)}"
                                >
                                    <i data-lucide="more-horizontal"></i>
                                </button>

                                <div
                                    class="social-post-dropdown"
                                    id="social-post-menu-${safe(post.id)}"
                                    hidden
                                >
                                    <button
                                        type="button"
                                        class="social-post-menu-item"
                                        onclick="saveSocialPost('${safe(post.id)}')"
                                    >
                                        <i data-lucide="bookmark"></i>
                                        <span>Save post</span>
                                    </button>

                                    <button
                                        type="button"
                                        class="social-post-menu-item"
                                        onclick="toggleSocialPostSetting('${safe(post.id)}', 'hide_like_count', ${!post.hide_like_count})"
                                    >
                                        <i data-lucide="heart"></i>
                                        <span>${post.hide_like_count ? "Show like count" : "Hide like count"}</span>
                                    </button>

                                    <button
                                        type="button"
                                        class="social-post-menu-item"
                                        onclick="toggleSocialPostSetting('${safe(post.id)}', 'hide_share_count', ${!post.hide_share_count})"
                                    >
                                        <i data-lucide="share-2"></i>
                                        <span>${post.hide_share_count ? "Show share count" : "Hide share count"}</span>
                                    </button>

                                    <button
                                        type="button"
                                        class="social-post-menu-item"
                                        onclick="toggleSocialPostSetting('${safe(post.id)}', 'comments_enabled', ${post.comments_enabled === false})"
                                    >
                                        <i data-lucide="message-circle"></i>
                                        <span>${post.comments_enabled === false ? "Turn on commenting" : "Turn off commenting"}</span>
                                    </button>

                                    <button
                                        type="button"
                                        class="social-post-menu-item"
                                        onclick="editSocialPost('${safe(post.id)}')"
                                        ${Date.now() - new Date(post.created_at).getTime() > 15 * 60 * 1000 ? "disabled" : ""}
                                    >
                                        <i data-lucide="pencil"></i>
                                        <span>Edit post</span>
                                    </button>

                                    <button
                                        type="button"
                                        class="social-post-menu-item"
                                        onclick="toggleSocialPostSetting('${safe(post.id)}', 'is_pinned', ${!post.is_pinned})"
                                    >
                                        <i data-lucide="pin"></i>
                                        <span>${post.is_pinned ? "Unpin from profile" : "Pin to profile"}</span>
                                    </button>

                                    <button
                                        type="button"
                                        class="social-post-menu-item social-post-delete-item"
                                        onclick="deleteSocialPost('${safe(post.id)}')"
                                    >
                                        <i data-lucide="trash-2"></i>
                                        <span>Delete post</span>
                                    </button>
                                </div>
                            </div>

                        </div>


                        ${
                            post.content
                                ? `
                                  <div class="social-post-content">
    ${renderClickableMentions(post.content)}
</div>
                                `
                                : ""
                        }
${renderPATRIODXPostLink(post.link_url)}
${image}

${video}
<!-- POST ACTIONS -->
<div class="social-post-actions-bar">

    <button
        type="button"
        class="social-action-button social-like-button profile-own-like-button ${post.liked ? "liked" : ""}"
        data-post-id="${safe(post.id)}"
        aria-label="${post.liked ? "Unlike post" : "Like post"}"
    >
        <i data-lucide="heart"></i>
        <span class="social-action-count" data-action-count="likes">${formatPATRIODXCount(Number(post.likes) || 0)}</span>
        <span class="social-action-label">${post.liked ? "Liked" : "Like"}</span>
    </button>

    <button
        type="button"
        class="social-action-button social-repost-button"
        data-post-repost-button
        data-post-id="${safe(post.id)}"
        aria-label="Repost"
        aria-pressed="false"
        title="Repost"
    >
        <i data-lucide="repeat-2"></i>
        <span>Repost</span>
    </button>

    <button
        type="button"
        class="social-action-button profile-own-comment-button"
        data-post-id="${safe(post.id)}"
    >
        <i data-lucide="message-circle"></i>
        <span class="social-action-count" data-action-count="comments">${formatPATRIODXCount(Number(post.comments) || 0)}</span>
        <span class="social-action-label">Comment</span>
    </button>

    <button
        type="button"
        class="social-action-button"
        onclick="shareSocialPost('${safe(post.id)}')"
    >
        <i data-lucide="share-2"></i>
        <span>Share</span>
    </button>

</div>
</article>

                `;

                  })
            .join("");
// Autoplay profile videos when visible, and pause them when off-screen.
if ("IntersectionObserver" in window) {
    const profileVideoObserver = new IntersectionObserver(
        entries => {
            entries.forEach(entry => {
                const video = entry.target;

                if (entry.isIntersecting) {
                    video.play().catch(() => {
                        // Keep the native controls available if autoplay is blocked.
                    });
                } else {
                    video.pause();
                }
            });
        },
        {
            threshold: 0.6
        }
    );

    profilePosts
        .querySelectorAll(".social-post-video")
        .forEach(video => {
            video.muted = true;
            video.playsInline = true;
            profileVideoObserver.observe(video);
        });
}
// Load repost counts and current user's repost state.
void refreshPostRepostButtons(
    postsWithCounts.map(post => post.id)
);
    // Make your profile posts clickable
    profilePosts
        .querySelectorAll(".social-post-card")
        .forEach((card, index) => {

            const post = posts[index];

            if (!post) return;

            card.style.cursor = "pointer";
            card.setAttribute("role", "button");
            card.setAttribute("tabindex", "0");
            card.setAttribute("aria-label", "Open post");

            function openThisPost() {
               openProfilePostViewer({
    postId: post.id,
    imageUrl: post.image_url || "",
    videoUrl: post.video_url || "",
    author:
        currentProfile?.display_name ||
        "PATRIODX User",
    caption: post.content || "",
    createdAt: post.created_at || null,
    sourceSection: "profile",
});
            }

setupPATRIODXProfileImageDoubleTap(card, post.id, openThisPost);

card.addEventListener("click", function (event) {
    if (event.target.closest("video, button, a, img.social-post-image")) {
        return;
    }

    openThisPost();
});
            card.addEventListener("keydown", function (event) {

                if (
                    event.target === card &&
                    (event.key === "Enter" || event.key === " ")
                ) {
                    event.preventDefault();
                    openThisPost();
                }
            });
        });
}

/* =========================================================
   INITIALIZE PROFILE
========================================================= */

async function initializePATRIODXProfile() {

    if (!currentUser) return;

    await loadMyProfile();
}

/* =========================================================
   MAKE PROFILE FUNCTIONS AVAILABLE
========================================================= */

window.loadMyProfile =
    loadMyProfile;

window.initializePATRIODXProfile =
    initializePATRIODXProfile;

// ==========================================
// PATRIODX FULL-PAGE PROFILE EDITOR
// ==========================================

function openProfileEditor() {

    if (!currentProfile) {
        showPATRIODXToast(
            "Your profile is still loading. Please try again.",
            "warning"
        );
        return;
    }

    const editor =
        document.getElementById("profileEditor");

    if (!editor) return;

    // Move the editor outside the profile section.
    // This allows it to cover the entire application.
    if (editor.parentElement !== document.body) {
        document.body.appendChild(editor);
    }

    profileUsernameInput.value =
        currentProfile.username || "";
// PATRIODX — USERNAME CHANGE COOLDOWN DISPLAY
const usernameCooldownMessage =
    document.getElementById("usernameCooldownMessage");

if (usernameCooldownMessage) {
    const updatedAt = currentProfile.username_updated_at;

    if (updatedAt) {
        const nextChangeDate = new Date(
            new Date(updatedAt).getTime() +
            366 * 24 * 60 * 60 * 1000
        );

        const remaining =
            nextChangeDate.getTime() - Date.now();

        if (remaining > 0) {
            usernameCooldownMessage.textContent =
                `Your username is locked until ${nextChangeDate.toLocaleDateString()}. You can change it again after 366 days.`;

            usernameCooldownMessage.hidden = false;
            profileUsernameInput.disabled = true;
        } else {
            usernameCooldownMessage.textContent =
                "You can change your username.";
            usernameCooldownMessage.hidden = false;
            profileUsernameInput.disabled = false;
        }
    } else {
        usernameCooldownMessage.textContent =
            "You can change your username. After changing it, you'll need to wait 366 days before changing it again.";

        usernameCooldownMessage.hidden = false;
        profileUsernameInput.disabled = false;
    }
}
    profileDisplayNameInput.value =
        currentProfile.display_name || "";

    profileBioInput.value =
        currentProfile.bio || "";
if (profileWebsiteInput) {
    profileWebsiteInput.value =
        currentProfile.website_url || "";
}
    if (profileAvatarInput) {
        profileAvatarInput.value = "";
    }

    if (profileBannerInput) {
        profileBannerInput.value = "";
    }

    // Restore existing profile photos in the editor.
    const avatarPreview =
        document.getElementById("profileAvatarPreview");

    const bannerPreview =
        document.getElementById("profileBannerPreview");

    if (avatarPreview) {
        avatarPreview.src =
            currentProfile.avatar_url || "";

        avatarPreview.style.display =
            currentProfile.avatar_url ? "block" : "none";
    }

    if (bannerPreview) {
        bannerPreview.src =
            currentProfile.banner_url || "";

        bannerPreview.style.display =
            currentProfile.banner_url ? "block" : "none";
    }

    editor.style.display = "flex";

    document.body.classList.add(
        "patriodx-profile-editor-open"
    );

    document.body.style.overflow = "hidden";

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}

function closeProfileEditor() {

    const editor =
        document.getElementById("profileEditor");

    if (editor) {
        editor.style.display = "none";
    }

    document.body.classList.remove(
        "patriodx-profile-editor-open"
    );

    document.body.style.overflow = "";

    if (profileAvatarInput) {
        profileAvatarInput.value = "";
    }

    if (profileBannerInput) {
        profileBannerInput.value = "";
    }
}
window.openProfileEditor = openProfileEditor;
window.closeProfileEditor = closeProfileEditor;
// ==========================================
// PATRIODX PUBLIC PROFILES + FOLLOW SYSTEM
// ==========================================

let viewedProfileUserId = null;


// ------------------------------------------
// PROFILE FOLLOW COUNTS
// ------------------------------------------

async function getProfileFollowCounts(userId) {

    const { count: followers } = await supabaseClient
        .from("profile_follows")
        .select("*", {
            count: "exact",
            head: true
        })
        .eq("following_id", userId);

    const { count: following } = await supabaseClient
        .from("profile_follows")
        .select("*", {
            count: "exact",
            head: true
        })
        .eq("follower_id", userId);

    return {
        followers: followers || 0,
        following: following || 0
    };
}
// ------------------------------------------
// PATRIODX FULL-SCREEN PUBLIC PROFILE CONNECTIONS
// ------------------------------------------

let patriodxFollowDirectoryRequestId = 0;
let patriodxFollowDirectoryUserId = null;
let patriodxFollowDirectoryType = "followers";
let patriodxFollowDirectoryScrollPosition = 0;
let patriodxFollowDirectoryOpener = null;
let patriodxFollowDirectoryIsOwnProfile = false;
let patriodxFollowDirectoryTouchStart = null;
// Preserve the directory when opening another user's profile.
window.patriodxFollowDirectoryReturnState = null;
function openPATRIODXFollowDirectory(type, isOwnProfile = false) {
    if (!currentUser) return;

    const targetUserId = isOwnProfile
        ? currentUser.id
        : viewedProfileUserId;

    if (!targetUserId) return;

    patriodxFollowDirectoryIsOwnProfile = isOwnProfile;
    patriodxFollowDirectoryUserId = targetUserId;
    const directory = document.getElementById(
        "patriodxFollowDirectory"
    );

    if (!directory) return;

    patriodxFollowDirectoryScrollPosition = window.scrollY;

 patriodxFollowDirectoryType =
        ["mutual", "followers", "following"].includes(type)
            ? type
            : "followers";
patriodxFollowDirectoryOpener = document.activeElement;

directory.inert = false;
    directory.hidden = false;
    directory.setAttribute("aria-hidden", "false");

    document.body.classList.add(
        "patriodx-follow-directory-open"
    );

    document.body.style.overflow = "hidden";

    updatePATRIODXFollowDirectoryTabs();

     return loadPATRIODXFollowDirectory();
}
function closePATRIODXFollowDirectory() {
    const directory = document.getElementById(
        "patriodxFollowDirectory"
    );

    if (!directory || directory.hidden) return;

    ++patriodxFollowDirectoryRequestId;

    // Restore focus before hiding the directory.
    const opener = patriodxFollowDirectoryOpener;

    if (opener && document.contains(opener)) {
        opener.focus({ preventScroll: true });
    }

    directory.inert = true;
    directory.setAttribute("aria-hidden", "true");
    directory.hidden = true;

    document.body.classList.remove(
        "patriodx-follow-directory-open"
    );

    document.body.style.overflow = "";

    window.scrollTo(
        0,
        patriodxFollowDirectoryScrollPosition
    );

    patriodxFollowDirectoryOpener = null;
}
function updatePATRIODXFollowDirectoryTabs() {
    const directory = document.getElementById(
        "patriodxFollowDirectory"
    );

    directory?.classList.toggle(
        "is-own-profile",
        patriodxFollowDirectoryIsOwnProfile
    );

    document.querySelectorAll(
        "[data-follow-directory-tab]"
    ).forEach(tab => {

        const isMutual =
            tab.dataset.followDirectoryTab === "mutual";

        tab.style.display =
            patriodxFollowDirectoryIsOwnProfile && isMutual
                ? "none"
                : "";

        const active =
            tab.dataset.followDirectoryTab ===
            patriodxFollowDirectoryType;

        tab.classList.toggle("is-active", active);

        tab.setAttribute(
            "aria-selected",
            active ? "true" : "false"
        );
    });
}

async function loadPATRIODXFollowDirectory() {
    const requestId = ++patriodxFollowDirectoryRequestId;

    const list = document.getElementById(
        "patriodxFollowDirectoryList"
    );

    const targetId = patriodxFollowDirectoryUserId;
    const type = patriodxFollowDirectoryType;

    if (!list || !targetId || !currentUser) return;

    list.innerHTML = `
        <div class="patriodx-follow-directory-state">
            <span class="patriodx-follow-directory-spinner"></span>
            <p>Loading...</p>
        </div>
    `;

    try {
        let userIds = [];

        if (type === "mutual") {
            const [
                targetFollowingResult,
                myFollowingResult
            ] = await Promise.all([
                supabaseClient
                    .from("profile_follows")
                    .select("following_id")
                    .eq("follower_id", targetId),

                supabaseClient
                    .from("profile_follows")
                    .select("following_id")
                    .eq("follower_id", currentUser.id)
            ]);

            if (targetFollowingResult.error) {
                throw targetFollowingResult.error;
            }

            if (myFollowingResult.error) {
                throw myFollowingResult.error;
            }

            const myFollowing = new Set(
                (myFollowingResult.data || []).map(
                    row => String(row.following_id)
                )
            );

            userIds = (
                targetFollowingResult.data || []
            )
                .map(row => row.following_id)
                .filter(id => myFollowing.has(String(id)));

        } else {
            const isFollowers = type === "followers";

            const column = isFollowers
                ? "following_id"
                : "follower_id";

            const userColumn = isFollowers
                ? "follower_id"
                : "following_id";

            const { data, error } = await supabaseClient
                .from("profile_follows")
                .select(userColumn)
                .eq(column, targetId);

            if (error) throw error;

            userIds = (data || [])
                .map(row => row[userColumn])
                .filter(Boolean);
        }

        userIds = [
            ...new Set(userIds.map(id => String(id)))
        ];

        if (
            requestId !== patriodxFollowDirectoryRequestId ||
            targetId !== patriodxFollowDirectoryUserId ||
            type !== patriodxFollowDirectoryType
        ) return;

        if (!userIds.length) {
            const emptyMessage = {
                mutual: "No mutual connections yet.",
                followers: "No followers yet.",
                following: "Not following anyone yet."
            };

            list.innerHTML = `
                <div class="patriodx-follow-directory-state">
                    <p>${emptyMessage[type]}</p>
                </div>
            `;

            return;
        }

        const {
            data: profiles,
            error: profileError
        } = await supabaseClient
            .from("profiles")
            .select(`
                id,
                username,
                display_name,
                avatar_url,
                is_verified,
                is_owner,
                verification_expires_at
            `)
            .in("id", userIds);

        if (profileError) throw profileError;

        if (
            requestId !== patriodxFollowDirectoryRequestId ||
            targetId !== patriodxFollowDirectoryUserId ||
            type !== patriodxFollowDirectoryType
        ) return;

        const profileMap = new Map(
            (profiles || []).map(profile => [
                String(profile.id),
                profile
            ])
        );

        const orderedProfiles = userIds
            .map(id => profileMap.get(id))
            .filter(Boolean);

        if (!orderedProfiles.length) {
            list.innerHTML = `
                <div class="patriodx-follow-directory-state">
                    <p>No profiles found.</p>
                </div>
            `;
            return;
        }
        // Load current user's follow relationships in one query.
        const { data: myFollowRows, error: myFollowError } =
            await supabaseClient
                .from("profile_follows")
                .select("following_id")
                .eq("follower_id", currentUser.id)
                .in(
                    "following_id",
                    orderedProfiles.map(profile => profile.id)
                );

        if (myFollowError) {
            throw myFollowError;
        }

        const myFollowingIds = new Set(
            (myFollowRows || []).map(row =>
                String(row.following_id)
            )
        );
            list.innerHTML = orderedProfiles.map(profile => {
            const avatar = profile.avatar_url
                ? `
                    <img
                        src="${safe(profile.avatar_url)}"
                        alt=""
                        loading="lazy"
                    >
                `
                : `<i data-lucide="user"></i>`;

            const isFollowing = myFollowingIds.has(
                String(profile.id)
            );
const isCurrentUser =
    String(profile.id) === String(currentUser.id);
            return `
                <div
                    class="patriodx-follow-directory-row"
                    data-follow-directory-user="${safe(profile.id)}"
                    role="button"
                    tabindex="0"
                >
                    <span class="patriodx-follow-directory-avatar">
                        ${avatar}
                    </span>

                    <span class="patriodx-follow-directory-user-info">
                        <strong>
                            ${escapeHTML(
                                profile.display_name || "PATRIODX User"
                            )}
                            ${getPATRIODXBadge(profile)}
                        </strong>

                        <span>
                            ${
                                profile.username
                                    ? "@" + escapeHTML(
                                        profile.username.replace(/^@/, "")
                                    )
                                    : ""
                            }
                        </span>
                    </span>

                   ${!isCurrentUser ? `
    <button
        type="button"
        class="patriodx-follow-directory-follow"
        data-follow-directory-follow="${safe(profile.id)}"
        data-following="${isFollowing ? "true" : "false"}"
        aria-label="${isFollowing ? "Unfollow" : "Follow"} ${escapeHTML(profile.display_name || "user")}"
    >
        <i data-lucide="${
            isFollowing
                ? "user-round-check"
                : "user-round-plus"
        }"></i>
    </button>
` : ""}

                    <i
                        data-lucide="chevron-right"
                        class="patriodx-follow-directory-chevron"
                    ></i>
                </div>
            `;
        }).join("");
        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

    } catch (error) {
        console.error(
            "PATRIODX follow directory error:",
            error
        );

        if (requestId === patriodxFollowDirectoryRequestId) {
            list.innerHTML = `
                <div class="patriodx-follow-directory-state">
                    <p>Could not load this list. Please try again.</p>
                </div>
            `;
        }
    }
}

function setupPublicProfileFollowLists() {
    const followersButton = document.getElementById(
        "publicProfileFollowersButton"
    );

    const followingButton = document.getElementById(
        "publicProfileFollowingButton"
    );

    if (followersButton) {
        followersButton.onclick = function() {
            openPATRIODXFollowDirectory("followers");
        };
    }

    if (followingButton) {
        followingButton.onclick = function() {
            openPATRIODXFollowDirectory("following");
        };
    }
}

document.addEventListener("click", async function(event) {
    const tab = event.target.closest(
        "[data-follow-directory-tab]"
    );

    if (tab) {
        patriodxFollowDirectoryType =
            tab.dataset.followDirectoryTab;

        updatePATRIODXFollowDirectoryTabs();
        await loadPATRIODXFollowDirectory();
        return;
    }

    if (event.target.closest(
        "[data-follow-directory-close]"
    )) {
        closePATRIODXFollowDirectory();
        return;
    }
    // Follow/unfollow directly from the directory.
    const followButton = event.target.closest(
        "[data-follow-directory-follow]"
    );

    if (followButton) {
        event.preventDefault();
        event.stopPropagation();

        if (followButton.disabled || !currentUser) return;

        const userId = followButton.dataset.followDirectoryFollow;
        const isFollowing =
            followButton.dataset.following === "true";

        if (!userId || userId === currentUser.id) return;

        followButton.disabled = true;

        try {
            if (!isFollowing) {
                const { data: isBlocked, error: blockError } =
                    await supabaseClient.rpc(
                        "is_blocked_from_current_user",
                        { other_user_id: userId }
                    );

                if (blockError) throw blockError;

                if (isBlocked) {
                    showPATRIODXToast(
                        "You cannot follow this account.",
                        "info"
                    );
                    return;
                }

                const { error } = await supabaseClient
                    .from("profile_follows")
                    .insert({
                        follower_id: currentUser.id,
                        following_id: userId
                    });

                if (error) throw error;

            } else {
                const { error } = await supabaseClient
                    .from("profile_follows")
                    .delete()
                    .eq("follower_id", currentUser.id)
                    .eq("following_id", userId);

                if (error) throw error;
            }

            // Update the icon only after Supabase succeeds.
            const newFollowingState = !isFollowing;

            followButton.dataset.following =
                String(newFollowingState);

            followButton.setAttribute(
                "aria-label",
                newFollowingState ? "Unfollow user" : "Follow user"
            );

            followButton.innerHTML = `
                <i data-lucide="${
                    newFollowingState
                        ? "user-round-check"
                        : "user-round-plus"
                }"></i>
            `;

            if (typeof lucide !== "undefined") {
                lucide.createIcons();
            }

            void loadMyFollowCounts();

        } catch (error) {
            console.error(
                "Directory follow action failed:",
                error
            );

            showPATRIODXToast(
                "Could not update this follow. Please try again.",
                "error"
            );

        } finally {
            followButton.disabled = false;
        }

        return;
    }
    const userRow = event.target.closest(
        "[data-follow-directory-user]"
    );

       if (userRow) {
        const targetUserId =
            userRow.dataset.followDirectoryUser;

        if (!targetUserId) return;

        const directoryList = document.getElementById(
            "patriodxFollowDirectoryList"
        );

        // Save the exact directory state before leaving it.
        window.patriodxFollowDirectoryReturnState = {
            directoryProfileId: patriodxFollowDirectoryUserId,
            type: patriodxFollowDirectoryType,
            scrollTop: directoryList
                ? directoryList.scrollTop
                : 0,
            isOwnProfile: patriodxFollowDirectoryIsOwnProfile
        };

        closePATRIODXFollowDirectory();

        await loadPublicProfile(targetUserId);
    }
});
// Allow keyboard navigation on directory user rows.
document.addEventListener("keydown", function(event) {
    const row = event.target.closest(
        ".patriodx-follow-directory-row[role='button']"
    );

    if (!row) return;

    // Let the follow button handle its own keyboard interaction.
    if (event.target.closest("[data-follow-directory-follow]")) {
        return;
    }

    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        row.click();
    }
});
// Mobile swipe navigation between Following, Followers and Mutual.
document.addEventListener("touchstart", function(event) {
    const list = event.target.closest(
        "#patriodxFollowDirectoryList"
    );

    const directory = document.getElementById(
        "patriodxFollowDirectory"
    );

    if (!list || !directory || directory.hidden) {
        patriodxFollowDirectoryTouchStart = null;
        return;
    }

    if (event.touches.length !== 1) {
        patriodxFollowDirectoryTouchStart = null;
        return;
    }

    patriodxFollowDirectoryTouchStart = {
        x: event.touches[0].clientX,
        y: event.touches[0].clientY
    };
}, { passive: true });

document.addEventListener("touchend", async function(event) {
    const start = patriodxFollowDirectoryTouchStart;
    patriodxFollowDirectoryTouchStart = null;

    const directory = document.getElementById(
        "patriodxFollowDirectory"
    );

    if (!start || !directory || directory.hidden) return;
    if (!window.matchMedia("(max-width: 768px)").matches) return;

    const touch = event.changedTouches[0];
    if (!touch) return;

    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;

    // Ignore vertical scrolling and short movements.
    if (
        Math.abs(deltaX) < 55 ||
        Math.abs(deltaX) < Math.abs(deltaY) * 1.25
    ) {
        return;
    }

    const visibleTabs = Array.from(
        document.querySelectorAll(
            "[data-follow-directory-tab]"
        )
    ).filter(tab =>
        tab.getClientRects().length > 0 &&
        getComputedStyle(tab).display !== "none"
    );

    const currentIndex = visibleTabs.findIndex(
        tab =>
            tab.dataset.followDirectoryTab ===
            patriodxFollowDirectoryType
    );

    if (currentIndex === -1) return;

    // Swipe left = next tab; swipe right = previous tab.
    const nextIndex = deltaX < 0
        ? currentIndex + 1
        : currentIndex - 1;

    if (nextIndex < 0 || nextIndex >= visibleTabs.length) {
        return;
    }

    patriodxFollowDirectoryType =
        visibleTabs[nextIndex].dataset.followDirectoryTab;

    updatePATRIODXFollowDirectoryTabs();
    await loadPATRIODXFollowDirectory();
}, { passive: true });
setupPublicProfileFollowLists();
// ------------------------------------------
// LOAD OWN FOLLOW COUNTS
// ------------------------------------------

async function loadMyFollowCounts() {

    if (!currentUser) return;

    const counts = await getProfileFollowCounts(currentUser.id);

    const followersElement =
        document.getElementById("profileFollowerCount");

    const followingElement =
        document.getElementById("profileFollowingCount");

    if (followersElement) {
        followersElement.textContent = formatPATRIODXCount(counts.followers);
    }

    if (followingElement) {
        followingElement.textContent = formatPATRIODXCount(counts.following);
    }
}

// =========================================================
// PATRIODX — OWN PROFILE FOLLOWERS / FOLLOWING
// =========================================================

let myProfileFollowListRequestId = 0;

async function loadMyProfileFollowList(type) {
    if (!currentUser) return;

    const list = document.getElementById("myProfileFollowList");
    if (!list) return;

    const requestId = ++myProfileFollowListRequestId;

    const isFollowers = type === "followers";
    const column = isFollowers ? "following_id" : "follower_id";
    const userColumn = isFollowers ? "follower_id" : "following_id";

    list.style.display = "block";

    list.innerHTML = `
        <div class="profile-follow-list-header">
            <strong>${isFollowers ? "Followers" : "Following"}</strong>
            <button type="button" id="closeMyProfileFollowList"
                aria-label="Close list">
                <i data-lucide="x"></i>
            </button>
        </div>

        <div class="profile-follow-list-search">
            <i data-lucide="search"></i>
            <input
                type="search"
                id="myProfileFollowSearch"
                placeholder="Search ${isFollowers ? "followers" : "following"}..."
                autocomplete="off"
            >
        </div>

        <div class="profile-follow-list-items">
            <div class="social-empty-state">
                <p>Loading...</p>
            </div>
        </div>
    `;

    if (typeof lucide !== "undefined") lucide.createIcons();

    document.getElementById("closeMyProfileFollowList")
        ?.addEventListener("click", () => {
            myProfileFollowListRequestId++;
            list.style.display = "none";
            list.innerHTML = "";
        });

    const { data: followRows, error: followError } =
        await supabaseClient
            .from("profile_follows")
            .select(userColumn)
            .eq(column, currentUser.id);

    if (
        requestId !== myProfileFollowListRequestId ||
        !list.isConnected
    ) return;

    if (followError) {
        console.error("Own profile follow-list error:", followError);
        list.querySelector(".profile-follow-list-items").innerHTML =
            `<div class="social-empty-state"><p>Could not load this list.</p></div>`;
        return;
    }

    const userIds = (followRows || [])
        .map(row => row[userColumn])
        .filter(Boolean);

    if (!userIds.length) {
        list.querySelector(".profile-follow-list-items").innerHTML =
            `<div class="social-empty-state">
                <p>${isFollowers ? "You don't have any followers yet." : "You're not following anyone yet."}</p>
            </div>`;
        return;
    }

    const { data: profiles, error: profileError } =
        await supabaseClient
            .from("profiles")
            .select("id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at")
            .in("id", userIds);

    if (
        requestId !== myProfileFollowListRequestId ||
        !list.isConnected
    ) return;

    if (profileError) {
        console.error("Own profile list profiles error:", profileError);
        list.querySelector(".profile-follow-list-items").innerHTML =
            `<div class="social-empty-state"><p>Could not load profiles.</p></div>`;
        return;
    }

    const itemsContainer = list.querySelector(".profile-follow-list-items");

    if (!profiles || !profiles.length) {
        itemsContainer.innerHTML =
            `<div class="social-empty-state"><p>No profiles found.</p></div>`;
        return;
    }

    itemsContainer.innerHTML = profiles.map(profile => `
        <button
            type="button"
            class="profile-follow-list-item"
            data-user-id="${escapeHTML(profile.id)}"
        >
            <div class="profile-follow-list-avatar">
                ${
                    profile.avatar_url
                        ? `<img src="${escapeHTML(profile.avatar_url)}" alt="">`
                        : `<i data-lucide="user"></i>`
                }
            </div>

            <div class="profile-follow-list-info">
                <strong>
                    ${escapeHTML(profile.display_name || "PATRIODX User")}
                    ${getPATRIODXBadge(profile)}
                </strong>
                <span>@${escapeHTML(profile.username || "")}</span>
            </div>
        </button>
    `).join("");

    if (typeof lucide !== "undefined") lucide.createIcons();

    document.getElementById("myProfileFollowSearch")
        ?.addEventListener("input", function() {
            const query = this.value.trim().toLowerCase();

            itemsContainer.querySelectorAll(".profile-follow-list-item")
                .forEach(item => {
                    item.style.display =
                        item.textContent.toLowerCase().includes(query)
                            ? ""
                            : "none";
                });
        });

    itemsContainer.querySelectorAll(".profile-follow-list-item")
        .forEach(item => {
            item.addEventListener("click", () => {
                const targetUserId = item.dataset.userId;

                myProfileFollowListRequestId++;
                list.style.display = "none";
                list.innerHTML = "";

                loadPublicProfile(targetUserId);
            });
        });
}
// Connect own-profile Followers and Following buttons
// to the full-screen directory.
document.getElementById("profileFollowersButton")?.addEventListener(
    "click",
    function() {
        openPATRIODXFollowDirectory("followers", true);
    }
);

document.getElementById("profileFollowingButton")?.addEventListener(
    "click",
    function() {
        openPATRIODXFollowDirectory("following", true);
    }
);
// ------------------------------------------
// CHECK IF FOLLOWING
// ------------------------------------------

async function isFollowingUser(userId) {

    if (!currentUser || userId === currentUser.id) {
        return false;
    }

    const { data, error } = await supabaseClient
        .from("profile_follows")
        .select("id")
        .eq("follower_id", currentUser.id)
        .eq("following_id", userId)
        .maybeSingle();

    if (error) {
        console.error("Follow check error:", error);
        return false;
    }

    return !!data;
}


// ------------------------------------------
// FOLLOW USER
// ------------------------------------------
async function followUser(userId, options = {}) {
    const updateProfileUI = options.updateProfileUI !== false;

    if (!currentUser) {
        showPATRIODXToast(
            "Please sign in first.",
            "warning"
        );
        return false;
    }

    if (userId === currentUser.id) {
        return false;
    }

    const { data: isBlocked, error: blockCheckError } =
        await supabaseClient.rpc(
            "is_blocked_from_current_user",
            { other_user_id: userId }
        );

    if (blockCheckError) {
        console.error("Follow block check error:", blockCheckError);
        showPATRIODXToast("Could not verify this account.", "error");
        return false;
    }

    if (isBlocked) {
        showPATRIODXToast("You cannot follow this account.", "info");
        return false;
    }

    const button = updateProfileUI
        ? document.getElementById("publicProfileFollowButton")
        : null;

    if (button) {
        button.disabled = true;
        button.textContent = "Following...";
    }

    const { error } = await supabaseClient
        .from("profile_follows")
        .insert({
            follower_id: currentUser.id,
            following_id: userId
        });

    if (error) {
        console.error("Follow error:", error);

        if (button) {
            button.disabled = false;
            button.textContent = "Follow";
        }

        showPATRIODXToast(
            error.code === "23505"
                ? "You are already following this user."
                : "Could not follow this user.",
            error.code === "23505" ? "info" : "error"
        );

        return false;
    }

    if (updateProfileUI) {
        if (button) {
            button.textContent = "Following";
            button.disabled = false;
            button.onclick = function() {
                unfollowUser(userId);
            };
        }

        const messageButton = document.getElementById(
            "publicProfileMessageButton"
        );

        if (messageButton) {
            messageButton.style.display = "inline-flex";
            messageButton.disabled = false;

            messageButton.onclick = async function() {
                messageButton.disabled = true;

                try {
                    const opened =
                        await createConversationWithUser(userId);

                    if (
                        opened &&
                        typeof navigatePATRIODX === "function"
                    ) {
                        window.patriodxMessageReturnToPublicProfile = true;
                        navigatePATRIODX("messaging");
                    }
                } catch (error) {
                    console.error(
                        "Could not start conversation:",
                        error
                    );

                    showPATRIODXToast(
                        "Could not open this conversation. Please try again.",
                        "error"
                    );
                } finally {
                    messageButton.disabled = false;
                }
            };
        }
    }

await Promise.all([
    loadMyFollowCounts(),
    loadPublicProfile(userId)
]).catch(error => {
    console.error(
        "Follow count refresh failed:",
        error
    );
});

return true;
}


// ------------------------------------------
// UNFOLLOW USER
// ------------------------------------------

async function unfollowUser(userId, options = {}) {
    const updateProfileUI = options.updateProfileUI !== false;

    if (!currentUser) {
        return false;
    }

    const { data: isBlocked, error: blockCheckError } =
        await supabaseClient.rpc(
            "is_blocked_from_current_user",
            { other_user_id: userId }
        );

    if (blockCheckError) {
        console.error("Unfollow block check error:", blockCheckError);
        showPATRIODXToast("Could not verify this account.", "error");
        return false;
    }

    if (isBlocked) {
        showPATRIODXToast(
            "This account is unavailable.",
            "info"
        );
        return false;
    }

    const button = updateProfileUI
        ? document.getElementById("publicProfileFollowButton")
        : null;

    if (button) {
        button.disabled = true;
        button.textContent = "Unfollowing...";
    }

    const { error } = await supabaseClient
        .from("profile_follows")
        .delete()
        .eq("follower_id", currentUser.id)
        .eq("following_id", userId);

    if (error) {
        console.error("Unfollow error:", error);

        if (button) {
            button.disabled = false;
            button.textContent = "Following";
        }

        showPATRIODXToast(
            "Could not unfollow this user.",
            "error"
        );

        return false;
    }

   const refreshTasks = [
    loadMyFollowCounts()
];

if (updateProfileUI) {
    refreshTasks.push(loadPublicProfile(userId));
}

await Promise.all(refreshTasks).catch(error => {
    console.error(
        "Unfollow count refresh failed:",
        error
    );
});

return true;
}
// ------------------------------------------
// LOAD PUBLIC PROFILE
// ------------------------------------------
let publicProfileRequestId = 0;
async function loadPublicProfile(userId) {

    if (!userId) return;

    if (!currentUser) {
        showPATRIODXToast("Please sign in first.", "warning");
        return;
    }

    if (userId !== currentUser.id) {
        const { data: isBlocked, error: blockCheckError } =
            await supabaseClient.rpc(
                "is_blocked_from_current_user",
                { other_user_id: userId }
            );

        if (blockCheckError) {
            console.error("Profile block check error:", blockCheckError);
            showPATRIODXToast(
                "Could not verify access to this profile.",
                "error"
            );
            return;
        }

        if (isBlocked) {
            showPATRIODXToast(
                "This profile is unavailable.",
                "info"
            );
            return;
        }
    }

    const requestId = ++publicProfileRequestId;
// Remember where the user opened this profile from.
const currentSection = window.location.hash
    .replace("#", "")
    .trim();

// Preserve an explicitly saved origin, such as a messaging conversation.
// Only infer the origin from the URL when no origin has been saved.
if (
    mobileProfileReturnSection === "profile" &&
    currentSection &&
    currentSection !== "profile"
) {
    mobileProfileReturnSection = currentSection;
    mobileProfileReturnScrollY = window.scrollY;
}

// Preserve the actual originating location.
const publicProfileReturnSection =
    mobileProfileReturnSection || "profile";

window.patriodxPublicProfileReturnSection =
    publicProfileReturnSection;

window.patriodxPublicProfileReturnScrollY =
    mobileProfileReturnScrollY;

// Never carry an old conversation into another section.
if (publicProfileReturnSection !== "messaging") {
    window.patriodxChatProfileReturnConversationId = null;
}
// Identify the public profile BEFORE navigating to the Profile section.
viewedProfileUserId = userId;

// Make the Profile section visible.
if (typeof navigatePATRIODX === "function") {
    navigatePATRIODX("profile");
}

if (window.matchMedia("(max-width: 768px)").matches) {
    document.body.classList.add("mobile-public-profile-view");
}
// Hide your ENTIRE own profile while viewing another user.
const ownProfileContent =
    document.getElementById("ownProfileContent");

if (ownProfileContent) {
    ownProfileContent.style.display = "none";
}
const ownProfilePostsContent =
    document.getElementById("ownProfilePostsContent");

if (ownProfilePostsContent) {
    ownProfilePostsContent.style.setProperty(
        "display",
        "none",
        "important"
    );
}
// Hide the "Your Profile" heading.
const profileSection = document.getElementById("profile");

if (profileSection) {
    profileSection.querySelectorAll(":scope > .section-heading")
        .forEach(heading => {
            heading.style.display = "none";
        });
}

// Hide Find People and Discover People while viewing a public profile.
const profileSearchCard = document
    .getElementById("profileSearchForm")
    ?.closest(".profile-search-card");

if (profileSearchCard) {
    profileSearchCard.style.display = "none";
}



    const { data: profile, error } = await supabaseClient
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();
if (
    requestId !== publicProfileRequestId ||
    userId !== viewedProfileUserId
) {
    return;
}
    if (error) {
        console.error("Profile loading error:", error);
        return;
    }

   if (!profile) {

    showPATRIODXToast(
        "Profile not found.",
        "error"
    );

    return;
}
// Remember the public profile across page refreshes.
try {
    sessionStorage.setItem(
        "patriodxViewedPublicProfileId",
        String(userId)
    );
} catch (error) {
    console.warn("Could not save viewed profile:", error);
}
// Start independent profile requests together.
const profileFollowStatusPromise =
    userId !== currentUser.id
        ? isFollowingUser(userId)
        : Promise.resolve(false);

const profileFollowCountsPromise =
    getProfileFollowCounts(userId);

const profilePostsPromise =
    supabaseClient
        .from("posts")
        .select("*")
        .eq("user_id", userId)
        .order("is_pinned", { ascending: false, nullsFirst: false })
        .order("created_at", {
            ascending: false
        });
       let following = false;
    const card =
        document.getElementById("publicProfileCard");

    const postsContainer =
        document.getElementById("publicProfilePostsContainer");

    if (card) {
        card.style.display = "block";
    }

    if (postsContainer) {
        postsContainer.style.display = "block";
    }


    const nameElement =
        document.getElementById("publicProfileDisplayName");
const badgeElement =
    document.getElementById("publicProfileBadge");
    const usernameElement =
        document.getElementById("publicProfileUsername");

    const bioElement =
        document.getElementById("publicProfileBio");

    const avatarElement =
        document.getElementById("publicProfileAvatar");
const coverElement =
    document.getElementById("publicProfileCover");

    if (nameElement) {
        nameElement.textContent =
            profile.display_name || "PATRIODX User";
    }
if (badgeElement) {
    badgeElement.innerHTML =
        getPATRIODXBadge(profile);
}
    if (usernameElement) {
        usernameElement.textContent =
            profile.username
                ? "@" + profile.username
                : "@user";
    }

    if (bioElement) {
        bioElement.textContent =
            profile.bio || "No bio yet.";
    }
renderPATRIODXWebsite(
    publicProfileWebsite,
    profile.website_url
);

    if (avatarElement) {

        if (profile.avatar_url) {

            avatarElement.innerHTML =
                `<img src="${safe(profile.avatar_url)}" alt="Profile picture">`;

        } else {

            avatarElement.textContent = "👤";
        }
    }
setPATRIODXProfileBanner(
    coverElement,
    profile.banner_url
);
let isFollowingProfile = false;
   // --------------------------------------
// FOLLOW + MESSAGE BUTTONS
// --------------------------------------

function applyProfileRelationshipState(following) {
    const followButton = document.getElementById(
        "publicProfileFollowButton"
    );

    if (followButton) {
        if (currentUser && userId === currentUser.id) {
            followButton.style.display = "none";
        } else {
            followButton.style.display = "inline-block";

            if (
                requestId !== publicProfileRequestId ||
                userId !== viewedProfileUserId
            ) return;

            followButton.textContent = following
                ? "Following"
                : "Follow";

            followButton.disabled = false;

           followButton.onclick = async function () {
    if (followButton.disabled) return;

    followButton.disabled = true;

    try {
        const wasFollowing = following;

        const success = wasFollowing
            ? await unfollowUser(userId, {
                updateProfileUI: false
            })
            : await followUser(userId, {
                updateProfileUI: false
            });

        if (!success) return;

        // Update the local relationship state immediately.
        following = !wasFollowing;

        // Refresh Follow and Message buttons.
        applyProfileRelationshipState(following);

        // Refresh the target profile's follower count.
        const counts = await getProfileFollowCounts(userId);

        if (
            requestId !== publicProfileRequestId ||
            userId !== viewedProfileUserId
        ) return;

        const followerCount = document.getElementById(
            "publicProfileFollowerCount"
        );

        const followingCount = document.getElementById(
            "publicProfileFollowingCount"
        );

        if (followerCount) {
            followerCount.textContent =
                formatPATRIODXCount(counts.followers);
        }

        if (followingCount) {
            followingCount.textContent =
                formatPATRIODXCount(counts.following);
        }

    } catch (error) {
        console.error("Profile follow update failed:", error);

        showPATRIODXToast(
            "Could not update this follow. Please try again.",
            "error"
        );

    } finally {
        followButton.disabled = false;
    }
};
        }
    }

    const messageButton = document.getElementById(
        "publicProfileMessageButton"
    );

    if (messageButton) {
        messageButton.style.display = "none";
        messageButton.onclick = null;

        if (
            currentUser &&
            userId !== currentUser.id &&
            following
        ) {
            messageButton.style.display = "inline-flex";

            messageButton.onclick = async function () {
                messageButton.disabled = true;

                try {
                    const opened = await createConversationWithUser(
                        userId,
                        profile
                    );

                    if (
                        opened &&
                        typeof navigatePATRIODX === "function"
                    ) {
                        window.patriodxMessageReturnToPublicProfile = true;
                        window.patriodxMessageReturnProfileUserId = userId;
                        navigatePATRIODX("messaging");
                    }
                } catch (error) {
                    console.error(
                        "Could not start conversation:",
                        error
                    );

                    showPATRIODXToast(
                        "Could not open this conversation. Please try again.",
                        "error"
                    );
                } finally {
                    messageButton.disabled = false;
                }
            };
        }
    }
}

// Show a temporary loading state.
const followButton = document.getElementById(
    "publicProfileFollowButton"
);

if (followButton && (!currentUser || userId !== currentUser.id)) {
    followButton.style.display = "inline-block";
    followButton.textContent = "Checking...";
    followButton.disabled = true;
}

const messageButton = document.getElementById(
    "publicProfileMessageButton"
);

if (messageButton) {
    messageButton.style.display = "none";
    messageButton.onclick = null;
}

// Apply the real relationship status when it arrives.
profileFollowStatusPromise
    .then(isFollowing => {
        if (
            requestId !== publicProfileRequestId ||
            userId !== viewedProfileUserId
        ) return;

        following = isFollowing;
        applyProfileRelationshipState(following);
    })
    .catch(error => {
        console.error("Profile follow status failed:", error);

        if (
            requestId !== publicProfileRequestId ||
            userId !== viewedProfileUserId
        ) return;

        following = false;
        applyProfileRelationshipState(false);
    });
// --------------------------------------
// FOLLOW COUNTS — BACKGROUND LOADING
// --------------------------------------

profileFollowCountsPromise
    .then(counts => {

        if (
            requestId !== publicProfileRequestId ||
            userId !== viewedProfileUserId
        ) {
            return;
        }

        const followerCount =
            document.getElementById("publicProfileFollowerCount");

        const followingCount =
            document.getElementById("publicProfileFollowingCount");

        if (followerCount) {
            followerCount.textContent = formatPATRIODXCount(counts.followers);
        }

        if (followingCount) {
            followingCount.textContent = formatPATRIODXCount(counts.following);
        }

    })
    .catch(error => {
        console.error("Profile follow counts failed:", error);
    });
    // --------------------------------------
    // LOAD USER POSTS
    // --------------------------------------
const { data: posts, error: postsError } =
    await profilePostsPromise;
if (
    requestId !== publicProfileRequestId ||
    userId !== viewedProfileUserId
) {
    return;
}
    if (postsError) {
        console.error("Public profile posts error:", postsError);
        return;
    }
// Preload comments for public-profile posts.
const preloadPublicProfileComments = () => {
    (posts || []).slice(0, 3).forEach(post => {
        preloadProfileViewerComments(post.id);
    });
};

if ("requestIdleCallback" in window) {
    requestIdleCallback(preloadPublicProfileComments, {
        timeout: 1500
    });
} else {
    setTimeout(preloadPublicProfileComments, 300);
}

    const postCount =
        document.getElementById("publicProfilePostCount");

    if (postCount) {
        postCount.textContent =
            posts ? posts.length : 0;
    }


    const postsElement =
        document.getElementById("publicProfilePosts");

    if (!postsElement) return;


    if (!posts || posts.length === 0) {

        postsElement.innerHTML = `
            <div class="social-empty-state">
               <div><i data-lucide="file-pen-line"></i></div>
                <h3>No posts yet</h3>
                <p>This user has not posted anything yet.</p>
            </div>
        `;

        return;
    }


const renderedPosts = (
    await Promise.all(
        posts.map(async post => {
            const date = post.created_at
    ? formatRelativeTime(post.created_at)
    : "";

            let media = "";

            if (post.image_url) {
                media = `
                    <img
                        src="${escapeHTML(post.image_url)}"
                        class="social-post-image"
                        alt="Post image"
                        loading="lazy"
                    >
                `;
            }

          if (post.video_url) {
    media = `
        <video
            class="social-post-image"
            controls
            muted
            playsinline
            preload="metadata"
        >
            <source src="${escapeHTML(post.video_url)}">
        </video>
    `;
}
// Render the post immediately.
// Real statistics and like status load after rendering.
let stats = { likes: 0, comments: 0 };
let liked = false;

          return `
   <article
    class="social-post-card"
    data-post-view-id="${post.id}"
    data-profile-post-media="${post.image_url || post.video_url ? "true" : "false"}"
>
                    <div class="social-post-header">
                        <div class="social-post-avatar">
                            ${
                                profile.avatar_url
                                    ? `<img src="${escapeHTML(profile.avatar_url)}" alt="Profile picture">`
                                    : '<i data-lucide="user"></i>'
                            }
                        </div>

                       <div class="social-post-author">
    <strong>
        ${escapeHTML(profile.display_name || "PATRIODX User")}
        ${
            typeof getPATRIODXBadge === "function"
                ? getPATRIODXBadge(profile)
                : ""
        }
    </strong>

       <span>
        ${
            profile.username
                ? "@" + escapeHTML(profile.username.replace(/^@/, ""))
                : ""
        }
    </span>

    <div class="social-post-date">
        ${escapeHTML(date)}
    </div>
    ${post.is_pinned ? `
    <span class="patriodx-pinned-label">
        <i data-lucide="pin"></i>
        Pinned
    </span>
` : ""}
</div>
                        <div class="social-post-menu-actions">

    <button
        type="button"
        class="social-post-icon-button social-post-menu-toggle"
        onclick="toggleSocialPostMenu('${escapeHTML(post.id)}', event)"
        title="Post options"
        aria-label="Post options"
        aria-expanded="false"
        aria-controls="social-post-menu-${escapeHTML(post.id)}"
    >
        <i data-lucide="more-horizontal"></i>
    </button>

    <div
        class="social-post-dropdown"
        id="social-post-menu-${escapeHTML(post.id)}"
        hidden
    >
        <button
            type="button"
            class="social-post-menu-item"
            onclick="saveSocialPost('${escapeHTML(post.id)}')"
        >
            <i data-lucide="bookmark"></i>
            <span>Save post</span>
        </button>

        <button
            type="button"
            class="social-post-menu-item"
            onclick="reportSocialPost('${escapeHTML(post.id)}')"
        >
            <i data-lucide="flag"></i>
            <span>Report post</span>
        </button>

    </div>
</div>
                    </div>

                    <div class="social-post-content">
    ${renderClickableMentions(post.content || "")}
</div>
${renderPATRIODXPostLink(post.link_url)}

                    ${media}

                   <div class="social-post-actions-bar public-profile-post-actions">

    <button
        type="button"
        class="social-action-button social-like-button public-profile-like-button ${liked ? "liked" : ""}"
        data-post-id="${escapeHTML(post.id)}"
        aria-label="${liked ? "Unlike post" : "Like post"}"
        title="${liked ? "Unlike" : "Like"}"
    >
        <i data-lucide="heart"></i>
        <span class="social-action-count" data-action-count="likes">${formatPATRIODXCount(stats.likes)}</span>
        <span class="social-action-label">${liked ? "Liked" : "Like"}</span>
    </button>

    <button
        type="button"
        class="social-action-button social-repost-button"
        data-post-repost-button
        data-post-id="${escapeHTML(post.id)}"
        aria-label="Repost"
        aria-pressed="false"
        title="Repost"
    >
        <i data-lucide="repeat-2"></i>
        <span>Repost</span>
    </button>

    <button
        type="button"
        class="social-action-button public-profile-comment-button"
        data-post-id="${escapeHTML(post.id)}"
        aria-label="View comments"
        title="Comment"
    >
        <i data-lucide="message-circle"></i>
        <span class="social-action-count" data-action-count="comments">${formatPATRIODXCount(stats.comments)}</span>
        <span class="social-action-label">Comment</span>
    </button>

    <button
        type="button"
        class="social-action-button"
        onclick="shareSocialPost('${escapeHTML(post.id)}')"
        aria-label="Share post"
        title="Share"
    >
        <i data-lucide="share-2"></i>
        <span>Share</span>
    </button>

</div>
                </article>
            `;
        })
    )
).join("");

if (
    requestId !== publicProfileRequestId ||
    userId !== viewedProfileUserId
) {
    return;
}

postsElement.innerHTML = renderedPosts;
// Load repost counts and current user's repost state.
void refreshPostRepostButtons(
    posts.map(post => post.id)
);
setPublicProfileTab("posts");
// Load all profile post statistics in ONE database request.
supabaseClient
    .rpc("get_profile_post_stats", {
        p_post_ids: posts.map(post => post.id)
    })
    .then(({ data, error }) => {

        if (error) {
            console.error(
                "Public profile statistics error:",
                error
            );
            return;
        }

        if (
            requestId !== publicProfileRequestId ||
            userId !== viewedProfileUserId
        ) {
            return;
        }

        (data || []).forEach(stats => {

          const postCard = postsElement.querySelector(
    `.public-profile-like-button[data-post-id="${stats.post_id}"]`
)?.closest("article");

if (!postCard) return;

const likesElement = postCard.querySelector(
    '.social-action-count[data-action-count="likes"]'
);

const commentsElement = postCard.querySelector(
    '.social-action-count[data-action-count="comments"]'
);

if (likesElement) {
    likesElement.textContent = formatPATRIODXCount(stats.likes);
}

if (commentsElement) {
    commentsElement.textContent = formatPATRIODXCount(stats.comments);
}

            const likeButton = postsElement.querySelector(
                `.public-profile-like-button[data-post-id="${stats.post_id}"]`
            );

            if (likeButton) {

                likeButton.classList.toggle(
                    "liked",
                    stats.liked
                );

                likeButton.setAttribute(
                    "aria-label",
                    stats.liked ? "Unlike post" : "Like post"
                );

                likeButton.title = stats.liked
                    ? "Unlike"
                    : "Like";

               const label = likeButton.querySelector(".social-action-label");

                if (label) {
                    label.textContent = stats.liked
                        ? "Liked"
                        : "Like";
                }
            }
        });

    })
    .catch(error => {
        console.error(
            "Background profile statistics failed:",
            error
        );
    });
if (typeof lucide !== "undefined") {
    lucide.createIcons();
}
// Automatically play public profile videos when visible.
window._patriodxPublicProfileVideoObserver?.disconnect();

if ("IntersectionObserver" in window) {

    window._patriodxPublicProfileVideoObserver =
        new IntersectionObserver(entries => {

            entries.forEach(entry => {

                const video = entry.target;

                if (entry.isIntersecting) {

                    video.muted = true;
                    video.playsInline = true;

                    video.play().catch(error => {
                        console.debug(
                            "Public profile autoplay:",
                            error
                        );
                    });

                } else {

                    video.pause();

                }

            });

        }, {
            threshold: 0.6
        });

    postsElement
        .querySelectorAll("video.social-post-image")
        .forEach(video => {
            window._patriodxPublicProfileVideoObserver
                .observe(video);
        });
}
// Make ALL public profile posts clickable in the shared viewer.
postsElement
    .querySelectorAll(".social-post-card")
    .forEach((card, index) => {
        const post = posts[index];
        if (!post) return;

        card.style.cursor = "pointer";
        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-label", "Open post");

        function openThisPost() {
            openProfilePostViewer({
                postId: post.id,
                imageUrl: post.image_url || "",
                videoUrl: post.video_url || "",
                author:
                    profile.display_name ||
                    profile.username ||
                    "PATRIODX User",
                authorProfile: profile,
                profileUserId: profile.id,
                isPublicProfilePost: true,
                caption: post.content || "",
                createdAt: post.created_at || null,
                sourceSection: "profile"
            });
        }

        setupPATRIODXProfileImageDoubleTap(
            card,
            post.id,
            openThisPost
        );

        card.addEventListener("click", function (event) {
            if (
                event.target.closest(
                    "video, button, a, img.social-post-image"
                )
            ) {
                return;
            }

            openThisPost();
        });

        card.addEventListener("keydown", function (event) {
            if (
                event.target === card &&
                (event.key === "Enter" || event.key === " ")
            ) {
                event.preventDefault();
                openThisPost();
            }
        });
    });
// Handle likes on public profile posts
postsElement
    .querySelectorAll(".public-profile-like-button")
    .forEach(button => {
        button.addEventListener("click", async function (event) {
            event.preventDefault();
            event.stopPropagation();

            const postId = this.dataset.postId;
            if (!postId || this.disabled) return;
            this.disabled = true;

            try {
                await likeSocialPost(postId);
            } catch (error) {
                console.error("Public profile like error:", error);
            } finally {
                this.disabled = false;
            }
        });
    });
// Open the shared PATRIODX comments interface
postsElement
    .querySelectorAll(".public-profile-comment-button")
    .forEach(button => {
        button.addEventListener("click", function (event) {
            event.stopPropagation();

            const postId = this.dataset.postId;

            if (!postId) return;

            openPATRIODXComments(postId);
        });
    });

}
function escapeHTML(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// ------------------------------------------
// SEARCH USERS
// ------------------------------------------

async function searchPATRIODXUsers(username) {

    const results =
        document.getElementById("profileSearchResults");

    if (!results) return;

    const cleanUsername =
        username.trim().replace(/^@/, "");

    if (!cleanUsername) {

        results.innerHTML = "";

        return;
    }


    results.innerHTML = `
        <div class="social-empty-state">
            <p>Searching...</p>
        </div>
    `;


    const { data, error } =
        await supabaseClient
            .from("profiles")
          .select("id, username, display_name, avatar_url, bio, is_verified, is_owner, verification_expires_at")
            .ilike("username", `%${cleanUsername}%`)
            .limit(10);


    if (error) {

        console.error("Profile search error:", error);

        results.innerHTML = `
            <div class="social-empty-state">
                <p>Could not search profiles.</p>
            </div>
        `;

        return;
    }


    if (!data || data.length === 0) {

        results.innerHTML = `
            <div class="social-empty-state">
               <div><i data-lucide="search"></i></div>
                <h3>No users found</h3>
                <p>No PATRIODX users matched that username.</p>
            </div>
        `;

        return;
    }


    results.innerHTML = data.map(profile => {

        const avatar = profile.avatar_url
            ? `<img src="${safe(profile.avatar_url)}" alt="Profile">`
           : '<i data-lucide="user"></i>';


return `
    <button
        type="button"
        class="profile-search-result"
        data-user-id="${escapeHTML(profile.id)}"
        style="width:100%; text-align:left;"
    >

        <div class="profile-search-result-avatar">
            ${avatar}
        </div>

        <div class="profile-search-result-info">

           <div class="profile-search-result-name">
    ${escapeHTML(
        profile.display_name ||
        "PATRIODX User"
    )}
    ${
        typeof getPATRIODXBadge === "function"
            ? getPATRIODXBadge(profile)
            : ""
    }
</div>


            <div class="profile-search-result-username">
                ${
                    profile.username
                        ? "@" + escapeHTML(profile.username)
                        : ""
                }
            </div>

        </div>

    </button>
`;


    }).join("");
if (typeof lucide !== "undefined") {
    lucide.createIcons();
}

    document
        .querySelectorAll(".profile-search-result")
        .forEach(result => {

            result.addEventListener("click", function () {

                const userId =
                    this.getAttribute("data-user-id");

                loadPublicProfile(userId);

                const publicCard =
                    document.getElementById("publicProfileCard");

                if (publicCard) {
                    publicCard.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });
                }

            });

        });
}


// ------------------------------------------
// SEARCH FORM
// ------------------------------------------

function initializeProfileSearch() {

    const form =
        document.getElementById("profileSearchForm");

    const input =
        document.getElementById("profileSearchInput");

    if (!form || !input) return;


    form.addEventListener("submit", async function(event) {

        event.preventDefault();

        await searchPATRIODXUsers(input.value);

    });

}


// ------------------------------------------
// START
// ------------------------------------------

initializeProfileSearch();

if (typeof loadMyFollowCounts === "function") {
    loadMyFollowCounts();
}
// =========================================================
// PATRIODX DISCOVER PEOPLE
// =========================================================

let discoverPeopleLoading = false;


// ---------------------------------------------------------
// LOAD DISCOVERABLE PROFILES
// ---------------------------------------------------------

async function loadDiscoverPeople() {

    const list = document.getElementById(
        "discoverPeopleList"
    );

    const refreshButton = document.getElementById(
        "refreshDiscoverPeople"
    );

    if (!list || discoverPeopleLoading) {
        return;
    }

    if (!currentUser) {

        list.innerHTML = `
            <div class="social-empty-state">
                <h3>Sign in to discover people</h3>
                <p>
                    Sign in to find people and grow your network.
                </p>
            </div>
        `;

        return;
    }

    discoverPeopleLoading = true;

    if (refreshButton) {
        refreshButton.disabled = true;
    }

    list.innerHTML = `
        <div class="social-empty-state">
            <p>Finding people to connect with...</p>
        </div>
    `;

    try {

        // Get the profiles this user already follows.
        const {
            data: followRows,
            error: followError
        } = await supabaseClient
            .from("profile_follows")
            .select("following_id")
            .eq("follower_id", currentUser.id);

        if (followError) {
            throw followError;
        }

        const followingIds = new Set(
            (followRows || [])
                .map(row => row.following_id)
                .filter(Boolean)
        );

        // Load real profiles from PATRIODX.
        const {
            data: profiles,
            error: profilesError
        } = await supabaseClient
            .from("profiles")
            .select(
                "id, username, display_name, avatar_url, bio"
            )
            .limit(100);

        if (profilesError) {
            throw profilesError;
        }

        // Exclude yourself and accounts you already follow.
        const candidates = (profiles || []).filter(
            profile =>
                profile.id &&
                profile.id !== currentUser.id &&
                !followingIds.has(profile.id)
        );

        // Shuffle the available profiles so Refresh can
        // show a different selection.
        for (
            let i = candidates.length - 1;
            i > 0;
            i--
        ) {

            const j = Math.floor(
                Math.random() * (i + 1)
            );

            [candidates[i], candidates[j]] = [
                candidates[j],
                candidates[i]
            ];
        }

        const suggestions = candidates.slice(0, 6);

        if (suggestions.length === 0) {

            list.innerHTML = `
                <div class="social-empty-state">
                    <div class="social-empty-icon">
                        <i data-lucide="users"></i>
                    </div>

                    <h3>No new people to suggest</h3>

                    <p>
                        Check back when more people join
                        PATRIODX.
                    </p>
                </div>
            `;

            return;
        }

        list.innerHTML = suggestions.map(profile => {

            const avatar = profile.avatar_url
                ? `
                    <img
                        src="${escapeHTML(profile.avatar_url)}"
                        alt=""
                        loading="lazy"
                    >
                `
                : `
                    <i data-lucide="user"></i>
                `;

            return `
                <article class="discover-person-card">

                    <button
                        type="button"
                        class="discover-person-profile"
                        data-discover-profile="${escapeHTML(profile.id)}"
                    >
                        <span class="discover-person-avatar">
                            ${avatar}
                        </span>

                      <span class="discover-person-info">
    <strong>
        ${escapeHTML(
            profile.display_name ||
            "PATRIODX User"
        )}
        ${
            typeof getPATRIODXBadge === "function"
                ? getPATRIODXBadge(profile)
                : ""
        }
    </strong>
    <span>
        ${
            profile.username
                ? "@" + escapeHTML(profile.username)
                : "@user"
        }
    </span>
</span>
                    </button>

                    ${
                        profile.bio
                            ? `
                                <p class="discover-person-bio">
                                    ${escapeHTML(profile.bio)}
                                </p>
                            `
                            : ""
                    }

                    <button
                        type="button"
                        class="discover-person-follow"
                        data-discover-follow="${escapeHTML(profile.id)}"
                    >
                        <i data-lucide="user-plus"></i>
                        Follow
                    </button>

                </article>
            `;

        }).join("");

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

    } catch (error) {

        console.error(
            "Discover People error:",
            error
        );

        list.innerHTML = `
            <div class="social-empty-state">
                <h3>Couldn't load suggestions</h3>
                <p>
                    Please try refreshing the suggestions.
                </p>
            </div>
        `;

    } finally {

        discoverPeopleLoading = false;

        if (refreshButton) {
            refreshButton.disabled = false;
        }
    }
}


// ---------------------------------------------------------
// FOLLOW A SUGGESTED PERSON
// ---------------------------------------------------------

async function followDiscoveredPerson(userId, button) {

    if (!currentUser) {

        showPATRIODXToast(
            "Please sign in first.",
            "warning"
        );

        return;
    }

    if (
        !userId ||
        userId === currentUser.id ||
        !button ||
        button.disabled
    ) {
        return;
    }

    button.disabled = true;
    button.textContent = "Following...";

    try {

        const { error } = await supabaseClient
            .from("profile_follows")
            .insert({
                follower_id: currentUser.id,
                following_id: userId
            });

        if (error) {

            if (error.code === "23505") {

                showPATRIODXToast(
                    "You already follow this person.",
                    "info"
                );

                await loadDiscoverPeople();
                return;
            }

            throw error;
        }

        showPATRIODXToast(
            "You're now following this person!",
            "success"
        );

        // Update the existing follower/following counters.
        if (typeof loadMyFollowCounts === "function") {
            await loadMyFollowCounts();
        }

        // Remove the newly followed account from suggestions.
        await loadDiscoverPeople();

    } catch (error) {

        console.error(
            "Discover follow error:",
            error
        );

        button.disabled = false;
        button.innerHTML = `
            <i data-lucide="user-plus"></i>
            Follow
        `;

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        showPATRIODXToast(
            "Could not follow this person. Please try again.",
            "error"
        );
    }
}


// ---------------------------------------------------------
// DISCOVER PEOPLE BUTTONS
// ---------------------------------------------------------

function initializeDiscoverPeople() {

    const list = document.getElementById(
        "discoverPeopleList"
    );

    const refreshButton = document.getElementById(
        "refreshDiscoverPeople"
    );

    if (!list || list.dataset.initialized === "true") {
        return;
    }

    list.dataset.initialized = "true";

    list.addEventListener("click", async function(event) {

        const profileButton = event.target.closest(
            "[data-discover-profile]"
        );

        const followButton = event.target.closest(
            "[data-discover-follow]"
        );

        if (profileButton) {

            const userId = profileButton.getAttribute(
                "data-discover-profile"
            );

            if (userId) {
                await loadPublicProfile(userId);

                const publicCard = document.getElementById(
                    "publicProfileCard"
                );

                if (publicCard) {
                    publicCard.scrollIntoView({
                        behavior: "smooth",
                        block: "start"
                    });
                }
            }

            return;
        }

        if (followButton) {

            const userId = followButton.getAttribute(
                "data-discover-follow"
            );

            await followDiscoveredPerson(
                userId,
                followButton
            );
        }
    });

    if (refreshButton) {

        refreshButton.addEventListener(
            "click",
            loadDiscoverPeople
        );
    }

    loadDiscoverPeople();
}


// ---------------------------------------------------------
// START DISCOVER PEOPLE
// ---------------------------------------------------------

initializeDiscoverPeople();
/* =========================================================
   PATRIODX SIMPLE APP NAVIGATION
========================================================= */

const PATRIODX_PAGES = [
    "home",
    "dashboard",
    "profile",
    "social",
    "createHub",
"createPost",
    "saved",
    "messaging",
"calls",
"notifications",
    "analytics",
    "products",
    "customers",
    "sales",
    "invoices",
    "marketplace",
    "patriodxAI",
    "contact",
    "account"
];
const PATRIODX_EXTRA_SECTIONS = [
    ".features-section",
    ".pricing-section",
    ".final-cta",
    ".stats-grid",
    ".recent-activity",
    ".danger-zone",
    "footer"
];


function patriodxShow(element) {
    if (!element) return;

    element.style.setProperty(
        "display",
        "block",
        "important"
    );

    element.style.setProperty(
        "visibility",
        "visible",
        "important"
    );

    element.style.setProperty(
        "opacity",
        "1",
        "important"
    );
}


function patriodxHide(element) {
    if (!element) return;

    element.style.setProperty(
        "display",
        "none",
        "important"
    );
}
/* =========================================================
   PATRIODX OWN PROFILE NAVIGATION
========================================================= */

let ownProfileReturnPage = "home";

function updateOwnProfileTopBar(page) {
    const topBar =
        document.getElementById("ownProfileTopBar");

    const switcher =
        document.getElementById("ownProfileAccountSwitcher");

    const isOwnProfile =
        page === "profile" &&
        (
            !viewedProfileUserId ||
            String(viewedProfileUserId) === String(currentUser?.id)
        );

    document.body.classList.toggle(
        "own-profile-active",
        isOwnProfile
    );

    if (topBar) {
        topBar.style.display =
            isOwnProfile ? "flex" : "none";
    }

    if (switcher) {
        switcher.style.display = "none";
    }
}

function openOwnProfileAccountSwitcher() {
    const ownContent =
        document.getElementById("ownProfileContent");

    const ownPosts =
        document.getElementById("ownProfilePostsContent");

    const switcher =
        document.getElementById("ownProfileAccountSwitcher");

    const topBar =
        document.getElementById("ownProfileTopBar");

    if (!switcher) return;
    document.body.classList.add("own-profile-switcher-open");
window.renderOwnProfileAccountList();
    if (ownContent) ownContent.style.display = "none";
    if (ownPosts) ownPosts.style.display = "none";

    document.querySelectorAll("#profile > .section-heading")
        .forEach(element => element.style.display = "none");

    switcher.style.display = "block";

    if (topBar) topBar.style.display = "none";

    window.scrollTo({ top: 0, behavior: "instant" });

    if (window.lucide) {
        window.lucide.createIcons();
    }
}

function closeOwnProfileAccountSwitcher() {
    const ownContent =
        document.getElementById("ownProfileContent");

    const ownPosts =
        document.getElementById("ownProfilePostsContent");

    const switcher =
        document.getElementById("ownProfileAccountSwitcher");

    const topBar =
        document.getElementById("ownProfileTopBar");

    if (switcher) switcher.style.display = "none";
    document.body.classList.remove("own-profile-switcher-open");
    if (ownContent) ownContent.style.removeProperty("display");
    if (ownPosts) ownPosts.style.removeProperty("display");

    document.querySelectorAll("#profile > .section-heading")
        .forEach(element => element.style.removeProperty("display"));

    if (topBar) topBar.style.display = "flex";

    window.scrollTo({ top: 0, behavior: "instant" });
}
// =========================================================
// PATRIODX SETTINGS — CATEGORY PAGE NAVIGATION
// =========================================================

let patriodxSettingsInitialized = false;

function setupPATRIODXSettings() {
    const account = document.getElementById("account");

    if (!account) return;

    if (!patriodxSettingsInitialized) {
        const heading = account.querySelector(":scope > .section-heading");

        if (!heading) return;

        const originalChildren = [
            ...account.children
        ].filter(element => element !== heading);

        const shell = document.createElement("div");
        shell.id = "patriodxSettingsShell";

        const landing = document.createElement("div");
        landing.id = "patriodxSettingsLanding";

        const pages = document.createElement("div");
        pages.id = "patriodxSettingsPages";

        shell.appendChild(heading);
        shell.appendChild(landing);
        shell.appendChild(pages);

        account.appendChild(shell);

        const categories = [
            {
                id: "account",
                title: "Account",
                description: "Email, password, profile and account access.",
                icon: "user-round",
                match: ["changeEmailButton", "addAccountButton", "settingsLogoutButton"]
            },
            {
                id: "appearance",
                title: "Appearance",
                description: "Dark mode and text size.",
                icon: "palette",
                match: ["settingsDarkModeToggle"]
            },
            {
                id: "privacy",
                title: "Privacy",
                description: "Control who can interact with you.",
                icon: "shield-check",
                match: ["accountPrivacyButton"]
            },
            {
                id: "social",
                title: "Social",
                description: "Connections, blocked users and sharing.",
                icon: "users",
                match: ["followersButton"]
            },
            {
                id: "stories",
                title: "Stories",
                description: "Story privacy and your archive.",
                icon: "circle-play",
                match: ["storyPrivacyButton"]
            },
            {
                id: "language",
                title: "Language & Translation",
                description: "Choose your preferred language.",
                icon: "languages",
                match: ["settingsLanguageSelector"]
            },
            {
                id: "notifications",
                title: "Notifications",
                description: "Manage notification preferences and sounds.",
                icon: "bell",
                match: ["notificationSettingsButton"]
            },
            {
                id: "help",
                title: "Help & Support",
                description: "Get help or report a problem.",
                icon: "life-buoy",
                match: ["reportProblemButton"]
            },
            {
                id: "subscription",
                title: "Business & Subscription",
                description: "Manage your plan, business and usage.",
                icon: "briefcase-business",
                match: ["proUpgradeButton", "accountProductsUsage"]
            },
            {
                id: "data",
                title: "Business Data",
                description: "Export, import and manage your business data.",
                icon: "database",
                match: ["backupFileInput"]
            },
            {
                id: "danger",
                title: "Account & Data Removal",
                description: "Manage permanent account and data removal.",
                icon: "triangle-alert",
                match: ["deleteAccount"]
            }
        ];

        const pageElements = {};

        categories.forEach(category => {
            const page = document.createElement("section");

            page.className = "patriodx-settings-page";
            page.dataset.settingsPage = category.id;
            page.hidden = true;

            const pageHeader = document.createElement("div");
            pageHeader.className = "patriodx-settings-page-header";

            const back = document.createElement("button");
            back.type = "button";
            back.className = "patriodx-settings-back";
            back.innerHTML =
                '<i data-lucide="arrow-left"></i><span>Settings</span>';

            back.addEventListener("click", () => {
                history.back();
            });

            const title = document.createElement("h3");
            title.textContent = category.title;

            pageHeader.append(back, title);

            const description = document.createElement("p");
            description.className = "patriodx-settings-page-description";
            description.textContent = category.description;

            const content = document.createElement("div");
            content.className = "patriodx-settings-page-content";

            page.append(pageHeader, description, content);
            pages.appendChild(page);

            pageElements[category.id] = content;

            const card = document.createElement("button");
            card.type = "button";
            card.className = "patriodx-settings-category";

            card.innerHTML = `
                <span class="patriodx-settings-category-icon">
                    <i data-lucide="${category.icon}"></i>
                </span>
                <span class="patriodx-settings-category-text">
                    <strong>${category.title}</strong>
                    <small>${category.description}</small>
                </span>
                <i data-lucide="chevron-right"
                   class="patriodx-settings-chevron"></i>
            `;

            card.addEventListener("click", () => {
                openPATRIODXSettingsPage(category.id);
            });

            landing.appendChild(card);
        });

        // Move existing settings content into its matching page.
        originalChildren.forEach(element => {
            const matchingCategory = categories.find(category =>
                category.match.some(id =>
                    element.id === id ||
                    element.querySelector(`#${id}`)
                )
            );

            const destination =
                pageElements[matchingCategory?.id || "data"];

            destination.appendChild(element);
        });

        // Remove the duplicate shortcut to the Notifications timeline.
       const notificationShortcut = [
    ...account.querySelectorAll(".settings-tile")
].find(button =>
    (button.getAttribute("onclick") || "")
        .includes("scrollToSection('notifications')")
);

notificationShortcut?.remove();

        patriodxSettingsInitialized = true;
    }
setupPATRIODXAccountDetailPages();

renderPATRIODXSettingsView(
    history.state?.settingsDetail || history.state?.settingsView || "home"
);
}
function renderPATRIODXSettingsView(view = "home") {
    const landing = document.getElementById(
        "patriodxSettingsLanding"
    );

    const pages = document.getElementById(
        "patriodxSettingsPages"
    );

    if (!landing || !pages) return;

    const detailPages = [
        "change-email",
        "change-password"
    ];

    const isDetail = detailPages.includes(view);

    // Show the category list only on the Settings landing page.
    landing.hidden = view !== "home";

    // Show exactly one category page, or none when a detail page is open.
    pages.querySelectorAll("[data-settings-page]").forEach(page => {
        page.hidden = isDetail ||
            page.dataset.settingsPage !== view;
    });

    // Show exactly one independent detail page.
    pages.querySelectorAll("[data-settings-detail]").forEach(page => {
        page.hidden = page.dataset.settingsDetail !== view;
    });

    const heading = document.querySelector(
        "#patriodxSettingsShell > .section-heading"
    );

    if (heading) heading.remove();

    if (window.lucide) {
        window.lucide.createIcons();
    }
}
// =========================================================
// SETTINGS — ACCOUNT DETAIL PAGES
// =========================================================

let patriodxAccountDetailsInitialized = false;

function setupPATRIODXAccountDetailPages() {
    if (patriodxAccountDetailsInitialized) return;

  const pages = document.getElementById(
    "patriodxSettingsPages"
);

if (!pages) return;

    const emailPage = document.createElement("section");
    emailPage.className = "patriodx-settings-detail";
    emailPage.dataset.settingsDetail = "change-email";

    emailPage.innerHTML = `
        <div class="patriodx-settings-page-header">
            <button type="button" class="patriodx-settings-back">
                <i data-lucide="arrow-left"></i>
                <span>Account</span>
            </button>
            <h3>Change Email</h3>
        </div>

        <p class="patriodx-settings-page-description">
            Update the email address associated with your PATRIODX account.
        </p>

        <form id="patriodxChangeEmailForm" class="settings-card">
            <label for="patriodxNewEmail">New email address</label>
            <input
                type="email"
                id="patriodxNewEmail"
                placeholder="Enter your new email"
                autocomplete="email"
                required
            >

            <button type="submit" class="primary-btn">
                Update Email
            </button>
        </form>
    `;

    const passwordPage = document.createElement("section");
    passwordPage.className = "patriodx-settings-detail";
    passwordPage.dataset.settingsDetail = "change-password";

    passwordPage.innerHTML = `
        <div class="patriodx-settings-page-header">
            <button type="button" class="patriodx-settings-back">
                <i data-lucide="arrow-left"></i>
                <span>Account</span>
            </button>
            <h3>Change Password</h3>
        </div>

        <p class="patriodx-settings-page-description">
            Create a new secure password for your PATRIODX account.
        </p>

       <form id="patriodxChangePasswordForm" class="settings-card">

    <label for="patriodxNewPassword">New password</label>
    <input
        type="password"
        id="patriodxNewPassword"
        minlength="8"
        maxlength="72"
        autocomplete="new-password"
        required
    >

    <label for="patriodxConfirmPassword">Confirm new password</label>
    <input
        type="password"
        id="patriodxConfirmPassword"
        minlength="8"
        maxlength="72"
        autocomplete="new-password"
        required
    >

    <button type="submit" class="primary-btn">
        Update Password
    </button>

</form>
`;
pages.append(emailPage, passwordPage);

    emailPage.querySelector(".patriodx-settings-back")
        .addEventListener("click", () => history.back());

    passwordPage.querySelector(".patriodx-settings-back")
        .addEventListener("click", () => history.back());

   document
    .getElementById("patriodxChangeEmailForm")
    .addEventListener("submit", async event => {

        event.preventDefault();

        if (!currentUser) {
            showPATRIODXToast(
                "Please log in again.",
                "warning"
            );
            return;
        }

        const newEmail = document
            .getElementById("patriodxNewEmail")
            .value;

        if (!newEmail) return;

        const email = newEmail.trim();

        if (!email.includes("@")) {
            showPATRIODXToast(
                "Please enter a valid email address.",
                "warning"
            );
            return;
        }

        const { error } =
            await supabaseClient.auth.updateUser({
                email: email
            });

        if (error) {
            console.error(error);

            showPATRIODXToast(
                "Could not change your email. Please try again.",
                "error"
            );

            return;
        }

        showPATRIODXToast(
            "A confirmation email has been sent to your new email address.",
            "success"
        );
    });
    patriodxAccountDetailsInitialized = true;
}
function openPATRIODXSettingsPage(page) {
    history.pushState(
        {
            ...(history.state || {}),
            page: "account",
            settingsView: page
        },
        "",
        "#account"
    );

    renderPATRIODXSettingsView(page);

    window.scrollTo({
        top: 0,
        left: 0,
        behavior: "instant"
    });
}
function openPATRIODXSettingsDetail(detail) {
    history.pushState(
        {
            ...(history.state || {}),
            page: "account",
            settingsView: "account",
            settingsDetail: detail
        },
        "",
        "#account"
    );

    renderPATRIODXSettingsView(detail);

    window.scrollTo({
        top: 0,
        left: 0,
        behavior: "instant"
    });
}
// Restore Settings when browser Back moves between settings pages.
window.addEventListener("popstate", event => {
    if (
        window.location.hash.replace("#", "") !== "account"
    ) {
        return;
    }

    renderPATRIODXSettingsView(
        event.state?.settingsDetail ||
        event.state?.settingsView ||
        "home"
    );
});
function navigatePATRIODX(page, options = {}) {
    // Close the Search overlay before switching app sections.
    const searchPanel = document.getElementById("globalSearchPanel");

    if (searchPanel) {
        searchPanel.style.display = "none";
    }

    document.documentElement.classList.remove("patriodx-search-open");
    document.body.classList.remove("patriodx-search-open");
if (
    page !== "messaging" &&
    typeof stopPATRIODXBlockMonitor === "function"
) {
    stopPATRIODXBlockMonitor();
}
    if (page === "ai") {
        page = "patriodxAI";
    }

   if (!PATRIODX_PAGES.includes(page)) {
    page = "home";
}
/* Remember where the user came from before opening own profile. */
if (page === "profile") {
    const previousPage = window.location.hash
        .replace("#", "")
        .trim();

    if (previousPage && previousPage !== "profile") {
        ownProfileReturnPage =
            PATRIODX_PAGES.includes(previousPage)
                ? previousPage
                : "home";
    }
}
// Mark unread notifications as read when opening Notifications.
if (page === "notifications") {
    markNotificationsReadOnOpen();
}
// Clear saved public profile when leaving the Profile section.
if (page !== "profile") {
    try {
        sessionStorage.removeItem(
            "patriodxViewedPublicProfileId"
        );
    } catch (error) {
        console.warn("Could not clear viewed profile:", error);
    }

    document.body.classList.remove("mobile-public-profile-view");
}
if (
    page === "profile" &&
    !window.patriodxPreservePublicProfileOnNavigation
) {
    const publicCard = document.getElementById("publicProfileCard");
    const publicPosts = document.getElementById("publicProfilePostsContainer");

    if (publicCard) {
        publicCard.style.setProperty("display", "none", "important");
    }

    if (publicPosts) {
        publicPosts.style.setProperty("display", "none", "important");
    }

 // Restore your own profile ONLY when viewing your own profile.
if (
    !viewedProfileUserId ||
    String(viewedProfileUserId) === String(currentUser.id)
) {
    const ownProfileContent =
        document.getElementById("ownProfileContent");

    if (ownProfileContent) {
        ownProfileContent.style.removeProperty("display");
    }
}
const ownProfilePostsContent =
    document.getElementById("ownProfilePostsContent");

if (ownProfilePostsContent) {
    ownProfilePostsContent.style.removeProperty("display");
}
    document.querySelectorAll("#profile > .section-heading").forEach(heading => {
        heading.style.removeProperty("display");
    });

    document.querySelector("#profileSearchForm")
        ?.closest(".profile-search-card")
        ?.style.removeProperty("display");
}

    /* =====================================================
       HIDE EVERY MAIN APP PAGE
    ===================================================== */

    PATRIODX_PAGES.forEach(id => {

        const element =
            document.getElementById(id);

        patriodxHide(element);

    });


    /* =====================================================
       HIDE EXTRA SECTIONS
    ===================================================== */

    PATRIODX_EXTRA_SECTIONS.forEach(selector => {

        document
            .querySelectorAll(selector)
            .forEach(element => {

                patriodxHide(element);

            });

    });



    /* =====================================================
       SHOW SELECTED PAGE
    ===================================================== */

    const selected =
        document.getElementById(page);

    patriodxShow(selected);
updateOwnProfileTopBar(page);
if (page === "saved") {
    loadSavedPosts();
}
if (page === "calls") {
    loadPATRIODXCallHistory();
}
    /* =====================================================
       HOME
    ===================================================== */

    if (page === "home") {

        document
            .querySelectorAll(
                ".landing-section, " +
                ".features-section, " +
                ".pricing-section, " +
                ".final-cta"
            )
            .forEach(element => {

                patriodxShow(element);

            });

    }


    /* =====================================================
       DASHBOARD
    ===================================================== */

    if (page === "dashboard") {

        document
            .querySelectorAll(
                ".stats-grid, .recent-activity"
            )
            .forEach(element => {

                patriodxShow(element);

            });

    }


    /* =====================================================
       ACCOUNT / SETTINGS
    ===================================================== */

    if (page === "account") {

        document
            .querySelectorAll(
                ".danger-zone"
            )
            .forEach(element => {

                patriodxShow(element);

            });


        /* Show Appearance */

      const appearance =
    document.getElementById(
        "settingsAppearance"
    );

if (appearance) {
    appearance.style.setProperty(
        "display",
        "block",
        "important"
    );

    appearance.style.setProperty(
        "visibility",
        "visible",
        "important"
    );

    appearance.style.setProperty(
        "opacity",
        "1",
        "important"
    );
}


        /* Show Settings cards */

          document
            .querySelectorAll(
                "#account .settings-card"
            )
            .forEach(element => {

                patriodxShow(element);

            });

        setupPATRIODXSettings();

    }


    /* =====================================================
       ACTIVE SIDEBAR
    ===================================================== */

    document
        .querySelectorAll(".sidebar-link")
        .forEach(link => {

            link.classList.remove("active");

            let linkPage =
                link.dataset.page;

            if (linkPage === "ai") {
                linkPage = "patriodxAI";
            }

            if (linkPage === page) {
                link.classList.add("active");
            }

        });


    /* =====================================================
       ACTIVE MOBILE NAVIGATION
    ===================================================== */

    document
        .querySelectorAll(".mobile-nav-link")
        .forEach(link => {

            link.classList.remove("active");

            let linkPage =
                (link.getAttribute("href") || "")
                .replace("#", "");

            if (linkPage === "ai") {
                linkPage = "patriodxAI";
            }

            if (linkPage === page) {
                link.classList.add("active");
            }

        });


    /* =====================================================
       UPDATE URL
    ===================================================== */
if (!options.preserveHistory) {
    const currentPage = window.location.hash
        .replace("#", "")
        .trim();

    if (currentPage !== page) {
        history.pushState(
            { ...(history.state || {}), page: page },
            "",
            "#" + page
        );
    }
}
    /* =====================================================
       RESET VIEW POSITION
    ===================================================== */

   if (!options.preserveScroll) {
    window.scrollTo({
        top: 0,
        left: 0,
        behavior: "instant"
    });
}


    /* =====================================================
       CLOSE MOBILE SIDEBAR
    ===================================================== */

    const sidebar =
        document.getElementById(
            "patriodxSidebar"
        );

    if (sidebar) {

        sidebar.classList.remove(
            "mobile-open"
        );

    }

}
/* =========================================================
   OLD scrollToSection COMPATIBILITY
========================================================= */

function scrollToSection(id) {

    if (PATRIODX_PAGES.includes(id)) {

        navigatePATRIODX(id);

        return;
    }


    if (id === "ai") {

        navigatePATRIODX(
            "patriodxAI"
        );

        return;
    }


    const element =
        document.getElementById(id);

    if (element) {

        element.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

    }

}


/* =========================================================
   HEADER BUTTONS
========================================================= */

function setupPATRIODXHeaderButtons() {

    const notificationButton =
        document.querySelector(
            '[title="Notifications"]'
        );

    const messageButton =
        document.querySelector(
            '[title="Messages"]'
        );

    const profileButton =
        document.querySelector(
            '[title="Your Profile"]'
        );
/* PATRIODX OWN PROFILE TOP BAR BUTTONS */

const ownProfileReturnButton =
    document.getElementById("ownProfileReturnButton");

const ownProfileAccountSwitcherButton =
    document.getElementById("ownProfileAccountSwitcherButton");

const ownProfileSwitcherBack =
    document.getElementById("ownProfileSwitcherBack");
const ownProfileAddAccount =
    document.getElementById("ownProfileAddAccount");

const ownProfileCreateAccount =
    document.getElementById("ownProfileCreateAccount");

const ownProfileAccountList =
    document.getElementById("ownProfileAccountList");

/* Remember account email addresses, never passwords. */
window.renderOwnProfileAccountList = function() {
    if (!ownProfileAccountList) return;

    const storageKey = "patriodxSavedAccountEmails";
    let savedEmails = [];

    try {
        savedEmails = JSON.parse(
            localStorage.getItem(storageKey) || "[]"
        );
    } catch (error) {
        savedEmails = [];
    }

    const currentEmail = currentUser?.email;

    if (currentEmail && !savedEmails.includes(currentEmail)) {
        savedEmails.push(currentEmail);
        localStorage.setItem(
            storageKey,
            JSON.stringify(savedEmails)
        );
    }

    ownProfileAccountList.replaceChildren();

    savedEmails.forEach(email => {
        const row = document.createElement("div");
        row.className = "own-profile-account-row";

        const label = document.createElement("span");
        label.textContent =
            email === currentEmail
                ? email + " (Current account)"
                : email;

       row.appendChild(label);

row.style.cursor = "pointer";

row.addEventListener("click", function() {
    const loginUrl =
        "auth.html?mode=login&email=" +
        encodeURIComponent(email);

    window.location.href = loginUrl;
});

ownProfileAccountList.appendChild(row);
    });
}

if (ownProfileAddAccount) {
    ownProfileAddAccount.onclick = function() {
        window.location.href = "auth.html?mode=login";
    };
}

if (ownProfileCreateAccount) {
    ownProfileCreateAccount.onclick = function() {
        window.location.href = "auth.html?mode=signup";
    };
}
if (ownProfileReturnButton) {
    ownProfileReturnButton.onclick = function(event) {
        event.preventDefault();

        closeOwnProfileAccountSwitcher();

        navigatePATRIODX(
            PATRIODX_PAGES.includes(ownProfileReturnPage)
                ? ownProfileReturnPage
                : "home"
        );
    };
}

if (ownProfileAccountSwitcherButton) {
    ownProfileAccountSwitcherButton.onclick = function(event) {
        event.preventDefault();
        openOwnProfileAccountSwitcher();
    };
}

if (ownProfileSwitcherBack) {
    ownProfileSwitcherBack.onclick = function(event) {
        event.preventDefault();
        closeOwnProfileAccountSwitcher();
    };
}

    if (notificationButton) {

        notificationButton.onclick =
            function(event) {

                event.preventDefault();

                navigatePATRIODX(
                    "notifications"
                );

            };

    }


    if (messageButton) {

        messageButton.onclick =
            function(event) {

                event.preventDefault();

                navigatePATRIODX(
                    "messaging"
                );

            };

    }


    if (profileButton) {

        profileButton.onclick =
            function(event) {

                event.preventDefault();

                navigatePATRIODX(
                    "profile"
                );

            };

    }

}


/* =========================================================
   SIDEBAR BUTTONS
========================================================= */

function setupPATRIODXLinks() {

    document
        .querySelectorAll(
            ".sidebar-link, .mobile-nav-link"
        )
        .forEach(link => {

            link.onclick =
                function(event) {

                    const href =
                        this.getAttribute(
                            "href"
                        );

                    let page =
                        this.dataset.page ||
                        (href || "").replace(
                            "#",
                            ""
                        );


                    if (page === "ai") {
                        page = "patriodxAI";
                    }


                    if (
                        !PATRIODX_PAGES.includes(
                            page
                        )
                    ) {
                        return;
                    }


                    event.preventDefault();

                    navigatePATRIODX(
                        page
                    );

                };

        });

}


/* =========================================================
   LOGO
========================================================= */

function setupPATRIODXLogo() {

    const logo =
        document.querySelector(
            ".patriodx-logo"
        );

    if (!logo) return;


    logo.onclick =
        function(event) {

            event.preventDefault();

            navigatePATRIODX(
                "home"
            );

        };

}


/* =========================================================
   MOBILE MENU
========================================================= */

function setupPATRIODXMobileMenu() {

    const button =
        document.getElementById(
            "mobileMenuButton"
        );

    const sidebar =
        document.getElementById(
            "patriodxSidebar"
        );


    if (!button || !sidebar) {
        return;
    }


    button.onclick =
        function(event) {

            event.preventDefault();

            sidebar.classList.toggle(
                "mobile-open"
            );

        };

}
/* =========================================================
   PATRIODX — MOBILE PROFILE BACK CONTROLLER
========================================================= */
function restoreCommentPostViewer(savedState) {
    const viewer = document.getElementById("profilePostViewer");

    if (!viewer) return;

    const viewerScroll = viewer.querySelector(
        ".profile-post-viewer-scroll"
    );

    // Restore the original profile context.
    window.profileViewerPreviousProfileUserId =
        savedState.originalProfileUserId;

    window.profileViewerPreviousMobileView =
        savedState.originalMobileView;

    // Restore the viewer without reloading its comments.
    viewer.style.display = "flex";
    viewer.setAttribute("aria-hidden", "false");

    document.body.style.overflow = "hidden";

    window.profileViewerHistoryEntryActive = true;

    requestAnimationFrame(() => {
        if (viewerScroll) {
            viewerScroll.scrollTop = savedState.viewerScrollTop;
        }

        window.scrollTo({
            top: savedState.pageScrollY,
            left: 0,
            behavior: "instant"
        });
    });
}
/* =========================================================
   PATRIODX REELS
========================================================= */

window.patriodxReelsHistoryEntryActive = false;
window.patriodxReelsReturnScrollY = 0;
window.patriodxReelsActivePostId = null;
window.patriodxReelsObserver = null;
window.patriodxReelsSoundEnabled = false;
window.patriodxReelsPosts = [];

function closePATRIODXReels(options = {}) {
    const viewer = document.getElementById("patriodxReelsViewer");

    if (!viewer || viewer.getAttribute("aria-hidden") === "true") {
        return;
    }

    if (
        window.patriodxReelsHistoryEntryActive &&
        options.fromPopState !== true
    ) {
        history.back();
        return;
    }

    window.patriodxReelsHistoryEntryActive = false;

    if (window.patriodxReelsObserver) {
        window.patriodxReelsObserver.disconnect();
        window.patriodxReelsObserver = null;
    }

    viewer.querySelectorAll("video").forEach(video => {
        video.pause();
        video.removeAttribute("src");
        video.load();
    });

    viewer.setAttribute("aria-hidden", "true");
    viewer.classList.remove("is-loading");

    document.body.classList.remove("patriodx-reels-open");

    const track = document.getElementById("patriodxReelsTrack");

    if (track) {
        track.innerHTML = "";
        track.scrollTop = 0;
    }

    window.patriodxReelsActivePostId = null;
    window.patriodxReelsPosts = [];

       window.scrollTo({
        top: window.patriodxReelsReturnScrollY || 0,
        behavior: "instant"
    });

    // Re-observe feed videos so the visible background video can resume.
    if (typeof observePATRIODXFeedVideos === "function") {
        observePATRIODXFeedVideos(document);
    }
}
async function openPATRIODXReels(postId) {
   if (
    !postId ||
    typeof supabaseClient === "undefined" ||
    !supabaseClient
) {
    return;
}

    const viewer = document.getElementById("patriodxReelsViewer");
    const track = document.getElementById("patriodxReelsTrack");
    const loading = document.getElementById("patriodxReelsLoading");

    if (!viewer || !track) {
        console.error("PATRIODX Reels viewer elements are missing.");
        return;
    }

    if (viewer.getAttribute("aria-hidden") === "false") {
        return;
    }

    window.patriodxReelsReturnScrollY = window.scrollY;
    window.patriodxReelsActivePostId = postId;

    if (window.matchMedia("(max-width: 768px)").matches) {
        history.pushState(
            { patriodxReelsViewer: true },
            "",
            window.location.href
        );

        window.patriodxReelsHistoryEntryActive = true;
    }

    viewer.setAttribute("aria-hidden", "false");
    document.body.classList.add("patriodx-reels-open");
// Pause all background videos while Reels is active.
document.querySelectorAll("video").forEach(video => {
    if (!video.closest("#patriodxReelsViewer")) {
        video.pause();
    }
});
    if (loading) {
        loading.classList.add("is-visible");
    }

    track.innerHTML = "";

    try {
        const [
            { data: selectedPost, error: selectedError },
            { data: videoPosts, error: videosError }
        ] = await Promise.all([
            supabaseClient
                .from("posts")
                .select("*")
                .eq("id", postId)
                .single(),

            supabaseClient
                .from("posts")
                .select("*")
                .not("video_url", "is", null)
                .order("created_at", { ascending: false })
                .limit(100)
        ]);

        if (selectedError || !selectedPost) {
            throw selectedError || new Error("Video post not found.");
        }

        if (videosError) {
            throw videosError;
        }

// Keep the existing post/comments system pointed at this Reel.
window.currentProfileViewerPostData = selectedPost;
window.currentProfileViewerPostId = selectedPost.id;

        if (videosError) {
            throw videosError;
        }

        let posts = (videoPosts || []).filter(post =>
            post.video_url && post.video_url.trim() !== ""
        );

        if (!posts.some(post => String(post.id) === String(postId))) {
            posts.unshift(selectedPost);
        }

        const userIds = [
            ...new Set(posts.map(post => post.user_id).filter(Boolean))
        ];

        let profilesById = {};

        if (userIds.length) {
            const { data: profiles } = await supabaseClient
                .from("profiles")
                .select(
                    "id, username, display_name, avatar_url, is_verified"
                )
                .in("id", userIds);

            (profiles || []).forEach(profile => {
                profilesById[profile.id] = profile;
            });
        }

      window.patriodxReelsPosts = posts;

// Load Reel repost counts and the latest reposter.
const repostCountsByPostId = {};
const repostByPostId = {};

const { data: reelRepostRows, error: reelRepostError } =
    await supabaseClient
        .from("post_reposts")
        .select("post_id, user_id, created_at")
        .in("post_id", posts.map(post => post.id))
        .order("created_at", { ascending: false });

if (reelRepostError) {
    console.error("Could not load Reel reposts:", reelRepostError);
} else {
    (reelRepostRows || []).forEach(row => {
        const id = String(row.post_id);

        repostCountsByPostId[id] =
            (repostCountsByPostId[id] || 0) + 1;

        if (row.user_id && !repostByPostId[id]) {
            repostByPostId[id] = row.user_id;
        }
    });

    const reposterIds = [
        ...new Set(Object.values(repostByPostId))
    ].filter(id => !profilesById[id]);

    if (reposterIds.length) {
        const { data: reposterProfiles, error: reposterError } =
            await supabaseClient
                .from("profiles")
                .select("id, username")
                .in("id", reposterIds);

        if (reposterError) {
            console.error("Could not load reposter profiles:", reposterError);
        } else {
            (reposterProfiles || []).forEach(profile => {
                profilesById[profile.id] = profile;
            });
        }
    }
}

posts.forEach(post => {
            const profile = profilesById[post.user_id] || {};
            const username = profile.username || "patriodx_user";
            const displayName = profile.display_name || username;
            const avatar = profile.avatar_url ||
                "https://placehold.co/100x100?text=User";

            const item = document.createElement("article");
            item.className = "patriodx-reel-item";
            item.dataset.postId = post.id;

            const video = document.createElement("video");
            video.className = "patriodx-reel-video";
            video.src = post.video_url;
            video.playsInline = true;
            video.loop = true;
            video.preload =
                String(post.id) === String(postId) ? "auto" : "none";
            video.muted = !window.patriodxReelsSoundEnabled;

            const gradient = document.createElement("div");
            gradient.className = "patriodx-reel-gradient";

            const info = document.createElement("div");
            info.className = "patriodx-reel-info";

            const creator = document.createElement("a");
            creator.className = "patriodx-reel-creator";
            creator.href = "#";
            creator.dataset.profileUserId = post.user_id || "";

            const avatarImage = document.createElement("img");
            avatarImage.className = "patriodx-reel-avatar";
            avatarImage.src = avatar;
            avatarImage.alt = "";

            const creatorDetails = document.createElement("span");
            creatorDetails.className = "patriodx-reel-creator-details";

            const usernameElement = document.createElement("span");
            usernameElement.className = "patriodx-reel-username";
            usernameElement.textContent = "@" + username;

            const displayNameElement = document.createElement("span");
            displayNameElement.className = "patriodx-reel-display-name";
            displayNameElement.textContent = displayName;

            creatorDetails.append(usernameElement, displayNameElement);
            creator.append(avatarImage, creatorDetails);

            const caption = document.createElement("div");
            caption.className = "patriodx-reel-caption";
            caption.textContent = post.content || "";

            const reposterId = repostByPostId[String(post.id)];
            const reposterProfile = reposterId
                ? profilesById[reposterId]
                : null;

            if (reposterProfile?.username) {
                const attribution = document.createElement("div");
                attribution.className = "patriodx-reel-repost-label";
                attribution.textContent =
                    "Reposted by @" +
                    reposterProfile.username.replace(/^@/, "");

                info.appendChild(attribution);
            }

            info.append(creator, caption);

            const actions = document.createElement("div");
            actions.className = "patriodx-reel-actions";

            const likeButton = document.createElement("button");
            likeButton.type = "button";
            likeButton.className = "patriodx-reel-action social-like-button";
            likeButton.dataset.postId = post.id;
            likeButton.innerHTML =
                '<i data-lucide="heart"></i>' +
                '<span class="social-action-count" data-action-count="likes">' +
                formatPATRIODXCount(
                    Number(post.likes_count || post.like_count || 0)
                ) +
                '</span>' +
                '<span class="social-action-label">Like</span>';
likeButton.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    if (typeof likeSocialPost === "function") {
        likeSocialPost(post.id);
    }
});
            const commentButton = document.createElement("button");
            commentButton.type = "button";
            commentButton.className = "patriodx-reel-action";
            commentButton.dataset.postId = post.id;
            commentButton.innerHTML =
                '<i data-lucide="message-circle"></i>' +
                '<span class="social-action-count" data-action-count="comments">' +
                formatPATRIODXCount(Number(post.comments) || 0) +
                '</span>';

            commentButton.addEventListener("click", event => {
                event.preventDefault();
                event.stopPropagation();
                event.stopImmediatePropagation();

                if (typeof openPATRIODXComments === "function") {
                    openPATRIODXComments(post.id);
                }
            });

            const repostButton = document.createElement("button");
            repostButton.type = "button";
            repostButton.className =
    "patriodx-reel-action social-repost-button";
            repostButton.dataset.postRepostButton = "";
            repostButton.dataset.postId = post.id;
           repostButton.innerHTML =
                '<i data-lucide="repeat-2"></i><span class="social-repost-count">' +
                formatPATRIODXCount(
                    repostCountsByPostId[String(post.id)] || 0
                ) +
                '</span>';
            repostButton.addEventListener("click", event => {
                event.stopPropagation();

                if (typeof togglePostRepost === "function") {
                    togglePostRepost(post.id);
                }
            });

            const shareButton = document.createElement("button");
            shareButton.type = "button";
            shareButton.className = "patriodx-reel-action";
shareButton.innerHTML =
    '<i data-lucide="send"></i>';

            shareButton.addEventListener("click", event => {
                event.stopPropagation();

                if (typeof shareSocialPost === "function") {
                    shareSocialPost(post.id);
                }
            });

            actions.append(
                likeButton,
                commentButton,
                repostButton,
                shareButton
            );

            const soundButton = document.createElement("button");
            soundButton.type = "button";
            soundButton.className = "patriodx-reel-sound";
            soundButton.setAttribute("aria-label", "Toggle sound");
            soundButton.innerHTML = window.patriodxReelsSoundEnabled
                ? '<i data-lucide="volume-2"></i>'
                : '<i data-lucide="volume-x"></i>';

            soundButton.addEventListener("click", event => {
                event.stopPropagation();

                window.patriodxReelsSoundEnabled =
                    !window.patriodxReelsSoundEnabled;

                track.querySelectorAll("video").forEach(videoElement => {
                    videoElement.muted =
                        !window.patriodxReelsSoundEnabled;
                });

                track.querySelectorAll(".patriodx-reel-sound").forEach(button => {
                    button.setAttribute(
                        "aria-pressed",
                        String(window.patriodxReelsSoundEnabled)
                    );

                    button.innerHTML = window.patriodxReelsSoundEnabled
                        ? '<i data-lucide="volume-2"></i>'
                        : '<i data-lucide="volume-x"></i>';
                });

                if (window.lucide) {
                    window.lucide.createIcons();
                }
            });

            video.addEventListener("click", event => {
                event.stopPropagation();

                if (video.paused) {
                    video.play().catch(() => {});
                } else {
                    video.pause();
                }
            });

            item.append(
                video,
                gradient,
                info,
                actions,
                soundButton
            );

            track.appendChild(item);
        });

        if (window.lucide) {
            window.lucide.createIcons();
        }

        const selectedIndex = posts.findIndex(
            post => String(post.id) === String(postId)
        );

        const selectedItem = track.children[selectedIndex];

        if (selectedItem) {
            selectedItem.scrollIntoView({
                block: "start",
                behavior: "instant"
            });
        }

        const reelPostIds = posts.map(post => String(post.id));

        void updateSocialLikeButtons(reelPostIds).catch(error => {
            console.error("Could not initialize Reel Like states:", error);
        });

        void getSocialCountsBatch(reelPostIds)
            .then(countsMap => {
                track.querySelectorAll(
                    ".patriodx-reel-action[data-post-id]"
                ).forEach(button => {
                    const counts = countsMap.get(
                        String(button.dataset.postId)
                    );

                    if (!counts) return;

                    const count = button.querySelector("[data-action-count]");

                    if (!count) return;

                    if (count.dataset.actionCount === "likes") {
                        count.textContent = formatPATRIODXCount(counts.likes);
                    }

                    if (count.dataset.actionCount === "comments") {
                        count.textContent = formatPATRIODXCount(counts.comments);
                    }
                });
            })
            .catch(error => {
                console.error("Could not load Reel counts:", error);
            });

        setupPATRIODXReelsPlayback();

// Start the selected Reel immediately, muted for autoplay compatibility.
const selectedVideo = selectedItem?.querySelector("video");

if (selectedVideo) {
    selectedVideo.muted = !window.patriodxReelsSoundEnabled;
    selectedVideo.play().catch(error => {
        console.warn("Reels autoplay was prevented:", error);
    });
}
        if (typeof refreshPostRepostButtons === "function") {
            refreshPostRepostButtons(posts.map(post => post.id));
        }

    } catch (error) {
        console.error("PATRIODX Reels error:", error);

        closePATRIODXReels({
            fromPopState: true
        });

    } finally {
        if (loading) {
            loading.classList.remove("is-visible");
        }
    }
}


function setupPATRIODXReelsPlayback() {
    const track = document.getElementById("patriodxReelsTrack");

    if (!track) {
        return;
    }

    if (window.patriodxReelsObserver) {
        window.patriodxReelsObserver.disconnect();
    }

    window.patriodxReelsObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
            const video = entry.target.querySelector("video");

            if (!video) {
                return;
            }

            if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
                track.querySelectorAll("video").forEach(otherVideo => {
                    if (otherVideo !== video) {
                        otherVideo.pause();
                    }
                });

                video.muted = !window.patriodxReelsSoundEnabled;

                video.play().catch(() => {});
                window.patriodxReelsActivePostId =
                    entry.target.dataset.postId;

            } else {
                video.pause();
            }
        });
    }, {
        root: track,
        threshold: [0.25, 0.65, 0.9]
    });

    track.querySelectorAll(".patriodx-reel-item").forEach(item => {
        window.patriodxReelsObserver.observe(item);
    });
}


/* Open Reels when the actual video is clicked. */

document.addEventListener("click", event => {
    const video = event.target.closest("video");

    if (!video || video.closest("#patriodxReelsViewer")) {
        return;
    }

    const postCard = video.closest(
        "[data-post-view-id], [data-post-id]"
    );

    if (!postCard) {
        return;
    }

    const postId =
        postCard.dataset.postViewId ||
        postCard.dataset.postId;

    if (!postId) {
        return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();

    openPATRIODXReels(postId);

}, true);


/* Close Reels button. */

document.addEventListener("click", event => {
    if (event.target.closest("#patriodxReelsClose")) {
        closePATRIODXReels();
    }
});


/* Desktop keyboard navigation. */

document.addEventListener("keydown", event => {
    const viewer = document.getElementById("patriodxReelsViewer");

    if (!viewer || viewer.getAttribute("aria-hidden") !== "false") {
        return;
    }

    const track = document.getElementById("patriodxReelsTrack");

    if (event.key === "Escape") {
        closePATRIODXReels();
        return;
    }

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();

        const direction = event.key === "ArrowDown" ? 1 : -1;
        const items = [...track.querySelectorAll(".patriodx-reel-item")];

        const currentIndex = items.findIndex(item =>
            item.dataset.postId ===
            String(window.patriodxReelsActivePostId)
        );

        const nextItem = items[currentIndex + direction];

        if (nextItem) {
            nextItem.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        }
    }
});


/* Pause background feed videos while Reels is open. */

document.addEventListener("play", event => {
    const viewer = document.getElementById("patriodxReelsViewer");

    if (
        event.target instanceof HTMLVideoElement &&
        viewer &&
        viewer.getAttribute("aria-hidden") === "false" &&
        !event.target.closest("#patriodxReelsViewer")
    ) {
        event.target.pause();
    }
}, true);
function PATRIODXMobileProfileNavigationController(event) {

    if (!window.matchMedia("(max-width: 768px)").matches) {
        return false;
    }

    const viewer = document.getElementById("profilePostViewer");
    const commentsSheet = document.getElementById("patriodxCommentsSheet");
// Return from a comment author's profile to the preserved post viewer.
const commentProfileReturn =
    window.patriodxCommentProfileReturnState;

if (commentProfileReturn) {
    const viewer = document.getElementById("profilePostViewer");

    if (viewer) {
        const originalProfileUserId =
            commentProfileReturn.originalProfileUserId;

        const sourceSection =
            commentProfileReturn.sourceSection;

        // Restore the original page underneath the viewer.
        document.body.classList.remove("mobile-public-profile-view");

        viewedProfileUserId = null;

        if (sourceSection === "profile" && originalProfileUserId) {
            // Restore the original public profile.
            void loadPublicProfile(originalProfileUserId).then(() => {
                restoreCommentPostViewer(commentProfileReturn);
            });
        } else {
            navigatePATRIODX(sourceSection, {
                preserveHistory: true,
                preserveScroll: true
            });

            restoreCommentPostViewer(commentProfileReturn);
        }

        window.patriodxCommentProfileReturnState = null;

        return true;
    }
}
    const viewerOpen = Boolean(
        viewer &&
        viewer.getAttribute("aria-hidden") !== "true" &&
        getComputedStyle(viewer).display !== "none"
    );

    const commentsOpen = Boolean(
        commentsSheet &&
        commentsSheet.classList.contains("is-open")
    );

   // 1. Close comments before handling the post viewer.
if (commentsOpen) {
    if (typeof closePATRIODXComments === "function") {
        closePATRIODXComments({ fromPopState: true });
    }

    // Continue a pending navigation only after comments have closed.
    const afterCommentsBack =
        window.patriodxAfterCommentsBack;

    if (typeof afterCommentsBack === "function") {
        window.patriodxAfterCommentsBack = null;
        Promise.resolve(afterCommentsBack()).catch(error => {
            console.error(
                "[PATRIODX] Author profile navigation failed:",
                error
            );
        });
    }

    return true;
}
// 2. Close Reels after comments have closed.
const reelsViewer = document.getElementById(
    "patriodxReelsViewer"
);

const reelsOpen = Boolean(
    reelsViewer &&
    reelsViewer.getAttribute("aria-hidden") !== "true"
);

if (reelsOpen) {
    closePATRIODXReels({
        fromPopState: true
    });

    return true;
}
  // 3. First Back: close the post and restore its origin.
if (viewerOpen) {
    closeProfilePostViewer({
        restoreOrigin: true
    });

    return true;
}

    // 3. Second Back: leave the public profile.
    const isPublicProfile = Boolean(
        document.body.classList.contains("mobile-public-profile-view") ||
        viewedProfileUserId
    );

    if (!isPublicProfile) {
        return false;
    }

    const returnSection =
        window.patriodxPublicProfileReturnSection ||
        mobileProfileReturnSection;

   if (!returnSection) {
    return false;
}

    const conversationId =
        window.patriodxChatProfileReturnConversationId || null;

    const destination = conversationId
        ? "messaging"
        : returnSection;

    const returnScroll = Number(
        window.patriodxPublicProfileReturnScrollY ??
        mobileProfileReturnScrollY ??
        0
    );

    // Clear profile state before rendering the destination.
    document.body.classList.remove("mobile-public-profile-view");

    viewedProfileUserId = null;

    window.profileViewerPreviousProfileUserId = null;
    window.profileViewerPreviousMobileView = false;

    window.patriodxPublicProfileReturnSection = null;
    window.patriodxPublicProfileReturnScrollY = null;
    window.patriodxChatProfileReturnConversationId = null;

    mobileProfileReturnSection = "profile";
    mobileProfileReturnScrollY = 0;

    navigatePATRIODX(destination, {
        preserveHistory: true,
        preserveScroll: true
    });

    requestAnimationFrame(async function () {
        if (conversationId) {
            try {
                await openConversation(conversationId);
            } catch (error) {
                console.error(
                    "[PATRIODX BACK] Conversation restoration failed:",
                    error
                );
            }
              } else {
            window.scrollTo({
                top: returnScroll,
                left: 0,
                behavior: "instant"
            });
        }

        // Restore the original Search overlay after returning from a profile.
        if (window.patriodxSearchReturnState) {
            restorePATRIODXSearchState();
        }
    });

    return true;
}

/* =========================================================
   PATRIODX — DEDICATED MOBILE PROFILE BACK NAVIGATION
========================================================= */
function handleMobileProfileBack(event) {
    console.log("[BACK DEBUG] POPSTATE FIRED", {
        hash: window.location.hash,
        historyState: history.state,
        viewerVisible:
            document.getElementById("profilePostViewer")?.getAttribute("aria-hidden"),
        historyFlag: window.profileViewerHistoryEntryActive,
        mobileProfile:
            document.body.classList.contains("mobile-public-profile-view")
    });

    PATRIODXMobileProfileNavigationController(event);
}
// Register ONE Back handler.
window.addEventListener(
    "popstate",
    handleMobileProfileBack
);
/* =========================================================
   START NAVIGATION
========================================================= */

function startPATRIODXNavigation() {

    setupPATRIODXHeaderButtons();

    setupPATRIODXLinks();

    setupPATRIODXLogo();

    setupPATRIODXMobileMenu();
setupPATRIODXStoryViewer();
let startingPage =
    window.location.hash
        .replace("#", "")
        .trim();

// New logins and email-confirmation redirects
// should open Social by default.
if (!startingPage) {
    startingPage = "social";
}

if (startingPage === "ai") {
    startingPage = "patriodxAI";
}

if (!PATRIODX_PAGES.includes(startingPage)) {
    startingPage = "social";
}
    /* Initial display without adding history */

    const oldPushState =
        history.pushState;

    history.pushState =
        function() {};

    navigatePATRIODX(
        startingPage
    );

    history.pushState =
        oldPushState;
// Save the initial app page for browser Back navigation.
history.replaceState(
    { page: startingPage },
    "",
    window.location.href
);
}


if (
    document.readyState ===
    "loading"
) {

    document.addEventListener(
        "DOMContentLoaded",
        startPATRIODXNavigation,
        { once: true }
    );

} else {

    startPATRIODXNavigation();

}
/* =========================================================
   PATRIODX LANGUAGE SYSTEM
========================================================= */

const PATRIODX_TRANSLATIONS = {

    en: {
        search: "Search PATRIODX...",
        profile: "Profile",
        notifications: "Notifications",
        messages: "Messages",
        logout: "Logout",

        home: "Home",
        dashboard: "Dashboard",
        social: "Social",
        analytics: "Analytics",
        products: "Products",
        customers: "Customers",
        sales: "Sales",
        invoices: "Invoices",
        contact: "Contact",
        account: "Account",
        ai: "PATRIODX AI",

        language: "Language",

        welcome: "Welcome to PATRIODX",
        runBusiness: "Run your business. Grow your money.",
        connect: "Connect. Share. Grow.",

        notificationsTitle: "Notifications",
        messagesTitle: "Messages",
        profileTitle: "Profile",

        noNotifications: "No notifications yet",
        noPosts: "No posts yet",

        contactTitle: "Contact",
        quickLinks: "Quick Links",

        privacy: "Privacy Policy",
        terms: "Terms of Service",
connect: "Connect. Share. Grow.",
socialDescription: "Connect with customers and businesses, share updates and promote what you do.",
createPost: "Create a Post",
photo: "Photo",
video: "Video",
post: "Post",
latestPosts: "Latest Posts",
        main: "MAIN",
business: "BUSINESS",
grow: "GROW",
growWithPatriodx: "Grow with PATRIODX",
unlockTools: "Unlock more business tools.",
viewPlans: "View Plans",
        controlCenter: "PATRIODX • CONTROL CENTER",
runBusinessSmarter: "Run your business smarter.",
dashboardDescription: "Manage your products, customers, sales and invoices from one powerful business dashboard.",
manageProducts: "Manage Products",
viewAnalytics: "View Analytics",
quickActions: "QUICK ACTIONS",
getThingsDoneFaster: "Get things done faster.",

addProduct: "Add Product",
addInventoryItem: "Add something to your inventory",

addCustomer: "Add Customer",
addNewCustomer: "Add a new customer",

recordSale: "Record Sale",
recordTransaction: "Record a new transaction",

createInvoice: "Create Invoice",
sendInvoice: "Send a professional invoice",
findPeople: "Find People",
searchUsername: "Search username...",
patriodxProfile: "PATRIODX PROFILE",
yourProfile: "Your Profile",
buildYourIdentity: "Build your identity on PATRIODX.",

follow: "Follow",
posts: "Posts",
followers: "Followers",
following: "Following",

tellPeopleAboutYourself: "Tell people about yourself.",
editProfile: '<i data-lucide="pencil"></i> Edit Profile',
editYourProfile: "Edit Your Profile",
customizeProfile: "Customize how people see you on PATRIODX.",

username: "Username",
usernamePlaceholder: "username",
uniqueUsername: "Your unique PATRIODX username.",

displayName: "Display Name",
yourName: "Your name",

bio: "Bio",
bioPlaceholder: "Tell people about yourself...",

profilePicture: "Profile Picture",
saveProfile: "Save Profile",
cancel: "Cancel",

yourPosts: "Your Posts",
        allRights: "All rights reserved."
    },

    fr: {
        search: "Rechercher sur PATRIODX...",
        profile: "Profil",
        notifications: "Notifications",
        messages: "Messages",
        logout: "Déconnexion",

        home: "Accueil",
        dashboard: "Tableau de bord",
        social: "Social",
        analytics: "Analyses",
        products: "Produits",
        customers: "Clients",
        sales: "Ventes",
        invoices: "Factures",
        contact: "Contact",
        account: "Compte",
        ai: "PATRIODX IA",

        language: "Langue",

        welcome: "Bienvenue sur PATRIODX",
        runBusiness: "Gérez votre entreprise. Faites fructifier votre argent.",
        connect: "Connectez-vous. Partagez. Développez-vous.",

        notificationsTitle: "Notifications",
        messagesTitle: "Messages",
        profileTitle: "Profil",

        noNotifications: "Aucune notification pour le moment",
        noPosts: "Aucune publication pour le moment",

        contactTitle: "Contact",
        quickLinks: "Liens rapides",

        privacy: "Politique de confidentialité",
        terms: "Conditions d'utilisation",
connect: "Connectez-vous. Partagez. Développez-vous.",
socialDescription: "Connectez-vous avec des clients et des entreprises, partagez des actualités et faites la promotion de vos activités.",
createPost: "Créer une publication",
photo: "Photo",
video: "Vidéo",
post: "Publier",
latestPosts: "Dernières publications",
        main: "PRINCIPAL",
business: "ENTREPRISE",
grow: "DÉVELOPPEMENT",
growWithPatriodx: "Développez-vous avec PATRIODX",
unlockTools: "Débloquez plus d'outils professionnels.",
viewPlans: "Voir les offres",
        controlCenter: "PATRIODX • CENTRE DE CONTRÔLE",
runBusinessSmarter: "Gérez votre entreprise plus intelligemment.",
dashboardDescription: "Gérez vos produits, clients, ventes et factures depuis un puissant tableau de bord.",
manageProducts: "Gérer les produits",
viewAnalytics: "Voir les analyses",
quickActions: "ACTIONS RAPIDES",
getThingsDoneFaster: "Accomplissez vos tâches plus rapidement.",

addProduct: "Ajouter un produit",
addInventoryItem: "Ajoutez un élément à votre inventaire",

addCustomer: "Ajouter un client",
addNewCustomer: "Ajouter un nouveau client",

recordSale: "Enregistrer une vente",
recordTransaction: "Enregistrer une nouvelle transaction",

createInvoice: "Créer une facture",
sendInvoice: "Envoyer une facture professionnelle",
findPeople: '<i data-lucide="search"></i> Trouver des personnes',
searchUsername: "Rechercher un nom d'utilisateur...",
patriodxProfile: '<i data-lucide="user"></i> PROFIL PATRIODX',
yourProfile: "Votre profil",
buildYourIdentity: "Construisez votre identité sur PATRIODX.",

follow: "Suivre",
posts: "Publications",
followers: "Abonnés",
following: "Abonnements",

tellPeopleAboutYourself: "Parlez de vous aux autres.",
editProfile: '<i data-lucide="pencil"></i> Modifier le profil',

editYourProfile: "Modifier votre profil",
customizeProfile: "Personnalisez la façon dont les autres vous voient sur PATRIODX.",

username: "Nom d'utilisateur",
usernamePlaceholder: "nom d'utilisateur",
uniqueUsername: "Votre nom d'utilisateur PATRIODX unique.",

displayName: "Nom affiché",
yourName: "Votre nom",

bio: "Biographie",
bioPlaceholder: "Parlez de vous...",

profilePicture: "Photo de profil",
saveProfile: "Enregistrer le profil",
cancel: "Annuler",

yourPosts: "Vos publications",
        allRights: "Tous droits réservés."
    },

    es: {
        search: "Buscar en PATRIODX...",
        profile: "Perfil",
        notifications: "Notificaciones",
        messages: "Mensajes",
        logout: "Cerrar sesión",

        home: "Inicio",
        dashboard: "Panel",
        social: "Social",
        analytics: "Analítica",
        products: "Productos",
        customers: "Clientes",
        sales: "Ventas",
        invoices: "Facturas",
        contact: "Contacto",
        account: "Cuenta",
        ai: "PATRIODX IA",

        language: "Idioma",

        welcome: "Bienvenido a PATRIODX",
        runBusiness: "Administra tu negocio. Haz crecer tu dinero.",
        connect: "Conecta. Comparte. Crece.",

        notificationsTitle: "Notificaciones",
        messagesTitle: "Mensajes",
        profileTitle: "Perfil",

        noNotifications: "Aún no hay notificaciones",
        noPosts: "Aún no hay publicaciones",

        contactTitle: "Contacto",
        quickLinks: "Enlaces rápidos",

        privacy: "Política de privacidad",
        terms: "Términos de servicio",
connect: "Conecta. Comparte. Crece.",
socialDescription: "Conecta con clientes y empresas, comparte novedades y promociona lo que haces.",
createPost: "Crear una publicación",
photo: "Foto",
video: "Vídeo",
post: "Publicar",
latestPosts: "Últimas publicaciones",
        main: "PRINCIPAL",
business: "NEGOCIO",
grow: "CRECER",
growWithPatriodx: "Crece con PATRIODX",
unlockTools: "Desbloquea más herramientas empresariales.",
viewPlans: "Ver planes",
        controlCenter: "PATRIODX • CENTRO DE CONTROL",
runBusinessSmarter: "Gestiona tu negocio de forma más inteligente.",
dashboardDescription: "Gestiona tus productos, clientes, ventas y facturas desde un potente panel de control.",
manageProducts: "Gestionar productos",
viewAnalytics: "Ver analíticas",
quickActions: "ACCIONES RÁPIDAS",
getThingsDoneFaster: "Haz las cosas más rápido.",

addProduct: "Añadir producto",
addInventoryItem: "Añade algo a tu inventario",

addCustomer: "Añadir cliente",
addNewCustomer: "Añadir un nuevo cliente",

recordSale: "Registrar venta",
recordTransaction: "Registrar una nueva transacción",

createInvoice: "Crear factura",
sendInvoice: "Enviar una factura profesional",
findPeople: '<i data-lucide="search"></i> Buscar personas',

searchUsername: "Buscar nombre de usuario...",
patriodxProfile: '<i data-lucide="user"></i> PERFIL PATRIODX',
yourProfile: "Tu perfil",
buildYourIdentity: "Construye tu identidad en PATRIODX.",

follow: "Seguir",
posts: "Publicaciones",
followers: "Seguidores",
following: "Siguiendo",

tellPeopleAboutYourself: "Cuéntale a la gente sobre ti.",
editProfile: '<i data-lucide="pencil"></i> Editar perfil',

editYourProfile: "Editar tu perfil",
customizeProfile: "Personaliza cómo te ven las personas en PATRIODX.",

username: "Nombre de usuario",
usernamePlaceholder: "nombre de usuario",
uniqueUsername: "Tu nombre de usuario único de PATRIODX.",

displayName: "Nombre para mostrar",
yourName: "Tu nombre",

bio: "Biografía",
bioPlaceholder: "Cuéntale a la gente sobre ti...",

profilePicture: "Foto de perfil",
saveProfile: "Guardar perfil",
cancel: "Cancelar",

yourPosts: "Tus publicaciones",
        allRights: "Todos los derechos reservados."
    }

};


/* =========================================================
   CURRENT LANGUAGE
========================================================= */

let PATRIODX_CURRENT_LANGUAGE =
    localStorage.getItem(
        "patriodxLanguage"
    ) || "en";


/* =========================================================
   TRANSLATE ELEMENT
========================================================= */

function patriodxTranslateElement(
    element,
    language
) {

    if (!element) return;

    const key =
        element.dataset.i18n;

    if (!key) return;

    const translations =
        PATRIODX_TRANSLATIONS[language];

    if (!translations) return;

    if (
        Object.prototype.hasOwnProperty.call(
            translations,
            key
        )
    ) {

        element.textContent =
            translations[key];

    }

}


/* =========================================================
   APPLY TRANSLATIONS
========================================================= */

function applyPATRIODXLanguage(
    language
) {

    if (
        !PATRIODX_TRANSLATIONS[language]
    ) {

        language = "en";

    }


    PATRIODX_CURRENT_LANGUAGE =
        language;


    localStorage.setItem(
        "patriodxLanguage",
        language
    );


    document.documentElement.lang =
        language;


    const translations =
        PATRIODX_TRANSLATIONS[language];


    /* Elements using data-i18n */

    document
        .querySelectorAll(
            "[data-i18n]"
        )
        .forEach(element => {

            patriodxTranslateElement(
                element,
                language
            );

        });
document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
    const key = element.dataset.i18nPlaceholder;

    if (
        translations &&
        Object.prototype.hasOwnProperty.call(translations, key)
    ) {
        element.placeholder = translations[key];
    }
});

    /* Search placeholder */

    const searchInput =
        document.getElementById(
            "globalSearchInput"
        );

    if (searchInput) {

        searchInput.placeholder =
            translations.search;

    }


    /* Profile */

    const profileName =
        document.getElementById(
            "headerProfileName"
        );

    if (
        profileName &&
        (
            !profileName.textContent.trim() ||
            profileName.textContent.trim() === "Profile"
        )
    ) {

        profileName.textContent =
            translations.profile;

    }


    /* Language selector */

    const selector =
        document.getElementById(
            "languageSelector"
        );

    if (
        selector &&
        selector.value !== language
    ) {

        selector.value =
            language;

    }

}


/* =========================================================
   LANGUAGE SELECTOR
========================================================= */

function setupPATRIODXLanguageSelector() {

    const selector =
        document.getElementById(
            "languageSelector"
        );


    if (!selector) return;


    if (
        selector.dataset.languageReady ===
        "true"
    ) {
        return;
    }


    selector.dataset.languageReady =
        "true";


    selector.addEventListener(
        "change",
        function() {

            applyPATRIODXLanguage(
                this.value
            );

        }
    );


    applyPATRIODXLanguage(
        PATRIODX_CURRENT_LANGUAGE
    );

}


/* =========================================================
   START LANGUAGE SYSTEM
========================================================= */

if (
    document.readyState ===
    "loading"
) {

    document.addEventListener(
        "DOMContentLoaded",
        setupPATRIODXLanguageSelector,
        { once: true }
    );

} else {

    setupPATRIODXLanguageSelector();

}
// =========================================================
// PATRIODX BLUE CHECK VERIFICATION
// =========================================================
function showPATRIODXVerificationPlan() {

    return new Promise(function(resolve) {

        const overlay =
            document.createElement("div");

        overlay.className =
            "patriodx-confirm-overlay";

        overlay.innerHTML = `
            <div class="patriodx-confirm-modal">

                <h3>PATRIODX VERIFIED</h3>

                <p>
                    Choose your verification plan.
                </p>

                <div class="verification-plan-options">

                    <button
                        type="button"
                        class="verification-plan-option"
                        data-plan="1"
                    >
                        <strong>Monthly</strong>
                        <span>GHS 58.09</span>
                    </button>

                    <button
                        type="button"
                        class="verification-plan-option"
                        data-plan="2"
                    >
                        <strong>Yearly</strong>
                        <span>GHS 580.95</span>
                    </button>

                </div>

                <div class="patriodx-confirm-actions">

                    <button
                        type="button"
                        class="secondary-btn"
                        id="verificationCancelButton"
                    >
                        Cancel
                    </button>

                    <button
                        type="button"
                        id="verificationContinueButton"
                        class="primary-btn"
                        disabled
                    >
                        Continue
                    </button>

                </div>

            </div>
        `;

        document.body.appendChild(overlay);

        let selectedPlan = null;

        const options =
            overlay.querySelectorAll(
                ".verification-plan-option"
            );

        const continueButton =
            overlay.querySelector(
                "#verificationContinueButton"
            );

        const cancelButton =
            overlay.querySelector(
                "#verificationCancelButton"
            );

        options.forEach(function(option) {

            option.addEventListener(
                "click",
                function() {

                    options.forEach(function(item) {
                        item.classList.remove(
                            "selected"
                        );
                    });

                    option.classList.add(
                        "selected"
                    );

                    selectedPlan =
                        option.dataset.plan;

                    continueButton.disabled =
                        false;
                }
            );

        });

        cancelButton.addEventListener(
            "click",
            function() {

                overlay.remove();

                resolve(null);
            }
        );

        continueButton.addEventListener(
            "click",
            function() {

                overlay.remove();

                resolve(selectedPlan);
            }
        );

    });
}
// =========================================================
// PATRIODX INPUT MODAL
// =========================================================

function showPATRIODXInput(title, message) {

    return new Promise(function(resolve) {

        const overlay =
            document.createElement("div");

        overlay.className =
            "patriodx-confirm-overlay";

        overlay.innerHTML = `
            <div class="patriodx-confirm-modal">

                <h3>${title}</h3>

                <p>${message}</p>

                <input
                    type="text"
                    id="patriodxInputField"
                    class="patriodx-input"
                    autocomplete="off"
                >

                <div class="patriodx-confirm-actions">

                    <button
                        type="button"
                        class="secondary-btn"
                        id="patriodxInputCancel"
                    >
                        Cancel
                    </button>

                    <button
                        type="button"
                        class="primary-btn"
                        id="patriodxInputContinue"
                    >
                        Continue
                    </button>

                </div>

            </div>
        `;

        document.body.appendChild(overlay);

        const input =
            overlay.querySelector(
                "#patriodxInputField"
            );

        const cancel =
            overlay.querySelector(
                "#patriodxInputCancel"
            );

        const continueButton =
            overlay.querySelector(
                "#patriodxInputContinue"
            );

        input.focus();

        cancel.addEventListener(
            "click",
            function() {

                overlay.remove();

                resolve(null);
            }
        );

        continueButton.addEventListener(
            "click",
            function() {

                const value =
                    input.value.trim();

                overlay.remove();

                resolve(value || null);
            }
        );

        input.addEventListener(
            "keydown",
            function(event) {

                if (event.key === "Enter") {

                    continueButton.click();

                }

                if (event.key === "Escape") {

                    cancel.click();

                }

            }
        );

    });
}
async function startVerificationPlan() {

   if (!currentUser) {

    showPATRIODXToast(
        "Please log in before getting verified.",
        "warning"
    );

    return;
}
  const choice =
    await showPATRIODXVerificationPlan();

if (choice === null) {
    return;
}

    let plan;
if (choice.trim() === "1") {
    plan = "monthly";
} else if (choice.trim() === "2") {
    plan = "yearly";
} else {
    showPATRIODXToast(
        "Please enter 1 for Monthly or 2 for Yearly.",
        "warning"
    );
    return;
}
    try {

        const {
            data: {
                session
            }
        } = await supabaseClient.auth.getSession();

       if (!session || !session.access_token) {

    showPATRIODXToast(
        "Your login session has expired. Please log in again.",
        "warning"
    );

    return;
}

        const response = await fetch(
            "https://businessos-wine-eight.vercel.app/api/initialize-verification",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization":
                        `Bearer ${session.access_token}`
                },

                body: JSON.stringify({
                    plan: plan
                })
            }
        );

        const result = await response.json();

        console.log(
            "Verification initialization:",
            result
        );

        if (!response.ok || !result.status) {
            throw new Error(
                result.error ||
                "Unable to start verification payment."
            );
        }

        if (!result.authorization_url) {
            throw new Error(
                "Paystack did not return a checkout URL."
            );
        }

        window.location.href =
            result.authorization_url;

    } catch (error) {

       console.error(
    "PATRIODX VERIFICATION ERROR:",
    error
);

showPATRIODXToast(
    "Could not start verification. " +
    error.message,
    "error"
);
}
}

window.startVerificationPlan =
    startVerificationPlan;
if (typeof lucide !== "undefined") {
    lucide.createIcons();
}
/* =========================================================
   PATRIODX ROUTER INITIALIZATION
========================================================= */

window.addEventListener("hashchange", () => {

    let page =
        window.location.hash
            .replace("#", "")
            .trim();

    if (!page) {
        page = "home";
    }

    if (page === "ai") {
        page = "patriodxAI";
    }

navigatePATRIODX(page, {
    preserveHistory: true,
    preserveScroll: true
});
});

// PATRIODX ROUTER SYNC
/* =========================================================
   GLOBAL SEARCH
========================================================= */

let globalSearchTimer = null;
function getPATRIODXRecentSearches() {
    try {
        return JSON.parse(
            localStorage.getItem("patriodxRecentSearches") || "[]"
        );
    } catch {
        return [];
    }
}

function savePATRIODXRecentSearch(profile) {
    if (!profile?.id) return;

    let recent = getPATRIODXRecentSearches();

    recent = recent.filter(item => item.id !== profile.id);

    recent.unshift({
        id: profile.id,
        username: profile.username || "",
        display_name: profile.display_name || "",
        avatar_url: profile.avatar_url || ""
    });

    localStorage.setItem(
        "patriodxRecentSearches",
        JSON.stringify(recent.slice(0, 10))
    );
}
async function getGlobalSearchFollowStates(profiles) {
    if (!currentUser || !profiles || !profiles.length) {
        return new Set();
    }

    const profileIds = profiles
        .map(profile => profile.id)
        .filter(id => id && id !== currentUser.id);

    if (!profileIds.length) {
        return new Set();
    }

    const { data, error } = await supabaseClient
        .from("profile_follows")
        .select("following_id")
        .eq("follower_id", currentUser.id)
        .in("following_id", profileIds);

    if (error) {
        console.error(
            "Global search follow-status error:",
            error
        );

        throw error;
    }

    return new Set(
        (data || []).map(row => String(row.following_id))
    );
}
async function renderPATRIODXRecentSearches() {
    const results = document.getElementById("globalSearchResults");
    if (!results) return;
let recent = getPATRIODXRecentSearches();

if (recent.length) {
    const profileIds = recent
        .map(profile => profile.id)
        .filter(Boolean);

    const { data, error } = await supabaseClient
        .from("profiles")
       .select(`
    id,
    username,
    display_name,
    avatar_url,
    is_verified,
    is_owner,
    verification_expires_at
`)
        .in("id", profileIds);

    if (error) {
        console.error("Recent profile verification failed:", error);

        results.innerHTML = `
            <div class="global-search-empty">
                Recent searches could not be loaded.
            </div>
        `;
        return;
    }

    recent = data || [];

    localStorage.setItem(
        "patriodxRecentSearches",
        JSON.stringify(recent)
    );
}

    results.style.display = "block";

    if (!recent.length) {
        results.innerHTML = `
            <div class="global-search-empty">
                <strong>Recent</strong>
                <p>Your recent searches will appear here.</p>
            </div>
        `;
        return;
    }

let followingIds = new Set();

try {
    followingIds = await getGlobalSearchFollowStates(recent);
} catch (error) {
    console.error(
        "Recent-search follow status failed:",
        error
    );
}

results.innerHTML = `
    <div class="global-search-recent-heading">
        <strong>Recent</strong>
        <button type="button" id="clearPATRIODXRecentSearches">
            Clear all
        </button>
    </div>

    ${recent.map(profile => {
        const name =
            profile.display_name ||
            profile.username ||
            "PATRIODX User";

        const isFollowing = followingIds.has(
            String(profile.id)
        );

        const isOwnProfile =
            currentUser &&
            String(profile.id) === String(currentUser.id);

        return `
            <div
                class="global-search-result"
                data-global-search-profile="${escapeHTML(profile.id)}"
                role="button"
                tabindex="0"
            >
                <span class="global-search-result-avatar">
                    ${profile.avatar_url
                        ? `<img src="${escapeHTML(profile.avatar_url)}" alt="">`
                        : `<span>${escapeHTML(
                            name.charAt(0).toUpperCase()
                        )}</span>`
                    }
                </span>

                <span class="global-search-result-content">
                    <span class="global-search-result-name">
                        ${escapeHTML(name)}
                    </span>

                    <span class="global-search-result-username">
                        ${profile.username
                            ? "@" + escapeHTML(profile.username)
                            : ""
                        }
                    </span>
                </span>

                ${
                    !isOwnProfile
                        ? `
                            <button
                                type="button"
                                class="global-search-follow-button"
                                data-global-search-follow="${escapeHTML(profile.id)}"
                                data-following="${isFollowing}"
                                aria-label="${isFollowing ? "Unfollow" : "Follow"} ${escapeHTML(name)}"
                            >
                                <i data-lucide="${
                                    isFollowing
                                        ? "user-round-check"
                                        : "user-round-plus"
                                }"></i>
                            </button>
                        `
                        : ""
                }

                <button
                    type="button"
                    class="global-search-remove-recent"
                    data-remove-recent="${escapeHTML(profile.id)}"
                    aria-label="Remove recent search"
                >×</button>
            </div>
        `;
    }).join("")}
`;

if (typeof lucide !== "undefined") {
    lucide.createIcons();
}

    document.getElementById("clearPATRIODXRecentSearches")
        ?.addEventListener("click", () => {
            localStorage.removeItem("patriodxRecentSearches");
            renderPATRIODXRecentSearches();
        });

    results.querySelectorAll("[data-remove-recent]").forEach(button => {
        button.addEventListener("click", event => {
            event.stopPropagation();

            const id = button.dataset.removeRecent;

            const updated = getPATRIODXRecentSearches()
                .filter(profile => profile.id !== id);

            localStorage.setItem(
                "patriodxRecentSearches",
                JSON.stringify(updated)
            );

            renderPATRIODXRecentSearches();
        });
    });
}

function setupGlobalSearch() {
    const input = document.getElementById("globalSearchInput");
    const results = document.getElementById("globalSearchResults");
    const panel = document.getElementById("globalSearchPanel");

    if (!input || !results || !panel || input.dataset.ready === "true") {
        return;
    }

    input.dataset.ready = "true";
// Handle Follow / Unfollow and profile clicks in Search results.
results.addEventListener("click", async event => {
    const target = event.target instanceof Element
        ? event.target
        : null;

    if (!target) return;

    const followButton = target.closest(
        "[data-global-search-follow]"
    );

    if (followButton) {
        event.preventDefault();
        event.stopPropagation();

        if (followButton.disabled) return;

        const userId =
            followButton.dataset.globalSearchFollow;

        const wasFollowing =
            followButton.dataset.following === "true";

        const matchingButtons = Array.from(
            results.querySelectorAll(
                "[data-global-search-follow]"
            )
        ).filter(button =>
            button.dataset.globalSearchFollow === userId
        );

        matchingButtons.forEach(button => {
            button.disabled = true;
        });

        try {
            const success = wasFollowing
                ? await unfollowUser(userId, {
                    updateProfileUI: false
                })
                : await followUser(userId, {
                    updateProfileUI: false
                });

            if (!success) return;

            const isNowFollowing = !wasFollowing;

            matchingButtons.forEach(button => {
                button.dataset.following =
                    String(isNowFollowing);

                button.setAttribute(
                    "aria-label",
                    `${isNowFollowing ? "Unfollow" : "Follow"} user`
                );

                button.innerHTML = `
                    <i data-lucide="${
                        isNowFollowing
                            ? "user-round-check"
                            : "user-round-plus"
                    }"></i>
                `;
            });

            if (typeof lucide !== "undefined") {
                lucide.createIcons();
            }

        } catch (error) {
            console.error(
                "Global search follow action failed:",
                error
            );

            showPATRIODXToast(
                "Could not update follow status. Please try again.",
                "error"
            );

        } finally {
            matchingButtons.forEach(button => {
                button.disabled = false;
            });
        }

        return;
    }

    const row = target.closest(
        "[data-global-search-profile]"
    );

    if (row) {
        openGlobalSearchProfile(
            row.dataset.globalSearchProfile
        );
    }
});

// Allow keyboard users to open a search result.
results.addEventListener("keydown", event => {
    const target = event.target instanceof Element
        ? event.target
        : null;

    if (!target || target.closest("button")) return;

    const row = target.closest(
        '[data-global-search-profile][role="button"]'
    );

    if (!row) return;

    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();

        openGlobalSearchProfile(
            row.dataset.globalSearchProfile
        );
    }
});
    input.addEventListener("focus", () => {
        if (input.value.trim().length < 2) {
            renderPATRIODXRecentSearches();
        }
    });

    input.addEventListener("input", () => {
        const query = input.value.trim();

        clearTimeout(globalSearchTimer);

        if (query.length < 2) {
            renderPATRIODXRecentSearches();
            return;
        }

        results.style.display = "block";
        results.innerHTML = `
            <div class="global-search-empty">Searching...</div>
        `;

        globalSearchTimer = setTimeout(
            () => performGlobalSearch(query),
            300
        );
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && panel.style.display !== "none") {
            panel.style.display = "none";
            input.blur();
        }
    });
}
let patriodxGlobalPresenceChannel = null;
let patriodxGlobalPresenceUserId = null;
let patriodxGlobalPresenceState = {};

async function setupPATRIODXGlobalPresence() {
    if (!currentUser || !supabaseClient) return;

    const userId = String(currentUser.id);

    if (
        patriodxGlobalPresenceChannel &&
        patriodxGlobalPresenceUserId === userId
    ) {
        return;
    }

    if (patriodxGlobalPresenceChannel) {
        await supabaseClient.removeChannel(patriodxGlobalPresenceChannel);
        patriodxGlobalPresenceChannel = null;
    }

    patriodxGlobalPresenceUserId = userId;

    patriodxGlobalPresenceChannel = supabaseClient.channel(
        "patriodx-global-presence",
        {
            config: {
                presence: {
                    key: userId
                }
            }
        }
    );

    patriodxGlobalPresenceChannel.on(
        "presence",
        { event: "sync" },
        function() {
            patriodxGlobalPresenceState =
                patriodxGlobalPresenceChannel.presenceState();

            if (typeof renderPATRIODXActiveUsers === "function") {
                renderPATRIODXActiveUsers();
            }
        }
    );

    patriodxGlobalPresenceChannel.subscribe(async function(status) {
        if (status === "SUBSCRIBED") {
            await patriodxGlobalPresenceChannel.track({
                user_id: userId,
                online_at: new Date().toISOString()
            });

            patriodxGlobalPresenceState =
                patriodxGlobalPresenceChannel.presenceState();
        }
    });
}

async function renderPATRIODXActiveUsers() {
    const container = document.getElementById("patriodxDiscoveryActiveUsers");

    if (!container || !currentUser) return;

    if (!patriodxGlobalPresenceChannel) {
        container.innerHTML =
            '<p class="patriodx-discovery-muted">Connecting to active users...</p>';
        return;
    }

    const presence = patriodxGlobalPresenceChannel.presenceState();
    const activeIds = Object.keys(presence)
        .filter(id => String(id) !== String(currentUser.id));

    if (!activeIds.length) {
        container.innerHTML =
            '<p class="patriodx-discovery-muted">No other users are online right now.</p>';
        return;
    }

    try {
        const { data, error } = await supabaseClient
            .from("profiles")
            .select("id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at")
            .in("id", activeIds);

        if (error) throw error;

        container.innerHTML = (data || []).map(profile => {
            const name = profile.display_name || profile.username || "PATRIODX User";
            const avatar = profile.avatar_url
                ? `<img src="${safe(profile.avatar_url)}" alt="">`
                : `<span>${escapeHTML(name.charAt(0).toUpperCase())}</span>`;

            return `
                <button type="button"
                    class="patriodx-active-user"
                    data-discovery-profile="${escapeHTML(profile.id)}">
                    <span class="patriodx-discovery-avatar">
                        ${avatar}
                        <span class="patriodx-online-indicator"></span>
                    </span>
                    <span>${escapeHTML(name)}</span>
                </button>
            `;
        }).join("") || '<p class="patriodx-discovery-muted">No other users are online right now.</p>';

        if (typeof lucide !== "undefined") lucide.createIcons();
    } catch (error) {
        console.error("Active users loading error:", error);
        container.innerHTML =
            '<p class="patriodx-discovery-muted">Active users could not be loaded.</p>';
    }
}
async function renderPATRIODXSearchDiscovery() {
    const panel = document.getElementById("globalSearchPanel");
    const results = document.getElementById("globalSearchResults");

    if (!panel || !results || !currentUser) return;

    let discovery = document.getElementById("patriodxSearchDiscovery");

    if (!discovery) {
        discovery = document.createElement("div");
        discovery.id = "patriodxSearchDiscovery";
        discovery.className = "patriodx-search-discovery";
        results.parentNode.insertBefore(discovery, results);
    }

    discovery.innerHTML = `
        <div class="patriodx-discovery-tabs" role="tablist">
            <button type="button"
                class="patriodx-discovery-tab is-active"
                data-discovery-tab="discover"
                role="tab"
                aria-selected="true">
                Discover
            </button>

            <button type="button"
                class="patriodx-discovery-tab"
                data-discovery-tab="trending"
                role="tab"
                aria-selected="false">
                Trending Posts
            </button>

            <button type="button"
                class="patriodx-discovery-tab"
                data-discovery-tab="people"
                role="tab"
                aria-selected="false">
                People
            </button>

            <button type="button"
                class="patriodx-discovery-tab"
                data-discovery-tab="explore"
                role="tab"
                aria-selected="false">
                Explore
            </button>
        </div>

        <div class="patriodx-discovery-tab-panels">

            <section class="patriodx-discovery-tab-panel is-active"
                data-discovery-panel="discover"
                role="tabpanel">

                <div id="patriodxDiscoverGrid"
                    class="patriodx-discovery-grid">
                    <span class="patriodx-discovery-loading">
                        Loading...
                    </span>
                </div>

                <div id="patriodxDiscoverTrending"
                    class="patriodx-discovery-trending-row">
                </div>

                <div id="patriodxDiscoverPeople"
                    class="patriodx-discovery-people-row">
                </div>

                <div id="patriodxDiscoverMoreGrid"
                    class="patriodx-discovery-grid">
                </div>

            </section>

            <section class="patriodx-discovery-tab-panel"
                data-discovery-panel="trending"
                role="tabpanel"
                hidden>

                <div id="patriodxTrendingPosts"
                    class="patriodx-discovery-trending-grid">
                    <span class="patriodx-discovery-loading">
                        Loading...
                    </span>
                </div>

            </section>

            <section class="patriodx-discovery-tab-panel"
                data-discovery-panel="people"
                role="tabpanel"
                hidden>

                <div id="patriodxDiscoveryPeople"
                    class="patriodx-discovery-people">
                    <span class="patriodx-discovery-loading">
                        Loading...
                    </span>
                </div>

            </section>

            <section class="patriodx-discovery-tab-panel"
                data-discovery-panel="explore"
                role="tabpanel"
                hidden>

                <div id="patriodxDiscoveryPosts"
                    class="patriodx-discovery-explore-grid">
                    <span class="patriodx-discovery-loading">
                        Loading...
                    </span>
                </div>

            </section>

        </div>
    `;

    // TAB SWITCHING
    if (discovery.dataset.tabsReady !== "true") {
        discovery.dataset.tabsReady = "true";

        discovery.addEventListener("click", function(event) {
            const tab = event.target.closest("[data-discovery-tab]");

            if (!tab || !discovery.contains(tab)) return;

            const selectedTab = tab.dataset.discoveryTab;

            discovery.querySelectorAll("[data-discovery-tab]")
                .forEach(button => {
                    const active =
                        button.dataset.discoveryTab === selectedTab;

                    button.classList.toggle("is-active", active);
                    button.setAttribute(
                        "aria-selected",
                        active ? "true" : "false"
                    );
                });

            discovery.querySelectorAll("[data-discovery-panel]")
                .forEach(section => {
                    const active =
                        section.dataset.discoveryPanel === selectedTab;

                    section.classList.toggle("is-active", active);
                    section.hidden = !active;
                });
        });
    }

    const discoverGrid =
        document.getElementById("patriodxDiscoverGrid");

    const discoverMoreGrid =
        document.getElementById("patriodxDiscoverMoreGrid");

    const trendingRow =
        document.getElementById("patriodxDiscoverTrending");

    const discoverPeople =
        document.getElementById("patriodxDiscoverPeople");

    const peopleContainer =
        document.getElementById("patriodxDiscoveryPeople");

    const exploreContainer =
        document.getElementById("patriodxDiscoveryPosts");

    const trendingContainer =
        document.getElementById("patriodxTrendingPosts");

    // LOAD REAL POSTS
    try {
        const { data: posts, error } = await supabaseClient
            .from("posts")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(60);

        if (error) throw error;

        const imagePosts = (posts || []).map(post => {
            const media = post.media_url ||
                post.image_url ||
                post.image ||
                post.media;

            const mediaUrl = typeof media === "string"
                ? media
                : Array.isArray(media)
                    ? media[0]
                    : "";

            return { post, mediaUrl };
        }).filter(item =>
            item.mediaUrl &&
            typeof item.mediaUrl === "string" &&
            /^https?:\/\//i.test(item.mediaUrl)
        );

        let countsMap = new Map();

        try {
            countsMap = await getSocialCountsBatch(
                imagePosts.map(item => item.post.id)
            );
        } catch (countError) {
            console.warn(
                "Could not load discovery engagement counts:",
                countError
            );
        }

        const renderPostTile = (item, showCount = false) => {
            const post = item.post;
            const counts = countsMap.get(String(post.id));

            return `
                <button type="button"
    class="patriodx-discovery-post"
    data-discovery-post="${escapeHTML(post.id)}"
    data-post-view-id="${escapeHTML(post.id)}"
    aria-label="Open post">

                    <img
                        src="${safe(item.mediaUrl)}"
                        alt=""
                        loading="lazy">

                    ${showCount ? `
                        <span class="patriodx-discovery-post-count">
                            <i data-lucide="heart"></i>
                            ${Number(counts?.likes || 0).toLocaleString()}
                        </span>
                    ` : ""}

                </button>
            `;
        };

        // TRENDING POSTS: ranked by engagement
        const trendingPosts = [...imagePosts].sort((a, b) => {
            const aCounts = countsMap.get(String(a.post.id));
            const bCounts = countsMap.get(String(b.post.id));

            const aScore =
                Number(aCounts?.likes || 0) +
                Number(aCounts?.comments || 0) * 2;

            const bScore =
                Number(bCounts?.likes || 0) +
                Number(bCounts?.comments || 0) * 2;

            return bScore - aScore;
        });

        // DISCOVER: recommended recent posts
        if (discoverGrid) {
            discoverGrid.innerHTML = imagePosts.length
                ? imagePosts.slice(0, 6)
                    .map(item => renderPostTile(item, true))
                    .join("")
                : `<p class="patriodx-discovery-muted">No posts available yet.</p>`;
        }

        // DISCOVER: trending preview row
        if (trendingRow) {
            trendingRow.innerHTML = trendingPosts.length
                ? trendingPosts.slice(0, 4)
                    .map(item => renderPostTile(item, true))
                    .join("")
                : "";
        }

        // DISCOVER: additional post previews
        if (discoverMoreGrid) {
            discoverMoreGrid.innerHTML = imagePosts.length > 6
                ? imagePosts.slice(6, 18)
                    .map(item => renderPostTile(item, true))
                    .join("")
                : "";
        }

        // TRENDING POSTS TAB
        if (trendingContainer) {
            trendingContainer.innerHTML = trendingPosts.length
                ? trendingPosts
                    .slice(0, 24)
                    .map(item => renderPostTile(item, true))
                    .join("")
                : `<p class="patriodx-discovery-muted">No trending posts yet.</p>`;
        }

        // EXPLORE: complete image grid
        if (exploreContainer) {
            exploreContainer.innerHTML = imagePosts.length
                ? imagePosts
                    .map(item => renderPostTile(item))
                    .join("")
                : `<p class="patriodx-discovery-muted">No photos to explore yet.</p>`;
        }

    } catch (error) {
        console.error("Search discovery posts error:", error);

        [
            discoverGrid,
            trendingRow,
            discoverMoreGrid,
            trendingContainer,
            exploreContainer
        ].forEach(container => {
            if (container) {
                container.innerHTML = `
                    <p class="patriodx-discovery-muted">
                        Posts could not be loaded.
                    </p>
                `;
            }
        });
    }

    // LOAD PEOPLE TO FOLLOW
    try {
        const { data: profiles, error } = await supabaseClient
            .from("profiles")
            .select(
                "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
            )
            .neq("id", currentUser.id)
            .limit(30);

        if (error) throw error;

        const candidates = profiles || [];

        let following = new Set();

        try {
            following = await getGlobalSearchFollowStates(candidates);
        } catch (error) {
            console.warn("Could not load follow states:", error);
        }

        const suggestions = candidates.filter(profile =>
            !following.has(String(profile.id))
        ).slice(0, 12);

        const renderPerson = profile => {
            const name =
                profile.display_name ||
                profile.username ||
                "PATRIODX User";

            const avatar = profile.avatar_url
                ? `<img src="${safe(profile.avatar_url)}" alt="" loading="lazy">`
                : `<span>${escapeHTML(name.charAt(0).toUpperCase())}</span>`;

            const badge =
                typeof getPATRIODXBadge === "function"
                    ? getPATRIODXBadge(profile)
                    : "";

            return `
                <article class="patriodx-discovery-person">

                    <button type="button"
                        class="patriodx-discovery-person-profile"
                        data-discovery-profile="${escapeHTML(profile.id)}">

                        <span class="patriodx-discovery-avatar">
                            ${avatar}
                        </span>

                        <strong>
                            ${escapeHTML(name)}
                            ${badge}
                        </strong>

                        <small>
                            ${escapeHTML(
                                profile.username
                                    ? "@" + profile.username
                                    : ""
                            )}
                        </small>

                    </button>

                    <button type="button"
                        class="global-search-follow-button"
                        data-global-search-follow="${escapeHTML(profile.id)}"
                        data-following="false"
                        aria-label="Follow ${escapeHTML(name)}">

                        <i data-lucide="user-round-plus"></i>

                    </button>

                </article>
            `;
        };

        const peopleHTML = suggestions.length
            ? suggestions.map(renderPerson).join("")
            : `<p class="patriodx-discovery-muted">No suggestions available.</p>`;

        if (peopleContainer) {
            peopleContainer.innerHTML = peopleHTML;
        }

        if (discoverPeople) {
            discoverPeople.innerHTML = suggestions
                .slice(0, 6)
                .map(renderPerson)
                .join("");
        }

    } catch (error) {
        console.error("Search discovery profiles error:", error);

        if (peopleContainer) {
            peopleContainer.innerHTML =
                `<p class="patriodx-discovery-muted">People could not be loaded.</p>`;
        }
    }

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
// =========================================================
// PATRIODX — SEARCH POSTS BY EXACT HASHTAG
// =========================================================

async function performPATRIODXHashtagSearch(tag, results) {

    const escapedTag = tag.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
    );

    const exactHashtag = new RegExp(
        `(^|[^\\p{L}\\p{N}_])#${escapedTag}(?![\\p{L}\\p{N}_])`,
        "iu"
    );

    const { data: posts, error } = await supabaseClient
        .from("posts")
        .select("*")
        .ilike("content", `%#${tag}%`)
        .order("created_at", { ascending: false })
        .limit(100);

    if (error) {
        console.error("Hashtag search failed:", error);

        results.innerHTML = `
            <div class="global-search-empty">
                Could not search this hashtag. Please try again.
            </div>
        `;

        return;
    }

    const matchingPosts = (posts || []).filter(post =>
        exactHashtag.test(post.content || "")
    );

    if (!matchingPosts.length) {
        results.innerHTML = `
            <div class="global-search-empty">
                No posts found for #${safe(tag)}.
            </div>
        `;

        return;
    }

    const userIds = [
        ...new Set(matchingPosts.map(post => post.user_id))
    ].filter(Boolean);

    const { data: profiles, error: profileError } =
        await supabaseClient
            .from("profiles")
            .select("id, username, display_name, avatar_url")
            .in("id", userIds);

    if (profileError) {
        console.error("Hashtag author loading failed:", profileError);
    }

    const profileMap = new Map(
        (profiles || []).map(profile => [
            String(profile.id),
            profile
        ])
    );

    results.innerHTML = `
        <div class="patriodx-hashtag-results-heading">
            <strong>#${safe(tag)}</strong>
            <span>${matchingPosts.length} posts</span>
        </div>

        ${matchingPosts.map(post => {

            const profile = profileMap.get(
                String(post.user_id)
            );

            const name =
                profile?.display_name ||
                profile?.username ||
                "PATRIODX User";

            const avatar = profile?.avatar_url
                ? `<img src="${safe(profile.avatar_url)}" alt="">`
                : `<span>${safe(name.charAt(0).toUpperCase())}</span>`;

            return `
                <article
                    class="global-search-result patriodx-hashtag-result"
                    data-discovery-post="${safe(post.id)}"
                    role="button"
                    tabindex="0"
                >

                    <span class="global-search-result-avatar">
                        ${avatar}
                    </span>

                    <span class="global-search-result-content">

                        <strong class="global-search-result-name">
                            ${safe(name)}
                        </strong>

                        <small class="global-search-result-username">
                            ${profile?.username
                                ? "@" + safe(profile.username)
                                : ""}
                        </small>

                        <span class="patriodx-hashtag-result-content">
                            ${renderClickableMentions(post.content || "")}
                        </span>

                    </span>

                </article>
            `;

        }).join("")}
    `;

    results.style.display = "block";

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }
}
async function performGlobalSearch(query) {

    const results =
        document.getElementById(
            "globalSearchResults"
        );

    if (!results || !currentUser) {
        return;
    }
const hashtagMatch = String(query)
    .trim()
    .match(/^#([\p{L}\p{N}_]{1,50})$/u);

if (hashtagMatch) {
    await performPATRIODXHashtagSearch(
        hashtagMatch[1],
        results
    );

    return;
}
    const cleanQuery =
        query.replace(/[%_]/g, "");

    const { data, error } =
        await supabaseClient
            .from("profiles")
          .select(
    "id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at"
)
            .or(
                `username.ilike.%${cleanQuery}%,display_name.ilike.%${cleanQuery}%`
            )
            .limit(8);

    if (error) {

        console.error(
            "Global search error:",
            error
        );

        results.innerHTML = `
            <div class="global-search-empty">
                Search failed. Please try again.
            </div>
        `;

        return;
    }


    if (!data || !data.length) {

        results.innerHTML = `
            <div class="global-search-empty">
                No people found for "${safe(query)}".
            </div>
        `;

        return;
    }

let followingIds;

try {
    followingIds = await getGlobalSearchFollowStates(data);
} catch (error) {
    results.innerHTML = `
        <div class="global-search-empty">
            Could not load follow status. Please try again.
        </div>
    `;
    return;
}

results.innerHTML = data.map(profile => {
    const name =
        profile.display_name ||
        profile.username ||
        "PATRIODX User";

    const username =
        profile.username
            ? "@" + profile.username
            : "";

    const avatar = profile.avatar_url
        ? `
            <img
                src="${safe(profile.avatar_url)}"
                alt=""
            >
        `
        : `
            <span>
                ${escapeHTML(name.charAt(0).toUpperCase())}
            </span>
        `;

    const isFollowing = followingIds.has(
        String(profile.id)
    );

    const isOwnProfile =
        String(profile.id) === String(currentUser.id);

    return `
        <div
            class="global-search-result"
            data-global-search-profile="${escapeHTML(profile.id)}"
            role="button"
            tabindex="0"
        >
            <span class="global-search-result-avatar">
                ${avatar}
            </span>

            <span class="global-search-result-content">
                <span class="global-search-result-name">
                    ${escapeHTML(name)}
                    ${
                        typeof getPATRIODXBadge === "function"
                            ? getPATRIODXBadge(profile)
                            : ""
                    }
                </span>

                <span class="global-search-result-username">
                    ${escapeHTML(username)}
                </span>
            </span>

            ${
                !isOwnProfile
                    ? `
                        <button
                            type="button"
                            class="global-search-follow-button"
                            data-global-search-follow="${escapeHTML(profile.id)}"
                            data-following="${isFollowing}"
                            aria-label="${isFollowing ? "Unfollow" : "Follow"} ${escapeHTML(name)}"
                        >
                            <i data-lucide="${
                                isFollowing
                                    ? "user-round-check"
                                    : "user-round-plus"
                            }"></i>
                        </button>
                    `
                    : ""
            }
        </div>
    `;
}).join("");

if (typeof lucide !== "undefined") {
    lucide.createIcons();
}


    results.style.display = "block";
}
async function openGlobalSearchProfile(profileId) {
    if (!profileId) return;

    const searchPanel =
        document.getElementById("globalSearchPanel");

    // Save the exact Search state before leaving it.
    capturePATRIODXSearchState();

    // Identify the page underneath the Search overlay.
    const searchOriginSection = window.location.hash
        .replace("#", "")
        .trim();

    const returnSection =
        searchOriginSection ||
        (typeof currentSection !== "undefined"
            ? currentSection
            : "home");

    const returnScroll =
        window.patriodxSearchBackgroundScrollY || 0;

    // Explicitly preserve the Search origin for public-profile navigation.
    mobileProfileReturnSection = returnSection;
    mobileProfileReturnScrollY = returnScroll;

    window.patriodxPublicProfileReturnSection =
        returnSection;

    window.patriodxPublicProfileReturnScrollY =
        returnScroll;

    window.patriodxChatProfileReturnConversationId = null;

    // Hide Search while the public profile is displayed.
    if (searchPanel) {
        searchPanel.style.display = "none";
    }

    unlockPATRIODXSearchBackground();

    try {
        const {
            data: searchedProfile,
            error: profileError
        } = await supabaseClient
            .from("profiles")
            .select("id, username, display_name, avatar_url")
            .eq("id", profileId)
            .single();

        if (profileError) throw profileError;

        if (
            searchedProfile &&
            typeof savePATRIODXRecentSearch === "function"
        ) {
            savePATRIODXRecentSearch(searchedProfile);
        }

        await loadPublicProfile(profileId);

    } catch (error) {
        console.error(
            "Could not open searched profile:",
            error
        );

        showPATRIODXToast(
            "Could not open this profile.",
            "error"
        );

        restorePATRIODXSearchState();
    }
}
document.addEventListener("click", async function(event) {
    const profileButton = event.target.closest("[data-discovery-profile]");
    if (profileButton) {
        const profileId = profileButton.getAttribute("data-discovery-profile");
        if (profileId) {
            await openGlobalSearchProfile(profileId);
        }
        return;
    }

const postButton = event.target.closest("[data-discovery-post]");

if (postButton) {
    const postId = postButton.getAttribute("data-discovery-post");

    try {
        const { data, error } = await supabaseClient
            .from("posts")
            .select("*")
            .eq("id", postId)
            .single();

        if (error) throw error;

        const { data: authorProfile } = await supabaseClient
            .from("profiles")
            .select("id, username, display_name, avatar_url, is_verified, is_owner, verification_expires_at")
            .eq("id", data.user_id)
            .maybeSingle();

        capturePATRIODXSearchState();

        const searchPanel = document.getElementById("globalSearchPanel");

        if (searchPanel) {
            searchPanel.style.display = "none";
        }

        unlockPATRIODXSearchBackground();

        if (typeof openProfilePostViewer === "function") {
            openProfilePostViewer({
                postId: data.id,
                imageUrl: data.image_url || data.media_url || data.image || "",
                videoUrl: data.video_url || "",
                author: authorProfile?.display_name ||
                    authorProfile?.username ||
                    "PATRIODX User",
                authorProfile: authorProfile || null,
                profileUserId: authorProfile?.id || data.user_id || null,
                caption: data.content || "",
                createdAt: data.created_at || null,
                sourceSection: "discover"
            });
        }
    } catch (error) {
        console.error("Could not open discovery post:", error);
        showPATRIODXToast("Could not open this post.", "error");
    }

    return;
}
});
setupGlobalSearch();
// Keep discovery visible before a query and hide it during active results.
(function setupPATRIODXDiscoveryVisibility() {
    const input = document.getElementById("globalSearchInput");

    if (!input || input.dataset.discoveryVisibilityReady === "true") {
        return;
    }

    input.dataset.discoveryVisibilityReady = "true";

function showRecentSearches() {
    const discovery = document.getElementById("patriodxSearchDiscovery");
    const results = document.getElementById("globalSearchResults");

    if (input.value.trim().length >= 2) return;

    if (discovery) {
        discovery.style.display = "none";
    }

    if (results) {
        results.style.display = "block";
    }

    if (typeof renderPATRIODXRecentSearches === "function") {
        renderPATRIODXRecentSearches();
    }
}

    input.addEventListener("focus", showRecentSearches);

    input.addEventListener("input", function() {
        const discovery = document.getElementById("patriodxSearchDiscovery");

        if (discovery) {
            discovery.style.display = "none";
        }
    });
})();

async function submitPATRIODXStory(event) {

    event.preventDefault();

    const fileInput =
        document.getElementById("storyMedia");

    const button =
        document.getElementById("postStoryButton");

   if (!fileInput || !fileInput.files.length) {

    showPATRIODXToast(
        "Please select a photo or video.",
        "warning"
    );

    return;
}


if (!currentUser) {

    showPATRIODXToast(
        "Please sign in again.",
        "warning"
    );

    return;
}


const file = fileInput.files[0];

const isImage =
    file.type.startsWith("image/");

const isVideo =
    file.type.startsWith("video/");


if (!isImage && !isVideo) {

    showPATRIODXToast(
        "Please select an image or video.",
        "warning"
    );

    return;
}


if (file.size > 50 * 1024 * 1024) {

    showPATRIODXToast(
        "Story files must be smaller than 50 MB.",
        "warning"
    );

    return;
}

    button.disabled = true;
    button.innerHTML =
        '<i data-lucide="loader-circle"></i> Posting...';

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    try {

        const extension =
            file.name.split(".").pop().toLowerCase();

        const filePath =
            `stories/${currentUser.id}/${crypto.randomUUID()}.${extension}`;

        const { error: uploadError } =
            await supabaseClient
                .storage
                .from("patriodx-media")
                .upload(
                    filePath,
                    file,
                    {
                        cacheControl: "3600",
                        upsert: false,
                        contentType: file.type
                    }
                );

        if (uploadError) {
            throw uploadError;
        }

        const { data: publicData } =
            supabaseClient
                .storage
                .from("patriodx-media")
                .getPublicUrl(filePath);

        const mediaUrl =
            publicData.publicUrl;

        const { error: storyError } =
            await supabaseClient
                .from("stories")
                .insert({
                    user_id: currentUser.id,
                    media_url: mediaUrl,
                    media_type: isImage
                        ? "image"
                        : "video"
                });

        if (storyError) {
            throw storyError;
        }

      showPATRIODXToast(
    "Story posted successfully.",
    "success"
);

        closeAddStoryModal();

        document.getElementById("addStoryForm")?.reset();

        const preview =
            document.getElementById("storyPreview");

        if (preview) {
            preview.style.display = "none";
            preview.innerHTML = "";
        }

               await loadSocialPosts();

        if (typeof loadPATRIODXStories === "function") {
            await loadPATRIODXStories();
    await setupPATRIODXGlobalPresence();
        }

    } catch (error) {

        console.error(
            "Story upload error:",
            error
        );

    showPATRIODXToast(
    error.message ||
    "Could not post your story.",
    "error"
);
    } finally {

        button.disabled = false;

        button.innerHTML =
            '<i data-lucide="send"></i> Post Story';

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }
}
// Register PATRIODX story submission.
const patriodxStoryForm =
    document.getElementById("addStoryForm");

if (
    patriodxStoryForm &&
    patriodxStoryForm.dataset.storySubmitReady !== "true"
) {
    patriodxStoryForm.dataset.storySubmitReady = "true";

    patriodxStoryForm.addEventListener(
        "submit",
        submitPATRIODXStory
    );
}
/* =========================================================
MOBILE CREATE SHEET — RELIABLE INITIALIZATION
========================================================= */
function setupMobileCreateSheet() {

    const createButton =
        document.getElementById("mobileCreateButton");

    const postButton =
        document.getElementById("createHubPostButton");

    const liveButton =
        document.getElementById("createHubLiveButton");

    if (
        createButton &&
        createButton.dataset.createReady !== "true"
    ) {
        createButton.dataset.createReady = "true";

        createButton.addEventListener("click", event => {
            event.preventDefault();

            const currentPage = PATRIODX_PAGES.find(page => {
                const element = document.getElementById(page);

                return element &&
                    window.getComputedStyle(element).display !== "none";
            }) || "social";

            window.patriodxCreateReturnPage =
                ["createHub", "createPost"].includes(currentPage)
                    ? "social"
                    : currentPage;

            navigatePATRIODX("createHub");
        });
    }

    if (postButton && postButton.dataset.createReady !== "true") {
        postButton.dataset.createReady = "true";

        postButton.addEventListener("click", () => {
            navigatePATRIODX("createPost");

            setTimeout(() => {
                document.getElementById("socialPostContent")
                    ?.focus({ preventScroll: true });
            }, 200);
        });
    }

    if (liveButton && liveButton.dataset.createReady !== "true") {
        liveButton.dataset.createReady = "true";

        liveButton.addEventListener("click", () => {
            navigatePATRIODX(
                window.patriodxCreateReturnPage || "social"
            );

            openGoLiveModal();
        });
    }

    const emptyCreateButton =
        document.getElementById("socialEmptyCreatePostButton");

    if (
        emptyCreateButton &&
        emptyCreateButton.dataset.createReady !== "true"
    ) {
        emptyCreateButton.dataset.createReady = "true";

        emptyCreateButton.addEventListener("click", () => {
            window.patriodxCreateReturnPage = "social";
            navigatePATRIODX("createPost");
        });
    }
}
/* =========================================================
MOBILE MORE BUTTON — OPEN EXISTING SIDEBAR
========================================================= */
function setupMobileMoreButton() {
    const moreButton = document.getElementById("mobileMoreButton");
    const sidebar = document.getElementById("patriodxSidebar");

    if (
        !moreButton ||
        !sidebar ||
        moreButton.dataset.moreReady === "true"
    ) {
        return;
    }

    moreButton.dataset.moreReady = "true";

    // Create a close button for the full-screen menu.
    let closeButton = sidebar.querySelector(".mobile-sidebar-close");

    if (!closeButton) {
        closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.className = "mobile-sidebar-close";
        closeButton.setAttribute("aria-label", "Close menu");
        closeButton.innerHTML = `
            <i data-lucide="x"></i>
            <span>Close</span>
        `;

        sidebar.insertBefore(closeButton, sidebar.firstChild);
    }

    function setMenuOpen(open) {
        sidebar.classList.toggle("mobile-open", open);
        document.body.classList.toggle("mobile-sidebar-open", open);

        moreButton.setAttribute("aria-expanded", String(open));

        if (open && typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }

    moreButton.addEventListener("click", event => {
        event.preventDefault();

        const isOpen = sidebar.classList.contains("mobile-open");
        setMenuOpen(!isOpen);
    });

    closeButton.addEventListener("click", () => {
        setMenuOpen(false);
    });

    // Close the menu after selecting a feature.
    sidebar.querySelectorAll(".sidebar-link").forEach(link => {
        link.addEventListener("click", () => {
            setMenuOpen(false);
        });
    });

    // Allow the phone's Escape key to close the menu.
    document.addEventListener("keydown", event => {
        if (
            event.key === "Escape" &&
            sidebar.classList.contains("mobile-open")
        ) {
            setMenuOpen(false);
        }
    });
}

/*

* The HTML for the Create sheet appears after script.js.
* Initialize after the complete document has been parsed.
  */
 function setupPATRIODXMobileActions() {
const createButton = document.getElementById("mobileCreateButton");
const moreButton = document.getElementById("mobileMoreButton");

console.log("PATRIODX mobile controls:", {
    createButton: !!createButton,
    moreButton: !!moreButton,
});

setupMobileCreateSheet();
setupMobileMoreButton();


}

if (document.readyState === "loading") {
document.addEventListener(
"DOMContentLoaded",
setupPATRIODXMobileActions,
{ once: true }
);
} else {
setupPATRIODXMobileActions();
}


/* =========================================================
   PATRIODX IN-SITE TOAST NOTIFICATIONS
========================================================= */

function showPATRIODXToast(message, type = "info") {

    let toast =
        document.getElementById("patriodxToast");

    if (!toast) {

        toast =
            document.createElement("div");

        toast.id = "patriodxToast";

        toast.innerHTML = `
            <span
                id="patriodxToastIcon"
                class="patriodx-toast-icon"
            ></span>

            <span
                id="patriodxToastMessage"
                class="patriodx-toast-message"
            ></span>
        `;

        document.body.appendChild(toast);
    }

    const icon =
        document.getElementById(
            "patriodxToastIcon"
        );

    const messageElement =
        document.getElementById(
            "patriodxToastMessage"
        );

    if (messageElement) {
        messageElement.textContent = message;
    }

    toast.className =
        "patriodx-toast " + type;

    if (icon) {

        const icons = {
            success: "check-circle",
            error: "circle-alert",
            warning: "triangle-alert",
            info: "info"
        };

        icon.innerHTML =
            `<i data-lucide="${icons[type] || "info"}"></i>`;
    }

    toast.classList.add("show");

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    clearTimeout(
        toast._hideTimer
    );

    toast._hideTimer =
        setTimeout(() => {

            toast.classList.remove("show");

        }, 3000);
}
const openProfileButton =
    document.getElementById("openProfileButton");

if (openProfileButton) {

    openProfileButton.addEventListener(
        "click",
        function() {

            const profileSection =
                document.getElementById("profile");

            if (profileSection) {

                profileSection.scrollIntoView({
                    behavior: "smooth",
                    block: "start"
                });

            }
        }
    );
}
/* =========================================================
PATRIODX — PUBLIC PROFILE POST VIEWER
========================================================= */
async function openProfilePostViewer(postData) {
    const viewer = document.getElementById("profilePostViewer");
    const mediaContainer = document.getElementById("profilePostViewerMedia");
    const authorContainer = document.getElementById("profilePostViewerAuthor");
    const captionContainer = document.getElementById("profilePostViewerCaption");
   const dateContainer =
    document.getElementById("profilePostViewerDate") ||
    window.patriodxViewerDateElement || null;
if (dateContainer) window.patriodxViewerDateElement = dateContainer;

    if (!viewer || !mediaContainer || !authorContainer ||
        !captionContainer || !dateContainer || !postData) {
        return;
    }

const postId = postData.postId;
if (!postId) return;

window.currentProfileViewerPostData = postData;

// Load the private, deduplicated aggregate view count.
const viewsElement = document.getElementById(
    "profilePostViewerViews"
);

if (viewsElement) {
    viewsElement.textContent = "Loading views...";

    if (!currentUser?.id) {
        viewsElement.textContent = "Sign in to count views";
    } else {
        supabaseClient
            .rpc("record_post_view", {
                p_post_id: postId
            })
            .then(({ data, error }) => {
                // Ignore results from a post that is no longer open.
                if (
                    String(postId) !==
                    String(window.currentProfileViewerPostId)
                ) {
                    return;
                }

                if (error) {
                    console.error(
                        "PATRIODX: Could not record post view:",
                        error
                    );

                    viewsElement.textContent = "Views unavailable";
                    return;
                }

                const totalViews = Number(data);

                viewsElement.textContent =
                    `${formatPATRIODXCount(totalViews)} ${
                        totalViews === 1 ? "view" : "views"
                    }`;
            })
            .catch(error => {
                console.error(
                    "PATRIODX: Post view request failed:",
                    error
                );

                if (
                    String(postId) ===
                    String(window.currentProfileViewerPostId)
                ) {
                    viewsElement.textContent = "Views unavailable";
                }
            });
    }
}
    // Prevent an older request from replacing a newer post.
    const requestId = (window.profileViewerRequestId || 0) + 1;
    window.profileViewerRequestId = requestId;

    window.currentProfileViewerPostId = postId;
// Connect the viewer Repost button to the currently open post.
const viewerRepostButton = document.getElementById(
    "profilePostViewerRepost"
);

if (viewerRepostButton) {
    viewerRepostButton.dataset.postId = String(postId);
}

// Load the current repost count and active state.
void refreshPostRepostButtons([postId]);
    // Clear the previous post before displaying the new one.
    mediaContainer.replaceChildren();
    authorContainer.replaceChildren();
    captionContainer.replaceChildren();

    mediaContainer.style.display = "";
   authorContainer.textContent =
    postData.author || "PATRIODX User";
    captionContainer.textContent = postData.caption || "";
// Preserve the actual page the user opened the post from.
if (viewer.style.display !== "flex") {
    const isMobile = window.matchMedia("(max-width: 768px)").matches;

    const publicProfileCard =
        document.getElementById("publicProfileCard");

    const publicProfilePosts =
        document.getElementById("publicProfilePostsContainer");

    const publicProfileIsVisible =
        (
            publicProfileCard &&
            getComputedStyle(publicProfileCard).display !== "none"
        ) ||
        (
            publicProfilePosts &&
            getComputedStyle(publicProfilePosts).display !== "none"
        );

   const activePage = window.location.hash
    .replace("#", "")
    .trim();

const sourceSection =
    postData.sourceSection ||
    window.location.hash.replace("#", "").trim() ||
    "social";

const isViewingPublicProfile =
    postData.isPublicProfilePost === true ||
    (
        sourceSection === "profile" &&
        Boolean(viewedProfileUserId) &&
        publicProfileIsVisible
    );
window.profileViewerPreviousSection = sourceSection;

window.profileViewerPreviousMobileView =
    isMobile && isViewingPublicProfile;

window.profileViewerPreviousProfileUserId =
    isViewingPublicProfile
        ? (
            postData.profileUserId ||
            viewedProfileUserId ||
            null
        )
        : null;
window.profileViewerPreviousOverflow =
    document.body.style.overflow;
}
// Give the mobile post viewer its own Back-history entry.
if (
    window.matchMedia("(max-width: 768px)").matches &&
    !window.profileViewerHistoryEntryActive
) {
    history.pushState(
        {
            ...(history.state || {}),
            patriodxPostViewer: true
        },
        "",
        window.location.href
    );

    window.profileViewerHistoryEntryActive = true;
}
// Display the viewer immediately.
viewer.style.display = "flex";
viewer.setAttribute("aria-hidden", "false");
// Begin loading post information and comments immediately.
void refreshProfilePostViewer(postId);
window.profileViewerSavedScrollY = window.scrollY;
document.body.style.overflow = "hidden";

// Start every newly opened post at the top.
const viewerScroll = viewer.querySelector(
    ".profile-post-viewer-scroll"
);

if (viewerScroll) {
    viewerScroll.scrollTop = 0;
}

if (window.matchMedia("(max-width: 768px)").matches) {
    document.body.classList.toggle(
        "mobile-public-profile-view",
        window.profileViewerPreviousMobileView === true
    );
}


// Display post media.
if (postData.imageUrl) {
    const image = document.createElement("img");
    image.src = postData.imageUrl;
    image.alt = "Post image";
    image.loading = "eager";
    mediaContainer.appendChild(image);
} else if (postData.videoUrl) {
    const video = document.createElement("video");
    video.src = postData.videoUrl;
    video.controls = true;
    video.playsInline = true;
    mediaContainer.appendChild(video);
} else {
    mediaContainer.style.display = "none";
}
// Reuse the author profile already loaded by the feed.
try {
    let profile = postData.authorProfile || null;

    // Only fetch the author if the feed did not provide it.
    if (!profile) {
        const { data: post, error: postError } =
            await supabaseClient
                .from("posts")
                .select("user_id")
                .eq("id", postId)
                .single();

        if (postError) throw postError;

        const { data: fetchedProfile, error: profileError } =
            await supabaseClient
                .from("profiles")
                .select(`
                    id,
                    username,
                    display_name,
                    avatar_url,
                    is_verified,
                    is_owner,
                    verification_expires_at
                `)
                .eq("id", post.user_id)
                .single();

        if (profileError) throw profileError;

        profile = fetchedProfile;
    }

        // Ignore results belonging to an older post.
        if (
            requestId !== window.profileViewerRequestId ||
            postId !== window.currentProfileViewerPostId
        ) {
            return;
        }

        const authorHeader = document.createElement("div");
        authorHeader.className = "profile-post-viewer-author-header";

        const avatar = document.createElement("img");
        avatar.className = "profile-post-viewer-author-avatar";
        avatar.src = profile.avatar_url || "assets/default-avatar.png";
        avatar.alt = "";

        avatar.onerror = function () {
            this.onerror = null;
            this.src = "assets/default-avatar.png";
        };

        const identity = document.createElement("div");
        identity.className = "profile-post-viewer-author-identity";

        const nameRow = document.createElement("div");
        nameRow.className = "profile-post-viewer-author-name-row";

        const displayName = document.createElement("strong");
        displayName.className = "profile-post-viewer-display-name";
        displayName.textContent =
            profile.display_name || profile.username || postData.author || "PATRIODX User";

        nameRow.appendChild(displayName);

        const badgeHTML = getPATRIODXBadge(profile);

        if (badgeHTML) {
            nameRow.insertAdjacentHTML("beforeend", badgeHTML);
        }

const username = document.createElement("span");
username.className = "profile-post-viewer-username";
username.textContent = profile.username
    ? `@${profile.username}`
    : "";

const authorMetaRow = document.createElement("div");
authorMetaRow.className = "profile-post-viewer-author-meta";

const postTimestamp =
    postData.createdAt ||
    postData.created_at ||
    null;

dateContainer.textContent = postTimestamp
    ? formatRelativeTime(postTimestamp)
    : (postData.date || "");

dateContainer.className = "profile-post-viewer-date";

authorMetaRow.append(username, dateContainer);
identity.append(nameRow, authorMetaRow);
authorHeader.append(avatar, identity);

const openAuthorProfile = async function (event) {
    event.preventDefault();
    event.stopPropagation();

    if (!profile?.id) return;

    window.patriodxAuthorProfileReturnPostData = postData;

    closeProfilePostViewer();

    await loadPublicProfile(profile.id);
};

        avatar.style.cursor = "pointer";
        avatar.setAttribute("role", "button");
        avatar.setAttribute("tabindex", "0");
        avatar.setAttribute("aria-label", "Open author's profile");

        identity.style.cursor = "pointer";
        identity.setAttribute("role", "button");
        identity.setAttribute("tabindex", "0");
        identity.setAttribute("aria-label", "Open author's profile");

        avatar.addEventListener("click", openAuthorProfile);
        identity.addEventListener("click", openAuthorProfile);

        [avatar, identity].forEach(element => {
            element.addEventListener("keydown", event => {
                if (event.key === "Enter" || event.key === " ") {
                    openAuthorProfile(event);
                }
            });
        });
// Add the post-options menu to the expanded viewer.
const menuActions = document.createElement("div");
menuActions.className = "social-post-menu-actions profile-viewer-menu-actions";

let viewerPost = postData.post || null;
if (!viewerPost) {
    const { data: row } = await supabaseClient.from("posts")
        .select("id, user_id, created_at, hide_like_count, hide_share_count, comments_enabled, is_pinned")
        .eq("id", postId).maybeSingle();
    viewerPost = row || {};
    if (requestId !== window.profileViewerRequestId ||
        postId !== window.currentProfileViewerPostId) return;
}
const isOwnViewerPost =
    viewerPost.user_id === currentUser?.id;

menuActions.innerHTML = `
    <button
        type="button"
        class="social-post-icon-button social-post-menu-toggle"
        onclick="toggleSocialPostMenu('${safe(postId)}', event)"
        aria-label="Post options"
        title="Post options"
        aria-expanded="false"
    >
        <i data-lucide="more-horizontal"></i>
    </button>

    <div class="social-post-dropdown profile-viewer-post-dropdown" hidden>

        <button
            type="button"
            class="social-post-menu-item"
            onclick="saveSocialPost('${safe(postId)}')"
        >
            <i data-lucide="bookmark"></i>
            <span>Save post</span>
        </button>

        ${
            isOwnViewerPost
                ? `
                    <button
                        type="button"
                        class="social-post-menu-item"
                        onclick="toggleSocialPostSetting('${safe(postId)}', 'hide_like_count', ${!viewerPost.hide_like_count})"
                    >
                        <i data-lucide="heart"></i>
                        <span>${viewerPost.hide_like_count ? "Show like count" : "Hide like count"}</span>
                    </button>

                    <button
                        type="button"
                        class="social-post-menu-item"
                        onclick="toggleSocialPostSetting('${safe(postId)}', 'hide_share_count', ${!viewerPost.hide_share_count})"
                    >
                        <i data-lucide="share-2"></i>
                        <span>${viewerPost.hide_share_count ? "Show share count" : "Hide share count"}</span>
                    </button>

                    <button
                        type="button"
                        class="social-post-menu-item"
                        onclick="toggleSocialPostSetting('${safe(postId)}', 'comments_enabled', ${viewerPost.comments_enabled === false})"
                    >
                        <i data-lucide="message-circle"></i>
                        <span>${viewerPost.comments_enabled === false ? "Turn on commenting" : "Turn off commenting"}</span>
                    </button>

                    <button
                        type="button"
                        class="social-post-menu-item"
                        onclick="editSocialPost('${safe(postId)}')"
                        ${Date.now() - new Date(viewerPost.created_at).getTime() > 15 * 60 * 1000 ? "disabled" : ""}
                    >
                        <i data-lucide="pencil"></i>
                        <span>Edit post</span>
                    </button>

                    <button
                        type="button"
                        class="social-post-menu-item"
                        onclick="toggleSocialPostSetting('${safe(postId)}', 'is_pinned', ${!viewerPost.is_pinned})"
                    >
                        <i data-lucide="pin"></i>
                        <span>${viewerPost.is_pinned ? "Unpin from profile" : "Pin to profile"}</span>
                    </button>

                    <button
                        type="button"
                        class="social-post-menu-item social-post-delete-item"
                        onclick="deleteSocialPost('${safe(postId)}')"
                    >
                        <i data-lucide="trash-2"></i>
                        <span>Delete post</span>
                    </button>
                `
                : `
                    <button
                        type="button"
                        class="social-post-menu-item"
                        onclick="reportSocialPost('${safe(postId)}')"
                    >
                        <i data-lucide="flag"></i>
                        <span>Report post</span>
                    </button>
                `
        }

    </div>
`;

authorHeader.appendChild(menuActions);
        authorContainer.replaceChildren(authorHeader);

        captionContainer.innerHTML =
            typeof renderClickableMentions === "function"
                ? renderClickableMentions(postData.caption || "")
                : "";

        if (window.lucide) {
            window.lucide.createIcons();
        }

    } catch (error) {
        console.error("PATRIODX: Could not load post author:", error);

        if (requestId === window.profileViewerRequestId) {
            authorContainer.textContent =
                postData.author || "PATRIODX User";
        }
    }

   if (requestId === window.profileViewerRequestId) {
    if (window.lucide) {
        window.lucide.createIcons();
    }
}
}
function closeProfilePostViewer(options = {}) {
    const viewer = document.getElementById("profilePostViewer");
    const mediaContainer = document.getElementById("profilePostViewerMedia");

    if (!viewer || viewer.getAttribute("aria-hidden") === "true") {
        return;
    }
const returningToPublicProfile =
    Boolean(window.profileViewerPreviousProfileUserId);
    const returningToSearch =
    window.profileViewerPreviousSection === "discover";
    // Invalidate pending requests
    window.profileViewerRequestId = (window.profileViewerRequestId || 0) + 1;
    window.currentProfileViewerPostId = null;

     // Remove focus before hiding the viewer from accessibility tools.
    if (viewer.contains(document.activeElement)) {
        document.activeElement.blur();
    }

    // Hide the viewer.
    viewer.style.display = "none";
    viewer.setAttribute("aria-hidden", "true");
    window.profileViewerHistoryEntryActive = false;

    // Restore overflow
    document.body.style.overflow = window.profileViewerPreviousOverflow || "";

    // Stop any playing video
    if (mediaContainer) {
        const video = mediaContainer.querySelector("video");
        if (video) {
            video.pause();
            video.removeAttribute("src");
            video.load();
        }
        mediaContainer.replaceChildren();
        mediaContainer.style.display = "";
    }

    // === RESTORE THE PUBLIC PROFILE CORRECTLY ===
    if (options.restoreOrigin === true) {
        const previousUserId = window.profileViewerPreviousProfileUserId;
        window.profileViewerPreviousProfileUserId = null;

        if (previousUserId) {
            viewedProfileUserId = previousUserId;

            // Make sure we are in public profile mode
            document.body.classList.add("mobile-public-profile-view");

          // Keep the entire own profile hidden while viewing another user's profile.
const ownProfileContent =
    document.getElementById("ownProfileContent");

if (ownProfileContent) {
    ownProfileContent.style.setProperty(
        "display",
        "none",
        "important"
    );
}
const ownProfilePostsContent =
    document.getElementById("ownProfilePostsContent");

if (ownProfilePostsContent) {
    ownProfilePostsContent.style.setProperty(
        "display",
        "none",
        "important"
    );
}
            // Hide "Your Profile" headings
            document.querySelectorAll("#profile > .section-heading").forEach(heading => {
                heading.style.display = "none";
            });

            // Hide Find People search
            document.getElementById("profileSearchForm")
                ?.closest(".profile-search-card")
                ?.style.setProperty("display", "none");

            // Show the public profile
            const publicCard = document.getElementById("publicProfileCard");
            const publicPosts = document.getElementById("publicProfilePostsContainer");

            if (publicCard) publicCard.style.setProperty("display", "block");
            if (publicPosts) publicPosts.style.setProperty("display", "block");

            // Navigate without destroying the public profile
            window.patriodxPreservePublicProfileOnNavigation = true;

            try {
                navigatePATRIODX("profile", {
                    preserveHistory: true,
                    preserveScroll: true
                });
            } finally {
                window.patriodxPreservePublicProfileOnNavigation = false;
            }
// Restore scroll position
requestAnimationFrame(() => {
    window.scrollTo({
        top: window.profileViewerSavedScrollY || 0,
        left: 0,
        behavior: "instant"
    });
});
        }
    }

    // Restore Search when returning from an Explore post.
    if (returningToSearch && options.restoreOrigin === true) {
        restorePATRIODXSearchState();
    }

   // Direct notification post viewers return to Notifications.
// Posts opened from a public profile must stay on that profile.
if (
    !returningToPublicProfile &&
    mobilePostViewerReturnSection === "notifications"
) {
    if (typeof navigatePATRIODX === "function") {
        navigatePATRIODX("notifications");
    }
}

mobilePostViewerReturnSection = "profile";
}
// Make the function explicitly available globally.
window.closeProfilePostViewer = closeProfilePostViewer;

// Handle post-viewer Back before other navigation handlers.
document.addEventListener("click", function (event) {
    const closeTarget = event.target.closest(
        ".profile-post-viewer-close, .profile-post-viewer-overlay"
    );

    if (!closeTarget) return;

    event.preventDefault();
    event.stopImmediatePropagation();

// Always prefer controlled close on mobile so comments can be handled first
if (window.matchMedia("(max-width: 768px)").matches) {
    // Let the popstate controller handle it cleanly
    if (window.profileViewerHistoryEntryActive) {
        history.back();
    } else {
        closeProfilePostViewer({ restoreOrigin: true });
    }
} else {
    closeProfilePostViewer({ restoreOrigin: true });
}
}, true);
/* Close the viewer with Escape */
document.addEventListener("keydown", function (event) {
if (event.key === "Escape") {
if (window.profileViewerHistoryEntryActive) {
    history.back();
} else {
    closeProfilePostViewer({ restoreOrigin: true });
}
}
});
// =========================================================
// PATRIODX — POST VIEWER COMMENTS CACHE
// =========================================================


async function getProfileViewerCommentsData(postId, forceRefresh = false) {
    const cached = profileViewerCommentsCache.get(postId);

    if (
        !forceRefresh &&
        cached &&
        Date.now() - cached.timestamp < 15000
    ) {
        return cached.data;
    }

    const request = (async () => {
        const { data: comments, error } = await supabaseClient
            .from("comments")
            .select("*")
            .eq("post_id", postId)
            .order("created_at", { ascending: true });

        if (error) throw error;

        const userIds = [
            ...new Set((comments || []).map(c => c.user_id).filter(Boolean))
        ];

        const commentIds = (comments || []).map(c => c.id);

        const [profileResult, likeResult] = await Promise.all([
            userIds.length
                ? supabaseClient
                    .from("profiles")
                    .select(`
                        id,
                        username,
                        display_name,
                        avatar_url,
                        is_verified,
                        is_owner,
                        verification_expires_at
                    `)
                    .in("id", userIds)
                : Promise.resolve({ data: [], error: null }),

            commentIds.length
                ? supabaseClient
                    .from("comment_likes")
                    .select("comment_id, user_id")
                    .in("comment_id", commentIds)
                : Promise.resolve({ data: [], error: null })
        ]);

        if (profileResult.error) throw profileResult.error;
        if (likeResult.error) throw likeResult.error;

        return {
            comments: comments || [],
            profiles: profileResult.data || [],
            commentLikes: likeResult.data || []
        };
    })();

    profileViewerCommentsCache.set(postId, {
        timestamp: Date.now(),
        data: request
    });

    try {
        const data = await request;

        profileViewerCommentsCache.set(postId, {
            timestamp: Date.now(),
            data: Promise.resolve(data)
        });

        return data;
    } catch (error) {
        profileViewerCommentsCache.delete(postId);
        throw error;
    }
}

// Preload comments before the user opens a post.
function preloadProfileViewerComments(postId) {
    if (!postId) return;

    void getProfileViewerCommentsData(postId).catch(error => {
        console.error("Could not preload post comments:", error);
    });
}
function invalidateProfileViewerCommentsCache(postId) {
    if (!postId) return;

    profileViewerCommentsCache.delete(postId);
}
/* =========================================================
   PATRIODX — PROFILE VIEWER INTERACTIONS
========================================================= */

async function refreshProfilePostViewer(postId, options = {}) {
    const likeCount = document.getElementById("profilePostViewerLikeCount");
    const likeButton = document.getElementById("profilePostViewerLike");
    const commentsContainer = document.getElementById("profilePostViewerComments");

   if (!commentsContainer) {
    console.error("PATRIODX: The comments container is missing.");
    return;
}
   if (!postId) {
    if (likeCount) {
        likeCount.textContent = "Likes unavailable";
    }

    commentsContainer.textContent = "Comments unavailable.";
    return false;
}

  const commentsRequestId =
    (window.profileViewerCommentsRequestId || 0) + 1;

window.profileViewerCommentsRequestId = commentsRequestId;

const viewerScrollContainer = document.querySelector(
    "#profilePostViewer .profile-post-viewer-scroll"
);

const viewerScrollState = options.commentsOnly
    ? capturePATRIODXCommentScroll(viewerScrollContainer)
    : null;

if (!options.commentsOnly) {
    commentsContainer.textContent = "Loading comments...";
}

const commentsRequest = getProfileViewerCommentsData(
    postId,
    options.forceRefresh === true
);
try {
    const stats = await getSocialCounts(postId);

    if (
        commentsRequestId !== window.profileViewerCommentsRequestId ||
        String(postId) !== String(window.currentProfileViewerPostId)
    ) {
        return false;
    }

    const likeActionCount = document.getElementById(
        "profilePostViewerLikeActionCount"
    );

    const commentActionCount = document.getElementById(
        "profilePostViewerCommentCount"
    );

    if (likeActionCount) {
        likeActionCount.textContent = formatPATRIODXCount(stats.likes);
    }

    if (commentActionCount) {
        commentActionCount.textContent = formatPATRIODXCount(stats.comments);
    }

    if (likeCount) {
        likeCount.textContent =
            `${formatPATRIODXCount(stats.likes)} ${stats.likes === 1 ? "like" : "likes"}`;
    }

    if (!options.commentsOnly && likeButton) {
        const liked = await hasLikedSocialPost(postId);

        if (
            commentsRequestId !== window.profileViewerCommentsRequestId ||
            String(postId) !== String(window.currentProfileViewerPostId)
        ) {
            return false;
        }

        likeButton.classList.toggle("liked", liked);
        likeButton.setAttribute(
            "aria-label",
            liked ? "Unlike post" : "Like post"
        );
        likeButton.title = liked ? "Unlike post" : "Like post";
    }

    if (window.lucide) {
        window.lucide.createIcons();
    }

} catch (error) {
    console.error("PATRIODX: Could not load post action counts:", error);

    const likeActionCount = document.getElementById(
        "profilePostViewerLikeActionCount"
    );

    const commentActionCount = document.getElementById(
        "profilePostViewerCommentCount"
    );

    if (likeActionCount) likeActionCount.textContent = "—";
    if (commentActionCount) commentActionCount.textContent = "—";

    if (likeCount) {
        likeCount.textContent = "Post counts could not be loaded.";
    }
}
try {
    const {
        comments,
        profiles,
        commentLikes
    } = await commentsRequest;

    // Ignore outdated responses if another post has been opened.
    if (
        commentsRequestId !== window.profileViewerCommentsRequestId ||
        String(postId) !== String(window.currentProfileViewerPostId)
    ) {
        return false;
    }

    commentsContainer.replaceChildren();
if (viewerScrollState) {
    restorePATRIODXCommentScroll(
        viewerScrollContainer,
        viewerScrollState
    );
}
    if (!comments || comments.length === 0) {
        commentsContainer.textContent = "No comments yet. Be the first!";
        return true;
    }

    const commentLikesById = new Map();

    commentLikes.forEach(item => {
        if (!commentLikesById.has(item.comment_id)) {
            commentLikesById.set(item.comment_id, []);
        }

        commentLikesById.get(item.comment_id).push(item);
    });

    const profileMap = new Map(
        profiles.map(profile => [profile.id, profile])
    );
const commentsById = new Map(
    comments.map(comment => [comment.id, comment])
);
        const commentsByParent = new Map();

        comments.forEach(comment => {
            const parentId = comment.parent_comment_id || null;

            if (!commentsByParent.has(parentId)) {
                commentsByParent.set(parentId, []);
            }

            commentsByParent.get(parentId).push(comment);
        });

        function renderComment(comment, isReply = false) {
            const profile = profileMap.get(comment.user_id);
            const isOwner = Boolean(
                currentUser && comment.user_id === currentUser.id
            );

          const author =
    profile?.display_name ||
    (isOwner
        ? currentUser?.user_metadata?.full_name ||
          currentUser?.user_metadata?.name
        : null) ||
    profile?.username ||
    "PATRIODX User";

const username =
    profile?.username ||
    (isOwner
        ? currentUser?.user_metadata?.user_name
        : null) ||
    "";

          const likesForComment =
    commentLikesById.get(comment.id) || [];

            const userLiked = Boolean(
                currentUser &&
                likesForComment.some(item => item.user_id === currentUser.id)
            );

            const row = document.createElement("div");
            row.className = isReply
                ? "social-comment social-comment-reply"
                : "social-comment";

            row.dataset.commentId = comment.id;

 const avatar = document.createElement("button");
avatar.type = "button";
avatar.className = "social-comment-avatar";
avatar.dataset.profileUserId = profile?.id || comment.user_id;
avatar.setAttribute("aria-label", `Open ${username || author}'s profile`);

const avatarUrl =
    profile?.avatar_url ||
    (isOwner
        ? currentUser?.user_metadata?.avatar_url ||
          currentUser?.user_metadata?.picture
        : null);

if (avatarUrl) {
    const image = document.createElement("img");
    image.src = avatarUrl;
    image.alt = author;
    image.loading = "lazy";
    avatar.appendChild(image);
} else {
    const initial = document.createElement("span");
    initial.textContent = author.charAt(0).toUpperCase();
    avatar.appendChild(initial);
}

const content = document.createElement("div");
content.className = "social-comment-content";

// Instagram-style comment header: username, time and likes.
const header = document.createElement("div");
header.className = "social-comment-header";

const usernameLink = document.createElement("button");
usernameLink.type = "button";
usernameLink.className = "social-comment-author-name";
usernameLink.textContent = `@${username || "user"}`;
usernameLink.dataset.profileUserId = profile?.id || comment.user_id;

const date = document.createElement("small");
date.className = "social-comment-date";
date.textContent = formatRelativeTime(comment.created_at);

const commentLikeButton = document.createElement("button");
commentLikeButton.type = "button";
commentLikeButton.className = "profile-comment-like-button";
commentLikeButton.dataset.commentId = comment.id;
commentLikeButton.textContent =
    `${userLiked ? "♥" : "♡"} ${likesForComment.length}`;

commentLikeButton.setAttribute(
    "aria-label",
    userLiked ? "Unlike comment" : "Like comment"
);

commentLikeButton.classList.toggle("liked", userLiked);

header.append(usernameLink, date, commentLikeButton);

const text = document.createElement("p");
text.className = "social-comment-text";
text.innerHTML = renderClickableMentions(comment.content || "");

let replyContext = null;

if (comment.parent_comment_id) {
    const parentComment = commentsById.get(comment.parent_comment_id);

    const parentProfile = parentComment
        ? profileMap.get(parentComment.user_id)
        : null;

    const parentUsername = parentProfile?.username;

    if (parentComment && parentUsername) {
        replyContext = document.createElement("div");
        replyContext.className = "social-comment-reply-context";

        const label = document.createElement("span");
        label.textContent = "Replying to ";

        const parentUsernameLink = document.createElement("button");
        parentUsernameLink.type = "button";
        parentUsernameLink.className = "social-comment-reply-username";
        parentUsernameLink.textContent = `@${parentUsername}`;
        parentUsernameLink.dataset.profileUserId =
            parentProfile.id || parentComment.user_id;

        replyContext.append(label, parentUsernameLink);
    }
}

content.appendChild(header);

if (replyContext) {
    content.append(replyContext, text);
} else {
    content.appendChild(text);
}

const actions = document.createElement("div");
actions.className = "social-comment-actions";

// Reply: available beneath every comment and reply.
const replyButton = document.createElement("button");
replyButton.type = "button";
replyButton.className = "profile-comment-reply-button";
replyButton.dataset.commentId = comment.id;
replyButton.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 17-5-5 5-5"></path><path d="M20 18v-2a4 4 0 0 0-4-4H4"></path></svg><span>Reply</span>';
replyButton.setAttribute(
    "aria-label",
    `Reply to ${username || author}`
);

actions.appendChild(replyButton);

// Delete: always available to the owner.
if (isOwner) {
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "profile-comment-delete-button";
    deleteButton.dataset.commentId = comment.id;
    deleteButton.innerHTML =
        '<i data-lucide="trash-2"></i><span>Delete</span>';
    deleteButton.setAttribute("aria-label", "Delete comment");
    deleteButton.title = "Delete";

    actions.appendChild(deleteButton);
}
            content.appendChild(actions);
            row.append(avatar, content);

            const replyForm = document.createElement("form");
            replyForm.className = "profile-comment-reply-form";
            replyForm.dataset.parentCommentId = comment.id;
            replyForm.hidden = true;

            const replyInput = document.createElement("input");
            replyInput.type = "text";
            replyInput.name = "reply";
            replyInput.maxLength = 2000;
            replyInput.placeholder = "Write a reply...";
            replyInput.required = true;

            const replySubmit = document.createElement("button");
            replySubmit.type = "submit";
            replySubmit.textContent = "Reply";

            replyForm.append(replyInput, replySubmit);
            row.appendChild(replyForm);

            const editForm = document.createElement("form");
            editForm.className = "profile-comment-edit-form";
            editForm.dataset.commentId = comment.id;
            editForm.hidden = true;

            const editInput = document.createElement("input");
            editInput.type = "text";
            editInput.name = "editedContent";
            editInput.maxLength = 2000;
            editInput.value = comment.content || "";
            editInput.required = true;

            const saveButton = document.createElement("button");
            saveButton.type = "submit";
            saveButton.textContent = "Save";

            const cancelButton = document.createElement("button");
            cancelButton.type = "button";
            cancelButton.textContent = "Cancel";
            cancelButton.className = "profile-comment-edit-cancel";

            editForm.append(editInput, saveButton, cancelButton);
            row.appendChild(editForm);

            return row;
        }
function appendCommentTree(
    comment,
    parentContainer = commentsContainer,
    depth = 0
) {
    // Each comment gets its own thread container.
    const thread = document.createElement("div");

    thread.className = "social-comment-thread";
    thread.dataset.commentId = comment.id;
    thread.dataset.depth = depth;

    // Render this comment or reply.
    const commentRow = renderComment(
        comment,
        depth > 0
    );

    thread.appendChild(commentRow);

    // Only retrieve replies belonging directly to this comment.
    const directReplies =
        commentsByParent.get(comment.id) || [];

    if (directReplies.length > 0) {

        const repliesToggle = document.createElement("button");

        repliesToggle.type = "button";
        repliesToggle.className = "social-comment-view-replies";

        repliesToggle.textContent =
            `View ${directReplies.length} ${
                directReplies.length === 1 ? "reply" : "replies"
            }`;

        repliesToggle.setAttribute("aria-expanded", "false");

        const repliesContainer = document.createElement("div");

        repliesContainer.className = "social-comment-replies";
        repliesContainer.hidden = true;

        // Recursively render replies beneath their actual parent.
        directReplies.forEach(reply => {
            appendCommentTree(
                reply,
                repliesContainer,
                depth + 1
            );
        });

        repliesToggle.addEventListener("click", function () {

            const expanded = !repliesContainer.hidden;

            repliesContainer.hidden = expanded;

            repliesToggle.setAttribute(
                "aria-expanded",
                String(!expanded)
            );

            repliesToggle.textContent = expanded
                ? `View ${directReplies.length} ${
                    directReplies.length === 1 ? "reply" : "replies"
                  }`
                : "Hide replies";
        });

        thread.append(
            repliesToggle,
            repliesContainer
        );
    }

    parentContainer.appendChild(thread);
}
        const topLevelComments = commentsByParent.get(null) || [];

        if (topLevelComments.length === 0) {
            commentsContainer.textContent = "No comments yet. Be the first!";
        } else {
            topLevelComments.forEach(comment => {
                appendCommentTree(comment);
            });
        }
// PATRIODX — Preserve post viewer when opening profiles from comments.
if (!commentsContainer.dataset.profileNavigationBound) {
    commentsContainer.dataset.profileNavigationBound = "true";

    const openCommentAuthorProfile = function (event) {
        const profileLink = event.target.closest("[data-profile-user-id]");

        if (!profileLink || !commentsContainer.contains(profileLink)) {
            return;
        }

        const userId = profileLink.dataset.profileUserId;

        if (!userId || !currentUser) return;

        event.preventDefault();
        event.stopPropagation();

        const viewer = document.getElementById("profilePostViewer");

        if (!viewer) return;

        // Prevent opening another profile while one is already open.
        if (window.patriodxCommentProfileReturnState) return;

        const viewerScroll = viewer.querySelector(
            ".profile-post-viewer-scroll"
        );

        // Save the exact viewer and comment position.
        window.patriodxCommentProfileReturnState = {
            sourceSection:
                window.profileViewerPreviousSection ||
                mobilePostViewerReturnSection ||
                window.location.hash.replace("#", "") ||
                "social",

            viewerScrollTop: viewerScroll?.scrollTop || 0,

            pageScrollY: window.profileViewerSavedScrollY || 0,

            originalProfileUserId:
                window.profileViewerPreviousProfileUserId || null,

            originalMobileView:
                Boolean(window.profileViewerPreviousMobileView),

            originalOverflow:
                window.profileViewerPreviousOverflow || ""
        };

        // Add a separate history entry for the profile.
        // The existing post-viewer history entry remains underneath it.
        history.pushState(
            {
                ...(history.state || {}),
                patriodxCommentProfile: true
            },
            "",
            "#profile"
        );

             // Remove focus before hiding the viewer.
        if (viewer.contains(document.activeElement)) {
            document.activeElement.blur();
        }

        // Hide the viewer without closing it or destroying its comments.
        viewer.style.display = "none";
        viewer.setAttribute("aria-hidden", "true");
        document.body.style.overflow =
            window.profileViewerPreviousOverflow || "";

        // YOUR OWN COMMENT AVATAR OR USERNAME.
        if (String(userId) === String(currentUser.id)) {
            publicProfileRequestId++;
            viewedProfileUserId = null;

            document.body.classList.remove("mobile-public-profile-view");

            document.getElementById("publicProfileCard")
                ?.style.setProperty("display", "none", "important");

            document.getElementById("publicProfilePostsContainer")
                ?.style.setProperty("display", "none", "important");

            document.getElementById("ownProfileContent")
                ?.style.removeProperty("display");

            document.getElementById("ownProfilePostsContent")
                ?.style.removeProperty("display");

            document.querySelectorAll("#profile > .section-heading")
                .forEach(heading => {
                    heading.style.removeProperty("display");
                });

            document.getElementById("profileSearchForm")
                ?.closest(".profile-search-card")
                ?.style.removeProperty("display");

            navigatePATRIODX("profile", {
                preserveHistory: true,
                preserveScroll: true
            });

            return;
        }

        // ANOTHER USER'S COMMENT AVATAR OR USERNAME.
        mobileProfileReturnSection =
            window.patriodxCommentProfileReturnState.sourceSection;

        mobileProfileReturnScrollY =
            window.patriodxCommentProfileReturnState.pageScrollY;

        window.patriodxPublicProfileReturnSection =
            window.patriodxCommentProfileReturnState.sourceSection;

        window.patriodxPublicProfileReturnScrollY =
            window.patriodxCommentProfileReturnState.pageScrollY;

        window.patriodxChatProfileReturnConversationId = null;

        if (typeof loadPublicProfile === "function") {
            void loadPublicProfile(userId);
        }
    };

    commentsContainer.addEventListener(
        "click",
        openCommentAuthorProfile
    );

    commentsContainer.addEventListener("keydown", function (event) {
        if (
            (event.key === "Enter" || event.key === " ") &&
            event.target.closest("[data-profile-user-id]")
        ) {
            event.preventDefault();
            openCommentAuthorProfile(event);
        }
    });
}
        if (window.lucide) lucide.createIcons();
return true;
   } catch (error) {
    console.error("PATRIODX: Could not load post comments:", error);

    if (
        commentsRequestId === window.profileViewerCommentsRequestId &&
        String(postId) === String(window.currentProfileViewerPostId)
    ) {
        commentsContainer.textContent =
            "Comments could not be loaded. Please try again.";
    }

    throw error;
}
}
/* Like or unlike the post from the viewer without reloading comments. */
document.getElementById("profilePostViewerLike")?.addEventListener("click", async function () {
    const postId = window.currentProfileViewerPostId;

    if (!postId || !currentUser) return;

    const button = this;
    button.disabled = true;

    try {
       const wasLiked = button.classList.contains("liked");

const stats = await likeSocialPost(postId);

if (!stats) return;

const liked = !wasLiked;
        const likeCount = document.getElementById(
            "profilePostViewerLikeCount"
        );

        if (likeCount) {
            likeCount.textContent =
                `${formatPATRIODXCount(stats.likes)} ${stats.likes === 1 ? "like" : "likes"}`;
        }

        button.classList.toggle("liked", liked);
        const actionCount = document.getElementById(
            "profilePostViewerLikeActionCount"
        );

        if (actionCount) {
            actionCount.textContent = formatPATRIODXCount(stats.likes);
        }
        button.setAttribute(
            "aria-label",
            liked ? "Unlike post" : "Like post"
        );
        button.title = liked ? "Unlike post" : "Like post";

        if (window.lucide) {
            window.lucide.createIcons();
        }

    } catch (error) {
        console.error("Post viewer like update failed:", error);
        showPATRIODXToast("Could not update the like.", "error");
    } finally {
        button.disabled = false;
    }
});

/* Scroll to the comments when the comment button is clicked. */
document.getElementById("profilePostViewerCommentFocus")?.addEventListener("click", function (event) {

    event.preventDefault();

    const postId = window.currentProfileViewerPostId;

    if (postId) {
        openPATRIODXComments(postId);
    }

});

/* Submit a comment from the viewer. */
document.addEventListener("submit", async function (event) {
    const form = event.target;

    if (!form || form.id !== "profilePostViewerCommentForm") {
        return;
    }

    event.preventDefault();

    const postId = window.currentProfileViewerPostId;
    const input = document.getElementById("profilePostViewerCommentInput");
    const button = form.querySelector("button[type='submit']");

    if (!postId || !input || !button) {
        console.error("PATRIODX: Missing post ID, comment input, or submit button.");
        return;
    }

    if (!currentUser) {
        showPATRIODXToast("Please log in before commenting.", "warning");
        return;
    }

    const content = input.value.trim();

    if (!content) {
        return;
    }

    button.disabled = true;
button.setAttribute("aria-busy", "true");

    try {
       await createPATRIODXComment(postId, content);
        input.value = "";

     void refreshPATRIODXCommentsSurface(postId).catch(error => {
    console.error("Could not refresh comments:", error);
});

void refreshBothPostStats(postId);

showPATRIODXToast("Comment added.", "success");
    } catch (error) {
        console.error("Viewer comment submission error:", error);

        showPATRIODXToast(
            "Could not add comment. " + (error.message || "Unknown error"),
            "error"
        );
    } finally {
       button.disabled = false;
button.removeAttribute("aria-busy");
    }
});
/* Share the currently open post. */
document.getElementById("profilePostViewerShare")?.addEventListener("click", async function () {
    const postId = window.currentProfileViewerPostId;

    if (!postId) return;

    const shareUrl = new URL(window.location.href);
    shareUrl.hash = `post-${postId}`;

    try {
        if (navigator.share) {
            await navigator.share({
                title: "PATRIODX post",
                url: shareUrl.href
            });
        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareUrl.href);
            showPATRIODXToast("Post link copied.", "success");
        } else {
            showPATRIODXToast("Sharing is not available in this browser.", "warning");
        }
    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Share error:", error);
        }
    }
});
/* Delete the current user's own comment. */
document.addEventListener("click", async function (event) {
    const button = event.target.closest(".profile-comment-delete-button");

    if (!button) return;

    const commentId = button.dataset.commentId;
    const postId = window.currentProfileViewerPostId;

    if (!commentId || !postId || !currentUser) {
        showPATRIODXToast("Unable to delete this comment.", "error");
        return;
    }

  const confirmed = await showPATRIODXConfirm(
    "Delete Comment",
    "Are you sure you want to delete this comment? This action cannot be undone."
);

if (!confirmed) {
    return;
}

    button.disabled = true;
    button.textContent = "Deleting...";

    try {
        const { data, error } = await supabaseClient
            .from("comments")
            .delete()
            .eq("id", commentId)
            .eq("user_id", currentUser.id)
            .eq("post_id", postId)
            .select("id");

      if (error) throw error;

if (!data || data.length === 0) {
    throw new Error(
        "Comment was not deleted. Check your permissions or comment ownership."
    );
}

invalidateProfileViewerCommentsCache(postId);

      await refreshPATRIODXCommentsSurface(postId);

void refreshBothPostStats(postId);

        showPATRIODXToast("Comment deleted.", "success");

    } catch (error) {
        console.error("PATRIODX: Could not delete comment:", error);

        showPATRIODXToast(
            "Could not delete comment. " + error.message,
            "error"
        );

        button.disabled = false;
        button.textContent = "Delete";
    }
});
/* =========================================================
   PATRIODX — COMMENT LIKE, REPLY AND EDIT HANDLERS
========================================================= */

/* Handle comment likes, reply forms, and edit forms. */
document.addEventListener("click", async function (event) {

    const target = event.target;
    if (!(target instanceof Element)) return;

    const likeButton = target.closest(".profile-comment-like-button");
    const replyButton = target.closest(".profile-comment-reply-button");
    const editButton = target.closest(".profile-comment-edit-button");
    const cancelButton = target.closest(".profile-comment-edit-cancel");
const replyUsernameButton = target.closest(".social-comment-reply-username");

if (replyUsernameButton) {
    const userId = replyUsernameButton.dataset.profileUserId;

    if (!userId || typeof loadPublicProfile !== "function") return;

    event.preventDefault();
    event.stopPropagation();

    // Preserve the exact post before leaving its viewer.
    const viewer = document.getElementById("profilePostViewer");

    if (
        viewer &&
        viewer.getAttribute("aria-hidden") !== "true" &&
        window.currentProfileViewerPostData
    ) {
        window.patriodxAuthorProfileReturnPostData =
            window.currentProfileViewerPostData;
    }

    const navigateToAuthor = async () => {
        closeProfilePostViewer();
        await loadPublicProfile(userId);
    };

    // If comments own a history entry, wait for Back to close them.
    if (window.patriodxCommentsHistoryEntryActive) {
        window.patriodxAfterCommentsBack = navigateToAuthor;
        history.back();
        return;
    }

    // Otherwise close the sheet directly.
    closePATRIODXComments({ fromPopState: true });
    await navigateToAuthor();
    return;
}
    if (cancelButton) {
        const editForm = cancelButton.closest(".profile-comment-edit-form");
        if (editForm) editForm.hidden = true;
        return;
    }

    if (replyButton) {
        const row = replyButton.closest(".social-comment");
        const replyForm = row?.querySelector(".profile-comment-reply-form");

        if (replyForm) {
            replyForm.hidden = !replyForm.hidden;

            if (!replyForm.hidden) {
                replyForm.querySelector("input")?.focus();
            }
        }
        return;
    }

    if (editButton) {
        const row = editButton.closest(".social-comment");
        const editForm = row?.querySelector(".profile-comment-edit-form");

        if (editForm) {
            editForm.hidden = !editForm.hidden;

            if (!editForm.hidden) {
                editForm.querySelector("input")?.focus();
            }
        }
        return;
    }

    if (!likeButton) return;

    if (!currentUser) {
        showPATRIODXToast("Please log in to like comments.", "warning");
        return;
    }

    const commentId = likeButton.dataset.commentId;
    window.patriodxCommentScrollAnchorId = commentId;
    const postId = window.currentProfileViewerPostId;

    if (!commentId || !postId) return;

    likeButton.disabled = true;

    try {
        const { data: existingLike, error: lookupError } = await supabaseClient
            .from("comment_likes")
            .select("id")
            .eq("comment_id", commentId)
            .eq("user_id", currentUser.id)
            .maybeSingle();

        if (lookupError) throw lookupError;

        if (existingLike) {
            const { error } = await supabaseClient
                .from("comment_likes")
                .delete()
                .eq("comment_id", commentId)
                .eq("user_id", currentUser.id);

            if (error) throw error;
        } else {
            const { error } = await supabaseClient
                .from("comment_likes")
                .insert({
                    comment_id: commentId,
                    user_id: currentUser.id
                });

            if (error) throw error;
        }
invalidateProfileViewerCommentsCache(postId);
       await refreshPATRIODXCommentsSurface(postId);

    } catch (error) {
        console.error("PATRIODX: Could not update comment like:", error);
        showPATRIODXToast(
            "Could not update comment like. " + error.message,
            "error"
        );
    } finally {
        likeButton.disabled = false;
    }
});


/* Submit a reply or save an edited comment. */
document.addEventListener("submit", async function (event) {
    const form = event.target;

    if (!(form instanceof HTMLFormElement)) return;

    const isReplyForm = form.classList.contains("profile-comment-reply-form");
    const isEditForm = form.classList.contains("profile-comment-edit-form");

    if (!isReplyForm && !isEditForm) return;

    event.preventDefault();

    if (!currentUser) {
        showPATRIODXToast("Please log in first.", "warning");
        return;
    }

    const postId = window.currentProfileViewerPostId;
    const input = form.querySelector("input");
    const button = form.querySelector("button[type='submit']");
    const content = input?.value.trim();

    if (!postId || !input || !button || !content) return;

    button.disabled = true;
    const originalText = button.textContent;
    button.setAttribute("aria-busy", "true");

    try {
        if (isReplyForm) {
            const parentCommentId = form.dataset.parentCommentId;
window.patriodxCommentScrollAnchorId = parentCommentId;
            if (!parentCommentId) {
                throw new Error("The parent comment could not be found.");
            }

         await createPATRIODXComment(
    postId,
    content,
    parentCommentId
);

input.value = "";
form.hidden = true;

showPATRIODXToast("Reply added.", "success");
      } else {
    const commentId = form.dataset.commentId;

    if (!commentId) {
        throw new Error("The comment could not be found.");
    }

    // Verify ownership and original creation time before allowing an edit.
    const { data: existingComment, error: fetchError } = await supabaseClient
        .from("comments")
        .select("id, created_at")
        .eq("id", commentId)
        .eq("user_id", currentUser.id)
        .eq("post_id", postId)
        .maybeSingle();

    if (fetchError) throw fetchError;

    if (!existingComment) {
        throw new Error("Comment not found or you do not have permission to edit it.");
    }

    const commentAge =
        Date.now() - new Date(existingComment.created_at).getTime();

    if (
        !Number.isFinite(commentAge) ||
        commentAge < 0 ||
        commentAge > 15 * 60 * 1000
    ) {
        form.hidden = true;
        showPATRIODXToast(
            "Comments can only be edited within 15 minutes of posting.",
            "warning"
        );
        return;
    }

    const { data, error } = await supabaseClient
        .from("comments")
        .update({
            content: content,
            updated_at: new Date().toISOString()
        })
        .eq("id", commentId)
        .eq("user_id", currentUser.id)
        .eq("post_id", postId)
        .select("id");

    if (error) throw error;
invalidateProfileViewerCommentsCache(postId);
    if (!data || data.length === 0) {
        throw new Error("The comment was not updated. Check ownership and permissions.");
    }

    showPATRIODXToast("Comment updated.", "success");
}
void refreshPATRIODXCommentsSurface(postId).catch(error => {
    console.error("Could not refresh comments:", error);
});

void refreshBothPostStats(postId);
    } catch (error) {
        console.error("PATRIODX: Could not save comment change:", error);

        showPATRIODXToast(
            "Could not save. " + error.message,
            "error"
        );
    } finally {
        button.disabled = false;
        button.textContent = originalText;
    }
});
// =========================================================
// PATRIODX — MARKETPLACE FRAME INTEGRATION
// =========================================================

window.addEventListener("message", function (event) {
    if (event.origin !== window.location.origin) {
        return;
    }

    if (
        !event.data ||
        event.data.type !== "patriodx-marketplace-height"
    ) {
        return;
    }

    const marketplaceFrame = document.getElementById(
        "patriodxMarketplaceFrame"
    );

    if (!marketplaceFrame || event.source !== marketplaceFrame.contentWindow) {
        return;
    }

    const height = Number(event.data.height);

    if (!Number.isFinite(height) || height < 200 || height > 50000) {
        return;
    }

    marketplaceFrame.style.height = `${Math.ceil(height)}px`;
});
// Return to the originating profile or conversation list.
document.addEventListener("click", function (event) {
    const backButton = event.target.closest("#mobileChatBackButton");

    if (!backButton) return;

    const messagingSection = document.getElementById("messaging");
    const header = document.querySelector(
        ".patriodx-header.patriodx-clean-header"
    );
    const bottomNav = document.getElementById("mobileBottomNav");

// Stop conversation-specific monitoring.
stopPATRIODXBlockMonitor();

// Stop any pending typing indicator.
if (window.patriodxTypingStopTimer) {
    clearTimeout(window.patriodxTypingStopTimer);
    window.patriodxTypingStopTimer = null;
}

if (window.patriodxTypingSendStop) {
    window.patriodxTypingSendStop();
    window.patriodxTypingSendStop = null;
}

// Remove the old conversation's typing handler.
if (messageInput?._patriodxTypingHandler) {
    messageInput.removeEventListener(
        "input",
        messageInput._patriodxTypingHandler
    );

    messageInput._patriodxTypingHandler = null;
}

const typingIndicator = document.getElementById(
    "patriodxTypingIndicator"
);

if (typingIndicator) {
    typingIndicator.textContent = "";
    typingIndicator.classList.remove("is-typing");
}
// Remove the active conversation's realtime subscription.
if (messagingRealtimeChannel) {
    void supabaseClient.removeChannel(messagingRealtimeChannel);
    messagingRealtimeChannel = null;
}

// Cancel any pending active-chat reconnect.
if (window.patriodxActiveChatReconnectTimer) {
    clearTimeout(window.patriodxActiveChatReconnectTimer);
    window.patriodxActiveChatReconnectTimer = null;
}
// Cancel any message load still running for this conversation.
window.patriodxMessageLoadToken =
    (window.patriodxMessageLoadToken || 0) + 1;
    // Cancel any conversation-opening request still in progress.
window.patriodxOpenConversationRequestId =
    (window.patriodxOpenConversationRequestId || 0) + 1;
cancelPATRIODXVoiceRecording();
activeConversationId = null;
    // Restore the normal mobile app navigation.
    messagingSection?.classList.remove("mobile-chat-open");

    document.body.classList.remove(
        "mobile-public-profile-view"
    );

    if (header) {
        header.classList.remove(
            "patriodx-scroll-header-hidden"
        );
    }

    // Restore any inline visibility overrides.
    header?.style.removeProperty("display");
    bottomNav?.style.removeProperty("display");

    // Restore normal page scrolling.
    document.body.style.removeProperty("overflow");

    window.scrollTo({
        top: 0,
        left: 0,
        behavior: "instant"
    });

    // Reassert visibility after the mobile layout updates.
    requestAnimationFrame(() => {
        header?.classList.remove(
            "patriodx-scroll-header-hidden"
        );

        header?.style.removeProperty("display");
        bottomNav?.style.removeProperty("display");
    });

    // Preserve the existing return-to-profile behaviour.
    if (window.patriodxMessageReturnToPublicProfile) {
        window.patriodxMessageReturnToPublicProfile = false;

        const returnUserId =
            window.patriodxMessageReturnProfileUserId;

        window.patriodxMessageReturnProfileUserId = null;

        if (returnUserId) {
            window.patriodxPreservePublicProfileOnNavigation = true;

            navigatePATRIODX("profile");

            window.patriodxPreservePublicProfileOnNavigation = false;

            requestAnimationFrame(() => {
                loadPublicProfile(returnUserId);
            });
        }

        return;
    }
});
// PATRIODX mobile messaging changes
/* PATRIODX — Refresh inbox when Messages becomes visible */
(() => {
    let lastRefresh = 0;

    async function refreshMessagingInbox() {
        const messaging = document.getElementById("messaging");

        if (
            !messaging ||
            !currentUser ||
            !messagingListIsVisible(messaging)
        ) {
            return;
        }

        const now = Date.now();

        if (now - lastRefresh < 800) return;

        lastRefresh = now;

        if (typeof loadConversations === "function") {
            await loadConversations();
        }
    }

    function messagingListIsVisible(element) {
        return element.getClientRects().length > 0 &&
            getComputedStyle(element).display !== "none";
    }

    document.addEventListener("click", event => {
        const trigger = event.target.closest(
            '[href="#messaging"], [data-section="messaging"], [data-target="messaging"]'
        );

        if (!trigger) return;

        setTimeout(refreshMessagingInbox, 150);
        setTimeout(refreshMessagingInbox, 500);
    });

    window.addEventListener("pageshow", refreshMessagingInbox);
})();
// Open seller profiles from Home marketplace cards.
document.addEventListener("click", function (event) {
    const button = event.target.closest(".home-marketplace-seller-link");

    if (!button) return;

    const userId = button.dataset.homeSellerId;

    if (userId && typeof loadPublicProfile === "function") {
        loadPublicProfile(userId);

        document.getElementById("publicProfileCard")?.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }
});
/* Save or unsave a post privately for the current user. */
async function saveSocialPost(postId) {
    if (!currentUser) {
        showPATRIODXToast("Please sign in to save posts.", "warning");
        return;
    }

    try {
        const { data: existing, error: lookupError } =
            await supabaseClient
                .from("saved_posts")
                .select("id")
                .eq("user_id", currentUser.id)
                .eq("post_id", postId)
                .maybeSingle();

        if (lookupError) throw lookupError;

        if (existing) {
            const { error } = await supabaseClient
                .from("saved_posts")
                .delete()
                .eq("id", existing.id)
                .eq("user_id", currentUser.id);

            if (error) throw error;

            showPATRIODXToast(
                "Post removed from your saved posts.",
                "success"
            );
        } else {
            const { error } = await supabaseClient
                .from("saved_posts")
                .insert({
                    user_id: currentUser.id,
                    post_id: postId
                });

            if (error) throw error;

            showPATRIODXToast("Post saved privately.", "success");
        }

        document.querySelectorAll(".social-post-dropdown")
            .forEach(menu => {
                menu.hidden = true;
            });

    } catch (error) {
        console.error("Save post error:", error);

        showPATRIODXToast(
            error.message || "Could not save this post.",
            "error"
        );
    }
}

window.saveSocialPost = saveSocialPost;
// PATRIODX — Return from public profile
document.getElementById("publicProfileBackButton")
    ?.addEventListener("click", function () {

        // Close the immersive mobile view
        document.body.classList.remove("mobile-public-profile-view");

        // Hide the public profile
        const publicCard =
            document.getElementById("publicProfileCard");

        if (publicCard) {
            publicCard.style.display = "none";
        }

        const publicPosts =
            document.getElementById("publicProfilePostsContainer");

        if (publicPosts) {
            publicPosts.style.display = "none";
        }

 // Restore the complete own profile.
const ownProfileContent =
    document.getElementById("ownProfileContent");

if (ownProfileContent) {
    ownProfileContent.style.removeProperty("display");
}
const ownProfilePostsContent =
    document.getElementById("ownProfilePostsContent");

if (ownProfilePostsContent) {
    ownProfilePostsContent.style.removeProperty("display");
}
// Restore the Your Profile heading.
const profileSection = document.getElementById("profile");

if (profileSection) {
    profileSection.querySelectorAll(":scope > .section-heading")
        .forEach(heading => {
            heading.style.display = "";
        });
}

        // Restore Find People
        const searchCard = document.getElementById("profileSearchForm")
            ?.closest(".profile-search-card");

        if (searchCard) {
            searchCard.style.display = "";
        }

        // Clear the previous user's follow-list state.
viewedProfileUserId = null;
publicProfileRequestId++;

const followList = document.getElementById(
    "publicProfileFollowList"
);

if (followList) {
    followList.innerHTML = "";
    followList.style.display = "none";
}

if (typeof navigatePATRIODX === "function") {

   // Restore the exact section from which this profile was opened.
const returnSection =
    window.patriodxPublicProfileReturnSection ||
    mobileProfileReturnSection ||
    "profile";

// Restore a conversation only when Messaging was the origin.
const chatConversationId =
    returnSection === "messaging"
        ? window.patriodxChatProfileReturnConversationId
        : null;

// Restore the original scroll position.
const returnScrollY = Number(
    window.patriodxPublicProfileReturnScrollY ??
    mobileProfileReturnScrollY ??
    0
);
window.patriodxPublicProfileReturnSection = null;
window.patriodxPublicProfileReturnScrollY = null;
    // Navigate first. navigatePATRIODX is synchronous.
       navigatePATRIODX(
        returnSection,
        window.patriodxBrowserBackReturningFromPublicProfile
            ? {
                preserveHistory: true,
                preserveScroll: true
            }
            : undefined
    );
// Restore normal mobile navigation after leaving the immersive profile.
document.body.classList.remove("mobile-public-profile-view");
    mobileProfileReturnSection = "profile";
    mobileProfileReturnScrollY = 0;

    if (chatConversationId) {

        requestAnimationFrame(async () => {

            try {

                await openConversation(chatConversationId);

            } catch (error) {

                console.error(
                    "Could not restore the previous conversation:",
                    error
                );

                showPATRIODXToast(
                    "Could not reopen the previous conversation.",
                    "error"
                );

            } finally {

                window.patriodxChatProfileReturnConversationId = null;

            }

        });

   } else {

    const returnPostData =
        window.patriodxAuthorProfileReturnPostData;

    if (returnPostData) {
        window.patriodxAuthorProfileReturnPostData = null;

        requestAnimationFrame(() => {
            window.scrollTo({
                top: returnScrollY,
                left: 0,
                behavior: "instant"
            });

            void openProfilePostViewer(returnPostData);
        });

       } else {
        const directoryReturnState =
            window.patriodxFollowDirectoryReturnState;

        if (directoryReturnState) {
            window.patriodxFollowDirectoryReturnState = null;

            requestAnimationFrame(async () => {
                try {
                    // Restore the profile that owned the directory.
                    if (!directoryReturnState.isOwnProfile) {
                        await loadPublicProfile(
                            directoryReturnState.directoryProfileId
                        );
                    }

                    // Reopen the original directory and active tab.
                    await openPATRIODXFollowDirectory(
                        directoryReturnState.type,
                        directoryReturnState.isOwnProfile
                    );

                    // Restore its internal scroll position.
                    requestAnimationFrame(() => {
                        const directoryList =
                            document.getElementById(
                                "patriodxFollowDirectoryList"
                            );

                        if (directoryList) {
                            directoryList.scrollTop =
                                directoryReturnState.scrollTop;
                        }
                    });

                } catch (error) {
                    console.error(
                        "Follow directory restoration failed:",
                        error
                    );

                    showPATRIODXToast(
                        "Could not restore your connections list.",
                        "error"
                    );
                }
            });

        } else {
            requestAnimationFrame(() => {
                window.scrollTo({
                    top: returnScrollY,
                    left: 0,
                    behavior: "instant"
                });
            });
        }
    }

}

}
  });
// ========================================================
// OWN PROFILE POST LIKES
// ========================================================

document.addEventListener("click", async function(event) {
    const likeButton = event.target.closest(
        ".profile-own-like-button"
    );

    if (!likeButton) return;

    event.preventDefault();
    event.stopPropagation();

    const postId = likeButton.dataset.postId;

    if (!postId || likeButton.disabled) return;

    if (!currentUser) {
        showPATRIODXToast(
            "Please log in to like posts.",
            "warning"
        );
        return;
    }

    likeButton.disabled = true;

    try {
        await likeSocialPost(postId);
    } catch (error) {
        console.error("Own profile post like failed:", error);
    } finally {
        likeButton.disabled = false;
    }
});

// =========================================================
// OWN PROFILE POST COMMENT BUTTON
// =========================================================

document.addEventListener("click", function(event) {

    const commentButton = event.target.closest(
        ".profile-own-comment-button"
    );

    if (!commentButton) return;

    event.preventDefault();
    event.stopPropagation();

    const postId = commentButton.dataset.postId;

    if (!postId) return;
    openPATRIODXComments(postId);

});
// =========================================================
// PATRIODX — SAVE / UNSAVE PUBLIC PROFILES
// =========================================================

async function savePublicProfile() {
    if (!currentUser) {
        showPATRIODXToast("Please sign in to save profiles.", "warning");
        return;
    }

    const profileId = viewedProfileUserId;

    if (!profileId || profileId === currentUser.id) {
        return;
    }

    try {
        const { data: existing, error: lookupError } =
            await supabaseClient
                .from("saved_profiles")
                .select("profile_id")
                .eq("user_id", currentUser.id)
                .eq("profile_id", profileId)
                .maybeSingle();

        if (lookupError) throw lookupError;

        if (existing) {
            const { error } = await supabaseClient
                .from("saved_profiles")
                .delete()
                .eq("user_id", currentUser.id)
                .eq("profile_id", profileId);

            if (error) throw error;

            showPATRIODXToast(
                "Profile removed from your saved profiles.",
                "success"
            );
        } else {
            const { error } = await supabaseClient
                .from("saved_profiles")
                .insert({
                    user_id: currentUser.id,
                    profile_id: profileId
                });

            if (error) throw error;

            showPATRIODXToast(
                "Profile saved privately.",
                "success"
            );
        }

        closePublicProfileMenu();

    } catch (error) {
        console.error("Save profile error:", error);

        showPATRIODXToast(
            error.message || "Could not save this profile.",
            "error"
        );
    }
}

window.savePublicProfile = savePublicProfile;
// =========================================================
// PATRIODX — PUBLIC PROFILE OPTIONS MENU
// =========================================================
async function openPublicProfileMenu() {
    const backdrop = document.getElementById(
        "publicProfileMenuBackdrop"
    );

    const button = document.getElementById(
        "publicProfileMoreButton"
    );

    const menu = document.getElementById(
        "publicProfileMenu"
    );

    const label = document.getElementById(
        "savePublicProfileLabel"
    );

    if (!backdrop || !button || !menu || !viewedProfileUserId) {
        return;
    }

    backdrop.hidden = false;
    button.setAttribute("aria-expanded", "true");

   // Position the menu after it becomes visible.
requestAnimationFrame(() => {

    if (window.matchMedia("(max-width: 768px)").matches) {

        // Phone: Instagram-style bottom sheet.
        menu.style.position = "fixed";
        menu.style.top = "auto";
        menu.style.left = "0";
        menu.style.right = "0";
        menu.style.bottom = "0";
        menu.style.width = "100%";
        menu.style.maxWidth = "100%";
        menu.style.margin = "0";
        menu.style.transform = "none";

    } else {
            // Laptop: dropdown beside the three-dot button.
            menu.style.position = "fixed";
            menu.style.width = "280px";
            menu.style.maxWidth = "calc(100vw - 24px)";

            const buttonRect = button.getBoundingClientRect();
            const menuRect = menu.getBoundingClientRect();

            const gap = 8;
            const edge = 12;

            let left = buttonRect.right - menuRect.width;

            left = Math.max(
                edge,
                Math.min(
                    left,
                    window.innerWidth - menuRect.width - edge
                )
            );

            let top = buttonRect.bottom + gap;

            if (top + menuRect.height > window.innerHeight - edge) {
                top = buttonRect.top - menuRect.height - gap;
            }

            top = Math.max(edge, top);

            menu.style.left = `${left}px`;
            menu.style.top = `${top}px`;
        }

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    });

    if (!currentUser) {
        if (label) label.textContent = "Save Profile";
        return;
    }

    try {
        const { data, error } = await supabaseClient
            .from("saved_profiles")
            .select("profile_id")
            .eq("user_id", currentUser.id)
            .eq("profile_id", viewedProfileUserId)
            .maybeSingle();

        if (error) throw error;

        if (label) {
            label.textContent = data
                ? "Remove Saved Profile"
                : "Save Profile";
        }
    } catch (error) {
        console.error("Saved profile status error:", error);
    }
}
function closePublicProfileMenu() {
    const backdrop = document.getElementById(
        "publicProfileMenuBackdrop"
    );

    const button = document.getElementById(
        "publicProfileMoreButton"
    );

    if (backdrop) backdrop.hidden = true;

    if (button) {
        button.setAttribute("aria-expanded", "false");
    }
}

// Open menu.
document.addEventListener("click", function(event) {
    const button = event.target.closest(
        "#publicProfileMoreButton"
    );

    if (!button) return;

    event.preventDefault();
    event.stopPropagation();

    const backdrop = document.getElementById(
        "publicProfileMenuBackdrop"
    );

    if (backdrop && !backdrop.hidden) {
        closePublicProfileMenu();
    } else {
        openPublicProfileMenu();
    }
});

// Close when tapping the blank overlay.
document.addEventListener("click", function(event) {
    const backdrop = document.getElementById(
        "publicProfileMenuBackdrop"
    );

    if (!backdrop || backdrop.hidden) return;

    if (event.target === backdrop) {
        closePublicProfileMenu();
    }
});

// Tapping inside the menu must not close it.
document.getElementById("publicProfileMenu")
    ?.addEventListener("click", function(event) {
        event.stopPropagation();
    });

// Close with Escape.
document.addEventListener("keydown", function(event) {
    if (event.key === "Escape") {
        closePublicProfileMenu();
    }
});
// PATRIODX — Public profile menu actions
document.getElementById("publicProfileMenu")
    ?.addEventListener("click", async function(event) {

        const actionButton = event.target.closest(
            "[data-profile-action]"
        );

        if (!actionButton) return;

        event.preventDefault();

        const action = actionButton.dataset.profileAction;
        const profileId = viewedProfileUserId;

        if (!profileId) return;

        const profileUrl = new URL(window.location.href);
        profileUrl.search = "";
        profileUrl.hash = "";
        profileUrl.searchParams.set("profile", profileId);

        const shareData = {
            title: "PATRIODX Profile",
            text: "Check out this profile on PATRIODX.",
            url: profileUrl.toString()
        };

        try {
            if (action === "block") {
    closePublicProfileMenu();
    await blockPublicProfile();
    return;
}
            if (action === "report") {
    closePublicProfileMenu();
    await reportPublicProfile();
    return;
}
            if (action === "save") {
                actionButton.disabled = true;
                await savePublicProfile();
                return;
            }

            if (action === "copy") {
                await navigator.clipboard.writeText(shareData.url);

                closePublicProfileMenu();

                showPATRIODXToast(
                    "Profile link copied!",
                    "success"
                );
                return;
            }

            if (action === "share") {
                if (navigator.share) {
                    await navigator.share(shareData);
                } else {
                    await navigator.clipboard.writeText(shareData.url);

                    showPATRIODXToast(
                        "Profile link copied!",
                        "success"
                    );
                }

                closePublicProfileMenu();
            }

        } catch (error) {
            if (error.name !== "AbortError") {
                console.error("Profile action error:", error);

                showPATRIODXToast(
                    "Could not complete this action.",
                    "error"
                );
            }
        } finally {
            actionButton.disabled = false;
        }
    });
    // =========================================================
// PATRIODX — REPORT PUBLIC PROFILE
// =========================================================
async function reportPublicProfile() {
    if (!currentUser) {
        showPATRIODXToast(
            "Please sign in to report profiles.",
            "warning"
        );
        return;
    }

    const profileId = viewedProfileUserId;

    if (!profileId || profileId === currentUser.id) return;

    const reason = await showPATRIODXInput(
        "Report Profile",
        "Why are you reporting this profile? Please explain."
    );

    if (!reason || !reason.trim()) return;

    try {
        const { error } = await supabaseClient
            .from("reports")
            .insert({
                reporter_id: currentUser.id,
                reported_user_id: profileId,
                category: "profile",
                description: reason.trim(),
                status: "pending"
            });

        if (error) throw error;

        closePublicProfileMenu();

        showPATRIODXToast(
            "Your report has been submitted successfully.",
            "success"
        );

    } catch (error) {
        console.error("Profile report error:", error);

        showPATRIODXToast(
            "Could not submit your report.",
            "error"
        );
    }
}
async function blockPublicProfile() {
    if (!currentUser) {
        showPATRIODXToast("Please sign in to block users.", "warning");
        return;
    }

    const profileId = viewedProfileUserId;

    if (!profileId || profileId === currentUser.id) return;

   const confirmed = await showPATRIODXConfirm(
    "Block User",
    "Are you sure you want to block this user? They won't be able to interact with you, and you won't see their content.",
    "Block"
);
    if (!confirmed) return;

    try {
        const { error } = await supabaseClient
            .from("blocked_users")
            .insert({
                blocker_id: currentUser.id,
                blocked_user_id: profileId
            });

        if (error) throw error;

       closePublicProfileMenu();

// Immediately remove the blocked user's profile.
document.body.classList.remove("mobile-public-profile-view");

const publicCard = document.getElementById("publicProfileCard");
const publicPosts = document.getElementById("publicProfilePostsContainer");
const followList = document.getElementById("publicProfileFollowList");

if (publicCard) {
    publicCard.style.display = "none";
}

if (publicPosts) {
    publicPosts.style.display = "none";
    publicPosts.innerHTML = "";
}

if (followList) {
    followList.innerHTML = "";
    followList.style.display = "none";
}

viewedProfileUserId = null;
publicProfileRequestId++;

showPATRIODXToast(
    "User blocked successfully.",
    "success"
);

navigatePATRIODX("social");

    } catch (error) {
        console.error("Block user error:", error);

        showPATRIODXToast(
            "Could not block this user.",
            "error"
        );
    }
}
// =========================================================
// PATRIODX — BLOCKED USERS MANAGER
// =========================================================

async function openBlockedUsersManager() {
    if (!currentUser) {
        showPATRIODXToast("Please sign in first.", "warning");
        return;
    }

    let modal = document.getElementById("blockedUsersManager");

    if (!modal) {
        modal = document.createElement("div");
        modal.id = "blockedUsersManager";
        modal.className = "patriodx-modal-overlay";

        modal.innerHTML = `
            <div class="patriodx-modal blocked-users-modal">
                <div class="blocked-users-header">
                    <div>
                        <h2>Blocked Users</h2>
                        <p>Manage accounts you've blocked.</p>
                    </div>

                    <button type="button"
                        id="closeBlockedUsersManager"
                        aria-label="Close">
                        &times;
                    </button>
                </div>

                <div id="blockedUsersList">
                    <div class="blocked-users-loading">
                        <i data-lucide="loader-circle"></i>
                        <p>Loading blocked accounts...</p>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        modal.addEventListener("click", event => {
            if (
                event.target === modal ||
                event.target.closest("#closeBlockedUsersManager")
            ) {
                modal.remove();
            }
        });
    }

    modal.style.display = "flex";

    const list = document.getElementById("blockedUsersList");

    try {
        const { data: blockedRecords, error } = await supabaseClient
            .from("blocked_users")
            .select("blocked_user_id")
            .eq("blocker_id", currentUser.id);

        if (error) throw error;

        const blockedIds = [
            ...new Set(
                (blockedRecords || [])
                    .map(record => record.blocked_user_id)
                    .filter(Boolean)
            )
        ];

        if (!blockedIds.length) {
            list.innerHTML = `
                <div class="blocked-users-empty">
                    <i data-lucide="shield-check"></i>
                    <h3>No blocked accounts</h3>
                    <p>Accounts you block will appear here.</p>
                </div>
            `;

            if (typeof lucide !== "undefined") lucide.createIcons();
            return;
        }

        const { data: profiles, error: profileError } =
            await supabaseClient
                .from("profiles")
               .select(`
    id,
    username,
    display_name,
    avatar_url,
    is_verified,
    is_owner,
    verification_expires_at
`)
                .in("id", blockedIds);

        if (profileError) throw profileError;

        if (!profiles?.length) {
            list.innerHTML = `
                <div class="blocked-users-empty">
                    <p>Blocked accounts could not be found.</p>
                </div>
            `;
            return;
        }

        list.innerHTML = profiles.map(profile => `
            <div class="blocked-user-row">
                <div class="blocked-user-avatar">
                    ${profile.avatar_url
                        ? `<img src="${safe(profile.avatar_url)}" alt="">`
                        : `<span>${safe(
                            (profile.display_name || profile.username || "U")
                                .charAt(0).toUpperCase()
                        )}</span>`
                    }
                </div>

                <div class="blocked-user-info">
                    <strong>${safe(profile.display_name || profile.username || "PATRIODX User")}</strong>
                    <span>@${safe(profile.username || "user")}</span>
                </div>

                <button
                    type="button"
                    class="blocked-user-unblock"
                    data-unblock-user="${safe(profile.id)}">
                    Unblock
                </button>
            </div>
        `).join("");

        list.querySelectorAll("[data-unblock-user]").forEach(button => {
            button.addEventListener("click", async () => {
                await unblockPATRIODXUser(button.dataset.unblockUser, button);
            });
        });

        if (typeof lucide !== "undefined") lucide.createIcons();

    } catch (error) {
        console.error("Blocked users loading error:", error);

        list.innerHTML = `
            <div class="blocked-users-empty">
                <i data-lucide="alert-circle"></i>
                <h3>Couldn't load blocked accounts</h3>
                <p>Please try again.</p>
            </div>
        `;

        if (typeof lucide !== "undefined") lucide.createIcons();
    }
}
// =========================================================
// PATRIODX — UNBLOCK USER
// =========================================================
async function unblockPATRIODXUser(userId, button) {
    if (!currentUser || !userId) return;

    const confirmed = await showPATRIODXConfirm(
        "Unblock User",
        "Are you sure you want to unblock this account? They may be able to interact with you again.",
        "Unblock"
    );

    if (!confirmed) return;

    if (button) {
        button.disabled = true;
        button.textContent = "Unblocking...";
    }

    try {
        const { data: deletedRecords, error } = await supabaseClient
            .from("blocked_users")
            .delete()
            .eq("blocker_id", currentUser.id)
            .eq("blocked_user_id", userId)
            .select("blocker_id, blocked_user_id");

        if (error) throw error;

        if (!deletedRecords || deletedRecords.length === 0) {
            showPATRIODXToast(
                "No matching block record was found. Your list will be refreshed.",
                "info"
            );

            await openBlockedUsersManager();
            return;
        }

        showPATRIODXToast(
            "User unblocked successfully.",
            "success"
        );

        await openBlockedUsersManager();

    } catch (error) {
        console.error("Unblock user error:", error);

        showPATRIODXToast(
            "Could not unblock this user. Please try again.",
            "error"
        );

        if (button) {
            button.disabled = false;
            button.textContent = "Unblock";
        }
    }
}
/* =========================================================
   PATRIODX — PUBLIC PROFILE CONTENT TABS
========================================================= */
function setPublicProfileTab(tab) {
    const postsContainer = document.getElementById(
        "publicProfilePosts"
    );

    const repostsContainer = document.getElementById(
        "publicProfileReposts"
    );

    if (!postsContainer || !repostsContainer) return;

    const isMediaTab = tab === "media";
    const isRepostsTab = tab === "reposts";

    postsContainer.hidden = isRepostsTab;
    postsContainer.style.display = isRepostsTab ? "none" : "";

    repostsContainer.hidden = !isRepostsTab;
    repostsContainer.style.display = isRepostsTab ? "" : "none";

    postsContainer.classList.toggle(
        "is-media-grid",
        isMediaTab
    );

    document.querySelectorAll(
        "#publicProfilePostsContainer [data-public-profile-tab]"
    ).forEach(button => {
        const active =
            button.dataset.publicProfileTab === tab;

        button.classList.toggle("is-active", active);
        button.setAttribute(
            "aria-selected",
            active ? "true" : "false"
        );
    });

    if (isRepostsTab) {
        if (viewedProfileUserId) {
            void loadProfileReposts(
                viewedProfileUserId,
                "publicProfileReposts",
                null,
                true
            );
        }
        return;
    }

    const cards = postsContainer.querySelectorAll(
        ".social-post-card[data-profile-post-media]"
    );

    let visibleMediaCount = 0;

    cards.forEach(card => {
        const hasMedia =
            card.dataset.profilePostMedia === "true";

        card.hidden = isMediaTab && !hasMedia;

        if (hasMedia) visibleMediaCount++;
    });

    let emptyState = postsContainer.querySelector(
        ".public-profile-media-empty"
    );

    if (isMediaTab && visibleMediaCount === 0) {
        if (!emptyState) {
            emptyState = document.createElement("div");
            emptyState.className =
                "social-empty-state public-profile-media-empty";

            emptyState.innerHTML = `
                <div><i data-lucide="images"></i></div>
                <h3>No media yet</h3>
                <p>This user has not shared any photos or videos.</p>
            `;

            postsContainer.appendChild(emptyState);

            if (window.lucide) {
                window.lucide.createIcons();
            }
        }

        emptyState.hidden = false;
    } else if (emptyState) {
        emptyState.hidden = true;
    }
}

window.setPublicProfileTab = setPublicProfileTab;
/* =========================================================
   PATRIODX — OWN PROFILE CONTENT TABS
========================================================= */
function setOwnProfileTab(tab) {
    const postsContainer = document.getElementById(
        "profilePosts"
    );

    const repostsContainer = document.getElementById(
        "profileReposts"
    );

    if (!postsContainer || !repostsContainer) return;

    const isMediaTab = tab === "media";
    const isRepostsTab = tab === "reposts";

    postsContainer.hidden = isRepostsTab;
    postsContainer.style.display = isRepostsTab ? "none" : "";

    repostsContainer.hidden = !isRepostsTab;
    repostsContainer.style.display = isRepostsTab ? "" : "none";

    document.querySelectorAll(
        "#ownProfilePostsContent [data-own-profile-tab]"
    ).forEach(button => {
        const active =
            button.dataset.ownProfileTab === tab;

        button.classList.toggle("is-active", active);
        button.setAttribute(
            "aria-selected",
            active ? "true" : "false"
        );
    });

    postsContainer.classList.toggle(
        "is-media-grid",
        isMediaTab
    );

    if (isRepostsTab) {
        if (currentUser) {
            void loadProfileReposts(
                currentUser.id,
                "profileReposts",
                currentProfile,
                false
            );
        }
        return;
    }

    const cards = postsContainer.querySelectorAll(
        ".social-post-card[data-profile-post-media]"
    );

    let visibleMediaCount = 0;

    cards.forEach(card => {
        const hasMedia =
            card.dataset.profilePostMedia === "true";

        card.hidden = isMediaTab && !hasMedia;

        if (hasMedia) visibleMediaCount++;
    });

    let emptyState = postsContainer.querySelector(
        ".own-profile-media-empty"
    );

    if (isMediaTab && visibleMediaCount === 0) {
        if (!emptyState) {
            emptyState = document.createElement("div");
            emptyState.className =
                "social-empty-state own-profile-media-empty";

            emptyState.innerHTML = `
                <div><i data-lucide="images"></i></div>
                <h3>No media yet</h3>
                <p>Your photos and videos will appear here.</p>
            `;

            postsContainer.appendChild(emptyState);

            if (window.lucide) {
                window.lucide.createIcons();
            }
        }

        emptyState.hidden = false;
    } else if (emptyState) {
        emptyState.hidden = true;
    }
}

window.setOwnProfileTab = setOwnProfileTab;
// =========================================================
// PATRIODX — OWN PROFILE OPTIONS MENU
// =========================================================

function closeOwnProfileMenu() {
    const backdrop = document.getElementById("ownProfileMenuBackdrop");
    const button = document.getElementById("ownProfileMoreButton");

    if (backdrop) backdrop.hidden = true;

    if (button) {
        button.setAttribute("aria-expanded", "false");
    }
}

function openOwnProfileMenu() {
    const backdrop = document.getElementById("ownProfileMenuBackdrop");
    const button = document.getElementById("ownProfileMoreButton");

    if (!backdrop || !button) return;

    backdrop.hidden = false;
    button.setAttribute("aria-expanded", "true");

    requestAnimationFrame(() => {
        const menu = document.getElementById("ownProfileMenu");

        if (!menu) return;

        if (window.matchMedia("(max-width: 768px)").matches) {
            menu.style.position = "fixed";
            menu.style.left = "0";
            menu.style.right = "0";
            menu.style.bottom = "0";
            menu.style.top = "auto";
        } else {
            menu.style.position = "fixed";
            menu.style.width = "280px";

            const rect = button.getBoundingClientRect();
            const menuRect = menu.getBoundingClientRect();

            const left = Math.max(
                12,
                Math.min(
                    rect.right - menuRect.width,
                    window.innerWidth - menuRect.width - 12
                )
            );

            let top = rect.bottom + 8;

            if (top + menuRect.height > window.innerHeight - 12) {
                top = rect.top - menuRect.height - 8;
            }

            menu.style.left = `${left}px`;
            menu.style.top = `${Math.max(12, top)}px`;
        }

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    });
}

// Open and close using the three-dot button.
document.addEventListener("click", function(event) {
    const button = event.target.closest("#ownProfileMoreButton");

    if (button) {
        event.preventDefault();
        event.stopPropagation();

        const backdrop = document.getElementById("ownProfileMenuBackdrop");

        if (backdrop && !backdrop.hidden) {
            closeOwnProfileMenu();
        } else {
            openOwnProfileMenu();
        }

        return;
    }

    const backdrop = document.getElementById("ownProfileMenuBackdrop");

    if (backdrop && !backdrop.hidden && event.target === backdrop) {
        closeOwnProfileMenu();
    }
});

// Handle own-profile menu actions.
document.addEventListener("click", async function(event) {
    const actionButton = event.target.closest(
        "#ownProfileMenu [data-own-profile-action]"
    );

    if (!actionButton) return;

    event.preventDefault();
    event.stopPropagation();

    const action = actionButton.dataset.ownProfileAction;

    if (action === "edit") {
        closeOwnProfileMenu();
        openProfileEditor();
        return;
    }

    const profileId = currentUser?.id || currentProfile?.id;

    if (!profileId) {
        showPATRIODXToast("Your profile could not be identified.", "error");
        return;
    }

    const profileUrl = new URL(window.location.href);

    profileUrl.search = "";
    profileUrl.hash = "";
    profileUrl.searchParams.set("profile", profileId);

    const shareData = {
        title: "PATRIODX Profile",
        text: "Check out my profile on PATRIODX.",
        url: profileUrl.toString()
    };

    try {
        if (action === "copy") {
            await navigator.clipboard.writeText(shareData.url);

            closeOwnProfileMenu();

            showPATRIODXToast("Profile link copied!", "success");
            return;
        }

        if (action === "share") {
            closeOwnProfileMenu();

            if (navigator.share) {
                await navigator.share(shareData);
            } else {
                await navigator.clipboard.writeText(shareData.url);

                showPATRIODXToast("Profile link copied!", "success");
            }
        }
    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("Own profile menu error:", error);

            showPATRIODXToast(
                "Could not complete this action.",
                "error"
            );
        }
    }
});

// Keep clicks inside the menu from closing it.
document.getElementById("ownProfileMenu")
    ?.addEventListener("click", function(event) {
        event.stopPropagation();
    });

// Close with Escape.
document.addEventListener("keydown", function(event) {
    if (event.key === "Escape") {
        closeOwnProfileMenu();
    }
});
/* =========================================================
   PATRIODX PROFILE PHOTO CROPPING
========================================================= */

(function setupPATRIODXProfileCropping() {

    const avatarInput =
        document.getElementById("profileAvatarInput");

    const bannerInput =
        document.getElementById("profileBannerInput");

    const modal =
        document.getElementById("profileImageCropModal");

    const cropArea =
        document.querySelector(".profile-image-crop-area");

    const cropImage =
        document.getElementById("profileCropImage");

    const avatarPreview =
        document.getElementById("profileAvatarPreview");

    const bannerPreview =
        document.getElementById("profileBannerPreview");

    const zoomIn =
        document.getElementById("profileCropZoomIn");

    const zoomOut =
        document.getElementById("profileCropZoomOut");

    const applyButton =
        document.getElementById("applyProfileCrop");

    const cancelButton =
        document.getElementById("cancelProfileCrop");

    const closeButton =
        document.getElementById("closeProfileCrop");

    if (
        !avatarInput ||
        !bannerInput ||
        !modal ||
        !cropArea ||
        !cropImage
    ) {
        console.error(
            "PATRIODX photo cropper could not initialize."
        );
        return;
    }

    let cropState = null;
    let activeInput = null;
    let activePreview = null;
    let activeType = null;
    let sourceFile = null;
    let objectUrl = null;

    function clampImage() {

        if (!cropState) return;

        const width =
            cropState.imageWidth * cropState.scale;

        const height =
            cropState.imageHeight * cropState.scale;

        cropState.x = Math.min(
            0,
            Math.max(
                cropState.areaWidth - width,
                cropState.x
            )
        );

        cropState.y = Math.min(
            0,
            Math.max(
                cropState.areaHeight - height,
                cropState.y
            )
        );
    }

    function renderCropImage() {

        if (!cropState) return;

        clampImage();

        cropImage.style.width =
            `${cropState.imageWidth * cropState.scale}px`;

        cropImage.style.height =
            `${cropState.imageHeight * cropState.scale}px`;

        cropImage.style.left =
            `${cropState.x}px`;

        cropImage.style.top =
            `${cropState.y}px`;
    }

    function initializeCrop() {

        const areaWidth =
            cropArea.clientWidth;

        const areaHeight =
            cropArea.clientHeight;

        if (!areaWidth || !areaHeight) return;

        const imageWidth =
            cropImage.naturalWidth;

        const imageHeight =
            cropImage.naturalHeight;

     const baseScale = Math.max(
    areaWidth / imageWidth,
    areaHeight / imageHeight
);

const initialScale = baseScale * 1.5;

cropState = {
    areaWidth,
    areaHeight,
    imageWidth,
    imageHeight,
    scale: initialScale,
    baseScale,
    x: 0,
    y: 0,
    dragging: false,
    pointerX: 0,
    pointerY: 0
};

cropState.x =
    (areaWidth - imageWidth * initialScale) / 2;

cropState.y =
    (areaHeight - imageHeight * initialScale) / 2;

renderCropImage();
}

    function openCropper(file, input, type) {

        if (!file || !file.type.startsWith("image/")) {
            showPATRIODXToast(
                "Please select a valid image.",
                "warning"
            );
            input.value = "";
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            showPATRIODXToast(
                "Please choose an image smaller than 5 MB.",
                "warning"
            );
            input.value = "";
            return;
        }

        sourceFile = file;
        activeInput = input;
        activeType = type;

        activePreview = document.getElementById(
    type === "avatar"
        ? "profileAvatarPreview"
        : "profileBannerPreview"
);

if (!activePreview) {
    showPATRIODXToast(
        "Photo preview could not be found. Please try again.",
        "error"
    );
    return;
}

        cropArea.classList.toggle(
            "is-avatar",
            type === "avatar"
        );

        modal.style.display = "flex";

        document.body.classList.add(
            "patriodx-crop-active"
        );

        if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
        }

        objectUrl = URL.createObjectURL(file);

        cropImage.onload = function() {

            requestAnimationFrame(initializeCrop);

        };

        cropImage.onerror = function() {

            showPATRIODXToast(
                "This image could not be opened.",
                "error"
            );

            cancelCrop();
        };

        cropImage.src = objectUrl;
    }

    function closeCropper() {

        modal.style.display = "none";

        document.body.classList.remove(
            "patriodx-crop-active"
        );

        cropImage.onload = null;

        cropState = null;
        activeInput = null;
        activePreview = null;
        activeType = null;
        sourceFile = null;

        if (objectUrl) {
            URL.revokeObjectURL(objectUrl);
            objectUrl = null;
        }
    }

    function cancelCrop() {

        if (activeInput) {
            activeInput.value = "";
        }

        closeCropper();
    }

    function zoomImage(multiplier) {

        if (!cropState) return;

        const oldScale = cropState.scale;

        const newScale = Math.min(
            cropState.baseScale * 4,
            Math.max(
                cropState.baseScale,
                oldScale * multiplier
            )
        );

        const centerX =
            cropState.areaWidth / 2;

        const centerY =
            cropState.areaHeight / 2;

        const ratio =
            newScale / oldScale;

        cropState.x =
            centerX -
            (centerX - cropState.x) * ratio;

        cropState.y =
            centerY -
            (centerY - cropState.y) * ratio;

        cropState.scale = newScale;

        renderCropImage();
    }

    async function applyCrop() {

        if (
            !cropState ||
            !activeInput ||
            !activePreview ||
            !sourceFile
        ) {
            return;
        }

        const canvas =
            document.createElement("canvas");

        const outputWidth =
            activeType === "banner" ? 1500 : 800;

        const outputHeight =
            activeType === "banner" ? 500 : 800;

        canvas.width = outputWidth;
        canvas.height = outputHeight;

        const context =
            canvas.getContext("2d");

        if (!context) {
            showPATRIODXToast(
                "Photo editing is unavailable in this browser.",
                "error"
            );
            return;
        }

        const sourceX =
            -cropState.x / cropState.scale;

        const sourceY =
            -cropState.y / cropState.scale;

        const sourceWidth =
            cropState.areaWidth / cropState.scale;

        const sourceHeight =
            cropState.areaHeight / cropState.scale;

        context.drawImage(
            cropImage,
            sourceX,
            sourceY,
            sourceWidth,
            sourceHeight,
            0,
            0,
            outputWidth,
            outputHeight
        );

        const outputType =
            sourceFile.type === "image/png"
                ? "image/png"
                : "image/jpeg";

        try {

            const blob = await new Promise(resolve => {
                canvas.toBlob(
                    resolve,
                    outputType,
                    0.92
                );
            });

            if (!blob) {
                throw new Error("Photo processing failed.");
            }

            const extension =
                outputType === "image/png" ? "png" : "jpg";

            const croppedFile = new File(
                [blob],
                `patriodx-${activeType}-${Date.now()}.${extension}`,
                {
                    type: outputType,
                    lastModified: Date.now()
                }
            );

            const transfer =
                new DataTransfer();

            transfer.items.add(croppedFile);

            activeInput.files =
                transfer.files;

            const previewUrl =
                URL.createObjectURL(croppedFile);

          const previewElement = activePreview;

previewElement.src = previewUrl;
previewElement.style.display = "block";

previewElement.onload = function() {
    URL.revokeObjectURL(previewUrl);
    previewElement.onload = null;
};

            closeCropper();

            showPATRIODXToast(
                "Photo crop applied. Save your profile to upload it.",
                "success"
            );

        } catch (error) {

            console.error(
                "PATRIODX photo crop error:",
                error
            );

            showPATRIODXToast(
                "Could not process this photo. Please try again.",
                "error"
            );
        }
    }

    avatarInput.addEventListener("change", function() {

        if (this.files?.[0]) {
            openCropper(
                this.files[0],
                this,
                "avatar"
            );
        }

    });

    bannerInput.addEventListener("change", function() {

        if (this.files?.[0]) {
            openCropper(
                this.files[0],
                this,
                "banner"
            );
        }

    });

    cropArea.addEventListener(
        "pointerdown",
        function(event) {

            if (!cropState) return;

            cropState.dragging = true;

            cropState.pointerX = event.clientX;
            cropState.pointerY = event.clientY;

            cropArea.setPointerCapture(event.pointerId);

        }
    );

    cropArea.addEventListener(
        "pointermove",
        function(event) {

            if (!cropState?.dragging) return;

            cropState.x +=
                event.clientX - cropState.pointerX;

            cropState.y +=
                event.clientY - cropState.pointerY;

            cropState.pointerX = event.clientX;
            cropState.pointerY = event.clientY;

            renderCropImage();

        }
    );

    cropArea.addEventListener(
        "pointerup",
        function() {

            if (cropState) {
                cropState.dragging = false;
            }

        }
    );

    cropArea.addEventListener(
        "pointercancel",
        function() {

            if (cropState) {
                cropState.dragging = false;
            }

        }
    );

    zoomIn?.addEventListener(
        "click",
        () => zoomImage(1.15)
    );

    zoomOut?.addEventListener(
        "click",
        () => zoomImage(1 / 1.15)
    );

    applyButton?.addEventListener(
        "click",
        applyCrop
    );

    cancelButton?.addEventListener(
        "click",
        cancelCrop
    );

    closeButton?.addEventListener(
        "click",
        cancelCrop
    );

})();
