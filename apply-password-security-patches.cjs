const fs = require("fs");

function fail(message) {
  console.error("PATCH STOPPED:", message);
  process.exit(1);
}

function replaceExactlyOnce(source, search, replacement, label) {
  const first = source.indexOf(search);
  if (first < 0) fail(`Could not find ${label}.`);
  if (source.indexOf(search, first + search.length) >= 0) {
    fail(`Found more than one match for ${label}; no changes saved.`);
  }
  return source.slice(0, first) + replacement + source.slice(first + search.length);
}

function insertBeforeUnique(source, marker, insertion, label) {
  const index = source.indexOf(marker);
  if (index < 0) fail(`Could not find insertion point for ${label}.`);
  if (source.indexOf(marker, index + marker.length) >= 0) {
    fail(`Found multiple insertion points for ${label}; no changes saved.`);
  }
  return source.slice(0, index) + insertion + source.slice(index);
}

const htmlPath = "index.html";
const jsPath = "script.js";

let html = fs.readFileSync(htmlPath, "utf8");
let js = fs.readFileSync(jsPath, "utf8");

if (html.includes('id="changePasswordReauthContainer"')) {
  fail("The main password modal appears to have already been patched.");
}
if (js.includes("updatePATRIODXPasswordSecurely")) {
  fail("The shared secure password helper already exists. Inspect the current patch before proceeding.");
}

/* ---------------------------------------------------------
   1. MAIN CHANGE-PASSWORD MODAL — index.html
--------------------------------------------------------- */

const modalInputMatch = html.match(/<input\b(?=[^>]*\bid=["']newPassword["'])[^>]*>/);
if (!modalInputMatch) fail('Could not find the main modal input with id="newPassword".');

const modalLabelStart = html.lastIndexOf("<label", modalInputMatch.index);
if (modalLabelStart < 0 || modalInputMatch.index - modalLabelStart > 400) {
  fail("Could not safely locate the New Password label in the main modal.");
}

html = html.slice(0, modalLabelStart) +
`<label for="currentPassword">Current password</label>
<input type="password" id="currentPassword" autocomplete="current-password" required>

` + html.slice(modalLabelStart);

for (const id of ["newPassword", "confirmPassword"]) {
  const pattern = new RegExp(`<input\\\\b(?=[^>]*\\\\bid=["']${id}["'])[^>]*>`);
  const match = html.match(pattern);
  if (!match) fail(`Could not find main modal input ${id}.`);
  const updated = match[0].replace(/minlength=["']8["']/, 'minlength="6"');
  if (updated === match[0]) fail(`Could not update minlength for ${id}.`);
  html = html.replace(match[0], updated);
}

const modalButtonMarker = 'id="updatePasswordButton"';
const modalButtonIndex = html.indexOf(modalButtonMarker);
if (modalButtonIndex < 0) fail("Could not find the main modal Update Password button.");

const modalButtonTagStart = html.lastIndexOf("<button", modalButtonIndex);
if (modalButtonTagStart < 0) fail("Could not locate the main modal button element.");

html = html.slice(0, modalButtonTagStart) +
`<div id="changePasswordReauthContainer" hidden>
  <label for="changePasswordReauthCode">Six-digit verification code</label>
  <input
    type="text"
    id="changePasswordReauthCode"
    inputmode="numeric"
    autocomplete="one-time-code"
    maxlength="6"
    pattern="[0-9]{6}"
    aria-label="Six-digit verification code"
  >
  <small>Enter the six-digit code sent to your account email.</small>
</div>
` + html.slice(modalButtonTagStart);

/* ---------------------------------------------------------
   2. SETTINGS CHANGE-PASSWORD FORM — script.js markup
--------------------------------------------------------- */

const settingsNewLabel = '<label for="patriodxNewPassword">New password</label>';
if (!js.includes(settingsNewLabel)) {
  fail("Could not find the Settings New Password label. No files have been saved.");
}

js = replaceExactlyOnce(
  js,
  settingsNewLabel,
  `<label for="patriodxCurrentPassword">Current password</label>
          <input type="password" id="patriodxCurrentPassword"
            autocomplete="current-password" required>
          ${settingsNewLabel}`,
  "Settings current-password field insertion"
);

for (const id of ["patriodxNewPassword", "patriodxConfirmPassword"]) {
  const pattern = new RegExp(`<input\\\\b(?=[^>]*\\\\bid=["']${id}["'])[^>]*>`);
  const match = js.match(pattern);
  if (!match) fail(`Could not find Settings input ${id}.`);
  const updated = match[0].replace(/minlength=["']8["']/, 'minlength="6"');
  if (updated === match[0]) fail(`Could not change Settings minlength for ${id}.`);
  js = js.replace(match[0], updated);
}

const settingsButton = '<button type="submit" class="primary-btn">Update Password</button>';
if (!js.includes(settingsButton)) {
  fail("Could not find the expected Settings Update Password button.");
}

js = replaceExactlyOnce(
  js,
  settingsButton,
  `<div id="patriodxPasswordReauthContainer" hidden>
            <label for="patriodxPasswordReauthCode">Six-digit verification code</label>
            <input type="text" id="patriodxPasswordReauthCode"
              inputmode="numeric" autocomplete="one-time-code"
              maxlength="6" pattern="[0-9]{6}"
              aria-label="Six-digit verification code">
            <small>Enter the six-digit code sent to your account email.</small>
          </div>
          <p id="patriodxPasswordMessage" role="status" aria-live="polite"></p>
          <button type="submit" class="primary-btn" id="patriodxUpdatePasswordButton">Update Password</button>`,
  "Settings password verification field and submit button"
);

/* ---------------------------------------------------------
   3. SHARED SUPABASE PASSWORD UPDATE HELPER — script.js
--------------------------------------------------------- */

const mainFunctionMarker = "async function updatePATRIODXPassword() {";
if (!js.includes(mainFunctionMarker)) {
  fail("Could not find updatePATRIODXPassword() in script.js.");
}

const helper = `async function updatePATRIODXPasswordSecurely(currentPassword, newPassword, nonce = "") {
    const attributes = {
        password: newPassword,
        current_password: currentPassword
    };

    if (nonce) {
        attributes.nonce = nonce;
    }

    const { error } = await supabaseClient.auth.updateUser(attributes);

    if (error && error.code === "reauthentication_needed" && !nonce) {
        const { error: reauthError } = await supabaseClient.auth.reauthenticate();

        if (reauthError) {
            return { error: reauthError };
        }

        return { reauthenticationRequired: true, error: null };
    }

    return { reauthenticationRequired: false, error: error || null };
}

`;

js = insertBeforeUnique(
  js,
  mainFunctionMarker,
  helper,
  "shared secure password helper"
);

/* ---------------------------------------------------------
   4. REPLACE MAIN MODAL PASSWORD HANDLER
--------------------------------------------------------- */

const functionStart = js.indexOf(mainFunctionMarker);
const nextFunctionMatch = js.slice(functionStart + mainFunctionMarker.length)
  .match(/\n(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\(/);

if (!nextFunctionMatch) {
  fail("Could not safely identify the end of updatePATRIODXPassword().");
}

const functionEnd = functionStart + mainFunctionMarker.length + nextFunctionMatch.index;

const replacementFunction = `async function updatePATRIODXPassword() {
    const currentPassword = document.getElementById("currentPassword")?.value || "";
    const newPassword = document.getElementById("newPassword")?.value || "";
    const confirmPassword = document.getElementById("confirmPassword")?.value || "";
    const message = document.getElementById("changePasswordMessage");
    const button = document.getElementById("updatePasswordButton");
    const reauthContainer = document.getElementById("changePasswordReauthContainer");
    const reauthInput = document.getElementById("changePasswordReauthCode");

    let reauthenticationPending = reauthContainer?.hidden === false;

    function showMessage(text, type) {
        if (!message) return;
        message.textContent = text;
        message.className = type || "";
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
        showMessage("The new passwords do not match.", "error");
        return;
    }

    const nonce = reauthenticationPending
        ? (reauthInput?.value || "").replace(/[^0-9]/g, "").slice(0, 6)
        : "";

    if (reauthenticationPending && !/^[0-9]{6}$/.test(nonce)) {
        showMessage("Enter the complete six-digit verification code.", "error");
        reauthInput?.focus();
        return;
    }

    if (!button) return;

    const originalButtonHTML = button.innerHTML;
    let passwordUpdated = false;

    button.disabled = true;
    button.textContent = "Updating...";
    showMessage("", "");

    try {
        const result = await updatePATRIODXPasswordSecurely(
            currentPassword,
            newPassword,
            nonce
        );

        if (result.reauthenticationRequired) {
            if (reauthContainer) reauthContainer.hidden = false;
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

        const currentInput = document.getElementById("currentPassword");
        if (currentInput) currentInput.value = "";
        document.getElementById("newPassword").value = "";
        document.getElementById("confirmPassword").value = "";
        if (reauthInput) reauthInput.value = "";
        if (reauthContainer) reauthContainer.hidden = true;

        button.innerHTML = '<i data-lucide="check"></i> Password Updated';
        if (window.lucide?.createIcons) window.lucide.createIcons();

        setTimeout(() => {
            if (typeof closeChangePasswordModal === "function") {
                closeChangePasswordModal();
            }
        }, 1500);
    } catch (error) {
        showMessage(
            error?.message || "Unable to update your password. Please try again.",
            "error"
        );
    } finally {
        if (!passwordUpdated) {
            button.disabled = false;
            button.innerHTML = originalButtonHTML;
            if (window.lucide?.createIcons) window.lucide.createIcons();
        }
    }
}`;

js = js.slice(0, functionStart) + replacementFunction + js.slice(functionEnd);

/* ---------------------------------------------------------
   5. ADD SETTINGS PASSWORD FORM SUBMIT HANDLER
--------------------------------------------------------- */

const setupStart = js.indexOf("function setupPATRIODXAccountDetailPages()");
if (setupStart < 0) fail("Could not find setupPATRIODXAccountDetailPages().");

const initializedMarker = "patriodxAccountDetailsInitialized = true;";
const initializedIndex = js.indexOf(initializedMarker, setupStart);
if (initializedIndex < 0) fail("Could not find the Settings initialization marker.");

const settingsHandler = `
    const passwordForm = document.getElementById("patriodxChangePasswordForm");

    if (passwordForm) {
        let passwordReauthenticationPending = false;

        passwordForm.addEventListener("submit", async (event) => {
            event.preventDefault();

            const currentPassword = document.getElementById("patriodxCurrentPassword")?.value || "";
            const newPassword = document.getElementById("patriodxNewPassword")?.value || "";
            const confirmPassword = document.getElementById("patriodxConfirmPassword")?.value || "";
            const nonceInput = document.getElementById("patriodxPasswordReauthCode");
            const nonceContainer = document.getElementById("patriodxPasswordReauthContainer");
            const message = document.getElementById("patriodxPasswordMessage");
            const button = document.getElementById("patriodxUpdatePasswordButton");

            function showPasswordMessage(text, type) {
                if (!message) return;
                message.textContent = text;
                message.dataset.state = type || "";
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
                showPasswordMessage("Password must be at least 6 characters.", "error");
                return;
            }

            if (newPassword.length > 72) {
                showPasswordMessage("Password cannot exceed 72 characters.", "error");
                return;
            }

            if (newPassword !== confirmPassword) {
                showPasswordMessage("The new passwords do not match.", "error");
                return;
            }

            const nonce = passwordReauthenticationPending
                ? (nonceInput?.value || "").replace(/[^0-9]/g, "").slice(0, 6)
                : "";

            if (passwordReauthenticationPending && !/^[0-9]{6}$/.test(nonce)) {
                showPasswordMessage("Enter the complete six-digit verification code.", "error");
                nonceInput?.focus();
                return;
            }

            if (!button) return;

            const originalButtonText = button.textContent;
            button.disabled = true;
            button.textContent = "Updating...";
            showPasswordMessage("", "");

            let updated = false;

            try {
                const result = await updatePATRIODXPasswordSecurely(
                    currentPassword,
                    newPassword,
                    nonce
                );

                if (result.reauthenticationRequired) {
                    passwordReauthenticationPending = true;
                    if (nonceContainer) nonceContainer.hidden = false;
                    showPasswordMessage(
                        "We sent a six-digit verification code to your account email. Enter it above to finish changing your password.",
                        "info"
                    );
                    nonceInput?.focus();
                    return;
                }

                if (result.error) throw result.error;

                updated = true;
                passwordReauthenticationPending = false;

                document.getElementById("patriodxCurrentPassword").value = "";
                document.getElementById("patriodxNewPassword").value = "";
                document.getElementById("patriodxConfirmPassword").value = "";
                if (nonceInput) nonceInput.value = "";
                if (nonceContainer) nonceContainer.hidden = true;

                showPasswordMessage("Password updated successfully.", "success");
                button.textContent = "Password Updated";
            } catch (error) {
                showPasswordMessage(
                    error?.message || "Unable to update your password. Please try again.",
                    "error"
                );
            } finally {
                if (!updated) {
                    button.disabled = false;
                    button.textContent = originalButtonText;
                }
            }
        });
    }

`;

js = js.slice(0, initializedIndex) + settingsHandler + js.slice(initializedIndex);

/* ---------------------------------------------------------
   6. VALIDATE EXPECTED RESULTS BEFORE WRITING
--------------------------------------------------------- */

if (!html.includes('id="currentPassword"') ||
    !html.includes('id="changePasswordReauthCode"') ||
    !html.includes('minlength="6"')) {
  fail("Main modal validation failed. No files have been saved.");
}

if (!js.includes("current_password: currentPassword") ||
    !js.includes('id="patriodxCurrentPassword"') ||
    !js.includes("patriodxChangePasswordForm") ||
    !js.includes("reauthentication_needed")) {
  fail("JavaScript validation failed. No files have been saved.");
}

fs.copyFileSync(htmlPath, `${htmlPath}.before-password-security.bak`);
fs.copyFileSync(jsPath, `${jsPath}.before-password-security.bak`);

fs.writeFileSync(htmlPath, html, "utf8");
fs.writeFileSync(jsPath, js, "utf8");

console.log("PATCHED: Main modal current-password field");
console.log("PATCHED: Main modal six-digit reauthentication field");
console.log("PATCHED: Main modal minimum password length set to 6");
console.log("PATCHED: Shared Supabase current_password / nonce helper");
console.log("PATCHED: Main modal password update handler");
console.log("PATCHED: Settings current-password and reauthentication fields");
console.log("PATCHED: Settings password form submit handler");
console.log("BACKUPS: index.html.before-password-security.bak");
console.log("BACKUPS: script.js.before-password-security.bak");
