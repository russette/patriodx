const fs = require("fs");

const file = "apply-password-security-patches-v2.cjs";
let source = fs.readFileSync(file, "utf8");

// Correct over-escaped regular-expression sequences in the patch script.
source = source.replaceAll("\\\\\\\\", "\\\\");

fs.writeFileSync(file, source, "utf8");
console.log("Corrected regular-expression escaping in the patch script.");
