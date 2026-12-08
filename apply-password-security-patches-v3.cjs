const fs = require("fs");

const htmlFile = "index.html";
const jsFile = "script.js";

let html = fs.readFileSync(htmlFile, "utf8");
let js = fs.readFileSync(jsFile, "utf8");

const htmlLineEnding = html.includes("\r\n") ? "\r\n" : "\n";
const jsLineEnding = js.includes("\r\n") ? "\r\n" : "\n";

html = html.replace(/\r\n/g, "\n");
js = js.replace(/\r\n/g, "\n");

function replaceOnce(source, oldText, newText, label) {
    const first = source.indexOf(oldText);

    if (first === -1) {
        throw new Error("Could not find source anchor: " + label);
    }

    if (source.indexOf(oldText, first + oldText.length) !== -1) {
        throw new Error("Source anchor is not unique: " + label);
    }

    return source.slice(0, first) +
        newText +
        source.slice(first + oldText.length);
}

function setInputMinLength(source, id, expected, replacement) {
    const idMarker = `id="${id}"`;
    const idIndex = source.indexOf(idMarker);

    if (idIndex === -1) {
        throw new Error("Input not found: " + id);
    }

    const tagStart = source.lastIndexOf("<input", idIndex);
    const tagEnd = source.indexOf(">", idIndex);

    if (tagStart === -1 || tagEnd === -1) {
        throw new Error("Could not isolate input tag: " + id);
    }

    let tag = source.slice(tagStart, tagEnd + 1);
    const expectedAttribute = `minlength="${expected}"`;

    if (!tag.includes(expectedAttribute)) {
        throw new Error(
            `Expected ${expectedAttribute} in input ${id}.`
        );
    }

    tag = tag.replace(
        expectedAttribute,
        `minlength="${replacement}"`
    );

    return source.slice(0, tagStart) +
        tag +
        source.slice(tagEnd + 1);
}

// ---------------------------------------------------------
// 1. MAIN PASSWORD MODAL — index.html
// ---------------------------------------------------------

if (
    html.includes('id="patriodxCurrentPassword"') ||
    html.includes('id="changePasswordReauthCode"')
) {
    throw new Error("Main modal password fields already exist.");
}

const mainCurrentPassword = `
        <!-- CURRENT PASSWORD -->
        <div class="password-field">
            <label for="patriodxCurrentPassword">
                Current Password
            </label>
            <div class="password-input-wrapper">
                <input
                    type="password"
                    id="patriodxCurrentPassword"
                    placeholder="Enter your current password"
                    autocomplete="current-password"
                    required
                >
                <button
                    type="button"
                    class="password-toggle-button"
                    onclick="togglePasswordVisibility('patriodxCurrentPassword', this)"
                    aria-label="Show password"
                >
                    <i data-lucide="eye"></i>
                </button>
            </div>
        </div>

`;

html = replaceOnce(
    html,
    "        <!-- NEW PASSWORD -->",
    mainCurrentPassword + "        <!-- NEW PASSWORD -->",
    "main modal NEW PASSWORD marker"
);

html = setInputMinLength(html, "newPassword", 8, 6);
html = setInputMinLength(html, "confirmPassword", 8, 6);

const mainReauth = `
        <div
            id="changePasswordReauth"
            class="password-field"
            hidden
        >
            <label for="changePasswordReauthCode">
                Email Verification Code
            </label>
            <input
                type="text"
                id="changePasswordReauthCode"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                pattern="[0-9]{6}"
                placeholder="Enter the 6-digit code"
            >
            <small>
                Enter the verification code sent to your email.
            </small>
        </div>

`;

html = replaceOnce(
    html,
    '        <div\n            id="changePasswordMessage"',
    mainReauth + '        <div\n            id="changePasswordMessage"',
    "main modal changePasswordMessage"
);

// ---------------------------------------------------------
// 2. SHARED SUPABASE PASSWORD SECURITY HELPER — script.js
// ---------------------------------------------------------

if (js.includes("async function performPATRIODXSecurePasswordUpdate")) {
    throw new Error("Shared password helper already exists.");
}

const passwordHelper = `
/* =========================================================
   PATRIODX — SECURE PASSWORD UPDATE
   Supports current-password verification and email
   reauthentication for sessions older than 24 hours.
========================================================= */

async function performPATRIODXSecurePasswordUpdate({
    currentPassword,
    newPassword,
    nonce
}) {
    const attributes = {
        password: newPassword,
        current_password: currentPassword
    };

    if (nonce) {
        attributes.nonce = nonce;
    }

    const { error } =
        await supabaseClient.auth.updateUser(attributes);

    if (!error) {
        return { success: true };
    }

    if (
        error.code === "reauthentication_needed" &&
        !nonce
    ) {
        const { error: reauthenticationError } =
            await supabaseClient.auth.reauthenticate();

        if (reauthenticationError) {
            throw reauthenticationError;
        }

        return {
            success: false,
            reauthenticationRequired: true
        };
    }

    throw error;
}

`;

js = replaceOnce(
    js,
    "async function updatePATRIODXPassword() {",
    passwordHelper + "async function updatePATRIODXPassword() {",
    "main password handler"
);

// ---------------------------------------------------------
// 3. REPLACE MAIN MODAL PASSWORD HANDLER
// ---------------------------------------------------------

const handlerStart = js.indexOf(
    "async function updatePATRIODXPassword() {"
);

const handlerEnd = js.indexOf(
    "// DELETE ACCOUNT",
    handlerStart
);

if (handlerStart === -1 || handlerEnd === -1) {
    throw new Error("Could not locate main password handler boundaries.");
}

const newMainHandler = `async function updatePATRIODXPassword() {
    const currentPassword =
        document.getElementById("patriodxCurrentPassword")?.value || "";

    const newPassword =
        document.getElementById("newPassword")?.value || "";

    const confirmPassword =
        document.getElementById("confirmPassword")?.value || "";

    const reauthContainer =
        document.getElementById("changePasswordReauth");

    const reauthCode =
        document.getElementById("changePasswordReauthCode");

    const message =
        document.getElementById("changePasswordMessage");

    const button =
        document.getElementById("updatePasswordButton");

    function showMessage(text, type) {
        if (!message) return;

        message.textContent = text;
        message.className = "password-modal-message " + type;
        message.style.display = "block";
    }

    if (!currentUser) {
        showMessage("Please sign in again.", "error");
        return;
    }

    if (!currentPassword) {
        showMessage("Enter your current password.", "error");
        return;
    }

    if (newPassword.length < 6) {
        showMessage(
            "Password must be at least 6 characters.",
            "error"
        );
        return;
    }

    if (newPassword.length > 72) {
        showMessage(
            "Password cannot exceed 72 characters.",
            "error"
        );
        return;
    }

    if (newPassword !== confirmPassword) {
        showMessage("Passwords do not match.", "error");
        return;
    }

    const nonce = reauthContainer?.hidden
        ? ""
        : (reauthCode?.value || "").trim();

    if (
        reauthContainer &&
        !reauthContainer.hidden &&
        !/^[0-9]{6}$/.test(nonce)
    ) {
        showMessage(
            "Enter the 6-digit verification code sent to your email.",
            "error"
        );
        reauthCode?.focus();
        return;
    }

    button.disabled = true;
    button.innerHTML =
        '<i data-lucide="loader-circle"></i> Updating...';

    if (typeof lucide !== "undefined") {
        lucide.createIcons();
    }

    try {
        const result =
            await performPATRIODXSecurePasswordUpdate({
                currentPassword,
                newPassword,
                nonce
            });

        if (result.reauthenticationRequired) {
            reauthContainer.hidden = false;

            showMessage(
                "A 6-digit verification code has been sent to your email. Enter it above to continue.",
                "success"
            );

            reauthCode?.focus();
            return;
        }

        showMessage(
            "Password updated successfully.",
            "success"
        );

        button.innerHTML =
            '<i data-lucide="check"></i> Password Updated';

        document.getElementById(
            "patriodxCurrentPassword"
        ).value = "";

        if (reauthCode) reauthCode.value = "";

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }

        setTimeout(() => {
            closeChangePasswordModal();
        }, 1500);

    } catch (error) {
        console.error("Password update error:", error);

        showMessage(
            error.message || "Could not update your password.",
            "error"
        );

    } finally {
        button.disabled = false;

        if (
            button.innerText.includes("Updating")
        ) {
            button.innerHTML =
                '<i data-lucide="shield-check"></i> Update Password';
        }

        if (typeof lucide !== "undefined") {
            lucide.createIcons();
        }
    }
}

`;

js = js.slice(0, handlerStart) +
    newMainHandler +
    js.slice(handlerEnd);

// ---------------------------------------------------------
// 4. SETTINGS PASSWORD FORM — DYNAMIC HTML IN script.js
// ---------------------------------------------------------

if (
    js.includes('id="patriodxCurrentPasswordSettings"') ||
    js.includes('id="patriodxPasswordReauthCode"')
) {
    throw new Error("Settings password fields already exist.");
}

js = replaceOnce(
    js,
    '    <label for="patriodxNewPassword">New password</label>',
    `    <label for="patriodxCurrentPasswordSettings">Current password</label>
    <input
        type="password"
        id="patriodxCurrentPasswordSettings"
        autocomplete="current-password"
        required
    >

    <label for="patriodxNewPassword">New password</label>`,
    "Settings new-password label"
);

js = setInputMinLength(
    js,
    "patriodxNewPassword",
    8,
    6
);

js = setInputMinLength(
    js,
    "patriodxConfirmPassword",
    8,
    6
);

const settingsReauth = `    <div
        id="patriodxPasswordReauth"
        hidden
    >
        <label for="patriodxPasswordReauthCode">
            Email verification code
        </label>
        <input
            type="text"
            id="patriodxPasswordReauthCode"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            pattern="[0-9]{6}"
            placeholder="Enter the 6-digit code"
        >
        <small>
            Enter the verification code sent to your email.
        </small>
    </div>

    <div
        id="patriodxPasswordMessage"
        role="status"
        aria-live="polite"
    ></div>

`;

js = replaceOnce(
    js,
    '    <button type="submit" class="primary-btn">\n        Update Password\n    </button>',
    settingsReauth +
    '    <button type="submit" class="primary-btn">\n        Update Password\n    </button>',
    "Settings password submit button"
);

// ---------------------------------------------------------
// 5. ADD SETTINGS PASSWORD FORM SUBMISSION HANDLER
// ---------------------------------------------------------

const settingsHandlerAnchor =
    "    patriodxAccountDetailsInitialized = true;";

const settingsHandler = `
    document
        .getElementById("patriodxChangePasswordForm")
        .addEventListener("submit", async event => {

            event.preventDefault();

            if (!currentUser) {
                showPATRIODXToast(
                    "Please sign in again.",
                    "warning"
                );
                return;
            }

            const currentPassword =
                document.getElementById(
                    "patriodxCurrentPasswordSettings"
                ).value;

            const newPassword =
                document.getElementById(
                    "patriodxNewPassword"
                ).value;

            const confirmPassword =
                document.getElementById(
                    "patriodxConfirmPassword"
                ).value;

            const reauthContainer =
                document.getElementById(
                    "patriodxPasswordReauth"
                );

            const reauthCode =
                document.getElementById(
                    "patriodxPasswordReauthCode"
                );

            const message =
                document.getElementById(
                    "patriodxPasswordMessage"
                );

            const submitButton =
                event.currentTarget.querySelector(
                    'button[type="submit"]'
                );

            if (!currentPassword) {
                showPATRIODXToast(
                    "Enter your current password.",
                    "warning"
                );
                return;
            }

            if (newPassword.length < 6) {
                showPATRIODXToast(
                    "Password must be at least 6 characters.",
                    "warning"
                );
                return;
            }

            if (newPassword.length > 72) {
                showPATRIODXToast(
                    "Password cannot exceed 72 characters.",
                    "warning"
                );
                return;
            }

            if (newPassword !== confirmPassword) {
                showPATRIODXToast(
                    "Passwords do not match.",
                    "warning"
                );
                return;
            }

            const nonce = reauthContainer.hidden
                ? ""
                : (reauthCode.value || "").trim();

            if (
                !reauthContainer.hidden &&
                !/^[0-9]{6}$/.test(nonce)
            ) {
                showPATRIODXToast(
                    "Enter the 6-digit verification code.",
                    "warning"
                );
                reauthCode.focus();
                return;
            }

            submitButton.disabled = true;
            submitButton.textContent = "Updating...";

            try {
                const result =
                    await performPATRIODXSecurePasswordUpdate({
                        currentPassword,
                        newPassword,
                        nonce
                    });

                if (result.reauthenticationRequired) {
                    reauthContainer.hidden = false;

                    message.textContent =
                        "A 6-digit verification code has been sent to your email.";

                    reauthCode.focus();

                    showPATRIODXToast(
                        "Check your email for the verification code.",
                        "success"
                    );

                    return;
                }

                message.textContent =
                    "Password updated successfully.";

                document.getElementById(
                    "patriodxCurrentPasswordSettings"
                ).value = "";

                document.getElementById(
                    "patriodxNewPassword"
                ).value = "";

                document.getElementById(
                    "patriodxConfirmPassword"
                ).value = "";

                reauthCode.value = "";
                reauthContainer.hidden = true;

                showPATRIODXToast(
                    "Your password has been updated successfully.",
                    "success"
                );

                submitButton.textContent = "Password Updated";

            } catch (error) {
                console.error(
                    "Settings password update error:",
                    error
                );

                message.textContent =
                    error.message ||
                    "Could not update your password.";

                showPATRIODXToast(
                    error.message ||
                    "Could not update your password.",
                    "error"
                );

            } finally {
                submitButton.disabled = false;

                if (
                    submitButton.textContent === "Updating..."
                ) {
                    submitButton.textContent = "Update Password";
                }
            }
        });

`;

js = replaceOnce(
    js,
    settingsHandlerAnchor,
    settingsHandler + settingsHandlerAnchor,
    "Settings initialization marker"
);

// ---------------------------------------------------------
// 6. VALIDATE EVERYTHING BEFORE WRITING
// ---------------------------------------------------------

const requiredHtml = [
    'id="patriodxCurrentPassword"',
    'id="newPassword"',
    'minlength="6"',
    'id="changePasswordReauthCode"',
    'id="changePasswordMessage"'
];

for (const item of requiredHtml) {
    if (!html.includes(item)) {
        throw new Error("HTML validation failed: " + item);
    }
}

const requiredJs = [
    "performPATRIODXSecurePasswordUpdate",
    "current_password: currentPassword",
    "auth.reauthenticate()",
    "reauthentication_needed",
    'id="patriodxCurrentPasswordSettings"',
    'id="patriodxPasswordReauthCode"',
    'id="patriodxNewPassword"',
    'id="patriodxConfirmPassword"',
    "Password must be at least 6 characters."
];

for (const item of requiredJs) {
    if (!js.includes(item)) {
        throw new Error("JavaScript validation failed: " + item);
    }
}

if (
    js.includes('id="patriodxNewPassword"\n        minlength="8"') ||
    js.includes('id="patriodxConfirmPassword"\n        minlength="8"')
) {
    throw new Error("An old 8-character Settings minimum remains.");
}

// ---------------------------------------------------------
// 7. BACK UP, THEN WRITE
// ---------------------------------------------------------

const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

fs.copyFileSync(
    htmlFile,
    `${htmlFile}.before-password-security-${timestamp}.bak`
);

fs.copyFileSync(
    jsFile,
    `${jsFile}.before-password-security-${timestamp}.bak`
);

fs.writeFileSync(
    htmlFile,
    html.replace(/\n/g, htmlLineEnding),
    "utf8"
);
fs.writeFileSync(
    jsFile,
    js.replace(/\n/g, jsLineEnding),
    "utf8"
);

console.log("SUCCESS: PATRIODX password security patch applied.");
console.log("Updated: index.html");
console.log("Updated: script.js");
console.log("Backups created before writing.");
console.log("Password minimum: 6 characters.");
console.log("Maximum password length: 72 characters.");
console.log("Password recovery and auth.html were not modified.");
