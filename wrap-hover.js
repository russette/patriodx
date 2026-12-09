/*
  wrap-hover.js
  Moves every ":hover" style into a media query that only phones-with-a-mouse
  or computers use, so tapping on a phone no longer leaves buttons "stuck" purple.

  Usage:  node wrap-hover.js style.css
*/
const fs = require("fs");

const file = process.argv[2];
if (!file) {
    console.error("Usage: node wrap-hover.js style.css");
    process.exit(1);
}

const input = fs.readFileSync(file, "utf8");
const HOVER_QUERY = "@media (hover: hover) and (pointer: fine)";

// Find the matching "}" for a "{" at position `open`
function findClose(css, open) {
    let depth = 0;
    for (let i = open; i < css.length; i++) {
        const ch = css[i];

        if (ch === "/" && css[i + 1] === "*") {
            const end = css.indexOf("*/", i + 2);
            i = end === -1 ? css.length : end + 1;
            continue;
        }

        if (ch === '"' || ch === "'") {
            for (i++; i < css.length && css[i] !== ch; i++) {
                if (css[i] === "\\") i++;
            }
            continue;
        }

        if (ch === "{") depth++;
        if (ch === "}") {
            depth--;
            if (depth === 0) return i;
        }
    }
    return -1;
}

// Split "a, b, :is(c, d)" on top-level commas only
function splitSelectors(list) {
    const parts = [];
    let depth = 0;
    let current = "";

    for (const ch of list) {
        if (ch === "(" || ch === "[") depth++;
        if (ch === ")" || ch === "]") depth--;

        if (ch === "," && depth === 0) {
            parts.push(current);
            current = "";
        } else {
            current += ch;
        }
    }

    if (current.trim()) parts.push(current);
    return parts;
}

let wrappedRules = 0;

function transform(css) {
    let out = "";
    let i = 0;

    while (i < css.length) {
        // copy whitespace and comments untouched
        const rest = css.slice(i);
        const lead = rest.match(/^(\s+|\/\*[\s\S]*?\*\/)/);
        if (lead) {
            out += lead[0];
            i += lead[0].length;
            continue;
        }

        // read the prelude (selector or at-rule header)
        let j = i;
        while (j < css.length && css[j] !== "{" && css[j] !== ";") {
            if (css[j] === "/" && css[j + 1] === "*") {
                const end = css.indexOf("*/", j + 2);
                j = end === -1 ? css.length : end + 2;
                continue;
            }
            j++;
        }

        if (j >= css.length) {
            out += css.slice(i);
            break;
        }

        if (css[j] === ";") {
            out += css.slice(i, j + 1);
            i = j + 1;
            continue;
        }

        const close = findClose(css, j);
        if (close === -1) {
            out += css.slice(i);
            break;
        }

        const prelude = css.slice(i, j);
        const body = css.slice(j + 1, close);
        const trimmed = prelude.trim();

        if (trimmed.startsWith("@")) {
            const name = trimmed.slice(1).split(/[\s({]/)[0].toLowerCase();

            if (["media", "supports", "layer", "container"].includes(name)) {
                out += prelude + "{" + transform(body) + "}";
            } else {
                out += css.slice(i, close + 1); // keyframes, font-face...
            }
        } else if (trimmed.includes(":hover")) {
            const selectors = splitSelectors(prelude);
            const hover = selectors.filter(s => s.includes(":hover"));
            const normal = selectors.filter(s => !s.includes(":hover"));

            if (normal.length) {
                out += normal.map(s => s.trim()).join(",\n") + " {" + body + "}\n";
            }

            out += HOVER_QUERY + " {\n" +
                hover.map(s => s.trim()).join(",\n") + " {" + body + "}\n}";
            wrappedRules++;
        } else {
            out += css.slice(i, close + 1);
        }

        i = close + 1;
    }

    return out;
}

const result = transform(input);

fs.copyFileSync(file, file + ".backup");
fs.writeFileSync(file, result, "utf8");

console.log(`Done. ${wrappedRules} hover rules moved into a hover-only media query.`);
console.log(`Your original is saved as ${file}.backup`);