const fs = require("fs");

const file = "auth.html";
const original = fs.readFileSync(file, "utf8");

if (original.includes('id="signupVerification"')) {
    throw new Error("Verification screen already exists. No changes made.");
}

let html = original.replace(/\r\n/g, "\n");

function replaceExactly(source, target, replacement, description) {
    const count = source.split(target).length - 1;

    if (count !== 1) {
        throw new Error(
            `${description}: expected 1 match, found ${count}. No file saved.`
        );
    }

    console.log("PATCHED:", description);
    return source.replace(target, replacement);
}

// 1. Verification screen styling.
const styles = `
/* =========================================================
   PATRIODX EMAIL VERIFICATION
========================================================= */

.signup-verification {
    width: 100%;
    margin: 0 auto;
    padding: 12px 0 8px;
    text-align: center;
}

.signup-verification-icon {
    width: 64px;
    height: 64px;
    margin: 0 auto 20px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: rgba(37, 99, 235, 0.12);
    color: #2563eb;
    font-size: 28px;
}

.signup-verification h3 {
    margin-bottom: 10px;
}

.signup-verification p {
    line-height: 1.6;
    margin-bottom: 18px;
}

.signup-verification-email {
    font-weight: 700;
    overflow-wrap: anywhere;
}

.signup-verification-code {
    width: 100%;
    max-width: 290px;
    margin: 12px auto 20px;
    display: block;
    text-align: center;
    font-size: 28px;
    font-weight: 700;
    letter-spacing: 9px;
    padding: 14px 10px;
    border: 1px solid var(--border-color, #d1d5db);
    border-radius: 12px;
    background: var(--input-bg, transparent);
    color: var(--text-color, inherit);
}

.signup-verification-actions {
    display: grid;
    gap: 12px;
    margin-top: 12px;
}

.signup-verification-actions button {
    width: 100%;
}

.signup-verification-secondary {
    background: transparent !important;
    color: var(--text-color, inherit) !important;
}

.signup-verification-status {
    min-height: 22px;
    margin-top: 14px;
    font-size: 14px;
}

.signup-verification-status.error {
    color: #dc2626;
}

.signup-verification-status.success {
    color: #16a34a;
}

@media (max-width: 480px) {
    .signup-verification-code {
        font-size: 25px;
        letter-spacing: 7px;
    }
}
`;

const styleMarker = "</style>";

if (html.split(styleMarker).length - 1 !== 1) {
    throw new Error("Could not uniquely locate the stylesheet. No file saved.");
}

html = html.replace(styleMarker, styles + "\n" + styleMarker);
console.log("PATCHED: Verification screen styling");

// 2. Add verification screen after the original form.
const formMarker = "</form>\n        <div class=\"switch\" id=\"switchArea\">";

const verificationMarkup = `</form>

        <!-- PATRIODX EMAIL VERIFICATION -->
        <section id="signupVerification"
            class="signup-verification" hidden>

            <div class="signup-verification-icon">
                <i data-lucide="mail-check"></i>
            </div>

            <h3>Verify your email</h3>

            <p>
                We've sent a six-digit verification code to:
            </p>

            <p class="signup-verification-email"
                id="signupVerificationEmail"></p>

            <p>
                Enter the code below to activate your PATRIODX account.
            </p>

            <input
                type="text"
                id="signupVerificationCode"
                class="signup-verification-code"
                inputmode="numeric"
                autocomplete="one-time-code"
                maxlength="6"
                placeholder="000000"
                aria-label="Six-digit verification code"
            >

            <div class="signup-verification-actions">

                <button type="button"
                    id="signupVerifyButton">
                    Verify email
                </button>

                <button type="button"
                    id="signupResendButton"
                    class="signup-verification-secondary">
                    Resend code
                </button>

            </div>

            <p id="signupVerificationStatus"
                class="signup-verification-status"
                aria-live="polite"></p>

        </section>

        <div class="switch" id="switchArea">`;

html = replaceExactly(
    html,
    formMarker,
    verificationMarkup,
    "Six-digit verification screen"
);

// 3. Add verification state.
html = replaceExactly(
    html,
    "let signupProfilePhoto = null;",
    "let signupProfilePhoto = null;\nlet signupVerificationBusy = false;",
    "Verification state"
);

// 4. Hide verification whenever normal signup navigation is used.
html = replaceExactly(
    html,
    '    const progress = document.getElementById("signupProgress");',
    '    document.getElementById("signupVerification").hidden = true;\n\n    const progress = document.getElementById("signupProgress");',
    "Hide verification during onboarding navigation"
);

// 5. Add verification screen navigation helper.
const ageFunctionMarker = "function calculateSignupAge(birthday) {";

const verificationHelper = `function showSignupVerification() {
    signupVerificationBusy = false;

    signupSteps.forEach((id) => {
        const page = document.getElementById(id);
        if (page) page.hidden = true;
    });

    document.getElementById("signupProgress").hidden = true;

    const verification = document.getElementById("signupVerification");
    verification.hidden = false;

    document.getElementById("signupVerificationEmail").textContent =
        signupUserEmail;

    document.getElementById("signupVerificationCode").value = "";

    document.getElementById("signupVerificationStatus").textContent = "";
    document.getElementById("signupVerificationStatus").className =
        "signup-verification-status";

    document.getElementById("signupVerifyButton").disabled = false;
    document.getElementById("signupResendButton").disabled = false;

    formTitle.textContent = "Verify your email";
    switchArea.style.display = "none";

    message.style.display = "none";

    if (window.lucide) {
        window.lucide.createIcons();
    }

    setTimeout(() => {
        document.getElementById("signupVerificationCode").focus();
    }, 100);
}


`;

html = replaceExactly(
    html,
    ageFunctionMarker,
    verificationHelper + ageFunctionMarker,
    "Verification screen navigation helper"
);

// 6. Hide verification when returning to login or password reset.
html = replaceExactly(
    html,
    "function showResetForm() {\n    isResetting = true;",
    'function showResetForm() {\n    document.getElementById("signupVerification").hidden = true;\n    isResetting = true;',
    "Reset screen navigation"
);

html = replaceExactly(
    html,
    "function showLoginForm() {\n    isResetting = false;",
    'function showLoginForm() {\n    document.getElementById("signupVerification").hidden = true;\n    isResetting = false;',
    "Login screen navigation"
);

// 7. Replace the old confirmation-link success message.
const oldMessage = `            showMessage(
                "Your account has been created! Please check your email to confirm your account. Your profile details have been submitted.",
                "success"
            );`;

html = replaceExactly(
    html,
    oldMessage,
    "            showSignupVerification();",
    "Show verification after account creation"
);

// 8. Add verification and resend handlers.
const messageFunctionMarker = "function showMessage(text, type) {";

const verificationHandlers = `// =========================================================
// PATRIODX EMAIL VERIFICATION HANDLERS
// =========================================================

const verificationCodeInput =
    document.getElementById("signupVerificationCode");

const verificationStatus =
    document.getElementById("signupVerificationStatus");

function setVerificationStatus(text, type) {
    verificationStatus.textContent = text;
    verificationStatus.className =
        "signup-verification-status" + (type ? " " + type : "");
}

verificationCodeInput.addEventListener("input", () => {
    verificationCodeInput.value =
        verificationCodeInput.value.replace(/[^0-9]/g, "").slice(0, 6);

    setVerificationStatus("", "");
});

async function verifySignupEmail() {
    if (signupVerificationBusy) return;

    const token = verificationCodeInput.value.trim();

    if (!signupUserEmail) {
        setVerificationStatus(
            "Your signup email could not be found. Please restart signup.",
            "error"
        );
        return;
    }

    if (!/^[0-9]{6}$/.test(token)) {
        setVerificationStatus(
            "Please enter the complete six-digit code.",
            "error"
        );
        verificationCodeInput.focus();
        return;
    }

    signupVerificationBusy = true;

    const button = document.getElementById("signupVerifyButton");
    button.disabled = true;
    button.textContent = "Verifying...";

    try {
        const { data, error } = await supabaseClient.auth.verifyOtp({
            email: signupUserEmail,
            token,
            type: "signup"
        });

        if (error) throw error;

        if (!data.user || !data.session) {
            throw new Error(
                "Verification succeeded, but your login session was not created. Please try signing in."
            );
        }

        try {
            const storageKey = "patriodxSavedAccountEmails";
            const savedEmails = JSON.parse(
                localStorage.getItem(storageKey) || "[]"
            );

            if (!savedEmails.includes(signupUserEmail)) {
                savedEmails.push(signupUserEmail);
                localStorage.setItem(
                    storageKey,
                    JSON.stringify(savedEmails)
                );
            }
        } catch (storageError) {
            console.warn(
                "Could not save verified account identity:",
                storageError
            );
        }

        setVerificationStatus(
            "Email verified! Opening PATRIODX...",
            "success"
        );

        window.location.replace("index.html");

    } catch (error) {
        console.error("PATRIODX email verification failed:", error);

        setVerificationStatus(
            error.message || "That code could not be verified. Please try again.",
            "error"
        );

        button.disabled = false;
        button.textContent = "Verify email";

    } finally {
        signupVerificationBusy = false;
    }
}

document.getElementById("signupVerifyButton")
    .addEventListener("click", verifySignupEmail);

verificationCodeInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        verifySignupEmail();
    }
});

document.getElementById("signupResendButton")
    .addEventListener("click", async () => {
        if (signupVerificationBusy) return;

        if (!signupUserEmail) {
            setVerificationStatus(
                "Your signup email could not be found.",
                "error"
            );
            return;
        }

        signupVerificationBusy = true;

        const button = document.getElementById("signupResendButton");
        button.disabled = true;
        button.textContent = "Sending...";

        try {
            const { error } = await supabaseClient.auth.resend({
                type: "signup",
                email: signupUserEmail
            });

            if (error) throw error;

            setVerificationStatus(
                "A new verification code has been sent. Check your inbox and spam folder.",
                "success"
            );

            button.textContent = "Code sent";

            setTimeout(() => {
                button.disabled = false;
                button.textContent = "Resend code";
            }, 30000);

        } catch (error) {
            console.error("PATRIODX verification resend failed:", error);

            setVerificationStatus(
                error.message || "Could not resend the code. Please try again.",
                "error"
            );

            button.disabled = false;
            button.textContent = "Resend code";

        } finally {
            signupVerificationBusy = false;
        }
    });


`;

html = replaceExactly(
    html,
    messageFunctionMarker,
    verificationHandlers + messageFunctionMarker,
    "OTP verification and resend handlers"
);

// Ensure every required element and handler exists before saving.
const required = [
    'id="signupVerification"',
    'id="signupVerificationCode"',
    'id="signupVerifyButton"',
    'id="signupResendButton"',
    "function showSignupVerification()",
    "supabaseClient.auth.verifyOtp",
    "supabaseClient.auth.resend"
];

for (const item of required) {
    if (!html.includes(item)) {
        throw new Error("Final validation failed: " + item);
    }
}

// Preserve original Windows CRLF line endings.
fs.writeFileSync(file, html.replace(/\n/g, "\r\n"), "utf8");

console.log("\nSUCCESS: PATRIODX email verification patch saved.");
