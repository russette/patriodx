const fs = require("fs");

function stop(message) {
    console.error("PATCH STOPPED:", message);
    process.exit(1);
}

function replaceOnce(source, oldText, newText, label) {
    const first = source.indexOf(oldText);
    if (first < 0) stop(`Could not find ${label}.`);
    if (source.indexOf(oldText, first + oldText.length) !== -1) {
        stop(`Multiple matches found for ${label}.`);
    }
    return source.slice(0, first) + newText + source.slice(first + oldText.length);
}

let html = fs.readFileSync("index.html", "utf8");
let js = fs.readFileSync("script.js", "utf8");

if (js.includes("async function updatePATRIODXPasswordSecurely")) {
    stop("The shared password helper already exists. Inspect before applying again.");
}

/* 1. Add current-password field to the main modal. */

html = replaceOnce(
    html,
    "        <!-- NEW PASSWORD -->",
`        <!-- CURRENT PASSWORD -->

        <div class="password-field">
            <label for="currentPassword">Current Password</label>
            <div class="password-input-wrapper">
                <input
                    type="password"
                    id="currentPassword"
                    placeholder="Enter current password"
                    autocomplete="current-password"
                    required
                >
                <button
                    type="button"
                    class="password-toggle-button"
                    onclick="togglePasswordVisibility('currentPassword', this)"
                    aria-label="Show password"
                >
                    <i data-lucide="eye"></i>
                </button>
            </div>
        </div>


        <!-- NEW PASSWORD -->`,
    "main modal current-password insertion"
);

/* 2. Change the main modal minimums to six. */

for (const id of ["newPassword", "confirmPassword"]) {
    const pattern = new RegExp(
        `(<input[\\s\\S]*?id="${id}"[\\s\\S]*?minlength=")8(")`
    );

    const match = html.match(pattern);
    if (!match) stop(`Could not find minlength for main modal ${id}.`);

    html = html.replace(pattern, "$16$2");
}

/* 3. Add the main modal reauthentication field. */

html = replaceOnce(
    html,
    `        <div
            id="changePasswordMessage"`,
`        <div id="changePasswordReauthContainer" hidden>
            <label for="changePasswordReauthCode">
                Six-digit verification code
            </label>
            <input
                type="text"
                id="changePasswordReauthCode"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                pattern="[0-9]{6}"
                aria-label="Six-digit verification code"
            >
            <small>
                Enter the six-digit code sent to your account email.
            </small>
        </div>


        <div
            id="changePasswordMessage"`,
    "main modal reauthentication field"
);

/* 4. Add current-password field to Settings form. */

js = replaceOnce(
    js,
    `       <form id="patriodxChangePasswordForm" class="settings-card">

    <label for="patriodxNewPassword">New password</label>`,
`       <form id="patriodxChangePasswordForm" class="settings-card">

    <label for="patriodxCurrentPassword">Current password</label>
    <input
        type="password"
        id="patriodxCurrentPassword"
        autocomplete="current-password"
        required
    >

    <label for="patriodxNewPassword">New password</label>`,
    "Settings current-password field"
);

/* 5. Change Settings minimums to six. */

for (const id of ["patriodxNewPassword", "patriodxConfirmPassword"]) {
    const pattern = new RegExp(
        `(<input[\\s\\S]*?id="${id}"[\\s\\S]*?minlength=")8(")`
    );

    const match = js.match(pattern);
    if (!match) stop(`Could not find minlength for Settings ${id}.`);

    js = js.replace(pattern, "$16$2");
}

/* 6. Add Settings reauthentication UI and message. */

js = replaceOnce(
    js,
    `    <button type="submit" class="primary-btn">
        Update Password
    </button>`,
`    <div id="patriodxPasswordReauthContainer" hidden>
        <label for="patriodxPasswordReauthCode">
            Six-digit verification code
        </label>
        <input
            type="text"
            id="patriodxPasswordReauthCode"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            pattern="[0-9]{6}"
            aria-label="Six-digit verification code"
        >
        <small>
            Enter the six-digit code sent to your account email.
        </small>
    </div>

    <p id="patriodxPasswordMessage" role="status" aria-live="polite"></p>

    <button
        type="submit"
        class="primary-btn"
        id="patriodxUpdatePasswordButton"
    >
        Update Password
    </button>`,
    "Settings reauthentication UI"
);

/* 7. Add shared Supabase password-update helper. */

const mainFunctionMarker = "async function updatePATRIODXPassword() {";

if (!js.includes(mainFunctionMarker)) {
    stop("Could not find the main password handler.");
}

const helper = `async function updatePATRIODXPasswordSecurely(
    currentPassword,
    newPassword,
    nonce = ""
) {
    const attributes = {
        password: newPassword,
        current_password: currentPassword
    };

    if (nonce) {
        attributes.nonce = nonce;
    }

    const { error } = await supabaseClient.auth.updateUser(attributes);

    if (error && error.code === "reauthentication_needed" && !nonce) {
        const { error: reauthError } =
            await supabaseClient.auth.reauthenticate();

        if (reauthError) {
            return { error: reauthError };
        }

        return {
            error: null,
            reauthenticationRequired: true
        };
    }

    return {
        error: error || null,
        reauthenticationRequired: false
    };
}


`;

js = replaceOnce(
    js,
    mainFunctionMarker,
    helper + mainFunctionMarker,
    "shared secure password helper insertion"
);

/* 8. Replace the main modal handler, retaining its existing close behavior. */

const functionStart = js.indexOf(mainFunctionMarker);
const functionEndMarker = "// DELETE ACCOUNT";
const functionEnd = js.indexOf(functionEndMarker, functionStart);

if (functionEnd < 0) {
    stop("Could not locate the end of the main password handler.");
}

const newMainHandler = `async function updatePATRIODXPassword() {
    const currentPassword =
        document.getElementById("currentPassword")?.value || "";

    const newPassword =
        document.getElementById("newPassword")?.value || "";

    const confirmPassword =
        document.getElementById("confirmPassword")?.value || "";

    const message =
        document.getElementById("changePasswordMessage");

    const button =
        document.getElementById("updatePasswordButton");

    const reauthContainer =
        document.getElementById("changePasswordReauthContainer");

    const reauthInput =
        document.getElementById("changePasswordReauthCode");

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
        showMessage("Password must be at least 6 characters.", "error");
        return;
    }

    if (newPassword.length > 72) {
        showMessage("Password cannot exceed 72 characters.", "error");
        return;
    }

    if (newPassword !== confirmPassword) {
        showMessage("Passwords do not match.", "error");
        return;
    }

    const nonceRequired = reauthContainer && !reauthContainer.hidden;

    const nonce = nonceRequired
        ? (reauthInput?.value || "").replace(/[^0-9]/g, "").slice(0, 6)
        : "";

    if (nonceRequired && !/^[0-9]{6}$/.test(nonce)) {
        showMessage("Enter the complete six-digit verification code.", "error");
        reauthInput?.focus();
        return;
    }

    if (!button) return;

    const originalButtonHTML =
        '<i data-lucide="shield-check"></i> Update Password';

    button.disabled = true;
    button.innerHTML =
        '<i data-lucide="loader-circle"></i> Updating...';

    if (typeof lucide !== "undefined") lucide.createIcons();

    let passwordUpdated = false;

    try {
        const result = await updatePATRIODXPasswordSecurely(
            currentPassword,
            newPassword,
            nonce
        );

        if (result.reauthenticationRequired) {
            reauthContainer.hidden = false;

            showMessage(
                "We sent a six-digit verification code to your account email. Enter it above to finish changing your password.",
                "info"
            );

            reauthInput?.focus();
            return;
        }

        if (result.error) throw result.error;

        passwordUpdated = true;

        showMessage("Password updated successfully.", "success");

        document.getElementById("currentPassword").value = "";
        document.getElementById("newPassword").value = "";
        document.getElementById("confirmPassword").value = "";

        if (reauthInput) reauthInput.value = "";
        if (reauthContainer) reauthContainer.hidden = true;

        button.innerHTML =
            '<i data-lucide="check"></i> Password Updated';

        if (typeof lucide !== "undefined") lucide.createIcons();

        setTimeout(() => {
            closeChangePasswordModal();
        }, 1500);

    } catch (error) {
        console.error("Password update error:", error);

        showMessage(
            error?.message || "Could not update your password.",
            "error"
        );

    } finally {
        if (!passwordUpdated) {
            button.disabled = false;
            button.innerHTML = originalButtonHTML;

            if (typeof lucide !== "undefined") lucide.createIcons();
        }
    }
}


`;

js = js.slice(0, functionStart) +
    newMainHandler +
    js.slice(functionEnd);

/* 9. Add the missing Settings password form handler. */

const initializedMarker = "    patriodxAccountDetailsInitialized = true;";
const initializedIndex = js.indexOf(initializedMarker);

if (initializedIndex < 0) {
    stop("Could not find Settings initialization marker.");
}

const settingsHandler = `    const passwordForm =
        document.getElementById("patriodxChangePasswordForm");

    if (passwordForm) {
        let passwordReauthenticationPending = false;

        const nonceInput =
            document.getElementById("patriodxPasswordReauthCode");

        const nonceContainer =
            document.getElementById("patriodxPasswordReauthContainer");

        const passwordMessage =
            document.getElementById("patriodxPasswordMessage");

        const passwordButton =
            document.getElementById("patriodxUpdatePasswordButton");

        passwordForm.addEventListener("submit", async event => {
            event.preventDefault();

            const currentPassword =
                document.getElementById("patriodxCurrentPassword")?.value || "";

            const newPassword =
                document.getElementById("patriodxNewPassword")?.value || "";

            const confirmPassword =
                document.getElementById("patriodxConfirmPassword")?.value || "";

            function showPasswordMessage(text, type) {
                passwordMessage.textContent = text;
                passwordMessage.dataset.state = type || "";
            }

            if (!currentUser) {
                showPasswordMessage("Please sign in again.", "error");
                return;
            }

            if (!currentPassword) {
                showPasswordMessage("Enter your current password.", "error");
                return;
            }

            if (newPassword.length < 6) {
                showPasswordMessage(
                    "Password must be at least 6 characters.",
                    "error"
                );
                return;
            }

            if (newPassword.length > 72) {
                showPasswordMessage(
                    "Password cannot exceed 72 characters.",
                    "error"
                );
                return;
            }

            if (newPassword !== confirmPassword) {
                showPasswordMessage("Passwords do not match.", "error");
                return;
            }

            const nonce = passwordReauthenticationPending
                ? (nonceInput?.value || "").replace(/[^0-9]/g, "").slice(0, 6)
                : "";

            if (passwordReauthenticationPending &&
                !/^[0-9]{6}$/.test(nonce)) {
                showPasswordMessage(
                    "Enter the complete six-digit verification code.",
                    "error"
                );
                nonceInput?.focus();
                return;
            }

            if (!passwordButton) return;

            const originalButtonText = "Update Password";

            passwordButton.disabled = true;
            passwordButton.textContent = "Updating...";
            showPasswordMessage("", "");

            let passwordUpdated = false;

            try {
                const result = await updatePATRIODXPasswordSecurely(
                    currentPassword,
                    newPassword,
                    nonce
                );

                if (result.reauthenticationRequired) {
                    passwordReauthenticationPending = true;
                    nonceContainer.hidden = false;

                    showPasswordMessage(
                        "We sent a six-digit verification code to your account email. Enter it above to finish changing your password.",
                        "info"
                    );

                    nonceInput?.focus();
                    return;
                }

                if (result.error) throw result.error;

                passwordUpdated = true;
                passwordReauthenticationPending = false;

                document.getElementById("patriodxCurrentPassword").value = "";
                document.getElementById("patriodxNewPassword").value = "";
                document.getElementById("patriodxConfirmPassword").value = "";

                if (nonceInput) nonceInput.value = "";
                nonceContainer.hidden = true;

                showPasswordMessage(
                    "Password updated successfully.",
                    "success"
                );

                passwordButton.textContent = "Password Updated";

            } catch (error) {
                console.error("Settings password update error:", error);

                showPasswordMessage(
                    error?.message || "Could not update your password.",
                    "error"
                );

            } finally {
                if (!passwordUpdated) {
                    passwordButton.disabled = false;
                    passwordButton.textContent = originalButtonText;
                }
            }
        });

        nonceInput?.addEventListener("input", () => {
            nonceInput.value =
                nonceInput.value.replace(/[^0-9]/g, "").slice(0, 6);
        });
    }

`;

js = js.slice(0, initializedIndex) +
    settingsHandler +
    js.slice(initializedIndex);

/* 10. Validate all expected changes before writing either file. */

const checks = [
    [html.includes('id="currentPassword"'), "Main modal current-password field"],
    [html.includes('id="changePasswordReauthCode"'), "Main modal reauthentication field"],
    [html.includes('id="patriodxCurrentPassword"') === false, "No Settings markup accidentally inserted into HTML"],
    [js.includes("current_password: currentPassword"), "Supabase current_password property"],
    [js.includes("auth.reauthenticate()"), "Supabase reauthentication call"],
    [js.includes('id="patriodxCurrentPassword"'), "Settings current-password field"],
    [js.includes("patriodxChangePasswordForm"), "Settings password submit handler"],
    [js.includes('id="patriodxPasswordReauthCode"'), "Settings reauthentication field"]
];

for (const [passed, label] of checks) {
    if (!passed) stop(`Validation failed: ${label}`);
}

fs.copyFileSync("index.html", "index.html.before-password-security.bak");
fs.copyFileSync("script.js", "script.js.before-password-security.bak");

fs.writeFileSync("index.html", html, "utf8");
fs.writeFileSync("script.js", js, "utf8");

console.log("PATCHED: Main modal current-password field");
console.log("PATCHED: Main modal six-character password minimum");
console.log("PATCHED: Main modal six-digit reauthentication field");
console.log("PATCHED: Shared Supabase current_password helper");
console.log("PATCHED: Supabase reauthentication handling");
console.log("PATCHED: Main modal password update handler");
console.log("PATCHED: Settings password fields and six-character minimum");
console.log("PATCHED: Settings password submit handler");
console.log("BACKUPS: index.html.before-password-security.bak");
console.log("BACKUPS: script.js.before-password-security.bak");
