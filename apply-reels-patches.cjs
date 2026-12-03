const fs = require("fs");

const file = "script.js";
const backup = "script.js.before-reels-fix.bak";

let code = fs.readFileSync(file, "utf8");
const original = code;
let changes = 0;

function patch(name, pattern, replacement) {
    const matches = [...code.matchAll(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g"))];

    const expectedMatches = name === "Include Reel action buttons in statistics refresh" ? 2 : 1;

    if (matches.length !== expectedMatches) {
        throw new Error(
            `${name}: expected 1 match, found ${matches.length}. Nothing saved.`
        );
    }

    code = code.replace(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g"), replacement);
    changes++;
    console.log("PATCHED:", name);
}

// 1. Fetch the selected Reel and video feed concurrently.
patch(
    "Parallel Reels database queries",
    /const \{ data: selectedPost, error: selectedError \} =\s*await supabaseClient\s*\.from\("posts"\)\s*\.select\("\*"\)\s*\.eq\("id", postId\)\s*\.single\(\);\s*if \(selectedError \|\| !selectedPost\) \{\s*throw selectedError \|\| new Error\("Video post not found\."\);\s*\}\s*\/\/ Keep the existing post\/comments system pointed at this Reel\.\s*window\.currentProfileViewerPostData = selectedPost;\s*window\.currentProfileViewerPostId = selectedPost\.id;\s*const \{ data: videoPosts, error: videosError \} =\s*await supabaseClient\s*\.from\("posts"\)\s*\.select\("\*"\)\s*\.not\("video_url", "is", null\)\s*\.order\("created_at", \{ ascending: false \}\)\s*\.limit\(100\);/,
`const [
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
window.currentProfileViewerPostId = selectedPost.id;`
);

// 2. Load repost identities as well as repost counts.
patch(
    "Load Reel repost identities",
    /\/\/ Get real repost counts from the existing repost table\.\s*const repostCountsByPostId = \{\};[\s\S]*?\nposts\.forEach\(post => \{/,
`// Load Reel repost counts and the latest reposter.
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

posts.forEach(post => {`
);

// 3. Display repost attribution.
patch(
    "Display repost attribution",
    /const caption = document\.createElement\("div"\);\s*caption\.className = "patriodx-reel-caption";\s*caption\.textContent = post\.content \|\| "";\s*info\.append\(creator, caption\);/,
`const caption = document.createElement("div");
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

            info.append(creator, caption);`
);

// 4. Separate Like count and Like label.
patch(
    "Fix Reel Like markup",
    /likeButton\.innerHTML =\s*'<i data-lucide="heart"><\/i><span>' \+\s*\(post\.likes_count \|\| post\.like_count \|\| ""\) \+\s*'<\/span>';/,
`likeButton.innerHTML =
                '<i data-lucide="heart"></i>' +
                '<span class="social-action-count" data-action-count="likes">' +
                formatPATRIODXCount(
                    Number(post.likes_count || post.like_count || 0)
                ) +
                '</span>' +
                '<span class="social-action-label">Like</span>';`
);

// 5. Prevent Like clicks from overwriting the count.
patch(
    "Protect Like count",
    /button\.title = liked \? "Unlike" : "Like";\s*const label = button\.querySelector\("span"\);\s*if \(label\) \{\s*label\.textContent = liked \? "Liked" : "Like";\s*\}/,
`button.title = liked ? "Unlike" : "Like";

            const label = button.querySelector(".social-action-label");

            if (label) {
                label.textContent = liked ? "Liked" : "Like";
            }`
);

// 6. Make Comment count refresh work inside Reels.
patch(
    "Include Reel action buttons in statistics refresh",
    /document\.querySelectorAll\(\s*"\.social-post-actions-bar button\[data-post-id\]"\s*\)\.forEach\(button => \{/,
`document.querySelectorAll(
            ".social-post-actions-bar button[data-post-id], .patriodx-reel-actions button[data-post-id]"
        ).forEach(button => {`
);

// 7. Fix the duplicate repost count.
patch(
    "Fix duplicate repost count",
    /repostButton\.innerHTML =\s*'<i data-lucide="repeat-2"><\/i><span class="social-action-count">' \+\s*formatPATRIODXCount\(\s*repostCountsByPostId\[String\(post\.id\)\] \|\| 0\s*\) \+\s*'<\/span>';/,
`repostButton.innerHTML =
                '<i data-lucide="repeat-2"></i><span class="social-repost-count">' +
                formatPATRIODXCount(
                    repostCountsByPostId[String(post.id)] || 0
                ) +
                '</span>';`
);

// 8. Give the Comment button a post ID and reliable event handling.
patch(
    "Improve Reel Comment button",
    /const commentButton = document\.createElement\("button"\);\s*commentButton\.type = "button";\s*commentButton\.className = "patriodx-reel-action";\s*commentButton\.innerHTML =\s*'<i data-lucide="message-circle"><\/i><span class="social-action-count">' \+\s*formatPATRIODXCount\(Number\(post\.comments\) \|\| 0\) \+\s*'<\/span>';\s*commentButton\.addEventListener\("click", event => \{\s*event\.stopPropagation\(\);\s*if \(typeof openPATRIODXComments === "function"\) \{\s*openPATRIODXComments\(post\.id\);\s*\}\s*\}\);/,
`const commentButton = document.createElement("button");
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
            });`
);

// 9. Avoid unnecessary video metadata requests for off-screen Reels.
patch(
    "Defer off-screen Reel video loading",
    /video\.preload = "metadata";(?=\s*video\.muted = !window\.patriodxReelsSoundEnabled;)/,
`video.preload =
                String(post.id) === String(postId) ? "auto" : "none";`
);

// 10. Preserve the user's current sound preference.
patch(
    "Preserve selected Reel sound preference",
    /if \(selectedVideo\) \{\s*selectedVideo\.muted = true;/,
`if (selectedVideo) {
    selectedVideo.muted = !window.patriodxReelsSoundEnabled;`
);

// 11. Update the sound icon on all Reel controls when toggled.
patch(
    "Synchronize Reel sound controls",
    /soundButton\.innerHTML =\s*window\.patriodxReelsSoundEnabled\s*\?\s*'<i data-lucide="volume-2"><\/i>'\s*:\s*'<i data-lucide="volume-x"><\/i>';\s*if \(window\.lucide\) \{\s*window\.lucide\.createIcons\(\);\s*\}/,
`track.querySelectorAll(".patriodx-reel-sound").forEach(button => {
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
                }`
);

// 12. Initialize existing Like state and authoritative counts.
patch(
    "Initialize Reel Like states and counts",
    /setupPATRIODXReelsPlayback\(\);\s*\/\/ Start the selected Reel immediately, muted for autoplay compatibility\./,
`const reelPostIds = posts.map(post => String(post.id));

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

// Start the selected Reel immediately, muted for autoplay compatibility.`
);

if (code === original || changes !== 12) {
    throw new Error("Patch validation failed. No changes saved.");
}

if (fs.existsSync(backup)) {
    throw new Error(
        `${backup} already exists. Rename it before applying this patch.`
    );
}

fs.copyFileSync(file, backup);
fs.writeFileSync(file, code, "utf8");

console.log(`\nSUCCESS: ${changes} JavaScript patches applied.`);
console.log(`Backup created: ${backup}`);

