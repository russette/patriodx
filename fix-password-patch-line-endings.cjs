const fs = require("fs");

const file = "apply-password-security-patches-v3.cjs";
let source = fs.readFileSync(file, "utf8");

const oldRead = `let html = fs.readFileSync(htmlFile, "utf8");
let js = fs.readFileSync(jsFile, "utf8");`;

const newRead = `let html = fs.readFileSync(htmlFile, "utf8");
let js = fs.readFileSync(jsFile, "utf8");

const htmlLineEnding = html.includes("\\r\\n") ? "\\r\\n" : "\\n";
const jsLineEnding = js.includes("\\r\\n") ? "\\r\\n" : "\\n";

html = html.replace(/\\r\\n/g, "\\n");
js = js.replace(/\\r\\n/g, "\\n");`;

if (!source.includes(oldRead)) {
    throw new Error("Could not locate the patch script's file-reading section.");
}

source = source.replace(oldRead, newRead);

const oldWrite = `fs.writeFileSync(htmlFile, html, "utf8");
fs.writeFileSync(jsFile, js, "utf8");`;

const newWrite = `fs.writeFileSync(
    htmlFile,
    html.replace(/\\n/g, htmlLineEnding),
    "utf8"
);
fs.writeFileSync(
    jsFile,
    js.replace(/\\n/g, jsLineEnding),
    "utf8"
);`;

if (!source.includes(oldWrite)) {
    throw new Error("Could not locate the patch script's file-writing section.");
}

source = source.replace(oldWrite, newWrite);

fs.writeFileSync(file, source, "utf8");
console.log("PATCH SCRIPT CORRECTED: Windows line endings are now handled.");
