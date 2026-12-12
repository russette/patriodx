$ErrorActionPreference = "Stop"

# ============================================================
# PATRIODX - SUPABASE NATIVE TURNSTILE CAPTCHA INTEGRATION
# Files: auth.html, index.html, script.js
# All anchors are validated before any file is modified.
# Backups are created before writing.
# ============================================================

$SiteKey = "0x4AAAAAAGrcpmv24Ol3qfGt"

function Read-SourceFile {
    param([string]$Path)

    $bytes = [System.IO.File]::ReadAllBytes($Path)

    $hasBom = (
        $bytes.Length -ge 3 -and
        $bytes[0] -eq 0xEF -and
        $bytes[1] -eq 0xBB -and
        $bytes[2] -eq 0xBF
    )

    $offset = if ($hasBom) { 3 } else { 0 }

    $content = [System.Text.Encoding]::UTF8.GetString(
        $bytes,
        $offset,
        $bytes.Length - $offset
    )

    return @{
        Content = $content
        HasBom  = $hasBom
    }
}

function Replace-Once {
    param(
        [string]$Content,
        [string]$Old,
        [string]$New,
        [string]$Label
    )

    $count = [regex]::Matches(
        $Content,
        [regex]::Escape($Old)
    ).Count

    if ($count -ne 1) {
        throw "Expected exactly one match for '$Label'; found $count. No files have been written."
    }

    return $Content.Replace($Old, $New)
}

# ------------------------------------------------------------
# Shared CAPTCHA dialog helper
# ------------------------------------------------------------

$CaptchaHelper = @'
const PATRIODX_TURNSTILE_SITE_KEY =
    "0x4AAAAAAGrcpmv24Ol3qfGt";

async function requestPATRIODXCaptchaToken(actionLabel) {
    const startedAt = Date.now();

    while (
        !window.turnstile ||
        typeof window.turnstile.render !== "function"
    ) {
        if (Date.now() - startedAt > 15000) {
            throw new Error(
                "Security verification could not load. Please refresh and try again."
            );
        }

        await new Promise(resolve => setTimeout(resolve, 100));
    }

    return new Promise((resolve, reject) => {
        let widgetId = null;
        let settled = false;
        let timeoutId = null;

        const overlay = document.createElement("div");

        overlay.style.cssText = `
            position:fixed;
            inset:0;
            z-index:999999;
            display:flex;
            align-items:center;
            justify-content:center;
            padding:20px;
            background:rgba(0,0,0,.72);
            backdrop-filter:blur(5px);
        `;

        const panel = document.createElement("div");

        panel.style.cssText = `
            width:min(100%,390px);
            padding:25px;
            border-radius:18px;
            background:#16181C;
            color:#E7E9EA;
            border:1px solid #2F3336;
            text-align:center;
            font-family:Arial,sans-serif;
            box-shadow:0 20px 60px rgba(0,0,0,.4);
        `;

        const heading = document.createElement("h2");
        heading.textContent = "Security verification";
        heading.style.cssText =
            "font-size:20px;margin:0 0 10px;font-weight:700;";

        const description = document.createElement("p");
        description.textContent =
            "Complete this quick check to continue with " +
            (actionLabel || "your request") + ".";

        description.style.cssText =
            "font-size:14px;line-height:1.5;color:#A0A5AA;margin:0 0 20px;";

        const widgetContainer = document.createElement("div");
        widgetContainer.style.cssText =
            "display:flex;justify-content:center;min-height:65px;";

        const status = document.createElement("p");
        status.setAttribute("aria-live", "polite");
        status.style.cssText =
            "font-size:13px;color:#A0A5AA;margin:12px 0;";

        const cancelButton = document.createElement("button");
        cancelButton.type = "button";
        cancelButton.textContent = "Cancel";

        cancelButton.style.cssText = `
            margin-top:8px;
            min-height:42px;
            padding:0 22px;
            border-radius:10px;
            border:1px solid #444;
            background:transparent;
            color:#E7E9EA;
            cursor:pointer;
            font-size:14px;
        `;

        panel.append(
            heading,
            description,
            widgetContainer,
            status,
            cancelButton
        );

        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        function cleanup() {
            clearTimeout(timeoutId);

            document.removeEventListener(
                "keydown",
                handleKeydown
            );

            if (widgetId !== null) {
                try {
                    window.turnstile.remove(widgetId);
                } catch (_) {}
            }

            overlay.remove();
        }

        function finish(error, token) {
            if (settled) return;

            settled = true;
            cleanup();

            if (error) {
                reject(error);
            } else {
                resolve(token);
            }
        }

        function handleKeydown(event) {
            if (event.key === "Escape") {
                finish(
                    new Error("Security verification was cancelled.")
                );
            }
        }

        cancelButton.addEventListener("click", () => {
            finish(
                new Error("Security verification was cancelled.")
            );
        });

        overlay.addEventListener("click", event => {
            if (event.target === overlay) {
                finish(
                    new Error("Security verification was cancelled.")
                );
            }
        });

        document.addEventListener(
            "keydown",
            handleKeydown
        );

        timeoutId = setTimeout(() => {
            finish(
                new Error(
                    "Security verification timed out. Please try again."
                )
            );
        }, 120000);

        try {
            window.turnstile.ready(() => {
                if (settled) return;

                try {
                    widgetId = window.turnstile.render(
                        widgetContainer,
                        {
                            sitekey: PATRIODX_TURNSTILE_SITE_KEY,
                            theme: "auto",
                            callback: token => {
                                if (!token) {
                                    finish(
                                        new Error(
                                            "Verification did not return a valid token."
                                        )
                                    );
                                    return;
                                }

                                finish(null, token);
                            },
                            "expired-callback": () => {
                                status.textContent =
                                    "Verification expired. Please complete the check again.";

                                if (widgetId !== null) {
                                    window.turnstile.reset(widgetId);
                                }
                            },
                            "error-callback": () => {
                                finish(
                                    new Error(
                                        "Security verification failed. Please try again."
                                    )
                                );
                            }
                        }
                    );
                } catch (error) {
                    finish(error);
                }
            });
        } catch (error) {
            finish(error);
        }
    });
}
'@

# ------------------------------------------------------------
# Load files and preserve their original encoding
# ------------------------------------------------------------

$paths = @(
    "auth.html",
    "index.html",
    "script.js"
)

$originals = @{}
$texts = @{}
$bom = @{}

foreach ($path in $paths) {
    if (!(Test-Path $path)) {
        throw "Required file not found: $path"
    }

    $loaded = Read-SourceFile $path

    $originals[$path] = $loaded.Content
    $texts[$path] = $loaded.Content
    $bom[$path] = $loaded.HasBom
}

# ============================================================
# AUTH.HTML
# ============================================================

# 1. Load Cloudflare Turnstile before Supabase.

$old = '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>'

$new = @'
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" async defer></script>
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
'@.TrimEnd()

$texts["auth.html"] = Replace-Once `
    $texts["auth.html"] $old $new `
    "auth.html Turnstile script loading"

# 2. Inject the helper after the Supabase client.

$old = @'
    );


let isSignUp = false;
'@

$new = @"
    );

$CaptchaHelper

let isSignUp = false;
"@

$texts["auth.html"] = Replace-Once `
    $texts["auth.html"] $old $new `
    "auth.html CAPTCHA helper insertion"

# 3. Password reset.

$old = @'
        const { error } =
            await supabaseClient.auth
                .resetPasswordForEmail(
                    email,
                    {
                        redirectTo:
                            redirectUrl
                    }
                );
'@

$new = @'
        const captchaToken =
            await requestPATRIODXCaptchaToken(
                "resetting your password"
            );

        const { error } =
            await supabaseClient.auth
                .resetPasswordForEmail(
                    email,
                    {
                        captchaToken,
                        redirectTo:
                            redirectUrl
                    }
                );
'@

$texts["auth.html"] = Replace-Once `
    $texts["auth.html"] $old $new `
    "auth.html password reset"

# 4. Signup.

$old = @'
            const { data, error } =
                await supabaseClient.auth.signUp({
                    email,
                    password,
                    options: {
                        emailRedirectTo,
                        data: {
'@

$new = @'
            const captchaToken =
                await requestPATRIODXCaptchaToken(
                    "creating your account"
                );

            const { data, error } =
                await supabaseClient.auth.signUp({
                    email,
                    password,
                    options: {
                        captchaToken,
                        emailRedirectTo,
                        data: {
'@

$texts["auth.html"] = Replace-Once `
    $texts["auth.html"] $old $new `
    "auth.html signup"

# 5. Sign-in.

$old = @'
        const { data, error } =
            await supabaseClient.auth
                .signInWithPassword({

                    email: email,

                    password: password

                });
'@

$new = @'
        const captchaToken =
            await requestPATRIODXCaptchaToken(
                "signing in"
            );

        const { data, error } =
            await supabaseClient.auth
                .signInWithPassword({

                    email: email,

                    password: password,

                    options: {
                        captchaToken
                    }

                });
'@

$texts["auth.html"] = Replace-Once `
    $texts["auth.html"] $old $new `
    "auth.html sign-in"

# ============================================================
# INDEX.HTML
# ============================================================

$old = @'
<!-- SUPABASE -->
<script defer src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2"></script>

<!-- PATRIODX JAVASCRIPT -->
'@

$new = @'
<!-- SUPABASE -->
<script defer src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2"></script>

<!-- CLOUDFLARE TURNSTILE -->
<script defer src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script>

<!-- PATRIODX JAVASCRIPT -->
'@

$texts["index.html"] = Replace-Once `
    $texts["index.html"] $old $new `
    "index.html Turnstile script loading"

# ============================================================
# SCRIPT.JS
# ============================================================

# 1. Inject helper after the Supabase client.

$old = @'
const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

let products = [];
'@

$new = @"
const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

$CaptchaHelper

let products = [];
"@

$texts["script.js"] = Replace-Once `
    $texts["script.js"] $old $new `
    "script.js CAPTCHA helper insertion"

# 2. Settings password reset.

$old = @'
                        const { error } = await supabaseClient.auth.resetPasswordForEmail(email);
'@

$new = @'
                        const captchaToken =
                            await requestPATRIODXCaptchaToken(
                                "sending a password reset link"
                            );

                        const { error } =
                            await supabaseClient.auth.resetPasswordForEmail(
                                email,
                                { captchaToken }
                            );
'@

$texts["script.js"] = Replace-Once `
    $texts["script.js"] $old $new `
    "script.js settings password reset"

# 3. Account switcher login.

$old = @'
    async function loginWithPassword(email, password) {
        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) throw error;

        if (data && data.session) saveSession(data.session);
        location.reload();
    }
'@

$new = @'
    async function loginWithPassword(email, password) {
        const captchaToken =
            await requestPATRIODXCaptchaToken(
                "signing in to this account"
            );

        const { data, error } =
            await supabaseClient.auth.signInWithPassword({
                email,
                password,
                options: {
                    captchaToken
                }
            });

        if (error) throw error;

        if (data && data.session) saveSession(data.session);
        location.reload();
    }
'@

$texts["script.js"] = Replace-Once `
    $texts["script.js"] $old $new `
    "script.js account switcher login"

# ============================================================
# FINAL VALIDATION BEFORE WRITING
# ============================================================

foreach ($path in $paths) {
    if ([string]::IsNullOrWhiteSpace($texts[$path])) {
        throw "Validation failed: $path is empty."
    }
}

Write-Host ""
Write-Host "All patch anchors matched exactly." -ForegroundColor Green
Write-Host "All modifications are prepared in memory."
Write-Host "No files have been written yet."

# ============================================================
# CREATE BACKUPS
# ============================================================

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"

$backupPaths = @{}

foreach ($path in $paths) {
    $backup = "$path.turnstile-backup-$timestamp"

    Copy-Item -LiteralPath $path -Destination $backup

    $backupPaths[$path] = $backup

    Write-Host "Backup created: $backup" -ForegroundColor Cyan
}

# ============================================================
# WRITE ALL THREE FILES
# ============================================================

try {
    foreach ($path in $paths) {
        $encoding = [System.Text.UTF8Encoding]::new(
            [bool]$bom[$path]
        )

        [System.IO.File]::WriteAllText(
            (Join-Path (Get-Location) $path),
            $texts[$path],
            $encoding
        )

        Write-Host "UPDATED: $path" -ForegroundColor Green
    }
}
catch {
    Write-Host ""
    Write-Host "A write failed. Restoring original files..." `
        -ForegroundColor Red

    foreach ($path in $paths) {
        Copy-Item `
            -LiteralPath $backupPaths[$path] `
            -Destination $path `
            -Force
    }

    throw
}

Write-Host ""
Write-Host "============================================"
Write-Host "PATRIODX TURNSTILE PATCH APPLIED"
Write-Host "============================================"
Write-Host ""
Write-Host "Updated files:"
Write-Host "  auth.html"
Write-Host "  index.html"
Write-Host "  script.js"
Write-Host ""
Write-Host "Backups are preserved."
Write-Host "Supabase CAPTCHA enforcement has NOT been enabled."