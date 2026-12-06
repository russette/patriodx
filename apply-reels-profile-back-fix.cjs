const fs = require("fs");

const file = "script.js";
let source = fs.readFileSync(file, "utf8");

const anchor = `    if (viewer.getAttribute("aria-hidden") === "false") {
        return;
    }

    window.patriodxReelsReturnScrollY = window.scrollY;`;

const replacement = `    if (viewer.getAttribute("aria-hidden") === "false") {
        return;
    }

    // A fresh Reel opened from a feed or profile must not inherit
    // an old Reel-to-creator-profile return context.
    // Nested Reel profile flows keep their state while the viewer is open.
    window.patriodxReelProfileReturnState = null;
    window.patriodxReelCommentProfileReturnState = null;

    window.patriodxReelsReturnScrollY = window.scrollY;`;

const count = source.split(anchor).length - 1;

if (count !== 1) {
    console.error(`STOP: Expected one exact insertion point; found ${count}. No changes saved.`);
    process.exit(1);
}

source = source.replace(anchor, replacement);
fs.writeFileSync(file, source, "utf8");

console.log("PATCHED: Clear stale nested Reel return states when opening a fresh Reel.");
